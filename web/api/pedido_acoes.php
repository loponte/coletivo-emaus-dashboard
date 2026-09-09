<?php
/* api/pedido_acoes.php — ações do Bling em Clientes & Vendas (Plano 272, frente 3).
   Operador (08/09/2026): gerar NF-e e NFC-e, mudar situação, estornar estoque e editar o
   cadastro do cliente, com confirmação simples sim/não na tela. Clonar venda e gerar
   reversão ficaram FORA. Só POST com sessão + CSRF; papéis admin/gestor/vendedor (os mesmos
   do Cadastro, que já escreve no Bling). Depois de cada ação de pedido, re-lê o detalhe no
   Bling e regrava no espelho — a tela mostra a situação nova sem esperar o webhook.
   GET ?ref=1 devolve as situações (cache de cadastro_ref) para o select da tela. */
declare(strict_types=1);
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
require_once __DIR__ . '/../inc/bling_client.php';
require_once __DIR__ . '/../inc/cadastro.php';
header('Cache-Control: no-store');

$u = current_user();
if (!$u) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!tem_papel((string)$u['role'], ['admin', 'gestor', 'vendedor'])) json_out(['ok' => false, 'message' => 'Sem acesso.'], 403);
$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($metodo === 'GET') {
  if (!isset($_GET['ref'])) json_out(['ok' => false, 'message' => 'modo inválido'], 400);
  session_write_close();
  json_out(['ok' => true, 'situacoes' => cadastro_ref()['situacoes']]);
}
if ($metodo !== 'POST') json_out(['ok' => false, 'message' => 'Método não permitido.'], 405);
$b = body_json();
if (!csrf_check($b['csrf'] ?? null)) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);
session_write_close();   // Plano 254: sem isto a próxima chamada da tela espera esta terminar (lock de sessão)
$pdo = clientes_db();
if (!$pdo) json_out(['ok' => false, 'message' => 'Banco de clientes indisponível.'], 500);
$acao = (string)($b['action'] ?? '');
$email = (string)($u['email'] ?? '');

/* ---------- editar cadastro do cliente ---------- */
if ($acao === 'editar_cliente') {
  $cid = (int)($b['cliente_id'] ?? 0);
  if ($cid <= BLING_ID_CLIENTE_OFFSET) json_out(['ok' => false, 'message' => 'Só clientes do Bling podem ser editados por aqui.'], 400);
  $nome = trim((string)($b['nome'] ?? ''));
  if ($nome === '' || mb_strlen($nome) > 120) json_out(['ok' => false, 'message' => 'Informe o nome.', 'campo' => 'nome'], 400);
  $tel = preg_replace('/\D/', '', (string)($b['telefone'] ?? ''));
  if ($tel !== '' && (strlen($tel) < 10 || strlen($tel) > 13)) json_out(['ok' => false, 'message' => 'Telefone inválido.', 'campo' => 'telefone'], 400);
  $mail = trim((string)($b['email'] ?? ''));
  if ($mail !== '' && !valid_email($mail)) json_out(['ok' => false, 'message' => 'E-mail inválido.', 'campo' => 'email'], 400);
  $doc = preg_replace('/\D/', '', (string)($b['cpf'] ?? ''));
  if ($doc !== '' && !in_array(strlen($doc), [11, 14], true)) json_out(['ok' => false, 'message' => 'CPF/CNPJ inválido.', 'campo' => 'cpf'], 400);
  $mud = ['nome' => $nome, 'email' => $mail, 'celular' => $tel, 'telefone' => $tel, 'numeroDocumento' => $doc];
  $r = bling_contato_atualizar($cid - BLING_ID_CLIENTE_OFFSET, $mud);
  if ($r['erro'] !== null) { audit('bling_cliente_editar_falhou', $email, "cliente=$cid " . substr($r['erro'], 0, 120)); json_out(['ok' => false, 'message' => $r['erro']], 502); }
  $pdo->prepare("UPDATE clientes SET nome=?, email=NULLIF(?,''), telefone=NULLIF(?,''), cpf=NULLIF(?,''), updated_at=datetime('now') WHERE id=?")
      ->execute([$nome, $mail, $tel, strlen($doc) === 11 ? $doc : '', $cid]);
  if (strlen($doc) === 14) $pdo->prepare("UPDATE clientes SET cnpj=? WHERE id=?")->execute([$doc, $cid]);
  audit('bling_cliente_editado', $email, "cliente=$cid");
  json_out(['ok' => true, 'cliente' => ['cliente_id' => $cid, 'nome' => $nome, 'email' => $mail, 'telefone' => $tel, 'cpf' => strlen($doc) === 11 ? $doc : null, 'cnpj' => strlen($doc) === 14 ? $doc : null]]);
}

/* ---------- ações de pedido ---------- */
$MAPA = ['nfe' => 'gerar-nfe', 'nfce' => 'gerar-nfce', 'estornar_estoque' => 'estornar-estoque', 'situacao' => null];
if (!array_key_exists($acao, $MAPA)) json_out(['ok' => false, 'message' => 'Ação inválida.'], 400);

/* O pedido chega pelo NÚMERO da tela ("B60592") ou pelo id do Bling (o Cadastro acabou de
   criar e o espelho ainda não tem a linha). O id do Bling ≠ número: a linha do espelho guarda
   `bling_id`; as linhas magras antigas sem ele são resolvidas pela lista filtrada por número. */
$numero = trim((string)($b['numero'] ?? ''));
$blingId = (int)($b['bling_id'] ?? 0);
if ($blingId <= 0) {
  if (!preg_match('/^B?(\d{1,12})$/', $numero, $m)) json_out(['ok' => false, 'message' => 'Pedido inválido.'], 400);
  $st = $pdo->prepare("SELECT bling_id FROM pedidos WHERE numero = ? AND origem = 'bling'");
  $st->execute(['B' . (int)$m[1]]); $blingId = (int)$st->fetchColumn(); $st->closeCursor();
  if ($blingId <= 0) {
    $lista = bling_get('pedidos/vendas', ['numero' => (int)$m[1]]);
    $blingId = (int)($lista[0]['id'] ?? 0);
  }
  if ($blingId <= 0) json_out(['ok' => false, 'message' => 'Não achei este pedido no Bling.'], 404);
}

if ($acao === 'situacao') {
  $sid = (int)($b['situacao_id'] ?? 0);
  $ids = array_map(fn($s) => (int)$s['id'], cadastro_ref()['situacoes']);
  if ($sid <= 0 || !in_array($sid, $ids, true)) json_out(['ok' => false, 'message' => 'Escolha uma situação válida.'], 400);
  $r = bling_pedido_situacao($blingId, $sid);
} else {
  $r = bling_pedido_acao($blingId, $MAPA[$acao]);
}
if ($r['erro'] !== null) { audit("bling_pedido_{$acao}_falhou", $email, "bling_id=$blingId " . substr($r['erro'], 0, 120)); json_out(['ok' => false, 'message' => $r['erro']], 502); }
audit("bling_pedido_$acao", $email, "bling_id=$blingId" . ($acao === 'situacao' ? " situacao=$sid" : ''));

/* Re-sync do espelho: melhor esforço — a ação JÁ entrou no Bling; se o detalhe falhar, o
   webhook cura depois e a resposta avisa que a tela pode estar atrasada. */
$pedido = null; $espelho = false;
$d = bling_pedido_detalhe($blingId);
if ($d !== null) {
  try { clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor($d)]); $espelho = true; }
  catch (Throwable $e) { audit('bling_pedido_acao_espelho_falhou', $email, substr($e->getMessage(), 0, 160)); }
  $pedido = ['numero' => 'B' . (int)$d['numero'], 'situacao' => (string)($d['situacao']['valor'] ?? _bling_situacao_nome($d['situacao'] ?? null) ?? ''),
             'cancelado' => _bling_situacao_cancelada($d['situacao'] ?? null)];
}
json_out(['ok' => true, 'bling_id' => $blingId, 'nota' => $r['data'], 'pedido' => $pedido, 'espelho_atualizado' => $espelho]);
