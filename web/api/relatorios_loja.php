<?php
/* api/relatorios_loja.php — os relatórios da Loja Integrada, calculados AQUI, na
   hora, a partir do nosso banco de pedidos. SOMENTE LEITURA (plano 161).

   Por que existe: no admin da LI esses relatórios são assíncronos — a exportação é
   gerada e ENVIADA POR E-MAIL, com teto de 100 mil linhas. O mesmo número está no
   nosso sqlite, atualizado em tempo real pelo webhook de pedido.

   "Finalizado" = PEDIDO_PAGO_SQL (inc/clientes_db.php). Isso NÃO é palpite:
   conferido contra o "Relatório de Vendas por data" da própria LI em 03/08/2026,
   27/07 a 02/08 — 8 de 8 colunas idênticas ao centavo, incluindo Envio, lendo o
   banco de PRODUÇÃO. O predicado que já governa Metas, Cupons e a Loja tem, agora,
   prova externa.

   GET ?tipo=vendas_por_data|resumo|produtos|cupons|utm&de=YYYY-MM-DD&ate=YYYY-MM-DD
   Papel: relatorios (admin/analitico) — relatório cruza faturamento, e a restrição
   é decisão registrada do operador em 03/08/2026 (ver inc/roles.php:25-29). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'relatorios')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

session_write_close();   // Plano 206: só leitura daqui pra baixo — ver a nota em api/clientes.php

$pdo = clientes_db();
if (!$pdo) json_out(['ok' => false, 'status' => 'awaiting', 'error' => 'banco de clientes ainda não publicado']);

/* Datas validadas por FORMATO antes de qualquer uso. Mesmo indo por bindValue, uma
   string fora de 'YYYY-MM-DD' compara errado como TEXTO e devolveria um intervalo
   silenciosamente errado — pior que um erro na cara. */
$reData = '/^\d{4}-\d{2}-\d{2}$/';
$de  = (string) ($_GET['de']  ?? '');
$ate = (string) ($_GET['ate'] ?? '');
if (!preg_match($reData, $de) || !preg_match($reData, $ate)) {
  json_out(['ok' => false, 'error' => 'datas inválidas (use YYYY-MM-DD)'], 400);
}
if (!checkdate((int) substr($de, 5, 2), (int) substr($de, 8, 2), (int) substr($de, 0, 4))
 || !checkdate((int) substr($ate, 5, 2), (int) substr($ate, 8, 2), (int) substr($ate, 0, 4))) {
  json_out(['ok' => false, 'error' => 'datas inválidas'], 400);
}
if ($de > $ate) json_out(['ok' => false, 'error' => 'a data inicial não pode ser maior que a final'], 400);

/* Teto de segurança: 10 anos de "vendas por data" são ~3.650 linhas, tudo bem; já
   "produtos" sem teto varre 144 mil itens. 366 dias cobre qualquer comparação de
   ano contra ano e mantém a consulta barata. */
if ((strtotime($ate) - strtotime($de)) / 86400 > 366) {
  json_out(['ok' => false, 'error' => 'intervalo máximo de 366 dias'], 400);
}

$PAGO = PEDIDO_PAGO_SQL;   // fonte única — NUNCA reescrever o predicado aqui
/* Mesmo predicado com o alias `p.`. Montado por str_replace da constante, e não
   reescrito à mão: reescrever foi exatamente como as duas cópias divergiram da
   primeira vez (ver inc/clientes_db.php:22-25). */
$PAGO_P = str_replace(['cancelado', 'situacao'], ['p.cancelado', 'p.situacao'], PEDIDO_PAGO_SQL);

$tipo = (string) ($_GET['tipo'] ?? 'vendas_por_data');
$bind = fn(PDOStatement $st) => ($st->bindValue(':de', $de) && $st->bindValue(':ate', $ate));

$criterio = 'finalizado = pedido não cancelado e com pagamento concluído — o MESMO critério'
          . ' que a Loja Integrada usa no relatório dela (conferido dia a dia em 03/08/2026)';

// ---------------------------------------------------------------- vendas por data
if ($tipo === 'vendas_por_data') {
  $st = $pdo->prepare("
    SELECT substr(data_criacao,1,10) AS dia,
           COUNT(*)                                                        AS pedidos,
           SUM(CASE WHEN $PAGO THEN 1 ELSE 0 END)                          AS finalizados,
           SUM(CASE WHEN $PAGO THEN valor_subtotal ELSE 0 END)             AS subtotal_fin,
           SUM(CASE WHEN $PAGO THEN COALESCE(valor_envio,0) ELSE 0 END)    AS envio_fin,
           SUM(CASE WHEN $PAGO THEN valor_desconto ELSE 0 END)             AS desconto_fin,
           SUM(CASE WHEN $PAGO THEN valor_total ELSE 0 END)                AS total_fin,
           SUM(CASE WHEN NOT ($PAGO) THEN 1 ELSE 0 END)                    AS nao_fin,
           SUM(CASE WHEN NOT ($PAGO) THEN valor_subtotal ELSE 0 END)       AS subtotal_nfin,
           SUM(CASE WHEN NOT ($PAGO) THEN COALESCE(valor_envio,0) ELSE 0 END) AS envio_nfin,
           SUM(CASE WHEN NOT ($PAGO) THEN valor_desconto ELSE 0 END)       AS desconto_nfin,
           SUM(CASE WHEN NOT ($PAGO) THEN valor_total ELSE 0 END)          AS total_nfin,
           /* quantos pedidos do dia não têm valor de frete registrado. Vai no payload
              para a tela poder pôr '—' em vez de somar zero como se fosse um número. */
           SUM(CASE WHEN valor_envio IS NULL THEN 1 ELSE 0 END)            AS sem_envio,
           /* Recorte OFF (Plano 237): quanto do finalizado do dia veio da loja física
              (Bling) — subconjunto do total acima, não uma soma à parte. */
           SUM(CASE WHEN $PAGO AND origem = 'bling' THEN 1 ELSE 0 END)          AS off_pedidos,
           SUM(CASE WHEN $PAGO AND origem = 'bling' THEN valor_total ELSE 0 END) AS off_receita
      FROM pedidos
     WHERE substr(data_criacao,1,10) >= :de AND substr(data_criacao,1,10) <= :ate
     GROUP BY dia ORDER BY dia");
  $bind($st); $st->execute();
  json_out(['ok' => true, 'tipo' => $tipo, 'de' => $de, 'ate' => $ate,
            'criterio' => $criterio, 'linhas' => $st->fetchAll()]);
}

// ---------------------------------------------------------------------- resumo
if ($tipo === 'resumo') {
  $st = $pdo->prepare("
    SELECT COUNT(*)                                                     AS pedidos,
           SUM(CASE WHEN $PAGO THEN 1 ELSE 0 END)                       AS finalizados,
           SUM(CASE WHEN $PAGO THEN valor_subtotal ELSE 0 END)          AS subtotal_fin,
           SUM(CASE WHEN $PAGO THEN COALESCE(valor_envio,0) ELSE 0 END) AS envio_fin,
           SUM(CASE WHEN $PAGO THEN valor_desconto ELSE 0 END)          AS desconto_fin,
           SUM(CASE WHEN $PAGO THEN valor_total ELSE 0 END)             AS total_fin,
           SUM(CASE WHEN NOT ($PAGO) THEN 1 ELSE 0 END)                 AS nao_fin,
           SUM(CASE WHEN NOT ($PAGO) THEN valor_total ELSE 0 END)       AS total_nfin,
           COUNT(DISTINCT CASE WHEN $PAGO THEN cliente_id END)          AS clientes,
           SUM(CASE WHEN valor_envio IS NULL THEN 1 ELSE 0 END)         AS sem_envio,
           /* Recorte OFF (Plano 237): quanto do finalizado do período veio da loja
              física (Bling) — subconjunto do total acima, não uma soma à parte. */
           SUM(CASE WHEN $PAGO AND origem = 'bling' THEN 1 ELSE 0 END)          AS off_pedidos,
           SUM(CASE WHEN $PAGO AND origem = 'bling' THEN valor_total ELSE 0 END) AS off_receita
      FROM pedidos
     WHERE substr(data_criacao,1,10) >= :de AND substr(data_criacao,1,10) <= :ate");
  $bind($st); $st->execute();
  $r = $st->fetch() ?: [];
  $fin = (int) ($r['finalizados'] ?? 0);
  $r['ticket'] = $fin > 0 ? round(((float) $r['total_fin']) / $fin, 2) : 0.0;
  json_out(['ok' => true, 'tipo' => $tipo, 'de' => $de, 'ate' => $ate,
            'criterio' => $criterio, 'resumo' => $r]);
}

// -------------------------------------------------------------------- produtos
if ($tipo === 'produtos') {
  /* ⚠️ `preco_venda` (preço do MOMENTO da venda, plano 153) está preenchido em
     apenas 8,3% dos itens dos últimos 90 dias no banco de PRODUÇÃO — medido em
     03/08/2026. Por isso a receita vai como informação SECUNDÁRIA, com `sem_preco`
     ao lado, e o relatório é ordenado por QUANTIDADE. Somar preço de hoje para
     preencher o buraco daria um número errado com cara de certo. */
  $st = $pdo->prepare("
    SELECT i.sku, MAX(i.nome_produto)                        AS nome,
           SUM(i.quantidade)                                 AS qtd,
           COUNT(DISTINCT i.pedido_numero)                   AS pedidos,
           SUM(COALESCE(i.preco_subtotal, 0))                AS receita,
           SUM(CASE WHEN i.preco_subtotal IS NULL THEN 1 ELSE 0 END) AS sem_preco
      FROM pedido_itens i JOIN pedidos p ON p.numero = i.pedido_numero
     WHERE substr(p.data_criacao,1,10) >= :de AND substr(p.data_criacao,1,10) <= :ate
       AND ($PAGO_P)
     GROUP BY i.sku ORDER BY qtd DESC LIMIT 500");
  $bind($st); $st->execute();
  json_out(['ok' => true, 'tipo' => $tipo, 'de' => $de, 'ate' => $ate,
            'criterio' => $criterio, 'linhas' => $st->fetchAll()]);
}

// ---------------------------------------------------------------------- cupons
if ($tipo === 'cupons') {
  $st = $pdo->prepare("
    SELECT upper(trim(cupom))                                AS cupom,
           COUNT(*)                                          AS pedidos,
           SUM(CASE WHEN $PAGO THEN 1 ELSE 0 END)            AS finalizados,
           SUM(CASE WHEN $PAGO THEN valor_total ELSE 0 END)  AS receita,
           SUM(CASE WHEN $PAGO THEN valor_desconto ELSE 0 END) AS desconto,
           MIN(substr(data_criacao,1,10))                    AS primeiro,
           MAX(substr(data_criacao,1,10))                    AS ultimo
      FROM pedidos
     WHERE substr(data_criacao,1,10) >= :de AND substr(data_criacao,1,10) <= :ate
       AND cupom IS NOT NULL AND trim(cupom) <> ''
     GROUP BY upper(trim(cupom)) ORDER BY receita DESC");
  $bind($st); $st->execute();
  $linhas = $st->fetchAll();
  /* Fronteira de dado conhecida (plano 070): cupom só existe onde origem <> 'seed'.
     Os pedidos importados de planilha (2021 a 04/2026) não têm cupom registrado —
     a tela precisa dizer isso, senão o relatório parece incompleto sem motivo. */
  $sd = $pdo->prepare("SELECT COUNT(*) FROM pedidos WHERE origem = 'seed'
                        AND substr(data_criacao,1,10) >= :de AND substr(data_criacao,1,10) <= :ate");
  $bind($sd); $sd->execute();
  json_out(['ok' => true, 'tipo' => $tipo, 'de' => $de, 'ate' => $ate, 'criterio' => $criterio,
            'pedidos_sem_cupom_possivel' => (int) $sd->fetchColumn(), 'linhas' => $linhas]);
}

// ------------------------------------------------------------------------- utm
if ($tipo === 'utm') {
  $st = $pdo->prepare("
    SELECT utm_campaign                                      AS campanha_bruta,
           COUNT(*)                                          AS pedidos,
           SUM(CASE WHEN $PAGO THEN 1 ELSE 0 END)            AS finalizados,
           SUM(CASE WHEN $PAGO THEN valor_total ELSE 0 END)  AS receita
      FROM pedidos
     WHERE substr(data_criacao,1,10) >= :de AND substr(data_criacao,1,10) <= :ate
       AND utm_campaign IS NOT NULL AND trim(utm_campaign) <> ''
     GROUP BY utm_campaign ORDER BY receita DESC");
  $bind($st); $st->execute();
  $linhas = [];
  foreach ($st as $r) {
    /* A LI grava a campanha URL-encoded:
       '%5B04%5D%20%5BFRIO%5D%20Meta%20(v%C3%ADdeo)%7C6606170821096'.
       Sem decodificar, a tela mostra lixo. O '|<id>' do fim é o id da campanha na
       Meta — separado para virar coluna própria em vez de sujar o nome. */
    $nome = urldecode((string) $r['campanha_bruta']);
    $id = null;
    if (($pos = strrpos($nome, '|')) !== false) {
      $id = substr($nome, $pos + 1);
      $nome = substr($nome, 0, $pos);
    }
    $linhas[] = ['campanha' => trim($nome), 'id_meta' => $id, 'pedidos' => (int) $r['pedidos'],
                 'finalizados' => (int) $r['finalizados'], 'receita' => (float) $r['receita']];
  }
  json_out(['ok' => true, 'tipo' => $tipo, 'de' => $de, 'ate' => $ate,
            'criterio' => $criterio, 'linhas' => $linhas]);
}

json_out(['ok' => false, 'error' => 'tipo desconhecido'], 400);
