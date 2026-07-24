"""ajusta_menu_rodape_shopify.py — reconstrói SÓ a coluna INSTITUCIONAL do menu
FOOTER da Shopify, preservando as outras colunas (Plano 149).

O `menuUpdate` da Shopify SUBSTITUI a lista INTEIRA de itens do menu — mandar só
a coluna nova apagaria as demais colunas do rodapé, visível ao cliente na hora.
Por isso: lê o rodapé, preserva cada coluna de nível 1 que NÃO é INSTITUCIONAL
tal como está, e só reconstrói os filhos da coluna INSTITUCIONAL a partir de
`data/shopify_paginas_rodape.json` (a saída do Plano 148).

Reuso: `shopify_api.executar` (client-credentials + 3 camadas de checagem). Os
~20 linhas de MENU_READ_QUERY / MUTATION_MENU_UPDATE / _item_para_input são
COPIADAS de cria_colecoes_shopify.py de propósito (não importamos de lá — é o
main-menu, outro concern, e importar executaria o módulo alheio).

NUNCA imprime/loga/grava token ou secret — isso é responsabilidade do
shopify_api.py, aqui só passamos query/variables.

Modos:
  --plano    (só leitura) lista os menus, acha o footer, imprime as colunas que
             serão preservadas + os filhos atuais da INSTITUCIONAL e, se o JSON
             existir, os filhos propostos. NÃO exige o JSON (roda antes do 148).
  --aplicar  (ESCREVE)   exige o JSON; remonta a lista final e chama menuUpdate.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import shopify_api

# GID conhecido do footer (verificado ao vivo 2026-07-21, Plano 133). Reconfirmado
# ao vivo via a query de menus em --plano/--aplicar — o gid pode mudar por loja.
FOOTER_GID = "gid://shopify/Menu/260429185135"

# Cabeçalho da coluna que este script reconstrói (comparado normalizado).
ALVO = "INSTITUCIONAL"

# Entrada do Plano 148: lista ordenada de {title, url} = conteúdo final da coluna.
PAGINAS_JSON = Path(__file__).resolve().parent / "data" / "shopify_paginas_rodape.json"

MENUS_LIST_QUERY = "query { menus(first: 10) { nodes { id handle title } } }"

# --- COPIADO de cria_colecoes_shopify.py (linhas 956-993) — não importar de lá ---
MENU_READ_QUERY = """
query($id: ID!) {
  menu(id: $id) {
    id title
    items {
      id title type url resourceId
      items {
        id title type url resourceId
        items { id title type url resourceId }
      }
    }
  }
}
"""

MUTATION_MENU_UPDATE = """
mutation($id: ID!, $title: String!, $items: [MenuItemUpdateInput!]!) {
  menuUpdate(id: $id, title: $title, items: $items) {
    menu { id handle items { id } }
    userErrors { field message }
  }
}
"""


def _item_para_input(it: dict) -> dict:
    """Item lido pela API -> MenuItemUpdateInput. Sem 'id': o menuUpdate
    substitui a lista INTEIRA de qualquer jeito, e 'id' é opcional."""
    novo = {"title": it["title"], "type": it["type"]}
    if it.get("resourceId"):
        novo["resourceId"] = it["resourceId"]
    elif it.get("url"):
        novo["url"] = it["url"]
    if it.get("items"):
        novo["items"] = [_item_para_input(sub) for sub in it["items"]]
    return novo
# --- fim do trecho copiado ---


class RodapeError(RuntimeError):
    """STOP condition do Plano 149 (footer ausente, 0 ou >=2 colunas INSTITUCIONAL)."""


def _norm(titulo: str | None) -> str:
    return (titulo or "").strip().upper()


def achar_footer_gid() -> str:
    """Lista os menus e devolve o gid do handle 'footer'. STOP se não existir."""
    dados = shopify_api.executar(MENUS_LIST_QUERY)
    nodes = (dados.get("menus") or {}).get("nodes") or []
    print(f"menus na loja ({len(nodes)}): " + ", ".join(f"{n['handle']}={n['id']}" for n in nodes))
    footer = next((n for n in nodes if n.get("handle") == "footer"), None)
    if not footer:
        raise RodapeError("handle 'footer' não encontrado entre os menus — STOP (Plano 149).")
    if footer["id"] != FOOTER_GID:
        print(f"AVISO: gid do footer mudou (conhecido {FOOTER_GID}, ao vivo {footer['id']}) — usando o ao vivo.")
    return footer["id"]


def ler_rodape(gid: str) -> dict:
    """Lê o menu com MENU_READ_QUERY. STOP se o gid não devolver menu."""
    menu = shopify_api.executar(MENU_READ_QUERY, {"id": gid}).get("menu")
    if not menu:
        raise RodapeError(f"menu {gid} não encontrado — confira o gid antes de escrever.")
    return menu


def achar_institucional(menu: dict) -> dict:
    """Devolve a ÚNICA coluna de nível 1 cujo título normaliza para INSTITUCIONAL.
    STOP se houver zero ou >=2 (não adivinhar qual editar)."""
    achados = [c for c in menu["items"] if _norm(c.get("title")) == ALVO]
    if len(achados) != 1:
        raise RodapeError(
            f"esperava exatamente 1 coluna '{ALVO}' no rodapé, achei {len(achados)} "
            f"({[c['title'] for c in achados]}) — STOP (Plano 149)."
        )
    return achados[0]


def carregar_paginas() -> list[dict] | None:
    """Lê data/shopify_paginas_rodape.json (Plano 148). None se não existir.
    Aceita lista crua [{title,url}] ou {'paginas': [...]}"""
    if not PAGINAS_JSON.exists():
        return None
    dados = json.loads(PAGINAS_JSON.read_text(encoding="utf-8"))
    paginas = dados.get("paginas") if isinstance(dados, dict) else dados
    if not isinstance(paginas, list) or not paginas:
        raise RodapeError(f"{PAGINAS_JSON.name} não é uma lista não-vazia de {{title,url}}.")
    for p in paginas:
        if "title" not in p or "url" not in p:
            raise RodapeError(f"item do JSON sem 'title'/'url': {p!r}")
    return paginas


def montar_items_finais(menu: dict, paginas: list[dict]) -> tuple[list[dict], dict]:
    """Lista de nível 1 completa pro menuUpdate: cada coluna preservada por
    _item_para_input; a INSTITUCIONAL mantém título/tipo mas troca os filhos
    pelos itens HTTP do JSON, na ordem do JSON, sem 'id'."""
    col_inst = achar_institucional(menu)  # levanta em 0 ou >=2
    novos_filhos = [{"title": p["title"], "type": "HTTP", "url": p["url"]} for p in paginas]
    finais: list[dict] = []
    for col in menu["items"]:
        if col is col_inst:
            base = {"title": col["title"], "type": col["type"]}
            if col.get("resourceId"):
                base["resourceId"] = col["resourceId"]
            elif col.get("url"):
                base["url"] = col["url"]
            base["items"] = novos_filhos
            finais.append(base)
        else:
            finais.append(_item_para_input(col))
    return finais, col_inst


def _print_filhos(rotulo: str, filhos: list[dict]) -> None:
    print(f"{rotulo} ({len(filhos)}):")
    for f in filhos:
        alvo = f.get("url") or f.get("resourceId") or ""
        print(f"   - {f.get('title')}  [{f.get('type')}] {alvo}")


def modo_plano() -> None:
    """Só leitura: mostra o que será preservado e o que mudaria. Zero escrita."""
    gid = achar_footer_gid()
    menu = ler_rodape(gid)
    col_inst = achar_institucional(menu)  # STOP em 0 ou >=2

    titulos = [c.get("title") for c in menu["items"]]
    print(f"\nfooter '{menu['title']}' — colunas de nível 1 ({len(titulos)}): {titulos}")
    preservadas = [c.get("title") for c in menu["items"] if c is not col_inst]
    print(f"colunas PRESERVADAS (intactas): {preservadas}")
    _print_filhos(f"filhos ATUAIS da coluna '{col_inst['title']}'", col_inst.get("items") or [])

    paginas = carregar_paginas()
    if paginas is None:
        print(f"\nAVISO: {PAGINAS_JSON.name} ainda não existe (rode o Plano 148 antes do --aplicar).")
        print("       --plano segue mostrando só o rodapé atual — não é erro.")
        return
    propostos = [{"title": p["title"], "type": "HTTP", "url": p["url"]} for p in paginas]
    _print_filhos(f"filhos PROPOSTOS da coluna '{col_inst['title']}' (do JSON)", propostos)
    print("\n(--plano não escreveu nada. Use --aplicar para gravar.)")


def modo_aplicar() -> None:
    """ESCREVE: remonta a lista final e chama menuUpdate. Idempotente."""
    paginas = carregar_paginas()
    if paginas is None:
        raise RodapeError(
            f"{PAGINAS_JSON.name} ausente — --aplicar exige a saída do Plano 148. STOP."
        )
    gid = achar_footer_gid()
    menu = ler_rodape(gid)  # relê: nunca confie em estado velho
    items_finais, col_inst = montar_items_finais(menu, paginas)

    data = shopify_api.executar(
        MUTATION_MENU_UPDATE,
        {"id": gid, "title": menu["title"], "items": items_finais},
    )
    erros = data["menuUpdate"]["userErrors"]
    if erros:
        raise shopify_api.ShopifyError(f"menuUpdate: {erros}")

    preservadas = sum(1 for c in menu["items"] if c is not col_inst)
    print(f"rodapé atualizado: {preservadas} coluna(s) preservada(s), "
          f"'{col_inst['title']}' com {len(paginas)} link(s). menu={data['menuUpdate']['menu']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    grp = parser.add_mutually_exclusive_group(required=True)
    grp.add_argument("--plano", action="store_true", help="só leitura: imprime o rodapé atual e o proposto")
    grp.add_argument("--aplicar", action="store_true", help="ESCREVE: reconstrói a coluna INSTITUCIONAL")
    args = parser.parse_args()

    if args.plano:
        modo_plano()
    elif args.aplicar:
        modo_aplicar()
