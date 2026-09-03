<?php
/* api/users.php — CRUD de usuários.
   Plano 260 (operador, 03/09/2026): todo admin lista, cria, edita e exclui usuários;
   gestor e demais recebem 403. O dono continua intocável: sempre admin+ativo e não
   removível. `pode_recurso()` é o mesmo portão por papel usado pela página e pelo menu. */
require_once __DIR__ . '/../inc/bootstrap.php';

$me = current_user();
if (!$me)                        json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!pode_recurso($me, 'admin')) json_out(['ok' => false, 'message' => 'Área restrita a administradores.'], 403);

$owner = owner_email();

if ($_SERVER['REQUEST_METHOD'] === 'GET' && ($_GET['action'] ?? '') === 'list') {
  // Plano 255: role pode ser CSV — ordena pelo papel mais alto que a pessoa tem.
  $rows = db()->query("SELECT id,email,name,role,active,created_at,last_login FROM users ORDER BY
                       CASE WHEN role LIKE '%admin%' THEN 0
                            WHEN role LIKE '%gestor%' OR role LIKE '%analitico%' OR role LIKE '%loja%' THEN 1
                            WHEN role LIKE '%vendedor%' THEN 2 ELSE 3 END, email")->fetchAll();
  json_out(['ok' => true, 'users' => $rows, 'roles' => ROLES, 'role_label' => ROLE_LABEL, 'owner' => $owner, 'me' => $me['email']]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok' => false], 405);

$b = body_json();
if (!csrf_check($b['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);
$action = $b['action'] ?? '';

if ($action === 'save') {
  $id     = isset($b['id']) ? (int)$b['id'] : 0;
  $email  = norm_email($b['email'] ?? '');
  $name   = trim((string)($b['name'] ?? ''));
  /* Plano 255: multi-papel — o body traz CSV ("vendedor,midia"); roles_de() normaliza
     (traduz legado, descarta lixo, tira repetição). Vazio cai no menor privilégio. */
  $role   = implode(',', roles_de((string)($b['role'] ?? ''))) ?: 'midia';
  $active = !empty($b['active']) ? 1 : 0;

  if (!valid_email($email)) json_out(['ok' => false, 'message' => 'E-mail inválido.'], 422);

  // o dono é intocável: sempre admin e ativo
  $targetEmail = $email;
  if ($id) {
    $cur = db()->prepare('SELECT email FROM users WHERE id=?'); $cur->execute([$id]); $cur = $cur->fetch();
    $targetEmail = $cur ? norm_email($cur['email']) : $email;
  }
  if ($targetEmail === $owner) {
    $role = 'admin'; $active = 1;
    // Plano 260: com vários admins editando, trocar o e-mail da linha do dono tiraria dele o login.
    if ($email !== $owner) json_out(['ok' => false, 'message' => 'O e-mail do dono do painel não pode ser alterado.'], 403);
  }
  // Plano 260: um admin não pode trancar a própria conta por engano.
  if ($targetEmail === norm_email($me['email']) && (!in_array('admin', roles_de($role), true) || !$active)) json_out(['ok' => false, 'message' => 'Você não pode remover seu próprio acesso de administrador.'], 400);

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
  $id  = (int)($b['id'] ?? 0);
  $cur = db()->prepare('SELECT email FROM users WHERE id=?'); $cur->execute([$id]); $cur = $cur->fetch();
  if (!$cur) json_out(['ok' => false, 'message' => 'Usuário não encontrado.'], 404);
  if (norm_email($cur['email']) === $owner) json_out(['ok' => false, 'message' => 'O dono do painel não pode ser removido.'], 403);
  db()->prepare('DELETE FROM users WHERE id=?')->execute([$id]);
  audit('user_delete', $me['email'], $cur['email']);
  json_out(['ok' => true]);
}

json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
