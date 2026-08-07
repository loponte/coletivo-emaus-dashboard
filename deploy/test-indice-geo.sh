#!/usr/bin/env bash
# Teste do índice geográfico de `pedidos` (Plano 203).
#
# O que este teste prova:
#   · _migrar_banco() cria idx_pedidos_geo num banco que não o tinha (é assim que o
#     índice chega em produção — o deploy do banco MESCLA, não substitui);
#   · o EXISTS do filtro por uf/cidade de api/clientes.php:227-232 passa a usar
#     idx_pedidos_geo e NÃO idx_pedidos_cancelado (cardinalidade 2), que é o plano
#     que fazia a request estourar o max_execution_time.
#
# PROVA POR MUTAÇÃO (feita ao escrever este teste, 2026-08-07): comentada a linha
# `$comIndiceGeo = _pedidos_tem_indice_geo($pdo);` dentro de _migrar_banco() em
# web/inc/clientes_db.php, os TRÊS checks abaixo falharam — "idx_pedidos_geo foi
# criado" (índice não existia), "o EXISTS usa idx_pedidos_geo" (não usava) e "o
# EXISTS NAO cai em idx_pedidos_cancelado" (caiu, reproduzindo o defeito medido).
# Descomentada a linha, os três checks voltaram a passar com 0 falhas. Sem essa
# mutação o teste passaria verde mesmo com o planner ignorando o índice.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DIR/.." && pwd)"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }

# Schema MÍNIMO: só as tabelas/colunas que o EXISTS (api/clientes.php:227-232) e as
# migrações de _migrar_banco() tocam. idx_pedidos_cliente/_data/_cancelado espelham o
# que o banco JÁ tem em produção (collector/clientes_db.py:78-80) — SEM idx_pedidos_geo,
# que é o que este teste prova que nasce sozinho por _migrar_banco().
sqlite3 "$W/clientes.sqlite" <<SQL
CREATE TABLE clientes(id INTEGER PRIMARY KEY, nome TEXT);
CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cliente_id INTEGER, cancelado INTEGER,
  estado TEXT, cidade TEXT, data_criacao TEXT, origem TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero INTEGER, sku TEXT);
CREATE INDEX idx_pedidos_cliente   ON pedidos(cliente_id);
CREATE INDEX idx_pedidos_data      ON pedidos(data_criacao);
CREATE INDEX idx_pedidos_cancelado ON pedidos(cancelado);
SQL

cat > "$W/migrar.php" <<PHP
<?php
require_once '$ROOT/web/inc/clientes_db.php';
\$pdo = new PDO('sqlite:$W/clientes.sqlite', null, null, [
  PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
  PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
_migrar_banco(\$pdo);
PHP
php "$W/migrar.php"

# check 1: _migrar_banco() criou o índice
IDX="$(sqlite3 "$W/clientes.sqlite" "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_pedidos_geo'")"
check "idx_pedidos_geo foi criado por _migrar_banco()" "$IDX" "1"

# check 2: o EXISTS do filtro geográfico passa a usar idx_pedidos_geo, não idx_pedidos_cancelado
PLANO="$(sqlite3 "$W/clientes.sqlite" "EXPLAIN QUERY PLAN SELECT 1 FROM clientes c WHERE EXISTS (SELECT 1 FROM pedidos pg WHERE pg.cliente_id = c.id AND pg.cancelado = 0 AND pg.estado = 'SP' AND pg.cidade = 'São Paulo');")"
echo "$PLANO" | grep -q "idx_pedidos_geo" && USA_GEO=1 || USA_GEO=0
echo "$PLANO" | grep -q "idx_pedidos_cancelado" && USA_CANC=1 || USA_CANC=0
check "o EXISTS usa idx_pedidos_geo" "$USA_GEO" "1"
check "o EXISTS NAO cai em idx_pedidos_cancelado" "$USA_CANC" "0"

echo; if [ "$falhas" -eq 0 ]; then echo "0 falhas"; else echo "$falhas falha(s)"; exit 1; fi
