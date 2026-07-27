<?php
/* api/webhook_loja_produto.php — recebe o Webhook Produtos da Loja Integrada
   (Plano 152). PÚBLICO — a LI não tem sessão nossa; o único gate é o token
   compartilhado no header Authorization (formato Bearer, definido por ELES).
   NUNCA gate por current_user()/role_can() aqui. Somente ESCRITA restrita ao
   upsert de catálogo (tabela `produtos`) — nenhuma outra ação.

   Este é o caminho que mantém produto/preço/estoque frescos no painel SEM rodar o
   collector e SEM IA no meio: colaborador mexe na Loja Integrada -> a LI empurra
   pra cá -> sqlite do host. Ver README, tabela "quem mantém o painel atualizado". */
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
  audit('webhook_produto_rejeitado', null, 'token ausente/incorreto · ip=' . client_ip());
  http_response_code(401);
  echo json_encode(['ok' => false, 'error' => 'auth']);
  exit;
}

$raw = file_get_contents('php://input');
$payload = json_decode($raw ?: '', true);
if (!is_array($payload)) {
  http_response_code(400);
  echo json_encode(['ok' => false, 'error' => 'payload inválido']);
  exit;
}

$pdo = clientes_db();
if (!$pdo) {
  // 503 (não 500): a LI re-entrega, e é isso que queremos se o banco ainda não subiu.
  http_response_code(503);
  echo json_encode(['ok' => false, 'error' => 'banco indisponível']);
  exit;
}

try {
  $r = clientes_db_upsert_webhook_produto($pdo, $payload);
  /* 200 mesmo com item ignorado no meio: `ignorados` conta tanto item sem `id` quanto
     hook repetido (dedup por data_modificacao). Responder erro faria a LI re-entregar o
     lote inteiro pra sempre. Só erro de BANCO vira 500. */
  audit('webhook_produto_ok', null, "upsert={$r['upsert']} ignorados={$r['ignorados']}");
  echo json_encode(['ok' => true] + $r);
} catch (Throwable $e) {
  audit('webhook_produto_erro', null, substr($e->getMessage(), 0, 200));
  http_response_code(500);
  echo json_encode(['ok' => false, 'error' => 'erro interno']);
}
