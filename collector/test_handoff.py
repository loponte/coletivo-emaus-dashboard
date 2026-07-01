"""test_handoff.py — self-check do handoff IA Claude Code (Plan 027).

Roda sem framework (estilo do repo): `uv run python test_handoff.py` → sem AssertionError.
Cobre (a) os prompt-builders devolvem (str, dict, str); (b) --apply-ai injeta
_source=claude:code-max e valida o schema mínimo (resposta incompleta não grava)."""
from __future__ import annotations
import json
import tempfile
from pathlib import Path

import llm
import collect


def test_builders():
    p, s, c = llm.build_loja({})
    assert isinstance(p, str) and isinstance(s, dict) and isinstance(c, str)
    p, s, c = llm.build_organico({}, {}, {})
    assert isinstance(p, str) and isinstance(s, dict) and isinstance(c, str)
    p, s, c = llm.build_ads({})
    assert isinstance(p, str) and isinstance(s, dict) and isinstance(c, str)


def test_apply_ai(tmp: Path):
    # Redireciona os alvos para um tmpdir (não toca web/data/ real).
    dash = tmp / "dashboard.json"
    dash.write_text(json.dumps({"ai": {"_source": "fallback"}}), encoding="utf-8")
    collect._AI_TARGETS["organico"] = dash

    answers = tmp / "answers.json"
    answers.write_text(json.dumps([{
        "id": "organico",
        "ai": {"por_janela": {}, "roteiros": [], "retencao_video": {}},
    }]), encoding="utf-8")
    rc = collect.apply_ai(str(answers))
    assert rc == 0, f"apply_ai devia retornar 0, retornou {rc}"
    got = json.loads(dash.read_text(encoding="utf-8"))
    assert got["ai"]["_source"] == "claude:code-max", got["ai"].get("_source")

    # Resposta sem chave obrigatória (falta roteiros/retencao_video): NÃO grava, retorna 1.
    dash.write_text(json.dumps({"ai": {"_source": "claude:code-max"}}), encoding="utf-8")
    bad = tmp / "bad.json"
    bad.write_text(json.dumps([{"id": "organico", "ai": {"por_janela": {}}}]), encoding="utf-8")
    rc = collect.apply_ai(str(bad))
    assert rc == 1, "resposta incompleta devia abortar com rc=1"


if __name__ == "__main__":
    test_builders()
    with tempfile.TemporaryDirectory() as d:
        test_apply_ai(Path(d))
    print("ok — handoff Plan 027")
