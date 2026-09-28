/* Plano 295 (T1, front) — célula de estoque na ficha do produto (estoqueCelulaHtml/
   varTableRO, app-gestao.js). Extrai o código real por regex. Plano 304-B (número
   único): a ficha mostra UM número, "Estoque" = o virtual; a coluna Físico saiu.

   Cobre os 4 estados: Bling nem tentado (Tráfego × Vendas, sem 2º argumento) -> número
   da LI sem etiqueta; Bling tentado e FALHOU (null) -> número da LI COM etiqueta "LI";
   SKU não existe no Bling -> "—" com dica; resolvido -> uma célula "Estoque" com o
   virtual, NEGATIVO aparecendo como está (nunca vira 0).

   Rodar: node deploy/test-produtos-estoque-celula-dom.mjs */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const src = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');

const m = src.match(/function estoqueCelulaHtml\(o, estoqueBling\) \{.*?\n\}/s);
const mTab = src.match(/function varTableRO\(vars, estoqueBling(?:, precos)?\) \{.*?\n\}/s);   // Plano 300: 3º parâmetro opcional (preço)
assert.ok(mTab, 'não achei varTableRO em app-gestao.js (mudou de forma?) — atualize o regex deste teste');
assert.ok(m, 'não achei estoqueCelulaHtml em app-gestao.js (mudou de forma?) — atualize o regex deste teste');

const HELPERS = "function nf(n) { return n == null ? '—' : String(Math.round(n)); }\n"
  + "function esc(s) { return String(s == null ? '' : s); }\nconst C = { slate: 's', green: 'g', red: 'r' };\n"
  + "function gesTag(t) { return '<span class=\"tag\">' + t + '</span>'; }\nfunction sizeLabel(o) { return String(o.sku || '').split('-').pop(); }\n";

let seq = 0;
const tmpFiles = [];
function carregar(trecho) {
  const f = path.join(os.tmpdir(), `test-produtos-estoque-celula-${process.pid}-${seq++}.cjs`);
  fs.writeFileSync(f, `${HELPERS}${trecho}\nmodule.exports = { estoqueCelulaHtml, varTableRO: typeof varTableRO === 'function' ? varTableRO : null };\n`);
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

const { estoqueCelulaHtml, varTableRO } = carregar(m[0] + '\n' + mTab[0]);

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

// 4 — resolvido: UMA célula (Estoque = virtual), NEGATIVO como está. Plano 304-B: o
//     físico não aparece mais — nem como célula, nem como número solto.
const FIS = /data-estoque="fisico"/, VIRT_NEG = /data-estoque="virtual" class="[^"]*text-brand-red[^"]*"[^>]*>-3</;
{
  const html = estoqueCelulaHtml(oComEstoque, { 'SKU-B': { fisico: 5, virtual: -3 } });
  check('4. sem célula de físico (Plano 304-B)', FIS.test(html) || />5</.test(html), false);
  check('4. uma célula só', (html.match(/<td/g) || []).length, 1);
  check('4. célula Estoque = -3 (virtual negativo, NUNCA vira 0), em cor de alerta', VIRT_NEG.test(html), true);
  check('4. NÃO cai no número da LI', html.includes('un<'), false);
}

// 5 — a tabela: cabeçalho "Estoque" (Plano 304-B, sem Físico/Virtual nem legenda); aviso
//     em texto se falhou; total soma o virtual do Bling (não a LI) e só o que o Bling resolveu
{
  const vars = [{ sku: 'X-P', _qtd: 9, ativo: true }, { sku: 'X-M', _qtd: 0, ativo: true }, { sku: 'X-GG', _qtd: 4, ativo: false }];
  const ok = varTableRO(vars, { 'X-P': { fisico: 12, virtual: 9 }, 'X-M': { fisico: 3, virtual: -2 }, 'X-GG': null });
  check('5. cabeçalho Estoque', />Estoque<\/th>/.test(ok), true);
  check('5. sem Físico/Virtual na tela (nem cabeçalho nem legenda)', /Físico|Virtual|físico|virtual</.test(ok) || ok.includes('desconta pedidos'), false);
  check('5. total do Bling = 7 (virtual, sem o GG, que não está no Bling) e nada do físico (15)', />7</.test(ok) && !/>15</.test(ok) && ok.includes('total (no Bling)'), true);
  check('5. SKU fora do Bling diz em texto', ok.includes('— não está no Bling'), true);
  const falhou = varTableRO(vars, null);
  // frase só do aviso ("não respondeu" também está no title da etiqueta LI e passaria sem aviso)
  check('5. Bling falhou: aviso em texto acima', falhou.includes('os números abaixo são da Loja Integrada'), true);
  check('5. Bling falhou: coluna Estoque (LI) e total da LI', falhou.includes('Estoque (LI)') && />13 un</.test(falhou), true);
  check('5. Bling falhou: sem legenda de físico/virtual', falhou.includes('desconta pedidos'), false);
  const trafego = varTableRO(vars);
  check('5. sem Bling (Tráfego × Vendas): sem cabeçalho nem aviso', !trafego.includes('<thead') && !trafego.includes('os números abaixo são da Loja Integrada'), true);
}

if (falhas) { console.log(`\n${falhas} FALHA(S)`); process.exit(1); }

// MUTAÇÕES (texto fixo sobre o código atual) — provar que o teste morde.
console.log('\nMutações: cada uma tem de ser pega');
const muta = (de, para, alvo = m[0]) => { assert.equal(alvo.split(de).length - 1, 1, `mutação sem alvo único: ${de}`); return alvo.replace(de, para); };
{ // clampar o virtual em 0 (o erro clássico de "limpar" negativo)
  const { estoqueCelulaHtml: mut } = carregar(muta("cel(s.virtual, 'virtual')", "cel(Math.max(0, s.virtual), 'virtual')") + '\n' + mTab[0]);
  check('mutação: virtual clampado em 0 some com o -3', VIRT_NEG.test(mut(oComEstoque, { 'SKU-B': { fisico: 5, virtual: -3 } })), false);
}
{ // total voltando a somar a LI com o Bling na tela
  const { varTableRO: mut } = carregar(m[0] + '\n' + muta("const tv = soma('virtual');", "const tv = vars.reduce((a, o) => a + (o._qtd || 0), 0);", mTab[0]));
  const html = mut([{ sku: 'X-P', _qtd: 9, ativo: true }, { sku: 'X-M', _qtd: 0, ativo: true }], { 'X-P': { fisico: 12, virtual: 9 }, 'X-M': { fisico: 3, virtual: -2 } });
  check('mutação: total da LI no lugar do Bling é pego', />7</.test(html), false);
}
{ // Plano 304-B: a célula voltando a mostrar o físico (o número que confundia o Loponte)
  const { estoqueCelulaHtml: mut } = carregar(muta("return cel(s.virtual, 'virtual');", "return cel(s.fisico, 'fisico') + cel(s.virtual, 'virtual');") + '\n' + mTab[0]);
  const html = mut(oComEstoque, { 'SKU-B': { fisico: 5, virtual: -3 } });
  check('mutação: coluna Físico de volta é pega', !(FIS.test(html) || />5</.test(html)), false);
}
{ // Plano 304-B: o total somando o FÍSICO em vez do estoque que aparece no site
  const { varTableRO: mut } = carregar(m[0] + '\n' + muta("const tv = soma('virtual');", "const tv = soma('fisico');", mTab[0]));
  const html = mut([{ sku: 'X-P', _qtd: 9, ativo: true }, { sku: 'X-M', _qtd: 0, ativo: true }], { 'X-P': { fisico: 12, virtual: 9 }, 'X-M': { fisico: 3, virtual: -2 } });
  check('mutação: total do físico (15) no lugar do estoque (7) é pego', />7</.test(html) && !/>15</.test(html), false);
}
{ // aviso de falha removido
  const { varTableRO: mut } = carregar(m[0] + '\n' + muta("const aviso = estoqueBling === null", "const aviso = false", mTab[0]));
  check('mutação: sem aviso quando o Bling falha é pego', mut([{ sku: 'X-P', _qtd: 9, ativo: true }], null).includes('os números abaixo são da Loja Integrada'), false);
}

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
