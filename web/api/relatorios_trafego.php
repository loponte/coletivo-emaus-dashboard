<?php
/* api/relatorios_trafego.php — Tráfego total (Plano 279).
 *
 * Junta três fontes que NÃO medem a mesma coisa e as mantém separadas no contrato:
 * pedidos pagos do SQLite (origem e receita), sessões do GA4 e resultados da Meta.
 * Não há atribuição pedido-a-pedido no GA4; por isso este endpoint nunca tenta
 * transformar sessão em venda. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'relatorios')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
session_write_close();

$janelas = ['7d' => 7, '14d' => 14, '30d' => 30, '60d' => 60, '90d' => 90];
$janela = (string)($_GET['janela'] ?? '30d');
if (!isset($janelas[$janela])) json_out(['ok' => false, 'error' => 'janela inválida'], 400);
/* Rodada 2: drill-down. 'origem' pede a LISTA de pedidos de uma categoria do
 * Bloco A em vez do agregado (SQLite); 'meta' pede a lista de campanhas +
 * anúncios do Bloco C (ads.json, sem tocar no SQLite). */
$detalhe = (string)($_GET['detalhe'] ?? '');
if ($detalhe !== '' && !in_array($detalhe, ['origem', 'meta', 'canal'], true)) json_out(['ok' => false, 'error' => 'detalhe inválido'], 400);

$hoje = new DateTimeImmutable('today', new DateTimeZone('America/Sao_Paulo'));
$ate = $hoje->format('Y-m-d');
$de = $hoje->modify('-' . ($janelas[$janela] - 1) . ' days')->format('Y-m-d');
$base = $GLOBALS['CFG']['DATA_DIR'] ?? '';
if ($base === '' || !is_dir($base)) $base = dirname(__DIR__) . '/data';

/** Lê um snapshot publicado e falha explicitamente em vez de exibir zero inventado. */
$snapshot = static function (string $nome) use ($base): array {
  $path = rtrim($base, '/') . '/' . $nome;
  if (!is_file($path)) json_out(['ok' => false, 'error' => "$nome ausente"], 503);
  $json = json_decode((string)file_get_contents($path), true);
  if (!is_array($json)) json_out(['ok' => false, 'error' => "$nome ilegível"], 503);
  return [$json, $path];
};
[$ga4, $ga4Path] = $snapshot('ga4.json');
[$ads, $adsPath] = $snapshot('ads.json');
$ga4Janela = $ga4['windows'][$janela] ?? null;
$adsJanela = $ads['windows'][$janela] ?? null;
if (!is_array($ga4Janela)) json_out(['ok' => false, 'error' => "GA4 sem janela $janela"], 503);
if (!is_array($adsJanela)) json_out(['ok' => false, 'error' => "Meta Ads sem janela $janela"], 503);
/* A Meta publica o intervalo efetivamente fechado no próprio snapshot (o coletor pode
   rodar cedo, quando os dados de hoje ainda não existem). Reusar essas datas no SQLite
   evita a mentira sutil de comparar GA/Meta até ontem contra pedidos até hoje. */
if (preg_match('~(\d{4}-\d{2}-\d{2})\s*[–-]\s*(\d{4}-\d{2}-\d{2})~u', (string)($adsJanela['period'] ?? ''), $m)) {
  $de = $m[1]; $ate = $m[2];
}

/* Mapa macro → canais GA4. Vive aqui em cima porque o drill-down por canal (Plano 280)
 * e o agregado do Bloco B usam o MESMO mapa — duas cópias divergiriam na primeira edição. */
$macro = [
  'pago_meta' => ['rotulo' => 'Pago Meta', 'canais' => ['Paid Social']],
  'pago_google' => ['rotulo' => 'Pago Google', 'canais' => ['Paid Search']],
  'organico_redes' => ['rotulo' => 'Orgânico redes', 'canais' => ['Organic Social']],
  'busca_direto' => ['rotulo' => 'Busca-direto', 'canais' => ['Organic Search', 'Direct']],
  'sem_atribuicao' => ['rotulo' => 'Sem atribuição', 'canais' => []],
];
$conhecidos = [];
foreach ($macro as $m) foreach ($m['canais'] as $canal) $conhecidos[$canal] = true;

/* Bloco C: campanhas + anúncios da janela num só array (campo 'nivel' distingue),
 * pedido do FrontEnd Designer pra não duplicar a tabela em dois formatos. Não
 * precisa do SQLite — só ads.json — por isso resolve ANTES de abrir o clientes_db,
 * assim o Bloco C continua de pé mesmo se o banco de pedidos estiver indisponível. */
if ($detalhe === 'meta') {
  $linha = static function (array $c, string $nivel): array {
    return [
      'nome' => (string)($c['nome'] ?? ($nivel === 'campanha' ? '(campanha)' : '(anúncio)')),
      'nivel' => $nivel,
      'campanha' => $nivel === 'anuncio' ? (string)($c['campanha'] ?? '—') : null,
      'status' => $nivel === 'campanha' ? (string)($c['status'] ?? '—') : null,
      'spend' => (float)($c['spend'] ?? 0),
      'results' => (int)($c['results'] ?? 0),
      'roas' => isset($c['roas']) ? (float)$c['roas'] : null,
      'cpa' => isset($c['cpr']) ? (float)$c['cpr'] : null,
      'ctr' => isset($c['ctr']) ? (float)$c['ctr'] : null,
      'cpc' => isset($c['cpc']) ? (float)$c['cpc'] : null,
    ];
  };
  $linhas = [
    ...array_map(static fn($c) => $linha($c, 'campanha'), $adsJanela['by_campaign'] ?? []),
    ...array_map(static fn($c) => $linha($c, 'anuncio'), $adsJanela['by_ad'] ?? []),
  ];
  json_out(['ok' => true, 'janela' => $janela, 'de' => $de, 'ate' => $ate, 'linhas' => $linhas]);
}

/* Bloco B (Plano 280): páginas que cada canal GA4 visitou, do snapshot ga4.json. Um grupo
 * por canal GA4 do macro (Busca-direto = Organic Search + Direct, cada um com a sua lista):
 * somar as duas listas numa só mentiria em `paginas_total` (a mesma página aparece nas duas).
 * `sessoes` é por página e NÃO soma o total do canal — o total vem de `channels`. */
if ($detalhe === 'canal') {
  $canalId = (string)($_GET['canal'] ?? '');
  if (!isset($macro[$canalId])) json_out(['ok' => false, 'error' => 'canal inválido'], 400);
  $cp = $ga4Janela['canais_paginas'] ?? null;
  if (!is_array($cp) || !$cp) json_out(['ok' => false, 'error' => 'detalhe por canal ainda não coletado'], 503);
  $sessoesPorCanal = [];
  foreach (($ga4Janela['channels'] ?? []) as $l) $sessoesPorCanal[(string)($l['channel'] ?? '')] = (int)($l['sessions'] ?? 0);
  /* 'sem_atribuicao' nasce com `canais` vazio no mapa — quem o preenche é o agregado lá
   * embaixo, que não rodou ainda. Aqui o conjunto sai das chaves de canais_paginas que
   * não estão em $conhecidos: é a mesma regra, aplicada à fonte que este bloco tem. */
  $alvo = $canalId === 'sem_atribuicao'
    ? array_values(array_filter(array_keys($cp), fn($c) => !isset($conhecidos[$c])))
    : $macro[$canalId]['canais'];
  $grupos = [];
  foreach ($alvo as $canalGa4) {
    if (!isset($cp[$canalGa4])) continue;
    $grupos[] = [
      'canal_ga4' => $canalGa4,
      'sessoes_canal' => $sessoesPorCanal[$canalGa4] ?? 0,
      'paginas_total' => (int)($cp[$canalGa4]['paginas_total'] ?? 0),
      'linhas' => array_map(static fn($p) => [
        'page' => (string)($p['page'] ?? ''),
        'produto' => is_array($p['produto'] ?? null) ? [
          'produto_id' => (string)($p['produto']['produto_id'] ?? ''),
          'nome' => (string)($p['produto']['nome'] ?? ''),
          'sku' => (string)($p['produto']['sku'] ?? '')] : null,
        'views' => (int)($p['views'] ?? 0), 'sessoes' => (int)($p['sessoes'] ?? 0), 'usuarios' => (int)($p['usuarios'] ?? 0),
      ], $cp[$canalGa4]['paginas'] ?? []),
    ];
  }
  usort($grupos, static fn($a, $b) => $b['sessoes_canal'] <=> $a['sessoes_canal']);
  json_out(['ok' => true, 'janela' => $janela, 'de' => $de, 'ate' => $ate, 'canal' => $canalId,
    'rotulo' => $macro[$canalId]['rotulo'], 'grupos' => $grupos]);
}

$pdo = clientes_db();
if (!$pdo) json_out(['ok' => false, 'status' => 'awaiting', 'error' => 'banco de clientes ainda não publicado'], 503);
$pago = str_replace(['cancelado', 'situacao'], ['p.cancelado', 'p.situacao'], PEDIDO_PAGO_SQL);
/* Regra OFF validada no plano 276: há link com evidência de envio OU com a forma de
   pagamento; NULL cai em balcão provisoriamente e jamais desaparece por SQL ternário. */
$eLink = "( COALESCE(p.envio, -1) = 1 OR COALESCE(p.forma_pagamento,'') LIKE '%Link de Pagamento%' )";

if ($detalhe === 'origem') {
  $origemId = (string)($_GET['origem'] ?? '');
  $rotulos = [
    'balcao' => 'Loja física / balcão',
    'link' => 'Loja física / link de pagamento',
    'utm' => 'Site com UTM de campanha',
    'site_sem_utm' => 'Site sem UTM',
  ];
  $wheres = [
    'balcao' => "p.origem = 'bling' AND NOT $eLink",
    'link' => "p.origem = 'bling' AND $eLink",
    'utm' => "p.origem <> 'bling' AND p.utm_campaign IS NOT NULL AND trim(p.utm_campaign) <> ''",
    'site_sem_utm' => "p.origem <> 'bling' AND (p.utm_campaign IS NULL OR trim(p.utm_campaign) = '')",
  ];
  if (!isset($wheres[$origemId])) json_out(['ok' => false, 'error' => 'origem inválida'], 400);
  // numero é TEXTO no banco (pedido OFF tipo "B60592") — nunca passa por Number() no front.
  $st = $pdo->prepare("SELECT p.numero, substr(p.data_criacao,1,10) AS data, p.cliente_id, cl.nome AS cliente_nome,
    COALESCE(p.valor_total,0) AS valor_total, p.situacao, p.utm_campaign
    FROM pedidos p LEFT JOIN clientes cl ON cl.id = p.cliente_id
    WHERE ($pago) AND ({$wheres[$origemId]}) AND substr(p.data_criacao,1,10) BETWEEN :de AND :ate
    ORDER BY p.data_criacao DESC, p.numero ASC");
  $st->execute([':de' => $de, ':ate' => $ate]);
  $linhas = array_map(static fn($r) => [
    'numero' => (string)$r['numero'],
    'data' => (string)$r['data'],
    'cliente_id' => $r['cliente_id'] !== null ? (int)$r['cliente_id'] : null,
    'cliente_nome' => ($r['cliente_nome'] !== null && trim((string)$r['cliente_nome']) !== '') ? (string)$r['cliente_nome'] : null,
    'valor' => (float)$r['valor_total'],
    'situacao' => (string)($r['situacao'] ?? ''),
    'utm_campaign' => ($r['utm_campaign'] !== null && trim((string)$r['utm_campaign']) !== '') ? (string)$r['utm_campaign'] : null,
  ], $st->fetchAll());
  json_out(['ok' => true, 'janela' => $janela, 'de' => $de, 'ate' => $ate, 'origem' => $origemId,
    'rotulo' => $rotulos[$origemId], 'total_pedidos' => count($linhas), 'linhas' => $linhas]);
}

$st = $pdo->prepare("SELECT
  SUM(CASE WHEN p.origem = 'bling' AND NOT $eLink THEN 1 ELSE 0 END) AS balcao_pedidos,
  SUM(CASE WHEN p.origem = 'bling' AND NOT $eLink THEN COALESCE(p.valor_total,0) ELSE 0 END) AS balcao_receita,
  SUM(CASE WHEN p.origem = 'bling' AND $eLink THEN 1 ELSE 0 END) AS link_pedidos,
  SUM(CASE WHEN p.origem = 'bling' AND $eLink THEN COALESCE(p.valor_total,0) ELSE 0 END) AS link_receita,
  SUM(CASE WHEN p.origem <> 'bling' AND p.utm_campaign IS NOT NULL AND trim(p.utm_campaign) <> '' THEN 1 ELSE 0 END) AS utm_pedidos,
  SUM(CASE WHEN p.origem <> 'bling' AND p.utm_campaign IS NOT NULL AND trim(p.utm_campaign) <> '' THEN COALESCE(p.valor_total,0) ELSE 0 END) AS utm_receita,
  SUM(CASE WHEN p.origem <> 'bling' AND (p.utm_campaign IS NULL OR trim(p.utm_campaign) = '') THEN 1 ELSE 0 END) AS site_sem_utm_pedidos,
  SUM(CASE WHEN p.origem <> 'bling' AND (p.utm_campaign IS NULL OR trim(p.utm_campaign) = '') THEN COALESCE(p.valor_total,0) ELSE 0 END) AS site_sem_utm_receita
  FROM pedidos p
  WHERE ($pago) AND substr(p.data_criacao,1,10) BETWEEN :de AND :ate");
$st->execute([':de' => $de, ':ate' => $ate]);
$a = $st->fetch() ?: [];
/* 'ticket' é DERIVADO aqui (receita/pedidos), não vem pronto de lugar nenhum — mesma
 * regra do resto do arquivo: nunca inventar dado, mas uma divisão simples dos dois
 * números que o SQL já devolveu não é estimativa. Nome do campo por consistência
 * com resumo.ticket (mesmo arquivo, endpoint relatorios_loja.php). */
$comTicket = static function (string $id, string $rotulo, $pedidos, $receita): array {
  $pedidos = (int)$pedidos; $receita = (float)$receita;
  return ['id' => $id, 'rotulo' => $rotulo, 'pedidos' => $pedidos, 'receita' => $receita,
    'ticket' => $pedidos > 0 ? round($receita / $pedidos, 2) : 0.0];
};
$origem = [
  $comTicket('balcao', 'Loja física / balcão', $a['balcao_pedidos'] ?? 0, $a['balcao_receita'] ?? 0),
  $comTicket('link', 'Loja física / link de pagamento', $a['link_pedidos'] ?? 0, $a['link_receita'] ?? 0),
  $comTicket('utm', 'Site com UTM de campanha', $a['utm_pedidos'] ?? 0, $a['utm_receita'] ?? 0),
  $comTicket('site_sem_utm', 'Site sem UTM', $a['site_sem_utm_pedidos'] ?? 0, $a['site_sem_utm_receita'] ?? 0),
];

foreach (($ga4Janela['channels'] ?? []) as $linha) {
  $canal = (string)($linha['channel'] ?? '');
  $chave = isset($conhecidos[$canal]) ? array_key_first(array_filter($macro, fn($m) => in_array($canal, $m['canais'], true))) : 'sem_atribuicao';
  $macro[$chave]['sessions'] = ($macro[$chave]['sessions'] ?? 0) + (int)($linha['sessions'] ?? 0);
  if (!isset($conhecidos[$canal])) $macro[$chave]['canais'][] = $canal;
}
$totalSessoes = array_sum(array_map(fn($m) => (int)($m['sessions'] ?? 0), $macro));
$canais = [];
foreach ($macro as $id => $m) $canais[] = ['id' => $id, 'rotulo' => $m['rotulo'],
  'sessoes' => (int)($m['sessions'] ?? 0), 'percentual' => $totalSessoes ? round(($m['sessions'] ?? 0) * 100 / $totalSessoes, 1) : 0,
  'canais_ga4' => $m['canais']];

$meta = $adsJanela['overview'] ?? [];
$pagoMeta = current(array_filter($canais, fn($c) => $c['id'] === 'pago_meta')) ?: [];
json_out(['ok' => true, 'janela' => $janela, 'de' => $de, 'ate' => $ate,
  'origem_pedido' => $origem,
  'canal_sessao' => ['total_sessoes' => $totalSessoes, 'linhas' => $canais,
    'detalhe_disponivel' => !empty($ga4Janela['canais_paginas'])],
  'divergencia' => ['utm_receita' => (float)($a['utm_receita'] ?? 0), 'utm_pedidos' => (int)($a['utm_pedidos'] ?? 0),
    'meta_resultados' => (int)($meta['results'] ?? 0), 'meta_gasto' => (float)($meta['spend'] ?? 0),
    'meta_roas' => isset($meta['roas']) ? (float)$meta['roas'] : null,
    'paid_social_sessoes' => (int)($pagoMeta['sessoes'] ?? 0), 'paid_social_percentual' => (float)($pagoMeta['percentual'] ?? 0)],
  'fontes' => ['sqlite' => 'Pedidos finalizados no SQLite, consulta ao vivo.',
    'ga4' => 'Sessões GA4; não há evento de compra neste snapshot.',
    'ads' => 'Resultados e gasto reportados pela Meta Ads.',
    'ga4_gerado_em' => gmdate('Y-m-d\\TH:i:s\\Z', filemtime($ga4Path)),
    'ads_gerado_em' => gmdate('Y-m-d\\TH:i:s\\Z', filemtime($adsPath))],
]);
