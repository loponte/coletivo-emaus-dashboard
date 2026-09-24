<?php
/* api/produto_imagem_upload.php — Plano 296 (T1b): upload de foto pro produto. A LI
   BAIXA a imagem de uma URL pública (POST /produto_imagem), não aceita o arquivo
   direto — então este endpoint recebe o upload, grava num nome ALEATÓRIO na pasta
   pública web/uploads-tmp/ (sem listagem, sem PHP — ver .htaccess), manda a URL pra
   produto_li_adicionar_imagem() (mesma função do api/produto_acoes.php), e APAGA o
   arquivo depois do 201 (a LI já copiou; não faz sentido guardar cópia aqui).

   POST multipart: imagem (arquivo), produto_id, principal?, csrf, dry_run?
   Portão: o MESMO de produto_acoes.php (edicao_produto_liberada()) — fonte única. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/produto_acoes.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!edicao_produto_liberada((string) $u['role'])) json_out(['ok' => false, 'message' => 'Edição de produto desligada.'], 403);
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') json_out(['ok' => false, 'message' => 'Método não permitido.'], 405);
if (!csrf_check($_POST['csrf'] ?? null)) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);

$liId = produto_id_valido($_POST['produto_id'] ?? null);
if (!$liId) json_out(['ok' => false, 'message' => 'produto_id inválido.'], 400);

$arq = $_FILES['imagem'] ?? null;
if (!$arq || ($arq['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
  json_out(['ok' => false, 'message' => 'Envie um arquivo de imagem (jpg, png ou webp).', 'campo' => 'imagem'], 400);
}
$tamanho = (int) ($arq['size'] ?? 0);
if ($tamanho <= 0 || $tamanho > 5 * 1024 * 1024) {
  json_out(['ok' => false, 'message' => 'A imagem precisa ter até 5 MB.', 'campo' => 'imagem'], 400);
}
if (!is_uploaded_file((string) $arq['tmp_name'])) {
  json_out(['ok' => false, 'message' => 'Upload inválido.', 'campo' => 'imagem'], 400);
}
$tipo = produto_imagem_tipo_por_magic_bytes($arq['tmp_name']);
if ($tipo === null) {
  json_out(['ok' => false, 'message' => 'O arquivo não é uma imagem jpg/png/webp válida.', 'campo' => 'imagem'], 400);
}

session_write_close();

$pastaPublica = __DIR__ . '/../uploads-tmp';
if (!is_dir($pastaPublica)) @mkdir($pastaPublica, 0755, true);
produto_uploads_tmp_limpar_antigos($pastaPublica);   // lixo de falha antiga (>1h), antes de somar o de hoje
$nome = bin2hex(random_bytes(16)) . '.' . $tipo['ext'];
$destino = "$pastaPublica/$nome";
if (!move_uploaded_file($arq['tmp_name'], $destino)) {
  json_out(['ok' => false, 'message' => 'Não consegui salvar o arquivo no servidor.'], 500);
}

$base = rtrim((string) ($GLOBALS['CFG']['PAINEL_URL'] ?? ''), '/');
if ($base === '') {
  @unlink($destino);
  json_out(['ok' => false, 'message' => 'PAINEL_URL não configurado — não dá pra montar uma URL pública pra imagem.'], 500);
}
$imagemUrl = "$base/uploads-tmp/$nome";
$principal = !empty($_POST['principal']);
$dryRun = !empty($_POST['dry_run']);

$r = produto_li_adicionar_imagem($liId, $imagemUrl, $principal, $tipo['mime'], $dryRun);

/* A LI baixa da URL — depois do sucesso (ou de um dry_run, que nunca chegou a mandar
   nada pra LI), o arquivo aqui já não serve pra nada. Só NÃO apaga se a escrita
   falhou de verdade: assim o operador não perde o upload ao tentar de novo. */
if ($dryRun || $r['ok']) @unlink($destino);

if (!$dryRun) {
  audit('produto_editar_imagem_add_upload', (string) ($u['email'] ?? ''),
    "produto_id=$liId arquivo=$nome tamanho=$tamanho " . ($r['ok'] ? 'ok' : 'falhou: ' . ($r['erro'] ?? '')));
}
json_out(array_merge(['ok' => $r['ok']], $r), (int) ($r['status'] ?? 200));
