#!/usr/bin/env bash
# Teste do cache de LEITURA em api/loja_proxy.php (Plano 225): reabrir o estoque do mesmo
# produto refazia 1+2N chamadas à Loja Integrada a cada clique — este teste prova o
# COMPORTAMENTO do cache, não a integração com a LI real (sem credencial aqui, de propósito).
# Mesmo espírito de deploy/test-clientes-publico.sh e deploy/test-loja-vendas.sh: monta um
# config + banco sintéticos, sobe `php -S`, forja sessão e confere a resposta HTTP.
#
# Como o teste NÃO fala com a LI de verdade (LOJA_API_KEY vazia -> loja_get() devolve status 0
# sem rede, na hora), ele cobre os dois lados por caminhos diferentes:
#   · leitura do cache (HIT/MISS/chaves por path): semeando o arquivo de cache com a MESMA
#     função de produção (loja_cache_write, via `php -r` requerendo loja_client.php) — não
#     duplica o algoritmo de hash em bash;
#   · "resposta não-200 nunca vira cache": pelo caminho REAL (upstream indisponível -> 502),
#     sem mock nenhum — é o código de produção mesmo que está sendo exercitado.
#
# Os 3 casos de segurança (401/403/400 sem gravar cache) são os que importam mais: provam que
# o cache entra DEPOIS das checagens de auth/papel/whitelist e não virou um jeito de burlá-las.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8179
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/priv"
CACHE_DIR="$W/priv/cache-loja"

falhas=0
check() { # nome, got, esperado
  if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi
}
n_arquivos_cache() { find "$CACHE_DIR" -type f 2>/dev/null | wc -l | tr -d ' '; }

cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'t@t.t','OWNER_NAME'=>'t',
  'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W/priv','FICHA_DIR'=>'$W',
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
# Cria o app.sqlite (tabela users) via o mesmo truque dos outros testes: um POST com token
# errado no webhook de produto já dispara o db_migrate.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE active=1 LIMIT 1")"
# 2º usuário SEM acesso a ACCESS['loja']. Era 'membro', que o Plano 255 traduz para
# 'midia' — e o Plano 257 deu `loja` à mídia (ela ganhou a aba Produtos). Passou a ser
# 'ficha', o papel que continua fora da lista.
sqlite3 "$W/app.sqlite" "INSERT INTO users (email, name, role, active) VALUES ('sem-acesso@t.t','sem acesso','ficha',1)"
UID_SEM="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='sem-acesso@t.t'")"

sessao() { # uid, sufixo do cookie
  printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$1" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_$2"
}
sessao "$UID_ADMIN" t225a
sessao "$UID_SEM"   t225b

xcache() { # url -> valor do header X-Cache
  curl -s -D - -o /dev/null -b "PAINELSID=t225a" "$1" | grep -i '^X-Cache:' | tr -d '\r' | sed 's/^X-Cache: //'
}

# --- semeia o cache com a MESMA função de produção (loja_cache_write), sem duplicar o hash ---
seed() { # path_completo(sem prefixo do host), body_json -> imprime o caminho do arquivo gravado
  php -r '
    require $argv[1] . "/inc/loja_client.php";
    $GLOBALS["CFG"] = ["PRIV_DIR" => $argv[2]];
    $dir  = loja_cache_dir();
    $file = $dir . sha1($argv[3]) . ".json";
    loja_cache_write($dir, $file, $argv[4]);
    echo $file;
  ' "$WEB" "$W/priv" "$1" "$2"
}
envelhecer() { # arquivo, segundos atrás -> volta o mtime pra simular expiração sem esperar o TTL
  php -r 'touch($argv[1], time() - (int)$argv[2]);' "$1" "$2"
}

### 1) sem sessão -> 401, nada gravado
check "sem sessão -> 401" \
  "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_estoque/1")" "401"
check "sem sessão: nada no cache" "$(n_arquivos_cache)" "0"

### 2) papel sem permissão -> 403, nada gravado
check "papel sem permissão -> 403" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b "PAINELSID=t225b" "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_estoque/1")" "403"
check "403: nada no cache" "$(n_arquivos_cache)" "0"

### 3) recurso fora da whitelist -> 400, nada gravado (mesmo caso que motivou a saída de 'pedido', plano 174)
check "recurso fora da whitelist -> 400" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b "PAINELSID=t225a" "http://127.0.0.1:$PORT/api/loja_proxy.php?path=pedido/1")" "400"
check "400: nada no cache" "$(n_arquivos_cache)" "0"

### 4) resposta não-200 (aqui: LI sem credencial -> upstream indisponível, 502 REAL) nunca vira cache
check "sem credencial de LI -> 502 (upstream indisponível)" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b "PAINELSID=t225a" "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_estoque/999")" "502"
check "502: nada gravado no cache" "$(n_arquivos_cache)" "0"
check "502: a chamada seguinte continua MISS (não grudou)" \
  "$(xcache "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_estoque/999")" "MISS"

### 5) 2ª chamada idêntica dentro do TTL -> HIT, com o corpo cacheado
BODY_A='{"ok":true,"status":200,"data":{"id":1,"quantidade":7}}'
seed "produto_estoque/1" "$BODY_A" > /dev/null
OUT_A="$(curl -s -b "PAINELSID=t225a" "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_estoque/1")"
check "dentro do TTL: devolve o corpo cacheado" "$OUT_A" "$BODY_A"
check "dentro do TTL -> X-Cache: HIT" \
  "$(xcache "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_estoque/1")" "HIT"

### 6) paths diferentes -> chaves diferentes (um não serve o outro)
BODY_B='{"ok":true,"status":200,"data":{"id":2,"quantidade":3}}'
seed "produto_estoque/2" "$BODY_B" > /dev/null
OUT_B="$(curl -s -b "PAINELSID=t225a" "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_estoque/2")"
check "path diferente: corpo próprio, não o do path 1" "$OUT_B" "$BODY_B"

### 7) TTL vencido -> volta a MISS (o dado não fica preso; sem credencial, a chamada real dá 502)
FILE_C="$(seed "produto_estoque/3" '{"ok":true,"status":200,"data":{"id":3,"quantidade":9}}')"
envelhecer "$FILE_C" 70   # produto_estoque tem TTL de 60s — 70s atrás já venceu
check "cache vencido (>60s) -> X-Cache: MISS" \
  "$(xcache "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_estoque/3")" "MISS"

### 8) produto_preco (Plano 300) tem o MESMO TTL curto de produto_estoque (60s) — a
### ficha lê preço AO VIVO por essa rota, e "diverge" só é confiável com dado fresco.
BODY_D='{"ok":true,"status":200,"data":{"id":4,"cheio":"79.90"}}'
FILE_D="$(seed "produto_preco/4" "$BODY_D")"
check "produto_preco: dentro do TTL -> X-Cache: HIT" \
  "$(xcache "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_preco/4")" "HIT"
envelhecer "$FILE_D" 70
check "produto_preco: cache vencido (>60s) -> X-Cache: MISS (mesmo TTL de produto_estoque)" \
  "$(xcache "http://127.0.0.1:$PORT/api/loja_proxy.php?path=produto_preco/4")" "MISS"

if [ "$falhas" = 0 ]; then echo "test-loja-proxy-cache: TODOS OS CHECKS PASSARAM"; else echo "test-loja-proxy-cache: $falhas CHECK(S) FALHARAM"; exit 1; fi

# PROVA POR MUTAÇÃO (à mão, fora do CI):
#   em web/api/loja_proxy.php, troque `if ($st === 200)` por `if (true)` antes do loja_cache_write.
#   O check "502: nada gravado no cache" TEM de falhar (o 502 sem credencial passaria a cachear).
#   Se continuar verde, o guard de status não está mais protegendo — conserte antes de seguir.
