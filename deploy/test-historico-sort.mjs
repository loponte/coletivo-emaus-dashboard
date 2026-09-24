/* Plano 292 (Rodada 9, T2) — ordenação LOCAL da tabela interna do histórico (cabeçalhos
   clicáveis de pedidosDoClienteHtml: Pedido, Data, Situação, Total). Extrai o bloco real
   PED_HIST_SORT/pedHistDataChave/pedHistNumeroChave/ordenarPedidosHist de app-gestao.js
   (por regex, como deploy/test-papeis-uniao.js já faz com app-shared.js — se a ORDER BY
   mudar de forma lá e ninguém atualizar aqui, o teste avisa em vez de testar uma cópia
   desatualizada) e o bloco real sortableTh/bindSort de app-shared.js, e roda os dois
   juntos com um DOM mínimo (sem jsdom — não é dependência do projeto).

   Cobre:
     1. clicar em Data alterna ↓ → ↑ → limpa (ciclo de 3 cliques do bindSort real);
     2. ordenar por Pedido separa o prefixo "B" — "B65183" e "72304" comparam pela parte
        NUMÉRICA, nunca Number(numero) cru (isso daria NaN em todo pedido do OFF);
     3. Situação ordena alfabética pt-BR; Total ordena numérico;
     4. clicar no th não fecha a linha do cliente — cobertura de PROPAGAÇÃO fica com o
        Plano 293 (FrontEnd Designer troca sortableTh/bindSort por dentro, mesma
        assinatura, e ACRESCENTA e.stopPropagation() no click do th — combinado entre
        os dois planos, ver plans/292-293-*.md); aqui só provo que este código NÃO exige
        que o clique seja interceptado em outro lugar (ordenarPedidosHist/PED_HIST_SORT
        não tocam em nada fora da própria tabela).

   Rodar: node deploy/test-historico-sort.mjs */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';

const gestaoSrc = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');
const sharedSrc = fs.readFileSync(new URL('../web/app-shared.js', import.meta.url), 'utf8');

const mSort = gestaoSrc.match(/let PED_HIST_SORT = .*?\nfunction ordenarPedidosHist\(pedidos, sort\) \{.*?\n\}/s);
assert.ok(mSort, 'não achei o bloco PED_HIST_SORT/ordenarPedidosHist em app-gestao.js (mudou de forma?) — atualize o regex deste teste');
const mBind = sharedSrc.match(/function sortableTh\(label, key, state, extra\) \{.*?\nfunction bindSort\(container, state, onChange\) \{.*?\n\}/s);
assert.ok(mBind, 'não achei sortableTh/bindSort em app-shared.js (mudou de forma?) — atualize o regex deste teste; Plano 293 pode ter mexido no MIOLO, mas a assinatura deve continuar igual');

let seq = 0;
const tmpFiles = [];
function carregar(trecho, extra = '') {
  const f = path.join(os.tmpdir(), `test-historico-sort-${process.pid}-${seq++}.cjs`);
  const nomes = [...trecho.matchAll(/^(?:let |function )(\w+)/gm)].map((m) => m[1]);
  fs.writeFileSync(f, `${trecho}\n${extra}\nmodule.exports = { ${nomes.join(', ')} };\n`);
  tmpFiles.push(f);
  return require(f);
}
const { createRequire } = await import('node:module');
const require = createRequire(import.meta.url);
process.on('exit', () => { for (const f of tmpFiles) { try { fs.unlinkSync(f); } catch (_) {} } });

const { PED_HIST_SORT, ordenarPedidosHist, pedHistDataChave, pedHistNumeroChave } = carregar(mSort[0]);
const ESC = "function esc(s) { return String(s == null ? '' : s).replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c])); }";
const { sortableTh, bindSort } = carregar(mBind[0] + '\n' + ESC);

const pedidos = [
  { numero: 'B65183', data_criacao: '2026-09-14T13:47:42.000000', situacao: 'Atendido',       valor_total: 250.0 },
  { numero: '72304',  data_criacao: '2026-09-14T09:00:00',        situacao: 'Cancelado',       valor_total: 40.0 },
  { numero: '72090',  data_criacao: '2026-09-04',                  situacao: 'Pedido pago',     valor_total: 999.9 },
  { numero: 'B57492',  data_criacao: '2025-09-22T09:00:00',        situacao: 'Aguardando pagamento', valor_total: 10.0 },
];
const nums = (arr) => arr.map((p) => p.numero);

// 1 — default Data ↓ (mais recente primeiro)
assert.deepEqual(PED_HIST_SORT, { key: 'data', dir: -1 }, 'default é Data ↓');
assert.deepEqual(nums(ordenarPedidosHist(pedidos, PED_HIST_SORT)), ['B65183', '72304', '72090', 'B57492'], 'Data ↓ (default)');

// 2 — ordenar por Pedido: "B65183" e "72304" comparam pela parte NUMÉRICA (65183 < 72304),
// nunca Number(numero) cru (numero é TEXTO — "B60592" vira NaN).
assert.equal(pedHistNumeroChave('B65183'), 65183);
assert.equal(pedHistNumeroChave('72304'), 72304);
assert.deepEqual(nums(ordenarPedidosHist(pedidos, { key: 'numero', dir: -1 })), ['72304', '72090', 'B65183', 'B57492'], 'Pedido ↓ pela parte numérica');
assert.deepEqual(nums(ordenarPedidosHist(pedidos, { key: 'numero', dir: 1 })), ['B57492', 'B65183', '72090', '72304'], 'Pedido ↑ pela parte numérica');

// 3 — Situação alfabética pt-BR; Total numérico
assert.deepEqual(nums(ordenarPedidosHist(pedidos, { key: 'situacao', dir: 1 })), ['B57492', 'B65183', '72304', '72090'], 'Situação ↑ alfabética');
assert.deepEqual(nums(ordenarPedidosHist(pedidos, { key: 'total', dir: -1 })), ['72090', 'B65183', '72304', 'B57492'], 'Total ↓ numérico');

// 4 — "limpa" (key null) devolve a ordem ORIGINAL (a do servidor), sem reordenar
assert.deepEqual(nums(ordenarPedidosHist(pedidos, { key: null, dir: -1 })), nums(pedidos), 'key=null devolve a ordem que chegou');

// 5 — o ciclo REAL de bindSort (1º clique: decrescente; 2º: crescente; 3º: limpa),
// simulado com um <th> mínimo (sem jsdom): PED_HIST_SORT muda, e ordenarPedidosHist
// reflete a mudança a cada passo.
function thFalso(key) {
  let onClick = null;
  return {
    dataset: { sort: key },
    closest: () => null,   // th solto, fora de tabela aninhada (Plano 293: bindSort pula th aninhado)
    addEventListener(tipo, fn) { if (tipo === 'click') onClick = fn; },
    disparar() { onClick({ target: this, stopPropagation() {} }); },
  };
}
const th = thFalso('data');
const container = { querySelectorAll: () => [th] };
let chamadas = 0;
const state = { key: 'data', dir: -1 };
bindSort(container, state, () => { chamadas++; });

th.disparar();   // 1º clique num th JÁ ativo (era 'data' com dir -1) -> vira dir 1 (crescente)
assert.deepEqual(state, { key: 'data', dir: 1 }, '1º clique no th ativo: crescente');
assert.deepEqual(nums(ordenarPedidosHist(pedidos, state)), ['B57492', '72090', '72304', 'B65183'], 'Data ↑ depois do 1º clique');

th.disparar();   // 2º clique: limpa
assert.deepEqual(state, { key: null, dir: -1 }, '2º clique: limpa');
assert.deepEqual(nums(ordenarPedidosHist(pedidos, state)), nums(pedidos), 'sem chave: ordem original');

th.disparar();   // 3º clique: key null -> reseta pra dir -1 na chave clicada (1º clique de novo)
assert.deepEqual(state, { key: 'data', dir: -1 }, '3º clique: volta a decrescente (mesmo ciclo do 1º)');
assert.equal(chamadas, 3, 'onChange chamado a cada clique');

// 6 — sortableTh mostra a seta certa na coluna ativa
// Plano 293: o indicador virou ícone SVG + aria-sort (seta ↓/↑ na ativa, ⇅ neutro nas demais)
assert.match(sortableTh('Data', 'data', { key: 'data', dir: -1 }), /aria-sort="descending"[^]*data-ordem="desc"/, 'seta ↓ na coluna ativa decrescente');
assert.match(sortableTh('Data', 'data', { key: 'data', dir: 1 }), /aria-sort="ascending"[^]*data-ordem="asc"/, 'seta ↑ na coluna ativa crescente');
assert.doesNotMatch(sortableTh('Pedido', 'numero', { key: 'data', dir: -1 }), /aria-sort|data-ordem="(desc|asc)"/, 'sem seta na coluna inativa');

console.log('ok  ordenação local do histórico (T2) — Data/Pedido/Situação/Total + ciclo de 3 cliques');

// MUTAÇÃO — prova de que o teste morde: uma versão que usa Number(p.numero) cru (o erro
// clássico documentado no repo: "numero é TEXTO, nunca Number()") dá NaN para os pedidos
// do OFF ("B65183"), e Array#sort trata NaN como "sempre igual" — a ordem colapsa pra
// original, DIFERENTE do resultado correto acima.
function ordenarIngenuo(pedidos, sort) {
  const out = pedidos.slice();
  out.sort((a, b) => sort.dir * (Number(a.numero) - Number(b.numero)));
  return out;
}
const ingenuo = nums(ordenarIngenuo(pedidos, { key: 'numero', dir: -1 }));
const correto = nums(ordenarPedidosHist(pedidos, { key: 'numero', dir: -1 }));
assert.notDeepEqual(ingenuo, correto, 'mutação: Number(numero) cru dá ordem DIFERENTE da correta (NaN nos pedidos "B...")');
console.log('ok  mutação: Number(numero) cru diverge da ordenação real — o teste pegaria essa regressão');
