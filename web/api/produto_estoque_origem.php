<?php
/* api/produto_estoque_origem.php — Plano 298 (item d) + Plano 303: formato Bling,
   componente (a camiseta LISA) e tipoEstoque por SKU. Até o Plano 298 esta informação
   travava o campo de estoque de uma variação COMPOSIÇÃO (formato 'E'); o Plano 303
   (decisão do Loponte, 25/09) removeu o bloqueio — a estampa edita normal e ganha
   estoque PRÓPRIO na 1ª troca (produto_estampa_estoque_proprio(), inc/produto_acoes.php).
   O `tipo_estoque` ('V' puxa da lisa, 'F' já é próprio) é o que o FRONT usa pra saber
   se é a 1ª vez — só nesse caso mostra a confirmação "passa a ter estoque próprio".
   SOMENTE LEITURA — nenhuma escrita no Bling. Mesmo portão da edição de produto (não
   o papel genérico 'loja'): esta informação só importa pra quem vê o modal "Editar
   produto".

   GET ?codigos=SKU1,SKU2,... -> {ok:true, origem:{"SKU1":{formato,componente:{id,
   codigo,nome},tipo_estoque:'V'|'F'|null}|null, ...}} — null = formato SIMPLES ('S')
   ou SKU não encontrado. Até 100 códigos por chamada. */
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
