<?php
/* Plano 295 (T1) — estoque FÍSICO e VIRTUAL do Bling por SKU. Testa
   produtos_estoque_bling_resolver() (inc/bling_client.php) direto — função pura, sem
   servidor HTTP — com o Bling FALSO via $GLOBALS['BLING_GET_STUB'] (mesmo mecanismo de
   bling_get(), usado em toda a suíte de pedido_acoes/cadastro).

   Cobre: SKU já no espelho (sem GET /produtos); SKU que falta no espelho (paga UM GET
   /produtos, e só para o que falta); SKU que não existe em lugar nenhum (null, nunca
   erro); cache de 60 s (2ª chamada com o MESMO conjunto de ids não bate no Bling de
   novo); e nunca cai numa exceção mesmo com o Bling fora do ar (stub devolvendo null).

   Rodar: php deploy/test-produtos-estoque-bling.php */
declare(strict_types=1);

$w = sys_get_temp_dir() . '/produtos-estoque-bling-' . getmypid();
@mkdir($w, 0700, true);
@mkdir("$w/sessions", 0700, true);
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
require __DIR__ . '/../web/inc/bootstrap.php';
require_once __DIR__ . '/../web/inc/bling_client.php';

$pdo = db();   // migra bling_produtos/bling_cache

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

// Fixture do espelho: SKU-JA-TEM (id 100, já sincronizado), SKU-SEM-PAR (id 200, no
// espelho mas o Bling não devolve saldo pra ele — produto com saldo apagado/zerado sem
// registro em /estoques/saldos), SKU-VIRTUAL-NEG existe só pra provar que negativo
// aparece como está (não vira 0).
$ins = $pdo->prepare('INSERT INTO bling_produtos (id, id_pai, codigo, nome, busca, preco, estoque, situacao, formato) VALUES (?,?,?,?,?,?,?,?,?)');
$ins->execute([100, null, 'SKU-JA-TEM', 'Camiseta P', 'camiseta p', 79.9, 5, 'A', 'V']);
$ins->execute([200, null, 'SKU-SEM-PAR', 'Camiseta M', 'camiseta m', 79.9, 3, 'A', 'V']);
$ins->execute([300, null, 'SKU-VIRTUAL-NEG', 'Camiseta G', 'camiseta g', 79.9, -2, 'A', 'V']);

$chamadasProdutos = 0; $chamadasSaldos = 0;
$GLOBALS['BLING_GET_STUB'] = function (string $path, array $params) use (&$chamadasProdutos, &$chamadasSaldos) {
  if ($path === '/produtos') {
    $chamadasProdutos++;
    // SKU-INEXISTENTE também entra aqui — não está no espelho, então "falta" tanto
    // quanto SKU-FALTA-NO-ESPELHO; a diferença é só que este nunca vai ACHAR par no
    // Bling. Nada disto passa a persistir no espelho local (fica pro cron/cutucada),
    // então uma chamada seguinte com o MESMO código ausente pede /produtos de novo —
    // é o custo aceito de não reescrever bling_produtos aqui.
    check('GET /produtos pede os códigos que faltam no espelho', $params['codigos'] ?? null, ['SKU-FALTA-NO-ESPELHO', 'SKU-INEXISTENTE']);
    return [['id' => 400, 'codigo' => 'SKU-FALTA-NO-ESPELHO', 'preco' => 59.9]];
  }
  if ($path === '/estoques/saldos') {
    $chamadasSaldos++;
    /* Correção do Planejador (24/09, testado contra o Bling REAL): BLING_GET_STUB
       recebe o $params CRU, de ANTES do http_build_query() — inspecionar só as
       chaves do array não pegaria o bug (ele só aparece na STRING codificada, onde
       `idsProdutos[]` vira `idsProdutos%5B%5D%5B0%5D=`, colchete em dobro, e o
       Bling real responde 400). Este stub codifica a query DE VERDADE e rejeita
       (devolve null, como bling_get() faria com um 400 de verdade) qualquer coisa
       que não seja `idsProdutos%5B<n>%5D=` — só assim a mutação de voltar a chave
       para `idsProdutos[]` derruba o teste. */
    $qs = http_build_query($params);
    if (str_contains($qs, '%5B%5D%5B') || str_contains($qs, '[][')) return null;   // 400 de verdade
    if (!preg_match('/idsProdutos%5B\d+%5D=/', $qs)) return null;   // formato inesperado — também não é 200
    $ids = $params['idsProdutos'] ?? [];
    $todos = [
      100 => 5, 300 => -2, 400 => 8,   // fisico; 200 fica de fora de propósito (sem par)
    ];
    $out = [];
    foreach ($ids as $id) {
      if (!isset($todos[$id])) continue;   // 200 nunca aparece na resposta do Bling
      $out[] = ['produto' => ['id' => $id], 'saldoFisicoTotal' => $todos[$id], 'saldoVirtualTotal' => $todos[$id] - 1];
    }
    return $out;
  }
  return null;
};

echo "1ª chamada: SKU no espelho + SKU que falta + SKU sem par no Bling + virtual negativo\n";
$r1 = produtos_estoque_bling_resolver($pdo, ['SKU-JA-TEM', 'SKU-FALTA-NO-ESPELHO', 'SKU-SEM-PAR', 'SKU-VIRTUAL-NEG', 'SKU-INEXISTENTE']);
check('ok', $r1['ok'], true);
check('SKU-JA-TEM: fisico/virtual do Bling', $r1['estoques']['SKU-JA-TEM'], ['fisico' => 5.0, 'virtual' => 4.0]);
check('SKU-FALTA-NO-ESPELHO: resolvido por GET /produtos + saldo', $r1['estoques']['SKU-FALTA-NO-ESPELHO'], ['fisico' => 8.0, 'virtual' => 7.0]);
check('SKU-SEM-PAR: no espelho mas sem saldo no Bling -> null', $r1['estoques']['SKU-SEM-PAR'], null);
check('SKU-VIRTUAL-NEG: virtual NEGATIVO aparece como está (não vira 0)', $r1['estoques']['SKU-VIRTUAL-NEG'], ['fisico' => -2.0, 'virtual' => -3.0]);
check('SKU-INEXISTENTE: nem no espelho nem no Bling -> null, nunca erro', $r1['estoques']['SKU-INEXISTENTE'], null);
check('1 chamada a /produtos (só o que faltava)', $chamadasProdutos, 1);
check('1 chamada a /estoques/saldos', $chamadasSaldos, 1);

echo "\n2ª chamada, MESMOS códigos: cache de 60s evita bater no Bling de novo\n";
$r2 = produtos_estoque_bling_resolver($pdo, ['SKU-JA-TEM', 'SKU-FALTA-NO-ESPELHO', 'SKU-SEM-PAR', 'SKU-VIRTUAL-NEG', 'SKU-INEXISTENTE']);
// json_encode, não === direto: o cache HIT devolve os saldos depois de um round-trip por
// json_decode (bling_cache_lembrar), que troca float "sem casas" (5.0) por int (5) — o
// CONTRATO real é o JSON de saída, onde essa distinção não existe.
check('mesmo resultado (JSON)', json_encode($r2), json_encode($r1));
check('saldos: sem chamada nova (cache)', $chamadasSaldos, 1);

echo "\nBling fora do ar (stub devolve null): nunca lança exceção, devolve null pros ids\n";
$GLOBALS['BLING_GET_STUB'] = fn() => null;
$r3 = produtos_estoque_bling_resolver($pdo, ['SKU-OUTRO-CONJUNTO']);
check('SKU sem espelho e Bling fora do ar -> null', $r3['estoques']['SKU-OUTRO-CONJUNTO'], null);
check('ok mesmo sem Bling', $r3['ok'], true);

/* MUTAÇÃO REAL (não simulada) — prova de que o teste morde: gera uma cópia de
   bling_client.php com o parâmetro CORRETO `idsProdutos` trocado de volta pra
   `idsProdutos[]` (o bug real, achado pelo Planejador contra o Bling de produção —
   http_build_query() soma o índice em cima do `[]` que já está na chave e sai
   `idsProdutos%5B%5D%5B0%5D=`, colchete em dobro, 400) e roda ESTE MESMO cenário num
   SUBPROCESSO PHP apontando pra cópia mutada. O stub, aqui TAMBÉM, valida a query
   CODIFICADA (não as chaves cruas) — é só assim que a mutação é pega: inspecionar só
   `array_key_exists` não veria a malformação, que só existe na string final. */
echo "\nMutação real: voltar a chave pra 'idsProdutos[]' quebra a resolução (400 de verdade)\n";
$pdo->exec('DELETE FROM bling_cache');   // sem isto o cache de 60s do teste anterior mascara a mutação
$clienteSrc = file_get_contents(__DIR__ . '/../web/inc/bling_client.php');
$clienteMutado = str_replace("'idsProdutos' => \$lote", "'idsProdutos[]' => \$lote", $clienteSrc);
if ($clienteMutado === $clienteSrc) { echo "  FALHA  mutação: não consegui trocar a chave (o código mudou de forma?)\n"; $falhas++; }
else {
  $dirMutante = "$w/mutante"; @mkdir($dirMutante, 0700, true);
  file_put_contents("$dirMutante/bling_client.php", $clienteMutado);
  $scriptMutante = "$dirMutante/rodar.php";
  file_put_contents($scriptMutante, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require ' . var_export("$dirMutante/bling_client.php", true) . ';
    $GLOBALS["BLING_GET_STUB"] = function (string $path, array $params) {
      if ($path === "/estoques/saldos") {
        $qs = http_build_query($params);
        if (str_contains($qs, "%5B%5D%5B") || !preg_match("/idsProdutos%5B\d+%5D=/", $qs)) return null;   // 400 de verdade
        return [["produto" => ["id" => 100], "saldoFisicoTotal" => 5, "saldoVirtualTotal" => 4]];
      }
      return [];
    };
    echo json_encode(produtos_estoque_bling_resolver(db(), ["SKU-JA-TEM"]));
  ');
  $saida = shell_exec('php ' . escapeshellarg($scriptMutante) . ' 2>&1');
  $rMutado = json_decode((string) $saida, true);
  $valorMutado = (is_array($rMutado) && array_key_exists('estoques', $rMutado) && array_key_exists('SKU-JA-TEM', $rMutado['estoques']))
    ? $rMutado['estoques']['SKU-JA-TEM'] : "SAÍDA INESPERADA: $saida";
  check('mutação: SKU-JA-TEM deixa de resolver saldo (chave errada no Bling)', $valorMutado, null);
}

exec('rm -rf ' . escapeshellarg($w));
echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
