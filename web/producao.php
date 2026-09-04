<?php
require __DIR__ . "/inc/guard.php";
require_once __DIR__ . "/inc/shell_processos.php";
require_once __DIR__ . "/inc/processos_modais.php";
$me = require_role("ficha");
?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Produção</title>
  <link rel="icon" type="image/png" href="assets/emaus-icon-white.png" />
  <link rel="apple-touch-icon" href="assets/emaus-icon-white.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
  <link rel="stylesheet" href="ficha-sheet.css" />
</head>
<body class="font-sans text-slate-200 antialiased">
  <div class="flex min-h-screen">
    <?php shell_sidebar_processos($me, 'producao'); ?>
    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Processos',
        'subtitle' => 'Etapas de cada ficha · clique no nome para ver a folha',
        'subtitle_id' => 'prod-sub',
        'middle' => <<<'HTML'
          <div class="min-w-0">
            <h1 class="font-display text-xl lg:text-2xl font-bold text-white">Produção <span id="prod-count" class="text-slate-400 font-normal"></span></h1>
            <p id="prod-sub" class="text-xs text-slate-400">Etapas de cada ficha · clique no nome para ver a folha</p>
          </div>
HTML,
      ]); ?>
      <div id="prod-pane" class="px-4 sm:px-8 pt-6 pb-6 max-w-[1100px] mx-auto space-y-3"></div>
    </main>
  </div>

  <?php shell_drawer_processos($me, 'producao'); ?>
  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>
  <?php modal_fichas(); modal_peek(); modal_etapa(); modal_concluir(); modal_ajuste(); ?>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-ficha.js"></script>
</body>
</html>
