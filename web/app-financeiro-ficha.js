/* app-financeiro-ficha.js — ficha lateral do Financeiro: ver, editar, dar baixa e incluir
   (Plano 277). Carregado logo depois de app-financeiro.js em gestao.php e clientes.php.

   O clique numa linha do espelho abre um drawer à direita (o Bling abre a "Conta a pagar"
   assim). O padrão visual é o da ficha do pedido (app-pedido-detalhe.js): seções com cabeçalho
   maiúsculo pequeno, pares rótulo/valor, e seção VAZIA some — nada de "—" enfileirado. Os três
   helpers (finVal/finPar/finSec) são reimplementações locais com as MESMAS classes do pedido:
   este arquivo não depende de app-pedido-detalhe.js, que nem sempre está na página.

   Não lê o estado de app-financeiro.js: recebe {refs, nomeRef, post, fetchJson} em init(deps).
   Depende dos globais de app-shared.js: $, esc, brl, dmy, gesTag, C. */
(() => {
  let D = { refs: () => ({ formas: [], categorias: [], portadores: [] }), nomeRef: () => '', post: null, fetchJson: null };
  let aoSalvarCb = null;
  const DETALHES = new Map();          // "tipo:id" -> {detalhe} | {erro} | {loading:true}
  let F = null;                        // {tipo, row, modo, inicial, salvando, chave, contatos, contatoId, erro}
  let retornoFoco = null, contatoTimer = null;

  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const refs = () => (typeof D.refs === 'function' ? D.refs() : D.refs) || { formas: [], categorias: [], portadores: [] };
  const nomeRef = (grupo, id) => (D.nomeRef ? D.nomeRef(grupo, id) : (id == null ? '' : `#${id}`));

  /* ---------- helpers de render (mesmas classes de pedVal/pedPar/pedSec) ---------- */
  const finVal = (v) => v != null && v !== '' && !(Array.isArray(v) && !v.length);
  // `v` já vem em HTML (quem chama escapa); a linha some quando o valor é vazio.
  const finPar = (k, v) => finVal(v)
    ? `<div class="flex gap-2 text-xs py-0.5"><span class="text-slate-500 w-28 shrink-0">${esc(k)}</span><span class="text-slate-200 break-words min-w-0">${v}</span></div>` : '';
  const finSec = (titulo, corpo) => String(corpo || '').trim()
    ? `<div class="mt-3 first:mt-0" data-fin-sec="${esc(titulo)}"><p class="text-[10px] uppercase tracking-wide text-slate-500 mb-1">${esc(titulo)}</p>${corpo}</div>` : '';
  const dinheiro = (v) => (v == null || v === '' ? '' : brl(Number(v)));
  const data = (v) => { if (!v) return ''; const s = dmy(String(v).slice(0, 10)); return s === '—' ? '' : esc(s); };

  function tagSituacao(row, tipo) {
    if (row.situacao === 1 && String(row.vencimento || '') < iso(new Date())) return gesTag('Atrasada', C.red);
    const rot = row.situacao_rotulo || (row.situacao === 2 ? (tipo === 'receber' ? 'Recebido' : 'Pago') : 'Em aberto');
    return gesTag(rot, row.situacao === 1 ? C.amber : row.situacao === 2 ? C.green : C.slate);
  }

  /* A linha do espelho com o detalhe por cima (o GET ?detalhe= traz histórico, saldo,
     competência, vencimento original, portador e categoria que a lista não tem). */
  function dados(row, det) {
    const d = { ...row };
    if (!det) return d;
    if (det.historico != null) d.historico = det.historico;
    if (det.saldo != null) d.saldo = det.saldo;
    if (det.emissao) d.emissao = det.emissao;
    if (det.competencia) d.competencia = det.competencia;
    if (det.vencimento_original) d.vencimento_original = det.vencimento_original;
    if (det.categoria_id != null) d.categoria_id = det.categoria_id;
    if (det.portador_id != null) d.portador_id = det.portador_id;
    if (det.documento) d.numero_documento = det.documento;
    return d;
  }

  /* ---------- ficha (modo leitura) ---------- */
  function fichaHtml(row, det, tipo, carregando) {
    const d = dados(row, det);
    const receber = tipo === 'receber';
    const espera = '<p class="text-xs text-slate-500">carregando…</p>';
    const pessoa = finPar('Nome', esc(d.contato_nome || '')) + finPar('Documento', esc(d.contato_documento || ''))
      + finPar('Id no Bling', d.contato_id ? esc(String(d.contato_id)) : '');
    // taxa e líquido são de RECEBER e só aparecem quando existem de verdade (null = desconhecida).
    const valores = finPar('Valor', dinheiro(d.valor)) + finPar('Saldo', dinheiro(d.saldo))
      + (receber ? finPar('Taxa', dinheiro(d.taxa)) + finPar('Líquido', dinheiro(d.liquido)) : '');
    const datas = finPar('Emissão', data(d.emissao)) + finPar('Competência', data(d.competencia))
      + finPar('Vencimento', data(d.vencimento)) + finPar('Vencimento original', data(d.vencimento_original));
    const pagamento = finPar('Forma', esc(d.forma_pagamento_id ? nomeRef('formas', d.forma_pagamento_id) : ''))
      + finPar('Conta financeira', esc(d.portador_id ? nomeRef('portadores', d.portador_id) : ''))
      + finPar('Categoria', esc(d.categoria_id ? nomeRef('categorias', d.categoria_id) : ''))
      + finPar('Nº documento', esc(d.numero_documento || ''));
    const historico = d.historico ? `<p class="text-xs text-slate-200 break-words whitespace-pre-line">${esc(d.historico)}</p>` : (carregando ? espera : '');
    const origem = finPar('Número', esc(d.origem_numero || ''))
      + finPar('Link', d.origem_url ? `<a class="text-brand-cyan hover:underline" href="${esc(d.origem_url)}" target="_blank" rel="noopener">abrir no Bling</a>` : '');
    return `<div class="grid gap-x-6 md:grid-cols-2">
      <div>${finSec(receber ? 'Cliente' : 'Fornecedor', pessoa)}${finSec('Valores', valores)}${finSec('Datas', carregando && !datas ? espera : datas)}</div>
      <div>${finSec('Pagamento', pagamento)}${finSec('Histórico', historico)}${finSec('Origem', origem)}</div>
    </div>`;
  }

  function acoesHtml(row) {
    const btn = (id, rot, extra = '') => `<button type="button" id="${id}" ${extra} class="px-2.5 py-1 rounded-lg bg-ink-700/60 text-slate-200 border border-line hover:border-brand-cyan text-xs min-h-11">${rot}</button>`;
    return `<div class="flex flex-wrap items-center gap-2 mt-3 pt-2 border-t border-line/40">
      ${btn('fin-editar', 'Editar')}${row.situacao === 2 ? '' : btn('fin-dar-baixa', 'Dar baixa')}${btn('fin-fechar-rodape', 'Fechar')}
      <span id="fin-ficha-msg" class="text-xs text-brand-green" role="status"></span></div>`;
  }

  /* ---------- formulário (editar e incluir usam os MESMOS campos) ---------- */
  const opcoes = (rows, valor) => rows.map((r) =>
    `<option value="${esc(String(r.id))}"${String(r.id) === String(valor ?? '') ? ' selected' : ''}>${esc(r.descricao || '')}</option>`).join('');
  const campo = (id, rot, html) => `<label class="text-xs text-slate-500">${rot}${html}<span id="erro-${id}" class="block text-xs text-brand-red mt-1" role="alert"></span></label>`;
  const input = (id, tipo = 'text', extra = '') => `<input id="fin-${id}" type="${tipo}" ${extra} class="block w-full min-h-11 mt-1 bg-ink-700 border border-line rounded-lg px-3 text-white focus:border-brand-blue outline-none">`;
  const select = (id, rows, valor) => `<select id="fin-${id}" class="block w-full min-h-11 mt-1 bg-ink-700 border border-line rounded-lg px-3 text-white"><option value="">—</option>${opcoes(rows, valor)}</select>`;
  // Categoria tem TIPO no Bling: 1 despesa (pagar), 2 receita (receber); sem tipo serve aos dois.
  const categoriasDo = (tipo) => (refs().categorias || []).filter((c) => !c.tipo || c.tipo === (tipo === 'receber' ? 2 : 1));

  function formHtml(tipo, v, contatos) {
    const hoje = iso(new Date());
    const rotPessoa = tipo === 'receber' ? 'Cliente*' : 'Fornecedor*';
    return `<div class="grid gap-3 mt-4">
      ${campo('contato_id', rotPessoa, input('fornecedor', 'text', `list="fin-contatos" autocomplete="off" value="${esc(v.contato_nome || '')}"`)
        + `<datalist id="fin-contatos">${(contatos || []).map((c) => `<option value="${esc(c.nome)}"></option>`).join('')}</datalist>`)}
      ${campo('valor', 'Valor*', input('valor', 'text', `inputmode="decimal" value="${esc(v.valor ?? '')}"`))}
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        ${campo('emissao', 'Emissão*', input('emissao', 'date', `value="${esc(v.emissao || hoje)}"`))}
        ${campo('competencia', 'Competência*', input('competencia', 'date', `value="${esc(v.competencia || hoje)}"`))}
        ${campo('vencimento', 'Vencimento*', input('vencimento', 'date', `value="${esc(v.vencimento || '')}"`))}</div>
      ${campo('historico', 'Histórico', `<textarea id="fin-historico" maxlength="2000" class="block w-full min-h-24 mt-1 bg-ink-700 border border-line rounded-lg p-3 text-white">${esc(v.historico || '')}</textarea>`)}
      ${campo('forma_id', 'Forma de pagamento', select('forma-id', refs().formas || [], v.forma_id))}
      ${campo('portador_id', 'Conta financeira', select('portador-id', refs().portadores || [], v.portador_id))}
      ${campo('categoria_id', 'Categoria', select('categoria-id', categoriasDo(tipo), v.categoria_id))}
      ${campo('numero_documento', 'Nº documento', input('numero-documento', 'text', `maxlength="60" value="${esc(v.numero_documento || '')}"`))}
      <p id="fin-form-erro" class="text-sm text-brand-red" role="alert"></p></div>`;
  }

  function formBaixaHtml(row, tipo) {
    const cats = categoriasDo(tipo);
    return `<div class="grid gap-3 mt-4">
      ${campo('data', 'Data da baixa*', input('bx-data', 'date', `value="${iso(new Date())}"`))}
      ${campo('portador_id', 'Conta financeira*', `<select id="fin-bx-portador" class="block w-full min-h-11 mt-1 bg-ink-700 border border-line rounded-lg px-3 text-white"><option value="">—</option>${opcoes(refs().portadores || [], row.portador_id)}</select>`)}
      ${campo('categoria_id', 'Categoria*', `<select id="fin-bx-categoria" class="block w-full min-h-11 mt-1 bg-ink-700 border border-line rounded-lg px-3 text-white"><option value="">—</option>${opcoes(cats, row.categoria_id)}</select>`)}
      ${campo('historico', 'Histórico', `<textarea id="fin-bx-historico" maxlength="2000" class="block w-full min-h-24 mt-1 bg-ink-700 border border-line rounded-lg p-3 text-white">${esc(row.historico || '')}</textarea>`)}
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        ${campo('juros', 'Juros (R$)', input('bx-juros', 'text', 'inputmode="decimal"'))}
        ${campo('desconto', 'Desconto (R$)', input('bx-desconto', 'text', 'inputmode="decimal"'))}
        ${campo('acrescimo', 'Acréscimo (R$)', input('bx-acrescimo', 'text', 'inputmode="decimal"'))}</div>
      <p id="fin-form-erro" class="text-sm text-brand-red" role="alert"></p></div>`;
  }

  /* ---------- drawer ---------- */
  function titulo() {
    const base = F.tipo === 'receber' ? 'Conta a receber' : 'Conta a pagar';
    if (F.modo === 'incluir') return `Incluir ${base.toLowerCase()}`;
    if (F.modo === 'editar') return `Editar ${base.toLowerCase()}`;
    if (F.modo === 'baixa') return `Dar baixa · ${base.toLowerCase()}`;
    return base;
  }
  function corpoHtml() {
    if (F.modo === 'incluir') return formHtml(F.tipo, {}, F.contatos);
    if (F.modo === 'editar') return formHtml(F.tipo, F.inicial, F.contatos);
    if (F.modo === 'baixa') return formBaixaHtml(F.row, F.tipo);
    const e = DETALHES.get(`${F.tipo}:${F.row.id}`) || {};
    return fichaHtml(F.row, e.detalhe, F.tipo, !!e.loading) + acoesHtml(F.row);
  }
  function rodapeHtml(modo) {
    const b = (id, rot, cls, extra = '') => `<button type="button" id="${id}" ${extra} class="min-h-11 px-4 ${cls}">${rot}</button>`;
    if (modo === 'incluir') {
      return b('fin-cancelar', 'Cancelar', '') + b('fin-baixar', 'Salvar e dar baixa', 'rounded-lg border border-brand-blue text-brand-blue', 'disabled')
        + b('fin-salvar', 'Salvar', 'rounded-lg bg-brand-blue text-white');
    }
    if (modo === 'editar') {
      return b('fin-cancelar', 'Cancelar', '') + b('fin-baixar', 'Salvar e dar baixa', 'rounded-lg border border-brand-blue text-brand-blue')
        + b('fin-salvar', 'Salvar', 'rounded-lg bg-brand-blue text-white');
    }
    if (modo === 'baixa') return b('fin-cancelar', 'Cancelar', '') + b('fin-bx-confirmar', 'Confirmar baixa', 'rounded-lg bg-brand-blue text-white', 'disabled');
    return '';
  }
  function drawerHtml() {
    const cab = F.modo === 'incluir' ? '' : ` ${tagSituacao(F.row, F.tipo)}`;
    const rodape = rodapeHtml(F.modo);
    return `<div id="fin-drawer" class="fixed inset-0 z-[60] flex">
      <div id="fin-drawer-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
      <aside role="dialog" aria-modal="true" aria-label="${esc(titulo())}" class="relative ml-auto h-full w-full max-w-2xl overflow-y-auto lg-strong p-5">
        <div class="flex items-center gap-3"><h3 class="text-xl text-white font-semibold">${esc(titulo())}</h3>${cab}
          <button type="button" id="fin-fechar-x" aria-label="Fechar" class="ml-auto min-w-11 min-h-11 text-slate-300">✕</button></div>
        ${corpoHtml()}
        ${rodape ? `<div class="flex flex-wrap justify-end gap-2 mt-5">${rodape}</div>` : ''}
      </aside></div>`;
  }

  function host() {
    let h = $('fin-ficha-host');
    if (!h) { h = document.createElement('div'); h.id = 'fin-ficha-host'; document.body.appendChild(h); }
    return h;
  }
  function desenhar() {
    const h = host();
    if (!F) { h.innerHTML = ''; return; }
    h.innerHTML = drawerHtml();
    ligar();
    if (window.lucide) lucide.createIcons();
  }

  function ligar() {
    const box = $('fin-drawer'); if (!box) return;
    box.addEventListener('click', (e) => e.stopPropagation());   // o drawer nasce fora da tabela
    $('fin-fechar-x').addEventListener('click', fechar);
    $('fin-drawer-bg').addEventListener('click', fechar);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); fechar(); return; }
      if (e.key !== 'Tab') return;
      const els = [...box.querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')];
      if (!els.length) return;
      const first = els[0], last = els.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    if (F.modo === 'ficha') {
      if ($('fin-editar')) $('fin-editar').addEventListener('click', abrirEdicao);
      if ($('fin-dar-baixa')) $('fin-dar-baixa').addEventListener('click', abrirBaixa);
      if ($('fin-fechar-rodape')) $('fin-fechar-rodape').addEventListener('click', fechar);
      $('fin-fechar-x').focus();
      return;
    }
    if (F.modo === 'baixa') {
      $('fin-cancelar').addEventListener('click', voltarAFicha);
      const habilita = () => { $('fin-bx-confirmar').disabled = !$('fin-bx-portador').value || !$('fin-bx-categoria').value || F.salvando; };
      $('fin-bx-portador').addEventListener('change', habilita);
      $('fin-bx-categoria').addEventListener('change', habilita);
      habilita();
      $('fin-bx-confirmar').addEventListener('click', confirmarBaixa);
      $('fin-bx-data').focus();
      return;
    }
    // incluir e editar
    $('fin-cancelar').addEventListener('click', F.modo === 'incluir' ? fechar : voltarAFicha);
    const pessoa = $('fin-fornecedor');
    pessoa.addEventListener('input', () => {
      const ex = (F.contatos || []).find((c) => c.nome === pessoa.value);
      F.contatoId = ex ? String(ex.id) : '';
      clearTimeout(contatoTimer);
      if (pessoa.value.trim().length >= 3) contatoTimer = setTimeout(() => buscarContatos(pessoa.value.trim()), 250);
    });
    if (F.modo === 'incluir') {
      const habilita = () => { $('fin-baixar').disabled = !$('fin-portador-id').value || !$('fin-categoria-id').value || F.salvando; };
      $('fin-portador-id').addEventListener('change', habilita);
      $('fin-categoria-id').addEventListener('change', habilita);
      $('fin-salvar').addEventListener('click', () => incluir(false));
      $('fin-baixar').addEventListener('click', () => incluir(true));
    } else {
      $('fin-salvar').addEventListener('click', () => salvarEdicao(false));
      $('fin-baixar').addEventListener('click', () => salvarEdicao(true));
    }
    pessoa.focus();
  }

  /* ---------- leitura dos formulários ---------- */
  function lerForm() {
    return {
      contato_id: F.contatoId || '', contato_nome: $('fin-fornecedor').value.trim(),
      valor: $('fin-valor').value.trim(), emissao: $('fin-emissao').value, competencia: $('fin-competencia').value,
      vencimento: $('fin-vencimento').value, historico: $('fin-historico').value,
      forma_id: $('fin-forma-id').value, portador_id: $('fin-portador-id').value,
      categoria_id: $('fin-categoria-id').value, numero_documento: $('fin-numero-documento').value.trim(),
    };
  }
  function limparErros() {
    document.querySelectorAll('[id^="erro-"]').forEach((e) => { e.textContent = ''; });
    if ($('fin-form-erro')) $('fin-form-erro').textContent = '';
  }
  function mostrarErro(j, padrao) {
    const msg = (j && j.message) || padrao;
    const alvo = j && j.campo ? $(`erro-${j.campo}`) : null;
    if (alvo) alvo.textContent = msg; else if ($('fin-form-erro')) $('fin-form-erro').textContent = msg;
  }

  /* ---------- ações ---------- */
  async function buscarContatos(q) {
    const { json: j } = await D.fetchJson(`api/financeiro.php?contatos=${encodeURIComponent(q)}`, { cache: 'no-store' });
    if (!F || !j || !j.ok) return;
    F.contatos = j.contatos || [];
    const lista = $('fin-contatos');
    if (lista) lista.innerHTML = F.contatos.map((c) => `<option value="${esc(c.nome)}"></option>`).join('');
  }

  function valoresIniciais(row, det) {
    const d = dados(row, det);
    return { contato_id: d.contato_id ? String(d.contato_id) : '', contato_nome: d.contato_nome || '',
      valor: d.valor != null ? Number(d.valor).toFixed(2) : '', emissao: (d.emissao || '').slice(0, 10),
      competencia: (d.competencia || '').slice(0, 10), vencimento: (d.vencimento || '').slice(0, 10),
      historico: d.historico || '', forma_id: d.forma_pagamento_id ? String(d.forma_pagamento_id) : '',
      portador_id: d.portador_id ? String(d.portador_id) : '', categoria_id: d.categoria_id ? String(d.categoria_id) : '',
      numero_documento: d.numero_documento || '' };
  }
  function abrirEdicao() {
    const e = DETALHES.get(`${F.tipo}:${F.row.id}`) || {};
    F.inicial = valoresIniciais(F.row, e.detalhe);
    F.contatoId = F.inicial.contato_id;
    F.contatos = F.inicial.contato_nome && F.inicial.contato_id ? [{ id: F.inicial.contato_id, nome: F.inicial.contato_nome }] : [];
    F.modo = 'editar';
    desenhar();
  }
  function abrirBaixa() { F.modo = 'baixa'; desenhar(); }
  function voltarAFicha() { if (F.salvando) return; F.modo = 'ficha'; desenhar(); }

  // Só o que MUDOU vai ao servidor (mesmo idioma de salvarEdicaoPedido): reenviar tudo
  // sobrescreveria com o que o campo mostra, não com o que o operador quis mexer.
  async function salvarEdicao(depoisBaixar) {
    if (F.salvando) return;
    limparErros();
    const agora = lerForm(), conta = {};
    for (const k of Object.keys(agora)) if (agora[k] !== F.inicial[k]) conta[k] = agora[k];
    delete conta.contato_nome;
    if (agora.contato_id !== F.inicial.contato_id && agora.contato_id) { conta.contato_id = agora.contato_id; conta.contato_nome = agora.contato_nome; }
    if (!Object.keys(conta).length) { $('fin-form-erro').textContent = 'Nada foi alterado.'; return; }
    F.salvando = true; $('fin-salvar').disabled = true; $('fin-baixar').disabled = true;
    let j = null;
    try { j = (await D.post({ action: 'editar', tipo: F.tipo, id: F.row.id, conta })).json; } finally { F.salvando = false; }
    if (!j || !j.ok) {
      mostrarErro(j, 'Não consegui salvar a conta.');
      if ($('fin-salvar')) { $('fin-salvar').disabled = false; $('fin-baixar').disabled = false; }
      return;
    }
    aplicarLinha(j.linha);
    if (depoisBaixar && F.row.situacao !== 2) { abrirBaixa(); return; }
    F.modo = 'ficha'; desenhar();
    if ($('fin-ficha-msg')) $('fin-ficha-msg').textContent = 'Conta salva no Bling.';
  }

  async function confirmarBaixa() {
    if (F.salvando) return;
    limparErros();
    const baixa = { data: $('fin-bx-data').value, portador_id: $('fin-bx-portador').value, categoria_id: $('fin-bx-categoria').value,
      historico: $('fin-bx-historico').value, juros: $('fin-bx-juros').value.trim(),
      desconto: $('fin-bx-desconto').value.trim(), acrescimo: $('fin-bx-acrescimo').value.trim() };
    F.salvando = true; $('fin-bx-confirmar').disabled = true;
    let j = null;
    try { j = (await D.post({ action: 'baixar', tipo: F.tipo, id: F.row.id, baixa })).json; } finally { F.salvando = false; }
    if (!j || !j.ok) { mostrarErro(j, 'Não consegui dar baixa na conta.'); if ($('fin-bx-confirmar')) $('fin-bx-confirmar').disabled = false; return; }
    aplicarLinha(j.linha);
    F.modo = 'ficha'; desenhar();
    if ($('fin-ficha-msg')) $('fin-ficha-msg').textContent = 'Baixa registrada no Bling.';
  }

  async function incluir(darBaixa) {
    if (F.salvando) return;
    limparErros();
    const v = lerForm();
    const conta = { ...v, dar_baixa: darBaixa };
    F.salvando = true; $('fin-salvar').disabled = true; $('fin-baixar').disabled = true;
    let j = null;
    try { j = (await D.post({ action: 'incluir', tipo: F.tipo, chave: F.chave, conta })).json; } finally { F.salvando = false; }
    if (!j || !j.ok) {
      mostrarErro(j, 'Não consegui salvar a conta.');
      if ($('fin-salvar')) $('fin-salvar').disabled = false;
      return;
    }
    fechar();
    if (aoSalvarCb) aoSalvarCb(null, { id: j.id, baixada: j.baixada, aviso: j.aviso });
  }

  function aplicarLinha(linha) {
    if (!linha) return;
    F.row = linha;
    DETALHES.delete(`${F.tipo}:${linha.id}`);   // o espelho já veio inteiro na linha nova
    if (aoSalvarCb) aoSalvarCb(linha, null);
  }

  async function carregarDetalhe(tipo, row) {
    const chave = `${tipo}:${row.id}`;
    if (DETALHES.has(chave)) return;
    DETALHES.set(chave, { loading: true });
    const { json: j } = await D.fetchJson(`api/financeiro.php?tipo=${tipo}&detalhe=${encodeURIComponent(String(row.id))}`, { cache: 'no-store' });
    DETALHES.set(chave, j && j.ok ? { detalhe: j.detalhe } : { erro: (j && j.message) || 'Não consegui carregar o detalhe.' });
    if (F && F.modo === 'ficha' && String(F.row.id) === String(row.id)) desenhar();
  }

  /* ---------- API pública ---------- */
  function abrir(row, tipo) {
    retornoFoco = document.activeElement;
    F = { tipo, row, modo: 'ficha', inicial: null, salvando: false, chave: '', contatos: [], contatoId: '', erro: '' };
    desenhar();
    if (!row.detalhe_em) carregarDetalhe(tipo, row);
  }
  function abrirIncluir(tipo) {
    retornoFoco = document.activeElement;
    const chave = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `inc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    F = { tipo, row: {}, modo: 'incluir', inicial: null, salvando: false, chave, contatos: [], contatoId: '', erro: '' };
    desenhar();
  }
  function fechar() {
    if (F && F.salvando) return;
    F = null;
    host().innerHTML = '';
    if (retornoFoco && retornoFoco.focus) retornoFoco.focus();
    retornoFoco = null;
  }

  window.FinanceiroFicha = {
    init(deps) { D = { ...D, ...deps }; },
    aoSalvar(cb) { aoSalvarCb = cb; },
    abrir, abrirIncluir, fechar,
    // expostos para deploy/test-financeiro-ficha-dom.mjs provar o HTML sem navegador
    fichaHtml, acoesHtml, formHtml, formBaixaHtml, rodapeHtml, valoresIniciais,
  };
})();
