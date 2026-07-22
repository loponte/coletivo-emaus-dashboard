<?php
// Prova por mutação (140), DESCARTÁVEL: falha no MEIO da regravação de itens não pode
// deixar o pedido sem itens. Rode: php deploy/test-webhook-tx.php
require __DIR__ . '/../web/inc/clientes_db.php';
$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->exec("CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT, cnpj TEXT, razao_social TEXT, telefone TEXT, cidade TEXT, estado TEXT, cep TEXT, bairro TEXT, endereco TEXT, data_nascimento TEXT, data_criacao TEXT, ativo INTEGER, situacao TEXT, origem TEXT, updated_at TEXT);
CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT, situacao TEXT, cancelado INTEGER, forma_pagamento TEXT, forma_envio TEXT, valor_subtotal REAL, valor_envio REAL, valor_desconto REAL, valor_total REAL, cep TEXT, cidade TEXT, estado TEXT, cupom TEXT, utm_campaign TEXT, rastreamento TEXT, origem TEXT, updated_at TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero INTEGER, sku TEXT NOT NULL, nome_produto TEXT, quantidade REAL);");
$pdo->exec("INSERT INTO pedidos(numero,situacao) VALUES(777,'Pedido Pago');
            INSERT INTO pedido_itens(pedido_numero,sku,nome_produto,quantidade) VALUES(777,'SKU-BOM','Tee',1);");
try {
  clientes_db_upsert_webhook_pedido($pdo, ['numero' => 777, 'itens' => [
    ['sku' => 'SKU-1', 'nome' => 'A', 'quantidade' => 1],
    ['sku' => null,    'nome' => 'B', 'quantidade' => 1],   // quebra no meio (sku NOT NULL)
  ]]);
  echo "FALHA: o upsert deveria ter lancado\n"; exit(1);
} catch (Throwable $e) { /* esperado */ }
// Conferir o CONTEÚDO, não a contagem: sem transação o DELETE + 1º INSERT também
// deixam 1 item (o parcial 'SKU-1'), então contar seria um teste decorativo. (140)
$skus = $pdo->query("SELECT group_concat(sku) FROM pedido_itens WHERE pedido_numero=777")->fetchColumn();
if ($skus !== 'SKU-BOM') { echo "FALHA TX: itens viraram [$skus] (esperado SKU-BOM, o estado anterior)\n"; exit(1); }
echo "OK TX: rollback preservou os itens ($skus)\n";
