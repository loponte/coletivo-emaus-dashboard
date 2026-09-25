#!/usr/bin/env bash
# Teste HTTP do gate e da validação do Financeiro (Plano 248). Monta config, banco
# e sessões sintéticos. Plano 251: GET lê o espelho sem token; só o POST sync falha 502.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8248
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() { # nome, got, esperado
  if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi
}
json_val() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }

cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'admin@teste.local','OWNER_NAME'=>'Admin Teste',
  'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
  'CLIENTES_DB_PATH'=>'$W/clientes.sqlite','LOJA_WEBHOOK_TOKEN'=>'t',
  'OP_TOKEN_SECRET'=>'t','OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php',
  'SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,'SESSION_ABSOLUTE'=>86400,
  'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,'OTP_MAX_ATTEMPTS'=>5,
  'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'',
  'GOOGLE_CLIENT_ID'=>'x',
  'FINANCEIRO_SYNC_TOKEN'=>'tok-cron',
  'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP

PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db();' "$WEB/inc/bootstrap.php"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('vendedor@teste.local','Vendedor Teste','vendedor',1)"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('loja@teste.local','Loja Teste','loja',1)"
UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin' LIMIT 1")"
UID_VENDEDOR="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='vendedor' LIMIT 1")"
UID_LOJA="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='loja' LIMIT 1")"

mk_session() { # arquivo, uid
  local now; now="$(date +%s)"
  printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf251";' "$2" "$now" "$now" > "$1"
}
mk_session "$W/sessions/sess_admin248" "$UID_ADMIN"
mk_session "$W/sessions/sess_vendedor248" "$UID_VENDEDOR"
mk_session "$W/sessions/sess_loja248" "$UID_LOJA"

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 30); do
  if curl -s -o /dev/null "http://127.0.0.1:$PORT/api/financeiro.php?tipo=pagar"; then break; fi
  sleep 0.1
done

BASE="http://127.0.0.1:$PORT/api/financeiro.php"
J="$W/out.json"
get_code() { # url, cookie opcional
  if [ -n "${2:-}" ]; then curl -s -o "$J" -w '%{http_code}' -b "$2" "$1"; else curl -s -o "$J" -w '%{http_code}' "$1"; fi
}

check "sem sessão -> HTTP 401" "$(get_code "$BASE?tipo=pagar")" "401"
check "papel vendedor -> HTTP 403" "$(get_code "$BASE?tipo=pagar" 'PAINELSID=vendedor248')" "403"
# Plano 255: 'loja' virou gestor em runtime — e gestor VÊ o financeiro (tudo menos usuários).
check "papel loja (legado->gestor) -> HTTP 200" "$(get_code "$BASE?tipo=pagar&de=2026-08-01&ate=2026-08-31" 'PAINELSID=loja248')" "200"
check "admin com tipo inválido -> HTTP 400" "$(get_code "$BASE?tipo=x" 'PAINELSID=admin248')" "400"
check "admin com data impossível -> HTTP 400" "$(get_code "$BASE?tipo=pagar&de=2026-13-99" 'PAINELSID=admin248')" "400"
check "GET válido sem token -> HTTP 200" "$(get_code "$BASE?tipo=pagar&de=2026-08-01&ate=2026-08-31" 'PAINELSID=admin248')" "200"
check "GET vazio e nunca sincronizado" "$(json_val "$J" "[len(d['rows']),d['sync']['erro']]")" "[0, None]"
check "POST sync sem token -> HTTP 502" "$(curl -s -o "$J" -w '%{http_code}' -b 'PAINELSID=admin248' -H 'Content-Type: application/json' --data '{"action":"sync","tipo":"pagar","de":"2026-08-01","ate":"2026-08-31","csrf":"csrf251"}' "$BASE")" "502"
check "sync sem token devolve ok:false" "$(json_val "$J" "d['ok']")" "False"

# Plano 254 — caminho do cron: X-Sync-Token libera SÓ o POST action=sync, sem sessão nem CSRF.
post_tok() { curl -s -o "$J" -w '%{http_code}' -H "X-Sync-Token: $1" -H 'Content-Type: application/json' --data "$2" "$BASE"; }
# 502 (e não 401/403) = passou do portão e parou no Bling, que não existe neste teste.
check "cron: token certo, sem sessão -> passa do portão (502 do Bling ausente)" "$(post_tok tok-cron '{"action":"sync","tipo":"pagar","de":"2026-08-01","ate":"2026-08-31"}')" "502"
check "cron: token errado -> 401" "$(post_tok errado '{"action":"sync","tipo":"pagar"}')" "401"
check "cron: token certo mas action=incluir -> 403" "$(post_tok tok-cron '{"action":"incluir","tipo":"pagar","chave":"cron-nao-pode-1"}')" "403"
check "cron: GET com token e sem sessão -> 401 (token não lê nada)" "$(curl -s -o "$J" -w '%{http_code}' -H 'X-Sync-Token: tok-cron' "$BASE?tipo=pagar")" "401"

# Config SEM a chave = caminho desligado: até o token 'certo' leva 401.
kill "$SRV_PID" 2>/dev/null || true; sleep 0.3
sed -i.bak "/FINANCEIRO_SYNC_TOKEN/d" "$W/painel-config.php"
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" >> "$W/srv.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 30); do
  if curl -s -o /dev/null "http://127.0.0.1:$PORT/api/financeiro.php?tipo=pagar"; then break; fi
  sleep 0.1
done
check "cron: config sem FINANCEIRO_SYNC_TOKEN -> 401 mesmo com header" "$(post_tok tok-cron '{"action":"sync","tipo":"pagar"}')" "401"

if [ "$falhas" -gt 0 ]; then
  echo "test-financeiro-acesso: $falhas FALHA(S)"; echo "--- servidor ---"; tail -80 "$W/srv.log"; exit 1
fi
echo "test-financeiro-acesso: TODOS OS CHECKS PASSARAM"
