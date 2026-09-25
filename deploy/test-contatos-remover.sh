#!/usr/bin/env bash
# Teste do api/contatos.php action=remover (Plano 238): "cliquei no WhatsApp
# errado" precisa dar pra desfazer. Sem framework: monta config + banco
# sintéticos, sobe `php -S`, forja sessão com CSRF e confere o JSON — mesmo
# molde de deploy/test-metas-config.sh (forja csrf|s:) e
# deploy/test-clientes-contato.sh (fixtures/estrutura de config).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8199
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() { # nome, got, esperado
  if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi
}
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }
posta() { # url, json-body, cookie -> HTTP status numa variável (nunca inline)
  curl -s -o /dev/null -w '%{http_code}' -X POST -b "$3" -H 'content-type: application/json' -d "$2" "$1"
}
posta_body() { # url, json-body, cookie, arquivo-saida -> HTTP status
  curl -s -o "$4" -w '%{http_code}' -X POST -b "$3" -H 'content-type: application/json' -d "$2" "$1"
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

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2

# Dispara o db_migrate (cria app.sqlite + semeia OWNER_EMAIL como admin) — mesmo
# truque de test-metas-config.sh: qualquer endpoint que chame db() serve.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin' LIMIT 1")"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('alan@t.t','Alan Vinicius Pereira Silva','vendedor',1)"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('lari@t.t','Larissa Cardozo','vendedor',1)"
UID_ALAN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='alan@t.t'")"
UID_LARI="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='lari@t.t'")"

CSRF_ADMIN="csrf-admin-p238"
CSRF_ALAN="csrf-alan-p238"
CSRF_LARI="csrf-lari-p238"
mk_session() { # arquivo, uid, csrf
  local now; now="$(date +%s)"
  printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:%s:"%s";' "$2" "$now" "$now" "${#3}" "$3" > "$1"
}
mk_session "$W/sessions/sess_admin238" "$UID_ADMIN" "$CSRF_ADMIN"
mk_session "$W/sessions/sess_alan238"  "$UID_ALAN"  "$CSRF_ALAN"
mk_session "$W/sessions/sess_lari238"  "$UID_LARI"  "$CSRF_LARI"

BASE="http://127.0.0.1:$PORT/api/contatos.php"
CK_ADM="PAINELSID=admin238"
CK_ALAN="PAINELSID=alan238"
CK_LARI="PAINELSID=lari238"
J="$W/out.json"

registrar() { # cookie, csrf, cliente_id, tela (opcional; clientes por padrão)
  posta "$BASE" "{\"action\":\"registrar\",\"cliente_id\":\"$3\",\"tela\":\"${4:-clientes}\",\"csrf\":\"$2\"}" "$1"
}
lista_vendedores() { # cliente_id -> vendedor_nome de quem AINDA tem contato com ele
  # ?status=1 agrega por vendedor (?lista=1 dedupa por CLIENTE — só mostraria 1
  # linha mesmo com Alan e Lari os dois no mesmo cliente — por isso status=1 é
  # o certo aqui).
  curl -s -b "$CK_ADM" "$BASE?status=1&ids=$1" -o "$J"
  python3 -c "
import json
d=json.load(open('$J'))
print(sorted(r['vendedor_nome'] for r in d['status'].get('$1', [])))"
}
uid_de() { # cliente_id, vendedor_nome -> vendedor_uid que o status=1 devolveu
  curl -s -b "$CK_ADM" "$BASE?status=1&ids=$1" -o "$J"
  python3 -c "
import json
d=json.load(open('$J'))
xs=[r['vendedor_uid'] for r in d['status'].get('$1', []) if r['vendedor_nome']=='$2']
print(xs[0] if xs else '')"
}

# ---------- cenário base: Alan e Larissa chamaram o MESMO cliente c1 ----------
CODE="$(registrar "$CK_ALAN" "$CSRF_ALAN" c1)"
check "registrar (alan) -> HTTP 200" "$CODE" "200"
CODE="$(registrar "$CK_LARI" "$CSRF_LARI" c1)"
check "registrar (lari) -> HTTP 200" "$CODE" "200"
check "antes de desfazer: os DOIS aparecem em c1" "$(lista_vendedores c1)" "['Alan Vinicius Pereira Silva', 'Larissa Cardozo']"
check "status=1 devolve o vendedor_uid certo do Alan" "$(uid_de c1 'Alan Vinicius Pereira Silva')" "$UID_ALAN"
check "status=1 devolve o vendedor_uid certo da Larissa" "$(uid_de c1 'Larissa Cardozo')" "$UID_LARI"

# ---------- vendedor remove o PRÓPRIO contato: some só o dele ----------
CODE="$(posta_body "$BASE" "{\"action\":\"remover\",\"cliente_id\":\"c1\",\"csrf\":\"$CSRF_ALAN\"}" "$CK_ALAN" "$J")"
check "remover (alan, o proprio) -> HTTP 200" "$CODE" "200"
check "remover (alan) -> removidos:1" "$(g "$J" "d['removidos']")" "1"
check "depois: só a Larissa continua em c1" "$(lista_vendedores c1)" "['Larissa Cardozo']"

# ---------- Plano 258 (operador, 01/09/2026): vendedor TAMBÉM desfaz o do colega ----------
# Era o contrário (plano 238: vendedor_uid ignorado para não-admin). O caderno é
# compartilhado pela Lari e pelo Allan, e o pedido foi "ver e mexer tudo em vendas".
CODE="$(posta_body "$BASE" "{\"action\":\"remover\",\"cliente_id\":\"c1\",\"vendedor_uid\":\"$UID_LARI\",\"csrf\":\"$CSRF_ALAN\"}" "$CK_ALAN" "$J")"
check "remover (alan indicando vendedor_uid da lari) -> HTTP 200" "$CODE" "200"
check "Plano 258: vendedor desfaz o do colega -> removidos:1" "$(g "$J" "d['removidos']")" "1"
check "depois: c1 fica sem ninguem (a Larissa saiu pela mao do Alan)" "$(lista_vendedores c1)" "[]"

# ---------- admin remove o de OUTRO vendedor via vendedor_uid ----------
registrar "$CK_LARI" "$CSRF_LARI" c1 >/dev/null   # repõe a Larissa em c1 para o caso do admin
CODE="$(posta_body "$BASE" "{\"action\":\"remover\",\"cliente_id\":\"c1\",\"vendedor_uid\":\"$UID_LARI\",\"csrf\":\"$CSRF_ADMIN\"}" "$CK_ADM" "$J")"
check "remover (admin, vendedor_uid=lari) -> HTTP 200" "$CODE" "200"
check "remover (admin) -> removidos:1" "$(g "$J" "d['removidos']")" "1"
check "depois: c1 fica sem ninguem" "$(lista_vendedores c1)" "[]"

# ---------- Plano 258: GESTOR também — e era o bug: o back checava `role === 'admin'` ----------
# Sobra do plano 255: com papéis em CSV o gestor nunca passava no back, embora o front
# lhe mostrasse o botão. Este caso falhava antes do 258.
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('gestor@t.t','Gestor','gestor',1)"
UID_GES="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='gestor@t.t'")"
CSRF_GES="csrf-ges-p258"
mk_session "$W/sessions/sess_ges258" "$UID_GES" "$CSRF_GES"
registrar "$CK_LARI" "$CSRF_LARI" c1 >/dev/null
CODE="$(posta_body "$BASE" "{\"action\":\"remover\",\"cliente_id\":\"c1\",\"vendedor_uid\":\"$UID_LARI\",\"csrf\":\"$CSRF_GES\"}" "PAINELSID=ges258" "$J")"
check "remover (gestor, vendedor_uid=lari) -> HTTP 200" "$CODE" "200"
check "Plano 258: gestor desfaz o de outro -> removidos:1 (antes: 0, sobra do 255)" "$(g "$J" "d['removidos']")" "1"
check "depois: c1 sem ninguem de novo" "$(lista_vendedores c1)" "[]"

# ---------- CSRF obrigatório: sem token, 403 e nada some ----------
CODE="$(registrar "$CK_ALAN" "$CSRF_ALAN" c2)"
check "registrar c2 (alan) -> HTTP 200" "$CODE" "200"
CODE="$(posta_body "$BASE" "{\"action\":\"remover\",\"cliente_id\":\"c2\"}" "$CK_ALAN" "$J")"
check "remover sem csrf -> HTTP 403" "$CODE" "403"
check "sem csrf: c2 continua com o Alan (nada removido)" "$(lista_vendedores c2)" "['Alan Vinicius Pereira Silva']"

CODE="$(posta_body "$BASE" "{\"action\":\"remover\",\"cliente_id\":\"c2\",\"csrf\":\"csrf-errado\"}" "$CK_ALAN" "$J")"
check "remover com csrf ERRADO -> HTTP 403" "$CODE" "403"
check "csrf errado: c2 continua com o Alan" "$(lista_vendedores c2)" "['Alan Vinicius Pereira Silva']"

# ---------- 400 sem cliente_id ----------
CODE="$(posta_body "$BASE" "{\"action\":\"remover\",\"csrf\":\"$CSRF_ALAN\"}" "$CK_ALAN" "$J")"
check "remover sem cliente_id -> HTTP 400" "$CODE" "400"

# ---------- papel sem acesso (fora de GESTAO_SUB) -> 403 no gate geral do arquivo ----------
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('soc@t.t','Social','social',1)"
UID_SOC="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='soc@t.t'")"
CSRF_SOC="csrf-soc-p238"
mk_session "$W/sessions/sess_soc238" "$UID_SOC" "$CSRF_SOC"
CODE="$(posta_body "$BASE" "{\"action\":\"remover\",\"cliente_id\":\"c2\",\"csrf\":\"$CSRF_SOC\"}" "PAINELSID=soc238" "$J")"
check "remover (papel social, sem acesso as 3 telas) -> HTTP 403" "$CODE" "403"

# ---------- Plano 246: a visão padrão une as telas; &tela= segue compatível ----------
# O cenário anterior deixa c2 registrado para provar CSRF. Remove pela própria API
# para este recorte medir só os dois clientes sintéticos abaixo.
posta "$BASE" "{\"action\":\"remover\",\"cliente_id\":\"c2\",\"csrf\":\"$CSRF_ALAN\"}" "$CK_ALAN" >/dev/null
registrar "$CK_ADM" "$CSRF_ADMIN" X clientes >/dev/null
registrar "$CK_ADM" "$CSRF_ADMIN" Y leads >/dev/null

curl -s -b "$CK_ADM" "$BASE?lista=1" -o "$J"
check "lista global -> totais.total=2" "$(g "$J" "d['totais']['total']")" "2"
check "lista global -> ids X e Y presentes" "$(g "$J" "sorted(r['cliente_id'] for r in d['clientes'])")" "['X', 'Y']"

curl -s -b "$CK_ADM" "$BASE?lista=1&tela=leads" -o "$J"
check "lista com &tela=leads -> totais.total=1" "$(g "$J" "d['totais']['total']")" "1"

if [ "$falhas" -gt 0 ]; then
  echo "test-contatos-remover: $falhas FALHA(S)"; exit 1
fi
echo "test-contatos-remover: TODOS OS CHECKS PASSARAM"
