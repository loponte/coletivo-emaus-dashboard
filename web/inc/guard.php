<?php
/* inc/guard.php — coloque no TOPO de cada página protegida:
     require __DIR__ . '/inc/guard.php';
     $me = require_role('ficha');           // ou 'organico','anuncios','loja','admin'
   Redireciona pro login se não autenticado; 403 se o papel não permite. */

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/shell.php';

function require_login(): array {
  $u = current_user();
  if (!$u) { header('Location: /login.php'); exit; }
  return $u;
}

function require_role(string $resource): array {
  $u = require_login();
  /* Plano 260: pode_recurso() continua sendo a função comum de acesso por papel;
     não há mais portão de identidade para a Administração. */
  if (!pode_recurso($u, $resource)) { render_403($u); exit; }
  return $u;
}

/** injeta no HTML o contexto de papel p/ o JS (menu ciente de papel + identidade + csrf).
    Chame logo antes de <script src="app-shared.js">.
    Plano 117: window.__NAV virou uma ÁRVORE de objetos (antes era array de
    tuplas [href,label,ico,key]). Cada nó: {href,label,ico,key} para página, ou
    {label,ico,children:[...]} para grupo. Grupo sem filho permitido é omitido. */
function nav_script(array $me): void {
  $role = $me['role'];

  /* Plano 260: pode_recurso() filtra cada item pelo papel do usuário; todo admin vê
     Administração, enquanto gestor e demais continuam sem o item. */
  $noPagina = function (string $res) use ($me): ?array {
    if (!isset(PAGE_META[$res]) || !pode_recurso($me, $res)) return null;
    [$file, $label, $ico] = PAGE_META[$res];
    $no = ['href' => $file, 'label' => $label, 'ico' => $ico, 'key' => $res];

    /* Plano 255: página de abas em que o papel só enxerga UMA vira link direto — um filho
       único repetindo o rótulo do pai ("Clientes & Vendas › Clientes & Vendas") seria ruído.
       Plano 257: o colapso mora AQUI, e não só no laço de páginas do NAV_TREE, porque
       'trafego' é filho de GRUPO — passava batido e ficava sem `?tab=`/chave de aba.
       Ele usa o rótulo e o ícone DA ABA: sem isso a mídia, que só enxerga Produtos dentro
       da Gestão, via um item escrito "Gestão" que abria Produtos. E a CHAVE vira sempre
       `pagina:aba`, que é a forma que app-gestao.js manda para buildTopNav() marcar o
       ativo — com a chave da página, o item colapsado nunca acendia. */
    if (isset(PAGINA_TABS[$res])) {
      $tabs = tabs_for_page_role($res, (string) $me['role']);
      if (count($tabs) === 1) {
        [$k, $label, $ico] = $tabs[0];
        $no = ['href' => $file . '?tab=' . rawurlencode($k),
               'label' => $label, 'ico' => $ico, 'key' => $res . ':' . $k];
      }
    }
    return $no;
  };

  $nav = [];
  foreach (NAV_TREE as $item) {
    if ($item[0] === 'page') {
      $no = $noPagina($item[1]);
      if ($no === null) continue;
      /* Plano 252: Gestão e Vendas usam as mesmas abas/render/API; cada página só
         oferece o seu recorte e conserva o próprio arquivo/chave nos links. O caso de UMA
         aba já foi resolvido em $noPagina (colapso) — aqui só sobra o de duas ou mais. */
      if (isset(PAGINA_TABS[$item[1]])) {
        $res = $item[1];
        $file = PAGE_META[$res][0];
        $tabs = tabs_for_page_role($res, $role);
        if (count($tabs) > 1) {
          foreach ($tabs as [$k, $label, $ico]) {
            $no['children'][] = ['href' => $file . '?tab=' . rawurlencode($k),
                                 'label' => $label, 'ico' => $ico, 'key' => $res . ':' . $k];
          }
        }
      }
      $nav[] = $no;
      continue;
    }
    [, $label, $ico, $filhos] = $item;
    $kids = [];
    foreach ($filhos as $res) { $no = $noPagina($res); if ($no !== null) $kids[] = $no; }
    if (!$kids) continue;
    $nav[] = ['label' => $label, 'ico' => $ico, 'children' => $kids];
  }

  echo '<script>'
     /* Plano 255: o front recebe o CSV NORMALIZADO (legado já traduzido) — os checks de
        papel no JS usam temPapel() de app-shared.js e nunca veem 'analitico'/'loja' etc. */
     . 'window.__ROLE=' . json_encode(implode(',', roles_de($role)))
     /* Plano 257: o front esconde receita por ESTE flag, nunca por lista de papéis
        espalhada no JS — pode_receita() é a fonte única, e api/clientes.php já apaga
        os campos antes de responder. Com multi-papel (Plano 255) uma lista no JS seria
        ainda pior: teria de reimplementar roles_de() do lado de lá. */
     . ';window.__RECEITA=' . json_encode(pode_receita($role))
     /* Plano 257: o caderno de "já chamados" (api/contatos.php) é dos vendedores e
        devolve TELEFONE. Quem não o tem não deve ver o painel nem os chips — um bloco
        que sempre responde "ninguém chamado" mente sobre o motivo. */
     . ';window.__CHAMADOS=' . json_encode(gestao_sub_can($role, 'sugestoes'))
     /* Plano 296 — só esconde/mostra o botão "Editar" na ficha do produto. A trava DE
        VERDADE é o guard do servidor em api/produto_acoes.php (edicao_produto_liberada(),
        a MESMA função) — este flag nunca é, sozinho, o que autoriza uma escrita. */
     . ';window.__EDICAO_PRODUTO=' . json_encode(edicao_produto_liberada($role))
     . ';window.__NAV='  . json_encode($nav, JSON_UNESCAPED_UNICODE)
     . ';window.__USER=' . json_encode(['name' => $me['name'], 'email' => $me['email']], JSON_UNESCAPED_UNICODE)
     . ';window.__CSRF=' . json_encode(csrf_token())
     . ';</script>';
}

/** Chip de identidade do topo direito: QUEM está logado, com o papel (plano 156).
 *
 * Até aqui esse canto mostrava `@coletivo_emaus` — a conta de INSTAGRAM da marca —
 * em todas as páginas e para todos os usuários. O painel tem sete papéis e cada um
 * enxerga um menu diferente; sem isto, quem abre não sabe com qual conta está, e o
 * vendedor que não acha uma aba não tem como saber se é permissão ou defeito.
 *
 * Renderizado no PHP (não no JS) porque é shell, e porque o dado já está em $me —
 * passar por window.__USER só abriria uma janela em que a página aparece com o
 * valor errado. As iniciais entram no lugar de foto: não há avatar de usuário no
 * sistema, e um placeholder cinza não identifica ninguém.
 *
 * Sem `hidden xl:flex`: a versão anterior escondia a identidade abaixo de 1280px.
 * Deixou de ser <a> de propósito — era um link "voltar ao início" vestido de conta,
 * duas funções no mesmo controle e nenhuma legível. O logo da sidebar já é o
 * caminho de volta, com o mesmo title. */
function user_chip(array $me): string {
  $nome  = trim((string) ($me['name'] ?? '')) ?: (string) $me['email'];
  $papel = role_label($me['role']);   // Plano 255: CSV vira "Vendedor + Mídia"

  // mb_* porque nome com acento é a regra, não a exceção ("Ângela Nóbrega").
  $partes = preg_split('/\s+/u', $nome, -1, PREG_SPLIT_NO_EMPTY) ?: [$nome];
  $ini = mb_strtoupper(mb_substr($partes[0], 0, 1));
  if (count($partes) > 1) $ini .= mb_strtoupper(mb_substr((string) end($partes), 0, 1));

  /* Plano 228 — no telefone sobra só a inicial; nome e papel voltam a partir de `sm`.
     O chip cheio custava ~150px numa topbar de 348, e ela tem mais quatro coisas para
     acomodar. Medido na Ficha de Produção em 380px: os filhos somavam 468px, o título
     "Ficha de Produção" já estava espremido a ZERO e o bloco ainda terminava em 516.
     Quem está logado é o dono do aparelho — no celular isso é a informação mais
     dispensável da barra. O `title` e o texto de leitor de tela seguem completos, então
     nada se perde para quem precisa. É helper compartilhado: vale para as 12 páginas. */
  return '<div class="flex items-center gap-2.5 rounded-xl pl-1.5 pr-1.5 sm:pr-3 py-1.5 glass shrink-0"'
       . ' title="' . h($nome . ' · ' . $me['email'] . ' · ' . $papel) . '">'
       . '<span aria-hidden="true" class="grid place-items-center w-8 h-8 shrink-0 rounded-lg'
       . ' bg-brand-blue/15 text-brand-blue text-xs font-semibold">' . h($ini) . '</span>'
       . '<span class="leading-tight min-w-0 hidden sm:block">'
       .   '<span class="block text-sm font-semibold text-white truncate max-w-[10rem]">' . h($nome) . '</span>'
       .   '<span class="block text-[11px] text-slate-400 truncate max-w-[10rem]">' . h($papel) . '</span>'
       . '</span>'
       . '<span class="sr-only">Você está logado como ' . h($nome) . ', perfil ' . h($papel) . '</span>'
       . '</div>';
}

function render_403(array $u): void {
  http_response_code(403);
  $home = default_page_for($u['role']);
  echo '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
     . '<meta name="viewport" content="width=device-width,initial-scale=1">'
     . '<title>Sem acesso</title><script src="https://cdn.tailwindcss.com/3.4.17"></script>'
     . '<link rel="stylesheet" href="theme.css"></head>'
     . '<body class="bg-ink-900 text-slate-200 min-h-screen grid place-items-center font-sans">'
     . '<div class="text-center max-w-md p-8"><div class="text-5xl mb-4">🔒</div>'
     . '<h1 class="text-2xl font-bold text-white mb-2">Acesso negado</h1>'
     . '<p class="text-slate-400 mb-6">Seu perfil (<b>' . h(role_label($u['role']))
     . '</b>) não tem permissão para esta página.</p>'
     . '<a href="' . h($home) . '" class="inline-block rounded-xl bg-brand-blue px-5 py-2.5 text-white font-medium">Voltar</a>'
     . '</div></body></html>';
}
