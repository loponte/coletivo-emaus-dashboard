#!/usr/bin/env bash
# Teste HTTP da separação Gestão/Vendas (Plano 252), preservando Cadastro como
# entrada padrão do vendedor conforme o Plano 250. Config, bancos e sessões sintéticos.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${VENDAS_GESTAO_PORT:-8252}"
if (echo >/dev/tcp/127.0.0.1/"$PORT") 2>/dev/null; then
  echo "porta $PORT ocupada — use VENDAS_GESTAO_PORT"; exit 1
fi
trap 'kill "${SRV_PID:-0}" 2>/dev/null || true; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() {
  if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi
}
code() { curl -s -o "$W/out" -w '%{http_code}' -b "$2" "http://127.0.0.1:$PORT/$1"; }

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
  'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP

# Plano 252: banco vazio basta; estes checks provam portões, não números comerciais.
sqlite3 "$W/clientes.sqlite" <<'SQL'
CREATE TABLE clientes(id INTEGER PRIMARY KEY,email TEXT,nome TEXT,tipo TEXT,cpf TEXT,cnpj TEXT,
 razao_social TEXT,telefone TEXT,cidade TEXT,estado TEXT,cep TEXT,bairro TEXT,endereco TEXT,
 data_nascimento TEXT,data_criacao TEXT,ativo INTEGER,situacao TEXT,origem TEXT,updated_at TEXT);
CREATE TABLE pedidos(numero TEXT PRIMARY KEY,cliente_id INTEGER,data_criacao TEXT,situacao TEXT,
 cancelado INTEGER NOT NULL DEFAULT 0,forma_pagamento TEXT,forma_envio TEXT,valor_subtotal REAL,
 valor_envio REAL,valor_desconto REAL,valor_total REAL,cep TEXT,cidade TEXT,estado TEXT,cupom TEXT,
 utm_campaign TEXT,rastreamento TEXT,origem TEXT,updated_at TEXT,webhook_em TEXT,vendedor TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT,pedido_numero TEXT,sku TEXT,
 nome_produto TEXT,quantidade REAL,preco_venda REAL,preco_subtotal REAL,produto_id INTEGER);
CREATE TABLE produtos(id INTEGER PRIMARY KEY,pai_id INTEGER,nome TEXT,sku TEXT,ativo INTEGER,
 removido INTEGER,disponivel INTEGER,preco_cheio REAL,preco_promocional REAL,preco_venda REAL,
 estoque_quantidade INTEGER,canonical_path TEXT,data_modificacao TEXT,origem TEXT,updated_at TEXT);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db();' "$WEB/inc/bootstrap.php"
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES
 ('loja@teste.local','Loja Teste','loja',1),
 ('vendedor@teste.local','Vendedor Teste','vendedor',1),
 ('social@teste.local','Social Teste','social',1),
 ('membro@teste.local','Membro Teste','membro',1)"

mk_session() {
  local now uid
  now="$(date +%s)"; uid="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='$2' LIMIT 1")"
  printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf252";' "$uid" "$now" "$now" > "$W/sessions/sess_$1"
}
for papel in admin loja vendedor social membro; do mk_session "$papel" "$papel"; done

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 50); do
  if (echo >/dev/tcp/127.0.0.1/"$PORT") 2>/dev/null; then break; fi
  sleep .1
done

# 1. Páginas.
check "Vendas: vendedor 200" "$(code 'vendas.php' 'PAINELSID=vendedor')" 200
check "Vendas: loja 200"     "$(code 'vendas.php' 'PAINELSID=loja')" 200
check "Vendas: admin 200"    "$(code 'vendas.php' 'PAINELSID=admin')" 200
check "Vendas: social 403"   "$(code 'vendas.php' 'PAINELSID=social')" 403
check "Vendas: membro 403"   "$(code 'vendas.php' 'PAINELSID=membro')" 403
check "Gestão: vendedor 403" "$(code 'gestao.php' 'PAINELSID=vendedor')" 403
check "Gestão: social 200"   "$(code 'gestao.php' 'PAINELSID=social')" 200
check "Gestão: admin 200"    "$(code 'gestao.php' 'PAINELSID=admin')" 200
LEADS_CODE="$(curl -s -o "$W/vendedor-leads.html" -w '%{http_code}' -b 'PAINELSID=vendedor' "http://127.0.0.1:$PORT/vendas.php?tab=leads")"
check "Vendas/leads: vendedor 200" "$LEADS_CODE" 200
check "Vendas/leads: página declara vendas" "$(grep -c "__PAGE='vendas'" "$W/vendedor-leads.html" || true)" 1
check "Vendas/leads: menu contém chave ativa" "$(grep -c '"key":"vendas:leads"' "$W/vendedor-leads.html" || true)" 1
check "Vendas/leads: drawer mobile presente" "$(grep -c 'id="topnav-mobile"' "$W/vendedor-leads.html" || true)" 1

# 2. __NAV: extrai exatamente o JSON injetado no HTML e valida ordem, href e chave.
nav_json() {
  curl -s -b "PAINELSID=$1" "http://127.0.0.1:$PORT/$2" \
    | grep -o 'window.__NAV=[^;]*' | sed 's/^window.__NAV=//' > "$3"
}
nav_json admin index.php "$W/nav-admin.json"
nav_json vendedor cadastro.php "$W/nav-vendedor.json"
nav_json social index.php "$W/nav-social.json"
nav_summary() {
  python3 - "$1" "$2" <<'PY'
import json,sys
d=json.load(open(sys.argv[1])); label=sys.argv[2]
n=next((x for x in d if x.get('label')==label),None)
if n is None: print('AUSENTE')
else: print(','.join(x['key'].split(':',1)[-1] for x in n.get('children',[])))
PY
}
nav_links_ok() {
  python3 - "$1" "$2" "$3" <<'PY'
import json,sys
d=json.load(open(sys.argv[1])); label,prefix=sys.argv[2:]
n=next((x for x in d if x.get('label')==label),{})
print(all(x['href'].startswith(prefix+'.php?tab=') and x['key'].startswith(prefix+':') for x in n.get('children',[])))
PY
}
# Plano 253: 'trafego' saiu das abas das duas páginas e virou a página trafego.php,
# último filho do grupo "Tráfego". Os checks abaixo cobrem a mudança nos dois lugares.
check "admin Vendas: 4 filhos na ordem (trafego saiu — Plano 253)" "$(nav_summary "$W/nav-admin.json" Vendas)" "clientes,sugestoes,leads,produtos"
check "admin Vendas: href/key próprios" "$(nav_links_ok "$W/nav-admin.json" Vendas vendas)" True
check "admin Gestão: 3 filhos na ordem (trafego saiu — Plano 253)" "$(nav_summary "$W/nav-admin.json" Gestão)" "clientes,produtos,financeiro"
check "admin Gestão: href/key próprios" "$(nav_links_ok "$W/nav-admin.json" Gestão gestao)" True
check "vendedor Vendas: 4 filhos" "$(nav_summary "$W/nav-vendedor.json" Vendas)" "clientes,sugestoes,leads,produtos"
check "vendedor sem Gestão" "$(nav_summary "$W/nav-vendedor.json" Gestão)" AUSENTE
check "vendedor sem financeiro" "$(grep -c 'financeiro' "$W/nav-vendedor.json" || true)" 0
# Plano 253 (operador, 01/09/2026): mídia ganhou Clientes & Vendas e Produtos; o
# Tráfego × Vendas saiu daqui e virou o último item do grupo "Tráfego".
check "social Gestão: clientes e produtos" "$(nav_summary "$W/nav-social.json" Gestão)" "clientes,produtos"
check "social sem Vendas" "$(nav_summary "$W/nav-social.json" Vendas)" AUSENTE
check "social: Tráfego × Vendas é o ÚLTIMO do grupo Tráfego" \
  "$(python3 -c "
import json,sys
d=json.load(open('$W/nav-social.json'))
g=next((x for x in d if x.get('label')=='Tráfego'),{})
print(','.join(c['key'] for c in g.get('children',[])))")" "organico,anuncios,trafego"

# 3. APIs: vendedor entra pelas APIs compartilhadas, mas não no Financeiro.
check "vendedor clientes/lista 200" "$(code 'api/clientes.php?recorte=lista&per=1' 'PAINELSID=vendedor')" 200
check "vendedor clientes/leads 200" "$(code 'api/clientes.php?recorte=leads&per=1' 'PAINELSID=vendedor')" 200
check "vendedor contatos/status 200" "$(code 'api/contatos.php?status=1&ids=1' 'PAINELSID=vendedor')" 200
CORR="$(code 'api/correlacao.php' 'PAINELSID=vendedor')"
if [ "$CORR" = 200 ] || [ "$CORR" = 400 ]; then echo "  ok  vendedor correlação nunca 403 ($CORR)"; else echo "  FALHA  vendedor correlação: HTTP $CORR"; falhas=$((falhas+1)); fi
check "vendedor Financeiro 403" "$(code 'api/financeiro.php?tipo=pagar' 'PAINELSID=vendedor')" 403
# Plano 253: mídia PASSOU a ler a lista (sem receita — deploy/test-clientes-receita.sh
# prova o recorte de dinheiro). O que continua fechado para ela são as duas listas de
# contato e o caderno de "já chamados", que devolve telefone.
check "social clientes/lista 200 (Plano 253)" "$(code 'api/clientes.php?recorte=lista&per=1' 'PAINELSID=social')" 200
check "social clientes/leads 403" "$(code 'api/clientes.php?recorte=leads' 'PAINELSID=social')" 403
check "social contatos/status 403" "$(code 'api/contatos.php?status=1&ids=1' 'PAINELSID=social')" 403
check "membro clientes/lista 403 (continua fora)" "$(code 'api/clientes.php?recorte=lista' 'PAINELSID=membro')" 403

# 4. Funções puras e posição no menu.
roles="$WEB/inc/roles.php"
tabs() { php -r 'require $argv[1]; echo implode(",",array_column(tabs_for_page_role($argv[2],$argv[3]),0));' "$roles" "$1" "$2"; }
check "tabs vendas/vendedor" "$(tabs vendas vendedor)" "clientes,sugestoes,leads,produtos"
check "tabs gestão/social" "$(tabs gestao social)" "clientes,produtos"
check "tabs gestão/admin" "$(tabs gestao admin)" "clientes,produtos,financeiro"
check "compat gestao_tabs_for_role" "$(php -r 'require $argv[1]; echo implode(",",array_column(gestao_tabs_for_role("admin"),0));' "$roles")" "clientes,produtos,financeiro"
check "default vendedor" "$(php -r 'require $argv[1]; echo default_page_for("vendedor");' "$roles")" cadastro.php
check "default social" "$(php -r 'require $argv[1]; echo default_page_for("social");' "$roles")" index.php
check "Vendas imediatamente antes de Gestão" "$(php -r 'require $argv[1]; foreach(NAV_TREE as $i=>$x) if($x===["page","vendas"]) echo (isset(NAV_TREE[$i+1])&&NAV_TREE[$i+1]===["page","gestao"])?"sim":"nao";' "$roles")" sim

# 5. Espelho JS/PHP e sintaxe.
node --check "$WEB/app-gestao.js"
check "app-gestao sem chave fixa gestao:" "$(grep -c 'gestao:' "$WEB/app-gestao.js" || true)" 0
check "vendas declara __PAGE uma vez" "$(grep -c "__PAGE='vendas'" "$WEB/vendas.php" || true)" 1

if [ "$falhas" -gt 0 ]; then
  echo "test-vendas-gestao: $falhas FALHA(S)"; tail -80 "$W/srv.log"; exit 1
fi
echo "test-vendas-gestao: TODOS OS CHECKS PASSARAM"
