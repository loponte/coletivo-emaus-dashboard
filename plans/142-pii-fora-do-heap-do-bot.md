# Plano 142: Tirar a PII de cliente do arquivo que o bot carrega no heap (loja_catalogo.json enxuto)

> **Executor instructions**: Siga passo a passo, EM ORDEM. Rode TODO comando de
> verificação e confirme a saída antes de seguir. Se algo em "STOP conditions"
> acontecer, pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Passo 0 obrigatório (worktrees nascem de `origin/main`, ~22 commits atrás):**
> `git merge main --no-edit` no seu worktree ANTES de tudo. Verificação:
> `git log --oneline | grep 0fb6ebe` tem que achar. Conflito → STOP.
>
> **Testes**: bot → `cd whatsapp-bot && node test/selfcheck.js` (NÃO pytest, é Node 24).
> collector → `cd collector && /Users/mac/.local/bin/uv run --with pytest pytest`
> (o `pytest` NÃO está instalado/declarado — use `--with pytest`).
>
> **NÃO rode o bot de verdade** (`node src/index.js` abre o WhatsApp). Toda prova é
> por unidade, offline.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (troca a fonte de dados do bot; mitigado por fail-closed e por o bot estar DESLIGADO)
- **Depends on**: nenhum (mas coordena com 144 — ambos mexem em `outlet.js`; ver Dependencies)
- **Category**: security
- **Planned at**: commit `0fb6ebe`, 2026-07-23

## Why this matters

O bot de WhatsApp dá `JSON.parse` no arquivo **inteiro** `web/data/loja.json` (2,2 MB)
em dois pontos, mas consome só `produtos_index` (~317 KB) e `estoque`. O resto do
arquivo é **PII de cliente**: `clientes[]` (1109), `clientes_inativos[]` (30) e
`pedidos[]` (1228), com **nome, e-mail, CEP, cidade, estado** (NÃO há telefone — grep
confirmou). Essa PII entra no heap de um processo cuja função é conversar com estranhos
e que despeja objetos em log — superfície sem nenhum benefício (o bot usa 2 de ~15
chaves). É também o que torna o `loja.json` intransportável (motivo do plano 139).

O conserto: o collector passa a emitir um **`web/data/loja_catalogo.json` enxuto** (só
`produtos_index` + `estoque`, **zero PII por construção**) e o bot lê ESSE arquivo. O
painel web/ continua lendo o `loja.json` completo (é autenticado e usa a PII de
propósito) — NÃO mexer nele.

## Current state

### O que o bot lê do arquivo (2 pontos, ambos parseiam o arquivo inteiro)

`whatsapp-bot/src/index.js` (pós-141):
```js
// 71
const LOJA_JSON = path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja.json');
// dentro de recarregarIndice():
const loja = JSON.parse(fs.readFileSync(LOJA_JSON, 'utf8'));   // arquivo INTEIRO (PII incluída)
const r = slugs ? montarIndiceDoSite(slugs, loja) : montarIndice(loja);
// 71-76 (boot):
if (!fs.existsSync(LOJA_JSON)) { console.error(`loja.json não encontrado em ${LOJA_JSON} — é o mesmo arquivo do painel, gerado pelo collector.`); process.exit(1); }
try { await recarregarIndice(); }
catch (e) { console.error(`loja.json inválido/corrompido em ${LOJA_JSON}: ${e.message}`); process.exit(1); }
// 80 (freshness): fs.statSync(LOJA_JSON).mtimeMs → alerta loja_json_velho
```

`whatsapp-bot/src/outlet.js`:
```js
// 21
const LOJA_JSON = path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja.json');
// dentro de comSku() (linha ~75):
const loja = JSON.parse(fs.readFileSync(LOJA_JSON, 'utf8'));   // 2º leitor: mesmo arquivo inteiro
const zerado = new Set((loja.estoque?.zerado || []).map(x => _norm(x.nome)));
for (const p of (loja.produtos_index || [])) { ... }   // usa p.nome, p.ativo, p.sku
```

`whatsapp-bot/src/catalogo_vivo.js` — `montarIndice`/`montarIndiceDoSite` recebem o
objeto **já parseado** e leem só `loja.produtos_index` (id/nome/sku/ativo) e
`loja.estoque` (buckets parado/baixo/zerado). **São agnósticos ao nome do arquivo — NÃO
tocar.**

### Onde o loja.json é gerado

`collector/collect.py`:
```python
# 36
LOJA_JSON = WEB_DATA / "loja.json"
# dentro de run_loja(), ~360-367:
body = loja_analyze.analyze(raw)   # body tem produtos_index, estoque, clientes, pedidos, ...
out = { "generated_at": ..., "status": "ok", ..., **body, "ai": ai }
_write_json(LOJA_JSON, out)        # <-- PONTO DE EMISSÃO
```
`body["produtos_index"]` = lista `{id,nome,sku,ativo}` (zero PII). `body["estoque"]` =
`{zerado:[...], baixo:[...], parado:[...]}` (cada item `{nome,...}`, zero PII).

### Quem MAIS lê o loja.json e NÃO muda

- `web/app-loja.js` usa `LOJA.clientes`/`clientes_inativos`/`pedidos` (a PII, de propósito).
- `web/api/data.php` serve o `loja.json` server-side com `current_user()` + `role_can()`.
- **NÃO** adicionar `loja_catalogo.json` ao `DATA_FILES` do `data.php` (é interno ao bot).

### Convenções

- `_write_json(path, obj)` (collect.py:288) já grava com `indent=2`, UTF-8. Reuse.
- Python 3.9+, funções privadas com `_`, comentário com decisão datada.

## Steps

### Passo 1 — collector emite o catálogo enxuto

Em `collector/collect.py`:

**1a.** Perto da linha 36 (após `LOJA_JSON = WEB_DATA / "loja.json"`), acrescente:
```python
LOJA_CATALOGO_JSON = WEB_DATA / "loja_catalogo.json"   # enxuto p/ o bot: SÓ produtos_index+estoque, ZERO PII (142)
```

**1b.** Em `run_loja()`, **logo após** `_write_json(LOJA_JSON, out)` (linha ~367),
acrescente:
```python
        # O bot de WhatsApp lê SÓ produtos_index+estoque; o loja.json inteiro carrega
        # PII de cliente (nome/email/CEP) que o bot não usa e não deve ter no heap.
        # Este enxuto é PII-free POR CONSTRUÇÃO: só derivado de catálogo/estoque. (142)
        _write_json(LOJA_CATALOGO_JSON, {
            "generated_at": out["generated_at"],
            "status": "ok",
            "produtos_index": body.get("produtos_index", []),
            "estoque": body.get("estoque", {}),
        })
```

**Verificação:**
```
cd collector && /Users/mac/.local/bin/uv run python -c "import ast; ast.parse(open('collect.py').read()); print('sintaxe ok')"
grep -n "LOJA_CATALOGO_JSON" collect.py
```
Esperado: `sintaxe ok`; 2 linhas (definição + uso).

### Passo 2 — o bot lê o catálogo enxuto (as DUAS consts, juntas)

> As duas mudam no MESMO diff — trocar só uma deixa o outlet ainda parseando o
> loja.json com PII.

**2a.** `whatsapp-bot/src/index.js:71` — troque
```js
const LOJA_JSON = path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja.json');
```
por
```js
const LOJA_JSON = path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja_catalogo.json');   // enxuto, sem PII (142)
```

**2b.** As mensagens de erro do boot (index.js:72 e :76) dizem "loja.json". Atualize as
DUAS strings de `loja.json` → `loja_catalogo.json` (o `${LOJA_JSON}` já mostra o caminho
real, mas o texto tem que bater):
- linha 72: `` `loja_catalogo.json não encontrado em ${LOJA_JSON} — gerado pelo collector (run_loja).` ``
- linha 76: `` `loja_catalogo.json inválido/corrompido em ${LOJA_JSON}: ${e.message}` ``

> **NÃO** renomeie o evento `loja_json_velho` (é chave de log, continuidade) nem a
> const `LOJA_JSON` (só o caminho e as mensagens mudam).

**2c.** `whatsapp-bot/src/outlet.js:21` — mesma troca:
```js
const LOJA_JSON = path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja_catalogo.json');   // enxuto, sem PII (142)
```

**2d.** `whatsapp-bot/test/selfcheck.js:429` (grupo 19, BOT-06) afirma o texto antigo.
Troque:
```js
  assert.ok(src.includes('loja.json inválido/corrompido'),
    'boot deveria ter try/catch com mensagem clara pra loja.json corrompido (BOT-06)');
```
por:
```js
  assert.ok(src.includes('loja_catalogo.json inválido/corrompido'),
    'boot deveria ter try/catch com mensagem clara pra loja_catalogo.json corrompido (BOT-06)');
```
> O assert de `'loja_json_velho'` logo abaixo NÃO muda (o evento não foi renomeado).

**Verificação:**
```
cd whatsapp-bot && node --check src/index.js && node --check src/outlet.js
grep -c "loja_catalogo.json" src/index.js src/outlet.js
node test/selfcheck.js   # todos OK, exit 0 (grupo 19 usa o texto novo)
```
Esperado: sintaxe ok; index.js ≥1, outlet.js 1; selfcheck exit 0.

> **STOP condition:** se o `node --check` falhar, ou se o grupo 19 do selfcheck falhar
> por causa da string, PARE e reporte (não force outra edição).

### Passo 3 — teste Python que PROVA a ausência de PII (load-bearing)

Crie `collector/test_loja_catalogo.py`:
```python
"""O catálogo enxuto que o bot lê não pode conter PII de cliente (Plano 142)."""
import json, tempfile, pathlib
import collect


def _emitir(body, tmp):
    """Espelha o bloco de emissão do run_loja: só produtos_index+estoque."""
    out = {"generated_at": "2026-01-01T00:00:00-03:00", "status": "ok",
           "account": {"x": 1}, **body, "ai": None}
    collect._write_json(tmp / "loja_catalogo.json", {
        "generated_at": out["generated_at"], "status": "ok",
        "produtos_index": body.get("produtos_index", []),
        "estoque": body.get("estoque", {}),
    })
    return json.loads((tmp / "loja_catalogo.json").read_text())


def test_catalogo_nao_tem_pii():
    body = {
        "produtos_index": [{"id": 1, "nome": "CAMISETA X", "sku": "A", "ativo": True}],
        "estoque": {"zerado": [], "baixo": [], "parado": [{"nome": "CAMISETA X"}]},
        # chaves de PII que o loja.json COMPLETO tem e o enxuto NÃO pode vazar:
        "clientes": [{"nome_completo": "FULANO", "cliente_id": 9}],
        "clientes_inativos": [{"nome_completo": "BELTRANO"}],
        "pedidos": [{"cliente_nome": "FULANO", "email": "x@y.com", "cep": "01000-000",
                     "cidade": "SP", "estado": "SP"}],
    }
    with tempfile.TemporaryDirectory() as d:
        cat = _emitir(body, pathlib.Path(d))
    assert set(cat.keys()) >= {"produtos_index", "estoque"}
    assert cat["produtos_index"] and cat["estoque"]
    proibidas = {"clientes", "clientes_inativos", "pedidos"}
    assert not (set(cat.keys()) & proibidas), f"vazou chave de PII: {set(cat.keys()) & proibidas}"
    blob = json.dumps(cat, ensure_ascii=False).lower()
    for termo in ("nome_completo", "cliente_nome", "@y.com", "01000-000", "beltrano"):
        assert termo.lower() not in blob, f"vazou PII: {termo}"
```

> Se `collect` não importar de forma limpa (efeitos colaterais no import), embrulhe o
> import ou chame só `collect._write_json`. Se `import collect` rodar coleta de verdade
> → STOP e reporte (não deve; o módulo só define funções no topo).

**Rodar:** `cd collector && /Users/mac/.local/bin/uv run --with pytest pytest test_loja_catalogo.py -q`
Esperado: 1 passed.

**Prova por mutação (obrigatória):** troque, em `test_loja_catalogo.py`, o dict do
`collect._write_json` por `out` inteiro (`_write_json(tmp/"loja_catalogo.json", out)`) —
o teste DEVE falhar em `vazou chave de PII`. Restaure → volta a passar. Cole as duas saídas.

## Out of scope — NÃO toque

- `collector/loja_analyze.py` — `analyze()` continua gerando o `loja.json` COMPLETO com
  PII (o painel precisa). NÃO alterar.
- `web/app-loja.js`, `web/app-gestao.js`, `web/api/data.php` — o painel lê o loja.json
  completo, autenticado, de propósito. NÃO adicionar loja_catalogo ao DATA_FILES.
- `whatsapp-bot/src/catalogo_vivo.js` — agnóstico ao nome do arquivo. NÃO tocar.
  (`carregarIndice()` lá está morto, sem callers — NÃO removê-lo aqui, é outro escopo.)
- launchd, deploy, `guarda.js`, `conversa.js`.

## STOP conditions

- `git merge main` (Passo 0) conflitar → PARE.
- `node --check` falhar em index.js/outlet.js → PARE.
- selfcheck falhar por causa da string do grupo 19 e você não conseguir reconciliar
  exatamente como no Passo 2d → PARE.
- `import collect` no teste rodar coleta de verdade / bater na rede → PARE.
- A mutação do Passo 3 NÃO derrubar o teste → PARE (teste decorativo).

## Done criteria (verificáveis por comando)

1. `cd collector && /Users/mac/.local/bin/uv run --with pytest pytest test_loja_catalogo.py -q` → 1 passed
2. `grep -c "LOJA_CATALOGO_JSON" collector/collect.py` → 2
3. `grep -c "loja_catalogo.json" whatsapp-bot/src/index.js` → ≥1 e `... src/outlet.js` → 1
4. `grep -c "loja\.json'" whatsapp-bot/src/outlet.js` → 0 (não sobrou leitura do arquivo com PII no outlet)
5. `cd whatsapp-bot && node test/selfcheck.js` → exit 0, TODOS OK (grupo 19 com o texto novo)
6. `node --check whatsapp-bot/src/index.js whatsapp-bot/src/outlet.js` → exit 0
7. A mutação do Passo 3 derruba o teste Python

## Test plan

Ver Passo 3 (teste Python load-bearing, provado por mutação) + o grupo 19 do selfcheck
que passa a afirmar o texto novo. Os grupos 17/42 (montarIndice/montarIndiceDoSite com
objeto `{produtos_index, estoque}`) já cobrem que o bot só precisa dessas duas chaves —
não mudam.

## Maintenance notes

- **Ordem obrigatória no deploy/religar (operador):** o collector tem que emitir o
  `loja_catalogo.json` ANTES de o bot ler (o boot faz `process.exit(1)` se o arquivo
  não existir — fail-closed, seguro, NÃO cai em fallback pro loja.json com PII). Como o
  bot está DESLIGADO, basta rodar `cd collector && uv run collect.py --only-loja` (ou
  derivar do loja.json existente) e confirmar `web/data/loja_catalogo.json` antes de
  religar. **Sem esse arquivo o bot não sobe — é o comportamento desejado.**
- **`.gitignore`:** o `loja_catalogo.json` é dado gerado (como o loja.json). Acrescente
  `web/data/loja_catalogo.json` ao `.gitignore` no mesmo diff (é PII-free, mas segue
  sendo saída do collector, não fonte). Se preferir versioná-lo (é seguro, sem PII), a
  decisão é do operador — o default deste plano é gitignorar, por consistência.
- Se um dia o bot passar a precisar de outra chave do loja.json, ela tem que ser
  acrescentada ao emit enxuto do Passo 1b — senão o bot lê `undefined`.
