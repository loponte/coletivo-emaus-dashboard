<?php
/* inc/financeiro_sync.php — polling paginado do espelho do Plano 251. Sem HTTP. */
declare(strict_types=1);

function _fin_sync_agora():string{
  $m=microtime(true);return date('Y-m-d\\TH:i:s',(int)$m).sprintf('.%06d',(int)(($m-floor($m))*1000000)).date('P');
}

function _fin_sync_upsert(PDO $pdo,array $l,string $visto):void{
  $agora=date('c');$vals=[$l['tipo'],$l['id'],$l['contato_id'],$l['contato_nome'],$l['contato_documento'],$l['historico'],$l['numero_documento'],$l['vencimento'],$l['emissao'],$l['competencia'],$l['valor'],$l['saldo'],$l['situacao'],$l['forma_pagamento_id'],$l['portador_id'],$l['categoria_id'],$l['origem_numero'],$l['origem_url'],$l['taxa'],$l['liquido'],$l['detalhe_em'],$visto,$agora];
  $pdo->prepare("INSERT INTO bling_contas(tipo,id,contato_id,contato_nome,contato_documento,historico,numero_documento,vencimento,emissao,competencia,valor,saldo,situacao,forma_pagamento_id,portador_id,categoria_id,origem_numero,origem_url,taxa,liquido,detalhe_em,visto_em,atualizado_em)
    VALUES(".implode(',',array_fill(0,23,'?')).") ON CONFLICT(tipo,id) DO UPDATE SET
    contato_id=excluded.contato_id,contato_nome=COALESCE(excluded.contato_nome,bling_contas.contato_nome),contato_documento=COALESCE(excluded.contato_documento,bling_contas.contato_documento),
    historico=CASE WHEN bling_contas.situacao<>excluded.situacao OR bling_contas.valor<>excluded.valor THEN NULL ELSE bling_contas.historico END,
    numero_documento=CASE WHEN bling_contas.situacao<>excluded.situacao OR bling_contas.valor<>excluded.valor THEN NULL ELSE bling_contas.numero_documento END,
    vencimento=excluded.vencimento,emissao=COALESCE(excluded.emissao,bling_contas.emissao),competencia=CASE WHEN bling_contas.situacao<>excluded.situacao OR bling_contas.valor<>excluded.valor THEN NULL ELSE bling_contas.competencia END,
    valor=excluded.valor,saldo=CASE WHEN bling_contas.situacao<>excluded.situacao OR bling_contas.valor<>excluded.valor THEN NULL ELSE bling_contas.saldo END,situacao=excluded.situacao,
    forma_pagamento_id=excluded.forma_pagamento_id,portador_id=COALESCE(excluded.portador_id,bling_contas.portador_id),categoria_id=COALESCE(excluded.categoria_id,bling_contas.categoria_id),
    origem_numero=excluded.origem_numero,origem_url=excluded.origem_url,taxa=excluded.taxa,liquido=excluded.liquido,
    detalhe_em=CASE WHEN bling_contas.situacao<>excluded.situacao OR bling_contas.valor<>excluded.valor THEN NULL ELSE bling_contas.detalhe_em END,visto_em=excluded.visto_em,atualizado_em=excluded.atualizado_em")->execute($vals);
}

function financeiro_sincronizar(PDO $pdo,string $tipo,string $de,string $ate,int $orcamentoSeg=20):array{
  $pdo->prepare('INSERT OR IGNORE INTO financeiro_sync(tipo) VALUES(?)')->execute([$tipo]);$agora=time();
  $lock=$pdo->prepare('UPDATE financeiro_sync SET lock_ate=? WHERE tipo=? AND lock_ate < ?');$lock->execute([$agora+60,$tipo,$agora]);
  if(!$lock->rowCount())return['em_andamento'=>true];
  $inicio=microtime(true);$paginas=0;$linhas=0;
  try{
    $st=$pdo->prepare('SELECT * FROM financeiro_sync WHERE tipo=?');$st->execute([$tipo]);$sync=$st->fetch();
    /* pagina=0 também representa uma lista terminada com enriquecimento pendente. Nesse
       caso continuamos os detalhes; uma janela concluída inicia uma varredura nova. */
    $nova=$sync['de']!==$de||$sync['ate']!==$ate||!$sync['iniciado_em']||((int)$sync['pagina']===0&&!empty($sync['concluido_em']));
    if($nova){$iniciado=_fin_sync_agora();$pagina=1;$pdo->prepare('UPDATE financeiro_sync SET de=?,ate=?,pagina=1,iniciado_em=?,concluido_em=NULL,erro=NULL WHERE tipo=?')->execute([$de,$ate,$iniciado,$tipo]);}
    else{$iniciado=(string)$sync['iniciado_em'];$pagina=(int)$sync['pagina'];}
    financeiro_refs();   // formas/categorias/contas financeiras (só LISTAS, cache 24 h): o GET da tela lê apenas o cache
    $formas=[];   // receber: taxas por forma, resolvidas sob demanda (1 detalhe por forma NOVA, cache 24 h)
    while($pagina>0){$rows=bling_contas($tipo,financeiro_params($tipo,$de,$ate,null,$pagina));if($rows===null){$msg='Bling não respondeu (HTTP '.bling_ultimo_status().')';$pdo->prepare('UPDATE financeiro_sync SET erro=? WHERE tipo=?')->execute([$msg,$tipo]);return['ok'=>false,'erro'=>$msg];}
      if($tipo==='receber')foreach($rows as $r){$fid=(int)($r['formaPagamento']['id']??0);if($fid>0&&!isset($formas[$fid])){$formas[$fid]=['id'=>$fid,'taxas'=>financeiro_forma_taxas($fid)];usleep(350000);}}
      foreach($rows as $r)_fin_sync_upsert($pdo,financeiro_linha($tipo,$r,$formas,null),$iniciado);$linhas+=count($rows);$paginas++;$pagina++;
      if(count($rows)<100){$pagina=0;$pdo->prepare('UPDATE financeiro_sync SET pagina=0,erro=NULL WHERE tipo=?')->execute([$tipo]);break;}
      $pdo->prepare('UPDATE financeiro_sync SET pagina=?,erro=NULL WHERE tipo=?')->execute([$pagina,$tipo]);usleep(350000);
      if(microtime(true)-$inicio>=$orcamentoSeg)return['ok'=>true,'parcial'=>true,'paginas'=>$paginas,'linhas'=>$linhas,'pendentes'=>0,'concluido_em'=>null];
    }
    $pdo->prepare('DELETE FROM bling_contas WHERE tipo=? AND vencimento BETWEEN ? AND ? AND visto_em < ?')->execute([$tipo,$de,$ate,$iniciado]);
    if($tipo==='pagar'){
      while(microtime(true)-$inicio<$orcamentoSeg){$q=$pdo->prepare("SELECT * FROM bling_contas WHERE tipo='pagar' AND vencimento BETWEEN ? AND ? AND detalhe_em IS NULL ORDER BY vencimento DESC,id DESC LIMIT 1");$q->execute([$de,$ate]);$l=$q->fetch();if(!$l)break;
        $det=bling_conta_detalhe('pagar',(int)$l['id']);
        if($det){financeiro_espelho_upsert($pdo,financeiro_aplicar_detalhe($l,$det),$l['visto_em']);}
        elseif(bling_ultimo_status()===404){$pdo->prepare("UPDATE bling_contas SET detalhe_em=? WHERE tipo='pagar' AND id=?")->execute([date('c'),(int)$l['id']]);}   // sumiu do Bling: não tenta para sempre
        else break;   // rede/5xx: fica para a próxima rodada
        usleep(350000);}
      while(microtime(true)-$inicio<$orcamentoSeg){$q=$pdo->prepare("SELECT contato_id FROM bling_contas WHERE tipo='pagar' AND vencimento BETWEEN ? AND ? AND contato_id IS NOT NULL AND contato_nome IS NULL LIMIT 1");$q->execute([$de,$ate]);$cid=(int)$q->fetchColumn();if(!$cid)break;
        $c=$pdo->prepare('SELECT nome FROM bling_contatos WHERE id=?');$c->execute([$cid]);$nome=trim((string)($c->fetchColumn()?:''));
        if($nome===''){$rem=bling_contato($cid);$nome=trim((string)($rem['nome']??''));
          if($rem===null&&bling_ultimo_status()!==404)break;   // rede/5xx: fica para a próxima rodada
          if($nome!=='')$pdo->prepare('INSERT INTO bling_contatos(id,nome,atualizado_em) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET nome=excluded.nome,atualizado_em=excluded.atualizado_em')->execute([$cid,$nome,date('c')]);}
        // nome vazio ou contato apagado (404): grava '' para não ficar pendente para sempre — a tela mostra "—"
        $pdo->prepare("UPDATE bling_contas SET contato_nome=?,atualizado_em=? WHERE tipo='pagar' AND contato_id=? AND contato_nome IS NULL")->execute([$nome,date('c'),$cid]);usleep(350000);}
    }
    $pend=(int)$pdo->query("SELECT COUNT(*) FROM bling_contas WHERE tipo=".$pdo->quote($tipo)." AND vencimento BETWEEN ".$pdo->quote($de)." AND ".$pdo->quote($ate).($tipo==='pagar'?" AND (detalhe_em IS NULL OR (contato_id IS NOT NULL AND contato_nome IS NULL))":" AND 0"))->fetchColumn();
    if($pend>0)return['ok'=>true,'parcial'=>true,'paginas'=>$paginas,'linhas'=>$linhas,'pendentes'=>$pend,'concluido_em'=>null];
    $fim=date('c');$pdo->prepare('UPDATE financeiro_sync SET concluido_em=?,erro=NULL WHERE tipo=?')->execute([$fim,$tipo]);return['ok'=>true,'parcial'=>false,'paginas'=>$paginas,'linhas'=>$linhas,'pendentes'=>0,'concluido_em'=>$fim];
  }finally{$pdo->prepare('UPDATE financeiro_sync SET lock_ate=0 WHERE tipo=?')->execute([$tipo]);}
}
