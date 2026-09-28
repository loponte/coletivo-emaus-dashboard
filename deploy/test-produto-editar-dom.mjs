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
     10. aba padrão (Plano 301): "Todos" quando os preços batem, "Por tamanho" quando diferem;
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
function montar({ fonte = srcPe, edicaoProduto = true, confirmar = true, loteResposta = null, origemResposta = {} } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const win = dom.window;
  const confirmarChamadas = [];
  const fetchChamadas = [];
  const lojaProxyChamadas = [];
  const ctx = {
    console, window: win, document: win.document, Event: win.Event,
    confirmarAcao: (opts) => { confirmarChamadas.push(opts); return Promise.resolve(typeof confirmar === 'function' ? confirmar(opts) : confirmar); },
    lojaProxy: async (path) => { lojaProxyChamadas.push(path); return { data: PAI }; },
    fetch: async (url, opts) => {
      // Plano 298 (item d) — peCarregarCorpo() sempre consulta a origem do estoque
      // (formato/componente) pra cada variação; é um GET de leitura à parte, alheio
      // ao que estes testes de fluxo do "Salvar tudo" verificam — não entra na
      // contagem de fetchChamadas (senão "0 fetch"/"1 fetch" quebrariam à toa).
      if (url.startsWith('api/produto_estoque_origem.php')) return { ok: true, status: 200, json: async () => ({ ok: true, origem: origemResposta }) };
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

async function abrirModal({ confirmar = true, loteResposta = null, fonte = srcPe, vars = varsPadrao(), origemResposta = {} } = {}) {
  const m = montar({ confirmar, loteResposta, fonte, origemResposta });
  let reabrirChamado = 0;
  m.ctx.abrirEdicaoProduto(ROW, vars, null, () => { reabrirChamado++; });
  await flush();
  return { ...m, vars, get reabrirChamado() { return reabrirChamado; } };
}
// o lote que GRAVA — o dry_run da prévia de reservas (Plano 304-B) sai antes e não conta
const bodyDoLote = (m) => {
  const chamada = m.fetchChamadas.find((c) => c.url === 'api/produto_acoes.php' && c.body && c.body.action === 'lote' && !c.body.dry_run);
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
  m.win.document.querySelector('[data-pe-preco-aba="todos"]').click();   // varsPadrao() diverge -> abre em "Por tamanho" (Plano 301)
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
  // (o estoque já carregado), não só "→ N" — e o rótulo do TAMANHO, não o SKU cru.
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
  // Plano 298: balcão SEMPRE primeiro — se ele gravou e o desfazer FALHOU depois de
  // site+loja recusarem, o item fica com balcão E site diferentes (o pior caso).
  const m = await abrirModal({ confirmar: true });
  m.ctx.peMostrarResultadoParcial([{ tipo: 'preco', alvo: 'G', ok: false, erro: 'O Bling recusou o vínculo.', gravado: 'balcao+li' }]);
  const html = m.win.document.getElementById('pe-lote-resultado').innerHTML;
  check('gravado=balcao+li: diz que o balcão e o site mudaram', /mudou o balcão e o site/.test(html), true);
  check('gravado=balcao+li: diz que o desfazer FALHOU', /desfazer do balcão FALHOU/.test(html), true);
}
{
  // Plano 298: só o balcão ficou diferente (site nem chegou a ser tentado — o balcão
  // gravou, mas o desfazer falhou antes mesmo de tentar o site... não, este caso é
  // hipotético de defesa: o backend real só chega em 'balcao' quando o SITE falha e
  // o desfazer também falha. Testa que a mensagem nomeia o risco mesmo assim.
  const m = await abrirModal({ confirmar: true });
  m.ctx.peMostrarResultadoParcial([{ tipo: 'preco', alvo: 'P', ok: false, erro: 'A Loja Integrada recusou.', gravado: 'balcao' }]);
  const html = m.win.document.getElementById('pe-lote-resultado').innerHTML;
  check('gravado=balcao: diz que SÓ o balcão mudou', /mudou SÓ o balcão/.test(html), true);
  check('gravado=balcao: diz que o desfazer FALHOU', /desfazer FALHOU/.test(html), true);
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

// ---------- 10/11/12. Plano 298 (incidente de 24/09): aba padrão, pré-preenchimento e
// aviso de "muda N tamanhos" — o Loponte digitou no campo vazio "—" da aba "Todos os
// tamanhos" (que era o padrão) achando que era o PP, e mudou 5 tamanhos de uma vez. ----------
const VARS_IGUAIS_301 = () => [
  { id: 6101, sku: 'FREEDOM-P', nome: 'Tamanho:P', ativo: true, preco_cheio: 178, preco_promocional: null, _qtd: 3 },
  { id: 6102, sku: 'FREEDOM-M', nome: 'Tamanho:M', ativo: true, preco_cheio: '178.00', preco_promocional: null, _qtd: 4 },
  { id: 6103, sku: 'FREEDOM-G', nome: 'Tamanho:G', ativo: true, preco_cheio: 178, preco_promocional: null, _qtd: 2 },
];
const abaSelecionada = (m) => m.win.document.querySelector('[data-pe-preco-aba][aria-selected="true"]').dataset.pePrecoAba;
// Plano 301 (pedido do Loponte, 25/09): a aba padrão volta a ser "Todos os tamanhos" QUANDO os
// preços batem (o campo nasce com o preço que já vale pra todos) e fica "Por tamanho" quando
// diferem ou não foram lidos (ali a aba "Todos" nasceria vazia — o cenário do incidente).
console.log('10a. preços IGUAIS entre tamanhos: abre em "Todos os tamanhos", campo pré-preenchido; sem digitar = nada alterado');
{
  const m = await abrirModal({ confirmar: true, vars: VARS_IGUAIS_301() });
  check('aba "Todos os tamanhos" nasce SELECIONADA', abaSelecionada(m), 'todos');
  check('o painel "Todos" nasce VISÍVEL e o "Por tamanho" ESCONDIDO',
    [m.win.document.querySelector('[data-pe-aba-painel="todos"]').hidden, m.win.document.querySelector('[data-pe-aba-painel="tamanho"]').hidden], [false, true]);
  check('campo "todos" já vem com o preço de todos (178.00), nunca vazio/"—"', m.win.document.getElementById('pe-todos-cheio').value, '178.00');
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  check('sem digitar nada: "Nada foi alterado." e nenhum POST', [m.win.document.getElementById('pe-modal-erro').textContent, m.fetchChamadas.length], ['Nada foi alterado.', 0]);
}
console.log('10b. preços DIFERENTES entre tamanhos: abre em "Por tamanho", cada campo com o preço atual');
{
  const m = await abrirModal({ confirmar: true });   // varsPadrao(): G=79.9, M=69.9
  check('aba "Por tamanho" nasce SELECIONADA', abaSelecionada(m), 'tamanho');
  check('o painel "Por tamanho" nasce VISÍVEL e o "Todos" ESCONDIDO',
    [m.win.document.querySelector('[data-pe-aba-painel="tamanho"]').hidden, m.win.document.querySelector('[data-pe-aba-painel="todos"]').hidden], [false, true]);
  check('campo do tamanho G já vem com o preço ATUAL (79.90)', m.win.document.querySelector('[data-pe-preco-i="0"] [data-pe-cheio]').value, '79.90');
}
{
  const vars = VARS_IGUAIS_301(); vars[1].preco_promocional = 148;   // mesmo cheio, promocional diferente num tamanho
  const m = await abrirModal({ confirmar: true, vars });
  check('mesmo cheio mas PROMOCIONAL diferente: também abre em "Por tamanho"', abaSelecionada(m), 'tamanho');
}
{
  const vars = VARS_IGUAIS_301().map((v) => ({ ...v, preco_cheio: null }));   // preço não lido (falha de rede na ficha)
  const m = await abrirModal({ confirmar: true, vars });
  check('preço NÃO lido em nenhum tamanho: abre em "Por tamanho" (a aba "Todos" nasceria vazia com "—")', abaSelecionada(m), 'tamanho');
}
console.log('10c. na aba padrão "Todos", digitar um valor e salvar pede a confirmação VERMELHA "Mudar N tamanhos"');
{
  const m = await abrirModal({ confirmar: true, vars: VARS_IGUAIS_301() });
  m.win.document.getElementById('pe-todos-cheio').value = '188.00';   // SEM clicar na aba: é a padrão
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  const conf = m.confirmarChamadas[0] || {};
  check('confirmação: "Mudar 3 tamanhos", marcada como perigo', [conf.continuar, conf.perigo], ['Mudar 3 tamanhos', true]);
}
console.log('11. aba "Todos os tamanhos": pré-preenche quando os tamanhos CONCORDAM; avisa (sem "—") quando DIVERGEM');
{
  // varsPadrao() tem G=79.9 e M=69.9 — DIVERGEM de propósito.
  const m = await abrirModal({ confirmar: true });
  const cheioTodos = m.win.document.getElementById('pe-todos-cheio');
  check('preços DIVERGENTES: campo "todos" fica VAZIO (não pré-preenche um valor que não existe)', cheioTodos.value, '');
  check('preços DIVERGENTES: NÃO usa "—" como placeholder (é isso que confundiu no incidente)', cheioTodos.placeholder, 'preços diferentes entre tamanhos');
  const painelTodos = m.win.document.querySelector('[data-pe-aba-painel="todos"]').innerHTML;
  check('preços DIVERGENTES: aviso explícito aparece no painel', /DIFERENTES entre si/.test(painelTodos), true);
}
{
  const varsIguais = [
    { id: 6001, sku: 'CAM-IGUAL-P', nome: 'Tamanho:P', ativo: true, preco_cheio: 59.9, preco_promocional: null, _qtd: 3 },
    { id: 6002, sku: 'CAM-IGUAL-M', nome: 'Tamanho:M', ativo: true, preco_cheio: 59.9, preco_promocional: null, _qtd: 4 },
  ];
  const m = await abrirModal({ confirmar: true, vars: varsIguais });
  const cheioTodos = m.win.document.getElementById('pe-todos-cheio');
  check('preços IGUAIS entre tamanhos: aba "todos" vem PRÉ-PREENCHIDA com o valor', cheioTodos.value, '59.90');
  // sem tocar no campo pré-preenchido, "Salvar tudo" não pode mandar nada (é o MESMO valor).
  m.win.document.querySelector('[data-pe-preco-aba="todos"]').click();
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  check('pré-preenchido sem editar: NÃO conta como mudança (peTemMudancas)', m.win.document.getElementById('pe-modal-erro').textContent, 'Nada foi alterado.');
}
console.log('12. confirmação GRITA quando muda MAIS DE 1 tamanho; com 1 tamanho, fica normal');
{
  const varsIguais = [
    { id: 6001, sku: 'CAM-IGUAL-P', nome: 'Tamanho:P', ativo: true, preco_cheio: 59.9, preco_promocional: null, _qtd: 3 },
    { id: 6002, sku: 'CAM-IGUAL-M', nome: 'Tamanho:M', ativo: true, preco_cheio: 59.9, preco_promocional: null, _qtd: 4 },
  ];
  const m = await abrirModal({ confirmar: true, vars: varsIguais });
  m.win.document.querySelector('[data-pe-preco-aba="todos"]').click();
  m.win.document.getElementById('pe-todos-cheio').value = '65.00';   // muda os 2 tamanhos de uma vez
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  const conf = m.confirmarChamadas[0];
  check('N>1: título/rótulo avisa quantos tamanhos', conf.continuar, 'Mudar 2 tamanhos');
  check('N>1: texto nomeia os tamanhos', /muda o preço de 2 tamanhos \(P, M\)/.test(conf.texto), true);
  check('N>1: confirmarAcao marcado como perigo (botão vermelho)', conf.perigo, true);
}
{
  const m = await abrirModal({ confirmar: true });   // varsPadrao diverge — só edita 1 tamanho, "por tamanho"
  m.win.document.querySelector('[data-pe-preco-i="0"] [data-pe-cheio]').value = '85.00';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  const conf = m.confirmarChamadas[0];
  check('N=1: continua "Salvar tudo" (sem grito)', conf.continuar, 'Salvar tudo');
  check('N=1: sem o aviso de vários tamanhos no texto', /muda o preço de/.test(conf.texto), false);
}

// ---------- 13. Plano 303: estampa de COMPOSIÇÃO (formato 'E') tem estoque EDITÁVEL ----------
// (o 298 (d) travava o campo e mandava ajustar a camiseta lisa; o 303 troca a estampa para
// estoque próprio no Bling ao gravar). A 1ª vez (tipo_estoque 'V' ou não lido) ganha UMA
// linha discreta na confirmação; estampa já 'F' e produto simples, nenhuma.
const NOTA_303 = 'Este produto passa a ter estoque próprio (deixa de acompanhar a camiseta base).';
const varsEstampa303 = () => [
  { id: 7001, sku: 'CAM-COMPOSTO-G', nome: 'Tamanho:G', ativo: true, preco_cheio: 89.9, preco_promocional: null, _qtd: 12 },
  { id: 7002, sku: 'CAM-COMPOSTO-M', nome: 'Tamanho:M', ativo: true, preco_cheio: 89.9, preco_promocional: null, _qtd: 7 },
];
const origem303 = (tipo) => ({ 'CAM-COMPOSTO-G': { formato: 'E', componente: { id: 3001, codigo: 'COD2022-pp', nome: 'Camiseta Lisa Branca PP' }, tipo_estoque: tipo } });
async function salvarEstoque303(m, sku, valor) {
  m.win.document.querySelector(`[data-pe-estoque-i][data-pe-sku="${sku}"] [data-pe-balanco]`).value = valor;
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  return m.confirmarChamadas[0] || {};
}
console.log('13a. estampa \'E\' ainda acompanhando a lisa (tipo_estoque V): campo NORMAL; salvar mostra a linha do estoque próprio');
{
  const m = await abrirModal({ confirmar: true, vars: varsEstampa303(), origemResposta: origem303('V') });
  const inp = m.win.document.querySelector('[data-pe-estoque-i][data-pe-sku="CAM-COMPOSTO-G"] [data-pe-balanco]');
  check('estampa: tem o campo normal, habilitado, com o estoque atual (12)', [!!inp, inp && inp.disabled, inp && inp.value], [true, false, '12']);
  const zona = m.win.document.querySelector('[data-pe-zona="estoque"]').textContent;
  check('estampa: sem o aviso "vem da camiseta lisa" e sem o atalho "Abrir ficha"', [/camiseta lisa/i.test(zona), /Abrir ficha/.test(zona), !!m.win.document.querySelector('[data-pe-abrir-componente], [data-pe-estoque-bloqueado]')], [false, false, false]);
  const conf = await salvarEstoque303(m, 'CAM-COMPOSTO-G', '20');
  check('confirmação: a linha discreta aparece (e só ela — nada de detalhe técnico)', conf.nota, NOTA_303);
  check('lote: o estoque da estampa SAI (o servidor faz a troca)', (bodyDoLote(m).mudancas.estoques || []).map((e) => [e.sku, e.balanco]), [['CAM-COMPOSTO-G', 20]]);
}
console.log('13b. estampa já com estoque próprio (tipo_estoque F): salvar NÃO mostra a linha');
{
  const m = await abrirModal({ confirmar: true, vars: varsEstampa303(), origemResposta: origem303('F') });
  const conf = await salvarEstoque303(m, 'CAM-COMPOSTO-G', '20');
  check('estampa F: sem nota', conf.nota, '');
}
console.log('13c. tipo_estoque não lido (null): conta como V — mostra a linha (lado seguro)');
{
  const m = await abrirModal({ confirmar: true, vars: varsEstampa303(), origemResposta: origem303(null) });
  const conf = await salvarEstoque303(m, 'CAM-COMPOSTO-G', '20');
  check('tipo null: a linha aparece', conf.nota, NOTA_303);
}
console.log('13d. só o tamanho SIMPLES mudou (a estampa V ficou igual): sem a linha');
{
  const m = await abrirModal({ confirmar: true, vars: varsEstampa303(), origemResposta: origem303('V') });
  const conf = await salvarEstoque303(m, 'CAM-COMPOSTO-M', '9');
  check('estampa intocada: sem nota', conf.nota, '');
}


// ---------- 14. Plano 304-B: número único — prévia das reservas antes da confirmação ----------
// A pessoa digita o estoque que quer VER. Antes de confirmar, a tela pede a conta ao servidor
// (lote com dry_run, só os estoques) e, se houver reservas, a confirmação diz em UMA linha,
// sem jargão físico/virtual e sem sugerir baixa. Depois de gravar, se o número relido for
// outro (entrou um pedido no meio), o modal fica aberto com o aviso.
const NOTA_RES_3 = '3 peças estão reservadas em pedidos em aberto — o Bling fica com 3 a mais guardadas para eles.';
const respLote304 = ({ previa, grava }) => (url, opts) => {
  const b = JSON.parse(opts.body);
  const j = b.dry_run ? previa(b) : grava(b);
  return { ok: true, status: 200, json: async () => j };
};
const previaCom = (res) => (b) => ({ ok: true, itens: b.mudancas.estoques.map((e) => ({ tipo: 'estoque', alvo: e.sku, ok: true,
  conta: { estoque: e.balanco, reservas: res[e.sku] ?? 0 } })) });
const gravaCom = (real = {}) => (b) => {
  const itens = (b.mudancas.estoques || []).map((e) => {
    const r = real[e.sku] ?? e.balanco;
    return { tipo: 'estoque', alvo: e.sku, ok: true, estoque_real: r, aviso: r === e.balanco ? null : `Entrou um pedido agora; o estoque ficou ${r}.` };
  });
  return { ok: true, itens };
};
async function salvar304(m, valores) {
  for (const [i, v] of Object.entries(valores)) m.win.document.querySelector(`[data-pe-estoque-i="${i}"] [data-pe-balanco]`).value = v;
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush(); await flush(); await flush();
}
const lotes304 = (m) => m.fetchChamadas.filter((c) => c.url === 'api/produto_acoes.php' && c.body && c.body.action === 'lote');
async function cenario304a(fonte = srcPe) {
  const m = await abrirModal({ confirmar: true, fonte, loteResposta: respLote304({ previa: previaCom({ 'CAM-EMAUS-G': 3 }), grava: gravaCom() }) });
  await salvar304(m, { 0: '15' });
  return m;
}
console.log('14a. 3 reservas: a prévia (dry_run) sai ANTES da confirmação e a nota diz em uma linha');
{
  const m = await cenario304a();
  const l = lotes304(m);
  check('prévia: 1º lote é dry_run só com os estoques', [l[0] && l[0].body.dry_run, l[0] && Object.keys(l[0].body.mudancas)], [true, ['estoques']]);
  check('confirmação: a linha das reservas, exata', m.confirmarChamadas[0] && m.confirmarChamadas[0].nota, NOTA_RES_3);
  check('confirmação: sem físico/virtual e sem sugerir baixa', /f[íi]sico|virtual|baixa/i.test(JSON.stringify(m.confirmarChamadas[0] || {})), false);
  check('gravação: o 2º lote grava (sem dry_run) o número digitado', [l.length, l[1] && !l[1].body.dry_run, l[1] && l[1].body.mudancas.estoques[0].balanco], [2, true, 15]);
  check('sem aviso: o modal fecha e a ficha recarrega', [m.reabrirChamado, !!m.win.document.getElementById('produto-modal')], [1, false]);
}
console.log('14b. 1 reserva: singular');
{
  const m = await abrirModal({ confirmar: true, loteResposta: respLote304({ previa: previaCom({ 'CAM-EMAUS-G': 1 }), grava: gravaCom() }) });
  await salvar304(m, { 0: '15' });
  check('nota no singular', m.confirmarChamadas[0] && m.confirmarChamadas[0].nota, '1 peça está reservada em pedidos em aberto — o Bling fica com 1 a mais guardada para eles.');
}
console.log('14c. sem reservas: nenhuma linha');
{
  const m = await abrirModal({ confirmar: true, loteResposta: respLote304({ previa: previaCom({}), grava: gravaCom() }) });
  await salvar304(m, { 0: '15' });
  check('reservas 0: nota vazia', m.confirmarChamadas[0] && m.confirmarChamadas[0].nota, '');
}
console.log('14d. dois tamanhos com reservas (2 + 1): a linha soma');
{
  const m = await abrirModal({ confirmar: true, loteResposta: respLote304({ previa: previaCom({ 'CAM-EMAUS-G': 2, 'CAM-EMAUS-M': 1 }), grava: gravaCom() }) });
  await salvar304(m, { 0: '15', 1: '7' });
  check('soma das reservas', m.confirmarChamadas[0] && m.confirmarChamadas[0].nota, NOTA_RES_3);
}
console.log('14e. a prévia falhou (Bling não respondeu): nada de confirmação, nada gravado');
{
  const m = await abrirModal({ confirmar: true, loteResposta: respLote304({
    previa: (b) => ({ ok: false, itens: [{ tipo: 'estoque', alvo: 'CAM-EMAUS-G', ok: false, erro: 'Não consegui ler o estoque atual no Bling; nada foi gravado.' }] }),
    grava: gravaCom() }) });
  await salvar304(m, { 0: '15' });
  check('prévia falhou: 0 confirmação e só o dry_run saiu', [m.confirmarChamadas.length, lotes304(m).length, bodyDoLote(m)], [0, 1, null]);
  check('prévia falhou: a mensagem aparece', m.win.document.getElementById('pe-modal-erro').textContent.includes('Não consegui ler o estoque atual no Bling'), true);
}
console.log('14f. cancelar depois da prévia: só o dry_run saiu');
{
  const m = await abrirModal({ confirmar: false, loteResposta: respLote304({ previa: previaCom({ 'CAM-EMAUS-G': 3 }), grava: gravaCom() }) });
  await salvar304(m, { 0: '15' });
  check('cancelou: nenhuma gravação', [lotes304(m).length, bodyDoLote(m)], [1, null]);
}
async function cenario304g(fonte = srcPe) {
  const m = await abrirModal({ confirmar: true, fonte, loteResposta: respLote304({ previa: previaCom({ 'CAM-EMAUS-G': 3 }), grava: gravaCom({ 'CAM-EMAUS-G': 14 }) }) });
  await salvar304(m, { 0: '15' });
  await flush();
  return m;
}
console.log('14g. entrou um pedido no meio (relido 14, pedido 15): o modal fica aberto com o aviso');
{
  const m = await cenario304g();
  const res = m.win.document.getElementById('pe-lote-resultado').textContent;
  check('aviso: modal continua aberto, sem recarregar a ficha', [!!m.win.document.getElementById('produto-modal'), m.reabrirChamado], [true, 0]);
  check('aviso: "entrou um pedido agora; o estoque ficou 14"', res.includes('Entrou um pedido agora; o estoque ficou 14.'), true);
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
    "  const resumo = peResumoMudancas(mudancas, vars);\n  const aviso = peAvisoVariosTamanhos(mudancas, vars);\n  const ok = await confirmarAcao({\n    titulo: aviso ? `Mudar ${aviso.n} tamanhos` : 'Salvar tudo',\n    texto: (aviso ? aviso.texto : '') + resumo,\n    nota: [peNotaEstoqueProprio(mudancas), peNotaReservas(reservas)].filter(Boolean).join(' '),\n    continuar: aviso ? aviso.rotulo : 'Salvar tudo',\n    perigo: !!aviso,\n  });\n  if (!ok) return;\n",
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
    "const ehParcial = (it) => !it.ok && it.tipo === 'preco' && !!it.gravado;",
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

const ABA_PADRAO_REAL = "  PE_ABA_PRECO = peAbaPadrao(vars);   // Plano 301: \"Todos\" se os preços batem, \"Por tamanho\" se diferem (ver a declaração)";
console.log('\nMutação (Plano 301): sempre "Por tamanho" — reprova o 10a');
{
  const mutada = srcPe.replace(ABA_PADRAO_REAL, "  PE_ABA_PRECO = 'tamanho';   /* MUTAÇÃO: sempre Por tamanho (o padrão do 298) */");
  assert.notEqual(mutada, srcPe, 'mutação: não achei a linha do peAbaPadrao em abrirEdicaoProduto (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: true, fonte: mutada, vars: VARS_IGUAIS_301() });
  check('mutação: com preços IGUAIS a aba abre em "tamanho" — o 10a (espera "todos") reprovaria', abaSelecionada(m), 'tamanho');
}
console.log('\nMutação (Plano 301): sempre "Todos os tamanhos" — reprova o 10b (volta o cenário do incidente)');
{
  const mutada = srcPe.replace(ABA_PADRAO_REAL, "  PE_ABA_PRECO = 'todos';   /* MUTAÇÃO: sempre Todos, mesmo com preços diferentes */");
  assert.notEqual(mutada, srcPe, 'mutação: não achei a linha do peAbaPadrao em abrirEdicaoProduto (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: true, fonte: mutada });
  check('mutação: com preços DIFERENTES a aba abre em "todos", com o campo vazio — o 10b (espera "tamanho") reprovaria',
    [abaSelecionada(m), m.win.document.getElementById('pe-todos-cheio').value], ['todos', '']);
}
console.log('\nMutação (Plano 301): sem exigir cheio lido — preço não lido abre em "Todos" vazio');
{
  const mutada = srcPe.replace("const iguais = cheios[0] !== null && cheios.every(", "const iguais = cheios.every(");
  assert.notEqual(mutada, srcPe, 'mutação: não achei a exigência de cheio lido em peAbaPadrao (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: true, fonte: mutada, vars: VARS_IGUAIS_301().map((v) => ({ ...v, preco_cheio: null })) });
  check('mutação: sem a exigência, preço não lido abre em "todos" com o campo vazio — o 10b (3º caso) reprovaria',
    [abaSelecionada(m), m.win.document.getElementById('pe-todos-cheio').value], ['todos', '']);
}

console.log('\nMutação (Plano 298): ignorar N>1 tamanhos — a confirmação para de gritar');
{
  const mutada = srcPe.replace(
    'function peAvisoVariosTamanhos(mudancas, vars) {\n  const n = (mudancas.precos || []).length;\n  if (n <= 1) return null;',
    'function peAvisoVariosTamanhos(mudancas, vars) {\n  return null;   /* MUTAÇÃO: nunca avisa, mesmo com N>1 */\n  const n = (mudancas.precos || []).length;\n  if (n <= 1) return null;'
  );
  assert.notEqual(mutada, srcPe, 'mutação: não consegui neutralizar peAvisoVariosTamanhos() (o código mudou de forma?)');
  const varsIguais = [
    { id: 6001, sku: 'CAM-IGUAL-P', nome: 'Tamanho:P', ativo: true, preco_cheio: 59.9, preco_promocional: null, _qtd: 3 },
    { id: 6002, sku: 'CAM-IGUAL-M', nome: 'Tamanho:M', ativo: true, preco_cheio: 59.9, preco_promocional: null, _qtd: 4 },
  ];
  const m = await abrirModal({ confirmar: true, fonte: mutada, vars: varsIguais });
  m.win.document.querySelector('[data-pe-preco-aba="todos"]').click();
  m.win.document.getElementById('pe-todos-cheio').value = '65.00';
  m.win.document.getElementById('pe-salvar-tudo').click();
  await flush();
  check('mutação: SEM o aviso, muda 2 tamanhos e o botão continua "Salvar tudo" (o grito sumiu)',
    m.confirmarChamadas[0].continuar, 'Salvar tudo');
}

const NOTA_REAL_303 = "    return !!o && o.formato === 'E' && o.tipo_estoque !== 'F';";
console.log('\nMutação (Plano 303): a linha aparece também para estampa JÁ própria (F) — reprova o 13b');
{
  const mutada = srcPe.replace(NOTA_REAL_303, "    return !!o && o.formato === 'E';   /* MUTAÇÃO: ignora tipo_estoque */");
  assert.notEqual(mutada, srcPe, 'mutação: não achei a regra de peNotaEstoqueProprio (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: true, fonte: mutada, vars: varsEstampa303(), origemResposta: origem303('F') });
  const conf = await salvarEstoque303(m, 'CAM-COMPOSTO-G', '20');
  check('mutação: estampa F ganha a linha — o 13b (espera sem nota) reprovaria', conf.nota, NOTA_303);
}
console.log('\nMutação (Plano 303): tipo não lido (null) tratado como F — reprova o 13c');
{
  const mutada = srcPe.replace(NOTA_REAL_303, "    return !!o && o.formato === 'E' && o.tipo_estoque === 'V';   /* MUTAÇÃO: null = F */");
  assert.notEqual(mutada, srcPe, 'mutação: não achei a regra de peNotaEstoqueProprio (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: true, fonte: mutada, vars: varsEstampa303(), origemResposta: origem303(null) });
  const conf = await salvarEstoque303(m, 'CAM-COMPOSTO-G', '20');
  check('mutação: tipo null some a linha — o 13c (espera a linha) reprovaria', conf.nota, '');
}
console.log('\nMutação (Plano 303): a confirmação sem a nota — reprova o 13a');
{
  const mutada = srcPe.replace("    nota: [peNotaEstoqueProprio(mudancas), peNotaReservas(reservas)].filter(Boolean).join(' '),\n", '');
  assert.notEqual(mutada, srcPe, 'mutação: não achei a nota em peSalvarTudo (o código mudou de forma?)');
  const m = await abrirModal({ confirmar: true, fonte: mutada, vars: varsEstampa303(), origemResposta: origem303('V') });
  const conf = await salvarEstoque303(m, 'CAM-COMPOSTO-G', '20');
  check('mutação: sem a nota, a estampa V vira estoque próprio calada — o 13a reprovaria', conf.nota, undefined);
}

const NOTA_304 = "    nota: [peNotaEstoqueProprio(mudancas), peNotaReservas(reservas)].filter(Boolean).join(' '),";
console.log('\nMutação (Plano 304-B): a confirmação sem a linha das reservas — reprova o 14a');
{
  const mutada = srcPe.replace(NOTA_304, '    nota: peNotaEstoqueProprio(mudancas),   /* MUTAÇÃO */');
  assert.notEqual(mutada, srcPe, 'mutação: não achei a nota de peSalvarTudo (o código mudou de forma?)');
  const m = await cenario304a(mutada);
  check('mutação: sem a linha das reservas, a nota fica vazia — o 14a reprovaria', m.confirmarChamadas[0] && m.confirmarChamadas[0].nota, '');
}
console.log('\nMutação (Plano 304-B): sem a prévia (reservas sempre 0) — reprova o 14a');
{
  const mutada = srcPe.replace('  try { reservas = await pePreviaReservas(row, mudancas); }', '  try { reservas = 0; }   /* MUTAÇÃO */');
  assert.notEqual(mutada, srcPe, 'mutação: não achei a prévia em peSalvarTudo (o código mudou de forma?)');
  const m = await cenario304a(mutada);
  check('mutação: sem prévia, nenhum dry_run sai e a nota some', [lotes304(m)[0] && lotes304(m)[0].body.dry_run, m.confirmarChamadas[0] && m.confirmarChamadas[0].nota], [undefined, '']);
}
console.log('\nMutação (Plano 304-B): ignorar o aviso do número relido — reprova o 14g');
{
  const mutada = srcPe.replace('    if (r.ok && !avisoEstoque) {', '    if (r.ok) {   /* MUTAÇÃO */');
  assert.notEqual(mutada, srcPe, 'mutação: não achei o teste do aviso em peSalvarTudo (o código mudou de forma?)');
  const m = await cenario304g(mutada);
  check('mutação: com o aviso ignorado, o modal fecha calado — o 14g reprovaria', !!m.win.document.getElementById('produto-modal'), false);
}

console.log('\nTudo certo (mutações confirmadas).');
