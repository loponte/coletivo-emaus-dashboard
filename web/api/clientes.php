<?php
/* api/clientes.php — clientes/pedidos do banco local (Plano 060/061), filtrado/
   ordenado/paginado no SERVIDOR (nunca manda o banco inteiro pro navegador).
   GET ?recorte=lista|top20|atacado&inativo=1&busca=&de=YYYY-MM-DD&ate=YYYY-MM-DD
       &sort=nome|total_gasto|total_pedidos|ultima_compra|dias_sem_comprar
       &dir=asc|desc&per=25&page=1
   `inativo=1` é um filtro INDEPENDENTE de `recorte` — compõe (AND) com qualquer
   aba, não é um 4º valor de recorte.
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

$params = [':de' => $de, ':ate' => $ate];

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
pecas AS (
  SELECT p.cliente_id AS cid, SUM(i.quantidade) AS total_pecas
  FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
  WHERE p.cancelado = 0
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
if ($recorte === 'atacado') {
  $whereExtra .= " AND ((c.tipo = 'PJ') OR (COALESCE(pecas.total_pecas, 0) >= 6)) ";
}
if ($inativoOnly) {
  // AND independente do recorte — dá pra ver, ex., "Top 20 que ficaram inativos".
  $whereExtra .= " AND (agg.ultima_compra IS NULL
                        OR CAST(julianday('now') - julianday(agg.ultima_compra) AS INTEGER) >= 60) ";
}

$joinTail = " FROM clientes c LEFT JOIN agg ON agg.cid = c.id LEFT JOIN pecas ON pecas.cid = c.id " . $whereExtra;

// total (sem paginação) — statement independente
$countSt = $pdo->prepare($cte . "SELECT COUNT(*) " . $joinTail);
foreach ($params as $k => $v) {
  $countSt->bindValue($k, $v, is_null($v) ? PDO::PARAM_NULL : PDO::PARAM_STR);
}
$countSt->execute();
$total = (int) $countSt->fetchColumn();

// página — statement independente (mesmo $cte, mesmo $whereExtra)
$selectCols = "
  c.id AS cliente_id, c.nome, c.email, c.tipo, c.cidade, c.estado,
  (c.tipo = 'PJ') AS atacado_pj,
  (COALESCE(pecas.total_pecas, 0) >= 6) AS atacado_volume,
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
          'range' => ['min' => $range['mn'] ?? null, 'max' => $range['mx'] ?? null, 'de' => $de, 'ate' => $ate],
          'webhook' => ['ultimo' => $wh['ult'] ?? null, 'total' => (int)($wh['n'] ?? 0)]]);
