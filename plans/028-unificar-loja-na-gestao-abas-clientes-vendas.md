# Plan 028: Unificar "Loja Integrada" dentro da "Gestão" — shell de abas com Clientes (principal) e Vendas

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize a linha de
> status em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- web/app-gestao.js web/gestao.php web/inc/roles.php web/loja.php web/app-loja.js`
> Em divergência com os excertos de "Current state", trate como STOP.

## Status

- **Priority**: P1 (🔴 da reunião — "deixa redondo Vendas e Clientes")
- **Effort**: M
- **Risk**: MED (mexe em navegação e papéis; risco de esconder página de quem precisa)
- **Depends on**: none (mas 029/030/031 dependem DESTE)
- **Category**: feature / tech-debt (elimina duas páginas fazendo a mesma coisa)
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

A reunião de 30/06 cravou: ficaram **duas páginas fazendo a mesma coisa** — a
`loja.php` ("Loja Integrada", leitura) e a `gestao.php` ("Gestão Loja", escrita ao
vivo). Decisão: **unificar tudo na Gestão**. O operador detalhou (2026-07-01): a
**Gestão** passa a ter, além de Estoque/Produtos/Criar, duas abas novas — **Clientes**
(a *página principal* da Gestão) e **Vendas** (listar/criar pedidos). Este plano é a
**fundação estrutural**: cria o esqueleto das novas abas e resolve o acesso por papel;
o **conteúdo** de Clientes e Vendas entra nos Planos 029, 030 e 031.

## Current state

**Navegação por papel** — `web/inc/roles.php`:
- `ACCESS` (`roles.php:15-24`): `'loja' => ['admin','analitico','loja']` (leitura);
  `'gestao' => ['admin','loja']` (escreve na LI — analítico **não** entra hoje).
- `PAGE_META` (`roles.php:27-35`): `'loja' => ['loja.php','Loja Integrada','shopping-bag']`
  e `'gestao' => ['gestao.php','Gestão Loja','boxes']`.
- `window.__NAV` é injetado por `web/inc/guard.php:23-35` e renderizado por
  `web/app-shared.js:116` (`buildTopNav`).

**Shell de abas da Gestão** — `web/app-gestao.js`:
- `GES_TABS` (`app-gestao.js:8-12`) — hoje `estoque`, `produtos`, `criar`.
- `boot()` (`app-gestao.js:96-107`) faz `fetch('api/data.php?f=loja')` → `LOJA`, depois
  `scaffold()` + `bindTabs()` + `renderTab()`.
- `scaffold()` (`app-gestao.js:109-115`) monta os botões `.ges-btn` (`data-tab`) e o
  `<div id="ges-body">`.
- `bindTabs()` (`app-gestao.js:116-125`) troca `GES_TAB` e chama `renderTab()`.
- `renderTab()` (`app-gestao.js:126-130`): dispatcher (`estoque`→`renderEstoque`,
  `produtos`→`renderProdutos`, `criar`→`renderCriar`).

**Clientes e Pedidos hoje vivem na `loja.php`** (`app-loja.js`): `renderCustomers()`
(`app-loja.js:360`) e `renderPedidos()` (`app-loja.js:483`), lendo `LOJA` estático.
Estes serão migrados nos Planos 029 (Clientes) e 030 (Vendas) — **este plano só cria
os pontos de entrada** (abas vazias com stub apontando o plano seguinte).

**Escrita já é gated no servidor**: `web/api/loja_write.php:13` exige `role ∈ {admin,loja}`
(403 caso contrário). Logo, expor abas de leitura ao `analitico` na Gestão é seguro —
qualquer escrita bate 403 no backend independentemente da UI.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js` | exit 0 |
| Sintaxe PHP | `php -l web/inc/roles.php` | "No syntax errors" |
| Visual (logado) | `php -S localhost:8099 -t web` → `/gestao.php` | 5 abas: Clientes, Vendas, Estoque, Produtos, Criar |

## Scope

**In scope**:
- `web/app-gestao.js` — adicionar abas `clientes` e `vendas` ao `GES_TABS`, com
  `GES_TAB` default = `clientes`, e stubs em `renderTab()`.
- `web/inc/roles.php` — adicionar `analitico` a `ACCESS['gestao']`; renomear rótulo
  para "Gestão"; remover/aposentar a página `loja` do menu (ver Step 3).
- `web/gestao.php` — ajustar o subtítulo/identidade se necessário (só cosmético).
- `plans/README.md` — status.

**Out of scope** (NÃO toque agora):
- `web/app-loja.js` / `web/loja.php` — a migração do conteúdo é 029/030. Aqui só
  criamos as abas vazias. NÃO apague `loja.php` ainda (Step 3 explica o desligamento seguro).
- `web/api/*` — sem mudança de backend aqui.

## Git workflow

- Branch: `advisor/028-unificar-loja-gestao`
- Commits estilo `feat(gestao):` (ver `git log`).
- Sem push/PR sem o operador pedir.

## Steps

### Step 1: Adicionar as abas Clientes e Vendas ao shell (com Clientes como principal)

Em `web/app-gestao.js`:
- `GES_TABS` (`:8-12`): coloque `clientes` e `vendas` **no início** (ordem do menu):
  ```javascript
  const GES_TABS = [
    ['clientes', 'Clientes', 'users'],
    ['vendas',   'Vendas',   'shopping-cart'],
    ['estoque',  'Estoque',  'boxes'],
    ['produtos', 'Produtos', 'package'],
    ['criar',    'Criar',    'plus'],
  ];
  ```
  (Confira os ícones/labels atuais e mantenha os das 3 existentes.)
- Default: `let GES_TAB = 'clientes';` (a aba principal ao abrir a Gestão).
- `renderTab()` (`:126-130`): adicione os dois primeiros ramos como **stub**:
  ```javascript
  if (GES_TAB === 'clientes') { $('ges-body').innerHTML = '<p class="text-sm text-slate-500">Clientes — em breve (Plano 029).</p>'; return; }
  if (GES_TAB === 'vendas')   { $('ges-body').innerHTML = '<p class="text-sm text-slate-500">Vendas — em breve (Plano 030).</p>'; return; }
  ```

**Verify**: `node --check web/app-gestao.js` → exit 0; servindo logado, `/gestao.php`
abre já na aba **Clientes** e mostra 5 botões de aba.

### Step 2: Liberar a Gestão para o papel `analitico` e renomear

Em `web/inc/roles.php`:
- `ACCESS['gestao']` (`:19`): de `['admin','loja']` para `['admin','analitico','loja']`.
  (A escrita segue bloqueada no backend por `loja_write.php:13` — analítico só lê.)
- `PAGE_META['gestao']` (`:31`): rótulo de `'Gestão Loja'` para `'Gestão'`.

**Verify**: `php -l web/inc/roles.php` → sem erros; logado como papel `analitico`,
"Gestão" aparece no menu.

### Step 3: Aposentar a página "Loja Integrada" do menu (sem apagar arquivos)

Como Clientes/Vendas/Estoque/Produtos passam a viver na Gestão, a entrada "Loja
Integrada" some do menu para não duplicar. **Desligamento seguro (reversível)**:
- Em `PAGE_META` remova a linha `'loja'` (`roles.php:29`) **ou** mova-a para um
  comentário (como foi feito com `studio` em `roles.php:32`). Mantenha `ACCESS['loja']`
  e o arquivo `loja.php` no disco (a migração 029/030 ainda vai copiar código de lá).
- Isto tira "Loja Integrada" de `pages_for_role()` (`roles.php:49-55`), logo do menu.

**STOP** se `default_page_for()` (`roles.php` logo após `:55`) apontava para `loja`
como primeira página de algum papel — nesse caso o login quebraria. Verifique a ordem
de `PAGE_META`: após remover `loja`, a primeira página de `admin/analitico` deve ser
`organico` e de `loja` deve ser `gestao`. Se não for, ajuste a ordem e reporte.

**Verify**: `grep -n "'loja'" web/inc/roles.php` → aparece só em `ACCESS`/`DATA_FILES`,
não em `PAGE_META`; logado como papel `loja`, o menu mostra "Gestão" e **não** "Loja Integrada".

### Step 4: Sanidade da navegação

Sirva logado e confirme que os 3 papéis enxergam o esperado:
- `admin` → Orgânico, Anúncios, **Gestão**, Ficha, Administração.
- `analitico` → Orgânico, Anúncios, **Gestão**, Ficha.
- `loja` → **Gestão** (só).

**Verify**: navegar em cada papel; nenhuma rota 403 ao abrir Gestão; a aba Clientes
carrega o stub sem erro no console (`node --check` já cobre a sintaxe).

## Test plan

- Sem suíte formal. Verificação é visual + `node --check`/`php -l`.
- Caso de regressão a conferir manualmente: login de cada papel cai numa página
  permitida (não em `membro.php`) — cobre o risco do Step 3.

## Done criteria

- [ ] `node --check web/app-gestao.js` exit 0 e `php -l web/inc/roles.php` sem erros
- [ ] `GES_TABS` tem `clientes` e `vendas`; `GES_TAB` default = `clientes`
- [ ] `ACCESS['gestao']` inclui `analitico`; rótulo = "Gestão"
- [ ] "Loja Integrada" não aparece mais no menu (fora de `PAGE_META`); `loja.php` **não** foi apagado
- [ ] Login dos 3 papéis cai numa página permitida
- [ ] `git status` sem arquivos fora do escopo
- [ ] status atualizado em `plans/README.md`

## STOP conditions

- Excertos de "Current state" não batem (drift) — pare.
- Remover `loja` de `PAGE_META` faria algum papel logar em `membro.php` — pare e ajuste ordem.
- Aparecer necessidade de tocar `app-loja.js`/backend — é 029/030, fora daqui.

## Maintenance notes

- Os Planos **029** (Clientes) e **030/031** (Vendas) preenchem os stubs criados aqui;
  eles vão portar código de `app-loja.js`. Só depois que ambos landarem é seguro
  **apagar** `loja.php`/`app-loja.js` (deixe um follow-up para isso, não faça agora).
- Revisor: cheque que nenhum papel perdeu acesso a dado que via antes (Clientes/Pedidos
  eram visíveis ao `analitico` via `loja`; agora via `gestao`).
- A aba **Criar** (produto) já existe e continua; a aba **Vendas** terá o "Criar pedido"
  (Plano 031) — não confundir as duas.
