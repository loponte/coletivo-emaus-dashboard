<?php
/* api/loja_write.php — ESCRITA na Loja Integrada. GUARDRAILS:
   - dry-run por padrão (live!=1 → devolve o que SERIA enviado, nada vai à LI);
   - só admin/loja escrevem;
   - toda escrita é logada (loja_audit). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/loja_client.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!in_array($u['role'], ['admin', 'loja'], true)) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$in = json_decode(file_get_contents('php://input'), true);
if (!is_array($in)) { http_response_code(400); exit('{"ok":false,"error":"payload inválido"}'); }
$action = (string) ($in['action'] ?? '');
$live   = !empty($in['live']);

// monta [method, path, body] por ação. NADA é enviado ainda.
$req = null;
if ($action === 'set_estoque') {
  // SPIKE 2026-06-30: produto_estoque é endereçado pelo id do PRODUTO (resource_uri =
  // /produto_estoque/<produto_id>); o filtro ?produto= é ignorado pela API.
  // A LI aceita só GET/PUT nesse recurso (PATCH dá 405) — PUT parcial com {quantidade} basta (200).
  $pid = preg_replace('/[^0-9]/', '', (string) ($in['produto_id'] ?? ''));
  $qtd = (int) ($in['quantidade'] ?? -1);
  if ($pid === '' || $qtd < 0) { http_response_code(400); exit('{"ok":false,"error":"produto_id/quantidade inválidos"}'); }
  $req = ['PUT', "produto_estoque/$pid", ['quantidade' => $qtd]];
} elseif ($action === 'set_ativo') {
  // TODO 026: produto/<id> aceita só GET/PUT (PATCH=405). Mas PUT é REPLACE — um PUT parcial
  // {ativo} pode zerar nome/preço/etc. Ao implementar 026, fazer read-modify-write:
  // GET produto/<id> → setar 'ativo' no objeto inteiro → PUT. (Deixado em PATCH = 405 inócuo até lá.)
  $pid = preg_replace('/[^0-9]/', '', (string) ($in['produto_id'] ?? ''));
  $ativo = !empty($in['ativo']);
  if ($pid === '') { http_response_code(400); exit('{"ok":false,"error":"produto_id inválido"}'); }
  $req = ['PATCH', "produto/$pid", ['ativo' => $ativo]];
} elseif ($action === 'create_produto') {
  $nome = trim((string) ($in['nome'] ?? ''));
  if ($nome === '') { http_response_code(400); exit('{"ok":false,"error":"nome obrigatório"}'); }
  $body = ['nome' => $nome, 'ativo' => !empty($in['ativo'])];
  if (!empty($in['sku'])) $body['sku'] = (string) $in['sku'];
  $req = ['POST', 'produto/', $body];
} else {
  http_response_code(400); exit('{"ok":false,"error":"ação desconhecida"}');
}

[$method, $path, $body] = $req;
$audit = ['user' => $u['email'] ?? $u['role'], 'action' => $action, 'method' => $method, 'path' => $path, 'body' => $body, 'live' => $live];

if (!$live) {
  loja_audit($audit + ['result' => 'dry-run']);
  echo json_encode(['ok' => true, 'live' => false, 'preview' => ['method' => $method, 'path' => $path, 'body' => $body],
    'message' => 'Simulação — isto SERIA enviado à Loja Integrada. Confirme para gravar.'], JSON_UNESCAPED_UNICODE);
  exit;
}

[$st, $j] = loja_write_req($method, $path, $body);
$okw = $st >= 200 && $st < 300;
loja_audit($audit + ['result' => $okw ? 'ok' : 'fail', 'status' => $st]);
http_response_code($okw ? 200 : 502);
echo json_encode(['ok' => $okw, 'live' => true, 'status' => $st, 'data' => $j], JSON_UNESCAPED_UNICODE);
