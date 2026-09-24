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
  -- TEXT, não INTEGER (Plano 232): pedido de loja física (Bling) grava numero =
  -- 'B' || numero_bling, porque a numeração do Bling COLIDE com a da Loja Integrada
  -- (o mesmo 64635 pode existir nos dois). 'INTEGER PRIMARY KEY' é alias de rowid no
  -- SQLite e RECUSA texto (datatype mismatch) — testado. TEXT PRIMARY KEY não é mais
  -- alias de rowid, mas segue único/indexado, e toda comparação existente
  -- (`numero = 64635` com int) continua funcionando: SQLite aplica afinidade TEXT ao
  -- literal antes de comparar contra coluna TEXT. Banco de produção pré-existente
  -- (numero ainda INTEGER) é migrado em runtime por migrar_numero_texto() abaixo —
  -- este CREATE só vale para banco NOVO. Espelho em web/inc/clientes_db.php
  -- (_pedidos_numero_e_texto()); mudou aqui, mude lá.
  numero          TEXT PRIMARY KEY,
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
  webhook_em      TEXT,
  -- Nome do vendedor (como está no Bling) — só preenchido em origem='bling'
  -- (Plano 232). `origem` já distingue o canal; não precisa de coluna 'canal' extra.
  vendedor        TEXT,
  -- Plano 244 (só origem='bling'): id interno do Bling (≠ numero; é o que o webhook
  -- `deleted` manda e o que GET /pedidos/vendas/{id} pede) e se a linha veio do detalhe
  -- completo (0 = esqueleto do webhook magro, que o PHP cura depois).
  bling_id        INTEGER,
  detalhe_ok      INTEGER NOT NULL DEFAULT 1,
  -- Plano 276 (só origem='bling'): evidência de ENVIO no detalhe do Bling.
  -- NULL = desconhecido (webhook magro, que não traz `transporte`), 0 = sem transporte
  -- (venda de balcão), 1 = com transporte (venda por link de pagamento). NULL de
  -- propósito: assumir "balcão" para linha velha seria inventar número.
  envio           INTEGER
);
CREATE INDEX IF NOT EXISTS idx_pedidos_bling_id  ON pedidos(bling_id);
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
  imagem             TEXT,     -- só PAI (pai_id IS NULL); URL do detalhe da LI (Plano 299)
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
    ("pedidos", "vendedor", "TEXT"),               # Plano 232
    # Plano 244: id interno do Bling (chave do webhook `deleted` e do GET de detalhe) e
    # flag "linha veio do detalhe completo" (0 = esqueleto do webhook magro, fila da
    # autocura no PHP). Aqui o caminho é sempre o detalhe, então grava 1.
    ("pedidos", "bling_id", "INTEGER"),            # Plano 244
    ("pedidos", "detalhe_ok", "INTEGER NOT NULL DEFAULT 1"),   # Plano 244
    # Plano 276: evidência de envio (NULL = desconhecido, 0 = balcão, 1 = link de
    # pagamento). Espelho de `_pedidos_tem_envio()` em web/inc/clientes_db.php.
    ("pedidos", "envio", "INTEGER"),               # Plano 276
    ("produtos", "imagem", "TEXT"),                # Plano 299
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


# Colunas de `pedidos` na ORDEM em que migrar_numero_texto() copia — precisa bater
# com o CREATE TABLE novo logo abaixo. Fora de _COLUNAS_NOVAS de propósito: aquela
# lista é só ALTER TABLE ADD COLUMN; esta reconstrói a tabela inteira.
_PEDIDOS_COLUNAS_ORDEM = [
    "numero", "cliente_id", "data_criacao", "situacao", "cancelado",
    "forma_pagamento", "forma_envio", "valor_subtotal", "valor_envio",
    "valor_desconto", "valor_total", "cep", "cidade", "estado", "cupom",
    "utm_campaign", "rastreamento", "origem", "updated_at", "webhook_em", "vendedor",
    "bling_id", "detalhe_ok", "envio",
]


def migrar_numero_texto(conn: sqlite3.Connection) -> bool:
    """Recria `pedidos` com `numero TEXT PRIMARY KEY` (Plano 232). Espelho exato de
    `_pedidos_numero_e_texto()` em web/inc/clientes_db.php — mudou lá, mude aqui.

    `numero` nasceu INTEGER PRIMARY KEY (alias de rowid) porque só existiam pedidos
    da Loja Integrada, sempre número puro. O Bling colide numeração com a LI (o
    mesmo 64635 pode existir nos dois), então pedido do Bling grava numero =
    'B' + id — e um rowid-alias RECUSA texto com "datatype mismatch" (testado
    diretamente: INSERT de string numa coluna INTEGER PRIMARY KEY levanta erro,
    mesmo que uma coluna comum do mesmo tipo aceite texto sem reclamar).

    TEXT PRIMARY KEY resolve sem quebrar leitura existente: não é mais alias de
    rowid, mas segue único/indexado, e `numero = 64635` (int) CONTINUA achando a
    linha — SQLite aplica afinidade TEXT ao literal antes de comparar contra coluna
    TEXT (testado: INSERT com int vira '64635' guardado, WHERE numero=64635 acha a
    mesma linha). Grep confirmado (2026-08-17): nenhum ponto do painel ordena, soma
    ou faz CAST de `numero` como número — só igualdade e exibição — então a troca é
    transparente para toda leitura existente.

    Idempotente pelo ESTADO REAL da coluna (não por PRAGMA user_version, que já é
    usado por normaliza_fuso_pedidos para outra coisa): se `numero` já é TEXT,
    no-op — o que cobre tanto um banco já migrado quanto um banco NOVO (que já
    nasce assim via SCHEMA). Só executa a reconstrução pesada (RENAME + CREATE +
    COPY, ~70 mil linhas em produção) UMA vez por banco, na primeira escrita depois
    do deploy. Transação própria com ROLLBACK em qualquer falha — nunca deixa a
    tabela pela metade nem perde uma linha (testado: rollback restaura a tabela
    INTEGER original intacta)."""
    cols = {r[1]: (r[2] or "").upper() for r in conn.execute("PRAGMA table_info(pedidos)")}
    if "numero" not in cols:
        return False   # tabela ainda não existe (banco vazio antes do 1º CREATE)
    if cols["numero"] == "TEXT":
        return True    # já migrado, ou banco novo que já nasceu TEXT via SCHEMA

    conn.execute("BEGIN IMMEDIATE")
    try:
        conn.execute("ALTER TABLE pedidos RENAME TO pedidos_migr_numero_texto")
        conn.execute("""
            CREATE TABLE pedidos (
              numero          TEXT PRIMARY KEY,
              cliente_id      INTEGER,
              data_criacao    TEXT,  -- sem NOT NULL: espelho da migração PHP — o webhook
                                     -- da LI sempre pôde gravar NULL e uma linha NULL
                                     -- herdada derrubaria o INSERT..SELECT da migração
              situacao        TEXT,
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
              webhook_em      TEXT,
              vendedor        TEXT,
              bling_id        INTEGER,
              detalhe_ok      INTEGER NOT NULL DEFAULT 1,
              envio           INTEGER   -- Plano 276
            )
        """)
        # Só copia as colunas que a tabela VELHA de fato tem — um banco de produção
        # ainda sem `vendedor` (esta mesma entrega) simplesmente não a traz, e o
        # ALTER TABLE ADD COLUMN de migrar_colunas() (chamado ANTES desta função em
        # connect()) já teria acrescentado; esta interseção é só rede de segurança.
        colsvelhas = {r[1] for r in conn.execute("PRAGMA table_info(pedidos_migr_numero_texto)")}
        usar = [c for c in _PEDIDOS_COLUNAS_ORDEM if c in colsvelhas]
        lista = ", ".join(usar)
        conn.execute(f"INSERT INTO pedidos ({lista}) SELECT {lista} FROM pedidos_migr_numero_texto")
        conn.execute("DROP TABLE pedidos_migr_numero_texto")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_pedidos_cliente   ON pedidos(cliente_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_pedidos_data      ON pedidos(data_criacao)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_pedidos_cancelado ON pedidos(cancelado)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_pedidos_geo ON pedidos(estado, cidade, cliente_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_pedidos_bling_id ON pedidos(bling_id)")
        conn.execute("COMMIT")
        return True
    except Exception:
        conn.execute("ROLLBACK")
        raise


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
    migrar_numero_texto(conn)   # Plano 232 — precisa rodar DEPOIS de migrar_colunas (vendedor)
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


# ---- Bling (vendas de loja física, Plano 232) ---------------------------------
#
# Espelho de `clientes_db_upsert_bling_lote()` em web/inc/clientes_db.php — mudou
# aqui, mude lá. Usado só pelo `bling_backfill.py --local` (grava direto no sqlite
# local, sem passar pelo endpoint PHP) — o caminho de PRODUÇÃO é sempre o HTTP
# (web/api/bling_import.php / webhook_bling.php).
#
# Namespace de cliente novo: NÃO usa o formato 'bling-<id>' que o plano descreveu.
# `clientes.id` é INTEGER PRIMARY KEY (alias de rowid, mesma restrição de
# `pedidos.numero` antes da migração acima) e MUITOS pontos fora do escopo deste
# executor (web/app-gestao.js, o `?ficha=<id>` de api/clientes.php já valida com
# `preg_match('/^[1-9]\d*$/', ...)`) assumem id numérico puro. Trocar `clientes.id`
# para TEXT exigiria a MESMA cirurgia de tabela feita acima em `pedidos`, mas com um
# raio de impacto maior (id é referenciado por muito mais lugares, inclusive fora do
# escopo exclusivo deste plano) — e quebraria a ficha do vendedor (o próprio caso de
# uso deste plano) para clientes só-Bling. Um deslocamento numérico grande resolve a
# colisão sem tocar em nenhum desses lugares: `id = BLING_ID_CLIENTE_OFFSET +
# contato.id`. Reportado como desvio no relato final do plano 232.
BLING_ID_CLIENTE_OFFSET = 900_000_000


def _only_digits(s) -> str:
    return "".join(ch for ch in str(s or "") if ch.isdigit())


def _bling_pedido_e_da_loja(p: dict) -> bool:
    """Regra central do operador (17/08/2026): numeroLoja preenchido = compra do
    site (a LI empurra pro Bling) — não conta como venda física. SÓ o numeroLoja
    decide: medido contra um pedido REAL de balcão do Alan (17/08, numero 64639),
    o Bling devolve loja.id PREENCHIDO (a unidade de negócio) mesmo em venda
    física — um check de loja.id descartaria TODA venda de loja. Não recoloque."""
    numero_loja = p.get("numeroLoja")
    return numero_loja not in (None, "", 0, "0")


# Nome legível da situação: no pedido REAL o situacao.valor é NUMÉRICO ({'id': 9,
# 'valor': 1}) — gravar isso encheria a coluna de "1". Ids padrão do Bling;
# customizado cai em "Bling #<id>". Espelho de _bling_situacao_nome() no PHP.
_BLING_SITUACOES = {6: "Em aberto", 9: "Atendido", 12: "Cancelado", 15: "Em andamento",
                    18: "Venda agenciada", 21: "Pendente", 24: "Checkout parcial",
                    # 779387 é situação CUSTOMIZADA da conta Emaús = "Pago" — confirmado
                    # em 18/08/2026 cruzando os badges dos prints do operador (pedidos
                    # 64552/64553/64524 "Pago" no Bling) com as linhas gravadas.
                    779387: "Pago"}


# Plano 273 — None significa não tentado; {} também guarda uma tentativa que falhou.
_SITUACOES_BLING_CACHE: dict[int, str] | None = None


def _situacoes_do_bling() -> dict[int, str]:
    global _SITUACOES_BLING_CACHE
    if _SITUACOES_BLING_CACHE is not None:
        return _SITUACOES_BLING_CACHE
    _SITUACOES_BLING_CACHE = {}
    try:
        import bling_api
        mods = bling_api.get('/situacoes/modulos').get('data') or []
        mid = next((int(m['id']) for m in mods
                    if str(m.get('nome') or m.get('descricao') or '').casefold() == 'vendas'), 0)
        if mid:
            rows = bling_api.get(f'/situacoes/modulos/{mid}').get('data') or []
            _SITUACOES_BLING_CACHE = {
                int(r['id']): str(r.get('nome') or r.get('descricao') or '').strip()
                for r in rows if int(r.get('id') or 0) > 0
                and str(r.get('nome') or r.get('descricao') or '').strip()}
    except Exception:
        _SITUACOES_BLING_CACHE = {}
    return _SITUACOES_BLING_CACHE


def _bling_situacao_nome(situacao) -> str | None:
    if not isinstance(situacao, dict):
        return str(situacao) if situacao not in (None, "") else None
    valor = situacao.get("valor") or situacao.get("nome")
    if isinstance(valor, str) and valor and not valor.isdigit():
        return valor
    sid = situacao.get("id")
    if sid is not None:
        sid = int(sid)
        if sid in _BLING_SITUACOES:
            return _BLING_SITUACOES[sid]
        return _situacoes_do_bling().get(sid, f"Bling #{sid}")
    return None


def _bling_situacao_cancelada(situacao) -> bool:
    """id 12 é o padrão Bling p/ 'Cancelado' (confirmado 17/08/2026), mas mapeia
    também por `valor` textual — mais robusto se a conta tiver situação customizada."""
    if isinstance(situacao, dict):
        if situacao.get("id") == 12:
            return True
        valor = situacao.get("valor") or situacao.get("nome") or ""
        return "ancelad" in str(valor).lower()
    return "ancelad" in str(situacao or "").lower()


def _bling_pedido_envio(p: dict) -> int | None:
    """Plano 276 — evidência de ENVIO num pedido de venda do Bling. Espelho EXATO de
    `bling_pedido_envio()` em web/inc/clientes_db.php — mudou lá, mude aqui.

    1 = houve envio (venda por link de pagamento), 0 = não houve (venda de balcão),
    None = não dá para saber (o payload nem traz a chave `transporte`).

    Fatos conferidos ao vivo na API do Bling em 10/09/2026, com o veredito do operador:
      65018/65021 Consumidor Final — fretePorConta 9, frete 0, volumes []           -> 0
      65022 Fábio                  — fretePorConta 0, frete 0, volumes []           -> 0
      65011/65077 Joel, Abinael    — volumes [{servico:'PAC…', codigoRastreamento}] -> 1
      65074 Natália                — frete 10.94, volumes []                        -> 1
    `fretePorConta` sozinho NÃO decide (o Fábio tem 0 e é balcão)."""
    if "transporte" not in p or not isinstance(p["transporte"], dict):
        return None
    tr = p["transporte"]
    for v in (tr.get("volumes") or []):
        if not isinstance(v, dict):
            continue
        if str(v.get("servico") or "").strip() or str(v.get("codigoRastreamento") or "").strip():
            return 1
    try:
        if int((tr.get("contato") or {}).get("id") or 0) > 0:
            return 1
    except (TypeError, ValueError):
        pass
    try:
        if float(tr.get("frete") or 0) > 0:
            return 1
    except (TypeError, ValueError):
        pass
    return 0


def _achar_cliente_bling(conn: sqlite3.Connection, contato: dict) -> int | None:
    """Casa por CPF/CNPJ primeiro, depois por e-mail (Plano 232, decisão 1) — NUNCA
    duplica pessoa que já existe na base. Dígitos-only nos dois lados: o cpf/cnpj do
    seed da LI pode vir formatado ('123.456.789-00'), o do Bling também não é
    garantido vir limpo."""
    doc = _only_digits(contato.get("numeroDocumento"))
    if doc:
        row = conn.execute("""
            SELECT id FROM clientes
            WHERE REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(cpf,''),'.',''),'-',''),'/',''),' ','') = ?
               OR REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(cnpj,''),'.',''),'-',''),'/',''),' ','') = ?
            LIMIT 1
        """, (doc, doc)).fetchone()
        if row:
            return int(row[0])
    email = (contato.get("email") or "").strip()
    if email:
        row = conn.execute("SELECT id FROM clientes WHERE email = ? LIMIT 1", (email,)).fetchone()
        if row:
            return int(row[0])
    return None


def upsert_bling_pedidos(conn: sqlite3.Connection, pedidos: list[dict]) -> dict:
    """Upsert de um LOTE de pedidos de venda do Bling (shape ~ GET
    /pedidos/vendas/{id}: numero, numeroLoja, loja{id}, contato{id,nome,
    numeroDocumento,email}, itens[], situacao{id,valor}, vendedor{id}, total; mais
    a chave `vendedorNome` — NÃO nativa do Bling, acrescentada pelo chamador depois
    de resolver id->nome via GET /vendedores, porque o detalhe do pedido só traz o
    id do vendedor). Idempotente (ON CONFLICT DO UPDATE); um item ruim no meio do
    lote não derruba os outros. Só o mínimo garantido pela doc é gravado sem
    tolerância a ausência (numero, contato); o resto é lido de forma defensiva
    (nomes de campo alternativos) porque não foi confirmado célula a célula contra
    um payload real — ver a nota em bling_api.py::CAMPOS_MINIMOS_DETALHE."""
    migrar_numero_texto(conn)   # garante numero TEXT antes de gravar 'B...' (idempotente)

    upsert = ignorados_loja = ignorados_invalido = clientes_novos = 0
    for p in pedidos:
        if not isinstance(p, dict) or not p.get("numero"):
            ignorados_invalido += 1
            continue
        if _bling_pedido_e_da_loja(p):
            ignorados_loja += 1
            continue

        numero = f"B{int(p['numero'])}"
        contato = p.get("contato") or {}
        cliente_id = _achar_cliente_bling(conn, contato)
        if cliente_id is None and contato.get("id"):
            cliente_id = BLING_ID_CLIENTE_OFFSET + int(contato["id"])
            conn.execute("""
                INSERT INTO clientes (id, nome, email, cpf, origem, updated_at)
                VALUES (?,?,?,?, 'bling', datetime('now'))
                ON CONFLICT(id) DO UPDATE SET
                    nome=COALESCE(excluded.nome, nome), email=COALESCE(excluded.email, email),
                    cpf=COALESCE(excluded.cpf, cpf), updated_at=datetime('now')
            """, (cliente_id, contato.get("nome"), contato.get("email"),
                  contato.get("numeroDocumento")))
            clientes_novos += 1
        elif cliente_id is not None:
            conn.execute("""
                UPDATE clientes SET nome=COALESCE(?, nome), email=COALESCE(?, email),
                    updated_at=datetime('now') WHERE id=?
            """, (contato.get("nome"), contato.get("email"), cliente_id))

        situacao = p.get("situacao")
        situ_texto = _bling_situacao_nome(situacao)
        cancelado = 1 if _bling_situacao_cancelada(situacao) else 0
        vendedor_nome = p.get("vendedorNome") or (p.get("vendedor") or {}).get("nome")
        # `pedidos.data_criacao` é NOT NULL — sem fallback, um pedido raro sem nenhuma
        # das três variantes de data derrubaria o LOTE inteiro com IntegrityError.
        data_criacao = (p.get("data") or p.get("dataSaida") or p.get("dataCriacao")
                        or datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S"))

        # bling_id/detalhe_ok (Plano 244): este caminho é SEMPRE o detalhe completo, então
        # detalhe_ok=1. Espelho do ramo `$comBling` do PHP — mudou lá, mude aqui.
        # Plano 276: `envio` (balcão x link de pagamento). Aqui o payload é SEMPRE o
        # detalhe completo, então `transporte` vem junto — mas COALESCE do mesmo jeito,
        # para o backfill nunca apagar o que o PHP já tinha aprendido.
        envio = _bling_pedido_envio(p)
        conn.execute("""
            INSERT INTO pedidos (numero, cliente_id, data_criacao, situacao, cancelado,
                valor_total, vendedor, envio, origem, updated_at, bling_id, detalhe_ok)
            VALUES (?,?,?,?,?,?,?,?, 'bling', datetime('now'), ?, 1)
            ON CONFLICT(numero) DO UPDATE SET
                cliente_id=excluded.cliente_id, data_criacao=excluded.data_criacao,
                situacao=excluded.situacao, cancelado=excluded.cancelado,
                valor_total=excluded.valor_total, vendedor=excluded.vendedor,
                envio=COALESCE(excluded.envio, envio),
                origem='bling', updated_at=datetime('now'),
                bling_id=COALESCE(excluded.bling_id, bling_id), detalhe_ok=1
        """, (numero, cliente_id, data_criacao, situ_texto, cancelado,
              p.get("total"), vendedor_nome, envio,
              int(p["id"]) if p.get("id") else None))

        itens = p.get("itens")
        if isinstance(itens, list):
            conn.execute("DELETE FROM pedido_itens WHERE pedido_numero=?", (numero,))
            for it in itens:
                nome_it = it.get("descricao") or it.get("nome")
                sku_it = it.get("codigo") or it.get("sku")
                qtd_it = float(it.get("quantidade") or 0)
                # preço do momento da venda (plano 153, igual ao caminho da LI): o item
                # real do Bling traz `valor` = unitário cobrado — espelho do PHP.
                unit = it.get("valor")
                unit = float(unit) if unit is not None else None
                conn.execute(
                    "INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade,"
                    " preco_venda, preco_subtotal) VALUES (?,?,?,?,?,?)",
                    (numero, sku_it, nome_it, qtd_it,
                     unit, unit * qtd_it if unit is not None else None),
                )
        upsert += 1
    conn.commit()
    return {"upsert": upsert, "ignorados_loja": ignorados_loja,
            "ignorados_invalido": ignorados_invalido, "clientes_novos": clientes_novos}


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
