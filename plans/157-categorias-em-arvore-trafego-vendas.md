# Plan 157: Tráfego × Vendas deixa de comparar categoria-mãe com categoria-filha

> **Executor instructions**: siga passo a passo, rode toda verificação, pare nas
> "STOP conditions". Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat adf6a29..HEAD -- collector/ga4_analyze.py web/app-gestao.js`
> Divergência com "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (muda o formato de um artefato do collector e a leitura de uma aba)
- **Depends on**: nenhum tecnicamente. A parte de UI fica melhor depois de
  `plans/154-tema-claro-unico.md` e `plans/155-seletor-de-periodo-unico.md`,
  mas não depende deles para funcionar.
- **Category**: bug (de leitura) / direction
- **Planned at**: commit `adf6a29`, 2026-08-03

## Why this matters

A faixa de categorias da aba **Gestão › Tráfego × Vendas** mostra hoje sete
cartões lado a lado, como se fossem comparáveis:

```
masculino   34.337 visitas · 289 vendas · conv 0,84%
outlet      17.263 visitas · 152 vendas · conv 0,88%
oversized   17.120 visitas · 143 vendas · conv 0,84%
feminino    10.426 visitas ·  80 vendas · conv 0,77%
slimfit      5.206 visitas ·  66 vendas · conv 1,27%
street       4.546 visitas ·  50 vendas · conv 1,10%
boxsized     2.195 visitas ·  21 vendas · conv 0,96%
```

Eles **não são comparáveis**. `masculino` é a categoria-MÃE de `oversized`,
`street`, `slimfit` e `boxsized` na Loja Integrada — os mesmos produtos estão
contados nos dois lugares. O cartão de masculino é praticamente o total do
painel: **183 dos 197 produtos** com tráfego caem sob ele. Por isso ele aparece
com muita visita e conversão média baixa — não é um problema da linha masculina,
é a média de tudo.

E o operador está certo no diagnóstico: **"o masculino em si não tem produto"**.
Medido no catálogo real (2026-08-03): dos 183 produtos sob `Masculino`
(id 123080), apenas **13** estão marcados só na categoria-mãe. Os outros 170 vêm
das subcategorias.

O que a tela deveria mostrar, e não mostra: **dentro** de masculino, quais
subcategorias existem e como cada uma converte. O dado está lá:

| Subcategoria de Masculino | produtos com tráfego (30d) |
|---|---|
| Camiseta masculina | 83 |
| Oversized | 77 |
| Impressão digital | 40 |
| Inverno | 24 |
| Jaqueta e Moletom | 23 |
| Street | 17 |
| Camisetas Plus Size | 12 |
| Custom / Basic / moletom / Calças / … | 1–7 |

Depois deste plano a faixa vira uma **árvore**: a mãe é um cabeçalho com o total,
as filhas ficam dentro dela com a conversão de cada uma, e **cada nó mostra o
produto que mais converteu** ali dentro.

## O fato que impede a solução ingênua

A tentação é "tornar as categorias exclusivas". **Não dá.** Medido no catálogo
real, nos 197 produtos com tráfego em 30d:

- categorias da LI por produto: 1 → 2 produtos, 2 → 18, **3 → 61**, 4 → 45,
  5 → 39, 6 → 24, 7 → 8;
- categorias-**topo** distintas por produto: 1 → 2 produtos, **2 → 64**,
  **3 → 69**, 4 → 36, 5 → 22, 6 → 4.

Ou seja: quase todo produto está em 2 ou 3 ramos de topo ao mesmo tempo (uma
camiseta oversized masculina em promoção está em `Masculino`, `Camisetas`,
`Outlet` e `Mais Vendidos`). Nenhum layout torna isso exclusivo — a loja é
marcada assim de propósito.

A saída **não** é forçar exclusividade; é **parar de somar mãe e filha na mesma
fileira** e dizer na tela que a soma das categorias supera o total. O código já
sabe disso (`collector/ga4_analyze.py:202-203` tem o comentário), mas a UI
apresenta como se não soubesse.

## Current state

### O collector achata a árvore em 7 baldes

`collector/ga4_analyze.py:52-60`:

```python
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

`_cat_bucket_map` (`:65-80`) resolve cada categoria olhando o nome dela **e o de
todos os ancestrais** — é por isso que um produto em "Camisetas Oversized" (filha
de "Camisetas") também cai em `masculino` se estiver marcado em alguma categoria
sob Masculino. A árvore real existe e é lida; ela só é **descartada** ao virar
uma lista de 7 strings.

A árvore vem de `loja_api.fetch_categorias()` (`collector/loja_api.py:616-624`),
que devolve `{categoria_id: {nome, pai}}` — **127 nós**, cacheada em
`collector/data/loja_cache.json`. Confirmado 2026-08-03: `Masculino` [123080] tem
29 filhas, `Camisetas` [3278575] tem 8, `Feminino` [461006] tem 22,
`Outlet` [453723] tem 9.

O agregado por categoria sai em `_cross_window` (`:202-214`):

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
    categorias_out = sorted(cats_agg.values(), key=lambda a: -a["views"])
```

Cada linha de `cross` carrega `"cats": prod.get("cats")` (`:168`) — os **nomes de
balde**, não os ids da LI.

Constantes de calibração relevantes (`:31-37`): `MIN_VIEWS = 30` (piso de ruído —
página com menos visitas nem entra), `MIN_SOLD_IMPULSIONAR = 2` ("converte bem"
exige ao menos 2 vendas; 1 venda dá conversão alta e é ruído), `TOP_QUADRANT = 20`.

### O front pinta a fileira plana

`web/app-gestao.js:1209-1217`:

```js
  const cats = w.categorias || [];
  const inCat = (r) => !GA4_CAT || (r.cats || []).includes(GA4_CAT);
  const mv = (w.muito_visto_pouco_vendido || []).filter(inCat);
  const bc = (w.boa_conversao_pouca_visibilidade || []).filter(inCat);
  const cross = (w.cross || []).filter(inCat);
  const catBtns = cats.map((c) => `<button data-cat="${esc(c.categoria)}" class="gcat-btn shrink-0 card rounded-xl px-3 py-2 text-left cursor-pointer hover:ring-1 hover:ring-brand-blue/40 ${GA4_CAT === c.categoria ? 'ring-1 ring-brand-blue bg-brand-blue/10' : ''}">
    <p class="text-xs font-medium text-white">${esc(c.categoria)}</p>
    <p class="text-[11px] text-slate-400 tnum">${nBR(c.views)} visitas · ${nBR(c.sold)} vendas · conv ${c.conv_rate}%</p>
  </button>`).join('');
```

Estado: `GA4_CAT` (`:27`), um nome de balde ou `null`. Ligação em `:1266-1268`.

### Convenções do repo

- `collector/ga4_analyze.py` é **sem rede** e determinístico. Não introduza I/O.
- Comentário em português explicando **por quê**, com a data e o número medido —
  o arquivo inteiro segue esse padrão (veja `:39-51` e `:15-22`). Mantenha.
- No front: `esc()` em tudo que é dado; monta HTML por template string; liga
  listener depois.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Rodar o analisador sem rede | `cd collector && uv run python -c "import ga4_analyze; print('ok')"` | `ok` |
| Regerar `ga4.json` a partir do cache | ver Passo 3 (script de conferência) | JSON novo em disco |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Servidor local | `php -S localhost:8899 -t web` | serve |

> **Não rode `uv run collect.py`** neste plano: ele bate na API da Loja
> Integrada, do GA4 e da Meta, e pode gastar rate-limit. O cache
> `collector/data/loja_cache.json` já tem a árvore; use-o.

## Scope

**In scope**:
- `collector/ga4_analyze.py`
- `collector/test_ga4_arvore.py` (criar)
- `web/app-gestao.js` (só a região `renderTrafego`/`drawTrafego`, linhas ~1143-1271)

**Out of scope**:
- `collector/loja_api.py` — `fetch_categorias()` já devolve o que é preciso.
- `collector/collect.py` — a chamada a `ga4_analyze.analyze()` não muda de forma.
- A chave `categorias` (plana) do `ga4.json`: **continua sendo emitida**. Ver o
  Passo 2 — o front e o JSON são publicados por caminhos diferentes
  (`deploy/deploy-manual.sh` × `deploy/deploy-data.sh`), então trocar o formato
  no lugar quebraria a aba em qualquer ordem de deploy.
- Os quadrantes (`muito_visto_pouco_vendido`, `boa_conversao_pouca_visibilidade`)
  e a calibração de `PV_HI`/`PC_HI`. Não mexa: mudar o corte e mudar a
  apresentação no mesmo PR torna impossível saber qual dos dois mexeu no número.
- `MIN_VIEWS`. O piso de 30 visitas fica.

## Git workflow

- Branch: `advisor/157-categorias-em-arvore`
- Commits: um para o collector + teste, um para o front.

## Steps

### Step 1: Emitir a árvore de categorias no `ga4_analyze.py`

1. Em `_product_maps`, além de `cats` (baldes, que ficam), guarde os **ids da LI
   com ancestrais**:
   ```python
   def _ancestrais(cid: str, categorias: dict) -> list:
       """[cid, pai, avô, …] — até 10 níveis (mesma proteção contra ciclo de
       _cat_bucket_map). Existe para o produto contar no nó em que está marcado E
       em todos os nós acima: é assim que 'Camisetas Oversized' soma em 'Camisetas'."""
       out, cur, hops = [], str(cid), 0
       while cur in categorias and hops < 10:
           out.append(cur)
           cur = str(categorias[cur].get("pai") or "")
           hops += 1
       return out
   ```
   e em `_product_maps`, ao montar `page_to_prod[page]`, acrescente:
   ```python
       cat_ids = sorted({a for cid in (m.get("cats") or []) for a in _ancestrais(cid, categorias or {})})
   ```
   passando `"cat_ids": cat_ids` no dicionário do produto.
2. Em `_cross_window`, propague para a linha do cross (junto de `"cats"`):
   ```python
                     "cat_ids": prod.get("cat_ids") or [],
   ```
3. Depois do bloco `cats_agg` existente (que **fica**), monte a árvore:
   ```python
   def _arvore_categorias(rows: list, categorias: dict) -> list:
       """Agregado por nó da árvore REAL da Loja Integrada, com o produto que mais
       converteu em cada nó.

       Por que existe (2026-08-03): a fileira plana de 7 baldes punha `masculino`
       (183 dos 197 produtos com tráfego) ao lado de `oversized` e `street`, que
       são FILHAS dele — os mesmos produtos contados duas vezes, e a mãe parecendo
       'muita visita, pouca conversão' quando na verdade era a média de tudo.

       NÃO é exclusivo, e não dá para ser: medido no catálogo real, 69 dos 197
       produtos estão em 3 ramos de topo ao mesmo tempo e 64 estão em 2. Quem lê
       precisa saber disso — por isso `soma_supera_total` vai no payload.

       `direto`: produtos marcados NO nó e em nenhuma filha dele. É a resposta a
       'a categoria-mãe em si tem produto?' — em Masculino são 13 de 183."""
       por_no = {}
       for r in rows:
           for cid in r.get("cat_ids") or []:
               a = por_no.setdefault(cid, {"id": cid, "nome": (categorias.get(cid) or {}).get("nome") or cid,
                                           "pai": str((categorias.get(cid) or {}).get("pai") or "") or None,
                                           "produtos": 0, "views": 0, "sold": 0,
                                           "receita": 0.0, "estoque": 0, "direto": 0,
                                           "_cands": []})
               a["produtos"] += 1; a["views"] += r["views"]; a["sold"] += r["sold"]
               a["receita"] += r["receita"]; a["estoque"] += r["estoque"]
               a["_cands"].append(r)

       filhos_de = {}
       for cid in por_no:
           pai = por_no[cid]["pai"]
           if pai:
               filhos_de.setdefault(pai, set()).add(cid)

       for cid, a in por_no.items():
           kids = filhos_de.get(cid, set())
           a["direto"] = sum(1 for r in a["_cands"] if not (set(r.get("cat_ids") or []) & kids))
           # Produto que mais converteu NO nó. O piso de MIN_SOLD_IMPULSIONAR
           # vendas é o mesmo do quadrante "converte bem": com 1 venda, 1 venda em
           # 30 visitas dá 3,3% e vence qualquer campeão real por ruído.
           elegiveis = [r for r in a["_cands"] if r["sold"] >= MIN_SOLD_IMPULSIONAR]
           top = max(elegiveis, key=lambda r: (r["conv_rate"], r["sold"]), default=None)
           a["top_conversao"] = None if top is None else {
               "produto_id": top["produto_id"], "nome": top["nome"], "page": top["page"],
               "views": top["views"], "sold": top["sold"], "conv_rate": top["conv_rate"],
               "estoque": top["estoque"],
           }
           del a["_cands"]

       # nó sem produto não vira linha; ordena por visitas dentro de cada nível
       return sorted(por_no.values(), key=lambda a: -a["views"])
   ```
4. No `return` de `_cross_window`, acrescente as chaves novas **sem tirar as
   antigas**:
   ```python
       arvore = _arvore_categorias(rows, categorias)
       return {"cross": rows, "muito_visto_pouco_vendido": mvpv,
               "boa_conversao_pouca_visibilidade": bcpv, "match": match,
               "categorias": categorias_out,            # plana — mantida p/ front antigo
               "categorias_arvore": arvore,             # plano 157
               "soma_supera_total": {"produtos_no_cross": len(rows),
                                     "soma_produtos_nos_nos": sum(a["produtos"] for a in arvore if a["pai"] is None)},
               "channels": ga4_win.get("channels", [])}
   ```
   `_cross_window` precisa receber `categorias` — acrescente o parâmetro e passe
   em `analyze()` (que já tem a variável, `:226`).

**Verify**: `cd collector && uv run python -c "import ga4_analyze; print('ok')"` → `ok`

### Step 2: Escrever o teste (sem rede)

Crie `collector/test_ga4_arvore.py`, modelado nos testes existentes do collector
(`collector/test_ai_preserva.py` é o padrão: `assert` puro, `__main__`, sem
framework):

```python
"""test_ga4_arvore.py — a árvore de categorias do Tráfego×Vendas. SEM REDE."""
import ga4_analyze as G

CATS = {
    "1": {"nome": "Masculino", "pai": None},
    "2": {"nome": "Oversized", "pai": "1"},
    "3": {"nome": "Street", "pai": "1"},
    "9": {"nome": "Camisetas", "pai": None},
}

def _row(pid, views, sold, cat_ids, conv=None):
    return {"produto_id": pid, "nome": "P" + pid, "page": "/p" + pid, "sku": pid,
            "views": views, "sold": sold, "receita": 0.0,
            "conv_rate": conv if conv is not None else round(sold / views * 100, 2),
            "estoque": 0, "cats": [], "cat_ids": cat_ids}

def teste_mae_soma_filhas():
    rows = [_row("a", 100, 1, ["2", "1"]), _row("b", 100, 3, ["3", "1"])]
    arv = {n["id"]: n for n in G._arvore_categorias(rows, CATS)}
    assert arv["1"]["views"] == 200, arv["1"]
    assert arv["1"]["produtos"] == 2
    assert arv["2"]["views"] == 100 and arv["3"]["views"] == 100

def teste_direto_conta_so_quem_nao_esta_em_filha():
    rows = [_row("a", 100, 2, ["2", "1"]), _row("c", 100, 2, ["1"])]
    arv = {n["id"]: n for n in G._arvore_categorias(rows, CATS)}
    # 'c' está só na mãe; 'a' está numa filha -> direto = 1, não 2
    assert arv["1"]["direto"] == 1, arv["1"]["direto"]

def teste_top_conversao_ignora_uma_venda_so():
    # ruidoso: 1 venda em 20 visitas = 5%; real: 4 vendas em 200 = 2%
    rows = [_row("ruido", 20, 1, ["1"]), _row("real", 200, 4, ["1"])]
    arv = {n["id"]: n for n in G._arvore_categorias(rows, CATS)}
    assert arv["1"]["top_conversao"]["produto_id"] == "real", arv["1"]["top_conversao"]

def teste_no_sem_produto_nao_aparece():
    arv = {n["id"]: n for n in G._arvore_categorias([_row("a", 50, 2, ["9"])], CATS)}
    assert "1" not in arv and "2" not in arv
    assert arv["9"]["produtos"] == 1

def teste_top_conversao_pode_ser_nulo():
    arv = {n["id"]: n for n in G._arvore_categorias([_row("a", 50, 1, ["1"])], CATS)}
    assert arv["1"]["top_conversao"] is None

if __name__ == "__main__":
    for nome, fn in sorted(globals().items()):
        if nome.startswith("teste_"):
            fn(); print("ok", nome)
    print("todos passaram")
```

**Verify**: `cd collector && uv run test_ga4_arvore.py` → 5 linhas `ok` + `todos passaram`

**Verify de mutação (obrigatório)**: troque `MIN_SOLD_IMPULSIONAR` por `1` na
função e rode de novo — `teste_top_conversao_ignora_uma_venda_so` **tem que
falhar**. Desfaça a mutação. Se o teste passar com a mutação, ele não está
testando nada.

### Step 3: Regerar o `ga4.json` a partir do cache e conferir contra o número conhecido

Rode (é leitura de disco, sem rede):

```bash
cd collector && uv run python - <<'PY'
import json, ga4_analyze, pathlib
loja = json.load(open("data/loja_cache.json"))
ga4  = json.load(open("../web/data/ga4.json"))  # só para pegar o ga4_raw se existir
# Se o raw do GA4 não estiver em disco, use o próprio ga4.json já analisado
# apenas para CONFERIR a árvore com dados sintéticos — ver STOP conditions.
print("categorias no cache:", len(loja.get("categorias") or {}))
PY
```

Depois de regerar, confira **estes números medidos em 2026-08-03**, janela 30d:

- nó `Masculino` (id `123080`): `produtos` = **183**, `direto` = **13**
- nó `Camisetas` (id `3278575`): `produtos` = **158**
- filhas de Masculino com produto, top 3 por nº de produtos:
  `Camiseta masculina` (83), `Oversized` (77), `Impressão digital` (40)
- `soma_supera_total.produtos_no_cross` = **197**

**Verify**: os quatro valores acima batem, ou a diferença é explicada por o
catálogo ter mudado desde 03/08 (o que é normal — nesse caso confira a **relação**:
`direto` de Masculino deve ser uma fração pequena de `produtos`, e
`produtos` de Masculino deve ser quase o total do cross).

### Step 4: Trocar a faixa de categorias pela árvore no front

Em `web/app-gestao.js`, `drawTrafego()`:

1. Estado: `GA4_CAT` passa a guardar **id de categoria** (string), não nome de
   balde. Acrescente `let GA4_CAT_ABERTA = null;` (id da mãe expandida).
2. O filtro passa a olhar `cat_ids`, com fallback para o formato antigo:
   ```js
   // `cat_ids` (plano 157) traz o nó E os ancestrais, então filtrar por uma
   // MÃE já inclui as filhas sem precisar caminhar a árvore aqui.
   // O fallback existe porque o ga4.json e o front sobem por caminhos de deploy
   // diferentes: um front novo pode encontrar um JSON antigo.
   const inCat = (r) => !GA4_CAT
     || (r.cat_ids || []).includes(GA4_CAT)
     || (r.cats || []).includes(GA4_CAT);
   ```
3. Substitua `catBtns` por uma árvore de dois níveis. Estrutura alvo (adapte às
   classes do plano 154):
   ```js
   const arv = w.categorias_arvore || [];
   const raizes = arv.filter((n) => !n.pai).slice(0, 8);
   const filhasDe = (id) => arv.filter((n) => n.pai === id).sort((a, b) => b.conv_rate - a.conv_rate);

   const linhaFilha = (n) => `
     <button type="button" data-cat="${esc(n.id)}"
       class="gcat-btn w-full text-left min-h-11 flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-ink-700/40 ${GA4_CAT === n.id ? 'bg-brand-blue/10 ring-1 ring-brand-blue' : ''}">
       <span class="flex-1 min-w-0 text-sm text-slate-200 truncate">${esc(n.nome)}</span>
       <span class="text-[12px] text-slate-500 tnum shrink-0">${nBR(n.views)} visitas · ${nBR(n.sold)} vendas</span>
       <span class="text-sm font-semibold tnum shrink-0 w-16 text-right ${n.conv_rate >= 1 ? 'text-brand-green' : 'text-slate-400'}">${n.conv_rate}%</span>
     </button>
     ${n.top_conversao ? `<p class="pl-3 pb-2 text-[12px] text-slate-500">
        melhor conversão aqui: <a href="${esc(LOJA_URL + n.top_conversao.page)}" target="_blank" rel="noopener noreferrer"
        class="text-slate-300 hover:text-brand-blue underline-offset-2 hover:underline">${esc(n.top_conversao.nome)}</a>
        · ${n.top_conversao.conv_rate}% (${nBR(n.top_conversao.sold)} vendas em ${nBR(n.top_conversao.views)} visitas)</p>` : ''}`;

   const blocoRaiz = (n) => {
     const kids = filhasDe(n.id);
     const aberta = GA4_CAT_ABERTA === n.id;
     return `<div class="card rounded-2xl overflow-hidden">
       <button type="button" data-abre="${esc(n.id)}"
         class="gcat-head w-full text-left min-h-11 flex items-center gap-3 px-4 py-3 hover:bg-ink-700/30">
         <i data-lucide="${aberta ? 'chevron-down' : 'chevron-right'}" class="w-4 h-4 text-slate-500 shrink-0"></i>
         <span class="flex-1 min-w-0 font-medium text-white truncate">${esc(n.nome)}</span>
         <span class="text-[12px] text-slate-500 tnum shrink-0">${nBR(n.produtos)} produtos · ${nBR(n.views)} visitas · ${nBR(n.sold)} vendas</span>
       </button>
       ${aberta ? `<div class="border-t border-line px-1 pb-1">
         ${kids.length ? kids.map(linhaFilha).join('')
                       : '<p class="px-3 py-2 text-sm text-slate-500">Sem subcategoria com tráfego nesta janela.</p>'}
         ${n.direto ? `<button type="button" data-cat="${esc(n.id)}"
            class="gcat-btn w-full text-left min-h-11 flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-ink-700/40 border-t border-line/60">
            <span class="flex-1 text-sm text-slate-400 italic">só em ${esc(n.nome)}, sem subcategoria</span>
            <span class="text-[12px] text-slate-500 tnum">${nBR(n.direto)} produto${n.direto === 1 ? '' : 's'}</span>
          </button>` : ''}
       </div>` : ''}
     </div>`;
   };
   ```
4. **A conversão da mãe não aparece no cabeçalho.** É deliberado: ela é a média
   ponderada das filhas mais o que está solto, e mostrá-la ao lado da conversão
   das filhas recria exatamente a comparação errada que este plano existe para
   apagar. O cabeçalho traz produtos/visitas/vendas — números que **somam** —, e
   a conversão fica onde é comparável.
5. Troque a nota de rodapé da faixa (`:1230`) por:
   ```html
   <p class="text-[12px] text-slate-500 mb-3">
     Um produto pode estar em várias categorias ao mesmo tempo (uma camiseta oversized masculina em
     promoção conta em Masculino, Camisetas e Outlet). Por isso a soma das categorias supera o total
     de <b>${nBR((w.soma_supera_total || {}).produtos_no_cross || cross.length)}</b> produtos com tráfego.
     Só entram produtos com pelo menos 30 visitas na janela.
   </p>
   ```
6. Ligações, no lugar da atual (`:1266-1268`):
   ```js
   document.querySelectorAll('.gcat-head').forEach((b) => b.addEventListener('click', () => {
     GA4_CAT_ABERTA = (GA4_CAT_ABERTA === b.dataset.abre) ? null : b.dataset.abre;
     drawTrafego();
   }));
   document.querySelectorAll('.gcat-btn').forEach((b) => b.addEventListener('click', (e) => {
     if (e.target.closest('a')) return;   // o link do produto campeão não filtra
     GA4_CAT = (GA4_CAT === b.dataset.cat) ? null : b.dataset.cat;
     drawTrafego();
   }));
   ```
7. O botão "Todas" (`#gtraf-cat-clear`) continua; ajuste o rótulo para mostrar o
   **nome** do filtro ativo: `Limpar filtro: <nome do nó>`. Ache o nome em `arv`
   por id — não guarde o nome no estado (ele muda entre janelas).

**Verify**: `node --check web/app-gestao.js` → exit 0
**Verify (navegador)**: `gestao.php?tab=trafego` →
- [ ] as raízes aparecem como cabeçalhos (Masculino, Camisetas, Outlet, …), sem
      percentual de conversão no cabeçalho;
- [ ] clicar em Masculino abre as filhas com a conversão de cada uma;
- [ ] cada filha mostra "melhor conversão aqui: <produto> · X%";
- [ ] existe a linha "só em Masculino, sem subcategoria · 13 produtos";
- [ ] clicar numa filha filtra os quadrantes abaixo, e o contador muda;
- [ ] clicar no link do produto campeão **abre o site** e não filtra;
- [ ] console limpo.

**Verify (fallback)**: renomeie temporariamente `categorias_arvore` para
`categorias_arvore_x` em `web/data/ga4.json`, recarregue e confirme que a aba
**não quebra** (a faixa fica vazia, o resto funciona). Desfaça.

## Test plan

- **Novo**: `collector/test_ga4_arvore.py`, 5 casos — soma mãe⊇filha, `direto`
  não conta quem está em filha, `top_conversao` ignora produto de 1 venda, nó sem
  produto não aparece, `top_conversao` pode ser nulo. Modelo estrutural:
  `collector/test_ai_preserva.py`.
- **Mutação obrigatória** (Passo 2): baixar `MIN_SOLD_IMPULSIONAR` para 1 tem de
  quebrar um teste.
- **Conferência contra dado real** (Passo 3): os 4 números medidos em 2026-08-03.
- **Navegador** (Passo 4), incluindo o teste de fallback com o JSON antigo.

## Done criteria

- [ ] `cd collector && uv run test_ga4_arvore.py` → todos passam
- [ ] Mutação de `MIN_SOLD_IMPULSIONAR` quebra o teste (registre no PR) e foi desfeita
- [ ] `cd collector && uv run python -c "import ga4_analyze"` → sem erro
- [ ] `ga4.json` regerado contém `categorias_arvore` **e** `categorias`
- [ ] `python3 -c "import json;d=json.load(open('web/data/ga4.json'));a=d['windows']['30d']['categorias_arvore'];m=[n for n in a if n['id']=='123080'][0];print(m['produtos'],m['direto'])"` → dois números, com `direto` << `produtos`
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] Checklist de navegador do Passo 4 preenchida no PR, incluindo o fallback
- [ ] `git status` sem arquivo fora do escopo
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- `collector/data/loja_cache.json` não tiver a chave `categorias`, ou tiver menos
  de 100 nós. Sem a árvore, este plano não roda — e buscá-la exige rede, que
  está fora de escopo.
- O `ga4_raw` (tráfego cru do GA4) não estiver em disco e não houver como
  regerar o `ga4.json` sem rede. Nesse caso **pare no Passo 3**: entregue o
  collector + testes (que são sintéticos e passam) e reporte que a conferência
  contra dado real precisa de uma coleta, que é decisão do operador.
- Depois da mudança, o nó `Masculino` aparecer com `direto` ≈ `produtos`. Isso
  contradiz a medição de 03/08 (13 de 183) e significa que `_ancestrais` ou o
  cálculo de `direto` está errado — não "ajuste o número", investigue.
- Você concluir que precisa tornar as categorias exclusivas para a tela fechar.
  Não precisa, e não dá (ver "O fato que impede a solução ingênua"). Reporte o
  que te levou lá.
- `w.categorias_arvore` vier vazio com `w.cross` cheio.

## Maintenance notes

- **A chave plana `categorias` fica órfã** assim que o front novo estiver em
  produção nos dois canais de deploy. Removê-la é um follow-up de uma linha no
  collector + o fallback do front — faça só depois de confirmar em
  painelemaus.site que a árvore aparece.
- **O que o revisor deve olhar**: (1) que o cabeçalho da categoria-mãe **não**
  mostra conversão — é o coração do plano; (2) que `direto` é calculado contra os
  filhos que **existem no agregado**, não contra a árvore inteira (nó sem
  produto não deve descontar ninguém); (3) que o link do produto campeão não
  dispara o filtro (`e.target.closest('a')`).
- **`BUCKETS` continua existindo** e alimentando `cats`. Ele ainda serve para o
  fallback e para qualquer consumidor externo do `ga4.json`. Quando a árvore
  estiver consolidada, `BUCKETS` vira candidato a remoção — mas aí some também o
  fallback, então é decisão consciente.
- **Nós de ruído**: a árvore real tem `Teste`, `CATEGORIA VITRINE (TESTE)`,
  `2022`, `7anos`, `Livross`. Este plano os deixa passar (aparecem se tiverem
  produto com tráfego) e corta o nível 1 nos 8 primeiros por visitas. Se o
  operador reclamar do ruído, o lugar de resolver é uma lista de ids ocultos no
  `ga4_analyze.py` — **não** uma heurística de nome.
