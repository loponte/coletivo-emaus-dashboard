<?php
/* test-webhook-produto.php — self-check do upsert do Webhook Produtos (Plano 152).
   Rode: php deploy/test-webhook-produto.php   → "TODOS OS CHECKS PASSARAM".

   Banco em :memory: e a própria função cria a tabela (CREATE TABLE IF NOT EXISTS), então
   este teste também PROVA que o endpoint funciona antes do banco novo subir.

   Mutação obrigatória (documentada no plano): inverta o `>` do WHERE de dedup em
   clientes_db.php → `test_hook_repetido_e_ignorado` tem que FALHAR. */
require __DIR__ . '/../web/inc/clientes_db.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  $falhas++;
  echo "  FALHA  $nome: got=" . var_export($got, true) . " esperado=" . var_export($esperado, true) . "\n";
}
function novoPdo(): PDO {
  return new PDO('sqlite::memory:', null, null, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
  ]);
}
function produto(array $over = []): array {
  return $over + [
    'id' => 92491242, 'nome' => 'CAMISETA OVERSIZED BRASIL', 'sku' => 'WBEGZJ4VA-m',
    'ativo' => true, 'removido' => false, 'disponivel' => true,
    'preco_cheio' => 158.0, 'preco_promocional' => 98.0, 'preco_venda' => 98.0,
    'estoque_quantidade' => 7, 'canonical_path' => '/camiseta-oversized-brasil',
    'pai' => null, 'data_modificacao' => '2026-07-27T10:00:00.000Z',
  ];
}

// ---- 1. a tabela é criada e o lote entra -------------------------------------------
$pdo = novoPdo();
$r = clientes_db_upsert_webhook_produto($pdo, [
  produto(),
  produto(['id' => 401746486, 'nome' => 'CAMISETA STREET TETELESTAI', 'sku' => 'XYLT7VRJY-g']),
]);
check('lote de 2 produtos -> 2 upserts', $r, ['upsert' => 2, 'ignorados' => 0]);
check('tabela criada pela propria funcao',
      (int) $pdo->query("SELECT COUNT(*) FROM produtos")->fetchColumn(), 2);
check('preco promocional gravado (CDC art.30: e o preco que vale)',
      (float) $pdo->query("SELECT preco_venda FROM produtos WHERE id=92491242")->fetchColumn(), 98.0);

// ---- 2. dedup: a LI reentrega o MESMO hook -----------------------------------------
$r = clientes_db_upsert_webhook_produto($pdo, [produto()]);
check('test_hook_repetido_e_ignorado', $r, ['upsert' => 0, 'ignorados' => 1]);

// ---- 3. data_modificacao mais nova ATUALIZA ----------------------------------------
$r = clientes_db_upsert_webhook_produto($pdo, [
  produto(['estoque_quantidade' => 0, 'data_modificacao' => '2026-07-27T11:30:00.000Z']),
]);
check('modificacao mais nova -> 1 upsert', $r, ['upsert' => 1, 'ignorados' => 0]);
check('estoque atualizado para 0',
      (int) $pdo->query("SELECT estoque_quantidade FROM produtos WHERE id=92491242")->fetchColumn(), 0);

// ---- 4. hook mais VELHO não pode regredir o dado ------------------------------------
$r = clientes_db_upsert_webhook_produto($pdo, [
  produto(['estoque_quantidade' => 99, 'data_modificacao' => '2026-07-20T08:00:00.000Z']),
]);
check('hook fora de ordem (mais velho) ignorado', $r, ['upsert' => 0, 'ignorados' => 1]);
check('estoque NAO regrediu para 99',
      (int) $pdo->query("SELECT estoque_quantidade FROM produtos WHERE id=92491242")->fetchColumn(), 0);

// ---- 5. item ruim no meio não derruba o lote ---------------------------------------
$pdo = novoPdo();
$r = clientes_db_upsert_webhook_produto($pdo, [
  produto(['id' => 1, 'data_modificacao' => '2026-07-27T10:00:00.000Z']),
  ['nome' => 'sem id nenhum'],                       // ignorado
  ['id' => 0, 'nome' => 'id zero'],                  // ignorado
  'nem e array',                                     // ignorado
  produto(['id' => 2, 'data_modificacao' => '2026-07-27T10:00:00.000Z']),
]);
check('itens ruins no meio: 2 upserts, 3 ignorados', $r, ['upsert' => 2, 'ignorados' => 3]);

// ---- 6. removido=true marca, NÃO apaga (produto aparece em pedido antigo) -----------
$r = clientes_db_upsert_webhook_produto($pdo, [
  produto(['id' => 1, 'removido' => true, 'ativo' => false,
           'data_modificacao' => '2026-07-27T12:00:00.000Z']),
]);
check('removido -> 1 upsert', $r['upsert'], 1);
$row = $pdo->query("SELECT removido, ativo FROM produtos WHERE id=1")->fetch();
check('linha PRESERVADA com removido=1', $row, ['removido' => 1, 'ativo' => 0]);

// ---- 7. produto solto (não-array de produtos) — defensivo ---------------------------
$pdo = novoPdo();
$r = clientes_db_upsert_webhook_produto($pdo, produto(['id' => 555]));
check('objeto solto aceito', $r, ['upsert' => 1, 'ignorados' => 0]);

// ---- 8. variação: `pai` como objeto e como id solto --------------------------------
$pdo = novoPdo();
clientes_db_upsert_webhook_produto($pdo, [
  produto(['id' => 10, 'pai' => ['id' => 99]]),
  produto(['id' => 11, 'pai' => 99]),
]);
check('pai objeto -> pai_id',   (int) $pdo->query("SELECT pai_id FROM produtos WHERE id=10")->fetchColumn(), 99);
check('pai id solto -> pai_id', (int) $pdo->query("SELECT pai_id FROM produtos WHERE id=11")->fetchColumn(), 99);

// ---- 9. estoque_quantidade null (produto sem gestão de estoque) ---------------------
$pdo = novoPdo();
clientes_db_upsert_webhook_produto($pdo, [produto(['id' => 20, 'estoque_quantidade' => null])]);
check('estoque null preservado como NULL (nao 0)',
      $pdo->query("SELECT estoque_quantidade FROM produtos WHERE id=20")->fetchColumn(), null);

// ---- 10. `canonical_path` (o link do produto) sobrevive a hook PARCIAL -----------------
// Ele decide se o clique vai pro SITE ou pro painel da LI. Um payload sem o campo apagaria
// o link bom e o produto passaria a abrir no admin sem ninguém notar.
$pdo = novoPdo();
clientes_db_upsert_webhook_produto($pdo, [produto(['id' => 30, 'canonical_path' => '/peca-x'])]);
clientes_db_upsert_webhook_produto($pdo, [produto(['id' => 30, 'canonical_path' => null,
                                                   'data_modificacao' => '2026-07-27T12:00:00.000Z'])]);
check('hook sem canonical_path PRESERVA o link',
      $pdo->query("SELECT canonical_path FROM produtos WHERE id=30")->fetchColumn(), '/peca-x');
// ...mas um path NOVO (slug mudou na LI) tem que vencer.
clientes_db_upsert_webhook_produto($pdo, [produto(['id' => 30, 'canonical_path' => '/peca-x-2',
                                                   'data_modificacao' => '2026-07-27T13:00:00.000Z'])]);
check('canonical_path novo VENCE o antigo',
      $pdo->query("SELECT canonical_path FROM produtos WHERE id=30")->fetchColumn(), '/peca-x-2');

echo $falhas === 0
  ? "test-webhook-produto: TODOS OS CHECKS PASSARAM\n"
  : "test-webhook-produto: $falhas CHECK(S) FALHARAM\n";
exit($falhas === 0 ? 0 : 1);
