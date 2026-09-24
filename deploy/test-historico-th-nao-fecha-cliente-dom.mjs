/* Plano 292 (Rodada 9, T2) — BUG achado pelo Planejador no NAVEGADOR (bancada com cópia
   do banco de produção, sessão da Julia vendedor,midia,ficha): em Clientes & Vendas
   (tabela DESKTOP e card MOBILE), abrir um cliente e clicar em QUALQUER cabeçalho do
   histórico (Data, Pedido…) FECHAVA o cliente.

   CAUSA: `bindSort(tbl, CLI_SORT, …)` — `tbl` era o CONTAINER INTEIRO — fazia
   `tbl.querySelectorAll('th[data-sort]')` pegar TAMBÉM os `th` da `.ped-hist-table`
   aninhada dentro da linha/card expandido. O clique num th do histórico disparava as
   DUAS ordenações: a externa mudava CLI_SORT e chamava fetchClientes(), que ZERA
   CLI_EXPANDED/CLI_PED_EXPANDED (drawClientesTable ~686) — o cliente fechava na hora.
   Mesmo bug em drawContato (`bindSort($('cont-table'), CONT_SORT, …)`).

   CONSERTO (sem tocar em bindSort()/sortableTh() — Plano 293 mexe nelas em paralelo):
   escopar o bind externo à PRÓPRIA `<thead>` (`.cli-thead-ext` / `.cont-thead-ext`,
   direto filho da tabela externa — a `.ped-hist-table` vive no `<tbody>`, fora dela) +
   `stopPropagation()` nos th do histórico como defesa extra.

   Por que o teste anterior (test-historico-sort.mjs) não pegou: ele testava
   ordenarPedidosHist()/temPapel() isolados, nunca a tabela EXTERNA + INTERNA juntas como
   a tela real — exatamente o que o Planejador apontou. Este teste usa jsdom (real DOM,
   real bubbling de evento — sem jsdom não dá pra provar propagação de verdade) e extrai
   por regex o bloco de bind REAL de drawClientesTable (não reimplementa a lógica).

   Rodar: node deploy/test-historico-th-nao-fecha-cliente-dom.mjs */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const gestaoSrc = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');
const sharedSrc = fs.readFileSync(new URL('../web/app-shared.js', import.meta.url), 'utf8');

// sortableTh/bindSort REAIS de app-shared.js (Plano 293 mexe no miolo, mesma assinatura).
const mBind = sharedSrc.match(/function sortableTh\(label, key, state, extra\) \{.*?\nfunction bindSort\(container, state, onChange\) \{.*?\n\}/s);
assert.ok(mBind, 'não achei sortableTh/bindSort em app-shared.js (mudou de forma?) — atualize o regex deste teste');

// PED_HIST_SORT + ordenarPedidosHist REAIS de app-gestao.js (Plano 292 T2).
const mSort = gestaoSrc.match(/let PED_HIST_SORT = .*?\nfunction ordenarPedidosHist\(pedidos, sort\) \{.*?\n\}/s);
assert.ok(mSort, 'não achei PED_HIST_SORT/ordenarPedidosHist em app-gestao.js (mudou de forma?) — atualize o regex deste teste');

// Marcadores estruturais: se sumirem, o hand-assembly de DOM abaixo (que imita a forma
// real) ficou desatualizado e o teste está testando uma tela que não existe mais.
assert.ok(gestaoSrc.includes('class="w-full text-sm ped-hist-table"'), 'marcador da tabela interna sumiu de app-gestao.js');
assert.ok(gestaoSrc.includes('<thead class="cli-thead-ext">'), 'marcador da thead externa sumiu de drawClientesTable');
assert.ok(gestaoSrc.includes('<thead class="cont-thead-ext">'), 'marcador da thead externa sumiu de drawContato');

// O bloco de bind REAL de drawClientesTable — de `.cli-row` até o fim do forEach de
// `.ped-hist-table` (a parte que o Planejador pediu pra testar montada de verdade).
const mBindBlocoCli = gestaoSrc.match(/tbl\.querySelectorAll\('\.cli-row'\)[\s\S]*?th\.addEventListener\('click', \(e\) => e\.stopPropagation\(\)\)\);\n  }\);/);
assert.ok(mBindBlocoCli, 'não achei o bloco de bind de drawClientesTable (mudou de forma?) — atualize o regex deste teste');

function contextoJsdom(html) {
  const dom = new JSDOM(html);
  return dom.window;
}

function montarHtmlCliente({ noCard }) {
  // Estrutura FIEL ao que drawClientesTable de fato produz: thead.cli-thead-ext com os
  // th ordenáveis da tabela externa (sortableTh real) + tbody com a linha do cliente e a
  // linha de drilldown contendo a `.ped-hist-table` (sortableTh real também) — ou, no
  // caso mobile, o card com a MESMA `.ped-hist-table` dentro de `.md:hidden`.
  const thExterno = `${sortableTh('Última compra', 'ultima_compra', CLI_SORT)}`;
  const histTable = `<table class="w-full text-sm ped-hist-table"><thead><tr>
      ${sortableTh('Pedido', 'numero', PED_HIST_SORT)}${sortableTh('Data', 'data', PED_HIST_SORT)}
    </tr></thead><tbody><tr class="ped-row" data-num="B1"><td>B1</td><td>14/09/2026</td></tr></tbody></table>`;
  if (noCard) {
    return `<div id="cli-table">
      <div class="md:hidden"><div class="cli-row" data-cid="1">Fernando</div>
        <div class="rounded-b-xl">${histTable}</div></div>
      <table class="hidden md:table"><thead class="cli-thead-ext"><tr>${thExterno}</tr></thead>
        <tbody></tbody></table>
    </div>`;
  }
  return `<div id="cli-table">
    <div class="md:hidden"></div>
    <table class="hidden md:table"><thead class="cli-thead-ext"><tr>${thExterno}</tr></thead>
      <tbody>
        <tr class="cli-row" data-cid="1"><td>Fernando</td></tr>
        <tr class="bg-ink-700/20"><td>${histTable}</td></tr>
      </tbody></table>
  </div>`;
}

// eslint-disable-next-line no-var — hoisted de propósito: preenchido dentro de rodar()
var sortableTh, bindSort, CLI_SORT, PED_HIST_SORT, ordenarPedidosHist;

function rodar({ noCard, blocoDeBind, trechoShared = mBind[0] }) {
  const win = contextoJsdom('<!doctype html><html><body></body></html>');
  global.window = win; global.document = win.document;
  const tmpMod = path.join(os.tmpdir(), `test-th-nao-fecha-${process.pid}-${Date.now()}-${Math.random()}.cjs`);
  const ESC = "function esc(s) { return String(s == null ? '' : s).replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c])); }";
  fs.writeFileSync(tmpMod, `${ESC}\n${trechoShared}\n${mSort[0]}\nmodule.exports = { sortableTh, bindSort, ordenarPedidosHist };\n`);
  ({ sortableTh, bindSort, ordenarPedidosHist } = require(tmpMod));
  fs.unlinkSync(tmpMod);
  CLI_SORT = { key: 'ultima_compra', dir: -1 };
  PED_HIST_SORT = { key: 'data', dir: -1 };

  win.document.body.innerHTML = montarHtmlCliente({ noCard });
  const tbl = win.document.getElementById('cli-table');

  let CLI_EXPANDED = 1, CLI_PED_EXPANDED = null, fetchClientesChamadas = 0, drawClientesTableChamadas = 0;
  const drawClientesTable = () => { drawClientesTableChamadas++; };
  const fetchClientes = () => { fetchClientesChamadas++; };
  const fetchPedidosDeCliente = () => ({ then: () => {} });
  const fetchSugestoesDeCliente = () => ({ then: () => {} });
  const selecaoDentroDaLinha = () => false;
  let CLI_PAGE = 1;

  // Executa o bloco de bind REAL extraído de drawClientesTable, com `tbl` = a nossa
  // montagem e os globais que ele usa injetados via closure de função.
  const fnBind = new (win.Function)(
    'tbl', 'CLI_EXPANDED', 'CLI_PED_EXPANDED', 'CLI_CANAL', 'CLI_PAGE', 'CLI_SORT', 'PED_HIST_SORT',
    'drawClientesTable', 'fetchClientes', 'fetchPedidosDeCliente', 'fetchSugestoesDeCliente',
    'selecaoDentroDaLinha', 'vincularCopiaNumeroPedido', 'bindSort', 'window',
    `let __CLI_EXPANDED = CLI_EXPANDED, __CLI_PED_EXPANDED = CLI_PED_EXPANDED, __CLI_PAGE = CLI_PAGE;
     const get = () => ({ CLI_EXPANDED: __CLI_EXPANDED, CLI_PED_EXPANDED: __CLI_PED_EXPANDED });
     ${blocoDeBind}
     return get;`
  );
  // As atribuições `CLI_EXPANDED = ...` dentro do trecho extraído mexem em variáveis
  // LOCAIS (__CLI_EXPANDED via reatribuição de parâmetro não funciona em modo estrito com
  // `new Function`), então troca as referências por __CLI_EXPANDED/__CLI_PED_EXPANDED —
  // ver montagem abaixo, que já entrega o trecho pré-substituído.
  const get = fnBind(tbl, CLI_EXPANDED, CLI_PED_EXPANDED, 'todos', CLI_PAGE, CLI_SORT, PED_HIST_SORT,
    drawClientesTable, fetchClientes, fetchPedidosDeCliente, fetchSugestoesDeCliente,
    selecaoDentroDaLinha, () => {}, bindSort, win);

  const alvo = noCard ? tbl.querySelector('.md\\:hidden .ped-hist-table th[data-sort]')
                       : tbl.querySelector('tbody .ped-hist-table th[data-sort]');
  assert.ok(alvo, `${noCard ? 'card mobile' : 'tabela desktop'}: não achei um th[data-sort] do histórico pra clicar — montagem do teste está errada`);
  alvo.click();   // jsdom: dispara um MouseEvent 'click' que BORBULHA de verdade

  return { estado: get(), fetchClientesChamadas, alvo, tbl };
}

console.log('== desktop ==');
{
  const bloco = mBindBlocoCli[0]
    .replace(/CLI_EXPANDED = abrindo \? cid : null;/, '__CLI_EXPANDED = abrindo ? cid : null;')
    .replace(/CLI_PED_EXPANDED = null;   \/\/ fecha qualquer pedido aberto do cliente anterior/, '__CLI_PED_EXPANDED = null;')
    .replace(/CLI_EXPANDED !== cid/, '__CLI_EXPANDED !== cid');
  const r = rodar({ noCard: false, blocoDeBind: bloco });
  assert.equal(r.estado.CLI_EXPANDED, 1, 'DESKTOP: cliente continua aberto depois de clicar no th do histórico');
  assert.equal(r.fetchClientesChamadas, 0, 'DESKTOP: nenhum fetchClientes() disparado pelo th do histórico');
  assert.equal(r.alvo.closest('th').dataset.sort, 'numero', 'clicou no th certo (Pedido)');   // Plano 293: aria-label saiu do th (o nome é o texto do <button>)
  console.log('  ok  th do histórico (desktop) não fecha o cliente nem dispara fetch externo');
}

console.log('== card mobile ==');
{
  const bloco = mBindBlocoCli[0]
    .replace(/CLI_EXPANDED = abrindo \? cid : null;/, '__CLI_EXPANDED = abrindo ? cid : null;')
    .replace(/CLI_PED_EXPANDED = null;   \/\/ fecha qualquer pedido aberto do cliente anterior/, '__CLI_PED_EXPANDED = null;')
    .replace(/CLI_EXPANDED !== cid/, '__CLI_EXPANDED !== cid');
  const r = rodar({ noCard: true, blocoDeBind: bloco });
  assert.equal(r.estado.CLI_EXPANDED, 1, 'MOBILE: cliente continua aberto depois de clicar no th do histórico');
  assert.equal(r.fetchClientesChamadas, 0, 'MOBILE: nenhum fetchClientes() disparado pelo th do histórico');
  console.log('  ok  th do histórico (card mobile) não fecha o cliente nem dispara fetch externo');
}

// MUTAÇÃO — prova de que o teste morde: volta o bind externo AMPLO (bindSort(tbl, ...)
// em vez do escopo em .cli-thead-ext) e confirma que os dois checks acima CAEM.
console.log('\nMutação: bind externo amplo (bindSort(tbl, ...)) derruba os checks acima');
{
  const blocoMutado = mBindBlocoCli[0]
    .replace(/CLI_EXPANDED = abrindo \? cid : null;/, '__CLI_EXPANDED = abrindo ? cid : null;')
    .replace(/CLI_PED_EXPANDED = null;   \/\/ fecha qualquer pedido aberto do cliente anterior/, '__CLI_PED_EXPANDED = null;')
    .replace(/CLI_EXPANDED !== cid/, '__CLI_EXPANDED !== cid')
    .replace(/bindSort\(tbl\.querySelector\('\.cli-thead-ext'\), CLI_SORT/, "bindSort(tbl, CLI_SORT")
    // a mutação também precisa fazer o onChange externo se comportar como o real
    // fetchClientes() de verdade: fechar o drilldown (é ISSO que reproduz o sintoma).
    .replace(/\(\) => \{ CLI_PAGE = 1; fetchClientes\(\); \}/, '() => { CLI_PAGE = 1; fetchClientes(); __CLI_EXPANDED = null; __CLI_PED_EXPANDED = null; }');
  /* Plano 293: bindSort também pula th de tabela aninhada (segunda defesa, em app-shared.js).
     Com ela, o bind amplo sozinho já não fecha o cliente — a mutação desliga as DUAS. */
  const guarda = '    if (deFora && container.contains(deFora)) return;\n';
  assert.equal(mBind[0].split(guarda).length, 2, 'mutação sem alvo: a guarda de tabela aninhada sumiu de bindSort');
  const r = rodar({ noCard: false, blocoDeBind: blocoMutado, trechoShared: mBind[0].replace(guarda, '') });
  let falhouComoEsperado = 0;
  if (r.estado.CLI_EXPANDED !== 1) falhouComoEsperado++;
  if (r.fetchClientesChamadas !== 0) falhouComoEsperado++;
  assert.ok(falhouComoEsperado > 0, 'mutação: o bind externo amplo tinha de derrubar pelo menos um dos dois checks — se não derrubou, o teste está cego para essa regressão');
  console.log(`  ok  bind externo amplo derruba ${falhouComoEsperado}/2 checks (CLI_EXPANDED=${r.estado.CLI_EXPANDED}, fetchClientes×${r.fetchClientesChamadas})`);
}

console.log('\nTudo certo.');
