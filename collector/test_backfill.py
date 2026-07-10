"""test_backfill.py — verificação sintética do upsert de pedidos históricos (Plano 065).

Sem creds/rede: monta um `raw` com 1 pedido de 2014 + 2 itens (imitando o formato de
loja_api.orders_since + enrich_items), upserta num DB TEMPORÁRIO (NUNCA o clientes.sqlite
real) e afirma contagens + data + idempotência. Roda: `uv run python test_backfill.py`.
"""
import tempfile
from pathlib import Path

import clientes_db


def _raw() -> dict:
    # Maria Beatrice, pedido #16 de 01/04/2014 (o caso do Plano 065), 2 itens.
    return {
        "orders": [{
            "numero": 16, "data": "2014-04-01T00:00:00", "cancelado": False,
            "situacao": "Pedido Entregue", "subtotal": 100.0, "desconto": 0.0, "total": 100.0,
        }],
        "items": {"16": {
            "cliente_id": 42, "cliente_nome": "Maria Beatrice", "email": "mb@example.com",
            "itens": [{"sku": "A1", "nome": "Camiseta", "qtd": 1},
                      {"sku": "B2", "nome": "Boné", "qtd": 2}],
        }},
    }


def main() -> None:
    tmp = Path(tempfile.mkdtemp()) / "backfill_test.sqlite"
    conn = clientes_db.connect(tmp)   # connect(path) aponta p/ o DB temporário, não o real
    clientes_db.upsert_from_raw(conn, _raw())
    clientes_db.upsert_from_raw(conn, _raw())   # 2ª vez → prova idempotência (delete+reinsert)

    n_ped = conn.execute("SELECT COUNT(*) FROM pedidos").fetchone()[0]
    n_item = conn.execute("SELECT COUNT(*) FROM pedido_itens").fetchone()[0]
    data = conn.execute("SELECT data_criacao FROM pedidos WHERE numero=16").fetchone()[0]
    conn.close()

    assert n_ped == 1, f"esperava 1 pedido (idempotente), tem {n_ped}"
    assert n_item == 2, f"esperava 2 itens (idempotente), tem {n_item}"
    assert data.startswith("2014-04-01"), f"data gravada errada: {data!r}"
    print("OK: 1 pedido, 2 itens, data 2014-04-01, idempotente (upsert 2x)")


if __name__ == "__main__":
    main()
