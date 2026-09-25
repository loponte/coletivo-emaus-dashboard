#!/usr/bin/env bash
# Teste do api/clientes.php — recorte "atacado" (Plano 184): 10+ peças NUM ÚNICO PEDIDO.
# Sem framework: monta um config + banco sintéticos, sobe `php -S`, forja sessão e confere o
# JSON. Mesmo espírito de deploy/test-loja-vendas.sh e deploy/test-merge-clientes.sh.
#
# O que este teste prova (e a regra antiga não passava):
#   · 1 pedido de 10 peças = Atacado;
#   · 12 peças em 3 SKUs DO MESMO pedido = Atacado (soma as LINHAS de um pedido);
#   · 6 pedidos de 2 peças (12 no total, espalhado) = Varejo — era o defeito: a regra
#     antiga somava peças de TODOS os pedidos do período antes de comparar com o limiar;
#   · 9 peças num pedido só = Varejo (fronteira do limiar, que é 10);
#   · cliente PJ com 1 peça = Varejo, mas continua marcado como pessoa jurídica (etiqueta,
#     não critério);
#   · pedido cancelado de 20 peças não conta.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8172
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() { # nome, got, esperado
  if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi
}

cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'t@t.t','OWNER_NAME'=>'t',
  'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
  'CLIENTES_DB_PATH'=>'$W/clientes.sqlite','LOJA_WEBHOOK_TOKEN'=>'t',
  'OP_TOKEN_SECRET'=>'t','OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php',
  'SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,'SESSION_ABSOLUTE'=>86400,
  'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,'OTP_MAX_ATTEMPTS'=>5,
  'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'',
  'GOOGLE_CLIENT_ID'=>'x',
  'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP

# Fixtures (ids 101-106, um por caso da tabela do passo 5):
#   101  PF  1 pedido, 10 pecas                         -> Atacado
#   102  PF  1 pedido, 3 SKUs (5+4+3=12 pecas)           -> Atacado (soma as linhas DO pedido)
#   103  PF  6 pedidos de 2 pecas cada (12 no total)     -> Varejo (nao soma entre pedidos)
#   104  PF  1 pedido, 9 pecas                           -> Varejo (fronteira do limiar)
#   105  PJ  1 pedido, 1 peca                            -> Varejo, mas pessoa_juridica=1
#   106  PF  1 pedido CANCELADO, 20 pecas                -> Varejo (cancelado nao conta)
# Plano 247: a classificação acima é história da regra de atacado; agora o 106 fica
# fora da listagem principal por nunca ter comprado de verdade.
sqlite3 "$W/clientes.sqlite" <<SQL
CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT,
  cnpj TEXT, razao_social TEXT, telefone TEXT, cidade TEXT, estado TEXT, cep TEXT, bairro TEXT,
  endereco TEXT, data_nascimento TEXT, data_criacao TEXT, ativo INTEGER, situacao TEXT,
  origem TEXT, updated_at TEXT);
CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT,
  situacao TEXT, cancelado INTEGER, forma_pagamento TEXT, forma_envio TEXT, valor_subtotal REAL,
  valor_envio REAL, valor_desconto REAL, valor_total REAL, cep TEXT, cidade TEXT, estado TEXT,
  cupom TEXT, utm_campaign TEXT, rastreamento TEXT, origem TEXT, updated_at TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero INTEGER,
  sku TEXT, nome_produto TEXT, quantidade REAL);

INSERT INTO clientes (id,nome,email,tipo) VALUES
 (101,'Dez Pecas Um Pedido','c101@t.t','PF'),
 (102,'Doze Pecas Tres Skus','c102@t.t','PF'),
 (103,'Seis Pedidos De Duas','c103@t.t','PF'),
 (104,'Nove Pecas Fronteira','c104@t.t','PF'),
 (105,'PJ Uma Peca','c105@t.t','PJ'),
 (106,'Cancelado Vinte Pecas','c106@t.t','PF');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at) VALUES
 (1,  101, date('now')||'T10:00:00', 'Pedido Pago', 0, 500, datetime('now')),
 (2,  102, date('now')||'T10:00:00', 'Pedido Pago', 0, 600, datetime('now')),
 (10, 103, date('now')||'T10:00:00', 'Pedido Pago', 0, 100, datetime('now')),
 (11, 103, date('now')||'T11:00:00', 'Pedido Pago', 0, 100, datetime('now')),
 (12, 103, date('now')||'T12:00:00', 'Pedido Pago', 0, 100, datetime('now')),
 (13, 103, date('now')||'T13:00:00', 'Pedido Pago', 0, 100, datetime('now')),
 (14, 103, date('now')||'T14:00:00', 'Pedido Pago', 0, 100, datetime('now')),
 (15, 103, date('now')||'T15:00:00', 'Pedido Pago', 0, 100, datetime('now')),
 (20, 104, date('now')||'T10:00:00', 'Pedido Pago', 0, 300, datetime('now')),
 (30, 105, date('now')||'T10:00:00', 'Pedido Pago', 0, 50,  datetime('now')),
 (40, 106, date('now')||'T10:00:00', 'Pedido Cancelado', 1, 900, datetime('now'));

INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES
 (1,  'SKU-A', 'Camiseta A', 10),
 (2,  'SKU-A', 'Camiseta A', 5),
 (2,  'SKU-B', 'Moletom B',  4),
 (2,  'SKU-C', 'Bone C',     3),
 (10, 'SKU-A', 'Camiseta A', 2),
 (11, 'SKU-A', 'Camiseta A', 2),
 (12, 'SKU-A', 'Camiseta A', 2),
 (13, 'SKU-A', 'Camiseta A', 2),
 (14, 'SKU-A', 'Camiseta A', 2),
 (15, 'SKU-A', 'Camiseta A', 2),
 (20, 'SKU-A', 'Camiseta A', 9),
 (30, 'SKU-A', 'Camiseta A', 1),
 (40, 'SKU-A', 'Camiseta A', 20);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
# Dispara o db_migrate (cria app.sqlite + seed do OWNER como admin), mesmo truque do
# test-loja-vendas.sh: um POST com token errado no webhook de produto já é suficiente.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t184"

row() { # json, cliente_id, campo -> imprime o valor (int(), pra normalizar bool/str/num do json)
  python3 -c 'import json,sys
d=json.load(open(sys.argv[1]))
r=next(x for x in d["rows"] if x["cliente_id"]==int(sys.argv[2]))
v=r[sys.argv[3]]
try:
    print(int(v))
except (TypeError, ValueError):
    print(v)' "$1" "$2" "$3"
}

# recorte=lista (sem filtro) -> os 6 fixtures completos, pra checar os campos por cliente.
# Plano 247: a linha acima registra a expectativa antiga. Agora vêm os 5 que já
# compraram; o 106, com apenas pedido cancelado, fica em Leads.
J="$W/lista.json"
curl -s -b "PAINELSID=t184" "http://127.0.0.1:$PORT/api/clientes.php?recorte=lista&per=50" -o "$J"

check "sem sessao -> 401"      "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php")" "401"
check "endpoint respondeu ok"  "$(python3 -c "import json;print(json.load(open('$J'))['ok'])")" "True"
check "sem recorte: retorna os 5 compradores (total, Plano 247)" "$(python3 -c "import json;print(json.load(open('$J'))['total'])")" "5"
check "sem recorte: ids batem" "$(python3 -c "
import json;d=json.load(open('$J'))
print(sorted(r['cliente_id'] for r in d['rows']))")" "[101, 102, 103, 104, 105]"

check "101: 1 pedido de 10 pecas = Atacado"                    "$(row "$J" 101 atacado)" "1"
check "101: max_pecas_pedido = 10"                              "$(row "$J" 101 max_pecas_pedido)" "10"
check "102: 12 pecas em 3 SKUs do mesmo pedido = Atacado"        "$(row "$J" 102 atacado)" "1"
check "102: soma as linhas DO pedido (max_pecas_pedido = 12)"    "$(row "$J" 102 max_pecas_pedido)" "12"
check "103: 6 pedidos de 2 pecas (12 no total) = Varejo"         "$(row "$J" 103 atacado)" "0"
check "103: nao soma entre pedidos (max_pecas_pedido = 2)"       "$(row "$J" 103 max_pecas_pedido)" "2"
check "104: 9 pecas num pedido so = Varejo (fronteira do 10)"    "$(row "$J" 104 atacado)" "0"
check "105: PJ com 1 peca = Varejo"                              "$(row "$J" 105 atacado)" "0"
check "105: PJ com 1 peca = pessoa_juridica=1 (etiqueta, nao mais criterio)" "$(row "$J" 105 pessoa_juridica)" "1"
check "106: so cancelado fica fora da lista (Plano 247)"         "$(grep -c '"cliente_id":106' "$J" || true)" "0"
check "101/102/103/104: nao sao PJ (pessoa_juridica=0)"          "$(row "$J" 104 pessoa_juridica)" "0"

# publico=atacado -> só quem bate o critério novo. Compara a LISTA de cliente_id, não a
# contagem (uma contagem que batesse por acaso não provaria que são OS clientes certos).
JA="$W/atacado.json"
curl -s -b "PAINELSID=t184" "http://127.0.0.1:$PORT/api/clientes.php?publico=atacado&per=50" -o "$JA"
check "publico=atacado: a lista inteira é exatamente [101, 102]" "$(python3 -c "
import json;d=json.load(open('$JA'))
print(sorted(r['cliente_id'] for r in d['rows']))")" "[101, 102]"

# Checks por cliente (além do check da lista inteira acima): cada um pega sozinho um jeito
# diferente de o filtro errar — importante porque a mutação de baixo derruba 104 e 105 sem
# tocar 103, e um só check agregado escondia isso atrás de "a lista mudou".
in_atacado() { # json, cliente_id -> "1" ou "0"
  python3 -c "
import json;d=json.load(open('$1'))
print(1 if $2 in [r['cliente_id'] for r in d['rows']] else 0)"
}
check "publico=atacado inclui 101 (10 pecas 1 pedido)"          "$(in_atacado "$JA" 101)" "1"
check "publico=atacado inclui 102 (12 pecas 1 pedido)"          "$(in_atacado "$JA" 102)" "1"
check "publico=atacado NAO inclui 103 (6 pedidos de 2 pecas)"   "$(in_atacado "$JA" 103)" "0"
check "publico=atacado NAO inclui 104 (9 pecas, fronteira)"     "$(in_atacado "$JA" 104)" "0"
check "publico=atacado NAO inclui 105 (PJ com 1 peca)"          "$(in_atacado "$JA" 105)" "0"
check "publico=atacado NAO inclui 106 (cancelado, 20 pecas)"    "$(in_atacado "$JA" 106)" "0"

# ============ Plano 228: o card PEDIDOS conta TUDO; receita e ticket, não ============
# A fixture tem 11 pedidos: 10 não cancelados + o nº 40 (cliente 106, R$ 900, cancelado).
# Plano 247: a linha acima preserva o cenário histórico. Agora os totais acompanham
# as pessoas da lista; o 106 fica em Leads e o pedido nº 40 não entra neste card.
# Receita não cancelada = 500+600+(6×100)+300+50 = 2050.
# float() normaliza: o JSON do PHP serializa 2050.0 como `2050`, e comparar texto
# ("2050" vs "2050.0") faria o check falhar por formatação, não por número errado.
tot()  { python3 -c "import json;print(json.load(open('$1'))['totais'][$2])"; }
totf() { python3 -c "import json;print(float(json.load(open('$1'))['totais'][$2]))"; }

check "totais.pedidos == 10 (cancelado do lead 106 fica fora, Plano 247)" "$(tot "$J" "'pedidos'")"       "10"
check "totais.pedidos_validos == 10 (só os nao cancelados)"            "$(tot "$J" "'pedidos_validos'")" "10"
check "totais.receita == 2050 (INALTERADA: o cancelado de 900 fica de fora)" \
  "$(totf "$J" "'receita'")" "2050.0"
# 2050/10 = 205.00 com o divisor certo. Se o ticket passasse a dividir pelos 11 brutos
# daria 186.36 — este check é o que separa os dois, e é o motivo de o `pedidos_validos`
# existir em vez de o ticket reusar o `pedidos` novo.
check "totais.ticket == 205.0 (receita / pedidos VALIDOS, nao / 11)"   "$(totf "$J" "'ticket'")"        "205.0"
check "totais.clientes == 5 (somente quem ja comprou, Plano 247)"       "$(tot "$J" "'clientes'")"       "5"

if [ "$falhas" = 0 ]; then echo "test-clientes-atacado: TODOS OS CHECKS PASSARAM"; else echo "test-clientes-atacado: $falhas CHECK(S) FALHARAM"; exit 1; fi

# PROVA POR MUTAÇÃO (rode à mão) — em web/api/clientes.php:
#
#  1) Troque `'pedidos' => (int) $t['pedidos_brutos']` por `(int) $t['pedidos']`
#     (ou seja, desfaça o plano 228): "totais.pedidos == 11" TEM de falhar com got='10'.
#     É o check que prova que o card passou a contar cancelado.
#
#  2) Troque o divisor do ticket de `$t['pedidos']` para `$t['pedidos_brutos']`:
#     "totais.ticket == 205.0" TEM de falhar com got='186.36'. É o check que prova
#     que a mudança do card NÃO contaminou o ticket — a decisão do operador em
#     2026-08-13 foi mudar só a contagem, não o dinheiro.
#
#  3) Tire o `WHERE p.cancelado = 0` do CTE `agg` (o jeito "óbvio" e ERRADO de atender
#     o pedido): "totais.receita == 2050" TEM de falhar com got='2950' — a receita
#     passaria a somar o pedido cancelado de R$ 900. Foi exatamente por isso que o
#     plano criou o CTE `brutos` em vez de mexer no `agg`.

# PROVA POR MUTAÇÃO (rode à mão, não faz parte do CI):
#   Em web/api/clientes.php, reverta o CTE `pecas` para a forma ANTIGA — a que somava
#   peças ENTRE pedidos —, mantendo o nome novo da coluna para o resto compilar:
#
#     pecas AS (
#       SELECT p.cliente_id AS cid, SUM(i.quantidade) AS max_pecas_pedido
#       FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
#       WHERE p.cancelado = 0
#         AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
#         AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
#       GROUP BY p.cliente_id
#     ),
#
#   Rode este script. TÊM de falhar exatamente estes 4 checks:
#     · "103: 6 pedidos de 2 pecas (12 no total) = Varejo"      (vem 1, esperado 0)
#     · "103: nao soma entre pedidos (max_pecas_pedido = 2)"    (vem 12, esperado 2)
#     · "publico=atacado: a lista inteira é exatamente [101, 102]"  (vem [101,102,103])
#     · "publico=atacado NAO inclui 103 (6 pedidos de 2 pecas)"
#   Se algum deles passar, o teste não está exercitando a agregação por pedido.
#
#   NÃO use "baixar o limiar para 6 + OR PJ" como mutação: ela mantém o CTE correto,
#   então o 103 segue com max_pecas_pedido=2 e o defeito original não é reintroduzido.
#   Ela derruba 104 (fronteira) e 105 (PJ), que é outra coisa.
