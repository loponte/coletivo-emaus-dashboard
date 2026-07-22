"""test_shopify.py — checks mínimos de carrega_shopify.py (Plano 132).
Estilo lazy do repo: asserts + print("OK"), sem framework, sem rede. Rode:
cd collector && python3 test_shopify.py"""
from pathlib import Path

import carrega_shopify as cs
import shopify_api

# ---------------------------------------------------------------------------------
# Fixtures sintéticas
# ---------------------------------------------------------------------------------
PROD_COM_PROMO = {
    "li_id": "1", "nome": "CALÇA ALFAIATARIA (AZUL)", "sku": "SKU1", "gtin": "7898765432100",
    "descricao_html": "<p>x</p>", "handle": "calca-1", "peso_kg": 0.0, "ncm": "6109.10.00",
    "seo_title": "CALÇA ALFAIATARIA (AZUL)", "seo_description": "",
    "preco_cheio": 178.0, "preco_promocional": 0.0, "estoque": 0, "estoque_gerenciado": False,
    "categorias": ["100", "200"], "opcao_nome": "Tamanho", "marca": "",
    "variantes": [
        {"li_id": "1p", "tamanho": "P", "sku": "SKU1-P", "gtin": "", "preco_cheio": 178.0,
         "preco_promocional": 98.0, "peso_kg": 0.6, "estoque": 3, "estoque_gerenciado": True},
        {"li_id": "1m", "tamanho": "M", "sku": "SKU1-M", "gtin": "", "preco_cheio": 178.0,
         "preco_promocional": 0.0, "peso_kg": 0.0, "estoque": 0, "estoque_gerenciado": False},
    ],
    "imagens": [{"url": "https://x/1.jpg", "alt": ""}],
}

PROD_SEM_VARIANTE = {
    "li_id": "2", "nome": "BONÉ STICKERS", "sku": "SKU2", "gtin": "",
    "descricao_html": "", "handle": "bone-1", "peso_kg": 0.3, "ncm": "",
    "seo_title": "", "seo_description": "", "preco_cheio": 50.0, "preco_promocional": 0.0,
    "estoque": 10, "estoque_gerenciado": True, "categorias": ["300"], "opcao_nome": None,
    "marca": "", "variantes": [], "imagens": [],
}

inp = cs.montar_payload(PROD_COM_PROMO)

# 1) preço: com promoção -> price=promo/compareAtPrice=cheio; sem promoção -> só price ----
vp = inp["variants"][0]  # P: com promoção
assert vp["price"] == "98.00" and vp["compareAtPrice"] == "178.00", vp
vm = inp["variants"][1]  # M: sem promoção
assert vm["price"] == "178.00" and "compareAtPrice" not in vm, vm
print("OK: preço com promoção seta compareAtPrice=cheio; sem promoção omite compareAtPrice")

# 2) identifier.customId presente, MESMO par em metafields, nunca input.id --------------
chamada = cs.montar_chamada(PROD_COM_PROMO)
assert chamada["identifier"]["customId"] == {"namespace": "custom", "key": "li_id", "value": "1"}
# SEM 'type' aqui — achado ao vivo 2026-07-21: com 'type' na entrada de metafields, o
# productSet devolve METAFIELD_MISMATCH mesmo com namespace/key/value idênticos ao
# identifier.customId (o tipo já vem da metafieldDefinition, que é type="id" — não
# "single_line_text_field", também achado ao vivo: só type="id" habilita customId).
assert inp["metafields"] == [{"namespace": "custom", "key": "li_id", "value": "1"}], inp["metafields"]
assert "type" not in inp["metafields"][0], "type' na entrada de metafields causa METAFIELD_MISMATCH ao vivo"
assert "id" not in inp
print("OK: identifier.customId + mesmo par (SEM 'type') em metafields; nunca input.id")

# 3) nunca 'collections' no payload ------------------------------------------------------
assert "collections" not in inp
print("OK: payload nunca contém 'collections'")

# 4) tags: lote + li-cat:<id> por categoria, nenhuma outra ------------------------------
assert inp["tags"] == ["migracao-li-2026-07", "li-cat:100", "li-cat:200"], inp["tags"]
print("OK: tags = migracao-li-2026-07 + li-cat:<id> por categoria, nenhuma outra")

# 5) NCM: '6109.10.00' -> '61091000'; vazio/inválido omitido ----------------------------
assert inp["variants"][0]["inventoryItem"]["harmonizedSystemCode"] == "61091000", inp["variants"][0]
inp_sv = cs.montar_payload(PROD_SEM_VARIANTE)
assert "harmonizedSystemCode" not in inp_sv["variants"][0]["inventoryItem"]
print("OK: NCM limpo pra 6-13 dígitos, ou omitido quando vazio/inválido")

# 6) peso 0 omite measurement; peso>0 vira {unit:KILOGRAMS, value} ----------------------
assert inp["variants"][0]["inventoryItem"]["measurement"] == {"weight": {"unit": "KILOGRAMS", "value": 0.6}}
assert "measurement" not in inp["variants"][1]["inventoryItem"]  # peso 0.0 (variante M)
print("OK: peso 0 omite measurement; peso>0 vira {unit: KILOGRAMS, value}")

# 7) estoque_gerenciado False não gera inventoryQuantities ------------------------------
assert "inventoryQuantities" not in inp["variants"][1]  # M: estoque_gerenciado=False
assert inp["variants"][0]["inventoryQuantities"] == [
    {"locationId": cs.LOCATION_GID, "name": "available", "quantity": 3}
]
print("OK: estoque_gerenciado=false não gera inventoryQuantities")

# 8) título em Title Case, nunca em caixa alta -------------------------------------------
assert inp["title"] == "Calça Alfaiataria (Azul)", inp["title"]
assert inp["title"] != inp["title"].upper()
assert inp["seo"]["title"] == "Calça Alfaiataria (Azul)", inp["seo"]
print("OK: título (e seo.title) em Title Case, nunca caixa alta")

# 9) produto sem variante da LI -> 1 variante sintética "Title"/"Default Title" ---------
# optionValues=[] SEM productOptions dá PRODUCT_OPTIONS_INPUT_MISSING ao vivo — o
# productSet exige a opção explícita, não assume default (achado 2026-07-21).
assert inp_sv["productOptions"] == [{"name": "Title", "position": 1, "values": [{"name": "Default Title"}]}], inp_sv
assert len(inp_sv["variants"]) == 1
assert inp_sv["variants"][0]["optionValues"] == [{"optionName": "Title", "name": "Default Title"}]
assert inp_sv["variants"][0]["price"] == "50.00"
print("OK: produto sem variante vira 1 variante sintética com opção Title=Default Title explícita")

# 10) variante com tamanho=null -> STOP (não inventa nome de opção) ---------------------
prod_ruim = dict(PROD_SEM_VARIANTE, variantes=[
    {"tamanho": None, "sku": "x", "gtin": "", "preco_cheio": 1, "preco_promocional": 0,
     "peso_kg": 0, "estoque": 0, "estoque_gerenciado": False},
])
try:
    cs.montar_payload(prod_ruim)
except ValueError as exc:
    assert "tamanho" in str(exc)
else:
    raise AssertionError("tamanho=null deveria levantar ValueError, não inventar nome de opção")
print("OK: variante com tamanho=null para com ValueError (STOP, não inventa)")

# 11) validar_payload pega 'collections' e não deixa passar em branco -------------------
assert cs.validar_payload(chamada, "1") == []
chamada_ruim = {"input": dict(inp, collections=["gid://shopify/Collection/1"]), "identifier": chamada["identifier"]}
problemas = cs.validar_payload(chamada_ruim, "1")
assert any("collections" in p for p in problemas), problemas
print("OK: validar_payload rejeita payload com 'collections'")

# 12) THROTTLED dispara espera e re-tentativa em shopify_api.executar -------------------
chamadas_rede = {"n": 0}


def _fake_post(url, json=None, headers=None, timeout=None):
    chamadas_rede["n"] += 1

    class R:
        status_code = 200

        def json(self_inner):
            if chamadas_rede["n"] == 1:
                return {"errors": [{"message": "Throttled", "extensions": {"code": "THROTTLED"}}],
                         "extensions": {"cost": {"requestedQueryCost": 10,
                                                  "throttleStatus": {"currentlyAvailable": 5, "restoreRate": 100}}}}
            return {"data": {"ok": True},
                    "extensions": {"cost": {"throttleStatus": {"currentlyAvailable": 1990, "restoreRate": 100}}}}
    return R()


_orig_post, _orig_token, _orig_sleep = shopify_api.requests.post, shopify_api._obter_token, shopify_api.time.sleep
shopify_api.requests.post = _fake_post
shopify_api._obter_token = lambda: "fake-token"
shopify_api.time.sleep = lambda s: None  # não dormir de verdade no teste
try:
    resultado = shopify_api.executar("query { x }")
finally:
    shopify_api.requests.post = _orig_post
    shopify_api._obter_token = _orig_token
    shopify_api.time.sleep = _orig_sleep
assert chamadas_rede["n"] == 2, "THROTTLED tinha que disparar UMA re-tentativa (2 chamadas: falha + sucesso)"
assert resultado == {"ok": True}
print("OK: THROTTLED dispara espera (esperar_bucket) e re-tentativa em shopify_api.executar")

# 13) userErrors não vazio NUNCA conta como sucesso (criar_produto levanta) -------------
_orig_exec = shopify_api.executar
shopify_api.executar = lambda q, v=None: {
    "productSet": {"product": None, "userErrors": [{"code": "TAKEN", "field": ["handle"], "message": "já existe"}]}
}
try:
    try:
        cs.criar_produto(chamada)
    except shopify_api.ShopifyError:
        pass
    else:
        raise AssertionError("userErrors não vazio deveria levantar ShopifyError, não contar como sucesso")
finally:
    shopify_api.executar = _orig_exec
print("OK: userErrors não vazio nunca conta como sucesso (criar_produto levanta ShopifyError)")

# 14) --publicar: os 2 eixos (productUpdate status=ACTIVE + publishablePublish),
#     só pra quem está OK no CARGA_LOG — que só tem produto desta migração (todo
#     produto carrega a tag migracao-li-2026-07, ver _tags()), então filtrar pelo
#     log já é filtrar pela tag do lote, sem gastar query extra --------------------
import tempfile as _tempfile

tmp_log = Path(_tempfile.mkdtemp()) / "shopify_carga.jsonl"
tmp_log.write_text(
    '{"li_id": "1", "ok": true, "product_id": "gid://shopify/Product/1"}\n'
    '{"li_id": "2", "ok": true, "product_id": "gid://shopify/Product/2"}\n'
    '{"li_id": "3", "ok": false, "product_id": null}\n',
    encoding="utf-8",
)

chamadas_publicar = []


def _fake_publicar(query, variables=None):
    chamadas_publicar.append((query, variables or {}))
    if "productUpdate(" in query:
        return {"productUpdate": {"product": {"id": variables["product"]["id"], "status": "ACTIVE"}, "userErrors": []}}
    if "publications(first:" in query:
        return {"publications": {"nodes": [{"id": "gid://shopify/Publication/1", "name": "Online Store"}]}}
    if "publishablePublish(" in query:
        return {"publishablePublish": {"userErrors": []}}
    raise AssertionError(f"query inesperada no stub de teste: {query[:120]}")


_orig_log = cs.CARGA_LOG
cs.CARGA_LOG = tmp_log
cs.cc._publication_online_store_cache.clear()
shopify_api.executar = _fake_publicar
try:
    cs.modo_publicar()
finally:
    shopify_api.executar = _orig_exec
    cs.CARGA_LOG = _orig_log

ids_ativados = {v["product"]["id"] for q, v in chamadas_publicar if "productUpdate(" in q}
assert ids_ativados == {"gid://shopify/Product/1", "gid://shopify/Product/2"}, ids_ativados
ids_publicados = {v["id"] for q, v in chamadas_publicar if "publishablePublish(" in q}
assert ids_publicados == {"gid://shopify/Product/1", "gid://shopify/Product/2"}, ids_publicados
for q, v in chamadas_publicar:
    if "productUpdate(" in q:
        assert v["product"]["status"] == "ACTIVE", v
print("OK: --publicar emite productUpdate(status=ACTIVE) + publishablePublish, só pros produtos ok no CARGA_LOG "
      "(produto sem sucesso — li_id=3 — fica de fora)")

print("OK", "test_shopify: 14/14 checks")
