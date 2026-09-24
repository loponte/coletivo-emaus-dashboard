<?php
/* Plano 292 (Rodada 9, T5) — hipótese do Loponte: em papel COMBINADO (CSV, ex.
   "vendedor,midia,ficha"), as permissões teriam de ser a UNIÃO das permissões de cada
   papel isolado, nunca menos (nem "só o primeiro papel"). Investigação em runtime
   (bancada com sessão forjada para 'vendedor', 'vendedor,midia' e 'vendedor,midia,ficha',
   os 3 CSVs reais de produção) NÃO reproduziu bloqueio nenhum — todo GET/POST testado deu
   o MESMO HTTP para o CSV combinado e para 'gestor' (ver resposta ao Planejador). Este
   teste prova, para o PHP inteiro (role_can em todo ACCESS, gestao_sub_can em todo
   GESTAO_SUB, pode_receita), que a lógica de fato é união — e é sensível a uma regressão
   futura que troque a união por "só o primeiro papel" (checks de mutação no fim).

   Puro roles.php, sem servidor nem banco. Rodar: php deploy/test-papeis-uniao.php */

require __DIR__ . '/../web/inc/roles.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}

// combinações pedidas pelo Loponte + os 2 CSVs reais de produção (Frente 5 do plano)
$COMBOS = [
  'vendedor,midia',
  'vendedor,midia,ficha',
  'midia,ficha',
  'vendedor,anuncios',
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

/* Mutação: se alguém trocar a união por "só o primeiro papel", isto tem de quebrar. Simula
   aqui a versão QUEBRADA (primeiro papel do CSV) e prova que ela DIVERGE da união em pelo
   menos um caso real — ou seja, o teste acima teria pego a regressão. Se esta seção não
   achar nenhuma divergência, o teste principal está CEGO para esse defeito. */
function role_can_primeiro_papel(string $role, string $resource): bool {
  $partes = roles_de($role);
  $primeiro = $partes[0] ?? '';
  return $primeiro !== '' && in_array($primeiro, ACCESS[$resource] ?? [], true);
}
echo "\nMutação: 'só o primeiro papel' diverge da união em pelo menos um caso real\n";
$divergiu = false;
foreach (['midia,ficha', 'vendedor,midia,ficha'] as $csv) {
  foreach (array_keys(ACCESS) as $recurso) {
    if (role_can($csv, $recurso) !== role_can_primeiro_papel($csv, $recurso)) { $divergiu = true; break 2; }
  }
}
check('a mutação "primeiro papel" teria sido pega', $divergiu, true);

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
