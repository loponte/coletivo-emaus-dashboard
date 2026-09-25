#!/usr/bin/env bash
# Teste do api/data.php (Plano 190): o snapshot `loja.json` carrega PII (pedidos com
# nome/e-mail/CEP, clientes com nome/total gasto) que nenhuma tela viva lê — só
# `produtos_index`. Este teste prova que `?f=loja` poda os blocos de cliente ANTES de
# sair pela rede, para TODOS os papéis, e que os outros arquivos (`?f=dashboard`)
# continuam saindo crus. Sem framework: monta um config + um `loja.json` sintéticos,
# sobe `php -S`, forja sessão — mesmo espírito do test-loja-vendas.sh.
#
# O CASO QUE DEFINE O PLANO: a ausência do e-mail marcado na resposta. Um teste que só
# conferisse as CHAVES passaria se o e-mail estivesse aninhado em outro bloco.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8172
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

# Fixture de loja.json: os 3 blocos de PII que devem ser podados, mais os blocos que a
# Gestão realmente lê (produtos_index) e mais alguns campos "resto" sem PII
# (estoque, windows) que devem SEGUIR saindo.
cat > "$W/data/loja.json" <<'JSON'
{
  "pedidos": [{"numero": 1, "cliente_nome": "Fulano de Tal", "email": "pii@teste.invalido", "cep": "12345-000"}],
  "clientes": [{"nome_completo": "Fulano da Silva", "total_gasto": 100}],
  "clientes_inativos": [{"nome_completo": "Beltrano Inativo"}],
  "produtos_index": [{"sku": "SKU-MARCA-TESTE", "nome": "Produto Teste"}],
  "produtos_index_fonte": {"fonte": "test", "generated_at": "2026-08-06"},
  "estoque": {"algum": "dado"},
  "windows": {"7d": {}},
  "status": "ok"
}
JSON

# ?f=dashboard não pode ser tocado pela poda: continua saindo cru (readfile), byte a
# byte. Marca um campo "pedidos" aqui também — DE PROPÓSITO — para provar que a poda é
# exclusiva do caso `loja` (se vazasse para outros arquivos, este marcador sumiria).
cat > "$W/data/dashboard.json" <<'JSON'
{"marker": "DASHBOARD_CRU_9182", "pedidos": ["nao deve ser tocado aqui"]}
JSON

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2
# Dispara o db_migrate (via audit() dentro do webhook, no caminho de token rejeitado) para
# o app.sqlite ganhar a tabela `users` com o dono semeado como admin — mesmo truque do
# test-loja-vendas.sh.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t190"

J="$W/out.json"
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$J" "$1"; }

# 1) sem sessão -> 401
check "f=loja sem sessao -> 401" \
  "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/data.php?f=loja")" "401"

# 2) com sessão (admin está em ACCESS['loja']) -> 200
code="$(curl -s -w '%{http_code}' -o "$J" -b "PAINELSID=t190" "http://127.0.0.1:$PORT/api/data.php?f=loja")"
check "f=loja com sessao -> 200" "$code" "200"

# 3) O CHECK CENTRAL: o e-mail marcado NÃO pode aparecer na resposta, em bloco nenhum.
if grep -q "pii@teste.invalido" "$J"; then
  echo "  FALHA  resposta contem pii@teste.invalido"; falhas=$((falhas+1))
else
  echo "  ok  resposta nao contem pii@teste.invalido"
fi

# 4) as chaves de PII somem
check "chave 'pedidos' removida"           "$(g "'pedidos' in d")"           "False"
check "chave 'clientes' removida"          "$(g "'clientes' in d")"          "False"
check "chave 'clientes_inativos' removida" "$(g "'clientes_inativos' in d")" "False"

# 5) produtos_index sobrevive com o item da fixture (a Gestão não pode quebrar)
check "produtos_index preservado (sku da fixture)" \
  "$(g "d['produtos_index'][0]['sku']")" "SKU-MARCA-TESTE"

# 6) blocos sem PII seguem servidos
check "estoque preservado" "$(g "'estoque' in d")" "True"
check "windows preservado" "$(g "'windows' in d")" "True"

# 7) ?f=dashboard continua cru (sem poda) — byte a byte igual ao arquivo fonte
curl -s -b "PAINELSID=t190" "http://127.0.0.1:$PORT/api/data.php?f=dashboard" -o "$W/out-dash.json"
if diff -q "$W/data/dashboard.json" "$W/out-dash.json" > /dev/null; then
  echo "  ok  f=dashboard sai identico ao arquivo (sem poda)"
else
  echo "  FALHA  f=dashboard NAO saiu identico ao arquivo fonte"; falhas=$((falhas+1))
fi

# 8) loja.json corrompido -> 500, e NÃO despeja o arquivo cru (readfile de fallback
#    vazaria o conteúdo não-JSON direto pro cliente).
printf '{ isto nao e JSON valido MARCA_CORROMPIDA_7719' > "$W/data/loja.json"
code="$(curl -s -w '%{http_code}' -o "$W/out-corrompido.json" -b "PAINELSID=t190" "http://127.0.0.1:$PORT/api/data.php?f=loja")"
check "loja.json corrompido -> 500" "$code" "500"
if grep -q "MARCA_CORROMPIDA_7719" "$W/out-corrompido.json"; then
  echo "  FALHA  o arquivo corrompido foi despejado cru na resposta"; falhas=$((falhas+1))
else
  echo "  ok  arquivo corrompido nao foi despejado na resposta"
fi

# PROVA POR MUTAÇÃO (à mão, fora do CI):
#   comente o bloco `if ($f === 'loja')` em web/api/data.php.
#   O check "resposta nao contem pii@teste.invalido" TEM de falhar.
# Se ficar verde, o teste está lendo a resposta errada.

if [ "$falhas" = 0 ]; then echo "test-data-recorte: TODOS OS CHECKS PASSARAM"; else echo "test-data-recorte: $falhas CHECK(S) FALHARAM"; exit 1; fi
