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
if (!csrf_check($in['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);
$action = (string) ($in['action'] ?? '');
$live   = !empty($in['live']);

// Decisão do operador 2026-07-06: o painel é ESPELHO — não altera produto/estoque.
// As ações ficam no código (histórico/reativação consciente), mas são recusadas aqui.
$PRODUTO_RO = ['set_estoque', 'set_ativo', 'delete_produto', 'create_produto', 'update_produto'];
if (in_array($action, $PRODUTO_RO, true)) {
  loja_audit(['user' => $u['email'] ?? $u['role'], 'action' => $action, 'result' => 'blocked_readonly']);
  http_response_code(403);
  exit(json_encode(['ok' => false, 'error' => 'Escrita de produto desativada — o painel é espelho da Loja Integrada (decisão 2026-07-06). Altere na própria LI.'], JSON_UNESCAPED_UNICODE));
}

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
  // produto/<id> só aceita GET/PUT (PATCH=405) e PUT é REPLACE — read-modify-write pra não apagar
  // nome/preço/etc.: lê o objeto inteiro, troca só 'ativo', e devolve por PUT (verificado: 200).
  $pid = preg_replace('/[^0-9]/', '', (string) ($in['produto_id'] ?? ''));
  if ($pid === '') { http_response_code(400); exit('{"ok":false,"error":"produto_id inválido"}'); }
  [$gst, $cur] = loja_get("produto/$pid");
  if ($gst !== 200 || !is_array($cur)) { http_response_code(502); exit(json_encode(['ok' => false, 'error' => 'não consegui ler o produto na LI', 'status' => $gst], JSON_UNESCAPED_UNICODE)); }
  unset($cur['resource_uri']);
  $cur['ativo'] = !empty($in['ativo']);
  $req = ['PUT', "produto/$pid", $cur];
} elseif ($action === 'delete_produto') {
  // A LI NÃO aceita DELETE em produto (probe deu 405; Allow: GET, PUT). "Excluir" = soft-delete:
  // PUT com removido=true → produto vai pra LIXEIRA da loja (reversível lá). Read-modify-write.
  $pid = preg_replace('/[^0-9]/', '', (string) ($in['produto_id'] ?? ''));
  if ($pid === '') { http_response_code(400); exit('{"ok":false,"error":"produto_id inválido"}'); }
  [$gst, $cur] = loja_get("produto/$pid");
  if ($gst !== 200 || !is_array($cur)) { http_response_code(502); exit(json_encode(['ok' => false, 'error' => 'não consegui ler o produto na LI', 'status' => $gst], JSON_UNESCAPED_UNICODE)); }
  unset($cur['resource_uri']);
  $cur['removido'] = true;
  $req = ['PUT', "produto/$pid", $cur];
} elseif ($action === 'create_produto') {
  $nome = trim((string) ($in['nome'] ?? ''));
  if ($nome === '') { http_response_code(400); exit('{"ok":false,"error":"nome obrigatório"}'); }
  $body = ['nome' => $nome, 'ativo' => !empty($in['ativo'])];
  if (!empty($in['sku'])) $body['sku'] = (string) $in['sku'];
  $req = ['POST', 'produto/', $body];
} elseif ($action === 'update_produto') {
  // Editor de produto (Fase 1): produto só aceita PUT (replace) — read-modify-write com
  // WHITELIST de campos editáveis (não deixa campo arbitrário/calculado passar).
  $pid = preg_replace('/[^0-9]/', '', (string) ($in['produto_id'] ?? ''));
  $fields = $in['fields'] ?? null;
  if ($pid === '' || !is_array($fields) || !$fields) { http_response_code(400); exit('{"ok":false,"error":"produto_id/fields inválidos"}'); }
  $ALLOW_FIELDS = ['nome', 'descricao_completa', 'sku', 'preco_custo', 'preco_cheio', 'preco_promocional', 'preco_sob_consulta', 'ativo', 'destaque', 'usado', 'gtin', 'mpn', 'ncm', 'peso', 'altura', 'largura', 'profundidade', 'estoque_gerenciado', 'seo_title', 'seo_description', 'url_video_youtube', 'categorias', 'marca', 'icms_origin_code'];
  [$gst, $cur] = loja_get("produto/$pid");
  if ($gst !== 200 || !is_array($cur)) { http_response_code(502); exit(json_encode(['ok' => false, 'error' => 'não consegui ler o produto na LI', 'status' => $gst], JSON_UNESCAPED_UNICODE)); }
  unset($cur['resource_uri']);
  foreach ($fields as $k => $v) { if (in_array($k, $ALLOW_FIELDS, true)) $cur[$k] = $v; }
  $req = ['PUT', "produto/$pid", $cur];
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
