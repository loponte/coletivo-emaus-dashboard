<?php
/* api/produtos_estoque_bling.php — Plano 295 (T1): estoque FÍSICO e VIRTUAL do Bling, por
   SKU de variação. SOMENTE LEITURA — nenhuma escrita no Bling.

   GET ?codigos=SKU1,SKU2,... -> {ok:true, estoques:{"SKU1":{fisico,virtual}|null, ...}}
   `null` = SKU não encontrado no Bling (nem no espelho, nem por GET direto). Até 100
   códigos por chamada (protege a query IN() e o lote do Bling).

   A lógica mora em produtos_estoque_bling_resolver() (inc/bling_client.php) — função pura
   (recebe o PDO) que o teste chama sem precisar de servidor HTTP nem passar por este
   arquivo (que faria auth/exit antes de qualquer coisa se fosse `require`'d direto).

   Papel: `loja` — mesma regra de api/loja_proxy.php e api/produtos.php (não inventa
   sub-recurso novo; ACCESS['loja'] === ACCESS['produtos'] por definição, roles.php). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/bling_client.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$codigos = array_values(array_unique(array_filter(array_map('trim', explode(',', (string) ($_GET['codigos'] ?? ''))))));
if (!$codigos) { http_response_code(400); exit('{"ok":false,"error":"informe ao menos um codigo"}'); }
if (count($codigos) > 100) { http_response_code(400); exit('{"ok":false,"error":"no maximo 100 codigos por chamada"}'); }

session_write_close();   // Plano 206 — nada mais escreve na sessão daqui em diante

echo json_encode(produtos_estoque_bling_resolver(db(), $codigos), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
