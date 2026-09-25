#!/usr/bin/env bash
# Teste do api/clientes.php — modo `?ficha=<id>` (Plano 222): a ficha de UM cliente,
# sob demanda, com os campos de contato que a LISTAGEM não devolve. Sem framework:
# monta config + banco sintéticos, sobe `php -S`, forja sessão e confere o JSON.
# Mesmo espírito de deploy/test-clientes-publico.sh (Plano 185), que é o modelo.
#
# As DUAS portas de segurança deste plano, e por que cada uma tem caso próprio:
#   · 403 para quem não é admin/loja — o front esconde o botão, mas controle só no
#     front não é controle. O `vendedor` VÊ a aba Clientes (GESTAO_SUB), então ele é
#     exatamente o papel que prova que a checagem da ficha é independente da aba.
#   · id não-numérico → 400, incluindo tentativa de injeção. O id é interpolado em
#     lugar nenhum (vai por bindValue), mas a validação é a primeira barreira e o
#     teste garante que ela não devolve a LISTA por engano.
#
# E o caso que impede a ficha de MENTIR: total_gasto da ficha == total_gasto da mesma
# linha em ?recorte=lista. Se divergir, alguém trocou o critério de pedido pago num
# dos dois lados (ver a divergência consciente documentada em api/clientes.php).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8177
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

# Fixtures. Dado SINTÉTICO de propósito — o checar-pii-no-git.sh vigia este diretório.
#   40  telefone com 11 digitos, endereco completo -> o caso feliz
#   41  SEM telefone                               -> prova que a ficha não quebra sem contato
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

INSERT INTO clientes (id,nome,email,tipo,telefone,endereco,bairro,cidade,estado,cep,data_criacao) VALUES
 (40,'Fulano Sintetico','c40@exemplo.test','PF','11900000000','Rua Um, 100','Centro','Sao Paulo','SP','01000000','2024-01-10T09:00:00'),
 (41,'Beltrano Sem Fone','c41@exemplo.test','PF',NULL,NULL,NULL,'Rio de Janeiro','RJ',NULL,'2024-02-20T09:00:00');

-- 40: dois pedidos válidos (300) + um CANCELADO (999). O cancelado NÃO pode entrar no
-- total_gasto: é o mesmo critério "cancelado = 0" da listagem.
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at) VALUES
 (401, 40, date('now','-10 days')||'T10:00:00', 'Pedido Pago', 0, 200, datetime('now')),
 (402, 40, date('now','-5 days')||'T10:00:00',  'Pedido Pago', 0, 100, datetime('now')),
 (403, 40, date('now','-3 days')||'T10:00:00',  'Pedido Cancelado', 1, 999, datetime('now')),
 (410, 41, date('now','-20 days')||'T10:00:00', 'Pedido Pago', 0, 50,  datetime('now'));

INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES
 (401, 'SKU-A', 'Camiseta A', 12),
 (402, 'SKU-A', 'Camiseta A', 2),
 (403, 'SKU-A', 'Camiseta A', 30),
 (410, 'SKU-A', 'Camiseta A', 1);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
# Dispara o db_migrate (cria app.sqlite + seed do OWNER como admin) — mesmo truque do
# test-clientes-publico.sh: um POST com token errado no webhook de produto basta.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE active=1 LIMIT 1")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_ADMIN" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t222a"

# Um VENDEDOR de verdade: ele passa no gate da aba Clientes (GESTAO_SUB inclui vendedor),
# então só a checagem da própria ficha pode barrá-lo. É o que torna este caso honesto.
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('vend@t.t','Vendedor','vendedor',1)"
UID_VEND="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='vend@t.t'")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_VEND" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t222v"

# Um SOCIAL: papel que NÃO está na lista da ficha (admin/loja/vendedor) — é quem
# mantém honesto o gate do servidor depois que o vendedor passou a entrar (plano 232).
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('social@t.t','Social','social',1)"
UID_SOC="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='social@t.t'")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_SOC" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t222s"

http_code() { curl -s -o "$2" -w '%{http_code}' -b "PAINELSID=$3" "$1"; }

# --- caso 1: ficha de cliente existente, como admin ---
J1="$W/ficha40.json"
C1="$(http_code "http://127.0.0.1:$PORT/api/clientes.php?ficha=40" "$J1" t222a)"
check "ficha=40 (admin) -> HTTP 200" "$C1" "200"
check "ficha=40 -> ok:true" \
  "$(python3 -c "import json;print(json.load(open('$J1'))['ok'])")" "True"
check "ficha=40 -> telefone preenchido (a LISTAGEM nao traz esse campo)" \
  "$(python3 -c "import json;print(json.load(open('$J1'))['cliente']['telefone'])")" "11900000000"
check "ficha=40 -> endereco preenchido" \
  "$(python3 -c "import json;print(json.load(open('$J1'))['cliente']['endereco'])")" "Rua Um, 100"

# --- caso 2: vendedor passou a VER a ficha (plano 232) ---
# Decisão do operador (17/08/2026): é o vendedor quem clica no botão de WhatsApp da
# ficha pra chamar quem comprou na loja física — 403 aqui inviabilizaria o plano 233
# inteiro. O gate continua existindo pros papéis fora de admin/loja/vendedor (caso 2b).
J2="$W/ficha40_vend.json"
C2="$(http_code "http://127.0.0.1:$PORT/api/clientes.php?ficha=40" "$J2" t222v)"
check "ficha=40 (vendedor) -> HTTP 200 (plano 232)" "$C2" "200"
check "ficha=40 (vendedor) -> telefone vem (ele precisa pro WhatsApp)" \
  "$(python3 -c "import json;print(json.load(open('$J2'))['cliente']['telefone'])")" "11900000000"

# --- caso 2b: social continua levando 403 DO SERVIDOR ---
J2B="$W/ficha40_social.json"
C2B="$(http_code "http://127.0.0.1:$PORT/api/clientes.php?ficha=40" "$J2B" t222s)"
check "ficha=40 (social) -> HTTP 403" "$C2B" "403"
check "403 nao vaza telefone no corpo" \
  "$(grep -c '11900000000' "$J2B" || true)" "0"

# --- caso 3: id que nao existe -> 404 ---
J3="$W/ficha_inexistente.json"
C3="$(http_code "http://127.0.0.1:$PORT/api/clientes.php?ficha=999999" "$J3" t222a)"
check "ficha=999999 -> HTTP 404" "$C3" "404"
check "ficha=999999 -> ok:false" \
  "$(python3 -c "import json;print(json.load(open('$J3'))['ok'])")" "False"

# --- caso 4: id nao-numerico -> 400 ---
J4="$W/ficha_abc.json"
C4="$(http_code "http://127.0.0.1:$PORT/api/clientes.php?ficha=abc" "$J4" t222a)"
check "ficha=abc -> HTTP 400" "$C4" "400"

# --- caso 5: tentativa de injecao -> 400 e NAO devolve lista ---
J5="$W/ficha_injecao.json"
C5="$(http_code "http://127.0.0.1:$PORT/api/clientes.php?ficha=1%20OR%201=1" "$J5" t222a)"
check "ficha=<injecao> -> HTTP 400" "$C5" "400"
check "ficha=<injecao> nao devolve a LISTA (sem chave rows)" \
  "$(grep -c '"rows"' "$J5" || true)" "0"

# --- caso 6: o numero da ficha bate com o da tabela ---
# Este e o caso que impede a ficha de contradizer a linha. 200+100 = 300; o pedido
# cancelado de 999 fica de fora dos DOIS lados.
JL="$W/lista.json"
curl -s -b "PAINELSID=t222a" "http://127.0.0.1:$PORT/api/clientes.php?per=50" -o "$JL"
GASTO_FICHA="$(python3 -c "import json;print(int(float(json.load(open('$J1'))['cliente']['total_gasto'])))")"
GASTO_LISTA="$(python3 -c "
import json
d=json.load(open('$JL'))
r=[x for x in d['rows'] if x['cliente_id']==40][0]
print(int(float(r['total_gasto'])))")"
check "total_gasto: ficha == linha da tabela" "$GASTO_FICHA" "$GASTO_LISTA"
check "total_gasto exclui o pedido cancelado (300, nao 1299)" "$GASTO_FICHA" "300"

# --- extra: cliente sem telefone nao quebra a ficha ---
J7="$W/ficha41.json"
C7="$(http_code "http://127.0.0.1:$PORT/api/clientes.php?ficha=41" "$J7" t222a)"
check "ficha=41 (sem telefone) -> HTTP 200" "$C7" "200"
check "ficha=41 -> telefone nulo, sem erro" \
  "$(python3 -c "import json;print(json.load(open('$J7'))['cliente']['telefone'])")" "None"

# --- extra: a LISTAGEM continua sem PII (regra 1 do plano) ---
check "listagem NAO devolve telefone" "$(grep -c '"telefone"' "$JL" || true)" "0"

if [ "$falhas" -gt 0 ]; then
  echo "test-clientes-ficha: $falhas FALHA(S)"; exit 1
fi
echo "test-clientes-ficha: TODOS OS CHECKS PASSARAM"
