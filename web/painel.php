<?php
require __DIR__ . "/inc/guard.php";
require_once __DIR__ . "/inc/shell_processos.php";
require_once __DIR__ . "/inc/processos_modais.php";
$me = require_role("painel");
?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Painel · Ficha técnica</title>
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
  <!-- Plano 268: o preview e o popup editável usam a mesma folha e o mesmo JS da Ficha. -->
  <link rel="stylesheet" href="ficha-sheet.css" />
  <script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script>
</head>
<body class="font-sans text-slate-200 antialiased">
  <div class="flex min-h-screen">
    <?php shell_sidebar_processos($me, 'painel'); ?>
    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Ficha técnica',
        'title' => 'Painel · Ficha técnica',
        'subtitle' => 'Carregando…',
        'subtitle_id' => 'updated-at',
      ]); ?>
      <div class="px-5 sm:px-8 py-6 space-y-4 max-w-[1500px] mx-auto" id="content"></div>
    </main>
  </div>

  <?php shell_drawer_processos($me, 'painel'); ?>
  <p class="hidden" id="updated-at-m"></p>
  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <?php
  modal_fichas();
  modal_peek();
  modal_etapa();
  modal_concluir();
  modal_ajuste();
  modal_arquivo();
  modal_proc();
  ?>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-ficha.js"></script>
  <script src="app-painel.js"></script>
</body>
</html>
