"""
ads_analyze.py — Transforma o RAW de ads_api.collect_all() no esquema consumido por
web/anuncios.html (sem rede). Calcula ROAS, resultados, e o público em percentuais.
"""
from __future__ import annotations

_AGE_ORDER = ["13-17", "18-24", "25-34", "35-44", "45-54", "55-64", "65+"]


def _bucket_placement(pp: str) -> str:
    """Agrupa platform_position em poucos baldes limpos."""
    pp = (pp or "").lower()
    if "stories" in pp or pp == "story":
        return "Stories"
    if "reels" in pp:
        return "Reels"
    if "explore" in pp:
        return "Explore"
    if "feed" in pp:
        return "Feed"
    return "Outros"


def _num(x, default=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return default


def _roas(row) -> float | None:
    pr = row.get("purchase_roas")
    if isinstance(pr, list) and pr:
        return round(_num(pr[0].get("value")), 2)
    # fallback: action_values (purchase) / spend
    spend = _num(row.get("spend"))
    if spend and isinstance(row.get("action_values"), list):
        for a in row["action_values"]:
            if "purchase" in (a.get("action_type") or ""):
                return round(_num(a.get("value")) / spend, 2)
    return None


def _results(row) -> int:
    acts = row.get("actions")
    if isinstance(acts, list):
        for a in acts:
            t = a.get("action_type") or ""
            if t in ("purchase", "offsite_conversion.fb_pixel_purchase", "omni_purchase"):
                return int(_num(a.get("value")))
    return 0


def _overview(row) -> dict:
    spend = _num(row.get("spend"))
    results = _results(row)
    return {
        "spend": round(spend, 2),
        "impressions": int(_num(row.get("impressions"))),
        "clicks": int(_num(row.get("clicks"))),
        "ctr": round(_num(row.get("ctr")), 2),
        "cpc": round(_num(row.get("cpc")), 2),
        "cpm": round(_num(row.get("cpm")), 2),
        "reach": int(_num(row.get("reach"))),
        "frequency": round(_num(row.get("frequency")), 2),
        "roas": _roas(row),
        "results": results,
        "cpr": round(spend / results, 2) if results else None,
    }


def _campaign(row, status_by_id) -> dict:
    cid = row.get("campaign_id")
    return {
        "nome": row.get("campaign_name") or "(campanha)",
        "status": status_by_id.get(cid, "—"),
        "spend": round(_num(row.get("spend")), 2),
        "impressions": int(_num(row.get("impressions"))),
        "ctr": round(_num(row.get("ctr")), 2),
        "cpc": round(_num(row.get("cpc")), 2),
        "cpm": round(_num(row.get("cpm")), 2),
        "reach": int(_num(row.get("reach"))),
        "frequency": round(_num(row.get("frequency")), 2),
        "roas": _roas(row),
    }


def _pct_by(rows, key_field) -> dict:
    """Distribui impressões por dimensão e converte em % (inteiro)."""
    tot = sum(_num(r.get("impressions")) for r in rows) or 1
    out = {}
    for r in rows:
        k = r.get(key_field) or "?"
        out[k] = out.get(k, 0) + _num(r.get("impressions"))
    return {k: round(v / tot * 100) for k, v in out.items()}


def analyze(raw: dict) -> dict:
    status_by_id = raw.get("campaign_status", {})
    overview = _overview(raw.get("raw_overview", {}))
    by_campaign = sorted(
        [_campaign(r, status_by_id) for r in raw.get("raw_campaigns", [])],
        key=lambda c: c["spend"], reverse=True,
    )
    trend = [{"date": r.get("date_start"), "spend": round(_num(r.get("spend")), 2),
              "ctr": round(_num(r.get("ctr")), 2)}
             for r in raw.get("raw_trend", []) if r.get("date_start")]

    age = _pct_by(raw.get("raw_age", []), "age")
    age = {k: age[k] for k in _AGE_ORDER if k in age} or age
    gender_raw = _pct_by(raw.get("raw_gender", []), "gender")
    gender = {("F" if k == "female" else "M" if k == "male" else "U"): v
              for k, v in gender_raw.items()}
    # placement: agrega impressões por balde, converte em % e ordena (sem 0%)
    plc_imps = {}
    for r in raw.get("raw_placement", []):
        b = _bucket_placement(r.get("platform_position"))
        plc_imps[b] = plc_imps.get(b, 0) + _num(r.get("impressions"))
    plc_tot = sum(plc_imps.values()) or 1
    placement = {k: round(v / plc_tot * 100)
                 for k, v in sorted(plc_imps.items(), key=lambda x: x[1], reverse=True)
                 if round(v / plc_tot * 100) > 0}

    return {
        "currency": "BRL",
        "period": raw.get("period", "últimos 30 dias"),
        "account": raw.get("account", {}),
        "overview": overview,
        "by_campaign": by_campaign,
        "trend": trend,
        "audiencia": {"age": age, "gender": gender, "placement": placement},
    }
