"""
ig_api.py — Wrapper somente-leitura da Instagram Graph API (graph.instagram.com).
Autentica via Instagram Graph API (graph.facebook.com) com token System User durável.
Apenas chamadas GET: perfil, insights de conta, mídia + insights, demografia, stories.
Inclui paginação e backoff respeitando o header x-app-usage / erros de rate-limit.
"""
from __future__ import annotations
import json
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests
from dotenv import load_dotenv

from segredos import mascarar

# --- Credenciais do Instagram: SOMENTE collector/.env (dashboard autossuficiente, Plan 043) ---
_HERE = Path(__file__).resolve()
_ENV_FILE = _HERE.parent / ".env"
# collector/.env é a ÚNICA fonte. Em produção/Actions o arquivo não existe (gitignored) → o
# coletor usa os secrets do ambiente (OS env), que é o comportamento correto.
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=True)

IG_ID = os.getenv("INSTAGRAM_BUSINESS_ID")
TOKEN = os.getenv("INSTAGRAM_ACCESS_TOKEN")
API_VER = os.getenv("META_API_VERSION", "v23.0")
# Instagram Graph API via Facebook Login (graph.facebook.com) — usa um token
# System User DURÁVEL (não expira nem morre com troca de senha), igual aos Anúncios.
# O nó é o mesmo IG Business id (INSTAGRAM_BUSINESS_ID); os endpoints/métricas são
# idênticos aos do graph.instagram.com (validado endpoint a endpoint).
BASE_URL = f"https://graph.facebook.com/{API_VER}"

# Limite acima do qual pausamos para não estourar o rate-limit da Meta.
_APP_USAGE_THRESHOLD = 85.0
_DEFAULT_TIMEOUT = 30


class IGError(RuntimeError):
    pass


def _check_creds() -> None:
    if not IG_ID or not TOKEN:
        raise IGError(
            "Credenciais não encontradas. Verifique collector/.env "
            "(INSTAGRAM_BUSINESS_ID / INSTAGRAM_ACCESS_TOKEN)."
        )


def _respect_app_usage(resp: requests.Response) -> None:
    """Pausa proativa quando a Meta sinaliza uso alto da cota."""
    raw = resp.headers.get("x-app-usage") or resp.headers.get("X-App-Usage")
    if not raw:
        return
    try:
        usage = json.loads(raw)
        worst = max(
            float(usage.get("call_count", 0)),
            float(usage.get("total_cputime", 0)),
            float(usage.get("total_time", 0)),
        )
        if worst >= _APP_USAGE_THRESHOLD:
            print(f"  [rate-limit] uso em {worst:.0f}% — pausando 60s")
            time.sleep(60)
    except (ValueError, TypeError):
        pass


def get(path: str, params: dict | None = None, *, retries: int = 4) -> dict:
    """GET autenticado com retry/backoff. `path` é relativo ao BASE_URL."""
    _check_creds()
    params = dict(params or {})
    params.setdefault("access_token", TOKEN)
    url = f"{BASE_URL}/{path.lstrip('/')}"

    backoff = 5
    last_err: dict | None = None
    for attempt in range(retries):
        try:
            resp = requests.get(url, params=params, timeout=_DEFAULT_TIMEOUT)
        except requests.RequestException as exc:
            # mascarar(): idem ads_api — o token do IG também vai na query (136)
            print(f"  [rede] {mascarar(exc)} — retry em {backoff}s")
            time.sleep(backoff)
            # teto de 60s: sem ele o backoff exponencial numa queda de DNS levou um run
            # de 7min30s para 5h31min (medido 18/07) e atravessou o horário de retry (138)
            backoff = min(backoff * 2, 60)
            continue

        _respect_app_usage(resp)
        try:
            data = resp.json()
        except ValueError:
            raise IGError(f"Resposta não-JSON de {url}: {resp.text[:200]}")

        if "error" in data:
            err = data["error"]
            code = err.get("code")
            # 4/17/32/613 = rate limit; 1/2 = transitório → backoff e retry
            if code in (4, 17, 32, 613, 1, 2):
                print(f"  [rate-limit/transitório] code={code} — retry em {backoff}s")
                time.sleep(backoff)
                backoff = min(backoff * 2, 60)
                last_err = err
                continue
            if code == 190:
                # Token inválido/expirado (sessão invalidada, troca de senha, revogação).
                # Não é transitório: não adianta retry — precisa de token novo.
                raise IGError(
                    f"Token do Instagram inválido/expirado (190): {err.get('message')} "
                    f"— gere um novo token e atualize o secret INSTAGRAM_ACCESS_TOKEN."
                )
            raise IGError(f"Erro Graph API ({code}): {err.get('message')}")
        return data

    raise IGError(f"Falhou após {retries} tentativas em {url}: {last_err}")


def get_safe(path: str, params: dict | None = None) -> dict | None:
    """Como get(), mas devolve None em erro (para métricas opcionais/que podem faltar)."""
    try:
        return get(path, params)
    except IGError as exc:
        print(f"  [aviso] métrica indisponível ({path}): {exc}")
        return None


def paginate(path: str, params: dict | None = None, *, max_items: int | None = None,
             stop_when=None):
    """Itera itens de um endpoint paginado seguindo paging.next.

    stop_when(item) -> True interrompe a paginação (ex.: post mais antigo que a janela).
    """
    params = dict(params or {})
    params.setdefault("access_token", TOKEN)
    url = f"{BASE_URL}/{path.lstrip('/')}"
    count = 0
    while url:
        try:
            resp = requests.get(url, params=params, timeout=_DEFAULT_TIMEOUT)
        except requests.RequestException as exc:
            print(f"  [rede] paginação {exc} — pausando 5s")
            time.sleep(5)
            continue
        _respect_app_usage(resp)
        data = resp.json()
        if "error" in data:
            raise IGError(f"Erro paginação: {data['error'].get('message')}")
        for item in data.get("data", []):
            yield item
            count += 1
            if stop_when and stop_when(item):
                return
            if max_items and count >= max_items:
                return
        url = data.get("paging", {}).get("next")
        params = {}  # a URL "next" já carrega todos os parâmetros + token


# ---- Helpers de alto nível ----------------------------------------------------

def profile() -> dict:
    return get(
        IG_ID,
        {"fields": "username,followers_count,follows_count,media_count,biography,profile_picture_url"},
    )


def account_reach() -> dict:
    """Alcance/views da conta por dia, semana e 28 dias (snapshot do dia)."""
    out: dict = {}
    for period in ("day", "week", "days_28"):
        d = get_safe(
            f"{IG_ID}/insights",
            {"metric": "reach", "period": period, "metric_type": "total_value"},
        )
        if d and d.get("data"):
            out[period] = d["data"][0].get("total_value", {}).get("value")
    # views da conta (substitui "impressions")
    dv = get_safe(
        f"{IG_ID}/insights",
        {"metric": "views", "period": "day", "metric_type": "total_value"},
    )
    if dv and dv.get("data"):
        out["views_day"] = dv["data"][0].get("total_value", {}).get("value")
    return out


def follower_count_series(days: int = 90) -> list[dict]:
    """Novos seguidores por dia (period=day), paginando em janelas <=30 dias.

    A API exige since/until; sem isso só retorna os 2 dias mais recentes (zerados).
    Retorna [{'date': 'YYYY-MM-DD', 'gain': int}] em ordem cronológica.
    Para automaticamente quando uma janela vier vazia (fim da retenção).
    """
    out: dict[str, int] = {}
    window_end = datetime.now(timezone.utc)
    remaining = days
    while remaining > 0:
        chunk = min(30, remaining)
        since = window_end - timedelta(days=chunk)
        d = get_safe(
            f"{IG_ID}/insights",
            {
                "metric": "follower_count",
                "period": "day",
                "since": int(since.timestamp()),
                "until": int(window_end.timestamp()),
            },
        )
        vals = d["data"][0].get("values", []) if (d and d.get("data")) else []
        if not vals:
            break  # acabou o histórico disponível
        added = 0
        for v in vals:
            et = (v.get("end_time") or "")[:10]
            if et and et not in out:
                out[et] = int(v.get("value") or 0)
                added += 1
        window_end = since
        remaining -= chunk
        if added == 0:
            break
    return [{"date": k, "gain": out[k]} for k in sorted(out)]


def reach_series(days: int = 30) -> list[dict]:
    """Alcance da conta por dia (série temporal). Retorna [{'date','reach'}]."""
    now = datetime.now(timezone.utc)
    since = now - timedelta(days=min(days, 30))  # reach time-series limita a ~30d/req
    d = get_safe(
        f"{IG_ID}/insights",
        {"metric": "reach", "period": "day",
         "since": int(since.timestamp()), "until": int(now.timestamp())},
    )
    out = []
    if d and d.get("data"):
        for v in d["data"][0].get("values", []):
            et = (v.get("end_time") or "")[:10]
            if et:
                out.append({"date": et, "reach": int(v.get("value") or 0)})
    return out


def demographics() -> dict:
    """Demografia de seguidores por idade, gênero e cidade (point-in-time)."""
    out: dict = {}
    for bk in ("age", "gender", "city"):
        d = get_safe(
            f"{IG_ID}/insights",
            {
                "metric": "follower_demographics",
                "period": "lifetime",
                "metric_type": "total_value",
                "breakdown": bk,
            },
        )
        results = None
        if d and d.get("data"):
            tv = d["data"][0].get("total_value", {})
            brks = tv.get("breakdowns", [])
            if brks:
                results = {
                    "·".join(r.get("dimension_values", [])): r.get("value")
                    for r in brks[0].get("results", [])
                }
        out[bk] = results  # None = lacuna (indisponível)
    return out


def stories() -> list[dict]:
    """Stories ativos com insights (expiram em 24h — por isso snapshot diário)."""
    d = get_safe(f"{IG_ID}/stories", {"fields": "id,media_type,timestamp,permalink"})
    items = (d or {}).get("data", [])
    metrics = "reach,views,replies,total_interactions"
    for st in items:
        ins = get_safe(f"{st['id']}/insights", {"metric": metrics})
        st["insights"] = _flatten_insights(ins)
    return items


def _flatten_insights(payload: dict | None) -> dict:
    """Converte a resposta de /insights em {metric: value}."""
    out: dict = {}
    if not payload:
        return out
    for m in payload.get("data", []):
        name = m.get("name")
        if "total_value" in m:
            out[name] = m["total_value"].get("value")
        elif m.get("values"):
            out[name] = m["values"][0].get("value")
    return out


# Campos básicos de cada mídia (sem chamada de insights)
MEDIA_FIELDS = (
    "id,caption,media_type,media_product_type,timestamp,permalink,"
    "thumbnail_url,media_url,like_count,comments_count"
)

# Métricas de insights por tipo de mídia
_FEED_METRICS = "reach,likes,comments,saved,shares,total_interactions,views"
_REELS_METRICS = (
    "reach,views,likes,comments,saved,shares,total_interactions,"
    "ig_reels_avg_watch_time,ig_reels_video_view_total_time"
)


def media_insights(media_id: str, product_type: str) -> dict:
    metrics = _REELS_METRICS if product_type == "REELS" else _FEED_METRICS
    ins = get_safe(f"{media_id}/insights", {"metric": metrics})
    return _flatten_insights(ins)
