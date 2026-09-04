<?php
/* inc/trafego.php — Tráfego × Vendas recalculado no host (Plano 269).
   As visitas vêm do snapshot GA4; vendas pagas e clientes vêm do SQLite vivo. */
require_once __DIR__ . '/clientes_db.php';

const TRAFEGO_PV_HI = 0.60;
const TRAFEGO_PV_LO = 0.40;
const TRAFEGO_PC_HI = 0.60;
const TRAFEGO_PC_LO = 0.40;
const TRAFEGO_MIN_SOLD = 2;
const TRAFEGO_TOP = 20;

/** Índice da primeira ocorrência >= $valor em array numérico ordenado. */
function trafego_bisect_left(array $ordenado, float $valor): int {
  $lo = 0; $hi = count($ordenado);
  while ($lo < $hi) {
    $mid = intdiv($lo + $hi, 2);
    if ((float)$ordenado[$mid] < $valor) $lo = $mid + 1; else $hi = $mid;
  }
  return $lo;
}

/** Agrega os sete baldes planos que continuam no contrato do ga4.json. */
function trafego_categorias_planas(array $rows): array {
  $out = [];
  foreach ($rows as $r) foreach (($r['cats'] ?? []) as $cat) {
    if (!isset($out[$cat])) $out[$cat] = ['categoria' => $cat, 'produtos' => 0,
      'views' => 0, 'sold' => 0, 'receita' => 0.0, 'estoque' => 0];
    $out[$cat]['produtos']++;
    $out[$cat]['views'] += (int)$r['visitas'];
    $out[$cat]['sold'] += (int)$r['sold'];
    $out[$cat]['receita'] += (float)$r['receita'];
    $out[$cat]['estoque'] += (int)$r['estoque'];
  }
  foreach ($out as &$a) {
    $a['conv_rate'] = $a['views'] ? round($a['sold'] / $a['views'] * 100, 2) : 0.0;
    $a['receita'] = round($a['receita'], 2);
  }
  unset($a);
  $out = array_values($out);
  usort($out, fn($a, $b) => $b['views'] <=> $a['views']);
  return $out;
}

/** Reagrega a árvore real usando visitas/sold recalculados (Plano 269). */
function trafego_arvore(array $rows, array $arvoreFonte): array {
  $meta = [];
  foreach ($arvoreFonte as $n) if (isset($n['id'])) $meta[(string)$n['id']] = [
    'nome' => $n['nome'] ?? (string)$n['id'],
    'pai' => isset($n['pai']) && $n['pai'] !== '' ? (string)$n['pai'] : null,
  ];
  $porNo = [];
  foreach ($rows as $r) foreach (($r['cat_ids'] ?? []) as $cidRaw) {
    $cid = (string)$cidRaw; $m = $meta[$cid] ?? ['nome' => $cid, 'pai' => null];
    if (!isset($porNo[$cid])) $porNo[$cid] = ['id' => $cid, 'nome' => $m['nome'],
      'pai' => $m['pai'], 'produtos' => 0, 'views' => 0, 'sold' => 0,
      'receita' => 0.0, 'estoque' => 0, 'direto' => 0, '_cands' => []];
    $porNo[$cid]['produtos']++;
    $porNo[$cid]['views'] += (int)$r['visitas'];
    $porNo[$cid]['sold'] += (int)$r['sold'];
    $porNo[$cid]['receita'] += (float)$r['receita'];
    $porNo[$cid]['estoque'] += (int)$r['estoque'];
    $porNo[$cid]['_cands'][] = $r;
  }
  $filhos = [];
  foreach ($porNo as $cid => $a) if ($a['pai']) $filhos[$a['pai']][$cid] = true;
  foreach ($porNo as $cid => &$a) {
    $kids = array_keys($filhos[$cid] ?? []);
    foreach ($a['_cands'] as $r) {
      if (!array_intersect($r['cat_ids'] ?? [], $kids)) $a['direto']++;
    }
    $a['conv_rate'] = $a['views'] ? round($a['sold'] / $a['views'] * 100, 2) : 0.0;
    $a['receita'] = round($a['receita'], 2);
    $elegiveis = array_values(array_filter($a['_cands'], fn($r) => (int)$r['sold'] >= TRAFEGO_MIN_SOLD));
    usort($elegiveis, fn($x, $y) => (($y['conv_rate'] <=> $x['conv_rate']) ?: ($y['sold'] <=> $x['sold'])));
    $top = $elegiveis[0] ?? null;
    $a['top_conversao'] = $top ? ['produto_id' => $top['produto_id'], 'nome' => $top['nome'],
      'page' => $top['page'], 'views' => $top['visitas'], 'sold' => $top['sold'],
      'conv_rate' => $top['conv_rate'], 'estoque' => $top['estoque']] : null;
    unset($a['_cands']);
  }
  unset($a);
  $out = array_values($porNo);
  usort($out, fn($a, $b) => $b['views'] <=> $a['views']);
  return $out;
}

/** Cruza a janela pré-computada do GA4 com pedidos pagos no intervalo inclusivo. */
function trafego_janela(array $ga4Win, string $de, string $ate): array {
  $pdo = clientes_db();
  if (!$pdo) return [];

  $cols = [];
  foreach ($pdo->query('PRAGMA table_info(pedido_itens)') as $c) $cols[$c['name']] = true;
  if (isset($cols['preco_subtotal'], $cols['preco_venda']))
    $receita = 'COALESCE(i.preco_subtotal, i.preco_venda*i.quantidade, 0)';
  elseif (isset($cols['preco_venda'])) $receita = 'COALESCE(i.preco_venda*i.quantidade, 0)';
  else $receita = '0';

  // A constante não traz alias; o Plano 269 escolheu qualificá-la numa única fonte.
  $pago = str_replace(['cancelado', 'situacao'], ['o.cancelado', 'o.situacao'], PEDIDO_PAGO_SQL);
  $naoInterno = pedido_nao_interno_sql('o');
  $where = "$pago AND $naoInterno AND substr(o.data_criacao,1,10) BETWEEN :de AND :ate";
  $sql = "SELECT UPPER(CASE WHEN instr(i.sku,'-')>0 THEN substr(i.sku,1,instr(i.sku,'-')-1) ELSE i.sku END) AS base,
      SUM(CASE WHEN o.origem<>'bling' THEN i.quantidade ELSE 0 END) AS site,
      SUM(CASE WHEN o.origem='bling' THEN i.quantidade ELSE 0 END) AS balcao,
      SUM($receita) AS receita, COUNT(DISTINCT o.cliente_id) AS clientes,
      COUNT(DISTINCT o.numero) AS pedidos
    FROM pedidos o JOIN pedido_itens i ON i.pedido_numero=o.numero
    WHERE $where AND i.sku IS NOT NULL AND i.sku<>'' GROUP BY base";
  $st = $pdo->prepare($sql); $st->execute([':de' => $de, ':ate' => $ate]);
  $vendas = [];
  foreach ($st->fetchAll() as $r) $vendas[(string)$r['base']] = [
    'site' => (int)round((float)$r['site']), 'balcao' => (int)round((float)$r['balcao']),
    'receita' => round((float)$r['receita'], 2), 'clientes' => (int)$r['clientes'],
    'pedidos' => (int)$r['pedidos']];

  $stCli = $pdo->prepare("SELECT COUNT(DISTINCT o.cliente_id) FROM pedidos o WHERE $where");
  $stCli->execute([':de' => $de, ':ate' => $ate]);
  $clientesTotal = (int)$stCli->fetchColumn();

  $rows = []; $basesCross = [];
  foreach (($ga4Win['cross'] ?? []) as $orig) {
    $base = strtoupper((string)($orig['sku'] ?? '')); $basesCross[$base] = true;
    $v = $vendas[$base] ?? ['site' => 0, 'balcao' => 0, 'receita' => 0.0, 'clientes' => 0, 'pedidos' => 0];
    $visitas = (int)($orig['sessoes'] ?? 0);
    if ($visitas <= 0) $visitas = (int)($orig['views'] ?? 0);
    $orig['sold'] = $v['site']; $orig['balcao'] = $v['balcao'];
    $orig['vendas'] = $v['site'] + $v['balcao']; $orig['clientes'] = $v['clientes'];
    $orig['pedidos'] = $v['pedidos']; $orig['receita'] = $v['receita'];
    $orig['visitas'] = $visitas;
    $orig['conv_rate'] = $visitas ? round($v['site'] / $visitas * 100, 2) : 0.0;
    $rows[] = $orig;
  }

  $n = count($rows);
  if ($n) {
    $sv = array_map(fn($r) => (float)$r['visitas'], $rows); sort($sv, SORT_NUMERIC);
    $sc = array_map(fn($r) => (float)$r['conv_rate'], $rows); sort($sc, SORT_NUMERIC);
    $denom = max($n - 1, 1);
    foreach ($rows as &$r) {
      $pv = trafego_bisect_left($sv, (float)$r['visitas']) / $denom;
      $pc = trafego_bisect_left($sc, (float)$r['conv_rate']) / $denom;
      $r['pv'] = round($pv, 3); $r['pc'] = round($pc, 3);
      $r['score_revisar'] = round($pv * (1 - $pc), 4);
      $r['score_impulsionar'] = round($pc * (1 - $pv), 4);
      if ($pv >= TRAFEGO_PV_HI && $pc <= TRAFEGO_PC_LO) $r['quadrante'] = 'muito_visto_pouco_vendido';
      elseif ($pc >= TRAFEGO_PC_HI && $pv <= TRAFEGO_PV_LO && $r['sold'] >= TRAFEGO_MIN_SOLD)
        $r['quadrante'] = 'boa_conversao_pouca_visibilidade';
      else $r['quadrante'] = null;
    }
    unset($r);
  }
  usort($rows, fn($a, $b) => $b['visitas'] <=> $a['visitas']);
  $mv = array_values(array_filter($rows, fn($r) => $r['quadrante'] === 'muito_visto_pouco_vendido'));
  $bc = array_values(array_filter($rows, fn($r) => $r['quadrante'] === 'boa_conversao_pouca_visibilidade'));
  usort($mv, fn($a, $b) => $b['score_revisar'] <=> $a['score_revisar']);
  usort($bc, fn($a, $b) => $b['score_impulsionar'] <=> $a['score_impulsionar']);
  $mv = array_slice($mv, 0, TRAFEGO_TOP); $bc = array_slice($bc, 0, TRAFEGO_TOP);

  $arvore = trafego_arvore($rows, $ga4Win['categorias_arvore'] ?? []);
  $casadas = count(array_intersect_key($vendas, $basesCross)); $itensBanco = count($vendas);
  return ['cross' => $rows, 'muito_visto_pouco_vendido' => $mv,
    'boa_conversao_pouca_visibilidade' => $bc,
    'categorias' => trafego_categorias_planas($rows), 'categorias_arvore' => $arvore,
    'soma_supera_total' => ['produtos_no_cross' => count($rows),
      'soma_produtos_nas_raizes' => array_sum(array_map(fn($a) => !$a['pai'] ? $a['produtos'] : 0, $arvore))],
    'match' => ['produtos_casados' => count($rows), 'vendas_itens_banco' => $itensBanco,
      'vendas_casadas' => $casadas,
      'vendas_casadas_pct' => $itensBanco ? round($casadas / $itensBanco * 100, 1) : null,
      'clientes_total' => $clientesTotal,
      'fonte' => ['visitas' => 'GA4 sessões (views quando não há)',
        'vendas' => 'pedidos pagos: site (Loja Integrada) + balcão/outros (Bling)',
        'clientes' => 'compradores únicos']],
    'channels' => $ga4Win['channels'] ?? []];
}
