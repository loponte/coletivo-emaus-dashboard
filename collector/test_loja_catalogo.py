"""O catálogo enxuto que o bot lê não pode conter PII de cliente (Plano 142).

Sem este bloco __main__ o arquivo saía com código 0 SEM executar asserção nenhuma:
o CI roda `uv run <arquivo>`, que só executa o topo do módulo. Ficou assim por
4 dos 15 testes da suíte, e o job reportava "15/15 passaram" (plano 177).

Este teste chama `collect.catalogo_enxuto` — a função REAL de produção. Até o
plano 182 ele mantinha uma cópia local da regra (`_emitir`, "espelha o bloco de
emissão") e por isso passava verde mesmo com o código real vazando PII: a mutação
que acrescentava `clientes` ao dicionário de run_loja não o derrubava. Se você
sentir vontade de recriar um helper que "espelha" produção aqui, não faça — chame
o original.
"""
import json
import collect


def test_catalogo_nao_tem_pii():
    body = {
        "produtos_index": [{"id": 1, "nome": "CAMISETA X", "sku": "A", "ativo": True}],
        "estoque": {"zerado": [], "baixo": [], "parado": [{"nome": "CAMISETA X"}]},
        # chaves de PII que o loja.json COMPLETO tem e o enxuto NÃO pode vazar:
        "clientes": [{"nome_completo": "FULANO", "cliente_id": 9}],
        "clientes_inativos": [{"nome_completo": "BELTRANO"}],
        "pedidos": [{"cliente_nome": "FULANO", "email": "x@y.com", "cep": "01000-000",
                     "cidade": "SP", "estado": "SP"}],
    }
    cat = collect.catalogo_enxuto(body, "2026-01-01T00:00:00-03:00")
    assert set(cat.keys()) >= {"produtos_index", "estoque"}
    assert cat["produtos_index"] and cat["estoque"]
    proibidas = {"clientes", "clientes_inativos", "pedidos"}
    assert not (set(cat.keys()) & proibidas), f"vazou chave de PII: {set(cat.keys()) & proibidas}"
    blob = json.dumps(cat, ensure_ascii=False).lower()
    for termo in ("nome_completo", "cliente_nome", "@y.com", "01000-000", "beltrano"):
        assert termo.lower() not in blob, f"vazou PII: {termo}"


if __name__ == "__main__":
    test_catalogo_nao_tem_pii()
    print("OK test_loja_catalogo")
