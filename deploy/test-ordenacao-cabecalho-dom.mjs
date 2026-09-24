/* Plano 293 — o cabeçalho ordenável PARECE clicável, em todas as tabelas ordenáveis.
   Sem navegador e sem npm: carrega web/app-shared.js de verdade num node:vm e confere
   sortableTh()/bindSort()/dicaOrdenarHtml(), a cobertura nas telas, o CSS do alvo de
   44px e o hambúrguer centrado. Depois roda a MESMA bateria contra mutantes (o
   app-shared.js da main e sete regressões pontuais): cada um tem de reprovar — é isso
   que separa este teste de um espelho da implementação. */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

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
  const media = css.lastIndexOf('@media (max-width: 1023.98px)');
  const alvo = css.indexOf('.th-sort-btn { min-height: 44px; min-width: 44px; }');
  assert.ok(alvo > media && media > 0, 'alvo de 44px dentro do corte <1024');
  assert.match(css, /\.th-sort-ico \{\s*position: absolute;/, 'ícone absoluto: coluna pede só a largura do rótulo');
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
let daMain = null;
try { daMain = execFileSync('git', ['-C', RAIZ, 'show', 'origin/main:web/app-shared.js'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) {}
const mutantes = {
  // a dica é emprestada do código atual: o mutante tem de cair pelo <th> antigo, não por faltar função
  'app-shared.js da main (seta só na ativa, role=button)': daMain && { ...real, shared: daMain + '\n' + real.shared.slice(real.shared.indexOf('function dicaOrdenarHtml'), real.shared.indexOf('/* Paginação numerada')).replace(/svgOrdem\([^)]*\)/, "''") },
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
  if (!m) { console.log(`  --  mutante "${nome}" pulado (sem origin/main local)`); continue; }
  let motivo = null;
  try { bateria(m); } catch (e) { motivo = String(e.message).split('\n')[0]; }
  assert.ok(motivo, `mutante "${nome}" PASSOU — o teste não pega essa regressão`);
  reprovados++;
  console.log(`  ok  mutante reprovado: ${nome} — ${motivo}`);
}
assert.ok(reprovados >= 7);
console.log('test-ordenacao-cabecalho-dom: TODOS OS CHECKS PASSARAM');
