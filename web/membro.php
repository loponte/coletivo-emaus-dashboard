<?php
require __DIR__ . '/inc/guard.php';
$me = require_login();   // qualquer usuário logado
?>
<!DOCTYPE html>
<html lang="pt-BR" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Painel Emaús</title>
  <link rel="icon" type="image/png" href="assets/emaus-icon-white.png" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
</head>
<body class="font-sans text-slate-200 antialiased min-h-screen grid place-items-center px-4">
  <div id="aurora" aria-hidden="true"><span class="aur-a"></span><span class="aur-b"></span><span class="aur-c"></span><span class="aur-d"></span></div>
  <main class="lg-strong rounded-3xl p-8 max-w-md text-center">
    <div class="grid place-items-center w-14 h-14 rounded-2xl bg-ink-700 border border-line p-2 mx-auto mb-4">
      <img src="assets/emaus-icon-white.png" alt="Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
    </div>
    <h1 class="font-display text-xl font-bold text-white">Olá, <?= h($me['name'] ?: 'tudo bem') ?>!</h1>
    <p class="text-slate-400 mt-2">Seu acesso está ativo, mas ainda não há páginas liberadas para o seu perfil. Em breve.</p>
    <a href="api/logout.php" class="inline-flex items-center gap-2 mt-6 glass rounded-xl px-4 py-2.5 text-sm text-slate-300 hover:text-white"><i data-lucide="log-out" class="w-4 h-4"></i> Sair</a>
  </main>
  <script>lucide.createIcons();</script>
</body>
</html>
