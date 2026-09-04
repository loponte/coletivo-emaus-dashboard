#!/usr/bin/env bash
# Plano 264: o shell (sidebar + header + drawer) e um include compartilhado (web/inc/shell.php)
# e as 14 paginas continuam com os MESMOS ids/elementos que o JS de cada uma le.
#
# Duas camadas:
#  1. Guarda estatica: nenhuma pagina carrega mais a propria copia do <aside>/<div id="drawer">;
#     todas chamam shell_sidebar()/shell_drawer(). (Falha ANTES do plano — e o esperado.)
#  2. Navegador (Chrome headless, iframe de viewport exato como no test-ficha-cabe-1280.sh):
#     para cada pagina, a 1280x700 e 390x844, os ids comuns e os especificos existem, nada
#     vaza na horizontal, a sidebar tem 208px na faixa compacta, e o hamburguer ABRE o drawer
#     com o menu construido (prova o wiring do app-shared.js sobre o markup do include).
#     Esta camada passa ANTES e DEPOIS: e a regressao.
#
# SHOTS_DIR=/dir -> salva <pagina>-1280x700.png e <pagina>-390x844.png.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8197; PORT2=8198
trap 'kill "${SRV_PID:-0}" "${SRV2_PID:-0}" 2>/dev/null || true; wait 2>/dev/null; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/serve"

total=0; falhas=0
check() { total=$((total+1)); if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi; }

PAGINAS="index anuncios loja metas painel ficha producao admin cadastro clientes gestao produtos trafego vendas relatorios"
# ids que TODA pagina tem (o shell) + o link Sair no header
COMUNS="hamburger topnav topnav-mobile drawer drawer-backdrop drawer-close"
comuns_de() { case "$1" in
  painel|ficha|producao) echo "hamburger drawer drawer-backdrop drawer-close procnav procnav-mobile proc-voltar saved-search saved-list saved-list-m btn-all-fichas btn-all-fichas-m";;
  *) echo "$COMUNS";;
esac; }
# ids especificos que o JS de cada pagina le (levantados no markup de 04/09/2026)
esp() { case "$1" in
  index|anuncios) echo "updated-at updated-at-m";;
  loja) echo "nav nav-mobile updated-at updated-at-m";;
  metas) echo "updated-at-m";;
  painel) echo "updated-at updated-at-m modal-proc modal-etapa modal-concluir modal-ajuste modal-arquivo";;
  ficha) echo "ficha-status btn-new btn-save btn-pdf btn-new-m btn-save-m btn-pdf-m btn-fit modal-fichas modal-leave";;
  producao) echo "prod-pane prod-count modal-peek modal-etapa modal-concluir modal-ajuste";;
  admin) echo "btn-add";;
  *) echo "";;
esac; }

echo "== guarda estatica (include compartilhado)"
sem_shell=0; com_aside=0
for p in $PAGINAS; do
  if [[ "$p" =~ ^(painel|ficha|producao)$ ]]; then
    grep -q 'shell_sidebar_processos(' "$WEB/$p.php" || sem_shell=$((sem_shell+1))
  else
    grep -q 'shell_sidebar(' "$WEB/$p.php" || sem_shell=$((sem_shell+1))
  fi
  grep -q '<aside class="hidden lg:flex' "$WEB/$p.php" && com_aside=$((com_aside+1))
done
check "as paginas chamam o shell esperado" "$sem_shell" "0"
check "nenhuma pagina tem a propria copia do <aside>" "$com_aside" "0"
check "inc/shell.php existe" "$([ -f "$WEB/inc/shell.php" ] && echo sim || echo nao)" "sim"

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
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:8:"tttttttt";' "$UID_" "$NOW" "$NOW" > "$W/sessions/sess_t264"
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT2" -t "$W/serve" > "$W/srv2.log" 2>&1 &
SRV2_PID=$!; sleep 1

MEDIDA='<script>
window.addEventListener("load", () => setTimeout(() => {
  const todos = ["hamburger","topnav","topnav-mobile","drawer","drawer-backdrop","drawer-close","nav","nav-mobile","updated-at","updated-at-m",
    "procnav","procnav-mobile","proc-voltar","saved-search","saved-search-m","saved-list","saved-list-m","btn-all-fichas","btn-all-fichas-m",
    "ficha-status","btn-new","btn-save","btn-pdf","btn-new-m","btn-save-m","btn-pdf-m","btn-fit","prod-pane","prod-count","modal-fichas",
    "modal-leave","modal-peek","modal-etapa","modal-concluir","modal-ajuste","modal-proc","modal-arquivo","slide-strip","slide-strip-m",
    "add-slide","add-slide-m","proj-nome","export-png","btn-add"];
  const aside = document.querySelector("aside.lg-strong:not(#drawer-panel)");
  const hb = document.getElementById("hamburger"), dr = document.getElementById("drawer");
  let drawer_abre = false, menu_itens = 0;
  if (hb && dr) { hb.click(); drawer_abre = !dr.classList.contains("hidden") && getComputedStyle(dr).display !== "none";
    const tm = document.getElementById("topnav-mobile") || document.getElementById("procnav-mobile"); menu_itens = tm ? tm.querySelectorAll("a").length : 0; }
  const m = {
    vw: innerWidth, scrollW: document.documentElement.scrollWidth,
    ids: todos.filter((id) => document.getElementById(id)).join(","),
    sair: document.querySelectorAll("header a[href=\"api/logout.php\"]").length,
    topnav_itens: (document.getElementById("topnav") || {querySelectorAll: () => []}).querySelectorAll("a").length,
    procnav_itens: (document.getElementById("procnav") || {querySelectorAll: () => []}).querySelectorAll("a").length,
    aside_w: aside ? Math.round(aside.getBoundingClientRect().width) : -1,
    drawer_abre, menu_itens,
  };
  const pre = document.createElement("pre"); pre.id = "medidas"; pre.textContent = JSON.stringify(m);
  (window.parent !== window ? window.parent.document.body : document.body).appendChild(pre);
}, 1500));
</script>'

medir() { # pagina largura altura
  local pg="$1" wh="$2x$3"
  printf '<!doctype html><body style="margin:0;background:#888"><iframe src="%s.html" width="%s" height="%s" style="border:0;display:block"></iframe></body>' "$pg" "$2" "$3" > "$W/serve/wrap-$pg-$wh.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=1400,1000 --virtual-time-budget=8000 \
    --dump-dom "http://127.0.0.1:$PORT2/wrap-$pg-$wh.html" 2>/dev/null > "$W/dom-$pg-$wh.html" || true
  if [ -n "${SHOTS_DIR:-}" ]; then mkdir -p "$SHOTS_DIR"
    "$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size="$(( $2 + 20 )),$(( $3 + 100 ))" --virtual-time-budget=8000 \
      --screenshot="$SHOTS_DIR/$pg-$wh.png" "http://127.0.0.1:$PORT2/wrap-$pg-$wh.html" >/dev/null 2>&1 || true; fi
  php -r '$d=file_get_contents($argv[1]); if(!preg_match("#<pre id=\"medidas\">(.*?)</pre>#s",$d,$m)){echo "sem_medidas=1\n";exit;}
    foreach(json_decode(html_entity_decode($m[1]),true) as $k=>$v) echo "$k=".(is_bool($v)?($v?"sim":"nao"):$v)."\n";' "$W/dom-$pg-$wh.html"
}
v() { grep "^$2=" "$1" | cut -d= -f2-; }
tem_id() { echo ",$(v "$1" ids)," | grep -q ",$2,"; }

for p in $PAGINAS; do
  echo "== $p"
  curl -s -b "PAINELSID=t264" "http://127.0.0.1:$PORT/$p.php" \
    | sed 's|<head>|<head><base href="http://127.0.0.1:'"$PORT"'/">|' \
    | php -r '$h=stream_get_contents(STDIN); echo str_replace("</body>", $argv[1]."</body>", $h);' "$MEDIDA" > "$W/serve/$p.html"
  if ! grep -q 'id="hamburger"' "$W/serve/$p.html"; then check "$p: captura autenticada tem o shell" "nao" "sim"; continue; fi
  medir "$p" 1280 700 > "$W/m-$p-d.txt"; medir "$p" 390 844 > "$W/m-$p-m.txt"
  check "$p: medidas a 1280 e 390" "$(v "$W/m-$p-d.txt" sem_medidas)$(v "$W/m-$p-m.txt" sem_medidas)" ""
  faltam=""
  for id in $(comuns_de "$p") $(esp "$p"); do tem_id "$W/m-$p-d.txt" "$id" || faltam="$faltam $id"; done
  check "$p: ids do shell + especificos presentes" "${faltam:-ok}" "ok"
  check "$p: link Sair no header" "$([ "$(v "$W/m-$p-d.txt" sair)" -ge 1 ] && echo sim || echo nao)" "sim"
  if [[ "$p" =~ ^(painel|ficha|producao)$ ]]; then
    check "$p: menu de Processos construido (#procnav)" "$([ "$(v "$W/m-$p-d.txt" procnav_itens)" -eq 3 ] && echo sim || echo nao)" "sim"
  else
    check "$p: menu de paginas construido (#topnav)" "$([ "$(v "$W/m-$p-d.txt" topnav_itens)" -ge 3 ] && echo sim || echo nao)" "sim"
  fi
  check "$p: sidebar 208px a 1280 (faixa compacta)" "$(v "$W/m-$p-d.txt" aside_w)" "208"
  check "$p: nada vaza a 1280" "$([ "$(v "$W/m-$p-d.txt" scrollW)" -le 1280 ] && echo sim || echo nao)" "sim"
  check "$p: nada vaza a 390" "$([ "$(v "$W/m-$p-m.txt" scrollW)" -le 390 ] && echo sim || echo nao)" "sim"
  check "$p: sidebar escondida a 390" "$(v "$W/m-$p-m.txt" aside_w)" "0"
  check "$p: hamburguer abre o drawer com menu" "$(v "$W/m-$p-m.txt" drawer_abre)/$([ "$(v "$W/m-$p-m.txt" menu_itens)" -ge 3 ] && echo sim || echo nao)" "sim/sim"
done

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
