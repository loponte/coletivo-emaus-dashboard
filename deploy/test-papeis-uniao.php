<?php
/* Plano 292 (Rodada 9, T5) — hipótese do Loponte: em papel COMBINADO (CSV, ex.
   "vendedor,midia,ficha"), as permissões teriam de ser a UNIÃO das permissões de cada
   papel isolado, nunca menos (nem "só o primeiro papel"). Investigação em runtime
   (bancada com sessão forjada para 'vendedor', 'vendedor,midia' e 'vendedor,midia,ficha',
   os 3 CSVs reais de produção) NÃO reproduziu bloqueio nenhum — todo GET/POST testado deu
   o MESMO HTTP para o CSV combinado e para 'gestor' (ver resposta ao Planejador). Este
   teste prova, para o PHP inteiro (role_can em todo ACCESS, gestao_sub_can em todo
   GESTAO_SUB, pode_receita), que a lógica de fato é união — e é sensível a uma regressão
   futura que troque a união por "só o primeiro papel" (mutação real no fim, não simulada).

   Revisão do Planejador (PR #151): a 1ª versão só testava CSVs que começam por
   'vendedor' — a mutação "primeiro papel" não quebra NADA nesses casos, porque o papel
   que dá o acesso já É o primeiro. Corrigido: os $COMBOS agora incluem CSVs em que o
   papel que dá acesso vem DEPOIS do primeiro ('midia,vendedor', 'ficha,midia,vendedor',
   'anuncios,vendedor', 'midia,ficha' × 'ficha,midia') — E a seção de mutação, em vez de
   comparar contra uma função PARALELA escrita à mão, gera uma CÓPIA MUTADA de roles.php
   (tem_papel só olha o 1º papel) e roda ESTE MESMO arquivo de teste contra ela num
   subprocesso PHP — mostrando qual `check()` real cai.

   Puro roles.php, sem servidor nem banco. Rodar: php deploy/test-papeis-uniao.php */

require __DIR__ . '/../web/inc/roles.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

// combinações pedidas pelo Loponte + os 2 CSVs reais de produção (Frente 5 do plano).
// De propósito, várias delas têm o papel que DÁ o acesso testado FORA da 1ª posição —
// é o que faz a mutação "só o primeiro papel" quebrar de verdade (ver mutação no fim).
$COMBOS = [
  'vendedor,midia',
  'vendedor,midia,ficha',
  'midia,ficha',
  'ficha,midia',        // mesmo par, ordem invertida — a união não pode depender de ordem
  'vendedor,anuncios',
  'midia,vendedor',      // vendedor (dá cadastro/receita) em 2º
  'ficha,midia,vendedor', // vendedor em 3º
  'anuncios,vendedor',    // vendedor em 2º; anuncios já dá receita sozinho
];

echo "role_can() de um CSV é a UNIÃO de role_can() de cada papel isolado\n";
foreach ($COMBOS as $csv) {
  $partes = roles_de($csv);
  foreach (array_keys(ACCESS) as $recurso) {
    $uniao = false;
    foreach ($partes as $p) $uniao = $uniao || role_can($p, $recurso);
    check("$csv / $recurso", role_can($csv, $recurso), $uniao);
  }
}

echo "\ngestao_sub_can() de um CSV é a UNIÃO de gestao_sub_can() de cada papel isolado\n";
foreach ($COMBOS as $csv) {
  $partes = roles_de($csv);
  foreach (array_keys(GESTAO_SUB) as $sub) {
    $uniao = false;
    foreach ($partes as $p) $uniao = $uniao || gestao_sub_can($p, $sub);
    check("$csv / $sub", gestao_sub_can($csv, $sub), $uniao);
  }
}

echo "\npode_receita() de um CSV é a UNIÃO de pode_receita() de cada papel isolado\n";
foreach ($COMBOS as $csv) {
  $partes = roles_de($csv);
  $uniao = false;
  foreach ($partes as $p) $uniao = $uniao || pode_receita($p);
  check($csv, pode_receita($csv), $uniao);
}

// Os 2 CSVs REAIS de produção (Frente 5 do plano 292) que motivaram a suspeita —
// nenhum acesso do vendedor pode se perder por causa do papel extra reboca (midia/ficha).
echo "\nOs 2 CSVs reais de produção não perdem nada do que 'vendedor' sozinho tem\n";
foreach (['vendedor,midia', 'vendedor,midia,ficha'] as $csv) {
  foreach (['cadastro', 'clientes', 'vendas', 'loja', 'produtos'] as $recurso) {
    check("$csv mantém '$recurso' de vendedor", role_can($csv, $recurso), role_can('vendedor', $recurso));
  }
  check("$csv mantém receita de vendedor", pode_receita($csv), pode_receita('vendedor'));
  foreach (['sugestoes', 'leads'] as $sub) {
    check("$csv mantém '$sub' de vendedor", gestao_sub_can($csv, $sub), gestao_sub_can('vendedor', $sub));
  }
}

// Asserções DIRETAS (pedido do Planejador, PR #151) com o papel que dá acesso FORA da 1ª
// posição — legíveis sem precisar entender o laço acima.
echo "\nAsserções diretas: o acesso vale mesmo com o papel certo fora da 1ª posição\n";
check("'midia,vendedor' pode cadastro (vendedor é o 2º papel)", role_can('midia,vendedor', 'cadastro'), true);
check("'ficha,midia,vendedor' vê receita (vendedor é o 3º papel)", pode_receita('ficha,midia,vendedor'), true);
check("'ficha,midia,vendedor' pode cadastro", role_can('ficha,midia,vendedor', 'cadastro'), true);
check("'anuncios,vendedor' vê receita (os dois dão, em ordens diferentes)", pode_receita('anuncios,vendedor'), true);
check("'midia,ficha' e 'ficha,midia' têm o MESMO acesso a 'trafego' (ordem não muda união)",
      role_can('midia,ficha', 'trafego'), role_can('ficha,midia', 'trafego'));

/* Rodando como subprocesso da mutação (abaixo): pára AQUI, antes de gerar OUTRO mutante a
   partir de um roles.php que já pode estar mutado — sai com o código real de sucesso/falha
   dos checks acima, que é o que o processo PAI está medindo. */
if (in_array('--contra-mutante', $argv ?? [], true)) {
  echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
  exit($falhas ? 1 : 0);
}
if ($falhas) { echo "\n$falhas FALHA(S)\n"; exit(1); }

/* ============ MUTAÇÃO REAL (não simulada) ============
   Revisão do Planejador: a versão anterior comparava contra uma função PARALELA escrita à
   mão (`role_can_primeiro_papel`) — não provava que ESTE arquivo de teste, rodando contra
   o CÓDIGO REAL mutado, de fato falhava. Agora: gera uma cópia de roles.php com tem_papel()
   trocado por "só o primeiro papel", roda ESTE MESMO SCRIPT (via a flag --contra-mutante)
   num subprocesso PHP apontando pra cópia mutada, e confere que ele sai com FALHA — e
   mostra qual check() caiu. */

echo "\nMutação real: tem_papel() só-primeiro-papel derruba os checks acima\n";
$original = file_get_contents(__DIR__ . '/../web/inc/roles.php');
$mutado = preg_replace(
  '/function tem_papel\(string \$role, array \$quais\): bool \{.*?\n\}/s',
  "function tem_papel(string \$role, array \$quais): bool {\n  \$partes = roles_de(\$role);\n  return isset(\$partes[0]) && in_array(\$partes[0], \$quais, true);\n}",
  $original, 1, $trocas
);
if ($trocas !== 1 || $mutado === $original) {
  echo "  FALHA  mutação: não consegui reescrever tem_papel() em roles.php (função mudou de forma?) — atualize o regex deste teste\n";
  exit(1);
}
$dirMutante = sys_get_temp_dir() . '/test-papeis-uniao-mutante-' . getmypid();
@mkdir("$dirMutante/inc", 0777, true);
file_put_contents("$dirMutante/inc/roles.php", $mutado);
// o teste real (__DIR__/../web/inc/roles.php) roda contra o roles.php MUTADO trocando só o
// caminho de require — cópia deste próprio arquivo com o require redirecionado.
$scriptMutante = str_replace("__DIR__ . '/../web/inc/roles.php'", "'$dirMutante/inc/roles.php'", file_get_contents(__FILE__));
file_put_contents("$dirMutante/teste.php", $scriptMutante);
exec('php ' . escapeshellarg("$dirMutante/teste.php") . ' --contra-mutante 2>&1', $saida, $codigo);
array_map(fn($f) => @unlink($f), glob("$dirMutante/inc/*") ?: []); @rmdir("$dirMutante/inc");
@unlink("$dirMutante/teste.php"); @rmdir($dirMutante);

check('a mutação "só o primeiro papel" faz o subprocesso SAIR COM FALHA', $codigo !== 0, true);
$linhaFalha = null;
foreach ($saida as $l) if (str_starts_with(trim($l), 'FALHA')) { $linhaFalha = trim($l); break; }
if ($linhaFalha) echo "  (asserção real que caiu na cópia mutada: $linhaFalha)\n";
check('pelo menos um check() real caiu na cópia mutada (não só o subprocesso)', $linhaFalha !== null, true);

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
