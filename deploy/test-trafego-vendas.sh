#!/usr/bin/env bash
# Teste HTTP do Tráfego × Vendas recalculado no host (Plano 269).
# Monta snapshot GA4 + clientes.sqlite sintéticos, forja sessões e confere o contrato.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8201
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() {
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

# As janelas 7d e 30d têm o mesmo conteúdo de propósito: o custom de um dia escolhe 7d.
cat > "$W/data/ga4.json" <<'JSON'
{
  "status": "ok",
  "windows": {
    "7d": {
      "cross": [
        {"produto_id":"1","nome":"Produto AAA","sku":"AAA","ativo":true,"page":"/a","views":300,"sessoes":200,"usuarios":150,"sold":99,"receita":999,"conv_rate":33,"estoque":8,"cats":["masculino"],"cats_fonte":"categoria","cat_ids":["1"]},
        {"produto_id":"2","nome":"Produto BBB","sku":"BBB","ativo":true,"page":"/b","views":100,"sessoes":0,"usuarios":70,"sold":99,"receita":999,"conv_rate":99,"estoque":4,"cats":["masculino"],"cats_fonte":"categoria","cat_ids":["2","1"]},
        {"produto_id":"3","nome":"Produto CCC","sku":"CCC","ativo":true,"page":"/c","views":50,"sessoes":40,"usuarios":30,"sold":99,"receita":999,"conv_rate":99,"estoque":0,"cats":["masculino"],"cats_fonte":"categoria","cat_ids":["1"]}
      ],
      "categorias_arvore": [{"id":"1","nome":"Masculino","pai":null},{"id":"2","nome":"Básicas","pai":"1"}],
      "channels": [{"channel":"Organic Search","sessions":220,"views":330}]
    },
    "30d": {
      "cross": [
        {"produto_id":"1","nome":"Produto AAA","sku":"AAA","ativo":true,"page":"/a","views":300,"sessoes":200,"usuarios":150,"sold":99,"receita":999,"conv_rate":33,"estoque":8,"cats":["masculino"],"cats_fonte":"categoria","cat_ids":["1"]},
        {"produto_id":"2","nome":"Produto BBB","sku":"BBB","ativo":true,"page":"/b","views":100,"sessoes":0,"usuarios":70,"sold":99,"receita":999,"conv_rate":99,"estoque":4,"cats":["masculino"],"cats_fonte":"categoria","cat_ids":["2","1"]},
        {"produto_id":"3","nome":"Produto CCC","sku":"CCC","ativo":true,"page":"/c","views":50,"sessoes":40,"usuarios":30,"sold":99,"receita":999,"conv_rate":99,"estoque":0,"cats":["masculino"],"cats_fonte":"categoria","cat_ids":["1"]}
      ],
      "categorias_arvore": [{"id":"1","nome":"Masculino","pai":null},{"id":"2","nome":"Básicas","pai":"1"}],
      "channels": [{"channel":"Organic Search","sessions":220,"views":330}]
    }
  }
}
JSON

sqlite3 "$W/clientes.sqlite" <<'SQL'
CREATE TABLE clientes(id INTEGER PRIMARY KEY, nome TEXT);
CREATE TABLE pedidos(numero TEXT PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT,
  situacao TEXT, cancelado INTEGER, origem TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero TEXT,
  sku TEXT, nome_produto TEXT, quantidade REAL, preco_venda REAL,
  preco_subtotal REAL, produto_id INTEGER);
INSERT INTO clientes(id,nome) VALUES
 (1,'Cliente Um'),(2,'Cliente Dois'),(3,'Cliente Pendente'),(4,'Cliente Balcao'),
 (5,'ANTONIO MORAIS MACHADO DIAS'),(6,'Cliente Antigo');
INSERT INTO pedidos VALUES
 ('L1',1,date('now','-3 hours')||'T10:00:00','Pedido Pago',0,'loja'),
 ('L2',2,date('now','-3 hours')||'T11:00:00','Pedido Entregue',0,'loja'),
 ('L3',3,date('now','-3 hours')||'T12:00:00','Aguardando pagamento',0,'loja'),
 ('L4',2,date('now','-3 hours')||'T13:00:00','Pedido Cancelado',1,'loja'),
 ('B1',4,date('now','-3 hours')||'T14:00:00','Atendido',0,'bling'),
 ('B2',1,date('now','-3 hours')||'T15:00:00','Atendido',0,'bling'),
 ('B3',5,date('now','-3 hours')||'T16:00:00','Atendido',0,'bling'),
 ('L5',6,date('now','-3 hours','-40 day')||'T10:00:00','Pedido Pago',0,'loja');
INSERT INTO pedido_itens(pedido_numero,sku,nome_produto,quantidade,preco_venda,preco_subtotal,produto_id) VALUES
 ('L1','AAA-m','AAA M',2,50,100,1),('L2','AAA-g','AAA G',1,60,60,1),
 ('L3','AAA-m','AAA M',5,50,250,1),('L4','BBB-p','BBB P',4,40,160,2),
 ('B1','AAA-G','AAA G',3,55,165,1),('B2','CCC-M','CCC M',1,70,70,3),
 ('B3','CCC-M','CCC M',9,70,630,3),('L5','AAA-m','AAA M',7,45,315,1);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!; sleep 2
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin' LIMIT 1")"
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('vend@t.t','Vendedor','vendedor',1)"
UID_VEND="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='vend@t.t'")"
NOW="$(date +%s)"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_ADMIN" "$NOW" "$NOW" > "$W/sessions/sess_t269"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_VEND" "$NOW" "$NOW" > "$W/sessions/sess_t269vend"

J="$W/out.json"
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$J" "$1"; }
get() { curl -s -o "$J" -w '%{http_code}' -b 'PAINELSID=t269' "http://127.0.0.1:$PORT/api/trafego.php?$1"; }

check "30d responde 200" "$(get 'janela=30d')" "200"
check "AAA: site pago = 3" "$(g "next(r['sold'] for r in d['cross'] if r['sku']=='AAA')")" "3"
check "AAA: balcao = 3" "$(g "next(r['balcao'] for r in d['cross'] if r['sku']=='AAA')")" "3"
check "AAA: vendas totais = 6" "$(g "next(r['vendas'] for r in d['cross'] if r['sku']=='AAA')")" "6"
check "AAA: clientes = 3" "$(g "next(r['clientes'] for r in d['cross'] if r['sku']=='AAA')")" "3"
check "AAA: sessoes viram 200 visitas" "$(g "next(r['visitas'] for r in d['cross'] if r['sku']=='AAA')")" "200"
check "AAA: conversao site/visitas = 1.5" "$(g "next(r['conv_rate'] for r in d['cross'] if r['sku']=='AAA')")" "1.5"
check "BBB: vendas zeradas" "$(g "[(r['sold'],r['balcao'],r['clientes']) for r in d['cross'] if r['sku']=='BBB'][0]")" "(0, 0, 0)"
check "BBB: sem sessoes cai em 100 views" "$(g "next(r['visitas'] for r in d['cross'] if r['sku']=='BBB')")" "100"
check "CCC: so balcao, sem dono" "$(g "[(r['sold'],r['balcao'],r['clientes'],r['visitas']) for r in d['cross'] if r['sku']=='CCC'][0]")" "(0, 1, 1, 40)"
check "todas as bases vendidas casaram" "$(g "d['match']['vendas_casadas_pct']")" "100"
check "fonte de vendas cita Bling" "$(g "'Bling' in d['match']['fonte']['vendas']")" "True"
check "arvore raiz soma sold de suas linhas" \
  "$(g "d['categorias_arvore'][0]['sold'] == sum(r['sold'] for r in d['cross'] if d['categorias_arvore'][0]['id'] in r['cat_ids'])")" "True"

# A MESMA expressão que semeou o L5 acima: o runner do Actions está em UTC e, entre 21h e 0h
# de Brasília, `date -v-40d` do shell e `date('now','-3 hours','-40 day')` do SQLite caem em
# dias diferentes — foi o CI vermelho de 09/09/2026 02:00Z.
FORA="$(sqlite3 :memory: "SELECT date('now','-3 hours','-40 day')")"
check "custom do pedido antigo responde 200" "$(get "janela=custom&de=$FORA&ate=$FORA")" "200"
check "custom: AAA.site = 7" "$(g "next(r['sold'] for r in d['cross'] if r['sku']=='AAA')")" "7"
check "custom informa visitas_janela" "$(g "bool(d['visitas_janela'])")" "True"
check "custom de>ate -> 400" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=t269' "http://127.0.0.1:$PORT/api/trafego.php?janela=custom&de=2026-09-02&ate=2026-09-01")" "400"
check "vendedor -> 403" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=t269vend' "http://127.0.0.1:$PORT/api/trafego.php?janela=30d")" "403"
check "sem sessao -> 401" \
  "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/trafego.php?janela=30d")" "401"
check "front tem coluna Clientes ancorada no accessor" \
  "$(grep -c "sortableTh('Clientes', 'clientes'" "$WEB/app-gestao.js")" "1"

if [ "$falhas" = 0 ]; then echo "test-trafego-vendas: TODOS OS CHECKS PASSARAM"; else echo "test-trafego-vendas: $falhas CHECK(S) FALHARAM"; exit 1; fi
