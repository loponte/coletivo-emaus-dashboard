<?php
/* inc/bootstrap.php — ponto de entrada de TODA página/endpoint PHP do painel.
   Carrega os segredos de FORA do docroot e inicializa as libs.
   Os segredos NUNCA ficam no repositório nem em pasta pública. */

declare(strict_types=1);
error_reporting(E_ALL);
ini_set('display_errors', '0');           // nunca vazar stack trace pro usuário
date_default_timezone_set('America/Sao_Paulo');

// ---- localiza o arquivo de segredos (1º que existir vence) ----
// Ancoramos no LOCAL real deste arquivo (__DIR__ = .../public_html/inc), que é confiável.
// TODOS os candidatos ficam FORA do docroot: segredo NUNCA mora no público.
//
// ⚠️ BLINDAGEM (Plano 037, 2026-07-03): um painel-config.php DENTRO do docroot
// (ex.: public_html/inc/painel-config.php) NÃO pode ser aceito. Em 2026-07-03 um
// arquivo assim, SEM SESSION_PATH, sombreava o config do home → a sessão ia pro dir
// padrão do cPanel (limpo pelo cron) → logout precoce. O candidato de dentro do docroot
// foi removido, e o loop ainda pula, por segurança, qualquer candidato sob o docroot.
$__docroot   = $_SERVER['DOCUMENT_ROOT'] ?? '';
$__webroot   = realpath(dirname(__DIR__));   // = public_html (confiável, ancorado no arquivo — não no DOCUMENT_ROOT)
$__candidates = [
  getenv('PAINEL_CONFIG') ?: '',
  dirname(__DIR__, 2) . '/painel-config.php',                                   // home: /home3/anto0449/painel-config.php
  dirname(__DIR__, 3) . '/painel-config.php',                                   // um nível acima (layouts alternativos)
  $__docroot !== '' ? dirname($__docroot) . '/painel-config.php' : '',          // via DOCUMENT_ROOT (acima do docroot)
  dirname(__DIR__, 2) . '/.painel-config.php',                                  // dev: dashboard/.painel-config.php (gitignored)
];
$CFG = null;
foreach ($__candidates as $__p) {
  if ($__p === '' || !is_file($__p)) continue;
  $__pr = realpath($__p);
  // pula qualquer candidato que resolva para DENTRO do docroot (public_html)
  if ($__webroot !== false && $__pr !== false
      && strpos($__pr, $__webroot . DIRECTORY_SEPARATOR) === 0) continue;
  $CFG = require $__p; break;
}
if (!is_array($CFG)) {
  http_response_code(500);
  exit('Config do painel ausente. Crie painel-config.php acima do docroot (ver config.sample.php).');
}
$GLOBALS['CFG'] = $CFG;

require_once __DIR__ . '/util.php';
require_once __DIR__ . '/roles.php';
require_once __DIR__ . '/etapas.php';
require_once __DIR__ . '/tamanhos.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/otp.php';
require_once __DIR__ . '/mailer.php';
require_once __DIR__ . '/google.php';
