<?php
/* api/metas.php — números do Sistema de Metas (Plano 069), tudo calculado no
   SERVIDOR a partir do banco local de pedidos (Plano 060/061). Determinístico:
   sem IA/chat — só SUM/COUNT/AVG + divisão. SOMENTE LEITURA.
   Não recebe NENHUM parâmetro do cliente (SQL 100% estática, sem input do GET).
   Papel: gestao (mesma regra de api/clientes.php). Retorna:
     serie_anual, serie_mensal, ticket_medio{geral,por_estado,por_cidade},
     realizado{dia,semana,mes,dia_do_mes,dias_no_mes}, meta_anual_base.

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

$pdo = clientes_db();
if (!$pdo) { echo json_encode(['ok' => false, 'status' => 'awaiting', 'error' => 'banco de clientes ainda não publicado']); exit; }

$PAGA = PEDIDO_PAGO_SQL;   // fonte única: inc/clientes_db.php (era esta string copiada aqui)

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

json_out([
  'ok' => true,
  'serie_anual'     => $serie_anual,
  'serie_mensal'    => $serie_mensal,
  'ticket_medio'    => ['geral' => $ticket_geral, 'por_estado' => $por_estado, 'por_cidade' => $por_cidade],
  'realizado'       => $realizado,
  'meta_anual_base' => $meta_anual_base,
  'gerado_em'       => gmdate('c'),
]);
