<?php require __DIR__ . "/inc/guard.php"; $me = require_role("anuncios"); ?>
<!DOCTYPE html>
<html lang="pt-BR" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Anúncios (Meta Ads)</title>
  <link rel="icon" type="image/png" href="assets/emaus-icon-white.png" />
  <link rel="apple-touch-icon" href="assets/emaus-icon-white.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
</head>
<body class="font-sans text-slate-200 antialiased">
  <!-- Aurora animada (fundo que o Liquid Glass refrata) -->
  <div id="aurora" aria-hidden="true">
    <span class="aur-a"></span><span class="aur-b"></span><span class="aur-c"></span><span class="aur-d"></span>
  </div>
  <div id="stars" aria-hidden="true"></div>

  <div class="flex min-h-screen">

    <!-- ===== SIDEBAR ===== -->
    <aside class="hidden lg:flex w-64 shrink-0 flex-col lg-strong sticky top-0 h-screen">
      <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 px-6 h-20 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5">
          <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div>
          <p class="font-display font-bold text-white leading-tight">Emaús</p>
          <p class="text-xs text-slate-400 leading-tight">Anúncios</p>
        </div>
      </a>
      <div class="px-3 pt-4 pb-2">
        <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
        <nav class="space-y-1 text-sm" id="topnav"></nav>
      </div>
      <div class="mx-5 my-1 border-t border-line"></div>
      <p class="px-6 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
      <nav class="flex-1 overflow-y-auto px-3 pb-4 space-y-1 text-sm" id="nav"></nav>
    </aside>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <!-- Topbar -->
      <header class="sticky top-0 z-30 lg-strong">
        <div class="px-4 sm:px-8">
          <div class="flex items-center gap-2 sm:gap-3 h-16 lg:h-20">
            <button id="hamburger" class="lg:hidden glass rounded-xl p-2 cursor-pointer text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Abrir menu" aria-expanded="false">
              <i data-lucide="menu" class="w-5 h-5"></i>
            </button>
            <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="lg:hidden flex items-center gap-2 min-w-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
              <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-7 h-7 object-contain shrink-0" />
              <div class="leading-tight min-w-0">
                <p class="font-display font-bold text-white text-sm leading-tight truncate">Emaús</p>
                <p class="text-[10px] text-slate-400 leading-tight">Anúncios</p>
              </div>
            </a>
            <div class="min-w-0 hidden lg:block">
              <h1 class="font-display text-2xl font-bold text-white">Anúncios · Meta Ads</h1>
              <p class="text-xs text-slate-400" id="updated-at">Carregando…</p>
            </div>
            <div class="flex items-center gap-2 sm:gap-3 ml-auto shrink-0">
              <!-- period selector (desktop) — Plan 005 -->
              <div class="hidden lg:inline-flex glass rounded-xl p-1 shrink-0" role="tablist" aria-label="Período">
                <button data-window="7d"  class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">7d</button>
                <button data-window="14d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">14d</button>
                <button data-window="30d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">30d</button>
                <button data-window="60d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">60d</button>
                <button data-window="90d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">90d</button>
              </div>
              <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início"
                 class="hidden xl:flex items-center gap-2.5 glass rounded-xl pl-2 pr-3 py-1.5 hover:ring-2 hover:ring-brand-blue/30 transition-shadow focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
                <img id="acc-pic" alt="Foto do perfil" class="w-8 h-8 rounded-lg object-cover bg-ink-500" />
                <div class="leading-tight">
                  <p class="text-sm font-semibold text-white" id="acc-name">@coletivo_emaus</p>
                  <p class="text-[11px] text-slate-400 tnum" id="acc-followers">—</p>
                </div>
              </a>
              <button id="theme-toggle" class="glass rounded-xl p-2 cursor-pointer text-slate-300 hover:text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Alternar tema claro/escuro" title="Tema claro/escuro">
                <span id="theme-icon-wrap"><i data-lucide="sun" class="w-5 h-5"></i></span>
              </button>
              <a href="api/logout.php" id="logout-btn"
                 class="glass inline-flex items-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-2 text-sm text-slate-300 hover:text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-red/40"
                 title="Encerrar sessão">
                <i data-lucide="log-out" class="w-4 h-4"></i>
                <span class="hidden md:inline">Sair</span>
              </a>
            </div>
          </div>
          <!-- linha 2 (mobile): seletor de período full-width — Plan 005 -->
          <div class="lg:hidden pb-3">
            <div class="glass grid grid-cols-5 w-full p-1 rounded-xl gap-1" role="tablist" aria-label="Período">
              <button data-window="7d"  class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">7d</button>
              <button data-window="14d" class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">14d</button>
              <button data-window="30d" class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">30d</button>
              <button data-window="60d" class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">60d</button>
              <button data-window="90d" class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">90d</button>
            </div>
          </div>
        </div>
      </header>

      <div class="px-5 sm:px-8 py-6 space-y-12 max-w-[1400px] mx-auto" id="content">
        <!-- Conteúdo injetado por app-anuncios.js -->
      </div>

      <footer class="px-5 sm:px-8 pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line max-w-[1400px] mx-auto">
        <p class="max-w-3xl mx-auto leading-relaxed" id="ads-foot"></p>
        <p class="mt-3">Dados de anúncios via Meta Marketing API · Coletivo Emaús · atualização diária automática</p>
        <p class="mt-3">criado por <a href="https://instagram.com/byloponte" target="_blank" rel="noopener noreferrer" class="text-brand-blue hover:text-brand-violet transition-colors cursor-pointer font-semibold focus:outline-none focus:ring-2 focus:ring-brand-blue/50 rounded">loponte</a></p>
      </footer>
    </main>
  </div>

  <!-- ===== MENU MOBILE (drawer) ===== -->
  <div id="drawer" class="fixed inset-0 z-50 hidden lg:hidden" role="dialog" aria-modal="true" aria-label="Menu de navegação">
    <div id="drawer-backdrop" class="absolute inset-0 bg-black/50 backdrop-blur-sm"></div>
    <aside id="drawer-panel" class="lg-strong absolute left-0 top-0 h-full w-72 max-w-[82%] p-4 flex flex-col">
      <div class="flex items-center gap-3 mb-5">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5 shrink-0">
          <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div class="leading-tight">
          <p class="font-display font-bold text-white">Emaús</p>
          <p class="text-xs text-slate-400">Anúncios</p>
        </div>
        <button id="drawer-close" class="ml-auto glass rounded-lg p-2 cursor-pointer text-slate-300 hover:text-white" aria-label="Fechar menu">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
      <nav id="topnav-mobile" class="space-y-1 text-sm pr-1"></nav>
      <div class="my-2 border-t border-line"></div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
      <nav id="nav-mobile" class="flex-1 overflow-y-auto space-y-1 text-sm pr-1"></nav>
      <p class="text-[11px] text-slate-500 mt-3" id="updated-at-m"></p>
    </aside>
  </div>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-anuncios.js"></script>
</body>
</html>
