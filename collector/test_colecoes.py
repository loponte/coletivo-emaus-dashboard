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

# 2) condição de tag: TAGGED_WITH + values=li-cat:<id>; MAIS a condição de estoque
#    (decisão do operador 2026-07-22), com matchType ALL no nível de cima -------------
payload_folha = cc.payload_criacao(grupos["oversized"], mapa_gid={})
inclusion_folha = payload_folha["sources"][0]["source"]["inclusion"]
cond = inclusion_folha["conditions"][0]["productTag"]
assert cond == {"matchType": "ANY", "relation": "TAGGED_WITH", "values": ["li-cat:300"]}, cond
assert inclusion_folha["conditions"][1] == cc.CONDICAO_ESTOQUE, inclusion_folha
assert inclusion_folha["matchType"] == "ALL", "2 condições (tag E estoque) -> matchType tem que ser ALL"
print("OK: payload de folha usa TAGGED_WITH + estoque>0, matchType ALL (productTag.matchType interno continua ANY)")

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
inclusion_outlet = payload_outlet["sources"][0]["source"]["inclusion"]
condicoes_outlet = inclusion_outlet["conditions"]
assert condicoes_outlet == [{"variantCompareAtPrice": {"relation": "IS_SET"}}, cc.CONDICAO_ESTOQUE], condicoes_outlet
assert not any("productTag" in c for c in condicoes_outlet), "Outlet não pode ter condição de tag"
assert inclusion_outlet["matchType"] == "ALL", "Outlet: preço E estoque, matchType ALL"
print("OK: Outlet usa variantCompareAtPrice IS_SET + estoque>0 (matchType ALL), sem productTag e sem id de LI")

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
    {"productTag": {"matchType": "ANY", "relation": "TAGGED_WITH", "values": ["li-cat:300"]}},
    cc.CONDICAO_ESTOQUE,
], inclusion_upd
assert inclusion_upd["matchType"] == "ALL", inclusion_upd
assert inclusion_upd["conditionsToDelete"] == ["gid://shopify/CollectionSourceInclusionConditionProductCategory/1"], inclusion_upd
print("OK: update de fonte de condições usa conditionsToCreate/conditionsToDelete (com estoque), nunca 'conditions'")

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
assert "conditions" not in payload_pai["sources"][0]["subCollections"], \
    "subCollections NUNCA leva condição (nem de estoque) — herda das filhas, que já vêm filtradas"
payload_masc = cc.payload_criacao(grupos["masculino"], mapa_gid=mapa_gid_fake)
assert len(payload_masc["sources"]) == 2, "Masculino tem 2 filhos E produto direto (p9) -> 2 fontes"
print("OK: nó-pai com produto direto ganha as 2 fontes (subCollections + tag); subCollections nunca leva condição")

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
        # só "oversized" já existe na loja e já publicada — os outros 6 grupos são novos.
        # NÃO trata publications(first:/publishablePublish( de propósito: --colecoes NUNCA
        # pode chamar publish (decisão do operador) — se chamar, o stub explode aqui embaixo.
        node = {"id": "gid://shopify/Collection/JA-EXISTIA", "handle": "oversized", "title": "Oversized",
                "resourcePublicationsCount": {"count": 1}, "sources": []}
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

# 12) --colecoes NUNCA publica (decisão do operador, corrigida 2026-07-22: "não
#     quero que publique automaticamente" — nada que atinja o cliente final
#     acontece como efeito colateral). O stub já explodiria se publishablePublish
#     fosse chamado (não trata essa query); confirma aqui também, explícito -----
assert not any("publishablePublish(" in q for q, _ in chamadas), \
    "--colecoes NUNCA pode chamar publishablePublish — publicar é só o modo --publicar, explícito"
print("OK: --colecoes cria/atualiza mas NUNCA publica sozinho (publishablePublish só existe no --publicar)")

# 13) --publicar é o ÚNICO caminho que publica: idempotente (pula quem já tem
#     canal) e ACCESS_DENIED não derruba a execução — aplicado ao modo inteiro,
#     não só à função isolada -------------------------------------------------------
chamadas_publicar_modo = []


def _fake_publicar_ok(query, variables=None):
    chamadas_publicar_modo.append((query, variables or {}))
    if "collections(first: 100" in query:
        nodes = [
            {"id": "gid://shopify/Collection/JA-PUBLICADA", "handle": "oversized", "title": "Oversized",
             "resourcePublicationsCount": {"count": 2}, "sources": []},
            {"id": "gid://shopify/Collection/SEM-CANAL", "handle": "outlet", "title": "Outlet",
             "resourcePublicationsCount": {"count": 0}, "sources": []},
        ]
        edges = [{"cursor": str(i), "node": n} for i, n in enumerate(nodes)]
        return {"collections": {"edges": edges, "pageInfo": {"hasNextPage": False}}}
    if "publications(first:" in query:
        return {"publications": {"nodes": [{"id": "gid://shopify/Publication/1", "name": "Online Store"}]}}
    if "publishablePublish(" in query:
        return {"publishablePublish": {"userErrors": []}}
    raise AssertionError(f"query inesperada no stub de teste: {query[:120]}")


cc.carregar_dados = lambda *a, **k: DADOS
cc._publication_online_store_cache.clear()
shopify_api.executar = _fake_publicar_ok
try:
    cc.modo_publicar()
finally:
    shopify_api.executar = _ORIG_EXECUTAR
    cc.carregar_dados = _ORIG_CARREGAR

ids_publicados_modo = {v["id"] for q, v in chamadas_publicar_modo if "publishablePublish(" in q}
assert ids_publicados_modo == {"gid://shopify/Collection/SEM-CANAL"}, ids_publicados_modo
print("OK: --publicar publica só quem está sem canal (idempotente — pula quem já tem)")

chamadas_publicar_denied = []


def _fake_publicar_denied(query, variables=None):
    chamadas_publicar_denied.append(query)
    if "collections(first: 100" in query:
        node = {"id": "gid://shopify/Collection/SEM-CANAL-2", "handle": "outlet", "title": "Outlet",
                "resourcePublicationsCount": {"count": 0}, "sources": []}
        return {"collections": {"edges": [{"cursor": "0", "node": node}], "pageInfo": {"hasNextPage": False}}}
    if "publications(first:" in query:
        return {"publications": {"nodes": [{"id": "gid://shopify/Publication/1", "name": "Online Store"}]}}
    raise shopify_api.ShopifyError("erro fatal ({'ACCESS_DENIED'}): [{'message': 'Access denied for publishablePublish field.'}]")


cc.carregar_dados = lambda *a, **k: DADOS
cc._publication_online_store_cache.clear()
shopify_api.executar = _fake_publicar_denied
try:
    cc.modo_publicar()  # NÃO pode levantar
finally:
    shopify_api.executar = _ORIG_EXECUTAR
    cc.carregar_dados = _ORIG_CARREGAR
print("OK: ACCESS_DENIED durante --publicar não derruba a execução (só registra aviso e segue)")

# 14) publicar_online_store isolado: cache de 1 chamada só + ACCESS_DENIED não aborta --
cc._publication_online_store_cache.clear()
chamadas_pub_isolado = []


def _fake_pub_ok(query, variables=None):
    chamadas_pub_isolado.append(query)
    if "publications(first:" in query:
        return {"publications": {"nodes": [{"id": "gid://shopify/Publication/99", "name": "Online Store"}]}}
    return {"publishablePublish": {"userErrors": []}}


shopify_api.executar = _fake_pub_ok
try:
    assert cc.publicar_online_store("gid://shopify/Collection/X") == []
    assert cc.publicar_online_store("gid://shopify/Collection/Y") == []
finally:
    shopify_api.executar = _ORIG_EXECUTAR
n_publications_query = sum(1 for q in chamadas_pub_isolado if "publications(first:" in q)
assert n_publications_query == 1, f"publication 'Online Store' tinha que ser cacheada (1 chamada), veio {n_publications_query}"
print("OK: _publication_online_store() cacheia — 1 chamada só pra N publicações")

cc._publication_online_store_cache.clear()


def _fake_pub_access_denied(query, variables=None):
    if "publications(first:" in query:
        return {"publications": {"nodes": [{"id": "gid://shopify/Publication/1", "name": "Online Store"}]}}
    raise shopify_api.ShopifyError("erro fatal ({'ACCESS_DENIED'}): [{'message': 'Access denied for publishablePublish field.'}]")


shopify_api.executar = _fake_pub_access_denied
try:
    resultado_denied = cc.publicar_online_store("gid://shopify/Collection/X")
finally:
    shopify_api.executar = _ORIG_EXECUTAR
assert resultado_denied and resultado_denied[0].startswith("ACCESS_DENIED"), resultado_denied
print("OK: ACCESS_DENIED (falta write_publications) não derruba a execução — só acumula aviso")

assert cc._precisa_publicar(None) is True, "coleção nova (sem 'atual') sempre precisa publicar"
assert cc._precisa_publicar({"publicacoes": 0}) is True
assert cc._precisa_publicar({"publicacoes": 3}) is False
print("OK: _precisa_publicar só é True pra coleção nova ou com publicacoes==0")

# 15) separação por gênero (decisão do operador 2026-07-21 nº3): achado no piloto —
#     fundir por slug pendura a MESMA coleção em Masculino E Feminino ao mesmo tempo
#     (a calça masculina "Jesus Is King" apareceu na vitrine de Feminino). Regra
#     genérica: sobe a árvore até achar Masculino/Feminino (ids REAIS da LI —
#     123080/461006, não os ids fictícios "100"/"200" do DADOS lá em cima, por isso
#     precisa de um fixture próprio); se um grupo cruza os dois, separa por PAI
#     imediato — sem crave-los-ids do grupo em si, só as 2 raízes de gênero.
DADOS_GENERO = {
    "categorias": {
        "123080": {"nome": "Masculino", "pai": None, "descricao_html": "", "url_li": ""},
        "461006": {"nome": "Feminino", "pai": None, "descricao_html": "", "url_li": ""},
        "9000": {"nome": "Outlet", "pai": None, "descricao_html": "", "url_li": ""},  # pai que NÃO vira coleção (0 produto próprio)
        # (a) conflito real masc/fem -> separa; o de mais produto (fem) fica com o handle limpo
        "700": {"nome": "Conflito", "pai": "123080", "descricao_html": "", "url_li": ""},
        "701": {"nome": "Conflito", "pai": "461006", "descricao_html": "", "url_li": ""},
        # (b) mesmo nome em 2 ramos, mas um deles pendurado num pai que não é gênero
        # (Outlet) -> NÃO é conflito, continua fundido (feito ao mesmo estilo de
        # calcas/camisetas-plus-size/biblias/camisetas/acessorios reais, que não mudam)
        "702": {"nome": "SemConflito", "pai": "123080", "descricao_html": "", "url_li": ""},
        "703": {"nome": "SemConflito", "pai": "9000", "descricao_html": "", "url_li": ""},
        # (c) 3 ramos, o RAIZ (pai=None) vence por ter mais produto -> handle limpo E
        # título puro (sem sufixo) mesmo vencendo; masc/fem perdem, ganham sufixo nos 2
        "704": {"nome": "Tres Ramos", "pai": "123080", "descricao_html": "", "url_li": ""},
        "705": {"nome": "Tres Ramos", "pai": "461006", "descricao_html": "", "url_li": ""},
        "706": {"nome": "Tres Ramos", "pai": None, "descricao_html": "", "url_li": ""},
    },
    "produtos": (
        [{"li_id": "gx1", "categorias": ["123080"]}, {"li_id": "gx2", "categorias": ["461006"]}]
        + [{"li_id": "gx3", "categorias": ["700"]}]                                            # Conflito-masc: 1
        + [{"li_id": f"gx{4+i}", "categorias": ["701"]} for i in range(2)]                     # Conflito-fem: 2 (vence)
        + [{"li_id": f"gx{6+i}", "categorias": ["702"]} for i in range(2)]                     # SemConflito-masc: 2
        + [{"li_id": "gx8", "categorias": ["703"]}]                                            # SemConflito-outlet: 1
        + [{"li_id": "gx9", "categorias": ["704"]}]                                            # TresRamos-masc: 1
        + [{"li_id": f"gx{10+i}", "categorias": ["705"]} for i in range(2)]                    # TresRamos-fem: 2
        + [{"li_id": f"gx{12+i}", "categorias": ["706"]} for i in range(5)]                    # TresRamos-raiz: 5 (vence)
    ),
}
grupos_genero, _ = cc.montar_grupos(DADOS_GENERO)

# (a) separa, o de mais produto (Conflito-feminino, 2>1) fica com o handle limpo
assert "conflito" in grupos_genero and "conflito-masculino" in grupos_genero, grupos_genero.keys()
assert "conflito-feminino" not in grupos_genero, "quem vence fica com o handle LIMPO, não ganha sufixo no handle"
assert grupos_genero["conflito"]["ids"] == ["701"], grupos_genero["conflito"]
assert grupos_genero["conflito"]["titulo"] == "Conflito Feminino", grupos_genero["conflito"]["titulo"]
assert grupos_genero["conflito-masculino"]["ids"] == ["700"]
assert grupos_genero["conflito-masculino"]["titulo"] == "Conflito Masculino"
print("OK (a): grupo com pais Masculino/Feminino separa; quem tem mais produto fica com o handle limpo")

# (b) pai que não é raiz de gênero (Outlet) não conta como conflito -> segue fundido
assert "semconflito" in grupos_genero, grupos_genero.keys()
assert set(grupos_genero["semconflito"]["ids"]) == {"702", "703"}, grupos_genero["semconflito"]
assert "semconflito-masculino" not in grupos_genero and "semconflito-outlet" not in grupos_genero
print("OK (b): grupo com pai que não vira coleção (Outlet) continua fundido, não separa")

# (c) ramo-raiz (pai=None) vence (5 produtos) -> handle limpo E título puro, sem sufixo;
#     os dois perdedores (masc/fem) ganham sufixo no handle E no título
assert "tres-ramos" in grupos_genero and "tres-ramos-masculino" in grupos_genero and "tres-ramos-feminino" in grupos_genero
assert grupos_genero["tres-ramos"]["ids"] == ["706"]
assert grupos_genero["tres-ramos"]["titulo"] == "Tres Ramos", "ramo-raiz vencedor: título PURO, sem sufixo de gênero"
assert grupos_genero["tres-ramos-masculino"]["titulo"] == "Tres Ramos Masculino"
assert grupos_genero["tres-ramos-feminino"]["titulo"] == "Tres Ramos Feminino"
print("OK (c): ramo-raiz sem pai fica com título puro (mesmo vencendo o handle limpo)")

# 16) menu: item pré-existente não mapeado (achado ao vivo: 'Coleções', que não é
#     grupo de migração) é IDENTIFICADO e convertido sem 'id' pro menuUpdate — a
#     lista inteira é substituída, mas o item continua lá (Plano 133 Step 6) ------
item_conhecido = {"id": "gid://shopify/MenuItem/1", "title": "Camisetas", "type": "COLLECTION",
                   "url": "/collections/camisetas", "resourceId": "gid://shopify/Collection/AAA", "items": []}
item_desconhecido = {"id": "gid://shopify/MenuItem/2", "title": "Coleções", "type": "COLLECTION",
                      "url": "/collections/colecoes", "resourceId": "gid://shopify/Collection/ZZZ", "items": []}
gids_nossos_teste = {"gid://shopify/Collection/AAA"}
estranhos_teste = [it for it in [item_conhecido, item_desconhecido] if it.get("resourceId") not in gids_nossos_teste]
assert [it["title"] for it in estranhos_teste] == ["Coleções"], estranhos_teste
convertido = cc._item_para_input(item_desconhecido)
assert convertido == {"title": "Coleções", "type": "COLLECTION", "resourceId": "gid://shopify/Collection/ZZZ"}, convertido
assert "id" not in convertido, "MenuItemUpdateInput não deveria levar o id antigo do item preservado"
print("OK (menu): item pré-existente não mapeado é identificado e convertido sem 'id' (preservado)")

# 17) menu: nunca ultrapassa 3 níveis — um 4º nível vira IRMÃO do 3º (achatado),
#     nenhuma categoria é descartada ------------------------------------------------
grupos_menu = {
    "raiz": {"handle": "raiz", "titulo": "Raiz", "filhos": ["filho"]},
    "filho": {"handle": "filho", "titulo": "Filho", "filhos": ["neto"]},
    "neto": {"handle": "neto", "titulo": "Neto", "filhos": ["bisneto"]},
    "bisneto": {"handle": "bisneto", "titulo": "Bisneto", "filhos": []},
}
mapa_gid_menu = {h: f"gid://shopify/Collection/{h}" for h in grupos_menu}
achatados_teste: list = []
items_menu = cc.montar_items_menu(grupos_menu, mapa_gid_menu, ["raiz"], 1, achatados_teste)


def _profundidade_maxima(items, prof=1):
    maior = prof
    for it in items:
        if it.get("items"):
            maior = max(maior, _profundidade_maxima(it["items"], prof + 1))
    return maior


assert _profundidade_maxima(items_menu) <= 3, "árvore do menu passou de 3 níveis"
assert achatados_teste == [("Neto", ["Bisneto"])], achatados_teste
nivel3 = items_menu[0]["items"][0]["items"]  # raiz -> filho -> [neto, bisneto] (irmãos)
assert [it["title"] for it in nivel3] == ["Neto", "Bisneto"], nivel3
assert "items" not in nivel3[0], "item achatado não pode ter 'items' — senão criaria o 4º nível de novo"
print("OK (menu): 4º nível é achatado como irmão no 3º; nenhuma categoria é descartada")

# 18) --condicoes (decisão do operador 2026-07-22 nº2): SÓ atualiza quem já existe
#     — o operador apagou 17 coleções à mão e renomeou outra; --condicoes NUNCA
#     pode recriar as apagadas nem mexer em title/handle/descriptionHtml (senão
#     desfaz o rename). Só "oversized" e "masculino" existem na loja fake abaixo —
#     os outros 5 grupos do DADOS têm que ser ignorados e reportados ---------------
chamadas_condicoes = []


def _sources_pos_condicoes(ja_com_estoque: bool) -> list:
    """sources como a loja devolveria: sem a condição de estoque (estado ANTES do
    --condicoes) ou já com ela (estado DEPOIS — pra testar idempotência)."""
    cond_extra = [{"id": "gid://shopify/CollectionSourceInclusionConditionVariantInventory/9"}] if ja_com_estoque else []
    return {
        "oversized": [{"__typename": "CollectionConditionsSource", "id": "gid://shopify/CollectionConditionsSource/1",
                        "title": "Oversized", "inclusion": {"conditions": [{"id": "gid://.../tag1"}] + cond_extra}}],
        "masculino": [
            {"__typename": "CollectionSubCollectionsSource", "id": "gid://shopify/CollectionSubCollectionsSource/1",
             "title": "Masculino"},
            {"__typename": "CollectionConditionsSource", "id": "gid://shopify/CollectionConditionsSource/2",
             "title": "Masculino", "inclusion": {"conditions": [{"id": "gid://.../tag2"}] + cond_extra}},
        ],
    }


def _fake_condicoes_factory(ja_com_estoque: bool):
    def _fake(query, variables=None):
        chamadas_condicoes.append((query, variables or {}))
        if "collectionCreate(" in query:
            raise AssertionError("--condicoes NUNCA pode chamar collectionCreate")
        if "collections(first: 100" in query:
            fontes = _sources_pos_condicoes(ja_com_estoque)
            nodes = [
                {"id": "gid://shopify/Collection/OVERSIZED", "handle": "oversized", "title": "Oversized",
                 "resourcePublicationsCount": {"count": 1}, "sources": fontes["oversized"]},
                {"id": "gid://shopify/Collection/MASCULINO", "handle": "masculino",
                 "title": "Masculino Renomeado Manualmente",  # simula ajuste manual do operador
                 "resourcePublicationsCount": {"count": 1}, "sources": fontes["masculino"]},
            ]
            edges = [{"cursor": str(i), "node": n} for i, n in enumerate(nodes)]
            return {"collections": {"edges": edges, "pageInfo": {"hasNextPage": False}}}
        if "collectionUpdate(" in query:
            c = variables["collection"]
            return {"collectionUpdate": {"collection": {"id": c["id"], "handle": None}, "userErrors": []}}
        raise AssertionError(f"query inesperada no stub de teste: {query[:120]}")
    return _fake


cc.carregar_dados = lambda *a, **k: DADOS
shopify_api.executar = _fake_condicoes_factory(ja_com_estoque=False)
try:
    resultado_cond = cc.modo_condicoes()
finally:
    shopify_api.executar = _ORIG_EXECUTAR
    cc.carregar_dados = _ORIG_CARREGAR

assert sorted(resultado_cond["atualizadas"]) == ["masculino", "oversized"], resultado_cond
assert sorted(resultado_cond["ignorados"]) == ["camisetas", "camisetas-oversised", "jaqueta-e-moletom", "luz", "outlet"], resultado_cond
assert not any("collectionCreate(" in q for q, _ in chamadas_condicoes), "--condicoes nunca pode criar"
print("OK: --condicoes nunca emite collectionCreate; grupo sem coleção na loja é pulado e reportado")

chamadas_update_cond = [(q, v) for q, v in chamadas_condicoes if "collectionUpdate(" in q]
assert len(chamadas_update_cond) == 2, chamadas_update_cond
for _, v in chamadas_update_cond:
    payload_c = v["collection"]
    for campo_proibido in ("title", "handle", "descriptionHtml"):
        assert campo_proibido not in payload_c, f"--condicoes não pode tocar em {campo_proibido!r}: {payload_c}"
print("OK: --condicoes não inclui title/handle/descriptionHtml no payload de update")

payload_masc_cond = next(v["collection"] for q, v in chamadas_update_cond
                          if v["collection"]["id"] == "gid://shopify/Collection/MASCULINO")
assert len(payload_masc_cond["sourcesToUpdate"]) == 1, "só a fonte de condição — subCollections não entra"
assert "condition" in payload_masc_cond["sourcesToUpdate"][0]
assert "subCollections" not in payload_masc_cond["sourcesToUpdate"][0]
inclusion_masc_cond = payload_masc_cond["sourcesToUpdate"][0]["condition"]["inclusion"]
assert inclusion_masc_cond["conditionsToCreate"][-1] == cc.CONDICAO_ESTOQUE, inclusion_masc_cond
assert inclusion_masc_cond["matchType"] == "ALL", inclusion_masc_cond
print("OK: --condicoes só mexe na fonte de condição (nunca na subCollections do pai)")

# idempotência: 2ª rodada com a loja já refletindo o estado pós-condicoes (a
# condição de estoque já presente) tem que atualizar OS MESMOS 2, nunca criar --
cc.carregar_dados = lambda *a, **k: DADOS
shopify_api.executar = _fake_condicoes_factory(ja_com_estoque=True)
try:
    resultado_cond_2 = cc.modo_condicoes()
finally:
    shopify_api.executar = _ORIG_EXECUTAR
    cc.carregar_dados = _ORIG_CARREGAR
assert sorted(resultado_cond_2["atualizadas"]) == sorted(resultado_cond["atualizadas"]), resultado_cond_2
assert resultado_cond_2["ignorados"] == resultado_cond["ignorados"], resultado_cond_2
assert not any("collectionCreate(" in q for q, _ in chamadas_condicoes), "nem na 2ª rodada --condicoes pode criar"
print("OK: --condicoes é idempotente — 2ª rodada atualiza os mesmos grupos, nunca cria")

print("OK", "test_colecoes: 26/26 checks")
