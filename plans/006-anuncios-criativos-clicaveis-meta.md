# Plan 006: Criativos e campanhas clicáveis → abrir o anúncio no Meta Business

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- web/app-anuncios.js collector/ads_analyze.py collector/collect.py`
> Divergência vs. "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: feature
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

Na aba Anúncios, os cards de **criativos** e a tabela de **campanhas** são só
leitura. O operador quer que sejam **clicáveis**, abrindo o anúncio/campanha
correspondente no **Meta Business (Ads Manager)** em **nova aba** — para ir do
diagnóstico direto à ação. Os IDs necessários já existem nos dados; falta montar
a URL e tornar os elementos links.

## Current state

Os dados já trazem os identificadores:
- `collector/ads_analyze.py:81,117` — `_ad(...)` devolve `"ad_id": row.get("ad_id")`.
- `collector/ads_analyze.py:23-28` — `_campaign(...)` usa `cid = row.get("campaign_id")`.
- `collector/ads_api.py:168` — `raw["account"] = {"ad_account_id": _ACCT}` (id da
  conta sem o prefixo `act_`).

O front renderiza **sem** links:
- **Criativos**: `adCard(ad)` (`web/app-anuncios.js:234`) cria um `<div>` (não `<a>`),
  usado por `renderCreatives()` (linha 258) nas listas top/saturados.
- **Campanhas**: `renderCampaigns()` (linha 203) monta uma `<table>` com `<tr>` por
  campanha; nenhuma célula é link.

Padrão de link já usado no projeto (abrir em nova aba com segurança), ex.
`postCard` no orgânico (app-organico.js:326-327):
```js
const a = el('a', '... cursor-pointer');
if (p.permalink) { a.href = p.permalink; a.target = '_blank'; a.rel = 'noopener'; }
```

URLs do Meta Ads Manager (abrem o item selecionado):
- Anúncio: `https://business.facebook.com/adsmanager/manage/ads?act=<ACCT>&selected_ad_ids=<AD_ID>`
- Campanha: `https://business.facebook.com/adsmanager/manage/campaigns?act=<ACCT>&selected_campaign_ids=<CAMPAIGN_ID>`

onde `<ACCT>` é o id numérico da conta (sem `act_`).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Conferir account id no JSON | `python3 -c "import json;d=json.load(open('web/data/ads.json'));print((d.get('account') or {}).get('ad_account_id'))"` | id numérico ou `None` |
| Conferir ad_id | `python3 -c "import json;d=json.load(open('web/data/ads.json'));print([a.get('ad_id') for a in (d.get('by_ad') or [])[:3]])"` | lista de ids |

## Scope

**In scope**:
- `web/app-anuncios.js` — `adCard` vira link; linhas de campanha viram clicáveis.
- `collector/collect.py` / `collector/ads_analyze.py` — **só se** `ads.json` não
  expuser `account.ad_account_id` e `campaign_id` no nível consumido pelo front
  (garantir que estão lá). Mudança mínima.

**Out of scope**:
- Permissões/login do Meta Business (o operador já está logado no navegador).
- Os cards de vídeo (seção 4) e a ponte orgânico→anúncio (seção 6, que já linka
  pro Instagram via `permalink`).

## Git workflow

- Branch: `advisor/006-criativos-clicaveis`
- 1 commit. Mensagem: `feat: criativos e campanhas linkam pro Meta Ads Manager`.

## Steps

### Step 1: Garantir os IDs no `ads.json`

Rode `collect.py --only-ads` e os dois comandos da tabela. Se
`account.ad_account_id` vier `None`, garanta que `run_ads()` (collect.py:467)
inclua o account no `out`:
```python
out = { ..., **body, "account": raw.get("account"), "ai": ai }
```
Se `by_campaign[i].campaign_id` não existir, ajuste `_campaign()` (ads_analyze.py:27)
para incluir `"campaign_id": cid` no dict retornado.

**Verify**: os dois comandos da tabela retornam valores não-nulos.

### Step 2: Helper de URL no front

No topo de `web/app-anuncios.js` (perto de `let ADS = null;`, linha 21), adicione:
```js
const META_ACCT = () => (ADS && ADS.account && ADS.account.ad_account_id) || '';
const adUrl = (id) => META_ACCT() && id
  ? `https://business.facebook.com/adsmanager/manage/ads?act=${META_ACCT()}&selected_ad_ids=${id}` : null;
const campUrl = (id) => META_ACCT() && id
  ? `https://business.facebook.com/adsmanager/manage/campaigns?act=${META_ACCT()}&selected_campaign_ids=${id}` : null;
```

**Verify**: `grep -n "adUrl\|campUrl" web/app-anuncios.js` → ≥2.

### Step 3: Card de criativo vira link

Em `adCard(ad)` (app-anuncios.js:234), troque o container `<div>` por `<a>` quando
houver URL, espelhando `postCard`:
```js
const url = adUrl(ad.ad_id);
const c = el(url ? 'a' : 'div', 'card rounded-2xl p-3 space-y-2'
  + (url ? ' block hover:border-brand-blue/40 transition-colors cursor-pointer' : ''));
if (url) { c.href = url; c.target = '_blank'; c.rel = 'noopener'; }
```
(O `innerHTML` do card permanece igual.)

**Verify**: abrir `anuncios.php`, passar o mouse num card de criativo → vira link;
clicar abre o Ads Manager em nova aba no anúncio certo.

### Step 4: Linha de campanha clicável

Em `renderCampaigns()` (app-anuncios.js:203-222), torne o **nome** da campanha um
link (mantendo a tabela). Na montagem de `rows`, troque a 1ª célula:
```js
<td class="py-2 pr-4 text-white">${campUrl(c.campaign_id)
  ? `<a href="${campUrl(c.campaign_id)}" target="_blank" rel="noopener" class="hover:text-brand-blue underline-offset-2 hover:underline">${c.nome || '—'}</a>`
  : (c.nome || '—')}</td>
```

**Verify**: clicar no nome de uma campanha abre o Ads Manager (campanha
selecionada) em nova aba.

## Test plan

Sem suíte automatizada. Validação manual com `ads.json` em status ok:
1. Cards de criativos (top e saturados) abrem o anúncio no Meta Business.
2. Nomes de campanha na tabela abrem a campanha no Meta Business.
3. Se faltar `ad_id`/`account` (dados parciais), o item **não** quebra — fica
   não-clicável (graceful: `el('div', ...)` / texto puro).

## Done criteria

- [ ] `account.ad_account_id` e `by_ad[].ad_id` presentes no `ads.json`
- [ ] `grep -n "adUrl\|campUrl" web/app-anuncios.js` → ≥3 (definição + usos)
- [ ] Criativos e campanhas abrem o Meta Business em nova aba (manual)
- [ ] Item sem id não quebra (fica não-clicável)
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- "Current state" não casa com o vivo (drift).
- O `ad_id` dos insights não corresponder ao id que o Ads Manager espera (a Meta
  às vezes usa ids diferentes em insights vs. objeto) — se o link abrir o Ads
  Manager mas não selecionar o anúncio, reporte; pode ser preciso usar o id do
  endpoint de objeto (`ads_api.py:99-122` já mapeia thumbnails por `ad["id"]`).

## Maintenance notes

- Se o Plan 005 (janelas) landar, `adCard`/`renderCampaigns` recebem `W` (a janela)
  mas os ids não mudam — links continuam válidos.
- Revisor: confirmar `rel="noopener"` em todos os links externos (segurança).
- O domínio do Ads Manager pode ser `business.facebook.com` ou `adsmanager.facebook.com`;
  ambos resolvem. Mantido `business.facebook.com`.
