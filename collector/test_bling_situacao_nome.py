"""Plano 273 — nomes reais, mapa fixo sem rede e cache inclusive de falhas."""
import bling_api
import clientes_db


def test_fixo_sem_rede(monkeypatch):
    def proibido(*args, **kwargs):
        raise AssertionError("Plano 273: id fixo não deve consultar o Bling")

    monkeypatch.setattr(bling_api, "get", proibido)
    monkeypatch.setattr(clientes_db, "_SITUACOES_BLING_CACHE", None)
    for sid, nome in clientes_db._BLING_SITUACOES.items():
        assert clientes_db._bling_situacao_nome({"id": sid, "valor": 1}) == nome
    assert clientes_db._SITUACOES_BLING_CACHE is None


def test_customizado_e_fallback(monkeypatch):
    chamadas = []

    def get(path, params=None):
        chamadas.append(path)
        if path == "/situacoes/modulos":
            return {"data": [{"id": 1, "nome": "Compras"}, {"id": 98310, "nome": "Vendas"}]}
        assert path == "/situacoes/modulos/98310"
        return {"data": [{"id": 778862, "nome": "Troca"}]}

    monkeypatch.setattr(bling_api, "get", get)
    monkeypatch.setattr(clientes_db, "_SITUACOES_BLING_CACHE", None)
    assert clientes_db._bling_situacao_nome({"id": 778862, "valor": 1}) == "Troca"
    assert clientes_db._bling_situacao_nome({"id": 123}) == "Bling #123"
    assert clientes_db._bling_situacao_nome({"id": 778862}) == "Troca"
    assert chamadas == ["/situacoes/modulos", "/situacoes/modulos/98310"]


def test_falha_nao_repete(monkeypatch):
    chamadas = []

    def get(path, params=None):
        chamadas.append(path)
        raise RuntimeError("Plano 273: rede/token indisponível")

    monkeypatch.setattr(bling_api, "get", get)
    monkeypatch.setattr(clientes_db, "_SITUACOES_BLING_CACHE", None)
    assert clientes_db._bling_situacao_nome({"id": 778862}) == "Bling #778862"
    assert clientes_db._bling_situacao_nome({"id": 123}) == "Bling #123"
    assert chamadas == ["/situacoes/modulos"]


if __name__ == "__main__":
    # Plano 273 — execução direta compatível com o runner atual, sem depender de pytest.
    from unittest.mock import patch
    from contextlib import ExitStack

    class MonkeyPatch:
        def setattr(self, obj, name, value):
            pilha.enter_context(patch.object(obj, name, value))

    for teste in (test_fixo_sem_rede, test_customizado_e_fallback, test_falha_nao_repete):
        with ExitStack() as pilha:
            teste(MonkeyPatch())
        print(f"ok: {teste.__name__}")
    print("Plano 273: TODOS OS CHECKS PASSARAM")
