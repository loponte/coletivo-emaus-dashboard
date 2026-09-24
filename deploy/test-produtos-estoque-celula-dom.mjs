/* Plano 295 (T1, front) — célula "Físico N · Virtual N" na ficha do produto
   (estoqueCelulaHtml/varTableRO, app-gestao.js). Extrai o código real por regex.

   Cobre os 4 estados: Bling nem tentado (Tráfego × Vendas, sem 2º argumento) -> número
   da LI sem etiqueta; Bling tentado e FALHOU (null) -> número da LI COM etiqueta "LI";
   SKU não existe no Bling -> "—" com dica; resolvido -> "Físico N · Virtual N", com
   VIRTUAL NEGATIVO aparecendo como está (nunca vira 0).

   Rodar: node deploy/test-produtos-estoque-celula-dom.mjs */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const src = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');

const m = src.match(/function estoqueCelulaHtml\(o, estoqueBling\) \{.*?\n\}/s);
assert.ok(m, 'não achei estoqueCelulaHtml em app-gestao.js (mudou de forma?) — atualize o regex deste teste');

const HELPERS = "function nf(n) { return n == null ? '—' : String(Math.round(n)); }\n";

let seq = 0;
const tmpFiles = [];
function carregar(trecho) {
  const f = path.join(os.tmpdir(), `test-produtos-estoque-celula-${process.pid}-${seq++}.cjs`);
  fs.writeFileSync(f, `${HELPERS}${trecho}\nmodule.exports = { estoqueCelulaHtml };\n`);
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

const { estoqueCelulaHtml } = carregar(m[0]);

console.log('4 estados da célula de estoque');
const oEsgotado = { sku: 'SKU-A', _qtd: 0 };
const oComEstoque = { sku: 'SKU-B', _qtd: 10 };

// 1 — Bling nem tentado (undefined): cai na LI, SEM etiqueta "LI"
{
  const html = estoqueCelulaHtml(oComEstoque, undefined);
  check('1. sem tentar Bling: mostra o número da LI', html.includes('10 un'), true);
  check('1. sem tentar Bling: NÃO mostra etiqueta LI', html.includes('>LI<'), false);
}

// 2 — Bling tentado e falhou (null): cai na LI, COM etiqueta "LI"
{
  const html = estoqueCelulaHtml(oComEstoque, null);
  check('2. Bling falhou: mostra o número da LI', html.includes('10 un'), true);
  check('2. Bling falhou: mostra a etiqueta LI', html.includes('>LI<'), true);
}

// 3 — SKU não existe no Bling (mapa presente, valor null)
{
  const html = estoqueCelulaHtml(oComEstoque, { 'SKU-B': null });
  check('3. sku sem par no Bling: mostra —', html.includes('—'), true);
  check('3. sku sem par no Bling: dica no title', html.includes('não encontrado no Bling'), true);
  check('3. sku sem par no Bling: NÃO mostra o número da LI', html.includes('un'), false);
}

// 4 — resolvido: Físico/Virtual, virtual NEGATIVO aparece como está
{
  const html = estoqueCelulaHtml(oComEstoque, { 'SKU-B': { fisico: 5, virtual: -3 } });
  check('4. mostra Físico 5', html.includes('Físico 5'), true);
  check('4. mostra Virtual -3 (negativo, NUNCA vira 0)', html.includes('Virtual -3'), true);
  check('4. virtual negativo tem cor de alerta', /text-brand-red[^>]*>Virtual -3/.test(html), true);
  check('4. NÃO cai no número da LI', html.includes('un<'), false);
}

if (falhas) { console.log(`\n${falhas} FALHA(S)`); process.exit(1); }

// MUTAÇÃO — provar que o teste morde: trocar `s.virtual` por `Math.max(0, s.virtual)`
// (o erro clássico de "limpar" negativo) faz o virtual negativo desaparecer.
console.log('\nMutação: forçar Virtual >= 0 esconde o negativo — o teste tem de pegar isso');
{
  const mutado = m[0].replace('${nf(s.virtual)}', '${nf(Math.max(0, s.virtual))}');
  assert.notEqual(mutado, m[0], 'mutação: não consegui trocar nf(s.virtual) (o trecho mudou de forma?)');
  const { estoqueCelulaHtml: mutante } = carregar(mutado);
  const html = mutante(oComEstoque, { 'SKU-B': { fisico: 5, virtual: -3 } });
  check('mutação: "Virtual -3" some quando alguém clampa em 0', html.includes('Virtual -3'), false);
}

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
