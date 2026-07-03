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
Os cortes (percentis) são NÃO CONFIRMADOS — calibrar com dado real antes de virar recomendação.
"""
from __future__ import annotations
import re

import loja_analyze

# --- Cortes de quadrante — NÃO CONFIRMADOS (calibráveis). Percentis DENTRO de cada janela. ---
VIEW_HI_PCTL = 60    # "muito visto": views acima deste percentil
VIEW_LO_PCTL = 40    # "pouca visibilidade": views abaixo deste percentil
CONV_HI_PCTL = 60    # "boa conversão" (proxy vendas/views)
CONV_LO_PCTL = 40    # "pouco vendido" (proxy baixo)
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


def _pctl(sorted_vals: list, pct: float) -> float:
    """Percentil por interpolação linear (sorted_vals já ordenado ascendente)."""
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * (pct / 100.0)
    lo = int(k)
    hi = min(lo + 1, len(sorted_vals) - 1)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo)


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


def _cross_window(ga4_win: dict, sold_win: dict, page_to_prod: dict, basesku_to_page: dict) -> dict:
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
                     "receita": round(s["receita"], 2), "conv_rate": conv})

    # 4) quadrantes por percentil DENTRO da janela (cortes calibráveis, NÃO CONFIRMADOS)
    if rows:
        v_hi = _pctl(sorted(r["views"] for r in rows), VIEW_HI_PCTL)
        v_lo = _pctl(sorted(r["views"] for r in rows), VIEW_LO_PCTL)
        c_hi = _pctl(sorted(r["conv_rate"] for r in rows), CONV_HI_PCTL)
        c_lo = _pctl(sorted(r["conv_rate"] for r in rows), CONV_LO_PCTL)
        for r in rows:
            if r["views"] >= v_hi and r["conv_rate"] <= c_lo:
                r["quadrante"] = "muito_visto_pouco_vendido"
            elif r["conv_rate"] >= c_hi and r["views"] <= v_lo:
                r["quadrante"] = "boa_conversao_pouca_visibilidade"
            else:
                r["quadrante"] = None

    rows.sort(key=lambda r: r["views"], reverse=True)
    mvpv = [r for r in rows if r.get("quadrante") == "muito_visto_pouco_vendido"]
    bcpv = sorted((r for r in rows if r.get("quadrante") == "boa_conversao_pouca_visibilidade"),
                  key=lambda r: r["conv_rate"], reverse=True)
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
    ga4_windows = (ga4_raw or {}).get("windows", {}) or {}
    windows = {}
    for label, gw in ga4_windows.items():
        windows[label] = _cross_window(gw, sold.get(label, {}), page_to_prod, basesku_to_page)
    return {
        "windows": windows,
        "cross": windows.get("30d", {}).get("cross", []),   # atalho p/ a janela padrão (jq/front)
        "catalogo_paginas": len(page_to_prod),
        "cortes": {"view_hi_pctl": VIEW_HI_PCTL, "view_lo_pctl": VIEW_LO_PCTL,
                   "conv_hi_pctl": CONV_HI_PCTL, "conv_lo_pctl": CONV_LO_PCTL,
                   "min_views": MIN_VIEWS, "nota": "NÃO CONFIRMADOS — calibrar com dado real"},
    }
