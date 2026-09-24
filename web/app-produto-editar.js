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
let PE_ABA_PRECO = 'todos';   // 'todos' | 'tamanho'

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

function peTravar(trava) {
  PE_SALVANDO = trava;
  const b = $('pe-salvar-tudo');
  if (!b) return;
  b.disabled = trava;
  if (trava) { b.dataset.peRotulo = b.textContent; b.textContent = 'Salvando…'; b.setAttribute('aria-busy', 'true'); }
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
  PE_ABA_PRECO = 'todos';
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
      <div class="px-4 sm:px-5 overflow-y-auto flex-1 min-h-0">
        <p id="pe-modal-erro" class="text-sm text-brand-red empty:hidden mt-3" role="alert"></p>
        <div id="pe-lote-resultado" class="text-sm space-y-0.5 empty:hidden mt-3"></div>
        <div id="pe-corpo" class="space-y-5 mt-3 pb-4"><p class="text-xs text-slate-500 py-2">Carregando dados atuais…</p></div>
      </div>
      <div class="pe-rodape px-4 sm:px-5 py-3 border-t border-line shrink-0">
        <button type="button" id="pe-salvar-tudo" data-pe-salvar class="w-full bg-brand-blue text-white rounded-xl min-h-11 px-5 text-sm font-semibold disabled:opacity-50">Salvar tudo</button>
      </div>
    </div>`;
  document.body.appendChild(box);
  box.addEventListener('click', (e) => e.stopPropagation());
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
  $('pe-corpo').innerHTML = peZona('catalogo', 'Catálogo', 'vai para o site (Loja Integrada)',
      peSecaoNomeAtivo(pai) + peSecaoPrecosAbas(vars))
    + peZona('estoque', 'Estoque', 'vai para o Bling · chega ao site em alguns minutos', peSecaoEstoque(vars, estoqueBling))
    + peSecaoFotos(row, pai);
  peLigarPrecosAbas();
  peLigarFotos(row, pai);
  const foco = $('pe-nome'); if (foco) foco.focus();
}

/* Duas zonas com cabeçalho próprio: o que muda o SITE na hora (catálogo, na LI) e o
   que muda o ESTOQUE (Bling, chega ao site depois). */
function peZona(tipo, titulo, destino, corpo) {
  const cor = tipo === 'estoque' ? 'bg-brand-green' : 'bg-brand-blue';
  return `<section class="pe-zona rounded-2xl border border-line p-3 sm:p-4 space-y-4" data-pe-zona="${tipo}" aria-label="${titulo}">
    <header class="flex items-center gap-2"><span class="w-1.5 h-5 rounded-full ${cor}" aria-hidden="true"></span>
      <h4 class="text-sm font-semibold text-white">${titulo}</h4><span class="text-[11px] text-slate-500">${destino}</span></header>
    ${corpo}</section>`;
}
const peTamHtml = (v) => `<span class="w-11 shrink-0"><span class="inline-flex items-center justify-center min-w-8 h-7 px-2 rounded-full border border-line text-[11px] font-semibold text-slate-300">${esc(sizeLabel(v))}</span></span><span class="text-[11px] text-slate-500 truncate">${esc(v.sku || '')}</span>`;

/* ---------- nome / ativo (pai) — sem botão próprio, entra no "Salvar tudo" ---------- */
function peSecaoNomeAtivo(pai) {
  return `<div class="space-y-3">
    <div>
      <label for="pe-nome" class="block text-xs text-slate-400 mb-1">Nome do produto</label>
      <input id="pe-nome" class="inp" value="${esc(pai.nome || '')}" maxlength="120" autocomplete="off">
    </div>
    <label class="flex items-center gap-3 min-h-11 cursor-pointer">
      <input type="checkbox" id="pe-ativo" class="w-5 h-5 shrink-0" ${pai.ativo ? 'checked' : ''}>
      <span class="min-w-0"><span class="block text-sm text-slate-200">Produto ativo</span><span class="block text-[11px] text-slate-500">visível e à venda no site</span></span>
    </label>
  </div>`;
}

/* ---------- preço em ABAS (Plano 297): "Todos os tamanhos" (um valor pra todas as
   variações) e "Por tamanho" (ajuste individual, sem botão — como o resto, entra no
   "Salvar tudo"). A aba ATIVA no momento de salvar é a que vale. ---------- */
function peSecaoPrecosAbas(vars) {
  const abaBtn = (aba, label) => `<button type="button" data-pe-preco-aba="${aba}" class="pe-tab min-h-11 px-3 text-xs font-medium rounded-lg ${PE_ABA_PRECO === aba ? 'bg-brand-blue text-white' : 'text-slate-400'}">${label}</button>`;
  return `<div>
    <div class="flex items-center justify-between gap-2 mb-2">
      <p class="text-xs font-medium text-slate-300">Preço</p>
      <div class="flex gap-1" role="tablist" aria-label="Aba de preço">${abaBtn('todos', 'Todos os tamanhos')}${abaBtn('tamanho', 'Por tamanho')}</div>
    </div>
    <div data-pe-aba-painel="todos" ${PE_ABA_PRECO === 'todos' ? '' : 'hidden'}>${peAbaTodosHtml()}</div>
    <div data-pe-aba-painel="tamanho" ${PE_ABA_PRECO === 'tamanho' ? '' : 'hidden'}>${peAbaPorTamanhoHtml(vars)}</div>
    <p class="text-[11px] text-slate-500 mt-1">Muda os três preços juntos: o do site (Loja Integrada), o da loja no Bling e o de balcão da loja física.</p>
  </div>`;
}
function peAbaTodosHtml() {
  return `<div class="grid grid-cols-2 gap-2">
    <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1">Cheio (R$) — todos os tamanhos</span>
      <input id="pe-todos-cheio" class="inp tnum" inputmode="decimal" autocomplete="off" placeholder="—"></label>
    <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1">Promocional (R$) — todos</span>
      <input id="pe-todos-promo" class="inp tnum" inputmode="decimal" autocomplete="off" placeholder="—"></label>
  </div>`;
}
function peAbaPorTamanhoHtml(vars) {
  const COLS = 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)]';
  const linhas = vars.map((v, i) => `<div class="border-t border-line/60 py-2.5" data-pe-preco-i="${i}" data-pe-sku="${esc(v.sku || '')}">
    <div class="grid ${COLS} gap-x-2 gap-y-1.5 items-end">
      <div class="col-span-2 sm:col-span-1 flex items-center gap-2 min-w-0 sm:self-center">${peTamHtml(v)}</div>
      <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1 sm:sr-only">Cheio (R$)</span>
        <input data-pe-cheio class="inp tnum" inputmode="decimal" autocomplete="off" aria-label="Preço cheio ${esc(sizeLabel(v))}"
          data-pe-atual="${v.preco_cheio != null ? Number(v.preco_cheio).toFixed(2) : ''}"
          value="${v.preco_cheio != null ? Number(v.preco_cheio).toFixed(2) : ''}"></label>
      <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1 sm:sr-only">Promocional (R$)</span>
        <input data-pe-promo class="inp tnum" inputmode="decimal" autocomplete="off" aria-label="Preço promocional ${esc(sizeLabel(v))}" placeholder="—"
          data-pe-atual="${v.preco_promocional != null ? Number(v.preco_promocional).toFixed(2) : ''}"
          value="${v.preco_promocional != null ? Number(v.preco_promocional).toFixed(2) : ''}"></label>
    </div>
  </div>`).join('');
  return `<div class="hidden sm:grid ${COLS} gap-x-2 pb-1.5 text-[11px] uppercase tracking-wide text-slate-500" aria-hidden="true">
      <span>Tamanho</span><span>Cheio (R$)</span><span>Promocional (R$)</span></div>${linhas}`;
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
      });
      document.querySelectorAll('[data-pe-aba-painel]').forEach((p) => { p.hidden = p.dataset.peAbaPainel !== alvo; });
    };
  });
}

/* ---------- estoque inline (variação, BLING): o campo JÁ mostra o valor atual —
   editar o número É o ajuste, sem coluna "Novo". Motivo é UM campo só, opcional, pro
   lote inteiro. ---------- */
function peEstoqueAtualNumero(v, estoqueBling) {
  const e = estoqueBling && v.sku ? estoqueBling[v.sku] : null;
  if (e && e.fisico != null) return Number(e.fisico);
  return v._qtd != null ? Number(v._qtd) : null;
}
function peSecaoEstoque(vars, estoqueBling) {
  const COLS = 'grid-cols-[minmax(0,1fr)]  sm:grid-cols-[10rem_minmax(0,1fr)]';
  const linhas = vars.map((v, i) => {
    const atual = peEstoqueAtualNumero(v, estoqueBling);
    const atualTxt = atual != null ? String(atual) : '';
    return `<div class="border-t border-line/60 py-2.5" data-pe-bloco data-pe-estoque-i="${i}" data-pe-sku="${esc(v.sku || '')}">
      <div class="grid ${COLS} gap-x-2 gap-y-1.5 items-end">
        <div class="flex items-center gap-2 min-w-0 sm:self-center">${peTamHtml(v)}</div>
        <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1 sm:sr-only">Estoque físico</span>
          <input data-pe-balanco class="inp tnum" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off"
            aria-label="Estoque físico ${esc(sizeLabel(v))}" data-pe-atual="${atualTxt}" value="${atualTxt}" placeholder="${atual == null ? '—' : ''}"></label>
      </div>
    </div>`;
  }).join('');
  return `<div>
    <p class="text-xs font-medium text-slate-300 mb-1">Estoque físico por tamanho</p>
    <div class="hidden sm:grid ${COLS} gap-x-2 pb-1.5 text-[11px] uppercase tracking-wide text-slate-500" aria-hidden="true">
      <span>Tamanho</span><span>Estoque físico</span></div>
    ${linhas}
    <label class="block mt-3"><span class="block text-[11px] text-slate-500 mb-1">Motivo do ajuste (opcional)</span>
      <input id="pe-motivo" class="inp" maxlength="120" autocomplete="off" placeholder="ex.: contagem física — em branco vira &quot;ajuste pelo painel&quot;"></label>
    <p class="text-[11px] text-slate-500 mt-1">Muda o físico no Bling (balanço). Chega ao site (virtual) em alguns minutos.</p>
  </div>`;
}

/* ---------- fotos (pai, LI) — ação IMEDIATA, própria, fora do lote ---------- */
function peSecaoFotos(row, pai) {
  const imgs = pai.imagens || [];
  const lista = imgs.length ? imgs.map((im) => `<div class="relative" data-pe-img="${esc(im.id)}">
      <img src="${esc(im.pequena || im.media || '')}" alt="" class="block w-full aspect-square rounded-xl object-cover bg-ink-700/60 border border-line ${im.principal ? 'ring-2 ring-brand-blue' : ''}">
      ${im.principal ? '<span class="absolute left-1.5 bottom-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-brand-blue text-white">principal</span>' : ''}
      <button type="button" data-pe-img-remover="${esc(im.id)}" class="pe-img-remover absolute top-1 right-1 w-8 h-8 grid place-items-center rounded-full bg-black/60 text-white hover:bg-brand-red" aria-label="Remover foto">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
    </div>`).join('') : '<p class="text-xs text-slate-500 col-span-full">Sem fotos.</p>';
  return peZona('fotos', 'Fotos', 'salva na hora — não entra no "Salvar tudo"', `<div data-pe-bloco>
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
        <button type="button" id="pe-img-add" class="glass rounded-xl min-h-11 px-4 text-xs font-medium ml-auto">Adicionar foto</button>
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
    linhas.push(`Estoque ${esc(e.sku)}: → ${nf(e.balanco)} un (Bling; chega ao site em minutos)`);
  });
  return linhas.join(' · ');
}

/** Lista o que gravou/falhou de um resultado PARCIAL (r.itens) em #pe-lote-resultado,
    com a mensagem do servidor em cada falha. */
function peMostrarResultadoParcial(itens) {
  const el = $('pe-lote-resultado'); if (!el) return;
  const rotulo = (it) => it.tipo === 'nome' ? 'Nome' : it.tipo === 'ativo' ? 'Ativo' : it.tipo === 'preco' ? `Preço ${it.alvo}` : `Estoque ${it.alvo}`;
  el.innerHTML = itens.map((it) => `<p class="${it.ok ? 'text-brand-green' : 'text-brand-red'}">${it.ok ? '✓' : '✗'} ${esc(rotulo(it))}${it.ok ? ' — gravado' : ` — ${esc(it.erro || 'falhou')}`}</p>`).join('');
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

async function peSalvarTudo(row, vars) {
  peErro('');
  const mudancas = peLerMudancas(vars);
  if (!peTemMudancas(mudancas)) { peErro('Nada foi alterado.'); return; }
  const resumo = peResumoMudancas(mudancas, vars);
  const ok = await confirmarAcao({ titulo: 'Salvar tudo', texto: resumo, continuar: 'Salvar tudo' });
  if (!ok) return;
  peTravar(true);
  try {
    const r = await peAcaoLote({ action: 'lote', produto_id_pai: row.produto_id, mudancas });
    if (r.ok) {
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
