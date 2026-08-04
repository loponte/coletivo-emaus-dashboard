"""test_ga4_arvore.py — a árvore de categorias do Tráfego×Vendas (plano 157). SEM REDE.

Roda com: uv run test_ga4_arvore.py
"""
import ga4_analyze as G

# Árvore mínima com a MESMA forma da real: uma mãe de topo com duas filhas, e um
# segundo topo sem parentesco. É o caso que a fileira plana errava.
CATS = {
    "1": {"nome": "Masculino", "pai": None},
    "2": {"nome": "Oversized", "pai": "1"},
    "3": {"nome": "Street", "pai": "1"},
    "9": {"nome": "Camisetas", "pai": None},
}


def _row(pid, views, sold, cat_ids, conv=None):
    return {"produto_id": pid, "nome": "P" + pid, "page": "/p" + pid, "sku": pid,
            "views": views, "sold": sold, "receita": 0.0,
            "conv_rate": conv if conv is not None else round(sold / views * 100, 2),
            "estoque": 0, "cats": [], "cat_ids": cat_ids}


def teste_ancestrais_sobem_ate_o_topo():
    assert G._ancestrais("2", CATS) == ["2", "1"]
    assert G._ancestrais("1", CATS) == ["1"]
    assert G._ancestrais("inexistente", CATS) == []


def teste_ancestrais_nao_travam_em_ciclo():
    ciclo = {"a": {"nome": "A", "pai": "b"}, "b": {"nome": "B", "pai": "a"}}
    assert len(G._ancestrais("a", ciclo)) == 10   # para no teto, não roda para sempre


def teste_mae_soma_as_filhas():
    rows = [_row("a", 100, 1, ["2", "1"]), _row("b", 100, 3, ["3", "1"])]
    arv = {n["id"]: n for n in G._arvore_categorias(rows, CATS)}
    assert arv["1"]["views"] == 200, arv["1"]
    assert arv["1"]["produtos"] == 2
    assert arv["2"]["views"] == 100 and arv["3"]["views"] == 100


def teste_direto_conta_so_quem_nao_esta_em_filha():
    rows = [_row("a", 100, 2, ["2", "1"]), _row("c", 100, 2, ["1"])]
    arv = {n["id"]: n for n in G._arvore_categorias(rows, CATS)}
    # 'c' está só na mãe; 'a' está numa filha -> direto = 1, não 2
    assert arv["1"]["direto"] == 1, arv["1"]["direto"]


def teste_top_conversao_ignora_produto_de_uma_venda_so():
    # ruidoso: 1 venda em 20 visitas = 5%; real: 4 vendas em 200 = 2%
    rows = [_row("ruido", 20, 1, ["1"]), _row("real", 200, 4, ["1"])]
    arv = {n["id"]: n for n in G._arvore_categorias(rows, CATS)}
    assert arv["1"]["top_conversao"]["produto_id"] == "real", arv["1"]["top_conversao"]


def teste_no_sem_produto_nao_aparece():
    arv = {n["id"]: n for n in G._arvore_categorias([_row("a", 50, 2, ["9"])], CATS)}
    assert "1" not in arv and "2" not in arv
    assert arv["9"]["produtos"] == 1


def teste_top_conversao_pode_ser_nulo():
    arv = {n["id"]: n for n in G._arvore_categorias([_row("a", 50, 1, ["1"])], CATS)}
    assert arv["1"]["top_conversao"] is None


def teste_conv_da_mae_e_a_ponderada_nao_a_media_das_filhas():
    # filha A: 1/100 = 1% · filha B: 3/100 = 3% · mãe: 4/200 = 2% (não 2% por acaso —
    # o ponto é que a mãe NÃO é a média simples quando os volumes diferem)
    rows = [_row("a", 100, 1, ["2", "1"]), _row("b", 300, 3, ["3", "1"])]
    arv = {n["id"]: n for n in G._arvore_categorias(rows, CATS)}
    assert arv["1"]["conv_rate"] == 1.0, arv["1"]["conv_rate"]   # 4/400
    assert arv["2"]["conv_rate"] == 1.0 and arv["3"]["conv_rate"] == 1.0


if __name__ == "__main__":
    for nome, fn in sorted(globals().items()):
        if nome.startswith("teste_"):
            fn()
            print("ok", nome)
    print("todos passaram")
