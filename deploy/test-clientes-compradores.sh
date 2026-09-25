#!/usr/bin/env bash
# Plano 247 — Clientes & Vendas mostra só quem já comprou; pessoas internas ficam
# fora da listagem principal, de Sugestões de WhatsApp e de Leads.
# Plano 253 — os internos (agora 3 nomes) saem de TODA a aba: lista em qualquer canal,
# busca, letra, `locais`; e o canal `site` passa a existir de fato na lista.
# Sem framework: config, banco e sessão são sintéticos; nenhuma PII de cliente real.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8182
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

# Fixtures da matriz de decisão do Plano 247. Dados de contato são todos sintéticos;
# os dois nomes internos são a própria regra de negócio que o teste precisa exercitar.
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
 (101,'Só Cadastro','c101@exemplo.test','PF','Cidade Teste','TT','2026-01-01T09:00:00','seed'),
 (102,'Só Cancelado','c102@exemplo.test','PF','Cidade Teste','TT','2026-01-02T09:00:00','seed'),
 (103,'Comprou Uma Vez','c103@exemplo.test','PF','Cidade Teste','TT','2026-01-03T09:00:00','seed'),
 (104,'ANTONIO MORAIS MACHADO DIAS','interno104@exemplo.test','PF','Cidade Teste','TT','2026-01-04T09:00:00','bling'),
 (105,'Cibele Santiago de Aquino Dias','interno105@exemplo.test','PF','Cidade Teste','TT','2026-01-05T09:00:00','seed'),
 (106,'cibele santiago de aquino dias','interno106@exemplo.test','PF','Cidade Teste','TT','2026-01-06T09:00:00','bling'),
 (107,'Maria Auxiliadora Felzemburg Castelar','interno107@exemplo.test','PF','Cidade Teste','TT','2026-01-07T09:00:00','bling'),
 -- 2026-09-02: comprador com nome NULL. O esqueleto que o webhook magro do Bling cria
 -- pode ficar sem nome (aconteceu com 2 pedidos reais de agosto/2026, R$ 632,27), e em
 -- SQL "NULL NOT IN lista" vale NULL, não TRUE: sem COALESCE no predicado dos internos
 -- ele some da aba inteira em silêncio. Cidade/UF PRÓPRIAS para não mexer no bloco
 -- locais. Sem crase nem cifrão neste comentário: o heredoc SQL abaixo é expandido pelo
 -- shell, e crase aqui vira substituição de comando.
 (108,NULL,'c108@exemplo.test','PF','Cidade Sem Nome','ZZ','2026-01-08T09:00:00','bling');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,origem,cidade,estado,updated_at) VALUES
 ('P102',102,date('now','-200 days')||'T10:00:00','Pedido Cancelado',1,100,'site','Cidade Teste','TT',datetime('now')),
 ('P103',103,date('now','-200 days')||'T10:00:00','Pedido Entregue',0,200,'site','Cidade Teste','TT',datetime('now')),
 ('P104',104,date('now','-200 days')||'T10:00:00','Atendido',0,300,'bling','Cidade Teste','TT',datetime('now')),
 ('P106',106,date('now','-200 days')||'T10:00:00','Atendido',0,400,'bling','Cidade Teste','TT',datetime('now')),
 ('P107',107,date('now','-200 days')||'T10:00:00','Atendido',0,500,'bling','Cidade Teste','TT',datetime('now')),
 ('P107s',107,date('now','-100 days')||'T10:00:00','Pedido Entregue',0,50,'site','Cidade Teste','TT',datetime('now')),
 ('P108',108,date('now','-5 days')||'T10:00:00','Atendido',0,77,'bling','Cidade Sem Nome','ZZ',datetime('now'));

INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES
 ('P102','SKU-102','Produto Sintético',1),
 ('P103','SKU-103','Produto Sintético',1),
 ('P104','SKU-104','Produto Sintético',1),
 ('P106','SKU-106','Produto Sintético',1),
 ('P107','SKU-107','Produto Sintético',1),
 ('P107s','SKU-107','Produto Sintético',1),
 ('P108','SKU-108','Produto Sintético',1);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE active=1 LIMIT 1")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_ADMIN" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t247"

get() { curl -s -b 'PAINELSID=t247' "http://127.0.0.1:$PORT/api/clientes.php?$1" -o "$2"; }
ids_of() { python3 -c "import json; d=json.load(open('$1')); print(sorted(r['cliente_id'] for r in d['rows']))"; }
total_of() { python3 -c "import json; print(json.load(open('$1'))['total'])"; }

J_MAIN="$W/principal.json"; get 'recorte=lista&per=200' "$J_MAIN"
# Plano 249 deixava os internos 104/106 na lista geral; o Plano 253 (operador, 31/08, com
# prints) tirou os três nomes de TODA a aba — inclusive a 107, que tem pedido do site.
check 'principal: só quem comprou e não é interno -> [103, 108] (Plano 253)' "$(ids_of "$J_MAIN")" '[103, 108]'
check 'principal: total sem filtro = 2' "$(total_of "$J_MAIN")" '2'
# Sem nome NÃO é o mesmo que ser dono: `UPPER(TRIM(NULL)) NOT IN (...)` devolve NULL e
# derrubava a linha inteira. Este check falha se o COALESCE sair de clientes_nao_internos_sql().
check 'principal: comprador SEM NOME (108) aparece' "$(grep -c '"cliente_id":108' "$J_MAIN" || true)" '1'
check 'principal: 101 e 102 ficam fora' "$(python3 -c "import json; ids=[r['cliente_id'] for r in json.load(open('$J_MAIN'))['rows']]; print(1 if 101 not in ids and 102 not in ids else 0)")" '1'
check 'principal: 105 (interna sem compra) fica fora' "$(grep -c '"cliente_id":105' "$J_MAIN" || true)" '0'
check 'principal: totais.receita = 277 (103 + o sem-nome 108; os R$ 300/400/500/50 dos internos nao entram)' "$(python3 -c "import json; print(float(json.load(open('$J_MAIN'))['totais']['receita']))")" '277.0'

# Plano 249: com Vendas OFF ligado, os pedidos dos internos não contam (só 104/106/107 têm
# pedido bling; o 103 é do site). Plano 253: `canal=site` mostra só o site — e a 107, que
# comprou no site, continua fora por ser interna.
J_OFF="$W/principal_off.json"; get 'recorte=lista&canal=off&per=200' "$J_OFF"
check 'principal canal=off: internos 104/106/107 ficam fora, o sem-nome 108 fica (Planos 249/253)' "$(ids_of "$J_OFF")" '[108]'
check 'principal canal=off: totais.receita = 77 (só o sem-nome; os R$ 300/400/500 dos internos nao entram)' "$(python3 -c "import json; print(float(json.load(open('$J_OFF'))['totais']['receita']))")" '77.0'
J_SITE="$W/principal_site.json"; get 'recorte=lista&canal=site&per=200' "$J_SITE"
check 'principal canal=site: só o 103 (a 107 comprou no site, mas é interna — Plano 253)' "$(ids_of "$J_SITE")" '[103]'

J_BUSCA="$W/busca.json"; get 'recorte=lista&busca=Cadastro&per=200' "$J_BUSCA"
check 'busca principal por nunca-comprador devolve total 0' "$(total_of "$J_BUSCA")" '0'
# Plano 253: buscar pelo nome do dono não o traz de volta (a busca isenta o período, não a regra).
J_BUSCA_INT="$W/busca_interno.json"; get 'recorte=lista&busca=antonio&per=200' "$J_BUSCA_INT"
check 'busca principal por "antonio" (interno) devolve total 0 (Plano 253)' "$(total_of "$J_BUSCA_INT")" '0'
J_BUSCA_MA="$W/busca_maria.json"; get 'recorte=lista&busca=Auxiliadora&per=200' "$J_BUSCA_MA"
check 'busca principal por "Auxiliadora" (interna) devolve total 0 (Plano 253)' "$(total_of "$J_BUSCA_MA")" '0'
J_LETRA="$W/letra_m.json"; get 'recorte=lista&letra=M&per=200' "$J_LETRA"
check 'letra M: a Maria Auxiliadora não aparece (Plano 253)' "$(ids_of "$J_LETRA")" '[]'

# Plano 253: o mapa (`locais`) também não conta os donos — 4 clientes têm pedido válido em
# 'Cidade Teste'/TT (103, 104, 106, 107) e só o 103 sobra.
J_LOC="$W/locais.json"; get 'locais=1' "$J_LOC"
check 'locais: TT conta 1 cliente (os 3 internos ficam fora — Plano 253)' "$(python3 -c "import json; d=json.load(open('$J_LOC')); print([l['clientes'] for l in d['linhas'] if l['chave']=='TT'])")" '[1]'

J_LEADS="$W/leads.json"; get 'recorte=leads&grupo=todos&per=200' "$J_LEADS"
check 'leads: cadastro e cancelado -> [101, 102]' "$(ids_of "$J_LEADS")" '[101, 102]'
J_CAD="$W/cadastro.json"; get 'recorte=leads&grupo=cadastro&per=200' "$J_CAD"
check 'leads cadastro: 101' "$(ids_of "$J_CAD")" '[101]'
J_CANCEL="$W/cancelados.json"; get 'recorte=leads&grupo=cancelados&per=200' "$J_CANCEL"
check 'leads cancelados: 102' "$(ids_of "$J_CANCEL")" '[102]'
check 'leads: comprador 103 não aparece' "$(grep -c '"cliente_id":103' "$J_LEADS" || true)" '0'
check 'leads: internos 104/105/106 não aparecem' "$(python3 -c "import json; ids=[r['cliente_id'] for r in json.load(open('$J_LEADS'))['rows']]; print(1 if all(i not in ids for i in (104,105,106)) else 0)")" '1'

J_SUG="$W/sugestoes.json"; get 'recorte=sugestoes&faixa=todas&per=200' "$J_SUG"
check 'sugestões: só o comprador sumido 103' "$(ids_of "$J_SUG")" '[103]'
check 'sugestões: internos 104/106 não aparecem' "$(python3 -c "import json; ids=[r['cliente_id'] for r in json.load(open('$J_SUG'))['rows']]; print(1 if 104 not in ids and 106 not in ids else 0)")" '1'

if [ "$falhas" -gt 0 ]; then
  echo "test-clientes-compradores: $falhas FALHA(S)"; exit 1
fi
echo 'test-clientes-compradores: TODOS OS CHECKS PASSARAM'
