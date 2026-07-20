// Solta a trava de crise de um número, pra o bot voltar a atendê-lo. Uso:
//   node soltar-crise.js <telefone>
// A trava de crise é permanente de propósito (decisão do operador 2026-07-20): o bot só volta
// quando alguém a solta explicitamente aqui — nunca sozinho. (123)
import { soltarCrise, travadoPorCrise } from './src/persistencia.js';

const tel = (process.argv[2] || '').replace(/[^\d:lid]/gi, '');   // aceita telefone ou "lid:..."
if (!tel) {
  console.error('uso: node soltar-crise.js <telefone>   (ex.: 5511999999999 ou lid:4574307954817)');
  process.exit(1);
}
if (!travadoPorCrise(tel)) {
  console.log(`${tel} não está travado por crise (nada a fazer).`);
  process.exit(0);
}
soltarCrise(tel);
console.log(`crise solta: ${tel} volta a ser atendido pelo bot no próximo contato.`);
