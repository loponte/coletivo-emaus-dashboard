"""test_growth_series.py — curva de seguidores e KPI de crescimento (plano 163). SEM REDE.

Roda com: uv run test_growth_series.py
"""
from datetime import date, datetime, timedelta
import collect


def _dias(inicio: str, fim: str) -> list[str]:
    """Lista de datas ISO (inclusive) entre `inicio` e `fim`."""
    d0 = datetime.strptime(inicio, "%Y-%m-%d").date()
    d1 = datetime.strptime(fim, "%Y-%m-%d").date()
    out = []
    d = d0
    while d <= d1:
        out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def teste_sem_degrau_entre_trechos():
    """O bug original: alternar snapshot/estimativa produzia salto de ~5.000."""
    snaps = {"2026-06-17": 270388, "2026-07-04": 270986, "2026-08-03": 270781}
    ganhos = [{"date": d, "gain": 160} for d in _dias("2026-06-01", "2026-08-03")]
    gains = {g["date"]: g["gain"] for g in ganhos}
    s = collect._montar_series(snaps, gains, ganhos, 270781, date(2026, 8, 3))
    assert len(s) > 1
    for a, b in zip(s, s[1:]):
        delta = abs(b["followers"] - a["followers"])
        assert delta < 5000, f"degrau de {delta} entre {a['date']} e {b['date']}"


def teste_buraco_vira_interpolacao_nao_estimativa():
    """Dia sem coleta ENTRE duas medições tem de ser interpolado, nunca vir da API."""
    snaps = {"2026-07-01": 270000, "2026-07-05": 270400}
    # ganho bruto bem diferente do ritmo real da interpolação — se vazasse pra
    # dentro do trecho medido, os valores intermediários não baterim com a reta.
    ganhos = [{"date": d, "gain": 500} for d in _dias("2026-06-01", "2026-07-05")]
    gains = {g["date"]: g["gain"] for g in ganhos}
    s = collect._montar_series(snaps, gains, ganhos, 270400, date(2026, 7, 5))
    entre = [p for p in s if "2026-07-01" < p["date"] < "2026-07-05"]
    assert len(entre) == 3, entre
    assert all(p["source"] == "interpolado" for p in entre), entre
    by_date = {p["date"]: p["followers"] for p in entre}
    # linear: 270000 -> 270400 em 4 dias = +100/dia (não +500, que seria o bruto)
    assert by_date["2026-07-02"] == 270100, by_date
    assert by_date["2026-07-03"] == 270200, by_date
    assert by_date["2026-07-04"] == 270300, by_date


def teste_liquido_pode_ser_negativo():
    """Conta que perdeu seguidor tem de REPORTAR perda, não +bruto."""
    snaps = {"2026-07-04": 270986, "2026-08-03": 270781}
    var, pct, base = collect._liquido_medido(snaps, 30)
    assert var == -205, var
    assert pct < 0, pct


def teste_sem_medicao_suficiente_devolve_none():
    assert collect._liquido_medido({"2026-08-03": 270781}, 30) == (None, None, None)


def teste_bruto_e_liquido_sao_campos_diferentes():
    """A regressão que este plano existe para impedir: bruto virar líquido (ou vice-versa).
    Mesma janela medida em 03/08/2026 (registrada no plano): líquido -205, bruto +4.805 —
    sinais opostos na MESMA janela, então não podem compartilhar um único campo."""
    snaps = {"2026-07-04": 270986, "2026-08-03": 270781}
    liquido, pct, base = collect._liquido_medido(snaps, 30)
    bruto = sum(g["gain"] for g in [{"date": d, "gain": 160} for d in _dias("2026-07-05", "2026-08-03")])
    assert liquido == -205, liquido
    assert bruto == 4800, bruto   # 30 dias * 160
    assert liquido < 0 < bruto, "bruto positivo e líquido negativo: são perguntas diferentes"


def teste_uma_entrada_por_janela_de_analyze():
    """A janela de 7 dias existe e mede 7 dias exatos — o pedido do operador no plano 167.
    NÃO guarda o laço do collect.py (ele refaz o laço aqui dentro); quem faz isso é
    teste_payload_tem_uma_janela_por_analyze_windows, abaixo."""
    import analyze
    snaps = {"2026-07-04": 270986, "2026-07-27": 271172, "2026-08-03": 270781}
    por = {}
    for chave, dias in analyze.WINDOWS.items():
        var, pct, jan = collect._liquido_medido(snaps, dias)
        por[chave] = {"liquido": var, "taxa_mensal_pct": pct, "janela": jan}
    assert set(por) == set(analyze.WINDOWS), set(por)
    assert "7d" in por, por.keys()
    # 27/07 -> 03/08 = 7 dias exatos, -391
    assert por["7d"]["liquido"] == -391, por["7d"]
    assert por["7d"]["janela"]["dias"] == 7, por["7d"]


def teste_semana_e_mes_podem_discordar():
    """O motivo de existir o seletor: a semana pode ser MUITO pior que o mês, e com
    um só número o operador não vê. Medido em 04/08/2026: -391 em 7d, -205 em 30d."""
    snaps = {"2026-07-04": 270986, "2026-07-27": 271172, "2026-08-03": 270781}
    sete, _, _ = collect._liquido_medido(snaps, 7)
    trinta, _, _ = collect._liquido_medido(snaps, 30)
    assert sete == -391 and trinta == -205, (sete, trinta)
    assert sete < trinta, "a semana tem de poder ser pior que o mês"


def teste_payload_tem_uma_janela_por_analyze_windows():
    """Guarda o CAMINHO REAL: build_growth_series tem de emitir uma entrada por janela de
    analyze.WINDOWS. O teste acima refazia o laço dentro do próprio teste, então uma lista
    escrita à mão no collect.py passava despercebida — que é exatamente o bug pelo qual
    14d e 60d sumiram do painel sem ninguém notar.
    Sem rede: troca ig_api.follower_count_series por uma fixture e devolve no finally."""
    import analyze
    real = collect.ig_api.follower_count_series
    collect.ig_api.follower_count_series = lambda dias=90: [
        {"date": d, "gain": 160} for d in _dias("2026-05-20", "2026-08-03")
    ]
    try:
        g = collect.build_growth_series(270781)
    finally:
        collect.ig_api.follower_count_series = real

    assert set(g["liquido_por_janela"]) == set(analyze.WINDOWS), sorted(g["liquido_por_janela"])
    assert set(g["novos_brutos_por_janela"]) == set(analyze.WINDOWS), sorted(g["novos_brutos_por_janela"])
    for chave in analyze.WINDOWS:
        campos = set(g["liquido_por_janela"][chave])
        assert campos == {"liquido", "taxa_mensal_pct", "janela"}, (chave, campos)
    # os campos soltos de 30d continuam batendo com a entrada de 30d (compatibilidade
    # com dashboard.json antigo: código e dado sobem por canais de deploy diferentes)
    assert g["liquido_30d"] == g["liquido_por_janela"]["30d"]["liquido"]
    assert g["novos_brutos_7d"] == g["novos_brutos_por_janela"]["7d"]


if __name__ == "__main__":
    for nome, fn in sorted(globals().items()):
        if nome.startswith("teste_"):
            fn()
            print("ok", nome)
    print("todos passaram")
