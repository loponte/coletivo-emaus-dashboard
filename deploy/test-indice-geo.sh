#!/usr/bin/env bash
# Teste do índice geográfico de `pedidos` (Plano 203; ANALYZE guardado — correção
# pós-revisão da combinação, 2026-08-07).
#
# O que este teste prova:
#   · _migrar_banco() cria idx_pedidos_geo num banco que não o tinha (é assim que o
#     índice chega em produção — o deploy do banco MESCLA, não substitui);
#   · o EXISTS do filtro por uf+cidade de api/clientes.php:227-232 passa a usar
#     idx_pedidos_geo e NÃO idx_pedidos_cancelado (cardinalidade 2), que é o plano
#     que fazia a request estourar o max_execution_time;
#   · o EXISTS com `uf` SOZINHO (sem `cidade`) — que a UI de hoje nunca manda, mas
#     api/clientes.php aceita — também NÃO cai em idx_pedidos_cancelado. Este caso
#     só funciona por causa do ANALYZE guardado dentro de
#     _pedidos_tem_indice_geo(): sem estatística, o planner ignora idx_pedidos_geo
#     aqui e volta para idx_pedidos_cancelado (medido: 2,25 s/statement contra
#     0,165 s com ANALYZE). Por isso a fixture abaixo tem dados com o MESMO
#     desenho de skew do banco real (cancelado quase todo 0, estado concentrado em
#     poucos valores) — em cima de uma tabela vazia o ANALYZE não muda nada e este
#     check não provaria nada.
#
# PROVA POR MUTAÇÃO (feita ao escrever este teste, 2026-08-07): comentada a linha
# `$comIndiceGeo = _pedidos_tem_indice_geo($pdo);` dentro de _migrar_banco() em
# web/inc/clientes_db.php, os QUATRO checks abaixo falharam — "idx_pedidos_geo foi
# criado" (índice não existia), "o EXISTS usa idx_pedidos_geo" (não usava), "o
# EXISTS NAO cai em idx_pedidos_cancelado" (caiu, reproduzindo o defeito medido) e
# "uf sozinho NAO cai em idx_pedidos_cancelado" (caiu — nem o índice nem o ANALYZE
# rodaram). Descomentada a linha, os quatro checks voltaram a passar com 0 falhas.
# Repetida a mutação SÓ no bloco do ANALYZE (comentado, mantendo o CREATE INDEX):
# os três primeiros checks continuaram passando (o índice existe) e o quarto voltou
# a falhar — é ele quem prova especificamente o ANALYZE, não o índice sozinho.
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
#
# Os 500 pedidos abaixo NÃO são decoração: são o que dá ao ANALYZE (rodado por
# _pedidos_tem_indice_geo(), ver check 4) algo para medir. Numa tabela vazia
# ANALYZE não produz estatística nenhuma (sqlite_stat1 fica vazia) e o check do
# `uf` sozinho falharia sempre, com ou sem o guardado — o que não provaria nada.
# O desenho do skew (cancelado quase todo 0, poucos estados dominando) é o mesmo
# do banco real que fez idx_pedidos_cancelado (cardinalidade 2) parecer bom pro
# planner sem estatística.
sqlite3 "$W/clientes.sqlite" <<SQL
CREATE TABLE clientes(id INTEGER PRIMARY KEY, nome TEXT);
CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cliente_id INTEGER, cancelado INTEGER,
  estado TEXT, cidade TEXT, data_criacao TEXT, origem TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero INTEGER, sku TEXT);
CREATE INDEX idx_pedidos_cliente   ON pedidos(cliente_id);
CREATE INDEX idx_pedidos_data      ON pedidos(data_criacao);
CREATE INDEX idx_pedidos_cancelado ON pedidos(cancelado);

WITH RECURSIVE seq(n) AS (
  SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 500
)
INSERT INTO clientes (id, nome)
SELECT n, 'cliente' || n FROM seq WHERE n <= 200;

WITH RECURSIVE seq(n) AS (
  SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 500
)
INSERT INTO pedidos (numero, cliente_id, cancelado, estado, cidade, data_criacao, origem)
SELECT
  n,
  1 + (n % 200),
  CASE WHEN n % 20 = 0 THEN 1 ELSE 0 END,
  CASE WHEN n % 10 < 6 THEN 'SP' WHEN n % 10 < 8 THEN 'RJ' WHEN n % 10 = 8 THEN 'MG' ELSE 'BA' END,
  CASE WHEN n % 10 < 4 THEN 'São Paulo' WHEN n % 10 < 6 THEN 'Campinas'
       WHEN n % 10 < 8 THEN 'Rio de Janeiro' WHEN n % 10 = 8 THEN 'Belo Horizonte' ELSE 'Salvador' END,
  '2026-01-01', 'seed'
FROM seq;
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

# check 4: `uf` SOZINHO (sem `cidade`) — api/clientes.php aceita esse par mesmo a UI de
# hoje nunca mandando os dois separados (web/app-gestao.js:643). Este é o caso que só
# funciona com o ANALYZE guardado (ver comentário do topo do arquivo). O plano na
# fixture pequena pode variar entre idx_pedidos_geo e idx_pedidos_cliente — os dois são
# seeks por cliente, ambos rápidos; o que NÃO pode acontecer é idx_pedidos_cancelado.
PLANO_UF="$(sqlite3 "$W/clientes.sqlite" "EXPLAIN QUERY PLAN SELECT 1 FROM clientes c WHERE EXISTS (SELECT 1 FROM pedidos pg WHERE pg.cliente_id = c.id AND pg.cancelado = 0 AND pg.estado = 'SP');")"
echo "$PLANO_UF" | grep -q "idx_pedidos_cancelado" && USA_CANC_UF=1 || USA_CANC_UF=0
check "uf sozinho NAO cai em idx_pedidos_cancelado" "$USA_CANC_UF" "0"

echo; if [ "$falhas" -eq 0 ]; then echo "0 falhas"; else echo "$falhas falha(s)"; exit 1; fi
