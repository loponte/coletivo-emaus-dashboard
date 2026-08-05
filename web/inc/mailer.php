<?php
/* inc/mailer.php — envio do OTP.
   PROVIDER 'brevo'/'resend' = API transacional (produção).
   PROVIDER 'log' = grava o código num arquivo (dev/local) — NUNCA usar em produção. */

function send_otp_email(string $email, string $code): bool {
  $cfg = $GLOBALS['CFG'];
  $m   = $cfg['MAIL'] ?? [];
  /* Sem default silencioso (plano 175): antes, a AUSÊNCIA de MAIL.PROVIDER — ou
     qualquer valor fora da lista, um 'Resend' com maiúscula basta — caía no modo
     'log', que grava o código num arquivo e devolve true. O painel dizia "enviamos",
     a auditoria registrava otp_sent, o e-mail nunca saía, e como o OTP é o ÚNICO
     fator de login, todo mundo ficava trancado do lado de fora sem nenhum sinal de
     erro. O cabeçalho deste arquivo já dizia "NUNCA usar em produção" e o código
     escolhia esse modo sozinho. Agora provider desconhecido FALHA — o login mostra
     erro e alguém conserta a config. 'log' continua existindo, mas só EXPLÍCITO. */
  $provider = strtolower(trim((string)($m['PROVIDER'] ?? '')));

  $subject = 'Seu código de acesso ao Painel Emaús';
  $html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#0f172a">'
        . '<p>Olá! Seu código de acesso ao <b>Painel Coletivo Emaús</b> é:</p>'
        . '<p style="font-size:32px;font-weight:bold;letter-spacing:8px;margin:18px 0">' . h($code) . '</p>'
        . '<p style="color:#475569">Ele expira em 10 minutos e só pode ser usado uma vez.<br>'
        . 'Se você não tentou entrar, ignore este e-mail.</p></div>';

  if ($provider === 'brevo') {
    return _mail_brevo($m, $email, $subject, $html);
  }
  if ($provider === 'resend') {
    return _mail_resend($m, $email, $subject, $html);
  }
  if ($provider === 'log') {
    $dir = $cfg['PRIV_DIR'] ?? sys_get_temp_dir();
    @file_put_contents(rtrim($dir, '/') . '/otp_dev.log', date('c') . "  $email  $code\n", FILE_APPEND);
    return true;
  }

  error_log('[mailer] MAIL.PROVIDER ausente ou desconhecido — OTP não enviado');
  return false;
}

function _mail_brevo(array $m, string $email, string $subject, string $html): bool {
  $payload = [
    'sender'      => ['email' => $m['FROM_EMAIL'], 'name' => $m['FROM_NAME'] ?? 'Painel Emaús'],
    'to'          => [['email' => $email]],
    'subject'     => $subject,
    'htmlContent' => $html,
  ];
  $ch = curl_init('https://api.brevo.com/v3/smtp/email');
  curl_setopt_array($ch, [
    CURLOPT_POST           => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 15,
    CURLOPT_HTTPHEADER     => ['accept: application/json', 'content-type: application/json', 'api-key: ' . ($m['BREVO_API_KEY'] ?? '')],
    CURLOPT_POSTFIELDS     => json_encode($payload, JSON_UNESCAPED_UNICODE),
  ]);
  $res  = curl_exec($ch);
  $http = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  if ($http < 200 || $http >= 300) { audit('mail_fail', $email, 'brevo ' . $http . ' ' . substr((string)$res, 0, 180)); return false; }
  return true;
}

function _mail_resend(array $m, string $email, string $subject, string $html): bool {
  $payload = ['from' => ($m['FROM_NAME'] ?? 'Painel Emaús') . ' <' . $m['FROM_EMAIL'] . '>',
              'to' => [$email], 'subject' => $subject, 'html' => $html];
  $ch = curl_init('https://api.resend.com/emails');
  curl_setopt_array($ch, [
    CURLOPT_POST           => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 15,
    CURLOPT_HTTPHEADER     => ['Authorization: Bearer ' . ($m['RESEND_API_KEY'] ?? ''), 'Content-Type: application/json'],
    CURLOPT_POSTFIELDS     => json_encode($payload, JSON_UNESCAPED_UNICODE),
  ]);
  $res  = curl_exec($ch);
  $http = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  if ($http < 200 || $http >= 300) { audit('mail_fail', $email, 'resend ' . $http . ' ' . substr((string)$res, 0, 180)); return false; }
  return true;
}
