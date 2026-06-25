<?php
/* api/auth_start.php — POST {email} → checa allowlist → dispara OTP.
   Resposta SEMPRE uniforme (não revela se o e-mail existe). */
require_once __DIR__ . '/../inc/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok' => false], 405);

$b     = body_json();
$email = norm_email($b['email'] ?? '');
if (!valid_email($email)) json_out(['ok' => false, 'message' => 'E-mail inválido.'], 422);

$uniform = ['ok' => true, 'message' => 'Se este e-mail estiver cadastrado, enviamos um código de acesso.'];

$st = db()->prepare('SELECT * FROM users WHERE email=? AND active=1');
$st->execute([$email]);
$u = $st->fetch();
if (!$u) { audit('otp_start_unknown', $email); json_out($uniform); }   // não revela

[$ok, $code] = otp_issue($email);
if (!$ok) json_out(['ok' => false, 'message' => 'Muitos pedidos de código. Aguarde alguns minutos.'], 429);

$sent = send_otp_email($email, $code);
audit($sent ? 'otp_sent' : 'otp_send_fail', $email);
if (!$sent) json_out(['ok' => false, 'message' => 'Não consegui enviar o e-mail agora. Tente novamente.'], 502);

json_out($uniform);
