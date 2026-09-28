/* Plano 297 (T3, FrontEnd) — layout do modal "Editar produto" (web/app-produto-editar.js).
   Guarda o que o Loponte pediu e o que a bancada mediu:
     - UM botão de salvar só ("Salvar tudo"), no rodapé;
     - cabeçalho e rodapé FIXOS, só o corpo rola: o card é flex-col + overflow-hidden com
       max-h em dvh, e o overflow-y mora no corpo ([data-pe-rolagem]) — nunca no card (era o
       296: a barra rolava o card inteiro);
     - a página de trás não rola com o modal aberto (html.pe-modal-aberto) — a barra dela
       aparecia na borda da tela, "vazando" fora do card;
     - mensagem e resultado de falha parcial NO RODAPÉ (no topo do corpo, ficavam fora da
       tela de quem acabou de salvar), com as falhas primeiro;
     - estoque inline com o físico atual no campo, "era N" e abas de preço com papel de aba.
   Sem jsdom (o CI não tem): carrega o arquivo REAL num node:vm com um DOM mínimo que só
   captura o HTML. Cada mutante é texto FIXO aplicado ao código atual e tem de reprovar.
   O fluxo (diff, confirmação antes do fetch, lote) é o test-produto-editar-dom.mjs. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../web/app-produto-editar.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../web/theme.css', import.meta.url), 'utf8');
const gestao = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');
const mSize = gestao.match(/function sizeLabel\(o\) \{.*?\n\}\n/s);
assert.ok(mSize, 'sizeLabel sumiu de app-gestao.js');
const HELPERS = "const esc = (s) => String(s == null ? '' : s).replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]));\n"
  + "const nf = (n) => String(n); const brl = (n) => 'R$ ' + n;\n" + mSize[0];

function montar(fonte) {
  const classesHtml = new Set();
  const stub = () => ({ innerHTML: '', textContent: '', onclick: null, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, focus() {} });
  const elementos = {};
  let caixa = null;
  const document = {
    documentElement: { classList: { add: (c) => classesHtml.add(c), remove: (c) => classesHtml.delete(c) } },
    activeElement: null,
    createElement: () => (caixa = { ...stub(), id: '', className: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() { caixa.removido = true; } }),
    body: { appendChild() {} },
    getElementById: (id) => (id === 'produto-modal' ? (caixa && !caixa.removido ? caixa : null) : (elementos[id] ||= stub())),
    querySelector: () => null, querySelectorAll: () => [],
  };
  const ctx = { document, window: {}, console, lojaProxy: async () => null, confirmarAcao: async () => false, fetch: async () => ({}) };
  ctx.$ = (id) => document.getElementById(id);
  vm.createContext(ctx);
  vm.runInContext(HELPERS + '\n' + fonte, ctx);
  ctx.abrirEdicaoProduto({ produto_id: '9001', nome: 'Camiseta' }, [], null, null);
  return { ctx, html: caixa.innerHTML, classesHtml, fechar: () => ctx.fecharEdicaoProduto() };
}
const trecho = (html, marca) => { const i = html.indexOf(marca); assert.ok(i >= 0, `não achei ${marca}`); return html.slice(i, html.indexOf('>', i) + 1); };

function bateria(fonte, folha) {
  const { ctx, html, classesHtml, fechar } = montar(fonte);

  // 1. um botão de salvar só, e ele mora no rodapé
  assert.equal((html.match(/data-pe-salvar/g) || []).length, 1, 'um único botão de salvar ("Salvar tudo")');
  const iRod = html.indexOf('data-pe-rodape'), iRola = html.indexOf('data-pe-rolagem');
  assert.ok(iRod > 0 && html.indexOf('id="pe-salvar-tudo"') > iRod, 'o "Salvar tudo" fica no rodapé');

  // 2. card: flex-col + overflow-hidden + max-h em dvh; SEM overflow-y no card
  const painel = trecho(html, 'data-pe-painel');
  assert.match(painel, /\bflex flex-col\b/, 'card é coluna flex (topo | corpo | rodapé)');
  assert.match(painel, /\boverflow-hidden\b/, 'card não rola (a barra ficava por cima da borda do card)');
  assert.match(painel, /max-h-\[calc\(100dvh/, 'altura limitada pela tela real (dvh)');
  assert.doesNotMatch(painel, /overflow-y-auto|overflow-auto/, 'overflow no CARD: a barra vazava fora do card');

  // 3. só o corpo rola; topo e rodapé fixos (shrink-0), rodapé DEPOIS do corpo
  const corpo = trecho(html, 'data-pe-rolagem');
  assert.match(corpo, /\boverflow-y-auto\b/, 'o corpo tem rolagem própria');
  assert.match(corpo, /\bflex-1\b/); assert.match(corpo, /\bmin-h-0\b/, 'min-h-0: sem ele o corpo cresce e empurra o rodapé para fora');
  assert.match(trecho(html, 'pe-topo'), /\bshrink-0\b/, 'topo fixo');
  assert.match(trecho(html, 'data-pe-rodape'), /\bshrink-0\b/, 'rodapé fixo');
  assert.ok(iRola > 0 && iRod > iRola, 'rodapé vem depois do corpo');

  // 4. mensagem e resultado no rodapé, fora da área que rola
  assert.ok(html.indexOf('id="pe-modal-erro"') > iRod && html.indexOf('id="pe-lote-resultado"') > iRod, 'erro e resultado parcial no rodapé');

  // 5. página de trás travada enquanto o modal está aberto (classe + regra CSS)
  assert.ok(classesHtml.has('pe-modal-aberto'), 'abrir trava a página de trás');
  fechar();
  assert.ok(!classesHtml.has('pe-modal-aberto'), 'fechar destrava');
  assert.match(folha, /html\.pe-modal-aberto, html\.pe-modal-aberto body \{ overflow: hidden; \}/, 'regra que trava a rolagem de fundo');

  // 6. estoque inline e abas
  const est = ctx.peSecaoEstoque([{ sku: 'X-P', nome: 'X Tamanho: P' }], { 'X-P': { fisico: 12, virtual: 9 } });
  // Plano 304-B (número único): o campo é o "Estoque" = o virtual (9), nunca o físico (12)
  assert.match(est, /data-pe-balanco[^>]*data-pe-atual="9" value="9"/, 'o campo já mostra o estoque atual (virtual)');
  assert.match(est, /class="pe-era[^"]*"[^>]*>era 9</, 'marca "era N" para quando mudar');
  assert.doesNotMatch(est, /Físico|físico/, 'sem a palavra físico no modal');
  assert.match(est, /Motivo do ajuste <span[^>]*>\(opcional\)/, 'motivo opcional');
  const precos = ctx.peSecaoPrecosAbas([{ sku: 'X-P', nome: 'X Tamanho: P' }]);
  assert.equal((precos.match(/role="tab"/g) || []).length, 2, 'duas abas com papel de aba');
  // Aqui peSecaoPrecosAbas roda SEM abrirEdicaoProduto, então vale o valor da declaração
  // de PE_ABA_PRECO ('tamanho'). A aba padrão POR PRODUTO (Plano 301: "Todos" quando os
  // preços batem, "Por tamanho" quando diferem) é coberta no test-produto-editar-dom.mjs (10a-c);
  // este teste só confere que a aba ativa vem marcada e com 44px.
  assert.match(precos, /role="tab"[^>]*aria-selected="true"[^>]*data-pe-preco-aba="tamanho"[^>]*min-h-11/, 'aba ativa marcada e com 44px');
  assert.match(ctx.peSecaoFotos({ produto_id: 1 }, { imagens: [] }), /data-pe-zona="fotos"[^]*grava na hora/, 'fotos: zona própria que diz que grava na hora');

  // 7. resultado parcial: falhas primeiro, e cada falha com a mensagem do servidor
  ctx.document.getElementById('pe-lote-resultado').innerHTML = '';
  ctx.peMostrarResultadoParcial([{ tipo: 'nome', alvo: '1', ok: true }, { tipo: 'preco', alvo: 'X-M', ok: false, erro: 'O Bling recusou.' }]);
  const res = ctx.document.getElementById('pe-lote-resultado').innerHTML;
  // Plano 297 (revisão do Planejador, 24/09) — o título passou a distinguir falha
  // TOTAL de falha PARCIAL de preço (gravado='li'/'li+vinculo' apesar de ok:false);
  // o texto mudou de forma, mas ainda conta "2 mudanças" e "1 não foi gravada".
  assert.match(res, /2 mudanças.*1 não foi gravada/, 'título conta as falhas');
  assert.ok(res.indexOf('O Bling recusou.') < res.indexOf('Nome</b> — gravado'), 'falha antes do que gravou');
}

bateria(src, css);
console.log('  ok  bateria passa no código atual');

const troca = (alvo, de, para) => { assert.equal(alvo.split(de).length - 1, 1, `mutante sem alvo único: ${de.slice(0, 70)}`); return alvo.replace(de, para); };
const mutantes = {
  'card volta a rolar (296)': [troca(src, 'sm:max-h-[calc(100dvh-3rem)] flex flex-col overflow-hidden', 'sm:max-h-[calc(100dvh-3rem)] overflow-y-auto'), css],
  'corpo sem min-h-0': [troca(src, 'overflow-y-auto overscroll-contain flex-1 min-h-0', 'overflow-y-auto overscroll-contain flex-1'), css],
  'rodapé encolhe': [troca(src, 'pt-2.5 pb-3 border-t border-line shrink-0 space-y-2', 'pt-2.5 pb-3 border-t border-line space-y-2'), css],
  'segundo botão de salvar': [troca(src, '<span id="pe-contador"', '<button type="button" data-pe-salvar>Salvar nome</button><span id="pe-contador"'), css],
  'página de trás solta': [troca(src, "  document.documentElement.classList.add('pe-modal-aberto');\n", ''), css],
  'regra de trava some do CSS': [src, troca(css, 'html.pe-modal-aberto, html.pe-modal-aberto body { overflow: hidden; }', '')],
  'resultado volta para o topo do corpo': [troca(troca(src, '<div id="pe-lote-resultado" class="empty:hidden max-h-[30dvh] overflow-y-auto"></div>\n', ''),
    '<div id="pe-corpo" class="space-y-5 mt-3 pb-4">', '<div id="pe-lote-resultado"></div><div id="pe-corpo" class="space-y-5 mt-3 pb-4">'), css],
  'estoque sem o valor atual no campo': [troca(src, 'data-pe-atual="${atualTxt}" value="${atualTxt}"', 'data-pe-atual="${atualTxt}" value=""'), css],
  'campo volta a mostrar o físico (304-B)': [troca(src, 'if (e && e.virtual != null) return Number(e.virtual);', 'if (e && e.fisico != null) return Number(e.fisico);'), css],
  'cabeçalho volta a dizer Físico (304-B)': [troca(src, '<span>Tamanho</span><span class="text-right">Estoque</span>', '<span>Tamanho</span><span class="text-right">Físico</span>'), css],
};
for (const [nome, [fonte, folha]] of Object.entries(mutantes)) {
  let motivo = null;
  try { bateria(fonte, folha); } catch (e) { motivo = String(e.message).split('\n')[0]; }
  assert.ok(motivo, `mutante "${nome}" PASSOU — o teste não pega essa regressão`);
  console.log(`  ok  mutante reprovado: ${nome} — ${motivo}`);
}
console.log('test-produto-editar-layout: TODOS OS CHECKS PASSARAM');
