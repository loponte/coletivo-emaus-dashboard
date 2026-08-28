<?php
/* inc/financeiro.php — regras puras das contas do Bling (Plano 248).
   Sem banco, sessão ou rede: os nomes diferentes dos filtros de pagar/receber ficam
   concentrados aqui e protegidos por teste, em vez de espalhados pelo endpoint. */
declare(strict_types=1);

const FINANCEIRO_SITUACOES = [
  1 => 'Em aberto',
  2 => 'Pago',
  3 => 'Parcial',
  4 => 'Devolvido',
  5 => 'Cancelado',
];

function financeiro_params(string $tipo, string $de, string $ate, ?int $situacao, int $pagina): array {
  if ($tipo === 'receber') {
    $params = [
      'dataInicial' => $de,
      'dataFinal' => $ate,
      'pagina' => $pagina,
      'limite' => 100,
    ];
    if ($situacao !== null) $params['situacoes[]'] = $situacao;
    return $params;
  }

  $params = [
    'dataVencimentoInicial' => $de,
    'dataVencimentoFinal' => $ate,
    'pagina' => $pagina,
    'limite' => 100,
  ];
  if ($situacao !== null) $params['situacao'] = $situacao;
  return $params;
}

function financeiro_normalizar(string $tipo, array $rows, callable $nomePorContato): array {
  $situacoes = FINANCEIRO_SITUACOES;
  if ($tipo === 'receber') $situacoes[2] = 'Recebido';

  return array_map(static function (array $row) use ($tipo, $nomePorContato, $situacoes): array {
    $contatoId = isset($row['contato']['id']) ? (int)$row['contato']['id'] : null;
    $nome = trim((string)($row['contato']['nome'] ?? ''));
    if ($nome === '' && $contatoId !== null && $contatoId > 0) {
      $resolvido = $nomePorContato($contatoId);
      $nome = $resolvido === null ? '' : trim((string)$resolvido);
    }
    $situacao = (int)($row['situacao'] ?? 0);

    return [
      'id' => (int)($row['id'] ?? 0),
      'vencimento' => $row['vencimento'] ?? null,
      'emissao' => $row['dataEmissao'] ?? null,
      'valor' => (float)($row['valor'] ?? 0),
      'situacao' => $situacao,
      'situacao_rotulo' => $situacoes[$situacao] ?? 'Desconhecido',
      'nome' => $nome !== '' ? $nome : null,
      'documento' => $tipo === 'receber' ? ($row['origem']['numero'] ?? null) : null,
      'contato_id' => $contatoId,
      'url' => $tipo === 'receber' ? ($row['origem']['url'] ?? null) : null,
    ];
  }, $rows);
}

function financeiro_totais(array $rowsNormalizadas): array {
  $totais = ['em_aberto' => 0.0, 'pago' => 0.0, 'n' => count($rowsNormalizadas)];
  foreach ($rowsNormalizadas as $row) {
    if (($row['situacao'] ?? null) === 1) $totais['em_aberto'] += (float)($row['valor'] ?? 0);
    if (($row['situacao'] ?? null) === 2) $totais['pago'] += (float)($row['valor'] ?? 0);
  }
  return $totais;
}

function financeiro_periodo_padrao(string $hoje): array {
  $data = DateTimeImmutable::createFromFormat('!Y-m-d', $hoje);
  if (!$data) return ['', ''];
  return [$data->modify('first day of this month')->format('Y-m-d'),
          $data->modify('last day of this month')->format('Y-m-d')];
}
