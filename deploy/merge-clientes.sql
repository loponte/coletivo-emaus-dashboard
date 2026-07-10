-- merge-clientes.sql — mescla o banco LOCAL (attached como 'loc') no banco ATUAL
-- (uma cópia do servidor). ADICIONA só o que falta e PRESERVA tudo que já existe
-- (ex.: pedidos que o webhook — Plano 063 — gravou em tempo real). NUNCA sobrescreve
-- linha existente, então o deploy de seed/backfill deixa de clobberar o webhook.
-- Uso: { echo "ATTACH '<local>' AS loc;"; cat merge-clientes.sql; } | sqlite3 <copia-do-servidor>
BEGIN;

-- clientes: adiciona os que faltam (por id); mantém os do servidor.
INSERT OR IGNORE INTO clientes SELECT * FROM loc.clientes;

-- pedido_itens: insere itens SÓ dos pedidos que o servidor ainda NÃO tem. O id é
-- AUTOINCREMENT e difere entre os bancos, então não dá pra casar por id; e um blind
-- insert duplicaria itens de pedidos já existentes. Roda ANTES do INSERT de pedidos
-- p/ enxergar o conjunto de pedidos pré-merge (os que o servidor já possui).
INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade)
  SELECT li.pedido_numero, li.sku, li.nome_produto, li.quantidade
  FROM loc.pedido_itens li
  WHERE li.pedido_numero NOT IN (SELECT numero FROM pedidos);

-- pedidos: adiciona os que faltam (por numero); mantém os do servidor (webhook).
INSERT OR IGNORE INTO pedidos SELECT * FROM loc.pedidos;

COMMIT;
