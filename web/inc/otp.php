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

  /* O teto de envios precisa contar ENVIOS, e o DELETE amplo apagava justamente o
     histórico que o COUNT acima lê — a tabela nunca tinha mais de 1 linha por
     e-mail, então `>= $max` nunca era verdade e o rate limit nunca existiu
     (plano 175). Agora invalidamos o código anterior sem apagar o registro:
     `expires_at = 0` mata o código (otp_verify compara com time()) e a linha
     continua contando na janela de OTP_RESEND_WINDOW. */
  db()->prepare('UPDATE otps SET expires_at = 0 WHERE email=?')->execute([$email]);
  db()->prepare('INSERT INTO otps (email, code_hash, expires_at, created_at) VALUES (?,?,?,?)')
      ->execute([$email, otp_hash($email, $code), time() + $ttl, time()]);

  /* Faxina: só o que já saiu da janela de contagem. Sem isto a tabela cresce
     para sempre. NÃO reduza este intervalo — apagar dentro da janela é
     exatamente o bug que este plano conserta. */
  db()->prepare('DELETE FROM otps WHERE created_at <= ?')->execute([time() - $win]);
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
    db()->prepare('UPDATE otps SET expires_at = 0 WHERE email=?')->execute([$email]);
    return [false, 'expired'];
  }
  if ((int)$row['attempts'] >= (int)($cfg['OTP_MAX_ATTEMPTS'] ?? 5)) {
    db()->prepare('UPDATE otps SET expires_at = 0 WHERE email=?')->execute([$email]);
    return [false, 'attempts'];
  }
  db()->prepare('UPDATE otps SET attempts = attempts + 1 WHERE id=?')->execute([$row['id']]);

  if (!hash_equals($row['code_hash'], otp_hash($email, $code))) return [false, 'wrong'];

  db()->prepare('UPDATE otps SET expires_at = 0 WHERE email=?')->execute([$email]);  // sucesso → consome
  return [true, 'ok'];
}
