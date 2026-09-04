<?php require __DIR__ . "/inc/guard.php"; $me = require_role("ficha"); ?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Ficha de Produção</title>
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
  <!-- a FOLHA da ficha (placa + overlay) vive em ficha-sheet.css, compartilhado com
       o painel.php (preview da ficha no Painel Geral). Aqui ficam só os controles do
       formulário e o @media print, que apenas SOBRESCREVE as regras da folha. -->
  <link rel="stylesheet" href="ficha-sheet.css" />
  <style>
    /* ====== controles do formulário (tema claro único — plano 154) ======
       Eram regras escuras na base com um `html.light` por cima. A variante deixou
       de existir, então o valor claro virou a base. Dois detalhes que precisavam
       de conserto de verdade, não só de prefixo removido:
         - `var(--line, …)`: `--line` NUNCA foi definido (o token do painel é
           `--hairline`), então o fallback escuro era o que valia sempre.
         - `.brand-btn.active` etc. pintavam `color:#fff` sobre um fundo
           levemente tingido — no claro isso é branco sobre quase-branco. */
    .lbl{ display:block; font-size:11px; font-weight:600; color:#6b7192; margin-bottom:2px; letter-spacing:.01em; }
    .inp{ width:100%; background:#fff; border:1px solid var(--hairline);
          border-radius:10px; padding:6px 9px; font-size:13px; color:#14122b; outline:none; transition:border-color .15s,background .15s; }
    .inp:focus{ border-color:#5b4be0; background:rgba(91,75,224,.04); }
    .chk{ display:inline-flex; align-items:center; gap:7px; font-size:13px; color:#14122b; cursor:pointer; user-select:none; }
    .chk input{ width:16px; height:16px; accent-color:#5b4be0; cursor:pointer; }
    #grade-form input{ width:46px; background:#fff; border:1px solid var(--hairline);
          border-radius:8px; padding:5px 2px; font-size:13px; color:#14122b; text-align:center; outline:none; }
    #grade-form input:focus{ border-color:#047857; }
    #grade-form td.total{ font-weight:700; color:#047857; }
    .saved-item{ display:flex; align-items:center; gap:8px; padding:8px 10px; border-radius:10px; cursor:pointer; color:#4a5170; }
    .saved-item:hover{ background:rgba(91,75,224,.07); color:#14122b; }
    .saved-item.active{ background:rgba(91,75,224,.12); color:#14122b; font-weight:600; }

    /* ====== botões de marca / modelo / prioridade + swatch de cor (formulário) ====== */
    .brand-btn.active, .prio-btn.active{ background:rgba(91,75,224,.12); color:#5b4be0; border-color:#5b4be0; font-weight:600; }
    .modelo-btn.active{ background:rgba(4,120,87,.12); color:#047857; border-color:#047857; font-weight:600; }
    .cor-swatch{ width:28px; height:28px; padding:0; border:1px solid var(--hairline);
      border-radius:50%; background:transparent; cursor:pointer; }
    .cor-swatch::-webkit-color-swatch-wrapper{ padding:0; }
    .cor-swatch::-webkit-color-swatch{ border:none; border-radius:50%; }
    .cor-swatch::-moz-color-swatch{ border:none; border-radius:50%; }

    /* Plano 263 — a folha na mesma tela. #preview-pane é sticky com a altura que sobra
       abaixo do header e rola por dentro; `.fit` limita a largura da folha ao que cabe
       na altura (altura = largura × 3508/2480 → largura = altura × 0,7069). Só a partir
       de lg: no telefone o painel empilha e rola com a página, como antes. */
    #print-root{ max-width:760px; margin:0 auto; }
    @media (min-width:1024px){
      #preview-pane{ position:sticky; top:calc(var(--hdr-h) + .75rem);
                     max-height:calc(100vh - var(--hdr-h) - 1.5rem); overflow-y:auto; }
      #preview-pane.fit #print-root{ max-width:min(760px, calc((100vh - var(--hdr-h) - 8rem) * 0.7069)); }
    }

    @media print{
      @page{ size:A4 portrait; margin:0; }
      html,body{ background:#fff !important; }
      *{ -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
      body *{ visibility:hidden !important; }
      #print-root, #print-root *{ visibility:visible !important; }
      /* O #print-root é position:absolute, e absolute se ancora no ancestral
         POSICIONADO mais próximo — não na página. O card que envolve a
         pré-visualização é .lg, que é position:relative (theme.css:37-38), então a
         folha começava 6,61 mm abaixo do topo. Uma folha de 297 mm que começa a
         6,61 mm não cabe na página 1, e o navegador empurrava o bloco INTEIRO para
         a página 2 — saía uma folha em branco na frente, toda vez.
         Na impressão esses cards são só embalagem (o conteúdo deles é no-print),
         então tirá-los do jogo devolve a página como bloco de contenção. */
      .lg, .lg-strong, .lg-solid, .card, .glass{ position:static !important; }
      #preview-pane{ position:static !important; max-height:none !important; overflow:visible !important; }
      #print-root{ position:absolute; left:0; top:0; margin:0; padding:0; width:210mm; max-width:none !important; }
      .ficha-sheet{ width:210mm; height:297mm; aspect-ratio:auto; border-radius:0; box-shadow:none; }
      .ov-img .ph{ display:none !important; }     /* sem moldura tracejada no PDF */
      .ov-cor.empty{ display:none !important; }   /* círculo de cor vazio não imprime */
      .no-print{ display:none !important; }
    }
  </style>
</head>
<body class="font-sans text-slate-200 antialiased">

  <div class="flex min-h-screen">
    <!-- ===== SIDEBAR ===== -->
    <aside class="hidden lg:flex w-64 shrink-0 flex-col lg-strong sticky top-0 h-screen no-print">
      <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 px-6 h-20 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5">
          <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div><p class="font-display font-bold text-white leading-tight">Emaús</p><p class="text-xs text-slate-400 leading-tight">Painel</p></div>
      </a>
      <div class="px-3 pt-4 pb-2">
        <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
        <nav class="space-y-1 text-sm" id="topnav"></nav>
      </div>
      <p class="px-6 pt-5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Fichas salvas</p>
      <nav class="flex-1 overflow-y-auto px-3 space-y-1 text-sm" id="saved-list"></nav>
      <div class="px-3 pb-4 pt-1">
        <button type="button" id="btn-all-fichas" class="all-fichas-btn w-full glass rounded-xl px-3 py-2 text-xs text-slate-300 hover:text-white flex items-center justify-center gap-1.5"><span class="all-fichas-label">Todas as fichas</span><i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button>
      </div>
    </aside>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <header class="sticky top-0 z-30 lg-strong no-print">
        <?php /* Plano 228: px-3/gap-1.5 no telefone. São 4 blocos numa barra de 348px —
                 cada 8px de folga aqui vale mais que a margem visual. */ ?>
        <div class="px-3 sm:px-8">
          <div class="flex items-center gap-1.5 sm:gap-3 h-16 lg:h-20">
            <button id="hamburger" class="lg:hidden glass rounded-xl p-2 cursor-pointer text-white shrink-0" aria-label="Abrir menu"><i data-lucide="menu" class="w-5 h-5"></i></button>
            <?php /* Plano 228: no telefone some o TÍTULO, não o bloco. Ele já vinha sendo
                     espremido a ZERO de largura ali — não estava sendo lido de qualquer
                     forma, só ocupava lugar na conta do flex. O `ficha-status` logo abaixo
                     continua visível: é ele que diz "Nova ficha" / "Salva" e some-lo tiraria
                     do operador o único aviso de que a ficha foi gravada.
                     O nome da tela segue no logo ao lado. */ ?>
            <div class="shrink-0">
              <?php /* 04/09: nada trunca mais. "Ficha de Produção" só a partir de xl; abaixo, "Ficha"
                       (a sidebar já diz "Ficha Técnica"). O status fica inteiro em toda largura. */ ?>
              <h1 class="font-display text-base sm:text-xl lg:text-2xl font-bold text-white leading-tight whitespace-nowrap hidden sm:block"><span class="xl:hidden">Ficha</span><span class="hidden xl:inline">Ficha de Produção</span></h1>
              <p class="text-xs text-slate-400 whitespace-nowrap" id="ficha-status">Nova ficha</p>
            </div>
            <?php /* Plano 228: `shrink-0` + padding menor no telefone. Sem shrink-0, o
                     seletor de modo era espremido pelos vizinhos e "Produção (32)"
                     quebrava em duas linhas dentro de um botão de 32px de altura. */ ?>
            <div class="glass inline-flex p-1 rounded-xl ml-1 sm:ml-4 shrink-0" role="tablist" aria-label="Modo">
              <button id="mode-ficha" class="mode-btn cursor-pointer px-2.5 sm:px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white whitespace-nowrap">Ficha</button>
              <?php /* "Prod." no telefone, "Produção" a partir de sm — economiza ~28px numa
                       barra que estava 23px acima do que cabia. O contador continua ao lado
                       nos dois casos: é ele que diz quantas fichas estão em produção. */ ?>
              <button id="mode-prod"  class="mode-btn cursor-pointer px-2.5 sm:px-3 py-1.5 text-sm rounded-lg text-slate-400 whitespace-nowrap"><span class="sm:hidden">Prod.</span><span class="hidden sm:inline">Produção</span> <span id="mode-prod-count" class="opacity-70"></span></button>
            </div>
            <div class="flex items-center gap-1.5 sm:gap-3 ml-auto shrink-0">
              <?php /* 04/09: no telefone as três ações vivem na barra fixa do rodapé (#acoes-m);
                       aqui só a partir de lg, com rótulo sempre. O "← Painel" saiu: logo, sidebar e
                       hambúrguer já levam para lá, e ele era o que espremia o título. */ ?>
              <button id="btn-new" class="hidden lg:inline-flex glass rounded-xl px-2.5 py-2 text-sm text-slate-300 hover:text-white items-center gap-1.5 shrink-0" title="Nova ficha"><i data-lucide="file-plus-2" class="w-4 h-4"></i><span>Nova</span></button>
              <button id="btn-save" class="hidden lg:inline-flex rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue items-center gap-1.5 shrink-0" title="Salvar ficha"><i data-lucide="save" class="w-4 h-4"></i><span>Salvar</span></button>
              <button id="btn-pdf" class="hidden lg:inline-flex rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-violet/90 hover:bg-brand-violet items-center gap-1.5 shrink-0" title="Exportar PDF"><i data-lucide="printer" class="w-4 h-4"></i><span>PDF</span></button>
              <div class="hidden sm:block"><?= user_chip($me) ?></div>
            </div>
          </div>
        </div>
      </header>

      <div id="ficha-pane" class="px-4 sm:px-6 pt-4 pb-24 lg:pb-4 grid grid-cols-1 lg:grid-cols-[300px_1fr] 2xl:grid-cols-[360px_1fr] gap-4 max-w-[1600px] mx-auto items-start">

        <!-- ===== FORMULÁRIO ===== -->
        <div class="space-y-3 no-print" id="form-pane">
          <!-- Plano 263: nove cards compactados em cinco sem mudar os seletores do JS. -->
          <div class="card rounded-2xl p-4 space-y-3">
            <h3 class="font-display font-bold text-white flex items-center gap-2"><i data-lucide="flag" class="w-4 h-4 text-brand-red"></i> Prioridade e marca</h3>
            <div>
              <span class="lbl">Prioridade</span>
              <div class="grid grid-cols-3 gap-1.5" id="prio-group">
                <button type="button" data-prio="1" class="prio-btn glass rounded-xl px-2 py-1.5 text-xs text-slate-300 hover:text-white">🔴 Urgente</button>
                <button type="button" data-prio="2" class="prio-btn glass rounded-xl px-2 py-1.5 text-xs text-slate-300 hover:text-white">🟠 Alta</button>
                <button type="button" data-prio="3" class="prio-btn glass rounded-xl px-2 py-1.5 text-xs text-slate-300 hover:text-white">⚪ Normal</button>
              </div>
              <span class="lbl mt-2">Marca</span>
              <div class="grid grid-cols-2 gap-1.5" id="brand-group">
                <button type="button" data-brand="emaus" class="brand-btn glass rounded-xl px-2 py-1.5 text-xs text-slate-300 hover:text-white">Emaús</button>
                <button type="button" data-brand="walk" class="brand-btn glass rounded-xl px-2 py-1.5 text-xs text-slate-300 hover:text-white">Walk</button>
              </div>
            </div>
          </div>

          <div class="card rounded-2xl p-4 space-y-3">
            <h3 class="font-display font-bold text-white flex items-center gap-2"><i data-lucide="tag" class="w-4 h-4 text-brand-blue"></i> Cabeçalho e produto</h3>
            <div class="grid grid-cols-2 gap-2">
              <label class="block col-span-2"><span class="lbl">Referência</span><input data-bind="ref" class="inp" placeholder="ex.: WK-0427" /></label>
              <label class="block col-span-2"><span class="lbl">Cliente</span><input data-bind="cliente" class="inp" /></label>
              <label class="block"><span class="lbl">Nome da camiseta</span><input data-bind="nome" class="inp" /></label>
              <label class="block"><span class="lbl">Data</span><input data-bind="data" type="date" class="inp" /></label>
              <label class="block"><span class="lbl">Modelagem</span>
                <input data-bind="modelagem" list="modelagem-opts" class="inp" placeholder="escolha ou digite" />
                <datalist id="modelagem-opts">
                  <option value="Oversized"></option>
                  <option value="Boxy sized"></option>
                  <option value="Street"></option>
                  <option value="Slim fit"></option>
                  <option value="Raglan"></option>
                  <option value="Plus size"></option>
                  <option value="Essentials (tech modal)"></option>
                </datalist>
              </label>
              <label class="block"><span class="lbl">Cor do tecido</span><input data-bind="cor_tecido" class="inp" /></label>
              <label class="block"><span class="lbl">Tipo de malha</span><input data-bind="tipo_malha" class="inp" /></label>
              <label class="block"><span class="lbl">Largura</span><input data-bind="largura" class="inp" /></label>
            </div>
          </div>

          <div class="card rounded-2xl p-4 space-y-3">
            <h3 class="font-display font-bold text-white flex items-center gap-2"><i data-lucide="bookmark" class="w-4 h-4 text-brand-amber"></i> Etiqueta e produção</h3>
            <div class="grid grid-cols-3 gap-1.5" id="etq-group">
              <label class="chk"><input type="checkbox" data-check="morder"><span>morder</span></label>
              <label class="chk"><input type="checkbox" data-check="tripinha"><span>tripinha</span></label>
              <label class="chk"><input type="checkbox" data-check="quadrada"><span>quadrada</span></label>
              <label class="chk"><input type="checkbox" data-check="branco"><span>branco</span></label>
              <label class="chk"><input type="checkbox" data-check="preto"><span>preto</span></label>
              <label class="chk"><input type="checkbox" data-check="cliente_etq"><span>cliente</span></label>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <label class="block"><span class="lbl">Data de entrega</span><input data-bind="data_entrega" type="date" class="inp" /></label>
              <!-- Plano 201: só a marca Walk tem data de envio. applyBrand() mostra/esconde. -->
              <label class="block hidden" id="envio-wrap"><span class="lbl">Data de envio</span><input data-bind="data_envio" type="date" class="inp" /></label>
            </div>
            <div class="flex gap-4 pt-1" id="proc-group">
              <label class="chk"><input type="checkbox" data-check="dtf"><span>DTF</span></label>
              <label class="chk"><input type="checkbox" data-check="fotolito"><span>FOTOLITO</span></label>
            </div>
          </div>

          <div class="card rounded-2xl p-4 space-y-3">
            <h3 title="O círculo é só referência visual (hexadecimal aproximado). O código da cor é o valor real da tinta." class="font-display font-bold text-white flex items-center gap-2"><i data-lucide="palette" class="w-4 h-4 text-brand-pink"></i> Cores e grade</h3>
            <div class="space-y-2" id="cores-group">
              <div class="flex items-center gap-2"><input type="color" data-cor-hex="0" class="cor-swatch" value="#ffffff" title="Escolher cor (hex aproximado)"><input data-cor-codigo="0" class="inp flex-1" placeholder="código da cor" /></div>
              <div class="flex items-center gap-2"><input type="color" data-cor-hex="1" class="cor-swatch" value="#ffffff" title="Escolher cor (hex aproximado)"><input data-cor-codigo="1" class="inp flex-1" placeholder="código da cor" /></div>
              <div class="flex items-center gap-2"><input type="color" data-cor-hex="2" class="cor-swatch" value="#ffffff" title="Escolher cor (hex aproximado)"><input data-cor-codigo="2" class="inp flex-1" placeholder="código da cor" /></div>
              <div class="flex items-center gap-2"><input type="color" data-cor-hex="3" class="cor-swatch" value="#ffffff" title="Escolher cor (hex aproximado)"><input data-cor-codigo="3" class="inp flex-1" placeholder="código da cor" /></div>
              <div class="flex items-center gap-2"><input type="color" data-cor-hex="4" class="cor-swatch" value="#ffffff" title="Escolher cor (hex aproximado)"><input data-cor-codigo="4" class="inp flex-1" placeholder="código da cor" /></div>
            </div>
            <div class="flex items-center justify-between gap-2">
              <h3 class="font-display font-bold text-white">Grade de tamanhos</h3>
              <div class="flex gap-1" id="modelo-group">
                <button type="button" data-modelo="adulto" class="modelo-btn glass rounded-lg px-2.5 py-1 text-xs text-slate-300 hover:text-white">Adulto</button>
                <button type="button" data-modelo="infantil" class="modelo-btn glass rounded-lg px-2.5 py-1 text-xs text-slate-300 hover:text-white">Infantil</button>
              </div>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-center text-sm" id="grade-form">
                <thead><tr class="text-slate-400"><th class="py-1 text-left pl-1">linha</th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="text-brand-green">total</th></tr></thead>
                <tbody>
                  <tr data-row="0"><td class="text-left pl-1 text-slate-400">1</td></tr>
                  <tr data-row="1"><td class="text-left pl-1 text-slate-400">2</td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="card rounded-2xl p-4 space-y-3">
            <h3 title="As duas imagens ficam do mesmo tamanho e só dentro do espaço branco da ficha." class="font-display font-bold text-white flex items-center gap-2"><i data-lucide="image" class="w-4 h-4 text-brand-blue"></i> Imagens (still frente / costas)</h3>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <button type="button" class="img-pick w-full glass rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:text-white flex items-center justify-center gap-2" data-pick="frente"><i data-lucide="upload" class="w-4 h-4"></i> Frente</button>
                <input type="file" accept="image/*" class="hidden" data-img="frente">
                <button type="button" class="hidden mt-1 text-xs text-brand-red hover:underline" data-clear="frente">remover frente</button>
              </div>
              <div>
                <button type="button" class="img-pick w-full glass rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:text-white flex items-center justify-center gap-2" data-pick="costas"><i data-lucide="upload" class="w-4 h-4"></i> Costas</button>
                <input type="file" accept="image/*" class="hidden" data-img="costas">
                <button type="button" class="hidden mt-1 text-xs text-brand-red hover:underline" data-clear="costas">remover costas</button>
              </div>
            </div>
          </div>
        </div>

        <!-- ===== PREVIEW A4 ===== -->
        <div class="min-w-0">
          <div id="preview-pane"><?php /* Largura cheia é o padrão (decisão do operador, 03/09); "Caber na tela" fica na escolha gravada. */ ?>
            <div class="flex items-center justify-between mb-3 no-print">
              <h3 class="font-display font-semibold text-white flex items-center gap-2"><i data-lucide="eye" class="w-4 h-4 text-brand-violet"></i> Pré-visualização</h3>
              <div class="flex items-center gap-2">
                <button type="button" id="btn-fit" class="glass rounded-lg px-2 py-1 text-[11px] text-slate-300 hover:text-white inline-flex items-center gap-1" title="Alternar entre caber na tela e largura cheia"><i data-lucide="minimize-2" class="w-3 h-3"></i><span id="btn-fit-label">Caber na tela</span></button>
                <span class="text-[11px] px-2.5 py-1 rounded-full bg-ink-600/80 text-slate-300 inline-flex items-center gap-1.5 border border-line"><i data-lucide="file" class="w-3 h-3"></i> A4 · 210 × 297 mm</span>
              </div>
            </div>
            <div class="lg rounded-2xl p-3 sm:p-4">
              <div id="print-root">
                <div class="ficha-sheet" id="sheet">
                  <img class="plate" src="assets/ficha_walk_2026v3_plate.png" alt="Ficha de produção Emaús/Walk" />
                  <!-- overlay (valores, X, imagens) é injetado por app-ficha.js -->
                </div>
              </div>
            </div>
            <p class="text-[11px] text-slate-500 mt-2 text-center no-print">Tudo que você preenche aparece aqui na hora · "Exportar PDF" gera a folha A4 idêntica.</p>
          </div>
        </div>
      </div>

      <!-- ===== PRODUÇÃO (acompanhamento por etapas) ===== -->
      <div id="prod-pane" class="hidden px-4 sm:px-8 pt-6 pb-24 lg:pb-6 max-w-[1100px] mx-auto space-y-3"></div>

      <?php /* 04/09: barra de ações do telefone, fixa no rodapé (altura do polegar). No desktop
               (lg+) as mesmas ações estão no header; os ids -m compartilham os handlers. */ ?>
      <div id="acoes-m" class="lg:hidden fixed bottom-0 inset-x-0 z-30 lg-strong no-print grid grid-cols-3 gap-2 px-3 pt-2" style="border-top:1px solid var(--hairline); padding-bottom:calc(.5rem + env(safe-area-inset-bottom))">
        <button type="button" id="btn-new-m" class="glass rounded-xl px-2 py-2.5 text-sm text-slate-300 hover:text-white inline-flex items-center justify-center gap-1.5"><i data-lucide="file-plus-2" class="w-4 h-4"></i>Nova ficha</button>
        <button type="button" id="btn-save-m" class="rounded-xl px-2 py-2.5 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue inline-flex items-center justify-center gap-1.5"><i data-lucide="save" class="w-4 h-4"></i>Salvar</button>
        <button type="button" id="btn-pdf-m" class="rounded-xl px-2 py-2.5 text-sm font-medium text-white bg-brand-violet/90 hover:bg-brand-violet inline-flex items-center justify-center gap-1.5"><i data-lucide="printer" class="w-4 h-4"></i>PDF</button>
      </div>
    </main>
  </div>

  <!-- drawer mobile -->
  <div id="drawer" class="fixed inset-0 z-50 hidden lg:hidden no-print" role="dialog" aria-modal="true">
    <div id="drawer-backdrop" class="absolute inset-0 bg-black/50 backdrop-blur-sm"></div>
    <aside id="drawer-panel" class="lg-strong absolute left-0 top-0 h-full w-72 max-w-[82%] p-4 flex flex-col">
      <div class="flex items-center gap-3 mb-5">
        <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 min-w-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40 rounded-lg">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5 shrink-0"><img src="assets/emaus-icon-white.png" class="brand-logo w-full h-full object-contain" /></div>
        <div class="leading-tight"><p class="font-display font-bold text-white">Emaús</p><p class="text-xs text-slate-400">Painel</p></div>
        </a>
        <button id="drawer-close" class="ml-auto glass rounded-lg p-2 cursor-pointer text-slate-300 hover:text-white"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
      <nav id="topnav-mobile" class="space-y-1 text-sm pr-1"></nav>
      <div class="my-2 border-t border-line"></div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Fichas salvas</p>
      <nav id="saved-list-m" class="flex-1 overflow-y-auto space-y-1 text-sm pr-1"></nav>
      <button type="button" id="btn-all-fichas-m" class="all-fichas-btn w-full mt-2 glass rounded-xl px-3 py-2 text-xs text-slate-300 hover:text-white flex items-center justify-center gap-1.5"><span class="all-fichas-label">Todas as fichas</span><i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button>
    </aside>
  </div>

  <!-- modal "todas as fichas" -->
  <div id="modal-fichas" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Todas as fichas">
    <div id="modal-fichas-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-lg p-6 space-y-4 max-h-[80vh] flex flex-col">
      <div class="flex items-center justify-between gap-3">
        <h3 class="font-display text-lg font-bold text-white">Todas as fichas</h3>
        <button type="button" id="modal-fichas-close" class="glass rounded-lg p-1.5 text-slate-300 hover:text-white"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <input id="modal-fichas-search" class="inp" placeholder="Buscar por cliente, nome ou referência..." />
      <div id="modal-fichas-list" class="flex-1 overflow-y-auto space-y-1 text-sm"></div>
    </div>
  </div>

  <!-- Plano 054: preview read-only da ficha (a partir do card de Produção) -->
  <div id="modal-peek" class="fixed inset-0 z-50 hidden grid place-items-center px-4 py-6 no-print" role="dialog" aria-modal="true" aria-label="Ficha">
    <div id="modal-peek-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[92vh] flex flex-col">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 id="modal-peek-title" class="font-display text-base font-bold text-white truncate">Ficha</h3>
          <p id="modal-peek-meta" class="text-[11px] text-slate-400 truncate"></p>
        </div>
        <button type="button" id="modal-peek-close" aria-label="Fechar" class="glass rounded-lg p-1.5 text-slate-300 hover:text-white shrink-0 cursor-pointer"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div id="modal-peek-sheet-wrap" class="overflow-y-auto transition-opacity">
        <div class="ficha-sheet" id="pk-sheet">
          <img class="plate" src="assets/ficha_walk_2026v3_plate.png" alt="Ficha de produção" />
        </div>
      </div>
    </div>
  </div>

  <!-- Plano 054: editar etapa (data + observação) -->
  <div id="modal-etapa" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Editar etapa">
    <div id="modal-etapa-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-sm p-6 space-y-4">
      <div class="flex items-center justify-between gap-3">
        <h3 id="modal-etapa-title" class="font-display text-lg font-bold text-white">Etapa</h3>
        <button type="button" id="modal-etapa-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <div id="modal-etapa-datewrap">
        <label class="lbl" for="modal-etapa-date">Data em que foi concluída</label>
        <input type="date" id="modal-etapa-date" class="inp" />
      </div>
      <p id="modal-etapa-hint" class="text-[11px] text-slate-500"></p>
      <div>
        <label class="lbl" for="modal-etapa-obs">Observação</label>
        <textarea id="modal-etapa-obs" rows="3" maxlength="500" class="inp" style="resize:none" placeholder="Ex.: faltou linha preta, cliente pediu ajuste na estamparia…"></textarea>
      </div>
      <div class="flex items-center justify-end gap-2">
        <button type="button" id="modal-etapa-cancel" class="glass rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white cursor-pointer">Cancelar</button>
        <button type="button" id="modal-etapa-save" class="rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue cursor-pointer">Salvar</button>
      </div>
    </div>
  </div>

  <!-- Plano 210: marcar etapa pronta abre esta caixa (meta × já feito), pré-preenchida
       com a meta — confirmar sem mexer = fez o que a ficha pede. Só para PODE_AJUSTAR. -->
  <div id="modal-concluir" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Concluir etapa">
    <div id="modal-concluir-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-sm p-6 space-y-4">
      <div class="flex items-center justify-between gap-3">
        <h3 id="modal-concluir-title" class="font-display text-lg font-bold text-white">Concluir etapa</h3>
        <button type="button" id="modal-concluir-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <p id="modal-concluir-hint" class="text-[11px] text-slate-500"></p>
      <div>
        <label class="lbl" for="modal-concluir-qtd">Quantidade feita</label>
        <input type="number" min="0" step="1" id="modal-concluir-qtd" class="inp" />
        <p class="text-[11px] text-slate-500 mt-1">Deixe como está se você concluiu o que a ficha pede.</p>
      </div>
      <p id="modal-concluir-msg" class="hidden text-sm"></p>
      <div class="flex items-center justify-end gap-2">
        <button type="button" id="modal-concluir-cancel" class="glass rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white cursor-pointer">Cancelar</button>
        <button type="button" id="modal-concluir-ok" class="rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue cursor-pointer">Confirmar</button>
      </div>
    </div>
  </div>

  <!-- editor manual de quantidade (só admin/analítico) -->
  <div id="modal-ajuste" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Ajustar quantidade">
    <div id="modal-ajuste-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <?php /* Plano 228 — `max-h-[85vh] overflow-y-auto`. Era o ÚNICO modal do painel sem
             esse invólucro (modal-fichas e modal-peek já tinham max-h-[80vh]/[92vh]).
             O grid é dinâmico: grade infantil dá 8 tamanhos + o balde "Total (QR)" = 9
             linhas, e o modal chega a 747px de altura. Medido num iPhone SE (375x667):
             "Salvar ajuste" ficava 54px FORA da tela, e como o modal é `fixed inset-0`,
             rolar a página não o traz de volta — o botão ficava inalcançável.
             É o modal do ajuste manual de quantidade, o mesmo caminho que este plano
             fez avançar a etapa no Kanban: sem isto, o operador de telefone chega até
             o número certo e não consegue salvar. */ ?>
    <div class="lg-strong relative rounded-2xl w-full max-w-md p-6 space-y-4 max-h-[85vh] overflow-y-auto">
      <div class="flex items-center justify-between gap-3">
        <h3 id="modal-ajuste-title" class="font-display text-lg font-bold text-white">Ajustar quantidade</h3>
        <button type="button" id="modal-ajuste-close" aria-label="Fechar" class="glass rounded-lg p-2.5 text-slate-300 hover:text-white cursor-pointer"><i data-lucide="x" class="w-5 h-5"></i></button>
      </div>
      <p class="text-[11px] text-slate-500">Escreva o total que cada tamanho passa a ter. Fica registrado quem alterou. Nunca abaixo de 0.</p>
      <div>
        <label class="lbl" for="modal-ajuste-etapa">Etapa</label>
        <select id="modal-ajuste-etapa" class="inp"></select>
      </div>
      <div id="modal-ajuste-grid" class="space-y-1.5"></div>
      <div>
        <label class="lbl" for="modal-ajuste-obs">Motivo (fica no registro)</label>
        <input type="text" id="modal-ajuste-obs" maxlength="200" class="inp" placeholder="Ex.: recontagem, peça perdida, erro de apontamento…" />
      </div>
      <p id="modal-ajuste-msg" class="hidden text-sm"></p>
      <div class="flex items-center justify-end gap-2">
        <button type="button" id="modal-ajuste-cancel" class="glass rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white cursor-pointer">Cancelar</button>
        <button type="button" id="modal-ajuste-save" class="rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue cursor-pointer">Salvar ajuste</button>
      </div>
    </div>
  </div>

  <!-- Plano 106: aviso de ficha não salva ao trocar/criar ficha -->
  <div id="modal-leave" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Ficha não salva">
    <div id="modal-leave-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-sm p-6 space-y-4">
      <div class="flex items-center gap-2">
        <i data-lucide="alert-triangle" class="w-5 h-5 text-brand-amber"></i>
        <h3 class="font-display text-lg font-bold text-white">Ficha não salva</h3>
      </div>
      <p class="text-sm text-slate-400">Você tem alterações não salvas nesta ficha. Se sair, elas se perdem.</p>
      <div class="flex flex-col gap-2">
        <button type="button" id="modal-leave-save" class="rounded-xl px-3 py-2.5 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue cursor-pointer">Salvar e continuar</button>
        <button type="button" id="modal-leave-discard" class="glass rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:text-white cursor-pointer">Sair sem salvar</button>
        <button type="button" id="modal-leave-cancel" class="rounded-xl px-3 py-2.5 text-sm text-slate-400 hover:text-white cursor-pointer">Cancelar</button>
      </div>
    </div>
  </div>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4 no-print"></div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-ficha.js"></script>
</body>
</html>
