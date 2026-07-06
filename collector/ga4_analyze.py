"""
ga4_analyze.py — Cruza tráfego do GA4 (views por página) com vendas da Loja Integrada,
por produto e por janela (Plano 040). SEM REDE.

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

_SUFFIX = re.compile(r"-[a-z0-9]{1,3}$", re.I)   # sufixo de variação de tamanho: -p/-m/-g/-gg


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


def _product_maps(catalog: dict):
    """Do catálogo → (page→produto-pai, base-sku→page). Só produtos-PAI (apelido começa com '/')."""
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
        page_to_prod[page] = {"produto_id": str(pid), "nome": nome or "(produto)",
                              "sku": m.get("sku") or "", "ativo": bool(m.get("ativo"))}
        base = _base_sku(m.get("sku") or "")
        if base:
            basesku_to_page.setdefault(base, page)
    return page_to_prod, basesku_to_page


def _cross_window(ga4_win: dict, sold_win: dict, page_to_prod: dict, basesku_to_page: dict,
                  stock_by_page: dict) -> dict:
    # 1) views por página (normalizada)
    views_by_page: dict = {}
    for r in ga4_win.get("pages", []):
        pg = _norm_page(r.get("page_path"))
        if pg:
            views_by_page[pg] = views_by_page.get(pg, 0) + int(r.get("views") or 0)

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
        views = views_by_page.get(page, 0)
        if views < MIN_VIEWS:
            continue
        s = sold_by_page.get(page, {"qty": 0.0, "receita": 0.0})
        sold = int(s["qty"])
        conv = round(sold / views * 100, 2) if views else 0.0   # vendas por 100 visitas (PROXY)
        rows.append({"produto_id": prod["produto_id"], "nome": prod["nome"], "sku": prod["sku"],
                     "ativo": prod["ativo"], "page": page, "views": views, "sold": sold,
                     "receita": round(s["receita"], 2), "conv_rate": conv,
                     "estoque": int(stock_by_page.get(page, 0))})   # decide preço vs. esgotado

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
    return {"cross": rows, "muito_visto_pouco_vendido": mvpv,
            "boa_conversao_pouca_visibilidade": bcpv, "match": match,
            "channels": ga4_win.get("channels", [])}


def analyze(ga4_raw: dict, loja_raw: dict) -> dict:
    """Corpo do ga4.json: windows{cross, quadrantes, canais, match} + um `cross` top-level (30d).
    Reusa loja_analyze.vendas_por_produto para o 'vendido' (cauda longa, mesma janela)."""
    catalog = (loja_raw or {}).get("catalog", {}) or {}
    page_to_prod, basesku_to_page = _product_maps(catalog)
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
        windows[label] = _cross_window(gw, sold.get(label, {}), page_to_prod, basesku_to_page, stock_by_page)

    # Série diária (Plano 048) — base do intervalo custom no front. Restrita às páginas que já
    # passaram o piso de ruído no cross de 90d (não o catálogo inteiro) — o ga4.json passou de
    # 2 MB filtrando só por "é página de produto"; essa é a mitigação prevista no plano.
    pages_90d = {r["page"] for r in windows.get("90d", {}).get("cross", [])}
    daily = []
    for r in (ga4_raw or {}).get("daily", []) or []:
        pg = _norm_page(r.get("page_path"))
        if pg in pages_90d and int(r.get("views") or 0) > 0:
            daily.append({"d": r.get("date"), "p": pg, "v": int(r.get("views") or 0)})

    return {
        "windows": windows,
        "cross": windows.get("30d", {}).get("cross", []),   # atalho p/ a janela padrão (jq/front)
        "daily": daily,
        "catalogo_paginas": len(page_to_prod),
        "cortes": {"pv_hi": PV_HI, "pv_lo": PV_LO, "pc_hi": PC_HI, "pc_lo": PC_LO,
                   "min_sold_impulsionar": MIN_SOLD_IMPULSIONAR, "top_quadrante": TOP_QUADRANT,
                   "min_views": MIN_VIEWS,
                   "metodo": "percentil-rank (0..1) na janela + score; zero-seller cai em pouco vendido",
                   "conv_rate": "PROXY = vendas por 100 visitas (GA4 não tem compra)"},
    }
