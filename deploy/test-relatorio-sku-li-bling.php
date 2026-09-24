<?php
/* Plano 295 (T4) — relatório de SKUs divergentes LI × Bling. Testa liProdutos()/
   blingProdutos()/montarRelatorio() (deploy/relatorio-sku-li-bling.php) com um banco
   SQLite em memória de verdade (pra exercitar liProdutos() sozinha — ela é quem faz o
   JOIN pai/filho) e depois montarRelatorio() puro — sem CLI (RELATORIO_SKU_SEM_CLI).

   Fixture cobre as 3 armadilhas do dado REAL de produção que a correção do Planejador
   pediu (rodou o script contra produção: 1ª versão deu 7.274 "só na LI" de ruído):
     1. Variação com nome "(sem nome)" — usa o nome do PAI.
     2. Pai com preco_venda 0,00 — preço nunca compara pra linha que É pai.
     3. Variação "ativo=1" com o PAI inativo/removido — não conta como ativa de verdade.
   Mais: coluna de estoque, separação "com estoque"/"sem estoque" em (a), ordenação de
   (c) pela maior diferença de preço (caso real: 232D37QG5-G, LI 148 × Bling 188).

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

// ---------------- liProdutos() contra um SQLite de verdade (o JOIN pai/filho importa) ----------------
$pdoLi = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$pdoLi->exec("CREATE TABLE produtos (id INTEGER PRIMARY KEY, pai_id INTEGER, nome TEXT, sku TEXT, ativo INTEGER, removido INTEGER DEFAULT 0, preco_venda REAL, estoque_quantidade INTEGER)");
$ins = $pdoLi->prepare('INSERT INTO produtos (id,pai_id,nome,sku,ativo,removido,preco_venda,estoque_quantidade) VALUES (?,?,?,?,?,?,?,?)');
// Camiseta Emaús: pai ATIVO (preço 0,00 — correção 2) + 2 variações (nome "(sem nome)" — correção 1)
$ins->execute([1, null, 'Camiseta Emaús', 'CAM-EMAUS', 1, 0, 0.00, 0]);
$ins->execute([2, 1, '(sem nome)', 'CAM-EMAUS-G', 1, 0, 79.90, 5]);
$ins->execute([3, 1, '(sem nome)', 'CAM-EMAUS-M', 1, 0, 100.00, 2]);
// Bermuda X: pai INATIVO/REMOVIDO, mas a variação vem "ativo=1" (correção 3 — dado real)
$ins->execute([10, null, 'Bermuda X', 'BERM-X', 0, 1, 0.00, 0]);
$ins->execute([11, 10, '(sem nome)', 'BERM-X-G', 1, 0, 99.90, 3]);
// produto simples, sem variação nenhuma, só na LI, COM estoque (acionável)
$ins->execute([20, null, 'Boné Emaús', 'BONE-EMAUS', 1, 0, 49.90, 8]);
// produto simples, só na LI, SEM estoque (não acionável)
$ins->execute([21, null, 'Meia Emaús', 'MEIA-EMAUS', 1, 0, 19.90, 0]);

$li = liProdutos($pdoLi);
echo "liProdutos(): as 3 correções\n";
check('1. variação usa o nome do PAI, não "(sem nome)"', $li['produtos']['CAM-EMAUS-G']['nome'], 'Camiseta Emaús');
check('2. pai (tem filhos) não compara preço: compara_preco=false', $li['produtos']['CAM-EMAUS']['compara_preco'], false);
check('2. variação/simples compara preço: compara_preco=true', $li['produtos']['CAM-EMAUS-G']['compara_preco'], true);
check('3. variação com o PAI inativo/removido NÃO é "ativa de verdade"', $li['produtos']['BERM-X-G']['ativo'], false);
check('produto simples sem pai: ativo direto da própria linha', $li['produtos']['BONE-EMAUS']['ativo'], true);
check('estoque da variação vem da PRÓPRIA linha (não do pai)', $li['produtos']['CAM-EMAUS-G']['estoque'], 5.0);

if ($falhas) { echo "\n$falhas FALHA(S)\n"; exit(1); }

// ---------------- montarRelatorio() com os mapas já "efetivos" ----------------
$LI = $li['produtos'];
$BLING = [
  // bate: nome do PAI == nome do Bling sem o sufixo Tamanho:G; preço igual
  'CAM-EMAUS-G' => ['sku_original' => 'CAM-EMAUS-G', 'nome' => 'Camiseta Emaús Tamanho:G', 'ativo' => true, 'preco' => 79.90, 'estoque' => 5.0],
  // diverge só no preço (caso real: diferença grande) — nome bate depois de tirar o sufixo
  'CAM-EMAUS-M' => ['sku_original' => 'CAM-EMAUS-M', 'nome' => 'Camiseta Emaús Tamanho:M', 'ativo' => true, 'preco' => 150.00, 'estoque' => 2.0],
  // o PAI também existe no Bling, com um preço BEM diferente — não pode contar como
  // divergência de preço (correção 2: pai nunca compara preço), só existência/nome.
  'CAM-EMAUS' => ['sku_original' => 'CAM-EMAUS', 'nome' => 'Camiseta Emaús', 'ativo' => true, 'preco' => 999.00, 'estoque' => null],
  // divergência pequena de preço, pra provar que a ordenação por diferença funciona
  'BONE-EMAUS' => ['sku_original' => 'BONE-EMAUS', 'nome' => 'Boné Emaús', 'ativo' => true, 'preco' => 55.00, 'estoque' => 8.0],
];
$r = montarRelatorio($LI, $BLING);

echo "\n(a) só na LI — separado por 'com estoque' (acionável) e 'sem estoque'\n";
$todosSoLi = array_merge(array_column($r['so_na_li_com_estoque'], 'sku'), array_column($r['so_na_li_sem_estoque'], 'sku'));
check('BERM-X-G fora de (a), mesmo sem par no Bling', in_array('BERM-X-G', $todosSoLi, true), false);
check('MEIA-EMAUS (estoque 0) só na LI, sem estoque', array_column($r['so_na_li_sem_estoque'], 'sku'), ['MEIA-EMAUS']);
check('nenhum outro em "com estoque" (BONE-EMAUS/CAM-EMAUS/CAM-EMAUS-* têm par no Bling)', array_column($r['so_na_li_com_estoque'], 'sku'), []);

echo "\n(c) divergentes: CAM-EMAUS (pai) NUNCA diverge por preço, mesmo com 999,00 x 0,00\n";
$porSku = []; foreach ($r['divergentes'] as $d) $porSku[$d['sku']] = $d;
check('CAM-EMAUS (pai) não está em divergentes — nome bate, preço não compara', isset($porSku['CAM-EMAUS']), false);
check('CAM-EMAUS-M diverge só no preço (150 x 100 = 50 de diferença)', [$porSku['CAM-EMAUS-M']['nome_diverge'], $porSku['CAM-EMAUS-M']['preco_diverge']], [false, true]);
check('CAM-EMAUS-G bate nos dois (nome do PAI == nome do Bling sem Tamanho:G)', isset($porSku['CAM-EMAUS-G']), false);

echo "\n(c) ordenação: maior diferença de preço primeiro (CAM-EMAUS-M: 50 > BONE-EMAUS: 5)\n";
check('ordem dos SKUs divergentes', array_column($r['divergentes'], 'sku'), ['CAM-EMAUS-M', 'BONE-EMAUS']);
check('diff_preco de CAM-EMAUS-M', $r['divergentes'][0]['diff_preco'], 50.0);

echo "\n(d) contagem\n";
$c = $r['contagem'];
check('so_na_li (BERM-X-G fora, MEIA-EMAUS dentro)', $c['so_na_li'], 1);
check('so_na_li_acionavel (nenhum com estoque > 0 além de pares já existentes no Bling)', $c['so_na_li_acionavel'], 0);
check('divergentes (CAM-EMAUS-M, BONE-EMAUS — CAM-EMAUS/pai NÃO conta)', $c['divergentes'], 2);
check('iguais (CAM-EMAUS-G + CAM-EMAUS/pai, que bate no nome e não compara preço)', $c['iguais'], 2);

if ($falhas) { echo "\n$falhas FALHA(S)\n"; exit(1); }

/* MUTAÇÃO REAL (não simulada) — prova de que o teste morde: gera uma cópia de
   relatorio-sku-li-bling.php com `compara_preco` FORÇADO pra `true` (a correção 2
   desfeita) e roda ESTE MESMO fixture num SUBPROCESSO PHP apontando pra cópia mutada.
   Sem a correção, CAM-EMAUS (pai, 999,00 x 0,00 no Bling) vira divergência de preço —
   e "iguais" cai de 2 pra 1. */
echo "\nMutação real: desfazer 'pai nunca compara preço' derruba a contagem\n";
$src = file_get_contents(__DIR__ . '/relatorio-sku-li-bling.php');
$mutado = str_replace("'compara_preco' => !\$ehPai,", "'compara_preco' => true,", $src);
if ($mutado === $src) { echo "  FALHA  mutação: não consegui desfazer a correção 2 (o código mudou de forma?)\n"; $falhas++; }
else {
  $w = sys_get_temp_dir() . '/relatorio-sku-mutante2-' . getmypid();
  @mkdir($w, 0700, true);
  file_put_contents("$w/relatorio-sku-li-bling.php", $mutado);
  $blingArgExport = var_export($BLING, true);
  $script = "$w/rodar.php";
  // Recria o SQLite da LI e chama liProdutos() DENTRO do subprocesso — se exportasse o
  // array $LI já calculado (fora do subprocesso), o `compara_preco` já viria PRONTO da
  // versão CORRETA e a mutação em liProdutos() nunca seria exercitada.
  file_put_contents($script, "<?php\n" .
    "define('RELATORIO_SKU_SEM_CLI', true);\n" .
    'require ' . var_export("$w/relatorio-sku-li-bling.php", true) . ";\n" .
    "\$pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);\n" .
    "\$pdo->exec(\"CREATE TABLE produtos (id INTEGER PRIMARY KEY, pai_id INTEGER, nome TEXT, sku TEXT, ativo INTEGER, removido INTEGER DEFAULT 0, preco_venda REAL, estoque_quantidade INTEGER)\");\n" .
    "\$ins = \$pdo->prepare('INSERT INTO produtos (id,pai_id,nome,sku,ativo,removido,preco_venda,estoque_quantidade) VALUES (?,?,?,?,?,?,?,?)');\n" .
    "\$ins->execute([1, null, 'Camiseta Emaús', 'CAM-EMAUS', 1, 0, 0.00, 0]);\n" .
    "\$ins->execute([2, 1, '(sem nome)', 'CAM-EMAUS-G', 1, 0, 79.90, 5]);\n" .
    "\$ins->execute([3, 1, '(sem nome)', 'CAM-EMAUS-M', 1, 0, 100.00, 2]);\n" .
    "\$li = liProdutos(\$pdo)['produtos'];\n" .
    "\$bl = $blingArgExport;\n" .
    'echo json_encode(montarRelatorio($li, $bl)["contagem"]);'
  );
  $saida = shell_exec('php ' . escapeshellarg($script) . ' 2>&1');
  $rMutado = json_decode((string) $saida, true);
  exec('rm -rf ' . escapeshellarg($w));
  check('mutação: sem a correção 2, CAM-EMAUS (pai) vira divergente e "iguais" cai a 1',
        is_array($rMutado) ? ($rMutado['iguais'] ?? 'AUSENTE') : "SAÍDA INESPERADA: $saida", 1);
}

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
