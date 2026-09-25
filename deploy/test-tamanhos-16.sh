#!/usr/bin/env bash
# Teste do Plano 208: o infantil ganha o tamanho 16 (8 colunas contra 7 do adulto), e
# a lista de tamanhos passa a morar só em web/inc/tamanhos.php. Sem framework: monta
# config e app.sqlite sintéticos, sobe `php -S`, e bate em DOIS endpoints com
# autenticações diferentes — mesmo espírito de deploy/test-op-qr.sh e
# deploy/test-metas-config.sh:
#   - api/op.php    → público, autorizado só pelo token HMAC do QR (op_token_ok).
#   - api/ficha.php → precisa de sessão (admin/analítico) + CSRF.
#
# Cobre: o infantil devolve 8 rótulos terminando em "16" e o adulto continua com 7
# (casos 1-2); o ajuste manual no 8º tamanho GRAVA em vez de sumir em silêncio, e é
# recusado numa ficha adulto (casos 3-4); a meta da ficha soma a coluna 7 (caso 5); o
# balde -1 ("Total (QR)") continua aceito (caso 6); o QR aceita 8 células no infantil e
# 7 no adulto — inclusive o celular com cache velho mandando 7 numa ficha infantil
# (casos 7-9); um índice fora da faixa é recusado mesmo quando a CONTAGEM de itens é
# baixa (caso 10, a validação de chave que não existia antes); e um ajuste inválido não
# grava NADA — nem os índices que seriam válidos sozinhos (caso 11, sem gravação
# parcial).
#
# PROVA POR MUTAÇÃO (à mão, fora do CI — ver plans/208-…md, passo 6):
#  1) reverta o passo 4.3 (tire o laço de pré-validação de api/ficha.php e volte o teto
#     literal `$c > 6` dentro do laço que grava)             → casos 3 e 11 TÊM de falhar.
#  2) reverta o passo 2.8 (troque a checagem por `count($qtds) !== 7` em api/op.php)
#                                                              → caso 7 TEM de falhar.
#  3) reverta o passo 2.5 (`for ($c = 0; $c < 7; $c++)` em op_meta())
#                                                              → caso 5 TEM de falhar.
#  4) reverta o passo 2.9 (remova a validação da CHAVE de $qtds em api/op.php)
#                                                              → caso 10 TEM de falhar.
# Desfaça cada reversão antes da próxima. Um teste que passa verde nos dois estados
# não está provando nada.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8208
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

total=0; falhas=0
check() { # descricao, got, esperado
  total=$((total+1))
  if [ "$2" = "$3" ]; then echo "ok: $1"; else echo "FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi
}
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }

SECRET="segredo-de-teste-208"
cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'t@t.t','OWNER_NAME'=>'t',
  'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
  'CLIENTES_DB_PATH'=>'$W/clientes.sqlite','LOJA_WEBHOOK_TOKEN'=>'t',
  'OP_TOKEN_SECRET'=>'$SECRET','OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php',
  'SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,'SESSION_ABSOLUTE'=>86400,
  'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,'OTP_MAX_ATTEMPTS'=>5,
  'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'',
  'GOOGLE_CLIENT_ID'=>'x',
  'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2

BASE="http://127.0.0.1:$PORT"
J="$W/out.json"

# Mesmo cálculo do servidor (op_token_ok): substr(hash_hmac('sha256', $id, $secret), 0, 20).
tok() { php -r 'echo substr(hash_hmac("sha256", $argv[1], $argv[2]), 0, 20);' "$1" "$SECRET"; }

# Dispara o db_migrate (cria fichas/producao_apontamentos/users, semeia o owner admin):
# o audit() do webhook chama db() antes de validar o token — mesmo truque de
# deploy/test-processos-colunas.sh e deploy/test-metas-config.sh.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "$BASE/api/webhook_loja_produto.php"
UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin' LIMIT 1")"

CSRF="csrf-plano208"
NOW="$(date +%s)"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:%s:"%s";' "$UID_ADMIN" "$NOW" "$NOW" "${#CSRF}" "$CSRF" \
  > "$W/sessions/sess_t208"
CK="PAINELSID=t208"

# ---- fichas sinteticas ----
# INF: modelo infantil, com grade de 8 colunas (prova o caso 5 — a meta soma a coluna 7).
# ADU: modelo adulto (continua com 7).
sqlite3 "$W/app.sqlite" <<SQL
INSERT INTO fichas (id, cliente, nome, ref, payload, processo, status) VALUES
 ('INF', 'Cliente Infantil', 'Ficha Infantil', 'REF-INF',
  '{"modelo":"infantil","grade":[[1,1,1,1,1,1,1,1]]}', '{}', 'aberta'),
 ('ADU', 'Cliente Adulto',   'Ficha Adulto',   'REF-ADU',
  '{"modelo":"adulto"}', '{}', 'aberta');
SQL

TINF="$(tok INF)"; TADU="$(tok ADU)"

# helpers de POST -------------------------------------------------------------------
# ajustar: api/ficha.php (sessao admin + csrf)
ajustar() { # id, etapa, ajustes(json) -> deixa resposta em $J, http code em $CODE
  CODE=$(curl -s -o "$J" -w '%{http_code}' -X POST -b "$CK" -H 'Content-Type: application/json' \
    -d '{"action":"ajustar","csrf":"'"$CSRF"'","id":"'"$1"'","etapa":"'"$2"'","ajustes":'"$3"'}' \
    "$BASE/api/ficha.php")
}
# apontar: api/op.php (token HMAC do QR, publico)
apontar() { # id, token, etapa, qtds(json) -> deixa resposta em $J, http code em $CODE
  CODE=$(curl -s -o "$J" -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
    -d '{"action":"apontar","id":"'"$1"'","t":"'"$2"'","etapa":"'"$3"'","encarregado":"Fulano da Silva","linha":0,"qtds":'"$4"'}' \
    "$BASE/api/op.php")
}
qtd() { sqlite3 "$W/app.sqlite" "SELECT COALESCE(SUM(qtd),0) FROM producao_apontamentos WHERE ficha_id='$1' AND etapa='$2' AND tamanho=$3"; }
cnt() { sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM producao_apontamentos WHERE ficha_id='$1' AND etapa='$2' AND tamanho=$3"; }

# ==== 1-2-5: GET info ================================================================
curl -s "$BASE/api/op.php?action=info&id=INF&t=$TINF" -o "$J"
check "1: infantil devolve 8 rotulos" "$(g "$J" "len(d['op']['tamanhos'])")" "8"
check "1: infantil termina em 16"     "$(g "$J" "d['op']['tamanhos'][-1]")" "16"
check "5: meta da ficha infantil soma a coluna 7 (total=8)" "$(g "$J" "d['op']['meta']['total']")" "8"

curl -s "$BASE/api/op.php?action=info&id=ADU&t=$TADU" -o "$J"
check "2: adulto continua com 7 tamanhos" "$(g "$J" "len(d['op']['tamanhos'])")" "7"

# ==== 3: ajuste no indice 7 GRAVA (defeito principal) ===============================
ajustar INF corte '{"7":5}'
check "3: ajuste idx7 infantil -> HTTP 200" "$CODE" "200"
check "3: ajuste idx7 infantil -> aplicados=1" "$(g "$J" "d['aplicados']")" "1"
check "3: ajuste idx7 infantil -> gravou tamanho=7 qtd=5" "$(qtd INF corte 7)" "5"

# ==== 4: indice 7 em ficha ADULTO e recusado ========================================
ajustar ADU corte '{"7":5}'
check "4: ajuste idx7 adulto -> HTTP 422" "$CODE" "422"
check "4: ajuste idx7 adulto -> ok:false" "$(g "$J" "d['ok']")" "False"

# ==== 6: o balde -1 continua aceito ==================================================
ajustar INF estamparia '{"-1":3}'
check "6: ajuste no balde -1 -> aplicados=1" "$(g "$J" "d['aplicados']")" "1"

# ==== 7: QR infantil com 8 celulas e aceito =========================================
apontar INF "$TINF" costura '[0,0,0,0,0,0,0,2]'
check "7: apontar 8 celulas em ficha infantil -> ok:true" "$(g "$J" "d['ok']")" "True"
check "7: apontar 8 celulas em ficha infantil -> gravou tamanho=7 qtd=2" "$(qtd INF costura 7)" "2"

# ==== 8: QR com 7 celulas em ficha ADULTO e aceito ==================================
apontar ADU "$TADU" estamparia '[0,0,1,0,0,0,0]'
check "8: apontar 7 celulas em ficha adulto -> ok:true" "$(g "$J" "d['ok']")" "True"

# ==== 8b: QR com 7 celulas em ficha INFANTIL (cache velho) e aceito ================
apontar INF "$TINF" arremate '[0,0,1,0,0,0,0]'
check "8b: apontar 7 celulas em ficha infantil (cache velho) -> ok:true" "$(g "$J" "d['ok']")" "True"

# ==== 9: 8 celulas em ficha ADULTO e recusado =======================================
apontar ADU "$TADU" costura '[0,0,0,0,0,0,0,1]'
check "9: apontar 8 celulas em ficha adulto -> HTTP 422" "$CODE" "422"

# ==== 10: indice fora da faixa e recusado mesmo com count baixo ====================
apontar ADU "$TADU" arremate '{"7":2}'
check "10: apontar {7:2} (1 item) em ficha adulto -> HTTP 422" "$CODE" "422"

# ==== 11: ajuste invalido nao grava nada (sem gravacao parcial) ====================
ANTES="$(cnt INF estoque 0)"
ajustar INF estoque '{"0":5,"99":1}'
DEPOIS="$(cnt INF estoque 0)"
check "11: ajuste com indice fora da faixa -> HTTP 422" "$CODE" "422"
check "11: ajuste invalido nao grava nada (tamanho=0 continua no valor de antes)" "$DEPOIS" "$ANTES"

if [ "$falhas" -eq 0 ]; then
  echo "OK: $total/$total"
else
  echo "FALHOU: $falhas de $total checks"
  exit 1
fi
