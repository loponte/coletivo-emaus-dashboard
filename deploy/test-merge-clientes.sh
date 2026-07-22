#!/usr/bin/env bash
# Teste do merge de deploy (deploy/merge-clientes.sql): garante que mesclar o banco
# LOCAL no do servidor PRESERVA o que o webhook gravou, ADICIONA o backfill, e não
# DUPLICA itens de pedidos que ambos têm. Sem framework: monta 2 SQLite sintéticos.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SQL="$DIR/merge-clientes.sql"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
SRV="$W/server.sqlite"; LOC="$W/local.sqlite"; MRG="$W/merged.sqlite"

# O schema de brinquedo espelha as COLUNAS REAIS de collector/data/clientes.sqlite —
# o merge passou a nomeá-las (Plano 140) e falha alto se alguma faltar. Se o schema de
# verdade mudar, este CREATE TABLE muda junto (é o alarme, não um detalhe do teste).
schema() { sqlite3 "$1" <<'SQL'
CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT,
  cnpj TEXT, razao_social TEXT, telefone TEXT, cidade TEXT, estado TEXT, cep TEXT,
  bairro TEXT, endereco TEXT, data_nascimento TEXT, data_criacao TEXT, ativo INTEGER,
  situacao TEXT, origem TEXT, updated_at TEXT);
CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT,
  situacao TEXT, cancelado INTEGER, forma_pagamento TEXT, forma_envio TEXT,
  valor_subtotal REAL, valor_envio REAL, valor_desconto REAL, valor_total REAL,
  cep TEXT, cidade TEXT, estado TEXT, cupom TEXT, utm_campaign TEXT, rastreamento TEXT,
  origem TEXT, updated_at TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero INTEGER, sku TEXT, nome_produto TEXT, quantidade REAL);
SQL
}
schema "$SRV"; schema "$LOC"

# SERVIDOR: pedido 100 (só-webhook, com item) + pedido 50 (compartilhado, com item) + cliente 9
sqlite3 "$SRV" "
  INSERT INTO pedidos(numero,situacao,updated_at) VALUES(100,'Pedido Pago','t'),(50,'Pedido Entregue','t');
  INSERT INTO pedido_itens(pedido_numero,sku,nome_produto,quantidade) VALUES(100,'SKU-W','Webhook Tee',1),(50,'SKU-B','Both',1);
  INSERT INTO clientes(id,nome,updated_at) VALUES(9,'Cli Server','t');"
# LOCAL: pedido 50 (compartilhado) + pedido 16 (backfill, com item) + cliente 16
sqlite3 "$LOC" "
  INSERT INTO pedidos(numero,situacao,updated_at) VALUES(50,'Pedido Entregue','t'),(16,'Pedido Cancelado','t');
  INSERT INTO pedido_itens(pedido_numero,sku,nome_produto,quantidade) VALUES(50,'SKU-B','Both',1),(16,'SKU-BF','Backfill Tee',1);
  INSERT INTO clientes(id,nome,updated_at) VALUES(16,'Cli Local','t');"

# --- Caso A: correção do local SOBE quando é mais nova (140) -------------------
# servidor tem o pedido como não-cancelado e ANTIGO; local tem cancelado e NOVO.
# Com o INSERT OR IGNORE de antes, o servidor ficava errado para sempre.
sqlite3 "$SRV" "INSERT INTO pedidos (numero,cancelado,situacao,updated_at)
                VALUES (900,0,'Aguardando pagamento','2026-07-01T00:00:00');"
sqlite3 "$LOC" "INSERT INTO pedidos (numero,cancelado,situacao,updated_at)
                VALUES (900,1,'Pedido Cancelado','2026-07-20T00:00:00');"
# --- Caso B: o webhook NÃO é sobrescrito por dado local mais velho -------------
sqlite3 "$SRV" "INSERT INTO pedidos (numero,situacao,updated_at)
                VALUES (901,'Pedido Entregue','2026-07-20T00:00:00');"
sqlite3 "$LOC" "INSERT INTO pedidos (numero,situacao,updated_at)
                VALUES (901,'Aguardando pagamento','2026-07-01T00:00:00');"
# --- Caso C/D: pedido existente SEM itens é completado, e não duplica (140) ----
sqlite3 "$SRV" "INSERT INTO pedidos (numero,updated_at) VALUES (902,'2026-07-20T00:00:00');"
sqlite3 "$LOC" "INSERT INTO pedidos (numero,updated_at) VALUES (902,'2026-07-01T00:00:00');
                INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
                VALUES (902,'SKU-X','Camiseta X',2);"

cp "$SRV" "$MRG"
{ echo "ATTACH '$LOC' AS loc;"; cat "$SQL"; } | sqlite3 "$MRG"

q() { sqlite3 "$MRG" "$1"; }
fail() { echo "FALHOU: $1"; exit 1; }
[ "$(q 'SELECT COUNT(*) FROM pedidos WHERE numero=100')" = 1 ]                       || fail "pedido do webhook (100) sumiu"
[ "$(q 'SELECT COUNT(*) FROM pedidos WHERE numero=16')"  = 1 ]                       || fail "backfill (16) não entrou"
[ "$(q "SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=16 AND sku='SKU-BF'")" = 1 ] || fail "item do backfill (16) não entrou"
[ "$(q 'SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=50')"  = 1 ]           || fail "item do pedido compartilhado (50) DUPLICOU"
[ "$(q 'SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=100')" = 1 ]           || fail "item do webhook (100) alterado"

# Os casos A-D vêm ANTES dos totais: totais quebram junto com eles e mascarariam a
# causa (uma mutação do passo 3 caía em "total de itens" em vez de "FALHA C"). (140)
got=$(q "SELECT cancelado FROM pedidos WHERE numero=900;")
[ "$got" = "1" ] || { echo "FALHA A: correção mais nova não subiu (cancelado=$got)"; exit 1; }
got=$(q "SELECT situacao FROM pedidos WHERE numero=901;")
[ "$got" = "Pedido Entregue" ] || { echo "FALHA B: dado velho sobrescreveu o webhook ($got)"; exit 1; }
got=$(q "SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=902;")
[ "$got" = "1" ] || { echo "FALHA C: pedido órfão de item não foi completado ($got)"; exit 1; }
got=$(q "SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=50;")
[ "$got" = "1" ] || { echo "FALHA D: item duplicado em pedido já preenchido ($got)"; exit 1; }

[ "$(q 'SELECT COUNT(*) FROM pedidos')"      = 6 ]                                   || fail "total de pedidos != 6"
[ "$(q 'SELECT COUNT(*) FROM pedido_itens')" = 4 ]                                   || fail "total de itens != 4"
[ "$(q 'SELECT COUNT(*) FROM clientes')"     = 2 ]                                   || fail "total de clientes != 2"

echo "OK — merge preserva webhook (100/901), adiciona backfill (16), corrige o mais novo (900), completa o órfão (902), não duplica (50)."
