<?php
/* api/ficha.php — fichas de produção salvas no servidor (papéis de produção).
   GET  ?action=list[&limit=N]  → metadados das fichas (todas, ou as N mais recentes) + total
   GET  ?action=get&id=...      → ficha completa (payload)
   POST {action:'save', csrf, id?, payload, prioridade?}
   POST {action:'delete', csrf, id}
   POST {action:'prioridade', csrf, id, prioridade}          → 1=urgente 2=alta 3=normal
   POST {action:'processo', csrf, id, etapa, done}           → marca/desmarca etapa de produção */
require_once __DIR__ . '/../inc/bootstrap.php';

// Plano 199: as etapas saem de etapas_da_ficha() (inc/etapas.php) — dependem da
// marca e do DTF da própria ficha. A lista fixa que vivia aqui foi removida.

/** URL pública da OP para o QR. Retorna null se o segredo não estiver
    configurado — a ficha segue funcionando sem QR até o operador setar
    OP_TOKEN_SECRET/OP_BASE_URL no painel-config.php (Plano 104). */
function op_url(string $id): ?string {
  $cfg    = $GLOBALS['CFG'] ?? [];
  $secret = (string)($cfg['OP_TOKEN_SECRET'] ?? '');
  $base   = (string)($cfg['OP_BASE_URL'] ?? '');
  if ($secret === '' || $base === '' || $id === '') return null;
  $t = substr(hash_hmac('sha256', $id, $secret), 0, 20);   // 80 bits, inadivinhável
  $sep = (strpos($base, '?') === false) ? '?' : '&';
  return $base . $sep . 'id=' . rawurlencode($id) . '&t=' . $t;
}

$me = current_user();
if (!$me) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
$method = $_SERVER['REQUEST_METHOD'];

// Guard geral: por padrão, só quem tem o recurso 'ficha' entra em QUALQUER ação.
// EXCEÇÃO (2026-07-21, decisão do operador): quem enxerga o Painel Geral pode LER
// UMA ficha para o preview — e só isso. É deliberadamente estreito: vale apenas para
// GET action=get. Toda escrita (save/delete/prioridade/processo/ajustar) e a listagem
// continuam exigindo o recurso 'ficha', para o papel 'loja' não ganhar poder de editar
// nem de varrer o acervo de fichas.
$podeFicha   = role_can($me['role'], 'ficha');
$soPreview   = $method === 'GET' && ($_GET['action'] ?? '') === 'get' && role_can($me['role'], 'painel');
if (!$podeFicha && !$soPreview) json_out(['ok' => false, 'message' => 'Sem permissão.'], 403);

if ($method === 'GET' && ($_GET['action'] ?? '') === 'list') {
  $limit    = max(0, (int)($_GET['limit'] ?? 0));
  $limitSql = $limit > 0 ? " LIMIT $limit" : '';
  try {
    // json_extract evita puxar o payload inteiro (pode ter imagens em base64) só p/ mostrar a data de entrega.
    $rows = db()->query("SELECT id, cliente, nome, ref, created_by, updated_at, prioridade, processo, status,
      json_extract(payload, '\$.vals.data_entrega') AS data_entrega,
      json_extract(payload, '\$.vals.data_envio') AS data_envio,
      json_extract(payload, '\$.brand')       AS brand,
      json_extract(payload, '\$.checks.dtf')  AS dtf,
      json_extract(payload, '\$.grade')       AS grade_json
      FROM fichas ORDER BY updated_at DESC$limitSql")->fetchAll();
  } catch (PDOException $e) {
    // json1 indisponível neste SQLite — decodifica o payload no PHP (Plano 053).
    $rows = db()->query("SELECT id, cliente, nome, ref, created_by, updated_at, prioridade, processo, status, payload
      FROM fichas ORDER BY updated_at DESC$limitSql")->fetchAll();
    foreach ($rows as &$r) {
      $payload = json_decode($r['payload'] ?: '{}', true);
      $r['data_entrega'] = $payload['vals']['data_entrega'] ?? null;
      $r['data_envio'] = $payload['vals']['data_envio'] ?? null;
      $r['brand'] = $payload['brand'] ?? null;
      $r['dtf']   = !empty($payload['checks']['dtf']) ? 1 : 0;
      $r['grade_json'] = json_encode($payload['grade'] ?? [], JSON_UNESCAPED_UNICODE);
      unset($r['payload']);
    }
    unset($r);
  }
  foreach ($rows as &$r) $r['processo'] = json_decode($r['processo'] ?: '{}', true) ?: [];
  unset($r);
  // normaliza: json_extract devolve 1/0/null; o fallback PHP devolve bool. O front
  // precisa de um formato só. Ficha sem `brand` é Emaús (o padrão histórico).
  foreach ($rows as &$r) {
    $r['brand'] = ($r['brand'] ?? 'emaus') === 'walk' ? 'walk' : 'emaus';
    $r['dtf']   = !empty($r['dtf']);
  }
  unset($r);

  // Plano 210: a lista da aba Produção passa a mostrar "quanto tinha que fazer ×
  // quanto fez" por etapa. Uma query só para todas as fichas (mesmo agregado que
  // api/producao.php já faz) — não é N+1.
  $acc = [];
  foreach (db()->query('SELECT ficha_id, etapa,
                          COALESCE(SUM(CASE WHEN tamanho >= 0 THEN qtd ELSE 0 END), 0) AS por_tam,
                          COALESCE(SUM(qtd), 0) AS total
                        FROM producao_apontamentos GROUP BY ficha_id, etapa')->fetchAll() as $a) {
    $acc[$a['ficha_id']][$a['etapa']] = ['por_tam' => (int)$a['por_tam'], 'total' => (int)$a['total']];
  }
  foreach ($rows as &$r) {
    $grade = json_decode((string)($r['grade_json'] ?? ''), true);
    $meta = 0;
    foreach ((array)$grade as $linha) {
      foreach ((array)$linha as $v) { if ($v !== null && $v !== '' && (int)$v > 0) $meta += (int)$v; }
    }
    // produto Emaús sem grade: o Corte define a meta (mesma regra de api/op.php)
    if ($meta === 0) $meta = (int)($acc[$r['id']]['corte']['total'] ?? 0);
    $r['meta'] = $meta;

    // ⚠️ As etapas vêm de etapas_da_ficha(), NÃO de array_keys($r['processo']).
    // O QR grava quantidade sem marcar `done` (api/op.php action=apontar não toca em
    // `processo`), então uma etapa com 30 peças apontadas e ainda não confirmada NÃO
    // tem chave em `processo` — e é justamente a etapa que a caixa de conclusão abre.
    // Iterar sobre `processo` devolveria apontado=0 e o delta somaria em cima: o
    // total DOBRA. Este é o furo do commit 30bbfcd, por outro caminho.
    $paraEtapas = ['brand' => $r['brand'], 'checks' => ['dtf' => $r['dtf']]];
    $r['feito'] = []; $r['apontado'] = [];
    foreach (array_keys(etapas_da_ficha($paraEtapas)) as $e) {
      $n = $acc[$r['id']][$e] ?? ['por_tam' => 0, 'total' => 0];
      $r['feito'][$e]    = conta_da_etapa($r['processo'], $e, $n['por_tam'], $n['total'], $meta);
      $r['apontado'][$e] = $n['total'];    // CRU — é a base do delta na caixa de conclusão
    }
    unset($r['grade_json']);
  }
  unset($r);

  $total = (int)db()->query('SELECT COUNT(*) FROM fichas')->fetchColumn();
  json_out(['ok' => true, 'fichas' => $rows, 'total' => $total]);
}

if ($method === 'GET' && ($_GET['action'] ?? '') === 'get') {
  $id = (string)($_GET['id'] ?? '');
  $st = db()->prepare('SELECT * FROM fichas WHERE id=?'); $st->execute([$id]); $f = $st->fetch();
  if (!$f) json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);
  $f['payload'] = json_decode($f['payload'], true) ?: [];
  // remonta as imagens dentro do payload (elas moram em coluna própria — inc/db.php).
  // Só sobrescreve se a coluna tiver algo: ficha ainda não migrada guarda as imagens
  // no próprio payload e não pode perdê-las.
  $imgs = json_decode($f['images'] ?? '{}', true);
  if (is_array($imgs) && $imgs) $f['payload']['images'] = $imgs;
  unset($f['images']);
  /* op_url só para quem tem o recurso 'ficha' (plano 174). O `t=` dentro dessa URL
     é a CREDENCIAL de escrita da OP: api/op.php declara no cabeçalho que não usa
     login nem CSRF e que a autorização é o token — e aceita `confirmar` e `apontar`,
     que gravam etapa e quantidade produzida. Entregá-lo no preview de leitura
     contradizia o comentário da própria exceção acima, que existe para o papel
     'loja' NÃO ganhar poder de editar. */
  $f['op_url']  = $podeFicha ? op_url($f['id']) : null;
  json_out(['ok' => true, 'ficha' => $f]);
}

// ---- ajuste manual de quantidade (só admin/analítico) ----
// GET ?action=producao&id=... → totais produzidos por etapa/tamanho + modelo (p/ o editor da ficha)
if ($method === 'GET' && ($_GET['action'] ?? '') === 'producao') {
  if (!tem_papel($me['role'], ['admin', 'gestor'])) json_out(['ok' => false, 'message' => 'Sem permissão.'], 403);   // Plano 255
  $id = (string)($_GET['id'] ?? '');
  $st = db()->prepare('SELECT etapa, tamanho, SUM(qtd) q FROM producao_apontamentos WHERE ficha_id=? GROUP BY etapa, tamanho');
  $st->execute([$id]);
  $prod = [];
  foreach ($st as $r) $prod[$r['etapa']][(int)$r['tamanho']] = (int)$r['q'];
  $fr = db()->prepare('SELECT payload FROM fichas WHERE id=?'); $fr->execute([$id]); $f = $fr->fetch();
  if (!$f) json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);
  $payload = json_decode($f['payload'] ?: '{}', true) ?: [];
  // Plano 216: a grade vai junto porque o modal "Ajustar" precisa mostrar o número
  // PRESUMIDO por tamanho (etapa concluída sem lançar tamanho conta a grade da ficha —
  // regra do plano 210). O payload já está decodificado aqui; é só não descartá-lo.
  json_out(['ok' => true, 'produzido' => $prod, 'modelo' => modelo_da_ficha($payload),
            'grade' => $payload['grade'] ?? []]);
}

if ($method !== 'POST') json_out(['ok' => false], 405);

$b = body_json();
if (!csrf_check($b['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);
$action = $b['action'] ?? '';

if ($action === 'save') {
  $payload = $b['payload'] ?? null;
  if (!is_array($payload)) json_out(['ok' => false, 'message' => 'Ficha vazia.'], 422);
  $id   = (string)($b['id'] ?? '') ?: ('f' . bin2hex(random_bytes(6)));
  $vals = $payload['vals'] ?? [];
  // as imagens vão para coluna própria (ver inc/db.php): o payload é lido inteiro,
  // de todas as fichas, por api/producao.php e api/op.php, que só querem
  // grade/entrega/modelo. O action=get remonta payload.images na volta.
  $imgs = $payload['images'] ?? [];
  unset($payload['images']);
  $json = json_encode($payload, JSON_UNESCAPED_UNICODE);
  $jimg = json_encode(is_array($imgs) ? $imgs : [], JSON_UNESCAPED_UNICODE);
  if (strlen($json) + strlen($jimg) > 8 * 1024 * 1024) json_out(['ok' => false, 'message' => 'Ficha grande demais (imagens muito pesadas).'], 413);
  $pr = (int)($b['prioridade'] ?? 3); $prioridade = in_array($pr, [1, 2, 3], true) ? $pr : 3;

  $exists = db()->prepare('SELECT 1 FROM fichas WHERE id=?'); $exists->execute([$id]);
  if ($exists->fetch()) {
    // processo/status (andamento de produção) são independentes do conteúdo — não tocamos aqui.
    db()->prepare("UPDATE fichas SET cliente=?, nome=?, ref=?, payload=?, images=?, prioridade=?, updated_at=datetime('now') WHERE id=?")
        ->execute([$vals['cliente'] ?? '', $vals['nome'] ?? '', $vals['ref'] ?? '', $json, $jimg, $prioridade, $id]);
  } else {
    db()->prepare('INSERT INTO fichas (id, cliente, nome, ref, payload, images, created_by, prioridade) VALUES (?,?,?,?,?,?,?,?)')
        ->execute([$id, $vals['cliente'] ?? '', $vals['nome'] ?? '', $vals['ref'] ?? '', $json, $jimg, $me['email'], $prioridade]);
  }
  audit('ficha_save', $me['email'], $id);
  json_out(['ok' => true, 'id' => $id, 'op_url' => op_url($id)]);
}

if ($action === 'delete') {
  $id = (string)($b['id'] ?? '');
  /* Plano 197 — a ficha e os apontamentos dela caem JUNTOS, numa transação.
     Sem isto, `producao_apontamentos` guardava as linhas de uma OP que não existe
     mais, e api/producao.php somava as duas coisas de jeitos diferentes: por_setor
     e serie varrem a tabela inteira (linhas 47-60) e continuavam contando as peças;
     a lista `ops` faz JOIN com fichas (linha 122) e a OP sumia. Dois números da
     mesma tela deixavam de fechar, para sempre, sem erro nenhum — e a meta do dia
     é rateada em cima deles (producao.php:213-220).

     Não é FOREIGN KEY porque o SQLite não permite acrescentar FK a tabela que já
     existe: exigiria recriar producao_apontamentos e copiar os apontamentos reais
     da fábrica. Risco desproporcional para o que três linhas resolvem.

     Transação porque são dois DELETEs: falha no meio (timeout, disco) deixaria a
     ficha apagada e os apontamentos vivos — exatamente o estado que estamos
     consertando. Mesmo idioma da transação do webhook (inc/clientes_db.php:259). */
  $pdo = db();
  $pdo->beginTransaction();
  try {
    $ex = $pdo->prepare('SELECT 1 FROM fichas WHERE id=?');
    $ex->execute([$id]);
    if (!$ex->fetchColumn()) {
      $pdo->rollBack();
      json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);
    }
    $st = $pdo->prepare('DELETE FROM producao_apontamentos WHERE ficha_id=?');
    $st->execute([$id]);
    $apontamentos = $st->rowCount();
    $pdo->prepare('DELETE FROM fichas WHERE id=?')->execute([$id]);
    $pdo->commit();
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;
  }
  audit('ficha_delete', $me['email'], "$id (apontamentos removidos: $apontamentos)");
  json_out(['ok' => true, 'apontamentos_removidos' => $apontamentos]);
}

if ($action === 'prioridade') {
  $id = (string)($b['id'] ?? '');
  $pr = (int)($b['prioridade'] ?? 0);
  if (!in_array($pr, [1, 2, 3], true)) json_out(['ok' => false, 'message' => 'Prioridade inválida.'], 422);
  db()->prepare("UPDATE fichas SET prioridade=?, updated_at=datetime('now') WHERE id=?")->execute([$pr, $id]);
  audit('ficha_prioridade', $me['email'], "$id $pr");
  json_out(['ok' => true]);
}

if ($action === 'processo') {
  $id    = (string)($b['id'] ?? '');
  $etapa = (string)($b['etapa'] ?? '');
  $done  = !empty($b['done']);

  $st = db()->prepare('SELECT processo, payload FROM fichas WHERE id=?'); $st->execute([$id]); $row = $st->fetch();
  if (!$row) json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);

  $payload = json_decode($row['payload'] ?: '{}', true) ?: [];
  if (!isset(etapas_da_ficha($payload)[$etapa])) json_out(['ok' => false, 'message' => 'Etapa inválida.'], 422);

  $p = json_decode($row['processo'] ?: '{}', true) ?: [];
  $prev = is_array($p[$etapa] ?? null) ? $p[$etapa] : [];
  if ($done) {
    $p[$etapa] = ['done' => true, 'ts' => gmdate('c'), 'por' => (trim((string)($me['name'] ?? '')) ?: $me['email'])];
    if (!empty($prev['obs'])) $p[$etapa]['obs'] = $prev['obs'];
  } else {
    if (!empty($prev['obs'])) $p[$etapa] = ['obs' => $prev['obs']];
    else unset($p[$etapa]);
  }

  // Decisão do operador (2026-07-21): CHEGOU NO FIM DA ESTEIRA = concluída. Reversível:
  // desmarcar a etapa final reabre. Plano 199: a regra era COPIADA em 3 lugares e agora
  // mora só em status_da_ficha() (inc/etapas.php). Para a Walk o fim é 'envio'.
  $status = status_da_ficha($payload, $p);

  db()->prepare("UPDATE fichas SET processo=?, status=?, updated_at=datetime('now') WHERE id=?")
      ->execute([json_encode($p, JSON_UNESCAPED_UNICODE), $status, $id]);
  audit('ficha_processo', $me['email'], "$id $etapa " . ($done ? 'ok' : 'off'));
  json_out(['ok' => true, 'processo' => $p, 'status' => $status]);
}

if ($action === 'etapa_meta') {
  // Plano 054: grava observação e/ou corrige a data de uma etapa. Data só vale
  // para etapa já concluída (done). Observação vale para qualquer etapa.
  $id    = (string)($b['id'] ?? '');
  $etapa = (string)($b['etapa'] ?? '');

  $st = db()->prepare('SELECT processo, payload FROM fichas WHERE id=?'); $st->execute([$id]); $row = $st->fetch();
  if (!$row) json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);

  $payload = json_decode($row['payload'] ?: '{}', true) ?: [];
  if (!isset(etapas_da_ficha($payload)[$etapa])) json_out(['ok' => false, 'message' => 'Etapa inválida.'], 422);

  $p   = json_decode($row['processo'] ?: '{}', true) ?: [];
  $cur = is_array($p[$etapa] ?? null) ? $p[$etapa] : [];

  // data (opcional): 'YYYY-MM-DD'. Só aplica se a etapa está concluída.
  if (array_key_exists('data', $b)) {
    $data = trim((string)$b['data']);
    if ($data !== '') {
      if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $data, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1]))
        json_out(['ok' => false, 'message' => 'Data inválida.'], 422);
      if (empty($cur['done']))
        json_out(['ok' => false, 'message' => 'Só dá para datar uma etapa já concluída.'], 422);
      $cur['ts'] = $data . 'T12:00:00+00:00';
    }
  }

  // observação (opcional). Vazio limpa a observação.
  if (array_key_exists('texto', $b)) {
    $texto = trim((string)$b['texto']);
    if (mb_strlen($texto) > 500) json_out(['ok' => false, 'message' => 'Observação muito longa (máx. 500).'], 422);
    if ($texto === '') unset($cur['obs']);
    else $cur['obs'] = $texto;
  }

  // etapa sem 'done' e sem 'obs' → remove a chave; senão grava.
  if (empty($cur['done']) && empty($cur['obs'])) unset($p[$etapa]);
  else $p[$etapa] = $cur;

  // Decisão do operador (2026-07-21): CHEGOU NO FIM DA ESTEIRA = concluída. Reversível:
  // desmarcar a etapa final reabre. Plano 199: a regra era COPIADA em 3 lugares e agora
  // mora só em status_da_ficha() (inc/etapas.php). Para a Walk o fim é 'envio'.
  $status = status_da_ficha($payload, $p);

  db()->prepare("UPDATE fichas SET processo=?, status=?, updated_at=datetime('now') WHERE id=?")
      ->execute([json_encode($p, JSON_UNESCAPED_UNICODE), $status, $id]);
  audit('ficha_etapa_meta', $me['email'], "$id $etapa");
  json_out(['ok' => true, 'processo' => $p, 'status' => $status]);
}

// POST {action:'ajustar', id, etapa, ajustes:{tamanho:delta}, obs?} — grava delta com sinal (piso 0)
if ($action === 'ajustar') {
  if (!tem_papel($me['role'], ['admin', 'gestor'])) json_out(['ok' => false, 'message' => 'Sem permissão (só admin/gestor).'], 403);   // Plano 255
  $id      = (string)($b['id'] ?? '');
  $etapa   = (string)($b['etapa'] ?? '');
  $ajustes = $b['ajustes'] ?? null;
  $obs     = trim((string)($b['obs'] ?? ''));
  if (!is_array($ajustes) || !$ajustes)      json_out(['ok' => false, 'message' => 'Nada para ajustar.'], 422);
  if (mb_strlen($obs) > 200)                 json_out(['ok' => false, 'message' => 'Motivo muito longo (máx. 200).'], 422);

  // Plano 199: a etapa válida depende da ficha (Walk troca 'estoque' por
  // 'finalizado'+'envio'); precisa do payload para saber quais valem aqui.
  // Plano 228: passa a ler `processo` também — o avanço de etapa no fim desta ação
  // precisa dele.
  $st = db()->prepare('SELECT payload, processo FROM fichas WHERE id=?'); $st->execute([$id]);
  $fr = $st->fetch();
  if (!$fr) json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);
  $payload = json_decode($fr['payload'] ?: '{}', true) ?: [];
  if (!isset(etapas_da_ficha($payload)[$etapa])) json_out(['ok' => false, 'message' => 'Etapa inválida.'], 422);

  // total atual por tamanho nesta etapa (soma de todas as linhas) — p/ o piso 0
  $cur = [];
  $q = db()->prepare('SELECT tamanho, SUM(qtd) s FROM producao_apontamentos WHERE ficha_id=? AND etapa=? GROUP BY tamanho');
  $q->execute([$id, $etapa]);
  foreach ($q as $r) $cur[(int)$r['tamanho']] = (int)$r['s'];

  // Plano 208: valida TUDO antes de gravar QUALQUER coisa — a ajustar não abre
  // transação, então um json_out no meio do laço de INSERT deixaria metade aplicada
  // (o teto de 5000 já tinha esse defeito). Mesmo espírito do comentário
  // "valida ANTES de gravar qualquer coisa" em api/op.php.
  // O teto de índice vem do MODELO: infantil tem 8 tamanhos, adulto 7. Antes era um
  // literal de 7 colunas que DESCARTAVA o 8º devolvendo ok:true com `aplicados`
  // menor — erro invisível. Agora é 422. O -1 é o balde "Total (QR)".
  $maxC = tamanhos_colunas(modelo_da_ficha($payload));
  foreach ($ajustes as $c => $delta) {
    if (!is_numeric($c) || (int)$c < -1 || (int)$c >= $maxC) json_out(['ok' => false, 'message' => 'Tamanho inválido para esta ficha.'], 422);
    if (abs((int)$delta) > 5000)                             json_out(['ok' => false, 'message' => 'Ajuste fora do limite (máx. 5000 por tamanho).'], 422);
  }

  $ins = db()->prepare('INSERT INTO producao_apontamentos (ficha_id, etapa, linha, tamanho, qtd, por, ts, dia, ip, obs) VALUES (?,?,0,?,?,?,?,?,?,?)');
  $por = trim((string)($me['name'] ?? '')) ?: $me['email'];
  $ts  = gmdate('c'); $dia = date('Y-m-d'); $ip = client_ip();
  $aplicados = 0;
  foreach ($ajustes as $c => $delta) {
    $c = (int)$c; $delta = (int)$delta;
    if ($delta === 0) continue;
    $atual = $cur[$c] ?? 0;
    if ($delta < 0 && $atual + $delta < 0) $delta = -$atual;   // piso 0: nunca abaixo de zero
    if ($delta === 0) continue;
    $ins->execute([$id, $etapa, $c, $delta, $por, $ts, $dia, $ip, $obs !== '' ? $obs : 'ajuste manual']);
    $aplicados++;
  }

  $prod = [];
  $q2 = db()->prepare('SELECT tamanho, SUM(qtd) s FROM producao_apontamentos WHERE ficha_id=? AND etapa=? GROUP BY tamanho');
  $q2->execute([$id, $etapa]);
  foreach ($q2 as $r) $prod[(int)$r['tamanho']] = (int)$r['s'];
  audit('ficha_ajuste', $me['email'], "$id $etapa aplicados=$aplicados");

  /* ================= Plano 228: o ajuste manual também avança a etapa =================
     O plano 226 fez o setor que bate a meta passar a ficha adiante, mas ligou isso
     SÓ em api/op.php — os dois caminhos do QR. Este aqui, o ajuste manual da Ficha
     Técnica, gravava os apontamentos e parava: a peça era contada, a meta era batida,
     e o card não saía da coluna no Kanban de Processos. Era o "mesmo mudando
     manualmente em produção em ficha técnica" que o operador relatou em 2026-08-13.

     Mesma regra, mesma função — não uma cópia. avanca_etapa_se_bateu_meta() é quem
     decide, e ela já protege sozinha os casos que não devem avançar: ficha sem grade
     (não há meta declarada), etapa final (quem conclui é status_da_ficha) e reentrada
     (a guarda de idempotência).

     ZERAR: a próxima etapa NÃO ganha entrada em `processo` de propósito — ela nasce
     sem apontamento nenhum, ou seja, em zero. É isso que faz o setor seguinte começar
     do zero e ter de refazer todas as peças que o anterior terminou. */
  $processo    = json_decode($fr['processo'] ?: '{}', true) ?: [];
  $totais      = producao_totais(producao_por_etapa(db(), $id));
  $metaTotal   = meta_total_da_ficha($payload, $totais['corte'] ?? 0);
  $porQuem     = trim((string)($me['name'] ?? '')) ?: $me['email'];
  $avancouPara = avanca_etapa_se_bateu_meta($processo, $payload, $etapa, $totais[$etapa] ?? 0, $metaTotal, $porQuem);
  $status      = null;
  if ($avancouPara !== null) {
    /* Grava `status` junto: sem isso uma ficha que avançasse para a etapa final pelo
       ajuste manual mudaria de coluna com o status velho, e a lista de fichas e o
       Kanban passariam a discordar. api/op.php só atualiza `processo` porque lá o
       avanço nunca alcança a etapa final (a função retorna null nela). */
    $status = status_da_ficha($payload, $processo);
    db()->prepare("UPDATE fichas SET processo=?, status=?, updated_at=datetime('now') WHERE id=?")
        ->execute([json_encode($processo, JSON_UNESCAPED_UNICODE), $status, $id]);
    audit('ficha_avanco_auto', $me['email'],
          "$id $etapa -> $avancouPara (feito=" . ($totais[$etapa] ?? 0) . " meta=$metaTotal)");
  }

  json_out(['ok' => true, 'etapa' => $etapa, 'aplicados' => $aplicados, 'totais' => $prod,
            'avancou_para' => $avancouPara, 'processo' => $processo, 'status' => $status]);
}

json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
