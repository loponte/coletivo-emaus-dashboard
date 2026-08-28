<?php
/* api/financeiro.php — contas a pagar/receber do Bling, somente leitura (Plano 248).
   As contas nunca são copiadas para o painel. O banco guarda apenas nomes de contato
   porque a LISTA de pagar traz contato{id}, sem nome, e o Bling limita chamadas. */
declare(strict_types=1);

require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/bling_client.php';
require_once __DIR__ . '/../inc/financeiro.php';

function financeiro_data_valida(string $valor): bool {
  if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $valor)) return false;
  [$ano, $mes, $dia] = array_map('intval', explode('-', $valor));
  return checkdate($mes, $dia, $ano);
}

function financeiro_falha_bling(): void {
  json_out(['ok' => false, 'message' => 'Bling não respondeu (HTTP ' . bling_ultimo_status() . ')'], 502);
}

$u = current_user();
if (!$u) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!role_can($u['role'], 'gestao') || !gestao_sub_can($u['role'], 'financeiro')) {
  json_out(['ok' => false, 'message' => 'Sem acesso.'], 403);
}
session_write_close();

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') json_out(['ok' => false, 'message' => 'Método não permitido.'], 405);

$tipo = (string)($_GET['tipo'] ?? '');
if (!in_array($tipo, ['pagar', 'receber'], true)) json_out(['ok' => false, 'message' => 'tipo inválido.'], 400);

if (array_key_exists('detalhe', $_GET)) {
  $detalheRaw = (string)$_GET['detalhe'];
  if (!preg_match('/^[1-9]\d*$/', $detalheRaw)) json_out(['ok' => false, 'message' => 'detalhe inválido.'], 400);
  $conta = bling_conta_detalhe($tipo, (int)$detalheRaw);
  if ($conta === null) financeiro_falha_bling();
  json_out(['ok' => true, 'detalhe' => [
    'historico' => $conta['historico'] ?? null,
    'saldo' => isset($conta['saldo']) ? (float)$conta['saldo'] : null,
    'emissao' => $conta['dataEmissao'] ?? null,
    'vencimento_original' => $conta['vencimentoOriginal'] ?? null,
    'competencia' => $conta['competencia'] ?? null,
    'categoria_id' => isset($conta['categoria']['id']) ? (int)$conta['categoria']['id'] : null,
    'documento' => $conta['numeroDocumento'] ?? null,
  ]]);
}

[$dePadrao, $atePadrao] = financeiro_periodo_padrao(date('Y-m-d'));
$de = (string)($_GET['de'] ?? $dePadrao);
$ate = (string)($_GET['ate'] ?? $atePadrao);
if (!financeiro_data_valida($de) || !financeiro_data_valida($ate)) {
  json_out(['ok' => false, 'message' => 'Período inválido.'], 400);
}

$situacaoRaw = (string)($_GET['situacao'] ?? '');
if (!in_array($situacaoRaw, ['', '1', '2'], true)) json_out(['ok' => false, 'message' => 'situação inválida.'], 400);
$situacao = $situacaoRaw === '' ? null : (int)$situacaoRaw;

$paginaRaw = (string)($_GET['pagina'] ?? '1');
if (!preg_match('/^\d+$/', $paginaRaw) || (int)$paginaRaw < 1 || (int)$paginaRaw > 500) {
  json_out(['ok' => false, 'message' => 'página inválida.'], 400);
}
$pagina = (int)$paginaRaw;

$lista = bling_contas($tipo, financeiro_params($tipo, $de, $ate, $situacao, $pagina));
if ($lista === null) financeiro_falha_bling();

$ids = [];
$nomesGratis = [];
foreach ($lista as $row) {
  $id = (int)($row['contato']['id'] ?? 0);
  if ($id <= 0) continue;
  $ids[$id] = $id;
  $nome = trim((string)($row['contato']['nome'] ?? ''));
  if ($nome !== '') $nomesGratis[$id] = $nome;
}

$pdo = db();
$agora = date('c');
if ($nomesGratis) {
  $up = $pdo->prepare('INSERT INTO bling_contatos (id,nome,atualizado_em) VALUES (?,?,?)
    ON CONFLICT(id) DO UPDATE SET nome=excluded.nome, atualizado_em=excluded.atualizado_em');
  foreach ($nomesGratis as $id => $nome) $up->execute([$id, $nome, $agora]);
}

$nomes = [];
if ($ids) {
  $ph = implode(',', array_fill(0, count($ids), '?'));
  $st = $pdo->prepare("SELECT id,nome FROM bling_contatos WHERE id IN ($ph)");
  $st->execute(array_values($ids));
  foreach ($st as $row) $nomes[(int)$row['id']] = $row['nome'];
}

$faltantes = array_values(array_diff_key($ids, $nomes));
$up = $pdo->prepare('INSERT INTO bling_contatos (id,nome,atualizado_em) VALUES (?,?,?)
  ON CONFLICT(id) DO UPDATE SET nome=excluded.nome, atualizado_em=excluded.atualizado_em');
foreach (array_slice($faltantes, 0, 8) as $id) {
  // Plano 248 — inclui a chamada da lista no teto de 3 req/s do Bling. O pequeno
  // intervalo evita que oito fornecedores novos virem uma rajada e recebam 429.
  usleep(350000);
  $contato = bling_contato((int)$id);
  $nome = trim((string)($contato['nome'] ?? ''));
  if ($nome === '') continue;
  $nomes[(int)$id] = $nome;
  $up->execute([(int)$id, $nome, $agora]);
}

$rows = financeiro_normalizar($tipo, $lista, static fn(int $id): ?string => $nomes[$id] ?? null);
json_out([
  'ok' => true,
  'tipo' => $tipo,
  'de' => $de,
  'ate' => $ate,
  'situacao' => $situacao,
  'pagina' => $pagina,
  'rows' => $rows,
  'totais' => financeiro_totais($rows),
  'tem_mais' => count($rows) === 100,
]);
