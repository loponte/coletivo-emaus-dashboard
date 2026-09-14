/* app-relatorios-numeros.js — "Números da loja" (plano 161).

   Os relatórios que o operador tirava no admin da Loja Integrada, agora aqui e na
   hora. Lá eles são assíncronos: a LI gera, manda por e-mail e limita a 100 mil
   linhas. O mesmo dado já está no nosso sqlite, em tempo real pelo webhook.

   O número não é aproximação. Conferido contra o "Relatório de Vendas por data" da
   própria LI (03/08/2026, 27/07 a 02/08), lendo o banco de PRODUÇÃO:
   56 de 56 valores idênticos, incluindo a coluna Envio.

   Regra que governa esta tela: NENHUM número é calculado aqui. O servidor manda
   pronto; o JS só desenha e soma a linha de total das colunas que já vieram. */

let REL_TIPO = 'trafego_total';
let REL_JAN = '30d';                 // preset do componente de período (plano 155)
let REL_DE = null, REL_ATE = null;
let REL_DADOS = null;
let REL_SEQ = 0;                     // descarta resposta velha (idioma de CLI_FETCH_SEQ)
/* Plano 218: ordenação LOCAL da tabela. As linhas já chegaram inteiras do
   servidor — reordenar não refaz request. Mesmo ciclo de 3 cliques da tabela de
   Clientes na Gestão (app-shared.js:230): 1º decrescente, 2º crescente, 3º volta
   à ordem que o servidor mandou. */
let REL_SORT = { key: null, dir: -1 };

const REL_TIPOS = [
  ['trafego_total',   'Tráfego total'],
  ['vendas_por_data', 'Vendas por data'],
  ['resumo',          'Resumo'],
  ['produtos',        'Produtos'],
  ['cupons',          'Cupons'],
  ['utm',             'Campanhas (UTM)'],
];

/* Colunas por relatório: [chave, rótulo, formato]. O formato decide alinhamento e
   se entra na linha de total — dinheiro e quantidade somam, data e texto não. */
const REL_COLS = {
  vendas_por_data: [
    ['dia', 'Dia', 'data'], ['pedidos', 'Pedidos', 'num'], ['finalizados', 'Finalizados', 'num'],
    ['subtotal_fin', 'Subtotal fin.', 'brl'], ['envio_fin', 'Envio fin.', 'brl'],
    ['desconto_fin', 'Descontos fin.', 'brl'], ['total_fin', 'Total fin.', 'brl'],
    ['nao_fin', 'Não finalizados', 'num'], ['subtotal_nfin', 'Subtotal n/fin.', 'brl'],
    ['desconto_nfin', 'Descontos n/fin.', 'brl'], ['total_nfin', 'Total n/fin.', 'brl'],
  ],
  produtos: [
    ['sku', 'SKU', 'txt'], ['nome', 'Produto', 'txt'], ['qtd', 'Peças', 'num'],
    ['pedidos', 'Pedidos', 'num'], ['receita', 'Receita*', 'brl'],
  ],
  cupons: [
    ['cupom', 'Cupom', 'txt'], ['pedidos', 'Pedidos', 'num'], ['finalizados', 'Finalizados', 'num'],
    ['receita', 'Receita', 'brl'], ['desconto', 'Desconto dado', 'brl'],
    ['primeiro', 'Primeiro uso', 'data'], ['ultimo', 'Último uso', 'data'],
  ],
  utm: [
    ['campanha', 'Campanha', 'txt'], ['id_meta', 'ID na Meta', 'txt'],
    ['pedidos', 'Pedidos', 'num'], ['finalizados', 'Finalizados', 'num'], ['receita', 'Receita', 'brl'],
  ],
};

function boot() {
  buildTopNav('relatorios');
  bindShellControls();
  applyTheme(currentTheme(), false);
  loadIdentity();
  const [d1, d2] = ultimosNDias(30);
  REL_DE = d1; REL_ATE = d2;
  scaffold();
  carregar();
}

function scaffold() {
  $('rel-numeros').innerHTML = `
    <div class="card rounded-2xl p-4 mb-4">
      <div class="glass inline-flex p-1 rounded-xl gap-1 flex-wrap mb-3" role="tablist" aria-label="Relatório">
        ${REL_TIPOS.map(([k, rot]) => `<button type="button" data-rel="${esc(k)}"
          class="rel-btn min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">${esc(rot)}</button>`).join('')}
      </div>
      <div id="rel-periodo"></div>
    </div>
    <div id="rel-cabecalho" class="mb-3"></div>
    <div id="rel-corpo"></div>`;
  document.querySelectorAll('.rel-btn').forEach((b) => b.addEventListener('click', () => {
    REL_TIPO = b.dataset.rel;
    REL_SORT = { key: null, dir: -1 };   // plano 218: cada aba tem colunas próprias
    pintaTipos(); carregar();
  }));
  pintaTipos();
  desenhaPeriodo();
  lucide.createIcons();
}

function pintaTipos() {
  document.querySelectorAll('.rel-btn').forEach((b) => {
    const on = b.dataset.rel === REL_TIPO;
    b.classList.toggle('bg-brand-blue', on); b.classList.toggle('text-white', on);
    b.classList.toggle('font-medium', on);   b.classList.toggle('text-slate-400', !on);
    b.setAttribute('aria-selected', String(on));
  });
}

function desenhaPeriodo() {
  const box = $('rel-periodo'); if (!box) return;
  if (REL_TIPO === 'trafego_total') {
    const janelas = [['7d', '7 dias'], ['14d', '14 dias'], ['30d', '30 dias'], ['60d', '60 dias'], ['90d', '90 dias']];
    box.innerHTML = `<div class="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0"><div class="glass inline-flex max-w-full overflow-x-auto p-1 rounded-xl gap-1" role="tablist" aria-label="Período">${janelas.map(([v, r]) => `<button type="button" data-trafego-per="${v}" role="tab" aria-selected="${v === REL_JAN}" class="min-h-11 px-3.5 text-sm rounded-lg cursor-pointer transition-colors shrink-0 whitespace-nowrap ${v === REL_JAN ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 hover:text-white'}">${r}</button>`).join('')}</div><p class="text-[12px] text-slate-500">Janelas pré-calculadas do GA4 e da Meta.</p></div>`;
    box.querySelectorAll('[data-trafego-per]').forEach((b) => b.addEventListener('click', () => {
      REL_JAN = b.dataset.trafegoPer;
      const [d1, d2] = ultimosNDias(parseInt(REL_JAN, 10)); REL_DE = d1; REL_ATE = d2;
      desenhaPeriodo(); carregar();
    }));
    return;
  }
  box.innerHTML = periodoControl({ id: 'rel', valor: REL_JAN, de: REL_DE, ate: REL_ATE, modo: 'exato' });
  periodoBind(box, { id: 'rel', de: REL_DE, ate: REL_ATE, onChange: (v, r) => {
    REL_JAN = v;
    if (v === 'custom') {
      if (!r.de || !r.ate) { desenhaPeriodo(); return; }
      REL_DE = r.de; REL_ATE = r.ate;
    } else { const [d1, d2] = ultimosNDias(parseInt(v, 10)); REL_DE = d1; REL_ATE = d2; }
    desenhaPeriodo(); carregar();
  } });
}

async function carregar() {
  const seq = ++REL_SEQ;
  ttFechar();                        // drawer de detalhe não sobrevive à troca de janela/aba
  $('rel-corpo').innerHTML = '<p class="text-sm text-slate-500 py-6">Carregando…</p>';
  const url = REL_TIPO === 'trafego_total'
    ? `api/relatorios_trafego.php?janela=${encodeURIComponent(REL_JAN)}`
    : `api/relatorios_loja.php?tipo=${encodeURIComponent(REL_TIPO)}&de=${encodeURIComponent(REL_DE)}&ate=${encodeURIComponent(REL_ATE)}`;
  const j = await fetch(url, { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  if (seq !== REL_SEQ) return;   // uma busca mais nova já saiu — descarta esta
  if (!j || j.ok === false) {
    const msg = (j && (j.error || (j.status === 'awaiting' ? 'Banco de clientes ainda não publicado no servidor.' : null)))
              || 'Não consegui montar o relatório agora.';
    $('rel-corpo').innerHTML = `<div class="card rounded-2xl p-4"><p class="text-sm text-brand-red py-2">${esc(msg)}</p></div>`;
    $('rel-cabecalho').innerHTML = '';
    return;
  }
  REL_DADOS = j;
  desenha();
}

/* Acessores para sortRows: valor CRU (r[k]), nunca o texto formatado — `dmy()`
   devolve dd/mm/aaaa, que ordenado como string põe 01/09 antes de 02/08. Número
   vai como Number para o sortRows comparar numericamente. Compartilhado entre
   desenha() e baixarCSV() (plano 218) para a tela e o CSV saírem na mesma ordem. */
function acessoresDe(cols) {
  return Object.fromEntries(cols.map(([k, , f]) => [
    k, (f === 'brl' || f === 'num') ? (r) => Number(r[k]) || 0 : (r) => String(r[k] ?? ''),
  ]));
}

const rotuloRel = (t) => (REL_TIPOS.find(([k]) => k === t) || [, t])[1];

function desenha() {
  const j = REL_DADOS;

  /* Tráfego total desvia ANTES do cabeçalho genérico. O payload dele não tem `linhas`
     — montar o cabeçalho comum primeiro imprimia "0 linhas" no topo da tela, um número
     sem referente que o operador leu como "não veio dado". Quem não é tabela escreve
     o próprio cabeçalho. */
  if (REL_TIPO === 'trafego_total') return desenhaTrafegoTotal(j);

  const rot = rotuloRel(REL_TIPO);
  const linhas = j.linhas || [];

  $('rel-cabecalho').innerHTML = `<p class="text-sm text-slate-400">
    <b class="text-white">${esc(rot)}</b> · ${dmy(j.de)} a ${dmy(j.ate)}
    ${REL_TIPO === 'resumo' ? '' : `· ${nf(linhas.length)} linha${linhas.length === 1 ? '' : 's'}`}</p>`;

  if (REL_TIPO === 'resumo') return desenhaResumo(j.resumo || {});

  if (!linhas.length) {
    $('rel-corpo').innerHTML = '<div class="card rounded-2xl p-6"><p class="text-sm text-slate-500">Nada neste período.</p></div>';
    return;
  }

  const cols = REL_COLS[REL_TIPO];
  const fmt = (v, f) => f === 'brl' ? brl(v || 0) : f === 'num' ? nf(v || 0) : f === 'data' ? dmy(v) : esc(v == null ? '—' : v);
  const alin = (f) => (f === 'txt' ? '' : 'text-right');

  const linhasOrd = sortRows(linhas, REL_SORT, acessoresDe(cols));

  const cabec = cols.map(([k, rot2, f]) => {
    const ativo = REL_SORT.key === k;
    const seta = ativo ? (REL_SORT.dir === -1 ? ' ↓' : ' ↑') : '';
    return `<th class="pb-2 px-3 font-medium whitespace-nowrap cursor-pointer select-none hover:text-white ${alin(f)}" data-sort="${esc(k)}">${esc(rot2)}${seta}</th>`;
  }).join('');
  const corpo = linhasOrd.map((r) => `<tr class="border-t border-line">${
    cols.map(([k, , f]) => `<td class="py-2 px-3 whitespace-nowrap ${alin(f)} ${f === 'txt' ? 'text-slate-200' : 'text-slate-300 tnum'}">${fmt(r[k], f)}</td>`).join('')
  }</tr>`).join('');

  /* Linha de total: soma só o que o SERVIDOR já mandou, coluna a coluna. Nenhuma
     regra de negócio nova — se uma coluna não é somável (data, texto), fica vazia. */
  const totais = cols.map(([k, , f], i) => {
    if (i === 0) return '<td class="py-2 px-3 font-semibold text-white">Total</td>';
    if (f !== 'brl' && f !== 'num') return '<td></td>';
    const soma = linhas.reduce((acc, r) => acc + (Number(r[k]) || 0), 0);
    return `<td class="py-2 px-3 text-right font-semibold text-white tnum">${f === 'brl' ? brl(soma) : nf(soma)}</td>`;
  }).join('');

  $('rel-corpo').innerHTML = `
    <div class="card rounded-2xl p-4">
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">${cabec}</tr></thead>
          <tbody>${corpo}</tbody>
          <tfoot><tr class="border-t-2 border-line">${totais}</tr></tfoot>
        </table>
      </div>
      ${ressalvas(j, linhas)}
      <div class="mt-4"><button id="rel-csv" class="min-h-11 px-4 text-sm rounded-lg bg-brand-blue text-white cursor-pointer font-medium">Baixar CSV</button></div>
    </div>`;
  $('rel-csv').addEventListener('click', baixarCSV);
  bindSort($('rel-corpo'), REL_SORT, desenha);   // plano 218: só redesenha, sem request
}

function desenhaTrafegoTotal(j) {
  /* Cabeçalho próprio: período + o que os três blocos querem dizer. Sem contagem de
     linhas — aqui não há tabela, e o dado das três fontes chega em formatos diferentes. */
  $('rel-cabecalho').innerHTML = `<p class="text-sm text-slate-400">
      <b class="text-white">${esc(rotuloRel('trafego_total'))}</b> · ${dmy(j.de)} a ${dmy(j.ate)}</p>
    <p class="text-[12px] text-slate-500 mt-1 max-w-3xl">Três fontes na mesma janela, medindo coisas diferentes:
      <b class="text-slate-400">de onde veio a venda</b> (pedidos pagos do nosso banco),
      <b class="text-slate-400">de onde veio a visita</b> (sessões do GA4, que não trazem compra) e
      <b class="text-slate-400">o que a Meta cobrou e reportou</b>. Um bloco não vira o outro: a leitura é por comparação.</p>`;

  const d = j.divergencia || {};
  const temMeta = (d.meta_gasto || 0) > 0 || (d.meta_resultados || 0) > 0;

  /* Card sem pedido nenhum não vira botão: abrir uma lista vazia é clique que não leva
     a lugar nenhum, e o operador aprende a não confiar no resto dos cliques. */
  const origem = (j.origem_pedido || []).map((r) => ttCard({
    rotulo: r.rotulo, valor: brl(r.receita),
    sub: `${nf(r.pedidos)} pedido${r.pedidos === 1 ? '' : 's'} · ticket ${brl(r.ticket || 0)}`,
    acao: r.pedidos > 0 ? `data-tt-origem="${esc(r.id)}"` : '',
    verbo: 'Ver os pedidos',
  })).join('');

  const canalOk = !!(j.canal_sessao && j.canal_sessao.detalhe_disponivel);
  const sessoes = (j.canal_sessao && j.canal_sessao.linhas || []).map((r) => ttCard({
    rotulo: r.rotulo, valor: nf(r.sessoes), sub: `${ttPct(r.percentual)} das sessões`,
    extra: ttBarra(r.percentual),
    acao: canalOk && r.sessoes > 0 ? `data-tt-canal="${esc(r.id)}"` : '',
    verbo: 'Ver as páginas',
  })).join('');

  $('rel-corpo').innerHTML = `
    <section><div class="mb-2"><h2 class="font-display font-semibold text-white">Origem do pedido</h2><p class="text-[12px] text-slate-500">Pedidos finalizados e receita do nosso banco, consultados agora. Clique num card para ver de quais pedidos o número é feito.</p></div><div class="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">${origem}</div></section>
    <section class="mt-5"><div class="mb-2"><h2 class="font-display font-semibold text-white">Canal de sessão</h2><p class="text-[12px] text-slate-500">Tráfego em sessões do GA4 — não são vendas; este dado não traz evento de compra.</p></div><div class="grid grid-cols-2 lg:grid-cols-5 gap-3 items-stretch">${sessoes}</div>
      ${canalOk
        ? '<p class="text-[12px] text-slate-500 mt-2 max-w-3xl">Clique num canal para ver as páginas e produtos que ele visitou. Continua sendo tráfego: o GA4 não diz quais pedidos vieram de cada canal.</p>'
        : '<p class="text-[12px] text-brand-amber mt-2 max-w-3xl">Estes cards não abrem: o snapshot do GA4 ainda não traz as páginas por canal. Depois da próxima coleta diária o detalhe aparece aqui.</p>'}</section>
    <section class="mt-5"><div class="mb-2"><h2 class="font-display font-semibold text-white">Divergência entre fontes</h2><p class="text-[12px] text-slate-500">Mesma janela, métricas de naturezas diferentes. A comparação expõe a diferença; não escolhe uma fonte como “a certa”.</p></div><div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
      ${ttCard({ rotulo: 'Receita com UTM', valor: brl(d.utm_receita || 0), sub: `${nf(d.utm_pedidos || 0)} pedido${d.utm_pedidos === 1 ? '' : 's'} no nosso banco`,
        acao: (d.utm_pedidos || 0) > 0 ? 'data-tt-origem="utm"' : '', verbo: 'Ver os pedidos' })}
      ${ttCard({ rotulo: 'Meta Ads', valor: nf(d.meta_resultados || 0) + ' resultados', sub: `${brl(d.meta_gasto || 0)} investidos${d.meta_roas == null ? '' : ` · ROAS ${ttNum(d.meta_roas)}`}`,
        acao: temMeta ? 'data-tt-meta="1"' : '', verbo: 'Ver campanhas e anúncios' })}
      ${ttCard({ rotulo: 'Paid Social no GA4', valor: nf(d.paid_social_sessoes || 0) + ' sessões', sub: `${ttPct(d.paid_social_percentual)} do tráfego`, extra: ttBarra(d.paid_social_percentual) })}
    </div></section>
    <p class="text-[12px] text-slate-500 mt-3">${esc((j.fontes || {}).sqlite || '')} ${esc((j.fontes || {}).ga4 || '')} ${esc((j.fontes || {}).ads || '')}</p>`;

  $('rel-corpo').querySelectorAll('[data-tt-origem]').forEach((b) =>
    b.addEventListener('click', () => ttAbrirOrigem(b.dataset.ttOrigem)));
  $('rel-corpo').querySelectorAll('[data-tt-canal]').forEach((b) =>
    b.addEventListener('click', () => ttAbrirCanal(b.dataset.ttCanal)));
  const meta = $('rel-corpo').querySelector('[data-tt-meta]');
  if (meta) meta.addEventListener('click', ttAbrirMeta);
}

/* ---------- Tráfego total: drill-down ----------
   O padrão aqui é o da ficha lateral do Financeiro (app-financeiro-ficha.js:157):
   host próprio no body, backdrop, Esc, foco preso e devolução do foco ao fechar.
   Host com id PRÓPRIO (`trafego-drawer-*`) para nunca colidir com o `fin-drawer`.
   `openDrawer()/closeDrawer()` de app-shared.js NÃO servem: são o menu do hambúrguer.

   O painel é <div role="dialog">, e NÃO <aside> como o do Financeiro: theme.css:186
   (`aside.lg-strong:not(#drawer-panel) { width:208px !important }`) mira a sidebar, mas
   casa com qualquer aside dessa classe. Medido em Chrome headless: entre 1024 e 1440px
   de viewport — o Mac 1280×800 do operador — o <aside> vira 208px e o <div> fica nos
   630px corretos. A mesma regra também zera sombra e borda (theme.css:81). */
let TT_SEQ = 0;            // descarta resposta velha do detalhe (mesmo idioma de REL_SEQ)
let TT_FOCO = null;        // quem abriu o drawer, para devolver o foco no fim

const ttNum = (v) => (v == null ? '—' : String(v).replace('.', ','));
const ttPct = (v) => `${String(v ?? 0).replace('.', ',')}%`;
const ttBarra = (p) => `<div class="mt-2 h-1.5 rounded-full overflow-hidden" style="background:var(--hairline)" aria-hidden="true"><div class="h-full rounded-full bg-brand-blue" style="width:${Math.max(0, Math.min(100, Number(p) || 0))}%"></div></div>`;
const ttSecao = (titulo, corpo) => `<section class="mt-5 first:mt-0"><h4 class="text-[11px] uppercase tracking-wide text-slate-500 mb-2">${esc(titulo)}</h4>${corpo}</section>`;
const ttStatus = (s) => {
  const t = String(s || '—');
  const cor = t === 'ACTIVE' ? 'text-brand-green' : t === 'PAUSED' ? 'text-slate-500' : 'text-slate-400';
  return `<span class="${cor} text-[11px] uppercase tracking-wide">${esc(t)}</span>`;
};

/* Card que abre detalhe nasce <button>, não <div role="button">: o que muda a tela tem
   de responder a Enter e Espaço, e só o elemento de verdade traz isso de graça. */
function ttCard(o) {
  const miolo = `<div class="text-[11px] uppercase tracking-wide text-slate-500">${esc(o.rotulo)}</div>
    <div class="text-2xl font-display font-semibold text-white tnum mt-0.5 break-words">${o.valor}</div>
    ${o.sub ? `<div class="text-[12px] text-slate-500 mt-0.5">${esc(o.sub)}</div>` : ''}${o.extra || ''}`;
  if (!o.acao) return `<div class="card rounded-2xl p-4 min-w-0">${miolo}</div>`;
  return `<button type="button" ${o.acao} class="card rounded-2xl p-4 min-w-0 w-full h-full text-left cursor-pointer transition-shadow hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue">
    ${miolo}<div class="text-[12px] text-brand-blue mt-2 font-medium">${esc(o.verbo || 'Ver detalhe')} →</div></button>`;
}

function ttHost() {
  let h = $('trafego-drawer-host');
  if (!h) { h = document.createElement('div'); h.id = 'trafego-drawer-host'; document.body.appendChild(h); }
  return h;
}

function ttFechar() {
  TT_SEQ++;                                  // resposta em voo não escreve em drawer fechado
  const h = $('trafego-drawer-host');
  if (!h || !h.innerHTML) return;
  h.innerHTML = '';
  if (TT_FOCO && TT_FOCO.focus) TT_FOCO.focus();
  TT_FOCO = null;
}

function ttAbrir(titulo, sub, corpo) {
  TT_FOCO = document.activeElement;
  ttHost().innerHTML = `<div id="trafego-drawer" class="fixed inset-0 z-[60] flex">
    <div id="trafego-drawer-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div role="dialog" aria-modal="true" aria-label="${esc(titulo)}" class="relative ml-auto h-full w-full max-w-2xl overflow-y-auto lg-strong p-5">
      <div class="flex items-start gap-3">
        <div class="min-w-0"><h3 class="text-xl text-white font-semibold break-words">${esc(titulo)}</h3>
          ${sub ? `<p class="text-[12px] text-slate-500 mt-0.5 break-words">${esc(sub)}</p>` : ''}</div>
        <button type="button" id="trafego-fechar-x" aria-label="Fechar" class="ml-auto shrink-0 min-w-11 min-h-11 text-slate-300">✕</button>
      </div>
      <div id="trafego-drawer-corpo" class="mt-4">${corpo}</div>
    </div></div>`;
  const box = $('trafego-drawer');
  $('trafego-fechar-x').addEventListener('click', ttFechar);
  $('trafego-drawer-bg').addEventListener('click', ttFechar);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); ttFechar(); return; }
    if (e.key !== 'Tab') return;
    const els = [...box.querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')];
    if (!els.length) return;
    const first = els[0], last = els.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  $('trafego-fechar-x').focus();
}

/* Bloco A — a lista de pedidos que compõe o card. A janela vai junto: o servidor
   responde com o MESMO recorte do agregado, e por isso o total do rodapé fecha
   com o número do card. */
async function ttAbrirOrigem(id) {
  const j = REL_DADOS || {};
  const item = (j.origem_pedido || []).find((o) => o.id === id)
    || (id === 'utm' ? { rotulo: 'Site com UTM de campanha', pedidos: (j.divergencia || {}).utm_pedidos, receita: (j.divergencia || {}).utm_receita } : {});
  ttAbrir(item.rotulo || 'Pedidos',
    `${dmy(j.de)} a ${dmy(j.ate)} · ${nf(item.pedidos || 0)} pedido${item.pedidos === 1 ? '' : 's'} · ${brl(item.receita || 0)}`,
    '<p class="text-sm text-slate-500 py-4">Carregando os pedidos…</p>');
  const seq = ++TT_SEQ;
  const r = await fetch(`api/relatorios_trafego.php?janela=${encodeURIComponent(REL_JAN)}&detalhe=origem&origem=${encodeURIComponent(id)}`, { cache: 'no-store' })
    .then((x) => x.json()).catch(() => null);
  if (seq !== TT_SEQ) return;                       // fechou ou trocou de card no meio
  const alvo = $('trafego-drawer-corpo'); if (!alvo) return;
  if (!r || r.ok === false) {
    alvo.innerHTML = `<p class="text-sm text-brand-red py-4">${esc((r && r.error) || 'Não consegui carregar os pedidos desta origem.')}</p>`;
    return;
  }
  alvo.innerHTML = ttTabelaPedidos(r.linhas || []);
}

function ttTabelaPedidos(linhas) {
  if (!linhas.length) return '<p class="text-sm text-slate-500 py-4">Nenhum pedido pago nesta janela.</p>';
  /* A coluna Campanha só nasce quando ALGUMA linha tem UTM: coluna inteira de travessão
     é ruído, e nas origens de balcão ela nunca teria valor nenhum. */
  const temUtm = linhas.some((l) => l.utm_campaign);
  /* `numero` é TEXTO: pedido de balcão é "B60592". Nada de Number() aqui. */
  const total = linhas.reduce((a, l) => a + (Number(l.valor) || 0), 0);
  const corpo = linhas.map((l) => `<tr class="border-t border-line">
    <td class="py-2 px-3 text-slate-200 whitespace-nowrap">${esc(l.numero)}</td>
    <td class="py-2 px-3 text-slate-300 whitespace-nowrap">${dmy(l.data)}</td>
    <td class="py-2 px-3 text-slate-300 whitespace-nowrap">${esc(l.situacao || '—')}</td>
    ${temUtm ? `<td class="py-2 px-3 text-slate-300 min-w-0"><span class="break-words">${esc(l.utm_campaign || '—')}</span></td>` : ''}
    <td class="py-2 px-3 text-slate-300 tnum text-right whitespace-nowrap">${l.cliente_id == null ? '—' : nf(l.cliente_id)}</td>
    <td class="py-2 px-3 text-slate-300 tnum text-right whitespace-nowrap">${brl(l.valor)}</td></tr>`).join('');
  return `<div class="overflow-x-auto"><table class="w-full text-sm">
      <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
        <th class="pb-2 px-3 font-medium">Pedido</th><th class="pb-2 px-3 font-medium">Data</th>
        <th class="pb-2 px-3 font-medium">Situação</th>${temUtm ? '<th class="pb-2 px-3 font-medium">Campanha</th>' : ''}
        <th class="pb-2 px-3 font-medium text-right">Cliente</th><th class="pb-2 px-3 font-medium text-right">Valor</th></tr></thead>
      <tbody>${corpo}</tbody>
      <tfoot><tr class="border-t-2 border-line">
        <td class="py-2 px-3 font-semibold text-white" colspan="${temUtm ? 5 : 4}">Total · ${nf(linhas.length)} pedido${linhas.length === 1 ? '' : 's'}</td>
        <td class="py-2 px-3 text-right font-semibold text-white tnum">${brl(total)}</td></tr></tfoot>
    </table></div>
    <p class="text-[12px] text-slate-500 mt-3">A coluna <b>Cliente</b> mostra o id do cadastro, não o nome: a tabela de pedidos do nosso banco guarda só o id, e inventar um nome aqui seria pior que o travessão. O total fecha com o card que você clicou.</p>`;
}

/* Bloco C — campanha e anúncio chegam no MESMO array, separados pelo campo `nivel`.
   Este detalhe se resolve só com o ads.json: responde mesmo com o banco de pedidos fora. */
async function ttAbrirMeta() {
  const j = REL_DADOS || {}, d = j.divergencia || {};
  ttAbrir('Meta Ads', `${dmy(j.de)} a ${dmy(j.ate)} · ${brl(d.meta_gasto || 0)} investidos · ${nf(d.meta_resultados || 0)} resultados`,
    '<p class="text-sm text-slate-500 py-4">Carregando campanhas e anúncios…</p>');
  const seq = ++TT_SEQ;
  const r = await fetch(`api/relatorios_trafego.php?janela=${encodeURIComponent(REL_JAN)}&detalhe=meta`, { cache: 'no-store' })
    .then((x) => x.json()).catch(() => null);
  if (seq !== TT_SEQ) return;
  const alvo = $('trafego-drawer-corpo'); if (!alvo) return;
  if (!r || r.ok === false) {
    alvo.innerHTML = `<p class="text-sm text-brand-red py-4">${esc((r && r.error) || 'Não consegui carregar as campanhas da Meta.')}</p>`;
    return;
  }
  const porGasto = (a, b) => (Number(b.spend) || 0) - (Number(a.spend) || 0);
  const camp = (r.linhas || []).filter((l) => l.nivel === 'campanha').sort(porGasto);
  const anun = (r.linhas || []).filter((l) => l.nivel === 'anuncio').sort(porGasto);
  alvo.innerHTML = ttSecao(`Campanhas (${nf(camp.length)})`, ttTabelaAds(camp, false))
    + ttSecao(`Anúncios (${nf(anun.length)})`, ttTabelaAds(anun, true))
    + '<p class="text-[12px] text-slate-500 mt-4">Resultado e ROAS são os que a <b>Meta</b> reporta, pela janela de atribuição dela — não é a receita do nosso banco, e é por isso que os dois números não fecham. ROAS e CPA saem como “—” em quem não teve resultado nenhum no período: é ausência de dado, não zero. Ordenado por investimento.</p>';
}

function ttTabelaAds(linhas, comCampanha) {
  if (!linhas.length) return '<p class="text-sm text-slate-500 py-2">A Meta não reportou nada nesta janela.</p>';
  const th = (rot, alin = '') => `<th class="pb-2 px-3 font-medium whitespace-nowrap ${alin}">${rot}</th>`;
  const td = (v, alin = '') => `<td class="py-2 px-3 whitespace-nowrap ${alin} ${alin ? 'text-slate-300 tnum' : 'text-slate-300'}">${v}</td>`;
  const corpo = linhas.map((l) => `<tr class="border-t border-line">
    <td class="py-2 px-3 text-slate-200 min-w-0"><div class="break-words">${esc(l.nome)}</div>${
      comCampanha ? `<div class="text-[11px] text-slate-500 break-words">${esc(l.campanha || '—')}</div>` : ''}</td>
    ${comCampanha ? '' : td(ttStatus(l.status))}
    ${td(brl(l.spend || 0), 'text-right')}
    ${td(nf(l.results || 0), 'text-right')}
    ${td(ttNum(l.roas), 'text-right')}
    ${td(l.cpa == null ? '—' : brl(l.cpa), 'text-right')}
    ${td(ttPct(l.ctr), 'text-right')}
    ${td(brl(l.cpc || 0), 'text-right')}</tr>`).join('');
  return `<div class="overflow-x-auto"><table class="w-full text-sm">
      <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
        ${th(comCampanha ? 'Anúncio' : 'Campanha')}${comCampanha ? '' : th('Status')}${th('Investido', 'text-right')}${th('Result.', 'text-right')}
        ${th('ROAS', 'text-right')}${th('CPA', 'text-right')}${th('CTR', 'text-right')}${th('CPC', 'text-right')}</tr></thead>
      <tbody>${corpo}</tbody>
    </table></div>`;
}

/* Bloco B — páginas por canal GA4 (Plano 280). Um grupo por canal GA4 do macro: "Busca-direto"
   abre Organic Search e Direct em seções separadas, cada uma com "top N de M páginas".
   NÃO há linha de total: sessões por página não somam o total do canal (uma sessão passa por
   várias páginas — medido: 24.821 somadas contra 11.236 reais em Paid Social). */
async function ttAbrirCanal(id) {
  const j = REL_DADOS || {};
  const item = ((j.canal_sessao || {}).linhas || []).find((c) => c.id === id) || {};
  ttAbrir(item.rotulo || 'Canal', `${dmy(j.de)} a ${dmy(j.ate)} · ${nf(item.sessoes || 0)} sessões · ${ttPct(item.percentual)} do tráfego`,
    '<p class="text-sm text-slate-500 py-4">Carregando as páginas…</p>');
  const seq = ++TT_SEQ;
  const r = await fetch(`api/relatorios_trafego.php?janela=${encodeURIComponent(REL_JAN)}&detalhe=canal&canal=${encodeURIComponent(id)}`, { cache: 'no-store' })
    .then((x) => x.json()).catch(() => null);
  if (seq !== TT_SEQ) return;
  const alvo = $('trafego-drawer-corpo'); if (!alvo) return;
  if (!r || r.ok === false) {
    alvo.innerHTML = `<p class="text-sm text-brand-red py-4">${esc((r && r.error) || 'Não consegui carregar as páginas deste canal.')}</p>`;
    return;
  }
  const grupos = r.grupos || [];
  if (!grupos.length) { alvo.innerHTML = '<p class="text-sm text-slate-500 py-4">O GA4 não registrou página nenhuma neste canal na janela.</p>'; return; }
  alvo.innerHTML = grupos.map((g) => ttSecao(
    `${g.canal_ga4} · ${nf(g.sessoes_canal)} sessões · top ${nf(g.linhas.length)} de ${nf(g.paginas_total)} página${g.paginas_total === 1 ? '' : 's'}`,
    ttTabelaPaginas(g.linhas || []))).join('')
    + '<p class="text-[12px] text-slate-500 mt-4"><b>Sessões</b> aqui é “sessões que passaram por esta página”: uma sessão visita várias páginas, então a coluna não soma o total do canal — o total é o do título da seção. <b>Produto</b> aparece quando a página é a de um produto da loja; busca, carrinho e categorias ficam só com o endereço. Ordenado por sessões.</p>';
}

function ttTabelaPaginas(linhas) {
  if (!linhas.length) return '<p class="text-sm text-slate-500 py-2">Nenhuma página registrada.</p>';
  const corpo = linhas.map((l) => `<tr class="border-t border-line">
    <td class="py-2 px-3 min-w-0">${l.produto
      ? `<div class="text-slate-200 break-words">${esc(l.produto.nome)}</div><div class="text-[11px] text-slate-500 break-words">${esc(l.page)} · ${esc(l.produto.sku)}</div>`
      : `<div class="text-slate-300 break-words">${esc(l.page)}</div>`}</td>
    <td class="py-2 px-3 text-slate-300 tnum text-right whitespace-nowrap">${nf(l.views || 0)}</td>
    <td class="py-2 px-3 text-slate-300 tnum text-right whitespace-nowrap">${nf(l.sessoes || 0)}</td></tr>`).join('');
  return `<div class="overflow-x-auto"><table class="w-full text-sm">
      <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
        <th class="pb-2 px-3 font-medium">Página</th><th class="pb-2 px-3 font-medium text-right">Views</th><th class="pb-2 px-3 font-medium text-right">Sessões</th></tr></thead>
      <tbody>${corpo}</tbody>
    </table></div>`;
}

function desenhaResumo(r) {
  // Plano 240: min-w-0 + break-words — mesma classe de bug do card RECEITA da Gestão.
  const kpi = (rot, val, sub) => `<div class="card rounded-2xl p-4 min-w-0">
    <div class="text-[11px] uppercase tracking-wide text-slate-500">${esc(rot)}</div>
    <div class="text-2xl font-display font-semibold text-white tnum mt-0.5 break-words">${val}</div>
    ${sub ? `<div class="text-[12px] text-slate-500 mt-0.5">${esc(sub)}</div>` : ''}</div>`;
  $('rel-corpo').innerHTML = `
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      ${kpi('Pedidos finalizados', nf(r.finalizados), `${nf(r.pedidos)} no total do período`)}
      ${kpi('Faturamento', brl(r.total_fin), `${brl(r.subtotal_fin)} de produto + ${brl(r.envio_fin)} de frete`)}
      ${kpi('Ticket médio', brl(r.ticket))}
      ${kpi('Clientes', nf(r.clientes))}
    </div>
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
      ${kpi('Descontos dados', brl(r.desconto_fin))}
      ${kpi('Não finalizados', nf(r.nao_fin), brl(r.total_nfin) + ' que não entraram')}
    </div>
    <div class="card rounded-2xl p-4 mt-3">${ressalvas(REL_DADOS, [])}</div>`;
}

/* As ressalvas são DERIVADAS do payload, nunca fixas: fronteira de dado que aparece
   quando não existe é ruído, e que some quando existe é mentira. */
function ressalvas(j, linhas) {
  const p = [`<p class="text-[12px] text-slate-500 mt-3">${esc(j.criterio || '')}</p>`];
  const soma = (k) => linhas.reduce((a, r) => a + (Number(r[k]) || 0), 0);

  if (REL_TIPO === 'vendas_por_data' && soma('sem_envio') > 0) {
    p.push(`<p class="text-[12px] text-brand-amber mt-1">${nf(soma('sem_envio'))} pedido(s) do período não têm valor de frete registrado — a coluna Envio soma só os que têm.</p>`);
  }
  if (REL_TIPO === 'produtos') {
    const sp = soma('sem_preco');
    p.push(`<p class="text-[12px] text-brand-amber mt-1">* A receita por produto usa o preço do MOMENTO da venda, que só passou a ser guardado depois do plano 153${
      sp > 0 ? ` — ${nf(sp)} item(ns) deste período não têm esse preço e ficam fora da soma` : ''}. Ordene por <b>Peças</b>, que é o número completo.</p>`);
  }
  if (REL_TIPO === 'cupons' && (j.pedidos_sem_cupom_possivel || 0) > 0) {
    p.push(`<p class="text-[12px] text-brand-amber mt-1">${nf(j.pedidos_sem_cupom_possivel)} pedido(s) deste período vieram da importação de planilha (2021 a 04/2026) e NÃO têm cupom registrado — não é que não usaram, é que o dado não existe.</p>`);
  }
  if (REL_TIPO === 'utm') {
    p.push('<p class="text-[12px] text-slate-500 mt-1">Só aparecem pedidos que chegaram com <code>utm_campaign</code>. Tráfego direto, orgânico e quem entrou sem UTM não é contado aqui.</p>');
  }
  return p.join('');
}

/* CSV montado do que JÁ está na tela. BOM + separador ';' + CRLF + aspas duplicadas
   é o que o Excel em pt-BR abre com acento certo e número em coluna (mesma receita
   de exportClientesCSV, em app-gestao.js). */
function baixarCSV() {
  const cols = REL_COLS[REL_TIPO];
  const linhas = sortRows((REL_DADOS && REL_DADOS.linhas) || [], REL_SORT, acessoresDe(cols));
  const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const numBR = (v) => String(Number(v || 0).toFixed(2)).replace('.', ',');
  const head = cols.map(([, rot]) => q(rot)).join(';');
  const corpo = linhas.map((r) => cols.map(([k, , f]) =>
    f === 'brl' ? q(numBR(r[k])) : q(r[k] == null ? '' : r[k])).join(';')).join('\r\n');
  const blob = new Blob(['﻿' + head + '\r\n' + corpo], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${REL_TIPO}-${REL_DADOS.de}-a-${REL_DADOS.ate}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

boot();
