#!/usr/bin/env bash
# Teste do api/loja_vendas.php (Plano 153): as janelas de venda calculadas ao vivo do sqlite.
# Sem framework: monta um config + banco sintéticos, sobe `php -S`, forja sessão e confere o
# JSON. É o único jeito de testar um endpoint PHP aqui — mesmo espírito do test-merge-clientes.sh.
#
# Estes números são DINHEIRO na tela do operador. Os checks cobrem o que já quase passou:
#   · o critério de pago (pendente/estorno NÃO contam);
#   · a fronteira da janela (>= inclui o dia de -Nd);
#   · o separador 'T' de data_criacao (comparação lexical contra datetime('now') dá errado);
#   · banco PRÉ-migração (sem colunas de preço e sem a tabela produtos) não pode derrubar;
#   · preço do MOMENTO da venda vence o preço de hoje.
#
# LIMITE CONHECIDO deste teste: a mutação que remove o `'-3 hours'` do corte NÃO é detectada.
# O ajuste de fuso só muda resultado entre 21h e meia-noite (BRT), e a fixture usa a mesma
# expressão nas duas pontas. Cobrir isso exigiria cravar o relógio — o que deixaria o teste
# flaky 21 h por dia. Fica registrado em vez de fingir cobertura.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8171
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

# Banco PRÉ-migração de propósito: pedido_itens SEM colunas de preço e SEM tabela produtos.
# É o estado do banco do Mac e era o de produção — e foi aqui que a página caiu com 500
# antes do guard de $temPreco/$temProdutos existir.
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

-- 'T' no separador, igual ao banco real (2020-09-21T00:09:50).
-- Hoje: 2 pagos (R\$100 + R\$300), 1 aguardando pagamento (R\$999), 1 cancelado (R\$777).
INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at) VALUES
 (1, 10, date('now','-3 hours')||'T10:00:00', 'Pedido Pago',           0, 100, datetime('now')),
 (2, 10, date('now','-3 hours')||'T11:00:00', 'Pedido Entregue',       0, 300, datetime('now')),
 (3, 11, date('now','-3 hours')||'T12:00:00', 'Aguardando pagamento',  0, 999, datetime('now')),
 (4, 12, date('now','-3 hours')||'T13:00:00', 'Pedido Cancelado',      1, 777, datetime('now')),
 -- FRONTEIRA: exatamente -7d (tem que ENTRAR na 7d) e -8d (tem que ficar FORA).
 (5, 13, date('now','-3 hours','-7 day')||'T23:59:00', 'Pedido Pago',  0,  70, datetime('now')),
 (6, 14, date('now','-3 hours','-8 day')||'T10:00:00', 'Pedido Pago',  0,  80, datetime('now'));
INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES
 (1,'SKU-A','Camiseta A',2), (2,'SKU-A','Camiseta A',1), (2,'SKU-B','Moletom B',1),
 (3,'SKU-A','Camiseta A',9),      -- do pedido AGUARDANDO: não pode contar
 (4,'SKU-B','Moletom B',5),       -- do CANCELADO: não pode contar
 (5,'SKU-C','Fronteira C',1);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
# Cria o app.sqlite (tabela users) para o current_user() ter onde consultar. Quem dispara o
# db_migrate é o db(), e o login.php NÃO chega lá — mas o audit() do webhook sim (medido).
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t153"
J="$W/out.json"
curl -s -b "PAINELSID=t153" "http://127.0.0.1:$PORT/api/loja_vendas.php?janelas=7d,30d" -o "$J"

# Expressão vai como ARGUMENTO (não interpolada): aspas simples dentro de chave de dict
# colidiriam com as do -c. Números passam por float() no próprio expr para não depender de o
# json_encode do PHP emitir "470.0" ou "470".
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$J" "$1"; }

check "banco pre-migracao responde ok (nao 500)"          "$(g "d['ok']")"                                 "True"
check "7d: 3 pedidos pagos (exclui aguardando e cancelado)" "$(g "d['janelas']['7d']['overview']['pedidos']")" "3"
check "7d: receita 100+300+70 = 470"                       "$(g "float(d['janelas']['7d']['overview']['receita'])")" "470.0"
check "7d: ticket medio 470/3"                             "$(g "float(d['janelas']['7d']['overview']['ticket_medio'])")" "156.67"
check "7d: itens vendidos 2+1+1+1 = 5 (sem os do aguardando/cancelado)" "$(g "d['janelas']['7d']['overview']['itens_vendidos']")" "5"
# 50%, não 33%: o critério de pago TIRA da conta os clientes 11 (aguardando) e 12 (cancelado),
# então a base é 2 clientes (10 e 13), e só o 10 tem 2 pedidos. O denominador da recompra
# obedece ao mesmo critério do resto — se não obedecesse, daria 33% e estaria errado.
check "7d: recompra 50% (1 de 2 clientes com pedido PAGO)"  "$(g "d['janelas']['7d']['overview']['recompra_pct']")" "50"
check "fronteira: -7d ENTRA na 7d" "$(g "'SKU-C' in [m['sku'] for m in d['janelas']['7d']['mais_vendidos']]")" "True"
check "fronteira: -8d fica FORA da 7d (80 nao entrou na receita)" "$(g "float(d['janelas']['7d']['overview']['receita']) != 550.0")" "True"
check "30d inclui o de -8d: 470+80 = 550"                  "$(g "float(d['janelas']['30d']['overview']['receita'])")" "550.0"
check "sem preco gravado, receita por produto e 0 e marcada" "$(g "d['receita_estimada']['a_preco_de_hoje'] == d['receita_estimada']['linhas']")" "True"
check "mais_vendidos: SKU-A com qty 3 (2+1, sem os 9 do aguardando)" "$(python3 -c "
import json;d=json.load(open('$J'))
print(next(m['qty'] for m in d['janelas']['7d']['mais_vendidos'] if m['sku']=='SKU-A'))")" "3"
check "janela invalida -> 400" "$(curl -s -o /dev/null -w '%{http_code}' -b "PAINELSID=t153" "http://127.0.0.1:$PORT/api/loja_vendas.php?janelas=999d")" "400"
check "sem sessao -> 401"      "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/loja_vendas.php")" "401"

# Preço do MOMENTO da venda vence o preço de hoje: migra as colunas e grava um subtotal.
sqlite3 "$W/clientes.sqlite" <<SQL
ALTER TABLE pedido_itens ADD COLUMN preco_venda REAL;
ALTER TABLE pedido_itens ADD COLUMN preco_subtotal REAL;
ALTER TABLE pedido_itens ADD COLUMN produto_id INTEGER;
-- subtotal 90 com preco_venda 50 e qty 2: DE PROPÓSITO diferente de qty×unitário (100).
-- Desconto de linha existe de verdade, e sem essa diferença o teste não distingue "usou o
-- subtotal da venda" de "multiplicou quantidade por preço" — os dois davam 100.
UPDATE pedido_itens SET preco_venda=50, preco_subtotal=90 WHERE pedido_numero=1 AND sku='SKU-A';
CREATE TABLE produtos(id INTEGER PRIMARY KEY, pai_id INTEGER, nome TEXT, sku TEXT, ativo INTEGER,
  removido INTEGER NOT NULL DEFAULT 0, disponivel INTEGER, preco_cheio REAL, preco_promocional REAL,
  preco_venda REAL, estoque_quantidade INTEGER, canonical_path TEXT, data_modificacao TEXT,
  origem TEXT, updated_at TEXT);
-- Preço de HOJE bem diferente (999) para provar qual dos dois foi usado.
INSERT INTO produtos (id,pai_id,nome,sku,ativo,preco_venda) VALUES (900,NULL,'Camiseta A','SKU-A',1,999);
SQL
curl -s -b "PAINELSID=t153" "http://127.0.0.1:$PORT/api/loja_vendas.php?janelas=7d" -o "$J"
check "usa o subtotal da VENDA (90), nao qty x preco (100) nem 3x999 de hoje" "$(python3 -c "
import json;d=json.load(open('$J'))
a=next(m for m in d['janelas']['7d']['mais_vendidos'] if m['sku']=='SKU-A')
# item do pedido 1: subtotal 100 (gravado). item do pedido 2 (qty 1): sem preco -> 1x999
print(float(a['receita']))")" "1089.0"
check "linhas estimadas caiu (uma tem preco de venda)" "$(g "d['receita_estimada']['a_preco_de_hoje'] < d['receita_estimada']['linhas']")" "True"

if [ "$falhas" = 0 ]; then echo "test-loja-vendas: TODOS OS CHECKS PASSARAM"; else echo "test-loja-vendas: $falhas CHECK(S) FALHARAM"; exit 1; fi
