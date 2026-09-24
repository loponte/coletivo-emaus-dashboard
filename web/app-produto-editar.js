/* app-produto-editar.js — Plano 296 (T2): modal "Editar produto" na ficha de Produtos.
   Carregado depois de app-gestao.js/app-pedido-detalhe.js em produtos.php. Botão só
   aparece com window.__EDICAO_PRODUTO (o portão de verdade é no servidor —
   api/produto_acoes.php — este bool só esconde o botão de quem nem deveria ver).

   Cada campo salva SOZINHO (nome, ativo, preço por tamanho, estoque por tamanho, cada
   foto): confirmarAcao() mostra o antes→depois e o que a mudança faz ANTES do POST, sem
   round-trip de dry_run — o "antes" já está na tela (ficha acabou de carregar) e o
   "depois" é o que o operador acabou de digitar. Depois de qualquer salvamento bem-
   sucedido, a ficha inteira recarrega (reabre o mesmo produto) — preço/estoque ao vivo,
   nunca um número que a própria tela editou por conta própria.

   Depende de globais de app-shared.js (esc, brl, nf, $, confirmarAcao) e app-gestao.js
   (sizeLabel, lojaProxy). Todo texto vindo da API passa por esc(). */

let PE_SALVANDO = false;
let PE_RETORNO = null;

function produtoEditarBtnHtml() {
  if (!window.__EDICAO_PRODUTO) return '';
  return '<button type="button" data-produto-editar class="glass rounded-xl min-h-11 px-4 text-xs font-medium mb-2 inline-flex items-center gap-2"><svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/></svg>Editar produto</button>';
}

/* POST em api/produto_acoes.php — funil único de escrita do modal. Nunca dry_run (o
   preview mora só no confirmarAcao(), montado no cliente antes de chamar). */
async function peAcao(body) {
  const r = await fetch('api/produto_acoes.php', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, csrf: window.__CSRF }) });
  if (r.status === 401) { location.href = 'login.php'; throw new Error('sessão expirada'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.message || j.erro || 'A operação foi recusada.');
  return j;
}

/* FrontEnd 296 (T3) — estado de envio/erro POR CAMPO. PE_ALVO é o último botão
   [data-pe-salvar] clicado (capturado no modal antes do handler rodar): o "Salvando…" e o
   erro aparecem no [data-pe-msg] do mesmo [data-pe-bloco] — no celular o topo do modal
   fica fora da tela quando o operador salva o estoque do GG. #pe-modal-erro continua
   recebendo o texto (role=alert para o leitor de tela), só fica visual-oculto quando o
   bloco mostra a mensagem. Nada disto muda o que é enviado. */
let PE_ALVO = null;
const peMsgDe = (alvo) => { const bl = alvo && alvo.closest('[data-pe-bloco]'); return bl ? bl.querySelector('[data-pe-msg]') : null; };
/* o fetch que cai na rede rejeita com o texto cru do navegador ("Failed to fetch",
   "Load failed" no Safari) — em inglês e sem dizer o que fazer. Não dá para afirmar que
   nada gravou (o pedido pode ter chegado): o texto manda conferir antes de repetir. */
const PE_ERRO_REDE = /failed to fetch|networkerror|load failed|network request failed/i;
function peErro(msg) {
  if (msg && PE_ERRO_REDE.test(msg)) msg = 'Sem resposta do servidor. Confira a conexão e reabra o produto para ver se a mudança entrou antes de tentar de novo.';
  document.querySelectorAll('#produto-modal [data-pe-msg]').forEach((m) => { m.textContent = ''; m.dataset.peMsg = ''; });
  const el = $('pe-modal-erro'); if (el) el.textContent = msg || '';
  const m = msg ? peMsgDe(PE_ALVO) : null;
  if (m) { m.textContent = msg; m.dataset.peMsg = 'erro'; }
  if (el) el.classList.toggle('sr-only', !!m);
}

function peTravar(trava) {
  PE_SALVANDO = trava;
  document.querySelectorAll('#produto-modal [data-pe-salvar]').forEach((b) => { b.disabled = trava; });
  const b = PE_ALVO; if (!b) return;
  const m = peMsgDe(b);
  if (trava) {
    b.dataset.peRotulo = b.textContent; b.textContent = 'Salvando…'; b.setAttribute('aria-busy', 'true');
    if (m) { m.textContent = 'Enviando…'; m.dataset.peMsg = 'enviando'; }
  } else {
    if (b.dataset.peRotulo) { b.textContent = b.dataset.peRotulo; delete b.dataset.peRotulo; }
    b.removeAttribute('aria-busy');
    if (m && m.dataset.peMsg === 'enviando') { m.textContent = ''; m.dataset.peMsg = ''; }
  }
}

let PE_REABRIR = null;   // função que fecha+reabre a linha do produto na listagem (varia por origem — catálogo da LI ou busca do Bling)

/* Recarrega a ficha inteira: fecha o modal e chama o `reabrir` que abrirEdicaoProduto()
   recebeu — físico/virtual e preço ao vivo, nunca um número que a própria edição
   inventou. Só é chamada depois de um salvamento COM ÊXITO — a trava de "salvando"
   (PE_SALVANDO) ainda está ligada neste instante (o `finally` do handler que chamou
   isto só desliga DEPOIS), então força-se ela para false aqui, senão
   fecharEdicaoProduto() recusa fechar (mesma ordem de salvarEdicaoPedido() em
   app-pedido-detalhe.js: desliga a trava ANTES de fechar). */
function peRecarregarFicha() {
  PE_SALVANDO = false;
  fecharEdicaoProduto();
  if (PE_REABRIR) PE_REABRIR();
}

/** row: {produto_id, nome, ...}. vars: variações (LI) já carregadas na ficha aberta.
    reabrir: fecha e reabre a linha na listagem de onde a ficha veio (o chamador sabe
    o próprio DOM — toggleProdutoParent usa `.prod-parent`, toggleProdutoBling usa
    `.prod-parent-bling`, e cada um fecha/abre do jeito certo pro seu nó). */
function abrirEdicaoProduto(row, vars, estoqueBling, reabrir) {
  fecharEdicaoProduto();
  PE_REABRIR = reabrir || null;
  PE_RETORNO = document.activeElement;
  const box = document.createElement('div');
  box.id = 'produto-modal'; box.className = 'fixed inset-0 z-[60] grid place-items-center px-3 py-4 sm:px-4 sm:py-6';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', `Editar produto ${row.nome}`);
  box.innerHTML = `<div id="produto-modal-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div data-pe-painel class="relative lg-strong rounded-2xl w-full max-w-2xl max-h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-3rem)] overflow-y-auto px-4 pb-4 sm:px-5 sm:pb-5">
      <div class="pe-topo sticky top-0 z-10 -mx-4 sm:-mx-5 px-4 sm:px-5 pt-4 pb-3 mb-1 flex items-center justify-between gap-3 border-b border-line">
        <div class="min-w-0"><h3 class="text-base font-semibold text-white">Editar produto</h3>
          <p class="text-xs text-slate-400 truncate">${esc(row.nome || '')}</p></div>
        <button type="button" id="produto-modal-fechar" class="glass rounded-xl min-h-11 px-4 shrink-0" aria-label="Fechar edição do produto">Fechar</button>
      </div>
      <p id="pe-modal-erro" class="text-sm text-brand-red empty:hidden mt-3" role="alert"></p>
      <div id="pe-corpo" class="space-y-5 mt-3"><p class="text-xs text-slate-500 py-2">Carregando dados atuais…</p></div>
    </div>`;
  document.body.appendChild(box);
  box.addEventListener('click', (e) => e.stopPropagation());
  // captura: roda ANTES do onclick do botão, então peTravar/peErro já sabem onde mostrar o estado
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-pe-salvar]'); if (b) PE_ALVO = b; }, true);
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
  peCarregarCorpo(row, vars, estoqueBling);
}

function fecharEdicaoProduto() {
  if (PE_SALVANDO) return;
  const box = $('produto-modal'); if (!box) return;
  box.remove();
  PE_ALVO = null;
  if (PE_RETORNO && PE_RETORNO.focus) PE_RETORNO.focus();
  PE_RETORNO = null;
}

/* Busca o PAI direto da LI (nome/ativo/imagens ao vivo — a listagem não carrega
   `imagens` quando o produto tem variação, ver fetchVariacoes) e desenha o corpo. */
async function peCarregarCorpo(row, vars, estoqueBling) {
  const pai = await lojaProxy('produto/' + row.produto_id).then((j) => (j && j.data) || null).catch(() => null);
  const box = $('produto-modal'); if (!box) return;   // fechado enquanto carregava
  if (!pai) { $('pe-corpo').innerHTML = '<p class="text-sm text-brand-red py-2">Não consegui ler o produto na Loja Integrada agora.</p>'; return; }
  $('pe-corpo').innerHTML = peZona('catalogo', 'Catálogo', 'vai para o site (Loja Integrada)',
      peSecaoNomeAtivo(row, pai) + peSecaoPrecos(row, vars) + peSecaoFotos(row, pai))
    + peZona('estoque', 'Estoque', 'vai para o Bling · chega ao site em alguns minutos', peSecaoEstoque(row, vars, estoqueBling));
  peLigarNomeAtivo(row, pai);
  peLigarPrecos(row, vars);
  peLigarEstoque(row, vars);
  peLigarFotos(row, pai);
  const foco = $('pe-nome'); if (foco) foco.focus();
}

/* FrontEnd 296 (T3) — duas zonas com cabeçalho próprio: o que muda o SITE na hora
   (catálogo, na LI) e o que muda o ESTOQUE (Bling, chega ao site depois). Antes eram
   quatro blocos iguais e nada dizia para onde cada salvar ia. */
function peZona(tipo, titulo, destino, corpo) {
  const cor = tipo === 'estoque' ? 'bg-brand-green' : 'bg-brand-blue';
  return `<section class="pe-zona rounded-2xl border border-line p-3 sm:p-4 space-y-4" data-pe-zona="${tipo}" aria-label="${titulo}">
    <header class="flex items-center gap-2"><span class="w-1.5 h-5 rounded-full ${cor}" aria-hidden="true"></span>
      <h4 class="text-sm font-semibold text-white">${titulo}</h4><span class="text-[11px] text-slate-500">${destino}</span></header>
    ${corpo}</section>`;
}
// espaço de mensagem do bloco (Enviando… / erro) — ver peErro/peTravar
const peMsgHtml = () => '<p data-pe-msg class="pe-msg text-xs mt-1.5 empty:hidden" role="status" aria-live="polite"></p>';
// crachá próprio (sem gesTag/C de app-gestao.js): o arquivo só depende de esc/sizeLabel
const peTamHtml = (v) => `<span class="w-11 shrink-0"><span class="inline-flex items-center justify-center min-w-8 h-7 px-2 rounded-full border border-line text-[11px] font-semibold text-slate-300">${esc(sizeLabel(v))}</span></span><span class="text-[11px] text-slate-500 truncate">${esc(v.sku || '')}</span>`;

/* ---------- nome / ativo (pai) ---------- */
function peSecaoNomeAtivo(row, pai) {
  return `<div class="space-y-3">
    <div data-pe-bloco>
      <label for="pe-nome" class="block text-xs text-slate-400 mb-1">Nome do produto</label>
      <div class="flex gap-2">
        <input id="pe-nome" class="inp flex-1 min-w-0" value="${esc(pai.nome || row.nome || '')}" maxlength="120" autocomplete="off">
        <button type="button" id="pe-nome-salvar" data-pe-salvar class="pe-btn glass rounded-xl min-h-11 px-4 text-xs font-medium shrink-0">Salvar nome</button>
      </div>${peMsgHtml()}
    </div>
    <div data-pe-bloco>
      <div class="flex items-center gap-2">
        <label class="flex items-center gap-3 flex-1 min-w-0 min-h-11 cursor-pointer">
          <input type="checkbox" id="pe-ativo" class="w-5 h-5 shrink-0" ${pai.ativo ? 'checked' : ''}>
          <span class="min-w-0"><span class="block text-sm text-slate-200">Produto ativo</span><span class="block text-[11px] text-slate-500">visível e à venda no site</span></span>
        </label>
        <button type="button" id="pe-ativo-salvar" data-pe-salvar class="pe-btn glass rounded-xl min-h-11 px-4 text-xs font-medium shrink-0">Salvar</button>
      </div>${peMsgHtml()}
    </div>
  </div>`;
}
function peLigarNomeAtivo(row, pai) {
  $('pe-nome-salvar').onclick = async () => {
    peErro('');
    const antes = pai.nome || row.nome || '', depois = $('pe-nome').value.trim();
    if (depois.length < 2) { peErro('O nome precisa ter pelo menos 2 caracteres.'); return; }
    if (depois === antes) { peErro('O nome não mudou.'); return; }
    const ok = await confirmarAcao({ titulo: 'Mudar o nome do produto',
      texto: `"${antes}" → "${depois}". O nome muda no site na hora.`, continuar: 'Salvar' });
    if (!ok) return;
    peTravar(true);
    try {
      await peAcao({ action: 'nome', produto_id: row.produto_id, nome: depois });
      peRecarregarFicha();
    } catch (err) { peErro(err.message); } finally { peTravar(false); }
  };
  $('pe-ativo-salvar').onclick = async () => {
    peErro('');
    const antes = !!pai.ativo, depois = $('pe-ativo').checked;
    if (depois === antes) { peErro('O status não mudou.'); return; }
    const ok = await confirmarAcao({ titulo: depois ? 'Ativar produto' : 'Desativar produto',
      texto: depois ? 'O produto volta a aparecer no site imediatamente.' : 'O produto some do site imediatamente — ninguém mais consegue comprá-lo.',
      continuar: depois ? 'Ativar' : 'Desativar', perigo: !depois });
    if (!ok) return;
    peTravar(true);
    try {
      await peAcao({ action: 'ativo', produto_id: row.produto_id, ativo: depois });
      peRecarregarFicha();
    } catch (err) { peErro(err.message); } finally { peTravar(false); }
  };
}

/* ---------- preço por tamanho (variação, dual-write LI+Bling — adendo T0) ---------- */
function peSecaoPrecos(row, vars) {
  /* No telefone cada tamanho é um bloco (tamanho em cima, Cheio · Promocional · Salvar
     embaixo, com rótulo em cada campo); do sm para cima vira grade com cabeçalho. Tabela
     de 4 colunas espremia os campos a 40px em 360. */
  const COLS = 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_auto]';
  const linhas = vars.map((v, i) => `<div class="border-t border-line/60 py-2.5" data-pe-bloco data-pe-preco-i="${i}">
    <div class="grid ${COLS} gap-x-2 gap-y-1.5 items-end">
      <div class="col-span-3 sm:col-span-1 flex items-center gap-2 min-w-0 sm:self-center">${peTamHtml(v)}</div>
      <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1 sm:sr-only">Cheio (R$)</span>
        <input data-pe-cheio class="inp tnum" inputmode="decimal" autocomplete="off" aria-label="Preço cheio ${esc(sizeLabel(v))}" value="${v.preco_cheio != null ? Number(v.preco_cheio).toFixed(2) : ''}"></label>
      <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1 sm:sr-only">Promocional (R$)</span>
        <input data-pe-promo class="inp tnum" inputmode="decimal" autocomplete="off" aria-label="Preço promocional ${esc(sizeLabel(v))}" placeholder="—" value="${v.preco_promocional != null ? Number(v.preco_promocional).toFixed(2) : ''}"></label>
      <button type="button" data-pe-salvar data-pe-preco-salvar="${i}" class="pe-btn glass rounded-xl min-h-11 px-4 text-xs font-medium">Salvar</button>
    </div>${peMsgHtml()}
  </div>`).join('');
  return `<div>
    <p class="text-xs font-medium text-slate-300 mb-1">Preço por tamanho</p>
    <div class="hidden sm:grid ${COLS} gap-x-2 pb-1.5 text-[11px] uppercase tracking-wide text-slate-500" aria-hidden="true">
      <span>Tamanho</span><span>Cheio (R$)</span><span>Promocional (R$)</span><span></span></div>
    ${linhas}
    <p class="text-[11px] text-slate-500 mt-1">Muda os três preços juntos: o do site (Loja Integrada), o da loja no Bling e o de balcão da loja física.</p>
  </div>`;
}
function peLigarPrecos(row, vars) {
  vars.forEach((v, i) => {
    const btn = document.querySelector(`[data-pe-preco-salvar="${i}"]`); if (!btn) return;
    btn.onclick = async () => {
      peErro('');
      const linha = document.querySelector(`[data-pe-preco-i="${i}"]`);
      const cheioTxt = linha.querySelector('[data-pe-cheio]').value.trim();
      const promoTxt = linha.querySelector('[data-pe-promo]').value.trim();
      const cheio = Number(cheioTxt.replace(',', '.'));
      if (!cheioTxt || !(cheio > 0)) { peErro('Informe o preço cheio (maior que zero).'); return; }
      if (!v.sku) { peErro('Esta variação não tem SKU — não dá pra gravar o preço.'); return; }
      const promo = promoTxt ? Number(promoTxt.replace(',', '.')) : null;
      const antes = v.preco_cheio != null ? brl(Number(v.preco_cheio)) : '—';
      const ok = await confirmarAcao({ titulo: `Mudar o preço — ${sizeLabel(v)}`,
        texto: `${antes} → ${brl(cheio)}${promo != null ? ` (promocional ${brl(promo)})` : ''}. O preço muda no site na hora e também no Bling (inclusive o preço de balcão da loja física).`,
        continuar: 'Salvar' });
      if (!ok) return;
      peTravar(true);
      try {
        const body = { action: 'preco', produto_id: v.id, sku: v.sku, cheio };
        if (promo != null) body.promocional = promo;
        await peAcao(body);
        peRecarregarFicha();
      } catch (err) { peErro(err.message); } finally { peTravar(false); }
    };
  });
}

/* ---------- estoque por tamanho (variação, BLING — balanço) ---------- */
function peSecaoEstoque(row, vars, estoqueBling) {
  const atual = (v) => {
    const e = estoqueBling && v.sku ? estoqueBling[v.sku] : null;
    return e ? nf(e.fisico) : (v._qtd != null ? nf(v._qtd) + ' (LI)' : '—');
  };
  /* Telefone: tamanho + "atual N" em cima; Novo · Motivo · Ajustar embaixo. sm+: grade
     com a coluna Atual. `inputmode=numeric` abre o teclado numérico (type=number no iOS
     abre o de pontuação); o valor continua sendo lido e validado do mesmo jeito. */
  const COLS = 'grid-cols-[5rem_minmax(0,1fr)_auto] sm:grid-cols-[10rem_4.5rem_5.5rem_minmax(0,1fr)_auto]';
  const linhas = vars.map((v, i) => `<div class="border-t border-line/60 py-2.5" data-pe-bloco data-pe-estoque-i="${i}">
    <div class="grid ${COLS} gap-x-2 gap-y-1.5 items-end">
      <div class="col-span-3 sm:col-span-1 flex items-center gap-2 min-w-0 sm:self-center">${peTamHtml(v)}<span class="sm:hidden ml-auto shrink-0 text-[11px] text-slate-400 tnum">atual ${atual(v)}</span></div>
      <div class="hidden sm:block self-center text-sm text-slate-300 tnum">${atual(v)}</div>
      <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1 sm:sr-only">Novo</span>
        <input data-pe-balanco class="inp tnum" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" aria-label="Novo estoque ${esc(sizeLabel(v))}" placeholder="N"></label>
      <label class="min-w-0"><span class="block text-[11px] text-slate-500 mb-1 sm:sr-only">Motivo</span>
        <input data-pe-motivo class="inp" maxlength="120" autocomplete="off" aria-label="Motivo do ajuste ${esc(sizeLabel(v))}" placeholder="contagem"></label>
      <button type="button" data-pe-salvar data-pe-estoque-salvar="${i}" class="pe-btn glass rounded-xl min-h-11 px-4 text-xs font-medium">Ajustar</button>
    </div>${peMsgHtml()}
  </div>`).join('');
  return `<div>
    <p class="text-xs font-medium text-slate-300 mb-1">Ajustar estoque físico por tamanho</p>
    <div class="hidden sm:grid ${COLS} gap-x-2 pb-1.5 text-[11px] uppercase tracking-wide text-slate-500" aria-hidden="true">
      <span>Tamanho</span><span>Atual</span><span>Novo</span><span>Motivo (obrigatório)</span><span></span></div>
    ${linhas}
    <p class="text-[11px] text-slate-500 mt-1">"Novo" fixa o físico no Bling (balanço). O motivo vai para o histórico do Bling.</p>
  </div>`;
}
function peLigarEstoque(row, vars) {
  vars.forEach((v, i) => {
    const btn = document.querySelector(`[data-pe-estoque-salvar="${i}"]`); if (!btn) return;
    btn.onclick = async () => {
      peErro('');
      const linha = document.querySelector(`[data-pe-estoque-i="${i}"]`);
      const balancoTxt = linha.querySelector('[data-pe-balanco]').value.trim();
      const motivo = linha.querySelector('[data-pe-motivo]').value.trim();
      const balanco = Number(balancoTxt);
      if (!balancoTxt || !Number.isInteger(balanco) || balanco < 0) { peErro('Informe o novo estoque (número inteiro, 0 ou mais).'); return; }
      if (motivo.length < 3) { peErro('Informe o motivo do ajuste (pelo menos 3 caracteres).'); return; }
      if (!v.sku) { peErro('Esta variação não tem SKU — não dá pra ajustar o estoque.'); return; }
      const ok = await confirmarAcao({ titulo: `Ajustar estoque — ${sizeLabel(v)}`,
        texto: `Fixa o estoque físico em ${nf(balanco)} un no Bling ("${motivo}"). Chega ao site em alguns minutos (virtual).`,
        continuar: 'Ajustar' });
      if (!ok) return;
      peTravar(true);
      try {
        await peAcao({ action: 'estoque', sku: v.sku, balanco, motivo });
        peRecarregarFicha();
      } catch (err) { peErro(err.message); } finally { peTravar(false); }
    };
  });
}

/* ---------- fotos (pai, LI) ---------- */
function peSecaoFotos(row, pai) {
  const imgs = pai.imagens || [];
  const lista = imgs.length ? imgs.map((im) => `<div class="relative" data-pe-img="${esc(im.id)}">
      <img src="${esc(im.pequena || im.media || '')}" alt="" class="block w-full aspect-square rounded-xl object-cover bg-ink-700/60 border border-line ${im.principal ? 'ring-2 ring-brand-blue' : ''}">
      ${im.principal ? '<span class="absolute left-1.5 bottom-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-brand-blue text-white">principal</span>' : ''}
      <button type="button" data-pe-img-remover="${esc(im.id)}" class="pe-img-remover absolute top-1 right-1 w-8 h-8 grid place-items-center rounded-full bg-black/60 text-white hover:bg-brand-red" aria-label="Remover foto">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
    </div>`).join('') : '<p class="text-xs text-slate-500 col-span-full">Sem fotos.</p>';
  return `<div data-pe-bloco>
    <p class="text-xs font-medium text-slate-300 mb-2">Fotos</p>
    <div class="grid grid-cols-3 sm:grid-cols-5 gap-2">${lista}</div>${peMsgHtml()}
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
        <button type="button" id="pe-img-add" data-pe-salvar class="pe-btn glass rounded-xl min-h-11 px-4 text-xs font-medium ml-auto">Adicionar foto</button>
      </div>
    </div>
  </div>`;
}
function peLigarFotos(row, pai) {
  const arq = $('pe-img-arquivo'), arqNome = $('pe-img-arquivo-nome');
  if (arq && arqNome) arq.addEventListener('change', () => { const f = arq.files[0]; arqNome.textContent = f ? f.name : 'jpg, png ou webp · até 5 MB'; });
  document.querySelectorAll('[data-pe-img-remover]').forEach((b) => {
    b.onclick = async () => {
      peErro('');
      const ok = await confirmarAcao({ titulo: 'Remover foto', texto: 'Esta foto some do produto no site. Não dá pra desfazer por aqui.', continuar: 'Remover', perigo: true });
      if (!ok) return;
      peTravar(true);
      try {
        await peAcao({ action: 'imagem_remover', produto_id: row.produto_id, imagem_id: Number(b.dataset.peImgRemover) });
        peRecarregarFicha();
      } catch (err) { peErro(err.message); } finally { peTravar(false); }
    };
  });
  $('pe-img-add').onclick = async () => {
    peErro('');
    const arquivo = $('pe-img-arquivo').files[0];
    const url = $('pe-img-url').value.trim();
    const principal = $('pe-img-principal').checked;
    if (!arquivo && !url) { peErro('Escolha um arquivo ou informe uma URL de imagem.'); return; }
    if (arquivo && url) { peErro('Escolha só um: arquivo OU URL, não os dois.'); return; }
    const ok = await confirmarAcao({ titulo: 'Adicionar foto', texto: `Esta foto passa a aparecer no produto${principal ? ', como a foto PRINCIPAL' : ''} assim que salvar.`, continuar: 'Adicionar' });
    if (!ok) return;
    peTravar(true);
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
    } catch (err) { peErro(err.message); } finally { peTravar(false); }
  };
}

/* Liga o botão "Editar produto" de uma ficha recém-desenhada. Chamado por
   toggleProdutoParent()/toggleProdutoBling() (app-gestao.js) logo depois de montar
   det.innerHTML — o mesmo padrão direto que o resto do arquivo usa (não delegação). */
function peLigarBotaoEditar(det, row, vars, estoqueBling, reabrir) {
  const btn = det.querySelector('[data-produto-editar]');
  if (btn) btn.addEventListener('click', () => abrirEdicaoProduto(row, vars, estoqueBling, reabrir));
}
