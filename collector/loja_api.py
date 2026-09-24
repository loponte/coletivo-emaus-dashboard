"""
loja_api.py — Wrapper SOMENTE-LEITURA da API da Loja Integrada (api.awsli.com.br/v1).
Espelha o padrão de ig_api.py (get_safe/paginate/backoff). Nunca escreve na loja.

Autenticação: a Loja Integrada exige a chave_api da loja e, em geral, também uma
chave_aplicacao (identifica o app integrador). probe_auth() descobre, na prática,
qual formato/credencial autentica antes de coletarmos qualquer coisa.

Credenciais via env (collector/.env local ou Secrets no GitHub Actions):
  LOJA_API_KEY   (obrigatória) — a chave_api da loja
  LOJA_APP_KEY   (opcional)    — a chave_aplicacao, se a API exigir
"""
from __future__ import annotations
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests
from dotenv import load_dotenv

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/Sao_Paulo")
except Exception:
    TZ = timezone(timedelta(hours=-3))

_HERE = Path(__file__).resolve()
# collector/.env é a ÚNICA fonte (Plan 043); override=False → secrets do ambiente vencem (Actions).
_ENV_FILE = _HERE.parent / ".env"
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=False)

API_KEY = os.getenv("LOJA_API_KEY")
APP_KEY = os.getenv("LOJA_APP_KEY")
BASE_URL = "https://api.awsli.com.br/v1"
_TIMEOUT = 30
_MIN_INTERVAL = 0.7   # ~85 req/min, abaixo do limite documentado (~100/min)
_last_call = [0.0]

# Cache COMMITADO (fora de data/cache/, que é gitignored). Guarda os itens de
# pedido (imutáveis → busca incremental: só pedidos novos) e o catálogo
# nomes+preços+ativo de ~15k produtos (recarrega 1x/dia — 'ativo' muda a
# qualquer momento na LI, não é estável como nome/preço; ver bug 2026-07-20:
# produto reativado ficou "inativo" no painel por até 7 dias com o TTL antigo).
CACHE_PATH = _HERE.parent / "data" / "loja_cache.json"
RECENT_DAYS = 95          # janela de pedidos coberta (cobre 90d com folga)
CATALOG_TTL_DAYS = 1      # catálogo recarrega no máx. 1x/dia (acompanha o estoque, que já é diário)
_ITEMS_KEEP = 4000        # poda do cache de itens: mantém os N pedidos mais recentes
_SESSION = requests.Session()   # reuso de conexão p/ as buscas paralelas
_PAGE_RETRY_SLEEP = 4     # backoff entre rodadas de re-tentativa de página (_fetch_all_parallel); o teste zera


class LojaError(RuntimeError):
    pass


class LojaRedeIndisponivel(RuntimeError):
    """Todas as tentativas de rede falharam. Existe para o chamador distinguir
    'a Loja não respondeu' de 'a Loja respondeu vazio' — antes o `return resp` com
    a variável nunca atribuída levantava UnboundLocalError, que parece bug de
    código e é queda de rede (mesmo caso do ads_api.py:83-86, plano 178)."""


# ---- Formatos de autenticação a testar ---------------------------------------
# A Loja Integrada documenta o header Authorization no formato
# "chave_api <api> aplicacao <app>". Também testamos variações por querystring
# e só-chave_api, para o probe descobrir o que vale para esta conta.
def _auth_variants() -> list[dict]:
    variants = []
    if API_KEY and APP_KEY:
        variants.append({
            "name": "header: Authorization chave_api+aplicacao",
            "headers": {"Authorization": f"chave_api {API_KEY} aplicacao {APP_KEY}"},
            "params": {},
        })
        variants.append({
            "name": "query: chave_api+chave_aplicacao",
            "headers": {},
            "params": {"chave_api": API_KEY, "chave_aplicacao": APP_KEY},
        })
    if API_KEY:
        variants.append({
            "name": "header: Authorization chave_api (só)",
            "headers": {"Authorization": f"chave_api {API_KEY}"},
            "params": {},
        })
        variants.append({
            "name": "query: chave_api (só)",
            "headers": {},
            "params": {"chave_api": API_KEY},
        })
    return variants


# Preenchido por probe_auth(): o formato que autenticou.
_AUTH: dict | None = None


def _throttle() -> None:
    elapsed = time.time() - _last_call[0]
    if elapsed < _MIN_INTERVAL:
        time.sleep(_MIN_INTERVAL - elapsed)
    _last_call[0] = time.time()


def _request(path: str, params: dict | None, auth: dict, *, retries: int = 3):
    url = f"{BASE_URL}/{path.lstrip('/')}"
    p = dict(auth.get("params") or {})
    p.update(params or {})
    backoff = 4
    for attempt in range(retries):
        _throttle()
        try:
            resp = requests.get(url, params=p, headers=auth.get("headers") or {}, timeout=_TIMEOUT)
        except requests.RequestException as exc:
            print(f"  [rede] {exc} — retry em {backoff}s", file=sys.stderr)
            # teto de 60s: sem ele o backoff exponencial numa queda de DNS levou um run
            # de 7min30s para 5h31min (medido 18/07) e atravessou o horário de retry (138)
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        # 429/5xx = transitório → backoff
        if resp.status_code in (429, 500, 502, 503, 504) and attempt < retries - 1:
            print(f"  [transitório] HTTP {resp.status_code} — retry em {backoff}s", file=sys.stderr)
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        return resp
    raise LojaRedeIndisponivel(f"rede indisponível após {retries} tentativas: {url}")


# ---- Probe de autenticação ----------------------------------------------------
def probe_auth(verbose: bool = True) -> dict:
    """Descobre qual variante de auth funciona. Endpoints benignos (sem PII).
    Retorna {ok, auth_name, status, detail, needs_app_key}.
    """
    global _AUTH
    if not API_KEY:
        return {"ok": False, "detail": "LOJA_API_KEY ausente no ambiente.", "needs_app_key": False}

    probe_paths = ["produto/", "produto", "marca/"]
    results = []
    for auth in _auth_variants():
        for path in probe_paths:
            resp = _request(path, {"limit": 1}, auth, retries=2)
            body = ""
            try:
                body = resp.text[:200].replace("\n", " ")
            except Exception:
                pass
            row = {"auth": auth["name"], "path": path, "status": resp.status_code, "body": body}
            results.append(row)
            if verbose:
                print(f"  [{resp.status_code}] {auth['name']} · /{path}  {body[:120]}")
            if resp.status_code == 200:
                _AUTH = auth
                return {"ok": True, "auth_name": auth["name"], "status": 200,
                        "detail": "Autenticou.", "needs_app_key": "aplicacao" in auth["name"] or "chave_aplicacao" in auth["name"],
                        "sample": body}
            # 401/403 com mensagem ajuda a entender se falta a 2ª chave
            time.sleep(0.2)

    # nenhum 200
    statuses = sorted({r["status"] for r in results})
    needs_app = (not APP_KEY)
    detail = (f"Nenhuma variante autenticou (status vistos: {statuses}). "
              + ("Provável necessidade da chave_aplicacao (LOJA_APP_KEY)." if needs_app
                 else "Verifique se a API Pública está habilitada no plano da loja."))
    return {"ok": False, "status": statuses, "detail": detail, "needs_app_key": needs_app,
            "results": results}


# ---- Acesso autenticado (após probe) -----------------------------------------
def _ensure_auth() -> dict:
    global _AUTH
    if _AUTH is None:
        r = probe_auth(verbose=False)
        if not r.get("ok"):
            raise LojaError(r.get("detail", "Falha de autenticação na Loja Integrada."))
    return _AUTH  # type: ignore[return-value]


def get_safe(path: str, params: dict | None = None) -> dict | None:
    try:
        auth = _ensure_auth()
        resp = _request(path, params, auth)
        if resp.status_code != 200:
            print(f"  [aviso] HTTP {resp.status_code} em /{path}", file=sys.stderr)
            return None
        return resp.json()
    except (LojaError, ValueError) as exc:
        print(f"  [aviso] indisponível (/{path}): {exc}", file=sys.stderr)
        return None


def paginate(path: str, params: dict | None = None, *, max_items: int = 5000):
    """Itera itens de um endpoint paginado da Loja Integrada.

    A API (estilo Tastypie) costuma responder {"meta": {...,"next":...}, "objects": [...]}.
    Também tolera {"data":[...]} ou uma lista pura. Segue 'meta.next' até esgotar.
    """
    auth = _ensure_auth()
    p = dict(params or {})
    p.setdefault("limit", 50)
    offset = 0
    count = 0
    while True:
        p["offset"] = offset
        resp = _request(path, p, auth)
        if resp.status_code != 200:
            print(f"  [aviso] HTTP {resp.status_code} em /{path} (offset={offset})", file=sys.stderr)
            return
        data = resp.json()
        if isinstance(data, list):
            items, nxt = data, None
        else:
            items = data.get("objects") or data.get("data") or []
            nxt = (data.get("meta") or {}).get("next")
        for it in items:
            yield it
            count += 1
            if count >= max_items:
                return
        if not items or len(items) < p["limit"]:
            return
        offset += p["limit"]
        if not nxt and not items:
            return


def fetch_all(path: str, params: dict | None = None, *, max_items: int = 5000) -> list:
    return list(paginate(path, params, max_items=max_items))


# ---- Helpers de tempo / parsing ----------------------------------------------
def _num(x) -> float:
    try:
        return float(str(x).replace(",", "."))
    except (TypeError, ValueError):
        return 0.0


def _parse_iso(s):
    if not s:
        return None
    try:
        return datetime.strptime(str(s)[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=TZ)
    except ValueError:
        return None


def _last_seg(uri):
    """'/api/v1/produto/103046370' -> '103046370'."""
    if not uri:
        return None
    return str(uri).rstrip("/").split("/")[-1]


def _age_days(iso) -> int | None:
    dt = _parse_iso(iso)
    return (datetime.now(TZ) - dt).days if dt else None


# ---- GET tolerante via Session (para buscas paralelas) -----------------------
def _get_json(path_or_url, params: dict | None = None, *, tries: int = 3):
    """GET tolerante. Aceita caminho ('pedido/..') ou URL absoluta (resource_uri).
    Devolve dict/list em 200, ou None. Seguro para uso concorrente."""
    auth = _ensure_auth()
    url = (path_or_url if str(path_or_url).startswith("http")
           else f"{BASE_URL}/{str(path_or_url).lstrip('/')}")
    p = dict(auth.get("params") or {}); p.update(params or {})
    h = auth.get("headers") or {}
    backoff = 2.0
    for _ in range(tries):
        try:
            r = _SESSION.get(url, params=p, headers=h, timeout=_TIMEOUT)
        except requests.RequestException:
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        if r.status_code == 200:
            try:
                return r.json()
            except ValueError:
                return None
        if r.status_code in (429, 500, 502, 503, 504):
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        return None
    return None


def _fetch_all_parallel(path: str, *, page: int = 50, workers: int = 8) -> list:
    """Busca TODOS os objetos de um endpoint paginado (estilo Tastypie) em paralelo
    por offset — usado para o catálogo/estoque de ~15k produtos e p/ os cupons.

    NUNCA devolve resultado truncado em silêncio. A LI derruba requisições sob
    concorrência: _get_json() devolve None ao esgotar as tentativas dele, e a versão
    antiga virava isso em `[]` — a página inteira sumia SEM ERRO (medido: 3 rodadas
    contra o total_count de /cupom/ deram 11181, 11681 e 11631 objetos de 11681; o
    cupons.json commitado perdeu 44 cupons assim). Aqui a página que falha é
    RE-TENTADA, e se ainda faltar a função LEVANTA — os chamadores (collect.run_loja
    / collect._write_cupons) têm blindagem `except Exception` e preservam o último
    JSON bom, o que é infinitamente melhor que sobrescrevê-lo com dado incompleto.
    """
    first = _get_json(path, {"limit": page, "offset": 0})
    if not isinstance(first, dict):
        # A 1ª página FALHOU (_get_json esgotou as tentativas dele) — devolver [] aqui é
        # o MESMO bug das páginas sumindo em silêncio, só que pior: fetch_catalog() e
        # fetch_stock() não têm guarda contra lista vazia e leriam a loja como se não
        # tivesse produto nenhum. Atenção à distinção: coleção legitimamente VAZIA volta
        # como dict com total_count=0 e segue o fluxo normal, devolvendo [] SEM erro.
        raise LojaError(f"/{path}: a primeira página não veio "
                        f"({'sem resposta' if first is None else type(first).__name__}) "
                        "— abortado para não ingerir uma coleção vazia como se fosse real")
    total = int((first.get("meta") or {}).get("total_count") or 0)
    pages = {0: list(first.get("objects") or [])}
    faltando = list(range(page, total, page))

    def work(off):
        d = _get_json(path, {"limit": page, "offset": off})
        objs = (d or {}).get("objects")
        # página com offset < total NUNCA vem legitimamente vazia — [] aqui é falha,
        # não fim de lista. Devolve None p/ o offset entrar na re-tentativa.
        return off, (objs if objs else None)

    for rodada in range(3):
        if not faltando:
            break
        if rodada:
            time.sleep(_PAGE_RETRY_SLEEP * rodada)   # respira: a falha é de carga
        # a falha é POR CONCORRÊNCIA — insistir com os mesmos 8 workers só repete o
        # erro. A re-tentativa vai com paralelismo baixo, de propósito.
        w = workers if rodada == 0 else 2
        with ThreadPoolExecutor(max_workers=w) as ex:
            for off, objs in ex.map(work, faltando):
                if objs is not None:
                    pages[off] = objs
        faltando = [o for o in faltando if o not in pages]

    if faltando:
        got = sum(len(v) for v in pages.values())
        raise LojaError(f"/{path}: {len(faltando)} página(s) falharam após 3 rodadas "
                        f"({got}/{total} objetos) — abortado para não ingerir dado truncado")
    objs = [o for off in sorted(pages) for o in pages[off]]
    # Página que volta OK mas com objeto REPETIDO é o outro modo de falha da LI
    # (ordem instável entre offsets) — o dado some sem erro. Aqui só denunciamos:
    # levantar quebraria coletas que já convivem com isso. Quem precisa do dado
    # completo completa com _fetch_por_id (ver fetch_catalog).
    unicos = {str(o.get("id")) for o in objs if o.get("id") is not None}
    if unicos and len(unicos) < len(objs):
        print(f"  [paginação] /{path}: {len(objs)} objetos baixados mas só {len(unicos)} "
              f"únicos — {len(objs) - len(unicos)} perdidos por ordem instável", file=sys.stderr)
    return objs


def _fetch_por_id(path_fmt: str, ids, *, workers: int = 8) -> dict:
    """GET individual em paralelo — tapa os buracos que a paginação da LI deixa.

    A paginação por offset de ALGUNS endpoints da LI não tem ordem estável: a
    página volta com HTTP 200 e objetos VÁLIDOS, só que repetidos, e outros
    objetos nunca aparecem em offset nenhum. _fetch_all_parallel não pega isso
    (ela só detecta página que FALHA). Medido em 2026-07-21 contra
    /produto_preco/: 15.292 objetos baixados, ~10.800 únicos, ~4.500 produtos
    sem preço — e o conjunto perdido MUDA a cada rodada. Aumentar `page` não
    resolve (com 100 ainda faltam 3.801; com 200 a API recusa a 1ª página).

    Devolve {id: objeto} só com o que respondeu; id que falhou fica de fora
    (o chamador decide se isso é fatal).
    """
    ids = [str(i) for i in dict.fromkeys(ids)]
    if not ids:
        return {}
    with ThreadPoolExecutor(max_workers=workers) as ex:
        res = ex.map(lambda i: (i, _get_json(path_fmt % i)), ids)
        return {i: d for i, d in res if isinstance(d, dict)}


# ---- Pedidos (nível-pedido) + itens (detalhe, cache incremental) -------------
def recent_orders(days: int = RECENT_DAYS, max_pages: int = 240) -> list:
    """Pedidos do mais recente para trás até `days`. A LISTA não traz itens (só o
    detalhe traz) — aqui ficamos no nível-pedido (barato e sempre fresco)."""
    cutoff = datetime.now(TZ) - timedelta(days=days)
    out, offset = [], 0
    for _ in range(max_pages):
        data = _get_json("pedido/", {"limit": 50, "offset": offset, "order_by": "-data_criacao"})
        if data is None:
            # Falha de rede não é fim-de-lista (plano 178). Antes, `(data or {})`
            # transformava None em vazio e o `break` publicava a lista PARCIAL com
            # status ok: falha na 1ª página virava receita R$ 0 na tela, falha no
            # meio virava receita menor — e nada denuncia, porque a guarda do
            # deploy-data.sh confere só o bloco `ai`.
            raise LojaRedeIndisponivel(f"falha ao paginar pedido/ no offset {offset}")
        objs = data.get("objects") or []
        if not objs:
            break
        stop = False
        for o in objs:
            dt = _parse_iso(o.get("data_criacao"))
            if dt and dt < cutoff:
                stop = True; break
            sit = o.get("situacao") or {}
            out.append({
                "numero": o.get("numero"),
                "resource_uri": o.get("resource_uri"),
                "data": o.get("data_criacao"),
                "total": _num(o.get("valor_total")),
                "subtotal": _num(o.get("valor_subtotal")),
                "desconto": _num(o.get("valor_desconto")),
                "cliente": o.get("cliente"),
                "situacao": sit.get("nome"),
                "cancelado": bool(sit.get("cancelado")),
                "final": bool(sit.get("final")),
            })
        if stop or len(objs) < 50:
            break
        offset += 50
    return out


def _parse_bound(s):
    """Aceita 'YYYY-MM-DD', 'YYYY-MM-DDTHH:MM:SS' ou datetime → datetime TZ-aware, ou None.
    _parse_iso() só aceita o formato com hora; o backfill (065) recebe datas puras da CLI."""
    if s is None:
        return None
    if isinstance(s, datetime):
        return s if s.tzinfo else s.replace(tzinfo=TZ)
    txt = str(s)[:19]
    for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(txt, fmt).replace(tzinfo=TZ)
        except ValueError:
            continue
    return None


def orders_since(desde=None, ate=None, max_pages: int = 5000) -> list:
    """Igual a recent_orders, mas o cutoff é a data `desde` (None = vai até o 1º pedido da
    loja). Usado SÓ pelo backfill histórico (Plano 065) — o fluxo diário segue com
    recent_orders(95d). `ate` (opcional): PULA pedidos com data > ate (não para, só filtra).
    ponytail: cópia do corpo de recent_orders com o cutoff fixo trocado por piso/teto."""
    piso = _parse_bound(desde)   # None = sem piso (varre até o 1º pedido)
    teto = _parse_bound(ate)     # None = sem teto (começa do mais recente)
    out, offset = [], 0
    for _ in range(max_pages):
        data = _get_json("pedido/", {"limit": 50, "offset": offset, "order_by": "-data_criacao"})
        if data is None:
            # Falha de rede não é fim-de-lista (plano 178). Antes, `(data or {})`
            # transformava None em vazio e o `break` publicava a lista PARCIAL com
            # status ok: falha na 1ª página virava receita R$ 0 na tela, falha no
            # meio virava receita menor — e nada denuncia, porque a guarda do
            # deploy-data.sh confere só o bloco `ai`.
            raise LojaRedeIndisponivel(f"falha ao paginar pedido/ no offset {offset}")
        objs = data.get("objects") or []
        if not objs:
            break
        stop = False
        for o in objs:
            dt = _parse_iso(o.get("data_criacao"))
            if piso and dt and dt < piso:
                stop = True; break
            if teto and dt and dt > teto:
                continue   # ainda acima da janela (mais novo que 'ate'): pula sem parar
            sit = o.get("situacao") or {}
            out.append({
                "numero": o.get("numero"),
                "resource_uri": o.get("resource_uri"),
                "data": o.get("data_criacao"),
                "total": _num(o.get("valor_total")),
                "subtotal": _num(o.get("valor_subtotal")),
                "desconto": _num(o.get("valor_desconto")),
                "cliente": o.get("cliente"),
                "situacao": sit.get("nome"),
                "cancelado": bool(sit.get("cancelado")),
                "final": bool(sit.get("final")),
            })
        if stop or len(objs) < 50:
            break
        offset += 50
    return out


def _order_items(resource_uri):
    """Detalhe do pedido (via resource_uri, que usa o NÚMERO, não o id) → itens slim.
    Item de pedido é imutável, então isto é cacheado uma vez por pedido."""
    url = (f"https://api.awsli.com.br{resource_uri}"
           if str(resource_uri).startswith("/api/") else resource_uri)
    d = _get_json(url)
    if not isinstance(d, dict):
        return None
    cli = d.get("cliente") or {}
    itens = [{
        "produto": _last_seg(it.get("produto")),
        "nome": it.get("nome"),
        "sku": it.get("sku"),
        "qtd": _num(it.get("quantidade")) or 1.0,
        "subtotal": _num(it.get("preco_subtotal") or it.get("preco_venda")),
    } for it in (d.get("itens") or [])]
    # Campos de pedido p/ a seção Pedidos + filtros (Plan 013). Tudo tolerante a None.
    # 'envios[0]': forma de envio (PAC/Sedex/Motoboy) + 'objeto' = código de rastreio.
    envios = d.get("envios") or []
    env0 = (envios[0] or {}) if envios else {}
    forma = (env0.get("forma_envio") or {}).get("nome")
    # 'pagamentos[0].forma_pagamento' é um dict ({nome, codigo, ...}); cai pra
    # pagamento_tipo/codigo se não houver nome legível.
    pgs = d.get("pagamentos") or []
    pg0 = (pgs[0] or {}) if pgs else {}
    fp = pg0.get("forma_pagamento")
    if isinstance(fp, dict):
        fp = fp.get("nome") or pg0.get("pagamento_tipo") or fp.get("codigo")
    forma_pg = fp or pg0.get("pagamento_tipo")
    end = d.get("endereco_entrega") or {}
    sit = d.get("situacao") or {}
    return {
        "cliente_id": _last_seg(cli.get("resource_uri")) or cli.get("cpf") or cli.get("email"),
        "cliente_nome": cli.get("nome"),
        "email": cli.get("email"),
        "forma_entrega": forma,
        "rastreamento": env0.get("objeto"),
        "forma_pagamento": forma_pg,
        "cep": (str(end.get("cep") or "").replace("-", "") or None),
        "cidade": end.get("cidade"),
        "estado": end.get("estado"),
        "situacao": sit.get("nome"),
        "cupom": d.get("cupom_desconto"),
        "utm_campaign": d.get("utm_campaign"),
        "itens": itens,
    }


def enrich_items(orders, cache, *, workers: int = 6, max_new=None, log=print) -> int:
    """Busca o detalhe (itens) só dos pedidos AINDA não cacheados. Paralelo e tolerante."""
    items = cache.setdefault("items", {})
    # Plan 010/013: além dos pedidos novos, re-busca os cacheados que ainda não têm
    # os campos do slim atual (backfill único; 'email' entrou no Plan 013 e marca os
    # itens antigos a re-enriquecer; depois de preenchido, são pulados).
    todo = [o for o in orders if o.get("resource_uri") and
            (str(o.get("numero")) not in items
             or "email" not in items[str(o.get("numero"))])]
    if max_new is not None:
        todo = todo[:max_new]
    if not todo:
        return 0
    log(f"  loja: buscando itens de {len(todo)} pedidos novos (paralelo x{workers})...")

    def work(o):
        return str(o["numero"]), _order_items(o["resource_uri"])

    done = 0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        for num, slim in ex.map(work, todo):
            if slim is not None:
                items[num] = slim; done += 1
    log(f"  loja: {done} pedidos com itens cacheados (total no cache: {len(items)})")
    return done


def _prune_items(cache, keep: int = _ITEMS_KEEP) -> None:
    """Mantém só os N pedidos mais recentes no cache (números são crescentes)."""
    items = cache.get("items", {})
    if len(items) <= keep:
        return
    nums = sorted(items.keys(), key=lambda x: int(x) if str(x).isdigit() else 0)
    for n in nums[:-keep]:
        items.pop(n, None)


# ---- Catálogo (nomes+preços) e estoque dos ~15k produtos ---------------------
def fetch_catalog() -> dict:
    """{produto_id: {nome, sku, cheio, promocional, ativo, apelido, cats}} — estável, cacheado.
    `apelido` é o slug/URL da página do produto na loja (ex. '/camiseta-oversized-brasil');
    variações herdam um apelido lixo — só o produto-pai traz um começando com '/'. É a chave
    de junção com o `pagePath` do GA4 (Plano 040). `cats` = ids de categoria do produto na LI
    (Plano 049) — a LISTA `produto/` já traz `categorias` inline (confirmado 2026-07-06), sem
    precisar de GET de detalhe por produto."""
    prods = _fetch_all_parallel("produto/")
    precos = _fetch_all_parallel("produto_preco/")
    price_by_pid = {}
    for pr in precos:
        pid = _last_seg(pr.get("produto"))
        if pid:
            price_by_pid[pid] = {"cheio": _num(pr.get("cheio")),
                                 "promocional": _num(pr.get("promocional"))}
    # A paginação de /produto_preco/ perde ~30% dos produtos por ordem instável
    # (medido 2026-07-21: 15.292 baixados, ~10.800 únicos, e o conjunto perdido
    # muda a cada rodada). Sem isto, ~4.500 produtos ficariam com preço 0,0 e
    # sumiriam da tabela de preços do painel (loja_analyze.py:208 filtra `if cheio`)
    # de forma intermitente, sem erro nenhum. O GET individual aceita o id do
    # PRODUTO no path (produto_preco/<produto_id>/) e devolve o registro certo.
    faltantes = [str(p.get("id")) for p in prods
                 if str(p.get("id")) not in price_by_pid and p.get("id") is not None]
    if faltantes:
        print(f"  loja: completando preço de {len(faltantes)} produto(s) que a paginação perdeu...",
              file=sys.stderr)
        for pid, pr in _fetch_por_id("produto_preco/%s/", faltantes).items():
            price_by_pid[pid] = {"cheio": _num(pr.get("cheio")),
                                 "promocional": _num(pr.get("promocional"))}
        ainda = [p for p in faltantes if p not in price_by_pid]
        if ainda:
            print(f"  loja: {len(ainda)} produto(s) seguem sem preço após o GET individual "
                  f"(ex.: {ainda[:3]})", file=sys.stderr)
    cat = {}
    for p in prods:
        pid = str(p.get("id"))
        pr = price_by_pid.get(pid, {})
        cat[pid] = {"nome": p.get("nome") or "(sem nome)", "sku": p.get("sku") or "",
                    "cheio": pr.get("cheio", 0.0), "promocional": pr.get("promocional", 0.0),
                    "ativo": bool(p.get("ativo")), "apelido": p.get("apelido") or "",
                    # `url` é o ÚNICO link de vitrine confiável. NÃO construa a partir do
                    # `apelido`: medido 27/07 que os dois DIVERGEM e o apelido dá 404 —
                    # apelido '/jaqueta-cristo-black-20' vs url '/jaqueta-cristo-black-2-0',
                    # apelido '/camiseta-street-jesus-is-king-caramelo' vs url
                    # '/camiseta-street-jesus-is-king'. E não existe forma por id
                    # (`/produto/<id>`, `/produto/<id>.html` e `/<id>` todos dão 404).
                    "url": p.get("url") or "",
                    "cats": [_last_seg(u) for u in (p.get("categorias") or []) if _last_seg(u)],
                    # Plano 299 — relógio de "mudou" pro backfill de imagem (fetch_imagens_pais):
                    # sem chamada nova, a listagem `produto/` já traz o campo.
                    "data_modificacao": p.get("data_modificacao") or ""}
    return cat


def fetch_vitrine() -> dict:
    """{produto_id: {url, ativo, removido}} — só a listagem `produto/`, SEM preço (Plano 153).

    Existe separado do `fetch_catalog()` porque aquele também varre `produto_preco/` e ainda
    faz GET individual dos ~4.500 que a paginação de preço perde — passa de 2 min. Aqui são
    ~306 páginas em 8 workers: 43 s medidos para os 15.294.

    Devolve os TRÊS campos que decidem o link do produto, do mesmo request:
      · `url` — o ÚNICO link de vitrine confiável. Não construa do `apelido` (divergem, dá
        404) nem por id (`/produto/<id>` e variantes: 404). Ver fetch_catalog.
      · `removido` — o `catalog` cacheado NÃO tem esse campo, e sem ele produto DELETADO era
        semeado como vivo: aparecia no índice do painel e o link dava 404 (medido 27/07 em
        'MOLETOM MASCULINO LONGLINE HOLY' e 'ATACADO POLIANA', ambos `removido: true`).
      · `ativo` — fresco, porque o cache pode ter horas de idade."""
    return {str(p["id"]): {"url": p.get("url") or "",
                           "ativo": bool(p.get("ativo")),
                           "removido": bool(p.get("removido"))}
            for p in _fetch_all_parallel("produto/") if p.get("id") is not None}


def _extrai_imagem(produto: dict) -> str | None:
    """URL da imagem de UM produto-pai (Plano 299), do formato do `GET /v1/produto/{id}`
    (a listagem `produto/` não traz imagem — só o detalhe). Medida 380x380 em
    cdn.awsli.com.br, SEM assinatura (link estável, ao contrário do Bling — ver
    bling_produtos_sync.php). Prefere `imagem_principal.media`; sem ela, a primeira de
    `imagens[].media`. `None` = produto sem foto cadastrada na Loja Integrada."""
    principal = produto.get("imagem_principal")
    if isinstance(principal, dict) and principal.get("media"):
        return str(principal["media"])
    imagens = produto.get("imagens") or []
    if imagens and isinstance(imagens[0], dict) and imagens[0].get("media"):
        return str(imagens[0]["media"])
    return None


def fetch_imagens_pais(ids: list[str]) -> dict[str, str | None]:
    """{produto_id: url|None} — 1 GET de DETALHE por id (Plano 299; a listagem não traz
    imagem). Usa `_fetch_por_id` (paralelo, MESMO throttle de sempre — não é um caminho
    de rede novo, é o mesmo já usado pra completar preço em fetch_catalog()). Id que
    falhar (rede/404) fica de fora do resultado — o chamador decide o que fazer."""
    detalhes = _fetch_por_id("produto/%s/", ids)
    return {pid: _extrai_imagem(d) for pid, d in detalhes.items()}


def fetch_categorias() -> dict:
    """{categoria_id: {nome, pai}} — árvore de categorias da LI (127 nós, 2026-07-06). Tolerante:
    falhou → dict vazio (Plano 049 cai no fallback por nome de produto, nunca derruba o pipeline)."""
    try:
        rows = _fetch_all_parallel("categoria/")
    except Exception:
        return {}
    return {str(c.get("id")): {"nome": c.get("nome") or "", "pai": _last_seg(c.get("categoria_pai"))}
            for c in rows if c.get("id") is not None}


def fetch_stock() -> dict:
    """{produto_id: quantidade_disponivel} — muda todo dia, buscado fresco a cada run."""
    rows = _fetch_all_parallel("produto_estoque/")
    stock = {}
    for e in rows:
        pid = _last_seg(e.get("produto"))
        if pid is None:
            continue
        q = e.get("quantidade_disponivel")
        if q is None:
            q = e.get("quantidade")
        stock[pid] = _num(q)
    return stock


def fetch_cupons() -> list:
    """Catálogo de cupons da LI (endpoint /cupom/). O banco de pedidos só enxerga cupom
    que JÁ vendeu; o catálogo traz também os que ainda não venderam — e o `quantidade`
    (usos RESTANTES, decrementa a cada uso), que alimenta o alerta de cupom prestes a
    travar (Plano 070).

    Descarta código PURAMENTE numérico: 90% do catálogo são vouchers automáticos do
    "Fidelizar Mais" (um por cliente, ex.: '260799412914149'). NÃO descarte "começa com
    dígito" — '10WIL', '377OFF' e '6919FRETE' são cupons reais.

    NOTA: /cupom/ quebra com limit=200 (HTTP 400) — mantenha page=50.
    """
    out = []
    for c in _fetch_all_parallel("cupom/", page=50, workers=8):
        cod = str(c.get("codigo") or "").strip()
        if not cod or cod.isdigit():
            continue
        out.append({
            "codigo": cod.upper(),
            "descricao": (c.get("descricao") or "").strip()[:120],
            "valor": _num(c.get("valor")),
            "tipo": c.get("tipo"),                          # 'porcentagem' | 'fixo'
            "ativo": bool(c.get("ativo")),
            "validade": c.get("validade"),                  # ISO ou None
            "usos_li": int(_num(c.get("quantidade_usada"))),
            "restante": int(_num(c.get("quantidade"))),     # usos que ainda cabem
            "por_cliente": int(_num(c.get("quantidade_por_cliente"))),   # usos permitidos por CLIENTE
            "criado_em": c.get("data_criacao"),
        })
    return out


# ---- Cache committado --------------------------------------------------------
def _load_cache() -> dict:
    try:
        return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _save_cache(cache) -> None:
    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")


def discover() -> dict:
    """1º run real: chaves de 1 registro de cada recurso (apoio ao mapeamento)."""
    out = {}
    for name, path in (("pedido", "pedido/"), ("produto", "produto/"),
                       ("produto_estoque", "produto_estoque/"), ("produto_preco", "produto_preco/"),
                       ("cliente", "cliente/")):
        sample = next(iter(paginate(path, {"limit": 1}, max_items=1)), None)
        out[name] = sorted(sample.keys()) if isinstance(sample, dict) else sample
    return out


def collect_all(days: int = RECENT_DAYS, *, max_new_items=None, log=print) -> dict:
    """Coleta tudo da Loja (somente leitura, com cache incremental). Tolerante:
    sem auth → 'awaiting_credentials'. Devolve {orders, items, catalog, stock}."""
    probe = probe_auth(verbose=False)
    if not probe.get("ok"):
        return {"status": "awaiting_credentials", "reason": probe.get("detail")}
    try:
        cache = _load_cache()
        orders = recent_orders(days)
        log(f"  loja: {len(orders)} pedidos nos últimos {days}d")
        enrich_items(orders, cache, max_new=max_new_items, log=log)
        _prune_items(cache)
        cat_age = _age_days(cache.get("catalog_synced"))
        # invalida o cache também se o catálogo antigo não tiver `cats` (Plano 049) —
        # sem isso, o campo novo só apareceria depois de o TTL de 7 dias expirar.
        catalog_sem_cats = bool(cache.get("catalog")) and not any(
            isinstance(m, dict) and "cats" in m for m in cache["catalog"].values())
        if not cache.get("catalog") or cat_age is None or cat_age >= CATALOG_TTL_DAYS or catalog_sem_cats:
            log("  loja: sincronizando catálogo (nomes+preços+categorias de ~15k produtos)...")
            cache["catalog"] = fetch_catalog()
            cache["catalog_synced"] = datetime.now(TZ).isoformat(timespec="seconds")
        cats_age = _age_days(cache.get("categorias_synced"))
        if not cache.get("categorias") or cats_age is None or cats_age >= CATALOG_TTL_DAYS:
            log("  loja: sincronizando árvore de categorias...")
            cache["categorias"] = fetch_categorias()
            cache["categorias_synced"] = datetime.now(TZ).isoformat(timespec="seconds")
        _save_cache(cache)
        log("  loja: sincronizando estoque...")
        stock = fetch_stock()
        return {
            "status": "ok",
            "orders": orders,
            "items": cache.get("items", {}),
            "catalog": cache.get("catalog", {}),
            "categorias": cache.get("categorias", {}),
            "stock": stock,
            "counts": {"orders": len(orders), "produtos": len(cache.get("catalog", {})),
                       "estoque": len(stock), "itens_cache": len(cache.get("items", {}))},
        }
    except LojaError as exc:
        return {"status": "error", "reason": str(exc)}


def sync_recent_orders(days: int) -> dict:
    """Sincronização LEVE (Plano 060): só pedidos recentes + itens (cache
    incremental) — SEM catálogo/estoque/categorias. Existe para manter um banco
    de clientes/pedidos fresco com alta frequência (a cada poucos minutos),
    sem o custo de collect_all() completo (que também sincroniza ~15k produtos
    e estoque, e é usado 1x/dia pela coleta pesada). Tolerante: sem auth ->
    'awaiting_credentials'; erro de rede -> 'error' (não derruba o chamador)."""
    probe = probe_auth(verbose=False)
    if not probe.get("ok"):
        return {"status": "awaiting_credentials", "reason": probe.get("detail")}
    try:
        cache = _load_cache()
        orders = recent_orders(days)
        enrich_items(orders, cache, log=lambda *a: None)
        _prune_items(cache)
        _save_cache(cache)
        return {"status": "ok", "orders": orders, "items": cache.get("items", {})}
    except LojaError as exc:
        return {"status": "error", "reason": str(exc)}


if __name__ == "__main__":
    import argparse
    _ap = argparse.ArgumentParser()
    _ap.add_argument("--discover", action="store_true", help="dump das chaves de cada recurso (1º run real)")
    _args = _ap.parse_args()
    if _args.discover:
        import json as _json
        if not probe_auth(verbose=False).get("ok"):
            print("Auth falhou — defina LOJA_APP_KEY antes do discover.")
            raise SystemExit(1)
        print(_json.dumps(discover(), ensure_ascii=False, indent=2))
        raise SystemExit(0)
    print("== Probe de autenticação · Loja Integrada ==")
    print(f"   LOJA_API_KEY: {'definida' if API_KEY else 'AUSENTE'} · "
          f"LOJA_APP_KEY: {'definida' if APP_KEY else 'ausente'}")
    out = probe_auth()
    print("\n== Resultado ==")
    for k, v in out.items():
        if k == "results":
            continue
        print(f"  {k}: {v}")
