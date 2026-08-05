"""Retry do collector: erro nomeado em vez de UnboundLocalError, e teto de backoff (Plano 138).

Sem este bloco __main__ o arquivo saía com código 0 SEM executar asserção nenhuma:
o CI roda `uv run <arquivo>`, que só executa o topo do módulo. Ficou assim por
4 dos 15 testes da suíte, e o job reportava "15/15 passaram" (plano 177).
"""
from unittest import mock
import requests
import ads_api


def test_todas_tentativas_de_rede_falham_devolve_erro_nomeado():
    with mock.patch.object(ads_api.requests, "get", side_effect=requests.RequestException("sem rede")), \
         mock.patch.object(ads_api.time, "sleep"):
        r = ads_api._get("qualquer", {}, retries=3)
    assert "error" in r
    assert "rede indisponível" in r["error"]["message"]


def test_backoff_tem_teto():
    """Sem teto, 4 tentativas somam 5+10+20 = 35s; com muitas, explode. O teto de 60
    é o que impediu o run de 5h31 de 18/07."""
    esperas = []
    with mock.patch.object(ads_api.requests, "get", side_effect=requests.RequestException("x")), \
         mock.patch.object(ads_api.time, "sleep", side_effect=esperas.append):
        ads_api._get("qualquer", {}, retries=10)
    assert max(esperas) <= 60, f"backoff passou do teto: {esperas}"


if __name__ == "__main__":
    test_todas_tentativas_de_rede_falham_devolve_erro_nomeado()
    test_backoff_tem_teto()
    print("OK test_retry")
