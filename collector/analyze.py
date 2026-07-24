"""
analyze.py — Métricas derivadas a partir da mídia coletada.
Calcula, por janela (7/14/30/60/90d): totais, taxa de engajamento, variação vs.
período anterior, agregados por formato, top/bottom e mapa dia×hora.
Sem chamadas de rede — opera sobre os dados já coletados.
"""
from __future__ import annotations
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
    _TZ = ZoneInfo("America/Sao_Paulo")
except Exception:  # fallback se tzdata não estiver presente
    _TZ = timezone(timedelta(hours=-3))

WINDOWS = {"7d": 7, "14d": 14, "30d": 30, "60d": 60, "90d": 90}
WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]


def _fmt_label(media: dict) -> str:
    """Normaliza o formato: Reels / Carrossel / Imagem."""
    pt = media.get("media_product_type")
    mt = media.get("media_type")
    if pt == "REELS" or mt == "VIDEO":
        return "Reels"
    if mt == "CAROUSEL_ALBUM":
        return "Carrossel"
    return "Imagem"


def _parse_ts(ts: str) -> datetime:
    # Ex.: "2026-06-17T15:45:15+0000"
    return datetime.strptime(ts, "%Y-%m-%dT%H:%M:%S%z").astimezone(_TZ)


def _eng(media: dict) -> int:
    ins = media.get("insights", {})
    if ins.get("total_interactions") is not None:
        return int(ins["total_interactions"])
    return sum(
        int(ins.get(k, 0) or 0) for k in ("likes", "comments", "saved", "shares")
    )


def _reach(media: dict) -> int:
    return int(media.get("insights", {}).get("reach", 0) or 0)


def _views(media: dict) -> int:
    return int(media.get("insights", {}).get("views", 0) or 0)


def _eng_rate(media: dict) -> float:
    r = _reach(media)
    return (_eng(media) / r) if r else 0.0


def _hypothesis(media: dict) -> str:
    """Hipótese factual (não-IA) do desempenho, baseada nas métricas do post."""
    ins = media.get("insights", {})
    bits = []
    saved = int(ins.get("saved", 0) or 0)
    shares = int(ins.get("shares", 0) or 0)
    reach = _reach(media)
    views = _views(media)
    fmt = _fmt_label(media)
    if reach and shares / reach > 0.02:
        bits.append("alta taxa de compartilhamento (conteúdo que as pessoas repassam)")
    if reach and saved / reach > 0.02:
        bits.append("muitos salvamentos (conteúdo de referência/utilidade)")
    if fmt == "Reels" and views and reach and views / reach > 2.5:
        bits.append("forte recirculação no Reels (replays/explore)")
    if not bits:
        bits.append("engajamento dentro do padrão para o formato")
    return "; ".join(bits)


def _media_card(media: dict) -> dict:
    ins = media.get("insights", {})
    return {
        "id": media.get("id"),
        "permalink": media.get("permalink"),
        "thumbnail": media.get("thumbnail_url") or media.get("media_url"),
        "format": _fmt_label(media),
        "timestamp": media.get("timestamp"),
        "date_label": _parse_ts(media["timestamp"]).strftime("%d/%m/%Y")
        if media.get("timestamp") else None,
        "caption": (media.get("caption") or "")[:140],
        "reach": _reach(media),
        "views": _views(media),
        "engagement": _eng(media),
        "eng_rate": round(_eng_rate(media) * 100, 2),
        "likes": int(ins.get("likes", 0) or 0),
        "comments": int(ins.get("comments", 0) or 0),
        "saved": int(ins.get("saved", 0) or 0),
        "shares": int(ins.get("shares", 0) or 0),
        "avg_watch_time": ins.get("ig_reels_avg_watch_time"),
        "duration_s": media.get("duration_s"),
        "pct_watched": _pct_watched(media),
        "hypothesis": _hypothesis(media),
    }


def _pct_watched(media: dict) -> float | None:
    """% médio assistido = tempo médio (ms→s) / duração do vídeo. None se faltar dado."""
    awt = media.get("insights", {}).get("ig_reels_avg_watch_time")
    dur = media.get("duration_s")
    if awt and dur:
        return round((awt / 1000) / dur * 100, 1)
    return None


def _window_slice(media_list, days, now):
    start = now - timedelta(days=days)
    prev_start = now - timedelta(days=days * 2)
    cur, prev = [], []
    for m in media_list:
        if not m.get("timestamp") or not m.get("insights"):
            continue
        t = _parse_ts(m["timestamp"])
        if t >= start:
            cur.append(m)
        elif prev_start <= t < start:
            prev.append(m)
    return cur, prev


def _pct_delta(cur, prev):
    if not prev:
        return None
    return round((cur - prev) / prev * 100, 1)


def _aggregate(media):
    """Totais de um conjunto de mídias."""
    if not media:
        return {"posts": 0, "reach": 0, "views": 0, "engagement": 0, "eng_rate": 0.0}
    reach = sum(_reach(m) for m in media)
    eng = sum(_eng(m) for m in media)
    return {
        "posts": len(media),
        "reach": reach,
        "views": sum(_views(m) for m in media),
        "engagement": eng,
        "eng_rate": round((eng / reach * 100), 2) if reach else 0.0,
    }


def _by_format(media):
    out = {}
    for m in media:
        f = _fmt_label(m)
        b = out.setdefault(f, {"posts": 0, "reach": 0, "engagement": 0})
        b["posts"] += 1
        b["reach"] += _reach(m)
        b["engagement"] += _eng(m)
    for f, b in out.items():
        b["avg_reach"] = round(b["reach"] / b["posts"]) if b["posts"] else 0
        b["eng_rate"] = round(b["engagement"] / b["reach"] * 100, 2) if b["reach"] else 0.0
    return out


def _daily_series(media):
    """Agrega TODOS os posts da janela por dia de publicação."""
    by = {}
    for m in media:
        if not m.get("timestamp"):
            continue
        d = _parse_ts(m["timestamp"]).strftime("%Y-%m-%d")
        b = by.setdefault(d, {"reach": 0, "views": 0, "engagement": 0, "posts": 0})
        b["reach"] += _reach(m)
        b["views"] += _views(m)
        b["engagement"] += _eng(m)
        b["posts"] += 1
    out = []
    for d in sorted(by):
        b = by[d]
        out.append({
            "date": d,
            "reach": b["reach"],
            "views": b["views"],
            "engagement": b["engagement"],
            "posts": b["posts"],
            "eng_rate": round(b["engagement"] / b["reach"] * 100, 2) if b["reach"] else 0.0,
        })
    return out


def _heatmap(media):
    """Alcance médio por dia-da-semana × faixa de hora."""
    grid = {}
    for m in media:
        if not m.get("timestamp"):
            continue
        t = _parse_ts(m["timestamp"])
        key = (t.weekday(), t.hour)
        cell = grid.setdefault(key, {"reach": 0, "eng": 0, "n": 0})
        cell["reach"] += _reach(m)
        cell["eng"] += _eng(m)
        cell["n"] += 1
    cells = []
    for (wd, hr), c in grid.items():
        cells.append({
            "weekday": wd,
            "weekday_label": WEEKDAYS[wd],
            "hour": hr,
            "avg_reach": round(c["reach"] / c["n"]),
            "avg_eng": round(c["eng"] / c["n"]),
            "posts": c["n"],
        })
    return cells


def _best_time(cells):
    if not cells:
        return None
    best = max(cells, key=lambda c: c["avg_reach"])
    return {"weekday_label": best["weekday_label"], "hour": best["hour"],
            "avg_reach": best["avg_reach"]}


def _low_performers(media, agg):
    """Posts abaixo da média de alcance e os padrões que têm em comum."""
    if not media:
        return {"items": [], "patterns": []}
    avg_reach = agg["reach"] / agg["posts"] if agg["posts"] else 0
    low = [m for m in media if _reach(m) < avg_reach * 0.6]
    low.sort(key=_reach)
    # padrões comuns (factuais)
    patterns = []
    if low:
        from collections import Counter
        fmt_count = Counter(_fmt_label(m) for m in low)
        dom_fmt, dom_n = fmt_count.most_common(1)[0]
        patterns.append(
            f"{dom_n}/{len(low)} dos posts fracos são do formato {dom_fmt}"
        )
        hours = [_parse_ts(m["timestamp"]).hour for m in low if m.get("timestamp")]
        if hours:
            avg_h = round(sum(hours) / len(hours))
            patterns.append(f"publicados em média por volta das {avg_h}h")
        no_video_watch = [m for m in low if _fmt_label(m) == "Reels"
                          and (m.get("insights", {}).get("ig_reels_avg_watch_time") or 0) < 5000]
        if no_video_watch:
            patterns.append(
                f"{len(no_video_watch)} Reels com tempo médio de exibição baixo (<5s)"
            )
    return {
        "items": [_media_card(m) for m in low[:8]],
        "avg_reach_window": round(avg_reach),
        "patterns": patterns,
    }


def _video_retention(media: list[dict]) -> dict:
    """Retenção de vídeo (Reels) com dado REAL: tempo médio assistido.
    A Graph API do IG NÃO expõe curva por segundo/drop-off nem duração no orgânico —
    usamos `ig_reels_avg_watch_time` (ms) como 'segundo médio em que as pessoas largam',
    comparado à mediana da conta. O 'porquê' e as sugestões ficam para a IA (inferência)."""
    watch = lambda m: int(m.get("insights", {}).get("ig_reels_avg_watch_time") or 0)
    reels = [m for m in media if _fmt_label(m) == "Reels" and watch(m) > 0]
    if not reels:
        return {"reels_count": 0, "median_watch_s": None, "median_pct": None,
                "weakest": [], "best": []}

    def card(m):
        c = _media_card(m)
        c["watch_s"] = round(watch(m) / 1000, 1)
        return c

    cards = [card(m) for m in reels]
    n = len(cards)

    def _median(vals):
        v = sorted(vals)
        if not v:
            return None
        k = len(v)
        return v[k // 2] if k % 2 else round((v[k // 2 - 1] + v[k // 2]) / 2, 1)

    median_watch_s = _median([c["watch_s"] for c in cards])
    median_pct = _median([c["pct_watched"] for c in cards if c.get("pct_watched") is not None])

    # Ranqueia por % ASSISTIDO quando há duração (mais justo que segundos absolutos —
    # um reel curto que segura 5s retém mais que um longo que segura 7s). Sem %, cai
    # pro tempo absoluto. Reels sem % vão para o fim do "pior".
    if median_pct is not None:
        weakest = sorted(cards, key=lambda c: (c.get("pct_watched") is None,
                                               c.get("pct_watched") if c.get("pct_watched") is not None else 0))[:8]
        best = sorted(cards, key=lambda c: (c.get("pct_watched") if c.get("pct_watched") is not None else -1),
                      reverse=True)[:3]
    else:
        weakest = sorted(cards, key=lambda c: c["watch_s"])[:8]
        best = sorted(cards, key=lambda c: c["watch_s"], reverse=True)[:3]

    return {
        "reels_count": n,
        "median_watch_s": median_watch_s,
        "median_pct": median_pct,
        "weakest": weakest,
        "best": best,
    }


def analyze(media_list: list[dict], now: datetime | None = None) -> dict:
    """Gera o bloco de análise consolidado para todas as janelas."""
    now = now or datetime.now(_TZ)
    result = {"windows": {}}
    for key, days in WINDOWS.items():
        cur, prev = _window_slice(media_list, days, now)
        agg_cur = _aggregate(cur)
        agg_prev = _aggregate(prev)
        by_fmt = _by_format(cur)
        heat = _heatmap(cur)

        top_reach = sorted(cur, key=_reach, reverse=True)[:5]
        top_eng = sorted(cur, key=_eng, reverse=True)[:5]
        top_reels = [m for m in sorted(cur, key=_eng, reverse=True)
                     if _fmt_label(m) == "Reels"][:3]

        result["windows"][key] = {
            "label": key,
            "days": days,
            "overview": {
                **agg_cur,
                "delta": {
                    "reach": _pct_delta(agg_cur["reach"], agg_prev["reach"]),
                    "views": _pct_delta(agg_cur["views"], agg_prev["views"]),
                    "engagement": _pct_delta(agg_cur["engagement"], agg_prev["engagement"]),
                    "posts": _pct_delta(agg_cur["posts"], agg_prev["posts"]),
                    "eng_rate": _pct_delta(agg_cur["eng_rate"], agg_prev["eng_rate"]),
                },
                "prev": agg_prev,
            },
            "by_format": by_fmt,
            "daily": _daily_series(cur),
            "best_format": max(by_fmt.items(), key=lambda kv: kv[1]["eng_rate"])[0]
            if by_fmt else None,
            "heatmap": heat,
            "best_time": _best_time(heat),
            "top_reach": [_media_card(m) for m in top_reach],
            "top_engagement": [_media_card(m) for m in top_eng],
            "top_reels": [_media_card(m) for m in top_reels],
            "low_performers": _low_performers(cur, agg_cur),
            "video_retention": _video_retention(cur),
        }
    return result
