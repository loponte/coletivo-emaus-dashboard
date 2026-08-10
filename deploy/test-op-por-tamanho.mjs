// Check da grade por tamanho do QR (web/op.php, 2026-08-10).
// As funções vivem inline num <script> do PHP; aqui replicamos as 4 puras e
// travamos o que quebra em silêncio: o resíduo do balde sem tamanho (coluna -1)
// gravado entre 21/07 e 10/08, que conta no total mas não cabe em célula nenhuma.
// Rodar: node web/tests/test_op_por_tamanho.mjs
import assert from 'node:assert/strict';

const TAMANHOS = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XG2'];

const feitoTams = (prod, etapa) => {
  const linhas = prod?.[etapa] || {};
  const out = TAMANHOS.map(() => 0);
  Object.keys(linhas).forEach((l) => {
    Object.keys(linhas[l] || {}).forEach((c) => {
      const i = Number(c);
      if (i >= 0 && i < out.length) out[i] += Number(linhas[l][c] ?? 0);
    });
  });
  return out;
};
const feitoSetor = (prod, etapa) =>
  Object.values(prod?.[etapa] || {}).reduce(
    (s, tams) => s + Object.values(tams).reduce((a, b) => a + Number(b), 0), 0);
const residuo = (prod, etapa) =>
  Math.max(0, feitoSetor(prod, etapa) - feitoTams(prod, etapa).reduce((a, b) => a + b, 0));
const deltaTams = (prod, etapa, digitado) => {
  const salvo = feitoTams(prod, etapa);
  return digitado.map((n, c) => n - (salvo[c] || 0));
};

// 1) soma as LINHAS da grade no mesmo tamanho (a célula mostra o tamanho inteiro)
{
  const p = { corte: { 0: { 0: 5, 2: 3 }, 1: { 0: 4 } } };
  assert.deepEqual(feitoTams(p, 'corte'), [9, 0, 3, 0, 0, 0, 0]);
  assert.equal(residuo(p, 'corte'), 0);
}

// 2) o balde -1 NÃO entra em célula, mas continua no total do setor
{
  const p = { estamparia: { 0: { '-1': 40, 1: 6 } } };
  assert.deepEqual(feitoTams(p, 'estamparia'), [0, 6, 0, 0, 0, 0, 0]);
  assert.equal(feitoSetor(p, 'estamparia'), 46);
  assert.equal(residuo(p, 'estamparia'), 40);
  // total na tela = células + resíduo → bate com o painel, não zera 40 peças
  const digitado = [0, 6, 0, 0, 0, 0, 0];
  assert.equal(digitado.reduce((a, b) => a + b, 0) + residuo(p, 'estamparia'), 46);
}

// 3) confirmar sem mexer em nada grava ZERO (append-only não duplica)
{
  const p = { corte: { 0: { 0: 5, 1: 2 } } };
  const d = deltaTams(p, 'corte', [5, 2, 0, 0, 0, 0, 0]);
  assert.deepEqual(d, [0, 0, 0, 0, 0, 0, 0]);
  assert.ok(!d.some((n) => n !== 0));
}

// 4) corrigir pra menos gera delta NEGATIVO só no tamanho mexido
{
  const p = { corte: { 0: { 0: 5, 1: 2 } } };
  assert.deepEqual(deltaTams(p, 'corte', [3, 2, 0, 0, 0, 0, 0]),
                   [-2, 0, 0, 0, 0, 0, 0]);
}

// 5) setor sem nenhum lançamento: células zeradas, sem NaN
{
  assert.deepEqual(feitoTams({}, 'costura'), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(residuo({}, 'costura'), 0);
  assert.deepEqual(deltaTams({}, 'costura', [1, 0, 0, 0, 0, 0, 0]),
                   [1, 0, 0, 0, 0, 0, 0]);
}

// 6) o array enviado tem as 7 posições que o backend exige (OP_GRID_COLS)
{
  assert.equal(deltaTams({}, 'corte', TAMANHOS.map(() => 0)).length, 7);
}

console.log('ok: grade por tamanho do QR (6 casos)');
