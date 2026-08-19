<?php
/* api/producao.php — Plano 111: relatórios de produção a partir dos
   apontamentos do QR (tabela producao_apontamentos, Plano 108).
   GET ?de=YYYY-MM-DD&ate=YYYY-MM-DD  → agregados do período
   Somente leitura. Sem CSRF (não muta nada). */
require_once __DIR__ . '/../inc/bootstrap.php';

// Plano 202: ETAPA é chave de dado (o que está gravado em producao_apontamentos.etapa
// e no JSON de `processo`); COLUNA é caixa visual do kanban. Os dois deixaram de ser
// a mesma lista quando a Walk ganhou 'finalizado' e 'envio' (plano 199) — e a lista
// única que existia aqui era usada como as DUAS coisas ao mesmo tempo.
//
// Etapas que carregam QUANTIDADE: as únicas que fazem sentido somar num gráfico de
// produção. 'finalizado' fica de fora de propósito — é marco (plano 200), não
// produção, e entraria como uma barra permanentemente zerada.
const PROD_ETAPAS_QTD = ['corte', 'estamparia', 'costura', 'arremate', 'estoque', 'envio'];

// Colunas do kanban, na ordem. 'fim' NÃO é etapa: é a caixa que reúne as concluídas
// das duas marcas (Emaús termina em 'estoque', Walk em 'envio').
/* Plano 231: entra a coluna 'dtf', DEPOIS do arremate. Ela não é uma etapa nova — a
   etapa continua sendo `estamparia` (ver a nota em inc/etapas.php sobre por que a chave
   não muda). É uma COLUNA de kanban que separa visualmente as duas técnicas, que agora
   acontecem em pontos diferentes da esteira:
     · ficha de FOTOLITO na etapa `estamparia` → coluna 'estamparia' (posição 2)
     · ficha de DTF      na etapa `estamparia` → coluna 'dtf'        (posição 5)
   Sem essa separação, a ficha de DTF apareceria na coluna 2 — antes de Costura — mesmo
   já tendo passado por costura e arremate. O encarregado leria o mapa ao contrário. */
const PROD_COLUNAS = ['corte', 'estamparia', 'costura', 'arremate', 'dtf', 'finalizado', 'fim'];

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
// Plano 116: o Painel Geral (recurso 'painel') usa o mesmo endpoint que a aba
// Processos da Gestão (sub-recurso 'processos'). Basta ter UM dos dois.
$podePainel    = role_can($u['role'], 'painel');
$podeProcessos = role_can($u['role'], 'gestao') && gestao_sub_can($u['role'], 'processos');
if (!$podePainel && !$podeProcessos) { http_response_code(403); exit('{"ok":false,"error":"role"}'); }

/* Plano 243 — libera o lock da sessão. Mesmo remédio do Plano 206 (clientes.php) e do
   242 (loja_proxy.php): o handler de arquivo do PHP segura lock EXCLUSIVO no arquivo de
   sessão até o script acabar, então requisições simultâneas do mesmo operador rodam em
   FILA. O Painel Geral e a aba Processos consultam este endpoint junto com outros, e
   nesse caso é uma delas segurando as vizinhas sem motivo.
   Seguro AQUI: o arquivo é somente leitura (o próprio cabeçalho diz, e não há $_SESSION,
   CSRF, POST nem INSERT/UPDATE/DELETE em lugar nenhum dele — conferido). A última escrita
   em $_SESSION é o `seen_at` de current_user(), que já ocorreu acima.
   ⚠️ NÃO copie para endpoint que escreve ou valida CSRF depois. */
session_write_close();

/** ts ISO-8601 (gravado em UTC por gmdate('c')) → 'YYYY-MM-DD' no fuso da fábrica.
    Sem isso, comparar o ts direto com date('Y-m-d') erra o dia entre 21h e meia-noite
    — era o bug do contador "finalizadas hoje". */
function prod_dia_local(?string $ts): ?string {
  $ts = trim((string)$ts);
  if ($ts === '') return null;
  try { $d = new DateTime($ts); } catch (Exception $e) { return null; }
  $d->setTimezone(new DateTimeZone(date_default_timezone_get()));
  return $d->format('Y-m-d');
}

/** valida YYYY-MM-DD; devolve null se inválida */
function prod_dia(?string $s): ?string {
  $s = trim((string)$s);
  if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $s, $m)) return null;
  if (!checkdate((int)$m[2], (int)$m[3], (int)$m[1])) return null;
  return $s;
}

// Período. Default: últimos 30 dias, em America/Sao_Paulo (bootstrap.php:9).
$ate = prod_dia($_GET['ate'] ?? null) ?? date('Y-m-d');
$de  = prod_dia($_GET['de']  ?? null) ?? date('Y-m-d', strtotime('-29 days'));
if ($de > $ate) { $tmp = $de; $de = $ate; $ate = $tmp; }

// ---- 1. total por setor no período ----
$st = db()->prepare('SELECT etapa, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY etapa');
$st->execute([$de, $ate]);
$porSetor = array_fill_keys(PROD_ETAPAS_QTD, 0);
foreach ($st->fetchAll() as $r) {
  if (isset($porSetor[$r['etapa']])) $porSetor[$r['etapa']] = (int)$r['q'];
}

// ---- 2. evolução diária (total geral por dia) ----
$st = db()->prepare('SELECT dia, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY dia ORDER BY dia');
$st->execute([$de, $ate]);
$serie = [];
foreach ($st->fetchAll() as $r) $serie[] = ['dia' => $r['dia'], 'qtd' => (int)$r['q']];

// ---- 3. produção por dia E por setor (para o gráfico empilhado) ----
$st = db()->prepare('SELECT dia, etapa, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY dia, etapa ORDER BY dia');
$st->execute([$de, $ate]);
$serieSetor = [];
foreach ($st->fetchAll() as $r) $serieSetor[$r['dia']][$r['etapa']] = (int)$r['q'];

// ---- 4. PLANEJADO por tamanho (decisão do operador, 2026-07-21) ----
// O QR não separa mais por tamanho (marca só o total), então "realizado por tamanho"
// deixou de existir como dado. Em vez de um gráfico que mentiria em silêncio (o
// lançamento novo cairia num balde "sem tamanho" e pareceria que a fábrica parou de
// fazer GG), este bloco passa a mostrar o que foi PEDIDO por tamanho — fonte: a grade
// das fichas EM ABERTO, que é onde o mix realmente vive.
$planejado = [];   // rótulo => qtd
// filtra no SQL, não no PHP: o arquivo de concluídas só cresce, e não faz sentido
// ler o payload delas para depois descartar.
foreach (db()->query("SELECT payload FROM fichas WHERE status <> 'concluida'")->fetchAll() as $row) {
  $p = json_decode($row['payload'] ?: '{}', true) ?: [];
  $modelo = modelo_da_ficha($p);
  foreach (($p['grade'] ?? []) as $linha) {
    foreach ((array)$linha as $c => $v) {
      $n = (int)$v;
      if ($n <= 0) continue;
      $rot = tamanhos_do_modelo($modelo)[(int)$c] ?? ('#' . (int)$c);
      $planejado[$rot] = ($planejado[$rot] ?? 0) + $n;
    }
  }
}

// ---- 5. gargalos: tempo médio ENTRE etapas consecutivas ----
$rows = db()->query("SELECT processo, payload FROM fichas WHERE processo IS NOT NULL AND processo <> '{}'")->fetchAll();
$acc = array_fill_keys(PROD_ETAPAS_QTD, ['soma' => 0, 'n' => 0]);
foreach ($rows as $row) {
  $p = json_decode($row['processo'] ?: '{}', true) ?: [];
  $payload = json_decode($row['payload'] ?: '{}', true) ?: [];
  $anterior = null;
  // Plano 202: o gargalo mede o tempo ENTRE ETAPAS CONSECUTIVAS DESTA ficha — e a
  // esteira certa depende da marca (Walk passa por 'finalizado' antes do 'envio').
  // Percorrer PROD_ETAPAS_QTD fixo mediria arremate→estoque também pra Walk, que
  // nunca marca 'estoque' — a cadeia quebraria e finalizado→envio nunca seria medido.
  foreach (array_keys(etapas_da_ficha($payload)) as $e) {
    $ts = $p[$e]['ts'] ?? null;
    if (!$ts) { $anterior = null; continue; }   // etapa pulada quebra a cadeia
    $t = strtotime($ts);
    if ($t === false) { $anterior = null; continue; }
    if ($anterior !== null && $t >= $anterior) {
      $acc[$e] ??= ['soma' => 0, 'n' => 0];   // 'finalizado' não está em PROD_ETAPAS_QTD (não é barra do gráfico)
      $acc[$e]['soma'] += ($t - $anterior);
      $acc[$e]['n']++;
    }
    $anterior = $t;
  }
}
$gargalos = [];
foreach (PROD_ETAPAS_QTD as $e) {
  $gargalos[$e] = $acc[$e]['n'] > 0 ? (int)round($acc[$e]['soma'] / $acc[$e]['n']) : null;  // segundos
}

// ---- 6. lista de OPs com o produzido de cada uma ----
$st = db()->prepare('SELECT ficha_id, etapa, SUM(qtd) q FROM producao_apontamentos
                     WHERE dia BETWEEN ? AND ? GROUP BY ficha_id, etapa');
$st->execute([$de, $ate]);
$porFicha = [];
foreach ($st->fetchAll() as $r) $porFicha[$r['ficha_id']][$r['etapa']] = (int)$r['q'];

$ops = [];
if ($porFicha) {
  $ids = array_keys($porFicha);
  $in  = implode(',', array_fill(0, count($ids), '?'));   // só placeholders — valores vão bindados
  $st  = db()->prepare("SELECT id, cliente, nome, ref, status, prioridade, processo, payload, updated_at
                        FROM fichas WHERE id IN ($in)");
  $st->execute($ids);
  foreach ($st->fetchAll() as $f) {
    $p = json_decode($f['processo'] ?: '{}', true) ?: [];
    // Plano 199: as etapas (e a ordem delas) dependem da ficha — usa e descarta o
    // payload, sem devolvê-lo na resposta (pode conter imagens em base64).
    $payload = json_decode($f['payload'] ?: '{}', true) ?: [];
    $etapaAtual = null;
    foreach (array_keys(etapas_da_ficha($payload)) as $e) if (!empty($p[$e]['done'])) $etapaAtual = $e;
    $ops[] = [
      'id' => $f['id'], 'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
      'status' => $f['status'], 'prioridade' => (int)$f['prioridade'],
      'etapa_atual' => $etapaAtual, 'updated_at' => $f['updated_at'],
      'produzido' => $porFicha[$f['id']],
      'total' => array_sum($porFicha[$f['id']]),
    ];
  }
  usort($ops, fn($a, $b) => strcmp((string)$b['updated_at'], (string)$a['updated_at']));
}

// ---- Plano 116: resumo do Painel Geral (só com ?resumo=1) ----
$resumo = null;
if (($_GET['resumo'] ?? '') === '1') {
  $hoje = date('Y-m-d');

  $st = db()->prepare('SELECT etapa, SUM(qtd) q FROM producao_apontamentos WHERE dia=? GROUP BY etapa');
  $st->execute([$hoje]);
  $hojeSetor = array_fill_keys(PROD_ETAPAS_QTD, 0);
  foreach ($st->fetchAll() as $r) if (isset($hojeSetor[$r['etapa']])) $hojeSetor[$r['etapa']] = (int)$r['q'];

  $fichas = db()->query("SELECT id, cliente, nome, ref, status, prioridade, processo, payload, updated_at FROM fichas")->fetchAll();

  // Plano 210: por tamanho (>=0) e total separados — o balde -1 não pode derrubar a
  // presunção, senão esta regra discorda do presumido() da tela do QR.
  $acc = [];
  foreach (db()->query('SELECT ficha_id, etapa,
                          COALESCE(SUM(CASE WHEN tamanho >= 0 THEN qtd ELSE 0 END), 0) AS por_tam,
                          COALESCE(SUM(qtd), 0) AS total
                        FROM producao_apontamentos GROUP BY ficha_id, etapa')->fetchAll() as $r) {
    $acc[$r['ficha_id']][$r['etapa']] = ['por_tam' => (int)$r['por_tam'], 'total' => (int)$r['total']];
  }
  $ap = function (string $id, string $e) use ($acc): array {
    return $acc[$id][$e] ?? ['por_tam' => 0, 'total' => 0];
  };

  $emProducao = 0; $atrasadas = 0; $finalizadasHoje = 0; $pecasEmProducao = 0;
  $metaDia = array_fill_keys(PROD_ETAPAS_QTD, 0);
  // Plano 212: a tela Processos deixou de mostrar a meta RATEADA por dia e passou a
  // mostrar o total: quanto cada setor já fez, contra o total de peças de todas as
  // fichas em aberto. `meta_dia` continua sendo devolvido — nada mais o consome hoje,
  // mas ele é a base do rateio e sair daqui é decisão de outro plano.
  $metaSetor  = array_fill_keys(PROD_ETAPAS_QTD, 0);
  $feitoSetor = array_fill_keys(PROD_ETAPAS_QTD, 0);
  $mapa    = array_fill_keys(PROD_COLUNAS, []);
  $abertos = [];
  $concluidas = [];   // fichas que chegaram no Estoque — viram a coluna Estoque + o arquivo

  foreach ($fichas as $f) {
    $p = json_decode($f['processo'] ?: '{}', true) ?: [];
    $payload = json_decode($f['payload'] ?: '{}', true) ?: [];
    // data_entrega vive no payload; decodificada no PHP (SQLite do HostGator pode não ter json1).
    $entrega = $payload['vals']['data_entrega'] ?? null;
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$entrega)) $entrega = null;

    $metaTotal = 0;
    foreach (($payload['grade'] ?? []) as $linha) {
      foreach ((array)$linha as $v) { if ($v !== null && $v !== '' && (int)$v > 0) $metaTotal += (int)$v; }
    }
    if ($metaTotal === 0) $metaTotal = $ap($f['id'], 'corte')['total'];

    // CONCLUÍDA = chegou no Estoque (regra nova, 2026-07-21). Ela deixa de ser
    // descartada: vira card da coluna ESTOQUE do kanban e alimenta o arquivo.
    // Todo o dado necessário já foi calculado acima ($metaTotal, $acc) — só empilhar.
    if ($f['status'] === 'concluida') {
      // Plano 199: o fim da esteira depende da marca (Walk termina em 'envio').
      // O fallback para 'estoque' cobre a ficha Walk concluída ANTES do plano 199.
      $fim   = etapa_final($payload);
      $tsFim = $p[$fim]['ts'] ?? ($p['estoque']['ts'] ?? null);
      $diaFim = prod_dia_local($tsFim);   // UTC → America/Sao_Paulo
      if ($diaFim !== null && $diaFim === $hoje) $finalizadasHoje++;
      $concluidas[] = [
        'id' => $f['id'],
        'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
        // Plano 202: 'fim' é a COLUNA do kanban (as duas marcas caem aqui); $fim
        // (etapa real, 'estoque' ou 'envio') segue sendo usado pra ler o $acc certo.
        'etapa' => 'fim', 'meta' => $metaTotal,
        'feito' => conta_da_etapa($p, $fim, $ap($f['id'], $fim)['por_tam'], $ap($f['id'], $fim)['total'], $metaTotal),
        'entrega' => $entrega, 'atrasada' => false,
        'prioridade' => (int)$f['prioridade'], 'updated_at' => $f['updated_at'],
        'concluida_em' => $diaFim,
        '_ts' => (string)($tsFim ?? ''),   // só p/ ordenar; removido antes de sair
      ];
      continue;
    }

    $emProducao++;
    $pecasEmProducao += $metaTotal;

    $etapaAtual = null;
    foreach (array_keys(etapas_da_ficha($payload)) as $e) if (!empty($p[$e]['done'])) $etapaAtual = $e;
    // Plano 210: 'fim' é COLUNA do kanban, não etapa — $acc é indexado por etapa
    // real, então ler $acc[…]['fim'] devolvia sempre 0. E a etapa concluída à mão
    // (sem apontamento por tamanho) passa a contar a meta, igual à tela do QR.
    $etapaReal = $etapaAtual ?? 'corte';

    /* ========== Plano 229: a coluna é ONDE A FICHA ESTÁ, não onde ela ESTEVE ==========
       `$etapaAtual` é a última etapa CONCLUÍDA. Usá-la como coluna deixava a ficha
       parada no setor que acabou de terminar: com o Corte fechado em 59/59, o card
       continuava na coluna CORTE em vez de aparecer na Estamparia zerada.

       Era o que o operador via em 13/08/2026 — e é também o motivo de o plano 226 (o
       setor que bate a meta passa a ficha adiante) e o plano 228 (o mesmo avanço pelo
       ajuste manual) parecerem inertes: os dois GRAVAM certo, `corte.done = true` e a
       etapa seguinte sem apontamento nenhum, mas o kanban EXIBIA pela etapa concluída.
       O dado estava certo; a leitura é que estava um passo atrás.

       Agora a coluna é a PRÓXIMA etapa ainda não concluída, na sequência da própria
       ficha (a esteira muda com marca e DTF — por isso etapas_da_ficha, nunca uma lista
       fixa). */
    $seqFicha  = array_keys(etapas_da_ficha($payload));
    $proxima   = null;
    foreach ($seqFicha as $e) { if (empty($p[$e]['done'])) { $proxima = $e; break; } }
    $coluna    = $proxima ?? $etapaReal;

    /* Plano 232: o NÚMERO do card tem de ser o da etapa em que a ficha ESTÁ.
       O plano 229 moveu a coluna para a próxima etapa mas deixou o `feito` saindo de
       `$etapaReal` (a última CONCLUÍDA). O resultado ficava sem sentido na tela: a ficha
       aparecia na coluna Estamparia mostrando "30 de 30" — que é o total do CORTE, já
       terminado. O operador leu como "a estamparia já fez tudo", quando ela não tinha
       começado. O certo é 0 de 30.
       `$etapaExibida` acompanha a MESMA decisão da coluna, inclusive nas duas bordas
       tratadas abaixo — se elas devolverem a ficha para a etapa anterior, o número volta
       junto, senão a linha diria uma coisa e a coluna outra. */
    $etapaExibida = $coluna;

    /* Plano 231: a etapa `estamparia` de uma ficha de DTF vai para a COLUNA 'dtf'.
       Traduzir aqui, e não em etapas_da_ficha(), é o que mantém a chave do DADO
       intacta — a etapa gravada continua `estamparia`, e nenhum apontamento antigo
       precisa ser reescrito. */
    // A coluna vira 'dtf', mas a ETAPA do dado continua 'estamparia' — `$etapaExibida`
    // NÃO acompanha aqui, senão conta_da_etapa procuraria uma etapa que não existe e o
    // card mostraria 0 para sempre.
    if ($coluna === 'estamparia' && !empty($payload['checks']['dtf'])) $coluna = 'dtf';

    /* ⚠️ BORDA QUE NÃO PODE SER INGÊNUA: a coluna 'fim' É a lista de concluídas —
       `$mapa['fim'] = $concluidas` mais abaixo SOBRESCREVE tudo que tenha sido posto
       nela. Uma ficha ABERTA cuja próxima etapa é a final (estoque/envio) cairia ali e
       SUMIRIA do kanban. Por isso ela fica na última etapa de trabalho concluída: ainda
       não concluiu, e some-la da tela seria muito pior que mostrá-la um passo atrás.
       O caso de borda antigo (ficha aberta com a etapa final marcada, que acontece quando
       alguém desmarca e remarca) segue tratado pela mesma linha. */
    if ($coluna === 'estoque' || $coluna === 'envio') {
      $coluna = ($proxima !== null) ? $etapaReal : 'fim';
      // Plano 232: nesta borda a ficha VOLTA para a coluna anterior, então o número volta
      // com ela — senão o card apareceria no Arremate exibindo o progresso do Estoque.
      $etapaExibida = $etapaReal;
    }

    // Plano 212: meta TOTAL por setor. Só etapa que EXISTE nesta ficha — sem o filtro,
    // toda ficha Emaús somaria meta para 'envio' (e a Walk para 'estoque'), criando um
    // setor fantasma que nunca fecha. Mesmo filtro que o rateio já usa mais abaixo.
    foreach (array_keys(etapas_da_ficha($payload)) as $e) {
      if (!in_array($e, PROD_ETAPAS_QTD, true)) continue;   // 'finalizado' é marco, não produção
      $metaSetor[$e]  += $metaTotal;
      $feitoSetor[$e] += conta_da_etapa($p, $e, $ap($f['id'], $e)['por_tam'], $ap($f['id'], $e)['total'], $metaTotal);
    }

    $vencida = ($entrega !== null && $entrega < $hoje);
    if ($vencida) $atrasadas++;

    // META DO DIA — derivada das fichas em aberto e do prazo. Para cada setor que
    // ainda não cumpriu a meta, rateia o que falta pelos dias corridos até a entrega.
    // Ficha vencida ou que entrega hoje => divisor 1. Ficha SEM data de entrega não
    // entra na meta (mas conta em "em produção").
    if ($entrega !== null && $metaTotal > 0) {
      $dias = (int)floor((strtotime($entrega) - strtotime($hoje)) / 86400);
      if ($dias < 1) $dias = 1;
      $daFicha = array_keys(etapas_da_ficha($payload));
      foreach (PROD_ETAPAS_QTD as $e) {
        // Plano 202: só etapa QUE EXISTE nesta ficha e que carrega quantidade.
        // Sem o primeiro filtro, toda ficha Emaús somaria meta para 'envio' (e vice-versa)
        // — uma coluna fantasma que nunca é cumprida e infla a meta do dia para sempre.
        if (!in_array($e, $daFicha, true)) continue;
        $falta = $metaTotal - conta_da_etapa($p, $e, $ap($f['id'], $e)['por_tam'], $ap($f['id'], $e)['total'], $metaTotal);
        if ($falta > 0) $metaDia[$e] += (int)ceil($falta / $dias);
      }
    }

    $item = [
      'id' => $f['id'],
      'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
      'etapa' => $coluna, 'meta' => $metaTotal,
      // Plano 232: `$etapaExibida`, não `$etapaReal` — o número é o da etapa em que a
      // ficha ESTÁ. Ver a nota acima sobre o "30 de 30" que aparecia na Estamparia.
      'feito' => conta_da_etapa($p, $etapaExibida, $ap($f['id'], $etapaExibida)['por_tam'], $ap($f['id'], $etapaExibida)['total'], $metaTotal),
      'entrega' => $entrega, 'atrasada' => $vencida,
      'prioridade' => (int)$f['prioridade'], 'updated_at' => $f['updated_at'],
    ];
    $mapa[$coluna][] = $item;
    $abertos[] = $item;
  }

  // ENTREGA primeiro — decisão do operador 2026-08-11, que INVERTE a de 2026-07-21
  // ("urgente sempre no topo"). O motivo veio de um print: uma ficha Normal com entrega
  // 17/07 (a mais atrasada de todas) aparecia abaixo de uma Urgente com entrega 17/08.
  // Quem está mais perto do prazo — ou já passou dele — vem primeiro; a prioridade
  // desempata entre fichas do MESMO dia.
  //
  // `atrasada` saiu do comparador de propósito e nada se perdeu: ordenar por entrega
  // crescente já põe toda data passada na frente de toda data futura. Era redundante.
  //
  // ⚠️ Ficha SEM data de entrega vai para o fim (sentinela '9999-99-99'), inclusive se for
  // Urgente. É consequência aceita de "a entrega manda": sem data não há como priorizar
  // por prazo. Se isso incomodar na prática, a saída é exigir data de entrega na ficha,
  // não remendar aqui.
  $ordem = function ($a, $b) {
    $ea = (string)($a['entrega'] ?? '9999-99-99');
    $eb = (string)($b['entrega'] ?? '9999-99-99');
    if ($ea !== $eb) return strcmp($ea, $eb);
    return $a['prioridade'] <=> $b['prioridade'];
  };
  usort($abertos, $ordem);
  // o mapa (kanban) também precisa da mesma ordem: sem isso as colunas saíam na
  // ordem de rowid do SQLite e uma ficha ATRASADA podia ficar escondida atrás do "+N".
  foreach (PROD_COLUNAS as $__e) {
    if (!empty($mapa[$__e])) usort($mapa[$__e], $ordem);
  }

  // Concluídas: mais RECENTE primeiro (a data vem do ts da etapa Estoque, que com a
  // regra nova é o próprio momento da conclusão). Sem ts vai para o fim.
  usort($concluidas, fn($a, $b) => strcmp((string)$b['_ts'], (string)$a['_ts']));
  // Teto: o payload de todas as fichas já é lido a cada request (gargalo que existe
  // desde antes); o teto aqui evita ao menos que o JSON cresça sem limite.
  $concluidas = array_slice($concluidas, 0, 200);
  foreach ($concluidas as &$__c) unset($__c['_ts']);
  unset($__c);
  // a coluna FINAL do kanban É a lista de concluídas (o front corta o que mostra).
  // Plano 202: chave 'fim' — antes era 'estoque', que agora é só uma das duas etapas
  // que caem aqui (a outra é 'envio', da Walk).
  $mapa['fim'] = $concluidas;

  $resumo = [
    'hoje' => $hoje,
    'produzidas_hoje' => array_sum($hojeSetor),
    'hoje_setor' => $hojeSetor,
    'em_producao' => $emProducao,
    'pecas_em_producao' => $pecasEmProducao,
    'finalizadas_hoje' => $finalizadasHoje,
    'atrasadas' => $atrasadas,
    'meta_dia' => $metaDia,
    'meta_setor'  => $metaSetor,
    'feito_setor' => $feitoSetor,
    'mapa' => $mapa,
    // Plano 213: a lista passa a trazer TODAS as fichas em aberto (o front ganhou abas e
    // rolagem própria). O teto alto continua existindo só para o JSON não crescer sem
    // limite — mesmo espírito do teto de 200 das concluídas, algumas linhas acima.
    'abertos' => array_slice($abertos, 0, 300),
  ];
}

json_out([
  'ok' => true, 'de' => $de, 'ate' => $ate,
  'etapas'      => PROD_ETAPAS_QTD,   // o que faz sentido somar num gráfico
  'colunas'     => PROD_COLUNAS,      // as caixas do kanban (plano 202)
  'por_setor' => $porSetor,
  'serie' => $serie,
  'serie_setor' => $serieSetor,
  'planejado_tamanho' => $planejado,
  'gargalos' => $gargalos,
  'ops' => $ops,
  'total' => array_sum($porSetor),
  'resumo' => $resumo,
]);
