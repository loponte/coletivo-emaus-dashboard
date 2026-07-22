"""shopify_api.py — wrapper GraphQL da Shopify Admin API (Plano 132/133).
Espelha o padrão de loja_api.py (constantes no topo, exceção própria, .env local).

Autenticação: esta loja usa um app do Dev Dashboard (client_credentials), NÃO um
app instalado clássico. Não existe access token fixo — cada execução troca o
client_id + client_secret por um access token (`shpat_...`) que expira em 24h
(verificado 2026-07-21: expires_in=86399). O `.env` guarda:
  SHOPIFY_STORE        — com protocolo e barra final ("https://xxx.myshopify.com/");
                          normalizamos removendo os dois.
  SHOPIFY_CLIENT_ID     — id do app no Dev Dashboard.
  SHOPIFY_TOKEN         — é o CLIENT SECRET (nome do campo é herdado de outro fluxo;
                          aceitamos também SHOPIFY_CLIENT_SECRET se existir).

NUNCA logar/imprimir/gravar o token ou o secret — nem truncado. Só nomes de variável.

Três camadas de checagem obrigatórias em toda resposta (Plano 133, achado da doc
2026-07-21): (1) HTTP != 200; (2) body["errors"] não vazio — é aqui que chega
THROTTLED/MAX_COST_EXCEEDED/ACCESS_DENIED/SHOP_INACTIVE/INTERNAL_SERVER_ERROR,
mesmo com HTTP 200; (3) o `userErrors` de cada mutation, que só vem se a query
pedir o campo — checagem 3 é responsabilidade de quem chama executar(), porque o
nome do campo muda por mutation.
"""
from __future__ import annotations

import os
import re
import time
from pathlib import Path

import requests
from dotenv import load_dotenv

# --- .env: local (rodando do repo principal) OU o absoluto do repo principal
# (rodando de um worktree, que é gitignored e não tem o arquivo — ver Plano 133 override O4).
_HERE = Path(__file__).resolve()
_ENV_LOCAL = _HERE.parent / ".env"
_ENV_FALLBACK = Path("/Users/mac/Documents/Emaus/Dashboard/collector/.env")
ENV_FILE = _ENV_LOCAL if _ENV_LOCAL.exists() else _ENV_FALLBACK
if ENV_FILE.exists():
    load_dotenv(ENV_FILE, override=False)

API_VERSION = "2026-07"  # release em que o modelo de Collection foi reescrito (Plano 133)
_TIMEOUT = 30
_MAX_TENTATIVAS = 5

# Códigos de extensions.errors[].extensions.code (nível transporte GraphQL, não userErrors)
_CODIGOS_RETRY = {"THROTTLED", "INTERNAL_SERVER_ERROR"}
_CODIGOS_FATAIS = {"ACCESS_DENIED", "SHOP_INACTIVE", "MAX_COST_EXCEEDED"}


class ShopifyError(RuntimeError):
    pass


def _normalizar_store(bruto: str | None) -> str:
    """'https://emaus-7331.myshopify.com/' -> 'emaus-7331.myshopify.com'."""
    s = (bruto or "").strip()
    s = re.sub(r"^https?://", "", s)
    return s.rstrip("/")


STORE = _normalizar_store(os.getenv("SHOPIFY_STORE"))

# --- token: obtido uma vez por processo (client_credentials expira em 24h, sobra
# folga pra qualquer execução deste script). Cache só em memória — nunca em arquivo.
_token_cache: dict = {}


def _obter_token() -> str:
    if "token" in _token_cache:
        return _token_cache["token"]
    if not STORE:
        raise ShopifyError("SHOPIFY_STORE ausente/vazio no .env")
    client_id = os.getenv("SHOPIFY_CLIENT_ID")
    client_secret = os.getenv("SHOPIFY_CLIENT_SECRET") or os.getenv("SHOPIFY_TOKEN")
    if not client_id or not client_secret:
        raise ShopifyError("SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET (ou SHOPIFY_TOKEN) ausentes no .env")
    r = requests.post(
        f"https://{STORE}/admin/oauth/access_token",
        json={"grant_type": "client_credentials", "client_id": client_id, "client_secret": client_secret},
        timeout=25,
    )
    if r.status_code != 200:
        # nunca incluir o corpo da resposta de erro no raise: pode ecoar o secret que mandamos
        raise ShopifyError(f"troca client_credentials -> access_token falhou: HTTP {r.status_code}")
    token = r.json().get("access_token")
    if not token:
        raise ShopifyError("resposta de client_credentials sem access_token")
    _token_cache["token"] = token
    return token


def _graphql_url() -> str:
    return f"https://{STORE}/admin/api/{API_VERSION}/graphql.json"


# --- bucket de custo (extensions.cost.throttleStatus da última resposta) ---
_ultimo_throttle: dict = {}


def esperar_bucket(custo: float) -> None:
    """Espera o bucket ter `custo` pontos disponíveis, conforme o último
    throttleStatus visto. restoreRate verificado ao vivo 2026-07-21: 100/s;
    usamos 100 como chute se ainda não vimos nenhuma resposta."""
    disponivel = _ultimo_throttle.get("currentlyAvailable")
    restore = _ultimo_throttle.get("restoreRate") or 100
    if disponivel is not None and disponivel < custo:
        time.sleep((custo - disponivel) / restore)


def executar(query: str, variables: dict | None = None) -> dict:
    """Executa uma query/mutation GraphQL. Aplica as camadas 1 e 2 de checagem
    (HTTP e body.errors); devolve body["data"] — a camada 3 (userErrors de
    mutation) fica por conta de quem chama, porque o nome do campo varia."""
    token = _obter_token()
    backoff = 1.0
    for tentativa in range(1, _MAX_TENTATIVAS + 1):
        resp = requests.post(
            _graphql_url(),
            json={"query": query, "variables": variables or {}},
            headers={"X-Shopify-Access-Token": token, "Content-Type": "application/json"},
            timeout=_TIMEOUT,
        )
        # camada 1: HTTP
        if resp.status_code != 200:
            raise ShopifyError(f"HTTP {resp.status_code} em executar(): {resp.text[:300]}")
        body = resp.json()

        cost = (body.get("extensions") or {}).get("cost") or {}
        throttle = cost.get("throttleStatus")
        if throttle:
            _ultimo_throttle.update(throttle)

        # camada 2: body.errors (THROTTLED chega como HTTP 200 — é aqui, não na camada 1)
        errors = body.get("errors") or []
        if errors:
            codigos = {(e.get("extensions") or {}).get("code") for e in errors}
            if codigos & _CODIGOS_FATAIS:
                raise ShopifyError(f"erro fatal ({codigos & _CODIGOS_FATAIS}): {errors}")
            if (codigos & _CODIGOS_RETRY) and tentativa < _MAX_TENTATIVAS:
                if "THROTTLED" in codigos:
                    esperar_bucket(cost.get("requestedQueryCost") or 50)
                time.sleep(backoff)
                # teto de 60s: sem ele o backoff exponencial numa queda de DNS levou um run
                # de 7min30s para 5h31min (medido 18/07) e atravessou o horário de retry (138)
                backoff = min(backoff * 2, 60)
                continue
            raise ShopifyError(f"GraphQL errors: {errors}")

        return body.get("data") or {}
    raise ShopifyError(f"esgotou {_MAX_TENTATIVAS} tentativas em executar()")


# --- location única (Plano 132 usa pra estoque; mora aqui por ser genérico da API) ---
_location_cache: dict = {}


def location_padrao() -> str:
    """GID da única location ativa da loja. Levanta se não achar exatamente 1
    (verificado 2026-07-21: 1 location ativa, 'Coletivo Emaús')."""
    if "gid" in _location_cache:
        return _location_cache["gid"]
    data = executar("query { locations(first: 10) { edges { node { id name isActive } } } }")
    ativas = [e["node"] for e in data["locations"]["edges"] if e["node"]["isActive"]]
    if len(ativas) != 1:
        raise ShopifyError(f"esperava exatamente 1 location ativa, achei {len(ativas)}: {ativas}")
    _location_cache["gid"] = ativas[0]["id"]
    return _location_cache["gid"]
