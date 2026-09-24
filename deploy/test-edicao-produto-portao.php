<?php
/* Plano 296 — portão de quem pode editar produto: edicao_produto_liberada() (inc/
   roles.php), que usa tem_papel(PRODUTO_EDITORES) — NUNCA in_array($role, [...]) cru
   contra o CSV inteiro (é o defeito documentado do api/loja_write.php atual: papel
   "vendedor,gestor" nunca bateria contra 'gestor' sozinho num in_array).

   Cobre os 3 modos de EDICAO_PRODUTO ('off'/'admin'/'on'), papel único E combinado
   (CSV), e prova com mutação que trocar tem_papel() por in_array() quebra
   especificamente o caso do papel combinado.

   Rodar: php deploy/test-edicao-produto-portao.php */

require __DIR__ . '/../web/inc/roles.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

function comModo(string $modo, callable $fn) {
  $GLOBALS['CFG']['EDICAO_PRODUTO'] = $modo;
  return $fn();
}

echo "modo 'off' (padrão): NINGUÉM edita, nem admin\n";
comModo('off', function () {
  check("off: admin", edicao_produto_liberada('admin'), false);
  check("off: gestor", edicao_produto_liberada('gestor'), false);
  check("off: vendedor,gestor (CSV)", edicao_produto_liberada('vendedor,gestor'), false);
});

echo "\nsem a chave no config (deploy antigo, nunca configurado): mesmo que 'off'\n";
unset($GLOBALS['CFG']['EDICAO_PRODUTO']);
check('sem chave: admin também não edita', edicao_produto_liberada('admin'), false);

echo "\nmodo 'admin': SÓ o papel admin\n";
comModo('admin', function () {
  check("admin: admin", edicao_produto_liberada('admin'), true);
  check("admin: gestor", edicao_produto_liberada('gestor'), false);
  check("admin: admin,gestor (CSV, admin no meio)", edicao_produto_liberada('midia,admin'), true);
  check("admin: vendedor,gestor (nenhum é admin)", edicao_produto_liberada('vendedor,gestor'), false);
});

echo "\nmodo 'on': PRODUTO_EDITORES inteiro (admin/gestor), qualquer posição no CSV\n";
comModo('on', function () {
  check("on: admin", edicao_produto_liberada('admin'), true);
  check("on: gestor", edicao_produto_liberada('gestor'), true);
  check("on: vendedor", edicao_produto_liberada('vendedor'), false);
  check("on: midia,gestor (gestor em 2º)", edicao_produto_liberada('midia,gestor'), true);
  check("on: vendedor,midia (nenhum editor)", edicao_produto_liberada('vendedor,midia'), false);
});

if ($falhas) { echo "\n$falhas FALHA(S)\n"; exit(1); }

/* MUTAÇÃO REAL — prova de que o teste morde: trocar tem_papel(PRODUTO_EDITORES) por
   in_array($role, PRODUTO_EDITORES, true) (o defeito documentado do loja_write.php:
   compara o CSV INTEIRO contra a lista, nunca casa um papel combinado) quebra
   exatamente o caso "midia,gestor" acima. Subprocesso real, não simulado. */
echo "\nMutação real: trocar tem_papel() por in_array() cru quebra o papel combinado\n";
$src = file_get_contents(__DIR__ . '/../web/inc/roles.php');
$funcaoOriginal = null;
if (!preg_match('/function edicao_produto_liberada\(string \$role\): bool \{.*?\n\}/s', $src, $mm)) {
  echo "  FALHA  mutação: não achei edicao_produto_liberada() pra mutar (mudou de forma?)\n"; $falhas++;
} else {
  $funcaoOriginal = $mm[0];
  $mutada = str_replace(
    "return tem_papel(\$role, PRODUTO_EDITORES);",
    "return in_array(\$role, PRODUTO_EDITORES, true);",
    $funcaoOriginal
  );
  if ($mutada === $funcaoOriginal) { echo "  FALHA  mutação: não consegui trocar tem_papel() por in_array() (o código mudou de forma?)\n"; $falhas++; }
  else {
    $srcMutado = str_replace($funcaoOriginal, $mutada, $src);
    $w = sys_get_temp_dir() . '/edicao-produto-portao-mutante-' . getmypid();
    @mkdir($w, 0700, true);
    file_put_contents("$w/roles.php", $srcMutado);
    $script = "$w/rodar.php";
    file_put_contents($script, '<?php
      require ' . var_export("$w/roles.php", true) . ';
      $GLOBALS["CFG"]["EDICAO_PRODUTO"] = "on";
      echo json_encode(["combinado" => edicao_produto_liberada("midia,gestor"), "puro" => edicao_produto_liberada("gestor")]);
    ');
    $saida = shell_exec('php ' . escapeshellarg($script) . ' 2>&1');
    exec('rm -rf ' . escapeshellarg($w));
    $rMutado = json_decode((string) $saida, true);
    check('mutação: "midia,gestor" (combinado) deixa de editar — in_array não casa CSV', is_array($rMutado) ? $rMutado['combinado'] : "SAÍDA INESPERADA: $saida", false);
    check('mutação: "gestor" puro continua editando (prova que a quebra é específica do CSV)', is_array($rMutado) ? $rMutado['puro'] : null, true);
  }
}

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
