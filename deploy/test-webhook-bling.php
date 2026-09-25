<?php
/* test-webhook-bling.php — self-check do webhook do Bling (Planos 244 e 265).
   Rode: php deploy/test-webhook-bling.php   → "TODOS OS CHECKS PASSARAM", exit 0.

   O payload do webhook do Bling é MAGRO por contrato (doc v1: contato só com id, sem
   itens; deleted só {id}). Este teste prova as 4 coisas que o plano 244 mudou:
     1. o magro entra como PENDENTE (detalhe_ok=0) e a autocura o completa pelo detalhe;
     2. um `updated` magro NÃO re-vincula o pedido pra um cliente-esqueleto sem nome;
     3. quando o detalhe casa um cliente que já existia, o esqueleto órfão é apagado;
     4. `deleted` marca cancelado.
   Parte A chama as funções com um stub no lugar da rede. Parte B sobe o
   api/webhook_bling.php REAL num php -S, assina com HMAC e aponta o cliente Bling para
   um Bling FALSO (segundo php -S) — o código de produção, não uma cópia da regra.

   PROVA POR MUTAÇÃO (à mão, fora do CI) — cada uma TEM de derrubar o check citado:
    a) em clientes_db_upsert_bling_lote, apague a linha
       `if ($clienteId === null && !$completo && $clienteAntes !== null) $clienteId = $clienteAntes;`
       → "updated magro NAO re-vincula" falha.
    b) apague a chamada a _apagar_cliente_bling_orfao() → "esqueleto orfao apagado" falha.
    c) troque `MAX(detalhe_ok, excluded.detalhe_ok)` por `excluded.detalhe_ok`
       → "updated magro depois do completo mantem detalhe_ok=1" falha. */
require __DIR__ . '/../web/inc/clientes_db.php';
require __DIR__ . '/../web/inc/bling_client.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  $falhas++;
  echo "  FALHA  $nome: got=" . var_export($got, true) . " esperado=" . var_export($esperado, true) . "\n";
}
function novoPdo(): PDO {
  $pdo = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                                                  PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
  // Schema de PRODUÇÃO de antes do plano 244: sem bling_id/detalhe_ok de propósito —
  // a migração em _migrar_banco() é parte do que está em teste.
  $pdo->exec("CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT, cnpj TEXT, razao_social TEXT, telefone TEXT, cidade TEXT, estado TEXT, cep TEXT, bairro TEXT, endereco TEXT, data_nascimento TEXT, data_criacao TEXT, ativo INTEGER, situacao TEXT, origem TEXT, updated_at TEXT);
    CREATE TABLE pedidos(numero TEXT PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT, situacao TEXT, cancelado INTEGER NOT NULL DEFAULT 0, forma_pagamento TEXT, forma_envio TEXT, valor_subtotal REAL, valor_envio REAL, valor_desconto REAL, valor_total REAL, cep TEXT, cidade TEXT, estado TEXT, cupom TEXT, utm_campaign TEXT, rastreamento TEXT, origem TEXT NOT NULL DEFAULT 'seed', updated_at TEXT NOT NULL DEFAULT (datetime('now')), webhook_em TEXT, vendedor TEXT);
    CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero TEXT, sku TEXT NOT NULL, nome_produto TEXT, quantidade REAL);");
  return $pdo;
}
const ALAN = 15596367496;
$GLOBALS['CFG'] = ['BLING_VENDEDORES' => [(string)ALAN => 'Alan Vinicius Pereira Silva']];

// Payload MAGRO, exatamente o exemplo "Created/Updated" da doc v1 (20/08/2026).
function magro(int $numero, int $contatoId, int $blingId, array $over = []): array {
  return $over + ['id' => $blingId, 'data' => '2026-08-20', 'numero' => $numero, 'numeroLoja' => '',
    'total' => 796.6, 'contato' => ['id' => $contatoId], 'vendedor' => ['id' => ALAN],
    'loja' => ['id' => 203136992], 'situacao' => ['id' => 6, 'valor' => 0]];
}
// Detalhe COMPLETO (GET /pedidos/vendas/{id}) — shape real medido em 20/08/2026 no 64709.
function detalhe(int $numero, int $blingId, array $contato, array $over = []): array {
  // `+` mantém as chaves da ESQUERDA: contato/itens antes do magro, senão o {id} vence.
  return $over + ['contato' => $contato, 'itens' => [
    ['codigo' => 'BJ6Z8N2DE-M', 'descricao' => 'CAMISETA OVERSIZED JESUS IS KING (BLACK) TAMANHO:M', 'quantidade' => 1, 'valor' => 128],
    ['codigo' => 'CW56S8B65-G', 'descricao' => 'CAMISETA BRASIL PRETA TAMANHO:G', 'quantidade' => 2, 'valor' => 98],
  ]] + magro($numero, $contato['id'], $blingId);
}
$LUCAS = ['id' => 17078015146, 'nome' => 'Lucas de Oliveira Souza Favacho', 'tipoPessoa' => 'F', 'numeroDocumento' => '427.396.868-11'];
$q = fn(PDO $pdo, string $sql) => $pdo->query($sql)->fetchColumn();

echo "== A. funcoes (stub no lugar da rede) ==\n";
$pdo = novoPdo();
$chamadas = [];
$GLOBALS['BLING_GET_STUB'] = function (string $path, array $params) use (&$chamadas, $LUCAS) {
  $chamadas[] = $path . ($params ? '?' . http_build_query($params) : '');
  if ($path === 'pedidos/vendas/26653706165') return detalhe(64709, 26653706165, $LUCAS);
  if ($path === 'pedidos/vendas' && ($params['numero'] ?? 0) == 64701) return [['id' => 900]];
  if ($path === 'pedidos/vendas/900') return detalhe(64701, 900, $LUCAS);
  if ($path === 'pedidos/vendas/404404') { $GLOBALS['__bling_ultimo_status'] = 404; return null; }
  return null;   // rede fora / desconhecido
};

// ---- 1. magro entra como pendente ----------------------------------------------------
$r = clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor(magro(64709, 17078015146, 26653706165))]);
check('magro: 1 upsert, 1 cliente novo', [$r['upsert'], $r['clientes_novos']], [1, 1]);
check('magro: cliente-esqueleto sem nome', $q($pdo, "SELECT nome FROM clientes WHERE id=" . (BLING_ID_CLIENTE_OFFSET + 17078015146)), null);
check('magro: pedido pendente (detalhe_ok=0)', (int)$q($pdo, "SELECT detalhe_ok FROM pedidos WHERE numero='B64709'"), 0);
check('magro: bling_id gravado', (int)$q($pdo, "SELECT bling_id FROM pedidos WHERE numero='B64709'"), 26653706165);
check('magro: vendedor resolvido pelo mapa', $q($pdo, "SELECT vendedor FROM pedidos WHERE numero='B64709'"), 'Alan Vinicius Pereira Silva');
check('magro: sem itens', (int)$q($pdo, "SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero='B64709'"), 0);

// ---- 2. autocura completa pelo detalhe (usa bling_id, 1 GET) ---------------------------
$c = clientes_db_bling_curar_pendentes($pdo, 2);
check('autocura: curou 1, nao falhou', $c, ['curados' => 1, 'falhou' => 0]);
check('autocura: foi direto pelo bling_id', $chamadas, ['pedidos/vendas/26653706165']);
check('autocura: nome preenchido', $q($pdo, "SELECT nome FROM clientes WHERE id=" . (BLING_ID_CLIENTE_OFFSET + 17078015146)), 'Lucas de Oliveira Souza Favacho');
check('autocura: 2 itens gravados', (int)$q($pdo, "SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero='B64709'"), 2);
check('autocura: detalhe_ok=1', (int)$q($pdo, "SELECT detalhe_ok FROM pedidos WHERE numero='B64709'"), 1);
check('autocura: fila vazia -> 0 curados', clientes_db_bling_curar_pendentes($pdo, 2), ['curados' => 0, 'falhou' => 0]);
// Órfão que sobrou de antes da limpeza existir (produção tinha 3 em 21/08): a autocura varre
// mesmo com a fila vazia. Cliente com nome e sem pedido NÃO é tocado.
$pdo->exec("INSERT INTO clientes(id,origem) VALUES (" . (BLING_ID_CLIENTE_OFFSET + 31) . ",'bling');
            INSERT INTO clientes(id,nome,origem) VALUES (" . (BLING_ID_CLIENTE_OFFSET + 32) . ",'Com Nome','bling')");
clientes_db_bling_curar_pendentes($pdo, 2);
check('autocura: orfao antigo sem nome varrido', (int)$q($pdo, "SELECT COUNT(*) FROM clientes WHERE id=" . (BLING_ID_CLIENTE_OFFSET + 31)), 0);
check('autocura: cliente com nome e sem pedido fica', (int)$q($pdo, "SELECT COUNT(*) FROM clientes WHERE id=" . (BLING_ID_CLIENTE_OFFSET + 32)), 1);

// ---- 3. updated magro DEPOIS do completo: nada regride ----------------------------------
clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor(magro(64709, 17078015146, 26653706165, ['total' => 777.0]))]);
check('updated magro depois do completo mantem detalhe_ok=1', (int)$q($pdo, "SELECT detalhe_ok FROM pedidos WHERE numero='B64709'"), 1);
check('updated magro depois do completo mantem os 2 itens', (int)$q($pdo, "SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero='B64709'"), 2);
check('updated magro atualiza o que ele traz (total)', (float)$q($pdo, "SELECT valor_total FROM pedidos WHERE numero='B64709'"), 777.0);

// ---- 4. updated magro NAO re-vincula pedido casado por CPF -----------------------------
$pdo->exec("INSERT INTO clientes(id,nome,cpf,origem) VALUES (42,'Lucas da LI','427.396.868-11','seed')");
clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor(detalhe(64710, 555001, $LUCAS))]);   // backfill/detalhe
check('detalhe casa por CPF o cliente 42 da LI', (int)$q($pdo, "SELECT cliente_id FROM pedidos WHERE numero='B64710'"), 42);
clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor(magro(64710, 17078015146, 555001))]);   // updated magro
check('updated magro NAO re-vincula', (int)$q($pdo, "SELECT cliente_id FROM pedidos WHERE numero='B64710'"), 42);

// ---- 5. detalhe que casa cliente existente apaga o esqueleto orfao ----------------------
clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor(magro(64711, 777, 555002))]);
$esq = BLING_ID_CLIENTE_OFFSET + 777;
check('esqueleto 900000777 criado pelo magro', (int)$q($pdo, "SELECT COUNT(*) FROM clientes WHERE id=$esq"), 1);
clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor(detalhe(64711, 555002, ['id' => 777] + $LUCAS))]);
check('detalhe move o pedido pro cliente 42', (int)$q($pdo, "SELECT cliente_id FROM pedidos WHERE numero='B64711'"), 42);
check('esqueleto orfao apagado', (int)$q($pdo, "SELECT COUNT(*) FROM clientes WHERE id=$esq"), 0);
check('cliente real (com nome) nunca e apagado', (int)$q($pdo, "SELECT COUNT(*) FROM clientes WHERE id=" . (BLING_ID_CLIENTE_OFFSET + 17078015146)), 1);

// ---- 6. deleted -------------------------------------------------------------------------
check('deleted: marca 1 linha pelo bling_id', clientes_db_bling_excluido($pdo, 26653706165), 1);
check('deleted: cancelado=1', (int)$q($pdo, "SELECT cancelado FROM pedidos WHERE numero='B64709'"), 1);
check('deleted: situacao legivel', $q($pdo, "SELECT situacao FROM pedidos WHERE numero='B64709'"), 'Excluído no Bling');
check('deleted de id desconhecido: 0', clientes_db_bling_excluido($pdo, 1), 0);

// ---- 7. migracao marca os esqueletos ja existentes; autocura sem bling_id e 404 ---------
$pdo = novoPdo();
$pdo->exec("INSERT INTO clientes(id,origem) VALUES (" . (BLING_ID_CLIENTE_OFFSET + 1) . ",'bling');
  INSERT INTO pedidos(numero,cliente_id,data_criacao,origem,updated_at) VALUES ('B64701'," . (BLING_ID_CLIENTE_OFFSET + 1) . ",'2026-08-18','bling','2026-08-18 10:00:00');
  INSERT INTO pedidos(numero,cliente_id,data_criacao,origem,updated_at) VALUES ('B64702'," . (BLING_ID_CLIENTE_OFFSET + 1) . ",'2026-08-17','bling','2026-08-17 10:00:00');
  INSERT INTO pedido_itens(pedido_numero,sku,quantidade) VALUES ('B64702','X',1);
  INSERT INTO pedidos(numero,cliente_id,data_criacao,origem,updated_at) VALUES ('B64703'," . (BLING_ID_CLIENTE_OFFSET + 1) . ",'2026-08-19','bling','2026-08-19 10:00:00');");
$chamadas = [];
$c = clientes_db_bling_curar_pendentes($pdo, 1);   // a migração roda aqui dentro
check('migracao: esqueleto sem itens virou pendente', (int)$q($pdo, "SELECT detalhe_ok FROM pedidos WHERE numero='B64701'"), 0);
check('migracao: linha do backfill (com item) ficou completa', (int)$q($pdo, "SELECT detalhe_ok FROM pedidos WHERE numero='B64702'"), 1);
check('autocura: o mais recente primeiro, rede fora -> para sem mexer', $c, ['curados' => 0, 'falhou' => 1]);
check('autocura: pendente intocado apos falha', (int)$q($pdo, "SELECT detalhe_ok FROM pedidos WHERE numero='B64703'"), 0);
$pdo->exec("UPDATE pedidos SET bling_id=404404 WHERE numero='B64703'");
$chamadas = [];
$c = clientes_db_bling_curar_pendentes($pdo, 2);
check('autocura: 404 sai da fila como excluido e segue; linha antiga curada por numero (2 GETs)',
      [$c, $chamadas], [['curados' => 2, 'falhou' => 0], ['pedidos/vendas/404404', 'pedidos/vendas?numero=64701', 'pedidos/vendas/900']]);
check('autocura 404: cancelado + detalhe_ok=1', [(int)$q($pdo, "SELECT cancelado FROM pedidos WHERE numero='B64703'"), (int)$q($pdo, "SELECT detalhe_ok FROM pedidos WHERE numero='B64703'")], [1, 1]);
check('autocura por numero: nome e itens chegaram', [$q($pdo, "SELECT nome FROM clientes WHERE id=" . (BLING_ID_CLIENTE_OFFSET + 17078015146)), (int)$q($pdo, "SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero='B64701'")],
      ['Lucas de Oliveira Souza Favacho', 2]);
// O esqueleto antigo ainda é dono de B64702/B64703 — NÃO é órfão, fica (só some quando o
// último pedido dele for re-vinculado; ver caso 5 para o órfão de verdade).
check('autocura por numero: esqueleto que ainda tem pedidos NAO e apagado', (int)$q($pdo, "SELECT COUNT(*) FROM clientes WHERE id=" . (BLING_ID_CLIENTE_OFFSET + 1)), 1);
check('autocura por numero: B64701 re-vinculado ao cliente do detalhe', (int)$q($pdo, "SELECT cliente_id FROM pedidos WHERE numero='B64701'"), BLING_ID_CLIENTE_OFFSET + 17078015146);
unset($GLOBALS['BLING_GET_STUB']);

echo "== B. api/webhook_bling.php REAL (php -S) + Bling falso ==\n";
$root = dirname(__DIR__); $web = $root . '/web';
$port = 8244; $portBling = 8245;
$W = sys_get_temp_dir() . '/webhook-bling-test-' . bin2hex(random_bytes(4));
mkdir("$W/sessions", 0700, true); mkdir("$W/bling", 0700, true);
$procs = [];
register_shutdown_function(function () use (&$procs, $W) {
  foreach ($procs as $p) if (is_resource($p)) { proc_terminate($p); proc_close($p); }
  exec('rm -rf ' . escapeshellarg($W));
});
$secret = 'segredo-de-teste';
$cfg = [
  'APP_NAME' => 't', 'OWNER_EMAIL' => 'admin@test.local', 'OWNER_NAME' => 'Admin Teste',
  'DB_PATH' => "$W/app.sqlite", 'DATA_DIR' => "$W/data", 'PRIV_DIR' => $W, 'FICHA_DIR' => $W,
  'CLIENTES_DB_PATH' => "$W/clientes.sqlite", 'LOJA_WEBHOOK_TOKEN' => 't',
  'OP_TOKEN_SECRET' => 't', 'OP_BASE_URL' => "http://127.0.0.1:$port/op.php",
  'SESSION_NAME' => 'PAINELSID', 'SESSION_IDLE' => 86400, 'SESSION_ABSOLUTE' => 86400,
  'SESSION_PATH' => "$W/sessions", 'OTP_PEPPER' => 'p', 'OTP_TTL' => 600, 'OTP_MAX_ATTEMPTS' => 5,
  'OTP_MAX_SENDS' => 5, 'OTP_RESEND_WINDOW' => 3600, 'LOJA_API_KEY' => '', 'LOJA_APP_KEY' => '',
  'GOOGLE_CLIENT_ID' => 'x',
  'MAIL' => ['PROVIDER' => 'log', 'FROM_EMAIL' => 'a@b.c', 'FROM_NAME' => 'x', 'RESEND_API_KEY' => '', 'BREVO_API_KEY' => ''],
  'BLING_CLIENT_ID' => 'cid', 'BLING_CLIENT_SECRET' => $secret,
  'BLING_VENDEDORES' => [(string)ALAN => 'Alan Vinicius Pereira Silva'],
  'BLING_API_BASE' => "http://127.0.0.1:$portBling", 'BLING_TOKEN_PATH' => "$W/bling_token.json",
];
file_put_contents("$W/painel-config.php", "<?php return " . var_export($cfg, true) . ";\n");
file_put_contents("$W/bling_token.json", json_encode(['access_token' => 'tok', 'refresh_token' => 'ref', 'expires_in' => 21600, 'obtido_em' => time()]));
// Bling falso: responde o detalhe do 26653706165 e 404 pro resto. Exige o Bearer do token.
file_put_contents("$W/bling/router.php", '<?php
  header("Content-Type: application/json");
  if (($_SERVER["HTTP_AUTHORIZATION"] ?? "") !== "Bearer tok") { http_response_code(401); exit("{}"); }
  if (preg_match("#^/pedidos/vendas/(\d+)$#", parse_url($_SERVER["REQUEST_URI"], PHP_URL_PATH), $m) && $m[1] === "26653706165") {
    exit(json_encode(["data" => ' . var_export(detalhe(64709, 26653706165, $LUCAS), true) . ']));
  }
  // Plano 273 — catálogo sintético de Vendas com uma situação customizada.
  $path = parse_url($_SERVER["REQUEST_URI"], PHP_URL_PATH);
  if ($path === "/situacoes/modulos") exit(json_encode(["data" => [["id"=>98310,"nome"=>"Vendas"]]]));
  if ($path === "/situacoes/modulos/98310") exit(json_encode(["data" => [["id"=>778862,"nome"=>"Troca"]]]));
  http_response_code(404); exit("{}");');
// clientes.sqlite com o schema de produção de antes do plano (a migração roda no webhook).
$cli = new PDO("sqlite:$W/clientes.sqlite");
$cli->exec("CREATE TABLE clientes(id INTEGER PRIMARY KEY, email TEXT, nome TEXT, tipo TEXT, cpf TEXT, cnpj TEXT, origem TEXT, updated_at TEXT);
  CREATE TABLE pedidos(numero TEXT PRIMARY KEY, cliente_id INTEGER, data_criacao TEXT, situacao TEXT, cancelado INTEGER NOT NULL DEFAULT 0, valor_total REAL, origem TEXT NOT NULL DEFAULT 'seed', updated_at TEXT NOT NULL DEFAULT (datetime('now')), webhook_em TEXT, vendedor TEXT);
  CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT, pedido_numero TEXT, sku TEXT NOT NULL, nome_produto TEXT, quantidade REAL);");
$cli = null;
$GLOBALS['CFG'] = $cfg;
require $web . '/inc/util.php'; require $web . '/inc/db.php';
db();   // cria app.sqlite (tabela audit) pelo db_migrate real

putenv("PAINEL_CONFIG=$W/painel-config.php");
$d = [0 => ['pipe', 'r'], 1 => ['file', "$W/srv.log", 'a'], 2 => ['file', "$W/srv.log", 'a']];
$procs[] = proc_open(['php', '-S', "127.0.0.1:$port", '-t', $web], $d, $p1);
$procs[] = proc_open(['php', '-S', "127.0.0.1:$portBling", '-t', "$W/bling", "$W/bling/router.php"], $d, $p2);
foreach ([$port, $portBling] as $pt) {
  for ($i = 0; $i < 60; $i++) { $s = @fsockopen('127.0.0.1', $pt, $en, $es, 0.2); if ($s) { fclose($s); break; } usleep(100000); }
}
function hook(int $port, array $envelope, string $secret, bool $assinar = true): array {
  $raw = json_encode($envelope);
  $h = ['Content-Type: application/json', 'User-Agent: teste-244'];
  if ($assinar) $h[] = 'X-Bling-Signature-256: sha256=' . hash_hmac('sha256', $raw, $secret);
  $ch = curl_init("http://127.0.0.1:$port/api/webhook_bling.php");
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_POSTFIELDS => $raw,
                          CURLOPT_HTTPHEADER => $h, CURLOPT_TIMEOUT => 10]);
  $out = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  return [$code, json_decode((string)$out, true)];
}
$env = fn(string $ev, array $data) => ['eventId' => 'e1', 'date' => '2026-08-20T18:00:00Z', 'version' => 'v1',
                                        'event' => $ev, 'companyId' => 'c', 'data' => $data];
[$code, $out] = hook($port, $env('order.created', magro(64709, 17078015146, 26653706165)), $secret, false);
check('e2e: sem assinatura -> 401', $code, 401);
[$code, $out] = hook($port, $env('order.created', magro(64709, 17078015146, 26653706165)), $secret);
check('e2e: created magro -> 200 ok', [$code, $out['ok'] ?? null], [200, true]);
check('e2e: o endpoint buscou o detalhe', $out['detalhe'] ?? null, true);
$cli = new PDO("sqlite:$W/clientes.sqlite");
check('e2e: cliente com NOME (veio do detalhe, nao do payload)', $cli->query("SELECT nome FROM clientes WHERE id=" . (BLING_ID_CLIENTE_OFFSET + 17078015146))->fetchColumn(), 'Lucas de Oliveira Souza Favacho');
check('e2e: 2 itens gravados', (int)$cli->query("SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero='B64709'")->fetchColumn(), 2);
check('e2e: detalhe_ok=1 e bling_id', [(int)$cli->query("SELECT detalhe_ok FROM pedidos WHERE numero='B64709'")->fetchColumn(), (int)$cli->query("SELECT bling_id FROM pedidos WHERE numero='B64709'")->fetchColumn()], [1, 26653706165]);
// id que o Bling falso não conhece (404): grava magro como pendente, responde 200 (nunca 500).
[$code, $out] = hook($port, $env('order.created', magro(64712, 888, 999)), $secret);
check('e2e: detalhe indisponivel -> 200, grava magro pendente', [$code, $out['detalhe'] ?? null, (int)$cli->query("SELECT detalhe_ok FROM pedidos WHERE numero='B64712'")->fetchColumn()], [200, false, 0]);
[$code, $out] = hook($port, $env('order.deleted', ['id' => 26653706165]), $secret);
check('e2e: deleted -> cancelado', [$code, $out['excluidos'] ?? null, (int)$cli->query("SELECT cancelado FROM pedidos WHERE numero='B64709'")->fetchColumn()], [200, 1, 1]);
// Plano 265: produto.* não interpreta o payload; apenas audita e cutuca o espelho.
[$code, $out] = hook($port, ['event' => 'produto.updated', 'data' => 'shape propositalmente ignorado'], $secret);
check('e2e: produto.updated -> 200 sem interpretar payload', [$code, $out['produto'] ?? null], [200, true]);
check('e2e: produto.updated auditado', (int)db()->query("SELECT COUNT(*) FROM audit WHERE action='webhook_bling_produto'")->fetchColumn(), 1);
// 05/09: nome real em produção é em inglês; estoque/NF não podem cair no caminho de pedido.
[$code, $out] = hook($port, ['event' => 'product.created', 'data' => ['id' => 1]], $secret);
check('e2e: product.created -> cutuca como produto', [$code, $out['produto'] ?? null], [200, true]);
check('e2e: product.created auditado', (int)db()->query("SELECT COUNT(*) FROM audit WHERE action='webhook_bling_produto'")->fetchColumn(), 2);
$antes = (int)db()->query("SELECT COUNT(*) FROM audit")->fetchColumn();
[$code, $out] = hook($port, ['event' => 'virtual_stock.updated', 'data' => ['id' => 26787584312, 'estoque' => 3]], $secret);
check('e2e: virtual_stock.updated -> 200 skip', [$code, $out['skip'] ?? null], [200, 'virtual_stock.updated']);
check('e2e: virtual_stock.updated sem linha de audit', (int)db()->query("SELECT COUNT(*) FROM audit")->fetchColumn(), $antes);

echo "== Plano 304: sonda de 24h (stock./virtual_stock./product. gravam amostra CRUA) ==\n";
$antesAmostras = (int) db()->query("SELECT COUNT(*) FROM webhook_amostras")->fetchColumn();
[$code, $out] = hook($port, ['event' => 'stock.updated', 'data' => ['id' => 1, 'saldoFisicoTotal' => 5]], $secret);
check('sonda: stock.updated -> 200 skip (comportamento normal preservado)', [$code, $out['skip'] ?? null], [200, 'stock.updated']);
check('sonda: stock.updated grava 1 amostra a mais', (int) db()->query("SELECT COUNT(*) FROM webhook_amostras")->fetchColumn() - $antesAmostras, 1);
$ultimaAmostra = db()->query("SELECT evento, payload FROM webhook_amostras ORDER BY id DESC LIMIT 1")->fetch();
check('sonda: amostra guarda o evento certo', $ultimaAmostra['evento'] ?? null, 'stock.updated');
check('sonda: amostra guarda o payload CRU (corpo inteiro, sem interpretar)', str_contains((string) $ultimaAmostra['payload'], '"saldoFisicoTotal":5'), true);

$antesOrder = (int) db()->query("SELECT COUNT(*) FROM webhook_amostras")->fetchColumn();
[$code, $out] = hook($port, $env('order.created', magro(99999, 1, 99999)), $secret);
check('sonda: order.* (tem cliente) NUNCA grava amostra', (int) db()->query("SELECT COUNT(*) FROM webhook_amostras")->fetchColumn(), $antesOrder);

// teto de 60 POR EVENTO (conserto do Planejador, 25/09 — não é um teto global: senão
// os ~2.000 virtual_stock.updated/dia lotariam sozinhos em poucas horas e nunca sobraria
// linha pros ~35 stock.*/dia nem pros product.*). A 61a chamada do MESMO evento não
// grava, mas um evento DIFERENTE continua gravando normalmente.
db()->exec('DELETE FROM webhook_amostras');
$insAmostra = db()->prepare('INSERT INTO webhook_amostras (ts, evento, payload) VALUES (?,?,?)');
for ($i = 0; $i < 60; $i++) $insAmostra->execute([date('c'), 'stock.updated', "{\"i\":$i}"]);
[$code, $out] = hook($port, ['event' => 'stock.updated', 'data' => ['id' => 999]], $secret);
check('sonda: 61a amostra do MESMO evento -> resposta normal (200), mas NAO grava (teto de 60 por evento)',
  [$code, (int) db()->query("SELECT COUNT(*) FROM webhook_amostras WHERE evento='stock.updated'")->fetchColumn()], [200, 60]);
[$code, $out] = hook($port, ['event' => 'product.updated', 'data' => ['id' => 1]], $secret);
check('sonda: outro evento (product.updated) AINDA grava, mesmo com stock.updated no teto',
  [$code, (int) db()->query("SELECT COUNT(*) FROM webhook_amostras WHERE evento='product.updated'")->fetchColumn()], [200, 1]);

// tabela apagada não pode derrubar o webhook — o CREATE TABLE IF NOT EXISTS recria sozinha.
db()->exec('DROP TABLE webhook_amostras');
[$code, $out] = hook($port, ['event' => 'product.updated', 'data' => ['id' => 1]], $secret);
check('sonda: tabela ausente -> resposta normal (200), a sonda recria a tabela sozinha', [$code, $out['produto'] ?? null], [200, true]);
check('sonda: depois de recriar sozinha, volta a gravar', (int) db()->query("SELECT COUNT(*) FROM webhook_amostras")->fetchColumn(), 1);

// erro de banco DE VERDADE (não só tabela ausente): app.sqlite somente-leitura por um
// instante — o INSERT tem de falhar, o try/catch tem de engolir, resposta continua 200.
db()->exec('DELETE FROM webhook_amostras');
chmod("$W/app.sqlite", 0444);
[$code, $out] = hook($port, ['event' => 'stock.updated', 'data' => ['id' => 2]], $secret);
chmod("$W/app.sqlite", 0644);
check('sonda: erro de banco de verdade (arquivo somente-leitura) NAO muda a resposta 200', [$code, $out['skip'] ?? null], [200, 'stock.updated']);

// Plano 273 — resolução real via HTTP, reparo das linhas antigas e fallback preservado.
[$code, $out] = hook($port, $env('order.created', magro(65087, 888, 65087,
  ['situacao' => ['id' => 778862, 'valor' => 1]])), $secret);
check('273 (a): customizada gravada como Troca', [$code,
  $cli->query("SELECT situacao FROM pedidos WHERE numero='B65087'")->fetchColumn()], [200, 'Troca']);
$cli->exec("UPDATE pedidos SET situacao='Bling #778862' WHERE numero='B65087'");
check('273 (b): reparo devolve 1', clientes_db_reparar_situacoes($cli), 1);
check('273 (b): linha reparada como Troca',
  $cli->query("SELECT situacao FROM pedidos WHERE numero='B65087'")->fetchColumn(), 'Troca');
check('273: reparo auditado uma vez', (int)db()->query("SELECT COUNT(*) FROM audit WHERE action='situacoes_reparadas' AND detail='n=1'")->fetchColumn(), 1);
check('273: reparo idempotente', clientes_db_reparar_situacoes($cli), 0);
[$code, $out] = hook($port, $env('order.created', magro(65088, 888, 65088,
  ['situacao' => ['id' => 123, 'valor' => 1]])), $secret);
check('273 (c): desconhecida mantém fallback', [$code,
  $cli->query("SELECT situacao FROM pedidos WHERE numero='B65088'")->fetchColumn()], [200, 'Bling #123']);
check('273: reparo preserva id desconhecido', clientes_db_reparar_situacoes($cli), 0);
// Cache frio e exceção de rede não podem impedir o pedido de ser gravado.
db()->exec("DELETE FROM bling_cache WHERE chave='situacoes'");
$GLOBALS['BLING_GET_STUB'] = function () { throw new RuntimeException('rede indisponível (Plano 273)'); };
check('273: cache frio com falha retorna mapa vazio', bling_situacoes_nomes(), []);
check('273: cache frio com falha mantém fallback', _bling_situacao_nome(['id'=>123]), 'Bling #123');
unset($GLOBALS['BLING_GET_STUB']);
$cli = null;

if ($falhas) { echo "\n$falhas CHECK(S) FALHARAM\n"; exit(1); }
echo "\nTODOS OS CHECKS PASSARAM\n";
