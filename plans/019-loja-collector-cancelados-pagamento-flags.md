# Plan 019: Coletar pedidos CANCELADOS + enriquecer pagamento (id da transação, bandeira) + flags de status

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan in
> `plans/README.md`.
>
> **Drift check (run first)**:
> `cd dashboard && git diff --stat 2a467ba..HEAD -- collector/loja_api.py collector/loja_analyze.py collector/collect.py`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (muda o `loja.json` que 3 seções do front consomem — não pode quebrar receita/IA)
- **Depends on**: none
- **Category**: feature
- **Planned at**: commit `2a467ba`, 2026-06-30

## Why this matters

Hoje `loja_analyze.py` **descarta todo pedido cancelado** em 3 lugares. O operador
precisa do oposto: ver os pedidos cancelados (muito motoboy de atacado cancela) para
**chamar esse cliente depois com o bot de WhatsApp** e ter métrica. Além disso, a
situação granular da Loja Integrada ("Em separação", "Aguardando pgto", "Pago",
"Faturado", "Cancelado", "Pgto em análise"…) **já é coletada** por pedido, mas some
junto com os cancelados; e o **id da transação** e a **bandeira/forma de pagamento
detalhada** são jogados fora no slim do detalhe do pedido. Este plano é a **fundação
de dados** dos Planos 021 (Pedidos) e 022 (Clientes): sem ele, o front não tem o que
mostrar.

**Invariante de negócio (não viole):** receita, ticket, "mais vendidos" e o payload da
IA **continuam ignorando cancelados** — cancelado não é venda. Só a **lista de pedidos**
e a **lista de clientes** passam a incluí-los, marcados com flag.

## Current state

Arquivos em escopo e seu papel:

- `collector/loja_api.py` — wrapper SOMENTE-LEITURA da API da Loja Integrada
  (`api.awsli.com.br/v1`). A função `_order_items()` (linhas ~334–379) "afina" o
  detalhe do pedido e **só guarda `forma_pagamento` como texto**, descartando o resto
  do objeto `pagamentos[]`.
- `collector/loja_analyze.py` — agrega o RAW em `loja.json`. Tem `if o.get("cancelado"): continue`
  em **3 lugares**: `_window()` (linha 62), clientes (linha 175), pedidos (linha 237).
- `collector/collect.py` — `run_loja()` (linhas 303–331) orquestra:
  `collect_all()` → `analyze(raw)` → `llm.generate_loja(body)` → escreve `loja.json`.

Excerpts de hoje:

`collector/loja_api.py` — `_order_items`, trecho do pagamento (linhas ~356–379):
```python
    # 'pagamentos[0].forma_pagamento' é um dict ({nome, codigo, ...}); cai pra
    # pagamento_tipo/codigo se não houver nome legível.
    pgs = d.get("pagamentos") or []
    pg0 = (pgs[0] or {}) if pgs else {}
    fp = pg0.get("forma_pagamento")
    if isinstance(fp, dict):
        fp = fp.get("nome") or pg0.get("pagamento_tipo") or fp.get("codigo")
    forma_pg = fp or pg0.get("pagamento_tipo")
    end = d.get("endereco_entrega") or {}
    sit = d.get("situacao") or {}
    return {
        "cliente_id": _last_seg(cli.get("resource_uri")) or cli.get("cpf") or cli.get("email"),
        "cliente_nome": cli.get("nome"),
        "email": cli.get("email"),
        "forma_entrega": forma,
        "rastreamento": env0.get("objeto"),
        "forma_pagamento": forma_pg,
        "cep": (str(end.get("cep") or "").replace("-", "") or None),
        "cidade": end.get("cidade"),
        "estado": end.get("estado"),
        "situacao": sit.get("nome"),
        "cupom": d.get("cupom_desconto"),
        "utm_campaign": d.get("utm_campaign"),
        "itens": itens,
    }
```

`collector/loja_analyze.py` — os 3 filtros de cancelado:
```python
# linha 62 — dentro de _window():
    for o in orders:
        if o.get("cancelado"):
            continue
# linha 175 — dentro do bloco CLIENTES:
    for o in orders:
        if o.get("cancelado"):
            continue
# linha 237 — dentro do bloco PEDIDOS:
    for o in orders:
        if o.get("cancelado"):
            continue
```

`collector/loja_analyze.py` — montagem do dict `pedidos` (linhas ~244–262):
```python
        pedidos.append({
            "numero": o.get("numero"),
            "data": o.get("data"),
            "total": round(float(o.get("total") or 0.0), 2),
            "situacao": slim.get("situacao") or o.get("situacao"),
            "cliente_nome": slim.get("cliente_nome"),
            "cliente_id": slim.get("cliente_id"),
            "email": slim.get("email"),
            "forma_envio": slim.get("forma_entrega"),
            "forma_pagamento": slim.get("forma_pagamento"),
            "rastreamento": slim.get("rastreamento"),
            "cep": slim.get("cep"),
            "cidade": slim.get("cidade"),
            "estado": slim.get("estado"),
            "cupom": slim.get("cupom"),
            "utm_campaign": slim.get("utm_campaign"),
            "skus": [it["sku"] for it in itens_min if it["sku"]],
            "itens": itens_min,
        })
```

`recent_orders()` já traz `"cancelado": bool(sit.get("cancelado"))` e `"final": bool(sit.get("final"))`
por pedido (linhas ~324–327 de `loja_api.py`) — o sinal de cancelado **já existe**, só está
sendo usado para excluir.

**Fato importante sobre o cache:** `collector/data/loja_cache.json` guarda os itens **já
afinados** (slim) por `_order_items`. Ou seja, os pedidos já cacheados **não têm** os novos
campos de pagamento. O `enrich_items()` (loja_api.py ~382–406) já tem um padrão de
**backfill**: re-busca pedidos cujo slim não tem um campo novo. Você vai usar esse mesmo
padrão para forçar o re-enriquecimento.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe Python | `cd collector && uv run python -c "import loja_api, loja_analyze, collect"` | exit 0, sem traceback |
| Provar campos de pagamento (spike) | (Step 1 abaixo) | imprime as chaves reais de `pagamentos[0]` |
| Rodar só a Loja, sem IA | `cd collector && uv run collect.py --only-loja --no-ai` | escreve `web/data/loja.json`, status ok |
| Inspecionar resultado | `python3 -c "import json; d=json.load(open('web/data/loja.json')); ..."` | (asserts dos Steps) |

> Sem suíte de testes formal (confirmado: `collector/pyproject.toml` não tem pytest).
> A verificação é via inspeção de JSON com `assert`, no estilo do repo.

## Scope

**In scope** (só estes arquivos):
- `collector/loja_api.py` (editar `_order_items` e `enrich_items`)
- `collector/loja_analyze.py` (editar os 3 blocos + a montagem de `pedidos` e `clientes`)

**Out of scope** (NÃO toque):
- `collector/collect.py` — `run_loja()` já funciona; não precisa mudar.
- `collector/llm.py` — a IA recebe `body`; como receita/windows continuam sem cancelados,
  o prompt da IA não muda de comportamento. **Não** mexa na IA.
- Qualquer arquivo em `web/` — o front é Plano 021/022.
- `_window()` (KPIs/receita/mais-vendidos): mantém o `continue` de cancelado. **NÃO remova.**

## Git workflow

- Branch: `advisor/019-loja-cancelados-pagamento`
- Commit por step lógico. Estilo das mensagens do repo (ver `git log --oneline`): prefixo
  curto em minúsculas, ex.: `loja: inclui pedidos cancelados na lista (mantém receita limpa)`.
- Não faça push nem PR sem o operador pedir.

## Steps

### Step 1: Spike — provar os nomes reais dos campos de pagamento

O cache guarda só o slim, então os nomes dos campos de `pagamentos[0]` (id da transação,
bandeira) **não estão no disco**. Confirme contra a API ao vivo antes de escrever código que
dependa deles. Rode:

```bash
cd collector && uv run python -c "
import loja_api, json
if not loja_api.probe_auth(verbose=False).get('ok'):
    print('AUTH_FAIL'); raise SystemExit(0)
o = loja_api.recent_orders(days=30)[:1]
uri = o[0]['resource_uri'] if o else None
url = ('https://api.awsli.com.br'+uri) if uri and uri.startswith('/api/') else uri
d = loja_api._get_json(url) or {}
pg = (d.get('pagamentos') or [{}])[0]
print('PAGAMENTO_KEYS=', sorted(pg.keys()))
print('PAGAMENTO_SAMPLE=', json.dumps({k: pg.get(k) for k in pg if k not in ('cliente',)}, ensure_ascii=False)[:800])
"
```

Anote, do output, qual chave carrega:
- **id da transação** (candidatos comuns: `identificador_id`, `transacao_id`, `identificador`, `codigo`);
- **bandeira/forma** (candidatos: `forma_pagamento.codigo` — ex. `pix`/`mercadopago`/`cartao`/`boleto` —, `bandeira`);
- **pago?** (candidato: `pago`, boolean) e **valor** (`valor`).

**STOP** se `PAGAMENTO_KEYS=[]` em todos os pedidos amostrados, ou se o output for `AUTH_FAIL`:
significa que a API não está devolvendo pagamento (ou a credencial expirou). Reporte o output
e pare — não invente nomes de campo.

**Verify**: o comando imprime `PAGAMENTO_KEYS=[...]` com ao menos uma chave de id e uma de forma.

### Step 2: Capturar id da transação + bandeira no `_order_items`

Em `collector/loja_api.py`, dentro de `_order_items`, **usando exatamente os nomes de chave que
o Step 1 revelou** (substitua os placeholders `<...>` pelos reais), adicione ao bloco de pagamento:

```python
    # (logo após calcular forma_pg)
    pg_id    = pg0.get("<chave_id_do_step_1>")        # id da transação
    pg_cod   = (fp.get("codigo") if isinstance(fp, dict) else None) or pg0.get("<chave_forma>")
    pg_pago  = bool(pg0.get("<chave_pago>")) if pg0 else False
```

E inclua no dict de retorno (junto de `forma_pagamento`):

```python
        "forma_pagamento": forma_pg,
        "pagamento_id": pg_id,
        "pagamento_codigo": pg_cod,    # ex.: "pix", "mercadopago", "cartao", "boleto" — vira ícone no front
        "pagamento_pago": pg_pago,
```

Mantenha tudo tolerante a `None` (a API às vezes não traz pagamento). Se o Step 1 mostrou que
não existe chave de "pago", omita `pagamento_pago` (não invente).

**Verify**: `cd collector && uv run python -c "import loja_api"` → exit 0.

### Step 3: Forçar backfill dos pedidos já cacheados

Os ~1500 pedidos no cache têm slim antigo (sem os campos novos). Em `enrich_items()`
(`loja_api.py`), o `todo` já re-busca pedidos cujo slim não tem um campo. Troque o marcador
`"email"` por um dos **campos novos** para re-enriquecer só o necessário (uma vez):

Trecho atual (linhas ~388–390):
```python
    todo = [o for o in orders if o.get("resource_uri") and
            (str(o.get("numero")) not in items
             or "email" not in items[str(o.get("numero"))])]
```
Troque `"email"` por `"pagamento_codigo"`:
```python
    todo = [o for o in orders if o.get("resource_uri") and
            (str(o.get("numero")) not in items
             or "pagamento_codigo" not in items[str(o.get("numero"))])]
```

**Verify**: `cd collector && uv run python -c "import loja_api"` → exit 0.

### Step 4: Incluir cancelados na lista de PEDIDOS (mantendo a flag)

Em `collector/loja_analyze.py`, no bloco PEDIDOS (linha ~236), **remova o `continue` de cancelado**
e marque cada pedido. Troque:

```python
    for o in orders:
        if o.get("cancelado"):
            continue
        slim = items.get(str(o.get("numero"))) or {}
```
por:
```python
    for o in orders:
        slim = items.get(str(o.get("numero"))) or {}
```

E no `pedidos.append({...})`, acrescente os campos (o front vai usar para tag/filtro):

```python
            "situacao": slim.get("situacao") or o.get("situacao"),
            "cancelado": bool(o.get("cancelado")),
            "final": bool(o.get("final")),
            "pagamento_id": slim.get("pagamento_id"),
            "pagamento_codigo": slim.get("pagamento_codigo"),
            "pagamento_pago": slim.get("pagamento_pago"),
```

(deixe o resto do dict como está).

**Verify** (após Step 7 rodar o collector): a contagem de `pedidos` **aumenta** e passam a existir
pedidos com `cancelado: true`.

### Step 5: Incluir cancelados na lista de CLIENTES + flags de status

O operador quer ver TODOS os clientes de atacado/motoboy, **mesmo os que só cancelaram**, para
o bot. No bloco CLIENTES (linha ~174), inclua os cancelados na agregação, mas **sem inflar o
gasto** (gasto só conta pedido não-cancelado). Substitua o início do loop:

```python
    last, spend, cnt, name, atacado, formas = {}, {}, {}, {}, {}, {}
    for o in orders:
        if o.get("cancelado"):
            continue
        slim = items.get(str(o.get("numero"))) or {}
        cid = _cli_key(o) or slim.get("cliente_id")
        if not cid:
            continue
        dt = _parse_dt(o.get("data"))
        if dt and (cid not in last or dt > last[cid]):
            last[cid] = dt
        spend[cid] = spend.get(cid, 0.0) + float(o.get("total") or 0.0)
        cnt[cid] = cnt.get(cid, 0) + 1
        if slim.get("cliente_nome"):
            name[cid] = slim["cliente_nome"]
        f = slim.get("forma_entrega")
        if f:
            formas.setdefault(cid, set()).add(f)
            if _is_motoboy(f):
                atacado[cid] = True
```
por (note os novos dicts `canc`, `situ`):
```python
    last, spend, cnt, name, atacado, formas = {}, {}, {}, {}, {}, {}
    canc, situ = {}, {}   # pedidos cancelados por cliente · situações vistas
    for o in orders:
        slim = items.get(str(o.get("numero"))) or {}
        cid = _cli_key(o) or slim.get("cliente_id")
        if not cid:
            continue
        cancelado = bool(o.get("cancelado"))
        dt = _parse_dt(o.get("data"))
        if dt and (cid not in last or dt > last[cid]):
            last[cid] = dt
        if slim.get("cliente_nome"):
            name[cid] = slim["cliente_nome"]
        f = slim.get("forma_entrega")
        if f:
            formas.setdefault(cid, set()).add(f)
            if _is_motoboy(f):
                atacado[cid] = True
        sit = slim.get("situacao") or o.get("situacao")
        if sit:
            situ.setdefault(cid, set()).add(sit)
        if cancelado:
            canc[cid] = canc.get(cid, 0) + 1
            continue                         # cancelado entra na lista, mas NÃO conta gasto/pedidos
        spend[cid] = spend.get(cid, 0.0) + float(o.get("total") or 0.0)
        cnt[cid] = cnt.get(cid, 0) + 1
```

E na montagem de cada cliente (`clientes.append({...})`, linha ~197), acrescente:

```python
            "atacado": bool(atacado.get(cid)),
            "pedidos_cancelados": canc.get(cid, 0),
            "situacoes": sorted(situ.get(cid, [])),
            "so_cancelou": cnt.get(cid, 0) == 0,   # cliente cujo único histórico é cancelamento
```

Mantenha `inativo`, `dias_sem_comprar`, etc. como estão. **Importante:** `dias_sem_comprar`
usa `last[cid]`, que agora pode vir de um pedido cancelado — isso é o desejado (o cliente
aparece mesmo só tendo cancelado).

**Verify** (após Step 7): existem clientes com `so_cancelou: true` e/ou `pedidos_cancelados > 0`.

### Step 6: NÃO mexer no `_window()` (receita limpa)

Confirme que o `if o.get("cancelado"): continue` da função `_window()` (linha 62)
**permanece**. Receita, ticket e mais-vendidos não podem contar cancelado.

**Verify**: `grep -n "cancelado" collector/loja_analyze.py` mostra que `_window` (a ~linha 62)
ainda tem o `continue`; os blocos de pedidos e clientes **não** têm mais.

### Step 7: Rodar o collector e validar o JSON

```bash
cd collector && uv run collect.py --only-loja --no-ai
```

Depois valide:

```bash
cd dashboard 2>/dev/null; python3 -c "
import json
d = json.load(open('web/data/loja.json'))
peds = d['pedidos']; clis = d['clientes']
canc = [p for p in peds if p.get('cancelado')]
print('pedidos total =', len(peds), '| cancelados =', len(canc))
assert len(canc) > 0, 'nenhum pedido cancelado apareceu — Step 4 falhou'
pg = [p for p in peds if p.get('pagamento_codigo')]
print('pedidos com pagamento_codigo =', len(pg))
assert len(pg) > 0, 'pagamento_codigo vazio em todos — Steps 1-3 falharam'
exemplo = next(p for p in pg)
print('exemplo pagamento:', {k: exemplo.get(k) for k in ('numero','situacao','pagamento_codigo','pagamento_id','pagamento_pago')})
soc = [c for c in clis if c.get('so_cancelou')]
print('clientes que só cancelaram =', len(soc))
# invariante: receita 30d NÃO mudou de ordem de grandeza (cancelado fora dos KPIs)
print('receita 30d =', d['windows']['30d']['overview']['receita'])
"
```

**Verify**: o script imprime `cancelados > 0`, `pedidos com pagamento_codigo > 0`, e um
exemplo com `pagamento_codigo` preenchido. Sem `AssertionError`.

## Test plan

- Sem framework. O Step 7 é o teste de regressão (asserts sobre o `loja.json` gerado).
- Caso crítico coberto: (a) cancelados aparecem na lista de pedidos com `cancelado:true`;
  (b) clientes que só cancelaram aparecem com `so_cancelou:true`; (c) `pagamento_codigo`/
  `pagamento_id` preenchidos; (d) receita 30d permanece "limpa".
- Compare a receita 30d antes/depois (anote o valor de `web/data/loja.json` ANTES de rodar):
  deve ficar **praticamente igual** (cancelado nunca contou em receita). Se a receita mudar
  muito, o `_window` foi alterado por engano → STOP.

## Done criteria

ALL devem valer:

- [ ] `cd collector && uv run python -c "import loja_api, loja_analyze, collect"` exit 0
- [ ] Step 1 (spike) imprimiu as chaves reais de pagamento e elas foram usadas no Step 2
- [ ] `web/data/loja.json` regenerado: `pedidos` com `cancelado:true` existem (`>0`)
- [ ] `pedidos[].pagamento_codigo` preenchido em `>0` pedidos
- [ ] `clientes[]` têm os campos `pedidos_cancelados`, `situacoes`, `so_cancelou`
- [ ] Receita 30d praticamente inalterada vs. antes (KPIs sem cancelado)
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] Linha de status no `plans/README.md` atualizada

## STOP conditions

Pare e reporte (não improvise) se:

- O Step 1 não revelar campos de pagamento (`PAGAMENTO_KEYS=[]`) ou der `AUTH_FAIL`.
- A receita 30d mudar de ordem de grandeza após rodar (sinal de que `_window` foi tocado).
- O `collect.py --only-loja` retornar `status != ok` (credencial/rede) — reporte o `reason`.
- Os nomes de campo do Step 1 não baterem com nenhum dos candidatos listados — reporte os
  nomes reais para decidir o mapeamento (não chute).

## Maintenance notes

- Os Planos **021** (Pedidos) e **022** (Clientes) dependem dos campos criados aqui
  (`cancelado`, `pagamento_codigo`, `pagamento_id`, `pagamento_pago`, `so_cancelou`,
  `pedidos_cancelados`, `situacoes`). Mude os nomes aqui → atualize lá.
- O backfill do Step 3 roda **uma vez**: depois que todo pedido no cache tem
  `pagamento_codigo`, o `todo` volta a pegar só pedidos novos. Se você renomear o campo
  no futuro, troque o marcador de backfill de novo.
- A IA (`llm.generate_loja`) recebe `body` com a lista de pedidos agora incluindo cancelados.
  Hoje o prompt usa principalmente `windows`/`estoque` (sem cancelado). Se um dia a IA passar
  a ler `pedidos[]` cru, reavalie se cancelado deve entrar no prompt.
