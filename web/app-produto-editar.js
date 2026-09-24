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
  return '<button type="button" data-produto-editar class="glass rounded-xl min-h-11 px-4 text-xs mb-2">Editar produto</button>';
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

function peErro(msg) { const el = $('pe-modal-erro'); if (el) el.textContent = msg || ''; }

function peTravar(trava) {
  PE_SALVANDO = trava;
  document.querySelectorAll('#produto-modal [data-pe-salvar]').forEach((b) => { b.disabled = trava; });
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
  box.id = 'produto-modal'; box.className = 'fixed inset-0 z-[60] grid place-items-center px-4 py-6';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', `Editar produto ${row.nome}`);
  box.innerHTML = `<div id="produto-modal-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="relative lg-strong rounded-2xl w-full max-w-2xl max-h-[calc(100dvh-3rem)] overflow-y-auto p-4 space-y-4">
      <div class="flex items-center justify-between gap-3">
        <h3 class="text-base font-semibold text-white">Editar produto</h3>
        <button type="button" id="produto-modal-fechar" class="glass rounded-xl min-h-11 px-4" aria-label="Fechar edição do produto">Fechar</button>
      </div>
      <p id="pe-modal-erro" class="text-sm text-brand-red" role="alert"></p>
      <div id="pe-corpo"><p class="text-xs text-slate-500 py-2">Carregando dados atuais…</p></div>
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
   `imagens` quando o produto tem variação, ver fetchVariacoes) e desenha o corpo. */
async function peCarregarCorpo(row, vars, estoqueBling) {
  const pai = await lojaProxy('produto/' + row.produto_id).then((j) => (j && j.data) || null).catch(() => null);
  const box = $('produto-modal'); if (!box) return;   // fechado enquanto carregava
  if (!pai) { $('pe-corpo').innerHTML = '<p class="text-sm text-brand-red py-2">Não consegui ler o produto na Loja Integrada agora.</p>'; return; }
  $('pe-corpo').innerHTML = peSecaoNomeAtivo(row, pai) + peSecaoPrecos(row, vars) + peSecaoEstoque(row, vars, estoqueBling) + peSecaoFotos(row, pai);
  peLigarNomeAtivo(row, pai);
  peLigarPrecos(row, vars);
  peLigarEstoque(row, vars);
  peLigarFotos(row, pai);
  const foco = $('pe-nome'); if (foco) foco.focus();
}

/* ---------- nome / ativo (pai) ---------- */
function peSecaoNomeAtivo(row, pai) {
  return `<div class="space-y-2 border-b border-line pb-3">
    <label class="block text-xs text-slate-400">Nome do produto<br>
      <input id="pe-nome" class="inp" value="${esc(pai.nome || row.nome || '')}" maxlength="120">
    </label>
    <div class="flex flex-wrap items-center gap-2">
      <button type="button" id="pe-nome-salvar" data-pe-salvar class="glass rounded-xl min-h-11 px-4 text-xs">Salvar nome</button>
      <label class="flex items-center gap-2 text-xs text-slate-300 ml-auto">
        <input type="checkbox" id="pe-ativo" ${pai.ativo ? 'checked' : ''}> Produto ativo (visível no site)
      </label>
      <button type="button" id="pe-ativo-salvar" data-pe-salvar class="glass rounded-xl min-h-11 px-4 text-xs">Salvar</button>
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
  const linhas = vars.map((v, i) => `<tr class="border-t border-line/60" data-pe-preco-i="${i}">
    <td class="py-1.5 pr-2 text-xs text-slate-300">${esc(sizeLabel(v))}<span class="block text-[10px] text-slate-500">${esc(v.sku || '')}</span></td>
    <td class="py-1.5 pr-2"><input data-pe-cheio class="inp" inputmode="decimal" value="${v.preco_cheio != null ? Number(v.preco_cheio).toFixed(2) : ''}"></td>
    <td class="py-1.5 pr-2"><input data-pe-promo class="inp" inputmode="decimal" placeholder="—" value="${v.preco_promocional != null ? Number(v.preco_promocional).toFixed(2) : ''}"></td>
    <td class="py-1.5"><button type="button" data-pe-salvar data-pe-preco-salvar="${i}" class="glass rounded-xl min-h-11 px-3 text-xs">Salvar</button></td>
  </tr>`).join('');
  return `<div class="space-y-1 border-b border-line pb-3">
    <p class="text-xs text-slate-400">Preço por tamanho</p>
    <div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-1 pr-2 font-medium">Tamanho</th><th class="pb-1 pr-2 font-medium">Cheio (R$)</th><th class="pb-1 pr-2 font-medium">Promocional (R$)</th><th></th></tr></thead>
      <tbody>${linhas}</tbody></table></div>
    <p class="text-[11px] text-slate-500">Grava a Loja Integrada (site) e o vínculo da loja no Bling — os dois ficam iguais na hora.</p>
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
        texto: `${antes} → ${brl(cheio)}${promo != null ? ` (promocional ${brl(promo)})` : ''}. O preço muda no site na hora.`,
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
  const linhas = vars.map((v, i) => `<tr class="border-t border-line/60" data-pe-estoque-i="${i}">
    <td class="py-1.5 pr-2 text-xs text-slate-300">${esc(sizeLabel(v))}<span class="block text-[10px] text-slate-500">${esc(v.sku || '')}</span></td>
    <td class="py-1.5 pr-2 text-xs text-slate-400 tnum">${atual(v)}</td>
    <td class="py-1.5 pr-2"><input data-pe-balanco class="inp" type="number" min="0" step="1" placeholder="novo estoque"></td>
    <td class="py-1.5 pr-2"><input data-pe-motivo class="inp" maxlength="120" placeholder="motivo (obrigatório)"></td>
    <td class="py-1.5"><button type="button" data-pe-salvar data-pe-estoque-salvar="${i}" class="glass rounded-xl min-h-11 px-3 text-xs">Ajustar</button></td>
  </tr>`).join('');
  return `<div class="space-y-1 border-b border-line pb-3">
    <p class="text-xs text-slate-400">Ajustar estoque por tamanho (Bling)</p>
    <div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-1 pr-2 font-medium">Tamanho</th><th class="pb-1 pr-2 font-medium">Atual</th><th class="pb-1 pr-2 font-medium">Novo</th><th class="pb-1 pr-2 font-medium">Motivo</th><th></th></tr></thead>
      <tbody>${linhas}</tbody></table></div>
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
  const lista = imgs.length ? imgs.map((im) => `<div class="relative shrink-0" data-pe-img="${esc(im.id)}">
      <img src="${esc(im.pequena || im.media || '')}" alt="" class="w-16 h-16 rounded-lg object-cover bg-ink-700/60 border border-line ${im.principal ? 'ring-2 ring-brand-blue' : ''}">
      ${im.principal ? '<span class="absolute -top-1 -left-1 text-[9px] px-1 rounded bg-brand-blue text-white">principal</span>' : ''}
      <button type="button" data-pe-img-remover="${esc(im.id)}" class="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-brand-red text-white text-[11px] leading-none" aria-label="Remover foto">×</button>
    </div>`).join('') : '<p class="text-xs text-slate-500">Sem fotos.</p>';
  return `<div class="space-y-2">
    <p class="text-xs text-slate-400">Fotos</p>
    <div class="flex flex-wrap gap-2">${lista}</div>
    <div class="flex flex-wrap items-end gap-2">
      <label class="text-xs text-slate-400">Adicionar por arquivo<br><input id="pe-img-arquivo" type="file" accept="image/jpeg,image/png,image/webp" class="text-xs"></label>
      <label class="text-xs text-slate-400 flex-1 min-w-[200px]">ou por URL pública (https)<br><input id="pe-img-url" class="inp" placeholder="https://…"></label>
      <label class="flex items-center gap-1 text-xs text-slate-300"><input type="checkbox" id="pe-img-principal">principal</label>
      <button type="button" id="pe-img-add" data-pe-salvar class="glass rounded-xl min-h-11 px-4 text-xs">Adicionar</button>
    </div>
  </div>`;
}
function peLigarFotos(row, pai) {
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
