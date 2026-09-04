<?php require __DIR__ . "/inc/guard.php"; $me = require_role("anuncios"); ?>
<!DOCTYPE html>
<html lang="pt-BR">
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

  <div class="flex min-h-screen">

    <?php shell_sidebar($me, 'Anúncios', <<<'HTML'
      <div class="mx-5 my-1 border-t border-line"></div>
      <p class="px-6 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
      <nav class="flex-1 overflow-y-auto px-3 pb-4 space-y-1 text-sm" id="nav"></nav>
HTML
); ?>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Anúncios',
        'title' => 'Anúncios · Meta Ads',
        'subtitle' => 'Carregando…',
        'subtitle_id' => 'updated-at',
      ]); ?>

      <div class="px-5 sm:px-8 pt-6 max-w-[1400px] mx-auto">
        <div class="card rounded-2xl p-4">
          <div class="flex items-center gap-2 mb-2.5">
            <i data-lucide="calendar" class="w-4 h-4 text-brand-blue"></i>
            <h3 class="font-display font-semibold text-white text-sm">Período</h3>
          </div>
          <div id="periodo"></div>
        </div>
      </div>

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

  <?php shell_drawer($me, 'Anúncios', <<<'HTML'
      <div class="my-2 border-t border-line"></div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
      <nav id="nav-mobile" class="flex-1 overflow-y-auto space-y-1 text-sm pr-1"></nav>
      <p class="text-[11px] text-slate-500 mt-3" id="updated-at-m"></p>
HTML
); ?>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-anuncios.js"></script>
</body>
</html>
