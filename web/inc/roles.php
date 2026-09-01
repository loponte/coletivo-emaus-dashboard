<?php
/* inc/roles.php — fonte ÚNICA de verdade de papéis × acesso.
   Mexeu aqui, mudou em todo o painel (páginas, menu e proxy de dados). */

const ROLES = ['admin', 'analitico', 'loja', 'social', 'membro', 'vendedor', 'ficha', 'anuncios'];

const ROLE_LABEL = [
  'admin'     => 'Administrador',
  'analitico' => 'Analítico',
  'loja'      => 'Loja',
  'social'    => 'Social Media',
  'membro'    => 'Membro',
  'vendedor'  => 'Vendedor',
  'ficha'     => 'Ficha Técnica',
  // Plano 253: papel de quem toca mídia paga. Homônimo do RECURSO 'anuncios'
  // (a página de Meta Ads) — namespaces diferentes, sem colisão.
  'anuncios'  => 'Anúncios',
];

// recurso => papéis que podem acessar
const ACCESS = [
  'cadastro' => ['admin', 'loja', 'vendedor'],    // Plano 250: cliente + venda física no Bling
  'vendas'   => ['admin', 'analitico', 'loja', 'vendedor'],  // Plano 252: operação comercial e espelhos compartilhados
  'painel'   => ['admin', 'analitico', 'loja'],   // Plano 116: produção — quem gerencia a fábrica
  'organico' => ['admin', 'analitico', 'social', 'membro', 'anuncios'],
  'anuncios' => ['admin', 'analitico', 'social', 'anuncios'],
  'loja'     => ['admin', 'analitico', 'loja', 'social', 'vendedor', 'anuncios'],  // leitura (proxy) — social/anuncios usam no drill-down e na aba Produtos; vendedor usa no mirror de estoque
  'gestao'   => ['admin', 'analitico', 'loja', 'social', 'anuncios'],  // Plano 252: vendedor opera em Vendas. Plano 253: social e anuncios entram por Clientes & Vendas + Produtos (Tráfego×Vendas saiu daqui)
  /* Plano 253 (operador, 2026-09-01): Tráfego × Vendas deixou de ser aba de Gestão/Vendas
     e virou PÁGINA própria, no fim do grupo "Tráfego" do menu. O público é o mesmo que a
     aba tinha em GESTAO_TABS['trafego'], mais o papel novo `anuncios` — mudar de lugar não
     muda quem vê. Quem gate o dado é DATA_FILES['ga4'], que aponta para cá. */
  'trafego'  => ['admin', 'analitico', 'loja', 'social', 'anuncios'],
  'ficha'    => ['admin', 'analitico', 'ficha'],
  // Relatórios escritos (faturamento, conversão, desempenho de peça). Restrito ao
  // ANALÍTICO por decisão do operador em 03/08/2026 — nasceu com 'loja' junto e ele
  // cortou: relatório cruza faturamento, margem de conteúdo e comportamento de cliente,
  // e isso não é leitura de quem opera a loja. 'admin' fica porque é o dono do painel
  // (todo recurso o inclui); tirá-lo trancaria o próprio operador para fora.
  'relatorios' => ['admin', 'analitico'],
  // Plano 159: Metas saiu de dentro da Gestão e virou página. O público é
  // EXATAMENTE o que a aba tinha em GESTAO_TABS['metas'] — mover de lugar não pode
  // mudar quem vê. Ela aparece SOB "Relatórios" no menu (NAV_TREE) mas NÃO herda
  // ACCESS['relatorios'], que é só admin+analitico: agrupamento é apresentação,
  // permissão é aqui. Confirmado pelo operador em 03/08/2026: "metas continuam
  // para loja" — isto é requisito, não default provisório.
  'metas'      => ['admin', 'analitico', 'loja'],
  'studio'   => [],                               // OCULTO (não usado por ora) — some do menu e bloqueia URL. Reativar: ['admin','analitico','loja']
  'admin'    => ['admin'],
  // 'membro' vê só o Orgânico (Plano 047); no Plano 252, 'vendedor' opera Clientes,
  // Sugestões, Leads e Produtos em Vendas; 'ficha' vê só a Ficha Técnica (Plano 072).
];

// Plano 252: sub-recursos compartilhados por Gestão e Vendas. O recorte que o front
// aplica (app-gestao.js) TAMBÉM vale aqui. social = só tráfego; vendedor =
// clientes+sugestões+leads+produtos, todos pela página Vendas.
const GESTAO_SUB = [
  /* Plano 253 (operador, 2026-09-01): "clientes e vendas todos podem ver" — admin,
     analítico, loja, vendedor, social (mídia) e anuncios. O que separa os dois grupos
     não é mais a ABA, é o DINHEIRO: quem vê receita sai de pode_receita(), abaixo. */
  'clientes' => ['admin', 'analitico', 'loja', 'vendedor', 'social', 'anuncios'],
  // 'metas' e 'cupons' saíram no plano 159 — viraram ACCESS['metas'], porque
  // deixaram de ser sub-abas da Gestão.
  // Plano 253: o dado do Tráfego×Vendas agora entra por ACCESS['trafego'] (DATA_FILES),
  // e esta linha é a segunda tranca de api/data.php — as duas listas andam juntas.
  'ga4'      => ['admin', 'analitico', 'loja', 'social', 'anuncios'],
  // Planos 223/224: as duas listas de contato. Mesmos papéis de 'clientes' — quem vê
  // cliente vê quem chamar. `social` fica de fora: ele só tem a aba de tráfego.
  'sugestoes' => ['admin', 'analitico', 'loja', 'vendedor'],
  'leads'     => ['admin', 'analitico', 'loja', 'vendedor'],
  // Plano 248 herda a decisão do 242: dado financeiro tem o mesmo público de
  // Relatórios. Se o operador quiser abrir para `loja`, a mudança fica nesta linha.
  'financeiro' => ['admin', 'analitico'],
  // Plano 111. INATIVO E OCULTO desde 2026-07-21 (decisão do operador): a visão de
  // produção virou a página "Processos" (recurso 'painel'). Lista vazia = some do menu
  // E bloqueia o acesso — mesmo idioma do ACCESS['studio']. Reativar: ['admin','analitico','loja']
  // (e devolver 'processos' a GES_TABS_VALIDAS em app-gestao.js).
  'processos' => [],
];

function gestao_sub_can(string $role, string $sub): bool {
  return in_array($role, GESTAO_SUB[$sub] ?? [], true);
}

// Plano 117: abas da Gestão, agora itens da sidebar. Plano 252: a definição e os
// papéis servem às duas páginas, Gestão e Vendas. [chave, rótulo, ícone, papéis].
// A lista de papéis REPRODUZ exatamente a visibilidade que o front já aplicava
// via ROLE_GES_TABS (app-gestao.js) — este plano NÃO muda permissão, só onde o menu aparece.
const GESTAO_TABS = [
  ['clientes',  'Clientes & Vendas', 'users',       ['admin', 'analitico', 'loja', 'vendedor', 'social', 'anuncios']],
  // Planos 223/224: adjacentes a Clientes de propósito — as três respondem "com quem
  // falar". Sugestões = quem JÁ comprou e sumiu; Leads = quem NUNCA converteu.
  ['sugestoes', 'Sugestões de WhatsApp', 'message-circle', ['admin', 'analitico', 'loja', 'vendedor']],
  ['leads',     'Leads',             'user-plus',   ['admin', 'analitico', 'loja', 'vendedor']],
  // 'metas' saiu para metas.php no plano 159 (2026-08-03). NÃO devolva aqui: seriam
  // duas telas com o mesmo localStorage de meta anual, divergindo sem ninguém ver.
  // 'trafego' saiu no plano 253 (2026-09-01): virou a PÁGINA trafego.php, no fim do
  // grupo "Tráfego" do menu. Mesma razão do 'metas' — devolvê-la aqui daria duas
  // telas com o mesmo estado de janela/categoria. Papéis agora em ACCESS['trafego'].
  ['produtos',  'Produtos',          'boxes',       ['admin', 'analitico', 'loja', 'vendedor', 'social', 'anuncios']],
  ['financeiro', 'Financeiro',       'wallet',      ['admin', 'analitico']],
  // INATIVO E OCULTO (2026-07-21) — virou a página "Processos". Papéis vazios = não
  // aparece na sidebar. Ver a nota em GESTAO_SUB['processos'] para reativar.
  ['processos', 'Processos',         'factory',     []],
];

// Plano 252: quais abas cada página oferece. A ordem final continua sendo a de
// GESTAO_TABS, fonte única dos rótulos, ícones e papéis.
const PAGINA_TABS = [
  // Plano 253: 'trafego' saiu das duas — a página trafego.php é o único lugar dele agora.
  'gestao' => ['clientes', 'produtos', 'financeiro'],
  'vendas' => ['clientes', 'sugestoes', 'leads', 'produtos'],
];

/** abas da página visíveis para o papel, na ordem de GESTAO_TABS */
function tabs_for_page_role(string $pagina, string $role): array {
  $out = [];
  foreach (GESTAO_TABS as [$k, $label, $ico, $papeis]) {
    if (in_array($k, PAGINA_TABS[$pagina] ?? [], true)
        && in_array($role, $papeis, true)) $out[] = [$k, $label, $ico];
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
// 2026-07-21: 'organico' passou para o topo — o operador quer cair no Tráfego/Orgânico
// ao entrar. Papel sem Orgânico continua caindo na próxima permitida (loja/vendedor →
// Cadastro pelo Plano 250, ficha → Ficha Técnica).
const PAGE_META = [
  'organico' => ['index.php',    'Orgânico',       'gauge'],
  'anuncios' => ['anuncios.php', 'Anúncios',       'megaphone'],
  // Plano 253: depois de Anúncios aqui e por ÚLTIMO no NAV_TREE — a ordem daqui só
  // decide a página inicial, e social/anuncios continuam caindo no Orgânico.
  'trafego'  => ['trafego.php',  'Tráfego × Vendas', 'trending-up'],
  // Plano 250: depois de Anúncios para vendedor cair aqui sem mudar o início do admin.
  'cadastro' => ['cadastro.php', 'Cadastro',       'user-plus'],
  // Plano 252: depois de Cadastro preserva a página inicial decidida no Plano 250.
  'vendas'   => ['vendas.php',   'Vendas',         'shopping-cart'],
  // 'loja' => ['loja.php', 'Loja Integrada', 'shopping-bag'], — APOSENTADA (Plano 028): unificada na Gestão. ACCESS['loja'] fica (proxy de dados); apagar loja.php só depois dos Planos 029/030.
  'gestao'   => ['gestao.php',   'Gestão',         'boxes'],
  // era "Painel Geral" (Plano 116); renomeado para Processos em 2026-07-21 — o arquivo
  // continua painel.php (links/favoritos existentes não quebram).
  // 2026-08-28 (operador): rótulo "Metas dos setores", agora dentro de Relatórios — arquivo continua painel.php.
  'painel'   => ['painel.php',   'Metas dos setores', 'factory'],
  'ficha'    => ['ficha.php',    'Ficha Técnica',  'clipboard-list'],
  'studio'   => ['studio.php',   'Studio',         'palette'],
  'admin'    => ['admin.php',    'Administração',  'shield'],
  // Fica por ÚLTIMO de propósito: default_page_for pega a primeira permitida, e
  // relatório é leitura ocasional — ninguém deve cair aqui ao logar.
  'relatorios' => ['relatorios.php', 'Da loja',     'file-text'],
  // Também por último: relatório e meta são leitura ocasional, ninguém deve cair
  // aqui ao logar. (default_page_for pega a PRIMEIRA permitida.)
  'metas'      => ['metas.php',      'Metas',       'target'],
];

// Plano 117: agrupamento da sidebar. Cada item é ['page', <chave de PAGE_META>]
// ou ['group', <rótulo>, <ícone>, [<chaves de PAGE_META>]]. Um grupo só aparece
// se pelo menos um filho for permitido ao papel. Isto é APRESENTAÇÃO — a
// permissão continua saindo de ACCESS. PAGE_META NÃO muda de forma.
const NAV_TREE = [
  ['page',  'cadastro'], // Plano 250: primeira ação do vendedor no menu.
  // Plano 253 (operador, 2026-09-01): "o tráfego x vendas tem que estar em tráfego
  // abaixo de todos" — por isso 'trafego' é o ÚLTIMO filho do grupo.
  ['group', 'Tráfego', 'trending-up', ['organico', 'anuncios', 'trafego']],
  ['page',  'vendas'],   // Plano 252: imediatamente antes de Gestão.
  ['page',  'gestao'],
  // Plano 159: grupo de APRESENTAÇÃO. Um grupo só aparece se ao menos um filho for
  // permitido — para o papel `loja`, ele aparece com só "Metas" dentro, que é o
  // comportamento certo. O rótulo da PÁGINA relatorios.php virou "Publicados" para
  // o menu não ler "Relatórios › Relatórios".
  // Plano 228 (operador, 2026-08-13): "Metas" passa a vir ANTES de "Da loja".
  // Plano 245 (operador, 2026-08-28): "Metas dos setores" (painel.php) entra entre Metas e Da loja.
  // ⚠️ Trocar a ordem AQUI é seguro; trocar em PAGE_META NÃO seria. É de lá que
  // default_page_for() tira a página inicial (a primeira permitida ao papel), e
  // as duas estão no fim daquela lista de propósito para ninguém cair num
  // relatório ao logar. Ver o comentário nas linhas 109-114.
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
  'ga4'       => 'trafego',  // tráfego GA4 × vendas por produto (Plano 040) — Plano 253: saiu da Gestão, virou página própria
];

function role_can(string $role, string $resource): bool {
  return in_array($role, ACCESS[$resource] ?? [], true);
}

/* ============ Quem vê DINHEIRO em Clientes & Vendas (Plano 253) ============
   Decisão do operador em 2026-09-01: a aba abriu para mídia (`social`) e para o papel
   novo `anuncios`, mas "sem a parte de ver a receita" — eles ficam com clientes,
   sugestões e TICKET MÉDIO, sem faturamento, total gasto por cliente ou valor de pedido.

   Não virou sub-recurso em GESTAO_SUB porque não é um lugar do menu, é um recorte DENTRO
   de uma tela que os dois grupos veem igual. Um só ponto de verdade, dois consumidores:
   api/clientes.php (que apaga os campos antes de responder) e nav_script() (que publica
   window.__RECEITA para o front esconder as colunas). Esconder no front sem apagar no
   back seria só um cadeado desenhado. */
function pode_receita(string $role): bool {
  return in_array($role, ['admin', 'analitico', 'loja', 'vendedor'], true);
}

/** Plano 252: portão comum das APIs consumidas pelas duas páginas. */
function pode_gestao_ou_vendas(string $role): bool {
  return role_can($role, 'gestao') || role_can($role, 'vendas');
}

/* ============ Recursos de DONO (decisão do operador, 2026-08-13) ============
   A Administração inteira é do dono do painel. Para os demais admins ela some do
   menu e não abre nem digitando a URL.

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
