<?php
/* api/metas_config.php — a meta de venda POR MÊS (plano 188).
   GET                                          → { ok, metas: {'YYYY-MM': {...}} }
   POST {action:'save', csrf, ano_mes, valor}   → grava (admin)
   POST {action:'delete', csrf, ano_mes}        → apaga a meta daquele mês (admin)

   LEITURA: papel `metas` (admin/analitico/loja) — o mesmo público de api/metas.php,
   porque quem vê o painel de metas precisa ver o alvo.
   ESCRITA: só admin, com CSRF. Definir alvo de faturamento é decisão do dono, não
   operação de quem consulta.

   Mora no app.sqlite (db()), não no clientes.sqlite — ver a nota em inc/db.php. */
require_once __DIR__ . '/../inc/bootstrap.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$me = current_user();
if (!$me) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!role_can($me['role'], 'metas')) json_out(['ok' => false, 'message' => 'Sem permissão.'], 403);

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
  $metas = [];
  foreach (db()->query("SELECT ano_mes, valor, por, updated_at FROM metas_venda ORDER BY ano_mes") as $r) {
    $metas[$r['ano_mes']] = ['valor' => (float)$r['valor'], 'por' => $r['por'], 'em' => $r['updated_at']];
  }
  json_out(['ok' => true, 'metas' => $metas]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok' => false], 405);
if (!role_can($me['role'], 'admin')) json_out(['ok' => false, 'message' => 'Apenas administradores definem meta.'], 403);

$b = body_json();
if (!csrf_check($b['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);

/* 'YYYY-MM' validado por formato E por mês real: '2026-13' casaria numa regex frouxa
   e viraria uma linha que nenhuma tela consegue mostrar. */
$anoMes = (string)($b['ano_mes'] ?? '');
if (!preg_match('/^(\d{4})-(0[1-9]|1[0-2])$/', $anoMes)) {
  json_out(['ok' => false, 'message' => 'Mês inválido (use AAAA-MM).'], 422);
}
$action = $b['action'] ?? '';

if ($action === 'delete') {
  db()->prepare('DELETE FROM metas_venda WHERE ano_mes = ?')->execute([$anoMes]);
  audit('meta_venda_apagada', $me['email'], $anoMes);
  json_out(['ok' => true]);
}

if ($action === 'save') {
  $valor = (float)($b['valor'] ?? 0);
  if (!is_finite($valor) || $valor <= 0) json_out(['ok' => false, 'message' => 'Valor precisa ser maior que zero.'], 422);
  db()->prepare("INSERT INTO metas_venda (ano_mes, valor, por, updated_at) VALUES (?,?,?, datetime('now'))
                 ON CONFLICT(ano_mes) DO UPDATE SET valor=excluded.valor, por=excluded.por, updated_at=datetime('now')")
      ->execute([$anoMes, $valor, $me['email']]);
  audit('meta_venda_definida', $me['email'], "$anoMes = $valor");
  json_out(['ok' => true]);
}

json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
