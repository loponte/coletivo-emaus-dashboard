<?php
/* api/financeiro.php — borda HTTP do espelho financeiro (Plano 251). */
declare(strict_types=1);
require_once __DIR__.'/../inc/bootstrap.php';
require_once __DIR__.'/../inc/bling_client.php';
require_once __DIR__.'/../inc/financeiro.php';
header('Cache-Control: no-store');

function financeiro_data_valida(string $v):bool{
  if(!preg_match('/^\d{4}-\d{2}-\d{2}$/',$v))return false;[$a,$m,$d]=array_map('intval',explode('-',$v));return checkdate($m,$d,$a);
}
function financeiro_detalhe_json(array $r):array{return[
  'historico'=>$r['historico']??null,'saldo'=>isset($r['saldo'])?(float)$r['saldo']:null,
  'emissao'=>$r['emissao']??$r['dataEmissao']??null,'vencimento_original'=>$r['vencimentoOriginal']??null,
  'competencia'=>$r['competencia']??null,'categoria_id'=>isset($r['categoria_id'])?(int)$r['categoria_id']:(isset($r['categoria']['id'])?(int)$r['categoria']['id']:null),
  'portador_id'=>isset($r['portador_id'])?(int)$r['portador_id']:(isset($r['portador']['id'])?(int)$r['portador']['id']:null),
  'documento'=>$r['numero_documento']??$r['numeroDocumento']??null];}

/* Plano 254 — caminho do CRON (GitHub Actions, .github/workflows/financeiro-sync.yml): o header
   X-Sync-Token igual a $CFG['FINANCEIRO_SYNC_TOKEN'] libera SÓ o POST action=sync, sem sessão e
   sem CSRF. Token vazio na config = caminho desligado. Header presente e errado = 401 (não cai na
   sessão). Existe porque o Bling não tem webhook de contas: sem isto o espelho só atualizava
   quando alguém abria a aba. */
function financeiro_token_cron_ok():bool{
  $cfg=(string)($GLOBALS['CFG']['FINANCEIRO_SYNC_TOKEN']??'');$h=(string)($_SERVER['HTTP_X_SYNC_TOKEN']??'');
  return $cfg!==''&&$h!==''&&hash_equals($cfg,$h);
}
$metodo=$_SERVER['REQUEST_METHOD']??'GET';
$cron=$metodo==='POST'&&isset($_SERVER['HTTP_X_SYNC_TOKEN']);
if($cron){if(!financeiro_token_cron_ok())json_out(['ok'=>false,'message'=>'Sessão expirada.'],401);$u=['email'=>'cron','role'=>'admin'];}
else{
  $u=current_user();if(!$u)json_out(['ok'=>false,'message'=>'Sessão expirada.'],401);
  if(!role_can((string)$u['role'],'gestao')||!gestao_sub_can((string)$u['role'],'financeiro'))json_out(['ok'=>false,'message'=>'Sem acesso.'],403);
}
$pdo=db();

if($metodo==='GET'){
  session_write_close();
  if(array_key_exists('contatos',$_GET))json_out(['ok'=>true,'contatos'=>financeiro_buscar_contatos($pdo,(string)$_GET['contatos'])]);
  $tipo=(string)($_GET['tipo']??'');if(!in_array($tipo,['pagar','receber'],true))json_out(['ok'=>false,'message'=>'tipo inválido.'],400);
  if(array_key_exists('detalhe',$_GET)){
    $raw=(string)$_GET['detalhe'];if(!preg_match('/^[1-9]\d*$/',$raw))json_out(['ok'=>false,'message'=>'detalhe inválido.'],400);$id=(int)$raw;
    $st=$pdo->prepare('SELECT * FROM bling_contas WHERE tipo=? AND id=?');$st->execute([$tipo,$id]);$linha=$st->fetch();
    if($linha&&!empty($linha['detalhe_em']))json_out(['ok'=>true,'detalhe'=>financeiro_detalhe_json($linha)]);
    $d=bling_conta_detalhe($tipo,$id);if($d===null)json_out(['ok'=>false,'message'=>'Bling não respondeu (HTTP '.bling_ultimo_status().')'],502);
    if($linha){$linha=financeiro_aplicar_detalhe($linha,$d);financeiro_espelho_upsert($pdo,$linha,$linha['visto_em']);}
    else{$linha=null;}   // conta que o espelho não conhece: responde o detalhe, mas não a inventa no espelho (quem grava é o sync)
    json_out(['ok'=>true,'detalhe'=>financeiro_detalhe_json($linha?:$d)]);
  }
  [$pd,$pa]=financeiro_janela_padrao(date('Y-m-d'));$de=(string)($_GET['de']??$pd);$ate=(string)($_GET['ate']??$pa);
  if(!financeiro_data_valida($de)||!financeiro_data_valida($ate)||$de>$ate)json_out(['ok'=>false,'message'=>'Período inválido.'],400);
  $sit=(string)($_GET['situacao']??'');if(!in_array($sit,['','1','2','atrasada'],true))json_out(['ok'=>false,'message'=>'situação inválida.'],400);
  $pag=(string)($_GET['pagina']??'1');if(!preg_match('/^[1-9]\d*$/',$pag)||(int)$pag>500)json_out(['ok'=>false,'message'=>'página inválida.'],400);
  $per=(int)($_GET['per']??50);if($per<20||$per>200)json_out(['ok'=>false,'message'=>'itens por página inválido.'],400);
  foreach(['categoria','forma'] as $k)if(isset($_GET[$k])&&$_GET[$k]!==''&&!preg_match('/^[1-9]\d*$/',(string)$_GET[$k]))json_out(['ok'=>false,'message'=>"$k inválida."],400);
  $f=['de'=>$de,'ate'=>$ate,'q'=>(string)($_GET['q']??''),'situacao'=>$sit,'categoria'=>(int)($_GET['categoria']??0),'forma'=>(int)($_GET['forma']??0),'pagina'=>(int)$pag,'per'=>$per,'hoje'=>date('Y-m-d')];
  $lista=financeiro_listar($pdo,$tipo,$f);$st=$pdo->prepare('SELECT * FROM financeiro_sync WHERE tipo=?');$st->execute([$tipo]);$s=$st->fetch()?:[];
  $sync=['concluido_em'=>$s['concluido_em']??null,'pagina'=>(int)($s['pagina']??0),'em_andamento'=>(int)($s['lock_ate']??0)>time(),'erro'=>$s['erro']??null,'de'=>$s['de']??null,'ate'=>$s['ate']??null];
  $refs=((int)$pag===1&&trim($f['q'])==='')||($_GET['refs']??'')==='1'?financeiro_refs_cache($pdo):null;
  json_out(['ok'=>true,'tipo'=>$tipo,'de'=>$de,'ate'=>$ate,'pagina'=>(int)$pag,'per'=>$per]+$lista+['sync'=>$sync,'refs'=>$refs]);
}

if($metodo!=='POST')json_out(['ok'=>false,'message'=>'Método não permitido.'],405);
$body=body_json();$acao=(string)($body['action']??'');$tipo=(string)($body['tipo']??'');
if($cron){if($acao!=='sync')json_out(['ok'=>false,'message'=>'Sem acesso.'],403);}   // Plano 254: o token só sincroniza
else{if(!csrf_check($body['csrf']??null))json_out(['ok'=>false,'message'=>'csrf'],403);session_write_close();}
if($acao==='sync'){
  if(!in_array($tipo,['pagar','receber'],true))json_out(['ok'=>false,'message'=>'tipo inválido.'],400);[$pd,$pa]=financeiro_janela_padrao(date('Y-m-d'));$de=(string)($body['de']??$pd);$ate=(string)($body['ate']??$pa);
  if(!financeiro_data_valida($de)||!financeiro_data_valida($ate)||$de>$ate)json_out(['ok'=>false,'message'=>'Período inválido.'],400);set_time_limit(60);
  if($cron)audit('financeiro_sync_cron',null,"$tipo $de..$ate".(isset($body['enc'])?' enc='.(int)$body['enc']:''));
  /* Plano 256 — modo ASSÍNCRONO (só a cutucada/encadeamento mandam `enc`): a 2ª prova em
     produção mostrou que ignore_user_abort NÃO segura o processo quando a cutucada
     fire-and-forget desiste em 0,6 s — o LiteSpeed mata o worker junto com a conexão e a
     rodada morria antes de gravar a 1ª página (pagar preso na página 2, zero elos). O
     conserto: responder JÁ e DESATRELAR (litespeed_finish_request em produção;
     fastcgi_finish_request no FPM; sem os dois — caso do php -S dos testes — segue
     atrelado, que lá ninguém mata). Depois roda a rodada em LAÇO até concluir ou ~4 min,
     e se ainda ficar parcial passa o bastão a um processo novo (enc+1, teto 5 ≈ 20 min,
     folga para a primeira carga). Bling fora (sem ok) ou lock alheio (em_andamento) param
     a corrente. O caminho SEM `enc` (workflow do Actions e a tela) segue síncrono,
     respondendo o JSON de sempre. */
  if($cron&&isset($body['enc'])){
    ignore_user_abort(true);set_time_limit(330);
    echo '{"ok":true,"async":true}';
    $via='nenhum';
    if(function_exists('litespeed_finish_request')){$via='ls';litespeed_finish_request();}
    elseif(function_exists('fastcgi_finish_request')){$via='fpm';fastcgi_finish_request();}
    else{@ob_end_flush();@flush();}
    /* Diagnóstico (Plano 256): `via` diz qual desatrelamento este PHP tem, e o _fim abaixo
       prova até onde o processo viveu — é o que separa "o laço rodou e o Bling travou" de
       "o servidor matou o worker junto com a conexão" sem shell no servidor. */
    audit('financeiro_sync_async',null,"$tipo via=$via sapi=".PHP_SAPI);
    $fim=time()+240;$elos=0;
    do{
      try{$r=financeiro_sincronizar($pdo,$tipo,$de,$ate);$elos++;}
      catch(Throwable $e){audit('financeiro_sync_erro','cron',substr($e->getMessage(),0,180));exit;}
    }while(!empty($r['ok'])&&!empty($r['parcial'])&&empty($r['em_andamento'])&&time()<$fim);
    $enc=(int)$body['enc'];
    audit('financeiro_sync_async_fim',null,"$tipo elos=$elos ok=".(int)!empty($r['ok'])." parcial=".(int)!empty($r['parcial'])." andamento=".(int)!empty($r['em_andamento']));
    if(!empty($r['ok'])&&!empty($r['parcial'])&&empty($r['em_andamento'])&&$enc<5)_fin_disparar_sync($tipo,$enc+1);
    exit;
  }
  try{$r=financeiro_sincronizar($pdo,$tipo,$de,$ate);}catch(Throwable $e){audit('financeiro_sync_erro',$u['email']??null,substr($e->getMessage(),0,180));json_out(['ok'=>false,'message'=>'Falha ao sincronizar o espelho.'],500);}
  if(!empty($r['em_andamento']))json_out(['ok'=>true,'em_andamento'=>true]);if(empty($r['ok']))json_out(['ok'=>false,'message'=>$r['erro']??'Bling não respondeu.'],502);
  json_out($r);
}
if($acao==='incluir'){
  if($tipo!=='pagar')json_out(['ok'=>false,'message'=>'Só é possível incluir conta a pagar.'],400);$conta=is_array($body['conta']??null)?$body['conta']:[];$conta['chave']=$body['chave']??'';
  try{[$status,$json]=financeiro_incluir($pdo,$u,$conta);json_out($json,$status);}catch(Throwable $e){audit('financeiro_incluir_erro',$u['email']??null,substr($e->getMessage(),0,180));json_out(['ok'=>false,'message'=>'Não foi possível incluir a conta.'],500);}
}
json_out(['ok'=>false,'message'=>'Ação inválida.'],400);
