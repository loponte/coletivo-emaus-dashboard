"""
loja_analyze.py — Agregações de vendas/estoque/clientes da Loja Integrada (sem rede).
Recebe o RAW de loja_api.collect_all() e devolve o esquema consumido por web/loja.html.

NOTA: os nomes de campo da API pública da Loja Integrada não são totalmente
documentados publicamente. Este módulo é DEFENSIVO (tenta vários candidatos por
campo). Rode `uv run loja_api.py --discover` no 1º acesso autenticado para listar
as chaves reais e ajustar os candidatos em _F.* se necessário.
"""
from __future__ import annotations
from datetime import datetime, timedelta, timezone

LOW_STOCK = 5            # estoque <= isto (e com saída) = repor
INACTIVE_DAYS = 60       # cliente sem comprar há mais que isto = inativo
DEAD_DAYS = 60           # produto com estoque e sem venda há mais que isto = parado
TOP_N = 12

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/Sao_Paulo")
except Exception:
    TZ = timezone(timedelta(hours=-3))


# Candidatos de nome de campo (provisórios; ver discover()).
class _F:
    ped_data = ("data_criacao", "criado", "data", "data_pedido", "since_criado")
    ped_total = ("valor_total", "total", "valor", "valor_subtotal")
    ped_cliente = ("cliente", "cliente_id", "id_cliente", "email")
    ped_itens = ("itens", "items", "produtos")
    ped_situacao = ("situacao", "status", "situacao_id")
    it_qtd = ("quantidade", "qtd", "qty", "quantidade_itens")
    it_preco = ("preco", "valor", "preco_venda", "preco_unitario")
    it_prod = ("produto", "produto_id", "id_produto", "sku")
    it_sku = ("sku", "codigo", "referencia")
    it_nome = ("nome", "produto_nome", "nome_produto", "descricao")
    prod_id = ("id", "produto_id", "pk", "sku")
    prod_nome = ("nome", "descricao", "titulo")
    prod_sku = ("sku", "codigo", "referencia")
    prod_preco = ("preco_cheio", "preco", "preco_venda", "cheio")
    est_prod = ("produto", "produto_id", "sku", "id")
    est_qtd = ("quantidade", "estoque", "qtd", "saldo")
    cli_id = ("id", "cliente_id", "pk", "email")
    cli_nome = ("nome", "nome_completo", "razao_social")
    cli_email = ("email", "e_mail")


def _g(d, names, default=None):
    if not isinstance(d, dict):
        return default
    for n in names:
        if n in d and d[n] not in (None, ""):
            return d[n]
    return default


def _num(x, default=0.0):
    try:
        if isinstance(x, str):
            x = x.replace("R$", "").replace(".", "").replace(",", ".").strip()
        return float(x)
    except (TypeError, ValueError):
        return default


def _ref(v):
    """Normaliza referência a produto/cliente: dict->id/sku, ou valor cru."""
    if isinstance(v, dict):
        return str(_g(v, ("id", "pk", "sku", "produto_id", "email", "resource_uri"), v))
    return str(v) if v is not None else None


def _parse_dt(s):
    if not s:
        return None
    s = str(s)
    for fmt in ("%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(s[:19] if "T" in s or " " in s else s[:10], fmt)
            return dt if dt.tzinfo else dt.replace(tzinfo=TZ)
        except ValueError:
            continue
    return None


def _product_index(produtos):
    """id/sku -> {nome, sku, preco}."""
    idx = {}
    for p in produtos:
        pid = _ref(_g(p, _F.prod_id))
        entry = {
            "nome": _g(p, _F.prod_nome, default="(sem nome)"),
            "sku": _g(p, _F.prod_sku, default=""),
            "preco": _num(_g(p, _F.prod_preco)),
        }
        if pid:
            idx[pid] = entry
        sku = entry["sku"]
        if sku:
            idx.setdefault(str(sku), entry)
    return idx


def _line_items(pedido):
    return _g(pedido, _F.ped_itens, default=[]) or []


def _window_stats(pedidos, pidx, days, now):
    cutoff = now - timedelta(days=days)
    n_ped = 0
    receita = 0.0
    itens_vendidos = 0
    by_prod_qty = {}
    by_prod_rev = {}
    clientes_ped = {}
    for ped in pedidos:
        dt = _parse_dt(_g(ped, _F.ped_data))
        if dt and dt < cutoff:
            continue
        n_ped += 1
        receita += _num(_g(ped, _F.ped_total))
        cid = _ref(_g(ped, _F.ped_cliente))
        if cid:
            clientes_ped[cid] = clientes_ped.get(cid, 0) + 1
        for it in _line_items(ped):
            qtd = _num(_g(it, _F.it_qtd, default=1)) or 1
            preco = _num(_g(it, _F.it_preco))
            ref = _ref(_g(it, _F.it_prod)) or _g(it, _F.it_sku)
            meta = pidx.get(str(ref), {})
            nome = meta.get("nome") or _g(it, _F.it_nome, default="(produto)")
            sku = meta.get("sku") or _g(it, _F.it_sku, default="")
            key = str(ref) or nome
            itens_vendidos += int(qtd)
            b = by_prod_qty.setdefault(key, {"nome": nome, "sku": sku, "qty": 0, "receita": 0.0})
            b["qty"] += int(qtd)
            b["receita"] += preco * qtd
            by_prod_rev[key] = b

    ticket = round(receita / n_ped, 2) if n_ped else 0.0
    recompra = round(sum(1 for c in clientes_ped.values() if c >= 2) / len(clientes_ped) * 100) if clientes_ped else 0
    mais_vendidos = sorted(by_prod_qty.values(), key=lambda x: x["qty"], reverse=True)[:TOP_N]
    ranking_receita = sorted(by_prod_rev.values(), key=lambda x: x["receita"], reverse=True)[:TOP_N]
    rnd = lambda lst: [{**x, "receita": round(x["receita"], 2)} for x in lst]
    return {
        "overview": {"pedidos": n_ped, "receita": round(receita, 2), "ticket_medio": ticket,
                     "recompra_pct": recompra, "itens_vendidos": itens_vendidos},
        "mais_vendidos": rnd(mais_vendidos),
        "ranking_receita": rnd(ranking_receita),
    }


def analyze(raw: dict) -> dict:
    """raw = saída de loja_api.collect_all(). Devolve o corpo do loja.json (sem 'ai')."""
    now = datetime.now(TZ)
    pedidos = raw.get("pedidos", []) or []
    produtos = raw.get("produtos", []) or []
    estoques = raw.get("estoques", []) or []
    clientes = raw.get("clientes", []) or []
    pidx = _product_index(produtos)

    windows = {w: _window_stats(pedidos, pidx, d, now) for w, d in (("7d", 7), ("30d", 30), ("90d", 90))}

    # vendas por produto em 90d (para detectar estoque parado e priorizar reposição)
    sold_90 = {p["sku"] or p["nome"]: p["qty"] for p in windows["90d"]["mais_vendidos"]}
    sold_30_by_name = {p["nome"]: p["qty"] for p in windows["30d"]["mais_vendidos"]}

    # estoque
    zerado, baixo, parado = [], [], []
    for e in estoques:
        ref = _ref(_g(e, _F.est_prod))
        qtd = _num(_g(e, _F.est_qtd))
        meta = pidx.get(str(ref), {})
        nome = meta.get("nome", "(produto)")
        sku = meta.get("sku", "")
        vendas30 = sold_30_by_name.get(nome, 0)
        row = {"nome": nome, "sku": sku, "estoque": int(qtd)}
        if qtd <= 0:
            zerado.append(row)
        elif qtd <= LOW_STOCK and vendas30 > 0:
            baixo.append({**row, "vendas_30d": vendas30})
        elif qtd > 0 and (sku or nome) not in sold_90 and nome not in sold_30_by_name:
            parado.append({**row, "dias_sem_vender": ">" + str(DEAD_DAYS)})
    baixo.sort(key=lambda r: r.get("vendas_30d", 0), reverse=True)
    parado.sort(key=lambda r: r["estoque"], reverse=True)

    # clientes inativos (última compra por cliente)
    last_by_client = {}
    spend_by_client = {}
    count_by_client = {}
    name_by_client = {}
    cli_idx = {}
    for c in clientes:
        cid = _ref(_g(c, _F.cli_id))
        if cid:
            cli_idx[cid] = _g(c, _F.cli_nome, default=_g(c, _F.cli_email, default="(cliente)"))
    for ped in pedidos:
        cid = _ref(_g(ped, _F.ped_cliente))
        if not cid:
            continue
        dt = _parse_dt(_g(ped, _F.ped_data))
        if dt and (cid not in last_by_client or dt > last_by_client[cid]):
            last_by_client[cid] = dt
        spend_by_client[cid] = spend_by_client.get(cid, 0.0) + _num(_g(ped, _F.ped_total))
        count_by_client[cid] = count_by_client.get(cid, 0) + 1
        cli = _g(ped, _F.ped_cliente)
        if isinstance(cli, dict):
            name_by_client[cid] = _g(cli, _F.cli_nome, default=name_by_client.get(cid))

    inativos = []
    for cid, last in last_by_client.items():
        dias = (now - last).days
        if dias >= INACTIVE_DAYS:
            inativos.append({
                "nome_completo": cli_idx.get(cid) or name_by_client.get(cid) or "(cliente)",
                "dias_sem_comprar": dias,
                "ultima_compra": last.strftime("%Y-%m-%d"),
                "total_pedidos": count_by_client.get(cid, 1),
                "total_gasto": round(spend_by_client.get(cid, 0.0), 2),
            })
    inativos.sort(key=lambda r: r["total_gasto"], reverse=True)

    # ações pendentes (derivadas)
    acoes = []
    for r in (baixo[:5] + zerado[:3]):
        esgotado = r["estoque"] <= 0
        acoes.append({
            "tipo": "reposicao",
            "titulo": ("Repor " if not esgotado else "URGENTE — esgotado: ") + r["nome"]
                      + (f" — {r['estoque']} em estoque" if not esgotado else ""),
            "detalhe": (f"Vendeu {r.get('vendas_30d', 0)} un. em 30d e está acabando."
                        if not esgotado else "Produto com saída está zerado — perdendo vendas."),
            "prioridade": "alta",
        })
    if parado:
        acoes.append({
            "tipo": "preco",
            "titulo": f"Girar estoque parado ({len(parado)} produtos sem venda há +{DEAD_DAYS}d)",
            "detalhe": "Capital parado. Sugerir kit, combo ou desconto para liberar espaço.",
            "prioridade": "baixa",
        })

    # tabela de preços
    precos = [{"nome": e["nome"], "sku": e["sku"], "preco": e["preco"], "promo": None}
              for e in list(pidx.values())[:50] if e.get("preco")]

    return {
        "currency": "BRL",
        "windows": windows,
        "estoque": {"zerado": zerado[:20], "baixo": baixo[:20], "parado": parado[:20]},
        "acoes_pendentes": acoes,
        "clientes_inativos": inativos[:30],
        "tabela_precos": precos,
    }
