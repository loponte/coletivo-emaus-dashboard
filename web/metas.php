<?php
/* metas.php — Metas (plano 159). Saiu de dentro da Gestão, onde era uma aba com
   mais QUATRO sub-abas: eram três níveis de navegação até "quanto vendi hoje
   contra o alvo do dia", que é o número mais olhado do painel.

   O shell é o mesmo do Processos (painel.php) — inclusive o Chart.js, que a
   versão dentro da Gestão não usava (havia um comentário dizendo que gestao.php
   não carregava Chart.js; carregava, desde gestao.php:14).

   Permissão: recurso PRÓPRIO `metas` em inc/roles.php, com o mesmo público que a
   aba tinha (admin/analitico/loja). Ela aparece sob "Relatórios" no menu, mas NÃO
   herda ACCESS['relatorios'] — agrupar é apresentação, permitir é ACCESS. */
require __DIR__ . "/inc/guard.php"; $me = require_role("metas"); ?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Metas</title>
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

    <?php shell_sidebar($me, 'Metas'); ?>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Metas',
        'title' => 'Metas',
        'subtitle' => 'Faturamento pago × alvo · números do banco, sem IA',
      ]); ?>

      <div class="px-5 sm:px-8 py-6 space-y-4 max-w-[1400px] mx-auto" id="content"></div>
    </main>
  </div>

  <?php shell_drawer($me, 'Metas', <<<'HTML'
      <p class="text-[11px] text-slate-500 mt-3" id="updated-at-m"></p>
HTML
); ?>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-ficha.js"></script>
  <script src="app-metas.js"></script>
</body>
</html>
