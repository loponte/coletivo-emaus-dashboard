<?php
/* api/bling_import.php — recebe LOTES do backfill de vendas de loja física
   (collector/bling_backfill.py, Plano 232). PÚBLICO na rota, mas protegido por
   token compartilhado — o único chamador esperado é o backfill rodando no Mac do
   operador (não há sessão nossa disponível ali). Mesmo molde de autenticação de
   api/webhook_loja_pedido.php, trocando "webhook do fornecedor" por "job nosso":
   Bearer no header Authorization, comparado com hash_equals.

   Corpo esperado: {"pedidos": [ {..pedido de venda do Bling, shape de
   GET /pedidos/vendas/{id}, com vendedorNome já resolvido pelo backfill..}, ... ]}
   até 100 por lote (o backfill pagina). Upsert em UMA transação por lote — ver
   clientes_db_upsert_bling_lote() em inc/clientes_db.php, que também é usada pelo
   webhook em tempo real (webhook_bling.php) para o caso de 1 pedido só. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');

function _bling_import_bearer_token(): string {
  $h = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
  if ($h === '' && function_exists('apache_request_headers')) {
    foreach (apache_request_headers() as $k => $v) {
      if (strcasecmp($k, 'Authorization') === 0) { $h = $v; break; }
    }
  }
  return (stripos($h, 'Bearer ') === 0) ? trim(substr($h, 7)) : '';
}

// Sem o token configurado, o endpoint não pode operar — 503 (ausência de
// CONFIGURAÇÃO do servidor), não 401. Permite o deploy do código antes da
// configuração do servidor (Plano 232, decisão 5).
$expected = (string)($GLOBALS['CFG']['BLING_IMPORT_TOKEN'] ?? '');
if ($expected === '') {
  http_response_code(503);
  echo json_encode(['ok' => false, 'error' => 'não configurado']);
  exit;
}

$got = _bling_import_bearer_token();
if ($got === '' || !hash_equals($expected, $got)) {
  audit('bling_import_rejeitado', null, 'token ausente/incorreto · ip=' . client_ip());
  http_response_code(401);
  echo json_encode(['ok' => false, 'error' => 'auth']);
  exit;
}

$raw = file_get_contents('php://input');
$payload = json_decode($raw ?: '', true);
$pedidos = is_array($payload) ? ($payload['pedidos'] ?? null) : null;
if (!is_array($pedidos)) {
  http_response_code(400);
  echo json_encode(['ok' => false, 'error' => "payload inválido — esperado {'pedidos':[...]}"]);
  exit;
}

// Mesmo fallback do webhook: se algum item do lote tiver idVendedor solto (sem nome
// resolvido pelo backfill por algum motivo), completa pelo mapa do servidor.
$mapaVendedores = (array)($GLOBALS['CFG']['BLING_VENDEDORES'] ?? []);
foreach ($pedidos as &$p) {
  if (!is_array($p)) continue;
  if (!isset($p['vendedorNome'])) {
    $vid = (string)($p['vendedor']['id'] ?? $p['idVendedor'] ?? '');
    if ($vid !== '' && isset($mapaVendedores[$vid])) $p['vendedorNome'] = $mapaVendedores[$vid];
  }
}
unset($p);

$pdo = clientes_db();
if (!$pdo) {
  http_response_code(503);
  echo json_encode(['ok' => false, 'error' => 'banco indisponível']);
  exit;
}

try {
  $r = clientes_db_upsert_bling_lote($pdo, $pedidos);
  audit('bling_import_ok', null,
        "lote=" . count($pedidos) . " upsert={$r['upsert']} ignorados_loja={$r['ignorados_loja']} " .
        "ignorados_invalido={$r['ignorados_invalido']} clientes_novos={$r['clientes_novos']}");
  echo json_encode(['ok' => true] + $r);
} catch (Throwable $e) {
  audit('bling_import_erro', null, substr($e->getMessage(), 0, 200));
  http_response_code(500);
  echo json_encode(['ok' => false, 'error' => 'erro interno']);
}
