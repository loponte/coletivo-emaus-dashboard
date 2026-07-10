#!/usr/bin/env bash
# Teste do merge de deploy (deploy/merge-clientes.sql): garante que mesclar o banco
# LOCAL no do servidor PRESERVA o que o webhook gravou, ADICIONA o backfill, e não
# DUPLICA itens de pedidos que ambos têm. Sem framework: monta 2 SQLite sintéticos.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SQL="$DIR/merge-clientes.sql"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
SRV="$W/server.sqlite"; LOC="$W/local.sqlite"; MRG="$W/merged.sqlite"

schema() { sqlite3 "$1" <<'SQL'
CREATE TABLE clientes(id INTEGER PRIMARY KEY, nome TEXT, updated_at TEXT);
CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, situacao TEXT, updated_at TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero INTEGER, sku TEXT, nome_produto TEXT, quantidade REAL);
SQL
}
schema "$SRV"; schema "$LOC"

# SERVIDOR: pedido 100 (só-webhook, com item) + pedido 50 (compartilhado, com item) + cliente 9
sqlite3 "$SRV" "
  INSERT INTO pedidos VALUES(100,'Pedido Pago','t'),(50,'Pedido Entregue','t');
  INSERT INTO pedido_itens(pedido_numero,sku,nome_produto,quantidade) VALUES(100,'SKU-W','Webhook Tee',1),(50,'SKU-B','Both',1);
  INSERT INTO clientes VALUES(9,'Cli Server','t');"
# LOCAL: pedido 50 (compartilhado) + pedido 16 (backfill, com item) + cliente 16
sqlite3 "$LOC" "
  INSERT INTO pedidos VALUES(50,'Pedido Entregue','t'),(16,'Pedido Cancelado','t');
  INSERT INTO pedido_itens(pedido_numero,sku,nome_produto,quantidade) VALUES(50,'SKU-B','Both',1),(16,'SKU-BF','Backfill Tee',1);
  INSERT INTO clientes VALUES(16,'Cli Local','t');"

cp "$SRV" "$MRG"
{ echo "ATTACH '$LOC' AS loc;"; cat "$SQL"; } | sqlite3 "$MRG"

q() { sqlite3 "$MRG" "$1"; }
fail() { echo "FALHOU: $1"; exit 1; }
[ "$(q 'SELECT COUNT(*) FROM pedidos WHERE numero=100')" = 1 ]                       || fail "pedido do webhook (100) sumiu"
[ "$(q 'SELECT COUNT(*) FROM pedidos WHERE numero=16')"  = 1 ]                       || fail "backfill (16) não entrou"
[ "$(q "SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=16 AND sku='SKU-BF'")" = 1 ] || fail "item do backfill (16) não entrou"
[ "$(q 'SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=50')"  = 1 ]           || fail "item do pedido compartilhado (50) DUPLICOU"
[ "$(q 'SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=100')" = 1 ]           || fail "item do webhook (100) alterado"
[ "$(q 'SELECT COUNT(*) FROM pedidos')"      = 3 ]                                   || fail "total de pedidos != 3"
[ "$(q 'SELECT COUNT(*) FROM pedido_itens')" = 3 ]                                   || fail "total de itens != 3"
[ "$(q 'SELECT COUNT(*) FROM clientes')"     = 2 ]                                   || fail "total de clientes != 2"
echo "OK — merge preserva webhook (100), adiciona backfill (16), não duplica item do compartilhado (50)."
