/* Plano 294 (T2) — com "Vendas OFF" ligado (CLI_CANAL==='off'), os títulos da tabela, do
   card mobile e do CSV viram "Sem comprar no balcão"/"Última compra no balcão", e uma
   nota "última no site: DD/MM" aparece abaixo da data SÓ quando a compra do site
   (`ultima_compra_site`, api/clientes.php) for mais recente que a do balcão — comparação
   por data normalizada (pedHistDataChave, Plano 292 T1/T2), nunca string crua.
   `canal=todos` continua igual a hoje: títulos antigos, nenhuma nota.

   Extrai por regex o código REAL de app-gestao.js (rotUltimaCompra/rotSemComprar/
   dmCurto/notaUltimaSiteHtml + pedHistDataChave, do Plano 292) — não reimplementa.

   Rodar: node deploy/test-clientes-off-titulos-nota.mjs */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const src = fs.readFileSync(new URL('../web/app-gestao.js', import.meta.url), 'utf8');

const mData = src.match(/function pedHistDataChave\(iso\) \{.*?\n\}/s);
assert.ok(mData, 'não achei pedHistDataChave em app-gestao.js (mudou de forma?) — atualize o regex deste teste');
const mBloco = src.match(/function rotUltimaCompra\(\).*?\nfunction notaUltimaSiteHtml\(c\) \{.*?\n\}/s);
assert.ok(mBloco, 'não achei o bloco do Plano 294 (rotUltimaCompra…notaUltimaSiteHtml) em app-gestao.js (mudou de forma?) — atualize o regex deste teste');

let seq = 0;
const tmpFiles = [];
function carregar(canal, trecho) {
  const f = path.join(os.tmpdir(), `test-clientes-off-titulos-${process.pid}-${seq++}.cjs`);
  fs.writeFileSync(f, `let CLI_CANAL = ${JSON.stringify(canal)};\n${mData[0]}\n${trecho}\nmodule.exports = { rotUltimaCompra, rotSemComprar, dmCurto, notaUltimaSiteHtml };\n`);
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

console.log('Títulos: "todos" fica como hoje, "off" ganha "no balcão"');
{
  const todos = carregar('todos', mBloco[0]);
  check("todos: 'Última compra'", todos.rotUltimaCompra(), 'Última compra');
  check("todos: 'Sem comprar'", todos.rotSemComprar(), 'Sem comprar');
  const off = carregar('off', mBloco[0]);
  check("off: 'Última compra no balcão'", off.rotUltimaCompra(), 'Última compra no balcão');
  check("off: 'Sem comprar no balcão'", off.rotSemComprar(), 'Sem comprar no balcão');
}

console.log('\ndmCurto(): ano corrente sai "DD/MM", outro ano sai "DD/MM/AAAA"');
{
  const { dmCurto } = carregar('off', mBloco[0]);
  const anoAtual = new Date().getFullYear();
  check('mesmo ano', dmCurto(`${anoAtual}-03-05`), '05/03');
  check('outro ano', dmCurto('2020-03-05'), '05/03/2020');
  check('vazio', dmCurto(null), '—');
}

console.log('\nnotaUltimaSiteHtml(): só em OFF, só quando o site é mais recente');
{
  const off = carregar('off', mBloco[0]);
  const todos = carregar('todos', mBloco[0]);
  const clienteSiteMaisNovo = { ultima_compra: '2026-09-14T13:00:00', ultima_compra_site: '2026-09-20T10:00:00' };
  const clienteSiteMaisVelho = { ultima_compra: '2026-09-18', ultima_compra_site: '2026-09-01' };
  const clienteSoBalcao = { ultima_compra: '2026-09-14', ultima_compra_site: null };
  const clienteMesmoInstante = { ultima_compra: '2026-09-14T13:00:00', ultima_compra_site: '2026-09-14T13:00:00.000000' };

  check('OFF + site mais novo: mostra a nota', off.notaUltimaSiteHtml(clienteSiteMaisNovo).includes('última no site: 20/09'), true);
  check('OFF + site mais velho: sem nota', off.notaUltimaSiteHtml(clienteSiteMaisVelho), '');
  check('OFF + só balcão (sem ultima_compra_site): sem nota', off.notaUltimaSiteHtml(clienteSoBalcao), '');
  check('OFF + mesmo instante (microssegundos != , mas normaliza igual): sem nota', off.notaUltimaSiteHtml(clienteMesmoInstante), '');
  check('canal=todos: NUNCA mostra nota, mesmo com site mais novo', todos.notaUltimaSiteHtml(clienteSiteMaisNovo), '');
}

if (falhas) { console.log(`\n${falhas} FALHA(S)`); process.exit(1); }

// MUTAÇÃO — trocar `<=` por `<` faria "mesmo instante" (microssegundos diferentes, mesma
// data normalizada) mostrar a nota por engano; provamos que ISSO diverge do resultado
// correto acima.
console.log('\nMutação: trocar <= por < na comparação faz "mesmo instante" divergir');
{
  const blocoMutado = mBloco[0].replace(
    'pedHistDataChave(c.ultima_compra_site) <= pedHistDataChave(c.ultima_compra)',
    'pedHistDataChave(c.ultima_compra_site) < pedHistDataChave(c.ultima_compra)'
  );
  assert.notEqual(blocoMutado, mBloco[0], 'mutação: não consegui trocar o operador (o trecho mudou de forma?)');
  const off = carregar('off', blocoMutado);
  const clienteMesmoInstante = { ultima_compra: '2026-09-14T13:00:00', ultima_compra_site: '2026-09-14T13:00:00.000000' };
  const divergiu = off.notaUltimaSiteHtml(clienteMesmoInstante) !== '';
  check('mutação: "mesmo instante" passa a mostrar a nota por engano (deveria ficar vazio)', divergiu, true);
}

// FrontEnd 295 (passada do 294) — no card mobile em OFF os rótulos longos quebram em 2 linhas
// e os curtos não: todo rótulo reserva 2 linhas (colado ao valor) para os valores alinharem.
console.log('\nCard mobile em OFF: rótulos reservam 2 linhas');
{
  const mRot = src.match(/const rotCls = CLI_CANAL === 'off' \? '([^']*)' : '';/);
  check('rotCls existe e só vale em OFF', !!mRot, true);
  check('reserva 2 linhas colada ao valor', !!mRot && /min-h-\[2lh\]/.test(mRot[1]) && /items-end/.test(mRot[1]), true);
  check('o rótulo do card usa rotCls', /tracking-wide text-slate-500\$\{rotCls\}">\$\{rot\}/.test(src), true);
  // mutante (texto fixo): tirar a reserva
  const mut = src.replace("const rotCls = CLI_CANAL === 'off' ? ' min-h-[2lh] flex items-end' : '';", "const rotCls = '';");
  assert.notEqual(mut, src, 'mutação sem alvo');
  const mRotMut = mut.match(/const rotCls = CLI_CANAL === 'off' \? '([^']*)' : '';/);
  check('mutação: sem a reserva de 2 linhas é pega', !!mRotMut, false);
}

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
