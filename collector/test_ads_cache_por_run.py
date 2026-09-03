"""test_ads_cache_por_run.py — cache de processo do ads_api (Plano 243). SEM REDE.

Roda com: uv run test_ads_cache_por_run.py

O que corrige: collect.py chama ads_api.collect_all() 5× no mesmo run (7/14/30/60/90d),
e duas leituras lá dentro NÃO recebem `periodo` — status de campanha e mapa de
thumbnails são idênticos nas cinco janelas. A de criativos ainda pagina até 60 páginas
(Plano 261),
então era a repetição mais cara. Passaram a ser buscadas uma vez por processo.

A parte que merece teste não é o cache em si, é a REGRA DE FALHA: cachear um resultado
vazio transformaria uma indisponibilidade momentânea da API em cinco janelas sem dado.
Só sucesso entra no cache.
"""
import ads_analyze
import ads_api


def _zera():
    ads_api._POR_RUN.clear()


def teste_status_campanhas_busca_uma_vez_so():
    _zera()
    chamadas = []
    real = ads_api._get
    ads_api._get = lambda path, params=None: (
        chamadas.append(path),
        {"data": [{"id": "1", "effective_status": "ACTIVE"}]},
    )[1]
    try:
        a = ads_api._status_campanhas()
        b = ads_api._status_campanhas()
        c = ads_api._status_campanhas()
    finally:
        ads_api._get = real
    assert a == b == c == {"1": "ACTIVE"}, (a, b, c)
    assert len(chamadas) == 1, f"esperava 1 requisição para 3 janelas, fez {len(chamadas)}"


def teste_falha_NAO_entra_no_cache():
    """O caso que justifica o teste: API fora do ar na 1ª janela não pode condenar as
    outras quatro. Resultado vazio tem de ser re-tentado, como era antes do cache."""
    _zera()
    chamadas = []
    real = ads_api._get

    def _get_falso(path, params=None):
        chamadas.append(path)
        # falha nas duas primeiras, responde na terceira
        if len(chamadas) < 3:
            return {"data": []}
        return {"data": [{"id": "9", "effective_status": "PAUSED"}]}

    ads_api._get = _get_falso
    try:
        assert ads_api._status_campanhas() == {}, "1ª deveria vir vazia"
        assert ads_api._status_campanhas() == {}, "2ª deveria vir vazia"
        terceira = ads_api._status_campanhas()
    finally:
        ads_api._get = real
    assert terceira == {"9": "PAUSED"}, terceira
    assert len(chamadas) == 3, f"vazio foi cacheado indevidamente: {len(chamadas)} chamadas"


def teste_sucesso_depois_de_falha_fica_cacheado():
    _zera()
    chamadas = []
    real = ads_api._get
    ads_api._get = lambda path, params=None: (
        chamadas.append(path),
        {"data": [] if len(chamadas) == 1 else [{"id": "7", "effective_status": "ACTIVE"}]},
    )[1]
    try:
        ads_api._status_campanhas()          # vazio, não cacheia
        ads_api._status_campanhas()          # sucesso, cacheia
        ads_api._status_campanhas()          # deve vir do cache
    finally:
        ads_api._get = real
    assert len(chamadas) == 2, f"esperava 2 requisições, fez {len(chamadas)}"


def teste_creatives_tambem_busca_uma_vez():
    _zera()
    n = []
    real = ads_api._creatives
    ads_api._creatives = lambda: (n.append(1), {"ad1": "http://x/y.jpg"})[1]
    try:
        a = ads_api._creatives_por_run()
        b = ads_api._creatives_por_run()
    finally:
        ads_api._creatives = real
    assert a == b == {"ad1": "http://x/y.jpg"}, (a, b)
    assert len(n) == 1, f"esperava 1 busca de criativos, fez {len(n)}"


# Plano 261: a consulta de criativos reduz o lote só para a reclamação específica da Meta.
def teste_criativos_reduz_limite_quando_meta_reclama():
    _zera()
    limites = []
    real = ads_api._get

    def _get_falso(path, params=None):
        limites.append(params["limit"])
        if params["limit"] > 20:
            return {"error": {"message": "Please reduce the amount of data you're asking for, then retry your request"}}
        return {"data": [{"id": "1", "creative": {"thumbnail_url": "t1"}}]}

    ads_api._get = _get_falso
    try:
        resultado = ads_api._creatives()
    finally:
        ads_api._get = real
    assert resultado == {"1": "t1"}, resultado
    assert limites == [50, 20], limites


def teste_criativos_outro_erro_nao_insiste():
    _zera()
    chamadas = []
    real = ads_api._get

    def _get_falso(path, params=None):
        chamadas.append(params["limit"])
        return {"error": {"message": "Invalid OAuth"}}

    ads_api._get = _get_falso
    try:
        resultado = ads_api._creatives()
    finally:
        ads_api._get = real
    assert resultado == {}, resultado
    assert chamadas == [50], chamadas


# Plano 261: cobre o limiar de saturação alinhado ao âmbar exibido no front.
def teste_saturado_a_partir_de_2_5():
    base = {"spend": "10", "impressions": "1000"}
    assert ads_analyze._ad({**base, "frequency": "2.6"}, None, 7.0)["saturado"] is True
    assert ads_analyze._ad({**base, "frequency": "2.4"}, None, 7.0)["saturado"] is False
    acima = {**base, "frequency": "2.6", "purchase_roas": [{"value": "7.1"}]}
    assert ads_analyze._ad(acima, None, 7.0)["saturado"] is False


# PROVA POR MUTAÇÃO (à mão, fora do CI) — feita em 18/08, e o resultado surpreendeu:
#
# A proteção contra cachear vazio é DUPLA, e derrubar só uma das metades NÃO quebra nada:
#   · escrita:  `if out:` impede o vazio de entrar no dicionário;
#   · leitura:  `_POR_RUN.get(...)` é falsy para `{}`, então nem um vazio já gravado seria
#               reaproveitado.
# Mutar `if out:` -> `if True:` sozinho deixa o teste VERDE (a leitura ainda protege), e
# mutar só a leitura -> `"chave" in _POR_RUN` também. Isso não é teste fraco, é defesa em
# profundidade — mas quem for validar precisa saber, ou vai concluir errado que o teste
# não morde.
#
# A mutação que REALMENTE prova: derrube AS DUAS juntas. Aí
# "falha_NAO_entra_no_cache" quebra com AssertionError, como deve.


if __name__ == "__main__":
    for nome, fn in sorted(globals().items()):
        if nome.startswith("teste_"):
            fn()
            print("ok", nome)
    print("todos passaram")
