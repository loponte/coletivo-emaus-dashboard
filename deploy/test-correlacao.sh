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
#   Produto B — 35 compradores, 30 deles também compraram A       -> lift(B|A) = 5.9
#     (era 4.6 antes do Plano 205: `tot` no CTE é GLOBAL — conta clientes distintos na
#     base sintética inteira, não só os do cliente 20000. Os ~61 clientes novos da
#     fixture do Plano 205 abaixo empurram tot.n de 216 para 277; refeito à mão:
#     ROUND((30/40)/(35/277), 1) = 5.9. Confirmado por query direta no Step 3.)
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
#   Cliente 20000 — 22 produtos distintos ("PRODUTO T01".."PRODUTO T22"), prova o teto
#     CORRELACAO_MAX_BASES=20 do Plano 205. T01 é o mais antigo, T02 o segundo mais
#     antigo (datas crescem de T01 a T22) — os dois ficam FORA do corte de 20 mais
#     recentes (T03..T22 ficam dentro):
#       - T01 é o ÚNICO correlacionado com SO-DO-ANTIGO-205 (10 compradores em comum,
#         base de 30). Prova o CORTE: se o teto funciona, T01 nunca roda como base e
#         SO-DO-ANTIGO-205 nunca aparece nas sugestões deste cliente.
#       - T02 tem 11 compradores em comum com T03 (que ESTÁ no corte) e base de 31 —
#         é candidato "vivo" a partir de T03. Prova a EXCLUSÃO: só o filtro por $jaTem
#         (lista completa, não só as 20 bases) o impede de voltar como sugestão para o
#         cliente que já o tem.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8189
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

-- ===== Plano 205: cliente 20000 com 22 produtos distintos — prova o teto CORRELACAO_MAX_BASES =====
-- T01 é o mais antigo (fora do corte de 20 mais recentes), T02 o segundo mais antigo
-- (também fora), T03..T22 são as 20 bases mais recentes (dentro do corte).
INSERT INTO clientes (id,nome,email,tipo) VALUES (20000,'Teste Teto 205','teto205@t.t','PF');
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 200100+n, 20000, date('now','-'||(23-n)||' days')||'T09:00:00','Pedido Pago',0,30,datetime('now')
  FROM seq WHERE n BETWEEN 1 AND 22;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 200100+n, 'SKU-T'||printf('%02d',n), 'PRODUTO T'||printf('%02d',n), 1
  FROM seq WHERE n BETWEEN 1 AND 22;

-- T01 (fora do corte): 10 compradores em comum com SO-DO-ANTIGO-205 (juntos=10) + 20
-- compradores exclusivos de SO-DO-ANTIGO-205 (base=30 no total). Ninguém deste grupo
-- compra qualquer T0x além de T01 — SO-DO-ANTIGO-205 só é alcançável a partir de T01.
INSERT INTO clientes (id,nome,email,tipo) SELECT 20000+n,'T01 Comum '||n,'t01c'||n||'@t.t','PF' FROM seq WHERE n BETWEEN 1 AND 10;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 200200+n, 20000+n, date('now')||'T09:00:00','Pedido Pago',0,30,datetime('now') FROM seq WHERE n BETWEEN 1 AND 10;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 200200+n,'SKU-T01','PRODUTO T01',1 FROM seq WHERE n BETWEEN 1 AND 10;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 200210+n, 20000+n, date('now')||'T09:00:00','Pedido Pago',0,30,datetime('now') FROM seq WHERE n BETWEEN 1 AND 10;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 200210+n,'SKU-ANTIGO','SO-DO-ANTIGO-205',1 FROM seq WHERE n BETWEEN 1 AND 10;

INSERT INTO clientes (id,nome,email,tipo) SELECT 20010+n,'Antigo Only '||n,'antigoonly'||n||'@t.t','PF' FROM seq WHERE n BETWEEN 1 AND 20;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 200220+n, 20010+n, date('now')||'T09:00:00','Pedido Pago',0,30,datetime('now') FROM seq WHERE n BETWEEN 1 AND 20;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 200220+n,'SKU-ANTIGO','SO-DO-ANTIGO-205',1 FROM seq WHERE n BETWEEN 1 AND 20;

-- T02 (fora do corte): 10 compradores em comum com T03 (juntos=11 contando o próprio
-- cliente 20000, que também comprou T02) + 20 compradores exclusivos de T02 (base=31).
-- Candidato "vivo" a partir de T03 (que ESTÁ dentro do corte) — só a exclusão pela
-- lista completa (jaTem) o impede de voltar como sugestão para o próprio cliente que já o tem.
INSERT INTO clientes (id,nome,email,tipo) SELECT 20030+n,'T02T03 Comum '||n,'t02t03c'||n||'@t.t','PF' FROM seq WHERE n BETWEEN 1 AND 10;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 200300+n, 20030+n, date('now')||'T09:00:00','Pedido Pago',0,30,datetime('now') FROM seq WHERE n BETWEEN 1 AND 10;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 200300+n,'SKU-T02','PRODUTO T02',1 FROM seq WHERE n BETWEEN 1 AND 10;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 200310+n, 20030+n, date('now')||'T09:00:00','Pedido Pago',0,30,datetime('now') FROM seq WHERE n BETWEEN 1 AND 10;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 200310+n,'SKU-T03','PRODUTO T03',1 FROM seq WHERE n BETWEEN 1 AND 10;

INSERT INTO clientes (id,nome,email,tipo) SELECT 20040+n,'T02 Only '||n,'t02only'||n||'@t.t','PF' FROM seq WHERE n BETWEEN 1 AND 20;
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
  SELECT 200320+n, 20040+n, date('now')||'T09:00:00','Pedido Pago',0,30,datetime('now') FROM seq WHERE n BETWEEN 1 AND 20;
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
  SELECT 200320+n,'SKU-T02','PRODUTO T02',1 FROM seq WHERE n BETWEEN 1 AND 20;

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

# Segundo usuário, papel 'midia'. Plano 257 (operador, 01/09/2026): ele ENTROU em
# GESTAO_SUB['clientes'] — "os clientes e sugestões para os clientes" — e por isso passou a
# abrir o correlacao.php, que é exatamente o bloco "Sugestões para este cliente". O que ele
# não vê é DINHEIRO, e este endpoint nunca devolveu nenhum.
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('midia@t.t','Midia','midia',1)"
MIDIA_UID="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='midia@t.t'")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$MIDIA_UID" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_tmidia"
# Terceiro, 'ficha': continua fora de GESTAO_SUB['clientes'] — é o caso 403 de agora.
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('ficha@t.t','Ficha','ficha',1)"
FICHA_UID="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='ficha@t.t'")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$FICHA_UID" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_tficha"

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
check "produto=A: lift de B == 5.9 (calculado a mao, tot.n=277 com a fixture do Plano 205)" "$(jq_ "d['sugestoes'][0]['lift']")" "5.9"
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

# ---------- ?cliente=20000 (22 produtos — teto CORRELACAO_MAX_BASES do Plano 205) ----------
CODE=$(get 'cliente=20000')
check "cliente=20000 (22 produtos): 200"      "$CODE" "200"
check "cliente=20000: ja_tem tem os 22 produtos (lista completa, sem teto)" "$(jq_ "len(d['ja_tem'])")" "22"
check "cliente=20000: CORTE — SO-DO-ANTIGO-205 nao aparece (base T01 ficou fora do corte de 20)" \
  "$(jq_ "'SO-DO-ANTIGO-205' in [s['produto'] for s in d['sugestoes']]")" "False"
check "cliente=20000: EXCLUSAO — nenhum produto que ele ja tem aparece em sugestoes (inclui os fora do corte)" \
  "$(jq_ "any(p in [s['produto'] for s in d['sugestoes']] for p in d['ja_tem'])")" "False"

# ---------- ?cliente=<sem compras> ----------
CODE=$(get 'cliente=9999')
check "cliente sem compras: 200"              "$CODE" "200"
check "cliente sem compras: ja_tem vazio"     "$(jq_ "d['ja_tem']")" "[]"
check "cliente sem compras: sugestoes vazio"  "$(jq_ "d['sugestoes']")" "[]"

# ---------- guardas de acesso ----------
check "sem sessao -> 401" "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/correlacao.php?produto=x")" "401"
# Plano 257: mídia PASSOU a ver as sugestões do cliente (entrou em GESTAO_SUB['clientes']).
check "papel midia -> 200 (Plano 257: midia ve as sugestoes do cliente)" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b "PAINELSID=tmidia" "http://127.0.0.1:$PORT/api/correlacao.php?produto=x")" "200"
check "papel ficha -> 403 (continua fora de GESTAO_SUB['clientes'])" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b "PAINELSID=tficha" "http://127.0.0.1:$PORT/api/correlacao.php?produto=x")" "403"

# ---------- injecao SQL: parametro nunca concatenado (bindValue) ----------
INJ="$(python3 -c "import urllib.parse;print(urllib.parse.quote(\"' OR 1=1 --\"))")"
CODE=$(get "produto=$INJ")
check "injecao sql: 200 (sem erro de SQL)"    "$CODE" "200"
check "injecao sql: sugestoes vazias"         "$(jq_ "d['sugestoes']")" "[]"

# ================= Plano 228: só sugere produto ATIVO =================
# A ordem destes 3 estados é o teste: o MESMO alvo, mudando só o catálogo.
# Até aqui a tabela `produtos` NÃO existe nesta fixture — e todos os checks acima
# passaram com PRODUTO B sendo sugerido. Isso já é o 1º estado (degradação segura).
PROD_A="$(python3 -c "import urllib.parse;print(urllib.parse.quote('PRODUTO A'))")"

# --- estado 1: catálogo VAZIO -> filtro DESLIGADO, B continua aparecendo ---
# Sem isto, um painel cujo webhook de produto ainda não semeou ficaria sem sugestão
# nenhuma e pareceria defeito da correlação, não catálogo faltando.
sqlite3 "$W/clientes.sqlite" "CREATE TABLE IF NOT EXISTS produtos(
  id INTEGER PRIMARY KEY, pai_id INTEGER, nome TEXT, sku TEXT, ativo INTEGER,
  removido INTEGER NOT NULL DEFAULT 0, disponivel INTEGER, preco_cheio REAL,
  preco_promocional REAL, preco_venda REAL, estoque_quantidade INTEGER,
  canonical_path TEXT, data_modificacao TEXT, origem TEXT NOT NULL DEFAULT 'webhook', updated_at TEXT);
  CREATE INDEX IF NOT EXISTS idx_produtos_nome ON produtos(nome);"
CODE=$(get "produto=$PROD_A")
check "catalogo vazio: 200"                           "$CODE" "200"
check "catalogo vazio: B ainda aparece (filtro desligado, degradacao segura)" \
  "$(jq_ "'PRODUTO B' in [s['produto'] for s in d['sugestoes']]")" "True"

# --- estado 2: B existe e está INATIVO -> B some, e some SÓ ele ---
sqlite3 "$W/clientes.sqlite" "INSERT INTO produtos (id,nome,sku,ativo,removido) VALUES (9001,'PRODUTO B','SKU-B',0,0);"
CODE=$(get "produto=$PROD_A")
check "B inativo: 200"                                "$CODE" "200"
check "B inativo: B SAI das sugestoes"                "$(jq_ "'PRODUTO B' in [s['produto'] for s in d['sugestoes']]")" "False"
check "B inativo: C tambem sai (orfao — nome fora do catalogo nao e vendavel)" \
  "$(jq_ "'PRODUTO C' in [s['produto'] for s in d['sugestoes']]")" "False"

# --- estado 3: B volta a ATIVO -> B reaparece ---
# O par 2/3 é o que prova que o corte é do ATIVO e não de "existir na tabela": muda
# só a coluna `ativo`, nada mais, e a sugestão vai e volta.
sqlite3 "$W/clientes.sqlite" "UPDATE produtos SET ativo=1 WHERE nome='PRODUTO B';"
CODE=$(get "produto=$PROD_A")
check "B ativo de novo: B VOLTA para as sugestoes"    "$(jq_ "'PRODUTO B' in [s['produto'] for s in d['sugestoes']]")" "True"
check "B ativo de novo: continua sendo a 1a sugestao (ordem por lift intacta)" \
  "$(jq_ "d['sugestoes'][0]['produto']")" "PRODUTO B"

# --- estado 4: removido=1 vale tanto quanto ativo=0 ---
sqlite3 "$W/clientes.sqlite" "UPDATE produtos SET ativo=1, removido=1 WHERE nome='PRODUTO B';"
CODE=$(get "produto=$PROD_A")
check "B removido=1 (mesmo com ativo=1): B SAI"       "$(jq_ "'PRODUTO B' in [s['produto'] for s in d['sugestoes']]")" "False"

# --- estado 5: o modo ?cliente= respeita o mesmo corte, e `ja_tem` NAO ---
sqlite3 "$W/clientes.sqlite" "UPDATE produtos SET removido=0 WHERE nome='PRODUTO B';
  INSERT INTO produtos (id,nome,sku,ativo,removido) VALUES (9002,'PRODUTO A','SKU-A',0,0);"
CODE=$(get 'cliente=900')
check "cliente=900: 200 (com catalogo)"               "$CODE" "200"
check "cliente=900: sugere B (ativo)"                 "$(jq_ "'PRODUTO B' in [s['produto'] for s in d['sugestoes']]")" "True"
check "cliente=900: ja_tem CONTINUA com A mesmo A estando INATIVO (historico e fato)" \
  "$(jq_ "'PRODUTO A' in d['ja_tem']")" "True"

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
#     os checks "produto=A: compradores == 40" e "produto=A: lift de B == 5.9" TÊM de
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
#  4) [Plano 205, FEITA nesta sessão] Em api/correlacao.php, troque `$jaTem` por `$bases`
#     no `in_array($s['produto'], $jaTem, true)` do laço do modo ?cliente=:
#     o check "cliente=20000: EXCLUSAO — nenhum produto que ele ja tem aparece em
#     sugestoes" TEM de falhar. PRODUTO T02 (fora do corte de 20 bases, mas ainda em
#     $jaTem) volta como sugestão via PRODUTO T03 (que está dentro do corte e tem 11
#     compradores em comum com T02) — exatamente o defeito que a mutação foi desenhada
#     para expor: unificar as duas listas faz o cliente receber de volta algo que ele
#     já tem. Resultado observado: "FALHA  cliente=20000: EXCLUSAO ...: got='True'
#     esperado='False'", 1 CHECK FALHOU. Restaurado o código, rodado de novo: TODOS OS
#     CHECKS PASSARAM, 0 falhas.
#
#  5) [Plano 228] Em api/correlacao.php, apague o `$soAtivos` do WHERE de
#     correlacao_sugestoes() (ou force `$soAtivos = ""`):
#     os checks "B inativo: B SAI das sugestoes" e "B removido=1 ...: B SAI" TÊM de
#     falhar, e "B ativo de novo: B VOLTA" continua verde — é o par que separa
#     "sumiu porque o filtro agiu" de "sumiu por outro motivo qualquer".
#
#  6) [Plano 228, ACHOU UM DEFEITO DE VERDADE nesta sessão] Em correlacao_tem_catalogo(),
#     troque `SELECT COUNT(*) FROM produtos` de volta por
#     `SELECT COUNT(*) FROM produtos WHERE ativo = 1 AND removido = 0`:
#     os 3 checks do estado 2 e do estado 4 TÊM de falhar. Foi assim que a versão
#     original desta função caiu: contando só os ATIVOS, um catálogo em que B é o
#     único produto e está INATIVO tem "0 ativos", a guarda concluía "não há catálogo"
#     e DESLIGAVA o filtro — religando exatamente o defeito que o plano conserta.
#     Resultado observado antes do conserto: "FALHA  B inativo: B SAI das sugestoes:
#     got='True' esperado='False'" e mais 2, 3 CHECKS FALHARAM. Corrigido para contar
#     a tabela inteira: TODOS OS CHECKS PASSARAM.
#
# Os seis precisam falhar. Se algum ficar verde, o teste não cobre aquela decisão.
