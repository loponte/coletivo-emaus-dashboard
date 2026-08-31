<?php require __DIR__ . '/inc/guard.php'; $me = require_role('cadastro'); ?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Cadastro</title>
  <link rel="icon" type="image/png" href="assets/emaus-icon-white.png" />
  <link rel="apple-touch-icon" href="assets/emaus-icon-white.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
</head>
<body class="font-sans text-slate-200 antialiased">
  <div class="flex min-h-screen">
    <aside class="hidden lg:flex w-64 shrink-0 flex-col lg-strong sticky top-0 h-screen">
      <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 px-6 h-20 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5">
          <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div><p class="font-display font-bold text-white leading-tight">Emaús</p><p class="text-xs text-slate-400 leading-tight">Cadastro</p></div>
      </a>
      <div class="px-3 pt-4 pb-2">
        <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
        <nav class="space-y-1 text-sm" id="topnav"></nav>
      </div>
    </aside>

    <main class="flex-1 min-w-0">
      <header class="sticky top-0 z-30 lg-strong">
        <div class="px-4 sm:px-8">
          <div class="flex items-center gap-2 sm:gap-3 h-16 lg:h-20">
            <button id="hamburger" class="lg:hidden glass rounded-xl p-2 min-h-11 min-w-11 cursor-pointer text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Abrir menu" aria-expanded="false"><i data-lucide="menu" class="w-5 h-5"></i></button>
            <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="lg:hidden flex items-center gap-2 min-w-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
              <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-7 h-7 object-contain shrink-0" />
              <div class="leading-tight min-w-0"><p class="font-display font-bold text-white text-sm">Emaús</p><p class="text-[10px] text-slate-400">Cadastro</p></div>
            </a>
            <div class="min-w-0 hidden lg:block">
              <h1 class="font-display text-2xl font-bold text-white">Cadastro</h1>
              <p class="text-xs text-slate-400">Cliente e venda da loja física · vai direto pro Bling</p>
            </div>
            <div class="flex items-center gap-2 sm:gap-3 ml-auto shrink-0">
              <?= user_chip($me) ?>
              <a href="api/logout.php" class="glass inline-flex items-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-2 min-h-11 text-sm text-slate-300 hover:text-white focus:outline-none focus:ring-2 focus:ring-brand-red/40" title="Encerrar sessão"><i data-lucide="log-out" class="w-4 h-4"></i><span class="hidden md:inline">Sair</span></a>
            </div>
          </div>
        </div>
      </header>

      <div class="px-4 sm:px-8 py-6 space-y-6 max-w-[1400px] mx-auto" id="content"></div>
      <footer class="px-5 sm:px-8 pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line max-w-[1400px] mx-auto">
        <p class="mt-3">Cadastro · cliente e venda da loja física no Bling</p>
        <p class="mt-3">criado por <a href="https://instagram.com/byloponte" target="_blank" rel="noopener noreferrer" class="text-brand-blue hover:text-brand-violet font-semibold focus:outline-none focus:ring-2 focus:ring-brand-blue/50 rounded">loponte</a></p>
      </footer>
    </main>
  </div>

  <div id="drawer" class="fixed inset-0 z-50 hidden lg:hidden" role="dialog" aria-modal="true" aria-label="Menu de navegação">
    <div id="drawer-backdrop" class="absolute inset-0 bg-black/50 backdrop-blur-sm"></div>
    <aside id="drawer-panel" class="lg-strong absolute left-0 top-0 h-full w-72 max-w-[82%] p-4 flex flex-col">
      <div class="flex items-center gap-3 mb-5">
        <a href="<?= h(default_page_for($me['role'])) ?>" class="flex items-center gap-3 min-w-0"><img src="assets/emaus-icon-white.png" alt="Coletivo Emaús" class="brand-logo w-10 h-10 object-contain" /><div><p class="font-display font-bold text-white">Emaús</p><p class="text-xs text-slate-400">Cadastro</p></div></a>
        <button id="drawer-close" class="ml-auto glass rounded-lg p-2 min-h-11 min-w-11 text-slate-300" aria-label="Fechar menu"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
      <nav id="topnav-mobile" class="space-y-1 text-sm pr-1"></nav>
    </aside>
  </div>
  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="cadastro-venda.js"></script>
  <script src="app-cadastro.js"></script>
</body>
</html>
