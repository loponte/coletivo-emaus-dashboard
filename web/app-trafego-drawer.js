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
               placeholder="Buscar por página ou produto" aria-label="Buscar nas páginas deste canal"
               class="w-full rounded-xl bg-ink-800/60 border border-line pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-brand-blue/40 transition" />
      </div>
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
  ttFiltrar($('trafego-busca')?.value);  // termo pode ter sido digitado antes da resposta chegar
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
  ttFiltrar($('trafego-busca')?.value);  // termo pode ter sido digitado antes da resposta chegar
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
  const oQueE = TT_CANAL_EXPLICA[id]
    ? ttSecao('O que é isto', `<p class="text-sm text-slate-300">${esc(TT_CANAL_EXPLICA[id])}</p>`) : '';
  if (!grupos.length) { alvo.innerHTML = oQueE + '<p class="text-sm text-slate-500 py-4">O GA4 não registrou página nenhuma neste canal na janela.</p>'; return; }
  alvo.innerHTML = oQueE + grupos.map((g) => ttSecao(
    `${g.canal_ga4} · ${nf(g.sessoes_canal)} sessões · top ${nf(g.linhas.length)} de ${nf(g.paginas_total)} página${g.paginas_total === 1 ? '' : 's'}`,
    ttTabelaPaginas(g.linhas || []))).join('')
    + '<p class="text-[12px] text-slate-500 mt-4"><b>Sessões</b> aqui é “sessões que passaram por esta página”: uma sessão visita várias páginas, então a coluna não soma o total do canal — o total é o do título da seção. <b>Produto</b> aparece quando a página é a de um produto da loja; busca, carrinho e categorias ficam só com o endereço. Ordenado por sessões.</p>';
  ttFiltrar($('trafego-busca')?.value);  // termo pode ter sido digitado antes da resposta chegar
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
