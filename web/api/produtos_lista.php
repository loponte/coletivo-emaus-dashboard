<?php
/* api/produtos_lista.php — Plano 304 (Parte A): tabela de Produtos com TODOS os produtos,
   servida 100% pelos dois espelhos SQLite locais (bling_produtos + clientes.sqlite.produtos).
   SOMENTE LEITURA — nenhuma chamada à LI/Bling daqui. A lógica mora em
   produtos_lista_montar() (inc/produtos_lista.php), função pura — o teste chama direto,
   sem servidor HTTP.

   GET ?q=&filtro=todos|ativos|inativos|sem_estoque|desalinhados
       &ordem=recente|nome|estoque|preco|ativo&dir=asc|desc&pagina=1&por_pagina=50
     -> {ok:true, produtos:[{id_li,id_bling,nome,sku,imagem,ativo,estoque,preco_min,
         preco_max,variacoes,alinhamento,recente,novidade}], total, pagina, por_pagina,
         contagens:{todos,ativos,inativos,sem_estoque,desalinhados,ativos_fora},
         estoque_atualizado_em}

   Papel: `produtos` (mesma página do Plano 302/api/produtos_alinhamento.php). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
require_once __DIR__ . '/../inc/produtos_alinhamento.php';   // produto_nome_parece_principal / _pa_parece_variacao_solta
require_once __DIR__ . '/../inc/produtos_lista.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'produtos')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

session_write_close();   // Plano 206: só leitura daqui pra baixo

$cdb = clientes_db();
if (!$cdb) { echo json_encode(['ok' => false, 'error' => 'clientes.sqlite ainda não publicado']); exit; }
$temTabela = $cdb->query("SELECT name FROM sqlite_master WHERE type='table' AND name='produtos'")->fetch();
if (!$temTabela) {
  echo json_encode(['ok' => false, 'error' => 'catálogo de produtos (LI) ainda não semeado']);
  exit;
}

try {
  $r = produtos_lista_montar(db(), $cdb, [
    'q' => $_GET['q'] ?? '',
    'filtro' => $_GET['filtro'] ?? 'todos',
    'ordem' => $_GET['ordem'] ?? 'recente',
    'dir' => $_GET['dir'] ?? null,
    'pagina' => $_GET['pagina'] ?? 1,
    'por_pagina' => $_GET['por_pagina'] ?? null,
  ]);
  echo json_encode($r, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
} catch (Throwable $e) {
  echo json_encode(['ok' => false, 'error' => 'falha ao montar a lista']);
}
