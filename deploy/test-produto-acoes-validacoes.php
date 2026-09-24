<?php
/* Plano 296 — validações puras de inc/produto_acoes.php (sem rede, sem servidor).
   Rodar: php deploy/test-produto-acoes-validacoes.php */
declare(strict_types=1);

/* Só as funções PURAS (validação + produto_li_montar_put) — nenhuma delas toca rede,
   então não precisa de stub nenhum: inc/produto_acoes.php já requer loja_client.php e
   bling_client.php de verdade (definir stub com o MESMO nome aqui daria "Cannot
   redeclare"), e nada é chamado até a rede de fato importar. */
require __DIR__ . '/../web/inc/produto_acoes.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

echo "produto_id_valido()\n";
check('int válido', produto_id_valido('123'), 123);
check('zero é inválido', produto_id_valido('0'), null);
check('negativo é inválido', produto_id_valido('-5'), null);
check('texto é inválido', produto_id_valido('abc'), null);
check('null é inválido', produto_id_valido(null), null);

echo "\nproduto_validar_preco()\n";
check('cheio ausente', produto_validar_preco([])['erro'] !== null, true);
check('cheio zero', produto_validar_preco(['cheio' => 0])['erro'] !== null, true);
check('cheio negativo', produto_validar_preco(['cheio' => -1])['erro'] !== null, true);
check('cheio válido, sem promocional/custo', produto_validar_preco(['cheio' => 79.9]), ['erro' => null, 'campo' => null, 'valores' => ['cheio' => 79.9, 'promocional' => null, 'custo' => null]]);
check('promocional >= cheio é inválido', produto_validar_preco(['cheio' => 50, 'promocional' => 50])['erro'] !== null, true);
check('promocional > cheio é inválido', produto_validar_preco(['cheio' => 50, 'promocional' => 60])['erro'] !== null, true);
check('promocional < cheio é válido', produto_validar_preco(['cheio' => 50, 'promocional' => 40])['valores']['promocional'], 40.0);
check('custo negativo é inválido', produto_validar_preco(['cheio' => 50, 'custo' => -1])['erro'] !== null, true);
check('custo zero é válido (>= 0)', produto_validar_preco(['cheio' => 50, 'custo' => 0])['valores']['custo'], 0.0);

echo "\nproduto_validar_nome()\n";
check('1 char é inválido', produto_validar_nome('A')['erro'] !== null, true);
check('121 chars é inválido', produto_validar_nome(str_repeat('A', 121))['erro'] !== null, true);
check('2 chars é válido', produto_validar_nome('AB')['valores']['nome'], 'AB');
check('120 chars é válido', produto_validar_nome(str_repeat('A', 120))['erro'], null);
check('aparado', produto_validar_nome('  Camiseta  ')['valores']['nome'], 'Camiseta');

echo "\nproduto_validar_ativo()\n";
check('true', produto_validar_ativo(true)['valores']['ativo'], true);
check('"1"', produto_validar_ativo('1')['valores']['ativo'], true);
check('"0"', produto_validar_ativo('0')['valores']['ativo'], false);
check('null', produto_validar_ativo(null)['valores']['ativo'], false);

echo "\nproduto_validar_estoque()\n";
check('balanco negativo é inválido', produto_validar_estoque(['balanco' => -1, 'motivo' => 'x'.'x'.'x'])['erro'] !== null, true);
check('balanco ausente é inválido', produto_validar_estoque(['motivo' => 'xxx'])['erro'] !== null, true);
check('motivo curto (2 chars) é inválido', produto_validar_estoque(['balanco' => 5, 'motivo' => 'xx'])['erro'] !== null, true);
check('motivo ausente é inválido', produto_validar_estoque(['balanco' => 5])['erro'] !== null, true);
check('balanco 0 é válido (>= 0)', produto_validar_estoque(['balanco' => 0, 'motivo' => 'zerou'])['valores']['balanco'], 0);
check('motivo 120 chars é válido', produto_validar_estoque(['balanco' => 5, 'motivo' => str_repeat('a', 120)])['erro'], null);
check('motivo 121 chars é inválido', produto_validar_estoque(['balanco' => 5, 'motivo' => str_repeat('a', 121)])['erro'] !== null, true);

echo "\nproduto_validar_imagem_url()\n";
check('http (não https) é inválido', produto_validar_imagem_url('http://exemplo.com/x.jpg')['erro'] !== null, true);
check('https válido', produto_validar_imagem_url('https://exemplo.com/x.jpg')['erro'], null);
check('IP direto é inválido (SSRF)', produto_validar_imagem_url('https://192.168.0.1/x.jpg')['erro'] !== null, true);
check('localhost é inválido (SSRF)', produto_validar_imagem_url('https://localhost/x.jpg')['erro'] !== null, true);
check('vazio é inválido', produto_validar_imagem_url('')['erro'] !== null, true);
check('sem esquema é inválido', produto_validar_imagem_url('exemplo.com/x.jpg')['erro'] !== null, true);

echo "\nproduto_li_montar_put() — GET+mescla, whitelist da spec\n";
$atualGet = [
  'id' => 999, 'resource_uri' => '/x', 'nome' => 'Velho', 'ativo' => false, 'sku' => 'ABC',
  'preco_cheio' => 79.9, 'estoque_quantidade' => 5, 'seo' => ['title' => 'x'], 'tags' => [],
  'apelido' => 'apelido-velho', 'categorias' => [1, 2],
];
$put = produto_li_montar_put($atualGet, ['nome' => 'Novo']);
check('nome mudou', $put['nome'], 'Novo');
check('sku preservado', $put['sku'], 'ABC');
check('apelido preservado (não mudou)', $put['apelido'], 'apelido-velho');
check('categorias preservadas', $put['categorias'], [1, 2]);
check('campo só-leitura (preco_cheio) NUNCA entra no PUT', array_key_exists('preco_cheio', $put), false);
check('campo só-leitura (estoque_quantidade) NUNCA entra no PUT', array_key_exists('estoque_quantidade', $put), false);
check('campo só-leitura (id) NUNCA entra no PUT', array_key_exists('id', $put), false);
check('campo só-leitura (resource_uri) NUNCA entra no PUT', array_key_exists('resource_uri', $put), false);
check('campo só-leitura (seo) NUNCA entra no PUT', array_key_exists('seo', $put), false);
check('campo ausente no GET vira null (ex. pai)', $put['pai'], null);
check('só os campos da whitelist saem no PUT', array_keys($put), PRODUTO_LI_PUT_CAMPOS);

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
if ($falhas) exit(1);

/* MUTAÇÃO REAL (não simulada) — prova de que o teste morde: se alguém trocar a
   whitelist PRODUTO_LI_PUT_CAMPOS por "mandar tudo que veio no GET" (o erro clássico —
   reenviar preco_cheio/estoque_quantidade/id/resource_uri pra LI), o PUT passa a levar
   campo que a spec não pede. Roda num SUBPROCESSO com a função REAL mutada. */
echo "\nMutação real: produto_li_montar_put() sem whitelist reenvia campo só-leitura\n";
$src = file_get_contents(__DIR__ . '/../web/inc/produto_acoes.php');
$mFuncao = preg_match('/function produto_li_montar_put\(array \$atual, array \$mudancas\): array \{.*?\n\}/s', $src, $mm);
if (!$mFuncao) { echo "  FALHA  mutação: não achei produto_li_montar_put() pra mutar (mudou de forma?)\n"; exit(1); }
$original = $mm[0];
$mutada = str_replace(
  ['foreach (PRODUTO_LI_PUT_CAMPOS as $campo) {', "\$body[\$campo] = array_key_exists(\$campo, \$atual) ? \$atual[\$campo] : null;\n  }"],
  ['$body = $atual;   // MUTAÇÃO: sem whitelist', ''],
  $original
);
if ($mutada === $original) { echo "  FALHA  mutação: não consegui reescrever a função (o código mudou de forma?)\n"; exit(1); }
$srcMutado = str_replace($original, $mutada, $src);
$w = sys_get_temp_dir() . '/produto-acoes-mutante-' . getmypid();
@mkdir($w, 0700, true);
file_put_contents("$w/produto_acoes.php", $srcMutado);
// a cópia mutada faz require_once __DIR__.'/loja_client.php' e '/bling_client.php' —
// precisam existir ao lado dela, senão o require falha antes de chegar na mutação.
copy(__DIR__ . '/../web/inc/loja_client.php', "$w/loja_client.php");
copy(__DIR__ . '/../web/inc/bling_client.php', "$w/bling_client.php");
$script = "$w/rodar.php";
file_put_contents($script, '<?php
  require ' . var_export("$w/produto_acoes.php", true) . ';
  $atual = ["id" => 999, "resource_uri" => "/x", "nome" => "Velho", "preco_cheio" => 79.9];
  $put = produto_li_montar_put($atual, ["nome" => "Novo"]);
  echo json_encode(["tem_preco_cheio" => array_key_exists("preco_cheio", $put), "tem_id" => array_key_exists("id", $put)]);
');
$saida = shell_exec('php ' . escapeshellarg($script) . ' 2>&1');
exec('rm -rf ' . escapeshellarg($w));
$rMutado = json_decode((string) $saida, true);
$falhasMutacao = 0;
function checkMutacao(string $nome, $got, $esperado, &$acc): void {
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $acc++;
}
checkMutacao('mutação: sem whitelist, preco_cheio VAZA pro PUT', is_array($rMutado) ? $rMutado['tem_preco_cheio'] : "SAÍDA INESPERADA: $saida", true, $falhasMutacao);
checkMutacao('mutação: sem whitelist, id VAZA pro PUT', is_array($rMutado) ? $rMutado['tem_id'] : null, true, $falhasMutacao);

echo $falhasMutacao ? "\n$falhasMutacao FALHA(S)\n" : "\nTudo certo.\n";
exit($falhasMutacao ? 1 : 0);
