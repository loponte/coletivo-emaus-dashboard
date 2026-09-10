<?php
/* inc/financeiro.php — regras do espelho financeiro do Bling (Planos 248 e 251).
   O GET da tela usa somente SQLite; rede fica no sync e nas ações explícitas. */
declare(strict_types=1);

const FINANCEIRO_SITUACOES = [1=>'Em aberto', 2=>'Pago', 3=>'Parcial', 4=>'Devolvido', 5=>'Cancelado'];

function financeiro_params(string $tipo, string $de, string $ate, ?int $situacao, int $pagina): array {
  if ($tipo === 'receber') {
    // tipoFiltroData=V: sem ele o Bling filtra por EMISSÃO (default 'E' na spec, 31/08/2026) e o
    // espelho — que remove por VENCIMENTO na janela — apagaria contas certas. Não remova.
    $p=['dataInicial'=>$de,'dataFinal'=>$ate,'tipoFiltroData'=>'V','pagina'=>$pagina,'limite'=>100];
    if ($situacao !== null) $p['situacoes[]']=$situacao;
    return $p;
  }
  $p=['dataVencimentoInicial'=>$de,'dataVencimentoFinal'=>$ate,'pagina'=>$pagina,'limite'=>100];
  if ($situacao !== null) $p['situacao']=$situacao;
  return $p;
}

function financeiro_normalizar(string $tipo, array $rows, callable $nomePorContato): array {
  $sit=FINANCEIRO_SITUACOES; if ($tipo==='receber') $sit[2]='Recebido';
  return array_map(static function(array $r) use($tipo,$nomePorContato,$sit): array {
    $cid=isset($r['contato']['id'])?(int)$r['contato']['id']:null;
    $nome=trim((string)($r['contato']['nome']??''));
    if ($nome==='' && $cid) $nome=trim((string)($nomePorContato($cid)??''));
    $s=(int)($r['situacao']??0);
    return ['id'=>(int)($r['id']??0),'vencimento'=>$r['vencimento']??null,
      'emissao'=>$r['dataEmissao']??null,'valor'=>(float)($r['valor']??0),'situacao'=>$s,
      'situacao_rotulo'=>$sit[$s]??'Desconhecido','nome'=>$nome?:null,
      'documento'=>$tipo==='receber'?($r['origem']['numero']??null):null,'contato_id'=>$cid,
      'url'=>$tipo==='receber'?($r['origem']['url']??null):null];
  },$rows);
}

function financeiro_totais(array $rows): array {
  $t=['em_aberto'=>0.0,'pago'=>0.0,'n'=>count($rows)];
  foreach($rows as $r){if(($r['situacao']??null)===1)$t['em_aberto']+=(float)($r['valor']??0);
    if(($r['situacao']??null)===2)$t['pago']+=(float)($r['valor']??0);}
  return $t;
}

function financeiro_periodo_padrao(string $hoje): array {
  $d=DateTimeImmutable::createFromFormat('!Y-m-d',$hoje); if(!$d)return['',''];
  return[$d->modify('first day of this month')->format('Y-m-d'),$d->modify('last day of this month')->format('Y-m-d')];
}

function financeiro_janela_padrao(string $hoje): array {
  $d=DateTimeImmutable::createFromFormat('!Y-m-d',$hoje); if(!$d)return['',''];
  return[$d->modify('first day of previous month')->format('Y-m-d'),$d->modify('last day of next month')->format('Y-m-d')];
}

/* [taxa, líquido]. Forma DESCONHECIDA (null, ou `taxas` null = detalhe não obtido) → [null, null]:
   nunca grava taxa zero por falha de rede — isso mudaria os totais. Forma sem taxa (`taxas` []) → [0, valor]. */
function financeiro_taxa(float $valor, ?array $forma): array {
  if ($forma===null || !array_key_exists('taxas',$forma) || $forma['taxas']===null) return [null,null];
  $taxas=is_array($forma['taxas'])?$forma['taxas']:[];
  $aliquota=(float)($taxas['aliquota']??0); $fixa=(float)($taxas['valor']??0);
  $taxa=floor(($valor*$aliquota/100+$fixa)*100+0.5)/100;
  $liquido=floor(($valor-$taxa)*100+0.5)/100;
  return[$taxa,$liquido];
}

/* Plano 251 — referências completas, aquecidas apenas por POST sync/incluir. */
/* taxas{aliquota,valor,prazo} de UMA forma, cache de 24 h por id (bling_cache 'fin_forma:<id>').
   Chamada só para as formas que aparecem nas contas da janela — poucas. */
function financeiro_forma_taxas(int $id): ?array {   // [] = sem taxa · null = desconhecida (falha de rede sem cache)
  if ($id<=0) return [];
  $pdo=db(); $st=$pdo->prepare('SELECT json,atualizado_em FROM bling_cache WHERE chave=?'); $st->execute(["fin_forma:$id"]); $row=$st->fetch(); $st->closeCursor();   // Plano 256: cursor aberto = read-txn presa
  $velho=$row?json_decode((string)$row['json'],true):null; $velho=is_array($velho)?$velho:null;
  if ($row && (int)$row['atualizado_em']>=time()-86400 && $velho!==null) return $velho;
  $d=bling_get("/formas-pagamentos/$id",[],10);
  if ($d===null) return $velho;                  // falha: o cache vencido ainda serve; sem cache = desconhecida
  $t=is_array($d['taxas']??null)?$d['taxas']:[];
  $pdo->prepare('INSERT INTO bling_cache(chave,json,atualizado_em) VALUES(?,?,?) ON CONFLICT(chave) DO UPDATE SET json=excluded.json,atualizado_em=excluded.atualizado_em')->execute(["fin_forma:$id",json_encode($t),time()]);
  return $t;
}

function financeiro_refs(bool $forcar=false): array {
  $ttl=$forcar?0:86400;
  /* Só a LISTA (id, descrição). A taxa mora no DETALHE de cada forma e é buscada sob demanda
     por financeiro_forma_taxas() — buscar as 45 de uma vez custava ~40 s no 1º sync. */
  $formas=bling_cache_lembrar('fin_formas',$ttl,fn():array=>array_values(array_filter(array_map(
    fn($r)=>['id'=>(int)($r['id']??0),'descricao'=>(string)($r['descricao']??'')],
    bling_get('/formas-pagamentos',['situacao'=>1],10)??[]),fn($f)=>$f['id']>0)));
  $categorias=bling_cache_lembrar('fin_categorias',$ttl,function():array{
    $out=[];for($p=1;$p<=5;$p++){$rows=bling_get('/categorias/receitas-despesas',['tipo'=>0,'situacao'=>1,'pagina'=>$p,'limite'=>100],10)??[];
      foreach($rows as $r)$out[]=['id'=>(int)($r['id']??0),'descricao'=>(string)($r['descricao']??$r['nome']??''),'tipo'=>(int)($r['tipo']??0)];
      if(count($rows)<100)break;}return$out;
  });
  $portadores=bling_cache_lembrar('fin_portadores',$ttl,fn():array=>array_map(
    fn($r)=>['id'=>(int)($r['id']??0),'descricao'=>(string)($r['descricao']??$r['nome']??'')],
    bling_get('/contas-contabeis',['situacoes[]'=>1],10)??[]));
  return['formas'=>$formas,'categorias'=>$categorias,'portadores'=>$portadores];
}

/* Leitura local usada pelo GET: jamais tenta preencher cache pela rede. */
function financeiro_refs_cache(PDO $pdo): array {
  $out=['formas'=>[],'categorias'=>[],'portadores'=>[]];
  $map=['fin_formas'=>'formas','fin_categorias'=>'categorias','fin_portadores'=>'portadores'];
  $st=$pdo->prepare('SELECT json FROM bling_cache WHERE chave=?');
  foreach($map as $ch=>$dest){$st->execute([$ch]);$v=json_decode((string)($st->fetchColumn()?:'[]'),true);if(is_array($v))$out[$dest]=$v;}
  return$out;
}

function financeiro_linha(string $tipo,array $r,array $formasPorId,?string $nomeCache):array{
  $cid=(int)($r['contato']['id']??0);$fid=(int)($r['formaPagamento']['id']??0);$valor=(float)($r['valor']??0);
  $sit=$r['situacao']??0;if(is_array($sit))$sit=$sit['id']??0;
  $nome=$tipo==='receber'?trim((string)($r['contato']['nome']??'')):trim((string)($nomeCache??$r['contato']['nome']??''));
  [$taxa,$liq]=$tipo==='receber'?financeiro_taxa($valor,$fid>0?($formasPorId[$fid]??null):['taxas'=>[]]):[null,null];
  return['tipo'=>$tipo,'id'=>(int)($r['id']??0),'contato_id'=>$cid?:null,'contato_nome'=>$nome?:null,
    'contato_documento'=>$r['contato']['numeroDocumento']??null,'historico'=>null,'numero_documento'=>null,
    'vencimento'=>(string)($r['vencimento']??''),'vencimento_original'=>$r['vencimentoOriginal']??null,
    'emissao'=>$r['dataEmissao']??null,'competencia'=>null,
    'valor'=>$valor,'saldo'=>null,'situacao'=>(int)$sit,'forma_pagamento_id'=>$fid?:null,
    'portador_id'=>isset($r['portador']['id'])?(int)$r['portador']['id']:null,
    'categoria_id'=>isset($r['categoria']['id'])?(int)$r['categoria']['id']:null,
    'origem_numero'=>$r['origem']['numero']??null,'origem_url'=>$r['origem']['url']??null,
    'taxa'=>$taxa,'liquido'=>$liq,'detalhe_em'=>null];
}

function financeiro_aplicar_detalhe(array $l,array $d):array{
  $l['historico']=$d['historico']??$l['historico']??null;$l['numero_documento']=$d['numeroDocumento']??$l['numero_documento']??null;
  $l['emissao']=$d['dataEmissao']??$l['emissao']??null;$l['competencia']=$d['competencia']??$l['competencia']??null;
  $l['vencimento_original']=$d['vencimentoOriginal']??$l['vencimento_original']??null;   // Plano 277: o PUT exige devolvê-lo intacto
  $l['saldo']=isset($d['saldo'])?(float)$d['saldo']:($l['saldo']??null);
  $l['portador_id']=isset($d['portador']['id'])?(int)$d['portador']['id']:($l['portador_id']??null);
  $l['categoria_id']=isset($d['categoria']['id'])?(int)$d['categoria']['id']:($l['categoria_id']??null);
  $l['detalhe_em']=date('c');return$l;
}

function financeiro_espelho_upsert(PDO $pdo,array $l,?string $visto=null):void{
  $cols=['tipo','id','contato_id','contato_nome','contato_documento','historico','numero_documento','vencimento','vencimento_original','emissao','competencia','valor','saldo','situacao','forma_pagamento_id','portador_id','categoria_id','origem_numero','origem_url','taxa','liquido','detalhe_em','visto_em','atualizado_em'];
  $agora=date('c');$l['visto_em']=$visto??$agora;$l['atualizado_em']=$agora;$vals=[];foreach($cols as $c)$vals[]=$l[$c]??null;
  $upd=implode(',',array_map(fn($c)=>"$c=excluded.$c",array_slice($cols,2)));
  $pdo->prepare('INSERT INTO bling_contas('.implode(',',$cols).') VALUES('.implode(',',array_fill(0,count($cols),'?')).') ON CONFLICT(tipo,id) DO UPDATE SET '.$upd)->execute($vals);
}

/* Plano 277 — UMA linha do espelho no shape que a tela consome (era o corpo do foreach de
   financeiro_listar). Extraído porque editar/baixar devolvem a linha nova sem refazer o GET. */
function _fin_formatar_linha(array $r,string $tipo):array{
  $rot=FINANCEIRO_SITUACOES;if($tipo==='receber')$rot[2]='Recebido';
  foreach(['id','contato_id','situacao','forma_pagamento_id','portador_id','categoria_id'] as $c)$r[$c]=($r[$c]??null)===null?null:(int)$r[$c];
  foreach(['valor','saldo','taxa','liquido'] as $c)$r[$c]=($r[$c]??null)===null?null:(float)$r[$c];
  $r['situacao_rotulo']=$rot[$r['situacao']]??'Desconhecido';$r['nome']=$r['contato_nome']??null;
  $r['documento']=$r['numero_documento']??$r['origem_numero']??null;$r['url']=$r['origem_url']??null;
  return $r;
}

function financeiro_listar(PDO $pdo,string $tipo,array $f):array{
  $w=['tipo=?','vencimento BETWEEN ? AND ?'];$v=[$tipo,$f['de'],$f['ate']];
  $q=trim((string)($f['q']??''));if($q!==''){$like='%'.strtr($q,['\\'=>'\\\\','%'=>'\\%','_'=>'\\_']).'%';
    $w[]="(contato_nome LIKE ? ESCAPE '\\' OR historico LIKE ? ESCAPE '\\' OR numero_documento LIKE ? ESCAPE '\\' OR origem_numero LIKE ? ESCAPE '\\')";array_push($v,$like,$like,$like,$like);}
  $sit=(string)($f['situacao']??'');if($sit==='atrasada'){$w[]='situacao=1 AND vencimento<?';$v[]=$f['hoje']??date('Y-m-d');}
  elseif(in_array($sit,['1','2'],true)){$w[]='situacao=?';$v[]=(int)$sit;}
  foreach(['categoria'=>'categoria_id','forma'=>'forma_pagamento_id'] as $k=>$c)if((int)($f[$k]??0)>0){$w[]="$c=?";$v[]=(int)$f[$k];}
  $where=implode(' AND ',$w);$per=(int)$f['per'];$off=((int)$f['pagina']-1)*$per;
  $st=$pdo->prepare("SELECT * FROM bling_contas WHERE $where ORDER BY vencimento,id LIMIT ? OFFSET ?");
  $st->execute([...$v,$per,$off]);$rows=$st->fetchAll();
  foreach($rows as &$r)$r=_fin_formatar_linha($r,$tipo);unset($r);
  $tot=$pdo->prepare("SELECT COUNT(*) n,COALESCE(SUM(valor),0) valor,COALESCE(SUM(taxa),0) taxa,COALESCE(SUM(liquido),0) liquido,COALESCE(SUM(CASE WHEN situacao=1 THEN valor ELSE 0 END),0) em_aberto,COALESCE(SUM(CASE WHEN situacao=2 THEN valor ELSE 0 END),0) pago FROM bling_contas WHERE $where");
  $tot->execute($v);$t=$tot->fetch();$t['n']=(int)$t['n'];foreach(['valor','taxa','liquido','em_aberto','pago'] as $c)$t[$c]=(float)$t[$c];
  return['rows'=>$rows,'totais'=>$t];
}

function _fin_data($v):bool{$d=DateTime::createFromFormat('!Y-m-d',(string)$v);return$d!==false&&$d->format('Y-m-d')===(string)$v;}
function _fin_centavos($v):int{$s=preg_replace('/\s+/','',(string)$v);if(str_contains($s,','))$s=str_replace(',','.',str_replace('.','',$s));elseif(preg_match('/^-?\d{1,3}(\.\d{3})+$/',$s))$s=str_replace('.','',$s);return is_numeric($s)?(int)floor((float)$s*100+0.5):0;}
function _fin_erro(string $campo,string $msg):array{return[400,['ok'=>false,'campo'=>$campo,'message'=>$msg]];}

/* Plano 277 — validação das referências, IGUAL nos dois caminhos de escrita (incluir e editar).
   Categoria tem TIPO no Bling: 1 = despesa (conta a pagar), 2 = receita (conta a receber);
   0/ausente serve aos dois. Devolve o par [status,json] de erro, ou null quando está tudo certo. */
function _fin_valida_refs(array $refs,int $fid,int $pid,int $cat,string $tipo):?array{
  $ids=fn($a)=>array_map('intval',array_column($a,'id'));
  if($fid&&!in_array($fid,$ids($refs['formas']),true))return _fin_erro('forma_id','Escolha uma forma válida.');
  if($pid&&!in_array($pid,$ids($refs['portadores']),true))return _fin_erro('portador_id','Escolha uma conta financeira válida.');
  if($cat){
    $achada=null;foreach($refs['categorias'] as $c)if((int)($c['id']??0)===$cat){$achada=$c;break;}
    if(!$achada)return _fin_erro('categoria_id','Escolha uma categoria válida.');
    $t=(int)($achada['tipo']??0);$esperado=$tipo==='receber'?2:1;
    if($t&&$t!==$esperado)return _fin_erro('categoria_id',$tipo==='receber'
      ?'Esta categoria é de despesa; escolha uma categoria de receita.'
      :'Esta categoria é de receita; escolha uma categoria de despesa.');
  }
  return null;
}

/* Incluir conta a pagar OU a receber no Bling (Plano 277: `$tipo`). Idempotência DURÁVEL em
   financeiro_inclusoes (nunca expira):
     ok          → repete o resultado gravado, sem tocar no Bling;
     processando → 409 enquanto a lease vale; lease vencida = processo morreu → retoma
                   (se `bling_id` já existe, NÃO POSTa de novo — só termina espelho/resultado);
     incerto     → o POST não respondeu (rede/timeout) e o Bling PODE ter criado: antes de POSTar
                   procura conta desse fornecedor emitida nesse dia com o mesmo valor/vencimento e ADOTA;
     erro        → o Bling recusou (4xx/5xx): retry POSTa de novo. */
function financeiro_incluir(PDO $pdo,array $u,array $b,string $tipo='pagar'):array{
  if(!in_array($tipo,['pagar','receber'],true))return _fin_erro('tipo','Tipo de conta inválido.');
  $ch=trim((string)($b['chave']??''));if(!preg_match('/^[A-Za-z0-9-]{16,80}$/',$ch))return _fin_erro('chave','Chave inválida.');
  $st=$pdo->prepare('SELECT * FROM financeiro_inclusoes WHERE chave=?');$st->execute([$ch]);$ant=$st->fetch()?:null;
  if($ant&&$ant['status']==='ok'&&$ant['resultado']){$r=json_decode((string)$ant['resultado'],true)?:[];$r['repetido']=true;return[200,$r];}
  if($ant&&$ant['status']==='processando'&&(int)$ant['lock_ate']>time())return[409,['ok'=>false,'message'=>'Esta conta já está sendo salva.']];
  $cid=(int)($b['contato_id']??0);$vc=_fin_centavos($b['valor']??0);if($cid<=0)return _fin_erro('contato_id',$tipo==='receber'?'Escolha um cliente.':'Escolha um fornecedor.');if($vc<=0)return _fin_erro('valor','Informe um valor maior que zero.');
  foreach(['emissao','competencia','vencimento'] as $c)if(!_fin_data($b[$c]??''))return _fin_erro($c,'Informe uma data válida.');
  $hist=trim((string)($b['historico']??''));$doc=trim((string)($b['numero_documento']??''));if(mb_strlen($hist)>2000)return _fin_erro('historico','Use no máximo 2000 caracteres.');if(mb_strlen($doc)>60)return _fin_erro('numero_documento','Use no máximo 60 caracteres.');
  $refs=financeiro_refs();$fid=(int)($b['forma_id']??0);$pid=(int)($b['portador_id']??0);$cat=(int)($b['categoria_id']??0);
  if($e=_fin_valida_refs($refs,$fid,$pid,$cat,$tipo))return $e;
  $baixa=!empty($b['dar_baixa']);if($baixa&&(!$pid||!$cat))return _fin_erro(!$pid?'portador_id':'categoria_id','Conta financeira e categoria são obrigatórias para dar baixa.');
  // claim atômico: linha nova, ou linha em incerto/erro, ou processando com lease vencida
  $agora=time();$hoje=date('c');
  $ins=$pdo->prepare("INSERT OR IGNORE INTO financeiro_inclusoes(chave,status,lock_ate,criado_em,criado_por,atualizado_em) VALUES(?,'processando',?,?,?,?)");
  $ins->execute([$ch,$agora+60,$hoje,(string)($u['email']??''),$hoje]);
  if(!$ins->rowCount()){
    $up=$pdo->prepare("UPDATE financeiro_inclusoes SET status='processando',lock_ate=?,atualizado_em=? WHERE chave=? AND (status IN ('incerto','erro') OR (status='processando' AND lock_ate<?))");
    $up->execute([$agora+60,$hoje,$ch,$agora]);
    if(!$up->rowCount())return[409,['ok'=>false,'message'=>'Esta conta já está sendo salva.']];
  }
  $incerto=$ant&&$ant['status']==='incerto';$id=(int)($ant['bling_id']??0);$baixada=(bool)($ant['baixada']??false);
  $set=function(string $status,array $campos=[]) use($pdo,$ch):void{$sql=['status=?','atualizado_em=?'];$v=[$status,date('c')];foreach($campos as $k=>$x){$sql[]="$k=?";$v[]=$x;}$v[]=$ch;$pdo->prepare('UPDATE financeiro_inclusoes SET '.implode(',',$sql).' WHERE chave=?')->execute($v);};
  try{
    $body=['situacao'=>1,'vencimento'=>$b['vencimento'],'vencimentoOriginal'=>$b['vencimento'],'valor'=>$vc/100,'contato'=>['id'=>$cid],'dataEmissao'=>$b['emissao'],'competencia'=>$b['competencia'],'historico'=>$hist];
    if($doc!=='')$body['numeroDocumento']=$doc;if($fid)$body['formaPagamento']=['id'=>$fid];if($pid)$body['portador']=['id'=>$pid];if($cat)$body['categoria']=['id'=>$cat];
    if(!$id&&$incerto){foreach(bling_get("/contas/$tipo",['idContato'=>$cid,'dataEmissaoInicial'=>$b['emissao'],'dataEmissaoFinal'=>$b['emissao'],'limite'=>100],10)??[] as $c){
      if(abs((float)($c['valor']??-1)-$vc/100)<0.005&&(string)($c['vencimento']??'')===(string)$b['vencimento']){$id=(int)($c['id']??0);break;}}}
    if(!$id){$rp=bling_post("/contas/$tipo",$body);$id=(int)($rp['data']['id']??0);
      if(!$id){$semResposta=(int)($rp['status']??0)===0;$set($semResposta?'incerto':'erro',['erro'=>substr((string)($rp['erro']??''),0,300),'lock_ate'=>0]);
        return[502,['ok'=>false,'message'=>$semResposta?'O Bling não respondeu a tempo. Tente de novo: se a conta já tiver entrado, ela será reaproveitada.':($rp['erro']??'Não foi possível incluir a conta.')]];}}
    $set('processando',['bling_id'=>$id]);   // o id entra no banco ANTES de qualquer outra coisa
    $aviso=null;
    if($baixa&&!$baixada){$rb=bling_conta_baixar($tipo,$id,['data'=>date('Y-m-d'),'usarDataVencimento'=>false,'portador'=>['id'=>$pid],'categoria'=>['id'=>$cat],'historico'=>$hist]);$baixada=in_array((int)$rb['status'],[200,201],true);
      if($baixada)$set('processando',['baixada'=>1]);else $aviso='Conta criada, mas a baixa falhou: '.($rb['erro']??'Bling não respondeu.');}
    $det=bling_conta_detalhe($tipo,$id)??($body+['id'=>$id]);$det['id']=$id;$det['valor']=$det['valor']??$vc/100;$det['vencimento']=$det['vencimento']??$b['vencimento'];$det['situacao']=$det['situacao']??($baixada?2:1);$det['contato']=$det['contato']??['id'=>$cid];
    $nome=trim((string)($b['contato_nome']??''));
    $linha=financeiro_aplicar_detalhe(financeiro_linha($tipo,$det,[],$nome?:null),$det);financeiro_espelho_upsert($pdo,$linha);
    if($nome!=='')$pdo->prepare('INSERT INTO bling_contatos(id,nome,atualizado_em) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET nome=excluded.nome,atualizado_em=excluded.atualizado_em')->execute([$cid,$nome,date('c')]);
    $res=['ok'=>true,'id'=>$id,'baixada'=>$baixada];if($aviso)$res['aviso']=$aviso;
    $set('ok',['resultado'=>json_encode($res,JSON_UNESCAPED_UNICODE),'lock_ate'=>0,'erro'=>null]);
    audit('financeiro_incluiu',$u['email']??null,"$tipo id=$id valor=".($vc/100).' baixa='.($baixada?'sim':'nao'));return[200,$res];
  }catch(Throwable $e){
    // com bling_id gravado, o retry retoma sem POSTar; sem ele, volta a 'erro' e o retry POSTa
    $set($id?'processando':'erro',['erro'=>substr($e->getMessage(),0,300),'lock_ate'=>0]);throw $e;
  }
}

function financeiro_buscar_contatos(PDO $pdo,string $q):array{
  $q=trim($q);if($q==='')return[];$like='%'.strtr($q,['\\'=>'\\\\','%'=>'\\%','_'=>'\\_']).'%';$st=$pdo->prepare("SELECT id,nome FROM bling_contatos WHERE nome LIKE ? ESCAPE '\\' ORDER BY nome LIMIT 10");$st->execute([$like]);$out=[];foreach($st as $r)$out[(string)$r['id']]=['id'=>(int)$r['id'],'nome'=>$r['nome']];
  if(mb_strlen($q)>=3){$rows=bling_get('/contatos',['pesquisa'=>$q,'limite'=>10],5)??[];$up=$pdo->prepare('INSERT INTO bling_contatos(id,nome,atualizado_em) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET nome=excluded.nome,atualizado_em=excluded.atualizado_em');foreach($rows as $r){$id=(int)($r['id']??0);$nome=trim((string)($r['nome']??''));if(!$id||$nome==='')continue;$out[(string)$id]=['id'=>$id,'nome'=>$nome,'numeroDocumento'=>$r['numeroDocumento']??null];$up->execute([$id,$nome,date('c')]);}}
  return array_slice(array_values($out),0,10);
}

require_once __DIR__.'/financeiro_sync.php';
