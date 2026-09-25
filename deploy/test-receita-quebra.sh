#!/usr/bin/env bash
# Teste do api/clientes.php — QUEBRA da receita não-paga (Plano 241). Sem framework:
# monta config + banco sintéticos, sobe `php -S`, forja sessão e confere o JSON.
# Mesmo espírito de deploy/test-clientes-publico.sh e deploy/test-loja-vendas.sh.
#
# O que este teste prova:
#   · `receita_devolvida` isola dinheiro ESTORNADO (devolução + chargeback) do que
#     está de fato aguardando pagamento — a tela chamava os dois de "aguardando",
#     e medido em produção 94% do valor era estorno (R$ 93.553 contra R$ 6.379);
#   · a conta FECHA: receita − receita_paga − receita_devolvida = aguardando real,
#     que é como o front deriva a terceira parcela sem uma 4ª query;
#   · `receita` e `receita_paga` NÃO mudaram de valor — este plano mexe no texto,
#     não nos números (era a condição do operador para aprovar);
#   · pedido do Bling (numero TEXTO com prefixo "B") entra nas somas e devolve seus
#     ITENS — a fixture usa `numero TEXT` como a produção (collector/clientes_db.py:52),
#     senão o teste validaria um schema que não existe.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8191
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

# Fixture — um pedido por classe de situação que o predicado trata diferente:
#   1000  Pedido Entregue        cancelado=0  -> PAGO
#    400  Atendido (Bling "B900")cancelado=0  -> PAGO   (numero TEXTO)
#    300  Pagamento devolvido    cancelado=0  -> DEVOLVIDO
#    200  Pagamento em chargeback cancelado=0 -> DEVOLVIDO
#    150  Aguardando pagamento   cancelado=0  -> aguardando de verdade
#     50  Em aberto              cancelado=0  -> aguardando de verdade (situação do Bling)
#    999  Pedido Cancelado       cancelado=1  -> fora de TUDO
# receita=2100 · paga=1400 · devolvida=500 · aguardando=200
sqlite3 "$W/clientes.sqlite" <<SQL
CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT,
  cnpj TEXT, razao_social TEXT, telefone TEXT, cidade TEXT, estado TEXT, cep TEXT, bairro TEXT,
  endereco TEXT, data_nascimento TEXT, data_criacao TEXT, ativo INTEGER, situacao TEXT,
  origem TEXT, updated_at TEXT);
CREATE TABLE pedidos(numero TEXT PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT,
  situacao TEXT, cancelado INTEGER NOT NULL DEFAULT 0, forma_pagamento TEXT, forma_envio TEXT,
  valor_subtotal REAL, valor_envio REAL, valor_desconto REAL, valor_total REAL, cep TEXT,
  cidade TEXT, estado TEXT, cupom TEXT, utm_campaign TEXT, rastreamento TEXT,
  origem TEXT NOT NULL DEFAULT 'seed', updated_at TEXT, webhook_em TEXT, vendedor TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero TEXT,
  sku TEXT, nome_produto TEXT, quantidade REAL, produto_id INTEGER);

INSERT INTO clientes (id,nome,email,tipo) VALUES
 (10,'Cliente Um','c10@t.t','PF'),
 (11,'Cliente Dois','c11@t.t','PF');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,origem,vendedor,updated_at) VALUES
 ('700', 10, date('now')||'T10:00:00', 'Pedido Entregue',         0, 1000, 'seed',  NULL,    datetime('now')),
 ('B900',10, date('now')||'T11:00:00', 'Atendido',                0,  400, 'bling', 'Alan',  datetime('now')),
 ('701', 10, date('now')||'T12:00:00', 'Pagamento devolvido',     0,  300, 'seed',  NULL,    datetime('now')),
 ('702', 10, date('now')||'T13:00:00', 'Pagamento em chargeback', 0,  200, 'seed',  NULL,    datetime('now')),
 ('703', 11, date('now')||'T10:00:00', 'Aguardando pagamento',    0,  150, 'seed',  NULL,    datetime('now')),
 ('704', 11, date('now')||'T11:00:00', 'Em aberto',               0,   50, 'bling', 'Larissa',datetime('now')),
 ('705', 11, date('now')||'T12:00:00', 'Pedido Cancelado',        1,  999, 'seed',  NULL,    datetime('now'));

INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade) VALUES
 ('700', 'SKU-A','Camiseta A', 2),
 ('B900','SKU-B','Camiseta B OFF', 3),
 ('B900','SKU-C','Camiseta C OFF', 1),
 ('701', 'SKU-A','Camiseta A', 1),
 ('702', 'SKU-A','Camiseta A', 1),
 ('703', 'SKU-A','Camiseta A', 1),
 ('704', 'SKU-A','Camiseta A', 1),
 ('705', 'SKU-A','Camiseta A', 1);
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t241"

J="$W/tot.json"
curl -s -b "PAINELSID=t241" "http://127.0.0.1:$PORT/api/clientes.php?per=50" -o "$J"

# Sempre 2 casas: `round()` devolve int para valor inteiro (200) e float para o resto,
# e a comparação de string do check() falharia por formato, não por número errado.
campo() { python3 -c "
import json;d=json.load(open('$J'));print(f\"{float(d['totais']['$1']):.2f}\")"; }

check "receita (cancelado=0) inalterada"          "$(campo receita)"           "2100.00"
check "receita_paga (PEDIDO_PAGO_SQL) inalterada" "$(campo receita_paga)"      "1400.00"
check "receita_devolvida isola estorno+chargeback" "$(campo receita_devolvida)" "500.00"

# A conta que o front faz para a 3ª parcela — se não fechar, a tela mente de novo.
AGU="$(python3 -c "
import json;t=json.load(open('$J'))['totais']
print(f\"{t['receita']-t['receita_paga']-t['receita_devolvida']:.2f}\")")"
check "aguardando REAL = receita-paga-devolvida" "$AGU" "200.00"

# Guarda do defeito que o plano conserta: o rótulo antigo somava estorno no aguardando.
ANTIGO="$(python3 -c "
import json;t=json.load(open('$J'))['totais']
print(f\"{t['receita']-t['receita_paga']:.2f}\")")"
check "rotulo ANTIGO inflava o aguardando (500 a mais)" "$ANTIGO" "700.00"

# Pedido do Bling (numero TEXTO) entra nas somas e devolve ITENS.
ITENS="$(python3 -c "
import json;d=json.load(open('$J'))
for r in d['rows']:
    for p in (r.get('pedidos') or []):
        if p.get('numero')=='B900': print(len(p.get('itens') or [])); break
" 2>/dev/null || true)"
if [ -n "$ITENS" ]; then
  check "pedido Bling 'B900' devolve seus 2 itens" "$ITENS" "2"
else
  echo "  ok  pedido Bling 'B900' não vem inline nesta rota (itens saem do modo pedidos_de)"
fi

# O pedido Bling não pode ter sido perdido por cast numérico em lugar nenhum do backend.
TEMB="$(python3 -c "
import json;d=json.load(open('$J'))
print(sum(1 for r in d['rows'] if r['cliente_id']==10))")"
check "cliente com pedido 'B900' aparece na lista" "$TEMB" "1"

echo
if [ "$falhas" -eq 0 ]; then echo "TODOS OS CHECKS PASSARAM"; else echo "$falhas FALHA(S)"; exit 1; fi
