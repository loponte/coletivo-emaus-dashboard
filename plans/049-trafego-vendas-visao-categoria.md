# Plan 049: Tráfego × Vendas — visão por CATEGORIA (oversized · slimfit · street · boxsized · masculino · feminino · outlet)

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte — não improvise. Ao terminar, atualize
> a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 3f5299d..HEAD -- collector/loja_api.py collector/ga4_analyze.py web/app-gestao.js`
> Divergência com os excertos de "Current state" = STOP. (Se o Plano 048 já rodou,
> `app-gestao.js` TERÁ mudado — releia `drawTrafego` no vivo antes de seguir; o
> que não pode divergir é o contrato descrito aqui.)

## Status

- **Priority**: P1 (pedido do Jacob Jun, 06/07/2026: "um nível acima, categoria")
- **Effort**: M
- **Risk**: MED (depende do mapeamento categoria-LI → bucket; risco de classificar errado)
- **Depends on**: 048 (layout da aba; mesmo arquivo), Plano 040 (DONE)
- **Category**: feature (analytics)
- **Planned at**: commit `3f5299d`, 2026-07-06

## Why this matters

O cruzamento tráfego×vendas hoje é POR PRODUTO. O Jacob pediu **um nível acima**:
agregar por categoria — **oversized, slimfit, street, boxsized, masculino,
feminino, outlet** — para enxergar qual LINHA recebe tráfego e não converte (ou
converte e merece verba), antes de descer ao produto. No GA4 as páginas de
categoria existem (`/outlet`, `/camisetas-oversized`, `/colecao-inverno-2026`…),
mas o valor está em **agregar os PRODUTOS por categoria**, não em olhar a página
de vitrine — a vitrine entra como métrica secundária.

## Current state

- `collector/loja_api.py` — `fetch_catalog()` grava por produto:
  `{"nome", "sku", "cheio", "promocional", "ativo", "apelido"}` (o `apelido` foi
  adicionado no Plano 040). **Não guarda categorias.** O objeto `produto/` da LI
  tem o campo `categorias` (lista de URIs `/api/v1/categoria/<id>`) — o editor de
  produto já usa isso no front (`web/app-gestao.js` `abrirEditor`/`carregarCatsMarcas`,
  que lista `categoria/?limit=200` com `id`/`nome`/`categoria_pai`).
- `collector/ga4_analyze.py:56-74` — `_product_maps(catalog)` monta
  `page_to_prod` (página → {produto_id, nome, sku, ativo}) a partir do catálogo.
- `ga4_analyze._cross_window()` (77-146) monta as linhas do cross:
  `{produto_id, nome, sku, ativo, page, views, sold, receita, conv_rate, estoque, pv, pc, ...}`.
- `web/app-gestao.js` `drawTrafego()` — renderiza quadrantes + tabela "Todos os
  produtos" a partir de `GA4.windows[GA4_WIN]`.
- Buckets pedidos pelo Jacob (mensagem 06/07/2026, verbatim): *oversized, slimfit,
  street, boxsized, masculino, feminino, outlet*. Não são mutuamente exclusivos
  (uma camiseta pode ser oversized E masculina E estar no outlet).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe Py | `cd collector && uv run python -c "import loja_api, ga4_analyze"` | exit 0 |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Categorias da LI (nomes reais) | `cd collector && uv run python -c "import loja_api; import json; print(json.dumps(loja_api._get('categoria/?limit=200')[1], ensure_ascii=False)[:3000])"` — se `_get` não existir com esse nome, ache o helper HTTP em `loja_api.py` e use-o | lista de categorias com `id`/`nome` |
| Coleta | `cd collector && uv run collect.py --only-loja --no-ai && uv run collect.py --only-ga4 --no-ai` | regenera `loja.json` e `ga4.json` |
| Saída | `jq '.windows["30d"].categorias' web/data/ga4.json` | array de buckets com números |

## Scope

**In scope**:
- `collector/loja_api.py` — `fetch_catalog()` passa a gravar `cats` (ids de categoria do produto).
- `collector/ga4_analyze.py` — mapa id-categoria → bucket, `cats` em cada linha do
  cross e agregado `categorias` por janela.
- `web/app-gestao.js` — cards/chips de categoria na aba Tráfego + filtro por bucket.
- `plans/README.md` — status.

**Out of scope**:
- Editar categorias de produto na LI (painel é somente leitura de produto — decisão 2026-07-06).
- Páginas de vitrine no cross por produto (continuam fora; entram só como métrica
  secundária opcional do Step 4).
- Orgânico/Anúncios.

## Git workflow

- Branch: `advisor/049-trafego-categorias`
- Commits: `feat(collector): categorias no catálogo`, `feat(ga4): agregado por categoria`, `feat(gestao): visão por categoria no Tráfego×Vendas`.
- Sem push/PR sem o operador.

## Steps

### Step 1 (INVESTIGAÇÃO): categorias reais da LI e o mapa → bucket

1. Rode o comando "Categorias da LI" acima e liste os `nome` distintos.
2. Confirme que o objeto de LISTA `produto/?limit=5` traz o campo `categorias`
   por produto (URIs). Se a lista NÃO trouxer (só o detalhe traz), veja o STOP.
3. Escreva o mapa nome-de-categoria → bucket como constante em `ga4_analyze.py`.
   Ponto de partida (case-insensitive, por substring no nome da categoria):

```python
# Buckets do Jacob (2026-07-06). Não-exclusivos: um produto pode cair em vários.
BUCKETS = {
    "oversized": ("oversized",),
    "slimfit":   ("slim",),
    "street":    ("street",),
    "boxsized":  ("box",),          # "boxy sized" / "box sized"
    "masculino": ("masculin",),
    "feminino":  ("feminin",),
    "outlet":    ("outlet",),
}
```

4. Valide o mapa contra os nomes reais do passo 1: cada bucket precisa casar com
   ≥1 categoria da LI **ou** ser coberto pelo fallback de nome de produto (Step 3.3).
   Registre num comentário quais categorias reais caíram em cada bucket.

**Verify**: comentário no topo de `ga4_analyze.py` com o resultado (ex.
`# outlet ← "Outlet"; oversized ← "Camisetas Oversized", ...`).

**STOP** se: (a) a LISTA `produto/` não trouxer `categorias` (aí cada produto
exigiria 1 GET de detalhe — ~400 chamadas por coleta; pare e proponha alternativa
ao operador: cache incremental ou heurística por nome apenas); (b) algum bucket
não casar com nenhuma categoria E o fallback por nome também não cobrir — reporte
o bucket órfão em vez de inventar regex.

### Step 2: Collector — `cats` no catálogo

Em `loja_api.fetch_catalog()`, junto dos campos existentes, grave os ids:

```python
cat[pid] = {..., "apelido": ...,
            "cats": [u.rstrip("/").rsplit("/", 1)[-1] for u in (p.get("categorias") or [])]}
```

E garanta que a coleta salva também o dicionário id→nome das categorias uma vez
por run (ex. `raw["categorias"] = {id: nome}` via `categoria/?limit=200`), para o
`ga4_analyze` não depender de rede. Siga o molde de tolerância do próprio
`fetch_catalog` (falhou → lista vazia, nunca derruba o pipeline).

**Verify**: `uv run collect.py --only-loja --no-ai`;
`jq '[.catalog[] | select(.cats and (.cats|length>0))] | length' <arquivo-raw-ou-loja.json>` —
confirme ONDE o catálogo é persistido (o `catalog` vive no raw que `run_ga4`
recebe; cheque `collect.py` `run_loja`/`run_ga4` para o caminho exato) e que a
maioria dos produtos tem ≥1 categoria.

### Step 3: `ga4_analyze` — bucket por linha + agregado por janela

1. `_product_maps()` passa a incluir `cats` (ids) em `page_to_prod[page]`.
2. Em `analyze()`, resolva id→nome (do `raw["categorias"]`) e id→buckets via
   `BUCKETS`; em `_cross_window()`, cada linha do cross ganha
   `"cats": ["oversized", "masculino", ...]` (buckets, não ids).
3. **Fallback por nome/slug** quando o produto não tem categoria mapeada: aplique
   as mesmas substrings de `BUCKETS` sobre `nome + " " + page` do produto
   (ex. "CAMISETA BOXY SIZED BRASIL" → boxsized). Marque essas linhas com
   `"cats_fonte": "nome"` para auditoria.
4. Agregado por janela, depois de montar `rows`:

```python
cats_agg = {}
for r in rows:
    for c in r.get("cats") or []:
        a = cats_agg.setdefault(c, {"categoria": c, "produtos": 0, "views": 0,
                                    "sold": 0, "receita": 0.0, "estoque": 0})
        a["produtos"] += 1; a["views"] += r["views"]; a["sold"] += r["sold"]
        a["receita"] += r["receita"]; a["estoque"] += r["estoque"]
for a in cats_agg.values():
    a["conv_rate"] = round(a["sold"] / a["views"] * 100, 2) if a["views"] else 0.0
    a["receita"] = round(a["receita"], 2)
```

   Publique `"categorias": sorted(cats_agg.values(), key=lambda a: -a["views"])`
   dentro de cada janela (retorno de `_cross_window`). Documente no docstring:
   **buckets não-exclusivos — as somas entre categorias ultrapassam o total**.

**Verify**: `uv run collect.py --only-ga4 --no-ai`;
`jq '.windows["30d"].categorias' web/data/ga4.json` → ~7 buckets com
`views/sold/conv_rate/produtos`; `jq '[.windows["30d"].cross[] | select(.cats == null or (.cats|length==0))] | length'`
→ poucos órfãos (< 30% do cross; senão o mapa está fraco — volte ao Step 1).

### Step 4: Front — categorias no topo da aba + filtro

Em `web/app-gestao.js` `drawTrafego()` (o layout pós-048):

1. Entre a barra de período e os quadrantes, renderize os buckets como cards
   compactos horizontais (scrolláveis no mobile):

```html
<div class="flex gap-2 overflow-x-auto pb-1 mb-3" id="gtraf-cats">
  <!-- um por bucket: -->
  <button data-cat="oversized" class="gcat-btn shrink-0 card rounded-xl px-3 py-2 text-left cursor-pointer hover:ring-1 hover:ring-brand-blue/40">
    <p class="text-xs font-medium text-white">oversized</p>
    <p class="text-[11px] text-slate-400 tnum">12.4k visitas · 38 vendas · conv 0,31%</p>
  </button>
</div>
```

   Ative o estado selecionado com anel/preenchimento azul (mesma linguagem dos
   `pf-btn` de Produtos, app-gestao.js:376-379).
2. Clicar num bucket → filtra os quadrantes e a tabela "Todos" para linhas cujo
   `cats` contém o bucket; clicar de novo (ou num botão "todas") limpa. Estado:
   `let GA4_CAT = null;` junto de `GA4_WIN`.
3. No modo intervalo custom (Plano 048), o filtro por bucket também se aplica
   (as linhas client-side herdam `cats` do cross de 90d pelo `produto_id`).
4. Rodapé da faixa: nota curta `"categorias não são exclusivas — um produto pode
   contar em mais de uma"`.
5. (Opcional, só se sobrar) vitrine: linha discreta com views das páginas de
   listagem (`/outlet`, `/camisetas-oversized`…) se estiverem em
   `GA4.windows[w]` — hoje as páginas de vitrine NÃO entram no cross
   (`_cross_window` só casa páginas de produto), então isso exigiria expor
   `pages` cru; **pule** se exigir mais que ler um campo já publicado.

**Verify**: `node --check web/app-gestao.js` ok; local: cards de categoria
aparecem com números coerentes (soma manual de 1 bucket pequeno bate); clicar
filtra tudo; mobile 390px: a faixa rola horizontal sem estourar a página.

## Test plan

Sem suíte formal. Gates por step + conferência manual: escolher 1 produto
conhecido (ex. "CAMISETA BOXY SIZED BRASIL") e confirmar que cai em `boxsized`
(e nos demais buckets esperados); somar `views` das linhas de um bucket no
console e bater com o card.

## Done criteria

- [x] `jq '.windows["30d"].categorias | length' web/data/ga4.json` ≥ 5 — **7 buckets confirmados com coleta real** (2026-07-06): masculino(194), outlet(80), oversized(79), boxsized(15), feminino(52), slimfit(44), street(17)
- [x] < 30% das linhas do cross sem bucket; linhas com fallback marcadas `cats_fonte:"nome"` — **2,9% confirmado** (6/208 sem bucket; 1 via fallback por nome)
- [x] Cards de categoria renderizam e filtram quadrantes + tabela (e o modo intervalo, se 048 já landou)
- [x] Nota de "não-exclusivas" visível na UI e no docstring do collector
- [x] `node --check` / `uv run python -c "import loja_api, ga4_analyze"` ok
- [x] `git status` sem arquivos fora do escopo; `plans/README.md` atualizado

## STOP conditions

- Lista `produto/` sem campo `categorias` (Step 1) — não faça ~400 GETs de
  detalhe por conta própria; reporte.
- Bucket do Jacob sem correspondência em categoria nem em nome de produto —
  reporte o órfão (pode ser que a loja ainda não use essa categoria).
- Cross com > 30% de órfãos após fallback — o mapa está errado; pare.
- Drift: `fetch_catalog` ou `_product_maps`/`_cross_window` mudaram de forma que
  os excertos não casam — releia e reporte.

## Maintenance notes

- O mapa `BUCKETS` é manutenção manual: se o Jacob criar uma linha nova (ex.
  "infantil"), é 1 entrada no dict + nada no front (os cards são data-driven).
- Se a LI renomear categorias, o fallback por nome segura parcialmente — o
  campo `cats_fonte` diz quanto do cross está vivendo de fallback (vigie).
- Revisor: cheque a honestidade das somas (buckets sobrepostos) e que nenhuma
  chamada nova por-produto foi adicionada à coleta (custo/cota).
