/* app-gestao.js — página Gestão (abas: Clientes · Vendas · Estoque · Produtos · Criar produto).
   Modelo Loja Integrada: produto-PAI (tipo "atributo") tem filhos = variações (tipo
   "atributo_opcao"), cada uma com sku/estoque/ativo/preço próprios. As abas mostram o
   produto principal e expandem as variações no mesmo lugar.
   Escreve via api/loja_write.php (preview→confirma→grava); lê via api/loja_proxy.php.
   Limitações da API LI: só filtra por ?ativo= e ?sku= (exato) — nome é IGNORADO. */

const GES_RO = (window.__ROLE === 'analitico'); // somente leitura (o backend também bloqueia: loja_write.php exige admin/loja)
const GES_TABS = [
  ['clientes', 'Clientes',        'users'],
  ['vendas',   'Vendas',          'shopping-cart'],
  ['trafego',  'Tráfego × Vendas', 'trending-up'],
  ['estoque',  'Estoque',         'package'],
  ['produtos', 'Produtos',        'boxes'],
  ['criar',    'Criar produto',   'plus-square'],
].filter(([k]) => !(GES_RO && k === 'criar'));
let GES_TAB = 'clientes';
let LOJA = null;
let GA4 = null;           // cache do cruzamento tráfego×vendas (Plano 040)
let GA4_WIN = '30d';      // janela ativa da aba Tráfego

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
// gera SKU estilo Loja Integrada: 9 caracteres maiúsculos
function gerarSku() {
  const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'; let s = '';
  for (let i = 0; i < 9; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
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
  bindShellControls();
  applyTheme(currentTheme(), false);
  setIdentity({ name: 'Coletivo Emaús', sub: 'Gestão' });
  loadIdentity();
  try { const r = await fetch('api/data.php?f=loja', { cache: 'no-store' }); if (r.ok) LOJA = await r.json(); } catch (_) {}
  scaffold();
  bindTabs();
  renderTab();
  lucide.createIcons();
}

function scaffold() {
  $('content').innerHTML = `
    <div class="flex gap-1 flex-wrap" id="ges-tabs">
      ${GES_TABS.map(([k, label, ico]) => `<button data-tab="${k}" class="ges-btn cursor-pointer px-4 py-2 text-sm rounded-lg ${k === GES_TAB ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}"><i data-lucide="${ico}" class="w-4 h-4 inline -mt-0.5 mr-1"></i>${label}</button>`).join('')}
    </div>
    <div id="ges-body" class="mt-2"></div>`;
}
function bindTabs() {
  document.querySelectorAll('.ges-btn').forEach((b) => b.addEventListener('click', () => {
    GES_TAB = b.dataset.tab;
    document.querySelectorAll('.ges-btn').forEach((x) => {
      const on = x.dataset.tab === GES_TAB;
      x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
    });
    renderTab();
  }));
}
function renderTab() {
  if (GES_TAB === 'clientes') { $('ges-body').innerHTML = '<p class="text-sm text-slate-500 p-3">Clientes — em breve (Plano 029).</p>'; return; }
  if (GES_TAB === 'vendas')   { $('ges-body').innerHTML = '<p class="text-sm text-slate-500 p-3">Vendas — em breve (Plano 030).</p>'; return; }
  if (GES_TAB === 'trafego') return renderTrafego();
  if (GES_TAB === 'estoque') return renderEstoque();
  if (GES_TAB === 'produtos') return renderProdutos();
  if (GES_TAB === 'criar') return renderCriar();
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
  const url = 'https://coletivoemaus.com' + (r.page || '');
  return `<div class="flex items-center gap-3 py-2 border-b border-line/40 last:border-0">
    <span class="text-[11px] text-slate-500 w-5 text-right tnum">${i + 1}</span>
    <div class="min-w-0 flex-1">
      <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="text-sm text-slate-200 hover:text-brand-blue transition-colors truncate block">${esc(r.nome)}</a>
      <p class="text-[11px] text-slate-500 tnum">${nBR(r.views)} visitas · ${nBR(r.sold)} ${r.sold === 1 ? 'venda' : 'vendas'}${estTxt(r)}</p>
    </div>
    ${gesTag(metricRight, accent)}
  </div>`;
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
  const w = wins[GA4_WIN] || {};
  const mv = w.muito_visto_pouco_vendido || [];
  const bc = w.boa_conversao_pouca_visibilidade || [];
  const cross = w.cross || [];
  const winBtns = ['7d', '30d', '90d'].filter((k) => wins[k]).map((k) =>
    `<button data-gwin="${k}" class="gwin-btn cursor-pointer px-3 py-1.5 text-xs rounded-lg ${k === GA4_WIN ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${k}</button>`).join('');
  const chan = (w.channels || []).slice(0, 6).map((c) =>
    `<span class="text-[11px] text-slate-400">${esc(c.channel)} <b class="text-slate-200 tnum">${nBR(c.sessions)}</b></span>`).join('<span class="text-slate-600 mx-1">·</span>');

  $('ges-body').innerHTML = `
    <div class="flex items-center gap-2 flex-wrap mb-3">
      <div class="flex gap-1">${winBtns}</div>
      <p class="text-[11px] text-slate-500 ml-1">visitas do site (GA4) × vendas da Loja, na janela</p>
    </div>
    ${chan ? `<div class="card rounded-2xl px-4 py-2.5 mb-3 flex flex-wrap items-center gap-x-1 gap-y-1"><span class="text-[10px] uppercase tracking-wider text-slate-500 mr-2">de onde vem</span>${chan}</div>` : ''}
    <div class="grid md:grid-cols-2 gap-3">
      <div class="card rounded-2xl p-4">
        <div class="flex items-center gap-2 mb-1"><i data-lucide="alert-triangle" class="w-4 h-4 text-brand-amber"></i><h3 class="font-display font-semibold text-white text-sm">Muito visto, pouco vendido</h3></div>
        <p class="text-[11px] text-slate-500 mb-2">Tráfego alto e quase nenhuma venda → revisar preço, foto ou página. Talvez não valha anúncio.</p>
        <div>${mv.length ? mv.map((r, i) => trafItem(r, i, C.amber, r.sold ? ('conv ' + r.conv_rate + '%') : 'sem venda')).join('') : '<p class="text-sm text-slate-500 py-3">Nada nesta janela.</p>'}</div>
      </div>
      <div class="card rounded-2xl p-4">
        <div class="flex items-center gap-2 mb-1"><i data-lucide="rocket" class="w-4 h-4 text-brand-green"></i><h3 class="font-display font-semibold text-white text-sm">Converte bem, pouco visto</h3></div>
        <p class="text-[11px] text-slate-500 mb-2">Vende bem com pouca visita → dar palco / jogar como anúncio.</p>
        <div>${bc.length ? bc.map((r, i) => trafItem(r, i, C.green, 'conv ' + r.conv_rate + '%')).join('') : '<p class="text-sm text-slate-500 py-3">Nada nesta janela.</p>'}</div>
      </div>
    </div>
    <details class="card rounded-2xl p-4 mt-3">
      <summary class="cursor-pointer text-sm text-slate-300">Todos os produtos com tráfego (${cross.length}) · por visitas</summary>
      <div class="mt-3 overflow-x-auto"><table class="w-full text-sm">
        <thead><tr class="text-left text-[11px] uppercase tracking-wider text-slate-500"><th class="py-1 pr-3">Produto</th><th class="py-1 pr-3 text-right">Visitas</th><th class="py-1 pr-3 text-right">Vendas</th><th class="py-1 pr-3 text-right">Conv%</th><th class="py-1 pr-3 text-right">Estoque</th></tr></thead>
        <tbody>${cross.map((r) => `<tr class="border-t border-line/40"><td class="py-1.5 pr-3"><a href="https://coletivoemaus.com${esc(r.page)}" target="_blank" rel="noopener noreferrer" class="text-slate-200 hover:text-brand-blue">${esc(r.nome)}</a></td><td class="py-1.5 pr-3 text-right tnum text-slate-300">${nBR(r.views)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-300">${nBR(r.sold)}</td><td class="py-1.5 pr-3 text-right tnum text-slate-400">${r.conv_rate}</td><td class="py-1.5 pr-3 text-right tnum ${r.estoque <= 0 ? 'text-brand-red' : 'text-slate-400'}">${r.estoque <= 0 ? 'esgotado' : nBR(r.estoque)}</td></tr>`).join('')}</tbody>
      </table></div>
    </details>
    <p class="text-[11px] text-slate-600 mt-3">Conversão = vendas por 100 visitas (proxy — o GA4 da loja não mede a compra; a venda vem da Loja Integrada). Listas ranqueadas e limitadas; cortes calibráveis.</p>`;

  document.querySelectorAll('.gwin-btn').forEach((b) => b.addEventListener('click', () => { GA4_WIN = b.dataset.gwin; drawTrafego(); }));
  lucide.createIcons();
}

function filtrarLocal(rows, q, draw) {
  q = (q || '').trim().toLowerCase();
  draw(q ? rows.filter((r) => ((r.nome || '') + ' ' + (r.sku || '')).toLowerCase().includes(q)) : rows);
}

/* ====================== ESTOQUE (Planos 025 + variações) ====================== */
// agrupa o snapshot (variações com estoque baixo/zerado) por SKU-base → produtos principais
function estoqueParents() {
  const e = (LOJA && LOJA.estoque) || {};
  const map = new Map();
  [...(e.zerado || []), ...(e.baixo || []), ...(e.parado || [])].forEach((p) => {
    const bs = baseSku(p.sku) || String(p.produto_id || '');
    if (!map.has(bs)) map.set(bs, { baseSku: bs, nome: baseName(p.nome) || p.nome, sku: bs, filhosSnap: [] });
    map.get(bs).filhosSnap.push({ produto_id: String(p.produto_id || ''), sku: p.sku, nome: p.nome, estoque: p.estoque });
  });
  return [...map.values()];
}

function renderEstoque() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <input id="es-busca" placeholder="buscar por nome ou SKU · Enter busca no catálogo" class="flex-1 min-w-[200px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="es-buscar" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Buscar SKU exato</button>
      </div>
      <p class="text-[11px] text-slate-500">Sem busca: produtos que importam (estoque baixo/zerado/parado). Digitando: busca por <b>nome</b> em todo o catálogo (${(LOJA && LOJA.produtos_index || []).length} produtos). Clique no produto para abrir as <b>variações</b> e ajustar o estoque de cada tamanho ao vivo.</p>
    </div>
    <div class="card rounded-2xl p-2 sm:p-4 mt-3 overflow-x-auto"><div id="es-list"></div></div>`;
  drawEstoque(estoqueParents());
  $('es-buscar').addEventListener('click', buscaEstoqueSku);
  $('es-busca').addEventListener('input', () => {
    const q = $('es-busca').value.trim();
    drawEstoque(q ? buscarIndice(q).map(idxToEstoqueParent) : estoqueParents());
  });
  $('es-busca').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') buscaEstoqueSku(); });
  lucide.createIcons();
}

function drawEstoque(parents) {
  const list = $('es-list');
  if (!parents.length) { list.innerHTML = '<p class="text-sm text-slate-500 p-3">Nenhum produto. Use a busca por SKU.</p>'; return; }
  list.innerHTML = parents.map((p, i) => `
    <div class="es-parent border-b border-line" data-bsku="${esc(p.baseSku)}" data-i="${i}">
      <div class="flex items-center gap-2">
        <button class="es-head flex-1 min-w-0 flex items-center gap-3 py-3 px-2 text-left hover:bg-ink-700/30 rounded-lg cursor-pointer">
          <i data-lucide="chevron-right" class="es-chev w-4 h-4 text-slate-400 transition-transform shrink-0"></i>
          <span class="flex-1 min-w-0"><span class="text-white">${esc(p.nome || p.baseSku)}</span>
            <span class="block text-[11px] text-slate-500">${esc(p.baseSku)} · ${p.filhosSnap.length} no snapshot</span></span>
          <span class="text-[11px] text-slate-500 shrink-0">ver variações</span>
        </button>
        <button class="es-edit shrink-0 text-[11px] px-3 py-1.5 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 cursor-pointer">Editar</button>
      </div>
      <div class="es-detail hidden pb-3 px-2"></div>
    </div>`).join('');
  list.querySelectorAll('.es-parent').forEach((node) => {
    const parent = parents[+node.dataset.i];
    node.querySelector('.es-head').addEventListener('click', () => toggleEstoqueParent(node, parent));
    node.querySelector('.es-edit').addEventListener('click', () => abrirEstoqueEditor(parent));
  });
  lucide.createIcons();
}
// Estoque → editor completo: acha o produto-pai pelo SKU base (fallback: 1º filho do snapshot)
async function abrirEstoqueEditor(parent) {
  $('ges-body').innerHTML = '<p class="text-sm text-slate-500 p-3">Abrindo editor…</p>';
  const pai = await produtoPorSku(parent.baseSku);
  if (pai) return abrirEditor(String(pai.id), 'estoque');
  const pid = parent.filhosSnap && parent.filhosSnap[0] && parent.filhosSnap[0].produto_id;
  if (pid) return abrirEditor(pid, 'estoque');
  alert('Não achei o produto.'); renderEstoque();
}

async function toggleEstoqueParent(node, parent) {
  const det = node.querySelector('.es-detail');
  const chev = node.querySelector('.es-chev');
  if (!det.classList.contains('hidden')) { det.classList.add('hidden'); chev.style.transform = ''; return; }
  chev.style.transform = 'rotate(90deg)';
  det.classList.remove('hidden');
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando variações ao vivo…</p>';
  // tenta o pai pelo SKU base; se tiver filhos, usa-os; senão usa os do snapshot
  const pai = await produtoPorSku(parent.baseSku);
  let variacoes;
  if (pai && pai.filhos && pai.filhos.length) variacoes = await fetchVariacoes(pai);
  else variacoes = await Promise.all(parent.filhosSnap.map(async (f) => {
    const e = await lojaProxy('produto_estoque/' + f.produto_id).then((j) => (j && j.data) || null).catch(() => null);
    return { id: f.produto_id, sku: f.sku, nome: f.nome, _qtd: e ? qtdDe(e) : f.estoque };
  }));
  if (!variacoes.length) { det.innerHTML = '<p class="text-xs text-slate-500 py-2">Sem variações encontradas.</p>'; return; }
  det.innerHTML = `<table class="w-full text-sm min-w-[560px]"><tbody>${variacoes.map(estoqueVarRow).join('')}</tbody></table>`;
  det.querySelectorAll('tr[data-pid]').forEach(bindEstoqueVarRow);
}

function estoqueVarRow(o) {
  const q = o._qtd;
  return `<tr class="border-t border-line/60" data-pid="${esc(String(o.id))}">
    <td class="py-2 pr-3 w-16">${gesTag(sizeLabel(o), C.slate)}</td>
    <td class="py-2 pr-3 text-slate-400 text-[11px]">${esc(o.sku || '')}</td>
    <td class="py-2 pr-3 text-slate-300 tnum es-cur">${q != null ? nf(q) : 'n/d'}</td>
    <td class="py-2 pr-3"><div class="inline-flex items-center gap-1">
      <button class="es-dec cursor-pointer w-7 h-7 rounded bg-ink-700/60 text-white">−</button>
      <input class="es-qtd w-16 text-center bg-ink-700/60 border border-line rounded px-1 py-1 text-sm text-white" type="number" min="0" value="${q != null ? q : 0}">
      <button class="es-inc cursor-pointer w-7 h-7 rounded bg-ink-700/60 text-white">+</button></div></td>
    <td class="py-2"><button class="es-save cursor-pointer text-[11px] px-3 py-1.5 rounded-lg bg-brand-green/15 text-brand-green hover:bg-brand-green/25">Salvar</button></td></tr>`;
}

function bindEstoqueVarRow(tr) {
  const pid = tr.dataset.pid;
  const qInput = tr.querySelector('.es-qtd');
  tr.querySelector('.es-inc').addEventListener('click', () => { qInput.value = (parseInt(qInput.value, 10) || 0) + 1; });
  tr.querySelector('.es-dec').addEventListener('click', () => { qInput.value = Math.max(0, (parseInt(qInput.value, 10) || 0) - 1); });
  tr.querySelector('.es-save').addEventListener('click', () => salvarEstoque(tr, pid));
}

async function salvarEstoque(tr, pid) {
  const qtd = parseInt(tr.querySelector('.es-qtd').value, 10);
  if (!(qtd >= 0)) { alert('Quantidade inválida.'); return; }
  const prev = await postWrite({ action: 'set_estoque', produto_id: pid, quantidade: qtd, live: 0 });
  if (!prev || !prev.ok) { alert('Falha no preview: ' + (prev && prev.error || '—')); return; }
  if (!confirm(`Gravar estoque = ${qtd} dessa variação na Loja Integrada?`)) return;
  const res = await postWrite({ action: 'set_estoque', produto_id: pid, quantidade: qtd, live: 1 });
  if (res && res.ok) { tr.querySelector('.es-cur').textContent = nf(qtd); flash(tr, true); }
  else { flash(tr, false); alert('Não gravou: HTTP ' + (res && res.status || '?')); }
}

async function buscaEstoqueSku() {
  const q = ($('es-busca').value || '').trim();
  if (!q) { drawEstoque(estoqueParents()); return; }
  const m = buscarIndice(q);                              // Enter por NOME (índice) primeiro
  if (m.length) { drawEstoque(m.map(idxToEstoqueParent)); return; }
  const pai = await produtoPorSku(q);                     // senão, SKU exato ao vivo
  if (!pai) { $('es-list').innerHTML = `<p class="text-sm text-slate-500 p-3">Nenhum produto com SKU exato “${esc(q)}”.</p>`; return; }
  drawEstoque([{ baseSku: pai.sku, nome: prodNome(pai), sku: pai.sku, filhosSnap: [{ produto_id: String(pai.id), sku: pai.sku, nome: pai.nome, estoque: null }] }]);
}

/* ====================== PRODUTOS (Planos 026 + variações) ====================== */
let PROD_FILTRO = 'todos';
let PROD_ROWS = [];

function renderProdutos(skipLoad) {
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
      </div>
      <p class="text-[11px] text-slate-500">Sem busca: principais ao vivo (use <b>Ativos</b> p/ evitar rascunhos). Digitando: busca por <b>nome</b> no catálogo. Clique no produto para abrir as <b>variações</b> e ativar/inativar cada uma.</p>
    </div>
    <div class="card rounded-2xl p-2 sm:p-4 mt-3 overflow-x-auto"><div id="prod-list"><p class="text-sm text-slate-500 p-3">Carregando…</p></div></div>`;
  document.querySelectorAll('.pf-btn').forEach((b) => b.addEventListener('click', () => {
    PROD_FILTRO = b.dataset.f;
    document.querySelectorAll('.pf-btn').forEach((x) => { const on = x.dataset.f === PROD_FILTRO; x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on); });
    carregarProdutos();
  }));
  $('prod-recarregar').addEventListener('click', carregarProdutos);
  $('prod-busca').addEventListener('input', () => {
    const q = $('prod-busca').value.trim();
    drawProdutos(q ? buscarIndice(q).map(idxToProdutoRow) : PROD_ROWS);
  });
  $('prod-busca').addEventListener('keydown', (e) => { if (e.key === 'Enter') buscaProdutoSku($('prod-busca').value.trim()); });
  if (!skipLoad) carregarProdutos();
}

async function carregarProdutos() {
  const list = $('prod-list'); list.innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando…</p>';
  let path = 'produto/?limit=80';
  if (PROD_FILTRO === 'ativos') path += '&ativo=true';
  if (PROD_FILTRO === 'inativos') path += '&ativo=false';
  const j = await lojaProxy(path);
  const objs = (j && j.data && j.data.objects) || [];
  // só produtos principais: normal + pai (atributo). Esconde filhos (atributo_opcao) e removidos (lixeira).
  PROD_ROWS = objs.filter((o) => o.tipo !== 'atributo_opcao' && !o.removido)
    .map((o) => ({ produto_id: String(o.id), nome: prodNome(o), sku: o.sku || '', ativo: !!o.ativo, comVariacao: o.tipo === 'atributo', filhos: o.filhos || [] }));
  drawProdutos(PROD_ROWS);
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
    <div class="prod-parent border-b border-line" data-pid="${esc(p.produto_id)}" data-ativo="${p.ativo ? 1 : 0}" data-var="${p.comVariacao ? 1 : 0}" data-i="${i}">
      <div class="flex items-center gap-3 py-3 px-2">
        ${p.comVariacao
          ? `<button class="prod-exp flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer hover:opacity-80"><i data-lucide="chevron-right" class="prod-chev w-4 h-4 text-slate-400 transition-transform"></i><span class="flex-1 min-w-0"><span class="text-white">${esc(p.nome)}</span><span class="block text-[11px] text-slate-500">${esc(p.sku)} · com variações</span></span></button>`
          : `<span class="flex-1 min-w-0 pl-6"><span class="text-white">${esc(p.nome)}</span><span class="block text-[11px] text-slate-500">${esc(p.sku)}</span></span>`}
        <span class="prod-status">${p.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</span>
        ${p.comVariacao ? '' : `<button class="prod-toggle cursor-pointer text-[11px] px-3 py-1.5 rounded-lg ${p.ativo ? 'bg-brand-red/15 text-brand-red hover:bg-brand-red/25' : 'bg-brand-green/15 text-brand-green hover:bg-brand-green/25'}">${p.ativo ? 'Inativar' : 'Ativar'}</button>`}
        <button class="prod-edit cursor-pointer text-[11px] px-3 py-1.5 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25">Editar</button>
        <button class="prod-del cursor-pointer text-[11px] px-2 py-1.5 rounded-lg bg-brand-red/10 text-brand-red hover:bg-brand-red/25" title="Excluir (envia p/ lixeira da loja)"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
      </div>
      <div class="prod-detail hidden pb-3 px-2"></div>
    </div>`).join('');
  list.querySelectorAll('.prod-parent').forEach((node) => {
    const row = rows[+node.dataset.i];
    if (row.comVariacao) node.querySelector('.prod-exp').addEventListener('click', () => toggleProdutoParent(node, row));
    else node.querySelector('.prod-toggle').addEventListener('click', () => toggleAtivo(node, row.produto_id, node.querySelector('.prod-status'), node.querySelector('.prod-toggle')));
    node.querySelector('.prod-edit').addEventListener('click', () => abrirEditor(row.produto_id, 'produtos'));
    node.querySelector('.prod-del').addEventListener('click', () => excluirProduto(node, row));
  });
  lucide.createIcons();
}

// "Excluir" = soft-delete na LI (removido=true); a API recusa DELETE de verdade.
async function excluirProduto(node, row) {
  if (!confirm(`Excluir “${row.nome}” (SKU ${row.sku})?\n\nVai para a LIXEIRA da Loja Integrada — some do catálogo, mas dá pra restaurar lá. A API não apaga de vez.`)) return;
  const res = await postWrite({ action: 'delete_produto', produto_id: row.produto_id, live: 1 });
  if (res && res.ok) {
    PROD_ROWS = PROD_ROWS.filter((r) => r.produto_id !== row.produto_id);
    node.remove();
  } else {
    flash(node, false);
    alert('Não excluiu: HTTP ' + (res && res.status || '?') + (res && res.data ? ' — ' + JSON.stringify(res.data).slice(0, 200) : ''));
  }
}

async function toggleProdutoParent(node, row) {
  const det = node.querySelector('.prod-detail');
  const chev = node.querySelector('.prod-chev');
  if (!det.classList.contains('hidden')) { det.classList.add('hidden'); chev.style.transform = ''; return; }
  chev.style.transform = 'rotate(90deg)'; det.classList.remove('hidden');
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando variações…</p>';
  const pai = await produtoPorSku(row.sku);
  let vars = pai && pai.filhos && pai.filhos.length ? await fetchVariacoes(pai) : [];
  if (!vars.length && pai) vars = [pai];   // produto sem variação: linha única (toggle do próprio)
  if (!vars.length) { det.innerHTML = '<p class="text-xs text-slate-500 py-2">Produto não encontrado ao vivo.</p>'; return; }
  det.innerHTML = `<table class="w-full text-sm min-w-[520px]"><tbody>${vars.map(produtoVarRow).join('')}</tbody></table>`;
  det.querySelectorAll('tr[data-pid]').forEach((tr) => {
    tr.querySelector('.pv-toggle').addEventListener('click', () => toggleAtivo(tr, tr.dataset.pid, tr.querySelector('.pv-status'), tr.querySelector('.pv-toggle')));
  });
}

function produtoVarRow(o) {
  const ativo = !!o.ativo;
  return `<tr class="border-t border-line/60" data-pid="${esc(String(o.id))}" data-ativo="${ativo ? 1 : 0}">
    <td class="py-2 pr-3 w-16">${gesTag(sizeLabel(o), C.slate)}</td>
    <td class="py-2 pr-3 text-slate-400 text-[11px]">${esc(o.sku || '')}</td>
    <td class="py-2 pr-3 text-slate-400 text-[11px] tnum">${o._qtd != null ? nf(o._qtd) + ' un' : ''}</td>
    <td class="py-2 pr-3 pv-status">${ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</td>
    <td class="py-2"><button class="pv-toggle cursor-pointer text-[11px] px-3 py-1.5 rounded-lg ${ativo ? 'bg-brand-red/15 text-brand-red hover:bg-brand-red/25' : 'bg-brand-green/15 text-brand-green hover:bg-brand-green/25'}">${ativo ? 'Inativar' : 'Ativar'}</button></td></tr>`;
}

// toggle ativo de um produto/variação (servidor faz read-modify-write PUT)
async function toggleAtivo(node, pid, statusEl, btn) {
  const novo = node.dataset.ativo === '1' ? false : true;
  const prev = await postWrite({ action: 'set_ativo', produto_id: pid, ativo: novo, live: 0 });
  if (!prev || !prev.ok) { alert('Falha no preview: ' + (prev && prev.error || '—')); return; }
  if (!confirm(`${novo ? 'ATIVAR' : 'INATIVAR'} esse item na Loja Integrada?`)) return;
  const res = await postWrite({ action: 'set_ativo', produto_id: pid, ativo: novo, live: 1 });
  if (res && res.ok) {
    node.dataset.ativo = novo ? '1' : '0';
    statusEl.innerHTML = novo ? gesTag('ativo', C.green) : gesTag('inativo', C.red);
    btn.textContent = novo ? 'Inativar' : 'Ativar';
    btn.className = btn.className.replace(/bg-brand-(red|green)\/15 text-brand-(red|green) hover:bg-brand-(red|green)\/25/, novo ? 'bg-brand-red/15 text-brand-red hover:bg-brand-red/25' : 'bg-brand-green/15 text-brand-green hover:bg-brand-green/25');
    flash(node, true);
  } else { flash(node, false); alert('Não gravou: HTTP ' + (res && res.status || '?')); }
}

/* ====================== CRIAR PRODUTO ====================== */
function renderCriar() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-5 max-w-lg space-y-4">
      <h3 class="font-medium text-white">Criar produto na Loja Integrada</h3>
      <label class="block"><span class="text-[11px] text-slate-400">Nome *</span>
        <input id="cr-nome" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue"></label>
      <label class="block"><span class="text-[11px] text-slate-400">Código do produto (SKU) *</span>
        <div class="mt-1 flex gap-2">
          <input id="cr-sku" class="flex-1 bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
          <button id="cr-gerar" class="cursor-pointer px-3 py-2 rounded-lg bg-ink-700/60 text-slate-300 hover:text-white text-sm inline-flex items-center gap-1"><i data-lucide="refresh-cw" class="w-4 h-4"></i>Gerar</button>
        </div></label>
      <label class="inline-flex items-center gap-2 text-sm text-slate-300"><input id="cr-ativo" type="checkbox" class="accent-brand-blue"> Já criar como ativo</label>
      <div id="cr-result" class="hidden text-sm rounded-lg p-3"></div>
      <button id="cr-criar" class="cursor-pointer w-full px-3 py-2 rounded-lg bg-brand-green/15 text-brand-green hover:bg-brand-green/25 text-sm font-medium">Pré-visualizar e criar</button>
      <p class="text-[11px] text-slate-500">Cria o produto e abre o <b>editor completo</b> — lá você preenche preço, estoque, descrição, embalagem, códigos, categoria/marca, fiscal e SEO, tudo pelo painel. Criar tamanhos/variações e enviar imagens são os próximos passos (precisam de um teste controlado).</p>
    </div>`;
  $('cr-gerar').addEventListener('click', () => { $('cr-sku').value = gerarSku(); });
  $('cr-criar').addEventListener('click', criarProduto);
  lucide.createIcons();
}

async function criarProduto() {
  const nome = ($('cr-nome').value || '').trim();
  const sku = ($('cr-sku').value || '').trim();
  const ativo = $('cr-ativo').checked;
  const r = $('cr-result');
  if (!nome) { alert('Nome é obrigatório.'); return; }
  if (!sku) { alert('SKU é obrigatório na Loja Integrada (clique “Gerar”).'); return; }
  const body = { action: 'create_produto', nome, sku, ativo, live: 0 };
  const prev = await postWrite(body);
  if (!prev || !prev.ok) { r.className = 'text-sm rounded-lg p-3 bg-brand-red/15 text-brand-red'; r.classList.remove('hidden'); r.textContent = 'Falha no preview.'; return; }
  r.className = 'text-sm rounded-lg p-3 bg-ink-700/50 text-slate-300'; r.classList.remove('hidden');
  r.textContent = 'Vai criar: ' + JSON.stringify(prev.preview.body);
  if (!confirm(`Criar o produto "${nome}" (SKU ${sku}) na Loja Integrada?`)) return;
  const res = await postWrite({ ...body, live: 1 });
  if (res && res.ok) {
    const novoId = (res.data && res.data.id) || null;
    $('cr-nome').value = ''; $('cr-sku').value = '';
    if (novoId) { abrirEditor(novoId, 'criar'); return; }   // cai na página de edição do produto novo
    r.className = 'text-sm rounded-lg p-3 bg-brand-green/15 text-brand-green'; r.classList.remove('hidden'); r.textContent = 'Criado ✓.';
  } else {
    r.className = 'text-sm rounded-lg p-3 bg-brand-red/15 text-brand-red';
    r.textContent = 'Não criou: HTTP ' + (res && res.status || '?') + (res && res.data ? ' — ' + JSON.stringify(res.data).slice(0, 300) : '');
  }
}

/* ====================== EDITOR DE PRODUTO (Fase 1: campos) ====================== */
let EDIT_OBJ = null;
let CATS = null, MARCAS = null;

function uriId(uri) { return String(uri || '').split('/').filter(Boolean).pop(); }
async function carregarCatsMarcas() {
  if (CATS && MARCAS) return;
  const [c, m] = await Promise.all([lojaProxy('categoria/?limit=200'), lojaProxy('marca/?limit=50')]);
  const raw = (c && c.data && c.data.objects) || [];
  const nomeById = {}, paiById = {};
  raw.forEach((x) => { nomeById[String(x.id)] = x.nome || ('cat ' + x.id); paiById[String(x.id)] = x.categoria_pai ? uriId(x.categoria_pai) : null; });
  const pathOf = (id) => { const parts = []; let cur = id, g = 0; while (cur && g++ < 6) { parts.unshift(nomeById[cur] || cur); cur = paiById[cur]; } return parts.join(' › '); };
  CATS = raw.map((x) => ({ id: String(x.id), nome: pathOf(String(x.id)) })).sort((a, b) => a.nome.localeCompare(b.nome));
  MARCAS = ((m && m.data && m.data.objects) || []).map((x) => ({ id: String(x.id), nome: x.nome || ('marca ' + x.id) }));
}

async function abrirEditor(produtoId, voltar) {
  $('ges-body').innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando produto…</p>';
  const [j] = await Promise.all([lojaProxy('produto/' + produtoId), carregarCatsMarcas()]);
  const o = (j && j.data) || null;
  if (!o) { $('ges-body').innerHTML = `<p class="text-sm text-brand-red p-3">Produto não encontrado.</p>`; return; }
  // produto simples tem estoque próprio; produto com variações guarda estoque por tamanho (tabela de variações)
  if (o.tipo !== 'atributo') { const e = await lojaProxy('produto_estoque/' + o.id); o._qtd = (e && e.data) ? qtdDe(e.data) : null; }
  EDIT_OBJ = o;
  renderEditor(o, voltar);
}
function fIn(id, label, val, type, attrs) {
  return `<label class="block"><span class="text-[11px] text-slate-400">${label}</span>
    <input id="${id}" type="${type || 'text'}" ${attrs || ''} value="${esc(val == null ? '' : String(val))}" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue"></label>`;
}
function fChk(id, label, on) {
  return `<label class="inline-flex items-center gap-2 text-sm text-slate-300"><input id="${id}" type="checkbox" class="accent-brand-blue" ${on ? 'checked' : ''}> ${label}</label>`;
}
function numOrNull(id) { const v = ($(id).value || '').trim(); return v === '' ? null : Number(v); }

const ICMS_ORIGENS = [['', '— não definir —'], ['0', '0 — Nacional'], ['1', '1 — Estrangeira (importação direta)'], ['2', '2 — Estrangeira (mercado interno)'], ['3', '3 — Nacional, importação > 40%'], ['4', '4 — Nacional (processo produtivo básico)'], ['5', '5 — Nacional, importação ≤ 40%'], ['6', '6 — Estrangeira (import. direta, sem similar)'], ['7', '7 — Estrangeira (mercado interno, sem similar)'], ['8', '8 — Nacional, importação > 70%']];
function renderEditor(o, voltar) {
  const curMarca = uriId(o.marca);
  const curCats = new Set((o.categorias || []).map(uriId));
  const curIcms = o.icms_origin_code == null ? '' : String(o.icms_origin_code);
  const icmsOpts = ICMS_ORIGENS.map(([v, l]) => `<option value="${v}" ${curIcms === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
  $('ges-body').innerHTML = `
    <div class="flex items-center gap-3 mb-3">
      <button id="ed-voltar" class="cursor-pointer text-slate-300 hover:text-white inline-flex items-center gap-1 text-sm"><i data-lucide="arrow-left" class="w-4 h-4"></i>Voltar</button>
      <h2 class="font-display text-lg font-bold text-white truncate">${esc(prodNome(o))}</h2>
      <span class="ml-auto shrink-0">${o.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</span>
    </div>
    <div id="ed-result" class="hidden text-sm rounded-lg p-3 mb-3"></div>
    <div class="grid gap-4 lg:grid-cols-2">
      <div class="card rounded-2xl p-5 space-y-4 lg:col-span-2">
        <h3 class="font-medium text-white">Informações principais</h3>
        ${fIn('ed-nome', 'Nome *', o.nome)}
        <div><span class="text-[11px] text-slate-400">Descrição</span>
          <div class="mt-1 mb-1 flex gap-1">
            <button type="button" data-cmd="bold" class="ed-rt cursor-pointer w-8 h-8 rounded bg-ink-700/60 text-white font-bold">B</button>
            <button type="button" data-cmd="italic" class="ed-rt cursor-pointer w-8 h-8 rounded bg-ink-700/60 text-white italic">I</button>
            <button type="button" data-cmd="insertUnorderedList" class="ed-rt cursor-pointer w-8 h-8 rounded bg-ink-700/60 text-white">•</button>
            <button type="button" data-cmd="removeFormat" class="ed-rt cursor-pointer px-2 h-8 rounded bg-ink-700/60 text-slate-300 text-[11px]">limpar</button>
          </div>
          <div id="ed-desc" contenteditable="true" class="min-h-[120px] w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue overflow-auto">${o.descricao_completa || ''}</div></div>
        <div class="flex flex-wrap gap-4">
          ${fChk('ed-ativo', 'Ativo (à venda)', o.ativo)}
          ${fChk('ed-destaque', 'Em destaque', o.destaque)}
          ${fChk('ed-usado', 'Produto usado', o.usado)}
          ${fChk('ed-gerest', 'Gerenciar estoque', o.estoque_gerenciado)}
        </div>
      </div>
      <div class="card rounded-2xl p-5 space-y-4">
        <h3 class="font-medium text-white">Preços</h3>
        ${fIn('ed-pcusto', 'Preço de custo (R$)', o.preco_custo, 'number', 'step="0.01" min="0"')}
        ${fIn('ed-pcheio', 'Preço de venda (R$)', o.preco_cheio, 'number', 'step="0.01" min="0"')}
        ${fIn('ed-ppromo', 'Preço promocional (R$)', o.preco_promocional, 'number', 'step="0.01" min="0"')}
        ${fChk('ed-sobconsulta', 'Preço sob consulta', o.preco_sob_consulta)}
      </div>
      <div class="card rounded-2xl p-5 space-y-4">
        <h3 class="font-medium text-white">Códigos</h3>
        ${fIn('ed-sku', 'SKU', o.sku)}
        ${fIn('ed-gtin', 'GTIN', o.gtin)}
        ${fIn('ed-mpn', 'MPN', o.mpn)}
        ${fIn('ed-ncm', 'NCM', o.ncm)}
      </div>
      <div class="card rounded-2xl p-5 space-y-4">
        <h3 class="font-medium text-white">Embalagem</h3>
        <div class="grid grid-cols-2 gap-3">
          ${fIn('ed-peso', 'Peso (kg)', o.peso, 'number', 'step="0.001" min="0"')}
          ${fIn('ed-altura', 'Altura (cm)', o.altura, 'number', 'step="0.1" min="0"')}
          ${fIn('ed-largura', 'Largura (cm)', o.largura, 'number', 'step="0.1" min="0"')}
          ${fIn('ed-prof', 'Profundidade (cm)', o.profundidade, 'number', 'step="0.1" min="0"')}
        </div>
      </div>
      <div class="card rounded-2xl p-5 space-y-4">
        <h3 class="font-medium text-white">Organização na loja</h3>
        <label class="block"><span class="text-[11px] text-slate-400">Marca</span>
          <select id="ed-marca" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
            <option value="">— nenhuma —</option>
            ${(MARCAS || []).map((m) => `<option value="${m.id}" ${curMarca === m.id ? 'selected' : ''}>${esc(m.nome)}</option>`).join('')}
          </select></label>
        <label class="block"><span class="text-[11px] text-slate-400">Categorias (Ctrl/Cmd p/ várias)</span>
          <select id="ed-cats" multiple size="8" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
            ${(CATS || []).map((c) => `<option value="${c.id}" ${curCats.has(c.id) ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}
          </select></label>
      </div>
      <div class="card rounded-2xl p-5 space-y-4">
        <h3 class="font-medium text-white">SEO</h3>
        ${fIn('ed-seotitle', 'Título SEO', o.seo_title)}
        <label class="block"><span class="text-[11px] text-slate-400">Descrição SEO</span>
          <textarea id="ed-seodesc" rows="3" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">${esc(o.seo_description || '')}</textarea></label>
      </div>
      <div class="card rounded-2xl p-5 space-y-4">
        <h3 class="font-medium text-white">Estoque & fiscal</h3>
        ${o.tipo !== 'atributo'
      ? fIn('ed-estoque', 'Estoque (unidades)', o._qtd, 'number', 'min="0" step="1"')
      : '<p class="text-[11px] text-slate-500">Produto com variações: o estoque é por tamanho — ajuste na tabela de variações abaixo.</p>'}
        <label class="block"><span class="text-[11px] text-slate-400">Origem da mercadoria (ICMS)</span>
          <select id="ed-icms" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">${icmsOpts}</select></label>
        <p class="text-[11px] text-slate-500">“Tipo de produção” fica de fora por ora — a loja não usa esse campo e o valor aceito pela API não está confirmado.</p>
      </div>
    </div>
    <div id="ed-variacoes" class="mt-4"></div>
    <div class="mt-4 flex flex-wrap gap-2 items-center">
      <button id="ed-salvar" class="cursor-pointer px-4 py-2.5 rounded-lg bg-brand-green/15 text-brand-green hover:bg-brand-green/25 text-sm font-medium">Salvar alterações</button>
      <span class="text-[11px] text-slate-500">Salva os campos do produto. Imagens vêm na próxima fase. Grava com confirmação.</span>
    </div>`;
  $('ed-voltar').addEventListener('click', () => { GES_TAB = (voltar === 'criar' ? 'produtos' : (voltar || 'produtos')); document.querySelectorAll('.ges-btn').forEach((x) => { const on = x.dataset.tab === GES_TAB; x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on); }); renderTab(); });
  $('ed-salvar').addEventListener('click', salvarEditor);
  document.querySelectorAll('.ed-rt').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); document.execCommand(b.dataset.cmd, false, null); $('ed-desc').focus(); }));
  if (o.tipo === 'atributo') renderVariacoesEditor(o);
  lucide.createIcons();
}

/* Variações no editor (Fase 3): editar preço/promo/estoque/status de cada tamanho. */
function numFrom(el) { const v = (el.value || '').trim(); return v === '' ? null : Number(v); }
async function renderVariacoesEditor(o) {
  const box = $('ed-variacoes');
  box.innerHTML = '<div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-2">Variações</h3><p class="text-xs text-slate-500">Carregando variações ao vivo…</p></div>';
  const vars = await fetchVariacoes(o);
  if (!vars.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="card rounded-2xl p-5 overflow-x-auto">
    <h3 class="font-medium text-white mb-3">Variações (${vars.length})</h3>
    <table class="w-full text-sm min-w-[680px]"><thead><tr class="text-[11px] text-slate-500 text-left">
      <th class="pb-2 pr-2">Tamanho</th><th class="pr-2">SKU</th><th class="pr-2">Preço</th><th class="pr-2">Promo</th><th class="pr-2">Estoque</th><th class="pr-2">Status</th><th></th></tr></thead>
      <tbody>${vars.map(edVarRow).join('')}</tbody></table>
    <p class="text-[11px] text-slate-500 mt-3">Adicionar tamanho novo: próxima fase (precisa de um teste controlado de criação de variação).</p></div>`;
  box.querySelectorAll('tr[data-pid]').forEach(bindEdVarRow);
  lucide.createIcons();
}
function edVarRow(o) {
  const ativo = !!o.ativo;
  return `<tr class="border-t border-line/60" data-pid="${esc(String(o.id))}" data-ativo="${ativo ? 1 : 0}">
    <td class="py-2 pr-2">${gesTag(sizeLabel(o), C.slate)}</td>
    <td class="py-2 pr-2 text-slate-400 text-[11px]">${esc(o.sku || '')}</td>
    <td class="py-2 pr-2"><input class="edv-preco w-20 bg-ink-700/60 border border-line rounded px-2 py-1 text-white" type="number" step="0.01" min="0" value="${o.preco_cheio != null ? o.preco_cheio : ''}"></td>
    <td class="py-2 pr-2"><input class="edv-promo w-20 bg-ink-700/60 border border-line rounded px-2 py-1 text-white" type="number" step="0.01" min="0" value="${o.preco_promocional != null ? o.preco_promocional : ''}"></td>
    <td class="py-2 pr-2"><input class="edv-est w-16 bg-ink-700/60 border border-line rounded px-2 py-1 text-white" type="number" min="0" value="${o._qtd != null ? o._qtd : 0}"></td>
    <td class="py-2 pr-2 edv-status">${ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</td>
    <td class="py-2"><div class="flex gap-1">
      <button class="edv-salvar text-[11px] px-2.5 py-1 rounded bg-brand-green/15 text-brand-green hover:bg-brand-green/25 cursor-pointer">Salvar</button>
      <button class="edv-toggle text-[11px] px-2.5 py-1 rounded ${ativo ? 'bg-brand-red/15 text-brand-red hover:bg-brand-red/25' : 'bg-brand-green/15 text-brand-green hover:bg-brand-green/25'} cursor-pointer">${ativo ? 'Inativar' : 'Ativar'}</button>
    </div></td></tr>`;
}
function bindEdVarRow(tr) {
  const pid = tr.dataset.pid;
  tr.querySelector('.edv-salvar').addEventListener('click', () => salvarVariacao(tr, pid));
  tr.querySelector('.edv-toggle').addEventListener('click', () => toggleAtivo(tr, pid, tr.querySelector('.edv-status'), tr.querySelector('.edv-toggle')));
}
async function salvarVariacao(tr, pid) {
  const preco = numFrom(tr.querySelector('.edv-preco'));
  const promo = numFrom(tr.querySelector('.edv-promo'));
  const est = parseInt(tr.querySelector('.edv-est').value, 10);
  if (!confirm('Salvar preço/estoque dessa variação na Loja Integrada?')) return;
  let ok = true;
  const r1 = await postWrite({ action: 'update_produto', produto_id: pid, fields: { preco_cheio: preco, preco_promocional: promo }, live: 1 });
  if (!r1 || !r1.ok) ok = false;
  if (est >= 0) { const r2 = await postWrite({ action: 'set_estoque', produto_id: pid, quantidade: est, live: 1 }); if (!r2 || !r2.ok) ok = false; }
  flash(tr, ok); if (!ok) alert('Algo não gravou — confira.');
}

async function salvarEditor() {
  const o = EDIT_OBJ; if (!o) return;
  const fields = {
    nome: $('ed-nome').value.trim(),
    descricao_completa: $('ed-desc').innerHTML,
    sku: $('ed-sku').value.trim(),
    preco_custo: numOrNull('ed-pcusto'),
    preco_cheio: numOrNull('ed-pcheio'),
    preco_promocional: numOrNull('ed-ppromo'),
    preco_sob_consulta: $('ed-sobconsulta').checked,
    ativo: $('ed-ativo').checked,
    destaque: $('ed-destaque').checked,
    usado: $('ed-usado').checked,
    estoque_gerenciado: $('ed-gerest').checked,
    gtin: $('ed-gtin').value.trim(),
    mpn: $('ed-mpn').value.trim(),
    ncm: $('ed-ncm').value.trim(),
    peso: numOrNull('ed-peso'),
    altura: numOrNull('ed-altura'),
    largura: numOrNull('ed-largura'),
    profundidade: numOrNull('ed-prof'),
    seo_title: $('ed-seotitle').value.trim(),
    seo_description: $('ed-seodesc').value,
    marca: $('ed-marca').value ? '/api/v1/marca/' + $('ed-marca').value : null,
    categorias: Array.from($('ed-cats').selectedOptions).map((op) => '/api/v1/categoria/' + op.value),
    icms_origin_code: $('ed-icms').value === '' ? null : $('ed-icms').value,
  };
  if (!fields.nome) { alert('Nome é obrigatório.'); return; }
  const r = $('ed-result');
  const prev = await postWrite({ action: 'update_produto', produto_id: String(o.id), fields, live: 0 });
  if (!prev || !prev.ok) { r.className = 'text-sm rounded-lg p-3 mb-3 bg-brand-red/15 text-brand-red'; r.classList.remove('hidden'); r.textContent = 'Falha no preview: ' + (prev && prev.error || '—'); return; }
  if (!confirm('Salvar as alterações na Loja Integrada?')) return;
  const res = await postWrite({ action: 'update_produto', produto_id: String(o.id), fields, live: 1 });
  if (res && res.ok) {
    // estoque do produto simples mora em endpoint próprio (produto_estoque) — grava junto, sem novo confirm
    let estMsg = '';
    if (o.tipo !== 'atributo' && $('ed-estoque')) {
      const q = parseInt($('ed-estoque').value, 10);
      if (Number.isFinite(q) && q >= 0 && q !== o._qtd) {
        const re = await postWrite({ action: 'set_estoque', produto_id: String(o.id), quantidade: q, live: 1 });
        if (re && re.ok) { o._qtd = q; estMsg = ' · estoque: ' + q; } else { estMsg = ' · ⚠ estoque não gravou'; }
      }
    }
    r.className = 'text-sm rounded-lg p-3 mb-3 bg-brand-green/15 text-brand-green'; r.classList.remove('hidden');
    r.textContent = 'Salvo na Loja Integrada ✓' + estMsg;
    if (res.data && res.data.id) { res.data._qtd = o._qtd; EDIT_OBJ = res.data; }
  } else {
    r.className = 'text-sm rounded-lg p-3 mb-3 bg-brand-red/15 text-brand-red'; r.classList.remove('hidden');
    r.textContent = 'Não salvou: HTTP ' + (res && res.status || '?') + (res && res.data ? ' — ' + JSON.stringify(res.data).slice(0, 300) : '');
  }
}

boot();
