<?php
/* inc/db.php — SQLite (PDO) + migrations idempotentes + semeia o dono como admin.
   O arquivo .sqlite vive ACIMA do docroot (ver config) → não é público nem sobrescrito por deploy. */

function db(): PDO {
  static $pdo = null;
  if ($pdo instanceof PDO) return $pdo;

  $cfg  = $GLOBALS['CFG'];
  $path = $cfg['DB_PATH'];
  $dir  = dirname($path);
  if (!is_dir($dir)) @mkdir($dir, 0770, true);

  $pdo = new PDO('sqlite:' . $path, null, null, [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
  ]);
  $pdo->exec('PRAGMA journal_mode = WAL');
  $pdo->exec('PRAGMA foreign_keys = ON');
  db_migrate($pdo, $cfg);
  return $pdo;
}

function db_migrate(PDO $pdo, array $cfg): void {
  $pdo->exec("CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY,
    email      TEXT UNIQUE NOT NULL COLLATE NOCASE,
    name       TEXT,
    role       TEXT NOT NULL DEFAULT 'membro',
    active     INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_login TEXT
  )");

  $pdo->exec("CREATE TABLE IF NOT EXISTS otps (
    id         INTEGER PRIMARY KEY,
    email      TEXT NOT NULL COLLATE NOCASE,
    code_hash  TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_otps_email ON otps(email)");

  $pdo->exec("CREATE TABLE IF NOT EXISTS fichas (
    id         TEXT PRIMARY KEY,
    cliente    TEXT,
    nome       TEXT,
    ref        TEXT,
    payload    TEXT NOT NULL,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )");

  // Plano 053: prioridade por ficha (1=urgente 2=alta 3=normal). SQLite não tem
  // ADD COLUMN IF NOT EXISTS — checa o PRAGMA antes.
  $cols = array_column($pdo->query('PRAGMA table_info(fichas)')->fetchAll(), 'name');
  if (!in_array('prioridade', $cols, true)) $pdo->exec("ALTER TABLE fichas ADD COLUMN prioridade INTEGER NOT NULL DEFAULT 3");

  // Plano 053: andamento de produção por ficha. processo é JSON
  // {"corte":{"done":true,"ts":"...","por":"email"}, ...}; status é derivado
  // (concluida quando as 6 etapas estão done, senão aberta).
  if (!in_array('processo', $cols, true)) $pdo->exec("ALTER TABLE fichas ADD COLUMN processo TEXT NOT NULL DEFAULT '{}'");
  if (!in_array('status',   $cols, true)) $pdo->exec("ALTER TABLE fichas ADD COLUMN status TEXT NOT NULL DEFAULT 'aberta'");

  $pdo->exec("CREATE TABLE IF NOT EXISTS audit (
    id     INTEGER PRIMARY KEY,
    ts     TEXT NOT NULL DEFAULT (datetime('now')),
    email  TEXT,
    action TEXT,
    detail TEXT,
    ip     TEXT
  )");

  // Plano 108: apontamento de produção — quanto cada setor produziu, por
  // tamanho, por dia. APPEND-ONLY: cada lançamento é uma linha nova; nada é
  // sobrescrito. É a fonte dos relatórios e gráficos de produção.
  //   linha   = 0|1  → qual das 2 linhas da grade da ficha (app-ficha.js: GRID.rows=2)
  //   tamanho = 0..6 → índice da coluna; o rótulo sai de SIZE_SETS[payload.modelo][tamanho]
  //   qtd     = peças lançadas NESTE apontamento (incremental, não acumulado).
  //             Aceita negativo para estorno de digitação errada.
  //   dia     = 'YYYY-MM-DD' em America/Sao_Paulo, calculado no PHP porque
  //             datetime('now') do SQLite é UTC (mesma pegadinha de api/cupons.php:29).
  $pdo->exec("CREATE TABLE IF NOT EXISTS producao_apontamentos (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ficha_id TEXT NOT NULL,
    etapa    TEXT NOT NULL,
    linha    INTEGER NOT NULL DEFAULT 0,
    tamanho  INTEGER NOT NULL,
    qtd      INTEGER NOT NULL,
    por      TEXT NOT NULL,
    ts       TEXT NOT NULL,
    dia      TEXT NOT NULL,
    ip       TEXT,
    obs      TEXT
  )");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_apont_ficha ON producao_apontamentos(ficha_id, etapa)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_apont_dia   ON producao_apontamentos(dia)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_apont_etapa ON producao_apontamentos(etapa, dia)");

  // o dono é SEMPRE admin/ativo (não dá pra se trancar pra fora)
  $owner = norm_email($cfg['OWNER_EMAIL'] ?? '');
  if ($owner !== '') {
    $pdo->prepare("INSERT OR IGNORE INTO users (email, name, role, active) VALUES (?,?, 'admin', 1)")
        ->execute([$owner, $cfg['OWNER_NAME'] ?? 'Dono']);
    $pdo->prepare("UPDATE users SET role='admin', active=1 WHERE email=?")->execute([$owner]);
  }
}
