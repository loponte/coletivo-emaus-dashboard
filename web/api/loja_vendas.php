<?php
/* api/loja_vendas.php — janelas de venda calculadas AO VIVO do sqlite (Plano 153).
   SOMENTE LEITURA.

   Por que existe: as janelas da página Loja vinham do `web/data/loja.json`, gerado no Mac —
   ou seja, só atualizavam quando alguém rodava o collector. Os pedidos, porém, já chegam ao
   sqlite do host em tempo real pelo webhook (Plano 063). O `metas.php` e o `cupons.php` já
   calculam venda em SQL sobre essa mesma tabela; isto aplica o mesmo padrão às 5 janelas.
   Zero Mac, zero collector, zero IA no caminho.

   GET ?janelas=7d,14d,30d,60d,90d   (default: as 5, na ordem do painel)
   -> { criterio, receita_estimada, janelas: { "7d": {overview, mais_vendidos,
        ranking_receita}, ... } }

   GET ?de=YYYY-MM-DD&ate=YYYY-MM-DD   (intervalo exato; devolve janelas.custom)
   Existe porque o intervalo personalizado da página Loja era o ÚNICO caminho do
   painel que somava receita SEM o PEDIDO_PAGO_SQL — contava como venda tudo que o
   PEDIDO_PAGO_SQL exclui: 5,59% da receita medido em 04/08/2026 (R$ 15.041,15 de
   R$ 269.018,66) — 3,03% "Pagamento devolvido" (dinheiro que voltou pro cliente) e
   2,56% pagamento ainda não confirmado ("em análise"/"aguardando") — e lia o
   snapshot do Mac em vez do sqlite vivo. Plano 169.

   A forma de cada janela é a MESMA do `loja.json` de propósito — o front usa as duas fontes
   de forma intercambiável, então divergir aqui quebra o painel em silêncio.

   Papel: `loja` (mesma regra de loja_proxy.php / produtos.php). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

session_write_close();   // Plano 206: só leitura daqui pra baixo — ver a nota em api/clientes.php

$pdo = clientes_db();
if (!$pdo) { echo json_encode(['ok' => false, 'status' => 'awaiting', 'error' => 'banco ainda não publicado']); exit; }

// Janelas do painel = as MESMAS de collector/analyze.py WINDOWS. Fonte única lá, espelho aqui;
// se alguém acrescentar uma janela, os dois lados precisam saber (o Plano 067 já custou isso).
const JANELAS_DIAS = ['7d' => 7, '14d' => 14, '30d' => 30, '60d' => 60, '90d' => 90];
const TOP_N = 12;   // = TOP_N do loja_analyze.py

$pedidas = array_filter(array_map('trim', explode(',', (string)($_GET['janelas'] ?? ''))));
$janelas = $pedidas ? array_intersect_key(JANELAS_DIAS, array_flip($pedidas)) : JANELAS_DIAS;
if (!$janelas) { http_response_code(400); exit('{"ok":false,"error":"janela inválida"}'); }

/* Modo intervalo (Plano 169): `de`/`ate` substituem as janelas fixas por UM recorte exato.
   Validação copiada de relatorios_loja.php:36-50 (regex de formato + checkdate + de<=ate +
   teto de 366 dias) — depois que o regex passa, a string é só dígitos e hífen, então
   interpolar em SQL abaixo é seguro (o arquivo inteiro já interpola `$corte`, nunca faz bind). */
$custom = isset($_GET['de']) || isset($_GET['ate']);
if ($custom) {
  $reData = '/^\d{4}-\d{2}-\d{2}$/';
  $de  = (string) ($_GET['de']  ?? '');
  $ate = (string) ($_GET['ate'] ?? '');
  if (!preg_match($reData, $de) || !preg_match($reData, $ate)) {
    http_response_code(400); exit('{"ok":false,"error":"datas inválidas (use YYYY-MM-DD)"}');
  }
  if (!checkdate((int) substr($de, 5, 2), (int) substr($de, 8, 2), (int) substr($de, 0, 4))
   || !checkdate((int) substr($ate, 5, 2), (int) substr($ate, 8, 2), (int) substr($ate, 0, 4))) {
    http_response_code(400); exit('{"ok":false,"error":"datas inválidas"}');
  }
  if ($de > $ate) { http_response_code(400); exit('{"ok":false,"error":"a data inicial não pode ser maior que a final"}'); }
  if ((strtotime($ate) - strtotime($de)) / 86400 > 366) {
    http_response_code(400); exit('{"ok":false,"error":"intervalo máximo de 366 dias"}');
  }
  $janelas = ['custom' => null];   // uma janela só; $dias não se aplica (ver $corte abaixo)
}

/* `pedido_itens.preco_subtotal`/`preco_venda` só existem para pedido que entrou DEPOIS do
   Plano 153. Para os antigos cai no preço de HOJE (JOIN com produtos) — o que erra em peça
   que já esteve em promoção. `receita_estimada` conta quantas linhas caíram nesse fallback,
   para o painel poder rotular em vez de mentir com precisão falsa. */
$temPreco = false;
foreach ($pdo->query("PRAGMA table_info(pedido_itens)") as $c) {
  if ($c['name'] === 'preco_subtotal') { $temPreco = true; break; }
}
/* A tabela `produtos` pode não existir (banco do Mac, ou host antes do webhook de produto).
   Sem este teste o LEFT JOIN levanta e a página inteira cai — e cair por causa do
   ENFEITE (preço por produto) seria trocar um número ausente por uma tela vazia. */
$temProdutos = (bool) $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='produtos'")->fetch();

/* Dois JOINs: a linha vendida (`pr`, casada por sku) e o PAI dela (`pp`). O nome real mora no
   pai — as variações vêm do catálogo da LI com `nome = "(sem nome)"`, então preferir `pr.nome`
   cru fazia o ranking exibir "(sem nome)" em tudo (medido). Ordem de preferência do nome:
   pai → própria linha → o que ficou gravado no item (que é o nome no MOMENTO da venda, único
   disponível quando o SKU já saiu do catálogo). */
$joinProdutos = $temProdutos
  ? "LEFT JOIN produtos pr ON pr.sku = i.sku
     LEFT JOIN produtos pp ON pp.id = pr.pai_id"
  : "";
$precoHoje = $temProdutos ? "pr.preco_venda" : "NULL";
// Nome "limpo": vazio e "(sem nome)" contam como ausente, senão vencem o nome bom do item.
$limpo = static fn(string $col): string => "NULLIF(NULLIF(TRIM($col), ''), '(sem nome)')";
$nomeCatalogo = $temProdutos ? "COALESCE(MAX({$limpo('pp.nome')}), MAX({$limpo('pr.nome')}))" : "NULL";
// produto_id: o do PAI é o que o painel linka (a página do produto na LI é a do pai).
$idCatalogo = $temProdutos ? "COALESCE(MAX(pp.id), MAX(pr.id))" : "NULL";
// Link de vitrine + `ativo`: também do PAI (é ele que tem página pública). Ver produto_link().
$pathCatalogo = $temProdutos ? "COALESCE(MAX(pp.canonical_path), MAX(pr.canonical_path))" : "NULL";
$ativoCatalogo = $temProdutos ? "COALESCE(MAX(pp.ativo), MAX(pr.ativo))" : "NULL";
/* `produto_id` entrou na MESMA migração que os preços, então $temPreco também responde por
   ela. Referenciar `i.produto_id` sem este guard derruba a página inteira num banco
   pré-migração — que é o estado do banco do Mac e era o de produção. */
$idItem = $temPreco ? "MAX(i.produto_id)" : "NULL";

if ($temPreco) {
  $receitaItem = "COALESCE(i.preco_subtotal, i.quantidade * COALESCE(i.preco_venda, $precoHoje, 0))";
  $estimadaItem = "(i.preco_subtotal IS NULL AND i.preco_venda IS NULL)";
} else {
  // Nenhum preço de venda gravado: tudo que sair de receita por produto é estimativa a
  // preço de hoje. Sem a tabela produtos também, dá 0 — e o `receita_estimada` denuncia.
  $receitaItem = "i.quantidade * COALESCE($precoHoje, 0)";
  $estimadaItem = "1";
}

$PAGO = PEDIDO_PAGO_SQL;          // fonte única: inc/clientes_db.php
$NAO_INTERNO = pedido_nao_interno_sql('p');   // Plano 249: donos fora do recorte OFF (mesma fonte única)
$out = [];
$estimadas = 0;
$totalLinhas = 0;

foreach ($janelas as $chave => $dias) {
  /* Três decisões de data, todas custaram medição:
     1. `date(...)` em vez de comparar string: `data_criacao` é gravado com separador **'T'**
        (`2020-09-21T00:09:50`) e `datetime('now')` usa ESPAÇO. Comparação lexical direta dá
        resultado errado ('T' > ' '), medido: 47 pedidos no lugar de 37. O `date()` PARSEIA.
     2. `'-3 hours'`: o `now` do SQLite é UTC. Sem o ajuste, das 21h à meia-noite (BRT) a
        janela viraria o dia antes da hora. É a MESMA convenção do metas.php — de propósito,
        para as duas páginas concordarem.
     3. `>=` com `date()` = janela de DIAS-CALENDÁRIO (hoje + N-1 anteriores). O collector usa
        um corte de timestamp (N×24 h), então a janela dele é um pouco mais estreita — daí
        uma diferença de poucos pedidos na fronteira, além da diferença de critério de pago.
        Escolha consciente: dia-calendário não muda de valor ao longo do dia.
     No modo intervalo (custom), as duas bordas vêm de `$de`/`$ate` já validados por regex
     (dígitos e hífen só) — comparar via `date()` dos dois lados evita o mesmo erro do 'T'. */
  $corte = $custom
    ? "date(p.data_criacao) >= date('$de') AND date(p.data_criacao) <= date('$ate')"
    : "date(p.data_criacao) >= date('now', '-3 hours', '-$dias day')";

  $ov = $pdo->query("
    SELECT COUNT(*) AS pedidos, COALESCE(SUM(p.valor_total), 0) AS receita,
           SUM(CASE WHEN p.origem = 'bling' AND $NAO_INTERNO THEN 1 ELSE 0 END) AS off_pedidos,
           COALESCE(SUM(CASE WHEN p.origem = 'bling' AND $NAO_INTERNO THEN p.valor_total ELSE 0 END), 0) AS off_receita
    FROM pedidos p WHERE $PAGO AND $corte
  ")->fetch();
  $pedidos = (int) $ov['pedidos'];
  $receita = (float) $ov['receita'];
  // Recorte OFF (Plano 237): quanto da venda paga da janela veio da loja física (Bling),
  // dentro do MESMO total acima — não é uma segunda esteira, só um filtro a mais na soma.
  // Plano 249: os pedidos dos donos (peça de evento lançada no Bling) ficam FORA do
  // recorte OFF, mas DENTRO do total — decisão do operador (2026-08-28). Por isso
  // site + off pode ficar abaixo do total pelo valor deles; não é furo de soma.
  $offPedidos = (int) $ov['off_pedidos'];
  $offReceita = (float) $ov['off_receita'];

  // itens vendidos = soma de quantidade dos pedidos da janela (não das linhas do catálogo)
  $itens = (int) $pdo->query("
    SELECT COALESCE(SUM(i.quantidade), 0) FROM pedido_itens i
    JOIN pedidos p ON p.numero = i.pedido_numero WHERE $PAGO AND $corte
  ")->fetchColumn();

  /* recompra_pct = clientes com 2+ pedidos na janela ÷ clientes com 1+ (mesma conta do
     loja_analyze). Pedido sem cliente_id fica fora dos dois lados da divisão. */
  $rec = $pdo->query("
    SELECT COUNT(*) AS clientes, COALESCE(SUM(n >= 2), 0) AS recorrentes FROM (
      SELECT p.cliente_id, COUNT(*) AS n FROM pedidos p
      WHERE $PAGO AND $corte AND p.cliente_id IS NOT NULL GROUP BY p.cliente_id)
  ")->fetch();
  $nc = (int) $rec['clientes'];
  $recompra = $nc ? (int) round((int) $rec['recorrentes'] / $nc * 100) : 0;

  /* Agrupa por SKU, não por produto_id: `pedido_itens.produto_id` só existe nos pedidos
     novos (Plano 153), e agrupar por coluna majoritariamente NULL colapsaria tudo numa
     linha só. O nome/produto_id preferem a tabela `produtos` (fresca, Plano 152) e caem no
     que ficou gravado no item quando o SKU não está mais no catálogo. */
  $sqlProd = "
    SELECT i.sku AS sku,
           COALESCE($nomeCatalogo, MAX(i.nome_produto)) AS nome,
           CAST(COALESCE($idCatalogo, $idItem) AS TEXT) AS produto_id,
           $pathCatalogo AS canonical_path,
           $ativoCatalogo AS ativo,
           CAST(COALESCE(SUM(i.quantidade), 0) AS INTEGER) AS qty,
           ROUND(COALESCE(SUM($receitaItem), 0), 2) AS receita,
           SUM(CASE WHEN $estimadaItem THEN 1 ELSE 0 END) AS estimadas,
           COUNT(*) AS linhas
    FROM pedido_itens i
    JOIN pedidos p ON p.numero = i.pedido_numero
    $joinProdutos
    WHERE $PAGO AND $corte AND i.sku IS NOT NULL AND i.sku <> ''
    GROUP BY i.sku";

  $porSku = $pdo->query($sqlProd)->fetchAll();
  foreach ($porSku as $r) { $estimadas += (int) $r['estimadas']; $totalLinhas += (int) $r['linhas']; }

  // `link`: ativo → site, inativo → LI. Regra única em inc/util.php (produto_link).
  $limpa = static fn(array $r): array => [
    'nome' => $r['nome'], 'sku' => $r['sku'], 'qty' => (int) $r['qty'],
    'receita' => (float) $r['receita'], 'produto_id' => $r['produto_id'],
    'link' => produto_link($r['produto_id'] !== null ? (int) $r['produto_id'] : null,
                           $r['canonical_path'] ?? null, (int) ($r['ativo'] ?? 0)),
  ];
  $porQty = $porSku;
  usort($porQty, static fn($a, $b) => (int) $b['qty'] <=> (int) $a['qty']);
  $porRec = $porSku;
  usort($porRec, static fn($a, $b) => (float) $b['receita'] <=> (float) $a['receita']);

  $out[$chave] = [
    'overview' => [
      'pedidos' => $pedidos,
      'receita' => round($receita, 2),
      'ticket_medio' => $pedidos ? round($receita / $pedidos, 2) : 0.0,
      'recompra_pct' => $recompra,
      'itens_vendidos' => $itens,
      'off_pedidos' => $offPedidos,
      'off_receita' => round($offReceita, 2),
    ],
    'mais_vendidos' => array_map($limpa, array_slice($porQty, 0, TOP_N)),
    'ranking_receita' => array_map($limpa, array_slice($porRec, 0, TOP_N)),
  ];
}

/* `generated_at` = o pedido mais recente que o webhook gravou. Igual ao produtos.php: 'Z'
   explícito porque `updated_at` é datetime('now') do SQLite, que é UTC, e o JS leria sem o Z
   como hora local (3 h de erro no selo de frescor). */
$ultimo = $pdo->query("SELECT strftime('%Y-%m-%dT%H:%M:%SZ', MAX(updated_at)) FROM pedidos")->fetchColumn();

echo json_encode([
  'ok' => true,
  'status' => 'ok',
  'fonte' => 'sqlite_ao_vivo',
  'generated_at' => $ultimo ?: null,
  /* Fica no payload de propósito: é a definição de "venda" que produziu estes números. O
     collector usava só `cancelado = 0` e por isso contava "Pagamento devolvido" como receita
     (~4,5% a mais em 90d, medido em 27/07). Se alguém comparar as duas fontes e achar
     diferença, é POR AQUI que começa a investigação. */
  'criterio' => 'PEDIDO_PAGO_SQL (exclui cancelado, aguardando pagamento e estorno)',
  'receita_estimada' => ['linhas' => $totalLinhas, 'a_preco_de_hoje' => $estimadas],
  'janelas' => $out,
], JSON_UNESCAPED_UNICODE);
