<?php require __DIR__ . "/inc/guard.php"; $me = require_role("painel"); ?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Metas dos setores</title>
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
  <!-- preview da ficha (clicar no nome no kanban / em Pedidos em aberto):
       reusa a MESMA folha da Ficha Técnica — CSS compartilhado + app-ficha.js,
       cujo boot é guardado (bootFicha) e não roda fora da página da ficha. -->
  <link rel="stylesheet" href="ficha-sheet.css" />
  <script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script>
</head>
<body class="font-sans text-slate-200 antialiased">

  <div class="flex min-h-screen">

    <?php shell_sidebar($me, 'Produção'); ?>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Produção',
        'title' => 'Metas dos setores',
        'subtitle' => 'Carregando…',
        'subtitle_id' => 'updated-at',
      ]); ?>

      <div class="px-5 sm:px-8 py-6 space-y-4 max-w-[1500px] mx-auto" id="content"></div>
    </main>
  </div>

  <?php shell_drawer($me, 'Produção', <<<'HTML'
      <p class="text-[11px] text-slate-500 mt-3" id="updated-at-m"></p>
HTML
); ?>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <!-- arquivo das fichas concluídas (botão "ver todas" na coluna Estoque do kanban) -->
  <div id="modal-arquivo" class="fixed inset-0 z-50 hidden grid place-items-center px-4 py-6 no-print" role="dialog" aria-modal="true" aria-label="Fichas concluídas">
    <div id="modal-arquivo-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-3xl p-5 space-y-3 max-h-[88vh] flex flex-col">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 class="font-display text-base font-bold text-white">Fichas concluídas</h3>
          <p id="modal-arquivo-sub" class="text-[11px] text-slate-400"></p>
        </div>
        <button type="button" id="modal-arquivo-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white shrink-0 cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <div id="modal-arquivo-lista" class="overflow-y-auto"></div>
    </div>
  </div>

  <!-- preview da ficha — mesmo markup do ficha.php (o app-ficha.js procura estes ids) -->
  <div id="modal-peek" class="fixed inset-0 z-50 hidden grid place-items-center px-4 py-6 no-print" role="dialog" aria-modal="true" aria-label="Ficha">
    <div id="modal-peek-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[92vh] flex flex-col">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 id="modal-peek-title" class="font-display text-base font-bold text-white truncate">Ficha</h3>
          <p id="modal-peek-meta" class="text-[11px] text-slate-400 truncate"></p>
        </div>
        <button type="button" id="modal-peek-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white shrink-0 cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <div id="modal-peek-sheet-wrap" class="overflow-y-auto transition-opacity">
        <div class="ficha-sheet" id="pk-sheet">
          <img class="plate" src="assets/ficha_walk_2026v3_plate.png" alt="Ficha de produção" />
        </div>
      </div>
    </div>
  </div>

  <?php /* Plano 230 — popup do PROCESSO daquela ficha, aberto pelo "X de Y peças" do
           kanban. É o espelho da aba Produção: o HTML vem do MESMO `prodCard()` de
           app-ficha.js (que painel.php já carrega), então as duas telas não podem
           divergir de aparência com o tempo.
           Em modo LEITURA de propósito: os controles do card (marcar etapa, ajustar
           quantidade) chamam `renderProdList()`, que escreve em `#prod-pane` — um
           elemento que só existe na Ficha Técnica. Ligá-los aqui daria erro silencioso
           no clique. Quem precisa agir usa o link para a Ficha Técnica no rodapé. */ ?>
  <div id="modal-proc" class="fixed inset-0 z-50 hidden grid place-items-center px-4 py-6 no-print" role="dialog" aria-modal="true" aria-label="Processo da ficha">
    <div id="modal-proc-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-2xl p-5 space-y-3 max-h-[88vh] flex flex-col">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 id="modal-proc-title" class="font-display text-base font-bold text-white truncate">Processo</h3>
          <p id="modal-proc-meta" class="text-[11px] text-slate-400 truncate"></p>
        </div>
        <button type="button" id="modal-proc-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white shrink-0 cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <div id="modal-proc-body" class="overflow-y-auto"></div>
      <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
        <a id="modal-proc-abrir" href="ficha.php" class="text-[12px] text-brand-blue hover:underline">Abrir na Ficha Técnica para editar →</a>
        <button type="button" id="modal-proc-del" class="text-[12px] inline-flex items-center gap-1 text-slate-400 hover:text-brand-red cursor-pointer"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i>Excluir esta ficha</button>
      </div>
    </div>
  </div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-ficha.js"></script>
  <script src="app-painel.js"></script>
</body>
</html>
