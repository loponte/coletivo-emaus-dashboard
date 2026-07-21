"""test_paginacao.py — a paginação da LI perde objetos por ordem instável (Plano 130).
Estilo lazy do repo: asserts + print("OK"), sem framework. Rode:
cd collector && uv run python test_paginacao.py"""
import loja_api

# Cenário: 3 produtos, mas /produto_preco/ pagina com ordem instável e só entrega
# o preço de 1 deles (o do produto 1 vem repetido, o dos produtos 2 e 3 some).
_PRODUTOS = [{"id": 1, "nome": "A", "sku": "a", "ativo": True},
             {"id": 2, "nome": "B", "sku": "b", "ativo": True},
             {"id": 3, "nome": "C", "sku": "c", "ativo": True}]
_PRECO1 = {"id": 11, "produto": "/api/v1/produto/1", "cheio": "10.0", "promocional": None}
_PRECOS_INDIVIDUAIS = {
    "2": {"id": 12, "produto": "/api/v1/produto/2", "cheio": "20.0", "promocional": "15.0"},
    "3": {"id": 13, "produto": "/api/v1/produto/3", "cheio": "30.0", "promocional": None},
}


def _fake_get_json(path_or_url, params=None, **kw):
    p = str(path_or_url)
    # GET individual de preço: produto_preco/<pid>/
    if p.startswith("produto_preco/") and p != "produto_preco/":
        return _PRECOS_INDIVIDUAIS.get(p.split("/")[1])
    off = (params or {}).get("offset", 0)
    if p == "produto/":
        return {"meta": {"total_count": 3}, "objects": _PRODUTOS if off == 0 else []}
    if p == "produto_preco/":
        # total_count promete 3, mas as duas "páginas" devolvem o MESMO objeto:
        # é exatamente o modo de falha real da LI (HTTP 200, objeto válido, repetido).
        return {"meta": {"total_count": 3}, "objects": [_PRECO1]}
    raise AssertionError(f"caminho inesperado no teste: {p}")


_orig = loja_api._get_json
loja_api._get_json = _fake_get_json
try:
    cat = loja_api.fetch_catalog()
finally:
    loja_api._get_json = _orig

# 1) nenhum produto pode ficar sem preço por causa da paginação
assert cat["1"]["cheio"] == 10.0, f"produto 1 deveria custar 10, veio {cat['1']['cheio']}"
assert cat["2"]["cheio"] == 20.0, \
    f"produto 2 sumiu da paginação e NÃO foi completado por GET individual (veio {cat['2']['cheio']})"
assert cat["3"]["cheio"] == 30.0, \
    f"produto 3 sumiu da paginação e NÃO foi completado por GET individual (veio {cat['3']['cheio']})"

# 2) o promocional também tem que vir pelo caminho de reparo
assert cat["2"]["promocional"] == 15.0, "o promocional do produto 2 se perdeu no reparo"

# 3) o reparo não pode inventar produto que não existe no catálogo
assert set(cat) == {"1", "2", "3"}, f"catálogo com ids inesperados: {sorted(cat)}"

print("OK")
