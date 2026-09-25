#!/usr/bin/env bash
# Plano 268: páginas próprias de Processos, permissões e espelho do backend.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DIR/.." && pwd)"
WEB="$ROOT/web"
W="$(mktemp -d)"; PORT=8228
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; wait 2>/dev/null || true; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

total=0; falhas=0
check() {
  total=$((total+1))
  if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi
}
tem() { grep -Fq "$2" "$1" && echo sim || echo nao; }
nao_tem() { grep -Fq "$2" "$1" && echo nao || echo sim; }
conta() { grep -c "$1" "$2" 2>/dev/null || true; }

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

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 40); do curl -s "http://127.0.0.1:$PORT/login.php" >/dev/null 2>&1 && break; sleep 0.1; done

# A auditoria dispara a migração real antes de rejeitar o token do webhook.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin' AND active=1 LIMIT 1")"
NOW="$(date +%s)"; CSRF="tttttttt"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:8:"tttttttt";' "$UID_ADMIN" "$NOW" "$NOW" > "$W/sessions/sess_t268"

get_page() {
  local pagina="$1" saida="$2" cookie="${3:-PAINELSID=t268}"
  curl -sS -b "$cookie" -o "$saida" -w '%{http_code}' "http://127.0.0.1:$PORT/$pagina.php"
}

echo "== páginas"
CODE="$(get_page producao "$W/producao.html")"
check "producao.php -> 200" "$CODE" "200"
for id in prod-pane procnav saved-search proc-voltar modal-etapa; do check "producao tem #$id" "$(tem "$W/producao.html" "id=\"$id\"")" sim; done
check "producao sem #topnav" "$(nao_tem "$W/producao.html" 'id="topnav"')" sim
check "producao sem #sheet" "$(nao_tem "$W/producao.html" 'id="sheet"')" sim

CODE="$(get_page ficha "$W/ficha.html")"
check "ficha.php -> 200" "$CODE" "200"
check "ficha tem #sheet" "$(tem "$W/ficha.html" 'id="sheet"')" sim
check "ficha tem #saved-search" "$(tem "$W/ficha.html" 'id="saved-search"')" sim
for id in prod-pane mode-prod modal-etapa; do check "ficha sem #$id" "$(nao_tem "$W/ficha.html" "id=\"$id\"")" sim; done

CODE="$(get_page painel "$W/painel.html")"
check "painel.php -> 200" "$CODE" "200"
for trecho in 'Painel · Ficha técnica' 'id="modal-proc"' 'id="modal-ajuste"' 'id="procnav"'; do check "painel contém $trecho" "$(tem "$W/painel.html" "$trecho")" sim; done
check "painel sem #topnav" "$(nao_tem "$W/painel.html" 'id="topnav"')" sim

sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('midia@t.t','Mídia','midia',1)"
UID_MIDIA="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='midia@t.t'")"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_MIDIA" "$NOW" "$NOW" > "$W/sessions/sess_t268m"
CODE="$(get_page producao "$W/producao-midia.html" 'PAINELSID=t268m')"
check "papel midia recebe 403 em producao.php" "$CODE" "403"

echo "== guardas estáticas"
check "app-painel sem pointer-events-none" "$(conta 'pointer-events-none' "$WEB/app-painel.js")" "0"
N="$(conta 'function bindProdCards' "$WEB/app-ficha.js")"; check "app-ficha tem bindProdCards" "$([ "$N" -ge 1 ] && echo sim || echo nao)" sim
N="$(conta 'onProdChanged' "$WEB/app-ficha.js")"; check "app-ficha tem onProdChanged" "$([ "$N" -ge 1 ] && echo sim || echo nao)" sim
N="$(conta 'onProdChanged' "$WEB/app-painel.js")"; check "app-painel tem onProdChanged" "$([ "$N" -ge 1 ] && echo sim || echo nao)" sim
check "app-ficha sem setMode" "$(conta 'setMode' "$WEB/app-ficha.js")" "0"
N="$(conta 'saved-item' "$WEB/theme.css")"; check "theme.css tem saved-item" "$([ "$N" -ge 1 ] && echo sim || echo nao)" sim

echo "== espelho do backend"
SAVE="$(curl -sS -b 'PAINELSID=t268' -H 'Content-Type: application/json' -d \
  '{"action":"save","csrf":"tttttttt","prioridade":3,"payload":{"brand":"emaus","modelo":"adulto","prioridade":3,"vals":{"cliente":"Cliente Espelho","nome":"Ficha 268","ref":"P268"},"checks":{},"grade":[[7],[null]],"images":{},"cores":[]}}' \
  "http://127.0.0.1:$PORT/api/ficha.php")"
FID="$(php -r '$j=json_decode($argv[1],true); echo $j["id"]??"";' "$SAVE")"
check "salvar ficha devolve id" "$([ -n "$FID" ] && echo sim || echo nao)" sim
PROC="$(curl -sS -b 'PAINELSID=t268' -H 'Content-Type: application/json' -d \
  "{\"action\":\"processo\",\"csrf\":\"$CSRF\",\"id\":\"$FID\",\"etapa\":\"corte\",\"done\":true}" \
  "http://127.0.0.1:$PORT/api/ficha.php")"
check "action=processo marca corte" "$(php -r '$j=json_decode($argv[1],true); echo !empty($j["processo"]["corte"]["done"])?"sim":"nao";' "$PROC")" sim

# O card do popup usa a mesma action=ajustar; 3 peças na etapa atual tornam o espelho mensurável.
curl -sS -b 'PAINELSID=t268' -H 'Content-Type: application/json' -d \
  "{\"action\":\"ajustar\",\"csrf\":\"$CSRF\",\"id\":\"$FID\",\"etapa\":\"estamparia\",\"ajustes\":{\"0\":3},\"obs\":\"Plano 268\"}" \
  "http://127.0.0.1:$PORT/api/ficha.php" > "$W/ajuste.json"
curl -sS -b 'PAINELSID=t268' "http://127.0.0.1:$PORT/api/producao.php?resumo=1" > "$W/resumo.json"
curl -sS -b 'PAINELSID=t268' "http://127.0.0.1:$PORT/api/ficha.php?action=list" > "$W/lista.json"
FEITO_ABERTOS="$(php -r '$j=json_decode(file_get_contents($argv[1]),true);foreach($j["resumo"]["abertos"]??[] as $f)if($f["id"]===$argv[2]){echo $f["feito"];break;}' "$W/resumo.json" "$FID")"
FEITO_FICHA="$(php -r '$j=json_decode(file_get_contents($argv[1]),true);foreach($j["fichas"]??[] as $f)if($f["id"]===$argv[2]){echo $f["feito"]["estamparia"]??"";break;}' "$W/lista.json" "$FID")"
check "abertos reflete 3 peças na etapa atual" "$FEITO_ABERTOS" "3"
check "lista da ficha lê as mesmas 3 peças" "$FEITO_FICHA" "3"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
