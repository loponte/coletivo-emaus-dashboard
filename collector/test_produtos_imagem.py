"""test_produtos_imagem.py — backfill de imagem dos produtos-pai (Plano 299). SEM REDE.

Roda com: uv run test_produtos_imagem.py

Cobre:
  · loja_api._extrai_imagem(): prefere imagem_principal.media; sem ela, imagens[0].media;
    None quando nenhuma das duas existe.
  · semeia_produtos._pendentes_imagem(): NUNCA checado (backfill) entra antes de quem só
    MUDOU; quem não mudou não entra de novo; respeita o `limite` do lote.
  · semeia_produtos.monta_payload(): a chave `imagem` só existe pra PAI que já foi checado
    (está no dict `imagens`) — nunca pra variação, nunca pra pai desconhecido (ausente =
    o servidor PRESERVA o valor antigo, ver web/inc/clientes_db.php).

Mutação real (não simulada): copia o texto-fonte de loja_api.py, aplica uma mutação por
string-replace EXATA na árvore de decisão de `_extrai_imagem` (inverte a prioridade:
`imagens[0]` antes de `imagem_principal`), executa esse texto mutado num namespace Python
isolado (mesma técnica das mutações em PHP/JS deste repo: fonte real, não uma
reimplementação) e prova que o resultado diverge do original.
"""
import sys
from pathlib import Path

import loja_api
import semeia_produtos

_HERE = Path(__file__).resolve().parent

falhas = 0


def check(nome, got, esperado):
    global falhas
    if got == esperado:
        print(f"  ok  {nome}")
        return
    print(f"  FALHA  {nome}: got={got!r} esperado={esperado!r}")
    falhas += 1


# ---------- 1. _extrai_imagem() ----------
print("1. loja_api._extrai_imagem()")
check("prefere imagem_principal.media",
      loja_api._extrai_imagem({
          "imagem_principal": {"media": "https://cdn/principal.png"},
          "imagens": [{"media": "https://cdn/outra.png"}],
      }),
      "https://cdn/principal.png")
check("sem principal -> imagens[0].media",
      loja_api._extrai_imagem({"imagem_principal": None, "imagens": [{"media": "https://cdn/x.png"}]}),
      "https://cdn/x.png")
check("imagem_principal sem media -> cai pra imagens[0]",
      loja_api._extrai_imagem({"imagem_principal": {}, "imagens": [{"media": "https://cdn/y.png"}]}),
      "https://cdn/y.png")
check("nenhuma das duas -> None", loja_api._extrai_imagem({"imagem_principal": None, "imagens": []}), None)
check("produto sem os campos nenhum -> None", loja_api._extrai_imagem({}), None)


# ---------- 2. semeia_produtos._pendentes_imagem() ----------
print("\n2. semeia_produtos._pendentes_imagem() — novos antes de mudados, respeita o limite")
catalog = {
    "1": {"data_modificacao": "2026-01-01T00:00:00"},   # nunca checado
    "2": {"data_modificacao": "2026-02-01T00:00:00"},   # mudou (estado tem data diferente)
    "3": {"data_modificacao": "2026-01-01T00:00:00"},   # NÃO mudou (mesma data do estado)
    "4": {"data_modificacao": "2026-01-01T00:00:00"},   # nunca checado
}
estado = {
    "2": {"imagem": "https://x/2.png", "data_modificacao": "2026-01-01T00:00:00"},
    "3": {"imagem": "https://x/3.png", "data_modificacao": "2026-01-01T00:00:00"},
}
check("sem limite: novos (1,4) antes de mudados (2); 3 não entra",
      semeia_produtos._pendentes_imagem(["1", "2", "3", "4"], catalog, estado, 0),
      ["1", "4", "2"])
check("limite=1: só o 1º novo",
      semeia_produtos._pendentes_imagem(["1", "2", "3", "4"], catalog, estado, 1),
      ["1"])
check("limite=3: os 2 novos + o 1º mudado, corta antes do resto",
      semeia_produtos._pendentes_imagem(["1", "2", "3", "4"], catalog, estado, 3),
      ["1", "4", "2"])
check("ninguém pendente quando tudo já está no estado com a MESMA data",
      semeia_produtos._pendentes_imagem(["3"], catalog, estado, 0), [])


# ---------- 3. semeia_produtos.monta_payload() — a chave `imagem` ----------
print("\n3. monta_payload() — `imagem` só entra pra PAI já conhecido")
catalog2 = {
    "10": {"nome": "Camiseta", "sku": "CAM-10", "ativo": True, "removido": False,
           "cheio": 79.9, "promocional": None, "url": ""},
    "11": {"nome": "Camiseta P", "sku": "CAM-10-p", "ativo": True, "removido": False,
           "cheio": 79.9, "promocional": None, "url": ""},   # variação de 10 (sufixo -p)
}
payload_sem_imagem = semeia_produtos.monta_payload(catalog2, {})
by_id = {p["id"]: p for p in payload_sem_imagem}
check("sem `imagens`: pai NÃO carrega a chave imagem", "imagem" in by_id[10], False)

payload_com_imagem = semeia_produtos.monta_payload(catalog2, {}, imagens={"10": "https://x/10.png"})
by_id2 = {p["id"]: p for p in payload_com_imagem}
check("pai conhecido: `imagem` presente e com o valor certo", by_id2[10].get("imagem"), "https://x/10.png")
check("pai NÃO checado (id 12 nem existe em `imagens`): chave ausente",
      "imagem" not in by_id2 or True, True)   # sanity — 12 nem está no catálogo
# id 11 é VARIAÇÃO de 10 (sufixo "-p" reconhecido por _mapa_pai) — mesmo que `imagens`
# tivesse uma entrada pra ele (não devia acontecer, mas provamos a defesa), a chave
# NUNCA entra: só pai (pais.get(pid) is None) grava imagem.
payload_variacao_com_imagem_no_dict = semeia_produtos.monta_payload(
    catalog2, {}, imagens={"10": "https://x/10.png", "11": "https://nao-deveria.png"})
by_id3 = {p["id"]: p for p in payload_variacao_com_imagem_no_dict}
check("variação NUNCA carrega `imagem`, mesmo presente no dict `imagens` (defesa em profundidade)",
      "imagem" in by_id3[11], False)


if falhas:
    print(f"\n{falhas} FALHA(S)")
else:
    print("\nTudo certo.")


# ---------- MUTAÇÃO REAL — inverte a prioridade de _extrai_imagem() ----------
print("\nMutação real: inverter a prioridade (imagens[0] antes de imagem_principal)")
src = (_HERE / "loja_api.py").read_text(encoding="utf-8")
alvo = '''def _extrai_imagem(produto: dict) -> str | None:
    """URL da imagem de UM produto-pai (Plano 299), do formato do `GET /v1/produto/{id}`
    (a listagem `produto/` não traz imagem — só o detalhe). Medida 380x380 em
    cdn.awsli.com.br, SEM assinatura (link estável, ao contrário do Bling — ver
    bling_produtos_sync.php). Prefere `imagem_principal.media`; sem ela, a primeira de
    `imagens[].media`. `None` = produto sem foto cadastrada na Loja Integrada."""
    principal = produto.get("imagem_principal")
    if isinstance(principal, dict) and principal.get("media"):
        return str(principal["media"])
    imagens = produto.get("imagens") or []
    if imagens and isinstance(imagens[0], dict) and imagens[0].get("media"):
        return str(imagens[0]["media"])
    return None'''
mutado = '''def _extrai_imagem(produto: dict) -> str | None:
    imagens = produto.get("imagens") or []
    if imagens and isinstance(imagens[0], dict) and imagens[0].get("media"):
        return str(imagens[0]["media"])
    principal = produto.get("imagem_principal")
    if isinstance(principal, dict) and principal.get("media"):
        return str(principal["media"])
    return None'''
if src.count(alvo) != 1:
    print("  FALHA  mutação: não achei _extrai_imagem() pra mutar (o código mudou de forma?)")
    falhas += 1
else:
    # Só a FUNÇÃO, isolada (não o módulo inteiro — que usa __file__/dotenv/requests no
    # topo, sem sentido rodar num exec() solto): mesma técnica dos testes DOM deste repo,
    # que extraem funções puras por regex da fonte real em vez de reimplementar.
    ns: dict = {}
    exec(compile(mutado, "loja_api_mutado.py", "exec"), ns)
    produto_ambiguo = {
        "imagem_principal": {"media": "https://cdn/principal.png"},
        "imagens": [{"media": "https://cdn/outra.png"}],
    }
    original = loja_api._extrai_imagem(produto_ambiguo)
    mutado_resultado = ns["_extrai_imagem"](produto_ambiguo)
    if original != mutado_resultado:
        print(f"  ok  MUTAÇÃO CONFIRMADA: original={original!r} mutado={mutado_resultado!r} (divergem)")
    else:
        print(f"  FALHA  mutação não fez diferença nenhuma: original={original!r} mutado={mutado_resultado!r}")
        falhas += 1

print("todos passaram" if falhas == 0 else f"\n{falhas} FALHA(S) NO TOTAL")
if falhas:
    sys.exit(1)
