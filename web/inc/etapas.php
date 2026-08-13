<?php
/* inc/etapas.php — Plano 199: quais etapas uma ficha tem, e com que nome.
   Antes desta data a lista era uma CONSTANTE de 5 etapas copiada em 7 arquivos, e a
   regra de "concluída" estava copiada em 3 (o comentário "REGRA TRIPLICADA" em
   api/op.php dizia isso em voz alta). Agora as etapas dependem da ficha:
     - a MARCA decide o fim da esteira: Emaús termina no Estoque; Walk tem
       "Pedido finalizado" e termina no Envio (decisão do operador, 2026-08-06);
     - o DTF decide o RÓTULO **e a POSIÇÃO** da estamparia (plano 231): fotolito
       estampa a peça cortada e vem depois do Corte; DTF estampa a peça pronta e vem
       depois do Arremate. A chave continua 'estamparia' nos dois casos, porque é ela
       que está gravada em producao_apontamentos.etapa e no JSON da coluna `processo`
       de toda ficha já existente. Renomear a CHAVE apagaria o histórico; mudar o
       RÓTULO e a ORDEM não custa nada. */

declare(strict_types=1);

/** true quando a ficha é da marca Walk. Payload sem `brand` = Emaús (o padrão
    histórico: app-ficha.js:103 inicializa STATE.brand = 'emaus'). */
function ficha_e_walk(array $payload): bool {
  return ($payload['brand'] ?? 'emaus') === 'walk';
}

/** Etapas da ficha, NA ORDEM, como ['chave' => 'Rótulo'].
    A ORDEM depende do DTF (plano 231) — a chave `estamparia` muda de LUGAR, não de nome:

      Emaús, fotolito:  corte, estamparia, costura, arremate, estoque
      Emaús, DTF:       corte, costura, arremate, estamparia(DTF), estoque
      Walk,  fotolito:  corte, estamparia, costura, arremate, finalizado, envio
      Walk,  DTF:       corte, costura, arremate, estamparia(DTF), finalizado, envio */
function etapas_da_ficha(array $payload): array {
  /* ===== Plano 231: DTF e FOTOLITO ocupam LUGARES DIFERENTES na esteira =====
     Decisão do operador (13/08/2026), que é como a fábrica trabalha:
       · FOTOLITO (silk) estampa a peça CORTADA  → vem logo depois do Corte.
       · DTF estampa a peça PRONTA               → só dá para fazer depois de Costura
                                                    e Arremate.
     Até aqui o DTF só trocava o RÓTULO e ficava na posição do fotolito — a ficha de DTF
     mostrava o setor antes de costura, quando na prática ele é o último trabalho antes
     do estoque.

     ⚠️ A CHAVE continua sendo `estamparia` nos dois casos, de propósito. Ela é o valor
     gravado em `producao_apontamentos.etapa` e nas chaves de `fichas.processo`: criar
     uma chave `dtf` exigiria reescrever apontamento de produção JÁ FEITA, e uma ficha
     antiga passaria a mostrar zero peças no setor. O que muda aqui é só a ORDEM em que
     a chave aparece — arrays PHP preservam a ordem de inserção, e é dela que saem a
     sequência do QR, o avanço automático de etapa e as colunas do kanban.
     Resultado: ficha antiga de DTF aparece no lugar certo sem nada ser reescrito. */
  $ehDtf = !empty($payload['checks']['dtf']);
  $e = $ehDtf
    ? [
        'corte'      => 'Corte',
        'costura'    => 'Costura',
        'arremate'   => 'Arremate',
        'estamparia' => 'DTF',        // depois do arremate: a peça já está pronta
      ]
    : [
        'corte'      => 'Corte',
        'estamparia' => 'Estamparia', // fotolito/silk: na peça cortada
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

/** Plano 226: meta TOTAL de peças da ficha — MESMA soma de api/producao.php:204-208
    (grade da ficha; se vier vazia, cai para o total já cortado). Existe aqui para não
    duplicar essa conta: hoje só api/op.php chama; producao.php pode passar a chamar
    também (fora de escopo deste plano — ele só LÊ, não precisa mudar). */
function meta_total_da_ficha(array $payload, int $corteTotal): int {
  $metaTotal = 0;
  foreach (($payload['grade'] ?? []) as $linha) {
    foreach ((array)$linha as $v) { if ($v !== null && $v !== '' && (int)$v > 0) $metaTotal += (int)$v; }
  }
  if ($metaTotal === 0) $metaTotal = $corteTotal;
  return $metaTotal;
}

/** Plano 226: true quando a ficha tem grade DECLARADA (o pedido diz quantas peças
    quer). Mesmo teste de "grade vazia" que a soma acima e producao.php:204-208 já
    fazem — extraído porque quem chama precisa saber, ANTES do fallback, se o
    metaTotal é um ALVO real ou só "quanto já foi feito" (ver uso em
    avanca_etapa_se_bateu_meta). producao.php pode reaproveitar depois. */
function ficha_tem_grade(array $payload): bool {
  foreach (($payload['grade'] ?? []) as $linha) {
    foreach ((array)$linha as $v) { if ($v !== null && $v !== '' && (int)$v > 0) return true; }
  }
  return false;
}

/** Soma dos apontamentos de uma ficha, agrupada por etapa/linha/tamanho (plano 108).
    Retorna ['corte' => [linha => [tamanho => qtd]], ...] só com o que tem lançamento.

    Plano 228: vivia em api/op.php. Subiu para cá porque o caminho MANUAL
    (api/ficha.php action=ajustar) passou a precisar da mesma conta para decidir o
    avanço de etapa, e api/op.php não é incluível — é um arquivo de rota, incluí-lo
    executaria a rota. Copiar seria a terceira cópia da mesma regra nesta base; o
    plano 199 já teve de desfazer exatamente isso com status_da_ficha(). */
function producao_por_etapa(PDO $pdo, string $id): array {
  $st = $pdo->prepare('SELECT etapa, linha, tamanho, SUM(qtd) AS q
                       FROM producao_apontamentos WHERE ficha_id=?
                       GROUP BY etapa, linha, tamanho');
  $st->execute([$id]);
  $out = [];
  foreach ($st->fetchAll() as $r) {
    $out[$r['etapa']][(int)$r['linha']][(int)$r['tamanho']] = (int)$r['q'];
  }
  return $out;
}

/** Total por etapa (soma de todos os tamanhos e linhas) — plano 108, movido no 228. */
function producao_totais(array $produzido): array {
  $t = [];
  foreach ($produzido as $etapa => $linhas) {
    $s = 0;
    foreach ($linhas as $tams) $s += array_sum($tams);
    $t[$etapa] = $s;
  }
  return $t;
}

/* Plano 226: bater a meta do setor É concluir o setor. Antes, a ficha só mudava de
   coluna quando alguém marcava `done` à mão — um setor podia ter apontado 100 de 100
   e a ficha ficar parada.

   Decisão do operador (2026-08-12): AVANÇA E NÃO VOLTA. Correção para menos depois
   do avanço não traz a ficha de volta — ficha pulando sozinha entre colunas a cada
   correção de digitação é pior que uma correção manual ocasional.

   Devolve a etapa para a qual avançou, ou null se não houve avanço. */
function avanca_etapa_se_bateu_meta(array &$processo, array $payload, string $etapa,
                                    int $feito, int $metaTotal, string $por): ?string {
  // Ficha sem grade não tem meta DECLARADA: o "total" vem do fallback pro que o Corte
  // já cortou (meta_total_da_ficha()) — ou seja, é o que já foi FEITO, não um alvo, e
  // feito >= meta seria sempre verdadeiro (o setor "bateria a meta" no 1º apontamento,
  // fosse 1 peça ou 500). Quem decide que o setor acabou aqui é a pessoa, marcando a
  // etapa à mão — o caminho manual continua existindo pra isso.
  if (!ficha_tem_grade($payload)) return null;
  if ($metaTotal <= 0) return null;                    // grade declarada, mas somando zero
  if ($feito < $metaTotal) return null;
  if ($etapa === etapa_final($payload)) return null;    // conclusão é de status_da_ficha(), não daqui

  // a sequência SEMPRE vem da ficha — nunca de uma lista fixa (marca e DTF mudam a esteira)
  $seq = array_keys(etapas_da_ficha($payload));
  $i = array_search($etapa, $seq, true);
  if ($i === false || !isset($seq[$i + 1])) return null;   // etapa fora da esteira, ou já é a última
  $proxima = $seq[$i + 1];

  // idempotente: dois apontamentos simultâneos (ou reenvio) não avançam duas vezes
  if (!empty($processo[$etapa]['done']) || !empty($processo[$proxima]['done'])) return null;

  $processo[$etapa] = ['done' => true, 'ts' => gmdate('c'), 'por' => $por];
  // a próxima etapa NÃO ganha entrada — sem apontamento é o "com o número 0" do operador
  return $proxima;
}
