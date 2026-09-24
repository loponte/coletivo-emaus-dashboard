/* Plano 293 — o cabeçalho ordenável PARECE clicável, em todas as tabelas ordenáveis.
   Sem navegador e sem npm: carrega web/app-shared.js de verdade num node:vm e confere
   sortableTh()/bindSort()/dicaOrdenarHtml(), a cobertura nas telas, o CSS do alvo de
   44px e o hambúrguer centrado. Depois roda a MESMA bateria contra mutantes (o
   app-shared.js da main e sete regressões pontuais): cada um tem de reprovar — é isso
   que separa este teste de um espelho da implementação. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const RAIZ = new URL('..', import.meta.url).pathname;
const ler = (p) => fs.readFileSync(RAIZ + p, 'utf8');

function carregaShared(src) {
  const document = {
    documentElement: { classList: { contains: () => false } },
    addEventListener() {}, removeEventListener() {}, getElementById: () => null,
    querySelector: () => null, querySelectorAll: () => [],
  };
  const ctx = { document, console, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx;
}

/* `tabela`: a <table> do th; `tabela.parentElement.closest('table')` é a de fora quando ela
   está aninhada (histórico do cliente dentro da linha de Clientes). */
function fakeTabela(externa = null) {
  return { parentElement: { closest: (s) => (s === 'table' ? externa : null) } };
}
function fakeTh(key, tabela = fakeTabela()) {
  const ouvintes = {};
  return {
    dataset: { sort: key }, ouvintes, closest: (s) => (s === 'table' ? tabela : null),
    addEventListener(tipo, fn) { (ouvintes[tipo] ||= []).push(fn); },
    clicar() {
      let parou = false;
      (ouvintes.click || []).forEach((fn) => fn({ stopPropagation() { parou = true; }, preventDefault() {} }));
      return parou;
    },
  };
}

function bateria({ shared, arquivos, css, shell }) {
  const g = carregaShared(shared);
  assert.equal(typeof g.dicaOrdenarHtml, 'function', 'dicaOrdenarHtml existe');

  // 1. coluna ordenável parada: ícone neutro, clique num <button>, sem aria-sort
  const neutro = g.sortableTh('Total gasto', 'total_gasto', { key: null, dir: -1 });
  assert.match(neutro, /<th [^>]*data-sort="total_gasto"/, 'th leva data-sort');
  assert.match(neutro, /<button type="button" class="th-sort-btn"/, 'clique mora num <button>');
  assert.match(neutro, /data-ordem="neutro"/, 'ícone ⇅ também na coluna NÃO ativa');
  assert.doesNotMatch(neutro, /aria-sort/, 'coluna parada não declara aria-sort');
  assert.doesNotMatch(neutro, /<th[^>]*role="button"/, 'role=button no <th> apagaria o aria-sort');
  assert.doesNotMatch(neutro, /<th[^>]*tabindex/, 'o foco é do <button>, não do <th>');

  // 2. coluna ativa: ↓ / ↑ e aria-sort coerentes com o estado
  const desc = g.sortableTh('Data', 'data', { key: 'data', dir: -1 });
  assert.match(desc, /aria-sort="descending"/);
  assert.match(desc, /data-ordem="desc"/);
  assert.match(desc, /class="th-sort is-sorted /);
  const asc = g.sortableTh('Data', 'data', { key: 'data', dir: 1 });
  assert.match(asc, /aria-sort="ascending"/);
  assert.match(asc, /data-ordem="asc"/);

  // 2b. o ícone vai colado à palavra da ponta (rótulo em 2 linhas, OFF a 768): não fica solto
  const longo = g.sortableTh('Última compra no balcão', 'ultima_compra', { key: null, dir: -1 });
  assert.match(longo, /<span class="whitespace-nowrap">balcão<svg class="th-sort-ico"/, 'ícone colado à última palavra');
  const longoDir = g.sortableTh('Total gasto', 'total', { key: null, dir: -1 }, 'text-right');
  assert.match(longoDir, /<span class="whitespace-nowrap"><svg class="th-sort-ico"[^]*<\/svg>Total<\/span> gasto/, 'à direita: colado à primeira palavra');

  // 3. coluna à direita leva o ícone do lado do rótulo que não encosta nos números
  assert.match(g.sortableTh('Valor', 'valor', { key: null, dir: -1 }, 'text-right'), /data-lado="esq"/);
  assert.doesNotMatch(g.sortableTh('Valor', 'valor', { key: null, dir: -1 }, 'pl-3'), /data-lado/);

  // 4. rótulo e chave escapados
  const sujo = g.sortableTh('<b>x</b>', 'a"b', { key: null, dir: -1 });
  assert.doesNotMatch(sujo, /<b>x<\/b>/);
  assert.match(sujo, /data-sort="a&quot;b"/);

  // 5. bindSort: ciclo ↓ → ↑ → limpa, clique não vaza, nada de keydown duplicado
  const state = { key: null, dir: -1 };
  const th = fakeTh('data');
  let redesenhos = 0;
  g.bindSort({ querySelectorAll: (s) => (s === 'th[data-sort]' ? [th] : []) }, state, () => { redesenhos++; });
  assert.equal(th.clicar(), true, 'clique no th para a propagação (linha do cliente não alterna)');
  assert.deepEqual({ ...state }, { key: 'data', dir: -1 });
  th.clicar(); assert.deepEqual({ ...state }, { key: 'data', dir: 1 });
  th.clicar(); assert.deepEqual({ ...state }, { key: null, dir: -1 });
  assert.equal(redesenhos, 3);
  assert.equal((th.ouvintes.keydown || []).length, 0, 'Enter/Espaço já viram click no <button>; keydown ordenaria 2×');

  // 5b. tabela aninhada: o contêiner de FORA não liga o th da de dentro (senão o clique no
  //     histórico reordenava a lista de clientes, que refaz a busca e fecha o cliente aberto)
  const externa = {};
  const thDeFora = fakeTh('ultima_compra', fakeTabela(null));
  const tabInterna = fakeTabela(externa);
  const thDoHistorico = fakeTh('data', tabInterna);
  const deFora = { querySelectorAll: () => [thDeFora, thDoHistorico], contains: (x) => x === externa };
  const deDentro = { querySelectorAll: () => [thDoHistorico], contains: () => false };
  const sFora = { key: 'ultima_compra', dir: -1 }, sDentro = { key: 'data', dir: -1 };
  g.bindSort(deFora, sFora, () => {});
  g.bindSort(deDentro, sDentro, () => {});
  thDoHistorico.clicar();
  assert.deepEqual({ ...sFora }, { key: 'ultima_compra', dir: -1 }, 'clicar no histórico não mexe na ordenação de fora');
  assert.deepEqual({ ...sDentro }, { key: 'data', dir: 1 }, 'e ordena o histórico uma vez só');
  assert.equal((thDeFora.ouvintes.click || []).length, 1, 'o th da tabela de fora continua ligado');

  // 6. dica única
  const dica = g.dicaOrdenarHtml();
  assert.match(dica, /Toque ou clique no nome da coluna para ordenar/);
  assert.match(dica, /class="dica-ordenar flex /);
  assert.match(g.dicaOrdenarHtml(true), /class="dica-ordenar hidden md:flex /, 'some junto com a tabela desktop-only');

  // 7. cobertura: toda tela que liga bindSort mostra a dica; ninguém monta <th data-sort> à mão
  for (const [nome, src] of Object.entries(arquivos)) {
    const liga = (src.match(/\bbindSort\(/g) || []).length;
    const dicas = (src.match(/\bdicaOrdenarHtml\(/g) || []).length;
    assert.ok(liga > 0, `${nome}: esperava tabela ordenável`);
    assert.ok(dicas >= 1, `${nome}: liga bindSort mas não mostra a dica`);
    assert.doesNotMatch(src, /<th[^>]*data-sort=/, `${nome}: <th data-sort> feito à mão (use sortableTh)`);
  }

  // 8. CSS: alvo de 44px só abaixo de 1024, ícone fora do fluxo (não infla o desktop), dois temas
  // o @media que ENVOLVE a regra (não o último do arquivo: outros blocos <1024 vêm depois)
  const alvo = css.indexOf('.th-sort-btn { min-height: 44px; min-width: 44px; }');
  const media = alvo > 0 ? css.lastIndexOf('@media', alvo) : -1;
  assert.ok(alvo > 0 && media > 0 && css.startsWith('@media (max-width: 1023.98px)', media), 'alvo de 44px dentro do corte <1024');
  assert.match(css, /\.th-sort-ico \{\s*display: inline-block; vertical-align: -1px; margin: 0 -15px 0 3px;/, 'ícone pendurado no respiro (margem -15px): coluna pede só a largura do rótulo');
  assert.match(css, /html:not\(\.dark\) \.th-sort\.is-sorted \.th-sort-btn/);
  assert.match(css, /html\.dark \.th-sort\.is-sorted \.th-sort-btn/);
  assert.match(css, /\.th-sort-btn:focus-visible \{ outline: 2px solid/);

  // 9. hambúrguer do header compartilhado centraliza o ícone (svg block não obedece text-align)
  assert.match(shell, /<button id="hamburger" class="[^"]*\binline-flex items-center justify-center\b/);
}

/* loja.php fica de fora: aposentada do menu (plano 028) e, desde o plano 190, api/data.php
   poda pedidos/clientes do snapshot — as duas tabelas dela nascem sempre vazias. */
const TELAS = ['web/app-gestao.js', 'web/app-trafego-drawer.js', 'web/app-relatorios-numeros.js', 'web/app-anuncios.js'];
const real = {
  shared: ler('web/app-shared.js'),
  arquivos: Object.fromEntries(TELAS.map((p) => [p, ler(p)])),
  css: ler('web/theme.css'),
  shell: ler('web/inc/shell.php'),
};

bateria(real);
console.log('  ok  bateria passa no código atual');

const troca = (s, de, para) => { assert.equal(s.split(de).length - 1, 1, `mutante sem alvo único: ${de.slice(0, 50)}`); return s.replace(de, para); };
/* sortableTh/bindSort de ANTES do Plano 293 (9b113ee:web/app-shared.js), congelados aqui.
   Era `git show origin/main:…` — referência que se move: no merge do 293 a main virou o
   código novo, o "mutante" passou a ser idêntico ao atual e o CI da main ficou vermelho. */
const SORT_ANTIGO = "function sortableTh(label, key, state, extra) {\n  const active = state.key === key;\n  const arrow = active ? (state.dir === -1 ? ' ↓' : ' ↑') : '';\n  return `<th class=\"pb-2 pr-4 font-medium cursor-pointer select-none hover:text-white ${extra || ''}\" data-sort=\"${key}\" role=\"button\" tabindex=\"0\" aria-label=\"Ordenar por ${esc(label)}\">${esc(label)}${arrow}</th>`;\n}\nfunction bindSort(container, state, onChange) {\n  if (!container) return;\n  const alterna = (th) => {\n    const k = th.dataset.sort;\n    if (state.key !== k) { state.key = k; state.dir = -1; }        // 1º clique: decrescente\n    else if (state.dir === -1) state.dir = 1;                       // 2º: crescente\n    else { state.key = null; state.dir = -1; }                      // 3º: limpa\n    onChange();\n  };\n  container.querySelectorAll('th[data-sort]').forEach((th) => {\n    th.addEventListener('click', () => alterna(th));\n    th.addEventListener('keydown', (e) => {\n      if (e.key !== 'Enter' && e.key !== ' ') return;\n      e.preventDefault();   // Espaço não pode rolar a página quando o foco está no th\n      alterna(th);\n    });\n  });\n}\n";
const iTh = real.shared.indexOf('function sortableTh(label, key, state, extra) {');
const iSvg = real.shared.indexOf('function svgOrdem(estado, classe) {');
const iBind = real.shared.indexOf('function bindSort(container, state, onChange) {');
const fimBind = real.shared.indexOf('\n}\n', iBind) + 3;
assert.ok(iTh > 0 && iSvg > iTh && iBind > iSvg && fimBind > iBind, 'mutante sem alvo: sortableTh/svgOrdem/bindSort mudaram de forma');
// troca só sortableTh e bindSort; svgOrdem fica, para o mutante cair pelo <th> antigo e não por falta de função
const sharedAntigo = real.shared.slice(0, iTh) + SORT_ANTIGO + '\n' + real.shared.slice(iSvg, iBind) + real.shared.slice(fimBind);
const mutantes = {
  'sortableTh/bindSort de antes do 293 (seta só na ativa, role=button)': { ...real, shared: sharedAntigo },
  'ícone solto do texto': { ...real, shared: troca(real.shared, '<span class="whitespace-nowrap">${esc(pal.at(-1))}${ico}</span>', '${esc(pal.at(-1))}</span>${ico}<span>') },
  'sem aria-sort': { ...real, shared: troca(real.shared, 'const aria = active ?', 'const aria = false ?') },
  'ícone só na coluna ativa': { ...real, shared: troca(real.shared, "const ico = svgOrdem(estado, 'th-sort-ico');", "const ico = active ? svgOrdem(estado, 'th-sort-ico') : '';") },
  'clique vaza para a linha': { ...real, shared: troca(real.shared, '      e.stopPropagation();\n', '') },
  'keydown de volta no th': { ...real, shared: troca(real.shared, "th.addEventListener('click', (e) => {", "th.addEventListener('keydown', () => {}); th.addEventListener('click', (e) => {") },
  'contêiner de fora liga o th aninhado': { ...real, shared: troca(real.shared, '    if (deFora && container.contains(deFora)) return;\n', '') },
  'Anúncios sem dica': { ...real, arquivos: { ...real.arquivos, 'web/app-anuncios.js': real.arquivos['web/app-anuncios.js'].replaceAll('dicaOrdenarHtml(', 'semDica(') } },
  'alvo de 44px some': { ...real, css: troca(real.css, '.th-sort-btn { min-height: 44px; min-width: 44px; }', '.th-sort-btn { }') },
  'hambúrguer volta a não centralizar': { ...real, shell: troca(real.shell, 'id="hamburger" class="lg:hidden glass inline-flex items-center justify-center rounded-xl', 'id="hamburger" class="lg:hidden glass rounded-xl') },
};
let reprovados = 0;
for (const [nome, m] of Object.entries(mutantes)) {
  let motivo = null;
  try { bateria(m); } catch (e) { motivo = String(e.message).split('\n')[0]; }
  assert.ok(motivo, `mutante "${nome}" PASSOU — o teste não pega essa regressão`);
  reprovados++;
  console.log(`  ok  mutante reprovado: ${nome} — ${motivo}`);
}
assert.equal(reprovados, Object.keys(mutantes).length);
console.log('test-ordenacao-cabecalho-dom: TODOS OS CHECKS PASSARAM');
