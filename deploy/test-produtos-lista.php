<?php
/* Plano 304 (Parte A) — testa produtos_lista_montar() (inc/produtos_lista.php) direto —
   função pura (recebe os dois PDO), sem servidor HTTP. Mesmo harness de
   deploy/test-produtos-alinhamento.php.

   Fixture cobre (pedido do plano):
     · linha 'ok'       — raiz do Bling 100% alinhada na LI (raiz 200/201);
     · linha 'parcial'  — raiz do Bling com 1 tamanho alinhado e 1 não (raiz 100/101/102,
       102 nunca existiu na LI);
     · linha 'so_bling' — raiz do Bling sem NENHUM par na LI, ativa (300) e inativa (310,
       prova que 'ativo' cai pra situação do Bling quando não há match na LI);
     · linha 'so_li'    — pai da LI sem NENHUM par no Bling, ativo (400) e inativo (410);
     · ARMADILHA (mesma do Plano 302): variação solta pai_id NULL (901, sufixo "-G" cuja
       base 900 existe como outro produto vivo) NUNCA vira linha própria — só a base (900)
       aparece, como so_li;
     · nome ruim ("(sem nome)", 500) NUNCA vira linha, mesmo sem conflito de sufixo;
     · todos os filtros (todos/ativos/inativos/sem_estoque/desalinhados);
     · ordem padrão (recente, id decrescente) e cada `ordem` (nome/estoque/preco/ativo);
     · busca por nome/sku;
     · paginação no servidor com total.

   Rodar: php deploy/test-produtos-lista.php */
declare(strict_types=1);

$w = sys_get_temp_dir() . '/produtos-lista-' . getmypid();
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
require_once __DIR__ . '/../web/inc/produtos_lista.php';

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
// raiz 100: PARCIAL — 101 (P) tem par na LI, 102 (M) nunca existiu na LI.
$insBling->execute([100, null, 'CAM-100', 'Camiseta 100', 'camiseta 100', null, null, 'A', 'V']);
$insBling->execute([101, 100, 'CAM-100-P', 'Camiseta 100 P', 'camiseta 100 p', 50.0, 5, 'A', 'V']);
$insBling->execute([102, 100, 'CAM-100-M', 'Camiseta 100 M', 'camiseta 100 m', 90.0, 3, 'A', 'V']);
// raiz 200: OK — 100% alinhada.
$insBling->execute([200, null, 'CAM-200-OK', 'Camiseta 200 OK', 'camiseta 200 ok', null, null, 'A', 'V']);
$insBling->execute([201, 200, 'CAM-200-OK-P', 'Camiseta 200 OK P', 'camiseta 200 ok p', 120.0, 10, 'A', 'V']);
// raiz 300: SO_BLING, ATIVA, simples (sem filho) — nenhum par na LI.
$insBling->execute([300, null, 'CAM-300-SOBLING', 'Bone So Bling', 'bone so bling', 200.0, 0, 'A', '']);
// raiz 310: SO_BLING, INATIVA ('I'), simples — prova que ativo cai pra situação do Bling.
$insBling->execute([310, null, 'CAM-310-SOBLING-I', 'Bone Inativo So Bling', 'bone inativo so bling', 40.0, 5, 'I', '']);
// raiz 901: standalone que casa com a variação solta da LI (mesmo sku) — a raiz do Bling
// SEMPRE vira linha própria (alinhamento 'ok', pois o sku bate); prova que é a linha LI
// (com o id 901 da variação solta) que NUNCA aparece, não a linha do Bling.
$insBling->execute([901, null, 'CAM-SOLTA-G', 'Camiseta Solta G (Bling)', 'camiseta solta g', 60.0, 2, 'A', 'V']);
// raiz 500: bate no Bling (sku igual), mas o nome dela NA LI é lixo ("(sem nome)") — a
// raiz do Bling AINDA vira linha própria (alinhamento 'ok'); é a linha de ORIGEM LI (com
// o id 500) que nunca aparece — a trava de nome só protege o lado LI, não esconde a raiz.
$insBling->execute([500, null, 'MJ-SEMNOME-XG', 'Sem nome no Bling', 'sem nome', 45.0, 1, 'A', 'V']);

// ---------------- LI (clientes.sqlite.produtos) ----------------
$prodLi = function (array $over = []): array {
  return $over + ['ativo' => true, 'removido' => false, 'data_modificacao' => '2026-01-01T00:00:00.000Z'];
};
clientes_db_upsert_webhook_produto($cdb, [
  $prodLi(['id' => 100, 'pai' => null, 'nome' => 'Camiseta 100', 'sku' => 'CAM-100']),
  $prodLi(['id' => 101, 'pai' => 100, 'nome' => 'Camiseta 100 P', 'sku' => 'CAM-100-P']),   // alinhado (102 NÃO existe na LI)
  $prodLi(['id' => 200, 'pai' => null, 'nome' => 'Camiseta 200 OK', 'sku' => 'CAM-200-OK']),
  $prodLi(['id' => 201, 'pai' => 200, 'nome' => 'Camiseta 200 OK P', 'sku' => 'CAM-200-OK-P']),   // alinhado, 100%
  // 400/410: SO_LI — sem NENHUM par no Bling.
  $prodLi(['id' => 400, 'pai' => null, 'nome' => 'Zeta Produto So LI', 'sku' => 'CAM-400-SOLI', 'preco_cheio' => 80.0]),
  $prodLi(['id' => 410, 'pai' => null, 'nome' => 'Zeta Produto Inativo So LI', 'sku' => 'CAM-410-SOLI', 'preco_cheio' => 30.0, 'ativo' => false]),
  // 900/901: a ARMADILHA (mesma do Plano 302) — 901 é variação SOLTA (pai_id NULL, sem
  // filho, sufixo "-G" cuja base 900 existe) e NUNCA pode virar linha com o próprio id;
  // só a base (900, sem sufixo reconhecido) vira produto so_li.
  $prodLi(['id' => 900, 'pai' => null, 'nome' => 'Camiseta Solta (base)', 'sku' => 'CAM-SOLTA', 'preco_cheio' => 60.0]),
  $prodLi(['id' => 901, 'pai' => null, 'nome' => 'Camiseta Solta G (variação, pai_id NULL)', 'sku' => 'CAM-SOLTA-G']),
  // 500: nome "(sem nome)" — mesmo o sku batendo no Bling (raiz 500 acima), não pode virar linha.
  $prodLi(['id' => 500, 'pai' => null, 'nome' => '(sem nome)', 'sku' => 'MJ-SEMNOME-XG']),
]);

// ---------------- chamada base (todos, sem paginação, ordem padrão) ----------------
$rTodos = produtos_lista_montar($app, $cdb, ['por_pagina' => 100]);

echo "produtos_lista_montar() — união e alinhamento\n";
check('ok', $rTodos['ok'], true);
check('total = 9 (100 parcial, 200/500/901 ok, 300/310 so_bling, 400/410/900 so_li)', $rTodos['total'], 9);

function acha(array $produtos, ?int $idLi, ?int $idBling): ?array {
  foreach ($produtos as $p) if ($p['id_li'] === $idLi && $p['id_bling'] === $idBling) return $p;
  return null;
}

$p100 = acha($rTodos['produtos'], null, 100);
check('raiz 100 vira linha (id_bling=100)', $p100 !== null, true);
check('raiz 100: alinhamento = parcial (101 bate, 102 não)', $p100['alinhamento'] ?? null, 'parcial');
check('raiz 100: variacoes = 2', $p100['variacoes'] ?? null, 2);
check('raiz 100: preco_min/max = 50/90 (das variações do Bling)', [$p100['preco_min'] ?? null, $p100['preco_max'] ?? null], [50.0, 90.0]);
check('raiz 100: estoque = 8 (5+3)', $p100['estoque'] ?? null, 8.0);
check('raiz 100: ativo = true (pai 100 na LI é ativo)', $p100['ativo'] ?? null, true);

$p200 = acha($rTodos['produtos'], null, 200);
check('raiz 200: alinhamento = ok (100% alinhada)', $p200['alinhamento'] ?? null, 'ok');

$p300 = acha($rTodos['produtos'], null, 300);
check('raiz 300 (simples, sem par na LI): alinhamento = so_bling', $p300['alinhamento'] ?? null, 'so_bling');
check('raiz 300: variacoes = 0 (simples)', $p300['variacoes'] ?? null, 0);
check('raiz 300: ativo = true (cai pra situação A do Bling, sem match na LI)', $p300['ativo'] ?? null, true);
check('raiz 300: estoque = 0', $p300['estoque'] ?? null, 0.0);

$p310 = acha($rTodos['produtos'], null, 310);
check('raiz 310: ativo = false (cai pra situação I do Bling, sem match na LI)', $p310['ativo'] ?? null, false);

$p400 = acha($rTodos['produtos'], 400, null);
check('pai 400 (LI, sem par no Bling): alinhamento = so_li', $p400['alinhamento'] ?? null, 'so_li');
check('pai 400: estoque = null (sem dado do Bling)', $p400['estoque'] ?? null, null);

$p900 = acha($rTodos['produtos'], 900, null);
check('900 (base da variação solta, sem par no Bling): vira linha so_li', $p900 !== null, true);
check('ARMADILHA: a variação solta NUNCA vira linha de ORIGEM LI (id_li=901)', acha($rTodos['produtos'], 901, null) === null, true);
check('a raiz do Bling 901 (mesmo sku da variação solta) vira linha normalmente, alinhamento ok', acha($rTodos['produtos'], null, 901)['alinhamento'] ?? null, 'ok');
check('"(sem nome)" NUNCA vira linha de ORIGEM LI (id_li=500)', acha($rTodos['produtos'], 500, null) === null, true);
check('a raiz do Bling 500 (mesmo sku do "(sem nome)" na LI) vira linha normalmente, alinhamento ok', acha($rTodos['produtos'], null, 500)['alinhamento'] ?? null, 'ok');

echo "\nfiltros\n";
$rAtivos = produtos_lista_montar($app, $cdb, ['filtro' => 'ativos', 'por_pagina' => 100]);
check('filtro=ativos -> 7 (100,200,300,500,901,400,900 — 500/901 do Bling casam com pai ativo por padrão na LI)', $rAtivos['total'], 7);
$rInativos = produtos_lista_montar($app, $cdb, ['filtro' => 'inativos', 'por_pagina' => 100]);
check('filtro=inativos -> 2 (310,410)', $rInativos['total'], 2);
$rSemEstoque = produtos_lista_montar($app, $cdb, ['filtro' => 'sem_estoque', 'por_pagina' => 100]);
check('filtro=sem_estoque -> 1 (só 300, estoque=0; so_li com estoque null NÃO conta)', $rSemEstoque['total'], 1);
check('filtro=sem_estoque: a linha é a 300', acha($rSemEstoque['produtos'], null, 300) !== null, true);
$rDesalinhados = produtos_lista_montar($app, $cdb, ['filtro' => 'desalinhados', 'por_pagina' => 100]);
check('filtro=desalinhados -> 6 (tudo menos 200/500/901, que são ok)', $rDesalinhados['total'], 6);
check('filtro=desalinhados: 200 (ok) fica de fora', acha($rDesalinhados['produtos'], null, 200) === null, true);
$rTodosFiltro = produtos_lista_montar($app, $cdb, ['filtro' => 'algumacoisaqueninguempediu', 'por_pagina' => 100]);
check('filtro desconhecido cai em todos -> 9', $rTodosFiltro['total'], 9);

echo "\nordem\n";
check('ordem padrão (recente, desc): 1a linha é a de maior id entre as 9 (raiz Bling 901)', $rTodos['produtos'][0]['id_bling'] ?? null, 901);
$rNome = produtos_lista_montar($app, $cdb, ['ordem' => 'nome', 'por_pagina' => 100]);
check('ordem=nome (asc): 1a linha é "Bone Inativo So Bling" (310)', $rNome['produtos'][0]['id_bling'] ?? null, 310);
$rPreco = produtos_lista_montar($app, $cdb, ['ordem' => 'preco', 'por_pagina' => 100]);
check('ordem=preco (asc): 1a linha é 410 (preco_min=30, o menor)', $rPreco['produtos'][0]['id_li'] ?? null, 410);
$rEstoqueDesc = produtos_lista_montar($app, $cdb, ['ordem' => 'estoque', 'dir' => 'desc', 'por_pagina' => 100]);
check('ordem=estoque desc: 1a linha é 200 (estoque=10, o maior)', $rEstoqueDesc['produtos'][0]['id_bling'] ?? null, 200);
$rAtivoDesc = produtos_lista_montar($app, $cdb, ['ordem' => 'ativo', 'dir' => 'desc', 'por_pagina' => 100]);
$ativosNoTopo = array_slice(array_column($rAtivoDesc['produtos'], 'ativo'), 0, 7);
check('ordem=ativo desc: os 7 ativos vêm antes dos 2 inativos', $ativosNoTopo, [true, true, true, true, true, true, true]);

echo "\nbusca (q)\n";
$rBusca = produtos_lista_montar($app, $cdb, ['q' => 'Camiseta Solta (base)', 'por_pagina' => 100]);
check('q pelo nome exato acha só o produto 900 (não bate no nome da raiz 901, que é "...G (Bling)")', $rBusca['total'], 1);
check('q=nome exato: é o id 900', acha($rBusca['produtos'], 900, null) !== null, true);
$rBuscaSku = produtos_lista_montar($app, $cdb, ['q' => 'CAM-200-OK', 'por_pagina' => 100]);
check('q pelo SKU acha a raiz 200', acha($rBuscaSku['produtos'], null, 200) !== null, true);

echo "\npaginação (total no servidor)\n";
$pg1 = produtos_lista_montar($app, $cdb, ['por_pagina' => 4, 'pagina' => 1]);
$pg2 = produtos_lista_montar($app, $cdb, ['por_pagina' => 4, 'pagina' => 2]);
$pg3 = produtos_lista_montar($app, $cdb, ['por_pagina' => 4, 'pagina' => 3]);
check('total sempre 9, independente da página', [$pg1['total'], $pg2['total'], $pg3['total']], [9, 9, 9]);
check('página 1: 4 linhas', count($pg1['produtos']), 4);
check('página 2: 4 linhas', count($pg2['produtos']), 4);
check('página 3: 1 linha (resto)', count($pg3['produtos']), 1);
check('página 1 e 2 não repetem linha (recente decrescente contínuo)', $pg1['produtos'][3]['recente'] > $pg2['produtos'][0]['recente'], true);

if ($falhas) { echo "\n$falhas FALHA(S)\n"; exec('rm -rf ' . escapeshellarg($w)); exit(1); }

/* MUTAÇÃO REAL 1 (pedido do plano) — ordem padrão por NOME em vez de recente: o fallback
   do campo de ordenação (quando `ordem` não é um dos explícitos nome/estoque/preco/ativo)
   vira 'nome' — a 1a linha deixa de ser a de maior id (900) e passa a ser a alfabeticamente
   primeira ("Bone Inativo So Bling", 310). */
echo "\nMutação real 1 (Plano 304): ordem padrão vira NOME em vez de recente\n";
$incSrc = file_get_contents(__DIR__ . '/../web/inc/produtos_lista.php');
$alvo1 = "\$campo = in_array(\$ordem, PRODUTOS_LISTA_ORDENS, true) ? \$ordem : 'recente';";
if (substr_count($incSrc, $alvo1) !== 1) {
  echo "  FALHA  mutação 1: não achei o fallback de ordem pra mutar (mudou de forma?)\n";
  $falhas++;
} else {
  $mutado1 = str_replace($alvo1, "\$campo = in_array(\$ordem, PRODUTOS_LISTA_ORDENS, true) ? \$ordem : 'nome';   /* MUTAÇÃO */", $incSrc);
  $dirM1 = "$w/mutante1"; @mkdir($dirM1, 0700, true);
  file_put_contents("$dirM1/produtos_lista.php", $mutado1);
  $script1 = "$dirM1/rodar.php";
  file_put_contents($script1, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require_once ' . var_export(__DIR__ . '/../web/inc/clientes_db.php', true) . ';
    require_once ' . var_export(__DIR__ . '/../web/inc/produtos_alinhamento.php', true) . ';
    require_once ' . var_export("$dirM1/produtos_lista.php", true) . ';
    $r = produtos_lista_montar(db(), clientes_db(), ["por_pagina" => 100]);
    echo json_encode($r["produtos"][0]["nome"] ?? null);
  ');
  $saida1 = trim((string) shell_exec('php ' . escapeshellarg($script1) . ' 2>&1'));
  // MUTAÇÃO troca só o CAMPO (pra "nome"), não o `dir` — que continua "desc" (herdado do
  // default de "recente"), então a ordem vira NOME DESCENDENTE: a 1a linha passa a ser a
  // alfabeticamente ÚLTIMA ("Zeta Produto So LI", 400), nunca mais a de maior id (901).
  check('MUTAÇÃO 1 CONFIRMADA: sem o padrão "recente", a 1a linha muda (nome descendente, não mais id)', $saida1, '"Zeta Produto So LI"');
}

/* MUTAÇÃO REAL 2 (pedido do plano) — filtro=ativos IGNORADO (sempre devolve true): a
   contagem de filtro=ativos deixa de ser 5 e passa a ser 7 (todo mundo). */
echo "\nMutação real 2 (Plano 304): filtro de ativos ignorado (sempre passa)\n";
$alvo2 = "case 'ativos': return \$l['ativo'] === true;";
if (substr_count($incSrc, $alvo2) !== 1) {
  echo "  FALHA  mutação 2: não achei o case 'ativos' pra mutar (mudou de forma?)\n";
  $falhas++;
} else {
  $mutado2 = str_replace($alvo2, "case 'ativos': return true;   /* MUTAÇÃO — ignora o filtro */", $incSrc);
  $dirM2 = "$w/mutante2"; @mkdir($dirM2, 0700, true);
  file_put_contents("$dirM2/produtos_lista.php", $mutado2);
  $script2 = "$dirM2/rodar.php";
  file_put_contents($script2, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require_once ' . var_export(__DIR__ . '/../web/inc/clientes_db.php', true) . ';
    require_once ' . var_export(__DIR__ . '/../web/inc/produtos_alinhamento.php', true) . ';
    require_once ' . var_export("$dirM2/produtos_lista.php", true) . ';
    $r = produtos_lista_montar(db(), clientes_db(), ["filtro" => "ativos", "por_pagina" => 100]);
    echo json_encode($r["total"]);
  ');
  $saida2 = trim((string) shell_exec('php ' . escapeshellarg($script2) . ' 2>&1'));
  check('MUTAÇÃO 2 CONFIRMADA: sem o filtro, filtro=ativos devolve 9 (todo mundo) em vez de 7', $saida2, '9');
}

exec('rm -rf ' . escapeshellarg($w));
echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
