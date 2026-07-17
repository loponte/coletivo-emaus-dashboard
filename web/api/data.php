<?php
/* api/data.php — proxy dos JSON do dashboard com checagem de papel.
   Ex.: fetch('api/data.php?f=loja'). Lê o arquivo do DISCO (não por HTTP),
   então o diretório data/ pode ser negado a acesso direto pelo .htaccess. */
require_once __DIR__ . '/../inc/bootstrap.php';

$u = current_user();
if (!$u) { http_response_code(401); header('Content-Type: application/json'); exit('{"error":"auth"}'); }

$f   = preg_replace('/[^a-z0-9_]/', '', strtolower($_GET['f'] ?? ''));
$res = DATA_FILES[$f] ?? null;
if (!$res || !role_can($u['role'], $res)) {
  http_response_code(403); header('Content-Type: application/json'); exit('{"error":"forbidden"}');
}
if ($f === 'ga4' && !gestao_sub_can($u['role'], 'ga4')) {
  http_response_code(403); header('Content-Type: application/json'); exit('{"error":"forbidden"}');
}

// DATA_DIR do config; se não existir (ex.: docroot de domínio adicional), cai no <docroot>/data.
$base = $GLOBALS['CFG']['DATA_DIR'] ?? '';
if ($base === '' || !is_dir($base)) $base = dirname(__DIR__) . '/data';
$path = rtrim($base, '/') . '/' . $f . '.json';
if (!is_file($path)) { http_response_code(404); header('Content-Type: application/json'); exit('{"error":"missing"}'); }

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, max-age=0');
header('X-Snapshot-Mtime: ' . (string) filemtime($path));
readfile($path);
