"""Prova que uma coleta degradada NÃO apaga uma medição boa do mesmo dia (plano 191).

Não recria a lógica de fusão: chama collect._upsert_daily de verdade, apontando
collect.HISTORY para um tmpdir. Se este teste passar com _funde_registro removida,
ele não está testando nada — ver a mutação descrita no fim do arquivo.
"""
from __future__ import annotations
import json
import tempfile
from pathlib import Path
from unittest import mock

import collect


def _ultimo_registro(path: Path) -> dict:
    registros = collect._read_jsonl(path)
    assert len(registros) == 1, registros
    return registros[0]


def test_completo_depois_degradado_mantem_as_4_chaves():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "account_reach.jsonl"
        collect._upsert_daily(p, {"date": "2026-08-01", "day": 100, "week": 700,
                                   "days_28": 2800, "views_day": 500})
        collect._upsert_daily(p, {"date": "2026-08-01", "day": None, "week": None,
                                   "days_28": None, "views_day": 480})
        reg = _ultimo_registro(p)
        assert reg["day"] == 100, reg
        assert reg["week"] == 700, reg
        assert reg["days_28"] == 2800, reg
        assert reg["views_day"] == 480, reg   # o novo não-nulo venceu


def test_degradado_depois_completo_traz_os_valores_do_completo():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "account_reach.jsonl"
        collect._upsert_daily(p, {"date": "2026-08-01", "day": 100, "views_day": 500})
        collect._upsert_daily(p, {"date": "2026-08-01", "day": 110, "week": 770,
                                   "days_28": 3000, "views_day": 520})
        reg = _ultimo_registro(p)
        assert reg["day"] == 110, reg
        assert reg["week"] == 770, reg
        assert reg["days_28"] == 3000, reg
        assert reg["views_day"] == 520, reg


def test_valor_novo_nao_nulo_vence_o_antigo():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "h.jsonl"
        collect._upsert_daily(p, {"date": "2026-08-01", "day": 100})
        collect._upsert_daily(p, {"date": "2026-08-01", "day": 200})
        reg = _ultimo_registro(p)
        assert reg["day"] == 200, reg


def test_chave_none_no_novo_preserva_a_do_anterior():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "h.jsonl"
        collect._upsert_daily(p, {"date": "2026-08-01", "day": 100, "week": 700})
        collect._upsert_daily(p, {"date": "2026-08-01", "day": None, "week": 700})
        reg = _ultimo_registro(p)
        assert reg["day"] == 100, reg   # None não apagou


def test_datas_diferentes_continuam_duas_linhas():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "h.jsonl"
        collect._upsert_daily(p, {"date": "2026-08-01", "day": 100})
        collect._upsert_daily(p, {"date": "2026-08-02", "day": 200})
        registros = collect._read_jsonl(p)
        assert len(registros) == 2, registros
        assert {r["date"] for r in registros} == {"2026-08-01", "2026-08-02"}, registros
        # nenhuma fusão entre datas diferentes
        por_data = {r["date"]: r for r in registros}
        assert por_data["2026-08-01"]["day"] == 100, registros
        assert por_data["2026-08-02"]["day"] == 200, registros


def test_incompleto_presente_quando_falta_chave():
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        with mock.patch.object(collect, "HISTORY", tmp), \
             mock.patch.object(collect.ig_api, "account_reach",
                                return_value={"day": 100, "views_day": 500}):
            collect.snapshot_account_reach()
        reg = _ultimo_registro(tmp / "account_reach.jsonl")
        assert reg.get("_incompleto") == ["days_28", "week"], reg


def test_incompleto_ausente_quando_tudo_veio():
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        with mock.patch.object(collect, "HISTORY", tmp), \
             mock.patch.object(collect.ig_api, "account_reach",
                                return_value={"day": 100, "week": 700,
                                               "days_28": 2800, "views_day": 500}):
            collect.snapshot_account_reach()
        reg = _ultimo_registro(tmp / "account_reach.jsonl")
        assert "_incompleto" not in reg, reg


if __name__ == "__main__":
    ns = dict(globals())
    for nome, fn in ns.items():
        if nome.startswith("test_"):
            fn()
            print(f"  ok  {nome}")
    print("test_snapshot_degradado: TODOS OS CHECKS PASSARAM")

# PROVA POR MUTAÇÃO (à mão, fora do CI):
#   em collect.py, troque o corpo de _funde_registro por `return novo`.
#   O caso "grava completo, depois degradado" TEM de falhar.
# Se ficar verde, o teste está afirmando o que ele mesmo calculou, não o que o código faz.
