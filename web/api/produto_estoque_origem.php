<?php
/* api/produto_estoque_origem.php — Plano 298 (item d): formato Bling + componente
   (a camiseta LISA) por SKU, pra travar o campo de estoque na ficha de edição quando
   a variação é COMPOSIÇÃO (formato 'E' — 1.043 das 1.722, inclusive a FREEDOM do
   incidente de 24/09): o estoque virtual dela É o do componente, editar aqui seria
   mentira. SOMENTE LEITURA — nenhuma escrita no Bling. Mesmo portão da edição de
   produto (não o papel genérico 'loja'): esta informação só importa pra quem vê o
   modal "Editar produto".

   GET ?codigos=SKU1,SKU2,... -> {ok:true, origem:{"SKU1":{formato,componente:{id,
   codigo,nome}}|null, ...}} — null = formato SIMPLES ('S') ou SKU não encontrado
   (produto_estoque_bloqueado_por_composicao() trata os dois como "pode editar", o
   404 de sempre fica por conta da ação de estoque). Até 100 códigos por chamada. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/produto_acoes.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!edicao_produto_liberada((string) $u['role'])) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$codigos = array_values(array_unique(array_filter(array_map('trim', explode(',', (string) ($_GET['codigos'] ?? ''))))));
if (!$codigos) { http_response_code(400); exit('{"ok":false,"error":"informe ao menos um codigo"}'); }
if (count($codigos) > 100) { http_response_code(400); exit('{"ok":false,"error":"no maximo 100 codigos por chamada"}'); }

session_write_close();

echo json_encode(['ok' => true, 'origem' => produto_estoque_origem_resolver(db(), $codigos)], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
