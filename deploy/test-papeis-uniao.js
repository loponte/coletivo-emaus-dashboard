// Plano 292 (Rodada 9, T5) — mesma hipótese de union do lado do FRONT: temPapel() lê
// window.__ROLE como CSV (injetado por guard.php via roles_de()) e faz .includes(), então
// um papel combinado tem de responder true para CADA papel que o compõe — nunca só o
// primeiro. Extrai as duas linhas reais de app-shared.js (sem "eval" do arquivo inteiro:
// ele mexe em document.documentElement logo no topo e não há DOM aqui) e roda contra um
// window mockado, um __ROLE por vez.
//
// Rodar: node deploy/test-papeis-uniao.js

const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '../web/app-shared.js'), 'utf8');
const m = src.match(/const __ROLES = .*?;\nfunction temPapel\(r\) \{ return __ROLES\.includes\(r\); \}/s);
if (!m) {
  console.error('FALHA  não achei o bloco __ROLES/temPapel em app-shared.js (mudou de forma?) — atualize o regex deste teste');
  process.exit(1);
}
const trecho = m[0];

let falhas = 0;
// Grava o trecho extraído (sem interpolação de dado externo — é o próprio código-fonte do
// repo) num módulo temporário e o carrega via require(), em vez de new Function(string):
// nada de código dinamicamente montado a partir de entrada não confiável. Um ARQUIVO NOVO
// por chamada (em vez de reusar um caminho e mexer em require.cache): no macOS o tmpdir()
// é um symlink (/var/... -> /private/var/...) e require() cacheia pelo realpath, então
// `delete require.cache[tmpMod]` com o caminho não resolvido não limpa nada — o módulo
// ficava PRESO no primeiro __ROLE já visto e cada chamada seguinte lia o CSV anterior.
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

console.log('temPapel(): CSV combinado responde true para CADA papel que o compõe');
const COMBOS = ['vendedor,midia', 'vendedor,midia,ficha', 'midia,ficha', 'vendedor,anuncios'];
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

// Mutação: uma versão QUEBRADA que só olha o primeiro papel do CSV tem de DIVERGIR da
// real em pelo menos um caso acima — senão este teste está cego para essa regressão.
function temPapelPrimeiroPapel(roleCsv, papel) {
  const primeiro = String(roleCsv || '').split(',').map((s) => s.trim()).filter(Boolean)[0] || '';
  return primeiro === papel;
}
console.log('\nMutação: "só o primeiro papel" diverge da real em pelo menos um caso real');
let divergiu = false;
outer:
for (const csv of COMBOS) {
  for (const p of csv.split(',')) {
    if (temPapelPara(csv, p) !== temPapelPrimeiroPapel(csv, p)) { divergiu = true; break outer; }
  }
}
check('a mutação "primeiro papel" teria sido pega', divergiu, true);

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
