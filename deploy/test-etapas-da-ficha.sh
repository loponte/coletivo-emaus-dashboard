#!/usr/bin/env bash
# Teste do inc/etapas.php (Plano 199): quais etapas uma ficha tem, e com que nome.
# Diferente dos outros testes shell do repo, não sobe `php -S` nem monta banco: as
# quatro funções de inc/etapas.php são puras (só leem o payload/processo que
# recebem), então basta um `.php` temporário que as exercita direto.
#
# Cobre: as duas marcas (Emaús termina no Estoque, Walk tem Pedido finalizado +
# Envio), o rótulo do DTF (a CHAVE nunca muda — FOTOLITO sozinho, DTF sozinho, os
# dois juntos), a conclusão em cada marca, o LEGADO (ficha Walk concluída antes
# deste plano, com só estoque.done, não pode reabrir sozinha) e a reversibilidade.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ETAPAS_PHP="$(cd "$DIR/.." && pwd)/web/inc/etapas.php"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

cat > "$TMP/run.php" <<PHP
<?php
declare(strict_types=1);
require '$ETAPAS_PHP';

\$total = 0; \$falhas = 0;
function check(string \$desc, \$got, \$esperado): void {
  global \$total, \$falhas;
  \$total++;
  if (\$got === \$esperado) {
    echo "ok: \$desc\n";
  } else {
    echo "FALHOU: \$desc (got=" . var_export(\$got, true) . " esperado=" . var_export(\$esperado, true) . ")\n";
    \$falhas++;
  }
}

// 1. Emaús: 5 etapas terminando em estoque.
check(
  'Emaus tem 5 etapas terminando em estoque',
  array_keys(etapas_da_ficha([])),
  ['corte', 'estamparia', 'costura', 'arremate', 'estoque']
);

// 2. Walk: 6 etapas terminando em envio, com finalizado imediatamente antes.
check(
  'Walk tem 6 etapas terminando em finalizado,envio',
  array_keys(etapas_da_ficha(['brand' => 'walk'])),
  ['corte', 'estamparia', 'costura', 'arremate', 'finalizado', 'envio']
);

// 3. DTF renomeia só o rótulo, nunca a chave (a chave 'estamparia' continua existindo).
\$e3 = etapas_da_ficha(['checks' => ['dtf' => true]]);
check(
  'DTF: renomeia so o rotulo (rotulo=DTF, chave estamparia continua existindo)',
  [\$e3['estamparia'], array_key_exists('estamparia', \$e3)],
  ['DTF', true]
);

// 4. DTF + FOTOLITO juntos -> DTF vence.
check(
  'DTF+FOTOLITO juntos: DTF vence',
  etapas_da_ficha(['checks' => ['dtf' => true, 'fotolito' => true]])['estamparia'],
  'DTF'
);

// 5. Só FOTOLITO -> Estamparia.
check(
  'so FOTOLITO: rotulo continua Estamparia',
  etapas_da_ficha(['checks' => ['fotolito' => true]])['estamparia'],
  'Estamparia'
);

// 6. Emaús conclui no estoque.
check(
  'Emaus conclui no estoque',
  status_da_ficha([], ['estoque' => ['done' => true]]),
  'concluida'
);

// 7. Walk NÃO conclui no arremate (mesmo com finalizado marcado).
check(
  'Walk nao conclui no arremate',
  status_da_ficha(['brand' => 'walk'], ['arremate' => ['done' => true], 'finalizado' => ['done' => true]]),
  'aberta'
);

// 8. Walk conclui no envio.
check(
  'Walk conclui no envio',
  status_da_ficha(['brand' => 'walk'], ['envio' => ['done' => true]]),
  'concluida'
);

// 9. LEGADO — Walk concluída antes do plano 199 (só estoque.done) continua concluída.
check(
  'LEGADO: Walk com so estoque.done continua concluida',
  status_da_ficha(['brand' => 'walk'], ['estoque' => ['done' => true]]),
  'concluida'
);

// 10. Desmarcar reabre.
check(
  'desmarcar a etapa final reabre',
  status_da_ficha(['brand' => 'walk'], ['envio' => ['done' => false]]),
  'aberta'
);

if (\$falhas === 0) {
  echo "OK: \$total/\$total\n";
  exit(0);
}
echo "FALHOU: \$falhas de \$total checks\n";
exit(1);
PHP

php "$TMP/run.php"
