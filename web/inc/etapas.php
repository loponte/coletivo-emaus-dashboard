<?php
/* inc/etapas.php — Plano 199: quais etapas uma ficha tem, e com que nome.
   Antes desta data a lista era uma CONSTANTE de 5 etapas copiada em 7 arquivos, e a
   regra de "concluída" estava copiada em 3 (o comentário "REGRA TRIPLICADA" em
   api/op.php dizia isso em voz alta). Agora as etapas dependem da ficha:
     - a MARCA decide o fim da esteira: Emaús termina no Estoque; Walk tem
       "Pedido finalizado" e termina no Envio (decisão do operador, 2026-08-06);
     - o DTF decide só o RÓTULO da estamparia — a chave continua 'estamparia',
       porque é ela que está gravada em producao_apontamentos.etapa e no
       JSON da coluna `processo` de toda ficha já existente. Renomear a CHAVE
       apagaria o histórico; renomear o RÓTULO não custa nada. */

declare(strict_types=1);

/** true quando a ficha é da marca Walk. Payload sem `brand` = Emaús (o padrão
    histórico: app-ficha.js:103 inicializa STATE.brand = 'emaus'). */
function ficha_e_walk(array $payload): bool {
  return ($payload['brand'] ?? 'emaus') === 'walk';
}

/** Etapas da ficha, NA ORDEM, como ['chave' => 'Rótulo'].
    Emaús: corte, estamparia, costura, arremate, estoque.
    Walk:  corte, estamparia, costura, arremate, finalizado, envio. */
function etapas_da_ficha(array $payload): array {
  $e = [
    'corte'      => 'Corte',
    // DTF marcado troca só o nome. Os dois checkboxes são independentes
    // (ficha.php:233-234): com AMBOS marcados, DTF vence.
    'estamparia' => !empty($payload['checks']['dtf']) ? 'DTF' : 'Estamparia',
    'costura'    => 'Costura',
    'arremate'   => 'Arremate',
  ];
  if (ficha_e_walk($payload)) {
    $e['finalizado'] = 'Pedido finalizado';
    $e['envio']      = 'Envio';
  } else {
    $e['estoque'] = 'Estoque';
  }
  return $e;
}

/** A etapa que CONCLUI a ficha (a última da esteira). */
function etapa_final(array $payload): string {
  return ficha_e_walk($payload) ? 'envio' : 'estoque';
}

/** Status derivado do andamento. REGRA ÚNICA — antes vivia copiada em 3 lugares.
    Reversível por desenho: desmarcar a etapa final reabre a ficha.

    ⚠️ LEGADO (não remova o segundo if): ficha Walk concluída ANTES do plano 199
    tem `estoque.done` gravado e nunca vai ter `envio.done`. Sem esta linha, toda
    ficha Walk já entregue reabriria sozinha na primeira leitura — voltaria ao
    kanban e sumiria do arquivo de concluídas. É leitura tolerante de propósito;
    não existe migração de dados neste plano. */
function status_da_ficha(array $payload, array $processo): string {
  $fim = etapa_final($payload);
  if (!empty($processo[$fim]['done'])) return 'concluida';
  if ($fim === 'envio' && !empty($processo['estoque']['done'])) return 'concluida';
  return 'aberta';
}

/** Plano 210: quanto CONTA numa etapa — o que foi apontado, ou a meta da ficha
    quando a etapa foi marcada como concluída e ninguém lançou peça por tamanho.

    "Concluiu sem lançar número = fez o que a ficha pede" é decisão do operador
    (2026-08-10). A regra nasceu no JS da tela do QR (web/op.php, `presumido()`,
    commit 30bbfcd) e valia só lá — o kanban de Processos, na MESMA ficha, dizia
    "0 de 100". Aqui ela passa a valer para os dois, e a conta é a MESMA:

      $porTamanho    = SUM(qtd) onde tamanho >= 0   (o que o QR chama de feitoTams)
      $totalApontado = SUM(qtd) de tudo, inclusive o balde -1

    ⚠️ A separação importa: o balde -1 ("total sem tamanho", gravado entre 21/07 e
    10/08) NÃO derruba a presunção no QR, porque feitoTams() ignora índice negativo
    (web/op.php:231-241). Uma regra baseada só em SUM(qtd) daria outro número e as
    telas continuariam discordando — que é o defeito que este plano existe para
    fechar. O resíduo (peça no balde -1 acima da meta) continua somando: nada se perde.

    ⚠️ A presunção é de LEITURA e nunca vira linha em producao_apontamentos: numa
    ficha que já tem peça gravada, gravar o presumido somaria em cima e o total
    dobraria (o furo descrito no commit 30bbfcd). Ela cai sozinha assim que alguém
    aponta um tamanho: quem contou manda no número, não a ficha. */
function conta_da_etapa(array $processo, string $etapa, int $porTamanho, int $totalApontado, int $metaTotal): int {
  $presumido = $porTamanho === 0 && !empty($processo[$etapa]['done']) && $metaTotal > 0;
  $base      = $presumido ? $metaTotal : $porTamanho;
  $residuo   = max(0, $totalApontado - $base);
  return $base + $residuo;
}
