<?php
/* inc/otp.php — código de 6 dígitos por e-mail (2º fator).
   Guardado como HASH (sha256 com pepper do config), uso único, expiry, máx tentativas e rate-limit. */

function otp_hash(string $email, string $code): string {
  $pepper = $GLOBALS['CFG']['OTP_PEPPER'] ?? '';
  return hash('sha256', $pepper . '|' . norm_email($email) . '|' . $code);
}

/** gera e grava um OTP. Retorna [true, code] ou [false, motivo]. */
function otp_issue(string $email): array {
  $cfg   = $GLOBALS['CFG'];
  $email = norm_email($email);
  $win   = (int)($cfg['OTP_RESEND_WINDOW'] ?? 3600);
  $max   = (int)($cfg['OTP_MAX_SENDS'] ?? 5);

  $st = db()->prepare('SELECT COUNT(*) c FROM otps WHERE email=? AND created_at > ?');
  $st->execute([$email, time() - $win]);
  if ((int)($st->fetch()['c'] ?? 0) >= $max) return [false, 'rate'];

  $code = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
  $ttl  = (int)($cfg['OTP_TTL'] ?? 600);

  db()->prepare('DELETE FROM otps WHERE email=?')->execute([$email]);  // invalida anteriores
  db()->prepare('INSERT INTO otps (email, code_hash, expires_at, created_at) VALUES (?,?,?,?)')
      ->execute([$email, otp_hash($email, $code), time() + $ttl, time()]);
  return [true, $code];
}

/** valida o código. Retorna [true,'ok'] ou [false, motivo]. Consome em caso de sucesso. */
function otp_verify(string $email, string $code): array {
  $cfg   = $GLOBALS['CFG'];
  $email = norm_email($email);
  $st = db()->prepare('SELECT * FROM otps WHERE email=? ORDER BY id DESC LIMIT 1');
  $st->execute([$email]);
  $row = $st->fetch();
  if (!$row) return [false, 'nocode'];

  if (time() > (int)$row['expires_at']) {
    db()->prepare('DELETE FROM otps WHERE email=?')->execute([$email]);
    return [false, 'expired'];
  }
  if ((int)$row['attempts'] >= (int)($cfg['OTP_MAX_ATTEMPTS'] ?? 5)) {
    db()->prepare('DELETE FROM otps WHERE email=?')->execute([$email]);
    return [false, 'attempts'];
  }
  db()->prepare('UPDATE otps SET attempts = attempts + 1 WHERE id=?')->execute([$row['id']]);

  if (!hash_equals($row['code_hash'], otp_hash($email, $code))) return [false, 'wrong'];

  db()->prepare('DELETE FROM otps WHERE email=?')->execute([$email]);  // sucesso → consome
  return [true, 'ok'];
}
