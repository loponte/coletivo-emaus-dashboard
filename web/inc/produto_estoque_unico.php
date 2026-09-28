<?php
/* inc/produto_estoque_unico.php — Plano 304 (Parte B, item 1): estoque com UM número só.
   Aprovado pelo Loponte em 25/09.

   No Bling só o FÍSICO é gravável (balanço, POST /estoques operação B). O VIRTUAL, que é
   o número que aparece no site (a LI recebe o virtual) e no próprio Bling, é sempre
   `físico − reservas dos pedidos ainda não baixados`. Até aqui o painel gravava o número
   digitado direto no físico, e o site passava a mostrar `N − reservas`. Era exatamente a
   confusão que o Loponte relatou.

   Agora a pessoa digita N = o estoque que ela quer VER. O servidor:
     1. lê AO VIVO físico e virtual daquele SKU (GET /estoques/saldos, sem o cache de
        60 s da ficha, porque a conta precisa do número deste instante);
     2. calcula reservas = max(0, físico − virtual). Virtual acima do físico não é
        reserva, e nesse caso grava N direto;
     3. grava o balanço físico = N + reservas (mesmo POST de produto_bling_ajustar_estoque);
     4. relê. Se o virtual real diferir de N (entrou um pedido entre a leitura e o
        balanço, menos de 1 s), a resposta traz o número real e um aviso pra tela.
   Tudo-ou-nada por SKU: sem a leitura do passo 1, nada é gravado. Os pedidos "Em aberto"
   dos donos ficam como estão (decisão do Loponte): a conta só guarda as peças deles,
   nunca sugere baixa.

   A estampa de composição (formato 'E') passa antes pela troca pra estoque próprio do
   Plano 303 (produto_estampa_estoque_proprio(), em inc/produto_acoes.php) e só depois
   faz esta mesma conta. Antes da troca, o saldo que o Bling devolve pra ela é o da
   camiseta lisa, e as reservas da lisa não são dela. */
declare(strict_types=1);

/** Saldo AO VIVO de UMA variação: ['fisico'=>int,'virtual'=>int], ou null se a leitura
    falhou ou o Bling não devolveu esse id. Nunca lança. */
function produto_estoque_saldo_ao_vivo(int $idBling): ?array {
  $s = bling_estoques_saldos([$idBling])[$idBling] ?? null;
  if (!is_array($s)) return null;
  return ['fisico' => (int) round((float) $s['fisico']), 'virtual' => (int) round((float) $s['virtual'])];
}

/** A conta do número único, a partir do saldo lido agora. Pura. */
function produto_estoque_conta(int $n, array $saldo): array {
  $reservas = max(0, $saldo['fisico'] - $saldo['virtual']);
  $fisicoGravar = $n + $reservas;
  return ['estoque' => $n, 'reservas' => $reservas, 'fisico_atual' => $saldo['fisico'],
    'virtual_atual' => $saldo['virtual'], 'fisico_gravar' => $fisicoGravar];
}

/** Espelho local (bling_produtos.estoque guarda o VIRTUAL): reflete na hora o número que
    ficou no Bling, sem esperar o próximo sync. Nunca lança, porque o espelho é
    conveniência de leitura e não pode mascarar a escrita real que já aconteceu. */
function produto_estoque_mirror_atualizar(int $idBling, float $novoEstoque): void {
  try {
    db()->prepare('UPDATE bling_produtos SET estoque = ?, atualizado_em = ? WHERE id = ?')
      ->execute([$novoEstoque, date('c'), $idBling]);
  } catch (Throwable $e) { /* espelho é conveniência de leitura — nunca derruba a escrita real */ }
}

/** Texto do aviso quando o número relido difere do pedido (null quando bate). */
function produto_estoque_aviso(int $n, ?int $real): ?string {
  if ($real === null) return 'Gravado, mas não consegui conferir o número no Bling agora. Reabra o produto para ver.';
  if ($real === $n) return null;
  return $real < $n
    ? "Entrou um pedido agora; o estoque ficou $real."
    : "Uma reserva saiu agora; o estoque ficou $real.";
}

/** Prévia (dry_run): lê ao vivo, faz a conta e monta o POST que SERIA feito. Nenhuma
    escrita. Falha na leitura = recusa, como a gravação de verdade recusaria. */
function produto_estoque_previa(PDO $pdo, int $idBling, int $n, string $motivo, string $email): array {
  $saldo = produto_estoque_saldo_ao_vivo($idBling);
  if ($saldo === null) {
    return ['status' => 502, 'ok' => false, 'erro' => 'Não consegui ler o estoque atual no Bling; nada foi gravado.'];
  }
  $conta = produto_estoque_conta($n, $saldo);
  $post = produto_bling_ajustar_estoque($pdo, $idBling, $conta['fisico_gravar'], $motivo, $email, true);
  return ['status' => 200, 'ok' => true, 'conta' => $conta, 'preview' => ['bling_estoque' => $post['preview']]];
}

/** Os passos 1 a 4 de verdade (sem dry_run): lê ao vivo → conta → balanço → relê.
    Em falha devolve `falha` (texto curto, sem conclusão), e quem chama diz o que ficou
    gravado: no produto simples, nada; na estampa, depende da troca do 303. */
function produto_estoque_numero_unico_gravar(PDO $pdo, int $idBling, int $n, string $motivo, string $email): array {
  $saldo = produto_estoque_saldo_ao_vivo($idBling);
  if ($saldo === null) {
    return ['status' => 502, 'ok' => false, 'falha' => 'Não consegui ler o estoque atual no Bling'];
  }
  $conta = produto_estoque_conta($n, $saldo);
  $balanco = produto_bling_ajustar_estoque($pdo, $idBling, $conta['fisico_gravar'], $motivo, $email, false);
  if (!$balanco['ok']) {
    return ['status' => 502, 'ok' => false, 'falha' => "O Bling recusou o ajuste: {$balanco['erro']}", 'conta' => $conta];
  }
  $relido = produto_estoque_saldo_ao_vivo($idBling);
  $real = $relido['virtual'] ?? null;
  produto_estoque_mirror_atualizar($idBling, (float) ($real ?? $n));
  return ['status' => 200, 'ok' => true, 'conta' => $conta, 'estoque_real' => $real,
    'aviso' => produto_estoque_aviso($n, $real), 'antes' => $saldo, 'depois' => $balanco['depois']];
}

/** Ação 'estoque' (unitária e do lote): N = o estoque que a pessoa quer VER. Estampa de
    composição vai pelo Plano 303 (troca pra estoque próprio, depois esta mesma conta);
    o resto faz a conta direto. */
function produto_estoque_definir(PDO $pdo, int $idBling, string $sku, int $n, string $motivo, string $email, bool $dryRun): array {
  if (produto_bling_formato_por_sku($pdo, $sku) === 'E') {
    return produto_estampa_estoque_proprio($pdo, $idBling, $sku, $n, $motivo, $email, $dryRun);
  }
  if ($dryRun) return produto_estoque_previa($pdo, $idBling, $n, $motivo, $email);
  $r = produto_estoque_numero_unico_gravar($pdo, $idBling, $n, $motivo, $email);
  if (!$r['ok']) $r['erro'] = "{$r['falha']}; nada foi gravado.";
  return $r;
}
