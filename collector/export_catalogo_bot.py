"""Snapshot de catálogo pro bot de WhatsApp: só o que ele pode oferecer.
Reusa fetch_catalog()/fetch_stock() do collector — não chama endpoint novo."""
import json, re
from loja_api import fetch_catalog, fetch_stock

LOJA_URL = "https://www.coletivoemaus.com"     # COM www (app-gestao.js:31: sem www não carrega)
VAR = re.compile(r"-[a-z0-9]{1,3}$", re.I)     # MESMO regex de loja_analyze.py:319 / app-gestao.js:52
ORDEM = {"PP": 0, "P": 1, "M": 2, "G": 3, "GG": 4, "XG": 5, "XGG": 6, "U": 9, "ÚNICO": 9}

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
    print(json.dumps({
        "gerado_em": loja["generated_at"],
        "girar":    baldes("parado"),   # muito estoque + zero venda 90d = "mais estoque"/"pouca venda"
        "acabando": baldes("baixo"),    # vende e está acabando
    }, ensure_ascii=False, indent=1))
