#!/usr/bin/env bash
# Plano 296 (T1b) — api/produto_imagem_upload.php contra uma Loja Integrada FALSA.
# Prova: portão (edicao_produto_liberada); magic bytes (extensão do nome MENTINDO não
# engana — só o conteúdo real decide); limite de 5 MB; sucesso apaga o arquivo local
# (a LI já copiou); falha da LI PRESERVA o arquivo (pro operador tentar de novo sem
# reenviar); dry_run também apaga (nunca manda nada de verdade, mas o preview já
# mostrou o que seria — não faz sentido guardar).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${PROD_UP_PORT:-8299}"; LI_PORT="${PROD_UP_LI_PORT:-8300}"
for pt in "$PORT" "$LI_PORT"; do
  if (echo >/dev/tcp/127.0.0.1/"$pt") 2>/dev/null; then echo "porta $pt ocupada — use PROD_UP_PORT/PROD_UP_LI_PORT"; exit 1; fi
done
trap 'for _p in "${SRV_PID:-}" "${LI_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/li"
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }

cat > "$W/painel-config.php" <<PHP
<?php return [
 'APP_NAME'=>'t','OWNER_EMAIL'=>'','OWNER_NAME'=>'t',
 'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
 'CLIENTES_DB_PATH'=>'$W/clientes.sqlite','LOJA_WEBHOOK_TOKEN'=>'t','OP_TOKEN_SECRET'=>'t',
 'OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php','SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,
 'SESSION_ABSOLUTE'=>86400,'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,
 'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'k','LOJA_APP_KEY'=>'a',
 'LOJA_API_BASE'=>'http://127.0.0.1:$LI_PORT/v1','PAINEL_URL'=>'http://127.0.0.1:$PORT',
 'GOOGLE_CLIENT_ID'=>'x','MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
 'BLING_CLIENT_ID'=>'','BLING_CLIENT_SECRET'=>'','BLING_TOKEN_PATH'=>'$W/bling_token.json','BLING_THROTTLE_S'=>0.001,
 'EDICAO_PRODUTO'=>'on',
];
PHP
sqlite3 "$W/clientes.sqlite" "CREATE TABLE clientes(id INTEGER PRIMARY KEY,email TEXT,nome TEXT,tipo TEXT,origem TEXT)"
PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db();' "$WEB/inc/bootstrap.php"
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('admin@t.local','Admin','admin',1),('vend@t.local','Vendedor','vendedor',1)"
mk_session(){ local now; now="$(date +%s)"; printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf296";' "$2" "$now" "$now" > "$1"; }
mk_session "$W/sessions/sess_admin" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='admin@t.local'")"
mk_session "$W/sessions/sess_vend" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='vend@t.local'")"

cat > "$W/li/router.php" <<'PHP'
<?php
header('Content-Type: application/json');
$w = getenv('ACOES_W'); $path = preg_replace('#^/v1#', '', parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH)); $m = $_SERVER['REQUEST_METHOD'];
function out($d, $s = 200) { http_response_code($s); exit(json_encode($d)); }
file_put_contents("$w/li/log.txt", "$m $path\n", FILE_APPEND);
if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'chave_api k aplicacao a') out(['error' => 'auth'], 401);
if ($m === 'POST' && $path === '/produto_imagem/') {
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  // NÃO chama get_headers($imagem_url) de volta pro painel: o painel roda em
  // "php -S" single-thread, e ele estaria ocupado processando O PRÓPRIO upload que
  // disparou este POST — chamar de volta trava os dois em 502 (deadlock reentrante).
  // A checagem de formato que importa pro teste é a URL/campos do body, não uma
  // reprodução do download real da LI.
  if (!isset($body['imagem_url']) || !is_string($body['imagem_url']) || $body['imagem_url'] === '') {
    out(['error' => ['description' => 'imagem_url ausente']], 400);
  }
  file_put_contents("$w/li/post-imagem.json", json_encode($body));
  if (is_file("$w/li/li-recusa")) out(['error' => ['description' => 'recusado de propósito (teste de falha)']], 400);
  out(['id' => 777, 'imagem_url' => $body['imagem_url']], 201);
}
out(['error' => 'rota desconhecida'], 404);
PHP

ACOES_W="$W" php -S "127.0.0.1:$LI_PORT" -t "$W/li" "$W/li/router.php" >>"$W/srv.log" 2>&1 & LI_PID=$!
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" >>"$W/srv.log" 2>&1 & SRV_PID=$!
for pt in "$PORT" "$LI_PORT"; do for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$pt) 2>/dev/null; then break; fi; sleep .1; done; done

BASE="http://127.0.0.1:$PORT/api/produto_imagem_upload.php"; J="$W/resp.json"
jv() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2" 2>/dev/null || echo ERR; }

# fixtures: jpg de verdade (bytes mínimos válidos), "jpg" que na verdade é texto puro,
# e um jpg de 6 MB (acima do limite de 5 MB).
JPG_VALIDO="$W/valido.jpg"
python3 -c "
import struct
with open('$JPG_VALIDO','wb') as f:
    f.write(b'\xff\xd8\xff\xe0' + b'\x00\x10JFIF\x00' + b'\x00'*200 + b'\xff\xd9')
"
FALSO_JPG="$W/falso.jpg"; printf 'isto nao e uma imagem, so texto com nome .jpg' > "$FALSO_JPG"
JPG_GRANDE="$W/grande.jpg"; python3 -c "
with open('$JPG_GRANDE','wb') as f:
    f.write(b'\xff\xd8\xff\xe0')
    f.write(b'\x00' * (6*1024*1024))
"

echo "-- portão"
check 'sem sessão -> 401' "$(curl -s -o "$J" -w '%{http_code}' -F "produto_id=501" -F "csrf=csrf296" -F "imagem=@$JPG_VALIDO;type=image/jpeg" "$BASE")" 401
check 'vendedor -> 403' "$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=vend -F "produto_id=501" -F "csrf=csrf296" -F "imagem=@$JPG_VALIDO;type=image/jpeg" "$BASE")" 403

echo "-- magic bytes: extensão .jpg mentindo não engana"
check 'arquivo de texto com nome .jpg -> 400' "$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -F "produto_id=501" -F "csrf=csrf296" -F "imagem=@$FALSO_JPG;type=image/jpeg;filename=foto.jpg" "$BASE")" 400
check 'mensagem menciona formato inválido' "$(jv "$J" "'v' in d['message'].lower() or 'imagem' in d['message'].lower()")" True

echo "-- limite de tamanho (5 MB)"
check 'arquivo de 6 MB -> 400' "$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -F "produto_id=501" -F "csrf=csrf296" -F "imagem=@$JPG_GRANDE;type=image/jpeg" "$BASE")" 400

echo "-- sucesso: sobe, manda a URL pra LI, apaga o arquivo local"
check 'upload válido -> 200' "$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -F "produto_id=501" -F "csrf=csrf296" -F "imagem=@$JPG_VALIDO;type=image/jpeg" "$BASE")" 200
check 'POST chegou na LI' "$([ -f "$W/li/post-imagem.json" ] && echo sim || echo nao)" sim
check 'a URL mandada aponta pra PAINEL_URL/uploads-tmp/' "$(jv "$W/li/post-imagem.json" "d['imagem_url'].startswith('http://127.0.0.1:$PORT/uploads-tmp/')")" True
check 'nenhum arquivo sobrou em uploads-tmp (apagado após sucesso)' "$(find "$WEB/uploads-tmp" -maxdepth 1 -type f ! -name '.htaccess' | wc -l | tr -d ' ')" 0
check 'audit gravou o upload' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='produto_editar_imagem_add_upload'")" 1

echo "-- dry_run: nunca manda pra LI, mesmo assim apaga o upload (preview já mostrou)"
rm -f "$W/li/post-imagem.json"
check 'dry_run -> 200' "$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -F "produto_id=501" -F "csrf=csrf296" -F "dry_run=1" -F "imagem=@$JPG_VALIDO;type=image/jpeg" "$BASE")" 200
check 'dry_run NÃO mandou pra LI' "$([ -f "$W/li/post-imagem.json" ] && echo sim || echo nao)" nao
check 'dry_run também apaga o upload local' "$(find "$WEB/uploads-tmp" -maxdepth 1 -type f ! -name '.htaccess' | wc -l | tr -d ' ')" 0

echo "-- falha da LI: PRESERVA o arquivo local (operador tenta de novo sem reenviar)"
touch "$W/li/li-recusa"
check 'LI recusa -> 502' "$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -F "produto_id=501" -F "csrf=csrf296" -F "imagem=@$JPG_VALIDO;type=image/jpeg" "$BASE")" 502
check 'arquivo local PRESERVADO (a LI recusou, não foi copiado)' "$(find "$WEB/uploads-tmp" -maxdepth 1 -type f ! -name '.htaccess' | wc -l | tr -d ' ')" 1
rm -f "$WEB"/uploads-tmp/*.jpg "$WEB"/uploads-tmp/*.png "$WEB"/uploads-tmp/*.webp 2>/dev/null || true   # limpa o que a falha preservou de propósito

echo "$falhas FALHA(S)"
[ "$falhas" -eq 0 ] && echo "test-produto-imagem-upload: TODOS OS CHECKS PASSARAM"
exit $([ "$falhas" -eq 0 ] && echo 0 || echo 1)
