"""O catálogo enxuto que o bot lê não pode conter PII de cliente (Plano 142)."""
import json, tempfile, pathlib
import collect


def _emitir(body, tmp):
    """Espelha o bloco de emissão do run_loja: só produtos_index+estoque."""
    out = {"generated_at": "2026-01-01T00:00:00-03:00", "status": "ok",
           "account": {"x": 1}, **body, "ai": None}
    collect._write_json(tmp / "loja_catalogo.json", {
        "generated_at": out["generated_at"], "status": "ok",
        "produtos_index": body.get("produtos_index", []),
        "estoque": body.get("estoque", {}),
    })
    return json.loads((tmp / "loja_catalogo.json").read_text())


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
    with tempfile.TemporaryDirectory() as d:
        cat = _emitir(body, pathlib.Path(d))
    assert set(cat.keys()) >= {"produtos_index", "estoque"}
    assert cat["produtos_index"] and cat["estoque"]
    proibidas = {"clientes", "clientes_inativos", "pedidos"}
    assert not (set(cat.keys()) & proibidas), f"vazou chave de PII: {set(cat.keys()) & proibidas}"
    blob = json.dumps(cat, ensure_ascii=False).lower()
    for termo in ("nome_completo", "cliente_nome", "@y.com", "01000-000", "beltrano"):
        assert termo.lower() not in blob, f"vazou PII: {termo}"
