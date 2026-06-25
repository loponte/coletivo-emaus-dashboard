<?php
/* api/logout.php — encerra a sessão. Aceita GET (link) e POST. */
require_once __DIR__ . '/../inc/bootstrap.php';

$me = current_user();
if ($me) audit('logout', $me['email']);
logout_user();

if ($_SERVER['REQUEST_METHOD'] === 'POST') json_out(['ok' => true]);
// caminho ABSOLUTO: a partir de /api/, um 'login.php' relativo viraria /api/login.php (404).
header('Location: /login.php?out=1');
exit;
