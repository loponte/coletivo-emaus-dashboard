<?php
/* api/webhook_bling.php — recebe o Webhook de Pedido de Venda do Bling (Plano 232),
   tempo real das vendas de loja física (vendedores Alan e Larissa). PÚBLICO — o
   Bling não tem sessão nossa; o gate é a ASSINATURA no header X-Bling-Signature-256
   (formato "sha256=<hmac_sha256_hex do CORPO BRUTO com o client secret>", confirmado
   na doc oficial 17/08/2026). NUNCA gate por current_user()/role_can() aqui.
   Cadastro do webhook é MANUAL no portal Bling (sem API para isso) — ver o relato de
   ações do operador no plano 232.

   O payload é MAGRO por contrato (doc v1, lida em 20/08/2026): created/updated trazem
   {id, numero, numeroLoja, total, contato{id}, vendedor{id}, loja{id}, situacao}; deleted
   traz só {id}. Sem nome, sem CPF, sem itens. Por isso (Plano 244) este endpoint busca o
   DETALHE em GET /pedidos/vendas/{id} antes de gravar (inc/bling_client.php, token no
   servidor) — é o que o backfill sempre gravou, e o que a tela precisa. Se o detalhe não
   vier (Bling fora, token ausente), grava o magro como PENDENTE e a autocura completa no
   próximo webhook que conseguir falar com o Bling.

   Responde em até 5s (exigência da doc): 1 GET de ~0,5 s cabe; timeouts curtos no
   cliente. Bling reforça por 3 dias e desativa o webhook se falhar demais, então nunca
   responder 500 por payload incompleto — só por erro de banco de verdade. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
require_once __DIR__ . '/../inc/bling_client.php';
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

/* Plano 256 — webhook autenticado é o relógio do espelho financeiro: no shutdown (depois
   da resposta, em QUALQUER saída deste script) a cutucada dispara o sync se estiver velho.
   Ver financeiro_cutucar_sync() em inc/financeiro_sync.php — guardas de idade e cooldown lá. */
require_once __DIR__ . '/../inc/financeiro_sync.php';
require_once __DIR__ . '/../inc/bling_produtos_sync.php';
register_shutdown_function('financeiro_cutucar_sync');

$payload = json_decode($raw ?: '', true);
if (!is_array($payload)) {
  http_response_code(400);
  echo json_encode(['ok' => false, 'error' => 'payload inválido']);
  exit;
}

// Shape do envelope confirmado na doc (17/08/2026): {eventId, date, version, event,
// companyId, data}. `data` é o pedido de venda MAGRO (ver cabeçalho).
$evento = (string)($payload['event'] ?? '?');
$data = $payload['data'] ?? null;

/* Plano 304 — SONDA TEMPORÁRIA (remover após a leitura; pedido do Planejador, 25/09).
   A doc oficial do Bling NÃO documenta o formato REAL de stock./virtual_stock./product. —
   mesma lição do webhook da LI e do pedido magro (Plano 244): o que chega difere do
   documentado. Guarda os primeiros payloads CRUS numa tabela de amostra pra descobrir o
   formato de verdade; depois disso a sonda é removida. order. e invoice. NUNCA entram
   aqui (têm cliente — evento de estoque/produto não tem PII nenhuma).
   Teto de 60 linhas POR EVENTO (não um teto global — conserto do Planejador, 25/09: chegam
   ~2.000 virtual_stock.updated/dia contra ~35 stock.* e poucos product.*; um teto
   compartilhado de 200 lotaria só de virtual_stock em ~2,5 h e nunca sobraria linha pros
   outros eventos). 1 COUNT (por evento) + 1 INSERT, tudo num try/catch que nunca muda a
   resposta nem o status — o webhook tem de responder em até 5 s, e tabela ausente ou erro
   de banco não pode derrubar o fluxo normal abaixo. */
if (str_starts_with($evento, 'stock.') || str_starts_with($evento, 'virtual_stock.') || str_starts_with($evento, 'product.')) {
  try {
    $appPdo = db();
    $appPdo->exec("CREATE TABLE IF NOT EXISTS webhook_amostras (
      id INTEGER PRIMARY KEY, ts TEXT, evento TEXT, payload TEXT
    )");
    $stAmostrasEvento = $appPdo->prepare('SELECT COUNT(*) FROM webhook_amostras WHERE evento = ?');
    $stAmostrasEvento->execute([$evento]);
    if ((int) $stAmostrasEvento->fetchColumn() < 60) {
      $appPdo->prepare('INSERT INTO webhook_amostras (ts, evento, payload) VALUES (?,?,?)')
        ->execute([date('c'), $evento, $raw]);
    }
  } catch (Throwable $e) { /* sonda nunca derruba o webhook nem muda a resposta */ }
}

/* Plano 265 — produto.* só invalida/cutuca o espelho; o payload não é interpretado.
   05/09/2026: em produção o Bling manda os nomes em INGLÊS (`product.created`,
   `stock.updated`, `virtual_stock.updated`, `invoice.updated`) — medido no audit:
   1 `product.created` e ~2.000 `virtual_stock.updated`/dia caindo no caminho de pedido,
   cada um com GET 404 e duas linhas de audit. Produto cutuca; estoque/NF são ignorados
   sem audit (a cutucada já tem freio de 5 min e o espelho não usa estoque). */
if (str_starts_with($evento, 'stock.') || str_starts_with($evento, 'virtual_stock.') || str_starts_with($evento, 'invoice.')) {
  echo json_encode(['ok'=>true,'skip'=>$evento]);
  exit;
}
if (str_starts_with($evento, 'produto.') || str_starts_with($evento, 'product.')) {
  audit('webhook_bling_produto', null, "event=$evento");
  bling_produtos_cutucar();
  echo json_encode(['ok'=>true,'produto'=>true]);
  exit;
}
if (!is_array($data)) {
  audit('webhook_bling_incompleto', null, "event=$evento sem 'data' no payload");
  echo json_encode(['ok' => true, 'skip' => "sem 'data'"]);
  exit;
}

$pdo = clientes_db();
if (!$pdo) {
  http_response_code(503);
  echo json_encode(['ok' => false, 'error' => 'banco indisponível']);
  exit;
}

try {
  // `deleted` traz só {id}: id interno do Bling, que é a coluna pedidos.bling_id. Só a
  // ação importa (o recurso é só "pedido de venda" neste cadastro).
  if (substr($evento, -8) === '.deleted') {
    $n = clientes_db_bling_excluido($pdo, (int)($data['id'] ?? 0));
    audit('webhook_bling_excluido', null, "event=$evento id=" . ($data['id'] ?? '?') . " marcados=$n");
    echo json_encode(['ok' => true, 'excluidos' => $n]);
    exit;
  }

  // created/updated: o detalhe completo substitui o payload magro. Sem detalhe, segue
  // com o magro — clientes_db_upsert_bling_lote() o grava como pendente (detalhe_ok=0).
  $detalhe = !empty($data['id']) ? bling_pedido_detalhe((int)$data['id']) : null;
  if ($detalhe !== null) {
    $data = $detalhe;
  } else {
    audit('webhook_bling_sem_detalhe', null, "event=$evento numero=" . ($data['numero'] ?? '?') .
          ' (grava magro como pendente; autocura completa depois)');
  }

  // Mínimo para não gravar lixo: numero (chave) e contato (cliente). Vendedor: o filtro
  // "lançado por um dos dois vendedores" (plano 232) — sem ele não é venda de balcão.
  $data = bling_resolver_vendedor($data);
  if (empty($data['numero']) || !isset($data['contato']) || !isset($data['vendedor'])) {
    audit('webhook_bling_incompleto', null, "event=$evento numero=" . ($data['numero'] ?? '?') .
          ' (sem numero/contato/vendedor mesmo depois do detalhe)');
    echo json_encode(['ok' => true, 'skip' => 'payload incompleto']);
    exit;
  }

  $r = clientes_db_upsert_bling_lote($pdo, [$data]);
  // Autocura só quando ESTE detalhe veio: se o Bling não respondeu agora, não adianta
  // gastar o orçamento de 5 s tentando pelos outros.
  $cura = $detalhe !== null ? clientes_db_bling_curar_pendentes($pdo, 2) : ['curados' => 0, 'falhou' => 0];
  audit('webhook_bling_ok', null, "event=$evento numero={$data['numero']} detalhe=" . ($detalhe !== null ? 1 : 0) .
        " upsert={$r['upsert']} ignorados_loja={$r['ignorados_loja']} curados={$cura['curados']}");
  echo json_encode(['ok' => true] + $r + ['detalhe' => $detalhe !== null, 'curados' => $cura['curados']]);
} catch (Throwable $e) {
  audit('webhook_bling_erro', null, substr($e->getMessage(), 0, 200));
  http_response_code(500);
  echo json_encode(['ok' => false, 'error' => 'erro interno']);
}
