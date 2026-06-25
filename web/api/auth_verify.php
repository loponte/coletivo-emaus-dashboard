<?php
/* api/auth_verify.php — POST {email, code} → valida OTP → cria sessão. */
require_once __DIR__ . '/../inc/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok' => false], 405);

$b     = body_json();
$email = norm_email($b['email'] ?? '');
$code  = preg_replace('/\D/', '', (string)($b['code'] ?? ''));

$st = db()->prepare('SELECT * FROM users WHERE email=? AND active=1');
$st->execute([$email]);
$u = $st->fetch();
// resposta genérica mesmo se o usuário não existir (anti-enumeração)
if (!$u) { audit('otp_verify_unknown', $email); json_out(['ok' => false, 'message' => 'Código inválido ou expirado.'], 401); }

[$ok, $why] = otp_verify($email, $code);
if (!$ok) { audit('otp_fail', $email, $why); json_out(['ok' => false, 'message' => 'Código inválido ou expirado.'], 401); }

login_user($u);
audit('login', $email);
json_out(['ok' => true, 'redirect' => default_page_for($u['role'])]);
