/* Plano 302 (FrontEnd) — Produtos mostra só o que está alinhado entre LI e Bling.
   Roda o código REAL do web/app-gestao.js (bloco "=== Plano 302 ===", carregarProdutos,
   garantirProdutosAte, drawProdutos e toggleProdutoParent) num jsdom, com a LI e o
   api/produtos_alinhamento.php simulados, e confere:
     1. pai fora de `pais` não aparece, e a página tem o tamanho que promete (o filtro
        roda ANTES de paginar);
     2. na ficha, tamanho fora de `skus` não aparece — nem na tabela nem no modal —, com
        a comparação sem caixa (`X-p` na LI contra `X-P` no alinhamento);
     3. falha do endpoint mostra TUDO, com o aviso "mostrando tudo";
     1b. 1º bloco filtrado menor que a página -> a carga inicial completa a página antes de
         desenhar; 1c. bloco extra em voo de uma carga velha é descartado;
     4. aviso de ocultos pela aba (Ativos/Inativos: produtos + tamanhos; Todos: só produtos,
        ativos e inativos separados) e no formato antigo.
   Cada mutante é texto FIXO aplicado ao código atual e tem de reprovar.
   Rodar: node deploy/test-produtos-alinhamento-dom.mjs */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const src = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');
const pega = (fonte, re, nome) => { const m = fonte.match(re); assert.ok(m, `não achei ${nome} na fonte real (mudou de forma?)`); return m[0]; };
const bloco = (fonte, ini, fim) => { const i = fonte.indexOf(ini), f = fonte.indexOf(fim); assert.ok(i >= 0 && f > i, `bloco sumiu: ${ini}`); return fonte.slice(i, f); };
function codigo(fonte) {
  return [
    pega(fonte, /let PROD_FILTRO = [\s\S]*?let PROD_CARGA_SEQ = 0;/, 'o estado PROD_*'),
    bloco(fonte, '/* === Plano 302: só o alinhado entre LI e Bling ===', '/* === fim alinhamento === */'),
    pega(fonte, /function produtosTemMais\(\) \{[\s\S]*?\n\}/, 'produtosTemMais'),
    pega(fonte, /async function carregarBlocoProdutos\(reset, seqDoLaco\) \{[\s\S]*?\n\}/, 'carregarBlocoProdutos'),
    pega(fonte, /async function carregarProdutos\(reset\) \{[\s\S]*?\n\}/, 'carregarProdutos'),
    pega(fonte, /async function garantirProdutosAte\(page\) \{[\s\S]*?\n\}/, 'garantirProdutosAte'),
    pega(fonte, /function drawProdutos\(rows\) \{[\s\S]*?\n\}/, 'drawProdutos'),
    pega(fonte, /async function toggleProdutoParent\(node, row\) \{[\s\S]*?\n\}/, 'toggleProdutoParent'),
    'globalThis.__estado = () => ({ PROD_ROWS, PROD_PER, PROD_ALINH, PROD_OFFSET });',
    'globalThis.__outraCarga = () => { ++PROD_CARGA_SEQ; };   // simula outra carga/busca começando',
  ].join('\n');
}

let falhas = 0;
const check = (nome, got, esperado) => {
  if (JSON.stringify(got) === JSON.stringify(esperado)) { console.log(`  ok  ${nome}`); return true; }
  console.log(`  FALHA  ${nome}: got=${JSON.stringify(got)} esperado=${JSON.stringify(esperado)}`); falhas++; return false;
};

// 100 produtos na LI; os ids múltiplos de 3 NÃO estão alinhados (somem da lista)
const TOTAL = 100;
const LI = Array.from({ length: TOTAL }, (_, k) => ({ id: k + 1, nome: `Produto ${k + 1}`, sku: `P${k + 1}`, ativo: true, tipo: 'atributo', removido: false, filhos: ['/api/v1/produto/11'] }));
const PAIS_OK = LI.filter((p) => p.id % 3 !== 0).map((p) => p.id);
const ALINH_OK = { ok: true, pais: PAIS_OK, skus: ['X-P', 'X-G', ...LI.map((p) => `P${p.id}`)], atualizado_em: '2026-09-25T10:00:00Z',
  ocultos: { ativos: { produtos: 12, tamanhos: 30 }, inativos: { produtos: 3, tamanhos: 5 } } };
// na ficha: a LI grava o P em minúsculas; M não existe no Bling
const VARS_FICHA = [{ id: 11, sku: 'X-p', _qtd: 2 }, { id: 12, sku: 'X-M', _qtd: 1 }, { id: 13, sku: 'X-G', _qtd: 4 }];

function montar(fonte, alinhResposta, { li = LI, aoPedirLi = null } = {}) {
  const dom = new JSDOM(`<!doctype html><body><input id="prod-busca" value=""><p id="prod-alinh-aviso"></p><p id="prod-preco-frescor"></p>
    <div id="prod-list"></div><div id="prod-pager"></div><span id="prod-contagem"></span></body>`);
  const doc = dom.window.document;
  const reg = { varTable: null, modal: null, lojaPaths: [], alinhChamadas: 0 };
  const ctx = {
    console, window: dom.window, document: doc, Set, Map, Promise, setTimeout,
    $: (id) => doc.getElementById(id),
    esc: (x) => String(x == null ? '' : x), nf: (n) => new Intl.NumberFormat('pt-BR').format(n), nBR: (n) => String(n),
    gesTag: (t) => `<span>${t}</span>`, C: { green: 'g', red: 'r' }, pagerHtml: () => '',
    prodNome: (o) => o.nome, prodThumbHtml: () => '', prodLinkIcone: () => '', PROD_IMG: new Map(),
    lucide: { createIcons() {} }, atualizarEstoqueTotaisVisiveis() {}, carregarMiniaturas() {},
    lojaProxy: async (path) => {
      reg.lojaPaths.push(path);
      if (aoPedirLi) aoPedirLi(reg.lojaPaths.length, ctx);
      const m = /offset=(\d+)/.exec(path); const off = m ? +m[1] : 0;
      return { data: { objects: li.slice(off, off + 80), meta: { total_count: li.length } } };
    },
    fetch: async (url) => {
      if (url.startsWith('api/produtos_alinhamento.php')) { reg.alinhChamadas++; return alinhResposta(); }
      return { ok: false, json: async () => null };
    },
    fetchVariacoes: async () => VARS_FICHA.map((v) => ({ ...v })),
    produtoPorSku: async () => null, qtdDe: () => 0,
    carregarPrecosFicha: async () => null,
    produtoEditarBtnHtml: () => '',
    varTableRO: (vars) => { reg.varTable = vars.map((v) => v.sku); return '<table></table>'; },
    peLigarBotaoEditar: (det, row, vars) => { reg.modal = vars.map((v) => v.sku); },
    carregarCorrelacaoProduto() {},
  };
  vm.createContext(ctx);
  vm.runInContext(codigo(fonte), ctx);
  return { ctx, doc, reg };
}
// catálogo ESPARSO: 300 produtos, só os múltiplos de 10 alinhados -> o 1º bloco de 80 vira 8 linhas
const LI_ESPARSO = Array.from({ length: 300 }, (_, k) => ({ id: k + 1, nome: `E${k + 1}`, sku: `E${k + 1}`, ativo: true, tipo: 'atributo', removido: false, filhos: [] }));
const respEsparso = () => ({ ok: true, json: async () => ({ ok: true, pais: LI_ESPARSO.filter((p) => p.id % 10 === 0).map((p) => p.id), skus: [], ocultos: null }) });
const respOk = () => ({ ok: true, json: async () => JSON.parse(JSON.stringify(ALINH_OK)) });
const respFalha = () => ({ ok: false, status: 500, json: async () => null });

async function abrirLista(fonte, resp, opcoes) {
  const m = montar(fonte, resp, opcoes);
  m.ctx.carregarAlinhamento();
  await m.ctx.carregarProdutos(true);
  return m;
}
const linhasNaTela = (doc) => [...doc.querySelectorAll('.prod-parent')].map((n) => +n.dataset.id);

async function bateria(fonte) {
  const antes = falhas;
  // 1. lista: pai fora de `pais` some, e a página vem cheia
  {
    const m = await abrirLista(fonte, respOk);
    const ids = linhasNaTela(m.doc);
    check('lista: nenhum pai fora de `pais` na tela', ids.filter((id) => id % 3 === 0), []);
    check('lista: página 1 com os 20 que promete (filtro ANTES de paginar)', ids.length, 20);
    check('lista: é a 1ª página do FILTRADO (1,2,4,5,…)', ids.slice(0, 5), [1, 2, 4, 5, 7]);
    check('lista: PROD_ROWS só tem alinhados (garantirProdutosAte conta o filtrado)', m.ctx.__estado().PROD_ROWS.every((r) => +r.produto_id % 3 !== 0), true);
    check('lista: o alinhamento é pedido UMA vez', m.reg.alinhChamadas, 1);
    await m.ctx.garantirProdutosAte(4);
    const rows = m.ctx.__estado().PROD_ROWS;
    check('garantirProdutosAte(4): carrega até esgotar a LI e ainda só alinhados', [rows.length, rows.some((r) => +r.produto_id % 3 === 0)], [PAIS_OK.length, false]);
    check('aviso na aba Todos: só produtos, ativos e inativos separados', m.doc.getElementById('prod-alinh-aviso').textContent, '12 produtos ativos e 3 inativos ocultos por não baterem entre Loja Integrada e Bling.');
  }
  // 1b. 1º bloco filtrado menor que a página: a carga inicial completa ANTES de desenhar
  {
    const m = await abrirLista(fonte, respEsparso, { li: LI_ESPARSO });
    const ids = linhasNaTela(m.doc);
    check('página curta: a 1ª página sai com os 20 prometidos (8 por bloco -> 3 blocos)', [ids.length, m.reg.lojaPaths.length], [20, 3]);
    check('página curta: contagem "1–20", nunca "1–8 de 8+"', m.doc.getElementById('prod-contagem').textContent.startsWith('1–20 de'), true);
  }
  // 1c. corrida: outra carga começa com um bloco extra em voo -> a resposta dele é descartada
  {
    const m = await abrirLista(fonte, respEsparso, { li: LI_ESPARSO, aoPedirLi: (n, ctx) => { if (n === 2) ctx.__outraCarga(); } });
    const st = m.ctx.__estado();
    check('corrida: o bloco em voo NÃO entra em PROD_ROWS/PROD_OFFSET da carga nova', [st.PROD_ROWS.length, st.PROD_OFFSET, m.reg.lojaPaths.length], [8, 80, 2]);
    check('corrida: a carga velha não desenha', linhasNaTela(m.doc).length, 0);
  }
  // 2. ficha: só tamanho alinhado, sem caixa, na tabela E no modal
  {
    const m = await abrirLista(fonte, respOk);
    const node = m.doc.querySelector('.prod-parent');
    node.querySelector('.prod-exp').click();
    await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0));
    check('ficha: a tabela recebe só os tamanhos alinhados (X-p entra por caixa; X-M sai)', m.reg.varTable, ['X-p', 'X-G']);
    check('ficha: o modal de edição vê os MESMOS tamanhos', m.reg.modal, ['X-p', 'X-G']);
  }
  // 3. falha do endpoint: mostra tudo, com aviso
  {
    const m = await abrirLista(fonte, respFalha);
    const ids = linhasNaTela(m.doc);
    check('falha: a lista NÃO filtra (ids múltiplos de 3 continuam)', ids.slice(0, 3), [1, 2, 3]);
    check('falha: aviso "mostrando tudo"', /mostrando tudo/.test(m.doc.getElementById('prod-alinh-aviso').textContent), true);
    m.doc.querySelector('.prod-parent .prod-exp').click();
    await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0));
    check('falha: a ficha mostra todos os tamanhos', m.reg.varTable, ['X-p', 'X-M', 'X-G']);
  }
  // 4. aviso por aba e no formato antigo
  {
    const { ctx } = montar(fonte, respOk);
    const al = { ok: true, ocultos: ALINH_OK.ocultos };
    check('aba Todos, números de produção (55/2.840)', ctx.avisoAlinhamentoTexto({ ok: true, ocultos: { ativos: { produtos: 55, tamanhos: 400 }, inativos: { produtos: 2840, tamanhos: 9848 } } }, 'todos'),
      '55 produtos ativos e 2.840 inativos ocultos por não baterem entre Loja Integrada e Bling.');
    check('aba Todos só com inativos ocultos', ctx.avisoAlinhamentoTexto({ ok: true, ocultos: { ativos: { produtos: 0, tamanhos: 3 }, inativos: { produtos: 1, tamanhos: 2 } } }, 'todos'),
      '1 produto inativo oculto por não baterem entre Loja Integrada e Bling.');
    check('aviso na aba Ativos', ctx.avisoAlinhamentoTexto(al, 'ativos'), '12 produtos e 30 tamanhos ocultos por não baterem entre Loja Integrada e Bling.');
    check('aviso na aba Inativos', ctx.avisoAlinhamentoTexto(al, 'inativos'), '3 produtos e 5 tamanhos ocultos por não baterem entre Loja Integrada e Bling.');
    check('formato antigo {produtos, tamanhos}', ctx.avisoAlinhamentoTexto({ ok: true, ocultos: { produtos: 1, tamanhos: 0 } }, 'ativos'), '1 produto oculto por não baterem entre Loja Integrada e Bling.');
    check('nada oculto: sem aviso', ctx.avisoAlinhamentoTexto({ ok: true, ocultos: { ativos: { produtos: 0, tamanhos: 0 }, inativos: { produtos: 0, tamanhos: 0 } } }, 'todos'), '');
  }
  return falhas === antes;
}

console.log('Código atual:');
const passou = await bateria(src);
if (!passou) { console.log(`\n${falhas} FALHA(S)`); process.exit(1); }

const troca = (de, para) => { assert.equal(src.split(de).length - 1, 1, `mutante sem alvo único: ${de.slice(0, 70)}`); return src.replace(de, para); };
const mutantes = {
  'filtro depois da paginação (o do plano)': troca('  const novos = filtrarPaisAlinhados(principais);', '  const novos = principais;')
    .replace('  rows          = rows.slice(ini, ini + PROD_PER);', '  rows          = filtrarPaisAlinhados(rows.slice(ini, ini + PROD_PER));'),
  'SKU comparado COM caixa': troca('PROD_ALINH.skus.has(String(v.sku).toUpperCase())', 'PROD_ALINH.skus.has(String(v.sku))'),
  'falha esconde tudo': troca('  if (!PROD_ALINH || !PROD_ALINH.ok) return rows;', '  if (!PROD_ALINH || !PROD_ALINH.ok) return [];'),
  'ficha sem o filtro de tamanho': troca('  vars = filtrarVarsAlinhadas(vars);   // Plano 302: ficha, preços e modal só com o tamanho alinhado\n', ''),
  'carga inicial sem completar a 1ª página': troca('    if (!(await carregarBlocoProdutos(false, seq))) break;', '    break;'),
  'bloco em voo da carga velha aplicado na nova': troca('  if (seqDoLaco != null && seqDoLaco !== PROD_CARGA_SEQ) return 0;\n', ''),
  'aba Todos volta a somar produtos e tamanhos': troca("  if (novo && filtro !== 'ativos' && filtro !== 'inativos') {", '  if (false) {'),
};
for (const [nome, fonte] of Object.entries(mutantes)) {
  assert.notEqual(fonte, src, `mutante "${nome}" não mudou nada`);
  const f0 = falhas;
  console.log(`\nMutante: ${nome}`);
  let ok;
  try { ok = await bateria(fonte); } catch (e) { ok = false; console.log(`  (quebrou: ${String(e.message).split('\n')[0]})`); }
  assert.ok(!ok, `mutante "${nome}" PASSOU — o teste não pega essa regressão`);
  falhas = f0;
  console.log(`  ok  mutante reprovado: ${nome}`);
}
console.log('\ntest-produtos-alinhamento-dom: TODOS OS CHECKS PASSARAM');
