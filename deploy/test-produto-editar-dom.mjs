/* Plano 296 (T2, revisão do Planejador) — teste de DOM (jsdom, sem navegador) do modal
   "Editar produto" (web/app-produto-editar.js). Carrega o ARQUIVO REAL inteiro num
   contexto vm com jsdom (document real: createElement/appendChild/querySelector/click
   funcionam de verdade — é o que prova propagação de evento e onclick, não uma
   reimplementação em string). esc/brl/nf/sizeLabel são extraídos por regex dos arquivos
   reais (app-shared.js/app-gestao.js); confirmarAcao, lojaProxy e fetch são MOCKS que
   registram cada chamada — é assim que o teste prova "confirmarAcao antes do fetch" e
   "sem confirmar, nenhum fetch sai".

   Cobre (pedido do Planejador, 24/09):
     1. botão "Editar produto" só existe com window.__EDICAO_PRODUTO=true;
     2. salvar preço chama confirmarAcao ANTES de qualquer fetch; cancelar barra o fetch;
     3. body do POST de preço: action='preco', sku, produto_id, cheio/promocional
        NUMÉRICOS, csrf; estoque exige motivo (sem motivo não envia nada);
     4. sucesso recarrega a ficha (chama o `reabrir` recebido); erro mostra a mensagem
        do servidor no campo #pe-modal-erro.
   + mutações: tirar o confirmarAcao, tirar a checagem de __EDICAO_PRODUTO, mandar preço
     como string — cada uma tem de derrubar o teste correspondente.

   Rodar: node deploy/test-produto-editar-dom.mjs */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const srcPe = fs.readFileSync(new URL('../web/app-produto-editar.js', import.meta.url), 'utf8');
const srcShared = fs.readFileSync(new URL('../web/app-shared.js', import.meta.url), 'utf8');
const srcGestao = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');

const mNf = srcShared.match(/const nf = .*?;\n/);
const mBrl = srcShared.match(/const brl = .*?;\n/);
const mEsc = srcShared.match(/const esc = .*?;\n/);
const mDolar = srcShared.match(/const \$ = .*?;\n/);
const mSizeLabel = srcGestao.match(/function sizeLabel\(o\) \{.*?\n\}\n/s);
for (const [nome, m] of [['nf', mNf], ['brl', mBrl], ['esc', mEsc], ['$', mDolar], ['sizeLabel', mSizeLabel]]) {
  assert.ok(m, `não achei ${nome}() na fonte real (mudou de forma?) — atualize o regex deste teste`);
}
const HELPERS = mEsc[0] + mNf[0] + mBrl[0] + mDolar[0] + mSizeLabel[0];

let falhas = 0;
function check(nome, got, esperado) {
  const eq = JSON.stringify(got) === JSON.stringify(esperado);
  if (eq) { console.log(`  ok  ${nome}`); return; }
  console.log(`  FALHA  ${nome}: got=${JSON.stringify(got)} esperado=${JSON.stringify(esperado)}`);
  falhas++;
}

const ROW = { produto_id: '501', nome: 'Camiseta Emaús G', ativo: true };
const VARS = [{ id: 5011, sku: 'CAM-EMAUS-G', nome: 'Tamanho:G', ativo: true, preco_cheio: 79.9, preco_promocional: null }];
const PAI = { id: 501, nome: 'Camiseta Emaús G', ativo: true, imagens: [] };

/** Monta um contexto vm com jsdom + mocks configuráveis, roda a fonte REAL de
    app-produto-editar.js (ou uma versão mutada, via `fonte`) e devolve o contexto (pra
    chamar as funções) + os registros dos mocks (chamadas de confirmarAcao/fetch). */
function montar({ fonte = srcPe, edicaoProduto = true, confirmar = true, fetchResposta = null } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const win = dom.window;
  const confirmarChamadas = [];
  const fetchChamadas = [];
  const ctx = {
    console,
    window: win,
    document: win.document,
    CSS: win.CSS || { escape: (s) => String(s) },
    confirmarAcao: (opts) => { confirmarChamadas.push(opts); return Promise.resolve(typeof confirmar === 'function' ? confirmar(opts) : confirmar); },
    lojaProxy: async () => ({ data: PAI }),
    fetch: async (url, opts) => {
      fetchChamadas.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null });
      if (fetchResposta) return fetchResposta(url, opts);
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  };
  win.__EDICAO_PRODUTO = edicaoProduto;
  win.__CSRF = 'csrf-teste';
  ctx.window.__EDICAO_PRODUTO = edicaoProduto;
  ctx.window.__CSRF = 'csrf-teste';
  vm.createContext(ctx);
  vm.runInContext(HELPERS + '\n' + fonte, ctx, { filename: 'app-produto-editar.js' });
  return { ctx, win, confirmarChamadas, fetchChamadas };
}

async function flush() { await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); }

// ---------- 1. botão só existe com window.__EDICAO_PRODUTO=true ----------
console.log('1. botão "Editar produto" só existe com __EDICAO_PRODUTO=true');
{
  const semFlag = montar({ edicaoProduto: false });
  check('sem a flag: nenhum HTML', semFlag.ctx.produtoEditarBtnHtml(), '');
  const comFlag = montar({ edicaoProduto: true });
  check('com a flag: botão existe', /data-produto-editar/.test(comFlag.ctx.produtoEditarBtnHtml()), true);
}

// ---------- helper: abre o modal e devolve o contexto pronto pra clicar ----------
async function abrirModalPreco({ confirmar = true, fetchResposta = null, fonte = srcPe } = {}) {
  const m = montar({ confirmar, fetchResposta, fonte });
  let reabrirChamado = 0;
  m.ctx.abrirEdicaoProduto(ROW, VARS, null, () => { reabrirChamado++; });
  await flush();
  return { ...m, get reabrirChamado() { return reabrirChamado; } };
}

// ---------- 2. confirmarAcao ANTES do fetch; cancelar barra o fetch ----------
console.log('2. salvar preço: confirmarAcao ANTES de qualquer fetch; cancelar barra o fetch');
{
  const m = await abrirModalPreco({ confirmar: false });
  const btn = m.win.document.querySelector('[data-pe-preco-salvar="0"]');
  assert.ok(btn, 'não achei o botão de salvar preço — montagem do modal mudou de forma?');
  btn.click();
  await flush();
  check('confirmarAcao foi chamado', m.confirmarChamadas.length, 1);
  check('cancelou -> NENHUM fetch saiu', m.fetchChamadas.length, 0);
}
{
  const m = await abrirModalPreco({ confirmar: true });
  const antesDoClique = m.confirmarChamadas.length;
  const btn = m.win.document.querySelector('[data-pe-preco-salvar="0"]');
  btn.click();
  // confirmarAcao ainda não resolveu no instante do clique síncrono — nenhum fetch pode
  // ter saído ANTES da confirmação (essa é a garantia que o Planejador pediu).
  check('no instante do clique, antes da Promise resolver: 0 fetch', m.fetchChamadas.length, 0);
  await flush();
  check('depois de confirmar: 1 fetch saiu', m.fetchChamadas.length, 1);
  check('confirmarAcao veio ANTES do fetch (ordem de registro)', m.confirmarChamadas.length > antesDoClique, true);
}

// ---------- 3. body do POST de preço; estoque exige motivo ----------
console.log('3. body do POST de preço (action/sku/produto_id/cheio numérico/csrf); estoque exige motivo');
{
  const m = await abrirModalPreco({ confirmar: true });
  const linha = m.win.document.querySelector('[data-pe-preco-i="0"]');
  linha.querySelector('[data-pe-cheio]').value = '99.90';
  linha.querySelector('[data-pe-promo]').value = '79.90';
  linha.querySelector('[data-pe-preco-salvar="0"]').click();
  await flush();
  const b = m.fetchChamadas[0] && m.fetchChamadas[0].body;
  check('fetch foi em api/produto_acoes.php', m.fetchChamadas[0].url, 'api/produto_acoes.php');
  check('action=preco', b && b.action, 'preco');
  check('sku vai no body', b && b.sku, 'CAM-EMAUS-G');
  check('produto_id = id da VARIAÇÃO (LI)', b && b.produto_id, 5011);
  check('cheio é NÚMERO', b && typeof b.cheio, 'number');
  check('cheio tem o valor certo', b && b.cheio, 99.9);
  check('promocional é NÚMERO', b && typeof b.promocional, 'number');
  check('csrf vai no body', b && b.csrf, 'csrf-teste');
}
{
  // estoque: sem motivo, o botão NÃO manda nada; com motivo, manda.
  const m = await abrirModalPreco({ confirmar: true });
  const linha = m.win.document.querySelector('[data-pe-estoque-i="0"]');
  linha.querySelector('[data-pe-balanco]').value = '12';
  linha.querySelector('[data-pe-motivo]').value = '';   // sem motivo
  linha.querySelector('[data-pe-estoque-salvar="0"]').click();
  await flush();
  check('sem motivo: NENHUM fetch saiu', m.fetchChamadas.length, 0);
  check('sem motivo: confirmarAcao nem chegou a ser chamado (validação é ANTES)', m.confirmarChamadas.length, 0);
  linha.querySelector('[data-pe-motivo]').value = 'contagem física';
  linha.querySelector('[data-pe-estoque-salvar="0"]').click();
  await flush();
  check('com motivo: 1 fetch saiu', m.fetchChamadas.length, 1);
  const b = m.fetchChamadas[0].body;
  check('action=estoque', b.action, 'estoque');
  check('motivo vai no body', b.motivo, 'contagem física');
  check('balanco é NÚMERO', typeof b.balanco, 'number');
}

// ---------- 4. sucesso recarrega a ficha; erro mostra a mensagem do servidor ----------
console.log('4. sucesso recarrega a ficha (chama `reabrir`); erro mostra a mensagem do servidor');
{
  const m = await abrirModalPreco({ confirmar: true, fetchResposta: () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }) });
  m.win.document.querySelector('[data-pe-preco-salvar="0"]').click();
  await flush();
  check('sucesso: reabrir() foi chamado (ficha recarrega)', m.reabrirChamado, 1);
  check('sucesso: o modal fechou', !!m.win.document.getElementById('produto-modal'), false);
}
{
  const m = await abrirModalPreco({ confirmar: true, fetchResposta: () => ({ ok: false, status: 400, json: async () => ({ ok: false, message: 'O preço promocional tem de ser menor que o cheio.' }) }) });
  m.win.document.querySelector('[data-pe-preco-salvar="0"]').click();
  await flush();
  check('erro: reabrir() NÃO foi chamado', m.reabrirChamado, 0);
  check('erro: modal continua aberto', !!m.win.document.getElementById('produto-modal'), true);
  check('erro: mensagem do servidor aparece no campo', m.win.document.getElementById('pe-modal-erro').textContent, 'O preço promocional tem de ser menor que o cheio.');
}

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
if (falhas) process.exit(1);

// ============================== MUTAÇÕES ==============================
console.log('\nMutação: tirar o confirmarAcao (salva direto, sem perguntar)');
{
  const mutada = srcPe.replace(
    /const ok = await confirmarAcao\(\{ titulo: `Mudar o preço[\s\S]*?if \(!ok\) return;\n/,
    ''
  );
  assert.notEqual(mutada, srcPe, 'mutação: não consegui tirar o confirmarAcao do handler de preço (o código mudou de forma?)');
  const m = await abrirModalPreco({ confirmar: false, fonte: mutada });   // confirmar:false — se o confirmarAcao ainda rodasse, cancelaria
  m.win.document.querySelector('[data-pe-preco-salvar="0"]').click();
  await flush();
  check('mutação: SEM confirmarAcao, o fetch saiu mesmo com confirmar=false', m.fetchChamadas.length, 1);
}

console.log('\nMutação: tirar a checagem de window.__EDICAO_PRODUTO');
{
  const mutada = srcPe.replace(
    "function produtoEditarBtnHtml() {\n  if (!window.__EDICAO_PRODUTO) return '';\n",
    'function produtoEditarBtnHtml() {\n'
  );
  assert.notEqual(mutada, srcPe, 'mutação: não consegui tirar a checagem da flag (o código mudou de forma?)');
  const m = montar({ edicaoProduto: false, fonte: mutada });
  check('mutação: SEM a checagem, o botão aparece mesmo com a flag desligada', /data-produto-editar/.test(m.ctx.produtoEditarBtnHtml()), true);
}

console.log('\nMutação: mandar o preço como STRING (não number)');
{
  const mutada = srcPe.replace(
    "const body = { action: 'preco', produto_id: v.id, sku: v.sku, cheio };",
    "const body = { action: 'preco', produto_id: v.id, sku: v.sku, cheio: cheioTxt };"
  );
  assert.notEqual(mutada, srcPe, 'mutação: não consegui trocar `cheio` por `cheioTxt` (o código mudou de forma?)');
  const m = await abrirModalPreco({ confirmar: true, fonte: mutada });
  m.win.document.querySelector('[data-pe-preco-salvar="0"]').click();
  await flush();
  const tipo = typeof m.fetchChamadas[0].body.cheio;
  check('mutação: cheio virou STRING (o teste 3 real pegaria isso)', tipo, 'string');
}

console.log('\nTudo certo (mutações confirmadas).');
