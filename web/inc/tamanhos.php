<?php
/* inc/tamanhos.php — Plano 208: quais tamanhos uma ficha tem, e com que rótulo.
   Antes desta data a lista estava COPIADA em 4 arquivos que não se importavam uns
   dos outros (api/op.php, api/producao.php, op.php e app-ficha.js) — o comentário
   "ESPELHO de SIZE_SETS. Mudou lá, muda aqui" em api/op.php dizia isso em voz alta.
   Mesmo movimento que o plano 199 fez com as etapas.

   O infantil ganhou o 16 em 2026-08-10 (pedido do operador) e passou a ter 8
   tamanhos contra 7 do adulto — por isso "quantas colunas" deixou de ser constante.

   ⚠️ O tamanho é gravado em producao_apontamentos.tamanho como ÍNDICE POSICIONAL,
   não como rótulo. Acrescentar no FIM é retrocompatível; INSERIR NO MEIO remapearia
   todo o histórico já gravado. O sentinela -1 é o balde "total sem tamanho" usado
   entre 2026-07-21 e 2026-08-10 (api/op.php OP_TAM_TOTAL). */

declare(strict_types=1);

const TAMANHOS_POR_MODELO = [
  'adulto'   => ['PP','P','M','G','GG','XG','XG2'],
  'infantil' => ['2','4','6','8','10','12','14','16'],
];

/** 'adulto' | 'infantil' — payload sem `modelo` é adulto (o padrão histórico:
    app-ficha.js:101 inicializa STATE.modelo = 'adulto'). */
function modelo_da_ficha(array $payload): string {
  return (($payload['modelo'] ?? 'adulto') === 'infantil') ? 'infantil' : 'adulto';
}

/** Rótulos dos tamanhos do modelo, NA ORDEM. O índice é a posição na grade. */
function tamanhos_do_modelo(string $modelo): array {
  return TAMANHOS_POR_MODELO[$modelo] ?? TAMANHOS_POR_MODELO['adulto'];
}

/** Quantas colunas o modelo tem. Adulto 7, infantil 8. */
function tamanhos_colunas(string $modelo): int {
  return count(tamanhos_do_modelo($modelo));
}

/** Maior número de colunas entre TODOS os modelos. Use como teto quando o modelo
    da ficha não estiver disponível no ponto do código. */
function tamanhos_max_colunas(): int {
  return max(array_map('count', TAMANHOS_POR_MODELO));
}
