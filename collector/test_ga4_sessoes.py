"""Sessões e usuários por produto no cruzamento GA4 (Plano 269). SEM REDE.

Roda com: uv run test_ga4_sessoes.py
"""
import ga4_analyze as G


def teste_sessoes_e_raw_antigo():
    ga4_raw = {"windows": {"30d": {"pages": [
        {"page_path": "/novo", "views": 120, "sessoes": 80, "usuarios": 55},
        {"page_path": "/antigo", "views": 70},
    ]}}}
    loja_raw = {"catalog": {
        "1": {"apelido": "/novo", "nome": "Novo", "sku": "NOVO", "ativo": True},
        "2": {"apelido": "/antigo", "nome": "Antigo", "sku": "ANTIGO", "ativo": True},
    }}
    out = G.analyze(ga4_raw, loja_raw)
    rows = {r["sku"]: r for r in out["windows"]["30d"]["cross"]}
    assert rows["NOVO"]["sessoes"] == 80, rows["NOVO"]
    assert rows["NOVO"]["usuarios"] == 55, rows["NOVO"]
    assert rows["ANTIGO"]["sessoes"] == 0, rows["ANTIGO"]
    assert rows["ANTIGO"]["usuarios"] == 0, rows["ANTIGO"]


if __name__ == "__main__":
    teste_sessoes_e_raw_antigo()
    print("OK test_ga4_sessoes")
