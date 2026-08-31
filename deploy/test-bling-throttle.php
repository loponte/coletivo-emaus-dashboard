<?php
/* Plano 254 — o throttle do Bling vale entre PROCESSOS (arquivo + flock em PRIV_DIR), não só
   dentro de um. Era o furo do 429: sync, webhook e tela, cada um com o próprio `static`,
   somavam mais de 3 req/s. Sem servidor: só bootstrap + bling_client. */
declare(strict_types=1);

$w = sys_get_temp_dir() . '/bling-throttle-' . getmypid();
@mkdir($w, 0700, true);
@mkdir("$w/sessions", 0700, true);
$cfg = var_export([
  'APP_NAME' => 't', 'OWNER_EMAIL' => 't@t.t', 'OWNER_NAME' => 't',
  'DB_PATH' => "$w/app.sqlite", 'DATA_DIR' => $w, 'PRIV_DIR' => $w, 'FICHA_DIR' => $w,
  'CLIENTES_DB_PATH' => "$w/clientes.sqlite", 'LOJA_WEBHOOK_TOKEN' => 't',
  'OP_TOKEN_SECRET' => 't', 'OP_BASE_URL' => 'http://127.0.0.1:1/op.php',
  'SESSION_NAME' => 'PAINELSID', 'SESSION_IDLE' => 86400, 'SESSION_ABSOLUTE' => 86400,
  'SESSION_PATH' => "$w/sessions", 'OTP_PEPPER' => 'p', 'OTP_TTL' => 600,
  'OTP_MAX_ATTEMPTS' => 5, 'OTP_MAX_SENDS' => 5, 'OTP_RESEND_WINDOW' => 3600,
  'LOJA_API_KEY' => '', 'LOJA_APP_KEY' => '', 'GOOGLE_CLIENT_ID' => 'x',
  'MAIL' => ['PROVIDER' => 'log', 'FROM_EMAIL' => 'a@b.c', 'FROM_NAME' => 'x', 'RESEND_API_KEY' => '', 'BREVO_API_KEY' => ''],
  'BLING_THROTTLE_S' => 0.5,
], true);
file_put_contents("$w/painel-config.php", "<?php return $cfg;");
putenv("PAINEL_CONFIG=$w/painel-config.php");
require __DIR__ . '/../web/inc/bootstrap.php';
require_once __DIR__ . '/../web/inc/bling_client.php';

$falhas = 0;
function check(string $nome, bool $ok, string $obs = ''): void {
  global $falhas;
  if ($ok) { echo "  ok  $nome\n"; } else { echo "  FALHA  $nome $obs\n"; $falhas++; }
}

// 1) Dentro do processo: 3 chamadas com intervalo 0,5 s -> a partir da 2ª cada uma espera.
$t0 = microtime(true);
_bling_throttle(); _bling_throttle(); _bling_throttle();
$dt = microtime(true) - $t0;
check('3 chamadas no mesmo processo levam >= 1,0 s', $dt >= 1.0, sprintf('(%.3fs)', $dt));
check('arquivo bling_throttle.lock existe', is_file("$w/bling_throttle.lock"));

// 2) Entre processos: um filho que chama _bling_throttle() logo após a última do pai precisa
//    esperar o intervalo — ele lê o instante que o PAI gravou no arquivo. É a prova do 429.
$filho = "$w/filho.php";
file_put_contents($filho, '<?php require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';'
  . 'require_once ' . var_export(__DIR__ . '/../web/inc/bling_client.php', true) . ';'
  . '$t = microtime(true); _bling_throttle(); echo microtime(true) - $t;');
_bling_throttle();   // carimba "agora" no arquivo
$saida = shell_exec('PAINEL_CONFIG=' . escapeshellarg("$w/painel-config.php") . ' php ' . escapeshellarg($filho) . ' 2>&1');
$espera = (float) trim((string) $saida);
// >= 0,25 s e não ~0: o boot do PHP filho consome parte do intervalo de 0,5 s. Com a mutação C
// (sem arquivo/flock) o filho volta em ~0 s, porque o static dele nasce zerado.
check('processo FILHO espera o intervalo do pai (>= 0,25 s)', $espera >= 0.25, sprintf('(%.3fs · saida=%s)', $espera, var_export($saida, true)));

// 3) BLING_THROTTLE_S = 0 desliga (o teste do espelho usa 0,01 para caber no orçamento).
$GLOBALS['CFG']['BLING_THROTTLE_S'] = 0;
$t0 = microtime(true); _bling_throttle(); _bling_throttle();
check('intervalo 0 desliga o throttle', (microtime(true) - $t0) < 0.05);

exec('rm -rf ' . escapeshellarg($w));
if ($falhas > 0) { echo "test-bling-throttle: $falhas FALHA(S)\n"; exit(1); }
echo "test-bling-throttle: TODOS OS CHECKS PASSARAM\n";
