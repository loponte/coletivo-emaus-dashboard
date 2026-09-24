<?php
/* inc/clientes_db.php — conexão com o banco de clientes/pedidos/produtos (Plano 060/061).
   Arquivo PRÓPRIO, separado de app.sqlite. O schema nasce no coletor Python
   (collector/clientes_db.py).

   ESCRITA: só as funções de webhook/import daqui (`clientes_db_upsert_webhook_pedido`,
   `clientes_db_upsert_webhook_produto` e — desde o Plano 232 — `clientes_db_upsert_bling_lote`,
   chamada por web/api/webhook_bling.php e web/api/bling_import.php, mais as duas irmãs do
   Plano 244 que o mesmo webhook usa: `clientes_db_bling_excluido` e
   `clientes_db_bling_curar_pendentes`) — são a borda de tempo real/lote da Loja Integrada
   e do Bling. Qualquer OUTRA query neste arquivo, e todo o api/clientes.php, é SOMENTE
   LEITURA. Não abra outra porta de escrita sem ser um webhook/import de fonte externa. */

/* Predicado de "pedido PAGO" — a definição de venda que vale para TODO o painel.
 *
 * A reunião pediu só venda aprovada/paga: exclui cancelado, pendente e estorno. Confirmado
 * contra o DISTINCT de `situacao` do banco real (2026-07):
 *   CONTA:     "Pedido Entregue", "Pedido Enviado", "Pedido Pago", "Pedido em separação",
 *              "Faturado", "Pedido pronto para retirada", "Em produção".
 *   NÃO conta: "Pedido Cancelado" (cancelado=1), "Pagamento devolvido",
 *              "Aguardando pagamento", "Pagamento em análise".
 *
 * Vive AQUI porque metas.php, cupons.php e loja_vendas.php precisam responder a mesma
 * pergunta ("quanto vendemos?") e duas páginas do painel dando números diferentes destrói a
 * confiança nas duas. Estava copiado literalmente em metas.php:36 e cupons.php:22 — e já
 * havia divergido: api/clientes.php usa só `cancelado = 0` (ver a nota lá).
 * Quem for somar/contar venda: use esta constante. NÃO reescreva o predicado no chamador.
 *
 * "Em aberto" é a situação do Bling para venda de loja física ainda não concluída (plano 237,
 * 17/08/2026) — espelho da exclusão de "Aguardando pagamento" da Loja Integrada. `IS NOT` e
 * não `!=`: `situacao` pode ser NULL, e `NULL != 'Em aberto'` é NULL — o pedido NULL sumiria
 * das vendas; `IS NOT` preserva o comportamento atual para NULL. */
const PEDIDO_PAGO_SQL = "cancelado = 0 AND situacao NOT LIKE '%ancelad%' AND situacao NOT LIKE '%agamento%' AND situacao IS NOT 'Em aberto'";

/* Plano 247 — pessoas INTERNAS (donos) que aparecem como "cliente" porque lançam
   no Bling as peças que levam para eventos. Por NOME normalizado, não por id: o
   Bling cria um contato novo a cada cadastro repetido (o Antonio já tem dois ids).
   Plano 249 (operador, 2026-08-28): os PEDIDOS deles saem das Vendas OFF (canal=off em
   api/clientes.php e off_* em api/loja_vendas.php) — a loja física é o canal dos
   vendedores, e peça de evento dos donos não é venda de vendedor.
   Plano 253 (operador, 2026-08-31, com prints): eles saem de TODA a aba Clientes &
   Vendas — lista, busca, letra, locais, totais e export, em qualquer canal — e a Maria
   Auxiliadora entra na lista (1 pedido Bling de R$ 30 mil em 28/08 que não é venda).
   Continuam fora de Sugestões de WhatsApp e Leads (ninguém vai chamá-los). A receita
   GERAL, as Metas e a página Loja continuam contando esses pedidos (decisão do 249 que
   o 253 NÃO reverteu — o pedido foi só a aba). */
const CLIENTES_INTERNOS_NOMES = ['ANTONIO MORAIS MACHADO DIAS', 'CIBELE SANTIAGO DE AQUINO DIAS', 'MARIA AUXILIADORA FELZEMBURG CASTELAR'];
function _clientes_internos_lista_sql(): string {
  return implode(',', array_map(fn($n) => "'" . str_replace("'", "''", $n) . "'", CLIENTES_INTERNOS_NOMES));
}
/** predicado SQL "não é interno" para a tabela/alias dado (coluna `nome`)
 *
 * COALESCE obrigatório: em SQL, `NULL NOT IN (...)` é NULL, não TRUE — cliente sem nome
 * reprova no predicado e SOME da tela inteira, em silêncio. Medido no banco de produção
 * em 2026-09-02: os pedidos B64499 (R$ 334,00) e B64511 (R$ 298,27) desapareciam da
 * receita de Clientes & Vendas porque o esqueleto criado pelo webhook magro do Bling
 * ficou com `nome` NULL (o Bling tem os nomes; a autocura marcou detalhe_ok=1 sem
 * gravá-los). R$ 632,27 fora do card sem aparecer em nenhum outro lugar.
 * Sem nome não é o mesmo que ser dono — quem não tem nome NÃO é interno. */
function clientes_nao_internos_sql(string $alias): string {
  return "UPPER(TRIM(COALESCE($alias.nome, ''))) NOT IN (" . _clientes_internos_lista_sql() . ")";
}
/** predicado SQL "pedido não é de interno" para o alias de `pedidos` (coluna `cliente_id`) — Plano 249 */
function pedido_nao_interno_sql(string $alias): string {
  return "$alias.cliente_id NOT IN (SELECT id FROM clientes WHERE UPPER(TRIM(nome)) IN (" . _clientes_internos_lista_sql() . "))";
}

/* Quantas peças, NUM ÚNICO PEDIDO, fazem de alguém cliente de atacado.
 *
 * Decisão do operador na reunião de 2026-08-06: "10, 15 peças e um pedido só".
 * O ponto que ele levantou foi o "um pedido só" — a regra anterior somava as peças de
 * TODOS os pedidos do período, então quem comprava 1 camiseta por mês virava atacadista.
 * Medido no banco real na época da troca: a regra antiga marcava 3.336 clientes, esta
 * marca 464, e os 464 são subconjunto — ninguém novo entra, 2.872 param de aparecer errado.
 *
 * Ser PJ NÃO é mais critério (eram 387 clientes, 274 deles sem nenhum pedido de 10 peças).
 * O `tipo = 'PJ'` continua vindo no payload como etiqueta informativa — útil na emissão
 * de nota —, mas não decide mais o recorte.
 *
 * Vive aqui, e não dentro do SQL de api/clientes.php, pelo mesmo motivo do PEDIDO_PAGO_SQL
 * logo acima: quando o plano 189 (sugestão por correlação) precisar separar atacado de
 * varejo, tem de perguntar a MESMA coisa. Duas telas com dois limiares é como a regra
 * antiga divergiu de collector/loja_analyze.py. */
const ATACADO_MIN_PECAS_PEDIDO = 10;

/* Pisos da sugestão por correlação (plano 189).
 *
 * Sem piso, "lift" premia coincidência: dois clientes que compraram as mesmas duas
 * peças raras produzem afinidade infinita e uma recomendação que não se sustenta.
 * Medido no banco real na época: dos 3.440 produtos com venda, 1.566 têm menos de 10
 * compradores — para eles a resposta honesta da tela é "ainda não dá para sugerir",
 * e não uma lista fraca com cara de recomendação.
 *
 * CORRELACAO_MIN_BASE  = quantos clientes o produto SUGERIDO precisa ter ao todo
 * CORRELACAO_MIN_JUNTOS = quantos clientes precisam ter comprado OS DOIS
 *
 * Por que lift e não contagem: ordenar por nº de compradores em comum devolve os
 * campeões de venda para QUALQUER produto clicado (medido: JESUS IS KING, TRINITY e
 * SALVATION IS HERE apareciam no topo de tudo). Lift = P(Y|X) / P(Y) responde
 * "quem levou X tem QUANTAS VEZES mais chance de levar Y do que um cliente qualquer",
 * que é a pergunta que o operador fez na reunião de 2026-08-06. */
const CORRELACAO_MIN_BASE   = 30;
const CORRELACAO_MIN_JUNTOS = 10;

/* Quantos produtos do cliente entram como BASE da correlação (plano 205).
 *
 * `api/correlacao.php?cliente=` roda uma query com o CTE `cp` (DISTINCT sobre
 * pedidos ⋈ pedido_itens, 144.491 linhas) POR produto que o cliente já comprou.
 * Medido no banco real: 1 produto = 0,20 s · 7 (p95) = 1,22 s · 20 = 3,54 s ·
 * 423 (o máximo da base, cliente 13778108) = ~76 s — acima do max_execution_time
 * de 30 s da hospedagem compartilhada. Ou seja, para o cliente de histórico mais
 * longo a sugestão não ficava lenta, ela FALHAVA.
 *
 * 20 porque é onde o pior caso cabe folgado no limite de tempo (3,5 s medidos) e
 * porque a mediana de produtos por cliente é 1 e o p95 é 7 — na prática o teto não
 * encosta em 95% dos clientes. As bases escolhidas são as de compra MAIS RECENTE:
 * sugestão a partir do que a pessoa comprou agora é mais defensável que a partir do
 * que ela comprou em 2021.
 *
 * ⚠️ Este teto NÃO vale para a lista de exclusão: o que o cliente já tem continua
 * sendo lido INTEIRO, senão o 21º produto dele viraria sugestão para ele mesmo. */
const CORRELACAO_MAX_BASES = 20;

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
  /* Plano 206 — os defaults do SQLite não servem para um banco de 54 MB (13.755 páginas
     de 4 KB). Medido, mesma carga (os 3 statements de api/clientes.php), cache do SO
     quente: 0,561 s -> 0,468 s (−17 %).
       cache_size negativo = KiB, não páginas: 64 MB de cache de página no lugar de 8 MB.
       temp_store=MEMORY  = os TEMP B-TREE (todo CTE deste endpoint cria pelo menos 3:
                            GROUP BY, DISTINCT, ORDER BY) param de escrever em DISCO.
                            É de onde vem a maior parte do ganho em disco compartilhado.
       mmap_size          = 256 MB: page read vira acesso a memória em vez de pread().
     journal_mode NÃO é setado aqui de propósito — já é `wal` e é persistente no arquivo;
     escrever nele numa conexão de leitura pediria lock. */
  $pdo->exec('PRAGMA cache_size = -65536');
  // Plano 256 — mesmo motivo do busy_timeout em db(): dois webhooks simultâneos escrevendo
  // aqui não podem falhar na hora com "database is locked".
  $pdo->exec('PRAGMA busy_timeout = 5000');
  $pdo->exec('PRAGMA temp_store = MEMORY');
  $pdo->exec('PRAGMA mmap_size = 268435456');
  return $pdo;
}

/* Data da LI -> hora LOCAL (America/Sao_Paulo), o fuso em que TODO o resto da coluna
 * `pedidos.data_criacao` já está (Plano 153, autorizado pelo operador).
 *
 * Medido em 27/07/2026 contra produção, comparando o mesmo pedido nas duas fontes:
 *   pedido 71530 -> API da LI: 20:39:52 (local)  ·  host gravou: 23:39:52  (+3 h)
 *   pedido 71529 -> API: 19:04:49  ·  host: 22:04:49  (+3 h)
 *   pedido 71527 -> API: 17:00:33  ·  host: 20:00:33  (+3 h)
 * Ou seja: o WEBHOOK manda UTC (sufixo 'Z'), a API da LI manda LOCAL (sem marcador). O
 * `substr(...,0,19)` de antes cortava o 'Z' e gravava UTC como se fosse local — 268 linhas
 * 3 h adiantadas no meio de 70.316 corretas, e o metas.php/loja_vendas.php assumem local.
 *
 * `new DateTime($v, $tz)` resolve os DOIS casos sem `if`: o 2º argumento é usado SÓ quando a
 * string não traz fuso, então 'Z' converte e string nua é lida como local (não desloca).
 * O fuso vai EXPLÍCITO de propósito: depender do default do PHP fazia a string nua ser lida
 * como UTC quando o bootstrap.php não estava carregado — foi assim que o
 * deploy/test-item-preco.php pegou 14:09 no lugar de 17:09. Não troque por regex de string. */
function _li_data_local(?string $v): ?string {
  $v = trim((string)$v);
  if ($v === '') return null;
  try {
    $tz = new DateTimeZone('America/Sao_Paulo');
    return (new DateTime($v, $tz))->setTimezone($tz)->format('Y-m-d\TH:i:s');
  } catch (Throwable $e) {
    return substr($v, 0, 19);   // formato inesperado: guarda como vinha, nunca perde o pedido
  }
}

/* Conserta, UMA vez, as linhas que já entraram em UTC (Plano 153).
 *
 * Marcado em `PRAGMA user_version` (era 0 nos dois bancos, verificado): sem marcador, rodar
 * duas vezes tiraria 6 h. `strftime` com 'T' explícito porque o `datetime()` do SQLite
 * devolve com ESPAÇO no lugar do T e quebraria o formato da coluna.
 *
 * Só `origem='webhook'`: as linhas de 'api' e 'seed' JÁ são locais. E só elas são de 2026,
 * então -3 h é seguro — o Brasil não tem horário de verão desde 2019, e as linhas antigas
 * (que poderiam ser UTC-2 no verão) não são tocadas. */
function _normaliza_fuso_pedidos(PDO $pdo): void {
  try {
    if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() >= 1) return;
    $n = $pdo->exec("UPDATE pedidos
                     SET data_criacao = strftime('%Y-%m-%dT%H:%M:%S', data_criacao, '-3 hours')
                     WHERE origem = 'webhook' AND data_criacao IS NOT NULL");
    $pdo->exec('PRAGMA user_version = 1');
    if ($n) audit('fuso_pedidos_normalizado', null, "linhas=$n (webhook UTC -> local)");
  } catch (Throwable $e) {
    // Nunca derrubar o webhook por causa disto: pedido gravado com 3 h de erro é muito
    // melhor que pedido perdido. Fica para a próxima entrega tentar.
  }
}

/* Migrações de schema/dados que rodam no CAMINHO DE ESCRITA (Plano 153).
 *
 * Chamada pelos DOIS webhooks, de propósito. Estavam só no de pedido, e o resultado é que
 * ficavam armadas mas não aplicadas: depois de um deploy, `PRAGMA user_version` seguia 0 e as
 * colunas de preço não existiam até a próxima venda chegar — podia levar horas. O webhook de
 * PRODUTO também tem conexão de escrita e é disparável em segurança (o backfill), então é por
 * ele que a migração de fato acontece.
 *
 * Tudo aqui é idempotente e guardado. Chamar SEMPRE FORA de transação — o ALTER seria
 * desfeito por um rollback deixando o cache dizendo que a coluna existe. */
function _migrar_banco(PDO $pdo): array {
  $comPreco = _pedido_itens_tem_preco($pdo);
  $comWebhookEm = _pedidos_tem_webhook_em($pdo);
  $comIndiceGeo = _pedidos_tem_indice_geo($pdo);   // Plano 203
  $comVendedor = _pedidos_tem_vendedor($pdo);      // Plano 232
  $numeroTexto = _pedidos_numero_e_texto($pdo);    // Plano 232 — precisa vir DEPOIS de _pedidos_tem_vendedor
  $comBling = _pedidos_tem_bling_cols($pdo);       // Plano 244 — precisa vir DEPOIS de _pedidos_numero_e_texto
  $comEnvio = _pedidos_tem_envio($pdo);            // Plano 276 — depois de _pedidos_tem_bling_cols
  _normaliza_fuso_pedidos($pdo);
  return ['itens_preco' => $comPreco, 'pedidos_webhook_em' => $comWebhookEm,
          'pedidos_indice_geo' => $comIndiceGeo, 'pedidos_vendedor' => $comVendedor,
          'pedidos_numero_texto' => $numeroTexto, 'pedidos_bling_cols' => $comBling,
          'pedidos_envio' => $comEnvio];
}

/* Garante as colunas de preço em `pedido_itens` e diz se estão disponíveis (Plano 153).
 *
 * Existe porque `CREATE TABLE IF NOT EXISTS` **não acrescenta coluna em tabela que já
 * existe** — e o banco de produção nasceu sem elas. O par em Python é
 * `clientes_db.migrar_colunas()`; se acrescentar coluna lá, acrescente aqui.
 *
 * Falha de ALTER não pode derrubar o webhook: se não der para migrar (permissão, banco
 * travado), devolve false e o INSERT segue sem as colunas de preço — pedido gravado sem
 * preço é muito melhor que pedido perdido. */
function _pedido_itens_tem_preco(PDO $pdo): bool {
  /* Cache POR CONEXÃO, não por processo. Um `static $ok` simples parece equivalente (em
     produção é uma conexão por request) mas é bug latente: o segundo banco visto pelo mesmo
     processo herdaria a resposta do primeiro e o INSERT apontaria para coluna inexistente.
     Foi assim que o deploy/test-item-preco.php quebrou antes desta linha existir. */
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $cols = [];
    foreach ($pdo->query("PRAGMA table_info(pedido_itens)") as $c) $cols[] = $c['name'];
    if (!$cols) return $cache[$k] = false;                // tabela não existe
    foreach ([['preco_venda', 'REAL'], ['preco_subtotal', 'REAL'], ['produto_id', 'INTEGER']] as [$n, $t]) {
      if (!in_array($n, $cols, true)) $pdo->exec("ALTER TABLE pedido_itens ADD COLUMN $n $t");
    }
    return $cache[$k] = true;
  } catch (Throwable $e) {
    return $cache[$k] = false;
  }
}

/* Garante a coluna `webhook_em` em `pedidos` e diz se está disponível (Plano 194, ramo B).
 *
 * A LI não manda nenhum carimbo de versão no payload de pedido (só `situacao_alterada`,
 * um booleano) — sem ele não dá para saber qual entrega é mais nova, então este ramo NÃO
 * bloqueia escrita fora de ordem. `webhook_em` é só o relógio de RECEBIMENTO, para dar
 * material de investigação se a regressão registrada em `audit()` virar caso concreto.
 *
 * Mesmo padrão de `_pedido_itens_tem_preco()`: cache por conexão, `CREATE TABLE IF NOT
 * EXISTS` não acrescenta coluna em tabela que já existe, e falha de ALTER não pode
 * derrubar o webhook — devolve false e o INSERT segue sem a coluna. O par em Python é
 * `clientes_db._COLUNAS_NOVAS`. */
function _pedidos_tem_webhook_em(PDO $pdo): bool {
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $cols = [];
    foreach ($pdo->query("PRAGMA table_info(pedidos)") as $c) $cols[] = $c['name'];
    if (!$cols) return $cache[$k] = false;                // tabela não existe
    if (!in_array('webhook_em', $cols, true)) $pdo->exec("ALTER TABLE pedidos ADD COLUMN webhook_em TEXT");
    return $cache[$k] = true;
  } catch (Throwable $e) {
    return $cache[$k] = false;
  }
}

/* Garante o índice do recorte geográfico da aba Clientes (Plano 203).
 *
 * Existe AQUI, e não só em collector/clientes_db.py, porque o banco de produção nunca
 * é substituído: deploy/deploy-clientes-db.sh baixa o do servidor, mescla e sobe de
 * volta — então DDL nova só chega por este caminho de escrita, na próxima entrega de
 * webhook. Custo: ~0,3 s UMA vez (70.688 pedidos); depois o IF NOT EXISTS é gratuito.
 *
 * Por que este índice: sem ele o EXISTS de api/clientes.php:227-232 cai em
 * idx_pedidos_cancelado (cardinalidade 2) e varre ~53k pedidos por cliente. Medido no
 * banco real com uf=SP&cidade=São Paulo: a request inteira passava de 5 MINUTOS (morta
 * no max_execution_time — era o "Não consegui carregar os clientes agora." da tela)
 * para 0,37 s. A ordem (estado, cidade, cliente_id) casa o caso que a UI de hoje gera —
 * `uf`+`cidade` juntos, sempre (web/app-gestao.js:643 seta os dois) — e cobre o EXISTS
 * inteiro, que não lê nenhuma outra coluna.
 *
 * `uf` SOZINHO (sem `cidade`) é um caso diferente: api/clientes.php aceita esse par
 * (um link salvo, uma mudança futura de UI), e sem estatística o planner IGNORA este
 * índice e volta para idx_pedidos_cancelado — medido: 2,25 s por statement contra
 * 0,165 s depois do ANALYZE (ver o bloco logo abaixo). Trocar a ordem das colunas NÃO
 * resolve: testado (estado, cliente_id, cidade) e (cliente_id, estado, cidade), as duas
 * seguem caindo em idx_pedidos_cancelado sem estatística. Só ANALYZE resolve. Mesmo
 * padrão de _pedidos_tem_webhook_em() acima: cache por conexão e falha nunca derruba
 * o webhook — pedido gravado sem índice é muito melhor que pedido perdido; a próxima
 * entrega tenta de novo. */
function _pedidos_tem_indice_geo(PDO $pdo): bool {
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_pedidos_geo ON pedidos(estado, cidade, cliente_id)");

    /* ANALYZE guardado (plano 203, corrigido na revisão da combinação): sem estatística
       o planner ignora este índice quando o filtro traz `uf` SEM `cidade` e volta para
       idx_pedidos_cancelado (cardinalidade 2) — medido: 2,25 s por statement contra
       0,165 s com ANALYZE. Também melhora o caso principal (uf+cidade: 0,076 -> 0,044 s).
       Guardado pela presença do índice em sqlite_stat1 e NÃO por user_version, porque o
       que precisa disparar de novo é "as estatísticas ainda não conhecem ESTE índice" —
       exatamente o estado de um banco de produção que acabou de recebê-lo.
       Custo medido: 0,05 s uma vez, e o arquivo não cresce. */
    $temStat = (int) $pdo->query(
      "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='sqlite_stat1'"
    )->fetchColumn();
    $conhece = $temStat
      ? (int) $pdo->query("SELECT COUNT(*) FROM sqlite_stat1 WHERE idx='idx_pedidos_geo'")->fetchColumn()
      : 0;
    if (!$conhece) $pdo->exec('ANALYZE');

    return $cache[$k] = true;
  } catch (Throwable $e) {
    return $cache[$k] = false;
  }
}

/* Garante a coluna `vendedor` em `pedidos` e diz se está disponível (Plano 232).
 * Mesmo padrão de `_pedidos_tem_webhook_em()`: cache por conexão, `CREATE TABLE IF NOT
 * EXISTS` não acrescenta coluna em tabela que já existe, falha de ALTER não derruba o
 * upsert. Espelho em `collector/clientes_db.py::_COLUNAS_NOVAS`. Chamada ANTES de
 * `_pedidos_numero_e_texto()` porque a reconstrução de tabela ali copia coluna por
 * coluna e precisa que `vendedor` já exista na tabela velha para não perdê-la. */
function _pedidos_tem_vendedor(PDO $pdo): bool {
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $cols = [];
    foreach ($pdo->query("PRAGMA table_info(pedidos)") as $c) $cols[] = $c['name'];
    if (!$cols) return $cache[$k] = false;
    if (!in_array('vendedor', $cols, true)) $pdo->exec("ALTER TABLE pedidos ADD COLUMN vendedor TEXT");
    /* Plano 272: o upsert do Bling passou a gravar `forma_pagamento` (canal balcão × link).
       A coluna existe em produção (schema da LI), mas um espelho de antes do plano 244 não a
       tem — era o 500 em TODO webhook de pedido no deploy/test-webhook-bling.php (09/09/2026). */
    if (!in_array('forma_pagamento', $cols, true)) $pdo->exec("ALTER TABLE pedidos ADD COLUMN forma_pagamento TEXT");
    return $cache[$k] = true;
  } catch (Throwable $e) {
    return $cache[$k] = false;
  }
}

/* Garante `bling_id` e `detalhe_ok` em `pedidos` (Plano 244).
 *   bling_id   — id interno do Bling (≠ numero). É a ÚNICA chave que o webhook `deleted`
 *                manda ({id}), e a que GET /pedidos/vendas/{id} pede.
 *   detalhe_ok — 1 quando a linha veio do detalhe completo (itens, nome, CPF); 0 quando só
 *                do payload magro do webhook. É a fila da autocura
 *                (clientes_db_bling_curar_pendentes).
 * Na criação da coluna, as linhas Bling já existentes SEM item viram pendentes — são os
 * esqueletos que o webhook gravou entre 17/08 e este deploy; as do backfill (com itens)
 * ficam como completas. Vem DEPOIS de _pedidos_numero_e_texto() de propósito: a
 * reconstrução ali copia uma lista fixa de colunas e estas não estão nela. Espelho em
 * collector/clientes_db.py::_COLUNAS_NOVAS. Mesmo padrão de cache/falha das irmãs acima. */
function _pedidos_tem_bling_cols(PDO $pdo): bool {
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $cols = [];
    foreach ($pdo->query("PRAGMA table_info(pedidos)") as $c) $cols[] = $c['name'];
    if (!$cols) return $cache[$k] = false;
    if (!in_array('bling_id', $cols, true)) {
      $pdo->exec("ALTER TABLE pedidos ADD COLUMN bling_id INTEGER");
      $pdo->exec("CREATE INDEX IF NOT EXISTS idx_pedidos_bling_id ON pedidos(bling_id)");
    }
    if (!in_array('detalhe_ok', $cols, true)) {
      $pdo->exec("ALTER TABLE pedidos ADD COLUMN detalhe_ok INTEGER NOT NULL DEFAULT 1");
      $n = $pdo->exec("UPDATE pedidos SET detalhe_ok = 0 WHERE origem = 'bling'
                         AND NOT EXISTS (SELECT 1 FROM pedido_itens i WHERE i.pedido_numero = pedidos.numero)");
      if ($n && function_exists('audit')) audit('bling_pendentes_marcados', null, "linhas=$n (esqueletos do webhook magro)");
    }
    return $cache[$k] = true;
  } catch (Throwable $e) {
    return $cache[$k] = false;
  }
}

/* Garante a coluna `envio` em `pedidos` (Plano 276).
 *   NULL = desconhecido (a linha nunca viu o `transporte` do detalhe — webhook magro,
 *          ou linha gravada antes desta entrega). É a FILA de clientes_db_reparar_envio().
 *   0    = detalhe visto e SEM nenhuma evidência de transporte  -> venda de balcão.
 *   1    = detalhe visto COM evidência de transporte            -> venda por link de pagamento.
 * NULL de propósito, e não DEFAULT 0: assumir "balcão" para toda linha velha seria inventar
 * um número que o operador não tem como conferir. Mesmo padrão de cache/falha das irmãs
 * acima — falha de ALTER devolve false e o INSERT segue sem a coluna, nunca derruba o
 * webhook. Espelho em collector/clientes_db.py::_COLUNAS_NOVAS. */
function _pedidos_tem_envio(PDO $pdo): bool {
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $cols = [];
    foreach ($pdo->query("PRAGMA table_info(pedidos)") as $c) $cols[] = $c['name'];
    if (!$cols) return $cache[$k] = false;
    if (!in_array('envio', $cols, true)) $pdo->exec("ALTER TABLE pedidos ADD COLUMN envio INTEGER");
    return $cache[$k] = true;
  } catch (Throwable $e) {
    return $cache[$k] = false;
  }
}

/* Recria `pedidos` com `numero TEXT PRIMARY KEY` (Plano 232). Espelho EXATO de
 * `migrar_numero_texto()` em collector/clientes_db.py — mudou lá, mude aqui.
 *
 * `numero` nasceu INTEGER PRIMARY KEY (alias de rowid no SQLite) porque só existiam
 * pedidos da Loja Integrada, sempre número puro. Pedido de loja física (Bling) grava
 * numero = 'B' || numero_bling — a numeração do Bling COLIDE com a da LI (o mesmo
 * 64635 pode existir nos dois) — e um rowid-alias RECUSA texto com "datatype
 * mismatch" (testado diretamente via PDO: INSERT de string numa coluna INTEGER
 * PRIMARY KEY levanta exceção, mesmo que uma coluna comum do mesmo tipo aceite texto
 * sem reclamar).
 *
 * TEXT PRIMARY KEY resolve sem quebrar NENHUMA leitura existente: não é mais alias de
 * rowid, mas segue único/indexado, e `numero = 64635` (int) CONTINUA achando a linha —
 * SQLite aplica afinidade TEXT ao literal antes de comparar contra coluna TEXT
 * (testado: INSERT com int PHP vira '64635' guardado, WHERE numero=? com bind int
 * acha a mesma linha). Grep confirmado (2026-08-17) em todo o repo: nenhum ponto do
 * painel ordena, soma ou faz CAST de `numero` como número — só igualdade e exibição
 * (o front já trata como string: `String(pedAberto) === String(p.numero)`) — a troca
 * é transparente.
 *
 * Idempotente pelo ESTADO REAL da coluna (via PRAGMA table_info), não por uma flag:
 * se `numero` já é TEXT, no-op — cobre banco já migrado E banco novo (que a partir
 * desta entrega já nasce TEXT, ver o CREATE em collector/clientes_db.py). Só executa
 * a reconstrução pesada (RENAME + CREATE + COPY, ~70 mil linhas em produção) UMA vez
 * por banco, na primeira escrita depois do deploy — chamadas seguintes leem a coluna
 * já TEXT e voltam no PRAGMA, sem tocar em nada.
 *
 * Transação PRÓPRIA (beginTransaction/commit/rollBack), com rollback testado
 * restaurando a tabela INTEGER original intacta em qualquer falha no meio do
 * caminho — nunca perde uma linha nem deixa a tabela pela metade. Chamada de dentro
 * de `_migrar_banco()`, que roda SEMPRE fora de qualquer transação do chamador (mesma
 * regra das outras migrações deste arquivo) — ela abre e fecha a SUA PRÓPRIA. */
function _pedidos_numero_e_texto(PDO $pdo): bool {
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $tipo = null;
    foreach ($pdo->query("PRAGMA table_info(pedidos)") as $c) {
      if ($c['name'] === 'numero') { $tipo = strtoupper((string)$c['type']); break; }
    }
    if ($tipo === null) return $cache[$k] = false;      // tabela ainda não existe
    if ($tipo === 'TEXT') return $cache[$k] = true;      // já migrado, ou banco novo

    $colsNovas = ['numero', 'cliente_id', 'data_criacao', 'situacao', 'cancelado',
      'forma_pagamento', 'forma_envio', 'valor_subtotal', 'valor_envio', 'valor_desconto',
      'valor_total', 'cep', 'cidade', 'estado', 'cupom', 'utm_campaign', 'rastreamento',
      'origem', 'updated_at', 'webhook_em', 'vendedor'];

    $pdo->beginTransaction();
    $pdo->exec("ALTER TABLE pedidos RENAME TO pedidos_migr_numero_texto");
    $pdo->exec("CREATE TABLE pedidos (
      numero          TEXT PRIMARY KEY,
      cliente_id      INTEGER,
      data_criacao    TEXT,           -- SEM NOT NULL de propósito: o webhook da LI sempre
                                      -- pôde gravar NULL aqui (payload sem data_criacao,
                                      -- linha ~601) e uma produção com linha NULL herdada
                                      -- derrubaria a própria migração no INSERT..SELECT.
                                      -- Pego por deploy/test-webhook-ordem.php em 17/08.
      situacao        TEXT,
      cancelado       INTEGER NOT NULL DEFAULT 0,
      forma_pagamento TEXT,
      forma_envio     TEXT,
      valor_subtotal  REAL,
      valor_envio     REAL,
      valor_desconto  REAL,
      valor_total     REAL,
      cep             TEXT,
      cidade          TEXT,
      estado          TEXT,
      cupom           TEXT,
      utm_campaign    TEXT,
      rastreamento    TEXT,
      origem          TEXT NOT NULL DEFAULT 'seed',
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      webhook_em      TEXT,
      vendedor        TEXT
    )");
    $colsVelhas = [];
    foreach ($pdo->query("PRAGMA table_info(pedidos_migr_numero_texto)") as $c) $colsVelhas[] = $c['name'];
    $usar = array_values(array_intersect($colsNovas, $colsVelhas));
    $listaCols = implode(', ', $usar);
    $pdo->exec("INSERT INTO pedidos ($listaCols) SELECT $listaCols FROM pedidos_migr_numero_texto");
    $pdo->exec("DROP TABLE pedidos_migr_numero_texto");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_pedidos_cliente   ON pedidos(cliente_id)");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_pedidos_data      ON pedidos(data_criacao)");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_pedidos_cancelado ON pedidos(cancelado)");
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_pedidos_geo ON pedidos(estado, cidade, cliente_id)");
    $pdo->commit();
    if (function_exists('audit')) {
      audit('migracao_pedidos_numero_texto', null, 'numero: INTEGER PK -> TEXT PK (plano 232)');
    }
    return $cache[$k] = true;
  } catch (Throwable $e) {
    if ($pdo->inTransaction()) { try { $pdo->rollBack(); } catch (Throwable $e2) {} }
    if (function_exists('audit')) {
      audit('migracao_pedidos_numero_texto_falhou', null, substr($e->getMessage(), 0, 200));
    }
    return $cache[$k] = false;
  }
}

/* Upsert dos produtos do Webhook Produtos da Loja Integrada (Plano 152).
 *
 * ≠ do webhook de pedido: a LI manda um ARRAY de produtos, não um objeto. E não existe
 * `situacao.situacao_alterada` aqui — o dedup dos hooks repetidos (que a doc avisa que
 * acontecem) é por `data_modificacao`: só grava se a do payload for MAIOR que a guardada.
 *
 * Retorna ['upsert' => N, 'ignorados' => M]. Um item ruim no meio do lote NÃO invalida os
 * outros e NÃO levanta: se respondêssemos 500 por um item sem `id`, a LI re-entregaria o
 * lote inteiro pra sempre. Erro de banco (esse sim) sobe e a borda responde 500.
 *
 * `removido: true` grava removido=1 e NÃO apaga a linha — o painel precisa saber que o
 * produto existiu (ele aparece em pedido antigo). Quem lê filtra. */
/* Garante a coluna `imagem` em `produtos` (Plano 299) e diz se está disponível.
 * Mesmo padrão de `_pedido_itens_tem_preco()`: `CREATE TABLE IF NOT EXISTS` não
 * acrescenta coluna em tabela já existente (o furo do banco de produção, que nasceu
 * sem ela), e falha de ALTER não pode derrubar o webhook — produto gravado sem
 * imagem é muito melhor que produto perdido. Par em Python: `clientes_db.migrar_colunas()`. */
function _produtos_tem_imagem(PDO $pdo): bool {
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $cols = [];
    foreach ($pdo->query("PRAGMA table_info(produtos)") as $c) $cols[] = $c['name'];
    if (!$cols) return $cache[$k] = false;   // tabela não existe — o CREATE TABLE logo abaixo já a cria com a coluna
    if (!in_array('imagem', $cols, true)) $pdo->exec("ALTER TABLE produtos ADD COLUMN imagem TEXT");
    return $cache[$k] = true;
  } catch (Throwable $e) {
    return $cache[$k] = false;
  }
}

function clientes_db_upsert_webhook_produto(PDO $pdo, array $payload): array {
  // Defensivo: aceita array de produtos (o normal) OU um produto solto.
  $itens = array_key_exists('id', $payload) ? [$payload] : $payload;

  // FORA da transação (ver _migrar_banco). Este é o caminho de escrita que de fato APLICA as
  // migrações, porque é disparável sem esperar uma venda cair.
  _migrar_banco($pdo);

  /* O schema nasce em collector/clientes_db.py, mas o webhook não pode falhar por ordem de
     deploy (endpoint no ar antes do banco novo subir). IF NOT EXISTS é idempotente e a
     definição é a MESMA de lá — se mudar uma, mude a outra. */
  $pdo->exec("
    CREATE TABLE IF NOT EXISTS produtos (
      id                 INTEGER PRIMARY KEY,
      pai_id             INTEGER,
      nome               TEXT,
      sku                TEXT,
      ativo              INTEGER,
      removido           INTEGER NOT NULL DEFAULT 0,
      disponivel         INTEGER,
      preco_cheio        REAL,
      preco_promocional  REAL,
      preco_venda        REAL,
      estoque_quantidade INTEGER,
      canonical_path     TEXT,
      imagem             TEXT,
      data_modificacao   TEXT,
      origem             TEXT NOT NULL DEFAULT 'webhook',
      updated_at         TEXT
    )");
  _produtos_tem_imagem($pdo);   // tabela pré-existente sem a coluna (deploy antes do Plano 299)
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_produtos_sku   ON produtos(sku)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_produtos_ativo ON produtos(ativo, removido)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_produtos_pai   ON produtos(pai_id)");
  /* Plano 228 — api/correlacao.php passou a exigir que o produto sugerido esteja ATIVO,
     e o casamento é por NOME (produto_id segue NULL em 100% de pedido_itens).
     Sem este índice a única alternativa do planejador é idx_produtos_ativo, de
     cardinalidade 2×2 — o mesmo índice de 2 valores que já fez uma query desta base
     não terminar (>5 min numa request, plano 205). Aqui o lookup é por nome exato,
     então o índice por nome é o que torna o EXISTS uma busca e não uma varredura. */
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_produtos_nome  ON produtos(nome)");

  /* WHERE no DO UPDATE = o dedup. `excluded.data_modificacao > produtos.data_modificacao`
     em texto ISO-8601 compara certo (mesma precisão, mesmo fuso vindo da LI). O
     COALESCE cobre linha antiga sem data: nesse caso deixa gravar. */
  $sql = "
    INSERT INTO produtos (id, pai_id, nome, sku, ativo, removido, disponivel,
      preco_cheio, preco_promocional, preco_venda, estoque_quantidade, canonical_path,
      imagem, data_modificacao, origem, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'webhook', datetime('now'))
    ON CONFLICT(id) DO UPDATE SET
      pai_id=excluded.pai_id, nome=excluded.nome, sku=excluded.sku,
      ativo=excluded.ativo, removido=excluded.removido, disponivel=excluded.disponivel,
      preco_cheio=excluded.preco_cheio, preco_promocional=excluded.preco_promocional,
      preco_venda=excluded.preco_venda, estoque_quantidade=excluded.estoque_quantidade,
      /* COALESCE só aqui: `canonical_path` é o que decide se o clique vai pro SITE ou pro
         painel da LI, e um payload sem o campo apagaria o link bom — o produto passaria a
         abrir no admin sem ninguém notar. Valor NOVO (slug mudou) continua vencendo; só
         AUSENTE preserva. Nos outros campos NULL é informação (estoque nulo ≠ zero). */
      canonical_path=COALESCE(excluded.canonical_path, produtos.canonical_path),
      /* Plano 299 — MESMA regra do canonical_path: AUSENTE preserva (a maioria dos hooks,
         inclusive TODA variação, nunca manda este campo — só o backfill de imagem dos
         pais manda). '' (string vazia) SOBRESCREVE pra confirmado-sem-imagem: o
         semeia_produtos.py manda '' quando já checou o pai e a LI não tem foto — nunca
         manda `null` num pai já checado, senão colidiria com não-perguntei. */
      imagem=COALESCE(excluded.imagem, produtos.imagem),
      data_modificacao=excluded.data_modificacao, origem='webhook',
      updated_at=datetime('now')
    WHERE excluded.data_modificacao > COALESCE(produtos.data_modificacao, '')";

  $pdo->beginTransaction();
  try {
    $ins = $pdo->prepare($sql);
    $up = 0; $ign = 0;
    foreach ($itens as $p) {
      if (!is_array($p) || !isset($p['id']) || !(int)$p['id']) { $ign++; continue; }
      $pai = $p['pai'] ?? null;
      // `pai` vem como id solto ou objeto {id:...}, dependendo da variação. Normaliza.
      if (is_array($pai)) $pai = $pai['id'] ?? null;
      $ins->execute([
        (int)$p['id'],
        $pai !== null ? (int)$pai : null,
        $p['nome'] ?? null,
        $p['sku'] ?? null,
        isset($p['ativo']) ? (int)(bool)$p['ativo'] : null,
        !empty($p['removido']) ? 1 : 0,
        isset($p['disponivel']) ? (int)(bool)$p['disponivel'] : null,
        isset($p['preco_cheio']) ? (float)$p['preco_cheio'] : null,
        isset($p['preco_promocional']) ? (float)$p['preco_promocional'] : null,
        isset($p['preco_venda']) ? (float)$p['preco_venda'] : null,
        isset($p['estoque_quantidade']) && $p['estoque_quantidade'] !== null ? (int)$p['estoque_quantidade'] : null,
        $p['canonical_path'] ?? null,
        // Plano 299 — só PAI grava imagem: defesa em profundidade além do semeia_produtos.py
        // só mandar a chave pra pai (`$pai === null` = este item não tem produto-mãe).
        $pai === null ? ($p['imagem'] ?? null) : null,
        isset($p['data_modificacao']) ? substr((string)$p['data_modificacao'], 0, 19) : null,
      ]);
      // rowCount()==0 → o WHERE do dedup barrou (hook repetido/mais velho).
      if ($ins->rowCount() > 0) $up++; else $ign++;
    }
    $pdo->commit();
    return ['upsert' => $up, 'ignorados' => $ign];
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;   // a borda (web/api/webhook_loja_produto.php) loga e responde 500
  }
}

/* Avalia PEDIDO_PAGO_SQL para um par (situacao, cancelado) SEM reimplementar o predicado em
 * PHP — roda a MESMA constante contra uma linha virtual de 1 valor. Usada só pelo alerta de
 * regressão do ramo B do Plano 194 (ver abaixo); nunca decide o que é gravado.
 *
 * `bindValue` com tipo EXPLÍCITO, não `execute([...])`: PDO_SQLITE manda todo parâmetro do
 * array como TEXT, e `cancelado = 0` compara contra um literal INTEGER — sem coluna real de
 * origem (é uma subquery de 1 linha), não há afinidade de tabela para converter '0' em 0, e
 * a comparação falha em silêncio (nenhuma linha bate). Medido rodando este código: sem o tipo
 * explícito, TODO pedido pago era lido como não-pago. */
function _pedido_esta_pago(PDO $pdo, ?string $situacao, int $cancelado): bool {
  $st = $pdo->prepare('SELECT 1 FROM (SELECT ? AS cancelado, ? AS situacao) WHERE ' . PEDIDO_PAGO_SQL);
  $st->bindValue(1, $cancelado, PDO::PARAM_INT);
  $st->bindValue(2, $situacao, PDO::PARAM_STR);
  $st->execute();
  return (bool) $st->fetchColumn();
}

/* Upsert de UM pedido a partir do payload do Webhook Pedidos da Loja
 * Integrada (Plano 063). Único ponto de ESCRITA neste arquivo — o resto
 * (usado por api/clientes.php) é somente leitura. $payload = json_decode do
 * corpo do webhook (array assoc). Retorna o número do pedido processado. */
function clientes_db_upsert_webhook_pedido(PDO $pdo, array $payload): ?int {
  $numero = isset($payload['numero']) ? (int)$payload['numero'] : null;
  if (!$numero) return null;

  /* FORA da transação, de propósito: o ALTER TABLE seria desfeito por um rollback, mas o
     `static` da função continuaria dizendo que a coluna existe — e aí os INSERT seguintes
     deste mesmo processo apontariam para coluna inexistente. Migrar antes de abrir. */
  $mig = _migrar_banco($pdo);
  $comPreco = $mig['itens_preco'];
  $comWebhookEm = $mig['pedidos_webhook_em'];

  /* Transação: os itens são regravados com DELETE + N×INSERT. Sem isto, falha no meio
     (timeout do PHP, disco) persiste o pedido COM ZERO ITENS — e o merge não conserta
     (ver deploy/merge-clientes.sql). Com transação, o erro parcial some no rollback e a
     re-entrega da Loja Integrada, que o 500 provoca, encontra estado limpo. (140) */
  $pdo->beginTransaction();
  try {

  $cliente  = $payload['cliente'] ?? [];
  $situacao = $payload['situacao'] ?? [];
  $end      = $payload['endereco_entrega'] ?? [];
  $envio0   = ($payload['envios'] ?? [])[0] ?? [];
  $pag0     = ($payload['pagamentos'] ?? [])[0] ?? [];
  $cupom    = $payload['cupom_desconto'] ?? [];

  $cid = isset($cliente['id']) ? (int)$cliente['id'] : null;
  $cnpj = $cliente['cnpj'] ?? null;
  $temCnpj = is_string($cnpj) && trim($cnpj) !== '';

  if ($cid) {
    $pdo->prepare('INSERT OR IGNORE INTO clientes (id, origem) VALUES (?, ?)')->execute([$cid, 'webhook']);
    $pdo->prepare("
      UPDATE clientes SET
        email    = COALESCE(?, email),
        nome     = COALESCE(?, nome),
        telefone = COALESCE(?, telefone),
        data_nascimento = COALESCE(?, data_nascimento),
        cnpj     = COALESCE(?, cnpj),
        tipo     = CASE WHEN ? THEN 'PJ' ELSE tipo END,
        cidade   = COALESCE(?, cidade),
        estado   = COALESCE(?, estado),
        cep      = COALESCE(?, cep),
        bairro   = COALESCE(?, bairro),
        endereco = COALESCE(?, endereco),
        updated_at = datetime('now')
      WHERE id = ?
    ")->execute([
      $cliente['email'] ?? null, $cliente['nome'] ?? null,
      $cliente['telefone_celular'] ?? $cliente['telefone_principal'] ?? $cliente['telefone_comercial'] ?? null,
      isset($cliente['data_nascimento']) ? substr((string)$cliente['data_nascimento'], 0, 10) : null,
      $temCnpj ? $cnpj : null, $temCnpj ? 1 : 0,
      $end['cidade'] ?? null, $end['estado'] ?? null, $end['cep'] ?? null, $end['bairro'] ?? null, $end['endereco'] ?? null,
      $cid,
    ]);
  }

  $dataCriacao = _li_data_local($payload['data_criacao'] ?? null);   // UTC do webhook -> local
  $situNome = $situacao['nome'] ?? null;
  $cancelado = !empty($situacao['cancelado']) ? 1 : 0;
  $formaPag = $pag0['forma_pagamento']['nome'] ?? null;
  $formaEnvio = $envio0['forma_envio']['nome'] ?? null;

  /* Plano 194, ramo B: sem carimbo do remetente não dá para saber qual entrega é a mais
     nova, então NÃO bloqueamos — bloquear com base numa ordem de situações inventada
     por nós descartaria transição legítima, e perder pedido é pior que o defeito.
     O que dá para fazer é PARAR DE SER SILENCIOSO: quando um pedido sai de um estado
     pago para um não-pago, registra em audit. Se aparecer no log, aí sim temos caso
     concreto para levar à Loja Integrada e para justificar uma guarda de verdade. */
  $linhaAntes = $pdo->prepare('SELECT situacao, cancelado FROM pedidos WHERE numero = ?');
  $linhaAntes->execute([$numero]);
  $antes = $linhaAntes->fetch();
  if ($antes && _pedido_esta_pago($pdo, $antes['situacao'], (int)$antes['cancelado'])
      && !_pedido_esta_pago($pdo, $situNome, $cancelado)) {
    if (function_exists('audit')) {
      audit('webhook_pedido_regressao', null, "numero=$numero '{$antes['situacao']}' -> '$situNome'");
    }
  }

  // `webhook_em`: só entra na coluna se a migração conseguiu criá-la (ver
  // _pedidos_tem_webhook_em) — falha de ALTER não pode derrubar o upsert.
  $colWebhookEm = $comWebhookEm ? ', webhook_em' : '';
  $valWebhookEm = $comWebhookEm ? ", datetime('now')" : '';
  $updWebhookEm = $comWebhookEm ? ", webhook_em=datetime('now')" : '';
  $pdo->prepare("
    INSERT INTO pedidos (numero, cliente_id, data_criacao, situacao, cancelado,
      forma_pagamento, forma_envio, valor_subtotal, valor_envio, valor_desconto,
      valor_total, cep, cidade, estado, cupom, utm_campaign, rastreamento, origem, updated_at$colWebhookEm)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'webhook', datetime('now')$valWebhookEm)
    ON CONFLICT(numero) DO UPDATE SET
      cliente_id=excluded.cliente_id, data_criacao=excluded.data_criacao,
      situacao=excluded.situacao, cancelado=excluded.cancelado,
      forma_pagamento=excluded.forma_pagamento, forma_envio=excluded.forma_envio,
      valor_subtotal=excluded.valor_subtotal, valor_envio=excluded.valor_envio,
      valor_desconto=excluded.valor_desconto, valor_total=excluded.valor_total,
      cep=excluded.cep, cidade=excluded.cidade, estado=excluded.estado,
      cupom=excluded.cupom, utm_campaign=excluded.utm_campaign,
      rastreamento=excluded.rastreamento, origem='webhook', updated_at=datetime('now')$updWebhookEm
  ")->execute([
    $numero, $cid, $dataCriacao, $situNome, $cancelado,
    $formaPag, $formaEnvio,
    $payload['valor_subtotal'] ?? null, $payload['valor_envio'] ?? null, $payload['valor_desconto'] ?? null, $payload['valor_total'] ?? null,
    $end['cep'] ?? null, $end['cidade'] ?? null, $end['estado'] ?? null,
    $cupom['codigo'] ?? null, $payload['utm_campaign'] ?? null, $envio0['objeto'] ?? null,
  ]);

  /* Só apaga os itens se o payload traz com que substituí-los (plano 173).
     O webhook é DELTA: uma entrega de MUDANÇA DE SITUAÇÃO (pago → separação →
     enviado → entregue) não precisa carregar o carrinho, e um pedido comum recebe
     3 a 5 dessas. Apagar sem substituto perdia a linha de venda PARA SEMPRE — não
     existe recoleta item a item na API da LI, e o snapshot cobre só 95 dias.
     Ausente ≠ vazio: `itens: []` explícito é uma afirmação do remetente e é
     respeitada; a chave faltando é silêncio, e silêncio preserva. */
  $temItens = array_key_exists('itens', $payload) && is_array($payload['itens']);
  if ($temItens) {
    $pdo->prepare('DELETE FROM pedido_itens WHERE pedido_numero = ?')->execute([$numero]);
    /* Preço do MOMENTO DA VENDA (Plano 153): o payload traz preco_venda/preco_subtotal por
       item. Sem guardar, a receita por produto só podia ser reconstruída com o preço de HOJE —
       errado em qualquer peça que já esteve em promoção. As colunas são acrescentadas por
       _pedido_itens_tem_preco() porque o banco de produção JÁ EXISTIA sem elas. */
    $ins = $comPreco
      ? $pdo->prepare('INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade,
                         preco_venda, preco_subtotal, produto_id) VALUES (?,?,?,?,?,?,?)')
      : $pdo->prepare('INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade) VALUES (?,?,?,?)');
    foreach ($payload['itens'] as $it) {
      $base = [$numero, $it['sku'] ?? null, $it['nome'] ?? null, (float)($it['quantidade'] ?? 0)];
      if ($comPreco) {
        // `preco_promocional` tem precedência sobre `preco_venda`? NÃO: no payload do pedido o
        // `preco_venda` JÁ é o valor cobrado (é venda consumada, não vitrine). Não inverter
        // isto — a inversão foi exatamente o bug do loja_viva.js do bot (CDC art. 30).
        $base[] = isset($it['preco_venda']) ? (float)$it['preco_venda'] : null;
        $base[] = isset($it['preco_subtotal']) ? (float)$it['preco_subtotal'] : null;
        $base[] = isset($it['produto_id']) ? (int)$it['produto_id'] : null;
      }
      $ins->execute($base);
    }
  }

    $pdo->commit();
    return $numero;
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;   // a borda (web/api/webhook_loja_pedido.php) já loga e responde 500
  }
}

/* ============================================================================
 * Bling — vendas de loja física (Plano 232). Espelho de
 * `upsert_bling_pedidos()` em collector/clientes_db.py — mudou lá, mude aqui.
 * ========================================================================== */

/* Namespace de cliente novo: NÃO usa o formato 'bling-<id>' que o plano original
 * descreveu. `clientes.id` é INTEGER PRIMARY KEY (alias de rowid, a MESMA restrição
 * de `pedidos.numero` antes da migração acima) e pontos FORA do escopo deste
 * executor assumem id numérico puro — em particular o próprio `?ficha=<id>` deste
 * arquivo, que valida com `preg_match('/^[1-9]\d*$/', ...)` (linha ~135), e
 * web/app-gestao.js. Trocar `clientes.id` para TEXT exigiria a MESMA cirurgia de
 * tabela feita em `pedidos` acima, com raio de impacto MAIOR (id é referenciado por
 * muito mais lugares) — e quebraria a ficha do vendedor (o próprio caso de uso deste
 * plano) para cliente só-Bling. Um deslocamento numérico grande resolve a colisão
 * sem tocar em nenhum desses lugares. Reportado como desvio no relato final do
 * plano 232. */
const BLING_ID_CLIENTE_OFFSET = 900000000;

/* Regra central do operador (17/08/2026): numeroLoja preenchido = compra do site (a
 * LI empurra pro Bling) — não conta como venda física. SÓ o numeroLoja decide:
 * medido contra um pedido REAL de balcão do Alan (17/08, numero 64639), o Bling
 * devolve `loja.id` PREENCHIDO (203136992, a unidade de negócio) mesmo em venda
 * física — o check "redundante" de loja.id da 1ª versão descartaria TODA venda
 * de loja. Não recoloque. */
function _bling_pedido_e_da_loja(array $p): bool {
  $numeroLoja = $p['numeroLoja'] ?? null;
  return $numeroLoja !== null && $numeroLoja !== '' && $numeroLoja !== 0 && $numeroLoja !== '0';
}

/* id 12 é o padrão Bling p/ "Cancelado" (confirmado 17/08/2026), mas mapeia também
 * por `valor`/`nome` textual — mais robusto se a conta tiver situação customizada. */
function _bling_situacao_cancelada($situacao): bool {
  if (is_array($situacao)) {
    if (($situacao['id'] ?? null) == 12) return true;
    $valor = $situacao['valor'] ?? $situacao['nome'] ?? '';
    return stripos((string)$valor, 'ancelad') !== false;
  }
  return stripos((string)$situacao, 'ancelad') !== false;
}

/* Nome legível da situação: no pedido REAL o `situacao.valor` é NUMÉRICO (ex.
 * {'id': 9, 'valor': 1}), não um texto — gravar isso encheria a coluna `situacao`
 * de "1". Mapa dos ids padrão do Bling; id customizado cai em "Bling #<id>". */
function _bling_situacao_nome($situacao): ?string {
  $MAPA = [6 => 'Em aberto', 9 => 'Atendido', 12 => 'Cancelado', 15 => 'Em andamento',
           18 => 'Venda agenciada', 21 => 'Pendente', 24 => 'Checkout parcial',
           // 779387 é situação CUSTOMIZADA da conta Emaús = "Pago" — confirmado em
           // 18/08/2026 cruzando os badges dos prints do operador (64552/64553/64524
           // "Pago" no Bling) com as linhas gravadas. Espelho do mapa em
           // collector/clientes_db.py — mudou lá, mude aqui.
           779387 => 'Pago'];
  if (!is_array($situacao)) return $situacao !== null && $situacao !== '' ? (string)$situacao : null;
  $id = $situacao['id'] ?? null;
  $valor = $situacao['valor'] ?? $situacao['nome'] ?? null;
  if (is_string($valor) && $valor !== '' && !ctype_digit($valor)) return $valor;  // texto de verdade
  if ($id !== null) {
    if (isset($MAPA[(int)$id])) return $MAPA[(int)$id];
    /* Plano 273 — mesmo carregamento tardio de bling_forma_nome(), sem rede para ids fixos. */
    if (!function_exists('bling_situacoes_nomes')) require_once __DIR__ . '/cadastro.php';
    $nomes = bling_situacoes_nomes();
    return $nomes[(int)$id] ?? ('Bling #' . (int)$id);
  }
  return null;
}

/* Plano 276 — EVIDÊNCIA DE ENVIO num pedido de venda do Bling (shape de
 * GET /pedidos/vendas/{id}). Função PURA: não toca banco nem rede.
 *
 * Devolve 1 (houve envio), 0 (não houve) ou null (não dá para saber: o payload nem traz a
 * chave `transporte` — é o webhook magro).
 *
 * Por que isto existe: dentro de "Vendas OFF", quem separa a venda de BALCÃO da venda por
 * LINK DE PAGAMENTO não é só a forma de pagamento (plano 272) — é o envio. Pedido atendido
 * sem correio/etiqueta/rastreio = balcão; com correio = o cliente comprou "online" com um
 * vendedor (WhatsApp, e-mail, Instagram) e a peça foi despachada.
 *
 * Fatos conferidos ao vivo na API do Bling em 10/09/2026, com o veredito do operador:
 *   65018/65021 Consumidor Final — fretePorConta 9, frete 0, volumes []          -> balcão (0)
 *   65022 Fábio                  — fretePorConta 0, frete 0, volumes []          -> balcão (0)
 *   65011/65077 Joel, Abinael    — volumes [{servico:'PAC…', codigoRastreamento}] -> link  (1)
 *   65074 Natália                — frete 10.94, volumes []                        -> link  (1)
 * `fretePorConta` SOZINHO não decide nada: o Fábio tem 0 e é balcão, o Consumidor Final
 * tem 9 e também é balcão. Por isso as três evidências abaixo — e só elas.
 * "Pediu e saiu no mesmo dia" NÃO entra: `dataSaida` = `data` em TODOS os pedidos
 * conferidos (o Bling preenche a saída no ato), logo não separa nada. */
function bling_pedido_envio(array $p): ?int {
  if (!array_key_exists('transporte', $p) || !is_array($p['transporte'])) return null;
  $tr = $p['transporte'];
  foreach ((array)($tr['volumes'] ?? []) as $v) {
    if (!is_array($v)) continue;
    if (trim((string)($v['servico'] ?? '')) !== '' || trim((string)($v['codigoRastreamento'] ?? '')) !== '') return 1;
  }
  if ((int)($tr['contato']['id'] ?? 0) > 0) return 1;        // transportadora escolhida
  if ((float)($tr['frete'] ?? 0) > 0) return 1;              // frete cobrado = despacho
  return 0;
}

/* Plano 273 — corrige somente os nomes provisórios, sem alterar a regra de receita. */
function clientes_db_reparar_situacoes(PDO $pdo): int {
  $st = $pdo->query("SELECT DISTINCT situacao FROM pedidos WHERE situacao LIKE 'Bling #%'");
  $velhos = $st->fetchAll(PDO::FETCH_COLUMN); $st->closeCursor();
  if (!$velhos) return 0;
  if (!function_exists('bling_situacoes_nomes')) require_once __DIR__ . '/cadastro.php';
  $nomes = bling_situacoes_nomes(); $n = 0;
  $update = $pdo->prepare('UPDATE pedidos SET situacao=:nome WHERE situacao=:velho');
  foreach ($velhos as $velho) {
    if (!preg_match('/^Bling #(\d+)$/', $velho, $m) || !isset($nomes[(int)$m[1]])) continue;
    $update->execute([':nome' => $nomes[(int)$m[1]], ':velho' => $velho]);
    $n += $update->rowCount();
  }
  if ($n > 0) audit('situacoes_reparadas', null, "n=$n");
  return $n;
}

/* Casa por CPF/CNPJ primeiro, depois por e-mail (Plano 232, decisão 1) — NUNCA
 * duplica pessoa que já existe na base. Dígitos-only nos dois lados: o cpf/cnpj do
 * seed da LI pode vir formatado ('123.456.789-00'), o do Bling também não é
 * garantido vir limpo. */
function _achar_cliente_bling(PDO $pdo, array $contato): ?int {
  $doc = preg_replace('/\D/', '', (string)($contato['numeroDocumento'] ?? ''));
  if ($doc !== '') {
    $st = $pdo->prepare("
      SELECT id FROM clientes
      WHERE REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(cpf,''),'.',''),'-',''),'/',''),' ','') = :doc
         OR REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(cnpj,''),'.',''),'-',''),'/',''),' ','') = :doc
      LIMIT 1
    ");
    $st->execute([':doc' => $doc]);
    $id = $st->fetchColumn();
    if ($id !== false) return (int)$id;
  }
  $email = trim((string)($contato['email'] ?? ''));
  if ($email !== '') {
    $st = $pdo->prepare("SELECT id FROM clientes WHERE email = ? LIMIT 1");
    $st->execute([$email]);
    $id = $st->fetchColumn();
    if ($id !== false) return (int)$id;
  }
  return null;
}

/* Plano 250 — cadastro da loja entra no espelho já com telefone. Casa por CPF/e-mail
 * primeiro e só PREENCHE o que está vazio (nome, e-mail, CPF, telefone) — nunca troca o
 * que veio da LI pelo que o vendedor digitou no balcão. */
function clientes_db_registrar_contato_bling(PDO $pdo, array $contato, ?string $telefone): int {
  _migrar_banco($pdo);
  $id = _achar_cliente_bling($pdo, $contato);
  $blingId = (int)($contato['id'] ?? 0);
  if ($id === null && $blingId <= 0) throw new InvalidArgumentException('Contato do Bling sem id.');
  if ($id === null) $id = BLING_ID_CLIENTE_OFFSET + $blingId;
  if ($id <= 0) throw new InvalidArgumentException('Contato do Bling sem id.');
  $pdo->prepare("INSERT INTO clientes (id, nome, email, cpf, telefone, origem, updated_at)
    VALUES (?,?,?,?,?, 'bling', datetime('now'))
    ON CONFLICT(id) DO UPDATE SET
      nome=COALESCE(NULLIF(nome,''),excluded.nome), email=COALESCE(NULLIF(email,''),excluded.email),
      cpf=COALESCE(NULLIF(cpf,''),excluded.cpf), telefone=COALESCE(NULLIF(telefone,''),excluded.telefone),
      updated_at=datetime('now')")
    ->execute([$id, $contato['nome'] ?? null, $contato['email'] ?? null,
               $contato['numeroDocumento'] ?? null, $telefone]);
  return $id;
}

/* Upsert de um LOTE de pedidos de venda do Bling (shape ~ GET /pedidos/vendas/{id}:
 * numero, numeroLoja, loja{id}, contato{id,nome,numeroDocumento,email}, itens[],
 * situacao{id,valor}, vendedor{id}, total; mais a chave `vendedorNome` — NÃO nativa
 * do Bling, acrescentada pelo CHAMADOR depois de resolver id->nome via
 * $CFG['BLING_VENDEDORES'] ou GET /vendedores, porque o detalhe do pedido só traz o
 * id do vendedor). Usada pelos DOIS caminhos de escrita do Bling —
 * web/api/webhook_bling.php (lote de 1) e web/api/bling_import.php (lote do
 * backfill, até 100) — e por bling_backfill.py --local É a versão Python
 * (upsert_bling_pedidos) que grava direto no sqlite, sem passar por aqui.
 *
 * Chama `_migrar_banco()` ANTES de abrir a transação (mesma regra das outras duas
 * funções de escrita deste arquivo — ALTER/CREATE dentro de uma transação que
 * depois sofre rollback por outro motivo deixaria o cache `static` mentindo). Um
 * item ruim no meio do lote NÃO derruba os outros (mesmo idioma do webhook de
 * produto): erro de VALIDAÇÃO conta como ignorado; erro de BANCO sobe e a borda
 * responde 500 (o Bling/backfill re-tenta o lote). */
function clientes_db_upsert_bling_lote(PDO $pdo, array $pedidos): array {
  $mig = _migrar_banco($pdo);
  $comPreco = $mig['itens_preco'];
  $comBling = $mig['pedidos_bling_cols'];

  $upsert = $ignoradosLoja = $ignoradosInvalido = $clientesNovos = 0;
  $pdo->beginTransaction();
  try {
    foreach ($pedidos as $p) {
      if (!is_array($p) || empty($p['numero'])) { $ignoradosInvalido++; continue; }
      if (_bling_pedido_e_da_loja($p)) { $ignoradosLoja++; continue; }

      $numero = 'B' . (int)$p['numero'];
      $contato = is_array($p['contato'] ?? null) ? $p['contato'] : [];
      $itens = $p['itens'] ?? null;
      /* Payload MAGRO = o do webhook (doc v1, 20/08/2026: contato só com id, sem itens).
         COMPLETO = detalhe GET /pedidos/vendas/{id} (webhook enriquecido, backfill,
         autocura). A distinção decide duas coisas abaixo: se a linha entra como pendente
         (detalhe_ok) e se ela pode RE-VINCULAR o pedido a outro cliente. */
      $completo = is_array($itens);

      $st = $pdo->prepare('SELECT cliente_id FROM pedidos WHERE numero = ?');
      $st->execute([$numero]);
      $antes = $st->fetchColumn();
      $clienteAntes = $antes === false || $antes === null ? null : (int)$antes;

      $clienteId = _achar_cliente_bling($pdo, $contato);
      /* Magro não acha ninguém por CPF/e-mail (não traz nenhum dos dois). Se o pedido já
         existe, fica com o cliente que já tem: era aqui que um `updated` magro arrancava
         o pedido do cliente certo (casado por CPF pelo backfill) e o pendurava num
         duplicado sem nome — o "—" da tela. */
      if ($clienteId === null && !$completo && $clienteAntes !== null) $clienteId = $clienteAntes;

      if ($clienteId === null && !empty($contato['id'])) {
        $clienteId = BLING_ID_CLIENTE_OFFSET + (int)$contato['id'];
        $pdo->prepare("
          INSERT INTO clientes (id, nome, email, cpf, origem, updated_at)
          VALUES (?,?,?,?, 'bling', datetime('now'))
          ON CONFLICT(id) DO UPDATE SET
            nome=COALESCE(excluded.nome, nome), email=COALESCE(excluded.email, email),
            cpf=COALESCE(excluded.cpf, cpf), updated_at=datetime('now')
        ")->execute([$clienteId, $contato['nome'] ?? null, $contato['email'] ?? null,
                     $contato['numeroDocumento'] ?? null]);
        $clientesNovos++;
      } elseif ($clienteId !== null) {
        $pdo->prepare("
          UPDATE clientes SET nome=COALESCE(?, nome), email=COALESCE(?, email),
            updated_at=datetime('now') WHERE id=?
        ")->execute([$contato['nome'] ?? null, $contato['email'] ?? null, $clienteId]);
      }

      $situacao = $p['situacao'] ?? null;
      $situTexto = _bling_situacao_nome($situacao);
      $cancelado = _bling_situacao_cancelada($situacao) ? 1 : 0;
      $vendedor = $p['vendedor'] ?? [];
      $vendedorNome = $p['vendedorNome'] ?? (is_array($vendedor) ? ($vendedor['nome'] ?? null) : null);
      // `pedidos.data_criacao` é NOT NULL — sem fallback, um pedido raro sem nenhuma
      // das três variantes de data derrubaria o LOTE inteiro com erro de banco (e o
      // webhook responderia 500, que é o que faz o Bling desativar o cadastro).
      $dataCriacao = $p['data'] ?? $p['dataSaida'] ?? $p['dataCriacao'] ?? gmdate('Y-m-d\TH:i:s');

      /* Plano 272 — forma de pagamento da venda OFF: é ELA que separa loja física de link
         de pagamento (não existe campo de canal no Bling). Só vem no payload COMPLETO
         (o magro do webhook não traz `parcelas`), por isso é COALESCE no UPDATE: um
         `updated` magro posterior não apaga o canal que o detalhe já ensinou.
         `bling_forma_nome()` mora em inc/bling_client.php — este arquivo é carregado por
         caminhos que não têm o cliente Bling (collector, testes), daí o function_exists,
         mesmo idioma do audit() usado no resto do arquivo. */
      $formaNome = $p['formaPagamentoNome'] ?? null;
      if ($formaNome === null) {
        $fid = (int)($p['parcelas'][0]['formaPagamento']['id'] ?? 0);
        if ($fid > 0 && function_exists('bling_forma_nome')) $formaNome = bling_forma_nome($fid);
      }

      /* Plano 276 — evidência de envio (balcão × link de pagamento). Só o payload COMPLETO
         traz `transporte`, então o magro grava NULL e a linha fica na fila de
         clientes_db_reparar_envio(); por isso é COALESCE no UPDATE, mesmo motivo da forma:
         um `updated` magro posterior não apaga o que o detalhe já ensinou. */
      $envio = bling_pedido_envio($p);

      $vals = [$numero, $clienteId, $dataCriacao, $situTexto, $cancelado, $p['total'] ?? null, $vendedorNome, $formaNome, $envio];
      if ($comBling) {
        /* bling_id: COALESCE — um `updated` sem id (não deveria, mas a doc não jura) não
           apaga o que já se sabe. detalhe_ok: MAX — depois que a linha ficou completa, um
           `updated` magro posterior NÃO a devolve para a fila (itens e nome estão intactos:
           `itens` ausente não entra no DELETE abaixo, e nome é COALESCE no cliente). */
        $vals[] = isset($p['id']) ? (int)$p['id'] : null;
        $vals[] = $completo ? 1 : 0;
        $pdo->prepare("
          INSERT INTO pedidos (numero, cliente_id, data_criacao, situacao, cancelado,
            valor_total, vendedor, forma_pagamento, envio, origem, updated_at, bling_id, detalhe_ok)
          VALUES (?,?,?,?,?,?,?,?,?, 'bling', datetime('now'), ?, ?)
          ON CONFLICT(numero) DO UPDATE SET
            cliente_id=excluded.cliente_id, data_criacao=excluded.data_criacao,
            situacao=excluded.situacao, cancelado=excluded.cancelado,
            valor_total=excluded.valor_total, vendedor=excluded.vendedor,
            forma_pagamento=COALESCE(excluded.forma_pagamento, forma_pagamento),
            envio=COALESCE(excluded.envio, envio),
            origem='bling', updated_at=datetime('now'),
            bling_id=COALESCE(excluded.bling_id, bling_id),
            detalhe_ok=MAX(detalhe_ok, excluded.detalhe_ok)
        ")->execute($vals);
      } else {
        $pdo->prepare("
          INSERT INTO pedidos (numero, cliente_id, data_criacao, situacao, cancelado,
            valor_total, vendedor, forma_pagamento, envio, origem, updated_at)
          VALUES (?,?,?,?,?,?,?,?,?, 'bling', datetime('now'))
          ON CONFLICT(numero) DO UPDATE SET
            cliente_id=excluded.cliente_id, data_criacao=excluded.data_criacao,
            situacao=excluded.situacao, cancelado=excluded.cancelado,
            valor_total=excluded.valor_total, vendedor=excluded.vendedor,
            forma_pagamento=COALESCE(excluded.forma_pagamento, forma_pagamento),
            envio=COALESCE(excluded.envio, envio),
            origem='bling', updated_at=datetime('now')
        ")->execute($vals);
      }

      if (is_array($itens)) {
        $pdo->prepare('DELETE FROM pedido_itens WHERE pedido_numero = ?')->execute([$numero]);
        /* Preço do momento da venda, igual ao caminho da LI (Plano 153): no pedido REAL
           do Bling cada item traz `valor` (unitário cobrado) e `produto.id` — sem gravar,
           a receita por produto das vendas físicas ficaria de fora dos relatórios. */
        $insIt = $comPreco
          ? $pdo->prepare('INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade,
                             preco_venda, preco_subtotal) VALUES (?,?,?,?,?,?)')
          : $pdo->prepare('INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade) VALUES (?,?,?,?)');
        foreach ($itens as $it) {
          if (!is_array($it)) continue;
          $qtd = (float)($it['quantidade'] ?? 0);
          $base = [
            $numero,
            $it['codigo'] ?? $it['sku'] ?? null,
            $it['descricao'] ?? $it['nome'] ?? null,
            $qtd,
          ];
          if ($comPreco) {
            $unit = isset($it['valor']) ? (float)$it['valor'] : null;
            $base[] = $unit;
            $base[] = $unit !== null ? $unit * $qtd : null;
          }
          $insIt->execute($base);
        }
      }
      /* Re-vinculou (o detalhe casou por CPF/e-mail um cliente que já existia)? Então o
         cliente-esqueleto que o webhook magro tinha criado fica órfão — e órfão sem nome
         aparece em Leads como "—" (api/clientes.php: lead = cadastro sem pedido). */
      if ($clienteAntes !== null && $clienteId !== null && $clienteAntes !== (int)$clienteId) {
        _apagar_cliente_bling_orfao($pdo, $clienteAntes);
      }
      $upsert++;
    }
    $pdo->commit();
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;   // a borda (webhook_bling.php / bling_import.php) loga e responde 500
  }
  return ['upsert' => $upsert, 'ignorados_loja' => $ignoradosLoja,
          'ignorados_invalido' => $ignoradosInvalido, 'clientes_novos' => $clientesNovos];
}

/* Só apaga o que o webhook magro criou: faixa de id do Bling, origem 'bling', SEM nome e
 * sem nenhum pedido restante. Cliente real (com nome) nunca é tocado, mesmo sem pedido. */
function _apagar_cliente_bling_orfao(PDO $pdo, int $id): void {
  if ($id < BLING_ID_CLIENTE_OFFSET) return;
  $pdo->prepare("DELETE FROM clientes WHERE id = ? AND origem = 'bling' AND (nome IS NULL OR nome = '')
                   AND NOT EXISTS (SELECT 1 FROM pedidos WHERE pedidos.cliente_id = clientes.id)")
      ->execute([$id]);
}

/* Webhook `deleted` do Bling manda só {id} — e id ≠ numero. Marca cancelado em vez de
 * apagar: o histórico do cliente continua mostrando o pedido, em vermelho, como os
 * cancelados da LI. Devolve quantas linhas achou: 0 = pedido que nunca entrou aqui (ou
 * entrou magro antes de bling_id existir e ainda não foi curado) — o chamador audita. */
function clientes_db_bling_excluido(PDO $pdo, int $blingId): int {
  $mig = _migrar_banco($pdo);
  if (!$mig['pedidos_bling_cols'] || $blingId <= 0) return 0;
  $st = $pdo->prepare("UPDATE pedidos SET cancelado = 1, situacao = 'Excluído no Bling',
                         updated_at = datetime('now') WHERE bling_id = ? AND origem = 'bling'");
  $st->execute([$blingId]);
  return $st->rowCount();
}

/* Autocura (Plano 244): completa até $max linhas pendentes (detalhe_ok = 0) buscando o
 * detalhe no Bling. Chamada no FIM de cada webhook que conseguiu o próprio detalhe — sem
 * cron, sem job no Mac: cada venda nova paga 1-2 GETs pelas anteriores que ficaram magras
 * (Bling fora do ar, token vencido, ou gravadas antes desta entrega). Para no 1º detalhe
 * que não vier: se o Bling não respondeu agora, insistir só gasta o orçamento de 5 s.
 * 404 é diferente: o pedido sumiu do Bling — sai da fila como excluído, senão ele
 * bloquearia a fila para sempre (ORDER BY updated_at DESC o traria sempre primeiro). */
function clientes_db_bling_curar_pendentes(PDO $pdo, int $max = 2): array {
  require_once __DIR__ . '/bling_client.php';
  $mig = _migrar_banco($pdo);
  if (!$mig['pedidos_bling_cols'] || $max <= 0) return ['curados' => 0, 'falhou' => 0];
  /* Varredura de órfãos: esqueleto (faixa Bling, sem nome) que ficou sem nenhum pedido —
     sobra de re-vínculo feito ANTES da limpeza existir (medido em produção 21/08: 3) ou de
     um DELETE da fila abaixo. Sem isto ele fica em Leads como "—" para sempre. `clientes`
     tem ~20 mil linhas: custa milissegundos por webhook. */
  $pdo->exec("DELETE FROM clientes WHERE origem = 'bling' AND id >= " . BLING_ID_CLIENTE_OFFSET . "
                AND (nome IS NULL OR nome = '')
                AND NOT EXISTS (SELECT 1 FROM pedidos WHERE pedidos.cliente_id = clientes.id)");
  $rows = $pdo->query("SELECT numero, bling_id FROM pedidos WHERE origem = 'bling' AND detalhe_ok = 0
                       ORDER BY updated_at DESC LIMIT " . (int)$max)->fetchAll();
  $curados = 0;
  foreach ($rows as $r) {
    $det = !empty($r['bling_id']) ? bling_pedido_detalhe((int)$r['bling_id'])
                                  : bling_pedido_por_numero((int)ltrim((string)$r['numero'], 'B'));
    if ($det === null) {
      if (bling_ultimo_status() === 404) {
        $pdo->prepare("UPDATE pedidos SET cancelado = 1, situacao = 'Excluído no Bling', detalhe_ok = 1,
                         updated_at = datetime('now') WHERE numero = ?")->execute([$r['numero']]);
        $curados++;
        continue;
      }
      return ['curados' => $curados, 'falhou' => 1];
    }
    $res = clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor($det)]);
    if ($res['upsert'] === 0) {
      // O detalhe diz que é da LI (numeroLoja preenchido) ou veio inválido: não é venda
      // física, não devia estar aqui — sai, itens junto. Um magro com numeroLoja já seria
      // barrado na entrada; isto é rede de segurança, não caminho normal.
      $pdo->prepare('DELETE FROM pedido_itens WHERE pedido_numero = ?')->execute([$r['numero']]);
      $pdo->prepare('DELETE FROM pedidos WHERE numero = ?')->execute([$r['numero']]);
    }
    $curados++;
  }
  return ['curados' => $curados, 'falhou' => 0];
}

/* Plano 276 — REPARO DE ENVIO: preenche `pedidos.envio` das linhas que ainda não sabem
 * (NULL), buscando o detalhe no Bling. É a mesma ideia da autocura acima, com outra fila:
 * lá a pergunta é "esta linha tem itens?", aqui é "esta linha viu o `transporte`?".
 *
 * Sem cron e sem job no Mac: quem dispara é a própria tela de Clientes & Vendas quando o
 * operador liga "Vendas OFF" (web/app-gestao.js), em rodadas de $orcamentoS segundos.
 *
 * Lock de 90 s em `bling_cache` (banco do painel, o mesmo de bling_cache_lembrar): duas abas
 * abertas — ou o laço da própria tela chamando de novo antes da rodada anterior acabar —
 * gastariam a cota de 3 req/s do Bling duas vezes na mesma fila. Quem chega com o lock
 * quente recebe `em_andamento` e não faz nada. Liberado no fim, inclusive em exceção.
 *
 * 404 = o pedido sumiu do Bling: grava envio=0 e sai da fila; senão ele voltaria primeiro em
 * TODA rodada (ORDER BY data_criacao DESC) e bloquearia a fila para sempre. Qualquer outra
 * falha (token, 5xx, rede) para o laço: o Bling não está respondendo agora e insistir só
 * queima o orçamento. */
function clientes_db_reparar_envio(PDO $pdo, int $orcamentoS = 20): array {
  require_once __DIR__ . '/bling_client.php';
  $mig = _migrar_banco($pdo);
  if (!$mig['pedidos_envio'] || !$mig['pedidos_bling_cols']) return ['ok' => true, 'feitos' => 0, 'restantes' => 0];

  $inicio = time();
  $painel = function_exists('db') ? db() : null;
  $lerLock = function () use ($painel): int {
    if (!$painel) return 0;
    $st = $painel->prepare('SELECT json FROM bling_cache WHERE chave=?');
    $st->execute(['envio_reparo_lock']);
    $j = $st->fetchColumn(); $st->closeCursor();   // cursor aberto = read-txn presa (Plano 256)
    $d = json_decode((string)$j, true);
    return is_array($d) ? (int)($d['ate'] ?? 0) : 0;
  };
  $gravarLock = function (int $ate) use ($painel): void {
    if (!$painel) return;
    $painel->prepare('INSERT INTO bling_cache(chave,json,atualizado_em) VALUES(?,?,?)
      ON CONFLICT(chave) DO UPDATE SET json=excluded.json,atualizado_em=excluded.atualizado_em')
      ->execute(['envio_reparo_lock', json_encode(['ate' => $ate]), time()]);
  };
  if ($lerLock() > $inicio) return ['ok' => true, 'em_andamento' => true];
  $gravarLock($inicio + 90);

  $pendentes = "SELECT %s FROM pedidos WHERE origem = 'bling' AND envio IS NULL
                  AND cancelado = 0 AND bling_id IS NOT NULL";
  $feitos = 0;
  try {
    $rows = $pdo->query(sprintf($pendentes, 'numero, bling_id') . ' ORDER BY data_criacao DESC LIMIT 80')->fetchAll();
    foreach ($rows as $r) {
      if (time() >= $inicio + $orcamentoS) break;
      $d = bling_pedido_detalhe((int)$r['bling_id']);
      if ($d === null) {
        if (bling_ultimo_status() !== 404) break;   // Bling fora: a próxima rodada tenta
        $pdo->prepare('UPDATE pedidos SET envio = 0 WHERE numero = ?')->execute([$r['numero']]);
        $feitos++;
        continue;
      }
      // O upsert grava envio, forma de pagamento, situação e itens de uma vez só.
      clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor($d)]);
      $feitos++;
    }
    $restantes = (int) $pdo->query(sprintf($pendentes, 'COUNT(*)'))->fetchColumn();
  } catch (Throwable $e) {
    $gravarLock(0);
    throw $e;
  }
  $gravarLock(0);
  if ($feitos > 0 && function_exists('audit')) audit('envio_reparado', null, "feitos=$feitos restantes=$restantes");
  return ['ok' => true, 'feitos' => $feitos, 'restantes' => $restantes];
}
