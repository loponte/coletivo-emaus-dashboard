<?php
/* api/cupons.php — ranking de cupons e de influenciadores (Plano 070).
   SOMENTE LEITURA. Mesma guarda de papel e mesmo filtro "pago" de api/metas.php.

   FRONTEIRA DE DADOS: pedidos.cupom só é preenchido onde origem <> 'seed' (API/webhook).
   Os pedidos importados de planilha (origem='seed', 2021 → 2026-04-04) têm cupom NULL.
   O filtro é POR ORIGEM, NUNCA por data: há 559 pedidos com cupom em 2013-2020 (backfill
   do Plano 065) que um clamp de data jogaria fora. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
// Plano 159: Cupons é um bloco da página Metas; a permissão acompanha 'metas'.
// GESTAO_SUB['cupons'] tinha EXATAMENTE ['admin','analitico','loja'], e ACCESS['metas']
// tem os mesmos três — a troca é neutra em permissão.
if (!role_can($u['role'], 'metas')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

session_write_close();   // Plano 206: só leitura daqui pra baixo — ver a nota em api/clientes.php

$pdo = clientes_db();
if (!$pdo) { echo json_encode(['ok' => false, 'status' => 'awaiting', 'error' => 'banco de clientes ainda não publicado']); exit; }

$PAGA = PEDIDO_PAGO_SQL;   // fonte única: inc/clientes_db.php (era esta string copiada aqui)

// não-numérico (o voucher do Fidelizar Mais é 100% dígito) — roda no valor TRIMADO
$NAO_NUM = "NOT (trim(cupom) GLOB '[0-9]*' AND NOT trim(cupom) GLOB '*[^0-9]*')";

// Plano 119: janelas 7/30/90/tudo + intervalo personalizado (?de=&ate=).
// O intervalo tem precedência sobre ?janela= quando as DUAS datas são válidas.
/** valida YYYY-MM-DD; devolve null se inválida */
function cup_dia(?string $s): ?string {
  $s = trim((string)$s);
  if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $s, $m)) return null;
  if (!checkdate((int)$m[2], (int)$m[3], (int)$m[1])) return null;
  return $s;
}

$cDe  = cup_dia($_GET['de']  ?? null);
$cAte = cup_dia($_GET['ate'] ?? null);

if ($cDe !== null && $cAte !== null) {
  if ($cDe > $cAte) { $tmp = $cDe; $cDe = $cAte; $cAte = $tmp; }   // usuário inverteu — conserta
  $jan = 'custom';
  $de  = $cDe;
  $ate = $cAte;
} else {
  $jan = $_GET['janela'] ?? '30';
  // '14' entrou no plano 155: o seletor único do painel oferece 7/14/30 em todas
  // as telas, e sem este valor a janela de 14 dias caía SILENCIOSAMENTE em 30 —
  // a tela diria "14 dias" mostrando 30. O cálculo abaixo já é genérico em $jan.
  if (!in_array($jan, ['7', '14', '30', '90', 'tudo'], true)) $jan = '30';
  // -3 hours: date('now') do SQLite é UTC; o painel é America/Sao_Paulo.
  $de = ($jan === 'tudo')
    ? '2000-01-01'
    : $pdo->query("SELECT date('now','-3 hours','-" . (int)$jan . " days') AS d")->fetch()['d'];
  $ate = null;   // sem limite superior nas janelas relativas (comportamento atual)
}

$st = $pdo->prepare("
  SELECT upper(trim(cupom)) AS codigo,
         SUM(CASE WHEN $PAGA THEN 1 ELSE 0 END)                AS usos,
         SUM(CASE WHEN $PAGA THEN valor_total    ELSE 0 END)   AS receita,
         SUM(CASE WHEN $PAGA THEN valor_desconto ELSE 0 END)   AS desconto,
         SUM(CASE WHEN cancelado = 1 THEN 1 ELSE 0 END)        AS cancelados,
         MAX(substr(data_criacao,1,10))                        AS ultimo_uso
  FROM pedidos
  WHERE origem <> 'seed'
    AND cupom IS NOT NULL AND trim(cupom) <> ''
    AND $NAO_NUM
    AND upper(trim(cupom)) NOT LIKE '%VALEPRESENTE%'
    AND data_criacao >= :de
    AND (:ate IS NULL OR substr(data_criacao,1,10) <= :ate)
  GROUP BY codigo
  HAVING usos > 0 OR cancelados > 0
  ORDER BY usos DESC, receita DESC
");
$st->execute([':de' => $de, ':ate' => $ate]);

$agg = [];
foreach ($st as $r) {
  $usos = (int)$r['usos'];
  $agg[$r['codigo']] = [
    'codigo'     => $r['codigo'],
    'usos'       => $usos,
    'receita'    => (float)$r['receita'],
    'desconto'   => (float)$r['desconto'],
    'ticket'     => $usos > 0 ? (float)$r['receita'] / $usos : 0.0,   // nunca /0
    'cancelados' => (int)$r['cancelados'],
    'ultimo_uso' => $r['ultimo_uso'],
  ];
}

// --- catálogo da LI (web/data/cupons.json). Ausente => catálogo vazio, NÃO erro. ---
$base = $GLOBALS['CFG']['DATA_DIR'] ?? '';
if ($base === '' || !is_dir($base)) $base = dirname(__DIR__) . '/data';
$cat = @json_decode((string)@file_get_contents(rtrim($base, '/') . '/cupons.json'), true);
$catalogo_em = $cat['generated_at'] ?? null;
$CAT = [];
foreach (($cat['cupons'] ?? []) as $c) { $CAT[strtoupper($c['codigo'])] = $c; }

// --- registro curado (web/inc/influenciadores.json). Ausente => rank vazio. ---
$reg = @json_decode((string)@file_get_contents(__DIR__ . '/../inc/influenciadores.json'), true);
$INFLU = $reg['influenciadores'] ?? [];

$cod2pessoa = [];
foreach ($INFLU as $p) {
  foreach (($p['cupons'] ?? []) as $cod) { $cod2pessoa[strtoupper($cod)] = $p['nome']; }
}

$hoje = gmdate('Y-m-d');
$vencido = function (?string $v) use ($hoje) { return $v && substr($v, 0, 10) < $hoje; };
$travando = function (array $c) { return !empty($c['ativo']) && (int)($c['restante'] ?? 0) <= 5; };
// A LI tem dois campos de limite bem diferentes: 'restante' (= quantidade) é o saldo
// TOTAL de usos que sobram no cupom inteiro; 'por_cliente' (= quantidade_por_cliente) é
// quantas vezes CADA cliente pode usá-lo. Cadastro correto: total alto, por_cliente=1
// (ex. RAPHA10: 99/1). Cadastro invertido: total baixíssimo e por_cliente MAIOR que o
// total (ex. IGOR10: 1/100) — incoerente, o cupom acaba antes de 1 cliente esgotar a
// cota dele. 'usada == 0' exclui cupom antigo em esgotamento natural (não é inversão,
// é fim de saldo: MURILO10 tem 3/10 mas já usou 17 vezes).
$invertido = function (array $c) { return (int)($c['usos_li'] ?? 0) === 0 && (int)($c['por_cliente'] ?? 0) > (int)($c['restante'] ?? 0); };

// --- alertas: só de cupom de influenciador que está no catálogo e ativo.
// 'invertido' tem prioridade sobre 'teto' — um cupom com cadastro trocado não deve
// também gerar alerta de teto (seria o mesmo problema contado duas vezes). ---
$alertas = [];
foreach ($cod2pessoa as $cod => $pessoa) {
  $c = $CAT[$cod] ?? null;
  if (!$c || empty($c['ativo'])) continue;
  if ($invertido($c)) {
    $alertas[] = ['tipo' => 'invertido', 'codigo' => $cod, 'influenciador' => $pessoa,
                   'quantidade' => (int)($c['restante'] ?? 0), 'por_cliente' => (int)($c['por_cliente'] ?? 0)];
  } elseif ($travando($c)) {
    $alertas[] = ['tipo' => 'teto', 'codigo' => $cod, 'influenciador' => $pessoa, 'restante' => (int)$c['restante']];
  } elseif ($vencido($c['validade'] ?? null)) {
    $alertas[] = ['tipo' => 'vencido', 'codigo' => $cod, 'influenciador' => $pessoa, 'validade' => $c['validade']];
  }
}

// --- rank por PESSOA (soma os cupons dela). Pessoa com 0 usos APARECE. ---
$rank = [];
foreach ($INFLU as $p) {
  $row = ['nome' => $p['nome'], 'instagram' => $p['instagram'] ?? '',
          'confirmar' => !empty($p['confirmar']),
          'usos' => 0, 'receita' => 0.0, 'desconto' => 0.0, 'ticket' => 0.0,
          'cancelados' => 0, 'cupons' => []];
  foreach (($p['cupons'] ?? []) as $cod) {
    $cod = strtoupper($cod);
    $a = $agg[$cod] ?? ['usos' => 0, 'receita' => 0.0, 'desconto' => 0.0, 'cancelados' => 0];
    $c = $CAT[$cod] ?? [];
    $row['usos']       += (int)$a['usos'];
    $row['receita']    += (float)$a['receita'];
    $row['desconto']   += (float)$a['desconto'];
    $row['cancelados'] += (int)$a['cancelados'];
    $row['cupons'][] = [
      'codigo'   => $cod,
      'usos'     => (int)$a['usos'],
      'receita'  => (float)$a['receita'],
      'ativo'    => !empty($c['ativo']),
      'restante' => isset($c['restante']) ? (int)$c['restante'] : null,
      'alerta'   => $c ? $travando($c) : false,
    ];
  }
  $row['ticket'] = $row['usos'] > 0 ? $row['receita'] / $row['usos'] : 0.0;
  $rank[] = $row;
}
usort($rank, fn($a, $b) => [$b['receita'], $b['usos']] <=> [$a['receita'], $a['usos']]);

// --- ranking geral: tudo que teve uso na janela, com o estado do catálogo ---
$cupons = [];
foreach ($agg as $cod => $a) {
  $c = $CAT[$cod] ?? [];
  $cupons[] = $a + [
    'ativo'         => !empty($c['ativo']),
    'validade'      => $c['validade'] ?? null,
    'restante'      => isset($c['restante']) ? (int)$c['restante'] : null,
    'usos_li'       => isset($c['usos_li']) ? (int)$c['usos_li'] : null,
    'valor'         => $c['valor'] ?? null,
    'tipo'          => $c['tipo'] ?? null,
    'is_influencer' => isset($cod2pessoa[$cod]),
  ];
}

/* Data do primeiro pedido COM cupom (plano 155). O botão "Tudo" saiu do seletor
   por decisão do operador; sem esta data, "ver desde o começo" viraria adivinhar
   em que ano a série começa. Mesmo filtro do bloco principal, só o MIN. */
$primeiroUso = $pdo->query("
  SELECT MIN(substr(data_criacao,1,10)) FROM pedidos
   WHERE origem <> 'seed' AND cupom IS NOT NULL AND trim(cupom) <> '' AND $NAO_NUM
")->fetchColumn() ?: null;

json_out([
  'ok'                   => true,
  'janela'               => $jan,
  'de'                   => $de,
  'ate'                  => $ate,
  'primeiro_uso'         => $primeiroUso,
  'catalogo_em'          => $catalogo_em,     // null se cupons.json ausente
  'alertas'              => $alertas,
  'rank_influenciadores' => $rank,
  'cupons'               => $cupons,
  'gerado_em'            => gmdate('c'),
]);
