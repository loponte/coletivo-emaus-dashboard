# Plan 055: Gestão — abas viram um menu no header (tira "Seções" da sidebar)

> **Executor instructions**: Siga passo a passo, rode cada verificação e confirme
> o resultado esperado antes de avançar. Em qualquer "STOP condition", pare e
> reporte — não improvise. Ao terminar, atualize a linha deste plano em
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat de7ae3e..HEAD -- web/gestao.php web/app-gestao.js`
> Se algum desses arquivos mudou desde `de7ae3e`, compare os trechos de "Estado
> atual" abaixo com o código vivo antes de mexer. Divergência nos IDs
> `#nav`/`#nav-mobile`/`#ges-tabs` ou nas funções `buildGesNav`/`scaffold`/
> `setGesTab` = STOP.

## Status

- **Priority**: P2 (ajuste de UX pedido pelo operador 2026-07-07)
- **Effort**: M
- **Risk**: LOW
- **Depends on**: nenhuma (mas **coordene**: os planos do trilho da Gestão
  055–058 tocam `web/app-gestao.js` — não execute dois em paralelo)
- **Category**: feature (UX)
- **Planned at**: commit `de7ae3e`, 2026-07-07

## Why this matters

O Plano 052 moveu as abas da Gestão (Clientes · Vendas · Tráfego×Vendas ·
Produtos) para um bloco **"Seções"** na sidebar. O operador reverteu essa
decisão (2026-07-07): *"na página de gestão o menu, sair da parte de seção e ir
para a parte de cima, como estava, porém no header como se fosse um menu
mesmo… pode tirar a escrita de 'seções', pois vão ser páginas."* Ou seja: as
abas devem virar um **menu horizontal no header** (topbar), visível em todas as
larguras, e o rótulo "Seções" some. A sidebar fica só com o bloco **"Páginas"**
(navegação entre Orgânico/Anúncios/Loja/Ficha/Gestão).

## Estado atual

Arquivos e trechos que este plano toca:

- `web/gestao.php` — a página. A **sidebar** (desktop) tem HOJE dois blocos:

  ```php
  # linhas 38-41 — bloco "Páginas" (MANTÉM)
  <div class="px-3 pt-4 pb-2">
    <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
    <nav class="space-y-1 text-sm" id="topnav"></nav>
  </div>
  <div class="mx-5 my-1 border-t border-line"></div>
  # linhas 43-44 — bloco "Seções" (REMOVER)
  <p class="px-6 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
  <nav class="flex-1 overflow-y-auto px-3 pb-4 space-y-1 text-sm" id="nav"></nav>
  ```

- `web/gestao.php:50-88` — o `<header>` (topbar). A primeira (e única) linha do
  header vive dentro de `<div class="px-4 sm:px-8"> … <div class="flex items-center gap-2 sm:gap-3 h-16 lg:h-20"> … </div> </div>`
  (fecha o `.flex` em 86, fecha o `.px-4` em 87). É aqui que entra o menu novo.

- `web/gestao.php:117-121` — o **drawer** (menu mobile) tem os mesmos dois blocos;
  o bloco "Seções" (119-121, `id="nav-mobile"`) sai:

  ```php
  <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Páginas</p>
  <nav id="topnav-mobile" class="space-y-1 text-sm pr-1"></nav>
  <div class="my-2 border-t border-line"></div>
  # 120-121 — "Seções" (REMOVER):
  <p class="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
  <nav id="nav-mobile" class="flex-1 overflow-y-auto space-y-1 text-sm pr-1"></nav>
  ```

- `web/app-gestao.js` — o JS da página. Pontos relevantes:
  - `boot()` (105-117) chama `buildGesNav()` (linha 107).
  - `setGesTab(k)` (120-132) troca a aba ativa: hoje sincroniza `.ges-nav-link`
    (sidebar/drawer) **e** `.ges-btn` (pills mobile) **e** chama `renderTab()`.
  - `buildGesNav()` (135-148) popula `#nav` e `#nav-mobile` (os navs da sidebar/
    drawer) com links `.ges-nav-link`.
  - `scaffold()` (150-156) injeta no `#content` uma fileira de pills
    `#ges-tabs` (`lg:hidden`, classes `.ges-btn`) + o `#ges-body`.
  - `bindTabs()` (157-159) liga os cliques dos `.ges-btn` a `setGesTab`.
  - `GES_TABS` (10-17) é a fonte das abas: `[[chave, rótulo, ícone], …]`. Papel
    `social` só vê `trafego` (linha 17). **Não mexa nisso** — o menu novo é
    data-driven a partir de `GES_TABS`, então o filtro por papel é herdado.

- Padrão visual a reusar: as pills atuais (`scaffold`, linha 153) já têm o
  visual de menu-de-abas — botão `data-tab`, `bg-brand-blue text-white` no ativo,
  `text-slate-400 hover:text-white` no inativo, ícone Lucide inline. O menu do
  header reusa exatamente esse visual.

## Comandos que você vai usar

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Sintaxe PHP | `php -l web/gestao.php` | `No syntax errors detected` |
| Servir local | `php -S localhost:8100 -t web` | sobe (ver "Test plan") |

## Suggested executor toolkit

- Se tiver o Playwright MCP (`mcp__playwright__*`) disponível, use-o para a
  verificação visual desktop (≥1024px) e mobile (390px) do Test plan. Os planos
  anteriores desta base (048/050/052) validaram assim.
- Para logar localmente sem credencial real, veja se existe `web/_devlogin.php`
  (helper de sessão de dev usado nos planos 048/050). Se não existir, sirva a
  página e valide o layout/estático mesmo sem dados ao vivo (o menu de abas é
  puramente client-side, não depende de dados).

## Scope

**In scope** (só estes arquivos):
- `web/gestao.php`
- `web/app-gestao.js`
- `plans/README.md` (atualizar a linha de status ao fim)

**Out of scope** (NÃO toque):
- `web/app-shared.js` — `buildTopNav`/`PAGES` montam o bloco "Páginas" (entre
  páginas do app); **não** é o que estamos movendo. Não generalize nada aqui.
- `web/inc/*.php`, `roles.php`, `GES_TABS` — a matriz de papéis e a lista de
  abas ficam como estão.
- O conteúdo das abas (Tráfego, Produtos etc.) — só a NAVEGAÇÃO muda.

## Git workflow

- Branch: `advisor/055-gestao-menu-header`
- Commit único: `feat(gestao): menu de abas no header (remove "Seções" da sidebar)`
- Estilo de mensagem: conventional commits, como no `git log` do repo
  (ex.: `feat(gestao): visão por categoria no Tráfego×Vendas (Plano 049)`).
- **Não** faça push nem abra PR sem o operador pedir.

## Steps

### Step 1: `gestao.php` — remover os blocos "Seções" (sidebar + drawer)

1. Apague as linhas 43-44 (o `<p>Seções</p>` + `<nav id="nav">`) da **sidebar**.
   Apague também o separador logo acima delas (`<div class="mx-5 my-1 border-t border-line"></div>`,
   linha 42) — ele separava "Páginas" de "Seções" e agora sobra.
2. Apague as linhas 119-121 do **drawer** (o separador `<div class="my-2 border-t border-line"></div>`
   + `<p>Seções</p>` + `<nav id="nav-mobile">`).

Resultado: a sidebar e o drawer ficam só com o bloco "Páginas".

**Verify**: `php -l web/gestao.php` → `No syntax errors detected`. E
`grep -n 'id="nav"\|id="nav-mobile"\|>Seções<' web/gestao.php` → **sem saída**.

### Step 2: `gestao.php` — adicionar o contêiner do menu no header

Dentro do `<header>` (50-88), logo depois do `</div>` que fecha a linha do topo
(o `.flex.items-center`, linha 86) e antes do `</div>` que fecha o `.px-4.sm:px-8`
(linha 87), insira o contêiner do menu (o JS o preenche):

```html
<nav id="ges-menu" aria-label="Seções da Gestão"
     class="flex gap-1 overflow-x-auto pb-2 -mt-1"></nav>
```

`overflow-x-auto` deixa o menu rolar no mobile sem estourar a largura;
`pb-2` dá respiro antes do conteúdo.

**Verify**: `php -l web/gestao.php` ok; `grep -n 'id="ges-menu"' web/gestao.php`
→ 1 linha.

### Step 3: `app-gestao.js` — trocar `buildGesNav` por `buildGesMenu` (popula o header)

Substitua a função `buildGesNav` (135-148) por uma que preenche `#ges-menu` com
pills (mesmo visual das pills atuais):

```js
// popula o menu de abas no header (visível em todas as larguras, rolável no mobile)
function buildGesMenu() {
  const nav = $('ges-menu'); if (!nav) return;
  nav.innerHTML = '';
  GES_TABS.forEach(([k, label, ico]) => {
    const b = el('button',
      'ges-btn shrink-0 cursor-pointer px-3.5 py-2 text-sm rounded-lg '
      + (k === GES_TAB ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'));
    b.dataset.tab = k;
    b.addEventListener('click', () => setGesTab(k));
    b.innerHTML = `<i data-lucide="${ico}" class="w-4 h-4 inline -mt-0.5 mr-1"></i>${label}`;
    nav.appendChild(b);
  });
}
```

Em `boot()` (linha 107), troque a chamada `buildGesNav();` por `buildGesMenu();`.

**Verify**: `node --check web/app-gestao.js` → exit 0.
`grep -n 'buildGesNav' web/app-gestao.js` → **sem saída** (não pode sobrar
referência à função antiga).

### Step 4: `app-gestao.js` — tirar as pills do corpo e simplificar `setGesTab`

1. Em `scaffold()` (150-156), remova a fileira `#ges-tabs` (as pills viviam no
   corpo só no mobile; agora o menu do header serve tudo). O `#content` passa a
   conter só o `#ges-body`:

   ```js
   function scaffold() {
     $('content').innerHTML = `<div id="ges-body" class="mt-2"></div>`;
   }
   ```

2. `bindTabs()` (157-159) ligava os `.ges-btn` do `#ges-tabs`. Agora quem liga os
   cliques é o `buildGesMenu` (Step 3). Remova a função `bindTabs` **e** a
   chamada a `bindTabs()` em `boot()` (linha ~114).

3. `setGesTab(k)` (120-132): a parte que sincroniza `.ges-nav-link` (sidebar/
   drawer, que não existem mais) sai. Fica só a sincronização dos `.ges-btn` do
   menu do header:

   ```js
   function setGesTab(k) {
     GES_TAB = k;
     document.querySelectorAll('.ges-btn').forEach((x) => {
       const on = x.dataset.tab === k;
       x.classList.toggle('bg-brand-blue', on);
       x.classList.toggle('text-white', on);
       x.classList.toggle('text-slate-400', !on);
     });
     renderTab();
   }
   ```

**Verify**: `node --check web/app-gestao.js` → exit 0.
`grep -n 'ges-nav-link\|#ges-tabs\|ges-tabs\|bindTabs' web/app-gestao.js`
→ **sem saída**.

### Step 5: garantir que os ícones do menu renderizam

`buildGesMenu` insere `<i data-lucide=…>`. O `boot()` já chama
`lucide.createIcons()` no fim (linha 116) — confirme que `buildGesMenu()` roda
ANTES dessa chamada (ela está depois de `renderTab()`, então ok). Não é preciso
adicionar outra chamada.

**Verify (Steps 1-5 juntos)**: sirva `php -S localhost:8100 -t web` e abra a
Gestão logado.
- Desktop (≥1024px): a sidebar mostra só "Páginas"; **não** há bloco "Seções";
  o header tem uma faixa de abas horizontais (Clientes · Vendas · Tráfego×Vendas ·
  Produtos) com a atual em azul; clicar troca o conteúdo.
- Mobile (390px): o menu de abas no header rola horizontalmente sem estourar a
  página; o hambúrguer abre o drawer, que mostra só "Páginas".
- Console do navegador: **0 erros** de JS.

## Test plan

Sem suíte automatizada no repo (confirmado: `pyproject.toml` sem pytest; o padrão
é `node --check` + verificação visual). Faça a matriz manual:

| Largura | Papel | Esperado |
|---------|-------|----------|
| 1280px | admin | 4 abas no header; sidebar só "Páginas"; troca de aba funciona |
| 390px | admin | menu de abas rolável no header; drawer só "Páginas" |
| 1280px | social (se houver usuário) | só a aba "Tráfego × Vendas" no header |

O item ativo é sincronizado num ponto único (`setGesTab`), então basta clicar
por todas as abas e conferir que só uma fica azul por vez.

## Done criteria

Todas devem valer:

- [ ] `php -l web/gestao.php` → sem erros; `node --check web/app-gestao.js` → exit 0
- [ ] `grep -n 'id="nav"\|id="nav-mobile"\|>Seções<' web/gestao.php` → sem saída
- [ ] `grep -n 'id="ges-menu"' web/gestao.php` → 1 linha
- [ ] `grep -n 'buildGesNav\|ges-nav-link\|#ges-tabs\|bindTabs' web/app-gestao.js` → sem saída
- [ ] Desktop: abas no header; sidebar só "Páginas"; sem bloco "Seções"
- [ ] Mobile: menu de abas rolável no header; drawer só "Páginas"; sem estouro horizontal
- [ ] `git status`: só `web/gestao.php`, `web/app-gestao.js`, `plans/README.md` modificados
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- O `gestao.php` não tiver os IDs `#nav`/`#nav-mobile` ou o header não tiver o
  contêiner `.px-4.sm:px-8` esperado (drift desde `de7ae3e`).
- Remover `bindTabs`/`#ges-tabs` quebrar a troca de aba e não for óbvio o porquê
  em uma tentativa de correção.
- Você descobrir que outra parte do código (fora do escopo) depende de
  `.ges-nav-link` ou `#nav` (grep antes: `grep -rn 'ges-nav-link\|getElementById(.nav.)' web/`).

## Maintenance notes

- A partir daqui, aba nova na Gestão = 1 entrada em `GES_TABS`; o menu do header
  é data-driven, herda o filtro por papel automaticamente.
- Revisor: conferir que `lucide.createIcons()` roda depois de `buildGesMenu`
  (ícones das abas) e que o menu rola no mobile sem empurrar o layout.
- Este plano **reverte parte do Plano 052** (abas na sidebar). O 052 fica marcado
  como superado no `plans/README.md` (feito no passo do índice).
- Follow-up deixado de fora: se um dia quiserem transformar as abas em páginas
  PHP de verdade (URLs próprias, `gestao.php?aba=trafego`), isto é a base — mas
  hoje continuam sendo troca client-side (mesma página).
