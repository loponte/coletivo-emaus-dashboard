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
     (a) só_na_li      — SKU "ativo de verdade" na LI (ver liProdutos()), sem par no Bling.
                         Dividida em "com estoque > 0" (acionável) e o resto.
     (b) só_no_bling   — SKU com situacao='A' no Bling, sem NENHUMA linha na LI.
     (c) divergente     — SKU nos dois bancos, mas nome OU preço diferentes. Preço só
                         entra em jogo pra VARIAÇÃO/produto simples — nunca pro PAI (ver
                         abaixo). Ordenada pela MAIOR diferença de preço primeiro.
     (d) contagem por grupo — resumo numérico das categorias acima + "igual".

   Correção do Planejador (rodou com dado REAL de produção, 24/09/2026 — a 1ª versão
   deste script dava RUÍDO, não sinal: 7.274 "só na LI", 1.939 divergentes, só 12
   batendo): a tabela `produtos` da LI tem 3 armadilhas que a 1ª versão não tratava —
     1. A VARIAÇÃO (pai_id NOT NULL) tem `nome` literal "(sem nome)" — o nome de
        verdade é o do PAI. O Bling nomeia a variação "NOME DO PAI Tamanho:X". Por isso
        liProdutos() usa o nome do PAI pra variação, e blingNome() tira o sufixo
        " Tamanho:X" antes de comparar.
     2. O PAI tem `preco_venda` 0,00 (é só um container, não se vende sozinho) — preço
        NUNCA entra na comparação quando a linha da LI é um PAI (tem filhos).
     3. A variação pode vir `ativo=1` mesmo com o PAI `ativo=0`/`removido=1` (produto
        real: 22EXRHGSD pai inativo, 22EXRHGSD-g "ativo") — "ativo de verdade" pra
        variação exige ativo=1 E removido=0 NELA MESMA e NO PAI.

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

/** O Bling nomeia a variação "NOME DO PRODUTO Tamanho:X" — tira o sufixo pra comparar
    com o nome BASE (o da LI, que não tem tamanho embutido depois da correção 1). Sem o
    sufixo (produto simples/pai), é um no-op. */
function blingNomeBase(string $nome): string {
  return (string) preg_replace('/\s+Tamanho:\S+\s*$/iu', '', $nome);
}

/** Lê o `produtos` da LI (clientes.sqlite) — SKU normalizado => linha "efetiva":
      - `nome`: o do PAI quando a linha é VARIAÇÃO (o nome da própria variação é lixo,
        "(sem nome)" — correção 1);
      - `ativo`: ativo=1 E removido=0 NA LINHA e, se for variação, TAMBÉM no pai
        (correção 3) — "ativo de verdade", não o que a coluna sozinha diz;
      - `compara_preco`: false quando a linha É um pai (tem filhos) — preço de pai é
        sempre 0,00, comparar geraria falso positivo (correção 2);
      - `preco`/`estoque`: os da PRÓPRIA linha (nunca do pai).
    SKU vazio, ou duplicado (mesmo SKU normalizado em duas linhas — não deveria
    acontecer, mas o banco é dado real), fica de fora do mapa. */
function liProdutos(PDO $pdo): array {
  $rows = $pdo->query("SELECT id, pai_id, nome, sku, ativo, removido, preco_venda, estoque_quantidade FROM produtos")->fetchAll(PDO::FETCH_ASSOC);
  $porId = [];
  foreach ($rows as $r) $porId[(int) $r['id']] = $r;
  $temFilho = [];   // id do pai => tem pelo menos 1 filho
  foreach ($rows as $r) if ($r['pai_id'] !== null) $temFilho[(int) $r['pai_id']] = true;

  $out = []; $duplicados = [];
  foreach ($rows as $r) {
    $sku = skuNormalizado($r['sku'] ?? null);
    if ($sku === '') continue;
    $ehVariacao = $r['pai_id'] !== null;
    $pai = $ehVariacao ? ($porId[(int) $r['pai_id']] ?? null) : null;
    $ehPai = isset($temFilho[(int) $r['id']]);

    $nome = ($ehVariacao && $pai) ? (string) $pai['nome'] : (string) $r['nome'];
    $ativo = ((int) $r['ativo'] === 1) && ((int) $r['removido'] === 0);
    if ($ehVariacao && $pai) $ativo = $ativo && ((int) $pai['ativo'] === 1) && ((int) $pai['removido'] === 0);

    if (isset($out[$sku])) { $duplicados[$sku] = true; continue; }
    $out[$sku] = [
      'sku_original' => $r['sku'], 'nome' => $nome, 'ativo' => $ativo,
      'preco' => $r['preco_venda'] === null ? null : (float) $r['preco_venda'],
      'compara_preco' => !$ehPai,
      'estoque' => $r['estoque_quantidade'] === null ? null : (float) $r['estoque_quantidade'],
    ];
  }
  foreach (array_keys($duplicados) as $sku) unset($out[$sku]);
  return ['produtos' => $out, 'duplicados' => array_keys($duplicados)];
}

/** Lê o `bling_produtos` do espelho (app.sqlite) — mesma forma da função acima. `nome`
    sai CRU (com o "Tamanho:X" se a linha for variação); quem compara tira o sufixo
    (blingNomeBase()) — guardar cru aqui deixa o nome original disponível pro relatório
    imprimir como o Bling realmente chama o produto. */
function blingProdutos(PDO $pdo): array {
  $out = []; $duplicados = [];
  $st = $pdo->query("SELECT codigo, nome, situacao, preco, estoque FROM bling_produtos WHERE codigo IS NOT NULL AND trim(codigo) <> ''");
  foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
    $sku = skuNormalizado($r['codigo']);
    if (isset($out[$sku])) { $duplicados[$sku] = true; continue; }
    $out[$sku] = ['sku_original' => $r['codigo'], 'nome' => (string) $r['nome'],
      'ativo' => (string) $r['situacao'] === 'A',
      'preco' => $r['preco'] === null ? null : (float) $r['preco'],
      'estoque' => $r['estoque'] === null ? null : (float) $r['estoque']];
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

/** Monta o relatório inteiro (as 4 categorias) a partir dos dois mapas já lidos (já
    "efetivos" — liProdutos()/blingProdutos() acima) — função PURA, sem tocar em banco:
    é o que o teste chama direto. */
function montarRelatorio(array $li, array $bling): array {
  $soLi = []; $soBling = []; $divergentes = []; $iguais = 0;

  foreach ($li as $sku => $p) {
    if (!$p['ativo']) continue;   // (a) só entra quem está ATIVO "de verdade" (correção 3)
    if (!isset($bling[$sku])) $soLi[] = ['sku' => $sku, 'sku_original' => $p['sku_original'], 'nome' => $p['nome'], 'estoque' => $p['estoque']];
  }
  foreach ($bling as $sku => $p) {
    if (!$p['ativo']) continue;   // (b) só entra quem está situacao='A' no Bling
    if (!isset($li[$sku])) $soBling[] = ['sku' => $sku, 'sku_original' => $p['sku_original'], 'nome' => $p['nome'], 'estoque' => $p['estoque']];
  }
  foreach ($li as $sku => $pLi) {
    if (!isset($bling[$sku])) continue;
    $pBl = $bling[$sku];
    $difNome = nomeDivergente($pLi['nome'], blingNomeBase($pBl['nome']));
    // (correção 2) preço de PAI nunca compara — compara_preco vem de liProdutos()
    $difPreco = $pLi['compara_preco'] ? precoDivergente($pLi['preco'], $pBl['preco']) : false;
    if ($difNome || $difPreco) {
      $diffPrecoAbs = ($pLi['preco'] !== null && $pBl['preco'] !== null) ? abs($pLi['preco'] - $pBl['preco']) : 0.0;
      $divergentes[] = ['sku' => $sku, 'nome_li' => $pLi['nome'], 'nome_bling' => $pBl['nome'],
        'preco_li' => $pLi['preco'], 'preco_bling' => $pBl['preco'], 'nome_diverge' => $difNome, 'preco_diverge' => $difPreco,
        'estoque_li' => $pLi['estoque'], 'estoque_bling' => $pBl['estoque'], 'diff_preco' => $diffPrecoAbs];
    } else {
      $iguais++;
    }
  }
  // (a) separa quem TEM estoque > 0 (acionável — vale corrigir logo) do resto.
  $soLiComEstoque = array_values(array_filter($soLi, fn($p) => ($p['estoque'] ?? 0) > 0));
  $soLiSemEstoque = array_values(array_filter($soLi, fn($p) => !(($p['estoque'] ?? 0) > 0)));
  usort($soLiComEstoque, fn($a, $b) => $b['estoque'] <=> $a['estoque']);   // maior estoque primeiro
  usort($soLiSemEstoque, fn($a, $b) => $a['sku'] <=> $b['sku']);
  usort($soBling, fn($a, $b) => $a['sku'] <=> $b['sku']);
  // (c) maior diferença de preço primeiro — é o que mais custa dinheiro corrigir.
  usort($divergentes, fn($a, $b) => ($b['diff_preco'] <=> $a['diff_preco']) ?: ($a['sku'] <=> $b['sku']));

  return [
    'so_na_li_com_estoque' => $soLiComEstoque,
    'so_na_li_sem_estoque' => $soLiSemEstoque,
    'so_no_bling' => $soBling,
    'divergentes' => $divergentes,
    'contagem' => [
      'li_total' => count($li), 'li_ativos' => count(array_filter($li, fn($p) => $p['ativo'])),
      'bling_total' => count($bling), 'bling_ativos' => count(array_filter($bling, fn($p) => $p['ativo'])),
      'so_na_li' => count($soLiComEstoque) + count($soLiSemEstoque), 'so_na_li_acionavel' => count($soLiComEstoque),
      'so_no_bling' => count($soBling), 'divergentes' => count($divergentes), 'iguais' => $iguais,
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
  $md .= "| SKU ativo \"de verdade\" na LI (ver correção 3) | {$c['li_ativos']} |\n";
  $md .= "| SKU no espelho do Bling (todos) | {$c['bling_total']} |\n";
  $md .= "| SKU ativo no Bling (situação A) | {$c['bling_ativos']} |\n";
  $md .= "| Só na LI, sem par no Bling | {$c['so_na_li']} |\n";
  $md .= "| … dos quais, COM estoque > 0 (acionável) | {$c['so_na_li_acionavel']} |\n";
  $md .= "| Só no Bling (ativo, sem par na LI) | {$c['so_no_bling']} |\n";
  $md .= "| Nos dois bancos, nome ou preço DIVERGENTES | {$c['divergentes']} |\n";
  $md .= "| Nos dois bancos, batendo | {$c['iguais']} |\n";
  if ($dupLi) $md .= "\n⚠️ SKU duplicado na LI (fora da conta acima, checar o banco): " . implode(', ', $dupLi) . "\n";
  if ($dupBling) $md .= "\n⚠️ SKU duplicado no Bling (fora da conta acima, checar o banco): " . implode(', ', $dupBling) . "\n";

  $tabelaEstoque = fn(array $lista) => $lista
    ? "| SKU | Nome | Estoque LI |\n|---|---|---:|\n" . implode("\n", array_map(fn($p) => "| {$p['sku_original']} | {$p['nome']} | " . ($p['estoque'] ?? '—') . " |", $lista)) . "\n"
    : "Nenhum.\n";
  $md .= "\n## (a) SKU só na LI, sem par no Bling — COM estoque (acionável)\n\n" . $tabelaEstoque($r['so_na_li_com_estoque']);
  $md .= "\n## (a) SKU só na LI, sem par no Bling — sem estoque\n\n" . $tabelaEstoque($r['so_na_li_sem_estoque']);

  $md .= "\n## (b) SKU só no Bling (situação A), sem par na LI\n\n";
  $md .= $r['so_no_bling'] ? "| SKU | Nome | Estoque Bling |\n|---|---|---:|\n" . implode("\n", array_map(fn($p) => "| {$p['sku_original']} | {$p['nome']} | " . ($p['estoque'] ?? '—') . " |", $r['so_no_bling'])) . "\n" : "Nenhum.\n";

  $md .= "\n## (c) Mesmo SKU, nome ou preço diferentes (maior diferença de preço primeiro)\n\n";
  if ($r['divergentes']) {
    $md .= "| SKU | Nome LI | Nome Bling | Preço LI | Preço Bling | Estoque LI | Estoque Bling |\n|---|---|---|---:|---:|---:|---:|\n";
    foreach ($r['divergentes'] as $d) {
      $pl = $d['preco_li'] === null ? '—' : number_format($d['preco_li'], 2, ',', '.');
      $pb = $d['preco_bling'] === null ? '—' : number_format($d['preco_bling'], 2, ',', '.');
      $md .= "| {$d['sku']} | " . ($d['nome_diverge'] ? "**{$d['nome_li']}**" : $d['nome_li']) . ' | '
        . ($d['nome_diverge'] ? "**{$d['nome_bling']}**" : $d['nome_bling']) . " | "
        . ($d['preco_diverge'] ? "**$pl**" : $pl) . ' | ' . ($d['preco_diverge'] ? "**$pb**" : $pb) . ' | '
        . ($d['estoque_li'] ?? '—') . ' | ' . ($d['estoque_bling'] ?? '—') . " |\n";
    }
  } else {
    $md .= "Nenhum.\n";
  }
  return $md;
}

function csv(array $r): string {
  $linhas = ["categoria;sku;campo;valor_li;valor_bling"];
  $esc = fn($v) => '"' . str_replace('"', '""', (string) $v) . '"';
  foreach ($r['so_na_li_com_estoque'] as $p) $linhas[] = "so_na_li_com_estoque;{$esc($p['sku_original'])};nome;{$esc($p['nome'])};";
  foreach ($r['so_na_li_sem_estoque'] as $p) $linhas[] = "so_na_li_sem_estoque;{$esc($p['sku_original'])};nome;{$esc($p['nome'])};";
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
echo "Só na LI: {$c['so_na_li']} (acionável, com estoque: {$c['so_na_li_acionavel']}) · Só no Bling: {$c['so_no_bling']} · Divergentes: {$c['divergentes']} · Iguais: {$c['iguais']}\n";
if ($li['duplicados']) echo "⚠️ SKU duplicado na LI: " . implode(', ', $li['duplicados']) . "\n";
if ($bling['duplicados']) echo "⚠️ SKU duplicado no Bling: " . implode(', ', $bling['duplicados']) . "\n";
echo "Markdown: $mdPath\nCSV: $csvPath\n";
