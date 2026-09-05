<?php require __DIR__ . "/inc/guard.php"; $me = require_role("studio"); ?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Studio (carrossel)</title>
  <link rel="icon" type="image/png" href="assets/emaus-icon-white.png" />
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <script src="https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js"></script>
  <script src="tailwind-config.js"></script>
  <link rel="stylesheet" href="theme.css" />
  <style>
    /* ===== Design system Emaús (tokens dos kits aprovados) ===== */
    @font-face { font-family:'Helvetica Neue Emaus'; src:url('assets/fonts/HelveticaNeueBold.otf') format('opentype'); font-weight:700; }
    :root{
      --red:#ee2b22; --gold:#f2b127; --blue:#8fb6ce; --sepia:#c7a77a;
      --white:#fff; --ink:#0d0d0d; --paper:#f4f1ea;
      --ds-font:'Helvetica Neue Emaus','Helvetica Neue',Helvetica,Arial,sans-serif;
    }
    /* ----- a folha do carrossel (1080×1440), escalada p/ caber ----- */
    .sheet{ position:relative; width:1080px; height:1440px; background:#0d0d0d; overflow:hidden;
      transform-origin:top left; font-family:var(--ds-font); user-select:none; }
    .sheet .bg{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
    .sheet .scrim{ position:absolute; inset:0; pointer-events:none; }
    .scrim-bottom{ background:linear-gradient(180deg,transparent 0%,rgba(13,13,13,.05) 35%,rgba(13,13,13,.85) 100%); }
    .scrim-top{ background:linear-gradient(0deg,transparent 0%,rgba(13,13,13,.05) 35%,rgba(13,13,13,.85) 100%); }
    .scrim-strong{ background:rgba(13,13,13,.82); }
    .scrim-soft{ background:rgba(13,13,13,.45); }
    .sheet .content{ position:absolute; inset:0; padding:90px; display:flex; flex-direction:column; }
    .sheet .block{ display:flex; flex-direction:column; }
    .ds-kicker{ font-weight:700; font-size:19px; letter-spacing:-.01em; text-transform:lowercase; margin:0; text-shadow:0 1px 12px rgba(0,0,0,.6); }
    .ds-headline{ font-weight:700; line-height:.92; letter-spacing:-.04em; color:var(--white); margin:0; text-transform:lowercase; text-shadow:0 2px 26px rgba(0,0,0,.6); }
    .ds-sub{ font-weight:700; font-size:27px; line-height:1.34; letter-spacing:-.025em; color:var(--paper); margin:18px 0 0; text-transform:lowercase; max-width:31ch; text-shadow:0 1px 16px rgba(0,0,0,.55); }
    .ds-mark{ padding:.02em .2em; border-radius:2px; -webkit-box-decoration-break:clone; box-decoration-break:clone; }
    .ds-cta{ display:inline-block; margin-top:26px; font-weight:700; font-size:24px; text-transform:lowercase; letter-spacing:.12em;
      background:var(--red); color:#fff; padding:18px 34px; border-radius:10px; }
    .sheet .footer{ position:absolute; left:90px; right:90px; bottom:54px; display:flex; align-items:center; gap:14px; }
    .sheet .footer img{ width:38px; height:38px; object-fit:contain; }
    .sheet .footer span{ font-weight:700; font-size:22px; color:var(--paper); text-transform:lowercase; letter-spacing:-.01em; }
    /* seleção de elemento no canvas */
    .el.sel{ outline:2px dashed rgba(238,43,34,.9); outline-offset:6px; }
    .el{ cursor:pointer; }
    /* controles */
    .ctl-btn{ cursor:pointer; padding:6px 9px; border-radius:8px; background:rgba(255,255,255,.05); border:1px solid var(--line,rgba(255,255,255,.10)); color:#cbd5e1; font-size:13px; }
    .ctl-btn:hover{ color:#fff; }
    .ctl-btn.on{ background:var(--red); border-color:var(--red); color:#fff; }
    .sw{ width:26px; height:26px; border-radius:6px; cursor:pointer; border:2px solid transparent; }
    .sw.on{ border-color:#fff; }
  </style>
</head>
<body class="font-sans text-slate-200 antialiased">

  <div class="flex min-h-screen">
    <!-- ===== SIDEBAR ===== -->
    <aside class="hidden lg:flex w-60 shrink-0 flex-col lg-strong sticky top-0 h-screen">
      <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 px-6 h-20 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5">
          <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div><p class="font-display font-bold text-white leading-tight">Emaús</p>
          <p class="text-xs text-slate-400 leading-tight">Studio</p></div>
      </a>
      <div class="px-3 pt-4 pb-2">
        <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
        <nav class="space-y-1 text-sm" id="topnav"></nav>
      </div>
      <div class="mx-5 my-1 border-t border-line"></div>
      <p class="px-6 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Carrossel</p>
      <div class="flex-1 overflow-y-auto px-3 pb-4 space-y-2 text-sm" id="slide-strip"></div>
      <div class="px-3 pb-4">
        <button id="add-slide" class="w-full ctl-btn inline-flex items-center justify-center gap-1.5"><i data-lucide="plus" class="w-4 h-4"></i> Adicionar slide</button>
      </div>
    </aside>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0 flex flex-col">
      <header class="sticky top-0 z-30 lg-strong">
        <div class="px-3 sm:px-6 py-2 min-h-16 flex items-center gap-2 flex-wrap">
          <button id="hamburger" class="lg:hidden glass rounded-xl p-2 cursor-pointer text-white shrink-0" aria-label="Abrir menu" aria-expanded="false"><i data-lucide="menu" class="w-5 h-5"></i></button>
          <input id="proj-nome" class="bg-transparent border-b border-line text-white font-display font-semibold text-base sm:text-lg outline-none focus:border-brand-red px-1 py-0.5 w-32 sm:w-48" value="Novo carrossel" />
          <div class="flex items-center gap-1.5 ml-1 overflow-x-auto max-w-full">
            <span class="hidden sm:inline text-xs text-slate-500 shrink-0">preset:</span>
            <button class="preset-btn ctl-btn shrink-0" data-preset="yhwh">YHWH</button>
            <button class="preset-btn ctl-btn shrink-0" data-preset="jesus-king">Jesus King</button>
            <button class="preset-btn ctl-btn shrink-0" data-preset="folha-cana">Folha de Caná</button>
          </div>
          <div class="ml-auto flex items-center gap-2 shrink-0">
            <button id="export-png" class="ctl-btn inline-flex items-center gap-1.5"><i data-lucide="image" class="w-4 h-4"></i> <span class="hidden sm:inline">PNG do slide</span></button>
            <button id="export-zip" class="ctl-btn inline-flex items-center gap-1.5 bg-brand-red/20 text-brand-red border-brand-red/30"><i data-lucide="download" class="w-4 h-4"></i> <span class="hidden sm:inline">Baixar tudo (ZIP)</span></button>
            <button type="button" data-tema-btn class="glass inline-flex items-center justify-center rounded-xl p-2 min-h-11 min-w-11 cursor-pointer text-slate-300 hover:text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Alternar tema claro/escuro" title="Tema claro/escuro"><i data-lucide="moon" class="w-4 h-4"></i></button>
            <a href="api/logout.php" class="glass rounded-xl px-2.5 py-2 text-sm text-slate-300 hover:text-white" title="Sair"><i data-lucide="log-out" class="w-4 h-4"></i></a>
          </div>
        </div>
        <!-- strip de slides (mobile): horizontal, substitui a sidebar escondida -->
        <div id="slide-strip-m" class="lg:hidden flex gap-2 overflow-x-auto px-3 pb-2"></div>
      </header>

      <div class="flex-1 flex flex-col lg:flex-row min-h-0">
        <!-- canvas -->
        <div class="flex-1 min-w-0 min-h-[46vh] lg:min-h-0 overflow-auto grid place-items-center p-4 sm:p-6" id="stage">
          <div id="sheet-wrap" style="position:relative"></div>
        </div>
        <!-- painel de controles (empilha embaixo no mobile) -->
        <aside class="w-full lg:w-80 shrink-0 lg-strong border-t lg:border-t-0 lg:border-l border-line overflow-y-auto p-4 space-y-4" id="controls"></aside>
      </div>
      <p class="text-center text-[11px] text-slate-600 py-2">Editor de carrossel · design system Emaús · peça no corpo sempre foto real</p>
    </main>
  </div>

  <!-- ===== MENU MOBILE (drawer) ===== -->
  <div id="drawer" class="fixed inset-0 z-50 hidden lg:hidden" role="dialog" aria-modal="true" aria-label="Menu de navegação">
    <div id="drawer-backdrop" class="absolute inset-0 bg-black/50 backdrop-blur-sm"></div>
    <aside id="drawer-panel" class="lg-strong absolute left-0 top-0 h-full w-72 max-w-[82%] p-4 flex flex-col">
      <div class="flex items-center gap-3 mb-5">
        <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 min-w-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40 rounded-lg">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5 shrink-0">
          <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div class="leading-tight"><p class="font-display font-bold text-white">Emaús</p><p class="text-xs text-slate-400">Studio</p></div>
        </a>
        <button id="drawer-close" class="ml-auto glass rounded-lg p-2 cursor-pointer text-slate-300 hover:text-white" aria-label="Fechar menu"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
      <nav id="topnav-mobile" class="space-y-1 text-sm pr-1"></nav>
      <div class="my-3 border-t border-line"></div>
      <button id="add-slide-m" class="ctl-btn w-full inline-flex items-center justify-center gap-1.5"><i data-lucide="plus" class="w-4 h-4"></i> Adicionar slide</button>
    </aside>
  </div>

  <input type="file" id="img-input" accept="image/*" class="hidden" />
  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-studio.js"></script>
</body>
</html>
