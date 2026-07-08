/* app-gestao.js — página Gestão (abas: Clientes · Vendas · Tráfego×Vendas · Produtos).
   Modelo Loja Integrada: produto-PAI (tipo "atributo") tem filhos = variações (tipo
   "atributo_opcao"), cada uma com sku/estoque/ativo/preço próprios. A aba Produtos mostra o
   produto principal e expande as variações no mesmo lugar — tudo SOMENTE LEITURA (Plano 051:
   o painel é espelho da Loja Integrada, não altera produto/estoque; escrita fica bloqueada no
   backend em api/loja_write.php). Lê via api/loja_proxy.php.
   Limitações da API LI: só filtra por ?ativo= e ?sku= (exato) — nome é IGNORADO. */

const GES_RO = (window.__ROLE === 'analitico' || window.__ROLE === 'social' || window.__ROLE === 'vendedor'); // somente leitura (o backend também bloqueia: loja_write.php exige admin/loja — vendedor NUNCA entra nessa lista, ver Plano 064/Current state)
const GES_TABS_ALL = [
  ['clientes', 'Clientes',        'users'],
  ['vendas',   'Vendas',          'shopping-cart'],
  ['trafego',  'Tráfego × Vendas', 'trending-up'],
  ['produtos', 'Produtos',        'boxes'],
];
// abas por papel: social só vê Tráfego×Vendas (2026-07-06); vendedor só vê
// Clientes&Vendas + Produtos (reunião 2026-07-08, Plano 064) — nem um nem
// outro veem as outras abas da Gestão.
const ROLE_GES_TABS = {
  social:   (k) => k === 'trafego',
  vendedor: (k) => k === 'clientes' || k === 'vendas' || k === 'produtos',
};
const GES_TABS = ROLE_GES_TABS[window.__ROLE]
  ? GES_TABS_ALL.filter(([k]) => ROLE_GES_TABS[window.__ROLE](k))
  : GES_TABS_ALL;
let GES_TAB = (window.__ROLE === 'social') ? 'trafego' : 'clientes';
let LOJA = null;
let GA4 = null;           // cache do cruzamento tráfego×vendas (Plano 040)
let GA4_WIN = '30d';      // janela ativa da aba Tráfego (7/14/30/60/90d — sem intervalo custom, operador 2026-07-07)
let GA4_CAT = null;       // bucket de categoria selecionado na aba Tráfego (Plano 049)
const LOJA_URL = 'https://www.coletivoemaus.com';  // SEM www o site não carrega (operador, 2026-07-06)

// Links pro painel da Loja Integrada (portado de app-loja.js — Planos 029/030). Só linka id numérico.
const LI_BASE = 'https://app.lojaintegrada.com.br/painel';
const cliUrl = (id) => /^\d+$/.test(String(id || '')) ? `${LI_BASE}/cliente/${id}/detalhar` : null;
const liLink = (url, html) => url ? `<a href="${url}" target="_blank" rel="noopener" class="hover:text-brand-cyan underline-offset-2 hover:underline">${html}</a>` : html;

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
  if (GES_TAB === 'clientes') return renderClientes();
  if (GES_TAB === 'vendas')   return renderVendas();
  if (GES_TAB === 'trafego') return renderTrafego();
  if (GES_TAB === 'produtos') return renderProdutos();
}

/* ====================== CLIENTES (Plano 029) — snapshot LOJA.clientes, somente leitura ======================
   A base de tudo (reunião nº 5). Recortes Todos/Top 20/Atacado/Inativos, ordenação por coluna
   (helper compartilhado sortRows/sortableTh/bindSort em app-shared.js) e paginação. O proxy não
   libera `cliente`, então a lista vem do snapshot do collector (api/data.php?f=loja). */
let CLI_FILTER = 'todos';
let CLI_PER = 25;
let CLI_PAGE = 1;
let CLI_SORT = { key: null, dir: -1 };
let CLI_BUSCA = '';
// accessors numéricos p/ ordenar (o caso da reunião é "Total gasto")
const CLI_ACC = {
  dias_sem_comprar: (c) => Number(c.dias_sem_comprar || 0),
  total_pedidos: (c) => Number(c.total_pedidos || 0),
  total_gasto: (c) => Number(c.total_gasto || 0),
};

function clientesAll() { return (LOJA && LOJA.clientes) || []; }
function clientesFiltrados() {
  let rows = clientesAll();
  if (CLI_BUSCA) {
    const q = CLI_BUSCA.toLowerCase();
    rows = rows.filter((c) => String(c.nome_completo || '').toLowerCase().includes(q));
  }
  if (CLI_FILTER === 'top20') return [...rows].sort((a, b) => (b.total_gasto || 0) - (a.total_gasto || 0)).slice(0, 20);
  if (CLI_FILTER === 'atacado') return rows.filter((c) => !!c.atacado);   // flag da LI (origem corrige no Plano 059)
  if (CLI_FILTER === 'inativos') return rows.filter((c) => c.inativo);
  return rows;
}

// Shell da aba: recortes + busca + export. Montado ao entrar na aba; a tabela redesenha em drawClientes.
function renderClientes() {
  const recortes = [['todos', 'Todos'], ['top20', 'Top 20'], ['atacado', 'Atacado'], ['inativos', 'Inativos']];
  const recBtns = recortes.map(([k, label]) =>
    `<button data-cli="${k}" class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg ${k === CLI_FILTER ? 'bg-brand-blue text-white' : 'text-slate-400'}">${label}</button>`).join('');
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="users" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Clientes</h3>
        <span id="cli-count" class="text-[11px] text-slate-500"></span>
      </div>
      <div class="flex flex-wrap gap-2 items-center mb-3">
        <div class="flex gap-1" id="cli-filtros">${recBtns}</div>
        <input id="cli-busca" value="${esc(CLI_BUSCA)}" placeholder="buscar por nome" class="flex-1 min-w-[180px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="cli-export" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Exportar (CSV)</button>
      </div>
      <div id="cli-nota"></div>
      <div class="overflow-x-auto"><div id="cli-table"></div></div>
      <div id="cli-pager" class="flex flex-wrap items-center gap-1 mt-3"></div>
    </div>`;
  document.querySelectorAll('#cli-filtros .cli-btn').forEach((b) => b.addEventListener('click', () => {
    CLI_FILTER = b.dataset.cli; CLI_PAGE = 1;
    document.querySelectorAll('#cli-filtros .cli-btn').forEach((x) => {
      const on = x.dataset.cli === CLI_FILTER;
      x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
    });
    drawClientes();
  }));
  const busca = $('cli-busca');
  if (busca) busca.addEventListener('input', () => { CLI_BUSCA = busca.value.trim(); CLI_PAGE = 1; drawClientes(); });
  const exp = $('cli-export');
  if (exp) exp.addEventListener('click', exportClientesCSV);
  drawClientes();
  lucide.createIcons();
}

function drawClientes() {
  const all = clientesFiltrados();
  const total = all.length;
  if ($('cli-count')) $('cli-count').textContent = `· ${nf(total)} no filtro`;
  // nota discreta: a flag atacado marca pouquíssimos clientes hoje (origem quebrada — Plano 059)
  const nota = $('cli-nota');
  if (nota) nota.innerHTML = (CLI_FILTER === 'atacado')
    ? '<p class="text-[11px] text-slate-500 mb-2">Poucos clientes marcados como atacado — a classificação vem da Loja Integrada. Correção da origem no Plano 059.</p>'
    : '';
  const rows = sortRows(all, CLI_SORT, CLI_ACC);
  const noPage = CLI_FILTER === 'top20';                 // Top 20 são 20 — não pagina
  const pages = noPage ? 1 : Math.max(1, Math.ceil(total / CLI_PER));
  if (CLI_PAGE > pages) CLI_PAGE = pages;
  const slice = noPage ? rows : rows.slice((CLI_PAGE - 1) * CLI_PER, CLI_PAGE * CLI_PER);
  const tbl = $('cli-table');
  if (!slice.length) { tbl.innerHTML = '<p class="text-sm text-slate-500 py-3">Nenhum cliente no filtro.</p>'; if ($('cli-pager')) $('cli-pager').innerHTML = ''; return; }
  const body = slice.map((c) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${liLink(cliUrl(c.cliente_id), esc(c.nome_completo || '—'))}</td>
    <td class="py-2 pr-4">${c.atacado ? gesTag('Atacado', C.amber) : gesTag('Varejo', C.slate)}</td>
    <td class="py-2 pr-4">${c.inativo ? gesTag('inativo', C.red) : gesTag('ativo', C.green)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.dias_sem_comprar)} dias</td>
    <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(c.ultima_compra)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
    <td class="py-2 text-slate-300 tnum">${brl(c.total_gasto)}</td></tr>`).join('');
  tbl.innerHTML = `<table class="w-full text-sm min-w-[680px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Tipo</th>
      <th class="pb-2 pr-4 font-medium">Situação</th>${sortableTh('Sem comprar', 'dias_sem_comprar', CLI_SORT)}
      <th class="pb-2 pr-4 font-medium">Última compra</th>${sortableTh('Pedidos', 'total_pedidos', CLI_SORT)}
      ${sortableTh('Total gasto', 'total_gasto', CLI_SORT)}</tr></thead><tbody>${body}</tbody></table>`;
  bindSort(tbl, CLI_SORT, drawClientes);
  drawCliPager(noPage ? 1 : pages);
}

function drawCliPager(pages) {
  const wrap = $('cli-pager'); if (!wrap) return;
  if (pages <= 1) { wrap.innerHTML = ''; return; }
  const btn = (label, page, on, dis) =>
    `<button class="cli-page cursor-pointer px-2.5 py-1 text-sm rounded-lg ${on ? 'bg-brand-blue text-white' : dis ? 'text-slate-600' : 'text-slate-400 hover:text-white'}" ${dis ? 'disabled' : `data-page="${page}"`}>${label}</button>`;
  const span = 9;
  let start = Math.max(1, CLI_PAGE - Math.floor(span / 2));
  let end = Math.min(pages, start + span);
  start = Math.max(1, end - span);
  let html = btn('‹', CLI_PAGE - 1, false, CLI_PAGE === 1);
  if (start > 1) html += btn('1', 1, CLI_PAGE === 1, false) + '<span class="text-slate-600 px-1">…</span>';
  for (let p = start; p <= end; p++) html += btn(String(p), p, p === CLI_PAGE, false);
  if (end < pages) html += '<span class="text-slate-600 px-1">…</span>' + btn(String(pages), pages, CLI_PAGE === pages, false);
  html += btn('›', CLI_PAGE + 1, false, CLI_PAGE === pages);
  wrap.innerHTML = html;
  wrap.querySelectorAll('.cli-page[data-page]').forEach((b) =>
    b.addEventListener('click', () => { CLI_PAGE = parseInt(b.dataset.page, 10); drawClientes(); }));
}

// Exporta os clientes do FILTRO atual para CSV (Excel pt-BR: BOM UTF-8 + ';'). Portado de app-loja.js.
function exportClientesCSV() {
  const rows = clientesFiltrados();
  const cols = [
    ['Cliente', (c) => c.nome_completo || ''],
    ['Tipo', (c) => (c.atacado ? 'Atacado' : 'Varejo')],
    ['Situação', (c) => (c.inativo ? 'Inativo' : 'Ativo')],
    ['Forma de entrega', (c) => (c.formas_entrega || []).join(' / ')],
    ['Dias sem comprar', (c) => (c.dias_sem_comprar ?? '')],
    ['Última compra', (c) => dmy(c.ultima_compra)],
    ['Pedidos', (c) => (c.total_pedidos ?? '')],
    ['Total gasto (R$)', (c) => (c.total_gasto ?? 0).toFixed(2).replace('.', ',')],
  ];
  const csvEsc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const head = cols.map((c) => csvEsc(c[0])).join(';');
  const bodyCsv = rows.map((c) => cols.map(([, f]) => csvEsc(f(c))).join(';')).join('\r\n');
  const csv = '﻿' + head + '\r\n' + bodyCsv;       // BOM + CRLF
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `clientes-${CLI_FILTER}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

/* ====================== VENDAS (Plano 030) — "Listar pedidos" ao vivo, somente leitura ======================
   Sem sub-abas (a "Criar pedido"/Plano 031 foi REJEITADA — o painel é espelho 100% leitura). Tabela com
   as colunas da própria Loja Integrada (Nº · Data · Cliente · Situação · Envio · Pagamento · Total · Itens),
   11 filtros, ordenação por coluna e detalhe do pedido (snapshot) ao clicar na linha. */
const PED_F = { numero: '', de: '', ate: '', email: '', situacao: '', forma_pagamento: '', forma_envio: '', cep: '', rastreamento: '', sku: '', cupom: '', utm: '' };
let PED_PER = 25;
let PED_PAGE = 1;
let PED_SORT = { key: null, dir: -1 };
let PED_EXPANDED = null;   // numero do pedido com detalhe aberto
const PED_ACC = { numero: (p) => Number(p.numero || 0), total: (p) => Number(p.total || 0), data: (p) => String(p.data || '') };
const PED_BIND = [['pf-numero', 'numero'], ['pf-de', 'de'], ['pf-ate', 'ate'], ['pf-email', 'email'],
  ['pf-situacao', 'situacao'], ['pf-forma_pagamento', 'forma_pagamento'], ['pf-forma_envio', 'forma_envio'],
  ['pf-cep', 'cep'], ['pf-rastreamento', 'rastreamento'], ['pf-sku', 'sku'], ['pf-cupom', 'cupom'], ['pf-utm', 'utm']];

function pedidosAll() { return (LOJA && LOJA.pedidos) || []; }
function pedidosFiltrados() {
  const f = PED_F;
  const inc = (v, q) => String(v == null ? '' : v).toLowerCase().includes(q.toLowerCase());
  return pedidosAll().filter((p) => {
    if (f.numero && !inc(p.numero, f.numero)) return false;
    const d = String(p.data || '').slice(0, 10);
    if (f.de && (!d || d < f.de)) return false;
    if (f.ate && (!d || d > f.ate)) return false;
    if (f.email && !inc(p.email, f.email)) return false;
    if (f.situacao && p.situacao !== f.situacao) return false;
    if (f.forma_pagamento && p.forma_pagamento !== f.forma_pagamento) return false;
    if (f.forma_envio && p.forma_envio !== f.forma_envio) return false;
    if (f.cep && !inc(String(p.cep || '').replace(/\D/g, ''), f.cep.replace(/\D/g, ''))) return false;
    if (f.rastreamento && !inc(p.rastreamento, f.rastreamento)) return false;
    if (f.sku && !(p.skus || []).some((s) => inc(s, f.sku))) return false;
    if (f.cupom && !inc(p.cupom, f.cupom)) return false;
    if (f.utm && !inc(p.utm_campaign, f.utm)) return false;
    return true;
  });
}

// Popula os <select> de Situação/Forma de pagamento/Forma de envio com os valores distintos.
function fillPedidoSelects() {
  const distinct = (key) => [...new Set(pedidosAll().map((p) => p[key]).filter(Boolean))]
    .sort((a, b) => String(a).localeCompare(String(b), 'pt-BR'));
  [['pf-situacao', 'situacao'], ['pf-forma_pagamento', 'forma_pagamento'], ['pf-forma_envio', 'forma_envio']].forEach(([id, key]) => {
    const sel = $(id); if (!sel) return;
    sel.innerHTML = '<option value="">Todas</option>' + distinct(key).map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    if (PED_F[key]) sel.value = PED_F[key];
  });
}

// Ramo `vendas` → direto na listagem (sem sub-abas; Plano 031 rejeitado).
function renderVendas() { return renderListarPedidos(); }

function renderListarPedidos() {
  const inp = (id, ph, type) => `<input id="${id}"${type ? ` type="${type}"` : ''} value="${esc(PED_F[PED_BIND.find(([i]) => i === id)[1]])}" placeholder="${esc(ph)}" class="bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue">`;
  const sel = (id) => `<select id="${id}" class="bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue"></select>`;
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="shopping-cart" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Vendas</h3>
        <span id="ped-count" class="text-[11px] text-slate-500"></span>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 mb-3">
        ${inp('pf-numero', 'Nº do pedido')}
        ${inp('pf-de', 'De', 'date')}
        ${inp('pf-ate', 'Até', 'date')}
        ${inp('pf-email', 'E-mail')}
        ${sel('pf-situacao')}
        ${sel('pf-forma_pagamento')}
        ${sel('pf-forma_envio')}
        ${inp('pf-cep', 'CEP')}
        ${inp('pf-rastreamento', 'Rastreamento')}
        ${inp('pf-sku', 'SKU')}
        ${inp('pf-cupom', 'Cupom')}
        ${inp('pf-utm', 'Campanha (UTM)')}
      </div>
      <div class="flex items-center gap-2">
        <button id="ped-clear" class="cursor-pointer px-3 py-1.5 rounded-lg bg-ink-700/60 text-slate-300 hover:text-white text-sm">Limpar</button>
        <span class="text-[11px] text-slate-500">clique numa linha para ver o detalhe (snapshot · somente leitura)</span>
      </div>
    </div>
    <div class="card rounded-2xl p-2 sm:p-4 mt-3">
      <div class="overflow-x-auto"><div id="ped-table"></div></div>
      <div id="ped-pager" class="flex flex-wrap items-center gap-1 mt-3"></div>
    </div>`;
  fillPedidoSelects();
  PED_BIND.forEach(([id, key]) => {
    const e = $(id); if (!e) return;
    const ev = (e.tagName === 'SELECT' || e.type === 'date') ? 'change' : 'input';
    e.addEventListener(ev, () => { PED_F[key] = e.value.trim(); PED_PAGE = 1; drawPedidos(); });
  });
  const clr = $('ped-clear');
  if (clr) clr.addEventListener('click', () => {
    Object.keys(PED_F).forEach((k) => { PED_F[k] = ''; });
    PED_BIND.forEach(([id]) => { const e = $(id); if (e) e.value = ''; });
    PED_PAGE = 1; drawPedidos();
  });
  drawPedidos();
  lucide.createIcons();
}

function rowPedido(p) {
  const itens = (p.itens || []).map((i) => `${i.qtd}× ${esc(i.nome || i.sku || '—')}`).join(' · ');
  const motoboy = String(p.forma_envio || '').toLowerCase() === 'motoboy';
  const num = String(p.numero ?? '');
  const expanded = num !== '' && PED_EXPANDED === num;
  const main = `<tr class="ped-row border-t border-line align-top cursor-pointer hover:bg-ink-700/30" data-num="${esc(num)}">
    <td class="py-2 pr-4 text-white tnum">${esc(p.numero ?? '—')}</td>
    <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(p.data)}</td>
    <td class="py-2 pr-4 text-white">${liLink(cliUrl(p.cliente_id), esc(p.cliente_nome || '—'))}<br><span class="text-[11px] text-slate-500">${esc(p.email || '')}</span></td>
    <td class="py-2 pr-4">${gesTag(p.situacao || '—', C.slate)}</td>
    <td class="py-2 pr-4 text-slate-300">${motoboy ? gesTag(p.forma_envio, C.amber) : esc(p.forma_envio || '—')}</td>
    <td class="py-2 pr-4 text-slate-400">${esc(p.forma_pagamento || '—')}</td>
    <td class="py-2 pr-4 text-white tnum whitespace-nowrap">${brl(p.total)}</td>
    <td class="py-2 text-[11px] text-slate-500 max-w-[260px] truncate" title="${itens}">${itens}</td></tr>`;
  if (!expanded) return main;
  return main + `<tr class="bg-ink-700/20"><td colspan="8" class="px-3 pb-3 pt-1">${detalhePedido(p)}</td></tr>`;
}

// Detalhe read-only do snapshot: itens completos + destino/cupom/utm/rastreamento (Plano 030 Step 3, sem proxy).
function detalhePedido(p) {
  const itens = (p.itens || []);
  const linhas = itens.length
    ? itens.map((i) => `<div class="flex items-center gap-2 py-1 border-b border-line/40 last:border-0">
        <span class="text-slate-400 tnum w-8 shrink-0">${nf(i.qtd)}×</span>
        <span class="text-slate-200 flex-1 min-w-0 break-words">${esc(i.nome || i.sku || '—')}</span>
        <span class="text-[11px] text-slate-500 shrink-0">${esc(i.sku || '')}</span>
        <span class="text-slate-300 tnum whitespace-nowrap shrink-0">${brl(i.subtotal)}</span>
      </div>`).join('')
    : '<p class="text-xs text-slate-500">Sem itens no snapshot.</p>';
  const meta = [];
  const local = [p.cidade, p.estado].filter(Boolean).join(' / ');
  if (local) meta.push(['Destino', local]);
  if (p.cep) meta.push(['CEP', p.cep]);
  if (p.rastreamento) meta.push(['Rastreamento', p.rastreamento]);
  if (p.cupom) meta.push(['Cupom', p.cupom]);
  if (p.utm_campaign) meta.push(['Campanha', p.utm_campaign]);
  const metaHtml = meta.map(([k, v]) => `<span class="text-[11px] text-slate-500 mr-3"><span class="text-slate-600">${k}:</span> ${esc(v)}</span>`).join('');
  return `<div class="rounded-xl bg-ink-700/40 p-3">
    <div class="mb-2">${linhas}</div>
    ${metaHtml ? `<div class="flex flex-wrap">${metaHtml}</div>` : ''}
    <p class="text-[11px] text-slate-600 mt-2">detalhe do snapshot · somente leitura</p>
  </div>`;
}

function drawPedidos() {
  const all = sortRows(pedidosFiltrados(), PED_SORT, PED_ACC);
  const total = all.length;
  if ($('ped-count')) $('ped-count').textContent = `· ${nf(total)} no filtro`;
  const pages = Math.max(1, Math.ceil(total / PED_PER));
  if (PED_PAGE > pages) PED_PAGE = pages;
  const slice = all.slice((PED_PAGE - 1) * PED_PER, PED_PAGE * PED_PER);
  const tbl = $('ped-table');
  if (!slice.length) { tbl.innerHTML = '<p class="text-sm text-slate-500 py-3">Nenhum pedido no filtro.</p>'; if ($('ped-pager')) $('ped-pager').innerHTML = ''; return; }
  const body = slice.map(rowPedido).join('');
  tbl.innerHTML = `<table class="w-full text-sm min-w-[920px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      ${sortableTh('Nº', 'numero', PED_SORT)}${sortableTh('Data', 'data', PED_SORT)}
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Situação</th>
      <th class="pb-2 pr-4 font-medium">Envio</th><th class="pb-2 pr-4 font-medium">Pagamento</th>
      ${sortableTh('Total', 'total', PED_SORT)}<th class="pb-2 font-medium">Itens</th></tr></thead>
    <tbody>${body}</tbody></table>`;
  tbl.querySelectorAll('.ped-row').forEach((tr) => tr.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;                 // não intercepta o link do cliente
    const n = tr.dataset.num;
    PED_EXPANDED = (PED_EXPANDED === n) ? null : n;
    drawPedidos();
  }));
  bindSort(tbl, PED_SORT, drawPedidos);
  drawPedPager(pages);
  lucide.createIcons();
}

function drawPedPager(pages) {
  const wrap = $('ped-pager'); if (!wrap) return;
  if (pages <= 1) { wrap.innerHTML = ''; return; }
  const btn = (label, page, on, dis) =>
    `<button class="ped-page cursor-pointer px-2.5 py-1 text-sm rounded-lg ${on ? 'bg-brand-blue text-white' : dis ? 'text-slate-600' : 'text-slate-400 hover:text-white'}" ${dis ? 'disabled' : `data-page="${page}"`}>${label}</button>`;
  const span = 9;
  let start = Math.max(1, PED_PAGE - Math.floor(span / 2));
  let end = Math.min(pages, start + span);
  start = Math.max(1, end - span);
  let html = btn('‹', PED_PAGE - 1, false, PED_PAGE === 1);
  if (start > 1) html += btn('1', 1, PED_PAGE === 1, false) + '<span class="text-slate-600 px-1">…</span>';
  for (let p = start; p <= end; p++) html += btn(String(p), p, p === PED_PAGE, false);
  if (end < pages) html += '<span class="text-slate-600 px-1">…</span>' + btn(String(pages), pages, PED_PAGE === pages, false);
  html += btn('›', PED_PAGE + 1, false, PED_PAGE === pages);
  wrap.innerHTML = html;
  wrap.querySelectorAll('.ped-page[data-page]').forEach((b) =>
    b.addEventListener('click', () => { PED_PAGE = parseInt(b.dataset.page, 10); drawPedidos(); }));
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

// Sugestões automáticas do Tráfego×Vendas (regras, sem IA). Calibrável.
const SUGEST = { estoque_alto: 10, top: 12 };  // "estoque alto" = parado com >= 10 un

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
  return `<div class="py-1.5 border-b border-line/40 last:border-0">
    <div class="flex items-center gap-2">
      <button class="gtraf-exp shrink-0 p-1 -ml-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false"><i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i></button>
      <span class="text-[11px] text-slate-500 w-5 text-right tnum shrink-0">${i + 1}</span>
      <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="flex-1 min-w-0 text-sm text-slate-200 hover:text-brand-blue break-words">${esc(r.nome)}</a>
      <span class="text-[11px] text-slate-500 tnum shrink-0 text-right">${nBR(r.views)} visitas · ${nBR(r.sold)} ${r.sold === 1 ? 'venda' : 'vendas'}${est ? ' · ' + est : ''}</span>
    </div>
    <div class="gtraf-detail hidden mt-2 pl-7"></div>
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
  const w = wins[GA4_WIN] || {};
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
    `<button data-gwin="${k}" class="gwin-btn cursor-pointer px-3 py-1.5 text-xs rounded-lg ${k === GA4_WIN ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${k}</button>`).join('');
  const sug = sugestoesTrafego(cross);

  $('ges-body').innerHTML = `
    <div class="flex flex-wrap items-center gap-2 mb-3">
      <div class="glass inline-flex p-1 rounded-xl gap-1" role="tablist" aria-label="Período">${winBtns}</div>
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

  document.querySelectorAll('.gwin-btn').forEach((b) => b.addEventListener('click', () => { GA4_WIN = b.dataset.gwin; drawTrafego(); }));
  document.querySelectorAll('.gcat-btn').forEach((b) => b.addEventListener('click', () => { GA4_CAT = (GA4_CAT === b.dataset.cat) ? null : b.dataset.cat; drawTrafego(); }));
  const catClear = $('gtraf-cat-clear');
  if (catClear) catClear.addEventListener('click', () => { GA4_CAT = null; drawTrafego(); });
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
