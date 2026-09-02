<?php
/* inc/roles.php — fonte ÚNICA de verdade de papéis × acesso.
   Mexeu aqui, mudou em todo o painel (páginas, menu e proxy de dados).

   Plano 255 (operador, 31/08/2026): os papéis viraram QUATRO + produção —
     admin    → vê tudo; a Administração (usuários) continua SÓ DO DONO (RECURSOS_SO_DONO);
     gestor   → vê e mexe em tudo, MENOS usuários;
     vendedor → Cadastro, Clientes & Vendas e a página Vendas;
     midia    → somente o Tráfego (Orgânico + Anúncios);
     ficha    → Ficha Técnica e Produção (o operador não citou, mas a produção usa — fica).
   E um usuário pode ter MAIS DE UM papel: `users.role` aceita CSV ("vendedor,midia") e
   todo portão responde "algum dos papéis pode?". Papéis antigos são traduzidos em runtime
   (ROLE_LEGADO) — nenhuma migração de banco: em 31/08 os 8 usuários reais eram todos admin. */

/* Plano 257 (operador, 01/09/2026): `anuncios` é quem toca mídia PAGA. Vê o grupo
   Tráfego inteiro, Produtos e Clientes & Vendas — esta última "para ver o ticket médio",
   sem faturamento. Homônimo do RECURSO 'anuncios' (a página de Meta Ads); namespaces
   diferentes, sem colisão. */
const ROLES = ['admin', 'gestor', 'vendedor', 'midia', 'ficha', 'anuncios'];

// papel antigo => papel novo (tradução em runtime; banco e sessões velhas continuam valendo)
const ROLE_LEGADO = [
  'analitico' => 'gestor',
  'loja'      => 'gestor',
  'social'    => 'midia',
  'membro'    => 'midia',
];

const ROLE_LABEL = [
  'admin'    => 'Administrador',
  'gestor'   => 'Gestor',
  'vendedor' => 'Vendedor',
  'midia'    => 'Mídia',
  'ficha'    => 'Ficha Técnica',
  'anuncios' => 'Anúncios',
];

/* Plano 257 — o que cada papel enxerga, em uma linha. Fonte ÚNICA do texto: a tela de
   Administração monta os checkboxes E a legenda do rodapé a partir DAQUI, varrendo ROLES.

   Por que isto virou constante: as duas listas estavam escritas à mão em admin.php, e o
   papel `anuncios` nasceu invisível — existia em ROLES, entrava por URL, e não tinha
   caixinha para marcar. A descrição da mídia também já estava mentindo ("só o Tráfego")
   depois que ela ganhou Clientes & Vendas e Produtos. Papel novo agora aparece sozinho;
   quem esquecer de descrevê-lo é pego por deploy/test-papeis-trafego.php. */
/* Cada uma começa por VERBO: a legenda do rodapé as encadeia depois do nome do papel
   ("mídia vê Tráfego…"), então uma descrição sem verbo deixa a frase manca. */
// Plano 258: descrições ajustadas ao pedido do operador sobre o print da Administração.
const ROLE_DESC = [
  'admin'    => 'vê e mexe em tudo, e cadastra usuários (só o dono)',
  'gestor'   => 'vê e mexe em tudo, menos usuários',
  'vendedor' => 'cria no Cadastro, vê e mexe em Clientes & Vendas e em Vendas, vê tudo de Produtos',
  'midia'    => 'vê Tráfego, Produtos e Clientes & Vendas — sem receita',
  'ficha'    => 'cria, salva, imprime e muda a Ficha e o processo; vê as Metas dos setores',
  'anuncios' => 'vê Tráfego, Produtos e Clientes & Vendas — com receita',
];

/** CSV de papéis (com legado e lixo) -> lista normalizada de papéis VÁLIDOS, sem repetição. */
function roles_de(string $role): array {
  $out = [];
  foreach (explode(',', $role) as $r) {
    $r = trim($r);
    $r = ROLE_LEGADO[$r] ?? $r;
    if ($r !== '' && in_array($r, ROLES, true) && !in_array($r, $out, true)) $out[] = $r;
  }
  return $out;
}

/** o usuário (CSV) tem ALGUM dos papéis pedidos? — para os poucos portões fora do ACCESS */
function tem_papel(string $role, array $quais): bool {
  return (bool) array_intersect(roles_de($role), $quais);
}

/** rótulo humano do CSV ("Vendedor + Mídia") — user_chip e tela 403 */
function role_label(string $role): string {
  $labels = array_map(fn($r) => ROLE_LABEL[$r], roles_de($role));
  return $labels ? implode(' + ', $labels) : $role;
}

// recurso => papéis que podem acessar
const ACCESS = [
  'cadastro' => ['admin', 'gestor', 'vendedor'],   // Plano 250: cliente + venda física no Bling
  // Plano 255: Clientes & Vendas virou PÁGINA própria (abaixo de Cadastro no menu) — e saiu
  // das páginas Gestão e Vendas (ver PAGINA_TABS).
  /* Plano 257: "o clientes e vendas todos podem ver" — mídia e anúncios entram. O que os
     separa dos outros não é mais a PÁGINA, é o DINHEIRO: ver pode_receita(), abaixo. */
  'clientes' => ['admin', 'gestor', 'vendedor', 'midia', 'anuncios'],
  'vendas'   => ['admin', 'gestor', 'vendedor'],   // Plano 259: sobraram Sugestões e Leads
  // Plano 258: ficha também vê as Metas dos setores (pedido do operador).
  // api/producao.php:34 já gate por este recurso.
  'painel'   => ['admin', 'gestor', 'ficha'],
  'organico' => ['admin', 'gestor', 'midia', 'anuncios'],
  'anuncios' => ['admin', 'gestor', 'midia', 'anuncios'],
  // Plano 257: mídia e anúncios passaram a ver Produtos, e a página é servida por este proxy.
  'loja'     => ['admin', 'gestor', 'vendedor', 'midia', 'anuncios'],   // leitura (proxy) — Produtos/estoque
  /* Plano 259 (operador, 02/09/2026): "produtos tem que sair do vendas e gestão e ir para
     baixo de clientes e vendas, as permissões continuam as mesmas". Virou PÁGINA própria,
     como o 255 fez com 'clientes' e o 257 com 'trafego'. A lista é a MESMA de 'loja' acima
     (o proxy que serve a tela) — mudou uma, mude a outra; test-papeis-trafego.php compara. */
  'produtos' => ['admin', 'gestor', 'vendedor', 'midia', 'anuncios'],
  /* Plano 257: Tráfego×Vendas saiu daqui (virou página 'trafego'). Plano 259: Produtos
     também — sobrou o Financeiro, e com ele mídia e anúncios saem da Gestão (entravam SÓ
     por Produtos; o Financeiro nunca foi deles). */
  'gestao'   => ['admin', 'gestor'],
  /* Plano 257 (operador): "o tráfego x vendas tem que estar em tráfego abaixo de todos".
     Deixou de ser aba de Gestão/Vendas e virou PÁGINA, último filho do grupo "Tráfego".
     Quem gate o DADO é DATA_FILES['ga4'], que aponta para cá. */
  'trafego'  => ['admin', 'gestor', 'midia', 'anuncios'],
  'ficha'    => ['admin', 'gestor', 'ficha'],
  // Relatórios escritos: gestor "vê tudo menos usuários" (Plano 255) — herdou o lugar do analítico.
  'relatorios' => ['admin', 'gestor'],
  'metas'      => ['admin', 'gestor'],
  'studio'   => [],                                // OCULTO (não usado) — some do menu e bloqueia URL
  'admin'    => ['admin'],                         // + trava do DONO em RECURSOS_SO_DONO, abaixo
];

// Plano 252: sub-recursos compartilhados pelas páginas de abas (Gestão/Vendas/Clientes).
const GESTAO_SUB = [
  'clientes'  => ['admin', 'gestor', 'vendedor', 'midia', 'anuncios'],
  'ga4'       => ['admin', 'gestor', 'midia', 'anuncios'],
  'sugestoes' => ['admin', 'gestor', 'vendedor'],
  'leads'     => ['admin', 'gestor', 'vendedor'],
  'financeiro' => ['admin', 'gestor'],
  // INATIVO E OCULTO desde 2026-07-21: virou a página "Processos". Lista vazia = some do
  // menu E bloqueia. Reativar: ['admin','gestor'] (e devolver em app-gestao.js).
  'processos' => [],
];

function gestao_sub_can(string $role, string $sub): bool {
  return tem_papel($role, GESTAO_SUB[$sub] ?? []);
}

// Plano 117/252: definição única das abas (rótulo, ícone, papéis) das páginas de abas.
const GESTAO_TABS = [
  ['clientes',  'Clientes & Vendas', 'users',       ['admin', 'gestor', 'vendedor', 'midia', 'anuncios']],
  ['sugestoes', 'Sugestões de WhatsApp', 'message-circle', ['admin', 'gestor', 'vendedor']],
  ['leads',     'Leads',             'user-plus',   ['admin', 'gestor', 'vendedor']],
  // 'metas' saiu para metas.php no plano 159. NÃO devolva aqui.
  /* Plano 257: 'trafego' CONTINUA aqui — esta lista é a definição das abas (rótulo,
     ícone, papéis), e quem decide onde cada uma aparece é PAGINA_TABS. Ela saiu de
     'gestao' e de 'vendas' e ganhou página própria, exatamente como o 255 fez com
     'clientes'. Apagar a linha faria tabs_for_page_role('trafego') devolver vazio e o
     item do menu perderia rótulo, ícone e a chave de aba que marca o ativo. */
  ['trafego',   'Tráfego × Vendas',  'trending-up', ['admin', 'gestor', 'midia', 'anuncios']],
  /* Plano 259: 'produtos' virou página própria e continua AQUI pelo mesmo motivo que
     'trafego' (rótulo, ícone e a chave de aba que marca o ativo saem desta lista). */
  ['produtos',  'Produtos',          'boxes',       ['admin', 'gestor', 'vendedor', 'midia', 'anuncios']],
  ['financeiro', 'Financeiro',       'wallet',      ['admin', 'gestor']],
  ['processos', 'Processos',         'factory',     []],   // inativo — ver GESTAO_SUB
];

// Plano 252/255: quais abas cada página oferece. A ordem final é a de GESTAO_TABS.
// Plano 255: 'clientes' é página própria com UMA aba; saiu de gestao e de vendas.
// Plano 257: 'trafego' saiu das duas e ganhou página própria — de UMA aba, como
// 'clientes' já era. nav_script() renderiza página de aba única como link direto.
// Plano 259: 'produtos' saiu das duas e ganhou página própria, de UMA aba — mesmo
// movimento. Gestão ficou só com o Financeiro; Vendas, com Sugestões e Leads.
const PAGINA_TABS = [
  'clientes' => ['clientes'],
  'trafego'  => ['trafego'],
  'produtos' => ['produtos'],
  'gestao'   => ['financeiro'],
  'vendas'   => ['sugestoes', 'leads'],
];

/** abas da página visíveis para o papel (CSV ok), na ordem de GESTAO_TABS */
function tabs_for_page_role(string $pagina, string $role): array {
  $out = [];
  foreach (GESTAO_TABS as [$k, $label, $ico, $papeis]) {
    if (in_array($k, PAGINA_TABS[$pagina] ?? [], true)
        && tem_papel($role, $papeis)) $out[] = [$k, $label, $ico];
  }
  return $out;
}

/** compatibilidade com os consumidores anteriores ao Plano 252 */
function gestao_tabs_for_role(string $role): array {
  return tabs_for_page_role('gestao', $role);
}

// recurso => [arquivo, rótulo, ícone lucide]
// ⚠️ A ORDEM aqui define só a PÁGINA INICIAL (default_page_for pega a primeira
// permitida ao papel). A ordem do MENU vive no NAV_TREE, abaixo.
// 2026-07-21: 'organico' no topo — admin/gestor/mídia caem no Tráfego/Orgânico ao entrar;
// vendedor cai em Cadastro (Plano 250); ficha em Ficha Técnica.
const PAGE_META = [
  'organico' => ['index.php',    'Orgânico',       'gauge'],
  'anuncios' => ['anuncios.php', 'Anúncios',       'megaphone'],
  // Plano 257: aqui a ordem só decide a página inicial — mídia e anúncios continuam
  // caindo no Orgânico. A posição no MENU é o NAV_TREE, abaixo.
  'trafego'  => ['trafego.php',  'Tráfego × Vendas', 'trending-up'],
  'cadastro' => ['cadastro.php', 'Cadastro',       'user-plus'],
  // Plano 255: página própria; depois de Cadastro para o vendedor continuar caindo lá.
  'clientes' => ['clientes.php', 'Clientes & Vendas', 'users'],
  // Plano 259: página própria, logo abaixo de Clientes & Vendas (pedido do operador).
  // Depois de 'cadastro' e 'clientes' para o vendedor continuar caindo no Cadastro.
  'produtos' => ['produtos.php', 'Produtos',       'boxes'],
  'vendas'   => ['vendas.php',   'Vendas',         'shopping-cart'],
  'gestao'   => ['gestao.php',   'Gestão',         'boxes'],
  // Plano 258: 'ficha' antes de 'painel' de propósito — ficha ganhou o recurso 'painel'
  // (vê as Metas dos setores), e a ORDEM aqui decide a página inicial. Com 'painel' antes,
  // default_page_for('ficha') cairia em painel.php em vez de ficha.php, quebrando o
  // comentário acima ("ficha em Ficha Técnica") e o guard de
  // deploy/test-papeis-trafego.php ("ninguém cai num relatório ao logar").
  'ficha'    => ['ficha.php',    'Ficha Técnica',  'clipboard-list'],
  'painel'   => ['painel.php',   'Metas dos setores', 'factory'],
  'studio'   => ['studio.php',   'Studio',         'palette'],
  'admin'    => ['admin.php',    'Administração',  'shield'],
  // Por último de propósito: relatório/meta são leitura ocasional — ninguém cai aqui ao logar.
  'relatorios' => ['relatorios.php', 'Da loja',     'file-text'],
  'metas'      => ['metas.php',      'Metas',       'target'],
];

// Plano 117: agrupamento da sidebar (APRESENTAÇÃO — permissão sai de ACCESS).
// Plano 255 (print do operador): Clientes & Vendas logo abaixo de Cadastro.
const NAV_TREE = [
  ['page',  'cadastro'],
  ['page',  'clientes'],
  // Plano 259 (operador): "produtos ... ir para baixo de clientes e vendas".
  ['page',  'produtos'],
  // Plano 257 (operador): "o tráfego x vendas tem que estar em tráfego abaixo de
  // todos" — por isso 'trafego' é o ÚLTIMO filho do grupo.
  ['group', 'Tráfego', 'trending-up', ['organico', 'anuncios', 'trafego']],
  ['page',  'vendas'],
  ['page',  'gestao'],
  ['group', 'Relatórios', 'file-text', ['metas', 'painel', 'relatorios']],
  ['page',  'ficha'],
  ['page',  'studio'],
  ['page',  'admin'],
];

// f= do proxy de dados => recurso exigido
const DATA_FILES = [
  'dashboard' => 'organico',
  'ads'       => 'anuncios',
  'loja'      => 'loja',
  'ga4'       => 'trafego',  // tráfego GA4 × vendas por produto (Plano 040) — Plano 257: página própria
];

function role_can(string $role, string $resource): bool {
  return tem_papel($role, ACCESS[$resource] ?? []);
}

/* ============ Quem vê DINHEIRO em Clientes & Vendas (Plano 257/258) ============
   Decisão do operador em 2026-09-01 (plano 257): a página abriu para mídia e para o
   papel novo `anuncios`, mas "sem a parte de ver a receita" — eles ficam com clientes,
   sugestões por cliente e TICKET MÉDIO, sem faturamento, total gasto ou valor de pedido.

   Plano 258 (mesmo dia, sobre o print da Administração): o operador REVERTEU a parte de
   `anuncios` — "anúncio pode ver a receita sim". Mídia continua o ÚNICO papel sem receita.

   Não virou sub-recurso em GESTAO_SUB porque não é um lugar do menu: é um recorte DENTRO
   de uma tela que os dois grupos veem igual. Um só ponto de verdade, dois consumidores:
   api/clientes.php (que APAGA os campos antes de responder) e nav_script() (que publica
   window.__RECEITA para o front esconder as colunas). Esconder no front sem apagar no
   back seria só um cadeado desenhado; apagar sem esconder deixaria "R$ 0,00" na tela. */
function pode_receita(string $role): bool {
  return tem_papel($role, ['admin', 'gestor', 'vendedor', 'anuncios']);
}

/** Plano 252/255: portão comum das APIs consumidas pelas páginas de abas
    (clientes/contatos/correlacao servem Gestão, Vendas E a página Clientes & Vendas). */
function pode_gestao_ou_vendas(string $role): bool {
  return role_can($role, 'gestao') || role_can($role, 'vendas') || role_can($role, 'clientes')
      || role_can($role, 'trafego');   // Plano 257: a página do Tráfego×Vendas usa o mesmo app-gestao.js
}

/* ============ Recursos de DONO (decisão do operador, 2026-08-13) ============
   A Administração inteira é do dono do painel. Para os demais admins ela some do
   menu e não abre nem digitando a URL. Plano 255 mantém: "admin adiciona usuários"
   continua significando O DONO — os outros admins veem tudo, menos esta página.

   Por que não deu para resolver só no ACCESS acima: aquele mapa é papel → recurso, e
   "dono" não é um papel — é uma IDENTIDADE (o OWNER_EMAIL do painel-config.php). Criar
   um papel `dono` seria pior: todo papel novo se espalha por ACCESS, GESTAO_SUB,
   ROLE_LABEL e pela tela de usuários, e ainda daria para atribuí-lo a outra pessoa pela
   própria Administração — exatamente o que esta regra existe para impedir.

   Então `admin` continua listado em ACCESS (o papel segue sendo pré-requisito) e ganha
   este segundo portão por identidade. Quem decide de verdade é pode_recurso(), abaixo. */
const RECURSOS_SO_DONO = ['admin'];

/** O e-mail do DONO, do painel-config.php. Vazio = não configurado. */
function owner_email(): string {
  return norm_email((string)($GLOBALS['CFG']['OWNER_EMAIL'] ?? ''));
}

function usuario_eh_dono(array $me): bool {
  $owner = owner_email();
  /* ⚠️ Sem dono configurado, NINGUÉM é dono. O contrário (`'' === ''`) daria verdadeiro
     para qualquer sessão sem e-mail e abriria a Administração para todos — uma falha de
     configuração tem de FECHAR a porta, não escancará-la. */
  return $owner !== '' && norm_email((string)($me['email'] ?? '')) === $owner;
}

/** A pergunta completa: este USUÁRIO (papel + identidade) pode este recurso?
    Use esta, não role_can(), sempre que houver um $me em mãos — role_can sozinha
    não enxerga identidade e liberaria a Administração para todo admin. */
function pode_recurso(array $me, string $resource): bool {
  if (!role_can((string)($me['role'] ?? ''), $resource)) return false;
  if (in_array($resource, RECURSOS_SO_DONO, true)) return usuario_eh_dono($me);
  return true;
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
