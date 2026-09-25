#!/usr/bin/env bash
# Teste do api/clientes.php — o `total` da paginação (Plano 243). Sem framework: monta
# config + banco sintéticos, sobe `php -S`, forja sessão e confere o JSON.
#
# O que mudou e por que precisa de teste: o COUNT deixou de ser um statement próprio e
# passou a viajar junto das linhas via `COUNT(*) OVER()`, poupando uma varredura completa
# dos CTEs por request (~150 ms). Total errado não quebra a tela — quebra o PAGINADOR,
# que é pior: some silenciosamente com clientes que existem.
#
# O que este teste prova:
#   · o total é o mesmo em TODAS as páginas (não é a contagem da página);
#   · página ALÉM DO FIM devolve o total real, não 0 — o caso que o `COUNT(*) OVER()`
#     sozinho erraria, porque sem linha não há de onde ler a contagem, e responder 0
#     apagaria o paginador e prenderia o operador numa tela vazia;
#   · filtro que não acha ninguém devolve 0 de verdade (o outro sentido de "0 linhas");
#   · o total respeita FILTRO (busca), não conta a base inteira;
#   · a coluna interna `_total_filtro` NÃO vaza para o front.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8203
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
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
  'GOOGLE_CLIENT_ID'=>'x',
  'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP

# 7 clientes com pedido (entram na lista) + 1 sem pedido.
sqlite3 "$W/clientes.sqlite" <<'SQL'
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
 (1,'Ana Alpha','a@t.t','PF'),(2,'Bruno Beta','b@t.t','PF'),(3,'Carla Gama','c@t.t','PF'),
 (4,'Diego Delta','d@t.t','PF'),(5,'Elena Epsilon','e@t.t','PF'),(6,'Fabio Zeta','f@t.t','PF'),
 (7,'Gina Eta','g@t.t','PF'),(8,'Sem Pedido','h@t.t','PF');

INSERT INTO pedidos (numero,cliente_id,data_criacao,situacao,cancelado,valor_total,updated_at)
SELECT 'P'||id, id, date('now')||'T10:00:00','Pedido Entregue',0, 100.0*id, datetime('now')
FROM clientes WHERE id <= 7;

INSERT INTO pedido_itens (pedido_numero,sku,nome_produto,quantidade)
SELECT numero,'SKU-A','Camiseta',1 FROM pedidos;
SQL

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t243"

pega() { # url -> campo
  curl -s -b "PAINELSID=t243" "http://127.0.0.1:$PORT/api/clientes.php$1" -o "$W/r.json"
  python3 -c "
import json;d=json.load(open('$W/r.json'));print(d.get('$2'))"
}
nrows() {
  curl -s -b "PAINELSID=t243" "http://127.0.0.1:$PORT/api/clientes.php$1" -o "$W/r.json"
  python3 -c "
import json;print(len(json.load(open('$W/r.json'))['rows']))"
}

# São 8 clientes na lista, não 7: a listagem padrão NÃO exige ter comprado — o cliente
# sem pedido aparece com zeros. (Descoberto ao rodar este teste pela primeira vez: a
# expectativa de 7 estava errada, o código estava certo.)
# per=3 -> páginas 1,2,3 (3+3+2) e a 4 é além do fim.
# Plano 247: as quatro linhas acima preservam a regra antiga. Agora a listagem exige
# compra válida; o cliente 8 fica em Leads. São 7: páginas 1,2,3 (3+3+1).
check "pagina 1: total = 7 (Plano 247)"       "$(pega '?per=3&page=1' total)" "7"
check "pagina 1 traz 3 linhas"              "$(nrows '?per=3&page=1')"      "3"
check "pagina 2: MESMO total (nao 3)"       "$(pega '?per=3&page=2' total)" "7"
check "pagina 3: MESMO total (nao 1)"       "$(pega '?per=3&page=3' total)" "7"
check "pagina 3 traz 1 linha"               "$(nrows '?per=3&page=3')"      "1"

# O CASO CRÍTICO: página além do fim. Sem linha não há de onde ler COUNT(*) OVER(),
# e responder 0 apagaria o paginador — é o fallback que salva.
check "pagina 4 (alem do fim) traz 0 linhas" "$(nrows '?per=3&page=4')"     "0"
check "pagina 4 devolve total 7, NAO 0"      "$(pega '?per=3&page=4' total)" "7"

# O outro sentido de "0 linhas": filtro que realmente não acha ninguém.
check "busca sem resultado: total 0"         "$(pega '?busca=ZZZINEXISTENTE' total)" "0"
check "busca sem resultado: 0 linhas"        "$(nrows '?busca=ZZZINEXISTENTE')"      "0"

# Total respeita FILTRO, não conta a base inteira.
check "busca por 'Ana': total 1"             "$(pega '?busca=Ana' total)"   "1"

# A coluna interna não pode vazar pro front.
VAZOU="$(curl -s -b "PAINELSID=t243" "http://127.0.0.1:$PORT/api/clientes.php?per=3" \
  | python3 -c "
import json,sys;d=json.load(sys.stdin)
print('SIM' if any('_total_filtro' in r for r in d['rows']) else 'nao')")"
check "coluna interna _total_filtro nao vaza" "$VAZOU" "nao"

echo
if [ "$falhas" -eq 0 ]; then echo "test-count-janela: TODOS OS CHECKS PASSARAM"; else echo "$falhas FALHA(S)"; exit 1; fi
