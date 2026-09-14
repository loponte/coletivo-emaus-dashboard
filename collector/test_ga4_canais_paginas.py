"""Canal × página do GA4 reduzido a top-N por canal, com produto casado (Plano 280). SEM REDE.

Roda com: uv run test_ga4_canais_paginas.py
"""
import ga4_analyze as G

LOJA = {"catalog": {
    "1": {"apelido": "/camiseta-alva", "nome": "Camiseta Alva", "sku": "ALVA", "ativo": True},
}}


def teste_agrupa_normaliza_e_casa_produto():
    ga4_raw = {"windows": {"30d": {"channel_pages": [
        {"channel": "Paid Social", "page_path": "/camiseta-alva", "views": 10, "sessoes": 8, "usuarios": 7},
        {"channel": "Paid Social", "page_path": "/camiseta-alva?utm=x", "views": 5, "sessoes": 4, "usuarios": 3},
        {"channel": "Paid Social", "page_path": "/buscar", "views": 30, "sessoes": 20, "usuarios": 15},
        {"channel": "Direct", "page_path": "/", "views": 2, "sessoes": 2, "usuarios": 2},
    ]}}}
    out = G.analyze(ga4_raw, LOJA)["windows"]["30d"]["canais_paginas"]
    ps = out["Paid Social"]
    assert ps["paginas_total"] == 2, ps                       # a ?utm= colapsou na mesma página
    assert ps["paginas"][0]["page"] == "/buscar", ps          # ordenado por sessões desc
    assert ps["paginas"][0]["produto"] is None, ps            # /buscar não é produto: não inventa
    alva = ps["paginas"][1]
    assert (alva["views"], alva["sessoes"], alva["usuarios"]) == (15, 12, 10), alva
    assert alva["produto"] == {"produto_id": "1", "nome": "Camiseta Alva", "sku": "ALVA"}, alva
    assert out["Direct"]["paginas_total"] == 1, out


def teste_home_nao_some():
    """`_norm_page` tira a barra final e devolve "" para a home — se a home caísse no
    descarte, o canal perderia a sua página nº 1 (Organic Search: 992 sessões em "/" nos
    últimos 7 dias, medido em 14/09/2026)."""
    ga4_raw = {"windows": {"7d": {"channel_pages": [
        {"channel": "Direct", "page_path": "/", "views": 9, "sessoes": 7, "usuarios": 6},
        {"channel": "Direct", "page_path": "/?utm_source=x", "views": 1, "sessoes": 1, "usuarios": 1},
    ]}}}
    d = G.analyze(ga4_raw, {})["windows"]["7d"]["canais_paginas"]["Direct"]
    assert d["paginas_total"] == 1, d
    assert d["paginas"][0]["page"] == "/", d
    assert (d["paginas"][0]["views"], d["paginas"][0]["sessoes"]) == (10, 8), d


def teste_top_n_corta_a_cauda_mas_conta_o_total():
    antes = G.TOP_PAGINAS_POR_CANAL
    G.TOP_PAGINAS_POR_CANAL = 2
    try:
        ga4_raw = {"windows": {"7d": {"channel_pages": [
            {"channel": "Direct", "page_path": f"/p{i}", "views": i, "sessoes": i, "usuarios": i}
            for i in range(1, 6)]}}}
        d = G.analyze(ga4_raw, {})["windows"]["7d"]["canais_paginas"]["Direct"]
        assert d["paginas_total"] == 5, d
        assert [p["page"] for p in d["paginas"]] == ["/p5", "/p4"], d
    finally:
        G.TOP_PAGINAS_POR_CANAL = antes


def teste_raw_antigo_sem_channel_pages():
    out = G.analyze({"windows": {"30d": {"pages": [], "channels": []}}}, {})
    assert out["windows"]["30d"]["canais_paginas"] == {}, out


if __name__ == "__main__":
    teste_agrupa_normaliza_e_casa_produto()
    teste_home_nao_some()
    teste_top_n_corta_a_cauda_mas_conta_o_total()
    teste_raw_antigo_sem_channel_pages()
    print("OK test_ga4_canais_paginas")
