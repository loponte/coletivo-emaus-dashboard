"""ajusta_menu_rodape_shopify.py — troca os links do menu FOOTER da Shopify pela
lista institucional do Plano 148 (Plano 149).

MODELO (verificado ao vivo 2026-07-23): o menu `footer`
(`gid://shopify/Menu/260429185135`, título "Menu do rodapé") É uma lista PLANA de
itens de nível 1, sem filhos — é exatamente a lista de links que aparece sob o
título "INSTITUCIONAL" do rodapé. Esse título mora no TEMA (config do bloco),
NÃO é um item de menu. Portanto a tarefa é só substituir os itens (planos) do
`footer` pela lista do JSON. Não há coluna pra achar nem sub-itens pra preservar
dentro do `footer`.

`menuUpdate` substitui a lista INTEIRA — aqui isso é o comportamento desejado
(a gente declara a lista final). O `--plano` (só leitura) confere antes.

Reuso: `shopify_api.executar` (client-credentials + 3 camadas de checagem). As
queries MENU_READ_QUERY / MUTATION_MENU_UPDATE são COPIADAS de
cria_colecoes_shopify.py de propósito (não importamos de lá — é o main-menu,
outro concern, e importar executaria o módulo alheio).

NUNCA imprime/loga/grava token ou secret — isso é do shopify_api.py; aqui só
passamos query/variables.

Modos:
  --plano    (só leitura) lista os menus, acha o footer, roda o guard de
             estrutura, imprime os itens atuais e — se o JSON existir — a lista
             proposta. NÃO exige o JSON (roda antes do 148). Zero escrita.
  --aplicar  (ESCREVE)   exige o JSON; relê o footer; guard; chama menuUpdate.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import shopify_api

# GID conhecido do footer (verificado ao vivo 2026-07-23). Reconfirmado ao vivo
# via a query de menus — o gid pode mudar por loja.
FOOTER_GID = "gid://shopify/Menu/260429185135"

# Entrada do Plano 148: lista ordenada de {title, url} = itens finais do footer.
PAGINAS_JSON = Path(__file__).resolve().parent / "data" / "shopify_paginas_rodape.json"

MENUS_LIST_QUERY = "query { menus(first: 10) { nodes { id handle title } } }"

# --- COPIADO de cria_colecoes_shopify.py (linhas 956-978) — não importar de lá ---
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
# --- fim do trecho copiado ---


class RodapeError(RuntimeError):
    """STOP condition do Plano 149 (footer ausente ou com estrutura inesperada)."""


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


def guard_estrutura(menu: dict) -> None:
    """O modelo é PLANO: nenhum item de nível 1 pode ter filhos. Se algum tiver,
    o rodapé virou multi-coluna e este script não se aplica — STOP e reporta a
    árvore real (nunca escreve por cima de uma estrutura que não entende)."""
    aninhados = [c.get("title") for c in menu["items"] if c.get("items")]
    if aninhados:
        raise RodapeError(
            f"itens do 'footer' com filhos aninhados {aninhados} — o modelo plano não se "
            f"aplica (virou multi-coluna?). Árvore real: {menu['items']} — STOP (Plano 149)."
        )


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


def montar_items(paginas: list[dict]) -> list[dict]:
    """Lista plana final pro menuUpdate: itens HTTP na ordem do JSON, sem 'id'."""
    return [{"title": p["title"], "type": "HTTP", "url": p["url"]} for p in paginas]


def _print_itens(rotulo: str, itens: list[dict]) -> None:
    print(f"{rotulo} ({len(itens)}):")
    for it in itens:
        alvo = it.get("url") or it.get("resourceId") or ""
        print(f"   - {it.get('title')}  [{it.get('type')}] {alvo}")


def modo_plano() -> None:
    """Só leitura: mostra os itens atuais do footer e os propostos. Zero escrita."""
    gid = achar_footer_gid()
    menu = ler_rodape(gid)
    guard_estrutura(menu)  # STOP se algum item tiver filhos

    print(f"\nmenu '{menu['title']}' ({gid})")
    _print_itens("itens ATUAIS do footer", menu["items"])

    paginas = carregar_paginas()
    if paginas is None:
        print(f"\nAVISO: {PAGINAS_JSON.name} ainda não existe (rode o Plano 148 antes do --aplicar).")
        print("       --plano segue mostrando só o rodapé atual — não é erro.")
        return
    _print_itens("itens PROPOSTOS do footer (do JSON)", montar_items(paginas))
    print("\n(--plano não escreveu nada. Use --aplicar para gravar.)")


def modo_aplicar() -> None:
    """ESCREVE: substitui os itens do footer pela lista do JSON. Idempotente."""
    paginas = carregar_paginas()
    if paginas is None:
        raise RodapeError(
            f"{PAGINAS_JSON.name} ausente — --aplicar exige a saída do Plano 148. STOP."
        )
    gid = achar_footer_gid()
    menu = ler_rodape(gid)  # relê: nunca confie em estado velho
    guard_estrutura(menu)   # STOP se algum item tiver filhos
    items = montar_items(paginas)

    data = shopify_api.executar(
        MUTATION_MENU_UPDATE,
        {"id": gid, "title": menu["title"], "items": items},
    )
    erros = data["menuUpdate"]["userErrors"]
    if erros:
        raise shopify_api.ShopifyError(f"menuUpdate: {erros}")

    print(f"footer '{menu['title']}' atualizado: {len(items)} link(s). "
          f"menu={data['menuUpdate']['menu']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    grp = parser.add_mutually_exclusive_group(required=True)
    grp.add_argument("--plano", action="store_true", help="só leitura: imprime o rodapé atual e o proposto")
    grp.add_argument("--aplicar", action="store_true", help="ESCREVE: troca os itens do footer pela lista do JSON")
    args = parser.parse_args()

    if args.plano:
        modo_plano()
    elif args.aplicar:
        modo_aplicar()
