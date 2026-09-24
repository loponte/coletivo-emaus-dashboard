/* Plano 296 (T3, FrontEnd) — layout do modal "Editar produto" (web/app-produto-editar.js):
   grade de tamanhos que cabe no celular (sem <table>, sem rolagem lateral), teclado certo
   (decimal no preço, numérico no estoque), duas zonas com destino dito (catálogo → site,
   estoque → Bling) e o estado de envio/erro POR CAMPO (peTravar/peErro). Sem jsdom (não é
   dependência do projeto e o CI não tem): carrega o arquivo REAL num node:vm com um DOM
   mínimo. Cada mutante é texto FIXO aplicado ao código atual e tem de reprovar.
   O teste de fluxo (confirmarAcao antes do fetch, corpo do POST) é o
   test-produto-editar-dom.mjs, do Programador. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../web/app-produto-editar.js', import.meta.url), 'utf8');
const gestao = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');
const mSize = gestao.match(/function sizeLabel\(o\) \{.*?\n\}\n/s);
assert.ok(mSize, 'sizeLabel sumiu de app-gestao.js');
const HELPERS = "const esc = (s) => String(s == null ? '' : s).replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]));\n"
  + "const nf = (n) => String(n); const brl = (n) => 'R$ ' + n;\n" + mSize[0];

function el(extra = {}) {
  return { textContent: '', dataset: {}, attrs: {}, disabled: false, cls: new Set(),
    setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
    classList: null, ...extra };
}
function montar(fonte) {
  const topo = el(); topo.classList = { toggle(c, on) { on ? topo.cls.add(c) : topo.cls.delete(c); } };
  const msg = el(); const outraMsg = el();
  const bloco = { querySelector: (s) => (s === '[data-pe-msg]' ? msg : null) };
  const btn = el({ textContent: 'Ajustar', closest: (s) => (s === '[data-pe-bloco]' ? bloco : null) });
  const document = {
    getElementById: (id) => (id === 'pe-modal-erro' ? topo : null),
    querySelectorAll: (s) => (s === '#produto-modal [data-pe-msg]' ? [msg, outraMsg] : s === '#produto-modal [data-pe-salvar]' ? [btn] : []),
    querySelector: () => null, addEventListener() {}, activeElement: null,
  };
  const ctx = { document, window: {}, console, $: (id) => document.getElementById(id) };
  vm.createContext(ctx);
  vm.runInContext(HELPERS + '\n' + fonte + '\n;globalThis.__setAlvo = (b) => { PE_ALVO = b; };', ctx);
  return { ctx, topo, msg, outraMsg, btn };
}

function bateria(fonte) {
  const { ctx, topo, msg, outraMsg, btn } = montar(fonte);
  const vars = [{ id: 1, sku: 'CAM-P', nome: 'Camiseta Tamanho: P' }, { id: 2, sku: 'CAM-GG', nome: 'Camiseta Tamanho: GG' }];

  // 1. grade que cabe no celular + teclado certo
  const est = ctx.peSecaoEstoque({}, vars, { 'CAM-P': { fisico: 12, virtual: 9 } });
  const pre = ctx.peSecaoPrecos({}, vars);
  for (const [nome, h] of [['estoque', est], ['preço', pre]]) {
    assert.doesNotMatch(h, /<table/, `${nome}: <table> espremia os campos a 40px em 360`);
    assert.match(h, /grid-cols-\[/, `${nome}: grade responsiva`);
    assert.equal((h.match(/data-pe-bloco/g) || []).length, vars.length, `${nome}: um bloco (com mensagem) por tamanho`);
    assert.equal((h.match(/data-pe-msg/g) || []).length, vars.length, `${nome}: espaço de mensagem por tamanho`);
  }
  assert.match(est, /data-pe-balanco[^>]*inputmode="numeric"/, 'estoque: teclado numérico');
  assert.doesNotMatch(est, /data-pe-balanco[^>]*type="number"/, 'estoque: type=number abre o teclado de pontuação no iOS');
  assert.match(pre, /data-pe-cheio[^>]*inputmode="decimal"/, 'preço: teclado decimal');
  assert.match(est, /atual 12/, 'estoque: "atual" visível no telefone');
  assert.match(pre, /sm:sr-only">Cheio \(R\$\)/, 'preço: rótulo do campo no telefone (cabeçalho só do sm para cima)');

  // 2. duas zonas com o destino dito
  assert.match(ctx.peZona('catalogo', 'Catálogo', 'vai para o site (Loja Integrada)', ''), /data-pe-zona="catalogo"[^]*vai para o site/);
  assert.match(ctx.peZona('estoque', 'Estoque', 'vai para o Bling', ''), /data-pe-zona="estoque"[^]*vai para o Bling/);

  // 3. estado por campo
  ctx.__setAlvo(btn);
  ctx.peTravar(true);
  assert.equal(btn.textContent, 'Salvando…', 'botão clicado mostra Salvando…');
  assert.equal(btn.disabled, true);
  assert.equal(msg.textContent, 'Enviando…', 'bloco do campo mostra Enviando…');
  ctx.peErro('O preço promocional tem de ser menor que o cheio.');
  assert.equal(msg.textContent, 'O preço promocional tem de ser menor que o cheio.', 'erro aparece no bloco do campo');
  assert.equal(msg.dataset.peMsg, 'erro');
  assert.equal(topo.textContent, 'O preço promocional tem de ser menor que o cheio.', '#pe-modal-erro continua com o texto (leitor de tela, teste do fluxo)');
  assert.ok(topo.cls.has('sr-only'), 'topo some visualmente quando o bloco mostra');
  assert.equal(outraMsg.textContent, '', 'outros blocos ficam limpos');
  ctx.peTravar(false);
  assert.equal(btn.textContent, 'Ajustar', 'rótulo do botão volta');
  assert.equal(msg.textContent, 'O preço promocional tem de ser menor que o cheio.', 'erro sobrevive ao destravar');
  ctx.peErro('Failed to fetch');
  assert.match(msg.textContent, /^Sem resposta do servidor/, 'erro de rede traduzido');
  ctx.peErro('');
  assert.equal(msg.textContent, '');
  assert.ok(!topo.cls.has('sr-only'), 'sem mensagem no bloco, o topo volta a ser visível');
}

bateria(src);
console.log('  ok  bateria passa no código atual');

const troca = (de, para) => { assert.equal(src.split(de).length - 1, 1, `mutante sem alvo único: ${de.slice(0, 60)}`); return src.replace(de, para); };
const mutantes = {
  'estoque volta a type=number': troca('<input data-pe-balanco class="inp tnum" type="text" inputmode="numeric" pattern="[0-9]*"', '<input data-pe-balanco class="inp tnum" type="number"'),
  'linha de estoque sem bloco': troca('<div class="border-t border-line/60 py-2.5" data-pe-bloco data-pe-estoque-i="${i}">', '<div class="border-t border-line/60 py-2.5" data-pe-estoque-i="${i}">'),
  'erro só no topo': troca("  if (m) { m.textContent = msg; m.dataset.peMsg = 'erro'; }\n", ''),
  'botão não volta ao rótulo': troca("    if (b.dataset.peRotulo) { b.textContent = b.dataset.peRotulo; delete b.dataset.peRotulo; }\n", ''),
  'destravar apaga o erro': troca("    if (m && m.dataset.peMsg === 'enviando') { m.textContent = ''; m.dataset.peMsg = ''; }", "    if (m) { m.textContent = ''; m.dataset.peMsg = ''; }"),
  'erro de rede cru': troca("  if (msg && PE_ERRO_REDE.test(msg)) msg = ", '  if (false) msg = '),
};
for (const [nome, fonte] of Object.entries(mutantes)) {
  let motivo = null;
  try { bateria(fonte); } catch (e) { motivo = String(e.message).split('\n')[0]; }
  assert.ok(motivo, `mutante "${nome}" PASSOU — o teste não pega essa regressão`);
  console.log(`  ok  mutante reprovado: ${nome} — ${motivo}`);
}
console.log('test-produto-editar-layout: TODOS OS CHECKS PASSARAM');
