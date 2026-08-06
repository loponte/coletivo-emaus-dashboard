"""
loja_analyze.py — Agregações de vendas/estoque/clientes da Loja Integrada (sem rede).

Recebe o RAW de loja_api.collect_all() — já com a forma real da API:
  orders   : pedidos nível-pedido (recentes), com situacao/total/cliente/data
  items    : {numero -> {cliente_id, cliente_nome, itens:[{produto,nome,sku,qtd,subtotal}]}}
             (detalhe imutável, cache incremental do loja_api)
  catalog  : {produto_id -> {nome, sku, cheio, promocional, ativo}}  (estável, cacheado)
  stock    : {produto_id -> quantidade_disponivel}                   (fresco a cada run)

Devolve o esquema consumido por web/loja.html (windows/estoque/clientes/precos/ações).
Pedidos CANCELADOS são excluídos de receita, contagem e mais-vendidos.
"""
from __future__ import annotations
import re
from datetime import datetime, timedelta, timezone

# Fonte ÚNICA das janelas do painel (7/14/30/60/90d). Antes cada módulo tinha a sua
# tupla: analyze/ga4/vendas_por_produto com 5 e o analyze() daqui com 3, então 14d e 60d
# simplesmente não existiam no loja.json enquanto o front já oferecia os botões.
from analyze import WINDOWS

LOW_STOCK = 5            # estoque <= isto (e que vende) = repor
INACTIVE_DAYS = 60       # cliente sem comprar há mais que isto = inativo
TOP_N = 12

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/Sao_Paulo")
except Exception:
    TZ = timezone(timedelta(hours=-3))


def _parse_dt(s):
    if not s:
        return None
    try:
        return datetime.strptime(str(s)[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=TZ)
    except ValueError:
        return None


_NOME_TESTE = re.compile(r"\bteste\b", re.I)


def _produto_valido(nome: str, removido: bool = False) -> bool:
    """Faxina (Plano 032/051): sem nome, nome 'teste' ou removido não sobem pro painel/IA.
    `removido` tem default False porque o `catalog` (fetch_catalog, sem esse campo) não carrega
    a flag — só o `_produto_valido` chamado com o objeto CRU da API (que tem 'removido') filtra
    por ela; os demais pontos filtram só por nome."""
    n = (nome or "").strip()
    return bool(n) and not _NOME_TESTE.search(n) and not removido


def _seg(uri):
    if not uri:
        return None
    return str(uri).rstrip("/").split("/")[-1]


def _cli_key(o):
    """Identificador do cliente a partir do pedido (uri, dict ou e-mail)."""
    c = o.get("cliente")
    if isinstance(c, dict):
        return _seg(c.get("resource_uri")) or c.get("cpf") or c.get("email")
    return _seg(c) if c else None


def _window(orders, items, now, days):
    """Métricas de uma janela. KPIs vêm do nível-pedido (sempre fresco); mais-vendidos
    vêm dos itens cacheados. Cancelados são ignorados. Retorna (dict, sold_qty_por_pid)."""
    cutoff = now - timedelta(days=days)
    n = 0
    receita = 0.0
    itens_vendidos = 0
    by_prod = {}            # pid -> {nome, sku, qty, receita}
    clientes = {}
    sold_qty = {}           # pid -> qty vendida na janela
    for o in orders:
        if o.get("cancelado"):
            continue
        dt = _parse_dt(o.get("data"))
        if dt and dt < cutoff:
            continue
        n += 1
        receita += float(o.get("total") or 0.0)
        cid = _cli_key(o)
        if cid:
            clientes[cid] = clientes.get(cid, 0) + 1
        slim = items.get(str(o.get("numero")))
        if slim:
            for it in slim.get("itens", []):
                pid = str(it.get("produto") or it.get("sku") or it.get("nome"))
                qty = float(it.get("qtd") or 1.0)
                rev = float(it.get("subtotal") or 0.0)
                b = by_prod.setdefault(pid, {"nome": it.get("nome") or "(produto)",
                                             "sku": it.get("sku") or "", "qty": 0.0, "receita": 0.0,
                                             "produto_id": it.get("produto")})
                b["qty"] += qty
                b["receita"] += rev
                itens_vendidos += int(qty)
                sold_qty[pid] = sold_qty.get(pid, 0.0) + qty

    ticket = round(receita / n, 2) if n else 0.0
    recompra = (round(sum(1 for c in clientes.values() if c >= 2) / len(clientes) * 100)
                if clientes else 0)
    mv = sorted(by_prod.values(), key=lambda x: x["qty"], reverse=True)[:TOP_N]
    rr = sorted(by_prod.values(), key=lambda x: x["receita"], reverse=True)[:TOP_N]
    fmt = lambda L: [{"nome": x["nome"], "sku": x["sku"], "qty": int(x["qty"]),
                      "receita": round(x["receita"], 2), "produto_id": x.get("produto_id")} for x in L]
    win = {
        "overview": {"pedidos": n, "receita": round(receita, 2), "ticket_medio": ticket,
                     "recompra_pct": recompra, "itens_vendidos": itens_vendidos},
        "mais_vendidos": fmt(mv),
        "ranking_receita": fmt(rr),
    }
    return win, sold_qty


def vendas_por_produto(raw: dict) -> dict:
    """{janela: {pid: {sku, nome, qty, receita}}} — vendas por produto (TODOS, não só o
    top-12 de mais_vendidos) por janela 7/14/30/60/90d (Plano 048). Reuso para o cruzamento
    com o tráfego do GA4 (Plano 040): o 'muito visto, pouco vendido' precisa da CAUDA LONGA
    (produtos com pouca venda), que o top-12 exclui. Mesma regra do _window: ignora
    cancelados; qty/receita somam dos itens do pedido."""
    now = datetime.now(TZ)
    orders = raw.get("orders", []) or []
    items = raw.get("items", {}) or {}
    out = {}
    for label, days in WINDOWS.items():
        cutoff = now - timedelta(days=days)
        by = {}
        for o in orders:
            if o.get("cancelado"):
                continue
            dt = _parse_dt(o.get("data"))
            if dt and dt < cutoff:
                continue
            slim = items.get(str(o.get("numero")))
            if not slim:
                continue
            for it in slim.get("itens", []):
                pid = str(it.get("produto") or it.get("sku") or it.get("nome"))
                b = by.setdefault(pid, {"sku": it.get("sku") or "",
                                        "nome": it.get("nome") or "", "qty": 0.0, "receita": 0.0})
                b["qty"] += float(it.get("qtd") or 1.0)
                b["receita"] += float(it.get("subtotal") or 0.0)
        out[label] = by
    return out


def analyze(raw: dict) -> dict:
    """raw = saída de loja_api.collect_all(). Devolve o corpo do loja.json (sem 'ai')."""
    now = datetime.now(TZ)
    orders = raw.get("orders", []) or []
    items = raw.get("items", {}) or {}
    catalog = raw.get("catalog", {}) or {}
    stock = raw.get("stock", {}) or {}

    windows = {}
    sold = {}
    for label, d in WINDOWS.items():
        windows[label], sold[label] = _window(orders, items, now, d)
    sold90, sold30 = sold["90d"], sold["30d"]

    # NOMES reais por produto a partir dos ITENS: o catálogo deixa a variação-filha
    # sem nome (o nome fica no pai), mas o item de pedido carrega o nome completo.
    # Cobre tudo que vende; o que não tem nome resolvível é variação órfã (ruído) e some.
    names = {}
    for slim in items.values():
        for it in slim.get("itens", []):
            pid = str(it.get("produto") or "")
            if pid and it.get("nome"):
                names.setdefault(pid, it["nome"])

    def _nome(pid, meta):
        n = (names.get(pid) or (meta.get("nome") if meta else "") or "").strip()
        return n if n and n != "(sem nome)" else None

    # ESTOQUE — foco no que VENDE (evita o ruído de 15k variações inativas):
    #  zerado/baixo só para produtos vendidos em 90d; parado = ativo, com estoque e
    #  sem venda em 90d (ranqueado por quantidade = capital parado).
    zerado, baixo, parado = [], [], []
    for pid, q in stock.items():
        meta = catalog.get(pid)
        if not meta or not meta.get("ativo"):
            continue
        nome = _nome(pid, meta)
        # catalog (fetch_catalog) não carrega 'removido' — filtra só por nome (Plano 051)
        if not _produto_valido(nome):
            continue
        base = {"nome": nome, "sku": meta["sku"], "estoque": int(q), "produto_id": pid}
        if pid in sold90:
            if q <= 0:
                zerado.append({**base, "_v": sold90.get(pid, 0)})
            elif q <= LOW_STOCK:
                baixo.append({**base, "vendas_30d": int(sold30.get(pid, 0)), "_v": sold30.get(pid, 0)})
        elif q > 0:
            parado.append({**base, "_v": q})
    _strip = lambda L: [{k: v for k, v in r.items() if k != "_v"} for r in L]
    zerado = _strip(sorted(zerado, key=lambda r: r["_v"], reverse=True))
    baixo = _strip(sorted(baixo, key=lambda r: r["_v"], reverse=True))
    parado = _strip(sorted(parado, key=lambda r: r["_v"], reverse=True))

    # TABELA DE PREÇOS — os produtos que vendem, com preço cheio/promocional do catálogo.
    precos, seen = [], set()
    for pid in sorted(sold90, key=lambda p: sold90[p], reverse=True):
        meta = catalog.get(pid)
        nome = _nome(pid, meta)
        if not nome or nome in seen:
            continue
        seen.add(nome)
        cheio = (meta.get("cheio") if meta else 0.0) or 0.0
        if cheio:
            promo = meta.get("promocional") or 0.0
            precos.append({"nome": nome, "sku": meta["sku"], "preco": round(cheio, 2),
                           "promo": round(promo, 2) if promo else None})
        if len(precos) >= 50:
            break

    # CLIENTES (Plan 010) — agrega TODOS os clientes da janela coletada, com flags
    # 'inativo' (>= INACTIVE_DAYS sem comprar) e 'atacado' (VOLUME DE COMPRA — Plano 059).
    # A heurística antiga (atacado = pedido via "motoboy") morreu: a loja migrou p/
    # SEDEX/PAC/Uber e ela marcava só 2/1156. Agora atacado = >= ATACADO_MIN_PECAS peças
    # acumuladas na janela (soma das qtd dos itens, sem cancelados) — decisão provisória
    # do operador 2026-07-07. Ajustar o limiar aqui recalibra o recorte em toda a Gestão.
    # ⚠️ Esta NÃO é mais a regra do painel. Desde o plano 184 (2026-08-06) a tela viva
    # (aba Clientes, api/clientes.php) usa ATACADO_MIN_PECAS_PEDIDO = 10 peças NUM ÚNICO
    # PEDIDO, definido em web/inc/clientes_db.php. O `atacado` calculado aqui alimenta só
    # o campo do web/data/loja.json que app-loja.js lê — e loja.php está APOSENTADA do
    # menu (web/inc/roles.php:93). Foi deixado como estava de propósito: alinhar cálculo
    # de tela morta é trabalho que ninguém vê. Se loja.php voltar, alinhe ANTES de religar.
    ATACADO_MIN_PECAS = 6
    last, spend, cnt, name, pecas, formas = {}, {}, {}, {}, {}, {}
    for o in orders:
        if o.get("cancelado"):
            continue
        slim = items.get(str(o.get("numero"))) or {}
        cid = _cli_key(o) or slim.get("cliente_id")
        if not cid:
            continue
        dt = _parse_dt(o.get("data"))
        if dt and (cid not in last or dt > last[cid]):
            last[cid] = dt
        spend[cid] = spend.get(cid, 0.0) + float(o.get("total") or 0.0)
        cnt[cid] = cnt.get(cid, 0) + 1
        if slim.get("cliente_nome"):
            name[cid] = slim["cliente_nome"]
        f = slim.get("forma_entrega")
        if f:
            formas.setdefault(cid, set()).add(f)
        pecas[cid] = pecas.get(cid, 0.0) + sum(float(it.get("qtd") or 0) for it in (slim.get("itens") or []))
    clientes = []
    for cid, l in last.items():
        dias = (now - l).days
        clientes.append({
            "cliente_id": cid,
            "nome_completo": name.get(cid, "(cliente)"),
            "dias_sem_comprar": dias,
            "inativo": dias >= INACTIVE_DAYS,
            "atacado": pecas.get(cid, 0) >= ATACADO_MIN_PECAS,
            "formas_entrega": sorted(formas.get(cid, [])),
            "ultima_compra": l.strftime("%Y-%m-%d"),
            "total_pedidos": cnt.get(cid, 1),
            "total_gasto": round(spend.get(cid, 0.0), 2),
        })
    clientes.sort(key=lambda r: r["total_gasto"], reverse=True)
    inativos = [c for c in clientes if c["inativo"]]

    # AÇÕES PENDENTES (derivadas do estoque).
    acoes = []
    for r in (baixo[:5] + zerado[:3]):
        esgotado = r["estoque"] <= 0
        acoes.append({
            "tipo": "reposicao",
            "titulo": ("Repor " if not esgotado else "URGENTE — esgotado: ") + r["nome"]
                      + (f" — {r['estoque']} em estoque" if not esgotado else ""),
            "detalhe": (f"Vendeu {r.get('vendas_30d', 0)} un. em 30d e está acabando."
                        if not esgotado else "Produto que vende está zerado — perdendo vendas."),
            "prioridade": "alta",
        })
    if parado:
        acoes.append({
            "tipo": "preco",
            "titulo": f"Girar estoque parado ({len(parado)} produtos ativos sem venda há +90d)",
            "detalhe": "Capital parado. Kit, combo ou desconto para liberar caixa.",
            "prioridade": "baixa",
        })

    # PEDIDOS (Plan 013) — lista achatada nível-pedido + campos do slim do detalhe,
    # para a seção "Pedidos" com filtros (número, data, e-mail, situação, forma de
    # pagamento/envio, CEP, rastreio, cupom, UTM, SKU). 'itens' compacto alimenta o
    # filtro de data custom da Loja (Plan 014: "o que mais sai" por intervalo).
    pedidos = []
    for o in orders:
        if o.get("cancelado"):
            continue
        slim = items.get(str(o.get("numero"))) or {}
        itens_min = [{"nome": it.get("nome"), "sku": it.get("sku"),
                      "qtd": int(it.get("qtd") or 0),
                      "subtotal": round(float(it.get("subtotal") or 0.0), 2),  # receita do item (Plan 014)
                      "produto_id": it.get("produto")} for it in (slim.get("itens") or [])]
        pedidos.append({
            "numero": o.get("numero"),
            "data": o.get("data"),                       # ISO; o front formata dd/mm
            "total": round(float(o.get("total") or 0.0), 2),
            "situacao": slim.get("situacao") or o.get("situacao"),
            "cliente_nome": slim.get("cliente_nome"),
            "cliente_id": slim.get("cliente_id"),
            "email": slim.get("email"),
            "forma_envio": slim.get("forma_entrega"),
            "forma_pagamento": slim.get("forma_pagamento"),
            "rastreamento": slim.get("rastreamento"),
            "cep": slim.get("cep"),
            "cidade": slim.get("cidade"),
            "estado": slim.get("estado"),
            "cupom": slim.get("cupom"),
            "utm_campaign": slim.get("utm_campaign"),
            "skus": [it["sku"] for it in itens_min if it["sku"]],
            "itens": itens_min,
        })
    pedidos.sort(key=lambda p: p.get("data") or "", reverse=True)

    # Índice de busca por nome p/ a aba Gestão Loja (a API da LI NÃO filtra por nome —
    # só por ?sku= exato e ?ativo=). Só produtos principais com nome real (exclui variações
    # "(sem nome)" e rascunhos sem nome). Cada item: {id, nome, sku, ativo}.
    _skus = {(m.get("sku") or "") for m in catalog.values() if isinstance(m, dict)}

    def _is_variacao(sku: str) -> bool:
        # filho de variação: sku é "<base>-<grade>" e o <base> existe como produto principal
        base = re.sub(r"-[a-z0-9]{1,3}$", "", sku or "")
        return base != sku and base in _skus

    produtos_index = [
        {"id": str(pid), "nome": (m.get("nome") or "").strip(), "sku": m.get("sku") or "", "ativo": bool(m.get("ativo"))}
        for pid, m in catalog.items()
        # faxina Plano 032/051 (sem 'removido' no catalog): sem nome/"teste"/"(sem nome)" não sobe
        if isinstance(m, dict) and _produto_valido(m.get("nome")) and (m.get("nome") or "").strip() != "(sem nome)"
        and "Tamanho:" not in (m.get("nome") or "") and not _is_variacao(m.get("sku") or "")
    ]

    return {
        "currency": "BRL",
        "windows": windows,
        "estoque": {"zerado": zerado[:20], "baixo": baixo[:20], "parado": parado[:20]},
        "acoes_pendentes": acoes,
        "clientes": clientes[:2000],          # lista completa (Plan 010), ordenada por gasto
        "clientes_inativos": inativos[:30],   # mantido p/ compat com o payload da IA
        "pedidos": pedidos[:4000],            # lista p/ a seção Pedidos + filtros (Plan 013)
        "tabela_precos": precos,
        "produtos_index": produtos_index,     # busca por nome na aba Gestão Loja
    }
