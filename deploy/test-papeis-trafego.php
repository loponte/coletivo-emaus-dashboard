<?php
/* Plano 253 — matriz de papéis × acesso depois de: Tráfego × Vendas virar página no
   fim do grupo "Tráfego", mídia (`social`) e o papel novo `anuncios` ganharem Clientes
   & Vendas + Produtos, e receita virar recorte por papel.

   Puro roles.php, sem servidor nem banco: é ali que a decisão mora, e é ali que uma
   edição futura pode desfazê-la em silêncio. Rodar: php deploy/test-papeis-trafego.php */

require __DIR__ . '/../web/inc/roles.php';

$falhas = 0;
function check(string $nome, $got, $esperado): void {
  global $falhas;
  if ($got === $esperado) { echo "  ok  $nome\n"; return; }
  echo "  FALHA  $nome: got=" . json_encode($got) . " esperado=" . json_encode($esperado) . "\n";
  $falhas++;
}
/** rótulos das abas que o papel vê na página, na ordem do menu */
function abas(string $pagina, string $role): array {
  return array_map(fn($t) => $t[0], tabs_for_page_role($pagina, $role));
}

echo "Papel novo\n";
check('anuncios está em ROLES', in_array('anuncios', ROLES, true), true);
check('anuncios tem rótulo', ROLE_LABEL['anuncios'] ?? null, 'Anúncios');

echo "\nTráfego × Vendas é página, não aba\n";
check('gestao não tem a aba', in_array('trafego', PAGINA_TABS['gestao'], true), false);
check('vendas não tem a aba',  in_array('trafego', PAGINA_TABS['vendas'], true), false);
check('é o ÚLTIMO filho do grupo Tráfego',
      array_values(array_filter(NAV_TREE, fn($i) => $i[0] === 'group' && $i[1] === 'Tráfego'))[0][3],
      ['organico', 'anuncios', 'trafego']);
check('o dado do GA4 passa a pedir o recurso da página', DATA_FILES['ga4'], 'trafego');

echo "\nQuem abre Tráfego × Vendas\n";
foreach (['admin', 'analitico', 'loja', 'social', 'anuncios'] as $r) {
  check("$r abre", role_can($r, 'trafego') && gestao_sub_can($r, 'ga4'), true);
}
foreach (['vendedor', 'membro', 'ficha'] as $r) {
  check("$r NÃO abre", role_can($r, 'trafego'), false);
}

echo "\nClientes & Vendas: todos os seis, e Produtos junto\n";
foreach (['admin', 'analitico', 'loja', 'vendedor', 'social', 'anuncios'] as $r) {
  check("$r vê clientes", gestao_sub_can($r, 'clientes'), true);
  $pagina = role_can($r, 'gestao') ? 'gestao' : 'vendas';
  check("$r vê clientes e produtos em $pagina",
        array_values(array_intersect(['clientes', 'produtos'], abas($pagina, $r))),
        ['clientes', 'produtos']);
}
foreach (['membro', 'ficha'] as $r) {
  check("$r NÃO vê clientes", gestao_sub_can($r, 'clientes'), false);
}

echo "\nReceita: só gestão e vendedor\n";
foreach (['admin', 'analitico', 'loja', 'vendedor'] as $r) check("$r vê receita", pode_receita($r), true);
foreach (['social', 'anuncios', 'membro', 'ficha'] as $r) check("$r NÃO vê receita", pode_receita($r), false);

echo "\nO papel anuncios vê o grupo Tráfego inteiro, e nada de dinheiro\n";
check('organico', role_can('anuncios', 'organico'), true);
check('anúncios (Meta Ads)', role_can('anuncios', 'anuncios'), true);
check('espelho da loja (produtos/estoque)', role_can('anuncios', 'loja'), true);
check('sem Financeiro', gestao_sub_can('anuncios', 'financeiro'), false);
check('sem Relatórios', role_can('anuncios', 'relatorios'), false);
check('sem Metas', role_can('anuncios', 'metas'), false);
check('sem Cadastro', role_can('anuncios', 'cadastro'), false);
check('sem Administração', role_can('anuncios', 'admin'), false);
check('mídia também sem Financeiro', gestao_sub_can('social', 'financeiro'), false);

echo "\nNinguém caiu num relatório ao logar\n";
foreach (ROLES as $r) {
  $home = default_page_for($r);
  check("início de $r não é relatório/metas", in_array($home, ['relatorios.php', 'metas.php', 'painel.php'], true), false);
}
check('início do anuncios', default_page_for('anuncios'), 'index.php');
check('início do social',   default_page_for('social'),   'index.php');

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
