<?php
/* api/ads_publish.php — cria anúncio no Meta a partir do painel (Plan 018).
   GUARDRAILS (inegociáveis):
   - SEMPRE status=PAUSED em campaign/adset/ad. Nunca ACTIVE.
   - 'live' só executa as chamadas Graph se o body trouxer live=1 E houver token no servidor.
     Sem isso, faz DRY-RUN: devolve exatamente o plano que SERIA criado (nada é enviado).
   - Token só server-side (CFG META_ADS_TOKEN ou env ADS_ACCESS_TOKEN). Nunca exposto ao JS.
   - Objetivo v1 = OUTCOME_TRAFFIC (manda tráfego pro site). Vendas/ROAS exige pixel (fora do v1).
*/
require_once __DIR__ . '/../inc/bootstrap.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'anuncios')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$in = json_decode(file_get_contents('php://input'), true);
if (!is_array($in)) { http_response_code(400); exit('{"ok":false,"error":"payload inválido"}'); }
if (!csrf_check($in['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);

const GRAPH      = 'https://graph.facebook.com/v21.0';
const AD_ACCOUNT = 'act_911844302202037';   // Coletivo Emaús Campanha
const PAGE_ID    = '214011758651965';       // Página Coletivo Emaús

// --- normaliza entrada ---
$kind   = ($in['kind'] ?? '') === 'escalar' ? 'escalar' : 'novo';
$copy   = trim((string)($in['copy'] ?? ''));
$link   = filter_var($in['link'] ?? '', FILTER_VALIDATE_URL) ?: 'https://www.coletivoemaus.com';
$budget = min(1000, max(6, (float)($in['daily_budget'] ?? 30)));  // R$/dia (6–1000, teto de segurança)
$days   = min(90, max(1, (int)($in['days'] ?? 7)));              // 1–90 dias
$baseAd = preg_replace('/[^0-9]/', '', (string)($in['base_ad_id'] ?? ''));
$live   = !empty($in['live']);
$ts     = time();
$name   = 'Painel ' . date('Y-m-d H:i', $ts) . ' · ' . ($kind === 'escalar' ? 'escala' : 'novo vídeo');

// --- plano (o que SERÁ criado) — sempre PAUSED ---
$plan = [
  'conta'    => AD_ACCOUNT,
  'campaign' => ['name' => $name, 'objective' => 'OUTCOME_TRAFFIC', 'status' => 'PAUSED', 'special_ad_categories' => []],
  'adset'    => [
    'name' => $name, 'status' => 'PAUSED',
    'daily_budget' => (int) round($budget * 100),            // centavos
    'billing_event' => 'IMPRESSIONS', 'optimization_goal' => 'LINK_CLICKS',
    'bid_strategy' => 'LOWEST_COST_WITHOUT_CAP',
    'start_time' => date('c', $ts + 600), 'end_time' => date('c', $ts + $days * 86400),
    'targeting' => ['geo_locations' => ['countries' => ['BR']], 'age_min' => 18, 'age_max' => 45],
  ],
  'creative' => $kind === 'escalar'
    ? ['reusa_criativo_do_ad' => $baseAd ?: '(sem base_ad_id)']
    : ['object_story_spec' => ['page_id' => PAGE_ID, 'link_data' => [
        'link' => $link, 'message' => $copy,
        'call_to_action' => ['type' => 'SHOP_NOW', 'value' => ['link' => $link]]]]],
  'ad'       => ['name' => $name, 'status' => 'PAUSED'],
];

$token = $GLOBALS['CFG']['META_ADS_TOKEN'] ?? (getenv('ADS_ACCESS_TOKEN') ?: '');

// --- DRY-RUN (default): não toca no Meta ---
if (!$live) {
  echo json_encode(['ok' => true, 'live' => false,
    'message' => 'Simulação — isto SERIA criado (PAUSADO). Marque o confirm para publicar de verdade.',
    'plan' => $plan], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

// --- LIVE: exige token no servidor ---
if ($token === '') {
  echo json_encode(['ok' => false, 'error' => 'Token Meta não configurado no servidor. Defina META_ADS_TOKEN no painel-config.php para habilitar a publicação ao vivo.']);
  exit;
}

/** POST no Graph; retorna [ok, json]. */
function graph_post(string $path, array $fields, string $token): array {
  $fields['access_token'] = $token;
  $ch = curl_init(GRAPH . $path);
  curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POSTFIELDS => http_build_query($fields), CURLOPT_TIMEOUT => 30]);
  $raw = curl_exec($ch); $err = curl_error($ch); curl_close($ch);
  if ($raw === false) return [false, ['error' => ['message' => $err ?: 'curl falhou']]];
  $j = json_decode($raw, true);
  return [is_array($j) && empty($j['error']), is_array($j) ? $j : ['error' => ['message' => 'resposta não-JSON']]];
}
function graph_get(string $path, string $token): array {
  $ch = curl_init(GRAPH . $path . (strpos($path, '?') ? '&' : '?') . 'access_token=' . urlencode($token));
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30]);
  $raw = curl_exec($ch); curl_close($ch);
  $j = json_decode($raw, true);
  return [is_array($j) && empty($j['error']), is_array($j) ? $j : []];
}
function fail($j) { echo json_encode(['ok' => false, 'error' => ($j['error']['message'] ?? 'erro no Meta')], JSON_UNESCAPED_UNICODE); exit; }

// 1) campaign
[$ok, $j] = graph_post('/' . AD_ACCOUNT . '/campaigns', [
  'name' => $name, 'objective' => 'OUTCOME_TRAFFIC', 'status' => 'PAUSED',
  'special_ad_categories' => json_encode([])], $token);
if (!$ok) fail($j);
$campaign_id = $j['id'];

// 2) ad set
[$ok, $j] = graph_post('/' . AD_ACCOUNT . '/adsets', [
  'name' => $name, 'campaign_id' => $campaign_id, 'status' => 'PAUSED',
  'daily_budget' => (int) round($budget * 100), 'billing_event' => 'IMPRESSIONS',
  'optimization_goal' => 'LINK_CLICKS', 'bid_strategy' => 'LOWEST_COST_WITHOUT_CAP',
  'start_time' => date('c', $ts + 600), 'end_time' => date('c', $ts + $days * 86400),
  'targeting' => json_encode(['geo_locations' => ['countries' => ['BR']], 'age_min' => 18, 'age_max' => 45]),
], $token);
if (!$ok) fail($j);
$adset_id = $j['id'];

// 3) creative — escalar: reusa o criativo do vencedor; novo: link ad com o thumb/post
if ($kind === 'escalar' && $baseAd) {
  [$ok, $j] = graph_get('/' . $baseAd . '?fields=creative{id}', $token);
  $creative_id = $ok ? ($j['creative']['id'] ?? '') : '';
  if ($creative_id === '') fail(['error' => ['message' => 'não consegui ler o criativo do anúncio base']]);
} else {
  [$ok, $j] = graph_post('/' . AD_ACCOUNT . '/adcreatives', [
    'name' => $name,
    'object_story_spec' => json_encode(['page_id' => PAGE_ID, 'link_data' => [
      'link' => $link, 'message' => $copy,
      'call_to_action' => ['type' => 'SHOP_NOW', 'value' => ['link' => $link]]]]),
  ], $token);
  if (!$ok) fail($j);
  $creative_id = $j['id'];
}

// 4) ad (PAUSED)
[$ok, $j] = graph_post('/' . AD_ACCOUNT . '/ads', [
  'name' => $name, 'adset_id' => $adset_id, 'status' => 'PAUSED',
  'creative' => json_encode(['creative_id' => $creative_id]),
], $token);
if (!$ok) fail($j);

echo json_encode(['ok' => true, 'live' => true, 'status' => 'PAUSED',
  'campaign_id' => $campaign_id, 'adset_id' => $adset_id, 'ad_id' => $j['id'],
  'ads_manager_url' => 'https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=911844302202037',
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
