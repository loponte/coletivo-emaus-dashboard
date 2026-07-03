<?php
/* inc/auth.php — sessão endurecida, login/logout, usuário atual e CSRF. */

function boot_session(): void {
  if (session_status() === PHP_SESSION_ACTIVE) return;
  $cfg = $GLOBALS['CFG'];
  $https = (($_SERVER['HTTPS'] ?? '') === 'on')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
  $idle = (int)($cfg['SESSION_IDLE'] ?? 24 * 3600);

  // Sessão persistente em hospedagem compartilhada (HostGator): o GC de sessão do
  // PHP no /tmp compartilhado apagava o arquivo cedo — era a causa do logout em
  // ~10 min, mesmo com o app configurado para horas. Usa um save_path PRÓPRIO
  // (fora do /tmp compartilhado) e alinha o gc_maxlifetime ao tempo de expiração.
  $spath = (string)($cfg['SESSION_PATH'] ?? '');
  if ($spath !== '') {
    if (!is_dir($spath)) @mkdir($spath, 0700, true);
    if (is_dir($spath) && is_writable($spath)) {
      session_save_path($spath);
    } else {
      // O save_path próprio NÃO pôde ser aplicado → a sessão vai cair no dir padrão
      // (compartilhado) e pode ser apagada cedo. NÃO interrompe; só registra 1 linha
      // em PRIV_DIR para o problema nunca mais ser silencioso (ver Plano 037).
      $priv = (string)($cfg['PRIV_DIR'] ?? '');
      if ($priv !== '' && is_dir($priv) && is_writable($priv)) {
        @file_put_contents($priv . '/session_path_error.log',
          date('c') . " SESSION_PATH nao aplicado: '$spath'"
          . " (is_dir=" . (int)is_dir($spath)
          . " writable=" . (int)(is_dir($spath) && is_writable($spath)) . ")\n",
          FILE_APPEND);
      }
    }
  }
  @ini_set('session.gc_maxlifetime', (string)max($idle, 86400));

  session_name($cfg['SESSION_NAME'] ?? 'PAINELSID');
  session_set_cookie_params([
    'lifetime' => $idle, 'path' => '/', 'domain' => '',   // cookie dura o mesmo que a sessão (24h)
    'secure' => $https, 'httponly' => true, 'samesite' => 'Lax',
  ]);
  session_start();
}

function login_user(array $user): void {
  boot_session();
  session_regenerate_id(true);              // evita fixation
  $_SESSION['uid']      = (int)$user['id'];
  $_SESSION['email']    = $user['email'];
  $_SESSION['role']     = $user['role'];
  $_SESSION['name']     = $user['name'];
  $_SESSION['login_at'] = time();
  $_SESSION['seen_at']  = time();
  db()->prepare("UPDATE users SET last_login = datetime('now') WHERE id=?")->execute([$user['id']]);
}

/** retorna o registro do usuário (revalidado no banco) ou null */
function current_user(): ?array {
  boot_session();
  if (empty($_SESSION['uid'])) return null;

  $cfg  = $GLOBALS['CFG'];
  $idle = (int)($cfg['SESSION_IDLE'] ?? 24 * 3600);
  $abs  = (int)($cfg['SESSION_ABSOLUTE'] ?? 24 * 3600);
  $now  = time();
  if ($now - (int)($_SESSION['login_at'] ?? 0) > $abs ||
      $now - (int)($_SESSION['seen_at']  ?? 0) > $idle) {
    logout_user();
    return null;
  }
  $_SESSION['seen_at'] = $now;

  // revalida: papel pode ter mudado ou usuário ter sido desativado
  $st = db()->prepare('SELECT * FROM users WHERE id=? AND active=1');
  $st->execute([$_SESSION['uid']]);
  $u = $st->fetch();
  if (!$u) { logout_user(); return null; }
  $_SESSION['role'] = $u['role'];
  $_SESSION['name'] = $u['name'];
  return $u;
}

function logout_user(): void {
  boot_session();
  $_SESSION = [];
  if (ini_get('session.use_cookies')) {
    $p = session_get_cookie_params();
    setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
  }
  session_destroy();
}

function csrf_token(): string {
  boot_session();
  if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
  return $_SESSION['csrf'];
}
function csrf_check($t): bool {
  boot_session();
  return !empty($_SESSION['csrf']) && is_string($t) && hash_equals($_SESSION['csrf'], $t);
}
