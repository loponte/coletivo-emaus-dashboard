"""test_handoff.py — self-check do handoff IA Claude Code (Plan 027).

Roda sem framework (estilo do repo): `uv run python test_handoff.py` → sem AssertionError.
Cobre (a) os prompt-builders devolvem (str, dict, str); (b) --apply-ai injeta
_source=claude:code-max e valida o schema mínimo (resposta incompleta não grava)."""
from __future__ import annotations
import json
import tempfile
from pathlib import Path

import analyze
import llm
import collect

JANELAS = list(analyze.WINDOWS)          # 7d, 14d, 30d, 60d, 90d


def test_builders():
    p, s, c = llm.build_loja({})
    assert isinstance(p, str) and isinstance(s, dict) and isinstance(c, str)
    p, s, c = llm.build_organico({}, {}, {})
    assert isinstance(p, str) and isinstance(s, dict) and isinstance(c, str)
    p, s, c = llm.build_ads({})
    assert isinstance(p, str) and isinstance(s, dict) and isinstance(c, str)


def test_janelas_completas():
    """O bug que este teste existe para não deixar voltar: o front ganhou 14d/60d (Plano 067)
    e llm.py continuou pedindo só 7d/30d/90d, então os botões novos abriam diagnóstico vazio.
    Prompt, schema e fallback têm que falar das MESMAS janelas de analyze.WINDOWS."""
    assert JANELAS == ["7d", "14d", "30d", "60d", "90d"], JANELAS

    for nome, (prompt, schema, _) in {
        "organico": llm.build_organico({}, {}, {}),
        "loja": llm.build_loja({}),
    }.items():
        pj = schema["properties"]["por_janela"]
        assert list(pj["properties"]) == JANELAS, f"{nome}: schema {list(pj['properties'])}"
        assert sorted(pj["required"]) == sorted(JANELAS), f"{nome}: required {pj['required']}"
        for k in JANELAS:
            assert f"== Janela {k} ==" in prompt, f"{nome}: falta o bloco de dados de {k}"
            assert f"'{k}'" in prompt, f"{nome}: o texto do prompt não cita {k}"

    # Fallback (IA fora do ar) também precisa cobrir as 5 — senão o sintoma volta calado.
    fb = llm._fallback_v2({}, "teste")
    assert list(fb["por_janela"]) == JANELAS, list(fb["por_janela"])
    fb_loja = llm._loja_fallback_v2({}, "teste")
    assert list(fb_loja["por_janela"]) == JANELAS, list(fb_loja["por_janela"])


def test_periodo_ads():
    """A Meta não tem date_preset 'last_60d' (pula de last_30d para last_90d): a janela de 60
    dias tem que virar time_range explícito, terminando ONTEM como os presets dela."""
    import ads_api
    assert ads_api._periodo("last_30d") == {"date_preset": "last_30d"}
    p60 = ads_api._periodo("last_60d")
    assert "date_preset" not in p60, p60
    faixa = json.loads(p60["time_range"])
    from datetime import date, timedelta
    assert faixa["until"] == (date.today() - timedelta(days=1)).isoformat(), faixa
    assert faixa["since"] == (date.today() - timedelta(days=60)).isoformat(), faixa


def test_apply_ai(tmp: Path):
    from datetime import date
    # Redireciona os alvos para um tmpdir (não toca web/data/ real).
    dash = tmp / "dashboard.json"
    dash.write_text(json.dumps({"ai": {"_source": "fallback"}}), encoding="utf-8")
    collect._AI_TARGETS["organico"] = dash

    completo = {k: {"diagnostico": {}, "recomendacoes": []} for k in JANELAS}
    answers = tmp / "answers.json"
    answers.write_text(json.dumps([{
        "id": "organico",
        "ai": {"por_janela": completo, "roteiros": [], "retencao_video": {}},
    }]), encoding="utf-8")
    rc = collect.apply_ai(str(answers))
    assert rc == 0, f"apply_ai devia retornar 0, retornou {rc}"
    got = json.loads(dash.read_text(encoding="utf-8"))
    assert got["ai"]["_source"] == "claude:code-max", got["ai"].get("_source")
    assert list(got["ai"]["por_janela"]) == JANELAS, list(got["ai"]["por_janela"])
    # Carimbo de quando a IA escreveu (o painel mostra isso no selinho de cada seção).
    # No fuso do painel (collect.TZ), não em date.today(): o runner do Actions está em UTC
    # e entre 21h e 0h de Brasília os dois dias divergem — foi o CI vermelho de 09/09/2026 01:57Z.
    from datetime import datetime
    assert got["ai"]["_at"].startswith(datetime.now(collect.TZ).date().isoformat()), got["ai"].get("_at")

    # Resposta sem chave obrigatória (falta roteiros/retencao_video): NÃO grava, retorna 1.
    dash.write_text(json.dumps({"ai": {"_source": "claude:code-max"}}), encoding="utf-8")
    bad = tmp / "bad.json"
    bad.write_text(json.dumps([{"id": "organico", "ai": {"por_janela": completo}}]),
                   encoding="utf-8")
    rc = collect.apply_ai(str(bad))
    assert rc == 1, "resposta incompleta devia abortar com rc=1"

    # Chave presente mas janelas faltando: era o buraco que publicava painel vazio.
    parcial = {k: {"diagnostico": {}, "recomendacoes": []} for k in ("7d", "30d", "90d")}
    meio = tmp / "meio.json"
    meio.write_text(json.dumps([{
        "id": "organico",
        "ai": {"por_janela": parcial, "roteiros": [], "retencao_video": {}},
    }]), encoding="utf-8")
    rc = collect.apply_ai(str(meio))
    assert rc == 1, "resposta sem 14d/60d devia abortar com rc=1"
    got = json.loads(dash.read_text(encoding="utf-8"))
    assert got["ai"]["_source"] == "claude:code-max", "não podia ter gravado nada"


if __name__ == "__main__":
    test_builders()
    test_janelas_completas()
    test_periodo_ads()
    with tempfile.TemporaryDirectory() as d:
        test_apply_ai(Path(d))
    print("ok — handoff Plan 027 + janelas 7/14/30/60/90")
