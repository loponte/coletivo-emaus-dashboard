/* app-loja.js — página Loja Integrada (e-commerce: vendas/estoque/clientes).
   Depende de app-shared.js. Lê data/loja.json.
   Ordem do briefing: (1) o que mais sai · (2) ações pendentes · (3) ranking ·
   (4) estoque · (5) clientes · (6) sugestões da IA. */

const LOJA_NAV = [
  ['sec-loja-top', 'O que mais sai', 'flame'],
  ['sec-loja-actions', 'Ações pendentes', 'clipboard-list'],
  ['sec-loja-pedidos', 'Pedidos', 'receipt'],
  ['sec-loja-ranking', 'Ranking de vendas', 'trophy'],
  ['sec-loja-stock', 'Estoque', 'package'],
  ['sec-loja-customers', 'Clientes', 'user-round'],
  ['sec-loja-ai', 'Sugestões da IA', 'sparkles'],
];

const PRIO = { alta: C.red, alto: C.red, 'média': C.amber, 'medio': C.amber, 'médio': C.amber, baixa: C.slate, baixo: C.slate };

// Links pro painel da Loja Integrada (Plan 009). Só linka quando o id é numérico
// (produtos com pid de sku/nome em vez de id não viram link, pra não criar link morto).
const LI_BASE = 'https://app.lojaintegrada.com.br/painel';
/* Link do produto: ATIVO abre a página no SITE, INATIVO abre o cadastro na LI (pedido do
   operador, 27/07). Quem DECIDE isso é o servidor (`produto_link()` em inc/util.php) e manda
   pronto em `p.link` — assim a regra fica num lugar só e o front não precisa saber o path de
   vitrine (que NÃO pode ser construído do apelido: dá 404).
   Sem `link` (linha vinda do snapshot antigo) cai no cadastro da LI, o comportamento de antes. */
const prodUrl = (id) => /^\d+$/.test(String(id || '')) ? `${LI_BASE}/catalogo/produto/${id}/editar` : null;
const prodHref = (p) => (p && p.link) || prodUrl(p && p.produto_id);
const cliUrl = (id) => /^\d+$/.test(String(id || '')) ? `${LI_BASE}/cliente/${id}/detalhar` : null;
const liLink = (url, html) => url ? `<a href="${url}" target="_blank" rel="noopener" class="hover:text-brand-cyan underline-offset-2 hover:underline">${html}</a>` : html;

let LOJA = null;
let LOJA_WINDOW = '30d';
let LOJA_RANGE = null;   // {de,ate} 'YYYY-MM-DD' — intervalo custom (Plan 014); null = janela 7/14/30/60/90
// Estado da seção Clientes (Plan 010).
let CLI_FILTER = 'todos';
let CLI_PER = 25;
let CLI_PAGE = 1;
// Estado da seção Pedidos (Plan 013).
const PED_F = { numero: '', de: '', ate: '', email: '', situacao: '', forma_pagamento: '', forma_envio: '', cep: '', rastreamento: '', sku: '', cupom: '', utm: '' };
let PED_PER = 25;
let PED_PAGE = 1;

async function boot() {
  buildTopNav('loja');
  bindShellControls();
  applyTheme(currentTheme(), false);
  window.__rerender = () => { if (LOJA && LOJA.status === 'ok') renderWindow(); };
  loadIdentity();
  try {
    const res = await fetch('api/data.php?f=loja', { cache: 'no-store' });
    if (res.ok) LOJA = await res.json();
  } catch (_) { /* sem arquivo ainda */ }
  await Promise.all([sobreporVendasVivo(), sobreporEstoqueVivo()]);

  if (!LOJA || LOJA.status !== 'ok') {
    renderAwaiting();
  } else {
    buildSectionNav(LOJA_NAV);
    scaffold();
    bindPeriods();
    bindCustomerControls();
    bindPedidoControls();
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
      <p id="loja-range-label" class="text-[12px] text-brand-amber"></p>
      <p id="loja-off-label" class="text-[12px] text-slate-400 hidden"></p>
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

    <section id="sec-loja-pedidos" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="receipt" class="w-5 h-5 text-brand-cyan"></i>
        <h2 class="font-display text-lg font-semibold text-white">3 · Pedidos</h2>
        <span class="ml-1 text-xs text-slate-400" id="ped-count"></span></div>
      <div class="card rounded-2xl p-4 space-y-3">
        <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">Número</span><input id="pf-numero" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue" placeholder="nº do pedido"></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">Data de</span><input id="pf-de" type="date" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue"></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">Data até</span><input id="pf-ate" type="date" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue"></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">E-mail</span><input id="pf-email" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue" placeholder="e-mail do cliente"></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">Situação</span><select id="pf-situacao" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue"></select></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">Forma de pagamento</span><select id="pf-forma_pagamento" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue"></select></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">Forma de envio</span><select id="pf-forma_envio" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue"></select></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">SKU do produto</span><input id="pf-sku" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue" placeholder="SKU"></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">CEP</span><input id="pf-cep" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue" placeholder="só números"></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">Rastreamento</span><input id="pf-rastreamento" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue" placeholder="código"></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">Cupom</span><input id="pf-cupom" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue" placeholder="cupom"></label>
          <label class="block"><span class="block text-[11px] text-slate-400 mb-1">UTM Campaign</span><input id="pf-utm" class="w-full bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue" placeholder="utm"></label>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="ped-clear" class="cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-ink-700/60 text-slate-300 hover:text-white inline-flex items-center gap-1.5"><i data-lucide="eraser" class="w-4 h-4"></i> Limpar filtros</button>
          <div class="flex items-center gap-2 ml-auto">
            <label class="text-xs text-slate-400">por página
              <select id="ped-per" class="ml-1 bg-ink-700/60 border border-line rounded-lg px-2 py-1 text-sm text-white">
                <option value="25">25</option><option value="50">50</option><option value="100">100</option></select></label>
            <button id="export-pedidos" class="cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-green/15 text-brand-green hover:bg-brand-green/25 inline-flex items-center gap-1.5">
              <i data-lucide="file-down" class="w-4 h-4"></i> Exportar Excel</button>
          </div>
        </div>
      </div>
      <div class="card rounded-2xl p-5 overflow-x-auto"><div id="pedidos"></div></div>
      <div class="flex items-center justify-center gap-1 flex-wrap" id="pedidos-pager"></div>
    </section>

    <section id="sec-loja-ranking" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="trophy" class="w-5 h-5 text-brand-amber"></i>
        <h2 class="font-display text-lg font-semibold text-white">4 · Ranking de vendas</h2></div>
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-3">Mais vendidos (quantidade)</h3>
          <div id="rank-qty" class="space-y-2"></div></div>
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-white mb-3">Maior receita</h3>
          <div id="rank-rev" class="space-y-2"></div></div>
      </div>
    </section>

    <section id="sec-loja-stock" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="package" class="w-5 h-5 text-brand-cyan"></i>
        <h2 class="font-display text-lg font-semibold text-white">5 · Estoque</h2></div>
      <div class="grid lg:grid-cols-3 gap-4">
        <div class="card rounded-2xl p-5 border-brand-red/20"><h3 class="font-medium text-brand-red mb-3 flex items-center gap-2"><i data-lucide="alert-triangle" class="w-4 h-4"></i> Zerado</h3><div id="stock-zero" class="space-y-2"></div></div>
        <div class="card rounded-2xl p-5 border-brand-amber/20"><h3 class="font-medium text-brand-amber mb-3 flex items-center gap-2"><i data-lucide="trending-down" class="w-4 h-4"></i> Estoque baixo</h3><div id="stock-low" class="space-y-2"></div></div>
        <div class="card rounded-2xl p-5"><h3 class="font-medium text-slate-300 mb-3 flex items-center gap-2"><i data-lucide="snowflake" class="w-4 h-4"></i> Parado (tem estoque, não vende)</h3><div id="stock-dead" class="space-y-2"></div></div>
      </div>
    </section>

    <section id="sec-loja-customers" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="user-round" class="w-5 h-5 text-brand-violet"></i>
        <h2 class="font-display text-lg font-semibold text-white">6 · Clientes</h2>
        <span class="ml-1 text-xs text-slate-400" id="cli-count"></span></div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="flex gap-1 flex-wrap" id="cli-filters">
          <button data-cli="todos"    class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white">Todos</button>
          <button data-cli="varejo"   class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Varejo</button>
          <button data-cli="atacado"  class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Atacado (motoboy)</button>
          <button data-cli="inativos" class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Inativos</button>
        </div>
        <div class="flex items-center gap-2 ml-auto">
          <label class="text-xs text-slate-400">por página
            <select id="cli-per" class="ml-1 bg-ink-700/60 border border-line rounded-lg px-2 py-1 text-sm text-white">
              <option value="25">25</option><option value="50">50</option><option value="100">100</option></select></label>
          <button id="export-clientes" class="cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-green/15 text-brand-green hover:bg-brand-green/25 inline-flex items-center gap-1.5">
            <i data-lucide="file-down" class="w-4 h-4"></i> Exportar Excel</button>
        </div>
      </div>
      <div class="card rounded-2xl p-5 overflow-x-auto"><div id="customers"></div></div>
      <div class="flex items-center justify-center gap-1 flex-wrap" id="customers-pager"></div>
    </section>

    <section id="sec-loja-ai" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="sparkles" class="w-5 h-5 text-brand-cyan"></i>
        <h2 class="font-display text-lg font-semibold text-white">7 · Sugestões da IA — vender mais</h2>
        <span class="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-ink-600 text-slate-400" id="loja-ai-badge">IA</span></div>
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="card rounded-2xl p-5 border-brand-green/20"><h3 class="font-medium text-brand-green mb-3 flex items-center gap-2"><i data-lucide="circle-check" class="w-4 h-4"></i> O que está indo bem</h3><ul class="space-y-2 text-sm text-slate-300" id="loja-diag-ok"></ul></div>
        <div class="card rounded-2xl p-5 border-brand-red/20"><h3 class="font-medium text-brand-red mb-3 flex items-center gap-2"><i data-lucide="circle-alert" class="w-4 h-4"></i> O que está travando vendas</h3><ul class="space-y-2 text-sm text-slate-300" id="loja-diag-bad"></ul></div>
      </div>
      <div class="card rounded-2xl p-5 bg-gradient-to-r from-brand-violet/10 to-transparent border-brand-violet/20">
        <h3 class="text-sm font-semibold text-brand-violet mb-1">Maior oportunidade agora</h3>
        <p class="text-slate-200" id="loja-gap"></p></div>
      <div class="space-y-3" id="loja-recs"></div>
    </section>`;
}

function renderStaticLoja() {
  // identidade do header (logo Emaús + "Loja Integrada") é fixada por setIdentity no boot
  const upTxt = 'Atualizado em ' + new Date(LOJA.generated_at).toLocaleString('pt-BR');
  if ($('updated-at')) $('updated-at').textContent = upTxt;
  if ($('updated-at-m')) $('updated-at-m').textContent = upTxt;
  renderStock();
  renderPedidos();
  renderCustomers();
  renderAI();
  if ($('loja-foot')) $('loja-foot').textContent = LOJA.note || '';
}

// ---------- janelado (7/14/30/60/90d) ----------
// FALLBACK do intervalo personalizado: só roda quando api/loja_vendas.php?de=&ate= falha
// (renderWindow tenta o endpoint ao vivo primeiro). Agrega KPIs + ranking a partir do
// snapshot de pedidos crus (Plan 013) num intervalo [de,ate]. Mesma forma de
// LOJA.windows[w] → renderKPIs/MaisVendidos/Ranking funcionam sem mudança.
function windowFromRange(de, ate) {
  const ped = (LOJA.pedidos || []).filter((p) => {
    const d = String(p.data || '').slice(0, 10);
    // pedidoPago: mesma definição de venda paga do painel inteiro (app-shared.js).
    // Sem ela, contava como venda tudo que o PEDIDO_PAGO_SQL exclui — 5,59% da
    // receita medido em 04/08/2026: 3,03% "Pagamento devolvido" + 2,56% pagamento
    // ainda não confirmado ("em análise"/"aguardando") (plano 169).
    return d && d >= de && d <= ate && pedidoPago(p.situacao, p.cancelado);
  });
  const receita = ped.reduce((s, p) => s + (Number(p.total) || 0), 0);
  const n = ped.length;
  const cliCount = {};
  const by = {};
  ped.forEach((p) => {
    if (p.cliente_id) cliCount[p.cliente_id] = (cliCount[p.cliente_id] || 0) + 1;
    (p.itens || []).forEach((it) => {
      const pid = String(it.produto_id || it.sku || it.nome || '—');
      const b = (by[pid] ||= { nome: it.nome || '(produto)', sku: it.sku || '', qty: 0, receita: 0, produto_id: it.produto_id });
      b.qty += Number(it.qtd) || 0;
      b.receita += Number(it.subtotal) || 0;
    });
  });
  const nCli = Object.keys(cliCount).length;
  const recompra = nCli ? Math.round(Object.values(cliCount).filter((x) => x >= 2).length / nCli * 100) : null;
  const vals = Object.values(by);
  return {
    overview: { pedidos: n, receita, ticket_medio: n ? receita / n : 0, recompra_pct: n ? recompra : null },
    mais_vendidos: [...vals].sort((a, b) => b.qty - a.qty),
    ranking_receita: [...vals].sort((a, b) => b.receita - a.receita),
  };
}

/* async (plano 169): o modo intervalo tenta o sqlite ao vivo antes de cair no snapshot.
   renderWindow tem 3 chamadores (boot, __rerender, bindPeriods) — nenhum aguarda o
   retorno nem usa o valor, então virar async não muda nada neles. */
async function renderWindow() {
  const custom = !!LOJA_RANGE;
  const lbl = $('loja-range-label');
  /* Antes, um preset sem janela no JSON era ESCONDIDO ("botão que não existe é
     melhor que botão que mente"). Com o seletor único isso viraria uma tela
     diferente das outras — que é o defeito que o plano 155 conserta. A intenção
     fica, virando AVISO: o botão aparece em toda tela e a tela diz a verdade. */
  const faltando = !custom && LOJA.windows && !LOJA.windows[LOJA_WINDOW];
  // fallback: snapshot local, filtrado pelo mesmo critério de venda paga (windowFromRange).
  let win = custom ? windowFromRange(LOJA_RANGE.de, LOJA_RANGE.ate) : ((LOJA.windows || {})[LOJA_WINDOW] || {});
  let fonte = 'snapshot da última coleta';
  if (custom) {
    // Guarda de resposta fora de ordem (plano 169): captura de/ate ANTES do await. Se o
    // operador trocar o intervalo de novo enquanto esta chamada voa, LOJA_RANGE muda e a
    // resposta (de outra pergunta) é descartada — sem isso, a última a chegar pintava a
    // tela, podendo mostrar a receita de OUTRO intervalo.
    const { de, ate } = LOJA_RANGE;
    try {
      const r = await fetch(`api/loja_vendas.php?de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}`, { cache: 'no-store' });
      if (!LOJA_RANGE || LOJA_RANGE.de !== de || LOJA_RANGE.ate !== ate) return;   // fora de ordem: descarta
      if (r.ok) {
        const j = await r.json();
        if (!LOJA_RANGE || LOJA_RANGE.de !== de || LOJA_RANGE.ate !== ate) return;   // idem, pós-parse
        if (j && j.ok && j.janelas && j.janelas.custom) { win = j.janelas.custom; fonte = 'sqlite ao vivo'; }
      }
    } catch (_) {
      // A guarda tem que valer aqui também: se esta chamada já está obsoleta e ela
      // FALHOU, cair no fallback repintaria os números do intervalo antigo sob o
      // rótulo do novo. Descarta em silêncio, como no caminho de sucesso.
      if (!LOJA_RANGE || LOJA_RANGE.de !== de || LOJA_RANGE.ate !== ate) return;
      /* senão: fica com o snapshot, mesma disciplina de sobreporVendasVivo */
    }
  }
  if (lbl) {
    lbl.textContent = custom
      ? `intervalo ${dmy(LOJA_RANGE.de)} a ${dmy(LOJA_RANGE.ate)} · fonte: ${fonte} · a IA segue na janela selecionada`
      : (faltando ? `a janela de ${LOJA_WINDOW} não veio na última coleta — os números abaixo podem estar vazios por isso, não por falta de venda` : '');
  }
  renderKPIs(win);
  renderMaisVendidos(win);
  renderActions(win);
  renderRanking(win);
  renderDiagRecs(LOJA_WINDOW);   // IA fica na janela fixa; intervalo não roda IA (sem custo por chamada)
  lucide.createIcons();
}

function renderKPIs(win) {
  const o = win.overview || {};
  // Recorte OFF (Plano 237): a venda de loja física (Bling) já está somada nos cards acima —
  // esta linha só SINALIZA quanto dela está lá dentro. Escondida quando 0 (telas antigas sem
  // Bling, ou janela sem venda física, ficam idênticas a antes).
  const offLbl = $('loja-off-label');
  if (offLbl) {
    if (o.off_pedidos > 0) {
      offLbl.textContent = `· Vendas OFF: ${brl(o.off_receita)} (${nf(o.off_pedidos)} pedidos)`;
      offLbl.classList.remove('hidden');
    } else {
      offLbl.textContent = '';
      offLbl.classList.add('hidden');
    }
  }
  const cards = [
    ['Pedidos', nf(o.pedidos), 'shopping-cart', C.blue],
    ['Receita', brl(o.receita), 'banknote', C.green],
    ['Ticket médio', brl(o.ticket_medio), 'receipt', C.violet],
    ['Recompra', o.recompra_pct != null ? o.recompra_pct + '%' : '—', 'repeat', C.pink],
  ];
  const wrap = $('loja-kpis'); wrap.innerHTML = '';
  cards.forEach(([t, v, ico, col]) => {
    // Plano 240: min-w-0 no card (filho do grid grid-cols-2) + break-words no valor —
    // "Receita" com valor de 6+ dígitos vazava/cortava no celular.
    const c = el('div', 'card rounded-2xl p-5 min-w-0');
    c.innerHTML = `<div class="flex items-center justify-between">
        <p class="text-sm text-slate-400">${t}</p>
        <div class="grid place-items-center w-9 h-9 rounded-xl shrink-0" style="background:${col}0f"><i data-lucide="${ico}" class="w-4.5 h-4.5" style="color:${col}"></i></div></div>
      <p class="font-display text-2xl sm:text-3xl font-bold text-white tnum mt-3 break-words">${v}</p>`;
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
    <div class="min-w-0 flex-1"><p class="text-sm text-white truncate">${liLink(prodHref(p), esc(p.nome || '—'))}</p>
      <p class="text-[11px] text-slate-500">${esc(p.sku || '')}</p></div>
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
    c.innerHTML = `<div class="grid place-items-center w-9 h-9 rounded-lg shrink-0" style="background:${col}0f"><i data-lucide="${ico[a.tipo] || 'circle-dot'}" class="w-4.5 h-4.5" style="color:${col}"></i></div>
      <div class="min-w-0 flex-1"><div class="flex items-center gap-2 flex-wrap"><p class="font-semibold text-white">${esc(a.titulo)}</p>
        <span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${col}0f;color:${col}">${esc(a.prioridade || '')}</span></div>
        <p class="text-sm text-slate-400 mt-1">${esc(a.detalhe || '')}</p></div>`;
    wrap.appendChild(c);
  });
}

/* Estoque do snapshot é do último run do collector (já chegou a 76 h de idade). A tabela
   `produtos` do host é mantida pelo Webhook Produtos da Loja Integrada em tempo real, então
   quando ela responde `ok` ela VENCE — mas só nos recortes que ela sabe calcular.
   `parado` (tem estoque e não vende) depende de venda na janela, que é dado de PEDIDO:
   continua vindo do snapshot. Qualquer falha aqui é silenciosa de propósito — o painel
   segue mostrando o snapshot em vez de quebrar. (Plano 152) */
/* Janelas de venda: o snapshot é do último run do collector no Mac; o sqlite do host tem os
   pedidos em tempo real (webhook). Quando o endpoint responde, ele VENCE. (Plano 153)

   ⚠️ Os números MUDAM ao trocar de fonte, e isso é intencional — o endpoint usa o
   PEDIDO_PAGO_SQL (exclui cancelado, pendente E estorno), enquanto o collector excluía só
   cancelado e portanto contava "Pagamento devolvido" como receita (~4,5% a mais em 90 d,
   medido em 27/07). Guardamos `criterio` e `receita_estimada` para o painel poder ser
   honesto sobre isso em vez de exibir precisão que não tem.

   Qualquer falha é silenciosa de propósito: fica o snapshot em vez de tela quebrada. */
async function sobreporVendasVivo() {
  if (!LOJA || LOJA.status !== 'ok') return;
  try {
    const r = await fetch('api/loja_vendas.php', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!j || !j.ok || !j.janelas) return;
    // Só sobrepõe as janelas que vieram — não apaga do snapshot o que o endpoint não mandou.
    LOJA.windows = Object.assign({}, LOJA.windows, j.janelas);
    LOJA.vendas_fonte = {
      fonte: j.fonte, generated_at: j.generated_at,
      criterio: j.criterio, receita_estimada: j.receita_estimada,
    };
  } catch (_) { /* fica com o snapshot */ }
}

async function sobreporEstoqueVivo() {
  if (!LOJA || LOJA.status !== 'ok') return;
  try {
    const r = await fetch('api/produtos.php?estoque=1', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!j || !j.ok || !j.estoque) return;   // status 'awaiting' = webhook não cadastrado
    LOJA.estoque = Object.assign({}, LOJA.estoque, {
      zerado: j.estoque.zerado,
      baixo: j.estoque.baixo,
    });
    LOJA.estoque_fonte = { fonte: j.fonte, generated_at: j.generated_at };
  } catch (_) { /* fica com o snapshot */ }
}

// ---------- point-in-time (estoque, clientes, IA) ----------
function stockRow(p, extra) {
  return `<div class="flex items-center gap-3">
    <div class="min-w-0 flex-1"><p class="text-sm text-white truncate">${liLink(prodHref(p), esc(p.nome || '—'))}</p>
      <p class="text-[11px] text-slate-500">${esc(p.sku || '')}</p></div>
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

// Lista completa de clientes (fallback ao formato antigo só-inativos).
function clientesAll() { return LOJA.clientes || LOJA.clientes_inativos || []; }
function clientesFiltrados() {
  const f = {
    todos: () => true,
    inativos: (c) => c.inativo,
    atacado: (c) => !!c.atacado,
    varejo: (c) => !c.atacado,
  }[CLI_FILTER] || (() => true);
  return clientesAll().filter(f);
}

function renderCustomers() {
  const all = clientesFiltrados();
  if ($('cli-count')) $('cli-count').textContent = `· ${nf(all.length)} no filtro`;
  const pages = Math.max(1, Math.ceil(all.length / CLI_PER));
  if (CLI_PAGE > pages) CLI_PAGE = pages;
  const slice = all.slice((CLI_PAGE - 1) * CLI_PER, CLI_PAGE * CLI_PER);
  if (!slice.length) { $('customers').innerHTML = '<p class="text-sm text-slate-500">Nenhum cliente no filtro.</p>'; $('customers-pager').innerHTML = ''; return; }
  const rows = slice.map((c) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${liLink(cliUrl(c.cliente_id), esc(c.nome_completo || '—'))}</td>
    <td class="py-2 pr-4">${c.atacado
      ? `<span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${C.amber}0f;color:${C.amber}">Atacado</span>`
      : `<span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${C.slate}0f;color:${C.slate}">Varejo</span>`}</td>
    <td class="py-2 pr-4">${c.inativo ? `<span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${C.red}0f;color:${C.red}">inativo</span>` : '<span class="text-slate-500 text-xs">ativo</span>'}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.dias_sem_comprar)} dias</td>
    <td class="py-2 pr-4 text-slate-400">${dmy(c.ultima_compra)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
    <td class="py-2 text-slate-300 tnum">${brl(c.total_gasto)}</td></tr>`).join('');
  // Plano 240: overflow-x-auto — min-w-[680px] sem wrapper vazava a página inteira no celular.
  $('customers').innerHTML = `<div class="overflow-x-auto"><table class="w-full text-sm min-w-[680px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Tipo</th>
      <th class="pb-2 pr-4 font-medium">Situação</th><th class="pb-2 pr-4 font-medium">Sem comprar</th>
      <th class="pb-2 pr-4 font-medium">Última compra</th><th class="pb-2 pr-4 font-medium">Pedidos</th>
      <th class="pb-2 font-medium">Total gasto</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  renderCustomersPager(pages);
}

function renderCustomersPager(pages) {
  const wrap = $('customers-pager'); if (!wrap) return;
  if (pages <= 1) { wrap.innerHTML = ''; return; }
  const btn = (label, page, on, dis) =>
    `<button class="cli-page cursor-pointer px-2.5 py-1 text-sm rounded-lg ${on ? 'bg-brand-blue text-white' : dis ? 'text-slate-600' : 'text-slate-400 hover:text-white'}" ${dis ? 'disabled' : `data-page="${page}"`}>${label}</button>`;
  // janela de páginas em torno da atual (mostra pelo menos ~10 quando houver)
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
    b.addEventListener('click', () => { CLI_PAGE = parseInt(b.dataset.page, 10); renderCustomers(); }));
}

// Liga filtros + por-página + export (chamado uma vez no boot).
function bindCustomerControls() {
  document.querySelectorAll('.cli-btn').forEach((b) => b.addEventListener('click', () => {
    CLI_FILTER = b.dataset.cli; CLI_PAGE = 1;
    document.querySelectorAll('.cli-btn').forEach((x) => {
      const on = x.dataset.cli === CLI_FILTER;
      x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
    });
    renderCustomers();
  }));
  const per = $('cli-per');
  if (per) per.addEventListener('change', () => { CLI_PER = parseInt(per.value, 10) || 25; CLI_PAGE = 1; renderCustomers(); });
  const exp = $('export-clientes');
  if (exp) exp.addEventListener('click', exportClientesExcel);
}

// Plan 011: exporta os clientes do FILTRO atual para CSV (abre direto no Excel pt-BR:
// BOM UTF-8 + separador ';').
function exportClientesExcel() {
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
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const head = cols.map((c) => esc(c[0])).join(';');
  const body = rows.map((c) => cols.map(([, f]) => esc(f(c))).join(';')).join('\r\n');
  const csv = '﻿' + head + '\r\n' + body;       // BOM + CRLF
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `clientes-${CLI_FILTER}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ---------- Pedidos (Plan 013): lista + filtros + paginação + export ----------
function pedidosAll() { return LOJA.pedidos || []; }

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
    sel.innerHTML = '<option value="">Todas</option>'
      + distinct(key).map((v) => `<option value="${String(v).replace(/"/g, '&quot;')}">${esc(v)}</option>`).join('');
  });
}

function renderPedidos() {
  const all = pedidosFiltrados();
  if ($('ped-count')) $('ped-count').textContent = `· ${nf(all.length)} no filtro`;
  const pages = Math.max(1, Math.ceil(all.length / PED_PER));
  if (PED_PAGE > pages) PED_PAGE = pages;
  const slice = all.slice((PED_PAGE - 1) * PED_PER, PED_PAGE * PED_PER);
  if (!slice.length) { $('pedidos').innerHTML = '<p class="text-sm text-slate-500">Nenhum pedido no filtro.</p>'; $('pedidos-pager').innerHTML = ''; return; }
  const rows = slice.map((p) => {
    const itens = (p.itens || []).map((i) => `${i.qtd}× ${esc(i.nome || i.sku || '—')}`).join(' · ');
    const motoboy = String(p.forma_envio || '').toLowerCase() === 'motoboy';
    return `<tr class="border-t border-line align-top">
      <td class="py-2 pr-4 text-white tnum">${p.numero ?? '—'}</td>
      <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(p.data)}</td>
      <td class="py-2 pr-4 text-white">${liLink(cliUrl(p.cliente_id), esc(p.cliente_nome || '—'))}<br><span class="text-[11px] text-slate-500">${esc(p.email || '')}</span></td>
      <td class="py-2 pr-4"><span class="text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap" style="background:${C.slate}0f;color:${C.slate}">${esc(p.situacao || '—')}</span></td>
      <td class="py-2 pr-4 text-slate-300">${motoboy ? `<span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${C.amber}0f;color:${C.amber}">${esc(p.forma_envio)}</span>` : esc(p.forma_envio || '—')}</td>
      <td class="py-2 pr-4 text-slate-400">${esc(p.forma_pagamento || '—')}</td>
      <td class="py-2 pr-4 text-white tnum whitespace-nowrap">${brl(p.total)}</td>
      <td class="py-2 text-[11px] text-slate-500 max-w-[260px] truncate" title="${itens}">${itens}</td></tr>`;
  }).join('');
  // Plano 240: overflow-x-auto — min-w-[920px] sem wrapper vazava a página inteira no celular.
  $('pedidos').innerHTML = `<div class="overflow-x-auto"><table class="w-full text-sm min-w-[920px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Nº</th><th class="pb-2 pr-4 font-medium">Data</th>
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Situação</th>
      <th class="pb-2 pr-4 font-medium">Envio</th><th class="pb-2 pr-4 font-medium">Pagamento</th>
      <th class="pb-2 pr-4 font-medium">Total</th><th class="pb-2 font-medium">Itens</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
  renderPedidosPager(pages);
}

function renderPedidosPager(pages) {
  const wrap = $('pedidos-pager'); if (!wrap) return;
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
    b.addEventListener('click', () => { PED_PAGE = parseInt(b.dataset.page, 10); renderPedidos(); }));
}

// Liga filtros + por-página + limpar + export (chamado uma vez no boot).
const PED_BIND = [['pf-numero', 'numero'], ['pf-de', 'de'], ['pf-ate', 'ate'], ['pf-email', 'email'],
  ['pf-situacao', 'situacao'], ['pf-forma_pagamento', 'forma_pagamento'], ['pf-forma_envio', 'forma_envio'],
  ['pf-cep', 'cep'], ['pf-rastreamento', 'rastreamento'], ['pf-sku', 'sku'], ['pf-cupom', 'cupom'], ['pf-utm', 'utm']];
function bindPedidoControls() {
  fillPedidoSelects();
  PED_BIND.forEach(([id, key]) => {
    const e = $(id); if (!e) return;
    const ev = (e.tagName === 'SELECT' || e.type === 'date') ? 'change' : 'input';
    e.addEventListener(ev, () => { PED_F[key] = e.value.trim(); PED_PAGE = 1; renderPedidos(); });
  });
  const clr = $('ped-clear');
  if (clr) clr.addEventListener('click', () => {
    Object.keys(PED_F).forEach((k) => { PED_F[k] = ''; });
    PED_BIND.forEach(([id]) => { const e = $(id); if (e) e.value = ''; });
    PED_PAGE = 1; renderPedidos();
  });
  const per = $('ped-per');
  if (per) per.addEventListener('change', () => { PED_PER = parseInt(per.value, 10) || 25; PED_PAGE = 1; renderPedidos(); });
  const exp = $('export-pedidos');
  if (exp) exp.addEventListener('click', exportPedidosExcel);
}

// Exporta os pedidos do FILTRO atual para CSV (Excel pt-BR: BOM UTF-8 + ';').
function exportPedidosExcel() {
  const rows = pedidosFiltrados();
  const cols = [
    ['Número', (p) => p.numero ?? ''],
    ['Data', (p) => dmy(p.data)],
    ['Cliente', (p) => p.cliente_nome || ''],
    ['E-mail', (p) => p.email || ''],
    ['Situação', (p) => p.situacao || ''],
    ['Forma de envio', (p) => p.forma_envio || ''],
    ['Forma de pagamento', (p) => p.forma_pagamento || ''],
    ['CEP', (p) => p.cep || ''],
    ['Rastreamento', (p) => p.rastreamento || ''],
    ['Cupom', (p) => p.cupom || ''],
    ['UTM', (p) => p.utm_campaign || ''],
    ['Total (R$)', (p) => (p.total ?? 0).toFixed(2).replace('.', ',')],
    ['Itens', (p) => (p.itens || []).map((i) => `${i.qtd}x ${i.nome || i.sku || ''}`).join(' | ')],
  ];
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const head = cols.map((c) => esc(c[0])).join(';');
  const body = rows.map((p) => cols.map(([, f]) => esc(f(p))).join(';')).join('\r\n');
  const csv = '﻿' + head + '\r\n' + body;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'pedidos.csv';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function renderAI() {
  // Só o selinho do provedor aqui; diag+recs são por janela (Plan 004) em renderDiagRecs.
  const ai = LOJA.ai || {};
  const badge = $('loja-ai-badge');
  if (badge) badge.textContent = aiLabel(ai._source, ai._at);
}

// Diagnóstico + recomendações da janela selecionada (Plan 004). Lê LOJA.ai.por_janela[win]
// com fallback ao formato antigo.
function renderDiagRecs(win) {
  const ai = LOJA.ai || {};
  const block = (ai.por_janela && ai.por_janela[win]) ? ai.por_janela[win] : ai;
  const diag = block.diagnostico || {};
  if ($('loja-diag-ok')) $('loja-diag-ok').innerHTML = (diag.funcionando || []).map(li).join('') || '<li class="text-slate-500">—</li>';
  if ($('loja-diag-bad')) $('loja-diag-bad').innerHTML = (diag.travando || []).map(li).join('') || '<li class="text-slate-500">—</li>';
  if ($('loja-gap')) $('loja-gap').textContent = diag.maior_gap || '—';
  const wrap = $('loja-recs'); if (!wrap) return;
  wrap.innerHTML = '';
  (block.recomendacoes || []).forEach((r, i) => {
    const col = PRIO[r.impacto] || C.slate;
    const c = el('div', 'card rounded-2xl p-4 flex gap-4 items-start');
    c.innerHTML = `<div class="grid place-items-center w-8 h-8 rounded-lg shrink-0 font-display font-bold on-accent" style="background:${C.green}">${i + 1}</div>
      <div class="min-w-0 flex-1"><div class="flex items-center gap-2 flex-wrap"><p class="font-semibold text-white">${esc(r.acao)}</p>
        <span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${col}0f;color:${col}">impacto ${esc(r.impacto || '—')}</span></div>
        <p class="text-sm text-slate-400 mt-1">${esc(r.justificativa || '')}</p></div>`;
    wrap.appendChild(c);
  });
  lucide.createIcons();
}

// ---------- nav/spy/period ----------
/* Seletor de período (plano 155): componente único de app-shared.js.
   `modo: 'aproximado'` — as janelas vêm prontas do snapshot; um intervalo
   arbitrário é recomposto de `windowFromRange`. A ressalva é desta página, via
   a opção de ressalva do componente (plano 168).
   Sem `min` de propósito (plano 169 + 168): o intervalo personalizado é respondido
   pelo sqlite AO VIVO, que tem anos de histórico — enquanto LOJA.pedidos é o
   snapshot de 95 dias (RECENT_DAYS). Derivar o piso do snapshot faria a tela
   recusar com "Só temos dados a partir de ..." uma data que o servidor sabe
   responder: mentira, que é o defeito que o 168 existe para matar. `max` fica
   porque data no futuro não tem dado em fonte nenhuma. */
function bindPeriods() {
  const box = $('periodo'); if (!box) return;
  const r0 = LOJA_RANGE || {};
  const hoje = ultimosNDias(1)[1];
  box.innerHTML = periodoControl({ id: 'per', valor: LOJA_RANGE ? 'custom' : LOJA_WINDOW,
    de: r0.de, ate: r0.ate, modo: 'aproximado', max: hoje,
    dicaCustom: `No intervalo, os KPIs e os rankings de produto são recompostos para o `
      + `recorte exato. A IA continua na janela de ${LOJA_WINDOW}.` });
  periodoBind(box, { id: 'per', de: r0.de, ate: r0.ate, max: hoje, onChange: (v, r) => {
    if (v === 'custom') {
      if (!r.de || !r.ate) { LOJA_RANGE = { de: r.de, ate: r.ate }; bindPeriods(); return; }
      LOJA_RANGE = { de: r.de, ate: r.ate };
    } else { LOJA_RANGE = null; LOJA_WINDOW = v; }
    renderWindow(); bindPeriods();
  } });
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
