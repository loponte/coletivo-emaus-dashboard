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

session_write_close();   // Plano 206: só leitura daqui pra baixo — ver a nota em api/clientes.php

// DATA_DIR do config; se não existir (ex.: docroot de domínio adicional), cai no <docroot>/data.
$base = $GLOBALS['CFG']['DATA_DIR'] ?? '';
if ($base === '' || !is_dir($base)) $base = dirname(__DIR__) . '/data';
$path = rtrim($base, '/') . '/' . $f . '.json';
if (!is_file($path)) { http_response_code(404); header('Content-Type: application/json'); exit('{"error":"missing"}'); }

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, max-age=0');
header('X-Snapshot-Mtime: ' . (string) filemtime($path));

/* Plano 190 — o snapshot da loja carrega PII que NENHUMA tela viva lê.
 *
 * `loja.json` tem `pedidos[]` com nome, e-mail e CEP por pedido (1.206 registros,
 * 61% do arquivo) e `clientes[]` com nome e total gasto (16%). O único consumidor
 * vivo é app-gestao.js, e ele lê exclusivamente `produtos_index` — medido com
 * `grep -o "LOJA\.[a-z_]*"`. Os blocos de cliente só eram lidos por app-loja.js, da
 * página loja.php, APOSENTADA do menu desde o plano 028 (ver inc/roles.php:93).
 *
 * O gate de papel deste arquivo é ACCESS['loja'], que inclui `social` — um papel que
 * api/clientes.php:18 BLOQUEIA via gestao_sub_can(...,'clientes'). Servir o arquivo
 * inteiro contornava essa fronteira pelo canal do snapshot. Mesmo buraco que o plano
 * 174 fechou em api/loja_proxy.php, pela outra porta.
 *
 * A poda é para TODOS os papéis, não só para `social`: quem precisa de pedido e
 * cliente usa api/clientes.php, que filtra, pagina e checa a sub-permissão. Um segundo
 * caminho para o mesmo dado é como esta divergência nasceu.
 *
 * Bônus medido: o payload cai de 1,6 MB para ~350 KB em toda abertura da Gestão. */
if ($f === 'loja') {
  $j = json_decode((string) file_get_contents($path), true);
  if (!is_array($j)) { http_response_code(500); exit('{"error":"snapshot ilegivel"}'); }
  foreach (['pedidos', 'clientes', 'clientes_inativos'] as $bloco) unset($j[$bloco]);
  $j['_recorte'] = 'pedidos/clientes removidos — use api/clientes.php (plano 190)';
  echo json_encode($j, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}
readfile($path);
