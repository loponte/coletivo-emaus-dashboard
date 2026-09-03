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
    spend = _num(row.get("spend"))
    results = _results(row)
    return {
        "campaign_id": cid,
        "nome": row.get("campaign_name") or "(campanha)",
        "status": status_by_id.get(cid, "—"),
        "spend": round(spend, 2),
        "impressions": int(_num(row.get("impressions"))),
        "ctr": round(_num(row.get("ctr")), 2),
        "cpc": round(_num(row.get("cpc")), 2),
        "cpm": round(_num(row.get("cpm")), 2),
        "reach": int(_num(row.get("reach"))),
        "frequency": round(_num(row.get("frequency")), 2),
        "roas": _roas(row),
        "results": results,
        "cpr": round(spend / results, 2) if results else None,
    }


def _pct_by(rows, key_field) -> dict:
    """Distribui impressões por dimensão e converte em % (inteiro)."""
    tot = sum(_num(r.get("impressions")) for r in rows) or 1
    out = {}
    for r in rows:
        k = r.get(key_field) or "?"
        out[k] = out.get(k, 0) + _num(r.get("impressions"))
    return {k: round(v / tot * 100) for k, v in out.items()}


# ---- nível de ANÚNCIO (criativo) + retenção de vídeo ----
def _sum_actions(arr) -> float:
    """Soma os values de um campo de ação no formato [{action_type, value}]."""
    if not isinstance(arr, list):
        return 0.0
    return sum(_num(a.get("value")) for a in arr)


def _clean_rank(v):
    """Ranking de qualidade: 'UNKNOWN'/vazio → None (esconde o badge no front)."""
    if not v or str(v).upper() == "UNKNOWN":
        return None
    return v


def _has_video(row) -> bool:
    return bool(_sum_actions(row.get("video_play_actions"))
                or _sum_actions(row.get("video_thruplay_watched_actions"))
                or _sum_actions(row.get("video_p25_watched_actions")))


def _ad(row, thumb, avg_roas) -> dict:
    spend = _num(row.get("spend"))
    results = _results(row)
    roas = _roas(row)
    freq = round(_num(row.get("frequency")), 2)
    # Plano 261: 2,5 é o mesmo limiar do âmbar em `_freqCol` (app-anuncios.js);
    # 3,5 nunca disparava (máx. 2,96 em 30d em 03/09/2026).
    saturado = freq >= 2.5 and (roas is None or (avg_roas is not None and roas < avg_roas))
    return {
        "ad_id": row.get("ad_id"),
        "nome": row.get("ad_name") or "(anúncio)",
        "campanha": row.get("campaign_name") or "—",
        "adset": row.get("adset_name"),
        "thumbnail": thumb,
        "spend": round(spend, 2),
        "impressions": int(_num(row.get("impressions"))),
        "ctr": round(_num(row.get("ctr")), 2),
        "cpc": round(_num(row.get("cpc")), 2),
        "cpm": round(_num(row.get("cpm")), 2),
        "reach": int(_num(row.get("reach"))),
        "frequency": freq,
        "roas": roas,
        "results": results,
        "cpr": round(spend / results, 2) if results else None,
        "quality_ranking": _clean_rank(row.get("quality_ranking")),
        "engagement_rate_ranking": _clean_rank(row.get("engagement_rate_ranking")),
        "conversion_rate_ranking": _clean_rank(row.get("conversion_rate_ranking")),
        "is_video": _has_video(row),
        "saturado": saturado,
    }


def _video(row, thumb) -> dict:
    plays = _sum_actions(row.get("video_play_actions"))
    thru = _sum_actions(row.get("video_thruplay_watched_actions"))
    p25 = _sum_actions(row.get("video_p25_watched_actions"))
    p50 = _sum_actions(row.get("video_p50_watched_actions"))
    p75 = _sum_actions(row.get("video_p75_watched_actions"))
    p100 = _sum_actions(row.get("video_p100_watched_actions"))
    avg_s = _sum_actions(row.get("video_avg_time_watched_actions"))
    impr = _num(row.get("impressions"))
    base_hook = thru or plays           # thruplay preferido; senão plays
    denom = plays or p25 or 1           # denominador do funil de retenção
    pct = lambda x: round(x / denom * 100) if denom else 0
    return {
        "ad_id": row.get("ad_id"),
        "nome": row.get("ad_name") or "(anúncio)",
        "thumbnail": thumb,
        "impressions": int(impr),
        "plays_3s": int(plays),
        "thruplay": int(thru),
        "hook_rate": round(base_hook / impr * 100, 1) if impr else 0.0,
        "p25": int(p25), "p50": int(p50), "p75": int(p75), "p100": int(p100),
        "p25_pct": pct(p25), "p50_pct": pct(p50), "p75_pct": pct(p75), "p100_pct": pct(p100),
        "avg_watch_s": round(avg_s, 1),
    }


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

    # ---- nível de anúncio (criativos) + retenção de vídeo ----
    MIN_IMPR = 1000                      # mín. de impressões antes de ranquear (evita ruído)
    thumbs = raw.get("thumb_by_ad_id") or {}
    ad_rows = [r for r in (raw.get("raw_ads") or []) if r.get("ad_id")]
    _rvals = [x for x in (_roas(r) for r in ad_rows) if x is not None]
    avg_roas = round(sum(_rvals) / len(_rvals), 2) if _rvals else None
    by_ad = sorted(
        [_ad(r, thumbs.get(r.get("ad_id")), avg_roas) for r in ad_rows],
        key=lambda a: (a["impressions"] >= MIN_IMPR, a["roas"] if a["roas"] is not None else -1),
        reverse=True,
    )
    all_videos = [v for v in (_video(r, thumbs.get(r.get("ad_id"))) for r in ad_rows)
                  if v["plays_3s"] or v["thruplay"] or v["p25"]]
    # filtra ruído: só vídeos com volume mínimo (senão hook/funil viram estatística de poucos plays)
    videos = [v for v in all_videos if v["impressions"] >= MIN_IMPR] or all_videos
    videos.sort(key=lambda v: v["hook_rate"], reverse=True)
    tot_impr = sum(v["impressions"] for v in videos)
    tot_thru = sum(v["thruplay"] or v["plays_3s"] for v in videos)
    tot_plays = sum(v["plays_3s"] for v in videos)
    tot_p100 = sum(v["p100"] for v in videos)
    video_overview = {
        "hook_rate": round(tot_thru / tot_impr * 100, 1) if tot_impr else 0.0,
        "p100_pct": round(tot_p100 / tot_plays * 100) if tot_plays else 0,
        "avg_watch_s": round(sum(v["avg_watch_s"] for v in videos) / len(videos), 1) if videos else 0.0,
        "video_ads": len(videos),
    }

    return {
        "currency": "BRL",
        "period": raw.get("period", "últimos 30 dias"),
        "account": raw.get("account", {}),
        "overview": overview,
        "by_campaign": by_campaign,
        "by_ad": by_ad,
        "video": videos,
        "video_overview": video_overview,
        "trend": trend,
        "audiencia": {"age": age, "gender": gender, "placement": placement},
    }
