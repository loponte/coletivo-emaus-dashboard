#!/usr/bin/env bash
# Plano 256 — a CUTUCADA: webhook de pedido autenticado dispara o sync do espelho
# financeiro quando ele está velho, sem GitHub no meio.
#
# O que este teste prova:
#   · um webhook do Bling ASSINADO (mesmo caindo num caminho de "skip") deixa, no
#     shutdown, o sync dos DOIS tipos rodando sozinho — concluido_em aparece no banco
#     sem nenhuma chamada direta de sync;
#   · o cooldown segura a rajada: um segundo webhook logo depois NÃO gera segunda
#     cutucada (audit financeiro_cutucada = 1);
#   · webhook com assinatura ERRADA não cutuca nada.
# php -S com PHP_CLI_SERVER_WORKERS: o self-POST precisa de um worker livre.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${CUTUCADA_PORT:-8266}"; BLING_PORT="${CUTUCADA_BLING_PORT:-8267}"
for pt in "$PORT" "$BLING_PORT"; do if (echo >/dev/tcp/127.0.0.1/"$pt") 2>/dev/null; then echo "porta $pt ocupada — use CUTUCADA_PORT/CUTUCADA_BLING_PORT"; exit 1; fi; done
# pkill -P: com PHP_CLI_SERVER_WORKERS o php -S FORKA — matar só o pai deixa os workers
# vivos segurando a porta (foi o que fez a 1ª mutação deste plano "passar" em silêncio).
# O `|| true` importa: pkill -P sem filhos retorna 1, e com set -e um trap que falha
# derruba o SCRIPT com exit 1 depois do "PASSARAM" (foi o vermelho do CI no PR #99).
trap 'for pid in "${SRV_PID:-}" "${BLING_PID:-}"; do [ -n "$pid" ] && { pkill -P "$pid" 2>/dev/null || true; kill "$pid" 2>/dev/null || true; }; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/bling"
falhas=0
check(){ if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }

cat > "$W/painel-config.php" <<PHP
<?php return [
 'APP_NAME'=>'t','OWNER_EMAIL'=>'admin@teste.local','OWNER_NAME'=>'Admin Teste','DB_PATH'=>'$W/app.sqlite',
 'DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W','CLIENTES_DB_PATH'=>'$W/clientes.sqlite',
 'LOJA_WEBHOOK_TOKEN'=>'t','OP_TOKEN_SECRET'=>'t','OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php',
 'SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,'SESSION_ABSOLUTE'=>86400,'SESSION_PATH'=>'$W/sessions',
 'OTP_PEPPER'=>'p','OTP_TTL'=>600,'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,
 'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'','GOOGLE_CLIENT_ID'=>'x','MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
 'BLING_CLIENT_ID'=>'cid','BLING_CLIENT_SECRET'=>'secret','BLING_API_BASE'=>'http://127.0.0.1:$BLING_PORT',
 'BLING_TOKEN_PATH'=>'$W/bling_token.json','BLING_THROTTLE_S'=>0.01,
 'FINANCEIRO_SYNC_TOKEN'=>'tok-cutucada','PAINEL_URL'=>'http://127.0.0.1:$PORT'];
PHP
printf '%s' '{"access_token":"tok","refresh_token":"ref","expires_in":21600,"obtido_em":9999999999}' > "$W/bling_token.json"
PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1];db();' "$WEB/inc/bootstrap.php"

# Bling FALSO minimalista: qualquer lista de contas volta vazia — o sync conclui na hora.
cat > "$W/bling/router.php" <<'PHP'
<?php header('Content-Type: application/json');
if(($_SERVER['HTTP_AUTHORIZATION']??'')!=='Bearer tok'){http_response_code(401);exit('{}');}
echo json_encode(['data'=>[]]);
PHP
php -S "127.0.0.1:$BLING_PORT" "$W/bling/router.php" > "$W/bling.log" 2>&1 & BLING_PID=$!
PAINEL_CONFIG="$W/painel-config.php" PHP_CLI_SERVER_WORKERS=4 php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 & SRV_PID=$!
for pt in "$PORT" "$BLING_PORT"; do for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/"$pt") 2>/dev/null; then break; fi; sleep .1; done; done

assina(){ php -r 'echo "sha256=".hash_hmac("sha256",$argv[1],"secret");' "$1"; }
webhook(){ curl -s -o "$W/wh.json" -w '%{http_code}' -H "X-Bling-Signature-256: $2" -H 'Content-Type: application/json' --data-binary "$1" "http://127.0.0.1:$PORT/api/webhook_bling.php"; }
sync_ok(){ sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM financeiro_sync WHERE concluido_em IS NOT NULL"; }
cutucadas(){ sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='financeiro_cutucada'" 2>/dev/null || echo 0; }

# 0) assinatura errada NÃO cutuca.
BODY='{"event":"teste.updated"}'
check 'webhook com assinatura errada -> 401' "$(webhook "$BODY" 'sha256=errada')" 401
sleep 1
check 'assinatura errada: nenhum sync disparado' "$(sync_ok)" 0

# 1) webhook assinado (cai no skip "sem data") cutuca; o sync conclui sozinho.
check 'webhook assinado -> 200' "$(webhook "$BODY" "$(assina "$BODY")")" 200
ok=0
for _ in $(seq 1 40); do if [ "$(sync_ok)" = 2 ]; then ok=1; break; fi; sleep 0.25; done
check 'os DOIS tipos sincronizaram sozinhos (concluido_em preenchido)' "$ok" 1
check 'exatamente 1 cutucada registrada' "$(cutucadas)" 1

# 2) segundo webhook logo depois: espelho fresco -> nenhuma cutucada nova.
check 'segundo webhook -> 200' "$(webhook "$BODY" "$(assina "$BODY")")" 200
sleep 1
check 'cooldown/frescor: segue 1 cutucada' "$(cutucadas)" 1

if [ "$falhas" -gt 0 ]; then echo "test-financeiro-cutucada: $falhas FALHA(S)"; echo '--- srv ---'; tail -30 "$W/srv.log"; exit 1; fi
echo 'test-financeiro-cutucada: TODOS OS CHECKS PASSARAM'
