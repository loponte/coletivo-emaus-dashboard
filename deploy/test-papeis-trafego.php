<?php
/* Planos 257/266 — matriz de papéis × acesso depois de: Tráfego × Vendas virar página no
   fim do grupo "Tráfego", mídia e o papel novo `anuncios` ganharem Clientes & Vendas +
   Produtos, e receita virar recorte por papel. Modelo de papéis do Plano 255
   (admin/gestor/vendedor/midia/ficha + multi-papel por CSV).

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
foreach (['admin', 'gestor', 'midia', 'anuncios'] as $r) {
  check("$r abre", role_can($r, 'trafego') && gestao_sub_can($r, 'ga4'), true);
}
foreach (['vendedor', 'ficha'] as $r) {
  check("$r NÃO abre", role_can($r, 'trafego'), false);
}

/* Plano 259 (operador, 02/09/2026): "produtos tem que sair do vendas e gestão e ir para
   baixo de clientes e vendas, as permissões de quem pode ver os produtos continua sendo
   os mesmos". Produtos é PÁGINA (produtos.php), como Clientes & Vendas e Tráfego × Vendas. */
echo "\nProdutos é página, não aba\n";
check('gestao não tem a aba', in_array('produtos', PAGINA_TABS['gestao'], true), false);
check('vendas não tem a aba',  in_array('produtos', PAGINA_TABS['vendas'], true), false);
check('a página Produtos tem UMA aba', PAGINA_TABS['produtos'], ['produtos']);
check('está logo abaixo de Clientes & Vendas no menu',
      array_slice(NAV_TREE, array_search(['page', 'clientes'], NAV_TREE, true) + 1, 1),
      [['page', 'produtos']]);
// A tela é servida pelo proxy 'loja' — quem abre a página tem de poder ler o dado.
check('mesmos papéis do proxy que a serve', ACCESS['produtos'], ACCESS['loja']);

echo "\nClientes & Vendas e Produtos: os mesmos cinco papéis\n";
foreach (['admin', 'gestor', 'vendedor', 'midia', 'anuncios'] as $r) {
  check("$r abre a página Clientes & Vendas", role_can($r, 'clientes') && gestao_sub_can($r, 'clientes'), true);
  check("$r abre a página Produtos", role_can($r, 'produtos') && role_can($r, 'loja'), true);
  foreach (['gestao', 'vendas'] as $pagina) {
    check("$r NÃO tem Produtos como aba de $pagina", in_array('produtos', abas($pagina, $r), true), false);
    check("$r NÃO tem Tráfego × Vendas como aba de $pagina", in_array('trafego', abas($pagina, $r), true), false);
  }
}
check('ficha NÃO abre Produtos', role_can('ficha', 'produtos'), false);
foreach (['ficha'] as $r) {
  check("$r NÃO vê clientes", gestao_sub_can($r, 'clientes') || role_can($r, 'clientes'), false);
}

echo "\nGestão e Processos no menu (Plano 266)\n";
$vendasPos = array_search(['page', 'vendas'], NAV_TREE, true);
$depoisDeVendas = $vendasPos === false ? null : (NAV_TREE[$vendasPos + 1] ?? null);
check('Gestão é grupo abaixo de Vendas', $depoisDeVendas,
      ['group', 'Gestão', 'briefcase', ['gestao', 'metas', 'relatorios']]);
$fichaNoNav = array_values(array_filter(
  NAV_TREE,
  fn($item) => $item[0] === 'page' && ($item[1] ?? null) === 'ficha'
));
check('ficha fora do NAV_TREE', $fichaNoNav, []);
check('gestor vê Gestão',
      role_can('gestor', 'gestao') && role_can('gestor', 'metas') && role_can('gestor', 'relatorios'),
      true);
foreach (['vendedor', 'midia', 'anuncios', 'ficha'] as $r) {
  check("$r NÃO vê Gestão",
        role_can($r, 'gestao') || role_can($r, 'metas') || role_can($r, 'relatorios'),
        false);
}

// Plano 258: o operador reverteu a decisão do 257 para `anuncios` — "anúncio pode ver a
// receita sim". Mídia é o ÚNICO papel sem receita.
echo "\nReceita: gestão, vendedor e anúncios — mídia é o único sem\n";
foreach (['admin', 'gestor', 'vendedor', 'anuncios'] as $r) check("$r vê receita", pode_receita($r), true);
foreach (['midia', 'ficha'] as $r) check("$r NÃO vê receita", pode_receita($r), false);

// Plano 258: "nada de dinheiro" mudou — anuncios vê receita em Clientes & Vendas (acima);
// aqui é só o Financeiro (aba de Gestão), que continua fechado para todo mundo além de
// admin/gestor.
echo "\nO papel anuncios vê o grupo Tráfego inteiro, com receita, mas sem Financeiro\n";
check('organico', role_can('anuncios', 'organico'), true);
check('anúncios (Meta Ads)', role_can('anuncios', 'anuncios'), true);
check('espelho da loja (produtos/estoque)', role_can('anuncios', 'loja'), true);
check('sem Financeiro', gestao_sub_can('anuncios', 'financeiro'), false);
/* Plano 259: mídia e anúncios entravam na Gestão SÓ pela aba Produtos; com ela virando
   página, a Gestão sobrou só com o Financeiro — que nunca foi deles. */
check('sem a página Gestão (só sobrou o Financeiro)', role_can('anuncios', 'gestao'), false);
check('mídia também sem a página Gestão', role_can('midia', 'gestao'), false);
check('mas COM Produtos', role_can('anuncios', 'produtos') && role_can('midia', 'produtos'), true);
check('sem Relatórios', role_can('anuncios', 'relatorios'), false);
check('sem Metas', role_can('anuncios', 'metas'), false);
check('sem Cadastro', role_can('anuncios', 'cadastro'), false);
check('sem Administração', role_can('anuncios', 'admin'), false);
check('mídia também sem Financeiro', gestao_sub_can('midia', 'financeiro'), false);

// Plano 258 (pedido do operador): "ficha técnica tem que dar a opção de... ver a meta dos
// setores". api/producao.php:34 já gate por este recurso — só faltava o ACCESS.
echo "\nFicha vê as Metas dos setores\n";
check('ficha vê painel', role_can('ficha', 'painel'), true);
check('midia NÃO vê painel', role_can('midia', 'painel'), false);
check('anuncios NÃO vê painel', role_can('anuncios', 'painel'), false);

/* Plano 258 — sobras do 255: três checks de papel no front comparavam window.__ROLE (hoje
   um CSV de papéis novos) direto com nomes que não existem mais, em vez de usar temPapel()
   como app-shared.js manda. grep aqui é a trava para o próximo que copiar o padrão errado. */
echo "\nSobras do 255: nenhum check de papel usa window.__ROLE cru\n";
$appJsFiles = glob(__DIR__ . '/../web/app-*.js');
$comROLECru = [];
foreach ($appJsFiles as $f) {
  $c = (string) file_get_contents($f);
  if (str_contains($c, 'includes(window.__ROLE)') || preg_match('/window\.__ROLE\s*===/', $c)) {
    $comROLECru[] = basename($f);
  }
}
check('nenhum app-*.js compara window.__ROLE cru', $comROLECru, []);
foreach ([
  ['web/app-painel.js', 'PODE_FICHA'],
  ['web/app-ficha.js',  'PODE_AJUSTAR'],
  ['web/app-metas.js',  'isAdmin'],
] as [$rel, $nome]) {
  $c = (string) file_get_contents(__DIR__ . '/../' . $rel);
  preg_match('/const ' . preg_quote($nome, '/') . '\s*=.*?;/s', $c, $m);
  check("$rel: $nome usa temPapel(", str_contains($m[0] ?? '', 'temPapel('), true);
}

echo "\nNinguém caiu num relatório ao logar\n";
foreach (ROLES as $r) {
  $home = default_page_for($r);
  check("início de $r não é relatório/metas", in_array($home, ['relatorios.php', 'metas.php'], true), false);
}
/* Home única (03/09/2026): quem enxerga Clientes & Vendas cai LÁ ao logar e ao clicar
   no logo — antes anuncios/midia caíam no Orgânico e o vendedor, no Cadastro. */
check('início do anuncios', default_page_for('anuncios'), 'clientes.php');
check('início do midia',    default_page_for('midia'),    'clientes.php');
check('início do vendedor', default_page_for('vendedor'), 'clientes.php');
// ficha NÃO vê Clientes & Vendas — cai no Painel · Processos (Plano 266), nunca num 403.
check('início da ficha',    default_page_for('ficha'),    'painel.php');
// Plano 255: multi-papel por CSV — o papel novo tem de compor como qualquer outro.
check('CSV midia,anuncios vê tráfego', role_can('midia,anuncios', 'trafego'), true);
check('CSV vendedor,anuncios vê receita (pelo vendedor)', pode_receita('vendedor,anuncios'), true);
// Plano 258: anuncios passou a ver receita — o CSV com midia agora vê PELO anuncios.
check('CSV midia,anuncios vê receita (pelo anuncios)', pode_receita('midia,anuncios'), true);
check('midia sozinho NÃO vê receita', pode_receita('midia'), false);
check('CSV vendedor,anuncios vê tráfego (pelo anuncios)', role_can('vendedor,anuncios', 'trafego'), true);

echo "\nTodo papel é atribuível pela tela de Administração\n";
/* O papel `anuncios` nasceu INVISÍVEL: existia em ROLES e entrava por URL, mas os
   checkboxes de admin.php eram escritos à mão e não tinham caixinha para ele. Estes
   checks são a trava para o próximo papel — a tela agora varre ROLES, e um papel sem
   descrição apareceria com um travessão solto. */
foreach (ROLES as $r) {
  check("$r tem rótulo",    isset(ROLE_LABEL[$r]) && ROLE_LABEL[$r] !== '', true);
  check("$r tem descrição", isset(ROLE_DESC[$r])  && ROLE_DESC[$r]  !== '', true);
}
$admin = (string) file_get_contents(__DIR__ . '/../web/admin.php');
check('admin.php gera os checkboxes de ROLES (não escritos à mão)',
      str_contains($admin, 'foreach (ROLES as $r)'), true);
check('admin.php não tem papel fixo no HTML',
      (bool) preg_match('/value="(admin|gestor|vendedor|midia|ficha|anuncios)"[^>]*>\s*(Administrador|Gestor|Vendedor|Mídia|Ficha|Anúncios)/u', $admin), false);
foreach (ROLES as $r) {
  check("admin.php tem o crachá .b-$r", str_contains($admin, ".b-$r{"), true);
}
$js = (string) file_get_contents(__DIR__ . '/../web/app-admin.js');
check('app-admin.js pega os rótulos do servidor, não de um literal',
      str_contains($js, 'Object.assign(ROLE_LBL, data.role_label'), true);

echo $falhas ? "\n$falhas FALHA(S)\n" : "\nTudo certo.\n";
exit($falhas ? 1 : 0);
