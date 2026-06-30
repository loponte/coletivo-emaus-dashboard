<?php
/* inc/loja_client.php — cliente da API Loja Integrada (api.awsli.com.br/v1).
   Credenciais só server-side (painel-config). Espelha o auth de collector/loja_api.py:
   header "Authorization: chave_api <api> aplicacao <app>". */
declare(strict_types=1);

const LOJA_BASE = 'https://api.awsli.com.br/v1';

function loja_auth_header(): string {
  $api = $GLOBALS['CFG']['LOJA_API_KEY'] ?? '';
  $app = $GLOBALS['CFG']['LOJA_APP_KEY'] ?? '';
  if ($api === '') return '';
  return $app !== '' ? "chave_api $api aplicacao $app" : "chave_api $api";
}

/** GET tolerante. Retorna [int status, array|null json]. */
function loja_get(string $path): array {
  $h = loja_auth_header();
  if ($h === '') return [0, null];
  $url = LOJA_BASE . '/' . ltrim($path, '/');
  $ch = curl_init($url);
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
    CURLOPT_HTTPHEADER => ['Authorization: ' . $h, 'Accept: application/json']]);
  $raw = curl_exec($ch); $st = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
  $j = json_decode((string) $raw, true);
  return [$st, is_array($j) ? $j : null];
}

/** Escrita. $method = 'POST'|'PUT'|'PATCH'. Retorna [int status, array|null json]. */
function loja_write_req(string $method, string $path, array $body): array {
  $h = loja_auth_header();
  if ($h === '') return [0, null];
  $url = LOJA_BASE . '/' . ltrim($path, '/');
  $ch = curl_init($url);
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE),
    CURLOPT_HTTPHEADER => ['Authorization: ' . $h, 'Content-Type: application/json', 'Accept: application/json']]);
  $raw = curl_exec($ch); $st = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
  $j = json_decode((string) $raw, true);
  return [$st, is_array($j) ? $j : null];
}

/** Log de auditoria de escrita (append). Vai p/ DATA_DIR (gitignored) ou data/. */
function loja_audit(array $row): void {
  $base = $GLOBALS['CFG']['DATA_DIR'] ?? '';
  if ($base === '' || !is_dir($base)) $base = dirname(__DIR__) . '/data';
  $row['ts'] = date('c');
  @file_put_contents(rtrim($base, '/') . '/loja_audit.log',
    json_encode($row, JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND | LOCK_EX);
}
