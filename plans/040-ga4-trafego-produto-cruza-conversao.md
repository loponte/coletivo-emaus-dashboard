# Plan 040: GA4 no painel — tráfego por produto cruzado com conversão ("muito visto, pouco vendido") — DESIGN/SPIKE

> **ADENDO 2026-07-06 (lote novo — este plano segue DONE; as evoluções têm planos próprios):**
> - **Plano 048** — períodos 7/14/30/60/90 + intervalo por data na aba, **remove a
>   faixa "de onde vem" da UI** (os `channels` continuam no `ga4.json` — insumo do 045)
>   e conserta a responsividade mobile.
> - **Plano 049** — visão por CATEGORIA (oversized/slimfit/street/boxsized/masculino/feminino/outlet).
> - **Plano 050** — clique no produto abre estoque por variação ao vivo (read-only).

> **Executor instructions**: Este é um plano de **DESIGN/SPIKE**, não de implementação
> cega. O ponto difícil (mapear página GA4 → produto da Loja) tem uma **STOP condition**
> explícita: se o mapeamento não for derivável sem decisão do operador, **pare e reporte**
> — não invente uma chave de junção. Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare. Ao terminar (ou ao parar num STOP), atualize
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat b170921..HEAD -- collector/loja_analyze.py collector/loja_api.py collector/collect.py collector/ads_api.py`
> Em divergência com os excertos abaixo, trate como STOP e re-leia os arquivos antes de agir.

## Status

- **Priority**: P1 (🟠 — reunião 02/07, Jacob Jun · item 7 do Planejamento Consolidado)
- **Effort**: M (é SPIKE — o esforço real depende da confirmação do mapeamento)
- **Risk**: MED (frente nova, credencial nova, dependência externa Google; **somente leitura**)
- **Depends on**: acesso ao GA4 **já liberado** (troca de acessos concluída). Reusa a base de
  vendas-por-produto que a Loja já calcula (Plano 010/013/014).
- **Category**: feature nova (analytics) + spike de integração
- **Planned at**: commit `b170921`, 2026-07-03

## Why this matters

Item 7 da reunião (Jacob Jun, 02/07): **automatizar a visualização de indicadores de
tráfego (GA4)** no painel e, principalmente, **cruzar visualizações (GA4) com conversão
(vendas/Loja Integrada)** para achar:

- **"Muito visto, pouco vendido"** → sinal de **preço errado** (ou página/foto ruim, ou
  falta de estoque na hora). Merece investigação/ajuste de preço.
- **O inverso — boa conversão, pouca visibilidade** → merece **destaque/verba de mídia**.
  Exemplo citado na reunião: **camisetas Trinity** (boa conversão, pouca visualização).

Hoje o painel tem tráfego pago (Meta Ads) e vendas (Loja Integrada), mas **nenhum dado de
tráfego do site** (GA4). Não existe cliente GA4 no repositório (confirmado por grep — só
falsos positivos em classes CSS `lg-*`/`diag-*`). Esta é uma **frente nova**: o plano
projeta o coletor, define **como** casar página GA4 ↔ produto (o ponto que trava tudo), e
onde as credenciais vivem — **sem** implementar às cegas.

### Skills de referência avaliadas (2026-07-03, indicadas pelo operador)

Duas skills de `davila7/claude-code-templates` foram analisadas e **confirmam o caminho**:

1. **`analytics/google-analytics`** — é praticamente o `ga4_api.py` que este plano propõe:
   um `ga_client.py` que puxa métricas via a **Google Analytics Data API**, com
   **Service Account** (`GOOGLE_APPLICATION_CREDENTIALS` = caminho do JSON +
   `GOOGLE_ANALYTICS_PROPERTY_ID`), deps `google-analytics-data`/`python-dotenv`/`pandas`.
   Métricas/dimensões que ela usa e que servem AQUI: `sessions`, `screenPageViews`,
   `conversions`, `ecommercePurchases`, `Traffic Source/Medium`, `pagePath`, `Channel Grouping`.
   → **Basear `collector/ga4_api.py` neste padrão** (Service Account, read-only). Encurta o spike.
2. **`business-marketing/analytics-tracking`** — é o lado da INSTRUMENTAÇÃO (o que o site
   EMITE): funil de e-commerce (`product_viewed`, `add_to_cart`, `checkout_started`,
   `purchase_completed` com `product_id`/`category`/`price`), UTM, gtag/dataLayer. Relevante
   porque a qualidade do "onde o tráfego passa até a compra" depende do site emitir esses
   eventos com `product_id`. ⚠️ **Verificar** o que a **Loja Integrada** permite injetar
   (GTM/dataLayer/gtag) — plataforma hospedada pode limitar; é um Step do spike.

### Escopo do GA4 — o que ele RESPONDE e o que NÃO responde (esclarecimento 2026-07-03)

O operador pediu ver "onde está passando para a página de compras, ver o cliente, ver a
validação do estoque". Sendo honesto sobre o que o GA4 dá:
- ✅ **"Onde passa até a compra"** → SIM: GA4 dá tráfego por `pagePath` (página de produto) +
  fonte/medium + funil até `purchase`. É o núcleo do 040.
- ⚠️ **"Ver o cliente"** → GA4 é **anônimo/agregado** (sem PII). Ele NÃO mostra o cliente pelo
  nome. A **identidade do cliente vem da Loja Integrada** (o painel já tem). A junção é
  GA4 (tráfego anônimo por produto) × LI (venda + cliente por produto), **não** GA4→nome.
- ❌ **"Validação de estoque"** → NÃO é GA4. Estoque vem da **Loja Integrada** (Planos 032/035).
  Não misturar: GA4 = comportamento/tráfego; LI = estoque/cliente/venda.

Essa separação evita a armadilha de esperar do GA4 algo que ele não entrega — e reforça que o
VALOR do 040 é o **cruzamento** (tráfego GA4 × venda/estoque LI), não o GA4 sozinho.

### ✅ SPIKE EXECUTADO 2026-07-03 (o STOP do mapeamento foi RESOLVIDO)

Credencial validada ao vivo: Service Account `emaus-497218-...json` (em `collector/`, gitignored)
+ **Property ID `328970266`**. A Data API respondeu. Descobertas que fecham o desenho:

1. **Chave de junção = SLUG do produto.** O `pagePath` do GA4 é o slug direto do produto:
   ex. `/camiseta-boxy-sized-brasil-amarelo`, `/camiseta-boxy-sized-brasil-verde`. Categorias
   têm slug próprio (`/camisetas-oversized`, `/outlet`, `/colecao-inverno-2026`) e utilitárias
   também (`/`, `/buscar`, `/carrinho/index`, `/conta/login`). → **casar `pagePath` (sem a `/`)
   com o `apelido`/URL do produto na Loja Integrada.** O collector já tem os produtos da LI.
2. **⚠️ GA4 NÃO tem conversão/compra** (`ecommercePurchases`/`itemsPurchased` = **0** em todas
   as páginas — e-commerce tracking não configurado na loja). → **a VENDA vem da Loja Integrada**
   (o painel já calcula vendas por produto: Planos 013/014). O "muito visto, pouco vendido" =
   **views(GA4, por slug) × vendas(LI, por produto)**. NÃO depender de conversão do GA4.
3. **Canais já vêm separados** (`sessionDefaultChannelGroup`): Paid Social, Organic Search,
   Direct, Paid Search, Organic Social… — insumo direto para o **Plano 045** (separar pago×orgânico).

**Consequência para a implementação:** o `ga4_api.py` pega **views por `pagePath`** (+ por canal),
normaliza o slug, e o `ga4_analyze.py`/o cruzamento casa com o produto da LI pelo apelido; a
coluna "vendido" vem da LI, não do GA4. O STOP de "mapeamento não derivável" **não se aplica
mais** — o slug resolve. (Opcional futuro: ativar e-commerce tracking na loja — skill
`analytics-tracking` — para o GA4 também medir a compra; não é pré-requisito.)

### ✅ IMPLEMENTAÇÃO EXECUTADA 2026-07-03 (branch `advisor/040-ga4-trafego-produto`)

Construído e validado ao vivo. Decisões e resultados reais:

- **Rota escolhida: B (páginas) — chave = `apelido` (slug) do produto-pai.** O item-scope
  (Rota A) NÃO existe (GA4 sem ecommerce). Confirmado ao vivo: o `pagePath` do GA4 é
  exatamente o `apelido` do produto-PAI na Loja (ex. `/camiseta-boxy-sized-brasil-verde`).
  Variações (tamanhos) têm apelido lixo; as vendas (que vêm por variação, sku `BASE-tam`)
  sobem ao pai por **base-SKU** (== sku do pai). Casamento validado ponta a ponta em 2
  produtos conhecidos + **94,6% das vendas casaram** uma página no run real.
- **Decisão de peso**: `ga4_api.py` usa `google-auth` (só p/ mintar o token da conta de
  serviço) + `requests` no REST `:runReport` — evita a árvore grpc do cliente oficial
  `google-analytics-data` (alinhado ao "menos peso"). Dep adicionada: `google-auth`.
- **Arquivos**: `collector/ga4_api.py` (wrapper read-only + `--probe`), `collector/ga4_analyze.py`
  (cross por janela + quadrantes), `run_ga4()` em `collect.py` (molde `run_loja`, tolerante,
  com guarda que **preserva o último cross bom** quando falta credencial headless),
  `loja_api.fetch_catalog()` +`apelido` (1 campo), `loja_analyze.vendas_por_produto()` (a
  cauda longa de vendas que o top-12 não cobre — reuso, não recompute).
- **Resultado real (30d)**: 214 produtos no cross. `muito_visto_pouco_vendido` real (ex.
  EZEKIEL 1 = 414 views / 0 vendas → revisar preço/foto); `boa_conversao_pouca_visibilidade`
  real (ex. STREET LIVE TO DIE = 50 views / 6% conv → dar palco — o caso "Trinity"). Canais
  já separados (`sessionDefaultChannelGroup`) publicados por janela → **insumo pronto p/ o Plano 045**.
- **Publicado**: `web/data/ga4.json` (envelope `status/windows/cross/cortes`, `cross` top-level = 30d).
- **Segredo**: `GA4_PROPERTY_ID`/`GA4_SA_JSON` só no `collector/.env`; o JSON da SA é gitignored
  (`collector/*.json`) — confirmado fora do `git status`.
- **CALIBRAÇÃO FEITA (com dado real)**: percentis fixos de valor incham as listas por causa
  da inflação de zeros (~46% vendem 0). Troquei por **percentil-RANK (0..1) na janela + score**
  (`score_revisar = pv·(1-pc)`, `score_impulsionar = pc·(1-pv)`), listas ranqueadas e limitadas
  (`TOP_QUADRANT=20`), com piso `MIN_SOLD_IMPULSIONAR=2` (1 venda = conv alta mas ruído). Resultado
  30d: 17 "revisar preço" · 9 "impulsionar" — curto e acionável. Cortes ainda ajustáveis.
- **FRONT CONSTRUÍDO (Step 6 feito)**: aba **"Tráfego × Vendas"** na Gestão (`web/gestao.php`/
  `app-gestao.js`), lendo `api/data.php?f=ga4` (allowlist em `roles.php`: `'ga4'=>'gestao'`).
  Duas listas (revisar preço / jogar como anúncio) + seletor de janela + faixa de canais +
  tabela "todos". Reusa `gesTag`/`C`/`card`. Validado por render headless (screenshot ao operador).
- **ESTOQUE NO CROSS (v2, pedido do operador)**: cada linha traz o `estoque` (soma das variações
  no pai, via `stock` da LI que o coletor já pega). É o que **fecha a decisão** do "muito visto,
  pouco vendido": **com estoque** → preço/foto; **esgotado** → é falta de estoque (não mexer no
  preço); e no "converte bem, pouco visto" evita **anunciar produto esgotado**. Retoma o item 7
  original ("GA4 × **estoque**/vendas") que o desenho havia separado.
- **RUN DIÁRIO HEADLESS PRONTO**: `daily.yml` injeta `GA4_PROPERTY_ID`+`GA4_SA_JSON_B64` no
  collect e commita `ga4.json`; `sync_secrets.py` empurra os dois do `.env` (o B64 derivado do
  JSON da SA) para os Actions secrets — **já sincronizados** (round-trip do base64 validado: o
  coletor autentica só com o B64). Ativa quando a branch entrar na main. Tolerante: sem secret,
  `ga4.json` fica "aguardando" e o último cross bom é preservado.

## Current state (o que já existe e o que falta)

### O lado "vendido" JÁ existe (reusar, não recalcular)
`collector/loja_analyze.py` já agrega **vendas por produto** por janela (7/30/90d). Em
`_window()` (`loja_analyze.py:79-99`) monta `by_prod[pid]` com `qty`/`receita` e devolve
`mais_vendidos`/`ranking_receita`, **cada item já com `produto_id`, `nome`, `sku`, `qty`**:

```python
# loja_analyze.py:79-93 (excerto)
b = by_prod.setdefault(pid, {"nome": it.get("nome") or "(produto)",
                             "sku": it.get("sku") or "", "qty": 0.0, "receita": 0.0,
                             "produto_id": it.get("produto")})
...
fmt = lambda L: [{"nome": x["nome"], "sku": x["sku"], "qty": int(x["qty"]),
                  "receita": round(x["receita"], 2), "produto_id": x.get("produto_id")} for x in L]
```

E o payload publicado (`web/data/loja.json`) já traz `windows["30d"]["mais_vendidos"]`
(cada um `{nome, sku, qty, receita, produto_id}`). **Esse é o "vendido" do cruzamento** —
não precisa recomputar; basta ler o `loja.json` ou o `body` do `run_loja`.

### O lado "visto" (GA4) NÃO existe — e falta a chave de junção
O ponto difícil: **como casar uma página/linha do GA4 com um `produto_id`/SKU da Loja.**
O catálogo coletado **não guarda URL/slug**. `loja_api.fetch_catalog()`
(`loja_api.py:420-437`) só grava `nome, sku, cheio, promocional, ativo`:

```python
# loja_api.py:434-436 (excerto)
cat[pid] = {"nome": p.get("nome") or "(sem nome)", "sku": p.get("sku") or "",
            "cheio": pr.get("cheio", 0.0), "promocional": pr.get("promocional", 0.0),
            "ativo": bool(p.get("ativo"))}
```

O `produtos_index` (busca por nome) também é só `{id, nome, sku, ativo}`
(`loja_analyze.py:276-281`). **Nenhum campo de slug/`apelido`/URL no snapshot** (confirmado:
`jq` por `apelido|slug|url` em `loja.json` volta vazio). Porém o objeto **ao vivo** de um
produto (`produto/<id>`) TEM o slug — o front já o usa: `const ap = (o.apelido || '')`
(`web/app-gestao.js:29`). Ou seja: o slug existe na LI, **mas não está no dado que o
coletor persiste**. Casar por URL exigiria trazer `apelido` para o catálogo.

### O padrão de módulo tolerante a copiar (Ads/Loja)
`collector/collect.py` já tem o molde exato para um coletor novo, tolerante a falha e a
credencial ausente: `run_loja()` (`collect.py:306-343`) e `run_ads()`, com
`_write_status()` (`collect.py:290-303`) que grava `awaiting_credentials`/`error`
**preservando o último JSON bom**. O carregamento de credencial por env também tem padrão
pronto em `ads_api.py:22-30` (`load_dotenv` de `collector/.env`) + `has_creds()`
(`ads_api.py:50-51`) + retorno `awaiting_credentials` quando falta token. **Espelhe isso.**

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Add dep GA4 (client oficial) | `cd collector && uv add google-analytics-data` | `pyproject.toml`/`uv.lock` atualizados |
| Sintaxe Py (módulo novo) | `cd collector && uv run python -c "import ga4_api"` | exit 0 |
| **Spike: probe de auth + item tracking** | `cd collector && uv run python ga4_api.py --probe` | imprime a propriedade e **1 linha** de `itemName`/`itemsViewed` (ou diz "sem item-scope") |
| Base "vendido" da Loja (já existe) | `jq '.windows["30d"].mais_vendidos[0]' web/data/loja.json` | `{nome, sku, qty, receita, produto_id}` |
| Saída do cross (se chegar lá) | `jq '.cross[0]' web/data/ga4.json` | objeto com `views`, `sold`, `conv_rate`, `quadrante` |
| Sintaxe PHP (se tocar front) | `php -l web/loja.php` | "No syntax errors" |
| Sintaxe JS (se tocar front) | `node --check web/app-loja.js` | exit 0 |
| Servir front local | `php -S localhost:8100 -t web` (com `.painel-config.php` de dev) | sobe |

## Scope

**In scope (SPIKE + design do coletor):**
- **Step 1 (decisão, PRIMEIRO)**: descobrir, com uma query real ao GA4, **se há
  enhanced-ecommerce / item-scope** (`itemName`/`itemsViewed`) e **qual é a chave** dos
  itens (`itemId` = SKU? `produto_id`? id interno LI?). É o que decide todo o resto.
- `collector/ga4_api.py` (criar) — wrapper **somente-leitura** da GA4 Data API
  (`runReport`), moldado em `ads_api.py` (env, `has_creds()`, tolerância).
- `collector/ga4_analyze.py` (criar, se Step 1 der verde) — monta as janelas e o **cross**
  GA4×Loja por produto (quadrantes "muito visto/pouco vendido" e o inverso).
- Fio no `collect.py`: `run_ga4()` no molde de `run_loja()`/`run_ads()`, escrevendo
  `web/data/ga4.json` com `_write_status` tolerante.
- Credenciais: **nomes de chave apenas** em `collector/.env` (ver seção própria). Nada de
  valores/segredos no repo.
- (Opcional, se sobrar) esboço de onde o front exibe — **design apenas**, ver Step 6.

**Out of scope:**
- **Não** implementar o front definitivo neste plano (é spike do dado; o front vira um
  plano-filho depois que o cross estiver validado).
- **Não** habilitar/reconfigurar o ecommerce do GA4 na Loja Integrada (isso é ação do
  operador na LI/GTM, fora do repo).
- **Não** mexer em `daily.yml`/`deploy.yml` neste plano (o secret do Actions entra num
  passo separado, só depois do spike validar) — ver Maintenance notes.
- **Não** escrever nada no GA4 nem na Loja (leitura pura).

## Git workflow

- Branch: `advisor/040-ga4-trafego-produto`
- Commits pequenos: `feat(ga4):` (coletor), `chore(ga4):` (deps/env sample).
- **Sem push/PR sem o operador.**

## O mapeamento página→produto (o ponto difícil — árvore de decisão)

Este é o coração do plano. **NÃO escolha a chave de junção no chute.** Siga a árvore e
pare no STOP quando indicado.

**Rota A — item-scope (ideal).** A Loja Integrada tem integração nativa com GA4
(Measurement ID) que dispara eventos de ecommerce (`view_item`, `purchase`) com `item_id`.
Se o Step 1 mostrar dados em `itemName`/`itemsViewed`, o cruzamento é **nativo do GA4**:
por item, `itemsViewed` (visto) vs `itemsPurchased` (vendido) e `purchaseToViewRate`
(conversão). Aí resta **casar `itemId` → produto da Loja**:
- Compare o `itemId` de 1 produto conhecido (ex. uma camiseta que você sabe o SKU e o
  `produto_id`) com o SKU e o `produto_id` da Loja.
- **STOP** se o `itemId` não bater nem com SKU nem com `produto_id` (pode ser um id
  interno da LI ou um slug) — reporte ao operador **qual é** o `itemId` observado e peça a
  regra de correspondência. Não invente a junção.

**Rota B — só páginas (fallback).** Se **não** houver item-scope (só `pagePath`/
`pageTitle`/`screenPageViews`), o "visto" vem da **página do produto**. Aí:
- É preciso o **slug** do produto (`apelido`) — que **não está** no snapshot atual
  (`loja_api.fetch_catalog()`, `loja_api.py:434-436`). Um sub-passo teria de **adicionar
  `apelido`** ao catálogo (a lista `produto/` já traz o campo; o front já o lê em
  `app-gestao.js:29`).
- E é preciso o **esquema de URL** das páginas de produto (`coletivoemaus.com/<apelido>`?
  `/produto/<apelido>`? outro?). **STOP** — o esquema de URL e a garantia de que o
  `apelido` é único **precisam ser confirmados pelo operador** (uma URL de exemplo de
  produto resolve). `pageTitle` é alternativa frágil (nome pode repetir/variar) — só como
  último recurso e marcado como aproximado.

**Se nem A nem B forem derivávveis sem decisão** (ex.: GA4 sem ecommerce **e** sem esquema
de URL confirmável) → **STOP geral**: reporte que o cruzamento por produto depende de (a)
habilitar enhanced-ecommerce na Loja OU (b) o operador fornecer o esquema de URL. Entregue
até onde deu (probe + tráfego agregado) e pare.

> **Regra de janela**: o cross tem de comparar **a mesma janela** dos dois lados. Use as
> janelas que a Loja já usa (7/30/90d, `loja_analyze.py:113`) e peça ao GA4 o mesmo
> intervalo (`dateRanges`). Views e vendas fora da mesma janela **não** se cruzam.

## Steps

### Step 0: confirmar a premissa e as credenciais (nomes de chave)
1. Confirme que o acesso ao GA4 foi liberado e **como** (o headless precisa de uma
   **conta de serviço** Google adicionada como **Leitor** na propriedade GA4 — login
   humano não serve para o cron). Se for OAuth de usuário, escale: o run diário é headless.
2. Defina em `collector/.env` (valores **fora** do repo; aqui só os **nomes**):
   - `GA4_PROPERTY_ID` — id numérico da propriedade GA4 (ex.: `properties/<id>` usa só o número).
   - `GA4_SA_JSON` — **caminho** para o arquivo de chave da conta de serviço (JSON), OU
   - `GA4_SA_JSON_B64` — o JSON da chave em **base64** (para virar Secret no Actions depois).
   - **Tipo da credencial**: chave privada de **conta de serviço Google** (JSON) — é
     **SEGREDO**. Nunca commitar; entra no `.gitignore` (o `.env` já é ignorado, ver
     README:105). No `.env.sample`/README, referir só o **nome** da chave.

**Verify**: `collector/.env` tem `GA4_PROPERTY_ID` e uma das duas formas de chave; o
arquivo de chave (se `GA4_SA_JSON`) está **fora** do repo e não aparece em `git status`.

**STOP**: se o acesso liberado for só login humano (sem conta de serviço), reporte — o
coletor diário não consegue autenticar assim.

### Step 1 (DECISÃO): probe do GA4 — auth + existe item-scope?
Crie `collector/ga4_api.py` mínimo, moldado em `ads_api.py`:
- Carrega `.env` como `ads_api.py:22-30`; `has_creds()` = `bool(GA4_PROPERTY_ID and (SA_JSON or SA_JSON_B64))`.
- Autentica com a conta de serviço no escopo `https://www.googleapis.com/auth/analytics.readonly`.
  Recomendado: cliente oficial `google-analytics-data` (`BetaAnalyticsDataClient`). Se
  preferir manter o estilo "requests-only" do repo, minte o token com `google.oauth2.service_account`
  e chame `POST https://analyticsdata.googleapis.com/v1beta/properties/<id>:runReport` — **decisão do executor**, documente qual escolheu.
- `--probe`: roda **dois** `runReport` curtos (últimos 28 dias):
  1. **item-scope**: dimensão `itemName` (+ `itemId`), métricas `itemsViewed`,
     `itemsPurchased`, `itemRevenue`, `purchaseToViewRate` — `limit: 5`.
  2. **page-scope**: dimensão `pagePath` (+ `pageTitle`), métrica `screenPageViews` —
     `limit: 5`.
  Imprima as linhas cruas das duas.

**Verify**: `uv run python ga4_api.py --probe` autentica e imprime linhas. Anote: **veio
item-scope?** e **qual é o `itemId`** (compare com um SKU/`produto_id` conhecido da Loja).

**STOP**: (a) auth falha → reporte o erro (propriedade errada, conta de serviço sem acesso,
API Data não habilitada no projeto Google Cloud). (b) sem item-scope **e** sem `pageTitle`
utilizável → siga a árvore de decisão (Rota B / STOP geral).

### Step 2: escolher a rota de junção (aplica a árvore acima)
Com o resultado do probe, **decida e registre** no topo do `ga4_analyze.py` (comentário):
Rota A (item-scope, chave = SKU|produto_id|<qual>) **ou** Rota B (páginas, chave = apelido
+ esquema de URL confirmado). Se a chave não for derivável → **STOP** e reporte (não siga).

**Verify**: há uma decisão escrita e justificada (não um chute); a chave escolhida casa 1
produto conhecido de ponta a ponta (GA4 → Loja).

### Step 3: coletor GA4 por janela (`ga4_api.py`)
Implemente `collect_all(windows)` que, para cada janela (7/30/90d, espelhando
`loja_analyze.py:113`), roda o `runReport` da rota escolhida e devolve um RAW por janela:
- Rota A: lista de `{item_key, item_name, views: itemsViewed, purchases: itemsPurchased,
  revenue: itemRevenue, conv_rate: purchaseToViewRate}`.
- Rota B: lista de `{page_path, page_title, views: screenPageViews}` (+ o `apelido`/slug
  extraído do path, se aplicável).
- Tolerância total: sem credencial → `{"status": "awaiting_credentials", "reason": ...}`;
  erro de rede → retry/backoff como `ads_api._get`; nada de exceção que derrube o pipeline.

**Verify**: `uv run python -c "import ga4_api; print(ga4_api.has_creds())"` responde; com
credencial, `collect_all` devolve dict por janela com linhas.

**STOP**: cota/quota da Data API estourando (HTTP 429 persistente) → reporte (a Data API
tem limites por propriedade); reduza `limit`/janelas.

### Step 4: o cruzamento GA4 × Loja (`ga4_analyze.py`)
Crie `collector/ga4_analyze.py` (sem rede) que recebe o RAW do GA4 **e** o "vendido" da
Loja e monta, por janela, a lista `cross`:
- Fonte do "vendido": `loja_analyze.analyze(raw_loja)["windows"][janela]["mais_vendidos"]`
  (cada `{produto_id, sku, nome, qty}`) — reuso direto, sem recomputar.
- Junte por `produto_id` (Rota A/B conforme a chave) → por produto:
  `{produto_id, nome, sku, views, sold (qty), receita, conv_rate}`.
- **Quadrantes** (regras factuais; os **cortes** são calibráveis e estão **NÃO
  CONFIRMADOS** — não invente número fixo sem calibrar):
  - `muito_visto_pouco_vendido`: views no topo (ex. acima da mediana/percentil) **e**
    `conv_rate`/`sold` no fundo → sinal de **preço/página**.
  - `boa_conversao_pouca_visibilidade`: `conv_rate` no topo **e** views no fundo → merece
    **destaque/verba** (o caso "Trinity").
  - Mantenha os cortes como constantes no topo do módulo (ex. `VIEW_P = 60`, `CONV_P = 40`
    percentis) e comente que precisam de **calibração com dado real** antes de virar
    recomendação forte.
- Marque cada linha com `quadrante` e ordene por relevância (ex. views desc dentro de cada
  quadrante).

**Verify**: `import ga4_analyze` ok; com um RAW de exemplo (do probe) + o `loja.json` atual,
a lista `cross` sai com `views`, `sold`, `conv_rate`, `quadrante` coerentes; um produto
conhecido cai no quadrante esperado.

**STOP**: se **nenhum** produto casar entre GA4 e Loja (junção vazia) → a chave está errada;
volte ao Step 2 e reporte (não publique um cross vazio como se fosse "sem dados").

### Step 5: publicar `web/data/ga4.json` via `run_ga4()` no `collect.py`
Adicione `run_ga4(no_ai=...)` moldado em `run_loja()` (`collect.py:306-343`):
- Importa `ga4_api`/`ga4_analyze`; sem cred → `_write_status(GA4_JSON, "awaiting_credentials", ...)`.
- Escreve `web/data/ga4.json` com o mesmo envelope dos outros
  (`generated_at`, `status`, `reason`, `windows`, `cross`) e o padrão de preservação do
  último bom (`_write_status`, `collect.py:290-303`). **Sem IA** neste plano (só números;
  a leitura/IA vira plano-filho).
- Registre `GA4_JSON = WEB_DATA / "ga4.json"` junto de `LOJA_JSON`/`ADS_JSON`
  (`collect.py:36-37`) e chame `run_ga4()` no fluxo do `main()` **de forma tolerante**
  (Loja/Ads nunca derrubam o pipeline — GA4 idem).

**Verify**: `cd collector && uv run collect.py --no-ai` roda sem quebrar mesmo se GA4 estiver
`awaiting_credentials`; com credencial, gera `web/data/ga4.json`;
`jq '.status, (.cross|length)' web/data/ga4.json` mostra `ok` e uma contagem > 0.

### Step 6 (DESIGN apenas — não implementar o front definitivo)
Documente (no fim deste plano ou num plano-filho) **onde** o cross aparece:
- Candidato natural: uma seção nova na **Loja** (`web/loja.php` + `web/app-loja.js`) ou uma
  aba na **Gestão** (`web/app-gestao.js`, ao lado de Vendas/Estoque) — as duas já leem
  `api/data.php?f=loja` com `cache:'no-store'` (`app-gestao.js:110`); a analógica seria
  `?f=ga4`. Reaproveite o padrão de cards/tags (`gesTag`, cores `C.*`).
- Layout sugerido: duas listas — "Muito visto, pouco vendido (revisar preço)" e "Converte
  bem, pouca gente vê (dar palco)" — cada linha com nome, SKU, views, vendas, conv%.
- **Não** codar agora: o front depende do cross validado (Steps 1–5) e de o `data.php`
  aceitar `f=ga4` (checar allowlist do `web/api/data.php` antes).

**Verify (do design)**: o esboço aponta arquivos/rota exatos e não conflita com o allowlist
de `data.php` (confirme que `ga4` precisaria ser adicionado lá).

## Test plan

- Sem suíte formal. Verificação por comando + inspeção `jq`:
  - (a) `uv run python -c "import ga4_api, ga4_analyze"` → exit 0.
  - (b) `uv run python ga4_api.py --probe` autentica e revela se há item-scope + qual `itemId`.
  - (c) `uv run collect.py --no-ai` **não quebra** com GA4 ausente (status `awaiting_credentials`).
  - (d) Com credencial: `jq '.status,(.cross|length),.cross[0]' web/data/ga4.json` → `ok`,
    contagem > 0, objeto com `views/sold/conv_rate/quadrante`.
  - (e) Sanidade do cross: um produto conhecido de alto tráfego e baixa venda aparece em
    `muito_visto_pouco_vendido`; o caso "Trinity" (se nos dados) em `boa_conversao_pouca_visibilidade`.

## Done criteria

- [x] Decisão de rota registrada (**Rota B — páginas, chave = `apelido`/slug do produto-pai**)
      **com a chave de junção confirmada** ao vivo (94,6% das vendas casaram)
- [x] `collector/ga4_api.py` criado; `import ga4_api` ok; `--probe` autentica e imprime linhas
- [x] `collector/ga4_analyze.py` criado; cross por janela com `views/sold/conv_rate/quadrante`;
      junção casa produtos conhecidos (214 no cross 30d, não vazia)
- [x] `run_ga4()` no `collect.py` (molde `run_loja`), tolerante; validado via `--only-ga4`;
      guarda preserva o último cross bom sem credencial headless
- [x] `web/data/ga4.json` gerado com envelope padrão (`status/windows/cross/cortes`)
- [x] Credenciais só por env (`GA4_PROPERTY_ID` + `GA4_SA_JSON`); **nenhum segredo no
      repo**; `git status` sem a chave da conta de serviço (`collector/*.json` gitignored)
- [x] `plans/README.md` atualizado
- [x] **Calibração** feita (percentil-rank + score + piso de vendas) — cortes ainda ajustáveis
- [x] **Front** construído (aba "Tráfego × Vendas" na Gestão; `f=ga4` no allowlist)
- [x] **Run diário headless** pronto (daily.yml + sync_secrets; secrets GA4 sincronizados)
- [ ] **Pendente**: merge da branch p/ main (ativa o headless + publica o front no painel);
      afinar cortes com o operador se quiser listas mais/menos apertadas

## STOP conditions

- **Mapeamento não derivável**: `itemId` não casa com SKU/`produto_id` **e** sem esquema de
  URL confirmado → PARE e reporte ao operador (peça a regra de item_id **ou** uma URL de
  produto de exemplo). **Não** invente a chave de junção.
- **GA4 sem enhanced-ecommerce**: só páginas, sem slug no snapshot e sem URL confirmada →
  PARE; o cross por produto depende de habilitar ecommerce na Loja **ou** da decisão do
  operador sobre URL.
- **Auth headless impossível**: acesso liberado só via login humano (sem conta de serviço)
  → PARE; o cron não autentica assim.
- **Junção vazia** (nenhum produto casa) → PARE; a chave está errada, não publique cross vazio.
- **Drift** nos excertos de `loja_analyze.py`/`loja_api.py`/`collect.py` vs. o Drift check → PARE.
- Cortes de quadrante: qualquer número fixo (percentil de views/conversão) é **NÃO
  CONFIRMADO** — não trate como decisão de produto sem calibrar com dado real.

## Maintenance notes

- **Secret do Actions (passo futuro, fora deste plano)**: para o run diário headless, o
  `GA4_SA_JSON_B64` vira um Secret no GitHub e o `daily.yml` o materializa em arquivo/env
  antes de `collect.py`. Mesmo esquema dos secrets de Ads/Loja (README:92-94). **Só depois**
  do spike validar o cross.
- **Chave de item_id é frágil a mudanças na LI**: se a Loja Integrada trocar o que manda em
  `item_id` (SKU → id interno), a junção quebra silenciosamente — o `run_ga4` deve logar a
  taxa de casamento (quantos itens do GA4 acharam produto) para detectar regressão.
- **Cota da Data API**: limites por propriedade/dia — mantenha `limit` e nº de janelas
  enxutos; um cache incremental (como o da Loja, `loja_api.py:456-465`) pode entrar se o
  volume crescer.
- **`apelido` no catálogo (Rota B)**: se adotada, adicionar `apelido` em
  `fetch_catalog()` (`loja_api.py:434-436`) é uma mudança de 1 linha que também melhora
  buscas futuras — vale mesmo que a Rota A prevaleça.
- Revisor: confirme que **nada** do JSON da conta de serviço vaza para o repo, para o
  `ga4.json` público, nem para logs; e que o cross respeita **a mesma janela** dos dois lados.
