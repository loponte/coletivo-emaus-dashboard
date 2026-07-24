"""test_menu_rodape.py — checks mínimos de ajusta_menu_rodape_shopify.py (Plano 149,
modelo PLANO corrigido 2026-07-23). Estilo lazy do repo: asserts + print("OK"),
sem framework, rede stubada. Rode: cd collector && uv run python test_menu_rodape.py"""
import json
import tempfile
from pathlib import Path

import ajusta_menu_rodape_shopify as arm
import shopify_api

FOOTER_GID = "gid://shopify/Menu/260429185135"

# JSON do Plano 148: lista ordenada de {title, url} = itens finais (planos) do footer.
PAGINAS = [
    {"title": "Busca", "url": "/search"},
    {"title": "Sobre nós", "url": "/pages/sobre-nos"},
    {"title": "Trocas e devoluções", "url": "/pages/trocas-e-devolucoes"},
    {"title": "Contato", "url": "/pages/contato"},
]


def footer_plano(titulo="Menu do rodapé"):
    """Footer como a API devolve ao vivo: 3 itens PLANOS, nenhum com filhos."""
    return {
        "id": FOOTER_GID, "title": titulo,
        "items": [
            {"id": "gid://shopify/MenuItem/1", "title": "Busca", "type": "SEARCH",
             "url": "/search", "resourceId": None, "items": []},
            {"id": "gid://shopify/MenuItem/2", "title": "Quem Somos", "type": "PAGE",
             "url": "/pages/quem-somos", "resourceId": "gid://shopify/Page/118946791535", "items": []},
            {"id": "gid://shopify/MenuItem/3", "title": "Trocas e Devoluções", "type": "PAGE",
             "url": "/pages/trocas-e-devolucoes", "resourceId": "gid://shopify/Page/118946857071", "items": []},
        ],
    }


def _tem_id(item):
    if "id" in item:
        return True
    return any(_tem_id(f) for f in item.get("items", []))


def _classe(q):
    if "menuUpdate(" in q:
        return "menuUpdate"
    if "menus(first" in q:
        return "menus"
    if "menu(id" in q:
        return "menu"
    return "DESCONHECIDA"


_ORIG_EXECUTAR = shopify_api.executar
_ORIG_JSON = arm.PAGINAS_JSON

# JSON temporário com a lista do Plano 148 (usado por vários checks) -----------------
tmp_json = Path(tempfile.mkdtemp()) / "shopify_paginas_rodape.json"
tmp_json.write_text(json.dumps(PAGINAS), encoding="utf-8")


def _rodar_aplicar(stub, json_path=tmp_json):
    """Roda modo_aplicar com executar() stubado e um PAGINAS_JSON dado. Devolve a
    lista de (query, variables) capturada."""
    chamadas = []

    def _wrap(query, variables=None):
        chamadas.append((query, variables or {}))
        return stub(query, variables or {})

    arm.PAGINAS_JSON = json_path
    shopify_api.executar = _wrap
    try:
        arm.modo_aplicar()
    finally:
        shopify_api.executar = _ORIG_EXECUTAR
        arm.PAGINAS_JSON = _ORIG_JSON
    return chamadas


def _stub_normal(menu=None, title=None):
    """Stub feliz: menus lista o footer, menu devolve `menu`, menuUpdate ok."""
    m = menu if menu is not None else footer_plano(title or "Menu do rodapé")

    def _stub(query, variables):
        tipo = _classe(query)
        if tipo == "menus":
            return {"menus": {"nodes": [
                {"id": "gid://shopify/Menu/000", "handle": "main-menu", "title": "Menu principal"},
                {"id": FOOTER_GID, "handle": "footer", "title": m["title"]},
            ]}}
        if tipo == "menu":
            return {"menu": m}
        if tipo == "menuUpdate":
            return {"menuUpdate": {"menu": {"id": FOOTER_GID, "handle": "footer",
                                            "items": [{"id": "gid://shopify/MenuItem/x"}]},
                                   "userErrors": []}}
        raise AssertionError(f"query fora de menus/menu/menuUpdate no stub: {query[:80]}")
    return _stub


# 1) RECONSTRUÇÃO PLANA: a partir do footer de 3 itens, o items enviado ao menuUpdate
#    == a lista do JSON, na ordem, todos type=='HTTP', nenhum item com 'id' -----------
chamadas = _rodar_aplicar(_stub_normal())
_, vars_update = next((q, v) for q, v in chamadas if _classe(q) == "menuUpdate")
enviados = vars_update["items"]
assert enviados == [{"title": p["title"], "type": "HTTP", "url": p["url"]} for p in PAGINAS], enviados
assert [it["url"] for it in enviados] == [p["url"] for p in PAGINAS], "ordem tem que bater com o JSON"
assert all(it["type"] == "HTTP" for it in enviados), "todo item tem que ser HTTP"
assert not any(_tem_id(it) for it in enviados), "nenhum item enviado pode carregar 'id'"
print("OK: footer reconstruído plano — items == JSON, em ordem, todos HTTP, sem 'id'")

# 2) GUARD DE ESTRUTURA: footer cujo item tem filhos aninhados → STOP, não escreve ----
menu_com_filhos = footer_plano()
menu_com_filhos["items"][1]["items"] = [
    {"id": "gid://shopify/MenuItem/21", "title": "Sub", "type": "HTTP", "url": "/x", "resourceId": None, "items": []},
]
chamadas_guard = []


def _stub_guard(menu):
    def _stub(query, variables=None):
        chamadas_guard.append(query)
        tipo = _classe(query)
        if tipo == "menus":
            return {"menus": {"nodes": [{"id": FOOTER_GID, "handle": "footer", "title": menu["title"]}]}}
        if tipo == "menu":
            return {"menu": menu}
        raise AssertionError(f"NÃO podia chamar {tipo} — guard tinha que ter parado antes: {query[:80]}")
    return _stub


arm.PAGINAS_JSON = tmp_json
shopify_api.executar = _stub_guard(menu_com_filhos)
try:
    try:
        arm.modo_aplicar()
    except arm.RodapeError as e:
        assert "filhos aninhados" in str(e) and "Sub" in str(e), e
    else:
        raise AssertionError("footer com filhos aninhados tinha que levantar RodapeError")
finally:
    shopify_api.executar = _ORIG_EXECUTAR
    arm.PAGINAS_JSON = _ORIG_JSON
assert not any("menuUpdate(" in q for q in chamadas_guard), "guard NÃO pode ter escrito"
print("OK: guard de estrutura para em item com filhos aninhados (levanta, não escreve)")

# 3) STOP HANDLE: sem menu 'footer' na lista → STOP (via modo_plano, só leitura) ------
chamadas_sem_footer = []


def _stub_sem_footer(query, variables=None):
    chamadas_sem_footer.append(query)
    if _classe(query) == "menus":
        return {"menus": {"nodes": [
            {"id": "gid://shopify/Menu/000", "handle": "main-menu", "title": "Menu principal"},
        ]}}
    raise AssertionError(f"NÃO podia chamar {_classe(query)} sem footer: {query[:80]}")


shopify_api.executar = _stub_sem_footer
try:
    try:
        arm.modo_plano()
    except arm.RodapeError as e:
        assert "footer" in str(e), e
    else:
        raise AssertionError("sem menu 'footer' tinha que levantar RodapeError")
finally:
    shopify_api.executar = _ORIG_EXECUTAR
print("OK: STOP quando não há menu 'footer' na lista")

# 4) --aplicar EXIGE JSON: JSON ausente → STOP e menuUpdate NUNCA é chamado -----------
inexistente = Path(tempfile.mkdtemp()) / "nao_existe.json"
chamadas_sem_json = []


def _stub_conta_tudo(query, variables=None):
    chamadas_sem_json.append(query)
    return {}


arm.PAGINAS_JSON = inexistente
shopify_api.executar = _stub_conta_tudo
try:
    try:
        arm.modo_aplicar()
    except arm.RodapeError as e:
        assert "ausente" in str(e), e
    else:
        raise AssertionError("JSON ausente no --aplicar tinha que levantar RodapeError")
finally:
    shopify_api.executar = _ORIG_EXECUTAR
    arm.PAGINAS_JSON = _ORIG_JSON
assert chamadas_sem_json == [], "JSON ausente: não pode nem tocar a rede (menuUpdate incluído)"
print("OK: --aplicar exige JSON; ausente → STOP antes de qualquer chamada (nenhum menuUpdate)")

# 5) IDEMPOTÊNCIA: aplicar sobre o estado JÁ aplicado gera items idêntico -------------
primeira = _rodar_aplicar(_stub_normal())
_, v1 = next((q, v) for q, v in primeira if _classe(q) == "menuUpdate")

# estado pós-aplicar: o footer agora tem os itens do JSON (com ids atribuídos pela API)
def _como_lido(it, i):
    return {"id": f"gid://shopify/MenuItem/aplicado-{i}", "title": it["title"],
            "type": it["type"], "url": it.get("url"), "resourceId": it.get("resourceId"), "items": []}


footer_aplicado = {"id": FOOTER_GID, "title": "Menu do rodapé",
                   "items": [_como_lido(it, i) for i, it in enumerate(v1["items"])]}
segunda = _rodar_aplicar(_stub_normal(menu=footer_aplicado))
_, v2 = next((q, v) for q, v in segunda if _classe(q) == "menuUpdate")
assert v2["items"] == v1["items"], f"não idempotente:\n{v1['items']}\n!=\n{v2['items']}"
print("OK: idempotente — aplicar sobre o estado já aplicado gera o mesmo items")

# 6) TÍTULO DO MENU: o title enviado ao menuUpdate é o LIDO ao vivo, não um fixo ------
_, v_padrao = next((q, v) for q, v in _rodar_aplicar(_stub_normal(title="Menu do rodapé"))
                   if _classe(q) == "menuUpdate")
assert v_padrao["title"] == "Menu do rodapé", v_padrao
_, v_outro = next((q, v) for q, v in _rodar_aplicar(_stub_normal(title="Rodapé Renomeado"))
                  if _classe(q) == "menuUpdate")
assert v_outro["title"] == "Rodapé Renomeado", "o title tem que vir da leitura ao vivo, não hardcoded"
assert v_padrao["id"] == FOOTER_GID and v_outro["id"] == FOOTER_GID
print("OK: title do menuUpdate é o lido ao vivo (não hardcoded)")

# 7) ALLOWLIST DE OPERAÇÃO: só menus/menu/menuUpdate; nunca write de conteúdo ---------
tipos = {_classe(q) for q, _ in primeira}
assert tipos <= {"menus", "menu", "menuUpdate"}, f"operação fora do permitido: {tipos}"
assert "menuUpdate" in tipos, "--aplicar tinha que chamar menuUpdate"
texto = " ".join(q for q, _ in primeira)
for proibido in ("productSet", "pageCreate", "pageUpdate", "collectionCreate", "publishablePublish"):
    assert proibido not in texto, f"chamada proibida disparada: {proibido}"
fonte = (Path(__file__).parent / "ajusta_menu_rodape_shopify.py").read_text(encoding="utf-8")
for proibido in ("productSet", "pageCreate", "pageUpdate", "collectionCreate", "publishablePublish"):
    assert proibido not in fonte, f"o script menciona {proibido} — não pode nem existir no código"
print("OK: só chama menus/menu/menuUpdate; nenhuma operação de escrita de conteúdo (call log + fonte)")

print("OK", "test_menu_rodape: 7/7 checks")
