<?php
/* api/ficha.php — fichas de produção salvas no servidor (papéis de produção).
   GET  ?action=list            → metadados de todas as fichas
   GET  ?action=get&id=...      → ficha completa (payload)
   POST {action:'save', csrf, id?, payload}
   POST {action:'delete', csrf, id} */
require_once __DIR__ . '/../inc/bootstrap.php';

$me = current_user();
if (!$me) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!role_can($me['role'], 'ficha')) json_out(['ok' => false, 'message' => 'Sem permissão.'], 403);

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET' && ($_GET['action'] ?? '') === 'list') {
  $rows = db()->query('SELECT id, cliente, nome, ref, created_by, updated_at FROM fichas ORDER BY updated_at DESC')->fetchAll();
  json_out(['ok' => true, 'fichas' => $rows]);
}

if ($method === 'GET' && ($_GET['action'] ?? '') === 'get') {
  $id = (string)($_GET['id'] ?? '');
  $st = db()->prepare('SELECT * FROM fichas WHERE id=?'); $st->execute([$id]); $f = $st->fetch();
  if (!$f) json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);
  $f['payload'] = json_decode($f['payload'], true);
  json_out(['ok' => true, 'ficha' => $f]);
}

if ($method !== 'POST') json_out(['ok' => false], 405);

$b = body_json();
if (!csrf_check($b['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);
$action = $b['action'] ?? '';

if ($action === 'save') {
  $payload = $b['payload'] ?? null;
  if (!is_array($payload)) json_out(['ok' => false, 'message' => 'Ficha vazia.'], 422);
  $id   = (string)($b['id'] ?? '') ?: ('f' . bin2hex(random_bytes(6)));
  $vals = $payload['vals'] ?? [];
  $json = json_encode($payload, JSON_UNESCAPED_UNICODE);
  if (strlen($json) > 8 * 1024 * 1024) json_out(['ok' => false, 'message' => 'Ficha grande demais (imagens muito pesadas).'], 413);

  $exists = db()->prepare('SELECT 1 FROM fichas WHERE id=?'); $exists->execute([$id]);
  if ($exists->fetch()) {
    db()->prepare("UPDATE fichas SET cliente=?, nome=?, ref=?, payload=?, updated_at=datetime('now') WHERE id=?")
        ->execute([$vals['cliente'] ?? '', $vals['nome'] ?? '', $vals['ref'] ?? '', $json, $id]);
  } else {
    db()->prepare('INSERT INTO fichas (id, cliente, nome, ref, payload, created_by) VALUES (?,?,?,?,?,?)')
        ->execute([$id, $vals['cliente'] ?? '', $vals['nome'] ?? '', $vals['ref'] ?? '', $json, $me['email']]);
  }
  audit('ficha_save', $me['email'], $id);
  json_out(['ok' => true, 'id' => $id]);
}

if ($action === 'delete') {
  $id = (string)($b['id'] ?? '');
  db()->prepare('DELETE FROM fichas WHERE id=?')->execute([$id]);
  audit('ficha_delete', $me['email'], $id);
  json_out(['ok' => true]);
}

json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
