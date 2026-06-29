# Plan 018: Anúncios — criador data-driven ("o que vai funcionar") + preview + publicar PAUSADO no Meta

> **Executor instructions**: siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check**:
> `git diff --stat 58c0c3e..HEAD -- web/app-anuncios.js web/anuncios.php collector/ads_analyze.py`

## Status

- **Priority**: P1
- **Effort**: L (XL com a Fase 2)
- **Risk**: Fase 1 LOW (só leitura/UI) · **Fase 2 HIGH** (cria objetos reais na conta de anúncios — gasta verba se ligado)
- **Depends on**: token Meta com `ads_management` (✅ confirmado granted em 2026-06-29)
- **Category**: feature
- **Planned at**: commit `58c0c3e`, 2026-06-29

## Decisões do operador (2026-06-29)

- **Modo de publicação: PAUSADO.** Ao aprovar, o anúncio é criado no Meta com
  `status=PAUSED`. O operador liga manualmente no Ads Manager. **Nunca** criar ACTIVE.
- **Base do anúncio: as duas** — (A) **escalar** o melhor `by_ad` (vencedor) e
  (B) **anúncio novo** a partir de um vídeo/candidato orgânico. Mostrar os dois.
- **Link de destino**: `https://www.coletivoemaus.com` (editável no preview).
- **Sem "roteiro"**: a seção 9 atual (`ai.roteiro_anuncio`/`sugestao_anuncio`) sai;
  entra um plano acionável baseado em DADOS REAIS, não texto criativo gerado.

## Recon confirmado (2026-06-29)

- Ad account: **`act_911844302202037`** ("Coletivo Emaús Campanha", BRL, status 1/ativa).
- Página: **`214011758651965`** ("Coletivo Emaús"). IG: @coletivo_emaus (buscar o
  `instagram_actor_id`/`instagram_business_account` no publish se for usar placement IG).
- Token: em `collector/.env` (`ADS_ACCESS_TOKEN`) — **nunca** logar o valor. Tem
  `ads_management`, `ads_read`, `business_management`, `pages_manage_ads` (granted).
- Dados de "o que funciona" já no `web/data/ads.json`:
  - `windows[w].by_ad[]` — 82 anúncios com `ad_id, nome, roas, ctr, results, cpc,
    frequency, is_video, saturado, quality_ranking, engagement_rate_ranking,
    conversion_rate_ranking, thumbnail, adset, campanha`.
  - `candidatos_anuncio[]` — 6 posts orgânicos pré-pontuados: `id, score, hypothesis,
    motivo, permalink, caption, thumbnail, avg_watch_time, eng_rate, format, saved, shares`.
  - `video[]` (65) + `video_overview` (`avg_watch_s, hook_rate, p100_pct, video_ads`).
  - `account.ad_account_id`.
- Produto/loja: `loja.json` tem `produto_id, sku, nome` mas **NÃO** tem slug/URL de
  storefront → não dá para montar `coletivoemaus.com/<produto>` exato. Default do link =
  `https://www.coletivoemaus.com` (editável no preview). Evolução: collector mandar o
  `link` do produto (LI expõe a URL pública).

---

## FASE 1 — Planner + preview (segura, sem escrita) — CONSTRUIR PRIMEIRO

Trocar a seção 9 (`renderScript`, app-anuncios.js:474; scaffold em :155) por
**"9 · Criar anúncio"** com dois cartões + um modal de preview.

### Step 1 — escolher "o que funciona" (client-side, sobre `ADSW.by_ad`)

```js
function adWinner() {              // (A) escalar vencedor
  const arr = (ADSW.by_ad || []).filter((a) => !a.saturado && (a.frequency==null||a.frequency<3.5)
    && a.roas!=null && a.results>0);
  return arr.sort((a,b)=>(b.roas-a.roas)||(b.ctr-a.ctr))[0] || null;
}
function videoCandidate() {        // (B) anúncio novo de vídeo (post orgânico pontuado)
  return (ADS.candidatos_anuncio || []).slice().sort((a,b)=>(b.score||0)-(a.score||0))[0] || null;
}
```

### Step 2 — render dos 2 cartões (substitui `renderScript`)

Cartão A "Escalar o que já funciona": nome do anúncio, ROAS/CTR/resultados (prova de
que funciona), thumbnail, `motivo` (ex.: "ROAS 62× e freq 2.1 — longe de saturar").
Cartão B "Anúncio novo de vídeo": thumbnail do candidato, `hypothesis`/`motivo`,
métricas orgânicas (avg_watch_time, eng_rate, saved/shares). Cada cartão tem botão
**"Ver o que vai pro ar"** que abre o preview (Step 3). Se faltar dado → fallback
honesto ("sem anúncio elegível para escalar nesta janela").

### Step 3 — modal de preview (mostra TUDO antes de postar)

Um modal (`#ad-preview-modal`) que renderiza exatamente o que será enviado:
- **Criativo**: thumbnail/vídeo + (A) reusa o criativo do `ad_id` vencedor / (B) o
  `permalink` do post candidato.
- **Copy/headline**: campo EDITÁVEL (textarea) — para (A) herda do anúncio; para (B)
  deriva da `caption`. (Sem geração de "roteiro"; é a copy real, editável.)
- **Público**: herda do adset do vencedor (A) ou "público do melhor adset" (B) — exibir
  o nome do adset; o targeting real é resolvido no publish (Fase 2).
- **Objetivo**: `OUTCOME_SALES` (default) — exibido e fixo na v1.
- **Orçamento**: input `R$/dia` (default R$30, mín R$6) + **dias** (default 7).
- **Link de destino**: input editável, default `https://www.coletivoemaus.com`.
- Botões: **"Aprovar e publicar (PAUSADO)"** e "Cancelar". Um aviso fixo:
  *"Vai criar o anúncio DESLIGADO na sua conta. Nada gasta até você ligar no Ads Manager."*

Ao confirmar, monta o payload e chama `POST api/ads_publish.php` (Fase 2). Enquanto a
Fase 2 não existir, o botão mostra o JSON do payload + "publicação entra no próximo passo".

### Verificação Fase 1
```bash
node --check web/app-anuncios.js && php -l web/anuncios.php
```
Done = a seção 9 mostra os 2 cartões com dados reais; o preview mostra criativo, copy
editável, público, objetivo, orçamento e link; nada é enviado sem o clique de aprovar.

---

## FASE 2 — Endpoint de publish PAUSADO (escrita Meta) — PASSO SUPERVISIONADO

> **STOP/guardrails**: este endpoint cria objetos reais. Regras inegociáveis:
> 1. **Sempre `status: 'PAUSED'`** em campaign, adset e ad. Nunca ACTIVE.
> 2. **Auth**: só `require_role('analitico'|'admin')` (mesma sessão do painel).
> 3. **Idempotência/limite**: 1 publish por request; logar `campaign_id` criado.
> 4. **Token só server-side** (lê `ADS_ACCESS_TOKEN` do ambiente; nunca exposto ao JS).
> 5. **Primeira execução ao vivo é supervisionada pelo operador** (cria objetos na conta).

### `web/api/ads_publish.php` (novo) — sequência Graph v21.0 (act_911844302202037)

1. **Campaign**: `POST /act_<id>/campaigns`
   `{name, objective:'OUTCOME_SALES', status:'PAUSED', special_ad_categories:[]}` → `campaign_id`.
2. **Ad Set**: `POST /act_<id>/adsets`
   `{name, campaign_id, daily_budget:<centavos>, billing_event:'IMPRESSIONS',
   optimization_goal:'OFFSITE_CONVERSIONS'|'LINK_CLICKS', bid_strategy:'LOWEST_COST_WITHOUT_CAP',
   start_time, end_time, status:'PAUSED', targeting:{...}, promoted_object?:{pixel_id, custom_event_type}}`.
   - **Targeting**: v1 = geo BR + idade 18-45 (default editável); (A) idealmente herdar do
     adset do vencedor via `GET /<adset_id>?fields=targeting`.
   - `OFFSITE_CONVERSIONS` exige `promoted_object` com `pixel_id` → se não houver pixel
     configurado, cair para `optimization_goal:'LINK_CLICKS'` (sem promoted_object).
3. **Creative**: `POST /act_<id>/adcreatives`
   - (A) reusar: `GET /<ad_id>?fields=creative{id}` → usar `creative_id` direto no ad.
   - (B) novo de vídeo: `object_story_spec:{page_id:'214011758651965',
     video_data:{video_id, message, call_to_action:{type:'SHOP_NOW', value:{link:<destino>}}}}`
     (precisa `video_id` na conta — ver nota de vídeo abaixo).
4. **Ad**: `POST /act_<id>/ads`
   `{name, adset_id, creative:{creative_id}, status:'PAUSED'}` → `ad_id`.
5. Responder `{ok:true, campaign_id, adset_id, ad_id, status:'PAUSED',
   ads_manager_url:'https://adsmanager.facebook.com/...'}`.

> Nota vídeo (B): subir vídeo novo é `POST /act_<id>/advideos` (multipart) — fora do
> escopo v1. v1 do "novo": usar o `permalink`/post existente como criativo
> (`object_story_id` do post) em vez de subir vídeo. Se o post não for "ad-eligible",
> degrada para link_data (imagem + link).

### Verificação Fase 2 (supervisionada)
- Teste seco: endpoint valida payload e **NÃO** chama Graph se `?dry=1` → retorna o
  payload montado. Operador confere.
- Teste vivo (operador presente): 1 publish real → confere no Ads Manager que entrou
  **PAUSADO**, com criativo/público/orçamento certos, link p/ coletivoemaus.com.

## Out of scope (v1)
- Subir vídeo novo p/ a conta (`/advideos`) — usa post/criativo existente.
- A/B test, múltiplos adsets, lookalike/custom audiences automáticos.
- Editar/excluir anúncios pelo painel (só cria PAUSADO).
- Pixel/conversões automático se não houver pixel — cai p/ LINK_CLICKS.

## Maintenance note
Graph muda de versão ~trimestral; fixar `v21.0` e revisar `objective`/`optimization_goal`
(Meta migrou para Outcome-Driven Ad Experiences). Manter o guardrail `status:'PAUSED'`
em qualquer evolução. Se o collector passar a mandar `link` de produto, trocar o default
do destino por `coletivoemaus.com/<produto>`.
