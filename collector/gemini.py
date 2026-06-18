"""
gemini.py — Gera as seções analíticas (7 Diagnóstico, 8 Recomendações, 9 Roteiros)
via Gemini (gemini-2.5-flash), ancorando 100% nos números já calculados.
Reutiliza a GEMINI_API_KEY de Site/_tools/.env. Em qualquer falha, devolve um
fallback factual (sem inventar) para o dashboard nunca ficar vazio.
"""
from __future__ import annotations
import json
import os
import time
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
# Cadeia de modelos: tenta em ordem. Se um estiver sobrecarregado (503/overloaded),
# cai pro próximo. GEMINI_TEXT_MODEL (se definido) entra como primeiro da fila.
_MODELS = [
    os.getenv("GEMINI_TEXT_MODEL", "gemini-2.5-flash"),
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
]
_MODELS = list(dict.fromkeys(m for m in _MODELS if m))  # dedup preservando ordem
_API = "https://generativelanguage.googleapis.com/v1beta/models"
# Esperas (segundos) entre tentativas do MESMO modelo — sobrecarga é transitória.
_RETRY_WAITS = [2, 5, 12]


def _url_for(model: str) -> str:
    return f"{_API}/{model}:generateContent"


def _is_transient(status_code: int, err: dict | None) -> bool:
    """True se vale repetir (sobrecarga/limite transitório); False se é erro fixo."""
    if status_code in (429, 500, 503):
        return True
    if err:
        status = (err.get("status") or "").upper()
        if status in ("UNAVAILABLE", "RESOURCE_EXHAUSTED", "INTERNAL"):
            return True
        msg = (err.get("message") or "").lower()
        if any(s in msg for s in ("overloaded", "high demand", "try again", "try later")):
            return True
    return False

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
                    "tema": {"type": "string"},
                    "objetivo": {"type": "string"},
                    "duracao": {"type": "string"},
                    "gancho": {"type": "string"},
                    "setup": {"type": "string"},
                    "desenvolvimento": {"type": "array", "items": {"type": "string"}},
                    "virada": {"type": "string"},
                    "cta": {"type": "string"},
                    "cena_a_cena": {"type": "array", "items": {"type": "string"}},
                    "legenda": {"type": "string"},
                },
                "required": ["baseado_em", "por_que_esse_padrao", "titulo", "tema",
                             "objetivo", "duracao", "gancho", "setup",
                             "desenvolvimento", "virada", "cta", "cena_a_cena", "legenda"],
            },
        },
    },
    "required": ["diagnostico", "recomendacoes", "roteiros"],
}

_SYSTEM = (
    "Você é analista de social media do Coletivo Emaús (marca streetwear/lifestyle "
    "popular, tom de quebrada, carregado de amor). Analise SOMENTE com base nos "
    "dados fornecidos. Onde faltar dado, diga que falta — nunca invente número. "
    "Escreva em português do Brasil, objetivo e acionável."
)

# Guia de voz da LINHA MENSAGEM do Emaús (Ezequiel / Found by Jesus / YHWH).
# Extraído da vault: 03-conteudo/01-roteiros-prontos.md (roteiros 7/8/9) e a narração
# 99-anexos/yhwh/narracao.srt. Esta é a voz dos roteiros: evangélica, emocional, fé
# palpável — para EMOCIONAR. NÃO é a linha popular/humor (Folha de Caná/Vila Nazaré).
_TOM_GUIA = """
VOZ DOS ROTEIROS — LINHA MENSAGEM (Coletivo Emaús). Siga à risca:
- Mensagem evangélica FORTE, emocional, fé PALPÁVEL. O objetivo é EMOCIONAR e tocar — não vender, não provocar.
- Linguagem DESCRITIVA e lírica: a pessoa é uma TESTEMUNHA dizendo "eu vi isso". Não é catequese nem explicação.
- Ancorada na ESCRITURA ao pé da letra (cite a cena bíblica viva: o trono, os serafins, a sarça, o sopro, o Pai correndo).
- Cadência: frases curtas, em camadas, fluindo. Repetição-mantra do nome/ideia central (ex.: "Iavé, Iavé, Iavé"; "Santo, Santo").
- Reação corporal pra dar emoção: "o coração disparou", "as pernas fraquejaram", "eu só conseguia contemplar".
- Arco: abertura leve/contemplativa → construção sensorial (fogo, luz, cor, presença) → pico emocional (assombro/quebra) → clímax de contemplação/abraço/repouso/intimidade.
- A PEÇA entra COMO TESTEMUNHO no fim, nunca como venda. CTA seco e reverente: "Camiseta [Nome], tá no site coletivoemaus.com, não pensa, só vai."

PROIBIDO (não tem nada disso aqui):
- Humor, piada, ironia sobre fé, provocação ("vem que eu te provo", "quer ver?").
- Bordão de zoeira ("Zé Mané", "mano", "tá ligado?"), tom de roda de amigos, casual demais.
- Produto em 1º plano ("essa camiseta é top", "olha o design"), linguagem de catálogo.
- A fórmula "não é X, é Y". Frase que afaga ego ("pra quem quer…"). Saudação formal. CTA empilhado.
- Tom condescendente com a Bíblia ("aí vem a parte chata", "presta atenção agora").

ESTRUTURA DE CADA ROTEIRO (campos do JSON):
- titulo: nome + ideia central (ex.: "YHWH — a presença que não foi embora").
- tema: a referência bíblica viva por trás.
- objetivo: alcance/compartilhamento + a MENSAGEM (não venda direta); a métrica esperada.
- duracao: ex. "0:50–1:30".
- gancho: 1ª fala/imagem que abre leve e fisga (contemplação ou observação).
- setup: prepara a cena bíblica / o estado emocional.
- desenvolvimento: lista de beats da NARRAÇÃO (descritiva, lírica, sensorial).
- virada: o clímax emocional — a presença/o amor/o resgate se revela e toca.
- cta: a peça como TESTEMUNHO + chamada seca ao site.
- cena_a_cena: lista "quando narro X → aparece Y" (direção visual, câmera em movimento contínuo).
- legenda: legenda curta de IG, com peso, que deixa espaço pra comentário.

EXEMPLO REAL (YHWH — narração verbatim) — referência de VOZ/CADÊNCIA (NÃO copie o tema):
"A sarça, mas não era consumida; o candelabro permanecia aceso, lembrando que aquela chama jamais deveria se apagar. O espírito veio do alto em forma de uma pomba — não para visitar um lugar, mas para habitar em pessoas. O que começou diante de Moisés no deserto, brilhou no tabernáculo e desceu sobre a igreja, continua revelando a mesma realidade. Iavé, Iavé, Iavé, o Deus presente. A chama não se apaga, a luz permanece viva, e o espírito que repousa aponta para um único nome. Iavé, a presença que transforma sem destruir. Quanto mais você se aproxima da luz, mais você revela quem você é diante dele."
(Ezequiel fecha assim: "...o meu coração disparou, as minhas pernas ficaram fracas, eu só conseguia contemplar, porque eu vi algo que nenhum homem conseguiu explicar. Camiseta Oversize, Ezequiel 1, tá no nosso site, coletivoemaus.com, não pensa, só vai.")
"""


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
    """Retorna {diagnostico, recomendacoes, roteiros}. Tenta uma cadeia de modelos
    com retry/backoff em sobrecarga; só cai no fallback factual se todos falharem."""
    if not _KEY:
        return _fallback(analysis_30d, "GEMINI_API_KEY ausente em Site/_tools/.env")

    prompt = (
        _SYSTEM
        + "\n\nDADOS (JSON):\n" + _payload(analysis_30d, profile, demographics)
        + "\n\n" + _TOM_GUIA
        + "\n\nProduza: (1) diagnóstico (o que funciona, o que trava, maior gap), "
          "(2) 3 a 5 recomendações ordenadas por impacto, e (3) 3 ROTEIROS COMPLETOS "
          "— um para cada um dos 3 reels de maior engajamento acima. Cada roteiro deve "
          "REPLICAR O PADRÃO VENCEDOR daquele reel (o formato/lógica que deu certo), com "
          "TEMA ORIGINAL E NOVO (não copie o conteúdo do reel), 100% na voz do Tom e na "
          "estrutura completa (titulo, tema, objetivo, duracao, gancho, setup, "
          "desenvolvimento em beats, virada, cta, cena_a_cena, legenda). Em 'baseado_em' "
          "diga qual reel serviu de base e em 'por_que_esse_padrao' por que aquele padrão "
          "foi escolhido (ancorado nas métricas)."
    )
    body = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.7,
            "responseMimeType": "application/json",
            "responseSchema": _SCHEMA,
        },
    }
    last_reason = "sem resposta do Gemini"
    for model in _MODELS:
        for wait in (0, *_RETRY_WAITS):   # 1ª tentativa imediata + 3 retries com backoff
            if wait:
                time.sleep(wait)
            try:
                resp = requests.post(
                    _url_for(model), params={"key": _KEY}, json=body, timeout=120
                )
            except requests.RequestException as exc:
                last_reason = f"Falha de rede ({model}): {exc}"
                continue                  # rede instável → repete o mesmo modelo
            try:
                data = resp.json()
            except ValueError:
                last_reason = f"Resposta não-JSON ({model}, HTTP {resp.status_code})"
                if _is_transient(resp.status_code, None):
                    continue
                break                     # erro fixo → próximo modelo
            err = data.get("error")
            if err:
                last_reason = f"{model}: {err.get('message')}"
                if _is_transient(resp.status_code, err):
                    continue              # sobrecarga → repete o mesmo modelo
                break                     # erro fixo (ex.: chave) → próximo modelo
            try:
                text = data["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(text)
            except (KeyError, IndexError, ValueError) as exc:
                last_reason = f"Resposta inesperada ({model}): {exc}"
                break                     # próximo modelo
            parsed["_source"] = f"gemini:{model}"
            return parsed
    return _fallback(analysis_30d, last_reason)


def _fallback(w: dict, reason: str) -> dict:
    """Seções mínimas e 100% factuais quando a IA não está disponível.
    O motivo técnico vai só para `_reason` (debug) — nunca no texto visível."""
    ov = w.get("overview", {})
    best_fmt = w.get("best_format")
    bt = w.get("best_time") or {}
    low = w.get("low_performers", {}).get("patterns", [])

    # maior_gap factual, derivado dos números já calculados (sem detalhe técnico)
    gap_parts = []
    if best_fmt:
        gap_parts.append(f"dobrar a aposta no formato de melhor engajamento ({best_fmt})")
    if bt:
        gap_parts.append(
            f"publicar mais na faixa de melhor alcance ({bt.get('weekday_label')} {bt.get('hour')}h)"
        )
    if low:
        gap_parts.append("reduzir os posts no padrão de baixo desempenho da seção 5")
    maior_gap = (
        "Maior oportunidade no momento: " + "; ".join(gap_parts) + "."
        if gap_parts else
        "Janela de dados ainda curta para apontar o maior gap com segurança — seguindo a coleta."
    )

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
            "travando": low,
            "maior_gap": maior_gap,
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
                "tema": "—", "objetivo": "—", "duracao": "—",
                "gancho": "—", "setup": "—", "desenvolvimento": ["—"],
                "virada": "—", "cta": "—", "cena_a_cena": ["—"], "legenda": "—",
            }
            for r in w.get("top_reels", [])
        ],
    }
