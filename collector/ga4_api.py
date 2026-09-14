"""
ga4_api.py — Wrapper SOMENTE-LEITURA da Google Analytics Data API (GA4). Plano 040.
Para o run DIÁRIO headless (GitHub Actions). Precisa de:
  GA4_PROPERTY_ID   — id numérico da propriedade GA4 (ex.: 328970266)
  GA4_SA_JSON       — caminho do JSON da conta de serviço (relativo a collector/), OU
  GA4_SA_JSON_B64   — o mesmo JSON em base64 (para virar Secret no Actions)

DECISÃO DE PESO (Plano 040): autenticamos com `google-auth` (só para assinar o JWT da
conta de serviço e mintar o token) e chamamos o endpoint REST `:runReport` com `requests`.
Mantém o estilo requests-only do repo e evita a árvore grpc pesada do cliente oficial
`google-analytics-data`. Escopo read-only (`analytics.readonly`).

Devolve RAW de views, sessões e usuários por página (`pagePath`), além dos canais
(`sessionDefaultChannelGroup`), por janela (7/14/30/60/90d, espelhando loja_analyze).
O cruzamento com a Loja fica em ga4_analyze.py; métricas novas são do Plano 269.
"""
from __future__ import annotations
import base64
import json
import os
import sys
import time
from pathlib import Path

import requests
from dotenv import load_dotenv

from analyze import WINDOWS

_HERE = Path(__file__).resolve()
# collector/.env é a ÚNICA fonte (Plan 043/046); override=False → secrets do ambiente vencem (Actions).
_ENV_FILE = _HERE.parent / ".env"
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=False)

PROPERTY_ID = (os.getenv("GA4_PROPERTY_ID") or "").replace("properties/", "").strip()
_SA_JSON = os.getenv("GA4_SA_JSON")
_SA_JSON_B64 = os.getenv("GA4_SA_JSON_B64")
SCOPE = "https://www.googleapis.com/auth/analytics.readonly"
_API = "https://analyticsdata.googleapis.com/v1beta"
_TIMEOUT = 60

# As janelas vêm de analyze.WINDOWS (importado acima) — o cross tem de comparar a MESMA
# janela dos dois lados. Fonte única de propósito: enquanto cada módulo tinha a sua lista,
# 14d/60d ficaram fora do loja.json e da IA por quase duas semanas sem ninguém ver.


def _sa_info() -> dict | None:
    """Carrega o dict da conta de serviço de GA4_SA_JSON (caminho) ou GA4_SA_JSON_B64."""
    if _SA_JSON_B64:
        try:
            return json.loads(base64.b64decode(_SA_JSON_B64))
        except Exception:
            return None
    if _SA_JSON:
        p = Path(_SA_JSON)
        if not p.is_absolute():
            p = _HERE.parent / p
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                return None
    return None


def has_creds() -> bool:
    return bool(PROPERTY_ID and _sa_info())


_CREDS = None


def _token() -> str | None:
    """Minta/renova o Bearer token da conta de serviço (google-auth cuida do JWT/expiração)."""
    global _CREDS
    info = _sa_info()
    if not info:
        return None
    if _CREDS is None:
        from google.oauth2 import service_account
        _CREDS = service_account.Credentials.from_service_account_info(info, scopes=[SCOPE])
    if not _CREDS.valid:
        import google.auth.transport.requests as gart
        _CREDS.refresh(gart.Request())
    return _CREDS.token


def _run_report(body: dict, *, retries: int = 4) -> dict:
    """POST properties/<id>:runReport. Tolerante: retry em rede/429; devolve {'error': ...}."""
    tok = _token()
    if not tok:
        return {"error": "sem credencial GA4"}
    url = f"{_API}/properties/{PROPERTY_ID}:runReport"
    headers = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
    backoff = 5
    data: dict = {}
    for attempt in range(retries):
        try:
            resp = requests.post(url, json=body, headers=headers, timeout=_TIMEOUT)
        except requests.RequestException as exc:
            print(f"  [ga4/rede] {exc} — retry {backoff}s", file=sys.stderr)
            # teto de 60s: sem ele o backoff exponencial numa queda de DNS levou um run
            # de 7min30s para 5h31min (medido 18/07) e atravessou o horário de retry (138)
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        if resp.status_code == 429 and attempt < retries - 1:
            print(f"  [ga4] 429 quota — retry {backoff}s", file=sys.stderr)
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        try:
            data = resp.json()
        except ValueError:
            return {"error": f"não-JSON HTTP {resp.status_code}"}
        if resp.status_code >= 400:
            msg = (data.get("error") or {}).get("message") if isinstance(data, dict) else None
            return {"error": msg or f"HTTP {resp.status_code}"}
        return data
    return data or {"error": "falha após retries"}


def _date_range(days: int) -> dict:
    """{startDate, endDate} relativo — GA4 aceita 'NdaysAgo'/'today'. N-1..hoje = N dias."""
    return {"startDate": f"{max(days - 1, 0)}daysAgo", "endDate": "today"}


def _rows(dims: list[str], metrics: list[str], dr: dict, limit: int,
          order_by: str | None = None) -> list[tuple]:
    """Roda um runReport e devolve [(dimensionValues[], metricValues[])]. Levanta em erro.
    `order_by`: nome de MÉTRICA para ordenar desc — garante que um `limit` corta a cauda,
    nunca o topo (rodada 3 do Plano 279: canal × página tem ~3.800 linhas em 30d)."""
    body = {"dimensions": [{"name": n} for n in dims],
            "metrics": [{"name": n} for n in metrics],
            "dateRanges": [dr], "limit": str(limit)}
    if order_by:
        body["orderBys"] = [{"metric": {"metricName": order_by}, "desc": True}]
    data = _run_report(body)
    if data.get("error"):
        raise RuntimeError(data["error"])
    out = []
    for r in data.get("rows", []):
        dv = [d.get("value") for d in r.get("dimensionValues", [])]
        mv = [m.get("value") for m in r.get("metricValues", [])]
        out.append((dv, mv))
    return out


def _int(v) -> int:
    try:
        return int(float(v or 0))
    except (TypeError, ValueError):
        return 0


def _pages(dr: dict, limit: int = 2000) -> list[dict]:
    # Plano 269: sessões aproximam visitas; usuários ficam disponíveis para auditoria.
    rows = _rows(["pagePath"], ["screenPageViews", "sessions", "activeUsers"], dr, limit)
    return [{"page_path": dv[0], "views": _int(mv[0]),
             "sessoes": _int(mv[1]), "usuarios": _int(mv[2])} for dv, mv in rows]


def _channels(dr: dict, limit: int = 50) -> list[dict]:
    rows = _rows(["sessionDefaultChannelGroup"], ["sessions", "screenPageViews"], dr, limit)
    return [{"channel": dv[0], "sessions": _int(mv[0]), "views": _int(mv[1])} for dv, mv in rows]


def _channel_pages(dr: dict, limit: int = 10000) -> list[dict]:
    """Canal × página (Plano 280). Sondado em 14/09/2026: 3.792 linhas em 30d por 2 tokens
    de quota. ATENÇÃO: `sessoes` aqui é "sessões que passaram por esta página" — uma sessão
    visita várias páginas, então a soma por canal NÃO fecha com `_channels` (24.821 vs 11.236
    em Paid Social, medido). Quem consome não pode somar esta coluna."""
    rows = _rows(["sessionDefaultChannelGroup", "pagePath"],
                 ["screenPageViews", "sessions", "activeUsers"], dr, limit, order_by="sessions")
    return [{"channel": dv[0], "page_path": dv[1], "views": _int(mv[0]),
             "sessoes": _int(mv[1]), "usuarios": _int(mv[2])} for dv, mv in rows]


def collect_all(windows: dict | None = None) -> dict:
    """Views por página + por canal, por janela. Tolerante: sem credencial → awaiting;
    erro → error."""
    if not has_creds():
        return {"status": "awaiting_credentials",
                "reason": "Falta GA4_PROPERTY_ID e/ou o JSON da conta de serviço (GA4_SA_JSON/_B64)."}
    windows = windows or WINDOWS
    out: dict = {"status": "ok", "property_id": PROPERTY_ID, "windows": {}}
    try:
        for label, days in windows.items():
            dr = _date_range(days)
            out["windows"][label] = {"pages": _pages(dr), "channels": _channels(dr),
                                     "channel_pages": _channel_pages(dr)}
    except RuntimeError as exc:
        return {"status": "error", "reason": str(exc)}
    return out


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--probe", action="store_true", help="autentica e imprime pagePath + canais (28d)")
    a = ap.parse_args()
    print(f"creds: {'ok' if has_creds() else 'AUSENTES'} · property={PROPERTY_ID or '—'}")
    if a.probe:
        if not has_creds():
            sys.exit(2)
        dr = _date_range(28)
        print("== pagePath (top 15, 28d) ==")
        for dv, mv in _rows(["pagePath"], ["screenPageViews", "sessions", "activeUsers"], dr, 15):
            print(f"  views={mv[0]:>7}  sessoes={mv[1]:>7}  usuarios={mv[2]:>7}  {dv[0]}")
        print("== canais (28d) ==")
        for dv, mv in _rows(["sessionDefaultChannelGroup"], ["sessions"], dr, 15):
            print(f"  {mv[0]:>7}  {dv[0]}")
