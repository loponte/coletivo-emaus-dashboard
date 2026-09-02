#!/usr/bin/env bash
# Teste do api/users.php — quem pode mexer em USUÁRIOS (decisão do operador, 2026-08-13).
#
# A regra: a ADMINISTRAÇÃO INTEIRA é do DONO (OWNER_EMAIL do painel-config.php). Para os
# demais admins a página some do menu, não abre nem digitando a URL, e a API que a
# alimenta recusa junto — senão a tela sumiria mas os dados continuariam a uma
# requisição de distância.
#
# Por que as TRÊS ações e não só `criar`, que foi o pedido original: um admin que pode
# EDITAR troca o papel de um membro para `admin`, ou troca o e-mail de uma conta pelo
# dele — nos dois casos fabrica um admin novo sem tocar no botão "Adicionar usuário".
# Os checks de escalação abaixo (casos 6 e 7) são justamente essa porta dos fundos.
#
# Três papéis forjados: DONO (admin + é o OWNER_EMAIL), ADMIN2 (admin, não é o dono) e
# LOJA (nem entra na tela). O que separa esta suíte das outras é que a fronteira
# testada não é "os dados batem", é "o servidor RECUSA" — esconder o botão no front
# não é controle de acesso.
#
# Cada curl que só interessa pelo STATUS grava numa variável ANTES de comparar (nunca
# inline dentro do check) — mesma armadilha documentada em test-metas-config.sh.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8229
trap 'kill "${SRV_PID:-0}" 2>/dev/null || true; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() { # nome, got, esperado
  if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi
}
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }
posta() { # url-body-cookie -> só o status HTTP
  curl -s -o /dev/null -w '%{http_code}' -X POST -b "$3" -H 'content-type: application/json' -d "$2" "$1"
}
qtd() { sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM users WHERE email='$1'"; }
papel() { sqlite3 "$W/app.sqlite" "SELECT role FROM users WHERE email='$1'"; }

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
# dispara o db_migrate (cria users e semeia o OWNER como admin)
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

# ---- três sessões forjadas ----
CSRF="csrf-users"; NOW="$(date +%s)"
sess() { # arquivo, uid
  printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:%s:"%s";' "$2" "$NOW" "$NOW" "${#CSRF}" "$CSRF" \
    > "$W/sessions/sess_$1"
}
UID_DONO="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='$DONO'")"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('admin2@teste.test','Admin Dois','admin',1)"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('loja@teste.test','Loja','loja',1)"
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('alvo@teste.test','Alvo','membro',1)"
UID_ADMIN2="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='admin2@teste.test'")"
UID_LOJA="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='loja@teste.test'")"
ID_ALVO="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='alvo@teste.test'")"
sess dono "$UID_DONO"; sess adm2 "$UID_ADMIN2"; sess loja "$UID_LOJA"
CK_DONO='PAINELSID=dono'; CK_ADM2='PAINELSID=adm2'; CK_LOJA='PAINELSID=loja'
URL="http://127.0.0.1:$PORT/api/users.php"

check "fixture: o dono foi semeado como admin" "$(papel "$DONO")" "admin"

# ---- caso 1: LISTAR é do dono; admin comum nem lê ----
J="$W/list_dono.json"
CODE="$(curl -s -o "$J" -w '%{http_code}' -b "$CK_DONO" "$URL?action=list")"
check "caso 1: o DONO lista (200)"                 "$CODE" "200"
check "caso 1: a lista veio mesmo"                 "$(g "$J" "d['ok']")" "True"
check "caso 1: o payload diz quem e o dono"        "$(g "$J" "d['owner']")" "$DONO"

CODE="$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_ADM2" "$URL?action=list")"
check "caso 1: admin comum NAO lista (403)"        "$CODE" "403"

# ---- caso 2: papel sem 'admin' nem lista ----
CODE="$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_LOJA" "$URL?action=list")"
check "caso 2: papel loja nao lista (403)"         "$CODE" "403"

# ---- caso 2b: a PÁGINA admin.php, não só a API ----
# Esconder do menu é apresentação; o que vale é a página recusar quem digita a URL.
CODE="$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_DONO" "http://127.0.0.1:$PORT/admin.php")"
check "caso 2b: o DONO abre admin.php (200)"       "$CODE" "200"
PG="$W/admin_adm2.html"
CODE="$(curl -s -o "$PG" -w '%{http_code}' -b "$CK_ADM2" "http://127.0.0.1:$PORT/admin.php")"
check "caso 2b: admin comum NAO abre admin.php (403)" "$CODE" "403"
check "caso 2b: e a pagina nao vaza a tabela de usuarios" \
  "$(grep -c 'user-rows' "$PG" || true)" "0"

# ---- caso 2c: o item some do MENU de quem não é dono ----
# O menu é montado por nav_script() no PHP; basta ler o window.__NAV de qualquer página
# que o usuário PODE abrir.
NAV_DONO="$W/nav_dono.html"; NAV_ADM2="$W/nav_adm2.html"
curl -s -b "$CK_DONO" "http://127.0.0.1:$PORT/index.php" -o "$NAV_DONO"
curl -s -b "$CK_ADM2" "http://127.0.0.1:$PORT/index.php" -o "$NAV_ADM2"
check "caso 2c: o menu do DONO tem Administracao"  "$(grep -c '"key":"admin"' "$NAV_DONO" || true)" "1"
check "caso 2c: o menu do admin comum NAO tem"     "$(grep -c '"key":"admin"' "$NAV_ADM2" || true)" "0"
# Plano 259: a ancora era '"key":"gestao"', que sumiu quando a Gestao ficou com UMA aba
# (o Financeiro) e nav_script passou a colapsa-la em 'gestao:financeiro'. 'organico' e
# pagina sem abas — nao colapsa, nao muda de chave.
check "caso 2c: o admin comum continua com as outras paginas" \
  "$(grep -c '"key":"organico"' "$NAV_ADM2" || true)" "1"

# ---- caso 3: CRIAR — o pedido original ----
BODY='{"action":"save","csrf":"'"$CSRF"'","email":"novo@teste.test","name":"Novo","role":"membro","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 3: admin comum NAO cria (403)"         "$CODE" "403"
check "caso 3: e o usuario nao existe no banco"    "$(qtd novo@teste.test)" "0"
CODE="$(posta "$URL" "$BODY" "$CK_DONO")"
check "caso 3: o DONO cria (200)"                  "$CODE" "200"
check "caso 3: o usuario existe agora"             "$(qtd novo@teste.test)" "1"

# ---- caso 4: EDITAR ----
BODY='{"action":"save","csrf":"'"$CSRF"'","id":'"$ID_ALVO"',"email":"alvo@teste.test","name":"Alvo Editado","role":"membro","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 4: admin comum NAO edita (403)"        "$CODE" "403"
check "caso 4: o nome nao mudou"                   "$(sqlite3 "$W/app.sqlite" "SELECT name FROM users WHERE id=$ID_ALVO")" "Alvo"
CODE="$(posta "$URL" "$BODY" "$CK_DONO")"
check "caso 4: o DONO edita (200)"                 "$CODE" "200"
check "caso 4: o nome mudou"                       "$(sqlite3 "$W/app.sqlite" "SELECT name FROM users WHERE id=$ID_ALVO")" "Alvo Editado"

# ---- caso 4b (Plano 255): multi-papel — o save normaliza o CSV ----
# legado traduz (analitico->gestor), lixo sai, espaços não atrapalham.
BODY='{"action":"save","csrf":"'"$CSRF"'","id":'"$ID_ALVO"',"email":"alvo@teste.test","name":"Alvo Editado","role":"vendedor, midia ,analitico,xyz","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_DONO")"
check "caso 4b: dono salva multi-papel (200)"      "$CODE" "200"
check "caso 4b: CSV normalizado no banco"          "$(papel alvo@teste.test)" "vendedor,midia,gestor"

# ---- caso 5: EXCLUIR ----
ID_NOVO="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='novo@teste.test'")"
BODY='{"action":"delete","csrf":"'"$CSRF"'","id":'"$ID_NOVO"'}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 5: admin comum NAO exclui (403)"       "$CODE" "403"
check "caso 5: o usuario continua la"              "$(qtd novo@teste.test)" "1"
CODE="$(posta "$URL" "$BODY" "$CK_DONO")"
check "caso 5: o DONO exclui (200)"                "$CODE" "200"
check "caso 5: o usuario sumiu"                    "$(qtd novo@teste.test)" "0"

# ---- caso 6: ESCALAÇÃO por promoção — a porta dos fundos ----
# É por causa deste caso que a regra cobre `editar`, e não só `criar`.
BODY='{"action":"save","csrf":"'"$CSRF"'","id":'"$ID_ALVO"',"email":"alvo@teste.test","name":"Alvo","role":"admin","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 6: admin comum NAO promove ninguem a admin (403)" "$CODE" "403"
# Plano 255: o alvo ficou com o CSV do caso 4b — o save recusado não pode tê-lo mudado.
check "caso 6: o papel do alvo nao mudou"          "$(papel alvo@teste.test)" "vendedor,midia,gestor"

# ---- caso 7: ESCALAÇÃO por troca de e-mail ----
# Sem a guarda, o admin apontaria uma conta existente para um e-mail dele e entraria por ali.
BODY='{"action":"save","csrf":"'"$CSRF"'","id":'"$ID_ALVO"',"email":"admin2-extra@teste.test","name":"Alvo","role":"admin","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_ADM2")"
check "caso 7: admin comum NAO reaponta e-mail de conta alheia (403)" "$CODE" "403"
check "caso 7: o e-mail novo nao existe"           "$(qtd admin2-extra@teste.test)" "0"

# ---- caso 8: o dono continua intocável (regra que já existia) ----
ID_DONO_ROW="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='$DONO'")"
BODY='{"action":"delete","csrf":"'"$CSRF"'","id":'"$ID_DONO_ROW"'}'
CODE="$(posta "$URL" "$BODY" "$CK_DONO")"
check "caso 8: nem o proprio dono se remove (403)" "$CODE" "403"
check "caso 8: o dono continua no banco"           "$(qtd "$DONO")" "1"

# ---- caso 9: CSRF continua exigido, inclusive do dono ----
BODY='{"action":"save","email":"semcsrf@teste.test","name":"X","role":"membro","active":1}'
CODE="$(posta "$URL" "$BODY" "$CK_DONO")"
check "caso 9: dono sem csrf -> 403"               "$CODE" "403"
check "caso 9: nada foi criado"                    "$(qtd semcsrf@teste.test)" "0"

# ---- caso 10: sem sessão nenhuma ----
CODE="$(curl -s -o /dev/null -w '%{http_code}' "$URL?action=list")"
check "caso 10: sem sessao -> 401"                 "$CODE" "401"

if [ "$falhas" = 0 ]; then echo "test-users-so-dono: TODOS OS CHECKS PASSARAM"; else echo "test-users-so-dono: $falhas CHECK(S) FALHARAM"; exit 1; fi

# PROVA POR MUTAÇÃO (rode à mão)
#
# ⚠️ ORDEM IMPORTA nas mutações 1 e 2. Hoje a guarda de topo de api/users.php
# (`pode_recurso($me,'admin')`) já barra o admin comum ANTES de qualquer ação, então
# comentar só o `exige_dono` de dentro do save/delete NÃO derruba check nenhum — o topo
# mascara. Para provar as guardas internas é preciso primeiro afrouxar o topo, simulando
# o cenário para o qual elas existem: o dia em que a LISTAGEM voltar a ser de admin.
#
#  1) Em api/users.php, comente a linha `if (!pode_recurso($me,'admin'))` do topo E o
#     `exige_dono($me);` do bloco `save`:
#     os casos 3, 4, 6 e 7 TÊM de falhar (admin comum passa a criar, editar, promover e
#     reapontar e-mail). Recolocando só o `exige_dono` — com o topo ainda afrouxado — eles
#     voltam a passar: é isso que prova que a guarda interna sozinha segura a porta, e
#     que ela não é decoração redundante.
#
#  2) Mesma receita para o `delete`: com o topo afrouxado e o `exige_dono($me);` do bloco
#     delete comentado, o caso 5 TEM de falhar — admin comum volta a excluir.
#
#  3) [FEITA nesta sessão] Em web/inc/guard.php, troque `pode_recurso($u, $resource)`
#     de volta por `role_can($u['role'], $resource)` em require_role():
#     os 2 checks do caso 2b TÊM de falhar — admin comum volta a abrir admin.php (200) e
#     a página passa a servir a tabela de usuários. Resultado observado: "got='200'
#     esperado='403'" e "got='1' esperado='0'". É a prova de que quem tranca a PÁGINA é
#     a identidade, não o papel: `admin` continua em ACCESS['admin'] de propósito.
#
#  4) Em `usuario_eh_dono()` (inc/roles.php), troque `$owner !== '' &&` por nada e
#     apague o OWNER_EMAIL do painel-config do teste: TODOS os checks de 403 viram 200,
#     porque `'' === ''` daria verdadeiro para qualquer sessão. É por isso que a função
#     nega quando não há dono configurado, em vez de liberar.
