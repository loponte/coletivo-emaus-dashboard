# Plan 058: Tráfego×Vendas — calendário cobre 1 ano (série diária em arquivo próprio, sob demanda)

> **Executor instructions**: Siga passo a passo, rode cada verificação e confirme
> o resultado antes de avançar. Em qualquer "STOP condition", pare e reporte —
> não improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
> A coleta real (Step 7) precisa das credenciais GA4/Loja e é do **operador** —
> os Steps 1-6 são código e verificam-se sem elas.
>
> **Drift check (rode primeiro)**:
> `git diff --stat de7ae3e..HEAD -- collector/ga4_api.py collector/loja_api.py collector/ga4_analyze.py collector/collect.py web/inc/roles.php web/app-gestao.js`
> Se algum mudou desde `de7ae3e`, confira os trechos de "Estado atual".

## Status

- **Priority**: P1 (o calendário está inútil hoje — operador 2026-07-07)
- **Effort**: L
- **Risk**: MED (toca collector + API + front; peso de JSON e retenção do GA4)
- **Depends on**: idealmente depois do 057 (que reorganiza o `drawTrafego`); os dois
  tocam `web/app-gestao.js` — não execute em paralelo.
- **Category**: feature / migration (dado)
- **Planned at**: commit `de7ae3e`, 2026-07-07

## Why this matters

No Tráfego × Vendas, escolher um intervalo de datas no calendário sempre "gruda"
a partir de **08/04/2026** — a série mostra *"série cobre a partir de 08/04/2026"*
e ignora datas anteriores. O operador: *"a data só pega a partir do dia 08.04…
preciso tirar essa limitação, senão a função do calendário fica inútil."*

**Causa-raiz (confirmada nos dados):** a limitação é **dupla e é do dado**, não da
UI:
1. A série diária do GA4 é buscada só para **90 dias** (`ga4_api.py`,
   `_daily_pages(_date_range(90))`). Hoje (07/07) 89 dias atrás ≈ 08/04. Confere
   com o `ga4.json` atual: `daily` tem 90 dias distintos, 08/04→06/07.
2. As vendas do cruzamento vêm dos **pedidos da Loja**, coletados só nos últimos
   **95 dias** (`loja_api.py`, `RECENT_DAYS = 95`). O `loja.json` atual vai de
   02/04 a 06/07. Sem pedidos antigos, um intervalo antigo mostraria tráfego com
   **zero vendas** — enganoso.

Então "destravar" o calendário = **estender os dois** para ~1 ano (decisão do
operador: **1 ano**). Como 1 ano de série diária pesa (~4× os 2,4 MB atuais do
`ga4.json`), a série diária sai do `ga4.json` para um **arquivo próprio**
(`ga4_daily.json`) carregado **sob demanda** — só quando o usuário usa o intervalo
custom. Assim a aba abre leve e só paga o peso quem usa o calendário.

## Estado atual

- `collector/ga4_api.py`:
  - `WINDOWS = {"7d":7,"14d":14,"30d":30,"60d":60,"90d":90}` (linha ~42).
  - `collect_all()` (linha ~165): monta `windows` + `out["daily"] = _daily_pages(_date_range(90))` (linha ~177). **É esse 90 que limita.**
- `collector/loja_api.py`:
  - `RECENT_DAYS = 95` (linha 48); `_ITEMS_KEEP = 4000` (linha 50).
  - `recent_orders(days=RECENT_DAYS, max_pages=240)` (linha ~298) e
    `collect_all(days=RECENT_DAYS, …)` (linha ~494) usam `RECENT_DAYS`.
- `collector/ga4_analyze.py::analyze` (linha ~221): a série diária é filtrada às
  páginas que passaram o piso no **cross de 90d** (linhas ~254-259):

  ```python
  pages_90d = {r["page"] for r in windows.get("90d", {}).get("cross", [])}
  daily = []
  for r in (ga4_raw or {}).get("daily", []) or []:
      pg = _norm_page(r.get("page_path"))
      if pg in pages_90d and int(r.get("views") or 0) > 0:
          daily.append({"d": r.get("date"), "p": pg, "v": int(r.get("views") or 0)})
  ```

  `page_to_prod` (todas as páginas de produto do catálogo) já existe nessa função.
- `collector/collect.py`:
  - `GA4_JSON = WEB_DATA / "ga4.json"` (linha 38); `WEB_DATA = web/data`.
  - `_write_json(path, obj)` (linha ~287) grava JSON indentado.
  - `run_ga4()` (linha 350): monta `out = {..., **body, "ai": None}` e
    `_write_json(GA4_JSON, out)` (linha ~389). O `body` (de `ga4_analyze.analyze`)
    inclui `daily` — é o que vamos separar.
- `web/inc/roles.php:39-44` — `DATA_FILES` mapeia recurso→papel; `'ga4' => 'gestao'`.
  `api/data.php` só serve `f=` que esteja em `DATA_FILES` **e** que o papel possa ler.
- `web/app-gestao.js`:
  - `renderTrafego()` (linha ~281) faz `fetch('api/data.php?f=ga4')` → `GA4`.
  - `drawTrafego()` (linha ~292): `hasDaily = Array.isArray(d.daily) && d.daily.length > 0`
    (linha ~303) controla se os inputs De/Até aparecem (linha ~334, `${hasDaily ? … : ''}`)
    e o clamp min/max (linhas ~306-315). O handler do botão "Aplicar" seta
    `GA4_RANGE = {de, ate}; drawTrafego();` (linhas ~373-379).
  - `ga4RangeCross(de, ate)` (linha ~209) usa `(GA4||{}).daily` e `LOJA.pedidos`.

## Comandos que você vai usar

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Import Python | `cd collector && uv run python -c "import ga4_api, loja_api, ga4_analyze, collect"` | exit 0 |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Sintaxe PHP | `php -l web/inc/roles.php` | sem erros |
| Coleta GA4 (operador) | `cd collector && uv run collect.py --only-ga4 --no-ai` | escreve ga4.json + ga4_daily.json |
| Inspeção JSON | `jq '.daily\|length' web/data/ga4_daily.json` e `jq 'has("daily")' web/data/ga4.json` | número > 0 ; `false` |

(Se `--only-ga4` não existir como flag, veja `run_ga4`/`argparse` em `collect.py`
para a flag equivalente — o padrão do repo é `--only-loja`/`--only-ads`.)

## Scope

**In scope**: `collector/ga4_api.py`, `collector/loja_api.py`,
`collector/ga4_analyze.py`, `collector/collect.py`, `web/inc/roles.php`,
`web/app-gestao.js`, `plans/README.md`. Verifique também o `.gitignore` /
processo de deploy para o novo `web/data/ga4_daily.json` (Step 5).

**Out of scope**:
- As janelas fixas 7/14/30/60/90 e a geração de IA — **não** mexa (a IA itera
  tuplas fixas; janelas novas não disparam IA — ver comentário em `ga4_api.py:40`).
- A calibração de quadrantes (`PV_HI`… em `ga4_analyze.py`).
- `daily.yml` (Actions) — está pausado por billing (contexto do projeto); a coleta
  real hoje é manual/local.

## Git workflow

- Branch: `advisor/058-calendario-um-ano`
- Commits por unidade lógica; ex.: `feat(ga4): série diária de 1 ano em arquivo próprio` e `feat(gestao): carrega série diária sob demanda no intervalo`.
- Sem push/PR sem o operador.

## Steps

### Step 1: `ga4_api.py` — série diária busca 1 ano

Adicione uma constante e use-a no `collect_all`:

```python
DAILY_LOOKBACK_DAYS = 365   # série diária p/ o intervalo custom (Plano 058); antes: 90
```

e troque `out["daily"] = _daily_pages(_date_range(90))` por
`out["daily"] = _daily_pages(_date_range(DAILY_LOOKBACK_DAYS))`.

**Verify**: `cd collector && uv run python -c "import ga4_api; print(ga4_api.DAILY_LOOKBACK_DAYS)"` → `365`.

### Step 2: `loja_api.py` — pedidos de 1 ano

```python
RECENT_DAYS = 365         # antes 95 — o intervalo custom do Tráfego precisa das vendas antigas (Plano 058)
_ITEMS_KEEP = 6000        # antes 4000 — ~13 pedidos/dia × 365 ≈ 4,9k, com folga
```

**Verify**: `cd collector && uv run python -c "import loja_api; print(loja_api.RECENT_DAYS, loja_api._ITEMS_KEEP)"` → `365 6000`.

### Step 3: `ga4_analyze.py` — série diária cobre páginas de produto do ano todo

A restrição atual usa só as páginas do cross de **90d**; troque por **todas as
páginas de produto** (`page_to_prod`), para o intervalo alcançar o ano inteiro:

```python
# Série diária (Planos 048/058) — base do intervalo custom. Restrita a páginas de
# PRODUTO (todo o catálogo casado), não só ao cross de 90d, p/ cobrir 1 ano de datas.
prod_pages = set(page_to_prod.keys())
daily = []
for r in (ga4_raw or {}).get("daily", []) or []:
    pg = _norm_page(r.get("page_path"))
    if pg in prod_pages and int(r.get("views") or 0) > 0:
        daily.append({"d": r.get("date"), "p": pg, "v": int(r.get("views") or 0)})
```

(Continua "só páginas de produto" — não infla com páginas institucionais; o dado
segue sendo só o que tem `views > 0`.)

**Verify**: `cd collector && uv run python -c "import ga4_analyze"` → exit 0
(sem erro de sintaxe/nome; `pages_90d` não pode mais ser referenciado abaixo).

### Step 4: `collect.py` — gravar a série diária em `ga4_daily.json` separado

1. Ao lado de `GA4_JSON` (linha 38), declare:

   ```python
   GA4_DAILY_JSON = WEB_DATA / "ga4_daily.json"   # série diária p/ o intervalo custom (Plano 058)
   ```

2. Em `run_ga4()`, entre `body = ga4_analyze.analyze(...)` (linha ~381) e a
   montagem do `out`, **retire** a série do corpo do ga4.json e grave-a à parte:

   ```python
   body = ga4_analyze.analyze(ga4_raw, loja_raw or {})
   daily = body.pop("daily", [])   # sai do ga4.json (leve); vai p/ arquivo próprio, sob demanda
   _write_json(GA4_DAILY_JSON, {
       "generated_at": datetime.now(TZ).isoformat(timespec="seconds"),
       "status": "ok", "daily": daily,
   })
   out = {
       "generated_at": datetime.now(TZ).isoformat(timespec="seconds"),
       "status": "ok", "reason": None,
       "account": {"property_id": ga4_raw.get("property_id"), "loja": "coletivoemaus.com"},
       "note": "Tráfego do site (GA4) cruzado com vendas da Loja Integrada, por produto.",
       **body, "ai": None,
   }
   _write_json(GA4_JSON, out)
   ```

   (`body` já não tem `daily` após o `pop`, então o `**body` não o reintroduz.)

**Verify**: `cd collector && uv run python -c "import collect"` → exit 0.

### Step 5: `roles.php` — expor `ga4_daily` (mesmo papel do `ga4`) + deploy

1. Em `web/inc/roles.php`, no `DATA_FILES` (linhas 39-44), adicione a entrada:

   ```php
   'ga4'       => 'gestao',
   'ga4_daily' => 'gestao',   // série diária do Tráfego×Vendas, carregada sob demanda (Plano 058)
   ```

2. Garanta que o novo `web/data/ga4_daily.json` seja publicado como o `ga4.json`:
   rode `git check-ignore web/data/ga4.json` e `git check-ignore web/data/ga4_daily.json`.
   Se o `ga4.json` **não** for ignorado (é rastreado/publicado), o novo também não
   pode ser — ajuste o `.gitignore` para tratá-los igual. Confirme que o script de
   deploy manual (ver `deploy/` e `DEPLOY-AUTH.md`) envia `web/data/*.json`.

**Verify**: `php -l web/inc/roles.php` → sem erros.
`grep -n "ga4_daily" web/inc/roles.php` → 1 linha.
`git check-ignore web/data/ga4.json web/data/ga4_daily.json` → **mesmo** resultado
para os dois (ambos ignorados ou ambos não).

### Step 6: `app-gestao.js` — carregar a série diária sob demanda

O `ga4.json` não traz mais `daily`; carregue `ga4_daily.json` só quando o usuário
usar o intervalo.

1. Adicione um carregador preguiçoso (perto de `renderTrafego`):

   ```js
   async function ensureGa4Daily() {
     if (GA4 && Array.isArray(GA4.daily) && GA4.daily.length) return true;
     try {
       const r = await fetch('api/data.php?f=ga4_daily', { cache: 'no-store' });
       if (!r.ok) return false;
       const j = await r.json();
       if (GA4) GA4.daily = (j && j.daily) || [];
       return !!(GA4 && GA4.daily && GA4.daily.length);
     } catch (_) { return false; }
   }
   ```

2. Em `drawTrafego`, os inputs De/Até devem aparecer **sempre** (não mais
   condicionados a `hasDaily`, que agora começa falso). Troque `hasDaily` que
   gate-ia a UI por uma constante `true` para os inputs, mas **mantenha** o gate
   de dados: a linha `if (GA4_RANGE && hasDaily)` (clamp/cross) vira
   `if (GA4_RANGE && Array.isArray(d.daily) && d.daily.length)`. Ou seja: os
   inputs sempre visíveis; o cross por intervalo só roda com a série carregada.

3. No handler do botão **Aplicar** (linhas ~373-379), carregue a série antes de
   ativar o intervalo:

   ```js
   if (apply) apply.addEventListener('click', async () => {
     const de = $('gtraf-de').value, ate = $('gtraf-ate').value;
     if (!de || !ate) { alert('Escolha as duas datas (de e até).'); return; }
     if (de > ate) { alert('A data inicial não pode ser maior que a final.'); return; }
     apply.textContent = 'Carregando…'; apply.disabled = true;
     const ok = await ensureGa4Daily();
     apply.textContent = 'Aplicar'; apply.disabled = false;
     if (!ok) { alert('Não consegui carregar o histórico diário do tráfego.'); return; }
     GA4_RANGE = { de, ate }; drawTrafego();
   });
   ```

**Verify**: `node --check web/app-gestao.js` → exit 0. Local (mesmo sem GA4
fresco): abrir Tráfego×Vendas mostra os inputs De/Até; clicar "Aplicar" com um
intervalo dispara o fetch de `ga4_daily`. Com a série de 1 ano coletada (Step 7),
escolher um intervalo anterior a 08/04 **não** é mais recortado para 08/04.

### Step 7 (operador): coletar de verdade e conferir

Com as credenciais GA4 + Loja no `collector/.env`:

```bash
cd collector && uv run collect.py --only-ga4 --no-ai   # (puxa a Loja junto; ver run_ga4)
jq 'has("daily")' web/data/ga4.json          # -> false (saiu do arquivo leve)
jq '.daily | length' web/data/ga4_daily.json  # -> milhares (1 ano de pontos)
jq '[.daily[].d] | min, max' web/data/ga4_daily.json  # -> ~1 ano de amplitude
ls -lh web/data/ga4.json web/data/ga4_daily.json      # ga4.json leve; daily é o pesado
```

Depois, no painel: escolher no calendário um intervalo que comece **antes de
08/04** e confirmar que a série cobre — a nota "série cobre a partir de …" só
aparece se você pedir antes do primeiro dia realmente disponível no GA4.

## Test plan

- **Dado**: `ga4_daily.json` com ~1 ano de pontos; `ga4.json` sem `daily` e leve.
- **Front, sem intervalo**: aba abre normal (não baixa o arquivo pesado).
- **Front, com intervalo**: primeiro "Aplicar" baixa `ga4_daily.json` uma vez;
  intervalos seguintes reusam (`GA4.daily` em memória).
- **Regressão**: janelas 7/14/30/60/90 e a seção de categorias seguem iguais (não
  dependem do `daily`).
- **Borda**: intervalo anterior ao que o GA4 tem → clamp para o primeiro dia real
  + a nota (comportamento já existente, agora com teto de ~1 ano).

## Done criteria

- [ ] `import ga4_api, loja_api, ga4_analyze, collect` sem erro
- [ ] `ga4_api.DAILY_LOOKBACK_DAYS == 365`; `loja_api.RECENT_DAYS == 365`; `_ITEMS_KEEP == 6000`
- [ ] `grep -n "pages_90d" collector/ga4_analyze.py` → sem saída (restrição trocada)
- [ ] `run_ga4` grava `ga4_daily.json` e `ga4.json` **sem** `daily`
- [ ] `roles.php` tem `'ga4_daily' => 'gestao'`; `php -l` ok
- [ ] `node --check web/app-gestao.js` exit 0; inputs De/Até sempre visíveis; série carrega sob demanda
- [ ] (operador) coleta real: `ga4_daily.json` com ~1 ano; intervalo antes de 08/04 funciona
- [ ] `git status` só nos arquivos do escopo; `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- Na coleta real, o **GA4 devolver bem menos que 365 dias** de série diária (a
  propriedade pode reter menos): NÃO é bug do código — a série cobre o que o GA4
  tem. Reporte o alcance real (`jq '[.daily[].d]|min'`) e o `daily.length`; o
  operador decide se o teto disponível basta. O front já lida (clamp + nota).
- O `ga4_daily.json` ficar **grande demais** (> ~25 MB): reporte o tamanho antes
  de publicar; pode ser preciso comprimir ou reduzir o lookback. Não force o deploy.
- A 1ª coleta com `RECENT_DAYS=365` **estourar rate limit / demorar demais** na
  Loja: o `enrich_items` é incremental e cacheado, mas a 1ª passada busca o
  detalhe de ~5k pedidos. Se falhar por rede/limite, reporte — não suba
  `_MIN_INTERVAL` por conta própria.
- `pages_90d` ainda for referenciado em `ga4_analyze.py` após o Step 3 (o `analyze`
  quebraria) — corrija ou reporte.

## Maintenance notes

- **Peso**: `ga4.json` volta a ser leve; `ga4_daily.json` é o pesado, mas só quem
  usa o calendário o baixa. Se o `loja.json` (agora com ~1 ano de pedidos) pesar
  demais no carregamento da Gestão, considere um plano futuro para servir os
  pedidos por intervalo (hoje `LOJA.pedidos` é carregado inteiro).
- **Retenção do GA4**: a série cobre até onde o GA4 reteve. Se um dia a marca
  quiser mais que a retenção padrão, é config no GA4 (fora do código).
- Revisor: conferir que o `**body` no `run_ga4` **não** reintroduz `daily` (o
  `pop` tem que vir antes) e que `api/data.php?f=ga4_daily` respeita o papel
  (`gestao`) — nenhum papel novo ganha acesso.
- `_ITEMS_KEEP=6000` engorda o `loja_cache.json` (commitado). Se crescer demais no
  git, avaliar mover o cache para fora do versionamento (fora do escopo aqui).
