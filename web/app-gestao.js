/* app-gestao.js — página Gestão Loja (abas: Estoque · Produtos · Criar produto).
   Lê ao vivo via api/loja_proxy.php e grava na Loja Integrada via api/loja_write.php
   (preview → confirma → grava). Depende só dos helpers base do app-shared.js
   ($, esc, nf, C, buildTopNav, bindShellControls, applyTheme, currentTheme, setIdentity, loadIdentity).
   Nota LI: a API só filtra produto por ?ativo= e ?sku= (exato) — nome é IGNORADO; por isso a busca
   por nome é local (no que já está na tela) e a busca "na loja" é por SKU exato. */

const GES_TABS = [
  ['estoque',  'Estoque',       'package'],
  ['produtos', 'Produtos',      'boxes'],
  ['criar',    'Criar produto', 'plus-square'],
];
let GES_TAB = 'estoque';
let LOJA = null;

// tag colorida inline (não usa coloredTag do Plano 020 — ainda não deployado)
function gesTag(text, hex) {
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium" style="background:${hex}22;color:${hex};border:1px solid ${hex}55">${esc(text)}</span>`;
}
// nome utilizável: a lista da LI traz nome vazio em variações → cai pra apelido/sku
function prodNome(o) {
  const n = (o.nome || '').trim();
  if (n) return n;
  const ap = (o.apelido || '').replace(/^\//, '').replace(/-/g, ' ').trim();
  return ap || o.sku || ('produto ' + o.id);
}

function postWrite(body) {
  return fetch('api/loja_write.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => r.json()).catch(() => null);
}
async function lojaProxy(path) {
  const r = await fetch('api/loja_proxy.php?path=' + encodeURIComponent(path), { cache: 'no-store' });
  return r.json();
}
function flashRow(tr, ok) {
  tr.style.transition = 'background .4s';
  tr.style.background = ok ? 'rgba(16,185,129,.18)' : 'rgba(239,68,68,.18)';
  setTimeout(() => { tr.style.background = ''; }, 1200);
}

async function boot() {
  buildTopNav('gestao');
  bindShellControls();
  applyTheme(currentTheme(), false);
  setIdentity({ name: 'Coletivo Emaús', sub: 'Gestão Loja' });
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
  if (GES_TAB === 'estoque') return renderEstoque();
  if (GES_TAB === 'produtos') return renderProdutos();
  if (GES_TAB === 'criar') return renderCriar();
}

/* ============================ ESTOQUE (Plano 025) ============================ */

// junta zerado+baixo+parado num working-set único (dedup por produto_id)
function estoqueWorkingSet() {
  const e = (LOJA && LOJA.estoque) || {};
  const seen = new Set(), out = [];
  [...(e.zerado || []), ...(e.baixo || []), ...(e.parado || [])].forEach((p) => {
    const id = String(p.produto_id || '');
    if (!id || seen.has(id)) return; seen.add(id);
    out.push({ produto_id: id, nome: p.nome, sku: p.sku, estoque: p.estoque });
  });
  return out;
}

function renderEstoque() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <input id="es-busca" placeholder="filtrar a lista por nome/SKU…" class="flex-1 min-w-[200px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="es-buscar" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Buscar SKU na loja</button>
      </div>
      <p class="text-[11px] text-slate-500">A lista vem do snapshot (produtos que importam) — o filtro é local. Clique <b>Ao vivo</b> p/ o estoque atual. Para um produto fora da lista, digite o <b>SKU exato</b> e clique “Buscar SKU na loja”. Salvar grava na Loja Integrada (com confirmação).</p>
    </div>
    <div class="card rounded-2xl p-5 mt-3 overflow-x-auto"><div id="es-list"></div></div>`;
  drawEstoque(estoqueWorkingSet());
  $('es-buscar').addEventListener('click', buscaEstoqueSku);
  $('es-busca').addEventListener('input', () => filtrarLocal(estoqueWorkingSet(), $('es-busca').value, drawEstoque));
  $('es-busca').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') buscaEstoqueSku(); });
  lucide.createIcons();
}

// filtro local (nome/sku contém) — a LI não filtra por nome
function filtrarLocal(rows, q, draw) {
  q = (q || '').trim().toLowerCase();
  if (!q) return draw(rows);
  draw(rows.filter((r) => ((r.nome || '') + ' ' + (r.sku || '')).toLowerCase().includes(q)));
}

function estoqueRow(p) {
  return `<tr class="border-t border-line" data-pid="${esc(p.produto_id)}">
    <td class="py-2 pr-4 text-white">${esc(p.nome || '—')}<div class="text-[11px] text-slate-500">${esc(p.sku || '')}</div></td>
    <td class="py-2 pr-4 text-slate-300 tnum es-cur">${p.estoque != null ? nf(p.estoque) : '—'}</td>
    <td class="py-2 pr-4"><button class="es-live cursor-pointer text-[11px] px-2 py-1 rounded bg-ink-700/60 text-slate-300 hover:text-white">Ao vivo</button></td>
    <td class="py-2 pr-4"><div class="inline-flex items-center gap-1">
      <button class="es-dec cursor-pointer w-7 h-7 rounded bg-ink-700/60 text-white">−</button>
      <input class="es-qtd w-16 text-center bg-ink-700/60 border border-line rounded px-1 py-1 text-sm text-white" type="number" min="0" value="${p.estoque != null ? p.estoque : 0}">
      <button class="es-inc cursor-pointer w-7 h-7 rounded bg-ink-700/60 text-white">+</button></div></td>
    <td class="py-2"><button class="es-save cursor-pointer text-[11px] px-3 py-1.5 rounded-lg bg-brand-green/15 text-brand-green hover:bg-brand-green/25">Salvar</button></td></tr>`;
}

function drawEstoque(rows) {
  const list = $('es-list');
  if (!rows.length) { list.innerHTML = '<p class="text-sm text-slate-500">Nenhum produto. Use a busca por SKU acima.</p>'; return; }
  list.innerHTML = `<table class="w-full text-sm min-w-[640px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Produto</th><th class="pb-2 pr-4 font-medium">Estoque</th>
      <th class="pb-2 pr-4 font-medium"> </th><th class="pb-2 pr-4 font-medium">Nova qtd</th>
      <th class="pb-2 font-medium"> </th></tr></thead><tbody>${rows.map(estoqueRow).join('')}</tbody></table>`;
  list.querySelectorAll('tr[data-pid]').forEach(bindEstoqueRow);
}

// SPIKE 2026-06-30: produto_estoque é endereçado pelo id do PRODUTO
// (resource_uri = produto_estoque/<produto_id>); o filtro ?produto= é IGNORADO pela API.
async function estoqueAoVivo(pid) {
  const j = await lojaProxy('produto_estoque/' + pid);
  const o = (j && j.data) || null;
  return (o && o.quantidade != null)
    ? { qtd: (o.quantidade_disponivel != null ? o.quantidade_disponivel : o.quantidade) } : null;
}

function bindEstoqueRow(tr) {
  const pid = tr.dataset.pid;
  const qInput = tr.querySelector('.es-qtd');
  tr.querySelector('.es-inc').addEventListener('click', () => { qInput.value = (parseInt(qInput.value, 10) || 0) + 1; });
  tr.querySelector('.es-dec').addEventListener('click', () => { qInput.value = Math.max(0, (parseInt(qInput.value, 10) || 0) - 1); });
  tr.querySelector('.es-live').addEventListener('click', async () => {
    const info = await estoqueAoVivo(pid);
    if (info) { tr.querySelector('.es-cur').textContent = nf(info.qtd); qInput.value = info.qtd; }
    else tr.querySelector('.es-cur').textContent = 'n/d';
  });
  tr.querySelector('.es-save').addEventListener('click', () => salvarEstoque(tr, pid));
}

// preview → confirma → grava (estoque endereçado pelo produto_id; set_estoque faz PUT no loja_write)
async function salvarEstoque(tr, pid) {
  const qtd = parseInt(tr.querySelector('.es-qtd').value, 10);
  if (!(qtd >= 0)) { alert('Quantidade inválida.'); return; }
  const prev = await postWrite({ action: 'set_estoque', produto_id: pid, quantidade: qtd, live: 0 });
  if (!prev || !prev.ok) { alert('Falha no preview: ' + (prev && prev.error || '—')); return; }
  if (!confirm(`Gravar estoque = ${qtd} desse produto na Loja Integrada?`)) return;
  const res = await postWrite({ action: 'set_estoque', produto_id: pid, quantidade: qtd, live: 1 });
  if (res && res.ok) { tr.querySelector('.es-cur').textContent = nf(qtd); flashRow(tr, true); }
  else { flashRow(tr, false); alert('Não gravou: HTTP ' + (res && res.status || '?')); }
}

// busca um produto qualquer pelo SKU exato (a LI não aceita filtro por nome)
async function buscaEstoqueSku() {
  const q = ($('es-busca').value || '').trim();
  if (!q) { drawEstoque(estoqueWorkingSet()); return; }
  const j = await lojaProxy('produto/?sku=' + encodeURIComponent(q) + '&limit=20');
  const objs = (j && j.data && j.data.objects) || [];
  if (!objs.length) { $('es-list').innerHTML = `<p class="text-sm text-slate-500">Nenhum produto com SKU exato “${esc(q)}”. (A busca por nome não é suportada pela LI — use o filtro local na lista do snapshot.)</p>`; return; }
  drawEstoque(objs.map((o) => ({ produto_id: String(o.id), nome: prodNome(o), sku: o.sku, estoque: null })));
}

/* ============================ PRODUTOS (Plano 026) ============================ */

let PROD_FILTRO = 'todos';   // todos | ativos | inativos
let PROD_ROWS = [];          // última carga (p/ filtro local por nome)

function renderProdutos() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <div class="flex gap-1" id="prod-filtros">
          <button data-f="todos"    class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white">Todos</button>
          <button data-f="ativos"   class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Ativos</button>
          <button data-f="inativos" class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Inativos</button>
        </div>
        <input id="prod-busca" placeholder="filtrar local por nome · Enter busca SKU na loja" class="flex-1 min-w-[200px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="prod-recarregar" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Recarregar da loja</button>
      </div>
      <p class="text-[11px] text-slate-500">Lido ao vivo da LI. O filtro <b>Ativos/Inativos</b> é da API; o de <b>nome</b> é local (a LI não filtra por nome). Para achar um produto específico, digite o <b>SKU exato</b> e tecle Enter. Alternar ativo/inativo grava na loja (com confirmação).</p>
    </div>
    <div class="card rounded-2xl p-5 mt-3 overflow-x-auto"><div id="prod-list"><p class="text-sm text-slate-500">Carregando…</p></div></div>`;
  document.querySelectorAll('.pf-btn').forEach((b) => b.addEventListener('click', () => {
    PROD_FILTRO = b.dataset.f;
    document.querySelectorAll('.pf-btn').forEach((x) => { const on = x.dataset.f === PROD_FILTRO; x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on); });
    carregarProdutos();
  }));
  $('prod-recarregar').addEventListener('click', carregarProdutos);
  $('prod-busca').addEventListener('input', () => filtrarLocal(PROD_ROWS, $('prod-busca').value, drawProdutos));
  $('prod-busca').addEventListener('keydown', (e) => { if (e.key === 'Enter') buscaProdutoSku($('prod-busca').value.trim()); });
  carregarProdutos();
}

async function carregarProdutos() {
  const list = $('prod-list'); list.innerHTML = '<p class="text-sm text-slate-500">Carregando…</p>';
  let path = 'produto/?limit=60';
  if (PROD_FILTRO === 'ativos') path += '&ativo=true';
  if (PROD_FILTRO === 'inativos') path += '&ativo=false';
  const j = await lojaProxy(path);
  const objs = (j && j.data && j.data.objects) || [];
  PROD_ROWS = objs.map((o) => ({ produto_id: String(o.id), nome: prodNome(o), sku: o.sku || '', ativo: !!o.ativo }));
  drawProdutos(PROD_ROWS);
}

async function buscaProdutoSku(q) {
  if (!q) { drawProdutos(PROD_ROWS); return; }
  const j = await lojaProxy('produto/?sku=' + encodeURIComponent(q) + '&limit=20');
  const objs = (j && j.data && j.data.objects) || [];
  if (!objs.length) { $('prod-list').innerHTML = `<p class="text-sm text-slate-500">Nenhum produto com SKU exato “${esc(q)}”.</p>`; return; }
  drawProdutos(objs.map((o) => ({ produto_id: String(o.id), nome: prodNome(o), sku: o.sku || '', ativo: !!o.ativo })));
}

function produtoRow(p) {
  return `<tr class="border-t border-line" data-pid="${esc(p.produto_id)}" data-ativo="${p.ativo ? 1 : 0}">
    <td class="py-2 pr-4 text-white">${esc(p.nome || '—')}<div class="text-[11px] text-slate-500">${esc(p.sku || '')}</div></td>
    <td class="py-2 pr-4 prod-status">${p.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</td>
    <td class="py-2"><button class="prod-toggle cursor-pointer text-[11px] px-3 py-1.5 rounded-lg ${p.ativo ? 'bg-brand-red/15 text-brand-red hover:bg-brand-red/25' : 'bg-brand-green/15 text-brand-green hover:bg-brand-green/25'}">${p.ativo ? 'Inativar' : 'Ativar'}</button></td></tr>`;
}

function drawProdutos(rows) {
  const list = $('prod-list');
  if (!rows.length) { list.innerHTML = '<p class="text-sm text-slate-500">Nenhum produto no filtro.</p>'; return; }
  list.innerHTML = `<table class="w-full text-sm min-w-[560px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Produto</th><th class="pb-2 pr-4 font-medium">Status</th>
      <th class="pb-2 font-medium">Ação</th></tr></thead>
    <tbody>${rows.map(produtoRow).join('')}</tbody></table>`;
  list.querySelectorAll('tr[data-pid]').forEach(bindProdutoRow);
}

function bindProdutoRow(tr) {
  tr.querySelector('.prod-toggle').addEventListener('click', () => toggleProduto(tr));
}

async function toggleProduto(tr) {
  const pid = tr.dataset.pid;
  const novo = tr.dataset.ativo === '1' ? false : true;   // alterna
  const prev = await postWrite({ action: 'set_ativo', produto_id: pid, ativo: novo, live: 0 });
  if (!prev || !prev.ok) { alert('Falha no preview: ' + (prev && prev.error || '—')); return; }
  if (!confirm(`${novo ? 'ATIVAR' : 'INATIVAR'} esse produto na Loja Integrada?`)) return;
  const res = await postWrite({ action: 'set_ativo', produto_id: pid, ativo: novo, live: 1 });
  if (res && res.ok) {
    tr.dataset.ativo = novo ? '1' : '0';
    tr.querySelector('.prod-status').innerHTML = novo ? gesTag('ativo', C.green) : gesTag('inativo', C.red);
    const btn = tr.querySelector('.prod-toggle');
    btn.textContent = novo ? 'Inativar' : 'Ativar';
    btn.className = 'prod-toggle cursor-pointer text-[11px] px-3 py-1.5 rounded-lg ' + (novo ? 'bg-brand-red/15 text-brand-red hover:bg-brand-red/25' : 'bg-brand-green/15 text-brand-green hover:bg-brand-green/25');
    flashRow(tr, true);
  } else { flashRow(tr, false); alert('Não gravou: HTTP ' + (res && res.status || '?')); }
}

/* ============================ CRIAR PRODUTO (Plano 026) ============================ */

function renderCriar() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-5 max-w-lg space-y-4">
      <h3 class="font-medium text-white">Criar produto na Loja Integrada</h3>
      <label class="block"><span class="text-[11px] text-slate-400">Nome *</span>
        <input id="cr-nome" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue"></label>
      <label class="block"><span class="text-[11px] text-slate-400">SKU * <span class="text-slate-500">(obrigatório na Loja Integrada — código único do produto)</span></span>
        <input id="cr-sku" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue"></label>
      <label class="inline-flex items-center gap-2 text-sm text-slate-300"><input id="cr-ativo" type="checkbox" class="accent-brand-blue"> Já criar como ativo</label>
      <div id="cr-result" class="hidden text-sm rounded-lg p-3"></div>
      <button id="cr-criar" class="cursor-pointer w-full px-3 py-2 rounded-lg bg-brand-green/15 text-brand-green hover:bg-brand-green/25 text-sm font-medium">Pré-visualizar e criar</button>
      <p class="text-[11px] text-slate-500">Cria o produto base. Preço e estoque são recursos separados na LI — ajuste o estoque na aba Estoque e o preço no painel da LI. Se a LI exigir mais campos (categoria/marca/etc.), o retorno mostra o erro.</p>
    </div>`;
  $('cr-criar').addEventListener('click', criarProduto);
}

async function criarProduto() {
  const nome = ($('cr-nome').value || '').trim();
  const sku = ($('cr-sku').value || '').trim();
  const ativo = $('cr-ativo').checked;
  const r = $('cr-result');
  if (!nome) { alert('Nome é obrigatório.'); return; }
  if (!sku) { alert('SKU é obrigatório na Loja Integrada.'); return; }
  const body = { action: 'create_produto', nome, sku, ativo, live: 0 };
  const prev = await postWrite(body);
  if (!prev || !prev.ok) { r.className = 'text-sm rounded-lg p-3 bg-brand-red/15 text-brand-red'; r.classList.remove('hidden'); r.textContent = 'Falha no preview.'; return; }
  r.className = 'text-sm rounded-lg p-3 bg-ink-700/50 text-slate-300'; r.classList.remove('hidden');
  r.textContent = 'Vai criar: ' + JSON.stringify(prev.preview.body);
  if (!confirm(`Criar o produto "${nome}" na Loja Integrada?`)) return;
  const res = await postWrite({ ...body, live: 1 });
  if (res && res.ok) {
    r.className = 'text-sm rounded-lg p-3 bg-brand-green/15 text-brand-green';
    r.textContent = 'Criado na Loja Integrada ✓ (id ' + ((res.data && res.data.id) || '—') + '). Recarregue a aba Produtos para vê-lo.';
    $('cr-nome').value = ''; $('cr-sku').value = '';
  } else {
    r.className = 'text-sm rounded-lg p-3 bg-brand-red/15 text-brand-red';
    r.textContent = 'Não criou: HTTP ' + (res && res.status || '?') + (res && res.data ? ' — ' + JSON.stringify(res.data).slice(0, 300) : '');
  }
}

boot();
