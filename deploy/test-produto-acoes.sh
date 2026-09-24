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
trap 'kill "${SRV_PID:-0}" "${BLING_PID:-0}" "${LI_PID:-0}" 2>/dev/null || true; rm -rf "$W"' EXIT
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
 'EDICAO_PRODUTO'=>'EDICAO_PRODUTO_PLACEHOLDER','PRECO_ATUALIZA_BALCAO'=>false,
];
PHP
set_edicao(){ sed -i '' "s/'EDICAO_PRODUTO'=>'[a-zA-Z_]*'/'EDICAO_PRODUTO'=>'$1'/" "$W/painel-config.php"; }
set_atualiza_balcao(){ sed -i '' -E "s/'PRECO_ATUALIZA_BALCAO'=>(true|false)/'PRECO_ATUALIZA_BALCAO'=>$1/" "$W/painel-config.php"; }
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
if ($m === 'PUT' && preg_match('#^/produto_preco/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  $permitidas = ['cheio', 'promocional', 'custo', 'sob_consulta'];
  foreach (array_keys($body) as $k) if (!in_array($k, $permitidas, true)) out(['error' => ['description' => "formato errado: campo extra '$k' não é da spec de produto_preco"]], 400);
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
// Plano 296 (adendo T0) — vínculo da loja: GET pra achar o id do vínculo, PUT pra mudar
// o preço. O fake REJEITA um PUT sem 'loja'/'produto' no body (formato errado).
if ($m === 'GET' && $path === '/produtos/lojas') {
  parse_str($_SERVER['QUERY_STRING'] ?? '', $q);
  $idProduto = (int) ($q['idProduto'] ?? 0);
  if ($idProduto === 501) {
    out(['data' => [['id' => 8001, 'preco' => 79.9, 'loja' => ['id' => 203136992],
      'produto' => ['id' => 501], 'promocao' => null]]]);
  }
  if ($idProduto === 503) {
    // vínculo existe (GET ok), mas o PUT vai recusar de propósito — simula a LI já ter
    // gravado e o Bling falhar DEPOIS (para provar o erro explícito sem desfazer às cegas).
    out(['data' => [['id' => 8003, 'preco' => 50.0, 'loja' => ['id' => 203136992],
      'produto' => ['id' => 503], 'promocao' => null]]]);
  }
  out(['data' => []]);
}
if ($m === 'PUT' && preg_match('#^/produtos/lojas/(\d+)$#', $path, $x)) {
  if ((int) $x[1] === 8003) out(['error' => ['description' => 'recusado de propósito (teste de falha pós-LI)']], 400);
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  if (array_key_exists('id', $body)) out(['error' => ['description' => "formato errado: 'id' não pode voltar no PUT do vínculo"]], 400);
  if (!isset($body['loja']['id']) || !isset($body['produto']['id'])) out(['error' => ['description' => "formato errado: falta 'loja'/'produto' no body do vínculo"]], 400);
  if (!isset($body['preco']) || !is_numeric($body['preco'])) out(['error' => ['description' => 'formato errado: preco ausente/não numérico']], 400);
  file_put_contents("$w/bling/put-vinculo-{$x[1]}.json", json_encode($body));
  out(['data' => ['id' => (int) $x[1]] + $body], 200);
}
if ($m === 'GET' && preg_match('#^/produtos/(\d+)$#', $path, $x)) {
  out(['data' => ['id' => (int) $x[1], 'nome' => 'Camiseta Emaús G', 'preco' => 89.9, 'formato' => 'V']]);
}
if ($m === 'PUT' && preg_match('#^/produtos/(\d+)$#', $path, $x)) {
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  if (array_key_exists('id', $body)) out(['error' => ['description' => "formato errado: 'id' não pode voltar no PUT do produto"]], 400);
  file_put_contents("$w/bling/put-produto-base-{$x[1]}.json", json_encode($body));
  out(['data' => ['id' => (int) $x[1]] + $body], 200);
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

echo "-- preco (variação): DUAL-WRITE — LI (site) + vínculo da loja no Bling (adendo T0)"
check 'sem sku -> 400' "$(post '{"action":"preco","produto_id":501,"cheio":89.90,"csrf":"csrf296"}')" 400
check 'preço válido -> 200' "$(post '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":89.90,"promocional":79.90,"csrf":"csrf296"}')" 200
check 'PUT na LI só cheio+promocional (sem campo extra)' "$(jv "$W/li/put-preco-501.json" "sorted(d.keys())")" "['cheio', 'promocional']"
check 'GET produtos/lojas achou o vínculo' "$(grep -cF 'GET /produtos/lojas' "$W/bling/log.txt")" 1
check 'PUT do vínculo SEM id' "$(jv "$W/bling/put-vinculo-8001.json" "'id' in d")" False
check 'PUT do vínculo preservou loja/produto' "$(jv "$W/bling/put-vinculo-8001.json" "d['loja']['id']")" 203136992
check 'PUT do vínculo tem o preço novo' "$(jv "$W/bling/put-vinculo-8001.json" "d['preco']")" 89.9
check 'PRECO_ATUALIZA_BALCAO=false (padrão): NÃO mexeu no preço base' "$([ -f "$W/bling/put-produto-base-501.json" ] && echo sim || echo nao)" nao
check 'cheio<=0 -> 400 sem chamar a LI' "$(post '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":0,"csrf":"csrf296"}')" 400
check 'promocional >= cheio -> 400' "$(post '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":50,"promocional":60,"csrf":"csrf296"}')" 400
check 'sku que não existe no espelho do Bling -> 404, sem quebrar' "$(post '{"action":"preco","produto_id":501,"sku":"SKU-FANTASMA","cheio":10,"csrf":"csrf296"}')" 404

echo "-- preco: sku existe mas SEM vínculo de loja no Bling -> 502 ANTES de escrever (GET é leitura)"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(502,'CAM-SEM-VINCULO','Camiseta sem vínculo','camiseta sem vinculo',50,'A','V')"
rm -f "$W/li/put-preco-502.json"
check 'vínculo não encontrado -> 502' "$(post '{"action":"preco","produto_id":502,"sku":"CAM-SEM-VINCULO","cheio":99.90,"csrf":"csrf296"}')" 502
check 'a LI NÃO chegou a ser chamada (falhou na leitura, antes de qualquer escrita)' "$([ -f "$W/li/put-preco-502.json" ] && echo sim || echo nao)" nao

echo "-- preco: falha do lado Bling DEPOIS da LI já ter gravado -> erro explícito, sem desfazer"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(503,'CAM-PUT-FALHA','Camiseta PUT falha','camiseta put falha',50,'A','V')"
rm -f "$W/li/put-preco-503.json"
R="$(post '{"action":"preco","produto_id":503,"sku":"CAM-PUT-FALHA","cheio":99.90,"csrf":"csrf296"}')"
check 'Bling recusou o PUT do vínculo -> 502' "$R" 502
check 'a LI JÁ tinha gravado (PUT chegou) antes do Bling falhar' "$([ -f "$W/li/put-preco-503.json" ] && echo sim || echo nao)" sim
check 'mensagem nomeia o lado que gravou (LI/site)' "$(jv "$J" "'Loja Integrada' in d['erro'] or 'site' in d['erro']")" True

echo "-- PRECO_ATUALIZA_BALCAO=true: grava também o preço BASE do Bling"
set_atualiza_balcao true
check 'preço com balcão ligado -> 200' "$(post '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":95.00,"csrf":"csrf296"}')" 200
check 'preço BASE do Bling foi gravado' "$([ -f "$W/bling/put-produto-base-501.json" ] && echo sim || echo nao)" sim
check 'preço BASE tem o valor novo' "$(jv "$W/bling/put-produto-base-501.json" "d['preco']")" 95
check 'preço BASE SEM id' "$(jv "$W/bling/put-produto-base-501.json" "'id' in d")" False

echo "-- estoque (variação, pelo BLING): resolve SKU pelo espelho, POST /estoques"
check 'estoque válido -> 200' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":12,"motivo":"contagem fisica","csrf":"csrf296"}')" 200
check 'POST chegou no Bling' "$([ -f "$W/bling/post-estoques.json" ] && echo sim || echo nao)" sim
check 'produto.id resolvido pelo espelho' "$(jv "$W/bling/post-estoques.json" "d['produto']['id']")" 501
check 'deposito.id certo' "$(jv "$W/bling/post-estoques.json" "d['deposito']['id']")" 655950089
check 'operacao B (balanço)' "$(jv "$W/bling/post-estoques.json" "d['operacao']")" B
check 'quantidade' "$(jv "$W/bling/post-estoques.json" "d['quantidade']")" 12
check 'observacoes tem o e-mail e o motivo' "$(jv "$W/bling/post-estoques.json" "'admin@t.local' in d['observacoes'] and 'contagem fisica' in d['observacoes']")" True
check 'motivo curto (2 chars) -> 400 sem chamar o Bling' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":5,"motivo":"xx","csrf":"csrf296"}')" 400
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

echo "$falhas FALHA(S)"
[ "$falhas" -eq 0 ] && echo "test-produto-acoes: TODOS OS CHECKS PASSARAM"
exit $([ "$falhas" -eq 0 ] && echo 0 || echo 1)
