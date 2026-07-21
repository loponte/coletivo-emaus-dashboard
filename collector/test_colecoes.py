"""test_colecoes.py — checks mínimos de cria_colecoes_shopify.py (Plano 133).
Estilo lazy do repo: asserts + print("OK"), sem framework, rede stubada. Rode:
cd collector && python3 test_colecoes.py"""
from pathlib import Path

import cria_colecoes_shopify as cc
import shopify_api

# ---------------------------------------------------------------------------------
# Dataset sintético: raiz(Masculino, com produto direto) -> filho(Jaqueta e Moletom,
# com produto direto) -> neto(Oversized); homônimas fundidas em ramos diferentes
# (CAMISETAS filha de Masculino / Camisetas raiz); "LUZ" pra travar a sigla falsa;
# o alias real de "Camisetas Oversized" (id real da produção); os 2 descartes do
# operador (ids reais) + 1 categoria sem produto.
DADOS = {
    "categorias": {
        "100": {"nome": "Masculino", "pai": None, "descricao_html": "<p>masc</p>", "url_li": ""},
        "200": {"nome": "Jaqueta e Moletom", "pai": "100", "descricao_html": "<p>jaquetas</p>", "url_li": ""},
        "300": {"nome": "Oversized", "pai": "200", "descricao_html": "", "url_li": ""},
        "10": {"nome": "CAMISETAS", "pai": "100", "descricao_html": "", "url_li": ""},
        "11": {"nome": "Camisetas", "pai": None, "descricao_html": "", "url_li": ""},
        "50": {"nome": "LUZ", "pai": None, "descricao_html": "", "url_li": ""},
        "22992593": {"nome": "Camisetas Oversized", "pai": None, "descricao_html": "", "url_li": ""},
        "24222742": {"nome": "CATEGORIA VITRINE (TESTE)", "pai": None, "descricao_html": "", "url_li": ""},
        "2729001": {"nome": "Livross", "pai": None, "descricao_html": "", "url_li": ""},
        "900": {"nome": "Sem Produto", "pai": None, "descricao_html": "", "url_li": ""},
    },
    "produtos": [
        {"li_id": "p1", "categorias": ["300"]},
        {"li_id": "p2", "categorias": ["200"]},
        {"li_id": "p3", "categorias": ["10"]},
        {"li_id": "p4", "categorias": ["11"]},
        {"li_id": "p5", "categorias": ["50"]},
        {"li_id": "p6", "categorias": ["22992593"]},
        {"li_id": "p7", "categorias": ["24222742"]},
        {"li_id": "p8", "categorias": ["2729001"]},
        {"li_id": "p9", "categorias": ["100"]},
        {"li_id": "p10", "categorias": [], "preco_promocional": 25.0},           # promo no pai
        {"li_id": "p11", "categorias": [], "variantes": [{"preco_promocional": 15.0}]},  # promo só na variante
        {"li_id": "p12", "categorias": [], "preco_promocional": 0, "variantes": [{"preco_promocional": 0}]},  # sem promo
    ],
}

grupos, excluidos = cc.montar_grupos(DADOS)
cc.classificar_pai_filho(DADOS, grupos)
ordem = cc.ordem_criacao(grupos)

# 1) árvore: folha/pai + ordem de criação de baixo pra cima -------------------------
assert set(grupos) == {"masculino", "jaqueta-e-moletom", "oversized", "camisetas", "luz",
                        "camisetas-oversised", "outlet"}, grupos.keys()
assert grupos["oversized"]["filhos"] == [], "Oversized é folha (neto, ninguém pende dele)"
assert grupos["jaqueta-e-moletom"]["filhos"] == ["oversized"], "Jaqueta e Moletom é pai de Oversized"
assert grupos["masculino"]["filhos"] == ["camisetas", "jaqueta-e-moletom"], grupos["masculino"]["filhos"]
assert ordem.index("oversized") < ordem.index("jaqueta-e-moletom") < ordem.index("masculino"), \
    f"neto tem que ser criado antes do filho, que tem que vir antes da raiz: {ordem}"
assert ordem.index("camisetas") < ordem.index("masculino"), ordem
print("OK: árvore raiz->filho->neto classificada certo e criada de baixo pra cima")

# 2) condição de tag: TAGGED_WITH + values=li-cat:<id> -------------------------------
payload_folha = cc.payload_criacao(grupos["oversized"], mapa_gid={})
cond = payload_folha["sources"][0]["source"]["inclusion"]["conditions"][0]["productTag"]
assert cond == {"matchType": "ANY", "relation": "TAGGED_WITH", "values": ["li-cat:300"]}, cond
print("OK: payload de folha usa relation=TAGGED_WITH e values=['li-cat:<id>']")

# 3) fusão de homônimas: CAMISETAS (filha) + Camisetas (raiz) -> 1 coleção com os 2 ids
assert grupos["camisetas"]["ids"] == ["10", "11"], grupos["camisetas"]["ids"]
payload_fundido = cc.payload_criacao(grupos["camisetas"], mapa_gid={})
valores = payload_fundido["sources"][0]["source"]["inclusion"]["conditions"][0]["productTag"]["values"]
assert set(valores) == {"li-cat:10", "li-cat:11"}, valores
assert grupos["camisetas"]["n_produtos"] == 2, "p3 (via 10) e p4 (via 11) — 2 produtos distintos"
print("OK: homônimas em ramos diferentes viram 1 coleção com os 2 ids no values")

# 4) Title Case pt-BR: siglas, sigla curta falsa, '(' + maiúscula, e agora também
#    preposição/artigo/conjunção minúsculos fora da 1ª palavra (mas maiúsculos NA
#    1ª palavra) e verbo (Is) NÃO rebaixado -----------------------------------------
assert cc.titulo("CAMISETAS") == "Camisetas", cc.titulo("CAMISETAS")
assert cc.titulo("LUZ") == "Luz", cc.titulo("LUZ")  # 3 letras mas NÃO está em SIGLAS
assert cc.titulo("(AZUL)") == "(Azul)", cc.titulo("(AZUL)")  # 1º char não-letra não pode travar a capitalização
assert cc.titulo("DTG feminino") == "DTG Feminino", cc.titulo("DTG feminino")  # sigla real preservada
assert cc.titulo("JAQUETA E MOLETOM") == "Jaqueta e Moletom", cc.titulo("JAQUETA E MOLETOM")  # preposição no meio -> minúscula
assert cc.titulo("TRAÇOS DA FÉ") == "Traços da Fé", cc.titulo("TRAÇOS DA FÉ")
assert cc.titulo("5 LINGUAGENS DO AMOR") == "5 Linguagens do Amor", cc.titulo("5 LINGUAGENS DO AMOR")
assert cc.titulo("OVERSIZED LION OF JUDAH OFF WHITE (DTG)") == "Oversized Lion of Judah Off White (DTG)", \
    cc.titulo("OVERSIZED LION OF JUDAH OFF WHITE (DTG)")
assert cc.titulo("CAMISETA JESUS IS KING") == "Camiseta Jesus Is King", cc.titulo("CAMISETA JESUS IS KING")  # verbo não é preposição
assert cc.titulo("A LUZ") == "A Luz", cc.titulo("A LUZ")  # preposição como 1ª palavra continua maiúscula
assert grupos["luz"]["titulo"] == "Luz", grupos["luz"]["titulo"]
TITULOS_ESPERADOS = {
    "masculino": "Masculino", "jaqueta-e-moletom": "Jaqueta e Moletom", "oversized": "Oversized",
    "camisetas": "Camisetas", "luz": "Luz", "camisetas-oversised": "Camisetas Oversized", "outlet": "Outlet",
}
assert {h: g["titulo"] for h, g in grupos.items()} == TITULOS_ESPERADOS, grupos
for h, tit in TITULOS_ESPERADOS.items():
    # nenhum título com letra deveria ficar inteiramente em caixa alta (siglas isoladas à parte —
    # nenhuma aqui é só sigla), nem ter minúscula logo após um '(', nem começar em minúscula
    assert any(c.islower() for c in tit), f"{h!r} ficou em caixa alta: {tit!r}"
    assert "(" not in tit or not tit[tit.index("(") + 1].islower(), f"{h!r}: minúscula após '(': {tit!r}"
    assert tit[0].isupper() or not tit[0].isalpha(), f"{h!r} começa em minúscula: {tit!r}"
print("OK: Title Case pt-BR — preposição minúscula fora da 1ª palavra, maiúscula NA 1ª, verbo preservado")

# 5) aliases: usa o handle antigo (grafia da loja) e grava o título corrigido -------
assert grupos["camisetas-oversised"]["handle"] == "camisetas-oversised", grupos["camisetas-oversised"]
assert grupos["camisetas-oversised"]["titulo"] == "Camisetas Oversized", grupos["camisetas-oversised"]["titulo"]
print("OK: alias 'Camisetas Oversized' usa handle camisetas-oversised com título corrigido")

# 6) exclusões: descarte do operador + 0 produto não geram coleção -------------------
todos_ids = {i for g in grupos.values() for i in g["ids"]}
assert "24222742" not in todos_ids and "2729001" not in todos_ids and "900" not in todos_ids
assert excluidos["24222742"].startswith("descarte do operador")
assert excluidos["2729001"].startswith("descarte do operador")
assert excluidos["900"] == "sem produto online (0 no JSON)"
print("OK: CATEGORIA VITRINE (TESTE), Livross e categoria sem produto não geram coleção")

# 7) Outlet: grupo especial por preço promocional, sem id de LI ---------------------
assert grupos["outlet"]["ids"] == [], "Outlet não tem id de LI — não é categoria, é condição de preço"
assert grupos["outlet"]["filhos"] == [], "Outlet é folha, não entra como filha de ninguém"
assert grupos["outlet"]["n_produtos"] == 2, "p10 (promo no pai) e p11 (promo só na variante); p12 não conta"
payload_outlet = cc.payload_criacao(grupos["outlet"], mapa_gid={})
condicoes_outlet = payload_outlet["sources"][0]["source"]["inclusion"]["conditions"]
assert condicoes_outlet == [{"variantCompareAtPrice": {"relation": "IS_SET"}}], condicoes_outlet
assert not any("productTag" in c for c in condicoes_outlet), "Outlet não pode ter condição de tag"
print("OK: Outlet usa variantCompareAtPrice IS_SET, sem productTag e sem id de LI")

# 8) regressão (bug ao vivo 2026-07-21, camisetas-slim-fit): update de uma fonte de
#    condições já existente usa conditionsToCreate/conditionsToDelete — a chave
#    'conditions' NÃO existe em CollectionUpdateSourceInclusionInput ("Field is not
#    defined"). Também confere que os ids das condições velhas viram conditionsToDelete --
fonte_existente_com_lixo = {
    "__typename": "CollectionConditionsSource",
    "id": "gid://shopify/CollectionConditionsSource/999",
    "inclusion": {"conditions": [{"id": "gid://shopify/CollectionSourceInclusionConditionProductCategory/1"}]},
}
payload_upd = cc.payload_atualizacao(grupos["oversized"], "gid://shopify/Collection/1",
                                      [fonte_existente_com_lixo], mapa_gid={})
inclusion_upd = payload_upd["sourcesToUpdate"][0]["condition"]["inclusion"]
assert "conditions" not in inclusion_upd, f"'conditions' não existe em CollectionUpdateSourceInclusionInput: {inclusion_upd}"
assert inclusion_upd["conditionsToCreate"] == [
    {"productTag": {"matchType": "ANY", "relation": "TAGGED_WITH", "values": ["li-cat:300"]}}
], inclusion_upd
assert inclusion_upd["conditionsToDelete"] == ["gid://shopify/CollectionSourceInclusionConditionProductCategory/1"], inclusion_upd
print("OK: update de fonte de condições usa conditionsToCreate/conditionsToDelete, nunca 'conditions'")

# 9) pai com produto direto: 2 fontes (subCollections + tag) -------------------------
mapa_gid_fake = {
    "oversized": "gid://shopify/Collection/1",
    "camisetas": "gid://shopify/Collection/2",
    "jaqueta-e-moletom": "gid://shopify/Collection/3",
}
payload_pai = cc.payload_criacao(grupos["jaqueta-e-moletom"], mapa_gid={"oversized": "gid://shopify/Collection/1"})
assert len(payload_pai["sources"]) == 2, "Jaqueta e Moletom tem filho (Oversized) E produto direto (p2) -> 2 fontes"
assert "subCollections" in payload_pai["sources"][0]
assert "source" in payload_pai["sources"][1]
payload_masc = cc.payload_criacao(grupos["masculino"], mapa_gid=mapa_gid_fake)
assert len(payload_masc["sources"]) == 2, "Masculino tem 2 filhos E produto direto (p9) -> 2 fontes"
print("OK: nó-pai com produto direto ganha as 2 fontes (subCollections + tag)")

# 10) limite real da Shopify (achado ao vivo 2026-07-21 por bisseção contra a loja:
#     10 funciona, 11 devolve 'Too many sub-collections'): >10 filhos quebra em mais de
#     uma fonte subCollections, reaproveitando fontes existentes e criando só o que falta --
grupo_grande = {"handle": "grande", "titulo": "Grande", "ids": [], "n_produtos": 0,
                "descricao_html": "", "filhos": [f"f{i}" for i in range(12)]}  # 12 > MAX_FILHOS_POR_FONTE (10)
mapa_gid_grande = {f"f{i}": f"gid://shopify/Collection/{i}" for i in range(12)}
payload_criacao_grande = cc.payload_criacao(grupo_grande, mapa_gid_grande)
assert len(payload_criacao_grande["sources"]) == 2, "12 filhos / 10 por fonte -> 2 fontes subCollections"
tamanhos = sorted(len(s["subCollections"]["collectionIds"]) for s in payload_criacao_grande["sources"])
assert tamanhos == [2, 10], tamanhos
todos_filhos_gid = {gid for s in payload_criacao_grande["sources"] for gid in s["subCollections"]["collectionIds"]}
assert todos_filhos_gid == set(mapa_gid_grande.values()), "nenhum filho pode ficar de fora quando quebra em várias fontes"

fonte_sub_existente = {"__typename": "CollectionSubCollectionsSource", "id": "gid://shopify/CollectionSubCollectionsSource/1"}
payload_upd_grande = cc.payload_atualizacao(grupo_grande, "gid://shopify/Collection/GRANDE",
                                             [fonte_sub_existente], mapa_gid_grande)
assert len(payload_upd_grande["sourcesToUpdate"]) == 1, "reaproveita a fonte existente pro 1º pedaço"
assert payload_upd_grande["sourcesToUpdate"][0]["subCollections"]["id"] == "gid://shopify/CollectionSubCollectionsSource/1"
assert len(payload_upd_grande["sourcesToCreate"]) == 1, "cria só a fonte que falta pro 2º pedaço"
assert "sourcesToDelete" not in payload_upd_grande, "não sobrou fonte pra apagar (1 existente, 2 necessárias)"
print("OK: >10 filhos quebra em múltiplas fontes subCollections, reaproveitando o que já existe")

# 11) idempotência: collectionByHandle-equivalente encontra -> collectionUpdate,
#    nunca collectionCreate; e nenhuma chamada usa productSet/collectionAddProducts* --
_ORIG_EXECUTAR = shopify_api.executar
_ORIG_CARREGAR = cc.carregar_dados
_ORIG_OUTPUT = cc.OUTPUT_JSON

chamadas = []


def _fake_executar(query, variables=None):
    chamadas.append((query, variables or {}))
    if "collections(first: 100" in query:
        # só "oversized" já existe na loja — os outros 5 grupos são novos
        node = {"id": "gid://shopify/Collection/JA-EXISTIA", "handle": "oversized", "title": "Oversized",
                "sources": []}
        return {"collections": {"edges": [{"cursor": "c1", "node": node}], "pageInfo": {"hasNextPage": False}}}
    if "collectionCreate(" in query:
        c = variables["collection"]
        return {"collectionCreate": {"collection": {"id": f"gid://shopify/Collection/NOVA-{c['handle']}",
                                                      "handle": c["handle"]}, "userErrors": []}}
    if "collectionUpdate(" in query:
        c = variables["collection"]
        return {"collectionUpdate": {"collection": {"id": c["id"], "handle": c["handle"]}, "userErrors": []}}
    raise AssertionError(f"query inesperada no stub de teste: {query[:120]}")


import tempfile

tmp_out = Path(tempfile.mkdtemp()) / "shopify_colecoes.json"
shopify_api.executar = _fake_executar
cc.carregar_dados = lambda *a, **k: DADOS
cc.OUTPUT_JSON = tmp_out
try:
    resultado = cc.modo_colecoes()
finally:
    shopify_api.executar = _ORIG_EXECUTAR
    cc.carregar_dados = _ORIG_CARREGAR
    cc.OUTPUT_JSON = _ORIG_OUTPUT

texto_chamadas = " ".join(q for q, _ in chamadas)
assert "collectionUpdate(" in texto_chamadas and any(
    "collectionUpdate(" in q and v.get("collection", {}).get("handle") == "oversized"
    for q, v in chamadas
), "handle já existente ('oversized') tinha que virar collectionUpdate"
n_creates_oversized = sum(1 for q, v in chamadas if "collectionCreate(" in q and v.get("collection", {}).get("handle") == "oversized")
assert n_creates_oversized == 0, "NUNCA pode chamar collectionCreate pra um handle que já existe (não é upsert)"
assert tmp_out.exists(), "shopify_colecoes.json deveria ter sido gravado"
gravado = tmp_out.read_text(encoding="utf-8")
assert '"300"' in gravado and "gid://shopify/Collection/JA-EXISTIA" in gravado
print("OK: handle existente vira collectionUpdate, nunca collectionCreate; mapa gravado em shopify_colecoes.json")

for nome_proibido in ("productSet", "collectionAddProducts", "collectionAddProductsV2"):
    assert nome_proibido not in texto_chamadas, f"chamada proibida disparada: {nome_proibido}"
for arq in (Path(__file__).parent / "cria_colecoes_shopify.py", Path(__file__).parent / "shopify_api.py"):
    fonte = arq.read_text(encoding="utf-8")
    for nome_proibido in ("productSet", "collectionAddProducts", "collectionAddProductsV2"):
        assert nome_proibido not in fonte, f"{arq.name} menciona {nome_proibido} — não pode nem existir no código"
print("OK: nenhum código/chamada usa productSet, collectionAddProducts ou collectionAddProductsV2")

print("OK", "test_colecoes: 11/11 checks")
