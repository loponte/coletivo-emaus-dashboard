# Plan 042: Conteúdo — Top-5 vídeos de maior retenção (guia da linha editorial) + mix Monoflow 70/20/10 (30–40s)

> **📍 Estado 2026-07-07 — AUSENTE.** Confirmado: o "best" de retenção ainda é cortado em 3
> (`analyze.py:291,294` → `[:3]`) e o front só renderiza `weakest` (não há lista/elemento do top-5);
> zero ocorrências de Monoflow/70-20-10 no código. **Fazer junto do Plano 036** (mesmo `analyze.py`;
> o 036 traz a padronização 30–40s, que casa com o mix Monoflow 30–40s deste plano).
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat b170921..HEAD -- collector/analyze.py web/app-organico.js web/index.php`
> Em divergência com os excertos abaixo, trate como STOP.

## Status

- **Priority**: P1 (🟠 — item 9 do Planejamento Consolidado; reuniões 30/06 + 02/07, feedback do Jacob)
- **Effort**: S/M
- **Risk**: LOW (surfacer de dado que já existe + card estático; não mexe em coleta de rede)
- **Depends on**: nada obrigatório. **Compõe com o Plano 036** (que corrige a NÃO-atualização de "Retenção" e "bombaram" e adiciona a nota 30–40s). Este plano NÃO refaz o fix do 036.
- **Category**: feature (surfacing + guia editorial)
- **Planned at**: commit `b170921`, 2026-07-03

## Why this matters

Item 9 do Planejamento Consolidado pede três coisas de **conteúdo** (aba Orgânico):
1. **Lista dos 5 vídeos de MAIOR RETENÇÃO** — os que mais seguram o espectador. Serve de
   **guia da linha editorial**: "replique estes padrões".
2. **Mix "Monoflow" 70/20/10** — 70% formatos **validados** / 20% **teste** / 10%
   **experimento arriscado**. Registrar/adotar como guia da proporção da semana.
3. **Reforçar o padrão de vídeos 30–40s** (parâmetro combinado; quanto menor a duração,
   maior a retenção → mais alcance).

**A boa notícia (confirmada nos dados reais):** a retenção por vídeo **já é coletada** e
o top-5 é só um surfacer — hoje o front calcula mas **não exibe** os melhores. O item 1 é
barato. Os itens 2 e 3 são um **card-guia** editorial (o 30–40s dedicado é do Plano 036;
aqui ele entra como o alvo de duração dentro do Monoflow, sem duplicar).

## Current state

### A retenção por vídeo JÁ EXISTE e é dado REAL (não IA)

`collector/analyze.py` → `_video_retention()` (linhas 255-302) devolve, **por janela
(7/30/90d)**, um dict `video_retention` com `median_watch_s`, `median_pct`, `weakest` (até
8) e **`best`** (os que mais seguram). A base é `ig_reels_avg_watch_time` (tempo médio
assistido, dado real da Graph API), ranqueado por **% assistido** quando há duração, senão
por segundos absolutos (`analyze.py:287-294`):

```python
    if median_pct is not None:
        weakest = sorted(cards, key=lambda c: (c.get("pct_watched") is None,
                                               c.get("pct_watched") if c.get("pct_watched") is not None else 0))[:8]
        best = sorted(cards, key=lambda c: (c.get("pct_watched") if c.get("pct_watched") is not None else -1),
                      reverse=True)[:3]          # <-- HOJE limita a 3
    else:
        weakest = sorted(cards, key=lambda c: c["watch_s"])[:8]
        best = sorted(cards, key=lambda c: c["watch_s"], reverse=True)[:3]   # <-- e aqui também
```

Retorno (`analyze.py:296-302`): `{"reels_count", "median_watch_s", "median_pct",
"weakest", "best"}`. Cada card (via `_media_card` + `watch_s`) carrega: `thumbnail`,
`permalink`, `format`, `date_label`, `views`, `engagement`, `duration_s`, `pct_watched`,
`watch_s`. **Ou seja: para o top-5 basta subir `best` de `[:3]` para `[:5]` e exibir.**

### `duration_s` é coletado (justifica o 30–40s com dado próprio)

`collector/collect.py` → `_enrich_durations()` (linhas 141-159) roda `ffprobe`
(`_probe_duration`, 126-140) no `media_url` de cada Reel e grava `duration_s`. Portanto a
duração real de cada vídeo existe. **Evidência ao vivo (janela 30d, `web/data/dashboard.json`):**
13 Reels, mediana de tempo assistido **6.9s**, mediana **11.5% assistido**, e as durações
dos vídeos estão em **69–131s** — ou seja, vídeos longos com retenção baixa. Isso **valida
com dado próprio** a recomendação 30–40s (vídeo longo derruba a retenção).

### O front já lê `best`, mas NÃO o exibe

`web/app-organico.js` → `renderRetention(win)` (linhas 453-471) renderiza só os **piores**
(`vr.weakest`) no grid `#ret-items`. Ele já **lê** `vr.best` — mas apenas para calcular a
escala da barra (`scaleMaxWatch`, linha 468) — e **nunca renderiza os melhores**:

```javascript
function renderRetention(win) {
  const vr = win.video_retention || {};
  const items = vr.weakest || [];
  const wrap = $('ret-items');
  ...
  const scaleMaxWatch = Math.max(
    medianWatch || 0,
    ...items.map((p) => p.watch_s || 0),
    ...((vr.best || []).map((p) => p.watch_s || 0)),   // <-- lê best só p/ escala
  ) || 1;
  items.forEach((p) => wrap.appendChild(retentionCard(p, medianPct, medianWatch, scaleMaxWatch)));
}
```

Existe um card reusável pronto: `retentionCard(p, medianPct, medianWatch, scaleMaxWatch)`
(`app-organico.js:412-451`) — miniatura, formato, data, views/interações, barra de
retenção colorida (verde/âmbar/vermelho vs. mediana) e link para o post. **Reuse-o** para
o top-5 (os melhores sairão verdes). A seção é **window-aware**: `applyOrgView()`
(linha 285) chama `renderRetention(win)` a cada troca de 7/30/90 → o top-5 acompanha a janela.

### HTML da seção 6 (Retenção), onde o top-5 e o Monoflow entram

`web/index.php` → `<section id="sec-retention">` (linhas 225-248): título, parágrafo
honesto sobre a métrica, o grid dos piores (`#ret-items`), e três cards de **IA**
(`#ret-why`, `#ret-tips`, `#ret-winner` — inferência, vêm de `DATA.ai.retencao_video`, não
confundir com o dado real de `video_retention`). O top-5 (dado REAL) entra **acima** do
grid de piores; o card Monoflow entra **ao fim** da seção.

### Monoflow 70/20/10 — é conceito NOVO, sem fonte de dado

O mix 70/20/10 **não existe** em nenhum JSON — é um **framework de planejamento** vindo da
reunião (item 9 do Planejamento Consolidado, Jacob + 30/06). NÃO há dado que classifique um
post como "validado/teste/experimento". **Portanto o MVP é um card-guia ESTÁTICO** (texto +
proporção), não um cálculo. Auto-classificar formato→balde exige um mapa que **é decisão do
operador** — ver STOP conditions e "Maintenance notes".

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-organico.js` | exit 0 |
| Sintaxe PHP | `php -l web/index.php` | "No syntax errors" |
| Sintaxe Py | `cd collector && uv run python -c "import analyze"` | exit 0 |
| `best` antes/depois | `jq '.analysis.windows["30d"].video_retention.best | length' web/data/dashboard.json` | hoje ≤3; depois de recomputar, ≤5 |
| Recomputar análise | `cd collector && uv run collect.py --no-ai` (ou o subcomando de orgânico) | regrava `web/data/dashboard.json` |
| Servir front local | `php -S localhost:8100 -t web` | sobe; abrir a aba Orgânico → seção 6 |

## Scope

**In scope**:
- `collector/analyze.py` — em `_video_retention()`, subir `best` de `[:3]` para `[:5]`
  (nas DUAS ramificações, linhas ~291 e ~294). É a única mudança de backend.
- `web/index.php` — na seção 6 (Retenção): (a) um bloco/heading novo **"Os 5 que mais
  seguram — guia da linha editorial"** com um container `#ret-best-items` acima do grid de
  piores; (b) um **card Monoflow 70/20/10** (estático) ao fim da seção, com o alvo de
  **duração 30–40s** embutido.
- `web/app-organico.js` — em `renderRetention(win)`, renderizar `vr.best` (top-5) em
  `#ret-best-items` reusando `retentionCard(...)`; estado vazio honesto quando não houver.
- `plans/README.md` — status.

**Out of scope**:
- **NÃO** refazer o fix de "Retenção/bombaram não atualizam" — isso é **Plano 036**. Se a
  seção mostrar dado velho, é o 036 que resolve (ver STOP).
- **NÃO** adicionar um segundo card dedicado só de "30–40s" — o card autônomo é do Plano
  036 (Step 2). Aqui o 30–40s entra **dentro** do Monoflow como alvo de duração.
- **NÃO** auto-classificar posts em validado/teste/experimento sem mapa confirmado pelo
  operador (o Monoflow é guia estático no MVP).
- **NÃO** mexer na coleta de rede (ffprobe/`ig_api`) nem na IA (`ai.retencao_video`).
- Anúncios (`app-anuncios.js`) — o item 9 é conteúdo orgânico.

## Git workflow

- Branch: `advisor/042-conteudo-top5-retencao-monoflow`
- Commits pequenos: `feat(organico):` (top-5), `feat(organico):` (Monoflow), `chore(collector):` (best→5).
- Sem push/PR sem o operador.

## Steps

### Step 1: `best` → 5 no collector

Em `collector/analyze.py`, dentro de `_video_retention()` (linhas 287-294), troque os dois
`[:3]` de `best` por `[:5]` (mantenha `weakest` em `[:8]`):

```python
        best = sorted(cards, key=lambda c: (c.get("pct_watched") if c.get("pct_watched") is not None else -1),
                      reverse=True)[:5]
    else:
        weakest = sorted(cards, key=lambda c: c["watch_s"])[:8]
        best = sorted(cards, key=lambda c: c["watch_s"], reverse=True)[:5]
```

Não altere a ordenação (por `% assistido` quando há duração, senão por segundos absolutos —
é a definição correta de "maior retenção"). Não toque em `weakest`.

**Verify**: `cd collector && uv run python -c "import analyze"` → exit 0. Recompute
(`uv run collect.py --no-ai`) e `jq '.analysis.windows["30d"].video_retention.best|length'
web/data/dashboard.json` → ≤5 (era ≤3). Se não puder recomputar (sem token/rede), pule o
recompute e confie no `import` + na revisão do diff — reporte que não recomputou.

**STOP** se `_video_retention` divergir do excerto (drift) — pare.

### Step 2: HTML — bloco do Top-5 + card Monoflow na seção 6

Em `web/index.php`, dentro de `<section id="sec-retention">` (linhas 225-248):

**(a) Top-5** — logo **antes** do heading atual "Vídeos que menos seguram" (linha 232) e do
grid `#ret-items` (linha 233), insira o bloco dos melhores (dado REAL, deixe isso explícito
no rótulo — não é IA):

```html
          <h3 class="text-sm font-medium text-white flex items-center gap-2">
            <i data-lucide="trophy" class="w-4 h-4 text-brand-green"></i>
            Os 5 vídeos que mais seguram — guia da linha editorial
            <span class="text-[11px] font-normal text-slate-500">(dado real · tempo médio assistido)</span>
          </h3>
          <p class="text-xs text-slate-400 max-w-3xl">Replique estes padrões: são os Reels com
            maior % assistido na janela. São a base dos <b>70% de formatos validados</b> do mix abaixo.</p>
          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3" id="ret-best-items"></div>
```

**(b) Card Monoflow** — ao **fim** da seção (depois do card `#ret-winner`, linha 247),
antes do `</section>`. Card estático, com o 30–40s como alvo de duração:

```html
          <div class="card rounded-2xl p-5 border-brand-violet/20">
            <div class="flex items-center gap-2 mb-3">
              <i data-lucide="layers" class="w-4 h-4 text-brand-violet"></i>
              <h3 class="font-medium text-white">Mix Monoflow da semana — 70 / 20 / 10</h3>
            </div>
            <p class="text-sm text-slate-400 mb-4 max-w-3xl">Proporção-guia do conteúdo da semana.
              A duração-alvo de <b>todos</b> os vídeos é <b>30–40s</b> (quanto mais curto, maior a
              retenção → mais alcance). Ex.: de 10 vídeos na semana → 7 validados, 2 teste, 1 experimento.</p>
            <div class="grid sm:grid-cols-3 gap-3">
              <div class="rounded-xl p-4 bg-brand-green/10 border border-brand-green/20">
                <p class="font-display text-2xl font-bold text-brand-green">70%</p>
                <p class="text-sm font-medium text-white mt-1">Validados</p>
                <p class="text-xs text-slate-400 mt-1">Repetir o que já retém (os 5 acima). Formato/gancho comprovado.</p>
              </div>
              <div class="rounded-xl p-4 bg-brand-amber/10 border border-brand-amber/20">
                <p class="font-display text-2xl font-bold text-brand-amber">20%</p>
                <p class="text-sm font-medium text-white mt-1">Teste</p>
                <p class="text-xs text-slate-400 mt-1">Variação controlada de um validado (novo gancho, novo corte).</p>
              </div>
              <div class="rounded-xl p-4 bg-brand-pink/10 border border-brand-pink/20">
                <p class="font-display text-2xl font-bold text-brand-pink">10%</p>
                <p class="text-sm font-medium text-white mt-1">Experimento</p>
                <p class="text-xs text-slate-400 mt-1">Aposta arriscada (formato/tema novo). Pode falhar — é o preço de descobrir o próximo validado.</p>
              </div>
            </div>
          </div>
```

Use as mesmas classes/utilitárias (`card`, `brand-*`, `text-slate-*`) dos outros cards da
página — não invente CSS. Os ícones (`trophy`, `layers`) são Lucide, já usados no projeto.

**Verify**: `php -l web/index.php` → "No syntax errors"; `grep -n "ret-best-items"
web/index.php` → 1; `grep -ni "monoflow" web/index.php` → ≥1.

**STOP** se a proporção 70/20/10 precisar mudar ou se o operador quiser rótulos diferentes
para os baldes — os números vêm da reunião (item 9); confirme antes de "inventar" outro split.

### Step 3: JS — renderizar o Top-5 em `#ret-best-items`

Em `web/app-organico.js`, `renderRetention(win)` (linhas 453-471), **depois** de renderizar
os piores, renderize os melhores no novo container, reusando `retentionCard`:

```javascript
  items.forEach((p) => wrap.appendChild(retentionCard(p, medianPct, medianWatch, scaleMaxWatch)));

  // Top-5 (os que mais seguram) — dado REAL de video_retention.best
  const bestWrap = $('ret-best-items');
  if (bestWrap) {
    bestWrap.innerHTML = '';
    const best = vr.best || [];
    if (!best.length) {
      bestWrap.innerHTML = '<p class="text-sm text-slate-500 col-span-full">Sem Reels com tempo médio de exibição no período.</p>';
    } else {
      best.forEach((p) => bestWrap.appendChild(retentionCard(p, medianPct, medianWatch, scaleMaxWatch)));
    }
  }
```

Não crie um card novo — `retentionCard` já colore verde/âmbar/vermelho vs. a mediana, então
os melhores saem verdes naturalmente. Não mexa no render dos piores nem no `scaleMaxWatch`.

**Verify**: `node --check web/app-organico.js` → exit 0. Servir (`php -S localhost:8100 -t
web`), abrir Orgânico → seção 6: o bloco "Os 5 que mais seguram" mostra até 5 cards verdes;
o card Monoflow aparece ao fim; trocar 7/30/90 recarrega o top-5 na janela.

**STOP** se, ao abrir, o top-5 (e os piores) mostrarem dado **velho/estagnado** (não bate
com `generated_at`): isso é a NÃO-atualização que o **Plano 036** conserta — pare e reporte
que o 042 depende do fix do 036 (não re-conserte aqui).

## Test plan

- Sem suíte formal. Verificação: `jq` no `dashboard.json` + `node --check`/`php -l` + visual.
- Casos:
  - (a) `video_retention.best` passa a ter até 5 itens após recomputar.
  - (b) A seção 6 mostra "Os 5 que mais seguram" (cards verdes, com link para o post) acima
    dos piores; troca de janela (7/30/90) atualiza os dois.
  - (c) Card Monoflow 70/20/10 visível ao fim, com o alvo 30–40s no texto.
  - (d) Estado vazio honesto quando a janela não tem Reels com tempo assistido.
  - (e) Nenhum card de retenção mostra dado mais velho que `generated_at` (senão → é 036).

## Done criteria

- [ ] `cd collector && uv run python -c "import analyze"` ok; `node --check web/app-organico.js` ok; `php -l web/index.php` ok
- [ ] `_video_retention` devolve `best` com até **5** itens (`grep -n "\[:5\]" collector/analyze.py` nas duas ramificações de `best`; ou `jq ...best|length` ≤5 após recomputar)
- [ ] Front exibe o **Top-5 de maior retenção** em `#ret-best-items`, window-aware, reusando `retentionCard`, com estado vazio honesto
- [ ] Card **Monoflow 70/20/10** presente na seção 6, com alvo de duração **30–40s** no texto (`grep -ni "monoflow" web/index.php` ≥1)
- [ ] **NÃO** foi duplicado o fix de atualização (036) nem o card autônomo 30–40s (036)
- [ ] `git status` sem arquivos fora do escopo; status atualizado em `plans/README.md`

## STOP conditions

- Drift nos excertos de `analyze.py`/`app-organico.js`/`index.php` — pare.
- Retenção/top-5 mostrando dado velho (não bate com `generated_at`) — é o **Plano 036**;
  pare e reporte a dependência, não re-conserte.
- `video_retention.best` vazio em todas as janelas (nenhum Reel com `ig_reels_avg_watch_time`)
  — renderize o estado vazio e reporte; **não** invente números.
- Pedido para **auto-classificar** posts em validado/teste/experimento — exige um mapa
  formato→balde **que é decisão do operador**. No MVP o Monoflow é guia estático; escale
  antes de implementar cálculo.
- Proporção diferente de 70/20/10 pedida — confirme com o operador antes de mudar.

## Maintenance notes

- **Fonte do 70/20/10**: reunião (item 9 do Planejamento Consolidado, Jacob + 30/06). É um
  **parâmetro de marca**, não um dado coletado — se a proporção mudar, é edição de texto no
  card estático de `index.php`.
- **Evolução do Monoflow (futuro, se o operador quiser)**: transformar o card estático num
  medidor real exige (1) um mapa formato/tema → balde (validado/teste/experimento) definido
  pelo operador, e (2) contar os posts da janela por balde (dá para partir de
  `win.by_format` / `win.daily`). Fica como enhancement, fora deste MVP.
- **Top-5 é dado REAL** (`video_retention.best`, base `ig_reels_avg_watch_time`), distinto
  dos cards de IA (`ai.retencao_video`, inferência). Mantenha o rótulo honesto — não misture.
- A duração real (`duration_s`) vem do `ffprobe` no `collect.py:141-159`; quando ausente, o
  ranking cai para segundos absolutos e o `% assistido` fica indisponível naquele card.
- Revisor: confirme que o top-5 acompanha a janela (7/30/90) e que o card Monoflow não
  duplica o card 30–40s do Plano 036 (o 30–40s aqui é só o alvo de duração embutido).
