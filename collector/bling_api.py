"""
bling_api.py — Cliente da API Bling v3, usado pelo backfill de vendas de loja física
(Plano 232). Só o necessário: refresh de token OAuth, GET de vendedores e de pedidos
de venda (lista + detalhe). Nunca escreve no Bling.

Credenciais via env (collector/.env local — nunca comitado, nunca aberto por este
módulo além de ler as duas chaves pelo dotenv):
  BLING_CLIENT_ID / BLING_CLIENT_SECRET — do app cadastrado no portal Bling.

Token via collector/bling_token.json (gitignored, já existe — obtido manualmente
fora deste módulo). Formato: {access_token, refresh_token, expires_in, token_type,
scope, obtido_em}. O refresh_token é ROTACIONADO a cada chamada de refresh — o par
novo é salvo de volta no mesmo arquivo (fato confirmado na doc oficial 17/08/2026).

Rate limit documentado: 3 req/s e 120k/dia — respeitado aqui com sleep ~0,35s entre
chamadas (mesmo espírito de loja_api.py::_throttle).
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

_HERE = Path(__file__).resolve().parent
_ENV_FILE = _HERE / ".env"
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=False)

CLIENT_ID = os.getenv("BLING_CLIENT_ID")
CLIENT_SECRET = os.getenv("BLING_CLIENT_SECRET")
TOKEN_PATH = _HERE / "bling_token.json"

BASE_URL = "https://api.bling.com.br/Api/v3"
_TOKEN_URL = "https://api.bling.com.br/Api/v3/oauth/token"
_TIMEOUT = 30
_MIN_INTERVAL = 0.35   # ~2,8 req/s, abaixo do limite documentado de 3 req/s
_last_call = [0.0]
# Margem de segurança antes do vencimento (o token dura 21600s = 6h): refresh 5 min
# antes de expirar, para nunca disparar um GET com token vencido no meio do caminho.
_REFRESH_MARGIN_S = 300


class BlingError(RuntimeError):
    pass


class BlingRedeIndisponivel(RuntimeError):
    """Todas as tentativas de rede falharam (mesmo idioma de LojaRedeIndisponivel em
    loja_api.py) — o chamador distingue 'Bling não respondeu' de 'respondeu vazio'."""


def _throttle() -> None:
    elapsed = time.time() - _last_call[0]
    if elapsed < _MIN_INTERVAL:
        time.sleep(_MIN_INTERVAL - elapsed)
    _last_call[0] = time.time()


def _load_token() -> dict:
    if not TOKEN_PATH.is_file():
        raise BlingError(
            f"{TOKEN_PATH} não existe — obtenha o token OAuth do Bling manualmente "
            "(fluxo de autorização fora deste módulo) antes de rodar o backfill.")
    try:
        return json.loads(TOKEN_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise BlingError(f"{TOKEN_PATH} inválido: {exc}") from exc


def _save_token(tok: dict) -> None:
    tok = dict(tok)
    tok["obtido_em"] = int(time.time())
    TOKEN_PATH.write_text(json.dumps(tok, ensure_ascii=False, indent=2), encoding="utf-8")


def _token_expirado(tok: dict) -> bool:
    obtido_em = tok.get("obtido_em")
    expires_in = tok.get("expires_in")
    if not isinstance(obtido_em, (int, float)) or not isinstance(expires_in, (int, float)):
        return True   # formato inesperado: força refresh, mais seguro que assumir válido
    return time.time() >= (obtido_em + expires_in - _REFRESH_MARGIN_S)


def _refresh(tok: dict) -> dict:
    """POST /oauth/token, grant_type=refresh_token, Basic base64(client_id:client_secret)
    (confirmado na doc oficial developer.bling.com.br em 17/08/2026). Salva o par NOVO —
    o refresh_token é rotacionado a cada chamada; reusar o antigo falharia na próxima."""
    if not CLIENT_ID or not CLIENT_SECRET:
        raise BlingError("BLING_CLIENT_ID/BLING_CLIENT_SECRET ausentes em collector/.env")
    refresh_token = tok.get("refresh_token")
    if not refresh_token:
        raise BlingError(f"{TOKEN_PATH} sem refresh_token — reobtenha o token manualmente.")

    basic = base64.b64encode(f"{CLIENT_ID}:{CLIENT_SECRET}".encode()).decode()
    _throttle()
    resp = requests.post(
        _TOKEN_URL,
        headers={
            "Authorization": f"Basic {basic}",
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
        },
        data={"grant_type": "refresh_token", "refresh_token": refresh_token},
        timeout=_TIMEOUT,
    )
    if resp.status_code != 200:
        raise BlingError(f"refresh de token falhou: HTTP {resp.status_code} — {resp.text[:300]}")
    novo = resp.json()
    if "access_token" not in novo or "refresh_token" not in novo:
        raise BlingError(f"resposta de refresh sem access_token/refresh_token: {novo!r}")
    _save_token(novo)
    return novo


def _ensure_token() -> str:
    tok = _load_token()
    if _token_expirado(tok):
        tok = _refresh(tok)
    return tok["access_token"]


def _request(path: str, params: dict | None = None, *, retries: int = 3) -> requests.Response:
    url = f"{BASE_URL}/{path.lstrip('/')}"
    backoff = 4
    for attempt in range(retries):
        token = _ensure_token()
        _throttle()
        try:
            resp = requests.get(
                url, params=params or {},
                headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
                timeout=_TIMEOUT,
            )
        except requests.RequestException as exc:
            print(f"  [rede] {exc} — retry em {backoff}s", file=sys.stderr)
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        # 401 pode ser token que expirou entre a checagem e a chamada — força refresh
        # e tenta de novo (só 1x; se persistir, é credencial ruim mesmo, não vencimento).
        if resp.status_code == 401 and attempt == 0:
            print("  [auth] HTTP 401 — forçando refresh do token e tentando de novo", file=sys.stderr)
            _refresh(_load_token())
            continue
        if resp.status_code == 429 or resp.status_code >= 500:
            if attempt < retries - 1:
                print(f"  [transitório] HTTP {resp.status_code} em /{path} — retry em {backoff}s",
                      file=sys.stderr)
                time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        return resp
    raise BlingRedeIndisponivel(f"rede indisponível após {retries} tentativas: {url}")


def get(path: str, params: dict | None = None) -> dict:
    """GET autenticado. Levanta BlingError em qualquer status != 200 (o chamador decide
    se é fatal — o backfill aborta, o que quer dizer 'não engula lixo')."""
    resp = _request(path, params)
    if resp.status_code != 200:
        raise BlingError(f"HTTP {resp.status_code} em /{path}: {resp.text[:300]}")
    try:
        return resp.json()
    except ValueError as exc:
        raise BlingError(f"resposta não-JSON em /{path}: {exc}") from exc


def get_vendedores() -> list[dict]:
    """{id, contato:{nome}} paginado (confirmado 17/08/2026). Devolve todos, sem filtro —
    o backfill casa por nome. `pagina` do Bling começa em 1."""
    out = []
    pagina = 1
    while True:
        d = get("vendedores", {"pagina": pagina, "limite": 100})
        itens = d.get("data") or []
        if not itens:
            break
        out.extend(itens)
        if len(itens) < 100:
            break
        pagina += 1
    return out


def paginar_pedidos_vendas(*, id_vendedor: int | None = None, data_inicial: str | None = None,
                            data_final: str | None = None, limite: int = 100):
    """Itera o RESUMO dos pedidos de venda (sem itens — o detalhe vem de
    get_pedido_venda_detalhe). `data_inicial`/`data_final`: 'YYYY-MM-DD' ou None.

    `id_vendedor=None` (default desde 2026-09-02) NÃO manda `idVendedor` e traz TODO
    pedido do período. Venda de balcão pode sair sem vendedor atribuído (`vendedor.id`
    = 0): medido na conta real, 18 pedidos de agosto/2026 estão assim. Filtrar por
    vendedor no backfill deixava esses de fora para sempre — ver bling_backfill."""
    pagina = 1
    while True:
        params = {"pagina": pagina, "limite": limite}
        if id_vendedor is not None:
            params["idVendedor"] = id_vendedor
        if data_inicial:
            params["dataInicial"] = data_inicial
        if data_final:
            params["dataFinal"] = data_final
        d = get("pedidos/vendas", params)
        itens = d.get("data") or []
        if not itens:
            return
        for it in itens:
            yield it
        if len(itens) < limite:
            return
        pagina += 1


def get_pedido_venda_detalhe(pedido_id: int) -> dict:
    """Detalhe completo de UM pedido de venda (itens[], contato, numeroLoja, loja,
    situacao, vendedor, total — confirmado 17/08/2026). Devolve o objeto `data`."""
    d = get(f"pedidos/vendas/{pedido_id}")
    data = d.get("data")
    if not isinstance(data, dict):
        raise BlingError(f"pedidos/vendas/{pedido_id}: resposta sem 'data' (dict): {d!r}")
    return data


# Formato ESPERADO da primeira resposta real de detalhe — o backfill valida contra
# isto antes de processar o resto (Plano 232: "nunca gravar lixo"). Só os campos que
# o team-lead confirmou na doc oficial; os demais (data do pedido, shape de item) são
# lidos de forma tolerante (múltiplos nomes possíveis) porque não foram confirmados
# célula a célula contra um payload real — ver bling_backfill.py::_valida_formato().
CAMPOS_MINIMOS_DETALHE = ("numero", "itens", "contato", "situacao")


def trocar_authorization_code(code: str) -> dict:
    """Troca um authorization code (colado do redirect do portal Bling) por um par
    novo de tokens e salva em bling_token.json. Necessário quando o refresh_token
    venceu/rotacionou fora daqui e o refresh devolve invalid_grant (aconteceu em
    17/08/2026 — o token do arquivo era de semanas antes). Uso:
        uv run bling_api.py --auth <code>
    O code expira em ~1 minuto: gere e cole na sequência."""
    if not CLIENT_ID or not CLIENT_SECRET:
        raise BlingError("BLING_CLIENT_ID/BLING_CLIENT_SECRET ausentes em collector/.env")
    basic = base64.b64encode(f"{CLIENT_ID}:{CLIENT_SECRET}".encode()).decode()
    resp = requests.post(
        _TOKEN_URL,
        headers={"Authorization": f"Basic {basic}",
                 "Content-Type": "application/x-www-form-urlencoded",
                 "Accept": "application/json"},
        data={"grant_type": "authorization_code", "code": code},
        timeout=_TIMEOUT,
    )
    if resp.status_code != 200:
        raise BlingError(f"troca do authorization code falhou: HTTP {resp.status_code} — {resp.text[:300]}")
    novo = resp.json()
    if "access_token" not in novo or "refresh_token" not in novo:
        raise BlingError(f"resposta sem access_token/refresh_token: {novo!r}")
    _save_token(novo)
    return novo


if __name__ == "__main__":
    print("== Probe Bling v3 ==")
    print(f"   BLING_CLIENT_ID: {'definida' if CLIENT_ID else 'AUSENTE'} · "
          f"BLING_CLIENT_SECRET: {'definida' if CLIENT_SECRET else 'AUSENTE'} · "
          f"token: {'existe' if TOKEN_PATH.is_file() else 'AUSENTE'}")
    if len(sys.argv) >= 2 and sys.argv[1] == "--auth":
        if len(sys.argv) < 3:
            print("   Uso: uv run bling_api.py --auth <authorization_code>")
            print("   Gere o code autorizando o app no navegador (logado no Bling):")
            print(f"     https://www.bling.com.br/Api/v3/oauth/authorize?response_type=code&client_id={CLIENT_ID or '<BLING_CLIENT_ID>'}&state=emaus232")
            print("   O code aparece na URL de redirect (parâmetro ?code=...) e expira em ~1 min.")
            raise SystemExit(1)
        trocar_authorization_code(sys.argv[2])
        print(f"   Token novo salvo em {TOKEN_PATH}.")
    try:
        vs = get_vendedores()
        print(f"   /vendedores: {len(vs)} vendedor(es)")
        for v in vs[:20]:
            nome = (v.get("contato") or {}).get("nome") or v.get("nome")
            print(f"     id={v.get('id')} nome={nome!r}")
    except BlingError as exc:
        print(f"   ERRO: {exc}")
