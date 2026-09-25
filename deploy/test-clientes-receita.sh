#!/usr/bin/env bash
# Plano 257 — o recorte de RECEITA em api/clientes.php. Decisão do operador em
# 2026-09-01: mídia e o papel novo `anuncios` passaram a ver Clientes &
# Vendas, "porém sem a parte de ver a receita" — ficam com clientes, sugestões e
# TICKET MÉDIO. Gestão (admin/gestor) e vendedor continuam vendo tudo.
#
# Plano 258 (mesmo dia, sobre o print da Administração): o operador REVERTEU a parte de
# `anuncios` — "anúncio pode ver a receita sim". Mídia é o ÚNICO papel sem receita.
#
# Este teste existe porque a tela esconder a coluna NÃO é controle: quem não pode ver
# abre api/clientes.php direto no navegador. O que ele prova, para o papel sem receita:
#   · a lista não traz `total_gasto`, e os totais não trazem `receita*`;
#   · `ticket` SOBREVIVE — é o número que o operador quer nas mãos deles;
#   · ?locais=1 não traz `receita` (o "Faturamento" por estado);
#   · ?pedidos_de= não traz `valor_total` (o drilldown de pedidos do cliente);
#   · sort=total_gasto não ordena pelo gasto — o ranking é o valor dito de outro jeito;
#   · e que para o admin nada disso mudou.
# Mesmo espírito (config + banco sintéticos, `php -S`, sessão forjada) de
# deploy/test-clientes-locais.sh.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8253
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

# Dois clientes com gastos MUITO diferentes: é o que deixa a ordenação por
# `total_gasto` distinguível da ordenação padrão (última compra).
#   cliente 20  gastou 1000  comprou há 10 dias
#   cliente 21  gastou   50  comprou hoje       <- primeiro por última compra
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

INSERT INTO clientes (id,nome,email,tipo,cidade,estado) VALUES
 (20,'Cliente Rico','c20@t.t','PF','São Paulo','SP'),
 (21,'Cliente Recente','c21@t.t','PF','São Paulo','SP');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,cidade,estado,updated_at) VALUES
 (401, 20, date('now','-10 days')||'T10:00:00', 'Pedido Pago', 0, 1000, 'São Paulo', 'SP', datetime('now','-10 days')),
 (402, 21, date('now')||'T10:00:00',            'Pedido Pago', 0,   50, 'São Paulo', 'SP', datetime('now'));
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
# Dispara o db_migrate (cria app.sqlite + seed do OWNER como admin) — mesmo truque
# do test-clientes-locais.sh: um POST com token errado no webhook já basta.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

sessao() { # papel -> nome do cookie de sessão
  local papel="$1"
  if [ "$papel" = "admin" ]; then
    local uid; uid="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='t@t.t'")"
  else
    sqlite3 "$W/app.sqlite" "INSERT OR IGNORE INTO users (email,name,role,active) VALUES ('$papel@t.t','$papel','$papel',1)"
    sqlite3 "$W/app.sqlite" "UPDATE users SET role='$papel', active=1 WHERE email='$papel@t.t'"
    local uid; uid="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='$papel@t.t'")"
  fi
  printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$uid" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_$papel"
  echo "$papel"
}
SID_ADMIN="$(sessao admin)"; SID_MIDIA="$(sessao midia)"; SID_ANUNCIOS="$(sessao anuncios)"

tem() { # arquivo, expressao python -> 'sim'/'nao'
  python3 -c "
import json,sys
d=json.load(open(sys.argv[1]))
print('sim' if ($2) else 'nao')" "$1"
}
get() { python3 -c "
import json,sys
d=json.load(open(sys.argv[1]))
print($2)" "$1"; }

for papel in midia; do
  echo "Papel $papel — sem receita"
  J="$W/lista_$papel.json"
  curl -s -b "PAINELSID=$papel" "http://127.0.0.1:$PORT/api/clientes.php?per=50" -o "$J"
  check "$papel: HTTP ok (a aba abre)" "$(get "$J" "d['ok']")" "True"
  check "$papel: linha SEM total_gasto" "$(tem "$J" "'total_gasto' in d['rows'][0]")" "nao"
  check "$papel: linha AINDA com total_pedidos" "$(tem "$J" "'total_pedidos' in d['rows'][0]")" "sim"
  check "$papel: totais SEM receita" "$(tem "$J" "'receita' in d['totais']")" "nao"
  check "$papel: totais SEM receita_paga" "$(tem "$J" "'receita_paga' in d['totais']")" "nao"
  check "$papel: totais SEM receita_devolvida" "$(tem "$J" "'receita_devolvida' in d['totais']")" "nao"
  check "$papel: totais AINDA com ticket (é o que ele precisa ver)" "$(get "$J" "d['totais']['ticket']")" "525"

  L="$W/locais_$papel.json"
  curl -s -b "PAINELSID=$papel" "http://127.0.0.1:$PORT/api/clientes.php?locais=1" -o "$L"
  check "$papel: ?locais=1 SEM receita (o Faturamento por estado)" "$(tem "$L" "'receita' in d['linhas'][0]")" "nao"
  check "$papel: ?locais=1 ainda conta clientes" "$(get "$L" "d['linhas'][0]['clientes']")" "2"

  P="$W/pedidos_$papel.json"
  curl -s -b "PAINELSID=$papel" "http://127.0.0.1:$PORT/api/clientes.php?pedidos_de=20" -o "$P"
  check "$papel: drilldown de pedidos SEM valor_total" "$(tem "$P" "'valor_total' in d['pedidos'][0]")" "nao"
  check "$papel: drilldown ainda traz o número do pedido" "$(get "$P" "d['pedidos'][0]['numero']")" "401"

  S="$W/sort_$papel.json"
  curl -s -b "PAINELSID=$papel" "http://127.0.0.1:$PORT/api/clientes.php?sort=total_gasto&dir=desc&per=50" -o "$S"
  check "$papel: sort=total_gasto NÃO ordena pelo gasto (cai no padrão: última compra)" \
    "$(get "$S" "d['rows'][0]['cliente_id']")" "21"
done

# Plano 257 — o caderno de "já chamados" (api/contatos.php) devolve TELEFONE de cliente.
# Sem esta tranca, quem ganhou Clientes & Vendas puxaria por URL a PII que a listagem
# nega de propósito (só a ficha tem contato, e ela é de admin/loja/vendedor).
# Plano 258: `anuncios` passou a ver RECEITA (bloco "Anúncios — nada mudou", abaixo), mas
# não ganhou as listas de contato — este bloco de PII continua valendo pros dois papéis.
echo "PII de contato: midia e anuncios não ganharam as listas de contato"
for papel in midia anuncios; do
  check "$papel: api/contatos.php?lista=1 -> 403 (o caderno é dos vendedores)" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/contatos.php?lista=1")" "403"
  check "$papel: api/contatos.php?status=1 -> 403" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/contatos.php?status=1&ids=20")" "403"
  check "$papel: ?recorte=sugestoes -> 403 (a lista de contato não é dele)" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php?recorte=sugestoes")" "403"
  check "$papel: ?recorte=leads -> 403" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php?recorte=leads")" "403"
  check "$papel: ?ficha= -> 403 (PII continua fechada)" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php?ficha=20")" "403"
done

echo "Admin — nada mudou"
JA="$W/lista_admin.json"
curl -s -b "PAINELSID=admin" "http://127.0.0.1:$PORT/api/clientes.php?per=50" -o "$JA"
check "admin: linha COM total_gasto" "$(tem "$JA" "'total_gasto' in d['rows'][0]")" "sim"
check "admin: totais COM receita" "$(get "$JA" "d['totais']['receita']")" "1050"
check "admin: ticket igual ao dos outros papéis" "$(get "$JA" "d['totais']['ticket']")" "525"
LA="$W/locais_admin.json"
curl -s -b "PAINELSID=admin" "http://127.0.0.1:$PORT/api/clientes.php?locais=1" -o "$LA"
check "admin: ?locais=1 COM receita" "$(get "$LA" "d['linhas'][0]['receita']")" "1050"
PA="$W/pedidos_admin.json"
curl -s -b "PAINELSID=admin" "http://127.0.0.1:$PORT/api/clientes.php?pedidos_de=20" -o "$PA"
check "admin: drilldown COM valor_total" "$(get "$PA" "d['pedidos'][0]['valor_total']")" "1000"
check "admin: api/contatos.php?lista=1 continua 200" \
  "$(curl -s -b "PAINELSID=admin" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/contatos.php?lista=1")" "200"
check "admin: ?recorte=sugestoes continua 200" \
  "$(curl -s -b "PAINELSID=admin" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php?recorte=sugestoes")" "200"
SA="$W/sort_admin.json"
curl -s -b "PAINELSID=admin" "http://127.0.0.1:$PORT/api/clientes.php?sort=total_gasto&dir=desc&per=50" -o "$SA"
check "admin: sort=total_gasto ordena mesmo (o rico primeiro)" "$(get "$SA" "d['rows'][0]['cliente_id']")" "20"

# Plano 258: o operador reverteu a decisão do 257 pra este papel — "anúncio pode ver a
# receita sim". anuncios passa a se comportar como admin/gestor/vendedor aqui.
echo "Anúncios — vê receita (plano 258)"
JN="$W/lista_anuncios.json"
curl -s -b "PAINELSID=anuncios" "http://127.0.0.1:$PORT/api/clientes.php?per=50" -o "$JN"
check "anuncios: linha COM total_gasto" "$(tem "$JN" "'total_gasto' in d['rows'][0]")" "sim"
check "anuncios: totais COM receita" "$(get "$JN" "d['totais']['receita']")" "1050"
check "anuncios: ticket igual ao dos outros papéis" "$(get "$JN" "d['totais']['ticket']")" "525"
LN="$W/locais_anuncios.json"
curl -s -b "PAINELSID=anuncios" "http://127.0.0.1:$PORT/api/clientes.php?locais=1" -o "$LN"
check "anuncios: ?locais=1 COM receita" "$(get "$LN" "d['linhas'][0]['receita']")" "1050"
PN="$W/pedidos_anuncios.json"
curl -s -b "PAINELSID=anuncios" "http://127.0.0.1:$PORT/api/clientes.php?pedidos_de=20" -o "$PN"
check "anuncios: drilldown COM valor_total" "$(get "$PN" "d['pedidos'][0]['valor_total']")" "1000"
SN="$W/sort_anuncios.json"
curl -s -b "PAINELSID=anuncios" "http://127.0.0.1:$PORT/api/clientes.php?sort=total_gasto&dir=desc&per=50" -o "$SN"
check "anuncios: sort=total_gasto ordena mesmo (o rico primeiro)" "$(get "$SN" "d['rows'][0]['cliente_id']")" "20"

echo "Página Tráfego × Vendas e gate do GA4"
check "trafego.php redireciona quem não está logado" \
  "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/trafego.php")" "302"
for papel in admin midia anuncios; do
  check "$papel abre trafego.php" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/trafego.php")" "200"
  check "$papel lê api/data.php?f=ga4 (sem 403; 404 = json ausente, que é outro assunto)" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/data.php?f=ga4" | grep -c 403)" "0"
done
# A aba Produtos é servida por api/produtos.php e api/loja_proxy.php, os dois por
# ACCESS['loja'] — `anuncios` precisou entrar lá. Sem isto a aba abre e não carrega nada.
for papel in admin midia anuncios; do
  check "$papel: api/produtos.php sem 403 (aba Produtos)" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/produtos.php?estoque_totais=1&ids=1")" "200"
  check "$papel: api/data.php?f=loja sem 403 (índice do catálogo)" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/data.php?f=loja" | sed 's/404/nao-403/;s/200/nao-403/')" "nao-403"
  check "$papel: abre clientes.php (Clientes \& Vendas virou página no Plano 255)" \
    "$(curl -s -b "PAINELSID=$papel" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/clientes.php")" "200"
done
check "midia: gestao.php?tab=financeiro existe mas a API nega (403)" \
  "$(curl -s -b "PAINELSID=midia" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/financeiro.php?tipo=pagar")" "403"

SID_VEND="$(sessao vendedor)"
check "vendedor NÃO abre trafego.php (403)" \
  "$(curl -s -b "PAINELSID=vendedor" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/trafego.php")" "403"
check "vendedor tomou 403 no ga4" \
  "$(curl -s -b "PAINELSID=vendedor" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/data.php?f=ga4")" "403"

echo
if [ "$falhas" -gt 0 ]; then echo "$falhas FALHA(S)"; exit 1; fi
echo "Tudo certo."
