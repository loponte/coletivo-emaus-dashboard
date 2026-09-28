<?php
/* Plano 304-B — estoque com UM número só (inc/produto_estoque_unico.php).
   Rodar: php deploy/test-produto-estoque-unico.php   → "Tudo certo (mutações confirmadas).", exit 0.

   A pessoa digita N = o estoque que quer VER (o virtual). O servidor lê AO VIVO físico e
   virtual (GET /estoques/saldos), calcula reservas = max(0, físico − virtual), grava o
   balanço físico = N + reservas (POST /estoques, operação B) e relê.

   Bling FALSO com ESTADO, pelos stubs de bling_get()/bling_request()
   ($GLOBALS['BLING_GET_STUB'] / ['BLING_REQUEST_STUB']): o balanço muda o físico, o
   virtual é sempre físico − reservas, a estampa 'V' devolve o saldo da camiseta lisa
   (como o Bling real, Plano 303) e passa a ter saldo próprio depois do PATCH pra 'F'.
   O falso REJEITA o que o real rejeita: `idsProdutos[]` com colchete em dobro (lição do
   Plano 295), 'F' sem lancamentoEstoque P/M/A (Passo 0 do 303), POST /estoques fora do
   formato.

   Cobre: N=5 com físico 8 e virtual 6 grava 7; reservas 0 grava N; virtual acima do
   físico grava N; pedido que entra entre a leitura e o balanço vira aviso com o número
   real; estampa 'V' troca pra 'F' ANTES de ler o saldo (o próprio, não o da lisa);
   estampa 'F' só faz a conta; dry_run devolve a conta sem POST nem PATCH; falha na
   leitura ao vivo = nada gravado (e a estampa volta pra 'V'); releitura que falha
   depois de gravar avisa; o item do lote carrega a conta.

   Mutantes (substituição de TEXTO fixo numa cópia de web/inc, nunca por ref git), cada
   um TEM de derrubar o check citado:
     M1 gravar N direto no físico            → "S: N=5, físico 8, virtual 6 grava 7"
     M2 ignorar o max(0, …) das reservas      → "virtual acima do físico: grava N (5)"
     M3 estampa pula a troca do 303           → "estampa V: grava 8 (N 7 + 1 reserva PRÓPRIA)"
     M4 dry_run grava de verdade              → "dry_run S: nenhum POST/PATCH"
     M5 leitura falhou e grava assim mesmo    → "GET ao vivo falhou: nenhuma escrita"
     M6 espelho com o número digitado         → "pedido entrou: espelho com o virtual RELIDO (4), não o digitado (5)"
     M7 sem atualizar o espelho               → "S: espelho local fica com o virtual relido (5)"
   O espelho (bling_produtos.estoque) é de onde a tabela de Produtos do 304-A tira a coluna
   Estoque: sem M6/M7 a linha ficaria velha até o sync de 6 h.

   Modo interno: `--web=<dir> --rodar` executa os cenários contra aquele web/ e imprime
   JSON; o modo normal roda contra o web/ do repositório e depois contra cada mutante. */
declare(strict_types=1);

$opts = getopt('', ['web:', 'rodar']);
if (isset($opts['rodar'])) { rodar_cenarios((string) $opts['web']); exit(0); }

function rodar_subprocesso(string $web): ?array {
  $saida = shell_exec('php ' . escapeshellarg(__FILE__) . ' --rodar --web=' . escapeshellarg($web) . ' 2>&1');
  $j = json_decode((string) $saida, true);
  if (!is_array($j)) { echo "  SAÍDA INESPERADA do subprocesso:\n$saida\n"; return null; }
  return $j;
}

$falhas = 0;
$webReal = realpath(__DIR__ . '/../web');
echo "Cenários contra o web/ do repositório\n";
$res = rodar_subprocesso($webReal);
if ($res === null) { $falhas++; }
else foreach ($res as [$nome, $ok, $det]) {
  echo ($ok ? '  ok  ' : '  FALHA  ') . $nome . ($ok ? '' : "  ($det)") . "\n";
  if (!$ok) $falhas++;
}

$MUTANTES = [
  ['M1 gravar N direto no físico', 'produto_estoque_unico.php',
    '$fisicoGravar = $n + $reservas;', '$fisicoGravar = $n;   /* MUTAÇÃO */',
    'S: N=5, físico 8, virtual 6 grava 7'],
  ['M2 ignorar o max(0, …) das reservas', 'produto_estoque_unico.php',
    '$reservas = max(0, $saldo[\'fisico\'] - $saldo[\'virtual\']);', '$reservas = $saldo[\'fisico\'] - $saldo[\'virtual\'];   /* MUTAÇÃO */',
    'virtual acima do físico: grava N (5)'],
  ['M3 estampa pula a troca do Plano 303', 'produto_estoque_unico.php',
    'if (produto_bling_formato_por_sku($pdo, $sku) === \'E\') {', 'if (false) {   /* MUTAÇÃO */',
    'estampa V: grava 8 (N 7 + 1 reserva PRÓPRIA)'],
  ['M4 dry_run grava de verdade', 'produto_estoque_unico.php',
    'if ($dryRun) return produto_estoque_previa($pdo, $idBling, $n, $motivo, $email);', '/* MUTAÇÃO: sem o dry_run */',
    'dry_run S: nenhum POST/PATCH'],
  ['M5 leitura ao vivo falhou e grava assim mesmo', 'produto_estoque_unico.php',
    "  if (\$saldo === null) {\n    return ['status' => 502, 'ok' => false, 'falha' => 'Não consegui ler o estoque atual no Bling'];\n  }",
    "  if (\$saldo === null) \$saldo = ['fisico' => 0, 'virtual' => 0];   /* MUTAÇÃO */",
    'GET ao vivo falhou: nenhuma escrita'],
  ['M6 espelho com o número digitado, não o relido', 'produto_estoque_unico.php',
    'produto_estoque_mirror_atualizar($idBling, (float) ($real ?? $n));', 'produto_estoque_mirror_atualizar($idBling, (float) $n);   /* MUTAÇÃO */',
    'pedido entrou: espelho com o virtual RELIDO (4), não o digitado (5)'],
  ['M7 sem atualizar o espelho', 'produto_estoque_unico.php',
    'produto_estoque_mirror_atualizar($idBling, (float) ($real ?? $n));', '/* MUTAÇÃO: sem espelho */',
    'S: espelho local fica com o virtual relido (5)'],
];
echo "\nMutantes (cada um TEM de derrubar o check citado)\n";
foreach ($MUTANTES as [$rotulo, $arquivo, $alvo, $mutado, $checkQueCai]) {
  $m = sys_get_temp_dir() . '/estoque-unico-mut-' . getmypid() . '-' . md5($rotulo);
  exec('rm -rf ' . escapeshellarg($m));
  mkdir("$m/web", 0700, true);
  exec('cp -R ' . escapeshellarg("$webReal/inc") . ' ' . escapeshellarg("$m/web/inc"));
  $src = file_get_contents("$m/web/inc/$arquivo");
  if (substr_count($src, $alvo) !== 1) { echo "  FALHA  $rotulo: não achei o trecho a mutar (o código mudou de forma?)\n"; $falhas++; continue; }
  file_put_contents("$m/web/inc/$arquivo", str_replace($alvo, $mutado, $src));
  $r = rodar_subprocesso("$m/web");
  exec('rm -rf ' . escapeshellarg($m));
  $caiu = false;
  foreach ((array) $r as [$nome, $ok]) if ($nome === $checkQueCai && !$ok) $caiu = true;
  echo ($caiu ? '  ok  ' : '  FALHA  ') . "$rotulo derruba \"$checkQueCai\"\n";
  if (!$caiu) $falhas++;
}

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo (mutações confirmadas).\n";
exit($falhas ? 1 : 0);

/* ------------------------------------------------------------------------------------ */

function rodar_cenarios(string $web): void {
  $w = sys_get_temp_dir() . '/estoque-unico-' . getmypid();
  exec('rm -rf ' . escapeshellarg($w));
  mkdir("$w/sessions", 0700, true);
  $cfg = var_export([
    'APP_NAME' => 't', 'OWNER_EMAIL' => 't@t.t', 'OWNER_NAME' => 't',
    'DB_PATH' => "$w/app.sqlite", 'DATA_DIR' => $w, 'PRIV_DIR' => $w, 'FICHA_DIR' => $w,
    'CLIENTES_DB_PATH' => "$w/clientes.sqlite", 'LOJA_WEBHOOK_TOKEN' => 't',
    'OP_TOKEN_SECRET' => 't', 'OP_BASE_URL' => 'http://127.0.0.1:1/op.php',
    'SESSION_NAME' => 'PAINELSID', 'SESSION_IDLE' => 86400, 'SESSION_ABSOLUTE' => 86400,
    'SESSION_PATH' => "$w/sessions", 'OTP_PEPPER' => 'p', 'OTP_TTL' => 600,
    'OTP_MAX_ATTEMPTS' => 5, 'OTP_MAX_SENDS' => 5, 'OTP_RESEND_WINDOW' => 3600,
    'LOJA_API_KEY' => '', 'LOJA_APP_KEY' => '', 'GOOGLE_CLIENT_ID' => 'x',
    'MAIL' => ['PROVIDER' => 'log', 'FROM_EMAIL' => 'a@b.c', 'FROM_NAME' => 'x', 'RESEND_API_KEY' => '', 'BREVO_API_KEY' => ''],
  ], true);
  file_put_contents("$w/painel-config.php", "<?php return $cfg;");
  putenv("PAINEL_CONFIG=$w/painel-config.php");
  require "$web/inc/bootstrap.php";
  require_once "$web/inc/produto_acoes.php";
  $pdo = db();

  // Espelho local: formato decide o caminho (estampa 'E' passa pelo 303); 777 é a lisa.
  $ins = $pdo->prepare('INSERT INTO bling_produtos (id, codigo, nome, busca, preco, estoque, situacao, formato) VALUES (?,?,?,?,?,?,?,?)');
  $PRODUTOS = [
    100 => ['SKU-RES', 'S'], 101 => ['SKU-ZERO', 'S'], 102 => ['SKU-NEG', 'S'], 103 => ['SKU-PEDIDO', 'S'],
    104 => ['SKU-GET-FALHA', 'S'], 105 => ['SKU-SUMIU', 'S'], 106 => ['SKU-POST-FALHA', 'S'],
    107 => ['SKU-RELEITURA-FALHA', 'S'], 108 => ['SKU-LOTE', 'S'], 109 => ['SKU-DRY', 'S'],
    700 => ['EST-V', 'E'], 701 => ['EST-F', 'E'], 702 => ['EST-V-GET-FALHA', 'E'], 703 => ['EST-V-DRY', 'E'],
    777 => ['LISA', 'S'],
  ];
  foreach ($PRODUTOS as $id => [$sku, $fmt]) $ins->execute([$id, $sku, $sku, strtolower($sku), 60, null, 'A', $fmt]);

  // Estado do Bling falso. virtual = físico − reservas, sempre.
  $B = [
    'fisico'   => [100 => 8, 101 => 4, 102 => 4, 103 => 8, 104 => 5, 105 => 5, 106 => 5, 107 => 5, 108 => 8, 109 => 8,
                   700 => 3, 701 => 5, 702 => 3, 703 => 3, 777 => 12],
    'reservas' => [100 => 2, 101 => 0, 102 => -2, 103 => 2, 104 => 0, 105 => 0, 106 => 0, 107 => 0, 108 => 2, 109 => 2,
                   700 => 1, 701 => 1, 702 => 1, 703 => 1, 777 => 2],
    'tipo'     => [700 => 'V', 701 => 'F', 702 => 'V', 703 => 'V'],
    'log'      => [],
    'postou'   => [],
  ];
  $GLOBALS['BLING_GET_STUB'] = function (string $path, array $params) use (&$B) {
    $B['log'][] = "GET $path";
    if ($path === '/estoques/saldos') {
      $qs = http_build_query($params);
      if (str_contains($qs, '%5B%5D%5B') || !preg_match('/idsProdutos%5B\d+%5D=/', $qs)) return null;   // 400 do real
      $rows = [];
      foreach ((array) $params['idsProdutos'] as $id) {
        $id = (int) $id;
        if ($id === 104) return null;                                        // leitura ao vivo falha
        if ($id === 105) continue;                                           // o Bling não devolve o id
        if ($id === 107 && !empty($B['postou'][107])) return null;           // só a RELEITURA falha
        if ($id === 702 && ($B['tipo'][702] ?? '') === 'F') return null;     // falha logo depois da troca
        $fonte = (($B['tipo'][$id] ?? 'F') === 'V') ? 777 : $id;             // estampa 'V' = saldo da lisa
        $rows[] = ['produto' => ['id' => $id], 'saldoFisicoTotal' => $B['fisico'][$fonte],
          'saldoVirtualTotal' => $B['fisico'][$fonte] - $B['reservas'][$fonte]];
      }
      return $rows;
    }
    if (preg_match('#^produtos/(\d+)$#', $path, $x) && isset($B['tipo'][(int) $x[1]])) {
      $t = $B['tipo'][(int) $x[1]];
      return ['id' => (int) $x[1], 'formato' => 'E', 'preco' => 60.0, 'estrutura' => ['tipoEstoque' => $t,
        'lancamentoEstoque' => $t === 'F' ? 'P' : '', 'componentes' => [['produto' => ['id' => 777], 'quantidade' => 1]]]];
    }
    return null;
  };
  $GLOBALS['BLING_REQUEST_STUB'] = function (string $method, string $path, ?array $body) use (&$B) {
    $B['log'][] = "$method $path";
    $recusa = fn(string $msg) => ['status' => 400, 'data' => null, 'erro' => $msg];
    if ($method === 'POST' && $path === 'estoques') {
      $id = $body['produto']['id'] ?? null;
      if (!is_int($id) || ($body['deposito']['id'] ?? null) !== 655950089 || ($body['operacao'] ?? null) !== 'B'
        || !is_int($body['quantidade'] ?? null) || empty($body['observacoes'])) return $recusa('formato errado no POST /estoques');
      if ($id === 106) return $recusa('recusado de propósito');
      $B['fisico'][$id] = $body['quantidade'];
      $B['postou'][$id] = ($B['postou'][$id] ?? []);
      $B['postou'][$id][] = $body['quantidade'];
      if ($id === 103) $B['reservas'][103] += 1;   // um pedido entra logo depois do balanço
      return ['status' => 201, 'data' => ['id' => 1], 'erro' => null];
    }
    if ($method === 'PATCH' && preg_match('#^produtos/(\d+)$#', $path, $x)) {
      $est = $body['estrutura'] ?? [];
      if (($est['tipoEstoque'] ?? '') === 'F' && !in_array($est['lancamentoEstoque'] ?? null, ['P', 'M', 'A'], true)) {
        return $recusa('Opção lançar estoque inválida');
      }
      $B['tipo'][(int) $x[1]] = (string) $est['tipoEstoque'];
      return ['status' => 200, 'data' => null, 'erro' => null];
    }
    return $recusa('rota desconhecida');
  };

  $out = [];
  $check = function (string $nome, bool $ok, $det = '') use (&$out) { $out[] = [$nome, $ok, is_string($det) ? $det : json_encode($det)]; };
  $escritas = fn() => array_values(array_filter($B['log'], fn($l) => str_starts_with($l, 'POST ') || str_starts_with($l, 'PATCH ')));
  $def = function (string $sku, int $n, bool $dry = false) use ($pdo, &$B) {
    $B['log'] = [];
    return produto_estoque_definir($pdo, produto_bling_id_por_sku($pdo, $sku), $sku, $n, 'teste', 'admin@t.local', $dry);
  };

  // 1. o caso do plano: N=5, físico 8, virtual 6 (2 reservas) → grava 7, o virtual fica 5.
  $r = $def('SKU-RES', 5);
  $check('S: N=5, físico 8, virtual 6 grava 7', ($B['postou'][100][0] ?? null) === 7, $B['postou'][100] ?? null);
  $check('S: a resposta traz as 2 reservas', ($r['conta']['reservas'] ?? null) === 2, $r['conta'] ?? null);
  $check('S: relê e devolve o virtual real (5), sem aviso', ($r['estoque_real'] ?? null) === 5 && array_key_exists('aviso', $r) && $r['aviso'] === null, $r);
  $check('S: ordem = lê ao vivo → balanço → relê', $B['log'] === ['GET /estoques/saldos', 'POST estoques', 'GET /estoques/saldos'], $B['log']);
  $check('S: espelho local fica com o virtual relido (5)',
    (float) $pdo->query('SELECT estoque FROM bling_produtos WHERE id=100')->fetchColumn() === 5.0);

  // 2. reservas 0 → grava N.
  $r = $def('SKU-ZERO', 9);
  $check('reservas 0: grava N (9)', ($B['postou'][101][0] ?? null) === 9 && $r['ok'] === true, $B['postou'][101] ?? null);

  // 3. virtual ACIMA do físico (reserva "negativa") → não é reserva, grava N.
  $r = $def('SKU-NEG', 5);
  $check('virtual acima do físico: grava N (5)', ($B['postou'][102][0] ?? null) === 5, $B['postou'][102] ?? null);
  $check('virtual acima do físico: reservas 0 na conta', ($r['conta']['reservas'] ?? null) === 0, $r['conta'] ?? null);

  // 4. um pedido entra entre a leitura e o balanço → o número real volta com aviso.
  $r = $def('SKU-PEDIDO', 5);
  $check('pedido entrou: gravou 7 e continua ok', ($B['postou'][103][0] ?? null) === 7 && $r['ok'] === true, $r);
  $check('pedido entrou: estoque real 4 e aviso com o número', ($r['estoque_real'] ?? null) === 4
    && str_contains((string) ($r['aviso'] ?? ''), 'Entrou um pedido agora; o estoque ficou 4'), $r);
  $check('pedido entrou: espelho com o virtual RELIDO (4), não o digitado (5)',
    (float) $pdo->query('SELECT estoque FROM bling_produtos WHERE id=103')->fetchColumn() === 4.0);

  // 5. estampa 'V': troca pra 'F' (303) ANTES de ler; a conta usa o saldo PRÓPRIO (3/2),
  //    não o da lisa (12/10).
  $r = $def('EST-V', 7);
  $iPatch = array_search('PATCH produtos/700', $B['log'], true);
  $iSaldo = array_search('GET /estoques/saldos', $B['log'], true);
  $check('estampa V: PATCH pra F antes da 1ª leitura de saldo', $iPatch !== false && $iSaldo !== false && $iPatch < $iSaldo, $B['log']);
  $check('estampa V: grava 8 (N 7 + 1 reserva PRÓPRIA)', ($B['postou'][700][0] ?? null) === 8, $B['postou'][700] ?? null);
  $check('estampa V: ficou F e o estoque real é 7', $B['tipo'][700] === 'F' && ($r['estoque_real'] ?? null) === 7, $r);
  $check('estampa V: a lisa não foi tocada', empty($B['postou'][777]) && $B['fisico'][777] === 12);

  // 6. estampa já 'F': sem troca, só a conta.
  $r = $def('EST-F', 6);
  $check('estampa F: nenhum PATCH, grava 7 (6 + 1)', !in_array('PATCH produtos/701', $B['log'], true)
    && ($B['postou'][701][0] ?? null) === 7, $B['log']);

  // 7. dry_run: a conta sem gravar nada.
  $r = $def('SKU-DRY', 5, true);
  $check('dry_run S: nenhum POST/PATCH', $escritas() === [] && empty($B['postou'][109]), $B['log']);
  $check('dry_run S: devolve a conta (N 5, 2 reservas, físico a gravar 7)', ($r['conta']['estoque'] ?? null) === 5
    && ($r['conta']['reservas'] ?? null) === 2 && ($r['conta']['fisico_gravar'] ?? null) === 7, $r['conta'] ?? null);
  $check('dry_run S: o preview mostra o POST que seria feito (quantidade 7)',
    ($r['preview']['bling_estoque']['body']['quantidade'] ?? null) === 7, $r['preview'] ?? null);
  $r = $def('EST-V-DRY', 5, true);
  $check('dry_run estampa V: nenhuma escrita, a troca aparece no preview', $escritas() === [] && $B['tipo'][703] === 'V'
    && ($r['preview']['bling_estrutura']['method'] ?? null) === 'PATCH', $r);
  $check('dry_run estampa V: reservas em aberto (só existem depois da troca)', array_key_exists('reservas', $r['conta'] ?? [])
    && $r['conta']['reservas'] === null, $r['conta'] ?? null);
  $r = $def('EST-F', 3, true);
  $check('dry_run estampa F: faz a conta com o saldo próprio, sem escrita', $escritas() === []
    && ($r['conta']['fisico_gravar'] ?? null) === 4, $r);

  // 8. tudo-ou-nada: sem a leitura ao vivo, nada é gravado.
  $r = $def('SKU-GET-FALHA', 5);
  $check('GET ao vivo falhou: nenhuma escrita', $escritas() === [] && empty($B['postou'][104]), $B['log']);
  $check('GET ao vivo falhou: 502 e "nada foi gravado"', $r['ok'] === false && ($r['status'] ?? 0) === 502
    && str_contains((string) ($r['erro'] ?? ''), 'nada foi gravado'), $r);
  $r = $def('SKU-SUMIU', 5);
  $check('Bling não devolveu o saldo do id: nenhuma escrita', $escritas() === [] && $r['ok'] === false, $r);
  $r = $def('EST-V-GET-FALHA', 5);
  $check('estampa V + leitura falha depois da troca: DEVOLVIDA pra V, sem balanço',
    $B['tipo'][702] === 'V' && empty($B['postou'][702]) && str_contains((string) ($r['erro'] ?? ''), 'DEVOLVIDA'), $r);

  // 9. o balanço recusado e a releitura que falha.
  $r = $def('SKU-POST-FALHA', 5);
  $check('POST recusado: ok false, "nada foi gravado"', $r['ok'] === false && str_contains((string) ($r['erro'] ?? ''), 'nada foi gravado'), $r);
  $r = $def('SKU-RELEITURA-FALHA', 5);
  $check('releitura falhou: gravado, estoque_real null e aviso de conferir', $r['ok'] === true && ($B['postou'][107][0] ?? null) === 5
    && $r['estoque_real'] === null && str_contains((string) $r['aviso'], 'não consegui conferir'), $r);

  // 10. o lote ("Salvar tudo") carrega a conta em cada item de estoque.
  $B['log'] = [];
  $lote = produto_lote_executar($pdo, 1, ['estoques' => [['sku' => 'SKU-LOTE', 'balanco' => 5]]], 'admin@t.local', false);
  $it = $lote['itens'][0] ?? [];
  $check('lote: grava 7 e o item traz reservas 2 e estoque real 5', ($B['postou'][108][0] ?? null) === 7
    && ($it['conta']['reservas'] ?? null) === 2 && ($it['estoque_real'] ?? null) === 5, $it);

  exec('rm -rf ' . escapeshellarg($w));
  echo json_encode($out, JSON_UNESCAPED_UNICODE);
}
