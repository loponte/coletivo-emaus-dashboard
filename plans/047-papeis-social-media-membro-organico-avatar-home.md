# Plan 047: Papéis novos — "Social Media" (Orgânico+Anúncios+só Tráfego×Vendas) e "Membro" vê Orgânico + foto do header volta pra home

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte — não improvise. Ao terminar, atualize
> a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 3f5299d..HEAD -- web/inc/roles.php web/admin.php web/api/users.php web/app-gestao.js web/index.php web/anuncios.php web/gestao.php`
> Se algum arquivo em escopo mudou desde a escrita do plano, compare os excertos
> de "Current state" com o código vivo; divergência = STOP.

## Status

- **Priority**: P1 (pedido do operador 2026-07-06)
- **Effort**: M
- **Risk**: MED (mexe em RBAC — errar aqui vaza página pra papel errado)
- **Depends on**: none (mas coordene com 048/051/052, que tocam `app-gestao.js` — execute este ANTES deles ou depois de todos, nunca em paralelo)
- **Category**: feature (RBAC/UX)
- **Planned at**: commit `3f5299d`, 2026-07-06

## Why this matters

O operador vai dar acesso ao time: uma pessoa de **social media** precisa ver
Orgânico, Anúncios e, na Gestão, **somente a aba Tráfego × Vendas** (nada de
clientes, vendas ou produtos). E o papel **membro** (hoje sem nenhuma página —
cai num "em breve") passa a ver **somente o Orgânico**. Além disso, a foto/chip
de conta no header deve ser **clicável e voltar pra home** (a primeira página
permitida do papel). Sem isso, o operador não consegue delegar o painel sem
expor dados de loja/produção.

## Current state

- `web/inc/roles.php` — **fonte única** de papéis × acesso (o arquivo inteiro tem 63 linhas):

```php
// roles.php:5-24
const ROLES = ['admin', 'analitico', 'loja', 'membro'];

const ROLE_LABEL = [
  'admin'     => 'Administrador',
  'analitico' => 'Analítico',
  'loja'      => 'Loja',
  'membro'    => 'Membro',
];

// recurso => papéis que podem acessar
const ACCESS = [
  'organico' => ['admin', 'analitico'],
  'anuncios' => ['admin', 'analitico'],
  'loja'     => ['admin', 'analitico', 'loja'],
  'gestao'   => ['admin', 'analitico', 'loja'],   // analítico só lê — escrita gated no backend (loja_write.php)
  'ficha'    => ['admin', 'analitico'],
  'studio'   => [],
  'admin'    => ['admin'],
  // 'membro' ainda não tem páginas — fica só a tag (decidir depois)
];
```

- `roles.php:38-43` — `DATA_FILES` mapeia `api/data.php?f=` → recurso exigido
  (`'dashboard'=>'organico'`, `'ads'=>'anuncios'`, `'loja'=>'loja'`, `'ga4'=>'gestao'`).
- `roles.php:59-63` — `default_page_for(role)` = primeira página permitida (é a "home" do papel).
- `web/api/loja_proxy.php:10` — leitura ao vivo exige `role_can($u['role'], 'loja')`.
- `web/api/loja_write.php:13` — escrita exige `in_array($u['role'], ['admin','loja'])` — **não mexer**.
- `web/app-gestao.js:8-17` — as abas da Gestão são filtradas só por `GES_RO`:

```js
// app-gestao.js:8-17
const GES_RO = (window.__ROLE === 'analitico'); // somente leitura ...
const GES_TABS = [
  ['clientes', 'Clientes',        'users'],
  ['vendas',   'Vendas',          'shopping-cart'],
  ['trafego',  'Tráfego × Vendas', 'trending-up'],
  ['estoque',  'Estoque',         'package'],
  ['produtos', 'Produtos',        'boxes'],
  ['criar',    'Criar produto',   'plus-square'],
].filter(([k]) => !(GES_RO && k === 'criar'));
let GES_TAB = 'clientes';
```

- `web/admin.php:26-30` — badges de papel no CSS (`.b-admin`, `.b-analitico`, `.b-loja`, `.b-membro`);
  `admin.php:163-170` — `<select id="u-role">` com os 4 papéis; `admin.php:93-94` — legenda dos papéis.
- `web/api/users.php:15-16` — a listagem ordena por `CASE role WHEN "admin" THEN 0 WHEN "analitico" THEN 1 WHEN "loja" THEN 2 ELSE 3 END`.
- Chip de conta (foto) no header — HOJE NÃO é link, só um `<div>`:

```html
<!-- index.php:80-86 (igual em anuncios.php:77-83 e gestao.php:68-74) -->
<div class="hidden xl:flex items-center gap-2.5 glass rounded-xl pl-2 pr-3 py-1.5">
  <img id="acc-pic" alt="Foto do perfil" class="w-8 h-8 rounded-lg object-cover bg-ink-500" />
  ...
</div>
```

- `web/membro.php` — página "sem páginas liberadas" (fallback de papel sem acesso). Continua existindo.
- Convenção do repo: PHP sem framework, `h()` para escapar, comentários em PT-BR explicando o porquê.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe PHP | `php -l web/inc/roles.php && php -l web/admin.php && php -l web/api/users.php` | "No syntax errors" |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Servir local | `php -S localhost:8100 -t web` (requer `painel-config.php` de dev acima do docroot) | sobe |

## Scope

**In scope** (únicos arquivos a modificar):
- `web/inc/roles.php`
- `web/admin.php`
- `web/api/users.php`
- `web/app-gestao.js` (só o filtro de abas por papel)
- `web/index.php`, `web/anuncios.php`, `web/gestao.php` (chip de conta vira link)
- `plans/README.md` (status)

**Out of scope** (NÃO tocar):
- `web/api/loja_write.php` — a escrita continua admin/loja (o Plano 051 é quem mexe nela).
- `web/inc/auth.php`, `web/inc/db.php` — o papel é um TEXT livre no banco; não precisa de migração.
- `web/ficha.php` / `web/app-ficha.js` — social/membro NÃO ganham ficha.
- `web/membro.php` — continua como fallback.

## Git workflow

- Branch: `advisor/047-papeis-social-membro`
- Commits: `feat(rbac): papel social media`, `feat(rbac): membro vê orgânico`, `feat(ux): chip de conta volta pra home`.
- Sem push/PR sem o operador.

## Steps

### Step 1: `roles.php` — papel `social` + membro no Orgânico

Em `web/inc/roles.php`:

1. `ROLES` → `['admin', 'analitico', 'loja', 'social', 'membro']`.
2. `ROLE_LABEL` → adicionar `'social' => 'Social Media'`.
3. `ACCESS`:
   - `'organico' => ['admin', 'analitico', 'social', 'membro']`
   - `'anuncios' => ['admin', 'analitico', 'social']`
   - `'gestao'   => ['admin', 'analitico', 'loja', 'social']` — social só lê, e só a
     aba Tráfego (filtro no front, Step 3); escrita continua bloqueada no backend.
   - `'loja'     => ['admin', 'analitico', 'loja', 'social']` — social precisa do
     recurso `loja` para o proxy de LEITURA (drill-down de variações do Plano 050 e
     o snapshot `f=loja`). É leitura; a escrita é outro gate (`loja_write.php`).
   - Demais recursos: sem mudança (social/membro NÃO entram em `ficha` nem `admin`).
4. Comentário da linha `'membro'` (roles.php:23) — atualizar: membro agora vê Orgânico.

**Verify**: `php -l web/inc/roles.php` → sem erros. E:
`php -r "require 'web/inc/roles.php'; var_export(pages_for_role('social')); var_export(pages_for_role('membro'));"`
→ social = `['organico','anuncios','gestao']`; membro = `['organico']`.

### Step 2: Admin — cadastro conhece os papéis novos

1. `web/admin.php:26-30` — adicionar o badge:
   `.b-social{ background:rgba(236,72,153,.18); color:#f9a8d4; }` (rosa `brand-pink`, coerente com a paleta `C` do `app-shared.js:6-11`).
2. `web/admin.php:163-170` — no `<select id="u-role">`, adicionar
   `<option value="social">Social Media — Orgânico, Anúncios e Tráfego×Vendas</option>`
   e trocar o texto do membro para `Membro — só o Orgânico`.
3. `web/admin.php:93-94` — atualizar a legenda: `<b>social</b> vê Orgânico, Anúncios e só a aba Tráfego×Vendas da Gestão · <b>membro</b> só o Orgânico`.
4. `web/api/users.php:15-16` — ordenação:
   `CASE role WHEN "admin" THEN 0 WHEN "analitico" THEN 1 WHEN "loja" THEN 2 WHEN "social" THEN 3 ELSE 4 END`.
   (A validação de `users.php:30` usa `ROLES` — já pega o papel novo sozinha.)
5. `web/app-admin.js` — **verifique antes de mexer**: se o badge/label do papel vier
   de `ROLE_LABEL` retornado pela API (`users.php:17` devolve `roles`/`role_label`),
   não há nada a fazer no JS. Só edite se houver lista de papéis hardcoded.

**Verify**: `php -l web/admin.php && php -l web/api/users.php` → ok. Local: criar um
usuário de teste com papel Social Media pelo Admin → aparece com badge rosa.

### Step 3: Gestão — social só enxerga a aba Tráfego × Vendas

Em `web/app-gestao.js:8-17`, troque o filtro por papel:

```js
const GES_RO = (window.__ROLE === 'analitico' || window.__ROLE === 'social');
// abas por papel: social só vê o Tráfego×Vendas (decisão do operador 2026-07-06)
const GES_TABS_ALL = [ /* ... a lista atual ... */ ];
const GES_TABS = (window.__ROLE === 'social')
  ? GES_TABS_ALL.filter(([k]) => k === 'trafego')
  : GES_TABS_ALL.filter(([k]) => !(GES_RO && k === 'criar'));
let GES_TAB = (window.__ROLE === 'social') ? 'trafego' : 'clientes';
```

> Racional: `GES_TAB` inicial precisa ser uma aba que o papel VÊ, senão a página
> abre vazia. O backend continua protegendo a escrita (`loja_write.php:13` não
> inclui `social`) — o filtro de abas é UX, não a fronteira de segurança.

**Verify**: `node --check web/app-gestao.js` → exit 0. Local, logado como social:
Gestão mostra só a aba Tráfego × Vendas e ela abre por padrão.

### Step 4: Chip de conta (foto) vira link pra home

Nos 3 headers (`web/index.php:80-86`, `web/anuncios.php:77-83`, `web/gestao.php:68-74`),
troque o `<div class="hidden xl:flex ...">` do chip por um `<a>` com o mesmo visual:

```php
<a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início"
   class="hidden xl:flex items-center gap-2.5 glass rounded-xl pl-2 pr-3 py-1.5 hover:ring-2 hover:ring-brand-blue/30 transition-shadow focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
  ... (conteúdo interno idêntico: img#acc-pic + nome + seguidores) ...
</a>
```

E faça o mesmo com o bloco de marca da **sidebar** (`index.php:30-38`,
`anuncios.php` equivalente, `gestao.php:29-37`) e o bloco de marca **mobile** do
header (`index.php:60-66`, `gestao.php:56-62`): envolver logo+nome num
`<a href="<?= h(default_page_for($me['role'])) ?>">`. Em telas <xl o chip não
aparece — o logo mobile clicável cobre o caso do celular.

> `default_page_for()` vem de `roles.php:59-63` e já está carregado em toda página
> (via `inc/guard.php`). Para membro = `index.php`; para social = `index.php`;
> para loja = `gestao.php`. "Home" certa por papel, sem hardcode.

**Verify**: `php -l` nas 3 páginas → ok. Local: clicar na foto (desktop) e no
logo (mobile ≤ 390px) volta pra primeira página do papel, em todas as páginas.

### Step 5: Teste de fumaça por papel

Com o servidor local e um usuário de cada papel (crie pelo Admin):

| Papel | index.php | anuncios.php | gestao.php | ficha.php | admin.php |
|---|---|---|---|---|---|
| social | ✅ abre | ✅ abre | ✅ só aba Tráfego | 🔒 403 | 🔒 403 |
| membro | ✅ abre | 🔒 403 | 🔒 403 | 🔒 403 | 🔒 403 |

E os endpoints (logado como social): `api/data.php?f=dashboard` 200,
`?f=ads` 200, `?f=ga4` 200, `?f=loja` 200; `api/loja_write.php` (POST qualquer)
→ **403**. Logado como membro: `?f=dashboard` 200; `?f=ads`/`?f=ga4`/`?f=loja` → 403.

**Verify**: a tabela acima confere em todos os cruzamentos (o 403 de página usa
`render_403` de `guard.php:37-51`, com botão "Voltar" pra home do papel).

## Test plan

Sem suíte formal (convenção do repo). A verificação é o Step 5 (matriz papel ×
página × endpoint) + os `php -l`/`node --check` de cada step.

## Done criteria

- [ ] `php -r "require 'web/inc/roles.php'; ..."` (Step 1) devolve as listas certas
- [ ] `php -l` em roles/admin/users/index/anuncios/gestao sem erros; `node --check web/app-gestao.js` exit 0
- [ ] Matriz do Step 5 confere (social: 3 páginas, só aba Tráfego; membro: só Orgânico)
- [ ] `api/loja_write.php` continua 403 para social (grep: `grep -n "admin', 'loja'" web/api/loja_write.php` inalterado)
- [ ] Foto do header e logo mobile/sidebar levam pra `default_page_for($me['role'])` nas 3 páginas
- [ ] `git status` sem arquivos fora do escopo; `plans/README.md` atualizado

## STOP conditions

- Excertos de `roles.php`/`app-gestao.js` não batem com o vivo (drift) — pare.
- `app-admin.js` tiver papéis hardcoded num formato inesperado — pare e reporte
  (o Step 2.5 assume que ele lê `role_label` da API).
- Se ao logar como `social` a Gestão quebrar porque outra mudança (Planos 048–052)
  alterou `GES_TABS` de forma incompatível — pare, releia o arquivo e reporte o
  conflito de ordem de execução em vez de resolver no improviso.
- Qualquer verificação falhar 2× após tentativa de conserto.

## Maintenance notes

- **Toda** mudança futura de acesso é em `roles.php` (fonte única). Se um dia o
  social precisar ver mais uma aba da Gestão, o lugar é o filtro do Step 3 — e
  lembre que abas são UX; recurso/endpoint é o que protege.
- O Plano 050 (drill-down de variações no Tráfego) depende do social ter o recurso
  `loja` (leitura) — concedido aqui. O Plano 051 desativa a escrita de produto no
  backend para TODOS os papéis.
- Revisor: conferir que nenhum papel novo entrou em `ficha`/`admin`, e que
  `GES_TAB` inicial do social é `trafego` (senão a página abre vazia).
