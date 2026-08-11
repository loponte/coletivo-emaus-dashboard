<?php
/* deploy/gerar-placa-infantil.php — Plano 209.
   Gera a placa da ficha INFANTIL (8 colunas) a partir da placa de 7 colunas,
   redesenhando SÓ a caixa da grade, no mesmo espaço.

   Por que gerar em vez de editar a arte: a v3 só existe achatada em PNG (não há
   .psd dela no repo — só os da v2), e a caixa da grade é retângulo preto puro.
   Redesenhar por script mantém a arte reproduzível se um dia sair uma v4.

   As constantes vieram de varredura de pixel da placa v3 e batem ao pixel com o
   GRID de app-ficha.js. NÃO as "arredonde": as horizontais da arte não são
   igualmente espaçadas, e é assim que elas têm que continuar. */

declare(strict_types=1);

$SRC = __DIR__ . '/../web/assets/ficha_walk_2026v3_plate.png';
$OUT = __DIR__ . '/../web/assets/ficha_walk_2026v3_plate_infantil.png';

const X0 = 917, X1 = 1906, Y0 = 2294, Y1 = 2649;   // caixa da grade, medida na arte
const VW = 7;                                       // espessura das verticais
const COLS = 8;                                     // infantil: 2..16
const HLINES = [[2294, 9], [2414, 5], [2522, 5], [2641, 9]];  // [y, espessura]

$im = imagecreatefrompng($SRC);
if (!$im) { fwrite(STDERR, "não consegui abrir $SRC\n"); exit(1); }
$branco = imagecolorallocate($im, 255, 255, 255);
$preto  = imagecolorallocate($im, 0, 0, 0);

// 1) apaga a caixa inteira
imagefilledrectangle($im, X0, Y0, X1, Y1, $branco);
// 2) redesenha as horizontais como estão na arte, largura cheia
foreach (HLINES as [$y, $h]) imagefilledrectangle($im, X0, $y, X1, $y + $h - 1, $preto);
// 3) redesenha as verticais no passo de 8 colunas
$largura = X1 - X0 + 1;            // 990
$passo   = $largura / COLS;        // 123,75
for ($i = 0; $i <= COLS; $i++) {
  $x = (int)round(X0 + $i * $passo);
  if ($i === COLS) $x = X1 - VW + 1;   // a última encosta na borda direita original
  imagefilledrectangle($im, $x, Y0, $x + VW - 1, Y1, $preto);
}

imagepng($im, $OUT);
echo "gerado: $OUT\n";
echo "passo de coluna: ", round($passo, 2), " px (na de 7 era ", round($largura / 7, 2), ")\n";
