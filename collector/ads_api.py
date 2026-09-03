"""
ads_api.py — Wrapper SOMENTE-LEITURA da Meta Marketing API (graph.facebook.com).
Para o run DIÁRIO headless (GitHub Actions). Precisa de:
  ADS_ACCESS_TOKEN  — token com escopo ads_read (idealmente System User, sem expirar)
  ADS_ACCOUNT_ID    — id da conta de anúncios (com ou sem prefixo 'act_')
  META_API_VERSION  — opcional (default v23.0)

O conector Meta do claude.ai (interativo) NÃO roda aqui — por isso o token próprio.
Devolve RAW de insights; o shape final fica em ads_analyze.py.
"""
from __future__ import annotations
import json
import os
import re
import sys
import time
from datetime import date, timedelta
from pathlib import Path

import requests
from dotenv import load_dotenv

from segredos import mascarar

_HERE = Path(__file__).resolve()
# collector/.env é a ÚNICA fonte (Plan 043); override=False → secrets do ambiente vencem (Actions).
_ENV_FILE = _HERE.parent / ".env"
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=False)

TOKEN = os.getenv("ADS_ACCESS_TOKEN")
_ACCT = (os.getenv("ADS_ACCOUNT_ID") or "").replace("act_", "").strip()
API_VER = os.getenv("META_API_VERSION", "v23.0")
BASE = f"https://graph.facebook.com/{API_VER}"
_TIMEOUT = 60

_INSIGHT_FIELDS = ("spend,impressions,clicks,ctr,cpc,cpm,reach,frequency,"
                   "actions,action_values,purchase_roas")

# Nível de ANÚNCIO (criativo individual): performance + retenção de vídeo + rankings de
# qualidade. Vídeo só vem para criativos de vídeo; rankings vêm "UNKNOWN" com baixo volume.
_AD_FIELDS = ("ad_id,ad_name,adset_id,adset_name,campaign_name,"
              "spend,impressions,clicks,ctr,cpc,cpm,reach,frequency,"
              "actions,action_values,purchase_roas,"
              "quality_ranking,engagement_rate_ranking,conversion_rate_ranking,"
              "video_p25_watched_actions,video_p50_watched_actions,"
              "video_p75_watched_actions,video_p100_watched_actions,"
              "video_avg_time_watched_actions,video_play_actions,"
              "video_thruplay_watched_actions")


def has_creds() -> bool:
    return bool(TOKEN and _ACCT)


def _get(path: str, params: dict, *, retries: int = 4):
    url = f"{BASE}/{path.lstrip('/')}"
    p = dict(params or {})
    p["access_token"] = TOKEN
    backoff = 5
    for attempt in range(retries):
        try:
            resp = requests.get(url, params=p, timeout=_TIMEOUT)
        except requests.RequestException as exc:
            # mascarar(): o token vai na query string (linha acima), e str(exc)
            # carrega a URL inteira — sem isto o token cai em claro no log (136)
            print(f"  [rede] {mascarar(exc)} — retry {backoff}s", file=sys.stderr)
            # teto de 60s: sem ele o backoff exponencial numa queda de DNS levou um run
            # de 7min30s para 5h31min (medido 18/07) e atravessou o horário de retry (138)
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        try:
            data = resp.json()
        except ValueError:
            return {"error": {"message": f"não-JSON HTTP {resp.status_code}"}}
        err = data.get("error")
        if err:
            code = err.get("code")
            if code in (1, 2, 4, 17, 32, 613) and attempt < retries - 1:  # transitório/rate
                print(f"  [transitório] code={code} — retry {backoff}s", file=sys.stderr)
                time.sleep(backoff); backoff = min(backoff * 2, 60); continue
            return data
        return data
    # Todas as tentativas caíram no except de rede: `data` nunca foi atribuída e o
    # `return data` cru levantava UnboundLocalError — erro enganoso, parece bug de
    # código e é queda de DNS (visto no log de 18/07). Devolve erro nomeado. (138)
    return {"error": {"message": f"rede indisponível após {retries} tentativas"}}


# Presets que a Graph API realmente aceita em date_preset (subset que o painel usa).
# "last_60d" NÃO existe: a lista da Meta pula de last_30d para last_90d. Pedir last_60d
# devolve HTTP 400 / code 100, `_insights` levanta RuntimeError, `collect_all` responde
# status=error e o loop de janelas do collect.py dava `continue` mudo — a janela de 60
# dias sumia do ads.json sem UMA linha de log, com status "ok" e reason null.
_PRESETS_META = {"today", "yesterday", "last_3d", "last_7d", "last_14d",
                 "last_28d", "last_30d", "last_90d", "this_month", "last_month", "maximum"}


def _periodo(date_preset: str) -> dict:
    """Parâmetro de período para a Graph API a partir do rótulo da janela.

    Preset suportado passa direto; janela sem preset (o caso do 60d) vira `time_range`
    explícito com a MESMA semântica dos presets da Meta: termina ONTEM, não hoje —
    o dia corrente é parcial e contaminaria a comparação entre janelas."""
    if date_preset in _PRESETS_META:
        return {"date_preset": date_preset}
    m = re.fullmatch(r"last_(\d+)d", date_preset or "")
    if not m:
        raise RuntimeError(f"janela de anúncios desconhecida: {date_preset!r}")
    dias = int(m.group(1))
    until = date.today() - timedelta(days=1)
    since = until - timedelta(days=dias - 1)
    return {"time_range": json.dumps({"since": since.isoformat(), "until": until.isoformat()})}


def _insights(extra: dict) -> list[dict]:
    params = {"fields": _INSIGHT_FIELDS}
    params.update(extra)
    out, data = [], _get(f"act_{_ACCT}/insights", params)
    if data.get("error"):
        raise RuntimeError(data["error"].get("message"))
    out.extend(data.get("data", []))
    # paginação simples
    nxt = (data.get("paging") or {}).get("next")
    guard = 0
    while nxt and guard < 20:
        try:
            r = requests.get(nxt, timeout=_TIMEOUT).json()
        except Exception as exc:
            # Truncar em silêncio some com campanha do ads.json mantendo status ok —
            # subnotifica gasto e resultado na janela. Levanta RuntimeError porque é a
            # convenção que esta própria função já usa na 1ª página (linha ~119) e que
            # os dois call sites já tratam: o bloco "Essenciais" devolve
            # {"status": "error"} e o _safe() registra e segue. (plano 178)
            raise RuntimeError(f"paginação de insights interrompida: {exc}") from exc
        out.extend(r.get("data", []))
        nxt = (r.get("paging") or {}).get("next")
        guard += 1
    return out


# Plano 243 — cache de PROCESSO para o que NÃO varia por janela de tempo.
# collect.py chama collect_all() 5× no mesmo run (7/14/30/60/90d), mas duas destas
# leituras não recebem `periodo` nenhum: o status das campanhas e o mapa de thumbnails
# dos criativos são idênticos nas cinco. O de criativos ainda pagina até 60 páginas
# (Plano 261),
# então era a repetição mais cara.
# Guarda SÓ sucesso: resultado vazio (falha da API, ou conta sem anúncios) não entra no
# cache e a janela seguinte tenta de novo — é exatamente o comportamento de hoje.
# Cachear uma falha transformaria um erro momentâneo em cinco janelas sem dado.
_POR_RUN: dict = {}


def _status_campanhas() -> dict:
    """id da campanha -> effective_status. Uma vez por processo (ver _POR_RUN)."""
    if _POR_RUN.get("status_campanhas"):
        return _POR_RUN["status_campanhas"]
    st = _get(f"act_{_ACCT}/campaigns", {"fields": "id,name,effective_status", "limit": 200})
    out = {c["id"]: c.get("effective_status") for c in st.get("data", [])}
    if out:
        _POR_RUN["status_campanhas"] = out
    return out


def _creatives_por_run() -> dict:
    """_creatives() uma vez por processo (ver _POR_RUN)."""
    if _POR_RUN.get("creatives"):
        return _POR_RUN["creatives"]
    out = _creatives()
    if out:
        _POR_RUN["creatives"] = out
    return out


def _creatives() -> dict:
    """Mapa ad_id -> thumbnail (chamada de OBJETO, não-insights). Tolerante:
    se falhar, devolve {} e os criativos aparecem com placeholder no front."""
    out: dict[str, str] = {}
    # Plano 261: 03/09/2026 a Meta passou a recusar `limit=200` com `creative{}`
    # aninhado ('Please reduce the amount of data') — 0 thumbnails em produção por
    # dias, em silêncio (tolerante por desenho).
    data = {}
    for limite in (50, 20):
        data = _get(f"act_{_ACCT}/ads",
                    {"fields": "id,name,creative{thumbnail_url,image_url,video_id}",
                     "limit": limite})
        erro = data.get("error")
        if not erro:
            break
        mensagem = str(erro.get("message") or "")
        if "reduce the amount" in mensagem.lower():
            continue
        print(f"  [ads] criativos indisponíveis: {mensagem}", file=sys.stderr)
        return out
    if data.get("error"):
        print(f"  [ads] criativos indisponíveis: {data['error'].get('message')}", file=sys.stderr)
        return out
    rows = list(data.get("data", []))
    nxt = (data.get("paging") or {}).get("next")
    guard = 0
    while nxt and guard < 60:
        try:
            r = requests.get(nxt, timeout=_TIMEOUT).json()
        except Exception as exc:
            # Tolerante de propósito (thumbnail, não dinheiro): ao contrário de
            # _insights, aqui NÃO levanta — abortaria as 7 janelas de run_ads por uma
            # falha decorativa. Só deixa rastro do truncamento (plano 178).
            print(f"  [ads] paginação de criativos interrompida: {exc}", file=sys.stderr)
            break
        rows.extend(r.get("data", []))
        nxt = (r.get("paging") or {}).get("next")
        guard += 1
    for ad in rows:
        cr = ad.get("creative") or {}
        thumb = cr.get("thumbnail_url") or cr.get("image_url")
        if ad.get("id") and thumb:
            out[ad["id"]] = thumb
    return out


def collect_all(date_preset: str = "last_30d") -> dict:
    """Coleta insights da conta para a página de Anúncios. Tolerante: devolve
    status awaiting/error em vez de levantar quando faltar credencial."""
    if not has_creds():
        return {"status": "awaiting_credentials",
                "reason": "Falta ADS_ACCESS_TOKEN (ads_read) e/ou ADS_ACCOUNT_ID."}
    # UM lugar decide o período e todas as 7 chamadas abaixo o espalham com **periodo.
    # Quando cada chamada montava o seu {"date_preset": ...}, bastava uma escapar para o
    # breakdown voltar vazio (são tolerantes) e a janela aparecer no painel sem público
    # nem criativos, parecendo dado real.
    try:
        periodo = _periodo(date_preset)
    except RuntimeError as exc:
        return {"status": "error", "reason": str(exc)}
    # Essenciais: se falharem, devolve erro (o pipeline preserva o último bom).
    try:
        overview = (_insights({**periodo, "level": "account"}) or [{}])
        campaigns = _insights({**periodo, "level": "campaign",
                               "fields": _INSIGHT_FIELDS + ",campaign_id,campaign_name"})
        trend = _insights({**periodo, "level": "account",
                           "time_increment": "1", "fields": "spend,ctr"})
        # Plano 243: não depende de `periodo` — uma vez por processo, não uma por janela.
        status_by_id = _status_campanhas()
    except RuntimeError as exc:
        return {"status": "error", "reason": str(exc)}

    # Opcionais (público): tolerantes — um breakdown falhar NÃO derruba o pull.
    def _safe(extra):
        try:
            return _insights(extra)
        except RuntimeError as exc:
            print(f"  [ads] breakdown indisponível: {exc}", file=sys.stderr)
            return []
    age = _safe({**periodo, "level": "account", "breakdowns": "age", "fields": "impressions"})
    gender = _safe({**periodo, "level": "account", "breakdowns": "gender", "fields": "impressions"})
    # platform_position SÓ é válido junto com publisher_platform na Graph API.
    placement = _safe({**periodo, "level": "account",
                       "breakdowns": "publisher_platform,platform_position", "fields": "impressions"})

    # Nível de ANÚNCIO (criativo) + retenção de vídeo + rankings — tolerante.
    ads_rows = _safe({**periodo, "level": "ad",
                      "fields": _AD_FIELDS, "limit": 200})
    # Thumbnails dos criativos (chamada de objeto separada, tolerante).
    # Plano 243/261: idem — mesmo mapa nas 5 janelas, e esta é a que pagina até 60 páginas.
    thumbs = _creatives_por_run()

    ov = overview[0] if overview else {}
    ds, de = ov.get("date_start"), ov.get("date_stop")
    # O texto vinha cravado em "últimos 30 dias" para TODAS as janelas — a aba de Anúncios
    # exibia "últimos 30 dias" com números de 7d/14d/90d. Deriva do próprio rótulo.
    m = re.fullmatch(r"last_(\d+)d", date_preset or "")
    rotulo = f"últimos {m.group(1)} dias" if m else (date_preset or "período")
    period = f"{rotulo} ({ds} – {de})" if ds and de else rotulo
    return {
        "status": "ok",
        "account": {"ad_account_id": _ACCT},
        "period": period,
        "raw_overview": ov,
        "raw_campaigns": campaigns,
        "campaign_status": status_by_id,
        "raw_trend": trend,
        "raw_age": age,
        "raw_gender": gender,
        "raw_placement": placement,
        "raw_ads": ads_rows,
        "thumb_by_ad_id": thumbs,
    }


if __name__ == "__main__":
    import json
    print(f"creds: {'ok' if has_creds() else 'AUSENTES'} · acct={_ACCT or '—'}")
    if has_creds():
        print(json.dumps(collect_all(), ensure_ascii=False, indent=2)[:1500])
