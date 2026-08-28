<?php
/* Teste puro do Financeiro (Plano 248): prova os nomes exatos dos filtros medidos
   no smoke test de 28/08/2026 e a normalização dos dois shapes reais de lista.
   Sem bootstrap, banco, sessão, token ou rede. */
declare(strict_types=1);

require __DIR__ . '/../web/inc/financeiro.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  $falhas++;
  echo "  FALHA  $nome: got=" . var_export($got, true) . " esperado=" . var_export($esperado, true) . "\n";
}

echo "== Financeiro: regras puras ==\n";
check('params pagar: vencimento + situacao singular + limite 100',
  financeiro_params('pagar', '2026-08-01', '2026-08-31', 1, 3),
  ['dataVencimentoInicial' => '2026-08-01', 'dataVencimentoFinal' => '2026-08-31',
   'pagina' => 3, 'limite' => 100, 'situacao' => 1]);
check('params receber: dataInicial/dataFinal + situacoes[] + limite 100',
  financeiro_params('receber', '2026-08-01', '2026-08-31', 2, 4),
  ['dataInicial' => '2026-08-01', 'dataFinal' => '2026-08-31',
   'pagina' => 4, 'limite' => 100, 'situacoes[]' => 2]);
check('params sem situação não envia filtro',
  financeiro_params('pagar', '2026-08-01', '2026-08-31', null, 1),
  ['dataVencimentoInicial' => '2026-08-01', 'dataVencimentoFinal' => '2026-08-31',
   'pagina' => 1, 'limite' => 100]);

$pagar = [[
  'id' => 101,
  'situacao' => 1,
  'vencimento' => '2026-08-12',
  'valor' => 150.75,
  'contato' => ['id' => 7001],
  'formaPagamento' => ['id' => 11],
]];
$callbackIds = [];
$pagarNorm = financeiro_normalizar('pagar', $pagar, function (int $id) use (&$callbackIds): ?string {
  $callbackIds[] = $id;
  return $id === 7001 ? 'Fornecedor Fictício' : null;
});
check('pagar resolve nome pelo callback', [$callbackIds, $pagarNorm[0]['nome']], [[7001], 'Fornecedor Fictício']);
check('pagar normaliza lista sem documento', $pagarNorm[0], [
  'id' => 101, 'vencimento' => '2026-08-12', 'emissao' => null, 'valor' => 150.75,
  'situacao' => 1, 'situacao_rotulo' => 'Em aberto', 'nome' => 'Fornecedor Fictício',
  'documento' => null, 'contato_id' => 7001, 'url' => null,
]);

$receber = [[
  'id' => 202,
  'idOrigem' => 9002,
  'situacao' => 2,
  'vencimento' => '2026-08-20',
  'valor' => 225.25,
  'dataEmissao' => '2026-08-02',
  'contato' => ['id' => 8002, 'nome' => 'Cliente Fictícia', 'numeroDocumento' => '000.000.000-00', 'tipo' => 'F'],
  'formaPagamento' => ['id' => 22],
  'contaContabil' => ['id' => 33, 'descricao' => 'Vendas fictícias'],
  'origem' => ['tipoOrigem' => 'Venda', 'numero' => 'NF-FICTICIA-42', 'dataEmissao' => '2026-08-02',
               'valor' => 225.25, 'url' => 'https://example.test/documento-ficticio'],
  'linkBoleto' => null,
  'linkQRCodePix' => null,
]];
$receberNorm = financeiro_normalizar('receber', $receber, static fn(int $id): ?string => 'não deveria chamar');
check('receber usa nome da lista, documento e URL da origem',
  [$receberNorm[0]['nome'], $receberNorm[0]['documento'], $receberNorm[0]['url']],
  ['Cliente Fictícia', 'NF-FICTICIA-42', 'https://example.test/documento-ficticio']);
check('situação 2 de receber tem rótulo Recebido', $receberNorm[0]['situacao_rotulo'], 'Recebido');

check('totais somam apenas situações 1 e 2', financeiro_totais(array_merge($pagarNorm, $receberNorm)),
  ['em_aberto' => 150.75, 'pago' => 225.25, 'n' => 2]);
check('período padrão respeita fevereiro não bissexto', financeiro_periodo_padrao('2026-02-10'),
  ['2026-02-01', '2026-02-28']);

if ($falhas) { echo "\n$falhas CHECK(S) FALHARAM\n"; exit(1); }
echo "\ntest-financeiro: TODOS OS CHECKS PASSARAM\n";
