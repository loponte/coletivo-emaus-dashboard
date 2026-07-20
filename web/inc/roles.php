<?php
/* inc/roles.php — fonte ÚNICA de verdade de papéis × acesso.
   Mexeu aqui, mudou em todo o painel (páginas, menu e proxy de dados). */

const ROLES = ['admin', 'analitico', 'loja', 'social', 'membro', 'vendedor', 'ficha'];

const ROLE_LABEL = [
  'admin'     => 'Administrador',
  'analitico' => 'Analítico',
  'loja'      => 'Loja',
  'social'    => 'Social Media',
  'membro'    => 'Membro',
  'vendedor'  => 'Vendedor',
  'ficha'     => 'Ficha Técnica',
];

// recurso => papéis que podem acessar
const ACCESS = [
  'painel'   => ['admin', 'analitico', 'loja'],   // Plano 116: produção — quem gerencia a fábrica
  'organico' => ['admin', 'analitico', 'social', 'membro'],
  'anuncios' => ['admin', 'analitico', 'social'],
  'loja'     => ['admin', 'analitico', 'loja', 'social', 'vendedor'],  // leitura (proxy) — social usa no drill-down; vendedor usa no mirror de estoque (Produtos)
  'gestao'   => ['admin', 'analitico', 'loja', 'social', 'vendedor'],  // social vê só Tráfego×Vendas; vendedor vê só Clientes&Vendas+Produtos (filtro no front, Plano 064)
  'ficha'    => ['admin', 'analitico', 'ficha'],
  'studio'   => [],                               // OCULTO (não usado por ora) — some do menu e bloqueia URL. Reativar: ['admin','analitico','loja']
  'admin'    => ['admin'],
  // 'membro' vê só o Orgânico (Plano 047); 'vendedor' vê só Clientes&Vendas+Produtos dentro da Gestão (Plano 064); 'ficha' vê só a Ficha Técnica (Plano 072)
];

// Sub-recursos da Gestão: o recorte que o front aplica (ROLE_GES_TABS,
// app-gestao.js) TAMBÉM vale aqui. social = só tráfego; vendedor = clientes+produtos.
const GESTAO_SUB = [
  'clientes' => ['admin', 'analitico', 'loja', 'vendedor'],
  'metas'    => ['admin', 'analitico', 'loja'],
  'cupons'   => ['admin', 'analitico', 'loja'],
  'ga4'      => ['admin', 'analitico', 'loja', 'social'],
  'processos' => ['admin', 'analitico', 'loja'],   // Plano 111: relatórios de produção
];

function gestao_sub_can(string $role, string $sub): bool {
  return in_array($role, GESTAO_SUB[$sub] ?? [], true);
}

// recurso => [arquivo, rótulo, ícone lucide]
const PAGE_META = [
  'painel'   => ['painel.php',   'Painel Geral',   'layout-dashboard'],   // Plano 116
  'organico' => ['index.php',    'Orgânico',       'gauge'],
  'anuncios' => ['anuncios.php', 'Anúncios',       'megaphone'],
  // 'loja' => ['loja.php', 'Loja Integrada', 'shopping-bag'], — APOSENTADA (Plano 028): unificada na Gestão. ACCESS['loja'] fica (proxy de dados); apagar loja.php só depois dos Planos 029/030.
  'gestao'   => ['gestao.php',   'Gestão',         'boxes'],
  'ficha'    => ['ficha.php',    'Ficha Técnica',  'clipboard-list'],
  'studio'   => ['studio.php',   'Studio',         'palette'],
  'admin'    => ['admin.php',    'Administração',  'shield'],
];

// f= do proxy de dados => recurso exigido
const DATA_FILES = [
  'dashboard' => 'organico',
  'ads'       => 'anuncios',
  'loja'      => 'loja',
  'ga4'       => 'gestao',   // tráfego GA4 × vendas por produto (Plano 040) — vive na Gestão
];

function role_can(string $role, string $resource): bool {
  return in_array($role, ACCESS[$resource] ?? [], true);
}

/** páginas (recursos) que o papel enxerga, na ordem do menu */
function pages_for_role(string $role): array {
  $out = [];
  foreach (PAGE_META as $res => $_meta) {
    if (role_can($role, $res)) $out[] = $res;
  }
  return $out;
}

/** primeira página permitida — destino padrão após login */
function default_page_for(string $role): string {
  $pages = pages_for_role($role);
  if (!$pages) return 'membro.php';
  return PAGE_META[$pages[0]][0];
}
