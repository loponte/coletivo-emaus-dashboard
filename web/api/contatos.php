<?php
/* api/contatos.php — Plano 233: quem já chamou um cliente no WhatsApp fica marcado.
   Dois vendedores (Lari e Allan) trabalham as MESMAS listas (Clientes & Vendas,
   Sugestões de WhatsApp, Leads); sem isto, os dois chamam a mesma pessoa sem saber.

   POST {action:'registrar', cliente_id, cliente_nome?, telefone?, tela, csrf}
     → grava 1 linha com o vendedor da SESSÃO (current_user()), nunca do body.
   GET  ?status=1&ids=a,b,c
     → {ok, status:{<cliente_id>:[{vendedor_nome,primeiro_em}, ...]}} agregado por
       vendedor, com a data do PRIMEIRO contato — para as listas pintarem chips.
   GET  ?lista=1[&vendedor=<nome>][&tela=clientes|sugestoes|leads]
     → clientes já chamados, DEDUPE por cliente (contato mais recente primeiro) +
       totais:{total, por_vendedor:{<nome>: n}} — para a visão "Já chamados".
     → sem `tela` é a visão padrão das 3 telas desde o Plano 246; `&tela=` continua
       aceito por compatibilidade/telemetria.

   Tabela: contatos_whatsapp no app.sqlite (db()), schema em inc/db.php (db_migrate).
   NUNCA escreve no clientes.sqlite — aquele é espelho da Loja Integrada (webhook).

   Papel: quem OPERA as listas de contato (roles.php: GESTAO_SUB['sugestoes'|'leads'] =
   admin, gestor, vendedor).
   Plano 252: checa via pode_gestao_ou_vendas()+gestao_sub_can() — fonte única — e não uma
   lista solta aqui.
   Plano 257: 'clientes' SAIU dessa conta. As três listas tinham os mesmos papéis, então
   incluí-la nunca fez diferença — até mídia e `anuncios` ganharem Clientes & Vendas. Este
   endpoint devolve TELEFONE de cliente em ?lista=1, e telefone é justamente o que a
   listagem de clientes não manda para ninguém (só a ficha, restrita a admin/gestor/
   vendedor). Ler daqui seria a porta dos fundos da PII, e escrever seria mexer no caderno
   de chamadas dos vendedores. Para os três papéis de venda, NADA mudou. */
require_once __DIR__ . '/../inc/bootstrap.php';

const CONTATOS_TELAS = ['clientes', 'sugestoes', 'leads'];

/* As telas cuja PERMISSÃO abre este endpoint. Subconjunto de CONTATOS_TELAS de
   propósito — ver a nota do Plano 257 no cabeçalho. A `tela` GRAVADA continua sendo
   qualquer uma das três: quem pode chamar, chama de qualquer uma das listas. */
const CONTATOS_TELAS_PERMISSAO = ['sugestoes', 'leads'];

function contatos_pode(array $u): bool {
  if (!pode_gestao_ou_vendas($u['role'])) return false;
  foreach (CONTATOS_TELAS_PERMISSAO as $t) if (gestao_sub_can($u['role'], $t)) return true;
  return false;
}

/** só dígitos — mesmo padrão de normalização de telefone usado no resto do painel */
function contatos_norm_tel($v): ?string {
  $d = preg_replace('/\D+/', '', (string) $v);
  return $d !== '' ? $d : null;
}

$u = current_user();
if (!$u) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!contatos_pode($u)) json_out(['ok' => false, 'message' => 'Sem acesso.'], 403);

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  $b = body_json();
  if (!csrf_check($b['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);
  $action = $b['action'] ?? '';

  if ($action === 'registrar') {
    $clienteId = trim((string) ($b['cliente_id'] ?? ''));
    if ($clienteId === '') json_out(['ok' => false, 'message' => 'cliente_id é obrigatório.'], 400);

    $tela = (string) ($b['tela'] ?? '');
    if (!in_array($tela, CONTATOS_TELAS, true)) json_out(['ok' => false, 'message' => 'tela inválida.'], 400);

    $clienteNome = trim((string) ($b['cliente_nome'] ?? '')) ?: null;
    $telefone    = contatos_norm_tel($b['telefone'] ?? '');

    // vendedor SEMPRE da sessão — nunca aceitar uid/nome vindo do body (spoof trivial)
    db()->prepare('INSERT INTO contatos_whatsapp
        (cliente_id, cliente_nome, telefone, tela, vendedor_uid, vendedor_nome, criado_em)
        VALUES (?,?,?,?,?,?,?)')
      ->execute([$clienteId, $clienteNome, $telefone, $tela, (string) $u['id'], $u['name'] ?: $u['email'], gmdate('c')]);

    json_out(['ok' => true]);
  }

  // Plano 238 — "cliquei no WhatsApp errado": desfazer o "já chamou". Plano 258: admin,
  // gestor E vendedor podem indicar outro vendedor via `vendedor_uid`; quem não é nenhum
  // dos três (mídia não chega aqui) tem o campo ignorado —
  // spoof trivial, mesma lógica do vendedor em 'registrar' acima).
  // Apaga TODAS as linhas daquele par (cliente_id, vendedor_uid) — sem soft-delete,
  // é log de coordenação, não contábil (decisão do plano).
  if ($action === 'remover') {
    $clienteId = trim((string) ($b['cliente_id'] ?? ''));
    if ($clienteId === '') json_out(['ok' => false, 'message' => 'cliente_id é obrigatório.'], 400);

    $vendedorUid = (string) $u['id'];
    /* Plano 258 (operador, 01/09/2026): "vendedor pode desfazer o do colega também" — o
       caderno é compartilhado pela Lari e pelo Allan, e o pedido foi "ver e mexer tudo em
       vendas". Antes (plano 238) cada um desfazia só o seu e só o admin indicava outro.
       E `=== 'admin'` era sobra do plano 255: com papéis em CSV ("admin,gestor") nem o
       gestor passava aqui, embora o front lhe mostrasse o botão. tem_papel() resolve os dois. */
    if (tem_papel($u['role'], ['admin', 'gestor', 'vendedor'])) {
      $vendedorUidReq = trim((string) ($b['vendedor_uid'] ?? ''));
      if ($vendedorUidReq !== '') $vendedorUid = $vendedorUidReq;
    }

    $del = db()->prepare('DELETE FROM contatos_whatsapp WHERE cliente_id = ? AND vendedor_uid = ?');
    $del->execute([$clienteId, $vendedorUid]);
    $removidos = $del->rowCount();

    if (function_exists('audit')) {
      audit('contato_wa_removido', $u['email'] ?? null, "cliente_id={$clienteId} vendedor_uid={$vendedorUid} removidos={$removidos}");
    }

    json_out(['ok' => true, 'removidos' => $removidos]);
  }

  json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
}

if ($_SERVER['REQUEST_METHOD'] !== 'GET') json_out(['ok' => false], 405);

session_write_close();   // só leitura daqui pra baixo (mesmo padrão de api/clientes.php)

// ---- GET ?status=1&ids=a,b,c ----
if (!empty($_GET['status'])) {
  $ids = array_values(array_unique(array_filter(array_map('trim', explode(',', (string) ($_GET['ids'] ?? ''))), 'strlen')));
  if (!$ids) json_out(['ok' => true, 'status' => (object) []]);

  $ph = implode(',', array_fill(0, count($ids), '?'));
  $st = db()->prepare("
    SELECT cliente_id, vendedor_uid, vendedor_nome, MIN(criado_em) AS primeiro_em
    FROM contatos_whatsapp
    WHERE cliente_id IN ($ph)
    GROUP BY cliente_id, vendedor_uid, vendedor_nome
    ORDER BY primeiro_em ASC
  ");
  $st->execute($ids);

  $status = [];
  foreach ($st as $r) {
    $status[$r['cliente_id']][] = ['vendedor_nome' => $r['vendedor_nome'], 'vendedor_uid' => $r['vendedor_uid'], 'primeiro_em' => $r['primeiro_em']];
  }
  json_out(['ok' => true, 'status' => (object) $status]);
}

// ---- GET ?lista=1[&vendedor=][&tela=] ----
if (!empty($_GET['lista'])) {
  $vendedor = trim((string) ($_GET['vendedor'] ?? ''));
  $tela     = trim((string) ($_GET['tela'] ?? ''));

  $where = [];
  $args  = [];
  if ($vendedor !== '') { $where[] = 'vendedor_nome = ?'; $args[] = $vendedor; }
  if ($tela !== '') {
    if (!in_array($tela, CONTATOS_TELAS, true)) json_out(['ok' => false, 'message' => 'tela inválida.'], 400);
    $where[] = 'tela = ?'; $args[] = $tela;
  }
  $sqlWhere = $where ? ('WHERE ' . implode(' AND ', $where)) : '';

  /* Dedupe por cliente = a linha mais recente de cada um (independente de quem
     chamou), contato mais recente primeiro. Sem ROW_NUMBER() de propósito: nenhum
     código do painel usa window function hoje e a versão do SQLite do PHP da
     HostGator não está sob nosso controle — MAX(id) (autoincrement = ordem de
     inserção) dá o mesmo resultado, determinístico, em qualquer SQLite. */
  $st = db()->prepare("
    SELECT c.cliente_id, c.cliente_nome, c.telefone, c.tela, c.vendedor_uid, c.vendedor_nome, c.criado_em
    FROM contatos_whatsapp c
    JOIN (
      SELECT MAX(id) AS max_id FROM contatos_whatsapp $sqlWhere GROUP BY cliente_id
    ) x ON x.max_id = c.id
    ORDER BY c.criado_em DESC
  ");
  $st->execute($args);
  $clientes = $st->fetchAll();

  // totais: total de clientes distintos já chamados + quantos cada vendedor chamou
  // (contagem de CLIENTES, não de cliques — um vendedor que chamou 2x a mesma
  // pessoa conta 1). Os filtros de &vendedor/&tela acima JÁ recortam a base.
  $totRow = db()->prepare("SELECT COUNT(*) FROM (
    SELECT cliente_id FROM contatos_whatsapp $sqlWhere GROUP BY cliente_id
  )");
  $totRow->execute($args);
  $total = (int) $totRow->fetchColumn();

  $porVend = [];
  $pv = db()->prepare("
    SELECT vendedor_nome, COUNT(*) AS n FROM (
      SELECT DISTINCT cliente_id, vendedor_nome FROM contatos_whatsapp $sqlWhere
    ) GROUP BY vendedor_nome ORDER BY vendedor_nome
  ");
  $pv->execute($args);
  foreach ($pv as $r) $porVend[$r['vendedor_nome']] = (int) $r['n'];

  json_out(['ok' => true, 'clientes' => $clientes, 'totais' => ['total' => $total, 'por_vendedor' => (object) $porVend]]);
}

json_out(['ok' => false, 'message' => 'Modo desconhecido.'], 400);
