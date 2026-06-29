# Plan 015: Orgânico e Anúncios — filtro de data custom (De/Até) sobre as séries diárias

> **Executor instructions**: siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check**:
> `git diff --stat 58c0c3e..HEAD -- web/app-organico.js web/app-anuncios.js web/index.php web/anuncios.php`
> Divergência relevante vs. "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW (client-side sobre séries já no JSON)
- **Depends on**: none
- **Category**: feature
- **Planned at**: commit `58c0c3e`, 2026-06-29

## Why this matters

O operador quer **escolher datas** também no Orgânico e nos Anúncios (não só
7/30/90d), pela mesma razão da Loja (conteúdo/campanha ocasional). O dado diário
já existe no JSON — dá pra recalcular os KPIs de série no cliente, **dentro do
limite do que o back coleta**.

## Current state — o que dá (e o que NÃO dá) com o dado atual

Sondado em `web/data/dashboard.json` e `web/data/ads.json` (2026-06-29):

- **Orgânico**: `analysis.windows['90d'].daily` = **57 dias** de
  `{date, posts, reach, views, engagement, eng_rate}`. → dá pra recompor KPIs
  **agregados por dia** em qualquer intervalo dentro de ~90 dias.
  ⚠️ Os posts individuais só vêm como **top-N** por janela (`top_reach`,
  `top_engagement`, ...), **não a lista completa** — então "todos os posts entre X
  e Y" **não** é possível sem mudar o collector.
- **Anúncios**: `windows['90d'].trend` = **76 dias** de `{date, spend, ctr}`. → dá
  pra somar gasto e média de CTR num intervalo. `by_campaign`/`by_ad` são
  agregados de janela (não diários) → drill-down por intervalo **não** é possível
  sem mudar o collector.

> Decisão honesta: este plano entrega o **filtro de intervalo sobre as séries
> diárias** (gasto, alcance, views, engajamento, CTR, nº de posts). Drill-down por
> post/anúncio individual no intervalo fica **fora de escopo** (precisaria o
> collector mandar todos os posts/anúncios com data — anotado em "Out of scope").

- `web/app-organico.js:20` `WINDOW='30d'`; `setWindow(w)` (linha 251) troca a
  janela e re-renderiza. As séries diárias vêm de `DATA.analysis.windows[w].daily`.
- `web/app-anuncios.js:22` `ADS_WINDOW='30d'`; `ADSW=ADS.windows[ADS_WINDOW]`
  (linha 161). O trend diário é `ADSW.trend`.

## What to change

Adicionar um seletor De/Até em cada página que, quando ativo, filtra a **série
diária da maior janela disponível** (90d) e recalcula os KPIs de série.

### Step 1 — Orgânico (index.php + app-organico.js)

1. `index.php`: junto dos botões 7/30/90, dois `<input type="date">` (`#org-de`,
   `#org-ate`) + "Aplicar"/"Limpar".
2. `app-organico.js`:
   ```js
   let ORG_RANGE = null;
   function dailyInRange(de, ate) {
     const d90 = ((DATA.analysis.windows['90d'] || {}).daily) || [];
     return d90.filter((r) => { const x = String(r.date).slice(0,10); return x >= de && x <= ate; });
   }
   ```
   No render da seção de série/KPIs, se `ORG_RANGE`, use `dailyInRange()` e some:
   `posts=Σposts`, `reach=Σreach`, `views=Σviews`, `engagement=Σengagement`,
   `eng_rate = média ponderada por reach` (ou média simples — documente qual).
   Marque os presets como inativos e rotule "intervalo dd/mm a dd/mm".
3. Seções que dependem de **posts individuais** (top_reach, retenção, low
   performers) e a **IA** continuam na janela 7/30/90 — no modo custom, mantenha-as
   na última janela e mostre aviso "rankings/IA usam 7/30/90d; o intervalo afeta os
   KPIs de série". **Não invente** top-posts para o intervalo.

### Step 2 — Anúncios (anuncios.php + app-anuncios.js)

1. `anuncios.php`: De/Até + Aplicar/Limpar junto do seletor de janela (que aqui é
   o "calendário" do Plan 005).
2. `app-anuncios.js`:
   ```js
   let ADS_RANGE = null;
   function trendInRange(de, ate) {
     const t = ((ADS.windows['90d'] || {}).trend) || [];
     return t.filter((r) => { const x = String(r.date).slice(0,10); return x >= de && x <= ate; });
   }
   ```
   Se `ADS_RANGE`: `spend=Σspend`, `ctr = média (idealmente ponderada por
   impressões se houver; senão média simples — documente)`. Atualize o card de
   gasto/CTR e o gráfico de trend para o recorte. `by_campaign`/`by_ad` ficam na
   janela (aviso, como no Orgânico).

### Step 3 — Ligações (ambos)

- "Aplicar": valida `de<=ate`, seta o `*_RANGE`, re-renderiza.
- "Limpar" ou clique num preset: zera o `*_RANGE`, volta ao modo janela.

## Verification (done criteria)

```bash
node --check web/app-organico.js && node --check web/app-anuncios.js
php -l web/index.php && php -l web/anuncios.php
python3 -m http.server 8099 --directory web
```
No browser:
1. Orgânico: escolha um intervalo dentro dos últimos ~57 dias → KPIs de série
   (alcance/views/engajamento/posts) recalculam; soma confere com filtro manual de
   `windows['90d'].daily` no console.
2. Anúncios: intervalo dentro dos ~76 dias → gasto somado e CTR médio do recorte;
   gráfico de trend mostra só os dias do intervalo.
3. Presets 7/30/90 voltam a funcionar ao limpar.
4. Datas fora do alcance coletado (>90d) → aviso claro "fora do histórico
   coletado", sem quebrar.

**Done** = intervalo recalcula os KPIs de série em ambas as páginas, dentro do
limite de ~90 dias; rankings/IA permanecem honestos na janela.

## Out of scope (precisa mudar o collector — proponha como evolução)

- "Todos os posts / todos os anúncios entre X e Y" (drill-down individual): exige
  o collector mandar a lista completa com data (hoje só top-N por janela). Anote
  como evolução; é o passo natural se o operador quiser ranking de posts por data.
- Histórico além de ~90 dias (o collector só guarda 90d de série).
- IA por intervalo arbitrário (custo por chamada — ver Plano 016).

## Maintenance note

O teto de ~90 dias vem de `RECENT_DAYS`/coleta. Se aumentar a janela coletada, o
intervalo custom acompanha automaticamente (lê `windows['90d']`). Mantenha a regra
de média do `eng_rate`/`ctr` documentada no código (ponderada vs simples) p/ não
divergir entre páginas.
