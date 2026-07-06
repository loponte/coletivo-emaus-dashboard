# Plan 052: Gestão — as abas viram "Seções" na sidebar (desktop), em vez dos botões soltos no topo

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte — não improvise. Ao terminar, atualize
> a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 3f5299d..HEAD -- web/app-gestao.js web/gestao.php`
> Se o Plano 051 já rodou (recomendado ANTES deste), `GES_TABS` terá 4 entradas —
> normal. O que não pode divergir: os IDs `#nav`/`#nav-mobile`/`#ges-tabs` e as
> funções `scaffold`/`bindTabs`/`renderTab`.

## Status

- **Priority**: P2 (incômodo visual apontado pelo operador 2026-07-06)
- **Effort**: S
- **Risk**: LOW
- **Depends on**: 051 (mesmo arquivo; rode 051 → **052** → 047 → 048 → 049 → 050)
- **Category**: feature (UX)
- **Planned at**: commit `3f5299d`, 2026-07-06

## Why this matters

Nas outras páginas (Orgânico, Anúncios) a sidebar tem o bloco **"Seções"**
preenchido e navegável. Na Gestão o bloco existe no HTML mas fica **vazio** —
e as abas moram numa fileira de botões no topo do conteúdo. O operador: *"não
tem nenhuma aba com 'seções', isso tá visualmente feio — deixa as abas na parte
das seções em vez da parte de cima"*. Este plano move as abas para a sidebar
(desktop) e para o drawer (mobile), mantendo um seletor compacto no topo SÓ no
mobile (onde não há sidebar visível — sem ele, trocar de aba exigiria abrir o
hambúrguer a cada vez).

## Current state

- `web/gestao.php:43-44` — a sidebar já tem o slot:

```html
<p class="px-6 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Seções</p>
<nav class="flex-1 overflow-y-auto px-3 pb-4 space-y-1 text-sm" id="nav"></nav>
```

  e o drawer mobile idem (`gestao.php:119-120`, `id="nav-mobile"`). **Nada
  popula esses navs hoje** (só `topnav` é montado por `buildTopNav`).
- `web/app-gestao.js:120-136` — `scaffold()` injeta os botões no topo
  (`#ges-tabs`, classes `.ges-btn`) e `bindTabs()` liga os cliques; a troca de
  visual ativo é repetida em 3 lugares (bindTabs 130-133, `abrirEditor`→voltar 673).
- Padrão visual de item de seção a copiar — `app-organico.js:52-56`
  (`.nav-link` com `nav-ico`, e classe `active` para o atual; o CSS vem de
  `theme.css`, já usado pelo `buildTopNav` de `app-shared.js:116-132`).
- `renderTab()` (app-gestao.js:137-144) é o ponto único de troca de conteúdo.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Sintaxe PHP | `php -l web/gestao.php` | sem erros |
| Servir local | `php -S localhost:8100 -t web` | sobe |

## Scope

**In scope**: `web/app-gestao.js`, `web/gestao.php` (se precisar de ajuste de
classe no slot), `plans/README.md`.

**Out of scope**: as outras páginas; o conteúdo das abas; `app-shared.js`
(NÃO generalizar `buildTopNav` — mudança local).

## Git workflow

- Branch: `advisor/052-gestao-abas-sidebar`
- Commit: `feat(gestao): abas na sidebar (Seções) + seletor compacto no mobile`.
- Sem push/PR sem o operador.

## Steps

### Step 1: `setGesTab()` — um único ponto de troca

Hoje a troca de aba está espalhada. Crie:

```js
function setGesTab(k) {
  GES_TAB = k;
  // sidebar + drawer: item ativo
  document.querySelectorAll('.ges-nav-link').forEach((a) =>
    a.classList.toggle('active', a.dataset.tab === k));
  document.querySelectorAll('.ges-nav-link').forEach((a) => {
    const on = a.dataset.tab === k;
    a.classList.toggle('text-slate-400', !on);
  });
  // pills mobile
  document.querySelectorAll('.ges-btn').forEach((x) => {
    const on = x.dataset.tab === k;
    x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
  });
  renderTab();
}
```

e troque TODOS os pontos que setam `GES_TAB` + re-renderizam (bindTabs
130-135 e o "Voltar" do editor em 673, se ainda existir pós-051) por `setGesTab(k)`.

### Step 2: popular a sidebar e o drawer

No `boot()` (após `buildTopNav('gestao')`), monte as seções nos DOIS navs,
copiando o padrão do `buildTopNav` (app-shared.js:116-132):

```js
function buildGesNav() {
  [['nav', false], ['nav-mobile', true]].forEach(([cid, isMobile]) => {
    const nav = $(cid); if (!nav) return;
    nav.innerHTML = '';
    GES_TABS.forEach(([k, label, ico]) => {
      const a = el('a', 'ges-nav-link nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors cursor-pointer '
        + (k === GES_TAB ? 'active' : 'text-slate-400 hover:text-white hover:bg-ink-700/60'));
      a.href = '#'; a.dataset.tab = k;
      a.addEventListener('click', (e) => { e.preventDefault(); setGesTab(k); if (isMobile) closeDrawer(); });
      a.innerHTML = `<i data-lucide="${ico}" class="nav-ico w-4 h-4"></i><span>${label}</span>`;
      nav.appendChild(a);
    });
  });
}
```

### Step 3: topo — pills só no mobile

Em `scaffold()` (app-gestao.js:120-126), o contêiner `#ges-tabs` ganha
`lg:hidden` (a fileira some no desktop, onde a sidebar assume) e vira
rolável/compacto no mobile:

```js
$('content').innerHTML = `
  <div class="lg:hidden flex gap-1 overflow-x-auto pb-1 -mx-1 px-1" id="ges-tabs">
    ${GES_TABS.map(([k, label, ico]) => `<button data-tab="${k}" class="ges-btn shrink-0 cursor-pointer px-3.5 py-2 text-sm rounded-lg ${k === GES_TAB ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}"><i data-lucide="${ico}" class="w-4 h-4 inline -mt-0.5 mr-1"></i>${label}</button>`).join('')}
  </div>
  <div id="ges-body" class="mt-2"></div>`;
```

`bindTabs()` continua ligando os `.ges-btn` — mas chamando `setGesTab`.

**Verify (Steps 1-3 juntos)**: `node --check web/app-gestao.js` ok. Local,
desktop (≥1024px): sem fileira no topo; "Seções" na sidebar com item ativo
destacado; trocar seção troca o conteúdo. Mobile (390px): pills roláveis no
topo funcionam; abrir o drawer mostra as mesmas seções e clicar fecha o drawer
e troca a aba.

### Step 4: coerência com os outros planos do lote

- Se o 047 já rodou: logado como `social`, a sidebar mostra SÓ "Tráfego × Vendas".
- Se o 051 já rodou: são 4 seções (Clientes · Vendas · Tráfego × Vendas · Produtos).
- `buildGesNav()` usa `GES_TABS` — qualquer filtro futuro por papel é herdado
  automaticamente.

**Verify**: cenários acima conferidos (os que se aplicarem ao estado do repo).

## Test plan

Manual: matriz desktop/mobile × 2 papéis (admin, e social se existir) — navegação
por sidebar, drawer e pills; item ativo sempre sincronizado nos 3 lugares
(é o que o `setGesTab` único garante).

## Done criteria

- [ ] Desktop: abas na sidebar "Seções" (e drawer no mobile); topo sem a fileira antiga
- [ ] Mobile: pills compactas roláveis no topo + seções no drawer
- [ ] Item ativo sincronizado (sidebar/drawer/pills) via `setGesTab` único
- [ ] `node --check web/app-gestao.js` e `php -l web/gestao.php` ok
- [ ] `git status` limpo fora do escopo; `plans/README.md` atualizado

## STOP conditions

- `#nav`/`#nav-mobile` não existirem no `gestao.php` (drift) — pare.
- Algum plano do lote ter mudado `scaffold`/`bindTabs` de forma irreconhecível —
  releia e, se o desenho conflitar, reporte a ordem de execução em vez de forçar.

## Maintenance notes

- A partir daqui, aba nova na Gestão = 1 entrada em `GES_TABS` (sidebar, drawer
  e pills são todos data-driven).
- Revisor: checar que `lucide.createIcons()` roda após `buildGesNav` (ícones da
  sidebar) e que o drawer fecha ao escolher seção.
