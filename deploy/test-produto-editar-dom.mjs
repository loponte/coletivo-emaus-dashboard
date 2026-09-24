/* Plano 297 ("Salvar tudo") — teste de DOM (jsdom, sem navegador) do modal "Editar
   produto" (web/app-produto-editar.js), reescrito do zero pro novo fluxo: UM botão só
   (#pe-salvar-tudo), diff contra o estado carregado, aba "todos"/"por tamanho" de
   preço, estoque inline, e falha PARCIAL que mantém o modal aberto. Carrega o ARQUIVO
   REAL inteiro num contexto vm+jsdom (document de verdade — createElement/click/
   propagação, não string reimplementada). esc/brl/nf/sizeLabel são extraídos por
   regex dos arquivos reais; confirmarAcao, lojaProxy e fetch são MOCKS que registram
   cada chamada.

   Cobre (pedido do Planejador, 24/09):
     1. botão "Editar produto" só existe com window.__EDICAO_PRODUTO=true;
     2. diff correto: nada mudou -> nenhum confirmarAcao/fetch; só o nome mudou -> o
        body do lote tem SÓ {nome}, nada de precos/estoques/ativo;
     3. confirmarAcao chamado ANTES do fetch; cancelar barra o fetch;
     4. aba "Todos os tamanhos" gera um item de preço por VARIAÇÃO com sku;
     5. aba "Por tamanho" gera um item só pra variação que mudou;
     6. estoque inline: editar o campo (que já mostra o atual) gera 1 item; motivo
        opcional só entra se preenchido;
     7. sucesso total: fecha o modal e chama `reabrir`; falha PARCIAL: o modal continua
        ABERTO, mostra os itens (ok/erro) e relê os valores atuais (lojaProxy de novo).
   + mutações: tirar a checagem de diff (POST sai sem mudar nada), tirar o
     confirmarAcao (POST sai sem confirmar).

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
function varsPadrao() {
  return [
    { id: 5011, sku: 'CAM-EMAUS-G', nome: 'Tamanho:G', ativo: true, preco_cheio: 79.9, preco_promocional: null, _qtd: 10 },
    { id: 5012, sku: 'CAM-EMAUS-M', nome: 'Tamanho:M', ativo: true, preco_cheio: 69.9, preco_promocional: null, _qtd: 5 },
  ];
}
const PAI = { id: 501, nome: 'Camiseta Emaús G', ativo: true, imagens: [] };

/** Monta um contexto vm com jsdom + mocks configuráveis, roda a fonte REAL (ou
    mutada, via `fonte`) e devolve o contexto + os registros dos mocks. */
function montar({ fonte = srcPe, edicaoProduto = true, confirmar = true, loteResposta = null } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const win = dom.window;
  const confirmarChamadas = [];
  const fetchChamadas = [];
  const lojaProxyChamadas = [];
  const ctx = {
    console, window: win, document: win.document,
    confirmarAcao: (opts) => { confirmarChamadas.push(opts); return Promise.resolve(typeof confirmar === 'function' ? confirmar(opts) : confirmar); },
    lojaProxy: async (path) => { lojaProxyChamadas.push(path); return { data: PAI }; },
    fetch: async (url, opts) => {
      fetchChamadas.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null });
      if (url.startsWith('api/produto_acoes.php') && loteResposta) return loteResposta(url, opts);
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  };
  win.__EDICAO_PRODUTO = edicaoProduto; win.__CSRF = 'csrf-teste';
  ctx.window.__EDICAO_PRODUTO = edicaoProduto; ctx.window.__CSRF = 'csrf-teste';
  vm.createContext(ctx);
  vm.runInContext(HELPERS + '\n' + fonte, ctx, { filename: 'app-produto-editar.js' });
  return { ctx, win, confirmarChamadas, fetchChamadas, lojaProxyChamadas };
}
async function flush() { await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); }

// ---------- 1. botão só existe com window.__EDICAO_PRODUTO=true ----------
console.log('1. botão "Editar produto" só existe com __EDICAO_PRODUTO=true');
{
  check('sem a flag: nenhum HTML', montar({ edicaoProduto: false }).ctx.produtoEditarBtnHtml(), '');
  check('com a flag: botão existe', /data-produto-editar/.test(montar({ edicaoProduto: true }).ctx.produtoEditarBtnHtml()), true);
}

async function abrirModal({ confirmar = true, loteResposta = null, fonte = srcPe, vars = varsPadrao() } = {}) {
  const m = montar({ confirmar, loteResposta, fonte });
  let reabrirChamado = 0;
  m.ctx.abrirEdicaoProduto(ROW, vars, null, () => { reabrirChamado++; });
  await flush();
  return { ...m, vars, get reabrirChamado() { return reabrirChamado; } };
}
const bodyDoLote = (m) => {
  const chamada = m.fetchChamadas.find((c) => c.url === 'api/produto_acoes.php' && c.body && c.body.action === 'lote');
  return chamada ? chamada.body : null;
};

// ---------- 2. diff correto ----------
console.log('2. diff: nada mudou -> nenhum confirmarAcao/fetch; só o nome -> body tem SÓ {nome}');
{
  const m = await abrirModal({ confirmar: true });
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  check('nada mudou: 0 confirmarAcao', m.confirmarChamadas.length, 0);
  check('nada mudou: 0 fetch', m.fetchChamadas.length, 0);
  check('nada mudou: mensagem de erro aparece', m.win.document.getElementById('pe-modal-erro').textContent, 'Nada foi alterado.');
}
{
  const m = await abrirModal({ confirmar: true });
  m.win.document.getElementById('pe-nome').value = 'Camiseta Emaús G Nova';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  const body = bodyDoLote(m);
  check('só o nome mudou: 1 fetch de lote', !!body, true);
  check('mudancas tem SÓ nome', Object.keys(body.mudancas).sort(), ['nome']);
  check('nome novo no body', body.mudancas.nome, 'Camiseta Emaús G Nova');
}

// ---------- 3. confirmarAcao ANTES do fetch; cancelar barra o fetch ----------
console.log('3. confirmarAcao ANTES do fetch; cancelar barra o fetch por completo');
{
  const m = await abrirModal({ confirmar: false });
  m.win.document.getElementById('pe-nome').value = 'Outro Nome';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  check('confirmarAcao foi chamado', m.confirmarChamadas.length, 1);
  check('cancelou -> NENHUM fetch saiu', m.fetchChamadas.length, 0);
}
{
  const m = await abrirModal({ confirmar: true });
  m.win.document.getElementById('pe-ativo').checked = false;
  const btn = m.win.document.getElementById('pe-salvar-tudo');
  btn.click();
  check('no instante síncrono do clique: 0 fetch (confirmarAcao ainda não resolveu)', m.fetchChamadas.length, 0);
  await flush();
  check('depois de confirmar: 1 fetch saiu', m.fetchChamadas.length, 1);
}

// ---------- 4. aba "Todos os tamanhos" gera um item por variação ----------
console.log('4. aba "Todos os tamanhos": um preço pra TODAS as variações com sku');
{
  const m = await abrirModal({ confirmar: true });
  m.win.document.getElementById('pe-todos-cheio').value = '99.90';
  m.win.document.getElementById('pe-todos-promo').value = '89.90';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  const body = bodyDoLote(m);
  check('aba todos: N variações -> N itens de preço', body.mudancas.precos.length, 2);
  check('aba todos: cheio igual pras duas', body.mudancas.precos.every((p) => p.cheio === 99.9), true);
  check('aba todos: sku de cada item preservado', body.mudancas.precos.map((p) => p.sku).sort(), ['CAM-EMAUS-G', 'CAM-EMAUS-M']);
}

// ---------- 5. aba "Por tamanho" gera um item só pra variação que mudou ----------
console.log('5. aba "Por tamanho": só a variação editada vira item');
{
  const m = await abrirModal({ confirmar: true });
  m.win.document.querySelector('[data-pe-preco-aba="tamanho"]').click();
  const linha = m.win.document.querySelector('[data-pe-preco-i="0"]');
  linha.querySelector('[data-pe-cheio]').value = '85.00';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  const body = bodyDoLote(m);
  check('por tamanho: 1 item só (a outra variação não mudou)', body.mudancas.precos.length, 1);
  check('por tamanho: é a variação certa', body.mudancas.precos[0].sku, 'CAM-EMAUS-G');
  check('por tamanho: valor novo', body.mudancas.precos[0].cheio, 85);
}

// ---------- 6. estoque inline + motivo opcional ----------
console.log('6. estoque inline (campo já mostra o atual); motivo só entra se preenchido');
{
  const m = await abrirModal({ confirmar: true });
  const inp = m.win.document.querySelector('[data-pe-estoque-i="0"] [data-pe-balanco]');
  check('estoque: campo já vem com o valor ATUAL (sem coluna Novo)', inp.value, '10');
  inp.value = '15';
  m.win.document.getElementById('pe-motivo').value = 'contagem';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  const body = bodyDoLote(m);
  check('estoque mudou: 1 item', body.mudancas.estoques.length, 1);
  check('estoque: balanco novo', body.mudancas.estoques[0].balanco, 15);
  check('motivo preenchido entra no body', body.mudancas.motivo, 'contagem');
  // Plano 297 (revisão do Planejador, bancada): a confirmação tem de mostrar o ANTES
  // (o físico já carregado), não só "→ N" — e o rótulo do TAMANHO, não o SKU cru.
  check('confirmação: estoque mostra "antes → depois" com o rótulo do tamanho', m.confirmarChamadas[0].texto.includes('Estoque G: 10 → 15 un'), true);
}
{
  const m = await abrirModal({ confirmar: true });
  const inp = m.win.document.querySelector('[data-pe-estoque-i="1"] [data-pe-balanco]');
  inp.value = '99';   // muda só o estoque, motivo fica em branco
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  const body = bodyDoLote(m);
  check('motivo vazio NÃO entra no body (backend usa o default)', 'motivo' in body.mudancas, false);
}

// ---------- 7. sucesso total fecha; falha PARCIAL mantém o modal ----------
console.log('7. sucesso total fecha o modal e recarrega; falha PARCIAL mantém o modal aberto');
{
  const m = await abrirModal({ confirmar: true, loteResposta: () => ({ ok: true, status: 200, json: async () => ({ ok: true, itens: [] }) }) });
  m.win.document.getElementById('pe-nome').value = 'Nome Sucesso Total';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  check('sucesso total: reabrir() foi chamado', m.reabrirChamado, 1);
  check('sucesso total: modal fechou', !!m.win.document.getElementById('produto-modal'), false);
}
{
  const itensParcial = [
    { tipo: 'nome', alvo: '501', ok: true, gravado: 'li' },
    { tipo: 'preco', alvo: 'CAM-EMAUS-M', ok: false, erro: 'O Bling recusou o vínculo da loja.' },
  ];
  const m = await abrirModal({ confirmar: true,
    loteResposta: () => ({ ok: true, status: 200, json: async () => ({ ok: false, itens: itensParcial }) }) });
  m.win.document.getElementById('pe-nome').value = 'Nome Falha Parcial';
  m.win.document.querySelector('[data-pe-preco-aba="tamanho"]').click();
  m.win.document.querySelector('[data-pe-preco-i="1"] [data-pe-cheio]').value = '50.00';
  const lojaProxyAntes = m.lojaProxyChamadas.length;
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush(); await flush();   // peRecarregarValoresAtuais tem uma volta extra de rede
  check('falha parcial: reabrir() NÃO foi chamado', m.reabrirChamado, 0);
  check('falha parcial: modal continua ABERTO', !!m.win.document.getElementById('produto-modal'), true);
  const resultado = m.win.document.getElementById('pe-lote-resultado').textContent;
  check('falha parcial: item ok aparece no resultado', resultado.includes('gravado'), true);
  check('falha parcial: mensagem do servidor aparece no resultado', resultado.includes('O Bling recusou o vínculo da loja.'), true);
  check('falha parcial: valores atuais foram RELIDOS (lojaProxy chamado de novo)', m.lojaProxyChamadas.length > lojaProxyAntes, true);
}

// ---------- 8/9. falha parcial de preço (revisão do Planejador, 24/09): o backend
// devolve `gravado` ('li'|'li+vinculo'|'li+vinculo+balcao') mesmo em item ok:false —
// ignorar isso faz a tela dizer "não foi gravada" quando o SITE JÁ MUDOU. ----------
console.log('8. falha parcial de preço: a mensagem conta o que JÁ mudou (gravado), não um genérico "falhou"');
{
  const m = await abrirModal({ confirmar: true });
  m.ctx.peMostrarResultadoParcial([{ tipo: 'preco', alvo: 'M', ok: false, erro: 'O Bling recusou o vínculo.', gravado: 'li' }]);
  const html = m.win.document.getElementById('pe-lote-resultado').innerHTML;
  check('gravado=li: diz que mudou só no site', /mudou só no site/.test(html), true);
  check('gravado=li: avisa que site e Bling ficaram DIFERENTES', /site e Bling estão com preços diferentes/.test(html), true);
  check('gravado=li: NÃO usa o genérico "— falhou" pra este item', /Preço M<\/b> — <span[^>]*>falhou/.test(html), false);
}
{
  const m = await abrirModal({ confirmar: true });
  m.ctx.peMostrarResultadoParcial([{ tipo: 'preco', alvo: 'G', ok: false, erro: 'O balcão recusou.', gravado: 'li+vinculo' }]);
  const html = m.win.document.getElementById('pe-lote-resultado').innerHTML;
  check('gravado=li+vinculo: diz que mudou no site E na loja do Bling', /mudou no site e na loja do Bling/.test(html), true);
  check('gravado=li+vinculo: diz que faltou o balcão', /faltou o balcão/.test(html), true);
}
console.log('9. título distingue "parcial" (já mudou algo) de "não foi gravada" (nada mudou)');
{
  const m = await abrirModal({ confirmar: true });
  m.ctx.peMostrarResultadoParcial([{ tipo: 'nome', alvo: '501', ok: true }, { tipo: 'preco', alvo: 'M', ok: false, erro: 'x', gravado: 'li' }]);
  const titulo = m.win.document.querySelector('#pe-lote-resultado p').textContent;
  check('título usa "parcial" pro item que já gravou algo', /parcial/.test(titulo), true);
  check('título NÃO chama de "não foi gravada" um item PARCIAL', /não foi gravada/.test(titulo), false);
}
{
  // sem `gravado` (SKU sem vínculo, LI fora do ar): continua "não foi gravada" de verdade.
  const m = await abrirModal({ confirmar: true });
  m.ctx.peMostrarResultadoParcial([{ tipo: 'preco', alvo: 'GG', ok: false, erro: 'SKU não encontrado no Bling.' }]);
  const titulo = m.win.document.querySelector('#pe-lote-resultado p').textContent;
  check('sem gravado: continua "não foi gravada" (falha TOTAL de verdade)', /não foi gravada/.test(titulo), true);
}

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
if (falhas) process.exit(1);

// ============================== MUTAÇÕES ==============================
console.log('\nMutação: tirar a checagem de "nada mudou" — POST sai mesmo sem editar nada');
{
  const mutada = srcPe.replace(
    "function peTemMudancas(mudancas) {\n  return !!(mudancas.nome || mudancas.ativo !== undefined\n    || (mudancas.precos && mudancas.precos.length) || (mudancas.estoques && mudancas.estoques.length));\n}",
    'function peTemMudancas(mudancas) {\n  return true;   /* MUTAÇÃO: sempre "tem mudança" */\n}'
  );
  assert.notEqual(mutada, srcPe, 'mutação: não consegui neutralizar peTemMudancas() (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: true, fonte: mutada });
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  check('mutação: SEM a checagem de diff, o fetch saiu mesmo sem editar nada', m.fetchChamadas.length, 1);
}

console.log('\nMutação: tirar o confirmarAcao de peSalvarTudo — POST sai sem confirmar');
{
  const mutada = srcPe.replace(
    "  const resumo = peResumoMudancas(mudancas, vars);\n  const ok = await confirmarAcao({ titulo: 'Salvar tudo', texto: resumo, continuar: 'Salvar tudo' });\n  if (!ok) return;\n",
    '  /* MUTAÇÃO: sem confirmarAcao */\n'
  );
  assert.notEqual(mutada, srcPe, 'mutação: não consegui tirar o confirmarAcao de peSalvarTudo (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: false, fonte: mutada });   // confirmar:false — se ainda rodasse, cancelaria
  m.win.document.getElementById('pe-nome').value = 'Nome Mutação';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  check('mutação: SEM confirmarAcao, o fetch saiu mesmo com confirmar=false', m.fetchChamadas.length, 1);
}

console.log('\nMutação: ignorar `gravado` no resultado parcial — volta a dizer "não foi gravada" pro item que já mudou o site');
{
  const mutada = srcPe.replace(
    "const ehParcial = (it) => !it.ok && it.tipo === 'preco' && (it.gravado === 'li' || it.gravado === 'li+vinculo');",
    'const ehParcial = (it) => false;   /* MUTAÇÃO: ignora o campo `gravado` */'
  );
  assert.notEqual(mutada, srcPe, 'mutação: não consegui neutralizar ehParcial() (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: true, fonte: mutada });
  m.ctx.peMostrarResultadoParcial([{ tipo: 'preco', alvo: 'M', ok: false, erro: 'O Bling recusou o vínculo.', gravado: 'li' }]);
  const html = m.win.document.getElementById('pe-lote-resultado').innerHTML;
  const titulo = m.win.document.querySelector('#pe-lote-resultado p').textContent;
  check('mutação: SEM checar `gravado`, some o aviso "mudou só no site"', /mudou só no site/.test(html), false);
  check('mutação: SEM checar `gravado`, o título volta a chamar de "não foi gravada" (o defeito que o Planejador achou)', /não foi gravada/.test(titulo), true);
}

console.log('\nMutação: tirar o "antes" do resumo de estoque — a confirmação volta a mostrar só "→ N"');
{
  const mutada = srcPe.replace(
    "linhas.push(`Estoque ${sizeLabel(v)}: ${antes} → ${nf(e.balanco)} un (Bling; chega ao site em minutos)`);",
    'linhas.push(`Estoque ${esc(e.sku)}: → ${nf(e.balanco)} un (Bling; chega ao site em minutos)`);   /* MUTAÇÃO: sem antes, com SKU cru */'
  );
  assert.notEqual(mutada, srcPe, 'mutação: não consegui tirar o "antes" do resumo de estoque (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: true, fonte: mutada });
  const inp = m.win.document.querySelector('[data-pe-estoque-i="0"] [data-pe-balanco]');
  inp.value = '15';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  check('mutação: SEM o "antes", a confirmação some (o teste real pegaria)', m.confirmarChamadas[0].texto.includes('Estoque G: 10 → 15 un'), false);
}

console.log('\nTudo certo (mutações confirmadas).');
