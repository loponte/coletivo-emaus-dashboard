# Plan 005: Filtro de período (calendário) no topo da aba Anúncios

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- collector/ads_api.py collector/ads_analyze.py collector/collect.py web/anuncios.php web/app-anuncios.js`
> Divergência vs. "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED
- **Depends on**: none (compõe com 004 para a estrutura de janelas, mas é independente)
- **Category**: feature
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

A aba Anúncios mostra **um período fixo** (últimos 30 dias) e **não tem** seletor
de período (diferente do Orgânico/Loja, que têm 7/30/90). O operador quer um
**calendário no topo** com padrão de 30 dias e a opção de escolher quantos dias
exibir. Como o painel serve **JSON estático** (sem proxy ao vivo da Meta no
front), a abordagem é o collector **pré-computar várias janelas** e o front
alternar entre elas — padrão 30d, com presets clicáveis.

## Current state

- `collector/ads_api.py:126` — `collect_all(date_preset="last_30d")` aceita um
  `date_preset` da Meta. As chamadas internas usam esse preset (ads_api.py:134-158).
  Presets válidos da Meta: `last_7d`, `last_14d`, `last_30d`, `last_90d`,
  `maximum`, etc. **Hoje só `last_30d` é coletado.**
- `collector/ads_analyze.py:234` — devolve `"period": raw.get("period", ...)`.
- `collector/collect.py:415` — `run_ads()` chama `raw = ads_api.collect_all()`
  (sem argumento → 30d) e grava **um** `ads.json` com `{overview, by_campaign,
  by_ad, video, audiencia, trend, candidatos_anuncio, ai}`.
- `web/anuncios.php` — **não tem** botões `.period-btn` (confirmado: grep vazio).
  O cabeçalho do Orgânico/Loja tem o trio de botões em `index.php:75-77` e
  `loja.php:71-73` (classe `.period-btn`, `data-window="7d|30d|90d"`).
- `web/app-anuncios.js` — `boot()` (linha 23) faz `render()` (linha 142) **uma
  vez**, lendo campos no nível raiz de `ADS` (ex.: `ADS.overview`,
  `ADS.by_campaign`). Não há conceito de janela aqui.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe | `cd collector && uv run python -c "import ads_api, ads_analyze, collect"` | exit 0 |
| Rodar ads | `cd collector && uv run collect.py --only-ads` | grava `ads.json` com `windows` |
| Inspecionar | `python3 -c "import json;d=json.load(open('web/data/ads.json'));print(list((d.get('windows') or {}).keys()))"` | lista de presets |

## Scope

**In scope**:
- `collector/ads_api.py` — permitir coletar vários presets (já aceita `date_preset`).
- `collector/collect.py` — `run_ads()` coleta um conjunto de janelas e grava
  `ads.json` com `windows: {"7d": {...}, "30d": {...}, ...}` + um campo default.
- `web/anuncios.php` — adicionar o cabeçalho com o seletor de período (calendário/presets).
- `web/app-anuncios.js` — ler `ADS.windows[selected]`, default 30d, re-render ao trocar.

**Out of scope**:
- Consulta ao vivo da Meta para um número **arbitrário** de dias — exige um proxy
  PHP que exponha o token (infra nova). Deferido (ver Maintenance). Os presets
  cobrem o uso prático.
- A IA da aba Anúncios por janela — se o Plan 004 já introduziu `por_janela` no
  ads, reuse; senão mantenha a IA em 30d e rotule.

## Git workflow

- Branch: `advisor/005-anuncios-calendario`
- Commits por step. Mensagem: `feat: filtro de período na aba Anúncios`.

## Steps

### Step 1: Coletar múltiplas janelas em `run_ads()`

Em `collect.py`, `run_ads()` (linha 391), troque a coleta única por um loop de
presets. Mapa de presets (rótulo do front → date_preset da Meta):
```python
ADS_WINDOWS = {"7d": "last_7d", "14d": "last_14d", "30d": "last_30d",
               "60d": "last_60d", "90d": "last_90d"}
```
Para cada rótulo, chame `ads_api.collect_all(date_preset=preset)` e
`ads_analyze.analyze(raw)`; junte em `windows[label] = body`. O bloco de
candidatos orgânicos e o de IA podem ser computados **só para 30d** (o recorte de
referência) para não multiplicar custo de IA — guarde-os no nível raiz. Grave:
```python
out = {
    "generated_at": ...isoformat(...),
    "status": "ok", "reason": None,
    "default_window": "30d",
    "windows": windows,                # cada um: overview/by_campaign/by_ad/video/...
    "candidatos_anuncio": cands,       # 30d
    "ai": ai,                          # 30d (ou por_janela, se Plan 004 landou)
}
```
> Mantenha a tolerância a falha: se um preset falhar, pule-o (não derrube os
> outros). Se `collect_all` devolver `status != ok` para 30d, grave status como hoje.

**Verify**: `cd collector && uv run collect.py --only-ads` → `ads.json` tem
`windows` com ≥1 chave (comando "Inspecionar").

### Step 2: Cabeçalho com seletor de período em `anuncios.php`

Copie o markup do seletor do `index.php` (linhas 75-77 desktop + 103-105 mobile)
para o cabeçalho do `anuncios.php`, no mesmo lugar do título. Use os mesmos
`data-window` dos presets coletados, default destacado em 30d:
```html
<button data-window="7d"  class="period-btn ...">7d</button>
<button data-window="14d" class="period-btn ...">14d</button>
<button data-window="30d" class="period-btn ...">30d</button>
<button data-window="60d" class="period-btn ...">60d</button>
<button data-window="90d" class="period-btn ...">90d</button>
```
> Localize no `anuncios.php` o container do título (procure `Visão geral` /
> `updated-at`) e insira o bloco ali, espelhando como `loja.php` posiciona o seu.

**Verify**: `grep -c "period-btn" web/anuncios.php` → ≥5.

### Step 3: `app-anuncios.js` lê a janela selecionada

- Adicione `let ADS_WINDOW = '30d';` perto de `let ADS = null;` (linha 21).
- Em `boot()` (linha 35-42), depois de `scaffold()`, ligue os botões:
  ```js
  ADS_WINDOW = ADS.default_window || '30d';
  document.querySelectorAll('.period-btn').forEach((b) =>
    b.addEventListener('click', () => { ADS_WINDOW = b.dataset.window; render(); }));
  ```
- Em `render()` (linha 142), no topo, resolva a janela e aponte os getters para
  ela. O jeito de menor diff: criar um proxy local
  ```js
  const W = (ADS.windows && ADS.windows[ADS_WINDOW]) || ADS;   // fallback ao formato antigo
  ```
  e trocar dentro de `render()` e nas funções que ele chama as referências
  `ADS.overview`→`W.overview`, `ADS.by_campaign`→`W.by_campaign`,
  `ADS.by_ad`→`W.by_ad`, `ADS.video`/`ADS.video_overview`→`W.*`,
  `ADS.audiencia`→`W.audiencia`, `ADS.trend`→`W.trend`. **Mantenha** no nível raiz:
  `ADS.generated_at`, `ADS.candidatos_anuncio`, `ADS.ai`, `ADS.note`.
  > Para minimizar erro, passe `W` como argumento para `renderKPIs(W)`,
  > `renderTrend(W)`, `renderCampaigns(W)`, `renderCreatives(W)`, `renderVideo(W)`,
  > `renderAudience(W)` e leia de `W` dentro delas (em vez do global `ADS`).
- Realce o botão ativo (espelhe `setWindow` do orgânico, app-organico.js:243-248).

**Verify**: abrir `anuncios.php` (com `ads.json` em status ok), clicar 7d/90d →
KPIs, tabela de campanhas, criativos e gráficos mudam.

## Test plan

Sem suíte automatizada. Validação:
1. `collect.py --only-ads` gera `ads.json` com `windows` (chaves dos presets).
2. No navegador, o seletor aparece no topo de Anúncios, default 30d destacado;
   alternar muda todos os números/gráficos da aba.
3. Estado "aguardando conta de anúncios" (sem token) continua funcionando
   (não quebrar `renderAwaiting`).

## Done criteria

- [ ] `cd collector && uv run python -c "import collect, ads_api, ads_analyze"` → exit 0
- [ ] `ads.json` (após `--only-ads`) tem `windows` + `default_window`
- [ ] `grep -c "period-btn" web/anuncios.php` → ≥5
- [ ] `grep -n "ADS_WINDOW" web/app-anuncios.js` → ≥2
- [ ] Alternar período muda a aba (manual)
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- "Current state" não casa com o vivo (drift).
- A Meta recusar algum `date_preset` (erro de enum) — use só os presets aceitos e
  reporte quais; **não** invente presets.
- Coletar 5 janelas estourar rate limit/tempo do job — reduza para 3 presets
  (7d/30d/90d) e reporte.
- O operador exigir número de dias **totalmente arbitrário** (ex.: 23 dias) — isso
  precisa de proxy ao vivo (out of scope); pare e reporte para decidir.

## Maintenance notes

- Para dias arbitrários no futuro: criar um endpoint PHP (ex.: `api/ads_range.php`)
  que recebe `since/until`, chama a Graph API com `time_range` usando o token do
  servidor (NUNCA expor o token ao browser) e devolve o JSON da janela. É a
  evolução natural deste plano.
- Custo: cada preset = 1 conjunto de chamadas à Meta (leve). A IA continua só em
  30d para não multiplicar custo.
- Revisor: confirmar que `W` tem fallback ao formato antigo (`ADS`) para não
  quebrar se um `ads.json` semente (sem `windows`) for servido.
