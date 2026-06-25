<?php
/* inc/bootstrap.php — ponto de entrada de TODA página/endpoint PHP do painel.
   Carrega os segredos de FORA do docroot e inicializa as libs.
   Os segredos NUNCA ficam no repositório nem em pasta pública. */

declare(strict_types=1);
error_reporting(E_ALL);
ini_set('display_errors', '0');           // nunca vazar stack trace pro usuário
date_default_timezone_set('America/Sao_Paulo');

// ---- localiza o arquivo de segredos (1º que existir vence) ----
// Ancoramos no LOCAL real deste arquivo (__DIR__ = .../public_html/inc), que é confiável,
// e só depois tentamos o DOCUMENT_ROOT (que alguns hosts reportam errado).
$__docroot = $_SERVER['DOCUMENT_ROOT'] ?? '';
$__candidates = [
  getenv('PAINEL_CONFIG') ?: '',
  __DIR__ . '/painel-config.php',                                               // inc/painel-config.php (HTTP-bloqueado, 100% findável)
  dirname(__DIR__, 2) . '/painel-config.php',                                   // home: /home3/anto0449/painel-config.php
  dirname(__DIR__, 3) . '/painel-config.php',                                   // um nível acima (layouts alternativos)
  $__docroot !== '' ? dirname($__docroot) . '/painel-config.php' : '',          // via DOCUMENT_ROOT
  dirname(__DIR__, 2) . '/.painel-config.php',                                  // dev: dashboard/.painel-config.php (gitignored)
];
$CFG = null;
foreach ($__candidates as $__p) {
  if ($__p !== '' && is_file($__p)) { $CFG = require $__p; break; }
}
if (!is_array($CFG)) {
  http_response_code(500);
  exit('Config do painel ausente. Crie painel-config.php acima do docroot (ver config.sample.php).');
}
$GLOBALS['CFG'] = $CFG;

require_once __DIR__ . '/util.php';
require_once __DIR__ . '/roles.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/otp.php';
require_once __DIR__ . '/mailer.php';
require_once __DIR__ . '/google.php';
