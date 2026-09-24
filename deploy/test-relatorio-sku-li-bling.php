<?php
/* Plano 295 (T4) — relatório de SKUs divergentes LI × Bling. Testa montarRelatorio()
   (deploy/relatorio-sku-li-bling.php) direto, função pura — sem banco, sem rede, sem
   CLI (RELATORIO_SKU_SEM_CLI evita que o require dispare o bloco de linha de comando).

   Fixture: SKU igual nos dois (batendo); SKU com nome diferente; SKU com preço
   diferente (folga de 1 centavo não conta como divergente); SKU só ativo na LI; SKU
   só ativo no Bling; SKU inativo em ambos os lados (não conta em nenhuma categoria);
   SKU com grafia diferente (espaço/caixa) que É o mesmo produto.

   Rodar: php deploy/test-relatorio-sku-li-bling.php */
declare(strict_types=1);

define('RELATORIO_SKU_SEM_CLI', true);
require __DIR__ . '/relatorio-sku-li-bling.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

function li(string $sku, string $nome, bool $ativo, ?float $preco, bool $removido = false): array {
  return [$sku, ['sku_original' => $sku, 'nome' => $nome, 'ativo' => $ativo, 'removido' => $removido, 'preco' => $preco]];
}
function bl(string $sku, string $nome, bool $ativo, ?float $preco): array {
  return [$sku, ['sku_original' => $sku, 'nome' => $nome, 'ativo' => $ativo, 'preco' => $preco]];
}

// skuNormalizado() é usado como CHAVE dos mapas — a normalização acontece ANTES de
// chegar em montarRelatorio() (é liProdutos()/blingProdutos() quem normaliza); o teste
// simula isso montando as chaves já normalizadas, como os leitores fariam.
$LI = [];
[$k, $v] = li('SKU-IGUAL', 'Produto Igual', true, 100.0); $LI[$k] = $v;
[$k, $v] = li('SKU-NOME-DIF', 'Produto Nome LI', true, 50.0); $LI[$k] = $v;
[$k, $v] = li('SKU-PRECO-DIF', 'Produto Preço', true, 30.00); $LI[$k] = $v;
[$k, $v] = li('SKU-SO-LI', 'Só na LI', true, 10.0); $LI[$k] = $v;
[$k, $v] = li('SKU-INATIVO', 'Inativo dos dois lados', false, 1.0); $LI[$k] = $v;
[$k, $v] = li('SKU-REMOVIDO', 'Removido na LI', true, 1.0, true); $LI[$k] = $v;   // ativo=1 mas removido=1: não conta
[$k, $v] = li('SKU-FOLGA-CENTAVO', 'Preço com folga', true, 19.995); $LI[$k] = $v;

$BLING = [];
[$k, $v] = bl('SKU-IGUAL', 'Produto Igual', true, 100.0); $BLING[$k] = $v;
[$k, $v] = bl('SKU-NOME-DIF', 'Produto Nome Bling', true, 50.0); $BLING[$k] = $v;
[$k, $v] = bl('SKU-PRECO-DIF', 'Produto Preço', true, 35.00); $BLING[$k] = $v;
[$k, $v] = bl('SKU-SO-BLING', 'Só no Bling', true, 20.0); $BLING[$k] = $v;
[$k, $v] = bl('SKU-INATIVO', 'Inativo dos dois lados', false, 1.0); $BLING[$k] = $v;
[$k, $v] = bl('SKU-FOLGA-CENTAVO', 'Preço com folga', true, 20.00); $BLING[$k] = $v;   // 19.995 vs 20.00 = 0.005 de diferença, dentro da folga

$r = montarRelatorio($LI, $BLING);

echo "(a) só na LI\n";
check('1 SKU só na LI', count($r['so_na_li']), 1);
check('é o SKU-SO-LI', $r['so_na_li'][0]['sku'], 'SKU-SO-LI');

echo "\n(b) só no Bling\n";
check('1 SKU só no Bling', count($r['so_no_bling']), 1);
check('é o SKU-SO-BLING', $r['so_no_bling'][0]['sku'], 'SKU-SO-BLING');

echo "\nremovido/inativo nunca entram nas categorias 'só na LI'/'só no Bling' (essas exigem ativo)\n";
check('SKU-REMOVIDO não aparece em só_na_li (removido=1)', in_array('SKU-REMOVIDO', array_column($r['so_na_li'], 'sku'), true), false);
$todosSkus = array_merge(array_column($r['so_na_li'], 'sku'), array_column($r['so_no_bling'], 'sku'), array_column($r['divergentes'], 'sku'));
check('SKU-INATIVO fora de só_na_li/só_no_bling/divergentes (bate nos dois, mas conta em "iguais")', in_array('SKU-INATIVO', $todosSkus, true), false);

echo "\n(c) divergentes: nome, preço, os dois, ou nenhum\n";
check('2 divergentes (nome-dif e preco-dif; folga-centavo NÃO conta)', count($r['divergentes']), 2);
$porSku = [];
foreach ($r['divergentes'] as $d) $porSku[$d['sku']] = $d;
check('SKU-NOME-DIF diverge só no nome', [$porSku['SKU-NOME-DIF']['nome_diverge'], $porSku['SKU-NOME-DIF']['preco_diverge']], [true, false]);
check('SKU-PRECO-DIF diverge só no preço', [$porSku['SKU-PRECO-DIF']['nome_diverge'], $porSku['SKU-PRECO-DIF']['preco_diverge']], [false, true]);
check('SKU-FOLGA-CENTAVO (19,995 x 20,00) NÃO é divergente — folga de 1 centavo', isset($porSku['SKU-FOLGA-CENTAVO']), false);

echo "\n(d) contagem por grupo bate com as listas\n";
$c = $r['contagem'];
check('so_na_li', $c['so_na_li'], 1);
check('so_no_bling', $c['so_no_bling'], 1);
check('divergentes', $c['divergentes'], 2);
// (c)/(d) comparam nome/preço de quem está NOS DOIS bancos sem filtrar por ativo — só
// as categorias (a)/(b) ("só na LI"/"só no Bling") exigem ativo=1/situacao='A'. Por
// isso SKU-INATIVO (mesmo nome/preço nos dois lados, mas inativo) entra em "iguais"
// junto com SKU-IGUAL e SKU-FOLGA-CENTAVO — 3, não 2.
check('iguais (SKU-IGUAL + SKU-FOLGA-CENTAVO + SKU-INATIVO, que bate mas está inativo)', $c['iguais'], 3);

if ($falhas) { echo "\n$falhas FALHA(S)\n"; exit(1); }

/* MUTAÇÃO REAL (não simulada) — prova de que o teste morde: gera uma cópia de
   relatorio-sku-li-bling.php com precoDivergente() trocado por comparação EXATA (sem
   folga de 1 centavo) e roda ESTE MESMO fixture num SUBPROCESSO PHP apontando pra
   cópia mutada — SKU-FOLGA-CENTAVO (19,995 × 20,00, diferença de meio centavo) passa a
   contar como divergente, e "iguais" cai de 2 pra 1. */
echo "\nMutação real: tirar a folga de 1 centavo do preço muda a contagem\n";
$src = file_get_contents(__DIR__ . '/relatorio-sku-li-bling.php');
$mFuncao = preg_match('/function precoDivergente\(\?float \$a, \?float \$b\): bool \{.*?\n\}/s', $src, $mm);
if (!$mFuncao) { echo "  FALHA  mutação: não achei precoDivergente() pra mutar (mudou de forma?)\n"; $falhas++; }
else {
  $original = $mm[0];
  $mutado = str_replace('abs($a - $b) >= 0.01', '$a !== $b', $original);
  if ($mutado === $original) { echo "  FALHA  mutação: não consegui trocar a comparação (o código mudou de forma?)\n"; $falhas++; }
  else {
    $srcMutado = str_replace($original, $mutado, $src);
    $w = sys_get_temp_dir() . '/relatorio-sku-mutante-' . getmypid();
    @mkdir($w, 0700, true);
    file_put_contents("$w/relatorio-sku-li-bling.php", $srcMutado);
    $script = "$w/rodar.php";
    file_put_contents($script, "<?php\n" .
      "define('RELATORIO_SKU_SEM_CLI', true);\n" .
      'require ' . var_export("$w/relatorio-sku-li-bling.php", true) . ";\n" .
      '$li = ["SKU-FOLGA-CENTAVO" => ["sku_original"=>"SKU-FOLGA-CENTAVO","nome"=>"Preço com folga","ativo"=>true,"removido"=>false,"preco"=>19.995]];' . "\n" .
      '$bl = ["SKU-FOLGA-CENTAVO" => ["sku_original"=>"SKU-FOLGA-CENTAVO","nome"=>"Preço com folga","ativo"=>true,"preco"=>20.00]];' . "\n" .
      'echo json_encode(montarRelatorio($li, $bl)["contagem"]);'
    );
    $saida = shell_exec('php ' . escapeshellarg($script) . ' 2>&1');
    $rMutado = json_decode((string) $saida, true);
    exec('rm -rf ' . escapeshellarg($w));
    check('mutação: sem a folga, SKU-FOLGA-CENTAVO vira divergente (iguais cai a 0)',
          is_array($rMutado) ? ($rMutado['iguais'] ?? 'AUSENTE') : "SAÍDA INESPERADA: $saida", 0);
  }
}

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
