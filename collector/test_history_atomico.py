"""test_history_atomico.py — self-check da escrita atômica de _upsert_daily (Plano 179).

Roda sem framework (estilo do repo): `uv run test_history_atomico.py` → sem AssertionError.

`data/history/*.jsonl` é o único dado do repositório que não dá para recoletar — a API
do Instagram não devolve retroativo, e o git é a única cópia fora do disco. O
`_upsert_daily` reescrevia com `open("w")`, que TRUNCA antes de escrever: uma
interrupção no meio (queda do runner efêmero, disco cheio, Ctrl-C) deixava o histórico
pela metade. Agora escreve num `.tmp` no mesmo diretório e troca com `os.replace`
(atômico). E `_read_jsonl` parava de descartar linha ilegível em silêncio — ela
preserva o texto cru em vez de apagar em definitivo no próximo upsert.

Usa tempfile — NUNCA toca em data/history/ real.
"""
from __future__ import annotations
import json
import tempfile
from pathlib import Path

import collect


def test_upsert_arquivo_novo():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "h.jsonl"
        collect._upsert_daily(p, {"date": "2026-08-01", "v": 1})
        linhas = p.read_text(encoding="utf-8").splitlines()
        assert len(linhas) == 1, linhas
        assert json.loads(linhas[0]) == {"date": "2026-08-01", "v": 1}


def test_upsert_mesma_data_substitui():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "h.jsonl"
        collect._upsert_daily(p, {"date": "2026-08-01", "v": 1})
        collect._upsert_daily(p, {"date": "2026-08-01", "v": 2})
        registros = collect._read_jsonl(p)
        assert len(registros) == 1, registros
        assert registros[0]["v"] == 2, registros


def test_upsert_data_diferente_acumula_ordenado():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "h.jsonl"
        collect._upsert_daily(p, {"date": "2026-08-02", "v": "b"})
        collect._upsert_daily(p, {"date": "2026-08-01", "v": "a"})
        registros = collect._read_jsonl(p)
        assert [r["date"] for r in registros] == ["2026-08-01", "2026-08-02"], registros


def test_linha_corrompida_sobrevive_ao_upsert():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "h.jsonl"
        # linha ilegível escrita à mão, como sobraria de uma interrupção externa
        p.write_text('{"date":"2026-01-01"\n', encoding="utf-8")
        collect._upsert_daily(p, {"date": "2026-08-01", "v": 1})
        texto = p.read_text(encoding="utf-8")
        assert '{"date":"2026-01-01"' in texto, texto
        assert '"2026-08-01"' in texto, texto
        linhas = [l for l in texto.splitlines() if l.strip()]
        assert len(linhas) == 2, linhas


def test_sem_tmp_residual_apos_sucesso():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "h.jsonl"
        collect._upsert_daily(p, {"date": "2026-08-01", "v": 1})
        residuais = list(Path(d).glob("*.tmp"))
        assert residuais == [], residuais


if __name__ == "__main__":
    ns = dict(globals())
    for nome, fn in ns.items():
        if nome.startswith("test_"):
            fn()
            print(f"  ok  {nome}")
    print("test_history_atomico: TODOS OS CHECKS PASSARAM")
