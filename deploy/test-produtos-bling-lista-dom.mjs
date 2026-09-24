/* Plano 295 (T3, front) — frescor do espelho (blingCatalogoIdade) e a lista de resultados
   da busca no Bling (drawProdutosBling), app-gestao.js. Extrai o código real por regex.

   Rodar: node deploy/test-produtos-bling-lista-dom.mjs */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const src = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');

const mIdade = src.match(/function blingCatalogoIdade\(sync\) \{.*?\n\}/s);
assert.ok(mIdade, 'não achei blingCatalogoIdade em app-gestao.js (mudou de forma?) — atualize o regex deste teste');

let seq = 0;
const tmpFiles = [];
function carregar(trecho, extra = '') {
  const f = path.join(os.tmpdir(), `test-produtos-bling-lista-${process.pid}-${seq++}.cjs`);
  const nomes = [...trecho.matchAll(/^function (\w+)/gm)].map((m) => m[1]);
  fs.writeFileSync(f, `${extra}\n${trecho}\nmodule.exports = { ${nomes.join(', ')} };\n`);
  tmpFiles.push(f);
  return require(f);
}
process.on('exit', () => { for (const f of tmpFiles) { try { fs.unlinkSync(f); } catch (_) {} } });

let falhas = 0;
function check(nome, got, esperado) {
  if (got === esperado) { console.log(`  ok  ${nome}`); return; }
  console.log(`  FALHA  ${nome}: got=${JSON.stringify(got)} esperado=${JSON.stringify(esperado)}`);
  falhas++;
}

console.log('blingCatalogoIdade(): frescor do espelho');
const { blingCatalogoIdade } = carregar(mIdade[0]);
check('nunca sincronizou (sem sync)', blingCatalogoIdade(null), '');
check('em andamento, nunca concluiu', blingCatalogoIdade({ concluido_em: null, em_andamento: true }).includes('sincronizando'), true);
check('nem sincronizou nem está rodando: vazio', blingCatalogoIdade({ concluido_em: null, em_andamento: false }), '');
{
  const agora = new Date().toISOString();
  const html = blingCatalogoIdade({ concluido_em: agora, fresco: true, em_andamento: false });
  check('concluído agora: sem cor de alerta (fresco)', html.includes('text-amber-400'), false);
  check('concluído agora: menciona o Bling', html.includes('catálogo do Bling'), true);
}
{
  const html = blingCatalogoIdade({ concluido_em: '2020-01-01T00:00:00Z', fresco: false, em_andamento: false });
  check('velho (não fresco): cor de alerta', html.includes('text-amber-400'), true);
}

if (falhas) { console.log(`\n${falhas} FALHA(S)`); process.exit(1); }

// MUTAÇÃO — inverter a condição `sync.fresco ? slate : amber` faz o VELHO virar slate
// (some o alerta) e o FRESCO virar amber (alerta falso) — provamos que a asserção acima
// bate a diferença real.
console.log('\nMutação: inverter fresco/velho no selo do Bling');
{
  const mutado = mIdade[0].replace(
    "const cor = sync.fresco ? 'text-slate-500' : 'text-amber-400';",
    "const cor = sync.fresco ? 'text-amber-400' : 'text-slate-500';"
  );
  assert.notEqual(mutado, mIdade[0], 'mutação: não consegui inverter a condição (o trecho mudou de forma?)');
  const { blingCatalogoIdade: mutante } = carregar(mutado);
  const velhoMutado = mutante({ concluido_em: '2020-01-01T00:00:00Z', fresco: false, em_andamento: false });
  check('mutação: velho deixa de ter cor de alerta — a asserção correta pegaria isso', velhoMutado.includes('text-amber-400'), false);
}

// FrontEnd 295 — total VIRTUAL da linha da busca: rotulado e negativo como está
console.log('\nprodBlingTotalHtml(): total virtual na lista da busca');
{
  const mTot = src.match(/function prodBlingTotalHtml\(v\) \{.*?\n\}/s);
  assert.ok(mTot, 'não achei prodBlingTotalHtml em app-gestao.js (mudou de forma?)');
  const NF = "function nf(n) { return String(Math.round(n)); }";
  const { prodBlingTotalHtml } = carregar(mTot[0], NF);
  check('rótulo "virtual"', prodBlingTotalHtml(7).includes('>virtual<'), true);
  check('positivo: 7 un', prodBlingTotalHtml(7).includes('>7 un<'), true);
  check('negativo aparece como está (-1 un), em alerta', /text-brand-red[^"]*">-1 un</.test(prodBlingTotalHtml(-1)), true);
  check('zero: esgotado', prodBlingTotalHtml(0).includes('esgotado'), true);
  const de = "${n === 0 ? 'esgotado' : nf(n) + ' un'}", para = "${n <= 0 ? 'esgotado' : nf(n) + ' un'}";
  assert.equal(mTot[0].split(de).length - 1, 1, 'mutação sem alvo (o trecho mudou de forma?)');
  const { prodBlingTotalHtml: mut } = carregar(mTot[0].replace(de, para), NF);
  check('mutação: negativo virando "esgotado" é pego', /-1 un</.test(mut(-1)), false);
}

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
