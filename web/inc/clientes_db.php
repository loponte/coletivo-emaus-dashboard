<?php
/* inc/clientes_db.php — conexão com o banco de clientes/pedidos (Plano 060/061).
   Arquivo PRÓPRIO, separado de app.sqlite: escrito só pelo coletor Python
   (collector/clientes_db.py). O PHP aqui é SOMENTE LEITURA por convenção — nenhuma
   query deste arquivo deve fazer INSERT/UPDATE/DELETE em clientes_db(). */

function clientes_db(): ?PDO {
  static $pdo = null;
  static $tried = false;
  if ($pdo instanceof PDO) return $pdo;
  if ($tried) return null;
  $tried = true;

  $path = (string)($GLOBALS['CFG']['CLIENTES_DB_PATH'] ?? '');
  if ($path === '' || !is_file($path)) return null;   // ainda não publicado

  $pdo = new PDO('sqlite:' . $path, null, null, [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
  ]);
  return $pdo;
}

/* Upsert de UM pedido a partir do payload do Webhook Pedidos da Loja
 * Integrada (Plano 063). Único ponto de ESCRITA neste arquivo — o resto
 * (usado por api/clientes.php) é somente leitura. $payload = json_decode do
 * corpo do webhook (array assoc). Retorna o número do pedido processado. */
function clientes_db_upsert_webhook_pedido(PDO $pdo, array $payload): ?int {
  $numero = isset($payload['numero']) ? (int)$payload['numero'] : null;
  if (!$numero) return null;

  /* Transação: os itens são regravados com DELETE + N×INSERT. Sem isto, falha no meio
     (timeout do PHP, disco) persiste o pedido COM ZERO ITENS — e o merge não conserta
     (ver deploy/merge-clientes.sql). Com transação, o erro parcial some no rollback e a
     re-entrega da Loja Integrada, que o 500 provoca, encontra estado limpo. (140) */
  $pdo->beginTransaction();
  try {

  $cliente  = $payload['cliente'] ?? [];
  $situacao = $payload['situacao'] ?? [];
  $end      = $payload['endereco_entrega'] ?? [];
  $envio0   = ($payload['envios'] ?? [])[0] ?? [];
  $pag0     = ($payload['pagamentos'] ?? [])[0] ?? [];
  $cupom    = $payload['cupom_desconto'] ?? [];

  $cid = isset($cliente['id']) ? (int)$cliente['id'] : null;
  $cnpj = $cliente['cnpj'] ?? null;
  $temCnpj = is_string($cnpj) && trim($cnpj) !== '';

  if ($cid) {
    $pdo->prepare('INSERT OR IGNORE INTO clientes (id, origem) VALUES (?, ?)')->execute([$cid, 'webhook']);
    $pdo->prepare("
      UPDATE clientes SET
        email    = COALESCE(?, email),
        nome     = COALESCE(?, nome),
        telefone = COALESCE(?, telefone),
        data_nascimento = COALESCE(?, data_nascimento),
        cnpj     = COALESCE(?, cnpj),
        tipo     = CASE WHEN ? THEN 'PJ' ELSE tipo END,
        cidade   = COALESCE(?, cidade),
        estado   = COALESCE(?, estado),
        cep      = COALESCE(?, cep),
        bairro   = COALESCE(?, bairro),
        endereco = COALESCE(?, endereco),
        updated_at = datetime('now')
      WHERE id = ?
    ")->execute([
      $cliente['email'] ?? null, $cliente['nome'] ?? null,
      $cliente['telefone_celular'] ?? $cliente['telefone_principal'] ?? $cliente['telefone_comercial'] ?? null,
      isset($cliente['data_nascimento']) ? substr((string)$cliente['data_nascimento'], 0, 10) : null,
      $temCnpj ? $cnpj : null, $temCnpj ? 1 : 0,
      $end['cidade'] ?? null, $end['estado'] ?? null, $end['cep'] ?? null, $end['bairro'] ?? null, $end['endereco'] ?? null,
      $cid,
    ]);
  }

  $dataCriacao = isset($payload['data_criacao']) ? substr((string)$payload['data_criacao'], 0, 19) : null;
  $situNome = $situacao['nome'] ?? null;
  $cancelado = !empty($situacao['cancelado']) ? 1 : 0;
  $formaPag = $pag0['forma_pagamento']['nome'] ?? null;
  $formaEnvio = $envio0['forma_envio']['nome'] ?? null;

  $pdo->prepare("
    INSERT INTO pedidos (numero, cliente_id, data_criacao, situacao, cancelado,
      forma_pagamento, forma_envio, valor_subtotal, valor_envio, valor_desconto,
      valor_total, cep, cidade, estado, cupom, utm_campaign, rastreamento, origem, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'webhook', datetime('now'))
    ON CONFLICT(numero) DO UPDATE SET
      cliente_id=excluded.cliente_id, data_criacao=excluded.data_criacao,
      situacao=excluded.situacao, cancelado=excluded.cancelado,
      forma_pagamento=excluded.forma_pagamento, forma_envio=excluded.forma_envio,
      valor_subtotal=excluded.valor_subtotal, valor_envio=excluded.valor_envio,
      valor_desconto=excluded.valor_desconto, valor_total=excluded.valor_total,
      cep=excluded.cep, cidade=excluded.cidade, estado=excluded.estado,
      cupom=excluded.cupom, utm_campaign=excluded.utm_campaign,
      rastreamento=excluded.rastreamento, origem='webhook', updated_at=datetime('now')
  ")->execute([
    $numero, $cid, $dataCriacao, $situNome, $cancelado,
    $formaPag, $formaEnvio,
    $payload['valor_subtotal'] ?? null, $payload['valor_envio'] ?? null, $payload['valor_desconto'] ?? null, $payload['valor_total'] ?? null,
    $end['cep'] ?? null, $end['cidade'] ?? null, $end['estado'] ?? null,
    $cupom['codigo'] ?? null, $payload['utm_campaign'] ?? null, $envio0['objeto'] ?? null,
  ]);

  $pdo->prepare('DELETE FROM pedido_itens WHERE pedido_numero = ?')->execute([$numero]);
  $ins = $pdo->prepare('INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade) VALUES (?,?,?,?)');
  foreach (($payload['itens'] ?? []) as $it) {
    $ins->execute([$numero, $it['sku'] ?? null, $it['nome'] ?? null, (float)($it['quantidade'] ?? 0)]);
  }

    $pdo->commit();
    return $numero;
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;   // a borda (web/api/webhook_loja_pedido.php) já loga e responde 500
  }
}
