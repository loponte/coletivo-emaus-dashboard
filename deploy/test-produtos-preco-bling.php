<?php
/* Plano 300 — preço do SITE (LI) + de BALCÃO (Bling), por SKU de variação, pra coluna
   PREÇO da ficha de produto. Testa produtos_preco_resolver() (inc/bling_client.php)
   direto — função pura, sem servidor HTTP — com o Bling FALSO via
   $GLOBALS['BLING_GET_STUB'] (mesmo mecanismo de produtos_estoque_bling_resolver()).

   Cobre: site vem do clientes.sqlite.produtos (SEM chamada nenhuma — é o webhook em
   tempo real); balcão vem do espelho bling_produtos.preco (sem GET), só paga UM GET
   /produtos pro que falta; `diverge` só acende quando os DOIS preços existem e a
   diferença é >= 1 centavo (mesma folga de deploy/relatorio-sku-li-bling.php); sem
   $cdb (banco de clientes ainda não publicado) -> site fica null pra todo mundo, sem
   lançar; SKU sem preço em lugar nenhum -> tudo null, nunca erro.

   Rodar: php deploy/test-produtos-preco-bling.php */
declare(strict_types=1);

$w = sys_get_temp_dir() . '/produtos-preco-bling-' . getmypid();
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
require_once __DIR__ . '/../web/inc/clientes_db.php';

$pdo = db();   // migra bling_produtos/bling_cache

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

// Fixture do espelho do Bling (balcão): SKU-IGUAL (bate com o site), SKU-DIVERGE (1
// centavo... na verdade R$ 5 de diferença), SKU-FALTA-NO-ESPELHO (paga 1 GET), SKU-SO-SITE
// (não existe no Bling em lugar nenhum).
$ins = $pdo->prepare('INSERT INTO bling_produtos (id, id_pai, codigo, nome, busca, preco, estoque, situacao, formato) VALUES (?,?,?,?,?,?,?,?,?)');
$ins->execute([100, null, 'SKU-IGUAL', 'Camiseta P', 'camiseta p', 79.90, 5, 'A', 'V']);
$ins->execute([200, null, 'SKU-DIVERGE', 'Camiseta M', 'camiseta m', 84.90, 3, 'A', 'V']);

// Fixture do site (LI, via clientes.sqlite.produtos — o mesmo caminho do Webhook Produtos).
touch("$w/clientes.sqlite");
$cdb = clientes_db();
clientes_db_upsert_webhook_produto($cdb, [
  ['id' => 1, 'pai' => null, 'nome' => 'Camiseta P', 'sku' => 'SKU-IGUAL', 'ativo' => true,
   'removido' => false, 'preco_cheio' => 79.90, 'preco_promocional' => null,
   'data_modificacao' => '2026-01-01T00:00:00.000Z'],
  ['id' => 2, 'pai' => null, 'nome' => 'Camiseta M', 'sku' => 'SKU-DIVERGE', 'ativo' => true,
   'removido' => false, 'preco_cheio' => 79.90, 'preco_promocional' => 69.90,
   'data_modificacao' => '2026-01-01T00:00:00.000Z'],
  ['id' => 4, 'pai' => null, 'nome' => 'Camiseta SÓ SITE', 'sku' => 'SKU-SO-SITE', 'ativo' => true,
   'removido' => false, 'preco_cheio' => 49.90, 'preco_promocional' => null,
   'data_modificacao' => '2026-01-01T00:00:00.000Z'],
]);

$chamadasProdutos = 0;
$GLOBALS['BLING_GET_STUB'] = function (string $path, array $params) use (&$chamadasProdutos) {
  if ($path === '/produtos') {
    $chamadasProdutos++;
    // SKU-SO-SITE e SKU-INEXISTENTE TAMBÉM não estão no espelho — "faltando" é todo mundo
    // que não tem par no espelho, não só quem tem preço no Bling de verdade.
    check('GET /produtos pede todo mundo que falta no espelho', $params['codigos'] ?? null,
      ['SKU-FALTA-NO-ESPELHO', 'SKU-SO-SITE', 'SKU-INEXISTENTE']);
    return [['id' => 400, 'codigo' => 'SKU-FALTA-NO-ESPELHO', 'preco' => 59.90]];
  }
  return null;
};

echo "1ª chamada: site+balcão iguais, divergentes, balcão só por GET, só-site, inexistente\n";
$codigos = ['SKU-IGUAL', 'SKU-DIVERGE', 'SKU-FALTA-NO-ESPELHO', 'SKU-SO-SITE', 'SKU-INEXISTENTE'];
$r1 = produtos_preco_resolver($pdo, $cdb, $codigos);
check('ok', $r1['ok'], true);
check('SKU-IGUAL: site e balcão batem -> sem diverge', $r1['precos']['SKU-IGUAL'],
  ['site_cheio' => 79.9, 'site_promocional' => null, 'balcao' => 79.9, 'diverge' => false]);
check('SKU-DIVERGE: site (promocional 69.90) x balcão (84.90) -> diverge (compara o CHEIO, não o promo)',
  $r1['precos']['SKU-DIVERGE'],
  ['site_cheio' => 79.9, 'site_promocional' => 69.9, 'balcao' => 84.9, 'diverge' => true]);
check('SKU-FALTA-NO-ESPELHO: balcão resolvido por 1 GET /produtos; sem site (não está no clientes.sqlite)',
  $r1['precos']['SKU-FALTA-NO-ESPELHO'],
  ['site_cheio' => null, 'site_promocional' => null, 'balcao' => 59.9, 'diverge' => false]);
check('SKU-SO-SITE: site presente, sem balcão em lugar nenhum -> diverge NUNCA (falta dado, não alarme)',
  $r1['precos']['SKU-SO-SITE'],
  ['site_cheio' => 49.9, 'site_promocional' => null, 'balcao' => null, 'diverge' => false]);
check('SKU-INEXISTENTE: nem site nem balcão -> tudo null, nunca erro',
  $r1['precos']['SKU-INEXISTENTE'],
  ['site_cheio' => null, 'site_promocional' => null, 'balcao' => null, 'diverge' => false]);
check('1 chamada a /produtos (só o que faltava no espelho)', $chamadasProdutos, 1);

echo "\nSem \$cdb (clientes.sqlite ainda não publicado): site fica null pra todo mundo, balcão segue normal\n";
$r2 = produtos_preco_resolver($pdo, null, ['SKU-IGUAL']);
check('site null sem \$cdb', $r2['precos']['SKU-IGUAL']['site_cheio'], null);
check('balcão continua vindo do espelho', $r2['precos']['SKU-IGUAL']['balcao'], 79.9);
check('diverge false (site ausente)', $r2['precos']['SKU-IGUAL']['diverge'], false);

echo "\nBling fora do ar (stub devolve null): nunca lança, balcão fica null pro que dependia do GET\n";
$GLOBALS['BLING_GET_STUB'] = fn() => null;
$r3 = produtos_preco_resolver($pdo, $cdb, ['SKU-OUTRO-SEM-ESPELHO']);
check('sem espelho e Bling fora do ar -> balcão null', $r3['precos']['SKU-OUTRO-SEM-ESPELHO']['balcao'], null);
check('ok mesmo sem Bling', $r3['ok'], true);

/* MUTAÇÃO REAL (não simulada) — tira a folga de 1 centavo (`>= 0.01`) e troca por
   comparação EXATA (`!==`), o defeito óbvio: ponto flutuante quase NUNCA bate por
   igualdade exata, então SKU-IGUAL (79.90 dos dois lados, sem erro de arredondamento
   nenhum aqui) continuaria certo, mas o objetivo é prender a regressão perto do limite —
   roda com 79.90 vs 79.905 (diferença de meio centavo, dentro da folga) num SUBPROCESSO
   apontando pra cópia mutada: a versão com folga NÃO diverge; a mutada (sem folga) sim. */
echo "\nMutação real: tirar a folga de 1 centavo faz diferença de meio centavo virar 'diverge' à toa\n";
$clienteSrc = file_get_contents(__DIR__ . '/../web/inc/bling_client.php');
$alvo = 'abs($siteCheio - $balcao) >= 0.01';
if (substr_count($clienteSrc, $alvo) !== 1) {
  echo "  FALHA  mutação: não achei a comparação de diverge pra tirar a folga (o código mudou de forma?)\n";
  $falhas++;
} else {
  $clienteMutado = str_replace($alvo, '$siteCheio !== $balcao', $clienteSrc);
  $dirMutante = "$w/mutante"; @mkdir($dirMutante, 0700, true);
  file_put_contents("$dirMutante/bling_client.php", $clienteMutado);
  $scriptMutante = "$dirMutante/rodar.php";
  file_put_contents($scriptMutante, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require ' . var_export("$dirMutante/bling_client.php", true) . ';
    require ' . var_export(__DIR__ . '/../web/inc/clientes_db.php', true) . ';
    $pdo = db();
    $pdo->prepare("INSERT INTO bling_produtos (id, id_pai, codigo, nome, busca, preco, estoque, situacao, formato) VALUES (?,?,?,?,?,?,?,?,?)")
      ->execute([900, null, "SKU-MEIO-CENTAVO", "X", "x", 79.905, 1, "A", "V"]);
    $cdb = clientes_db();
    clientes_db_upsert_webhook_produto($cdb, [["id" => 9, "pai" => null, "nome" => "X", "sku" => "SKU-MEIO-CENTAVO",
      "ativo" => true, "removido" => false, "preco_cheio" => 79.90, "data_modificacao" => "2026-01-01T00:00:00.000Z"]]);
    echo json_encode(produtos_preco_resolver($pdo, $cdb, ["SKU-MEIO-CENTAVO"])["precos"]["SKU-MEIO-CENTAVO"]["diverge"]);
  ');
  $saida = trim((string) shell_exec('php ' . escapeshellarg($scriptMutante) . ' 2>&1'));
  check('MUTAÇÃO CONFIRMADA: sem a folga, meio centavo de diferença vira "diverge" (falso alarme)', $saida, 'true');
}

exec('rm -rf ' . escapeshellarg($w));
echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
