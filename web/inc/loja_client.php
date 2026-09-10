<?php
/* inc/loja_client.php — cliente da API Loja Integrada (api.awsli.com.br/v1).
   Credenciais só server-side (painel-config). Espelha o auth de collector/loja_api.py:
   header "Authorization: chave_api <api> aplicacao <app>". */
declare(strict_types=1);

const LOJA_BASE = 'https://api.awsli.com.br/v1';

/* Plano 275 — base sobrescrevível SÓ para o teste apontar numa LI FALSA local
   (deploy/test-pedido-acoes.sh), mesmo padrão de bling_api_base() em bling_client.php.
   Sem a chave no painel-config, continua a LI real. */
function loja_api_base(): string {
  return rtrim((string)($GLOBALS['CFG']['LOJA_API_BASE'] ?? LOJA_BASE), '/');
}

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
  $url = loja_api_base() . '/' . ltrim($path, '/');
  $ch = curl_init($url);
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 5,   // plano 225: LI fora do ar não pode segurar a tela 30s
    CURLOPT_TIMEOUT => 12,         // era 30 — leitura de 1 produto não leva 30s; se levar, é falha
    CURLOPT_HTTPHEADER => ['Authorization: ' . $h, 'Accept: application/json']]);
  $raw = curl_exec($ch); $st = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
  $j = json_decode((string) $raw, true);
  return [$st, is_array($j) ? $j : null];
}

/** Diretório do cache de LEITURA (plano 225) — fora de web/, dentro de PRIV_DIR.
    Mesmo fallback de inc/google.php: sem PRIV_DIR configurado, cai no temp do sistema
    em vez de tentar gravar na raiz do filesystem. */
function loja_cache_dir(): string {
  $priv = (string) ($GLOBALS['CFG']['PRIV_DIR'] ?? '');
  return rtrim($priv !== '' ? $priv : sys_get_temp_dir(), '/') . '/cache-loja/';
}

/** Lê o cache de um path já resolvido (chave = sha1 do path completo, com querystring).
    Retorna o corpo (string JSON já pronto) se ainda dentro do TTL, senão null.
    Falha de leitura (arquivo ausente/vencido/sem permissão) nunca derruba a resposta —
    é tratada como MISS e quem chamou segue para a API. */
function loja_cache_read(string $file, int $ttl): ?string {
  $mtime = @filemtime($file);
  if ($mtime === false || (time() - $mtime) > $ttl) return null;
  $raw = @file_get_contents($file);
  return $raw === false ? null : $raw;
}

/** Grava o corpo de uma resposta 200 (só isso — quem chama garante) de forma atômica:
    .tmp + rename(), pra duas requisições simultâneas não deixarem arquivo pela metade.
    Falha (disco, permissão, diretório não gravável) é engolida: o cache é otimização,
    não dependência — a resposta já foi enviada ao cliente antes desta chamada. */
function loja_cache_write(string $dir, string $file, string $body): void {
  if (!is_dir($dir)) @mkdir($dir, 0700, true);
  if (!is_dir($dir) || !is_writable($dir)) return;
  $tmp = $file . '.' . uniqid('', true) . '.tmp';
  if (@file_put_contents($tmp, $body) === false) return;
  @rename($tmp, $file);
  // limpeza barata (sem cron): 1 em 20 gravações varre e apaga o que passou do maior
  // TTL em uso (3600s, marca/categoria) — nenhum cache válido nunca chega lá.
  if (mt_rand(1, 20) === 1) {
    foreach ((glob($dir . '*.json') ?: []) as $f) {
      if (time() - (@filemtime($f) ?: 0) > 3600) @unlink($f);
    }
  }
}

/** Escrita. $method = 'POST'|'PUT'|'PATCH'. Retorna [int status, array|null json]. */
function loja_write_req(string $method, string $path, array $body): array {
  $h = loja_auth_header();
  if ($h === '') return [0, null];
  $url = loja_api_base() . '/' . ltrim($path, '/');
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
