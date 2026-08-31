<?php
/* api/cadastro.php — borda HTTP do cadastro e venda física (Plano 250). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
require_once __DIR__ . '/../inc/bling_client.php';
require_once __DIR__ . '/../inc/cadastro.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) json_out(['ok'=>false,'message'=>'auth'], 401);
if (!role_can((string)$u['role'], 'cadastro')) json_out(['ok'=>false,'message'=>'forbidden'], 403);

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
  if (isset($_GET['ref'])) {
    session_write_close();
    $ref = cadastro_ref(); $sug = null;
    $primeiro = mb_strtolower(explode(' ', trim((string)$u['name']))[0] ?? '');
    foreach ($ref['vendedores'] as $v) {
      $pv = mb_strtolower(explode(' ', trim((string)$v['nome']))[0] ?? '');
      if ($primeiro !== '' && $pv === $primeiro) { $sug = (int)$v['id']; break; }
    }
    json_out(['ok'=>true] + $ref + ['sugestao_vendedor_id'=>$sug]);
  }
  if (array_key_exists('produtos', $_GET)) {
    $q = trim((string)$_GET['produtos']); session_write_close();
    json_out(['ok'=>true,'produtos'=>mb_strlen($q)<2 ? [] : cadastro_buscar_produtos($q)]);
  }
  if (isset($_GET['lista'])) {
    session_write_close();
    $rows = db()->query("SELECT id,criado_em,nome,telefone,bling_numero,total,status,criado_por_nome
      FROM cadastros ORDER BY criado_em DESC,id DESC LIMIT 30")->fetchAll();
    foreach ($rows as &$r) { $r['id']=(int)$r['id']; $r['bling_numero']=$r['bling_numero']===null?null:(int)$r['bling_numero'];
      $r['total']=$r['total']===null?null:(float)$r['total']; }
    json_out(['ok'=>true,'cadastros'=>$rows]);
  }
  json_out(['ok'=>false,'message'=>'modo inválido'], 400);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok'=>false,'message'=>'método inválido'], 405);
$body = body_json();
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
