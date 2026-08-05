<?php
/* api/loja_proxy.php — leitura AO VIVO da Loja Integrada (whitelist). Papel: loja. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/loja_client.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

/* whitelist de recursos legíveis (prefixo do path).

   `pedido` SAIU (plano 174): este proxy devolve o JSON CRU da Loja Integrada, sem
   recorte de campo, e o único portão é ACCESS['loja'] — que inclui `social` e
   `vendedor`, exatamente os papéis que GESTAO_SUB['clientes'] barra da aba
   Clientes & Vendas. Ou seja: a tela dizia "você não vê cliente" e o proxy
   entregava nome, e-mail e endereço de entrega. Pedido no painel vem de
   api/clientes.php e api/loja_vendas.php, que leem o sqlite local com recorte de
   campo e com o gate certo. Se algum dia precisar de pedido AO VIVO, o caminho é
   um endpoint próprio que escolhe os campos — não abrir o proxy cru. */
$ALLOW = ['produto', 'produto_estoque', 'produto_preco', 'marca', 'categoria'];
$path = ltrim((string) ($_GET['path'] ?? ''), '/');
if (strpos($path, '..') !== false) { http_response_code(400); exit('{"ok":false,"error":"path inválido"}'); }
$res  = strtok($path, '/');
if (!in_array($res, $ALLOW, true)) { http_response_code(400); exit('{"ok":false,"error":"recurso não permitido"}'); }

// repassa só querystrings simples (sem o 'path')
$qs = $_GET; unset($qs['path']);
$full = $path . ($qs ? ('?' . http_build_query($qs)) : '');
[$st, $j] = loja_get($full);
http_response_code($st === 200 ? 200 : 502);
echo json_encode(['ok' => $st === 200, 'status' => $st, 'data' => $j], JSON_UNESCAPED_UNICODE);
