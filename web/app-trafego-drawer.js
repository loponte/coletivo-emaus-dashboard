/* app-trafego-drawer.js — o painel de detalhe da aba "Tráfego total" (Relatórios).

   Saiu de app-relatorios-numeros.js quando aquele arquivo passou dos 500 linhas do
   CLAUDE.md. É recorte de arquivo, não mudança de comportamento: as funções continuam
   globais e com o mesmo nome. Quem monta os cards e liga os `data-tt-*` aos handlers
   continua lá (`desenhaTrafegoTotal`); aqui mora só o que abre, desenha e fecha o painel.

   ORDEM DE CARGA IMPORTA: este arquivo tem de vir ANTES de app-relatorios-numeros.js no
   HTML (relatorios.php). Aquele chama `boot()` na última linha, que cai em `carregar()`,
   que chama `ttFechar()` de cara — function declaration só sobe dentro do próprio script,
   nunca entre dois <script>. É o inverso do par app-financeiro.js / app-financeiro-ficha.js,
   onde o segundo é um IIFE que só é usado em clique.

   Lê `REL_DADOS` e `REL_JAN`, declarados com `let` no topo de app-relatorios-numeros.js:
   `let` de topo de script clássico entra no escopo léxico global, que os dois arquivos
   compartilham — não é propriedade de `window`, mas é visível pelo nome na hora da chamada.
   Depende também dos globais de app-shared.js: $, esc, brl, nf, dmy. */

/* ---------- Tráfego total: drill-down ----------
   O padrão aqui é o da ficha lateral do Financeiro (app-financeiro-ficha.js:157):
   host próprio no body, backdrop, Esc, foco preso e devolução do foco ao fechar.
   Host com id PRÓPRIO (`trafego-drawer-*`) para nunca colidir com o `fin-drawer`.
   `openDrawer()/closeDrawer()` de app-shared.js NÃO servem: são o menu do hambúrguer.

   O painel é <div role="dialog">. Até o Plano 281, theme.css:81/186 (`aside.lg-strong:not(#drawer-panel)`)
   casava com qualquer aside dessa classe e esmagava um <aside> a 208px entre 1024 e 1440px;
   hoje a regra exclui [role="dialog"], então <aside> também serviria — o <div> fica por já
   estar testado, não por necessidade. */
let TT_SEQ = 0;            // descarta resposta velha do detalhe (mesmo idioma de REL_SEQ)
let TT_FOCO = null;        // quem abriu o drawer, para devolver o foco no fim

/* Ordenação clicável nos cabeçalhos do popup (Rodada 6, plano 284): reusa
   sortRows/sortableTh/bindSort de app-shared.js — mesmo trio que já ordena
   Clientes/Gestão e os Relatórios gerais. 1º clique decrescente, 2º
   crescente, 3º desliga (padrão de bindSort, não o do briefing — decisão
   registrada: inverter só aqui desalinharia do resto do painel).

   Bloco A abre 1 tabela por vez → 1 estado global chega. Bloco B abre VÁRIAS
   tabelas (uma por grupo canal_ga4 dentro do mesmo canal macro) → precisa de
   1 estado POR ÍNDICE de grupo, senão ordenar uma reordena as outras juntas.
   Os dois arrays de estado são resetados a cada abertura de popup (mesma
   regra que REL_SORT reseta ao trocar de aba). As linhas cruas ficam
   guardadas em memória pra reordenar sem pedir de novo ao servidor. */
let TT_SORT_PEDIDOS = { key: null, dir: -1 };
let TT_LINHAS_PEDIDOS = [];
let TT_SORT_PAGINAS = [];
let TT_GRUPOS_PAGINAS = [];
let TT_CANAL_ATUAL = null;   // id do canal macro aberto, pro "O que é isto" sobreviver ao re-render

const TT_ACESSORES_PEDIDOS = {
  numero: (l) => l.numero,
  data: (l) => l.data,
  situacao: (l) => l.situacao || '',
  cliente: (l) => l.cliente_nome || (l.cliente_id != null ? `#${l.cliente_id}` : ''),
  valor: (l) => Number(l.valor) || 0,
};
const TT_ACESSORES_PAGINAS = {
  // texto visível da 1ª coluna: nome do produto quando tem, senão o endereço da página
  pagina: (l) => (l.produto && l.produto.nome) || l.page || '',
  views: (l) => Number(l.views) || 0,
  sessoes: (l) => Number(l.sessoes) || 0,
};

/* Bloco C (Plano 293): campanhas e anúncios da Meta também ordenam — duas tabelas no
   mesmo popup, então um estado para cada. Nascem por investimento decrescente, a ordem
   que o popup já usava; ROAS/CPA nulos (sem resultado) valem -1 e vão para o fim no ↓. */
let TT_SORT_ADS = [];
let TT_LINHAS_ADS = [];
const TT_ACESSORES_ADS = {
  nome: (l) => l.nome || '',
  status: (l) => l.status || '',
  spend: (l) => Number(l.spend) || 0,
  results: (l) => Number(l.results) || 0,
  roas: (l) => (l.roas == null ? -1 : Number(l.roas)),
  cpa: (l) => (l.cpa == null ? -1 : Number(l.cpa)),
  ctr: (l) => Number(l.ctr) || 0,
  cpc: (l) => Number(l.cpc) || 0,
};

const ttNum = (v) => (v == null ? '—' : String(v).replace('.', ','));
const ttPct = (v) => `${String(v ?? 0).replace('.', ',')}%`;
/* Busca client-side do popup (Tarefa 3b, plano 283): mesmo padrão de relatorios.php
   ("busca e ordenação rodam no cliente") — filtra as linhas que a API já mandou,
   sem request novo. Sem acento e sem caixa: "camiseta" acha "Camiseta". */
const ttSimplifica = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function ttFiltrar(termo) {
  const corpo = $('trafego-drawer-corpo'); if (!corpo) return;
  const linhas = [...corpo.querySelectorAll('tbody tr')];
  const alvo = ttSimplifica((termo || '').trim());
  let achados = 0;
  linhas.forEach((tr) => {
    const bate = !alvo || ttSimplifica(tr.textContent).includes(alvo);
    tr.classList.toggle('hidden', !bate);
    if (bate) achados++;
  });
  let vazio = $('trafego-busca-vazio');
  if (alvo && linhas.length && achados === 0) {
    if (!vazio) {
      corpo.insertAdjacentHTML('beforeend', '<p id="trafego-busca-vazio" class="text-sm text-slate-500 py-4">Nenhum resultado para esse termo.</p>');
    }
  } else if (vazio) {
    vazio.remove();
  }
}
const ttBarra = (p) => `<div class="mt-2 h-1.5 rounded-full overflow-hidden" style="background:var(--hairline)" aria-hidden="true"><div class="h-full rounded-full bg-brand-blue" style="width:${Math.max(0, Math.min(100, Number(p) || 0))}%"></div></div>`;
const ttSecao = (titulo, corpo) => `<section class="mt-5 first:mt-0"><h4 class="text-[11px] uppercase tracking-wide text-slate-500 mb-2">${esc(titulo)}</h4>${corpo}</section>`;
const ttStatus = (s) => {
  const t = String(s || '—');
  const cor = t === 'ACTIVE' ? 'text-brand-green' : t === 'PAUSED' ? 'text-slate-500' : 'text-slate-400';
  return `<span class="${cor} text-[11px] uppercase tracking-wide">${esc(t)}</span>`;
};

/* Card que abre detalhe nasce <button>, não <div role="button">: o que muda a tela tem
   de responder a Enter e Espaço, e só o elemento de verdade traz isso de graça. */
/* Varredura 24/09: `break-words` partia o valor no meio ("R$ 1.405,5 / 4") nos cards de
   ~140px do telefone. Sem ele a quebra só acontece em espaço; text-xl lá faz caber. */
function ttCard(o) {
  const miolo = `<div class="text-[11px] uppercase tracking-wide text-slate-500">${esc(o.rotulo)}</div>
    <div class="text-xl sm:text-2xl font-display font-semibold text-white tnum mt-0.5">${o.valor}</div>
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

/* buscaPlaceholder/buscaAria (Rodada 7, achado 3 da auditoria): o texto da busca era
   fixo ("Buscar por página ou produto") mesmo nos popups de Pedidos e Campanhas, onde
   não fazia sentido — cada chamador passa o texto do que ele de fato busca. */
function ttAbrir(titulo, sub, corpo, buscaPlaceholder = 'Buscar por página ou produto', buscaAria = 'Buscar nas páginas deste canal') {
  TT_FOCO = document.activeElement;
  /* Plano 283 (Rodada 5, Tarefa 3): virou popup central — mesmo padrão do
     #cli-ficha-modal (app-gestao.js:301-351), não mais drawer lateral. O
     <div id="trafego-drawer-bg"> continua existindo À PARTE do <div role="dialog">
     de propósito: é ele (não e.target===shell) quem escuta o clique-fora, e essa
     lógica de foco/Esc/clique-fora NÃO muda neste plano — só o CSS do container.
     #trafego-busca nasce aqui SEM listener: a Tarefa 3b (ttFiltrar) pluga o
     'input' nela depois, sem precisar tocar neste markup de novo. */
  ttHost().innerHTML = `<div id="trafego-drawer" class="fixed inset-0 z-[60] flex items-center justify-center px-4">
    <div id="trafego-drawer-bg" class="absolute inset-0 bg-black/60 backdrop-blur-sm"></div>
    <div role="dialog" aria-modal="true" aria-label="${esc(titulo)}" class="relative w-full max-w-3xl max-h-[85vh] overflow-y-auto lg-strong rounded-2xl p-5">
      <div class="flex items-start gap-3">
        <div class="min-w-0"><h3 class="text-xl text-white font-semibold break-words">${esc(titulo)}</h3>
          ${sub ? `<p class="text-[12px] text-slate-500 mt-0.5 break-words">${esc(sub)}</p>` : ''}</div>
        <button type="button" id="trafego-fechar-x" aria-label="Fechar" class="ml-auto shrink-0 min-w-11 min-h-11 text-slate-300">✕</button>
      </div>
      <div class="relative mt-4">
        <i data-lucide="search" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500"></i>
        <input id="trafego-busca" type="search" autocomplete="off" spellcheck="false"
               placeholder="${esc(buscaPlaceholder)}" aria-label="${esc(buscaAria)}"
               class="w-full rounded-xl bg-ink-800/60 border border-line pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-brand-blue/40 transition" />
      </div>
      <!-- Achado 1 da auditoria (Rodada 7): overflow-x-auto sozinho não avisa que há mais
           coluna pra ver — em 375px chegava a esconder 72% da tabela sem indício nenhum
           além de uma barra de scroll fina. UMA legenda aqui (não uma por tabela: o popup
           de Meta Ads e o de Canal podem renderizar 2-3 tabelas juntas, repetir viraria
           ruído) cobre todas as tabelas de #trafego-drawer-corpo de uma vez. md:hidden
           porque a auditoria confirmou que a partir de 768px nenhuma tabela tem overflow —
           mostrar sempre seria ruído sem propósito no desktop. -->
      <p class="md:hidden text-[11px] text-slate-500 mt-2">Role a tabela pro lado para ver todas as colunas.</p>
      <div id="trafego-drawer-corpo" class="mt-4">${corpo}</div>
    </div></div>`;
  if (window.lucide) lucide.createIcons();
  const box = $('trafego-drawer');
  $('trafego-fechar-x').addEventListener('click', ttFechar);
  $('trafego-drawer-bg').addEventListener('click', ttFechar);
  $('trafego-busca').addEventListener('input', (e) => ttFiltrar(e.target.value));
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
  TT_SORT_PEDIDOS = { key: null, dir: -1 };   // Rodada 6: ordenação reseta a cada abertura
  ttAbrir(item.rotulo || 'Pedidos',
    `${dmy(j.de)} a ${dmy(j.ate)} · ${nf(item.pedidos || 0)} pedido${item.pedidos === 1 ? '' : 's'} · ${brl(item.receita || 0)}`,
    '<p class="text-sm text-slate-500 py-4">Carregando os pedidos…</p>',
    'Buscar por pedido, situação ou campanha', 'Buscar pedidos');
  const seq = ++TT_SEQ;
  const r = await fetch(`api/relatorios_trafego.php?janela=${encodeURIComponent(REL_JAN)}&detalhe=origem&origem=${encodeURIComponent(id)}`, { cache: 'no-store' })
    .then((x) => x.json()).catch(() => null);
  if (seq !== TT_SEQ) return;                       // fechou ou trocou de card no meio
  const alvo = $('trafego-drawer-corpo'); if (!alvo) return;
  if (!r || r.ok === false) {
    alvo.innerHTML = `<p class="text-sm text-brand-red py-4">${esc((r && r.error) || 'Não consegui carregar os pedidos desta origem.')}</p>`;
    return;
  }
  TT_LINHAS_PEDIDOS = r.linhas || [];
  ttRenderPedidos();
}

/* Redesenha só a partir do array já em memória — nunca busca de novo no
   servidor. Reaplica a busca ativa no final (mesma regra que toda função
   que redesenha trafego-drawer-corpo já seguia antes da Rodada 6). */
function ttRenderPedidos() {
  const alvo = $('trafego-drawer-corpo'); if (!alvo) return;
  const ordenado = sortRows(TT_LINHAS_PEDIDOS, TT_SORT_PEDIDOS, TT_ACESSORES_PEDIDOS);
  alvo.innerHTML = ttTabelaPedidos(ordenado, TT_SORT_PEDIDOS);
  const tbl = alvo.querySelector('table');
  if (tbl) bindSort(tbl, TT_SORT_PEDIDOS, ttRenderPedidos);
  ttFiltrar($('trafego-busca')?.value);  // termo pode ter sido digitado antes da resposta chegar
}

function ttTabelaPedidos(linhas, state) {
  if (!linhas.length) return '<p class="text-sm text-slate-500 py-4">Nenhum pedido pago nesta janela.</p>';
  /* A coluna Campanha só nasce quando ALGUMA linha tem UTM: coluna inteira de travessão
     é ruído, e nas origens de balcão ela nunca teria valor nenhum. Fica sem ordenação:
     não foi pedida e a coluna nem sempre existe. */
  const temUtm = linhas.some((l) => l.utm_campaign);
  /* `numero` é TEXTO: pedido de balcão é "B60592". Nada de Number() aqui. */
  const total = linhas.reduce((a, l) => a + (Number(l.valor) || 0), 0);
  const corpo = linhas.map((l) => `<tr class="border-t border-line">
    <td class="py-2 px-3 text-slate-200 whitespace-nowrap">${esc(l.numero)}</td>
    <td class="py-2 px-3 text-slate-300 whitespace-nowrap">${dmy(l.data)}</td>
    <td class="py-2 px-3 text-slate-300 whitespace-nowrap">${esc(l.situacao || '—')}</td>
    ${temUtm ? `<td class="py-2 px-3 text-slate-300 min-w-0"><span class="break-words">${esc(l.utm_campaign || '—')}</span></td>` : ''}
    <td class="py-2 px-3 text-slate-300 whitespace-nowrap">${esc(l.cliente_nome || (l.cliente_id == null ? '—' : ('#' + nf(l.cliente_id))))}</td>
    <td class="py-2 px-3 text-slate-300 tnum text-right whitespace-nowrap">${brl(l.valor)}</td></tr>`).join('');
  return `${dicaOrdenarHtml()}<div class="overflow-x-auto"><table class="w-full text-sm">
      <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
        ${sortableTh('Pedido', 'numero', state, 'pl-3')}${sortableTh('Data', 'data', state)}
        ${sortableTh('Situação', 'situacao', state)}${temUtm ? '<th class="pb-2 px-3 font-medium">Campanha</th>' : ''}
        ${sortableTh('Cliente', 'cliente', state)}${sortableTh('Valor', 'valor', state, 'text-right')}</tr></thead>
      <tbody>${corpo}</tbody>
      <tfoot><tr class="border-t-2 border-line">
        <td class="py-2 px-3 font-semibold text-white" colspan="${temUtm ? 5 : 4}">Total · ${nf(linhas.length)} pedido${linhas.length === 1 ? '' : 's'}</td>
        <td class="py-2 px-3 text-right font-semibold text-white tnum">${brl(total)}</td></tr></tfoot>
    </table></div>
    <p class="text-[12px] text-slate-500 mt-3">O total fecha com o card que você clicou.</p>`;
}

/* Bloco C — campanha e anúncio chegam no MESMO array, separados pelo campo `nivel`.
   Este detalhe se resolve só com o ads.json: responde mesmo com o banco de pedidos fora. */
async function ttAbrirMeta() {
  const j = REL_DADOS || {}, d = j.divergencia || {};
  ttAbrir('Meta Ads', `${dmy(j.de)} a ${dmy(j.ate)} · ${brl(d.meta_gasto || 0)} investidos · ${nf(d.meta_resultados || 0)} resultados`,
    '<p class="text-sm text-slate-500 py-4">Carregando campanhas e anúncios…</p>',
    'Buscar por campanha ou anúncio', 'Buscar campanhas e anúncios da Meta');
  const seq = ++TT_SEQ;
  const r = await fetch(`api/relatorios_trafego.php?janela=${encodeURIComponent(REL_JAN)}&detalhe=meta`, { cache: 'no-store' })
    .then((x) => x.json()).catch(() => null);
  if (seq !== TT_SEQ) return;
  const alvo = $('trafego-drawer-corpo'); if (!alvo) return;
  if (!r || r.ok === false) {
    alvo.innerHTML = `<p class="text-sm text-brand-red py-4">${esc((r && r.error) || 'Não consegui carregar as campanhas da Meta.')}</p>`;
    return;
  }
  TT_LINHAS_ADS = [(r.linhas || []).filter((l) => l.nivel === 'campanha'), (r.linhas || []).filter((l) => l.nivel === 'anuncio')];
  TT_SORT_ADS = [{ key: 'spend', dir: -1 }, { key: 'spend', dir: -1 }];
  ttRenderMeta();
}

function ttRenderMeta() {
  const alvo = $('trafego-drawer-corpo'); if (!alvo) return;
  const [camp, anun] = TT_LINHAS_ADS.map((l, i) => sortRows(l, TT_SORT_ADS[i], TT_ACESSORES_ADS));
  alvo.innerHTML = (camp.length || anun.length ? dicaOrdenarHtml() : '')
    + ttSecao(`Campanhas (${nf(camp.length)})`, ttTabelaAds(camp, false, TT_SORT_ADS[0]))
    + ttSecao(`Anúncios (${nf(anun.length)})`, ttTabelaAds(anun, true, TT_SORT_ADS[1]))
    + '<p class="text-[12px] text-slate-500 mt-4">Resultado e ROAS são os que a <b>Meta</b> reporta, pela janela de atribuição dela — não é a receita do nosso banco, e é por isso que os dois números não fecham. ROAS e CPA saem como “—” em quem não teve resultado nenhum no período: é ausência de dado, não zero. Abre ordenado por investimento.</p>';
  // uma tabela pode faltar (a Meta não reportou nada): casa pelo data-ads, não pelo índice
  alvo.querySelectorAll('table[data-ads]').forEach((tbl) => {
    const i = Number(tbl.dataset.ads);
    bindSort(tbl, TT_SORT_ADS[i], ttRenderMeta);
  });
  ttFiltrar($('trafego-busca')?.value);  // termo pode ter sido digitado antes da resposta chegar
}

function ttTabelaAds(linhas, comCampanha, state) {
  if (!linhas.length) return '<p class="text-sm text-slate-500 py-2">A Meta não reportou nada nesta janela.</p>';
  const th = (rot, key, alin = '') => sortableTh(rot, key, state, `pl-3 whitespace-nowrap ${alin}`);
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
  return `<div class="overflow-x-auto"><table class="w-full text-sm" data-ads="${comCampanha ? 1 : 0}">
      <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
        ${th(comCampanha ? 'Anúncio' : 'Campanha', 'nome')}${comCampanha ? '' : th('Status', 'status')}${th('Investido', 'spend', 'text-right')}${th('Result.', 'results', 'text-right')}
        ${th('ROAS', 'roas', 'text-right')}${th('CPA', 'cpa', 'text-right')}${th('CTR', 'ctr', 'text-right')}${th('CPC', 'cpc', 'text-right')}</tr></thead>
      <tbody>${corpo}</tbody>
    </table></div>`;
}

/* Explicação fixa por canal macro (Tarefa 5, plano 283): texto de produto, não vem do
   backend — mesmas 5 chaves do mapa $macro em api/relatorios_trafego.php. Sempre visível
   no popup, nunca tooltip (mouse-only não serve em touch). */
const TT_CANAL_EXPLICA = {
  pago_meta: 'Sessões que chegaram por anúncio no Instagram ou Facebook (Meta Ads).',
  pago_google: 'Sessões que chegaram por anúncio na busca do Google (Google Ads).',
  organico_redes: 'Sessões vindas de post ou link em rede social, sem ser anúncio pago.',
  busca_direto: 'Busca orgânica no Google (sem anúncio) mais quem digitou o endereço direto ou usou um link salvo — o GA4 não separa as duas.',
  sem_atribuicao: 'Todo canal que o GA4 não classificou num dos anteriores — inclui referência de outro site (Referral) e o que sobrar.',
};

/* Bloco B — páginas por canal GA4 (Plano 280). Um grupo por canal GA4 do macro: "Busca-direto"
   abre Organic Search e Direct em seções separadas, cada uma com "top N de M páginas".
   NÃO há linha de total: sessões por página não somam o total do canal (uma sessão passa por
   várias páginas — medido: 24.821 somadas contra 11.236 reais em Paid Social). */
async function ttAbrirCanal(id) {
  const j = REL_DADOS || {};
  const item = ((j.canal_sessao || {}).linhas || []).find((c) => c.id === id) || {};
  TT_CANAL_ATUAL = id;
  TT_GRUPOS_PAGINAS = [];
  TT_SORT_PAGINAS = [];       // Rodada 6: ordenação reseta a cada abertura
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
  TT_GRUPOS_PAGINAS = r.grupos || [];
  TT_SORT_PAGINAS = TT_GRUPOS_PAGINAS.map(() => ({ key: null, dir: -1 }));  // 1 estado por grupo
  ttRenderGruposPaginas();
}

/* Redesenha os grupos a partir do array já em memória (nunca busca de novo). Cada
   grupo (canal_ga4 dentro do canal macro) tem sua PRÓPRIA tabela e seu PRÓPRIO
   estado em TT_SORT_PAGINAS[i] — ordenar uma não pode reordenar as outras. Depois
   de montar o HTML, os <table> nascem na MESMA ordem dos grupos (a seção "O que é
   isto" e o rodapé não têm <table>), então casar por índice é seguro. */
function ttRenderGruposPaginas() {
  const alvo = $('trafego-drawer-corpo'); if (!alvo) return;
  const oQueE = TT_CANAL_ATUAL && TT_CANAL_EXPLICA[TT_CANAL_ATUAL]
    ? ttSecao('O que é isto', `<p class="text-sm text-slate-300">${esc(TT_CANAL_EXPLICA[TT_CANAL_ATUAL])}</p>`) : '';
  if (!TT_GRUPOS_PAGINAS.length) {
    alvo.innerHTML = oQueE + '<p class="text-sm text-slate-500 py-4">O GA4 não registrou página nenhuma neste canal na janela.</p>';
    return;
  }
  alvo.innerHTML = oQueE + dicaOrdenarHtml() + TT_GRUPOS_PAGINAS.map((g, i) => {
    const ordenado = sortRows(g.linhas || [], TT_SORT_PAGINAS[i], TT_ACESSORES_PAGINAS);
    return ttSecao(
      `${g.canal_ga4} · ${nf(g.sessoes_canal)} sessões · top ${nf(g.linhas.length)} de ${nf(g.paginas_total)} página${g.paginas_total === 1 ? '' : 's'}`,
      ttTabelaPaginas(ordenado, TT_SORT_PAGINAS[i]));
  }).join('')
    + '<p class="text-[12px] text-slate-500 mt-4"><b>Sessões</b> aqui é “sessões que passaram por esta página”: uma sessão visita várias páginas, então a coluna não soma o total do canal — o total é o do título da seção. <b>Produto</b> aparece quando a página é a de um produto da loja; busca, carrinho e categorias ficam só com o endereço.</p>';
  [...alvo.querySelectorAll('table')].forEach((tbl, i) => {
    bindSort(tbl, TT_SORT_PAGINAS[i], ttRenderGruposPaginas);
  });
  ttFiltrar($('trafego-busca')?.value);  // termo pode ter sido digitado antes da resposta chegar
}

function ttTabelaPaginas(linhas, state) {
  if (!linhas.length) return '<p class="text-sm text-slate-500 py-2">Nenhuma página registrada.</p>';
  const corpo = linhas.map((l) => `<tr class="border-t border-line">
    <td class="py-2 px-3 min-w-0">${l.produto
      ? `<div class="text-slate-200 break-words">${esc(l.produto.nome)}</div><div class="text-[11px] text-slate-500 break-words">${esc(l.page)} · ${esc(l.produto.sku)}</div>`
      : `<div class="text-slate-300 break-words">${esc(l.page)}</div>`}</td>
    <td class="py-2 px-3 text-slate-300 tnum text-right whitespace-nowrap">${nf(l.views || 0)}</td>
    <td class="py-2 px-3 text-slate-300 tnum text-right whitespace-nowrap">${nf(l.sessoes || 0)}</td></tr>`).join('');
  return `<div class="overflow-x-auto"><table class="w-full text-sm">
      <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
        ${sortableTh('Página', 'pagina', state, 'pl-3')}${sortableTh('Views', 'views', state, 'text-right')}${sortableTh('Sessões', 'sessoes', state, 'text-right')}</tr></thead>
      <tbody>${corpo}</tbody>
    </table></div>`;
}
