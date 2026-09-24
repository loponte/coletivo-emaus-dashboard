#!/usr/bin/env bash
# Plano 296 — api/produto_acoes.php contra uma Loja Integrada FALSA e um Bling FALSO,
# de ponta a ponta (HTTP real, não string em arquivo). Os dois falsos REJEITAM (400)
# formato errado — lição do idsProdutos[] do Plano 295: um fake bonzinho demais não
# pega o mesmo tipo de defeito que o Bling/LI reais pegariam.
#
# O que este teste prova:
#  1. portões: sem sessão 401; EDICAO_PRODUTO='off' recusa TODO mundo (até admin) 403;
#     'admin' libera só admin (gestor 403); 'on' libera admin E gestor (PRODUTO_EDITORES);
#     vendedor NUNCA edita em nenhum modo; csrf errado 403; ação desconhecida 400.
#  2. nome/ativo (produto PAI, LI): GET real + PUT com TODOS os campos da whitelist —
#     o fake da LI REJEITA (400) se faltar campo da spec OU sobrar campo só-leitura
#     (preco_cheio/estoque_quantidade/id/resource_uri) — não é fingir que aceita.
#  3. preco (variação, LI): PUT parcial em /produto_preco/{id} — fake rejeita campo
#     que não é cheio/promocional/custo/sob_consulta; validações (cheio<=0,
#     promocional>=cheio) batem 400 SEM chamar a LI.
#  4. estoque (variação, BLING): resolve SKU->id pelo espelho local, POST /estoques —
#     fake do Bling rejeita produto.id que não é int, deposito.id != 655950089,
#     operacao fora de B/E/S, quantidade não numérica, observacoes vazia; motivo
#     obrigatório (3-120 chars) valida ANTES de chegar no Bling.
#  5. imagem_add/imagem_remover (LI): POST/DELETE /produto_imagem — principal=true SEM
#     posicao=0 é rejeitado pelo fake (regra da própria API); URL não-https ou IP direto
#     nem chega a tentar rede (SSRF).
#  6. dry_run:true devolve o preview {method,url,body} e NÃO toca rede de escrita (GET
#     de leitura continua acontecendo) — nenhum PUT/POST no log dos fakes.
#  7. cache: escrita bem-sucedida apaga o cache de leitura do loja_proxy (arquivo) e o
#     bling_cache 'estoques_saldos:*' que contenha o id.
#  8. audit() grava antes/depois em toda escrita real; NUNCA em dry_run.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${PROD_ACOES_PORT:-8296}"; BLING_PORT="${PROD_ACOES_BLING_PORT:-8297}"; LI_PORT="${PROD_ACOES_LI_PORT:-8298}"
for pt in "$PORT" "$BLING_PORT" "$LI_PORT"; do
  if (echo >/dev/tcp/127.0.0.1/"$pt") 2>/dev/null; then echo "porta $pt ocupada — use PROD_ACOES_PORT/PROD_ACOES_BLING_PORT/PROD_ACOES_LI_PORT"; exit 1; fi
done
trap 'kill "${SRV_PID:-0}" "${BLING_PID:-0}" "${LI_PID:-0}" "${SRV_MUT_PID:-0}" "${SRV_MUT2_PID:-0}" 2>/dev/null || true; rm -rf "$W" "${WM:-}" "${WM2:-}"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/bling" "$W/li"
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
 'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'k','LOJA_APP_KEY'=>'a',
 'LOJA_API_BASE'=>'http://127.0.0.1:$LI_PORT/v1',
 'GOOGLE_CLIENT_ID'=>'x','MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
 'BLING_CLIENT_ID'=>'cid','BLING_CLIENT_SECRET'=>'secret','BLING_API_BASE'=>'http://127.0.0.1:$BLING_PORT',
 'BLING_TOKEN_PATH'=>'$W/bling_token.json','BLING_LOJA_ID'=>203136992,'BLING_THROTTLE_S'=>0.001,
 'BLING_VENDEDORES'=>[],
 'EDICAO_PRODUTO'=>'EDICAO_PRODUTO_PLACEHOLDER',
];
PHP
set_edicao(){ sed -i.bak "s/'EDICAO_PRODUTO'=>'[a-zA-Z_]*'/'EDICAO_PRODUTO'=>'$1'/" "$W/painel-config.php"; }
set_edicao 'off'
printf '%s' '{"access_token":"tok","refresh_token":"ref","expires_in":21600,"obtido_em":9999999999}' > "$W/bling_token.json"

sqlite3 "$W/clientes.sqlite" "CREATE TABLE clientes(id INTEGER PRIMARY KEY,email TEXT,nome TEXT,tipo TEXT,origem TEXT)"
PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db();' "$WEB/inc/bootstrap.php"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(501,'CAM-EMAUS-G','Camiseta Emaús G','camiseta emaus g',79.9,'A','V')"
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('admin@t.local','Admin','admin',1),('gestor@t.local','Gestor','gestor',1),('vend@t.local','Vendedor','vendedor',1)"
mk_session(){ local now; now="$(date +%s)"; printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf296";' "$2" "$now" "$now" > "$1"; }
mk_session "$W/sessions/sess_admin" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='admin@t.local'")"
mk_session "$W/sessions/sess_gestor" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='gestor'")"
mk_session "$W/sessions/sess_vend" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='vendedor'")"

# ---------------- LI falsa: REJEITA formato errado, não só "aceita tudo" ----------------
cat > "$W/li/router.php" <<'PHP'
<?php
header('Content-Type: application/json');
$w = getenv('ACOES_W'); $path = preg_replace('#^/v1#', '', parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH)); $m = $_SERVER['REQUEST_METHOD'];
function out($d, $s = 200) { http_response_code($s); if ($d === null) exit; exit(json_encode($d)); }
file_put_contents("$w/li/log.txt", "$m $path\n", FILE_APPEND);
if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'chave_api k aplicacao a') out(['error' => 'auth'], 401);

$PRODUTO_PAI = ['id' => 501, 'resource_uri' => '/api/v1/produto/501/', 'nome' => 'Camiseta Emaús',
  'apelido' => 'camiseta-emaus', 'sku' => 'CAM-EMAUS', 'ativo' => true, 'bloqueado' => false,
  'categorias' => [1], 'data_criacao' => '2026-01-01T00:00:00', 'data_modificacao' => '2026-01-01T00:00:00',
  'destaque' => false, 'imagem_principal' => null, 'imagens' => [], 'largura' => null, 'marca' => null,
  'pai' => null, 'peso' => null, 'profundidade' => null, 'ncm' => null, 'gtin' => null, 'mpn' => null,
  'removido' => false, 'tipo' => 'normal', 'url_video_youtube' => '', 'usado' => false, 'altura' => null,
  // campos SÓ-LEITURA — se voltarem no PUT, é bug (o fake tem de rejeitar):
  'preco_cheio' => 79.9, 'preco_custo' => 30.0, 'preco_promocional' => null, 'preco_sob_consulta' => false,
  'estoque_quantidade' => 10, 'estoque_gerenciado' => true, 'seo' => ['title' => 'x'], 'tags' => [],
  'variacoes' => [], 'grades' => [], 'url' => 'https://x/y', 'id_externo' => null];

if ($m === 'GET' && $path === '/produto/501') out($PRODUTO_PAI);
if ($m === 'GET' && $path === '/produto/404') out(['error' => 'não encontrado'], 404);

if ($m === 'PUT' && preg_match('#^/produto/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  $whitelist = ['altura', 'apelido', 'ativo', 'bloqueado', 'categorias', 'data_criacao', 'data_modificacao',
    'destaque', 'imagem_principal', 'imagens', 'largura', 'marca', 'nome', 'pai', 'peso', 'profundidade',
    'ncm', 'gtin', 'mpn', 'removido', 'sku', 'tipo', 'url_video_youtube', 'usado'];
  $chaves = array_keys($body); sort($chaves);
  $esperado = $whitelist; sort($esperado);
  if ($chaves !== $esperado) {
    $faltando = array_values(array_diff($esperado, $chaves));
    $sobrando = array_values(array_diff($chaves, $esperado));
    out(['error' => ['description' => 'formato errado: faltando=' . implode(',', $faltando) . ' sobrando(só-leitura vazando)=' . implode(',', $sobrando)]], 400);
  }
  file_put_contents("$w/li/put-produto-$id.json", json_encode($body));
  out(null, 200);
}
// Plano 296 (achado do Planejador na bancada de produção, 24/09) — a spec de
// produto_preco devolve e exige o OBJETO INTEIRO (cheio, custo, promocional,
// sob_consulta); GET fixo pra toda variação (custo=30.00 — é o valor que o teste prova
// que sobrevive a uma edição que só muda o cheio).
if ($m === 'GET' && preg_match('#^/produto_preco/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  out(['id' => $id, 'produto' => "/api/v1/produto/$id", 'resource_uri' => "/api/v1/produto_preco/$id",
    'cheio' => '79.90', 'custo' => '30.00', 'promocional' => null, 'sob_consulta' => false]);
}
if ($m === 'PUT' && preg_match('#^/produto_preco/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  // Plano 296 (decisão do Loponte, 24/09) — id 999 simula o degrau 1 (LI) falhando, pra
  // provar que nada mais é gravado quando o PRIMEIRO passo já recusa.
  if ($id === 999) out(['error' => ['description' => 'recusado de propósito (teste de falha no degrau 1 — LI)']], 400);
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  // formato errado = SUBSTITUIÇÃO incompleta: falta custo/promocional/sob_consulta (o
  // defeito real achado na bancada — mandar só {cheio} risca zerar custo/promocional).
  $esperado = ['cheio', 'custo', 'promocional', 'sob_consulta']; sort($esperado);
  $chaves = array_keys($body); sort($chaves);
  if ($chaves !== $esperado) {
    out(['error' => ['description' => 'formato errado: produto_preco exige o objeto INTEIRO (cheio, custo, promocional, sob_consulta) — veio ' . implode(',', array_keys($body))]], 400);
  }
  if (!isset($body['cheio']) || !is_numeric($body['cheio'])) out(['error' => ['description' => 'formato errado: cheio ausente/não numérico']], 400);
  file_put_contents("$w/li/put-preco-$id.json", json_encode($body));
  out(['id' => $id, 'cheio' => (string) $body['cheio']], 200);
}
if ($m === 'POST' && $path === '/produto_imagem/') {
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  foreach (['imagem_url', 'produto', 'principal', 'posicao', 'mime'] as $campo) {
    if (!array_key_exists($campo, $body)) out(['error' => ['description' => "formato errado: falta '$campo'"]], 400);
  }
  if (!preg_match('#^/api/v1/produto/\d+$#', (string) $body['produto'])) out(['error' => ['description' => "formato errado: 'produto' tem de ser a URI /api/v1/produto/{id}, veio '{$body['produto']}'"]], 400);
  if (!empty($body['principal']) && (int) $body['posicao'] !== 0) out(['error' => ['description' => "formato errado: principal=true exige posicao=0 (regra da própria API)"]], 400);
  file_put_contents("$w/li/post-imagem.json", json_encode($body));
  out(['id' => 777, 'imagem_url' => $body['imagem_url'], 'produto' => $body['produto']], 201);
}
if ($m === 'DELETE' && preg_match('#^/produto_imagem/(\d+)$#', $path, $x)) {
  file_put_contents("$w/li/delete-imagem-{$x[1]}.txt", '1');
  out(null, 204);
}
out(['error' => 'rota desconhecida'], 404);
PHP

# ---------------- Bling falso: REJEITA formato errado do POST /estoques ----------------
cat > "$W/bling/router.php" <<'PHP'
<?php
header('Content-Type: application/json');
if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'Bearer tok') { http_response_code(401); exit('{}'); }
$w = getenv('ACOES_W'); $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH); $m = $_SERVER['REQUEST_METHOD'];
function out($d, $s = 200) { http_response_code($s); exit(json_encode($d)); }
file_put_contents("$w/bling/log.txt", "$m $path\n", FILE_APPEND);
if ($m === 'POST' && $path === '/estoques') {
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  $erros = [];
  if (!isset($body['produto']['id']) || !is_int($body['produto']['id'])) $erros[] = 'produto.id (tem de ser inteiro)';
  if (($body['deposito']['id'] ?? null) !== 655950089) $erros[] = 'deposito.id (tem de ser 655950089, o único depósito da conta)';
  if (!in_array($body['operacao'] ?? null, ['B', 'E', 'S'], true)) $erros[] = 'operacao (B/E/S)';
  if (!isset($body['quantidade']) || !is_numeric($body['quantidade'])) $erros[] = 'quantidade (numérica)';
  if (empty($body['observacoes'])) $erros[] = 'observacoes (obrigatório — é a auditoria dentro do próprio Bling)';
  if ($erros) out(['error' => ['description' => 'formato errado: ' . implode(' · ', $erros)]], 400);
  file_put_contents("$w/bling/post-estoques.json", json_encode($body));
  out(['data' => ['id' => 999]], 201);
}
// Plano 296 (decisão do Loponte, 24/09) — vínculo da loja: GET pra achar o id do
// vínculo, PUT pra mudar o preço da loja. O fake REJEITA um PUT sem 'loja'/'produto'
// no body (formato errado). `codigo` = id da variação na LI — é ele que
// produto_bling_vinculo_buscar() casa agora (achado de produção: BLING_LOJA_ID não
// existe fora de teste, e não dá pra criar essa chave — ver o comentário na função).
if ($m === 'GET' && $path === '/produtos/lojas') {
  parse_str($_SERVER['QUERY_STRING'] ?? '', $q);
  $idProduto = (int) ($q['idProduto'] ?? 0);
  if ($idProduto === 501) {
    out(['data' => [['id' => 8001, 'codigo' => '501', 'preco' => 79.9, 'loja' => ['id' => 203136992],
      'produto' => ['id' => 501], 'promocao' => null]]]);
  }
  if ($idProduto === 503) {
    // vínculo existe (GET ok), mas o PUT vai recusar de propósito — simula o degrau 2
    // (vínculo) falhando DEPOIS do degrau 1 (LI) já ter gravado.
    out(['data' => [['id' => 8003, 'codigo' => '503', 'preco' => 50.0, 'loja' => ['id' => 203136992],
      'produto' => ['id' => 503], 'promocao' => null]]]);
  }
  if ($idProduto === 504) {
    // vínculo existe e o PUT vai FUNCIONAR — quem falha aqui é o degrau 3 (PATCH da
    // base), simulando os dois primeiros já gravados.
    out(['data' => [['id' => 8004, 'codigo' => '504', 'preco' => 60.0, 'loja' => ['id' => 203136992],
      'produto' => ['id' => 504], 'promocao' => null]]]);
  }
  if ($idProduto === 505) {
    // Plano 296 (bancada) — vínculo existe, mas o `codigo` NÃO bate com o produto_id
    // da variação (505): simula o "sem match" que a decisão de produção descobriu.
    out(['data' => [['id' => 8005, 'codigo' => 'OUTRO-PRODUTO', 'preco' => 40.0, 'loja' => ['id' => 203136992],
      'produto' => ['id' => 999999], 'promocao' => null]]]);
  }
  out(['data' => []]);
}
if ($m === 'PUT' && preg_match('#^/produtos/lojas/(\d+)$#', $path, $x)) {
  if ((int) $x[1] === 8003) out(['error' => ['description' => 'recusado de propósito (teste de falha no degrau 2 — vínculo)']], 400);
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  if (array_key_exists('id', $body)) out(['error' => ['description' => "formato errado: 'id' não pode voltar no PUT do vínculo"]], 400);
  if (!isset($body['loja']['id']) || !isset($body['produto']['id'])) out(['error' => ['description' => "formato errado: falta 'loja'/'produto' no body do vínculo"]], 400);
  if (!isset($body['preco']) || !is_numeric($body['preco'])) out(['error' => ['description' => 'formato errado: preco ausente/não numérico']], 400);
  file_put_contents("$w/bling/put-vinculo-{$x[1]}.json", json_encode($body));
  out(['data' => ['id' => (int) $x[1]] + $body], 200);
}
// Degrau 3 — PATCH do preço BASE/balcão: a spec do endpoint é "altera parcialmente, só
// os campos informados" — o fake REJEITA qualquer campo além de 'preco' (ninguém pode
// mandar o produto inteiro por engano, isso seria um PUT disfarçado) e REJEITA preco
// como string (tem de ser numérico de verdade).
if ($m === 'PATCH' && preg_match('#^/produtos/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  if ($id === 504) out(['error' => ['description' => 'recusado de propósito (teste de falha no degrau 3 — base/balcão)']], 400);
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  if (array_keys($body) !== ['preco']) out(['error' => ['description' => "formato errado: o PATCH só pode ter 'preco' — " . implode(',', array_keys($body)) . ' veio a mais']], 400);
  if (!is_numeric($body['preco']) || is_string($body['preco'])) out(['error' => ['description' => 'formato errado: preco tem de ser numérico, não string']], 400);
  file_put_contents("$w/bling/patch-base-$id.json", json_encode($body));
  out(['data' => ['id' => $id, 'preco' => $body['preco']]], 200);
}
out(['error' => ['description' => 'rota desconhecida']], 404);
PHP

ACOES_W="$W" php -S "127.0.0.1:$LI_PORT" -t "$W/li" "$W/li/router.php" >>"$W/srv.log" 2>&1 & LI_PID=$!
ACOES_W="$W" php -S "127.0.0.1:$BLING_PORT" -t "$W/bling" "$W/bling/router.php" >>"$W/srv.log" 2>&1 & BLING_PID=$!
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" >>"$W/srv.log" 2>&1 & SRV_PID=$!
for pt in "$PORT" "$BLING_PORT" "$LI_PORT"; do for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$pt) 2>/dev/null; then break; fi; sleep .1; done; done

BASE="http://127.0.0.1:$PORT/api/produto_acoes.php"; J="$W/resp.json"
post(){ local json="$1" cookie="${2:-PAINELSID=admin}"; curl -s -o "$J" -w '%{http_code}' -b "$cookie" -H 'Content-Type: application/json' --data-binary "$json" "$BASE"; }

echo "-- portões: sem sessão, EDICAO_PRODUTO off/admin/on, csrf, ação desconhecida"
check 'sem sessão -> 401' "$(curl -s -o "$J" -w '%{http_code}' -H 'Content-Type: application/json' -d '{"action":"nome"}' "$BASE")" 401
check "off: admin -> 403" "$(post '{"action":"nome","produto_id":501,"nome":"X","csrf":"csrf296"}' PAINELSID=admin)" 403
check "off: gestor -> 403" "$(post '{"action":"nome","produto_id":501,"nome":"X","csrf":"csrf296"}' PAINELSID=gestor)" 403
set_edicao 'admin'
check "admin: admin -> não-403 (passa do portão)" "$([ "$(post '{"action":"nome","produto_id":501,"nome":"Camiseta Emaús","csrf":"csrf296","dry_run":true}' PAINELSID=admin)" != 403 ] && echo sim || echo nao)" sim
check "admin: gestor -> 403" "$(post '{"action":"nome","produto_id":501,"nome":"X","csrf":"csrf296"}' PAINELSID=gestor)" 403
check "admin: vendedor -> 403" "$(post '{"action":"nome","produto_id":501,"nome":"X","csrf":"csrf296"}' PAINELSID=vend)" 403
set_edicao 'on'
check "on: gestor -> não-403 (PRODUTO_EDITORES)" "$([ "$(post '{"action":"nome","produto_id":501,"nome":"Camiseta Emaús","csrf":"csrf296","dry_run":true}' PAINELSID=gestor)" != 403 ] && echo sim || echo nao)" sim
check "on: vendedor -> 403 (nunca edita, em nenhum modo)" "$(post '{"action":"nome","produto_id":501,"nome":"X","csrf":"csrf296"}' PAINELSID=vend)" 403
check 'csrf errado -> 403' "$(post '{"action":"nome","produto_id":501,"nome":"X","csrf":"errado"}')" 403
check 'ação desconhecida -> 400' "$(post '{"action":"apagar_tudo","csrf":"csrf296"}')" 400

echo "-- dry_run: preview sem tocar rede de escrita"
rm -f "$W/li/put-produto-501.json"
: > "$W/li/log.txt"   # zera pra contar só os GETs desta seção (os checks de portão acima já dispararam dry_run também)
check 'dry_run nome -> 200' "$(post '{"action":"nome","produto_id":501,"nome":"Camiseta Nova","csrf":"csrf296","dry_run":true}')" 200
check 'preview tem method PUT'    "$(jv "$J" "d['preview']['method']")" PUT
check 'preview tem o nome novo'   "$(jv "$J" "d['preview']['body']['nome']")" 'Camiseta Nova'
check 'dry_run NÃO escreveu na LI' "$([ -f "$W/li/put-produto-501.json" ] && echo sim || echo nao)" nao
check 'GET de leitura aconteceu (dry_run só barra ESCRITA)' "$(grep -cF 'GET /produto/501' "$W/li/log.txt")" 1

echo "-- nome/ativo (produto PAI): GET+mescla+PUT com TODOS os campos, nada só-leitura"
check 'editar nome -> 200' "$(post '{"action":"nome","produto_id":501,"nome":"Camiseta Emaús Premium","csrf":"csrf296"}')" 200
check 'PUT chegou na LI (fake aceitou o formato)' "$([ -f "$W/li/put-produto-501.json" ] && echo sim || echo nao)" sim
check 'PUT tem o nome novo' "$(jv "$W/li/put-produto-501.json" "d['nome']")" 'Camiseta Emaús Premium'
check 'PUT preservou o sku (não mudou)' "$(jv "$W/li/put-produto-501.json" "d['sku']")" 'CAM-EMAUS'
check 'PUT NÃO tem preco_cheio (o fake teria rejeitado se tivesse)' "$(jv "$W/li/put-produto-501.json" "'preco_cheio' in d")" False
check 'audit gravou nome' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='produto_editar_nome'")" 1
check 'nome curto (1 char) -> 400 sem chamar a LI' "$(post '{"action":"nome","produto_id":501,"nome":"A","csrf":"csrf296"}')" 400

echo "-- preco (variação): TRIPLO-WRITE — LI (site) + vínculo do Bling + preço BASE/balcão (PATCH)"
check 'sem sku -> 400' "$(post '{"action":"preco","produto_id":501,"cheio":89.90,"csrf":"csrf296"}')" 400
check 'preço válido -> 200' "$(post '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":89.90,"promocional":79.90,"csrf":"csrf296"}')" 200
check 'PUT na LI tem o objeto INTEIRO (achado da bancada: a spec exige SUBSTITUIÇÃO)' "$(jv "$W/li/put-preco-501.json" "sorted(d.keys())")" "['cheio', 'custo', 'promocional', 'sob_consulta']"
check 'PUT na LI PRESERVA o custo do GET (não veio da tela, não pode zerar)' "$(jv "$W/li/put-preco-501.json" "d['custo']")" 30
check 'PUT na LI tem o promocional novo' "$(jv "$W/li/put-preco-501.json" "d['promocional']")" 79.9
check 'GET produtos/lojas achou o vínculo (pelo codigo, não por config)' "$(grep -cF 'GET /produtos/lojas' "$W/bling/log.txt")" 1
check 'PUT do vínculo SEM id' "$(jv "$W/bling/put-vinculo-8001.json" "'id' in d")" False
check 'PUT do vínculo preservou loja/produto' "$(jv "$W/bling/put-vinculo-8001.json" "d['loja']['id']")" 203136992
check 'PUT do vínculo tem o preço novo' "$(jv "$W/bling/put-vinculo-8001.json" "d['preco']")" 89.9
check 'PATCH do preço BASE aconteceu (sem interruptor — é sempre os 3)' "$([ -f "$W/bling/patch-base-501.json" ] && echo sim || echo nao)" sim
check 'PATCH do preço BASE só tem "preco" (nada de produto inteiro)' "$(jv "$W/bling/patch-base-501.json" "list(d.keys())")" "['preco']"
check 'PATCH do preço BASE tem o valor novo' "$(jv "$W/bling/patch-base-501.json" "d['preco']")" 89.9
check 'cheio<=0 -> 400 sem chamar a LI' "$(post '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":0,"csrf":"csrf296"}')" 400
check 'promocional >= cheio -> 400' "$(post '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":50,"promocional":60,"csrf":"csrf296"}')" 400
check 'sku que não existe no espelho do Bling -> 404, sem quebrar' "$(post '{"action":"preco","produto_id":501,"sku":"SKU-FANTASMA","cheio":10,"csrf":"csrf296"}')" 404

echo "-- preco: vínculo existe no Bling mas o 'codigo' NÃO bate com o produto_id da variação"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(505,'CAM-CODIGO-ERRADO','Camiseta codigo errado','camiseta codigo errado',40,'A','V')"
rm -f "$W/li/put-preco-505.json"
R="$(post '{"action":"preco","produto_id":505,"sku":"CAM-CODIGO-ERRADO","cheio":49.90,"csrf":"csrf296"}')"
check 'sem match de codigo -> 502' "$R" 502
check 'a LI já tinha gravado (o vínculo existe, só não casa)' "$([ -f "$W/li/put-preco-505.json" ] && echo sim || echo nao)" sim
check 'mensagem nomeia o lado que gravou (LI/site)' "$(jv "$J" "'Loja Integrada' in d['erro'] or 'site' in d['erro']")" True

echo "-- preco: sku existe mas SEM vínculo de loja no Bling -> LI (degrau 1) JÁ grava; Bling é o que falta"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(502,'CAM-SEM-VINCULO','Camiseta sem vínculo','camiseta sem vinculo',50,'A','V')"
rm -f "$W/li/put-preco-502.json"
R="$(post '{"action":"preco","produto_id":502,"sku":"CAM-SEM-VINCULO","cheio":99.90,"csrf":"csrf296"}')"
check 'vínculo não encontrado -> 502' "$R" 502
check 'a LI JÁ TINHA gravado (ordem fixa: degrau 1 sempre primeiro)' "$([ -f "$W/li/put-preco-502.json" ] && echo sim || echo nao)" sim
check 'mensagem nomeia o lado que gravou (LI/site)' "$(jv "$J" "'Loja Integrada' in d['erro'] or 'site' in d['erro']")" True

echo "-- preco: degrau 1 (LI) falha -> NADA foi gravado (nem vínculo, nem base)"
rm -f "$W/li/put-preco-999.json"; rm -f "$W"/bling/put-vinculo-*.json "$W"/bling/patch-base-*.json
GETS_LOJAS_ANTES="$(grep -cF 'GET /produtos/lojas' "$W/bling/log.txt")"
R="$(post '{"action":"preco","produto_id":999,"sku":"CAM-EMAUS-G","cheio":10.00,"csrf":"csrf296"}')"
check 'LI recusou -> 502' "$R" 502
check 'mensagem diz que NADA foi gravado' "$(jv "$J" "'Nada foi gravado' in d['erro']")" True
GETS_LOJAS_DEPOIS="$(grep -cF 'GET /produtos/lojas' "$W/bling/log.txt")"
check 'o Bling NEM CHEGOU a ser consultado (LI falhou primeiro, ordem fixa)' "$GETS_LOJAS_DEPOIS" "$GETS_LOJAS_ANTES"

echo "-- preco: degrau 2 (vínculo) falha DEPOIS do degrau 1 (LI) já ter gravado -> erro explícito, sem desfazer"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(503,'CAM-PUT-FALHA','Camiseta PUT falha','camiseta put falha',50,'A','V')"
rm -f "$W/li/put-preco-503.json"
R="$(post '{"action":"preco","produto_id":503,"sku":"CAM-PUT-FALHA","cheio":99.90,"csrf":"csrf296"}')"
check 'Bling recusou o PUT do vínculo -> 502' "$R" 502
check 'a LI JÁ tinha gravado (PUT chegou) antes do Bling falhar' "$([ -f "$W/li/put-preco-503.json" ] && echo sim || echo nao)" sim
check 'mensagem nomeia o lado que gravou (LI/site)' "$(jv "$J" "'Loja Integrada' in d['erro'] or 'site' in d['erro']")" True
check 'o PATCH da base NEM CHEGOU a acontecer (parou no degrau 2)' "$([ -f "$W/bling/patch-base-503.json" ] && echo sim || echo nao)" nao

echo "-- preco: degrau 3 (base/balcão) falha DEPOIS dos degraus 1 e 2 já terem gravado"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(504,'CAM-BASE-FALHA','Camiseta base falha','camiseta base falha',60,'A','V')"
rm -f "$W/li/put-preco-504.json" "$W/bling/put-vinculo-8004.json"
R="$(post '{"action":"preco","produto_id":504,"sku":"CAM-BASE-FALHA","cheio":77.00,"csrf":"csrf296"}')"
check 'Bling (base) recusou -> 502' "$R" 502
check 'a LI já tinha gravado' "$([ -f "$W/li/put-preco-504.json" ] && echo sim || echo nao)" sim
check 'o vínculo já tinha gravado' "$([ -f "$W/bling/put-vinculo-8004.json" ] && echo sim || echo nao)" sim
check 'mensagem nomeia LI e vínculo como já gravados, e o balcão como o que faltou' "$(jv "$J" "'LI' in d['erro'] and 'vínculo' in d['erro'] and 'balcão' in d['erro']")" True

echo "-- preco: fake do Bling rejeita PATCH com campo extra e preco como string"
check '(sanidade do fake) PATCH com campo extra -> 400' "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -H 'Authorization: Bearer tok' -H 'Content-Type: application/json' -d '{"preco":10,"nome":"x"}' "http://127.0.0.1:$BLING_PORT/produtos/501")" 400
check '(sanidade do fake) PATCH com preco string -> 400' "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -H 'Authorization: Bearer tok' -H 'Content-Type: application/json' -d '{"preco":"10.00"}' "http://127.0.0.1:$BLING_PORT/produtos/501")" 400

echo "-- estoque (variação, pelo BLING): resolve SKU pelo espelho, POST /estoques"
check 'estoque válido -> 200' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":12,"motivo":"contagem fisica","csrf":"csrf296"}')" 200
check 'POST chegou no Bling' "$([ -f "$W/bling/post-estoques.json" ] && echo sim || echo nao)" sim
check 'produto.id resolvido pelo espelho' "$(jv "$W/bling/post-estoques.json" "d['produto']['id']")" 501
check 'deposito.id certo' "$(jv "$W/bling/post-estoques.json" "d['deposito']['id']")" 655950089
check 'operacao B (balanço)' "$(jv "$W/bling/post-estoques.json" "d['operacao']")" B
check 'quantidade' "$(jv "$W/bling/post-estoques.json" "d['quantidade']")" 12
check 'observacoes tem o e-mail e o motivo' "$(jv "$W/bling/post-estoques.json" "'admin@t.local' in d['observacoes'] and 'contagem fisica' in d['observacoes']")" True
check 'motivo curto (2 chars) -> 200, é válido agora (Plano 297: motivo virou opcional)' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":5,"motivo":"xx","csrf":"csrf296"}')" 200
check 'motivo VAZIO -> 200, vira "ajuste pelo painel"' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":6,"motivo":"","csrf":"csrf296"}')" 200
check 'observacoes com motivo vazio usa o default' "$(jv "$W/bling/post-estoques.json" "'ajuste pelo painel' in d['observacoes']")" True
check 'motivo com 121 chars -> 400 (limite máximo continua)' "$(post "{\"action\":\"estoque\",\"sku\":\"CAM-EMAUS-G\",\"balanco\":5,\"motivo\":\"$(python3 -c 'print("x"*121)')\",\"csrf\":\"csrf296\"}")" 400
check 'balanco negativo -> 400' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":-1,"motivo":"contagem","csrf":"csrf296"}')" 400
check 'sku que não existe no Bling -> 404' "$(post '{"action":"estoque","sku":"SKU-FANTASMA","balanco":5,"motivo":"contagem","csrf":"csrf296"}')" 404

echo "-- imagem_add/imagem_remover (LI): principal exige posicao=0, URL tem de ser https"
check 'imagem_add https -> 200' "$(post '{"action":"imagem_add","produto_id":501,"imagem_url":"https://cdn.exemplo.com/foto.jpg","principal":true,"csrf":"csrf296"}')" 200
check 'POST imagem tem posicao=0 (principal)' "$(jv "$W/li/post-imagem.json" "d['posicao']")" 0
check 'POST imagem tem a URI certa do produto' "$(jv "$W/li/post-imagem.json" "d['produto']")" '/api/v1/produto/501'
check 'imagem_add http (não https) -> 400 sem chamar a LI' "$(post '{"action":"imagem_add","produto_id":501,"imagem_url":"http://cdn.exemplo.com/foto.jpg","csrf":"csrf296"}')" 400
check 'imagem_add IP direto -> 400 (SSRF)' "$(post '{"action":"imagem_add","produto_id":501,"imagem_url":"https://192.168.0.1/foto.jpg","csrf":"csrf296"}')" 400
check 'imagem_remover -> 200' "$(post '{"action":"imagem_remover","produto_id":501,"imagem_id":42,"csrf":"csrf296"}')" 200
check 'DELETE chegou na LI' "$([ -f "$W/li/delete-imagem-42.txt" ] && echo sim || echo nao)" sim

echo "-- cache: escrita bem-sucedida invalida o cache de leitura"
CACHE_DIR="$W/cache-loja"; mkdir -p "$CACHE_DIR"
echo '{"ok":true,"cache":"velho"}' > "$CACHE_DIR/$(php -r "echo sha1('produto/501');").json"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_cache(chave,json,atualizado_em) VALUES('estoques_saldos:501',json('{\"501\":{\"fisico\":1,\"virtual\":1}}'),strftime('%s','now'))"
check 'cache de leitura existia antes' "$([ -f "$CACHE_DIR/$(php -r "echo sha1('produto/501');").json" ] && echo sim || echo nao)" sim
post '{"action":"ativo","produto_id":501,"ativo":false,"csrf":"csrf296"}' >/dev/null
check 'PUT de ativo chegou' "$(jv "$W/li/put-produto-501.json" "d['ativo']")" False
check 'cache do loja_proxy foi apagado' "$([ -f "$CACHE_DIR/$(php -r "echo sha1('produto/501');").json" ] && echo sim || echo nao)" nao
post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":7,"motivo":"invalida cache","csrf":"csrf296"}' >/dev/null
check 'bling_cache estoques_saldos:501 foi apagado' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM bling_cache WHERE chave='estoques_saldos:501'")" 0

echo "-- Mutação real: tirar o degrau 3 (PATCH da base/balcão) — o check de sanidade cai"
# Copia a ÁRVORE inteira (não um trecho em string) pra um painel MUTANTE de verdade,
# tira só o degrau 3 de produto_preco_editar() e roda o MESMO fluxo HTTP contra as
# MESMAS LI/Bling falsas já no ar. Prova que, sem o PATCH, o preço muda em LI+vínculo e
# o balcão (que devia mudar TAMBÉM) fica pra trás — exatamente o defeito que a decisão
# do Loponte (24/09) veio consertar.
WM="$(mktemp -d)"; cp -R "$WEB" "$WM/web"
cat > "$WM/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = <<<'PHP'
  /* Degrau 3 — preço BASE/balcão do Bling. */
  $base = produto_bling_editar_preco_base($idBling, $valores['cheio'], false);
  if (!$base['ok']) {
    return ['status' => 502, 'ok' => false,
      'erro' => "Preço gravado na LI e no vínculo do Bling; o preço BASE (balcão) recusou: {$base['erro']}. " .
                'Site e loja já ficaram iguais; o balcão ficou DIFERENTE — confira manualmente.',
      'depois' => ['li' => $liBody, 'bling_vinculo' => $blingBody]];
  }

  return ['status' => 200, 'ok' => true, 'depois' => ['li' => $liBody, 'bling_vinculo' => $blingBody, 'bling_base' => $base['depois']]];
PHP;
$mutado = <<<'PHP'
  /* MUTAÇÃO — degrau 3 (PATCH da base) removido de propósito. */
  return ['status' => 200, 'ok' => true, 'depois' => ['li' => $liBody, 'bling_vinculo' => $blingBody]];
PHP;
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação: não achei o degrau 3 pra tirar (o código mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM/mutar.php" "$WM/web/inc/produto_acoes.php"
PORT_MUT="${PROD_ACOES_PORT_MUT:-8395}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT") 2>/dev/null; then echo "porta $PORT_MUT ocupada — use PROD_ACOES_PORT_MUT"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT" -t "$WM/web" >>"$W/srv.log" 2>&1 & SRV_MUT_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT) 2>/dev/null; then break; fi; sleep .1; done
  BASE_MUT="http://127.0.0.1:$PORT_MUT/api/produto_acoes.php"
  rm -f "$W/bling/patch-base-501.json"
  R_MUT="$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -H 'Content-Type: application/json' \
    --data-binary '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":66.60,"csrf":"csrf296"}' "$BASE_MUT")"
  check 'mutante: preço "funciona" (200) mesmo sem o degrau 3' "$R_MUT" 200
  check 'mutante: LI+vínculo gravaram (não é isto que a mutação tira)' "$(jv "$W/li/put-preco-501.json" "d['cheio']")" 66.6
  check 'MUTAÇÃO CONFIRMADA: sem o degrau 3, o preço BASE/balcão NÃO muda (regressão que o teste real pegaria)' \
    "$([ -f "$W/bling/patch-base-501.json" ] && echo sim || echo nao)" nao
  kill "$SRV_MUT_PID" 2>/dev/null || true
fi
rm -rf "$WM"

echo "-- Mutação real: mandar só {cheio} no PUT da LI (sem GET+mescla) — o fake rejeita"
# Mesma técnica: árvore copiada, produto_li_preco_montar_put() mutada pra devolver só
# {cheio} (o defeito real que o Planejador achou na bancada — arriscava zerar custo e
# promocional). Contra o fake REAL (que agora exige o objeto inteiro), isso vira 400.
WM2="$(mktemp -d)"; cp -R "$WEB" "$WM2/web"
cat > "$WM2/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = <<<'PHP'
function produto_li_preco_montar_put(array $atual, array $valores): array {
  $custoAtual = array_key_exists('custo', $atual) && $atual['custo'] !== null ? (float) $atual['custo'] : null;
  $promoAtual = array_key_exists('promocional', $atual) && $atual['promocional'] !== null ? (float) $atual['promocional'] : null;
  return [
    'cheio' => $valores['cheio'],
    'custo' => $valores['custo'] ?? $custoAtual,
    'promocional' => $valores['promocional'] ?? $promoAtual,
    'sob_consulta' => (bool) ($atual['sob_consulta'] ?? false),
  ];
}
PHP;
$mutado = <<<'PHP'
function produto_li_preco_montar_put(array $atual, array $valores): array {
  /* MUTAÇÃO — corpo parcial de propósito, igual ao defeito achado na bancada. */
  return ['cheio' => $valores['cheio']];
}
PHP;
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação: não achei produto_li_preco_montar_put() pra tirar (o código mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM2/mutar.php" "$WM2/web/inc/produto_acoes.php"
PORT_MUT2="${PROD_ACOES_PORT_MUT2:-8396}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT2") 2>/dev/null; then echo "porta $PORT_MUT2 ocupada — use PROD_ACOES_PORT_MUT2"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT2" -t "$WM2/web" >>"$W/srv.log" 2>&1 & SRV_MUT2_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT2) 2>/dev/null; then break; fi; sleep .1; done
  BASE_MUT2="http://127.0.0.1:$PORT_MUT2/api/produto_acoes.php"
  R_MUT2="$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -H 'Content-Type: application/json' \
    --data-binary '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":33.30,"csrf":"csrf296"}' "$BASE_MUT2")"
  check 'MUTAÇÃO CONFIRMADA: corpo parcial ({cheio} só) -> a LI (fake) recusa 502' "$R_MUT2" 502
  check 'mensagem do fake aparece (formato errado: exige o objeto inteiro)' "$(jv "$J" "'HTTP 400' in d['erro'] or 'recusou' in d['erro']")" True
  kill "$SRV_MUT2_PID" 2>/dev/null || true
fi
rm -rf "$WM2"

echo "$falhas FALHA(S)"
[ "$falhas" -eq 0 ] && echo "test-produto-acoes: TODOS OS CHECKS PASSARAM"
exit $([ "$falhas" -eq 0 ] && echo 0 || echo 1)
