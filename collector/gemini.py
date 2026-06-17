"""
gemini.py — Gera as seções analíticas (7 Diagnóstico, 8 Recomendações, 9 Roteiros)
via Gemini (gemini-2.5-flash), ancorando 100% nos números já calculados.
Reutiliza a GEMINI_API_KEY de Site/_tools/.env. Em qualquer falha, devolve um
fallback factual (sem inventar) para o dashboard nunca ficar vazio.
"""
from __future__ import annotations
import json
import os
from pathlib import Path

import requests
from dotenv import load_dotenv

_HERE = Path(__file__).resolve()
_EMAUS = _HERE.parents[3]  # .../Documents/Emaús
for _cand in (
    _EMAUS / "Site" / "_tools" / ".env",
    _HERE.parents[2] / "claude-instagram" / ".env",
):
    if _cand.exists():
        load_dotenv(_cand)

_KEY = os.getenv("GEMINI_API_KEY")
_MODEL = os.getenv("GEMINI_TEXT_MODEL", "gemini-2.5-flash")
_URL = f"https://generativelanguage.googleapis.com/v1beta/models/{_MODEL}:generateContent"

_SCHEMA = {
    "type": "object",
    "properties": {
        "diagnostico": {
            "type": "object",
            "properties": {
                "funcionando": {"type": "array", "items": {"type": "string"}},
                "travando": {"type": "array", "items": {"type": "string"}},
                "maior_gap": {"type": "string"},
            },
            "required": ["funcionando", "travando", "maior_gap"],
        },
        "recomendacoes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "acao": {"type": "string"},
                    "justificativa": {"type": "string"},
                    "impacto": {"type": "string", "enum": ["alto", "médio", "baixo"]},
                },
                "required": ["acao", "justificativa", "impacto"],
            },
        },
        "roteiros": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "baseado_em": {"type": "string"},
                    "por_que_esse_padrao": {"type": "string"},
                    "titulo": {"type": "string"},
                    "gancho": {"type": "string"},
                    "desenvolvimento": {"type": "array", "items": {"type": "string"}},
                    "cta": {"type": "string"},
                },
                "required": ["baseado_em", "por_que_esse_padrao", "titulo",
                             "gancho", "desenvolvimento", "cta"],
            },
        },
    },
    "required": ["diagnostico", "recomendacoes", "roteiros"],
}

_SYSTEM = (
    "Você é analista de social media do Coletivo Emaús (marca streetwear/lifestyle "
    "popular, tom de quebrada, carregado de amor). Analise SOMENTE com base nos "
    "dados fornecidos. Onde faltar dado, diga que falta — nunca invente número. "
    "Os roteiros devem replicar a LÓGICA e o FORMATO do vídeo de referência "
    "(estrutura, gancho, desenvolvimento, CTA), com tema ORIGINAL — não copie o "
    "conteúdo. Escreva em português do Brasil, objetivo e acionável."
)


def _payload(analysis_30d: dict, profile: dict, demographics: dict) -> str:
    """Monta o contexto factual enviado ao modelo (janela de 30 dias)."""
    w = analysis_30d
    top_reels = [
        {
            "data": r["date_label"], "reach": r["reach"], "views": r["views"],
            "engajamento": r["engagement"], "saves": r["saved"], "shares": r["shares"],
            "tempo_medio_ms": r.get("avg_watch_time"),
            "legenda": r["caption"], "hipotese": r["hypothesis"],
        }
        for r in w.get("top_reels", [])
    ]
    ctx = {
        "perfil": {
            "seguidores": profile.get("followers_count"),
            "posts_totais": profile.get("media_count"),
        },
        "janela": "30 dias",
        "visao_geral": w.get("overview"),
        "por_formato": w.get("by_format"),
        "melhor_formato": w.get("best_format"),
        "melhor_horario": w.get("best_time"),
        "top_por_engajamento": [
            {"data": t["date_label"], "formato": t["format"], "reach": t["reach"],
             "engajamento": t["engagement"], "legenda": t["caption"]}
            for t in w.get("top_engagement", [])
        ],
        "baixo_desempenho": w.get("low_performers", {}).get("patterns"),
        "top_3_reels_para_roteiro": top_reels,
        "demografia": demographics,
    }
    return json.dumps(ctx, ensure_ascii=False, indent=1)


def generate(analysis_30d: dict, profile: dict, demographics: dict) -> dict:
    """Retorna {diagnostico, recomendacoes, roteiros}. Fallback factual em falha."""
    if not _KEY:
        return _fallback(analysis_30d, "GEMINI_API_KEY ausente em Site/_tools/.env")

    prompt = (
        _SYSTEM
        + "\n\nDADOS (JSON):\n" + _payload(analysis_30d, profile, demographics)
        + "\n\nProduza: diagnóstico (o que funciona, o que trava, maior gap), "
          "3 a 5 recomendações ordenadas por impacto, e 3 roteiros baseados nos "
          "3 reels de maior engajamento acima (um por reel)."
    )
    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.7,
            "responseMimeType": "application/json",
            "responseSchema": _SCHEMA,
        },
    }
    try:
        resp = requests.post(
            _URL, params={"key": _KEY}, json=body, timeout=120
        )
        data = resp.json()
        if "error" in data:
            return _fallback(analysis_30d, f"Gemini erro: {data['error'].get('message')}")
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)
        parsed["_source"] = f"gemini:{_MODEL}"
        return parsed
    except (requests.RequestException, KeyError, ValueError, IndexError) as exc:
        return _fallback(analysis_30d, f"Falha ao chamar Gemini: {exc}")


def _fallback(w: dict, reason: str) -> dict:
    """Seções mínimas e 100% factuais quando a IA não está disponível."""
    ov = w.get("overview", {})
    best_fmt = w.get("best_format")
    bt = w.get("best_time") or {}
    recs = []
    if best_fmt:
        recs.append({
            "acao": f"Priorizar o formato {best_fmt} na grade da semana",
            "justificativa": f"É o formato com maior taxa de engajamento na janela.",
            "impacto": "alto",
        })
    if bt:
        recs.append({
            "acao": f"Concentrar publicações por volta de {bt.get('weekday_label')} {bt.get('hour')}h",
            "justificativa": f"Faixa com maior alcance médio ({bt.get('avg_reach')}).",
            "impacto": "médio",
        })
    return {
        "_source": "fallback",
        "_reason": reason,
        "diagnostico": {
            "funcionando": [f"Formato {best_fmt} lidera o engajamento" if best_fmt else
                            "Dados coletados; análise textual via IA indisponível"],
            "travando": w.get("low_performers", {}).get("patterns", []),
            "maior_gap": "Geração de texto por IA indisponível — exibindo apenas fatos. "
                         + reason,
        },
        "recomendacoes": recs or [{
            "acao": "Coletar mais dias de dados antes de recomendações finas",
            "justificativa": "Janela ainda curta para padrões robustos.",
            "impacto": "médio",
        }],
        "roteiros": [
            {
                "baseado_em": f"Reel de {r['date_label']} (engajamento {r['engagement']})",
                "por_que_esse_padrao": r["hypothesis"],
                "titulo": "(gerar com IA — fallback ativo)",
                "gancho": "—", "desenvolvimento": ["—"], "cta": "—",
            }
            for r in w.get("top_reels", [])
        ],
    }
