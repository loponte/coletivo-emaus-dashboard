/* app-financeiro.js — espelho financeiro e inclusão de conta (Plano 251). */
(() => {
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hoje = new Date();
  const FIN = {
    tipo: 'pagar', de: iso(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)),
    ate: iso(new Date(hoje.getFullYear(), hoje.getMonth() + 2, 0)), q: '', situacao: '',
    categoria: '', forma: '', pagina: 1, per: 50, rows: [], totais: null,
    refs: { formas: [], categorias: [], portadores: [] }, sync: {}, loading: false,
    erro: '', aviso: '', seq: 0, expandido: null, detalhes: new Map(), drawer: null,
  };
  let buscaTimer = null, contatoTimer = null, sincronizando = false;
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

  function detalheHtml(row) {
    const e = FIN.detalhes.get(`${FIN.tipo}:${row.id}`);
    if (!e || e.loading) return '<p class="text-sm text-slate-500 py-2">Carregando detalhe…</p>';
    if (e.erro) return `<p class="text-sm text-brand-red py-2">${esc(e.erro)}</p>`;
    const d = e.detalhe || {}; const campo = (r, v) => `<div><p class="text-[10px] uppercase text-slate-500">${r}</p><p class="text-sm text-slate-200 break-words">${v}</p></div>`;
    return `<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 p-3 bg-ink-700/30 rounded-xl">
      ${campo('Histórico', esc(d.historico || '—'))}${campo('Saldo', d.saldo == null ? '—' : brl(d.saldo))}
      ${campo('Emissão', d.emissao ? esc(dmy(d.emissao)) : '—')}${campo('Competência', d.competencia ? esc(dmy(d.competencia)) : '—')}
      ${campo('Documento', esc(d.documento || '—'))}${campo('Categoria', esc(nomeRef('categorias', d.categoria_id)))}
      ${campo('Conta financeira', esc(nomeRef('portadores', d.portador_id)))}</div>`;
  }

  function nomeRef(grupo, id) {
    if (id == null) return '—'; const r = FIN.refs[grupo].find((x) => String(x.id) === String(id)); return r ? r.descricao : `#${id}`;
  }

  async function detalhe(row) {
    const chave = `${FIN.tipo}:${row.id}`; if (FIN.detalhes.has(chave)) return;
    FIN.detalhes.set(chave, { loading: true }); desenharTabela();
    const { json: j } = await fetchJson(`api/financeiro.php?tipo=${FIN.tipo}&detalhe=${encodeURIComponent(String(row.id))}`, { cache: 'no-store' });
    FIN.detalhes.set(chave, j && j.ok ? { detalhe: j.detalhe } : { erro: (j && j.message) || 'Não consegui carregar o detalhe.' });
    if (String(FIN.expandido) === String(row.id)) desenharTabela();
  }

  function desenharTabela() {
    const alvo = $('fin-corpo'); if (!alvo) return;
    if (!FIN.rows.length) { alvo.innerHTML = FIN.loading ? '<p class="text-sm text-slate-500 p-4">Carregando espelho…</p>' : '<p class="text-sm text-slate-500 p-4">Nenhuma conta neste período.</p>'; return; }
    const receber = FIN.tipo === 'receber';
    const head = receber
      ? '<th>Cliente</th><th>Histórico</th><th>Forma</th><th>Vencimento</th><th>Taxa</th><th>Valor</th><th>Líquido</th><th>Situação</th>'
      : '<th>Fornecedor</th><th>Histórico</th><th>Forma</th><th>Vencimento</th><th>Valor</th><th>Situação</th>';
    const linhas = FIN.rows.map((r) => {
      const aberto = String(FIN.expandido) === String(r.id); const forma = nomeRef('formas', r.forma_pagamento_id);
      const cols = receber
        ? `<td>${esc(r.contato_nome || '—')}</td><td>${esc(r.historico || r.origem_numero || '—')}</td><td>${esc(forma)}</td><td>${esc(dmy(r.vencimento))}</td><td>${brl(r.taxa)}</td><td>${brl(r.valor)}</td><td>${brl(r.liquido)}</td><td>${situacao(r)}</td>`
        : `<td>${esc(r.contato_nome || '—')}</td><td>${esc(r.historico || r.numero_documento || '—')}</td><td>${esc(forma)}</td><td>${esc(dmy(r.vencimento))}</td><td>${brl(r.valor)}</td><td>${situacao(r)}</td>`;
      return `<tr class="fin-row border-t border-line cursor-pointer hover:bg-ink-700/30" data-id="${esc(String(r.id))}">${cols}</tr>`
        + (aberto ? `<tr><td colspan="8">${detalheHtml(r)}</td></tr>` : '');
    }).join('');
    alvo.innerHTML = `<div class="overflow-x-auto"><table class="w-full min-w-[900px] text-sm"><thead><tr class="text-left text-[11px] uppercase text-slate-500">${head}</tr></thead><tbody>${linhas}</tbody></table></div>`;
    alvo.querySelectorAll('th').forEach((x) => x.className = 'pb-2 pr-4 font-medium');
    alvo.querySelectorAll('td').forEach((x) => x.className = 'py-3 pr-4 text-slate-300');
    alvo.querySelectorAll('.fin-row').forEach((tr) => tr.addEventListener('click', () => {
      const id = tr.dataset.id; FIN.expandido = String(FIN.expandido) === id ? null : id; desenharTabela();
      if (FIN.expandido !== null) detalhe(FIN.rows.find((r) => String(r.id) === id));
    }));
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

  function filtrosHtml() {
    return `<div class="card rounded-2xl p-4 mb-3 space-y-3"><div class="flex flex-wrap gap-3 items-end">
      <div class="glass inline-flex p-1 rounded-xl">${['pagar', 'receber'].map((t) => `<button type="button" data-tipo="${t}" class="fin-tipo min-h-11 px-4 rounded-lg ${FIN.tipo === t ? 'bg-brand-blue text-white' : 'text-slate-400'}">${t === 'pagar' ? 'Pagar' : 'Receber'}</button>`).join('')}</div>
      <label class="flex-1 min-w-[220px] text-xs text-slate-500">Pesquisar<input id="fin-q" value="${esc(FIN.q)}" placeholder="Nome, histórico ou nº documento" class="block w-full min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-white"></label>
      <label class="text-xs text-slate-500">De<input id="fin-de" type="date" value="${FIN.de}" class="block min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-white"></label>
      <label class="text-xs text-slate-500">Até<input id="fin-ate" type="date" value="${FIN.ate}" class="block min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-white"></label></div>
      <div class="flex flex-wrap gap-3 items-end"><label class="text-xs text-slate-500">Situação<select id="fin-sit" class="block min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-white"><option value="">Todas</option><option value="1">Em aberto</option><option value="atrasada">Atrasada</option><option value="2">${FIN.tipo === 'receber' ? 'Recebido' : 'Pago'}</option></select></label>
      <label class="text-xs text-slate-500">Categoria<select id="fin-cat" class="block min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-white"><option value="">Todas</option>${opcoes(FIN.refs.categorias, FIN.categoria)}</select></label>
      <label class="text-xs text-slate-500">Forma de pagamento<select id="fin-forma" class="block min-h-11 mt-1 bg-ink-700/60 border border-line rounded-lg px-3 text-white"><option value="">Todas</option>${opcoes(FIN.refs.formas, FIN.forma)}</select></label>
      ${FIN.tipo === 'pagar' ? '<button id="fin-incluir" class="min-h-11 px-4 rounded-lg bg-brand-blue text-white ml-auto">+ Incluir conta</button>' : ''}</div></div>`;
  }

  function render() {
    $('ges-body').innerHTML = `<div class="flex flex-wrap items-center gap-3 mb-4"><div><h2 class="font-display text-xl font-semibold text-white">Financeiro · espelho do Bling</h2><p class="text-sm text-slate-400">Lista rápida no painel; atualização em segundo plano.</p></div><div id="fin-sync-chip" class="ml-auto">${chipSync()}</div><button id="fin-sync" class="min-h-11 px-3 text-brand-blue">↻ Atualizar</button></div>
      ${filtrosHtml()}<div class="grid grid-cols-1 lg:grid-cols-4 gap-3"><div class="card rounded-2xl p-4 lg:col-span-3 min-w-0"><div id="fin-corpo"></div><div id="fin-pager" class="flex justify-end items-center gap-2 mt-3"></div></div><aside class="card rounded-2xl p-4"><h3 class="font-medium text-white">Informações</h3><div id="fin-info"></div></aside></div><div id="fin-aviso" class="text-sm mt-3 text-brand-green">${esc(FIN.aviso)}</div>${FIN.drawer ? drawerHtml() : ''}`;
    ligarEventos(); atualizarTela(); if (!FIN.rows.length && !FIN.loading && !FIN.totais) carregar();
  }

  function atualizarTela() {
    if ($('fin-sync-chip')) $('fin-sync-chip').innerHTML = chipSync(); desenharTabela(); if ($('fin-info')) desenharKpis();
  }

  function reset() { FIN.pagina = 1; FIN.expandido = null; carregar(); }
  function ligarEventos() {
    $('fin-sync').addEventListener('click', () => sincronizar(true));
    document.querySelectorAll('.fin-tipo').forEach((b) => b.addEventListener('click', () => { if (FIN.tipo === b.dataset.tipo) return; FIN.tipo = b.dataset.tipo; FIN.pagina = 1; FIN.situacao = ''; FIN.q = ''; FIN.expandido = null; FIN.rows = []; FIN.totais = null; render(); }));
    $('fin-q').addEventListener('input', (e) => { FIN.q = e.target.value; clearTimeout(buscaTimer); buscaTimer = setTimeout(reset, 250); });
    [['fin-de', 'de'], ['fin-ate', 'ate'], ['fin-sit', 'situacao'], ['fin-cat', 'categoria'], ['fin-forma', 'forma']].forEach(([id, k]) => { const e = $(id); e.value = FIN[k]; e.addEventListener('change', (x) => { FIN[k] = x.target.value; reset(); }); });
    if ($('fin-incluir')) $('fin-incluir').addEventListener('click', abrirDrawer); if (FIN.drawer) ligarDrawer();
  }

  function abrirDrawer() { FIN.drawer = { chave: crypto.randomUUID(), contatos: [], contatoId: '', erro: '', salvando: false }; render(); setTimeout(() => $('fin-fornecedor').focus(), 0); }
  function drawerHtml() {
    const d = FIN.drawer; const campo = (id, rot, html) => `<label class="text-xs text-slate-500">${rot}${html}<span id="erro-${id}" class="block text-xs text-brand-red mt-1" role="alert"></span></label>`;
    const input = (id, tipo = 'text', extra = '') => `<input id="fin-${id}" type="${tipo}" ${extra} class="block w-full min-h-11 mt-1 bg-ink-700 border border-line rounded-lg px-3 text-white focus:border-brand-blue outline-none">`;
    return `<div class="fixed inset-0 z-50 bg-black/50 flex justify-end"><section class="w-full max-w-lg h-full overflow-y-auto bg-ink-900 p-5" role="dialog" aria-modal="true"><div class="flex"><h3 class="text-xl text-white font-semibold">Incluir conta a pagar</h3><button id="fin-cancelar-x" class="ml-auto min-w-11 min-h-11">×</button></div><div class="grid gap-3 mt-4">
      ${campo('contato_id', 'Fornecedor*', input('fornecedor', 'text', 'list="fin-contatos" autocomplete="off"') + `<datalist id="fin-contatos">${d.contatos.map((c) => `<option value="${esc(c.nome)}"></option>`).join('')}</datalist>`)}
      ${campo('valor', 'Valor*', input('valor', 'text', 'inputmode="decimal"'))}<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">${campo('emissao', 'Emissão*', input('emissao', 'date', `value="${iso(new Date())}"`))}${campo('competencia', 'Competência*', input('competencia', 'date', `value="${iso(new Date())}"`))}${campo('vencimento', 'Vencimento*', input('vencimento', 'date'))}</div>
      ${campo('historico', 'Histórico', '<textarea id="fin-historico" maxlength="2000" class="block w-full min-h-24 mt-1 bg-ink-700 border border-line rounded-lg p-3 text-white"></textarea>')}
      ${campo('forma_id', 'Forma de pagamento', `<select id="fin-forma-id" class="block w-full min-h-11 mt-1 bg-ink-700 border border-line rounded-lg px-3 text-white"><option value="">—</option>${opcoes(FIN.refs.formas, '')}</select>`)}
      ${campo('portador_id', 'Conta financeira', `<select id="fin-portador-id" class="block w-full min-h-11 mt-1 bg-ink-700 border border-line rounded-lg px-3 text-white"><option value="">—</option>${opcoes(FIN.refs.portadores, '')}</select>`)}
      ${campo('categoria_id', 'Categoria', `<select id="fin-categoria-id" class="block w-full min-h-11 mt-1 bg-ink-700 border border-line rounded-lg px-3 text-white"><option value="">—</option>${opcoes(FIN.refs.categorias.filter((c) => !c.tipo || c.tipo === 1), '')}</select>`)}
      ${campo('numero_documento', 'Nº documento', input('numero-documento', 'text', 'maxlength="60"'))}<p id="fin-form-erro" class="text-sm text-brand-red" role="alert">${esc(d.erro)}</p></div>
      <div class="flex flex-wrap justify-end gap-2 mt-5"><button id="fin-cancelar" class="min-h-11 px-4">Cancelar</button><button id="fin-baixar" class="min-h-11 px-4 rounded-lg border border-brand-blue text-brand-blue" disabled>Salvar e dar baixa</button><button id="fin-salvar" class="min-h-11 px-4 rounded-lg bg-brand-blue text-white">Salvar</button></div></section></div>`;
  }

  function ligarDrawer() {
    $('fin-cancelar').addEventListener('click', fecharDrawer); $('fin-cancelar-x').addEventListener('click', fecharDrawer);
    const fornecedor = $('fin-fornecedor'); fornecedor.addEventListener('input', () => { const ex = FIN.drawer.contatos.find((c) => c.nome === fornecedor.value); FIN.drawer.contatoId = ex ? String(ex.id) : ''; clearTimeout(contatoTimer); if (fornecedor.value.trim().length >= 3) contatoTimer = setTimeout(() => buscarContatos(fornecedor.value.trim()), 250); });
    const habilita = () => { $('fin-baixar').disabled = !$('fin-portador-id').value || !$('fin-categoria-id').value || FIN.drawer.salvando; };
    $('fin-portador-id').addEventListener('change', habilita); $('fin-categoria-id').addEventListener('change', habilita);
    $('fin-salvar').addEventListener('click', () => salvar(false)); $('fin-baixar').addEventListener('click', () => salvar(true));
  }
  function fecharDrawer() { if (!FIN.drawer.salvando) { FIN.drawer = null; render(); } }
  async function buscarContatos(q) { const { json: j } = await fetchJson('api/financeiro.php?contatos=' + encodeURIComponent(q), { cache: 'no-store' }); if (!FIN.drawer || !j || !j.ok) return; FIN.drawer.contatos = j.contatos || []; const lista = $('fin-contatos'); if (lista) lista.innerHTML = FIN.drawer.contatos.map((c) => `<option value="${esc(c.nome)}"></option>`).join(''); }
  async function salvar(darBaixa) {
    const d = FIN.drawer; d.erro = ''; document.querySelectorAll('[id^="erro-"]').forEach((e) => { e.textContent = ''; });
    const conta = { contato_id: d.contatoId, contato_nome: $('fin-fornecedor').value.trim(), valor: $('fin-valor').value, emissao: $('fin-emissao').value, competencia: $('fin-competencia').value, vencimento: $('fin-vencimento').value, historico: $('fin-historico').value, forma_id: $('fin-forma-id').value, portador_id: $('fin-portador-id').value, categoria_id: $('fin-categoria-id').value, numero_documento: $('fin-numero-documento').value, dar_baixa: darBaixa };
    d.salvando = true; $('fin-salvar').disabled = true; $('fin-baixar').disabled = true;
    let j = null; try { j = (await post({ action: 'incluir', tipo: 'pagar', chave: d.chave, conta })).json; } finally { d.salvando = false; }
    if (!j || !j.ok) { d.erro = (j && j.message) || 'Não consegui salvar a conta.'; const e = j && j.campo ? $(`erro-${j.campo}`) : null; if (e) e.textContent = d.erro; else $('fin-form-erro').textContent = d.erro; $('fin-salvar').disabled = false; return; }
    FIN.drawer = null; FIN.aviso = `Conta #${j.id} incluída${j.baixada ? ' e baixada' : ''}.${j.aviso ? ` ${j.aviso}` : ''}`; render(); carregar(false);
  }

  window.FinanceiroUI = { render };
})();
