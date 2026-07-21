<?php
/* api/op.php — confirmação PÚBLICA de etapa da OP via QR (Plano 105).
   SEM login/CSRF: a autorização é o token HMAC do QR (segredo do Plano 104).
   GET  ?action=info&id=&t=                                   → dados mínimos (read-only)
   POST {action:'confirmar', id, t, etapa, encarregado, obs?} → marca a etapa
   NUNCA gate por current_user()/role_can()/csrf_check aqui (público por design). */
require_once __DIR__ . '/../inc/bootstrap.php';

// Etapas + encarregados. ESPELHO de FICHA_ETAPAS (api/ficha.php) e ETAPAS
// (app-ficha.js). Mudou etapa lá, muda aqui. (Plano 103 removeu 'entrega'.)
const OP_ETAPAS = ['corte', 'estamparia', 'costura', 'arremate', 'estoque'];
const OP_ENCARREGADOS = [
  'corte'      => 'Marcílio',
  'estamparia' => 'Kelvin',
  'costura'    => 'Edileuza',
  'arremate'   => 'Alessandra',
  'estoque'    => 'Milena',
];

// Plano 108: a grade da ficha tem 7 colunas (app-ficha.js: GRID.cols=7).
const OP_GRID_COLS = 7;
// Teto de sanidade por tamanho num único apontamento — pega dedo escorregado
// no teclado do celular (ex.: 5000 em vez de 50).
const OP_QTD_MAX = 2000;
// Decisão do operador (2026-07-21): ao escanear o QR NÃO há separação por tamanho —
// o encarregado marca só o TOTAL (a ficha impressa continua sendo a fonte do mix).
// A coluna `tamanho` é NOT NULL, então o lançamento "total" usa este sentinela.
// Histórico gravado por tamanho (0..6) continua somando junto: tudo é SUM(qtd).
const OP_TAM_TOTAL = -1;
// teto de UM lançamento total. O OP_QTD_MAX era POR TAMANHO (7×2000 = 14000 efetivo);
// aplicá-lo ao total barraria lote grande legítimo.
const OP_TOTAL_MAX = 20000;
// Plano 108: ESPELHO de SIZE_SETS (app-ficha.js:53). Mudou lá, muda aqui.
const OP_SIZE_SETS = [
  'adulto'   => ['PP','P','M','G','GG','XG','XG2'],
  'infantil' => ['2','4','6','8','10','12','14'],
];

function op_token_ok(string $id, string $t): bool {
  $secret = (string)($GLOBALS['CFG']['OP_TOKEN_SECRET'] ?? '');
  if ($secret === '' || $id === '' || $t === '') return false;
  $expected = substr(hash_hmac('sha256', $id, $secret), 0, 20);
  return hash_equals($expected, $t);
}

/** Plano 108: soma dos apontamentos de uma ficha, agrupada por etapa/linha/tamanho.
    Retorna ['corte' => [linha => [tamanho => qtd]], ...] só com o que tem lançamento. */
function op_produzido(string $id): array {
  $st = db()->prepare('SELECT etapa, linha, tamanho, SUM(qtd) AS q
                       FROM producao_apontamentos WHERE ficha_id=?
                       GROUP BY etapa, linha, tamanho');
  $st->execute([$id]);
  $out = [];
  foreach ($st->fetchAll() as $r) {
    $out[$r['etapa']][(int)$r['linha']][(int)$r['tamanho']] = (int)$r['q'];
  }
  return $out;
}

/** Plano 108: total por etapa (soma de todos os tamanhos e linhas). */
function op_totais(array $produzido): array {
  $t = [];
  foreach ($produzido as $etapa => $linhas) {
    $s = 0;
    foreach ($linhas as $tams) $s += array_sum($tams);
    $t[$etapa] = $s;
  }
  return $t;
}

/** Plano 108: meta por linha/tamanho de uma ficha.
    Devolve ['origem' => 'ficha'|'corte', 'grade' => [linha => [tamanho => qtd]]].
    - 'ficha': a grade digitada na ficha (pedido de cliente/walk).
    - 'corte': ficha Emaús sem grade — o que o Corte apontou VIRA a meta dos
      setores seguintes (o Marcílio define o lote na hora que corta). */
function op_meta(string $id, array $produzido): array {
  $st = db()->prepare('SELECT payload FROM fichas WHERE id=?');
  $st->execute([$id]);
  $payload = json_decode((string)$st->fetchColumn() ?: '{}', true) ?: [];
  $grade = $payload['grade'] ?? [];

  $daFicha = []; $temFicha = false;
  for ($r = 0; $r < 2; $r++) {
    for ($c = 0; $c < OP_GRID_COLS; $c++) {
      $v = $grade[$r][$c] ?? null;
      if ($v === null || $v === '') continue;
      $n = (int)$v;
      if ($n <= 0) continue;
      $daFicha[$r][$c] = $n; $temFicha = true;
    }
  }
  if ($temFicha) return ['origem' => 'ficha', 'grade' => $daFicha, 'total' => op_soma_grade($daFicha)];

  // sem grade → produto Emaús: o Corte define a meta
  $doCorte = $produzido['corte'] ?? [];
  return ['origem' => 'corte', 'grade' => $doCorte, 'total' => op_soma_grade($doCorte)];
}

/** soma todos os valores de uma grade [linha][tamanho] => qtd. */
function op_soma_grade(array $g): int {
  $s = 0;
  foreach ($g as $tams) $s += array_sum($tams);
  return $s;
}

/** Plano 108: excedente de corte — quanto o Corte passou da meta da ficha.
    Só faz sentido quando a meta veio da ficha; quando a meta É o corte, é 0.
    Compara TOTAIS (o QR não separa mais por tamanho). Devolve ['total' => int]. */
function op_excedente(array $meta, array $produzido): array {
  if (($meta['origem'] ?? '') !== 'ficha') return ['total' => 0];
  // Compara TOTAIS (o QR não separa mais por tamanho). Comparar por tamanho aqui
  // faria todo lançamento "total" (tamanho = -1) parecer excedente, porque o alvo
  // daquele índice é sempre 0 → aviso falso em toda ficha.
  $corteTotal = op_soma_grade($produzido['corte'] ?? []);
  $dif = $corteTotal - (int)($meta['total'] ?? 0);
  return ['total' => $dif > 0 ? $dif : 0];
}

$method = $_SERVER['REQUEST_METHOD'];

// ---- GET info: o mínimo p/ a página desenhar (read-only) ----
if ($method === 'GET' && ($_GET['action'] ?? '') === 'info') {
  $id = (string)($_GET['id'] ?? '');
  $t  = (string)($_GET['t'] ?? '');
  if (!op_token_ok($id, $t)) json_out(['ok' => false, 'message' => 'Link inválido.'], 403);
  $st = db()->prepare('SELECT id, cliente, nome, ref, processo, status, payload FROM fichas WHERE id=?');
  $st->execute([$id]); $f = $st->fetch();
  if (!$f) json_out(['ok' => false, 'message' => 'OP não encontrada.'], 404);
  $proc = json_decode($f['processo'] ?: '{}', true) ?: [];
  $etapas = [];
  foreach (OP_ETAPAS as $e) {
    $etapas[$e] = ['done' => !empty($proc[$e]['done']), 'por' => $proc[$e]['por'] ?? null, 'ts' => $proc[$e]['ts'] ?? null];
  }
  // Plano 108: a página do QR precisa da meta e do já-produzido para
  // mostrar quanto falta em cada tamanho.
  $payload   = json_decode($f['payload'] ?: '{}', true) ?: [];
  $modelo    = ($payload['modelo'] ?? 'adulto') === 'infantil' ? 'infantil' : 'adulto';
  $produzido = op_produzido($id);
  $meta      = op_meta($id, $produzido);

  json_out(['ok' => true, 'op' => [
    'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
    'status' => $f['status'], 'etapas' => $etapas, 'encarregados' => OP_ENCARREGADOS,
    'modelo'    => $modelo,
    'tamanhos'  => OP_SIZE_SETS[$modelo],
    'meta'      => $meta,
    'produzido' => $produzido,
    'totais'    => op_totais($produzido),
    'excedente' => op_excedente($meta, $produzido),
  ]]);
}

// ---- POST confirmar: marca a etapa ----
if ($method === 'POST') {
  $b = body_json();
  $action = (string)($b['action'] ?? '');
  if (!in_array($action, ['confirmar', 'apontar'], true)) json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);

  // ---- Plano 108: apontar QUANTIDADE produzida (append-only) ----
  // Body: {action:'apontar', id, t, etapa, encarregado, linha, qtds:[7 inteiros], obs?}
  // qtds[c] = peças produzidas AGORA no tamanho da coluna c. Zeros são ignorados.
  if ($action === 'apontar') {
    $id    = (string)($b['id'] ?? '');
    $t     = (string)($b['t'] ?? '');
    $etapa = (string)($b['etapa'] ?? '');
    $enc   = trim((string)($b['encarregado'] ?? ''));
    $obs   = trim((string)($b['obs'] ?? ''));
    $linha = (int)($b['linha'] ?? 0);
    $qtds  = $b['qtds'] ?? null;
    $qtdT  = $b['qtd']  ?? null;   // forma NOVA: um TOTAL só, sem separação por tamanho

    if (!op_token_ok($id, $t))                      json_out(['ok' => false, 'message' => 'Link inválido.'], 403);
    if (!in_array($etapa, OP_ETAPAS, true))         json_out(['ok' => false, 'message' => 'Setor inválido.'], 422);
    if ($enc !== (OP_ENCARREGADOS[$etapa] ?? null)) json_out(['ok' => false, 'message' => 'Encarregado não confere com o setor.'], 422);
    if ($linha !== 0 && $linha !== 1)               json_out(['ok' => false, 'message' => 'Linha da grade inválida.'], 422);
    if (mb_strlen($obs) > 500)                      json_out(['ok' => false, 'message' => 'Observação muito longa (máx. 500).'], 422);

    $st = db()->prepare('SELECT 1 FROM fichas WHERE id=?'); $st->execute([$id]);
    if (!$st->fetch()) json_out(['ok' => false, 'message' => 'OP não encontrada.'], 404);

    $ts  = gmdate('c');
    $dia = date('Y-m-d');   // America/Sao_Paulo (bootstrap.php:9) — o dia do chão de fábrica
    $ip  = client_ip();
    $ins = db()->prepare('INSERT INTO producao_apontamentos (ficha_id, etapa, linha, tamanho, qtd, por, ts, dia, ip, obs) VALUES (?,?,?,?,?,?,?,?,?,?)');

    // ---- forma NOVA (2026-07-21): {qtd:N} → 1 linha com tamanho = OP_TAM_TOTAL ----
    if ($qtdT !== null) {
      if (!is_numeric($qtdT))     json_out(['ok' => false, 'message' => 'Quantidade não numérica.'], 422);
      $n = (int)$qtdT;
      if ($n === 0)               json_out(['ok' => false, 'message' => 'Informe a quantidade.'], 422);
      if (abs($n) > OP_TOTAL_MAX) json_out(['ok' => false, 'message' => 'Quantidade fora do limite (máx. ' . OP_TOTAL_MAX . ').'], 422);

      // PISO 0 NO SERVIDOR: tirar não pode deixar o total do setor negativo.
      // Antes o único freio era o atributo `max` do input — um POST forjado furava.
      $q = db()->prepare('SELECT COALESCE(SUM(qtd),0) FROM producao_apontamentos WHERE ficha_id=? AND etapa=?');
      $q->execute([$id, $etapa]);
      $atual = (int)$q->fetchColumn();
      if ($n < 0 && $atual + $n < 0) $n = -$atual;   // no máximo zera

      $gravados = 0;
      if ($n !== 0) {
        $ins->execute([$id, $etapa, 0, OP_TAM_TOTAL, $n, $enc, $ts, $dia, $ip, $obs !== '' ? $obs : null]);
        $gravados = 1;
        audit('op_apontar', $enc, "$id $etapa total=$n");
      }
      $produzido = op_produzido($id);
      json_out(['ok' => true, 'etapa' => $etapa, 'encarregado' => $enc,
                'lancamentos' => $gravados, 'total' => $n,
                'produzido' => $produzido, 'totais' => op_totais($produzido)]);
    }

    // ---- forma LEGADA: qtds:[7] por tamanho. A página do QR é PÚBLICA e sem
    //      versionamento de asset — um celular com a versão antiga em cache continua
    //      mandando este formato. Mantida para não dar 422 no chão de fábrica.
    if (!is_array($qtds) || count($qtds) !== OP_GRID_COLS) json_out(['ok' => false, 'message' => 'Quantidades inválidas.'], 422);

    // valida ANTES de gravar qualquer coisa (nada de gravação parcial)
    $limpo = [];
    foreach ($qtds as $c => $v) {
      if ($v === '' || $v === null) { $limpo[$c] = 0; continue; }
      if (!is_numeric($v))                    json_out(['ok' => false, 'message' => 'Quantidade não numérica.'], 422);
      $n = (int)$v;
      if (abs($n) > OP_QTD_MAX)               json_out(['ok' => false, 'message' => 'Quantidade fora do limite (máx. ' . OP_QTD_MAX . ' por tamanho).'], 422);
      $limpo[$c] = $n;
    }
    if (array_sum(array_map('abs', $limpo)) === 0) json_out(['ok' => false, 'message' => 'Informe ao menos uma quantidade.'], 422);

    $gravados = 0;
    foreach ($limpo as $c => $n) {
      if ($n === 0) continue;
      $ins->execute([$id, $etapa, $linha, (int)$c, $n, $enc, $ts, $dia, $ip, $obs !== '' ? $obs : null]);
      $gravados++;
    }

    audit('op_apontar', $enc, "$id $etapa linha=$linha total=" . array_sum($limpo));
    json_out(['ok' => true, 'etapa' => $etapa, 'encarregado' => $enc,
              'lancamentos' => $gravados, 'total' => array_sum($limpo),
              'produzido' => op_produzido($id)]);
  }

  $id    = (string)($b['id'] ?? '');
  $t     = (string)($b['t'] ?? '');
  $etapa = (string)($b['etapa'] ?? '');
  $enc   = trim((string)($b['encarregado'] ?? ''));
  $obs   = trim((string)($b['obs'] ?? ''));

  if (!op_token_ok($id, $t))                       json_out(['ok' => false, 'message' => 'Link inválido.'], 403);
  if (!in_array($etapa, OP_ETAPAS, true))          json_out(['ok' => false, 'message' => 'Setor inválido.'], 422);
  if ($enc !== (OP_ENCARREGADOS[$etapa] ?? null))  json_out(['ok' => false, 'message' => 'Encarregado não confere com o setor.'], 422);
  if (mb_strlen($obs) > 500)                       json_out(['ok' => false, 'message' => 'Observação muito longa (máx. 500).'], 422);

  $st = db()->prepare('SELECT processo FROM fichas WHERE id=?'); $st->execute([$id]); $row = $st->fetch();
  if (!$row) json_out(['ok' => false, 'message' => 'OP não encontrada.'], 404);

  $p = json_decode($row['processo'] ?: '{}', true) ?: [];
  $entry = ['done' => true, 'ts' => gmdate('c'), 'por' => $enc];
  if ($obs !== '')                       $entry['obs'] = $obs;
  elseif (!empty($p[$etapa]['obs']))     $entry['obs'] = $p[$etapa]['obs'];  // preserva obs anterior
  $p[$etapa] = $entry;

  // Decisão do operador (2026-07-21): CHEGOU NO ESTOQUE = concluída. Antes exigia as 5
  // etapas marcadas — e a coluna Estoque do kanban vivia vazia, porque a ficha virava
  // concluída e sumia do mapa no mesmo instante. Reversível: desmarcar o estoque reabre.
  // ⚠️ REGRA TRIPLICADA: este mesmo cálculo existe em api/ficha.php (ações 'processo' e
  // 'etapa_meta') e em api/op.php. Mudar um sem os outros quebra em SILÊNCIO.
  $status = !empty($p['estoque']['done']) ? 'concluida' : 'aberta';

  db()->prepare("UPDATE fichas SET processo=?, status=?, updated_at=datetime('now') WHERE id=?")
      ->execute([json_encode($p, JSON_UNESCAPED_UNICODE), $status, $id]);
  audit('op_confirmar', $enc, "$id $etapa" . ($status === 'concluida' ? ' (concluida)' : ''));
  json_out(['ok' => true, 'etapa' => $etapa, 'encarregado' => $enc, 'status' => $status]);
}

json_out(['ok' => false, 'message' => 'Requisição inválida.'], 400);
