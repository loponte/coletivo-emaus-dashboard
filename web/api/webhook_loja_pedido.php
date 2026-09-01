<?php
/* api/webhook_loja_pedido.php — recebe o Webhook Pedidos da Loja Integrada
   (Plano 063). PÚBLICO — a LI não tem sessão nossa; o único gate é o token
   compartilhado no header Authorization (formato Bearer, definido por ELES:
   ver docs). NUNCA gate por current_user()/role_can() aqui. Somente ESCRITA
   restrita ao upsert de 1 pedido — nenhuma outra ação. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');

function _bearer_token(): string {
  $h = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
  if ($h === '' && function_exists('apache_request_headers')) {
    // Alguns setups de Apache não repassam Authorization em $_SERVER por padrão.
    foreach (apache_request_headers() as $k => $v) {
      if (strcasecmp($k, 'Authorization') === 0) { $h = $v; break; }
    }
  }
  return (stripos($h, 'Bearer ') === 0) ? trim(substr($h, 7)) : '';
}

$expected = (string)($GLOBALS['CFG']['LOJA_WEBHOOK_TOKEN'] ?? '');
$got = _bearer_token();
if ($expected === '' || $got === '' || !hash_equals($expected, $got)) {
  audit('webhook_pedido_rejeitado', null, 'token ausente/incorreto · ip=' . client_ip());
  http_response_code(401);
  echo json_encode(['ok' => false, 'error' => 'auth']);
  exit;
}

/* Plano 256 — mesmo gancho do webhook do Bling: webhook autenticado cutuca o sync do
   espelho financeiro no shutdown, se ele estiver velho (guardas em financeiro_cutucar_sync). */
require_once __DIR__ . '/../inc/financeiro_sync.php';
register_shutdown_function('financeiro_cutucar_sync');

$raw = file_get_contents('php://input');
$payload = json_decode($raw ?: '', true);
if (!is_array($payload)) {
  http_response_code(400);
  echo json_encode(['ok' => false, 'error' => 'payload inválido']);
  exit;
}

// Dedup recomendado pela doc: só processa quando a situação de fato mudou
// (default true se o campo faltar — não queremos silenciosamente descartar dado).
// AUDITADO desde 17/08/2026: investigando "LI 70.855 × painel 70.854", este era o
// único caminho que descartava uma entrega SEM deixar rastro nenhum — se um pedido
// nascer fora do checkout padrão (ex.: criado no admin da LI) e a 1ª entrega vier
// com situacao_alterada=false, ele nunca entraria no banco e ninguém saberia onde
// procurar. O audit não muda o comportamento; só deixa o rastro.
$alterou = $payload['situacao']['situacao_alterada'] ?? true;
if (!$alterou) {
  audit('webhook_pedido_pulado', null,
        'situacao_alterada=false · numero=' . ($payload['numero'] ?? '?'));
  echo json_encode(['ok' => true, 'skip' => 'sem mudança de situação']);
  exit;
}

$pdo = clientes_db();
if (!$pdo) {
  http_response_code(503);
  echo json_encode(['ok' => false, 'error' => 'banco indisponível']);
  exit;
}

try {
  $numero = clientes_db_upsert_webhook_pedido($pdo, $payload);
  audit('webhook_pedido_ok', null, "numero=$numero tipo=" . ($payload['tipo'] ?? '?'));
  echo json_encode(['ok' => true, 'numero' => $numero]);
} catch (Throwable $e) {
  audit('webhook_pedido_erro', null, substr($e->getMessage(), 0, 200));
  http_response_code(500);
  echo json_encode(['ok' => false, 'error' => 'erro interno']);
}
