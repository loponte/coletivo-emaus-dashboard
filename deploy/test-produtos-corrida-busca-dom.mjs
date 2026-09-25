/* Plano 295 — BUG achado pelo Planejador no navegador (bancada com dado real): abrir a
   página Produtos e digitar uma busca ANTES da carga inicial dos "principais ao vivo"
   da LI terminar fazia essa carga chegar DEPOIS e SOBRESCREVER o resultado da busca
   ("digitei 'camiseta oversized freedom' com a página recém-aberta e a lista voltou a
   ser a dos principais; esperando 15s antes de digitar, funciona").

   Extrai por regex voltarAoCatalogo()/buscarBlingEspelho()/carregarProdutos() reais de
   app-gestao.js e simula a corrida: dispara carregarProdutos(true) (uma Promise da LI
   que só resolve quando o teste manda) e, ANTES dela resolver, chama
   buscarBlingEspelho() (resolve na hora) — só DEPOIS libera a Promise da LI. A carga
   da LI tem de ser DESCARTADA: PROD_MODO_BLING continua true, drawProdutos() (o
   desenho do catálogo) nunca é chamado.

   Rodar: node deploy/test-produtos-corrida-busca-dom.mjs */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const src = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');

const mVoltar = src.match(/function voltarAoCatalogo\(\) \{.*?\n\}/s);
assert.ok(mVoltar, 'não achei voltarAoCatalogo() em app-gestao.js (mudou de forma?) — atualize o regex deste teste');
const mBusca = src.match(/async function buscarBlingEspelho\(q\) \{.*?\n\}/s);
assert.ok(mBusca, 'não achei buscarBlingEspelho() em app-gestao.js (mudou de forma?) — atualize o regex deste teste');
const mCarrega = src.match(/async function carregarProdutos\(reset\) \{.*?\n\}/s);
assert.ok(mCarrega, 'não achei carregarProdutos() em app-gestao.js (mudou de forma?) — atualize o regex deste teste');
// Plano 302: carregarProdutos passou a buscar cada bloco por carregarBlocoProdutos (e completa a 1ª página)
const mBloco = src.match(/async function carregarBlocoProdutos\(reset, seqDoLaco\) \{.*?\n\}/s);
assert.ok(mBloco, 'não achei carregarBlocoProdutos() em app-gestao.js (mudou de forma?) — atualize o regex deste teste');
const mTemMais = src.match(/function produtosTemMais\(\) \{.*?\n\}/s);
assert.ok(mTemMais, 'não achei produtosTemMais() em app-gestao.js (mudou de forma?) — atualize o regex deste teste');

let seq = 0;
const tmpFiles = [];
process.on('exit', () => { for (const f of tmpFiles) { try { fs.unlinkSync(f); } catch (_) {} } });

/** Monta o módulo de teste: estado real de Produtos + stubs mínimos ($/fetch/lojaProxy/
    drawProdutos/drawProdutosBling) em volta do trecho REAL extraído (voltarAoCatalogo/
    buscarBlingEspelho/carregarProdutos, e opcionalmente uma versão mutada de um deles). */
function montarModulo({ carregaProdutosTrecho }) {
  const f = path.join(os.tmpdir(), `test-produtos-corrida-${process.pid}-${seq++}.cjs`);
  const chave = `__contadores_${seq}`;
  globalThis[chave] = { drawProdutos: 0, drawProdutosBling: 0 };
  fs.writeFileSync(f, `
    let PROD_ROWS = [], PROD_OFFSET = 0, PROD_TOTAL = null, PROD_PAGE = 1, PROD_ULTIMO_CHEIO = true;
    let PROD_FILTRO = 'todos', PROD_MODO_BLING = false, PROD_CARGA_SEQ = 0, PROD_BLING_BUSCA_SEQ = 0, PROD_BLING_SYNC = null;
    const __buscaInput = { valor: '' };
    function $(id) {
      if (id === 'prod-busca') return { get value() { return __buscaInput.valor; } };
      return { innerHTML: '' };
    }
    function drawProdutos(rows) { globalThis['${chave}'].drawProdutos++; PROD_MODO_BLING = false; }
    function drawProdutosBling(rows) { globalThis['${chave}'].drawProdutosBling++; PROD_MODO_BLING = true; }
    function prodNome(o) { return o.nome || ''; }
    function blingCatalogoIdade() { return ''; }
    // Plano 302: carregarProdutos espera o alinhamento LI×Bling e filtra os pais — aqui neutro (sem alinhamento = sem filtro)
    let PROD_ALINH_P = null, PROD_PER = 20;
    function filtrarPaisAlinhados(rows) { return rows; }
    let __resolverLi;
    const __liPromise = new Promise((res) => { __resolverLi = res; });
    // a LI só "responde" quando o teste chama liberarLi() — é isso que simula a demora
    async function lojaProxy(pathArg) {
      await __liPromise;
      return { data: { objects: [{ id: 1, tipo: 'normal', ativo: true, sku: 'X', removido: false }], meta: { total_count: 1 } } };
    }
    async function fetch(url) {
      return { ok: true, json: async () => ({ ok: true, produtos: [{ id: 1, sku: 'CAM-FREEDOM', nome: 'Camiseta Oversized Freedom', preco: 79.9, imagem: null, estoque_virtual_total: 5, variacoes: 0 }], sync: null }) };
    }
    ${mVoltar[0]}
    ${mBusca[0]}
    ${mBloco[0]}
    ${mTemMais[0]}
    ${carregaProdutosTrecho}
    module.exports = {
      liberarLi: () => __resolverLi(),
      definirBusca: (v) => { __buscaInput.valor = v; },
      carregarProdutos, buscarBlingEspelho, voltarAoCatalogo,
      getEstado: () => ({ PROD_MODO_BLING }),
      contadores: globalThis['${chave}'],
    };
  `);
  tmpFiles.push(f);
  return require(f);
}

let falhas = 0;
function check(nome, got, esperado) {
  if (got === esperado) { console.log(`  ok  ${nome}`); return; }
  console.log(`  FALHA  ${nome}: got=${JSON.stringify(got)} esperado=${JSON.stringify(esperado)}`);
  falhas++;
}

console.log('Corrida: busca no Bling termina ANTES da carga lenta da LI');
{
  const mod = montarModulo({ carregaProdutosTrecho: mCarrega[0] });
  const cargaLi = mod.carregarProdutos(true);
  mod.definirBusca('camiseta oversized freedom');
  await mod.buscarBlingEspelho('camiseta oversized freedom');
  check('depois da busca: modo Bling ativo', mod.getEstado().PROD_MODO_BLING, true);
  check('drawProdutosBling foi chamado', mod.contadores.drawProdutosBling, 1);
  mod.liberarLi();
  await cargaLi;
  check('depois da LI atrasada: continua em modo Bling (a LI foi descartada)', mod.getEstado().PROD_MODO_BLING, true);
  check('drawProdutos (catálogo) NUNCA foi chamado — a corrida não sobrescreveu a busca', mod.contadores.drawProdutos, 0);
}

if (falhas) { console.log(`\n${falhas} FALHA(S)`); process.exit(1); }

// MUTAÇÃO REAL — prova de que o teste morde: tira a checagem de "busca ativa" de
// carregarProdutos() (volta ao bug relatado) e roda a MESMA corrida.
console.log('\nMutação: tirar a checagem de busca ativa devolve o bug');
{
  const mutado = mCarrega[0].replace(
    /if \(seq !== PROD_CARGA_SEQ\) return;\n  const buscaAtiva = PROD_MODO_BLING \|\| !!\(\$\('prod-busca'\) && \$\('prod-busca'\)\.value\.trim\(\)\);\n  if \(buscaAtiva\) return;\n  /,
    ''
  );
  assert.notEqual(mutado, mCarrega[0], 'mutação: não consegui remover a checagem (o trecho mudou de forma?)');
  const mod = montarModulo({ carregaProdutosTrecho: mutado });
  const cargaLi = mod.carregarProdutos(true);
  mod.definirBusca('camiseta oversized freedom');
  await mod.buscarBlingEspelho('camiseta oversized freedom');
  mod.liberarLi();
  await cargaLi;
  check('mutação: sem a checagem, a LI atrasada VOLTA a sobrescrever a busca (PROD_MODO_BLING vira false)', mod.getEstado().PROD_MODO_BLING, false);
}

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
