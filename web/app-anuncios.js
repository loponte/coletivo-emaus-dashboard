/* app-anuncios.js — página Anúncios (Meta Ads).
   Depende de app-shared.js. Lê data/ads.json.
   Seções: (1) visão geral · (2) performance por campanha · (3) público-alvo ·
   (4) sugestão de anúncio (IA, cruzando orgânico + produto da Loja). */

const ADS_NAV = [
  ['sec-ads-overview', 'Visão geral', 'layout-dashboard'],
  ['sec-ads-perf', 'Performance', 'bar-chart-3'],
  ['sec-ads-audience', 'Público-alvo', 'users'],
  ['sec-ads-suggestion', 'Sugestão de anúncio', 'sparkles'],
];

const ADS_IMP = { alto: C.red, 'médio': C.amber, baixo: C.slate };
let ADS = null;

async function boot() {
  buildTopNav('anuncios');
  bindShellControls();
  applyTheme(currentTheme(), false);
  window.__rerender = () => { if (ADS && ADS.status === 'ok') render(); };
  loadIdentity();
  try {
    const res = await fetch('data/ads.json', { cache: 'no-store' });
    if (res.ok) ADS = await res.json();
  } catch (_) { /* sem arquivo ainda */ }

  if (!ADS || ADS.status !== 'ok') {
    renderAwaiting();
  } else {
    buildSectionNav(ADS_NAV);
    scaffold();
    render();
    setupSpy();
  }
  lucide.createIcons();
}

function renderAwaiting() {
  const reason = ADS && ADS.reason ? ADS.reason : null;
  $('content').innerHTML = awaitingCard({
    icon: 'megaphone',
    title: 'Anúncios — aguardando a conta de anúncios do Emaús',
    message: 'Para ver gasto, ROAS, CTR, público-alvo e gerar sugestões de anúncio com IA, '
      + 'preciso de acesso à <b>conta de anúncios do @coletivo_emaus</b> (Ad Account <code>act_…</code>). '
      + 'As contas hoje conectadas não têm campanhas. O token do Instagram orgânico não serve aqui.',
    hint: reason ? ('Detalhe técnico: ' + reason)
      : 'Assim que a conta certa for conectada (ou um System User token ads_read for cadastrado), esta página passa a atualizar sozinha todo dia.',
  });
  if ($('updated-at')) $('updated-at').textContent = 'Aguardando conta de anúncios';
}

function scaffold() {
  const period = ADS.period ? ` · ${ADS.period}` : '';
  $('content').innerHTML = `
    <section id="sec-ads-overview" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="layout-dashboard" class="w-5 h-5 text-brand-blue"></i>
        <h2 class="font-display text-lg font-semibold text-white">1 · Visão geral${period}</h2></div>
      <div class="grid grid-cols-2 xl:grid-cols-4 gap-4" id="ads-kpis"></div>
      <div class="card rounded-2xl p-5">
        <div class="flex items-center justify-between mb-4">
          <h3 class="font-medium text-white">Evolução de gasto e CTR</h3>
          <span class="text-xs text-slate-400">por dia no período</span></div>
        <div class="h-64"><canvas id="chart-ads-trend"></canvas></div>
      </div>
    </section>

    <section id="sec-ads-perf" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="bar-chart-3" class="w-5 h-5 text-brand-violet"></i>
        <h2 class="font-display text-lg font-semibold text-white">2 · Performance por campanha</h2></div>
      <div class="card rounded-2xl p-5 overflow-x-auto"><div id="ads-campaigns"></div></div>
    </section>

    <section id="sec-ads-audience" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="users" class="w-5 h-5 text-brand-cyan"></i>
        <h2 class="font-display text-lg font-semibold text-white">3 · Público-alvo</h2></div>
      <div class="grid lg:grid-cols-3 gap-4">
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-4">Faixa etária</h3><div class="h-56"><canvas id="chart-ads-age"></canvas></div></div>
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-4">Gênero</h3><div class="h-56"><canvas id="chart-ads-gender"></canvas></div></div>
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-4">Posicionamento</h3><div class="h-56"><canvas id="chart-ads-placement"></canvas></div></div>
      </div>
    </section>

    <section id="sec-ads-suggestion" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="sparkles" class="w-5 h-5 text-brand-amber"></i>
        <h2 class="font-display text-lg font-semibold text-white">4 · O que melhorar + sugestão de anúncio</h2>
        <span class="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-ink-600 text-slate-400" id="ads-ai-badge">IA</span></div>
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="card rounded-2xl p-5 border-brand-green/20"><h3 class="font-medium text-brand-green mb-3 flex items-center gap-2"><i data-lucide="circle-check" class="w-4 h-4"></i> Funcionando</h3><ul class="space-y-2 text-sm text-slate-300" id="ads-diag-ok"></ul></div>
        <div class="card rounded-2xl p-5 border-brand-red/20"><h3 class="font-medium text-brand-red mb-3 flex items-center gap-2"><i data-lucide="circle-alert" class="w-4 h-4"></i> Travando / desperdício</h3><ul class="space-y-2 text-sm text-slate-300" id="ads-diag-bad"></ul></div>
      </div>
      <div class="space-y-3" id="ads-recs"></div>
      <div class="card rounded-2xl p-6 bg-gradient-to-br from-brand-amber/10 to-transparent border-brand-amber/20" id="ads-suggestion"></div>
    </section>

    <footer class="pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line">
      <p class="max-w-3xl mx-auto leading-relaxed" id="ads-foot"></p>
      <p class="mt-3">Dados via Meta Marketing API · somente leitura · atualização diária automática</p>
    </footer>`;
}

function render() {
  const a = ADS.account || {};
  if ($('acc-name')) $('acc-name').textContent = a.name || 'Coletivo Emaús';
  if ($('acc-followers')) $('acc-followers').textContent = a.ad_account_id ? ('act_' + a.ad_account_id) : 'Meta Ads';
  const upTxt = 'Atualizado em ' + new Date(ADS.generated_at).toLocaleString('pt-BR');
  if ($('updated-at')) $('updated-at').textContent = upTxt;
  if ($('updated-at-m')) $('updated-at-m').textContent = upTxt;
  renderKPIs();
  renderTrend();
  renderCampaigns();
  renderAudience();
  renderAI();
  if ($('ads-foot')) $('ads-foot').textContent = ADS.note || '';
  lucide.createIcons();
}

function renderKPIs() {
  const o = ADS.overview || {};
  const hasRoas = o.roas != null;
  const cards = [
    ['Investimento', brl(o.spend), 'banknote', C.green],
    hasRoas ? ['ROAS', (o.roas != null ? o.roas.toFixed(2) + '×' : '—'), 'trending-up', C.violet]
            : ['Resultados', nf(o.results), 'target', C.violet],
    ['CTR', o.ctr != null ? o.ctr.toFixed(2) + '%' : '—', 'mouse-pointer-click', C.blue],
    ['CPC', brl(o.cpc), 'coins', C.amber],
    ['CPM', brl(o.cpm), 'eye', C.cyan],
    ['Alcance', compact(o.reach), 'radar', C.pink],
    ['Frequência', o.frequency != null ? o.frequency.toFixed(1) + '×' : '—', 'repeat', C.slate],
    ['Cliques', nf(o.clicks), 'pointer', C.blue],
  ];
  const wrap = $('ads-kpis'); wrap.innerHTML = '';
  cards.slice(0, 8).forEach(([t, v, ico, col]) => {
    const c = el('div', 'card rounded-2xl p-5');
    c.innerHTML = `<div class="flex items-center justify-between"><p class="text-sm text-slate-400">${t}</p>
        <div class="grid place-items-center w-9 h-9 rounded-xl" style="background:${col}1f"><i data-lucide="${ico}" class="w-4.5 h-4.5" style="color:${col}"></i></div></div>
      <p class="font-display text-2xl sm:text-3xl font-bold text-white tnum mt-3">${v}</p>`;
    wrap.appendChild(c);
  });
}

function renderTrend() {
  const t = ADS.trend || [];
  mkChart('chart-ads-trend', 'bar', {
    labels: t.map((d) => (d.date || '').slice(5)),
    datasets: [
      { type: 'bar', label: 'Gasto (R$)', yAxisID: 'y', data: t.map((d) => d.spend), backgroundColor: barFill('rgba(16,185,129,0.5)'), borderRadius: 4, order: 2 },
      { type: 'line', label: 'CTR (%)', yAxisID: 'y1', data: t.map((d) => d.ctr), borderColor: C.blue, backgroundColor: 'transparent', tension: 0.35, pointRadius: 0, borderWidth: 2, order: 1 },
    ],
  }, { plugins: { legend: { display: true, labels: legendLabels() } }, scales: {
    x: axisXcat(), y: { ...axisY(), position: 'left' },
    y1: { ...axisY(), position: 'right', grid: { display: false }, ticks: { ...axisY().ticks, callback: (v) => v + '%' } },
  } });
}

function renderCampaigns() {
  const arr = ADS.by_campaign || [];
  if (!arr.length) { $('ads-campaigns').innerHTML = '<p class="text-sm text-slate-500">Sem campanhas no período.</p>'; return; }
  const rows = arr.slice(0, 20).map((c) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${c.nome || '—'}</td>
    <td class="py-2 pr-4"><span class="text-[11px] px-2 py-0.5 rounded-full ${c.status === 'ACTIVE' ? 'bg-brand-green/15 text-brand-green' : 'bg-slate-500/15 text-slate-400'}">${c.status || '—'}</span></td>
    <td class="py-2 pr-4 text-slate-300 tnum">${brl(c.spend)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${c.ctr != null ? c.ctr.toFixed(2) + '%' : '—'}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${brl(c.cpc)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${c.roas != null ? c.roas.toFixed(2) + '×' : '—'}</td>
    <td class="py-2 text-slate-300 tnum">${compact(c.reach)}</td></tr>`).join('');
  $('ads-campaigns').innerHTML = `<table class="w-full text-sm min-w-[640px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Campanha</th><th class="pb-2 pr-4 font-medium">Status</th>
      <th class="pb-2 pr-4 font-medium">Gasto</th><th class="pb-2 pr-4 font-medium">CTR</th>
      <th class="pb-2 pr-4 font-medium">CPC</th><th class="pb-2 pr-4 font-medium">ROAS</th>
      <th class="pb-2 font-medium">Alcance</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderAudience() {
  const au = ADS.audiencia || {};
  if (au.age) {
    const k = Object.keys(au.age);
    mkChart('chart-ads-age', 'bar', { labels: k, datasets: [{ data: k.map((x) => au.age[x]), backgroundColor: barFill(C.blue), borderRadius: 6 }] },
      { indexAxis: 'y', scales: { x: axisX(), y: axisYcat() } });
  }
  if (au.gender) {
    const map = { F: 'Feminino', M: 'Masculino', U: 'Não inf.' };
    const k = Object.keys(au.gender);
    mkChart('chart-ads-gender', 'doughnut', { labels: k.map((x) => map[x] || x), datasets: [{ data: k.map((x) => au.gender[x]), backgroundColor: [C.pink, C.blue, C.slate], borderWidth: 0 }] },
      { cutout: '62%', plugins: { legend: { display: true, position: 'bottom', labels: legendLabels() } }, scales: {} });
  }
  if (au.placement) {
    const k = Object.keys(au.placement);
    mkChart('chart-ads-placement', 'bar', { labels: k, datasets: [{ data: k.map((x) => au.placement[x]), backgroundColor: barFillArr(k.map(() => C.violet)), borderRadius: 6 }] },
      { indexAxis: 'y', scales: { x: axisX(), y: axisYcat() } });
  }
}

function renderAI() {
  const ai = ADS.ai || {};
  const badge = $('ads-ai-badge');
  if (badge) badge.textContent = ai._source && String(ai._source).startsWith('gemini') ? 'IA · Gemini' : 'IA · fallback';
  const diag = ai.diagnostico || {};
  $('ads-diag-ok').innerHTML = (diag.funcionando || []).map(li).join('') || '<li class="text-slate-500">—</li>';
  $('ads-diag-bad').innerHTML = (diag.travando || []).map(li).join('') || '<li class="text-slate-500">—</li>';

  const wrap = $('ads-recs'); wrap.innerHTML = '';
  (ai.recomendacoes || []).forEach((r, i) => {
    const col = ADS_IMP[r.impacto] || C.slate;
    const c = el('div', 'card rounded-2xl p-4 flex gap-4 items-start');
    c.innerHTML = `<div class="grid place-items-center w-8 h-8 rounded-lg shrink-0 font-display font-bold on-accent" style="background:${C.blue}">${i + 1}</div>
      <div class="min-w-0 flex-1"><div class="flex items-center gap-2 flex-wrap"><p class="font-semibold text-white">${r.acao}</p>
        <span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${col}22;color:${col}">impacto ${r.impacto || '—'}</span></div>
        <p class="text-sm text-slate-400 mt-1">${r.justificativa || ''}</p></div>`;
    wrap.appendChild(c);
  });

  const s = ai.sugestao_anuncio;
  const box = $('ads-suggestion');
  if (s && box) {
    box.innerHTML = `
      <div class="flex items-center gap-2 mb-3"><i data-lucide="lightbulb" class="w-5 h-5 text-brand-amber"></i>
        <h3 class="font-display font-bold text-white text-lg">Próximo anúncio sugerido</h3></div>
      <div class="grid sm:grid-cols-2 gap-4 text-sm">
        <div><p class="text-[11px] font-semibold uppercase tracking-wide text-brand-amber mb-1">Público-alvo</p><p class="text-slate-200">${s.publico_alvo || '—'}</p></div>
        <div><p class="text-[11px] font-semibold uppercase tracking-wide text-brand-cyan mb-1">Ângulo de criativo</p><p class="text-slate-200">${s.angulo_criativo || '—'}</p></div>
        <div><p class="text-[11px] font-semibold uppercase tracking-wide text-brand-green mb-1">Produto a empurrar</p><p class="text-slate-200">${s.produto_a_empurrar || '—'}</p></div>
        <div><p class="text-[11px] font-semibold uppercase tracking-wide text-brand-violet mb-1">Baseado em</p><p class="text-slate-200">${s.baseado_em || '—'}</p></div>
      </div>`;
  } else if (box) {
    box.innerHTML = '<p class="text-sm text-slate-500">Sugestão de anúncio será gerada quando houver dados de campanha.</p>';
  }
}

function buildSectionNav(items) {
  [['nav', false], ['nav-mobile', true]].forEach(([cid, isMobile]) => {
    const nav = $(cid);
    if (!nav) return;
    nav.innerHTML = '';
    items.forEach(([id, label, ico]) => {
      const a = el('a', 'nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 text-slate-400 hover:text-white hover:bg-ink-700/60 transition-colors cursor-pointer');
      a.href = '#' + id;
      a.dataset.target = id;
      a.innerHTML = `<i data-lucide="${ico}" class="nav-ico w-4 h-4"></i><span>${label}</span>`;
      if (isMobile) a.addEventListener('click', closeDrawer);
      nav.appendChild(a);
    });
  });
}

function setupSpy() {
  const links = document.querySelectorAll('#nav .nav-link, #nav-mobile .nav-link');
  const obs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        links.forEach((l) => l.classList.remove('active'));
        document.querySelectorAll('#nav .nav-link[data-target="' + e.target.id + '"], #nav-mobile .nav-link[data-target="' + e.target.id + '"]')
          .forEach((l) => l.classList.add('active'));
      }
    });
  }, { rootMargin: '-20% 0px -70% 0px' });
  ADS_NAV.forEach(([id]) => { const s = $(id); if (s) obs.observe(s); });
}

boot();
