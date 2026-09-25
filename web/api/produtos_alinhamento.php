<?php
/* api/produtos_alinhamento.php — Plano 302: quais SKUs/produtos estão ALINHADOS entre a
   Loja Integrada e o Bling (pedido do Loponte, 25/09). SOMENTE LEITURA dos dois SQLite
   locais (clientes.sqlite.produtos + app.sqlite.bling_produtos) — nenhuma rede daqui.
   A lógica mora em produtos_alinhamento_resolver() (inc/produtos_alinhamento.php),
   função pura (recebe os dois PDO) — o teste chama direto, sem servidor HTTP.

   GET -> {ok:true, skus:[...], pais:[...], ocultos:{produtos,tamanhos}, atualizado_em}
   Falha de qualquer um dos dois bancos -> {ok:false, error:"..."} — o FRONT não filtra
   nesse caso (mostra tudo, com aviso); nunca "esconder tudo" por uma falha de leitura.

   Papel: `produtos` (pedido explícito do plano — é a página que consome isto). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
require_once __DIR__ . '/../inc/produtos_alinhamento.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'produtos')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

session_write_close();   // só leitura daqui pra baixo — mesma regra de api/produtos.php

$cdb = clientes_db();
if (!$cdb) { echo json_encode(['ok' => false, 'error' => 'clientes.sqlite ainda não publicado']); exit; }
$temTabela = $cdb->query("SELECT name FROM sqlite_master WHERE type='table' AND name='produtos'")->fetch();
if (!$temTabela) { echo json_encode(['ok' => false, 'error' => 'catálogo de produtos (LI) ainda não semeado']); exit; }

try {
  $out = produtos_alinhamento_resolver(db(), $cdb);
} catch (Throwable $e) {
  if (function_exists('audit')) audit('produtos_alinhamento_erro', null, substr($e->getMessage(), 0, 200));
  $out = ['ok' => false, 'error' => 'falha lendo o alinhamento LI/Bling'];
}

echo json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
