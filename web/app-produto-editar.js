/* app-produto-editar.js — modal "Editar produto" na ficha de Produtos.
   Carregado depois de app-gestao.js/app-pedido-detalhe.js em produtos.php. Botão só
   aparece com window.__EDICAO_PRODUTO (o portão de verdade é no servidor —
   api/produto_acoes.php — este bool só esconde o botão de quem nem deveria ver).

   Plano 297 ("Salvar tudo", pedido do Loponte ao ver o modal do 296): UM botão só —
   nome, ativo, preço (aba "Todos os tamanhos" ou "Por tamanho") e estoque (campo
   inline com o valor atual) entram todos na ação `lote` de um POST só, cada item
   independente (uma falha não trava os outros). "Salvar tudo" monta SÓ o que MUDOU
   (diff contra o estado carregado) — nada mudou, nenhum POST sai. UMA confirmarAcao()
   lista as mudanças antes→depois antes do POST. Sucesso total: fecha e recarrega a
   ficha. Falha parcial: o modal continua aberto, mostra o que gravou/falhou item a
   item (com a mensagem do servidor) e recarrega os valores atuais — nunca mostra um
   número que a própria tela inventou. Fotos continuam FORA do lote: upload/remoção
   são ações imediatas, próprias (a LI baixa a imagem na hora, não faz sentido juntar
   com o resto num lote que pode demorar).

   Depende de globais de app-shared.js (esc, brl, nf, $, confirmarAcao) e app-gestao.js
   (sizeLabel, lojaProxy). Todo texto vindo da API passa por esc(). */

let PE_SALVANDO = false;
let PE_RETORNO = null;
let PE_REABRIR = null;   // função que fecha+reabre a linha do produto na listagem
let PE_INICIAL = null;   // {nome, ativo} capturado ao carregar/recarregar o corpo — baseline do diff
let PE_ORIGEM = {};      // Plano 303 — sku -> {formato, componente, tipo_estoque} (api/produto_estoque_origem.php)
/* Aba padrão do preço — história: até 24/09 era sempre 'todos', com o campo VAZIO e "—";
   o Loponte digitou ali achando que era o campo do PP e mudou os 5 tamanhos da FREEDOM
   (incidente de 24/09). O Plano 298 passou o padrão a 'tamanho', pré-preencheu a aba
   "Todos" quando os tamanhos concordam e pôs a confirmação vermelha "Mudar N tamanhos".
   Plano 301 (pedido do Loponte, 25/09): com esses dois itens no lugar, volta a abrir em
   'todos' — MAS só quando o campo nasce com o preço que já vale para todos (peAbaPadrao).
   Preços diferentes entre tamanhos, ou preço não lido, abrem em 'tamanho': ali a aba
   "Todos" nasceria vazia, que é o cenário do incidente. */
let PE_ABA_PRECO = 'tamanho';   // 'todos' | 'tamanho' — o valor real é decidido em abrirEdicaoProduto (peAbaPadrao)

/** Plano 301 — 'todos' quando TODAS as variações com SKU têm o MESMO cheio (e ele foi
    lido) e o MESMO promocional; senão 'tamanho'. Mesma comparação de peAbaTodosHtml
    (toFixed(2), só variações com SKU), mais a exigência de cheio lido: sem ele a aba
    "Todos" nasceria vazia com "—". */
function peAbaPadrao(vars) {
  const comSku = (vars || []).filter((v) => v.sku);
  if (!comSku.length) return 'tamanho';
  const cheios = comSku.map((v) => (v.preco_cheio != null ? Number(v.preco_cheio).toFixed(2) : null));
  const promos = comSku.map((v) => (v.preco_promocional != null ? Number(v.preco_promocional).toFixed(2) : ''));
  const iguais = cheios[0] !== null && cheios.every((c) => c === cheios[0]) && promos.every((x) => x === promos[0]);
  return iguais ? 'todos' : 'tamanho';
}

function produtoEditarBtnHtml() {
  if (!window.__EDICAO_PRODUTO) return '';
  return '<button type="button" data-produto-editar class="glass rounded-xl min-h-11 px-4 text-xs font-medium mb-2 inline-flex items-center gap-2"><svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/></svg>Editar produto</button>';
}

const PE_ERRO_REDE = /failed to fetch|networkerror|load failed|network request failed/i;
function peErro(msg) {
  if (msg && PE_ERRO_REDE.test(msg)) msg = 'Sem resposta do servidor. Confira a conexão e reabra o produto para ver se a mudança entrou antes de tentar de novo.';
  const el = $('pe-modal-erro'); if (el) el.textContent = msg || '';
  const res = $('pe-lote-resultado'); if (res && msg) res.innerHTML = '';
}

function peTravar(trava, rotulo = 'Salvando…') {
  PE_SALVANDO = trava;
  const b = $('pe-salvar-tudo');
  if (!b) return;
  b.disabled = trava;
  if (trava) { b.dataset.peRotulo = b.textContent; b.textContent = rotulo; b.setAttribute('aria-busy', 'true'); }
  else { if (b.dataset.peRotulo) { b.textContent = b.dataset.peRotulo; delete b.dataset.peRotulo; } b.removeAttribute('aria-busy'); }
}

/* POST em api/produto_acoes.php pras ações IMEDIATAS (fotos) — lança em qualquer
   recusa. A ação 'lote' usa peAcaoLote() abaixo, que NÃO lança em falha PARCIAL
   (HTTP 200, ok:false) — o chamador precisa inspecionar os itens. */
async function peAcao(body) {
  const r = await fetch('api/produto_acoes.php', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, csrf: window.__CSRF }) });
  if (r.status === 401) { location.href = 'login.php'; throw new Error('sessão expirada'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.message || j.erro || 'A operação foi recusada.');
  return j;
}
async function peAcaoLote(body) {
  const r = await fetch('api/produto_acoes.php', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, csrf: window.__CSRF }) });
  if (r.status === 401) { location.href = 'login.php'; throw new Error('sessão expirada'); }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error((j && (j.message || j.erro)) || 'A operação foi recusada.');
  return j;   // pode vir com ok:false (falha PARCIAL) — peSalvarTudo() trata item a item
}

/* Recarrega a ficha inteira: fecha o modal e chama o `reabrir` que abrirEdicaoProduto()
   recebeu. Só é chamada depois de um salvamento COM ÊXITO TOTAL — a trava de
   "salvando" ainda está ligada neste instante (o `finally` do handler só desliga
   DEPOIS), então força-se ela pra false aqui, senão fecharEdicaoProduto() recusa
   fechar (mesma ordem de salvarEdicaoPedido() em app-pedido-detalhe.js). */
function peRecarregarFicha() {
  PE_SALVANDO = false;
  fecharEdicaoProduto();
  if (PE_REABRIR) PE_REABRIR();
}

/** row: {produto_id, nome, ...}. vars: variações (LI) já carregadas na ficha aberta.
    reabrir: fecha e reabre a linha na listagem de onde a ficha veio. */
function abrirEdicaoProduto(row, vars, estoqueBling, reabrir) {
  fecharEdicaoProduto();
  PE_REABRIR = reabrir || null;
  PE_RETORNO = document.activeElement;
  PE_ABA_PRECO = peAbaPadrao(vars);   // Plano 301: "Todos" se os preços batem, "Por tamanho" se diferem (ver a declaração)
  const box = document.createElement('div');
  box.id = 'produto-modal'; box.className = 'fixed inset-0 z-[60] grid place-items-center px-3 py-4 sm:px-4 sm:py-6';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', `Editar produto ${row.nome}`);
  box.innerHTML = `<div id="produto-modal-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div data-pe-painel class="relative lg-strong rounded-2xl w-full max-w-2xl max-h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col overflow-hidden">
      <div class="pe-topo px-4 sm:px-5 pt-4 pb-3 flex items-center justify-between gap-3 border-b border-line shrink-0">
        <div class="min-w-0"><h3 class="text-base font-semibold text-white">Editar produto</h3>
          <p class="text-xs text-slate-400 truncate">${esc(row.nome || '')}</p></div>
        <button type="button" id="produto-modal-fechar" class="glass rounded-xl min-h-11 px-4 shrink-0" aria-label="Fechar edição do produto">Fechar</button>
      </div>
      <div data-pe-rolagem class="pe-corpo-rola px-4 sm:px-5 overflow-y-auto overscroll-contain flex-1 min-h-0">
        <div id="pe-corpo" class="space-y-5 mt-3 pb-4"><p class="text-xs text-slate-500 py-2">Carregando dados atuais…</p></div>
      </div>
      ${/* FrontEnd 297 — mensagem e resultado moram no RODAPÉ fixo, colados ao botão: no topo do
            corpo eles ficavam fora da tela de quem acabou de apertar "Salvar tudo" lá embaixo. */ ''}
      <div data-pe-rodape class="pe-rodape px-4 sm:px-5 pt-2.5 pb-3 border-t border-line shrink-0 space-y-2">
        <p id="pe-modal-erro" class="text-sm text-brand-red empty:hidden" role="alert"></p>
        <div id="pe-lote-resultado" class="empty:hidden max-h-[30dvh] overflow-y-auto"></div>
        <div class="flex items-center gap-3">
          <span id="pe-contador" class="text-[11px] text-slate-500 tnum shrink-0" aria-live="polite">Nada alterado</span>
          <button type="button" id="pe-salvar-tudo" data-pe-salvar class="flex-1 bg-brand-blue text-white rounded-xl min-h-11 px-5 text-sm font-semibold disabled:opacity-50">Salvar tudo</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(box);
  // a página de trás não rola com o modal aberto (a barra dela aparecia na borda, fora do card)
  document.documentElement.classList.add('pe-modal-aberto');
  box.addEventListener('click', (e) => e.stopPropagation());
  // marca "alterado" e conta as mudanças enquanto digita (só visual; o diff do salvar é peLerMudancas)
  box.addEventListener('input', peMarcarAlterados);
  box.addEventListener('change', peMarcarAlterados);
  $('produto-modal-fechar').onclick = fecharEdicaoProduto;
  $('produto-modal-bg').onclick = fecharEdicaoProduto;
  box.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); fecharEdicaoProduto(); }
    if (e.key === 'Tab') {
      const els = [...box.querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')];
      const first = els[0], last = els.at(-1);
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  $('pe-salvar-tudo').onclick = () => peSalvarTudo(row, vars);
  peCarregarCorpo(row, vars, estoqueBling);
}

function fecharEdicaoProduto() {
  if (PE_SALVANDO) return;
  const box = $('produto-modal'); if (!box) return;
  box.remove();
  document.documentElement.classList.remove('pe-modal-aberto');
  if (PE_RETORNO && PE_RETORNO.focus) PE_RETORNO.focus();
  PE_RETORNO = null;
}

/* Busca o PAI direto da LI (nome/ativo/imagens ao vivo — a listagem não carrega
   `imagens` quando o produto tem variação, ver fetchVariacoes), desenha o corpo e
   captura PE_INICIAL — o baseline do diff de "Salvar tudo". Chamada tanto na abertura
   quanto depois de uma falha parcial (pra recarregar os valores atuais). */
async function peCarregarCorpo(row, vars, estoqueBling) {
  const pai = await lojaProxy('produto/' + row.produto_id).then((j) => (j && j.data) || null).catch(() => null);
  const box = $('produto-modal'); if (!box) return;   // fechado enquanto carregava
  if (!pai) { $('pe-corpo').innerHTML = '<p class="text-sm text-brand-red py-2">Não consegui ler o produto na Loja Integrada agora.</p>'; return; }
  PE_INICIAL = { nome: pai.nome || row.nome || '', ativo: !!pai.ativo };
  // Plano 298 (item d) / 303 — formato Bling + tipo de estoque por SKU. Desde o 303 o campo
  // da estampa (formato 'E') é EDITÁVEL; a origem só decide a linha da confirmação
  // "passa a ter estoque próprio" (peNotaEstoqueProprio).
  const skus = vars.map((v) => v.sku).filter(Boolean);
  const origemPorSku = skus.length
    ? await fetch('api/produto_estoque_origem.php?codigos=' + encodeURIComponent(skus.join(',')), { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.ok ? j.origem : {})).catch(() => ({}))
    : {};
  const box2 = $('produto-modal'); if (!box2) return;   // fechado enquanto carregava a origem
  PE_ORIGEM = origemPorSku || {};
  $('pe-corpo').innerHTML = peZona('catalogo', 'Catálogo', 'vai para o site (Loja Integrada)',
      peSecaoNomeAtivo(pai) + peSecaoPrecosAbas(vars))
    + peZona('estoque', 'Estoque', 'vai para o Bling · chega ao site em alguns minutos', peSecaoEstoque(vars, estoqueBling))
    + peSecaoFotos(row, pai);
  peLigarPrecosAbas();
  peLigarFotos(row, pai);
  peMarcarAlterados();
  const foco = $('pe-nome'); if (foco) foco.focus();
}

/* FrontEnd 297 — "alterado": cada campo que carrega o valor atual (data-pe-atual, ou o nome/
   ativo de PE_INICIAL) ganha data-pe-alterado na linha quando o valor digitado difere, e o
   rodapé conta quantos. Não decide o que é enviado — isso continua em peLerMudancas(). */
function peMarcarAlterados() {
  const corpo = $('pe-corpo'); if (!corpo || !PE_INICIAL) return;
  const marca = (alvo, on) => { if (!alvo) return; if (on) alvo.setAttribute('data-pe-alterado', ''); else alvo.removeAttribute('data-pe-alterado'); };
  const nome = $('pe-nome'), ativo = $('pe-ativo');
  marca(nome && nome.closest('[data-pe-campo]'), !!nome && nome.value.trim() !== '' && nome.value.trim() !== PE_INICIAL.nome);
  marca(ativo && ativo.closest('[data-pe-campo]'), !!ativo && ativo.checked !== PE_INICIAL.ativo);
  corpo.querySelectorAll('[data-pe-estoque-i], [data-pe-preco-i]').forEach((linha) => {
    // mesma regra do salvar: cheio/estoque VAZIO é ignorado; promocional apagado conta
    const mudou = [...linha.querySelectorAll('input[data-pe-atual]')].some((i) => {
      const v = i.value.trim(), atual = i.dataset.peAtual || '';
      if (v === '') return i.matches('[data-pe-promo]') && atual !== '';
      return v !== atual;
    });
    marca(linha, mudou);
  });
  // Plano 298 — a aba "todos" agora pode vir PRÉ-PREENCHIDA (preços iguais entre
  // tamanhos): "tem valor" não é mais "mudou" — compara contra data-pe-atual, igual
  // aos outros campos, senão o campo pré-preenchido nasceria marcado como alterado.
  const todos = ['pe-todos-cheio', 'pe-todos-promo'].some((id) => {
    const el = $(id); if (!el) return false;
    return el.value.trim() !== (el.dataset.peAtual || '');
  });
  marca(corpo.querySelector('[data-pe-aba-painel="todos"]'), todos);
  const n = corpo.querySelectorAll('[data-pe-alterado]').length;
  const cont = $('pe-contador');
  if (cont) cont.textContent = n ? `${n} ${n === 1 ? 'alteração' : 'alterações'}` : 'Nada alterado';
}

/* Duas zonas com cabeçalho próprio: o que muda o SITE na hora (catálogo, na LI) e o
   que muda o ESTOQUE (Bling, chega ao site depois). */
function peZona(tipo, titulo, destino, corpo) {
  const cor = tipo === 'estoque' ? 'bg-brand-green' : tipo === 'fotos' ? 'bg-brand-amber' : 'bg-brand-blue';
  return `<section class="pe-zona rounded-2xl border ${tipo === 'fotos' ? 'border-dashed' : ''} border-line p-3 sm:p-4 space-y-4" data-pe-zona="${tipo}" aria-label="${titulo}">
    <header class="flex items-center gap-2"><span class="w-1.5 h-5 rounded-full ${cor}" aria-hidden="true"></span>
      <h4 class="text-sm font-semibold text-white">${titulo}</h4><span class="text-[11px] text-slate-500">${destino}</span></header>
    ${corpo}</section>`;
}
const peTamHtml = (v) => `<span class="w-11 shrink-0"><span class="inline-flex items-center justify-center min-w-8 h-7 px-2 rounded-full border border-line text-[11px] font-semibold text-slate-300">${esc(sizeLabel(v))}</span></span><span class="text-[11px] text-slate-500 truncate">${esc(v.sku || '')}</span>`;

/* ---------- nome / ativo (pai) — sem botão próprio, entra no "Salvar tudo" ---------- */
function peSecaoNomeAtivo(pai) {
  return `<div class="space-y-3">
    <div data-pe-campo>
      <label for="pe-nome" class="block text-xs text-slate-400 mb-1">Nome do produto</label>
      <input id="pe-nome" class="inp" value="${esc(pai.nome || '')}" maxlength="120" autocomplete="off">
    </div>
    <label data-pe-campo class="flex items-center gap-3 min-h-11 cursor-pointer rounded-xl -mx-2 px-2">
      <input type="checkbox" id="pe-ativo" class="w-5 h-5 shrink-0" ${pai.ativo ? 'checked' : ''}>
      <span class="min-w-0"><span class="block text-sm text-slate-200">Produto ativo</span><span class="block text-[11px] text-slate-500">visível e à venda no site</span></span>
    </label>
  </div>`;
}

/* ---------- preço em ABAS (Plano 297): "Todos os tamanhos" (um valor pra todas as
   variações) e "Por tamanho" (ajuste individual, sem botão — como o resto, entra no
   "Salvar tudo"). A aba ATIVA no momento de salvar é a que vale. ---------- */
function peSecaoPrecosAbas(vars) {
  /* FrontEnd 297 — controle segmentado de largura cheia no telefone, 44px, papel de aba
     (role=tab + aria-selected); "Preço" vira título acima em vez de disputar a linha. */
  const abaBtn = (aba, label) => `<button type="button" role="tab" id="pe-aba-${aba}" aria-controls="pe-painel-${aba}" aria-selected="${PE_ABA_PRECO === aba}" data-pe-preco-aba="${aba}" class="pe-tab min-h-11 px-3 text-xs font-medium rounded-lg ${PE_ABA_PRECO === aba ? 'bg-brand-blue text-white' : 'text-slate-400'}">${label}</button>`;
  return `<div>
    <p class="text-xs font-medium text-slate-300 mb-1.5">Preço</p>
    <div class="glass grid grid-cols-2 sm:inline-grid gap-1 p-1 rounded-xl mb-3" role="tablist" aria-label="Como aplicar o preço">${abaBtn('todos', 'Todos os tamanhos')}${abaBtn('tamanho', 'Por tamanho')}</div>
    <div data-pe-aba-painel="todos" id="pe-painel-todos" role="tabpanel" aria-labelledby="pe-aba-todos" ${PE_ABA_PRECO === 'todos' ? '' : 'hidden'}>${peAbaTodosHtml(vars)}</div>
    <div data-pe-aba-painel="tamanho" id="pe-painel-tamanho" role="tabpanel" aria-labelledby="pe-aba-tamanho" ${PE_ABA_PRECO === 'tamanho' ? '' : 'hidden'}>${peAbaPorTamanhoHtml(vars)}</div>
    <p class="text-[11px] text-slate-500 mt-2">Muda os três preços juntos: o do site (Loja Integrada), o da loja no Bling e o de balcão da loja física.</p>
  </div>`;
}
/* Plano 298 (e Plano 301: é por isso que ela pode voltar a ser a aba padrão — só quando
   pré-preenchida, ver peAbaPadrao) — a aba "Todos os tamanhos" pré-preenche com o preço atual QUANDO todos os
   tamanhos concordam (mesmo cheio/promocional); se DIVERGEM, o campo fica vazio de
   propósito (não dá pra "pré-preencher" um valor que não existe), mas com um AVISO
   explícito — nunca só "—" solto, que foi o que pareceu "campo vazio, digite aqui" no
   incidente. data-pe-atual acompanha o valor pré-preenchido: se o operador não tocar
   no campo, o diff (peLerMudancas) não manda preco nenhum — só o dígito de verdade
   conta como mudança. */
function peAbaTodosHtml(vars) {
  const comSku = (vars || []).filter((v) => v.sku);
  const n = comSku.length;
  const cheios = comSku.map((v) => (v.preco_cheio != null ? Number(v.preco_cheio).toFixed(2) : null));
  const promos = comSku.map((v) => (v.preco_promocional != null ? Number(v.preco_promocional).toFixed(2) : ''));
  const cheioIgual = n > 0 && cheios.every((c) => c === cheios[0]) ? (cheios[0] || '') : null;
  const promoIgual = n > 0 && promos.every((p) => p === promos[0]) ? promos[0] : '';
  const divergem = cheioIgual === null;
  const placeholderCheio = divergem ? 'preços diferentes entre tamanhos' : '—';
  const aviso = divergem
    ? `<p class="text-[11px] text-brand-amber mt-1.5" role="note">Os ${n} tamanhos têm preços cheios DIFERENTES entre si — o campo fica vazio de propósito. Só preencha se quiser IGUALAR todos a um valor só.</p>`
    : '';
  return `<div class="pe-aba-todos rounded-xl">
    <div class="grid grid-cols-2 gap-2">
      <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1">Cheio (R$)</span>
        <input id="pe-todos-cheio" class="inp tnum" inputmode="decimal" autocomplete="off" placeholder="${esc(placeholderCheio)}" data-pe-atual="${cheioIgual || ''}" value="${cheioIgual || ''}"></label>
      <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1">Promocional (R$)</span>
        <input id="pe-todos-promo" class="inp tnum" inputmode="decimal" autocomplete="off" placeholder="—" data-pe-atual="${promoIgual}" value="${promoIgual}"></label>
    </div>
    ${aviso}
    <p class="text-[11px] text-slate-500 mt-1.5">Vale para ${n ? `os ${n} tamanhos` : 'todos os tamanhos'} de uma vez. Sem mudar o valor, nada muda.</p>
  </div>`;
}
function peAbaPorTamanhoHtml(vars) {
  /* uma linha por tamanho, também no telefone: crachá | Cheio | Promocional (o SKU aparece
     do sm para cima) — em 3 linhas por tamanho, 7 tamanhos passavam de uma tela. */
  const COLS = 'grid-cols-[3.25rem_minmax(0,1fr)_minmax(0,1fr)] sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)]';
  const linhas = vars.map((v, i) => {
    const cheio = v.preco_cheio != null ? Number(v.preco_cheio).toFixed(2) : '';
    const promo = v.preco_promocional != null ? Number(v.preco_promocional).toFixed(2) : '';
    return `<div class="pe-linha border-t border-line/60 py-2" data-pe-preco-i="${i}" data-pe-sku="${esc(v.sku || '')}">
    <div class="grid ${COLS} gap-x-2 items-center">
      <div class="flex items-center gap-2 min-w-0">${peTamHtml(v)}</div>
      <input data-pe-cheio class="inp tnum" inputmode="decimal" autocomplete="off" aria-label="Preço cheio ${esc(sizeLabel(v))}" data-pe-atual="${cheio}" value="${cheio}">
      <input data-pe-promo class="inp tnum" inputmode="decimal" autocomplete="off" aria-label="Preço promocional ${esc(sizeLabel(v))}" placeholder="—" data-pe-atual="${promo}" value="${promo}">
    </div>
    <p class="pe-era text-[11px] text-slate-500 mt-1 pl-[3.75rem] sm:pl-[10.5rem]">era ${cheio ? esc(cheio.replace('.', ',')) : '—'}${promo ? ` · promo ${esc(promo.replace('.', ','))}` : ''}</p>
  </div>`;
  }).join('');
  return `<div class="grid ${COLS} gap-x-2 pb-1.5 text-[11px] uppercase tracking-wide text-slate-500" aria-hidden="true">
      <span>Tam.</span><span>Cheio (R$)</span><span>Promocional</span></div>${linhas}`;
}
function peLigarPrecosAbas() {
  document.querySelectorAll('[data-pe-preco-aba]').forEach((btn) => {
    btn.onclick = async () => {
      const alvo = btn.dataset.pePrecoAba;
      if (alvo === PE_ABA_PRECO) return;
      // troca de aba com dado digitado na aba de ORIGEM: avisa, porque o valor some
      const painelOrigem = document.querySelector(`[data-pe-aba-painel="${PE_ABA_PRECO}"]`);
      const temDado = painelOrigem && [...painelOrigem.querySelectorAll('input')].some((i) => i.value.trim() !== '' && i.value.trim() !== i.dataset.peAtual);
      if (temDado) {
        const ok = await confirmarAcao({ titulo: 'Trocar de aba de preço',
          texto: 'O valor digitado nesta aba será descartado ao trocar. Trocar mesmo assim?', continuar: 'Trocar', perigo: true });
        if (!ok) return;
      }
      PE_ABA_PRECO = alvo;
      document.querySelectorAll('[data-pe-preco-aba]').forEach((b) => {
        const on = b.dataset.pePrecoAba === alvo;
        b.classList.toggle('bg-brand-blue', on); b.classList.toggle('text-white', on); b.classList.toggle('text-slate-400', !on);
        b.setAttribute('aria-selected', String(on));
      });
      document.querySelectorAll('[data-pe-aba-painel]').forEach((p) => { p.hidden = p.dataset.peAbaPainel !== alvo; });
    };
  });
}

/* ---------- estoque inline (variação, BLING): o campo JÁ mostra o valor atual —
   editar o número É o ajuste, sem coluna "Novo". Motivo é UM campo só, opcional, pro
   lote inteiro. Plano 304-B (número único): o campo é o "Estoque" = o VIRTUAL, o mesmo
   número do site e do Bling. A pessoa digita o estoque que quer ver; o servidor grava
   físico = N + reservas por baixo. ---------- */
function peEstoqueAtualNumero(v, estoqueBling) {
  const e = estoqueBling && v.sku ? estoqueBling[v.sku] : null;
  if (e && e.virtual != null) return Number(e.virtual);
  return v._qtd != null ? Number(v._qtd) : null;
}
function peSecaoEstoque(vars, estoqueBling) {
  /* FrontEnd 297 — uma linha por tamanho (crachá · SKU | campo com o estoque atual), inclusive
     no telefone; quando o número muda, a linha ganha data-pe-alterado (borda e "era N").
     Plano 303 — a estampa de composição (formato 'E') também é campo NORMAL: o servidor
     troca ela para estoque próprio no Bling ao gravar (o 298 travava o campo e mandava
     ajustar a camiseta lisa). O valor inicial é o estoque atual (ainda o da lisa). */
  const COLS = 'grid-cols-[minmax(0,1fr)_6.5rem] sm:grid-cols-[minmax(0,1fr)_8rem]';
  const linhas = vars.map((v, i) => {
    const atual = peEstoqueAtualNumero(v, estoqueBling);
    const atualTxt = atual != null ? String(atual) : '';
    return `<div class="pe-linha border-t border-line/60 py-2" data-pe-bloco data-pe-estoque-i="${i}" data-pe-sku="${esc(v.sku || '')}">
      <div class="grid ${COLS} gap-x-3 items-center">
        <div class="flex items-center gap-2 min-w-0">${peTamHtml(v)}</div>
        <input data-pe-balanco class="inp tnum text-right" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off"
          aria-label="Estoque ${esc(sizeLabel(v))}" data-pe-atual="${atualTxt}" value="${atualTxt}" placeholder="${atual == null ? '—' : ''}">
      </div>
      <p class="pe-era text-[11px] text-slate-500 mt-1 text-right">era ${atual == null ? '—' : esc(atualTxt)}</p>
    </div>`;
  }).join('');
  return `<div>
    <div class="grid ${COLS} gap-x-3 pb-1.5 text-[11px] uppercase tracking-wide text-slate-500" aria-hidden="true">
      <span>Tamanho</span><span class="text-right">Estoque</span></div>
    ${linhas}
    <label class="block mt-3"><span class="block text-[11px] text-slate-500 mb-1">Motivo do ajuste <span class="normal-case">(opcional)</span></span>
      <input id="pe-motivo" class="inp" maxlength="120" autocomplete="off" placeholder="ex.: contagem física"></label>
    <p class="text-[11px] text-slate-500 mt-1">Vale para todos os ajustes deste salvamento; em branco vira "ajuste pelo painel". Digite o estoque que deve aparecer no site: muda no Bling na hora e chega ao site em alguns minutos.</p>
  </div>`;
}

/* ---------- fotos (pai, LI) — ação IMEDIATA, própria, fora do lote ---------- */
function peSecaoFotos(row, pai) {
  const imgs = pai.imagens || [];
  const lista = imgs.length ? imgs.map((im) => `<div class="relative" data-pe-img="${esc(im.id)}">
      <img src="${esc(im.pequena || im.media || '')}" alt="" loading="lazy" onerror="this.onerror=null;this.replaceWith(Object.assign(document.createElement('div'), { className: this.className }))" class="block w-full aspect-square rounded-xl object-cover bg-ink-700/60 border border-line ${im.principal ? 'ring-2 ring-brand-blue' : ''}">
      ${im.principal ? '<span class="absolute left-1.5 bottom-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-brand-blue text-white">principal</span>' : ''}
      <button type="button" data-pe-img-remover="${esc(im.id)}" class="pe-img-remover absolute top-1 right-1 w-8 h-8 grid place-items-center rounded-full bg-black/60 text-white hover:bg-brand-red" aria-label="Remover foto">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
    </div>`).join('') : '<p class="text-xs text-slate-500 col-span-full">Sem fotos.</p>';
  return peZona('fotos', 'Fotos', 'grava na hora, sozinha — o "Salvar tudo" não inclui fotos', `<div data-pe-bloco>
    <div class="grid grid-cols-3 sm:grid-cols-5 gap-2">${lista}</div>
    <div class="mt-3 space-y-2">
      <div class="flex items-center gap-2 min-w-0">
        <label class="glass rounded-xl min-h-11 px-4 inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0 focus-within:ring-2 focus-within:ring-brand-blue">
          <input id="pe-img-arquivo" type="file" accept="image/jpeg,image/png,image/webp" class="sr-only">Escolher arquivo</label>
        <span id="pe-img-arquivo-nome" class="text-[11px] text-slate-500 truncate min-w-0">jpg, png ou webp · até 5 MB</span>
      </div>
      <label class="block text-[11px] text-slate-500">ou por URL pública (https)
        <input id="pe-img-url" class="inp mt-1" inputmode="url" autocomplete="off" placeholder="https://…"></label>
      <div class="flex items-center gap-2">
        <label class="flex items-center gap-2 min-h-11 text-xs text-slate-300 cursor-pointer"><input type="checkbox" id="pe-img-principal" class="w-5 h-5 shrink-0">Usar como principal</label>
        <button type="button" id="pe-img-add" class="pe-img-add rounded-xl min-h-11 px-4 text-xs font-semibold ml-auto border">Adicionar foto agora</button>
      </div>
    </div>
  </div>`);
}
function peLigarFotos(row, pai) {
  const arq = $('pe-img-arquivo'), arqNome = $('pe-img-arquivo-nome');
  if (arq && arqNome) arq.addEventListener('change', () => { const f = arq.files[0]; arqNome.textContent = f ? f.name : 'jpg, png ou webp · até 5 MB'; });
  document.querySelectorAll('[data-pe-img-remover]').forEach((b) => {
    b.onclick = async () => {
      peErro('');
      const ok = await confirmarAcao({ titulo: 'Remover foto', texto: 'Esta foto some do produto no site. Não dá pra desfazer por aqui.', continuar: 'Remover', perigo: true });
      if (!ok) return;
      try {
        await peAcao({ action: 'imagem_remover', produto_id: row.produto_id, imagem_id: Number(b.dataset.peImgRemover) });
        peRecarregarFicha();
      } catch (err) { peErro(err.message); }
    };
  });
  const addBtn = $('pe-img-add');
  if (addBtn) addBtn.onclick = async () => {
    peErro('');
    const arquivo = $('pe-img-arquivo').files[0];
    const url = $('pe-img-url').value.trim();
    const principal = $('pe-img-principal').checked;
    if (!arquivo && !url) { peErro('Escolha um arquivo ou informe uma URL de imagem.'); return; }
    if (arquivo && url) { peErro('Escolha só um: arquivo OU URL, não os dois.'); return; }
    const ok = await confirmarAcao({ titulo: 'Adicionar foto', texto: `Esta foto passa a aparecer no produto${principal ? ', como a foto PRINCIPAL' : ''} assim que salvar.`, continuar: 'Adicionar' });
    if (!ok) return;
    try {
      if (arquivo) {
        const fd = new FormData();
        fd.append('imagem', arquivo); fd.append('produto_id', row.produto_id);
        fd.append('principal', principal ? '1' : ''); fd.append('csrf', window.__CSRF);
        const r = await fetch('api/produto_imagem_upload.php', { method: 'POST', body: fd });
        if (r.status === 401) { location.href = 'login.php'; return; }
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.message || j.erro || 'O upload foi recusado.');
      } else {
        await peAcao({ action: 'imagem_add', produto_id: row.produto_id, imagem_url: url, principal });
      }
      peRecarregarFicha();
    } catch (err) { peErro(err.message); }
  };
}

/* ================= "Salvar tudo" (Plano 297) ================= */

/** Lê o formulário e monta SÓ o que mudou (diff contra PE_INICIAL/os valores `_v` que
    cada campo carrega em data-pe-atual). Nada mudou -> objeto vazio (peSalvarTudo trata). */
function peLerMudancas(vars) {
  const mudancas = {};

  const nome = $('pe-nome').value.trim();
  if (nome && nome !== PE_INICIAL.nome) mudancas.nome = nome;
  const ativo = $('pe-ativo').checked;
  if (ativo !== PE_INICIAL.ativo) mudancas.ativo = ativo;

  const precos = [];
  if (PE_ABA_PRECO === 'todos') {
    const cheioTxt = $('pe-todos-cheio').value.trim();
    if (cheioTxt) {
      const cheio = Number(cheioTxt.replace(',', '.'));
      const promoTxt = $('pe-todos-promo').value.trim();
      const promo = promoTxt ? Number(promoTxt.replace(',', '.')) : null;
      vars.forEach((v) => {
        if (!v.sku) return;
        const antesCheio = v.preco_cheio != null ? Number(v.preco_cheio) : null;
        const antesPromo = v.preco_promocional != null ? Number(v.preco_promocional) : null;
        if (antesCheio === cheio && antesPromo === promo) return;
        precos.push({ produto_id: v.id, sku: v.sku, cheio, promocional: promo });
      });
    }
  } else {
    vars.forEach((v, i) => {
      const linha = document.querySelector(`[data-pe-preco-i="${i}"]`); if (!linha) return;
      const inpCheio = linha.querySelector('[data-pe-cheio]'), inpPromo = linha.querySelector('[data-pe-promo]');
      const cheioTxt = inpCheio.value.trim();
      if (!cheioTxt || cheioTxt === inpCheio.dataset.peAtual) {
        // preço cheio vazio ou igual ao atual: só entra se o PROMOCIONAL mudou sozinho
        if (inpPromo.value.trim() === (inpPromo.dataset.peAtual || '')) return;
        if (!cheioTxt) return;   // promocional sem cheio não tem pra onde ir — a validação do clique pega isso
      }
      const cheio = Number(cheioTxt.replace(',', '.'));
      const promoTxt = inpPromo.value.trim();
      const promo = promoTxt ? Number(promoTxt.replace(',', '.')) : null;
      if (cheioTxt === inpCheio.dataset.peAtual && promoTxt === (inpPromo.dataset.peAtual || '')) return;
      precos.push({ produto_id: v.id, sku: v.sku, cheio, promocional: promo });
    });
  }
  if (precos.length) mudancas.precos = precos;

  const estoques = [];
  vars.forEach((v, i) => {
    const linha = document.querySelector(`[data-pe-estoque-i="${i}"]`); if (!linha) return;
    const inp = linha.querySelector('[data-pe-balanco]');
    const novoTxt = inp.value.trim();
    if (novoTxt === '' || novoTxt === inp.dataset.peAtual) return;
    if (!v.sku) return;
    estoques.push({ sku: v.sku, balanco: Number(novoTxt) });
  });
  if (estoques.length) mudancas.estoques = estoques;

  const motivoEl = $('pe-motivo');
  if (motivoEl && motivoEl.value.trim()) mudancas.motivo = motivoEl.value.trim();

  return mudancas;
}

function peTemMudancas(mudancas) {
  return !!(mudancas.nome || mudancas.ativo !== undefined
    || (mudancas.precos && mudancas.precos.length) || (mudancas.estoques && mudancas.estoques.length));
}

/** Texto (uma linha por mudança) pra UMA confirmarAcao() só, antes do POST. */
function peResumoMudancas(mudancas, vars) {
  const linhas = [];
  if (mudancas.nome) linhas.push(`Nome: "${PE_INICIAL.nome}" → "${mudancas.nome}" (muda no site na hora)`);
  if (mudancas.ativo !== undefined) linhas.push(mudancas.ativo ? 'Ativar produto (aparece no site na hora)' : 'Desativar produto (some do site na hora)');
  (mudancas.precos || []).forEach((p) => {
    const v = vars.find((x) => x.sku === p.sku) || {};
    const antes = v.preco_cheio != null ? brl(Number(v.preco_cheio)) : '—';
    linhas.push(`Preço ${sizeLabel(v.sku ? v : { sku: p.sku })}: ${antes} → ${brl(p.cheio)}${p.promocional != null ? ` (promo ${brl(p.promocional)})` : ''} (site + Bling, na hora)`);
  });
  (mudancas.estoques || []).forEach((e) => {
    const idx = vars.findIndex((x) => x.sku === e.sku);
    const v = idx >= 0 ? vars[idx] : { sku: e.sku };
    // o "antes" mora em data-pe-atual do próprio campo (o estado já carregado,
    // achado do Planejador na bancada: faltava o estoque atual, só aparecia o "→ N").
    const linha = idx >= 0 ? document.querySelector(`[data-pe-estoque-i="${idx}"]`) : null;
    const inp = linha && linha.querySelector('[data-pe-balanco]');
    const atualTxt = inp ? inp.dataset.peAtual : '';
    const antes = atualTxt ? nf(Number(atualTxt)) : '—';
    linhas.push(`Estoque ${sizeLabel(v)}: ${antes} → ${nf(e.balanco)} un (Bling; chega ao site em minutos)`);
  });
  return linhas.join(' · ');
}

/** O preço tem 3 degraus (Plano 298: balcão do Bling → site (LI) → loja/vínculo do
    Bling, balcão SEMPRE primeiro e tudo-ou-nada) — um item com ok=false pode MESMO
    ASSIM ter deixado algo diferente (produto_lote_gravado_preco() no backend já
    devolve isso em `gravado`). Ignorar esse campo faz a tela dizer "não foi gravada"
    quando na verdade ALGO mudou — o operador não saberia. Devolve o texto certo pra
    cada combinação; item que nunca chegou a gravar nada (`gravado` ausente/null — SKU
    sem vínculo, LI fora do ar, OU o balcão foi desfeito com sucesso) continua como
    falha comum. */
function peMsgFalhaPreco(it) {
  const erro = it.erro || 'falhou';
  if (it.gravado === 'li') {
    return `mudou só no site; o balcão do Bling foi desfeito com sucesso (${erro}): site e Bling estão com preços diferentes, salve de novo para igualar`;
  }
  if (it.gravado === 'balcao') {
    return `mudou SÓ o balcão do Bling e o desfazer FALHOU — confira e corrija manualmente no Bling (${erro})`;
  }
  if (it.gravado === 'balcao+li') {
    return `mudou o balcão e o site, mas o desfazer do balcão FALHOU e a loja recusou — confira e corrija manualmente (${erro})`;
  }
  return erro;
}

/** Lista o que gravou/falhou de um resultado PARCIAL (r.itens) em #pe-lote-resultado,
    com a mensagem do servidor em cada falha — e, pro preço, o que JÁ gravou antes de
    falhar (ver peMsgFalhaPreco). */
function peMostrarResultadoParcial(itens) {
  const el = $('pe-lote-resultado'); if (!el) return;
  const rotulo = (it) => it.tipo === 'nome' ? 'Nome' : it.tipo === 'ativo' ? 'Ativo' : it.tipo === 'preco' ? `Preço ${it.alvo}` : `Estoque ${it.alvo}`;
  /* Falha PARCIAL (preço que gravou 1-2 dos 3 degraus antes de recusar) é diferente
     de falha TOTAL (nada gravou) — o título e a cor não podem tratar as duas igual;
     "não foi gravada" numa que já mudou o site seria uma mensagem falsa. */
  const ehParcial = (it) => !it.ok && it.tipo === 'preco' && !!it.gravado;
  const falhouTotal = itens.filter((it) => !it.ok && !ehParcial(it));
  const falhouParcial = itens.filter((it) => ehParcial(it));
  const gravou = itens.filter((it) => it.ok);
  const comAviso = gravou.filter((it) => it.aviso);   // Plano 304-B: gravou, mas o número relido é outro
  const ico = (ok, parcial) => ok
    ? '<svg class="w-3.5 h-3.5 shrink-0 mt-0.5 text-brand-green" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
    : parcial
      ? '<svg class="w-3.5 h-3.5 shrink-0 mt-0.5 text-brand-amber" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/></svg>'
      : '<svg class="w-3.5 h-3.5 shrink-0 mt-0.5 text-brand-red" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  const item = (it) => {
    const parcial = ehParcial(it) || (it.ok && !!it.aviso);
    const texto = it.ok
      ? (it.aviso ? `<span class="text-brand-amber">gravado — ${esc(it.aviso)}</span>` : 'gravado')
      : `<span class="${parcial ? 'text-brand-amber' : 'text-brand-red'}">${esc(parcial ? peMsgFalhaPreco(it) : (it.erro || 'falhou'))}</span>`;
    return `<li class="flex items-start gap-1.5 ${it.ok ? 'text-slate-300' : 'text-slate-200'}">${ico(it.ok && !it.aviso, parcial)}<span class="min-w-0"><b class="font-medium">${esc(rotulo(it))}</b> — ${texto}</span></li>`;
  };
  const partesTitulo = [];
  if (falhouTotal.length) partesTitulo.push(`${falhouTotal.length} ${falhouTotal.length === 1 ? 'não foi gravada' : 'não foram gravadas'}`);
  if (falhouParcial.length) partesTitulo.push(`${falhouParcial.length} ${falhouParcial.length === 1 ? 'ficou parcial' : 'ficaram parciais'}`);
  const titulo = partesTitulo.length ? `${itens.length} ${itens.length === 1 ? 'mudança' : 'mudanças'}: ${partesTitulo.join(' · ')}`
    : comAviso.length ? 'Tudo gravado — confira o estoque' : 'Tudo gravado';
  el.innerHTML = `<div class="pe-resultado rounded-xl border p-3 text-xs space-y-2" role="status">
    <p class="text-sm font-semibold text-white">${esc(titulo)}</p>
    ${falhouTotal.length ? `<ul class="space-y-1">${falhouTotal.map(item).join('')}</ul>` : ''}
    ${falhouParcial.length ? `<ul class="space-y-1 pt-1 ${falhouTotal.length ? 'border-t border-line/60' : ''}">${falhouParcial.map(item).join('')}</ul>` : ''}
    ${gravou.length ? `<ul class="space-y-1 pt-1 ${(falhouTotal.length || falhouParcial.length) ? 'border-t border-line/60' : ''}">${gravou.map(item).join('')}</ul>` : ''}
    <p class="text-[11px] text-slate-500">Os campos acima foram relidos do site e do Bling — mostram o que está gravado agora.</p>
  </div>`;
}

/** Depois de uma falha parcial: relê o preço/estoque REAL de cada variação (nunca
    mostra o número que a própria tela tinha proposto) e redesenha o corpo — o modal
    continua aberto, PE_INICIAL vira o estado FRESCO (novo baseline do próximo diff). */
async function peRecarregarValoresAtuais(row, vars) {
  await Promise.all(vars.map(async (v) => {
    if (!v.id) return;
    const j = await lojaProxy('produto_preco/' + v.id).catch(() => null);
    if (j && j.data) { v.preco_cheio = j.data.cheio; v.preco_promocional = j.data.promocional; v.preco_custo = j.data.custo; }
  }));
  const skus = vars.map((v) => v.sku).filter(Boolean);
  const estoqueBling = skus.length ? await fetch('api/produtos_estoque_bling.php?codigos=' + encodeURIComponent(skus.join(',')), { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.ok ? j.estoques : null)).catch(() => null) : null;
  await peCarregarCorpo(row, vars, estoqueBling);
}

/* Plano 298 (incidente de 24/09) — a aba "Todos os tamanhos" pode mudar N variações
   de um só golpe; a confirmação tem de GRITAR isso antes de qualquer POST, não
   misturar no meio da lista igual a uma troca de um tamanho só. Com N=1 (o caso comum,
   aba "Por tamanho"), fica exatamente como antes. */
function peAvisoVariosTamanhos(mudancas, vars) {
  const n = (mudancas.precos || []).length;
  if (n <= 1) return null;
  const tamanhos = mudancas.precos.map((p) => sizeLabel(vars.find((v) => v.sku === p.sku) || { sku: p.sku })).join(', ');
  return { n, texto: `ATENÇÃO: isto muda o preço de ${n} tamanhos (${tamanhos}) de uma vez. `, rotulo: `Mudar ${n} tamanhos` };
}

/* Plano 303 — a 1ª gravação de estoque numa estampa que ainda acompanha a camiseta base
   (formato 'E', tipo_estoque 'V') a troca para estoque PRÓPRIO no Bling — mudança que não
   se desfaz sozinha. A confirmação ganha UMA linha discreta, sem detalhe técnico (pedido do
   Loponte). tipo_estoque null (origem não lida) conta como 'V': na dúvida, avisa. Estampa
   já 'F' e produto simples não geram linha nenhuma. */
function peNotaEstoqueProprio(mudancas) {
  const vira = (mudancas.estoques || []).some((e) => {
    const o = PE_ORIGEM[e.sku];
    return !!o && o.formato === 'E' && o.tipo_estoque !== 'F';
  });
  return vira ? 'Este produto passa a ter estoque próprio (deixa de acompanhar a camiseta base).' : '';
}

/* Plano 304-B — a pessoa digita o estoque que quer VER; o servidor grava o físico com as
   peças já reservadas em pedidos em aberto por cima. Se houver reservas, a confirmação diz
   isso em UMA linha, sem jargão físico/virtual e sem sugerir baixa nos pedidos (decisão do
   Loponte, 25/09: os pedidos "Em aberto" dos donos ficam como estão). */
function peNotaReservas(reservas) {
  if (!(reservas > 0)) return '';
  return reservas === 1
    ? '1 peça está reservada em pedidos em aberto — o Bling fica com 1 a mais guardada para eles.'
    : `${nf(reservas)} peças estão reservadas em pedidos em aberto — o Bling fica com ${nf(reservas)} a mais guardadas para eles.`;
}

/* Plano 304-B — ANTES da confirmação, pede ao servidor a conta de cada estoque (dry_run:
   lê o saldo ao vivo no Bling, não grava nada) pra mostrar as reservas. Devolve o total de
   reservas, ou lança se o Bling não respondeu (a gravação recusaria do mesmo jeito: sem a
   leitura ao vivo, nada é gravado). Sem estoque mudando, nenhum POST sai. */
async function pePreviaReservas(row, mudancas) {
  if (!(mudancas.estoques && mudancas.estoques.length)) return 0;
  const r = await peAcaoLote({ action: 'lote', produto_id_pai: row.produto_id, dry_run: true,
    mudancas: { estoques: mudancas.estoques, ...(mudancas.motivo ? { motivo: mudancas.motivo } : {}) } });
  const itens = r.itens || [];
  const falhou = itens.find((it) => !it.ok);
  if (falhou) throw new Error(`Estoque ${falhou.alvo}: ${falhou.erro || 'não consegui ler o estoque atual no Bling'}`);
  return itens.reduce((acc, it) => acc + (it.conta && it.conta.reservas > 0 ? Number(it.conta.reservas) : 0), 0);
}

async function peSalvarTudo(row, vars) {
  peErro('');
  const mudancas = peLerMudancas(vars);
  if (!peTemMudancas(mudancas)) { peErro('Nada foi alterado.'); return; }
  let reservas = 0;
  peTravar(true, 'Conferindo…');
  try { reservas = await pePreviaReservas(row, mudancas); }
  catch (err) { peTravar(false); peErro(err.message); return; }
  peTravar(false);
  const resumo = peResumoMudancas(mudancas, vars);
  const aviso = peAvisoVariosTamanhos(mudancas, vars);
  const ok = await confirmarAcao({
    titulo: aviso ? `Mudar ${aviso.n} tamanhos` : 'Salvar tudo',
    texto: (aviso ? aviso.texto : '') + resumo,
    nota: [peNotaEstoqueProprio(mudancas), peNotaReservas(reservas)].filter(Boolean).join(' '),
    continuar: aviso ? aviso.rotulo : 'Salvar tudo',
    perigo: !!aviso,
  });
  if (!ok) return;
  peTravar(true);
  try {
    const r = await peAcaoLote({ action: 'lote', produto_id_pai: row.produto_id, mudancas });
    // Plano 304-B — a tabela de Produtos (304-A) lê o estoque do espelho, que o servidor
    // acabou de atualizar: a linha passa a mostrar o número novo sem esperar o sync de 6 h.
    if (mudancas.estoques && mudancas.estoques.length && typeof plAtualizarEstoques === 'function') plAtualizarEstoques();
    // Plano 304-B — gravou, mas o estoque relido é outro (entrou um pedido no meio): o
    // modal fica aberto com o aviso e o número real, igual à falha parcial.
    const avisoEstoque = (r.itens || []).some((it) => it.ok && it.aviso);
    if (r.ok && !avisoEstoque) {
      peRecarregarFicha();
    } else {
      peMostrarResultadoParcial(r.itens || []);
      peTravar(false);   // peRecarregarValoresAtuais reabre o modal já destravado
      await peRecarregarValoresAtuais(row, vars);
      return;
    }
  } catch (err) { peErro(err.message); } finally { peTravar(false); }
}

/* Liga o botão "Editar produto" de uma ficha recém-desenhada. Chamado por
   toggleProdutoParent()/toggleProdutoBling() (app-gestao.js) logo depois de montar
   det.innerHTML — o mesmo padrão direto que o resto do arquivo usa (não delegação). */
function peLigarBotaoEditar(det, row, vars, estoqueBling, reabrir) {
  const btn = det.querySelector('[data-produto-editar]');
  if (btn) btn.addEventListener('click', () => abrirEdicaoProduto(row, vars, estoqueBling, reabrir));
}
