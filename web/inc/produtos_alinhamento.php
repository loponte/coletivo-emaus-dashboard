<?php
/* inc/produtos_alinhamento.php — Plano 302: só mostrar na página Produtos o que está
   ALINHADO entre a Loja Integrada e o Bling (pedido do Loponte, 25/09 — "só quero o que
   está sincronizado nos dois"). SOMENTE LEITURA dos dois SQLite locais — nenhuma chamada
   à LI/Bling daqui (são os mesmos dois espelhos que o resto da página já usa).

   Regra (ver plans/302-produtos-so-alinhados-li-bling.md):
     · tamanho alinhado = o SKU da variação existe na LI (não removido) E no Bling
       (bling_produtos, situação != 'E' — "excluído"; 'I'/inativo CONTINUA contando,
       porque a aba Inativos tem de continuar mostrando o que existe mas está inativo);
     · comparação SEMPRE por MAIÚSCULAS (achado de produção: `D8XPC69AD-G` no Bling
       contra `-g` na LI);
     · produto sem variação = alinhado se o próprio SKU dele existir nos dois lados;
     · produto (pai) some da lista só se NENHUM tamanho dele estiver alinhado.

   ARMADILHA (cuidado extra, achado na varredura de 25/09): ~960 linhas de VARIAÇÃO no
   catálogo local (clientes.sqlite.produtos) têm `pai_id` NULL — a listagem da LI não
   manda o campo `pai` pra elas. Uma linha `pai_id IS NULL` só é tratada como "produto
   SEM variação" se, além de não ter nenhum filho declarado, passar em DUAS travas:
     1ª (nome) — produto_nome_parece_principal() (inc/util.php, MESMA regra do
        $FILTRO_INDICE de api/produtos.php): reprova nome vazio/"(sem nome)"/"Tamanho:"/
        "teste". Achado numa 2ª varredura contra produção (ainda 25/09): boa parte
        dessas ~960 linhas tem nome LITERAL "(sem nome)" e um sufixo de SKU que a 2ª
        trava (abaixo) não reconhece ("…-cinza-claro-xg", "…-tamanho-unico",
        "E8CLCC63A-8" com base inexistente) — sem esta 1ª trava elas inflavam
        ocultos.ativos.produtos de ~55 pra 963.
     2ª (sufixo do sku) — _pa_parece_variacao_solta(), abaixo: reprova sku com sufixo de
        tamanho ("-p", "-g", "-xg" etc.) cuja BASE existe como outro produto vivo.
   Sem as duas, cada uma dessas linhas viraria um "produto" fantasma na lista. */
declare(strict_types=1);

function _pa_normaliza(string $s): string {
  return strtoupper(trim($s));
}

/* Mesmo heurístico de collector/semeia_produtos.py::_mapa_pai() (sku "<base>-<grade>" é
   variação se "<base>" existe como outro produto) — reaproveitado aqui só pra NÃO deixar
   uma variação solta (pai_id NULL, sem filhos) virar "produto sem variação" por engano. */
function _pa_parece_variacao_solta(string $skuMaiusculo, array $skusVivos): bool {
  $base = preg_replace('/-[A-Z0-9]{1,3}$/', '', $skuMaiusculo);
  return $base !== $skuMaiusculo && isset($skusVivos[$base]);
}

/** Lê os dois espelhos locais e devolve o alinhamento. `$app` = db() (bling_produtos);
    `$cdb` = clientes_db() (catálogo da LI, seed diário). Nunca lança — quem chama decide
    o que fazer com uma PDOException (o endpoint devolve ok:false).

    Conserto do Planejador (25/09, contra dado real de produção): `ocultos.tamanhos`
    batia 13.719 porque contava a linha da RAIZ (que não é um tamanho, é o container) e
    a variação solta (que nunca devia contar como produto próprio, mas seu SKU ainda é
    um tamanho de verdade — só não tem grupo visível dela mesma; ver a armadilha acima).
    E `ocultos.produtos` batia 4.122 porque somava TODO produto inativo antigo do
    catálogo — a tela só quer o que está oculto ENTRE OS ATIVOS (a aba Inativos já
    mostra os inativos por definição, existência não é "ativo"). Por isso `ocultos`
    agora vem separado por `ativos`/`inativos` (o "ativo" é do GRUPO — o pai, pra quem
    tem pai; o próprio produto, pra quem é sem variação) — o front soma os dois na aba
    Todos e usa só `ativos` no aviso padrão. */
function produtos_alinhamento_resolver(PDO $app, PDO $cdb): array {
  $blingCodigos = [];
  foreach ($app->query("SELECT codigo FROM bling_produtos WHERE situacao <> 'E' AND codigo IS NOT NULL AND trim(codigo) <> ''") as $r) {
    $blingCodigos[_pa_normaliza((string) $r['codigo'])] = true;
  }

  $liRows = $cdb->query("SELECT id, pai_id, sku, ativo, nome FROM produtos WHERE removido = 0 AND sku IS NOT NULL AND trim(sku) <> ''")->fetchAll();

  $skusVivos = [];    // sku (maiúsculo) -> true, toda linha VIVA (não removida) da LI
  $temFilhos = [];    // id do pai -> true, pra quem TEM pelo menos 1 filho declarado
  $ativoPorId = [];   // id -> bool, o `ativo` da PRÓPRIA linha (usado como "ativo do grupo")
  foreach ($liRows as $r) {
    $skusVivos[_pa_normaliza((string) $r['sku'])] = true;
    if ($r['pai_id'] !== null) $temFilhos[(int) $r['pai_id']] = true;
    $ativoPorId[(int) $r['id']] = (bool) $r['ativo'];
  }

  $skusAlinhados = [];   // sku (maiúsculo) -> true, TODO sku vivo que bate no Bling (inclui variação solta)
  // grupo (id do pai OU do produto sem variação) -> ['ativo'=>bool,'total'=>n,'alinhados'=>n]
  $grupos = [];

  foreach ($liRows as $r) {
    $id = (int) $r['id'];
    $paiId = $r['pai_id'] !== null ? (int) $r['pai_id'] : null;
    $sku = _pa_normaliza((string) $r['sku']);
    $alinhado = isset($blingCodigos[$sku]);
    if ($alinhado) $skusAlinhados[$sku] = true;

    if ($paiId !== null) {
      // filho DECLARADO — é um TAMANHO de verdade; conta pro grupo do pai (o `ativo`
      // do grupo é o do PAI, não o do filho — pode não ter sido varrido ainda, por
      // isso o default entra como false e só é corrigido se/quando o pai aparecer).
      if (!isset($grupos[$paiId])) $grupos[$paiId] = ['ativo' => $ativoPorId[$paiId] ?? false, 'total' => 0, 'alinhados' => 0];
      $grupos[$paiId]['total']++;
      if ($alinhado) $grupos[$paiId]['alinhados']++;
      continue;
    }
    if (isset($temFilhos[$id])) {
      // raiz COM filhos — é o CONTAINER, não um tamanho: não soma total/alinhados
      // aqui (os filhos já somam, em qualquer ordem de varredura); só garante que o
      // `ativo` do grupo reflita o da própria raiz assim que ela for varrida.
      if (!isset($grupos[$id])) $grupos[$id] = ['ativo' => $ativoPorId[$id] ?? false, 'total' => 0, 'alinhados' => 0];
      $grupos[$id]['ativo'] = $ativoPorId[$id];
      continue;
    }
    // pai_id NULL e sem filho nenhum: só vira "produto sem variação" (e só ela mesma é
    // o tamanho) se passar nas DUAS travas do topo do arquivo — nome de produto
    // principal E não parecer uma variação solta pelo sufixo do sku. Reprovada em
    // qualquer uma delas, o sku AINDA conta como tamanho alinhado (linha acima,
    // $skusAlinhados) — só não abre grupo próprio nenhum.
    if (!produto_nome_parece_principal($r['nome'] ?? null)) continue;
    if (_pa_parece_variacao_solta($sku, $skusVivos)) continue;
    if (!isset($grupos[$id])) $grupos[$id] = ['ativo' => $ativoPorId[$id] ?? false, 'total' => 0, 'alinhados' => 0];
    $grupos[$id]['total']++;
    if ($alinhado) $grupos[$id]['alinhados']++;
  }

  $pais = [];
  $ocultos = ['ativos' => ['produtos' => 0, 'tamanhos' => 0], 'inativos' => ['produtos' => 0, 'tamanhos' => 0]];
  foreach ($grupos as $id => $g) {
    $alinhadoGrupo = $g['alinhados'] > 0;
    if ($alinhadoGrupo) $pais[] = $id;
    $bucket = $g['ativo'] ? 'ativos' : 'inativos';
    if (!$alinhadoGrupo) $ocultos[$bucket]['produtos']++;
    $ocultos[$bucket]['tamanhos'] += $g['total'] - $g['alinhados'];
  }
  $pais = array_values(array_map('intval', $pais));
  sort($pais);

  $skus = array_values(array_keys($skusAlinhados));
  sort($skus);

  $estado = null;
  try {
    $est = $app->query("SELECT concluido_em FROM bling_produtos_sync WHERE id=1")->fetch();
    $estado = $est ? ($est['concluido_em'] ?? null) : null;
  } catch (Throwable $e) { /* sync ainda não rodou — frescor fica null, não é erro */ }

  return [
    'ok' => true,
    'skus' => $skus,
    'pais' => $pais,
    'ocultos' => $ocultos,
    'atualizado_em' => $estado,
  ];
}
