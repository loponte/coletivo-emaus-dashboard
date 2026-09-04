# 264 — Shell compartilhado: sidebar, header e drawer viram um include (`web/inc/shell.php`)

## Pedido do operador (04/09/2026)

Pendência deixada pelo plano 263: "não há include de shell compartilhado — cada `.php` tem a
própria sidebar/header". O 263 precisou de `!important` no `theme.css` para alcançar 14 cópias
do mesmo `<aside>`. Com o include, a próxima mudança de layout é UM arquivo. Base:
`origin/main` = `4da0901`. Executar com Codex; este arquivo é a especificação.

## Recon (fatos lidos em 04/09, diff das 14 páginas contra `vendas.php`)

As 14 páginas com shell: `index anuncios loja metas painel ficha admin cadastro clientes gestao
produtos trafego vendas relatorios`. **Fora do escopo:** `studio.php` (bloqueado para todo
papel: `roles.php:113 'studio' => []`), `login.php`, `home.php`, `membro.php`, `op.php`.

- **Sidebar** (`<aside class="hidden lg:flex w-64 …">`): idêntica em todas, salvo (a) o rótulo
  sob "Emaús" no logo (`Vendas`, `Analytics`, `Painel`…) e (b) um bloco EXTRA depois do nav
  `#topnav` em 5 páginas: `index/anuncios/loja` = separador + rótulo "Seções" + `<nav id="nav">`;
  `ficha` = rótulo "Fichas salvas" + `<nav id="saved-list">` + botão `#btn-all-fichas`;
  `admin` = `<div class="mt-auto p-4">` com link `api/logout.php` (vai SAIR: o header já tem Sair).
  `ficha` tem `no-print` no `<aside>`.
- **Drawer** (`<div id="drawer" …><aside id="drawer-panel" …>`): idêntico salvo o rótulo e um
  extra depois de `#topnav-mobile`: `index/anuncios/loja` = separador + "Seções" +
  `<nav id="nav-mobile">` + `<p id="updated-at-m">`; `metas/painel` = só `<p id="updated-at-m">`;
  `ficha` = "Fichas salvas" + `<nav id="saved-list-m">` + `#btn-all-fichas-m`; `admin` = bloco
  logout (sai). `cadastro` usa `min-h-11 min-w-11` no botão fechar (acessibilidade — adotar no shell).
- **Header**: mesma forma em 12 páginas — hambúrguer (`#hamburger`, `lg:hidden`), marca mobile
  (`lg:hidden`, logo + "Emaús" + rótulo), bloco de título (`hidden lg:block`: `<h1>` + `<p>`
  subtítulo, em 4 páginas o `<p>` tem `id="updated-at"`), e à direita `user_chip($me)` + link
  Sair (`api/logout.php`, ícone `log-out`, texto "Sair" `hidden md:inline`, `id="logout-btn"` em
  `vendas` — `app-shared.js:113` só reescreve href/title desse id; manter o id no Sair do shell).
  Exceções: `admin` (h1 com ícone `shield`, botão `#btn-add` antes do chip, sem marca mobile);
  `relatorios` (bloco de título condicional `<?php if ($atual): ?>` link "← Relatórios" senão h1);
  `ficha` (sem título: bloco `#ficha-status` + seletor `#mode-ficha/#mode-prod`, ações
  `#btn-new/#btn-save/#btn-pdf` `hidden lg:inline-flex`, chip em `hidden sm:block`, sem Sair,
  `no-print` no `<header>`). A barra fixa do telefone `#acoes-m` e os modais da ficha NÃO são shell.
- `web/inc/guard.php` já expõe `nav_script($me)` e `user_chip($me)`; todas as 14 páginas fazem
  `require __DIR__ . '/inc/guard.php'` na linha 1-2 e chamam `<?php nav_script($me); ?>` antes de
  `app-shared.js`. `app-shared.js:198-204` liga `#hamburger`, `#drawer-close`, `#drawer-backdrop`;
  `buildTopNav()` preenche `#topnav` e `#topnav-mobile`.
- Harness pronto no worktree: `deploy/test-shell-paginas.sh` (129 checks). ANTES do plano: 125
  passam (regressão: ids, menu, drawer abrindo, sem vazamento, sidebar 208px a 1280) e 4 falham
  (guarda estática ×3 + "Sair" da ficha). DEPOIS: 129/129. **O Chrome não roda no sandbox do
  Codex** — o executor roda só a guarda estática (`bash deploy/test-shell-paginas.sh 2>&1 | head -6`)
  e o revisor humano roda o resto.

## Mudanças

### A. Novo `web/inc/shell.php` (< 200 linhas; comentários em português, cite "Plano 264")

Carregado por `guard.php`: acrescente `require_once __DIR__ . '/shell.php';` logo após os
requires existentes de `guard.php` — assim NENHUMA página muda seu `require`.

```php
/** Sidebar do desktop. $sub = rótulo sob "Emaús"; $extra = HTML depois do nav #topnav. */
function shell_sidebar(array $me, string $sub, string $extra = '', string $classes = ''): void
/** Drawer mobile (#drawer + #drawer-panel). $extra = HTML depois de #topnav-mobile. */
function shell_drawer(array $me, string $sub, string $extra = '', string $classes = ''): void
/** Header. $o: 'sub' (marca mobile), 'title', 'subtitle', 'subtitle_id', 'title_icon'
 *  (nome lucide, admin), 'middle' (HTML que SUBSTITUI o bloco de título — ficha/relatorios),
 *  'right' (HTML antes do chip), 'sair' (bool, padrão true), 'classes' (extra no <header>),
 *  'marca_mobile' (bool, padrão true; admin não tem). */
function shell_header(array $me, array $o = []): void
```

Markup base: o de `vendas.php` (sidebar 82-96, header 98-127, drawer no fim), com estes
ajustes: hambúrguer e botão fechar com `min-h-11 min-w-11` (de `cadastro.php`); chip embrulhado
em `<div class="hidden sm:block">` em TODAS as páginas (no telefone ele era só uma letra);
`aria-expanded="false"` no hambúrguer. O `$sub` e o título passam por `h()`. O `$extra` e os
HTMLs de `$o` são impressos como estão (confiança da própria página). Sair: `<a href="api/logout.php" id="logout-btn" …>`.

### B. As 14 páginas passam a chamar o shell

Em cada página, o `<aside …>…</aside>` vira `<?php shell_sidebar($me, 'ROTULO', EXTRA); ?>`, o
`<header …>…</header>` vira `<?php shell_header($me, [...]); ?>` e o `<div id="drawer" …>…</div>`
vira `<?php shell_drawer($me, 'ROTULO', EXTRA_M); ?>`. **Copie os blocos EXTRA e o conteúdo de
`middle`/`right` do markup atual de cada página, sem trocar id/classe** — o harness confere.
Mapa (leia o título/subtítulo reais no arquivo; abaixo o que difere):

| Página | sub | title / subtitle | sidebar extra | drawer extra | header |
|---|---|---|---|---|---|
| index | Analytics | Visão de Performance / `subtitle_id: updated-at` | Seções `#nav` | Seções `#nav-mobile` + `#updated-at-m` | — |
| anuncios | Anúncios | Anúncios · Meta Ads / `updated-at` | Seções `#nav` | idem | — |
| loja | Loja Integrada | Loja Integrada / `updated-at` | Seções `#nav` | idem | — |
| metas | Metas | Metas / texto atual | — | `#updated-at-m` | — |
| painel | Produção | Metas dos setores / `updated-at` | — | `#updated-at-m` | — |
| ficha | Painel | `middle` = bloco `#ficha-status` + seletor de modo (markup atual) | Fichas salvas (`#saved-list`, `#btn-all-fichas`), `classes: no-print` | Fichas salvas (`#saved-list-m`, `#btn-all-fichas-m`), `classes: no-print` | `right` = `#btn-new/#btn-save/#btn-pdf`, `classes: no-print`, `sair: true` (ganha Sair — o harness exige) |
| admin | Painel | Administração (`title_icon: shield`) / texto atual | — (logout SAI) | — (logout SAI) | `right` = `#btn-add`, `marca_mobile: false` |
| cadastro | Cadastro | texto atual | — | — | — |
| clientes, gestao, produtos, trafego, vendas | rótulo atual | texto atual | — | — | — |
| relatorios | Relatórios | `middle` = o bloco condicional atual (`$atual ? '<a …>' : '<div …><h1>Relatórios</h1></div>'`, montado em PHP antes da chamada) | — | — | — |

Regras: manter `<?php nav_script($me); ?>` e os scripts como estão; não tocar `theme.css`,
`app-shared.js`, `studio.php`; não mudar nenhum id; `ficha.php` mantém `#acoes-m` e os modais.
O `<main class="flex-1 min-w-0">` e o `<div class="flex min-h-screen">` ficam nas páginas.

## Testes

1. `for f in web/*.php web/inc/*.php; do php -l $f; done` — nenhum erro.
2. `bash deploy/test-shell-paginas.sh 2>&1 | head -6` — os 3 checks da guarda estática `ok`
   (o resto precisa de Chrome: revisor humano).
3. `bash deploy/test-vendas-gestao.sh` (grepa `topnav-mobile` no HTML renderizado),
   `bash deploy/test-users-admin.sh`, `bash deploy/test-etapas-da-ficha.sh`.
4. Guarda de ids (cole no relato): para cada página, `grep -c` de cada id da coluna
   "extra"/"header" acima ≥ 1 no `.php` OU no `shell.php`; `grep -c 'id="topnav"' web/inc/shell.php` = 1;
   `grep -c '<aside class="hidden lg:flex' web/*.php` = 0 (fora `studio.php`).
5. **Mutação:** troque `id="topnav-mobile"` por `id="topnav-mobil"` em `shell.php` e mostre
   `bash deploy/test-vendas-gestao.sh` falhando; desfaça.
6. `wc -l web/inc/shell.php` < 500; cada página deve ENCOLHER (cole antes/depois).

## O que o executor deve relatar (`RELATO-264.md`)

Arquivos tocados com `wc -l` antes/depois; saída dos testes 1-6; a assinatura final das 3
funções; qualquer trecho que não coube no shell e ficou na página (e por quê); divergências
entre este plano e o código.

## Verificação em navegador (revisor humano)

`bash deploy/test-shell-paginas.sh` = 129/129; `bash deploy/test-ficha-cabe-1280.sh` = 29/29;
`bash deploy/test-ficha-uma-pagina.sh` = 3/3; prints a 1280×700 e 390×844 de 3 páginas.

## Status

FEITO ✅ (04/09/2026, PR #120). Codex executou no worktree `exec-264`; `shell.php` ficou com 108
linhas e as 14 páginas perderam 920. Navegador (fora do sandbox): `test-shell-paginas.sh` 129/129
(125/129 antes), `test-ficha-cabe-1280.sh` 29/29, `test-ficha-uma-pagina.sh` 3/3, vendas-gestão,
users-admin, etapas 10/10, processos 27/27. Achado: o harness da Ficha procurava `#logout-btn`
como o antigo "Painel"; agora esse id é o Sair do shell — check trocado para `title="Voltar ao painel"`.
