<?php
/* Plano 255: Clientes & Vendas virou página própria (pedido do operador, 31/08/2026) —
   fica abaixo de Cadastro no menu e saiu de Gestão/Vendas. Mesmo render de abas
   (app-gestao.js) com uma aba só; o guard vira link direto no menu. */
require __DIR__ . "/inc/guard.php"; $me = require_role("clientes"); ?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Clientes & Vendas</title>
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

    <?php shell_sidebar($me, 'Clientes & Vendas'); ?>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Clientes & Vendas',
        'title' => 'Clientes & Vendas',
        'subtitle' => 'Quem comprou, no site e na loja física · espelho · leitura',
      ]); ?>

      <div class="px-5 sm:px-8 py-6 space-y-12 max-w-[1400px] mx-auto" id="content">
        <!-- Conteúdo injetado por app-gestao.js -->
      </div>

      <footer class="px-5 sm:px-8 pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line max-w-[1400px] mx-auto">
        <p class="mt-3">Clientes & Vendas · site e loja física em espelho (somente leitura)</p>
        <p class="mt-3">criado por <a href="https://instagram.com/byloponte" target="_blank" rel="noopener noreferrer" class="text-brand-blue hover:text-brand-violet transition-colors cursor-pointer font-semibold focus:outline-none focus:ring-2 focus:ring-brand-blue/50 rounded">loponte</a></p>
      </footer>
    </main>
  </div>

  <?php shell_drawer($me, 'Clientes & Vendas'); ?>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-financeiro.js"></script>
  <script src="app-financeiro-ficha.js"></script>
  <script>window.__PAGE='clientes'</script>
  <script src="app-gestao.js"></script>
  <script src="app-pedido-detalhe.js"></script>
</body>
</html>
