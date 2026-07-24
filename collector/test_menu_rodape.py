"""test_menu_rodape.py — checks mínimos de ajusta_menu_rodape_shopify.py (Plano 149).
Estilo lazy do repo: asserts + print("OK"), sem framework, rede stubada. Rode:
cd collector && uv run python test_menu_rodape.py"""
import json
import tempfile
from pathlib import Path

import ajusta_menu_rodape_shopify as arm
import shopify_api

FOOTER_GID = "gid://shopify/Menu/260429185135"

# JSON do Plano 148: exatamente o conteúdo final da coluna INSTITUCIONAL, em ordem.
PAGINAS = [
    {"title": "Sobre nós", "url": "/pages/sobre-nos"},
    {"title": "Trocas e devoluções", "url": "/pages/trocas-e-devolucoes"},
    {"title": "Contato", "url": "/pages/contato"},
]


def footer_fixture(titulo_inst="INSTITUCIONAL"):
    """Rodapé como a API devolve: 2 colunas de nível 1 (INSTITUCIONAL + AJUDA),
    cada uma com filhos. Fábrica: cada chamada devolve um dict novo (sem alias)."""
    return {
        "id": FOOTER_GID,
        "title": "Rodapé",
        "items": [
            {"id": "gid://shopify/MenuItem/1", "title": titulo_inst, "type": "HTTP",
             "url": None, "resourceId": None, "items": [
                {"id": "gid://shopify/MenuItem/11", "title": "Página antiga", "type": "HTTP",
                 "url": "/pages/velha", "resourceId": None, "items": []},
             ]},
            {"id": "gid://shopify/MenuItem/2", "title": "AJUDA", "type": "HTTP",
             "url": None, "resourceId": None, "items": [
                {"id": "gid://shopify/MenuItem/21", "title": "Perguntas frequentes", "type": "HTTP",
                 "url": "/pages/faq", "resourceId": None, "items": []},
                {"id": "gid://shopify/MenuItem/22", "title": "Rastreie seu pedido", "type": "HTTP",
                 "url": "/apps/rastreio", "resourceId": None, "items": []},
             ]},
        ],
    }


def _tem_id_em_algum_lugar(item):
    if "id" in item:
        return True
    return any(_tem_id_em_algum_lugar(f) for f in item.get("items", []))


# 1) PRESERVAÇÃO: a coluna AJUDA sai byte a byte igual a _item_para_input dela (título
#    + filhos, sem 'id'); só a INSTITUCIONAL é reconstruída ---------------------------
menu = footer_fixture()
finais, col_inst = arm.montar_items_finais(menu, PAGINAS)
ajuda_original = menu["items"][1]
esperado_ajuda = arm._item_para_input(ajuda_original)
assert finais[1] == esperado_ajuda, finais[1]
assert not _tem_id_em_algum_lugar(finais[1]), "coluna preservada não pode carregar 'id' no input do menuUpdate"
assert finais[1]["title"] == "AJUDA"
assert [f["title"] for f in finais[1]["items"]] == ["Perguntas frequentes", "Rastreie seu pedido"]
assert [f["url"] for f in finais[1]["items"]] == ["/pages/faq", "/apps/rastreio"]
print("OK: coluna AJUDA preservada byte a byte (title + filhos), sem 'id'")

# 2) RECONSTRUÇÃO: filhos novos da INSTITUCIONAL são type=='HTTP', urls do JSON EM ORDEM,
#    nenhum filho novo carrega 'id'; o cabeçalho da coluna é mantido ------------------
inst = finais[0]
assert inst["title"] == "INSTITUCIONAL", inst
assert [f["title"] for f in inst["items"]] == [p["title"] for p in PAGINAS], inst["items"]
assert [f["url"] for f in inst["items"]] == [p["url"] for p in PAGINAS], "ordem/urls têm que bater com o JSON"
assert all(f["type"] == "HTTP" for f in inst["items"]), "todo filho novo tem que ser HTTP"
assert all("id" not in f for f in inst["items"]), "filho novo NUNCA leva 'id'"
assert "id" not in inst, "o cabeçalho reconstruído também não leva 'id'"
print("OK: filhos da INSTITUCIONAL reconstruídos como HTTP, urls do JSON em ordem, sem 'id'")

# 3) MATCH DO CABEÇALHO: variação de caixa/espaço (' institucional ') ainda casa ------
menu_var = footer_fixture(titulo_inst=" institucional ")
col_var = arm.achar_institucional(menu_var)
assert col_var["title"] == " institucional ", col_var
finais_var, _ = arm.montar_items_finais(menu_var, PAGINAS)
assert finais_var[0]["title"] == " institucional ", "preserva a grafia lida (não força caixa)"
assert [f["url"] for f in finais_var[0]["items"]] == [p["url"] for p in PAGINAS]
print("OK: cabeçalho casa com variação de caixa/espaço e preserva a grafia original")

# 4) STOP ZERO: rodapé sem coluna INSTITUCIONAL levanta e NÃO escreve ------------------
menu_zero = footer_fixture(titulo_inst="INFORMAÇÕES")
try:
    arm.montar_items_finais(menu_zero, PAGINAS)
except arm.RodapeError as e:
    assert "1 coluna" in str(e) and "achei 0" in str(e), e
else:
    raise AssertionError("rodapé sem INSTITUCIONAL tinha que levantar RodapeError")
print("OK: STOP em zero coluna INSTITUCIONAL (levanta, não escreve)")

# 5) STOP DUPLICADO: duas colunas INSTITUCIONAL levanta ------------------------------
menu_dup = footer_fixture()
menu_dup["items"].append({"id": "gid://shopify/MenuItem/3", "title": "Institucional", "type": "HTTP",
                          "url": None, "resourceId": None, "items": []})
try:
    arm.montar_items_finais(menu_dup, PAGINAS)
except arm.RodapeError as e:
    assert "achei 2" in str(e), e
else:
    raise AssertionError("duas colunas INSTITUCIONAL tinham que levantar RodapeError")
print("OK: STOP em 2+ colunas INSTITUCIONAL (levanta, não escreve)")

# 6) IDEMPOTÊNCIA: aplicar sobre o estado JÁ aplicado gera o MESMO items --------------
def _como_lido(item, contador):
    """Converte um item de INPUT (do montar) no formato de LEITURA da API (com id,
    url/resourceId None quando ausentes, items []), simulando o pós-menuUpdate."""
    contador[0] += 1
    lido = {"id": f"gid://shopify/MenuItem/novo-{contador[0]}", "title": item["title"],
            "type": item["type"], "url": item.get("url"), "resourceId": item.get("resourceId"),
            "items": [_como_lido(sub, contador) for sub in item.get("items", [])]}
    return lido


primeira, _ = arm.montar_items_finais(footer_fixture(), PAGINAS)
menu_pos_aplicar = {"id": FOOTER_GID, "title": "Rodapé",
                    "items": [_como_lido(it, [0]) for it in primeira]}
segunda, _ = arm.montar_items_finais(menu_pos_aplicar, PAGINAS)
assert segunda == primeira, f"não idempotente:\n{primeira}\n!=\n{segunda}"
print("OK: idempotente — aplicar sobre o estado já aplicado gera o mesmo items")

# 7) NUNCA chama nada além de menus/menu/menuUpdate — end-to-end de modo_aplicar com
#    executar() stubado + JSON temporário. Confere também o payload enviado ----------
_ORIG_EXECUTAR = shopify_api.executar
_ORIG_JSON = arm.PAGINAS_JSON

tmp_json = Path(tempfile.mkdtemp()) / "shopify_paginas_rodape.json"
tmp_json.write_text(json.dumps(PAGINAS), encoding="utf-8")

chamadas = []


def _classe(q):
    if "menuUpdate(" in q:
        return "menuUpdate"
    if "menus(first" in q:
        return "menus"
    if "menu(id" in q:
        return "menu"
    return "DESCONHECIDA"


def _fake_executar(query, variables=None):
    chamadas.append((query, variables or {}))
    tipo = _classe(query)
    if tipo == "menus":
        return {"menus": {"nodes": [
            {"id": "gid://shopify/Menu/000", "handle": "main-menu", "title": "Menu principal"},
            {"id": FOOTER_GID, "handle": "footer", "title": "Rodapé"},
        ]}}
    if tipo == "menu":
        return {"menu": footer_fixture()}
    if tipo == "menuUpdate":
        return {"menuUpdate": {"menu": {"id": FOOTER_GID, "handle": "footer",
                                        "items": [{"id": "gid://shopify/MenuItem/x"}]},
                               "userErrors": []}}
    raise AssertionError(f"query fora de menus/menu/menuUpdate no stub: {query[:80]}")


arm.PAGINAS_JSON = tmp_json
shopify_api.executar = _fake_executar
try:
    arm.modo_aplicar()
finally:
    shopify_api.executar = _ORIG_EXECUTAR
    arm.PAGINAS_JSON = _ORIG_JSON

tipos = {_classe(q) for q, _ in chamadas}
assert tipos <= {"menus", "menu", "menuUpdate"}, f"chamou operação fora do permitido: {tipos}"
assert "menuUpdate" in tipos, "modo_aplicar tinha que chamar menuUpdate"
texto = " ".join(q for q, _ in chamadas)
for proibido in ("productSet", "pageCreate", "pageUpdate", "collectionCreate", "publishablePublish"):
    assert proibido not in texto, f"chamada proibida disparada: {proibido}"

# o payload do menuUpdate: id do footer, title do menu, AJUDA preservada, INSTITUCIONAL nova
_, vars_update = next((q, v) for q, v in chamadas if _classe(q) == "menuUpdate")
assert vars_update["id"] == FOOTER_GID, vars_update
assert vars_update["title"] == "Rodapé", vars_update
enviados = vars_update["items"]
assert [c["title"] for c in enviados] == ["INSTITUCIONAL", "AJUDA"], enviados
assert enviados[1] == arm._item_para_input(footer_fixture()["items"][1]), "AJUDA tinha que ir preservada no payload"
assert [f["url"] for f in enviados[0]["items"]] == [p["url"] for p in PAGINAS], enviados[0]
assert not any(_tem_id_em_algum_lugar(c) for c in enviados), "nenhum item enviado pode carregar 'id'"
print("OK: modo_aplicar só chama menus/menu/menuUpdate; payload preserva AJUDA e reconstrói INSTITUCIONAL")

# 7b) STOP não escreve: rodapé sem INSTITUCIONAL via modo_aplicar levanta e NÃO chama menuUpdate
chamadas_stop = []


def _fake_sem_inst(query, variables=None):
    chamadas_stop.append(query)
    tipo = _classe(query)
    if tipo == "menus":
        return {"menus": {"nodes": [{"id": FOOTER_GID, "handle": "footer", "title": "Rodapé"}]}}
    if tipo == "menu":
        m = footer_fixture(titulo_inst="INFORMAÇÕES")
        return {"menu": m}
    raise AssertionError(f"NÃO podia chamar {tipo} — STOP antes de escrever: {query[:80]}")


arm.PAGINAS_JSON = tmp_json
shopify_api.executar = _fake_sem_inst
try:
    try:
        arm.modo_aplicar()
    except arm.RodapeError:
        pass
    else:
        raise AssertionError("modo_aplicar sem coluna INSTITUCIONAL tinha que levantar antes de escrever")
finally:
    shopify_api.executar = _ORIG_EXECUTAR
    arm.PAGINAS_JSON = _ORIG_JSON
assert not any("menuUpdate(" in q for q in chamadas_stop), "STOP não pode ter chamado menuUpdate"
print("OK: STOP no modo_aplicar não escreve (nenhum menuUpdate disparado)")

# 7c) sanidade: o código-fonte não menciona operação de escrita fora do menuUpdate ----
fonte = (Path(__file__).parent / "ajusta_menu_rodape_shopify.py").read_text(encoding="utf-8")
for proibido in ("productSet", "pageCreate", "pageUpdate", "collectionCreate", "publishablePublish"):
    assert proibido not in fonte, f"o script menciona {proibido} — não pode nem existir no código"
print("OK: o script não menciona nenhuma operação de escrita além de menuUpdate")

print("OK", "test_menu_rodape: 9/9 checks")
