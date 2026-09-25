#!/usr/bin/env bash
# Plano 281 — `aside.lg-strong:not(#drawer-panel)` (theme.css:81 e :186) mira a sidebar, mas
# casa com QUALQUER <aside class="lg-strong">: a ficha lateral do Financeiro
# (app-financeiro-ficha.js:162, <aside role="dialog">) virava 208px entre 1024 e 1440px de
# viewport. Este harness mede com Chrome headless numa página sintética SEM rede (só o
# theme.css do repo + style inline; a regra 186 tem !important, então inline perde de
# propósito — é isso que reproduz o bug). O iframe de largura exata é o truque de
# test-ficha-cabe-1280.sh: --window-size NÃO é o viewport no headless novo.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8233
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }

CHROME=""
for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
         "$(command -v google-chrome || true)" "$(command -v chromium || true)"; do
  [ -x "$c" ] && CHROME="$c" && break
done
[ -n "${CHROME:-}" ] || { echo "FALHA: Chrome não encontrado — este teste precisa de navegador"; exit 1; }

mkdir -p "$W/serve"; cp "$WEB/theme.css" "$W/serve/theme.css"
cat > "$W/serve/pagina.html" <<'HTML'
<!doctype html><html><head><link rel="stylesheet" href="theme.css"></head><body style="margin:0">
<div style="display:flex;min-height:100vh">
  <aside id="sidebar" class="lg-strong" style="width:16rem;flex-shrink:0;position:sticky;top:0;height:100vh">sidebar</aside>
  <main style="flex:1">conteúdo</main>
</div>
<div id="drawer" style="position:fixed;inset:0;z-index:50"><aside id="drawer-panel" class="lg-strong" style="position:absolute;left:0;top:0;height:100%;width:18rem;max-width:82%">menu mobile</aside></div>
<div id="fin-drawer" style="position:fixed;inset:0;z-index:60;display:flex">
  <aside id="fin-aside" role="dialog" aria-modal="true" class="lg-strong" style="position:relative;margin-left:auto;height:100%;width:100%;max-width:42rem">ficha do Financeiro</aside>
</div>
<script>
setTimeout(() => {
  const g = (id) => document.getElementById(id), cs = (el) => getComputedStyle(el);
  const w = (id) => Math.round(g(id).getBoundingClientRect().width);
  const m = { vw: innerWidth, sidebar_w: w('sidebar'), drawer_panel_w: w('drawer-panel'), fin_w: w('fin-aside'),
    fin_border_left: cs(g('fin-aside')).borderLeftWidth,
    fin_shadow: cs(g('fin-aside')).boxShadow === 'none' ? 'none' : 'tem' };
  const pre = document.createElement('pre'); pre.id = 'medidas'; pre.textContent = JSON.stringify(m);
  // dentro do iframe de tamanho exato, escreve no documento PAI (mesma origem): é o pai que o --dump-dom lê
  (window.parent !== window ? window.parent.document.body : document.body).appendChild(pre);
}, 300);
</script></body></html>
HTML
php -S "127.0.0.1:$PORT" -t "$W/serve" > "$W/srv.log" 2>&1 &
SRV_PID=$!; disown; sleep 1   # disown: sem ele o bash imprime "Terminated" quando o trap mata o servidor

medir() { # largura -> imprime chave=valor
  printf '<!doctype html><body style="margin:0"><iframe src="pagina.html" width="%s" height="700" style="border:0;display:block"></iframe></body>' "$1" > "$W/serve/wrap-$1.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=2000,1000 --virtual-time-budget=4000 \
    --dump-dom "http://127.0.0.1:$PORT/wrap-$1.html" 2>/dev/null > "$W/dom-$1.html" || true
  php -r '$d=file_get_contents($argv[1]); if(!preg_match("#<pre id=\"medidas\">(.*?)</pre>#s",$d,$m)){echo "sem_medidas=1\n";exit;}
    foreach(json_decode(html_entity_decode($m[1]),true) as $k=>$v) echo "$k=$v\n";' "$W/dom-$1.html"
}
v() { grep "^$2=" "$1" | cut -d= -f2; }

echo "== 1280 (faixa compacta 1024–1440: html 15px, sidebar 208)"
medir 1280 > "$W/m1280.txt"; tr '\n' ' ' < "$W/m1280.txt"; echo
check 'medidas coletadas a 1280' "$(v "$W/m1280.txt" sem_medidas)" ''
check 'viewport é 1280' "$(v "$W/m1280.txt" vw)" '1280'
check 'sidebar continua 208 (+1 de borda) — regra 186 intacta' "$(v "$W/m1280.txt" sidebar_w)" '209'
check '#drawer-panel intacto (18rem × 15px + 2)' "$(v "$W/m1280.txt" drawer_panel_w)" '272'
check 'ficha do Financeiro tem 42rem (× 15px + 2), não 208' "$(v "$W/m1280.txt" fin_w)" '632'
check 'ficha mantém a borda de .lg-strong (regra 81 não a zera)' "$(v "$W/m1280.txt" fin_border_left)" '1px'
check 'ficha mantém a sombra de .lg-strong' "$(v "$W/m1280.txt" fin_shadow)" 'tem'

echo "== 1441 (fora da faixa: html 16px)"
medir 1441 > "$W/m1441.txt"; tr '\n' ' ' < "$W/m1441.txt"; echo
check 'sidebar volta a 16rem (+1)' "$(v "$W/m1441.txt" sidebar_w)" '257'
check 'ficha do Financeiro tem 42rem × 16px + 2' "$(v "$W/m1441.txt" fin_w)" '674'

if [ "$falhas" = 0 ]; then echo 'test-aside-dialog-1280: TODOS OS CHECKS PASSARAM'; else exit 1; fi
