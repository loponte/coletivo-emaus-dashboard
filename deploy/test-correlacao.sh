#!/usr/bin/env bash
# Teste do api/correlacao.php — sugestão por correlação de compra (Plano 189). Sem
# framework: monta um config + banco sintéticos, sobe `php -S`, forja sessão e confere o
# JSON. Mesmo espírito de deploy/test-clientes-atacado.sh (o modelo mais próximo).
#
# O caso que define o plano: a primeira sugestão para A é B (lift alto), NUNCA C — mesmo
# C tendo mais compradores em comum em NÚMERO ABSOLUTO. É a diferença entre uma tela que
# recomenda e uma que repete o mais vendido, e é exatamente o que o operador rejeitou
# quando recusou o critério de ticket médio na reunião de 2026-08-06.
#
# Fixture (contas feitas à mão, ver o comentário de cada bloco):
#   Produto A — 40 compradores (ids 1-39 + 900)
#   Produto B — 35 compradores, 30 deles também compraram A       -> lift(B|A) = 4.6
#   Produto C — 200 compradores ("best-seller"), 35 compraram A   -> lift(C|A) = 0.9
#     (mais em número ABSOLUTO que B, mas proporcionalmente na média — é a armadilha)
#   Produto D —   5 compradores, 4 compraram A: abaixo dos DOIS pisos (CORRELACAO_MIN_BASE
#     e CORRELACAO_MIN_JUNTOS) ao mesmo tempo. Serve para o check "?produto=D -> base_pequena"
#     (D COMO ALVO tem poucos compradores) e para "D não aparece como sugestão de A".
#   Produto F —  20 compradores, 15 compraram A: abaixo SÓ do piso CORRELACAO_MIN_BASE (20<30),
#     mas ACIMA do piso CORRELACAO_MIN_JUNTOS (15>=10). Não está no plano por nome — foi
#     acrescentado porque o produto D, do jeito que o plano descreve (5 compradores, 4 com A),
#     está abaixo dos DOIS pisos ao mesmo tempo, e por isso não isola qual piso está em teste:
#     removendo só CORRELACAO_MIN_BASE na prova por mutação, D continua de fora por causa do
#     piso de juntos (4 < 10) — o check não muda, e a mutação passaria batido. F tem juntos
#     acima do piso de MIN_JUNTOS de propósito, então SÓ o piso de base o mantém fora.
#   Produto E — comprado só num pedido CANCELADO. Não pode aparecer em lugar nenhum.
#   Cliente 900 — comprou A e C, mas não B (para o modo ?cliente=).
#   Cliente 1   — compra A TRÊS VEZES (pedidos distintos), prova que o DISTINCT do CTE
#     `cp` não deixa recompra inflar nem a contagem de compradores nem o lift.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8189
trap 'kill "${SRV_PID:-0}" 2>/dev/null || true; rm -rf "$W"' EXIT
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

-- gerador de sequência 1..300, reaproveitado em todo INSERT...SELECT abaixo
CREATE TEMP TABLE seq(n INTEGER);
WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM s WHERE n<300) INSERT INTO seq SELECT n FROM s;

-- ===== Produto A: ids 1-39 (+900) — 40 compradores =====
INSERT INTO clientes (id,nome,email,tipo) SELECT n,'A Cliente '||n,'a'||n||'@t.t','PF' FROM seq WHERE n BETWEEN 1 AND 39;
INSERT INTO clientes (id,nome,email,tipo) VALUES (900,'A Cliente 900 (tem A e C, nao B)','a900@t.t','PF');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 100000+n, n, date('now')||'T09:00:00','Pedido Pago',0,50,datetime('now') FROM seq WHERE n BETWEEN 1 AND 39;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  VALUES (100900,900,date('now')||'T09:00:00','Pedido Pago',0,50,datetime('now'));
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 100000+n,'SKU-A','PRODUTO A',1 FROM seq WHERE n BETWEEN 1 AND 39;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES (100900,'SKU-A','PRODUTO A',1);

-- cliente 1 compra A mais DUAS vezes (pedidos distintos) — prova o DISTINCT do cp
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at) VALUES
  (100951,1,date('now')||'T10:00:00','Pedido Pago',0,50,datetime('now')),
  (100952,1,date('now')||'T11:00:00','Pedido Pago',0,50,datetime('now'));
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES
  (100951,'SKU-A','PRODUTO A',1),
  (100952,'SKU-A','PRODUTO A',1);

-- ===== Produto B: A-overlap ids 1-30 (30) + 5 B-only (ids 5000-5004) = 35 =====
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 101000+n, n, date('now')||'T09:00:00','Pedido Pago',0,80,datetime('now') FROM seq WHERE n BETWEEN 1 AND 30;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 101000+n,'SKU-B','PRODUTO B',1 FROM seq WHERE n BETWEEN 1 AND 30;

INSERT INTO clientes (id,nome,email,tipo) SELECT 4999+n,'B Only '||n,'bonly'||n||'@t.t','PF' FROM seq WHERE n BETWEEN 1 AND 5;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 101100+n, 4999+n, date('now')||'T09:00:00','Pedido Pago',0,80,datetime('now') FROM seq WHERE n BETWEEN 1 AND 5;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 101100+n,'SKU-B','PRODUTO B',1 FROM seq WHERE n BETWEEN 1 AND 5;

-- ===== Produto C ("best-seller"): A-overlap ids 1-25 + 31-39 + 900 (35) + 165 C-only (ids 6000-6164) = 200 =====
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 102000+n, n, date('now')||'T09:00:00','Pedido Pago',0,120,datetime('now') FROM seq WHERE n BETWEEN 1 AND 25;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 102000+n,'SKU-C','PRODUTO C',1 FROM seq WHERE n BETWEEN 1 AND 25;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 102000+n, n, date('now')||'T09:00:00','Pedido Pago',0,120,datetime('now') FROM seq WHERE n BETWEEN 31 AND 39;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 102000+n,'SKU-C','PRODUTO C',1 FROM seq WHERE n BETWEEN 31 AND 39;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  VALUES (102900,900,date('now')||'T09:00:00','Pedido Pago',0,120,datetime('now'));
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES (102900,'SKU-C','PRODUTO C',1);

INSERT INTO clientes (id,nome,email,tipo) SELECT 5999+n,'C Only '||n,'conly'||n||'@t.t','PF' FROM seq WHERE n BETWEEN 1 AND 165;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 103000+n, 5999+n, date('now')||'T09:00:00','Pedido Pago',0,120,datetime('now') FROM seq WHERE n BETWEEN 1 AND 165;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 103000+n,'SKU-C','PRODUTO C',1 FROM seq WHERE n BETWEEN 1 AND 165;

-- ===== Produto D: A-overlap ids 1-4 (4) + 1 D-only (id 7000) = 5. Abaixo dos DOIS pisos. =====
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 104000+n, n, date('now')||'T09:00:00','Pedido Pago',0,60,datetime('now') FROM seq WHERE n BETWEEN 1 AND 4;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 104000+n,'SKU-D','PRODUTO D',1 FROM seq WHERE n BETWEEN 1 AND 4;
INSERT INTO clientes (id,nome,email,tipo) VALUES (7000,'D Only 1','donly1@t.t','PF');
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  VALUES (104900,7000,date('now')||'T09:00:00','Pedido Pago',0,60,datetime('now'));
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES (104900,'SKU-D','PRODUTO D',1);

-- ===== Produto F: A-overlap ids 5-19 (15) + 5 F-only (ids 8000-8004) = 20. Só abaixo do piso de BASE. =====
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 105000+n, n, date('now')||'T09:00:00','Pedido Pago',0,70,datetime('now') FROM seq WHERE n BETWEEN 5 AND 19;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 105000+n,'SKU-F','PRODUTO F',1 FROM seq WHERE n BETWEEN 5 AND 19;
INSERT INTO clientes (id,nome,email,tipo) SELECT 7999+n,'F Only '||n,'fonly'||n||'@t.t','PF' FROM seq WHERE n BETWEEN 1 AND 5;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 105100+n, 7999+n, date('now')||'T09:00:00','Pedido Pago',0,70,datetime('now') FROM seq WHERE n BETWEEN 1 AND 5;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 105100+n,'SKU-F','PRODUTO F',1 FROM seq WHERE n BETWEEN 1 AND 5;

-- ===== Produto E: só num pedido CANCELADO. Não pode aparecer em lugar nenhum. =====
INSERT INTO clientes (id,nome,email,tipo) VALUES (9000,'Cancelado E','cancelE@t.t','PF');
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  VALUES (109000,9000,date('now')||'T09:00:00','Pedido Cancelado',1,40,datetime('now'));
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES (109000,'SKU-E','PRODUTO E',1);

-- ===== Cliente sem nenhuma compra =====
INSERT INTO clientes (id,nome,email,tipo) VALUES (9999,'Sem Compras','semcompras@t.t','PF');
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
# Dispara o db_migrate (cria app.sqlite + seed do OWNER como admin) — mesmo truque do
# test-clientes-atacado.sh: um POST com token errado no webhook de produto já é suficiente.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t189"

# Segundo usuário, papel 'social' — não está em GESTAO_SUB['clientes'] (inc/roles.php),
# então precisa dar 403 no correlacao.php (mesma regra do api/clientes.php).
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('social@t.t','Social','social',1)"
SOCIAL_UID="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='social@t.t'")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$SOCIAL_UID" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_tsocial"

get() { # querystring -> grava em $W/out.json, imprime http_code
  curl -s -o "$W/out.json" -w '%{http_code}' -b "PAINELSID=t189" "http://127.0.0.1:$PORT/api/correlacao.php?$1"
}
jq_() { python3 -c "import json,sys; d=json.load(open('$W/out.json')); print($1)"; }

# ---------- ?produto=A ----------
CODE=$(get "produto=$(python3 -c "import urllib.parse;print(urllib.parse.quote('PRODUTO A'))")")
check "produto=A: 200"                       "$CODE" "200"
check "produto=A: ok"                        "$(jq_ "d['ok']")" "True"
check "produto=A: compradores == 40 (prova DISTINCT, cliente 1 comprou 3x)" "$(jq_ "len(d['compradores'])")" "40"
check "produto=A: primeira sugestao e B, nao C" "$(jq_ "d['sugestoes'][0]['produto']")" "PRODUTO B"
check "produto=A: lift de B == 4.6 (calculado a mao)" "$(jq_ "d['sugestoes'][0]['lift']")" "4.6"
check "produto=A: juntos de B == 30"          "$(jq_ "d['sugestoes'][0]['juntos']")" "30"
check "produto=A: D nao aparece (piso duplo)" "$(jq_ "'PRODUTO D' in [s['produto'] for s in d['sugestoes']]")" "False"
check "produto=A: F nao aparece (piso MIN_BASE, isolado do de juntos)" "$(jq_ "'PRODUTO F' in [s['produto'] for s in d['sugestoes']]")" "False"
check "produto=A: E nao aparece (pedido cancelado)" "$(jq_ "'PRODUTO E' in [s['produto'] for s in d['sugestoes']]")" "False"

# ---------- ?produto=D (alvo com poucos compradores) ----------
CODE=$(get "produto=$(python3 -c "import urllib.parse;print(urllib.parse.quote('PRODUTO D'))")")
check "produto=D: 200"                        "$CODE" "200"
check "produto=D: sugestoes vazias"           "$(jq_ "d['sugestoes']")" "[]"
check "produto=D: motivo == base_pequena"     "$(jq_ "d['motivo']")" "base_pequena"

# ---------- ?produto=E (só existe num pedido cancelado — não pode aparecer em lugar nenhum) ----------
CODE=$(get "produto=$(python3 -c "import urllib.parse;print(urllib.parse.quote('PRODUTO E'))")")
check "produto=E: compradores == 0 (pedido cancelado nao conta)" "$(jq_ "len(d['compradores'])")" "0"
check "produto=E: motivo == base_pequena"     "$(jq_ "d['motivo']")" "base_pequena"

# ---------- ?cliente=900 (comprou A e C, nao B) ----------
CODE=$(get 'cliente=900')
check "cliente=900: 200"                      "$CODE" "200"
check "cliente=900: ja_tem == [A, C]"         "$(jq_ "sorted(d['ja_tem'])")" "['PRODUTO A', 'PRODUTO C']"
check "cliente=900: sugere B"                 "$(jq_ "'PRODUTO B' in [s['produto'] for s in d['sugestoes']]")" "True"
check "cliente=900: nao sugere A (ja tem)"    "$(jq_ "'PRODUTO A' in [s['produto'] for s in d['sugestoes']]")" "False"
check "cliente=900: nao sugere C (ja tem)"    "$(jq_ "'PRODUTO C' in [s['produto'] for s in d['sugestoes']]")" "False"

# ---------- ?cliente=<sem compras> ----------
CODE=$(get 'cliente=9999')
check "cliente sem compras: 200"              "$CODE" "200"
check "cliente sem compras: ja_tem vazio"     "$(jq_ "d['ja_tem']")" "[]"
check "cliente sem compras: sugestoes vazio"  "$(jq_ "d['sugestoes']")" "[]"

# ---------- guardas de acesso ----------
check "sem sessao -> 401" "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/correlacao.php?produto=x")" "401"
check "papel social -> 403 (nao esta em GESTAO_SUB['clientes'])" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b "PAINELSID=tsocial" "http://127.0.0.1:$PORT/api/correlacao.php?produto=x")" "403"

# ---------- injecao SQL: parametro nunca concatenado (bindValue) ----------
INJ="$(python3 -c "import urllib.parse;print(urllib.parse.quote(\"' OR 1=1 --\"))")"
CODE=$(get "produto=$INJ")
check "injecao sql: 200 (sem erro de SQL)"    "$CODE" "200"
check "injecao sql: sugestoes vazias"         "$(jq_ "d['sugestoes']")" "[]"

if [ "$falhas" = 0 ]; then echo "test-correlacao: TODOS OS CHECKS PASSARAM"; else echo "test-correlacao: $falhas CHECK(S) FALHARAM"; exit 1; fi

# PROVA POR MUTAÇÃO (rode à mão, fora do CI — troque em web/api/correlacao.php,
# rode este script, confirme a falha, desfaça):
#
#  1) Em correlacao_sugestoes(), troque "ORDER BY lift DESC, co.juntos DESC" por
#     "ORDER BY co.juntos DESC, lift DESC":
#     o check "produto=A: primeira sugestao e B, nao C" TEM de falhar — viria C
#     (35 compradores em comum, contra 30 de B; é o best-seller vencendo por contagem).
#
#  2) Remova o DISTINCT de "SELECT DISTINCT p.cliente_id AS cid, ..." no $CTE:
#     os checks "produto=A: compradores == 40" e "produto=A: lift de B == 4.6" TÊM de
#     falhar — o cliente 1 comprou "PRODUTO A" três vezes de propósito para isto.
#
#  3) Remova "pop.base >= :minBase AND " do WHERE de correlacao_sugestoes() (mantenha
#     "co.juntos >= :minJuntos"):
#     o check "produto=A: F nao aparece" TEM de falhar — F tem 20 compradores (abaixo do
#     piso de base) e 15 em comum com A (acima do piso de juntos), desenhado assim de
#     propósito. NÃO use o produto D para esta prova: D tem só 5 compradores no total —
#     está abaixo dos DOIS pisos ao mesmo tempo, então tirar só o piso de base não muda
#     nada (o piso de juntos, sozinho, já bloqueia D) e o check ficaria verde por engano.
#
# Os três precisam falhar. Se algum ficar verde, o teste não cobre aquela decisão.
