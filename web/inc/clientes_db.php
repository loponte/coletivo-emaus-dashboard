<?php
/* inc/clientes_db.php — conexão com o banco de clientes/pedidos (Plano 060/061).
   Arquivo PRÓPRIO, separado de app.sqlite: escrito só pelo coletor Python
   (collector/clientes_db.py). O PHP aqui é SOMENTE LEITURA por convenção — nenhuma
   query deste arquivo deve fazer INSERT/UPDATE/DELETE em clientes_db(). */

function clientes_db(): ?PDO {
  static $pdo = null;
  static $tried = false;
  if ($pdo instanceof PDO) return $pdo;
  if ($tried) return null;
  $tried = true;

  $path = (string)($GLOBALS['CFG']['CLIENTES_DB_PATH'] ?? '');
  if ($path === '' || !is_file($path)) return null;   // ainda não publicado

  $pdo = new PDO('sqlite:' . $path, null, null, [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
  ]);
  return $pdo;
}
