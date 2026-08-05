"""Guarda do plano 173: o upsert de pedido não pode apagar `pedido_itens` quando o
payload não traz `itens`. O webhook da Loja Integrada é DELTA — uma entrega de
mudança de situação não carrega o carrinho — e item perdido NÃO volta: não há
recoleta item a item na API, e o snapshot do collector cobre só 95 dias.
Se este teste ficar vermelho, alguém reintroduziu a perda silenciosa de venda."""
from __future__ import annotations
import sqlite3
import tempfile
from pathlib import Path

import clientes_db


def _conn(tmp: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(tmp / "clientes.sqlite")
    conn.executescript(clientes_db.SCHEMA)
    return conn


def _contar(conn: sqlite3.Connection, numero: int) -> int:
    return conn.execute(
        "SELECT COUNT(*) FROM pedido_itens WHERE pedido_numero=?", (numero,)
    ).fetchone()[0]


def _raw(numero: int, slim_extra: dict) -> dict:
    return {
        "orders": [{"numero": numero, "data": "2026-08-01T10:00:00", "cancelado": False}],
        "items": {str(numero): slim_extra},
    }


def test_com_itens_insere():
    with tempfile.TemporaryDirectory() as d:
        conn = _conn(Path(d))
        clientes_db.upsert_from_raw(conn, _raw(1001, {
            "itens": [{"sku": "SKU-A", "nome": "A", "qtd": 1}, {"sku": "SKU-B", "nome": "B", "qtd": 1}],
        }))
        assert _contar(conn, 1001) == 2


def test_sem_chave_itens_preserva():
    """O caso do plano: mudança de situação não carrega o carrinho — não pode zerar."""
    with tempfile.TemporaryDirectory() as d:
        conn = _conn(Path(d))
        clientes_db.upsert_from_raw(conn, _raw(1002, {
            "itens": [{"sku": "SKU-A", "nome": "A", "qtd": 1}, {"sku": "SKU-B", "nome": "B", "qtd": 1}],
        }))
        assert _contar(conn, 1002) == 2
        clientes_db.upsert_from_raw(conn, _raw(1002, {"situacao": "Pedido Enviado"}))
        assert _contar(conn, 1002) == 2


def test_itens_vazio_explicito_apaga():
    """Lista vazia explícita é uma afirmação do remetente — diferente de ausente."""
    with tempfile.TemporaryDirectory() as d:
        conn = _conn(Path(d))
        clientes_db.upsert_from_raw(conn, _raw(1003, {
            "itens": [{"sku": "SKU-A", "nome": "A", "qtd": 1}, {"sku": "SKU-B", "nome": "B", "qtd": 1}],
        }))
        assert _contar(conn, 1003) == 2
        clientes_db.upsert_from_raw(conn, _raw(1003, {"itens": []}))
        assert _contar(conn, 1003) == 0


def test_substituicao_com_itens_novos():
    with tempfile.TemporaryDirectory() as d:
        conn = _conn(Path(d))
        clientes_db.upsert_from_raw(conn, _raw(1004, {
            "itens": [{"sku": "SKU-A", "nome": "A", "qtd": 1}],
        }))
        assert _contar(conn, 1004) == 1
        clientes_db.upsert_from_raw(conn, _raw(1004, {
            "itens": [
                {"sku": "SKU-X", "nome": "X", "qtd": 1},
                {"sku": "SKU-Y", "nome": "Y", "qtd": 1},
                {"sku": "SKU-Z", "nome": "Z", "qtd": 1},
            ],
        }))
        assert _contar(conn, 1004) == 3


if __name__ == "__main__":
    ns = dict(globals())
    for nome, fn in ns.items():
        if nome.startswith("test_"):
            fn()
            print(f"  ok  {nome}")
    print("test_webhook_itens: TODOS OS CHECKS PASSARAM")
