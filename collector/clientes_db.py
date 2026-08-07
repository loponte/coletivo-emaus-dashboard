"""
clientes_db.py — Banco SQLite de clientes/pedidos da Loja Integrada (Plano 060).

Fonte dupla:
  1) SEED (uma vez): 2 exports manuais da própria Loja Integrada
     (clientesTotais.xlsx = cadastro completo; pedidosProdutosDetalhados.xlsx =
     histórico item-a-item 2020-2026). PII pesada — os .xlsx NUNCA são versionados.
  2) UPSERT (a cada coleta): o `raw` que loja_api.collect_all() já busca
     (orders/items) — chamado de collect.py::run_loja() a cada run.

Schema deliberadamente SEM chaves estrangeiras impostas (SQLite) — clientes e
pedidos podem chegar em qualquer ordem entre seed/upsert; índices bastam para
as consultas do Plano 061. Agregados (total_gasto, atacado, inativo) NÃO são
armazenados aqui — são calculados em SQL pelo endpoint (061), para nunca
dessincronizar.
"""
from __future__ import annotations
import argparse
import json
import sqlite3
from datetime import datetime
from pathlib import Path

_HERE = Path(__file__).resolve().parent
DB_PATH = _HERE / "data" / "clientes.sqlite"   # local; deploy (Plano 061) sobe pro servidor

SCHEMA = """
CREATE TABLE IF NOT EXISTS clientes (
  id              INTEGER PRIMARY KEY,
  email           TEXT COLLATE NOCASE,
  nome            TEXT,
  tipo            TEXT,                  -- 'PF' | 'PJ' | NULL
  cpf             TEXT,
  cnpj            TEXT,
  razao_social    TEXT,
  telefone        TEXT,
  cidade          TEXT,
  estado          TEXT,
  cep             TEXT,
  bairro          TEXT,
  endereco        TEXT,
  data_nascimento TEXT,                  -- 'YYYY-MM-DD' ou NULL
  data_criacao    TEXT,                  -- 'YYYY-MM-DD' (cadastro na LI) ou NULL
  ativo           INTEGER,               -- 1/0/NULL
  situacao        TEXT,                  -- situação do CADASTRO (ex.: 'pendente')
  origem          TEXT NOT NULL DEFAULT 'seed',   -- 'seed' | 'api'
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clientes_email ON clientes(email);
CREATE INDEX IF NOT EXISTS idx_clientes_tipo  ON clientes(tipo);

CREATE TABLE IF NOT EXISTS pedidos (
  numero          INTEGER PRIMARY KEY,
  cliente_id      INTEGER,
  data_criacao    TEXT NOT NULL,         -- ISO 'YYYY-MM-DDTHH:MM:SS' (ordenável como string)
  situacao        TEXT,                  -- situação do PEDIDO (ex.: 'Pedido Entregue')
  cancelado       INTEGER NOT NULL DEFAULT 0,
  forma_pagamento TEXT,
  forma_envio     TEXT,
  valor_subtotal  REAL,
  valor_envio     REAL,
  valor_desconto  REAL,
  valor_total     REAL,
  cep             TEXT,
  cidade          TEXT,
  estado          TEXT,
  cupom           TEXT,
  utm_campaign    TEXT,
  rastreamento    TEXT,
  origem          TEXT NOT NULL DEFAULT 'seed',
  updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
  -- Carimbo de RECEBIMENTO do webhook, não de alteração na LI (Plano 194, ramo B): a LI não
  -- manda nenhum campo de versão no payload de pedido, só `situacao_alterada` (booleano). Sem
  -- carimbo do remetente não dá pra bloquear entrega fora de ordem; isto só ajuda a investigar
  -- se uma regressão registrada em audit() virar caso concreto pra levar à Loja Integrada.
  webhook_em      TEXT
);
CREATE INDEX IF NOT EXISTS idx_pedidos_cliente   ON pedidos(cliente_id);
CREATE INDEX IF NOT EXISTS idx_pedidos_data      ON pedidos(data_criacao);
CREATE INDEX IF NOT EXISTS idx_pedidos_cancelado ON pedidos(cancelado);
-- Recorte geográfico da aba Clientes (plano 203). Sem ele o EXISTS de
-- api/clientes.php:227-232 cai em idx_pedidos_cancelado, que tem cardinalidade 2
-- (53.089 linhas em cancelado=0), e varre ~53k pedidos por cliente: a request de
-- filtro por cidade passou de >5 min (medida, morta no timeout) para 0,37 s.
-- A ordem (estado, cidade, cliente_id) casa o caso que a UI de hoje gera — `uf`+
-- `cidade` juntos, sempre (web/app-gestao.js:643 seta os dois) — e cobre o EXISTS
-- inteiro (ele não lê outra coluna).
-- `uf` SOZINHO (sem `cidade`) é aceito por api/clientes.php mas, sem estatística,
-- o planner ignora este índice e volta para idx_pedidos_cancelado (medido: 2,25 s
-- por statement contra 0,165 s com ANALYZE — ver o guardado em
-- web/inc/clientes_db.php::_pedidos_tem_indice_geo()). Trocar a ordem das colunas
-- NÃO resolve: testado (estado, cliente_id, cidade) e (cliente_id, estado, cidade),
-- as duas seguem caindo em idx_pedidos_cancelado sem estatística.
CREATE INDEX IF NOT EXISTS idx_pedidos_geo ON pedidos(estado, cidade, cliente_id);

CREATE TABLE IF NOT EXISTS pedido_itens (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  pedido_numero  INTEGER NOT NULL,
  sku            TEXT,
  nome_produto   TEXT,
  quantidade     REAL NOT NULL DEFAULT 0,
  -- Preço do MOMENTO DA VENDA (Plano 153). O payload do webhook de pedido traz
  -- preco_venda/preco_subtotal por item; sem guardar, a receita por produto só podia ser
  -- reconstruída com o preço de HOJE — o que erra em qualquer peça que já esteve em
  -- promoção. Nulo nos pedidos gravados antes desta coluna existir (aí é estimado).
  preco_venda    REAL,
  preco_subtotal REAL,
  produto_id     INTEGER
);
CREATE INDEX IF NOT EXISTS idx_itens_pedido ON pedido_itens(pedido_numero);
CREATE INDEX IF NOT EXISTS idx_itens_sku    ON pedido_itens(sku);

-- Catálogo espelhado do Webhook Produtos da Loja Integrada (Plano 152). A ORIGEM desta
-- tabela é o HOST (o webhook escreve lá, em tempo real), ao contrário de clientes/pedidos
-- que nascem aqui e sobem — ver deploy/merge-clientes.sql, que a traz na direção inversa.
-- SEM PII por construção: só catálogo/preço/estoque, nenhum campo de cliente.
-- `id` é o id do produto na LI (pai OU variação: a LI manda as duas coisas nesta rota).
CREATE TABLE IF NOT EXISTS produtos (
  id                 INTEGER PRIMARY KEY,
  pai_id             INTEGER,
  nome               TEXT,
  sku                TEXT,
  ativo              INTEGER,
  removido           INTEGER NOT NULL DEFAULT 0,
  disponivel         INTEGER,
  preco_cheio        REAL,
  preco_promocional  REAL,
  preco_venda        REAL,
  estoque_quantidade INTEGER,
  canonical_path     TEXT,
  data_modificacao   TEXT,     -- vem da LI; é o relógio do dedup (hooks repetidos)
  origem             TEXT NOT NULL DEFAULT 'webhook',
  updated_at         TEXT
);
CREATE INDEX IF NOT EXISTS idx_produtos_sku   ON produtos(sku);
CREATE INDEX IF NOT EXISTS idx_produtos_ativo ON produtos(ativo, removido);
CREATE INDEX IF NOT EXISTS idx_produtos_pai   ON produtos(pai_id);
"""


# Colunas acrescentadas DEPOIS de a tabela existir em produção. O SCHEMA acima é só
# `CREATE TABLE IF NOT EXISTS`, que NÃO acrescenta coluna em tabela já criada — é exatamente
# o furo que o deploy/merge-clientes.sql documenta (coluna nova entra no banco local e não no
# de produção, e aí o merge grava valor na coluna errada com integrity_check passando feliz).
# Formato: (tabela, coluna, tipo). Append-only: nunca renomear/remover, só acrescentar.
_COLUNAS_NOVAS = [
    ("pedido_itens", "preco_venda", "REAL"),      # Plano 153
    ("pedido_itens", "preco_subtotal", "REAL"),   # Plano 153
    ("pedido_itens", "produto_id", "INTEGER"),    # Plano 153
    ("pedidos", "webhook_em", "TEXT"),            # Plano 194
]


def migrar_colunas(conn: sqlite3.Connection) -> list[str]:
    """Aplica os ALTER TABLE que faltam. Idempotente; devolve o que acrescentou."""
    feitos = []
    for tabela, coluna, tipo in _COLUNAS_NOVAS:
        existentes = {r[1] for r in conn.execute(f"PRAGMA table_info({tabela})")}
        if not existentes:
            continue      # tabela ainda não existe (banco novo) — o SCHEMA já a cria completa
        if coluna not in existentes:
            conn.execute(f"ALTER TABLE {tabela} ADD COLUMN {coluna} {tipo}")
            feitos.append(f"{tabela}.{coluna}")
    if feitos:
        conn.commit()
    return feitos


def normaliza_fuso_pedidos(conn: sqlite3.Connection) -> int:
    """Espelho de `_normaliza_fuso_pedidos()` do web/inc/clientes_db.php (Plano 153).

    O webhook da LI manda `data_criacao` em UTC (sufixo 'Z') e a API manda em hora LOCAL sem
    marcador — medido em 27/07/2026 comparando o mesmo pedido nas duas fontes: +3 h exatas.
    A coluna é LOCAL (metas.php/loja_vendas.php assumem isso), então as linhas de webhook que
    já entraram cruas precisam de -3 h, UMA vez.

    Marcado em `PRAGMA user_version` (era 0 nos dois bancos): sem isso, rodar de novo tiraria
    6 h. `strftime` com 'T' explícito porque o `datetime()` do SQLite devolve com ESPAÇO.
    Só toca `origem='webhook'` — 'api' e 'seed' já são locais, e são as antigas (pré-2019
    poderiam ter horário de verão; não são tocadas).

    O banco LOCAL não recebe webhook, então aqui é no-op — existe para os dois lados ficarem
    na mesma versão de schema e para o caso de um banco do host ser aberto por aqui."""
    if conn.execute("PRAGMA user_version").fetchone()[0] >= 1:
        return 0
    cur = conn.execute(
        "UPDATE pedidos SET data_criacao = strftime('%Y-%m-%dT%H:%M:%S', data_criacao, '-3 hours') "
        "WHERE origem = 'webhook' AND data_criacao IS NOT NULL")
    conn.execute("PRAGMA user_version = 1")
    conn.commit()
    return cur.rowcount or 0


def connect(path: Path = DB_PATH) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript(SCHEMA)
    migrar_colunas(conn)
    normaliza_fuso_pedidos(conn)
    return conn


# ---- parsers (formato real dos exports, confirmado célula a célula) ----------

def _brl_num(s) -> float:
    """'106,59' -> 106.59 ; '1.234,56' -> 1234.56 ; '99' -> 99.0 ; vazio -> 0.0"""
    s = str(s or "").strip()
    if not s:
        return 0.0
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return 0.0


def _mdy_to_iso(s, keep_time: bool = False):
    """Exports vêm em MM/DD/YYYY[ HH:MM:SS] (confirmado: dia=15 em
    '02/15/1986 00:00:00' não pode ser mês). None/'' -> None."""
    s = str(s or "").strip()
    if not s:
        return None
    for fmt in ("%m/%d/%Y %H:%M:%S", "%m/%d/%Y"):
        try:
            d = datetime.strptime(s, fmt)
            return d.strftime("%Y-%m-%dT%H:%M:%S") if keep_time else d.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _int_or_none(v):
    s = str(v or "").strip()
    return int(s) if s.isdigit() else None


def _text_or_none(v):
    """SQLite não aceita bind de dict/list. `loja_api._order_items()` repassa
    `cupom_desconto` cru da API da LI: quando o pedido usou cupom, o valor é o
    objeto COMPLETO do cupom (dict, com 'codigo'/'descricao'/'valor'/...), não
    só o código — confirmado ao vivo no Step 7 do Plano 060 (achado rodando
    `collect.py --only-loja` de verdade: ~35% dos pedidos cacheados tinham
    `cupom` como dict e o INSERT quebrava com 'Error binding parameter 15:
    type dict is not supported', abortando o upsert do lote inteiro). As demais
    chaves do slim (`utm_campaign` incl.) foram checadas e são sempre str/None.
    Extrai o código do cupom (o dado útil p/ uma coluna TEXT); cai pra
    json.dumps como rede de segurança se o shape mudar de novo."""
    if v is None or isinstance(v, (str, int, float)):
        return v
    if isinstance(v, dict):
        return v.get("codigo") or v.get("nome") or json.dumps(v, ensure_ascii=False)
    return str(v)


# ---- seed (uma vez, dos 2 exports) --------------------------------------------

def seed_from_exports(conn: sqlite3.Connection, clientes_xlsx: str, pedidos_xlsx: str) -> dict:
    from openpyxl import load_workbook

    # 1) clientesTotais.xlsx -> tabela clientes
    wb = load_workbook(clientes_xlsx, read_only=True, data_only=True)
    ws = wb["clientes"]
    it = ws.iter_rows(values_only=True)
    header = [str(h) for h in next(it)]
    col = {h: i for i, h in enumerate(header)}
    for need in ("id", "email", "nome", "tipo", "cpf", "cnpj", "razao-social",
                 "telefone-celular", "telefone-principal", "cidade", "estado", "cep",
                 "bairro", "endereco", "data-nascimento", "data-criacao", "ativo", "situacao"):
        assert need in col, f"coluna esperada ausente em {clientes_xlsx}: {need!r}"

    n_cli = 0
    for r in it:
        cid = _int_or_none(r[col["id"]])
        if cid is None:
            continue
        ativo_raw = str(r[col["ativo"]] or "").strip().upper()
        telefone = r[col["telefone-celular"]] or r[col["telefone-principal"]]
        conn.execute("""
            INSERT INTO clientes (id, email, nome, tipo, cpf, cnpj, razao_social, telefone,
                cidade, estado, cep, bairro, endereco, data_nascimento, data_criacao,
                ativo, situacao, origem, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'seed', datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
                email=excluded.email, nome=excluded.nome, tipo=excluded.tipo, cpf=excluded.cpf,
                cnpj=excluded.cnpj, razao_social=excluded.razao_social, telefone=excluded.telefone,
                cidade=excluded.cidade, estado=excluded.estado, cep=excluded.cep,
                bairro=excluded.bairro, endereco=excluded.endereco,
                data_nascimento=excluded.data_nascimento, data_criacao=excluded.data_criacao,
                ativo=excluded.ativo, situacao=excluded.situacao, updated_at=datetime('now')
        """, (
            cid, r[col["email"]], r[col["nome"]], r[col["tipo"]], r[col["cpf"]], r[col["cnpj"]],
            r[col["razao-social"]], telefone, r[col["cidade"]], r[col["estado"]], r[col["cep"]],
            r[col["bairro"]], r[col["endereco"]],
            _mdy_to_iso(r[col["data-nascimento"]]), _mdy_to_iso(r[col["data-criacao"]]),
            1 if ativo_raw == "S" else (0 if ativo_raw == "N" else None),
            r[col["situacao"]],
        ))
        n_cli += 1
        if n_cli % 5000 == 0:
            conn.commit()
    conn.commit()

    # 2) pedidosProdutosDetalhados.xlsx -> tabelas pedidos + pedido_itens
    wb2 = load_workbook(pedidos_xlsx, read_only=True, data_only=True)
    ws2 = wb2["produtos"]
    it2 = ws2.iter_rows(values_only=True)
    header2 = [str(h) for h in next(it2)]
    col2 = {h: i for i, h in enumerate(header2)}
    for need in ("cliente_id", "quantidade", "pedido_numero", "nome_produto", "sku_produto",
                 "pedido_situacao", "pagamento_nome", "envio_nome", "pedido_valor_subtotal",
                 "pedido_valor_envio", "pedido_valor_desconto", "pedido_valor_total",
                 "pedido_data_criacao", "end_entrega_cep", "end_entrega_cidade", "end_entrega_estado"):
        assert need in col2, f"coluna esperada ausente em {pedidos_xlsx}: {need!r}"

    seen = set()
    n_ped = n_item = 0
    for r in it2:
        numero = _int_or_none(r[col2["pedido_numero"]])
        if numero is None:
            continue
        if numero not in seen:
            seen.add(numero)
            situ = str(r[col2["pedido_situacao"]] or "").strip()
            cancelado = 1 if situ == "Pedido Cancelado" else 0
            cid = _int_or_none(r[col2["cliente_id"]])
            conn.execute("""
                INSERT INTO pedidos (numero, cliente_id, data_criacao, situacao, cancelado,
                    forma_pagamento, forma_envio, valor_subtotal, valor_envio, valor_desconto,
                    valor_total, cep, cidade, estado, origem, updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'seed', datetime('now'))
                ON CONFLICT(numero) DO UPDATE SET
                    cliente_id=excluded.cliente_id, data_criacao=excluded.data_criacao,
                    situacao=excluded.situacao, cancelado=excluded.cancelado,
                    forma_pagamento=excluded.forma_pagamento, forma_envio=excluded.forma_envio,
                    valor_subtotal=excluded.valor_subtotal, valor_envio=excluded.valor_envio,
                    valor_desconto=excluded.valor_desconto, valor_total=excluded.valor_total,
                    cep=excluded.cep, cidade=excluded.cidade, estado=excluded.estado,
                    updated_at=datetime('now')
            """, (
                numero, cid, _mdy_to_iso(r[col2["pedido_data_criacao"]], keep_time=True), situ, cancelado,
                r[col2["pagamento_nome"]], r[col2["envio_nome"]],
                _brl_num(r[col2["pedido_valor_subtotal"]]), _brl_num(r[col2["pedido_valor_envio"]]),
                _brl_num(r[col2["pedido_valor_desconto"]]), _brl_num(r[col2["pedido_valor_total"]]),
                r[col2["end_entrega_cep"]], r[col2["end_entrega_cidade"]], r[col2["end_entrega_estado"]],
            ))
            conn.execute("DELETE FROM pedido_itens WHERE pedido_numero=?", (numero,))
            if cid:
                conn.execute("INSERT OR IGNORE INTO clientes (id, origem) VALUES (?, 'seed')", (cid,))
            n_ped += 1
        conn.execute(
            "INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade) VALUES (?,?,?,?)",
            (numero, r[col2["sku_produto"]], r[col2["nome_produto"]],
             _brl_num(r[col2["quantidade"]])),
        )
        n_item += 1
        if n_item % 10000 == 0:
            conn.commit()
    conn.commit()
    return {"clientes": n_cli, "pedidos": n_ped, "itens": n_item}


# ---- upsert contínuo (chamado por collect.py a cada coleta) -------------------

def upsert_from_raw(conn: sqlite3.Connection, raw: dict) -> int:
    """Absorve raw = loja_api.collect_all() (orders/items) no banco. Idempotente
    (ON CONFLICT DO UPDATE) — pode rodar a cada coleta sem duplicar nada."""
    orders = raw.get("orders") or []
    items = raw.get("items") or {}
    n = 0
    for o in orders:
        numero = _int_or_none(o.get("numero"))
        if numero is None:
            continue
        slim = items.get(str(numero)) or {}
        cid = _int_or_none(slim.get("cliente_id"))
        cancelado = 1 if o.get("cancelado") else 0
        situ = slim.get("situacao") or o.get("situacao")
        conn.execute("""
            INSERT INTO pedidos (numero, cliente_id, data_criacao, situacao, cancelado,
                forma_pagamento, forma_envio, valor_subtotal, valor_envio, valor_desconto,
                valor_total, cep, cidade, estado, cupom, utm_campaign, rastreamento, origem, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'api', datetime('now'))
            ON CONFLICT(numero) DO UPDATE SET
                cliente_id=excluded.cliente_id, data_criacao=excluded.data_criacao,
                situacao=excluded.situacao, cancelado=excluded.cancelado,
                forma_pagamento=excluded.forma_pagamento, forma_envio=excluded.forma_envio,
                valor_subtotal=excluded.valor_subtotal,
                valor_envio=COALESCE(excluded.valor_envio, valor_envio),
                valor_desconto=excluded.valor_desconto, valor_total=excluded.valor_total,
                cep=excluded.cep, cidade=excluded.cidade, estado=excluded.estado,
                cupom=excluded.cupom, utm_campaign=excluded.utm_campaign,
                rastreamento=excluded.rastreamento, origem='api', updated_at=datetime('now')
        """, (
            numero, cid, o.get("data"), situ, cancelado,
            slim.get("forma_pagamento"), slim.get("forma_entrega"),
            o.get("subtotal"), None, o.get("desconto"), o.get("total"),
            slim.get("cep"), slim.get("cidade"), slim.get("estado"),
            _text_or_none(slim.get("cupom")), slim.get("utm_campaign"), slim.get("rastreamento"),
        ))
        # Só apaga os itens se vieram com que substituir (plano 173) — mesma regra do
        # webhook em web/inc/clientes_db.php. Ausente ≠ vazio: lista vazia explícita
        # apaga (é afirmação), chave faltando preserva (é silêncio).
        itens = slim.get("itens")
        if isinstance(itens, list):
            conn.execute("DELETE FROM pedido_itens WHERE pedido_numero=?", (numero,))
            for it in itens:
                conn.execute(
                    "INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade) VALUES (?,?,?,?)",
                    (numero, it.get("sku"), it.get("nome"), float(it.get("qtd") or 0)),
                )
        if cid:
            conn.execute("INSERT OR IGNORE INTO clientes (id, origem) VALUES (?, 'api')", (cid,))
            conn.execute("""
                UPDATE clientes SET nome=COALESCE(?, nome), email=COALESCE(?, email),
                    updated_at=datetime('now') WHERE id=?
            """, (slim.get("cliente_nome"), slim.get("email"), cid))
        n += 1
    conn.commit()
    return n


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", nargs=2, metavar=("CLIENTES_XLSX", "PEDIDOS_XLSX"),
                     help="semeia o banco (uma vez) a partir dos 2 exports")
    args = ap.parse_args()
    conn = connect()
    if args.seed:
        counts = seed_from_exports(conn, args.seed[0], args.seed[1])
        print(f"seed OK -> {DB_PATH}: {counts}")
    else:
        print("nada a fazer — use --seed CLIENTES.xlsx PEDIDOS.xlsx")
    conn.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
