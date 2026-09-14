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

$pdo = clientes_db();
if (!$pdo) json_out(['ok' => false, 'status' => 'awaiting', 'error' => 'banco de clientes ainda não publicado'], 503);
$pago = str_replace(['cancelado', 'situacao'], ['p.cancelado', 'p.situacao'], PEDIDO_PAGO_SQL);
/* Regra OFF validada no plano 276: há link com evidência de envio OU com a forma de
   pagamento; NULL cai em balcão provisoriamente e jamais desaparece por SQL ternário. */
$eLink = "( COALESCE(p.envio, -1) = 1 OR COALESCE(p.forma_pagamento,'') LIKE '%Link de Pagamento%' )";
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
$origem = [
  ['id' => 'balcao', 'rotulo' => 'Loja física / balcão', 'pedidos' => (int)($a['balcao_pedidos'] ?? 0), 'receita' => (float)($a['balcao_receita'] ?? 0)],
  ['id' => 'link', 'rotulo' => 'Loja física / link de pagamento', 'pedidos' => (int)($a['link_pedidos'] ?? 0), 'receita' => (float)($a['link_receita'] ?? 0)],
  ['id' => 'utm', 'rotulo' => 'Site com UTM de campanha', 'pedidos' => (int)($a['utm_pedidos'] ?? 0), 'receita' => (float)($a['utm_receita'] ?? 0)],
  ['id' => 'site_sem_utm', 'rotulo' => 'Site sem UTM', 'pedidos' => (int)($a['site_sem_utm_pedidos'] ?? 0), 'receita' => (float)($a['site_sem_utm_receita'] ?? 0)],
];

$macro = [
  'pago_meta' => ['rotulo' => 'Pago Meta', 'canais' => ['Paid Social']],
  'pago_google' => ['rotulo' => 'Pago Google', 'canais' => ['Paid Search']],
  'organico_redes' => ['rotulo' => 'Orgânico redes', 'canais' => ['Organic Social']],
  'busca_direto' => ['rotulo' => 'Busca-direto', 'canais' => ['Organic Search', 'Direct']],
  'sem_atribuicao' => ['rotulo' => 'Sem atribuição', 'canais' => []],
];
$conhecidos = [];
foreach ($macro as $m) foreach ($m['canais'] as $canal) $conhecidos[$canal] = true;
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
  'canal_sessao' => ['total_sessoes' => $totalSessoes, 'linhas' => $canais],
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
