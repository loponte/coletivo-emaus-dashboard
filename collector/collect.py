"""
collect.py — Pipeline diário do dashboard de analytics do @coletivo_emaus.

Fluxo:
  1. Snapshot de perfil/demografia/alcance/stories  -> data/history/*.jsonl
  2. Coleta incremental de insights de mídia (janela 90d) -> data/cache/media_insights.json
  3. Análise (7/14/30/60/90d) via analyze.py
  4. Seções de IA (7-9) via llm.py
  5. Escreve data/dashboard.json (único arquivo lido pelo front-end)

Uso:  uv run collect.py                       (coleta normal, IA via API Claude)
      uv run collect.py --no-ai               (pula a geração via IA)
      uv run collect.py --emit-ai PATH        (coleta + despeja os 3 prompts em PATH, zero API —
                                                a IA é gerada depois pelo Claude Code, plano Max)
      uv run collect.py --apply-ai PATH       (não coleta; injeta as respostas de PATH nos 3 JSON)
"""
from __future__ import annotations
import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import ig_api
import analyze
import llm

_HERE = Path(__file__).resolve().parent
DATA = _HERE.parent / "data"
HISTORY = DATA / "history"
CACHE = DATA / "cache"
# Artefatos públicos servidos pela web (Cloudflare Pages serve a pasta web/).
WEB_DATA = _HERE.parent / "web" / "data"
DASHBOARD_JSON = WEB_DATA / "dashboard.json"
LOJA_JSON = WEB_DATA / "loja.json"
LOJA_CATALOGO_JSON = WEB_DATA / "loja_catalogo.json"   # enxuto p/ o bot: SÓ produtos_index+estoque, ZERO PII (142)
VENDAS_POR_SKU_JSON = WEB_DATA / "vendas_por_sku.json"   # {sku_variacao: unidades} p/ o outlet do bot, SEM PII (146)
ADS_JSON = WEB_DATA / "ads.json"
GA4_JSON = WEB_DATA / "ga4.json"       # tráfego do site (GA4) × vendas da Loja (Plano 040)
CUPONS_JSON = WEB_DATA / "cupons.json"   # catálogo de cupons da LI (Plano 070)
MEDIA_CACHE = CACHE / "media_insights.json"

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/Sao_Paulo")
except Exception:
    TZ = timezone(timedelta(hours=-3))

WINDOW_DAYS = 90          # janela máxima de mídia analisada
REFRESH_DAYS = 30         # posts < 30d têm insights re-buscados (métricas ainda mudam)

# Plan 005: janelas pré-computadas dos Anúncios (rótulo do front -> date_preset da Meta).
ADS_WINDOWS = {"7d": "last_7d", "14d": "last_14d", "30d": "last_30d",
               "60d": "last_60d", "90d": "last_90d"}


# ---- utilidades de persistência ----------------------------------------------

def _append_jsonl(path: Path, record: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")


def _read_jsonl(path: Path) -> list[dict]:
    """Lê o jsonl. Linha ilegível NÃO é descartada (plano 179): como o
    _upsert_daily reescreve o arquivo com o que esta função devolveu, um `pass`
    aqui apagava a linha corrompida em definitivo no run seguinte, sem aviso — em
    dado que não dá para recoletar. Agora avisa alto e devolve um marcador que
    preserva o texto original, para o arquivo continuar carregando o que houver.
    """
    if not path.exists():
        return []
    out = []
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            print(f"  [history] {path.name}:{n} ilegível — PRESERVADA como está", file=sys.stderr)
            out.append({"_raw": line})
    return out


def _today() -> str:
    return datetime.now(TZ).strftime("%Y-%m-%d")


def _funde_registro(anterior: dict, novo: dict) -> dict:
    """Funde o registro do dia com o que já estava lá, SEM NUNCA perder chave medida.

    Existe porque `ig_api.get_safe()` devolve None em qualquer IGError (inclusive
    depois de esgotar as 4 tentativas de rate-limit), e as funções snapshot_* montam o
    dicionário só com as chaves que voltaram. Medido em 2026-08-06: 24 dos 30 registros
    de account_reach.jsonl tinham apenas ('day','views_day') no lugar das quatro chaves.

    Sem esta fusão, um SEGUNDO run no mesmo dia (retry manual, workflow_dispatch) que
    pegasse rate-limit trocava um registro COMPLETO por um degradado — em dado que a API
    não devolve retroativo. O plano 178 aplicou esta mesma lição em loja_api/ads_api; o
    caminho do Instagram, o único não regenerável, tinha ficado de fora.

    Regra: valor não-nulo do NOVO vence (medição fresca é melhor); chave ausente ou
    nula no novo PRESERVA a do anterior. Ausente nunca apaga — é a mesma distinção
    entre "ausente" e "vazio" que o webhook de pedido faz em web/inc/clientes_db.php:335.
    """
    fundido = dict(anterior)
    for k, v in novo.items():
        if v is not None:
            fundido[k] = v
    return fundido


def _upsert_daily(path: Path, record: dict) -> None:
    """Append diário idempotente: substitui o registro de hoje se já existir.

    Escrita ATÔMICA (plano 179): `data/history/*.jsonl` é o único dado do repo que
    NÃO dá para recoletar — a API do Instagram não devolve retroativo e o git é a
    única cópia fora do disco. O `open("w")` truncava o arquivo ANTES de reescrever
    linha a linha, então qualquer interrupção (queda do runner efêmero do Actions,
    disco cheio, Ctrl-C) deixava o histórico pela metade. Agora escreve num
    temporário no MESMO diretório e troca com os.replace, que é atômico — o
    arquivo original só deixa de existir quando o novo já está completo em disco.
    """
    anterior = next((r for r in _read_jsonl(path) if r.get("date") == record["date"]), None)
    if anterior:
        record = _funde_registro(anterior, record)
    existing = [r for r in _read_jsonl(path) if r.get("date") != record["date"]]
    existing.append(record)
    existing.sort(key=lambda r: r.get("date", ""))
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        for r in existing:
            if "_raw" in r and len(r) == 1:
                f.write(r["_raw"] + "\n")
            else:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def _persistir_gains(api_gains: list[dict]) -> list[dict]:
    """Acumula os ganhos diários da API num jsonl e devolve a série UNIDA.

    Plano 241. A Meta retém `follower_count` diário por só ~30 dias
    (ig_api.follower_count_series pára no primeiro bloco vazio), mas o painel pede 90.
    Como a série NÃO era gravada em lugar nenhum, toda coleta começava do zero: o
    gráfico "Evolução de seguidores" só tinha barra no último mês, e o KPI "Novos
    follows (30d)" caía em `null` porque a série começava UM DIA depois do corte de
    30 dias — o card vivia em "—" no período padrão da tela.

    Este arquivo é o mesmo remédio que `followers.jsonl` já aplica à curva de
    seguidores, e pelo mesmo motivo: é dado que a API não devolve retroativo, então
    o que ela entrega hoje precisa ficar gravado. A janela cresce sozinha a cada
    coleta, sem backfill possível — em ~30 dias o KPI de 30d passa a existir por
    dado real, e não por número emprestado de outra janela.

    Merge por data com a API vencendo: o dia corrente ainda está sendo contado e o
    valor de hoje é revisado pela própria Meta até virar a noite. Dias passados são
    idênticos, então reescrevê-los é inofensivo. Escrita atômica pelo mesmo motivo
    de `_upsert_daily`: histórico pela metade não se recupera.
    """
    path = HISTORY / "follows_gain.jsonl"
    por_data = {r["date"]: r for r in _read_jsonl(path) if r.get("date")}
    for g in api_gains:
        por_data[g["date"]] = {"date": g["date"], "gain": g["gain"]}
    linhas = sorted(por_data.values(), key=lambda r: r["date"])
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        for r in linhas:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    return [r for r in linhas if r.get("gain") is not None]


# ---- etapas ------------------------------------------------------------------

def snapshot_profile() -> dict:
    print("· perfil...")
    p = ig_api.profile()
    _upsert_daily(HISTORY / "followers.jsonl", {
        "date": _today(),
        "followers": p.get("followers_count"),
        "follows": p.get("follows_count"),
        "media_count": p.get("media_count"),
    })
    return p


def snapshot_demographics() -> dict:
    print("· demografia...")
    demo = ig_api.demographics()
    _upsert_daily(HISTORY / "demographics.jsonl", {"date": _today(), **demo})
    return demo


def snapshot_account_reach() -> dict:
    print("· alcance da conta...")
    ar = ig_api.account_reach()
    # As chaves esperadas quando a coleta vem inteira. CONFIRA no ig_api antes de
    # colar (comando logo abaixo): se o nome divergir, `faltando` acusa falta em
    # todo run e polui a série com _incompleto falso.
    esperadas = {"day", "week", "days_28", "views_day"}
    faltando = sorted(esperadas - {k for k, v in ar.items() if v is not None})
    reg = {"date": _today(), **ar}
    if faltando:
        # Sem esta marca, "não medido" e "zero" ficam indistinguíveis no arquivo —
        # e foi assim que 24 registros pela metade passaram meses sem ninguém notar.
        reg["_incompleto"] = faltando
        print(f"  ⚠ alcance incompleto: faltou {', '.join(faltando)}")
    _upsert_daily(HISTORY / "account_reach.jsonl", reg)
    return ar


def snapshot_stories() -> list[dict]:
    print("· stories ativos...")
    st = ig_api.stories()
    _upsert_daily(HISTORY / "stories.jsonl", {"date": _today(), "stories": st})
    return st


def _probe_duration(url: str) -> float | None:
    """Duração do vídeo (s) via ffprobe lendo o media_url (streaming, não baixa o arquivo
    inteiro). Tolerante: erro/timeout/sem ffmpeg → None (o % assistido fica indisponível)."""
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "quiet", "-show_entries", "format=duration",
             "-of", "default=nw=1:nk=1", url],
            capture_output=True, text=True, timeout=90,
        )
        s = out.stdout.strip()
        return round(float(s), 1) if s else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _enrich_durations(media: list[dict]) -> None:
    """Mede a duração (ffprobe no media_url) dos REELS que ainda não têm, em paralelo.
    Tolerante: cada falha vira None (cai no ranking por tempo absoluto). Duração nunca
    muda, então reels já medidos (via cache) são pulados — no CI o cache não persiste,
    então mede todos uma vez por run, mas em paralelo (rápido)."""
    from concurrent.futures import ThreadPoolExecutor
    todo = [m for m in media if m.get("media_product_type") == "REELS"
            and m.get("media_url") and m.get("duration_s") is None]
    if not todo:
        return

    def fill(m):
        d = _probe_duration(m["media_url"])
        if d is not None:
            m["duration_s"] = d

    with ThreadPoolExecutor(max_workers=8) as ex:
        list(ex.map(fill, todo))
    got = sum(1 for m in todo if m.get("duration_s") is not None)
    print(f"  durações de vídeo: {got}/{len(todo)} medidas (ffprobe)")


def collect_media() -> list[dict]:
    """Lista mídia da janela e busca insights com cache incremental."""
    print(f"· mídia (últimos {WINDOW_DAYS} dias)...")
    cutoff = datetime.now(TZ) - timedelta(days=WINDOW_DAYS)
    refresh_cutoff = datetime.now(TZ) - timedelta(days=REFRESH_DAYS)

    cache = {}
    if MEDIA_CACHE.exists():
        cache = json.loads(MEDIA_CACHE.read_text(encoding="utf-8"))

    def too_old(item):
        ts = item.get("timestamp")
        if not ts:
            return False
        t = datetime.strptime(ts, "%Y-%m-%dT%H:%M:%S%z")
        return t < cutoff

    media = []
    fetched = 0
    for item in ig_api.paginate(
        f"{ig_api.IG_ID}/media",
        {"fields": ig_api.MEDIA_FIELDS, "limit": 50},
        stop_when=too_old,
    ):
        if too_old(item):
            break
        mid = item["id"]
        t = datetime.strptime(item["timestamp"], "%Y-%m-%dT%H:%M:%S%z")
        cached = cache.get(mid)
        need = (
            cached is None
            or t >= refresh_cutoff            # recente: métricas ainda mudam
            or "insights" not in cached
        )
        if need:
            item["insights"] = ig_api.media_insights(mid, item.get("media_product_type"))
            fetched += 1
        else:
            item["insights"] = cached["insights"]
        # duração do vídeo (para % assistido): reusa a do cache se já medida (nunca muda);
        # as que faltam são medidas em paralelo logo abaixo.
        if item.get("media_product_type") == "REELS" and (cached or {}).get("duration_s") is not None:
            item["duration_s"] = cached["duration_s"]
        cache[mid] = item
        media.append(item)

    _enrich_durations(media)            # ffprobe paralelo nos reels ainda sem duração
    CACHE.mkdir(parents=True, exist_ok=True)
    MEDIA_CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    print(f"  {len(media)} posts na janela · {fetched} insights buscados (resto do cache)")
    return media


def _liquido_medido(snapshots: dict, dias: int) -> tuple:
    """Variação LÍQUIDA de seguidores medida entre dois snapshots reais.

    Devolve (variacao, pct_mensal, base) ou (None, None, None) quando não há
    medição suficiente. Nunca estima: se falta snapshot, o painel diz que falta.

    O snapshot inicial é o mais próximo de `dias` atrás DENTRO de uma tolerância —
    a coleta tem buracos (26 registros em 43 dias em 29/07/2026), então exigir a
    data exata devolveria None quase sempre. A tolerância é ~1/6 da janela, e a
    janela REAL usada volta no payload para o front poder dizer "em N dias".
    """
    if len(snapshots) < 2:
        return None, None, None
    datas = sorted(snapshots)
    fim = datas[-1]
    alvo = (datetime.strptime(fim, "%Y-%m-%d").date() - timedelta(days=dias)).isoformat()
    tol = max(2, dias // 6)
    cands = [d for d in datas
             if abs((datetime.strptime(d, "%Y-%m-%d").date()
                     - datetime.strptime(alvo, "%Y-%m-%d").date()).days) <= tol]
    if not cands:
        return None, None, None
    ini = min(cands, key=lambda d: abs((datetime.strptime(d, "%Y-%m-%d").date()
                                        - datetime.strptime(alvo, "%Y-%m-%d").date()).days))
    if ini == fim:
        return None, None, None
    var = snapshots[fim] - snapshots[ini]
    base = snapshots[ini]
    span = (datetime.strptime(fim, "%Y-%m-%d").date()
            - datetime.strptime(ini, "%Y-%m-%d").date()).days
    # normaliza para 30 dias — comparar "variação em 27 dias" com meta mensal engana
    pct = round(var / base * 100 * (30 / span), 2) if base and span else None
    return var, pct, {"de": ini, "ate": fim, "dias": span}


def _montar_series(snapshots: dict, gains: dict, api_gains: list,
                    current_followers: int, today) -> list[dict]:
    """A curva, em três trechos — nunca misturando níveis (plano 163).

    O bug que isto conserta (03/08/2026): o código antigo escolhia snapshot-ou-
    estimativa por DIA. Como a estimativa ancorava em HOJE e descia com ganhos
    brutos, ela ficava ~4.900 abaixo da medição 30 dias atrás; alternar entre as
    duas produzia um serrote de ±5.000 seguidores em dias alternados. A
    "precedência do snapshot" tem que valer por TRECHO, não por ponto.

    `today` é recebido por parâmetro (não `datetime.now()`) para o teste rodar
    sem depender do relógio.
    """
    series: list[dict] = []

    if snapshots:
        datas_snap = sorted(snapshots)
        primeiro, ultimo = datas_snap[0], datas_snap[-1]

        # 3a) ANTES do primeiro snapshot: estimativa reancorada NELE (não em hoje).
        #     Ancorar em hoje era o que criava o degrau.
        d0 = datetime.strptime(primeiro, "%Y-%m-%d").date()
        if api_gains:
            earliest = min(datetime.strptime(g["date"], "%Y-%m-%d").date() for g in api_gains)
            valor, cur = snapshots[primeiro], d0
            estim = {}
            while cur > earliest:
                prev = cur - timedelta(days=1)
                valor -= gains.get(cur.isoformat(), 0)
                estim[prev.isoformat()] = valor
                cur = prev
            for d in sorted(estim):
                series.append({"date": d, "followers": round(estim[d]), "source": "estimado"})

        # 3b) ENTRE snapshots: interpola LINEARMENTE entre medições vizinhas.
        #     Buraco de coleta não é motivo para trocar de curva.
        for i, d in enumerate(datas_snap):
            series.append({"date": d, "followers": snapshots[d], "source": "snapshot"})
            if i + 1 < len(datas_snap):
                a = datetime.strptime(d, "%Y-%m-%d").date()
                b = datetime.strptime(datas_snap[i + 1], "%Y-%m-%d").date()
                vao = (b - a).days
                if vao > 1:
                    va, vb = snapshots[d], snapshots[datas_snap[i + 1]]
                    for k in range(1, vao):
                        series.append({"date": (a + timedelta(days=k)).isoformat(),
                                       "followers": round(va + (vb - va) * k / vao),
                                       "source": "interpolado"})

        # 3c) DEPOIS do último snapshot: caminha para frente com os ganhos brutos,
        #     marcado como estimativa. Normalmente são 0 ou 1 dias.
        du = datetime.strptime(ultimo, "%Y-%m-%d").date()
        valor, cur = snapshots[ultimo], du
        while cur < today:
            cur = cur + timedelta(days=1)
            valor += gains.get(cur.isoformat(), 0)
            series.append({"date": cur.isoformat(), "followers": round(valor), "source": "estimado"})
    else:
        # Sem NENHUM snapshot: só resta a estimativa ancorada em hoje (o caminho antigo).
        cum = {today.isoformat(): current_followers}
        if api_gains:
            earliest = min(datetime.strptime(g["date"], "%Y-%m-%d").date() for g in api_gains)
            cur = today
            while cur > earliest:
                prev = cur - timedelta(days=1)
                cum[prev.isoformat()] = cum[cur.isoformat()] - gains.get(cur.isoformat(), 0)
                cur = prev
        series = [{"date": d, "followers": round(cum[d]), "source": "estimado"} for d in sorted(cum)]

    series.sort(key=lambda p: p["date"])
    return series


def _nota_growth(measured: list, series: list) -> str:
    """Texto da ressalva, montado do que de fato tem no payload."""
    n_est = sum(1 for p in series if p["source"] == "estimado")
    n_int = sum(1 for p in series if p["source"] == "interpolado")
    partes = []
    if measured:
        partes.append(f"Medição diária própria a partir de {measured[0]}")
    if n_int:
        partes.append(f"{n_int} dia(s) sem coleta, interpolados entre medições vizinhas")
    if n_est:
        partes.append(f"{n_est} dia(s) estimados via follower_count da API")
    partes.append("O crescimento vem da MEDIÇÃO; 'novos follows' vem da API e não "
                  "desconta quem deixou de seguir")
    return ". ".join(partes) + "."


def _bruto_na_janela(api_gains: list[dict], dias: int) -> int | None:
    """Novos seguidores BRUTOS na janela, somados POR DATA — nunca por posição na lista.

    Era `sum(gain_vals[-dias:])`. Como `gain_vals` tem só o que a retenção da Meta
    devolveu (30 pontos em 2026-08-06), `[-60:]` e `[-90:]` de uma lista de 30
    devolviam os MESMOS 30 elementos, sem erro e sem aviso: o painel mostrava
    4.780 novos seguidores em 30d, 60d E 90d. Quem trocava o seletor via o mesmo
    número e concluía que a conta tinha parado de crescer.

    Devolve None quando a série é mais curta que a janela pedida. É a mesma convenção
    de _liquido_medido, que já devolve None honestamente — os dois campos moram no
    mesmo card, e um mentir enquanto o outro diz a verdade é pior que os dois calarem.
    """
    if not api_gains:
        return None
    corte = (datetime.now(TZ).date() - timedelta(days=dias)).isoformat()
    datas = [g["date"] for g in api_gains]
    # A série não alcança o início da janela: não há o que somar, e repetir o
    # que existe seria inventar. None -> a tela desenha "—".
    if min(datas) > corte:
        return None
    return sum(g["gain"] for g in api_gains if g["date"] >= corte)


def build_growth_series(current_followers: int) -> dict:
    """Curva de seguidores (medição + estimativa reancorada por trecho, sem degrau) e
    KPI de crescimento — LÍQUIDO (medição) separado de BRUTO (follows da API, que não
    desconta unfollow). Ver _montar_series / _liquido_medido / _nota_growth (plano 163).
    """
    # 1) snapshots próprios (medição exata, point-in-time)
    snapshots = {r["date"]: r["followers"]
                 for r in _read_jsonl(HISTORY / "followers.jsonl") if r.get("followers")}

    # 2) ganhos diários reais via API (paginado em janelas de 30d)
    # Plano 241: a API só alcança ~30 dias — grava e relê a UNIÃO acumulada, senão
    # cada coleta recomeça do mês corrente e o histórico nunca passa de 30 dias.
    api_gains = _persistir_gains(ig_api.follower_count_series(90))
    gains = {g["date"]: g["gain"] for g in api_gains}

    # 3) A curva, em três trechos — nunca misturando níveis.
    today = datetime.now(TZ).date()
    series = _montar_series(snapshots, gains, api_gains, current_followers, today)

    # 4) métricas — DUAS perguntas diferentes, que estavam colapsadas numa só.
    #
    # `follower_count` da API é FOLLOWS BRUTOS: quantas pessoas passaram a seguir.
    # NÃO desconta quem deixou de seguir. Medido em 03/08/2026, na janela em que
    # existe medição real (17/06 -> 03/08): a soma da API deu +4.805 e a variação
    # REAL foi +393 — 4.412 unfollows (~170/dia) que o bruto não enxerga.
    # Enquanto os dois moravam no mesmo campo, o painel anunciava "+1,81%/mês"
    # numa janela em que a conta PERDEU 205 seguidores.
    # Uma entrada POR JANELA — o front tem seletor de período (7/14/30, plano 155) e
    # até o 167 o bloco de crescimento ignorava esse seletor: a página inteira virava
    # semana e os cards de seguidores continuavam em 30 dias, sem avisar.
    # As janelas saem de analyze.WINDOWS (fonte única) — nunca de uma lista escrita à
    # mão aqui: foi assim que 14d e 60d sumiram do painel sem ninguém notar.
    gain_vals = [g["gain"] for g in api_gains]
    liquido_por_janela: dict[str, dict] = {}
    novos_brutos_por_janela: dict[str, int] = {}
    for chave, dias in analyze.WINDOWS.items():
        var, pct, jan = _liquido_medido(snapshots, dias)
        liquido_por_janela[chave] = {"liquido": var, "taxa_mensal_pct": pct, "janela": jan}
        novos_brutos_por_janela[chave] = _bruto_na_janela(api_gains, dias)

    # Os campos soltos de 30d continuam por compatibilidade — ver a nota de nomes
    # legados no return.
    liquido_30d = liquido_por_janela["30d"]["liquido"]
    taxa_mensal_pct = liquido_por_janela["30d"]["taxa_mensal_pct"]
    janela_medida = liquido_por_janela["30d"]["janela"]
    novos_brutos_30d = novos_brutos_por_janela["30d"]
    liquido_7d = liquido_por_janela["7d"]["liquido"]
    novos_brutos_7d = novos_brutos_por_janela["7d"]

    last7 = gain_vals[-7:]
    prev7 = gain_vals[-14:-7]
    avg_last7 = sum(last7) / len(last7) if last7 else 0
    avg_prev7 = sum(prev7) / len(prev7) if prev7 else 0
    if not prev7:
        trend = "coletando"
    elif avg_last7 > avg_prev7 * 1.05:
        trend = "acelerando"
    elif avg_last7 < avg_prev7 * 0.95:
        trend = "desacelerando"
    else:
        trend = "estável"

    measured = sorted(snapshots)
    return {
        "series": series,
        "daily_net": api_gains,          # [{date, gain}] — BRUTO; ver o nome do card no front
        "history_since": series[0]["date"] if series else _today(),
        "measured_since": measured[0] if measured else _today(),
        # LÍQUIDO (medição) — pode ser NEGATIVO, e é essa a informação
        "liquido_30d": liquido_30d,
        "liquido_7d": liquido_7d,
        "taxa_mensal_pct": taxa_mensal_pct,
        "janela_medida": janela_medida,   # {de, ate, dias} ou None
        # BRUTO (API) — quantos passaram a seguir; NÃO é crescimento
        "novos_brutos_30d": novos_brutos_30d,
        "novos_brutos_7d": novos_brutos_7d,
        # POR JANELA (plano 167) — o que o seletor de período do front consome.
        # Chaves = analyze.WINDOWS: 7d, 14d, 30d, 60d, 90d.
        "liquido_por_janela": liquido_por_janela,
        "novos_brutos_por_janela": novos_brutos_por_janela,
        "avg_daily_7d": round(avg_last7, 1),
        "trend": trend,
        "note": _nota_growth(measured, series),
        # nomes legados — apontam para o LÍQUIDO agora. Mantidos por um ciclo: o
        # dashboard.json e o front sobem por canais de deploy diferentes
        # (deploy-data.sh × deploy-manual.sh); sem isso, a ordem errada de
        # publicação deixa os cards com "—".
        "net_30d": liquido_30d,
        "growth_rate_monthly_pct": taxa_mensal_pct,
    }


def _write_json(path: Path, obj: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")


def _write_status(path: Path, status: str, reason: str | None) -> None:
    """Grava um JSON de status. Em 'error' transitório, preserva o último válido (status ok)."""
    if status == "error" and path.exists():
        try:
            if json.loads(path.read_text(encoding="utf-8")).get("status") == "ok":
                print(f"  {path.name}: erro transitório — mantido o último JSON válido")
                return
        except (json.JSONDecodeError, OSError):
            pass
    _write_json(path, {
        "generated_at": datetime.now(TZ).isoformat(timespec="seconds"),
        "status": status, "reason": reason,
    })


def _ai_a_gravar(path: Path, ai: dict | None) -> dict | None:
    """Decide o bloco 'ai' a gravar em `path`: preserva o anterior quando o novo não é melhor.
    Dois casos, os dois já mordidos em produção:
      · `ai is None` (--no-ai / --emit-ai) → gravar None APAGA a seção de IA do painel até o
        `--apply-ai` rodar. E `--emit-ai` SEMPRE passa no_ai=True (ver main()), ou seja: era
        o caminho normal da skill `painel-atualiza` que esvaziava Loja e Anúncios.
      · `ai['_source'] == 'fallback'` (IA indisponível: chave sem crédito, 529, timeout) → o
        texto factual do fallback SUBSTITUI o diagnóstico real que estava no ar. Foi o que
        aconteceu com a seção Loja em 27/07/2026 (loja.json ficou com _source=fallback).
    O caminho do orgânico (dashboard.json) já fazia as duas coisas inline; run_loja e run_ads
    gravavam direto. Uma regra, três chamadores — a duplicata inline é que deixou os dois
    irmãos para trás. NÃO reintroduzir a lógica no chamador."""
    prev = {}
    if path.exists():
        try:
            prev = json.loads(path.read_text(encoding="utf-8")).get("ai") or {}
        except (json.JSONDecodeError, OSError):
            prev = {}
    if not isinstance(ai, dict):
        # Não regenerou nada nesta rodada: manter o que estava no ar.
        return prev or None
    if ai.get("_source") != "fallback":
        return ai
    if not str(prev.get("_source", "")).startswith(("gemini", "claude")):
        return ai   # não havia texto real antes — o fallback factual é o melhor que temos
    if prev.get("por_janela"):
        real = {"por_janela": prev["por_janela"]}
    elif prev.get("diagnostico") and prev.get("recomendacoes"):
        real = {"diagnostico": prev["diagnostico"], "recomendacoes": prev["recomendacoes"]}
    else:
        return ai
    print(f"  {path.name}: IA indisponível agora — mantido o último diagnóstico "
          f"válido ({prev['_source']})")
    # Mantém o selinho da fonte real (o conteúdo exibido é real) e registra o porquê.
    # `_at` acompanha o texto exibido, não a rodada: o conteúdo aqui é o de `prev`.
    return {**ai, **real, "_diag_fallback_reason": ai.get("_reason"),
            "_source": prev["_source"], "_at": prev.get("_at")}


def _write_cupons() -> None:
    """Escreve web/data/cupons.json (catálogo de cupons da LI, Plano 070). Tolerante: se a
    API de cupons falhar, NUNCA derruba a coleta da Loja — mantém o catálogo anterior no ar.
    Extraída de run_loja() para ser testável isoladamente (collector/test_cupons.py), sem
    precisar simular loja_api.collect_all()/clientes_db (rede + escrita real)."""
    try:
        import loja_api
        cupons = loja_api.fetch_cupons()
        if cupons:
            _write_json(CUPONS_JSON, {
                "generated_at": datetime.now(TZ).isoformat(timespec="seconds"),
                "status": "ok",
                "cupons": cupons,
            })
            print(f"  cupons: {len(cupons)} no catálogo -> {CUPONS_JSON.name}")
    except Exception as exc:
        print(f"  [cupons] catálogo pulado (mantido o anterior): {exc}", file=sys.stderr)


def _emit_vendas_por_sku(janela_dias: int = 30) -> None:
    """Deriva do clientes.sqlite um {sku_da_variacao: unidades_vendidas} da janela
    (cancelados fora), SEM PII — o bot le isto em vez de abrir o banco de 53 MB.
    A JANELA (30d) tem que casar com BOT_OUTLET_JANELA_DIAS do bot (a fala 'mais
    vendidas nos ultimos 30 dias' vem de la). Tolerante: erro -> nao escreve, loga. (146)"""
    import sqlite3, clientes_db
    try:
        conn = sqlite3.connect(f"file:{clientes_db.DB_PATH}?mode=ro", uri=True)
        rows = conn.execute(
            "SELECT i.sku AS sku, SUM(i.quantidade) AS q "
            "FROM pedido_itens i JOIN pedidos p ON p.numero = i.pedido_numero "
            "WHERE p.cancelado = 0 AND p.data_criacao >= date('now', ?) "
            "GROUP BY i.sku", (f"-{janela_dias} day",)).fetchall()
        conn.close()
        vendas = {sku: int(q or 0) for (sku, q) in rows if sku}
        _write_json(VENDAS_POR_SKU_JSON, vendas)
    except Exception as exc:
        print(f"  [vendas_por_sku] pulado: {exc}", file=sys.stderr)


def catalogo_enxuto(body: dict, generated_at: str) -> dict:
    """O catálogo que o bot de WhatsApp lê. PII-free POR CONSTRUÇÃO (142).

    Função separada de propósito (plano 182): esta seleção de campos É a guarda
    contra vazar nome/e-mail/CEP de cliente para o bot, e antes ela vivia inline
    dentro de run_loja — o teste que dizia protegê-la mantinha uma CÓPIA da regra
    e nunca exercitava esta. Mutar o dicionário real deixava o teste verde.
    Quem mexer aqui muda a regra de verdade, e test_loja_catalogo.py acusa.

    Só acrescente chave aqui depois de responder: este campo pode carregar dado
    de pessoa? Em caso de dúvida, não acrescente.
    """
    return {
        "generated_at": generated_at,
        "status": "ok",
        "produtos_index": body.get("produtos_index", []),
        "estoque": body.get("estoque", {}),
    }


def run_loja(no_ai: bool = False, emit_to: list | None = None) -> None:
    """Coleta da Loja Integrada (somente leitura, tolerante a falha). Escreve loja.json.
    Nunca levanta exceção: sem credencial → status awaiting; erro → preserva o último bom.
    `emit_to`: se setado (modo --emit-ai), acumula {id,instrucoes,voz,schema} em vez de
    chamar a API (Plan 027)."""
    print("· Loja Integrada...")
    try:
        import loja_api
        import loja_analyze
        raw = loja_api.collect_all()
        if raw.get("status") != "ok":
            _write_status(LOJA_JSON, raw.get("status", "awaiting_credentials"), raw.get("reason"))
            print(f"  loja: {raw.get('status')} — {raw.get('reason')}")
            return
        body = loja_analyze.analyze(raw)
        try:
            import clientes_db
            conn = clientes_db.connect()
            n = clientes_db.upsert_from_raw(conn, raw)
            conn.close()
            print(f"  clientes_db: {n} pedidos upsertados em {clientes_db.DB_PATH}")
        except Exception as exc:
            print(f"  [clientes_db] upsert pulado: {exc}", file=sys.stderr)
        _emit_vendas_por_sku()
        _write_cupons()
        if emit_to is not None:
            import llm
            p, s, cp = llm.build_loja(body)
            emit_to.append({"id": "loja", "instrucoes": p, "voz": cp, "schema": s})
        ai = None
        if not no_ai:
            import llm
            ai = llm.generate_loja(body)
            print(f"  loja IA: {ai.get('_source') if ai else 'n/a'}")
        ai = _ai_a_gravar(LOJA_JSON, ai)
        out = {
            "generated_at": datetime.now(TZ).isoformat(timespec="seconds"),
            "status": "ok", "reason": None,
            "account": {"username": "Coletivo Emaús", "loja": "coletivoemaus.com"},
            "note": "Dados da Loja Integrada (somente leitura).",
            **body, "ai": ai,
        }
        _write_json(LOJA_JSON, out)
        # O bot de WhatsApp lê SÓ produtos_index+estoque; o loja.json inteiro carrega
        # PII de cliente (nome/email/CEP) que o bot não usa e não deve ter no heap.
        # Este enxuto é PII-free POR CONSTRUÇÃO: só derivado de catálogo/estoque. (142)
        _write_json(LOJA_CATALOGO_JSON, catalogo_enxuto(body, out["generated_at"]))
        c = raw.get("counts", {})
        print(f"  OK -> {LOJA_JSON} ({c.get('orders', 0)} pedidos · "
              f"{c.get('produtos', 0)} produtos · {c.get('itens_cache', 0)} no cache de itens)")
        return raw   # reuso pelo run_ga4 (evita re-buscar a Loja) — Plano 040
    except Exception as exc:  # blindagem total: Loja nunca derruba o pipeline
        print(f"  [loja] pulada: {exc}", file=sys.stderr)
        if not LOJA_JSON.exists():
            _write_status(LOJA_JSON, "error", str(exc))
    return None


def backfill_pedidos(desde: str | None = None, ate: str | None = None, batch: int = 500) -> int:
    """Backfill ÚNICO do histórico completo de pedidos no banco de clientes (Plano 065).
    Ao contrário do fluxo diário (recent_orders 95d), varre `pedido/` até `desde` (None = até
    o 1º pedido da loja) e faz upsert no banco durável — SEM podar o cache JSON (usa um cache
    local próprio). Processa em lotes (commit por lote → retomável) e loga a faixa de datas.
    Só-leitura na LI; idempotente no banco. NÃO entra no daily — rodar à mão uma vez."""
    import loja_api
    import clientes_db
    probe = loja_api.probe_auth(verbose=False)
    if not probe.get("ok"):
        print(f"  backfill: {probe.get('detail')}", file=sys.stderr)
        return 0
    orders = loja_api.orders_since(desde, ate)
    print(f"  backfill: {len(orders)} pedidos encontrados "
          f"(desde={desde or 'início'} · ate={ate or 'hoje'})")
    conn = clientes_db.connect()
    total = com_itens = 0
    datas: list[str] = []
    for i in range(0, len(orders), batch):
        lote = orders[i:i + batch]
        cache_local = {"items": {}}   # NÃO o cache JSON podado — destino é o banco durável
        loja_api.enrich_items(lote, cache_local, workers=6, log=lambda *a: None)
        raw = {"orders": lote, "items": cache_local["items"]}
        total += clientes_db.upsert_from_raw(conn, raw)   # upsert_from_raw commita → retomável
        com_itens += len(cache_local["items"])
        datas += [o["data"] for o in lote if o.get("data")]
        print(f"  backfill: lote {i // batch + 1} — {total} pedidos upsertados até agora")
    conn.close()
    if datas:
        print(f"  backfill: faixa de datas {min(datas)[:10]} .. {max(datas)[:10]}")
    print(f"  backfill: OK — {total} pedidos ({com_itens} com itens) em {clientes_db.DB_PATH}")
    return total


def run_ga4(no_ai: bool = False, loja_raw: dict | None = None) -> None:
    """Cruza tráfego do site (GA4) × vendas da Loja por produto (Plano 040). Somente leitura,
    tolerante. Escreve ga4.json. `loja_raw`: se passado (o que run_loja já buscou), evita
    re-buscar a Loja. Sem credencial GA4 → awaiting; erro → preserva o último bom."""
    print("· GA4 (tráfego × conversão)...")
    try:
        import ga4_api
        if not ga4_api.has_creds():
            # preserva o último cross válido (status ok) se já existir — o secret GA4 no Actions
            # é passo futuro (fora deste plano); sem ele, NÃO sobrescreve o bom com awaiting.
            if GA4_JSON.exists():
                try:
                    if json.loads(GA4_JSON.read_text(encoding="utf-8")).get("status") == "ok":
                        print("  ga4: sem credencial headless — mantido o último cross válido")
                        return
                except (json.JSONDecodeError, OSError):
                    pass
            _write_status(GA4_JSON, "awaiting_credentials",
                          "Falta GA4_PROPERTY_ID e/ou JSON da conta de serviço (GA4_SA_JSON/_B64).")
            print("  ga4: awaiting_credentials")
            return
        ga4_raw = ga4_api.collect_all()
        if ga4_raw.get("status") != "ok":
            _write_status(GA4_JSON, ga4_raw.get("status", "error"), ga4_raw.get("reason"))
            print(f"  ga4: {ga4_raw.get('status')} — {ga4_raw.get('reason')}")
            return
        if loja_raw is None:
            import loja_api
            lr = loja_api.collect_all()
            loja_raw = lr if lr.get("status") == "ok" else {}   # sem Loja: cross vazio, canais seguem
        import ga4_analyze
        body = ga4_analyze.analyze(ga4_raw, loja_raw or {})
        out = {
            "generated_at": datetime.now(TZ).isoformat(timespec="seconds"),
            "status": "ok", "reason": None,
            "account": {"property_id": ga4_raw.get("property_id"), "loja": "coletivoemaus.com"},
            "note": "Tráfego do site (GA4) cruzado com vendas da Loja Integrada, por produto.",
            **body, "ai": None,
        }
        _write_json(GA4_JSON, out)
        n30 = len(body.get("windows", {}).get("30d", {}).get("cross", []))
        print(f"  OK -> {GA4_JSON} ({n30} produtos no cross 30d)")
    except Exception as exc:  # blindagem total: GA4 nunca derruba o pipeline
        print(f"  [ga4] pulado: {exc}", file=sys.stderr)
        if not GA4_JSON.exists():
            _write_status(GA4_JSON, "error", str(exc))


def _numf(x) -> float:
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def _motivo_candidato(p: dict) -> str:
    """Texto factual de por que um conteúdo orgânico merece virar anúncio (sem IA)."""
    bits = []
    if _numf(p.get("shares")):
        bits.append(f"{int(_numf(p.get('shares')))} compart.")
    if _numf(p.get("saved")):
        bits.append(f"{int(_numf(p.get('saved')))} salvos")
    if p.get("eng_rate") is not None:
        bits.append(f"{p.get('eng_rate')}% eng.")
    if p.get("format") == "Reels" and _numf(p.get("avg_watch_time")):
        bits.append(f"{round(_numf(p.get('avg_watch_time')) / 1000, 1)}s assistidos")
    head = "Reel" if p.get("format") == "Reels" else (p.get("format") or "Conteúdo")
    return (f"{head} forte organicamente: " + ", ".join(bits) + ".") if bits \
        else f"{head} de bom desempenho orgânico."


def _candidatos_anuncio(dash: dict, limit: int = 6) -> list[dict]:
    """Ranqueia conteúdos orgânicos (30d) por 'merece virar anúncio'. Score 100% factual:
    propagação (shares) + intenção (saved) + engajamento + retenção, bônus p/ Reels (vídeo)."""
    w = (dash.get("analysis", {}).get("windows", {}) or {}).get("30d", {}) or {}
    pool = {}
    for key in ("top_engagement", "top_reach", "top_reels"):
        for p in (w.get(key) or []):
            if p.get("id"):
                pool.setdefault(p["id"], p)
    items = list(pool.values())
    if not items:
        return []
    mx = lambda f: (max((_numf(p.get(f)) for p in items), default=0.0) or 1.0)
    m_sh, m_sv, m_eng, m_wt = mx("shares"), mx("saved"), mx("eng_rate"), mx("avg_watch_time")
    out = []
    for p in items:
        score = 100 * (0.30 * _numf(p.get("shares")) / m_sh
                       + 0.25 * _numf(p.get("saved")) / m_sv
                       + 0.25 * _numf(p.get("eng_rate")) / m_eng
                       + 0.20 * _numf(p.get("avg_watch_time")) / m_wt)
        if (p.get("format") or "") == "Reels":
            score = min(100.0, score * 1.1)
        out.append({
            "id": p.get("id"), "permalink": p.get("permalink"), "thumbnail": p.get("thumbnail"),
            "format": p.get("format"), "date_label": p.get("date_label"),
            "caption": (p.get("caption") or "")[:160],
            "reach": p.get("reach"), "engagement": p.get("engagement"), "eng_rate": p.get("eng_rate"),
            "saved": p.get("saved"), "shares": p.get("shares"), "avg_watch_time": p.get("avg_watch_time"),
            "score": round(score), "motivo": _motivo_candidato(p), "hypothesis": _motivo_candidato(p),
        })
    out.sort(key=lambda c: c["score"], reverse=True)
    return out[:limit]


def run_ads(no_ai: bool = False, emit_to: list | None = None) -> None:
    """Coleta de Anúncios (Meta Ads), tolerante a falha. Escreve ads.json.
    Sem ADS_ACCESS_TOKEN/ADS_ACCOUNT_ID → status awaiting (o ads.json semente do MCP,
    se existir e for status ok, é preservado).
    `emit_to`: se setado (modo --emit-ai), acumula {id,instrucoes,voz,schema} em vez de
    chamar a API (Plan 027)."""
    print("· Anúncios (Meta Ads)...")
    import os
    token = os.getenv("ADS_ACCESS_TOKEN")
    acct = os.getenv("ADS_ACCOUNT_ID")
    if not token or not acct:
        # preserva semente válida (status ok) se já existir; senão grava awaiting
        if ADS_JSON.exists():
            try:
                if json.loads(ADS_JSON.read_text(encoding="utf-8")).get("status") == "ok":
                    print("  ads: sem token headless — mantida a semente (MCP) existente")
                    return
            except (json.JSONDecodeError, OSError):
                pass
        _write_status(ADS_JSON, "awaiting_credentials",
                      "Falta ADS_ACCESS_TOKEN (escopo ads_read) e/ou ADS_ACCOUNT_ID (act_…).")
        print("  ads: awaiting_credentials (sem token headless)")
        return
    try:
        import ads_api
        import ads_analyze
        # Plan 005: coleta várias janelas (presets da Meta). Tolerante: pula a que falhar,
        # mas AVISA — o `continue` mudo é o que escondeu por semanas que a Meta não aceita
        # "last_60d": a janela sumia do ads.json com status "ok" e reason null, e o painel
        # servia 30d rotulado como 60d.
        windows = {}
        falhas = {}
        first_reason = None
        for label, preset in ADS_WINDOWS.items():
            raw = ads_api.collect_all(date_preset=preset)
            if raw.get("status") != "ok":
                motivo = raw.get("reason") or "motivo não informado"
                falhas[label] = motivo
                first_reason = first_reason or motivo
                print(f"  [ads] janela {label} ({preset}) NÃO coletada: {motivo}", file=sys.stderr)
                continue
            windows[label] = ads_analyze.analyze(raw)
        if not windows:
            _write_status(ADS_JSON, "error", first_reason or "coleta de anúncios falhou")
            return
        # 'body' = janela de 30d (referência p/ candidatos orgânicos e IA); fallback à 1ª.
        body = windows.get("30d") or next(iter(windows.values()))
        # ponte ORGÂNICO→ANÚNCIO: ranqueia conteúdos orgânicos que merecem virar anúncio
        # `dash` precisa existir mesmo quando DASHBOARD_JSON não existe: nem o `if`
        # nem o `except` rodavam nesse caso, e o `dash.get(...)` mais abaixo levantava
        # UnboundLocalError — jogando fora as 5 janelas da Meta já buscadas, com o log
        # dizendo apenas '[ads] pulada', que parece credencial faltando (plano 178).
        dash = {}
        try:
            if DASHBOARD_JSON.exists():
                dash = json.loads(DASHBOARD_JSON.read_text(encoding="utf-8"))
                cands = _candidatos_anuncio(dash)
                if cands:
                    body["candidatos_anuncio"] = cands
        except (json.JSONDecodeError, OSError):
            pass
        ai = None
        if not no_ai or emit_to is not None:
            import llm
            # contexto orgânico + loja para o cruzamento (sugestão e roteiro de anúncio)
            org_ctx = {"tom": "linha mensagem (YHWH/Ezequiel/Found by Jesus)"}
            try:
                w30 = (dash.get("analysis", {}).get("windows", {}) or {}).get("30d", {}) or {}
                te = w30.get("top_engagement") or []
                if te:
                    org_ctx["melhor_conteudo"] = {"formato": te[0].get("format"),
                                                  "legenda": (te[0].get("caption") or "")[:160]}
                org_ctx["top_reels"] = [
                    {"formato": r.get("format"), "legenda": (r.get("caption") or "")[:120],
                     "views": r.get("views"), "eng_rate": r.get("eng_rate"),
                     "shares": r.get("shares"), "saved": r.get("saved"),
                     "tempo_medio_s": round(_numf(r.get("avg_watch_time")) / 1000, 1) if r.get("avg_watch_time") else None}
                    for r in (w30.get("top_reels") or [])[:3]
                ]
            except (AttributeError, TypeError):
                pass
            cands = body.get("candidatos_anuncio") or []
            if cands:
                org_ctx["candidatos_anuncio"] = [
                    {"formato": c["format"], "score": c["score"], "motivo": c["motivo"],
                     "legenda": c["caption"], "eng_rate": c["eng_rate"], "shares": c["shares"]}
                    for c in cands[:5]
                ]
            # best-sellers da Loja (só se a loja já estiver autenticada — tolerante)
            try:
                if LOJA_JSON.exists():
                    lj = json.loads(LOJA_JSON.read_text(encoding="utf-8"))
                    if lj.get("status") == "ok":
                        bs = ((lj.get("windows") or {}).get("30d") or {}).get("mais_vendidos") or []
                        if bs:
                            org_ctx["best_sellers_loja"] = bs[:3]
            except (json.JSONDecodeError, OSError):
                pass
            if emit_to is not None:
                p, s, cp = llm.build_ads(body, org_ctx)
                emit_to.append({"id": "ads", "instrucoes": p, "voz": cp, "schema": s})
            if not no_ai:
                ai = llm.generate_ads(body, org_ctx)
        ai = _ai_a_gravar(ADS_JSON, ai)
        out = {
            "generated_at": datetime.now(TZ).isoformat(timespec="seconds"),
            "status": "ok", "reason": None,
            "default_window": "30d" if "30d" in windows else next(iter(windows)),
            "windows": windows,        # Plan 005: cada preset com overview/by_campaign/by_ad/...
            # Janela que não veio fica REGISTRADA aqui, com o motivo. Antes a única pista de
            # uma janela perdida era a ausência da chave — e ninguém olha o que não existe.
            "janelas_falhas": falhas or None,
            **body,                    # 30d no nível raiz (compat com o front antigo)
            "ai": ai,
        }
        _write_json(ADS_JSON, out)
        aviso = f" · {len(falhas)} falharam: {', '.join(falhas)}" if falhas else ""
        print(f"  OK -> {ADS_JSON} ({len(windows)} janelas{aviso})")
    except Exception as exc:
        print(f"  [ads] pulada: {exc}", file=sys.stderr)
        if not ADS_JSON.exists():
            _write_status(ADS_JSON, "error", str(exc))


def _write_emit(path: str, emit: list[dict]) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(emit, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"  emit-ai -> {path} ({len(emit)} prompts, zero chamada à API)")


# id -> (arquivo publicado, chaves obrigatórias da resposta) — usado por --apply-ai.
# 'roteiros' saiu de organico em 13/08/2026 (decisão do operador: "não temos mais roteiros";
# a aba já estava escondida desde o Plano 158). Tem que casar com llm._SCHEMA_V2: exigir aqui
# o que o prompt não pede lá faria todo --apply-ai abortar sem gravar nada.
_AI_TARGETS: dict[str, Path] = {"organico": DASHBOARD_JSON, "loja": LOJA_JSON, "ads": ADS_JSON}
_AI_REQUIRED_KEYS: dict[str, set[str]] = {
    "organico": {"por_janela", "retencao_video"},
    "loja": {"por_janela"},
    "ads": {"diagnostico", "recomendacoes"},
}


_TOKEN_CLIENTE = re.compile(r"\[cliente:(\d+)\]")


def _preencher_nomes_clientes(valor, nomes: dict[str, str]):
    """Troca `[cliente:<id>]` pelo nome do cliente em todo texto da resposta (plano 305).
    O prompt de IA não leva nome de cliente porque passa pelo git (branch ia/prompts,
    Plano 139); o nome vem do loja.json que está sendo gravado, que já o traz da API da
    Loja Integrada. Id sem nome conhecido vira "cliente #<id>" — nunca fica o token cru."""
    if isinstance(valor, str):
        return _TOKEN_CLIENTE.sub(lambda m: nomes.get(m.group(1)) or f"cliente #{m.group(1)}", valor)
    if isinstance(valor, list):
        return [_preencher_nomes_clientes(v, nomes) for v in valor]
    if isinstance(valor, dict):
        return {k: _preencher_nomes_clientes(v, nomes) for k, v in valor.items()}
    return valor


def apply_ai(answers_path: str) -> int:
    """--apply-ai: NÃO coleta nada. Injeta respostas de IA geradas fora da API (Claude Code,
    plano Max) nos 3 JSON publicados, reusando a mesma preservação de roteiros do fluxo normal
    (ver main(), bloco de roteiros autorais). Resposta sem as chaves obrigatórias do seu id
    aborta SEM gravar (não grava lixo) — Plan 027."""
    try:
        answers = json.loads(Path(answers_path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"::error::--apply-ai: não deu para ler {answers_path}: {exc}", file=sys.stderr)
        return 1

    # Valida TUDO antes de gravar qualquer coisa.
    for entry in answers:
        aid = entry.get("id")
        required = _AI_REQUIRED_KEYS.get(aid)
        if required is None:
            print(f"::error::--apply-ai: id desconhecido '{aid}'", file=sys.stderr)
            return 1
        ai_in = entry.get("ai") or {}
        missing = required - set(ai_in.keys())
        if missing:
            print(f"::error::--apply-ai: resposta '{aid}' sem as chaves obrigatórias "
                  f"{sorted(missing)} — nada gravado", file=sys.stderr)
            return 1
        # A chave existir não basta: `por_janela: {}` passava na validação e publicava um
        # painel com todos os botões de janela vazios. É exatamente o buraco por onde
        # 14d/60d saíram do ar sem ninguém notar. Agora cada janela tem que estar lá.
        if "por_janela" in required:
            faltando = [k for k in analyze.WINDOWS if k not in (ai_in.get("por_janela") or {})]
            if faltando:
                print(f"::error::--apply-ai: resposta '{aid}' sem as janelas {faltando} em "
                      f"'por_janela' — nada gravado", file=sys.stderr)
                return 1

    for entry in answers:
        aid = entry["id"]
        ai = dict(entry["ai"])
        target = _AI_TARGETS[aid]
        doc = json.loads(target.read_text(encoding="utf-8")) if target.exists() else {}
        prev_ai = doc.get("ai") or {}
        ai["_source"] = "claude:code-max"
        ai["_at"] = datetime.now(TZ).isoformat(timespec="seconds")
        if aid == "organico":
            # mesma regra de main(): roteiros autorais do Claude não são perdidos se a
            # resposta nova não trouxer roteiros; se trouxer, marca como autoral de novo.
            if prev_ai.get("_roteiros_author") == "claude" and not ai.get("roteiros"):
                ai["roteiros"] = prev_ai.get("roteiros")
                ai["_roteiros_author"] = "claude"
            elif ai.get("roteiros"):
                ai["_roteiros_author"] = "claude"
        if aid == "loja":
            nomes = {str(c.get("cliente_id")): c.get("nome_completo")
                     for c in (doc.get("clientes_inativos") or []) + (doc.get("clientes") or [])
                     if isinstance(c, dict) and c.get("cliente_id") and c.get("nome_completo")}
            ai = _preencher_nomes_clientes(ai, nomes)
        doc["ai"] = ai
        _write_json(target, doc)
        print(f"  apply-ai: {aid} -> {target} (_source=claude:code-max)")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-ai", action="store_true", help="pula geração via Claude")
    ap.add_argument("--emit-ai", metavar="PATH",
                    help="coleta sem IA e despeja os 3 prompts (organico/loja/ads) em PATH — "
                         "zero chamada à API; a IA é gerada depois pelo Claude Code (Plan 027)")
    ap.add_argument("--apply-ai", metavar="PATH",
                    help="não coleta nada: aplica respostas de IA (geradas pelo Claude Code) de "
                         "PATH nos 3 JSON publicados (Plan 027)")
    ap.add_argument("--refresh-roteiros", action="store_true",
                    help="SEM EFEITO desde 13/08/2026: a IA não gera mais roteiros (llm._SCHEMA_V2). "
                         "A flag continua aqui só para não quebrar script antigo que a passe; "
                         "os roteiros já gravados seguem preservados de qualquer jeito.")
    ap.add_argument("--no-loja", action="store_true", help="não coleta a Loja Integrada")
    ap.add_argument("--no-ads", action="store_true", help="não coleta os Anúncios")
    ap.add_argument("--no-ga4", action="store_true", help="não cruza o tráfego do GA4 (Plano 040)")
    ap.add_argument("--only-loja", action="store_true", help="coleta só a Loja Integrada")
    ap.add_argument("--only-ads", action="store_true", help="coleta só os Anúncios")
    ap.add_argument("--only-ga4", action="store_true", help="coleta só o GA4 × Loja (Plano 040)")
    ap.add_argument("--probe-loja", action="store_true", help="só testa a autenticação da Loja e sai")
    ap.add_argument("--backfill-pedidos", action="store_true",
                    help="backfill ÚNICO do histórico completo de pedidos no banco (Plano 065) — "
                         "sem o cutoff de 95d; use com --desde/--ate. NÃO faz parte do daily")
    ap.add_argument("--desde", metavar="YYYY-MM-DD",
                    help="piso de data p/ --backfill-pedidos (default: até o 1º pedido da loja)")
    ap.add_argument("--ate", metavar="YYYY-MM-DD",
                    help="teto de data p/ --backfill-pedidos (default: hoje)")
    args = ap.parse_args()

    if args.apply_ai:
        return apply_ai(args.apply_ai)

    if args.backfill_pedidos:
        backfill_pedidos(args.desde, args.ate)
        return 0

    if args.emit_ai:
        args.no_ai = True   # --emit-ai nunca chama a API — só despeja os prompts

    if args.probe_loja:
        import loja_api
        out = loja_api.probe_auth()
        print(out.get("detail"))
        return 0 if out.get("ok") else 2

    emit: list[dict] | None = [] if args.emit_ai else None

    # Modos --only-*: rodam só aquele bloco (sem tocar IG/orgânico).
    if args.only_loja:
        run_loja(no_ai=args.no_ai, emit_to=emit)
        if emit is not None:
            _write_emit(args.emit_ai, emit)
        return 0
    if args.only_ads:
        run_ads(no_ai=args.no_ai, emit_to=emit)
        if emit is not None:
            _write_emit(args.emit_ai, emit)
        return 0
    if args.only_ga4:
        run_ga4(no_ai=args.no_ai)   # busca a Loja por conta própria (loja_raw=None)
        return 0

    print(f"== Coleta {_today()} · @{ig_api.os.getenv('INSTAGRAM_USERNAME','?')} ==")
    try:
        profile = snapshot_profile()
        demographics = snapshot_demographics()
        account_reach = snapshot_account_reach()
        stories = snapshot_stories()
        media = collect_media()
    except ig_api.IGError as exc:
        # Orgânico quebrado (ex.: token IG inválido/190) NÃO derruba Anúncios/Loja,
        # que têm credenciais próprias (Ads = System User durável). O dashboard.json
        # não é sobrescrito → mantém o último válido. O run sai 1 (alerta visível),
        # mas o commit de data/history/ no coleta-diaria.yml roda com if: always()
        # (plano 192) e publica o que Anúncios/Loja tiverem atualizado.
        print(f"::error::ORGÂNICO falhou — {exc}", file=sys.stderr)
        print("  Token do Instagram inválido/expirado: gere um novo e atualize o "
              "secret INSTAGRAM_ACCESS_TOKEN (dashboard.json mantido; Anúncios/Loja seguem).",
              file=sys.stderr)
        loja_raw = run_loja(no_ai=args.no_ai, emit_to=emit) if not args.no_loja else None
        if not args.no_ads:
            run_ads(no_ai=args.no_ai, emit_to=emit)
        if not args.no_ga4:
            run_ga4(no_ai=args.no_ai, loja_raw=loja_raw)   # reusa o raw da Loja (Plano 040)
        if emit is not None:
            _write_emit(args.emit_ai, emit)
        return 1

    print("· evolução de seguidores + alcance (séries temporais)...")
    growth = build_growth_series(profile.get("followers_count"))
    reach_evolution = ig_api.reach_series(30)

    print("· analisando...")
    analysis = analyze.analyze(media)

    if emit is not None:
        p, s, cp = llm.build_organico(analysis["windows"], profile, demographics)
        emit.append({"id": "organico", "instrucoes": p, "voz": cp, "schema": s})

    ai_sections = None
    if not args.no_ai:
        print("· gerando seções de IA (Claude)...")
        ai_sections = llm.generate(
            analysis["windows"], profile, demographics
        )
        print(f"  fonte: {ai_sections.get('_source')}")
        prev_ai = {}
        if DASHBOARD_JSON.exists():
            try:
                prev_ai = json.loads(DASHBOARD_JSON.read_text(encoding="utf-8")).get("ai") or {}
            except (json.JSONDecodeError, OSError):
                prev_ai = {}

        # Roteiros autorais do Claude (mais fiéis à voz do Tom): preservados entre os
        # runs diários — diagnóstico/recomendações seguem frescos do Claude, mas os
        # roteiros marcados _roteiros_author:'claude' não são sobrescritos.
        if not args.refresh_roteiros and prev_ai.get("_roteiros_author") == "claude" and prev_ai.get("roteiros"):
            ai_sections["roteiros"] = prev_ai["roteiros"]
            ai_sections["_roteiros_author"] = "claude"
            print("  roteiros: mantidos os autorais do Claude (use --refresh-roteiros p/ regenerar)")
        elif args.refresh_roteiros and str(ai_sections.get("_source", "")).startswith("claude"):
            # Regenerou com o Claude: marca como autoral p/ ser preservado nos próximos runs.
            ai_sections["_roteiros_author"] = "claude"
            print("  roteiros: regenerados pelo Claude e marcados como autorais")

    # Fallback deste run não apaga o diagnóstico real que está no ar; e --no-ai/--emit-ai
    # preservam o bloco anterior inteiro (inclui roteiros) em vez de gravar None.
    # Mesma regra da Loja e dos Anúncios — ver _ai_a_gravar().
    ai_sections = _ai_a_gravar(DASHBOARD_JSON, ai_sections)

    dashboard = {
        "generated_at": datetime.now(TZ).isoformat(timespec="seconds"),
        "account": {
            "username": profile.get("username"),
            "followers": profile.get("followers_count"),
            "follows": profile.get("follows_count"),
            "media_count": profile.get("media_count"),
            "biography": profile.get("biography"),
            "profile_picture_url": profile.get("profile_picture_url"),
        },
        "account_reach": account_reach,
        "reach_series": reach_evolution,
        "growth": growth,
        "demographics": demographics,
        "stories_today": stories,
        "analysis": analysis,
        "ai": ai_sections,
        "gaps": {
            "follower_history": "Evolução de seguidores reconstruída via follower_count "
                                "(estimativa, desde " + growth["history_since"] + "); "
                                "medições exatas pelos snapshots a partir de "
                                + growth["measured_since"] + ".",
            "views_series": "Views por dia não vêm em série na API (só agregado) — usamos "
                            "views por post e o total diário da conta.",
            "market_benchmark": "Benchmarks de mercado não existem na API orgânica — "
                                "usamos a média histórica da própria conta como referência.",
            "impressions": "‘Impressões’ correspondem à métrica `views` (impressions "
                           "foi descontinuada pela Meta).",
        },
    }
    DASHBOARD_JSON.parent.mkdir(parents=True, exist_ok=True)
    DASHBOARD_JSON.write_text(
        json.dumps(dashboard, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"OK -> {DASHBOARD_JSON}")

    # Blocos INDEPENDENTES e tolerantes: uma credencial faltando (Loja/Ads/GA4) NUNCA
    # derruba o orgânico, que já foi escrito acima.
    loja_raw = run_loja(no_ai=args.no_ai, emit_to=emit) if not args.no_loja else None
    if not args.no_ads:
        run_ads(no_ai=args.no_ai, emit_to=emit)
    if not args.no_ga4:
        run_ga4(no_ai=args.no_ai, loja_raw=loja_raw)   # reusa o raw da Loja (Plano 040)

    if emit is not None:
        _write_emit(args.emit_ai, emit)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
