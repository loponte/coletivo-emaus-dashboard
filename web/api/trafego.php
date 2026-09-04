<?php
/* api/trafego.php — cruzamento por janela no host (Plano 269). SOMENTE LEITURA. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/trafego.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'trafego') || !gestao_sub_can($u['role'], 'ga4')) {
  http_response_code(403); exit('{"ok":false,"error":"forbidden"}');
}
session_write_close();

$fixas = ['7d' => 7, '14d' => 14, '30d' => 30, '60d' => 60, '90d' => 90];
$janela = (string)($_GET['janela'] ?? '30d');
if (!isset($fixas[$janela]) && $janela !== 'custom') {
  http_response_code(400); exit('{"ok":false,"motivo":"janela inválida"}');
}

$validaData = static function (string $s): bool {
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $s)) return false;
  return checkdate((int)substr($s, 5, 2), (int)substr($s, 8, 2), (int)substr($s, 0, 4));
};
$hoje = new DateTimeImmutable('today', new DateTimeZone('America/Sao_Paulo'));
if ($janela === 'custom') {
  $de = (string)($_GET['de'] ?? ''); $ate = (string)($_GET['ate'] ?? '');
  if (!$validaData($de) || !$validaData($ate) || $de > $ate) {
    http_response_code(400); exit('{"ok":false,"motivo":"datas inválidas"}');
  }
  $dias = (int)((strtotime($ate) - strtotime($de)) / 86400) + 1;
  if ($dias > 366) { http_response_code(400); exit('{"ok":false,"motivo":"intervalo máximo de 366 dias"}'); }
  $visitasJanela = '90d';
  foreach ($fixas as $k => $n) if ($n >= $dias) { $visitasJanela = $k; break; }
} else {
  $dias = $fixas[$janela]; $ate = $hoje->format('Y-m-d');
  $de = $hoje->modify('-' . ($dias - 1) . ' days')->format('Y-m-d');
  $visitasJanela = $janela;
}

$base = $GLOBALS['CFG']['DATA_DIR'] ?? '';
if ($base === '' || !is_dir($base)) $base = dirname(__DIR__) . '/data';
$path = rtrim($base, '/') . '/ga4.json';
if (!is_file($path)) { http_response_code(404); exit('{"ok":false,"motivo":"ga4.json ausente"}'); }
$ga4 = json_decode((string)file_get_contents($path), true);
if (!is_array($ga4)) { http_response_code(500); exit('{"ok":false,"motivo":"ga4.json ilegível"}'); }
$ga4Win = $ga4['windows'][$visitasJanela] ?? [];

try {
  $calculado = trafego_janela($ga4Win, $de, $ate);
  $out = array_merge(['ok' => true, 'janela' => $janela, 'de' => $de, 'ate' => $ate,
    'visitas_janela' => $visitasJanela, 'gerado_em' => gmdate('Y-m-d\TH:i:s\Z', filemtime($path)),
    'status' => $ga4['status'] ?? null], $calculado);
  echo json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
} catch (Throwable $e) {
  http_response_code(500);
  echo json_encode(['ok' => false, 'motivo' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
}
