# Plan 048: Tráfego × Vendas — períodos 7/14/30/60/90 no topo (igual Anúncios), intervalo por data, sem faixa de canais, responsivo no celular

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte — não improvise. Ao terminar, atualize
> a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 3f5299d..HEAD -- collector/ga4_api.py collector/ga4_analyze.py collector/loja_analyze.py web/app-gestao.js`
> Divergência com os excertos de "Current state" = STOP.

## Status

- **Priority**: P1 (pedido do operador 2026-07-06)
- **Effort**: L
- **Risk**: MED (mexe no collector GA4 + em toda a aba Tráfego; risco de inflar o `ga4.json`)
- **Depends on**: 052 (mesmo arquivo `app-gestao.js` — rode 051→052→047→**048** para evitar conflito), Plano 040 (DONE — é a base)
- **Category**: feature (analytics/UX)
- **Planned at**: commit `3f5299d`, 2026-07-06

## Why this matters

A aba Tráfego × Vendas (Plano 040) só tem janelas 7d/30d/90d e um seletor
improvisado dentro do corpo. O operador quer o MESMO padrão da página Anúncios:
**7/14/30/60/90 dias no topo** + **intervalo por data (De/Até)**. Também pediu
para **tirar a faixa "de onde vem"** (canais) — vai sair da UI (o dado continua
no JSON, é insumo do Plano 045) — e reclamou que a aba **não está responsiva no
celular**. Este plano entrega o shell de período completo + o ajuste mobile.

## Current state

### Collector — as janelas do GA4 e das vendas são tuplas fixas

- `collector/ga4_api.py:41` — `WINDOWS = {"7d": 7, "30d": 30, "90d": 90}`.
  `collect_all()` (ga4_api.py:152-162) itera esse dict e monta, por janela,
  `{"pages": _pages(dr), "channels": _channels(dr)}` com `_date_range(days)`
  (`{startDate:"NdaysAgo", endDate:"today"}`, ga4_api.py:114-116).
- `collector/loja_analyze.py:113` — `vendas_por_produto()` itera
  `(("7d", 7), ("30d", 30), ("90d", 90))` e devolve `{janela: {pid: {sku, nome, qty, receita}}}`.
  **É a única fonte do "vendido" do cruzamento** (ga4_analyze.py:154).
  ⚠️ NÃO confundir com o loop de `loja_analyze.py:145` (windows do `loja.json`) — esse fica intacto.
- `collector/ga4_analyze.py:172-175` — `analyze()` itera **as janelas que o ga4_raw
  trouxer** (`for label, gw in ga4_windows.items()`) e cruza com `sold.get(label, {})`.
  Ou seja: adicionar janelas em `ga4_api.WINDOWS` + `vendas_por_produto` é suficiente.
- **CONFIRMADO (não é suposição)**: a IA usa tuplas fixas — `llm.py:589` itera
  `("7d","30d","90d")` no payload da Loja e `build_organico` idem (llm.py:330).
  Janelas novas NÃO disparam chamadas de IA novas.

### Front — seletor dentro do corpo, faixa de canais, tabela larga

`web/app-gestao.js` (aba Tráfego = `renderTrafego`/`drawTrafego`, linhas 146-232):

```js
// app-gestao.js:198-201 — seletor 7/30/90 improvisado + faixa de canais
const winBtns = ['7d', '30d', '90d'].filter((k) => wins[k]).map((k) =>
  `<button data-gwin="${k}" class="gwin-btn cursor-pointer px-3 py-1.5 text-xs rounded-lg ${k === GA4_WIN ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${k}</button>`).join('');
const chan = (w.channels || []).slice(0, 6).map((c) => ...
```

```js
// app-gestao.js:208 — a faixa a REMOVER da UI ("de onde vem")
${chan ? `<div class="card rounded-2xl px-4 py-2.5 mb-3 flex flex-wrap items-center gap-x-1 gap-y-1"><span class="text-[10px] uppercase tracking-wider text-slate-500 mr-2">de onde vem</span>${chan}</div>` : ''}
```

- A tabela "Todos os produtos" já está num `overflow-x-auto` (app-gestao.js:223),
  mas as linhas `trafItem` (160-170) estouram no celular: nome + contadores + tag
  na mesma linha, sem quebra.
- O snapshot da Loja já está no front: `boot()` (app-gestao.js:113) carrega
  `api/data.php?f=loja` em `LOJA`; `LOJA.pedidos[]` tem 1275 pedidos crus, cada um
  com `data` (ISO), `situacao`, e `itens[] = {nome, sku, qtd, subtotal, produto_id}`
  (verificado no `loja.json` atual). **É a fonte do "vendido" no modo intervalo.**
- O padrão de UI a copiar é o header do Anúncios — `web/anuncios.php:70-76`
  (5 presets `period-btn`) e o De/Até injetado por `app-anuncios.js:79-87`
  (`ads-de`, `ads-ate`, `ads-range-apply`, `ads-range-clear`, `ads-range-note`).
- Datas: **nunca** `new Date('YYYY-MM-DD')` (bug de fuso) — siga `dmy`/`dmd` de
  `app-shared.js:37-40` (aritmética sobre string ISO).

### Contexto operacional

O cron diário está **pausado** (billing do GitHub, 2026-07-06) — para materializar
as janelas novas em produção é preciso um collect manual + deploy manual
(`deploy/deploy.sh`). O plano só precisa validar localmente.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe Py | `cd collector && uv run python -c "import ga4_api, ga4_analyze, loja_analyze"` | exit 0 |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Coleta GA4 (com credencial local) | `cd collector && uv run collect.py --only-ga4 --no-ai` | reescreve `web/data/ga4.json` |
| Janelas emitidas | `jq '.windows \| keys' web/data/ga4.json` | `["14d","30d","60d","7d","90d"]` |
| Série diária | `jq '.daily \| length' web/data/ga4.json` | > 0 |
| Tamanho do JSON | `du -h web/data/ga4.json` | **< 2 MB** (senão STOP) |
| Servir local | `php -S localhost:8100 -t web` | sobe |

## Scope

**In scope**:
- `collector/ga4_api.py` — janelas 14d/60d + série diária por página (90d).
- `collector/loja_analyze.py` — só o tuple de `vendas_por_produto` (linha 113).
- `collector/ga4_analyze.py` — publicar `daily` slim (só páginas de produto).
- `web/app-gestao.js` — seletor 5 presets + De/Até no topo da aba, cruzamento
  client-side no modo intervalo, remoção da faixa de canais, ajustes mobile.
- `plans/README.md` — status.

**Out of scope**:
- `web/index.php`/`web/anuncios.php`/`app-organico.js` — o período do Orgânico é o **Plano 039**.
- O loop de `loja_analyze.py:145` (windows do `loja.json`) — não adicionar 14d/60d lá.
- Visão por categoria (Plano 049) e drill-down de variações (Plano 050).
- Remover `channels` do **JSON** — só sai da UI; o dado é insumo do Plano 045.
- `daily.yml` / deploy — coleta segue manual enquanto o billing não volta.

## Git workflow

- Branch: `advisor/048-trafego-periodos-intervalo`
- Commits: `feat(ga4): janelas 14d/60d + série diária`, `feat(gestao): períodos e intervalo no Tráfego×Vendas`, `fix(gestao): Tráfego×Vendas responsivo`.
- Sem push/PR sem o operador.

## Steps

### Step 1: Collector — janelas 14d/60d

1. `collector/ga4_api.py:41` → `WINDOWS = {"7d": 7, "14d": 14, "30d": 30, "60d": 60, "90d": 90}`.
2. `collector/loja_analyze.py:113` → `for label, days in (("7d", 7), ("14d", 14), ("30d", 30), ("60d", 60), ("90d", 90)):`
   (somente em `vendas_por_produto`; o loop da linha 145 fica como está).

**Verify**: `uv run python -c "import ga4_api, loja_analyze"` ok. Com credencial local,
`uv run collect.py --only-ga4 --no-ai` → `jq '.windows | keys' web/data/ga4.json`
lista as 5 janelas, e `jq '.windows["14d"].cross | length'` > 0.

**STOP** se `llm.py` tiver passado a iterar janelas dinamicamente (hoje são tuplas
fixas em llm.py:330/589) — janelas novas disparariam IA nova; reporte antes.

### Step 2: Collector — série diária por página (base do intervalo custom)

1. Em `ga4_api.py`, crie `_daily_pages(dr, limit=100000)` ao lado de `_pages`
   (ga4_api.py:142-144): mesmo `_rows`, com `dims=["date", "pagePath"]`,
   `metrics=["screenPageViews"]` e o `dr` de **90d**. Saída:
   `[{"date": "YYYY-MM-DD", "page_path": ..., "views": int}]` — o GA4 devolve a
   data como `YYYYMMDD`; normalize para ISO com hífens.
2. Em `collect_all()` (ga4_api.py:152-162), após o loop de janelas:
   `out["daily"] = _daily_pages(_date_range(90))`.
3. Em `ga4_analyze.analyze()` (ga4_analyze.py:149-185), depois de montar
   `page_to_prod`, filtre e publique só o que interessa (páginas de PRODUTO):

```python
daily = []
for r in (ga4_raw or {}).get("daily", []) or []:
    pg = _norm_page(r.get("page_path"))
    if pg in page_to_prod and int(r.get("views") or 0) > 0:
        daily.append({"d": r.get("date"), "p": pg, "v": int(r.get("views") or 0)})
```

   e inclua `"daily": daily` no dict de retorno (ga4_analyze.py:176-185). Chaves
   curtas (`d/p/v`) de propósito — são ~200 páginas × 90 dias.

**Verify**: `jq '.daily | length' web/data/ga4.json` > 0;
`jq '.daily[0]' → {"d":"2026-…","p":"/camiseta-…","v":N}`;
`du -h web/data/ga4.json` **< 2 MB**.

**STOP** se o `ga4.json` passar de 2 MB — corte o `daily` para só as páginas do
`cross` de 90d (não todas as do catálogo) e re-meça; se ainda passar, pare e reporte.

### Step 3: Front — seletor 7/14/30/60/90 + De/Até no topo da aba

Em `web/app-gestao.js`, `drawTrafego()` (183-232):

1. Troque `['7d', '30d', '90d']` (linha 198) por `['7d', '14d', '30d', '60d', '90d']`.
2. Acima das listas, monte a barra de período no padrão do Anúncios (`anuncios.php:70-76`
  é a referência visual; aqui é dentro da aba, não no header da página):

```html
<div class="flex flex-wrap items-center gap-2 mb-3">
  <div class="glass inline-flex p-1 rounded-xl gap-1" role="tablist" aria-label="Período">${winBtns}</div>
  <div class="flex items-center gap-2 text-sm">
    <input id="gtraf-de" type="date" class="bg-ink-700/60 border border-line rounded-lg px-2.5 py-1.5 text-sm text-white outline-none focus:border-brand-blue">
    <span class="text-slate-500">→</span>
    <input id="gtraf-ate" type="date" class="...idem...">
    <button id="gtraf-range-apply" class="cursor-pointer px-3 py-1.5 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25">Aplicar</button>
    <button id="gtraf-range-clear" class="cursor-pointer px-3 py-1.5 rounded-lg bg-ink-700/60 text-slate-300 hover:text-white hidden">Limpar</button>
  </div>
  <span id="gtraf-range-note" class="text-xs text-brand-amber w-full sm:w-auto"></span>
</div>
```

3. Estado novo no topo do arquivo, junto de `GA4_WIN` (app-gestao.js:20):
   `let GA4_RANGE = null; // {de, ate} — intervalo custom da aba Tráfego (Plano 048)`.
   Clicar num preset zera `GA4_RANGE`; "Aplicar" valida (`de <= ate`, os dois
   preenchidos) e seta; "Limpar" volta ao preset. Mesmo contrato do Orgânico
   (`app-organico.js:64-74`).

**Verify**: `node --check web/app-gestao.js` ok; local, os 5 presets alternam a
janela e o De/Até aparece na mesma barra.

### Step 4: Front — cruzamento client-side no modo intervalo

Quando `GA4_RANGE` está ativo, recompute as linhas do cross no navegador
(replicando `ga4_analyze._cross_window`, que você tem como referência em
`collector/ga4_analyze.py:77-146`):

1. **Views por página**: somar `GA4.daily` com `d` dentro de `[de, ate]`
   (comparação de string ISO funciona: `r.d >= de && r.d <= ate`).
2. **Vendas por página**: varrer `LOJA.pedidos` com `data` no intervalo e
   `situacao` não-cancelada (pular quando `String(p.situacao||'').toLowerCase().includes('cancel')`),
   somando `itens[].qtd`/`subtotal` por página via base-SKU: reuse `baseSku()`
   (app-gestao.js:36) e um mapa `baseSku → page` construído do `cross` de 90d
   (cada linha tem `sku` e `page`).
3. **conv_rate** = `sold/views*100` (PROXY, igual ao collector); **estoque** =
   copie da linha correspondente no cross de 90d (estoque é "agora", não histórico).
4. **Quadrantes**: percentil-rank client-side (espelhe as constantes de
   `ga4_analyze.py:31-37`: PV_HI .60, PC_LO .40, MIN_SOLD 2, MIN_VIEWS 30, cap 20;
   leia-as de `GA4.cortes` se presente, com fallback hardcoded).
5. Rotule: `#gtraf-range-note` = `"intervalo dd/mm → dd/mm · N dias"`. Se o
   intervalo pedir dias fora da série (`GA4.daily` cobre ~90d), clampe pro que
   existe e avise na nota (`"série cobre a partir de dd/mm"`).
6. Se `GA4.daily` não existir (JSON antigo), esconda o De/Até e siga só com presets.

**Verify**: local, escolher um intervalo de ~10 dias → listas e tabela mudam; um
produto conferido à mão (somar `daily` no console) bate com a linha exibida.
Escolher intervalo == janela 7d → números ≈ preset 7d (diferenças pequenas são
esperadas: preset usa fuso do GA4 e a venda da Loja usa TZ local — se divergir
muito, >20%, investigue antes de seguir).

### Step 5: Front — remover a faixa "de onde vem"

Em `drawTrafego()`: apague a montagem de `chan` (app-gestao.js:200-201) e a linha
da faixa (208). Deixe um comentário de uma linha:
`// canais (channels) seguem no ga4.json — insumo do Plano 045; a faixa saiu da UI (2026-07-06)`.

**Verify**: `grep -n "de onde vem" web/app-gestao.js` → sem matches;
`jq '.windows["30d"].channels | length' web/data/ga4.json` continua > 0.

### Step 5b: links da loja com `www` (bug relatado pelo operador 2026-07-06)

`https://coletivoemaus.com` (sem `www`) **não carrega** — todo link clicável para
a loja precisa de `https://www.coletivoemaus.com`. Hoje há exatamente 2 pontos,
ambos nesta aba: `app-gestao.js:161` (`trafItem`) e `:225` (tabela "Todos").
Defina uma constante única no topo do arquivo, junto de `GA4_WIN`:

```js
const LOJA_URL = 'https://www.coletivoemaus.com';  // SEM www o site não carrega (operador, 2026-07-06)
```

e use-a nos dois pontos (e em qualquer link novo desta aba). Textos de exibição
("coletivoemaus.com" como copy no Studio/IA) NÃO são links — não mexer.

**Verify**: `grep -c "https://coletivoemaus.com" web/app-gestao.js` → **0**;
`grep -c "www.coletivoemaus.com" web/app-gestao.js` → ≥1; clicar num produto da
aba abre a página real da loja.

### Step 6: Mobile — a aba inteira legível a 390px

Ajustes cirúrgicos (não redesenhe):

1. `trafItem` (app-gestao.js:160-170): permita quebra — troque o layout da linha
   para que a tag de métrica caia pra linha de baixo em telas pequenas:
   contêiner `flex-wrap`, nome com `break-words` (tire o `truncate` no mobile ou
   mantenha `truncate` + `title` com o nome completo), contadores em
   `text-[11px]` já ok.
2. Barra de período (Step 3): `flex-wrap` já previsto; confirme que os 5 presets +
   De/Até não estouram (o De/Até pode descer pra 2ª linha).
3. Tabela "Todos": mantenha `overflow-x-auto` e adicione `min-w-[640px]` na
   `<table>` para o scroll ser honesto (hoje a tabela espreme as colunas).
4. Verificação visual obrigatória: com o servidor local, screenshot da aba a
   **390×844** (iPhone) e a **1280×800** via Playwright/Chrome headless, e compare:
   nada cortado, nada sobreposto, sem scroll horizontal da página (só o interno
   da tabela).

**Verify**: screenshots tiradas e sem estouro; `document.body.scrollWidth <= window.innerWidth`
no console a 390px → `true`.

## Test plan

Sem suíte formal. Gates: `uv run python -c "import ..."`, `node --check`,
`jq` das janelas/daily/tamanho, conferência manual de 1 produto no modo intervalo
(Step 4), screenshots mobile/desktop (Step 6).

## Done criteria

- [ ] `jq '.windows | keys' web/data/ga4.json` → 5 janelas; `.daily | length` > 0; arquivo < 2 MB
- [ ] `node --check web/app-gestao.js` exit 0
- [ ] Aba Tráfego: 5 presets + De/Até no topo; presets pré-computados; intervalo recalcula client-side
- [ ] `grep -n "de onde vem" web/app-gestao.js` sem matches (faixa removida; dado segue no JSON)
- [ ] Links da loja com `www`: `grep -c "https://coletivoemaus.com" web/app-gestao.js` → 0 (Step 5b)
- [ ] Screenshot 390px sem estouro horizontal
- [ ] IA não ganhou janelas novas (`grep -n '"7d", "30d", "90d"' collector/llm.py` inalterado)
- [ ] `git status` sem arquivos fora do escopo; `plans/README.md` atualizado

## STOP conditions

- Drift nos excertos (ga4_api.py:41, loja_analyze.py:113, app-gestao.js:198-208).
- `ga4.json` > 2 MB mesmo após restringir o `daily` às páginas do cross.
- GA4 Data API devolver 429 persistente com a query diária (cota) — reduza
  `limit`/dias e reporte.
- Divergência > 20% entre intervalo custom "últimos 7 dias" e o preset 7d.
- Sem credencial GA4 local (`ga4_api.has_creds()` falso) — dá pra codar às cegas
  o collector, mas NÃO valide com `ga4.json` velho fingindo que rodou: pare e
  peça ao operador para rodar a coleta.

## Maintenance notes

- O modo intervalo é **client-side** e replica as regras do collector — se os
  cortes (`ga4_analyze.py:31-37`) mudarem, o front lê `GA4.cortes` e acompanha;
  não deixe as constantes divergirem em silêncio.
- `daily` cobre 90d por design; ampliar exige só mudar o `_date_range(90)` do
  Step 2 (e re-medir o tamanho do JSON).
- Os Planos 049 (categoria) e 050 (variações) constroem EM CIMA deste layout —
  execute-os depois.
- Revisor: confira que a faixa de canais só saiu da UI (JSON intacto — Plano 045
  depende) e que nenhum caminho novo chama a IA.
