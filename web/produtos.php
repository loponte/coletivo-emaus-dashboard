<?php
/* Plano 259: Produtos virou página própria (pedido do operador, 02/09/2026) — fica logo
   ABAIXO de Clientes & Vendas no menu e saiu das abas de Gestão/Vendas. Mesmo render
   (app-gestao.js) com uma aba só; nav_script a vira link direto, igual ao que o Plano 255
   fez com Clientes & Vendas e o 257 com a pagina de trafego. Papéis: os MESMOS de antes —
   admin, gestor, vendedor, mídia e anúncios (ACCESS['produtos'] em inc/roles.php). */
require __DIR__ . "/inc/guard.php"; $me = require_role("produtos");
/* Plano 300: quem edita produto (EDICAO_PRODUTO) não é mais "somente leitura" — mesma regra do window.__EDICAO_PRODUTO. */
$edita = edicao_produto_liberada((string) $me['role']); ?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Produtos</title>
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

    <?php shell_sidebar($me, 'Produtos'); ?>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Produtos',
        'title' => 'Produtos',
        /* Plano 304 (A): tabela com todos os produtos; texto sem jargão (nada de físico/virtual) */
        'subtitle' => $edita ? 'Todos os produtos · estoque e preço por tamanho'
                              : 'Todos os produtos · estoque e preço por tamanho · leitura',
      ]); ?>

      <div class="px-5 sm:px-8 py-6 space-y-12 max-w-[1400px] mx-auto" id="content">
        <!-- Conteúdo injetado por app-gestao.js + app-produtos-lista.js -->
      </div>

      <footer class="px-5 sm:px-8 pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line max-w-[1400px] mx-auto">
        <p class="mt-3">Produtos · todos os produtos da loja<?= $edita ? '' : ', somente leitura' ?></p>
        <p class="mt-3">criado por <a href="https://instagram.com/byloponte" target="_blank" rel="noopener noreferrer" class="text-brand-blue hover:text-brand-violet transition-colors cursor-pointer font-semibold focus:outline-none focus:ring-2 focus:ring-brand-blue/50 rounded">loponte</a></p>
      </footer>
    </main>
  </div>

  <?php shell_drawer($me, 'Produtos'); ?>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script>window.__PAGE='produtos'</script>
  <!-- Plano 304 (A): a tabela nova; ANTES de app-gestao.js, que chama renderProdutosLista() no boot -->
  <script src="app-produtos-lista.js"></script>
  <script src="app-gestao.js"></script>
  <script src="app-pedido-detalhe.js"></script>
  <script src="app-produto-editar.js"></script>
</body>
</html>
