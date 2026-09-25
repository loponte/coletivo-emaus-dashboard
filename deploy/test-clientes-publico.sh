#!/usr/bin/env bash
# Teste do api/clientes.php — parâmetro `publico` (Plano 185): PÚBLICO (todos/varejo/
# atacado) é dimensão separada de RECORTE (lista/top). Sem framework: monta um config +
# banco sintéticos, sobe `php -S`, forja sessão e confere o JSON. Mesmo espírito de
# deploy/test-loja-vendas.sh e deploy/test-clientes-atacado.sh (Plano 184).
#
# O que este teste prova (e o antigo valor `atacado` de `recorte` não deixava pedir):
#   · ?publico=varejo devolve só os clientes de varejo, ?publico=atacado só os de atacado;
#   · publico e inativo COMPÕEM (AND) — "varejo inativo" e "atacado inativo" são recortes
#     distintos, exatamente o pedido do operador na reunião de 2026-08-06;
#   · Top N (`recorte=top`) aceita `publico` junto — "Top 20 de varejo" passa a existir;
#   · valor inválido de `publico` cai em `todos` (whitelist), nunca 500.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8173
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

# Fixtures (ids 10-13, um por linha da tabela do passo 6):
#   10  1 pedido de 12 pecas, HOJE          -> Atacado, ativo
#   11  3 pedidos de 2 pecas cada, HOJE     -> Varejo, ativo
#   12  1 pedido de 10 pecas, ha 90 dias    -> Atacado, inativo (>=60 dias)
#   13  1 pedido de 1 peca, ha 90 dias      -> Varejo, inativo (>=60 dias)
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
 (10,'Atacado Ativo','c10@t.t','PF'),
 (11,'Varejo Ativo','c11@t.t','PF'),
 (12,'Atacado Inativo','c12@t.t','PF'),
 (13,'Varejo Inativo','c13@t.t','PF');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at) VALUES
 (201, 10, date('now')||'T10:00:00', 'Pedido Pago', 0, 500, datetime('now')),
 (210, 11, date('now')||'T10:00:00', 'Pedido Pago', 0, 100, datetime('now')),
 (211, 11, date('now')||'T11:00:00', 'Pedido Pago', 0, 100, datetime('now')),
 (212, 11, date('now')||'T12:00:00', 'Pedido Pago', 0, 100, datetime('now')),
 (220, 12, date('now','-90 days')||'T10:00:00', 'Pedido Pago', 0, 500, datetime('now','-90 days')),
 (230, 13, date('now','-90 days')||'T10:00:00', 'Pedido Pago', 0, 50,  datetime('now','-90 days'));

INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES
 (201, 'SKU-A', 'Camiseta A', 12),
 (210, 'SKU-A', 'Camiseta A', 2),
 (211, 'SKU-A', 'Camiseta A', 2),
 (212, 'SKU-A', 'Camiseta A', 2),
 (220, 'SKU-A', 'Camiseta A', 10),
 (230, 'SKU-A', 'Camiseta A', 1);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
# Dispara o db_migrate (cria app.sqlite + seed do OWNER como admin), mesmo truque do
# test-loja-vendas.sh / test-clientes-atacado.sh: um POST com token errado no webhook de
# produto já é suficiente.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t185"

ids_of() { # json -> lista ordenada de cliente_id
  python3 -c "
import json;d=json.load(open('$1'))
print(sorted(r['cliente_id'] for r in d['rows']))"
}

# ?publico=varejo -> exatamente [11, 13]
J1="$W/varejo.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?publico=varejo&per=50" -o "$J1"
check "?publico=varejo devolve [11, 13]" "$(ids_of "$J1")" "[11, 13]"

# ?publico=atacado -> exatamente [10, 12]
J2="$W/atacado.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?publico=atacado&per=50" -o "$J2"
check "?publico=atacado devolve [10, 12]" "$(ids_of "$J2")" "[10, 12]"

# ?publico=todos -> os 4
J3="$W/todos.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?publico=todos&per=50" -o "$J3"
check "?publico=todos devolve os 4" "$(ids_of "$J3")" "[10, 11, 12, 13]"

# sem o parametro -> os 4 (padrao e todos)
J4="$W/sem_publico.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?per=50" -o "$J4"
check "sem publico: padrao e todos (4 clientes)" "$(ids_of "$J4")" "[10, 11, 12, 13]"

# ?publico=varejo&inativo=1 -> exatamente [13] (pedido literal do operador)
J5="$W/varejo_inativo.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?publico=varejo&inativo=1&per=50" -o "$J5"
check "?publico=varejo&inativo=1 devolve [13]" "$(ids_of "$J5")" "[13]"

# ?publico=atacado&inativo=1 -> exatamente [12]
J6="$W/atacado_inativo.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?publico=atacado&inativo=1&per=50" -o "$J6"
check "?publico=atacado&inativo=1 devolve [12]" "$(ids_of "$J6")" "[12]"

# recorte=top&n=2&publico=varejo -> só varejo no resultado, no maximo 2
J7="$W/top_varejo.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?recorte=top&n=2&publico=varejo&sort=total_gasto&dir=desc" -o "$J7"
check "recorte=top&publico=varejo: no maximo 2 linhas" \
  "$(python3 -c "import json;d=json.load(open('$J7'));print(1 if len(d['rows'])<=2 else 0)")" "1"
check "recorte=top&publico=varejo: só ids de varejo (subconjunto de [11,13])" \
  "$(python3 -c "
import json;d=json.load(open('$J7'))
ids=[r['cliente_id'] for r in d['rows']]
print(1 if all(i in [11, 13] for i in ids) else 0)")" "1"

# ?publico=xpto (invalido) -> cai em todos, responde 200, nao 500
check "?publico=xpto -> HTTP 200" \
  "$(curl -s -b "PAINELSID=t185" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php?publico=xpto&per=50")" "200"
J8="$W/xpto.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?publico=xpto&per=50" -o "$J8"
check "?publico=xpto cai em todos (4 clientes)" "$(ids_of "$J8")" "[10, 11, 12, 13]"

# Plano 220: whitelist do `n` (recorte=top) sobe de [10,15,20] para [10,15,20,100] —
# o Top 20 virou Top 100. Fixture só tem 4 clientes, então "não corta em 20" e
# "chega em 100" dão o mesmo JSON aqui; a prova que importa é que o fallback
# (n fora do whitelist, ou n malicioso) sempre cai no MESMO resultado de n=20
# explícito, nunca em erro — é o whitelist barrando, não um `(int)` solto.

# recorte=top&n=100 -> whitelist aceita, devolve os 4 (não fica menor que isso)
J9="$W/top100.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?recorte=top&n=100&sort=total_gasto&dir=desc" -o "$J9"
check "recorte=top&n=100 devolve os 4 (whitelist aceitou 100)" "$(ids_of "$J9")" "[10, 11, 12, 13]"

J11="$W/top20explicito.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?recorte=top&n=20&sort=total_gasto&dir=desc" -o "$J11"

# recorte=top&n=99 (fora do whitelist [10,15,20,100]) cai no default 20 -> mesmo
# JSON que n=20 explícito, HTTP 200, nunca 500
J10="$W/top99.json"
HTTP99="$(curl -s -b "PAINELSID=t185" -o "$J10" -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php?recorte=top&n=99&sort=total_gasto&dir=desc")"
check "recorte=top&n=99 -> HTTP 200 (nao 500)" "$HTTP99" "200"
check "recorte=top&n=99 cai no mesmo resultado de n=20 (fallback do whitelist)" "$(ids_of "$J10")" "$(ids_of "$J11")"

# recorte=top&n=100&publico=atacado continua respeitando o publico -> [10, 12]
J12="$W/top100_atacado.json"
curl -s -b "PAINELSID=t185" "http://127.0.0.1:$PORT/api/clientes.php?recorte=top&n=100&publico=atacado&sort=total_gasto&dir=desc" -o "$J12"
check "recorte=top&n=100&publico=atacado devolve [10, 12]" "$(ids_of "$J12")" "[10, 12]"

# n malicioso (tentativa de injecao de SQL): $n é interpolado direto na query
# (LIMIT $n), só o whitelist impede. Deve cair em 20, HTTP 200, sem 500.
J13="$W/top_injecao.json"
HTTPINJ="$(curl -s -b "PAINELSID=t185" -o "$J13" -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php?recorte=top&n=1%20UNION%20SELECT&sort=total_gasto&dir=desc")"
check "recorte=top&n=<injecao SQL> -> HTTP 200 (whitelist barrou)" "$HTTPINJ" "200"
check "recorte=top&n=<injecao SQL> cai no mesmo resultado de n=20 (fallback seguro)" "$(ids_of "$J13")" "$(ids_of "$J11")"

if [ "$falhas" = 0 ]; then echo "test-clientes-publico: TODOS OS CHECKS PASSARAM"; else echo "test-clientes-publico: $falhas CHECK(S) FALHARAM"; exit 1; fi

# PROVA POR MUTAÇÃO (à mão, fora do CI):
#   em web/api/clientes.php, comente as 2 linhas do ramo `elseif ($publico === 'varejo')`.
#   O check "?publico=varejo devolve [11, 13]" TEM de falhar (viria [10, 11, 12, 13]).
#   Se continuar verde, o teste está lendo o campo errado — conserte antes de seguir.
