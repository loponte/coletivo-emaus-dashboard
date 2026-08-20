#!/usr/bin/env bash
# Teste da v2 do api/bot_cliente.php (lote 197-202 do bot, autorização de PII do operador em
# 20/08/2026): além de primeiro_nome e dias_sem_comprar, a rota devolve `comprou` (<=3 peças
# {nome,tamanho} de pedidos não cancelados) e `chamado_por` ({vendedor,dias}|null) — e NADA mais.
# O assert que importa é o das CHAVES: a lista exata do JSON, comparada com a allowlist.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8191
trap 'kill "${SRV_PID:-0}" 2>/dev/null || true; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }

cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'t@t.t','OWNER_NAME'=>'t',
  'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
  'CLIENTES_DB_PATH'=>'$W/clientes.sqlite','LOJA_WEBHOOK_TOKEN'=>'t',
  'OP_TOKEN_SECRET'=>'t','OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php',
  'SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,'SESSION_ABSOLUTE'=>86400,
  'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,'OTP_MAX_ATTEMPTS'=>5,
  'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'',
  'GOOGLE_CLIENT_ID'=>'x','BOT_API_TOKEN'=>'segredo-de-teste',
  'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP

# Fixtures (SINTÉTICAS). Telefones 5511 9 0001-xxxx viram chave "11" + "90001xxxx"[-8].
#   60 Ana   — 4 pedidos: 3 entregues (5 itens: 1 repetido, 1 sem tamanho válido, 1 além do teto) + 1 CANCELADO
#   61 Bruno — nunca comprou, mas a Lari já chamou
#   62 Caio  — comprou 1 vez, ninguém chamou
#   63 Dora  — nunca comprou; contato casa só pelo telefone (cliente_id divergente)
sqlite3 "$W/clientes.sqlite" <<SQL
CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT, cnpj TEXT,
  razao_social TEXT, telefone TEXT, cidade TEXT, estado TEXT, cep TEXT, bairro TEXT, endereco TEXT,
  data_nascimento TEXT, data_criacao TEXT, ativo INTEGER, situacao TEXT, origem TEXT, updated_at TEXT);
CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT, situacao TEXT,
  cancelado INTEGER, forma_pagamento TEXT, forma_envio TEXT, valor_subtotal REAL, valor_envio REAL,
  valor_desconto REAL, valor_total REAL, cep TEXT, cidade TEXT, estado TEXT, cupom TEXT,
  utm_campaign TEXT, rastreamento TEXT, origem TEXT, vendedor TEXT, updated_at TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero INTEGER, sku TEXT,
  nome_produto TEXT, quantidade REAL, preco_venda REAL, preco_subtotal REAL, produto_id INTEGER);
INSERT INTO clientes(id,nome,telefone) VALUES
  (60,'Ana Souza','(11) 90001-0060'),(61,'Bruno Lima','11 90001-0061'),(62,'Caio Reis','+55 11 90001-0062'),
  (63,'Dora Nunes','(11) 90001-0063');
INSERT INTO pedidos(numero,cliente_id,data_criacao,cancelado) VALUES
  (601,60,'2026-08-01',0),(602,60,'2026-07-01',0),(603,60,'2026-06-01',0),(604,60,'2026-08-10',1),
  (621,62,'2026-05-05',0);
INSERT INTO pedido_itens(pedido_numero,sku,nome_produto) VALUES
  (601,'AAA11-m','CAMISETA OVERSIZED TETELESTAI Tamanho:M'),
  (601,'BBB22-gg','MOLETOM OVERSIZED METANOIA tamanho GG'),
  (602,'AAA11-g','CAMISETA OVERSIZED TETELESTAI Tamanho:G'),          -- repetida: dedupe por nome
  (602,'DDD44-xx','GORRO CANELADO PRETO'),                             -- tamanho fora da grade -> null
  (603,'CCC33-10','CAMISETA INFANTIL LIMITS tamanho 10'),              -- 4º distinto: fica fora pelo teto de 3
  (604,'EEE55-p','JAQUETA CANCELADA Tamanho:P'),                       -- pedido CANCELADO: não entra
  (621,'FFF66-m','CAMISETA OVERSIZED REVIVAL Tamanho:M');
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!; sleep 2
get() { curl -s -H "Authorization: Bearer segredo-de-teste" "http://127.0.0.1:$PORT/api/bot_cliente.php?telefone=$1"; }
# 1ª chamada: cria o app.sqlite (db_migrate) — e aí o contato da Lari pode ser inserido
get 5511900010062 >/dev/null
sqlite3 "$W/app.sqlite" "INSERT INTO contatos_whatsapp(cliente_id,cliente_nome,telefone,tela,vendedor_uid,vendedor_nome,criado_em)
  VALUES ('61','Bruno Lima','11900010061','sugestoes','u1','Larissa Cardozo','$(date -u -v-3d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d '3 days ago' +%Y-%m-%dT%H:%M:%SZ)'),
         ('999','Dora Nunes','11900010063','sugestoes','u2','Allan Pereira','$(date -u -v-1d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d '1 day ago' +%Y-%m-%dT%H:%M:%SZ)')"

py() { python3 -c "import json,sys; d=json.loads(sys.argv[1]); $2" "$1"; }

J60="$(get 5511900010060)"
check "60: chaves EXATAS do JSON (a allowlist de PII)" "$(py "$J60" 'print(sorted(d.keys()))')" \
  "['chamado_por', 'comprou', 'dias_sem_comprar', 'encontrado', 'primeiro_nome']"
check "60: primeiro nome só" "$(py "$J60" 'print(d["primeiro_nome"])')" "Ana"
check "60: comprou tem 3 (5 itens: 1 repetido, 1 cancelado fora, 1 além do teto)" "$(py "$J60" 'print(len(d["comprou"]))')" "3"
check "60: mais recente primeiro, sem o sufixo de tamanho" "$(py "$J60" 'print(d["comprou"][0]["nome"])')" "CAMISETA OVERSIZED TETELESTAI"
check "60: tamanho vem do SKU, minúsculo; fora da grade vira null" "$(py "$J60" 'print([c["tamanho"] for c in d["comprou"]])')" "['m', 'gg', None]"
check "60: LIMITS (4º distinto) fica fora pelo teto; CANCELADA não entra" "$(py "$J60" 'n=" ".join(c["nome"] for c in d["comprou"]); print("LIMITS" in n, "CANCELADA" in n)')" "False False"
check "60: cada item só tem nome e tamanho" "$(py "$J60" 'print(sorted(set(k for c in d["comprou"] for k in c)))')" "['nome', 'tamanho']"
check "60: ninguém chamou" "$(py "$J60" 'print(d["chamado_por"])')" "None"

J61="$(get 5511900010061)"
check "61: sem compra -> comprou vazio" "$(py "$J61" 'print(d["comprou"])')" "[]"
check "61: a Lari chamou há 3 dias (primeiro nome, dias inteiro)" "$(py "$J61" 'c=d["chamado_por"]; print(c["vendedor"], c["dias"], sorted(c.keys()))')" "Larissa 3 ['dias', 'vendedor']"

J62="$(get 5511900010062)"
check "62: 1 compra, tamanho m, ninguém chamou" "$(py "$J62" 'print(len(d["comprou"]), d["comprou"][0]["tamanho"], d["chamado_por"])')" "1 m None"

J63="$(get 5511900010063)"
check "63: telefone casa sozinho com cliente_id divergente" "$(py "$J63" 'c=d["chamado_por"]; print(c["vendedor"], c["dias"])')" "Allan 1"

J99="$(get 5511900019999)"
check "não achou: forma uniforme, sem campo novo" "$(py "$J99" 'print(sorted(d.keys()))')" "['encontrado']"
check "sem token -> 401" "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/bot_cliente.php?telefone=5511900010060")" "401"

echo "falhas=$falhas"; [ "$falhas" -eq 0 ]
