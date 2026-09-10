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
  /* Plano 256 — WAL permite UM writer; sem busy_timeout o segundo writer falha NA HORA
     com "database is locked". Foi exatamente o que matava os dois syncs da cutucada
     (pagar + receber + webhook escrevendo audit no mesmo instante — provado pelo audit
     de produção em 01/09 01:59). 5 s de espera cobre qualquer escrita curta daqui. */
  $pdo->exec('PRAGMA busy_timeout = 5000');
  $pdo->exec('PRAGMA foreign_keys = ON');
  db_migrate($pdo, $cfg);
  return $pdo;
}

/** Backfill único: move payload.images -> coluna images. Ficha por ficha, porque um
    fetchAll dos payloads traria dezenas de MB de base64 para a memória do PHP de uma
    vez. Em transação: ou migra tudo, ou nada (um backfill pela metade deixaria fichas
    com imagem no lugar antigo). NÃO mexe em updated_at — isto não é uma edição. */
function fichas_extrai_imagens(PDO $pdo): void {
  $ids = $pdo->query('SELECT id FROM fichas')->fetchAll(PDO::FETCH_COLUMN);
  if (!$ids) return;
  $sel = $pdo->prepare('SELECT payload FROM fichas WHERE id=?');
  $upd = $pdo->prepare('UPDATE fichas SET payload=?, images=? WHERE id=?');
  $pdo->beginTransaction();
  try {
    foreach ($ids as $id) {
      $sel->execute([$id]);
      $p = json_decode((string)$sel->fetchColumn() ?: '{}', true);
      if (!is_array($p) || !isset($p['images'])) continue;
      $imgs = is_array($p['images']) ? $p['images'] : [];
      unset($p['images']);
      $upd->execute([
        json_encode($p,    JSON_UNESCAPED_UNICODE),
        json_encode($imgs, JSON_UNESCAPED_UNICODE),
        $id,
      ]);
    }
    $pdo->commit();
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;
  }
}

function db_migrate(PDO $pdo, array $cfg): void {
  $pdo->exec("CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY,
    email      TEXT UNIQUE NOT NULL COLLATE NOCASE,
    name       TEXT,
    role       TEXT NOT NULL DEFAULT 'midia',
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

  // 2026-07-21: as imagens da estampa (data URL base64 — app-ficha.js gera JPEG
  // 1500px q0.88, duas por ficha) saem do payload para coluna própria.
  // Motivo: o payload é lido POR INTEIRO, de TODAS as fichas, a cada carregamento
  // do Processos (api/producao.php) e a cada leitura de QR (api/op.php) — que só
  // querem grade/entrega/modelo, menos de 100 bytes. Coluna separada = quem não
  // seleciona `images` não paga por elas.
  if (!in_array('images', $cols, true)) {
    $pdo->exec("ALTER TABLE fichas ADD COLUMN images TEXT NOT NULL DEFAULT '{}'");
    fichas_extrai_imagens($pdo);   // backfill: roda uma vez só, nesta migração
  }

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
  //   tamanho = índice da coluna (0..N-1, N = tamanhos do modelo; -1 = total sem tamanho)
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

  // 2026-08-03: o que o operador mudou num relatório (renomear, apagar).
  // Mora AQUI, e não no próprio fragmento HTML, porque deploy-manual.sh sobe
  // web/relatorios/ com --transfer-all: reescrever o <h1> ou dar unlink no arquivo
  // seria desfeito na próxima publicação de código. O .sqlite fica acima do docroot,
  // nenhum dos dois canais de deploy o toca. Só existe linha para o que foi alterado —
  // relatório intocado não aparece aqui.
  // 'apagado' é marca, não unlink: o arquivo continua no repo, então um engano é
  // reversível (o Desfazer da lista, ou UPDATE apagado=0).
  $pdo->exec("CREATE TABLE IF NOT EXISTS relatorios_meta (
    slug       TEXT PRIMARY KEY,
    titulo     TEXT,
    apagado    INTEGER NOT NULL DEFAULT 0,
    por        TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )");

  /* Plano 188 — a meta de venda, que até aqui morava no localStorage do navegador
     de quem digitou. Duas pessoas viam alvos diferentes na mesma página e nenhuma
     sabia. Reunião de 2026-08-06: o operador procurou "as metas de venda" na tela e
     não achou — porque não existiam como dado.

     Por MÊS, e não uma anual dividida por 12: a própria página avisa que
     "Out/Nov/Dez são os meses fortes; Jan/Fev os mais fracos", e um alvo achatado
     torna o selo "atrasado" de janeiro uma informação falsa.

     Mora no app.sqlite (banco do painel), NUNCA no clientes.sqlite: aquele é
     espelho da Loja Integrada, republicado inteiro pelo deploy-clientes-db.sh —
     a meta seria apagada numa republicação. */
  $pdo->exec("CREATE TABLE IF NOT EXISTS metas_venda (
    ano_mes    TEXT PRIMARY KEY,          -- 'YYYY-MM'
    valor      REAL NOT NULL,             -- meta de faturamento do mês, em R$
    por        TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )");

  /* Plano 233 — quem já chamou um cliente no WhatsApp fica marcado, para o outro
     vendedor (Lari/Allan) não repetir a abordagem. APPEND-ONLY: cada clique no botão
     de WhatsApp é uma linha nova (histórico), nunca sobrescrita — o "status" de um
     cliente é derivado (conjunto de vendedores distintos + data do primeiro clique
     de cada um), calculado em api/contatos.php.

     Mora no app.sqlite (db()), NUNCA no clientes.sqlite: aquele é espelho da Loja
     Integrada (escrita só por webhook, ver inc/clientes_db.php) — este registro
     seria apagado numa republicação. */
  $pdo->exec("CREATE TABLE IF NOT EXISTS contatos_whatsapp (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    cliente_id    TEXT NOT NULL,     -- id do cliente no clientes.sqlite
    cliente_nome  TEXT,
    telefone      TEXT,              -- normalizado, só dígitos
    tela          TEXT NOT NULL,     -- 'clientes' | 'sugestoes' | 'leads'
    vendedor_uid  TEXT NOT NULL,     -- uid da sessão (current_user())
    vendedor_nome TEXT NOT NULL,     -- name da sessão, pra exibição
    criado_em     TEXT NOT NULL      -- ISO-8601 UTC
  )");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_contatos_wa_cliente  ON contatos_whatsapp(cliente_id)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_contatos_wa_vendedor ON contatos_whatsapp(vendedor_nome)");

  /* Plano 248 — contas continuam ao vivo, sem espelho local. Só o nome do contato
     do pagar entra em cache porque a lista do Bling traz apenas o id do fornecedor;
     sem isto a tela exigiria uma chamada por linha a cada abertura. */
  $pdo->exec("CREATE TABLE IF NOT EXISTS bling_contatos (
    id           INTEGER PRIMARY KEY,
    nome         TEXT,
    atualizado_em TEXT NOT NULL
  )");

  /* Plano 250 — idempotência/auditoria do cadastro e cache das referências do Bling. */
  $pdo->exec("CREATE TABLE IF NOT EXISTS cadastros (
    id INTEGER PRIMARY KEY AUTOINCREMENT, chave TEXT NOT NULL UNIQUE,
    criado_em TEXT NOT NULL, criado_por_uid TEXT NOT NULL, criado_por_nome TEXT NOT NULL,
    modo TEXT NOT NULL, nome TEXT NOT NULL, telefone TEXT NOT NULL,
    bling_contato_id INTEGER, contato_reutilizado INTEGER NOT NULL DEFAULT 0,
    bling_pedido_id INTEGER, bling_numero INTEGER, total REAL, vendedor_id INTEGER,
    status TEXT NOT NULL, erro TEXT, resultado TEXT
  )");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_cadastros_criado ON cadastros(criado_em)");
  $pdo->exec("CREATE TABLE IF NOT EXISTS bling_cache (
    chave TEXT PRIMARY KEY, json TEXT NOT NULL, atualizado_em INTEGER NOT NULL
  )");

  /* Plano 265 — espelho pesquisável do catálogo vendável do Bling. */
  $pdo->exec("CREATE TABLE IF NOT EXISTS bling_produtos (
    id INTEGER PRIMARY KEY, id_pai INTEGER, codigo TEXT, nome TEXT, busca TEXT,
    preco REAL, estoque REAL, situacao TEXT, formato TEXT, tipo TEXT, imagem TEXT,
    visto_em TEXT, atualizado_em TEXT
  )");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_bling_produtos_busca ON bling_produtos(busca)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_bling_produtos_codigo ON bling_produtos(codigo)");
  $pdo->exec("CREATE TABLE IF NOT EXISTS bling_produtos_sync (
    id INTEGER PRIMARY KEY CHECK (id = 1), pagina INTEGER NOT NULL DEFAULT 1,
    iniciado_em TEXT, concluido_em TEXT, lock_ate INTEGER NOT NULL DEFAULT 0,
    lock_token TEXT, erro TEXT, total INTEGER NOT NULL DEFAULT 0
  )");

  /* Plano 251 — espelho local de contas do Bling. A tela consulta somente estas
     tabelas; chamadas lentas ao Bling ficam restritas ao POST de sincronização. */
  $pdo->exec("CREATE TABLE IF NOT EXISTS bling_contas (
    tipo TEXT NOT NULL, id INTEGER NOT NULL, contato_id INTEGER, contato_nome TEXT,
    contato_documento TEXT, historico TEXT, numero_documento TEXT,
    vencimento TEXT NOT NULL, vencimento_original TEXT, emissao TEXT, competencia TEXT, valor REAL NOT NULL,
    saldo REAL, situacao INTEGER NOT NULL, forma_pagamento_id INTEGER,
    portador_id INTEGER, categoria_id INTEGER, origem_numero TEXT, origem_url TEXT,
    taxa REAL, liquido REAL, detalhe_em TEXT, visto_em TEXT NOT NULL,
    atualizado_em TEXT NOT NULL, PRIMARY KEY (tipo,id)
  )");
  /* Plano 277 — `vencimentoOriginal` é obrigatório no PUT /contas/{tipo}/{id}: sem guardá-lo,
     editar uma conta reescreveria o vencimento original com o novo. SQLite não tem
     ADD COLUMN IF NOT EXISTS — checa o PRAGMA antes, como as fichas fazem. */
  $colsContas = array_column($pdo->query('PRAGMA table_info(bling_contas)')->fetchAll(), 'name');
  if (!in_array('vencimento_original', $colsContas, true)) $pdo->exec("ALTER TABLE bling_contas ADD COLUMN vencimento_original TEXT");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_bling_contas_venc ON bling_contas(tipo,vencimento)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_bling_contas_nome ON bling_contas(tipo,contato_nome)");
  $pdo->exec("CREATE TABLE IF NOT EXISTS financeiro_sync (
    tipo TEXT PRIMARY KEY, de TEXT, ate TEXT, pagina INTEGER NOT NULL DEFAULT 0,
    iniciado_em TEXT, concluido_em TEXT, lock_ate INTEGER NOT NULL DEFAULT 0, lock_token TEXT, erro TEXT
  )");
  /* Plano 251 — idempotência DURÁVEL do "Incluir conta": nunca expira. O id do Bling é gravado
     no instante em que o POST responde; um retry depois de exceção/timeout nunca POSTa de novo. */
  $pdo->exec("CREATE TABLE IF NOT EXISTS financeiro_inclusoes (
    chave         TEXT PRIMARY KEY,
    status        TEXT NOT NULL,              -- processando | incerto | erro | ok
    lock_ate      INTEGER NOT NULL DEFAULT 0, -- epoch; processando com lock vencido pode ser retomado
    bling_id      INTEGER,
    baixada       INTEGER NOT NULL DEFAULT 0,
    resultado     TEXT,                       -- JSON devolvido (repetido na mesma chave)
    erro          TEXT,
    criado_em     TEXT NOT NULL, criado_por TEXT, atualizado_em TEXT NOT NULL
  )");


  // o dono é SEMPRE admin/ativo (não dá pra se trancar pra fora)
  $owner = norm_email($cfg['OWNER_EMAIL'] ?? '');
  if ($owner !== '') {
    $pdo->prepare("INSERT OR IGNORE INTO users (email, name, role, active) VALUES (?,?, 'admin', 1)")
        ->execute([$owner, $cfg['OWNER_NAME'] ?? 'Dono']);
    $pdo->prepare("UPDATE users SET role='admin', active=1 WHERE email=?")->execute([$owner]);
  }
}
