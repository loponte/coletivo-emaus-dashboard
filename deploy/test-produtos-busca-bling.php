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
require_once __DIR__ . '/../web/inc/bling_client.php';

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
check('codigos_variacoes (Plano 300): os 3 SKUs dos filhos, em ordem alfabética de nome (Azul G, Azul M, Azul P)',
  $r1[0]['codigos_variacoes'], ['CAM-EMAUS-G', 'CAM-EMAUS-M', 'CAM-EMAUS-P']);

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
check('codigos_variacoes (Plano 300): produto SIMPLES -> [o próprio código]', $r3[0]['codigos_variacoes'], ['BONE-EMAUS']);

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

echo "\nbling_link_assinado_valido() (Plano 299, item d) — nunca devolve link vencido\n";
$vencido = 'https://orgbling.s3.amazonaws.com/x.jpg?Expires=' . (time() - 10) . '&Signature=abc';
$naVirada = 'https://orgbling.s3.amazonaws.com/x.jpg?Expires=' . (time() + 100) . '&Signature=abc';   // < margem de 5 min
$fresco = 'https://orgbling.s3.amazonaws.com/x.jpg?Expires=' . (time() + 3600) . '&Signature=abc';
$semAssinatura = 'https://cdn.awsli.com.br/380x380/x/y/foto.png';
check('vencido -> null', bling_link_assinado_valido($vencido), null);
check('dentro da margem de 5 min (quase vencendo) -> null', bling_link_assinado_valido($naVirada), null);
check('fresco (1h de sobra) -> devolve', bling_link_assinado_valido($fresco), $fresco);
check('sem Expires (não-assinado) -> devolve como está', bling_link_assinado_valido($semAssinatura), $semAssinatura);
check('vazio/null -> null', bling_link_assinado_valido(null), null);
check('string vazia -> null', bling_link_assinado_valido(''), null);

echo "\nimagem_li (Plano 299, item c) — junta pelo SKU do PAI em clientes.sqlite\n";
// MESMO painel-config.php do topo (CLIENTES_DB_PATH="$w/clientes.sqlite") — clientes_db()
// cacheia a conexão num `static` por processo, então é este arquivo que vale sempre.
touch("$w/clientes.sqlite");   // clientes_db() exige o arquivo já existir (ver is_file() na função)
require_once __DIR__ . '/../web/inc/clientes_db.php';
$cdb = clientes_db();
clientes_db_upsert_webhook_produto($cdb, [
  ['id' => 900, 'pai' => null, 'nome' => 'Camiseta Emaús (LI)', 'sku' => 'CAM-EMAUS',
   'ativo' => true, 'removido' => false, 'imagem' => 'https://cdn.awsli.com.br/foto-li.png',
   'data_modificacao' => '2026-01-01T00:00:00.000Z'],
  // Plano 302 — pelo menos 1 tamanho vivo na LI, senão a raiz some do resultado (a
  // regra nova de alinhamento) e este teste (que é sobre imagem_li, não alinhamento)
  // ficaria sem nada pra checar.
  ['id' => 901, 'pai' => 900, 'nome' => 'Camiseta Emaús (LI) G', 'sku' => 'CAM-EMAUS-G',
   'ativo' => true, 'removido' => false, 'data_modificacao' => '2026-01-01T00:00:00.000Z'],
]);
$r4 = bling_produtos_buscar_agrupado($pdo, 'camiseta emaus', 40, $cdb);
check('imagem_li achada pelo sku do pai (CAM-EMAUS bate nos dois bancos)', $r4[0]['imagem_li'], 'https://cdn.awsli.com.br/foto-li.png');
check('sem $cdb -> imagem_li null (não derruba a busca)', bling_produtos_buscar_agrupado($pdo, 'camiseta emaus')[0]['imagem_li'], null);
$semTabela = new PDO('sqlite::memory:');
check('$cdb sem a tabela produtos -> imagem_li null, não lança', bling_produtos_buscar_agrupado($pdo, 'camiseta emaus', 40, $semTabela)[0]['imagem_li'], null);

echo "\nPlano 302 (pedido do Loponte) — a busca some com quem não existe na LI; codigos_variacoes só os alinhados\n";
check('codigos_variacoes com $cdb: só CAM-EMAUS-G (P e M não existem na LI, ficam de fora)',
  $r4[0]['codigos_variacoes'], ['CAM-EMAUS-G']);
check('SEM $cdb, codigos_variacoes vem inteiro (P, M e G) — sem dado não filtra',
  bling_produtos_buscar_agrupado($pdo, 'camiseta emaus')[0]['codigos_variacoes'], ['CAM-EMAUS-G', 'CAM-EMAUS-M', 'CAM-EMAUS-P']);
check('produto SIMPLES (Boné) sem nenhum código na LI -> some da busca com $cdb',
  bling_produtos_buscar_agrupado($pdo, 'bone', 40, $cdb), []);
check('o mesmo Boné, SEM $cdb, continua aparecendo (sem dado não filtra)',
  count(bling_produtos_buscar_agrupado($pdo, 'bone')), 1);
$ins->execute([40, null, 'SO-BLING', 'Só existe no Bling', 'so existe no bling', 59.9, 4, 'A', '', '']);
check('produto que só existe no Bling (nenhum código na LI) some da busca com $cdb',
  bling_produtos_buscar_agrupado($pdo, 'so existe no bling', 40, $cdb), []);
check('o mesmo produto, SEM $cdb, continua aparecendo (é o comportamento de ANTES do 302)',
  count(bling_produtos_buscar_agrupado($pdo, 'so existe no bling')), 1);

echo "\nbling_produto_imagem_fresca() (Plano 299, item d) — sob demanda, cache <= 25 min\n";
$chamadas = 0;
$GLOBALS['BLING_GET_STUB'] = function ($path, $params) use (&$chamadas) {
  $chamadas++;
  return ['imagemURL' => 'https://s3/fresco.jpg?Expires=' . (time() + 1800)];
};
$img1 = bling_produto_imagem_fresca(555);
$img2 = bling_produto_imagem_fresca(555);
check('devolve a URL do GET', $img1, 'https://s3/fresco.jpg?Expires=' . (time() + 1800));
check('2ª chamada usa o CACHE (1 GET só)', $chamadas, 1);
unset($GLOBALS['BLING_GET_STUB']);

if ($falhas) { echo "\n$falhas FALHA(S)\n"; exec('rm -rf ' . escapeshellarg($w)); exit(1); }

/* MUTAÇÃO REAL (não simulada) — prova de que o teste morde: gera uma cópia de
   inc/bling_produtos_sync.php com o `implode(' AND ', $where)` de
   bling_produtos_buscar_agrupado() trocado por `' OR '`, e roda ESTE MESMO cenário
   ("camiseta bone" não pode achar nada) num SUBPROCESSO PHP apontando pra cópia
   mutada — mostra que a versão OR acha o que a versão AND corretamente não acha. */
echo "\nMutação real: trocar AND por OR nos termos da busca acha o que não devia\n";
$syncSrc = file_get_contents(__DIR__ . '/../web/inc/bling_produtos_sync.php');
$mAgrupado = preg_match('/function bling_produtos_buscar_agrupado\(PDO \$pdo, string \$q, int \$limite = 40, \?PDO \$cdb = null\): array \{.*?\n\}/s', $syncSrc, $mm);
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

echo "\nMutação real (Plano 299, item d): tirar a checagem de Expires devolve link VENCIDO\n";
$alvoExp = 'return $expira > (time() + $margemSeg) ? $url : null;';
if (substr_count($syncSrc, $alvoExp) !== 1) {
  echo "  FALHA  mutação: não achei o retorno de bling_link_assinado_valido() pra mutar (mudou de forma?)\n";
  $falhas++;
} else {
  $syncMutadoExp = str_replace($alvoExp, 'return $url;   /* MUTAÇÃO: nunca checa Expires */', $syncSrc);
  $dirMutante2 = "$w/mutante2"; @mkdir($dirMutante2, 0700, true);
  file_put_contents("$dirMutante2/bling_produtos_sync.php", $syncMutadoExp);
  $scriptMutante2 = "$dirMutante2/rodar.php";
  $vencidoJson = json_encode($vencido);
  file_put_contents($scriptMutante2, "<?php
    require " . var_export("$dirMutante2/bling_produtos_sync.php", true) . ";
    echo bling_link_assinado_valido($vencidoJson) === null ? 'null' : 'VAZOU';
  ");
  $saida2 = trim((string) shell_exec('php ' . escapeshellarg($scriptMutante2) . ' 2>&1'));
  check('MUTAÇÃO CONFIRMADA: sem a checagem, o link VENCIDO passa a vazar (era pra ser null)', $saida2, 'VAZOU');
}

echo "\nMutação real (Plano 300): tirar o fallback de codigos_variacoes deixa produto SIMPLES sem nenhum código\n";
$alvoCod = "\$codigosBrutos = \$codigosPorRaiz[\$raizId] ?? [(string) (\$raiz['codigo'] ?? '')];";
if (substr_count($syncSrc, $alvoCod) !== 1) {
  echo "  FALHA  mutação: não achei o fallback de codigos_variacoes pra tirar (mudou de forma?)\n";
  $falhas++;
} else {
  $syncMutadoCod = str_replace($alvoCod, "\$codigosBrutos = \$codigosPorRaiz[\$raizId] ?? [];   /* MUTAÇÃO: sem fallback */", $syncSrc);
  $dirMutante3 = "$w/mutante3"; @mkdir($dirMutante3, 0700, true);
  file_put_contents("$dirMutante3/bling_produtos_sync.php", $syncMutadoCod);
  $scriptMutante3 = "$dirMutante3/rodar.php";
  file_put_contents($scriptMutante3, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require ' . var_export("$dirMutante3/bling_produtos_sync.php", true) . ';
    echo json_encode(bling_produtos_buscar_agrupado(db(), "bone")[0]["codigos_variacoes"]);
  ');
  $saida3 = trim((string) shell_exec('php ' . escapeshellarg($scriptMutante3) . ' 2>&1'));
  check('MUTAÇÃO CONFIRMADA: sem o fallback, produto SIMPLES (Boné) fica com codigos_variacoes VAZIO', $saida3, '[]');
}

echo "\nMutação real (Plano 302): tirar a exclusão por alinhamento deixa vazar quem só existe no Bling\n";
$alvoAlin = 'if ($liSkus !== null && !$codigosAlinhados) continue;   // nenhum código dela existe na LI';
if (substr_count($syncSrc, $alvoAlin) !== 1) {
  echo "  FALHA  mutação: não achei a exclusão por alinhamento pra tirar (mudou de forma?)\n";
  $falhas++;
} else {
  $syncMutadoAlin = str_replace($alvoAlin, '/* MUTAÇÃO: nunca exclui por alinhamento */', $syncSrc);
  $dirMutante4 = "$w/mutante4"; @mkdir($dirMutante4, 0700, true);
  file_put_contents("$dirMutante4/bling_produtos_sync.php", $syncMutadoAlin);
  $scriptMutante4 = "$dirMutante4/rodar.php";
  file_put_contents($scriptMutante4, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require ' . var_export("$dirMutante4/bling_produtos_sync.php", true) . ';
    require ' . var_export(__DIR__ . '/../web/inc/clientes_db.php', true) . ';
    echo json_encode(count(bling_produtos_buscar_agrupado(db(), "so existe no bling", 40, clientes_db())));
  ');
  $saida4 = trim((string) shell_exec('php ' . escapeshellarg($scriptMutante4) . ' 2>&1'));
  check('MUTAÇÃO CONFIRMADA: sem a exclusão, quem só existe no Bling volta a aparecer', $saida4, '1');
}

exec('rm -rf ' . escapeshellarg($w));
echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
