<?php
/* test-item-preco.php — self-check do preço do item no webhook de pedido (Plano 153).
   Rode: php deploy/test-item-preco.php   → "TODOS OS CHECKS PASSARAM".

   O caso que importa é o de PRODUÇÃO: a tabela `pedido_itens` JÁ EXISTIA sem as colunas de
   preço, e `CREATE TABLE IF NOT EXISTS` não acrescenta coluna. Se a migração não rodar, o
   webhook grava sem preço para sempre e a receita por produto fica estimada eternamente. */
require __DIR__ . '/../web/inc/clientes_db.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  $falhas++;
  echo "  FALHA  $nome: got=" . var_export($got, true) . " esperado=" . var_export($esperado, true) . "\n";
}

/** Banco no formato ANTIGO: pedido_itens SEM as colunas de preço (= produção antes deste plano). */
function pdoAntigo(): PDO {
  $pdo = new PDO('sqlite::memory:', null, null, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
  ]);
  $pdo->exec("CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT, cnpj TEXT, razao_social TEXT, telefone TEXT, cidade TEXT, estado TEXT, cep TEXT, bairro TEXT, endereco TEXT, data_nascimento TEXT, data_criacao TEXT, ativo INTEGER, situacao TEXT, origem TEXT, updated_at TEXT);
  CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT, situacao TEXT, cancelado INTEGER, forma_pagamento TEXT, forma_envio TEXT, valor_subtotal REAL, valor_envio REAL, valor_desconto REAL, valor_total REAL, cep TEXT, cidade TEXT, estado TEXT, cupom TEXT, utm_campaign TEXT, rastreamento TEXT, origem TEXT, updated_at TEXT);
  CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero INTEGER, sku TEXT, nome_produto TEXT, quantidade REAL);");
  return $pdo;
}

// Payload real do Webhook Pedidos (campos do exemplo oficial da LI).
$pedido = [
  'numero' => 4242,
  'valor_total' => 196.0,
  'situacao' => ['nome' => 'Pedido Pago', 'cancelado' => false],
  'itens' => [
    ['linha' => 1, 'produto_id' => 401746486, 'sku' => 'WBEGZJ4VA-m',
     'nome' => 'CAMISETA OVERSIZED BRASIL', 'quantidade' => 2,
     'preco_cheio' => 158.0, 'preco_venda' => 98.0, 'preco_subtotal' => 196.0,
     'preco_promocional' => 98.0],
  ],
];

// ---- 1. banco ANTIGO é migrado e o preço é gravado ---------------------------------
$pdo = pdoAntigo();
$antes = [];
foreach ($pdo->query("PRAGMA table_info(pedido_itens)") as $c) $antes[] = $c['name'];
check('banco comeca SEM preco_venda', in_array('preco_venda', $antes, true), false);

clientes_db_upsert_webhook_pedido($pdo, $pedido);

$depois = [];
foreach ($pdo->query("PRAGMA table_info(pedido_itens)") as $c) $depois[] = $c['name'];
foreach (['preco_venda', 'preco_subtotal', 'produto_id'] as $c) {
  check("coluna $c criada pela migracao", in_array($c, $depois, true), true);
}
$it = $pdo->query("SELECT quantidade, preco_venda, preco_subtotal, produto_id FROM pedido_itens WHERE pedido_numero=4242")->fetch();
check('quantidade', (float) $it['quantidade'], 2.0);
check('preco_venda = valor COBRADO (98, nao o cheio 158)', (float) $it['preco_venda'], 98.0);
check('preco_subtotal', (float) $it['preco_subtotal'], 196.0);
check('produto_id', (int) $it['produto_id'], 401746486);

// ---- 2. receita por produto fecha com o subtotal ------------------------------------
$r = (float) $pdo->query("SELECT SUM(COALESCE(preco_subtotal, quantidade * preco_venda)) FROM pedido_itens")->fetchColumn();
check('receita reconstruida = 196', $r, 196.0);

// ---- 3. item SEM preço (pedido antigo / payload magro) não quebra --------------------
$pdo2 = pdoAntigo();
clientes_db_upsert_webhook_pedido($pdo2, [
  'numero' => 7, 'situacao' => ['nome' => 'Pedido Pago'],
  'itens' => [['sku' => 'X', 'nome' => 'Sem preco', 'quantidade' => 3]],
]);
$it2 = $pdo2->query("SELECT quantidade, preco_venda, preco_subtotal FROM pedido_itens WHERE pedido_numero=7")->fetch();
check('quantidade gravada sem preco', (float) $it2['quantidade'], 3.0);
check('preco_venda fica NULL (nao 0 — 0 viraria receita zero silenciosa)', $it2['preco_venda'], null);

// ---- 4. re-entrega do MESMO pedido não duplica item nem perde preço ------------------
clientes_db_upsert_webhook_pedido($pdo, $pedido);
check('re-entrega nao duplica itens',
      (int) $pdo->query("SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=4242")->fetchColumn(), 1);
check('preco preservado na re-entrega',
      (float) $pdo->query("SELECT preco_venda FROM pedido_itens WHERE pedido_numero=4242")->fetchColumn(), 98.0);

// ---- 5. PEDIDO_PAGO_SQL: a constante é a regra combinada -----------------------------
// Tripwire de propósito: mudar a definição de venda tem que quebrar ESTE check até
// alguém atualizar a linha abaixo CITANDO o plano que autorizou. Última mudança:
// plano 237 (17/08/2026) — 'Em aberto' do Bling (venda de balcão não concluída)
// deixa de contar, espelhando o "Aguardando pagamento" da LI; IS NOT preserva NULL.
check('PEDIDO_PAGO_SQL nao mudou de semantica', PEDIDO_PAGO_SQL,
      "cancelado = 0 AND situacao NOT LIKE '%ancelad%' AND situacao NOT LIKE '%agamento%' AND situacao IS NOT 'Em aberto'");
$pdo->exec("INSERT INTO pedidos (numero, situacao, cancelado, valor_total) VALUES
            (100,'Pedido Pago',0,10), (101,'Pedido Cancelado',1,10),
            (102,'Aguardando pagamento',0,10), (103,'Pedido Entregue',0,10),
            (104,'Em aberto',0,10)");
// Faixa FECHADA (100..199): o pedido 4242 gravado pelo webhook acima também é "Pedido Pago"
// e entraria no group_concat, fazendo este check falhar por culpa da fixture, não da regra.
$pagos = $pdo->query("SELECT group_concat(numero) FROM pedidos WHERE " . PEDIDO_PAGO_SQL . " AND numero BETWEEN 100 AND 199")->fetchColumn();
check('conta pago e entregue, exclui cancelado e aguardando', $pagos, '100,103');

// ---- 6. FUSO: webhook manda UTC ('Z'), a coluna é LOCAL -------------------------------
// Medido em produção: o mesmo pedido saía 3 h adiantado (71530 -> API 20:39, host 23:39).
$pdo = pdoAntigo();
clientes_db_upsert_webhook_pedido($pdo, [
  'numero' => 900, 'situacao' => ['nome' => 'Pedido Pago'],
  'data_criacao' => '2026-07-27T23:39:52.404145Z',   // UTC, como a LI manda no webhook
]);
check('UTC do webhook gravado em hora LOCAL (-3h)',
      $pdo->query("SELECT data_criacao FROM pedidos WHERE numero=900")->fetchColumn(),
      '2026-07-27T20:39:52');
// Data SEM marcador de fuso (formato da API da LI) NÃO pode ser deslocada.
clientes_db_upsert_webhook_pedido($pdo, [
  'numero' => 901, 'situacao' => ['nome' => 'Pedido Pago'],
  'data_criacao' => '2026-07-27T17:09:22.257375',
]);
check('data sem fuso fica como veio (a API da LI ja manda local)',
      $pdo->query("SELECT data_criacao FROM pedidos WHERE numero=901")->fetchColumn(),
      '2026-07-27T17:09:22');

// ---- 7. a normalização das linhas ANTIGAS roda UMA vez --------------------------------
// Sem o marcador em PRAGMA user_version, rodar de novo tiraria 6 h em vez de 3.
$pdo = pdoAntigo();
$pdo->exec("INSERT INTO pedidos (numero, situacao, cancelado, origem, data_criacao) VALUES
  (910,'Pedido Pago',0,'webhook','2026-07-27T23:39:52'),
  (911,'Pedido Pago',0,'api','2026-07-27T17:09:22'),
  (912,'Pedido Pago',0,'seed','2020-09-21T00:09:50')");
_normaliza_fuso_pedidos($pdo);
check('linha de webhook corrigida (-3h)',
      $pdo->query("SELECT data_criacao FROM pedidos WHERE numero=910")->fetchColumn(), '2026-07-27T20:39:52');
check('linha de api NAO tocada (ja era local)',
      $pdo->query("SELECT data_criacao FROM pedidos WHERE numero=911")->fetchColumn(), '2026-07-27T17:09:22');
check('linha de seed NAO tocada',
      $pdo->query("SELECT data_criacao FROM pedidos WHERE numero=912")->fetchColumn(), '2020-09-21T00:09:50');
check('user_version marcado', (int) $pdo->query('PRAGMA user_version')->fetchColumn(), 1);
_normaliza_fuso_pedidos($pdo);   // 2ª vez
_normaliza_fuso_pedidos($pdo);   // 3ª vez
check('IDEMPOTENTE: rodar de novo nao tira mais 3h',
      $pdo->query("SELECT data_criacao FROM pedidos WHERE numero=910")->fetchColumn(), '2026-07-27T20:39:52');
check('separador T preservado (datetime() do SQLite usaria ESPACO)',
      str_contains((string) $pdo->query("SELECT data_criacao FROM pedidos WHERE numero=910")->fetchColumn(), 'T'), true);

echo $falhas === 0
  ? "test-item-preco: TODOS OS CHECKS PASSARAM\n"
  : "test-item-preco: $falhas CHECK(S) FALHARAM\n";
exit($falhas === 0 ? 0 : 1);
