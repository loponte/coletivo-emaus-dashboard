"""vendas_por_sku.json: só a janela, cancelados fora, por variação, sem PII (Plano 146).

Sem este bloco __main__ o arquivo saía com código 0 SEM executar asserção nenhuma:
o CI roda `uv run <arquivo>`, que só executa o topo do módulo. Ficou assim por
4 dos 15 testes da suíte, e o job reportava "15/15 passaram" (plano 177).

As fixtures de patch/diretório temporário do pytest não existem aqui (este repo
não usa pytest; CI roda `uv run <arquivo>`). Reescrito com
tempfile.TemporaryDirectory + try/finally.
"""
import json, sqlite3, tempfile, pathlib
import collect
import clientes_db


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


def test_janela_e_cancelado():
    with tempfile.TemporaryDirectory() as d:
        tmp_dir = pathlib.Path(d)
        db = _mk_db(tmp_dir)
        out = tmp_dir / "vendas_por_sku.json"
        db_path_orig = clientes_db.DB_PATH
        vendas_json_orig = collect.VENDAS_POR_SKU_JSON
        try:
            clientes_db.DB_PATH = str(db)
            collect.VENDAS_POR_SKU_JSON = out
            collect._emit_vendas_por_sku(30)
        finally:
            clientes_db.DB_PATH = db_path_orig
            collect.VENDAS_POR_SKU_JSON = vendas_json_orig
        v = json.loads(out.read_text())
    assert v.get("ABC-P") == 2 and v.get("ABC-M") == 3   # pedido na janela, nao cancelado
    assert "ABC-G" not in v                               # pedido 2 CANCELADO -> fora
    assert "XYZ-U" not in v                               # pedido 3 fora da janela (-40d) -> fora
    assert None not in v and "" not in v                  # sku NULL ignorado


if __name__ == "__main__":
    test_janela_e_cancelado()
    print("OK test_vendas_por_sku")
