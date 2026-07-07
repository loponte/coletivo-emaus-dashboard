# Plan 039: UX de período unificado — seletor 7/14/30/60/90 + calendário no header geral + cache + mínimo 7 dias

> **📍 Estado + reuso 2026-07-07** — Ainda por fazer: o Orgânico (`index.php:74-78,103-107`) segue
> só com **3 presets (7/30/90)** e o intervalo custom vive dentro da seção, não no header; o
> `app-shared.js:135` diz explicitamente "NÃO liga seletor de período — é por página". **Reuse o
> Plano 048 (já no main):** ele implementou os **5 presets 7/14/30/60/90 + De/Até** no Tráfego×Vendas
> (`app-gestao.js:328`, inputs `gtraf-de/gtraf-ate/gtraf-range-apply`). Copie esse mecanismo já provado
> em vez de reinventar. Reafirmado pelo operador em 06-07 ("Orgânico com 7/14/30/60/90 lá em cima").

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat b170921..HEAD -- web/index.php web/anuncios.php web/app-organico.js web/app-anuncios.js collector/analyze.py`
> Em divergência com os excertos abaixo, trate como STOP.

## Status

- **Priority**: P1 (🔴 — item 4 do Planejamento Consolidado 30/06, pendente)
- **Effort**: M
- **Risk**: MED (mexe no header das 2 páginas + adiciona 2 janelas no collector)
- **Depends on**: 004 (estrutura `por_janela` da IA), 005 (presets da aba Anúncios),
  015 (intervalo custom De/Até) — **todos DONE**. Este plano **consolida e completa** os três.
- **Category**: feature (UX) + consistência
- **Planned at**: commit `b170921`, 2026-07-03
- **Reafirmado 2026-07-06**: o operador pediu de novo "no Orgânico, métricas de
  7/14/30/60/90 dias lá em cima" — é exatamente este plano (Steps 1-2). Prioridade
  mantida P1. O período da aba **Tráfego × Vendas** NÃO é daqui — é o Plano 048
  (arquivos disjuntos: aqui `analyze.py`/páginas; lá `ga4_api.py`/`app-gestao.js`).

## Why this matters

Item 4 do Planejamento Consolidado (reunião 30/06): "**UX período padrão
(7/14/30/60/90 + calendário no header) + cache**". O seletor de período hoje está
**inconsistente** entre as páginas e o campo de intervalo (De/Até) vive **dentro da
seção "Visão geral"** do Orgânico — deveria valer pra navegação inteira, no header.
Além disso, quando o intervalo pedido não tem base de comparação, o painel mostra
"— sem base anterior" em vez de garantir um mínimo de análise. Quatro entregas:

1. **Padronizar o seletor `7/14/30/60/90`** em **ambas** as páginas (Orgânico hoje só
   tem 7/30/90; Anúncios já tem os 5 — ver "Current state").
2. **Mover o intervalo De/Até para o HEADER geral** (hoje: Orgânico dentro de
   `#sec-overview`; Anúncios injetado dentro da seção 1 pelo `scaffold()`).
3. **Garantir mínimo de 7 dias de analytics sempre visível**: quando o intervalo custom
   filtra menos de 7 dias (ou pede além do histórico coletado), clampa pro que existe e
   **calcula a base de comparação a partir da série diária** (em vez de `delta:{}` →
   "sem base anterior").
4. **Cachear a computação por período** (não regenerar os KPIs/série do mesmo
   recorte já calculado ao alternar janela/intervalo).

## Current state (com excertos que você VAI reusar)

### Orgânico — seletor tem só 3 presets; intervalo está DENTRO da seção 1
`web/index.php` — seletor de período **desktop** (linhas 74-78) e **mobile** (101-107):
```html
<!-- desktop (74-78) -->
<div class="hidden lg:inline-flex glass rounded-xl p-1 shrink-0" role="tablist" aria-label="Período">
  <button data-window="7d"  class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">7d</button>
  <button data-window="30d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">30d</button>
  <button data-window="90d" class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">90d</button>
</div>
```
O intervalo De/Até está **dentro de `#sec-overview`** (`web/index.php:120-128`):
```html
<div class="flex flex-wrap items-center gap-2 text-sm">
  <span class="text-slate-400">ou intervalo:</span>
  <input id="org-de" type="date" ...>
  <span class="text-slate-500">→</span>
  <input id="org-ate" type="date" ...>
  <button id="org-range-apply" ...>Aplicar</button>
  <button id="org-range-clear" ... hidden>Limpar</button>
  <span id="org-range-note" class="text-xs text-brand-amber"></span>
</div>
```
> **IDs a preservar**: `org-de`, `org-ate`, `org-range-apply`, `org-range-clear`,
> `org-range-note`. O JS (`app-organico.js`) busca por esses IDs — **mova o markup,
> não renomeie os IDs**, e a lógica continua funcionando.

### Anúncios — seletor já tem os 5 presets; intervalo é INJETADO pelo scaffold
`web/anuncios.php` — seletor **desktop** (70-76) e **mobile** (96-104) já têm
`7d/14d/30d/60d/90d` com `.period-btn`. Este é o **padrão de referência** a replicar no
Orgânico. O intervalo De/Até **não** está no `anuncios.php`: é injetado por
`scaffold()` em `web/app-anuncios.js:79-87` (IDs `ads-de`, `ads-ate`, `ads-range-apply`,
`ads-range-clear`, `ads-range-note`).

### Orgânico JS — janela e intervalo
`web/app-organico.js`:
- `let WINDOW='30d'`; `let ORG_RANGE=null` (linhas 20-21).
- `buildNav()` liga `.period-btn` e o Aplicar/Limpar do intervalo (60-74).
- `setWindow(w)` (276-281) zera o intervalo e chama `applyOrgView()`.
- `applyOrgView()` (285-313) resolve `win = DATA.analysis.windows[WINDOW]`; se `ORG_RANGE`,
  recompõe `overview`+`daily` pelo intervalo via `dailyInRange`/`overviewFromDaily`.
- `overviewFromDaily(daily)` (269-274) devolve os KPIs **com `delta:{}`** — é a origem do
  "sem base anterior" no modo intervalo:
```js
function overviewFromDaily(daily) {
  const sum = (k) => daily.reduce((s, d) => s + (Number(d[k]) || 0), 0);
  const reach = sum('reach'), eng = sum('engagement');
  return { posts: sum('posts'), reach, views: sum('views'), engagement: eng,
           eng_rate: reach ? Math.round(eng / reach * 1000) / 10 : 0, delta: {} };  // <-- sem base
}
```
- `renderDiagRecs(win)` (236-261) lê `DATA.ai.por_janela[win]` com fallback a `DATA.ai`.

### Anúncios JS — janela e intervalo
`web/app-anuncios.js`: `let ADS_WINDOW='30d'`, `let ADS_RANGE=null` (22-24);
`bindAdsPeriods()` (165-179) liga presets + intervalo; `render()` (187-224) recompõe
`overview.spend/ctr`+`trend` pelo intervalo. O AI da aba Anúncios é **único (raiz `ADS.ai`,
30d)** — não varia por janela (`renderDiagnosis` 444-452), então presets/intervalo **não**
afetam o bloco de IA aqui.

### "— sem base anterior" (shared)
`web/app-shared.js:42-49` — `deltaBadge(v)` devolve `<span>… — sem base anterior</span>`
quando `v == null`. No modo intervalo, todos os deltas são `null` (por causa do `delta:{}`).

### Collector — as janelas do Orgânico
`collector/analyze.py:16`:
```python
WINDOWS = {"7d": 7, "30d": 30, "90d": 90}
```
`analyze()` (305-344) itera `WINDOWS` e monta `result["windows"][key]` com `overview`
(incl. `delta` via `_pct_delta`), `daily` (`_daily_series`), `by_format`, `top_*`, etc.
A série diária mais longa fica em `windows["90d"].daily` (fonte do intervalo custom).

> **CONFIRMADO (não é suposição)**: a IA (`collector/llm.py`) itera uma **tupla fixa**
> `("7d","30d","90d")` em `build_organico` (llm.py:334), `generate` e `_fallback_v2`
> (llm.py:379) — **não** varre as chaves de `WINDOWS`. Logo, adicionar `14d`/`60d` em
> `analyze.WINDOWS` cria os blocos **numéricos** dessas janelas **sem** disparar geração
> de IA nova (o `por_janela` continua 7d/30d/90d). A aba **Anúncios já coleta os 5
> presets** (`collect.py:50` `ADS_WINDOWS = {"7d":"last_7d","14d":"last_14d",...,"90d":"last_90d"}`)
> — o lado Ads **não precisa** de mudança no collector.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-organico.js && node --check web/app-anuncios.js` | exit 0 |
| Sintaxe PHP | `cd dashboard && php -l web/index.php && php -l web/anuncios.php` | "No syntax errors" |
| Sintaxe Py | `cd dashboard/collector && uv run python -c "import analyze"` | exit 0 |
| Gerar Orgânico | `cd dashboard/collector && uv run collect.py --only-organico --no-ai` (ou o flag equivalente do repo) | grava `web/data/dashboard.json` |
| Janelas emitidas | `jq '.analysis.windows \| keys' web/data/dashboard.json` | `["14d","30d","60d","7d","90d"]` |
| Presets no header | `grep -c "period-btn" web/index.php` | ≥10 (5 desktop + 5 mobile) |
| Intervalo no header | `grep -c "org-de\|org-ate" web/index.php` e `grep -c "ads-de\|ads-ate" web/anuncios.php` | ≥1 cada (fora de `#sec-overview`) |
| Servir front | `cd dashboard && php -S localhost:8100 -t web` | sobe; abrir `/index.php` e `/anuncios.php` |

> **Nota**: confirme o nome exato do flag de coleta só-orgânico rodando
> `cd dashboard/collector && uv run collect.py --help`. Os planos usam `--only-loja`/`--only-ads`;
> o equivalente do orgânico pode ser `--only-organico` ou coleta padrão. Não invente flag.

## Scope

**In scope**:
- `collector/analyze.py` — adicionar `"14d": 14` e `"60d": 60` ao dict `WINDOWS` (linha 16).
  **Só isso** no collector (o resto de `analyze()` já é genérico por janela).
- `web/index.php` — (a) adicionar os botões `14d`/`60d` ao seletor (desktop + mobile),
  espelhando `anuncios.php`; (b) **mover** o bloco De/Até (`org-*`) de `#sec-overview`
  para o **header**, ao lado do seletor, mantendo os IDs.
- `web/anuncios.php` — adicionar o bloco De/Até (`ads-*`) **estático no header** (mesmos
  IDs que o `scaffold()` usa hoje).
- `web/app-anuncios.js` — **remover** o markup De/Até do `scaffold()` (79-87), já que passa
  a ser estático no header; manter `bindAdsPeriods()`/`render()` (buscam por ID, seguem OK).
- `web/app-organico.js` — (1) fallback de janela ausente em `applyOrgView`; (2) mapear
  `14d→30d` e `60d→90d` em `renderDiagRecs` (a IA não tem esses recortes); (3) **mínimo
  7 dias** + **base de comparação a partir da série diária** no modo intervalo; (4) **cache**
  memoizado da computação por janela/intervalo.
- `plans/README.md` — status.

**Out of scope**:
- **Novos recortes de IA** para 14d/60d (custo/latência): a IA segue 7d/30d/90d; 14d/60d
  reusam o recorte de IA mais próximo (14d→30d, 60d→90d) e **rotulam** isso. Documentado.
- Consulta ao vivo à Meta/IG para dias **arbitrários** além da série coletada (~57d orgânico,
  ~76d ads) — continua exigindo proxy (Plano 005/015, deferido).
- Drill-down por post/anúncio individual no intervalo (Plano 015 já marcou como fora de
  escopo: o collector só manda top-N por janela).
- Mexer no bloco de IA da aba **Anúncios** (é único/30d por design do Plano 005).

## Git workflow

- Branch: `advisor/039-ux-periodo-header-cache`
- Commits pequenos por step: `feat(periodo): …`, `refactor(header): …`, `fix(intervalo): …`.
- **Sem push/PR sem o operador.**

## Steps

### Step 1: Collector — adicionar as janelas 14d e 60d ao Orgânico

Em `collector/analyze.py:16`, troque:
```python
WINDOWS = {"7d": 7, "30d": 30, "90d": 90}
```
por:
```python
WINDOWS = {"7d": 7, "14d": 14, "30d": 30, "60d": 60, "90d": 90}
```
Nada mais: `analyze()` já itera `WINDOWS.items()` e monta cada janela (overview+delta,
daily, top_*, heatmap...). O `_pct_delta` já compara com a janela-espelho anterior
(`_window_slice` usa `prev_start = now - days*2`).

**Verify**: `cd dashboard/collector && uv run python -c "import analyze"` → exit 0; então
gere o Orgânico (ver tabela) e `jq '.analysis.windows | keys' web/data/dashboard.json` →
deve listar as 5 chaves. Confira que `.analysis.windows["14d"].overview` e `["60d"]` têm
números (não vazios) se houver posts na janela.

**STOP** se `llm.py`/`collect.py` passarem a **iterar as chaves de `WINDOWS`** (drift vs. o
excerto CONFIRMADO acima) — aí adicionar janelas dispararia geração de IA nova. Reporte
antes de seguir.

### Step 2: Orgânico — padronizar o seletor para 7/14/30/60/90 (header)

Em `web/index.php`, no seletor **desktop** (74-78) e **mobile** (101-107), adicione os
botões `14d` (após 7d) e `60d` (após 30d), no mesmo padrão de classe do `anuncios.php`.
Para o **mobile**, espelhe o container do `anuncios.php:97` (`grid grid-cols-5 … gap-1`) —
5 botões não cabem bem no `flex` atual do `index.php:102`. Ex. (mobile):
```html
<div class="glass grid grid-cols-5 w-full p-1 rounded-xl gap-1" role="tablist" aria-label="Período">
  <button data-window="7d"  class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">7d</button>
  <button data-window="14d" class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">14d</button>
  <button data-window="30d" class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">30d</button>
  <button data-window="60d" class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">60d</button>
  <button data-window="90d" class="period-btn text-center cursor-pointer py-2 text-sm rounded-lg text-slate-400">90d</button>
</div>
```
Não é preciso mexer no JS de highlight: `applyOrgView` (288-293) já destaca por
`b.dataset.window === WINDOW` para qualquer valor.

**Verify**: `php -l web/index.php` ok; `grep -c "period-btn" web/index.php` → ≥10.

### Step 3: Orgânico — mover o intervalo De/Até para o header

Em `web/index.php`, **recorte** o bloco `#sec-overview` de intervalo (120-128) e **cole**
no **header**, logo abaixo/ao lado do seletor de período (dentro do mesmo container do
header, ex. numa 2ª linha do topbar). **Preserve todos os IDs** (`org-de`, `org-ate`,
`org-range-apply`, `org-range-clear`, `org-range-note`). Ajuste só as classes de layout
para caber no header (o `#sec-overview` fica sem esse bloco).

> Racional: o intervalo vale pra navegação inteira (não é "da seção 1"). Mover no HTML
> **não** quebra o JS — `app-organico.js` busca por ID, não por posição.

**Verify**: `php -l web/index.php` ok; o bloco De/Até não aparece mais dentro de
`<section id="sec-overview">` (confira que está no `<header>`); local, abrir `/index.php`,
o campo aparece no topo e "Aplicar"/"Limpar" seguem funcionando (não deu erro no console).

### Step 4: Anúncios — intervalo De/Até estático no header

Em `web/anuncios.php`, adicione **no header** (ao lado do seletor de período, mesma linha 2
que o Orgânico) o bloco De/Até com os **mesmos IDs** que o `scaffold()` já usa: `ads-de`,
`ads-ate`, `ads-range-apply`, `ads-range-clear`, `ads-range-note`. Reuse o markup de
`app-anuncios.js:79-87`.

Depois, em `web/app-anuncios.js`, **remova** do template do `scaffold()` (79-87) o bloco de
intervalo (as `<input id="ads-de">` … `<span id="ads-range-note">`), deixando a seção 1 só
com o título + KPIs + gráfico. `bindAdsPeriods()` e `render()` **não mudam** (buscam por
ID; agora os IDs vivem no header estático, que existe sempre).

> Cuidado: `bindAdsPeriods()` só roda no ramo "ok" (após `scaffold()`). Como os inputs
> agora são estáticos no header, eles existem mesmo no estado "aguardando conta" — tudo
> bem, ficam inertes (sem listener) até haver dados. Se quiser, esconda-os no
> `renderAwaiting` (opcional, não obrigatório).

**Verify**: `php -l web/anuncios.php` e `node --check web/app-anuncios.js` ok;
`grep -c "ads-de\|ads-ate" web/anuncios.php` → ≥1 (agora no PHP) e o `scaffold()` **não**
injeta mais `ads-de` (`grep -n "ads-de" web/app-anuncios.js` → sem match no template).
Local (com `ads.json` status ok), o intervalo aparece no header e Aplicar/Limpar funcionam.

### Step 5: Mínimo 7 dias + base de comparação a partir da série diária (Orgânico)

O modo intervalo hoje devolve `delta:{}` → "sem base anterior" em todos os KPIs. Conserte
em `web/app-organico.js`, **sem tocar no happy-path de janela**:

1. **Base de comparação on-the-fly** — em `overviewFromDaily`, calcule o delta contra o
   **intervalo imediatamente anterior de mesmo tamanho** dentro da série de 90d. Assinatura
   nova `overviewFromDaily(daily, de, ate)`:
   ```js
   function overviewFromDaily(daily, de, ate) {
     const sum = (arr, k) => arr.reduce((s, d) => s + (Number(d[k]) || 0), 0);
     const reach = sum(daily, 'reach'), eng = sum(daily, 'engagement');
     const cur = { posts: sum(daily, 'posts'), reach, views: sum(daily, 'views'),
                   engagement: eng, eng_rate: reach ? Math.round(eng / reach * 1000) / 10 : 0 };
     // janela-espelho anterior [de - N, de), N = nº de dias do intervalo
     let delta = {};
     if (de && ate) {
       const N = daysBetween(de, ate);                 // inclusivo
       const prevAte = shiftDays(de, -1), prevDe = shiftDays(de, -N);
       const prev = dailyInRange(prevDe, prevAte);
       if (prev.length) {
         const pr = sum(prev, 'reach'), pe = sum(prev, 'engagement');
         const pct = (c, p) => (p ? Math.round((c - p) / p * 1000) / 10 : null);
         delta = { reach: pct(reach, pr), views: pct(cur.views, sum(prev, 'views')),
                   engagement: pct(eng, pe), posts: pct(cur.posts, sum(prev, 'posts')),
                   eng_rate: pct(cur.eng_rate, pr ? Math.round(pe / pr * 1000) / 10 : 0) };
       }
     }
     return { ...cur, delta };
   }
   ```
   Adicione os helpers `daysBetween(de,ate)` e `shiftDays(iso,n)` (aritmética de data em
   string ISO, **sem `new Date('YYYY-MM-DD')`** — segue a convenção do `dmy`/`dmd` do
   `app-shared.js`, que evita o bug de fuso UTC).

2. **Mínimo 7 dias** — se `dailyInRange(de,ate)` devolver **menos de 7** linhas (ou o
   intervalo pedir além do histórico coletado), clampa para os **últimos 7 dias
   disponíveis** da série de 90d e sinalize no `org-range-note`:
   ```js
   const d90 = ((DATA.analysis.windows['90d'] || {}).daily) || [];
   let daily = dailyInRange(ORG_RANGE.de, ORG_RANGE.ate);
   let clamped = false;
   if (daily.length < 7 && d90.length) { daily = d90.slice(-7); clamped = true; }
   ```
   No `org-range-note`, quando `clamped`, avise: `"intervalo tem <N> dia(s) de dado — exibindo
   os últimos 7 dias coletados para manter a análise mínima"`. Passe `de/ate` reais (ou os
   das linhas clampadas) para `overviewFromDaily`.

> Onde ligar: em `applyOrgView()` (285-313), troque `overviewFromDaily(daily)` pela versão
> com base + clamp acima, e ajuste a montagem de `win = { ...win, overview, daily }`.
> **Rankings (top/low), retenção, timing e IA seguem na janela** (invariante do Plano 015).

**Verify**: local, escolher um intervalo curto (2-3 dias) → KPIs mostram os últimos 7 dias
com nota de clamp (não "sem base anterior"); escolher um intervalo de ~14 dias dentro do
histórico → os deltas aparecem **preenchidos** (base = 14 dias anteriores), e batem com a
soma manual de `windows['90d'].daily` no console. `node --check web/app-organico.js` ok.

**STOP** se a série de 90d tiver **menos de 7 dias no total** (conta nova/sem histórico):
nesse caso não há "mínimo 7d" a exibir — mostre o que existe + nota honesta e reporte
(não fabrique dias).

### Step 6: 14d/60d → recorte de IA mais próximo + fallback de janela ausente

Em `web/app-organico.js`:
1. `renderDiagRecs(win)` (236) — mapeie os recortes sem IA própria para o vizinho:
   ```js
   function renderDiagRecs(win) {
     const ai = DATA.ai || {};
     const aiWin = ({ '14d': '30d', '60d': '90d' })[win] || win;
     const block = (ai.por_janela && ai.por_janela[aiWin]) ? ai.por_janela[aiWin] : ai;
     ...
   }
   ```
   E rotule no badge de IA (`#ai-badge`) quando `win` for 14d/60d, ex.: `IA · base 30d`
   (14d) / `IA · base 90d` (60d), para o painel ficar honesto.
2. `applyOrgView()` — fallback se a janela não existir no JSON servido (compat com um
   `dashboard.json` antigo sem 14d/60d): `let win = DATA.analysis.windows[WINDOW] || DATA.analysis.windows['30d'];`

**Verify**: local, clicar 14d/60d → seções numéricas (KPIs, gráficos, top) mudam; o bloco
de Diagnóstico/Recomendações mostra o recorte vizinho com o rótulo "base 30d/90d". Servir um
`dashboard.json` sem 14d (renomeie a chave à mão num arquivo de teste) → não quebra (cai no
30d). Remova o arquivo de teste ao fim.

### Step 7: Cache da computação por janela/intervalo (Orgânico)

Evite recomputar a agregação do **mesmo recorte** ao alternar janela/intervalo (o "cache"
do item 4). Em `web/app-organico.js`, memoize por chave:
```js
const ORG_VIEW_CACHE = {};   // key -> { overview, daily } computado
function viewKey() { return ORG_RANGE ? `r:${ORG_RANGE.de}|${ORG_RANGE.ate}` : `w:${WINDOW}`; }
```
Em `applyOrgView()`, antes de recomputar `overviewFromDaily`/`dailyInRange`, cheque
`ORG_VIEW_CACHE[viewKey()]`; se existir, reuse; senão compute e grave. Invalidar não é
necessário (o `DATA` é imutável na sessão; um reload zera tudo).

> Escopo do cache: **só a computação de série/KPIs** (barato, mas atende o pedido e evita
> trabalho repetido em toggles). Os gráficos do Chart.js continuam sendo recriados por
> `mkChart` (ele destrói/recria) — **não** cacheie instâncias de Chart.

**Verify**: `node --check web/app-organico.js` ok; local, alternar 30d → 7d → 30d e
confirmar (via `console.log` temporário no ramo de computação, removido depois) que o
2º acesso a 30d **reusa** o cache (não recomputa). Comportamento visual idêntico.

## Test plan

Sem suíte formal. Verificação manual + checks de dados:
1. `analyze` importa; `dashboard.json` regenerado tem `analysis.windows` com as **5** chaves.
2. `php -l` nas 2 páginas e `node --check` nos 2 JS passam.
3. Header do Orgânico e do Anúncios mostram **os 5 presets** + o campo De/Até (intervalo
   fora da seção 1 nas duas).
4. Orgânico: intervalo curto → clampa pros últimos 7 dias com nota; intervalo médio →
   deltas preenchidos (base da série diária), sem "sem base anterior".
5. Orgânico: 14d/60d atualizam as seções numéricas; diag/recs rotulam "base 30d/90d".
6. Anúncios: presets + intervalo seguem funcionando (Plano 005/015 não regrediram);
   estado "aguardando conta" não quebra.
7. Alternar janelas ida-e-volta reusa o cache (sem recomputar o mesmo recorte).

## Done criteria

- [ ] `cd dashboard/collector && uv run python -c "import analyze"` → exit 0
- [ ] `jq '.analysis.windows | keys' web/data/dashboard.json` lista `7d,14d,30d,60d,90d`
- [ ] `php -l web/index.php && php -l web/anuncios.php` sem erros
- [ ] `node --check web/app-organico.js && node --check web/app-anuncios.js` → exit 0
- [ ] `grep -c "period-btn" web/index.php` ≥10 (5 desktop + 5 mobile)
- [ ] Intervalo De/Até no **header** das 2 páginas (fora de `#sec-overview`); IDs preservados
- [ ] `scaffold()` de `app-anuncios.js` **não** injeta mais `ads-de`/`ads-ate`
- [ ] Modo intervalo do Orgânico: **sem** "sem base anterior" quando há base; **mínimo 7 dias**
      com nota quando o recorte é curto
- [ ] 14d/60d atualizam as seções numéricas; diag/recs mostram o recorte de IA vizinho rotulado
- [ ] Cache reusa a computação do mesmo recorte ao alternar janela/intervalo
- [ ] `git status` sem arquivos fora do escopo; status atualizado em `plans/README.md`

## STOP conditions

- **Drift**: os excertos de `analyze.py:16`, do header/seção do `index.php`/`anuncios.php`,
  ou dos JS não casam com o vivo — pare.
- `llm.py`/`collect.py` passarem a iterar as chaves de `WINDOWS` (em vez da tupla fixa
  `("7d","30d","90d")`) — adicionar janelas dispararia IA nova; pare e reporte.
- **Interpretação do "mínimo 7 dias" / "cache" divergir do operador**: este plano assume
  (a) *mínimo 7 dias* = clamp do **intervalo custom** pros últimos 7 dias coletados quando o
  recorte é curto/além do histórico + base de comparação da série diária; (b) *cache* =
  **memoização client-side** da computação por recorte. Se o operador quis, em (a), um mínimo
  aplicado também aos **presets**, ou em (b) **cache no collector** de `build_growth_series`
  (`collect.py`), isso é **NÃO CONFIRMADO** — pare e confirme antes de expandir escopo.
- Série de 90d com menos de 7 dias no total (conta sem histórico) — não há mínimo a exibir;
  mostre o que existe + nota e reporte.
- Qualquer verificação falhar 2× após conserto.

## Maintenance notes

- **Fonte única das janelas do Orgânico**: `analyze.WINDOWS`. Se um dia entrar outro preset,
  basta adicioná-lo lá + o botão no header; a IA continua nos 3 recortes canônicos (mapeie o
  novo pro vizinho em `renderDiagRecs`). A aba Anúncios usa `collect.ADS_WINDOWS` (já 5).
- O teto de dias do intervalo custom continua sendo o tamanho da série de 90d
  (`windows['90d'].daily`, ~57d orgânico / ~76d ads) — herdado do Plano 015. Aumentar a
  coleta amplia o intervalo automaticamente.
- **Consistência de fuso**: os helpers de data novos (`daysBetween`/`shiftDays`) devem operar
  sobre string ISO (`YYYY-MM-DD`), nunca `new Date('YYYY-MM-DD')` — o `app-shared.js` já
  documenta o bug de UTC que isso evita (`dmy`/`dmd`, linhas 37-40).
- Revisor: confirme que (1) mover o intervalo **não** renomeou nenhum ID; (2) o modo janela
  (happy-path) ficou intacto; (3) o cache não guarda instâncias de Chart; (4) 14d/60d não
  dispararam nenhuma chamada de IA nova (custo).
```
