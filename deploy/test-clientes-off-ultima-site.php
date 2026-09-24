<?php
/* Plano 294 (T1) — "Vendas OFF": cada linha do cliente ganha `ultima_compra_site` (a
   compra mais recente do cliente FORA do balcão), pro front avisar quando ela for mais
   nova que a do balcão ("última no site: DD/MM"). Só com `canal=off`; `todos`/`site`
   respondem igual a hoje.

   Extrai o SQL real da query nova de api/clientes.php por regex (não reimplementa) e
   roda contra um fixture — cliente com site MAIS recente, cliente só de balcão (sem
   nenhuma compra fora dele) e cliente com site MAIS ANTIGO. Confere também, com
   EXPLAIN QUERY PLAN, que o IN(...) usa idx_pedidos_cliente (memória: SQLite sem
   ANALYZE escolhe índice errado e nunca termina).

   Rodar: php deploy/test-clientes-off-ultima-site.php */

$src = file_get_contents(__DIR__ . '/../web/api/clientes.php');
if (!preg_match('/\$siteSt = \$pdo->prepare\("(.*?)"\);/s', $src, $m)) {
  fwrite(STDERR, "FALHA  não achei a query de ultima_compra_site em api/clientes.php (mudou de forma?) — atualize o regex deste teste\n");
  exit(1);
}
$sql = $m[1];
if (!str_contains($sql, "origem != 'bling'") || !str_contains($sql, 'cliente_id IN')) {
  fwrite(STDERR, "FALHA  a query extraída não tem a cara esperada (origem != 'bling' / cliente_id IN) — regex pegou o trecho errado?\n$sql\n");
  exit(1);
}

$pdo = new PDO('sqlite::memory:', null, null, [
  PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$pdo->exec("CREATE TABLE pedidos (numero TEXT PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT, cancelado INTEGER DEFAULT 0, origem TEXT, vendedor TEXT)");
$pdo->exec("CREATE INDEX idx_pedidos_cliente ON pedidos(cliente_id)");

$ins = $pdo->prepare('INSERT INTO pedidos (numero, cliente_id, data_criacao, cancelado, origem, vendedor) VALUES (?,?,?,?,?,?)');
$fixture = [
  // cliente 1 — site MAIS RECENTE que o balcão
  ['B1', 1, '2026-09-14T13:00:00', 0, 'bling', 'Larissa'],
  ['1001', 1, '2026-09-20T10:00:00', 0, 'seed', null],
  // cliente 2 — SÓ balcão, nenhuma compra de site (ultima_compra_site tem de sair NULL)
  ['B2', 2, '2026-09-10T09:00:00', 0, 'bling', 'Allan'],
  // cliente 3 — site MAIS ANTIGO que o balcão (front não mostra nota, mas o campo existe)
  ['B3', 3, '2026-09-18T09:00:00', 0, 'bling', 'Larissa'],
  ['1003', 3, '2026-09-01T09:00:00', 0, 'webhook', null],
  // cliente 3 também tem uma compra CANCELADA de site mais recente — não pode contar
  ['1004', 3, '2026-09-22T09:00:00', 1, 'webhook', null],
  // ruído: cliente 4 não está nos $ids desta página — não pode aparecer no resultado
  ['1005', 4, '2026-09-23T09:00:00', 0, 'webhook', null],
];
foreach ($fixture as [$num, $cid, $data, $cancelado, $origem, $vendedor]) $ins->execute([$num, $cid, $data, $cancelado, $origem, $vendedor]);

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

/** troca o `($ph)` literal (nome da variável PHP dentro da string extraída — nunca foi
    interpolado, veio cru do código-fonte) pela lista de placeholders de verdade. */
function montarSql(string $sqlComPh, int $n): string {
  return str_replace('($ph)', '(' . implode(',', array_fill(0, $n, '?')) . ')', $sqlComPh);
}
function rodar(PDO $pdo, string $sql, array $ids, ?string $de, ?string $ate): array {
  $st = $pdo->prepare(montarSql($sql, count($ids)));
  $st->execute([...$ids, $de, $de, $ate, $ate]);
  $out = [];
  foreach ($st->fetchAll() as $r) $out[(int) $r['cid']] = $r['ultima_compra_site'];
  return $out;
}

$ids = [1, 2, 3];   // "ids da página" — cliente 4 fica de fora de propósito
$out = rodar($pdo, $sql, $ids, null, null);

check('cliente 1: site mais recente sai certo', $out[1] ?? null, '2026-09-20T10:00:00');
check('cliente 2: só balcão -> NULL (nenhuma linha, não aparece no map)', array_key_exists(2, $out), false);
check('cliente 3: pega o site NÃO cancelado mais recente (ignora o cancelado de 22/09)', $out[3] ?? null, '2026-09-01T09:00:00');
check('cliente 4 (fora da página) não aparece no resultado', array_key_exists(4, $out), false);

// filtro de período (:de/:ate) — mesmo critério do agg
$comPeriodo = rodar($pdo, $sql, $ids, '2026-09-05', '2026-09-25');
check('período de=05/09: exclui a compra de site do cliente 3 (01/09, fora do período)',
      array_key_exists(3, $comPeriodo), false);
check('período não mexe no cliente 1 (dentro da janela)', $comPeriodo[1] ?? null, '2026-09-20T10:00:00');

echo "\nEXPLAIN QUERY PLAN: o IN(cliente_id) usa o índice\n";
$stEx = $pdo->prepare('EXPLAIN QUERY PLAN ' . montarSql($sql, count($ids)));
$stEx->execute([...$ids, null, null, null, null]);
$plano = implode(' | ', array_column($stEx->fetchAll(), 'detail'));
echo "  $plano\n";
check('usa idx_pedidos_cliente', str_contains($plano, 'USING INDEX idx_pedidos_cliente'), true);
check('NÃO faz SCAN da tabela inteira', str_contains($plano, 'SCAN p'), false);

/* MUTAÇÃO (prova de que o teste morde): tirar o filtro `origem != 'bling'` faz o
   cliente 2 (só balcão) e o cliente 1 devolverem a compra do BALCÃO como se fosse de
   site — divergência real e visível no resultado. */
echo "\nMutação: sem 'origem != bling', o resultado muda de verdade\n";
$sqlIngenuo = str_replace("AND p.origem != 'bling'\n", '', $sql);
if ($sqlIngenuo === $sql) { echo "  FALHA  mutação: não consegui remover o filtro (string não bateu)\n"; $falhas++; }
else {
  $outIngenuo = rodar($pdo, $sqlIngenuo, $ids, null, null);
  check('mutação: cliente 2 (só balcão) passa a aparecer como se tivesse "site"',
        array_key_exists(2, $outIngenuo), true);
  check('mutação: diverge do resultado correto', $outIngenuo !== $out, true);
}

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
