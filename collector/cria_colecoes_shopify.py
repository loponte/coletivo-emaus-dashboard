"""cria_colecoes_shopify.py — recria a árvore de categorias da Loja Integrada como
coleções Shopify, povoadas por condição de tag (Plano 133).

Por que por TAG e não seleção manual: o Plano 132 (que roda DEPOIS deste) grava em
cada produto uma tag `li-cat:<id da categoria na LI>` por categoria a que ele
pertence. A coleção nasce VAZIA — populada sozinha quando os produtos chegam com a
tag. Assim, re-rodar o 132 nunca desfaz o trabalho deste script.

Decisões do operador (2026-07-21), todas obrigatórias, não just default:
  1. Título em Title Case (titulo(), abaixo — validada contra os 298 nomes reais).
  2. Só categoria ATIVA entra: exclui as com 0 produto online + 2 descartes manuais
     (CATEGORIA VITRINE (TESTE), Livross — typo de Livros).
  3. Funde categorias homônimas (mesmo slug) numa única coleção; a condição de tag
     lista TODOS os ids fundidos.
  4. 4 aliases: reaproveita o handle já existente (grafia antiga) e corrige o título.
  Ver Plano 133 completo pra tabela de casos.

Modos (--plano/--confere só LEEM; --colecoes/--menu ESCREVEM — não rode sem
revisão humana do --plano, é decisão do operador, não deste código):
  --plano     imprime a árvore da LI + o que seria criado/reaproveitado. 0 escritas.
  --confere   compara o estado ATUAL das coleções na loja com o plano (sources já
              existentes, título divergente etc). 0 escritas.
  --colecoes  cria/atualiza as coleções (folha por tag, pai por subCollections).
  --menu      monta o menu aninhado (até 3 níveis) apontando pras coleções.

Rode com `python3`, não `uv run` (o worktree de execução não tem venv — Plano 133
override O6). requests/python-dotenv já disponíveis.
"""
from __future__ import annotations

import argparse
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

import shopify_api

# --- caminhos: configuráveis (constantes), com default pros dois lugares onde isso
# roda — o worktree de execução do plano é gitignored e não tem o input nem o .env
# (Plano 133 override O4); o repo principal tem os dois.
INPUT_JSON = Path("/Users/mac/Documents/Emaus/Dashboard/collector/data/li_para_shopify.json")
OUTPUT_JSON = Path(__file__).resolve().parent / "data" / "shopify_colecoes.json"

TAG_PREFIX = "li-cat:"

# ---------------------------------------------------------------------------------
# Decisão 1 do operador (revisão 2026-07-21 nº2): Title Case pt-BR — mantém artigos/
# preposições/conjunções minúsculos fora da 1ª palavra ("Jaqueta e Moletom", não
# "Jaqueta E Moletom"). Função exata ditada pelo operador, já validada contra os 298
# nomes de produto + as 58 coleções (0 caixa alta, 0 minúscula após "(", 0 título
# começando em minúscula). Verbos ficam de fora de propósito ("Jesus Is King").
# ---------------------------------------------------------------------------------
SIGLAS = {"DTG", "DTF", "NVT", "LN", "XG", "GG", "PP",
          "NT", "AT", "KJV", "ARA", "ARC", "NVI", "ACF"}

MINUSCULAS = {
    "a", "à", "às", "ao", "aos", "as", "o", "os", "da", "das", "de", "do", "dos",
    "e", "em", "na", "nas", "no", "nos", "ou", "para", "pela", "pelas", "pelo",
    "pelos", "por", "com", "sem", "sob", "sobre", "entre", "num", "numa", "que",
    "an", "the", "of", "and", "or", "in", "on", "at", "to", "for", "with",
    "from", "by", "as", "but", "nor",
}


def titulo(s: str) -> str:
    """CAIXA ALTA da LI -> Title Case pt-BR: preserva siglas, mantém artigos/
    preposições/conjunções minúsculos (menos na 1ª palavra) e capitaliza a
    primeira LETRA, não o primeiro caractere ("(AZUL)" -> "(Azul)")."""
    palavras = " ".join((s or "").strip().split()).split(" ")
    out = []
    for i, w in enumerate(palavras):
        nu = re.sub(r"[^0-9A-Za-zÀ-ÿ]", "", w).upper()
        if nu in SIGLAS:
            out.append(w.upper())
            continue
        wl = w.lower()
        base = re.sub(r"[^a-zà-ÿ]", "", wl)
        if i > 0 and base in MINUSCULAS:
            out.append(wl)
            continue
        out.append(re.sub(r"[a-zà-ÿ]", lambda m: m.group().upper(), wl, count=1))
    return " ".join(out)


def slugify(s: str) -> str:
    """Handle Shopify: minúsculo, sem acento, [a-z0-9] com hífen no resto."""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = s.lower().strip()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return re.sub(r"-+", "-", s).strip("-")


# ---------------------------------------------------------------------------------
# Decisão 2: descarte manual (independe de ter produto — CATEGORIA VITRINE (TESTE)
# tem 6 produtos e ainda assim é descartada). Chave = id da LI; valor = nome
# esperado, checado no carregamento pra travar se o dado mudar sob nós.
# ---------------------------------------------------------------------------------
EXCLUIDOS_OPERADOR = {
    "24222742": "CATEGORIA VITRINE (TESTE)",
    "2729001": "Livross",
}

# ---------------------------------------------------------------------------------
# Decisão 4: 4 categorias cujo nome difere só na grafia de uma coleção que JÁ
# existe na loja (verificado ao vivo 2026-07-21) — reaproveita o handle (preserva
# link/menu), corrige o título.
# ---------------------------------------------------------------------------------
ALIASES = {
    "22992593": {"handle": "camisetas-oversised", "titulo": "Camisetas Oversized"},  # Camisetas Oversized
    "22993046": {"handle": "camisetas-slim-fit", "titulo": "Camisetas Slim Fit"},    # Camisetas SlimFit
    "23302875": {"handle": "camisetas-boxsized", "titulo": "Camisetas Boxsized"},    # Camisetas Boxy sized
    "1493045": {"handle": "camisetas-infantis", "titulo": "Camisetas Infantis"},     # Infantil
}

# ---------------------------------------------------------------------------------
# Decisão do operador 2026-07-21 nº2: "Outlet" deixa de ser categoria da LI (0
# produto lá) e vira grupo ESPECIAL sem id de LI — todo produto com preço
# promocional (pai OU alguma variante), condição auto-mantida pela Shopify via
# variantCompareAtPrice IS_SET (confirmado por introspection: "The variant has a
# compare at price set (indicating a price reduction)"). A coleção `outlet` já
# existe na loja -> sempre cai no caminho collectionUpdate.
# ---------------------------------------------------------------------------------
OUTLET_HANDLE = "outlet"


def _produto_em_promocao(p: dict) -> bool:
    if (p.get("preco_promocional") or 0) > 0:
        return True
    return any((v.get("preco_promocional") or 0) > 0 for v in (p.get("variantes") or []))


class PlanoError(RuntimeError):
    pass


def carregar_dados(path: Path = INPUT_JSON) -> dict:
    if not path.exists():
        raise FileNotFoundError(
            f"input não encontrado: {path} — este script lê o JSON do repo principal "
            "(gitignored no worktree), ver Plano 133 override O4."
        )
    with path.open(encoding="utf-8") as f:
        dados = json.load(f)
    for cid, nome_esperado in EXCLUIDOS_OPERADOR.items():
        real = dados["categorias"].get(cid, {}).get("nome")
        if real != nome_esperado:
            raise PlanoError(
                f"EXCLUIDOS_OPERADOR[{cid}] esperava nome {nome_esperado!r}, achei {real!r} — "
                "os ids da LI podem ter mudado; não presuma, confira o plano."
            )
    for cid, alias in ALIASES.items():
        if cid not in dados["categorias"]:
            raise PlanoError(f"ALIASES[{cid}] não existe mais em categorias — confira o plano.")
    return dados


def _contar_produtos_por_categoria(produtos: list) -> dict:
    n = defaultdict(int)
    for p in produtos:
        for cid in p.get("categorias", []):
            n[cid] += 1
    return n


def _produtos_do_grupo(produtos: list, ids_grupo: set) -> int:
    """Produtos DISTINTOS com QUALQUER um dos ids do grupo fundido (união, não soma —
    soma dobraria se algum produto estivesse marcado em duas categorias do mesmo grupo)."""
    return sum(1 for p in produtos if set(p.get("categorias", [])) & ids_grupo)


def _finalizar_campos(ids: list, cats: dict, produtos: list, contagem: dict) -> dict:
    """ids/n_produtos/descricao_html/url_li de um grupo (ou de um RAMO de um grupo
    separado por gênero — mesma conta, só muda o conjunto de ids de entrada)."""
    ids_ordenados = sorted(ids)
    melhor = max(ids_ordenados, key=lambda i: contagem.get(i, 0))  # id "principal" do grupo/ramo
    return {
        "ids": ids_ordenados,
        "n_produtos": _produtos_do_grupo(produtos, set(ids_ordenados)),
        "descricao_html": (cats[melhor].get("descricao_html") or "").strip(),
        "url_li": cats[melhor].get("url_li"),
    }


# ---------------------------------------------------------------------------------
# Decisão do operador 2026-07-21 nº3: separar por GÊNERO os grupos fundidos que
# pendurassem a MESMA coleção em Masculino E Feminino ao mesmo tempo (achado no
# piloto: a calça masculina "Jesus Is King" apareceu na vitrine de Feminino, porque
# a fusão por slug pendurava "inverno" nos dois pais). Regra, não caso especial: sobe
# a árvore da LI a partir de cada id do grupo até achar uma das duas ÚNICAS raízes de
# gênero da loja (Masculino/Feminino — constantes estruturais, não por-grupo); se o
# grupo tiver ids dos dois lados, separa por PAI IMEDIATO. Um grupo cujos ids não
# cruzam Masculino/Feminino (ex.: calcas = Masculino+Outlet, camisetas-plus-size =
# Camisetas+Masculino) não é conflito e continua fundido — Outlet e afins não contam
# porque não são raiz de gênero.
# ---------------------------------------------------------------------------------
GENERO_RAIZES = {"123080": "Masculino", "461006": "Feminino"}


def _linhagem_genero(cid: str, cats: dict) -> str | None:
    visto = set()
    atual = cid
    while atual and atual not in visto:
        if atual in GENERO_RAIZES:
            return GENERO_RAIZES[atual]
        visto.add(atual)
        atual = (cats.get(atual) or {}).get("pai")
    return None


def _tem_conflito_de_genero(ids: list, cats: dict) -> bool:
    linhagens = {_linhagem_genero(cid, cats) for cid in ids}
    return "Masculino" in linhagens and "Feminino" in linhagens


def _separar_por_ramo(handle: str, titulo_base: str, ids: list, cats: dict, produtos: list, contagem: dict) -> dict:
    """1 ramo por PAI IMEDIATO distinto entre os ids do grupo. O ramo com mais
    produto fica com o handle limpo (preserva link/menu já existente); os outros
    ganham '-<slug-do-pai>'. Ramo cuja categoria é raiz (pai=None) fica com título
    puro e sem pai; os demais têm o nome do pai emendado no título."""
    por_pai: dict = defaultdict(list)
    for cid in ids:
        por_pai[cats[cid].get("pai")].append(cid)

    ramos = {pai_id: _finalizar_campos(ids_ramo, cats, produtos, contagem) for pai_id, ids_ramo in por_pai.items()}
    pai_vencedor = max(ramos, key=lambda p: (ramos[p]["n_produtos"], p is None, p or ""))

    novos = {}
    for pai_id, campos in ramos.items():
        nome_pai = cats[pai_id]["nome"] if pai_id else None
        h = handle if pai_id == pai_vencedor else f"{handle}-{slugify(nome_pai) if nome_pai else 'raiz'}"
        tit = f"{titulo_base} {titulo(nome_pai)}" if nome_pai else titulo_base
        novos[h] = {"handle": h, "titulo": tit, **campos}
    return novos


def montar_grupos(dados: dict) -> tuple[dict, dict]:
    """Agrupa as categorias ATIVAS por handle (decisões 2/3/4). Devolve
    (grupos, excluidos): grupos = handle -> {titulo, handle, ids, n_produtos,
    descricao_html, url_li}; excluidos = id da LI -> motivo."""
    cats = dados["categorias"]
    produtos = dados["produtos"]
    contagem = _contar_produtos_por_categoria(produtos)

    excluidos: dict[str, str] = {}
    ativos: dict[str, dict] = {}
    for cid, c in cats.items():
        if cid in EXCLUIDOS_OPERADOR:
            excluidos[cid] = f"descarte do operador ({EXCLUIDOS_OPERADOR[cid]!r})"
            continue
        if contagem.get(cid, 0) == 0:
            motivo = "sem produto online (0 no JSON)"
            if cid == "453723":  # LI "Outlet" — o handle outlet agora é o grupo de promoção, não esta categoria
                motivo += "; o handle 'outlet' virou grupo de preço (decisão do operador), não esta categoria"
            excluidos[cid] = motivo
            continue
        ativos[cid] = c

    grupos: dict[str, dict] = {}
    for cid, c in ativos.items():
        nome = " ".join((c["nome"] or "").split())  # strip + colapsa espaço interno
        if cid in ALIASES:
            handle, tit = ALIASES[cid]["handle"], ALIASES[cid]["titulo"]
        else:
            handle, tit = slugify(nome), titulo(nome)
        g = grupos.setdefault(handle, {"handle": handle, "titulo": tit, "ids": []})
        if g["titulo"] != tit:
            # titulo() é determinístico por texto (case-insensitive) — se dois membros do
            # mesmo handle geram títulos diferentes, é bug de agrupamento, não decisão de
            # negócio: falha alto em vez de escolher um título arbitrário.
            raise PlanoError(f"handle {handle!r}: títulos divergentes {g['titulo']!r} vs {tit!r} (ids {g['ids']} / {cid})")
        g["ids"].append(cid)

    for g in grupos.values():
        g.update(_finalizar_campos(g["ids"], cats, produtos, contagem))

    # decisão nº3 (ver docstring de _separar_por_ramo): separa quem cruza gênero
    for handle in list(grupos):
        g = grupos[handle]
        if len(g["ids"]) < 2 or not _tem_conflito_de_genero(g["ids"], cats):
            continue
        del grupos[handle]
        grupos.update(_separar_por_ramo(handle, g["titulo"], g["ids"], cats, produtos, contagem))

    if OUTLET_HANDLE in grupos:
        raise PlanoError("categoria ativa da LI já reivindica o handle 'outlet' — colide com o grupo especial de promoção")
    grupos[OUTLET_HANDLE] = {
        "handle": OUTLET_HANDLE, "titulo": "Outlet", "ids": [],
        "n_produtos": sum(1 for p in produtos if _produto_em_promocao(p)),
        "descricao_html": "", "url_li": None,
    }

    return grupos, excluidos


def classificar_pai_filho(dados: dict, grupos: dict) -> None:
    """Preenche g['filhos'] (handles) e marca pai/folha, olhando pra árvore RAW da LI
    através do mapeamento id -> handle. Um filho cujo pai foi excluído (ex.: Outlet,
    Coleções) não gera vínculo — vira folha independente, correto: não existe
    coleção-pai pra apontar."""
    id_para_handle = {cid: h for h, g in grupos.items() for cid in g["ids"]}
    for g in grupos.values():
        g["filhos"] = set()
    for cid, c in dados["categorias"].items():
        pai_id = c.get("pai")
        if not pai_id:
            continue
        meu = id_para_handle.get(cid)
        pai_h = id_para_handle.get(pai_id)
        if meu and pai_h and meu != pai_h:
            grupos[pai_h]["filhos"].add(meu)
    for g in grupos.values():
        g["filhos"] = sorted(g["filhos"])


def ordem_criacao(grupos: dict) -> list:
    """Ordem topológica filhos->pais (Step 4: subCollections precisa do GID do filho,
    que só existe depois de criado)."""
    prontos: list[str] = []
    resolvidos: set[str] = set()
    pendentes = set(grupos.keys())
    while pendentes:
        avancou = False
        for h in sorted(pendentes):
            if all(f in resolvidos for f in grupos[h]["filhos"]):
                prontos.append(h)
                resolvidos.add(h)
                pendentes.discard(h)
                avancou = True
        if not avancou:
            raise PlanoError(f"ciclo/dependência não resolvida entre grupos: {sorted(pendentes)}")
    return prontos


def imprimir_arvore(cats: dict) -> None:
    """Árvore RAW da LI (raízes -> filhos -> netos), sem filtro de ativo/exclusão —
    é só pra leitura humana no --plano."""
    filhos = defaultdict(list)
    for cid, c in cats.items():
        if c.get("pai"):
            filhos[c["pai"]].append(cid)
    raizes = [cid for cid, c in cats.items() if not c.get("pai")]

    def rec(cid: str, prof: int, visto: set) -> None:
        c = cats[cid]
        flag = "" if c.get("usada_direto", True) else "  [usada_direto=False]"
        print("  " * prof + f"- {c['nome']}  (id={cid}){flag}")
        for fid in sorted(filhos.get(cid, []), key=lambda i: cats[i]["nome"]):
            if fid in visto:
                print("  " * (prof + 1) + f"! CICLO ignorado: {cats[fid]['nome']} (id={fid})")
                continue
            rec(fid, prof + 1, visto | {fid})

    for rid in sorted(raizes, key=lambda i: cats[i]["nome"]):
        rec(rid, 0, {rid})


# ---------------------------------------------------------------------------------
# Leitura da loja (permitida mesmo no dry-run — só queries, nunca mutation)
# ---------------------------------------------------------------------------------
def listar_colecoes_existentes() -> dict:
    """handle -> {gid, titulo, sources, publicacoes}. Uma passada só (mais barato
    que N collectionByIdentifier). `publicacoes` = resourcePublicationsCount —
    achado 2026-07-22: coleção criada pela Admin API NÃO entra em canal nenhum
    sozinha (a vitrine fica vazia mesmo com produto certo dentro); esse campo é
    o que decide se falta publicar (ver publicar_online_store/_precisa_publicar)."""
    existentes: dict[str, dict] = {}
    cursor = None
    while True:
        data = shopify_api.executar(
            """
            query($cursor: String) {
              collections(first: 100, after: $cursor) {
                edges {
                  cursor
                  node {
                    id handle title
                    resourcePublicationsCount { count }
                    sources {
                      __typename
                      ... on CollectionConditionsSource { id title inclusion { conditions { id } } }
                      ... on CollectionSubCollectionsSource { id title }
                    }
                  }
                }
                pageInfo { hasNextPage }
              }
            }
            """,
            {"cursor": cursor},
        )
        conn = data["collections"]
        for e in conn["edges"]:
            n = e["node"]
            existentes[n["handle"]] = {
                "gid": n["id"], "titulo": n["title"], "sources": n["sources"],
                "publicacoes": n["resourcePublicationsCount"]["count"],
            }
            cursor = e["cursor"]
        if not conn["pageInfo"]["hasNextPage"]:
            break
    return existentes


# ---------------------------------------------------------------------------------
# Payloads GraphQL (Step 3/4). O schema 2026-07 reescreveu Collection — ver
# INTROSPECTION no relatório de execução pras divergências achadas contra a doc.
# ---------------------------------------------------------------------------------
def _condicoes_tag(ids: list) -> list:
    return [{"productTag": {"matchType": "ANY", "relation": "TAGGED_WITH",
                             "values": [f"{TAG_PREFIX}{i}" for i in ids]}}]


# Decisão do operador 2026-07-22: some da VITRINE (não do admin — a coleção continua
# existindo, o produto continua lá) quando TODAS as variantes zeram estoque; basta
# 1 variante com estoque pra continuar aparecendo (esgotamento parcial não esconde —
# "fica com o risco no tamanho, como já está"). Validado ao vivo pelo coordenador
# numa coleção descartável: 261/298 — exatamente os 37 totalmente esgotados de fora,
# 0 esgotamento parcial excluído. Também resolve o Outlet mostrar esgotado primeiro
# (esconder = não aparece em ordem nenhuma).
CONDICAO_ESTOQUE = {"variantInventory": {"relation": "GREATER_THAN", "value": 0}}


def _condicoes(g: dict) -> list:
    """Condição de inclusão do grupo: tag li-cat:<id> no caso normal; preço
    promocional (variantCompareAtPrice IS_SET) no grupo especial Outlet, que não
    tem id de LI (g["ids"] == []) — MAIS a condição de estoque nos dois casos."""
    if g["handle"] == OUTLET_HANDLE:
        principal = [{"variantCompareAtPrice": {"relation": "IS_SET"}}]
    else:
        principal = _condicoes_tag(g["ids"])
    return principal + [CONDICAO_ESTOQUE]


def _match_type(condicoes: list) -> str:
    """ALL quando há 2+ condições (tag/preço E estoque — todas têm que bater,
    senão ANY traria a loja inteira: 'tem a tag OU tem estoque'); ANY só sobra
    como fallback de 1 condição só, que hoje não acontece na prática."""
    return "ALL" if len(condicoes) > 1 else "ANY"


def _fonte_tag(g: dict) -> dict:
    condicoes = _condicoes(g)
    return {"title": g["titulo"], "targetType": "PRODUCTS",
            "inclusion": {"matchType": _match_type(condicoes), "conditions": condicoes}}


def _ids_condicoes(source: dict) -> list:
    """ids das condições JÁ gravadas numa CollectionConditionsSource lida da loja —
    é o que entra em conditionsToDelete (Update usa conditionsToCreate/ToDelete, NÃO
    'conditions' — achado ao vivo 2026-07-21, ver payload_atualizacao)."""
    return [c["id"] for c in (source.get("inclusion") or {}).get("conditions", [])]


# Limite real da Shopify pra collectionIds numa fonte subCollections — NÃO documentado
# (doc pública e introspection não mencionam), achado ao vivo 2026-07-21 por bisseção
# contra a loja real: 10 funciona, 11 devolve userError "Too many sub-collections" (só
# 'masculino', com 17 filhos, bate nisso hoje). Acima do limite, quebra em várias fontes
# — todos os filhos continuam alimentando a coleção-pai, só que por mais de uma fonte.
MAX_FILHOS_POR_FONTE = 10


def _pedacos(lista: list, tamanho: int) -> list:
    return [lista[i:i + tamanho] for i in range(0, len(lista), tamanho)]


def payload_criacao(g: dict, mapa_gid: dict) -> dict:
    """collectionCreate(collection: CollectionCreateInput): um único campo `sources`.
    Folha = 1 fonte (tag). Pai = 1+ fontes subCollections (MAX_FILHOS_POR_FONTE por
    fonte) + tag também, SE tiver produto direto — Step 4."""
    fontes = []
    if g["filhos"]:
        ids_filhos = [mapa_gid[h] for h in g["filhos"]]
        for pedaco in _pedacos(ids_filhos, MAX_FILHOS_POR_FONTE):
            fontes.append({"subCollections": {"title": g["titulo"], "collectionIds": pedaco}})
        if g["n_produtos"] > 0:
            fontes.append({"source": _fonte_tag(g)})
    else:
        fontes.append({"source": _fonte_tag(g)})

    payload = {"title": g["titulo"], "handle": g["handle"], "sources": fontes}
    if g["descricao_html"]:
        payload["descriptionHtml"] = g["descricao_html"]
    return payload


def _inclusao_update(g: dict, existente: dict) -> dict:
    """inclusion de uma CollectionUpdateConditionsSourceInput. A assimetria Create/Update
    se repete UM NÍVEL ABAIXO de `sources`: CollectionUpdateSourceInclusionInput não tem
    `conditions`, tem conditionsToCreate/conditionsToUpdate/conditionsToDelete (erro ao
    vivo 2026-07-21 em camisetas-slim-fit: 'Field is not defined on
    CollectionUpdateSourceInclusionInput'). Declaramos o estado final: apaga TODAS as
    condições que já estavam nessa fonte e cria a(s) certa(s) — determinístico, sem
    precisar casar condição a condição por id (conditionsToUpdate, que não usamos)."""
    condicoes = _condicoes(g)
    return {"matchType": _match_type(condicoes), "conditionsToCreate": condicoes,
            "conditionsToDelete": _ids_condicoes(existente)}


def payload_atualizacao(g: dict, colecao_id: str, sources_atuais: list, mapa_gid: dict) -> dict:
    """collectionUpdate(collection: CollectionUpdateInput): DIVERGE do Create — não
    tem `sources`, tem sourcesToCreate/sourcesToUpdate/sourcesToDelete separados
    (achado da introspection, não estava na doc pública nem no plano). Reaproveita a
    PRIMEIRA fonte existente do tipo certo via sourcesToUpdate (precisa do `id` dela,
    não do id da coleção); se não achar nenhuma desse tipo, entra em sourcesToCreate.
    Não mexe em fontes de outro tipo que já existam (não apaga nada às cegas)."""
    payload = {"id": colecao_id, "title": g["titulo"], "handle": g["handle"]}
    if g["descricao_html"]:
        payload["descriptionHtml"] = g["descricao_html"]

    criar, atualizar, apagar = [], [], []

    if g["filhos"]:
        # pode precisar de mais de 1 fonte subCollections (MAX_FILHOS_POR_FONTE) — reaproveita
        # as fontes subCollections já existentes uma a uma (sourcesToUpdate), cria as que
        # faltarem (sourcesToCreate) e apaga sobra se algum dia precisar de MENOS fontes que antes.
        existentes_sub = [s for s in sources_atuais if s["__typename"] == "CollectionSubCollectionsSource"]
        filhos_ids = [mapa_gid[h] for h in g["filhos"]]
        pedacos = _pedacos(filhos_ids, MAX_FILHOS_POR_FONTE)
        for i, pedaco in enumerate(pedacos):
            if i < len(existentes_sub):
                atualizar.append({"subCollections": {"id": existentes_sub[i]["id"], "title": g["titulo"], "collectionIds": pedaco}})
            else:
                criar.append({"subCollections": {"title": g["titulo"], "collectionIds": pedaco}})
        apagar.extend(s["id"] for s in existentes_sub[len(pedacos):])
        if g["n_produtos"] > 0:
            existente_tag = next((s for s in sources_atuais if s["__typename"] == "CollectionConditionsSource"), None)
            if existente_tag:
                atualizar.append({"condition": {"id": existente_tag["id"], "title": g["titulo"],
                                                 "inclusion": _inclusao_update(g, existente_tag)}})
            else:
                criar.append({"source": _fonte_tag(g)})
    else:
        existente = next((s for s in sources_atuais if s["__typename"] == "CollectionConditionsSource"), None)
        if existente:
            atualizar.append({"condition": {"id": existente["id"], "title": g["titulo"],
                                             "inclusion": _inclusao_update(g, existente)}})
        else:
            criar.append({"source": _fonte_tag(g)})

    if criar:
        payload["sourcesToCreate"] = criar
    if atualizar:
        payload["sourcesToUpdate"] = atualizar
    if apagar:
        payload["sourcesToDelete"] = apagar
    return payload


def _precisa_condicao(g: dict) -> bool:
    """Folha sempre tem 1 fonte de condição; pai só tem se também tiver produto
    direto — mesmo critério de modo_confere (n_cond_esperado)."""
    return (not g["filhos"]) or g["n_produtos"] > 0


def payload_condicoes(g: dict, colecao_id: str, sources_atuais: list) -> dict | None:
    """--condicoes (Plano 133, decisão do operador 2026-07-22: esconder esgotado da
    vitrine). SÓ mexe na fonte de condição (tag ou preço, nunca subCollections —
    herda das filhas) e SÓ nela: sem title/handle/descriptionHtml no payload, pra
    preservar rename manual e qualquer outro ajuste do operador. None = grupo-pai
    puro (só subCollections, sem produto direto) — nada pra fazer aqui."""
    if not _precisa_condicao(g):
        return None
    existente = next((s for s in sources_atuais if s["__typename"] == "CollectionConditionsSource"), None)
    payload = {"id": colecao_id}
    if existente:
        payload["sourcesToUpdate"] = [{"condition": {"id": existente["id"], "inclusion": _inclusao_update(g, existente)}}]
    else:
        # defensivo: toda coleção que já passou por --colecoes deveria ter essa fonte;
        # se não tiver, completa (não é "criar coleção", é completar uma que já existe)
        payload["sourcesToCreate"] = [{"source": _fonte_tag(g)}]
    return payload


MUTATION_CREATE = """
mutation($collection: CollectionCreateInput!) {
  collectionCreate(collection: $collection) {
    collection { id handle }
    userErrors { field message }
  }
}
"""

MUTATION_UPDATE = """
mutation($collection: CollectionUpdateInput!) {
  collectionUpdate(collection: $collection) {
    collection { id handle }
    userErrors { field message }
  }
}
"""

# ---------------------------------------------------------------------------------
# Publicação no canal Online Store (achado 2026-07-22): coleção criada pela Admin
# API NÃO entra em canal nenhum sozinha — existe, agrupa os produtos certos,
# aparece no menu, mas a página da vitrine vem vazia. `publishablePublish` é
# genérico (funciona pra Collection E pra Product — mesma interface Publishable),
# por isso mora aqui e o carrega_shopify.py reaproveita (import cria_colecoes_shopify).
# `write_publications` é escopo À PARTE de write_products/write_online_store_navigation
# — pode faltar; ver publicar_online_store().
# ---------------------------------------------------------------------------------
MUTATION_PUBLICAR = """
mutation($id: ID!, $input: [PublicationInput!]!) {
  publishablePublish(id: $id, input: $input) {
    userErrors { field message }
  }
}
"""

_publication_online_store_cache: dict = {}


def _publication_online_store() -> str:
    """gid da publication 'Online Store', cacheado (1 chamada só, não por coleção/produto)."""
    if "id" in _publication_online_store_cache:
        return _publication_online_store_cache["id"]
    data = shopify_api.executar("query { publications(first: 10) { nodes { id name } } }")
    for n in data["publications"]["nodes"]:
        if n["name"] == "Online Store":
            _publication_online_store_cache["id"] = n["id"]
            return n["id"]
    raise PlanoError("publication 'Online Store' não encontrada — confira as publications da loja")


def publicar_online_store(gid: str) -> list:
    """Publica uma coleção OU produto (mesma mutation, mesma interface Publishable)
    no canal Online Store. Devolve os userErrors (lista de mensagens); [] = sucesso.
    ACCESS_DENIED (falta do escopo write_publications) NÃO levanta — devolve
    ['ACCESS_DENIED: ...'] pro chamador registrar aviso e SEGUIR (a criação sem
    publicação ainda é útil; o operador publica depois com --publicar)."""
    pub_id = _publication_online_store()
    try:
        data = shopify_api.executar(MUTATION_PUBLICAR, {"id": gid, "input": [{"publicationId": pub_id}]})
    except shopify_api.ShopifyError as exc:
        if "ACCESS_DENIED" in str(exc):
            return [f"ACCESS_DENIED: {exc}"]
        raise
    return [e["message"] for e in data["publishablePublish"]["userErrors"]]


def _precisa_publicar(atual: dict | None) -> bool:
    """Coleção nova (sem `atual`) ou já vista mas sem canal (publicacoes==0)
    precisa publicar; quem já tem publicacoes>0 não gasta chamada à toa."""
    return not atual or atual.get("publicacoes", 0) == 0


# ---------------------------------------------------------------------------------
# Modo --plano (Step 1): zero escrita.
# ---------------------------------------------------------------------------------
def modo_plano() -> None:
    dados = carregar_dados()
    print("=== árvore completa da LI (raízes -> filhos -> netos) ===")
    imprimir_arvore(dados["categorias"])

    grupos, excluidos = montar_grupos(dados)
    classificar_pai_filho(dados, grupos)

    print()
    print(f"=== excluídas ({len(excluidos)}) ===")
    for cid, motivo in sorted(excluidos.items(), key=lambda kv: dados["categorias"][kv[0]]["nome"]):
        print(f"  {dados['categorias'][cid]['nome']!r} (id={cid}): {motivo}")

    print()
    print("=== leitura da loja (só query, 0 escrita) ===")
    existentes = listar_colecoes_existentes()
    print(f"  {len(existentes)} coleções já existem na loja")

    print()
    print(f"=== plano de coleções ({len(grupos)} grupos) ===")
    handles_vistos = set()
    caixa_alta = []
    linhas = []
    for h in ordem_criacao(grupos):
        g = grupos[h]
        if h in handles_vistos:
            raise PlanoError(f"handle duplicado no plano: {h!r}")
        handles_vistos.add(h)
        if g["titulo"] == g["titulo"].upper() and g["titulo"] != g["titulo"].lower():
            caixa_alta.append(g["titulo"])
        estado = "REUSA" if h in existentes else "NOVA"
        papel = "pai" if g["filhos"] else "folha"
        if h == OUTLET_HANDLE:
            linhas.append(
                f"  [{estado:5}] [{papel:5}] {g['titulo']:<28} handle={h:<26} "
                f"condicao=promoção (variantCompareAtPrice IS_SET) produtos={g['n_produtos']}"
            )
            continue
        linhas.append(
            f"  [{estado:5}] [{papel:5}] {g['titulo']:<28} handle={h:<26} "
            f"li_ids={g['ids']} produtos={g['n_produtos']}"
            + (f" filhos={g['filhos']}" if g["filhos"] else "")
        )
    for linha in sorted(linhas):
        print(linha)

    n_reusa = sum(1 for h in grupos if h in existentes)
    n_nova = len(grupos) - n_reusa
    total_produtos_distintos = len({p["li_id"] for p in dados["produtos"]
                                     if any(cid not in excluidos for cid in p.get("categorias", []))})
    print()
    print(f"=== resumo === grupos={len(grupos)}  reusa={n_reusa}  nova={n_nova}  "
          f"caixa_alta_encontrada={len(caixa_alta)}  produtos_no_json={len(dados['produtos'])}  "
          f"produtos_com_categoria_ativa={total_produtos_distintos}")
    if caixa_alta:
        print(f"  !! títulos em caixa alta (decisão 1 violada): {caixa_alta}")

    sem_colecao = [p["li_id"] for p in dados["produtos"]
                   if not any(cid not in excluidos for cid in p.get("categorias", []))]
    if sem_colecao:
        print(f"  !! {len(sem_colecao)} produto(s) sem NENHUMA categoria ativa: {sem_colecao[:20]}")


# ---------------------------------------------------------------------------------
# Modo --confere: compara o estado ATUAL da loja com o plano. Só leitura.
# ---------------------------------------------------------------------------------
def modo_confere() -> None:
    """Confere título + Nº de fontes (não só 'tem alguma coisa' — depois que --colecoes
    roda de verdade, TODO grupo TEM que ter fonte; o que importa é ter a fonte CERTA:
    1 CollectionConditionsSource se é folha (ou tem produto direto), 1 fonte
    subCollections por MAX_FILHOS_POR_FONTE filhos se é pai)."""
    dados = carregar_dados()
    grupos, _ = montar_grupos(dados)
    classificar_pai_filho(dados, grupos)
    existentes = listar_colecoes_existentes()

    print(f"=== confere: {len(grupos)} grupos do plano vs {len(existentes)} coleções na loja ===")
    ok_count = 0
    for h in sorted(grupos):
        g = grupos[h]
        atual = existentes.get(h)
        if not atual:
            print(f"  FALTA   {h:<26} título-alvo={g['titulo']!r}")
            continue
        problemas = []
        if atual["titulo"] != g["titulo"]:
            problemas.append(f"título atual={atual['titulo']!r} != alvo={g['titulo']!r}")
        n_sub_esperado = len(_pedacos(g["filhos"], MAX_FILHOS_POR_FONTE)) if g["filhos"] else 0
        n_cond_esperado = 1 if (not g["filhos"] or g["n_produtos"] > 0) else 0
        n_sub_atual = sum(1 for s in atual["sources"] if s["__typename"] == "CollectionSubCollectionsSource")
        n_cond_atual = sum(1 for s in atual["sources"] if s["__typename"] == "CollectionConditionsSource")
        if n_sub_atual != n_sub_esperado:
            problemas.append(f"subCollections: tem {n_sub_atual}, esperava {n_sub_esperado}")
        if n_cond_atual != n_cond_esperado:
            problemas.append(f"condição: tem {n_cond_atual}, esperava {n_cond_esperado}")
        if problemas:
            print(f"  DIVERGE {h:<26} " + "; ".join(problemas))
        else:
            ok_count += 1
    print(f"  {ok_count}/{len(grupos)} grupos OK (título certo + nº de fontes certo)")

    orfas = sorted(set(existentes) - set(grupos) - {"frontpage", "colecoes"})
    if orfas:
        print(f"  coleções na loja sem grupo no plano (além de frontpage/colecoes): {orfas}")


# ---------------------------------------------------------------------------------
# Modo --colecoes (Step 3/4): ESCREVE. Bloqueado por decisão do operador até
# revisão humana do --plano — ver Plano 133 override O1. NÃO chamar sem aprovação.
# ---------------------------------------------------------------------------------
def modo_colecoes() -> dict:
    """NUNCA publica — só cria/atualiza. Publicar é decisão explícita e separada
    do operador (--publicar); nada que atinja o cliente final acontece como
    efeito colateral. Só AVISA quantas ficaram sem canal (achado 2026-07-22:
    coleção criada pela Admin API não entra em canal nenhum sozinha — foi
    exatamente esse silêncio que chegou como defeito pro operador)."""
    dados = carregar_dados()
    grupos, _ = montar_grupos(dados)
    classificar_pai_filho(dados, grupos)
    existentes = listar_colecoes_existentes()

    mapa_gid: dict[str, str] = {}
    resultado: dict[str, dict] = {}
    sem_canal: list = []

    for h in ordem_criacao(grupos):
        g = grupos[h]
        atual = existentes.get(h)
        if _precisa_publicar(atual):  # decide ANTES de sobrescrever `atual` — só CONTA, não publica
            sem_canal.append(h)
        if atual:
            payload = payload_atualizacao(g, atual["gid"], atual["sources"], mapa_gid)
            data = shopify_api.executar(MUTATION_UPDATE, {"collection": payload})
            erros = data["collectionUpdate"]["userErrors"]
            if erros:
                raise shopify_api.ShopifyError(f"collectionUpdate({h}): {erros}")
            gid = data["collectionUpdate"]["collection"]["id"]
        else:
            payload = payload_criacao(g, mapa_gid)
            data = shopify_api.executar(MUTATION_CREATE, {"collection": payload})
            erros = data["collectionCreate"]["userErrors"]
            if erros:
                raise shopify_api.ShopifyError(f"collectionCreate({h}): {erros}")
            gid = data["collectionCreate"]["collection"]["id"]
        mapa_gid[h] = gid
        for cid in g["ids"]:
            resultado[cid] = {"gid": gid, "handle": h}
        print(f"  {'REUSA' if atual else 'CRIADA'}  {h}  {gid}")

    OUTPUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_JSON.write_text(json.dumps(resultado, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"gravado: {OUTPUT_JSON}")
    if sem_canal:
        print(f"\nAVISO: {len(sem_canal)} coleção(ões) sem canal de venda — não terão página na loja. "
              f"Rode --publicar para pôr no ar. {sem_canal}")
    return resultado


def modo_condicoes() -> dict:
    """Só ATUALIZA a condição (tag/preço + estoque>0) de coleção que JÁ EXISTE na
    loja — NUNCA cria (as 17 que o operador apagou de propósito continuam
    apagadas) e NUNCA mexe em title/handle/descriptionHtml (preserva o rename
    manual pra 'Jaquetas e Moletoms' e qualquer outro ajuste do operador).
    Decisão do operador 2026-07-22: esconder da vitrine (não do admin) o produto
    100% esgotado — variantInventory > 0, matchType ALL."""
    dados = carregar_dados()
    grupos, _ = montar_grupos(dados)
    classificar_pai_filho(dados, grupos)
    existentes = listar_colecoes_existentes()

    ignorados, atualizadas = [], []
    for h in sorted(grupos):
        g = grupos[h]
        atual = existentes.get(h)
        if not atual:
            ignorados.append(h)
            continue
        payload = payload_condicoes(g, atual["gid"], atual["sources"])
        if payload is None:
            continue
        data = shopify_api.executar(MUTATION_UPDATE, {"collection": payload})
        erros = data["collectionUpdate"]["userErrors"]
        if erros:
            raise shopify_api.ShopifyError(f"collectionUpdate({h}): {erros}")
        atualizadas.append(h)
        print(f"  atualizada: {h}")

    print(f"\n{len(atualizadas)} coleção(ões) atualizada(s) com a condição de estoque")
    if ignorados:
        print(f"{len(ignorados)} grupo(s) do plano sem coleção na loja — ignorados: {ignorados}")
    return {"atualizadas": atualizadas, "ignorados": ignorados}


def modo_publicar() -> None:
    """Só publica no Online Store quem ainda não tem canal — não cria nem
    atualiza NADA (não recria as coleções que o operador apagou de propósito).
    Pra consertar coleções invisíveis sem re-rodar --colecoes."""
    dados = carregar_dados()
    grupos, _ = montar_grupos(dados)
    existentes = listar_colecoes_existentes()

    pendentes = [h for h in grupos if h in existentes and existentes[h]["publicacoes"] == 0]
    print(f"{len(pendentes)} coleção(ões) sem canal Online Store de {len(grupos)} grupo(s) no plano")

    avisos = []
    for h in sorted(pendentes):
        erros = publicar_online_store(existentes[h]["gid"])
        if erros and any(e.startswith("ACCESS_DENIED") for e in erros):
            avisos.append(h)
            print(f"  !! {h}: NÃO publicada (falta escopo write_publications)")
        elif erros:
            raise shopify_api.ShopifyError(f"publishablePublish({h}): {erros}")
        else:
            print(f"  publicada: {h}")

    if avisos:
        print(f"\n!! {len(avisos)} coleção(ões) NÃO publicada(s) — falta o escopo write_publications: {avisos}")
    elif pendentes:
        print("todas publicadas")
    else:
        print("nada pendente")


# ---------------------------------------------------------------------------------
# Modo --menu (Step 5/6): ESCREVE. Idem — bloqueado até aprovação humana.
# ---------------------------------------------------------------------------------
def _carregar_mapa_gid(grupos: dict) -> dict:
    if not OUTPUT_JSON.exists():
        raise PlanoError(f"{OUTPUT_JSON} não existe — rode --colecoes antes do --menu.")
    resultado = json.loads(OUTPUT_JSON.read_text(encoding="utf-8"))
    mapa_gid = {}
    for h, g in grupos.items():
        for cid in g["ids"]:
            if cid in resultado:
                mapa_gid[h] = resultado[cid]["gid"]
                break
    faltando = set(grupos) - set(mapa_gid)
    if faltando:
        # grupo sem id de LI (hoje só Outlet — é condição de preço, não categoria)
        # não tem entrada no shopify_colecoes.json, que é indexado por li_cat_id.
        # Busca na loja ao vivo por handle em vez de falhar.
        existentes = listar_colecoes_existentes()
        for h in list(faltando):
            if h in existentes:
                mapa_gid[h] = existentes[h]["gid"]
                faltando.discard(h)
    if faltando:
        raise PlanoError(f"grupos sem gid em {OUTPUT_JSON} nem na loja: {sorted(faltando)}")
    return mapa_gid


def montar_items_menu(grupos: dict, mapa_gid: dict, handles: list, profundidade: int = 1,
                       achatados: list | None = None) -> list:
    """Monta os itens do menu NA ORDEM dada em `handles` (quem decide a ordem do
    nível 1 é o chamador — ver _ordem_nivel1; os filhos de cada item são
    ordenados alfabeticamente por título aqui mesmo, sem regra especial).
    Shopify aceita só 3 níveis: um grupo que precisaria de um 4º nível é
    ACHATADO — os netos entram como IRMÃOS no 3º nível em vez de aninhados
    (perde profundidade visual, mas NENHUMA categoria é descartada).
    `achatados` (lista, preenchida por referência) registra o que foi achatado."""
    if achatados is None:
        achatados = []
    items = []
    for h in handles:
        g = grupos[h]
        item = {"title": g["titulo"], "type": "COLLECTION", "resourceId": mapa_gid[h]}
        if not g["filhos"]:
            items.append(item)
            continue
        filhos_ordenados = sorted(g["filhos"], key=lambda f: grupos[f]["titulo"])
        if profundidade < 3:
            item["items"] = montar_items_menu(grupos, mapa_gid, filhos_ordenados, profundidade + 1, achatados)
            items.append(item)
        else:
            achatados.append((g["titulo"], [grupos[f]["titulo"] for f in filhos_ordenados]))
            items.append(item)
            items.extend(montar_items_menu(grupos, mapa_gid, filhos_ordenados, profundidade, achatados))
    return items


def _ordem_nivel1(handles: set, grupos: dict) -> list:
    """Ordem do nível 1 do menu (decisão do operador 2026-07-21): os 5 pais
    nomeados primeiro, na ordem pedida; o resto dos raízes em ordem alfabética
    de título; Outlet sempre por último (é o apelo de promoção)."""
    prioridade = ["masculino", "feminino", "camisetas", "acessorios", "artistas"]
    primeiro = [h for h in prioridade if h in handles]
    meio = sorted((h for h in handles if h not in prioridade and h != OUTLET_HANDLE),
                  key=lambda h: grupos[h]["titulo"])
    fim = [OUTLET_HANDLE] if OUTLET_HANDLE in handles else []
    return primeiro + meio + fim


def montar_arvore_menu(grupos: dict, mapa_gid: dict) -> tuple[list, list]:
    """Árvore completa a partir dos grupos que NÃO são filhos de ninguém
    (raízes) — frontpage/colecoes nunca entram aqui, não são grupos de
    migração. Devolve (items, achatados)."""
    e_filho_de_alguem = {h for g in grupos.values() for h in g["filhos"]}
    raizes = set(grupos) - e_filho_de_alguem
    achatados: list = []
    items = montar_items_menu(grupos, mapa_gid, _ordem_nivel1(raizes, grupos), 1, achatados)
    return items, achatados


MAIN_MENU_GID = "gid://shopify/Menu/260429152367"  # "Menu principal" — verificado ao vivo 2026-07-21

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
    substitui a lista INTEIRA de qualquer jeito — mesmo princípio 'declara o
    estado final' usado nas coleções — e o campo 'id' é opcional em
    MenuItemUpdateInput, então não precisa casar item a item."""
    novo = {"title": it["title"], "type": it["type"]}
    if it.get("resourceId"):
        novo["resourceId"] = it["resourceId"]
    elif it.get("url"):
        novo["url"] = it["url"]
    if it.get("items"):
        novo["items"] = [_item_para_input(sub) for sub in it["items"]]
    return novo


def modo_menu() -> None:
    """menuUpdate SUBSTITUI a lista inteira de itens — perder o menu é visível
    pro cliente na hora. Por isso: lê o menu atual primeiro, preserva (tal
    como estão) os itens do nível 1 que não apontam pra nenhuma das nossas 62
    coleções de migração (ex.: 'Coleções' — existe, mas não é migração), e só
    então escreve a árvore nova + os preservados juntos."""
    dados = carregar_dados()
    grupos, _ = montar_grupos(dados)
    classificar_pai_filho(dados, grupos)
    mapa_gid = _carregar_mapa_gid(grupos)

    atual = shopify_api.executar(MENU_READ_QUERY, {"id": MAIN_MENU_GID}).get("menu")
    if not atual:
        raise PlanoError(f"menu {MAIN_MENU_GID} não encontrado — confira o gid antes de escrever.")

    gids_nossos = set(mapa_gid.values())
    estranhos = [it for it in atual["items"] if it.get("resourceId") not in gids_nossos]
    print(f"itens do nível 1 do menu atual ({len(atual['items'])}) — "
          f"{len(estranhos)} preservado(s) por não ser(em) da migração: {[it['title'] for it in estranhos]}")

    items_novos, achatados = montar_arvore_menu(grupos, mapa_gid)
    if achatados:
        print(f"!! {len(achatados)} grupo(s) precisaria(m) de um 4º nível — achatado(s) no 3º (nada descartado):")
        for titulo_pai, titulos_netos in achatados:
            print(f"   {titulo_pai}: {titulos_netos}")

    items_finais = items_novos + [_item_para_input(it) for it in estranhos]

    data = shopify_api.executar(
        MUTATION_MENU_UPDATE,
        {"id": MAIN_MENU_GID, "title": atual["title"], "items": items_finais},
    )
    erros = data["menuUpdate"]["userErrors"]
    if erros:
        raise shopify_api.ShopifyError(f"menuUpdate: {erros}")
    print(f"menu atualizado: {data['menuUpdate']['menu']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    grp = parser.add_mutually_exclusive_group(required=True)
    grp.add_argument("--plano", action="store_true", help="só leitura: imprime o plano")
    grp.add_argument("--confere", action="store_true", help="só leitura: compara loja x plano")
    grp.add_argument("--colecoes", action="store_true", help="ESCREVE: cria/atualiza coleções")
    grp.add_argument("--menu", action="store_true", help="ESCREVE: monta o menu aninhado")
    grp.add_argument("--publicar", action="store_true", help="ESCREVE: só publica quem falta canal, não cria/atualiza")
    grp.add_argument("--condicoes", action="store_true", help="ESCREVE: só atualiza condição de quem já existe, nunca cria")
    args = parser.parse_args()

    if args.plano:
        modo_plano()
    elif args.confere:
        modo_confere()
    elif args.colecoes:
        modo_colecoes()
    elif args.menu:
        modo_menu()
    elif args.publicar:
        modo_publicar()
    elif args.condicoes:
        modo_condicoes()
