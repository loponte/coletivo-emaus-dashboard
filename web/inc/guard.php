<?php
/* inc/guard.php — coloque no TOPO de cada página protegida:
     require __DIR__ . '/inc/guard.php';
     $me = require_role('ficha');           // ou 'organico','anuncios','loja','admin'
   Redireciona pro login se não autenticado; 403 se o papel não permite. */

require_once __DIR__ . '/bootstrap.php';

function require_login(): array {
  $u = current_user();
  if (!$u) { header('Location: /login.php'); exit; }
  return $u;
}

function require_role(string $resource): array {
  $u = require_login();
  if (!role_can($u['role'], $resource)) { render_403($u); exit; }
  return $u;
}

/** injeta no HTML o contexto de papel p/ o JS (menu ciente de papel + identidade + csrf).
    Chame logo antes de <script src="app-shared.js">. */
function nav_script(array $me): void {
  $nav = [];
  foreach (pages_for_role($me['role']) as $r) {
    [$file, $label, $ico] = PAGE_META[$r];
    $nav[] = [$file, $label, $ico, $r];
  }
  echo '<script>'
     . 'window.__ROLE=' . json_encode($me['role'])
     . ';window.__NAV='  . json_encode($nav, JSON_UNESCAPED_UNICODE)
     . ';window.__USER=' . json_encode(['name' => $me['name'], 'email' => $me['email']], JSON_UNESCAPED_UNICODE)
     . ';window.__CSRF=' . json_encode(csrf_token())
     . ';</script>';
}

function render_403(array $u): void {
  http_response_code(403);
  $home = default_page_for($u['role']);
  echo '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
     . '<meta name="viewport" content="width=device-width,initial-scale=1">'
     . '<title>Sem acesso</title><script src="https://cdn.tailwindcss.com/3.4.17"></script>'
     . '<link rel="stylesheet" href="theme.css"></head>'
     . '<body class="dark bg-ink-900 text-slate-200 min-h-screen grid place-items-center font-sans">'
     . '<div class="text-center max-w-md p-8"><div class="text-5xl mb-4">🔒</div>'
     . '<h1 class="text-2xl font-bold text-white mb-2">Acesso negado</h1>'
     . '<p class="text-slate-400 mb-6">Seu perfil (<b>' . h(ROLE_LABEL[$u['role']] ?? $u['role'])
     . '</b>) não tem permissão para esta página.</p>'
     . '<a href="' . h($home) . '" class="inline-block rounded-xl bg-brand-blue px-5 py-2.5 text-white font-medium">Voltar</a>'
     . '</div></body></html>';
}
