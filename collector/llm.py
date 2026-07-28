"""
llm.py — Gera as seções analíticas (7 Diagnóstico, 8 Recomendações, 9 Roteiros)
via Claude (Anthropic Messages API), ancorando 100% nos números já calculados.
Em qualquer falha, devolve um fallback factual (sem inventar) para o dashboard
nunca ficar vazio. Provedor ÚNICO = Claude (Gemini removido — decisão do operador).
"""
from __future__ import annotations
import json
import os
import sys
import time
from pathlib import Path

import requests
from dotenv import load_dotenv

from analyze import WINDOWS

# Janelas do painel, na ordem em que o front as exibe: 7d, 14d, 30d, 60d, 90d.
# NÃO reescrever essa lista à mão aqui. Ela já foi duplicada uma vez e o resultado foi o
# Plano 067 acrescentar 14d/60d ao analyze.py e ao front sem que a IA soubesse — os botões
# existiam no painel e o diagnóstico vinha vazio. Fonte única = analyze.WINDOWS.
_JANELAS = tuple(WINDOWS)
_JANELAS_TXT = ", ".join(f"'{k}'" for k in _JANELAS)
# Janela de referência para o que NÃO é por-janela (roteiros, retenção de vídeo).
_BASE = "30d"

_HERE = Path(__file__).resolve()
# collector/.env é a ÚNICA fonte (Plan 043); override=False → no Actions a ANTHROPIC_API_KEY
# vem dos Secrets (OS env) e vence.
_ENV_FILE = _HERE.parent / ".env"
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=False)

# IA: provedor ÚNICO = Claude (Anthropic). Gemini removido (decisão do operador).
# CLAUDE_MODEL pode sobrescrever; o DEFAULT é sonnet-4-6 (pedido do operador: barato +
# suficiente). Não depender de env no Actions → o default já é o que vai pra produção.
_ANTHROPIC_KEY = os.getenv("ANTHROPIC_API_KEY")
# API paga DESLIGADA por default — o texto de IA vem do Claude Code local pela skill
# `painel-atualiza` (ver _call_ai). Religar: IA_VIA_API=1.
_VIA_API = os.getenv("IA_VIA_API", "").strip() in ("1", "true", "sim", "yes")
_CLAUDE_MODEL = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-6")
_ANTHROPIC_API = "https://api.anthropic.com/v1/messages"
# Esperas (segundos) entre tentativas do MESMO modelo — sobrecarga é transitória.
_RETRY_WAITS = [2, 5, 12]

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
        "retencao_video": {
            "type": "object",
            "properties": {
                "por_que_pulam": {"type": "array", "items": {"type": "string"}},
                "padrao_vencedor": {"type": "string"},
                "como_prender": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["por_que_pulam", "padrao_vencedor", "como_prender"],
        },
    },
    "required": ["diagnostico", "recomendacoes", "roteiros", "retencao_video"],
}

# --- Plan 004: diagnóstico+recomendações POR JANELA (7/14/30/60/90) numa só resposta ---
_DIAG_RECS = {
    "type": "object",
    "properties": {
        "diagnostico": _SCHEMA["properties"]["diagnostico"],
        "recomendacoes": _SCHEMA["properties"]["recomendacoes"],
    },
    "required": ["diagnostico", "recomendacoes"],
}
# Compartilhado por Orgânico (_SCHEMA_V2) e Loja (_LOJA_SCHEMA_V2) — mexer aqui muda os dois.
# 'required' com TODAS as janelas é proposital: janela faltando tem que reprovar alto, não
# sumir do painel em silêncio (foi assim que 14d/60d passaram semanas em branco).
_POR_JANELA = {
    "type": "object",
    "properties": {k: _DIAG_RECS for k in _JANELAS},
    "required": list(_JANELAS),
}
# Orgânico: diag+recs por janela; roteiros e retenção continuam de 30d.
_SCHEMA_V2 = {
    "type": "object",
    "properties": {
        "por_janela": _POR_JANELA,
        "roteiros": _SCHEMA["properties"]["roteiros"],
        "retencao_video": _SCHEMA["properties"]["retencao_video"],
    },
    "required": ["por_janela", "roteiros", "retencao_video"],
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


def _load_narracoes() -> str:
    """Narrações recentes (curadas pelo humano) — referência de VOZ para os roteiros (Plan 008)."""
    p = _HERE.parent / "narracoes_recentes.md"
    try:
        return p.read_text(encoding="utf-8") if p.exists() else ""
    except OSError:
        return ""


_NARRACOES = _load_narracoes()

# Bloco de VOZ (tom do Tom + narrações de referência) prependado aos prompts de Orgânico e
# Anúncios — é o que faz os ROTEIROS soarem como a marca (não aparece na tela; é prompt).
# A Loja NÃO usa voz (análise de números). NÃO é cacheado no site (não compensa — Plan 016).
_VOZ = _TOM_GUIA + (
    "\n\nNARRAÇÕES RECENTES (referência de VOZ e CADÊNCIA — NÃO copie o tema):\n" + _NARRACOES
    if _NARRACOES else "")


def _payload(w: dict, profile: dict, label: str, *, com_retencao: bool = False) -> str:
    """Contexto factual de UMA janela. `label` é a janela real ('7d','14d',…) — antes vinha
    "30 dias" cravado em todas, então a IA lia três blocos que se autodeclaravam iguais.

    O que NÃO é por-janela sai daqui e vai uma vez só no prompt: a demografia é da conta
    (idêntica nas 5) e a retenção de vídeo só é usada na janela-base. Sem isso, passar de 3
    para 5 janelas inflaria o prompt em ~66%; com isso, as 5 cabem em menos espaço que as 3."""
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
        "janela": label,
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
    }
    if com_retencao:
        ctx["retencao_video"] = _retencao_ctx(w.get("video_retention", {}))
    return json.dumps(ctx, ensure_ascii=False, indent=1)


def _retencao_ctx(vr: dict) -> dict:
    """Contexto de retenção para a IA: contrasta reels que SEGURAM x que LARGAM.
    NOTA p/ a IA: 'tempo_medio_s' é o ÚNICO dado real (não há curva por segundo no
    orgânico); o porquê é INFERÊNCIA a partir dos padrões dos reels."""
    def slim(r):
        return {"data": r.get("date_label"), "tempo_medio_s": r.get("watch_s"),
                "duracao_s": r.get("duration_s"), "pct_assistido": r.get("pct_watched"),
                "views": r.get("views"), "engajamento": r.get("engagement"),
                "eng_rate": r.get("eng_rate"), "saves": r.get("saved"),
                "shares": r.get("shares"), "legenda": r.get("caption")}
    return {
        "mediana_tempo_medio_s_da_conta": vr.get("median_watch_s"),
        "mediana_pct_assistido_da_conta": vr.get("median_pct"),
        "reels_que_menos_seguram": [slim(r) for r in vr.get("weakest", [])],
        "reels_que_mais_seguram": [slim(r) for r in vr.get("best", [])],
    }


def _call_claude(prompt: str, schema: dict, temperature: float = 0.7,
                 cache_prefix: str = "") -> tuple[dict | None, str]:
    """Chama o Claude (Anthropic Messages API) forçando saída JSON que casa com `schema`.
    Em sucesso devolve (parsed_com__source, 'claude:<model>'); senão (None, motivo).
    `cache_prefix` = a VOZ da marca (_VOZ): entra INLINE no system p/ os roteiros/recs
    soarem como o Tom. No site NÃO é cacheado (não compensa — ver nota abaixo); o prompt
    caching fica pro bot de WhatsApp, onde muitas chamadas reusam o prefixo dentro da hora."""
    if not _ANTHROPIC_KEY:
        return None, "ANTHROPIC_API_KEY ausente no ambiente"
    schema_rule = ("Responda SOMENTE com um objeto JSON válido que obedeça EXATAMENTE a este "
                   "JSON Schema (sem markdown, sem ```), em português do Brasil:\n"
                   + json.dumps(schema, ensure_ascii=False))
    # A VOZ da marca entra INLINE (sem cache). Medido em prod 2026-06-29: as 2 chamadas de um
    # collect (Orgânico → Anúncios) ficam ~7 min apart e dá só 1 leitura por gravação, então
    # cachear aqui fica ~neutro/leve perda (write 2× + read 0,1× > 2× sem cache). O prompt
    # caching só vale no bot de WhatsApp (muitas chamadas dentro da hora) — entra lá. Plan 016.
    system = (cache_prefix + "\n\n" + schema_rule) if cache_prefix else schema_rule
    # NOTA: alguns modelos novos (ex.: opus-4-8) descontinuaram `temperature` —
    # por isso não o enviamos (o default do modelo serve bem para esta tarefa).
    body = {
        "model": _CLAUDE_MODEL,
        # diag+recs de 5 janelas (10-15 recs nas de referência, 6-8 nas complementares) +
        # roteiros. Com 3 janelas 16k já ia apertado; com 5, truncar aqui significa JSON
        # inválido -> 3 retries -> fallback factual no painel.
        "max_tokens": 24000,
        "system": system,
        "messages": [{"role": "user", "content": prompt}],
    }
    headers = {
        "x-api-key": _ANTHROPIC_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    last_reason = "sem resposta do Claude"
    for wait in (0, *_RETRY_WAITS):           # 1ª tentativa imediata + retries com backoff
        if wait:
            time.sleep(wait)
        try:
            # timeout alto: a chamada do Orgânico (mais pesada) pode levar 60-120s; no CI,
            # mais lento, 120s estourava e jogava pro fallback (Gemini).
            resp = requests.post(_ANTHROPIC_API, headers=headers, json=body, timeout=300)
        except requests.RequestException as exc:
            last_reason = f"Falha de rede (claude): {exc}"
            continue
        if resp.status_code in (429, 500, 503, 529):
            last_reason = f"claude HTTP {resp.status_code} (transitório)"
            continue
        try:
            data = resp.json()
        except ValueError:
            return None, f"Resposta não-JSON (claude HTTP {resp.status_code})"
        if data.get("type") == "error" or data.get("error"):
            return None, f"claude: {(data.get('error') or {}).get('message', data)}"
        u = data.get("usage") or {}   # comprova o cache (Plan 016): criou=1ª chamada, leu=demais
        if u.get("cache_read_input_tokens") or u.get("cache_creation_input_tokens"):
            print(f"  [cache] criou={u.get('cache_creation_input_tokens', 0)} "
                  f"leu={u.get('cache_read_input_tokens', 0)} input={u.get('input_tokens', 0)}",
                  file=sys.stderr)
        try:
            text = data["content"][0]["text"].strip()
            text = text.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            # tolera preâmbulo/posfácio: recorta do 1º "{" ao último "}" (o schema é um objeto)
            i, j = text.find("{"), text.rfind("}")
            if i != -1 and j != -1 and j > i:
                text = text[i:j + 1]
            parsed = json.loads(text)
        except (KeyError, IndexError, ValueError) as exc:
            # JSON torto do Claude é TRANSITÓRIO → tenta de novo (backoff) em vez de cair no
            # fallback. Só após esgotar os retries é que retorna None (e aí sim usa o fallback).
            last_reason = f"Resposta inesperada (claude): {exc}"
            continue
        parsed["_source"] = f"claude:{_CLAUDE_MODEL}"
        return parsed, f"claude:{_CLAUDE_MODEL}"
    return None, last_reason


def _call_ai(prompt: str, schema: dict, temperature: float = 0.7,
             cache_prefix: str = "") -> tuple[dict | None, str]:
    """Provedor ÚNICO = Claude (Gemini removido). Devolve (parsed, motivo) ou (None, motivo).
    `cache_prefix` = a voz da marca, prependada inline (sem cache no site — Plan 016).

    A API PAGA está DESLIGADA por default (decisão do operador, 27/07/2026: "as atualizações
    de i.a não é por api ... enquanto estamos testando, vamos usar sempre aqui"). O caminho
    normal é a skill `painel-atualiza`: `--emit-ai` despeja os prompts sem chamar nada, o
    Claude Code local (plano Max) gera, e `--apply-ai` injeta. Sem isto, todo run tentava a
    API, tomava "Your credit balance is too low" e caía no fallback factual.
    Religar é explícito: `IA_VIA_API=1` no ambiente ou em collector/.env."""
    if not _VIA_API:
        return None, ("API paga desligada (IA_VIA_API != 1) — o texto vem da skill "
                      "painel-atualiza via --emit-ai/--apply-ai")
    parsed, why = _call_claude(prompt, schema, temperature, cache_prefix)
    if parsed is None:
        print(f"  IA[claude] indisponível: {why}", file=sys.stderr)
    return parsed, why


def _ai_health() -> dict:
    return {"provider": "claude", "claude_key": bool(_ANTHROPIC_KEY),
            "claude_model": _CLAUDE_MODEL, "via_api": _VIA_API}


def build_organico(analysis_windows: dict, profile: dict, demographics: dict) -> tuple[str, dict, str]:
    """Monta (prompt, schema, cache_prefix) do Orgânico — extraído de generate() (Plan 027)
    para poder ser despejado via --emit-ai e gerado fora da API (Claude Code, plano Max)."""
    dados = "\n".join(
        f"== Janela {k} ==\n"
        + _payload(analysis_windows.get(k, {}) or {}, profile, k, com_retencao=(k == _BASE))
        for k in _JANELAS
    )
    # Demografia é da CONTA, não da janela: vai uma vez só (antes ia repetida em cada bloco).
    demografia = json.dumps(demographics, ensure_ascii=False, indent=1)
    prompt = (
        _SYSTEM
        + "\n\nDADOS POR JANELA (JSON):\n" + dados
        + f"\n\nDEMOGRAFIA DA CONTA (não varia por janela):\n{demografia}"
        # _TOM_GUIA + _NARRAÇÕES migraram para o cache_prefix (_VOZ) — Plan 016
        + "\n\nTÉCNICA DE GANCHO E DURAÇÃO (roteiros): cada roteiro deve PRENDER nos 3 primeiros "
          "segundos (gancho visual + frase de impacto já na cara, sem introdução lenta) e ser "
          "CURTO e direto — duração-alvo 0:20–0:45 (no máximo 0:50). Corte tudo que não serve ao "
          "gancho; em 'duracao' use esse alvo curto."
        + "\n\nProduza UM objeto JSON com três chaves:\n"
          f"(A) 'por_janela': para CADA UMA das {len(_JANELAS)} janelas ({_JANELAS_TXT}) — "
          "nenhuma pode faltar —, um 'diagnostico' (funcionando, travando, maior_gap) e "
          "'recomendacoes' acionáveis, ORDENADAS por impacto (as de impacto 'alto' primeiro e "
          "em maior número; só inclua 'médio'/'baixo' depois de esgotar as de alto valor). "
          "Quantidade: de 10 a 15 recomendações nas janelas de referência ('7d','30d','90d') e "
          "de 6 a 8 nas complementares ('14d','60d'), que servem para ler a TENDÊNCIA entre as "
          "outras duas — nelas, priorize o que só aparece naquele recorte e não repita o que já "
          "está dito na janela vizinha. Cada recomendação distinta e executável, ancorada nos "
          "NÚMEROS DAQUELA janela (cada janela tem conclusões próprias).\n"
          "(B) 'roteiros': 3 ROTEIROS COMPLETOS baseados na JANELA DE 30 DIAS — um para cada "
          "um dos 3 reels de maior engajamento de 30d. Cada roteiro deve REPLICAR O PADRÃO "
          "VENCEDOR daquele reel (formato/lógica que deu certo), com TEMA ORIGINAL E NOVO "
          "(não copie o conteúdo do reel), 100% na voz do Tom e na estrutura completa (titulo, "
          "tema, objetivo, duracao, gancho, setup, desenvolvimento em beats, virada, cta, "
          "cena_a_cena, legenda). Em 'baseado_em' diga qual reel serviu de base e em "
          "'por_que_esse_padrao' por que aquele padrão (ancorado nas métricas).\n"
          "(C) 'retencao_video' (JANELA DE 30d): use o bloco 'retencao_video', que aparece uma "
          "única vez no payload, dentro da janela de 30d — "
          "'tempo_medio_s' (segundo médio em que largam) e 'pct_assistido' (= tempo médio ÷ duração) "
          "são os números reais; priorize o 'pct_assistido' por ser mais justo. NÃO existe curva por "
          "segundo no orgânico, então o porquê é INFERÊNCIA. Contraste 'reels_que_menos_seguram' com "
          "'reels_que_mais_seguram' e entregue 'por_que_pulam' (3-5 hipóteses), 'padrao_vencedor' "
          "(o que os reels de MAIOR tempo médio têm em comum) e 'como_prender' (3-5 ações concretas)."
    )
    return prompt, _SCHEMA_V2, _VOZ


def generate(analysis_windows: dict, profile: dict, demographics: dict) -> dict:
    """Retorna {por_janela:{7d,14d,30d,60d,90d:{diagnostico,recomendacoes}}, roteiros,
    retencao_video}. `analysis_windows` = analysis['windows'] (as 5 janelas de analyze.WINDOWS).
    Diag+recs são feitos por janela (Plan 004); roteiros e retenção usam a janela-base (30d).
    Fallback factual se a IA falhar."""
    prompt, schema, cache_prefix = build_organico(analysis_windows, profile, demographics)
    parsed, reason = _call_ai(prompt, schema, 0.7, cache_prefix=cache_prefix)
    return parsed if parsed is not None else _fallback_v2(analysis_windows, reason)


def _fallback_v2(analysis_windows: dict, reason: str) -> dict:
    """Fallback factual no formato Plan 004: diag+recs por janela + roteiros/retenção de 30d.
    Cobre as MESMAS janelas do prompt — senão todo run em fallback republica um painel com
    14d/60d vazios, que é exatamente o sintoma que este arquivo passou a corrigir."""
    por_janela = {}
    for k in _JANELAS:
        fb = _fallback(analysis_windows.get(k, {}) or {}, reason)
        por_janela[k] = {"diagnostico": fb["diagnostico"], "recomendacoes": fb["recomendacoes"]}
    base30 = _fallback(analysis_windows.get(_BASE, {}) or {}, reason)
    return {
        "_source": "fallback", "_reason": reason,
        "por_janela": por_janela,
        "roteiros": base30["roteiros"],
        "retencao_video": base30["retencao_video"],
    }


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
        "retencao_video": _retencao_fallback(w),
    }


def _retencao_fallback(w: dict) -> dict:
    """Retenção 100% factual quando a IA cai: usa só os números reais (tempo médio / %)."""
    vr = w.get("video_retention", {}) or {}
    med = vr.get("median_watch_s")
    medp = vr.get("median_pct")
    weakest = vr.get("weakest", [])
    best = vr.get("best", [])
    por_que = []
    if medp is not None:
        fracos = [r for r in weakest if r.get("pct_watched") is not None and r["pct_watched"] < medp]
        if fracos:
            por_que.append(
                f"{len(fracos)} reels ficaram abaixo da mediana de % assistido da conta ({medp}%) — "
                "largam cedo (provável gancho fraco nos primeiros segundos)."
            )
        if weakest and weakest[0].get("pct_watched") is not None:
            p = weakest[0]
            por_que.append(
                f"O que menos reteve ({p.get('date_label')}) só foi assistido {p.get('pct_watched')}% "
                f"({p.get('watch_s')}s de {p.get('duration_s')}s) — vídeo longo demais derruba a retenção."
            )
    elif med is not None:
        fracos = [r for r in weakest if (r.get("watch_s") or 0) < med]
        if fracos:
            por_que.append(
                f"{len(fracos)} reels seguraram abaixo da mediana da conta ({med}s) — "
                "largam cedo (provável gancho fraco nos primeiros segundos)."
            )
    if best and best[0].get("pct_watched") is not None:
        padrao = (f"Os reels que mais retêm chegam a {best[0].get('pct_watched')}% assistido; "
                  "tendem a ser mais curtos e com abertura forte — replicar isso é 'parar o scroll'.")
    elif best:
        padrao = (f"Os reels que mais seguram passam de {best[0].get('watch_s')}s de média; "
                  "replicar o ritmo/abertura deles é o caminho de 'parar o scroll'.")
    else:
        padrao = "Sem reels suficientes para isolar o padrão vencedor nesta janela."
    return {
        "por_que_pulam": por_que or ["Dados de tempo médio coletados; análise textual via IA indisponível."],
        "padrao_vencedor": padrao,
        "como_prender": [
            "Gancho nos 3 primeiros segundos (corte + som + a ideia central já na cara).",
            "Cortar o setup longo: ir direto ao ponto antes do 5º segundo.",
            "Variar plano/corte a cada poucos segundos para sustentar a atenção.",
            "Fechar em loop (a última cena conversa com a primeira) para puxar replay.",
        ],
    }


# ============================================================================
# LOJA INTEGRADA — diagnóstico + recomendações para VENDER MAIS (seção 6 da loja)
# ============================================================================

_LOJA_SCHEMA = {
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
    },
    "required": ["diagnostico", "recomendacoes"],
}

# Plan 004: loja com diag+recs por janela (7/14/30/60/90) numa só resposta.
_LOJA_SCHEMA_V2 = {
    "type": "object",
    "properties": {"por_janela": _POR_JANELA},
    "required": ["por_janela"],
}

_LOJA_SYSTEM = (
    "Você é analista de e-commerce/vendas do Coletivo Emaús (streetwear cristão, "
    "loja na Loja Integrada, audiência de ~270k no Instagram). Seu foco é VENDER MAIS: "
    "giro de estoque, reposição do que sai, reativação de clientes inativos, ticket "
    "médio e recompra. Analise SOMENTE os dados fornecidos; onde faltar dado, diga que "
    "falta — nunca invente número. PT-BR, objetivo e ACIONÁVEL (o que fazer esta semana)."
)


def _loja_payload_win(loja_body: dict, label: str) -> str:
    """Contexto do que é REALMENTE daquela janela: KPIs, mais vendidos e ranking de receita.

    Estoque e clientes inativos NÃO entram aqui: são o estado ATUAL da loja, iguais nas 5
    janelas. Repetidos, eram 9,3k dos 12,9k caracteres de cada bloco — e ainda induziam a IA
    a tratar estoque como se fosse um número 'da janela'. Vão uma vez em `_loja_payload_geral`."""
    w = (loja_body.get("windows") or {}).get(label, {}) or {}
    ctx = {
        "janela": label,
        "visao_geral": w.get("overview"),
        "mais_vendidos": w.get("mais_vendidos"),
        "maior_receita": w.get("ranking_receita"),
    }
    return json.dumps(ctx, ensure_ascii=False, indent=1)


def _loja_payload_geral(loja_body: dict) -> str:
    """Estado atual da loja (não varia por janela): estoque e clientes inativos."""
    est = loja_body.get("estoque", {})
    ctx = {
        "estoque_zerado": est.get("zerado"),
        "estoque_baixo": est.get("baixo"),
        "estoque_parado": est.get("parado"),
        "clientes_inativos_qtd": len(loja_body.get("clientes_inativos") or []),
        "clientes_inativos_top": (loja_body.get("clientes_inativos") or [])[:5],
    }
    return json.dumps(ctx, ensure_ascii=False, indent=1)


def build_loja(loja_body: dict) -> tuple[str, dict, str]:
    """Monta (prompt, schema, cache_prefix) da Loja — extraído de generate_loja() (Plan 027).
    A Loja não usa voz de marca (análise de números): cache_prefix = ""."""
    dados = "\n".join(f"== Janela {k} ==\n{_loja_payload_win(loja_body, k)}"
                      for k in _JANELAS)
    prompt = (
        _LOJA_SYSTEM
        + "\n\nDADOS POR JANELA (JSON):\n" + dados
        + "\n\nESTADO ATUAL DA LOJA (estoque e clientes — NÃO é da janela, é de agora):\n"
        + _loja_payload_geral(loja_body)
        + f"\n\nProduza 'por_janela' com, para CADA UMA das {len(_JANELAS)} janelas "
          f"({_JANELAS_TXT}) — nenhuma pode faltar —: (1) diagnóstico "
          "(o que funciona nas vendas, o que trava, e o MAIOR gap agora) e (2) "
          "recomendações ORDENADAS por impacto (as de impacto 'alto' primeiro e em maior número) "
          "para vender mais — priorize repor o que vende e está acabando, girar estoque parado e "
          "reativar clientes inativos de maior ticket. Quantidade: de 10 a 15 nas janelas de "
          "referência ('7d','30d','90d') e de 6 a 8 nas complementares ('14d','60d'), que servem "
          "para ler a TENDÊNCIA entre as vizinhas — nelas, destaque o que só aparece naquele "
          "recorte em vez de repetir a janela ao lado. Cada recomendação distinta: acao, "
          "justificativa (ancorada nos números DAQUELA janela), impacto. O bloco de estoque e "
          "clientes é o mesmo para todas as janelas: use-o como estado atual, nunca o descreva "
          "como se tivesse variado dentro da janela."
    )
    return prompt, _LOJA_SCHEMA_V2, ""


def generate_loja(loja_body: dict) -> dict:
    """Diagnóstico + recomendações de vendas POR JANELA (as 5 de analyze.WINDOWS — Plan 004)
    para a Loja Integrada. `loja_body` = saída de loja_analyze.analyze(), que precisa trazer as
    mesmas janelas. Fallback factual se a IA falhar."""
    prompt, schema, cache_prefix = build_loja(loja_body)
    parsed, reason = _call_ai(prompt, schema, 0.6, cache_prefix=cache_prefix)
    return parsed if parsed is not None else _loja_fallback_v2(loja_body, reason)


def _loja_fallback_v2(loja_body: dict, reason: str) -> dict:
    """Fallback factual da loja no formato Plan 004 (diag+recs por janela)."""
    por_janela = {}
    for k in _JANELAS:
        body_k = dict(loja_body)
        # _loja_fallback usa só a 30d internamente; reaponta a 30d para a janela k.
        body_k["windows"] = {"30d": (loja_body.get("windows") or {}).get(k, {})}
        fb = _loja_fallback(body_k, reason, label=k)
        por_janela[k] = {"diagnostico": fb["diagnostico"], "recomendacoes": fb["recomendacoes"]}
    return {"_source": "fallback", "_reason": reason, "por_janela": por_janela}


def _loja_fallback(loja_body: dict, reason: str, label: str = "30d") -> dict:
    """Diagnóstico/recomendações 100% factuais quando a IA não está disponível.

    `label` é só o RÓTULO do texto: quem chama por janela (_loja_fallback_v2) reaponta a
    chave "30d" do windows para a janela desejada, então o número já é o certo — sem o label
    a frase saía "Campeão de vendas em 30d" com o campeão de 7 dias."""
    w30 = (loja_body.get("windows") or {}).get("30d", {})
    ov = w30.get("overview", {})
    mv = w30.get("mais_vendidos") or []
    est = loja_body.get("estoque", {})
    zerado, baixo, parado = est.get("zerado", []), est.get("baixo", []), est.get("parado", [])
    inativos = loja_body.get("clientes_inativos") or []

    funcionando, travando = [], []
    if mv:
        funcionando.append(f"Campeão de vendas em {label}: {mv[0].get('nome')} ({mv[0].get('qty')} un.).")
    if ov.get("recompra_pct") is not None:
        funcionando.append(f"Taxa de recompra em {label}: {ov.get('recompra_pct')}%.")
    if zerado:
        travando.append(f"{len(zerado)} produto(s) zerado(s) — incluindo itens com saída.")
    if parado:
        travando.append(f"{len(parado)} produto(s) com estoque parado (sem venda recente).")

    gap = "Janela de dados ainda curta para apontar o maior gap."
    if baixo:
        b = baixo[0]
        gap = (f"{b.get('nome')} vende bem ({b.get('vendas_30d')} un./30d) e está com "
               f"{b.get('estoque')} em estoque — repor evita perder a venda do carro-chefe.")
    elif zerado:
        gap = f"Repor com urgência os {len(zerado)} itens zerados que ainda têm procura."

    recs = []
    if baixo or zerado:
        recs.append({"acao": "Repor os campeões que estão acabando/esgotados",
                     "justificativa": "Produto com saída em ruptura é perda direta de receita.",
                     "impacto": "alto"})
    if parado:
        recs.append({"acao": "Montar kit/queima dos itens de estoque parado",
                     "justificativa": f"{len(parado)} produto(s) sem giro imobilizam capital.",
                     "impacto": "médio"})
    if inativos:
        recs.append({"acao": f"Reativar os {min(len(inativos),10)} clientes inativos de maior ticket",
                     "justificativa": "Clientes que já compraram convertem melhor que público frio.",
                     "impacto": "médio"})
    return {
        "_source": "fallback",
        "_reason": reason,
        "diagnostico": {
            "funcionando": funcionando or ["Dados de vendas coletados; análise textual via IA indisponível."],
            "travando": travando,
            "maior_gap": gap,
        },
        "recomendacoes": recs or [{
            "acao": "Coletar mais dias de vendas antes de recomendações finas",
            "justificativa": "Janela ainda curta para padrões robustos.",
            "impacto": "médio",
        }],
    }


# ============================================================================
# ANÚNCIOS (META ADS) — diagnóstico + recomendações + SUGESTÃO de anúncio
# (cruza melhor conteúdo orgânico × campanha que performa × produto da Loja)
# ============================================================================

_ADS_SCHEMA = {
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
                    "economia_projetada": {"type": "string"},
                },
                "required": ["acao", "justificativa", "impacto"],
            },
        },
        "sugestao_anuncio": {
            "type": "object",
            "properties": {
                "publico_alvo": {"type": "string"},
                "angulo_criativo": {"type": "string"},
                "produto_a_empurrar": {"type": "string"},
                "baseado_em": {"type": "string"},
            },
            "required": ["publico_alvo", "angulo_criativo", "produto_a_empurrar", "baseado_em"],
        },
        "roteiro_anuncio": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "conceito": {"type": "string"},
                    "baseado_em": {"type": "string"},
                    "objetivo": {"type": "string"},
                    "publico_alvo": {"type": "string"},
                    "gancho_3s": {"type": "string"},
                    "estrutura": {"type": "array", "items": {"type": "string"}},
                    "prova_social": {"type": "string"},
                    "oferta": {"type": "string"},
                    "cta": {"type": "string"},
                    "produto": {"type": "string"},
                },
                "required": ["conceito", "gancho_3s", "estrutura", "cta"],
            },
        },
    },
    "required": ["diagnostico", "recomendacoes", "sugestao_anuncio", "roteiro_anuncio"],
}

_ADS_SYSTEM = (
    "Você é gestor de tráfego pago do Coletivo Emaús (streetwear cristão, ~270k no "
    "Instagram, loja própria). Analise SOMENTE os dados de anúncios fornecidos; onde "
    "faltar dado, diga que falta — nunca invente número. Foque em ROAS, CTR, CPC, CPM e "
    "FREQUÊNCIA (fadiga de criativo), na performance POR CRIATIVO e na RETENÇÃO DE VÍDEO "
    "(hook rate, % que assiste até o fim). Objetivo central: GASTAR MENOS e CONVERTER MAIS. "
    "PT-BR, objetivo e acionável. REGRA DE MARCA INEGOCIÁVEL: a peça no corpo é sempre real, "
    "nunca gerada por IA — a IA só cria cenário/atmosfera, jamais o produto vestido."
)


def _ads_payload(ads_body: dict, organico_context: dict | None) -> str:
    by_ad = ads_body.get("by_ad") or []
    vids = ads_body.get("video") or []
    ctx = {
        "periodo": ads_body.get("period"),
        "visao_geral": ads_body.get("overview"),
        "por_campanha": ads_body.get("by_campaign"),
        "top_criativos": [
            {"nome": a.get("nome"), "roas": a.get("roas"), "ctr": a.get("ctr"),
             "frequencia": a.get("frequency"), "spend": a.get("spend"),
             "is_video": a.get("is_video"), "saturado": a.get("saturado")}
            for a in by_ad[:5]
        ],
        "retencao_video": {
            "agregado": ads_body.get("video_overview"),
            "top": [{"nome": v.get("nome"), "hook_rate": v.get("hook_rate"),
                     "p100_pct": v.get("p100_pct"), "avg_watch_s": v.get("avg_watch_s")}
                    for v in vids[:3]],
        },
        "publico": ads_body.get("audiencia"),
        "contexto_organico_e_loja": organico_context or "indisponível",
    }
    return json.dumps(ctx, ensure_ascii=False, indent=1)


def build_ads(ads_body: dict, organico_context: dict | None = None) -> tuple[str, dict, str]:
    """Monta (prompt, schema, cache_prefix) dos Anúncios — extraído de generate_ads() (Plan 027)."""
    prompt = (
        _ADS_SYSTEM
        + "\n\nDADOS (JSON):\n" + _ads_payload(ads_body, organico_context)
        + "\n\nProduza: (1) diagnóstico (o que funciona, o que trava/desperdiça verba — olhe "
          "fadiga por frequência, ROAS baixo e criativos saturados, e o maior gap); "
          "(2) de 10 a 15 recomendações ORDENADAS por impacto (as de impacto 'alto' primeiro "
          "e em maior número: escalar o criativo de melhor ROAS, pausar/renovar o fatigado, "
          "testar novos ângulos, ajustar público/orçamento) — quando der para estimar a "
          "verba realocada/economizada A PARTIR DOS NÚMEROS dados, preencha 'economia_projetada' "
          "(ex.: 'realoca ~R$X/período do criativo saturado'); senão omita o campo, nunca invente; "
          "(3) UMA sugestao_anuncio cruzando melhor conteúdo orgânico × campanha de melhor "
          "performance × produto campeão da loja; e (4) 1 a 2 itens em 'roteiro_anuncio' — "
          "conceitos de criativo PAGO focados em conversão: um escalando o que já funciona "
          "(melhor criativo/campanha), e, se houver candidato orgânico forte, outro transformando "
          "um reel que viralizou em anúncio. Cada roteiro: conceito, baseado_em, objetivo, "
          "publico_alvo, gancho_3s (o que prende nos 3 primeiros segundos), estrutura (beats), "
          "prova_social, oferta, cta (com chamada pro site) e produto. O roteiro deve ter gancho "
          "IMBATÍVEL nos 3s e ser CURTO (15–30s), feito para conversão — sem enrolação antes do "
          "gancho. Lembre: a peça vestida é real."
        # VOZ (_TOM_GUIA + _NARRAÇÕES) migrou para o cache_prefix (_VOZ) — Plan 016
    )
    return prompt, _ADS_SCHEMA, _VOZ


def generate_ads(ads_body: dict, organico_context: dict | None = None) -> dict:
    """Diagnóstico + recomendações + sugestão + ROTEIRO de anúncio para a página de Anúncios.
    `ads_body` = saída de ads_analyze.analyze(). Fallback factual se a IA falhar."""
    prompt, schema, cache_prefix = build_ads(ads_body, organico_context)
    parsed, reason = _call_ai(prompt, schema, 0.6, cache_prefix=cache_prefix)
    return parsed if parsed is not None else _ads_fallback(ads_body, reason)


def _ads_fallback(ads_body: dict, reason: str) -> dict:
    ov = ads_body.get("overview", {})
    camps = ads_body.get("by_campaign") or []
    ads = ads_body.get("by_ad") or []
    cands = ads_body.get("candidatos_anuncio") or []
    best = max(camps, key=lambda c: (c.get("roas") or 0), default=None)
    worst = min(camps, key=lambda c: (c.get("roas") if c.get("roas") is not None else 9e9), default=None)
    sat = next((a for a in ads if a.get("saturado")), None)

    funcionando, travando = [], []
    if best and best.get("roas"):
        funcionando.append(f"Campanha '{best.get('nome')}' com ROAS {best.get('roas')}× lidera o retorno.")
    if ov.get("ctr") is not None:
        funcionando.append(f"CTR médio da conta: {ov.get('ctr')}%.")
    if worst and (worst.get("roas") is not None) and worst is not best:
        travando.append(f"'{worst.get('nome')}' com ROAS {worst.get('roas')}× — candidata a pausar/renovar.")
    if sat:
        travando.append(f"Criativo '{sat.get('nome')}' saturado (frequência {sat.get('frequency')}×).")
    if (ov.get("frequency") or 0) >= 3:
        travando.append(f"Frequência {ov.get('frequency')}× sugere fadiga de criativo.")

    gap = "Sem dados suficientes de campanha para apontar o maior gap."
    if best and best.get("roas"):
        gap = f"Escalar a campanha de melhor ROAS ('{best.get('nome')}') com mais verba e públicos semelhantes."

    recs = []
    if best:
        recs.append({"acao": f"Escalar '{best.get('nome')}' (melhor ROAS)",
                     "justificativa": "Mais retorno por real investido; aumentar orçamento com cautela.",
                     "impacto": "alto"})
    if worst and worst is not best:
        rec = {"acao": f"Pausar/renovar '{worst.get('nome')}'",
               "justificativa": "ROAS baixo e/ou frequência alta indicam desperdício.",
               "impacto": "alto"}
        if worst.get("spend"):
            rec["economia_projetada"] = (
                f"Realoca ~R$ {worst['spend']:.2f} do período da campanha de pior ROAS "
                f"para a de melhor retorno.")
        recs.append(rec)
    recs.append({"acao": "Subir criativos novos no ângulo de maior CTR/retenção",
                 "justificativa": "Variações reduzem a fadiga e sustentam o CTR.",
                 "impacto": "médio"})

    # roteiro de anúncio factual: prioriza um candidato orgânico forte; senão a melhor campanha
    roteiro = []
    if cands:
        c0 = cands[0]
        prova = f"{int(c0.get('shares'))} compart. no orgânico" if c0.get("shares") else "Reações reais do público."
        roteiro.append({
            "conceito": "Escalar como anúncio o conteúdo que já viralizou no orgânico",
            "baseado_em": f"{c0.get('format')} (score {c0.get('score')}) — {c0.get('motivo')}",
            "objetivo": "conversão",
            "publico_alvo": "Lookalike dos compradores + remarketing 7–14 dias.",
            "gancho_3s": "Abrir com o trecho de maior retenção do conteúdo orgânico.",
            "estrutura": ["Gancho do reel que reteve", "Peça real no corpo em cena",
                          "Prova/reação do público", "Oferta + CTA pro site"],
            "prova_social": prova,
            "oferta": "(definir a oferta da semana)",
            "cta": "Compre no site — link no anúncio.",
            "produto": "Produto campeão de receita da loja (repor antes de anunciar).",
        })
    elif best:
        roteiro.append({
            "conceito": f"Escalar o ângulo da campanha de melhor ROAS ('{best.get('nome')}')",
            "baseado_em": f"Melhor ROAS ({best.get('roas')}×) no período.",
            "objetivo": "conversão",
            "publico_alvo": "Lookalike dos compradores + remarketing recente.",
            "gancho_3s": "Repetir o gancho do criativo de maior CTR.",
            "estrutura": ["Gancho de maior CTR", "Peça real no corpo", "Benefício/mensagem", "Oferta + CTA"],
            "prova_social": "Depoimentos/reações reais.",
            "oferta": "(definir a oferta da semana)",
            "cta": "Compre no site — link no anúncio.",
            "produto": "Produto campeão de receita da loja.",
        })

    return {
        "_source": "fallback",
        "_reason": reason,
        "diagnostico": {
            "funcionando": funcionando or ["Dados de anúncios coletados; análise textual via IA indisponível."],
            "travando": travando,
            "maior_gap": gap,
        },
        "recomendacoes": recs,
        "sugestao_anuncio": {
            "publico_alvo": "Lookalike dos compradores + remarketing recente (defina ao conectar a conta).",
            "angulo_criativo": "Reel testemunho na voz de mensagem (maior CTR orgânico).",
            "produto_a_empurrar": "Produto campeão de receita da loja (repor antes de anunciar).",
            "baseado_em": "Melhor campanha por ROAS × ângulo de maior CTR.",
        },
        "roteiro_anuncio": roteiro,
    }
