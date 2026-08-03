<?php
/* api/relatorios.php — o que o operador pode mudar num relatório publicado.
   POST {action:'rename',  csrf, slug, titulo}  → renomeia (título vazio volta ao do arquivo)
   POST {action:'delete',  csrf, slug}          → some da lista (marca, não apaga o arquivo)
   POST {action:'restore', csrf, slug}          → desfaz o apagar

   Mesmo papel da página (relatorios.php): quem não pode ler também não pode mexer.
   O estado vai pro SQLite acima do docroot — ver o comentário da tabela em inc/db.php. */
require_once __DIR__ . '/../inc/bootstrap.php';

$me = current_user();
if (!$me)                                json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!role_can($me['role'], 'relatorios')) json_out(['ok' => false, 'message' => 'Sem acesso aos relatórios.'], 403);
if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok' => false], 405);

$b = body_json();
if (!csrf_check($b['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);

/* O slug vira caminho de arquivo: só o alfabeto do nome de um relatório passa
   (barra e ponto-ponto ficam de fora), e depois ainda tem de existir na pasta. */
$slug = (string) ($b['slug'] ?? '');
if (!preg_match('/^[A-Za-z0-9._-]{1,120}$/', $slug) || strpos($slug, '..') !== false
    || !is_file(__DIR__ . '/../relatorios/' . $slug . '.html')) {
  json_out(['ok' => false, 'message' => 'Relatório não encontrado.'], 404);
}

$action = $b['action'] ?? '';

if ($action === 'rename') {
  // strip_tags porque o título é reinjetado no <h1> do fragmento, que sai cru no HTML.
  $titulo = trim(strip_tags((string) ($b['titulo'] ?? '')));
  if (mb_strlen($titulo) > 160) $titulo = mb_substr($titulo, 0, 160);

  // vazio = "volta a se chamar o que o arquivo diz": guarda NULL, não string vazia.
  db()->prepare("INSERT INTO relatorios_meta (slug, titulo, por, updated_at)
                 VALUES (?,?,?, datetime('now'))
                 ON CONFLICT(slug) DO UPDATE SET titulo=excluded.titulo, por=excluded.por, updated_at=excluded.updated_at")
      ->execute([$slug, $titulo !== '' ? $titulo : null, $me['email']]);
  audit('relatorio_rename', $me['email'], $slug . ' → ' . ($titulo !== '' ? $titulo : '(título do arquivo)'));
  json_out(['ok' => true, 'titulo' => $titulo]);
}

if ($action === 'delete' || $action === 'restore') {
  $apagado = $action === 'delete' ? 1 : 0;
  db()->prepare("INSERT INTO relatorios_meta (slug, apagado, por, updated_at)
                 VALUES (?,?,?, datetime('now'))
                 ON CONFLICT(slug) DO UPDATE SET apagado=excluded.apagado, por=excluded.por, updated_at=excluded.updated_at")
      ->execute([$slug, $apagado, $me['email']]);
  audit('relatorio_' . $action, $me['email'], $slug);
  json_out(['ok' => true]);
}

json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
