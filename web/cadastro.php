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
  <style>
    /* Plano 265 — estados do dropdown próprio de produtos. */
    .prod-dd [aria-selected="true"] { background: rgba(91,75,224,.10) }
    .prod-dd .prod-opt:hover { background: rgba(91,75,224,.06) }
  </style>
</head>
<body class="font-sans text-slate-200 antialiased">
  <div class="flex min-h-screen">
    <?php shell_sidebar($me, 'Cadastro'); ?>

    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Cadastro',
        'title' => 'Cadastro',
        'subtitle' => 'Cliente e venda da loja física · vai direto pro Bling',
      ]); ?>

      <!-- Plano 274 — seletor de telas; o menu permanece Cadastro. -->
      <?php $pedido = ($_GET['tela'] ?? '') === 'pedido'; $modo = ($_GET['modo'] ?? '') === 'completo' ? '&modo=completo' : ''; ?>
      <nav aria-label="Telas de cadastro" class="px-4 sm:px-8 pt-6 max-w-[1400px] mx-auto">
        <div class="inline-flex glass rounded-xl p-1 gap-1">
          <a href="cadastro.php?tela=cliente<?= $modo ?>" <?= !$pedido ? 'aria-current="page"' : '' ?> class="min-h-11 inline-flex items-center rounded-lg px-6 text-sm font-semibold <?= !$pedido ? 'bg-brand-blue text-white' : 'text-slate-400' ?>">Cliente</a>
          <a href="cadastro.php?tela=pedido<?= $modo ?>" <?= $pedido ? 'aria-current="page"' : '' ?> class="min-h-11 inline-flex items-center rounded-lg px-6 text-sm font-semibold <?= $pedido ? 'bg-brand-blue text-white' : 'text-slate-400' ?>">Pedido</a>
        </div>
      </nav>
      <div class="px-4 sm:px-8 py-6 space-y-6 max-w-[1400px] mx-auto" id="content"></div>
      <footer class="px-5 sm:px-8 pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line max-w-[1400px] mx-auto">
        <p class="mt-3">Cadastro · cliente e venda da loja física no Bling</p>
        <p class="mt-3">criado por <a href="https://instagram.com/byloponte" target="_blank" rel="noopener noreferrer" class="text-brand-blue hover:text-brand-violet font-semibold focus:outline-none focus:ring-2 focus:ring-brand-blue/50 rounded">loponte</a></p>
      </footer>
    </main>
  </div>

  <?php shell_drawer($me, 'Cadastro'); ?>
  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="cadastro-venda.js"></script>
  <script src="app-cadastro.js"></script>
</body>
</html>
