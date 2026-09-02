"""
bling_backfill.py — Backfill histórico das vendas de loja física (Bling), Plano 232.

Pagina TODOS os pedidos de venda do período (GET /pedidos/vendas), busca o DETALHE de
cada um (GET /pedidos/vendas/{id}), descarta os que têm `numeroLoja` preenchido (são da
Loja Integrada — regra do operador, 17/08/2026: numeroLoja preenchido = a LI empurrou o
pedido pro Bling, não é venda de balcão) e envia os que sobram em lotes de até 100 pra
api/bling_import.php (produção) ou grava direto no sqlite local com --local
(teste/backfill sem subir pra produção).

Os ids dos DOIS vendedores (Alan Vinicius Pereira Silva, Larissa Cardozo) são resolvidos
via GET /vendedores só para dar NOME ao pedido — desde 2026-09-02 eles não filtram mais a
varredura, senão venda de balcão sem vendedor atribuído nunca é vista. Ver a nota em
_coletar_pedidos e collector/test_bling_backfill_balcao.py.

Valida o FORMATO da primeira resposta real de detalhe antes de processar o resto
(nunca grava lixo — se a doc estiver desatualizada ou a conta tiver campos
diferentes, aborta com mensagem clara em vez de gravar dado quebrado em massa).

Uso:
  uv run bling_backfill.py --de 2014-07-01                    # produção, tudo desde 2014-07-01
  uv run bling_backfill.py --local --de 2026-01-01             # grava em collector/data/clientes.sqlite
  uv run bling_backfill.py --local --db /tmp/x.sqlite --fixture fixture.json   # teste, SEM rede
"""
from __future__ import annotations
import argparse
import json
import os
import sys
import time
from datetime import date, timedelta
from pathlib import Path

import bling_api
import clientes_db

VENDEDORES_NOMES = ["Alan Vinicius Pereira Silva", "Larissa Cardozo"]
LOTE_MAX = 100


class BackfillError(RuntimeError):
    pass


def _normaliza_nome(s: str) -> str:
    return " ".join(str(s or "").split()).lower()


def _resolver_vendedores(nomes_alvo: list[str]) -> dict[str, int]:
    """{nome_alvo: id} — casa por nome (case-insensitive, colapsa espaço extra).
    Levanta BackfillError com mensagem clara se algum não for encontrado — nunca
    segue o backfill sem saber de quem são os pedidos."""
    todos = bling_api.get_vendedores()
    por_nome = {}
    for v in todos:
        nome = (v.get("contato") or {}).get("nome") or v.get("nome") or ""
        if nome:
            por_nome[_normaliza_nome(nome)] = v.get("id")
    out, faltando = {}, []
    for alvo in nomes_alvo:
        vid = por_nome.get(_normaliza_nome(alvo))
        (out.__setitem__(alvo, vid) if vid is not None else faltando.append(alvo))
    if faltando:
        raise BackfillError(
            f"vendedor(es) não encontrado(s) em /vendedores: {faltando} "
            f"(nomes disponíveis: {sorted({(v.get('contato') or {}).get('nome') or v.get('nome') for v in todos})})")
    return out


def _valida_formato_primeiro(pedido: dict) -> None:
    """Confere que a PRIMEIRA resposta real de detalhe tem o shape mínimo esperado
    (Plano 232: "nunca gravar lixo"). Só os campos CONFIRMADOS na doc oficial
    (17/08/2026) — ver bling_api.CAMPOS_MINIMOS_DETALHE. Levanta BackfillError com
    mensagem clara se divergir; aborta ANTES de processar o resto do backfill."""
    faltando = [c for c in bling_api.CAMPOS_MINIMOS_DETALHE if c not in pedido]
    if faltando:
        raise BackfillError(
            f"formato inesperado no detalhe do pedido {pedido.get('numero', '?')}: "
            f"faltam os campos {faltando} — abortado para não gravar lixo em massa. "
            f"Chaves recebidas: {sorted(pedido.keys())}")


def _janelas(de: str | None, ate: str | None):
    """Fatia [de, ate] em janelas de <=360 dias: a API recusa filtro de data maior
    que 366 dias ("Período do filtro é maior que o permitido", medido 17/08/2026 no
    1º backfill real). Sem --de assume 2014-01-01 (a loja não é mais velha que
    isso); sem --ate, hoje. Janelas contíguas, sem sobreposição (o upsert é
    idempotente de qualquer forma, mas duplicar janela é gastar rate limit)."""
    ini = date.fromisoformat(de) if de else date(2014, 1, 1)
    fim = date.fromisoformat(ate) if ate else date.today()
    passo = timedelta(days=360)
    while ini <= fim:
        corte = min(ini + passo, fim)
        yield ini.isoformat(), corte.isoformat()
        ini = corte + timedelta(days=1)


def _coletar_pedidos(*, de: str | None, ate: str | None, nomes_vendedores: list[str],
                      log=print) -> list[dict]:
    """Busca TODOS os pedidos de venda de loja física no período, com `vendedorNome`
    resolvido quando houver vendedor, e os da LI descartados (numeroLoja preenchido —
    ver clientes_db._bling_pedido_e_da_loja, reaproveitada aqui de propósito: é a
    MESMA regra de negócio que o PHP aplica de novo do lado do servidor, em defesa —
    duplicar aqui só evita gastar o lote com pedido que vai ser descartado do outro
    lado mesmo assim).

    ⚠️ 2026-09-02 — a varredura NÃO filtra mais por vendedor, e isso é o conserto, não
    uma frouxidão. Antes o backfill paginava `idVendedor=<Alan>` e `idVendedor=<Larissa>`
    e só isso; venda de balcão lançada SEM vendedor atribuído (`vendedor.id` = 0) nunca
    era varrida — o webhook a grava normalmente, então quando o webhook falhava o pedido
    ficava perdido para sempre, invisível ao próprio conserto. Medido contra a conta real
    em 2026-09-02: 18 pedidos do Bling de agosto/2026 não estavam no painel, R$ 4.985,38,
    e 16 deles tinham `vendedor.id` = 0. Quem decide se o pedido é de loja física é o
    `numeroLoja` vazio (regra do operador, 17/08/2026), nunca o vendedor.

    `nomes_vendedores` segue servindo para dar NOME ao pedido que tem vendedor — quem não
    tem entra com `vendedor` NULL, como o webhook já grava hoje (27 pedidos assim no banco
    de produção). Sem nome, o pedido some dos chips por vendedor da aba Vendas OFF, mas
    continua na receita — que é o certo: ele existiu."""
    ids = _resolver_vendedores(nomes_vendedores)
    por_id = {vid: nome for nome, vid in ids.items()}
    log(f"  bling: vendedores resolvidos: {ids}")

    out: list[dict] = []
    vistos: set[int] = set()   # dedupe entre janelas — nunca buscar o mesmo detalhe 2x
    validado = False
    for jan_de, jan_ate in _janelas(de, ate):
        resumos = list(bling_api.paginar_pedidos_vendas(data_inicial=jan_de, data_final=jan_ate))
        if not resumos:
            continue
        log(f"  bling: {jan_de}..{jan_ate}: {len(resumos)} pedido(s) no resumo (antes do filtro numeroLoja)")
        for resumo in resumos:
            pid = resumo.get("id") or resumo.get("numero")
            if not pid or int(pid) in vistos:
                continue
            vistos.add(int(pid))
            detalhe = bling_api.get_pedido_venda_detalhe(int(pid))
            if not validado:
                _valida_formato_primeiro(detalhe)
                validado = True
            if clientes_db._bling_pedido_e_da_loja(detalhe):
                continue   # numeroLoja preenchido -> é da Loja Integrada, não conta
            v = detalhe.get("vendedor")
            vid = v.get("id") if isinstance(v, dict) else None
            nome = por_id.get(vid)
            if nome:
                detalhe["vendedorNome"] = nome
            out.append(detalhe)
    return out


def gravar_local(db_path: Path, pedidos: list[dict], *, log=print) -> dict:
    conn = clientes_db.connect(db_path)
    try:
        r = clientes_db.upsert_bling_pedidos(conn, pedidos)
    finally:
        conn.close()
    log(f"  bling: gravado em {db_path} -> {r}")
    return r


def enviar_producao(url: str, token: str, pedidos: list[dict], *, log=print) -> dict:
    import requests
    total = {"upsert": 0, "ignorados_loja": 0, "ignorados_invalido": 0, "clientes_novos": 0}
    for i in range(0, len(pedidos), LOTE_MAX):
        lote = pedidos[i:i + LOTE_MAX]
        # User-Agent próprio: o Mod_Security da HostGator devolve 406 pro UA padrão
        # "python-requests" (medido 17/08/2026 — até payload vazio era bloqueado).
        r = requests.post(url, json={"pedidos": lote},
                           headers={"Authorization": f"Bearer {token}",
                                    "User-Agent": "emaus-bling-backfill/232"}, timeout=60)
        if r.status_code != 200:
            raise BackfillError(f"lote {i // LOTE_MAX + 1}: HTTP {r.status_code} — {r.text[:300]}")
        d = r.json()
        if not d.get("ok"):
            raise BackfillError(f"lote {i // LOTE_MAX + 1}: resposta não-ok — {d}")
        for k in total:
            total[k] += int(d.get(k, 0) or 0)
        log(f"  bling: lote {i // LOTE_MAX + 1} ({len(lote)} pedidos) -> {d}")
        time.sleep(0.2)   # respiro entre lotes, não é o rate limit da API do Bling
    return total


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--de", help="data inicial YYYY-MM-DD (default: sem piso, vai até o 1º pedido)")
    ap.add_argument("--ate", help="data final YYYY-MM-DD (default: sem teto, até hoje)")
    ap.add_argument("--local", action="store_true",
                     help="grava direto no sqlite local (teste/uso local), sem subir pra produção")
    ap.add_argument("--db", default=None,
                     help="path do sqlite para --local (default: collector/data/clientes.sqlite)")
    ap.add_argument("--fixture", default=None,
                     help="JSON com pedidos JÁ no shape de detalhe do Bling — pula a API real (teste)")
    ap.add_argument("--url", default="https://painelemaus.site/api/bling_import.php",
                     help="endpoint de import em produção")
    ap.add_argument("--token", default=os.environ.get("BLING_IMPORT_TOKEN", ""),
                     help="Bearer de web/api/bling_import.php (default: BLING_IMPORT_TOKEN do .env)")
    args = ap.parse_args()

    if args.fixture:
        pedidos = json.loads(Path(args.fixture).read_text(encoding="utf-8"))
        if not isinstance(pedidos, list):
            print("Erro: --fixture precisa ser uma lista JSON de pedidos.", file=sys.stderr)
            return 1
        # Mesma filtragem que _coletar_pedidos faria com dado real da API — a
        # fixture simula o shape de detalhe do Bling, então passa pela MESMA regra.
        antes = len(pedidos)
        pedidos = [p for p in pedidos if isinstance(p, dict) and not clientes_db._bling_pedido_e_da_loja(p)]
        print(f"bling: fixture com {antes} pedido(s) -> {len(pedidos)} de loja física "
              f"(após descartar numeroLoja/loja.id preenchidos)")
    else:
        try:
            pedidos = _coletar_pedidos(de=args.de, ate=args.ate, nomes_vendedores=VENDEDORES_NOMES)
        except (bling_api.BlingError, BackfillError) as exc:
            print(f"Erro: {exc}", file=sys.stderr)
            return 1
        print(f"bling: {len(pedidos)} pedido(s) de loja física coletados")

    if not pedidos:
        print("bling: nada a gravar.")
        return 0

    if args.local:
        db_path = Path(args.db) if args.db else clientes_db.DB_PATH
        r = gravar_local(db_path, pedidos)
    else:
        if not args.token:
            print("Erro: informe --token ou defina BLING_IMPORT_TOKEN em collector/.env", file=sys.stderr)
            return 1
        try:
            r = enviar_producao(args.url, args.token, pedidos)
        except BackfillError as exc:
            print(f"Erro: {exc}", file=sys.stderr)
            return 1

    print(f"bling: concluído -> {r}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
