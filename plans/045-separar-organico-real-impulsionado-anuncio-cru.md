# Plan 045: Separar métricas na coleta — orgânico REAL × impulsionado cru × anúncio cru

> **📍 Estado 2026-07-07** — Confirmado AUSENTE no código: `ig_api.py:301-302` coleta
> `reach,views,likes,comments,saved,shares,total_interactions` **sem breakdown organic/paid**;
> `analyze.py` consome o `reach` total sem separar fonte. O spike do Step 1 (como a Meta separa
> pago × orgânico) **ainda não foi feito** — este plano segue como design/spike. Fazer depois do 038.

> **Atualização 2026-07-03 (operador → curador):** o operador reforçou que **ESTA
> separação é importante** — ter dado REAL de cada fonte (orgânico real · impulsionado
> cru · anúncio cru), separado E podendo ser somado, é necessidade central para o
> gerenciador de ads decidir "o que dá pra jogar como anúncio ou não". Então: **valor
> ALTO** (não é descartável). A "sequência" segue a mesma — depois do 038 (evita retrabalho
> na UI) e começando pelo spike de API — mas **não é 'por último por ser sem importância'**,
> e sim **'fazer direito depois da base'**. Prioridade de valor subiu de 🟢 para 🟠.
> **NÃO é o Plano 038.** O 038 (a) junta Orgânico+Anúncios numa *visão* e (b) tira métricas
> infladas *da UI*. Este 045 é outra coisa: uma correção **no nível do dado/coleta** para o
> número de orgânico deixar de estar contaminado por alcance pago. Fazer **depois** de 038.
>
> **Executor instructions**: este é um plano de **DESIGN/SPIKE** — tem uma pergunta de API
> em aberto (Step 1). Faça o spike, confirme o caminho com o operador, e só então implemente.
> Não invente como a Meta separa pago × orgânico; descubra e cite.

## Status

- **Priority**: 🟠 ALTA de valor (operador 2026-07-03: dado real por fonte é central), mas **sequenciada após 038 + base** e iniciada por spike de API
- **Effort**: L (spike + mudança de coleta + agregação + UI) — o spike pode reclassificar
- **Risk**: MED/ALTO — mexer na base do `reach`/engajamento **reordena todos os rankings**
  do Orgânico (top/low/heatmap, como o 038 alerta sobre `_eng`). Reversível, mas exige
  re-verificação visual, não só sintaxe.
- **Depends on**: **038** idealmente feito antes (evita retrabalho na mesma UI). Usa o que o
  **ads_analyze.py**/**ads_api.py** já coletam (dado de anúncio) como possível chave de join.
- **Category**: data (collector) + analytics + UI
- **Planned at**: commit `9abb43e`, 2026-07-03

## Why this matters

Pedido do operador (2026-07-03): "as análises estão puxando também os vídeos e carrosséis
**impulsionados** e os **anúncios**, então não estamos conseguindo ter uma métrica do
**orgânico real**." Ele quer:

1. **Orgânico REAL** — só o alcance/engajamento que veio de graça, sem a parte paga.
2. **Impulsionado CRU** — o post impulsionado medido à parte, com seus números brutos.
3. **Anúncio CRU** — o anúncio medido à parte, bruto.
4. **Tudo separado** — três baldes, não um caldeirão.

### O problema, confirmado no código (2026-07-03)

O coletor pede, por mídia, `reach,likes,comments,saved,shares,total_interactions,views`
(`ig_api.py:308` `_FEED_METRICS`) **sem nenhum campo de promoção/boost**. O `reach` que a
Graph API devolve para um post **impulsionado inclui o alcance PAGO**. O `analyze.py`
consome esse `reach` direto (`_reach` linha 45; somado em `_aggregate` linha 138, `_by_format`,
`_daily_series`) e deriva `eng_rate` sobre ele — **sem distinguir orgânico de pago**. Resultado:
um Reels impulsionado infla o "orgânico". Não existe hoje nenhuma marca de impulsionado no
coletor (`grep boost|impulsion|promoted|pago` em todos os `.py` → nada).

Por isso o **038 não resolve isto**: o 038 tira "impulsionadas" *da tela* e admite que "o
termo não aparece no código". O número continua contaminado por baixo.

## Step 1 — ⚠️ SPIKE: como a Meta separa pago × orgânico (pergunta em aberto)

**Descobrir e documentar** o mecanismo antes de escrever qualquer agregação. Candidatos a
investigar (não assumir qual funciona — testar com a conta real `coletivo_emaus`):

- **Breakdown de insights por mídia.** A Graph API expõe, em alguns `metric`, o parâmetro
  `breakdown` / `metric_type=total_value` que pode separar contribuição orgânica vs paga de
  um post impulsionado (ex.: `reach` com breakdown por origem). Verificar quais métricas
  aceitam esse breakdown para mídia de FEED/Reels.
- **Flag de "este post está/esteve impulsionado".** Campos como `boost_eligibility_info`,
  `boost_ads_list`, ou o cruzamento com o objeto promovido do lado de Ads. Descobrir como
  marcar UMA mídia como "impulsionada" de forma confiável.
- **Join pelo lado de Anúncios (já coletado).** `ads_api.py`/`ads_analyze.py` já puxam
  campanhas/conjuntos/anúncios com o objeto promovido (`effective_object_story_id` ou
  equivalente). Isso pode mapear um anúncio de volta à mídia orgânica impulsionada e dar o
  **gasto/alcance pago** a subtrair. Investigar se o dado atual já traz esse elo.

**Entregável do spike:** um documento curto (pode ser no PR) respondendo: (a) como marcar
uma mídia como orgânica-pura vs impulsionada; (b) como obter, para a impulsionada, o split
alcance-pago vs alcance-orgânico (ou, se a API não der o split, qual a melhor aproximação);
(c) se dá pra fazer só com a Graph API do IG ou precisa da Marketing API/Ads.

**STOP:** se o spike concluir que a API **não** separa pago × orgânico por post, pare e
apresente as aproximações possíveis (ex.: tratar todo post impulsionado como "não-orgânico
puro" e reportá-lo só no balde impulsionado) antes de implementar.

## Step 2 — Coleta: marcar cada mídia e capturar o split (após Step 1)

- Em `ig_api.py`: adicionar aos campos/insights o que o Step 1 achou (flag de boost e/ou o
  breakdown pago×orgânico). Manter os brutos — **nunca apagar dado**.
- Em cada mídia coletada, gravar algo como `origem: "organico" | "impulsionado"` e, quando
  impulsionado, `reach_pago` / `reach_organico` (ou a aproximação escolhida).

## Step 3 — Agregação: três baldes em `analyze.py`

- **Orgânico real:** `_aggregate`/`_by_format`/`_daily_series` passam a somar **só** o
  alcance/engajamento **orgânico** (excluir a parte paga dos impulsionados; excluir posts que
  são puramente anúncio). É aqui que os rankings mudam — re-verificar `top_engagement`,
  `low_performers`, heatmap.
- **Impulsionado cru:** um bloco novo com os posts impulsionados e seus números **brutos**
  (o total, incluindo pago) — pra ter a métrica crua do que foi impulsionado.
- **Anúncio cru:** já vem de `ads_analyze.py`; garantir que fica **fora** do balde orgânico e
  exposto separado (o 038 pode ter consolidado a *visão*, mas o **dado** segue distinto).
- Preservar retrocompatibilidade do JSON o quanto der; se mudar chave, atualizar o front.

## Step 4 — UI: mostrar os três separados (compõe com 038/039)

- No Orgânico, o KPI de alcance/engajamento passa a ser o **orgânico real**; um rótulo/toggle
  mostra o **impulsionado cru** ao lado (sem misturar). Anúncio cru segue na sua área.
- Coordenar com **038** (se ele consolidou Orgânico+Anúncios numa visão) e **039** (período no
  header) pra não brigar por layout.

## Step 5 — `plans/README.md`
- Atualizar status; registrar a decisão do spike (como a separação foi obtida) e o que ficou
  como aproximação, se a API não deu o split exato.

## Done criteria (proposta)
- [ ] Spike documentado: como marcar impulsionado e como separar pago × orgânico por post
- [ ] Coleta grava `origem` por mídia + o split (ou a aproximação aprovada); brutos preservados
- [ ] `analyze.py` produz **3 baldes**: orgânico real, impulsionado cru, anúncio cru
- [ ] Rankings do Orgânico re-verificados visualmente (mudam ao tirar o pago)
- [ ] UI mostra orgânico real sem misturar impulsionado/anúncio (compõe com 038/039)
- [ ] `plans/README.md` atualizado com a decisão do spike

## STOP conditions
- API não separa pago × orgânico por post → pare e apresente aproximações antes de implementar.
- Mudança na base do `reach`/`_eng` sem o operador ciente de que **reordena todos os rankings**
  → pare (mesma trava do 038 sobre `_eng`).
- Colisão com 038/039 em andamento → coordene antes de mexer na mesma UI.

## Notas
- **Não confundir com 038.** 038 = consolidar *visão* + limpar *vanity da tela*. 045 =
  descontaminar o *número* de orgânico e separar os três baldes no *dado*. São complementares.
- Todo dado bruto (comentários, compartilhamentos, alcance total dos impulsionados) **fica** —
  a separação é sobre **de onde** cada número entra na conta, não sobre apagar métrica.
