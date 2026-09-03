<?php
/* inc/financeiro_sync.php — polling paginado do espelho do Plano 251. Sem HTTP.

   Garantias (revisão de 31/08/2026):
   - lock por tipo COM DONO (lock_token): quem não virou a linha não sincroniza, e o `finally`
     só libera o lock que este processo tirou — um sync que estourou a lease não zera o do vizinho;
   - orçamento de tempo checado ANTES de cada chamada ao Bling (lista, taxa, detalhe, nome) —
     nunca começa uma chamada sem margem; o que sobrar fica para a chamada seguinte;
   - espaçamento entre chamadas é do bling_client (_bling_throttle), não daqui;
   - remoção só depois da lista da janela COMPLETAR, e só dentro da janela (vencimento BETWEEN). */
declare(strict_types=1);

function _fin_sync_agora():string{
  $m=microtime(true);return date('Y-m-d\\TH:i:s',(int)$m).sprintf('.%06d',(int)(($m-floor($m))*1000000)).date('P');
}

/* Upsert de uma linha da LISTA. Quando situação ou valor mudam, só `detalhe_em` volta a NULL
   (o histórico/competência/saldo antigos ficam na tela até o detalhe novo chegar). */
function _fin_sync_upsert(PDO $pdo,array $l,string $visto):void{
  $agora=date('c');$vals=[$l['tipo'],$l['id'],$l['contato_id'],$l['contato_nome'],$l['contato_documento'],$l['historico'],$l['numero_documento'],$l['vencimento'],$l['emissao'],$l['competencia'],$l['valor'],$l['saldo'],$l['situacao'],$l['forma_pagamento_id'],$l['portador_id'],$l['categoria_id'],$l['origem_numero'],$l['origem_url'],$l['taxa'],$l['liquido'],$l['detalhe_em'],$visto,$agora];
  $pdo->prepare("INSERT INTO bling_contas(tipo,id,contato_id,contato_nome,contato_documento,historico,numero_documento,vencimento,emissao,competencia,valor,saldo,situacao,forma_pagamento_id,portador_id,categoria_id,origem_numero,origem_url,taxa,liquido,detalhe_em,visto_em,atualizado_em)
    VALUES(".implode(',',array_fill(0,23,'?')).") ON CONFLICT(tipo,id) DO UPDATE SET
    contato_id=excluded.contato_id,contato_nome=COALESCE(excluded.contato_nome,bling_contas.contato_nome),contato_documento=COALESCE(excluded.contato_documento,bling_contas.contato_documento),
    vencimento=excluded.vencimento,emissao=COALESCE(excluded.emissao,bling_contas.emissao),
    valor=excluded.valor,situacao=excluded.situacao,
    forma_pagamento_id=excluded.forma_pagamento_id,portador_id=COALESCE(excluded.portador_id,bling_contas.portador_id),categoria_id=COALESCE(excluded.categoria_id,bling_contas.categoria_id),
    origem_numero=excluded.origem_numero,origem_url=excluded.origem_url,
    taxa=COALESCE(excluded.taxa,bling_contas.taxa),liquido=COALESCE(excluded.liquido,bling_contas.liquido),
    detalhe_em=CASE WHEN bling_contas.situacao<>excluded.situacao OR bling_contas.valor<>excluded.valor THEN NULL ELSE bling_contas.detalhe_em END,
    visto_em=excluded.visto_em,atualizado_em=excluded.atualizado_em")->execute($vals);
}

/* Plano 262: contato EXCLUÍDO no Bling (`situacao:'E'`) não vem no lote
   `idsContatos[]` mas vem no GET individual — produção ficou 2 dias com o `pagar` em
   `parcial` por uma única conta ('Parte de Pro-labore', 03/09/2026). O lote continua
   sendo o caminho normal; o individual só cobre o que o lote omitiu. `$rows` não vazio sem
   nenhum id pedido = filtro ignorado → não grava nada. */
function _fin_sync_nomes(PDO $pdo,string $tipo,string $de,string $ate,callable $sobra):void{
  $agora=date('c');
  $pdo->prepare("UPDATE bling_contas SET contato_nome=(SELECT nome FROM bling_contatos b WHERE b.id=bling_contas.contato_id),atualizado_em=? WHERE tipo=? AND vencimento BETWEEN ? AND ? AND contato_nome IS NULL AND contato_id IN (SELECT id FROM bling_contatos WHERE TRIM(nome)<>'')")->execute([$agora,$tipo,$de,$ate]);
  $up=$pdo->prepare('INSERT INTO bling_contatos(id,nome,atualizado_em) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET nome=excluded.nome,atualizado_em=excluded.atualizado_em');
  $set=$pdo->prepare("UPDATE bling_contas SET contato_nome=?,atualizado_em=? WHERE tipo=? AND contato_id=? AND contato_nome IS NULL");
  while($sobra()>2){
    $q=$pdo->prepare("SELECT DISTINCT contato_id FROM bling_contas WHERE tipo=? AND vencimento BETWEEN ? AND ? AND contato_id IS NOT NULL AND contato_nome IS NULL LIMIT 100");$q->execute([$tipo,$de,$ate]);
    $ids=array_map('intval',$q->fetchAll(PDO::FETCH_COLUMN));if(!$ids)return;
    $rows=bling_get('/contatos',['idsContatos'=>$ids,'limite'=>100],10);
    if($rows===null)return;   // rede/5xx/429 repetido: fica para a próxima rodada
    $nomes=[];foreach($rows as $r){$id=(int)($r['id']??0);$nome=trim((string)($r['nome']??''));if($id>0&&$nome!=='')$nomes[$id]=$nome;}
    $acertou=false;foreach($ids as $id)if(isset($nomes[$id])){$acertou=true;break;}
    if(!$acertou&&$rows)return;
    $rede=false;
    foreach($ids as $id){
      if(isset($nomes[$id])||$sobra()<=2)continue;
      $d=bling_get("/contatos/$id",[],10);   // Plano 262: excluído não vem no lote, mas vem no GET individual
      if(is_array($d))$nomes[$id]=trim((string)($d['nome']??''));   // veio (com ou sem nome): '' também fecha a pendência
      elseif(bling_ultimo_status()===404)$nomes[$id]='';   // sumiu de vez: não fica pendente para sempre
      else{$rede=true;break;}   // rede/5xx/429: fica para a próxima rodada
    }
    foreach($nomes as $id=>$nome)if($nome!=='')$up->execute([$id,$nome,$agora]);
    foreach($nomes as $id=>$nome)$set->execute([$nome,$agora,$tipo,$id]);
    if($rede)return;   // não repete o lote contra a mesma rede caída dentro da rodada
  }
}

function financeiro_sincronizar(PDO $pdo,string $tipo,string $de,string $ate,int $orcamentoSeg=20):array{
  $pdo->prepare('INSERT OR IGNORE INTO financeiro_sync(tipo) VALUES(?)')->execute([$tipo]);
  $agora=time();$token=bin2hex(random_bytes(8));
  $lock=$pdo->prepare('UPDATE financeiro_sync SET lock_ate=?,lock_token=? WHERE tipo=? AND lock_ate < ?');
  $lock->execute([$agora+$orcamentoSeg+40,$token,$tipo,$agora]);   // lease > orçamento: o dono termina antes de perder o lock
  if(!$lock->rowCount())return['em_andamento'=>true];
  $inicio=microtime(true);$paginas=0;$linhas=0;
  $sobra=fn():float=>$orcamentoSeg-(microtime(true)-$inicio);
  $parcial=function(int $pend=0) use(&$paginas,&$linhas):array{return['ok'=>true,'parcial'=>true,'paginas'=>$paginas,'linhas'=>$linhas,'pendentes'=>$pend,'concluido_em'=>null];};
  try{
    /* closeCursor em TODO fetch() de linha única deste caminho (Plano 256): no SQLite em
       WAL, um cursor não esgotado mantém a TRANSAÇÃO DE LEITURA aberta; se outro processo
       commita nesse meio-tempo (o webhook gravando o audit da cutucada), o primeiro WRITE
       desta conexão morre NA HORA com "database is locked" (BUSY_SNAPSHOT) — e busy_timeout
       não se aplica. Provado em produção em 01/09 (bt=5000 ativo e locked em 1 s no upsert). */
    $st=$pdo->prepare('SELECT * FROM financeiro_sync WHERE tipo=?');$st->execute([$tipo]);$sync=$st->fetch();$st->closeCursor();
    /* pagina=0 também representa uma lista terminada com enriquecimento pendente. Nesse
       caso continuamos os detalhes; uma janela concluída inicia uma varredura nova. */
    $nova=$sync['de']!==$de||$sync['ate']!==$ate||!$sync['iniciado_em']||((int)$sync['pagina']===0&&!empty($sync['concluido_em']));
    if($nova){$iniciado=_fin_sync_agora();$pagina=1;$pdo->prepare('UPDATE financeiro_sync SET de=?,ate=?,pagina=1,iniciado_em=?,concluido_em=NULL,erro=NULL WHERE tipo=?')->execute([$de,$ate,$iniciado,$tipo]);}
    else{$iniciado=(string)$sync['iniciado_em'];$pagina=(int)$sync['pagina'];}
    if($sobra()<4)return $parcial();
    financeiro_refs();   // formas/categorias/contas financeiras (só LISTAS, cache 24 h): o GET da tela lê apenas o cache
    $formas=[];          // receber: taxas por forma, sob demanda (1 detalhe por forma NOVA, cache 24 h); null = desconhecida
    while($pagina>0){
      if($sobra()<3)return $parcial();
      $rows=bling_contas($tipo,financeiro_params($tipo,$de,$ate,null,$pagina));
      if($rows===null){$msg='Bling não respondeu (HTTP '.bling_ultimo_status().')';$pdo->prepare('UPDATE financeiro_sync SET erro=? WHERE tipo=?')->execute([$msg,$tipo]);return['ok'=>false,'erro'=>$msg];}
      if($tipo==='receber'){
        $novas=[];foreach($rows as $r){$fid=(int)($r['formaPagamento']['id']??0);if($fid>0&&!array_key_exists($fid,$formas))$novas[$fid]=true;}
        // sem margem para as taxas desta página: devolve parcial ANTES de gravar (a página é rebuscada na próxima chamada)
        if($novas&&$sobra()<2+0.6*count($novas))return $parcial();
        foreach(array_keys($novas) as $fid)$formas[$fid]=['id'=>$fid,'taxas'=>financeiro_forma_taxas($fid)];
      }
      foreach($rows as $r)_fin_sync_upsert($pdo,financeiro_linha($tipo,$r,$formas,null),$iniciado);
      $linhas+=count($rows);$paginas++;$pagina++;
      if(count($rows)<100){$pagina=0;$pdo->prepare('UPDATE financeiro_sync SET pagina=0,erro=NULL WHERE tipo=?')->execute([$tipo]);break;}
      $pdo->prepare('UPDATE financeiro_sync SET pagina=?,erro=NULL WHERE tipo=?')->execute([$pagina,$tipo]);
    }
    $pdo->prepare('DELETE FROM bling_contas WHERE tipo=? AND vencimento BETWEEN ? AND ? AND visto_em < ?')->execute([$tipo,$de,$ate,$iniciado]);
    /* Plano 254 — NOMES ANTES dos detalhes, e em LOTE. A ordem antiga (186 detalhes de pagar,
       1 chamada cada, e os nomes só depois) nunca chegava aos nomes com orçamento de 20 s: em
       produção, 31/08/2026, 100% das 281 contas a pagar estavam sem contato_nome. */
    _fin_sync_nomes($pdo,$tipo,$de,$ate,$sobra);
    /* Detalhe (histórico/competência/saldo…) para os DOIS tipos — o receber também tem
       `historico` no GET /contas/receber/{id} (spec conferida em 31/08) e a tela o mostra. */
    while($sobra()>1.5){$q=$pdo->prepare("SELECT * FROM bling_contas WHERE tipo=? AND vencimento BETWEEN ? AND ? AND detalhe_em IS NULL ORDER BY vencimento DESC,id DESC LIMIT 1");$q->execute([$tipo,$de,$ate]);$l=$q->fetch();$q->closeCursor();if(!$l)break;
      $det=bling_conta_detalhe($tipo,(int)$l['id']);
      if($det){financeiro_espelho_upsert($pdo,financeiro_aplicar_detalhe($l,$det),$l['visto_em']);}
      elseif(bling_ultimo_status()===404){$pdo->prepare("UPDATE bling_contas SET detalhe_em=? WHERE tipo=? AND id=?")->execute([date('c'),$tipo,(int)$l['id']]);}   // sumiu do Bling: não tenta para sempre
      else break;}   // rede/5xx/429 repetido: SÓ este laço para; o resto da rodada segue e fica para a próxima
    $pq=$pdo->prepare("SELECT COUNT(*) FROM bling_contas WHERE tipo=? AND vencimento BETWEEN ? AND ? AND (detalhe_em IS NULL OR (contato_id IS NOT NULL AND contato_nome IS NULL)".($tipo==='receber'?" OR (taxa IS NULL AND forma_pagamento_id IS NOT NULL)":"").")");
    $pq->execute([$tipo,$de,$ate]);$pend=(int)$pq->fetchColumn();
    if($pend>0)return $parcial($pend);
    $fim=date('c');$pdo->prepare('UPDATE financeiro_sync SET concluido_em=?,erro=NULL WHERE tipo=?')->execute([$fim,$tipo]);
    return['ok'=>true,'parcial'=>false,'paginas'=>$paginas,'linhas'=>$linhas,'pendentes'=>0,'concluido_em'=>$fim];
  }finally{
    /* try/catch próprio: uma falha AQUI (ex.: banco ocupado na hora de soltar o lock)
       substituiria a exceção REAL do bloco de cima — foi o que escondeu a causa raiz na
       prova de 01/09 (o audit mostrava a linha do finally). O lock com lease expira
       sozinho; não soltar agora é recuperável, mascarar a exceção não. */
    try{$pdo->prepare('UPDATE financeiro_sync SET lock_ate=0 WHERE tipo=? AND lock_token=?')->execute([$tipo,$token]);}
    catch(Throwable $e){if(function_exists('audit'))audit('financeiro_sync_lock_solto_falhou',null,substr($e->getMessage(),0,120));}
  }
}

/* Plano 256 — a CUTUCADA: o Bling não tem webhook de CONTAS, mas o servidor recebe
   webhooks de PEDIDO (Bling e Loja Integrada) o dia inteiro — eles viram o relógio do
   espelho financeiro, no lugar do agendador do GitHub (que atrasa horas neste repo).
   Chamada via register_shutdown_function nos webhooks, DEPOIS da autenticação deles:
   roda quando a resposta já foi montada, e um POST fire-and-forget (timeout de 0,6 s)
   dispara o sync num PROCESSO NOVO via api/financeiro.php + X-Sync-Token — o webhook
   nunca espera o sync (orçamento de 5 s do Bling intacto; o destino usa
   ignore_user_abort para seguir depois que este curl desistir de esperar).
   Guardas: só cutuca se o espelho estiver velho (>15 min) e no máximo 1 vez a cada
   5 min (cooldown em bling_cache) — webhook em rajada não vira rajada de sync (o lock
   do próprio sync é a terceira barreira). Config ausente (token/URL) = desligado.
   O cron do Actions continua como reserva para a madrugada sem webhook. Nunca lança. */
function financeiro_cutucar_sync(): void {
  try {
    $cfg = $GLOBALS['CFG'] ?? [];
    $token = (string)($cfg['FINANCEIRO_SYNC_TOKEN'] ?? '');
    $base = rtrim((string)($cfg['PAINEL_URL'] ?? ''), '/');
    if ($token === '' || $base === '') return;
    $pdo = db();
    $cd = $pdo->prepare('SELECT 1 FROM bling_cache WHERE chave=? AND atualizado_em >= ?');
    $cd->execute(['fin_cutucada', time() - 300]);
    $emCooldown = (bool) $cd->fetch(); $cd->closeCursor();   // cursor aberto = read-txn presa (ver nota no sync)
    if ($emCooldown) return;
    $corte = date('c', time() - 900);
    $st = $pdo->prepare('SELECT tipo FROM financeiro_sync WHERE concluido_em IS NOT NULL AND concluido_em >= ?');
    $st->execute([$corte]);
    $frescos = $st->fetchAll(PDO::FETCH_COLUMN);
    $velhos = array_values(array_diff(['pagar', 'receber'], $frescos));
    if (!$velhos) return;
    $pdo->prepare('INSERT INTO bling_cache(chave,json,atualizado_em) VALUES(?,?,?)
      ON CONFLICT(chave) DO UPDATE SET atualizado_em=excluded.atualizado_em')
      ->execute(['fin_cutucada', '1', time()]);
    // UM disparo com os tipos em CSV — o modo async os roda EM SÉRIE: dois processos
    // gêmeos gravando páginas ao mesmo tempo davam "database is locked" (prova de 01/09).
    _fin_disparar_sync(implode(',', $velhos));
    if (function_exists('audit')) audit('financeiro_cutucada', null, implode(',', $velhos));
  } catch (Throwable $e) { /* a cutucada nunca pode derrubar um webhook */ }
}

/* Plano 256 — o POST fire-and-forget a si mesmo, usado pela cutucada (enc=0) e pelo
   ENCADEAMENTO (api/financeiro.php: rodada parcial no caminho do token dispara a próxima
   com enc+1 — de madrugada não chega outro webhook para continuar a rodada, foi o que a
   primeira prova em produção mostrou: pagar parou na página 2). O timeout de 0,6 s é o
   caminho feliz: o destino segue sozinho com ignore_user_abort. Nunca lança. */
function _fin_disparar_sync(string $tipo, int $enc = 0): void {
  $cfg = $GLOBALS['CFG'] ?? [];
  $token = (string)($cfg['FINANCEIRO_SYNC_TOKEN'] ?? '');
  $base = rtrim((string)($cfg['PAINEL_URL'] ?? ''), '/');
  if ($token === '' || $base === '') return;
  $ch = curl_init("$base/api/financeiro.php");
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_NOSIGNAL => true,
    CURLOPT_CONNECTTIMEOUT_MS => 400, CURLOPT_TIMEOUT_MS => 600,
    CURLOPT_HTTPHEADER => ['X-Sync-Token: ' . $token, 'Content-Type: application/json'],
    CURLOPT_POSTFIELDS => json_encode(['action' => 'sync', 'tipo' => $tipo, 'enc' => $enc])]);
  @curl_exec($ch);
}
