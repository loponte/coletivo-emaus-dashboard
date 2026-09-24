<?php
/* Plano 300 — preço do SITE (LI) + de BALCÃO (Bling), por SKU de variação.

   Testa DUAS funções puras de inc/bling_client.php, sem servidor HTTP, com o Bling
   FALSO via $GLOBALS['BLING_GET_STUB']:

   · produtos_preco_resolver() — RESUMO/LISTA (muitos produtos): espelhos locais
     (clientes.sqlite.produtos pro site, bling_produtos pro balcão), SEM alerta de
     divergência (correção do Planejador, 24/09: o Webhook Produtos da LI nunca
     entregou nada em produção — quem mantém o catálogo é o seed DIÁRIO; comparar dois
     preços que podem estar até 1 dia desencontrados dava alarme FALSO). Em troca, cada
     lado devolve `*_atualizado_em` — o frescor, pro FrontEnd mostrar em vez de fingir.

   · produtos_preco_balcao_ao_vivo() — FICHA ABERTA: 1 GET agregado ao Bling, SEM
     passar pelo espelho — o site ao vivo é responsabilidade do FRONT (loja_proxy com
     TTL curto, ver deploy/test-loja-proxy-cache.sh).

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

// Fixture do espelho do Bling (balcão): SKU-IGUAL (com o par no site), SKU-DIVERGE
// (preços bem diferentes — mas o RESUMO não compara mais, ver acima), SKU-FALTA-NO-
// ESPELHO (paga 1 GET), SKU-SO-SITE (não existe no Bling em lugar nenhum).
$ins = $pdo->prepare('INSERT INTO bling_produtos (id, id_pai, codigo, nome, busca, preco, estoque, situacao, formato, atualizado_em) VALUES (?,?,?,?,?,?,?,?,?,?)');
$ins->execute([100, null, 'SKU-IGUAL', 'Camiseta P', 'camiseta p', 79.90, 5, 'A', 'V', '2026-09-20T10:00:00Z']);
$ins->execute([200, null, 'SKU-DIVERGE', 'Camiseta M', 'camiseta m', 84.90, 3, 'A', 'V', '2026-09-21T11:00:00Z']);

// Fixture do site (LI, via clientes.sqlite.produtos — o retrato que o seed diário mantém).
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

echo "== produtos_preco_resolver() — RESUMO/LISTA (espelhos, sem diverge, com frescor) ==\n";
$chamadasProdutos = 0;
$GLOBALS['BLING_GET_STUB'] = function (string $path, array $params) use (&$chamadasProdutos) {
  if ($path === '/produtos') {
    $chamadasProdutos++;
    // SKU-SO-SITE e SKU-INEXISTENTE TAMBÉM não estão no espelho — "faltando" é todo
    // mundo sem par no espelho, não só quem tem preço no Bling de verdade.
    check('GET /produtos pede todo mundo que falta no espelho', $params['codigos'] ?? null,
      ['SKU-FALTA-NO-ESPELHO', 'SKU-SO-SITE', 'SKU-INEXISTENTE']);
    return [['id' => 400, 'codigo' => 'SKU-FALTA-NO-ESPELHO', 'preco' => 59.90]];
  }
  return null;
};

$codigos = ['SKU-IGUAL', 'SKU-DIVERGE', 'SKU-FALTA-NO-ESPELHO', 'SKU-SO-SITE', 'SKU-INEXISTENTE'];
$r1 = produtos_preco_resolver($pdo, $cdb, $codigos);
check('ok', $r1['ok'], true);
check('nenhum item tem a chave `diverge` (removida — Planejador, 24/09)',
  array_reduce($r1['precos'], fn($carry, $it) => $carry || array_key_exists('diverge', $it), false), false);
check('SKU-IGUAL: site + balcão + frescor dos dois', $r1['precos']['SKU-IGUAL'],
  ['site_cheio' => 79.9, 'site_promocional' => null, 'site_atualizado_em' => $r1['precos']['SKU-IGUAL']['site_atualizado_em'],
   'balcao' => 79.9, 'balcao_atualizado_em' => '2026-09-20T10:00:00Z']);
check('SKU-IGUAL: site_atualizado_em é um timestamp de verdade (não null)', $r1['precos']['SKU-IGUAL']['site_atualizado_em'] !== null, true);
check('SKU-DIVERGE: preços bem diferentes SAEM como estão (o resumo não julga mais)',
  [$r1['precos']['SKU-DIVERGE']['site_cheio'], $r1['precos']['SKU-DIVERGE']['balcao']], [79.9, 84.9]);
check('SKU-FALTA-NO-ESPELHO: balcão por 1 GET, frescor = agora (ISO, termina em Z)',
  (bool) preg_match('/T\d{2}:\d{2}:\d{2}Z$/', (string) $r1['precos']['SKU-FALTA-NO-ESPELHO']['balcao_atualizado_em']), true);
check('SKU-FALTA-NO-ESPELHO: sem site (não está no clientes.sqlite)', $r1['precos']['SKU-FALTA-NO-ESPELHO']['site_cheio'], null);
check('SKU-SO-SITE: site presente, sem balcão em lugar nenhum', $r1['precos']['SKU-SO-SITE'],
  ['site_cheio' => 49.9, 'site_promocional' => null, 'site_atualizado_em' => $r1['precos']['SKU-SO-SITE']['site_atualizado_em'],
   'balcao' => null, 'balcao_atualizado_em' => null]);
check('SKU-INEXISTENTE: nem site nem balcão -> tudo null, nunca erro', $r1['precos']['SKU-INEXISTENTE'],
  ['site_cheio' => null, 'site_promocional' => null, 'site_atualizado_em' => null, 'balcao' => null, 'balcao_atualizado_em' => null]);
check('1 chamada a /produtos (só o que faltava no espelho)', $chamadasProdutos, 1);

echo "\nSem \$cdb (clientes.sqlite ainda não publicado): site fica null pra todo mundo, balcão segue normal\n";
$r2 = produtos_preco_resolver($pdo, null, ['SKU-IGUAL']);
check('site null sem \$cdb', $r2['precos']['SKU-IGUAL']['site_cheio'], null);
check('balcão continua vindo do espelho', $r2['precos']['SKU-IGUAL']['balcao'], 79.9);

echo "\nBling fora do ar (stub devolve null): nunca lança, balcão fica null pro que dependia do GET\n";
$GLOBALS['BLING_GET_STUB'] = fn() => null;
$r3 = produtos_preco_resolver($pdo, $cdb, ['SKU-OUTRO-SEM-ESPELHO']);
check('sem espelho e Bling fora do ar -> balcão null', $r3['precos']['SKU-OUTRO-SEM-ESPELHO']['balcao'], null);
check('ok mesmo sem Bling', $r3['ok'], true);

echo "\n== produtos_preco_balcao_ao_vivo() — FICHA ABERTA (sempre 1 GET, ignora o espelho) ==\n";
$chamadasAoVivo = 0;
$GLOBALS['BLING_GET_STUB'] = function (string $path, array $params) use (&$chamadasAoVivo) {
  if ($path === '/produtos') {
    $chamadasAoVivo++;
    // Pede TODOS os códigos, mesmo o SKU-IGUAL que JÁ está no espelho (79.90) — é o
    // ponto do "ao vivo": o espelho pode estar velho, então NUNCA é consultado aqui.
    check('ao vivo: pede TODOS os códigos, inclusive o que está no espelho', $params['codigos'] ?? null,
      ['SKU-IGUAL', 'SKU-SEM-PAR']);
    return [['id' => 100, 'codigo' => 'SKU-IGUAL', 'preco' => 91.50]];   // valor NOVO, != 79.90 do espelho
  }
  return null;
};
$r4 = produtos_preco_balcao_ao_vivo(['SKU-IGUAL', 'SKU-SEM-PAR']);
check('ok', $r4['ok'], true);
check('ao vivo: devolve o preço FRESCO (91.50), não o velho do espelho (79.90)', $r4['precos']['SKU-IGUAL'], 91.5);
check('ao vivo: sem par no Bling -> null', $r4['precos']['SKU-SEM-PAR'], null);
check('1 GET agregado (não 1 por código)', $chamadasAoVivo, 1);

/* MUTAÇÃO REAL (não simulada) — a raiz do que o Planejador corrigiu: fazer
   produtos_preco_balcao_ao_vivo() checar o espelho ANTES do GET (copiando o padrão do
   RESUMO) faria a ficha aberta voltar a mostrar o preço VELHO logo depois de uma
   edição — exatamente o alarme falso que motivou a separação das duas funções. Muta
   pra usar o espelho primeiro (só chama o Bling se faltar) e prova que o SKU-IGUAL
   passaria a sair com 79.90 (o valor velho do espelho) em vez de 91.50 (o fresco). */
echo "\nMutação real: fazer o balcão AO VIVO consultar o espelho primeiro volta a mostrar o preço VELHO\n";
$clienteSrc = file_get_contents(__DIR__ . '/../web/inc/bling_client.php');
$alvo = 'function produtos_preco_balcao_ao_vivo(array $codigos): array {
  $porCodigo = bling_produtos_por_codigos($codigos);
  $out = [];
  foreach ($codigos as $codigoOriginal) {
    $info = $porCodigo[strtoupper($codigoOriginal)] ?? null;
    $out[$codigoOriginal] = ($info && isset($info[\'preco\']) && $info[\'preco\'] !== null) ? (float) $info[\'preco\'] : null;
  }
  return [\'ok\' => true, \'precos\' => $out];
}';
if (substr_count($clienteSrc, $alvo) !== 1) {
  echo "  FALHA  mutação: não achei produtos_preco_balcao_ao_vivo() pra mutar (o código mudou de forma?)\n";
  $falhas++;
} else {
  $mutado = 'function produtos_preco_balcao_ao_vivo(array $codigos): array {
  /* MUTAÇÃO — volta a consultar o espelho primeiro, o defeito que motivou a separação. */
  $pdoMut = db();
  $ph = implode(\',\', array_fill(0, count($codigos), \'?\'));
  $st = $pdoMut->prepare("SELECT codigo, preco FROM bling_produtos WHERE codigo IN ($ph) COLLATE NOCASE");
  $st->execute($codigos);
  $out = [];
  foreach ($st->fetchAll() as $r) $out[strtoupper((string) $r[\'codigo\'])] = $r[\'preco\'] !== null ? (float) $r[\'preco\'] : null;
  foreach ($codigos as $c) if (!array_key_exists(strtoupper($c), $out)) $out[strtoupper($c)] = null;
  $final = [];
  foreach ($codigos as $c) $final[$c] = $out[strtoupper($c)] ?? null;
  return [\'ok\' => true, \'precos\' => $final];
}';
  $clienteMutado = str_replace($alvo, $mutado, $clienteSrc);
  $dirMutante = "$w/mutante"; @mkdir($dirMutante, 0700, true);
  file_put_contents("$dirMutante/bling_client.php", $clienteMutado);
  $scriptMutante = "$dirMutante/rodar.php";
  file_put_contents($scriptMutante, '<?php
    putenv(' . var_export('PAINEL_CONFIG=' . "$w/painel-config.php", true) . ');
    require ' . var_export(__DIR__ . '/../web/inc/bootstrap.php', true) . ';
    require ' . var_export("$dirMutante/bling_client.php", true) . ';
    echo json_encode(produtos_preco_balcao_ao_vivo(["SKU-IGUAL"])["precos"]["SKU-IGUAL"]);
  ');
  $saida = trim((string) shell_exec('php ' . escapeshellarg($scriptMutante) . ' 2>&1'));
  check('MUTAÇÃO CONFIRMADA: com o espelho no meio, a ficha volta a mostrar o preço VELHO (79.9, não 91.5)', $saida, '79.9');
}

exec('rm -rf ' . escapeshellarg($w));
echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
