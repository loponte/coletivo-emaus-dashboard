/* Plano 304 (Parte A) — página Produtos: tabela com TODOS os produtos.
   Troca a lista da LI ao vivo (carregarProdutos/drawProdutos de app-gestao.js) pela tabela
   de api/produtos_lista.php, servida só pelos espelhos locais — a página não chama LI nem
   Bling para listar. Filtro, busca, ordem e paginação são do SERVIDOR (a resposta traz o
   total): em "Todos" são ~3.400 linhas, não cabe mandar tudo para o navegador.
   Padrão (decisão do Loponte, 28/09): chip Ativos + mais recentes primeiro. Ativos é a vista
   do Plano 302 (ativo E alinhado); o ativo que não bate entre LI e Bling sai dali e aparece
   em Desalinhados, com o aviso-atalho dizendo quantos são.
   A ficha (clique na linha) é a MESMA de antes — toggleProdutoBling / toggleProdutoParent
   de app-gestao.js, sem mudança. Este arquivo só monta cada produto num <tbody> com o que
   elas procuram dentro do nó: .prod-chev, .prod-detail e .es-tot.
   deploy/test-produtos-tabela-dom.mjs carrega este arquivo inteiro num node:vm. */

const PL_FILTRO_PADRAO = 'ativos';
const PL_ORDEM_PADRAO = 'recente';
const PL_CHIPS = [['todos', 'Todos'], ['ativos', 'Ativos'], ['inativos', 'Inativos'],
                  ['sem_estoque', 'Sem estoque'], ['desalinhados', 'Desalinhados']];
// etiqueta discreta da linha desalinhada; 'ok' (bate nos dois lados) não ganha nada
const PL_ETIQUETA = { so_li: 'só na Loja Integrada', so_bling: 'só no Bling', parcial: 'tamanhos faltando' };
const PL_POR_PAGINA = [20, 50, 100];

const PL = {
  filtro: PL_FILTRO_PADRAO, q: '', pagina: 1, porPagina: 50,
  sort: { key: PL_ORDEM_PADRAO, dir: -1 },   // mesma FORMA do CLI_SORT (sortableTh/bindSort)
  seq: 0,              // descarta resposta velha (filtro/busca/página trocados no meio)
  rows: [], total: 0, carregou: false, erro: false, carregando: false,
  atualizadoEm: null,  // estoque_atualizado_em do espelho
  contagens: null,     // {todos, ativos, inativos, sem_estoque, desalinhados, ativos_fora} — do servidor, já com a busca
  debounce: null,
};

/* Parâmetros da chamada. O 3º clique do bindSort limpa a ordem (key null): aqui isso volta
   ao padrão, "mais recentes primeiro". */
function plParams() {
  if (!PL.sort.key) { PL.sort.key = PL_ORDEM_PADRAO; PL.sort.dir = -1; }
  const p = new URLSearchParams({
    filtro: PL.filtro, ordem: PL.sort.key, dir: PL.sort.dir === 1 ? 'asc' : 'desc',
    pagina: String(PL.pagina), por_pagina: String(PL.porPagina),
  });
  if (PL.q) p.set('q', PL.q);
  return p;
}

async function plCarregar() {
  const seq = ++PL.seq;
  PL.carregando = true;
  plMarcarCarregando();
  const j = await fetch('api/produtos_lista.php?' + plParams(), { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (seq !== PL.seq) return;
  PL.carregando = false;
  if (!j || !j.ok) { PL.erro = true; plDesenhar(); return; }
  PL.erro = false; PL.carregou = true;
  PL.rows = Array.isArray(j.produtos) ? j.produtos : [];
  PL.total = Number(j.total) || 0;
  PL.atualizadoEm = j.estoque_atualizado_em || null;
  PL.contagens = j.contagens || null;
  plDesenhar();
}

/* Plano 304-B — depois de gravar um estoque na ficha, a linha tem de mostrar o número novo.
   A coluna Estoque vem do espelho bling_produtos, que o servidor já atualizou com o estoque
   RELIDO do Bling (produto_estoque_mirror_atualizar). Aqui relê a MESMA página e troca só a
   célula Estoque de cada linha, sem redesenhar a tabela: a ficha aberta fica onde está.
   Linha cuja ficha da LI escreveu o total ao vivo (data-expandido, toggleProdutoParent)
   não é tocada. Chamada por peSalvarTudo() (app-produto-editar.js). */
async function plAtualizarEstoques() {
  if (!$('pl-tabela') || !PL.carregou) return;   // saiu da página ou a tabela nem carregou
  const seq = PL.seq;
  const j = await fetch('api/produtos_lista.php?' + plParams(), { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // filtro/página trocados no meio: a carga nova já veio do espelho atualizado
  if (seq !== PL.seq || !j || !j.ok || !Array.isArray(j.produtos)) return;
  const chave = (p) => `${p.id_bling ?? ''}|${p.id_li ?? ''}`;
  const novos = new Map(j.produtos.map((p) => [chave(p), p]));
  const tabela = $('pl-tabela'); if (!tabela) return;
  tabela.querySelectorAll('.pl-grupo').forEach((g) => {
    const p = PL.rows[Number(g.dataset.i)];
    const novo = p && novos.get(chave(p));
    if (!novo) return;
    p.estoque = novo.estoque;
    if (g.dataset.expandido) return;
    const el = g.querySelector('.pl-linha .es-tot');
    if (el) el.outerHTML = plEstoqueHtml(novo.estoque);
  });
}

function plEscolherFiltro(f) {
  if (!PL_CHIPS.some(([k]) => k === f)) return;
  PL.filtro = f; PL.pagina = 1;
  plDesenharChips();
  plCarregar();
}

/* ---------- desenho ---------- */

function plPrecoTexto(p) {
  const a = p.preco_min, b = p.preco_max;
  if (a == null && b == null) return '—';
  if (a == null || b == null || Math.abs(Number(b) - Number(a)) < 0.0095) return brl(Number(a ?? b));
  return `${brl(Number(a))} – ${brl(Number(b))}`;
}

// .es-tot: toggleProdutoParent (ficha da LI) escreve aqui o total ao vivo quando abre
function plEstoqueHtml(n) {
  if (n == null) return '<span class="es-tot text-slate-500" title="Este produto não tem estoque no Bling">—</span>';
  const v = Number(n);
  if (v < 0) return `<span class="es-tot tnum text-brand-red font-semibold" title="Negativo: já vendeu mais do que tem">${nf(v)} un</span>`;
  if (v === 0) return '<span class="es-tot text-brand-red">esgotado</span>';
  return `<span class="es-tot tnum text-slate-200">${nf(v)} un</span>`;
}

function plSituacaoHtml(p) { return p.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red); }

function plLinhaHtml(p, i) {
  const etiqueta = PL_ETIQUETA[p.alinhamento];
  const n = Number(p.variacoes) || 0;
  const sub = [esc(p.sku || ''), n ? `${nf(n)} ${n === 1 ? 'variação' : 'variações'}` : ''].filter(Boolean).join(' · ');
  /* No celular Preço e Situação saem da tabela e descem para a linha de baixo do nome
     (colunas prioritárias: miniatura + nome + estoque — padrão do Plano 289). */
  return `<tbody class="pl-grupo border-t border-line" data-i="${i}">
    <tr class="pl-linha cursor-pointer hover:bg-ink-700/30">
      <td class="py-1.5 pr-2 sm:pr-4"><button type="button" class="pl-abrir${p.id_bling != null ? ' prod-exp-bling' : ''} flex items-center gap-2 sm:gap-3 w-full min-h-11 min-w-0 text-left cursor-pointer" aria-label="Abrir ${esc(p.nome || 'produto')}">
        <i data-lucide="chevron-right" class="prod-chev w-4 h-4 text-slate-400 transition-transform shrink-0"></i>
        ${prodThumbHtml(p.imagem)}
        <span class="min-w-0"><span class="block text-white break-words">${esc(p.nome || '—')}</span>
          <span class="block text-[11px] text-slate-500 break-words">${sub}<span class="sm:hidden"> · ${plPrecoTexto(p)} · <span class="${p.ativo ? 'text-brand-green' : 'text-brand-red'}">${p.ativo ? 'ativo' : 'inativo'}</span></span></span>
          ${etiqueta ? `<span class="pl-etiqueta block mt-1" data-alinhamento="${esc(p.alinhamento)}">${gesTag(etiqueta, C.amber)}</span>` : ''}</span>
      </button></td>
      <td class="py-1.5 pr-1 sm:pr-4 text-right whitespace-nowrap">${plEstoqueHtml(p.estoque)}</td>
      <td class="hidden sm:table-cell py-1.5 pr-4 text-right whitespace-nowrap tnum text-slate-300">${plPrecoTexto(p)}</td>
      <td class="hidden sm:table-cell py-1.5 pr-4">${plSituacaoHtml(p)}</td>
      <td class="hidden lg:table-cell py-1.5 text-right text-[11px] text-slate-500 tnum" title="Ordem de cadastro entre todos os produtos: 1º é o mais novo">${p.novidade ? nf(p.novidade) + 'º' : '—'}</td>
    </tr>
    <tr><td colspan="5" class="p-0"><div class="prod-detail hidden pb-3 px-2"></div></td></tr>
  </tbody>`;
}

function plTabelaHtml() {
  const thead = `<thead class="pl-thead"><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
    ${sortableTh('Produto', 'nome', PL.sort)}${sortableTh('Estoque', 'estoque', PL.sort, 'text-right')}
    ${sortableTh('Preço', 'preco', PL.sort, 'text-right hidden sm:table-cell')}${sortableTh('Situação', 'ativo', PL.sort, 'hidden sm:table-cell')}
    ${sortableTh('Mais recente', 'recente', PL.sort, 'text-right hidden lg:table-cell')}</tr></thead>`;
  return dicaOrdenarHtml() + `<table class="w-full text-sm">${thead}${PL.rows.map(plLinhaHtml).join('')}</table>`;
}

function plVazioTexto() {
  if (PL.q) return 'Nenhum produto com esse nome ou SKU neste filtro.';
  return { ativos: 'Nenhum produto ativo.', inativos: 'Nenhum produto inativo.', sem_estoque: 'Nenhum produto sem estoque.',
           desalinhados: 'Nenhum produto com diferença entre Loja Integrada e Bling.' }[PL.filtro] || 'Nenhum produto.';
}

function plFrescorTexto(iso, agora = Date.now()) {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return { texto: '', velho: false };
  const min = Math.max(0, Math.floor((agora - t) / 60000));
  const dias = Math.floor(min / 1440);
  const quando = min < 1 ? 'agora há pouco' : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.floor(min / 60)} h`
    : dias === 1 ? 'há 1 dia' : `há ${dias} dias`;
  return { texto: `Estoque atualizado ${quando}`, velho: min >= 1440 };
}

function plDesenharChips() {
  document.querySelectorAll('#pl-chips [data-f]').forEach((b) => {
    const on = b.dataset.f === PL.filtro;
    b.classList.toggle('bg-brand-blue', on); b.classList.toggle('text-white', on); b.classList.toggle('text-slate-400', !on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const c = PL.contagens || {};
  PL_CHIPS.forEach(([k]) => { const n = $('pl-n-' + k); if (n) n.textContent = c[k] != null ? nf(c[k]) : ''; });
  plDesenharAviso();
}

/* O antigo aviso "N ocultos" (Plano 302) vira atalho para o chip Desalinhados — só em Ativos,
   que é a única vista que deixa alguém de fora (Todos/Inativos mostram com etiqueta). */
function plDesenharAviso() {
  const el = $('pl-desalinhados'); if (!el) return;
  const n = PL.contagens ? Number(PL.contagens.ativos_fora) || 0 : 0;
  if (!n || PL.filtro !== 'ativos') { el.innerHTML = ''; return; }
  el.innerHTML = `${nf(n)} ${n === 1 ? 'produto ativo ficou' : 'produtos ativos ficaram'} fora desta lista porque não ${n === 1 ? 'bate' : 'batem'} entre Loja Integrada e Bling. <button type="button" data-f="desalinhados" class="pl-atalho block sm:inline text-brand-blue hover:underline cursor-pointer min-h-11 sm:min-h-0">Ver em Desalinhados</button>`;
}

// enquanto recarrega, a tabela antiga fica esmaecida e sem clique (mesmo idioma do Plano 207)
function plMarcarCarregando() {
  const t = $('pl-tabela'); if (!t) return;
  t.style.opacity = PL.carregando && PL.carregou ? '0.45' : '';
  t.style.pointerEvents = PL.carregando && PL.carregou ? 'none' : '';
}

function plDesenhar() {
  const tabela = $('pl-tabela'); if (!tabela) return;   // saiu da página
  plMarcarCarregando();
  plDesenharChips();   // contagens da última resposta
  const fr = plFrescorTexto(PL.atualizadoEm), frEl = $('pl-frescor');
  if (frEl) { frEl.textContent = fr.texto; frEl.classList.toggle('text-amber-400', fr.velho); frEl.classList.toggle('text-slate-500', !fr.velho); }
  const cont = $('pl-contagem'), pager = $('pl-pager');
  if (PL.erro) {
    tabela.innerHTML = '<p class="text-sm text-brand-red p-3">Não consegui carregar os produtos agora. <button type="button" id="pl-tentar" class="underline cursor-pointer min-h-11 sm:min-h-0">Tentar de novo</button></p>';
    if (cont) cont.textContent = ''; if (pager) pager.innerHTML = '';
    return;
  }
  const paginas = Math.max(1, Math.ceil(PL.total / PL.porPagina));
  if (!PL.rows.length) {
    tabela.innerHTML = `<p class="text-sm text-slate-500 p-3">${plVazioTexto()}</p>`;
    if (cont) cont.textContent = ''; if (pager) pager.innerHTML = '';
    return;
  }
  tabela.innerHTML = plTabelaHtml();
  const ini = (PL.pagina - 1) * PL.porPagina;
  if (cont) cont.textContent = `${nf(ini + 1)}–${nf(ini + PL.rows.length)} de ${nf(PL.total)}`;
  if (pager) pager.innerHTML = pagerHtml(PL.pagina, paginas, 'pl-page', true);
  // ordenar é no SERVIDOR: o clique no cabeçalho volta para a página 1 e busca de novo
  bindSort(tabela.querySelector('thead'), PL.sort, () => { PL.pagina = 1; plCarregar(); });
  if (window.lucide) lucide.createIcons();
}

/* Clique na linha: a MESMA ficha de hoje. Linha com raiz no Bling abre como o resultado da
   busca no Bling abria (acha a LI pelo SKU; sem par, mostra só o Bling); linha só da LI abre
   como a lista da LI abria. */
function plAbrirFicha(grupo, p) {
  if (p.id_bling != null) return toggleProdutoBling(grupo, { id: p.id_bling, sku: p.sku, nome: p.nome, imagem_li: p.imagem });
  return toggleProdutoParent(grupo, { produto_id: String(p.id_li), sku: p.sku, nome: p.nome, filhos: [] });
}

// um listener só, na raiz — chips, atalho do aviso, paginador, "tentar de novo" e linhas
function plClique(e) {
  const alvo = e.target;
  if (alvo.closest('.prod-detail') || alvo.closest('a')) return;   // dentro da ficha aberta, a ficha manda
  const chip = alvo.closest('[data-f]');
  if (chip) { plEscolherFiltro(chip.dataset.f); return; }
  const pg = alvo.closest('.pl-page[data-page]');
  if (pg) { PL.pagina = parseInt(pg.dataset.page, 10) || 1; plCarregar(); return; }
  if (alvo.closest('#pl-tentar')) { plCarregar(); return; }
  const linha = alvo.closest('.pl-linha');
  const grupo = linha && linha.closest('.pl-grupo');
  if (!grupo) return;
  const p = PL.rows[Number(grupo.dataset.i)];
  if (p) plAbrirFicha(grupo, p);
}

function renderProdutosLista() {
  const edita = !!window.__EDICAO_PRODUTO;
  const chips = PL_CHIPS.map(([k, rot]) => `<button type="button" data-f="${k}" aria-pressed="false" class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">${rot}<span id="pl-n-${k}" class="ml-1 text-[11px] tnum opacity-75 empty:hidden"></span></button>`).join('');
  $('ges-body').innerHTML = `<div id="pl-raiz">
    <div class="card rounded-2xl p-4 space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <div class="flex flex-wrap gap-1" id="pl-chips" role="group" aria-label="Filtrar produtos">${chips}</div>
        <input id="prod-busca" type="search" autocomplete="off" placeholder="buscar por nome ou SKU" aria-label="Buscar produto por nome ou SKU" class="flex-1 min-w-[200px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        ${edita ? '' : gesTag('somente leitura', C.cyan)}
      </div>
      <p class="text-[11px] text-slate-500">Todos os produtos da loja. Estoque é a soma de todos os tamanhos. <b>Desalinhados</b> são os produtos que não estão iguais na Loja Integrada e no Bling. ${edita
        ? 'Clique no produto para ver estoque e preço por tamanho; para mudar nome, preço, estoque ou fotos, abra o produto e clique em <b>Editar produto</b>.'
        : 'Clique no produto para ver estoque e preço por tamanho. Para alterar produto, use o painel do Bling.'}</p>
    </div>
    <div class="card rounded-2xl p-2 sm:p-4 mt-3">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 pb-2">
        <p id="pl-frescor" class="text-[11px] text-slate-500 empty:hidden"></p>
        <p id="pl-desalinhados" class="text-[11px] text-slate-500 empty:hidden" role="status"></p>
      </div>
      <div id="pl-tabela" class="overflow-x-auto"><p class="text-sm text-slate-500 p-3">Carregando…</p></div>
    </div>
    <div class="flex flex-wrap items-center gap-2 mt-3">
      <label class="text-xs text-slate-400">por página
        <select id="prod-per" class="ml-1 min-h-9 bg-ink-700/60 border border-line rounded-lg px-2 py-1 text-sm text-white cursor-pointer">
          ${PL_POR_PAGINA.map((n) => `<option value="${n}"${n === PL.porPagina ? ' selected' : ''}>${n}</option>`).join('')}
        </select>
      </label>
      <span id="pl-contagem" class="text-[11px] text-slate-500"></span>
      <div id="pl-pager" class="flex flex-wrap items-center gap-1 ml-auto"></div>
    </div></div>`;
  $('pl-raiz').addEventListener('click', plClique);
  const busca = $('prod-busca');
  busca.value = PL.q;
  const buscar = () => { PL.q = busca.value.trim(); PL.pagina = 1; plCarregar(); };
  busca.addEventListener('input', () => { clearTimeout(PL.debounce); PL.debounce = setTimeout(buscar, 300); });
  busca.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(PL.debounce); buscar(); } });
  $('prod-per').addEventListener('change', (e) => { PL.porPagina = parseInt(e.target.value, 10) || 50; PL.pagina = 1; plCarregar(); });
  plDesenharChips();
  // a ficha continua mostrando só o tamanho que bate nos dois lados (Plano 302) — precisa disto
  if (typeof carregarAlinhamento === 'function') carregarAlinhamento();
  plCarregar();
}
