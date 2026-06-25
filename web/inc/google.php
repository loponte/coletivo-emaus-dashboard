<?php
/* inc/google.php — verifica o ID token (JWT) do "Entrar com Google".
   Usa as chaves PÚBLICAS do Google (X.509) — NÃO precisa do client_secret.
   Confere: assinatura RS256, emissor, audiência (=client_id), validade. */

function _b64url_decode(string $s): string {
  return base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4));
}

/** kid => certificado PEM do Google (cache de 1h em PRIV_DIR) */
function google_certs(): array {
  $cfg   = $GLOBALS['CFG'];
  $cache = rtrim($cfg['PRIV_DIR'] ?? sys_get_temp_dir(), '/') . '/google_certs.json';
  if (is_file($cache) && (time() - filemtime($cache) < 3600)) {
    $d = json_decode((string)file_get_contents($cache), true);
    if (is_array($d)) return $d;
  }
  $ch = curl_init('https://www.googleapis.com/oauth2/v1/certs');
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10]);
  $res  = curl_exec($ch);
  $http = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $d = json_decode((string)$res, true);
  if ($http === 200 && is_array($d)) { @file_put_contents($cache, $res); return $d; }
  if (is_file($cache)) { $d = json_decode((string)file_get_contents($cache), true); if (is_array($d)) return $d; }
  return [];
}

/** retorna o payload do token (com email/email_verified) se válido, senão null */
function verify_google_id_token(string $idToken, string $clientId): ?array {
  $parts = explode('.', $idToken);
  if (count($parts) !== 3) return null;
  [$h64, $p64, $s64] = $parts;

  $header  = json_decode(_b64url_decode($h64), true);
  $payload = json_decode(_b64url_decode($p64), true);
  $sig     = _b64url_decode($s64);
  if (!is_array($header) || !is_array($payload)) return null;
  if (($header['alg'] ?? '') !== 'RS256') return null;

  $kid = $header['kid'] ?? '';
  $pem = google_certs()[$kid] ?? null;
  if (!$kid || !$pem) return null;

  // assinatura
  if (openssl_verify($h64 . '.' . $p64, $sig, $pem, OPENSSL_ALGO_SHA256) !== 1) return null;

  // claims
  $iss = $payload['iss'] ?? '';
  if ($iss !== 'accounts.google.com' && $iss !== 'https://accounts.google.com') return null;
  if (($payload['aud'] ?? '') !== $clientId) return null;
  $skew = 60;
  if ((int)($payload['exp'] ?? 0) + $skew < time()) return null;          // expirado
  if ((int)($payload['iat'] ?? 0) - $skew > time()) return null;          // emitido no futuro

  return $payload;
}
