<?php require __DIR__ . "/inc/guard.php"; $me = require_role("organico"); ?>
<!DOCTYPE html>
<html lang="pt-BR" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Emaús · Analytics do Instagram</title>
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
  <!-- Aurora animada (fundo que o Liquid Glass refrata) -->
  <div id="aurora" aria-hidden="true">
    <span class="aur-a"></span><span class="aur-b"></span><span class="aur-c"></span><span class="aur-d"></span>
  </div>
  <div id="stars" aria-hidden="true"></div>

  <div class="flex min-h-screen">

    <!-- ===== SIDEBAR ===== -->
    <aside class="hidden lg:flex w-64 shrink-0 flex-col lg-strong sticky top-0 h-screen">
      <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="flex items-center gap-3 px-6 h-20 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5">
          <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div>
          <p class="font-display font-bold text-white leading-tight">Emaús</p>
          <p class="text-xs text-slate-400 leading-tight">Analytics</p>
        </div>
      </a>
      <div class="px-3 pt-4 pb-2">
        <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
        <nav class="space-y-1 text-sm" id="topnav"></nav>
      </div>
      <div class="mx-5 my-1 border-t border-line"></div>
      <p class="px-6 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
      <nav class="flex-1 overflow-y-auto px-3 pb-4 space-y-1 text-sm" id="nav"></nav>
    </aside>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <!-- Topbar -->
      <header class="sticky top-0 z-30 lg-strong">
        <div class="px-4 sm:px-8">
          <!-- linha 1 -->
          <div class="flex items-center gap-2 sm:gap-3 h-16 lg:h-20">
            <!-- mobile: hambúrguer -->
            <button id="hamburger" class="lg:hidden glass rounded-xl p-2 cursor-pointer text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Abrir menu" aria-expanded="false">
              <i data-lucide="menu" class="w-5 h-5"></i>
            </button>
            <!-- mobile: marca -->
            <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início" class="lg:hidden flex items-center gap-2 min-w-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
              <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-7 h-7 object-contain shrink-0" />
              <div class="leading-tight min-w-0">
                <p class="font-display font-bold text-white text-sm leading-tight truncate">Emaús</p>
                <p class="text-[10px] text-slate-400 leading-tight">Analytics</p>
              </div>
            </a>
            <!-- desktop: título -->
            <div class="min-w-0 hidden lg:block">
              <h1 class="font-display text-2xl font-bold text-white">Visão de Performance</h1>
              <p class="text-xs text-slate-400" id="updated-at">Carregando…</p>
            </div>
            <div class="flex items-center gap-2 sm:gap-3 ml-auto shrink-0">
              <!-- period selector (desktop) -->
              <div class="hidden lg:inline-flex glass rounded-xl p-1 shrink-0" role="tablist" aria-label="Período">
                <button data-window="7d"  class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">7d</button>
                <button data-window="14d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">14d</button>
                <button data-window="30d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">30d</button>
                <button data-window="60d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">60d</button>
                <button data-window="90d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">90d</button>
              </div>
              <!-- account chip (telas grandes) -->
              <a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início"
                 class="hidden xl:flex items-center gap-2.5 glass rounded-xl pl-2 pr-3 py-1.5 hover:ring-2 hover:ring-brand-blue/30 transition-shadow focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
                <img id="acc-pic" alt="Foto do perfil" class="w-8 h-8 rounded-lg object-cover bg-ink-500" />
                <div class="leading-tight">
                  <p class="text-sm font-semibold text-white" id="acc-name">@coletivo_emaus</p>
                  <p class="text-[11px] text-slate-400 tnum" id="acc-followers">—</p>
                </div>
              </a>
              <!-- toggle tema -->
              <button id="theme-toggle" class="glass rounded-xl p-2 cursor-pointer text-slate-300 hover:text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Alternar tema claro/escuro" title="Tema claro/escuro">
                <span id="theme-icon-wrap"><i data-lucide="sun" class="w-5 h-5"></i></span>
              </button>
              <!-- logout -->
              <a href="api/logout.php" id="logout-btn"
                 class="glass inline-flex items-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-2 text-sm text-slate-300 hover:text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-red/40"
                 title="Encerrar sessão">
                <i data-lucide="log-out" class="w-4 h-4"></i>
                <span class="hidden md:inline">Sair</span>
              </a>
            </div>
          </div>
          <!-- linha 2 (mobile): seletor de período full-width -->
          <div class="lg:hidden pb-3">
            <div class="glass flex w-full p-1 rounded-xl" role="tablist" aria-label="Período">
              <button data-window="7d"  class="period-btn flex-1 text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">7d</button>
              <button data-window="14d" class="period-btn flex-1 text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">14d</button>
              <button data-window="30d" class="period-btn flex-1 text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">30d</button>
              <button data-window="60d" class="period-btn flex-1 text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">60d</button>
              <button data-window="90d" class="period-btn flex-1 text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">90d</button>
            </div>
          </div>
        </div>
      </header>

      <div class="px-5 sm:px-8 py-6 space-y-12 max-w-[1400px] mx-auto" id="content">
        <!-- Sections injected/queried by app.js -->

        <!-- 1. VISÃO GERAL -->
        <section id="sec-overview" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="layout-dashboard" class="w-5 h-5 text-brand-blue"></i>
            <h2 class="font-display text-lg font-semibold text-white">1 · Visão geral do período</h2>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-sm">
            <span class="text-slate-400">ou intervalo:</span>
            <input id="org-de" type="date" class="bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue">
            <span class="text-slate-500">→</span>
            <input id="org-ate" type="date" class="bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue">
            <button id="org-range-apply" class="cursor-pointer px-3 py-1.5 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25">Aplicar</button>
            <button id="org-range-clear" class="cursor-pointer px-3 py-1.5 rounded-lg bg-ink-700/60 text-slate-300 hover:text-white hidden">Limpar</button>
            <span id="org-range-note" class="text-xs text-brand-amber"></span>
          </div>
          <div class="grid grid-cols-2 xl:grid-cols-4 gap-4" id="kpi-cards"></div>
          <div class="card rounded-2xl p-5">
            <div class="flex items-center justify-between mb-4">
              <h3 class="font-medium text-white">Evolução de alcance e views por dia</h3>
              <span class="text-xs text-slate-400">agregado por dia no período</span>
            </div>
            <div class="h-64"><canvas id="chart-overview"></canvas></div>
          </div>
        </section>

        <!-- 2. CRESCIMENTO -->
        <section id="sec-growth" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="trending-up" class="w-5 h-5 text-brand-green"></i>
            <h2 class="font-display text-lg font-semibold text-white">2 · Métricas de crescimento</h2>
          </div>
          <div class="grid lg:grid-cols-3 gap-4">
            <div class="card rounded-2xl p-5 lg:col-span-2">
              <div class="flex items-center justify-between mb-1">
                <h3 class="font-medium text-white">Evolução de seguidores</h3>
                <span class="text-xs text-slate-400" id="growth-since"></span>
              </div>
              <p class="text-xs text-amber-400/80 mb-3 flex items-center gap-1.5" id="growth-note"></p>
              <div class="h-56"><canvas id="chart-growth"></canvas></div>
            </div>
            <div class="space-y-4" id="growth-kpis"></div>
          </div>
          <div class="grid lg:grid-cols-3 gap-4">
            <div class="card rounded-2xl p-5">
              <h3 class="font-medium text-white mb-4">Faixa etária</h3>
              <div class="h-56"><canvas id="chart-age"></canvas></div>
            </div>
            <div class="card rounded-2xl p-5">
              <h3 class="font-medium text-white mb-4">Gênero</h3>
              <div class="h-56"><canvas id="chart-gender"></canvas></div>
            </div>
            <div class="card rounded-2xl p-5">
              <h3 class="font-medium text-white mb-4">Top cidades</h3>
              <div class="h-56"><canvas id="chart-city"></canvas></div>
            </div>
          </div>
        </section>

        <!-- 3. ENGAJAMENTO -->
        <section id="sec-engagement" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="heart-handshake" class="w-5 h-5 text-brand-pink"></i>
            <h2 class="font-display text-lg font-semibold text-white">3 · Performance de engajamento</h2>
          </div>
          <div class="grid lg:grid-cols-2 gap-4">
            <div class="card rounded-2xl p-5">
              <h3 class="font-medium text-white mb-4">Taxa de engajamento por formato</h3>
              <div class="h-64"><canvas id="chart-fmt-eng"></canvas></div>
            </div>
            <div class="card rounded-2xl p-5">
              <div class="flex items-center justify-between mb-4">
                <h3 class="font-medium text-white">Evolução do engajamento por dia</h3>
                <span class="text-xs text-slate-400" id="eng-bench"></span>
              </div>
              <div class="h-64"><canvas id="chart-eng-trend"></canvas></div>
            </div>
          </div>
        </section>

        <!-- 4. TOP CONTEÚDOS -->
        <section id="sec-top" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="trophy" class="w-5 h-5 text-brand-amber"></i>
            <h2 class="font-display text-lg font-semibold text-white">4 · Top conteúdos</h2>
          </div>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div class="min-w-0">
              <h3 class="text-sm font-semibold text-slate-300 mb-3 flex items-center gap-2"><i data-lucide="eye" class="w-4 h-4 text-brand-blue"></i> Maior alcance</h3>
              <div class="space-y-3" id="top-reach"></div>
            </div>
            <div class="min-w-0">
              <h3 class="text-sm font-semibold text-slate-300 mb-3 flex items-center gap-2"><i data-lucide="flame" class="w-4 h-4 text-brand-pink"></i> Maior engajamento</h3>
              <div class="space-y-3" id="top-eng"></div>
            </div>
          </div>
        </section>

        <!-- 5. BAIXO DESEMPENHO -->
        <section id="sec-low" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="trending-down" class="w-5 h-5 text-brand-red"></i>
            <h2 class="font-display text-lg font-semibold text-white">5 · Conteúdos de baixo desempenho</h2>
          </div>
          <div class="card rounded-2xl p-5 border-brand-red/20">
            <h3 class="font-medium text-white mb-2">Padrões em comum</h3>
            <ul class="space-y-2 text-sm text-slate-300" id="low-patterns"></ul>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3" id="low-items"></div>
        </section>

        <!-- 6. RETENÇÃO DE VÍDEO -->
        <section id="sec-retention" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="video" class="w-5 h-5 text-brand-amber"></i>
            <h2 class="font-display text-lg font-semibold text-white">6 · Retenção de vídeo — parar o scroll</h2>
            <span class="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-ink-600 text-slate-400" id="ret-ai-badge">IA · 30d</span>
          </div>
          <p class="text-sm text-slate-400 max-w-3xl">O Instagram não expõe a curva de retenção por segundo no orgânico — usamos o <b>tempo médio assistido</b> (dado real) como o "segundo médio em que as pessoas largam", comparado à média da conta. O <i>porquê</i> e as sugestões são <b>inferência da IA</b> a partir dos nossos próprios vídeos.</p>
          <h3 class="text-sm font-medium text-white flex items-center gap-2"><i data-lucide="trending-down" class="w-4 h-4 text-brand-red"></i> Vídeos que menos seguram (menor tempo médio, views e engajamento)</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3" id="ret-items"></div>
          <div class="grid lg:grid-cols-2 gap-4">
            <div class="card rounded-2xl p-5 border-brand-red/20">
              <h3 class="font-medium text-brand-red mb-3 flex items-center gap-2"><i data-lucide="circle-help" class="w-4 h-4"></i> Por que pulam <span class="text-[11px] font-normal text-slate-500">(hipótese da IA)</span></h3>
              <ul class="space-y-2 text-sm text-slate-300" id="ret-why"></ul>
            </div>
            <div class="card rounded-2xl p-5 border-brand-green/20">
              <h3 class="font-medium text-brand-green mb-3 flex items-center gap-2"><i data-lucide="lightbulb" class="w-4 h-4"></i> Como prender mais <span class="text-[11px] font-normal text-slate-500">(próximos vídeos)</span></h3>
              <ul class="space-y-2 text-sm text-slate-300" id="ret-tips"></ul>
            </div>
          </div>
          <div class="card rounded-2xl p-5 bg-gradient-to-r from-brand-amber/10 to-transparent border-brand-amber/20">
            <h3 class="text-sm font-semibold text-brand-amber mb-1">O padrão que segura (nos nossos vídeos)</h3>
            <p class="text-slate-200" id="ret-winner"></p>
          </div>
        </section>

        <!-- 7. FORMATOS E HORÁRIOS -->
        <section id="sec-timing" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="calendar-clock" class="w-5 h-5 text-brand-cyan"></i>
            <h2 class="font-display text-lg font-semibold text-white">7 · Formatos e horários</h2>
          </div>
          <div class="grid lg:grid-cols-5 gap-4">
            <div class="card rounded-2xl p-5 lg:col-span-2">
              <h3 class="font-medium text-white mb-4">Alcance médio por formato</h3>
              <div class="h-64"><canvas id="chart-fmt-reach"></canvas></div>
            </div>
            <div class="card rounded-2xl p-5 lg:col-span-3">
              <div class="flex items-center justify-between mb-4">
                <h3 class="font-medium text-white">Mapa de calor · dia × hora</h3>
                <span class="text-xs text-slate-400" id="best-time"></span>
              </div>
              <div id="heatmap" class="overflow-x-auto"></div>
            </div>
          </div>
        </section>

        <!-- 8. DIAGNÓSTICO -->
        <section id="sec-diagnosis" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="stethoscope" class="w-5 h-5 text-brand-violet"></i>
            <h2 class="font-display text-lg font-semibold text-white">8 · Diagnóstico geral</h2>
            <span class="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-ink-600 text-slate-400" id="ai-badge">IA</span>
          </div>
          <div class="grid lg:grid-cols-2 gap-4">
            <div class="card rounded-2xl p-5 border-brand-green/20">
              <h3 class="font-medium text-brand-green mb-3 flex items-center gap-2"><i data-lucide="circle-check" class="w-4 h-4"></i> O que está funcionando</h3>
              <ul class="space-y-2 text-sm text-slate-300" id="diag-working"></ul>
            </div>
            <div class="card rounded-2xl p-5 border-brand-red/20">
              <h3 class="font-medium text-brand-red mb-3 flex items-center gap-2"><i data-lucide="circle-alert" class="w-4 h-4"></i> O que está travando</h3>
              <ul class="space-y-2 text-sm text-slate-300" id="diag-blocking"></ul>
            </div>
          </div>
          <div class="card rounded-2xl p-5 bg-gradient-to-r from-brand-violet/10 to-transparent border-brand-violet/20">
            <h3 class="text-sm font-semibold text-brand-violet mb-1">Maior gap entre potencial e resultado</h3>
            <p class="text-slate-200" id="diag-gap"></p>
          </div>
        </section>

        <!-- 9. RECOMENDAÇÕES -->
        <section id="sec-recs" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="list-checks" class="w-5 h-5 text-brand-amber"></i>
            <h2 class="font-display text-lg font-semibold text-white">9 · Recomendações prioritárias</h2>
          </div>
          <div class="space-y-3" id="recs"></div>
        </section>

        <!-- 10. ROTEIROS -->
        <section id="sec-scripts" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="clapperboard" class="w-5 h-5 text-brand-cyan"></i>
            <h2 class="font-display text-lg font-semibold text-white">10 · Roteiros — no padrão dos melhores vídeos de mensagem</h2>
          </div>
          <div class="space-y-5" id="scripts"></div>
        </section>

        <footer class="pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line">
          <p id="gaps-note" class="max-w-3xl mx-auto leading-relaxed"></p>
          <p class="mt-3">Dados orgânicos via Instagram Graph API · @coletivo_emaus · atualização diária automática</p>
          <p class="mt-3">criado por <a href="https://instagram.com/byloponte" target="_blank" rel="noopener noreferrer" class="text-brand-blue hover:text-brand-violet transition-colors cursor-pointer font-semibold focus:outline-none focus:ring-2 focus:ring-brand-blue/50 rounded">loponte</a></p>
        </footer>
      </div>
    </main>
  </div>

  <!-- ===== MENU MOBILE (drawer) ===== -->
  <div id="drawer" class="fixed inset-0 z-50 hidden lg:hidden" role="dialog" aria-modal="true" aria-label="Menu de navegação">
    <div id="drawer-backdrop" class="absolute inset-0 bg-black/50 backdrop-blur-sm"></div>
    <aside id="drawer-panel" class="lg-strong absolute left-0 top-0 h-full w-72 max-w-[82%] p-4 flex flex-col">
      <div class="flex items-center gap-3 mb-5">
        <div class="grid place-items-center w-10 h-10 rounded-xl bg-ink-700 border border-line p-1.5 shrink-0">
          <img src="assets/emaus-icon-white.png" alt="Logo Coletivo Emaús" class="brand-logo w-full h-full object-contain" />
        </div>
        <div class="leading-tight">
          <p class="font-display font-bold text-white">Emaús</p>
          <p class="text-xs text-slate-400">Analytics</p>
        </div>
        <button id="drawer-close" class="ml-auto glass rounded-lg p-2 cursor-pointer text-slate-300 hover:text-white" aria-label="Fechar menu">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
      <nav id="topnav-mobile" class="space-y-1 text-sm pr-1"></nav>
      <div class="my-2 border-t border-line"></div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
      <nav id="nav-mobile" class="flex-1 overflow-y-auto space-y-1 text-sm pr-1"></nav>
      <p class="text-[11px] text-slate-500 mt-3" id="updated-at-m"></p>
    </aside>
  </div>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-organico.js"></script>
</body>
</html>
