#!/usr/bin/env bash
# Plano 266: teste HTTP sem navegador para a árvore do menu, os portões de Gestão/
# Processos e a retirada da navegação de seções das páginas de Tráfego.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${MENU_266_PORT:-8266}"
if (echo >/dev/tcp/127.0.0.1/"$PORT") 2>/dev/null; then
  echo "porta $PORT ocupada — use MENU_266_PORT"; exit 1
fi
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; wait 2>/dev/null || true; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() {
  if [ "$2" = "$3" ]; then
    echo "  ok  $1"
  else
    echo "  FALHA  $1: got='$2' esperado='$3'"
    falhas=$((falhas+1))
  fi
}
code() { curl -sS -o "$3" -w '%{http_code}' -b "PAINELSID=$2" "http://127.0.0.1:$PORT/$1"; }

# Mesmo config sintético de deploy/test-shell-paginas.sh; tudo fica no diretório temporário.
cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'admin@teste.local','OWNER_NAME'=>'Admin Teste',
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

PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db();' "$WEB/inc/bootstrap.php"
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES
 ('vendedor@teste.local','Vendedor Teste','vendedor',1),
 ('ficha@teste.local','Ficha Teste','ficha',1)"

mk_session() {
  local sid="$1" role="$2" now uid
  now="$(date +%s)"
  uid="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='$role' LIMIT 1")"
  printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf266";' \
    "$uid" "$now" "$now" > "$W/sessions/sess_$sid"
}
mk_session admin admin
mk_session vendedor vendedor
mk_session ficha ficha

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 50); do
  if (echo >/dev/tcp/127.0.0.1/"$PORT") 2>/dev/null; then break; fi
  sleep .1
done

echo "== páginas de Tráfego sem lista de Seções"
for pagina in index anuncios; do
  html="$W/$pagina.html"
  check "$pagina.php: HTTP 200" "$(code "$pagina.php" admin "$html")" 200
  check "$pagina.php: sem id=nav" "$(grep -cF 'id="nav"' "$html" || true)" 0
  check "$pagina.php: sem id=nav-mobile" "$(grep -cF 'id="nav-mobile"' "$html" || true)" 0
  check "$pagina.php: mantém updated-at-m" "$(grep -cF 'id="updated-at-m"' "$html" || true)" 1
done

extrai_nav() {
  php -r '$h=file_get_contents($argv[1]);
    if (!preg_match("~window\\.__NAV=(.*?);window\\.__USER=~s", $h, $m)) {
      fwrite(STDERR, "window.__NAV ausente\n"); exit(1);
    }
    file_put_contents($argv[2], $m[1]);' "$1" "$2"
}

echo "== árvore do menu por papel"
check "clientes.php: admin HTTP 200" "$(code clientes.php admin "$W/clientes-admin.html")" 200
extrai_nav "$W/clientes-admin.html" "$W/nav-admin.json"
check "Gestão tem Financeiro, Metas e Relatórios" "$(python3 - "$W/nav-admin.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
n = next((x for x in d if x.get('label') == 'Gestão'), {})
print(','.join(x.get('key', '') for x in n.get('children', [])))
PY
)" "gestao:financeiro,metas,relatorios"
check "Gestão vem logo depois de Vendas" "$(python3 - "$W/nav-admin.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
iv = next((i for i, x in enumerate(d) if x.get('key') == 'vendas'), -99)
ig = next((i for i, x in enumerate(d) if x.get('label') == 'Gestão'), -1)
print(ig - iv)
PY
)" 1
check "Painel aparece como Ficha técnica" "$(python3 - "$W/nav-admin.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
n = next((x for x in d if x.get('key') == 'painel'), {})
print(n.get('label', 'AUSENTE'))
PY
)" "Ficha técnica"
check "Ficha não aparece no menu" "$(python3 - "$W/nav-admin.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
def nodes(items):
    for item in items:
        yield item
        yield from nodes(item.get('children', []))
print(sum(x.get('key') == 'ficha' for x in nodes(d)))
PY
)" 0

check "clientes.php: vendedor HTTP 200" "$(code clientes.php vendedor "$W/clientes-vendedor.html")" 200
extrai_nav "$W/clientes-vendedor.html" "$W/nav-vendedor.json"
check "vendedor não vê Gestão" "$(python3 - "$W/nav-vendedor.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
print(sum(x.get('label') == 'Gestão' for x in d))
PY
)" 0

echo "== portões do papel ficha"
check "ficha abre painel.php" "$(code painel.php ficha "$W/ficha-painel.html")" 200
check "ficha não abre gestao.php" "$(code gestao.php ficha "$W/ficha-gestao.html")" 403

if [ "$falhas" -gt 0 ]; then
  echo "test-menu-266: $falhas FALHA(S)"
  echo "--- servidor ---"
  tail -80 "$W/srv.log"
  exit 1
fi
echo "test-menu-266: TODOS OS CHECKS PASSARAM"
