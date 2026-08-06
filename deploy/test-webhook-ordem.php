<?php
/* test-webhook-ordem.php — self-check da guarda de ordem do webhook de pedido (Plano 194).
   Rode: php deploy/test-webhook-ordem.php   → "OK ORDEM"

   RAMO B (decidido no passo 1 do plano): a LI não manda nenhum campo de carimbo de versão
   no payload de pedido — só `situacao.situacao_alterada`, um booleano (confirmado em
   plans/152-webhook-de-produto-da-loja-integrada.md:110-111, e ausente de todo o resto do
   payload lido por clientes_db_upsert_webhook_pedido()). Sem carimbo do remetente não dá
   pra saber qual entrega é mais nova, então este teste cobre o que o ramo B FAZ: nunca
   bloquear escrita fora de ordem, e sempre registrar em audit() quando um pedido sai de um
   estado PAGO para um não-pago — sinal de regressão, sem descartar nada.

   PROVA POR MUTAÇÃO (à mão, fora do CI):
     - remova a chamada de audit() dentro de clientes_db_upsert_webhook_pedido() (ramo B) —
       o check "pago -> nao-pago registra regressao" TEM de falhar.
   Se ficar verde, o teste não está exercitando a guarda. */

// Shim de auditoria: grava em memória em vez de app.sqlite (que este teste não tem e não
// precisa). clientes_db.php só chama audit() se function_exists('audit') for verdade —
// é esse guard que deixa test-webhook-tx.php/test-item-preco.php rodarem sem util.php.
$GLOBALS['__AUDIT_LOG'] = [];
function audit(string $action, ?string $email = null, ?string $detail = null): void {
  $GLOBALS['__AUDIT_LOG'][] = ['action' => $action, 'detail' => $detail];
}
function audit_tem(string $action): bool {
  foreach ($GLOBALS['__AUDIT_LOG'] as $a) if ($a['action'] === $action) return true;
  return false;
}

require __DIR__ . '/../web/inc/clientes_db.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  $falhas++;
  echo "  FALHA  $nome: got=" . var_export($got, true) . " esperado=" . var_export($esperado, true) . "\n";
}

/** Banco no formato ANTIGO: `pedidos` SEM a coluna `webhook_em` (= produção antes deste plano). */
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

function pedido(array $over = []): array {
  return $over + [
    'numero' => 900001,
    'situacao' => ['nome' => 'Pedido Pago', 'cancelado' => false, 'situacao_alterada' => true],
  ];
}

// ---- 1. migração de `webhook_em` é IDEMPOTENTE: upsert DUAS vezes seguidas num banco
//         que nasceu sem a coluna não pode derrubar o webhook (o 2º ALTER TABLE falharia
//         se a guarda de PRAGMA table_info não checasse de novo). ------------------------
$pdo = pdoAntigo();
clientes_db_upsert_webhook_pedido($pdo, pedido());
clientes_db_upsert_webhook_pedido($pdo, pedido(['situacao' => ['nome' => 'Pedido Enviado', 'cancelado' => false]]));
check('migracao idempotente: 2 upserts seguidos nao lancam', true, true); // chegou aqui sem exceção = passou
check('coluna webhook_em criada pela migracao',
      in_array('webhook_em', array_column($pdo->query("PRAGMA table_info(pedidos)")->fetchAll(), 'name'), true), true);

// ---- 2. pedido NOVO (sem linha anterior): grava, qualquer situação, sem regressão -----
$GLOBALS['__AUDIT_LOG'] = [];
$pdo = pdoAntigo();
$r = clientes_db_upsert_webhook_pedido($pdo, pedido(['numero' => 1001]));
check('pedido novo -> retorna o numero', $r, 1001);
check('pedido novo -> situacao gravada',
      $pdo->query("SELECT situacao FROM pedidos WHERE numero=1001")->fetchColumn(), 'Pedido Pago');
check('pedido novo -> sem regressao registrada', audit_tem('webhook_pedido_regressao'), false);

// ---- 3. pago -> pago (avanço normal, ex.: Pago -> Enviado): grava, SEM regressão ------
$GLOBALS['__AUDIT_LOG'] = [];
clientes_db_upsert_webhook_pedido($pdo, pedido([
  'numero' => 1001, 'situacao' => ['nome' => 'Pedido Enviado', 'cancelado' => false],
]));
check('avanco pago->pago gravou nova situacao',
      $pdo->query("SELECT situacao FROM pedidos WHERE numero=1001")->fetchColumn(), 'Pedido Enviado');
check('avanco pago->pago NAO registra regressao', audit_tem('webhook_pedido_regressao'), false);

// ---- 4. pago -> NÃO-pago: grava (não bloqueia) E registra em audit() -------------------
$GLOBALS['__AUDIT_LOG'] = [];
clientes_db_upsert_webhook_pedido($pdo, pedido([
  'numero' => 1001, 'situacao' => ['nome' => 'Aguardando pagamento', 'cancelado' => false],
]));
check('regressao NAO e bloqueada: situacao entra mesmo assim',
      $pdo->query("SELECT situacao FROM pedidos WHERE numero=1001")->fetchColumn(), 'Aguardando pagamento');
check('regressao pago->nao-pago registrada em audit()', audit_tem('webhook_pedido_regressao'), true);

// ---- 5. `webhook_em` preenchido a cada entrega aceita ----------------------------------
$antes = $pdo->query("SELECT webhook_em FROM pedidos WHERE numero=1001")->fetchColumn();
check('webhook_em nao-nulo apos entrega aceita', $antes !== null && $antes !== '', true);

// ---- 6. re-entrega IDÊNTICA (o caminho de recuperação de um 5xx) continua gravando ----
// (não existe carimbo do remetente pra dedup no ramo B — toda entrega grava; é o comportamento
// já existente, preservado de propósito: perder a re-entrega pós-500 é pior que gravar 2x.)
$r = clientes_db_upsert_webhook_pedido($pdo, pedido([
  'numero' => 1001, 'situacao' => ['nome' => 'Aguardando pagamento', 'cancelado' => false],
]));
check('re-entrega identica continua gravando (recuperacao de 5xx)', $r, 1001);

echo $falhas === 0 ? "OK ORDEM\n" : "test-webhook-ordem: $falhas CHECK(S) FALHARAM\n";
exit($falhas === 0 ? 0 : 1);
