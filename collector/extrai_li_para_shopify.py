"""extrai_li_para_shopify.py — SOMENTE LEITURA da Loja Integrada.

Monta um JSON com tudo que a migração para a Shopify precisa: produtos online
(pai), suas variações com preço/estoque/GTIN, imagens do CDN, e a árvore de
categorias restrita ao que os produtos online realmente usam.

IMPORTANTE — por que tudo vem do GET de detalhe, e não dos endpoints em massa:
a paginação por offset da LI NÃO tem ordem estável. Medido em 2026-07-21 contra
/produto_preco/: 15.292 objetos baixados, apenas 10.854 únicos — páginas se
repetem e ~4.400 produtos NUNCA aparecem, sem erro nenhum. O sintoma foi variante
com preço 0 que no site custa R$178. GET por id é determinístico; é mais lento
(~1.400 requisições) e é o preço de estar certo.

Saída: collector/data/li_para_shopify.json   (não escreve na LI nem na Shopify)
"""
from __future__ import annotations

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import loja_api as L

OUT = Path(__file__).resolve().parent / "data" / "li_para_shopify.json"
CDN = "https://cdn.awsli.com.br/"
WORKERS = 6


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def paginar(path: str, params: dict, page: int = 50) -> list:
    """Pagina um endpoint. Só para DESCOBRIR ids — o dado bom vem do GET de detalhe."""
    first = L._get_json(path, {**params, "limit": page, "offset": 0})
    if not isinstance(first, dict):
        raise L.LojaError(f"/{path}: primeira página não veio — abortado")
    total = int((first.get("meta") or {}).get("total_count") or 0)
    paginas = {0: first.get("objects") or []}
    faltando = list(range(page, total, page))

    def work(off):
        d = L._get_json(path, {**params, "limit": page, "offset": off})
        objs = (d or {}).get("objects")
        return off, (objs if objs else None)

    for rodada in range(3):
        if not faltando:
            break
        with ThreadPoolExecutor(max_workers=8 if rodada == 0 else 2) as ex:
            for off, objs in ex.map(work, faltando):
                if objs is not None:
                    paginas[off] = objs
        faltando = [o for o in faltando if o not in paginas]
    if faltando:
        raise L.LojaError(f"/{path}: {len(faltando)} página(s) falharam — abortado")
    return [o for off in sorted(paginas) for o in paginas[off]]


def detalhes(path_fmt: str, ids: list, rotulo: str) -> dict:
    """GET de detalhe em paralelo. Falhou algum → levanta (nada de dado pela metade)."""
    ids = list(dict.fromkeys(str(i) for i in ids))
    log(f"  {rotulo}: {len(ids)} GETs...")
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        res = list(ex.map(lambda i: L.get_safe(path_fmt % i), ids))
    ruins = [i for i, d in zip(ids, res) if not isinstance(d, dict)]
    if ruins:
        raise L.LojaError(f"{rotulo}: detalhe falhou em {len(ruins)} ({ruins[:5]}) — abortado")
    return dict(zip(ids, res))


# ---- 1. quem está online -----------------------------------------------------
log("listando produtos ativos (só para descobrir os ids)...")
lista = paginar("produto/", {"ativo": "True", "removido": "False"})


def online(p) -> bool:
    return (p.get("tipo") in ("normal", "atributo")
            and p.get("ativo") and not p.get("removido") and not p.get("bloqueado")
            and "not-searchable" not in (p.get("tags") or []))


pais_ids = sorted({str(p["id"]) for p in lista if online(p)})
log(f"  {len(lista)} registros ativos → {len(pais_ids)} produtos online (pai)")

log("buscando detalhe dos produtos...")
pais = detalhes("produto/%s/", pais_ids, "pais")

filhos_ids = [L._last_seg(u) for d in pais.values() for u in (d.get("filhos") or [])]
filhos = detalhes("produto/%s/", filhos_ids, "variantes") if filhos_ids else {}

# grades: uma requisição por grade, traz todas as variações inline
grade_uris = {u for d in pais.values() for u in (d.get("grades") or [])}
grades = {}
for uri in grade_uris:
    g = L.get_safe(uri.replace("/api/v1/", "") + "/")
    if isinstance(g, dict):
        grades[str(g["id"])] = g
var_nome = {str(v["id"]): v.get("nome") for g in grades.values() for v in (g.get("variacoes") or [])}
log(f"  {len(grades)} grade(s), {len(var_nome)} variações nomeadas")


def tamanho_de(d):
    for uri in (d.get("variacoes") or []):
        vid = L._last_seg(uri)
        if vid in var_nome:
            return var_nome[vid]
    return None


_POSICAO_STR = [0]   # quantas imagens vieram com `posicao` em formato não-numérico


def _posicao(i) -> int:
    """A LI devolve `posicao` com TIPO MISTO: int em uns produtos, str em outros
    (achado 2026-07-21 — o sort estourava com
    TypeError: '<' not supported between instances of 'int' and 'str').
    Coage sempre para int; o que não converter vai para o fim da fila."""
    p = i.get("posicao")
    if isinstance(p, bool) or p is None or p == "":
        return 0
    if not isinstance(p, int):
        _POSICAO_STR[0] += 1
    try:
        return int(float(p))
    except (TypeError, ValueError):
        return 10**6


def fotos(d):
    ims = sorted(d.get("imagens") or [],
                 key=lambda i: (not i.get("principal"), _posicao(i)))
    return [{"url": CDN + i["caminho"], "alt": i.get("alt") or ""}
            for i in ims if i.get("caminho")]


# ---- 2. montar o payload -----------------------------------------------------
saida = []
for pid in sorted(pais, key=lambda i: (pais[i].get("nome") or "").upper()):
    d = pais[pid]
    variantes = []
    for uri in (d.get("filhos") or []):
        fid = L._last_seg(uri)
        f = filhos.get(fid) or {}
        if not f.get("ativo") or f.get("removido") or f.get("bloqueado"):
            continue   # variação desativada não aparece no site
        variantes.append({
            "li_id": fid, "tamanho": tamanho_de(f), "sku": f.get("sku") or "",
            "gtin": f.get("gtin") or "",
            "preco_cheio": L._num(f.get("preco_cheio")),
            "preco_promocional": L._num(f.get("preco_promocional")),
            "peso_kg": L._num(f.get("peso")),
            "estoque": int(L._num(f.get("estoque_quantidade"))),
            "estoque_gerenciado": bool(f.get("estoque_gerenciado")),
        })
    opcao = None
    if variantes:
        gs = [grades[L._last_seg(u)] for u in (d.get("grades") or []) if L._last_seg(u) in grades]
        opcao = (gs[0].get("nome_visivel") or gs[0].get("nome")) if gs else "Tamanho"

    saida.append({
        "li_id": pid,
        "nome": d.get("nome") or "",
        "sku": d.get("sku") or "",
        "gtin": d.get("gtin") or "",
        "descricao_html": d.get("descricao_completa") or "",
        "url_li": d.get("url") or "",
        "handle": (d.get("apelido") or "").lstrip("/"),
        "marca_uri": d.get("marca") or None,
        "peso_kg": L._num(d.get("peso")), "altura_cm": L._num(d.get("altura")),
        "largura_cm": L._num(d.get("largura")), "profundidade_cm": L._num(d.get("profundidade")),
        "ncm": d.get("ncm") or "", "destaque": bool(d.get("destaque")),
        "seo_title": d.get("seo_title") or "", "seo_description": d.get("seo_description") or "",
        "preco_cheio": L._num(d.get("preco_cheio")),
        "preco_promocional": L._num(d.get("preco_promocional")),
        "estoque": int(L._num(d.get("estoque_quantidade"))),
        "estoque_gerenciado": bool(d.get("estoque_gerenciado")),
        "categorias": [L._last_seg(u) for u in (d.get("categorias") or []) if L._last_seg(u)],
        "opcao_nome": opcao,
        "variantes": variantes,
        "imagens": fotos(d),
    })

# marcas: resolve nome (poucas)
marca_uris = {p["marca_uri"] for p in saida if p["marca_uri"]}
marcas = {}
for uri in marca_uris:
    m = L.get_safe(uri.replace("/api/v1/", "").replace("/v1/", "") + "/")
    if isinstance(m, dict):
        marcas[uri] = m.get("nome") or ""
for p in saida:
    p["marca"] = marcas.get(p.pop("marca_uri"), "")

# ---- 3. categorias: as usadas + ancestrais, via GET por id -------------------
log("buscando categorias...")
usadas = {c for p in saida for c in p["categorias"]}
cats, fila = {}, list(usadas)
while fila:
    novos = [c for c in fila if c not in cats]
    if not novos:
        break
    cats.update(detalhes("categoria/%s/", novos, "categorias"))
    fila = [L._last_seg(cats[c].get("categoria_pai")) for c in novos
            if cats[c].get("categoria_pai") and L._last_seg(cats[c].get("categoria_pai"))]

arvore = {cid: {"nome": c.get("nome") or "",
                "pai": L._last_seg(c.get("categoria_pai")) if c.get("categoria_pai") else None,
                "descricao_html": c.get("descricao") or "",
                "url_li": c.get("url") or "",
                "usada_direto": cid in usadas}
          for cid, c in sorted(cats.items())}

OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps({"produtos": saida, "categorias": arvore}, ensure_ascii=False, indent=1),
               encoding="utf-8")

nvar = sum(len(p["variantes"]) for p in saida)
sem_preco = [p["nome"] for p in saida
             if not p["preco_cheio"] and not any(v["preco_cheio"] for v in p["variantes"])]
log(f"\nOK: {len(saida)} produtos · {nvar} variantes · "
    f"{sum(len(p['imagens']) for p in saida)} imagens · {len(arvore)} categorias")
log(f"sem imagem: {sum(1 for p in saida if not p['imagens'])} · "
    f"sem descrição: {sum(1 for p in saida if not p['descricao_html'].strip())} · "
    f"sem tamanho: {sum(1 for p in saida for v in p['variantes'] if not v['tamanho'])} variante(s)")
if _POSICAO_STR[0]:
    log(f"nota: {_POSICAO_STR[0]} imagem(ns) vieram com `posicao` não-numérica (tipo misto da LI)")
if sem_preco:
    log(f"SEM PREÇO ({len(sem_preco)}): {sem_preco}")
print(OUT)
