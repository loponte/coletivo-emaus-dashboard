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
   SEM variação" se, além de não ter nenhum filho declarado, o próprio SKU dela NÃO se
   parecer com uma variação solta (sufixo de tamanho — "-p", "-g", "-xg" etc. — cuja
   BASE existe como outro produto vivo no catálogo). Sem essa checagem, cada uma dessas
   ~960 linhas viraria um "produto" fantasma na lista. */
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
    o que fazer com uma PDOException (o endpoint devolve ok:false). */
function produtos_alinhamento_resolver(PDO $app, PDO $cdb): array {
  $blingCodigos = [];
  foreach ($app->query("SELECT codigo FROM bling_produtos WHERE situacao <> 'E' AND codigo IS NOT NULL AND trim(codigo) <> ''") as $r) {
    $blingCodigos[_pa_normaliza((string) $r['codigo'])] = true;
  }

  $liRows = $cdb->query("SELECT id, pai_id, sku FROM produtos WHERE removido = 0 AND sku IS NOT NULL AND trim(sku) <> ''")->fetchAll();

  $skusVivos = [];    // sku (maiúsculo) -> true, toda linha VIVA (não removida) da LI
  $temFilhos = [];    // id do pai -> true, pra quem TEM pelo menos 1 filho declarado
  foreach ($liRows as $r) {
    $skusVivos[_pa_normaliza((string) $r['sku'])] = true;
    if ($r['pai_id'] !== null) $temFilhos[(int) $r['pai_id']] = true;
  }

  $totalSkus = 0; $totalAlinhados = 0;
  $grupos = [];   // id do "produto" (pai com filhos OU produto sem variação) -> tem >=1 sku alinhado?

  foreach ($liRows as $r) {
    $id = (int) $r['id'];
    $paiId = $r['pai_id'] !== null ? (int) $r['pai_id'] : null;
    $sku = _pa_normaliza((string) $r['sku']);
    $alinhado = isset($blingCodigos[$sku]);
    $totalSkus++;
    if ($alinhado) $totalAlinhados++;

    if ($paiId !== null) {
      // filho DECLARADO — conta pro grupo do pai (mesmo que o pai não tenha sku próprio).
      if (!array_key_exists($paiId, $grupos)) $grupos[$paiId] = false;
      if ($alinhado) $grupos[$paiId] = true;
      continue;
    }
    if (isset($temFilhos[$id])) {
      // raiz COM filhos — o grupo já existe (ou vai existir quando os filhos forem
      // varridos, em qualquer ordem); a raiz em si não soma sku próprio aqui.
      if (!array_key_exists($id, $grupos)) $grupos[$id] = false;
      continue;
    }
    // pai_id NULL e sem filho nenhum: só vira "produto sem variação" se NÃO parecer
    // uma variação solta (a armadilha do comentário no topo do arquivo).
    if (_pa_parece_variacao_solta($sku, $skusVivos)) continue;
    if (!array_key_exists($id, $grupos)) $grupos[$id] = false;
    if ($alinhado) $grupos[$id] = true;
  }

  $pais = array_values(array_map('intval', array_keys(array_filter($grupos))));
  sort($pais);

  $skus = array_values(array_filter(array_keys($skusVivos), fn($s) => isset($blingCodigos[$s])));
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
    'ocultos' => ['produtos' => count($grupos) - count($pais), 'tamanhos' => $totalSkus - $totalAlinhados],
    'atualizado_em' => $estado,
  ];
}
