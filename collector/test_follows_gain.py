"""test_follows_gain.py — histórico acumulado de novos follows/dia (Plano 241). SEM REDE.

Roda com: uv run test_follows_gain.py

O defeito: a Meta retém `follower_count` diário por só ~30 dias
(`ig_api.follower_count_series` pára no primeiro bloco vazio), e a série NÃO era gravada
em lugar nenhum. Toda coleta recomeçava do mês corrente, então:
  · o gráfico "Evolução de seguidores" só tinha barra azul no último mês, enquanto a
    linha verde (que vem de followers.jsonl, esse SIM persistido) cobria 62 dias;
  · o KPI "Novos follows (30d)" vivia em "—", porque a série começava UM DIA depois do
    corte de 30 dias e `_bruto_na_janela` se recusa (com razão) a inventar número para
    janela incompleta.

`_persistir_gains` é o mesmo remédio que followers.jsonl já aplicava à curva de
seguidores: grava o que a API entregou hoje e devolve a UNIÃO acumulada.
"""
import json
import tempfile
from pathlib import Path

import collect


def _isolar_history():
    """Aponta collect.HISTORY para um diretório descartável (nunca o data/history real)."""
    collect.HISTORY = Path(tempfile.mkdtemp())
    return collect.HISTORY


def teste_primeira_coleta_grava_o_que_a_api_deu():
    _isolar_history()
    r = collect._persistir_gains([
        {"date": "2026-08-01", "gain": 10},
        {"date": "2026-08-02", "gain": 20},
    ])
    assert [x["date"] for x in r] == ["2026-08-01", "2026-08-02"], r


def teste_dia_que_a_api_esqueceu_sobrevive():
    """O CASO QUE ESTE PLANO EXISTE PARA CONSERTAR.

    Na 2ª coleta a Meta já não devolve 08-01 (caiu da retenção de ~30 dias). Sem
    persistência, esse dia sumia do painel para sempre — era assim que a série nunca
    passava de 30 dias, por mais tempo que o collector rodasse.
    """
    _isolar_history()
    collect._persistir_gains([
        {"date": "2026-08-01", "gain": 10},
        {"date": "2026-08-02", "gain": 20},
    ])
    r = collect._persistir_gains([                     # a API "esqueceu" 08-01
        {"date": "2026-08-02", "gain": 20},
        {"date": "2026-08-03", "gain": 30},
    ])
    datas = [x["date"] for x in r]
    assert datas == ["2026-08-01", "2026-08-02", "2026-08-03"], f"perdeu dia antigo: {datas}"


def teste_api_vence_no_dia_corrente_e_passado_fica_intacto():
    """O dia de hoje ainda está sendo contado e a Meta revisa o número até virar a
    noite — o valor novo tem de sobrescrever. Dias passados não mudam, então
    reescrevê-los é inofensivo; o que não pode é o arquivo velho vencer o dado fresco."""
    _isolar_history()
    collect._persistir_gains([{"date": "2026-08-01", "gain": 10},
                              {"date": "2026-08-04", "gain": 40}])
    r = collect._persistir_gains([{"date": "2026-08-04", "gain": 99}])
    v = {x["date"]: x["gain"] for x in r}
    assert v["2026-08-04"] == 99, f"API não venceu no dia corrente: {v}"
    assert v["2026-08-01"] == 10, f"passado foi alterado: {v}"


def teste_arquivo_fica_ordenado_e_sem_duplicata():
    h = _isolar_history()
    collect._persistir_gains([{"date": "2026-08-03", "gain": 30}])
    collect._persistir_gains([{"date": "2026-08-01", "gain": 10}])
    collect._persistir_gains([{"date": "2026-08-02", "gain": 20},
                              {"date": "2026-08-01", "gain": 11}])   # repetido de propósito
    linhas = (h / "follows_gain.jsonl").read_text(encoding="utf-8").strip().split("\n")
    datas = [json.loads(l)["date"] for l in linhas]
    assert datas == ["2026-08-01", "2026-08-02", "2026-08-03"], datas
    assert len(datas) == len(set(datas)), f"duplicou dia: {datas}"


def teste_serie_acumulada_destrava_a_janela_de_30_dias():
    """Fecha o laço com o KPI: com histórico acumulado, `_bruto_na_janela(…, 30)` passa
    a devolver número em vez de None — que é o "—" que o operador via na tela."""
    from datetime import datetime, timedelta
    _isolar_history()
    hoje = datetime.now(collect.TZ).date()
    # A API só alcança os últimos 10 dias, mas o histórico já guardou 40.
    antigos = [{"date": (hoje - timedelta(days=d)).isoformat(), "gain": 5} for d in range(11, 41)]
    recentes = [{"date": (hoje - timedelta(days=d)).isoformat(), "gain": 5} for d in range(0, 11)]
    collect._persistir_gains(antigos)
    serie = collect._persistir_gains(recentes)
    assert collect._bruto_na_janela(serie, 30) is not None, \
        "com histórico acumulado a janela de 30d não pode mais cair em None"


# PROVA POR MUTAÇÃO (à mão, fora do CI):
#   troque o corpo de _persistir_gains por `return api_gains` (o comportamento antigo,
#   sem persistir). "dia_que_a_api_esqueceu_sobrevive" e "serie_acumulada_destrava"
#   TÊM de falhar. Se ficarem verdes, o teste não morde.


if __name__ == "__main__":
    for nome, fn in sorted(globals().items()):
        if nome.startswith("teste_"):
            fn()
            print("ok", nome)
    print("todos passaram")
