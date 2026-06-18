/* app.js — carrega data/dashboard.json e renderiza o dashboard.
   Sem build: vanilla JS + Chart.js + Lucide. */

const C = {
  blue: '#3b82f6', violet: '#8b5cf6', amber: '#f59e0b', pink: '#ec4899',
  green: '#10b981', red: '#ef4444', cyan: '#22d3ee', slate: '#94a3b8',
  grid: 'rgba(255,255,255,0.06)', text: '#cbd5e1',
  tooltipBg: '#0a0f1c', tooltipText: '#e2e8f0',
};
const FMT_COLOR = { Reels: C.pink, Carrossel: C.violet, Imagem: C.amber };

const THEME_KEY = 'emaus-theme';

// Botão glassmorphism "Estoque (Bling) — em breve" (sidebar + drawer)
const ESTOQUE_HTML = `
  <button class="glass w-full rounded-xl px-3 py-3 flex items-center gap-3 cursor-not-allowed select-none" disabled
          title="Em breve: integração de estoque com o Bling">
    <span class="grid place-items-center w-9 h-9 rounded-lg bg-gradient-to-br from-brand-amber/30 to-brand-pink/30 shrink-0">
      <i data-lucide="package" class="w-4 h-4 text-brand-amber"></i>
    </span>
    <span class="text-left min-w-0">
      <span class="block text-sm font-semibold text-white leading-tight">Estoque (Bling)</span>
      <span class="block text-[10px] text-slate-400 leading-tight">controle de estoque</span>
    </span>
    <span class="on-accent ml-auto text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gradient-to-r from-brand-amber to-brand-pink shrink-0">em breve</span>
  </button>`;

const NAV = [
  ['sec-overview', 'Visão geral', 'layout-dashboard'],
  ['sec-growth', 'Crescimento', 'trending-up'],
  ['sec-engagement', 'Engajamento', 'heart-handshake'],
  ['sec-top', 'Top conteúdos', 'trophy'],
  ['sec-low', 'Baixo desempenho', 'trending-down'],
  ['sec-timing', 'Formatos & horários', 'calendar-clock'],
  ['sec-diagnosis', 'Diagnóstico', 'stethoscope'],
  ['sec-recs', 'Recomendações', 'list-checks'],
  ['sec-scripts', 'Roteiros', 'clapperboard'],
];

let DATA = null;
let WINDOW = '30d';
const charts = {};

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const nf = (n) => (n == null ? '—' : new Intl.NumberFormat('pt-BR').format(Math.round(n)));
const compact = (n) => (n == null ? '—' : new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(n));

function deltaBadge(v) {
  if (v == null) return '<span class="text-slate-500 text-xs">— sem base anterior</span>';
  const up = v >= 0;
  const col = up ? 'text-brand-green' : 'text-brand-red';
  const ico = up ? 'arrow-up-right' : 'arrow-down-right';
  return `<span class="inline-flex items-center gap-1 ${col} text-xs font-medium tnum">
    <i data-lucide="${ico}" class="w-3.5 h-3.5"></i>${up ? '+' : ''}${v}%</span>`;
}

function showError(msg) {
  const b = $('error-banner');
  b.textContent = msg;
  b.classList.remove('hidden');
}

// ---------- boot ----------
async function boot() {
  buildNav();
  applyTheme(currentTheme(), false);   // aplica tema salvo antes de renderizar
  try {
    const res = await fetch('data/dashboard.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    DATA = await res.json();
  } catch (e) {
    showError('Não consegui carregar data/dashboard.json — rode o collector (uv run collect.py) e sirva a pasta web/. ' + e.message);
    return;
  }
  renderStatic();
  setWindow('30d');
  setupScrollSpy();
  loadIdentity();
  lucide.createIcons();
}

// ---------- tema (claro/escuro) ----------
function currentTheme() { return localStorage.getItem(THEME_KEY) || 'dark'; }

function setChartPalette(theme) {
  if (theme === 'light') {
    C.grid = 'rgba(15,23,42,0.10)'; C.text = '#334155'; C.slate = '#64748b';
    C.tooltipBg = '#ffffff'; C.tooltipText = '#0f172a';
  } else {
    C.grid = 'rgba(255,255,255,0.06)'; C.text = '#cbd5e1'; C.slate = '#94a3b8';
    C.tooltipBg = '#0a0f1c'; C.tooltipText = '#e2e8f0';
  }
}

function applyTheme(theme, rerender) {
  const html = document.documentElement;
  html.classList.toggle('light', theme === 'light');
  html.classList.toggle('dark', theme !== 'light');
  localStorage.setItem(THEME_KEY, theme);
  setChartPalette(theme);
  const wrap = $('theme-icon-wrap');
  if (wrap) wrap.innerHTML = `<i data-lucide="${theme === 'light' ? 'moon' : 'sun'}" class="w-5 h-5"></i>`;
  if (rerender && DATA) { renderStatic(); setWindow(WINDOW); }
  lucide.createIcons();
}

// ---------- drawer (menu mobile) ----------
function openDrawer() { const d = $('drawer'); if (d) { d.classList.remove('hidden'); lucide.createIcons(); } }
function closeDrawer() { const d = $('drawer'); if (d) d.classList.add('hidden'); }

// Mostra quem está logado (Cloudflare Access) no botão Sair. Silencioso fora do Access.
async function loadIdentity() {
  const btn = $('logout-btn');
  if (!btn) return;
  try {
    const r = await fetch('/cdn-cgi/access/get-identity', { cache: 'no-store' });
    if (!r.ok) return;
    const id = await r.json();
    const email = id.email || (id.identity && id.identity.email);
    if (email) {
      btn.title = 'Sair — ' + email;
      const lbl = btn.querySelector('span');
      if (lbl) lbl.textContent = 'Sair';
    }
  } catch (_) { /* rodando local, fora do Access — botão segue como link simples */ }
}

function buildNav() {
  const containers = [['nav', false], ['nav-mobile', true]];
  containers.forEach(([cid, isMobile]) => {
    const nav = $(cid);
    if (!nav) return;
    NAV.forEach(([id, label, ico]) => {
      const a = el('a', 'nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 text-slate-400 hover:text-white hover:bg-ink-700/60 transition-colors cursor-pointer');
      a.href = '#' + id;
      a.dataset.target = id;
      a.innerHTML = `<i data-lucide="${ico}" class="nav-ico w-4 h-4"></i><span>${label}</span>`;
      if (isMobile) a.addEventListener('click', closeDrawer);
      nav.appendChild(a);
    });
  });
  // botão Estoque (glass) nos dois lugares
  ['estoque-desktop', 'estoque-mobile'].forEach((id) => { const c = $(id); if (c) c.innerHTML = ESTOQUE_HTML; });
  // controles
  document.querySelectorAll('.period-btn').forEach((b) =>
    b.addEventListener('click', () => setWindow(b.dataset.window)));
  $('hamburger') && $('hamburger').addEventListener('click', openDrawer);
  $('drawer-close') && $('drawer-close').addEventListener('click', closeDrawer);
  $('drawer-backdrop') && $('drawer-backdrop').addEventListener('click', closeDrawer);
  $('theme-toggle') && $('theme-toggle').addEventListener('click',
    () => applyTheme(currentTheme() === 'light' ? 'dark' : 'light', true));
}

// ---------- static (não-janelado) ----------
function renderStatic() {
  const a = DATA.account || {};
  $('acc-name').textContent = '@' + (a.username || 'coletivo_emaus');
  $('acc-followers').textContent = nf(a.followers) + ' seguidores';
  if (a.profile_picture_url) $('acc-pic').src = a.profile_picture_url;
  $('acc-pic').onerror = () => { $('acc-pic').style.display = 'none'; };
  const upTxt = 'Atualizado em ' + new Date(DATA.generated_at).toLocaleString('pt-BR');
  if ($('updated-at')) $('updated-at').textContent = upTxt;
  if ($('updated-at-m')) $('updated-at-m').textContent = upTxt;

  renderGrowth();
  renderDemographics();
  renderAI();

  const g = DATA.gaps || {};
  $('gaps-note').innerHTML = Object.values(g).map((x) => '• ' + x).join('  ');
}

function renderGrowth() {
  const gr = DATA.growth || {};
  const pts = gr.series || [];
  $('growth-since').textContent = pts.length ? `${pts[0].date} → hoje · ${pts.length} dias` : '';
  $('growth-note').innerHTML = gr.note
    ? `<i data-lucide="info" class="w-3.5 h-3.5"></i> ${gr.note}`
    : '';

  // KPIs de crescimento (agora com dados reais)
  const trendIco = gr.trend === 'acelerando' ? 'trending-up'
    : gr.trend === 'desacelerando' ? 'trending-down' : 'minus';
  const trendCol = gr.trend === 'acelerando' ? C.green
    : gr.trend === 'desacelerando' ? C.red : C.slate;
  const k = $('growth-kpis');
  k.innerHTML = '';
  const cards = [
    ['Seguidores', nf((DATA.account || {}).followers), 'users', C.green],
    ['Novos (30d)', gr.net_30d != null ? '+' + nf(gr.net_30d) : '—', 'user-plus', C.blue],
    ['Taxa de crescimento', gr.growth_rate_monthly_pct != null ? '+' + gr.growth_rate_monthly_pct + '%/mês' : 'coletando…', 'activity', C.violet],
    ['Tendência (7d)', gr.trend || '—', trendIco, trendCol],
  ];
  cards.forEach(([t, v, ico, col]) => {
    const c = el('div', 'card rounded-2xl p-4 flex items-center gap-3');
    c.innerHTML = `<div class="grid place-items-center w-10 h-10 rounded-xl shrink-0" style="background:${col}1f">
        <i data-lucide="${ico}" class="w-5 h-5" style="color:${col}"></i></div>
      <div class="min-w-0"><p class="text-xs text-slate-400">${t}</p>
      <p class="font-display text-xl font-bold text-white tnum capitalize">${v}</p></div>`;
    k.appendChild(c);
  });

  // curva cumulativa (linha) + ganho líquido/dia (barras, eixo direito)
  const netByDate = {};
  (gr.daily_net || []).forEach((g) => { netByDate[g.date] = g.gain; });
  mkChart('chart-growth', 'bar', {
    labels: pts.map((p) => p.date.slice(5)),
    datasets: [
      {
        type: 'line', label: 'Seguidores', yAxisID: 'y',
        data: pts.map((p) => p.followers),
        borderColor: C.green, backgroundColor: 'rgba(16,185,129,0.12)',
        fill: true, tension: 0.35, pointRadius: 0, borderWidth: 2, order: 1,
      },
      {
        type: 'bar', label: 'Novos/dia', yAxisID: 'y1',
        data: pts.map((p) => netByDate[p.date] ?? null),
        backgroundColor: barFill('rgba(59,130,246,0.45)'), borderRadius: 3, order: 2,
      },
    ],
  }, {
    plugins: { legend: { display: true, labels: legendLabels() } },
    scales: {
      x: axisXcat(),
      y: { ...axisY(), beginAtZero: false, position: 'left' },
      y1: { ...axisY(), position: 'right', grid: { display: false }, title: { display: false } },
    },
  });
}

function renderDemographics() {
  const d = DATA.demographics || {};
  // idade (barra horizontal)
  if (d.age) {
    const keys = Object.keys(d.age);
    mkChart('chart-age', 'bar', {
      labels: keys,
      datasets: [{ data: keys.map((k) => d.age[k]), backgroundColor: barFill(C.blue), borderRadius: 6 }],
    }, { indexAxis: 'y', scales: { x: axisX(), y: axisYcat() } });
  } else gap('chart-age');

  // gênero (donut)
  if (d.gender) {
    const map = { F: 'Feminino', M: 'Masculino', U: 'Não informado' };
    const keys = Object.keys(d.gender);
    mkChart('chart-gender', 'doughnut', {
      labels: keys.map((k) => map[k] || k),
      datasets: [{ data: keys.map((k) => d.gender[k]), backgroundColor: [C.pink, C.blue, C.slate], borderWidth: 0 }],
    }, { cutout: '62%', plugins: { legend: { display: true, position: 'bottom', labels: legendLabels() } }, scales: {} });
  } else gap('chart-gender');

  // cidades (top 6)
  if (d.city) {
    const top = Object.entries(d.city).sort((a, b) => b[1] - a[1]).slice(0, 6);
    mkChart('chart-city', 'bar', {
      labels: top.map(([k]) => k.split(',')[0]),
      datasets: [{ data: top.map(([, v]) => v), backgroundColor: barFill(C.violet), borderRadius: 6 }],
    }, { indexAxis: 'y', scales: { x: axisX(), y: axisYcat() } });
  } else gap('chart-city');
}

function gap(canvasId) {
  const cv = $(canvasId);
  if (cv) cv.parentElement.innerHTML = '<div class="h-full grid place-items-center text-sm text-slate-500">Dado não disponível na API</div>';
}

// ---------- AI (seções 7-9, baseadas em 30d) ----------
function renderAI() {
  const ai = DATA.ai;
  $('ai-badge').textContent = ai && ai._source && ai._source.startsWith('gemini') ? 'IA · Gemini' : 'IA · fallback';
  if (!ai) { ['diag-working', 'diag-blocking'].forEach((id) => $(id).innerHTML = '<li>Seção de IA indisponível.</li>'); return; }

  const diag = ai.diagnostico || {};
  $('diag-working').innerHTML = (diag.funcionando || []).map(li).join('');
  $('diag-blocking').innerHTML = (diag.travando || []).map(li).join('');
  $('diag-gap').textContent = diag.maior_gap || '—';

  const impColor = { alto: C.red, 'médio': C.amber, baixo: C.slate };
  $('recs').innerHTML = '';
  (ai.recomendacoes || []).forEach((r, i) => {
    const c = el('div', 'card rounded-2xl p-4 flex gap-4 items-start');
    const col = impColor[r.impacto] || C.slate;
    c.innerHTML = `
      <div class="grid place-items-center w-8 h-8 rounded-lg shrink-0 font-display font-bold on-accent" style="background:${C.blue}">${i + 1}</div>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2 flex-wrap">
          <p class="font-semibold text-white">${r.acao}</p>
          <span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${col}22;color:${col}">impacto ${r.impacto}</span>
        </div>
        <p class="text-sm text-slate-400 mt-1">${r.justificativa}</p>
      </div>`;
    $('recs').appendChild(c);
  });

  $('scripts').innerHTML = '';
  const sec = (label, color, html) => html ? `<div><p class="text-[11px] font-semibold uppercase tracking-wide mb-1.5" style="color:${color}">${label}</p>${html}</div>` : '';
  const beats = (arr, tag, cls) => `<${tag} class="${cls}">${(arr || []).map((s) => `<li>${s}</li>`).join('')}</${tag}>`;
  const chip = (t) => t ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-500/12 text-slate-300 border border-slate-500/20">${t}</span>` : '';
  (ai.roteiros || []).forEach((r, i) => {
    const c = el('div', 'card rounded-2xl p-5 sm:p-6 space-y-4');
    c.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-[11px] px-2 py-0.5 rounded-full bg-brand-cyan/15 text-brand-cyan font-semibold">Roteiro ${i + 1}</span>
        <span class="text-[11px] text-slate-500">${r.baseado_em || ''}</span>
      </div>
      <h3 class="font-display font-bold text-white text-xl">${r.titulo || ''}</h3>
      ${r.por_que_esse_padrao ? `<p class="text-sm text-slate-400 italic">${r.por_que_esse_padrao}</p>` : ''}
      <div class="flex flex-wrap gap-2">${chip(r.tema)}${chip(r.objetivo)}${chip(r.duracao)}</div>
      <div class="grid sm:grid-cols-2 gap-4">
        ${sec('Gancho', C.amber, `<p class="text-sm text-slate-200">${r.gancho || ''}</p>`)}
        ${sec('Setup', C.cyan, `<p class="text-sm text-slate-200">${r.setup || ''}</p>`)}
      </div>
      ${sec('Desenvolvimento', C.blue, beats(r.desenvolvimento, 'ol', 'text-sm text-slate-300 space-y-1.5 list-decimal list-inside marker:text-slate-500'))}
      ${sec('Virada · mensagem', C.violet, `<p class="text-sm text-slate-200">${r.virada || ''}</p>`)}
      ${sec('CTA', C.green, `<p class="text-sm text-slate-200 font-medium">${r.cta || ''}</p>`)}
      ${r.cena_a_cena && r.cena_a_cena.length ? sec('Cena a cena', C.pink, beats(r.cena_a_cena, 'ul', 'text-xs text-slate-400 space-y-1 list-disc list-inside marker:text-slate-600')) : ''}
      ${r.legenda ? `<div class="rounded-xl bg-slate-500/10 border border-slate-500/20 p-3">
        <p class="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">Legenda IG</p>
        <p class="text-sm text-slate-200">${r.legenda}</p></div>` : ''}`;
    $('scripts').appendChild(c);
  });
}
const li = (t) => `<li class="flex gap-2"><span class="text-slate-500 mt-1">•</span><span>${t}</span></li>`;

// ---------- janelado (muda com 7/30/90d) ----------
function setWindow(w) {
  WINDOW = w;
  document.querySelectorAll('.period-btn').forEach((b) => {
    const on = b.dataset.window === w;
    b.classList.toggle('bg-brand-blue', on);
    b.classList.toggle('text-white', on);
    b.classList.toggle('text-slate-400', !on);
  });
  const win = DATA.analysis.windows[w];
  renderKPIs(win);
  renderOverviewChart(win);
  renderEngagement(win);
  renderTop(win);
  renderLow(win);
  renderTiming(win);
  lucide.createIcons();
}

function renderKPIs(win) {
  const o = win.overview, d = o.delta || {};
  const ar = DATA.account_reach || {};
  const cards = [
    ['Publicações', nf(o.posts), d.posts, 'image', C.blue],
    ['Alcance somado', compact(o.reach), d.reach, 'eye', C.violet],
    ['Views (impressões)', compact(o.views), d.views, 'play', C.amber],
    ['Taxa de engajamento', o.eng_rate + '%', d.eng_rate, 'heart', C.pink],
  ];
  const wrap = $('kpi-cards');
  wrap.innerHTML = '';
  cards.forEach(([t, v, dl, ico, col]) => {
    const c = el('div', 'card rounded-2xl p-5');
    c.innerHTML = `
      <div class="flex items-center justify-between">
        <p class="text-sm text-slate-400">${t}</p>
        <div class="grid place-items-center w-9 h-9 rounded-xl" style="background:${col}1f"><i data-lucide="${ico}" class="w-4.5 h-4.5" style="color:${col}"></i></div>
      </div>
      <p class="font-display text-3xl font-bold text-white tnum mt-3">${v}</p>
      <div class="mt-2">${deltaBadge(dl)} <span class="text-xs text-slate-500">vs. período anterior</span></div>`;
    wrap.appendChild(c);
  });
}

function renderOverviewChart(win) {
  const daily = win.daily || [];
  mkChart('chart-overview', 'bar', {
    labels: daily.map((d) => d.date.slice(5)),
    datasets: [
      { type: 'bar', label: 'Alcance', data: daily.map((d) => d.reach), backgroundColor: barFill('rgba(139,92,246,0.55)'), borderRadius: 5, order: 2 },
      { type: 'line', label: 'Views', data: daily.map((d) => d.views), borderColor: C.amber, backgroundColor: 'transparent', tension: 0.35, pointRadius: 0, borderWidth: 2, order: 1 },
    ],
  }, { plugins: { legend: { display: true, labels: legendLabels() } }, scales: { x: axisXcat(), y: axisY() } });
}

function renderEngagement(win) {
  const bf = win.by_format || {};
  const keys = Object.keys(bf);
  mkChart('chart-fmt-eng', 'bar', {
    labels: keys,
    datasets: [{ data: keys.map((k) => bf[k].eng_rate), backgroundColor: barFillArr(keys.map((k) => FMT_COLOR[k] || C.blue)), borderRadius: 8 }],
  }, { plugins: { tooltip: pctTip('% engajamento') }, scales: { x: axisXcat(), y: { ...axisY(), ticks: { ...axisY().ticks, callback: (v) => v + '%' } } } });

  const daily = win.daily || [];
  const avg = win.overview.eng_rate;
  $('eng-bench').textContent = 'média da conta no período: ' + avg + '%';
  mkChart('chart-eng-trend', 'bar', {
    labels: daily.map((d) => d.date.slice(5)),
    datasets: [
      { type: 'bar', label: 'Interações', yAxisID: 'y', data: daily.map((d) => d.engagement), backgroundColor: barFill('rgba(236,72,153,0.45)'), borderRadius: 4, order: 3 },
      { type: 'line', label: 'Taxa eng. (%)', yAxisID: 'y1', data: daily.map((d) => d.eng_rate), borderColor: C.cyan, backgroundColor: 'transparent', tension: 0.35, pointRadius: 0, borderWidth: 2, order: 1 },
      { type: 'line', label: 'Média', yAxisID: 'y1', data: daily.map(() => avg), borderColor: C.slate, borderDash: [5, 5], pointRadius: 0, borderWidth: 1.5, order: 2 },
    ],
  }, { plugins: { legend: { display: true, labels: legendLabels() } }, scales: {
      x: axisXcat(),
      y: { ...axisY(), position: 'left' },
      y1: { ...axisY(), position: 'right', grid: { display: false }, ticks: { ...axisY().ticks, callback: (v) => v + '%' } },
    } });
}

function postCard(p, metric) {
  const main = metric === 'reach'
    ? `${nf(p.reach)} <span class="text-xs text-slate-400 font-normal">alcance</span>`
    : `${nf(p.engagement)} <span class="text-xs text-slate-400 font-normal">interações</span>`;
  const thumb = p.thumbnail
    ? `<img src="${p.thumbnail}" alt="Miniatura do post de ${p.date_label}" class="w-16 h-16 rounded-lg object-cover bg-ink-500 shrink-0" onerror="this.style.opacity=0.2;this.onerror=null">`
    : `<div class="w-16 h-16 rounded-lg bg-ink-500 grid place-items-center shrink-0"><i data-lucide="image-off" class="w-5 h-5 text-slate-500"></i></div>`;
  const a = el('a', 'card rounded-xl p-3 flex gap-3 items-center hover:border-brand-blue/40 transition-colors cursor-pointer');
  if (p.permalink) { a.href = p.permalink; a.target = '_blank'; a.rel = 'noopener'; }
  a.innerHTML = `${thumb}
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2">
        <span class="text-[10px] px-1.5 py-0.5 rounded" style="background:${(FMT_COLOR[p.format] || C.blue)}22;color:${FMT_COLOR[p.format] || C.blue}">${p.format}</span>
        <span class="text-xs text-slate-500">${p.date_label}</span>
      </div>
      <p class="font-display font-bold text-white tnum mt-1">${main}</p>
      <p class="text-xs text-slate-500 truncate mt-0.5" title="${(p.hypothesis || '').replace(/"/g, '')}">${p.hypothesis || ''}</p>
    </div>`;
  return a;
}

function renderTop(win) {
  const r = $('top-reach'); r.innerHTML = '';
  (win.top_reach || []).forEach((p) => r.appendChild(postCard(p, 'reach')));
  const e = $('top-eng'); e.innerHTML = '';
  (win.top_engagement || []).forEach((p) => e.appendChild(postCard(p, 'eng')));
}

function renderLow(win) {
  const lp = win.low_performers || {};
  $('low-patterns').innerHTML = (lp.patterns || ['Nenhum padrão claro de baixo desempenho no período.'])
    .map((t) => `<li class="flex gap-2"><i data-lucide="dot" class="w-4 h-4 text-brand-red shrink-0"></i><span>${t}</span></li>`).join('');
  const wrap = $('low-items'); wrap.innerHTML = '';
  (lp.items || []).forEach((p) => wrap.appendChild(postCard(p, 'reach')));
  if (!(lp.items || []).length) wrap.innerHTML = '<p class="text-sm text-slate-500">Sem posts abaixo de 60% da média no período.</p>';
}

function renderTiming(win) {
  const bf = win.by_format || {};
  const keys = Object.keys(bf);
  mkChart('chart-fmt-reach', 'bar', {
    labels: keys,
    datasets: [{ data: keys.map((k) => bf[k].avg_reach), backgroundColor: barFillArr(keys.map((k) => FMT_COLOR[k] || C.blue)), borderRadius: 8 }],
  }, { plugins: { tooltip: pctTip('alcance médio', true) }, scales: { x: axisXcat(), y: axisY() } });

  const bt = win.best_time;
  $('best-time').textContent = bt ? `melhor: ${bt.weekday_label} ${bt.hour}h (${nf(bt.avg_reach)} alcance médio)` : '';
  renderHeatmap(win.heatmap || []);
}

function renderHeatmap(cells) {
  const days = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
  const hours = [...new Set(cells.map((c) => c.hour))].sort((a, b) => a - b);
  const max = Math.max(1, ...cells.map((c) => c.avg_reach));
  const byKey = {};
  cells.forEach((c) => { byKey[c.weekday + '_' + c.hour] = c; });

  const wrap = $('heatmap');
  if (!cells.length) { wrap.innerHTML = '<p class="text-sm text-slate-500">Sem dados suficientes no período.</p>'; return; }
  const table = el('div', 'inline-grid gap-1 text-xs');
  table.style.gridTemplateColumns = `auto repeat(${hours.length}, 26px)`;

  table.appendChild(el('div'));
  hours.forEach((h) => table.appendChild(el('div', 'text-center text-slate-500', h + 'h')));

  days.forEach((d, wd) => {
    table.appendChild(el('div', 'text-slate-400 pr-2 flex items-center', d));
    hours.forEach((h) => {
      const c = byKey[wd + '_' + h];
      const cell = el('div', 'heat-cell w-[26px] h-[26px] rounded');
      if (c) {
        const a = 0.12 + 0.88 * (c.avg_reach / max);
        cell.style.background = `rgba(34,211,238,${a.toFixed(2)})`;
        cell.title = `${d} ${h}h · ${nf(c.avg_reach)} alcance médio · ${c.posts} post(s)`;
      } else {
        cell.style.background = 'rgba(255,255,255,0.03)';
      }
      table.appendChild(cell);
    });
  });
  wrap.innerHTML = '';
  wrap.appendChild(table);
}

// ---------- Chart.js helpers ----------
// Barras: no DARK vira gradiente vertical/horizontal neon; no LIGHT mantém sólido (sem regressão).
function _isLight() { return document.documentElement.classList.contains('light'); }
function _toRGBA(c, a) {
  if (typeof c !== 'string') return c;
  if (c[0] === '#') {
    let h = c.slice(1); if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) { const p = m[1].split(',').map((s) => s.trim()); return `rgba(${p[0]},${p[1]},${p[2]},${a})`; }
  return c;
}
function _gradFor(color, chart) {
  const area = chart.chartArea; if (!area) return _toRGBA(color, 0.9);
  const horiz = chart.options.indexAxis === 'y';
  const g = horiz
    ? chart.ctx.createLinearGradient(area.left, 0, area.right, 0)
    : chart.ctx.createLinearGradient(0, area.bottom, 0, area.top);
  g.addColorStop(0, _toRGBA(color, 0.16));
  g.addColorStop(1, _toRGBA(color, 0.98));
  return g;
}
function barFill(color) { return _isLight() ? color : (ctx) => _gradFor(color, ctx.chart); }
function barFillArr(colors) { return _isLight() ? colors : (ctx) => _gradFor(colors[ctx.dataIndex % colors.length], ctx.chart); }

function axisY() { return { grid: { color: C.grid }, border: { display: false }, ticks: { color: C.slate, callback: (v) => compact(v) } }; }
function axisX() { return { grid: { color: C.grid }, border: { display: false }, ticks: { color: C.slate, callback: (v) => compact(v) } }; }
function axisXcat() { return { grid: { display: false }, border: { display: false }, ticks: { color: C.slate, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } }; }
function axisYcat() { return { grid: { display: false }, border: { display: false }, ticks: { color: C.text } }; }
function legendLabels() { return { color: C.text, usePointStyle: true, pointStyle: 'circle', padding: 14, font: { size: 11 } }; }
function pctTip(label, plain) { return { callbacks: { label: (ctx) => ` ${label}: ${plain ? nf(ctx.parsed.y) : ctx.parsed.y + '%'}` } }; }

function mkChart(id, type, data, opts = {}) {
  const cv = $(id);
  if (!cv) return;
  if (charts[id]) charts[id].destroy();
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  charts[id] = new Chart(cv, {
    type, data,
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: reduce ? false : { duration: 500 },
      plugins: { legend: { display: false }, tooltip: { backgroundColor: C.tooltipBg, titleColor: C.tooltipText, bodyColor: C.tooltipText, borderColor: C.grid, borderWidth: 1, padding: 10 }, ...(opts.plugins || {}) },
      cutout: opts.cutout,
      indexAxis: opts.indexAxis,
      scales: opts.scales,
    },
  });
}

// ---------- scrollspy ----------
function setupScrollSpy() {
  const links = document.querySelectorAll('.nav-link');
  const obs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        links.forEach((l) => l.classList.remove('active'));
        document.querySelectorAll('.nav-link[data-target="' + e.target.id + '"]')
          .forEach((l) => l.classList.add('active'));
      }
    });
  }, { rootMargin: '-20% 0px -70% 0px' });
  NAV.forEach(([id]) => { const s = $(id); if (s) obs.observe(s); });
}

boot();
