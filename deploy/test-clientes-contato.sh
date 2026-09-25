#!/usr/bin/env bash
# Teste dos recortes `?recorte=sugestoes` (Plano 223) e `?recorte=leads` (Plano 224).
# Sem framework: monta config + banco sintéticos, sobe `php -S`, forja sessão e confere
# o JSON. Modelo estrutural: deploy/test-clientes-publico.sh.
#
# As duas telas são irmãs e a fronteira entre elas é "JÁ COMPROU":
#   · sugestoes = comprou e sumiu (>= 90 dias)
#   · leads     = NUNCA converteu (só cadastro, ou só pedido cancelado)
#
# O CASO QUE DEFINE O LOTE, e por que ele tem que existir: um cliente com 1 pedido
# CANCELADO e 1 ENTREGUE não é lead — é cliente, e já aparece em Clientes & Vendas
# (decisão do operador, 2026-08-12). Se este caso falhar, a lista de leads enche de
# gente que já compra e deixa de ser acionável. Ele é o fixture 55.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8178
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

# Fixtures — um por linha da tabela de decisão dos dois planos. Dado SINTÉTICO.
#   50  comprou ha 200 dias            -> SUGESTOES (sumido), nao leads
#   51  comprou HOJE                   -> nenhuma das duas (esta ativo)
#   52  nenhum pedido                  -> LEADS/cadastro
#   53  so pedido CANCELADO            -> LEADS/cancelados
#   55  1 cancelado + 1 ENTREGUE       -> NENHUMA  <-- o caso que define o lote
sqlite3 "$W/clientes.sqlite" <<SQL
CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT,
  cnpj TEXT, razao_social TEXT, telefone TEXT, cidade TEXT, estado TEXT, cep TEXT, bairro TEXT,
  endereco TEXT, data_nascimento TEXT, data_criacao TEXT, ativo INTEGER, situacao TEXT,
  origem TEXT, updated_at TEXT);
CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT,
  situacao TEXT, cancelado INTEGER, forma_pagamento TEXT, forma_envio TEXT, valor_subtotal REAL,
  valor_envio REAL, valor_desconto REAL, valor_total REAL, cep TEXT, cidade TEXT, estado TEXT,
  cupom TEXT, utm_campaign TEXT, rastreamento TEXT, origem TEXT, vendedor TEXT, updated_at TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero INTEGER,
  sku TEXT, nome_produto TEXT, quantidade REAL);

-- 56 'Zeta Sumido Site' — Plano 239: fixture do canal=off/letra dos recortes de
-- contato. Sumiu igual o 50, mas o pedido é DA LOJA (sem origem bling/vendedor) —
-- é quem canal=off tem de EXCLUIR, provando que o filtro olha a origem do pedido,
-- não só o vendedor.
INSERT INTO clientes (id,nome,email,tipo,telefone,cidade,estado,data_criacao) VALUES
 (50,'Sumido Duzentos','c50@exemplo.test','PF','11900000050','Sao Paulo','SP','2023-01-01T09:00:00'),
 (51,'Comprou Hoje','c51@exemplo.test','PF','11900000051','Sao Paulo','SP','2023-02-01T09:00:00'),
 (52,'So Cadastro','c52@exemplo.test','PF','11900000052','Curitiba','PR','2024-03-01T09:00:00'),
 (53,'So Cancelado','c53@exemplo.test','PF','11900000053','Recife','PE','2024-04-01T09:00:00'),
 (55,'Cancelou Mas Comprou','c55@exemplo.test','PF','11900000055','Belem','PA','2024-05-01T09:00:00'),
 (56,'Zeta Sumido Site','c56@exemplo.test','PF','11900000056','Sao Paulo','SP','2023-06-01T09:00:00');

-- Plano 239: 501 (cliente 50) e 531 (cliente 53) ganham origem='bling'/vendedor
-- Alan — SEM criar linha nova, então a população de sugestoes/leads (quem
-- aparece sem filtro) fica intacta; só o METADADO usado pelo canal=off muda.
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,origem,vendedor,updated_at) VALUES
 (501, 50, date('now','-200 days')||'T10:00:00', 'Pedido Entregue',  0, 800, 'bling', 'Alan Vinicius Pereira Silva', datetime('now')),
 (511, 51, date('now')||'T10:00:00',             'Pedido Entregue',  0, 100, NULL,    NULL,                          datetime('now')),
 (531, 53, date('now','-40 days')||'T10:00:00',  'Pedido Cancelado', 1, 300, 'bling', 'Alan Vinicius Pereira Silva', datetime('now')),
 (551, 55, date('now','-60 days')||'T10:00:00',  'Pedido Cancelado', 1, 400, NULL,    NULL,                          datetime('now')),
 (552, 55, date('now','-30 days')||'T10:00:00',  'Pedido Entregue',  0, 250, NULL,    NULL,                          datetime('now')),
 (561, 56, date('now','-400 days')||'T10:00:00', 'Pedido Entregue',  0, 500, 'site',  NULL,                          datetime('now'));

INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES
 (501, 'SKU-A', 'Camiseta A', 3),
 (511, 'SKU-A', 'Camiseta A', 1),
 (531, 'SKU-A', 'Camiseta A', 2),
 (551, 'SKU-A', 'Camiseta A', 2),
 (552, 'SKU-A', 'Camiseta A', 1),
 (561, 'SKU-A', 'Camiseta A', 1);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE active=1 LIMIT 1")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_ADMIN" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t223a"
# `social` só tem a aba de tráfego — é o papel que prova o gate das duas listas novas.
sqlite3 "$W/app.sqlite" "INSERT INTO users (email,name,role,active) VALUES ('soc@t.t','Social','social',1)"
UID_SOC="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='soc@t.t'")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_SOC" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t223s"

get() { curl -s -b "PAINELSID=${3:-t223a}" "http://127.0.0.1:$PORT/api/clientes.php?$1" -o "$2"; }
ids_of() { python3 -c "
import json;d=json.load(open('$1'))
print(sorted(r['cliente_id'] for r in d['rows']))"; }

# ---------- SUGESTOES (223) ----------
# 56 (Zeta) entrou na fixture do Plano 239 (canal=off) — também "comprou e sumiu",
# por isso passa a aparecer aqui junto do 50 mesmo sem nenhum parâmetro novo.
J1="$W/sug.json"; get "recorte=sugestoes&faixa=todas" "$J1"
check "sugestoes: quem comprou e sumiu -> [50, 56]" "$(ids_of "$J1")" "[50, 56]"
check "sugestoes NAO traz quem comprou hoje (51)" "$(grep -c '"cliente_id":51' "$J1" || true)" "0"
check "sugestoes NAO traz lead nenhum (52/53)" \
  "$(python3 -c "
import json
d=json.load(open('$J1'))
ids=[r['cliente_id'] for r in d['rows']]
print(1 if (52 not in ids and 53 not in ids) else 0)")" "1"

J2="$W/sug_90_180.json"; get "recorte=sugestoes&faixa=90_180" "$J2"
check "sugestoes faixa=90_180 nao pega o de 200 dias" "$(ids_of "$J2")" "[]"

J3="$W/sug_faixa_invalida.json"
CODE="$(curl -s -o "$J3" -w '%{http_code}' -b "PAINELSID=t223a" "http://127.0.0.1:$PORT/api/clientes.php?recorte=sugestoes&faixa=xxx")"
check "sugestoes faixa invalida -> HTTP 200 (cai em todas, nunca 500)" "$CODE" "200"
check "sugestoes faixa invalida devolve o mesmo de todas" "$(ids_of "$J3")" "[50, 56]"

# ---------- SUGESTOES: letra/canal/vendedor (Plano 239) ----------
# 50 (bling/Alan) e 56 (site, sem vendedor) — ambos "sumidos"; canal=off tem que
# separar pela ORIGEM do pedido, não só filtrar por nome.
J1B="$W/sug_off.json"; get "recorte=sugestoes&faixa=todas&canal=off" "$J1B"
check "sugestoes canal=off -> só quem tem pedido bling [50]" "$(ids_of "$J1B")" "[50]"

J1C="$W/sug_off_vend_errado.json"
get "recorte=sugestoes&faixa=todas&canal=off&vendedor=Larissa+Cardozo" "$J1C"
check "sugestoes canal=off & vendedor errado -> vazio" "$(ids_of "$J1C")" "[]"

J1D="$W/sug_off_vend_certo.json"
get "recorte=sugestoes&faixa=todas&canal=off&vendedor=Alan+Vinicius+Pereira+Silva" "$J1D"
check "sugestoes canal=off & vendedor certo -> [50]" "$(ids_of "$J1D")" "[50]"

J1E="$W/sug_letra_z.json"; get "recorte=sugestoes&faixa=todas&letra=Z" "$J1E"
check "sugestoes letra=Z -> só o Zeta [56]" "$(ids_of "$J1E")" "[56]"

J1F="$W/sug_letra_s.json"; get "recorte=sugestoes&faixa=todas&letra=S" "$J1F"
check "sugestoes letra=S -> só o Sumido [50]" "$(ids_of "$J1F")" "[50]"

# ---------- LEADS (224) ----------
J4="$W/leads_todos.json"; get "recorte=leads&grupo=todos" "$J4"
check "leads todos -> [52, 53]" "$(ids_of "$J4")" "[52, 53]"

J5="$W/leads_cancel.json"; get "recorte=leads&grupo=cancelados" "$J5"
check "leads cancelados -> [53]" "$(ids_of "$J5")" "[53]"

J6="$W/leads_cad.json"; get "recorte=leads&grupo=cadastro" "$J6"
check "leads cadastro -> [52]" "$(ids_of "$J6")" "[52]"

# O CASO QUE DEFINE O LOTE: cancelou MAS comprou -> nao e lead, e nem sugestao (comprou ha 30d)
check "cancelado+entregue (55) NAO aparece em leads" "$(grep -c '"cliente_id":55' "$J4" || true)" "0"
check "cancelado+entregue (55) NAO aparece em sugestoes" "$(grep -c '"cliente_id":55' "$J1" || true)" "0"

J7="$W/leads_grupo_invalido.json"
CODE7="$(curl -s -o "$J7" -w '%{http_code}' -b "PAINELSID=t223a" "http://127.0.0.1:$PORT/api/clientes.php?recorte=leads&grupo=xxx")"
check "leads grupo invalido -> HTTP 200 (cai em todos)" "$CODE7" "200"
check "leads grupo invalido devolve os 2" "$(ids_of "$J7")" "[52, 53]"

# ---------- LEADS: letra/canal/vendedor (Plano 239) ----------
# 531 (o único pedido do 53, "So Cancelado") ganhou origem='bling'/vendedor Alan
# na fixture — SEM criar linha nova, então [52,53]/[53]/[52] acima continuam
# valendo intactos. canal=off tem de achar o 53 mesmo o pedido dele sendo
# CANCELADO (é o vínculo com o vendedor que interessa, não o pagamento).
J4B="$W/leads_off_todos.json"; get "recorte=leads&grupo=todos&canal=off" "$J4B"
check "leads canal=off (todos) -> só quem tem pedido bling [53]" "$(ids_of "$J4B")" "[53]"

J4C="$W/leads_off_cancelados.json"; get "recorte=leads&grupo=cancelados&canal=off" "$J4C"
check "leads canal=off (cancelados) considera pedido bling CANCELADO -> [53]" "$(ids_of "$J4C")" "[53]"

J4D="$W/leads_off_cadastro.json"; get "recorte=leads&grupo=cadastro&canal=off" "$J4D"
check "leads canal=off (cadastro) -> vazio, documentado: cadastro-puro nunca tem pedido" "$(ids_of "$J4D")" "[]"

J4E="$W/leads_off_vend_errado.json"
get "recorte=leads&grupo=cancelados&canal=off&vendedor=Larissa+Cardozo" "$J4E"
check "leads canal=off & vendedor errado -> vazio" "$(ids_of "$J4E")" "[]"

J4F="$W/leads_off_vend_certo.json"
get "recorte=leads&grupo=cancelados&canal=off&vendedor=Alan+Vinicius+Pereira+Silva" "$J4F"
check "leads canal=off & vendedor certo -> [53]" "$(ids_of "$J4F")" "[53]"

J4G="$W/leads_letra_z.json"; get "recorte=leads&grupo=todos&letra=Z" "$J4G"
check "leads letra=Z -> vazio (nenhum lead comeca com Z)" "$(ids_of "$J4G")" "[]"

J4H="$W/leads_letra_s.json"; get "recorte=leads&grupo=todos&letra=S" "$J4H"
check "leads letra=S -> os dois (ambos 'So ...')" "$(ids_of "$J4H")" "[52, 53]"

# ---------- paginacao ----------
J8="$W/leads_p1.json"; get "recorte=leads&grupo=todos&per=1&page=1" "$J8"
J9="$W/leads_p2.json"; get "recorte=leads&grupo=todos&per=1&page=2" "$J9"
check "paginacao: pagina 1 traz 1 linha" \
  "$(python3 -c "import json;print(len(json.load(open('$J8'))['rows']))")" "1"
check "paginacao: pagina 2 traz cliente DIFERENTE da 1" \
  "$(python3 -c "
import json
a=json.load(open('$J8'))['rows'][0]['cliente_id']
b=json.load(open('$J9'))['rows'][0]['cliente_id']
print(1 if a!=b else 0)")" "1"
check "paginacao: total conta os 2, nao so a pagina" \
  "$(python3 -c "import json;print(json.load(open('$J8'))['total'])")" "2"

# ---------- papel e PII ----------
J10="$W/sug_social.json"
C10="$(curl -s -o "$J10" -w '%{http_code}' -b "PAINELSID=t223s" "http://127.0.0.1:$PORT/api/clientes.php?recorte=sugestoes")"
check "papel social -> HTTP 403 em sugestoes" "$C10" "403"
J11="$W/leads_social.json"
C11="$(curl -s -o "$J11" -w '%{http_code}' -b "PAINELSID=t223s" "http://127.0.0.1:$PORT/api/clientes.php?recorte=leads")"
check "papel social -> HTTP 403 em leads" "$C11" "403"

check "sugestoes NAO devolve telefone (PII fica na ficha)" "$(grep -c '"telefone"' "$J1" || true)" "0"
check "leads NAO devolve telefone (PII fica na ficha)" "$(grep -c '"telefone"' "$J4" || true)" "0"

if [ "$falhas" -gt 0 ]; then
  echo "test-clientes-contato: $falhas FALHA(S)"; exit 1
fi
nomes_of() { python3 -c "
import json;d=json.load(open('$1'))
print([r['nome'] for r in d['rows']])"; }

# ============ Plano 228: cabeçalho clicável (sort/dir) nas duas telas ============
# O `sort` entra no ORDER BY, então é o parâmetro mais perigoso deste endpoint —
# os checks de whitelist abaixo valem mais que os de ordem propriamente dita.

# --- a ordem inverte de verdade ---
JS1="$W/leads_nome_asc.json";  get "recorte=leads&grupo=todos&sort=nome&dir=asc"  "$JS1"
JS2="$W/leads_nome_desc.json"; get "recorte=leads&grupo=todos&sort=nome&dir=desc" "$JS2"
check "leads sort=nome asc  -> [So Cadastro, So Cancelado]" "$(nomes_of "$JS1")" "['So Cadastro', 'So Cancelado']"
check "leads sort=nome desc -> a ordem INVERTE"             "$(nomes_of "$JS2")" "['So Cancelado', 'So Cadastro']"
check "inverter a ordem NAO muda quem aparece"              "$(ids_of "$JS2")" "[52, 53]"

# --- whitelist: coluna fora da lista cai no padrão, nunca em 500 ---
JS3="$W/leads_sort_invalido.json"
CODE="$(curl -s -o "$JS3" -w '%{http_code}' -b "PAINELSID=t223a" \
  "http://127.0.0.1:$PORT/api/clientes.php?recorte=leads&grupo=todos&sort=email")"
check "leads sort=email (fora da whitelist) -> HTTP 200"    "$CODE" "200"
check "leads sort=email cai na ordem padrao"                "$(ids_of "$JS3")" "[52, 53]"

# --- a whitelist é POR RECORTE: coluna de sugestões não vale em leads ---
# `total_gasto` não existe no CTE de leads; sem a separação, o SQLite daria erro.
JS4="$W/leads_sort_de_sugestoes.json"
CODE="$(curl -s -o "$JS4" -w '%{http_code}' -b "PAINELSID=t223a" \
  "http://127.0.0.1:$PORT/api/clientes.php?recorte=leads&grupo=todos&sort=total_gasto")"
check "leads sort=total_gasto (coluna de OUTRA tela) -> HTTP 200, nao 500" "$CODE" "200"
check "leads sort=total_gasto devolve a lista normal"       "$(ids_of "$JS4")" "[52, 53]"

# --- injeção SQL pelo sort ---
JS5="$W/leads_sort_injecao.json"
INJ="$(python3 -c "import urllib.parse;print(urllib.parse.quote('nome; DROP TABLE clientes --'))")"
CODE="$(curl -s -o "$JS5" -w '%{http_code}' -b "PAINELSID=t223a" \
  "http://127.0.0.1:$PORT/api/clientes.php?recorte=leads&grupo=todos&sort=$INJ")"
check "leads sort com injecao SQL -> HTTP 200"              "$CODE" "200"
check "leads sort com injecao devolve a lista normal"       "$(ids_of "$JS5")" "[52, 53]"
check "leads: a tabela clientes CONTINUA existindo (6 da fixture)" \
  "$(sqlite3 "$W/clientes.sqlite" "SELECT COUNT(*) FROM clientes")" "6"

# --- sugestões aceita a whitelist dela ---
JS6="$W/sug_sort.json"; get "recorte=sugestoes&faixa=todas&sort=total_gasto&dir=asc" "$JS6"
check "sugestoes sort=total_gasto asc -> HTTP ok e lista intacta" "$(ids_of "$JS6")" "[50, 56]"

# --- NULLS LAST: quem nunca tentou não pode encabeçar "última tentativa" crescente ---
# O cliente 52 (só cadastro) tem ultima_tentativa NULL; o 53 tem data.
JS7="$W/leads_tentativa_asc.json"; get "recorte=leads&grupo=todos&sort=ultima_tentativa&dir=asc" "$JS7"
check "leads ordenado por ultima_tentativa asc: o NULL vai para o FIM" \
  "$(nomes_of "$JS7")" "['So Cancelado', 'So Cadastro']"

if [ "$falhas" = 0 ]; then :; else echo "test-clientes-contato: $falhas CHECK(S) FALHARAM"; exit 1; fi
echo "test-clientes-contato: TODOS OS CHECKS PASSARAM"
