<?php
/* Plano 295 (T3) — busca de produto pelo espelho do Bling, agrupando variações pelo pai.
   Testa bling_produtos_buscar_agrupado()/bling_produtos_variacoes()
   (inc/bling_produtos_sync.php) direto — são só leitura no app.sqlite, sem Bling.

   Fixture: um produto COM variações (pai "Camiseta Emaús" + 3 tamanhos, cada um com seu
   estoque virtual), um produto SIMPLES sem variação, um produto INATIVO (não pode
   aparecer), e um termo que bate só numa VARIAÇÃO ("azul") — tem de devolver o GRUPO
   inteiro (o pai), não a variação solta.

   Rodar: php deploy/test-produtos-busca-bling.php */
declare(strict_types=1);

$w = sys_get_temp_dir() . '/produtos-busca-bling-' . getmypid();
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
require_once __DIR__ . '/../web/inc/bling_produtos_sync.php';

$pdo = db();

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

$ins = $pdo->prepare('INSERT INTO bling_produtos (id,id_pai,codigo,nome,busca,preco,estoque,situacao,formato,imagem) VALUES (?,?,?,?,?,?,?,?,?,?)');
// pai (id 10) com 3 variações — nenhuma tem "estoque" próprio relevante (grupo real do Bling)
$ins->execute([10, null, 'CAM-EMAUS', 'Camiseta Emaús', 'camiseta emaus', 79.9, null, 'A', 'V', 'https://img/cam.jpg']);
$ins->execute([11, 10, 'CAM-EMAUS-P', 'Camiseta Emaús Azul P', 'camiseta emaus azul p', 79.9, 5, 'A', 'V', '']);
$ins->execute([12, 10, 'CAM-EMAUS-M', 'Camiseta Emaús Azul M', 'camiseta emaus azul m', 79.9, 3, 'A', 'V', '']);
$ins->execute([13, 10, 'CAM-EMAUS-G', 'Camiseta Emaús Azul G', 'camiseta emaus azul g', 79.9, 0, 'A', 'V', '']);
// simples, sem variação
$ins->execute([20, null, 'BONE-EMAUS', 'Boné Emaús', 'bone emaus', 49.9, 8, 'A', '', '']);
// inativo — não pode aparecer na busca nem contar
$ins->execute([30, null, 'CAM-VELHA', 'Camiseta Velha', 'camiseta velha', 39.9, 2, 'I', 'V', '']);

echo "Busca agrupa variações pelo pai\n";
$r1 = bling_produtos_buscar_agrupado($pdo, 'camiseta emaus');
check('1 resultado agrupado (não 3 variações soltas)', count($r1), 1);
check('id do resultado é o PAI (10)', $r1[0]['id'], 10);
check('sku do resultado é o do pai', $r1[0]['sku'], 'CAM-EMAUS');
check('nome do resultado é o do pai', $r1[0]['nome'], 'Camiseta Emaús');
check('imagem do pai', $r1[0]['imagem'], 'https://img/cam.jpg');
check('estoque_virtual_total = soma das variações ATIVAS (5+3+0)', $r1[0]['estoque_virtual_total'], 8.0);
check('variacoes = 3', $r1[0]['variacoes'], 3);

echo "\nTermo que bate só numa VARIAÇÃO devolve o grupo (o pai), não a variação solta\n";
$r2 = bling_produtos_buscar_agrupado($pdo, 'azul');
check('1 resultado (o grupo, não 3)', count($r2), 1);
check('é o pai (10), mesmo o termo tendo batido só nos filhos', $r2[0]['id'], 10);

echo "\nProduto SIMPLES (sem variação) sai com o próprio estoque\n";
$r3 = bling_produtos_buscar_agrupado($pdo, 'bone');
check('1 resultado', count($r3), 1);
check('id do produto simples', $r3[0]['id'], 20);
check('estoque_virtual_total é o PRÓPRIO (sem filhos)', $r3[0]['estoque_virtual_total'], 8.0);
check('variacoes = 0 (produto simples)', $r3[0]['variacoes'], 0);

echo "\nInativo nunca aparece\n";
check('busca não acha o inativo', bling_produtos_buscar_agrupado($pdo, 'velha'), []);

echo "\nTermos em AND (2 palavras têm de bater as duas)\n";
check('"camiseta bone" não bate em nada (são produtos diferentes)', bling_produtos_buscar_agrupado($pdo, 'camiseta bone'), []);
check('"camiseta emaus" bate', count(bling_produtos_buscar_agrupado($pdo, 'camiseta emaus')), 1);

echo "\nVariações de uma raiz (fallback quando não há par na LI)\n";
$vars = bling_produtos_variacoes($pdo, 10);
check('3 variações do pai 10', count($vars), 3);
check('skus das variações, em ordem alfabética de nome (Azul G, Azul M, Azul P)', array_column($vars, 'sku'), ['CAM-EMAUS-G', 'CAM-EMAUS-M', 'CAM-EMAUS-P']);
$varsSimples = bling_produtos_variacoes($pdo, 20);
check('produto simples devolve a si mesmo como única "variação"', $varsSimples, [['id' => 20, 'sku' => 'BONE-EMAUS', 'nome' => 'Boné Emaús', 'estoque' => 8.0]]);
check('id inexistente devolve vazio, não erro', bling_produtos_variacoes($pdo, 99999), []);

if ($falhas) { echo "\n$falhas FALHA(S)\n"; exec('rm -rf ' . escapeshellarg($w)); exit(1); }

/* MUTAÇÃO REAL (não simulada) — prova de que o teste morde: gera uma cópia de
   inc/bling_produtos_sync.php com o `implode(' AND ', $where)` de
   bling_produtos_buscar_agrupado() trocado por `' OR '`, e roda ESTE MESMO cenário
   ("camiseta bone" não pode achar nada) num SUBPROCESSO PHP apontando pra cópia
   mutada — mostra que a versão OR acha o que a versão AND corretamente não acha. */
echo "\nMutação real: trocar AND por OR nos termos da busca acha o que não devia\n";
$syncSrc = file_get_contents(__DIR__ . '/../web/inc/bling_produtos_sync.php');
$mAgrupado = preg_match('/function bling_produtos_buscar_agrupado\(PDO \$pdo, string \$q, int \$limite = 40\): array \{.*?\n\}/s', $syncSrc, $mm);
if (!$mAgrupado) { echo "  FALHA  mutação: não achei bling_produtos_buscar_agrupado() pra mutar (mudou de forma?)\n"; $falhas++; }
else {
  $funcaoOriginal = $mm[0];
  $funcaoMutada = str_replace("implode(' AND ', \$where)", "implode(' OR ', \$where)", $funcaoOriginal);
  if ($funcaoMutada === $funcaoOriginal) { echo "  FALHA  mutação: não consegui trocar AND por OR (o código mudou de forma?)\n"; $falhas++; }
  else {
    $syncMutado = str_replace($funcaoOriginal, $funcaoMutada, $syncSrc);
    $dirMutante = "$w/mutante"; @mkdir($dirMutante, 0700, true);
    file_put_contents("$dirMutante/bling_produtos_sync.php", $syncMutado);
    $scriptMutante = "$dirMutante/rodar.php";
    file_put_contents($scriptMutante, '<?php
      putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
      require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
      require ' . var_export("$dirMutante/bling_produtos_sync.php", true) . ';
      echo json_encode(bling_produtos_buscar_agrupado(db(), "camiseta bone"));
    ');
    $saida = shell_exec('php ' . escapeshellarg($scriptMutante) . ' 2>&1');
    $rMutado = json_decode((string) $saida, true);
    check('mutação (OR): "camiseta bone" passa a achar alguma coisa — a versão AND corretamente não acha nada',
          is_array($rMutado) ? (count($rMutado) > 0) : "SAÍDA INESPERADA: $saida", true);
  }
}

exec('rm -rf ' . escapeshellarg($w));
echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
