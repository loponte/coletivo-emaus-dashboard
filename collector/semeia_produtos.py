#!/usr/bin/env python3
"""semeia_produtos.py — retrato INICIAL da tabela `produtos` do host (Plano 152).

## Por que isto precisa existir

O Webhook Produtos da Loja Integrada entrega **DELTAS, não um retrato**: a tabela nasce
vazia e só ganha uma linha quando alguém mexe naquele produto. Um produto que não muda
nunca chega. Sem um retrato inicial, tudo que se apoia na tabela (`api/produtos.php`, o
índice da Gestão, os painéis de estoque) fica meses parcial — e pior, parcial em silêncio.

Este script tira o retrato UMA vez. Depois disso o webhook mantém tudo fresco sozinho.

## Como (sem inventar caminho novo)

Empurra os produtos pelo **próprio `api/webhook_loja_produto.php`**, no formato que a LI
manda. Nenhum código novo no host, nenhuma escrita direta no banco de produção, mesmo gate
de token, mesma transação, mesmo dedup. O endpoint já foi testado — reusá-lo é mais seguro
que abrir um segundo caminho de escrita.

Fonte dos dados:
  · nome/sku/preços/ativo → `collector/data/loja_cache.json` (catálogo JÁ cacheado,
    ~15 mil produtos) → **ZERO chamada nova à API da LI**;
  · estoque → uma leitura `fetch_stock()` (a única chamada; é a mesma que a coleta já faz
    todo run). Se falhar, semeia sem estoque e avisa — o estoque então chega pelo webhook
    conforme as peças vendem.

## data_modificacao = sentinela ANTIGA, de propósito

Grava `0000-01-01T00:00:01` (ver `--sentinela`). O dedup do endpoint é
`WHERE excluded.data_modificacao > COALESCE(produtos.data_modificacao,'')`, então:
  · QUALQUER hook real da LI (com data de verdade) vence o valor semeado — o retrato nunca
    bloqueia o dado fresco. Se a semente usasse `now`, um hook cujo `data_modificacao` é
    antigo seria REJEITADO e o produto congelaria com o valor da semente. Era o furo óbvio.
  · re-rodar é idempotente: linha que já existe não é reescrita; produto NOVO (que não
    estava no cache antes) entra. Ou seja, re-semear = "acrescenta o que eu ainda não
    conheço", que é exatamente o comportamento desejado.

Uso:
  uv run semeia_produtos.py --url https://painelemaus.site/api/webhook_loja_produto.php
  uv run semeia_produtos.py --url ... --aplicar     # sem --aplicar é simulação
"""
from __future__ import annotations
import argparse
import json
import re
import os
import sys
from pathlib import Path

import requests
from dotenv import load_dotenv

_HERE = Path(__file__).resolve().parent
load_dotenv(_HERE / ".env", override=False)

CACHE = _HERE / "data" / "loja_cache.json"
SENTINELA = "0000-01-01T00:00:01"

# Plano 299 — estado do backfill de imagem: {produto_id: {"imagem": url|"", "data_modificacao": str}}.
# "" (não None) = já checamos e o produto NÃO tem foto na LI — distingue de "nunca checamos"
# (ausente do dict), que é o que faz o PHP (COALESCE) preservar o valor antigo em vez de apagar.
# Fica em data/cache/ (repo_root), a MESMA pasta que o workflow já cacheia entre runs
# ("Cache dos caches do collector" em coleta-diaria.yml) — sem isso, o backfill (~1.363 pais
# ativos) recomeçaria do zero TODO dia, um runner efêmero não tem outra memória.
ESTADO_IMAGENS = _HERE.parent / "data" / "cache" / "produtos_imagens.json"

# ⚠️ O ModSecurity da HostGator devolve **406 Not Acceptable** para o User-Agent default do
# requests ("python-requests/2.x"). Medido em 27/07/2026: com UA de navegador, 400 itens
# (101 KB) passam em HTTP 200; com o UA do requests, até UM item de 250 B toma 406. Não é
# tamanho de corpo, é o UA. Se algum dia der 406 de novo, comece por aqui.
UA = "Mozilla/5.0 (compatible; EmausPainel/1.0; +https://painelemaus.site)"


def _mapa_pai(catalog: dict) -> dict[str, int]:
    """{id_da_variação: id_do_pai} pelo sufixo do sku — MESMO critério do `_is_variacao` do
    loja_analyze.py: sku "<base>-<grade>" é variação se "<base>" existe como produto.

    Isto não é enfeite: o `api/produtos.php` usa `pai_id IS NULL` para devolver só produto
    PRINCIPAL no índice (é o que o `produtos_index` sempre fez). Sem preencher o pai aqui,
    toda variação semeada entraria na busca da aba Produtos como se fosse um produto —
    15.294 linhas no lugar de 3.224. O webhook real traz o campo `pai` e corrige/confirma
    depois; esta dedução cobre o retrato inicial."""
    por_sku = {(m.get("sku") or ""): pid for pid, m in catalog.items() if isinstance(m, dict)}
    pais = {}
    for pid, m in catalog.items():
        if not isinstance(m, dict):
            continue
        sku = m.get("sku") or ""
        base = re.sub(r"-[a-z0-9]{1,3}$", "", sku)
        if base != sku and base in por_sku:
            pais[pid] = int(por_sku[base])
    return pais


def _path_da_url(url: str) -> str | None:
    """Extrai o PATH da url de vitrine ('https://www.coletivoemaus.com/x' -> '/x').

    Guardamos o path, não a URL inteira, porque é o que o Webhook Produtos manda em
    `canonical_path` — as duas fontes têm que caber na mesma coluna. O domínio é do front.
    ⚠️ NÃO construir esse path a partir do `apelido`: eles DIVERGEM (medido 27/07 — apelido
    '/jaqueta-cristo-black-20' vs url real '/jaqueta-cristo-black-2-0'), e o apelido dá 404."""
    u = (url or "").strip()
    if not u:
        return None
    p = re.sub(r"^https?://[^/]+", "", u)
    return p or None


def _carrega_estado_imagens() -> dict:
    if not ESTADO_IMAGENS.is_file():
        return {}
    try:
        estado = json.loads(ESTADO_IMAGENS.read_text(encoding="utf-8"))
        return estado if isinstance(estado, dict) else {}
    except Exception:
        return {}


def _grava_estado_imagens(estado: dict) -> None:
    ESTADO_IMAGENS.parent.mkdir(parents=True, exist_ok=True)
    ESTADO_IMAGENS.write_text(json.dumps(estado, ensure_ascii=False), encoding="utf-8")


def _pais_ativos(catalog: dict, pais_map: dict) -> list[str]:
    """Ids dos "pais" (não-variação, ver `_mapa_pai`) ATIVOS — só estes valem o GET de
    detalhe (Plano 299: ~1.363 dos 4.563 pais no diagnóstico de 24/09)."""
    return [pid for pid, m in catalog.items()
            if isinstance(m, dict) and m.get("ativo") and pid not in pais_map]


def _pendentes_imagem(pais_ids: list[str], catalog: dict, estado: dict, limite: int) -> list[str]:
    """Quem precisa de um GET de detalhe nesta rodada: NUNCA checado (backfill) primeiro,
    depois quem MUDOU (`data_modificacao` diferente do que está no estado) — cabe no
    `limite` do lote (o job não pode gastar os ~16 min de todo o backfill de uma vez;
    ver o comentário do --imagem-lote). Quem não mudou nunca entra de novo."""
    novos = [pid for pid in pais_ids if pid not in estado]
    mudados = [pid for pid in pais_ids if pid in estado
               and (catalog.get(pid, {}).get("data_modificacao") or "")
                   != (estado.get(pid, {}).get("data_modificacao") or "")]
    fila = novos + mudados
    return fila[:limite] if limite else fila


def monta_payload(catalog: dict, stock: dict, sentinela: str = SENTINELA,
                   imagens: dict[str, str] | None = None) -> list[dict]:
    """Converte o catálogo cacheado para o formato do Webhook Produtos da LI.

    `imagens` = {produto_id: url|""} (Plano 299), só dos PAIS que já checamos alguma vez
    (ver ESTADO_IMAGENS). A chave `imagem` só entra no item quando `pid` está no dict —
    ausente = "nunca checamos", e é isso que faz o servidor PRESERVAR o que já tinha
    (COALESCE em clientes_db.php) em vez de apagar a imagem de um pai que não foi
    reprocessado nesta rodada. Variação NUNCA carrega `imagem` (só pai tem a coluna)."""
    pais = _mapa_pai(catalog)
    imagens = imagens or {}
    out = []
    for pid, m in catalog.items():
        if not isinstance(m, dict):
            continue
        cheio = m.get("cheio")
        promo = m.get("promocional")
        # `promocional: 0.0` no cache significa SEM promoção, não "de graça". Mesmo cuidado
        # que o loja_viva.js do bot precisou (preço promocional já cotou errado uma vez).
        promo = promo if promo else None
        item = {
            "id": int(pid),
            "pai": pais.get(pid),
            "nome": m.get("nome"),
            "sku": m.get("sku"),
            "ativo": bool(m.get("ativo")),
            "removido": bool(m.get("removido")),
            "preco_cheio": cheio,
            "preco_promocional": promo,
            "preco_venda": promo if promo else cheio,
            "estoque_quantidade": stock.get(str(pid)),
            "canonical_path": _path_da_url(m.get("url") or ""),
            "data_modificacao": sentinela,
        }
        if pais.get(pid) is None and pid in imagens:
            item["imagem"] = imagens[pid]
        out.append(item)
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True, help="URL do api/webhook_loja_produto.php")
    ap.add_argument("--token", default=os.environ.get("LOJA_WEBHOOK_TOKEN", ""),
                    help="default: LOJA_WEBHOOK_TOKEN do collector/.env")
    ap.add_argument("--aplicar", action="store_true", help="sem isto, só simula")
    ap.add_argument("--lote", type=int, default=400, help="produtos por POST (default 400)")
    ap.add_argument("--sem-estoque", action="store_true",
                    help="não chama fetch_stock() (semeia só catálogo/preço)")
    ap.add_argument("--sem-url", action="store_true",
                    help="não busca a vitrine (url/ativo/removido) — semeia só do cache")
    ap.add_argument("--sem-imagem", action="store_true",
                    help="não busca/envia imagem dos pais (Plano 299) — pula o GET de detalhe")
    ap.add_argument("--imagem-lote", type=int, default=300,
                    help="máximo de GETs de detalhe (imagem) por execução, default 300 "
                         "(~3,5 min a 0,7 s/req) — o backfill inicial (~1.363 pais ativos, "
                         "diagnóstico de 24/09) se espalha por vários dias pra não estourar "
                         "o tempo do job (ver coleta-diaria.yml)")
    ap.add_argument("--sentinela", default=SENTINELA,
                    help="data_modificacao da semente. Só mexa para CORRIGIR linhas já "
                         "semeadas com valor errado: o dedup ignora data igual, então "
                         "adiantar 1 segundo (…T00:00:02) reescreve as antigas e continua "
                         "antigo o bastante para qualquer hook real vencer.")
    args = ap.parse_args()

    if not args.token:
        print("Erro: informe --token ou defina LOJA_WEBHOOK_TOKEN em collector/.env", file=sys.stderr)
        return 1
    # https obrigatório (o token vai no header), com exceção de localhost — senão este
    # script não é testável contra um `php -S`, e código não-testável não se prova.
    local = args.url.startswith(("http://127.0.0.1", "http://localhost"))
    if not args.url.startswith("https://") and not local:
        print("Erro: --url precisa ser https (o token vai no header).", file=sys.stderr)
        return 1
    if not CACHE.is_file():
        print(f"Erro: {CACHE} não existe — rode a coleta da Loja primeiro.", file=sys.stderr)
        return 1

    cache = json.loads(CACHE.read_text(encoding="utf-8"))
    catalog = cache.get("catalog") or {}
    if not catalog:
        print("Erro: cache sem 'catalog'.", file=sys.stderr)
        return 1
    print(f"· catálogo em cache: {len(catalog)} produtos (sincronizado em {cache.get('catalog_synced')})")

    stock = {}
    if args.sem_estoque:
        print("· estoque: PULADO (--sem-estoque) — vai chegar pelo webhook conforme vender")
    else:
        try:
            import loja_api
            print("· estoque: buscando (única chamada à LI deste script)...")
            stock = {str(k): v for k, v in loja_api.fetch_stock().items()}
            print(f"  estoque de {len(stock)} produtos")
        except Exception as exc:
            print(f"  [estoque] falhou, semeando sem ele: {exc}", file=sys.stderr)

    # `url` (link de vitrine) só existe no cache depois do Plano 153. Sem ele o painel não
    # consegue linkar o produto no site — e construir do `apelido` dá 404. Se faltar, resync.
    tem_url = any(isinstance(m, dict) and m.get("url") for m in catalog.values())
    if not tem_url and not args.sem_url:
        try:
            import loja_api
            print("· cache sem `url` — buscando vitrine (url + ativo + removido, sem preço)...")
            viv = loja_api.fetch_vitrine()
            for pid, v in viv.items():
                if isinstance(catalog.get(pid), dict):
                    # `ativo`/`removido` FRESCOS vencem o cache: o cache não tem `removido`
                    # (produto deletado era semeado como vivo, entrava no índice e o link
                    # dava 404) e o `ativo` dele pode ter horas.
                    catalog[pid].update(url=v["url"], ativo=v["ativo"], removido=v["removido"])
            rem = sum(1 for v in viv.values() if v["removido"])
            print(f"  vitrine: {len(viv)} produtos · {sum(1 for v in viv.values() if v['url'])} "
                  f"com link · {rem} REMOVIDOS (não vão para o índice)")
        except Exception as exc:
            print(f"  [url] falhou, semeando sem link de vitrine: {exc}", file=sys.stderr)
    elif not tem_url:
        print("· `url` ausente e --sem-url pedido: produto ATIVO vai linkar na LI, não no site")

    # Plano 299 — imagem dos pais: só busca de verdade em --aplicar (a simulação não pode
    # gastar orçamento de rede/rate-limit da LI só pra mostrar um preview).
    imagens_por_pai: dict[str, str] = {}
    if args.sem_imagem:
        print("· imagem: PULADA (--sem-imagem)")
    elif not args.aplicar:
        print("· imagem: pulada na simulação (só busca em --aplicar)")
    else:
        try:
            import loja_api
            pais_map = _mapa_pai(catalog)
            pais_ativos = _pais_ativos(catalog, pais_map)
            estado = _carrega_estado_imagens()
            pendentes = _pendentes_imagem(pais_ativos, catalog, estado, args.imagem_lote)
            print(f"· imagem: {len(pais_ativos)} pai(s) ativo(s) · {len(pendentes)} pendente(s) "
                  f"nesta rodada (lote máx. {args.imagem_lote}) · {len(estado)} já conhecido(s)")
            if pendentes:
                novas = loja_api.fetch_imagens_pais(pendentes)
                for pid, url in novas.items():
                    estado[pid] = {"imagem": url or "",
                                    "data_modificacao": catalog.get(pid, {}).get("data_modificacao") or ""}
                _grava_estado_imagens(estado)
                achadas = sum(1 for v in novas.values() if v)
                print(f"  {achadas}/{len(novas)} com imagem encontrada na LI "
                      f"({len(pendentes) - len(novas)} falharam o GET e ficam pendentes de novo)")
            imagens_por_pai = {pid: v.get("imagem", "") for pid, v in estado.items()}
        except Exception as exc:
            print(f"  [imagem] falhou, semeando sem imagem: {exc}", file=sys.stderr)

    payload = monta_payload(catalog, stock, args.sentinela, imagens_por_pai)
    com_estoque = sum(1 for p in payload if p["estoque_quantidade"] is not None)
    com_link = sum(1 for p in payload if p["canonical_path"])
    com_imagem = sum(1 for p in payload if p.get("imagem"))
    ativos = sum(1 for p in payload if p["ativo"])
    print(f"· payload: {len(payload)} produtos · {ativos} ativos · {com_estoque} com estoque "
          f"· {com_link} com link de vitrine · {com_imagem} com imagem")

    if not args.aplicar:
        print("\n(simulação — nada enviado). Exemplo do 1º item:")
        print(json.dumps(payload[0], ensure_ascii=False, indent=2))
        print("\nRode de novo com --aplicar para enviar.")
        return 0

    headers = {"Authorization": f"Bearer {args.token}", "Content-Type": "application/json",
               "User-Agent": UA}   # UA: ver a nota do ModSecurity no topo
    up = ign = 0
    lotes = [payload[i:i + args.lote] for i in range(0, len(payload), args.lote)]
    for n, lote in enumerate(lotes, 1):
        r = requests.post(args.url, headers=headers, json=lote, timeout=120)
        if not r.ok:
            print(f"  lote {n}/{len(lotes)}: HTTP {r.status_code} — {r.text[:200]}", file=sys.stderr)
            print("ABORTADO. Nada mais é enviado; o que já entrou está consistente "
                  "(cada lote é uma transação).", file=sys.stderr)
            return 1
        j = r.json()
        up += int(j.get("upsert", 0))
        ign += int(j.get("ignorados", 0))
        print(f"  lote {n}/{len(lotes)}: upsert={j.get('upsert')} ignorados={j.get('ignorados')}")
    print(f"\n· TOTAL: {up} gravados · {ign} ignorados (já conhecidos, com data igual/mais nova)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
