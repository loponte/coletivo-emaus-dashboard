<?php
/* inc/produtos_lista.php — Plano 304 (Parte A): tabela de Produtos com TODOS os produtos,
   servida 100% pelos dois espelhos SQLite locais (bling_produtos + clientes.sqlite.produtos),
   sem NENHUMA chamada à LI/Bling. SOMENTE LEITURA — função pura, o teste chama direto.

   Uma linha por produto-pai. A base é a UNIÃO de:
     · raízes do Bling (bling_produtos, id_pai IS NULL, situacao <> 'E') — sempre viram
       linha, com as variações agregadas (estoque somado, faixa de preço, contagem);
     · pais da LI (clientes.sqlite.produtos) que NÃO têm NENHUM par no Bling — mesmo
       critério de "produto de verdade" do Plano 302 (produto_nome_parece_principal() e
       _pa_parece_variacao_solta(), ambos já em inc/produtos_alinhamento.php — reaproveitados
       aqui via require, em vez de duplicados).
   Um pai da LI que TEM pelo menos 1 tamanho alinhado no Bling NÃO vira uma linha própria —
   já está representado pela raiz do Bling correspondente (alinhamento 'ok'/'parcial'). Só
   quem tem ZERO par no Bling vira linha 'so_li'.

   alinhamento por linha:
     · 'ok'       — Bling-origem, TODAS as variações (ou o produto simples) batem na LI;
     · 'parcial'  — Bling-origem, ALGUMAS variações batem, outras não;
     · 'so_bling' — Bling-origem, NENHUMA variação bate na LI;
     · 'so_li'    — LI-origem, sem par nenhum no Bling.

   preco_min/preco_max: Bling-origem usa bling_produtos.preco das variações (ou da raiz, se
   simples); so_li usa clientes.sqlite.produtos.preco_cheio dos filhos (ou do próprio
   registro, se simples) — mesma ideia de "faixa" do Plano 300, calculada aqui (server-side,
   pra permitir `ordem=preco`) em vez de no front.

   `ativo` (LI; na falta, a situação do Bling): pra uma linha de origem Bling, olha o
   `ativo` do PAI na LI de qualquer sku da raiz/variações que bata (nunca o `ativo` de um
   tamanho isolado); sem nenhum match (so_bling), cai em situacao==='A' do Bling.

   `recente` (ordem "mais recentes primeiro") NÃO é o id bruto: id da LI (~15 mi) e id do
   Bling (~16 bi) têm escalas diferentes, e com o id bruto toda linha só-LI caía no fim.
   É o PERCENTIL do id dentro do próprio sistema (posição entre os ids daquele sistema /
   total, calculado uma vez por chamada); linha com os dois ids fica com o maior. `novidade`
   é a posição nessa ordem entre TODOS os produtos (1 = o mais novo), para a coluna da tela.

   filtro=ativos é a vista padrão e continua sendo a do Plano 302 (decisão de 28/09): ativo
   E alinhado ('ok'/'parcial'). O ativo só-LI/só-Bling sai daqui e aparece em Desalinhados;
   `contagens` (por chip, depois da busca) traz quantos são — `ativos_fora` — para o aviso.

   Requer inc/produtos_alinhamento.php já incluído (produto_nome_parece_principal() mora em
   inc/util.php, _pa_parece_variacao_solta() mora em inc/produtos_alinhamento.php). */
declare(strict_types=1);

const PRODUTOS_LISTA_POR_PAGINA_PADRAO = 50;
const PRODUTOS_LISTA_POR_PAGINA_MAX = 200;
const PRODUTOS_LISTA_ORDENS = ['nome', 'estoque', 'preco', 'ativo'];   // 'recente' é o padrão, fora da lista
const PRODUTOS_LISTA_FILTROS = ['ativos', 'inativos', 'sem_estoque', 'desalinhados'];   // 'todos' é o padrão

function _pl_normaliza(string $s): string { return strtoupper(trim($s)); }

/** id -> percentil (0,1] do id entre todos os ids do MESMO sistema (1.0 = o mais novo). */
function _pl_percentis(array $ids): array {
  $ids = array_values(array_unique($ids));
  sort($ids, SORT_NUMERIC);
  $n = count($ids);
  $out = [];
  foreach ($ids as $i => $id) $out[$id] = ($i + 1) / $n;
  return $out;
}

/** [min,max] ignorando null; [null,null] se não sobrar nenhum valor. */
function _pl_faixa(array $valores): array {
  $vals = array_values(array_filter($valores, fn($v) => $v !== null));
  if (!$vals) return [null, null];
  return [min($vals), max($vals)];
}

function produtos_lista_montar(PDO $app, PDO $cdb, array $opcoes = []): array {
  $q = _pl_normaliza((string) ($opcoes['q'] ?? ''));
  $filtro = (string) ($opcoes['filtro'] ?? 'todos');
  $ordem = (string) ($opcoes['ordem'] ?? 'recente');
  $dir = strtolower((string) ($opcoes['dir'] ?? ($ordem === 'recente' ? 'desc' : 'asc')));
  if (!in_array($dir, ['asc', 'desc'], true)) $dir = 'asc';
  $pagina = max(1, (int) ($opcoes['pagina'] ?? 1));
  $porPagina = (int) ($opcoes['por_pagina'] ?? PRODUTOS_LISTA_POR_PAGINA_PADRAO);
  if ($porPagina <= 0) $porPagina = PRODUTOS_LISTA_POR_PAGINA_PADRAO;
  $porPagina = min($porPagina, PRODUTOS_LISTA_POR_PAGINA_MAX);

  // ---------------- Bling (app.sqlite.bling_produtos) ----------------
  $blingRaizes = [];         // id -> row
  $blingFilhosPorRaiz = [];  // id_pai -> [row, ...]
  $blingCodigos = [];        // sku maiúsculo -> true (RAÍZES e FILHOS, situacao <> 'E')
  foreach ($app->query("SELECT id, id_pai, codigo, nome, preco, estoque, situacao, imagem
                         FROM bling_produtos WHERE situacao <> 'E'") as $r) {
    $codigo = trim((string) ($r['codigo'] ?? ''));
    if ($codigo !== '') $blingCodigos[_pl_normaliza($codigo)] = true;
    if ($r['id_pai'] === null) $blingRaizes[(int) $r['id']] = $r;
    else $blingFilhosPorRaiz[(int) $r['id_pai']][] = $r;
  }

  // ---------------- LI (clientes.sqlite.produtos) ----------------
  $liRows = $cdb->query("SELECT id, pai_id, nome, sku, ativo, preco_cheio, imagem
                          FROM produtos WHERE removido = 0 AND sku IS NOT NULL AND trim(sku) <> ''")->fetchAll();

  $skusVivos = [];             // sku maiúsculo -> true, toda linha viva da LI
  $temFilhos = [];             // pai_id -> true
  $ativoPorId = [];            // id -> bool
  $liFilhosPorPai = [];        // pai_id -> [row, ...]
  $liPorId = [];                // id -> row
  $liSkuUpperToPaiAtivo = [];  // sku maiúsculo -> bool (ativo do PAI, ou do próprio se standalone)
  $liSkuUpperToPaiId = [];     // sku maiúsculo -> id do PAI (ou o próprio, se standalone)
  $liIdsPai = [];              // ids de pai/standalone da LI — a população do percentil LI
  foreach ($liRows as $r) {
    $sku = _pl_normaliza((string) $r['sku']);
    $skusVivos[$sku] = true;
    $id = (int) $r['id'];
    $liPorId[$id] = $r;
    $ativoPorId[$id] = (bool) $r['ativo'];
    if ($r['pai_id'] !== null) { $temFilhos[(int) $r['pai_id']] = true; $liFilhosPorPai[(int) $r['pai_id']][] = $r; }
  }
  foreach ($liRows as $r) {
    $sku = _pl_normaliza((string) $r['sku']);
    $paiId = $r['pai_id'] !== null ? (int) $r['pai_id'] : (int) $r['id'];
    $liSkuUpperToPaiAtivo[$sku] = $ativoPorId[$paiId] ?? (bool) $r['ativo'];
    $liSkuUpperToPaiId[$sku] = $paiId;
    if ($r['pai_id'] === null) $liIdsPai[] = (int) $r['id'];
  }
  $pctLi = _pl_percentis($liIdsPai);
  $pctBling = _pl_percentis(array_keys($blingRaizes));

  // grupos LI, MESMA regra do Plano 302 (inc/produtos_alinhamento.php) — usada aqui só pra
  // decidir quem é 'so_li' (alinhados=0) vs quem já está representado por uma raiz do
  // Bling (alinhados>0, não vira linha própria aqui). Reaproveita produto_nome_parece_
  // principal() (inc/util.php) e _pa_parece_variacao_solta() (inc/produtos_alinhamento.php)
  // pra nunca deixar uma variação solta (pai_id NULL, sem filhos, sufixo de tamanho cuja
  // base existe) virar "produto" com o próprio id.
  $grupos = [];   // id (pai OU standalone) -> ['total'=>n,'alinhados'=>n]
  foreach ($liRows as $r) {
    $id = (int) $r['id'];
    $paiId = $r['pai_id'] !== null ? (int) $r['pai_id'] : null;
    $sku = _pl_normaliza((string) $r['sku']);
    $alinhado = isset($blingCodigos[$sku]);
    if ($paiId !== null) {
      if (!isset($grupos[$paiId])) $grupos[$paiId] = ['total' => 0, 'alinhados' => 0];
      $grupos[$paiId]['total']++;
      if ($alinhado) $grupos[$paiId]['alinhados']++;
      continue;
    }
    if (isset($temFilhos[$id])) continue;   // raiz-container: ela mesma não é um "tamanho"
    if (!produto_nome_parece_principal($r['nome'] ?? null)) continue;
    if (_pa_parece_variacao_solta($sku, $skusVivos)) continue;
    if (!isset($grupos[$id])) $grupos[$id] = ['total' => 0, 'alinhados' => 0];
    $grupos[$id]['total']++;
    if ($alinhado) $grupos[$id]['alinhados']++;
  }

  // sku maiúsculo (só de PAI/standalone da LI) -> imagem, padrão "imagem estável da LI"
  // (Plano 299) — mesma regra de bling_produtos_buscar_agrupado().
  $liImagemPorSkuPai = [];
  foreach ($liRows as $r) {
    if ($r['pai_id'] === null && !empty($r['imagem'])) {
      $liImagemPorSkuPai[_pl_normaliza((string) $r['sku'])] = (string) $r['imagem'];
    }
  }

  $linhas = [];

  // ---- linhas de origem BLING (ok / parcial / so_bling) ----
  foreach ($blingRaizes as $raizId => $raiz) {
    $filhos = $blingFilhosPorRaiz[$raizId] ?? [];
    $itens = $filhos ?: [$raiz];   // simples: a própria raiz é o único "tamanho"
    $total = count($itens);
    $alinhados = 0;
    $precos = [];
    $estoqueTotal = 0.0; $temEstoque = false;
    $ativo = null;
    $liPaiId = null;
    foreach ($itens as $it) {
      $sku = _pl_normaliza((string) ($it['codigo'] ?? ''));
      if (isset($skusVivos[$sku])) $alinhados++;
      if ($liPaiId === null && isset($liSkuUpperToPaiId[$sku])) $liPaiId = $liSkuUpperToPaiId[$sku];
      if ($it['preco'] !== null) $precos[] = (float) $it['preco'];
      if ($it['estoque'] !== null) { $estoqueTotal += (float) $it['estoque']; $temEstoque = true; }
      if ($ativo === null && isset($liSkuUpperToPaiAtivo[$sku])) $ativo = $liSkuUpperToPaiAtivo[$sku];
    }
    if ($ativo === null) $ativo = ((string) ($raiz['situacao'] ?? '')) === 'A';
    $alinhamento = $alinhados === 0 ? 'so_bling' : ($alinhados === $total ? 'ok' : 'parcial');

    [$precoMin, $precoMax] = _pl_faixa($precos);
    $imagem = $liImagemPorSkuPai[_pl_normaliza((string) ($raiz['codigo'] ?? ''))] ?? null;

    $linhas[] = [
      'id_li' => null, 'id_bling' => $raizId,
      'nome' => (string) ($raiz['nome'] ?? ''), 'sku' => (string) ($raiz['codigo'] ?? ''),
      'imagem' => $imagem, 'ativo' => $ativo,
      'estoque' => $temEstoque ? $estoqueTotal : null,
      'preco_min' => $precoMin, 'preco_max' => $precoMax,
      'variacoes' => count($filhos), 'alinhamento' => $alinhamento,
      'recente' => max($pctBling[$raizId] ?? 0.0, $liPaiId !== null ? ($pctLi[$liPaiId] ?? 0.0) : 0.0),
    ];
  }

  // ---- linhas de origem LI pura (so_li) ----
  foreach ($grupos as $id => $g) {
    if ($g['alinhados'] > 0) continue;   // já representada por uma raiz do Bling
    $r = $liPorId[$id] ?? null;
    if (!$r) continue;
    $filhos = $liFilhosPorPai[$id] ?? [];
    $itens = $filhos ?: [$r];
    $precos = array_map(fn($it) => $it['preco_cheio'] !== null ? (float) $it['preco_cheio'] : null, $itens);
    [$precoMin, $precoMax] = _pl_faixa($precos);
    $linhas[] = [
      'id_li' => $id, 'id_bling' => null,
      'nome' => (string) ($r['nome'] ?? ''), 'sku' => (string) ($r['sku'] ?? ''),
      'imagem' => $r['imagem'] ?: null, 'ativo' => (bool) $r['ativo'],
      'estoque' => null,
      'preco_min' => $precoMin, 'preco_max' => $precoMax,
      'variacoes' => count($filhos), 'alinhamento' => 'so_li',
      'recente' => $pctLi[$id] ?? 0.0,
    ];
  }

  // novidade: posição na ordem "mais recentes primeiro" entre TODOS (antes da busca/filtro)
  $porRecente = array_keys($linhas);
  usort($porRecente, fn($a, $b) => $linhas[$b]['recente'] <=> $linhas[$a]['recente']);
  foreach ($porRecente as $pos => $k) $linhas[$k]['novidade'] = $pos + 1;

  // ---------------- busca (q) ----------------
  if ($q !== '') {
    $linhas = array_values(array_filter($linhas, function ($l) use ($q) {
      return str_contains(_pl_normaliza($l['nome']), $q) || str_contains(_pl_normaliza($l['sku']), $q);
    }));
  }

  // ---------------- contagens por chip (depois da busca, antes do filtro) ----------------
  $alinhada = static fn(array $l): bool => $l['alinhamento'] === 'ok' || $l['alinhamento'] === 'parcial';
  $contagens = ['todos' => count($linhas), 'ativos' => 0, 'inativos' => 0, 'sem_estoque' => 0, 'desalinhados' => 0, 'ativos_fora' => 0];
  foreach ($linhas as $l) {
    if ($l['ativo'] === true && $alinhada($l)) $contagens['ativos']++;
    if ($l['ativo'] === true && !$alinhada($l)) $contagens['ativos_fora']++;
    if ($l['ativo'] === false) $contagens['inativos']++;
    if ($l['estoque'] !== null && $l['estoque'] <= 0) $contagens['sem_estoque']++;
    if ($l['alinhamento'] !== 'ok') $contagens['desalinhados']++;
  }

  // ---------------- filtro ----------------
  $linhas = array_values(array_filter($linhas, function ($l) use ($filtro, $alinhada) {
    switch ($filtro) {
      case 'ativos': return $l['ativo'] === true && $alinhada($l);   // vista do Plano 302
      case 'inativos': return $l['ativo'] === false;
      case 'sem_estoque': return $l['estoque'] !== null && $l['estoque'] <= 0;
      case 'desalinhados': return $l['alinhamento'] !== 'ok';
      case 'todos': default: return true;
    }
  }));

  // ---------------- ordem ----------------
  $campo = in_array($ordem, PRODUTOS_LISTA_ORDENS, true) ? $ordem : 'recente';
  $chave = static function (array $l) use ($campo) {
    switch ($campo) {
      case 'nome': return mb_strtolower(trim($l['nome']));
      case 'estoque': return $l['estoque'] ?? -INF;
      case 'preco': return $l['preco_min'] ?? -INF;
      case 'ativo': return $l['ativo'] ? 1 : 0;
      default: return $l['recente'];
    }
  };
  usort($linhas, function ($a, $b) use ($chave, $dir) {
    $cmp = $chave($a) <=> $chave($b);
    return $dir === 'desc' ? -$cmp : $cmp;
  });

  $total = count($linhas);
  $offset = ($pagina - 1) * $porPagina;
  $pagina2 = array_slice($linhas, $offset, $porPagina);

  $atualizado = null;
  try {
    $est = $app->query("SELECT concluido_em FROM bling_produtos_sync WHERE id=1")->fetch();
    $atualizado = $est ? ($est['concluido_em'] ?? null) : null;
  } catch (Throwable $e) { /* sync ainda não rodou — frescor fica null, não é erro */ }

  return [
    'ok' => true, 'produtos' => $pagina2, 'total' => $total,
    'pagina' => $pagina, 'por_pagina' => $porPagina,
    'contagens' => $contagens,
    'estoque_atualizado_em' => $atualizado,
  ];
}
