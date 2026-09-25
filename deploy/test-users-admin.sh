#!/usr/bin/env bash
# Plano 260 — teste de acesso à Administração e ao CRUD de usuários.
# Em 13/08/2026 a área ficou exclusiva do dono; em 03/09/2026 o operador reverteu
# essa regra para que TODO admin veja, crie, edite cargos e exclua usuários.
# Gestor e demais continuam fora, enquanto o dono permanece admin+ativo e não removível.
# A suíte cobre página, menu, API e a proteção contra auto-rebaixamento de um admin.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8229
cleanup() { for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; wait "${SRV_PID:-0}" 2>/dev/null || true; rm -rf "$W"; }
trap cleanup EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() { # nome, obtido, esperado
  if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi
}
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }
posta() { # url, body, cookie -> status HTTP
  curl -s -o /dev/null -w '%{http_code}' -X POST -b "$3" -H 'content-type: application/json' -d "$2" "$1"
}
qtd() { sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM users WHERE email='$1'"; }
papel() { sqlite3 "$W/app.sqlite" "SELECT role FROM users WHERE email='$1'"; }
ativo() { sqlite3 "$W/app.sqlite" "SELECT active FROM users WHERE email='$1'"; }

DONO='dono@teste.test'
cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'$DONO','OWNER_NAME'=>'Dono',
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

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
# Plano 260: dispara db_migrate para criar users e semear o dono como admin.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

# Plano 260: três sessões forjadas — dono, outro admin e gestor.
CSRF="csrf-users"; NOW="$(date +%s)"
sess() { # arquivo, uid
  printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:%s:"%s";' "$2" "$NOW" "$NOW" "${#CSRF}" "$CSRF" \
    > "$W/sessions/sess_$1"
}
UID_DONO="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='$DONO'")"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('admin2@teste.test','Admin Dois','admin',1)"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('gestor@teste.test','Gestor','gestor',1)"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('alvo@teste.test','Alvo','midia',1)"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('excluir@teste.test','Excluir','vendedor',1)"
UID_ADMIN2="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='admin2@teste.test'")"
UID_GESTOR="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='gestor@teste.test'")"
ID_ALVO="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='alvo@teste.test'")"
ID_EXCLUIR="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='excluir@teste.test'")"
ID_DONO_ROW="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='$DONO'")"
sess dono "$UID_DONO"; sess adm2 "$UID_ADMIN2"; sess gestor "$UID_GESTOR"
CK_DONO='PAINELSID=dono'; CK_ADM2='PAINELSID=adm2'; CK_GESTOR='PAINELSID=gestor'
URL="http://127.0.0.1:$PORT/api/users.php"

check "fixture: o dono foi semeado como admin" "$(papel "$DONO")" "admin"

# ---- caso 1: dono e admin listam; gestor não ----
for QUEM in dono adm2; do
  COOKIE="$CK_DONO"; [ "$QUEM" = adm2 ] && COOKIE="$CK_ADM2"
  J="$W/list_$QUEM.json"
  CODE="$(curl -s -o "$J" -w '%{http_code}' -b "$COOKIE" "$URL?action=list")"
  check "caso 1: $QUEM lista (200)" "$CODE" "200"
  check "caso 1: payload de $QUEM traz owner" "$(g "$J" "d.get('owner','')")" "$DONO"
done
CODE="$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_GESTOR" "$URL?action=list")"
check "caso 1: gestor não lista (403)" "$CODE" "403"

# ---- caso 2: página só para admin ----
PG="$W/admin_adm2.html"
CODE="$(curl -s -o "$PG" -w '%{http_code}' -b "$CK_ADM2" "http://127.0.0.1:$PORT/admin.php")"
check "caso 2: ADMIN2 abre admin.php (200)" "$CODE" "200"
check "caso 2: ADMIN2 recebe a tabela" "$(grep -c 'user-rows' "$PG" || true)" "1"
PG="$W/admin_gestor.html"
CODE="$(curl -s -o "$PG" -w '%{http_code}' -b "$CK_GESTOR" "http://127.0.0.1:$PORT/admin.php")"
check "caso 2: GESTOR recebe 403" "$CODE" "403"
check "caso 2: página 403 não vaza user-rows" "$(grep -c 'user-rows' "$PG" || true)" "0"

# ---- caso 2c: menu mostra Administração aos admins, não ao gestor ----
for QUEM in dono adm2 gestor; do
  COOKIE="$CK_DONO"; [ "$QUEM" = adm2 ] && COOKIE="$CK_ADM2"; [ "$QUEM" = gestor ] && COOKIE="$CK_GESTOR"
  curl -s -b "$COOKIE" "http://127.0.0.1:$PORT/index.php" -o "$W/nav_$QUEM.html"
done
check "caso 2c: menu do DONO tem Administração" "$(grep -c '"key":"admin"' "$W/nav_dono.html" || true)" "1"
check "caso 2c: menu do ADMIN2 tem Administração" "$(grep -c '"key":"admin"' "$W/nav_adm2.html" || true)" "1"
check "caso 2c: menu do GESTOR não tem Administração" "$(grep -c '"key":"admin"' "$W/nav_gestor.html" || true)" "0"
check "caso 2c: GESTOR continua com Orgânico" "$(grep -c '"key":"organico"' "$W/nav_gestor.html" || true)" "1"

# ---- caso 3: admin cria; gestor não ----
BODY='{"action":"save","csrf":"'"$CSRF"'","email":"novo@teste.test","name":"Novo","role":"midia","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 3: ADMIN2 cria (200)" "$CODE" "200"
check "caso 3: usuário criado existe" "$(qtd novo@teste.test)" "1"
BODY='{"action":"save","csrf":"'"$CSRF"'","email":"negado@teste.test","name":"Negado","role":"midia","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_GESTOR")"
check "caso 3: GESTOR não cria (403)" "$CODE" "403"
check "caso 3: usuário negado não existe" "$(qtd negado@teste.test)" "0"

# ---- caso 4: admin edita nome e papel; gestor não ----
BODY='{"action":"save","csrf":"'"$CSRF"'","id":'"$ID_ALVO"',"email":"alvo@teste.test","name":"Alvo Editado","role":"vendedor,gestor","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 4: ADMIN2 edita (200)" "$CODE" "200"
check "caso 4: nome foi editado" "$(sqlite3 "$W/app.sqlite" "SELECT name FROM users WHERE id=$ID_ALVO")" "Alvo Editado"
check "caso 4: papel foi editado" "$(papel alvo@teste.test)" "vendedor,gestor"
BODY='{"action":"save","csrf":"'"$CSRF"'","id":'"$ID_ALVO"',"email":"alvo@teste.test","name":"Gestor Não Pode","role":"admin","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_GESTOR")"
check "caso 4: GESTOR não edita (403)" "$CODE" "403"
check "caso 4: tentativa do GESTOR não mudou nome" "$(sqlite3 "$W/app.sqlite" "SELECT name FROM users WHERE id=$ID_ALVO")" "Alvo Editado"

# ---- caso 5: gestor não exclui; admin exclui usuário comum ----
BODY='{"action":"delete","csrf":"'"$CSRF"'","id":'"$ID_EXCLUIR"'}'
CODE="$(posta "$URL" "$BODY" "$CK_GESTOR")"
check "caso 5: GESTOR não exclui (403)" "$CODE" "403"
check "caso 5: usuário continua após GESTOR" "$(qtd excluir@teste.test)" "1"
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 5: ADMIN2 exclui (200)" "$CODE" "200"
check "caso 5: usuário sumiu do banco" "$(qtd excluir@teste.test)" "0"

# ---- caso 6: dono continua intocável ----
BODY='{"action":"save","csrf":"'"$CSRF"'","id":'"$ID_DONO_ROW"',"email":"'"$DONO"'","name":"Dono","role":"gestor","active":0}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 6: ADMIN2 salva tentativa no DONO (200)" "$CODE" "200"
check "caso 6: DONO continua admin" "$(papel "$DONO")" "admin"
check "caso 6: DONO continua ativo" "$(ativo "$DONO")" "1"
BODY='{"action":"save","csrf":"'"$CSRF"'","id":'"$ID_DONO_ROW"',"email":"outro@teste.test","name":"Dono","role":"admin","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 6: ADMIN2 não troca o e-mail do DONO (403)" "$CODE" "403"
check "caso 6: e-mail do DONO intacto" "$(qtd "$DONO")" "1"
BODY='{"action":"delete","csrf":"'"$CSRF"'","id":'"$ID_DONO_ROW"'}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 6: ADMIN2 não exclui o DONO (403)" "$CODE" "403"
check "caso 6: DONO continua no banco" "$(qtd "$DONO")" "1"

# ---- caso 7: admin não pode rebaixar a si mesmo ----
BODY='{"action":"save","csrf":"'"$CSRF"'","id":'"$UID_ADMIN2"',"email":"admin2@teste.test","name":"Admin Dois","role":"gestor","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 7: auto-rebaixamento recebe 400" "$CODE" "400"
check "caso 7: ADMIN2 continua admin" "$(papel admin2@teste.test)" "admin"

if [ "$falhas" = 0 ]; then
  echo "test-users-admin: TODOS OS CHECKS PASSARAM"
else
  echo "test-users-admin: $falhas CHECK(S) FALHARAM"
  exit 1
fi
