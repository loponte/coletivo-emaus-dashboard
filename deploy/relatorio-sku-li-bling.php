<?php
/* deploy/relatorio-sku-li-bling.php — Plano 295 (T4): relatório SOMENTE LEITURA das
   divergências de SKU entre a Loja Integrada (produtos, clientes.sqlite) e o espelho do
   Bling (bling_produtos, app.sqlite). Nenhuma chamada de rede — os dois bancos já
   existem localmente (o do Bling é sincronizado por cron/cutucada; o da LI, pelo
   webhook). CLI, roda no Mac ou onde tiver cópia dos dois .sqlite.

   Uso:
     php deploy/relatorio-sku-li-bling.php --app=/caminho/app.sqlite --clientes=/caminho/clientes.sqlite [--saida=DIR]

   Gera DIR/relatorio-sku-li-bling.md (Markdown) e DIR/relatorio-sku-li-bling.csv (uma
   linha por SKU divergente, com a categoria) — DIR default é o diretório atual. Imprime
   um resumo curto no stdout.

   Categorias:
     (a) só_na_li      — SKU ativo (ativo=1, removido=0) na LI, sem par no Bling.
     (b) só_no_bling   — SKU com situacao='A' no Bling, sem NENHUMA linha na LI.
     (c) divergente     — SKU nos dois bancos, mas nome OU preço diferentes.
     (d) contagem por grupo — resumo numérico das categorias acima + "igual" (SKU nos
         dois bancos, nome e preço batendo).

   O SKU é normalizado (trim + maiúsculo) antes de comparar — "  sku-01 " e "SKU-01" são
   o MESMO produto pros dois sistemas, só grafados diferente. */
declare(strict_types=1);

function arg(array $argv, string $nome, ?string $default = null): ?string {
  foreach ($argv as $a) {
    if (str_starts_with($a, "--$nome=")) return substr($a, strlen("--$nome="));
  }
  return $default;
}

function skuNormalizado(?string $s): string {
  return strtoupper(trim((string) $s));
}

/** Lê o `produtos` da LI (clientes.sqlite) — SKU normalizado => linha. SKU vazio, ou
    duplicado (mesmo SKU normalizado em duas linhas — não deveria acontecer, mas o banco
    é dado real), fica de fora do mapa: SKU vazio não identifica produto nenhum, e um
    duplicado silencioso mascararia o relatório escolhendo um dos dois sem avisar. */
function liProdutos(PDO $pdo): array {
  $out = []; $duplicados = [];
  $st = $pdo->query("SELECT sku, nome, ativo, removido, preco_venda FROM produtos WHERE sku IS NOT NULL AND trim(sku) <> ''");
  foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
    $sku = skuNormalizado($r['sku']);
    if (isset($out[$sku])) { $duplicados[$sku] = true; continue; }
    $out[$sku] = ['sku_original' => $r['sku'], 'nome' => (string) $r['nome'],
      'ativo' => (int) $r['ativo'] === 1, 'removido' => (int) $r['removido'] === 1,
      'preco' => $r['preco_venda'] === null ? null : (float) $r['preco_venda']];
  }
  foreach (array_keys($duplicados) as $sku) unset($out[$sku]);
  return ['produtos' => $out, 'duplicados' => array_keys($duplicados)];
}

/** Lê o `bling_produtos` do espelho (app.sqlite) — mesma forma da função acima. */
function blingProdutos(PDO $pdo): array {
  $out = []; $duplicados = [];
  $st = $pdo->query("SELECT codigo, nome, situacao, preco FROM bling_produtos WHERE codigo IS NOT NULL AND trim(codigo) <> ''");
  foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
    $sku = skuNormalizado($r['codigo']);
    if (isset($out[$sku])) { $duplicados[$sku] = true; continue; }
    $out[$sku] = ['sku_original' => $r['codigo'], 'nome' => (string) $r['nome'],
      'ativo' => (string) $r['situacao'] === 'A',
      'preco' => $r['preco'] === null ? null : (float) $r['preco']];
  }
  foreach (array_keys($duplicados) as $sku) unset($out[$sku]);
  return ['produtos' => $out, 'duplicados' => array_keys($duplicados)];
}

function nomeDivergente(string $a, string $b): bool {
  return strtolower(trim(preg_replace('/\s+/', ' ', $a) ?? '')) !== strtolower(trim(preg_replace('/\s+/', ' ', $b) ?? ''));
}
/** preço divergente com folga de 1 centavo — ponto flutuante nunca compara por ===. */
function precoDivergente(?float $a, ?float $b): bool {
  if ($a === null && $b === null) return false;
  if ($a === null || $b === null) return true;
  return abs($a - $b) >= 0.01;
}

/** Monta o relatório inteiro (as 4 categorias) a partir dos dois mapas já lidos —
    função PURA, sem tocar em banco: é o que o teste chama direto. */
function montarRelatorio(array $li, array $bling): array {
  $soLi = []; $soBling = []; $divergentes = []; $iguais = 0;

  foreach ($li as $sku => $p) {
    if (!$p['ativo'] || $p['removido']) continue;   // (a) só entra quem está ATIVO na LI
    if (!isset($bling[$sku])) { $soLi[] = ['sku' => $sku, 'sku_original' => $p['sku_original'], 'nome' => $p['nome']]; }
  }
  foreach ($bling as $sku => $p) {
    if (!$p['ativo']) continue;   // (b) só entra quem está situacao='A' no Bling
    if (!isset($li[$sku])) { $soBling[] = ['sku' => $sku, 'sku_original' => $p['sku_original'], 'nome' => $p['nome']]; }
  }
  foreach ($li as $sku => $pLi) {
    if (!isset($bling[$sku])) continue;
    $pBl = $bling[$sku];
    $difNome = nomeDivergente($pLi['nome'], $pBl['nome']);
    $difPreco = precoDivergente($pLi['preco'], $pBl['preco']);
    if ($difNome || $difPreco) {
      $divergentes[] = ['sku' => $sku, 'nome_li' => $pLi['nome'], 'nome_bling' => $pBl['nome'],
        'preco_li' => $pLi['preco'], 'preco_bling' => $pBl['preco'], 'nome_diverge' => $difNome, 'preco_diverge' => $difPreco];
    } else {
      $iguais++;
    }
  }
  usort($soLi, fn($a, $b) => $a['sku'] <=> $b['sku']);
  usort($soBling, fn($a, $b) => $a['sku'] <=> $b['sku']);
  usort($divergentes, fn($a, $b) => $a['sku'] <=> $b['sku']);

  return [
    'so_na_li' => $soLi,
    'so_no_bling' => $soBling,
    'divergentes' => $divergentes,
    'contagem' => [
      'li_total' => count($li), 'li_ativos' => count(array_filter($li, fn($p) => $p['ativo'] && !$p['removido'])),
      'bling_total' => count($bling), 'bling_ativos' => count(array_filter($bling, fn($p) => $p['ativo'])),
      'so_na_li' => count($soLi), 'so_no_bling' => count($soBling),
      'divergentes' => count($divergentes), 'iguais' => $iguais,
    ],
  ];
}

function markdown(array $r, array $dupLi, array $dupBling): string {
  $c = $r['contagem'];
  $md = "# Relatório SKU · Loja Integrada × Bling\n\n";
  $md .= "Gerado em " . date('c') . " · sem chamada de rede — leitura direta dos dois bancos.\n\n";
  $md .= "## (d) Contagem por grupo\n\n";
  $md .= "| Grupo | Quantidade |\n|---|---:|\n";
  $md .= "| SKU na LI (todos) | {$c['li_total']} |\n";
  $md .= "| SKU ativo na LI | {$c['li_ativos']} |\n";
  $md .= "| SKU no espelho do Bling (todos) | {$c['bling_total']} |\n";
  $md .= "| SKU ativo no Bling (situação A) | {$c['bling_ativos']} |\n";
  $md .= "| Só na LI (ativo, sem par no Bling) | {$c['so_na_li']} |\n";
  $md .= "| Só no Bling (ativo, sem par na LI) | {$c['so_no_bling']} |\n";
  $md .= "| Nos dois bancos, nome ou preço DIVERGENTES | {$c['divergentes']} |\n";
  $md .= "| Nos dois bancos, batendo | {$c['iguais']} |\n";
  if ($dupLi) $md .= "\n⚠️ SKU duplicado na LI (fora da conta acima, checar o banco): " . implode(', ', $dupLi) . "\n";
  if ($dupBling) $md .= "\n⚠️ SKU duplicado no Bling (fora da conta acima, checar o banco): " . implode(', ', $dupBling) . "\n";

  $md .= "\n## (a) SKU só na LI (ativo), sem par no Bling\n\n";
  $md .= $r['so_na_li'] ? "| SKU | Nome |\n|---|---|\n" . implode("\n", array_map(fn($p) => "| {$p['sku_original']} | {$p['nome']} |", $r['so_na_li'])) . "\n" : "Nenhum.\n";

  $md .= "\n## (b) SKU só no Bling (situação A), sem par na LI\n\n";
  $md .= $r['so_no_bling'] ? "| SKU | Nome |\n|---|---|\n" . implode("\n", array_map(fn($p) => "| {$p['sku_original']} | {$p['nome']} |", $r['so_no_bling'])) . "\n" : "Nenhum.\n";

  $md .= "\n## (c) Mesmo SKU, nome ou preço diferentes\n\n";
  if ($r['divergentes']) {
    $md .= "| SKU | Nome LI | Nome Bling | Preço LI | Preço Bling |\n|---|---|---|---:|---:|\n";
    foreach ($r['divergentes'] as $d) {
      $pl = $d['preco_li'] === null ? '—' : number_format($d['preco_li'], 2, ',', '.');
      $pb = $d['preco_bling'] === null ? '—' : number_format($d['preco_bling'], 2, ',', '.');
      $md .= "| {$d['sku']} | " . ($d['nome_diverge'] ? "**{$d['nome_li']}**" : $d['nome_li']) . ' | '
        . ($d['nome_diverge'] ? "**{$d['nome_bling']}**" : $d['nome_bling']) . " | "
        . ($d['preco_diverge'] ? "**$pl**" : $pl) . ' | ' . ($d['preco_diverge'] ? "**$pb**" : $pb) . " |\n";
    }
  } else {
    $md .= "Nenhum.\n";
  }
  return $md;
}

function csv(array $r): string {
  $linhas = ["categoria;sku;campo;valor_li;valor_bling"];
  $esc = fn($v) => '"' . str_replace('"', '""', (string) $v) . '"';
  foreach ($r['so_na_li'] as $p) $linhas[] = "so_na_li;{$esc($p['sku_original'])};nome;{$esc($p['nome'])};";
  foreach ($r['so_no_bling'] as $p) $linhas[] = "so_no_bling;{$esc($p['sku_original'])};nome;;{$esc($p['nome'])}";
  foreach ($r['divergentes'] as $d) {
    if ($d['nome_diverge']) $linhas[] = "divergente;{$esc($d['sku'])};nome;{$esc($d['nome_li'])};{$esc($d['nome_bling'])}";
    if ($d['preco_diverge']) $linhas[] = "divergente;{$esc($d['sku'])};preco;{$esc($d['preco_li'])};{$esc($d['preco_bling'])}";
  }
  return implode("\n", $linhas) . "\n";
}

// ---------------- CLI ----------------
if (defined('RELATORIO_SKU_SEM_CLI')) return;   // o teste faz require deste arquivo só pelas funções, sem rodar o bloco abaixo

$argv = $GLOBALS['argv'] ?? [];
$appPath = arg($argv, 'app');
$clientesPath = arg($argv, 'clientes');
$saida = rtrim((string) arg($argv, 'saida', '.'), '/');

if (!$appPath || !$clientesPath) {
  fwrite(STDERR, "Uso: php relatorio-sku-li-bling.php --app=app.sqlite --clientes=clientes.sqlite [--saida=DIR]\n");
  exit(1);
}
foreach (['app' => $appPath, 'clientes' => $clientesPath] as $nome => $caminho) {
  if (!is_file($caminho)) { fwrite(STDERR, "Banco --$nome não existe: $caminho\n"); exit(1); }
}

$pdoApp = new PDO('sqlite:' . $appPath, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$pdoClientes = new PDO('sqlite:' . $clientesPath, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);

$li = liProdutos($pdoClientes);
$bling = blingProdutos($pdoApp);
$relatorio = montarRelatorio($li['produtos'], $bling['produtos']);

if (!is_dir($saida)) @mkdir($saida, 0775, true);
$mdPath = "$saida/relatorio-sku-li-bling.md";
$csvPath = "$saida/relatorio-sku-li-bling.csv";
file_put_contents($mdPath, markdown($relatorio, $li['duplicados'], $bling['duplicados']));
file_put_contents($csvPath, csv($relatorio));

$c = $relatorio['contagem'];
echo "SKU ativo na LI: {$c['li_ativos']} · SKU ativo no Bling: {$c['bling_ativos']}\n";
echo "Só na LI: {$c['so_na_li']} · Só no Bling: {$c['so_no_bling']} · Divergentes: {$c['divergentes']} · Iguais: {$c['iguais']}\n";
if ($li['duplicados']) echo "⚠️ SKU duplicado na LI: " . implode(', ', $li['duplicados']) . "\n";
if ($bling['duplicados']) echo "⚠️ SKU duplicado no Bling: " . implode(', ', $bling['duplicados']) . "\n";
echo "Markdown: $mdPath\nCSV: $csvPath\n";
