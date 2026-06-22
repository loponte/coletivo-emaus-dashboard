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
import os
import sys
import time
from pathlib import Path

import requests
from dotenv import load_dotenv

_HERE = Path(__file__).resolve()
_ESTRUTURA = _HERE.parents[2]
# Carrega .env do collector e, como reserva, o de claude-instagram (sem 'break':
# queremos as duas fontes, mas variáveis já definidas no ambiente têm precedência).
for _cand in (_HERE.parent / ".env", _ESTRUTURA / "claude-instagram" / ".env"):
    if _cand.exists():
        load_dotenv(_cand, override=False)

API_KEY = os.getenv("LOJA_API_KEY")
APP_KEY = os.getenv("LOJA_APP_KEY")
BASE_URL = "https://api.awsli.com.br/v1"
_TIMEOUT = 30
_MIN_INTERVAL = 0.7   # ~85 req/min, abaixo do limite documentado (~100/min)
_last_call = [0.0]


class LojaError(RuntimeError):
    pass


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
            time.sleep(backoff); backoff *= 2; continue
        # 429/5xx = transitório → backoff
        if resp.status_code in (429, 500, 502, 503, 504) and attempt < retries - 1:
            print(f"  [transitório] HTTP {resp.status_code} — retry em {backoff}s", file=sys.stderr)
            time.sleep(backoff); backoff *= 2; continue
        return resp
    return resp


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


# Endpoints de alto nível (somente leitura). Os caminhos seguem a doc pública da
# Loja Integrada; ajustáveis após o 1º run real (ver discover()).
def pedidos(since_iso: str | None = None, max_items: int = 5000) -> list:
    params = {}
    if since_iso:
        params["since_criado"] = since_iso
    return fetch_all("pedido/", params, max_items=max_items)


def produtos(max_items: int = 5000) -> list:
    return fetch_all("produto/", max_items=max_items)


def produto_estoques(max_items: int = 5000) -> list:
    return fetch_all("produto_estoque/", max_items=max_items)


def produto_precos(max_items: int = 5000) -> list:
    return fetch_all("produto_preco/", max_items=max_items)


def clientes(max_items: int = 5000) -> list:
    return fetch_all("cliente/", max_items=max_items)


def discover() -> dict:
    """1º run real: coleta 1 registro de cada recurso e devolve as CHAVES de cada
    um — serve para finalizar o mapeamento de campos em loja_analyze.py sem adivinhar.
    """
    out = {}
    for name, path in (("pedido", "pedido/"), ("produto", "produto/"),
                       ("produto_estoque", "produto_estoque/"), ("produto_preco", "produto_preco/"),
                       ("cliente", "cliente/")):
        sample = next(iter(paginate(path, {"limit": 1}, max_items=1)), None)
        out[name] = sorted(sample.keys()) if isinstance(sample, dict) else sample
    return out


def collect_all(since_iso: str | None = None) -> dict:
    """Coleta tudo da Loja (somente leitura). Tolerante a falha: se a auth não
    passa (falta chave_aplicacao), devolve status 'awaiting_credentials'.
    Retorna RAW (pedidos/produtos/estoque/precos/clientes) para loja_analyze.py.
    """
    probe = probe_auth(verbose=False)
    if not probe.get("ok"):
        return {"status": "awaiting_credentials", "reason": probe.get("detail")}
    try:
        return {
            "status": "ok",
            "pedidos": pedidos(since_iso),
            "produtos": produtos(),
            "estoques": produto_estoques(),
            "precos": produto_precos(),
            "clientes": clientes(),
        }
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
