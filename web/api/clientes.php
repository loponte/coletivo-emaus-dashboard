<?php
/* api/clientes.php — clientes/pedidos do banco local (Plano 060/061), filtrado/
   ordenado/paginado no SERVIDOR (nunca manda o banco inteiro pro navegador).
   GET ?recorte=lista|top|top20&n=10|15|20|100&publico=todos|varejo|atacado&inativo=1&busca=
       &de=YYYY-MM-DD&ate=YYYY-MM-DD&sort=nome|total_gasto|total_pedidos|ultima_compra|dias_sem_comprar
       &dir=asc|desc&per=25&page=1
   `inativo=1` e `publico` são filtros INDEPENDENTES de `recorte` — compõem (AND)
   com qualquer forma de listagem, não são valores de `recorte` (Plano 185).
   Plano 252: papel com Gestão OU Vendas, mais sub-recurso clientes. Somente leitura. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!pode_gestao_ou_vendas($u['role'])) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
if (!gestao_sub_can($u['role'], 'clientes')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

/* Plano 257 — DINHEIRO só para quem pode (pode_receita, inc/roles.php). A tela já esconde
   as colunas por window.__RECEITA, mas esconder não é controlar: mídia e o papel `anuncios`
   abrem esta URL direto no navegador. Apagar o campo AQUI é o controle.
   O TICKET MÉDIO sobrevive de propósito — é justamente o número que o operador quer nas
   mãos deles (decisão de 2026-09-01). */
const CAMPOS_DINHEIRO = ['total_gasto', 'valor_total', 'receita', 'receita_paga', 'receita_devolvida'];
$verReceita = pode_receita((string) $u['role']);
$semDinheiro = function (array $linhas) use ($verReceita): array {
  if ($verReceita) return $linhas;
  foreach ($linhas as &$l) { foreach (CAMPOS_DINHEIRO as $c) unset($l[$c]); }
  unset($l);   // solta a referência do foreach — sem isto a última linha vira alias
  return $linhas;
};

/* Plano 206 — libera o lock da sessão. O handler de arquivo do PHP segura lock
   EXCLUSIVO no arquivo de sessão até o script acabar, então as três chamadas que a aba
   dispara "em paralelo" (app-gestao.js:420-422 — clientes + top20 + locais) rodavam em
   FILA. Medido: 0,49 + 0,49 + 0,08 s de SQLite viram ~1,1 s em série.
   Seguro AQUI porque este endpoint é somente leitura: a última escrita em $_SESSION é
   o `seen_at` dentro de current_user() (inc/auth.php:70), que já aconteceu.
   ⚠️ NÃO copie esta linha para endpoint que escreve ou valida CSRF depois (loja_write,
   metas_config, ficha, op, users, relatorios, webhooks) — lá a sessão ainda é usada. */
session_write_close();

$pdo = clientes_db();
if (!$pdo) { echo json_encode(['ok' => false, 'status' => 'awaiting', 'error' => 'banco de clientes ainda não publicado']); exit; }

/* Plano 273 — reparo no máximo uma vez por hora, após liberar a sessão.
   O marcador não vazio também registra a execução que não alterou nenhuma linha. */
require_once __DIR__ . '/../inc/bling_client.php';
bling_cache_lembrar('situacoes_reparo', 3600, function () use ($pdo) {
  return ['n' => clientes_db_reparar_situacoes($pdo)];
});

/* Plano 232 — "Vendas OFF": canal é dimensão INDEPENDENTE de `publico`. `origem='bling'` é
   como o banco distingue venda de loja física (vendedor lança no Bling) de venda do site
   (LI) — ver web/inc/clientes_db.php, upsert Bling. Whitelist -> seguro interpolar direto no
   SQL (mesmo padrão de $minPecas/$n), sem bind repetido nas CTEs.
   Plano 249 — em `off` os pedidos dos donos (CLIENTES_INTERNOS_NOMES) não entram: peça de
   evento lançada no Bling não é venda de vendedor.
   Plano 253 — lido AQUI, antes de `pedidos_de` e `locais`, porque os três modos honram o
   canal: na aba, site e loja física são EXCLUSIVOS (o chip "Vendas OFF" não tem mais
   "todos"). `todos` continua sendo o default sem parâmetro — Sugestões/Leads e chamadas
   antigas dependem disso. `pedidos.origem` nunca é NULL (medido em 31/08: api/bling/seed/
   webhook), então `!= 'bling'` não perde linha. */
$CANAIS = ['todos', 'site', 'off'];
$canal = in_array($_GET['canal'] ?? '', $CANAIS, true) ? $_GET['canal'] : 'todos';
$canalSql = $canal === 'off' ? " AND p.origem = 'bling' AND " . pedido_nao_interno_sql('p') . " "
          : ($canal === 'site' ? " AND p.origem != 'bling' " : "");

/* Plano 276 (operador, 10/09/2026, com prints da lista de vendas do Bling) — dentro de
   "Vendas OFF", separar a venda de BALCÃO da venda por LINK DE PAGAMENTO. O Bling não tem
   campo de canal, e a forma de pagamento sozinha (plano 272) não bastava: quem separa de
   verdade é o ENVIO. Pedido atendido SEM correio/etiqueta/rastreio = balcão; pedido com
   evidência de transporte = o cliente comprou "online" com um vendedor (WhatsApp, e-mail,
   Instagram, não pelo site) e a peça foi despachada.
   Regra: é LINK quando `pedidos.envio` = 1 (evidência de envio no detalhe do Bling —
   volumes com serviço/rastreio, transportadora ou frete > 0, ver bling_pedido_envio() em
   inc/clientes_db.php) OU quando a forma de pagamento é "… Link de Pagamento …" (as dez
   formas conferidas contra as 44 reais da conta em 08/09/2026). Sem nenhuma das duas =
   BALCÃO.
   COALESCE em TODOS os lados, obrigatório: NULL dentro de OR/NOT engole a linha
   (`NULL NOT LIKE '%x%'` é NULL, não TRUE — mesma armadilha do clientes_nao_internos_sql).
   `envio` = NULL é "ainda não sei" (linha do webhook magro, que não traz `transporte`):
   com o COALESCE(…, -1) ela conta como balcão até clientes_db_reparar_envio() passar, e a
   legenda da tela diz isso. */
$offTipo = in_array($_GET['off_tipo'] ?? '', ['fisica', 'link'], true) ? $_GET['off_tipo'] : '';
/** predicado SQL do sub-canal OFF para o alias de `pedidos` — vazio quando não há filtro */
$off_tipo_sql = static function (string $alias) use ($offTipo): string {
  if ($offTipo === '') return '';
  $eLink = "( COALESCE($alias.envio, -1) = 1 OR COALESCE($alias.forma_pagamento,'') LIKE '%Link de Pagamento%' )";
  return $offTipo === 'link' ? " AND $eLink " : " AND NOT $eLink ";
};
/* A coluna `envio` nasce no CAMINHO DE ESCRITA (webhook), como todas as outras deste banco.
   Entre o deploy e o primeiro webhook ela ainda não existe — e aí o predicado acima seria
   "no such column: p.envio", ou seja, a tela inteira em branco. `_migrar_banco()` é
   idempotente e tem cache por conexão; só a chamamos no caminho que de fato precisa. */
if ($canal === 'off' && $offTipo !== '') _migrar_banco($pdo);
if ($canal === 'off') $canalSql .= $off_tipo_sql('p');

/* Plano 275 — ficha COMPLETA de UM pedido, ao vivo (inc/pedido_detalhe.php): LI para o
   pedido do site, Bling para o OFF. Mesmos portões da lista (já passou por eles acima) e o
   MESMO recorte de dinheiro: papel sem receita recebe valores zerados e o CPF sempre sai
   mascarado. Falha de rede/cache responde 200 com motivo 'indisponivel' — o front mantém o
   espelho, não é erro de quem chamou. A sessão já foi liberada (session_write_close acima). */
$detalhePedido = trim((string)($_GET['detalhe_pedido'] ?? ''));
if ($detalhePedido !== '') {
  if (!preg_match('/^B?\d{1,12}$/', $detalhePedido)) json_out(['ok' => false, 'error' => 'pedido inválido'], 400);
  require_once __DIR__ . '/../inc/pedido_detalhe.php';
  _migrar_banco($pdo);   // espelho antigo sem `bling_id` (cópia de bancada) não pode virar 500 — a migração é idempotente
  $st = $pdo->prepare("SELECT numero, origem, bling_id, utm_campaign, cupom, rastreamento FROM pedidos WHERE numero = ?");
  $st->execute([$detalhePedido]); $row = $st->fetch(); $st->closeCursor();
  if (!$row) json_out(['ok' => false, 'motivo' => 'nao_encontrado'], 404);
  $detalhe = null;
  if ($row['origem'] === 'bling') {
    $bid = (int)($row['bling_id'] ?? 0);
    if ($bid <= 0 && preg_match('/^B?(\d+)$/', (string)$row['numero'], $m)) {   // linha magra antiga: resolve pela lista filtrada por número
      $lista = bling_get('pedidos/vendas', ['numero' => $m[1]]);
      $bid = (int)($lista[0]['id'] ?? 0);
    }
    if ($bid > 0) $detalhe = pedido_detalhe_bling($bid, $verReceita);
  } else {
    $detalhe = pedido_detalhe_site((string)$row['numero'], $verReceita);
    if ($detalhe !== null && $detalhe['utm'] === null && !empty($row['utm_campaign'])) $detalhe['utm'] = (string)$row['utm_campaign'];
  }
  if ($detalhe === null) json_out(['ok' => false, 'motivo' => 'indisponivel']);
  json_out(['ok' => true, 'detalhe' => $detalhe]);
}

// Modo drilldown (Plano 062, reunião 2026-07-08): pedidos+itens de UM cliente,
// mais recente primeiro. Mutuamente exclusivo com o modo lista/recorte abaixo.
// Plano 253: com `canal`, só os pedidos daquele canal — a linha da tabela e o drilldown
// passam a falar do mesmo recorte. Sem `canal`, histórico completo (compatível).
$pedidosDe = (int) ($_GET['pedidos_de'] ?? 0);
if ($pedidosDe > 0) {
  /* Plano 292 (T1) — `data_criacao` mistura 4 formatos conforme a origem (`api`
     "2013-11-24T11:26:57.781235", `bling` "2026-09-14" sem hora, `seed`/`webhook`
     "2026-09-14T13:47:42"): ORDER BY textual sozinho empata errado entre formatos no
     mesmo dia. `julianday(substr(..,1,19))` normaliza (corta microssegundos, e uma
     data sem hora vira meia-noite — cai no início do dia, que é onde pertence) sem
     mudar o valor exibido. `p.data_criacao DESC` desempata textualmente quando o
     julianday bater igual (ex. mesma data+hora, microssegundos diferentes já cortados);
     `p.numero DESC` é o último desempate, estável, nunca `Number(numero)` (é TEXTO:
     "B60592" vira NaN). */
  $st = $pdo->prepare("
    SELECT numero, data_criacao, situacao, cancelado, forma_pagamento, forma_envio,
           valor_total, cidade, estado, cupom, utm_campaign, rastreamento,
           vendedor, origem
    FROM pedidos p WHERE p.cliente_id = :cid $canalSql
    ORDER BY julianday(substr(p.data_criacao, 1, 19)) DESC, p.data_criacao DESC, p.numero DESC
  ");
  $st->bindValue(':cid', $pedidosDe, PDO::PARAM_INT);
  $st->execute();
  $pedidos = $st->fetchAll();

  $itSt = $pdo->prepare("SELECT sku, nome_produto, quantidade FROM pedido_itens WHERE pedido_numero = :num");
  foreach ($pedidos as &$p) {
    $itSt->execute([':num' => $p['numero']]);
    $p['itens'] = $itSt->fetchAll();
    $p['cancelado'] = (bool) $p['cancelado'];
  }
  unset($p);

  json_out(['ok' => true, 'pedidos' => $semDinheiro($pedidos)]);
  exit;
}

$SORT_COLS = [
  'nome' => 'c.nome', 'total_gasto' => 'total_gasto', 'total_pedidos' => 'total_pedidos',
  'ultima_compra' => 'ultima_compra', 'dias_sem_comprar' => 'dias_sem_comprar',
];
// Plano 257: sem receita, some também a ORDENAÇÃO por total gasto — o ranking é o valor
// dito de outro jeito. Cai no padrão (última compra), como qualquer chave desconhecida.
if (!$verReceita) unset($SORT_COLS['total_gasto']);
$sort = $SORT_COLS[$_GET['sort'] ?? ''] ?? 'ultima_compra';
$dir  = (strtolower((string)($_GET['dir'] ?? 'desc')) === 'asc') ? 'ASC' : 'DESC';
$per  = max(1, min(200, (int)($_GET['per'] ?? 25)));
$page = max(1, (int)($_GET['page'] ?? 1));
$offset = ($page - 1) * $per;

$de  = trim((string)($_GET['de']  ?? '')); $de  = preg_match('/^\d{4}-\d{2}-\d{2}$/', $de)  ? $de  : null;
$ate = trim((string)($_GET['ate'] ?? '')); $ate = preg_match('/^\d{4}-\d{2}-\d{2}$/', $ate) ? $ate : null;

/* Plano 186 — modo LOCAIS: a entrada por geografia da aba Clientes.
   Reunião 2026-08-06: "quem são os clientes do estado", e a correção explícita
   do operador — "não é tantos pedidos por estado, eu quero saber QUEM SÃO os
   clientes". Por isso a métrica principal é COUNT(DISTINCT cliente_id), e não
   contagem de pedidos como no bloco equivalente de api/metas.php.

   Dois níveis, uma chamada cada: sem `estado` devolve os estados; com `estado`
   devolve as cidades DAQUELE estado. Não devolvemos tudo de uma vez porque a base
   tem 2.602 cidades — o payload único seria maior que a página inteira.

   O período é honrado (api/metas.php ignora, e foi uma das reclamações). Mesma
   validação por formato + bindValue do resto do arquivo. */
if (!empty($_GET['locais'])) {
  $ufFiltro = preg_match('/^[A-Za-z]{2}$/', (string)($_GET['estado'] ?? '')) ? strtoupper($_GET['estado']) : null;
  $p = [':de' => $de, ':ate' => $ate];
  /* Plano 253 — o mapa honra o canal (mesma dimensão da lista logo abaixo dele) e não conta
     os donos: com "Vendas OFF" ligado, o estado mostra quem comprou na loja física; sem ele,
     quem comprou no site. Antes o mapa somava os dois canais debaixo de uma lista que só
     mostrava um — dois números para a mesma tela. */
  $janela = " AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
              AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
              $canalSql AND " . pedido_nao_interno_sql('p') . " ";

  if ($ufFiltro === null) {
    $sql = "SELECT p.estado AS chave, NULL AS estado,
                   COUNT(DISTINCT p.cliente_id) AS clientes,
                   COUNT(*) AS pedidos, SUM(p.valor_total) AS receita
            FROM pedidos p
            WHERE p.cancelado = 0 AND p.estado IS NOT NULL AND p.estado <> '' $janela
            GROUP BY p.estado ORDER BY clientes DESC";
  } else {
    $sql = "SELECT p.cidade AS chave, p.estado AS estado,
                   COUNT(DISTINCT p.cliente_id) AS clientes,
                   COUNT(*) AS pedidos, SUM(p.valor_total) AS receita
            FROM pedidos p
            WHERE p.cancelado = 0 AND p.estado = :uf AND p.cidade IS NOT NULL AND p.cidade <> '' $janela
            GROUP BY p.cidade ORDER BY clientes DESC LIMIT 200";
    $p[':uf'] = $ufFiltro;
  }
  $st = $pdo->prepare($sql);
  foreach ($p as $k => $v) $st->bindValue($k, $v, is_null($v) ? PDO::PARAM_NULL : PDO::PARAM_STR);
  $st->execute();
  $linhas = [];
  foreach ($st as $r) {
    $linhas[] = ['chave' => $r['chave'], 'estado' => $r['estado'],
                 'clientes' => (int)$r['clientes'], 'pedidos' => (int)$r['pedidos'],
                 'receita' => (float)$r['receita']];
  }
  json_out(['ok' => true, 'nivel' => $ufFiltro === null ? 'estado' : 'cidade',
            'estado' => $ufFiltro, 'linhas' => $semDinheiro($linhas),
            'de' => $de, 'ate' => $ate]);
  exit;
}

/* Plano 222: ficha de UM cliente, sob demanda. Os campos de contato (telefone,
   endereço, CPF/CNPJ) NÃO entram no $selectCols da listagem de propósito: lá eles
   viajariam para 50 clientes por página, em toda tela, mesmo sem ninguém abrir
   ficha nenhuma. Dado pessoal se busca quando se vai usar.

   Papel: admin/loja (mesma regra que já valia para o ícone que abria o cliente na
   Loja Integrada, era `podeLinkLI`, app-gestao.js:733) e — desde o Plano 232 —
   `vendedor`: é ele quem usa o botão de WhatsApp da ficha para chamar quem comprou
   na loja física. Checar aqui é obrigatório: o front já esconde o botão, mas
   controle só no front não é controle.

   Sem :de/:ate de propósito — a ficha é o histórico COMPLETO do cliente, mesmo
   idioma do modo `pedidos_de` acima (linha 33): é o mesmo "história inteira,
   não a janela filtrada" que aquele bloco já documenta. */
if (isset($_GET['ficha'])) {
  if (!tem_papel($u['role'], ['admin', 'gestor', 'vendedor'])) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }   // Plano 255
  if (!preg_match('/^[1-9]\d*$/', (string)$_GET['ficha'])) { http_response_code(400); exit('{"ok":false,"error":"id invalido"}'); }
  $fichaId = (int) $_GET['ficha'];
  $minPecasFicha = ATACADO_MIN_PECAS_PEDIDO;   // constante -> variável: só variável interpola em string com aspas duplas

  // Mesmos CTEs `agg`/`pecas` da listagem (linhas ~165-201), restritos a UM
  // cliente via `WHERE c.id = :cid` — o total_gasto/total_pedidos da ficha nunca
  // diverge do da linha da tabela. Mesmo critério `cancelado = 0` da listagem
  // (⚠️ divergência consciente documentada acima — NÃO trocar por PEDIDO_PAGO_SQL).
  $fSql = "
    WITH agg AS (
      SELECT p.cliente_id AS cid, COUNT(*) AS total_pedidos, SUM(p.valor_total) AS total_gasto,
             MAX(p.data_criacao) AS ultima_compra
      FROM pedidos p WHERE p.cancelado = 0 AND p.cliente_id = :cid GROUP BY p.cliente_id
    ),
    pecas AS (
      SELECT por_pedido.cliente_id AS cid, MAX(por_pedido.pecas_no_pedido) AS max_pecas_pedido
      FROM (
        SELECT p.cliente_id, p.numero, SUM(i.quantidade) AS pecas_no_pedido
        FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
        WHERE p.cancelado = 0 AND p.cliente_id = :cid GROUP BY p.numero
      ) AS por_pedido GROUP BY por_pedido.cliente_id
    )
    SELECT c.id AS cliente_id, c.nome, c.email, c.telefone, c.endereco, c.bairro,
           c.cidade, c.estado, c.cep, c.tipo, c.cpf, c.cnpj, c.razao_social,
           c.data_criacao, c.data_criacao AS cliente_desde,
           (c.tipo = 'PJ') AS pessoa_juridica,
           (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecasFicha}) AS atacado,
           COALESCE(pecas.max_pecas_pedido, 0) AS max_pecas_pedido,
           COALESCE(agg.total_pedidos, 0) AS total_pedidos,
           COALESCE(agg.total_gasto, 0.0) AS total_gasto,
           agg.ultima_compra,
           CASE WHEN agg.ultima_compra IS NULL THEN NULL
                ELSE CAST(julianday('now') - julianday(agg.ultima_compra) AS INTEGER) END AS dias_sem_comprar
    FROM clientes c LEFT JOIN agg ON agg.cid = c.id LEFT JOIN pecas ON pecas.cid = c.id
    WHERE c.id = :cid
  ";
  $fSt = $pdo->prepare($fSql);
  $fSt->bindValue(':cid', $fichaId, PDO::PARAM_INT);
  $fSt->execute();
  $cliente = $fSt->fetch();
  if (!$cliente) { http_response_code(404); exit('{"ok":false,"error":"nao encontrado"}'); }
  json_out(['ok' => true, 'cliente' => $cliente]);
}

/* Planos 223 e 224 — as duas listas de CONTATO, irmãs e complementares:
     · sugestoes → quem JÁ comprou e sumiu    (converter de novo)
     · leads     → quem NUNCA converteu       (converter a primeira vez)
   A fronteira entre elas é "já comprou alguma vez", e é o que mantém as duas
   acionáveis: sem isso, a lista de leads encheria de cliente ativo.

   🔒 PII: nenhuma das duas devolve telefone/endereço. O contato vem do ?ficha=<id>
   (plano 222), sob demanda, um cliente por vez. Aqui vai só o suficiente para
   DECIDIR a quem ligar.

   ⚠️ PERFORMANCE — o motivo destas queries terem a forma que têm: este banco não
   tem ANALYZE, e num EXISTS correlacionado o planner escolhe idx_pedidos_cancelado
   (cardinalidade 2) e varre a tabela para cada linha externa. Foi o que fez a
   consulta do filtro por cidade não terminar em 5 minutos em 2026-08-07. Por isso
   ambas agregam UMA vez num CTE e filtram por FORA — medido: 50 ms cada.
   NÃO reescreva como NOT EXISTS. */

/* Plano 232 — mapa de acento por letra (À/Á/Â/Ã->A etc.), usado tanto pelo `letra=`
   da listagem principal (mais abaixo) quanto pelo `letra=` dos recortes de contato
   (Plano 239, logo em seguida). Declarado aqui — ANTES dos dois usos — porque o
   bloco `$recorteContato` responde e sai (`json_out`) antes de chegar na declaração
   original, mais abaixo no arquivo; nunca duplicar esta lista. */
$LETRA_ACENTOS = [
  'A' => ['A', 'a', 'À', 'à', 'Á', 'á', 'Â', 'â', 'Ã', 'ã'],
  'E' => ['E', 'e', 'É', 'é', 'Ê', 'ê'],
  'I' => ['I', 'i', 'Í', 'í'],
  'O' => ['O', 'o', 'Ó', 'ó', 'Ô', 'ô', 'Õ', 'õ'],
  'U' => ['U', 'u', 'Ú', 'ú'],
  'C' => ['C', 'c', 'Ç', 'ç'],
];

if ($recorteContato = (in_array($_GET['recorte'] ?? '', ['sugestoes', 'leads'], true) ? $_GET['recorte'] : null)) {
  /* Plano 257 — cada recorte pelo SEU sub-recurso. O portão do topo do arquivo checa
     `clientes`, e isso bastava enquanto `clientes`, `sugestoes` e `leads` tinham a mesma
     lista de papéis. Deixaram de ter: mídia e `anuncios` ganharam Clientes & Vendas, e SÓ
     ela — as duas listas de contato continuam de admin/gestor/vendedor. Sem esta linha,
     quem tem a página de clientes puxava as outras duas por URL. */
  if (!gestao_sub_can($u['role'], $recorteContato)) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
  // Mesma constante da listagem e da ficha — a etiqueta de atacado não pode divergir
  // entre telas (é `int` vindo do código, nunca de request: interpolar é seguro).
  $minPecasContato = ATACADO_MIN_PECAS_PEDIDO;
  $per  = min(200, max(1, (int)($_GET['per'] ?? 50)));   // 50 é o padrão que o operador escolheu
  $page = max(1, (int)($_GET['page'] ?? 1));
  $off  = ($page - 1) * $per;

  /* Plano 228 — ORDER BY vindo do cabeçalho clicável, no MESMO idioma do $SORT_COLS da
     listagem principal (linhas 58-63): coluna só entra se estiver na whitelist, e a
     direção é reduzida a ASC/DESC no PHP. Nada de request chega concatenado ao SQL —
     `sort` inválido cai no padrão em silêncio, como o `n=` do recorte=top já faz.
     A whitelist é POR RECORTE porque as colunas diferem: sugestões tem `total_gasto`,
     leads tem `ultima_tentativa`. Uma lista só deixaria ordenar por coluna inexistente
     na outra tela, e o SQLite responderia com erro 500 em vez de ignorar. */
  $contatoSort = (string)($_GET['sort'] ?? '');
  $contatoDir  = (($_GET['dir'] ?? '') === 'asc') ? 'ASC' : 'DESC';
  $contato_ordem = function (array $cols, string $padrao) use ($contatoSort, $contatoDir) {
    if (!in_array($contatoSort, $cols, true)) return $padrao;
    // NULLS LAST manual: sem isto, ordenar Leads por "última tentativa" crescente
    // encheria a primeira página de travessão — quem nunca tentou vem antes de todo mundo.
    return " ORDER BY ({$contatoSort} IS NULL), {$contatoSort} {$contatoDir} ";
  };

  /* Plano 239 — mesmo idioma do filtro alfabético/canal/vendedor da listagem
     principal (Plano 232), mas aplicado aqui SOBRE a `base` de cada recorte, sem
     tocar a regra de recência (sugestões) nem de grupo (leads). Diferente da
     listagem, nenhum destes três é dimensão sempre-composta: só entram no SQL
     quando pedidos de verdade, e a resposta sem eles fica byte-idêntica à atual.
     `vendedor` só faz sentido dentro do EXISTS de `canal=off` (é o vínculo do
     PEDIDO com o vendedor que filtra — mandar `vendedor` sem `canal=off` não
     tem efeito, mesmo padrão "sub-filtro só aparece com o OFF ligado" da UI). */
  $letraContato = strtoupper((string)($_GET['letra'] ?? ''));
  $letraContato = preg_match('/^[A-Z]$/', $letraContato) ? $letraContato : null;
  /* Plano 253b (operador, 31/08): Sugestões/Leads ganham o MESMO site↔off exclusivo da aba
     Clientes & Vendas — o front manda sempre site ou off; `todos` fica para compatibilidade. */
  $canalContato = in_array($_GET['canal'] ?? '', ['off', 'site'], true) ? $_GET['canal'] : 'todos';
  $vendedorContato = trim((string)($_GET['vendedor'] ?? ''));
  $vendedorContato = $vendedorContato !== '' ? $vendedorContato : null;

  if ($recorteContato === 'sugestoes') {
    /* Plano 223. O corte de 90 dias sozinho pega 97% da base (34.465 de 35.486,
       medido em 2026-08-12) — uma lista de 34 mil pessoas não é acionável. Por isso
       a tela RANQUEIA por valor e oferece faixa de recência: o topo é sempre o mais
       quente, e a faixa útil (90-365 dias) tem ~3.400 pessoas.
       `'-3 hours'` porque `now` do SQLite é UTC — convenção do repo (metas.php). */
    $FAIXAS = [
      '90_180'   => [90, 180],
      '180_365'  => [180, 365],
      '1_2a'     => [365, 730],
      '2a_mais'  => [730, 100000],
      'todas'    => [90, 100000],
    ];
    $faixa = $FAIXAS[$_GET['faixa'] ?? 'todas'] ?? $FAIXAS['todas'];

    $cte = "
      WITH agg AS (
        SELECT p.cliente_id AS cid, COUNT(*) AS total_pedidos, SUM(p.valor_total) AS total_gasto,
               MAX(p.data_criacao) AS ultima_compra
        FROM pedidos p WHERE p.cancelado = 0 GROUP BY p.cliente_id
      ),
      pecas AS (
        SELECT por_pedido.cliente_id AS cid, MAX(por_pedido.pecas_no_pedido) AS max_pecas_pedido
        FROM (
          SELECT p.cliente_id, p.numero, SUM(i.quantidade) AS pecas_no_pedido
          FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
          WHERE p.cancelado = 0 GROUP BY p.cliente_id, p.numero
        ) AS por_pedido GROUP BY por_pedido.cliente_id
      ),
      base AS (
        SELECT c.id AS cliente_id, c.nome, c.email,
               c.cidade AS local_cidade, c.estado AS local_estado,
               (c.tipo = 'PJ') AS pessoa_juridica,
               (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecasContato}) AS atacado,
               COALESCE(pecas.max_pecas_pedido, 0) AS max_pecas_pedido,
               agg.total_pedidos, agg.total_gasto, agg.ultima_compra,
               CAST(julianday('now','-3 hours') - julianday(agg.ultima_compra) AS INTEGER) AS dias_sem_comprar
        FROM clientes c
        JOIN agg ON agg.cid = c.id
        LEFT JOIN pecas ON pecas.cid = c.id
      )
      SELECT * FROM base ";
    $bind = [':d1' => $faixa[0], ':d2' => $faixa[1]];
    $whereContato = ['dias_sem_comprar >= :d1', 'dias_sem_comprar < :d2'];
    if ($letraContato !== null) {
      $alts = $LETRA_ACENTOS[$letraContato] ?? [$letraContato, strtolower($letraContato)];
      $ph = [];
      foreach ($alts as $i => $ch) { $k = ":letraC{$i}"; $ph[] = $k; $bind[$k] = $ch; }
      $whereContato[] = 'SUBSTR(base.nome, 1, 1) IN (' . implode(',', $ph) . ')';
    }
    if ($canalContato === 'off') {
      // "não-cancelado" por definição aqui: sugestões só existe para quem já
      // comprou de verdade (agg acima já é cancelado=0) — o vínculo com o
      // vendedor tem de ser o mesmo tipo de pedido válido.
      $exists = 'EXISTS (SELECT 1 FROM pedidos pc WHERE pc.cliente_id = base.cliente_id AND pc.origem = \'bling\' AND pc.cancelado = 0';
      if ($vendedorContato !== null) { $exists .= ' AND pc.vendedor = :vendedorC'; $bind[':vendedorC'] = $vendedorContato; }
      $exists .= $off_tipo_sql('pc') . ')';   // Plano 272: balcão × link, mesmo predicado da lista
      $whereContato[] = $exists;
    } elseif ($canalContato === 'site') {
      /* Plano 253b — mesmo idioma de Clientes & Vendas: quem comprou nos DOIS canais
         aparece nos dois (compra válida no site, independente de também ter OFF). */
      $whereContato[] = "EXISTS (SELECT 1 FROM pedidos pc WHERE pc.cliente_id = base.cliente_id AND pc.origem != 'bling' AND pc.cancelado = 0)";
    }
    $whereContato[] = clientes_nao_internos_sql('base');
    $cte .= ' WHERE ' . implode(' AND ', $whereContato) . ' ';
    /* Plano 228 — cabeçalho clicável. A ordem padrão continua sendo total_gasto DESC:
       o topo tem de ser o mais quente para quem abre a tela sem clicar em nada. */
    $ordem = $contato_ordem(['nome', 'dias_sem_comprar', 'ultima_compra', 'total_pedidos', 'total_gasto'],
                           ' ORDER BY total_gasto DESC ');
  } else {
    /* Plano 224. Duas origens, e a regra que as define:
         · cancelados → tem pedido, TODOS cancelados  (5.223 em 2026-08-12)
         · cadastro   → nenhum pedido                  (8.615 em 2026-08-12)
       Quem tem pedido cancelado MAS também comprou de verdade NÃO é lead — é
       cliente, e já aparece em Clientes & Vendas (decisão do operador, 2026-08-12).
       O `validos = 0` no WHERE de FORA, sobre o CTE agregado, é o que expressa
       "TODOS cancelados" sem EXISTS correlacionado. */
    $GRUPOS = ['cancelados', 'cadastro', 'todos'];
    $grupo = in_array($_GET['grupo'] ?? '', $GRUPOS, true) ? $_GET['grupo'] : 'todos';

    $cte = "
      WITH agg AS (
        SELECT p.cliente_id AS cid,
               SUM(CASE WHEN p.cancelado = 0 THEN 1 ELSE 0 END) AS validos,
               SUM(CASE WHEN p.cancelado = 1 THEN 1 ELSE 0 END) AS cancelados,
               MAX(CASE WHEN p.cancelado = 1 THEN p.data_criacao END) AS ultima_tentativa
        FROM pedidos p GROUP BY p.cliente_id
      ),
      base AS (
        SELECT c.id AS cliente_id, c.nome, c.email, c.cidade AS local_cidade,
               c.estado AS local_estado, c.data_criacao,
               CASE WHEN agg.cid IS NULL THEN 'cadastro' ELSE 'cancelados' END AS grupo,
               COALESCE(agg.cancelados, 0) AS pedidos_cancelados,
               agg.ultima_tentativa
        FROM clientes c LEFT JOIN agg ON agg.cid = c.id
        WHERE agg.cid IS NULL OR (agg.validos = 0 AND agg.cancelados > 0)
      )
      SELECT * FROM base ";
    $bind = [];
    $whereContato = [];
    if ($grupo !== 'todos') { $whereContato[] = 'grupo = :g'; $bind[':g'] = $grupo; }
    if ($letraContato !== null) {
      $alts = $LETRA_ACENTOS[$letraContato] ?? [$letraContato, strtolower($letraContato)];
      $ph = [];
      foreach ($alts as $i => $ch) { $k = ":letraC{$i}"; $ph[] = $k; $bind[$k] = $ch; }
      $whereContato[] = 'SUBSTR(base.nome, 1, 1) IN (' . implode(',', $ph) . ')';
    }
    if ($canalContato === 'off') {
      /* Leads não tem pedido válido por definição: "apenas cadastro" (0 pedidos)
         não bate NUNCA neste EXISTS -> com OFF ligado a lista de cadastro-puro
         fica vazia. É o comportamento correto (Plano 239), não regressão. Já
         "cancelados" só tem pedido cancelado — por isso, ao contrário do ramo
         sugestões, aqui NÃO exigimos `pc.cancelado = 0`: é o vínculo do pedido
         (mesmo cancelado) com o vendedor que interessa, não se foi pago. */
      $exists = 'EXISTS (SELECT 1 FROM pedidos pc WHERE pc.cliente_id = base.cliente_id AND pc.origem = \'bling\'';
      if ($vendedorContato !== null) { $exists .= ' AND pc.vendedor = :vendedorC'; $bind[':vendedorC'] = $vendedorContato; }
      $exists .= $off_tipo_sql('pc') . ')';   // Plano 272: balcão × link, mesmo predicado da lista
      $whereContato[] = $exists;
    } elseif ($canalContato === 'site') {
      /* Plano 253b — em Leads o `site` é o COMPLEMENTO do off (nenhum pedido bling), e não
         "tem pedido do site": o lead de cadastro-puro não tem pedido NENHUM e sumiria dos
         dois lados. Site = ninguém da loja física encostou; é onde o cadastro-puro mora. */
      $whereContato[] = "NOT EXISTS (SELECT 1 FROM pedidos pc WHERE pc.cliente_id = base.cliente_id AND pc.origem = 'bling')";
    }
    $whereContato[] = clientes_nao_internos_sql('base');
    if ($whereContato) $cte .= ' WHERE ' . implode(' AND ', $whereContato) . ' ';
    // cancelados: o mais recente primeiro (mais fácil de converter). cadastro: idem por cadastro.
    // Plano 228 — cabeçalho clicável, com a mesma whitelist do bloco de sugestões.
    $ordem = $contato_ordem(['nome', 'grupo', 'data_criacao', 'pedidos_cancelados', 'ultima_tentativa'],
                           ' ORDER BY COALESCE(ultima_tentativa, data_criacao) DESC ');
  }

  $cSt = $pdo->prepare("SELECT COUNT(*) FROM (" . $cte . ")");
  foreach ($bind as $k => $v) $cSt->bindValue($k, $v);
  $cSt->execute();
  $total = (int)$cSt->fetchColumn();

  $rSt = $pdo->prepare($cte . $ordem . " LIMIT :per OFFSET :off ");
  foreach ($bind as $k => $v) $rSt->bindValue($k, $v);
  $rSt->bindValue(':per', $per, PDO::PARAM_INT);
  $rSt->bindValue(':off', $off, PDO::PARAM_INT);
  $rSt->execute();

  json_out(['ok' => true, 'rows' => $semDinheiro($rSt->fetchAll()), 'total' => $total,
            'page' => $page, 'per' => $per]);
}

/* Plano 186 — validações do recorte geográfico da LISTA (passo 2). `cidade` é
   texto livre (acento, espaço, hífen) então não dá para validar por regex
   estreita — vai sempre por bindValue, nunca concatenada. Mesmo tratamento que
   `:busca` já recebe neste arquivo. */
$ufLista     = preg_match('/^[A-Za-z]{2}$/', (string)($_GET['uf'] ?? '')) ? strtoupper($_GET['uf']) : null;
$cidadeLista = trim((string)($_GET['cidade'] ?? '')); $cidadeLista = $cidadeLista !== '' ? $cidadeLista : null;

$busca   = trim((string)($_GET['busca'] ?? ''));
$recorte = (string)($_GET['recorte'] ?? 'lista');   // lista | top | top20 | atacado
$inativoOnly = !empty($_GET['inativo']);            // filtro INDEPENDENTE — compõe (AND) com qualquer recorte
// Top N (Plano 066; reusado pelo 069): recorte=top&n=10|15|20|100; `top20` é alias fixo de n=20.
// Plano 220: o 100 entrou para o "Top 100" da aba Clientes. O whitelist é o que
// mantém seguro o `LIMIT $n` interpolado lá embaixo (linha ~351) — se algum dia
// alguém trocar isto por (int) solto, vira injeção de SQL.
$isTop = ($recorte === 'top' || $recorte === 'top20');
$n = ($recorte === 'top20') ? 20
   : (in_array((int)($_GET['n'] ?? 20), [10, 15, 20, 100], true) ? (int)$_GET['n'] : 20);

/* Plano 185 — PÚBLICO é dimensão separada de RECORTE.
   `recorte` diz a FORMA da listagem (lista paginada ou Top N); `publico` diz QUEM
   entra (todos, varejo, atacado). Estavam misturados: o valor `atacado` de `recorte`
   ocupava o mesmo campo que `recorte=top`, e por isso "Top 20 de varejo" — que o operador
   pediu na reunião de 2026-08-06 — era impossível de expressar.
   Mesmo idioma do `inativo` logo acima: compõe (AND) com qualquer recorte. */
$PUBLICOS = ['todos', 'varejo', 'atacado'];
$publico = in_array($_GET['publico'] ?? '', $PUBLICOS, true) ? $_GET['publico'] : 'todos';

/* `$canal`/`$canalSql` (Planos 232/249/253) são lidos no topo do arquivo, antes dos modos
   `pedidos_de` e `locais` — os três honram o canal. Aqui só entram nas CTEs. */

/* `vendedor` filtra por QUEM vendeu (só populada em pedidos origem='bling' — ver
   upsert). Texto livre (nome como está no Bling), então sempre por bind, nunca
   interpolado — mesmo tratamento de `:cidade`/`:busca` no resto do arquivo. */
$vendedorParam = trim((string)($_GET['vendedor'] ?? ''));
$vendedorParam = $vendedorParam !== '' ? $vendedorParam : null;
$vendedorSql = $vendedorParam !== null ? " AND p.vendedor = :vendedor " : "";

$params = [':de' => $de, ':ate' => $ate];
if ($vendedorParam !== null) $params[':vendedor'] = $vendedorParam;

/* Constante -> variável porque o SQL abaixo mora em strings com aspas duplas, e o PHP
   interpola VARIÁVEL mas não CONSTANTE. Com `$minPecas` o predicado sai legível em
   `{$minPecas}`; com a constante seria preciso fechar e reabrir a string em cada uso,
   que é onde se erra uma aspa e o arquivo para de compilar. É `int` vindo do código,
   nunca de request — interpolar é seguro (mesmo idioma do `LIMIT $n` na linha 204). */
$minPecas = ATACADO_MIN_PECAS_PEDIDO;

// CTEs reaproveitados em 2 statements INDEPENDENTES (ver nota 3 acima — nunca
// aninhar WITH dentro de FROM subquery).
//
// ⚠️ DIVERGÊNCIA CONSCIENTE, NÃO CONSERTAR SEM O OPERADOR: aqui o corte é só
// `cancelado = 0`, enquanto metas.php/cupons.php/loja_vendas.php usam o PEDIDO_PAGO_SQL
// (inc/clientes_db.php), que também exclui "aguardando pagamento"/"pagamento devolvido".
// Ou seja: o "total gasto" desta aba conta pedido pendente, e a receita das outras não.
// Trocar por PEDIDO_PAGO_SQL faria o gasto de cliente CAIR na tela — é mudança de número
// que o operador tem que aprovar, não faxina de código. Deixado como estava de propósito.
$cte = "
WITH agg AS (
  SELECT p.cliente_id AS cid, COUNT(*) AS total_pedidos, SUM(p.valor_total) AS total_gasto,
         MAX(p.data_criacao) AS ultima_compra,
         /* Plano 204 — cidade/UF da entrega MAIS RECENTE da janela, de graça.
            No SQLite, quando o GROUP BY tem exatamente UM min()/max(), as bare
            columns saem da linha que produziu esse extremo — comportamento
            documentado (sqlite.org/lang_select.html#bareagg), não padrão SQL.
            É por isso que ele está anotado aqui: se um dia entrar um segundo
            agregado min/max neste CTE, a garantia CAI e estas duas colunas
            passam a ser lixo. Nesse caso troque por um JOIN explícito no pedido
            de MAX(data_criacao). Zero custo hoje: o MAX já existia.
            Serve para a coluna LOCAL parar de mostrar o CADASTRO (que diverge do
            filtro em 15% das linhas — medido: 23 de 151 em São Paulo/90d). */
         p.cidade AS cidade_entrega, p.estado AS estado_entrega
  FROM pedidos p
  WHERE p.cancelado = 0
    AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
    AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
    $canalSql $vendedorSql
  GROUP BY p.cliente_id
),
/* Plano 184 — o maior PEDIDO de cada cliente, em peças.
   Dois níveis de propósito: o SUM interno junta as linhas de item DE UM pedido
   (um pedido com 3 SKUs são 3 linhas), e o MAX externo devolve o maior pedido do
   cliente. Somar direto por cliente, como era antes, transformava 6 compras de 1
   peça em 'atacado' — foi exatamente o defeito que o operador viu na tela.
   Plano 253 — SEM o filtro de vendedor de propósito (esta string PHP é de aspas duplas:
   nada de aspas duplas aqui dentro): o TIPO (Varejo/Atacado) é do cliente no canal e
   período, não de quem vendeu. Com o filtro por vendedor aqui, o cliente Consumidor Final
   (max 17 peças num pedido do Alan, max 4 num da Larissa — banco real, 31/08/2026) era
   Atacado com Alan e Varejo com Larissa, e sumia de Atacado + Larissa. As outras CTEs
   (agg/pagos/devolvidos/brutos) continuam por vendedor: elas dizem o que ESTE vendedor
   vendeu; esta diz quem é o cliente. */
pecas AS (
  SELECT por_pedido.cliente_id AS cid, MAX(por_pedido.pecas_no_pedido) AS max_pecas_pedido
  FROM (
    SELECT p.cliente_id, p.numero, SUM(i.quantidade) AS pecas_no_pedido
    FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
    WHERE p.cancelado = 0
      AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
      AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
      $canalSql
    GROUP BY p.numero
  ) AS por_pedido
  GROUP BY por_pedido.cliente_id
),
/* Plano 160 — receita pelo critério ESTRITO (PEDIDO_PAGO_SQL), SÓ para o
   comparativo da faixa de totais. As LINHAS da tabela continuam saindo de `agg`,
   com `cancelado = 0` — a divergência consciente acima não foi tocada.
   O predicado vem da constante com o alias trocado por str_replace, e não
   reescrito à mão: reescrever foi como as duas cópias divergiram da primeira vez
   (ver inc/clientes_db.php:22-25). */
pagos AS (
  SELECT p.cliente_id AS cid, SUM(p.valor_total) AS receita_paga
  FROM pedidos p
  WHERE " . str_replace(['cancelado', 'situacao'], ['p.cancelado', 'p.situacao'], PEDIDO_PAGO_SQL) . "
    AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
    AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
    $canalSql $vendedorSql
  GROUP BY p.cliente_id
),
/* Plano 241 — a QUEBRA do que fica entre `agg` (cancelado=0) e `pagos` (PEDIDO_PAGO_SQL).
   Por que existe: a tela chamava essa diferença inteira de \"aguardando pagamento\", e
   medido no banco em 2026-08-18 ela é 94% dinheiro que JÁ VOLTOU pro cliente
   (R\$ 93.553 de estorno/devolução em 437 pedidos, contra R\$ 6.379 realmente
   aguardando em 9). O rótulo antigo fazia dinheiro devolvido parecer dinheiro a
   receber. Só o texto muda — `receita` e `receita_paga` seguem intocadas.

   O predicado é o COMPLEMENTO de PEDIDO_PAGO_SQL dentro de cancelado=0, e por isso
   não é reescrito à mão: 'devolvido' é o recorte nomeado, e o que sobra
   (receita − receita_paga − receita_devolvida) é o aguardando de verdade. */
devolvidos AS (
  SELECT p.cliente_id AS cid, SUM(p.valor_total) AS receita_devolvida
  FROM pedidos p
  WHERE p.cancelado = 0
    AND (p.situacao LIKE '%devolvid%' OR p.situacao LIKE '%chargeback%')
    AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
    AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
    $canalSql $vendedorSql
  GROUP BY p.cliente_id
),
/* Plano 228 — DECISÃO DO OPERADOR (2026-08-13): o card PEDIDOS passa a contar TUDO,
   inclusive cancelado e reembolsado. Ele responde \"quantos pedidos entraram\", não
   \"quanto dinheiro entrou\".

   Por que um CTE novo em vez de tirar o `cancelado = 0` do `agg`: aquele filtro faz
   DUAS coisas ao mesmo tempo — conta/soma E define quem é cliente com compra válida.
   Mexer nele mudaria junto a RECEITA (que o operador quer INALTERADA) e faria o
   cliente de pedido-só-cancelado migrar de Leads para esta aba, quebrando a divisão
   das duas telas. Mesmo idioma do CTE `pagos` acima: número alternativo por LEFT JOIN,
   sem tocar nas linhas.

   Só o card PEDIDOS usa isto. RECEITA e TICKET MÉDIO continuam saindo de `agg`
   (`cancelado = 0`) — o ticket dividiria dinheiro real por pedido que nunca foi pago. */
brutos AS (
  SELECT p.cliente_id AS cid, COUNT(*) AS pedidos_brutos
  FROM pedidos p
  WHERE (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
    AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
    $canalSql $vendedorSql
  GROUP BY p.cliente_id
)
";

$whereExtra = " WHERE 1=1 ";
/* Plano 247 (operador, 2026-08-28): Clientes & Vendas é quem JÁ COMPROU. Quem só
   tem cadastro ou só pedido cancelado vive em Leads — é o complemento exato da
   regra de lá (`agg.cid IS NULL OR validos = 0`). Medido no banco real: 0,15 s,
   plano usa idx_pedidos_cliente.
   Plano 249: o 247 também tirava os donos daqui; o operador reverteu — ficavam na lista
   geral e saíam só das Vendas OFF.
   Plano 253 (operador, 31/08, com prints): saem de TODA a aba, em qualquer canal — lista,
   busca, letra, totais e export passam por este $whereExtra. `locais` e `pedidos_de` não
   têm `c.nome` e usam pedido_nao_interno_sql('p') no próprio SQL. */
$whereExtra .= " AND EXISTS (SELECT 1 FROM pedidos pv WHERE pv.cliente_id = c.id AND pv.cancelado = 0) ";
$whereExtra .= " AND " . clientes_nao_internos_sql('c') . " ";
if ($busca !== '') {
  if (preg_match('/^[Bb]?\d{1,12}$/', $busca)) {
    // reunião 2026-07-08: busca única casa nome/email OU número de pedido exato
    $soDigitos = ctype_digit($busca);
    $whereExtra .= " AND (c.nome LIKE :busca OR c.email LIKE :busca
                          OR EXISTS (SELECT 1 FROM pedidos pb WHERE pb.cliente_id = c.id AND pb.numero "
      . ($soDigitos ? "IN (:buscaNum, 'B' || :buscaNum)" : "= :buscaNum") . ")) ";
    $params[':buscaNum'] = strtoupper($busca);
  } else {
    $whereExtra .= " AND (c.nome LIKE :busca OR c.email LIKE :busca) ";
  }
  $params[':busca'] = '%' . $busca . '%';
}
/* O público entra como AND, então compõe com Top N e com "sem comprar há tempo".
   `varejo` é a negação exata de `atacado` — o COALESCE cobre cliente sem nenhum
   pedido (max_pecas_pedido NULL), que é varejo por definição, não "indefinido". */
if ($publico === 'atacado') {
  $whereExtra .= " AND (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecas}) ";
} elseif ($publico === 'varejo') {
  $whereExtra .= " AND (COALESCE(pecas.max_pecas_pedido, 0) <  {$minPecas}) ";
}
if ($inativoOnly) {
  // AND independente do recorte — dá pra ver, ex., "Top 20 que ficaram inativos".
  $whereExtra .= " AND (agg.ultima_compra IS NULL
                        OR CAST(julianday('now') - julianday(agg.ultima_compra) AS INTEGER) >= 60) ";
}
/* Plano 186 — recorte geográfico da LISTA. É o que liga a tabela de localização
   à tabela de clientes: clicar numa cidade seta estes dois parâmetros.
   O critério é "tem pedido entregue ali", não "o cadastro diz que mora ali": o
   EXISTS olha `pedidos`, a mesma fonte da agregação do modo `locais` acima. Usar
   `clientes.cidade` (o cadastro) daria números diferentes dos da tabela de cima,
   e duas contagens divergentes na mesma tela é o defeito que o plano 160 já
   teve de consertar nesta aba. */
if ($ufLista !== null || $cidadeLista !== null) {
  /* Plano 204 — o EXISTS honra o período, igual ao modo `locais` (linhas 76-77).
     Sem isto os dois blocos da MESMA tela discordavam: a tabela "Por localização"
     dizia 31 clientes em São Paulo/30d e a lista abaixo dizia 35, porque o EXISTS
     aceitava pedido de QUALQUER época e o `agg.cid IS NOT NULL` (linha 251) só exigia
     compra na janela em QUALQUER lugar. Medido em 90d: 165 -> 151 clientes, e a
     receita do card para de somar pedido entregue fora da cidade filtrada.
     `:de`/`:ate` já estão em $params (linha 134) e já são bindados nos três
     statements — o driver SQLite aceita o mesmo nome repetido. */
  $whereExtra .= " AND EXISTS (SELECT 1 FROM pedidos pg WHERE pg.cliente_id = c.id AND pg.cancelado = 0
                               AND (:de IS NULL OR substr(pg.data_criacao,1,10) >= :de)
                               AND (:ate IS NULL OR substr(pg.data_criacao,1,10) <= :ate) ";
  if ($ufLista !== null)     { $whereExtra .= " AND pg.estado = :ufl "; $params[':ufl'] = $ufLista; }
  if ($cidadeLista !== null) { $whereExtra .= " AND pg.cidade = :cidl "; $params[':cidl'] = $cidadeLista; }
  $whereExtra .= " ) ";
}

/* Plano 160 — DECISÃO DO OPERADOR (2026-08-03): o período passa a filtrar a LISTA.
 *
 * Até aqui `de`/`ate` entravam só nos CTEs `agg`/`pecas`, e a lista saía de
 * `FROM clientes c LEFT JOIN agg` — ou seja, recortavam os NÚMEROS de cada cliente
 * e não quem aparecia. Escolher "30 dias" mantinha as 49.287 linhas da base, das
 * quais 235 tinham compra na janela. Um filtro que não filtra.
 *
 * As DUAS exceções abaixo não são detalhe; sem elas trocaríamos um defeito por outro:
 *
 *  - BUSCA: procurar por nome tem de achar qualquer pessoa, sempre. Com o período
 *    restringindo, buscar alguém que não comprou naquela janela devolveria vazio —
 *    e a tela é usada justamente para achar cliente pelo nome/e-mail/nº de pedido.
 *    Desde o Plano 247, "qualquer pessoa" significa entre quem já comprou; quem
 *    nunca comprou fica em Leads, por decisão do operador.
 *
 *  - SÓ INATIVOS: "inativo" É a ausência de compra. Cruzar com "quem comprou no
 *    período" é contradição por construção — e note que `agg.ultima_compra` já é
 *    period-filtered, então a combinação sempre foi incoerente, não é regressão. */
$filtraLista = ($de !== null || $ate !== null) && $busca === '' && !$inativoOnly;
if ($filtraLista) $whereExtra .= " AND agg.cid IS NOT NULL ";

/* Plano 232 — canal/vendedor SEMPRE restringem quem aparece na lista, diferente do
   período acima: período é uma janela solta que busca/inativo têm motivo pra
   ignorar (ver o comentário do Plano 160 acima); canal é a escolha explícita do
   filtro "Vendas OFF" — filtrar por nome DENTRO da loja física continua sendo
   "só quem comprou na loja física", nunca vira "todo mundo". `agg` já carrega
   $canalSql/$vendedorSql na própria WHERE (acima), então isto só decide quem
   aparece quando o cliente não tem NENHUM pedido que bata com o canal/vendedor. */
if ($canal !== 'todos' || $vendedorParam !== null) $whereExtra .= " AND agg.cid IS NOT NULL ";

/* Plano 232 — letra=A..Z filtra pelo primeiro caractere do nome, dobrando acento
   (À/Á/Â/Ã->A etc.) porque o operador pensa em "os clientes com A", não em
   variação diacrítica. Mapa fixo -> só bind de char único, nunca concatenado.
   $LETRA_ACENTOS já foi declarado mais acima (antes do bloco $recorteContato,
   plano 239) — reusado aqui, nunca duplicado. */
$letraParam = strtoupper((string)($_GET['letra'] ?? ''));
$letraParam = preg_match('/^[A-Z]$/', $letraParam) ? $letraParam : null;
if ($letraParam !== null) {
  $alts = $LETRA_ACENTOS[$letraParam] ?? [$letraParam, strtolower($letraParam)];
  $ph = [];
  foreach ($alts as $i => $ch) { $k = ":letra{$i}"; $ph[] = $k; $params[$k] = $ch; }
  $whereExtra .= " AND SUBSTR(c.nome, 1, 1) IN (" . implode(',', $ph) . ") ";
}

/* `brutos` é 1 linha por cliente (GROUP BY cliente_id), então o LEFT JOIN não
   duplica linha nenhuma — o COUNT(*) da linha 475 e a paginação seguem intactos. */
/* `agg` e `pecas` ficam na BASE porque as três queries dependem deles: o $whereExtra
   filtra por `pecas.max_pecas_pedido` (atacado/varejo) e por `agg.ultima_compra`/`agg.cid`
   (inativo, período, canal), e o $selectCols lê os dois. Tirar qualquer um daqui MUDA
   quem entra na lista. */
$joinBase = " FROM clientes c LEFT JOIN agg ON agg.cid = c.id LEFT JOIN pecas ON pecas.cid = c.id ";
$joinTail = $joinBase . $whereExtra;
/* Plano 241/242: `pagos`, `brutos` e `devolvidos` entram SÓ na query de totais (um card,
   uma vez por request) e NÃO no $joinTail, que o COUNT e a query PAGINADA de linhas também
   usam. O 241 já tinha feito isso com `devolvidos`; `pagos` e `brutos` ficaram para trás na
   base e eram JOIN morto nas outras duas — nenhuma delas lê `receita_paga` nem
   `pedidos_brutos`, e o WHERE não filtra por eles (conferido linha a linha).
   Medido em 2026-08-18 no banco de 72k pedidos: COUNT com os dois JOINs mortos = 228-230 ms
   quente, sem eles = 153-154 ms (−33%), e o mesmo desperdício se repetia na query de linhas.
   Coluna que ninguém lê não pode mudar número na tela — por isso o risco é zero. */
$joinTotais = $joinBase
  . " LEFT JOIN pagos ON pagos.cid = c.id "
  . " LEFT JOIN brutos ON brutos.cid = c.id "
  . " LEFT JOIN devolvidos ON devolvidos.cid = c.id " . $whereExtra;

/* Plano 206 — no modo Top N o front lê SÓ `rows` (app-gestao.js:513-517). O count e os
   totais custavam 0,33 s medidos — duas materializações completas dos CTEs `agg`,
   `pecas` e `pagos` — e eram jogados fora a cada carregamento da aba e a cada clique em
   varejo/atacado/todos. `total` vira a contagem das próprias linhas, que é o número
   honesto para uma lista de tamanho fixo. */
$total = 0;
$totais = null;

/* Plano 243 — o COUNT deixa de ser uma varredura própria.
   Ele recomputava os CTEs `agg` e `pecas` inteiros só para devolver um número que a
   query de linhas, logo abaixo, já vai varrer de novo com exatamente o mesmo WHERE.
   Medido: ~150 ms por página, num endpoint que gasta ~575 ms.
   `COUNT(*) OVER()` traz o total da janela filtrada junto de cada linha — mesmo
   resultado matemático, uma varredura a menos.

   Duas guardas, porque o barato aqui sairia caro:
   1. VERSÃO. Window function exige SQLite >= 3.25 (2018). O servidor da HostGator não
      é inspecionável daqui (não há shell, só SFTP), então em vez de apostar a tela
      inteira numa suposição, o código detecta e cai no COUNT separado se for antigo.
   2. PÁGINA VAZIA. Sem linha nenhuma não há de onde ler o total — e "0 linhas" tem dois
      significados diferentes: filtro sem resultado (total 0, correto) ou página além do
      fim (total > 0, e responder 0 apagaria o paginador). Só nesse caso raro paga-se o
      COUNT, preservando o número certo. */
$contaComJanela = !$isTop
  && version_compare((string) $pdo->getAttribute(PDO::ATTR_SERVER_VERSION), '3.25.0', '>=');

if (!$isTop) {
if (!$contaComJanela) {
  // SQLite antigo: caminho de sempre, statement independente.
  $countSt = $pdo->prepare($cte . "SELECT COUNT(*) " . $joinTail);
  foreach ($params as $k => $v) {
    $countSt->bindValue($k, $v, is_null($v) ? PDO::PARAM_NULL : PDO::PARAM_STR);
  }
  $countSt->execute();
  $total = (int) $countSt->fetchColumn();
}

/* Totais do recorte (plano 160). A aba se chama "Clientes & Vendas" e até aqui só
   mostrava a CONTAGEM de clientes — nenhum número de venda.

   Duas receitas de propósito:
     receita      -> mesmo critério das linhas da tabela (cancelado = 0), para bater
                     com a soma das colunas que estão na tela;
     receita_paga -> PEDIDO_PAGO_SQL, o critério de metas.php/cupons.php.
   A diferença é real (0,88% no histórico, 5,8% nos últimos 90 dias) e a tela
   precisa MOSTRÁ-LA: quem compara as duas páginas hoje acha que uma está quebrada. */
$totSt = $pdo->prepare($cte . "SELECT
    COUNT(*)                                    AS clientes,
    COALESCE(SUM(agg.total_pedidos), 0)         AS pedidos,
    COALESCE(SUM(brutos.pedidos_brutos), 0)     AS pedidos_brutos,
    COALESCE(SUM(agg.total_gasto), 0.0)         AS receita,
    COALESCE(SUM(pagos.receita_paga), 0.0)      AS receita_paga,
    COALESCE(SUM(devolvidos.receita_devolvida), 0.0) AS receita_devolvida " . $joinTotais);
foreach ($params as $k => $v) {
  $totSt->bindValue($k, $v, is_null($v) ? PDO::PARAM_NULL : PDO::PARAM_STR);
}
$totSt->execute();
$t = $totSt->fetch() ?: ['clientes' => 0, 'pedidos' => 0, 'pedidos_brutos' => 0, 'receita' => 0, 'receita_paga' => 0, 'receita_devolvida' => 0];
$totais = [
  'clientes'     => (int) $t['clientes'],
  /* `pedidos` = tudo (plano 228), é o que o card mostra.
     `pedidos_validos` = só não-cancelado; continua sendo o divisor do ticket, para o
     ticket não cair por dividir dinheiro real por pedido que nunca foi pago. */
  'pedidos'         => (int) $t['pedidos_brutos'],
  'pedidos_validos' => (int) $t['pedidos'],
  'receita'      => (float) $t['receita'],
  'receita_paga' => (float) $t['receita_paga'],
  /* Plano 241 — quebra do que NÃO está em receita_paga, para a tela parar de chamar
     estorno de "aguardando pagamento". Ver o CTE `devolvidos`. */
  'receita_devolvida' => (float) $t['receita_devolvida'],
  'ticket'       => ((int) $t['pedidos']) > 0 ? round(((float) $t['receita']) / ((int) $t['pedidos']), 2) : 0.0,
  'lista_filtrada_por_periodo' => $filtraLista,
  'publico'      => $publico,
];
// `ticket` fica — ver a nota de CAMPOS_DINHEIRO no topo.
if (!$verReceita) unset($totais['receita'], $totais['receita_paga'], $totais['receita_devolvida']);
}   // fim do if (!$isTop) — Top N não computa count/totais

// página — statement independente (mesmo $cte, mesmo $whereExtra)
$selectCols = "
  c.id AS cliente_id, c.nome, c.email, c.tipo, c.cidade, c.estado,
  /* Plano 204: a coluna LOCAL da tela usa ESTAS, não c.cidade/c.estado. O fallback
     para o cadastro cobre o cliente que aparece na lista sem compra na janela
     (busca e 'sem comprar há tempo' isentam o período — ver a nota da linha 234). */
  COALESCE(agg.cidade_entrega, c.cidade) AS local_cidade,
  COALESCE(agg.estado_entrega, c.estado) AS local_estado,
  (c.tipo = 'PJ') AS pessoa_juridica,
  (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecas}) AS atacado,
  COALESCE(pecas.max_pecas_pedido, 0) AS max_pecas_pedido,
  COALESCE(agg.total_pedidos, 0) AS total_pedidos,
  COALESCE(agg.total_gasto, 0.0) AS total_gasto,
  agg.ultima_compra,
  CASE WHEN agg.ultima_compra IS NULL THEN NULL
       ELSE CAST(julianday('now') - julianday(agg.ultima_compra) AS INTEGER) END AS dias_sem_comprar
";
/* Plano 243 — a contagem viaja junto das linhas (ver a nota do $contaComJanela).
   A coluna é removida de cada linha antes de responder: é mecanismo interno, não dado
   que o front deva conhecer. */
$colTotal = $contaComJanela ? ", COUNT(*) OVER() AS _total_filtro" : "";
$rowsSql = $cte . "SELECT " . $selectCols . $colTotal . $joinTail . " ORDER BY $sort $dir ";
if ($isTop) {
  $rowsSql .= " LIMIT $n ";   // $n é inteiro validado do whitelist [10,15,20,100] — seguro interpolar
} else {
  $rowsSql .= " LIMIT :per OFFSET :offset ";
  $params[':per'] = $per;
  $params[':offset'] = $offset;
}
$rowsSt = $pdo->prepare($rowsSql);
foreach ($params as $k => $v) {
  $type = is_null($v) ? PDO::PARAM_NULL : (is_int($v) ? PDO::PARAM_INT : PDO::PARAM_STR);
  $rowsSt->bindValue($k, $v, $type);
}
$rowsSt->execute();
$rows = $rowsSt->fetchAll();

/* Plano 294 — só com "Vendas OFF" ligado: a linha do cliente já mostra só o balcão
   (correção Todos+OFF, #146), mas os títulos não avisavam. Cada linha ganha
   `ultima_compra_site` = a compra mais recente do cliente FORA do balcão (mesmo
   predicado de `canal=site` acima: `p.origem != 'bling'`), com o MESMO critério de
   "compra" do agg (cancelado=0, período :de/:ate) — SEM `$vendedorSql`: o vendedor só
   existe em pedido do Bling, aplicá-lo aqui zeraria toda venda de site quando o
   operador filtra por vendedor. `canal=todos`/`site` não entram aqui: resposta
   idêntica à de hoje, sem a chave nova.
   Calculado só para os ids da PÁGINA (≤ $per), não o universo: IN() usa
   idx_pedidos_cliente (EXPLAIN QUERY PLAN: "SEARCH p USING INDEX idx_pedidos_cliente
   (cliente_id=?)" — conferido em deploy/test-clientes-off-ultima-site.php). */
if ($canal === 'off' && $rows) {
  $ids = array_values(array_unique(array_map(static fn($r) => (int) $r['cliente_id'], $rows)));
  $ph = implode(',', array_fill(0, count($ids), '?'));
  $siteSt = $pdo->prepare("
    SELECT p.cliente_id AS cid, MAX(p.data_criacao) AS ultima_compra_site
    FROM pedidos p
    WHERE p.cliente_id IN ($ph)
      AND p.cancelado = 0
      AND p.origem != 'bling'
      AND (? IS NULL OR substr(p.data_criacao,1,10) >= ?)
      AND (? IS NULL OR substr(p.data_criacao,1,10) <= ?)
    GROUP BY p.cliente_id
  ");
  $siteSt->execute([...$ids, $de, $de, $ate, $ate]);
  $siteMap = [];
  foreach ($siteSt->fetchAll() as $sr) $siteMap[(int) $sr['cid']] = $sr['ultima_compra_site'];
  foreach ($rows as &$rr) $rr['ultima_compra_site'] = $siteMap[(int) $rr['cliente_id']] ?? null;
  unset($rr);
}

if ($isTop) $total = count($rows);
elseif ($contaComJanela) {
  if ($rows) {
    $total = (int) $rows[0]['_total_filtro'];
    foreach ($rows as &$__r) { unset($__r['_total_filtro']); }
    unset($__r);   // solta a referência do foreach — sem isto a última linha vira alias
  } else {
    /* Página sem linhas. Distinguir "filtro não achou ninguém" (total 0) de "pediram
       página além do fim" (total > 0) exige a contagem — e só aqui ela é paga.
       Responder 0 no segundo caso apagaria o paginador e prenderia o operador na
       página vazia, sem caminho de volta. */
    $countSt = $pdo->prepare($cte . "SELECT COUNT(*) " . $joinTail);
    foreach ($params as $k => $v) {
      if ($k === ':per' || $k === ':offset') continue;   // não existem nesta query
      $countSt->bindValue($k, $v, is_null($v) ? PDO::PARAM_NULL : PDO::PARAM_STR);
    }
    $countSt->execute();
    $total = (int) $countSt->fetchColumn();
  }
}

/* Plano 206 — as duas varriam 70.688 linhas em TODA request (a segunda faz SCAN: não
   há índice em `pedidos.origem`), inclusive nas 200 do export CSV. E o front só usa
   `range` na PRIMEIRA resposta (app-gestao.js:297: `if (CLI_RANGE.min == null`). O
   `range` muda no máximo uma vez por dia; o selo do webhook é do rodapé da página 1. */
$range = ['mn' => null, 'mx' => null];
$wh = ['ult' => null, 'n' => 0];
if (!$isTop && $page === 1) {
  $range = $pdo->query("SELECT MIN(substr(data_criacao,1,10)) AS mn, MAX(substr(data_criacao,1,10)) AS mx FROM pedidos WHERE cancelado = 0")->fetch();
  $wh = $pdo->query("SELECT MAX(updated_at) AS ult, COUNT(*) AS n FROM pedidos WHERE origem = 'webhook'")->fetch();
}

json_out(['ok' => true, 'total' => $total, 'rows' => $semDinheiro($rows), 'page' => $page, 'per' => $per,
          'totais' => $totais,
          'local' => ['uf' => $ufLista, 'cidade' => $cidadeLista],
          'range' => ['min' => $range['mn'] ?? null, 'max' => $range['mx'] ?? null, 'de' => $de, 'ate' => $ate],
          'webhook' => ['ultimo' => $wh['ult'] ?? null, 'total' => (int)($wh['n'] ?? 0)]]);
