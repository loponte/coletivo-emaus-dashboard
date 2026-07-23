# Plano 146: Tirar a PII do outlet — collector emite vendas_por_sku.json, bot deixa de ler o clientes.sqlite

> **Executor instructions**: Siga passo a passo. Rode as verificações. STOP conditions
> valem. Ao terminar, atualize a linha em `plans/README.md`.
>
> **Passo 0 obrigatório:** `git merge main --no-edit` no worktree. `git log --oneline | grep 405a276`
> tem que achar. Se o plano 145 já foi mergeado, ele traz os overrides de path — este
> plano compõe por cima. Conflito → STOP.
>
> **Ambiente:** symlink `whatsapp-bot/node_modules` e `collector/data/loja_cache.json` pro
> principal (ver plano 145). Testes: `node test/selfcheck.js` (bot); collector →
> `cd collector && /Users/mac/.local/bin/uv run --with pytest pytest` (NÃO `uv run pytest`).
> **NÃO rode o bot.**

## Status

- **Priority**: P1 (parte da separação — remove a última PII do mundo do bot)
- **Effort**: M
- **Risk**: MED (move a query de venda do bot pro collector; muda o teste 46 do 144)
- **Depends on**: 145 (coordena — ambos tocam `outlet.js`; fazer DEPOIS do 145)
- **Category**: security (PII) / architecture
- **Planned at**: commit `405a276`, 2026-07-23

## Why this matters

O outlet do bot ordena por venda lendo `collector/data/clientes.sqlite` — um banco de
**53 MB com PII de cliente** (nome, e-mail, CEP nos pedidos). O bot abre em `readOnly` e
só faz `SELECT sku, SUM(quantidade)`, mas **carrega o arquivo com PII inteiro no mundo do
bot**. Num repo separado, "o bot nunca toca dado sensível do painel" fica mais forte se
essa PII sumir de vez.

O conserto: o **collector** (que já tem acesso legítimo ao banco) publica um
`web/data/vendas_por_sku.json` minúsculo e **sem PII** — só `{sku_da_variação: unidades}`
da janela, cancelados excluídos. O **bot** lê esse JSON e mantém a própria agregação por
SKU-pai. Some do bot: a dependência ao `clientes.sqlite`, o `import node:sqlite` do
`outlet.js`, e a env `BOT_CLIENTES_DB`.

## Current state

`whatsapp-bot/src/outlet.js`:
```js
// 13
import { DatabaseSync } from 'node:sqlite';   // usado SÓ em vendasPorSku (grep confirma: 2 refs = import + uso)
// 22-23
const CLIENTES_DB = process.env.BOT_CLIENTES_DB ||
  path.join(import.meta.dirname, '..', '..', 'collector', 'data', 'clientes.sqlite');
// 25
export const JANELA_DIAS = Number(process.env.BOT_OUTLET_JANELA_DIAS || 30);
// 90-106
export function vendasPorSku(dbPath = CLIENTES_DB) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const linhas = db.prepare(`
      SELECT i.sku AS sku, SUM(i.quantidade) AS q
        FROM pedido_itens i JOIN pedidos p ON p.numero = i.pedido_numero
       WHERE p.cancelado = 0 AND p.data_criacao >= date('now', ?)
       GROUP BY i.sku`).all(`-${JANELA_DIAS} day`);
    const agg = new Map();
    for (const { sku, q } of linhas) {
      if (!sku) continue;
      const pai = String(sku).toUpperCase().replace(/-[^-]*$/, '');   // sku da variação → sku do pai
      agg.set(pai, (agg.get(pai) || 0) + Number(q || 0));
    }
    return agg;
  } finally { db.close(); }
}
```
Chamado por `outletMaisVendidos` (`const vendas = vendasPorSku();`). O grupo 46 do
selfcheck (plano 144) testa isto com um SQLite temporário.

`collector/collect.py`: `run_loja()` já dá upsert no `clientes_db` (linhas ~344-347) e
tem `_write_json` + `WEB_DATA`. `collector/clientes_db.py` expõe `DB_PATH`.

## Steps

### Passo 1 — collector emite `vendas_por_sku.json` (a query com PII fica AQUI)

Em `collector/collect.py`:

**1a.** Perto da linha 36 (junto de `LOJA_CATALOGO_JSON`), acrescente:
```python
VENDAS_POR_SKU_JSON = WEB_DATA / "vendas_por_sku.json"   # {sku_variacao: unidades} p/ o outlet do bot, SEM PII (146)
```

**1b.** Acrescente uma função (perto de `run_loja`):
```python
def _emit_vendas_por_sku(janela_dias: int = 30) -> None:
    """Deriva do clientes.sqlite um {sku_da_variacao: unidades_vendidas} da janela
    (cancelados fora), SEM PII — o bot le isto em vez de abrir o banco de 53 MB.
    A JANELA (30d) tem que casar com BOT_OUTLET_JANELA_DIAS do bot (a fala 'mais
    vendidas nos ultimos 30 dias' vem de la). Tolerante: erro -> nao escreve, loga. (146)"""
    import sqlite3, clientes_db
    try:
        conn = sqlite3.connect(f"file:{clientes_db.DB_PATH}?mode=ro", uri=True)
        rows = conn.execute(
            "SELECT i.sku AS sku, SUM(i.quantidade) AS q "
            "FROM pedido_itens i JOIN pedidos p ON p.numero = i.pedido_numero "
            "WHERE p.cancelado = 0 AND p.data_criacao >= date('now', ?) "
            "GROUP BY i.sku", (f"-{janela_dias} day",)).fetchall()
        conn.close()
        vendas = {sku: int(q or 0) for (sku, q) in rows if sku}
        _write_json(VENDAS_POR_SKU_JSON, vendas)
    except Exception as exc:
        print(f"  [vendas_por_sku] pulado: {exc}", file=sys.stderr)
```

**1c.** Chame dentro de `run_loja()`, logo após o bloco do `clientes_db` upsert (após a
linha ~349, o `except` do upsert). Uma linha:
```python
        _emit_vendas_por_sku()
```

**Verificação:**
```
cd collector && /Users/mac/.local/bin/uv run python -c "import ast; ast.parse(open('collect.py').read()); print('ok')"
grep -c "VENDAS_POR_SKU_JSON\|_emit_vendas_por_sku" collect.py   # >=3 (const + def + chamada)
```

### Passo 2 — teste Python da emissão (janela + cancelado), provado por mutação

Crie `collector/test_vendas_por_sku.py`:
```python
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
```
**Rodar:** `cd collector && /Users/mac/.local/bin/uv run --with pytest pytest test_vendas_por_sku.py -q` → 1 passed.

**Mutação (obrigatória):** na query de `_emit_vendas_por_sku`, tire `p.cancelado = 0 AND `
→ o teste falha (`ABC-G` aparece). Restaure. E tire o filtro de data (`AND p.data_criacao >= ...`)
→ falha (`XYZ-U` aparece). Restaure. Cole as duas saídas.

### Passo 3 — bot lê o JSON e mantém a agregação por SKU-pai

Em `whatsapp-bot/src/outlet.js`:

**3a.** Remova o import do `node:sqlite` (linha 13) — não é mais usado:
```js
import { DatabaseSync } from 'node:sqlite';
```
(apague a linha inteira.)

**3b.** Troque `CLIENTES_DB` (linhas 22-23) por `VENDAS_JSON`:
```js
const VENDAS_JSON = process.env.BOT_VENDAS_JSON ||
  path.join(import.meta.dirname, '..', '..', 'web', 'data', 'vendas_por_sku.json');   // sem PII (146)
```

**3c.** Reescreva `vendasPorSku` (linhas 90-106) — lê o JSON, mantém a agregação por
SKU-pai (a janela e o filtro de cancelado agora são do collector):
```js
/** sku do PAI → unidades vendidas na janela, a partir do vendas_por_sku.json que o
 *  collector gera (SEM PII; a janela/cancelado ficam no collector). O item traz o sku
 *  da variação (`<pai>-<tamanho>`), então soma por prefixo. (146) */
export function vendasPorSku(jsonPath = VENDAS_JSON) {
  let linhas;
  try { linhas = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); }
  catch { return new Map(); }   // sem o arquivo, o outlet degrada (sem ranking) — como antes
  const agg = new Map();
  for (const [sku, q] of Object.entries(linhas)) {
    if (!sku) continue;
    const pai = String(sku).toUpperCase().replace(/-[^-]*$/, '');
    agg.set(pai, (agg.get(pai) || 0) + Number(q || 0));
  }
  return agg;
}
```

**Verificação:**
```
cd whatsapp-bot && node --check src/outlet.js
grep -c "DatabaseSync\|node:sqlite\|CLIENTES_DB" src/outlet.js   # 0 (sumiu tudo)
grep -c "BOT_VENDAS_JSON\|vendas_por_sku.json" src/outlet.js     # >=1
```
Esperado: sintaxe ok; `0`; `>=1`.

### Passo 4 — reescrever o grupo 46 do selfcheck (SQLite → JSON)

O grupo 46 (plano 144) hoje monta um SQLite temporário e testa janela+cancelado — isso
agora é do collector (Passo 2). O grupo 46 do BOT passa a testar SÓ a agregação por
SKU-pai a partir do JSON. Em `whatsapp-bot/test/selfcheck.js`, substitua o grupo 46
inteiro por:
```js
grupo(46, 'outlet.vendasPorSku: soma variações por SKU-pai a partir do vendas_por_sku.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vendas-test-'));
  const p = path.join(dir, 'vendas_por_sku.json');
  try {
    // {sku_variacao: qtd} — ja filtrado (janela/cancelado sao do collector). Prova a agregacao:
    fs.writeFileSync(p, JSON.stringify({ 'ABC-P': 2, 'ABC-M': 3, 'abc-g': 1, 'XYZ-U': 7 }));
    const v = vendasPorSku(p);
    assert.equal(v.get('ABC'), 6, 'ABC-P(2)+ABC-M(3)+abc-g(1, upper→ABC)=6');
    assert.equal(v.get('XYZ'), 7);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
```
> Se o `node:sqlite`/`DatabaseSync` foi importado no selfcheck SÓ pro grupo 46 antigo,
> confira: se NENHUM outro grupo usa `DatabaseSync`, remova esse import do selfcheck
> também (`grep -c DatabaseSync test/selfcheck.js` após a troca; se só o import sobrar,
> apague-o). Se algum outro grupo usa, deixe.

**Verificação + mutação:**
```
cd whatsapp-bot && node test/selfcheck.js   # todos OK, exit 0
```
Mutação: em `vendasPorSku`, troque `.replace(/-[^-]*$/, '')` por `.replace('', '')` → o
grupo 46 falha (`ABC` fica undefined, variações não colapsam). Restaure. Cole as saídas.

### Passo 5 — gitignore do novo arquivo gerado

Acrescente ao `.gitignore` RAIZ, **em linha própria** (comentário inline NÃO funciona no
gitignore — cada padrão numa linha):
```
# derivado sem PII do clientes.sqlite, pro outlet do bot (146)
web/data/vendas_por_sku.json
```
**Verificação:** `git check-ignore -v web/data/vendas_por_sku.json` → casa a regra.

## Out of scope — NÃO toque

- A agregação por SKU-pai NÃO some — ela fica no bot (é a parte sem PII). Só a query com
  janela/cancelado (que toca a PII) vai pro collector.
- `clientes.sqlite` continua existindo e sendo alimentado (o painel usa) — só o BOT deixa
  de lê-lo. NÃO mexer no `clientes_db.py` nem no sync.
- `catalogo_vivo.js`, `conversa.js`, `guarda.js` — fora.
- Os paths de 145 (`BOT_LOJA_JSON`/`BOT_LOJA_CACHE`) — outro plano.

## STOP conditions

- `git merge main` conflitar → PARE.
- `node --check src/outlet.js` falhar → PARE.
- `grep node:sqlite src/outlet.js` ainda achar algo → PARE (import órfão).
- Qualquer mutação (Passo 2 ou 4) NÃO derrubar o teste → PARE.
- `import collect` (teste Python) rodar coleta de verdade / bater na rede → PARE.

## Done criteria (verificáveis por comando)

1. `grep -c "DatabaseSync\|node:sqlite\|CLIENTES_DB" whatsapp-bot/src/outlet.js` → 0
2. `grep -c "BOT_VENDAS_JSON" whatsapp-bot/src/outlet.js` → 1
3. `grep -c "_emit_vendas_por_sku\|VENDAS_POR_SKU_JSON" collector/collect.py` → ≥3
4. `cd collector && uv run --with pytest pytest test_vendas_por_sku.py -q` → 1 passed
5. `cd whatsapp-bot && node test/selfcheck.js` → exit 0, todos OK (grupo 46 novo)
6. `git check-ignore web/data/vendas_por_sku.json` → casa (ignorado)
7. As mutações (Passo 2: cancelado e data; Passo 4: SKU-pai) derrubam os testes

## Test plan

- Collector: `test_vendas_por_sku.py` prova janela+cancelado+sku-NULL, mutação nos 2
  filtros. É onde a lógica com PII (a query) agora mora e é testada.
- Bot: grupo 46 reescrito prova a agregação por SKU-pai a partir do JSON, mutação no
  `replace`. O `catch → new Map()` preserva o degrade gracioso (sem arquivo → sem ranking,
  como o outlet já tratava).

## Maintenance notes

- **Acoplamento de janela:** o `_emit_vendas_por_sku(30)` do collector e o
  `BOT_OUTLET_JANELA_DIAS=30` do bot têm que casar — o bot AFIRMA "mais vendidas nos
  últimos 30 dias" na fala. Se mudar um, mude o outro. Está comentado nos dois lados.
- Depois deste plano o bot **não abre nenhum SQLite de PII** — só o próprio
  `conversas.sqlite` (persistencia.js). A separação (147) fica limpa de PII.
- O `vendas_por_sku.json` é materializado pelo collector no próximo run; antes disso o
  outlet degrada (sem ranking). Pra materializar já: rodar `collect.py --only-loja`.
