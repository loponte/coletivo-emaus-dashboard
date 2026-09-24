<?php
/* Plano 292 (Rodada 9, T1) — a coluna `pedidos.data_criacao` mistura 4 formatos conforme a
   origem do pedido:
     api      "2013-11-24T11:26:57.781235"  (com microssegundos)
     bling    "2026-09-14"                  (sem hora — meia-noite implícita)
     seed     "2026-09-14T13:47:42"
     webhook  "2026-09-14T13:47:42"
   Em produção NENHUM cliente tem ordem textual ≠ ordem por data real hoje (recon do
   plano), mas ORDER BY textual empata errado entre formatos DIFERENTES no MESMO dia — é
   robustez para o próximo pedido nesse formato, não correção de um bug visto. Este teste
   prova a normalização (julianday(substr(...,1,19))) com um fixture que mistura os 4
   formatos + um empate exato no mesmo dia/hora, e que ninguém troca a ORDER BY por
   `Number(numero)` (numero é TEXTO — "B60592" vira NaN).

   NÃO reimplementa a query: extrai o SQL de dentro de api/clientes.php (bloco
   `pedidos_de`) por regex e roda ELE contra o fixture — se alguém editar a ORDER BY lá e
   esquecer aqui, o teste ainda está testando o código real, não uma cópia que pode
   divergir.

   Rodar: php deploy/test-historico-ordem.php */

$src = file_get_contents(__DIR__ . '/../web/api/clientes.php');
if (!preg_match('/if \(\$pedidosDe > 0\) \{.*?\$st = \$pdo->prepare\("(.*?)"\);/s', $src, $m)) {
  fwrite(STDERR, "FALHA  não achei o bloco SQL de pedidos_de em api/clientes.php (mudou de forma?) — atualize o regex deste teste\n");
  exit(1);
}
$sql = str_replace('$canalSql', '', $m[1]);   // sem filtro de canal neste teste (histórico completo)
if (!str_contains($sql, 'julianday')) {
  fwrite(STDERR, "FALHA  a query extraída não usa julianday() — regex pegou o trecho errado?\n$sql\n");
  exit(1);
}

$pdo = new PDO('sqlite::memory:', null, null, [
  PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$pdo->exec("CREATE TABLE pedidos (numero TEXT PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT,
  situacao TEXT, cancelado INTEGER DEFAULT 0, forma_pagamento TEXT, forma_envio TEXT,
  valor_total REAL, cidade TEXT, estado TEXT, cupom TEXT, utm_campaign TEXT,
  rastreamento TEXT, vendedor TEXT, origem TEXT)");

/* Fixture: um cliente (id 72247622, o Fernando do recon) com pedidos nos 4 formatos,
   fora de ordem na INSERÇÃO de propósito, mais DOIS pedidos com data_criacao BYTE A BYTE
   IDÊNTICA (mesmo instante, mesma origem) — só o desempate `p.numero DESC` decide a
   ordem entre eles, e é esse desempate que a query TEM de ter (sem ele, SQLite não
   garante nada para linhas empatadas). */
$ins = $pdo->prepare('INSERT INTO pedidos (numero, cliente_id, data_criacao, origem) VALUES (?,?,?,?)');
$fixture = [
  ['B57492', '2025-09-22T09:00:00',              'bling'],   // mais antigo
  ['72090',  '2026-09-04',                        'bling'],   // sem hora = meia-noite
  ['B65183', '2026-09-14T13:47:42.781235',        'api'],     // microssegundos
  ['72500',  '2026-09-23T10:00:00.999999',        'api'],     // mais recente
  // empate EXATO (mesmo texto) — só numero DESC decide: '72910' > '72304' lexical e numericamente
  ['72304',  '2026-09-14T13:47:42',               'webhook'],
  ['72910',  '2026-09-14T13:47:42',               'webhook'],
];
foreach ($fixture as [$num, $data, $origem]) $ins->execute([$num, 72247622, $data, $origem]);

$st = $pdo->prepare($sql);
$st->bindValue(':cid', 72247622, PDO::PARAM_INT);
$st->execute();
$ordem = array_column($st->fetchAll(), 'numero');

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

check('ordem: mais recente primeiro, empate exato por numero DESC, 4 formatos misturados',
      $ordem, ['72500', 'B65183', '72910', '72304', '72090', 'B57492']);

/* MUTAÇÃO (prova de que o teste morde): sem o desempate `p.numero DESC`, as duas linhas
   empatadas ('72304' e '72910', mesmo data_criacao byte a byte) não têm ordem GARANTIDA
   pela SQL — o SQL padrão não promete nada para linhas empatadas sem tie-break explícito
   (na prática o resultado muda com a ordem física de inserção/plano de consulta, o que
   testei à mão — não vira asserção aqui por ser detalhe de implementação, não contrato).
   A prova que FICA como teste automatizado é estrutural: a cláusula tem de estar no SQL
   real, e removê-la faz este check cair — é o suficiente para pegar quem apagar o
   desempate por engano. */
check('a query real tem o desempate p.numero DESC', str_contains($sql, 'p.numero DESC'), true);
$sqlSemDesempate = str_replace(', p.numero DESC', '', $sql);
check('mutação: remover a cláusula muda o SQL (o check acima cairia)', $sqlSemDesempate !== $sql, true);

check('nenhum numero vira int/NaN na query (numero é TEXTO)',
      array_map('gettype', $ordem), array_fill(0, count($ordem), 'string'));

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
