/* app-loja.js — página Loja Integrada (e-commerce: vendas/estoque/clientes).
   Depende de app-shared.js. Lê data/loja.json.
   Ordem do briefing: (1) o que mais sai · (2) ações pendentes · (3) ranking ·
   (4) estoque · (5) clientes · (6) sugestões da IA. */

const LOJA_NAV = [
  ['sec-loja-top', 'O que mais sai', 'flame'],
  ['sec-loja-actions', 'Ações pendentes', 'clipboard-list'],
  ['sec-loja-ranking', 'Ranking de vendas', 'trophy'],
  ['sec-loja-stock', 'Estoque', 'package'],
  ['sec-loja-customers', 'Clientes', 'user-round'],
  ['sec-loja-ai', 'Sugestões da IA', 'sparkles'],
];

const PRIO = { alta: C.red, alto: C.red, 'média': C.amber, 'medio': C.amber, 'médio': C.amber, baixa: C.slate, baixo: C.slate };

let LOJA = null;
let LOJA_WINDOW = '30d';

async function boot() {
  buildTopNav('loja');
  bindShellControls();
  applyTheme(currentTheme(), false);
  window.__rerender = () => { if (LOJA && LOJA.status === 'ok') renderWindow(); };
  loadIdentity();
  try {
    const res = await fetch('data/loja.json', { cache: 'no-store' });
    if (res.ok) LOJA = await res.json();
  } catch (_) { /* sem arquivo ainda */ }

  if (!LOJA || LOJA.status !== 'ok') {
    renderAwaiting();
  } else {
    buildSectionNav(LOJA_NAV);
    scaffold();
    bindPeriods();
    renderStaticLoja();
    renderWindow();
    setupSpy();
  }
  lucide.createIcons();
}

// ---------- estado honesto ----------
function renderAwaiting() {
  const reason = LOJA && LOJA.reason ? LOJA.reason : null;
  $('content').innerHTML = awaitingCard({
    icon: 'shopping-bag',
    title: 'Loja Integrada — aguardando a 2ª chave (chave_aplicacao)',
    message: 'A <code>chave_api</code> da loja já está cadastrada, mas a API da Loja Integrada '
      + 'exige também a <code>chave_aplicacao</code> (identifica o app integrador) — confirmado pela '
      + 'própria Loja Integrada. Sem ela, a API responde <b>401 — Acesso não autorizado</b>.<br><br>'
      + 'Solicite (grátis, ~5–10 dias úteis) no formulário oficial: '
      + '<a class="text-brand-cyan underline" target="_blank" rel="noopener" '
      + 'href="https://share.hsforms.com/1-ffVZFe8R7mCqH578V6pKQ48gc1">chave de aplicação</a>.',
    hint: 'Assim que a chave_aplicacao chegar, é só cadastrar — a página passa a mostrar vendas, estoque e clientes, atualizando sozinha todo dia.',
  });
  if ($('updated-at')) $('updated-at').textContent = 'Aguardando chave_aplicacao';
}

// ---------- scaffolding das seções ----------
function scaffold() {
  $('content').innerHTML = `
    <section id="sec-loja-top" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="flame" class="w-5 h-5 text-brand-amber"></i>
        <h2 class="font-display text-lg font-semibold text-white">1 · O que mais sai</h2></div>
      <div class="grid grid-cols-2 xl:grid-cols-4 gap-4" id="loja-kpis"></div>
      <div class="card rounded-2xl p-5">
        <div class="flex items-center justify-between mb-4">
          <h3 class="font-medium text-white">Produtos que mais saíram no período</h3>
          <span class="text-xs text-slate-400">por quantidade vendida</span></div>
        <div class="h-64"><canvas id="chart-mais-vendidos"></canvas></div>
      </div>
    </section>

    <section id="sec-loja-actions" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="clipboard-list" class="w-5 h-5 text-brand-red"></i>
        <h2 class="font-display text-lg font-semibold text-white">2 · Ações pendentes</h2></div>
      <div class="grid gap-3" id="loja-actions"></div>
    </section>

    <section id="sec-loja-ranking" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="trophy" class="w-5 h-5 text-brand-amber"></i>
        <h2 class="font-display text-lg font-semibold text-white">3 · Ranking de vendas</h2></div>
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-3">Mais vendidos (quantidade)</h3>
          <div id="rank-qty" class="space-y-2"></div></div>
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-3">Maior receita</h3>
          <div id="rank-rev" class="space-y-2"></div></div>
      </div>
    </section>

    <section id="sec-loja-stock" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="package" class="w-5 h-5 text-brand-cyan"></i>
        <h2 class="font-display text-lg font-semibold text-white">4 · Estoque</h2></div>
      <div class="grid lg:grid-cols-3 gap-4">
        <div class="card rounded-2xl p-5 border-brand-red/20"><h3 class="font-medium text-brand-red mb-3 flex items-center gap-2"><i data-lucide="alert-triangle" class="w-4 h-4"></i> Zerado</h3><div id="stock-zero" class="space-y-2"></div></div>
        <div class="card rounded-2xl p-5 border-brand-amber/20"><h3 class="font-medium text-brand-amber mb-3 flex items-center gap-2"><i data-lucide="trending-down" class="w-4 h-4"></i> Estoque baixo</h3><div id="stock-low" class="space-y-2"></div></div>
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-slate-300 mb-3 flex items-center gap-2"><i data-lucide="snowflake" class="w-4 h-4"></i> Parado (tem estoque, não vende)</h3><div id="stock-dead" class="space-y-2"></div></div>
      </div>
    </section>

    <section id="sec-loja-customers" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="user-round" class="w-5 h-5 text-brand-violet"></i>
        <h2 class="font-display text-lg font-semibold text-white">5 · Clientes inativos — reative</h2></div>
      <div class="card rounded-2xl p-5 overflow-x-auto"><div id="customers"></div></div>
    </section>

    <section id="sec-loja-ai" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="sparkles" class="w-5 h-5 text-brand-cyan"></i>
        <h2 class="font-display text-lg font-semibold text-white">6 · Sugestões da IA — vender mais</h2>
        <span class="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-ink-600 text-slate-400" id="loja-ai-badge">IA</span></div>
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="card rounded-2xl p-5 border-brand-green/20"><h3 class="font-medium text-brand-green mb-3 flex items-center gap-2"><i data-lucide="circle-check" class="w-4 h-4"></i> O que está indo bem</h3><ul class="space-y-2 text-sm text-slate-300" id="loja-diag-ok"></ul></div>
        <div class="card rounded-2xl p-5 border-brand-red/20"><h3 class="font-medium text-brand-red mb-3 flex items-center gap-2"><i data-lucide="circle-alert" class="w-4 h-4"></i> O que está travando vendas</h3><ul class="space-y-2 text-sm text-slate-300" id="loja-diag-bad"></ul></div>
      </div>
      <div class="card rounded-2xl p-5 bg-gradient-to-r from-brand-violet/10 to-transparent border-brand-violet/20">
        <h3 class="text-sm font-semibold text-brand-violet mb-1">Maior oportunidade agora</h3>
        <p class="text-slate-200" id="loja-gap"></p></div>
      <div class="space-y-3" id="loja-recs"></div>
    </section>

    <footer class="pt-6 pb-12 text-center text-xs text-slate-500 border-t border-line">
      <p class="max-w-3xl mx-auto leading-relaxed" id="loja-foot"></p>
      <p class="mt-3">Dados via Loja Integrada · uso somente-leitura · atualização diária automática</p>
    </footer>`;
}

function renderStaticLoja() {
  const a = (LOJA.account) || {};
  if ($('acc-name')) $('acc-name').textContent = a.username || 'Coletivo Emaús';
  if ($('acc-followers')) $('acc-followers').textContent = a.loja || 'lojaintegrada';
  if (LOJA.account && LOJA.account.profile_picture_url) $('acc-pic').src = LOJA.account.profile_picture_url;
  const upTxt = 'Atualizado em ' + new Date(LOJA.generated_at).toLocaleString('pt-BR');
  if ($('updated-at')) $('updated-at').textContent = upTxt;
  if ($('updated-at-m')) $('updated-at-m').textContent = upTxt;
  renderStock();
  renderCustomers();
  renderAI();
  if ($('loja-foot')) $('loja-foot').textContent = LOJA.note || '';
}

// ---------- janelado (7/30/90d) ----------
function renderWindow() {
  document.querySelectorAll('.period-btn').forEach((b) => {
    const on = b.dataset.window === LOJA_WINDOW;
    b.classList.toggle('bg-brand-blue', on);
    b.classList.toggle('text-white', on);
    b.classList.toggle('text-slate-400', !on);
  });
  const win = (LOJA.windows || {})[LOJA_WINDOW] || {};
  renderKPIs(win);
  renderMaisVendidos(win);
  renderActions(win);
  renderRanking(win);
  lucide.createIcons();
}

function renderKPIs(win) {
  const o = win.overview || {};
  const cards = [
    ['Pedidos', nf(o.pedidos), 'shopping-cart', C.blue],
    ['Receita', brl(o.receita), 'banknote', C.green],
    ['Ticket médio', brl(o.ticket_medio), 'receipt', C.violet],
    ['Recompra', o.recompra_pct != null ? o.recompra_pct + '%' : '—', 'repeat', C.pink],
  ];
  const wrap = $('loja-kpis'); wrap.innerHTML = '';
  cards.forEach(([t, v, ico, col]) => {
    const c = el('div', 'card rounded-2xl p-5');
    c.innerHTML = `<div class="flex items-center justify-between">
        <p class="text-sm text-slate-400">${t}</p>
        <div class="grid place-items-center w-9 h-9 rounded-xl" style="background:${col}1f"><i data-lucide="${ico}" class="w-4.5 h-4.5" style="color:${col}"></i></div></div>
      <p class="font-display text-2xl sm:text-3xl font-bold text-white tnum mt-3">${v}</p>`;
    wrap.appendChild(c);
  });
}

function renderMaisVendidos(win) {
  const items = (win.mais_vendidos || []).slice(0, 8);
  mkChart('chart-mais-vendidos', 'bar', {
    labels: items.map((p) => p.nome),
    datasets: [{ data: items.map((p) => p.qty), backgroundColor: barFill(C.amber), borderRadius: 6 }],
  }, { indexAxis: 'y', plugins: { tooltip: pctTip('vendidos', true) }, scales: { x: axisX(), y: axisYcat() } });
}

function prodRow(p, metric) {
  const val = metric === 'qty' ? `${nf(p.qty)} <span class="text-xs text-slate-400 font-normal">un.</span>` : brl(p.receita);
  return `<div class="flex items-center gap-3">
    <div class="min-w-0 flex-1"><p class="text-sm text-white truncate">${p.nome || '—'}</p>
      <p class="text-[11px] text-slate-500">${p.sku || ''}</p></div>
    <p class="font-display font-bold text-white tnum shrink-0">${val}</p></div>`;
}

function renderRanking(win) {
  $('rank-qty').innerHTML = (win.mais_vendidos || []).slice(0, 6).map((p) => prodRow(p, 'qty')).join('')
    || '<p class="text-sm text-slate-500">Sem vendas no período.</p>';
  $('rank-rev').innerHTML = (win.ranking_receita || []).slice(0, 6).map((p) => prodRow(p, 'rev')).join('')
    || '<p class="text-sm text-slate-500">Sem vendas no período.</p>';
}

function renderActions(win) {
  const arr = LOJA.acoes_pendentes || [];
  const wrap = $('loja-actions'); wrap.innerHTML = '';
  if (!arr.length) { wrap.innerHTML = '<p class="text-sm text-slate-500">Nenhuma ação pendente. 👏</p>'; return; }
  const ico = { reposicao: 'package-plus', pedido: 'truck', preco: 'tag', cliente: 'user-round' };
  arr.forEach((a) => {
    const col = PRIO[a.prioridade] || C.slate;
    const c = el('div', 'card rounded-2xl p-4 flex gap-4 items-start');
    c.innerHTML = `<div class="grid place-items-center w-9 h-9 rounded-lg shrink-0" style="background:${col}1f"><i data-lucide="${ico[a.tipo] || 'circle-dot'}" class="w-4.5 h-4.5" style="color:${col}"></i></div>
      <div class="min-w-0 flex-1"><div class="flex items-center gap-2 flex-wrap"><p class="font-semibold text-white">${a.titulo}</p>
        <span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${col}22;color:${col}">${a.prioridade || ''}</span></div>
        <p class="text-sm text-slate-400 mt-1">${a.detalhe || ''}</p></div>`;
    wrap.appendChild(c);
  });
}

// ---------- point-in-time (estoque, clientes, IA) ----------
function stockRow(p, extra) {
  return `<div class="flex items-center gap-3">
    <div class="min-w-0 flex-1"><p class="text-sm text-white truncate">${p.nome || '—'}</p>
      <p class="text-[11px] text-slate-500">${p.sku || ''}</p></div>
    <p class="text-xs text-slate-300 tnum shrink-0">${extra}</p></div>`;
}

function renderStock() {
  const e = LOJA.estoque || {};
  $('stock-zero').innerHTML = (e.zerado || []).slice(0, 8).map((p) => stockRow(p, 'esgotado')).join('')
    || '<p class="text-sm text-slate-500">Nada zerado. 🎉</p>';
  $('stock-low').innerHTML = (e.baixo || []).slice(0, 8).map((p) => stockRow(p, `${nf(p.estoque)} un.`)).join('')
    || '<p class="text-sm text-slate-500">Sem itens em alerta.</p>';
  $('stock-dead').innerHTML = (e.parado || []).slice(0, 8).map((p) => stockRow(p, `${nf(p.estoque)} un. parado`)).join('')
    || '<p class="text-sm text-slate-500">Sem estoque parado.</p>';
}

function renderCustomers() {
  const arr = LOJA.clientes_inativos || [];
  if (!arr.length) { $('customers').innerHTML = '<p class="text-sm text-slate-500">Nenhum cliente inativo no recorte.</p>'; return; }
  const rows = arr.slice(0, 30).map((c) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${c.nome_completo || '—'}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.dias_sem_comprar)} dias</td>
    <td class="py-2 pr-4 text-slate-400">${c.ultima_compra || '—'}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
    <td class="py-2 text-slate-300 tnum">${brl(c.total_gasto)}</td></tr>`).join('');
  $('customers').innerHTML = `<table class="w-full text-sm min-w-[560px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Sem comprar</th>
      <th class="pb-2 pr-4 font-medium">Última compra</th><th class="pb-2 pr-4 font-medium">Pedidos</th>
      <th class="pb-2 font-medium">Total gasto</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderAI() {
  const ai = LOJA.ai || {};
  const badge = $('loja-ai-badge');
  if (badge) badge.textContent = ai._source && String(ai._source).startsWith('gemini') ? 'IA · Gemini' : 'IA · fallback';
  const diag = ai.diagnostico || {};
  $('loja-diag-ok').innerHTML = (diag.funcionando || []).map(li).join('') || '<li class="text-slate-500">—</li>';
  $('loja-diag-bad').innerHTML = (diag.travando || []).map(li).join('') || '<li class="text-slate-500">—</li>';
  $('loja-gap').textContent = diag.maior_gap || '—';

  const wrap = $('loja-recs'); wrap.innerHTML = '';
  (ai.recomendacoes || []).forEach((r, i) => {
    const col = PRIO[r.impacto] || C.slate;
    const c = el('div', 'card rounded-2xl p-4 flex gap-4 items-start');
    c.innerHTML = `<div class="grid place-items-center w-8 h-8 rounded-lg shrink-0 font-display font-bold on-accent" style="background:${C.green}">${i + 1}</div>
      <div class="min-w-0 flex-1"><div class="flex items-center gap-2 flex-wrap"><p class="font-semibold text-white">${r.acao}</p>
        <span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${col}22;color:${col}">impacto ${r.impacto || '—'}</span></div>
        <p class="text-sm text-slate-400 mt-1">${r.justificativa || ''}</p></div>`;
    wrap.appendChild(c);
  });
}

// ---------- nav/spy/period ----------
function bindPeriods() {
  document.querySelectorAll('.period-btn').forEach((b) =>
    b.addEventListener('click', () => { LOJA_WINDOW = b.dataset.window; renderWindow(); }));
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
  LOJA_NAV.forEach(([id]) => { const s = $(id); if (s) obs.observe(s); });
}

boot();
