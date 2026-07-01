# Plan 023: Gráfico por-conteúdo — hover/toque revela qual vídeo (Orgânico) e qual anúncio (Anúncios)

> **Executor instructions**: Follow step by step. Run every verification command
> and confirm the expected result before the next step. On any "STOP condition",
> stop and report. When done, update the status row in `plans/README.md`.
>
> **Drift check (run first)**:
> `cd dashboard && git diff --stat 2a467ba..HEAD -- web/app-shared.js web/app-organico.js web/app-anuncios.js web/index.php web/theme.css`
> Se mudou, compare os excerpts ao código vivo; em divergência, STOP.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW (adiciona 1 gráfico por página; não toca os existentes)
- **Depends on**: none (independe de 019–022)
- **Category**: feature
- **Planned at**: commit `2a467ba`, 2026-06-30

## Why this matters

O operador quer, em Orgânico e Anúncios, **passar o mouse (PC) ou tocar (celular) no gráfico e
ver qual vídeo / qual anúncio** está sendo mostrado. Hoje os gráficos das duas páginas são
agregados **por dia/formato/público** — o dado por-conteúdo (miniatura, nome, legenda) existe,
mas só nos cards. Decisão do operador (2026-06-30): **gráfico novo por-conteúdo** — cada barra =
1 vídeo (Orgânico) ou 1 anúncio (Anúncios), e o tooltip mostra **miniatura + nome/legenda +
métrica**. Funciona no toque porque o tooltip do Chart.js dispara no tap.

## Current state

- `web/app-shared.js` — `mkChart(id, type, data, opts)` cria os gráficos; o tooltip default está
  em `plugins.tooltip` e é sobrescrevível por `opts.plugins.tooltip`. Helpers `el`, `esc`, paleta
  `C`, `barFill`, `axisX`, `axisYcat` já existem.
- `web/app-organico.js` — lê `DATA`; `applyOrgView()` (linhas ~285–313) chama os renders por
  janela. `win.top_reach` é uma lista de posts já ordenada por alcance, cada um com:
  `{thumbnail, permalink, format, date_label, caption, reach, views, engagement, eng_rate}`
  (confirmado em `web/data/dashboard.json`).
- `web/app-anuncios.js` — lê `ADS`; `render()` (linhas ~187–224) chama `renderCreatives()` etc.
  `ADSW.by_ad` é lista de anúncios com `{ad_id, nome, thumbnail, spend, ctr, roas, frequency,
  reach}` (confirmado em `web/data/ads.json`). `scaffold()` monta o HTML das seções em JS.
- `web/index.php` — as seções do Orgânico são **HTML estático**. A seção "Top conteúdos"
  (`sec-top`, linhas 194–209) tem o cabeçalho e depois o grid `top-reach`/`top-eng`.

Excerpt — `sec-top` no `index.php` (linhas 194–199):
```html
        <section id="sec-top" class="scroll-mt-24 space-y-4">
          <div class="flex items-center gap-2">
            <i data-lucide="trophy" class="w-5 h-5 text-brand-amber"></i>
            <h2 class="font-display text-lg font-semibold text-white">4 · Top conteúdos</h2>
          </div>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
```

Excerpt — seção Criativos no `scaffold()` de `app-anuncios.js` (linhas ~103–110):
```javascript
    <section id="sec-ads-creatives" class="scroll-mt-24 space-y-4">
      <div class="flex items-center gap-2"><i data-lucide="images" class="w-5 h-5 text-brand-pink"></i>
        <h2 class="font-display text-lg font-semibold text-white">3 · Criativos — o que escalar e o que pausar</h2></div>
      <h3 class="text-sm font-medium text-brand-green flex items-center gap-2"><i data-lucide="trophy" class="w-4 h-4"></i> Top criativos (por ROAS)</h3>
      <div class="grid grid-cols-2 lg:grid-cols-3 gap-4" id="ads-creatives-top"></div>
```

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-shared.js && node --check web/app-organico.js && node --check web/app-anuncios.js` | exit 0 |
| Visual (logado) | deploy ou `php -S localhost:8099 -t web` | gráfico novo + tooltip com miniatura |

## Scope

**In scope**:
- `web/app-shared.js` (adicionar o helper `imgChartTip`)
- `web/theme.css` (classe `.charttip`)
- `web/index.php` (1 canvas na seção `sec-top`)
- `web/app-organico.js` (função `renderTopPostsChart` + chamada)
- `web/app-anuncios.js` (1 canvas no `scaffold` + função `renderAdsChart` + chamada)

**Out of scope**: os gráficos diários existentes (não os mude). As seções de cards (top-reach,
criativos) continuam como estão — o gráfico é **adicional**.

## Git workflow

- Branch: `advisor/023-grafico-por-conteudo`
- Mensagem estilo repo: `gráfico: barra por vídeo/anúncio com tooltip de miniatura (hover/toque)`
- Sem push/PR sem ordem.

## Steps

### Step 1: Helper `imgChartTip(meta)` em `app-shared.js`

Tooltip externo do Chart.js que mostra **miniatura + título + linhas de métrica**. Se a imagem
falhar (404), o texto continua aparecendo (degradação graciosa). Adicione ao fim de `app-shared.js`:

```javascript
// ---------- tooltip de gráfico com miniatura (Plano 023) ----------
// meta[i] = { thumb, title, lines: [..] }. Funciona no hover e no toque.
function imgChartTip(meta) {
  return {
    enabled: false,
    external(context) {
      let box = document.getElementById('charttip');
      if (!box) { box = el('div', 'charttip'); box.id = 'charttip'; document.body.appendChild(box); }
      const tt = context.tooltip;
      if (!tt || tt.opacity === 0) { box.style.opacity = '0'; return; }
      const dp = tt.dataPoints && tt.dataPoints[0];
      const m = (dp && meta[dp.dataIndex]) || {};
      const img = m.thumb ? `<img class="charttip-img" src="${esc(m.thumb)}" onerror="this.style.display='none'">` : '';
      const lines = (m.lines || []).map((l) => `<div class="charttip-line">${esc(l)}</div>`).join('');
      box.innerHTML = `${img}<div class="min-w-0"><div class="charttip-title">${esc(m.title || '')}</div>${lines}</div>`;
      const r = context.chart.canvas.getBoundingClientRect();
      box.style.opacity = '1';
      let left = r.left + window.scrollX + tt.caretX + 12;
      const maxLeft = window.scrollX + document.documentElement.clientWidth - box.offsetWidth - 8;
      if (left > maxLeft) left = Math.max(window.scrollX + 8, maxLeft);
      box.style.left = left + 'px';
      box.style.top = (r.top + window.scrollY + tt.caretY + 12) + 'px';
    },
  };
}
```

**Verify**: `node --check web/app-shared.js` → exit 0.

### Step 2: CSS `.charttip` em `theme.css`

```css
/* Tooltip de gráfico com miniatura (Plano 023) */
.charttip {
  position: absolute; opacity: 0; z-index: 75; pointer-events: none;
  display: flex; gap: 10px; align-items: center;
  max-width: 320px; padding: 10px; border-radius: 12px;
  background: #0a0f1c; color: #e2e8f0; border: 1px solid rgba(255,255,255,0.10);
  box-shadow: 0 10px 34px rgba(0,0,0,0.5); transition: opacity .12s;
}
.charttip-img { width: 56px; height: 56px; border-radius: 8px; object-fit: cover; flex: 0 0 auto; background: #1e293b; }
.charttip-title { font-size: 12px; font-weight: 600; line-height: 1.3; }
.charttip-line { font-size: 11px; color: #94a3b8; }
:root.light .charttip { background: #fff; color: #0f172a; border-color: rgba(15,23,42,0.12); }
```

**Verify**: `grep -c "charttip" web/theme.css` ≥ 1.

### Step 3: Canvas do Orgânico no `index.php`

Em `web/index.php`, dentro de `sec-top`, **logo após** o `</div>` do cabeçalho (após a linha 198,
antes do `<div class="grid grid-cols-1 lg:grid-cols-2 gap-6">` da linha 199), insira:

```html
          <div class="card rounded-2xl p-5">
            <div class="flex items-center justify-between mb-3">
              <h3 class="font-medium text-white">Top vídeos do período</h3>
              <span class="text-xs text-slate-400">passe o mouse / toque para ver qual vídeo</span></div>
            <div class="h-72"><canvas id="chart-top-posts"></canvas></div>
          </div>
```

**Verify**: `grep -c "chart-top-posts" web/index.php` = 1.

### Step 4: `renderTopPostsChart` no `app-organico.js`

Adicione a função (perto de `renderTop`, ~linha 395):

```javascript
function renderTopPostsChart(win) {
  const posts = (win.top_reach || []).slice(0, 8);
  if (!posts.length) { const cv = $('chart-top-posts'); if (cv) cv.parentElement.innerHTML = '<div class="h-full grid place-items-center text-sm text-slate-500">Sem posts no período</div>'; return; }
  const meta = posts.map((p) => ({
    thumb: p.thumbnail,
    title: (p.caption || p.date_label || 'Post').slice(0, 90),
    lines: [`${p.format || ''} · ${p.date_label || ''}`, `${nf(p.reach)} alcance · ${compact(p.views)} views`],
  }));
  mkChart('chart-top-posts', 'bar', {
    labels: posts.map((p) => p.date_label || ''),
    datasets: [{ data: posts.map((p) => p.reach), backgroundColor: barFill(C.violet), borderRadius: 6 }],
  }, { indexAxis: 'y', plugins: { tooltip: imgChartTip(meta) }, scales: { x: axisX(), y: axisYcat() } });
}
```

E chame dentro de `applyOrgView()`, junto dos outros renders (após `renderTop(win);`):
```javascript
  renderTopPostsChart(win);
```

**Verify**: `node --check web/app-organico.js` → exit 0; `grep -c "renderTopPostsChart" web/app-organico.js` = 2.

### Step 5: Canvas + render do Anúncios no `app-anuncios.js`

No `scaffold()`, dentro de `sec-ads-creatives`, **após** o cabeçalho da seção (após o `</div>` do
título, antes do `<h3 ...>Top criativos`), insira:

```javascript
      <div class="card rounded-2xl p-5">
        <div class="flex items-center justify-between mb-3">
          <h3 class="font-medium text-white">Anúncios por investimento</h3>
          <span class="text-xs text-slate-400">passe o mouse / toque para ver qual anúncio</span></div>
        <div class="h-72"><canvas id="chart-top-ads"></canvas></div>
      </div>
```

Adicione a função (perto de `renderCreatives`, ~linha 329):
```javascript
function renderAdsChart() {
  const ads = (ADSW.by_ad || []).slice().sort((a, b) => (b.spend || 0) - (a.spend || 0)).slice(0, 8);
  const cv = $('chart-top-ads'); if (!cv) return;
  if (!ads.length) { cv.parentElement.innerHTML = '<div class="h-full grid place-items-center text-sm text-slate-500">Sem anúncios no período</div>'; return; }
  const meta = ads.map((a) => ({
    thumb: a.thumbnail,
    title: (a.nome || '(anúncio)').slice(0, 90),
    lines: [a.campanha || '', `ROAS ${a.roas != null ? a.roas.toFixed(2) + '×' : '—'} · CTR ${a.ctr != null ? a.ctr.toFixed(2) + '%' : '—'}`, `${brl(a.spend)} gastos`],   // sem esc() aqui: imgChartTip já escapa cada linha (evita escape duplo)
  }));
  mkChart('chart-top-ads', 'bar', {
    labels: ads.map((a) => (a.nome || '').slice(0, 18)),
    datasets: [{ data: ads.map((a) => a.spend), backgroundColor: barFill(C.green), borderRadius: 6 }],
  }, { indexAxis: 'y', plugins: { tooltip: imgChartTip(meta) }, scales: { x: axisX(), y: axisYcat() } });
}
```

E chame dentro de `render()` (após `renderCreatives();`):
```javascript
  renderAdsChart();
```

**Verify**: `node --check web/app-anuncios.js` → exit 0; `grep -c "renderAdsChart" web/app-anuncios.js` = 2.

### Step 6: Validação visual logado

Abra Orgânico → seção "Top conteúdos": há um gráfico de barras horizontais; passar o mouse / tocar
numa barra mostra **miniatura + legenda + métrica** do vídeo. Abra Anúncios → seção "Criativos":
gráfico de anúncios por gasto, tooltip com miniatura + nome + ROAS/CTR.

**Verify**: tooltip com miniatura aparece no hover e no toque (testar em viewport mobile do DevTools).

## Test plan

- Gate automático: `node --check` nas 3 JS. Funcional: Step 6 (incluindo viewport mobile no DevTools).
- Caso de borda: período sem posts/anúncios → o canvas mostra "Sem posts/anúncios no período"
  (sem erro de Chart.js). Imagem 404 → o `onerror` esconde a `<img>` e o texto continua.

## Done criteria

- [ ] `node --check` nas 3 JS exit 0
- [ ] `imgChartTip` em `app-shared.js`; `.charttip` em `theme.css`
- [ ] `chart-top-posts` no `index.php` e renderizado por `renderTopPostsChart`
- [ ] `chart-top-ads` no `scaffold` de anúncios e renderizado por `renderAdsChart`
- [ ] Visual: tooltip com miniatura no hover e no toque (Step 6)
- [ ] Só os 5 arquivos do escopo modificados (`git status`)
- [ ] Linha de status no `plans/README.md` atualizada

## STOP conditions

Pare e reporte se:
- O tooltip externo do Chart.js não posicionar direito (versão do Chart.js incompatível com a API
  `context.tooltip.caretX`). Fallback: troque `imgChartTip(meta)` por um tooltip nativo com
  `callbacks: { title: (i)=>meta[i[0].dataIndex].title, afterBody: (i)=>meta[i[0].dataIndex].lines }`
  — sem miniatura, mas mostra "qual vídeo/anúncio". Reporte que caiu no fallback.
- `win.top_reach` ou `ADSW.by_ad` não existirem na forma esperada (dados antigos) — reporte.

## Maintenance notes

- O gráfico do Orgânico usa `win.top_reach` (top por alcance). Para trocar a métrica do eixo
  (ex.: views), mude `p.reach` no dataset e a linha de métrica em `meta`.
- O tooltip é um nó único `#charttip` reaproveitado entre os dois gráficos — não crie um por gráfico.
- A miniatura do Orgânico vem do CDN do Instagram (URL expira). Se sumir muito, o `onerror` já
  esconde a imagem; o texto segue. Não é regressão deste plano.
