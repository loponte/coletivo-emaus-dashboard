# Plan 013: Loja — seção "Pedidos" com filtros completos (estilo Loja Integrada) + corrigir o "atacado/motoboy"

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 58c0c3e..HEAD -- collector/loja_api.py collector/loja_analyze.py collector/collect.py web/app-loja.js web/loja.php`
> Divergência relevante vs. "Current state" = STOP e reporte.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (expande coleta — tolerante a falha por design; front é aditivo)
- **Depends on**: none (compõe com 014, que reusa os pedidos crus daqui)
- **Category**: feature + bugfix
- **Planned at**: commit `58c0c3e`, 2026-06-29

## Why this matters

Dois problemas reais, confirmados nos dados:

1. **O filtro "Atacado (motoboy)" está furado.** A heurística atual marca
   `atacado=True` quando algum pedido do cliente foi entregue por motoboy
   (`loja_analyze.py:172-193`). **Empiricamente** (cache de 1505 pedidos): só **7
   pedidos** usaram "Motoboy" como forma de envio → **1 único cliente** de 1.139 é
   marcado atacado no `loja.json`. O código casa certo
   (`"motoboy" in str(f).lower()`); a **premissa** é que não cola — motoboy é uma
   opção menor de entrega local, não um marcador de atacado. O filtro fica vazio
   ("bugando a parte do motoboy").
2. **Falta listar os pedidos.** O operador quer, no painel, um **listador de
   pedidos com os mesmos filtros do painel da Loja Integrada** (imagens 1–4):
   Número, Data do pedido (De/Até), E-mail, Situação, Forma de pagamento, Forma
   de envio (ex.: Motoboy), CEP, Rastreamento, SKU do produto, Cupom, UTM Campaign.

A solução honesta para (1) é (2): em vez de um booleano `atacado` frágil, dar ao
operador o **filtro de pedidos por forma de envio = Motoboy** (e os demais), que
mostra exatamente os pedidos certos. Mantemos a aba Clientes, mas o filtro
"Atacado" passa a ser **derivado de verdade** (cliente com ≥1 pedido motoboy) e
fica claro que é raro — sem fingir segmentação que não existe.

## Current state — o que a API expõe (sondado ao vivo, 2026-06-29)

`pedido/` (lista) traz por pedido: `numero`, `data_criacao`, `situacao{nome,
codigo, cancelado, final}`, `utm_campaign`, `valor_total/subtotal/desconto/envio`,
`cliente` (uri), `resource_uri`, `id`.

Detalhe do pedido (`pedido/{resource_uri}`) traz **a mais**:
- `cliente{nome, email, cpf, cnpj, telefone_celular}` — **email** p/ filtro.
- `endereco_entrega{cep, cidade, estado, bairro, endereco}` — **CEP**.
- `envios[]{forma_envio{nome}, objeto, prazo, valor}` — **forma de envio**
  (ex.: "Motoboy") e **`objeto` = código de rastreamento**.
- `pagamentos[]` — **forma de pagamento** (o topo `forma_pagamento` vem `null`; o
  dado vive em `pagamentos[]`; inspecione as chaves no Step 1).
- `cupom_desconto` — **cupom** (null quando não há).
- `itens[]{sku, nome, produto, quantidade, preco_*}` — **SKU**.

> Origem e "Compre Junto" (imagens 3–4) vieram `null`/ausentes nesta loja — trate
> como **best-effort**: inclua só se aparecerem; não bloqueie o plano por eles.

### Onde isso é coletado hoje

- `collector/loja_api.py:334-362` — `_order_items(resource_uri)` busca o detalhe e
  extrai um **slim**: `cliente_id`, `cliente_nome`, `forma_entrega` (de
  `envios[0].forma_envio.nome`), `itens[{produto,nome,sku,qtd,subtotal}]`. **Não
  extrai** email, cep, situacao, pagamento, rastreamento, cupom, utm, data, total.
- `collector/loja_api.py:300-331` — `recent_orders()` já tem numero/data/total/
  situacao/cliente no nível-pedido.
- `collector/loja_analyze.py:102-239` — `analyze(raw)` monta `windows`, `estoque`,
  `clientes`, etc. **Não emite uma lista de pedidos.**
- `web/app-loja.js` — página com 6 seções (LOJA_NAV, linha 6-13). A seção Clientes
  (`renderCustomers`, linha 270) tem filtros todos/varejo/atacado/inativos +
  paginação + export. **Não há seção de Pedidos.**
- `web/loja.php` — casca da página (sidebar nav, container `#content`).

## What to change

Coletar os campos de pedido, emitir uma lista `pedidos` no `loja.json`, e somar
uma seção **"Pedidos"** na página com o painel de filtros.

### Step 1 — Confirmar a forma de pagamento (sondagem rápida, read-only)

```bash
cd collector && uv run python -c "
import loja_api as L, json
d=L._get_json('pedido/', {'limit':5,'order_by':'-data_criacao'})
for o in (d or {}).get('objects',[]):
    det=L._get_json('https://api.awsli.com.br'+o['resource_uri'])
    pg=(det or {}).get('pagamentos') or []
    env=(det or {}).get('envios') or []
    print('pgto keys:', sorted(pg[0].keys()) if pg else None)
    print('  forma_pgto:', (pg[0].get('forma_pagamento') if pg else None))
    print('  envio.objeto(rastreio):', (env[0].get('objeto') if env else None))
    break
"
```
Anote o caminho exato da forma de pagamento (provável `pagamentos[0].forma_pagamento`
— pode ser dict `{nome}` ou string). Use-o no Step 2.

### Step 2 — Expandir o slim do detalhe (`loja_api.py`)

Em `_order_items()` (loja_api.py:334-362), além do que já extrai, capture os
campos de filtro. Mantenha tudo **tolerante a `None`** (a API às vezes omite):

```python
    cli = d.get("cliente") or {}
    end = d.get("endereco_entrega") or {}
    envios = d.get("envios") or []
    env0 = (envios[0] or {}) if envios else {}
    fe = (env0.get("forma_envio") or {})
    pgs = d.get("pagamentos") or []
    pg0 = (pgs[0] or {}) if pgs else {}
    forma_pg = pg0.get("forma_pagamento")
    if isinstance(forma_pg, dict):
        forma_pg = forma_pg.get("nome")
    sit = d.get("situacao") or {}
    return {
        "cliente_id": _last_seg(cli.get("resource_uri")) or cli.get("cpf") or cli.get("email"),
        "cliente_nome": cli.get("nome"),
        "email": cli.get("email"),
        "forma_entrega": fe.get("nome"),
        "rastreamento": env0.get("objeto"),
        "forma_pagamento": forma_pg,
        "cep": (end.get("cep") or "").replace("-", "") or None,
        "cidade": end.get("cidade"),
        "estado": end.get("estado"),
        "situacao": sit.get("nome"),
        "cupom": d.get("cupom_desconto"),
        "utm_campaign": d.get("utm_campaign"),
        "itens": itens,   # já montado acima (mantém)
    }
```

> Backfill: o cache já re-busca pedidos sem `forma_entrega`
> (loja_api.py:370-372). **Estenda a condição** para re-buscar também os que não
> têm as novas chaves, ex. trocar a checagem por:
> `("email" not in items[str(num)])`. Assim o 1º run após o deploy enriquece o
> cache com os campos novos (uma vez; depois pula).

### Step 3 — Emitir a lista `pedidos` no analyze (`loja_analyze.py`)

Em `analyze(raw)`, monte uma lista achatada de pedidos (nível-pedido + campos do
slim) e devolva em `pedidos`. Junte `orders` (numero/data/total/situacao) com
`items[str(numero)]` (email/forma/cep/...). Limite ao mesmo horizonte já coletado.

```python
    pedidos = []
    for o in orders:
        if o.get("cancelado"):
            continue
        slim = items.get(str(o.get("numero"))) or {}
        skus = [it.get("sku") for it in (slim.get("itens") or []) if it.get("sku")]
        produtos = [it.get("nome") for it in (slim.get("itens") or []) if it.get("nome")]
        pedidos.append({
            "numero": o.get("numero"),
            "data": o.get("data"),                  # ISO; o front formata dd/mm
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
            "skus": skus,
            "produtos": produtos,
        })
    pedidos.sort(key=lambda p: p.get("data") or "", reverse=True)
```

E no `return {...}` (loja_analyze.py:231-239) acrescente:
`"pedidos": pedidos[:4000],`. Mantenha tudo o que já existe.

> Corrija a honestidade do `atacado`: deixe o cálculo como está (cliente com ≥1
> pedido motoboy), mas o filtro de verdade vira o **filtro de pedidos por forma de
> envio** (Step 4). Opcional: renomeie o botão "Atacado (motoboy)" para
> "Motoboy" na aba Clientes (app-loja.js:124) p/ não prometer "atacado".

### Step 4 — Seção "Pedidos" no front (`app-loja.js` + `loja.php`)

1. **Nav** (app-loja.js:6-13, `LOJA_NAV`): some uma entrada
   `['sec-loja-pedidos', 'Pedidos', 'receipt']` (após "Ações pendentes" ou no fim,
   à escolha — coloque antes de Clientes).
2. **Scaffold** (`scaffold()`, app-loja.js:75): adicione a `<section
   id="sec-loja-pedidos">` com o painel de filtros + tabela + paginação. Espelhe o
   padrão visual da seção Clientes (cards, botões `cli-btn`, pager). Filtros:
   - **Número** (input texto) · **Data De / Até** (`<input type="date">` ×2) ·
     **E-mail** (input) · **Situação** (`<select>` populado dos valores distintos)
     · **Forma de pagamento** (`<select>` distinto) · **Forma de envio**
     (`<select>` distinto — inclui "Motoboy") · **CEP** (input) · **Rastreamento**
     (input) · **SKU** (input) · **Cupom** (input) · **UTM** (input). Botão
     "Limpar filtros".
3. **Estado + render**: copie o padrão de Clientes —
   `PED_FILTERS={}`, `PED_PER=25`, `PED_PAGE=1`; `pedidosFiltrados()` aplica todos
   os filtros (texto = `includes` case-insensitive; data = intervalo ISO; selects
   = igualdade); `renderPedidos()` faz slice + tabela + `renderPedidosPager()`
   (reuse a lógica de `renderCustomersPager`, app-loja.js:296-314, generalizando o
   prefixo de id). Popular os `<select>` distintos a partir de
   `LOJA.pedidos.map(p=>p.forma_envio)` etc. (Set, ordenado).
4. **Colunas da tabela**: Número · Data (`dmy`) · Cliente · Situação · Forma de
   envio · Forma de pagto · Total (`brl`) · (linha expandível ou tooltip com SKUs).
   Linka o número ao painel LI se houver padrão (reuse `liLink`; senão texto).
5. **Export**: reuse `exportClientesExcel` como molde para um
   `exportPedidosExcel()` (mesmo BOM+`;`), respeitando o filtro atual.

> STOP condition: se `LOJA.pedidos` vier vazio mas `LOJA.status==='ok'` e houver
> `windows`, é sinal de que o Step 2/3 não rodou no collector — **rode um collect
> de loja** (`uv run collect.py --only-loja`) e confira o JSON antes de seguir.

## Verification (done criteria)

```bash
# 1) sintaxe back
cd collector && uv run python -c "import loja_api, loja_analyze, collect" && cd ..
# 2) coleta real da loja (gera web/data/loja.json com 'pedidos')
cd collector && uv run collect.py --only-loja && cd ..
# 3) o JSON tem pedidos com os campos novos
python3 -c "import json;d=json.load(open('web/data/loja.json'));p=d['pedidos'][0];print(sorted(p.keys()));print('motoboy:',sum(1 for x in d['pedidos'] if (x.get('forma_envio') or '').lower()=='motoboy'))"
# 4) front
node --check web/app-loja.js && php -l web/loja.php
python3 -m http.server 8099 --directory web   # abra loja.php → seção Pedidos
```

**Done** =
- `loja.json` tem `pedidos[]` com `numero/data/email/forma_envio/forma_pagamento/
  cep/rastreamento/situacao/cupom/utm_campaign/skus`.
- A seção "Pedidos" filtra por **forma de envio = Motoboy** e mostra os ~7 pedidos
  certos (sumiu o "bug" — agora é um filtro que funciona).
- Filtros de Data De/Até, Situação, E-mail, SKU funcionam combinados; paginação e
  export respeitam o filtro.

## Out of scope

- Origem / "Compre Junto" (vieram nulos nesta loja) — só inclua se aparecerem.
- Filtro ao vivo via proxy PHP (mantém-se o modelo: collector coleta, front
  filtra o JSON). Já rejeitado nos planos 005/010 por expor token.
- Mudanças em organico/anuncios (são os planos 014/015).

## Maintenance note

`_ITEMS_KEEP=4000` (loja_api.py:52) limita o histórico; a lista de pedidos herda
esse teto. Os campos novos saem do **detalhe** (1 req/pedido, cacheado) — o 1º run
pós-deploy é mais lento (backfill); depois é incremental. Se a Loja Integrada mudar
o schema de `pagamentos`/`envios`, ajuste só o slim do Step 2.
