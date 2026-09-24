// Plano 292 (Rodada 9, T5) — mesma hipótese de union do lado do FRONT: temPapel() lê
// window.__ROLE como CSV (injetado por guard.php via roles_de()) e faz .includes(), então
// um papel combinado tem de responder true para CADA papel que o compõe — nunca só o
// primeiro. Extrai o bloco real de app-shared.js (sem "eval" do arquivo inteiro: ele mexe
// em document.documentElement logo no topo e não há DOM aqui) e roda contra um window
// mockado, um __ROLE por vez.
//
// Revisão do Planejador (PR #151): a extração original casava LITERALMENTE
// `return __ROLES.includes(r);` — quando a mutação de teste trocou o corpo de temPapel()
// por `return __ROLES[0]===r;`, o regex não achava mais o bloco e o teste morria em
// "não achei o bloco", NUNCA chegando numa asserção real. Trocado por um regex que casa
// QUALQUER corpo de função de uma linha (`{[^}]*}`), então uma mutação no corpo carrega
// normalmente e é o `check()` de verdade que cai.
//
// Rodar: node deploy/test-papeis-uniao.js

const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '../web/app-shared.js'), 'utf8');
const m = src.match(/const __ROLES = .*?;\nfunction temPapel\(r\) \{[^}]*\}/);
if (!m) {
  console.error('FALHA  não achei o bloco __ROLES/temPapel em app-shared.js (mudou de forma, ex. corpo em mais de uma linha?) — atualize o regex deste teste');
  process.exit(1);
}
const trecho = m[0];

let falhas = 0;
// Grava o trecho extraído (sem interpolação de dado externo — é o próprio código-fonte do
// repo, mutado ou não) num módulo temporário e o carrega via require(), em vez de new
// Function(string): nada de código dinamicamente montado a partir de entrada não confiável.
// Um ARQUIVO NOVO por chamada (em vez de reusar um caminho e mexer em require.cache): no
// macOS o tmpdir() é um symlink (/var/... -> /private/var/...) e require() cacheia pelo
// realpath, então `delete require.cache[tmpMod]` com o caminho não resolvido não limpa
// nada — o módulo ficava PRESO no primeiro __ROLE já visto e cada chamada seguinte lia o
// CSV anterior.
const os = require('os');
let seq = 0;
const tmpFiles = [];
function temPapelPara(roleCsv, papel) {
  global.window = { __ROLE: roleCsv };
  const tmpMod = path.join(os.tmpdir(), `test-papeis-uniao-${process.pid}-${seq++}.cjs`);
  fs.writeFileSync(tmpMod, `${trecho}\nmodule.exports = { temPapel };\n`);
  tmpFiles.push(tmpMod);
  const { temPapel } = require(tmpMod);
  return temPapel(papel);
}
process.on('exit', () => { for (const f of tmpFiles) { try { fs.unlinkSync(f); } catch (_) {} } });
function check(nome, got, esperado) {
  if (got === esperado) { console.log(`  ok  ${nome}`); return; }
  console.log(`  FALHA  ${nome}: got=${JSON.stringify(got)} esperado=${JSON.stringify(esperado)}`);
  falhas++;
}

console.log('temPapel(): CSV combinado responde true para CADA papel que o compõe, em QUALQUER posição');
// De propósito, vários combos têm o papel testado FORA da 1ª posição — é o que faz uma
// mutação "só o primeiro papel" (ex.: `__ROLES[0]===r`) divergir de verdade.
const COMBOS = [
  'vendedor,midia', 'vendedor,midia,ficha', 'midia,ficha', 'ficha,midia', 'vendedor,anuncios',
  'midia,vendedor', 'ficha,midia,vendedor', 'anuncios,vendedor',
];
for (const csv of COMBOS) {
  const partes = csv.split(',');
  for (const p of partes) {
    check(`temPapel('${p}') com __ROLE="${csv}"`, temPapelPara(csv, p), true);
  }
  // não deve "vazar" papel que não está no CSV
  const foraDoCsv = ['admin', 'gestor', 'vendedor', 'midia', 'ficha', 'anuncios'].filter((r) => !partes.includes(r));
  for (const r of foraDoCsv) {
    check(`temPapel('${r}') com __ROLE="${csv}" (não pertence)`, temPapelPara(csv, r), false);
  }
}
// Asserções diretas (pedido do Planejador), com o papel testado fora da 1ª posição.
check("temPapel('vendedor') com __ROLE=\"midia,vendedor\" (vendedor é o 2º)", temPapelPara('midia,vendedor', 'vendedor'), true);
check("temPapel('vendedor') com __ROLE=\"ficha,midia,vendedor\" (vendedor é o 3º)", temPapelPara('ficha,midia,vendedor', 'vendedor'), true);

if (falhas) { console.log(`\n${falhas} FALHA(S)`); process.exit(1); }

// ============ MUTAÇÃO REAL (não simulada) ============
// Revisão do Planejador: a versão anterior comparava contra uma função PARALELA escrita à
// mão — não provava que ESTE arquivo de teste, rodando contra o CÓDIGO REAL de
// app-shared.js mutado, de fato falhava. Agora: gera uma cópia de app-shared.js com
// temPapel() trocado por "só o primeiro papel", extrai o bloco DA CÓPIA (mesmo regex
// acima, sem duplicar lógica) e roda os MESMOS `check()` de cima contra ela.
console.log('\nMutação real: temPapel() só-primeiro-papel derruba os checks acima');
const srcMutado = src.replace(
  /function temPapel\(r\) \{[^}]*\}/,
  "function temPapel(r) { const p = __ROLES[0]; return p === r; }"
);
if (srcMutado === src) {
  console.log('  FALHA  mutação: não consegui reescrever temPapel() em app-shared.js (função mudou de forma?) — atualize o regex deste teste');
  process.exit(1);
}
const mMutado = srcMutado.match(/const __ROLES = .*?;\nfunction temPapel\(r\) \{[^}]*\}/);
if (!mMutado) {
  console.log('  FALHA  mutação: o próprio regex de extração não achou o bloco na cópia mutada — o teste ficaria cego para essa mutação');
  process.exit(1);
}
const trechoMutado = mMutado[0];
function temPapelMutadoPara(roleCsv, papel) {
  global.window = { __ROLE: roleCsv };
  const tmpMod = path.join(os.tmpdir(), `test-papeis-uniao-mutante-${process.pid}-${seq++}.cjs`);
  fs.writeFileSync(tmpMod, `${trechoMutado}\nmodule.exports = { temPapel };\n`);
  tmpFiles.push(tmpMod);
  const { temPapel } = require(tmpMod);
  return temPapel(papel);
}
let falhouNaMutacao = 0; let primeiraFalha = null;
for (const csv of COMBOS) {
  for (const p of csv.split(',')) {
    const got = temPapelMutadoPara(csv, p);
    if (got !== true) {
      falhouNaMutacao++;
      if (!primeiraFalha) primeiraFalha = `temPapel('${p}') com __ROLE="${csv}": got=${got} esperado=true`;
    }
  }
}
check('a mutação "só o primeiro papel" derruba pelo menos um check real', falhouNaMutacao > 0, true);
if (primeiraFalha) console.log(`  (asserção real que caiu na cópia mutada: ${primeiraFalha})`);

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
