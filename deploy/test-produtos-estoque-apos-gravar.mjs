/* Plano 304-B × 304-A — depois de gravar um estoque na ficha aberta pela tabela nova de
   Produtos, a LINHA tem de mostrar o número novo (a coluna Estoque vem do espelho
   bling_produtos, que o servidor atualiza com o estoque relido do Bling).
   Sem navegador: carrega web/app-shared.js, web/app-produtos-lista.js e
   web/app-produto-editar.js DE VERDADE num node:vm com jsdom. O fetch é falso.

   O que prova:
     1. plAtualizarEstoques() relê a MESMA página (mesmos filtro/ordem/página) e troca só a
        célula Estoque da linha certa; a ficha aberta (.prod-detail) não é redesenhada;
     2. linha com data-expandido (ficha da LI escreveu o total ao vivo) não é tocada;
     3. filtro/página trocados enquanto relia: a resposta é descartada;
     4. peSalvarTudo() chama plAtualizarEstoques() depois de gravar um ESTOQUE, e não chama
        quando só o nome mudou.
   Depois roda a mesma bateria contra mutantes de texto — cada um tem de reprovar.

   Rodar: node deploy/test-produtos-estoque-apos-gravar.mjs */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const RAIZ = new URL('..', import.meta.url).pathname;
const SHARED = fs.readFileSync(RAIZ + 'web/app-shared.js', 'utf8');
const LISTA = fs.readFileSync(RAIZ + 'web/app-produtos-lista.js', 'utf8');
const EDITAR = fs.readFileSync(RAIZ + 'web/app-produto-editar.js', 'utf8');

const LINHAS = [
  { id_li: null, id_bling: 900, nome: 'CAMISETA FREEDOM', sku: 'F8', imagem: null, ativo: true, estoque: 12, preco_min: 89.9, preco_max: 89.9, variacoes: 2, alinhamento: 'ok', recente: 1, novidade: 1 },
  { id_li: null, id_bling: 800, nome: 'POLO PRETA', sku: 'POLO', imagem: null, ativo: true, estoque: 3, preco_min: 120, preco_max: 120, variacoes: 2, alinhamento: 'ok', recente: 0.9, novidade: 2 },
];
const tick = () => new Promise((r) => setImmediate(r));
async function flush(n = 6) { for (let k = 0; k < n; k++) await tick(); }

function montar({ lista = LISTA, editar = EDITAR } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="ges-body"></div></body></html>');
  const win = dom.window;
  const urls = [];
  const pendentes = [];   // chamadas a produtos_lista.php: o teste responde na mão
  const lotes = [];
  const ctx = {
    window: win, document: win.document, console, URLSearchParams, setTimeout, clearTimeout, Date, Math, Intl,
    localStorage: { getItem: () => null, setItem() {} },
    fetch(url, opts) {
      url = String(url); urls.push(url);
      if (url.startsWith('api/produtos_lista.php')) return new Promise((res) => pendentes.push({ url, res }));
      if (url.startsWith('api/produto_acoes.php')) {
        const b = JSON.parse(opts.body); lotes.push(b);
        const itens = (b.mudancas.estoques || []).map((e) => ({ tipo: 'estoque', alvo: e.sku, ok: true,
          conta: { estoque: e.balanco, reservas: 0 }, estoque_real: e.balanco, aviso: null }));
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, itens }) });
      }
      if (url.startsWith('api/produto_estoque_origem.php')) return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, origem: {} }) });
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
    },
    confirmarAcao: () => Promise.resolve(true),
    lojaProxy: async () => ({ data: { id: 501, nome: 'CAMISETA FREEDOM', ativo: true, imagens: [] } }),
    prodThumbHtml: () => '<span class="prod-thumb"></span>',
    toggleProdutoBling: () => {}, toggleProdutoParent: () => {},
    sizeLabel: (o) => o.sku,
  };
  win.__EDICAO_PRODUTO = true; win.__CSRF = 'csrf-teste';
  vm.createContext(ctx);
  vm.runInContext(SHARED, ctx);
  vm.runInContext('confirmarAcao = () => Promise.resolve(true);', ctx);   // o de app-shared.js abre um diálogo de verdade
  vm.runInContext(lista, ctx);
  vm.runInContext(editar, ctx);
  async function responder(i, produtos) {
    pendentes[i].res({ ok: true, json: async () => ({ ok: true, produtos, total: produtos.length, contagens: null }) });
    await flush();
  }
  const doc = win.document;
  const celula = (i) => doc.querySelector(`.pl-grupo[data-i="${i}"] .pl-linha .es-tot`);
  return { ctx, win, doc, urls, pendentes, lotes, responder, celula };
}

async function bateria({ lista = LISTA, editar = EDITAR } = {}) {
  // ---- 1. relê a mesma página e troca só a célula da linha certa ----
  const t = montar({ lista, editar });
  t.ctx.renderProdutosLista();
  await t.responder(0, LINHAS);
  assert.equal(t.celula(0).textContent, '12 un', 'carga: FREEDOM com 12');
  // a ficha aberta: o teste escreve algo dentro dela e confere que continua lá
  const det = t.doc.querySelector('.pl-grupo[data-i="0"] .prod-detail');
  det.innerHTML = '<p id="ficha-aberta">ficha</p>';
  const antes = t.urls.filter((u) => u.startsWith('api/produtos_lista.php')).length;
  const pr = t.ctx.plAtualizarEstoques();
  const chamadas = t.urls.filter((u) => u.startsWith('api/produtos_lista.php'));
  assert.equal(chamadas.length, antes + 1, 'relê a lista uma vez');
  assert.equal(new URLSearchParams(chamadas.at(-1).split('?')[1]).toString(), new URLSearchParams(chamadas[0].split('?')[1]).toString(),
    'relê a MESMA página (filtro, ordem, página)');
  await t.responder(1, [{ ...LINHAS[0], estoque: 15 }, LINHAS[1]]);
  await pr;
  assert.equal(t.celula(0).textContent, '15 un', 'depois de gravar: a linha mostra 15');
  assert.equal(t.celula(1).textContent, '3 un', 'a outra linha fica como estava');
  assert.ok(t.doc.getElementById('ficha-aberta'), 'a ficha aberta NÃO foi redesenhada');

  // ---- 2. linha com número ao vivo da LI (data-expandido) não é tocada ----
  t.doc.querySelector('.pl-grupo[data-i="1"]').dataset.expandido = '1';
  const pr2 = t.ctx.plAtualizarEstoques();
  await t.responder(2, [{ ...LINHAS[0], estoque: 0 }, { ...LINHAS[1], estoque: 99 }]);
  await pr2;
  assert.equal(t.celula(0).textContent, 'esgotado', 'estoque 0 = esgotado');
  assert.equal(t.celula(1).textContent, '3 un', 'data-expandido: o número ao vivo fica');

  // ---- 3. filtro trocado enquanto relia: descarta ----
  const pr3 = t.ctx.plAtualizarEstoques();
  t.ctx.plEscolherFiltro('inativos');
  await t.responder(4, LINHAS);          // a carga de Inativos
  await t.responder(3, [{ ...LINHAS[0], estoque: 77 }, LINHAS[1]]);   // a releitura velha chega depois
  await pr3;
  assert.notEqual(t.celula(0).textContent, '77 un', 'resposta de outra página não pinta a linha');

  // ---- 4. peSalvarTudo chama a releitura depois de gravar ESTOQUE (e só então) ----
  for (const [oque, mexer, esperado] of [
    ['estoque', (d) => { d.querySelector('[data-pe-estoque-i="0"] [data-pe-balanco]').value = '15'; }, 1],
    ['só o nome', (d) => { d.getElementById('pe-nome').value = 'CAMISETA FREEDOM NOVA'; }, 0],
  ]) {
    const u = montar({ lista, editar });
    u.ctx.renderProdutosLista();
    await u.responder(0, LINHAS);
    const vars = [{ id: 5011, sku: 'F8-G', nome: 'Tamanho:G', ativo: true, preco_cheio: 89.9, preco_promocional: null, _qtd: 12 },
                  { id: 5012, sku: 'F8-M', nome: 'Tamanho:M', ativo: true, preco_cheio: 89.9, preco_promocional: null, _qtd: 0 }];
    u.ctx.abrirEdicaoProduto({ produto_id: '501', nome: 'CAMISETA FREEDOM', ativo: true }, vars,
      { 'F8-G': { fisico: 12, virtual: 12 }, 'F8-M': { fisico: 0, virtual: 0 } }, () => {});
    await flush();
    mexer(u.doc);
    u.doc.getElementById('pe-salvar-tudo').click();
    await flush(10);
    assert.equal(u.lotes.filter((b) => !b.dry_run).length, 1, `${oque}: o lote gravou`);
    const releu = u.urls.filter((x) => x.startsWith('api/produtos_lista.php')).length - 1;
    assert.equal(releu, esperado, `${oque}: releitura da tabela ${esperado ? 'depois de gravar' : 'não sai'}`);
  }
}

await bateria();
console.log('ok  depois de gravar o estoque, a linha da tabela mostra o número do espelho atualizado');

const MUTANTES = [
  ['editar não chama a releitura', 'LISTA_NAO', "if (mudancas.estoques && mudancas.estoques.length && typeof plAtualizarEstoques === 'function') plAtualizarEstoques();", '/* MUTAÇÃO */'],
  ['releitura não troca a célula', 'LISTA', '    if (el) el.outerHTML = plEstoqueHtml(novo.estoque);', '    /* MUTAÇÃO */'],
  ['releitura pisa no número ao vivo da LI', 'LISTA', '    if (g.dataset.expandido) return;\n', ''],
  ['releitura sem descarte de resposta velha', 'LISTA', '  if (seq !== PL.seq || !j || !j.ok', '  if (!j || !j.ok'],
  ['releitura em qualquer mudança (até só o nome)', 'LISTA_NAO', 'if (mudancas.estoques && mudancas.estoques.length && typeof plAtualizarEstoques', 'if (typeof plAtualizarEstoques'],
];
let falhas = 0;
for (const [nome, alvo, de, para] of MUTANTES) {
  const src = alvo === 'LISTA' ? LISTA : EDITAR;
  assert.ok(src.includes(de), `mutante "${nome}": trecho não achado (mudou? atualize o teste)`);
  const mutada = src.replace(de, para);
  let reprovou = false;
  try { await bateria(alvo === 'LISTA' ? { lista: mutada } : { editar: mutada }); } catch (_) { reprovou = true; }
  if (reprovou) console.log(`ok  mutante reprovado: ${nome}`);
  else { console.log(`FALHA mutante passou: ${nome}`); falhas++; }
}
if (falhas) { console.error(`${falhas} mutante(s) sobreviveram`); process.exit(1); }
console.log('Tudo certo.');
