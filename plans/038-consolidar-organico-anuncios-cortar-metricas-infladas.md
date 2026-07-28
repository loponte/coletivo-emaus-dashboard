# Plan 038: Consolidar Orgânico + Anúncios numa visão só + cortar métricas infladas

> **📍 Estado 2026-07-07** — Ainda **AUSENTE** no main: Orgânico (`index.php`) e Anúncios
> (`anuncios.php`) seguem em duas páginas; comentários/compartilhamentos ainda coletados e
> `shares` ainda pesa no score de "bombaram" (`collect.py:437`); não há limiar de ~3%. Ao
> consolidar, **respeitar os papéis** (Plano 047, já no main): o papel `social` enxerga só a
> aba Tráfego×Vendas. Sequência: **038 (visão) antes do 045 (dado)**.

> **⚠️ ESCOPO — não confundir com o 045 (esclarecido 2026-07-03).** Este plano (a) junta
> Orgânico+Anúncios numa *visão* e (b) tira métricas infladas *da UI* (impulsionadas/
> comentários/compartilhamentos como card-chave). Ele **NÃO** descontamina o número do
> orgânico: o `reach` de post impulsionado hoje entra somado no orgânico e o 038 não separa
> isso. **Separar orgânico REAL × impulsionado cru × anúncio cru no DADO é o Plano 045**
> (design/spike, "por último"). Os dois são complementares.
>
> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
> Este plano tem **decisões de produto abertas** (marcadas ⚠️ DECISÃO): pare e
> confirme com o operador antes de executar a parte correspondente. As partes de
> **corte de métrica** (Steps 2–4) NÃO dependem da decisão de consolidação (Step 1)
> e podem ser feitas primeiro — entregam valor sozinhas.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat b170921..HEAD -- web/inc/roles.php web/app-shared.js web/index.php web/anuncios.php web/app-organico.js web/app-anuncios.js collector/analyze.py collector/ads_analyze.py`
> Em divergência com os excertos abaixo, trate como STOP.

## Status

- **Priority**: P0 (🔴 — Item 3 do Planejamento Consolidado, reunião 02/07, feedback do Jacob Jun)
- **Effort**: L (corte de métricas é S/M; a consolidação depende do caminho escolhido)
- **Risk**: MED — os cortes de UI são reversíveis e de baixo risco; **redefinir a fórmula
  de engajamento** ou **fundir os dois apps numa página só** são mudanças estruturais
  (mexem em rankings / colidem globais) e ficam gated por decisão do operador.
- **Depends on**: nada em código. Contexto: GA4 já liberado (o Item 3 pressupõe isso).
  Interage com **036** (fix da retenção) e **039** (UX de período unificado no header) —
  não conflita, mas coordene se forem em paralelo.
- **Category**: feature + refactor (UI/nav) + data (collector)
- **Planned at**: commit `b170921`, 2026-07-03

## Why this matters

Do Planejamento Consolidado (Jacob Jun, 02/07), Item 3:

1. **Unificar Orgânico e Anúncios numa VISÃO SÓ** — hoje são duas páginas separadas
   (`index.php` e `anuncios.php`), dois apps (`app-organico.js` e `app-anuncios.js`),
   dois JSONs (`data/dashboard.json` e `data/ads.json`). O usuário quer olhar performance
   num lugar só.
2. **Cortar métricas infladas** como métrica-chave: **postagens impulsionadas**,
   **comentários** e **compartilhamentos** (Jacob: números que enganam / são fáceis de
   inflar e não representam intenção real).
3. **Manter só** as métricas que importam: **taxa de curtidas**, **taxa de salvamentos**
   e **retenção de vídeo**.
4. **Cortar abas obsoletas** — ex.: **segmentação manual de público** (a IA da Meta já
   segmenta melhor do que a gente à mão).
5. Parâmetro **~3% de engajamento** citado como referência — **NÃO CONFIRMADO** (veio do
   resumo do Gemini atribuído ao Jacob). O código hoje usa **2%** como corte factual
   (`analyze.py:67,69`). Este plano trata o 3% como **a-confirmar**, nunca como fato.

## Current state (excertos que VOCÊ deve reconferir)

### Duas páginas independentes, mesmo shell

Ambas herdam o mesmo shell de `app-shared.js` (sidebar/topbar/drawer/tema), mas cada uma
carrega o seu próprio app no fim:

- `web/index.php:349-350` → `app-shared.js` + `app-organico.js` (lê `api/data.php?f=dashboard`).
- `web/anuncios.php:148-149` → `app-shared.js` + `app-anuncios.js` (lê `api/data.php?f=ads`).

O **menu entre páginas** é server-driven por papel:

- `web/inc/roles.php` → `PAGE_META` define `organico => ['index.php','Orgânico','gauge']`
  e `anuncios => ['anuncios.php','Anúncios','megaphone']`; `ACCESS['organico']` e
  `ACCESS['anuncios']` = `['admin','analitico']`. `nav_script($me)` injeta `window.__NAV`.
- `web/app-shared.js:18-24` tem o fallback estático `PAGES` (Orgânico/Anúncios/Loja/Ficha)
  e `buildTopNav(active)` (linhas 116-132) pinta os links a partir de `window.__NAV || PAGES`.

### ⚠️ Os dois apps NÃO coexistem numa página só sem refactor

`app-organico.js` e `app-anuncios.js` **colidem em globais** — carregar os dois `<script>`
no mesmo documento quebra:

- `function boot()` — definido em `app-organico.js:24` **e** `app-anuncios.js:33`; e **ambos
  chamam `boot()`** no fim do arquivo (`app-organico.js:535`, `app-anuncios.js:670`).
- `function renderKPIs(...)` — `app-organico.js:315` **e** `app-anuncios.js:227`.
- `window.__rerender` — setado nos dois boots (`app-organico.js:30`, `app-anuncios.js:38`).

→ **Uma "página combinada" que só faz `<script src="app-organico.js">` + `<script
src="app-anuncios.js">` NÃO funciona.** Fundir de verdade exige *namespacing* dos dois
apps (renomear `boot`/`renderKPIs`/`render`/`__rerender` etc.), que é refactor grande.
Isso decide o caminho de menor risco (Step 1).

### De onde saem as métricas (dado × UI)

**Orgânico (`collector/analyze.py`):**

- `_eng(media)` (linhas 36-42) = `total_interactions` **ou** soma de `likes+comments+saved+shares`.
  É a métrica de engajamento usada em **tudo**: `eng_rate`, `top_engagement`, `low_performers`,
  `heatmap` (avg_eng). **Mexer aqui rippla em todos os rankings.**
- `_media_card` emite por-post `likes/comments/saved/shares` (linhas 93-96).
- `_aggregate` (linhas 134-146) soma `reach`/`eng` e deriva `eng_rate` — **NÃO** soma
  `likes` nem `saved` (então **taxa de curtidas** e **taxa de salvamentos** agregadas
  ainda NÃO existem — precisam ser criadas).
- `_hypothesis` (linhas 58-75) usa `shares/reach > 0.02` e `saved/reach > 0.02` (o "2%").
- No front (`app-organico.js`), os KPIs de topo (`renderKPIs`, linhas 315-336) são:
  **Publicações · Alcance somado · Views · Taxa de engajamento**. Ou seja, comentários e
  compartilhamentos **já não são cards-chave** no Orgânico hoje — entram só embutidos no
  `eng_rate` e no `postCard` ("interações"). A benchmark de engajamento (`eng-bench`,
  `app-organico.js:359` / `index.php:187`) mostra a **média da conta**, não um 3% fixo.

**Anúncios (`collector/ads_analyze.py` + `app-anuncios.js`):**

- Segmentação de público = seção 5 "Público-alvo" (`sec-ads-audience`). Scaffold em
  `app-anuncios.js:119-127`, render em `renderAudience` (linhas 394-412), item de menu em
  `ADS_NAV` (`app-anuncios.js:12`). O dado vem de `ads_analyze.analyze` → `audiencia`
  (idade/gênero/posicionamento), montado em `ads_analyze.py:191-204` e devolvido na linha 243.
- Comentários/compartilhamentos **não são KPI** em Anúncios; aparecem só como **texto
  descritivo** no subtítulo da seção 6 "Orgânico → Anúncio" (`app-anuncios.js:132`:
  "…propagação (compart.), intenção (salvos)…"). O score/motivo dos candidatos vem de
  `ADS.candidatos_anuncio`, montado **fora** destes dois arquivos (provável `llm.py`/
  `ads_api.py` — o Step 4 investiga antes de mexer).
- **Retenção de vídeo (MANTER)** = seção 4 (`sec-ads-video`, `renderVideo` linhas 350-391);
  dado em `ads_analyze._video`/`video_overview` (linhas 154-177, 226-231). Já é first-class.

**"Postagens impulsionadas":** o termo **não aparece** em `analyze.py`, `ads_analyze.py`,
`app-organico.js` nem `app-anuncios.js` (lidos por inteiro). Pode (a) não existir no código
— ser algo que o Jacob viu na própria Meta — ou (b) morar num arquivo não lido. O Step 4
faz o spike antes de qualquer corte. **Não invente onde está.**

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-organico.js web/app-anuncios.js web/app-shared.js` | exit 0 |
| Sintaxe PHP | `php -l web/index.php web/anuncios.php web/inc/roles.php` (+ nova página se criar) | "No syntax errors" |
| Sintaxe Py | `cd collector && uv run python -c "import analyze, ads_analyze"` | exit 0 |
| Ver overview atual (org) | `jq '.analysis.windows["30d"].overview' web/data/dashboard.json` | posts/reach/views/engagement/eng_rate |
| Ver 1 card de post (org) | `jq '.analysis.windows["30d"].top_engagement[0]' web/data/dashboard.json` | tem likes/comments/saved/shares |
| Ver audiência (ads) | `jq '.audiencia' web/data/ads.json` | age/gender/placement (a seção a cortar) |
| Achar "impulsionadas" | `grep -rin "impulsion\|boost\|boosted" collector web \| grep -v node_modules` | localizar ou confirmar ausência |
| Regerar dado (org) | `cd collector && uv run collect.py --only-organico --no-ai` | reescreve `web/data/dashboard.json` |
| Regerar dado (ads) | `cd collector && uv run collect.py --only-ads --no-ai` | reescreve `web/data/ads.json` |
| Servir front local | `php -S localhost:8100 -t web` (com `.painel-config.php` de dev) | sobe em :8100 |

> Nota: confira os nomes exatos dos flags do `collect.py` (`--only-organico` vs
> `--only-ig`) antes de rodar; se divergir, use `uv run collect.py --help`.

## Scope

**In scope:**
- **Corte de métricas infladas** (Steps 2–4): adicionar **taxa de curtidas** e **taxa de
  salvamentos** como métricas-chave no Orgânico; de-enfatizar comentários/compartilhamentos;
  localizar e remover "postagens impulsionadas" como métrica-chave.
- **Cortar a aba de segmentação manual de público** nos Anúncios (seção 5) — Step 3.
- **Consolidação Orgânico+Anúncios** (Step 1 + Step 5), **no caminho de menor risco
  confirmado pelo operador**.
- `plans/README.md` — status.

**Out of scope:**
- **Redesenhar a fórmula de engajamento** (`_eng`) sem OK do operador — muda todos os
  rankings. Por padrão este plano **mantém** `_eng` e **adiciona** taxa de curtidas/salvos
  ao lado (não substitui). Trocar a fórmula é ⚠️ DECISÃO separada (Step 2).
- Fixar **3%** como benchmark — só entra como parâmetro **nomeado e rotulado
  "a-confirmar"**, nunca hardcoded como verdade.
- Mexer na Loja/Gestão, Ficha, Studio, Admin, auth, coleta/Actions.
- Fundir os JSONs no collector (`dashboard.json` + `ads.json` num só) — não é preciso para
  nenhum dos caminhos; fica como evolução futura.

## Git workflow

- Branch: `advisor/038-consolidar-organico-anuncios`
- Commits pequenos e temáticos: `feat(organico): taxa de curtidas/salvamentos`,
  `chore(ads): ocultar segmentação manual`, `feat(nav): agrupar Performance`, etc.
- **Sem push/PR sem o operador.**

## Steps

### Step 1 — ⚠️ DECISÃO: caminho de consolidação (spike + STOP)

Com base na colisão de globais documentada em *Current state* (os dois apps definem
`boot()`/`renderKPIs()` e ambos auto-chamam `boot()`), apresente ao operador **dois
caminhos** e **pare** para ele escolher:

- **Caminho B — agrupar no menu (RECOMENDADO, menor risco).** Mantém `index.php` e
  `anuncios.php` como estão (dois apps intactos), mas o **menu** os apresenta como **uma
  área "Performance"**: um agrupamento/rótulo único em `roles.php`/`app-shared.js` +
  um **atalho cruzado** no topbar de cada página ("ver Anúncios" / "ver Orgânico").
  Zero refactor de JS, zero colisão. Entrega "um lugar só" no modelo mental do usuário.
- **Caminho A — página combinada de verdade (maior esforço/risco).** Uma nova
  `web/performance.php` que renderiza as seções do Orgânico **e** dos Anúncios sob um
  nav único. Exige **namespacing** dos dois apps: renomear `boot`/`renderKPIs`/`render`/
  `__rerender` e garantir que os `id`s de canvas/seção não colidam. É refactor grande e
  deve ser re-escopado (provavelmente um plano próprio).

**Recomendação do plano:** ir de **Caminho B** agora (baixo risco, reversível) e deixar o
Caminho A como evolução, a menos que o operador exija a página única.

**Verify:** a decisão fica registrada (no PR e na atualização do README). Nenhum código de
consolidação começa antes do OK.

**STOP:** não implemente a consolidação (Step 5) sem o operador escolher A ou B. Os Steps
2–4 (cortes de métrica) **podem** prosseguir independentemente.

### Step 2 — Orgânico: taxa de curtidas + taxa de salvamentos; de-enfatizar comentários/compart.

**2a. Collector (`collector/analyze.py`) — adicionar as taxas agregadas.**
Em `_aggregate` (linhas 134-146), some também `likes` e `saved` e derive as taxas sobre o
alcance (mesma base que o `eng_rate` já usa):

```python
likes = sum(int(m.get("insights", {}).get("likes", 0) or 0) for m in media)
saved = sum(int(m.get("insights", {}).get("saved", 0) or 0) for m in media)
# ... no dict de retorno, ao lado de eng_rate:
"like_rate":  round(likes / reach * 100, 2) if reach else 0.0,
"saved_rate": round(saved / reach * 100, 2) if reach else 0.0,
```

(Reuse os helpers existentes se preferir; a base é `reach`, como no `eng_rate`.) Deixe
`comments`/`shares` **como estão** no `_media_card` — são dado, não métrica-chave; não
apague o dado. **NÃO** altere `_eng` (fórmula de engajamento) neste passo.

**2b. Front (`app-organico.js`) — surfacear as taxas como KPI.**
Em `renderKPIs(win)` (linhas 315-336), troque/complemente os cards para destacar as
métricas que ficam. Sugestão (mantém a grade `grid-cols-2 xl:grid-cols-4`):
- manter **Publicações**, **Alcance somado**, **Views**;
- **substituir ou acompanhar** "Taxa de engajamento" por **Taxa de curtidas**
  (`o.like_rate + '%'`) e **Taxa de salvamentos** (`o.saved_rate + '%'`).

⚠️ DECISÃO (pergunte ao operador, não adivinhe): "Taxa de curtidas + Taxa de salvamentos
**substituem** a Taxa de engajamento nos cards, ou aparecem **ao lado** dela?" Por padrão,
**acrescente** (não remova o `eng_rate`, que alimenta a benchmark e os rankings).

**2c. Fórmula de engajamento (⚠️ DECISÃO — só com OK explícito).**
Se o operador quiser que comentários/compartilhamentos **saiam do cálculo** de engajamento
(não só dos cards), aí sim edite `_eng` (`analyze.py:36-42`). **Avise que isso reordena
`top_engagement`, `low_performers` e o heatmap.** Sem OK, não toque em `_eng`.

**Verify:**
- `cd collector && uv run python -c "import analyze"` ok; rode o collect e
  `jq '.analysis.windows["30d"].overview | {eng_rate, like_rate, saved_rate}' web/data/dashboard.json`
  mostra as três taxas coerentes (like_rate + comentários/saves ≲ eng_rate).
- `node --check web/app-organico.js` ok; servindo local, a seção "Visão geral" mostra os
  cards de **Taxa de curtidas** e **Taxa de salvamentos** com valores.

**STOP:** se for necessário mexer em `_eng` e o operador não decidiu → pare.

### Step 3 — Anúncios: cortar a aba de segmentação manual de público

Confirme com o operador que "**segmentação manual de público**" = a **seção 5 "Público-alvo"**
dos Anúncios (idade/gênero/posicionamento). Sendo, **oculte a seção** (mudança de UI,
reversível):

- Remova a entrada de `ADS_NAV` (`app-anuncios.js:12`, `['sec-ads-audience', ...]`).
- Remova o bloco `<section id="sec-ads-audience">…` do `scaffold()` (`app-anuncios.js:119-127`).
- Remova a chamada `renderAudience()` do `render()` (linha ~217) e a função
  `renderAudience` (linhas 394-412) — ou deixe a função morta e só pare de chamá-la
  (mais conservador). Ajuste o `setupSpy` se o id sumir (usa `ADS_NAV`).

O **dado** `audiencia` no collector (`ads_analyze.py:191-204,243`) pode **ficar** (inócuo)
ou ser removido numa faxina. Cortar só a UI é o mínimo seguro; remover o dado é opcional e
deve ser dito no PR.

**Verify:** `node --check web/app-anuncios.js` ok; servindo local, a página Anúncios **não**
mostra mais a seção Público-alvo e o menu lateral não tem o item; nada quebra no scroll-spy.

**STOP:** se o operador disser que "segmentação manual" é outra coisa (ex.: uma tela de
targeting no modal de criar anúncio), **não** corte a seção 5 — reporte e reconfirme.

### Step 4 — Localizar "postagens impulsionadas" e removê-la como métrica-chave

1. Rode `grep -rin "impulsion\|boost\|boosted" collector web | grep -v node_modules`.
2. **Se encontrar** um lugar onde "postagens impulsionadas" é exibida como **métrica-chave**
   (card/KPI/linha destacada): remova-a da UI (e, se for um número derivado só pra isso,
   pare de computá-lo). Cite o `file:line` no PR.
3. **Se NÃO encontrar** (provável): registre no PR/README que o termo **não existe no
   código** — é métrica da própria Meta que o Jacob mencionou; nada a cortar aqui. Não
   crie nada.
4. Enquanto isso, reavalie o **texto** do subtítulo da seção "Orgânico → Anúncio"
   (`app-anuncios.js:132`) que cita "propagação (compart.)". ⚠️ DECISÃO: se o operador quer
   tirar compartilhamento como sinal-chave, reescreva a copy (e, se o `score` de
   `candidatos_anuncio` pesa `shares`, isso vive **fora** destes arquivos — localize via
   grep `candidatos_anuncio` antes de mexer, e reporte antes de alterar peso de ranking).

**Verify:** `grep` roda; a decisão (achou/não achou) está documentada; se cortou algo,
`node --check`/`php -l`/`import` do arquivo tocado passam.

**STOP:** se "impulsionadas" morar num arquivo de coleta/IA não listado no escopo (ex.:
`llm.py`, `ads_api.py`) e mexer nele alterar rankings/prompt → reporte antes.

### Step 5 — Implementar a consolidação escolhida (só após Step 1)

**Se Caminho B (recomendado):**
- Em `web/inc/roles.php`, mantenha `organico`/`anuncios` em `PAGE_META`/`ACCESS`, mas
  apresente-os como grupo "Performance" — a forma mais simples e reversível: manter dois
  links, porém rotular/ordenar juntos, **ou** adicionar um subtítulo de grupo no menu.
  Espelhe o fallback em `app-shared.js:18-24` (`PAGES`) para não divergir do `window.__NAV`.
- Adicione um **atalho cruzado** no topbar de cada página (perto do seletor de período):
  no Orgânico, um link "Anúncios" → `anuncios.php`; no Anúncios, "Orgânico" → `index.php`.
  Reuse as classes de botão do shell (`glass rounded-xl …`, como o `#theme-toggle`).
- Não crie página nova nem toque nos apps além do atalho.

**Se Caminho A (só com OK explícito):**
- Trate como **re-escopo**: crie `web/performance.php`, faça o namespacing dos dois apps
  (renomear `boot`/`renderKPIs`/`render`/`__rerender`, prefixar helpers colidentes),
  garanta ids de canvas/seção únicos, e um nav único combinando `NAV` + `ADS_NAV`.
  **Não** faça isso "no susto" dentro deste plano sem o operador dimensionar o esforço.

**Verify (B):** `php -l web/index.php web/anuncios.php web/inc/roles.php` ok; servindo
local logado, o menu mostra Orgânico e Anúncios agrupados como "Performance" e o atalho do
topbar pula de uma pra outra mantendo a sessão. `node --check` nos JS tocados ok.

**STOP:** qualquer sinal de que o Caminho A foi iniciado sem OK, ou colisão de global ao
juntar os apps → pare e reporte.

### Step 6 — Atualizar `plans/README.md`

Marque o Plano 038 com o estado real (o que foi cortado, o caminho de consolidação
escolhido, e o que ficou como ⚠️ DECISÃO pendente). Ajuste a linha da tabela e o mapa do
Planejamento Consolidado (Item 3) se necessário.

**Verify:** `git diff plans/README.md` reflete o status; `git status` sem arquivos fora do
escopo do plano.

## Test plan

Sem suíte formal. Verificação no estilo do projeto:

- **Sintaxe:** `node --check` (JS), `php -l` (PHP), `uv run python -c "import analyze,
  ads_analyze"` (Py) — todos exit 0.
- **Dado (org):** após `collect --only-organico --no-ai`,
  `jq '.analysis.windows["30d"].overview' web/data/dashboard.json` traz `like_rate` e
  `saved_rate`; sanidade: `like_rate` + salvos/comentários ~≤ `eng_rate` (curtidas são a
  maior parte do engajamento).
- **UI (org):** servindo `php -S localhost:8100 -t web`, a Visão geral mostra Taxa de
  curtidas e Taxa de salvamentos; a Retenção de vídeo (seção 6) continua intacta.
- **UI (ads):** a seção Público-alvo sumiu do corpo e do menu; scroll-spy e demais seções
  seguem funcionando.
- **Consolidação (B):** menu agrupa Orgânico/Anúncios; atalho do topbar navega entre elas
  sem perder login.
- **Regressão:** troca de tema (claro/escuro) e os seletores de período (7/30/90 no
  Orgânico; 7/14/30/60/90 nos Anúncios) continuam operando.

## Done criteria

- [ ] `node --check web/app-organico.js web/app-anuncios.js web/app-shared.js` ok
- [ ] `php -l web/index.php web/anuncios.php web/inc/roles.php` ok (+ nova página se criada)
- [ ] `cd collector && uv run python -c "import analyze, ads_analyze"` ok
- [ ] Orgânico expõe **Taxa de curtidas** e **Taxa de salvamentos** como métricas-chave
      (dado em `analyze.py`, cards em `app-organico.js`); **Retenção de vídeo mantida**
- [ ] Comentários/compartilhamentos **de-enfatizados** (não são mais métrica-chave);
      fórmula `_eng` só alterada se o operador aprovou (Step 2c)
- [ ] Aba de **segmentação manual de público** (seção 5 dos Anúncios) cortada da UI
- [ ] "Postagens impulsionadas" localizada **ou** confirmada ausente — decisão documentada
- [ ] Consolidação implementada no caminho **escolhido pelo operador** (B por padrão)
- [ ] ~3% de engajamento **não** aparece hardcoded como fato; se usado, é parâmetro
      nomeado e rotulado "a-confirmar (Jacob)"
- [ ] `plans/README.md` atualizado; `git status` sem arquivos fora do escopo

## STOP conditions

- **Drift** nos excertos (`git diff b170921..HEAD` nos arquivos do Drift check) — pare.
- **Step 1 não decidido:** não implemente a consolidação (Step 5) sem A/B do operador.
- **Fórmula de engajamento:** não edite `_eng` sem OK explícito (reordena rankings).
- **"Segmentação manual" ambígua:** se não for a seção 5 dos Anúncios, não corte — reconfirme.
- **"Impulsionadas" fora do escopo:** se morar em `llm.py`/`ads_api.py`/coleta e o corte
  mexer em ranking/prompt → reporte antes.
- **Caminho A iniciado sem dimensionamento:** namespacing dos dois apps é refactor grande;
  não comece sem o operador aprovar o re-escopo.
- Verificação falha 2× após conserto → pare e reporte.

## Maintenance notes

- **Origem de verdade do menu** é `web/inc/roles.php` (`PAGE_META`/`ACCESS`), com fallback
  espelhado em `app-shared.js:18-24` (`PAGES`). Mudou um, cheque o outro para não divergir
  do `window.__NAV` injetado por `nav_script`.
- **Colisão de globais** é a razão de os dois apps não coexistirem numa página: se um dia
  o Caminho A for feito, o padrão é *namespacing* (`OrgApp.*` / `AdsApp.*`) ou módulos ES.
- **`_eng` é a espinha dorsal** dos rankings do Orgânico (top/low/heatmap). Qualquer
  redefinição precisa de re-verificação visual dos rankings, não só de sintaxe.
- **Parâmetro ~3%**: enquanto não confirmado com o Jacob, o benchmark exibido segue a
  **média da conta** (comportamento atual, `app-organico.js:359`). O código factual usa
  **2%** em `_hypothesis` — se o operador confirmar 3%, unifique num constante nomeada e
  documente a fonte.
- Revisor: confira que (a) nenhum dado foi apagado do collector sem necessidade (comentários
  /compartilhamentos podem ficar como dado), (b) a Retenção de vídeo permaneceu intacta nos
  dois lados, e (c) o 3% não virou número mágico no código.
