<?php
/* Plano 302 (pedido do Loponte, 25/09) — "só quero os produtos que estão na LI e no
   Bling sincronizados". Testa produtos_alinhamento_resolver() (inc/produtos_alinhamento.php)
   direto — função pura (recebe os dois PDO), sem servidor HTTP.

   Fixture cobre (pedido do plano):
     · tamanho só na LI (sem par no Bling) — não conta como alinhado;
     · tamanho só no Bling (sem par na LI) — idem;
     · caixa diferente ('D8XPC69AD-G' no Bling contra '-g' na LI) — tem de bater;
     · produto SEM variação (alinhado e desalinhado);
     · variação SOLTA com pai_id NULL (a armadilha: ~960 linhas assim no catálogo real —
       NUNCA pode virar "produto sem variação alinhado");
     · produto 100% desalinhado (nenhum tamanho bate) — some da lista de pais;
     · Bling com situação 'E' (excluído) não conta como existência — mas 'I' (inativo)
       CONTINUA contando (a aba Inativos tem de seguir mostrando o que existe);
     · ocultos separado por ativo do GRUPO (conserto do Planejador, 25/09 — contra dado
       real de produção): 'tamanhos' nunca conta a linha da RAIZ nem a variação solta,
       só tamanho de verdade; produto ATIVO desalinhado entra em ocultos.ativos, produto
       INATIVO desalinhado entra em ocultos.inativos (nunca em ativos).

   Rodar: php deploy/test-produtos-alinhamento.php */
declare(strict_types=1);

$w = sys_get_temp_dir() . '/produtos-alinhamento-' . getmypid();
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
require_once __DIR__ . '/../web/inc/clientes_db.php';
require_once __DIR__ . '/../web/inc/produtos_alinhamento.php';

$app = db();          // migra bling_produtos
touch("$w/clientes.sqlite");
$cdb = clientes_db();

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

// ---------------- Bling (app.sqlite.bling_produtos) ----------------
$insBling = $app->prepare('INSERT INTO bling_produtos (id,id_pai,codigo,nome,busca,preco,estoque,situacao,formato) VALUES (?,?,?,?,?,?,?,?,?)');
// pai 100 com 3 tamanhos: P alinhado, M só-Bling (sem par na LI), G excluído no Bling ('E' — não conta)
$insBling->execute([100, null, 'CAM-100', 'Camiseta 100', 'camiseta 100', 79.9, 5, 'A', 'V']);
$insBling->execute([101, 100, 'CAM-100-P', 'Camiseta 100 P', 'camiseta 100 p', 79.9, 5, 'A', 'V']);
$insBling->execute([102, 100, 'CAM-100-M', 'Camiseta 100 M', 'camiseta 100 m', 79.9, 3, 'A', 'V']);   // só Bling
$insBling->execute([103, 100, 'CAM-100-G', 'Camiseta 100 G', 'camiseta 100 g', 79.9, 0, 'E', 'V']);   // excluído no Bling
// caixa diferente: Bling maiúsculo, LI minúsculo — tem de bater mesmo assim
$insBling->execute([110, null, 'D8XPC69AD-G', 'Produto Caixa', 'produto caixa', 59.9, 2, 'A', 'V']);
// produto sem variação ALINHADO
$insBling->execute([120, null, 'BONE-ALINHADO', 'Boné Alinhado', 'bone alinhado', 49.9, 8, 'A', '']);
// produto sem variação DESALINHADO (só existe no Bling)
$insBling->execute([130, null, 'BONE-SO-BLING', 'Boné Só Bling', 'bone so bling', 39.9, 1, 'A', '']);
// pai 100% desalinhado (nenhum filho bate) — some da lista
$insBling->execute([140, null, 'CAM-140', 'Camiseta 140', 'camiseta 140', 69.9, 4, 'A', 'V']);
$insBling->execute([141, 140, 'CAM-140-P', 'Camiseta 140 P', 'camiseta 140 p', 69.9, 4, 'A', 'V']);
// tamanho INATIVO no Bling ('I') mas EXISTE — tem de continuar contando (aba Inativos)
$insBling->execute([150, null, 'CAM-150', 'Camiseta 150', 'camiseta 150', 89.9, 0, 'I', 'V']);
$insBling->execute([151, 150, 'CAM-150-P', 'Camiseta 150 P', 'camiseta 150 p', 89.9, 0, 'I', 'V']);
// pai 200: o código da RAIZ em si NÃO bate no Bling (só o do filho) — prova que a raiz
// não conta como "tamanho" pra ocultos (mutação 3, mais abaixo).
$insBling->execute([200, null, 'CAM-200-DIFERENTE', 'Camiseta 200', 'camiseta 200', 74.9, 6, 'A', 'V']);
$insBling->execute([201, 200, 'CAM-200-P', 'Camiseta 200 P', 'camiseta 200 p', 74.9, 6, 'A', 'V']);

// ---------------- LI (clientes.sqlite.produtos) ----------------
$prodLi = function (array $over = []): array {
  return $over + ['ativo' => true, 'removido' => false, 'data_modificacao' => '2026-01-01T00:00:00.000Z'];
};
clientes_db_upsert_webhook_produto($cdb, [
  $prodLi(['id' => 100, 'pai' => null, 'nome' => 'Camiseta 100', 'sku' => 'CAM-100']),
  $prodLi(['id' => 101, 'pai' => 100, 'nome' => 'Camiseta 100 P', 'sku' => 'CAM-100-P']),   // alinhado
  $prodLi(['id' => 199, 'pai' => 100, 'nome' => 'Camiseta 100 XG (só LI)', 'sku' => 'CAM-100-XG']),   // só LI
  // caixa diferente: minúsculo na LI, maiúsculo no Bling.
  $prodLi(['id' => 110, 'pai' => null, 'nome' => 'Produto Caixa', 'sku' => 'd8xpc69ad-g']),
  $prodLi(['id' => 120, 'pai' => null, 'nome' => 'Boné Alinhado', 'sku' => 'BONE-ALINHADO']),
  // 140/141 propositalmente AUSENTES da LI — produto 100% desalinhado.
  $prodLi(['id' => 150, 'pai' => null, 'nome' => 'Camiseta 150', 'sku' => 'CAM-150']),
  $prodLi(['id' => 151, 'pai' => 150, 'nome' => 'Camiseta 150 P', 'sku' => 'CAM-150-P']),
  $prodLi(['id' => 200, 'pai' => null, 'nome' => 'Camiseta 200', 'sku' => 'CAM-200']),   // código da raiz NÃO bate no Bling
  $prodLi(['id' => 201, 'pai' => 200, 'nome' => 'Camiseta 200 P', 'sku' => 'CAM-200-P']),   // o do FILHO bate
  // Conserto do Planejador (25/09) — produto ATIVO desalinhado (existe na LI, não no
  // Bling): entra em ocultos.ativos. E produto INATIVO desalinhado: entra em
  // ocultos.inativos, NUNCA em ativos (pedido explícito do Planejador).
  $prodLi(['id' => 170, 'pai' => null, 'nome' => 'Camiseta 170 (ativa, só LI)', 'sku' => 'CAM-170']),
  $prodLi(['id' => 180, 'pai' => null, 'nome' => 'Camiseta 180 (INATIVA, só LI)', 'sku' => 'CAM-180', 'ativo' => false]),
  // 2ª varredura de produção (conserto do Planejador): variação solta com nome LITERAL
  // "(sem nome)" e sufixo de sku ESTRANHO que a heurística de sufixo NÃO reconhece
  // ("-CLARO-XG" tem base "MJ39CWZ59-CINZA-CLARO", que não existe como outro produto) —
  // só a trava do NOME pega esta. Bling tem o código (pra provar que "alinhado" não
  // basta: mesmo batendo no Bling, "(sem nome)" nunca pode virar produto próprio).
  $prodLi(['id' => 500, 'pai' => null, 'nome' => '(sem nome)', 'sku' => 'MJ39CWZ59-CINZA-CLARO-XG']),
  // A ARMADILHA: variação SOLTA, pai_id NULL (a LI não mandou `pai`), sku com sufixo de
  // tamanho ("-g") cuja BASE ("CAM-SOLTA") existe como outro produto vivo — nunca pode
  // virar "produto sem variação alinhado" nem entrar em `pais` com o PRÓPRIO id.
  $prodLi(['id' => 900, 'pai' => null, 'nome' => 'Camiseta Solta (base)', 'sku' => 'CAM-SOLTA']),
  $prodLi(['id' => 901, 'pai' => null, 'nome' => 'Camiseta Solta G (variação, pai_id NULL)', 'sku' => 'CAM-SOLTA-G']),
]);
// o Bling TEM o código da variação solta — se a proteção falhar, ela vira "alinhada"
// como PRODUTO PRÓPRIO (id 901 entraria em `pais`), o defeito que o plano pede pra evitar.
$insBling->execute([901, null, 'CAM-SOLTA-G', 'Camiseta Solta G (Bling)', 'camiseta solta g', 44.9, 2, 'A', 'V']);
// a BASE (CAM-SOLTA) não tem par no Bling — não é ela que devia aparecer, é só o teste
// de que a variação não vira produto por conta própria.
// A linha "(sem nome)" TAMBÉM bate no Bling (pra provar que "alinhado" sozinho não basta).
$insBling->execute([500, null, 'MJ39CWZ59-CINZA-CLARO-XG', 'Sem nome no Bling', 'sem nome', 29.9, 1, 'A', 'V']);

echo "produto_nome_parece_principal() (inc/util.php) — mesma regra do \$FILTRO_INDICE de api/produtos.php\n";
check('nome normal -> true', produto_nome_parece_principal('Camiseta Emaús'), true);
check('vazio -> false', produto_nome_parece_principal(''), false);
check('null -> false', produto_nome_parece_principal(null), false);
check('"(sem nome)" -> false', produto_nome_parece_principal('(sem nome)'), false);
check('"Tamanho: G" -> false', produto_nome_parece_principal('Tamanho: G'), false);
check('"teste" sozinho -> false', produto_nome_parece_principal('teste'), false);
check('"Produto Teste" (palavra inteira) -> false', produto_nome_parece_principal('Produto Teste'), false);
check('"Testemunha do Evangelho" (não é a palavra "teste") -> true', produto_nome_parece_principal('Testemunha do Evangelho'), true);

$r = produtos_alinhamento_resolver($app, $cdb);

echo "\nprodutos_alinhamento_resolver()\n";
check('ok', $r['ok'], true);
check('CAM-100-P (tamanho alinhado) entra em skus', in_array('CAM-100-P', $r['skus'], true), true);
check('CAM-100-M (só no Bling) NÃO entra em skus', in_array('CAM-100-M', $r['skus'], true), false);
check('CAM-100-XG (só na LI) NÃO entra em skus', in_array('CAM-100-XG', $r['skus'], true), false);
check('CAM-100-G (excluído \'E\' no Bling) NÃO entra em skus, mesmo existindo na LI', in_array('CAM-100-G', $r['skus'], true), false);
check('caixa diferente (D8XPC69AD-G x d8xpc69ad-g) BATE — entra em skus', in_array('D8XPC69AD-G', $r['skus'], true), true);
check('produto pai 100 tem 1 tamanho alinhado -> entra em pais', in_array(100, $r['pais'], true), true);
check('produto caixa-diferente (id 110, sem variação) entra em pais', in_array(110, $r['pais'], true), true);
check('produto sem variação ALINHADO (120) entra em pais', in_array(120, $r['pais'], true), true);
check('produto sem variação DESALINHADO (130, só Bling) NÃO entra em pais', in_array(130, $r['pais'], true), false);
check('pai 100% desalinhado (140) NÃO entra em pais (nenhum filho bate)', in_array(140, $r['pais'], true), false);
check('pai 150: tamanho INATIVO (\'I\') no Bling CONTINUA contando como existente -> entra em pais', in_array(150, $r['pais'], true), true);
check('CAM-150-P (via situação I) entra em skus', in_array('CAM-150-P', $r['skus'], true), true);
check('ARMADILHA: a variação solta (901, pai_id NULL) NÃO vira "produto sem variação" -> id 901 NUNCA em pais', in_array(901, $r['pais'], true), false);
check('mas o SKU dela (CAM-SOLTA-G) ainda entra em skus (ela está alinhada, só não vira produto)', in_array('CAM-SOLTA-G', $r['skus'], true), true);
check('a base da variação solta (900, CAM-SOLTA, sem par no Bling) também NÃO entra em pais', in_array(900, $r['pais'], true), false);
check('pai 200: código da RAIZ não bate, mas o do FILHO sim -> grupo alinhado mesmo assim', in_array(200, $r['pais'], true), true);
check('conserto do Planejador: linha "(sem nome)" com sufixo estranho NÃO conta como produto, mesmo alinhada no Bling', in_array(500, $r['pais'], true), false);
check('mas o sku dela ainda entra em skus (está alinhada — só não vira produto)', in_array('MJ39CWZ59-CINZA-CLARO-XG', $r['skus'], true), true);

echo "\nocultos: 'tamanhos' NUNCA conta raiz nem variação solta; separado por ativo do GRUPO (conserto do Planejador, 25/09)\n";
// Grupos ocultos (alinhados=0) entre os ATIVOS: 900 (CAM-SOLTA, sem par no Bling) e 170
// (CAM-170, sem par no Bling) — 2 produtos, 1 tamanho cada (a própria linha).
// Tamanhos ocultos DENTRO de grupo visível: só o pai 100 (CAM-100-XG não bate) = 1.
// O pai 200 e o 150 e o 110/120 não somam nada (ou 100% alinhados, ou a raiz nunca conta).
check('ocultos.ativos.produtos = 2 (900 e 170 — os únicos produtos ATIVOS 100% desalinhados)', $r['ocultos']['ativos']['produtos'], 2);
check('ocultos.ativos.tamanhos = 3 (1 do pai 100/XG + 1 do 900 + 1 do 170) — NUNCA a raiz nem a variação solta', $r['ocultos']['ativos']['tamanhos'], 3);
check('ocultos.inativos.produtos = 1 (180, a única linha INATIVA desalinhada)', $r['ocultos']['inativos']['produtos'], 1);
check('ocultos.inativos.tamanhos = 1 (180 é o único tamanho INATIVO oculto)', $r['ocultos']['inativos']['tamanhos'], 1);
check('180 (inativa e desalinhada) NUNCA entra em pais', in_array(180, $r['pais'], true), false);
check('170 (ativa e desalinhada) também NUNCA entra em pais', in_array(170, $r['pais'], true), false);

if ($falhas) { echo "\n$falhas FALHA(S)\n"; exec('rm -rf ' . escapeshellarg($w)); exit(1); }

/* MUTAÇÃO REAL #1 (pedido do plano) — tirar o upper() reprova o caso de caixa diferente
   ('D8XPC69AD-G' no Bling x 'd8xpc69ad-g' na LI deixam de bater). */
echo "\nMutação real 1 (Plano 302): tirar o upper() (_pa_normaliza) reprova o caso de caixa diferente\n";
$incSrc = file_get_contents(__DIR__ . '/../web/inc/produtos_alinhamento.php');
$alvo1 = 'function _pa_normaliza(string $s): string {
  return strtoupper(trim($s));
}';
if (substr_count($incSrc, $alvo1) !== 1) {
  echo "  FALHA  mutação 1: não achei _pa_normaliza() pra mutar (mudou de forma?)\n";
  $falhas++;
} else {
  $mutado1 = str_replace($alvo1, 'function _pa_normaliza(string $s): string {
  return trim($s);   /* MUTAÇÃO: sem upper() */
}', $incSrc);
  $dirM1 = "$w/mutante1"; @mkdir($dirM1, 0700, true);
  file_put_contents("$dirM1/produtos_alinhamento.php", $mutado1);
  $script1 = "$dirM1/rodar.php";
  file_put_contents($script1, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require ' . var_export(__DIR__ . '/../web/inc/clientes_db.php', true) . ';
    require ' . var_export("$dirM1/produtos_alinhamento.php", true) . ';
    $r = produtos_alinhamento_resolver(db(), clientes_db());
    echo json_encode(in_array("D8XPC69AD-G", $r["skus"], true));
  ');
  $saida1 = trim((string) shell_exec('php ' . escapeshellarg($script1) . ' 2>&1'));
  check('MUTAÇÃO 1 CONFIRMADA: sem upper(), o caso de caixa diferente deixa de bater', $saida1, 'false');
}

/* MUTAÇÃO REAL #2 (pedido do plano) — tratar TODO pai_id NULL como pai (sem a proteção
   de _pa_parece_variacao_solta) reprova a variação solta: ela viraria "produto sem
   variação alinhado" com o PRÓPRIO id (901) em `pais`. */
echo "\nMutação real 2 (Plano 302): tratar pai_id NULL como pai reprova a variação solta\n";
$alvo2 = 'if (_pa_parece_variacao_solta($sku, $skusVivos)) continue;';
if (substr_count($incSrc, $alvo2) !== 1) {
  echo "  FALHA  mutação 2: não achei a proteção da variação solta pra tirar (mudou de forma?)\n";
  $falhas++;
} else {
  $mutado2 = str_replace($alvo2, '/* MUTAÇÃO: nunca protege — todo pai_id NULL childless vira "produto sem variação" */', $incSrc);
  $dirM2 = "$w/mutante2"; @mkdir($dirM2, 0700, true);
  file_put_contents("$dirM2/produtos_alinhamento.php", $mutado2);
  $script2 = "$dirM2/rodar.php";
  file_put_contents($script2, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require ' . var_export(__DIR__ . '/../web/inc/clientes_db.php', true) . ';
    require ' . var_export("$dirM2/produtos_alinhamento.php", true) . ';
    $r = produtos_alinhamento_resolver(db(), clientes_db());
    echo json_encode(in_array(901, $r["pais"], true));
  ');
  $saida2 = trim((string) shell_exec('php ' . escapeshellarg($script2) . ' 2>&1'));
  check('MUTAÇÃO 2 CONFIRMADA: sem a proteção, a variação solta (901) vaza como "produto" em pais', $saida2, 'true');
}

/* MUTAÇÃO REAL #3 (pedido do Planejador, 25/09) — voltar a contar a linha da RAIZ como
   se fosse um tamanho reprova o pai 200: o código da raiz ('CAM-200') NÃO bate no
   Bling, então a raiz entraria como +1 tamanho NÃO alinhado em ocultos.ativos.tamanhos
   (de 3 pra 4) mesmo o grupo continuando 100% visível (o filho 201 bate). */
echo "\nMutação real 3 (conserto do Planejador): voltar a contar a raiz como tamanho infla ocultos.tamanhos\n";
$incSrc = file_get_contents(__DIR__ . '/../web/inc/produtos_alinhamento.php');
$alvo3 = "if (!isset(\$grupos[\$id])) \$grupos[\$id] = ['ativo' => \$ativoPorId[\$id] ?? false, 'total' => 0, 'alinhados' => 0];
      \$grupos[\$id]['ativo'] = \$ativoPorId[\$id];
      continue;";
if (substr_count($incSrc, $alvo3) !== 1) {
  echo "  FALHA  mutação 3: não achei o trecho da raiz-com-filhos pra mutar (mudou de forma?)\n";
  $falhas++;
} else {
  $mutado3 = str_replace($alvo3, "if (!isset(\$grupos[\$id])) \$grupos[\$id] = ['ativo' => \$ativoPorId[\$id] ?? false, 'total' => 0, 'alinhados' => 0];
      \$grupos[\$id]['ativo'] = \$ativoPorId[\$id];
      \$grupos[\$id]['total']++;   /* MUTAÇÃO — volta a contar a RAIZ como tamanho */
      if (\$alinhado) \$grupos[\$id]['alinhados']++;
      continue;", $incSrc);
  if ($mutado3 === $incSrc) { echo "  FALHA  mutação 3: substituição não fez efeito\n"; $falhas++; }
  else {
    $dirM3 = "$w/mutante3"; @mkdir($dirM3, 0700, true);
    file_put_contents("$dirM3/produtos_alinhamento.php", $mutado3);
    $script3 = "$dirM3/rodar.php";
    file_put_contents($script3, '<?php
      putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
      require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
      require ' . var_export(__DIR__ . '/../web/inc/clientes_db.php', true) . ';
      require ' . var_export("$dirM3/produtos_alinhamento.php", true) . ';
      $r = produtos_alinhamento_resolver(db(), clientes_db());
      echo json_encode($r["ocultos"]["ativos"]["tamanhos"]);
    ');
    $saida3 = trim((string) shell_exec('php ' . escapeshellarg($script3) . ' 2>&1'));
    check('MUTAÇÃO 3 CONFIRMADA: contando a raiz, ocultos.ativos.tamanhos infla de 3 pra 4', $saida3, '4');
  }
}

/* MUTAÇÃO REAL #4 (pedido do Planejador, 25/09, 2ª correção) — tirar o critério de nome
   (produto_nome_parece_principal) reprova a linha "(sem nome)" com sufixo estranho: ela
   voltaria a virar "produto sem variação" (id 500 apareceria em pais). */
echo "\nMutação real 4 (conserto do Planejador): tirar o critério de nome deixa \"(sem nome)\" virar produto\n";
$alvo4 = "if (!produto_nome_parece_principal(\$r['nome'] ?? null)) continue;\n    if (_pa_parece_variacao_solta(\$sku, \$skusVivos)) continue;";
if (substr_count($incSrc, $alvo4) !== 1) {
  echo "  FALHA  mutação 4: não achei o critério de nome pra tirar (mudou de forma?)\n";
  $falhas++;
} else {
  $mutado4 = str_replace($alvo4, "/* MUTAÇÃO: sem o critério de nome */\n    if (_pa_parece_variacao_solta(\$sku, \$skusVivos)) continue;", $incSrc);
  $dirM4 = "$w/mutante4"; @mkdir($dirM4, 0700, true);
  file_put_contents("$dirM4/produtos_alinhamento.php", $mutado4);
  $script4 = "$dirM4/rodar.php";
  file_put_contents($script4, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require ' . var_export(__DIR__ . '/../web/inc/clientes_db.php', true) . ';
    require ' . var_export("$dirM4/produtos_alinhamento.php", true) . ';
    $r = produtos_alinhamento_resolver(db(), clientes_db());
    echo json_encode(in_array(500, $r["pais"], true));
  ');
  $saida4 = trim((string) shell_exec('php ' . escapeshellarg($script4) . ' 2>&1'));
  check('MUTAÇÃO 4 CONFIRMADA: sem o critério de nome, "(sem nome)" vira produto (id 500 vaza em pais)', $saida4, 'true');
}

exec('rm -rf ' . escapeshellarg($w));
echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
