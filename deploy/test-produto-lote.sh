#!/usr/bin/env bash
# Plano 297 ("Salvar tudo") — ação 'lote' de api/produto_acoes.php contra uma Loja
# Integrada FALSA e um Bling FALSO, de ponta a ponta. Mesma lição do 295/296: os fakes
# REJEITAM formato errado, não "aceitam tudo".
#
# O que este teste prova:
#  1. lote com nome+ativo+preços+estoques, tudo bem-sucedido: ok:true, um item por
#     mudança, cada item aponta o que gravou (li / balcao / balcao+li /
#     bling); motivo vazio vira "ajuste pelo painel" (Plano 297: motivo é opcional).
#  2. FALHA PARCIAL: um preço falha (vínculo do Bling recusa), os OUTROS itens (nome,
#     ativo, os demais preços, todos os estoques) continuam sendo tentados e gravam —
#     itens são INDEPENDENTES, não é tudo-ou-nada.
#  3. dry_run do lote: cada item devolve preview, NADA escreve (nem LI nem Bling).
#  4. erro de REQUISIÇÃO (produto_id_pai inválido, mudancas vazio) -> 400, isso sim
#     bloqueia o lote inteiro (não é um item, é a requisição que está errada).
#  5. smoke com 7 tamanhos (preço + estoque cada) — o pedido do plano de testar o
#     volume real de chamadas; só confirma que completa com 200 e todos os itens.
#  6. mutação real: um painel MUTANTE onde o lote PARA no primeiro item que falha (o
#     jeito errado de fazer isto) — prova que, com essa regressão, itens que viriam
#     DEPOIS do que falhou nunca são tentados.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${PROD_LOTE_PORT:-8397}"; BLING_PORT="${PROD_LOTE_BLING_PORT:-8398}"; LI_PORT="${PROD_LOTE_LI_PORT:-8399}"
for pt in "$PORT" "$BLING_PORT" "$LI_PORT"; do
  if (echo >/dev/tcp/127.0.0.1/"$pt") 2>/dev/null; then echo "porta $pt ocupada — use PROD_LOTE_PORT/PROD_LOTE_BLING_PORT/PROD_LOTE_LI_PORT"; exit 1; fi
done
trap 'for _p in "${SRV_PID:-}" "${BLING_PID:-}" "${LI_PID:-}" "${SRV_MUT_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W" "${WM:-}"' EXIT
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
 'BLING_TOKEN_PATH'=>'$W/bling_token.json','BLING_THROTTLE_S'=>0.001,'BLING_VENDEDORES'=>[],
 'EDICAO_PRODUTO'=>'on',
];
PHP
printf '%s' '{"access_token":"tok","refresh_token":"ref","expires_in":21600,"obtido_em":9999999999}' > "$W/bling_token.json"

sqlite3 "$W/clientes.sqlite" "CREATE TABLE clientes(id INTEGER PRIMARY KEY,email TEXT,nome TEXT,tipo TEXT,origem TEXT)"
PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db();' "$WEB/inc/bootstrap.php"
# Espelho local: 7 tamanhos (P..3XG), id do Bling = id da variação na LI (mesmo esquema
# do teste de preço unitário — simplifica o fixture sem perder realismo).
for i in 601 602 603 604 605 606 607 701 702 703 704 705 706 707; do
  sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES($i,'CAM-T$i','Camiseta T$i','camiseta t$i',59.9,'A','V')"
done
# item (d), Plano 298 — uma variação com COMPOSIÇÃO (formato 'E') + o componente (a
# camiseta lisa) que o lote tem de RECUSAR se vier no bloco "estoques".
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(608,'CAM-T608-COMP','Camiseta T608 (estampa)','camiseta t608 estampa',69.9,'A','E')"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(777,'CAM-LISA-PP','Camiseta Lisa Branca PP','camiseta lisa branca pp',30,'A','S')"
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('admin@t.local','Admin','admin',1)"
mk_session(){ local now; now="$(date +%s)"; printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf297";' "$2" "$now" "$now" > "$1"; }
mk_session "$W/sessions/sess_admin" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='admin@t.local'")"

# ---------------- LI falsa ----------------
cat > "$W/li/router.php" <<'PHP'
<?php
header('Content-Type: application/json');
$w = getenv('ACOES_W'); $path = preg_replace('#^/v1#', '', parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH)); $m = $_SERVER['REQUEST_METHOD'];
function out($d, $s = 200) { http_response_code($s); if ($d === null) exit; exit(json_encode($d)); }
file_put_contents("$w/li/log.txt", "$m $path\n", FILE_APPEND);
if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'chave_api k aplicacao a') out(['error' => 'auth'], 401);

$PAI = ['id' => 501, 'resource_uri' => '/api/v1/produto/501/', 'nome' => 'Camiseta Emaús',
  'apelido' => 'camiseta-emaus', 'sku' => 'CAM-EMAUS', 'ativo' => true, 'bloqueado' => false,
  'categorias' => [1], 'data_criacao' => '2026-01-01T00:00:00', 'data_modificacao' => '2026-01-01T00:00:00',
  'destaque' => false, 'imagem_principal' => null, 'imagens' => [], 'largura' => null, 'marca' => null,
  'pai' => null, 'peso' => null, 'profundidade' => null, 'ncm' => null, 'gtin' => null, 'mpn' => null,
  'removido' => false, 'tipo' => 'normal', 'url_video_youtube' => '', 'usado' => false, 'altura' => null,
  'preco_cheio' => 79.9, 'preco_custo' => 30.0, 'preco_promocional' => null, 'preco_sob_consulta' => false,
  'estoque_quantidade' => 10, 'estoque_gerenciado' => true, 'seo' => ['title' => 'x'], 'tags' => [],
  'variacoes' => [], 'grades' => [], 'url' => 'https://x/y', 'id_externo' => null];

if ($m === 'GET' && $path === '/produto/501') out($PAI);
if ($m === 'PUT' && preg_match('#^/produto/(\d+)$#', $path, $x)) {
  $whitelist = ['altura', 'apelido', 'ativo', 'bloqueado', 'categorias', 'data_criacao', 'data_modificacao',
    'destaque', 'imagem_principal', 'imagens', 'largura', 'marca', 'nome', 'pai', 'peso', 'profundidade',
    'ncm', 'gtin', 'mpn', 'removido', 'sku', 'tipo', 'url_video_youtube', 'usado'];
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  $chaves = array_keys($body); sort($chaves); $esperado = $whitelist; sort($esperado);
  if ($chaves !== $esperado) out(['error' => ['description' => 'formato errado: produto exige TODOS os campos da whitelist']], 400);
  file_put_contents("$w/li/put-produto-{$x[1]}.json", json_encode($body));
  out(null, 200);
}
if ($m === 'GET' && preg_match('#^/produto_preco/(\d+)$#', $path, $x)) {
  out(['id' => (int) $x[1], 'produto' => "/api/v1/produto/{$x[1]}", 'resource_uri' => "/api/v1/produto_preco/{$x[1]}",
    'cheio' => '59.90', 'custo' => '20.00', 'promocional' => null, 'sob_consulta' => false]);
}
if ($m === 'PUT' && preg_match('#^/produto_preco/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  $esperado = ['cheio', 'custo', 'promocional', 'sob_consulta']; sort($esperado);
  $chaves = array_keys($body); sort($chaves);
  if ($chaves !== $esperado) out(['error' => ['description' => 'formato errado: produto_preco exige o objeto inteiro']], 400);
  file_put_contents("$w/li/put-preco-$id.json", json_encode($body));
  out(['id' => $id, 'cheio' => (string) $body['cheio']], 200);
}
out(['error' => 'rota desconhecida'], 404);
PHP

# ---------------- Bling falso ----------------
cat > "$W/bling/router.php" <<'PHP'
<?php
header('Content-Type: application/json');
if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'Bearer tok') { http_response_code(401); exit('{}'); }
$w = getenv('ACOES_W'); $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH); $m = $_SERVER['REQUEST_METHOD'];
function out($d, $s = 200) { http_response_code($s); exit(json_encode($d)); }
file_put_contents("$w/bling/log.txt", "$m $path\n", FILE_APPEND);

if ($m === 'GET' && $path === '/produtos/lojas') {
  parse_str($_SERVER['QUERY_STRING'] ?? '', $q);
  $idProduto = (int) ($q['idProduto'] ?? 0);
  if ($idProduto <= 0) out(['data' => []]);
  // vínculo id = idProduto + 10000 (nunca colide com o produto_id); codigo = produto_id.
  out(['data' => [['id' => $idProduto + 10000, 'codigo' => (string) $idProduto, 'preco' => 59.9,
    'loja' => ['id' => 203136992], 'produto' => ['id' => $idProduto], 'promocao' => null]]]);
}
if ($m === 'PUT' && preg_match('#^/produtos/lojas/(\d+)$#', $path, $x)) {
  $idVinculo = (int) $x[1];
  // 614 = 604+10000 — vínculo do produto 604 recusa de propósito (cenário de falha parcial).
  if ($idVinculo === 10604) out(['error' => ['description' => 'recusado de propósito (teste de falha parcial)']], 400);
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  if (array_key_exists('id', $body)) out(['error' => ['description' => "formato errado: 'id' não pode voltar no PUT do vínculo"]], 400);
  file_put_contents("$w/bling/put-vinculo-$idVinculo.json", json_encode($body));
  out(['data' => ['id' => $idVinculo] + $body], 200);
}
// Plano 298 — GET /produtos/{id}: a pré-checagem do tudo-ou-nada lê a variação
// (formato + preço anterior) ANTES de qualquer escrita. Todo SKU deste teste é
// formato SIMPLES ('S') — o de composição tem teste próprio em test-produto-acoes.sh.
if ($m === 'GET' && preg_match('#^/produtos/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  if ($id === 608) out(['data' => ['id' => $id, 'formato' => 'E', 'preco' => 69.9,
    'estrutura' => ['tipoEstoque' => 'V', 'lancamentoEstoque' => false, 'componentes' => [['produto' => ['id' => 777], 'quantidade' => 1]]]]]);
  out(['data' => ['id' => $id, 'formato' => 'S', 'preco' => 59.9]]);
}
if ($m === 'PATCH' && preg_match('#^/produtos/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  // Plano 303 — PATCH SÓ de estrutura (sem 'preco'): troca de tipoEstoque da estampa
  // (estoque próprio, mesma regra de test-produto-acoes.sh).
  if (!array_key_exists('preco', $body) && array_key_exists('estrutura', $body)) {
    file_put_contents("$w/bling/patch-estrutura-$id.json", json_encode($body));
    out(['data' => ['id' => $id, 'estrutura' => $body['estrutura']]], 200);
  }
  if (array_keys($body) !== ['preco']) out(['error' => ['description' => "formato errado: só 'preco'"]], 400);
  file_put_contents("$w/bling/patch-base-$id.json", json_encode($body));
  out(['data' => ['id' => $id, 'preco' => $body['preco']]], 200);
}
if ($m === 'POST' && $path === '/estoques') {
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  $erros = [];
  if (!isset($body['produto']['id']) || !is_int($body['produto']['id'])) $erros[] = 'produto.id';
  if (($body['deposito']['id'] ?? null) !== 655950089) $erros[] = 'deposito.id';
  if (empty($body['observacoes'])) $erros[] = 'observacoes';
  if ($erros) out(['error' => ['description' => 'formato errado: ' . implode(',', $erros)]], 400);
  $id = (int) $body['produto']['id'];
  file_put_contents("$w/bling/post-estoques-$id.json", json_encode($body));
  file_put_contents("$w/bling/saldo-$id.txt", (string) $body['quantidade']);
  out(['data' => ['id' => 999000 + $id]], 201);
}
// Plano 304-B — GET /estoques/saldos: a ação de estoque lê o saldo AO VIVO antes do
// balanço e relê depois. Aqui as reservas são 0 (físico = virtual = último balanço, 0
// antes do primeiro): este teste prova o caminho HTTP; a conta das reservas tem teste
// próprio (test-produto-estoque-unico.php). Rejeita o colchete em dobro, como o real.
if ($m === 'GET' && $path === '/estoques/saldos') {
  $qs = $_SERVER['QUERY_STRING'] ?? '';
  if (str_contains($qs, '%5B%5D%5B') || !preg_match('/idsProdutos%5B\d+%5D=/', $qs)) out(['error' => ['description' => 'formato errado: idsProdutos']], 400);
  parse_str($qs, $q);
  $rows = [];
  foreach ((array) ($q['idsProdutos'] ?? []) as $idSaldo) {
    $idSaldo = (int) $idSaldo;
    $f = is_file("$w/bling/saldo-$idSaldo.txt") ? (int) file_get_contents("$w/bling/saldo-$idSaldo.txt") : 0;
    $rows[] = ['produto' => ['id' => $idSaldo], 'saldoFisicoTotal' => $f, 'saldoVirtualTotal' => $f];
  }
  out(['data' => $rows]);
}
out(['error' => ['description' => 'rota desconhecida']], 404);
PHP

ACOES_W="$W" php -S "127.0.0.1:$LI_PORT" -t "$W/li" "$W/li/router.php" >>"$W/srv.log" 2>&1 & LI_PID=$!
ACOES_W="$W" php -S "127.0.0.1:$BLING_PORT" -t "$W/bling" "$W/bling/router.php" >>"$W/srv.log" 2>&1 & BLING_PID=$!
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" >>"$W/srv.log" 2>&1 & SRV_PID=$!
for pt in "$PORT" "$BLING_PORT" "$LI_PORT"; do for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$pt) 2>/dev/null; then break; fi; sleep .1; done; done

BASE="http://127.0.0.1:$PORT/api/produto_acoes.php"; J="$W/resp.json"
post(){ local json="$1"; curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -H 'Content-Type: application/json' --data-binary "$json" "$BASE"; }

echo "-- lote: erro de REQUISIÇÃO bloqueia o lote inteiro (não é item, é requisição)"
check 'produto_id_pai inválido -> 400' "$(post '{"action":"lote","produto_id_pai":0,"mudancas":{"nome":"X"},"csrf":"csrf297"}')" 400
check 'mudancas ausente -> 400' "$(post '{"action":"lote","produto_id_pai":501,"csrf":"csrf297"}')" 400
check 'mudancas vazio (nada pra gravar) -> 400' "$(post '{"action":"lote","produto_id_pai":501,"mudancas":{},"csrf":"csrf297"}')" 400

LOTE_OK='{"action":"lote","produto_id_pai":501,"mudancas":{
  "nome":"Camiseta Emaús Nova",
  "ativo":true,
  "precos":[{"produto_id":601,"sku":"CAM-T601","cheio":69.90},{"produto_id":602,"sku":"CAM-T602","cheio":69.90},{"produto_id":603,"sku":"CAM-T603","cheio":69.90}],
  "estoques":[{"sku":"CAM-T601","balanco":10},{"sku":"CAM-T602","balanco":12},{"sku":"CAM-T603","balanco":8}]
},"csrf":"csrf297"}'

echo "-- lote: sucesso em tudo (nome+ativo+3 preços+3 estoques), motivo vazio vira default"
check 'lote OK -> 200' "$(post "$LOTE_OK")" 200
check 'ok:true (tudo gravou)' "$(jv "$J" "d['ok']")" True
check '8 itens (nome+ativo+3 precos+3 estoques)' "$(jv "$J" "len(d['itens'])")" 8
check 'item nome gravou' "$(jv "$J" "[i for i in d['itens'] if i['tipo']=='nome'][0]['gravado']")" li
check 'item ativo gravou' "$(jv "$J" "[i for i in d['itens'] if i['tipo']=='ativo'][0]['gravado']")" li
check 'item preco (CAM-T601) gravou os 3 degraus' "$(jv "$J" "[i for i in d['itens'] if i.get('alvo')=='CAM-T601'][0]['gravado']")" balcao+li+vinculo
check 'PATCH da base aconteceu pros 3 preços' "$([ -f "$W/bling/patch-base-601.json" ] && [ -f "$W/bling/patch-base-602.json" ] && [ -f "$W/bling/patch-base-603.json" ] && echo sim || echo nao)" sim
check 'Plano 300: preço via LOTE também atualiza o ESPELHO local na hora (mesma produto_preco_editar())' \
  "$(sqlite3 "$W/app.sqlite" "SELECT preco FROM bling_produtos WHERE id=601")" 69.9
check 'motivo vazio virou "ajuste pelo painel"' "$(jv "$W/bling/post-estoques-601.json" "'ajuste pelo painel' in d['observacoes']")" True
check 'audit gravou o lote' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='produto_editar_lote'")" 1

echo "-- lote: FALHA PARCIAL — vínculo do preço 604 recusa; os OUTROS itens continuam"
rm -f "$W/li/put-preco-604.json" "$W/li/put-preco-605.json" "$W/bling/post-estoques-605.json" "$W/li/put-produto-501.json"
LOTE_PARCIAL='{"action":"lote","produto_id_pai":501,"mudancas":{
  "nome":"Camiseta com Falha Parcial",
  "precos":[{"produto_id":604,"sku":"CAM-T604","cheio":49.90},{"produto_id":605,"sku":"CAM-T605","cheio":49.90}],
  "estoques":[{"sku":"CAM-T605","balanco":3}],
  "motivo":"contagem"
},"csrf":"csrf297"}'
check 'lote com falha parcial -> AINDA 200 (não é erro de requisição)' "$(post "$LOTE_PARCIAL")" 200
check 'ok:false (pelo menos um item falhou)' "$(jv "$J" "d['ok']")" False
check 'o item do preço 604 falhou' "$(jv "$J" "[i for i in d['itens'] if i.get('alvo')=='CAM-T604'][0]['ok']")" False
check 'o item do preço 604 diz o que JÁ gravou (li) antes de falhar' "$(jv "$J" "[i for i in d['itens'] if i.get('alvo')=='CAM-T604'][0]['gravado']")" li
check 'o preço 605 (item seguinte) AINDA foi tentado e gravou' "$(jv "$J" "[i for i in d['itens'] if i.get('alvo')=='CAM-T605'][0]['ok']")" True
check 'o estoque de CAM-T605 (item depois do preço que falhou) AINDA gravou' "$([ -f "$W/bling/post-estoques-605.json" ] && echo sim || echo nao)" sim
check 'o nome (item ANTES na ordem) também gravou' "$([ -f "$W/li/put-produto-501.json" ] && echo sim || echo nao)" sim

echo "-- lote: estoque de estampa de COMPOSIÇÃO (Plano 303) — ganha estoque PRÓPRIO junto com os outros itens"
rm -f "$W/bling/post-estoques-601.json" "$W/bling/post-estoques-608.json" "$W/bling/patch-estrutura-608.json" "$W/li/put-produto-501.json"
LOTE_COMPOSICAO='{"action":"lote","produto_id_pai":501,"mudancas":{
  "nome":"Camiseta com Item de Composição",
  "estoques":[{"sku":"CAM-T608-COMP","balanco":40},{"sku":"CAM-T601","balanco":11}],
  "motivo":"edicao pelo lote"
},"csrf":"csrf297"}'
check 'lote com item de composição -> 200' "$(post "$LOTE_COMPOSICAO")" 200
check 'ok:true (Plano 303 — composição não bloqueia mais, todos os itens gravam)' "$(jv "$J" "d['ok']")" True
check 'o item CAM-T608-COMP gravou' "$(jv "$J" "[i for i in d['itens'] if i.get('alvo')=='CAM-T608-COMP'][0]['ok']")" True
check 'PATCH de estrutura aconteceu (troca pra estoque próprio)' "$([ -f "$W/bling/patch-estrutura-608.json" ] && echo sim || echo nao)" sim
check 'o balanço da estampa chegou no Bling, com o valor digitado (40)' "$(jv "$W/bling/post-estoques-608.json" "d['quantidade']")" 40
check 'o OUTRO estoque do mesmo lote (CAM-T601) gravou normalmente' "$([ -f "$W/bling/post-estoques-601.json" ] && echo sim || echo nao)" sim
check 'o nome (item independente) também gravou' "$([ -f "$W/li/put-produto-501.json" ] && echo sim || echo nao)" sim

echo "-- lote: dry_run não escreve nada, cada item tem preview"
rm -f "$W"/li/put-preco-60*.json "$W"/bling/post-estoques-60*.json
R="$(post '{"action":"lote","produto_id_pai":501,"mudancas":{"nome":"Camiseta Dry Run","precos":[{"produto_id":601,"sku":"CAM-T601","cheio":88.80}],"estoques":[{"sku":"CAM-T601","balanco":5}]},"csrf":"csrf297","dry_run":true}')"
check 'dry_run -> 200' "$R" 200
check 'dry_run: ok:true' "$(jv "$J" "d['ok']")" True
check 'dry_run: item de preço tem preview' "$(jv "$J" "'preview' in [i for i in d['itens'] if i['tipo']=='preco'][0]")" True
check 'dry_run NÃO escreveu o preço 601' "$([ -f "$W/li/put-preco-601.json" ] && echo sim || echo nao)" nao
check 'dry_run NÃO escreveu o estoque 601' "$([ -f "$W/bling/post-estoques-601.json" ] && echo sim || echo nao)" nao

echo "-- lote: smoke com 7 tamanhos (preço + estoque cada) — completa e ok:true"
PRECOS7=$(python3 -c "print(','.join('{\"produto_id\":%d,\"sku\":\"CAM-T%d\",\"cheio\":77.70}' % (i,i) for i in range(701,708)))")
ESTOQUES7=$(python3 -c "print(','.join('{\"sku\":\"CAM-T%d\",\"balanco\":%d}' % (i,i-700) for i in range(701,708)))")
LOTE7="{\"action\":\"lote\",\"produto_id_pai\":501,\"mudancas\":{\"precos\":[$PRECOS7],\"estoques\":[$ESTOQUES7]},\"csrf\":\"csrf297\"}"
R7="$(post "$LOTE7")"
check '7 tamanhos: 200' "$R7" 200
check '7 tamanhos: ok:true' "$(jv "$J" "d['ok']")" True
check '7 tamanhos: 14 itens (7 preços + 7 estoques)' "$(jv "$J" "len(d['itens'])")" 14

echo "-- Mutação real: lote PARA no primeiro item que falha (o jeito ERRADO de fazer)"
# Copia a árvore, troca o `foreach` dos preços por um que RETORNA no primeiro erro em
# vez de continuar — prova que os testes de falha parcial acima cairiam com essa
# regressão (itens depois do que falhou nunca seriam tentados).
WM="$(mktemp -d)"; cp -R "$WEB" "$WM/web"
cat > "$WM/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = <<<'PHP'
    $r = produto_preco_editar($pdo, $liId, $sku, $v['valores'], $dryRun);
    $itens[] = ['tipo' => 'preco', 'alvo' => $sku, 'ok' => $r['ok'], 'erro' => $r['erro'] ?? null,
      'gravado' => produto_lote_gravado_preco($r), 'preview' => $r['preview'] ?? null];
  }
PHP;
$mutado = <<<'PHP'
    $r = produto_preco_editar($pdo, $liId, $sku, $v['valores'], $dryRun);
    $itens[] = ['tipo' => 'preco', 'alvo' => $sku, 'ok' => $r['ok'], 'erro' => $r['erro'] ?? null,
      'gravado' => produto_lote_gravado_preco($r), 'preview' => $r['preview'] ?? null];
    if (!$r['ok']) { return ['status' => 200, 'ok' => false, 'itens' => $itens]; }   /* MUTAÇÃO: pára tudo */
  }
PHP;
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação: não achei o foreach de preços pra mutar (mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM/mutar.php" "$WM/web/inc/produto_acoes.php"
PORT_MUT="${PROD_LOTE_PORT_MUT:-8400}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT") 2>/dev/null; then echo "porta $PORT_MUT ocupada — use PROD_LOTE_PORT_MUT"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT" -t "$WM/web" >>"$W/srv.log" 2>&1 & SRV_MUT_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT) 2>/dev/null; then break; fi; sleep .1; done
  BASE_MUT="http://127.0.0.1:$PORT_MUT/api/produto_acoes.php"
  rm -f "$W/bling/post-estoques-605.json"
  R_MUT="$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -H 'Content-Type: application/json' --data-binary "$LOTE_PARCIAL" "$BASE_MUT")"
  check 'mutante: ainda 200' "$R_MUT" 200
  check 'mutante: preço 604 falhou igual' "$(jv "$J" "[i for i in d['itens'] if i.get('alvo')=='CAM-T604'][0]['ok']")" False
  check 'MUTAÇÃO CONFIRMADA: o preço 605 (item seguinte) NÃO foi nem tentado' "$(jv "$J" "any(i.get('alvo')=='CAM-T605' for i in d['itens'])")" False
  check 'MUTAÇÃO CONFIRMADA: o estoque de CAM-T605 (ainda mais adiante) também não gravou' "$([ -f "$W/bling/post-estoques-605.json" ] && echo sim || echo nao)" nao
  kill "$SRV_MUT_PID" 2>/dev/null || true
fi
rm -rf "$WM"

echo "$falhas FALHA(S)"
[ "$falhas" -eq 0 ] && echo "test-produto-lote: TODOS OS CHECKS PASSARAM"
exit $([ "$falhas" -eq 0 ] && echo 0 || echo 1)
