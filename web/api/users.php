<?php
/* api/users.php — CRUD de usuários. TUDO aqui é do DONO do painel.
   GET  ?action=list                                            → só o dono
   POST {action:'save', csrf, id?, email, name, role, active}   → só o dono
   POST {action:'delete', csrf, id}                             → só o dono

   Decisão do operador (2026-08-13): a Administração INTEIRA é dele. Para os demais
   admins a página some do menu e nem abre (inc/guard.php → pode_recurso), e este
   endpoint, que é a fonte de dados dela, fecha junto — senão a tela sumiria mas os
   dados continuariam a uma requisição de distância.

   `pode_recurso($me,'admin')` cobre papel E identidade de uma vez: é a MESMA função que
   guarda a página, então os dois não podem divergir com o tempo. */
require_once __DIR__ . '/../inc/bootstrap.php';

$me = current_user();
if (!$me)                            json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!role_can($me['role'], 'admin')) json_out(['ok' => false, 'message' => 'Apenas administradores.'], 403);
if (!pode_recurso($me, 'admin'))     json_out(['ok' => false, 'message' => 'Área restrita ao dono do painel.'], 403);

$owner = owner_email();

/* Redundante com a guarda de topo — de propósito. Se um dia o operador quiser devolver a
   LISTAGEM aos admins (para verem quem tem acesso, sem poder mexer), basta afrouxar lá
   em cima e as mutações continuam trancadas aqui. Sem estas duas linhas, aquele
   afrouxamento de uma linha devolveria criar/editar/excluir junto, sem ninguém notar. */
function exige_dono(array $me): void {
  if (usuario_eh_dono($me)) return;
  json_out(['ok' => false,
            'message' => 'Só o dono do painel pode incluir, alterar ou remover usuários.'], 403);
}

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
  exige_dono($me);          // criar E editar — ver a nota do cabeçalho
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
  exige_dono($me);
  $id  = (int)($b['id'] ?? 0);
  $cur = db()->prepare('SELECT email FROM users WHERE id=?'); $cur->execute([$id]); $cur = $cur->fetch();
  if (!$cur) json_out(['ok' => false, 'message' => 'Usuário não encontrado.'], 404);
  if (norm_email($cur['email']) === $owner) json_out(['ok' => false, 'message' => 'O dono do painel não pode ser removido.'], 403);
  db()->prepare('DELETE FROM users WHERE id=?')->execute([$id]);
  audit('user_delete', $me['email'], $cur['email']);
  json_out(['ok' => true]);
}

json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
