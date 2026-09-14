"""
ga4_analyze.py — Cruza tráfego do GA4 (views/sessões/usuários por página) com vendas da
Loja Integrada, por produto e por janela (Planos 040/269). SEM REDE.

Chave de junção (validada no spike 2026-07-03): o `pagePath` do GA4 é o `apelido` do
produto-PAI na Loja (ex. '/camiseta-boxy-sized-brasil-verde'). As vendas vêm por VARIAÇÃO
(sku 'BASE-tam', ex. '7DKASEKNT-m'); sobem ao pai pelo base-SKU (== sku do pai). O GA4 NÃO
tem conversão/compra (ecommerce não instrumentado na loja) → o 'vendido' vem da Loja e o
`conv_rate` é um PROXY (vendas por 100 visitas), não a conversão real do GA4.

Quadrantes:
  muito_visto_pouco_vendido        → views alto + conv baixo  → revisar PREÇO/página/foto
  boa_conversao_pouca_visibilidade → conv alto + views baixo  → dar PALCO/verba (caso 'Trinity')

CALIBRAÇÃO (2026-07-03, com dado real): em vez de percentis fixos de valor (frágeis à
inflação de zeros — ~46% dos produtos vendem 0 no período), cada produto recebe o
percentil-RANK de views (`pv`) e de conversão (`pc`) DENTRO da janela (0..1). Isso separa
naturalmente vendedores de não-vendedores (todo zero-seller cai em pc≈0). Os quadrantes usam
um split por mediana (pv/pc ≷ 0.5 com margem) e as listas são RANQUEADAS por um score e
limitadas (curadoria acionável p/ o gerente de ads), não uma fronteira binária arbitrária:
  score_revisar     = pv * (1 - pc)   # muito visto E pouco vendido
  score_impulsionar = pc * (1 - pv)   # converte bem E pouco visto  → "o que jogar como anúncio"
"""
from __future__ import annotations
import bisect
import re

import loja_analyze

# --- Calibração dos quadrantes (percentil-RANK 0..1 dentro da janela). Ajustável. ---
PV_HI = 0.60         # "muito visto": rank de views >= isto (top ~40% de tráfego)
PV_LO = 0.40         # "pouca visibilidade": rank de views <= isto
PC_HI = 0.60         # "boa conversão": rank de conv >= isto (vendedores reais)
PC_LO = 0.40         # "pouco vendido": rank de conv <= isto (inclui zero-sellers)
MIN_SOLD_IMPULSIONAR = 2  # "converte bem" exige >= 2 vendas (1 venda = conv alta mas ruído)
TOP_QUADRANT = 20    # cap de cada lista de quadrante (curadoria — o front mostra o topo)
MIN_VIEWS = 30       # piso de ruído: página de produto com menos views que isto não entra
TOP_PAGINAS_POR_CANAL = 30  # Plano 280: cauda de ~760 páginas/canal não cabe no ga4.json nem no drawer

# Buckets do Jacob (2026-07-06, verbatim). NÃO-exclusivos: um produto pode cair em vários
# (ex. "Oversized feminino" conta em oversized E feminino). Substring case-insensitive sobre
# o NOME da categoria e de todos os seus ANCESTRAIS (categoria_pai) — produtos costumam ser
# marcados com uma categoria-FOLHA (ex. "CAMISETAS" sob "Outlet"), não com o nó de topo, então
# só o nome próprio da categoria sub-cobre "outlet"/"masculino"/"feminino".
# Validado contra as 127 categorias reais da LI (2026-07-06):
#   oversized  ← "Oversized"(10758551) · "Oversized feminino"(10758600) · "Camisetas Oversized"(22992593)
#   slimfit    ← "Camisetas SlimFit"(22993046)
#   street     ← "Street"(24167855) · "Camiseta Street"(24167854)
#   boxsized   ← "Camisetas Boxy sized"(23302875)                              [substring "box"]
#   masculino  ← "Masculino"(123080, topo) + toda a árvore sob ele (ancestral) [substring "masculin"]
#   feminino   ← "Feminino"(461006, topo) + toda a árvore sob ele (ancestral)  [substring "feminin"]
#   outlet     ← "Outlet"(453723, topo) + toda a árvore sob ele (ancestral)
BUCKETS = {
    "oversized": ("oversized",),
    "slimfit":   ("slim",),
    "street":    ("street",),
    "boxsized":  ("box",),          # "boxy sized" / "box sized"
    "masculino": ("masculin",),
    "feminino":  ("feminin",),
    "outlet":    ("outlet",),
}

_SUFFIX = re.compile(r"-[a-z0-9]{1,3}$", re.I)   # sufixo de variação de tamanho: -p/-m/-g/-gg


def _cat_bucket_map(categorias: dict) -> dict:
    """{categoria_id: [buckets]} — resolve cada categoria contra BUCKETS olhando o nome dela
    e o de todos os ancestrais (categoria_pai encadeado), até 10 níveis (proteção contra ciclo)."""
    out = {}
    for cid, c in (categorias or {}).items():
        names, cur, hops = [], cid, 0
        while cur and hops < 10:
            node = (categorias or {}).get(cur)
            if not node:
                break
            names.append((node.get("nome") or "").lower())
            cur = node.get("pai")
            hops += 1
        blob = " ".join(names)
        out[cid] = [b for b, subs in BUCKETS.items() if any(s in blob for s in subs)]
    return out


def _ancestrais(cid: str, categorias: dict) -> list:
    """[cid, pai, avô, …] — até 10 níveis (mesma proteção contra ciclo de _cat_bucket_map).

    Existe para o produto contar no nó em que está marcado E em todos os nós acima:
    é assim que "Camisetas Oversized" soma em "Camisetas". Sem isso, a categoria-mãe
    só teria os produtos marcados DIRETAMENTE nela — 13 de 183, em Masculino."""
    out, cur, hops = [], str(cid), 0
    while cur in categorias and hops < 10:
        out.append(cur)
        cur = str(categorias[cur].get("pai") or "")
        hops += 1
    return out


def _fallback_buckets(nome: str, page: str) -> list:
    """Sem categoria mapeada: tenta pelas mesmas substrings no nome/slug do produto (Plano 049)."""
    blob = (str(nome or "") + " " + str(page or "")).lower()
    return [b for b, subs in BUCKETS.items() if any(s in blob for s in subs)]


def _norm_page(s: str) -> str:
    """Normaliza pagePath/apelido p/ casar: minúsculo, sem query/âncora, sem barra final, com barra inicial."""
    if not s:
        return ""
    s = str(s).split("?")[0].split("#")[0].strip().lower().rstrip("/")
    if s and not s.startswith("/"):
        s = "/" + s
    return s


def _base_sku(sku: str) -> str:
    return _SUFFIX.sub("", sku or "")


def _product_maps(catalog: dict, categorias: dict | None = None):
    """Do catálogo → (page→produto-pai, base-sku→page). Só produtos-PAI (apelido começa com '/').
    `cats` (Plano 049): buckets resolvidos via categoria (id→bucket, com ancestrais); sem
    categoria mapeada, cai no fallback por nome/slug (`cats_fonte`="nome" para auditoria)."""
    cat_bucket = _cat_bucket_map(categorias or {})
    page_to_prod, basesku_to_page = {}, {}
    for pid, m in catalog.items():
        if not isinstance(m, dict):
            continue
        ap = m.get("apelido") or ""
        if not ap.startswith("/"):
            continue  # variação/rascunho sem página própria (apelido lixo)
        page = _norm_page(ap)
        if not page:
            continue
        nome = (m.get("nome") or "").strip()
        cats = sorted({b for cid in (m.get("cats") or []) for b in cat_bucket.get(str(cid), [])})
        cats_fonte = "categoria"
        if not cats:
            cats = _fallback_buckets(nome, page)
            cats_fonte = "nome" if cats else None
        # Plano 157: os ids REAIS da LI, com ancestrais. `cats` (os 7 baldes planos)
        # continua para o fallback do front e para consumidores externos do ga4.json.
        cat_ids = sorted({a for cid in (m.get("cats") or [])
                          for a in _ancestrais(str(cid), categorias or {})})
        page_to_prod[page] = {"produto_id": str(pid), "nome": nome or "(produto)",
                              "sku": m.get("sku") or "", "ativo": bool(m.get("ativo")),
                              "cats": cats, "cats_fonte": cats_fonte, "cat_ids": cat_ids}
        base = _base_sku(m.get("sku") or "")
        if base:
            basesku_to_page.setdefault(base, page)
    return page_to_prod, basesku_to_page


def _arvore_categorias(rows: list, categorias: dict) -> list:
    """Agregado por nó da árvore REAL da Loja Integrada, com o produto que mais
    converteu em cada nó.

    POR QUE EXISTE (medido em 2026-08-03): a fileira plana de 7 baldes punha
    `masculino` — 183 dos 197 produtos com tráfego — ao lado de `oversized` e
    `street`, que são FILHAS dele. Os mesmos produtos contados duas vezes, e a mãe
    aparecendo como "muita visita, pouca conversão" quando na verdade era a média
    de tudo. O operador descreveu o sintoma assim: "o masculino em si não tem
    produto" — e está certo: só 13 dos 183 estão marcados apenas na mãe.

    NÃO é exclusivo, e não dá para ser: dos 197 produtos, 69 estão em 3 ramos de
    topo ao mesmo tempo e 64 em 2 (uma camiseta oversized masculina em promoção É
    Masculino, Camisetas e Outlet). Quem lê precisa saber disso — por isso o
    payload carrega `soma_supera_total`.

    `direto`: produtos marcados NO nó e em nenhuma filha dele. É a resposta a
    "a categoria-mãe em si tem produto?"."""
    por_no: dict = {}
    for r in rows:
        for cid in r.get("cat_ids") or []:
            a = por_no.setdefault(cid, {
                "id": cid, "nome": (categorias.get(cid) or {}).get("nome") or cid,
                "pai": str((categorias.get(cid) or {}).get("pai") or "") or None,
                "produtos": 0, "views": 0, "sold": 0, "receita": 0.0, "estoque": 0,
                "direto": 0, "_cands": []})
            a["produtos"] += 1
            a["views"] += r["views"]
            a["sold"] += r["sold"]
            a["receita"] += r["receita"]
            a["estoque"] += r["estoque"]
            a["_cands"].append(r)

    # filhos que de fato TÊM produto — nó vazio não deve descontar ninguém do `direto`
    filhos_de: dict = {}
    for cid, a in por_no.items():
        if a["pai"]:
            filhos_de.setdefault(a["pai"], set()).add(cid)

    for cid, a in por_no.items():
        kids = filhos_de.get(cid, set())
        a["direto"] = sum(1 for r in a["_cands"] if not (set(r.get("cat_ids") or []) & kids))
        a["conv_rate"] = round(a["sold"] / a["views"] * 100, 2) if a["views"] else 0.0
        a["receita"] = round(a["receita"], 2)
        # Produto que mais converteu NO nó. O piso de MIN_SOLD_IMPULSIONAR vendas é o
        # mesmo do quadrante "converte bem": com 1 venda, 1 em 30 visitas dá 3,3% e
        # vence qualquer campeão real por puro ruído.
        elegiveis = [r for r in a["_cands"] if r["sold"] >= MIN_SOLD_IMPULSIONAR]
        top = max(elegiveis, key=lambda r: (r["conv_rate"], r["sold"]), default=None)
        a["top_conversao"] = None if top is None else {
            "produto_id": top["produto_id"], "nome": top["nome"], "page": top["page"],
            "views": top["views"], "sold": top["sold"], "conv_rate": top["conv_rate"],
            "estoque": top["estoque"]}
        del a["_cands"]

    return sorted(por_no.values(), key=lambda a: -a["views"])


def _canais_paginas(ga4_win: dict, page_to_prod: dict) -> dict:
    """Plano 280: {canal GA4: {paginas_total, paginas[top N por sessões]}}. Normaliza a página
    (query/âncora/barra final fora — mesma régua do cross) e casa produto pela mesma
    `page_to_prod`. `sessoes` é por página e NÃO soma o total do canal (uma sessão vê várias
    páginas); `paginas_total` conta as páginas distintas ANTES do corte, para a tela dizer
    "top 30 de 761" em vez de fingir que a lista é tudo."""
    por_canal: dict = {}
    for r in ga4_win.get("channel_pages", []) or []:
        canal = str(r.get("channel") or "")
        bruto = str(r.get("page_path") or "")
        # `_norm_page` tira a barra final, então a home ("/", "/?utm=x") sai como "". No cross
        # isso é inócuo (home não é produto), aqui NÃO: "/" é a página nº 1 de Direct e de
        # Organic Search (992 sessões em 7d, medido 14/09). Devolvemos a barra.
        pg = _norm_page(bruto) or ("/" if bruto.strip() else "")
        if not canal or not pg:
            continue
        m = por_canal.setdefault(canal, {}).setdefault(pg, {"page": pg, "views": 0, "sessoes": 0, "usuarios": 0})
        m["views"] += int(r.get("views") or 0)
        m["sessoes"] += int(r.get("sessoes") or 0)
        m["usuarios"] += int(r.get("usuarios") or 0)
    out: dict = {}
    for canal, paginas in por_canal.items():
        rows = sorted(paginas.values(), key=lambda m: (-m["sessoes"], -m["views"], m["page"]))
        top = rows[:TOP_PAGINAS_POR_CANAL]
        for m in top:
            p = page_to_prod.get(m["page"])
            m["produto"] = None if not p else {"produto_id": p["produto_id"], "nome": p["nome"], "sku": p["sku"]}
        out[canal] = {"paginas_total": len(rows), "paginas": top}
    return out


def _cross_window(ga4_win: dict, sold_win: dict, page_to_prod: dict, basesku_to_page: dict,
                  stock_by_page: dict, categorias: dict | None = None) -> dict:
    # 1) métricas por página normalizada (Plano 269: RAW antigo cai em zero nas novas)
    views_by_page: dict = {}
    for r in ga4_win.get("pages", []):
        pg = _norm_page(r.get("page_path"))
        if pg:
            b = views_by_page.setdefault(pg, {"views": 0, "sessoes": 0, "usuarios": 0})
            b["views"] += int(r.get("views") or 0)
            b["sessoes"] += int(r.get("sessoes") or 0)
            b["usuarios"] += int(r.get("usuarios") or 0)

    # 2) vendas por página: cada variação vendida → base-sku → page do produto-pai
    sold_by_page: dict = {}
    sold_items = sold_mapped = 0
    for _pid, v in sold_win.items():
        sold_items += 1
        page = basesku_to_page.get(_base_sku(v.get("sku") or ""))
        if not page:
            continue
        sold_mapped += 1
        b = sold_by_page.setdefault(page, {"qty": 0.0, "receita": 0.0})
        b["qty"] += float(v.get("qty") or 0)
        b["receita"] += float(v.get("receita") or 0)

    # 3) linhas do cross: só páginas de PRODUTO (casam catálogo) com views acima do piso
    rows = []
    for page, prod in page_to_prod.items():
        metricas = views_by_page.get(page, {"views": 0, "sessoes": 0, "usuarios": 0})
        views = metricas["views"]
        if views < MIN_VIEWS:
            continue
        s = sold_by_page.get(page, {"qty": 0.0, "receita": 0.0})
        sold = int(s["qty"])
        conv = round(sold / views * 100, 2) if views else 0.0   # vendas por 100 visitas (PROXY)
        rows.append({"produto_id": prod["produto_id"], "nome": prod["nome"], "sku": prod["sku"],
                     "ativo": prod["ativo"], "page": page, "views": views,
                     "sessoes": metricas["sessoes"], "usuarios": metricas["usuarios"], "sold": sold,
                     "receita": round(s["receita"], 2), "conv_rate": conv,
                     "estoque": int(stock_by_page.get(page, 0)),   # decide preço vs. esgotado
                     "cats": prod.get("cats") or [], "cats_fonte": prod.get("cats_fonte"),
                     "cat_ids": prod.get("cat_ids") or []})

    # 4) percentil-RANK (0..1) de views/conv na janela → scores → quadrantes ranqueados+cap
    n = len(rows)
    if n:
        sv = sorted(r["views"] for r in rows)
        sc = sorted(r["conv_rate"] for r in rows)
        denom = max(n - 1, 1)
        for r in rows:
            pv = bisect.bisect_left(sv, r["views"]) / denom   # menor/zero → 0 ; maior → ~1
            pc = bisect.bisect_left(sc, r["conv_rate"]) / denom  # zero-seller → pc≈0
            r["pv"], r["pc"] = round(pv, 3), round(pc, 3)
            r["score_revisar"] = round(pv * (1 - pc), 4)
            r["score_impulsionar"] = round(pc * (1 - pv), 4)
            if pv >= PV_HI and pc <= PC_LO:
                r["quadrante"] = "muito_visto_pouco_vendido"
            elif pc >= PC_HI and pv <= PV_LO and r["sold"] >= MIN_SOLD_IMPULSIONAR:
                r["quadrante"] = "boa_conversao_pouca_visibilidade"
            else:
                r["quadrante"] = None

    rows.sort(key=lambda r: r["views"], reverse=True)
    mvpv = sorted((r for r in rows if r.get("quadrante") == "muito_visto_pouco_vendido"),
                  key=lambda r: r["score_revisar"], reverse=True)[:TOP_QUADRANT]
    bcpv = sorted((r for r in rows if r.get("quadrante") == "boa_conversao_pouca_visibilidade"),
                  key=lambda r: r["score_impulsionar"], reverse=True)[:TOP_QUADRANT]
    match = {
        "paginas_ga4_com_views": len(views_by_page),
        "produtos_casados": len(rows),
        "vendas_itens": sold_items,
        "vendas_casadas": sold_mapped,
        "vendas_casadas_pct": round(sold_mapped / sold_items * 100, 1) if sold_items else None,
    }

    # 5) agregado por CATEGORIA/bucket (Plano 049) — NÃO-exclusivo: um produto com 2 buckets
    # soma nos 2; a soma das categorias pode superar o total de `rows`. Curadoria por Jacob Jun.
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

    arvore = _arvore_categorias(rows, categorias or {})
    return {"cross": rows, "muito_visto_pouco_vendido": mvpv,
            "boa_conversao_pouca_visibilidade": bcpv, "match": match,
            # `categorias` (plana) FICA: o ga4.json e o front sobem por canais de
            # deploy diferentes (deploy-data.sh × deploy-manual.sh), então trocar o
            # formato no lugar quebraria a aba em qualquer ordem de publicação.
            "categorias": categorias_out,
            "categorias_arvore": arvore,
            "soma_supera_total": {
                "produtos_no_cross": len(rows),
                "soma_produtos_nas_raizes": sum(a["produtos"] for a in arvore if not a["pai"])},
            "channels": ga4_win.get("channels", []),
            "canais_paginas": _canais_paginas(ga4_win, page_to_prod)}


def analyze(ga4_raw: dict, loja_raw: dict) -> dict:
    """Corpo do ga4.json: windows{cross, quadrantes, canais, match, categorias} + um `cross`
    top-level (30d). Reusa loja_analyze.vendas_por_produto para o 'vendido' (cauda longa,
    mesma janela)."""
    catalog = (loja_raw or {}).get("catalog", {}) or {}
    categorias = (loja_raw or {}).get("categorias", {}) or {}
    page_to_prod, basesku_to_page = _product_maps(catalog, categorias)
    sold = loja_analyze.vendas_por_produto(loja_raw or {})

    # Estoque por PÁGINA de produto (Plano 040 v2): soma o estoque das variações no pai, via
    # sku → base-sku → page. Fecha a decisão do "muito visto, pouco vendido": com estoque =
    # revisar preço/foto; esgotado = não vende porque acabou (e não adianta anunciar).
    stock = (loja_raw or {}).get("stock", {}) or {}
    stock_by_page: dict = {}
    for pid, q in stock.items():
        m = catalog.get(str(pid))
        if not m:
            continue
        page = basesku_to_page.get(_base_sku(m.get("sku") or ""))
        if page:
            try:
                stock_by_page[page] = stock_by_page.get(page, 0) + int(q or 0)
            except (TypeError, ValueError):
                pass

    ga4_windows = (ga4_raw or {}).get("windows", {}) or {}
    windows = {}
    for label, gw in ga4_windows.items():
        windows[label] = _cross_window(gw, sold.get(label, {}), page_to_prod, basesku_to_page,
                                       stock_by_page, categorias)

    return {
        "windows": windows,
        "cross": windows.get("30d", {}).get("cross", []),   # atalho p/ a janela padrão (jq/front)
        "catalogo_paginas": len(page_to_prod),
        "cortes": {"pv_hi": PV_HI, "pv_lo": PV_LO, "pc_hi": PC_HI, "pc_lo": PC_LO,
                   "min_sold_impulsionar": MIN_SOLD_IMPULSIONAR, "top_quadrante": TOP_QUADRANT,
                   "min_views": MIN_VIEWS,
                   "metodo": "percentil-rank (0..1) na janela + score; zero-seller cai em pouco vendido",
                   "conv_rate": "PROXY = vendas por 100 visitas (GA4 não tem compra)"},
    }
