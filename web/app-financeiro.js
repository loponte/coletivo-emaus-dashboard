/* app-financeiro.js — espelho financeiro do Bling: filtros, tabela e KPIs (Plano 251).
   Plano 277: a ficha lateral (ver, editar, dar baixa, incluir) saiu daqui e mora em
   app-financeiro-ficha.js, carregado LOGO DEPOIS deste — por isso `ligarFicha()` só amarra as
   dependências na 1ª render, nunca no corpo da IIFE (lá `window.FinanceiroFicha` ainda não existe). */
(() => {
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hoje = new Date();
  const FIN = {
    tipo: 'pagar', de: iso(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)),
    ate: iso(new Date(hoje.getFullYear(), hoje.getMonth() + 2, 0)), q: '', situacao: '',
    categoria: '', forma: '', pagina: 1, per: 50, rows: [], totais: null,
    refs: { formas: [], categorias: [], portadores: [] }, sync: {}, loading: false,
    erro: '', aviso: '', seq: 0,
  };
  let buscaTimer = null, sincronizando = false;
  const opcoes = (rows, valor, rotulo = 'descricao') => rows.map((r) =>
    `<option value="${esc(String(r.id))}"${String(r.id) === String(valor) ? ' selected' : ''}>${esc(r[rotulo] || '—')}</option>`).join('');
  const fetchJson = async (url, opts) => {
    let r; try { r = await fetch(url, opts); } catch (_) { return { status: 0, json: null }; }   // rede caiu: nunca deixa botão/sync travados
    if (r.status === 401) { location.href = 'login.php'; return { status: 401, json: null }; }
    let j = null; try { j = await r.json(); } catch (_) { /* resposta inválida */ }
    return { status: r.status, json: j };
  };
  const post = (body) => fetchJson('api/financeiro.php', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, csrf: window.__CSRF }),
  });

  function chipSync() {
    if (sincronizando) return `<span class="text-xs text-brand-blue">Sincronizando…${FIN.sync.pagina ? ` página ${nf(FIN.sync.pagina)}` : ''}</span>`;
    if (FIN.erro) return `<span class="text-xs text-brand-red">${esc(FIN.erro)}</span>`;
    const c = FIN.sync.concluido_em;
    if (!c) return '<span class="text-xs text-slate-500">ainda não sincronizado</span>';
    const min = Math.max(0, Math.round((Date.now() - new Date(c).getTime()) / 60000));
    return `<span class="text-xs text-slate-500">sincronizado há ${nf(min)} min</span>`;
  }

  function situacao(row) {
    const atrasada = row.situacao === 1 && row.vencimento < iso(new Date());
    if (atrasada) return gesTag('Atrasada', C.red);
    return gesTag(row.situacao_rotulo || '—', row.situacao === 1 ? C.amber : row.situacao === 2 ? C.green : C.slate);
  }

  function nomeRef(grupo, id) {
    if (id == null) return '—'; const r = FIN.refs[grupo].find((x) => String(x.id) === String(id)); return r ? r.descricao : `#${id}`;
  }

  function desenharTabela() {
    const alvo = $('fin-corpo'); if (!alvo) return;
    if (!FIN.rows.length) { alvo.innerHTML = FIN.loading ? '<p class="text-sm text-slate-500 p-4">Carregando espelho…</p>' : '<p class="text-sm text-slate-500 p-4">Nenhuma conta neste período.</p>'; return; }
    const receber = FIN.tipo === 'receber';
    // Plano 277: a coluna do chevron NÃO gira — o clique abre a ficha lateral, não expande a linha.
    const head = (receber
      ? '<th>Cliente</th><th>Histórico</th><th>Forma</th><th>Vencimento</th><th>Taxa</th><th>Valor</th><th>Líquido</th><th>Situação</th>'
      : '<th>Fornecedor</th><th>Histórico</th><th>Forma</th><th>Vencimento</th><th>Valor</th><th>Situação</th>') + '<th><span class="sr-only">Abrir</span></th>';
    const chevron = '<td class="w-6"><i data-lucide="chevron-right" class="w-3.5 h-3.5 inline text-slate-500"></i></td>';
    const linhas = FIN.rows.map((r) => {
      const forma = nomeRef('formas', r.forma_pagamento_id);
      const cols = receber
        ? `<td>${esc(r.contato_nome || '—')}</td><td>${esc(r.historico || r.origem_numero || '—')}</td><td>${esc(forma)}</td><td>${esc(dmy(r.vencimento))}</td><td>${brl(r.taxa)}</td><td>${brl(r.valor)}</td><td>${brl(r.liquido)}</td><td>${situacao(r)}</td>`
        : `<td>${esc(r.contato_nome || '—')}</td><td>${esc(r.historico || r.numero_documento || '—')}</td><td>${esc(forma)}</td><td>${esc(dmy(r.vencimento))}</td><td>${brl(r.valor)}</td><td>${situacao(r)}</td>`;
      return `<tr class="fin-row border-t border-line cursor-pointer hover:bg-ink-700/30" tabindex="0" data-id="${esc(String(r.id))}">${cols}${chevron}</tr>`;
    }).join('');
    // md:hidden (Rodada 7, achado 7 da auditoria): min-w-[900px] escondia até 68% da
    // tabela em 375px (Valor/Situação 100% fora da tela) sem indício nenhum além da
    // barra de scroll fina — mesmo defeito e mesmo fix do Achado 1 (popup do Tráfego).
    alvo.innerHTML = `<p class="md:hidden text-[11px] text-slate-500 mb-1.5">Role a tabela pro lado para ver todas as colunas.</p><div class="overflow-x-auto"><table class="w-full min-w-[900px] text-sm"><thead><tr class="text-left text-[11px] uppercase text-slate-500">${head}</tr></thead><tbody>${linhas}</tbody></table></div>`;
    alvo.querySelectorAll('th').forEach((x) => x.className = 'pb-2 pr-4 font-medium');
    alvo.querySelectorAll('td').forEach((x) => x.className = 'py-3 pr-4 text-slate-300');
    alvo.querySelectorAll('.fin-row').forEach((tr) => {
      const abrir = () => { const r = FIN.rows.find((x) => String(x.id) === tr.dataset.id); if (r) FinanceiroFicha.abrir(r, FIN.tipo); };
      tr.addEventListener('click', abrir);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
    });
    if (window.lucide) lucide.createIcons();
  }

  function desenharKpis() {
    const t = FIN.totais || {}; const item = (r, v) => `<div class="border-b border-line py-3 flex justify-between gap-3"><span class="text-sm text-slate-500">${r}</span><strong class="text-sm text-white tnum">${v}</strong></div>`;
    $('fin-info').innerHTML = item('Quantidade', nf(t.n || 0)) + item('Valor total', brl(t.valor || 0))
      + (FIN.tipo === 'receber' ? item('Taxa total', brl(t.taxa || 0)) + item('Líquido', brl(t.liquido || 0)) : '')
      + item('Em aberto', brl(t.em_aberto || 0)) + item(FIN.tipo === 'receber' ? 'Recebido' : 'Pago', brl(t.pago || 0));
    const paginas = Math.max(1, Math.ceil((t.n || 0) / FIN.per));
    $('fin-pager').innerHTML = `<button class="fin-page min-h-11 px-3" data-p="${FIN.pagina - 1}" ${FIN.pagina <= 1 ? 'disabled' : ''}>‹</button><span class="text-sm text-slate-500">Página ${FIN.pagina} de ${paginas}</span><button class="fin-page min-h-11 px-3" data-p="${FIN.pagina + 1}" ${FIN.pagina >= paginas ? 'disabled' : ''}>›</button>`;
    $('fin-pager').querySelectorAll('button:not([disabled])').forEach((b) => b.addEventListener('click', () => { FIN.pagina = parseInt(b.dataset.p, 10); carregar(); }));
  }

  async function carregar(deveSincronizar = true) {
    const seq = ++FIN.seq; FIN.loading = true; desenharTabela();
    const qs = new URLSearchParams({ tipo: FIN.tipo, de: FIN.de, ate: FIN.ate, q: FIN.q, situacao: FIN.situacao, categoria: FIN.categoria, forma: FIN.forma, pagina: String(FIN.pagina), per: String(FIN.per) });
    const { json: j } = await fetchJson('api/financeiro.php?' + qs, { cache: 'no-store' }); if (seq !== FIN.seq) return;
    FIN.loading = false;
    if (!j || !j.ok) { FIN.erro = (j && j.message) || 'Não consegui carregar o espelho.'; FIN.rows = []; FIN.totais = null; render(); return; }
    FIN.rows = j.rows || []; FIN.totais = j.totais || {}; FIN.sync = j.sync || {}; FIN.erro = FIN.sync.erro || '';
    if (j.refs) { FIN.refs = j.refs; preencherRefs(); } atualizarTela();
    if (deveSincronizar && precisaSync()) sincronizar(false);
  }

  // Os selects nascem antes das referências chegarem (o GET só as traz na 1ª página sem pesquisa);
  // repovoar aqui é o que faz Categoria/Forma deixarem de ficar só com "Todas".
  function preencherRefs() {
    const cat = $('fin-cat'), forma = $('fin-forma'); if (!cat || !forma) return;
    cat.innerHTML = '<option value="">Todas</option>' + opcoes(FIN.refs.categorias || [], FIN.categoria);
    forma.innerHTML = '<option value="">Todas</option>' + opcoes(FIN.refs.formas || [], FIN.forma);
  }

  // Plano 254: o cron do Actions (financeiro-sync.yml) sincroniza a cada 15 min; a tela só
  // puxa sozinha se o espelho estiver parado há mais de 30 min (cron caído) ou noutra janela.
  function precisaSync() {
    if (!FIN.sync.concluido_em || FIN.sync.de !== FIN.de || FIN.sync.ate !== FIN.ate) return true;
    return Date.now() - new Date(FIN.sync.concluido_em).getTime() > 1800000;
  }

  async function sincronizar(forcar) {
    if (sincronizando || (!forcar && !precisaSync())) return; sincronizando = true; atualizarTela();
    let chamadas = 0, polls = 0;
    try { while (chamadas < 6) {
      const { json: j } = await post({ action: 'sync', tipo: FIN.tipo, de: FIN.de, ate: FIN.ate });
      if (!j || !j.ok) { FIN.erro = (j && j.message) || 'Não consegui sincronizar agora.'; break; }
      if (j.em_andamento) { if (++polls >= 20) { FIN.erro = 'A sincronização continua em andamento.'; break; } await new Promise((r) => setTimeout(r, 3000)); continue; }
      chamadas += 1; FIN.sync.pagina = j.pagina || j.paginas || 0; atualizarTela(); if (!j.parcial) break;
    } } finally { sincronizando = false; }
    await carregar(false);
  }

  /* Varredura 24/09: os campos herdavam o text-xs do rótulo (12px — o iOS dá zoom no toque)
     e o botão a fonte base (15px), então "+ Incluir conta" parecia de outro tamanho; no
     telefone cada campo encolhia até o texto e a grade ficava torta. Dois por linha lá. */
  function filtrosHtml() {
    return `<div class="card rounded-2xl p-4 mb-3 space-y-3"><div class="flex flex-wrap gap-3 items-end">
      <div class="glass inline-flex p-1 rounded-xl">${['pagar', 'receber'].map((t) => `<button type="button" data-tipo="${t}" class="fin-tipo min-h-11 px-4 rounded-lg text-sm ${FIN.tipo === t ? 'bg-brand-blue text-white' : 'text-slate-400'}">${t === 'pagar' ? 'Pagar' : 'Receber'}</button>`).join('')}</div>
      <label class="flex-1 min-w-[220px] text-xs text-slate-500">Pesquisar<input id="fin-q" value="${esc(FIN.q)}" placeholder="Nome, histórico ou nº documento" class="block w-full min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-sm text-white"></label>
      <label class="w-[calc(50%-0.375rem)] sm:w-auto text-xs text-slate-500">De<input id="fin-de" type="date" value="${FIN.de}" class="block w-full min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-sm text-white"></label>
      <label class="w-[calc(50%-0.375rem)] sm:w-auto text-xs text-slate-500">Até<input id="fin-ate" type="date" value="${FIN.ate}" class="block w-full min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-sm text-white"></label></div>
      <div class="flex flex-wrap gap-3 items-end"><label class="w-[calc(50%-0.375rem)] sm:w-auto text-xs text-slate-500">Situação<select id="fin-sit" class="block w-full min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-sm text-white"><option value="">Todas</option><option value="1">Em aberto</option><option value="atrasada">Atrasada</option><option value="2">${FIN.tipo === 'receber' ? 'Recebido' : 'Pago'}</option></select></label>
      <label class="w-[calc(50%-0.375rem)] sm:w-auto text-xs text-slate-500">Categoria<select id="fin-cat" class="block w-full min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-sm text-white"><option value="">Todas</option>${opcoes(FIN.refs.categorias, FIN.categoria)}</select></label>
      <label class="w-[calc(50%-0.375rem)] sm:w-auto text-xs text-slate-500">Forma de pagamento<select id="fin-forma" class="block w-full min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-sm text-white"><option value="">Todas</option>${opcoes(FIN.refs.formas, FIN.forma)}</select></label>
      <button id="fin-incluir" class="w-[calc(50%-0.375rem)] sm:w-auto min-h-11 px-4 rounded-lg bg-brand-blue text-white text-sm font-medium sm:ml-auto">+ Incluir conta</button></div></div>`;
  }

  function render() {
    $('ges-body').innerHTML = `<div class="flex flex-wrap items-center gap-3 mb-4"><div><h2 class="font-display text-xl font-semibold text-white">Financeiro · espelho do Bling</h2><p class="text-sm text-slate-400">Lista rápida no painel; atualização em segundo plano.</p></div><div id="fin-sync-chip" class="ml-auto">${chipSync()}</div><button id="fin-sync" class="min-h-11 px-3 text-brand-blue">↻ Atualizar</button></div>
      ${filtrosHtml()}<div class="grid grid-cols-1 lg:grid-cols-4 gap-3"><div class="card rounded-2xl p-4 lg:col-span-3 min-w-0"><div id="fin-corpo"></div><div id="fin-pager" class="flex justify-end items-center gap-2 mt-3"></div></div><aside class="card rounded-2xl p-4"><h3 class="font-medium text-white">Informações</h3><div id="fin-info"></div></aside></div><div id="fin-aviso" class="text-sm mt-3 text-brand-green">${esc(FIN.aviso)}</div><div id="fin-ficha-host"></div>`;
    ligarFicha(); ligarEventos(); atualizarTela(); if (!FIN.rows.length && !FIN.loading && !FIN.totais) carregar();
  }

  function atualizarTela() {
    if ($('fin-sync-chip')) $('fin-sync-chip').innerHTML = chipSync(); desenharTabela(); if ($('fin-info')) desenharKpis();
  }

  function reset() { FIN.pagina = 1; carregar(); }
  function ligarEventos() {
    $('fin-sync').addEventListener('click', () => sincronizar(true));
    document.querySelectorAll('.fin-tipo').forEach((b) => b.addEventListener('click', () => { if (FIN.tipo === b.dataset.tipo) return; FIN.tipo = b.dataset.tipo; FIN.pagina = 1; FIN.situacao = ''; FIN.q = ''; FIN.rows = []; FIN.totais = null; FinanceiroFicha.fechar(); render(); }));
    $('fin-q').addEventListener('input', (e) => { FIN.q = e.target.value; clearTimeout(buscaTimer); buscaTimer = setTimeout(reset, 250); });
    [['fin-de', 'de'], ['fin-ate', 'ate'], ['fin-sit', 'situacao'], ['fin-cat', 'categoria'], ['fin-forma', 'forma']].forEach(([id, k]) => { const e = $(id); e.value = FIN[k]; e.addEventListener('change', (x) => { FIN[k] = x.target.value; reset(); }); });
    if ($('fin-incluir')) $('fin-incluir').addEventListener('click', () => FinanceiroFicha.abrirIncluir(FIN.tipo));
  }

  /* Os KPIs vêm somados do servidor. Trocar a linha sem mexer neles deixaria "Em aberto" e
     "Pago" mentindo depois de uma baixa — então o delta da linha entra no total na hora. */
  function ajustarTotais(antiga, nova) {
    const t = FIN.totais; if (!t) return;
    const n = (v) => (v == null ? 0 : Number(v));
    t.valor = n(t.valor) + n(nova.valor) - n(antiga.valor);
    t.taxa = n(t.taxa) + n(nova.taxa) - n(antiga.taxa);
    t.liquido = n(t.liquido) + n(nova.liquido) - n(antiga.liquido);
    if (antiga.situacao === 1) t.em_aberto = n(t.em_aberto) - n(antiga.valor);
    if (antiga.situacao === 2) t.pago = n(t.pago) - n(antiga.valor);
    if (nova.situacao === 1) t.em_aberto = n(t.em_aberto) + n(nova.valor);
    if (nova.situacao === 2) t.pago = n(t.pago) + n(nova.valor);
  }

  /* Dependências da ficha lateral e o caminho de volta: uma linha salva substitui a do espelho
     em memória e a tela se redesenha SEM refazer o GET; uma inclusão ainda precisa do GET
     (o id é novo e a linha pode nem cair na página/filtro que está na tela). */
  let fichaLigada = false;
  function ligarFicha() {
    if (fichaLigada || !window.FinanceiroFicha) return;
    fichaLigada = true;
    FinanceiroFicha.init({ refs: () => FIN.refs, nomeRef, post, fetchJson });
    FinanceiroFicha.aoSalvar((linha, info) => {
      if (linha) {
        const i = FIN.rows.findIndex((r) => String(r.id) === String(linha.id));
        if (i >= 0) { ajustarTotais(FIN.rows[i], linha); FIN.rows[i] = linha; } else FIN.rows.unshift(linha);
        atualizarTela();
        return;
      }
      if (info) { FIN.aviso = `Conta #${info.id} incluída${info.baixada ? ' e baixada' : ''}.${info.aviso ? ` ${info.aviso}` : ''}`; render(); carregar(false); }
    });
  }

  window.FinanceiroUI = { render };
})();
