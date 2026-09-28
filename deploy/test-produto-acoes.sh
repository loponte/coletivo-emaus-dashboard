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
trap 'for _p in "${SRV_PID:-}" "${BLING_PID:-}" "${LI_PID:-}" "${SRV_MUT_PID:-}" "${SRV_MUT2_PID:-}" "${SRV_MUT3_PID:-}" "${SRV_MUT3B_PID:-}" "${SRV_MUT4_PID:-}" "${SRV_MUT3C_PID:-}" "${SRV_MUT3D_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W" "${WM:-}" "${WM2:-}" "${WM3:-}" "${WM3B:-}" "${WM4:-}" "${WM3C:-}" "${WM3D:-}"' EXIT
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
# Plano 300 — semeia o ESPELHO local do site (clientes.sqlite.produtos), pelo MESMO
# caminho de produção (clientes_db_upsert_webhook_produto), pra provar que uma edição
# de preço atualiza esse espelho na hora (produto_precos_mirror_atualizar()).
PAINEL_CONFIG="$W/painel-config.php" php -r '
  require $argv[1] . "/inc/bootstrap.php";
  require $argv[1] . "/inc/clientes_db.php";
  clientes_db_upsert_webhook_produto(clientes_db(), [["id" => 501, "pai" => null,
    "nome" => "Camiseta Emaús G", "sku" => "CAM-EMAUS-G", "ativo" => true, "removido" => false,
    "preco_cheio" => 79.9, "data_modificacao" => "2026-01-01T00:00:00.000Z"]]);
' "$WEB"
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
  // Plano 298 — 999/998 simulam o degrau 2 (site/LI) falhando DEPOIS do balcão já ter
  // gravado (999 = o desfazer do balcão funciona depois; 998 = o desfazer TAMBÉM falha
  // — o par de cenários do tudo-ou-nada).
  if ($id === 999 || $id === 998) out(['error' => ['description' => 'recusado de propósito (teste de falha no degrau 2 — site)']], 400);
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
  // Plano 303 — id 702 simula o balanço falhando DEPOIS da troca de estrutura já ter
  // acontecido (degrau 2 do tudo-ou-nada da estampa).
  if (($body['produto']['id'] ?? null) === 702) out(['error' => ['description' => 'recusado de propósito (teste de balanço falhando depois da troca)']], 400);
  $erros = [];
  if (!isset($body['produto']['id']) || !is_int($body['produto']['id'])) $erros[] = 'produto.id (tem de ser inteiro)';
  if (($body['deposito']['id'] ?? null) !== 655950089) $erros[] = 'deposito.id (tem de ser 655950089, o único depósito da conta)';
  if (!in_array($body['operacao'] ?? null, ['B', 'E', 'S'], true)) $erros[] = 'operacao (B/E/S)';
  if (!isset($body['quantidade']) || !is_numeric($body['quantidade'])) $erros[] = 'quantidade (numérica)';
  if (empty($body['observacoes'])) $erros[] = 'observacoes (obrigatório — é a auditoria dentro do próprio Bling)';
  if ($erros) out(['error' => ['description' => 'formato errado: ' . implode(' · ', $erros)]], 400);
  file_put_contents("$w/bling/post-estoques.json", json_encode($body));
  file_put_contents("$w/bling/saldo-{$body['produto']['id']}.txt", (string) $body['quantidade']);
  out(['data' => ['id' => 999]], 201);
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
// Plano 296 (decisão do Loponte, 24/09) — vínculo da loja: GET pra achar o id do
// vínculo, PUT pra mudar o preço da loja. O fake REJEITA um PUT sem 'loja'/'produto'
// no body (formato errado). `codigo` = id da variação na LI (produto_id do POST, NÃO
// necessariamente igual ao idBling — nos cenários 602/603 o produto_id é 999/998, de
// propósito, pra derrubar o degrau da LI enquanto o idBling é outro) — é o `codigo`
// que produto_bling_vinculo_buscar() casa (achado de produção: BLING_LOJA_ID não
// existe fora de teste, e não dá pra criar essa chave — ver o comentário na função).
$VINCULOS = [
  501 => ['id' => 8001, 'codigo' => '501'], 505 => 'errado',
  601 => ['id' => 8601, 'codigo' => '601'],
  602 => ['id' => 8602, 'codigo' => '999'],   // produto_id do POST desse cenário é 999
  603 => ['id' => 8603, 'codigo' => '998'],   // produto_id do POST desse cenário é 998
  604 => ['id' => 8604, 'codigo' => '604'],
  605 => ['id' => 8605, 'codigo' => '605'],
  506 => ['id' => 8506, 'codigo' => '506'],
  990 => ['id' => 8990, 'codigo' => '990'],   // Plano 300 — fixture da mutação do espelho local
];
if ($m === 'GET' && $path === '/produtos/lojas') {
  parse_str($_SERVER['QUERY_STRING'] ?? '', $q);
  $idProduto = (int) ($q['idProduto'] ?? 0);
  if (!array_key_exists($idProduto, $VINCULOS)) out(['data' => []]);
  if ($VINCULOS[$idProduto] === 'errado') {
    // Plano 296 (bancada) — vínculo existe, mas o `codigo` NÃO bate com o produto_id
    // da variação: simula o "sem match" que a decisão de produção descobriu.
    out(['data' => [['id' => 8005, 'codigo' => 'OUTRO-PRODUTO', 'preco' => 40.0, 'loja' => ['id' => 203136992],
      'produto' => ['id' => 999999], 'promocao' => null]]]);
  }
  $v = $VINCULOS[$idProduto];
  out(['data' => [['id' => $v['id'], 'codigo' => $v['codigo'], 'preco' => 79.9,
    'loja' => ['id' => 203136992], 'produto' => ['id' => $idProduto], 'promocao' => null]]]);
}
if ($m === 'PUT' && preg_match('#^/produtos/lojas/(\d+)$#', $path, $x)) {
  // Plano 298: 8604/8605 recusam de propósito — simulam o DEGRAU 3 (vínculo/loja)
  // falhando DEPOIS do balcão E do site já terem gravado (tudo-ou-nada: o balcão tem
  // de ser DESFEITO nesses dois casos).
  if (in_array((int) $x[1], [8604, 8605], true)) out(['error' => ['description' => 'recusado de propósito (teste de falha no degrau 3 — vínculo)']], 400);
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  if (array_key_exists('id', $body)) out(['error' => ['description' => "formato errado: 'id' não pode voltar no PUT do vínculo"]], 400);
  if (!isset($body['loja']['id']) || !isset($body['produto']['id'])) out(['error' => ['description' => "formato errado: falta 'loja'/'produto' no body do vínculo"]], 400);
  if (!isset($body['preco']) || !is_numeric($body['preco'])) out(['error' => ['description' => 'formato errado: preco ausente/não numérico']], 400);
  file_put_contents("$w/bling/put-vinculo-{$x[1]}.json", json_encode($body));
  out(['data' => ['id' => (int) $x[1]] + $body], 200);
}
// Plano 298 — GET /produtos/{id}: a VARIAÇÃO bruta (formato, estrutura, preço
// ANTERIOR — a pré-checagem do tudo-ou-nada lê isto ANTES de qualquer escrita). id=506
// é o caso de COMPOSIÇÃO (formato 'E', a estampa é feita da camiseta LISA componente
// 777 + estampa — igual à FREEDOM do incidente). Os demais são 'S' (simples), cada um
// com um preço "anterior" PRÓPRIO — é o valor que o desfazer do balcão tenta restaurar.
$ANTERIORES = [501 => 79.9, 601 => 30.0, 602 => 40.0, 603 => 41.0, 604 => 42.0, 605 => 43.0, 506 => 120.0];
$ESTRUTURA_506 = ['tipoEstoque' => 'V', 'lancamentoEstoque' => false,
  'componentes' => [['produto' => ['id' => 777], 'quantidade' => 1]]];
// Plano 303 — estampas de teste do estoque PRÓPRIO. 700/702/703 começam em 'V' (puxa da
// lisa 777, prova real do Passo 0: lancamentoEstoque='' nesse tipo); 701 já nasce 'F'
// (estoque já é próprio, lancamentoEstoque='P' — o único valor aceito nesse tipo).
$ESTRUTURAS_ESTOQUE = [
  700 => ['tipoEstoque' => 'V', 'lancamentoEstoque' => '', 'componentes' => [['produto' => ['id' => 777], 'quantidade' => 1]]],
  701 => ['tipoEstoque' => 'F', 'lancamentoEstoque' => 'P', 'componentes' => [['produto' => ['id' => 777], 'quantidade' => 1]]],
  702 => ['tipoEstoque' => 'V', 'lancamentoEstoque' => '', 'componentes' => [['produto' => ['id' => 777], 'quantidade' => 1]]],
  703 => ['tipoEstoque' => 'V', 'lancamentoEstoque' => '', 'componentes' => [['produto' => ['id' => 777], 'quantidade' => 1]]],
  // Plano 303 (conserto do Planejador) — 704 vem do GET SEM componentes (a guarda tem
  // de recusar antes de mandar {componentes:[]} pro Bling — isso apagaria a composição
  // de verdade); 705/706 são só pro teste de cache do tipoEstoque (item 2 do conserto).
  704 => ['tipoEstoque' => 'V', 'lancamentoEstoque' => '', 'componentes' => []],
  705 => ['tipoEstoque' => 'V', 'lancamentoEstoque' => '', 'componentes' => [['produto' => ['id' => 777], 'quantidade' => 1]]],
  706 => ['tipoEstoque' => 'V', 'lancamentoEstoque' => '', 'componentes' => [['produto' => ['id' => 777], 'quantidade' => 1]]],
];
if ($m === 'GET' && preg_match('#^/produtos/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  if (isset($ESTRUTURAS_ESTOQUE[$id])) {
    // Plano 303 (teste de cache) — se já existe um PATCH de estrutura gravado pra este
    // id, o GET devolve o estado NOVO (o real Bling lembra a troca); sem isso o fake
    // fica estático e o teste de invalidação de cache nunca veria a mudança de verdade.
    $estruturaArquivo = "$w/bling/patch-estrutura-$id.json";
    $estrutura = file_exists($estruturaArquivo) ? (json_decode(file_get_contents($estruturaArquivo), true)['estrutura'] ?? $ESTRUTURAS_ESTOQUE[$id]) : $ESTRUTURAS_ESTOQUE[$id];
    out(['data' => ['id' => $id, 'formato' => 'E', 'preco' => 60.0, 'estrutura' => $estrutura]]);
  }
  $preco = $ANTERIORES[$id] ?? 79.9;
  if ($id === 506) out(['data' => ['id' => $id, 'formato' => 'E', 'preco' => $preco, 'estrutura' => $ESTRUTURA_506]]);
  out(['data' => ['id' => $id, 'formato' => 'S', 'preco' => $preco]]);
}
// Plano 298 — PATCH /produtos/{id}: preço BASE/balcão. Achado do Planejador em
// produção (24/09, produto de teste HEW8DPUST-xg): o Bling REAL aceita {preco}
// sozinho SÓ em formato 'S' — em formato 'E' (composição), o PATCH só-preço faz o
// Bling validar a estrutura como VAZIA e recusar com o MESMO texto de erro real
// (VALIDATION_ERROR: tipoEstoque inválido + produto da estrutura não encontrado); tem
// de mandar `estrutura` INTEIRA, idêntica à do GET. id=601 recusa QUALQUER PATCH (o
// degrau 1 do tudo-ou-nada falhando, nada mais é tocado); 603/605 recusam
// especificamente quando `preco` é o valor ANTERIOR — simula o DESFAZER (o 2º PATCH,
// depois de site/vínculo terem falhado) falhando também, o pior caso do tudo-ou-nada.
if ($m === 'PATCH' && preg_match('#^/produtos/(\d+)$#', $path, $x)) {
  $id = (int) $x[1];
  $body = json_decode(file_get_contents('php://input'), true) ?: [];
  // Plano 303 — PATCH SÓ de estrutura (sem 'preco'): a troca de tipoEstoque da estampa
  // (estoque próprio). Rota SEPARADA do PATCH de preço logo abaixo (que sempre manda
  // 'preco') — o achado real do Passo 0: 'F' EXIGE lancamentoEstoque em P/M/A (vazio
  // dá 400 "Opção lançar estoque inválida"); 'V' espera lancamentoEstoque vazio.
  if (!array_key_exists('preco', $body) && array_key_exists('estrutura', $body)) {
    if ($id === 703) out(['error' => ['description' => 'recusado de propósito (teste de troca de estrutura falhando)']], 400);
    if (array_keys($body) !== ['estrutura']) out(['error' => ['description' => 'formato errado: PATCH de estrutura só aceita a chave estrutura']], 400);
    $est = $body['estrutura'];
    if (($est['tipoEstoque'] ?? null) === 'F' && !in_array($est['lancamentoEstoque'] ?? null, ['P', 'M', 'A'], true)) {
      out(['error' => ['description' => 'Opção lançar estoque inválida. Os valores aceitos são P (produto), M (componente) e A (produto e componente)']], 400);
    }
    if (($est['tipoEstoque'] ?? null) === 'V' && ($est['lancamentoEstoque'] ?? null) !== '') {
      out(['error' => ['description' => 'formato errado: tipoEstoque V espera lancamentoEstoque vazio']], 400);
    }
    file_put_contents("$w/bling/patch-estrutura-$id.json", json_encode($body));
    out(['data' => ['id' => $id, 'estrutura' => $est]], 200);
  }
  if ($id === 601) out(['error' => ['description' => 'recusado de propósito (teste de falha no degrau 1 — balcão)']], 400);
  if (!isset($body['preco']) || !is_numeric($body['preco']) || is_string($body['preco'])) {
    out(['error' => ['description' => 'formato errado: preco ausente ou não numérico']], 400);
  }
  if (in_array($id, [603, 605], true) && isset($ANTERIORES[$id]) && (float) $body['preco'] === $ANTERIORES[$id]) {
    out(['error' => ['description' => 'recusado de propósito (teste de DESFAZER falhando também)']], 400);
  }
  if ($id === 506) {
    if (!isset($body['estrutura'])) {
      out(['error' => ['description' => "VALIDATION_ERROR: Tipo de estoque inválido (tipoEstoque); produto id inserido na estrutura não foi encontrado"]], 400);
    }
    if ($body['estrutura'] !== $ESTRUTURA_506) out(['error' => ['description' => 'formato errado: estrutura não bate com a da variação']], 400);
    if (array_keys($body) !== ['preco', 'estrutura']) out(['error' => ['description' => 'formato errado: campo a mais no PATCH de composição']], 400);
  } else {
    if (array_keys($body) !== ['preco']) out(['error' => ['description' => "formato errado: produto SIMPLES só aceita 'preco' — " . implode(',', array_keys($body)) . ' veio a mais']], 400);
  }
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

echo "-- preco (variação): TRIPLO-WRITE, ORDEM NOVA (Plano 298) — balcão (PATCH) → site (LI) → loja (vínculo)"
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
check 'PATCH do preço BASE (formato simples) só tem "preco"' "$(jv "$W/bling/patch-base-501.json" "list(d.keys())")" "['preco']"
check 'PATCH do preço BASE tem o valor novo' "$(jv "$W/bling/patch-base-501.json" "d['preco']")" 89.9

echo "-- preco: ESPELHOS LOCAIS atualizados NA HORA (Plano 300 — sem isto, o resumo mostraria o preço velho até o seed/sync do dia seguinte)"
check 'espelho do Bling (bling_produtos.preco) já mostra o valor NOVO' "$(sqlite3 "$W/app.sqlite" "SELECT preco FROM bling_produtos WHERE id=501")" 89.9
check 'espelho do site (clientes.sqlite.produtos.preco_cheio) já mostra o valor NOVO' "$(sqlite3 "$W/clientes.sqlite" "SELECT preco_cheio FROM produtos WHERE id=501")" 89.9
check 'preco_promocional do espelho do site também atualizou' "$(sqlite3 "$W/clientes.sqlite" "SELECT preco_promocional FROM produtos WHERE id=501")" 79.9
check 'preco_venda do espelho do site = o promocional (é o que a LI cobra)' "$(sqlite3 "$W/clientes.sqlite" "SELECT preco_venda FROM produtos WHERE id=501")" 79.9

check 'cheio<=0 -> 400 sem chamar a LI' "$(post '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":0,"csrf":"csrf296"}')" 400
check 'promocional >= cheio -> 400' "$(post '{"action":"preco","produto_id":501,"sku":"CAM-EMAUS-G","cheio":50,"promocional":60,"csrf":"csrf296"}')" 400
check 'sku que não existe no espelho do Bling -> 404, sem quebrar' "$(post '{"action":"preco","produto_id":501,"sku":"SKU-FANTASMA","cheio":10,"csrf":"csrf296"}')" 404

echo "-- preco: pré-checagem falha (codigo não bate / sem vínculo) -> 502 ANTES de qualquer escrita"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(505,'CAM-CODIGO-ERRADO','Camiseta codigo errado','camiseta codigo errado',40,'A','V')"
rm -f "$W/li/put-preco-505.json" "$W/bling/patch-base-505.json"
R="$(post '{"action":"preco","produto_id":505,"sku":"CAM-CODIGO-ERRADO","cheio":49.90,"csrf":"csrf296"}')"
check 'sem match de codigo -> 502' "$R" 502
check 'Plano 298: NADA foi escrito (pré-checagem é ANTES de qualquer escrita) — LI intocada' "$([ -f "$W/li/put-preco-505.json" ] && echo sim || echo nao)" nao
check 'Plano 298: balcão também intocado' "$([ -f "$W/bling/patch-base-505.json" ] && echo sim || echo nao)" nao

sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(502,'CAM-SEM-VINCULO','Camiseta sem vínculo','camiseta sem vinculo',50,'A','V')"
rm -f "$W/li/put-preco-502.json" "$W/bling/patch-base-502.json"
R="$(post '{"action":"preco","produto_id":502,"sku":"CAM-SEM-VINCULO","cheio":99.90,"csrf":"csrf296"}')"
check 'vínculo não encontrado -> 502' "$R" 502
check 'Plano 298: NADA foi escrito — LI intocada' "$([ -f "$W/li/put-preco-502.json" ] && echo sim || echo nao)" nao
check 'Plano 298: balcão também intocado' "$([ -f "$W/bling/patch-base-502.json" ] && echo sim || echo nao)" nao

echo "-- preco: DEGRAU 1 (balcão) falha -> NADA MAIS é tocado (site e loja continuam como estavam)"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(601,'CAM-BALCAO-FALHA','Camiseta balcão falha','camiseta balcao falha',60,'A','V')"
rm -f "$W/li/put-preco-601.json" "$W/bling/put-vinculo-8601.json" "$W/bling/patch-base-601.json"
R="$(post '{"action":"preco","produto_id":601,"sku":"CAM-BALCAO-FALHA","cheio":55.00,"csrf":"csrf296"}')"
check 'balcão recusou -> 502' "$R" 502
check 'mensagem diz que NADA foi gravado' "$(jv "$J" "'Nada foi gravado' in d['erro']")" True
check 'balcão NÃO gravou (a recusa não escreve arquivo)' "$([ -f "$W/bling/patch-base-601.json" ] && echo sim || echo nao)" nao
check 'site (LI) NUNCA foi tocado — balcão falhou primeiro' "$([ -f "$W/li/put-preco-601.json" ] && echo sim || echo nao)" nao
check 'loja (vínculo) NUNCA foi tocada' "$([ -f "$W/bling/put-vinculo-8601.json" ] && echo sim || echo nao)" nao

echo "-- preco: DEGRAU 2 (site) falha DEPOIS do balcão já ter gravado — desfazer FUNCIONA (net: nada mudou)"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(602,'CAM-SITE-DESFAZ-OK','Camiseta site desfaz ok','camiseta site desfaz ok',60,'A','V')"
rm -f "$W/li/put-preco-999.json" "$W/bling/put-vinculo-8602.json" "$W/bling/patch-base-602.json"
R="$(post '{"action":"preco","produto_id":999,"sku":"CAM-SITE-DESFAZ-OK","cheio":88.00,"csrf":"csrf296"}')"
check 'site (LI) recusou -> 502' "$R" 502
check 'mensagem diz que o balcão foi DESFEITO' "$(jv "$J" "'DESFEITO' in d['erro']")" True
check 'o balcão foi escrito duas vezes: gravou o novo, depois desfez pro anterior (40.0)' "$(jv "$W/bling/patch-base-602.json" "d['preco']")" 40
check 'a LI NUNCA gravou (a escrita foi recusada)' "$([ -f "$W/li/put-preco-999.json" ] && echo sim || echo nao)" nao
check 'a loja (vínculo) NUNCA foi tentada — parou no degrau 2' "$([ -f "$W/bling/put-vinculo-8602.json" ] && echo sim || echo nao)" nao
check 'Plano 300: desfazer funcionou -> o ESPELHO local também volta pro anterior (40.0), não fica no valor transiente (88.0)' "$(sqlite3 "$W/app.sqlite" "SELECT preco FROM bling_produtos WHERE id=602")" 40.0

echo "-- preco: DEGRAU 2 (site) falha E o desfazer do balcão TAMBÉM falha — o pior caso"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(603,'CAM-SITE-DESFAZ-FALHA','Camiseta site desfaz falha','camiseta site desfaz falha',60,'A','V')"
rm -f "$W/li/put-preco-998.json" "$W/bling/put-vinculo-8603.json" "$W/bling/patch-base-603.json"
R="$(post '{"action":"preco","produto_id":998,"sku":"CAM-SITE-DESFAZ-FALHA","cheio":90.00,"csrf":"csrf296"}')"
check 'site (LI) recusou -> 502' "$R" 502
check 'mensagem AVISA que o desfazer FALHOU (ATENÇÃO)' "$(jv "$J" "'ATENÇÃO' in d['erro'] and 'não consegui desfazer' in d['erro']")" True
check 'o balcão FICOU no valor NOVO (90.0) — o desfazer foi recusado, nunca sobrescreveu o arquivo' "$(jv "$W/bling/patch-base-603.json" "d['preco']")" 90
check 'Plano 300: desfazer FALHOU -> o ESPELHO fica no valor NOVO (90.0) — é o que está DE VERDADE no Bling' "$(sqlite3 "$W/app.sqlite" "SELECT preco FROM bling_produtos WHERE id=603")" 90.0

echo "-- preco: DEGRAU 3 (loja/vínculo) falha DEPOIS de balcão+site já terem gravado — desfazer FUNCIONA"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(604,'CAM-VINCULO-DESFAZ-OK','Camiseta vínculo desfaz ok','camiseta vinculo desfaz ok',60,'A','V')"
rm -f "$W/li/put-preco-604.json" "$W/bling/put-vinculo-8604.json" "$W/bling/patch-base-604.json"
R="$(post '{"action":"preco","produto_id":604,"sku":"CAM-VINCULO-DESFAZ-OK","cheio":95.00,"csrf":"csrf296"}')"
check 'loja (vínculo) recusou -> 502' "$R" 502
check 'mensagem diz que o balcão foi DESFEITO e o site FICOU com o preço novo' "$(jv "$J" "'DESFEITO' in d['erro'] and 'site continua com o preço novo' in d['erro']")" True
check 'o site (LI) JÁ TINHA gravado' "$([ -f "$W/li/put-preco-604.json" ] && echo sim || echo nao)" sim
check 'o balcão voltou pro anterior (42.0) — desfeito' "$(jv "$W/bling/patch-base-604.json" "d['preco']")" 42
check 'a loja (vínculo) NUNCA gravou (foi recusada)' "$([ -f "$W/bling/put-vinculo-8604.json" ] && echo sim || echo nao)" nao
check 'Plano 300: desfazer funcionou -> o ESPELHO volta pro anterior (42.0)' "$(sqlite3 "$W/app.sqlite" "SELECT preco FROM bling_produtos WHERE id=604")" 42.0

echo "-- preco: DEGRAU 3 (loja/vínculo) falha E o desfazer do balcão TAMBÉM falha — o pior caso"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(605,'CAM-VINCULO-DESFAZ-FALHA','Camiseta vínculo desfaz falha','camiseta vinculo desfaz falha',60,'A','V')"
rm -f "$W/li/put-preco-605.json" "$W/bling/put-vinculo-8605.json" "$W/bling/patch-base-605.json"
R="$(post '{"action":"preco","produto_id":605,"sku":"CAM-VINCULO-DESFAZ-FALHA","cheio":97.00,"csrf":"csrf296"}')"
check 'loja (vínculo) recusou -> 502' "$R" 502
check 'mensagem AVISA que o desfazer FALHOU (ATENÇÃO)' "$(jv "$J" "'ATENÇÃO' in d['erro'] and 'não consegui desfazer' in d['erro']")" True
check 'o site (LI) JÁ TINHA gravado' "$([ -f "$W/li/put-preco-605.json" ] && echo sim || echo nao)" sim
check 'o balcão FICOU no valor NOVO (97.0) — desfazer recusado' "$(jv "$W/bling/patch-base-605.json" "d['preco']")" 97
check 'Plano 300: desfazer FALHOU -> o ESPELHO fica no valor NOVO (97.0)' "$(sqlite3 "$W/app.sqlite" "SELECT preco FROM bling_produtos WHERE id=605")" 97.0

echo "-- preco: produto COMPOSIÇÃO (formato 'E', achado real de produção 24/09) — PATCH leva a estrutura inteira"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(506,'CAM-COMPOSTO','Camiseta composta (estampa)','camiseta composta',60,'A','E')"
rm -f "$W/li/put-preco-506.json" "$W/bling/put-vinculo-8506.json" "$W/bling/patch-base-506.json"
R="$(post '{"action":"preco","produto_id":506,"sku":"CAM-COMPOSTO","cheio":150.00,"csrf":"csrf296"}')"
check 'composição: 200 (a estrutura foi junto, o fake aceitou)' "$R" 200
check 'composição: PATCH tem preco+estrutura (não só preco)' "$(jv "$W/bling/patch-base-506.json" "sorted(d.keys())")" "['estrutura', 'preco']"
check 'composição: a estrutura tem o componente (camiseta lisa 777)' "$(jv "$W/bling/patch-base-506.json" "d['estrutura']['componentes'][0]['produto']['id']")" 777
check 'composição: site e loja também gravaram (triplo completo)' "$([ -f "$W/li/put-preco-506.json" ] && [ -f "$W/bling/put-vinculo-8506.json" ] && echo sim || echo nao)" sim

echo "-- preco: fake do Bling rejeita PATCH com campo extra e preco como string (produto simples)"
check '(sanidade do fake) PATCH com campo extra -> 400' "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -H 'Authorization: Bearer tok' -H 'Content-Type: application/json' -d '{"preco":10,"nome":"x"}' "http://127.0.0.1:$BLING_PORT/produtos/501")" 400
check '(sanidade do fake) PATCH com preco string -> 400' "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -H 'Authorization: Bearer tok' -H 'Content-Type: application/json' -d '{"preco":"10.00"}' "http://127.0.0.1:$BLING_PORT/produtos/501")" 400
check '(sanidade do fake) formato E: PATCH só {preco} (sem estrutura) -> 400, é o erro REAL do Bling' \
  "$(curl -s -o "$J" -w '%{http_code}' -X PATCH -H 'Authorization: Bearer tok' -H 'Content-Type: application/json' -d '{"preco":10}' "http://127.0.0.1:$BLING_PORT/produtos/506")" 400
check '(sanidade do fake) formato E sem estrutura: mensagem é o VALIDATION_ERROR real' "$(jv "$J" "'VALIDATION_ERROR' in d['error']['description'] and 'tipoEstoque' in d['error']['description']")" True

echo "-- estoque (variação, pelo BLING): resolve SKU pelo espelho, POST /estoques"
: > "$W/bling/log.txt"   # Plano 304-B: conta só as leituras de saldo desta ação
check 'estoque válido -> 200' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":12,"motivo":"contagem fisica","csrf":"csrf296"}')" 200
check 'POST chegou no Bling' "$([ -f "$W/bling/post-estoques.json" ] && echo sim || echo nao)" sim
check 'produto.id resolvido pelo espelho' "$(jv "$W/bling/post-estoques.json" "d['produto']['id']")" 501
check 'deposito.id certo' "$(jv "$W/bling/post-estoques.json" "d['deposito']['id']")" 655950089
check 'operacao B (balanço)' "$(jv "$W/bling/post-estoques.json" "d['operacao']")" B
check 'quantidade' "$(jv "$W/bling/post-estoques.json" "d['quantidade']")" 12
# Plano 304-B — a resposta HTTP traz a conta do número único e o virtual relido.
check 'resposta traz a conta (N 12, 0 reservas) e o estoque real relido (12)' "$(jv "$J" "d['conta']['estoque']==12 and d['conta']['reservas']==0 and d['estoque_real']==12 and d['aviso'] is None")" True
check 'o Bling foi LIDO ao vivo antes do balanço e RELIDO depois' "$(grep -cF 'GET /estoques/saldos' "$W/bling/log.txt")" 2
check 'observacoes tem o e-mail e o motivo' "$(jv "$W/bling/post-estoques.json" "'admin@t.local' in d['observacoes'] and 'contagem fisica' in d['observacoes']")" True
rm -f "$W/bling/post-estoques.json"
check 'estoque dry_run -> 200' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":3,"motivo":"previa","csrf":"csrf296","dry_run":true}')" 200
check 'dry_run devolve a conta (físico a gravar 3) e NÃO posta' "$(jv "$J" "d['conta']['fisico_gravar']==3")$([ -f "$W/bling/post-estoques.json" ] && echo sim || echo nao)" Truenao
check 'motivo curto (2 chars) -> 200, é válido agora (Plano 297: motivo virou opcional)' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":5,"motivo":"xx","csrf":"csrf296"}')" 200
check 'motivo VAZIO -> 200, vira "ajuste pelo painel"' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":6,"motivo":"","csrf":"csrf296"}')" 200
check 'observacoes com motivo vazio usa o default' "$(jv "$W/bling/post-estoques.json" "'ajuste pelo painel' in d['observacoes']")" True
check 'motivo com 121 chars -> 400 (limite máximo continua)' "$(post "{\"action\":\"estoque\",\"sku\":\"CAM-EMAUS-G\",\"balanco\":5,\"motivo\":\"$(python3 -c 'print("x"*121)')\",\"csrf\":\"csrf296\"}")" 400
check 'balanco negativo -> 400' "$(post '{"action":"estoque","sku":"CAM-EMAUS-G","balanco":-1,"motivo":"contagem","csrf":"csrf296"}')" 400
check 'sku que não existe no Bling -> 404' "$(post '{"action":"estoque","sku":"SKU-FANTASMA","balanco":5,"motivo":"contagem","csrf":"csrf296"}')" 404

echo "-- estoque: estampa de COMPOSIÇÃO (formato 'E', Plano 303) — ganha estoque PRÓPRIO, tudo-ou-nada"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(777,'CAM-LISA-PP','Camiseta Lisa Branca PP','camiseta lisa branca pp',30,'A','S')"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(700,'CAM-ESTAMPA-V','Estampa (puxa da lisa)','estampa puxa da lisa',60,'A','E')"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(701,'CAM-ESTAMPA-F','Estampa (já própria)','estampa ja propria',60,'A','E')"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(702,'CAM-ESTAMPA-BALANCO-FALHA','Estampa balanço falha','estampa balanco falha',60,'A','E')"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(703,'CAM-ESTAMPA-TROCA-FALHA','Estampa troca falha','estampa troca falha',60,'A','E')"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(704,'CAM-ESTAMPA-SEM-COMPONENTES','Estampa sem componentes','estampa sem componentes',60,'A','E')"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(705,'CAM-ESTAMPA-CACHE','Estampa cache','estampa cache',60,'A','E')"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(706,'CAM-ESTAMPA-CACHE-MUT','Estampa cache mutante','estampa cache mutante',60,'A','E')"

echo "  api/produto_estoque_origem.php: tipo_estoque diz pro front se é a 1a vez (Plano 303)"
ORIGEM="$(curl -s -b PAINELSID=admin "http://127.0.0.1:$PORT/api/produto_estoque_origem.php?codigos=CAM-ESTAMPA-V,CAM-ESTAMPA-F")"
echo "$ORIGEM" > "$J"
check 'CAM-ESTAMPA-V (ainda não editada): tipo_estoque = V (puxa da lisa)' "$(jv "$J" "d['origem']['CAM-ESTAMPA-V']['tipo_estoque']")" V
check 'CAM-ESTAMPA-F (já editada antes): tipo_estoque = F (própria)' "$(jv "$J" "d['origem']['CAM-ESTAMPA-F']['tipo_estoque']")" F
check 'os dois continuam formato E' "$(jv "$J" "d['origem']['CAM-ESTAMPA-V']['formato']==\"E\" and d['origem']['CAM-ESTAMPA-F']['formato']==\"E\"")" True

echo "  estampa 'V' (puxa da lisa) -> troca pra 'F' + balanço, os dois gravam"
rm -f "$W/bling/patch-estrutura-700.json" "$W/bling/post-estoques.json"; : > "$W/bling/log.txt"
R="$(post '{"action":"estoque","sku":"CAM-ESTAMPA-V","balanco":7,"motivo":"1a edicao","csrf":"csrf296"}')"
check 'estampa V -> 200 (sem bloqueio nenhum, Plano 303)' "$R" 200
check 'PATCH de estrutura aconteceu (tipoEstoque F, lancamentoEstoque P)' "$(jv "$W/bling/patch-estrutura-700.json" "d['estrutura']['tipoEstoque']==\"F\" and d['estrutura']['lancamentoEstoque']==\"P\"")" True
check 'estrutura preservou os MESMOS componentes do GET (a lisa 777)' "$(jv "$W/bling/patch-estrutura-700.json" "d['estrutura']['componentes'][0]['produto']['id']")" 777
check 'balanço aconteceu, POST /estoques com o valor digitado (7)' "$(jv "$W/bling/post-estoques.json" "d['quantidade']")" 7
check 'espelho local (bling_produtos.estoque) atualizado NA HORA' "$(sqlite3 "$W/app.sqlite" "SELECT estoque FROM bling_produtos WHERE id=700")" 7.0
check 'auditoria registrou a troca' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='estampa_estoque_proprio' AND detail LIKE '%CAM-ESTAMPA-V%'")" 1

echo "  estampa já 'F' (estoque próprio) -> SÓ o balanço, sem PATCH de estrutura nenhum"
rm -f "$W/bling/patch-estrutura-701.json" "$W/bling/post-estoques.json"; : > "$W/bling/log.txt"
R="$(post '{"action":"estoque","sku":"CAM-ESTAMPA-F","balanco":9,"motivo":"ajuste","csrf":"csrf296"}')"
check 'estampa F -> 200' "$R" 200
check 'NENHUM PATCH de estrutura (já era F, nada pra trocar)' "$([ -f "$W/bling/patch-estrutura-701.json" ] && echo sim || echo nao)" nao
check 'balanço aconteceu direto' "$(jv "$W/bling/post-estoques.json" "d['quantidade']")" 9
check 'espelho local atualizado' "$(sqlite3 "$W/app.sqlite" "SELECT estoque FROM bling_produtos WHERE id=701")" 9.0

echo "  balanço FALHA depois da troca (degrau 2) -> DESFAZ a troca (volta pra 'V'), estampa nunca fica em F com número indefinido"
rm -f "$W/bling/patch-estrutura-702.json" "$W/bling/post-estoques.json"
R="$(post '{"action":"estoque","sku":"CAM-ESTAMPA-BALANCO-FALHA","balanco":3,"motivo":"vai falhar","csrf":"csrf296"}')"
check 'balanço falhou -> 502' "$R" 502
check 'mensagem diz que foi DEVOLVIDA a puxar da lisa (desfeito)' "$(jv "$J" "'DEVOLVIDA' in d['erro']")" True
check 'a troca ACONTECEU (PATCH pra F chegou a ser feito antes do balanço falhar)' "$([ -f "$W/bling/patch-estrutura-702.json" ] && echo sim || echo nao)" sim
check 'o desfazer TAMBÉM chegou no Bling: o ÚLTIMO PATCH de estrutura é de volta pra V' "$(jv "$W/bling/patch-estrutura-702.json" "d['estrutura']['tipoEstoque']")" V
check 'espelho local NÃO mudou (o balanço nunca gravou de verdade — segue NULL, nunca foi setado)' "$(sqlite3 "$W/app.sqlite" "SELECT estoque FROM bling_produtos WHERE id=702")" ""

echo "  a TROCA em si falha (degrau 1) -> nada é gravado, nem estrutura nem balanço"
rm -f "$W/bling/patch-estrutura-703.json" "$W/bling/post-estoques.json"; : > "$W/bling/log.txt"
R="$(post '{"action":"estoque","sku":"CAM-ESTAMPA-TROCA-FALHA","balanco":4,"motivo":"vai falhar antes","csrf":"csrf296"}')"
check 'troca de estrutura recusada -> 502' "$R" 502
check 'mensagem diz que NADA foi gravado' "$(jv "$J" "'Nada foi gravado' in d['erro']")" True
check 'NENHUM PATCH de estrutura gravou (a recusa não escreve arquivo)' "$([ -f "$W/bling/patch-estrutura-703.json" ] && echo sim || echo nao)" nao
check 'o balanço NUNCA foi tentado (a troca falhou primeiro)' "$(grep -cF 'POST /estoques' "$W/bling/log.txt")" 0

echo "  conserto do Planejador (1): GET sem componentes -> RECUSA, nunca manda {componentes:[]} pro Bling"
rm -f "$W/bling/patch-estrutura-704.json" "$W/bling/post-estoques.json"; : > "$W/bling/log.txt"
R="$(post '{"action":"estoque","sku":"CAM-ESTAMPA-SEM-COMPONENTES","balanco":6,"motivo":"vai recusar","csrf":"csrf296"}')"
check 'sem componentes -> 502' "$R" 502
check 'mensagem diz que não deu pra ler a composição, nada gravado' "$(jv "$J" "'não consegui ler a composição' in d['erro'].lower() and 'nada foi gravado' in d['erro'].lower()")" True
check 'NENHUM PATCH de estrutura foi tentado (a guarda barra ANTES da escrita)' "$([ -f "$W/bling/patch-estrutura-704.json" ] && echo sim || echo nao)" nao
check 'o balanço também NUNCA foi tentado' "$(grep -cF 'POST /estoques' "$W/bling/log.txt")" 0
check 'dry_run também recusa (preview nunca mentiroso)' "$(post '{"action":"estoque","sku":"CAM-ESTAMPA-SEM-COMPONENTES","balanco":6,"motivo":"x","csrf":"csrf296","dry_run":true}')" 502

echo "  conserto do Planejador (2): tipoEstoque compartilha o cache do componente — 2a leitura não bate no Bling; depois da troca, a leitura já diz F"
: > "$W/bling/log.txt"
O1="$(curl -s -b PAINELSID=admin "http://127.0.0.1:$PORT/api/produto_estoque_origem.php?codigos=CAM-ESTAMPA-CACHE")"; echo "$O1" > "$J"
check '1a leitura: tipo_estoque = V' "$(jv "$J" "d['origem']['CAM-ESTAMPA-CACHE']['tipo_estoque']")" V
check '1a leitura: 1 GET no Bling' "$(grep -cF 'GET /produtos/705' "$W/bling/log.txt")" 1
O2="$(curl -s -b PAINELSID=admin "http://127.0.0.1:$PORT/api/produto_estoque_origem.php?codigos=CAM-ESTAMPA-CACHE")"; echo "$O2" > "$J"
check '2a leitura: MESMO resultado' "$(jv "$J" "d['origem']['CAM-ESTAMPA-CACHE']['tipo_estoque']")" V
check '2a leitura: NENHUM GET novo no Bling (veio do cache)' "$(grep -cF 'GET /produtos/705' "$W/bling/log.txt")" 1
post '{"action":"estoque","sku":"CAM-ESTAMPA-CACHE","balanco":11,"motivo":"editando","csrf":"csrf296"}' > /dev/null
O3="$(curl -s -b PAINELSID=admin "http://127.0.0.1:$PORT/api/produto_estoque_origem.php?codigos=CAM-ESTAMPA-CACHE")"; echo "$O3" > "$J"
check 'depois da troca: a leitura já diz F (o cache foi invalidado na hora, não ficou preso por 1h)' "$(jv "$J" "d['origem']['CAM-ESTAMPA-CACHE']['tipo_estoque']")" F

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

echo "-- Mutação real (Plano 298): mandar só {preco} pra um produto COMPOSIÇÃO ('E') — o Bling real rejeita"
# Pedido explícito do Planejador: "mandar só preço em 'E' → cai". Copia a ÁRVORE
# inteira, tira o ramo formato==='E' de produto_bling_preco_base_corpo() (volta a
# mandar sempre só {preco}, o formato que causou o incidente/erro real de validação
# em produção) e roda o MESMO fluxo HTTP contra a MESMA Bling falsa já no ar — que
# agora EXIGE a estrutura pra formato 'E' (id 506). Prova que, sem o ramo, o PATCH de
# um produto com composição volta a ser rejeitado pelo Bling de verdade.
WM="$(mktemp -d)"; cp -R "$WEB" "$WM/web"
cat > "$WM/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = <<<'PHP'
function produto_bling_preco_base_corpo(array $atual, float $preco): array {
  $body = ['preco' => $preco];
  if (($atual['formato'] ?? null) === 'E' && isset($atual['estrutura'])) {
    $body['estrutura'] = $atual['estrutura'];
  }
  return $body;
}
PHP;
$mutado = <<<'PHP'
function produto_bling_preco_base_corpo(array $atual, float $preco): array {
  /* MUTAÇÃO — ramo da composição removido: sempre só {preco}, igual ao erro real. */
  return ['preco' => $preco];
}
PHP;
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação: não achei produto_bling_preco_base_corpo() pra tirar (o código mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM/mutar.php" "$WM/web/inc/produto_acoes.php"
PORT_MUT="${PROD_ACOES_PORT_MUT:-8395}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT") 2>/dev/null; then echo "porta $PORT_MUT ocupada — use PROD_ACOES_PORT_MUT"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT" -t "$WM/web" >>"$W/srv.log" 2>&1 & SRV_MUT_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT) 2>/dev/null; then break; fi; sleep .1; done
  BASE_MUT="http://127.0.0.1:$PORT_MUT/api/produto_acoes.php"
  rm -f "$W/bling/patch-base-506.json"
  R_MUT="$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -H 'Content-Type: application/json' \
    --data-binary '{"action":"preco","produto_id":506,"sku":"CAM-COMPOSTO","cheio":160.00,"csrf":"csrf296"}' "$BASE_MUT")"
  check 'MUTAÇÃO CONFIRMADA: sem a estrutura, o Bling (composição) recusa -> 502' "$R_MUT" 502
  check 'MUTAÇÃO CONFIRMADA: nada gravou (a recusa é no degrau 1, tudo-ou-nada)' "$([ -f "$W/bling/patch-base-506.json" ] && echo sim || echo nao)" nao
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

echo "-- Mutação real 1 (Plano 303): tirar o DESFAZER deixa a estampa presa em 'F' com balanço que nunca gravou"
WM3="$(mktemp -d)"; cp -R "$WEB" "$WM3/web"
cat > "$WM3/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = <<<'PHP'
  // Trocamos pra 'F' AGORA e o balanço falhou — tudo-ou-nada: desfaz de volta pra 'V'.
  $desfeito = bling_request('PATCH', "produtos/$idBling", produto_estampa_estrutura_corpo($componentes, 'V'));
  $desfezOk = $desfeito['erro'] === null;
PHP;
$mutado = <<<'PHP'
  /* MUTAÇÃO — sem o desfazer: nunca tenta voltar pra 'V' */
  $desfezOk = false;
PHP;
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação 1: não achei o desfazer pra tirar (o código mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM3/mutar.php" "$WM3/web/inc/produto_acoes.php"
PORT_MUT3="${PROD_ACOES_PORT_MUT3:-8397}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT3") 2>/dev/null; then echo "porta $PORT_MUT3 ocupada — use PROD_ACOES_PORT_MUT3"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT3" -t "$WM3/web" >>"$W/srv.log" 2>&1 & SRV_MUT3_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT3) 2>/dev/null; then break; fi; sleep .1; done
  BASE_MUT3="http://127.0.0.1:$PORT_MUT3/api/produto_acoes.php"
  rm -f "$W/bling/patch-estrutura-702.json"
  R_MUT3="$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -H 'Content-Type: application/json' \
    --data-binary '{"action":"estoque","sku":"CAM-ESTAMPA-BALANCO-FALHA","balanco":3,"motivo":"mutacao","csrf":"csrf296"}' "$BASE_MUT3")"
  check 'mutante: ainda 502 (o balanço continua falhando)' "$R_MUT3" 502
  check 'MUTAÇÃO CONFIRMADA: sem o desfazer, a estampa FICA em F (nunca volta pra V)' "$(jv "$W/bling/patch-estrutura-702.json" "d['estrutura']['tipoEstoque']")" F
  kill "$SRV_MUT3_PID" 2>/dev/null || true
fi
rm -rf "$WM3"

echo "-- Mutação real 2 (Plano 303): balanço ANTES da troca manda o número pra estampa ainda 'V' (puxando da lisa)"
WM3B="$(mktemp -d)"; cp -R "$WEB" "$WM3B/web"
cat > "$WM3B/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = <<<'PHP'
  if ($precisaTrocar) {
    $troca = bling_request('PATCH', "produtos/$idBling", produto_estampa_estrutura_corpo($componentes, 'F'));
    if ($troca['erro'] !== null) {
      return ['status' => 502, 'ok' => false,
        'erro' => "Não consegui passar a estampa pra estoque próprio: {$troca['erro']}. Nada foi gravado."];
    }
    produto_bling_estrutura_cache_invalidar($idBling);
    $componente = produto_bling_componente_info($pdo, $idBling);
    audit('estampa_estoque_proprio', $email, "sku=$sku (era componente " . ($componente['nome'] ?? 'desconhecida') . ')');
  }

  $balancoR = produto_estoque_numero_unico_gravar($pdo, $idBling, $balanco, $motivo, $email);
PHP;
$mutado = <<<'PHP'
  /* MUTAÇÃO — balanço ANTES da troca de estrutura */
  $balancoR = produto_estoque_numero_unico_gravar($pdo, $idBling, $balanco, $motivo, $email);
  if ($precisaTrocar) {
    $troca = bling_request('PATCH', "produtos/$idBling", produto_estampa_estrutura_corpo($componentes, 'F'));
    if ($troca['erro'] !== null) {
      return ['status' => 502, 'ok' => false,
        'erro' => "Não consegui passar a estampa pra estoque próprio: {$troca['erro']}. Nada foi gravado."];
    }
    produto_bling_estrutura_cache_invalidar($idBling);
    $componente = produto_bling_componente_info($pdo, $idBling);
    audit('estampa_estoque_proprio', $email, "sku=$sku (era componente " . ($componente['nome'] ?? 'desconhecida') . ')');
  }
PHP;
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação 2: não achei o trecho pra reordenar (o código mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM3B/mutar.php" "$WM3B/web/inc/produto_acoes.php"
PORT_MUT3B="${PROD_ACOES_PORT_MUT3B:-8395}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT3B") 2>/dev/null; then echo "porta $PORT_MUT3B ocupada — use PROD_ACOES_PORT_MUT3B"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT3B" -t "$WM3B/web" >>"$W/srv.log" 2>&1 & SRV_MUT3B_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT3B) 2>/dev/null; then break; fi; sleep .1; done
  BASE_MUT3B="http://127.0.0.1:$PORT_MUT3B/api/produto_acoes.php"
  rm -f "$W/bling/patch-estrutura-700.json" "$W/bling/post-estoques.json"; : > "$W/bling/log.txt"
  R_MUT3B="$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -H 'Content-Type: application/json' \
    --data-binary '{"action":"estoque","sku":"CAM-ESTAMPA-V","balanco":8,"motivo":"mutacao","csrf":"csrf296"}' "$BASE_MUT3B")"
  check 'mutante: a escrita ainda "funciona" (200) — o defeito é a ORDEM, não uma recusa' "$R_MUT3B" 200
  ORDEM="$(grep -n 'PATCH /produtos/700\|POST /estoques' "$W/bling/log.txt" | head -2)"
  check 'MUTAÇÃO CONFIRMADA: o POST /estoques saiu ANTES do PATCH de estrutura (a estampa ainda "V", número foi pra lisa)' \
    "$(echo "$ORDEM" | head -1 | grep -c 'POST /estoques')" 1
  kill "$SRV_MUT3B_PID" 2>/dev/null || true
fi
rm -rf "$WM3B"

echo "-- Mutação real 3 (conserto do Planejador): tirar a guarda de componentes deixa mandar {componentes:[]} pro Bling"
WM3C="$(mktemp -d)"; cp -R "$WEB" "$WM3C/web"
cat > "$WM3C/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = <<<'PHP'
  if ($precisaTrocar && ($tipoAtual !== 'V' || !$componentes)) {
    return ['status' => 502, 'ok' => false,
      'erro' => 'Não consegui ler a composição desta estampa no Bling; nada foi gravado.'];
  }
PHP;
$mutado = '  /* MUTAÇÃO — sem a guarda de componentes/tipoEstoque */';
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação 3: não achei a guarda pra tirar (o código mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM3C/mutar.php" "$WM3C/web/inc/produto_acoes.php"
PORT_MUT3C="${PROD_ACOES_PORT_MUT3C:-8394}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT3C") 2>/dev/null; then echo "porta $PORT_MUT3C ocupada — use PROD_ACOES_PORT_MUT3C"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT3C" -t "$WM3C/web" >>"$W/srv.log" 2>&1 & SRV_MUT3C_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT3C) 2>/dev/null; then break; fi; sleep .1; done
  BASE_MUT3C="http://127.0.0.1:$PORT_MUT3C/api/produto_acoes.php"
  rm -f "$W/bling/patch-estrutura-704.json"
  R_MUT3C="$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -H 'Content-Type: application/json' \
    --data-binary '{"action":"estoque","sku":"CAM-ESTAMPA-SEM-COMPONENTES","balanco":6,"motivo":"mutacao","csrf":"csrf296"}' "$BASE_MUT3C")"
  check 'MUTAÇÃO CONFIRMADA: sem a guarda, o PATCH sai mesmo assim (o Bling FALSO aceita — o real apagaria a composição)' \
    "$([ -f "$W/bling/patch-estrutura-704.json" ] && echo sim || echo nao)" sim
  check 'o body do PATCH tem componentes VAZIO (o defeito que a guarda evita)' "$(jv "$W/bling/patch-estrutura-704.json" "d['estrutura']['componentes']")" "[]"
  kill "$SRV_MUT3C_PID" 2>/dev/null || true
fi
rm -rf "$WM3C"

echo "-- Mutação real 4 (conserto do Planejador): tirar o cache COMPARTILHADO do tipoEstoque volta a pagar 1 GET por leitura"
WM3D="$(mktemp -d)"; cp -R "$WEB" "$WM3D/web"
cat > "$WM3D/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = <<<'PHP'
function produto_bling_tipo_estoque_cache(PDO $pdo, int $idBling): ?string {
  $cache = _produto_bling_estrutura_cache($pdo, $idBling);
  return !empty($cache['tipo_estoque']) ? $cache['tipo_estoque'] : null;
}
PHP;
$mutado = <<<'PHP'
function produto_bling_tipo_estoque_cache(PDO $pdo, int $idBling): ?string {
  /* MUTAÇÃO — GET ao vivo, sem cache nenhum (o defeito que tomou 429 na bancada) */
  $variacao = produto_bling_variacao_ler($idBling);
  $t = $variacao['estrutura']['tipoEstoque'] ?? null;
  return ($t !== null && $t !== '') ? (string) $t : null;
}
PHP;
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação 4: não achei produto_bling_tipo_estoque_cache() pra tirar o cache (o código mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM3D/mutar.php" "$WM3D/web/inc/produto_acoes.php"
PORT_MUT3D="${PROD_ACOES_PORT_MUT3D:-8393}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT3D") 2>/dev/null; then echo "porta $PORT_MUT3D ocupada — use PROD_ACOES_PORT_MUT3D"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT3D" -t "$WM3D/web" >>"$W/srv.log" 2>&1 & SRV_MUT3D_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT3D) 2>/dev/null; then break; fi; sleep .1; done
  : > "$W/bling/log.txt"
  curl -s -b PAINELSID=admin "http://127.0.0.1:$PORT_MUT3D/api/produto_estoque_origem.php?codigos=CAM-ESTAMPA-CACHE-MUT" > /dev/null
  curl -s -b PAINELSID=admin "http://127.0.0.1:$PORT_MUT3D/api/produto_estoque_origem.php?codigos=CAM-ESTAMPA-CACHE-MUT" > /dev/null
  check 'MUTAÇÃO CONFIRMADA: sem o cache compartilhado, a 2ª leitura bate no Bling de novo (3 GETs no total, não 1 — componente ainda cacheia, tipoEstoque não)' \
    "$(grep -cF 'GET /produtos/706' "$W/bling/log.txt")" 3
  kill "$SRV_MUT3D_PID" 2>/dev/null || true
fi
rm -rf "$WM3D"

echo "-- Mutação real (Plano 300): tirar produto_precos_mirror_atualizar() deixa o ESPELHO velho depois de editar o preço"
WM4="$(mktemp -d)"; cp -R "$WEB" "$WM4/web"
cat > "$WM4/mutar.php" <<'PHPMUT'
<?php
$caminho = $argv[1];
$src = file_get_contents($caminho);
$alvo = 'function produto_precos_mirror_atualizar(int $idBling, ?float $balcaoAtual, ?int $liId, ?array $siteValores): void {';
$mutado = 'function produto_precos_mirror_atualizar(int $idBling, ?float $balcaoAtual, ?int $liId, ?array $siteValores): void {
  return;   /* MUTAÇÃO — nunca atualiza o espelho, mesmo com escrita real bem-sucedida */';
if (substr_count($src, $alvo) !== 1) { fwrite(STDERR, "mutação: não achei produto_precos_mirror_atualizar() pra tirar (o código mudou de forma?)\n"); exit(1); }
file_put_contents($caminho, str_replace($alvo, $mutado, $src));
PHPMUT
php "$WM4/mutar.php" "$WM4/web/inc/produto_acoes.php"
PORT_MUT4="${PROD_ACOES_PORT_MUT4:-8398}"
if (echo >/dev/tcp/127.0.0.1/"$PORT_MUT4") 2>/dev/null; then echo "porta $PORT_MUT4 ocupada — use PROD_ACOES_PORT_MUT4"; falhas=$((falhas+1)); else
  PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT_MUT4" -t "$WM4/web" >>"$W/srv.log" 2>&1 & SRV_MUT4_PID=$!
  for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$PORT_MUT4) 2>/dev/null; then break; fi; sleep .1; done
  BASE_MUT4="http://127.0.0.1:$PORT_MUT4/api/produto_acoes.php"
  # Fixture PRÓPRIA (id 990), nunca tocada por nenhum teste/mutação anterior — o id 501
  # já foi editado várias vezes neste arquivo (inclusive pela mutação 2, que também
  # mexe no balcão dele via rollback) e reaproveitá-lo aqui contaminaria o "antes".
  sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(990,'CAM-MUTACAO-ESPELHO','Camiseta mutação espelho','camiseta mutacao espelho',70.0,'A','V')"
  PAINEL_CONFIG="$W/painel-config.php" php -r '
    require $argv[1] . "/inc/bootstrap.php";
    require $argv[1] . "/inc/clientes_db.php";
    clientes_db_upsert_webhook_produto(clientes_db(), [["id" => 990, "pai" => null,
      "nome" => "Camiseta mutação espelho", "sku" => "CAM-MUTACAO-ESPELHO", "ativo" => true,
      "removido" => false, "preco_cheio" => 70.0, "data_modificacao" => "2026-01-01T00:00:00.000Z"]]);
  ' "$WEB"
  # Edita pra 120.00 contra o servidor MUTANTE — se a mutação funcionar, os dois espelhos
  # TÊM de ficar presos em 70.0, mesmo a escrita real (fakes) tendo aceitado 120.00.
  R_MUT4="$(curl -s -o "$J" -w '%{http_code}' -b PAINELSID=admin -H 'Content-Type: application/json' \
    --data-binary '{"action":"preco","produto_id":990,"sku":"CAM-MUTACAO-ESPELHO","cheio":120.00,"csrf":"csrf296"}' "$BASE_MUT4")"
  check 'mutante: a escrita real ainda funciona (200) — só o espelho é que para de acompanhar' "$R_MUT4" 200
  check 'MUTAÇÃO CONFIRMADA: o espelho do Bling FICOU no valor velho (70.0), não seguiu a escrita real (120.0)' \
    "$(sqlite3 "$W/app.sqlite" "SELECT preco FROM bling_produtos WHERE id=990")" 70.0
  check 'MUTAÇÃO CONFIRMADA: o espelho do site TAMBÉM ficou no valor velho (70.0)' \
    "$(sqlite3 "$W/clientes.sqlite" "SELECT preco_cheio FROM produtos WHERE id=990")" 70.0
  kill "$SRV_MUT4_PID" 2>/dev/null || true
fi
rm -rf "$WM4"

echo "$falhas FALHA(S)"
[ "$falhas" -eq 0 ] && echo "test-produto-acoes: TODOS OS CHECKS PASSARAM"
exit $([ "$falhas" -eq 0 ] && echo 0 || echo 1)
