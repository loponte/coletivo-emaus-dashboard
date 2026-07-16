// Trava por chave com coalescing (plano 077). Garante que, para uma MESMA chave,
// só existe UMA execução de `fn` em voo por vez. Se chega outra chamada da mesma
// chave enquanto uma está em voo, ela é COALESCIDA (não dispara execução concorrente):
// marca "rodar de novo" e, quando a execução em voo termina, dispara UMA re-execução
// que relê o estado fresco e cobre o que chegou no meio. Chaves diferentes rodam em
// paralelo normalmente. Usado no bot para o telefone: mensagens do cliente que chegam
// durante a chamada do Claude CLI não geram uma 2ª resposta sobreposta.
export function comTravaPorChave(fn) {
  const emVoo = new Set();
  const reexecutar = new Set();
  return async function exec(chave, ...args) {
    if (emVoo.has(chave)) { reexecutar.add(chave); return; }
    emVoo.add(chave);
    try {
      return await fn(chave, ...args);
    } finally {
      emVoo.delete(chave);
      // chegou chamada nova durante o voo → cobre numa passada só, com os MESMOS
      // args (no bot, `fn` relê o histórico fresco do disco, então isso basta).
      // ponytail: a re-execução engole o próprio erro — `fn` já faz o log dele
      // (erro_cli/erro_processar); sem o .catch seria unhandledRejection.
      if (reexecutar.delete(chave)) exec(chave, ...args).catch(() => {});
    }
  };
}
