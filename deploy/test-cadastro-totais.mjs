/* Teste dos cálculos puros da venda física (Plano 250). */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../web/cadastro-venda.js', import.meta.url), 'utf8');
const CadVenda = new Function(src + ';return CadVenda;')();

assert.equal(CadVenda.centavos('1.234,56'), 123456);
assert.equal(CadVenda.centavos('178'), 17800);
assert.equal(CadVenda.centavos('x'), 0);

const t = CadVenda.calcTotais([{ qtd: 3, valorC: 4990, desc: 10 }], 473, 0);
assert.equal(t.totalItensC, 13473);
assert.equal(t.descItensC, 1497);
assert.equal(t.totalC, 13000);

const p = CadVenda.gerarParcelas(13000, 3, '2026-08-28');
assert.deepEqual(p.map((x) => x.valorC), [4333, 4333, 4334]);
assert.deepEqual(p.map((x) => x.vencimento), ['2026-08-28', '2026-09-28', '2026-10-28']);
assert.equal(CadVenda.gerarParcelas(10000, 1, '2026-01-31')[0].vencimento, '2026-01-31');
assert.equal(CadVenda.gerarParcelas(10000, 2, '2026-01-31')[1].vencimento, '2026-02-28');
assert.equal(CadVenda.calcTotais([{ qtd: 1, valorC: 1001, desc: 50 }], 0, 0).totalItensC, 501);
// Mesmas fixtures que o test-cadastro.sh confere no PHP: os dois lados usam floor(x + 0.5).
assert.equal(CadVenda.calcTotais([{ qtd: 0.036, valorC: 875, desc: 0 }], 0, 0).totalItensC, 31);
assert.equal(CadVenda.centavos('1.234'), 123400);

console.log('test-cadastro-totais: TODOS OS CHECKS PASSARAM');
