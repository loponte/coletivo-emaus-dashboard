"""test_ai_preserva.py — self-check da guarda _ai_a_gravar (Plano 152).

Roda sem framework (estilo do repo): `uv run python test_ai_preserva.py` → sem AssertionError.

O bug que este teste existe para não deixar voltar (medido em 27/07/2026): a regra
"não sobrescreva a IA boa com coisa pior" estava escrita INLINE só no caminho do
orgânico. run_loja e run_ads gravavam o bloco `ai` direto, então:
  · a chave da Anthropic sem crédito fazia o fallback factual APAGAR o diagnóstico
    real da Loja (loja.json amanheceu com _source=fallback); e
  · --emit-ai (que força no_ai=True, o caminho normal da skill `painel-atualiza`)
    gravava "ai": null em loja.json/ads.json, esvaziando as seções do painel.
"""
from __future__ import annotations
import json
import tempfile
from pathlib import Path

import collect

CLAUDE_BOM = {
    "_source": "claude:code-max",
    "_at": "2026-09-08T09:29:00-03:00",
    "por_janela": {"30d": {"diagnostico": {"maior_gap": "texto real"}, "recomendacoes": [{"acao": "x"}]}},
    "roteiros": [{"titulo": "roteiro autoral"}],
}
FALLBACK = {"_source": "fallback", "_reason": "credit balance too low",
            "por_janela": {"30d": {"diagnostico": {"maior_gap": "factual"}, "recomendacoes": []}}}


def _arquivo(tmp: Path, ai) -> Path:
    p = tmp / "secao.json"
    p.write_text(json.dumps({"status": "ok", "ai": ai}), encoding="utf-8")
    return p


def test_fallback_nao_apaga_diagnostico_real():
    """O caso que aconteceu em produção: IA indisponível agora, texto real no ar."""
    with tempfile.TemporaryDirectory() as d:
        p = _arquivo(Path(d), CLAUDE_BOM)
        got = collect._ai_a_gravar(p, dict(FALLBACK))
        assert got["por_janela"] == CLAUDE_BOM["por_janela"], got["por_janela"]
        assert got["_source"] == "claude:code-max", got["_source"]
        assert got["_diag_fallback_reason"] == "credit balance too low", got
        # O texto exibido é o antigo: a data tem que ser a dele, não a desta rodada.
        assert got["_at"] == CLAUDE_BOM["_at"], got.get("_at")


def test_no_ai_preserva_bloco_inteiro():
    """--no-ai / --emit-ai: ai=None não pode virar "ai": null no arquivo."""
    with tempfile.TemporaryDirectory() as d:
        p = _arquivo(Path(d), CLAUDE_BOM)
        got = collect._ai_a_gravar(p, None)
        assert got == CLAUDE_BOM, got
        # roteiros autorais também sobrevivem (vinham junto no bloco)
        assert got["roteiros"] == CLAUDE_BOM["roteiros"], got


def test_ia_boa_passa_intacta():
    with tempfile.TemporaryDirectory() as d:
        p = _arquivo(Path(d), FALLBACK)
        novo = {"_source": "claude:code-max", "por_janela": {"7d": {}}}
        assert collect._ai_a_gravar(p, dict(novo)) == novo


def test_sem_anterior_bom_mantem_o_fallback():
    """Sem texto real antes, o fallback factual é o melhor que temos — não inventar."""
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        assert collect._ai_a_gravar(tmp / "nao-existe.json", dict(FALLBACK)) == FALLBACK
        assert collect._ai_a_gravar(_arquivo(tmp, None), dict(FALLBACK)) == FALLBACK
        assert collect._ai_a_gravar(_arquivo(tmp, FALLBACK), dict(FALLBACK)) == FALLBACK
    # sem anterior nenhum e sem IA nesta rodada → None (o chamador grava "ai": null,
    # que é o certo: nunca houve seção)
    with tempfile.TemporaryDirectory() as d:
        assert collect._ai_a_gravar(Path(d) / "nao-existe.json", None) is None


def test_formato_antigo_diagnostico_recomendacoes():
    """Painéis gravados antes do Plano 004 não têm por_janela — o formato antigo
    (diagnostico + recomendacoes na raiz) também tem que ser preservado."""
    antigo = {"_source": "gemini:1.5", "diagnostico": {"maior_gap": "real"},
              "recomendacoes": [{"acao": "y"}]}
    with tempfile.TemporaryDirectory() as d:
        p = _arquivo(Path(d), antigo)
        got = collect._ai_a_gravar(p, {"_source": "fallback", "_reason": "529"})
        assert got["diagnostico"] == antigo["diagnostico"], got
        assert got["recomendacoes"] == antigo["recomendacoes"], got
        assert got["_source"] == "gemini:1.5", got
    # anterior QUEBRADO (diagnostico sem recomendacoes) não vale preservar
    with tempfile.TemporaryDirectory() as d:
        p = _arquivo(Path(d), {"_source": "claude:x", "diagnostico": {"a": 1}})
        got = collect._ai_a_gravar(p, {"_source": "fallback", "_reason": "529"})
        assert got["_source"] == "fallback", got


def test_json_corrompido_nao_derruba_a_coleta():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "lixo.json"
        p.write_text("{isto não é json", encoding="utf-8")
        assert collect._ai_a_gravar(p, dict(FALLBACK)) == FALLBACK
        assert collect._ai_a_gravar(p, None) is None


def test_checkout_limpo_perde_a_ia_por_isso_a_guarda_e_no_publish():
    """Documenta POR QUE a guarda vive no deploy-data.sh e não aqui.

    Num checkout limpo (CI), o arquivo não existe -> prev={} -> `--no-ai` devolve
    None e o painel publicaria "ai": null por cima do texto autoral. O collector NÃO
    tem como saber que perdeu algo: localmente não há o que comparar. Quem sabe é o
    servidor. Se um dia alguém "consertar" isto dentro do collect.py, este teste
    explica por que não é lá. (plano 170)
    """
    import collect
    from pathlib import Path
    ausente = Path("/tmp/nao-existe-170.json")
    assert not ausente.exists()
    assert collect._ai_a_gravar(ausente, None) is None


if __name__ == "__main__":
    ns = dict(globals())
    for nome, fn in ns.items():
        if nome.startswith("test_"):
            fn()
            print(f"  ok  {nome}")
    print("test_ai_preserva: TODOS OS CHECKS PASSARAM")
