"""test_bling_backfill_balcao.py — o backfill do Bling tem de varrer TAMBÉM a venda de
balcão sem vendedor atribuído (2026-09-02).

Por que existe: `_coletar_pedidos` paginava `idVendedor=<Alan>` e `idVendedor=<Larissa>`,
um de cada vez, e só isso. Venda de balcão lançada sem vendedor (`vendedor.id` = 0) nunca
entrava na varredura — e como o webhook a grava normalmente, uma entrega de webhook
perdida deixava o pedido invisível PARA SEMPRE, inclusive para o próprio conserto.
Medido contra a conta real em 2026-09-02: 18 pedidos do Bling de agosto/2026 faltavam no
painel (R$ 4.985,38) e 16 tinham `vendedor.id` = 0.

O que ele afirma:
  · pedido de balcão SEM vendedor é coletado (era o furo);
  · pedido com vendedor conhecido é coletado E ganha `vendedorNome` (não houve regressão);
  · pedido com vendedor DESCONHECIDO é coletado, mas sem `vendedorNome` inventado;
  · pedido com `numeroLoja` preenchido continua fora — é da Loja Integrada, e essa é a
    regra do operador (17/08/2026) que este conserto NÃO afrouxa;
  · a paginação é chamada SEM `idVendedor` — se alguém reintroduzir o filtro, quebra aqui.

Sem creds e sem rede: `bling_api` é substituído por dublês. Roda: `uv run python test_bling_backfill_balcao.py`.
"""
import bling_api
import bling_backfill

# numeroLoja vazio = balcão; preenchido = veio da Loja Integrada.
PEDIDOS = {
    1: {"id": 1, "numero": 64467, "numeroLoja": "", "contato": {"id": 10, "nome": "Consumidor Final"},
        "itens": [{"codigo": "A", "quantidade": 1, "valor": 1208.0}], "situacao": {"id": 9},
        "vendedor": {"id": 0}, "total": 1208.0},
    2: {"id": 2, "numero": 64934, "numeroLoja": "", "contato": {"id": 11, "nome": "Carolina"},
        "itens": [{"codigo": "B", "quantidade": 1, "valor": 396.0}], "situacao": {"id": 9},
        "vendedor": {"id": 777}, "total": 396.0},
    3: {"id": 3, "numero": 64526, "numeroLoja": "", "contato": {"id": 12, "nome": "Adriel"},
        "itens": [{"codigo": "C", "quantidade": 1, "valor": 612.0}], "situacao": {"id": 9},
        "vendedor": {"id": 999}, "total": 612.0},
    4: {"id": 4, "numero": 64944, "numeroLoja": "72044", "contato": {"id": 13, "nome": "Custódia"},
        "itens": [{"codigo": "D", "quantidade": 1, "valor": 200.57}], "situacao": {"id": 9},
        "vendedor": {"id": 777}, "total": 200.57},
}

chamadas = []   # o que foi pedido a paginar_pedidos_vendas, para conferir os params


def _fake_paginar(*, id_vendedor=None, data_inicial=None, data_final=None, limite=100):
    chamadas.append({"id_vendedor": id_vendedor, "de": data_inicial, "ate": data_final})
    for pid in sorted(PEDIDOS):
        yield {"id": pid, "numero": PEDIDOS[pid]["numero"]}


def main() -> None:
    bling_api.paginar_pedidos_vendas = _fake_paginar
    bling_api.get_pedido_venda_detalhe = lambda pid: dict(PEDIDOS[int(pid)])
    bling_backfill._resolver_vendedores = lambda nomes: {"Alan Vinicius Pereira Silva": 777}

    out = bling_backfill._coletar_pedidos(
        de="2026-08-01", ate="2026-08-31",
        nomes_vendedores=["Alan Vinicius Pereira Silva"], log=lambda *a: None)
    por_numero = {p["numero"]: p for p in out}

    # ---- o furo que motivou o conserto ----
    assert 64467 in por_numero, (
        "pedido de balcão com vendedor.id=0 NÃO foi coletado — o backfill voltou a "
        f"filtrar por vendedor. Coletados: {sorted(por_numero)}")
    assert "vendedorNome" not in por_numero[64467], (
        "pedido sem vendedor ganhou vendedorNome inventado: "
        f"{por_numero[64467].get('vendedorNome')!r}")

    # ---- sem regressão no caminho que já funcionava ----
    assert por_numero[64934]["vendedorNome"] == "Alan Vinicius Pereira Silva", (
        f"vendedor conhecido perdeu o nome: {por_numero[64934].get('vendedorNome')!r}")

    # ---- vendedor que não está na lista de nomes: entra, mas sem nome falso ----
    assert 64526 in por_numero, "pedido de vendedor desconhecido foi descartado"
    assert "vendedorNome" not in por_numero[64526], (
        f"vendedor desconhecido ganhou nome: {por_numero[64526].get('vendedorNome')!r}")

    # ---- a regra do operador (numeroLoja) continua valendo ----
    assert 64944 not in por_numero, (
        "pedido com numeroLoja preenchido entrou — é da Loja Integrada e o conserto "
        "de 2026-09-02 não afrouxa essa regra")

    assert len(out) == 3, f"esperava 3 pedidos de balcão, veio {len(out)}: {sorted(por_numero)}"

    # ---- a varredura não pode mandar idVendedor ----
    assert chamadas, "paginar_pedidos_vendas nunca foi chamada"
    filtradas = [c for c in chamadas if c["id_vendedor"] is not None]
    assert not filtradas, f"a varredura mandou idVendedor: {filtradas}"
    assert len(chamadas) == 1, (
        "a janela de agosto virou mais de uma varredura — antes era uma por vendedor, "
        f"e é isso que o conserto remove: {chamadas}")

    print(f"ok: {len(out)} pedidos de balcão coletados (inclusive o sem vendedor), "
          f"numeroLoja descartado, 1 varredura sem idVendedor")
    print("test_bling_backfill_balcao: TODOS OS CHECKS PASSARAM")


if __name__ == "__main__":
    main()
