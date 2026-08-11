// Check da grade por tamanho do QR (web/op.php, 2026-08-10).
// As funções vivem inline num <script> do PHP; aqui replicamos as puras e
// travamos o que quebra em silêncio: o resíduo do balde sem tamanho (coluna -1)
// gravado entre 21/07 e 10/08, que conta no total mas não cabe em célula
// nenhuma, e a presunção da etapa concluída à mão sem tamanho lançado.
// Rodar: node deploy/test-op-por-tamanho.mjs
import assert from 'node:assert/strict';

const TAMANHOS = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XG2'];

// `op` = o recorte de OPDATA que estas funções leem.
const feitoTams = (op, etapa) => {
  const linhas = op.produzido?.[etapa] || {};
  const out = TAMANHOS.map(() => 0);
  Object.keys(linhas).forEach((l) => {
    Object.keys(linhas[l] || {}).forEach((c) => {
      const i = Number(c);
      if (i >= 0 && i < out.length) out[i] += Number(linhas[l][c] ?? 0);
    });
  });
  return out;
};
const feitoSetor = (op, etapa) =>
  Object.values(op.produzido?.[etapa] || {}).reduce(
    (s, tams) => s + Object.values(tams).reduce((a, b) => a + Number(b), 0), 0);

// Etapa CONCLUÍDA sem nenhum tamanho lançado = fez o que a ficha pede.
const presumido = (op, etapa) =>
  !!op.etapas?.[etapa]?.done
  && !feitoTams(op, etapa).some((n) => n > 0)
  && (op.meta || []).some((n) => n > 0);
const tamsConta  = (op, etapa) => (presumido(op, etapa) ? op.meta : feitoTams(op, etapa));
const residuo    = (op, etapa) =>
  Math.max(0, feitoSetor(op, etapa) - tamsConta(op, etapa).reduce((a, b) => a + b, 0));
const contaSetor = (op, etapa) =>
  tamsConta(op, etapa).reduce((a, b) => a + b, 0) + residuo(op, etapa);

const deltaTams = (op, etapa, digitado) => {
  const salvo = feitoTams(op, etapa);
  return digitado.map((n, c) => n - (salvo[c] || 0));
};

// 1) soma as LINHAS da grade no mesmo tamanho (a célula mostra o tamanho inteiro)
{
  const op = { produzido: { corte: { 0: { 0: 5, 2: 3 }, 1: { 0: 4 } } } };
  assert.deepEqual(feitoTams(op, 'corte'), [9, 0, 3, 0, 0, 0, 0]);
  assert.equal(residuo(op, 'corte'), 0);
}

// 2) o balde -1 NÃO entra em célula, mas continua no total do setor
{
  const op = { produzido: { estamparia: { 0: { '-1': 40, 1: 6 } } } };
  assert.deepEqual(feitoTams(op, 'estamparia'), [0, 6, 0, 0, 0, 0, 0]);
  assert.equal(feitoSetor(op, 'estamparia'), 46);
  assert.equal(residuo(op, 'estamparia'), 40);
  // total na tela = células + resíduo → bate com o painel, não zera 40 peças
  const digitado = [0, 6, 0, 0, 0, 0, 0];
  assert.equal(digitado.reduce((a, b) => a + b, 0) + residuo(op, 'estamparia'), 46);
}

// 3) confirmar sem mexer em nada grava ZERO (append-only não duplica)
{
  const op = { produzido: { corte: { 0: { 0: 5, 1: 2 } } } };
  const d = deltaTams(op, 'corte', [5, 2, 0, 0, 0, 0, 0]);
  assert.deepEqual(d, [0, 0, 0, 0, 0, 0, 0]);
  assert.ok(!d.some((n) => n !== 0));
}

// 4) corrigir pra menos gera delta NEGATIVO só no tamanho mexido
{
  const op = { produzido: { corte: { 0: { 0: 5, 1: 2 } } } };
  assert.deepEqual(deltaTams(op, 'corte', [3, 2, 0, 0, 0, 0, 0]),
                   [-2, 0, 0, 0, 0, 0, 0]);
}

// 5) setor sem nenhum lançamento: células zeradas, sem NaN
{
  assert.deepEqual(feitoTams({}, 'costura'), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(residuo({}, 'costura'), 0);
  assert.deepEqual(deltaTams({}, 'costura', [1, 0, 0, 0, 0, 0, 0]),
                   [1, 0, 0, 0, 0, 0, 0]);
}

// 6) o array enviado tem uma posição por tamanho do modelo (adulto: 7)
{
  assert.equal(deltaTams({}, 'corte', TAMANHOS.map(() => 0)).length, 7);
}

// --- veredito da conferência do estoque (Plano 110, revisto 2026-08-10) ---
// Réplica da decisão de pintaConfere: por tamanho E total, com a ressalva do balde
// sem tamanho. É ramificada — é onde erro passa despercebido.
const veredito = (metaT, recebT, resto) => {
  const linhas = metaT.map((m, c) => ({ esperado: m, recebido: recebT[c], dif: recebT[c] - m }))
                      .filter((l) => l.esperado > 0 || l.recebido > 0);
  const trocados = linhas.filter((l) => l.dif !== 0);
  const dif      = recebT.reduce((a, b) => a + b, 0) + resto - metaT.reduce((a, b) => a + b, 0);
  const faltando = trocados.reduce((s, l) => s + (l.dif < 0 ? -l.dif : 0), 0);
  if (resto > 0 && dif >= 0 && faltando <= resto) return 'incompleto';
  if (dif === 0 && trocados.length === 0) return 'confere';
  return 'divergencia';
};
const META = [10, 10, 10, 0, 0, 0, 0];

// 7) tudo certo bate
assert.equal(veredito(META, [10, 10, 10, 0, 0, 0, 0], 0), 'confere');

// 8) O CASO QUE O TOTAL x TOTAL NÃO PEGAVA: 2 P a menos + 2 M a mais.
//    Total fecha em 30, mas é caixa errada saindo pro cliente.
assert.equal(veredito(META, [10, 8, 12, 0, 0, 0, 0], 0), 'divergencia');

// 9) falta de verdade
assert.equal(veredito(META, [10, 10, 5, 0, 0, 0, 0], 0), 'divergencia');

// 10) resíduo cobre o buraco → "incompleto", NÃO falso faltante. As 18 peças sem
//     tamanho podem ser justamente os P e M que a conferência não vê.
assert.equal(veredito(META, [10, 2, 0, 0, 0, 0, 0], 18), 'incompleto');

// 11) o resíduo NÃO pode engolir divergência real: falta maior do que ele acusa.
assert.equal(veredito(META, [0, 2, 0, 0, 0, 0, 0], 18), 'divergencia');

// --- etapa concluída à mão, sem tamanho lançado (decisão do operador 10/08) ---
// "Concluiu o número que está lá": a grade da ficha vira o que foi feito.

// 12) concluída e vazia → conta a ficha inteira, sem inventar resíduo
{
  const op = { produzido: {}, etapas: { estoque: { done: true } }, meta: META };
  assert.ok(presumido(op, 'estoque'));
  assert.deepEqual(tamsConta(op, 'estoque'), META);
  assert.equal(residuo(op, 'estoque'), 0);
  assert.equal(contaSetor(op, 'estoque'), 30);
}

// 13) NÃO concluída e vazia continua vazia — presumir aqui inventaria produção
{
  const op = { produzido: {}, etapas: { estoque: { done: false } }, meta: META };
  assert.ok(!presumido(op, 'estoque'));
  assert.deepEqual(tamsConta(op, 'estoque'), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(contaSetor(op, 'estoque'), 0);
}

// 14) quem já lançou UM tamanho manda no número: a presunção sai de cena.
//     Sem isso, corrigir 30 para 5 mostraria 30 de novo na próxima abertura.
{
  const op = { produzido: { estoque: { 0: { 1: 5 } } },
               etapas: { estoque: { done: true } }, meta: META };
  assert.ok(!presumido(op, 'estoque'));
  assert.deepEqual(tamsConta(op, 'estoque'), [0, 5, 0, 0, 0, 0, 0]);
  assert.equal(contaSetor(op, 'estoque'), 5);
}

// 15) concluída com lançamento SÓ no balde -1 (40) e ficha de 30: a ficha explica
//     30, as outras 10 continuam contando como resíduo. Total 40 — nem perde
//     peça, nem inventa. (Se `residuo` olhasse feitoTams, daria 40+30 = 70.)
{
  const op = { produzido: { estoque: { 0: { '-1': 40 } } },
               etapas: { estoque: { done: true } }, meta: META };
  assert.ok(presumido(op, 'estoque'));
  assert.equal(residuo(op, 'estoque'), 10);
  assert.equal(contaSetor(op, 'estoque'), 40);
  assert.equal(feitoSetor(op, 'estoque'), 40);   // o total do painel, intacto
}

// 16) a conferência da ficha concluída à mão passa a FECHAR (era o pedido).
{
  const op = { produzido: {}, etapas: { estoque: { done: true } }, meta: META };
  assert.equal(veredito(META, tamsConta(op, 'estoque'), residuo(op, 'estoque')), 'confere');
}

// --- excedente de corte por tamanho (2026-08-10) ---
// "se o corte tiver a mais, mostrar que o pedido é X e o corte tem X e mostrar
//  quanto a mais tem cada tamanho".
const excedenteTams = (op) => {
  const alvo  = op.meta;
  const corte = feitoTams(op, 'corte');
  return TAMANHOS.map((rot, c) => ({ rot, n: (corte[c] || 0) - (alvo[c] || 0) }))
                 .filter((l) => l.n > 0)
                 .map((l) => `${l.rot} +${l.n}`).join(', ');
};

// 17) só os tamanhos que passaram do pedido aparecem — o que veio a menos não
//     é excedente (é assunto da conferência, não deste aviso).
{
  const op = { produzido: { corte: { 0: { 0: 10, 1: 8, 2: 14 } } }, meta: META };
  assert.equal(excedenteTams(op), 'M +4');
  assert.equal(contaSetor(op, 'corte'), 32);
}

// 18) corte lançado só no balde sem tamanho: NENHUM tamanho é listado. O alvo
//     daquele índice é sempre 0, então listar viraria "a mais" falso em toda
//     ficha — o motivo pelo qual o backend compara totais.
{
  const op = { produzido: { corte: { 0: { '-1': 36 } } }, meta: META };
  assert.equal(excedenteTams(op), '');
  assert.equal(contaSetor(op, 'corte'), 36);   // as 36 continuam no total
}

// --- guarda do zero que some ao focar (Plano 215, 2026-08-11) ---
// Campo esvaziado é lido como 0 — e o que se grava é a DIFERENÇA. Se a tela deixar um
// campo com número de verdade em branco, o delta é NEGATIVO e apaga peça apontada.
// É por isso que web/op.php só limpa no foco quando o valor é exatamente "0", e devolve
// o "0" no blur. Este teste trava a consequência; quem prova o handler é o navegador.
{
  const op = { produzido: { corte: { 0: { 0: 12 } } } };
  assert.deepEqual(deltaTams(op, 'corte', [0, 0, 0, 0, 0, 0, 0])[0], -12,
    'campo vazio/zerado sobre um salvo de 12 manda delta -12');
  assert.deepEqual(deltaTams(op, 'corte', [12, 0, 0, 0, 0, 0, 0])[0], 0,
    'campo devolvido a 12 (ou nunca tocado) manda delta 0');
  console.log('ok: delta negativo de campo esvaziado está travado');
}

// --- materializar a presunção no modal "Ajustar" (Plano 216, 2026-08-11) ---
// Plano 216: materializar a presunção tem que ser NEUTRO no número que as telas mostram.
// Antes: etapa concluída à mão, nada por tamanho, meta 21, balde -1 com 5 → conta 21.
// Depois de gravar a grade inteira E zerar o -1 → por_tam 21, total 21 → conta 21.
// Se o -1 NÃO for zerado, total vira 26 e o número cresce sozinho — é o bug que o
// zeramento evita.
{
  const meta = [3, 3, 3, 3, 3, 3, 3];              // 21 no total
  const conta = (porTam, total) => {
    const presum = porTam === 0 && true && meta.reduce((a, b) => a + b, 0) > 0;
    const base = presum ? meta.reduce((a, b) => a + b, 0) : porTam;
    return base + Math.max(0, total - base);
  };
  assert.equal(conta(0, 5), 21, 'antes: presumido, o resíduo de 5 não muda o número');
  assert.equal(conta(21, 21), 21, 'depois de materializar e zerar o -1: mesmo número');
  assert.equal(conta(21, 26), 26, 'sem zerar o -1, o número cresceria para 26');
  console.log('ok: materializar a presunção é neutro quando o balde -1 é zerado junto');
}

console.log('ok: grade por tamanho + veredito + etapa concluída à mão + excedente (18 casos)');
