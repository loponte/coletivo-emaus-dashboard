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
#     nem vaza dado de outro recorte;
#   · Plano 204 — a COMBINAÇÃO uf+cidade+período (a chamada real da UI) filtra
#     pedido fora da janela, e a coluna LOCAL da lista vem da entrega mais
#     recente da janela, não do cadastro do cliente.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8174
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

# Fixture (tabela do plano 186, passo 5; linhas 306/307 e cliente 14 são do
# plano 204 — cobrem a COMBINAÇÃO uf+cidade+período, que nenhum check acima
# testava):
#   pedido 301  cliente 10  SP  São Paulo        hoje          não cancelado
#   pedido 302  cliente 10  SP  São Paulo        hoje          não cancelado
#   pedido 303  cliente 11  SP  Campinas         hoje          não cancelado
#   pedido 304  cliente 12  RJ  Rio de Janeiro   há 400 dias   não cancelado
#   pedido 305  cliente 13  SP  São Paulo        hoje          CANCELADO
#   pedido 306  cliente 14  SP  São Paulo        há 5 dias     não cancelado  (ANTIGO)
#   pedido 307  cliente 14  MS  Jardim           hoje          não cancelado  (RECENTE)
#   cliente 14 tem CADASTRO São Paulo/SP de propósito — diferente da entrega
#   mais recente (Jardim/MS) — para provar o defeito B (coluna LOCAL usava o
#   cadastro, não a entrega).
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

INSERT INTO clientes (id,nome,email,tipo,cidade,estado) VALUES
 (10,'Cliente SP Um','c10@t.t','PF',NULL,NULL),
 (11,'Cliente SP Dois','c11@t.t','PF',NULL,NULL),
 (12,'Cliente RJ','c12@t.t','PF',NULL,NULL),
 (13,'Cliente SP Cancelado','c13@t.t','PF',NULL,NULL),
 (14,'Cliente Cadastro Diverge','c14@t.t','PF','São Paulo','SP');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,cidade,estado,updated_at) VALUES
 (301, 10, date('now')||'T10:00:00', 'Pedido Pago', 0, 100, 'São Paulo', 'SP', datetime('now')),
 (302, 10, date('now')||'T11:00:00', 'Pedido Pago', 0, 100, 'São Paulo', 'SP', datetime('now')),
 (303, 11, date('now')||'T12:00:00', 'Pedido Pago', 0, 150, 'Campinas', 'SP', datetime('now')),
 (304, 12, date('now','-400 days')||'T10:00:00', 'Pedido Pago', 0, 200, 'Rio de Janeiro', 'RJ', datetime('now','-400 days')),
 (305, 13, date('now')||'T13:00:00', 'Pedido Cancelado', 1, 90, 'São Paulo', 'SP', datetime('now')),
 (306, 14, date('now','-5 days')||'T09:00:00', 'Pedido Pago', 0, 120, 'São Paulo', 'SP', datetime('now','-5 days')),
 (307, 14, date('now')||'T14:00:00', 'Pedido Pago', 0, 180, 'Jardim', 'MS', datetime('now'));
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
campo_row0() { # json, campo -> rows[0][campo] (Plano 204)
  python3 -c "
import json;d=json.load(open('$1'))
print(d['rows'][0]['$2'] if d['rows'] else 'AUSENTE')"
}

# ?locais=1 -> nivel estado; SP com clientes:2 (cliente 10 tem 2 pedidos, não conta 2x)
J1="$W/locais.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?locais=1" -o "$J1"
check "?locais=1: nivel estado" "$(python3 -c "import json;print(json.load(open('$J1'))['nivel'])")" "estado"
check "?locais=1: SP tem 3 clientes (10, 11, 14; cliente 10 com 2 pedidos nao conta 2x — Plano 204 somou o cliente 14)" "$(campo_estado "$J1" SP clientes)" "3"
check "?locais=1: SP tem 4 pedidos (cancelado do cliente 13 fica fora; inclui o pedido ANTIGO do cliente 14 — sem periodo, este modo enxerga tudo)" "$(campo_estado "$J1" SP pedidos)" "4"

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
# MS aparece (pedido RECENTE do cliente 14, Plano 204); SP fica só com os
# pedidos de hoje (o ANTIGO do cliente 14, em SP, sai da janela).
J4="$W/locais_hoje.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?locais=1&de=$HOJE&ate=$HOJE" -o "$J4"
check "?locais=1 com periodo=hoje: RJ nao aparece (MS aparece, é o pedido recente do cliente 14)" "$(chaves_de "$J4")" "['MS', 'SP']"

# ?uf=SP na lista (SEM periodo) -> clientes 10, 11 e 14 (nao o 12; nem o 13,
# que so tem pedido cancelado). O 14 entra pelo pedido ANTIGO — sem `de`/`ate`
# nesta chamada o EXISTS nao tem período pra filtrar (Plano 204: com período
# ele sairia, ver os checks novos mais abaixo).
J5="$W/lista_uf_sp.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?uf=SP&per=50" -o "$J5"
check "?uf=SP na lista sem periodo devolve [10, 11, 14]" "$(ids_of "$J5")" "[10, 11, 14]"

# ?cidade=Campinas na lista -> so o 11
J6="$W/lista_cidade.json"
curl -s -b "PAINELSID=t186" -G "http://127.0.0.1:$PORT/api/clientes.php" --data-urlencode "cidade=Campinas" --data "per=50" -o "$J6"
check "?cidade=Campinas na lista devolve [11]" "$(ids_of "$J6")" "[11]"

# Plano 204 — a COMBINAÇÃO uf+cidade+período, que é a chamada REAL da UI
# (app-gestao.js:266-272) e que nenhum check acima testava sozinho. Cliente 14
# tem um pedido ANTIGO (fora da janela) em São Paulo/SP e um RECENTE (dentro
# da janela) em Jardim/MS; o cadastro dele diz São Paulo/SP de propósito.

# uf=SP&cidade=São Paulo&periodo=hoje -> só o cliente 10 (o 14 fica de fora:
# o pedido dele em São Paulo é ANTIGO, fora da janela). Sem o fix do Passo 1
# (EXISTS sem período) o 14 apareceria aqui — é o defeito A.
J9="$W/lista_uf_cidade_periodo_sp.json"
curl -s -b "PAINELSID=t186" -G "http://127.0.0.1:$PORT/api/clientes.php" \
  --data-urlencode "uf=SP" --data-urlencode "cidade=São Paulo" \
  --data "de=$HOJE" --data "ate=$HOJE" --data "per=50" -o "$J9"
check "uf=SP+cidade=São Paulo+periodo=hoje: só o cliente 10 (14 fica fora)" "$(ids_of "$J9")" "[10]"

# uf=MS&cidade=Jardim&periodo=hoje -> só o cliente 14 (o pedido recente dele).
J10="$W/lista_uf_cidade_periodo_ms.json"
curl -s -b "PAINELSID=t186" -G "http://127.0.0.1:$PORT/api/clientes.php" \
  --data-urlencode "uf=MS" --data-urlencode "cidade=Jardim" \
  --data "de=$HOJE" --data "ate=$HOJE" --data "per=50" -o "$J10"
check "uf=MS+cidade=Jardim+periodo=hoje: só o cliente 14" "$(ids_of "$J10")" "[14]"

# Defeito B: a coluna LOCAL da linha usa a ENTREGA (Jardim/MS), não o cadastro
# (que diz São Paulo/SP de propósito — ver o INSERT INTO clientes acima).
check "local_cidade/local_estado do cliente 14 vem da entrega (Jardim/MS), nao do cadastro (São Paulo/SP)" \
  "$(campo_row0 "$J10" local_cidade)/$(campo_row0 "$J10" local_estado)" "Jardim/MS"

# ?uf=1 (formato invalido: a regex exige 2 LETRAS — "XX" seria 2 letras validas e
# filtraria de verdade, só que para um estado inexistente, o que é OUTRO
# comportamento, não este) -> ignorado, 200, lista completa
# Plano 247: "lista completa" agora significa a lista completa de compradores.
check "?uf=1 invalido (formato) -> HTTP 200" \
  "$(curl -s -b "PAINELSID=t186" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/clientes.php?uf=1&per=50")" "200"
J7="$W/lista_uf_invalido.json"
curl -s -b "PAINELSID=t186" "http://127.0.0.1:$PORT/api/clientes.php?uf=1&per=50" -o "$J7"
# Plano 247: o 13 tem somente pedido cancelado e fica em Leads; "completa" aqui
# significa todos os quatro clientes que já compraram.
check "?uf=1 invalido cai na lista completa de compradores (Planos 204/247)" "$(ids_of "$J7")" "[10, 11, 12, 14]"

# ?estado=' OR 1=1 --' no modo locais -> a regex de 2 letras barra o payload, entao
# cai no ramo SEM filtro (nivel=estado) — nunca em cidade com WHERE forjado. 200,
# sem erro, e as linhas continuam sendo só os estados reais (SP, RJ), prova de que
# a validação por regex + bindValue segura.
check "SQL injection no modo locais -> HTTP 200" \
  "$(curl -s -b "PAINELSID=t186" -o /dev/null -w '%{http_code}' -G "http://127.0.0.1:$PORT/api/clientes.php" --data "locais=1" --data-urlencode "estado=' OR 1=1 --")" "200"
J8="$W/locais_injection.json"
curl -s -b "PAINELSID=t186" -G "http://127.0.0.1:$PORT/api/clientes.php" --data "locais=1" --data-urlencode "estado=' OR 1=1 --" -o "$J8"
check "SQL injection no modo locais cai no fallback (nivel estado)" "$(python3 -c "import json;print(json.load(open('$J8'))['nivel'])")" "estado"
check "SQL injection no modo locais nao vaza nada alem dos estados reais" "$(chaves_de "$J8")" "['MS', 'RJ', 'SP']"

if [ "$falhas" = 0 ]; then echo "test-clientes-locais: TODOS OS CHECKS PASSARAM"; else echo "test-clientes-locais: $falhas CHECK(S) FALHARAM"; exit 1; fi

# PROVA POR MUTAÇÃO (à mão, fora do CI):
#  1) troque COUNT(DISTINCT p.cliente_id) por COUNT(p.cliente_id) no modo locais:
#     o check "SP tem 3 clientes" TEM de falhar (viria 4).
#  2) remova o "$janela" do SQL de estados:
#     o check "com periodo=hoje, RJ nao aparece" TEM de falhar.
#  3) Plano 204 — no EXISTS do filtro geográfico da LISTA (api/clientes.php),
#     tire a condição de período (:de/:ate) do WHERE do EXISTS (volte ao
#     `SELECT 1 FROM pedidos pg WHERE pg.cliente_id = c.id AND pg.cancelado = 0
#     AND pg.estado = :ufl ...` sem a data): o check "uf=SP+cidade=São
#     Paulo+periodo=hoje: só o cliente 10" TEM de falhar (o cliente 14 volta a
#     aparecer pelo pedido ANTIGO). CONFIRMADO nesta sessão de execução.
#  4) Plano 204 — no CTE `agg`, troque `p.cidade`/`p.estado` de volta para
#     `c.cidade`/`c.estado` no SELECT de `local_cidade`/`local_estado`: o check
#     "local_cidade/local_estado do cliente 14 vem da entrega" TEM de falhar
#     (viria São Paulo/SP, o cadastro, em vez de Jardim/MS). CONFIRMADO nesta
#     sessão de execução.
# Se algum continuar verde com a mutação aplicada, o teste não está
# exercitando o endpoint.
