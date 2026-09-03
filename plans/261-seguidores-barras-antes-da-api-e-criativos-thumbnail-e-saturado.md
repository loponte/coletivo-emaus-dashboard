# 261 — Orgânico: barras do gráfico de seguidores antes de 19/07; Anúncios: thumbnails que sumiram e "Saturados" sempre vazio

## Pedido do operador (03/09/2026, com prints)

> em tráfego → orgânico, em evolução de seguidores, as barrinhas não estão aparecendo
> [circulou o trecho 17/06 → 17/07, onde só a linha existe]
>
> em anúncios tá bugada as imagens [todos os cards de criativo com o ícone image-off]
> não tem os saturados ["Nenhum criativo saturado no período. 👏"]

Executar com Codex; este arquivo é a especificação. Base: `origin/main` = `d4fdee8`.

## Recon (fatos lidos em 03/09)

### Seguidores — `web/app-organico.js:189-215`

- Linha (verde) = `gr.series` (medição própria de `followers`, desde 2026-06-17, com dias
  sem coleta interpolados). Barras (azul) = `gr.daily_net` = "Novos follows/dia (bruto)",
  que vem da métrica `follower_count` da Meta e só existe em
  `data/history/follows_gain.jsonl` **a partir de 2026-07-19** (a API devolve 30 dias
  para trás e a coleta desse dado começou em agosto). Antes de 19/07 **não há bruto e não
  há como obtê-lo** — a Meta não devolve mais.
- O que EXISTE para esses dias: a própria série medida. `followers[i] - followers[i-1]` é
  o **saldo líquido/dia** (pode ser negativo). É o mesmo dado do KPI "Crescimento (30d
  medidos)".

### Thumbnails — `collector/ads_api.py:173-203` (`_creatives()`)

- `GET act_{id}/ads?fields=id,name,creative{thumbnail_url,image_url,video_id}&limit=200`.
  Tolerante: erro → `{}` e todo card cai no placeholder.
- **Log do `coleta-diaria.yml` de hoje (run 33761922697), 5 vezes (uma por janela):**
  `[ads] criativos indisponíveis: Please reduce the amount of data you're asking for,
  then retry your request`. O `ads.json` publicado tem **0 thumbnails em todas as 5
  janelas** (47/54/66/129/189 criativos). A coleta local de 24/08 tinha thumbnails —
  a conta cresceu e o `limit=200` com `creative{}` aninhado passou do teto da Meta.
- `_creatives()` é cacheada por processo (`_POR_RUN`, plano 243) e só sucesso entra no
  cache — `collector/test_ads_cache_por_run.py` cobre isso e é o lugar do teste novo
  (**NÃO crie arquivo `test_*.py` novo**: `testes.yml:62` trava a contagem em 20 e o PR
  #114, aberto, já a sobe para 21 — arquivo novo aqui daria conflito).

### Saturados — `collector/ads_analyze.py:129` e `web/app-anuncios.js:281,350-360`

- `saturado = freq >= 3.5 and (roas is None or roas < avg_roas)`. Nos dados de hoje a
  maior frequência em 30d é **2,96**; em 90d, 8 criativos passam de 2,5 (5 deles com
  ROAS nulo e freq 3,5-6,8). Resultado: a seção "Saturados — candidatos a pausar/renovar"
  está vazia em toda janela curta.
- O front já pinta a frequência em **âmbar a partir de 2,5** (`_freqCol`) e vermelho a
  partir de 3,5. Os dois limiares divergem: a tela diz "atenção" e o collector diz "nada".
- `renderCreatives()` (linhas 344-360): `satList = arr.filter(a => a.saturado).slice(0,6)`;
  vazio → mensagem com 👏.

## Mudanças

### A. `web/app-organico.js` — segundo conjunto de barras (saldo medido) onde não há bruto

No `mkChart('chart-growth', …)`:

1. Calcule `primeiroBruto` = menor `date` em `gr.daily_net` (ou `null` se vazio).
2. Novo dataset **antes** do bruto na lista (para a legenda ler "medido → bruto"):
   `{ type:'bar', label:'Saldo medido/dia (antes da API)', yAxisID:'y1', order:2,
   borderRadius:3, backgroundColor: barFill('rgba(148,163,184,0.45)'), data: pts.map((p,i)
   => (i>0 && (!primeiroBruto || p.date < primeiroBruto)) ? p.followers - pts[i-1].followers
   : null) }`.
3. O dataset do bruto continua igual (já vem `null` onde não há dado).
4. Comentário de 3 linhas acima: "Plano 260/261: antes de 19/07 a Meta não tem
   `follower_count` (30 dias para trás); mostramos o saldo medido/dia da nossa própria
   série, em cinza, para o gráfico não nascer vazio à esquerda. Não é o mesmo número
   (bruto ≠ líquido) — por isso é outro dataset e outra cor."

### B. `collector/ads_api.py` — `_creatives()` com `limit` menor e retry

1. Extraia a chamada num laço: `for limite in (50, 20):` → `data = _get(..., {"fields": …,
   "limit": limite})`; se `data.get("error")` e a mensagem contiver `"reduce the amount"`
   (case-insensitive) → `continue` (tenta o próximo limite); outro erro → loga e `return
   {}` como hoje; sucesso → sai do laço. Se os dois limites falharem por "reduce" → loga
   e `return {}`.
2. `guard < 20` → `guard < 60` (com `limit=50`, 60 páginas = 3.000 anúncios; hoje são
   ~200).
3. Comentário: "Plano 261: 03/09/2026 a Meta passou a recusar `limit=200` com
   `creative{}` aninhado ('Please reduce the amount of data') — 0 thumbnails em produção
   por dias, em silêncio (tolerante por desenho)."

### C. `collector/test_ads_cache_por_run.py` — 2 testes novos (mesmo arquivo)

- `teste_criativos_reduz_limite_quando_meta_reclama()`: `_get` falso devolve
  `{"error": {"message": "Please reduce the amount of data you're asking for, then retry
  your request"}}` quando `params["limit"] > 20` e `{"data": [{"id":"1","creative":
  {"thumbnail_url":"t1"}}]}` quando `<= 20`. Esperado: `_creatives() == {"1": "t1"}` e
  a lista de `limit` pedidos foi `[50, 20]`. Lembre de `_zera()` antes.
- `teste_criativos_outro_erro_nao_insiste()`: erro `{"message": "Invalid OAuth"}` →
  `{}` e **uma** chamada só.

### D. `collector/ads_analyze.py` — limiar alinhado com a tela

`saturado = freq >= 2.5 and (roas is None or (avg_roas is not None and roas < avg_roas))`
com comentário: "Plano 261: 2,5 é o mesmo limiar do âmbar em `_freqCol` (app-anuncios.js);
3,5 nunca disparava (máx. 2,96 em 30d em 03/09/2026)."

Teste no mesmo `test_ads_cache_por_run.py` (import `ads_analyze`):
`teste_saturado_a_partir_de_2_5()`: `_ad({"frequency": "2.6", "spend": "10",
"impressions": "1000"}, None, 7.0)["saturado"] is True`; com `"2.4"` → `False`; com
`"2.6"` e `purchase_roas` acima de 7 → `False`. Leia `_roas()`/`_num()` para montar o
`row` no formato certo (é lista de `{"value": …}` para `purchase_roas`).

### E. `web/app-anuncios.js` — "Saturados" mostra os mais próximos quando não há nenhum

Em `renderCreatives()`, quando `satList` vier vazio: em vez do 👏 direto, monte
`quase = arr.filter(a => a.frequency >= 2.0 && a.impressions >= 1000).sort((a,b) =>
b.frequency - a.frequency).slice(0,3)`. Se `quase.length`: um `<p class="text-sm
text-slate-500 col-span-full">Nenhum criativo saturado (frequência ≥ 2,5 com ROAS abaixo
da média). Os mais perto do limite:</p>` seguido dos `adCard(a)` de `quase`. Se
`quase` também vier vazio → mensagem com 👏 como hoje. Comentário de 2 linhas citando o
plano 261.

## Testes (rode de verdade e cole a saída)

1. `node --check web/app-organico.js web/app-anuncios.js`.
2. `cd collector && uv run test_ads_cache_por_run.py` → todos passam (os 2 antigos + 3
   novos). Rode também `uv run test_follows_gain.py` e `uv run test_growth_series.py`.
3. `ls collector/test_*.py | wc -l` → **20** (nenhum arquivo novo).
4. **Mutação 1**: volte `"limit": 200` sem laço → `teste_criativos_reduz_limite…` FALHA.
   Cole, desfaça.
5. **Mutação 2**: volte `freq >= 3.5` → `teste_saturado_a_partir_de_2_5` FALHA. Cole,
   desfaça.
6. Sem rede: não rode `collect.py` (a coleta grava `data/history/*.jsonl`, série
   acumulada e não regenerável).

## Fora de escopo

Não mexer em `analyze.py`, no texto "Medição diária própria…" (vem do collector), nem nos
KPIs ao lado do gráfico. Não mudar `_freqCol`. Não tocar em `web/data/`.

## O que o executor deve relatar (`RELATO-261.md`)

1. `wc -l` dos arquivos tocados; 2. saída dos testes; 3. as duas mutações com a saída da
falha; 4. divergências entre o plano e o código real e decisões próprias.
