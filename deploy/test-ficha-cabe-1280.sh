#!/usr/bin/env bash
# Plano 263: a Ficha cabe num Mac 1280x800 (viewport util ~1280x700) e no telefone.
#
# Mede DE VERDADE com Chrome headless: captura o ficha.php autenticado (mesmo truque
# do test-ficha-uma-pagina.sh: curl com PAINELSID + <base>), injeta um <script> que
# escreve as medidas do layout num <pre id="medidas">, e le o DOM com --dump-dom.
#
# O que prova a 1280x700 (sidebar visivel, faixa compacta):
#   - #btn-save visivel sem rolar (era o "nem salvar": ficava fora da sidebar sem rolagem)
#   - padrao = "Largura cheia" (folha ocupa a coluna e rola dentro do painel); com a
#     escolha "Caber na tela" gravada, a folha inteira cabe na tela sem rolar
#   - #preview-pane nao precisa rolar no modo fit
#   - a sidebar tem rolagem propria (overflow-y:auto), 208px; header 64px
#   - nada vaza na horizontal
# A 1100x700: titulo e status nao truncam. A 390x844 (telefone): Nova/Salvar/PDF na barra
# fixa do rodape, status inteiro no header, sem vazar.
#
# SHOTS_DIR=/algum/dir  -> tambem salva ficha-1280x700.png e ficha-390x844.png (revisao humana).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8193; PORT2=8194
trap 'for _p in "${SRV_PID:-}" "${SRV2_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; wait 2>/dev/null; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/serve"

total=0; falhas=0
check() { # nome, got, esperado
  total=$((total+1))
  if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi
}

CHROME=""
for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
         "$(command -v google-chrome || true)" "$(command -v chromium || true)"; do
  [ -x "$c" ] && CHROME="$c" && break
done
[ -n "${CHROME:-}" ] || { echo "FALHOU: Chrome nao encontrado — este teste precisa de navegador"; exit 1; }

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
sleep 2
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
NOW=$(date +%s)
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:8:"tttttttt";' "$UID_" "$NOW" "$NOW" > "$W/sessions/sess_t263"

HTML="$W/serve/ficha.html"
# O <script> de medida entra ANTES de </body>, depois dos scripts da pagina.
MEDIDA='<script>
window.addEventListener("load", () => setTimeout(() => {
  const r = (id) => { const el = document.getElementById(id); return el ? el.getBoundingClientRect() : null; };
  const aside = document.querySelector("aside.lg-strong:not(#drawer-panel)");
  const hdr = document.querySelector("header.lg-strong > div > div");
  const pane = document.getElementById("preview-pane");
  const vis = (b) => !!(b && b.width > 0 && b.top >= 0 && b.bottom <= innerHeight);
  const save = vis(r("btn-save")) ? r("btn-save") : r("btn-save-m");   // header (lg+) ou barra do rodapé (telefone)
  const sheet = r("sheet");
  const cabe = (el) => !el || el.offsetWidth === 0 || el.scrollWidth <= el.clientWidth + 1;
  const m = {
    vw: innerWidth, vh: innerHeight,
    scrollW: document.documentElement.scrollWidth,
    save_visivel: vis(save),
    h1_cabe: cabe(document.querySelector("header h1")),
    status_cabe: cabe(document.getElementById("ficha-status")),
    painel_link: !!document.querySelector("header a[title=\"Voltar ao painel\"]"),   // o "← Painel" antigo; #logout-btn agora e o Sair do shell (plano 264)
    save_top: save ? Math.round(save.top) : -1,
    sheet_w: sheet ? Math.round(sheet.width) : -1,
    sheet_bottom: sheet ? Math.round(sheet.bottom) : -1,
    sheet_cabe: !!(sheet && sheet.top >= 0 && sheet.bottom <= innerHeight),
    pane_fit: !!(pane && pane.classList.contains("fit")),
    pane_sem_rolagem: !!(pane && pane.scrollHeight <= pane.clientHeight + 1),
    pane_scrollH: pane ? pane.scrollHeight : -1, pane_clientH: pane ? pane.clientHeight : -1,
    sheet_h: sheet ? Math.round(sheet.height) : -1,
    aside_w: aside ? Math.round(aside.getBoundingClientRect().width) : -1,
    aside_overflow: aside ? getComputedStyle(aside).overflowY : "",
    hdr_h: hdr ? Math.round(hdr.getBoundingClientRect().height) : -1,
    btn_new_m: !!document.getElementById("btn-new-m"),
  };
  const pre = document.createElement("pre"); pre.id = "medidas"; pre.textContent = JSON.stringify(m);
  // dentro do iframe de tamanho exato, escreve no documento PAI (mesma origem): e o pai que o --dump-dom le
  (window.parent !== window ? window.parent.document.body : document.body).appendChild(pre);
}, 1200));
</script>'
curl -s -b "PAINELSID=t263" "http://127.0.0.1:$PORT/ficha.php" \
  | sed 's|<head>|<head><base href="http://127.0.0.1:'"$PORT"'/">|' \
  | php -r '$h=stream_get_contents(STDIN); echo str_replace("</body>", $argv[1]."</body>", $h);' "$MEDIDA" > "$HTML"
grep -q 'print-root' "$HTML" || { echo "FALHOU: captura autenticada nao contem print-root (caiu no login?)"; exit 1; }
# a mesma pagina com "Caber na tela" escolhido (localStorage gravado ANTES do app-ficha.js ler)
sed 's|<script src="app-ficha.js">|<script>try{localStorage.setItem("ficha:fit","1")}catch(_){}</script><script src="app-ficha.js">|' "$HTML" > "$W/serve/ficha-fit.html"

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT2" -t "$W/serve" > "$W/srv2.log" 2>&1 &
SRV2_PID=$!
sleep 1

medir() { # largura altura [arquivo] -> imprime chave=valor
  local wh="$1x$2" pg="${3:-ficha}"
  # --window-size NAO e o viewport (o headless novo desconta ~87px de chrome e nao abre
  # janela abaixo de 500px). Um <iframe> do tamanho exato e: innerWidth/innerHeight e 100vh
  # la dentro sao os pedidos. O script de medida escreve no documento pai.
  printf '<!doctype html><body style="margin:0;background:#888"><iframe src="%s.html" width="%s" height="%s" style="border:0;display:block"></iframe></body>' "$pg" "$1" "$2" > "$W/serve/wrap-$pg-$wh.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=1400,1000 \
    --virtual-time-budget=6000 --dump-dom "http://127.0.0.1:$PORT2/wrap-$pg-$wh.html" 2>/dev/null > "$W/dom-$pg-$wh.html" || true
  if [ -n "${SHOTS_DIR:-}" ]; then
    mkdir -p "$SHOTS_DIR"
    "$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size="$(( $1 + 20 )),$(( $2 + 100 ))" \
      --virtual-time-budget=6000 --screenshot="$SHOTS_DIR/$pg-$wh.png" "http://127.0.0.1:$PORT2/wrap-$pg-$wh.html" >/dev/null 2>&1 || true
  fi
  php -r '$d=file_get_contents($argv[1]); if(!preg_match("#<pre id=\"medidas\">(.*?)</pre>#s",$d,$m)){echo "sem_medidas=1\n";exit;}
    foreach(json_decode(html_entity_decode($m[1]),true) as $k=>$v) echo "$k=".(is_bool($v)?($v?"sim":"nao"):$v)."\n";' "$W/dom-$pg-$wh.html"
}

echo "== 1280x700 (Mac 1280x800, janela maximizada)"
medir 1280 700 > "$W/m1.txt"; cat "$W/m1.txt" | tr '\n' ' '; echo
v() { grep "^$2=" "$1" | cut -d= -f2; }
check "medidas coletadas" "$(v "$W/m1.txt" sem_medidas)" ""
check "viewport e 1280 de largura" "$(v "$W/m1.txt" vw)" "1280"
check "nada vaza na horizontal" "$([ "$(v "$W/m1.txt" scrollW)" -le 1280 ] && echo sim || echo nao)" "sim"
check "#btn-save visivel sem rolar" "$(v "$W/m1.txt" save_visivel)" "sim"
check "titulo nao trunca" "$(v "$W/m1.txt" h1_cabe)" "sim"
check "status nao trunca" "$(v "$W/m1.txt" status_cabe)" "sim"
check "link 'Painel' saiu do header" "$(v "$W/m1.txt" painel_link)" "nao"
check "sidebar rola por dentro (overflow-y:auto)" "$(v "$W/m1.txt" aside_overflow)" "auto"
check "sidebar 208px (faixa compacta)" "$(v "$W/m1.txt" aside_w)" "208"
check "header 64px (faixa compacta)" "$(v "$W/m1.txt" hdr_h)" "64"
check "preview abre em 'Largura cheia' (padrao)" "$(v "$W/m1.txt" pane_fit)" "nao"
check "folha ocupa a coluna (>= 600px)" "$([ "$(v "$W/m1.txt" sheet_w)" -ge 600 ] && echo sim || echo nao)" "sim"
check "painel rola por dentro ate o pe (scrollH > clientH)" "$(v "$W/m1.txt" pane_sem_rolagem)" "nao"

echo "== 1280x700, modo 'Caber na tela' (escolha gravada no navegador)"
medir 1280 700 ficha-fit > "$W/m3.txt"; cat "$W/m3.txt" | tr '\n' ' '; echo
check "preview respeita a escolha 'Caber na tela'" "$(v "$W/m3.txt" pane_fit)" "sim"
check "folha inteira dentro da tela" "$(v "$W/m3.txt" sheet_cabe)" "sim"
check "painel da folha nao precisa rolar no modo fit" "$(v "$W/m3.txt" pane_sem_rolagem)" "sim"
check "folha com pelo menos 340px de largura" "$([ "$(v "$W/m3.txt" sheet_w)" -ge 340 ] && echo sim || echo nao)" "sim"
check "#btn-save continua visivel" "$(v "$W/m3.txt" save_visivel)" "sim"

echo "== 1100x700 (janela nao maximizada no Mac)"
medir 1100 700 > "$W/m4.txt"; cat "$W/m4.txt" | tr '\n' ' '; echo
check "titulo nao trunca a 1100" "$(v "$W/m4.txt" h1_cabe)" "sim"
check "status nao trunca a 1100" "$(v "$W/m4.txt" status_cabe)" "sim"
check "#btn-save visivel a 1100" "$(v "$W/m4.txt" save_visivel)" "sim"
check "nada vaza na horizontal a 1100" "$([ "$(v "$W/m4.txt" scrollW)" -le 1100 ] && echo sim || echo nao)" "sim"

echo "== 390x844 (telefone)"
medir 390 844 > "$W/m2.txt"; cat "$W/m2.txt" | tr '\n' ' '; echo
check "medidas coletadas (telefone)" "$(v "$W/m2.txt" sem_medidas)" ""
check "viewport e 390 de largura" "$(v "$W/m2.txt" vw)" "390"
check "#btn-save visivel no telefone" "$(v "$W/m2.txt" save_visivel)" "sim"
check "nada vaza na horizontal (telefone)" "$([ "$(v "$W/m2.txt" scrollW)" -le 390 ] && echo sim || echo nao)" "sim"
check "Salvar na barra do rodape (top > 700)" "$([ "$(v "$W/m2.txt" save_top)" -gt 700 ] && echo sim || echo nao)" "sim"
check "status 'Nova ficha' inteiro no telefone" "$(v "$W/m2.txt" status_cabe)" "sim"
check "'Nova ficha' na barra do rodape (#btn-new-m)" "$(v "$W/m2.txt" btn_new_m)" "sim"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
