# Plan 159: Metas sai de dentro da Gestão e vira uma página própria, no estilo do Processos

> **Executor instructions**: siga passo a passo, rode toda verificação, pare nas
> "STOP conditions". Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat adf6a29..HEAD -- web/inc/roles.php web/api/metas.php web/api/cupons.php web/app-gestao.js web/painel.php`
> Divergência com "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: MED (mexe em `inc/roles.php`, que é a fonte única de permissão)
- **Depends on**: `plans/154-tema-claro-unico.md` e
  `plans/155-seletor-de-periodo-unico.md` (a página nova nasce já com os dois)
- **Category**: direction / dx
- **Planned at**: commit `adf6a29`, 2026-08-03

## Why this matters

"Metas" hoje é uma aba dentro de **Gestão**, e dentro dela há **mais quatro
sub-abas** (Metas, Top clientes, Perfil do cliente, Cupons). São três níveis de
navegação para chegar a "quanto vendi hoje contra o alvo do dia" — o número que
mais se olha no painel inteiro. E, por estar aninhada, ela nunca ganhou o
tratamento que a página **Processos** (`painel.php`) tem: linha de cartões
grandes, gráficos, série no tempo.

O operador pediu duas coisas: **tirar Metas da Gestão, pondo junto de
Relatórios**, e **fazer dela um dashboard no estilo do Processos, com tudo o que
está na aba hoje**.

Há um bônus escondido: `api/metas.php` já calcula `serie_mensal` (últimos ~13
meses de receita e pedidos) e **ninguém consome** — o dado é gerado, trafega e é
jogado fora a cada carregamento. A página nova o transforma no gráfico que hoje
não existe.

## A decisão de permissão — RESOLVIDA pelo operador

> ✅ **DECIDIDO em 2026-08-03: "metas continuam para loja".** O papel `loja`
> mantém acesso às Metas. É exatamente o que este plano já fazia por padrão —
> a decisão só deixa de ser pendência e passa a ser requisito. **Não** troque
> `ACCESS['metas']` para `['admin','analitico']`; se alguém fizer isso num PR
> futuro, está contrariando decisão registrada.

O parágrafo abaixo explica **por que** o plano foi desenhado assim, e continua
valendo como raciocínio.

"Mover para Relatórios" tem uma consequência que precisa estar explícita.

`web/inc/roles.php:30` — hoje, e por decisão registrada **de 03/08/2026**:

```php
  'relatorios' => ['admin', 'analitico'],
```

com o comentário logo acima (`:25-29`):

```php
  // Relatórios escritos (faturamento, conversão, desempenho de peça). Restrito ao
  // ANALÍTICO por decisão do operador em 03/08/2026 — nasceu com 'loja' junto e ele
  // cortou: relatório cruza faturamento, margem de conteúdo e comportamento de cliente,
  // e isso não é leitura de quem opera a loja.
```

Metas, hoje, é visível para **`admin`, `analitico` e `loja`** (`roles.php:59`).
Se Metas virar conteúdo de `relatorios.php`, **o papel `loja` perde as metas** —
silenciosamente, sem ninguém pedir isso.

**Este plano faz o seguinte**: Metas vira um **recurso próprio** (`metas`), com
o público que ela já tem hoje (`admin`, `analitico`, `loja`), e é **posicionada
no menu dentro do grupo "Relatórios"**. O `NAV_TREE` do repo já separa
agrupamento de permissão exatamente para isso (`roles.php:98-101`: "Isto é
APRESENTAÇÃO — a permissão continua saindo de ACCESS").

Assim o pedido "mover para relatório" é atendido na navegação, e ninguém perde
acesso por efeito colateral. **Se o operador de fato quiser tirar Metas do papel
`loja`**, é uma linha (`'metas' => ['admin','analitico']`) e uma decisão dele —
escreva isso no PR e deixe a escolha registrada.

## Current state

### Onde Metas vive hoje

- `web/inc/roles.php:57-65` — a aba:
  ```php
  const GESTAO_TABS = [
    ['clientes',  'Clientes & Vendas', 'users',       ['admin', 'analitico', 'loja', 'vendedor']],
    ['metas',     'Metas',             'target',      ['admin', 'analitico', 'loja']],
    ['trafego',   'Tráfego × Vendas',  'trending-up', ['admin', 'analitico', 'loja', 'social']],
    ['produtos',  'Produtos',          'boxes',       ['admin', 'analitico', 'loja', 'vendedor']],
    ['processos', 'Processos',         'factory',     []],
  ];
  ```
- `web/inc/roles.php:38-48` — o sub-recurso que os endpoints checam:
  ```php
  const GESTAO_SUB = [
    'clientes' => ['admin', 'analitico', 'loja', 'vendedor'],
    'metas'    => ['admin', 'analitico', 'loja'],
    'cupons'   => ['admin', 'analitico', 'loja'],
    'ga4'      => ['admin', 'analitico', 'loja', 'social'],
    'processos' => [],
  ];
  ```
- `web/app-gestao.js:16` — `const GES_TABS_VALIDAS = ['clientes', 'metas', 'trafego', 'produtos'];`
- `web/app-gestao.js:204-683` — todo o código de Metas: `renderMetas`,
  `paintMetasSubBtns`, `drawMetasSub`, `metaSelo`, `metaCard`, `metasSubMetas`,
  `metasSubTop`, `paintTopNBtns`, `fetchMetasTop`, `metasSubPerfil`,
  `metasSubCupons`, `fetchCupons`, `cupChip`, `rankBarra`, `drawCupons`.
  Estado: `METAS_DATA`, `METAS_SUB`, `METAS_TOP_N`, `METAS_KEY`, `METAS_SEM_MES`,
  `CUP_JAN`, `CUP_DATA`, `CUP_DE`, `CUP_ATE`.

### As guardas dos endpoints

```
web/api/metas.php:30-31   role_can('gestao') && gestao_sub_can('metas')
web/api/cupons.php:16-17  role_can('gestao') && gestao_sub_can('cupons')
web/api/clientes.php:17-18 role_can('gestao') && gestao_sub_can('clientes')
```

`api/clientes.php` também serve a aba **Clientes & Vendas**, que **fica na
Gestão** — não mexa na guarda dele.

### O que `api/metas.php` devolve (e o que é ignorado)

`web/api/metas.php:105-113`:
```php
json_out([
  'ok' => true,
  'serie_anual'     => $serie_anual,     // usado (barras CSS)
  'serie_mensal'    => $serie_mensal,    // ⚠️ NUNCA consumido pelo front
  'ticket_medio'    => ['geral' => …, 'por_estado' => …, 'por_cidade' => …],  // usado
  'realizado'       => $realizado,       // usado
  'meta_anual_base' => $meta_anual_base, // usado
]);
```
Confirme com `grep -rn "serie_mensal" web/` — hoje só aparece no próprio endpoint.

### Um comentário desatualizado que muda a solução

`web/app-gestao.js:299` diz:
```js
  // série anual em barras CSS (gestao.php não carrega Chart.js — mkChart quebraria).
```
**Isso não é mais verdade.** `web/gestao.php:14` carrega
`chart.js@4.4.4/dist/chart.umd.min.js` — e `renderProcessos()`, no mesmo arquivo,
chama `mkChart`. As barras de CSS são um resquício. Na página nova, use
`mkChart`; e corrija o comentário se o trecho for reaproveitado.

`web/relatorios.php` **não** carrega Chart.js — a página nova precisa incluir.

### O modelo a copiar: `painel.php` (Processos)

- `web/painel.php` — shell padrão do repo, com Chart.js e um `<div id="content">`
  vazio, tudo injetado por `web/app-painel.js`.
- O layout de referência está em `web/app-gestao.js:1487-1556` (`drawProcessos`):
  card de período no topo → `grid grid-cols-2 lg:grid-cols-5` de cartões de KPI →
  `grid lg:grid-cols-2` com dois gráficos → um gráfico largo → lista clicável.
  **Esse é o "estilo de processos" que o operador pediu.**

### Convenções

- Toda página nova precisa entrar em `PAGE_META` + `ACCESS` + `NAV_TREE`
  (`inc/roles.php`) — é a fonte única. Nunca cheque papel direto na página.
- `require __DIR__ . "/inc/guard.php"; $me = require_role("<recurso>");` no topo.
- `nav_script($me)` antes de `app-shared.js`.
- `esc()` em dado no JS, `h()` no PHP.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe PHP | `for f in web/*.php web/inc/*.php web/api/*.php; do php -l "$f" >/dev/null \|\| echo "FALHOU $f"; done` | sem "FALHOU" |
| Sintaxe JS | `for f in web/app-*.js; do node --check "$f" \|\| echo "FALHOU $f"; done` | sem "FALHOU" |
| Servidor local | `php -S localhost:8899 -t web` | serve |

## Scope

**In scope**:
- `web/inc/roles.php` (novo recurso `metas`; tirar a aba da Gestão)
- `web/metas.php` (criar)
- `web/app-metas.js` (criar)
- `web/api/metas.php` (trocar a guarda)
- `web/api/cupons.php` (trocar a guarda)
- `web/app-gestao.js` (remover o bloco de Metas)

**Out of scope**:
- `web/api/clientes.php` — serve também a aba Clientes & Vendas, que fica na
  Gestão. A guarda dele **não muda**. A página de Metas o consome em
  `?recorte=top`, e `role_can('gestao')` continua valendo para os três papéis que
  verão Metas — confirme isso no Passo 1 antes de seguir.
- `web/relatorios.php` — a lista de relatórios escritos continua como está. Metas
  fica **ao lado** dela no menu, não dentro do arquivo.
- Qualquer mudança em **quem** pode ver Metas. O público é o mesmo de hoje
  (`admin`, `analitico`, `loja`). Mudar isso é decisão do operador (ver acima).
- A lógica de cálculo em `api/metas.php` (SQL, `PEDIDO_PAGO_SQL`, pró-rata). Só a
  guarda muda. Mexer no número e na tela no mesmo PR torna impossível saber qual
  dos dois mudou o resultado.
- `localStorage` `emaus-meta-anual` — a chave continua a mesma, para o operador
  não perder a meta que já configurou.

## Git workflow

- Branch: `advisor/159-metas-pagina-propria`
- Commits: (1) recurso + página vazia; (2) conteúdo da página; (3) remoção da aba.

## Steps

### Step 1: Criar o recurso `metas` em `inc/roles.php`

1. Em `ACCESS`, acrescente **depois** de `'relatorios'`:
   ```php
     // Plano 159: Metas saiu de dentro da Gestão e virou página. O público é
     // EXATAMENTE o que a aba tinha (GESTAO_TABS['metas']) — mover de lugar não
     // pode mudar quem vê. Ela aparece sob "Relatórios" no menu (NAV_TREE), mas
     // NÃO herda ACCESS['relatorios'], que é só admin+analitico: agrupamento é
     // apresentação, permissão é aqui.
     'metas'    => ['admin', 'analitico', 'loja'],
   ```
2. Em `PAGE_META`, acrescente (a ORDEM define a página inicial —
   `default_page_for` pega a primeira permitida; ponha **depois** de
   `'relatorios'`, no fim, para ninguém cair em Metas ao logar):
   ```php
     'metas'      => ['metas.php',      'Metas',       'target'],
   ```
3. Em `NAV_TREE`, troque `['page', 'relatorios']` por um grupo:
   ```php
     ['group', 'Relatórios', 'file-text', ['relatorios', 'metas']],
   ```
   > Um grupo só aparece se ao menos um filho for permitido (`guard.php:44-52`).
   > Para o papel `loja`, o grupo aparece com **só** Metas dentro — que é o
   > comportamento certo.
   >
   > ⚠️ O rótulo do filho `relatorios` continua sendo "Relatórios"
   > (`PAGE_META`), então o menu mostra "Relatórios › Relatórios". Renomeie o
   > rótulo da PÁGINA para `'Publicados'`, mantendo o do grupo como "Relatórios":
   > `'relatorios' => ['relatorios.php', 'Publicados', 'file-text'],`
4. Em `GESTAO_TABS`, remova a linha de `metas` e deixe a nota:
   ```php
     // 'metas' saiu para metas.php no plano 159 (2026-08-03). NÃO devolva aqui:
     // haveria duas telas com o mesmo número e o mesmo localStorage de meta anual.
   ```
5. Em `GESTAO_SUB`, **mantenha** `'metas'` e `'cupons'` por ora — o Passo 3 troca
   as guardas dos endpoints e o Passo 6 limpa o que sobrar.

**Verify**: `php -l web/inc/roles.php` → `No syntax errors detected`
**Verify**: rode e confira a nav de cada papel:
```
php -r 'require "web/inc/roles.php";
foreach (ROLES as $r) { printf("%-10s => %s\n", $r, implode(", ", pages_for_role($r))); }'
```
→ `metas` aparece para `admin`, `analitico`, `loja` e **para mais ninguém**.
**Verify**: `php -r 'require "web/inc/roles.php";
foreach (ROLES as $r) printf("%-10s -> %s\n", $r, default_page_for($r));'`
→ **nenhum** papel cai em `metas.php` ao logar.

### Step 2: Criar `web/metas.php`

Copie `web/painel.php` como base (é o shell com Chart.js) e ajuste:

- `$me = require_role("metas");`
- `<title>Emaús · Metas</title>`
- Subtítulo da sidebar e do topo: `Metas`
- `<h1 class="font-display text-2xl font-bold text-white">Metas</h1>` e, abaixo,
  `<p class="text-xs text-slate-400">Faturamento pago × alvo · números do banco, sem IA</p>`
- Mantenha os `<script>` de Chart.js e Lucide.
- Se `plans/154` já tiver sido executado, a página nasce **sem** `class="dark"`,
  sem aurora e sem `#theme-toggle`. Se ainda não, copie o shell como está —
  o 154 passará por ela.
- Se `plans/156` já tiver sido executado, use `<?= user_chip($me) ?>`.
- Troque o `<script src="app-painel.js">` por `<script src="app-metas.js">`.

**Verify**: `php -l web/metas.php` → sem erro
**Verify (navegador)**: `metas.php` carrega, mostra a sidebar com "Metas" ativo
dentro do grupo "Relatórios", e o `#content` vazio. Console limpo.

### Step 3: Trocar as guardas de `api/metas.php` e `api/cupons.php`

Em `web/api/metas.php`, substitua as linhas 30-31 por:
```php
// Plano 159: Metas virou recurso próprio (deixou de ser sub-aba da Gestão).
if (!role_can($u['role'], 'metas')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
```

Em `web/api/cupons.php`, substitua as linhas 16-17 por:
```php
// Plano 159: Cupons é um bloco da página Metas; a permissão acompanha 'metas'.
if (!role_can($u['role'], 'metas')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
```

> `GESTAO_SUB['metas']` e `GESTAO_SUB['cupons']` tinham **exatamente**
> `['admin','analitico','loja']`, e `ACCESS['metas']` tem os mesmos três. A troca
> é neutra em permissão — confira isso lendo, não confie neste texto.

**Verify**: `for f in web/api/*.php; do php -l "$f" >/dev/null || echo F; done` → vazio
**Verify (403 real)**: entre com um usuário `social` (que tem `gestao` mas não
`metas`) e chame `api/metas.php` — deve responder `403`. Se não houver usuário
`social` no banco de dev, crie um em `admin.php`.

### Step 4: Escrever `web/app-metas.js` — o dashboard estilo Processos

Mova (não reescreva) o código de Metas de `app-gestao.js:204-683` para o arquivo
novo, e **reorganize a apresentação**: as 4 sub-abas viram **uma página que
rola**, com a mesma hierarquia visual do `drawProcessos`.

Estrutura alvo, de cima para baixo:

1. **Período** — `periodoControl` do plano 155 (`modo: 'exato'`), governando o
   bloco de Cupons. Se o 155 ainda não tiver sido executado, mantenha os
   `.cwin-btn` como estão e deixe um `TODO plano 155`.
2. **Linha de KPI** (`grid grid-cols-1 sm:grid-cols-3 gap-3`): Hoje · Esta semana ·
   Este mês. Reuse `metaCard()` e `metaSelo()` **sem alterar o cálculo** — a
   pró-rata de `metasSubMetas()` (`app-gestao.js:288-297`) vem inteira.
3. **Como a meta se divide** — o card explicativo atual, e o campo de meta anual
   (`#meta-anual-in`, `localStorage` `emaus-meta-anual`). Mesma chave.
4. **Gráficos**, `grid lg:grid-cols-2 gap-4`:
   - **Faturamento por ano** — troque as barras CSS por `mkChart('chart-metas-ano',
     'bar', …, { indexAxis: 'y', scales: { x: axisX(), y: axisYcat() } })`,
     no mesmo idioma de `drawProcCharts()` (`app-gestao.js:1561-1565`).
   - **Faturamento mês a mês** — `mkChart('chart-metas-mes', 'line', …)` lendo
     `METAS_DATA.serie_mensal`. **Este gráfico não existe hoje**: o endpoint já
     manda o dado e ninguém o desenha. Rótulo do eixo: `MM/AAAA` → use `dmd`-like
     (`'08/26'`), formatando de `'2026-08'`.
5. **Ticket médio** — os 3 cartões de `metasSubPerfil()` (geral, pedidos, receita)
   + as duas tabelas (por estado, por cidade) em `grid lg:grid-cols-2`.
6. **Top 20 clientes** — o conteúdo de `metasSubTop()` (`api/clientes.php?recorte=top`),
   com o toggle 10/15/20.
7. **Cupons** — o conteúdo de `drawCupons()` inteiro: faixa de alertas, rank de
   influenciadores (desktop tabela + mobile cards), "Ainda sem venda", "Cupons
   mais usados". **Preserve a guarda de corrida de `fetchCupons`**
   (`app-gestao.js:447-448`) — ela compara janela e datas.

Regras ao mover:

- **Não altere nenhuma conta.** `metaSelo`, `metaCard`, `metaAnual*`,
  `METAS_SEM_MES = 4.345`, o cálculo de `diaSemana`, os filtros de
  `venderam`/`semVenda`, `rankBarra` com piso de 2% só para quem faturou — tudo
  vem como está. Se algo parecer errado, **reporte**, não corrija aqui.
- Troque as referências a `$('metas-body')` e `$('ges-body')` pelos ids da página
  nova.
- `boot()` do arquivo novo segue o molde de `app-painel.js`:
  `buildTopNav('metas'); bindShellControls(); applyTheme(currentTheme(), false);
  loadIdentity();` e então o fetch de `api/metas.php`.
- Cada bloco pesado (Top clientes, Cupons) faz o **próprio** fetch e desenha
  quando chega — não faça a página esperar todos. Use o padrão de guarda
  `if (!box.isConnected) return;` que `fetchMetasTop` já usa (`:375`).

**Verify**: `node --check web/app-metas.js` → exit 0
**Verify (navegador)**: `metas.php` mostra, na ordem: período, 3 cartões de meta,
o card de divisão, 2 gráficos, ticket médio, Top 20, Cupons. Console limpo.
**Verify (número não mudou)**: abra `gestao.php?tab=metas` (ainda existe neste
ponto) e `metas.php` lado a lado e confira que **Hoje, Esta semana e Este mês
trazem exatamente os mesmos valores**. Anote os 3 pares no PR. Se divergirem, é
STOP.

### Step 5: Remover a aba Metas da Gestão

Só depois do Passo 4 verificado.

1. `web/app-gestao.js:16` → `const GES_TABS_VALIDAS = ['clientes', 'trafego', 'produtos'];`
2. `web/app-gestao.js:198` → apague `if (GES_TAB === 'metas') return renderMetas();`
3. Apague o bloco `app-gestao.js:204-683` inteiro (de
   `/* ====================== METAS (Plano 069)` até o fim de `drawCupons()`),
   incluindo as variáveis de estado `METAS_*` e `CUP_*`.
4. Deixe no lugar:
   ```js
   /* METAS saiu daqui no plano 159 (2026-08-03): virou a página metas.php +
      app-metas.js, no estilo do Processos. Cupons foi junto (era sub-aba de
      Metas). Não recrie aqui — duas telas com o mesmo localStorage de meta anual
      divergiriam sem ninguém perceber. */
   ```
5. `GES_TAB_PADRAO` (`:17-18`) hoje é `'clientes'` para todo mundo menos `social`.
   Continua válido — confira e não mexa.

**Verify**: `node --check web/app-gestao.js` → exit 0
**Verify**: `grep -n "METAS_\|CUP_\|renderMetas\|drawCupons\|metasSub\|metaCard\|metaSelo\|cupChip\|rankBarra\|fetchMetasTop\|paintTopNBtns\|paintMetasSubBtns" web/app-gestao.js` → **sem resultado**
**Verify**: `wc -l < web/app-gestao.js` → aproximadamente 1140 (hoje são 1620)
**Verify (navegador)**: `gestao.php` → a sidebar mostra Clientes & Vendas,
Tráfego × Vendas e Produtos; `gestao.php?tab=metas` cai na aba padrão sem erro no
console.

### Step 6: Limpar `GESTAO_SUB`

Em `web/inc/roles.php`, agora que nenhum endpoint checa mais:

```php
const GESTAO_SUB = [
  'clientes' => ['admin', 'analitico', 'loja', 'vendedor'],
  'ga4'      => ['admin', 'analitico', 'loja', 'social'],
  // 'metas' e 'cupons' saíram no plano 159 — viraram ACCESS['metas'], porque
  // deixaram de ser sub-abas da Gestão.
  'processos' => [],
];
```

**Verify**: `grep -rn "gestao_sub_can" web/` → só `api/clientes.php`,
`api/producao.php` e a definição em `inc/roles.php`
**Verify**: `for f in web/*.php web/inc/*.php web/api/*.php; do php -l "$f" >/dev/null || echo F; done` → vazio

## Test plan

Sem suíte de front. A rede é:

1. **Matriz de permissão** (Passo 1), rodada com `php -r` — é o teste mais
   importante deste plano. Cole a saída no PR, antes e depois.
2. **403 real** (Passo 3), com um usuário `social`.
3. **Paridade de número** (Passo 4): Hoje/Semana/Mês idênticos entre a aba velha
   e a página nova, com os 6 valores no PR.
4. `grep` de código morto (Passo 5) e `php -l` / `node --check`.
5. Navegador em `metas.php`, `gestao.php` e `relatorios.php`, nos três papéis que
   veem Metas, se houver usuários de teste.

Se quiser deixar rede permanente (barato e útil): `deploy/test-roles-metas.php`
com `assert(role_can('loja','metas'))`, `assert(!role_can('social','metas'))`,
`assert(!role_can('loja','relatorios'))` e
`assert(default_page_for('loja') !== 'metas.php')`.

## Done criteria

- [ ] `php -r` da matriz mostra `metas` só para `admin`, `analitico`, `loja`
- [ ] `php -r` de `default_page_for` não devolve `metas.php` para nenhum papel
- [ ] `role_can('loja','relatorios')` continua **false** (o grupo do menu não
      mudou permissão)
- [ ] `grep -n "METAS_\|CUP_\|renderMetas\|drawCupons" web/app-gestao.js` → vazio
- [ ] `grep -rn "gestao_sub_can" web/` → só `clientes.php`, `producao.php` e a definição
- [ ] `for f in web/*.php web/inc/*.php web/api/*.php; do php -l "$f" >/dev/null || echo F; done` → vazio
- [ ] `for f in web/app-*.js; do node --check "$f" || echo F; done` → vazio
- [ ] Os 3 pares de valores (Hoje/Semana/Mês) idênticos, registrados no PR
- [ ] `metas.php` mostra o gráfico mensal (que não existia)
- [ ] `git status` sem arquivo fora do escopo
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- A matriz de permissão do Passo 1 mudar para **qualquer** papel além de ganhar
  `metas` em `admin`/`analitico`/`loja`. Permissão é o risco desta mudança.
- `role_can('loja','relatorios')` virar `true`. Significa que o grupo do menu
  vazou para o `ACCESS` — bug grave, o repo separa as duas coisas de propósito.
- Hoje/Semana/Mês divergirem entre a aba velha e a página nova. Não "ajuste" a
  página: **reporte os dois valores**. Divergência aí significa que algo foi
  reescrito no caminho, e o predicado de venda paga (`PEDIDO_PAGO_SQL`) é
  compartilhado com Clientes e com a Loja.
- `api/clientes.php?recorte=top` devolver 403 para algum papel que vê Metas
  (ele exige `role_can('gestao')`, e os três papéis de Metas também têm `gestao`
  hoje — se isso mudar, a seção Top 20 quebra).
- Você precisar mexer em `web/relatorios.php` para o menu ficar certo.
- Os trechos de "Current state" não baterem.

## Maintenance notes

- **A regra que este plano firma**: agrupar no menu (`NAV_TREE`) **nunca** muda
  permissão (`ACCESS`). Se alguém um dia quiser "Metas dentro de Relatórios de
  verdade", tem de mudar `ACCESS['metas']` conscientemente — e aí o papel `loja`
  perde as metas, o que é decisão de negócio.
- **Decidido, não pendente**: o operador confirmou em 03/08/2026 —
  *"metas continuam para loja"*. `ACCESS['metas'] = ['admin','analitico','loja']`
  é **requisito**, não default provisório. Um PR futuro que restrinja isso está
  contrariando decisão registrada.
- **O que o revisor deve olhar**: (1) a matriz de permissão antes/depois; (2) que
  nenhum número de meta foi reescrito na mudança de arquivo; (3) que
  `localStorage['emaus-meta-anual']` continua com a mesma chave — trocá-la faria
  o operador achar que a meta que ele configurou sumiu.
- **Corrigido de passagem**: o comentário de `app-gestao.js:299` dizia que
  `gestao.php` não carrega Chart.js. Carrega, desde `gestao.php:14`. Não deixe o
  comentário errado ir junto para o arquivo novo.
- **Adiado**: unificar o card de meta com o de Processos num componente. São
  parecidos mas medem coisas diferentes (dinheiro × peças); juntar agora é
  abstração especulativa.
