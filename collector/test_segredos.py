"""Teste do mascarador de credencial (Plano 136).

Sem este bloco __main__ o arquivo saía com código 0 SEM executar asserção nenhuma:
o CI roda `uv run <arquivo>`, que só executa o topo do módulo. Ficou assim por
4 dos 15 testes da suíte, e o job reportava "15/15 passaram" (plano 177).
"""
from segredos import mascarar


def test_mascara_query_string():
    assert mascarar("https://g.com/x?access_token=SEGREDO&f=1") == \
        "https://g.com/x?access_token=***&f=1"


def test_mascara_multiplas_credenciais():
    assert mascarar("chave_api=A&chave_aplicacao=B") == "chave_api=***&chave_aplicacao=***"


def test_mascara_bearer():
    assert mascarar("Authorization: Bearer abc.def") == "Authorization: Bearer ***"


def test_nao_mexe_no_resto():
    msg = "HTTPSConnectionPool(host='graph.facebook.com', port=443): Max retries"
    assert mascarar(msg) == msg


def test_aceita_excecao_como_entrada():
    exc = ValueError("falhou em https://x/y?access_token=abc")
    assert "abc" not in mascarar(exc)


if __name__ == "__main__":
    test_mascara_query_string()
    test_mascara_multiplas_credenciais()
    test_mascara_bearer()
    test_nao_mexe_no_resto()
    test_aceita_excecao_como_entrada()
    print("OK test_segredos")
