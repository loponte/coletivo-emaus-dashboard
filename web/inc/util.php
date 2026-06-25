<?php
/* inc/util.php — helpers gerais (JSON, e-mail, IP, auditoria). */

function json_out($data, int $code = 200): void {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function body_json(): array {
  $raw = file_get_contents('php://input');
  $d = json_decode($raw ?: '', true);
  return is_array($d) ? $d : [];
}

function norm_email($e): string { return strtolower(trim((string)$e)); }
function valid_email($e): bool { return (bool)filter_var((string)$e, FILTER_VALIDATE_EMAIL); }

function client_ip(): string {
  $fwd = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
  if ($fwd) return trim(explode(',', $fwd)[0]);
  return $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
}

function audit(string $action, ?string $email = null, ?string $detail = null): void {
  try {
    db()->prepare('INSERT INTO audit (email, action, detail, ip) VALUES (?,?,?,?)')
        ->execute([$email, $action, $detail, client_ip()]);
  } catch (Throwable $e) { /* auditoria nunca derruba a request */ }
}

function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
