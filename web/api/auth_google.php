<?php
/* api/auth_google.php — POST {id_token} (do "Entrar com Google").
   Verifica o token → checa allowlist → dispara OTP por e-mail (2º fator).
   Google NÃO loga direto: ainda exige o código no e-mail (maior segurança). */
require_once __DIR__ . '/../inc/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok' => false], 405);

$clientId = $GLOBALS['CFG']['GOOGLE_CLIENT_ID'] ?? '';
if ($clientId === '') json_out(['ok' => false, 'message' => 'Login com Google não está configurado.'], 500);

$b   = body_json();
$tok = (string)($b['id_token'] ?? '');

$payload = verify_google_id_token($tok, $clientId);
if (!$payload) { audit('google_bad_token'); json_out(['ok' => false, 'message' => 'Não foi possível validar sua conta Google.'], 401); }
if (empty($payload['email_verified']) || empty($payload['email'])) {
  json_out(['ok' => false, 'message' => 'Sua conta Google não tem e-mail verificado.'], 403);
}

$email = norm_email($payload['email']);
$st = db()->prepare('SELECT * FROM users WHERE email=? AND active=1');
$st->execute([$email]);
$u = $st->fetch();
if (!$u) { audit('google_not_allowed', $email); json_out(['ok' => false, 'message' => 'Este Google (' . $email . ') não está autorizado a entrar no painel.'], 403); }

[$ok, $code] = otp_issue($email);
if (!$ok) json_out(['ok' => false, 'message' => 'Muitos pedidos de código. Aguarde alguns minutos.'], 429);

$sent = send_otp_email($email, $code);
audit($sent ? 'google_otp_sent' : 'google_otp_fail', $email);
if (!$sent) json_out(['ok' => false, 'message' => 'Não consegui enviar o código por e-mail. Tente novamente.'], 502);

json_out(['ok' => true, 'step' => 'otp', 'email' => $email,
          'message' => 'Conta Google confirmada! Enviamos um código de 6 dígitos para ' . $email . '.']);
