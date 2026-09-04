<?php require __DIR__ . "/inc/guard.php"; $me = require_role("organico"); ?>
<!DOCTYPE html>
<html lang="pt-BR">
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

  <div class="flex min-h-screen">

    <?php shell_sidebar($me, 'Analytics', <<<'HTML'
      <div class="mx-5 my-1 border-t border-line"></div>
      <p class="px-6 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
      <nav class="flex-1 overflow-y-auto px-3 pb-4 space-y-1 text-sm" id="nav"></nav>
HTML
); ?>

    <!-- ===== MAIN ===== -->
    <main class="flex-1 min-w-0">
      <?php shell_header($me, [
        'sub' => 'Analytics',
        'title' => 'Visão de Performance',
        'subtitle' => 'Carregando…',
        'subtitle_id' => 'updated-at',
      ]); ?>

      <div class="px-5 sm:px-8 py-6 space-y-12 max-w-[1400px] mx-auto" id="content">
        <!-- Sections injected/queried by app.js -->

        <!-- 1. VISÃO GERAL -->
        <section id="sec-overview" class="scroll-mt-24 space-y-4">
          <!-- Plano 156: a identidade da CONTA ANALISADA mora dentro da página que a
               analisa. O topo direito passou a ser de quem está LOGADO (user_chip). -->
          <div class="flex items-center gap-3">
            <div class="grid place-items-center w-11 h-11 rounded-xl bg-ink-700 border border-line p-1.5 shrink-0">
              <img id="acc-pic" alt="Foto do perfil da conta" class="brand-logo w-full h-full object-contain" />
            </div>
            <div class="leading-tight">
              <p class="text-base font-semibold text-white" id="acc-name">@coletivo_emaus</p>
              <p class="text-[12px] text-slate-400 tnum" id="acc-followers">—</p>
            </div>
          </div>
          <div class="card rounded-2xl p-4">
            <div class="flex items-center gap-2 mb-2.5">
              <i data-lucide="calendar" class="w-4 h-4 text-brand-blue"></i>
              <h3 class="font-display font-semibold text-white text-sm">Período</h3>
            </div>
            <div id="periodo"></div>
          </div>
          <div class="flex items-center gap-2">
            <i data-lucide="layout-dashboard" class="w-5 h-5 text-brand-blue"></i>
            <h2 class="font-display text-lg font-semibold text-white">1 · Visão geral do período</h2>
          </div>
          <p id="org-range-note" class="text-[12px] text-brand-amber"></p>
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

        <!-- 10. ROTEIROS — oculta no plano 158; ver a nota em app-organico.js -->

        <footer class="pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line">
          <p id="gaps-note" class="max-w-3xl mx-auto leading-relaxed"></p>
          <p class="mt-3">Dados orgânicos via Instagram Graph API · @coletivo_emaus · atualização diária automática</p>
          <p class="mt-3">criado por <a href="https://instagram.com/byloponte" target="_blank" rel="noopener noreferrer" class="text-brand-blue hover:text-brand-violet transition-colors cursor-pointer font-semibold focus:outline-none focus:ring-2 focus:ring-brand-blue/50 rounded">loponte</a></p>
        </footer>
      </div>
    </main>
  </div>

  <?php shell_drawer($me, 'Analytics', <<<'HTML'
      <div class="my-2 border-t border-line"></div>
      <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
      <nav id="nav-mobile" class="flex-1 overflow-y-auto space-y-1 text-sm pr-1"></nav>
      <p class="text-[11px] text-slate-500 mt-3" id="updated-at-m"></p>
HTML
); ?>

  <div id="error-banner" class="hidden fixed inset-x-0 top-0 z-50 bg-brand-red/90 text-white text-sm text-center py-2 px-4"></div>

  <?php nav_script($me); ?>
  <script src="app-shared.js"></script>
  <script src="app-organico.js"></script>
</body>
</html>
