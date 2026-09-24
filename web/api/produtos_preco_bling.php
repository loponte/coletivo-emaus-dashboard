<?php
/* api/produtos_preco_bling.php — Plano 300: preço do SITE (LI) + de BALCÃO (Bling), por
   SKU de variação, pra coluna PREÇO da tabela expandida da ficha de produto. SOMENTE
   LEITURA. Irmã de api/produtos_estoque_bling.php (mesmo formato de chamada, mesmo
   portão) — ver o comentário de produtos_preco_resolver() em inc/bling_client.php pro
   porquê de não pagar 1 chamada por item.

   GET ?codigos=SKU1,SKU2,... -> {ok:true, precos:{"SKU1":{site_cheio,site_promocional,
     balcao,diverge}, ...}} — até 100 códigos por chamada (protege a query IN() e o
   lote do Bling). `site_cheio`/`site_promocional`/`balcao` null = não encontrado
   naquela fonte (nunca falta a CHAVE — todo código pedido aparece no mapa).

   Papel: `loja` — mesma regra de api/produtos_estoque_bling.php/api/produtos.php. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/bling_client.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$codigos = array_values(array_unique(array_filter(array_map('trim', explode(',', (string) ($_GET['codigos'] ?? ''))))));
if (!$codigos) { http_response_code(400); exit('{"ok":false,"error":"informe ao menos um codigo"}'); }
if (count($codigos) > 100) { http_response_code(400); exit('{"ok":false,"error":"no maximo 100 codigos por chamada"}'); }

session_write_close();   // Plano 206 — nada mais escreve na sessão daqui em diante

echo json_encode(produtos_preco_resolver(db(), clientes_db(), $codigos), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
