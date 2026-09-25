#!/usr/bin/env bash
# Teste HTTP de api/produtos_imagens.php (Plano 299, item b) — miniatura dos produtos-PAI
# em lote, sem rede. Prova: portão (sessão + papel 'loja'), até 80 ids, mapa sempre com
# TODO id pedido (null quando não tem/não é pai), e que VARIAÇÃO (pai_id != NULL) nunca
# aparece com imagem mesmo que a coluna venha preenchida por engano (defesa em
# profundidade — a escrita já devia ter barrado isso em clientes_db.php).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${PROD_IMG_PORT:-8299}"
if (echo >/dev/tcp/127.0.0.1/"$PORT") 2>/dev/null; then echo "porta $PORT ocupada — use PROD_IMG_PORT"; exit 1; fi
trap 'for _p in "${SRV_PID:-}" "${SRV_MUT_PID:-}" "${SRV2_PID:-}" "${SRV_MUT2_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W" "${WM:-}" "${W2:-}" "${WM2:-}" "${W3:-}"' EXIT
mkdir -p "$W/sessions" "$W/data"

falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }
jv() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2" 2>/dev/null || echo ERR; }

cat > "$W/painel-config.php" <<PHP
<?php return [
 'APP_NAME'=>'t','OWNER_EMAIL'=>'admin@teste.local','OWNER_NAME'=>'Admin Teste',
 'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
 'CLIENTES_DB_PATH'=>'$W/clientes.sqlite','LOJA_WEBHOOK_TOKEN'=>'t','OP_TOKEN_SECRET'=>'t',
 'OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php','SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,
 'SESSION_ABSOLUTE'=>86400,'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,
 'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'',
 'GOOGLE_CLIENT_ID'=>'x',
 'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP

PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db();' "$WEB/inc/bootstrap.php"
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('admin@t.local','Admin','admin',1),('ficha@t.local','Ficha','ficha',1)"
mk_session(){ local now; now="$(date +%s)"; printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf299";' "$2" "$now" "$now" > "$1"; }
# LIMIT 1: db() já semeia um admin default a partir de OWNER_EMAIL — SEM o LIMIT a
# consulta devolve 2 ids (um por linha) e corrompe o printf (2 "uid|i:" na mesma sessão).
mk_session "$W/sessions/sess_admin" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='admin@t.local' LIMIT 1")"
# 'ficha' não está na lista ACCESS['loja'] (admin/gestor/vendedor/midia/anuncios) — é o
# papel certo pra provar o 403 (vendedor TEM acesso a 'loja', não serviria aqui).
mk_session "$W/sessions/sess_ficha" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='ficha' LIMIT 1")"

# clientes.sqlite pré-criado direto na tabela `produtos` (o webhook em produção faria isto,
# aqui é só o fixture do teste): pai COM imagem, pai com '' (confirmado sem foto), pai SEM
# linha nenhuma (nunca checado), e uma VARIAÇÃO com imagem preenchida "por engano" — prova
# que a leitura filtra por pai_id IS NULL mesmo que a escrita um dia falhe essa defesa.
touch "$W/clientes.sqlite"
sqlite3 "$W/clientes.sqlite" "CREATE TABLE produtos (id INTEGER PRIMARY KEY, pai_id INTEGER, nome TEXT, sku TEXT, ativo INTEGER, removido INTEGER NOT NULL DEFAULT 0, disponivel INTEGER, preco_cheio REAL, preco_promocional REAL, preco_venda REAL, estoque_quantidade INTEGER, canonical_path TEXT, imagem TEXT, data_modificacao TEXT, origem TEXT NOT NULL DEFAULT 'webhook', updated_at TEXT)"
sqlite3 "$W/clientes.sqlite" "INSERT INTO produtos(id,pai_id,nome,imagem) VALUES (501, NULL, 'Camiseta Emaús', 'https://cdn.awsli.com.br/foto.png')"
sqlite3 "$W/clientes.sqlite" "INSERT INTO produtos(id,pai_id,nome,imagem) VALUES (502, NULL, 'Camiseta sem foto', '')"
sqlite3 "$W/clientes.sqlite" "INSERT INTO produtos(id,pai_id,nome,imagem) VALUES (503, 501, 'Camiseta Emaús G', 'https://vazou-de-uma-variacao.png')"

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT) 2>/dev/null; then break; fi; sleep .1; done

BASE="http://127.0.0.1:$PORT/api/produtos_imagens.php"; J="$W/resp.json"
get(){ curl -s -o "$J" -w '%{http_code}' -b "${2:-}" "$1"; }

echo "-- portão: sem sessão / papel sem 'loja' / sem ids / ids demais"
check 'sem sessão -> 401' "$(get "$BASE?ids=501")" 401
check 'admin -> 200 (admin tem papel loja)' "$(get "$BASE?ids=501" 'PAINELSID=admin')" 200
check 'papel ficha -> 403 (fora da lista ACCESS[loja])' "$(get "$BASE?ids=501" 'PAINELSID=ficha')" 403
check 'sem ids -> 400' "$(get "$BASE?ids=" 'PAINELSID=admin')" 400
IDS_81="$(python3 -c "print(','.join(str(i) for i in range(1,82)))")"
check '81 ids -> 400 (limite é 80)' "$(get "$BASE?ids=$IDS_81" 'PAINELSID=admin')" 400
IDS_80="$(python3 -c "print(','.join(str(i) for i in range(1,81)))")"
check '80 ids -> 200 (no limite)' "$(get "$BASE?ids=$IDS_80" 'PAINELSID=admin')" 200

echo "-- mapa: todo id pedido aparece (nunca ausente); pai com imagem; '' e null tratados igual"
check 'busca 501,502,504 -> 200' "$(get "$BASE?ids=501,502,504" 'PAINELSID=admin')" 200
check 'pai 501 -> a URL' "$(jv "$J" "d['imagens']['501']")" 'https://cdn.awsli.com.br/foto.png'
check 'pai 502 (imagem="") -> null, não ""' "$(jv "$J" "d['imagens']['502']")" 'None'
check 'id 504 (nunca visto) -> null, presente no mapa' "$(jv "$J" "'504' in d['imagens'] and d['imagens']['504'] is None")" True

echo "-- defesa em profundidade: variação (pai_id != NULL) NUNCA sai com imagem, mesmo com a coluna preenchida"
get "$BASE?ids=503" 'PAINELSID=admin' > /dev/null
check 'variação 503 -> null (filtrado por pai_id IS NULL, não pelo valor da coluna)' "$(jv "$J" "d['imagens']['503']")" 'None'

echo "-- Conserto (Planejador, 24/09): banco de produção SEM a coluna imagem ainda -> 200 com null, nunca 500"
# Reproduz o clientes.sqlite de produção ANTES do Plano 299: tabela `produtos` existe
# (o webhook já rodou), mas a coluna `imagem` só nasce no PRÓXIMO webhook/seed — a
# leitura tem de se proteger sozinha, não pode depender de alguém ter escrito primeiro.
sqlite3 "$W/clientes-sem-coluna.sqlite" "CREATE TABLE produtos (id INTEGER PRIMARY KEY, pai_id INTEGER, nome TEXT, sku TEXT, ativo INTEGER, removido INTEGER NOT NULL DEFAULT 0, disponivel INTEGER, preco_cheio REAL, preco_promocional REAL, preco_venda REAL, estoque_quantidade INTEGER, canonical_path TEXT, data_modificacao TEXT, origem TEXT NOT NULL DEFAULT 'webhook', updated_at TEXT)"
sqlite3 "$W/clientes-sem-coluna.sqlite" "INSERT INTO produtos(id,pai_id,nome) VALUES (700, NULL, 'Camiseta Sem Coluna Ainda')"
check 'fixture: a coluna imagem de fato NÃO existe ainda' \
  "$(sqlite3 "$W/clientes-sem-coluna.sqlite" "SELECT COUNT(*) FROM pragma_table_info('produtos') WHERE name='imagem'")" 0

W2="$(mktemp -d)"; mkdir -p "$W2/sessions"; PORT2="${PROD_IMG_PORT2:-8297}"
cat > "$W2/painel-config.php" <<PHP
<?php return [
 'APP_NAME'=>'t','OWNER_EMAIL'=>'admin@teste.local','OWNER_NAME'=>'Admin Teste',
 'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
 'CLIENTES_DB_PATH'=>'$W/clientes-sem-coluna.sqlite','LOJA_WEBHOOK_TOKEN'=>'t','OP_TOKEN_SECRET'=>'t',
 'OP_BASE_URL'=>'http://127.0.0.1:$PORT2/op.php','SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,
 'SESSION_ABSOLUTE'=>86400,'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,
 'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'',
 'GOOGLE_CLIENT_ID'=>'x',
 'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP
if (echo >/dev/tcp/127.0.0.1/"$PORT2") 2>/dev/null; then echo "porta $PORT2 ocupada — use PROD_IMG_PORT2"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W2/painel-config.php" php -S "127.0.0.1:$PORT2" -t "$WEB" >>"$W/srv.log" 2>&1 & SRV2_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT2) 2>/dev/null; then break; fi; sleep .1; done
  R2="$(curl -s -o "$J" -w '%{http_code}' -b 'PAINELSID=admin' "http://127.0.0.1:$PORT2/api/produtos_imagens.php?ids=700")"
  check 'banco sem a coluna -> 200 (nunca 500)' "$R2" 200
  check 'banco sem a coluna -> imagens:{700:null}, ok:true' "$(jv "$J" "d")" "{'ok': True, 'imagens': {'700': None}}"
  check 'a coluna passou a existir (o mesmo ALTER idempotente do webhook, disparado pela leitura)' \
    "$(sqlite3 "$W/clientes-sem-coluna.sqlite" "SELECT COUNT(*) FROM pragma_table_info('produtos') WHERE name='imagem'")" 1
  kill "$SRV2_PID" 2>/dev/null || true
fi
rm -rf "$W2"

echo "-- Mutação real (Plano 299): tirar 'AND pai_id IS NULL' deixa vazar imagem de VARIAÇÃO"
WM="$(mktemp -d)"; cp -R "$WEB" "$WM/web"
cat > "$WM/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = 'SELECT id, imagem FROM produtos WHERE id IN ($ph) AND pai_id IS NULL';
$mutado = 'SELECT id, imagem FROM produtos WHERE id IN ($ph)';   // MUTAÇÃO: sem o filtro
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação: não achei a query pra tirar o filtro (mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM/mutar.php" "$WM/web/api/produtos_imagens.php"
PORT_MUT="${PROD_IMG_PORT_MUT:-8298}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT") 2>/dev/null; then echo "porta $PORT_MUT ocupada — use PROD_IMG_PORT_MUT"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT" -t "$WM/web" >>"$W/srv.log" 2>&1 & SRV_MUT_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT) 2>/dev/null; then break; fi; sleep .1; done
  R_MUT="$(curl -s -o "$J" -w '%{http_code}' -b 'PAINELSID=admin' "http://127.0.0.1:$PORT_MUT/api/produtos_imagens.php?ids=503")"
  check 'MUTAÇÃO CONFIRMADA: sem o filtro, a variação 503 vaza a imagem' "$(jv "$J" "d['imagens']['503']")" 'https://vazou-de-uma-variacao.png'
  kill "$SRV_MUT_PID" 2>/dev/null || true
fi
rm -rf "$WM"

echo "-- Mutação real (conserto do Planejador): tirar a chamada de _produtos_tem_imagem() volta o 500"
sqlite3 "$W/clientes-sem-coluna-2.sqlite" "CREATE TABLE produtos (id INTEGER PRIMARY KEY, pai_id INTEGER, nome TEXT, sku TEXT, ativo INTEGER, removido INTEGER NOT NULL DEFAULT 0, disponivel INTEGER, preco_cheio REAL, preco_promocional REAL, preco_venda REAL, estoque_quantidade INTEGER, canonical_path TEXT, data_modificacao TEXT, origem TEXT NOT NULL DEFAULT 'webhook', updated_at TEXT)"
sqlite3 "$W/clientes-sem-coluna-2.sqlite" "INSERT INTO produtos(id,pai_id,nome) VALUES (701, NULL, 'Camiseta Mutação')"
WM2="$(mktemp -d)"; cp -R "$WEB" "$WM2/web"
cat > "$WM2/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = 'if ($tem && _produtos_tem_imagem($pdo)) {';
$mutado = 'if ($tem) {   /* MUTAÇÃO — tirou a checagem/ALTER antes do SELECT */';
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação: não achei a checagem de _produtos_tem_imagem() pra tirar (mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM2/mutar.php" "$WM2/web/api/produtos_imagens.php"
W3="$(mktemp -d)"; mkdir -p "$W3/sessions"; PORT_MUT2="${PROD_IMG_PORT_MUT2:-8296}"
cat > "$W3/painel-config.php" <<PHP
<?php return [
 'APP_NAME'=>'t','OWNER_EMAIL'=>'admin@teste.local','OWNER_NAME'=>'Admin Teste',
 'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
 'CLIENTES_DB_PATH'=>'$W/clientes-sem-coluna-2.sqlite','LOJA_WEBHOOK_TOKEN'=>'t','OP_TOKEN_SECRET'=>'t',
 'OP_BASE_URL'=>'http://127.0.0.1:$PORT_MUT2/op.php','SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,
 'SESSION_ABSOLUTE'=>86400,'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,
 'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'',
 'GOOGLE_CLIENT_ID'=>'x',
 'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT2") 2>/dev/null; then echo "porta $PORT_MUT2 ocupada — use PROD_IMG_PORT_MUT2"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W3/painel-config.php" php -S "127.0.0.1:$PORT_MUT2" -t "$WM2/web" >>"$W/srv.log" 2>&1 & SRV_MUT2_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT2) 2>/dev/null; then break; fi; sleep .1; done
  R_MUT2="$(curl -s -o "$J" -w '%{http_code}' -b 'PAINELSID=admin' "http://127.0.0.1:$PORT_MUT2/api/produtos_imagens.php?ids=701")"
  check 'MUTAÇÃO CONFIRMADA: sem _produtos_tem_imagem(), banco sem a coluna volta a dar 500' "$R_MUT2" 500
  kill "$SRV_MUT2_PID" 2>/dev/null || true
fi
rm -rf "$WM2" "$W3"

if [ "$falhas" -gt 0 ]; then
  echo "test-produtos-imagens: $falhas FALHA(S)"; echo "--- servidor ---"; tail -60 "$W/srv.log"; exit 1
fi
echo "test-produtos-imagens: TODOS OS CHECKS PASSARAM"
