<?php
/* api/users.php — CRUD de usuários.
   GET  ?action=list                                  → lista usuários (qualquer admin)
   POST {action:'save', csrf, id?, email, name, role, active}   → SÓ O DONO
   POST {action:'delete', csrf, id}                             → SÓ O DONO

   Decisão do operador (2026-08-13): quem entra no painel é decisão do DONO, não de
   qualquer admin. Admin continua VENDO a lista e o diagnóstico de sessão — o que ele
   perdeu foi o poder de mexer em quem tem acesso.

   Por que as TRÊS ações, e não só `criar` como pedido primeiro: um admin que pode
   EDITAR troca o papel de um membro qualquer para `admin`, ou troca o e-mail de uma
   conta existente pelo dele — nos dois casos ele fabrica um admin novo sem nunca tocar
   no botão "Adicionar usuário". Restringir só a criação seria uma tranca na porta com a
   janela aberta. O operador confirmou o escopo completo. */
require_once __DIR__ . '/../inc/bootstrap.php';

$me = current_user();
if (!$me)                         json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!role_can($me['role'], 'admin')) json_out(['ok' => false, 'message' => 'Apenas administradores.'], 403);

$owner = norm_email($GLOBALS['CFG']['OWNER_EMAIL'] ?? '');

/* O e-mail do DONO sai do painel-config.php (OWNER_EMAIL), nunca do banco nem da
   sessão: é o mesmo valor que inc/db.php:179 usa para semear e blindar a conta dele.
   Comparação por norm_email dos dois lados — sem isso, "Loponte@Gmail.com " na sessão
   não casaria com o config e o próprio dono levaria 403.

   ⚠️ `$owner` VAZIO nega tudo, de propósito. Um painel-config.php sem OWNER_EMAIL faria
   `'' === ''` virar verdadeiro para qualquer sessão sem e-mail e liberaria a gestão
   inteira — a falha tem de ser fechada, não aberta. */
function eh_dono(array $me, string $owner): bool {
  return $owner !== '' && norm_email($me['email'] ?? '') === $owner;
}
/* Chamada no início de CADA mutação, nunca uma vez só no topo: `list` continua liberada
   para admin, e uma guarda única lá em cima ou barraria a listagem junto, ou teria de
   ser lembrada em toda ação nova. */
function exige_dono(array $me, string $owner): void {
  if (eh_dono($me, $owner)) return;
  json_out(['ok' => false,
            'message' => 'Só o dono do painel pode incluir, alterar ou remover usuários.'], 403);
}

if ($_SERVER['REQUEST_METHOD'] === 'GET' && ($_GET['action'] ?? '') === 'list') {
  $rows = db()->query('SELECT id,email,name,role,active,created_at,last_login FROM users ORDER BY
                       CASE role WHEN "admin" THEN 0 WHEN "analitico" THEN 1 WHEN "loja" THEN 2 WHEN "social" THEN 3 WHEN "vendedor" THEN 4 ELSE 5 END, email')->fetchAll();
  json_out(['ok' => true, 'users' => $rows, 'roles' => ROLES, 'role_label' => ROLE_LABEL, 'owner' => $owner, 'me' => $me['email']]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok' => false], 405);

$b = body_json();
if (!csrf_check($b['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);
$action = $b['action'] ?? '';

if ($action === 'save') {
  exige_dono($me, $owner);          // criar E editar — ver a nota do cabeçalho
  $id     = isset($b['id']) ? (int)$b['id'] : 0;
  $email  = norm_email($b['email'] ?? '');
  $name   = trim((string)($b['name'] ?? ''));
  $role   = in_array($b['role'] ?? '', ROLES, true) ? $b['role'] : 'membro';
  $active = !empty($b['active']) ? 1 : 0;

  if (!valid_email($email)) json_out(['ok' => false, 'message' => 'E-mail inválido.'], 422);

  // o dono é intocável: sempre admin e ativo
  $targetEmail = $email;
  if ($id) {
    $cur = db()->prepare('SELECT email FROM users WHERE id=?'); $cur->execute([$id]); $cur = $cur->fetch();
    $targetEmail = $cur ? norm_email($cur['email']) : $email;
  }
  if ($targetEmail === $owner) { $role = 'admin'; $active = 1; }

  try {
    if ($id) {
      db()->prepare('UPDATE users SET email=?, name=?, role=?, active=? WHERE id=?')
          ->execute([$email, $name, $role, $active, $id]);
      audit('user_update', $me['email'], $email . ' → ' . $role . ($active ? '' : ' (inativo)'));
    } else {
      db()->prepare('INSERT INTO users (email, name, role, active) VALUES (?,?,?,?)')
          ->execute([$email, $name, $role, $active]);
      audit('user_create', $me['email'], $email . ' → ' . $role);
    }
  } catch (PDOException $e) {
    json_out(['ok' => false, 'message' => 'Esse e-mail já está cadastrado.'], 409);
  }
  json_out(['ok' => true]);
}

if ($action === 'delete') {
  exige_dono($me, $owner);
  $id  = (int)($b['id'] ?? 0);
  $cur = db()->prepare('SELECT email FROM users WHERE id=?'); $cur->execute([$id]); $cur = $cur->fetch();
  if (!$cur) json_out(['ok' => false, 'message' => 'Usuário não encontrado.'], 404);
  if (norm_email($cur['email']) === $owner) json_out(['ok' => false, 'message' => 'O dono do painel não pode ser removido.'], 403);
  db()->prepare('DELETE FROM users WHERE id=?')->execute([$id]);
  audit('user_delete', $me['email'], $cur['email']);
  json_out(['ok' => true]);
}

json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
