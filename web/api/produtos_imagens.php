<?php
/* api/produtos_imagens.php — miniatura dos produtos-PAI, em LOTE, SEM REDE (Plano 299).
   Lê só a coluna `imagem` de `produtos` (clientes.sqlite), preenchida pelo Webhook
   Produtos da Loja Integrada + o backfill diário (collector/semeia_produtos.py, GET
   /v1/produto/{id} — medida 380x380 em cdn.awsli.com.br, SEM assinatura, ao contrário
   do link do Bling). SOMENTE LEITURA — nenhuma chamada à LI/Bling daqui.

   GET ?ids=<id pai>,<id pai>,… (até 80, uma chamada por página da lista de Produtos)
     -> {ok:true, imagens:{"<id>":"<url>"|null}}
   Id sem linha, sem imagem cadastrada, ou de VARIAÇÃO (a coluna só é preenchida pro
   pai — ver clientes_db_upsert_webhook_produto()) sai `null`. Todo id pedido aparece
   no mapa (nunca ausente), pro front não confundir "não perguntei" com "não tem".

   Papel: `loja` — mesmo portão de api/produtos.php (é o mesmo dado, outro recorte). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$ids = array_values(array_unique(array_filter(array_map(
  static fn($v): int => (int) trim((string) $v),
  explode(',', (string) ($_GET['ids'] ?? ''))
))));
if (!$ids) { http_response_code(400); exit('{"ok":false,"error":"informe ao menos um id"}'); }
if (count($ids) > 80) { http_response_code(400); exit('{"ok":false,"error":"no maximo 80 ids por chamada"}'); }

session_write_close();   // só leitura daqui pra baixo — mesma regra de api/produtos.php

$imagens = array_fill_keys(array_map('strval', $ids), null);
$pdo = clientes_db();
if ($pdo) {
  $tem = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='produtos'")->fetch();
  // Conserto (achado pelo Planejador contra o banco de produção, 24/09): a tabela
  // `produtos` pode existir SEM a coluna `imagem` — ela só nasce por ALTER TABLE
  // (_produtos_tem_imagem(), em clientes_db.php), disparado pelo PRÓXIMO webhook/seed.
  // Sem chamar essa função aqui, o SELECT abaixo batia PDOException (500) em todo
  // banco publicado ANTES do Plano 299 — reproduzido na bancada com o clientes.sqlite
  // real de produção.
  if ($tem && _produtos_tem_imagem($pdo)) {
    $ph = implode(',', array_fill(0, count($ids), '?'));
    // `pai_id IS NULL`: a coluna só é preenchida pro produto-PAI (item a do Plano 299) —
    // sem este filtro um id de VARIAÇÃO pedido por engano sairia com o que a coluna
    // trouxer (sempre null hoje, mas não é o contrato do endpoint).
    $st = $pdo->prepare("SELECT id, imagem FROM produtos WHERE id IN ($ph) AND pai_id IS NULL");
    $st->execute($ids);
    foreach ($st as $r) {
      $imagens[(string) $r['id']] = ($r['imagem'] !== null && $r['imagem'] !== '') ? (string) $r['imagem'] : null;
    }
  }
}

echo json_encode(['ok' => true, 'imagens' => (object) $imagens], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
