#!/usr/bin/env bash
# Plano 271: tema escuro "galaxia" opt-in (botao lua/sol, html.dark antes do paint).
#
# Duas camadas:
#  1. Guarda estatica: data-tema-btn em shell.php e studio.php; classList.add('dark')
#     em tailwind-config.js; html.dark em theme.css.
#  2. Navegador (Chrome headless, iframe de viewport exato como no test-shell-paginas.sh):
#     cadastro.php e painel.php, a 1280x700 e 390x844, com localStorage.tema='dark'
#     injetado ANTES dos scripts do <head> -> fundo escuro, texto de card claro, sem
#     vazar na horizontal, icone do botao vira "sun". SEM tema no localStorage: o claro
#     continua claro (e a regressao que o plano 154 tinha).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8199; PORT2=8200
trap 'for _p in "${SRV_PID:-}" "${SRV2_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; wait 2>/dev/null; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/serve"

total=0; falhas=0
check() { total=$((total+1)); if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi; }
lt() { awk -v a="$1" -v b="$2" 'BEGIN{exit !(a<b)}' && echo sim || echo nao; }
gt() { awk -v a="$1" -v b="$2" 'BEGIN{exit !(a>b)}' && echo sim || echo nao; }

echo "== guarda estatica"
check "shell.php tem data-tema-btn" "$(grep -c 'data-tema-btn' "$WEB/inc/shell.php")" "1"
check "studio.php tem data-tema-btn" "$(grep -c 'data-tema-btn' "$WEB/studio.php")" "1"
check "tailwind-config.js aplica html.dark antes do paint" "$(grep -cF "classList.add('dark')" "$WEB/tailwind-config.js")" "1"
check "theme.css tem o bloco html.dark" "$([ "$(grep -c 'html\.dark' "$WEB/theme.css")" -ge 1 ] && echo sim || echo nao)" "sim"

CHROME=""
for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "$(command -v google-chrome || true)" "$(command -v chromium || true)"; do
  [ -x "$c" ] && CHROME="$c" && break
done
[ -n "${CHROME:-}" ] || { echo "FALHOU: Chrome nao encontrado"; exit 1; }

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
SRV_PID=$!; sleep 2
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"; NOW=$(date +%s)
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:8:"tttttttt";' "$UID_" "$NOW" "$NOW" > "$W/sessions/sess_t271"
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT2" -t "$W/serve" > "$W/srv2.log" 2>&1 &
SRV2_PID=$!; sleep 1

MEDIDA='<script>
window.addEventListener("load", () => setTimeout(() => {
  const lum = (s) => { const m = (s||"").match(/[\d.]+/g); if (!m) return -1;
    const [r,g,b] = m.map(Number);
    const lin = (c) => { c/=255; return c<=0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055,2.4); };
    return 0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b); };
  const card = document.querySelector(".card, .lg-strong");
  const btnIcon = document.querySelector("[data-tema-btn] [data-lucide]");
  const m = {
    scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
    bg_lum: lum(getComputedStyle(document.body).backgroundColor),
    card_lum: card ? lum(getComputedStyle(card).color) : -1,
    icone: btnIcon ? btnIcon.getAttribute("data-lucide") : "",
  };
  const pre = document.createElement("pre"); pre.id = "medidas"; pre.textContent = JSON.stringify(m);
  (window.parent !== window ? window.parent.document.body : document.body).appendChild(pre);
}, 1500));
</script>'

medir() { # pagina largura altura variante(dark|claro) -> ecoa medidas
  local pg="$1" w="$2" h="$3" var="$4" wh="${2}x${3}"
  local html; html="$(curl -s -b "PAINELSID=t271" "http://127.0.0.1:$PORT/$pg.php" \
    | sed 's|<head>|<head><base href="http://127.0.0.1:'"$PORT"'/">|')"
  if [ "$var" = "dark" ]; then
    html="$(printf '%s' "$html" | sed 's|<head>|<head><script>localStorage.setItem("tema","dark")</script>|')"
  fi
  printf '%s' "$html" | php -r '$h=stream_get_contents(STDIN); echo str_replace("</body>", $argv[1]."</body>", $h);' "$MEDIDA" \
    > "$W/serve/$pg-$var-$wh.html"
  printf '<!doctype html><body style="margin:0;background:#888"><iframe src="%s-%s-%s.html" width="%s" height="%s" style="border:0;display:block"></iframe></body>' \
    "$pg" "$var" "$wh" "$w" "$h" > "$W/serve/wrap-$pg-$var-$wh.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=1400,1000 --virtual-time-budget=8000 \
    --dump-dom "http://127.0.0.1:$PORT2/wrap-$pg-$var-$wh.html" 2>/dev/null > "$W/dom-$pg-$var-$wh.html" || true
  php -r '$d=file_get_contents($argv[1]); if(!preg_match("#<pre id=\"medidas\">(.*?)</pre>#s",$d,$m)){echo "sem_medidas=1\n";exit;}
    foreach(json_decode(html_entity_decode($m[1]),true) as $k=>$v) echo "$k=".(is_bool($v)?($v?"sim":"nao"):$v)."\n";' "$W/dom-$pg-$var-$wh.html" \
    > "$W/m-$pg-$var-$wh.txt"
}
v() { grep "^$2=" "$1" | cut -d= -f2-; }

echo "== navegador"
for p in cadastro painel; do
  for wh in "1280 700" "390 844"; do
    set -- $wh; w="$1"; h="$2"; tag="${w}x${h}"
    medir "$p" "$w" "$h" dark
    f="$W/m-$p-dark-${tag}.txt"
    check "$p $tag escuro: fundo do body é escuro (lum<0.2)" "$(lt "$(v "$f" bg_lum)" 0.2)" "sim"
    check "$p $tag escuro: texto do card é claro (lum>0.7)" "$(gt "$(v "$f" card_lum)" 0.7)" "sim"
    check "$p $tag escuro: nada vaza na horizontal" "$([ "$(v "$f" scrollW)" -le "$(v "$f" clientW)" ] && echo sim || echo nao)" "sim"
    check "$p $tag escuro: botão de tema mostra 'sun'" "$(v "$f" icone)" "sun"

    medir "$p" "$w" "$h" claro
    f2="$W/m-$p-claro-${tag}.txt"
    check "$p $tag sem localStorage.tema: fundo continua claro (lum>=0.2)" "$([ "$(lt "$(v "$f2" bg_lum)" 0.2)" = nao ] && echo sim || echo nao)" "sim"
  done
done

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
