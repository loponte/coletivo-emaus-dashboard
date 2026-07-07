/* app-gestao.js — página Gestão (abas: Clientes · Vendas · Tráfego×Vendas · Produtos).
   Modelo Loja Integrada: produto-PAI (tipo "atributo") tem filhos = variações (tipo
   "atributo_opcao"), cada uma com sku/estoque/ativo/preço próprios. A aba Produtos mostra o
   produto principal e expande as variações no mesmo lugar — tudo SOMENTE LEITURA (Plano 051:
   o painel é espelho da Loja Integrada, não altera produto/estoque; escrita fica bloqueada no
   backend em api/loja_write.php). Lê via api/loja_proxy.php.
   Limitações da API LI: só filtra por ?ativo= e ?sku= (exato) — nome é IGNORADO. */

const GES_RO = (window.__ROLE === 'analitico' || window.__ROLE === 'social'); // somente leitura (o backend também bloqueia: loja_write.php exige admin/loja)
const GES_TABS_ALL = [
  ['clientes', 'Clientes',        'users'],
  ['vendas',   'Vendas',          'shopping-cart'],
  ['trafego',  'Tráfego × Vendas', 'trending-up'],
  ['produtos', 'Produtos',        'boxes'],
];
// abas por papel: social só vê o Tráfego×Vendas (decisão do operador 2026-07-06)
const GES_TABS = (window.__ROLE === 'social') ? GES_TABS_ALL.filter(([k]) => k === 'trafego') : GES_TABS_ALL;
let GES_TAB = (window.__ROLE === 'social') ? 'trafego' : 'clientes';
let LOJA = null;
let GA4 = null;           // cache do cruzamento tráfego×vendas (Plano 040)
let GA4_WIN = '30d';      // janela ativa da aba Tráfego
let GA4_RANGE = null;     // {de, ate} — intervalo custom da aba Tráfego (Plano 048)
let GA4_CAT = null;       // bucket de categoria selecionado na aba Tráfego (Plano 049)
const LOJA_URL = 'https://www.coletivoemaus.com';  // SEM www o site não carrega (operador, 2026-07-06)

/* ---------- helpers ---------- */
function gesTag(text, hex) {
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium" style="background:${hex}22;color:${hex};border:1px solid ${hex}55">${esc(text)}</span>`;
}
// nome "CAMISETA X Tamanho:P" → "CAMISETA X" (nome do pai)
function baseName(nome) { return String(nome || '').replace(/\s*Tamanho:.*$/i, '').trim(); }
// nome utilizável (lista vem com nome vazio em variações)
function prodNome(o) {
  const n = baseName(o.nome);
  if (n) return n;
  const ap = (o.apelido || '').replace(/^\//, '').replace(/-/g, ' ').trim();
  return ap || o.sku || ('produto ' + o.id);
}
// SKU base: tira o sufixo de grade (-p, -m, -gg, -xg, -pp…)
function baseSku(sku) { return String(sku || '').replace(/-[a-z0-9]{1,3}$/i, ''); }
// rótulo de tamanho da variação (do nome "Tamanho:X" ou do sufixo do sku)
function sizeLabel(o) {
  const m = String(o.nome || '').match(/Tamanho:\s*(.+)$/i);
  if (m) return m[1].trim();
  const s = String(o.sku || ''); const i = s.lastIndexOf('-');
  return i >= 0 ? s.slice(i + 1).toUpperCase() : '—';
}
function qtdDe(o) { const q = o.quantidade_disponivel != null ? o.quantidade_disponivel : (o.estoque_quantidade != null ? o.estoque_quantidade : o.quantidade); return q != null ? q : null; }

function postWrite(body) {
  // funil único de escrita — todo write da página passa por aqui (guard num lugar só; Plano 032 refina a UI)
  if (GES_RO) {
    alert('Seu papel é somente leitura — alterações são feitas pelos papéis admin/loja.');
    return Promise.resolve({ ok: false, error: 'somente leitura', status: 403 });
  }
  return fetch('api/loja_write.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => r.json()).catch(() => null);
}
async function lojaProxy(path) {
  const r = await fetch('api/loja_proxy.php?path=' + encodeURIComponent(path), { cache: 'no-store' });
  return r.json();
}
function flash(node, ok) {
  node.style.transition = 'background .4s';
  node.style.background = ok ? 'rgba(16,185,129,.18)' : 'rgba(239,68,68,.18)';
  setTimeout(() => { node.style.background = ''; }, 1200);
}
// busca um produto pelo SKU exato (a LI não filtra por nome)
async function produtoPorSku(sku) {
  const j = await lojaProxy('produto/?sku=' + encodeURIComponent(sku) + '&limit=1');
  return (j && j.data && j.data.objects && j.data.objects[0]) || null;
}
// busca por NOME/sku no índice do snapshot (a API da LI não filtra por nome) — só principais
function buscarIndice(q, limit) {
  q = (q || '').trim().toLowerCase();
  const idx = (LOJA && LOJA.produtos_index) || [];
  if (!q) return [];
  const out = [];
  for (const e of idx) {
    if (((e.nome || '') + ' ' + (e.sku || '')).toLowerCase().includes(q)) { out.push(e); if (out.length >= (limit || 60)) break; }
  }
  return out;
}
function idxToEstoqueParent(e) {
  return { baseSku: baseSku(e.sku) || e.sku, nome: e.nome, sku: e.sku, filhosSnap: [{ produto_id: String(e.id), sku: e.sku, nome: e.nome, estoque: null }] };
}
function idxToProdutoRow(e) {
  return { produto_id: String(e.id), nome: e.nome, sku: e.sku, ativo: !!e.ativo, comVariacao: true, filhos: [] };
}
// variações (filhos) de um produto-pai: fetch de cada filho em paralelo
async function fetchVariacoes(parentObj) {
  const uris = (parentObj && parentObj.filhos) || [];
  const res = await Promise.all(uris.map((uri) => {
    const id = String(uri).split('/').filter(Boolean).pop();
    return lojaProxy('produto/' + id).then((j) => (j && j.data) || null).catch(() => null);
  }));
  // estoque ao vivo de cada filho (produto_estoque/<id>)
  const withStock = await Promise.all(res.filter(Boolean).map(async (o) => {
    const e = await lojaProxy('produto_estoque/' + o.id).then((j) => (j && j.data) || null).catch(() => null);
    return { ...o, _qtd: e ? qtdDe(e) : qtdDe(o) };
  }));
  return withStock;
}

async function boot() {
  buildTopNav('gestao');
  buildGesMenu();
  bindShellControls();
  applyTheme(currentTheme(), false);
  setIdentity({ name: 'Coletivo Emaús', sub: 'Gestão' });
  loadIdentity();
  try { const r = await fetch('api/data.php?f=loja', { cache: 'no-store' }); if (r.ok) LOJA = await r.json(); } catch (_) {}
  scaffold();
  renderTab();
  lucide.createIcons();
}

// troca de aba num único ponto: mantém o menu do header sincronizado
function setGesTab(k) {
  GES_TAB = k;
  document.querySelectorAll('.ges-btn').forEach((x) => {
    const on = x.dataset.tab === k;
    x.classList.toggle('bg-brand-blue', on);
    x.classList.toggle('text-white', on);
    x.classList.toggle('text-slate-400', !on);
  });
  renderTab();
}

// popula o menu de abas no header (visível em todas as larguras, rolável no mobile)
function buildGesMenu() {
  const nav = $('ges-menu'); if (!nav) return;
  nav.innerHTML = '';
  GES_TABS.forEach(([k, label, ico]) => {
    const b = el('button',
      'ges-btn shrink-0 cursor-pointer px-3.5 py-2 text-sm rounded-lg '
      + (k === GES_TAB ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'));
    b.dataset.tab = k;
    b.addEventListener('click', () => setGesTab(k));
    b.innerHTML = `<i data-lucide="${ico}" class="w-4 h-4 inline -mt-0.5 mr-1"></i>${label}`;
    nav.appendChild(b);
  });
}

function scaffold() {
  $('content').innerHTML = `<div id="ges-body" class="mt-2"></div>`;
}
function renderTab() {
  if (GES_TAB === 'clientes') { $('ges-body').innerHTML = '<p class="text-sm text-slate-500 p-3">Clientes — em breve (Plano 029).</p>'; return; }
  if (GES_TAB === 'vendas')   { $('ges-body').innerHTML = '<p class="text-sm text-slate-500 p-3">Vendas — em breve (Plano 030).</p>'; return; }
  if (GES_TAB === 'trafego') return renderTrafego();
  if (GES_TAB === 'produtos') return renderProdutos();
}

/* ============ TRÁFEGO × VENDAS (GA4 × Loja — Plano 040) ============
   "Muito visto, pouco vendido" (revisar preço) e "converte bem, pouco visto"
   (jogar como anúncio). Conv% é PROXY: vendas por 100 visitas — o GA4 da loja
   não mede a compra; a venda vem da Loja Integrada. */
function nBR(n) { return Number(n || 0).toLocaleString('pt-BR'); }

// estoque como texto curto: esgotado (vermelho) fecha a decisão — sem venda por falta de
// estoque (não é preço); >0 = disponível (aí sim é preço/foto, ou vale anunciar).
function estTxt(r) {
  if (r.estoque == null) return '';
  return r.estoque <= 0
    ? ' · <span class="text-brand-red font-medium">esgotado</span>'
    : ' · ' + nBR(r.estoque) + ' em estoque';
}
function trafItem(r, i, accent, metricRight) {
  const url = LOJA_URL + (r.page || '');
  return `<div class="py-2 border-b border-line/40 last:border-0">
    <div class="flex items-center flex-wrap gap-2 gap-y-1">
      <button class="gtraf-exp shrink-0 p-1 -ml-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false"><i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i></button>
      <span class="text-[11px] text-slate-500 w-5 text-right tnum">${i + 1}</span>
      <div class="min-w-0 flex-1">
        <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(r.nome)}" class="text-sm text-slate-200 hover:text-brand-blue transition-colors break-words">${esc(r.nome)}</a>
        <p class="text-[11px] text-slate-500 tnum">${nBR(r.views)} visitas · ${nBR(r.sold)} ${r.sold === 1 ? 'venda' : 'vendas'}${estTxt(r)}</p>
      </div>
      ${gesTag(metricRight, accent)}
    </div>
    <div class="gtraf-detail hidden mt-2 pl-6"></div>
  </div>`;
}

// canais (channels) seguem no ga4.json — insumo do Plano 045; a faixa saiu da UI (2026-07-06)

// mapa page → linha de referência (nome/sku/ativo/estoque não variam por janela) — junta o
// que já foi carregado em qualquer janela do GA4 (Plano 048, base do modo intervalo)
function ga4PageInfo() {
  const wins = (GA4 || {}).windows || {};
  const info = {};
  Object.values(wins).forEach((w) => (w.cross || []).forEach((r) => { if (!info[r.page]) info[r.page] = r; }));
  return info;
}

// cruzamento client-side no modo intervalo (Plano 048) — replica collector/ga4_analyze.py::_cross_window
function ga4RangeCross(de, ate) {
  const daily = (GA4 || {}).daily || [];
  const info = ga4PageInfo();
  const cortes = (GA4 || {}).cortes || {};
  const MIN_VIEWS = cortes.min_views ?? 30, PV_HI = cortes.pv_hi ?? 0.6, PV_LO = cortes.pv_lo ?? 0.4,
    PC_HI = cortes.pc_hi ?? 0.6, PC_LO = cortes.pc_lo ?? 0.4, MIN_SOLD = cortes.min_sold_impulsionar ?? 2,
    CAP = cortes.top_quadrante ?? 20;

  const viewsByPage = {};
  daily.forEach((r) => { if (r.d >= de && r.d <= ate) viewsByPage[r.p] = (viewsByPage[r.p] || 0) + (r.v || 0); });

  const basesku_to_page = {};
  Object.values(info).forEach((r) => { if (r.sku) basesku_to_page[baseSku(r.sku)] = r.page; });

  const soldByPage = {};
  (LOJA?.pedidos || []).forEach((p) => {
    const d = String(p.data || '').slice(0, 10);
    if (d < de || d > ate) return;
    if (String(p.situacao || '').toLowerCase().includes('cancel')) return;
    (p.itens || []).forEach((it) => {
      const page = basesku_to_page[baseSku(it.sku)];
      if (!page) return;
      soldByPage[page] = (soldByPage[page] || 0) + (Number(it.qtd) || 0);
    });
  });

  const rows = [];
  Object.values(info).forEach((r) => {
    const views = viewsByPage[r.page] || 0;
    if (views < MIN_VIEWS) return;
    const sold = Math.round(soldByPage[r.page] || 0);
    rows.push({
      produto_id: r.produto_id, nome: r.nome, sku: r.sku, ativo: r.ativo, page: r.page,
      views, sold, conv_rate: views ? Math.round(sold / views * 10000) / 100 : 0, estoque: r.estoque,
      cats: r.cats || [], cats_fonte: r.cats_fonte,   // herdadas do cross de referência (Plano 049)
    });
  });

  const n = rows.length;
  if (n) {
    const sv = rows.map((r) => r.views).sort((a, b) => a - b);
    const sc = rows.map((r) => r.conv_rate).sort((a, b) => a - b);
    const denom = Math.max(n - 1, 1);
    const rank = (arr, v) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; } return lo; };
    rows.forEach((r) => {
      const pv = rank(sv, r.views) / denom, pc = rank(sc, r.conv_rate) / denom;
      r.pv = Math.round(pv * 1000) / 1000; r.pc = Math.round(pc * 1000) / 1000;
      r.score_revisar = Math.round(pv * (1 - pc) * 10000) / 10000;
      r.score_impulsionar = Math.round(pc * (1 - pv) * 10000) / 10000;
      r.quadrante = (pv >= PV_HI && pc <= PC_LO) ? 'muito_visto_pouco_vendido'
        : (pc >= PC_HI && pv <= PV_LO && r.sold >= MIN_SOLD) ? 'boa_conversao_pouca_visibilidade' : null;
    });
  }
  rows.sort((a, b) => b.views - a.views);
  const mv = rows.filter((r) => r.quadrante === 'muito_visto_pouco_vendido').sort((a, b) => b.score_revisar - a.score_revisar).slice(0, CAP);
  const bc = rows.filter((r) => r.quadrante === 'boa_conversao_pouca_visibilidade').sort((a, b) => b.score_impulsionar - a.score_impulsionar).slice(0, CAP);
  return { cross: rows, muito_visto_pouco_vendido: mv, boa_conversao_pouca_visibilidade: bc,
           categorias: categoriasAgg(rows), channels: [] };
}

// agregado por categoria/bucket a partir das linhas do cross (Plano 049) — espelha
// collector/ga4_analyze.py::analyze (buckets não-exclusivos: a soma pode superar o total)
function categoriasAgg(rows) {
  const agg = {};
  rows.forEach((r) => (r.cats || []).forEach((c) => {
    const a = agg[c] || (agg[c] = { categoria: c, produtos: 0, views: 0, sold: 0, receita: 0, estoque: 0 });
    a.produtos++; a.views += r.views; a.sold += r.sold; a.receita += (r.receita || 0); a.estoque += (r.estoque || 0);
  }));
  return Object.values(agg).map((a) => ({ ...a, conv_rate: a.views ? Math.round(a.sold / a.views * 10000) / 100 : 0 }))
    .sort((a, b) => b.views - a.views);
}

async function renderTrafego() {
  if (!GA4) {
    $('ges-body').innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando tráfego…</p>';
    try {
      const r = await fetch('api/data.php?f=ga4', { cache: 'no-store' });
      GA4 = r.ok ? await r.json() : { status: 'error', reason: 'HTTP ' + r.status };
    } catch (_) { GA4 = { status: 'error', reason: 'rede' }; }
  }
  drawTrafego();
}

// carrega a série diária sob demanda (Plano 058) — ga4.json não traz mais `daily`;
// só busca ga4_daily.json quando o usuário usa o intervalo custom.
async function ensureGa4Daily() {
  if (GA4 && Array.isArray(GA4.daily) && GA4.daily.length) return true;
  try {
    const r = await fetch('api/data.php?f=ga4_daily', { cache: 'no-store' });
    if (!r.ok) return false;
    const j = await r.json();
    if (GA4) GA4.daily = (j && j.daily) || [];
    return !!(GA4 && GA4.daily && GA4.daily.length);
  } catch (_) { return false; }
}

// Sugestões automáticas do Tráfego×Vendas (regras, sem IA). Calibrável.
const SUGEST = { estoque_alto: 20, top: 12 };  // "estoque alto" = parado com >= 20 un

function sugestoesTrafego(rows) {
  const est = (r) => (r.estoque == null ? 0 : r.estoque);
  const mv = rows.filter((r) => r.quadrante === 'muito_visto_pouco_vendido');
  // 1) Repor (gap): esgotado + muita visita → a venda trava por falta de estoque
  const repor = rows.filter((r) => est(r) <= 0)
    .sort((a, b) => b.views - a.views).slice(0, SUGEST.top);
  // 2) Promoção: muito visto/pouco vendido COM estoque alto parado → girar
  const promocao = mv.filter((r) => est(r) >= SUGEST.estoque_alto)
    .sort((a, b) => est(b) - est(a)).slice(0, SUGEST.top);
  // 3) Preço/página: muito visto/pouco vendido com estoque normal (baixo/médio)
  const preco = mv.filter((r) => est(r) > 0 && est(r) < SUGEST.estoque_alto)
    .sort((a, b) => (b.score_revisar || 0) - (a.score_revisar || 0)).slice(0, SUGEST.top);
  return { repor, promocao, preco };
}

function sugRow(r, i) {
  const url = LOJA_URL + (r.page || '');
  const est = (r.estoque == null) ? ''
    : (r.estoque <= 0 ? '<span class="text-brand-red font-medium">esgotado</span>'
                      : nBR(r.estoque) + ' em estoque');
  return `<div class="flex items-center gap-2 py-1.5 border-b border-line/40 last:border-0">
    <span class="text-[11px] text-slate-500 w-5 text-right tnum shrink-0">${i + 1}</span>
    <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="flex-1 min-w-0 text-sm text-slate-200 hover:text-brand-blue break-words">${esc(r.nome)}</a>
    <span class="text-[11px] text-slate-500 tnum shrink-0 text-right">${nBR(r.views)} visitas · ${nBR(r.sold)} ${r.sold === 1 ? 'venda' : 'vendas'}${est ? ' · ' + est : ''}</span>
  </div>`;
}

function sugBloco(titulo, hint, icone, cor, rows) {
  return `<div class="mb-4 last:mb-0">
    <div class="flex items-center gap-2 mb-0.5"><i data-lucide="${icone}" class="w-4 h-4" style="color:${cor}"></i>
      <h4 class="font-display font-semibold text-white text-sm">${titulo} <span class="text-slate-500 font-normal">(${rows.length})</span></h4></div>
    <p class="text-[11px] text-slate-500 mb-1.5">${hint}</p>
    <div>${rows.length ? rows.map(sugRow).join('') : '<p class="text-sm text-slate-500 py-2">Nada nesta janela.</p>'}</div>
  </div>`;
}

function drawTrafego() {
  const d = GA4 || {};
  if (d.status !== 'ok') {
    const msg = d.status === 'awaiting_credentials'
      ? 'Aguardando credencial do GA4 no servidor — o cruzamento roda localmente por ora.'
      : 'Tráfego indisponível' + (d.reason ? ' — ' + esc(d.reason) : '') + '.';
    $('ges-body').innerHTML = `<div class="card rounded-2xl p-5"><p class="text-sm text-slate-400">${msg}</p></div>`;
    return;
  }
  const wins = d.windows || {};
  if (!wins[GA4_WIN]) GA4_WIN = Object.keys(wins)[0] || '30d';
  let rangeNote = '';
  let w;
  if (GA4_RANGE && Array.isArray(d.daily) && d.daily.length) {
    let { de, ate } = GA4_RANGE;
    const days = d.daily.map((r) => r.d).sort();
    const min = days[0], max = days[days.length - 1];
    let clamped = false;
    if (de < min) { de = min; clamped = true; }
    if (ate > max) { ate = max; clamped = true; }
    w = ga4RangeCross(de, ate);
    const nDias = Math.round((new Date(ate + 'T00:00:00Z') - new Date(de + 'T00:00:00Z')) / 86400000) + 1;
    rangeNote = `intervalo ${dmy(de)} → ${dmy(ate)} · ${nDias} dia(s)` + (clamped ? ` · série cobre a partir de ${dmy(min)}` : '');
  } else {
    w = wins[GA4_WIN] || {};
  }
  const cats = w.categorias || [];
  const inCat = (r) => !GA4_CAT || (r.cats || []).includes(GA4_CAT);
  const mv = (w.muito_visto_pouco_vendido || []).filter(inCat);
  const bc = (w.boa_conversao_pouca_visibilidade || []).filter(inCat);
  const cross = (w.cross || []).filter(inCat);
  const catBtns = cats.map((c) => `<button data-cat="${esc(c.categoria)}" class="gcat-btn shrink-0 card rounded-xl px-3 py-2 text-left cursor-pointer hover:ring-1 hover:ring-brand-blue/40 ${GA4_CAT === c.categoria ? 'ring-1 ring-brand-blue bg-brand-blue/10' : ''}">
    <p class="text-xs font-medium text-white">${esc(c.categoria)}</p>
    <p class="text-[11px] text-slate-400 tnum">${nBR(c.views)} visitas · ${nBR(c.sold)} vendas · conv ${c.conv_rate}%</p>
  </button>`).join('');
  const winBtns = ['7d', '14d', '30d', '60d', '90d'].filter((k) => wins[k]).map((k) =>
    `<button data-gwin="${k}" class="gwin-btn cursor-pointer px-3 py-1.5 text-xs rounded-lg ${(!GA4_RANGE && k === GA4_WIN) ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${k}</button>`).join('');
  const sug = sugestoesTrafego(cross);

  $('ges-body').innerHTML = `
    <div class="flex flex-wrap items-center gap-2 mb-3">
      <div class="glass inline-flex p-1 rounded-xl gap-1" role="tablist" aria-label="Período">${winBtns}</div>
      <div class="flex items-center gap-2 text-sm flex-wrap">
        <input id="gtraf-de" type="date" value="${esc(GA4_RANGE?.de || '')}" class="bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue">
        <span class="text-slate-500">→</span>
        <input id="gtraf-ate" type="date" value="${esc(GA4_RANGE?.ate || '')}" class="bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue">
        <button id="gtraf-range-apply" class="cursor-pointer px-3 py-1.5 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25">Aplicar</button>
        <button id="gtraf-range-clear" class="cursor-pointer px-3 py-1.5 rounded-lg bg-ink-700/60 text-slate-300 hover:text-white ${GA4_RANGE ? '' : 'hidden'}">Limpar</button>
      </div>
      <span id="gtraf-range-note" class="text-xs text-brand-amber w-full sm:w-auto">${esc(rangeNote)}</span>
      <p class="text-[11px] text-slate-500 ml-1 w-full sm:w-auto">visitas do site (GA4) × vendas da Loja, na janela</p>
    </div>
    ${cats.length ? `<div class="flex gap-2 overflow-x-auto pb-1 mb-1" id="gtraf-cats">${catBtns}
      ${GA4_CAT ? `<button id="gtraf-cat-clear" class="shrink-0 px-3 py-2 text-xs rounded-xl text-slate-400 hover:text-white cursor-pointer">Todas</button>` : ''}
    </div>
    <p class="text-[11px] text-slate-600 mb-3">categorias não são exclusivas — um produto pode contar em mais de uma.</p>` : ''}
    <h3 class="font-display font-semibold text-white text-sm mb-2 flex items-center gap-2"><i data-lucide="repeat" class="w-4 h-4 text-brand-blue"></i>Conversões</h3>
    <div class="grid md:grid-cols-2 gap-3">
      <div class="card rounded-2xl p-4 min-w-0">
        <div class="flex items-center gap-2 mb-1"><i data-lucide="alert-triangle" class="w-4 h-4 text-brand-amber"></i><h3 class="font-display font-semibold text-white text-sm">Muito visto, pouco vendido</h3></div>
        <p class="text-[11px] text-slate-500 mb-2">Tráfego alto e quase nenhuma venda → revisar preço, foto ou página. Talvez não valha anúncio.</p>
        <div>${mv.length ? mv.map((r, i) => trafItem(r, i, C.amber, r.sold ? ('conv ' + r.conv_rate + '%') : 'sem venda')).join('') : '<p class="text-sm text-slate-500 py-3">Nada nesta janela.</p>'}</div>
      </div>
      <div class="card rounded-2xl p-4 min-w-0">
        <div class="flex items-center gap-2 mb-1"><i data-lucide="rocket" class="w-4 h-4 text-brand-green"></i><h3 class="font-display font-semibold text-white text-sm">Converte bem, pouco visto</h3></div>
        <p class="text-[11px] text-slate-500 mb-2">Vende bem com pouca visita → dar palco / jogar como anúncio.</p>
        <div>${bc.length ? bc.map((r, i) => trafItem(r, i, C.green, 'conv ' + r.conv_rate + '%')).join('') : '<p class="text-sm text-slate-500 py-3">Nada nesta janela.</p>'}</div>
      </div>
    </div>
    <details open class="card rounded-2xl p-4 mt-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="lightbulb" class="w-4 h-4 text-brand-amber"></i>O que fazer
        <span class="text-[11px] text-slate-500 font-normal ml-1">sugestões automáticas · tráfego × vendas × estoque, na janela</span>
      </summary>
      <div class="mt-3">
        ${sugBloco('Repor estoque', 'Muita procura e esgotado — a venda trava por falta de estoque, não por preço.', 'package', C.red, sug.repor)}
        ${sugBloco('Sugerir promoção', 'Estoque alto parado com muita visita e pouca saída — girar com promoção.', 'tag', C.amber, sug.promocao)}
        ${sugBloco('Revisar preço / página', 'Muito visto, pouco vendido, com estoque — provável preço, foto ou página.', 'pencil', C.blue, sug.preco)}
        <!-- espaço p/ crescer: novos blocos de sugestão entram aqui -->
      </div>
    </details>
    <details class="card rounded-2xl p-4 mt-3">
      <summary class="cursor-pointer text-sm text-slate-300">Todos os produtos com tráfego (${cross.length}) · por visitas</summary>
      <div class="mt-3 overflow-x-auto"><table class="w-full text-sm min-w-[640px]">
        <thead><tr class="text-left text-[11px] uppercase tracking-wider text-slate-500"><th class="py-1 pr-3"></th><th class="py-1 pr-3">Produto</th><th class="py-1 pr-3 text-right">Visitas</th><th class="py-1 pr-3 text-right">Vendas</th><th class="py-1 pr-3 text-right">Conv%</th><th class="py-1 pr-3 text-right">Estoque</th></tr></thead>
        <tbody>${cross.map((r) => `<tr class="border-t border-line/40"><td class="py-1.5 pr-1"><button class="gtraf-exp p-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false"><i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i></button></td><td class="py-1.5 pr-3"><a href="${LOJA_URL}${esc(r.page)}" target="_blank" rel="noopener noreferrer" class="text-slate-200 hover:text-brand-blue">${esc(r.nome)}</a></td><td class="py-1.5 pr-3 text-right tnum text-slate-300">${nBR(r.views)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-300">${nBR(r.sold)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-400">${r.conv_rate}</td><td class="py-1.5 pr-3 text-right tnum ${r.estoque <= 0 ? 'text-brand-red' : 'text-slate-400'}">${r.estoque <= 0 ? 'esgotado' : nBR(r.estoque)}</td></tr><tr><td colspan="6" class="gtraf-detail hidden px-3 pb-2"></td></tr>`).join('')}</tbody>
      </table></div>
    </details>
    <p class="text-[11px] text-slate-600 mt-3">Conversão = vendas por 100 visitas (proxy — o GA4 da loja não mede a compra; a venda vem da Loja Integrada). Listas ranqueadas e limitadas; cortes calibráveis.</p>`;

  document.querySelectorAll('.gwin-btn').forEach((b) => b.addEventListener('click', () => { GA4_WIN = b.dataset.gwin; GA4_RANGE = null; drawTrafego(); }));
  document.querySelectorAll('.gcat-btn').forEach((b) => b.addEventListener('click', () => { GA4_CAT = (GA4_CAT === b.dataset.cat) ? null : b.dataset.cat; drawTrafego(); }));
  const catClear = $('gtraf-cat-clear');
  if (catClear) catClear.addEventListener('click', () => { GA4_CAT = null; drawTrafego(); });
  const apply = $('gtraf-range-apply');
  if (apply) apply.addEventListener('click', async () => {
    const de = $('gtraf-de').value, ate = $('gtraf-ate').value;
    if (!de || !ate) { alert('Escolha as duas datas (de e até).'); return; }
    if (de > ate) { alert('A data inicial não pode ser maior que a final.'); return; }
    apply.textContent = 'Carregando…'; apply.disabled = true;
    const ok = await ensureGa4Daily();
    apply.textContent = 'Aplicar'; apply.disabled = false;
    if (!ok) { alert('Não consegui carregar o histórico diário do tráfego.'); return; }
    GA4_RANGE = { de, ate }; drawTrafego();
  });
  const clear = $('gtraf-range-clear');
  if (clear) clear.addEventListener('click', () => { GA4_RANGE = null; drawTrafego(); });
  document.querySelectorAll('.gtraf-exp').forEach((b) => b.addEventListener('click', () => toggleTrafVariacoes(b)));
  lucide.createIcons();
}

// Estoque por variação AO VIVO no Tráfego (Plano 050) — leitura pura; cache por produto na sessão da aba.
const TRAF_VARS = {};   // produto_id -> vars carregadas
async function toggleTrafVariacoes(btn) {
  const det = btn.closest('div, td').parentElement.querySelector('.gtraf-detail')
    || btn.closest('tr').nextElementSibling?.querySelector('.gtraf-detail');
  if (!det) return;
  const chev = btn.querySelector('svg, i');   // lucide.createIcons() troca <i data-lucide> por <svg>
  const open = det.classList.contains('hidden');
  det.classList.toggle('hidden', !open);
  chev.style.transform = open ? 'rotate(90deg)' : '';
  btn.setAttribute('aria-expanded', String(open));
  if (!open || det.dataset.loaded) return;
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando estoque por tamanho…</p>';
  let vars = TRAF_VARS[btn.dataset.pid];
  if (!vars) {
    const pai = await produtoPorSku(btn.dataset.sku);
    if (pai && pai.filhos && pai.filhos.length) vars = await fetchVariacoes(pai);
    else if (pai) { const e = await lojaProxy('produto_estoque/' + pai.id).then((j) => (j && j.data) || null).catch(() => null); vars = [{ ...pai, _qtd: e ? qtdDe(e) : null }]; }
    TRAF_VARS[btn.dataset.pid] = vars || [];
  }
  det.innerHTML = (vars && vars.length)
    ? `<div class="overflow-x-auto">${varTableRO(vars)}</div><p class="text-[11px] text-slate-600 mt-1">estoque ao vivo da Loja Integrada · somente leitura</p>`
    : '<p class="text-xs text-slate-500 py-2">Não achei as variações desse produto ao vivo.</p>';
  det.dataset.loaded = '1';
  lucide.createIcons();
}

function filtrarLocal(rows, q, draw) {
  q = (q || '').trim().toLowerCase();
  draw(q ? rows.filter((r) => ((r.nome || '') + ' ' + (r.sku || '')).toLowerCase().includes(q)) : rows);
}

/* ====================== PRODUTOS — espelho ao vivo, somente leitura (Plano 051) ======================
   Decisão do operador 2026-07-06: o painel NÃO altera produto/estoque — só mostra o que está
   na Loja Integrada. Sem criar/editar/excluir/ativar; o backend também recusa (loja_write.php). */
let PROD_FILTRO = 'todos';
let PROD_ROWS = [];
let PROD_OFFSET = 0;    // offset bruto na LI (conta objetos crus, antes do filtro local)
let PROD_TOTAL = null;  // meta.total_count da LI; null = a API não devolveu meta nesta consulta

function renderProdutos() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <div class="flex gap-1" id="prod-filtros">
          <button data-f="todos"    class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white">Todos</button>
          <button data-f="ativos"   class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Ativos</button>
          <button data-f="inativos" class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Inativos</button>
        </div>
        <input id="prod-busca" placeholder="buscar por nome ou SKU · Enter busca no catálogo" class="flex-1 min-w-[200px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="prod-recarregar" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Recarregar</button>
        ${gesTag('espelho ao vivo · somente leitura', C.cyan)}
      </div>
      <p class="text-[11px] text-slate-500">Espelho da Loja Integrada. Para alterar estoque/produto, use o painel da própria LI. Sem busca: principais ao vivo (use <b>Ativos</b> p/ evitar rascunhos). Digitando: busca por <b>nome</b> no catálogo. Clique no produto para ver o estoque por tamanho.</p>
    </div>
    <div class="card rounded-2xl p-2 sm:p-4 mt-3 overflow-x-auto"><div id="prod-list"><p class="text-sm text-slate-500 p-3">Carregando…</p></div></div>
    <div class="text-center mt-3"><button id="prod-mais" class="hidden cursor-pointer px-4 py-2 rounded-lg bg-ink-700/60 text-slate-300 hover:text-white text-sm">Carregar mais</button></div>`;
  document.querySelectorAll('.pf-btn').forEach((b) => b.addEventListener('click', () => {
    PROD_FILTRO = b.dataset.f;
    document.querySelectorAll('.pf-btn').forEach((x) => { const on = x.dataset.f === PROD_FILTRO; x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on); });
    carregarProdutos(true);
  }));
  $('prod-recarregar').addEventListener('click', () => carregarProdutos(true));
  $('prod-mais').addEventListener('click', () => carregarProdutos(false));
  $('prod-busca').addEventListener('input', () => {
    const q = $('prod-busca').value.trim();
    drawProdutos(q ? buscarIndice(q).map(idxToProdutoRow) : PROD_ROWS);
  });
  $('prod-busca').addEventListener('keydown', (e) => { if (e.key === 'Enter') buscaProdutoSku($('prod-busca').value.trim()); });
  carregarProdutos(true);
}

// carrega principais ao vivo, paginando por offset. reset=true zera e busca a 1ª página.
async function carregarProdutos(reset) {
  if (reset) { PROD_ROWS = []; PROD_OFFSET = 0; PROD_TOTAL = null; }
  if (reset) $('prod-list').innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando…</p>';
  const limit = 80;
  let path = `produto/?limit=${limit}&offset=${PROD_OFFSET}`;
  if (PROD_FILTRO === 'ativos') path += '&ativo=true';
  if (PROD_FILTRO === 'inativos') path += '&ativo=false';
  const j = await lojaProxy(path);
  const objs = (j && j.data && j.data.objects) || [];
  const meta = j && j.data && j.data.meta;
  if (meta && typeof meta.total_count === 'number') PROD_TOTAL = meta.total_count;
  PROD_OFFSET += objs.length;
  // só produtos principais: normal + pai (atributo). Esconde filhos (atributo_opcao) e removidos (lixeira).
  const novos = objs.filter((o) => o.tipo !== 'atributo_opcao' && !o.removido)
    .map((o) => ({ produto_id: String(o.id), nome: prodNome(o), sku: o.sku || '', ativo: !!o.ativo, comVariacao: o.tipo === 'atributo', filhos: o.filhos || [] }));
  PROD_ROWS = reset ? novos : PROD_ROWS.concat(novos);
  drawProdutos(PROD_ROWS);
  // sem meta.total_count: heurística — página cheia sugere que ainda há mais (Plano 051)
  const podeMais = PROD_TOTAL != null ? PROD_OFFSET < PROD_TOTAL : objs.length === limit;
  $('prod-mais').classList.toggle('hidden', !podeMais);
}

async function buscaProdutoSku(q) {
  if (!q) { drawProdutos(PROD_ROWS); return; }
  const m = buscarIndice(q);                              // Enter por NOME (índice) primeiro
  if (m.length) { drawProdutos(m.map(idxToProdutoRow)); return; }
  const o = await produtoPorSku(q);                       // senão, SKU exato ao vivo
  if (!o) { $('prod-list').innerHTML = `<p class="text-sm text-slate-500 p-3">Nenhum produto com SKU exato “${esc(q)}”.</p>`; return; }
  drawProdutos([{ produto_id: String(o.id), nome: prodNome(o), sku: o.sku || '', ativo: !!o.ativo, comVariacao: o.tipo === 'atributo', filhos: o.filhos || [] }]);
}

function drawProdutos(rows) {
  const list = $('prod-list');
  if (!rows.length) { list.innerHTML = '<p class="text-sm text-slate-500 p-3">Nenhum produto no filtro.</p>'; return; }
  list.innerHTML = rows.map((p, i) => `
    <div class="prod-parent border-b border-line" data-sku="${esc(p.sku)}" data-i="${i}">
      <div class="flex items-center gap-3 py-3 px-2">
        <button class="prod-exp flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer hover:opacity-80">
          <i data-lucide="chevron-right" class="prod-chev w-4 h-4 text-slate-400 transition-transform shrink-0"></i>
          <span class="flex-1 min-w-0"><span class="text-white">${esc(p.nome)}</span>
            <span class="block text-[11px] text-slate-500">${esc(p.sku)}${p.comVariacao ? ' · com variações' : ''}</span></span>
        </button>
        <span class="prod-status">${p.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</span>
        <span class="es-tot text-[11px] text-slate-500 tnum w-20 text-right shrink-0">…</span>
      </div>
      <div class="prod-detail hidden pb-3 px-2"></div>
    </div>`).join('');
  list.querySelectorAll('.prod-parent').forEach((node) => {
    const row = rows[+node.dataset.i];
    node.querySelector('.prod-exp').addEventListener('click', () => toggleProdutoParent(node, row));
  });
  lucide.createIcons();
}

// expand = variações (ou o próprio produto, se não tiver) somente leitura, com estoque ao vivo.
async function toggleProdutoParent(node, row) {
  const det = node.querySelector('.prod-detail');
  const chev = node.querySelector('.prod-chev');
  if (!det.classList.contains('hidden')) { det.classList.add('hidden'); chev.style.transform = ''; return; }
  chev.style.transform = 'rotate(90deg)'; det.classList.remove('hidden');
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando variações ao vivo…</p>';
  const pai = await produtoPorSku(row.sku);
  let vars = pai && pai.filhos && pai.filhos.length ? await fetchVariacoes(pai) : [];
  if (!vars.length && pai) {
    const e = await lojaProxy('produto_estoque/' + pai.id).then((j) => (j && j.data) || null).catch(() => null);
    vars = [{ ...pai, _qtd: e ? qtdDe(e) : null }];
  }
  if (!vars.length) { det.innerHTML = '<p class="text-xs text-slate-500 py-2">Produto não encontrado ao vivo.</p>'; return; }
  det.innerHTML = varTableRO(vars);
  const tot = vars.reduce((s, o) => s + (o._qtd || 0), 0);
  const totEl = node.querySelector('.es-tot');
  totEl.textContent = tot <= 0 ? 'esgotado' : nf(tot) + ' un';
  totEl.className = 'es-tot text-[11px] tnum w-20 text-right shrink-0 ' + (tot <= 0 ? 'text-brand-red' : 'text-slate-400');
}

// Tabela de variações SOMENTE LEITURA (Planos 051/050): tamanho · SKU · estoque · status.
function varTableRO(vars) {
  const tot = vars.reduce((s, o) => s + (o._qtd || 0), 0);
  return `<table class="w-full text-sm min-w-[420px]"><tbody>
    ${vars.map((o) => `<tr class="border-t border-line/60">
      <td class="py-2 pr-3 w-16">${gesTag(sizeLabel(o), C.slate)}</td>
      <td class="py-2 pr-3 text-slate-400 text-[11px]">${esc(o.sku || '')}</td>
      <td class="py-2 pr-3 text-right tnum ${(o._qtd || 0) <= 0 ? 'text-brand-red' : 'text-slate-200'}">${(o._qtd || 0) <= 0 ? 'esgotado' : nf(o._qtd) + ' un'}</td>
      <td class="py-2 pl-3">${o.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</td>
    </tr>`).join('')}
    <tr class="border-t border-line"><td class="py-2 pr-3 text-[11px] text-slate-500" colspan="2">total</td>
      <td class="py-2 pr-3 text-right tnum font-semibold ${tot <= 0 ? 'text-brand-red' : 'text-white'}">${nf(tot)} un</td><td></td></tr>
  </tbody></table>`;
}

boot();
