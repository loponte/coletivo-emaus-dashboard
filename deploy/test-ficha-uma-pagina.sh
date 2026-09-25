#!/usr/bin/env bash
# Teste do Plano 211: a ficha (web/ficha.php) para de sair em 2 paginas na
# impressao (pagina 1 em branco + a ficha inteira empurrada pra pagina 2).
#
# Causa: #print-root e position:absolute, que se ancora no ancestral POSICIONADO
# mais proximo, nao na pagina. O card ".lg" que envolve a pre-visualizacao e
# position:relative (theme.css:37), entao a folha de 297mm comecava ~6,6mm abaixo
# do topo e nao cabia na pagina 1 — o navegador empurrava o bloco INTEIRO pra
# pagina 2. O conserto e ".lg,.lg-strong,.lg-solid,.card,.glass{position:static
# !important}" dentro do bloco @media print.
#
# Este teste IMPRIME DE VERDADE com Chrome headless e conta paginas lendo o
# /Count do PDF (sem depender de pdftoppm/poppler, que nao existe nesta maquina).
#
# Modelado em deploy/test-processos-colunas.sh (forja de sessao via db_migrate +
# arquivo de sessao PHP escrito a mao). GOTCHA proprio deste teste: o Chrome
# headless nao consegue usar a sessao forjada porque login.php emite um
# PAINELSID HttpOnly proprio e nao ha como injetar cookie por linha de comando.
# A saida: capturar o HTML ja autenticado com `curl -b PAINELSID=...` e servi-lo
# estatico com um <base> apontando pro servidor da app (assim theme.css,
# ficha-sheet.css e assets/ continuam resolvendo).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8191; PORT2=8192
trap 'for _p in "${SRV_PID:-}" "${SRV2_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/serve"

total=0; falhas=0
check() { # nome, got, esperado
  total=$((total+1))
  if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi
}

# Chrome com fallback — falha alto se nao achar (teste que se auto-desliga e teatro).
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

# Dispara o db_migrate (cria users em app.sqlite): o audit() do webhook chama
# db() antes de validar o token — mesmo truque do 153/202.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
NOW=$(date +%s)
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:8:"tttttttt";' "$UID_" "$NOW" "$NOW" > "$W/sessions/sess_t211"

# Captura o HTML ja renderizado (autenticado) e confere que nao caiu no login.
HTML="$W/serve/ficha.html"
curl -s -b "PAINELSID=t211" "http://127.0.0.1:$PORT/ficha.php" \
  | sed 's|<head>|<head><base href="http://127.0.0.1:'"$PORT"'/">|' > "$HTML"

if ! grep -q 'print-root' "$HTML"; then
  echo "FALHOU: captura autenticada nao contem print-root (caiu no login?)"
  exit 1
fi

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT2" -t "$W/serve" > "$W/srv2.log" 2>&1 &
SRV2_PID=$!
sleep 1

imprimir() {
  rm -f "$W/ficha.pdf"
  "$CHROME" --headless --disable-gpu --no-pdf-header-footer \
    --print-to-pdf="$W/ficha.pdf" \
    "http://127.0.0.1:$PORT2/ficha.html" > "$W/chrome.log" 2>&1 || true
}
imprimir

[ -s "$W/ficha.pdf" ] || { echo "FALHOU: Chrome nao gerou o PDF (ver $W/chrome.log)"; cat "$W/chrome.log"; exit 1; }

PDF_BYTES="$W/ficha.pdf"
PAGS="$(php -r '$d=file_get_contents($argv[1]); preg_match("#/Count\s+(\d+)#", $d, $m); echo $m[1] ?? 0;' "$PDF_BYTES")"
TAMANHO="$(stat -f%z "$PDF_BYTES" 2>/dev/null || stat -c%s "$PDF_BYTES")"
MEDIABOX="$(php -r '$d=file_get_contents($argv[1]); preg_match("#/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]#", $d, $m); echo isset($m[3]) ? round($m[3]).",".round($m[4]) : "?";' "$PDF_BYTES")"

# 1. a ficha imprime em 1 pagina
check "imprime em 1 pagina (/Count)" "$PAGS" "1"

# 2. a pagina tem conteudo (nao e 1 pagina em branco) — PDF > 100KB
check "PDF nao esta vazio (> 100KB)" "$([ "$TAMANHO" -gt 102400 ] && echo sim || echo nao)" "sim"

# 3. papel A4 retrato: MediaBox ~= 595 x 842 pt (+-2)
check "papel A4 retrato (MediaBox ~595x842pt)" \
  "$(php -r '[$w,$h]=explode(",",$argv[1]); echo (abs($w-595)<=2 && abs($h-842)<=2) ? "sim":"nao";' "$MEDIABOX")" "sim"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
