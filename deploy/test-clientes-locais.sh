#!/usr/bin/env bash
# Teste do api/clientes.php — modo `locais` (Plano 186): entrada por geografia
# (estado -> cidade) na aba Clientes, e os filtros `uf`/`cidade` que ligam a
# tabela de localização à lista de clientes. Reunião 2026-08-06: "eu quero
# saber QUEM SÃO os clientes do estado" — por isso a métrica principal é
# COUNT(DISTINCT cliente_id), não contagem de pedidos como em api/metas.php.
# Sem framework: monta um config + banco sintéticos, sobe `php -S`, forja
# sessão e confere o JSON. Mesmo espírito de deploy/test-clientes-publico.sh.
#
# O que este teste prova:
#   · quem tem 2 pedidos não conta 2x como cliente (COUNT DISTINCT);
#   · pedido cancelado não entra nem na contagem de clientes nem na de pedidos;
#   · sem `estado` devolve os estados, com `estado` devolve as cidades DAQUELE
#     estado;
#   · o período FILTRA o modo locais (api/metas.php não filtra, e essa foi uma
#     das reclamações da reunião);
#   · `uf`/`cidade` filtram a LISTA pelo pedido (`pedidos.estado/cidade`), não
#     pelo cadastro do cliente;
#   · entrada inválida (UF de 2 letras errada, ou injeção de SQL) não quebra
#     nem vaza dado de outro recorte.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8174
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

# Fixture (tabela do plano 186, passo 5):
#   pedido 301  cliente 10  SP  São Paulo        hoje          não cancelado
#   pedido 302  cliente 10  SP  São Paulo        hoje          não cancelado
#   pedido 303  cliente 11  SP  Campinas         hoje          não cancelado
#   pedido 304  cliente 12  RJ  Rio de Janeiro   há 400 dias   não cancelado
#   pedido 305  cliente 13  SP  São Paulo        hoje          CANCELADO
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

INSERT INTO clientes (id,nome,email,tipo) VALUES
 (10,'Cliente SP Um','c10@t.t','PF'),
 (11,'Cliente SP Dois','c11@t.t','PF'),
 (12,'Cliente RJ','c12@t.t','PF'),
 (13,'Cliente SP Cancelado','c13@t.t','PF');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,cidade,estado,updated_at) VALUES
 (301, 10, date('now')||'T10:00:00', 'Pedido Pago', 0, 100, 'São Paulo', 'SP', datetime('now')),
 (302, 10, date('now')||'T11:00:00', 'Pedido Pago', 0, 100, 'São Paulo', 'SP', datetime('now')),
 (303, 11, date('now')||'T12:00:00', 'Pedido Pago', 0, 150, 'Campinas', 'SP', datetime('now')),
 (304, 12, date('now','-400 days')||'T10:00:00', 'Pedido Pago', 0, 200, 'Rio de Janeiro', 'RJ', datetime('now','-400 days')),
 (305, 13, date('now')||'T13:00:00', 'Pedido Cancelado', 1, 90, 'São Paulo', 'SP', datetime('now'));
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
# Dispara o db_migrate (cria app.sqlite + seed do OWNER como admin), mesmo truque do
# test-loja-vendas.sh / test-clientes-publico.sh: um POST com token errado no webhook de
# produto já é suficiente.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t186"

# UTC, não hora local: SQLite `date('now')` é sempre UTC (mesmo gotcha registrado em
# memoria/vendas-ao-vivo-e-criterio-de-pago.md) — comparar com data local quebraria
# perto da meia-noite.
HOJE="$(date -u +%Y-%m-%d)"

campo_estado() { # json, chave (ex.: SP), campo -> valor daquela linha
  python3 -c "
import json;d=json.load(open('$1'))
r=[x for x in d['linhas'] if x['chave']=='$2']
print(r[0]['$3'] if r else 'AUSENTE')"
}
chaves_de() { # json -> lista ordenada de 'chave'
  python3 -c "
import json;d=json.load(open('$1'))
print(sorted(x['chave'] for x in d['linhas']))"
}
ids_of() { # json -> lista ordenada de cliente_id
  python3 -c "
import json;d=json.load(open('$1'))
print(sorted(r['cliente_id'] for r in d['rows']))"
}

# ?locais=1 -> nivel estado; SP com clientes:2 (cliente 10 tem 2 pedidos, não conta 2x)
J1="$W/locais.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?locais=1" -o "$J1"
check "?locais=1: nivel estado" "$(python3 -c "import json;print(json.load(open('$J1'))['nivel'])")" "estado"
check "?locais=1: SP tem 2 clientes (COUNT DISTINCT, nao 3)" "$(campo_estado "$J1" SP clientes)" "2"
check "?locais=1: SP tem 3 pedidos (o cancelado do cliente 13 fica fora)" "$(campo_estado "$J1" SP pedidos)" "3"

# ?locais=1&estado=SP -> nivel cidade, com São Paulo e Campinas
J2="$W/locais_sp.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?locais=1&estado=SP" -o "$J2"
check "?locais=1&estado=SP: nivel cidade" "$(python3 -c "import json;print(json.load(open('$J2'))['nivel'])")" "cidade"
check "?locais=1&estado=SP: cidades sao Campinas e Sao Paulo" "$(chaves_de "$J2")" "['Campinas', 'São Paulo']"

# ?locais=1&estado=RJ -> só Rio de Janeiro
J3="$W/locais_rj.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?locais=1&estado=RJ" -o "$J3"
check "?locais=1&estado=RJ: so Rio de Janeiro" "$(chaves_de "$J3")" "['Rio de Janeiro']"

# ?locais=1&de=hoje&ate=hoje -> RJ nao aparece (pedido de 400 dias atras) — é o
# check que prova que o periodo e honrado (api/metas.php falha exatamente aqui).
J4="$W/locais_hoje.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?locais=1&de=$HOJE&ate=$HOJE" -o "$J4"
check "?locais=1 com periodo=hoje: RJ nao aparece" "$(chaves_de "$J4")" "['SP']"

# ?uf=SP na lista -> clientes 10 e 11, nao o 12 (nem o 13, que so tem pedido cancelado)
J5="$W/lista_uf_sp.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?uf=SP&per=50" -o "$J5"
check "?uf=SP na lista devolve [10, 11]" "$(ids_of "$J5")" "[10, 11]"

# ?cidade=Campinas na lista -> so o 11
J6="$W/lista_cidade.json"
curl -s -b "PAINELSID=t186" -G "http://127.0.0.1:$PORT/api/clientes.php" --data-urlencode "cidade=Campinas" --data "per=50" -o "$J6"
check "?cidade=Campinas na lista devolve [11]" "$(ids_of "$J6")" "[11]"

# ?uf=1 (formato invalido: a regex exige 2 LETRAS — "XX" seria 2 letras validas e
# filtraria de verdade, só que para um estado inexistente, o que é OUTRO
# comportamento, não este) -> ignorado, 200, lista completa
check "?uf=1 invalido (formato) -> HTTP 200" \
  "$(curl -s -b "PAINELSID=t186" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php?uf=1&per=50")" "200"
J7="$W/lista_uf_invalido.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?uf=1&per=50" -o "$J7"
check "?uf=1 invalido cai em lista completa (4 clientes)" "$(ids_of "$J7")" "[10, 11, 12, 13]"

# ?estado=' OR 1=1 --' no modo locais -> a regex de 2 letras barra o payload, entao
# cai no ramo SEM filtro (nivel=estado) — nunca em cidade com WHERE forjado. 200,
# sem erro, e as linhas continuam sendo só os estados reais (SP, RJ), prova de que
# a validação por regex + bindValue segura.
check "SQL injection no modo locais -> HTTP 200" \
  "$(curl -s -b "PAINELSID=t186" -o /dev/null -w '%{http_code}' -G "http://127.0.0.1:$PORT/api/clientes.php" --data "locais=1" --data-urlencode "estado=' OR 1=1 --")" "200"
J8="$W/locais_injection.json"
curl -s -b "PAINELSID=t186" -G "http://127.0.0.1:$PORT/api/clientes.php" --data "locais=1" --data-urlencode "estado=' OR 1=1 --" -o "$J8"
check "SQL injection no modo locais cai no fallback (nivel estado)" "$(python3 -c "import json;print(json.load(open('$J8'))['nivel'])")" "estado"
check "SQL injection no modo locais nao vaza nada alem dos estados reais" "$(chaves_de "$J8")" "['RJ', 'SP']"

if [ "$falhas" = 0 ]; then echo "test-clientes-locais: TODOS OS CHECKS PASSARAM"; else echo "test-clientes-locais: $falhas CHECK(S) FALHARAM"; exit 1; fi

# PROVA POR MUTAÇÃO (à mão, fora do CI):
#  1) troque COUNT(DISTINCT p.cliente_id) por COUNT(p.cliente_id) no modo locais:
#     o check "SP tem 2 clientes" TEM de falhar (viria 3).
#  2) remova o "$janela" do SQL de estados:
#     o check "com periodo=hoje, RJ nao aparece" TEM de falhar.
# Se os dois continuarem verdes, o teste não está exercitando o endpoint.
