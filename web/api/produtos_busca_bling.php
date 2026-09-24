<?php
/* api/produtos_busca_bling.php — Plano 295 (T3): busca de produto pelo ESPELHO do Bling
   (bling_produtos), agrupando variações pelo pai. SOMENTE LEITURA.

   GET ?q=<termo>       -> {ok:true, produtos:[{id,sku,nome,preco,imagem,
                            estoque_virtual_total,variacoes}], sync:{...}}
                            (bling_produtos_estado — frescor do espelho). q com menos de
                            2 caracteres devolve produtos:[] sem consultar o banco.
   GET ?pai=<id raiz>   -> {ok:true, variacoes:[{id,sku,nome,estoque}]} — as variações
                            (ou o próprio produto, se simples) de UMA raiz; usado quando
                            "abrir um resultado" não acha par na Loja Integrada
                            (app-gestao.js, toggleProdutoBling).

   Papel: `loja` — mesma regra de api/loja_proxy.php e api/produtos.php. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/bling_produtos_sync.php';
require_once __DIR__ . '/../inc/bling_client.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

session_write_close();
$pdo = db();

if (isset($_GET['pai'])) {
  $raizId = (int) $_GET['pai'];
  if ($raizId <= 0) { http_response_code(400); exit('{"ok":false,"error":"pai invalido"}'); }
  // Plano 299 (item d) — produto só no Bling (sem par na LI, é exatamente o caso que
  // este ramo cobre): busca o link FRESCO sob demanda, cache <= 25 min.
  echo json_encode(['ok' => true, 'imagem' => bling_produto_imagem_fresca($raizId),
    'variacoes' => bling_produtos_variacoes($pdo, $raizId)], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

$q = trim((string) ($_GET['q'] ?? ''));
$produtos = mb_strlen($q) < 2 ? [] : bling_produtos_buscar_agrupado($pdo, $q, 40, clientes_db());
echo json_encode(['ok' => true, 'produtos' => $produtos, 'sync' => bling_produtos_estado($pdo)], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
