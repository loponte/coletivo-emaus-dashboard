<?php
/* api/producao.php — Plano 111: relatórios de produção a partir dos
   apontamentos do QR (tabela producao_apontamentos, Plano 108).
   GET ?de=YYYY-MM-DD&ate=YYYY-MM-DD  → agregados do período
   Somente leitura. Sem CSRF (não muta nada). */
require_once __DIR__ . '/../inc/bootstrap.php';

const PROD_ETAPAS = ['corte', 'estamparia', 'costura', 'arremate', 'estoque'];
const PROD_SIZE_SETS = [
  'adulto'   => ['PP','P','M','G','GG','XG','XG2'],
  'infantil' => ['2','4','6','8','10','12','14'],
];

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'gestao'))            { http_response_code(403); exit('{"ok":false,"error":"role"}'); }
if (!gestao_sub_can($u['role'], 'processos'))   { http_response_code(403); exit('{"ok":false,"error":"sub"}'); }

/** valida YYYY-MM-DD; devolve null se inválida */
function prod_dia(?string $s): ?string {
  $s = trim((string)$s);
  if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $s, $m)) return null;
  if (!checkdate((int)$m[2], (int)$m[3], (int)$m[1])) return null;
  return $s;
}

// Período. Default: últimos 30 dias, em America/Sao_Paulo (bootstrap.php:9).
$ate = prod_dia($_GET['ate'] ?? null) ?? date('Y-m-d');
$de  = prod_dia($_GET['de']  ?? null) ?? date('Y-m-d', strtotime('-29 days'));
if ($de > $ate) { $tmp = $de; $de = $ate; $ate = $tmp; }

// ---- 1. total por setor no período ----
$st = db()->prepare('SELECT etapa, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY etapa');
$st->execute([$de, $ate]);
$porSetor = array_fill_keys(PROD_ETAPAS, 0);
foreach ($st->fetchAll() as $r) {
  if (isset($porSetor[$r['etapa']])) $porSetor[$r['etapa']] = (int)$r['q'];
}

// ---- 2. evolução diária (total geral por dia) ----
$st = db()->prepare('SELECT dia, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY dia ORDER BY dia');
$st->execute([$de, $ate]);
$serie = [];
foreach ($st->fetchAll() as $r) $serie[] = ['dia' => $r['dia'], 'qtd' => (int)$r['q']];

// ---- 3. produção por dia E por setor (para o gráfico empilhado) ----
$st = db()->prepare('SELECT dia, etapa, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY dia, etapa ORDER BY dia');
$st->execute([$de, $ate]);
$serieSetor = [];
foreach ($st->fetchAll() as $r) $serieSetor[$r['dia']][$r['etapa']] = (int)$r['q'];

// ---- 4. produção por TAMANHO e setor ----
$st = db()->prepare('SELECT a.etapa, a.tamanho, f.payload, SUM(a.qtd) q
                     FROM producao_apontamentos a
                     LEFT JOIN fichas f ON f.id = a.ficha_id
                     WHERE a.dia BETWEEN ? AND ?
                     GROUP BY a.etapa, a.tamanho, f.payload');
$st->execute([$de, $ate]);
$porTamanho = [];   // etapa => rótulo => qtd
foreach ($st->fetchAll() as $r) {
  $p = json_decode($r['payload'] ?: '{}', true) ?: [];
  $modelo = (($p['modelo'] ?? 'adulto') === 'infantil') ? 'infantil' : 'adulto';
  $rot = PROD_SIZE_SETS[$modelo][(int)$r['tamanho']] ?? ('#' . (int)$r['tamanho']);
  $porTamanho[$r['etapa']][$rot] = ($porTamanho[$r['etapa']][$rot] ?? 0) + (int)$r['q'];
}

// ---- 5. gargalos: tempo médio ENTRE etapas consecutivas ----
$rows = db()->query("SELECT processo FROM fichas WHERE processo IS NOT NULL AND processo <> '{}'")->fetchAll();
$acc = array_fill_keys(PROD_ETAPAS, ['soma' => 0, 'n' => 0]);
foreach ($rows as $row) {
  $p = json_decode($row['processo'] ?: '{}', true) ?: [];
  $anterior = null;
  foreach (PROD_ETAPAS as $e) {
    $ts = $p[$e]['ts'] ?? null;
    if (!$ts) { $anterior = null; continue; }   // etapa pulada quebra a cadeia
    $t = strtotime($ts);
    if ($t === false) { $anterior = null; continue; }
    if ($anterior !== null && $t >= $anterior) {
      $acc[$e]['soma'] += ($t - $anterior);
      $acc[$e]['n']++;
    }
    $anterior = $t;
  }
}
$gargalos = [];
foreach (PROD_ETAPAS as $e) {
  $gargalos[$e] = $acc[$e]['n'] > 0 ? (int)round($acc[$e]['soma'] / $acc[$e]['n']) : null;  // segundos
}

// ---- 6. lista de OPs com o produzido de cada uma ----
$st = db()->prepare('SELECT ficha_id, etapa, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY ficha_id, etapa');
$st->execute([$de, $ate]);
$porFicha = [];
foreach ($st->fetchAll() as $r) $porFicha[$r['ficha_id']][$r['etapa']] = (int)$r['q'];

$ops = [];
if ($porFicha) {
  $ids = array_keys($porFicha);
  $in  = implode(',', array_fill(0, count($ids), '?'));   // só placeholders — valores vão bindados
  $st  = db()->prepare("SELECT id, cliente, nome, ref, status, prioridade, processo, updated_at
                        FROM fichas WHERE id IN ($in)");
  $st->execute($ids);
  foreach ($st->fetchAll() as $f) {
    $p = json_decode($f['processo'] ?: '{}', true) ?: [];
    $etapaAtual = null;
    foreach (PROD_ETAPAS as $e) { if (!empty($p[$e]['done'])) $etapaAtual = $e; }
    $ops[] = [
      'id' => $f['id'], 'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
      'status' => $f['status'], 'prioridade' => (int)$f['prioridade'],
      'etapa_atual' => $etapaAtual, 'updated_at' => $f['updated_at'],
      'produzido' => $porFicha[$f['id']],
      'total' => array_sum($porFicha[$f['id']]),
    ];
  }
  usort($ops, fn($a, $b) => strcmp((string)$b['updated_at'], (string)$a['updated_at']));
}

json_out([
  'ok' => true, 'de' => $de, 'ate' => $ate,
  'etapas' => PROD_ETAPAS,
  'por_setor' => $porSetor,
  'serie' => $serie,
  'serie_setor' => $serieSetor,
  'por_tamanho' => $porTamanho,
  'gargalos' => $gargalos,
  'ops' => $ops,
  'total' => array_sum($porSetor),
]);
