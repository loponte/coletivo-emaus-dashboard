"""Guarda do plano 178: no collector, falha de rede não pode virar lista vazia nem
número zero. A coleta roda sozinha no Actions às 06:13 e publica em produção sem
ninguém olhar; a guarda do deploy-data.sh confere só o bloco `ai`, nunca os números.
Se este teste ficar vermelho, voltou a ser possível publicar receita R$ 0 com
status ok por causa de um hiccup de rede."""
from __future__ import annotations
import json
from datetime import datetime, timedelta
from unittest import mock

import requests

import loja_api
import ads_api

# Data RELATIVA: com "2026-08-01" fixo, em 31/08/2026 o corte de 30 dias caiu em cima do
# fixture, recent_orders parou antes da 2ª página e o teste ficou vermelho sem regressão.
RECENTE = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%S")


def test_request_todas_tentativas_falham_levanta_nomeado():
    """Antes: `resp` nunca era atribuída dentro do loop e o `return resp` final
    levantava UnboundLocalError — erro que parece bug de código e é rede."""
    with mock.patch.object(loja_api.requests, "get", side_effect=requests.RequestException("sem rede")), \
         mock.patch.object(loja_api.time, "sleep"):
        try:
            loja_api._request("pedido/", {}, {"headers": {}, "params": {}}, retries=3)
        except loja_api.LojaRedeIndisponivel:
            pass
        else:
            raise AssertionError("deveria levantar LojaRedeIndisponivel, não devolver silenciosamente")


def test_recent_orders_1a_pagina_falha_levanta():
    """Antes: `(data or {}).get(...)` transformava None em {}, e o `break` publicava
    receita R$ 0 com status ok."""
    with mock.patch.object(loja_api, "_get_json", return_value=None):
        try:
            out = loja_api.recent_orders(days=30)
        except loja_api.LojaRedeIndisponivel:
            pass
        else:
            raise AssertionError(f"1ª página falhou e devolveu {out!r} em silêncio")


def test_recent_orders_2a_pagina_falha_levanta_nao_devolve_parcial():
    """1ª página cheia (50 pedidos) + 2ª falha: antes viraria fim-de-lista e
    publicaria os 50 pedidos como se fosse a lista completa."""
    chamada = {"n": 0}

    def fake(path, params=None, **kw):
        chamada["n"] += 1
        if chamada["n"] == 1:
            return {"objects": [{"numero": i, "data_criacao": RECENTE,
                                  "situacao": {}} for i in range(50)]}
        return None   # 2ª página falha

    with mock.patch.object(loja_api, "_get_json", side_effect=fake):
        try:
            out = loja_api.recent_orders(days=30)
        except loja_api.LojaRedeIndisponivel:
            pass
        else:
            raise AssertionError(f"2ª página falhou e devolveu {len(out)} pedidos parciais em silêncio")


def test_recent_orders_pagina_vazia_de_verdade_nao_levanta():
    """Fim de lista LEGÍTIMO (objects=[]) continua sendo fim-de-lista, sem erro —
    é o caso que distingue None (falha) de {} vazio real."""
    with mock.patch.object(loja_api, "_get_json", return_value={"objects": []}):
        out = loja_api.recent_orders(days=30)
    assert out == [], out


def test_insights_2a_pagina_falha_levanta_runtimeerror():
    """A paginação de insights truncava em silêncio (except Exception: break) e o
    ads.json publicava campanha/criativo faltando com status ok. Decisão do plano
    178: levanta RuntimeError (mesma convenção que _insights já usa na 1ª página),
    que os dois call sites (bloco 'Essenciais' e _safe()) já sabem tratar."""
    primeira = {"data": [{"spend": "1"}], "paging": {"next": "https://x/pagina2"}}
    with mock.patch.object(ads_api, "_get", return_value=primeira), \
         mock.patch.object(ads_api.requests, "get", side_effect=requests.RequestException("sem rede")):
        try:
            ads_api._insights({"level": "account"})
        except RuntimeError:
            pass
        else:
            raise AssertionError("2ª página de insights falhou e não levantou — truncamento silencioso")


def test_collect_ponte_sem_dashboard_json_nao_derruba():
    """`dash` tem que existir mesmo quando DASHBOARD_JSON não existe — antes nem o
    `if` nem o `except` rodavam e o `dash.get(...)` mais abaixo (dentro do bloco de
    IA) levantava UnboundLocalError, jogando fora as 5 janelas da Meta já buscadas.
    Chama run_ads() de verdade (tolerante: sem ANTHROPIC key no ambiente de teste,
    generate_ads cai no fallback factual, sem rede)."""
    import tempfile
    from pathlib import Path
    import collect
    import ads_api
    import ads_analyze

    raw_ok = {"status": "ok", "raw_overview": {}, "raw_campaigns": [], "campaign_status": {},
              "raw_trend": [], "raw_age": [], "raw_gender": [], "raw_placement": [],
              "raw_ads": [], "thumb_by_ad_id": {}, "period": "período de teste"}
    corpo = {"overview": {}, "by_campaign": [], "by_ad": [], "by_age": [], "by_gender": [],
             "by_placement": [], "trend": [], "period": "período de teste"}

    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        with mock.patch.dict("os.environ", {"ADS_ACCESS_TOKEN": "x", "ADS_ACCOUNT_ID": "act_1"}), \
             mock.patch.object(collect, "DASHBOARD_JSON", tmp / "nao-existe-dashboard.json"), \
             mock.patch.object(collect, "ADS_JSON", tmp / "ads.json"), \
             mock.patch.object(collect, "LOJA_JSON", tmp / "nao-existe-loja.json"), \
             mock.patch.object(ads_api, "collect_all", return_value=raw_ok), \
             mock.patch.object(ads_analyze, "analyze", side_effect=lambda raw: dict(corpo)):
            collect.run_ads(no_ai=False)   # não deve levantar UnboundLocalError
            out = json.loads((tmp / "ads.json").read_text(encoding="utf-8"))
    assert out["status"] == "ok", out


if __name__ == "__main__":
    ns = dict(globals())
    for nome, fn in ns.items():
        if nome.startswith("test_"):
            fn()
            print(f"  ok  {nome}")
    print("test_rede_nao_vira_zero: TODOS OS CHECKS PASSARAM")
