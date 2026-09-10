<?php
/* api/cadastro.php — borda HTTP do cadastro e venda física (Plano 250). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
require_once __DIR__ . '/../inc/bling_client.php';
require_once __DIR__ . '/../inc/bling_produtos_sync.php';
require_once __DIR__ . '/../inc/cadastro.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$temToken = $metodo === 'POST' && isset($_SERVER['HTTP_X_SYNC_TOKEN']);
$body = $metodo === 'POST' ? body_json() : [];
$tokenCfg = (string)($GLOBALS['CFG']['FINANCEIRO_SYNC_TOKEN'] ?? '');
$tokenOk = $temToken && $tokenCfg !== '' && hash_equals($tokenCfg, (string)$_SERVER['HTTP_X_SYNC_TOKEN']);
if ($temToken && !$tokenOk) json_out(['ok'=>false,'message'=>'forbidden'], 403);
if ($temToken && ($body['action'] ?? '') !== 'sync_produtos') json_out(['ok'=>false,'message'=>'forbidden'], 403);
$u = $temToken ? ['email'=>'cron','role'=>'admin'] : current_user();
if (!$u) json_out(['ok'=>false,'message'=>'auth'], 401);
if (!$temToken && !role_can((string)$u['role'], 'cadastro')) json_out(['ok'=>false,'message'=>'forbidden'], 403);

if ($metodo === 'GET') {
  /* Plano 274 — libera a sessão antes de consultar o espelho/Bling. */
  if (isset($_GET['clientes'])) {
    session_write_close();
    json_out(['ok'=>true] + cadastro_buscar_clientes((string)$_GET['clientes']));
  }
  if (isset($_GET['contato'])) {
    session_write_close(); $id = (int)$_GET['contato']; $c = bling_contato($id);
    if (!$c || (int)($c['id'] ?? 0) !== $id) json_out(['ok'=>false,'message'=>'Cliente não encontrado no Bling.'], 404);
    json_out(['ok'=>true,'cliente'=>cadastro_cliente_shape($c, true)]);
  }
  if (isset($_GET['ref'])) {
    session_write_close();
    $ref = cadastro_ref(); $sug = null;
    $primeiro = mb_strtolower(explode(' ', trim((string)$u['name']))[0] ?? '');
    foreach ($ref['vendedores'] as $v) {
      $pv = mb_strtolower(explode(' ', trim((string)$v['nome']))[0] ?? '');
      if ($primeiro !== '' && $pv === $primeiro) { $sug = (int)$v['id']; break; }
    }
    bling_produtos_cutucar();
    json_out(['ok'=>true] + $ref + ['sugestao_vendedor_id'=>$sug,'sync'=>bling_produtos_estado(db())]);
  }
  if (array_key_exists('produtos', $_GET)) {
    $q = trim((string)$_GET['produtos']); session_write_close();
    $r = cadastro_buscar_produtos($q);
    json_out(['ok'=>true] + $r + ['sync'=>bling_produtos_estado(db())]);
  }
  if (isset($_GET['lista'])) {
    session_write_close();
    $rows = db()->query("SELECT id,criado_em,nome,telefone,bling_numero,total,status,criado_por_nome
      FROM cadastros WHERE NOT (contato_reutilizado=1 AND bling_numero IS NULL)
      ORDER BY criado_em DESC,id DESC LIMIT 30")->fetchAll();
    foreach ($rows as &$r) { $r['id']=(int)$r['id']; $r['bling_numero']=$r['bling_numero']===null?null:(int)$r['bling_numero'];
      $r['total']=$r['total']===null?null:(float)$r['total']; }
    json_out(['ok'=>true,'cadastros'=>$rows]);
  }
  json_out(['ok'=>false,'message'=>'modo inválido'], 400);
}

if ($metodo !== 'POST') json_out(['ok'=>false,'message'=>'método inválido'], 405);
if (($body['action'] ?? '') === 'sync_produtos') {
  if (!$temToken && !csrf_check($body['csrf'] ?? null)) json_out(['ok'=>false,'message'=>'csrf'], 403);
  session_write_close(); ignore_user_abort(true); set_time_limit(60);
  $estado = bling_produtos_estado(db());
  if ($temToken && $estado['fresco'] && empty($body['forcar'])) json_out(['ok'=>true,'pulado'=>'fresco','estado'=>$estado]);
  try { $r = bling_produtos_sincronizar(db(), 20); }
  catch (Throwable $e) { audit('bling_produtos_sync_erro',$u['email']??null,substr($e->getMessage(),0,180)); json_out(['ok'=>false,'message'=>'Falha ao sincronizar produtos.'],500); }
  if (empty($r['ok']) && empty($r['em_andamento'])) json_out($r + ['estado'=>bling_produtos_estado(db())], 502);
  json_out($r + ['estado'=>bling_produtos_estado(db())]);
}
if (($body['action'] ?? '') === 'remover') {
  if (!csrf_check($body['csrf'] ?? null)) json_out(['ok'=>false,'message'=>'csrf'], 403);
  $id = (int)($body['id'] ?? 0);
  if ($id <= 0) json_out(['ok'=>false,'message'=>'id inválido'], 400);
  session_write_close();
  db()->prepare('DELETE FROM cadastros WHERE id=?')->execute([$id]);
  audit('cadastro_removido', $u['email'] ?? null, "id=$id");
  json_out(['ok'=>true]);
}
if (!csrf_check($body['csrf'] ?? null)) json_out(['ok'=>false,'message'=>'csrf'], 403);
unset($body['csrf']);
session_write_close();
$valid = cadastro_validar($body);
if (isset($valid['campo'])) json_out(['ok'=>false,'message'=>$valid['message'],'campo'=>$valid['campo']], 400);
try {
  [$status, $json] = cadastro_salvar($u, $valid);
  json_out($json, $status);
} catch (Throwable $e) {
  audit('cadastro_erro', $u['email'] ?? null, substr($e->getMessage(), 0, 180));
  json_out(['ok'=>false,'message'=>'Não foi possível concluir o cadastro.'], 500);
}
