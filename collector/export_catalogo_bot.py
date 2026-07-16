"""Snapshot de catálogo pro bot de WhatsApp: só o que ele pode oferecer.
Reusa fetch_catalog()/fetch_stock() do collector — não chama endpoint novo."""
import json, re, urllib.request
from loja_api import fetch_catalog, fetch_stock

LOJA_URL = "https://www.coletivoemaus.com"     # COM www (app-gestao.js:31: sem www não carrega)
VAR = re.compile(r"-[a-z0-9]{1,3}$", re.I)     # MESMO regex de loja_analyze.py:319 / app-gestao.js:52
ORDEM = {"PP": 0, "P": 1, "M": 2, "G": 3, "GG": 4, "XG": 5, "XGG": 6, "U": 9, "ÚNICO": 9}

# Imagem do produto: vem do CDN da LI, só na PÁGINA (a API produto/ não traz).
# Caminho /produto/ distingue da logo (/logo/). Normaliza o tamanho pra 620x1000 (bom no zap).
R_IMG = re.compile(
    r'cdn\.awsli\.com\.br/\d+x\d+/(\d+/\d+/produto/\d+/[^"\'\s?]+\.(?:jpg|jpeg|png|webp))', re.I)

def imagem_url_do_html(html):
    """Extrai a 1ª imagem de produto do HTML da página. Pura/testável. None se não achar."""
    m = R_IMG.search(html or "")
    return f"https://cdn.awsli.com.br/620x1000/{m.group(1)}" if m else None

def imagem_da_pagina(url):
    """GET na página do produto → URL da imagem no CDN. Tolerante: qualquer erro → None."""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as r:
            html = r.read().decode("utf-8", "replace")
        return imagem_url_do_html(html)
    except Exception:
        return None

def _base(sku): return VAR.sub("", sku or "")
def _tam(sku, base): return sku[len(base) + 1:].upper() if sku and len(sku) > len(base) else "ÚNICO"

def montar() -> dict:
    cat, stock = fetch_catalog(), fetch_stock()
    familias = {}
    for pid, m in cat.items():
        familias.setdefault(_base(m.get("sku") or ""), []).append((pid, m))

    pecas = {}
    for base, membros in familias.items():
        pai = next((m for _, m in membros if (m.get("apelido") or "").startswith("/")), None)
        # ELEGIBILIDADE: pai ATIVO e com apelido. Existem 6.148 variações ativas cujo PAI foi
        # desativado (página fora do ar) — sem este filtro o bot manda link morto.
        if not pai or not pai.get("ativo"):
            continue
        filhos = [(pid, m) for pid, m in membros if (m.get("sku") or "") != base and m.get("ativo")]
        if filhos:
            grade = [{"tamanho": _tam(m["sku"], base), "sku": m["sku"], "id": pid,
                      "estoque": int(stock.get(pid, 0) or 0), "preco": m.get("cheio") or 0.0}
                     for pid, m in filhos]
        else:  # boné, sacola: produto sem variação. Sem isso, some do catálogo.
            pid_pai = next(pid for pid, m in membros if m is pai)
            grade = [{"tamanho": "ÚNICO", "sku": base, "id": pid_pai,
                      "estoque": int(stock.get(pid_pai, 0) or 0), "preco": pai.get("cheio") or 0.0}]
        grade.sort(key=lambda g: ORDEM.get(g["tamanho"], 50))

        precos = [g["preco"] for g in grade if g["preco"] > 0]
        pecas[base] = {
            "nome": pai["nome"], "sku_base": base,
            "url": LOJA_URL + pai["apelido"],
            "preco": min(precos) if precos else None,   # None = SEM PREÇO (635 famílias). Nunca chutar.
            "grade": grade,
        }
    return pecas

if __name__ == "__main__":
    pecas = montar()
    loja = json.load(open("../web/data/loja.json"))
    def baldes(chave):   # cruza os baldes já calculados com as peças elegíveis
        vistos, out = set(), []
        for r in loja["estoque"][chave]:
            b = _base(r["sku"])
            if b in pecas and b not in vistos and any(g["estoque"] > 0 for g in pecas[b]["grade"]):
                vistos.add(b); out.append(pecas[b])
        return out[:8]
    girar, acabando = baldes("parado"), baldes("baixo")
    for p in girar + acabando:
        p["imagem"] = imagem_da_pagina(p["url"])   # None se a página não devolver foto
    print(json.dumps({
        "gerado_em": loja["generated_at"],
        "girar":    girar,     # muito estoque + zero venda 90d
        "acabando": acabando,  # vende e está acabando
    }, ensure_ascii=False, indent=1))
