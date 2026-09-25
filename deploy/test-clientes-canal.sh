#!/usr/bin/env bash
# Plano 253 — Clientes & Vendas com canal EXCLUSIVO (site ↔ loja física) e o tipo
# Varejo/Atacado calculado pelo CLIENTE, não pelo vendedor filtrado.
#
# O que este teste prova (o defeito que o operador viu em 31/08/2026):
#   · "Consumidor Final" tem pedido de 17 peças com o Alan e de 4 com a Larissa. Com
#     Atacado + Vendas OFF + Larissa ele SUMIA, porque a CTE `pecas` só via os pedidos da
#     Larissa (max 4 < 10). Agora o tipo é do cliente no canal: aparece nos dois vendedores,
#     cada um com os SEUS números (pedidos/total gasto).
#   · canal=site só traz quem comprou no site, com os números do site; canal=off idem para
#     a loja física — um cliente que comprou nos dois aparece nos dois, com números distintos.
#   · `pedidos_de` e `locais` honram o canal.
#   · Plano 253b: Sugestões/Leads têm o MESMO site↔off (em Leads, site = nenhum pedido
#     bling — o lead de cadastro-puro mora no site).
#   · Correção Todos+OFF (22/09/2026): canal=todos UNE os dois canais por cliente (não
#     duplica linha nem pedido) — a API já suportava isto antes do bug existir; o defeito
#     real era o FRONTEND nunca mandar 'todos' (só site/off). Quem prova o conserto de
#     verdade é deploy/test-clientes-canal-todos.mjs, que simula o clique real em
#     app-gestao.js — um teste só de API, como os daqui, não pegaria esse bug.
# Sem framework: config, banco e sessão sintéticos (mesmo esqueleto de test-clientes-compradores.sh).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8262
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() { # nome, obtido, esperado
  if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: obtido='$2' esperado='$3'"; falhas=$((falhas+1)); fi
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

# Fixtures (nomes e contatos sintéticos):
#   201 "Consumidor Final"  2 pedidos OFF: B1 Alan 17 peças R$ 1000 · B2 Larissa 4 peças R$ 200
#   202 "Só Site"           1 pedido site, 12 peças, R$ 300
#   203 "Os Dois"           1 pedido site (1 peça, R$ 50) + 1 pedido OFF Larissa (2 peças, R$ 80)
#   204 "Cancelado OFF"     1 pedido OFF cancelado (não aparece em nada)
ALAN='Alan Vinicius Pereira Silva'; LARI='Larissa Cardozo'
sqlite3 "$W/clientes.sqlite" <<SQL
CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT,
  cnpj TEXT, razao_social TEXT, telefone TEXT, cidade TEXT, estado TEXT, cep TEXT, bairro TEXT,
  endereco TEXT, data_nascimento TEXT, data_criacao TEXT, ativo INTEGER, situacao TEXT,
  origem TEXT, updated_at TEXT);
CREATE TABLE pedidos(numero TEXT PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT,
  situacao TEXT, cancelado INTEGER, forma_pagamento TEXT, forma_envio TEXT, valor_subtotal REAL,
  valor_envio REAL, valor_desconto REAL, valor_total REAL, cep TEXT, cidade TEXT, estado TEXT,
  cupom TEXT, utm_campaign TEXT, rastreamento TEXT, origem TEXT, vendedor TEXT, updated_at TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero TEXT,
  sku TEXT, nome_produto TEXT, quantidade REAL);

INSERT INTO clientes (id,nome,email,tipo,cidade,estado,data_criacao,origem) VALUES
 (201,'Consumidor Final','c201@exemplo.test','PF','Cidade Teste','TT','2026-01-01T09:00:00','bling'),
 (202,'Só Site','c202@exemplo.test','PF','Cidade Teste','TT','2026-01-02T09:00:00','seed'),
 (203,'Os Dois','c203@exemplo.test','PF','Cidade Teste','TT','2026-01-03T09:00:00','seed'),
 (204,'Cancelado OFF','c204@exemplo.test','PF','Cidade Teste','TT','2026-01-04T09:00:00','bling'),
 (205,'Sumido Site','c205@exemplo.test','PF','Cidade Teste','TT','2026-01-05T09:00:00','seed'),
 (206,'Sumido Loja','c206@exemplo.test','PF','Cidade Teste','TT','2026-01-06T09:00:00','bling'),
 (207,'Cadastro Puro','c207@exemplo.test','PF','Cidade Teste','TT','2026-01-07T09:00:00','seed'),
 (208,'Cancelado Site','c208@exemplo.test','PF','Cidade Teste','TT','2026-01-08T09:00:00','seed');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,origem,vendedor,cidade,estado,updated_at) VALUES
 ('B1',201,date('now','-10 days')||'T10:00:00','Atendido',0,1000,'bling','$ALAN','Cidade Teste','TT',datetime('now')),
 ('B2',201,date('now','-9 days')||'T10:00:00','Atendido',0,200,'bling','$LARI','Cidade Teste','TT',datetime('now')),
 ('S202',202,date('now','-8 days')||'T10:00:00','Pedido Entregue',0,300,'api',NULL,'Cidade Teste','TT',datetime('now')),
 ('S203',203,date('now','-7 days')||'T10:00:00','Pedido Entregue',0,50,'api',NULL,'Cidade Teste','TT',datetime('now')),
 ('B3',203,date('now','-6 days')||'T10:00:00','Atendido',0,80,'bling','$LARI','Cidade Teste','TT',datetime('now')),
 ('B4',204,date('now','-5 days')||'T10:00:00','Cancelado',1,999,'bling','$ALAN','Cidade Teste','TT',datetime('now')),
 ('S205',205,date('now','-200 days')||'T10:00:00','Pedido Entregue',0,120,'api',NULL,'Cidade Teste','TT',datetime('now')),
 ('B206',206,date('now','-200 days')||'T10:00:00','Atendido',0,90,'bling',NULL,'Cidade Teste','TT',datetime('now')),
 ('S208',208,date('now','-150 days')||'T10:00:00','Pedido Cancelado',1,60,'api',NULL,'Cidade Teste','TT',datetime('now'));

INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES
 ('B1','SKU-A','Produto Sintético',17),
 ('B2','SKU-B','Produto Sintético',4),
 ('S202','SKU-C','Produto Sintético',12),
 ('S203','SKU-D','Produto Sintético',1),
 ('B3','SKU-E','Produto Sintético',2),
 ('B4','SKU-F','Produto Sintético',30),
 ('S205','SKU-G','Produto Sintético',1),
 ('B206','SKU-H','Produto Sintético',1),
 ('S208','SKU-I','Produto Sintético',1);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE active=1 LIMIT 1")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_ADMIN" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t253"

get() { curl -s -b 'PAINELSID=t253' "http://127.0.0.1:$PORT/api/clientes.php?$1" -o "$2"; }
ids_of() { python3 -c "import json; d=json.load(open('$1')); print(sorted(r['cliente_id'] for r in d['rows']))"; }
row_of() { # json, id, campo -> valor (int/float normalizado)
  python3 -c "import json; d=json.load(open('$1')); r=[x for x in d['rows'] if x['cliente_id']==$2][0]; v=r['$3']; print(int(v) if isinstance(v,(int,bool)) or (isinstance(v,float) and v.is_integer()) else v)"
}
tot_of() { python3 -c "import json; print(float(json.load(open('$1'))['totais']['$2']))"; }
LARI_Q='Larissa%20Cardozo'; ALAN_Q='Alan%20Vinicius%20Pereira%20Silva'

# --- canal exclusivo -------------------------------------------------------------------
J="$W/site.json"; get 'recorte=lista&canal=site&per=200' "$J"
check 'canal=site -> [202, 203, 205]' "$(ids_of "$J")" '[202, 203, 205]'
check 'canal=site: 203 conta só o pedido do site (1 pedido, R$ 50)' "$(row_of "$J" 203 total_pedidos)|$(row_of "$J" 203 total_gasto)" '1|50'
check 'canal=site: 202 é atacado (12 peças num pedido)' "$(row_of "$J" 202 atacado)" '1'
check 'canal=site: totais.receita = 470' "$(tot_of "$J" receita)" '470.0'

J="$W/off.json"; get 'recorte=lista&canal=off&per=200' "$J"
check 'canal=off -> [201, 203, 206]' "$(ids_of "$J")" '[201, 203, 206]'
check 'canal=off: 201 tem 2 pedidos, R$ 1200, atacado' "$(row_of "$J" 201 total_pedidos)|$(row_of "$J" 201 total_gasto)|$(row_of "$J" 201 atacado)" '2|1200|1'
check 'canal=off: 203 conta só o pedido da loja (1 pedido, R$ 80)' "$(row_of "$J" 203 total_pedidos)|$(row_of "$J" 203 total_gasto)" '1|80'
check 'canal=off: 204 (cancelado) fica fora' "$(grep -c '"cliente_id":204' "$J" || true)" '0'

# --- Correção Todos+OFF (22/09/2026): canal=todos une os dois canais por cliente ------
# A API já suportava 'todos' antes deste plano (confere-se aqui pra não regredir) — o
# defeito real era o FRONTEND nunca mandar 'todos' (ver deploy/test-clientes-canal-todos.mjs,
# que testa o clique de verdade em app-gestao.js e é o que de fato prova o conserto).
J="$W/todos.json"; get 'recorte=lista&canal=todos&per=200' "$J"
check 'canal=todos -> [201, 202, 203, 205, 206] (união de site+off, 204 cancelado fora)' "$(ids_of "$J")" '[201, 202, 203, 205, 206]'
check 'canal=todos: 203 (Os Dois) une os 2 pedidos NUM SÓ cliente (2 pedidos, R$ 130 = 50+80)' "$(row_of "$J" 203 total_pedidos)|$(row_of "$J" 203 total_gasto)" '2|130'
check 'canal=todos: 201 (só OFF) mantém os números do OFF (2 pedidos, R$ 1200)' "$(row_of "$J" 201 total_pedidos)|$(row_of "$J" 201 total_gasto)" '2|1200'
check 'canal=todos: 202 (só site) mantém os números do site (1 pedido, R$ 300)' "$(row_of "$J" 202 total_pedidos)|$(row_of "$J" 202 total_gasto)" '1|300'
check 'canal=todos: totais.receita = 1840 (soma de todo mundo, os dois canais)' "$(tot_of "$J" receita)" '1840.0'

# --- o defeito do operador: Atacado + OFF + vendedor ------------------------------------
J="$W/off_atacado_lari.json"; get "recorte=lista&canal=off&publico=atacado&vendedor=$LARI_Q&per=200" "$J"
check 'OFF + Atacado + Larissa -> [201] (o tipo é do cliente, não do vendedor)' "$(ids_of "$J")" '[201]'
check 'OFF + Atacado + Larissa: números DA Larissa (1 pedido, R$ 200), etiqueta atacado' "$(row_of "$J" 201 total_pedidos)|$(row_of "$J" 201 total_gasto)|$(row_of "$J" 201 atacado)" '1|200|1'
J="$W/off_atacado_alan.json"; get "recorte=lista&canal=off&publico=atacado&vendedor=$ALAN_Q&per=200" "$J"
check 'OFF + Atacado + Alan -> [201]' "$(ids_of "$J")" '[201]'
check 'OFF + Atacado + Alan: números DO Alan (1 pedido, R$ 1000)' "$(row_of "$J" 201 total_pedidos)|$(row_of "$J" 201 total_gasto)" '1|1000'
J="$W/off_varejo_lari.json"; get "recorte=lista&canal=off&publico=varejo&vendedor=$LARI_Q&per=200" "$J"
check 'OFF + Varejo + Larissa -> [203] (201 é atacado na loja, não entra no varejo)' "$(ids_of "$J")" '[203]'
J="$W/off_lari.json"; get "recorte=lista&canal=off&vendedor=$LARI_Q&per=200" "$J"
check 'OFF + Larissa -> [201, 203]' "$(ids_of "$J")" '[201, 203]'
check 'OFF + Larissa: totais.receita = 280 (200 + 80)' "$(tot_of "$J" receita)" '280.0'

# --- drilldown por canal ----------------------------------------------------------------
n_ped() { python3 -c "import json; d=json.load(open('$1')); print(len(d['pedidos']), sorted(p['origem'] for p in d['pedidos']))"; }
J="$W/ped_site.json"; get 'pedidos_de=203&canal=site' "$J"
check 'pedidos_de=203&canal=site -> só o pedido do site' "$(n_ped "$J")" "1 ['api']"
J="$W/ped_off.json"; get 'pedidos_de=203&canal=off' "$J"
check 'pedidos_de=203&canal=off -> só o pedido da loja' "$(n_ped "$J")" "1 ['bling']"
J="$W/ped_todos.json"; get 'pedidos_de=203' "$J"
check 'pedidos_de=203 sem canal -> histórico completo (Sugestões/Leads)' "$(n_ped "$J")" "2 ['api', 'bling']"
J="$W/ped_todos_canal.json"; get 'pedidos_de=203&canal=todos' "$J"
check 'pedidos_de=203&canal=todos -> os 2 pedidos (site + loja), igual ao histórico completo (Correção Todos+OFF)' "$(n_ped "$J")" "2 ['api', 'bling']"

# --- mapa por canal ---------------------------------------------------------------------
cli_tt() { python3 -c "import json; d=json.load(open('$1')); print([l['clientes'] for l in d['linhas'] if l['chave']=='TT'])"; }
J="$W/loc_off.json"; get 'locais=1&canal=off' "$J";   check 'locais canal=off: TT = 3 clientes (201, 203, 206)' "$(cli_tt "$J")" '[3]'
J="$W/loc_site.json"; get 'locais=1&canal=site' "$J"; check 'locais canal=site: TT = 3 clientes (202, 203, 205)' "$(cli_tt "$J")" '[3]'
J="$W/loc.json"; get 'locais=1' "$J";                  check 'locais sem canal: TT = 5 clientes' "$(cli_tt "$J")" '[5]'

# --- Plano 253b: Sugestões/Leads com o mesmo site↔off ----------------------------------
J="$W/sug_site.json"; get 'recorte=sugestoes&faixa=todas&canal=site&per=200' "$J"
check 'sugestões canal=site -> [205] (comprou no site e sumiu)' "$(ids_of "$J")" '[205]'
J="$W/sug_off.json"; get 'recorte=sugestoes&faixa=todas&canal=off&per=200' "$J"
check 'sugestões canal=off -> [206]' "$(ids_of "$J")" '[206]'
J="$W/sug_todos.json"; get 'recorte=sugestoes&faixa=todas&per=200' "$J"
check 'sugestões sem canal -> [205, 206] (compatibilidade)' "$(ids_of "$J")" '[205, 206]'
J="$W/leads_site.json"; get 'recorte=leads&grupo=todos&canal=site&per=200' "$J"
check 'leads canal=site -> [207, 208] (cadastro-puro mora no site)' "$(ids_of "$J")" '[207, 208]'
J="$W/leads_off.json"; get 'recorte=leads&grupo=todos&canal=off&per=200' "$J"
check 'leads canal=off -> [204] (só pedido bling cancelado)' "$(ids_of "$J")" '[204]'
J="$W/leads_todos.json"; get 'recorte=leads&grupo=todos&per=200' "$J"
check 'leads sem canal -> [204, 207, 208]' "$(ids_of "$J")" '[204, 207, 208]'

# Plano 282: numero de pedido e TEXTO; B maiusculo/minusculo e digitos sem B.
sqlite3 "$W/clientes.sqlite" <<'SQL'
INSERT INTO clientes (id,nome,email,tipo,origem) VALUES
 (209,'Cliente Bling Busca',NULL,'PF','bling'),(210,'Cliente Site Busca',NULL,'PF','seed');
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,origem) VALUES
 ('B65071',209,date('now')||'T10:00:00','Pago',0,100,'bling'),
 ('B57152',209,date('now')||'T10:00:00','Pago',0,100,'bling'),
 ('57152',210,date('now')||'T10:00:00','Pedido Pago',0,100,'api');
SQL
J="$W/busca-b.json"; get 'recorte=lista&canal=todos&busca=B65071' "$J"
check 'busca B65071 acha pedido Bling' "$(ids_of "$J")" '[209]'
J="$W/busca-b-min.json"; get 'recorte=lista&canal=todos&busca=b65071' "$J"
check 'busca b65071 e canonica' "$(ids_of "$J")" '[209]'
J="$W/busca-num.json"; get 'recorte=lista&canal=todos&busca=57152' "$J"
check 'busca 57152 acha numero LI e B do Bling' "$(ids_of "$J")" '[209, 210]'

if [ "$falhas" -gt 0 ]; then
  echo "test-clientes-canal: $falhas FALHA(S)"; exit 1
fi
echo 'test-clientes-canal: TODOS OS CHECKS PASSARAM'
