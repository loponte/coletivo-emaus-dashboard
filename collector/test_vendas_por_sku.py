"""vendas_por_sku.json: só a janela, cancelados fora, por variação, sem PII (Plano 146)."""
import json, sqlite3, tempfile, pathlib
import collect


def _mk_db(d):
    p = pathlib.Path(d) / "clientes.sqlite"
    c = sqlite3.connect(p)
    c.executescript("""
      CREATE TABLE pedidos(numero INTEGER PRIMARY KEY, cancelado INTEGER, data_criacao TEXT);
      CREATE TABLE pedido_itens(pedido_numero INTEGER, sku TEXT, quantidade REAL);
      INSERT INTO pedidos VALUES (1,0,date('now')),(2,1,date('now')),(3,0,date('now','-40 day'));
      INSERT INTO pedido_itens VALUES (1,'ABC-P',2),(1,'ABC-M',3),(2,'ABC-G',9),(3,'XYZ-U',7),(1,NULL,4);
    """)
    c.commit(); c.close()
    return p


def test_janela_e_cancelado(monkeypatch, tmp_path):
    import clientes_db
    db = _mk_db(tmp_path)
    monkeypatch.setattr(clientes_db, "DB_PATH", str(db))
    out = tmp_path / "vendas_por_sku.json"
    monkeypatch.setattr(collect, "VENDAS_POR_SKU_JSON", out)
    collect._emit_vendas_por_sku(30)
    v = json.loads(out.read_text())
    assert v.get("ABC-P") == 2 and v.get("ABC-M") == 3   # pedido na janela, nao cancelado
    assert "ABC-G" not in v                               # pedido 2 CANCELADO -> fora
    assert "XYZ-U" not in v                               # pedido 3 fora da janela (-40d) -> fora
    assert None not in v and "" not in v                  # sku NULL ignorado
