<?php
/* api/clientes.php — clientes/pedidos do banco local (Plano 060/061), filtrado/
   ordenado/paginado no SERVIDOR (nunca manda o banco inteiro pro navegador).
   GET ?recorte=lista|top|top20&publico=todos|varejo|atacado&inativo=1&busca=
       &de=YYYY-MM-DD&ate=YYYY-MM-DD&sort=nome|total_gasto|total_pedidos|ultima_compra|dias_sem_comprar
       &dir=asc|desc&per=25&page=1
   `inativo=1` e `publico` são filtros INDEPENDENTES de `recorte` — compõem (AND)
   com qualquer forma de listagem, não são valores de `recorte` (Plano 185).
   Papel: gestao (mesma regra de api/loja_proxy.php — leitura). Somente leitura. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'gestao')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
if (!gestao_sub_can($u['role'], 'clientes')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$pdo = clientes_db();
if (!$pdo) { echo json_encode(['ok' => false, 'status' => 'awaiting', 'error' => 'banco de clientes ainda não publicado']); exit; }

// Modo drilldown (Plano 062, reunião 2026-07-08): pedidos+itens de UM cliente,
// mais recente primeiro. Mutuamente exclusivo com o modo lista/recorte abaixo.
$pedidosDe = (int) ($_GET['pedidos_de'] ?? 0);
if ($pedidosDe > 0) {
  $st = $pdo->prepare("
    SELECT numero, data_criacao, situacao, cancelado, forma_pagamento, forma_envio,
           valor_total, cidade, estado, cupom, utm_campaign, rastreamento
    FROM pedidos WHERE cliente_id = :cid ORDER BY data_criacao DESC
  ");
  $st->bindValue(':cid', $pedidosDe, PDO::PARAM_INT);
  $st->execute();
  $pedidos = $st->fetchAll();

  $itSt = $pdo->prepare("SELECT sku, nome_produto, quantidade FROM pedido_itens WHERE pedido_numero = :num");
  foreach ($pedidos as &$p) {
    $itSt->execute([':num' => $p['numero']]);
    $p['itens'] = $itSt->fetchAll();
    $p['cancelado'] = (bool) $p['cancelado'];
  }
  unset($p);

  json_out(['ok' => true, 'pedidos' => $pedidos]);
  exit;
}

$SORT_COLS = [
  'nome' => 'c.nome', 'total_gasto' => 'total_gasto', 'total_pedidos' => 'total_pedidos',
  'ultima_compra' => 'ultima_compra', 'dias_sem_comprar' => 'dias_sem_comprar',
];
$sort = $SORT_COLS[$_GET['sort'] ?? ''] ?? 'ultima_compra';
$dir  = (strtolower((string)($_GET['dir'] ?? 'desc')) === 'asc') ? 'ASC' : 'DESC';
$per  = max(1, min(200, (int)($_GET['per'] ?? 25)));
$page = max(1, (int)($_GET['page'] ?? 1));
$offset = ($page - 1) * $per;

$de  = trim((string)($_GET['de']  ?? '')); $de  = preg_match('/^\d{4}-\d{2}-\d{2}$/', $de)  ? $de  : null;
$ate = trim((string)($_GET['ate'] ?? '')); $ate = preg_match('/^\d{4}-\d{2}-\d{2}$/', $ate) ? $ate : null;
$busca   = trim((string)($_GET['busca'] ?? ''));
$recorte = (string)($_GET['recorte'] ?? 'lista');   // lista | top | top20 | atacado
$inativoOnly = !empty($_GET['inativo']);            // filtro INDEPENDENTE — compõe (AND) com qualquer recorte
// Top N (Plano 066; reusado pelo 069): recorte=top&n=10|15|20; `top20` é alias fixo de n=20.
$isTop = ($recorte === 'top' || $recorte === 'top20');
$n = ($recorte === 'top20') ? 20
   : (in_array((int)($_GET['n'] ?? 20), [10, 15, 20], true) ? (int)$_GET['n'] : 20);

/* Plano 185 — PÚBLICO é dimensão separada de RECORTE.
   `recorte` diz a FORMA da listagem (lista paginada ou Top N); `publico` diz QUEM
   entra (todos, varejo, atacado). Estavam misturados: o valor `atacado` de `recorte`
   ocupava o mesmo campo que `recorte=top`, e por isso "Top 20 de varejo" — que o operador
   pediu na reunião de 2026-08-06 — era impossível de expressar.
   Mesmo idioma do `inativo` logo acima: compõe (AND) com qualquer recorte. */
$PUBLICOS = ['todos', 'varejo', 'atacado'];
$publico = in_array($_GET['publico'] ?? '', $PUBLICOS, true) ? $_GET['publico'] : 'todos';

$params = [':de' => $de, ':ate' => $ate];

/* Constante -> variável porque o SQL abaixo mora em strings com aspas duplas, e o PHP
   interpola VARIÁVEL mas não CONSTANTE. Com `$minPecas` o predicado sai legível em
   `{$minPecas}`; com a constante seria preciso fechar e reabrir a string em cada uso,
   que é onde se erra uma aspa e o arquivo para de compilar. É `int` vindo do código,
   nunca de request — interpolar é seguro (mesmo idioma do `LIMIT $n` na linha 204). */
$minPecas = ATACADO_MIN_PECAS_PEDIDO;

// CTEs reaproveitados em 2 statements INDEPENDENTES (ver nota 3 acima — nunca
// aninhar WITH dentro de FROM subquery).
//
// ⚠️ DIVERGÊNCIA CONSCIENTE, NÃO CONSERTAR SEM O OPERADOR: aqui o corte é só
// `cancelado = 0`, enquanto metas.php/cupons.php/loja_vendas.php usam o PEDIDO_PAGO_SQL
// (inc/clientes_db.php), que também exclui "aguardando pagamento"/"pagamento devolvido".
// Ou seja: o "total gasto" desta aba conta pedido pendente, e a receita das outras não.
// Trocar por PEDIDO_PAGO_SQL faria o gasto de cliente CAIR na tela — é mudança de número
// que o operador tem que aprovar, não faxina de código. Deixado como estava de propósito.
$cte = "
WITH agg AS (
  SELECT p.cliente_id AS cid, COUNT(*) AS total_pedidos, SUM(p.valor_total) AS total_gasto,
         MAX(p.data_criacao) AS ultima_compra
  FROM pedidos p
  WHERE p.cancelado = 0
    AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
    AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
  GROUP BY p.cliente_id
),
/* Plano 184 — o maior PEDIDO de cada cliente, em peças.
   Dois níveis de propósito: o SUM interno junta as linhas de item DE UM pedido
   (um pedido com 3 SKUs são 3 linhas), e o MAX externo devolve o maior pedido do
   cliente. Somar direto por cliente, como era antes, transformava 6 compras de 1
   peça em 'atacado' — foi exatamente o defeito que o operador viu na tela. */
pecas AS (
  SELECT por_pedido.cliente_id AS cid, MAX(por_pedido.pecas_no_pedido) AS max_pecas_pedido
  FROM (
    SELECT p.cliente_id, p.numero, SUM(i.quantidade) AS pecas_no_pedido
    FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
    WHERE p.cancelado = 0
      AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
      AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
    GROUP BY p.numero
  ) AS por_pedido
  GROUP BY por_pedido.cliente_id
),
/* Plano 160 — receita pelo critério ESTRITO (PEDIDO_PAGO_SQL), SÓ para o
   comparativo da faixa de totais. As LINHAS da tabela continuam saindo de `agg`,
   com `cancelado = 0` — a divergência consciente acima não foi tocada.
   O predicado vem da constante com o alias trocado por str_replace, e não
   reescrito à mão: reescrever foi como as duas cópias divergiram da primeira vez
   (ver inc/clientes_db.php:22-25). */
pagos AS (
  SELECT p.cliente_id AS cid, SUM(p.valor_total) AS receita_paga
  FROM pedidos p
  WHERE " . str_replace(['cancelado', 'situacao'], ['p.cancelado', 'p.situacao'], PEDIDO_PAGO_SQL) . "
    AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
    AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
  GROUP BY p.cliente_id
)
";

$whereExtra = " WHERE 1=1 ";
if ($busca !== '') {
  if (ctype_digit($busca)) {
    // reunião 2026-07-08: busca única casa nome/email OU número de pedido exato
    $whereExtra .= " AND (c.nome LIKE :busca OR c.email LIKE :busca
                          OR EXISTS (SELECT 1 FROM pedidos pb WHERE pb.cliente_id = c.id AND pb.numero = :buscaNum)) ";
    $params[':buscaNum'] = (int) $busca;
  } else {
    $whereExtra .= " AND (c.nome LIKE :busca OR c.email LIKE :busca) ";
  }
  $params[':busca'] = '%' . $busca . '%';
}
/* O público entra como AND, então compõe com Top N e com "sem comprar há tempo".
   `varejo` é a negação exata de `atacado` — o COALESCE cobre cliente sem nenhum
   pedido (max_pecas_pedido NULL), que é varejo por definição, não "indefinido". */
if ($publico === 'atacado') {
  $whereExtra .= " AND (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecas}) ";
} elseif ($publico === 'varejo') {
  $whereExtra .= " AND (COALESCE(pecas.max_pecas_pedido, 0) <  {$minPecas}) ";
}
if ($inativoOnly) {
  // AND independente do recorte — dá pra ver, ex., "Top 20 que ficaram inativos".
  $whereExtra .= " AND (agg.ultima_compra IS NULL
                        OR CAST(julianday('now') - julianday(agg.ultima_compra) AS INTEGER) >= 60) ";
}

/* Plano 160 — DECISÃO DO OPERADOR (2026-08-03): o período passa a filtrar a LISTA.
 *
 * Até aqui `de`/`ate` entravam só nos CTEs `agg`/`pecas`, e a lista saía de
 * `FROM clientes c LEFT JOIN agg` — ou seja, recortavam os NÚMEROS de cada cliente
 * e não quem aparecia. Escolher "30 dias" mantinha as 49.287 linhas da base, das
 * quais 235 tinham compra na janela. Um filtro que não filtra.
 *
 * As DUAS exceções abaixo não são detalhe; sem elas trocaríamos um defeito por outro:
 *
 *  - BUSCA: procurar por nome tem de achar qualquer pessoa, sempre. Com o período
 *    restringindo, buscar alguém que não comprou naquela janela devolveria vazio —
 *    e a tela é usada justamente para achar cliente pelo nome/e-mail/nº de pedido.
 *
 *  - SÓ INATIVOS: "inativo" É a ausência de compra. Cruzar com "quem comprou no
 *    período" é contradição por construção — e note que `agg.ultima_compra` já é
 *    period-filtered, então a combinação sempre foi incoerente, não é regressão. */
$filtraLista = ($de !== null || $ate !== null) && $busca === '' && !$inativoOnly;
if ($filtraLista) $whereExtra .= " AND agg.cid IS NOT NULL ";

$joinTail = " FROM clientes c LEFT JOIN agg ON agg.cid = c.id LEFT JOIN pecas ON pecas.cid = c.id LEFT JOIN pagos ON pagos.cid = c.id " . $whereExtra;

// total (sem paginação) — statement independente
$countSt = $pdo->prepare($cte . "SELECT COUNT(*) " . $joinTail);
foreach ($params as $k => $v) {
  $countSt->bindValue($k, $v, is_null($v) ? PDO::PARAM_NULL : PDO::PARAM_STR);
}
$countSt->execute();
$total = (int) $countSt->fetchColumn();

/* Totais do recorte (plano 160). A aba se chama "Clientes & Vendas" e até aqui só
   mostrava a CONTAGEM de clientes — nenhum número de venda.

   Duas receitas de propósito:
     receita      -> mesmo critério das linhas da tabela (cancelado = 0), para bater
                     com a soma das colunas que estão na tela;
     receita_paga -> PEDIDO_PAGO_SQL, o critério de metas.php/cupons.php.
   A diferença é real (0,88% no histórico, 5,8% nos últimos 90 dias) e a tela
   precisa MOSTRÁ-LA: quem compara as duas páginas hoje acha que uma está quebrada. */
$totSt = $pdo->prepare($cte . "SELECT
    COUNT(*)                                    AS clientes,
    COALESCE(SUM(agg.total_pedidos), 0)         AS pedidos,
    COALESCE(SUM(agg.total_gasto), 0.0)         AS receita,
    COALESCE(SUM(pagos.receita_paga), 0.0)      AS receita_paga " . $joinTail);
foreach ($params as $k => $v) {
  $totSt->bindValue($k, $v, is_null($v) ? PDO::PARAM_NULL : PDO::PARAM_STR);
}
$totSt->execute();
$t = $totSt->fetch() ?: ['clientes' => 0, 'pedidos' => 0, 'receita' => 0, 'receita_paga' => 0];
$totais = [
  'clientes'     => (int) $t['clientes'],
  'pedidos'      => (int) $t['pedidos'],
  'receita'      => (float) $t['receita'],
  'receita_paga' => (float) $t['receita_paga'],
  'ticket'       => ((int) $t['pedidos']) > 0 ? round(((float) $t['receita']) / ((int) $t['pedidos']), 2) : 0.0,
  'lista_filtrada_por_periodo' => $filtraLista,
  'publico'      => $publico,
];

// página — statement independente (mesmo $cte, mesmo $whereExtra)
$selectCols = "
  c.id AS cliente_id, c.nome, c.email, c.tipo, c.cidade, c.estado,
  (c.tipo = 'PJ') AS pessoa_juridica,
  (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecas}) AS atacado,
  COALESCE(pecas.max_pecas_pedido, 0) AS max_pecas_pedido,
  COALESCE(agg.total_pedidos, 0) AS total_pedidos,
  COALESCE(agg.total_gasto, 0.0) AS total_gasto,
  agg.ultima_compra,
  CASE WHEN agg.ultima_compra IS NULL THEN NULL
       ELSE CAST(julianday('now') - julianday(agg.ultima_compra) AS INTEGER) END AS dias_sem_comprar
";
$rowsSql = $cte . "SELECT " . $selectCols . $joinTail . " ORDER BY $sort $dir ";
if ($isTop) {
  $rowsSql .= " LIMIT $n ";   // $n é inteiro validado do whitelist [10,15,20] — seguro interpolar
} else {
  $rowsSql .= " LIMIT :per OFFSET :offset ";
  $params[':per'] = $per;
  $params[':offset'] = $offset;
}
$rowsSt = $pdo->prepare($rowsSql);
foreach ($params as $k => $v) {
  $type = is_null($v) ? PDO::PARAM_NULL : (is_int($v) ? PDO::PARAM_INT : PDO::PARAM_STR);
  $rowsSt->bindValue($k, $v, $type);
}
$rowsSt->execute();
$rows = $rowsSt->fetchAll();

$range = $pdo->query("SELECT MIN(substr(data_criacao,1,10)) AS mn, MAX(substr(data_criacao,1,10)) AS mx FROM pedidos WHERE cancelado = 0")->fetch();

$wh = $pdo->query("SELECT MAX(updated_at) AS ult, COUNT(*) AS n FROM pedidos WHERE origem = 'webhook'")->fetch();

json_out(['ok' => true, 'total' => $total, 'rows' => $rows, 'page' => $page, 'per' => $per,
          'totais' => $totais,
          'range' => ['min' => $range['mn'] ?? null, 'max' => $range['mx'] ?? null, 'de' => $de, 'ate' => $ate],
          'webhook' => ['ultimo' => $wh['ult'] ?? null, 'total' => (int)($wh['n'] ?? 0)]]);
