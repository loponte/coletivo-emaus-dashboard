#!/usr/bin/env bash
# Teste do api/metas_config.php (Plano 188): a meta de venda por mês, gravada no
# app.sqlite. Sem framework: monta um config + banco sintéticos, sobe `php -S`,
# forja sessão de DOIS papéis (admin e loja) e confere o JSON — mesmo espírito de
# deploy/test-loja-vendas.sh.
#
# Por que dois papéis: a fronteira que mais importa aqui não é "os dados batem",
# é "só admin escreve". role_can($me['role'],'admin') tem que valer no SERVIDOR,
# não só esconder o botão no front — é isso que os checks de papel `loja` provam.
#
# Cada chamada de curl que só interessa pelo STATUS HTTP grava o resultado numa
# variável ANTES de comparar (nunca `check "..." "$(curl ...)" "..."` inline):
# medido neste ambiente que a forma inline, com o curl entre aspas duplas e
# quebra de linha, pode devolver o código de uma chamada ANTERIOR em vez da atual.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8188
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() { # nome, got, esperado
  if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi
}
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }
# status HTTP de um POST JSON, numa variável (nunca inline — ver nota no topo)
posta() { # url, json-body, cookie
  curl -s -o /dev/null -w '%{http_code}' -X POST -b "$3" -H 'content-type: application/json' -d "$2" "$1"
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

# clientes.sqlite mínimo (vazio): api/metas.php lê a tabela `pedidos` mesmo sem
# venda nenhuma — é só para GET api/metas.php não cair em 'awaiting'.
sqlite3 "$W/clientes.sqlite" <<SQL
CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT,
  situacao TEXT, cancelado INTEGER, forma_pagamento TEXT, forma_envio TEXT, valor_subtotal REAL,
  valor_envio REAL, valor_desconto REAL, valor_total REAL, cep TEXT, cidade TEXT, estado TEXT,
  cupom TEXT, utm_campaign TEXT, rastreamento TEXT, origem TEXT, updated_at TEXT);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2

# Cria o app.sqlite (tabela users, com o OWNER_EMAIL semeado como admin). Quem
# dispara o db_migrate é o db(), e current_user() sem sessão não chega lá — mas o
# audit() do webhook sim (mesmo truque de test-loja-vendas.sh).
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin' LIMIT 1")"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('loja@t.t','Loja','loja',1)"
UID_LOJA="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='loja' LIMIT 1")"

CSRF_ADMIN="csrf-admin-plano188"
CSRF_LOJA="csrf-loja-plano188"
mk_session() { # arquivo, uid, csrf
  local now; now="$(date +%s)"
  printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:%s:"%s";' "$2" "$now" "$now" "${#3}" "$3" > "$1"
}
mk_session "$W/sessions/sess_admin188" "$UID_ADMIN" "$CSRF_ADMIN"
mk_session "$W/sessions/sess_loja188"  "$UID_LOJA"  "$CSRF_LOJA"

BASE="http://127.0.0.1:$PORT"
CK_ADM="PAINELSID=admin188"
CK_LOJ="PAINELSID=loja188"
J="$W/out.json"

# --- GET ---
CODE="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/metas_config.php")"
check "GET sem sessao -> 401" "$CODE" "401"

curl -s -b "$CK_LOJ" "$BASE/api/metas_config.php" -o "$J"
check "GET com papel loja -> ok:true"           "$(g "$J" "d['ok']")"          "True"
check "GET com papel loja -> devolve 'metas'"   "$(g "$J" "'metas' in d")"     "True"

# --- fronteira de escrita: só admin ---
CODE="$(posta "$BASE/api/metas_config.php" '{"action":"save","csrf":"'"$CSRF_LOJA"'","ano_mes":"2026-09","valor":1000}' "$CK_LOJ")"
check "POST save com papel loja -> 403" "$CODE" "403"

# --- CSRF ---
CODE="$(posta "$BASE/api/metas_config.php" '{"action":"save","csrf":"token-errado","ano_mes":"2026-09","valor":1000}' "$CK_ADM")"
check "POST save sem CSRF valido -> 403" "$CODE" "403"

# --- validacao de mes ---
CODE="$(posta "$BASE/api/metas_config.php" '{"action":"save","csrf":"'"$CSRF_ADMIN"'","ano_mes":"2026-13","valor":1000}' "$CK_ADM")"
check "POST com ano_mes invalido (2026-13) -> 422" "$CODE" "422"

# --- validacao de valor ---
CODE="$(posta "$BASE/api/metas_config.php" '{"action":"save","csrf":"'"$CSRF_ADMIN"'","ano_mes":"2026-09","valor":0}' "$CK_ADM")"
check "POST com valor 0 -> 422" "$CODE" "422"
CODE="$(posta "$BASE/api/metas_config.php" '{"action":"save","csrf":"'"$CSRF_ADMIN"'","ano_mes":"2026-09","valor":-500}' "$CK_ADM")"
check "POST com valor negativo -> 422" "$CODE" "422"

# --- salvar valido, como admin ---
curl -s -X POST -b "$CK_ADM" -H 'content-type: application/json' \
  -d '{"action":"save","csrf":"'"$CSRF_ADMIN"'","ano_mes":"2026-09","valor":12345}' \
  "$BASE/api/metas_config.php" -o "$J"
check "POST save valido (admin) -> ok:true" "$(g "$J" "d['ok']")" "True"

curl -s -b "$CK_ADM" "$BASE/api/metas_config.php" -o "$J"
check "GET seguinte devolve o valor gravado" "$(g "$J" "float(d['metas']['2026-09']['valor'])")" "12345.0"

# --- salvar 2x no mesmo mes: o segundo valor vence, 1 linha (nao 2) ---
curl -s -X POST -b "$CK_ADM" -H 'content-type: application/json' \
  -d '{"action":"save","csrf":"'"$CSRF_ADMIN"'","ano_mes":"2026-09","valor":54321}' \
  "$BASE/api/metas_config.php" -o /dev/null
curl -s -b "$CK_ADM" "$BASE/api/metas_config.php" -o "$J"
check "salvar 2x: o segundo valor vence" "$(g "$J" "float(d['metas']['2026-09']['valor'])")" "54321.0"
LINHAS="$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM metas_venda WHERE ano_mes='2026-09'")"
check "salvar 2x: existe 1 linha, nao 2" "$LINHAS" "1"

# --- apagar ---
curl -s -X POST -b "$CK_ADM" -H 'content-type: application/json' \
  -d '{"action":"delete","csrf":"'"$CSRF_ADMIN"'","ano_mes":"2026-09"}' \
  "$BASE/api/metas_config.php" -o "$J"
check "POST delete -> ok:true" "$(g "$J" "d['ok']")" "True"
curl -s -b "$CK_ADM" "$BASE/api/metas_config.php" -o "$J"
check "apos delete, o mes some do GET" "$(g "$J" "'2026-09' in d['metas']")" "False"

# --- api/metas.php devolve metas_cadastradas ---
curl -s -X POST -b "$CK_ADM" -H 'content-type: application/json' \
  -d '{"action":"save","csrf":"'"$CSRF_ADMIN"'","ano_mes":"2026-08","valor":99999}' \
  "$BASE/api/metas_config.php" -o /dev/null
curl -s -b "$CK_ADM" "$BASE/api/metas.php" -o "$J"
check "api/metas.php ok:true"                        "$(g "$J" "d['ok']")" "True"
check "api/metas.php traz metas_cadastradas do mes"   "$(g "$J" "float(d['metas_cadastradas']['2026-08'])")" "99999.0"

# --- a tabela NAO foi parar no banco de pedidos ---
TAB="$(sqlite3 "$W/clientes.sqlite" "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='metas_venda'")"
check "metas_venda nao existe em clientes.sqlite" "$TAB" "0"

if [ "$falhas" = 0 ]; then echo "test-metas-config: TODOS OS CHECKS PASSARAM"; else echo "test-metas-config: $falhas CHECK(S) FALHARAM"; exit 1; fi
