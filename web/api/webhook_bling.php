<?php
/* api/webhook_bling.php — recebe o Webhook de Pedido de Venda do Bling (Plano 232),
   tempo real das vendas de loja física (vendedores Alan e Larissa). PÚBLICO — o
   Bling não tem sessão nossa; o gate é a ASSINATURA no header X-Bling-Signature-256
   (formato "sha256=<hmac_sha256_hex do CORPO BRUTO com o client secret>", confirmado
   na doc oficial 17/08/2026). NUNCA gate por current_user()/role_can() aqui.
   Cadastro do webhook é MANUAL no portal Bling (sem API para isso) — ver o relato de
   ações do operador no plano 232.

   Responde em até 5s (exigência da doc): nenhuma chamada externa aqui dentro — se o
   payload vier magro (só id, sem os campos que a regra de negócio precisa), grava
   audit() e responde 200 mesmo assim; o backfill reconcilia depois. Bling reforça
   por 3 dias e desativa o webhook se falhar demais, então nunca responder 500 por
   payload incompleto — só por erro de banco de verdade. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');

function _bling_signature_header(): string {
  $h = $_SERVER['HTTP_X_BLING_SIGNATURE_256'] ?? '';
  if ($h === '' && function_exists('apache_request_headers')) {
    // Mesmo idioma de _bearer_token() nos webhooks da Loja Integrada: alguns setups
    // de Apache não repassam cabeçalhos custom em $_SERVER por padrão.
    foreach (apache_request_headers() as $k => $v) {
      if (strcasecmp($k, 'X-Bling-Signature-256') === 0) { $h = $v; break; }
    }
  }
  return $h;
}

// Sem o secret configurado, o endpoint não pode nem verificar assinatura — 503, não
// 401: é ausência de CONFIGURAÇÃO do servidor, não credencial errada de quem chamou.
// Permite subir o CÓDIGO antes de configurar o servidor (Plano 232, decisão 5).
$secret = (string)($GLOBALS['CFG']['BLING_CLIENT_SECRET'] ?? '');
if ($secret === '') {
  http_response_code(503);
  echo json_encode(['ok' => false, 'error' => 'não configurado']);
  exit;
}

// Assinatura sobre o CORPO BRUTO — precisa ser calculada ANTES do json_decode, e
// comparada com hash_equals (constant-time) para não vazar timing.
$raw = file_get_contents('php://input');
$esperada = 'sha256=' . hash_hmac('sha256', $raw, $secret);
$recebida = _bling_signature_header();
if ($recebida === '' || !hash_equals($esperada, $recebida)) {
  audit('webhook_bling_rejeitado', null, 'assinatura ausente/incorreta · ip=' . client_ip());
  http_response_code(401);
  echo json_encode(['ok' => false, 'error' => 'auth']);
  exit;
}

$payload = json_decode($raw ?: '', true);
if (!is_array($payload)) {
  http_response_code(400);
  echo json_encode(['ok' => false, 'error' => 'payload inválido']);
  exit;
}

// Shape do envelope confirmado na doc (17/08/2026): {eventId, date, version, event,
// companyId, data}. `data` é o objeto do pedido de venda — mas a doc NÃO garante que
// venha completo (pode vir só com `id`, principalmente em 'deleted').
$evento = (string)($payload['event'] ?? '?');
$data = $payload['data'] ?? null;
if (!is_array($data)) {
  audit('webhook_bling_incompleto', null, "event=$evento sem 'data' no payload");
  echo json_encode(['ok' => true, 'skip' => "sem 'data'"]);
  exit;
}

// Campos mínimos que a regra de negócio precisa para decidir e gravar (Plano 232):
// numero (chave do pedido), contato (pra achar/criar cliente) e pelo menos um dos
// dois jeitos de identificar o vendedor. `itens`/`total`/`situacao`/`numeroLoja`/
// `loja` são lidos de forma tolerante dentro de clientes_db_upsert_bling_lote() —
// aqui só garantimos o mínimo para não gravar lixo.
$temVendedor = isset($data['vendedor']) || isset($data['idVendedor']);
if (empty($data['numero']) || !isset($data['contato']) || !$temVendedor) {
  audit('webhook_bling_incompleto', null,
        "event=$evento numero=" . ($data['numero'] ?? '?') . " (payload magro — backfill reconcilia)");
  echo json_encode(['ok' => true, 'skip' => 'payload incompleto']);
  exit;
}

// `idVendedor` solto (sem objeto `vendedor`) é normalizado pro mesmo shape que
// clientes_db_upsert_bling_lote() espera, e o NOME vem do mapa configurado no
// servidor (o payload do webhook não é garantido trazer o nome do vendedor).
if (!isset($data['vendedor']) && isset($data['idVendedor'])) {
  $data['vendedor'] = ['id' => $data['idVendedor']];
}
$vendedorId = (string)($data['vendedor']['id'] ?? '');
$mapaVendedores = (array)($GLOBALS['CFG']['BLING_VENDEDORES'] ?? []);
if ($vendedorId !== '' && isset($mapaVendedores[$vendedorId])) {
  $data['vendedorNome'] = $mapaVendedores[$vendedorId];
}

$pdo = clientes_db();
if (!$pdo) {
  http_response_code(503);
  echo json_encode(['ok' => false, 'error' => 'banco indisponível']);
  exit;
}

try {
  $r = clientes_db_upsert_bling_lote($pdo, [$data]);
  audit('webhook_bling_ok', null, "event=$evento numero={$data['numero']} " .
        "upsert={$r['upsert']} ignorados_loja={$r['ignorados_loja']}");
  echo json_encode(['ok' => true] + $r);
} catch (Throwable $e) {
  audit('webhook_bling_erro', null, substr($e->getMessage(), 0, 200));
  http_response_code(500);
  echo json_encode(['ok' => false, 'error' => 'erro interno']);
}
