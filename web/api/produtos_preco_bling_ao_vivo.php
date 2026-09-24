<?php
/* api/produtos_preco_bling_ao_vivo.php — Plano 300 (correção do Planejador): BALCÃO ao
   vivo direto do Bling, SEM passar pelo espelho (que fica até 1 dia velho entre syncs
   e mostraria o preço ANTIGO logo depois de uma edição). Usado só com a FICHA ABERTA
   (poucas variações por vez) — pra listas grandes, ver api/produtos_preco_bling.php
   (espelho local, sem alerta de divergência).

   GET ?codigos=SKU1,SKU2,... -> {ok:true, precos:{"SKU1":preco|null, ...}} — até 100
   códigos por chamada (mesmo teto do Bling que os endpoints irmãos usam).

   Papel: `loja` — mesma regra de api/produtos_preco_bling.php/api/produtos_estoque_bling.php. */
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

session_write_close();   // Plano 206/242 — nada mais escreve na sessão antes da ida à rede

echo json_encode(produtos_preco_balcao_ao_vivo($codigos), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
