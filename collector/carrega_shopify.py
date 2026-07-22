"""carrega_shopify.py — carrega os 298 produtos da LI na Shopify via productSet
(Plano 132, roda DEPOIS do 133: as 59 coleções já existem e povoam sozinhas por
tag — ver cria_colecoes_shopify.py). Uma chamada productSet POR produto.

Idempotência — o ponto mais crítico: identifier.customId (namespace "custom",
key "li_id") + o MESMO par repetido em input.metafields (senão a Shopify recusa
com METAFIELD_MISMATCH). NUNCA input.id (ID_NOT_ALLOWED — schema confirmado por
introspection 2026-07-21: ProductSetInput não tem campo `id`). NUNCA handle como
identifier (se o handle já existir a Shopify gera sufixo silencioso e o script
acharia que deu certo). Sem identifier, cada execução cria produto novo.

NUNCA `input.collections` — é destrutivo e apagaria as condições de tag do 133.
A ligação com as 59 coleções é só pela tag `li-cat:<id>` (mesmo valor que virou
`values` nas condições do 133 — conferido pelo --confere do 133, 59/59 OK).

Preço (CDC art. 30, mesma regra do bot — ver bot-preco-promocional-cheio.md):
  promocional > 0  -> price = promocional, compareAtPrice = cheio
  sem promoção      -> price = cheio, compareAtPrice OMITIDO (nunca == price,
                        senão a vitrine mostra "0% off" E o produto entra no
                        Outlet à toa — a coleção outlet é variantCompareAtPrice
                        IS_SET, Plano 133).

Modos:
  --diagnostico     só leitura: shop, bucket, locations, productsCount.
  --dry-run         monta os 298 payloads, valida localmente, 0 escrita — grava
                     collector/data/shopify_payloads.json.
  --piloto          ESCREVE: cria EXATOS 3 produtos (casos difíceis: sem
                     variante, com variante+promoção, mais imagens do catálogo),
                     relê cada um pela API e imprime o dump completo.
                     >>> PARE AQUI — trava obrigatória do Plano 132. O operador
                     confere os 3 no admin antes de liberar os outros 295. <<<
  --carga           ESCREVE (código pronto, NÃO EXECUTADO nesta entrega): carga
                     completa com log/retomada em shopify_carga.jsonl.
  --verifica-midia  só LEITURA (código pronto, NÃO EXECUTADO nesta entrega):
                     relê fileStatus das mídias dos produtos já carregados.

Rode com `python3`, não `uv run` (o worktree de execução não tem venv — Plano
133 override O6, vale aqui também).
"""
from __future__ import annotations

import argparse
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from threading import Event, Lock

import shopify_api
# reusa titulo()/SIGLAS/MINUSCULAS de cria_colecoes_shopify.py — o operador pediu
# explicitamente pra não duplicar a lógica de Title Case (Plano 132).
import cria_colecoes_shopify as cc

INPUT_JSON = cc.INPUT_JSON  # mesmo arquivo/mesmo default do 133 (repo principal, override O4)
PAYLOADS_JSON = Path(__file__).resolve().parent / "data" / "shopify_payloads.json"
CARGA_LOG = Path(__file__).resolve().parent / "data" / "shopify_carga.jsonl"

LOTE_TAG = "migracao-li-2026-07"
NAMESPACE = "custom"
CHAVE_LI_ID = "li_id"
LOCATION_GID = "gid://shopify/Location/81476157551"  # location única, verificada ao vivo (Plano 133)


def carregar_dados(path: Path = INPUT_JSON) -> dict:
    if not path.exists():
        raise FileNotFoundError(f"input não encontrado: {path} (ver Plano 133 override O4)")
    with path.open(encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------------------------
# NCM: sem pontuação, só entra se sobrar 6-13 dígitos (senão omite — nunca manda lixo)
# ---------------------------------------------------------------------------------
def _ncm_limpo(ncm: str | None) -> str | None:
    d = re.sub(r"\D", "", ncm or "")
    return d if 6 <= len(d) <= 13 else None


# ---------------------------------------------------------------------------------
# Preço — CDC art. 30 (ver docstring do módulo). Formata Money como string decimal.
# ---------------------------------------------------------------------------------
def _preco(cheio, promocional) -> dict:
    cheio_f = float(cheio or 0)
    promo_f = float(promocional or 0)
    if promo_f > 0 and promo_f != cheio_f:
        return {"price": f"{promo_f:.2f}", "compareAtPrice": f"{cheio_f:.2f}"}
    return {"price": f"{cheio_f:.2f}"}


def _identificador(li_id: str) -> dict:
    return {"customId": {"namespace": NAMESPACE, "key": CHAVE_LI_ID, "value": str(li_id)}}


def _metafield_li_id(li_id: str) -> dict:
    # SEM 'type' aqui — achado ao vivo 2026-07-21: incluir 'type' na entrada de
    # input.metafields (mesmo batendo com a definição) faz o productSet devolver
    # METAFIELD_MISMATCH ("must contain the customId value") mesmo com
    # namespace/key/value idênticos ao identifier.customId. Tirando 'type' o erro
    # some. O tipo já vem da metafieldDefinition (namespace+key), não precisa repetir.
    return {"namespace": NAMESPACE, "key": CHAVE_LI_ID, "value": str(li_id)}


def _tags(produto: dict) -> list:
    """SOBRESCREVE tags — mande tudo junto. São ESSAS tags que povoam as 59
    coleções do 133 (condição productTag TAGGED_WITH li-cat:<id>, matchType ANY).
    Nenhuma outra tag."""
    return [LOTE_TAG] + [f"{cc.TAG_PREFIX}{cid}" for cid in produto.get("categorias", [])]


def _inventory_item(obj: dict, ncm: str | None) -> dict:
    peso = float(obj.get("peso_kg") or 0)
    item = {"tracked": bool(obj.get("estoque_gerenciado")), "requiresShipping": True}
    if ncm:
        item["harmonizedSystemCode"] = ncm
    if peso > 0:
        item["measurement"] = {"weight": {"unit": "KILOGRAMS", "value": peso}}
    return item


def _variante_comum(obj: dict, ncm: str | None) -> dict:
    """Campos que uma entrada de `variants` tem em comum, venha de uma variante
    real da LI ou do produto sem variante (1 variante sintética)."""
    entrada = {
        "sku": obj.get("sku") or "",
        "inventoryPolicy": "DENY",
        "inventoryItem": _inventory_item(obj, ncm),
    }
    entrada.update(_preco(obj.get("preco_cheio"), obj.get("preco_promocional")))
    if (obj.get("gtin") or "").strip():
        entrada["barcode"] = obj["gtin"].strip()
    if obj.get("estoque_gerenciado"):
        entrada["inventoryQuantities"] = [
            {"locationId": LOCATION_GID, "name": "available", "quantity": int(obj.get("estoque") or 0)}
        ]
    return entrada


def montar_payload(produto: dict) -> dict:
    """Monta o `input` (ProductSetInput) de UM produto. NUNCA seta `id` nem
    `collections` (ver docstring do módulo)."""
    li_id = str(produto["li_id"])
    ncm = _ncm_limpo(produto.get("ncm"))
    vendor = (produto.get("marca") or "").strip() or "Coletivo Emaús"
    titulo = cc.titulo(produto.get("nome") or "")

    seo = {}
    if (produto.get("seo_title") or "").strip():
        seo["title"] = cc.titulo(produto["seo_title"])
    if (produto.get("seo_description") or "").strip():
        seo["description"] = produto["seo_description"].strip()

    payload = {
        "title": titulo,
        "handle": produto["handle"],  # NUNCA altera — preserva a URL
        "descriptionHtml": produto.get("descricao_html") or "",
        "vendor": vendor,
        "status": "DRAFT",
        "tags": _tags(produto),
        "metafields": [_metafield_li_id(li_id)],
    }
    if seo:
        payload["seo"] = seo

    imagens = produto.get("imagens") or []
    if imagens:
        payload["files"] = [
            {"originalSource": img["url"], "contentType": "IMAGE", "alt": (img.get("alt") or "").strip() or titulo}
            for img in imagens
        ]

    variantes = produto.get("variantes") or []
    if variantes:
        opcao_nome = produto.get("opcao_nome") or "Tamanho"
        tamanhos = []
        for v in variantes:
            tamanho = v.get("tamanho")
            if tamanho is None:
                # decisão do operador: parar, não inventar nome de opção (Plano 132)
                raise ValueError(f"produto {li_id}: variante com tamanho=null — STOP")
            if tamanho not in tamanhos:
                tamanhos.append(tamanho)
        payload["productOptions"] = [{"name": opcao_nome, "position": 1, "values": [{"name": t} for t in tamanhos]}]
        payload["variants"] = [
            {"optionValues": [{"optionName": opcao_nome, "name": v["tamanho"]}], **_variante_comum(v, ncm)}
            for v in variantes
        ]
    else:
        # sem variante na LI -> 1 variante sintética. optionValues=[] SEM productOptions
        # dá PRODUCT_OPTIONS_INPUT_MISSING (achado ao vivo 2026-07-21) — o productSet
        # exige a opção "Title"/"Default Title" explícita, não assume um default.
        payload["productOptions"] = [{"name": "Title", "position": 1, "values": [{"name": "Default Title"}]}]
        payload["variants"] = [
            {"optionValues": [{"optionName": "Title", "name": "Default Title"}], **_variante_comum(produto, ncm)}
        ]

    return payload


def montar_chamada(produto: dict) -> dict:
    li_id = str(produto["li_id"])
    return {"input": montar_payload(produto), "identifier": _identificador(li_id), "synchronous": True}


# ---------------------------------------------------------------------------------
# Validação local (--dry-run) — as regras do Plano 132.
# ---------------------------------------------------------------------------------
def validar_payload(chamada: dict, li_id: str) -> list:
    inp = chamada["input"]
    ident = chamada.get("identifier") or {}
    problemas = []

    if "id" in inp:
        problemas.append("payload contém 'id' (proibido — ID_NOT_ALLOWED)")
    if "collections" in inp:
        problemas.append("payload contém 'collections' (proibido — apagaria as condições do 133)")

    custom = ident.get("customId") or {}
    if custom.get("namespace") != NAMESPACE or custom.get("key") != CHAVE_LI_ID or str(custom.get("value")) != str(li_id):
        problemas.append(f"identifier.customId ausente/errado: {ident}")
    mfs = inp.get("metafields") or []
    if not any(m.get("namespace") == NAMESPACE and m.get("key") == CHAVE_LI_ID and str(m.get("value")) == str(li_id)
               for m in mfs):
        problemas.append("metafields não repete o mesmo par (namespace,key,value) do identifier")

    titulo = inp.get("title") or ""
    if titulo and titulo == titulo.upper() and titulo != titulo.lower():
        problemas.append(f"título em CAIXA ALTA: {titulo!r}")

    if len(inp.get("productOptions") or []) > 3:
        problemas.append("mais de 3 productOptions")
    for nome_lista in ("tags", "variants", "files"):
        if len(inp.get(nome_lista) or []) > 250:
            problemas.append(f"{nome_lista} com mais de 250 itens")

    for v in inp.get("variants") or []:
        if not (v.get("sku") or "").strip():
            problemas.append("variante sem SKU")
        try:
            preco = float(v.get("price") or 0)
        except (TypeError, ValueError):
            preco = 0
        if preco <= 0:
            problemas.append(f"variante com price<=0: {v.get('sku')!r}")
        cap = v.get("compareAtPrice")
        if cap is not None:
            try:
                if float(cap) <= preco:
                    problemas.append(f"compareAtPrice <= price (nunca 0% off): {v.get('sku')!r}")
            except (TypeError, ValueError):
                problemas.append(f"compareAtPrice não numérico: {v.get('sku')!r}")
        hsc = (v.get("inventoryItem") or {}).get("harmonizedSystemCode")
        if hsc is not None and not (hsc.isdigit() and 6 <= len(hsc) <= 13):
            problemas.append(f"NCM fora de 6-13 dígitos: {hsc!r}")

    return problemas


# ---------------------------------------------------------------------------------
# GraphQL: definição do metafield, productSet, reread
# ---------------------------------------------------------------------------------
METAFIELD_DEFINITION_MUTATION = """
mutation($definition: MetafieldDefinitionInput!) {
  metafieldDefinitionCreate(definition: $definition) {
    createdDefinition { id }
    userErrors { code field message }
  }
}
"""

PRODUCT_SET_MUTATION = """
mutation($input: ProductSetInput!, $identifier: ProductSetIdentifiers, $synchronous: Boolean) {
  productSet(input: $input, identifier: $identifier, synchronous: $synchronous) {
    product { id handle }
    userErrors { code field message }
  }
}
"""

PRODUCT_REREAD_QUERY = """
query($customId: UniqueMetafieldValueInput!) {
  productByIdentifier(identifier: {customId: $customId}) {
    id title handle status tags
    variants(first: 50) {
      edges { node { sku price compareAtPrice inventoryQuantity selectedOptions { name value } } }
    }
    media(first: 50) {
      edges { node { __typename ... on MediaImage { fileStatus alt } } }
    }
  }
}
"""


def garantir_metafield_definition() -> None:
    # type TEM que ser "id", não "single_line_text_field" — achado ao vivo 2026-07-21
    # (doc: shopify.dev/.../working-with-custom-ids). Só type="id" habilita
    # identifier.customId no productSet; com single_line_text_field o productSet
    # recusa com METAFIELD_MISMATCH mesmo com namespace/key/value idênticos.
    # "id" já é único por definição — não precisa (nem aceita) capabilities.uniqueValues.
    definicao = {
        "ownerType": "PRODUCT",
        "namespace": NAMESPACE,
        "key": CHAVE_LI_ID,
        "name": "ID Loja Integrada",
        "type": "id",
    }
    shopify_api.esperar_bucket(10)
    data = shopify_api.executar(METAFIELD_DEFINITION_MUTATION, {"definition": definicao})
    erros = data["metafieldDefinitionCreate"]["userErrors"]
    if erros and not all(e.get("code") == "TAKEN" for e in erros):
        raise shopify_api.ShopifyError(f"metafieldDefinitionCreate: {erros}")
    print(f"definição custom.li_id: {'já existia (TAKEN)' if erros else 'criada'}")


def _custo_estimado(inp: dict) -> float:
    return (10 + 0.2 * len(inp.get("variants") or [])
            + 1.9 * len(inp.get("files") or [])
            + 0.4 * len(inp.get("metafields") or []))


def criar_produto(chamada: dict) -> dict:
    """productSet — userErrors não vazio NUNCA conta como sucesso (levanta)."""
    shopify_api.esperar_bucket(_custo_estimado(chamada["input"]))
    data = shopify_api.executar(PRODUCT_SET_MUTATION, {
        "input": chamada["input"], "identifier": chamada["identifier"],
        "synchronous": chamada.get("synchronous", True),
    })
    erros = data["productSet"]["userErrors"]
    if erros:
        raise shopify_api.ShopifyError(f"productSet: {erros}")
    return data["productSet"]["product"]


def reler_produto(li_id: str) -> dict:
    data = shopify_api.executar(PRODUCT_REREAD_QUERY, {"customId": {"namespace": NAMESPACE, "key": CHAVE_LI_ID, "value": str(li_id)}})
    produto = data.get("productByIdentifier")
    if not produto:
        raise shopify_api.ShopifyError(f"productByIdentifier não achou li_id={li_id} logo após criar")
    return produto


def _imprimir_dump(produto_api: dict) -> None:
    print(f"  título:  {produto_api['title']!r}")
    print(f"  handle:  {produto_api['handle']}")
    print(f"  status:  {produto_api['status']}")
    print(f"  tags ({len(produto_api['tags'])}): {produto_api['tags']}")
    for e in produto_api["variants"]["edges"]:
        v = e["node"]
        opts = ", ".join(f"{o['name']}={o['value']}" for o in v["selectedOptions"]) or "Default Title"
        print(f"    variante [{opts}] sku={v['sku']!r} price={v['price']} "
              f"compareAtPrice={v.get('compareAtPrice')} estoque={v['inventoryQuantity']}")
    for e in produto_api["media"]["edges"]:
        n = e["node"]
        print(f"    mídia: fileStatus={n.get('fileStatus')} alt={n.get('alt')!r}")


# ---------------------------------------------------------------------------------
# Modo --diagnostico: só leitura.
# ---------------------------------------------------------------------------------
def modo_diagnostico() -> None:
    data = shopify_api.executar("""
        query {
          shop { name currencyCode ianaTimezone }
          productsCount { count }
          collectionsCount { count }
          locations(first: 5) { edges { node { id name isActive } } }
        }
    """)
    print(json.dumps(data, indent=2, ensure_ascii=False))


# ---------------------------------------------------------------------------------
# Modo --dry-run: monta+valida os 298, 0 escrita.
# ---------------------------------------------------------------------------------
def modo_dry_run() -> None:
    dados = carregar_dados()
    produtos = dados["produtos"]

    chamadas, problemas_totais = {}, {}
    custo_total = 0.0
    n_promocao = 0
    tags_por_produto = []

    for p in produtos:
        li_id = str(p["li_id"])
        chamada = montar_chamada(p)
        probs = validar_payload(chamada, li_id)
        if probs:
            problemas_totais[li_id] = probs
        chamadas[li_id] = chamada
        custo_total += _custo_estimado(chamada["input"])
        if any(v.get("compareAtPrice") for v in chamada["input"].get("variants") or []):
            n_promocao += 1
        tags_por_produto.append(len(chamada["input"].get("tags") or []))

    PAYLOADS_JSON.parent.mkdir(parents=True, exist_ok=True)
    PAYLOADS_JSON.write_text(json.dumps(chamadas, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"=== dry-run: {len(produtos)} produtos, 0 escrita ===")
    print(f"custo total estimado: {custo_total:.1f} pontos (bucket 2000, restore 100/s -> ~{custo_total/100:.1f}s de bucket)")
    print(f"produtos em promoção (compareAtPrice setado): {n_promocao}")
    print(f"tags por produto: min={min(tags_por_produto)} max={max(tags_por_produto)} "
          f"média={sum(tags_por_produto)/len(tags_por_produto):.2f}")
    if problemas_totais:
        print(f"!! {len(problemas_totais)} produto(s) com problema de validação:")
        for li_id, probs in list(problemas_totais.items())[:30]:
            print(f"   {li_id}: {probs}")
    else:
        print("0 problemas de validação")
    print(f"payloads gravados em {PAYLOADS_JSON}")


# ---------------------------------------------------------------------------------
# Modo --piloto: ESCREVE exatos 3 produtos, relê e imprime o dump.
# ---------------------------------------------------------------------------------
def _escolher_piloto(produtos: list) -> list:
    sem_var = [p for p in produtos if not p.get("variantes")]
    a = next((p for p in sem_var if re.search(r"bon[eé]|vale presente", p["nome"], re.I)), sem_var[0])

    com_promo = [p for p in produtos if p.get("variantes") and any((v.get("preco_promocional") or 0) > 0 for v in p["variantes"])]
    b = com_promo[0]

    c = max(produtos, key=lambda p: len(p.get("imagens") or []))

    escolhidos, vistos = [], set()
    for p in (a, b, c):
        if p["li_id"] not in vistos:
            escolhidos.append(p)
            vistos.add(p["li_id"])
    for p in produtos:
        if len(escolhidos) == 3:
            break
        if p["li_id"] not in vistos:
            escolhidos.append(p)
            vistos.add(p["li_id"])
    return escolhidos


def modo_piloto() -> None:
    dados = carregar_dados()
    escolhidos = _escolher_piloto(dados["produtos"])
    print(f"produtos escolhidos pro piloto ({len(escolhidos)}):")
    for p in escolhidos:
        print(f"  li_id={p['li_id']} nome={p['nome']!r} variantes={len(p.get('variantes') or [])} imagens={len(p.get('imagens') or [])}")

    garantir_metafield_definition()

    for p in escolhidos:
        li_id = str(p["li_id"])
        chamada = montar_chamada(p)
        problemas = validar_payload(chamada, li_id)
        if problemas:
            raise ValueError(f"produto {li_id} falhou validação local, NÃO enviado: {problemas}")
        criado = criar_produto(chamada)
        print(f"\n=== {p['nome']} (li_id={li_id}) -> {criado} ===")
        time.sleep(1)  # respiro pro processamento assíncrono de mídia antes de reler
        api = reler_produto(li_id)
        _imprimir_dump(api)

    print("\n>>> PILOTO CONCLUÍDO — PARE. Confira os 3 produtos no admin antes de liberar --carga. <<<")


# ---------------------------------------------------------------------------------
# Modo --carga (código pronto, NÃO EXECUTADO nesta entrega — trava do Plano 132).
# ---------------------------------------------------------------------------------
def _ja_feitos() -> set:
    if not CARGA_LOG.exists():
        return set()
    feitos = set()
    for linha in CARGA_LOG.read_text(encoding="utf-8").splitlines():
        try:
            r = json.loads(linha)
        except json.JSONDecodeError:
            continue
        if r.get("ok"):
            feitos.add(str(r["li_id"]))
    return feitos


LIMITE_FALHAS_PCT = 0.05  # decisão do operador 2026-07-21: para se >5% falhar (~15 de 298)
_CODIGOS_FATAIS_CARGA = ("SHOP_INACTIVE", "ACCESS_DENIED")  # nunca contornar — para na hora


def modo_carga(workers: int = 3) -> None:
    """Carga completa. Idempotente: retoma pulando os `ok: true` já logados em
    CARGA_LOG — inclusive os 3 do piloto, que caem no mesmo caminho de upsert via
    identifier.customId e não duplicam. Concorrência 2-4 (ThreadPoolExecutor, mesmo
    padrão de loja_api.py) — esperar_bucket() antes de CADA chamada evita estourar
    o bucket mesmo em paralelo (o bucket é compartilhado, não por worker). Para
    (não tenta contornar) se aparecer SHOP_INACTIVE/ACCESS_DENIED, ou se >5% dos
    produtos falharem."""
    dados = carregar_dados()
    ja_feitos = _ja_feitos()
    pendentes = [p for p in dados["produtos"] if str(p["li_id"]) not in ja_feitos]
    total = len(dados["produtos"])
    limite_falhas = max(1, round(total * LIMITE_FALHAS_PCT))
    print(f"carga: {len(pendentes)} pendente(s) de {total} (já ok antes: {len(ja_feitos)}); "
          f"para se > {limite_falhas} falha(s) ou SHOP_INACTIVE/ACCESS_DENIED")

    garantir_metafield_definition()

    lock = Lock()
    contador = {"ok": 0, "falha": 0}
    abortar = Event()
    motivo_fatal = []
    CARGA_LOG.parent.mkdir(parents=True, exist_ok=True)

    def _processar(p: dict) -> None:
        if abortar.is_set():
            return
        li_id = str(p["li_id"])
        registro = {"li_id": li_id, "handle": p.get("handle"), "horario": datetime.now(timezone.utc).isoformat()}
        try:
            chamada = montar_chamada(p)
            problemas = validar_payload(chamada, li_id)
            if problemas:
                raise ValueError(f"validação local falhou: {problemas}")
            produto = criar_produto(chamada)
            registro.update({"product_id": produto["id"], "ok": True, "userErrors": []})
        except shopify_api.ShopifyError as exc:
            registro.update({"product_id": None, "ok": False, "userErrors": str(exc)})
            if any(codigo in str(exc) for codigo in _CODIGOS_FATAIS_CARGA):
                motivo_fatal.append(str(exc))
                abortar.set()
        except ValueError as exc:
            registro.update({"product_id": None, "ok": False, "userErrors": str(exc)})

        with lock:
            with CARGA_LOG.open("a", encoding="utf-8") as log:
                log.write(json.dumps(registro, ensure_ascii=False) + "\n")
            contador["ok" if registro["ok"] else "falha"] += 1
            if contador["falha"] > limite_falhas:
                abortar.set()

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(_processar, pendentes))

    print(f"carga: {contador['ok']} ok, {contador['falha']} falha(s) (limite {limite_falhas})")
    if abortar.is_set():
        motivo = motivo_fatal[0] if motivo_fatal else f"{contador['falha']} falha(s) passou do limite de {limite_falhas}"
        raise shopify_api.ShopifyError(f"carga ABORTADA: {motivo}")


# ---------------------------------------------------------------------------------
# Modo --verifica-midia (só leitura; código pronto, NÃO EXECUTADO nesta entrega).
# ---------------------------------------------------------------------------------
def modo_verifica_midia() -> None:
    """Relê o fileStatus de todo mundo já carregado. Produto com mídia FAILED leva
    UM retry: reenvia o MESMO productSet completo (upsert por identifier.customId,
    não duplica) — a Shopify tenta baixar a URL de novo. Reporta li_id/handle/URLs
    de origem de quem sobrar FAILED depois do retry."""
    dados = carregar_dados()
    produtos_por_id = {str(p["li_id"]): p for p in dados["produtos"]}
    feitos = sorted(_ja_feitos())
    print(f"conferindo mídia de {len(feitos)} produto(s) já carregado(s)...")

    com_falha = []
    n_processing = 0
    for li_id in feitos:
        api = reler_produto(li_id)
        status_ruim = [n.get("fileStatus") for e in api["media"]["edges"] if (n := e["node"]).get("fileStatus") != "READY"]
        if any(s == "FAILED" for s in status_ruim):
            com_falha.append(li_id)
        n_processing += sum(1 for s in status_ruim if s == "PROCESSING")

    if n_processing:
        print(f"{n_processing} mídia(s) ainda PROCESSING (assíncrono — reconsulte daqui a pouco)")
    if not com_falha:
        print("0 mídia FAILED (as READY já estão ok; PROCESSING resolve sozinho)")
        return

    print(f"{len(com_falha)} produto(s) com mídia FAILED — re-tentando 1x (reenvio do productSet completo)...")
    ainda_falhando = []
    for li_id in com_falha:
        produto = produtos_por_id.get(li_id)
        if not produto:
            ainda_falhando.append(li_id)
            continue
        criar_produto(montar_chamada(produto))
        time.sleep(2)  # respiro pro reprocessamento assíncrono antes de reler
        api = reler_produto(li_id)
        if any(e["node"].get("fileStatus") == "FAILED" for e in api["media"]["edges"]):
            ainda_falhando.append(li_id)

    if not ainda_falhando:
        print("retry resolveu todo mundo — 0 FAILED restante")
        return
    print(f"{len(ainda_falhando)} produto(s) AINDA com mídia FAILED após o retry:")
    for li_id in ainda_falhando:
        produto = produtos_por_id.get(li_id, {})
        urls = [img.get("url") for img in (produto.get("imagens") or [])]
        print(f"  li_id={li_id} handle={produto.get('handle')} urls_originais={urls}")


# ---------------------------------------------------------------------------------
# Modo --publicar (código pronto, NÃO EXECUTADO nesta entrega): produto ->
# ACTIVE + canal Online Store. Achado 2026-07-22: coleção/produto criado pela
# Admin API NÃO entra em canal nenhum sozinho (vitrine vazia mesmo com produto
# dentro da coleção certa) — publishablePublish é a mesma mutation genérica que
# o 133 usa pras coleções (interface Publishable), por isso reaproveita
# cc.publicar_online_store() em vez de duplicar a lógica de cache/ACCESS_DENIED.
# NUNCA chamado automaticamente por --carga — publicar é decisão do operador.
#
# productUpdate(product: ProductUpdateInput!): argumento nomeado 'product' por
# analogia ao resto desta API 2026-07 (collectionUpdate(collection:),
# productSet(input:) — todo update aqui usa um único argumento objeto nomeado).
# NÃO verificado ao vivo neste ciclo (instrução explícita: não tocar a loja) —
# rode `__type(name:"ProductUpdateInput")` antes do primeiro uso real.
# ---------------------------------------------------------------------------------
MUTATION_PRODUCT_ATIVAR = """
mutation($product: ProductUpdateInput!) {
  productUpdate(product: $product) {
    product { id status }
    userErrors { field message }
  }
}
"""


def _product_ids_carregados() -> dict:
    """li_id -> product gid, dos já carregados com sucesso (CARGA_LOG) — todo
    produto desta migração carrega a tag migracao-li-2026-07 (ver _tags()), então
    filtrar pelo CARGA_LOG já é filtrar pela tag do lote, sem gastar query."""
    if not CARGA_LOG.exists():
        return {}
    mapa = {}
    for linha in CARGA_LOG.read_text(encoding="utf-8").splitlines():
        try:
            r = json.loads(linha)
        except json.JSONDecodeError:
            continue
        if r.get("ok") and r.get("product_id"):
            mapa[str(r["li_id"])] = r["product_id"]
    return mapa


def modo_publicar() -> None:
    """Ativa (status ACTIVE) e publica no Online Store os produtos já carregados.
    Os 2 eixos, por produto: productUpdate(status) + publishablePublish. NÃO
    chamado por --carga — publicar é decisão do operador."""
    ids = _product_ids_carregados()
    if not ids:
        print(f"nenhum produto ok em {CARGA_LOG} — rode --carga primeiro")
        return
    print(f"{len(ids)} produto(s) carregado(s) — ativando + publicando no Online Store...")

    avisos = []
    for li_id, gid in sorted(ids.items()):
        shopify_api.esperar_bucket(10)
        data = shopify_api.executar(MUTATION_PRODUCT_ATIVAR, {"product": {"id": gid, "status": "ACTIVE"}})
        erros = data["productUpdate"]["userErrors"]
        if erros:
            raise shopify_api.ShopifyError(f"productUpdate({li_id}): {erros}")

        erros_pub = cc.publicar_online_store(gid)
        if erros_pub and any(e.startswith("ACCESS_DENIED") for e in erros_pub):
            avisos.append(li_id)
            print(f"  {li_id}: ACTIVE mas NÃO publicado (falta escopo write_publications)")
        elif erros_pub:
            raise shopify_api.ShopifyError(f"publishablePublish({li_id}): {erros_pub}")
        else:
            print(f"  {li_id}: ACTIVE + publicado")

    if avisos:
        print(f"\n!! {len(avisos)} produto(s) ACTIVE mas NÃO publicado(s) — falta o escopo write_publications: {avisos}")
    else:
        print("todos ativados e publicados")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    grp = parser.add_mutually_exclusive_group(required=True)
    grp.add_argument("--diagnostico", action="store_true", help="só leitura: shop/bucket/locations/productsCount")
    grp.add_argument("--dry-run", action="store_true", help="monta+valida os 298, 0 escrita")
    grp.add_argument("--piloto", action="store_true", help="ESCREVE 3 produtos, relê e imprime o dump — PARE depois")
    grp.add_argument("--carga", action="store_true", help="ESCREVE todos — NÃO rode sem liberação do operador")
    grp.add_argument("--publicar", action="store_true", help="ESCREVE: ativa+publica os já carregados — decisão do operador")
    grp.add_argument("--verifica-midia", action="store_true", help="só leitura: fileStatus das mídias já carregadas")
    args = parser.parse_args()

    if args.diagnostico:
        modo_diagnostico()
    elif args.dry_run:
        modo_dry_run()
    elif args.piloto:
        modo_piloto()
    elif args.carga:
        modo_carga()
    elif args.publicar:
        modo_publicar()
    elif args.verifica_midia:
        modo_verifica_midia()
