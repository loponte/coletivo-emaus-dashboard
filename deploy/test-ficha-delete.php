<?php
/* test-ficha-delete.php — self-check do delete em cascata de api/ficha.php (Plano 197).
   Rode: php deploy/test-ficha-delete.php   → "OK FICHA DELETE", exit 0.

   A ação `delete` não é chamável isolada (depende de current_user()/sessão/CSRF
   dentro do próprio script HTTP), então este teste sobe um `php -S` de verdade
   com um painel-config.php sintético, forja a sessão de um admin e chama o
   endpoint por curl — mesmo espírito de deploy/test-loja-vendas.sh. Roda o
   CÓDIGO REAL, não uma cópia da regra (planos 177 e 182 corrigiram exatamente
   isso neste repositório).

   PROVA POR MUTAÇÃO (à mão, fora do CI):
    1) remova o DELETE de producao_apontamentos: o check "os 3 apontamentos sumiram"
       TEM de falhar.
    2) troque o WHERE ficha_id=? por um DELETE sem WHERE: o check "apontamentos de
       OUTRA ficha continuam la" TEM de falhar.
   Os dois precisam falhar. */

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  $falhas++;
  echo "  FALHA  $nome: got=" . var_export($got, true) . " esperado=" . var_export($esperado, true) . "\n";
}

$root = dirname(__DIR__);
$web  = $root . '/web';
$port = 8197;
$W    = sys_get_temp_dir() . '/ficha-delete-test-' . bin2hex(random_bytes(4));
mkdir("$W/sessions", 0700, true);

$proc = null;
register_shutdown_function(function () use (&$proc, $W) {
  if (is_resource($proc)) { proc_terminate($proc); proc_close($proc); }
  exec('rm -rf ' . escapeshellarg($W));
});

// ---- config sintético (mesmas chaves de config.sample.php) --------------------------
$cfg = [
  'APP_NAME' => 't', 'OWNER_EMAIL' => 'admin@test.local', 'OWNER_NAME' => 'Admin Teste',
  'DB_PATH' => "$W/app.sqlite", 'DATA_DIR' => "$W/data", 'PRIV_DIR' => $W, 'FICHA_DIR' => $W,
  'CLIENTES_DB_PATH' => "$W/clientes.sqlite", 'LOJA_WEBHOOK_TOKEN' => 't',
  'OP_TOKEN_SECRET' => 't', 'OP_BASE_URL' => "http://127.0.0.1:$port/op.php",
  'SESSION_NAME' => 'PAINELSID', 'SESSION_IDLE' => 86400, 'SESSION_ABSOLUTE' => 86400,
  'SESSION_PATH' => "$W/sessions", 'OTP_PEPPER' => 'p', 'OTP_TTL' => 600, 'OTP_MAX_ATTEMPTS' => 5,
  'OTP_MAX_SENDS' => 5, 'OTP_RESEND_WINDOW' => 3600, 'LOJA_API_KEY' => '', 'LOJA_APP_KEY' => '',
  'GOOGLE_CLIENT_ID' => 'x',
  'MAIL' => ['PROVIDER' => 'log', 'FROM_EMAIL' => 'a@b.c', 'FROM_NAME' => 'x', 'RESEND_API_KEY' => '', 'BREVO_API_KEY' => ''],
];
$configFile = "$W/painel-config.php";
file_put_contents($configFile, "<?php return " . var_export($cfg, true) . ";\n");

// ---- schema + seed, chamando o db() de PRODUÇÃO (não uma cópia do CREATE TABLE) -----
$GLOBALS['CFG'] = $cfg;
require $web . '/inc/util.php';
require $web . '/inc/db.php';
date_default_timezone_set('America/Sao_Paulo');
$pdo = db();   // roda db_migrate de verdade: cria fichas/producao_apontamentos e semeia o owner admin
$dia = date('Y-m-d');

$pdo->exec("INSERT INTO fichas (id,cliente,nome,ref,payload,created_by) VALUES
  ('F1TEST','Cliente 1','Ficha 1','REF1','{}','admin@test.local'),
  ('F2TEST','Cliente 2','Ficha 2','REF2','{}','admin@test.local')");
$ins = $pdo->prepare("INSERT INTO producao_apontamentos (ficha_id,etapa,linha,tamanho,qtd,por,ts,dia) VALUES (?,?,0,0,?,?,?,?)");
// F1TEST: 3 apontamentos (o alvo do delete) — soma 10 peças.
$ins->execute(['F1TEST', 'corte',     5, 'x@x.x', date('c'), $dia]);
$ins->execute(['F1TEST', 'costura',   3, 'x@x.x', date('c'), $dia]);
$ins->execute(['F1TEST', 'arremate',  2, 'x@x.x', date('c'), $dia]);
// F2TEST: 2 apontamentos de OUTRA ficha — não pode ser tocado pelo delete de F1TEST.
$ins->execute(['F2TEST', 'corte',    7, 'x@x.x', date('c'), $dia]);
$ins->execute(['F2TEST', 'costura',  4, 'x@x.x', date('c'), $dia]);

$uid = (int)$pdo->query("SELECT id FROM users WHERE role='admin' LIMIT 1")->fetchColumn();
check('owner semeado como admin pela migração real', $uid > 0, true);

// ---- sobe o servidor real (php -S), com o CÓDIGO REAL de ficha.php/producao.php -----
putenv("PAINEL_CONFIG=$configFile");
$descriptors = [0 => ['pipe', 'r'], 1 => ['file', "$W/srv.log", 'a'], 2 => ['file', "$W/srv.log", 'a']];
$proc = proc_open(['php', '-S', "127.0.0.1:$port", '-t', $web], $descriptors, $pipes, null, null);
for ($i = 0; $i < 60; $i++) {
  $s = @fsockopen('127.0.0.1', $port, $errno, $errstr, 0.2);
  if ($s) { fclose($s); break; }
  usleep(100000);
}

// ---- forja a sessão do admin (formato do serializer 'php' padrão) -------------------
$csrf = bin2hex(random_bytes(16));
$sid  = 'ficha197test';
$now  = time();
$sess = "uid|i:$uid;login_at|i:$now;seen_at|i:$now;csrf|s:" . strlen($csrf) . ":\"$csrf\";";
file_put_contents("$W/sessions/sess_$sid", $sess);
$cookie = "PAINELSID=$sid";

function req(string $method, string $url, ?array $body, string $cookie): array {
  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_COOKIE         => $cookie,
    CURLOPT_TIMEOUT        => 5,
  ]);
  if ($method === 'POST') {
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
  }
  $raw = curl_exec($ch);
  if ($raw === false) { echo "  FALHA  curl: " . curl_error($ch) . "\n"; global $falhas; $falhas++; return [0, null]; }
  $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  return [$code, json_decode($raw, true)];
}

// ==== CASO 1: id inexistente ANTES de qualquer delete → 404, nada apagado ============
[$code, $out] = req('POST', "http://127.0.0.1:$port/api/ficha.php", ['action' => 'delete', 'csrf' => $csrf, 'id' => 'NAO-EXISTE'], $cookie);
check('id inexistente -> HTTP 404', $code, 404);
check('id inexistente -> ok:false', $out['ok'] ?? null, false);
check('id inexistente nao mexeu em fichas (ainda 2)', (int)$pdo->query('SELECT COUNT(*) FROM fichas')->fetchColumn(), 2);
check('id inexistente nao mexeu em apontamentos (ainda 5)', (int)$pdo->query('SELECT COUNT(*) FROM producao_apontamentos')->fetchColumn(), 5);

// ==== CASO 2: delete de F1TEST (3 apontamentos) =======================================
[$code, $out] = req('POST', "http://127.0.0.1:$port/api/ficha.php", ['action' => 'delete', 'csrf' => $csrf, 'id' => 'F1TEST'], $cookie);
check('delete F1TEST -> HTTP 200', $code, 200);
check('delete F1TEST -> ok:true', $out['ok'] ?? null, true);
check('resposta traz apontamentos_removidos = 3 (numero real)', $out['apontamentos_removidos'] ?? null, 3);
check('fichas SEM F1TEST', (int)$pdo->query("SELECT COUNT(*) FROM fichas WHERE id='F1TEST'")->fetchColumn(), 0);
check('producao_apontamentos SEM as 3 linhas de F1TEST', (int)$pdo->query("SELECT COUNT(*) FROM producao_apontamentos WHERE ficha_id='F1TEST'")->fetchColumn(), 0);
check('apontamentos de OUTRA ficha (F2TEST) continuam la', (int)$pdo->query("SELECT COUNT(*) FROM producao_apontamentos WHERE ficha_id='F2TEST'")->fetchColumn(), 2);
check('F2TEST continua com os 2 apontamentos certos (soma 11)', (int)$pdo->query("SELECT SUM(qtd) FROM producao_apontamentos WHERE ficha_id='F2TEST'")->fetchColumn(), 11);

// ==== CASO 3: soma de por_setor (producao.php) bate com o que sobrou (só F2TEST) =====
[$code, $prod] = req('GET', "http://127.0.0.1:$port/api/producao.php?de=$dia&ate=$dia", null, $cookie);
check('producao.php responde 200', $code, 200);
$somaPorSetor = array_sum($prod['por_setor'] ?? []);
check('soma de por_setor == soma das OPs que sobraram (11, so F2TEST)', $somaPorSetor, 11);
$opsIds = array_column($prod['ops'] ?? [], 'id');
check('lista de OPs nao tem mais F1TEST (ficha apagada)', in_array('F1TEST', $opsIds, true), false);
check('lista de OPs ainda tem F2TEST', in_array('F2TEST', $opsIds, true), true);

// ==== CASO 4: IDEMPOTÊNCIA — apagar o MESMO id de novo → 404, nada extra apagado =====
[$code, $out] = req('POST', "http://127.0.0.1:$port/api/ficha.php", ['action' => 'delete', 'csrf' => $csrf, 'id' => 'F1TEST'], $cookie);
check('apagar F1TEST de novo -> HTTP 404 (idempotente, nao 200)', $code, 404);
check('apagar F1TEST de novo -> ok:false', $out['ok'] ?? null, false);
check('2a chamada nao apagou nada extra: fichas ainda com F2TEST', (int)$pdo->query('SELECT COUNT(*) FROM fichas')->fetchColumn(), 1);
check('2a chamada nao apagou nada extra: apontamentos de F2TEST intactos', (int)$pdo->query("SELECT COUNT(*) FROM producao_apontamentos WHERE ficha_id='F2TEST'")->fetchColumn(), 2);

echo $falhas === 0 ? "OK FICHA DELETE\n" : "test-ficha-delete: $falhas CHECK(S) FALHARAM\n";
exit($falhas === 0 ? 0 : 1);
