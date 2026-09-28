<?php
/* api/produto_acoes.php — Plano 296: edição de produto. Preço/nome/ativo/foto pela LI;
   estoque pelo Bling. Portão de VERDADE (não só o botão do front): edicao_produto_liberada()
   (inc/roles.php — mesma função de guard.php/nav_script, fonte única).

   POST {action, csrf, dry_run?, ...campos da ação}. dry_run:true devolve o preview
   {method,url,body} SEM rede de escrita (GETs de leitura continuam, pro preview mostrar
   o "antes" de verdade). Toda escrita real é auditada com antes/depois.

   Ações: nome, ativo (produto PAI, LI — GET+mescla+PUT); preco (variação — triplo LI+
   vínculo+balcão); estoque (variação, BLING — Plano 304-B: N = estoque que se quer ver,
   GET /estoques/saldos ao vivo + POST /estoques balanço físico = N + reservas + releitura;
   motivo OPCIONAL); imagem_add, imagem_remover (produto PAI, LI); lote (Plano 297, "Salvar
   tudo" — nome→ativo→preços→estoques num POST só, itens independentes, ver
   produto_lote_executar em inc/produto_acoes.php). Fotos NÃO entram no lote — o
   upload/remoção continua imediato pelas ações próprias. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/produto_acoes.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!edicao_produto_liberada((string) $u['role'])) json_out(['ok' => false, 'message' => 'Edição de produto desligada.'], 403);

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') json_out(['ok' => false, 'message' => 'Método não permitido.'], 405);
$b = body_json();
if (!csrf_check($b['csrf'] ?? null)) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);

$dryRun = !empty($b['dry_run']);
session_write_close();   // Plano 242/296 — nada mais escreve na sessão daqui em diante

$acao = (string) ($b['action'] ?? '');
$pdo = db();
$email = (string) ($u['email'] ?? '');
$r = null;

if ($acao === 'nome') {
  $liId = produto_id_valido($b['produto_id'] ?? null);
  if (!$liId) json_out(['ok' => false, 'message' => 'produto_id inválido.'], 400);
  $v = produto_validar_nome($b['nome'] ?? '');
  if ($v['erro']) json_out(['ok' => false, 'message' => $v['erro'], 'campo' => $v['campo']], 400);
  $r = produto_li_editar_campo($liId, $v['valores'], $dryRun);
} elseif ($acao === 'ativo') {
  $liId = produto_id_valido($b['produto_id'] ?? null);
  if (!$liId) json_out(['ok' => false, 'message' => 'produto_id inválido.'], 400);
  $v = produto_validar_ativo($b['ativo'] ?? null);
  $r = produto_li_editar_campo($liId, $v['valores'], $dryRun);
} elseif ($acao === 'preco') {
  $liId = produto_id_valido($b['produto_id'] ?? null);
  if (!$liId) json_out(['ok' => false, 'message' => 'produto_id inválido.'], 400);
  $sku = trim((string) ($b['sku'] ?? ''));
  if ($sku === '') json_out(['ok' => false, 'message' => 'Informe o SKU da variação.', 'campo' => 'sku'], 400);
  $v = produto_validar_preco($b);
  if ($v['erro']) json_out(['ok' => false, 'message' => $v['erro'], 'campo' => $v['campo']], 400);
  $r = produto_preco_editar($pdo, $liId, $sku, $v['valores'], $dryRun);
} elseif ($acao === 'estoque') {
  $sku = trim((string) ($b['sku'] ?? ''));
  if ($sku === '') json_out(['ok' => false, 'message' => 'Informe o SKU da variação.', 'campo' => 'sku'], 400);
  $v = produto_validar_estoque($b);
  if ($v['erro']) json_out(['ok' => false, 'message' => $v['erro'], 'campo' => $v['campo']], 400);
  $idBling = produto_bling_id_por_sku($pdo, $sku);
  if ($idBling <= 0) json_out(['ok' => false, 'message' => 'SKU não encontrado no Bling.'], 404);
  // Plano 304-B — `balanco` é o estoque que a pessoa quer VER (o virtual): o servidor lê
  // o saldo ao vivo e grava físico = N + reservas (inc/produto_estoque_unico.php). A
  // estampa de composição (formato 'E') passa antes pela troca pra estoque próprio do
  // Plano 303. dry_run devolve a conta sem gravar.
  $r = produto_estoque_definir($pdo, $idBling, $sku, $v['valores']['balanco'], $v['valores']['motivo'], $email, $dryRun);
} elseif ($acao === 'imagem_add') {
  $liId = produto_id_valido($b['produto_id'] ?? null);
  if (!$liId) json_out(['ok' => false, 'message' => 'produto_id inválido.'], 400);
  $v = produto_validar_imagem_url($b['imagem_url'] ?? '');
  if ($v['erro']) json_out(['ok' => false, 'message' => $v['erro'], 'campo' => $v['campo']], 400);
  $principal = !empty($b['principal']);
  $mime = in_array($b['mime'] ?? '', ['image/jpeg', 'image/png', 'image/webp'], true) ? $b['mime'] : 'image/jpeg';
  $r = produto_li_adicionar_imagem($liId, $v['valores']['imagem_url'], $principal, $mime, $dryRun);
} elseif ($acao === 'imagem_remover') {
  $liId = produto_id_valido($b['produto_id'] ?? null);
  $imagemId = produto_id_valido($b['imagem_id'] ?? null);
  if (!$liId || !$imagemId) json_out(['ok' => false, 'message' => 'produto_id/imagem_id inválidos.'], 400);
  $r = produto_li_remover_imagem($liId, $imagemId, $dryRun);
} elseif ($acao === 'lote') {
  // Plano 297 ("Salvar tudo") — nome → ativo → preços (triplo) → estoques, itens
  // independentes. HTTP 200 mesmo com falha parcial (ver produto_lote_executar); erro
  // de REQUISIÇÃO (produto_id_pai inválido, mudancas ausente/vazio) continua 4xx aqui.
  $liId = produto_id_valido($b['produto_id_pai'] ?? null);
  if (!$liId) json_out(['ok' => false, 'message' => 'produto_id_pai inválido.'], 400);
  $mudancas = $b['mudancas'] ?? null;
  if (!is_array($mudancas)) json_out(['ok' => false, 'message' => 'Informe as mudanças do lote.'], 400);
  $temAlgo = array_key_exists('nome', $mudancas) || array_key_exists('ativo', $mudancas)
    || !empty($mudancas['precos']) || !empty($mudancas['estoques']);
  if (!$temAlgo) json_out(['ok' => false, 'message' => 'Nada para gravar.'], 400);
  $r = produto_lote_executar($pdo, $liId, $mudancas, $email, $dryRun);
} else {
  json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
}

if (!$dryRun) {
  if ($acao === 'lote') {
    $okCount = count(array_filter($r['itens'], fn($it) => $it['ok']));
    $total = count($r['itens']);
    audit('produto_editar_lote', $email,
      substr("produto_id_pai=$liId itens=$total ok=$okCount " . json_encode($r['itens'], JSON_UNESCAPED_UNICODE), 0, 500));
  } else {
    $detalhe = ($acao === 'estoque' ? "sku=$sku " : "produto_id=" . ($liId ?? '?') . ' ')
      . 'antes=' . substr(json_encode($r['antes'] ?? null, JSON_UNESCAPED_UNICODE), 0, 150)
      . ' depois=' . substr(json_encode($r['depois'] ?? null, JSON_UNESCAPED_UNICODE), 0, 150);
    audit('produto_editar_' . $acao, $email, substr($detalhe, 0, 300));
  }
}
json_out(array_merge(['ok' => $r['ok']], $r), (int) ($r['status'] ?? 200));
