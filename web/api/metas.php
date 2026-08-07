<?php
/* api/metas.php — números do Sistema de Metas (Plano 069), tudo calculado no
   SERVIDOR a partir do banco local de pedidos (Plano 060/061). Determinístico:
   sem IA/chat — só SUM/COUNT/AVG + divisão. SOMENTE LEITURA.
   Papel: metas (admin/analitico/loja — plano 159). Retorna:
     serie_anual, serie_mensal, ticket_medio{geral,por_estado,por_cidade},
     realizado{dia,semana,mes,dia_do_mes,dias_no_mes}, meta_anual_base.

   PARÂMETROS (plano 162): até aqui este arquivo não recebia NADA do cliente, e a
   nota antiga dizia "SQL 100% estática". Deixou de ser verdade, de propósito: o
   operador precisava de "faturamento de julho de 2025" e não tinha como pedir —
   só existiam Hoje/Semana/Mês e o total por ano. Agora `?de=&ate=` (YYYY-MM-DD,
   VALIDADOS por formato e por checkdate antes de qualquer uso, e sempre por
   bindValue) acrescentam o bloco `periodo`. Sem eles, a resposta é idêntica à de
   antes — nada do que já existia mudou de forma.

   Filtro "PAGO" ($PAGA) — reunião pediu SÓ venda aprovada/paga (exclui cancelado
   E pendente E estorno). Confirmado no DISTINCT situacao do banco real (2026-07):
     CONTA como pago: "Pedido Entregue", "Pedido Enviado", "Pedido Pago",
       "Pedido em separação", "Faturado", "Pedido pronto para retirada", "Em produção".
     NÃO conta: "Pedido Cancelado" (cancelado=1), "Pagamento devolvido",
       "Pagamento devolvido - sem retorno de item", "Pagamento em chargeback",
       "Pagamento em análise", "Aguardando pagamento".
   O blocklist abaixo isola exatamente esse conjunto pago:
     - cancelado = 0                    → tira os cancelados
     - situacao NOT LIKE '%ancelad%'    → tira "Pedido Cancelado" (redundante c/ cancelado=0, seguro)
     - situacao NOT LIKE '%agamento%'   → tira TODO estado de "Pagamento ..." não concluído
       (devolvido/chargeback/análise) e "Aguardando pagamento". "Pedido Pago" NÃO
       contém "agamento" (é "Pago"), então continua contando. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
// Plano 159: Metas virou recurso próprio (deixou de ser sub-aba da Gestão).
// GESTAO_SUB['metas'] tinha EXATAMENTE ['admin','analitico','loja'], e ACCESS['metas']
// tem os mesmos três — a troca é neutra em permissão.
if (!role_can($u['role'], 'metas')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

session_write_close();   // Plano 206: só leitura daqui pra baixo — ver a nota em api/clientes.php

$pdo = clientes_db();
if (!$pdo) { echo json_encode(['ok' => false, 'status' => 'awaiting', 'error' => 'banco de clientes ainda não publicado']); exit; }

$PAGA = PEDIDO_PAGO_SQL;   // fonte única: inc/clientes_db.php (era esta string copiada aqui)

/* ---------- período livre (plano 162) ----------
   Responde "quanto faturei em <mês/ano/intervalo>", que era a pergunta que obrigava
   o operador a pedir relatório na mão. Junto vem o MESMO intervalo um ano antes:
   faturamento de um mês sozinho é um número sem régua — com o ano anterior ao lado
   vira informação. E vem a série (por dia até 45 dias, por mês acima disso), para a
   tela desenhar sem precisar de uma segunda chamada. */
function metas_dia(?string $v): ?string {
  $v = trim((string) $v);
  if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m)) return null;
  return checkdate((int) $m[2], (int) $m[3], (int) $m[1]) ? $v : null;
}
/** mesma data um ano antes; 29/02 vira 28/02 (checkdate rejeitaria) */
function metas_ano_antes(string $d): string {
  $ano = ((int) substr($d, 0, 4)) - 1;
  $mes = (int) substr($d, 5, 2); $dia = (int) substr($d, 8, 2);
  if (!checkdate($mes, $dia, $ano)) $dia = (int) date('t', mktime(0, 0, 0, $mes, 1, $ano));
  return sprintf('%04d-%02d-%02d', $ano, $mes, $dia);
}
/** agregado de um intervalo, com o MESMO predicado de pago do resto do painel */
function metas_periodo(PDO $pdo, string $PAGA, string $de, string $ate): array {
  $st = $pdo->prepare("
    SELECT COUNT(*)                                                     AS pedidos,
           SUM(CASE WHEN $PAGA THEN 1 ELSE 0 END)                       AS finalizados,
           SUM(CASE WHEN $PAGA THEN valor_total ELSE 0 END)             AS receita,
           SUM(CASE WHEN $PAGA THEN valor_subtotal ELSE 0 END)          AS subtotal,
           SUM(CASE WHEN $PAGA THEN COALESCE(valor_envio,0) ELSE 0 END) AS envio,
           SUM(CASE WHEN $PAGA THEN valor_desconto ELSE 0 END)          AS desconto,
           COUNT(DISTINCT CASE WHEN $PAGA THEN cliente_id END)          AS clientes
      FROM pedidos
     WHERE substr(data_criacao,1,10) >= :de AND substr(data_criacao,1,10) <= :ate");
  $st->bindValue(':de', $de); $st->bindValue(':ate', $ate); $st->execute();
  $r = $st->fetch() ?: [];
  $fin = (int) ($r['finalizados'] ?? 0);
  return ['de' => $de, 'ate' => $ate,
          'pedidos' => (int) ($r['pedidos'] ?? 0), 'finalizados' => $fin,
          'receita' => (float) ($r['receita'] ?? 0), 'subtotal' => (float) ($r['subtotal'] ?? 0),
          'envio' => (float) ($r['envio'] ?? 0), 'desconto' => (float) ($r['desconto'] ?? 0),
          'clientes' => (int) ($r['clientes'] ?? 0),
          'ticket' => $fin > 0 ? round(((float) $r['receita']) / $fin, 2) : 0.0];
}

$pDe = metas_dia($_GET['de'] ?? null);
$pAte = metas_dia($_GET['ate'] ?? null);
$periodo = null;
if ($pDe !== null && $pAte !== null) {
  if ($pDe > $pAte) { $tmp = $pDe; $pDe = $pAte; $pAte = $tmp; }   // invertido: conserta em vez de errar
  $dias = (strtotime($pAte) - strtotime($pDe)) / 86400;
  $porMes = $dias > 45;
  $chave = $porMes ? "substr(data_criacao,1,7)" : "substr(data_criacao,1,10)";
  $sSt = $pdo->prepare("
    SELECT $chave AS chave,
           SUM(CASE WHEN $PAGA THEN valor_total ELSE 0 END) AS receita,
           SUM(CASE WHEN $PAGA THEN 1 ELSE 0 END)           AS pedidos
      FROM pedidos
     WHERE substr(data_criacao,1,10) >= :de AND substr(data_criacao,1,10) <= :ate
     GROUP BY chave ORDER BY chave");
  $sSt->bindValue(':de', $pDe); $sSt->bindValue(':ate', $pAte); $sSt->execute();
  $serie = [];
  foreach ($sSt as $r) $serie[] = ['chave' => $r['chave'], 'receita' => (float) $r['receita'], 'pedidos' => (int) $r['pedidos']];

  $periodo = metas_periodo($pdo, $PAGA, $pDe, $pAte)
           + ['granularidade' => $porMes ? 'mes' : 'dia', 'serie' => $serie,
              'comparativo' => metas_periodo($pdo, $PAGA, metas_ano_antes($pDe), metas_ano_antes($pAte))];
}

// --- série anual (contexto "média do ano"): 1 linha por ano ---
$serie_anual = [];
foreach ($pdo->query("
  SELECT substr(data_criacao,1,4) AS ano, SUM(valor_total) AS receita, COUNT(*) AS pedidos
  FROM pedidos WHERE $PAGA GROUP BY ano ORDER BY ano
") as $r) {
  $serie_anual[] = ['ano' => $r['ano'], 'receita' => (float)$r['receita'], 'pedidos' => (int)$r['pedidos']];
}

// --- série mensal (últimos ~13 meses) ---
$serie_mensal = [];
foreach ($pdo->query("
  SELECT substr(data_criacao,1,7) AS mes, SUM(valor_total) AS receita, COUNT(*) AS pedidos
  FROM pedidos WHERE $PAGA AND substr(data_criacao,1,7) >= strftime('%Y-%m','now','-12 months')
  GROUP BY mes ORDER BY mes
") as $r) {
  $serie_mensal[] = ['mes' => $r['mes'], 'receita' => (float)$r['receita'], 'pedidos' => (int)$r['pedidos']];
}

// --- ticket médio ---
$g = $pdo->query("SELECT AVG(valor_total) AS ticket, SUM(valor_total) AS receita, COUNT(*) AS pedidos FROM pedidos WHERE $PAGA")->fetch();
$ticket_geral = ['ticket' => (float)$g['ticket'], 'receita' => (float)$g['receita'], 'pedidos' => (int)$g['pedidos']];

$por_estado = [];
foreach ($pdo->query("
  SELECT estado, AVG(valor_total) AS ticket, SUM(valor_total) AS receita, COUNT(*) AS pedidos
  FROM pedidos WHERE $PAGA AND estado IS NOT NULL AND estado <> ''
  GROUP BY estado ORDER BY pedidos DESC LIMIT 27
") as $r) {
  $por_estado[] = ['estado' => $r['estado'], 'ticket' => (float)$r['ticket'], 'receita' => (float)$r['receita'], 'pedidos' => (int)$r['pedidos']];
}

$por_cidade = [];
foreach ($pdo->query("
  SELECT estado, cidade, AVG(valor_total) AS ticket, SUM(valor_total) AS receita, COUNT(*) AS pedidos
  FROM pedidos WHERE $PAGA AND cidade IS NOT NULL AND cidade <> ''
  GROUP BY estado, cidade ORDER BY pedidos DESC LIMIT 30
") as $r) {
  $por_cidade[] = ['estado' => $r['estado'], 'cidade' => $r['cidade'], 'ticket' => (float)$r['ticket'], 'receita' => (float)$r['receita'], 'pedidos' => (int)$r['pedidos']];
}

// --- realizado no período corrente (via date('now','-3 hours')/strftime do SQLite) ---
$rz = $pdo->query("
  SELECT
    SUM(CASE WHEN substr(data_criacao,1,10)=date('now','-3 hours')                              THEN valor_total ELSE 0 END) AS dia_receita,
    SUM(CASE WHEN substr(data_criacao,1,10)=date('now','-3 hours')                              THEN 1           ELSE 0 END) AS dia_pedidos,
    SUM(CASE WHEN date(data_criacao) >= date('now','-3 hours','weekday 0','-6 days')            THEN valor_total ELSE 0 END) AS semana_receita,
    SUM(CASE WHEN date(data_criacao) >= date('now','-3 hours','weekday 0','-6 days')            THEN 1           ELSE 0 END) AS semana_pedidos,
    SUM(CASE WHEN substr(data_criacao,1,7)=strftime('%Y-%m','now','-3 hours')                   THEN valor_total ELSE 0 END) AS mes_receita,
    SUM(CASE WHEN substr(data_criacao,1,7)=strftime('%Y-%m','now','-3 hours')                   THEN 1           ELSE 0 END) AS mes_pedidos,
    strftime('%d','now','-3 hours')                             AS dia_do_mes,
    strftime('%d','now','-3 hours','start of month','+1 month','-1 day')   AS dias_no_mes
  FROM pedidos WHERE $PAGA
")->fetch();
$realizado = [
  'dia'    => ['receita' => (float)$rz['dia_receita'],    'pedidos' => (int)$rz['dia_pedidos']],
  'semana' => ['receita' => (float)$rz['semana_receita'], 'pedidos' => (int)$rz['semana_pedidos']],
  'mes'    => ['receita' => (float)$rz['mes_receita'],    'pedidos' => (int)$rz['mes_pedidos']],
  'dia_do_mes'  => (int)$rz['dia_do_mes'],
  'dias_no_mes' => (int)$rz['dias_no_mes'],
];

// --- base da meta anual: receita paga dos últimos 12 meses ---
$mb = $pdo->query("SELECT SUM(valor_total) AS receita, COUNT(*) AS pedidos FROM pedidos WHERE $PAGA AND data_criacao >= date('now','-3 hours','-12 months')")->fetch();
$meta_anual_base = (float)$mb['receita'];

/* Plano 188 — as metas cadastradas vêm junto para a página não precisar de um
   segundo fetch antes de desenhar o primeiro cartão. Elas vivem no app.sqlite
   (db()), não no banco de pedidos deste arquivo — por isso a chamada separada. */
$metas_cadastradas = [];
try {
  foreach (db()->query("SELECT ano_mes, valor FROM metas_venda") as $r) {
    $metas_cadastradas[$r['ano_mes']] = (float)$r['valor'];
  }
} catch (Throwable $e) {
  // Tabela ainda não migrada (deploy do PHP antes do db_migrate rodar): a página
  // cai na base derivada em vez de quebrar. Mesmo espírito do 'awaiting' acima.
  $metas_cadastradas = [];
}

json_out([
  'ok' => true,
  'serie_anual'     => $serie_anual,
  'serie_mensal'    => $serie_mensal,
  'ticket_medio'    => ['geral' => $ticket_geral, 'por_estado' => $por_estado, 'por_cidade' => $por_cidade],
  'realizado'       => $realizado,
  'periodo'         => $periodo,   // null quando ?de/?ate não vieram (plano 162)
  'meta_anual_base' => $meta_anual_base,
  'metas_cadastradas' => $metas_cadastradas,
  'gerado_em'       => gmdate('c'),
]);
