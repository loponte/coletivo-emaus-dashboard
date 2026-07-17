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

function op_token_ok(string $id, string $t): bool {
  $secret = (string)($GLOBALS['CFG']['OP_TOKEN_SECRET'] ?? '');
  if ($secret === '' || $id === '' || $t === '') return false;
  $expected = substr(hash_hmac('sha256', $id, $secret), 0, 20);
  return hash_equals($expected, $t);
}

$method = $_SERVER['REQUEST_METHOD'];

// ---- GET info: o mínimo p/ a página desenhar (read-only) ----
if ($method === 'GET' && ($_GET['action'] ?? '') === 'info') {
  $id = (string)($_GET['id'] ?? '');
  $t  = (string)($_GET['t'] ?? '');
  if (!op_token_ok($id, $t)) json_out(['ok' => false, 'message' => 'Link inválido.'], 403);
  $st = db()->prepare('SELECT id, cliente, nome, ref, processo, status FROM fichas WHERE id=?');
  $st->execute([$id]); $f = $st->fetch();
  if (!$f) json_out(['ok' => false, 'message' => 'OP não encontrada.'], 404);
  $proc = json_decode($f['processo'] ?: '{}', true) ?: [];
  $etapas = [];
  foreach (OP_ETAPAS as $e) {
    $etapas[$e] = ['done' => !empty($proc[$e]['done']), 'por' => $proc[$e]['por'] ?? null, 'ts' => $proc[$e]['ts'] ?? null];
  }
  json_out(['ok' => true, 'op' => [
    'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
    'status' => $f['status'], 'etapas' => $etapas, 'encarregados' => OP_ENCARREGADOS,
  ]]);
}

// ---- POST confirmar: marca a etapa ----
if ($method === 'POST') {
  $b = body_json();
  if (($b['action'] ?? '') !== 'confirmar') json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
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

  $doneCount = 0;
  foreach (OP_ETAPAS as $e) if (!empty($p[$e]['done'])) $doneCount++;
  $status = ($doneCount === count(OP_ETAPAS)) ? 'concluida' : 'aberta';

  db()->prepare("UPDATE fichas SET processo=?, status=?, updated_at=datetime('now') WHERE id=?")
      ->execute([json_encode($p, JSON_UNESCAPED_UNICODE), $status, $id]);
  audit('op_confirmar', $enc, "$id $etapa" . ($status === 'concluida' ? ' (concluida)' : ''));
  json_out(['ok' => true, 'etapa' => $etapa, 'encarregado' => $enc, 'status' => $status]);
}

json_out(['ok' => false, 'message' => 'Requisição inválida.'], 400);
