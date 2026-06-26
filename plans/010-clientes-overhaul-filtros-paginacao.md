# Plan 010: Aba "Clientes" — filtros (inativos / atacado-motoboy / varejo), ordenação por gasto e paginação

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- collector/loja_api.py collector/loja_analyze.py web/app-loja.js web/loja.php`
> Divergência vs. "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: MED
- **Depends on**: none (compõe com 009 para links de cliente)
- **Category**: feature
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

A aba 5 hoje se chama "Clientes inativos" e mostra só **30 clientes inativos**
(última compra ≥ 60 dias), sem filtros nem paginação. O operador quer uma aba
**"Clientes"** completa, com:
- **filtro de inativos** (o atual);
- **filtro "atacado"** = pedidos entregues por **motoboy** (sinal de compra de
  atacado), separando-os do **varejo** (todo o resto, sem motoboy);
- ordenação **por valor gasto**;
- **paginação** com pelo menos 10 páginas e opção de exibir **100 clientes** por
  página;
- atualização frequente (o collector já roda 3×/dia — Plan 003).

Hoje a **forma de entrega não é coletada** e a lista é cortada em 30 — então o
trabalho é coletar a forma de entrega por pedido, montar a lista completa de
clientes com os campos/flags e paginar no front.

## Current state

- `collector/loja_api.py:334-354` — `_order_items(resource_uri)` busca o DETALHE do
  pedido (`pedido/{resource_uri}`) e extrai **só** `cliente` e `itens`. O detalhe
  da Loja Integrada também traz `envios[].forma_envio.nome` (ex.: "PAC", "Sedex",
  e — se a loja configurou — "Motoboy"), mas **não é extraído hoje**.
- `collector/loja_analyze.py:169-196` — monta `clientes_inativos`: agrega por
  cliente `ultima_compra`, `total_gasto`, `total_pedidos`, filtra `dias >= 60`,
  ordena por `total_gasto`, **corta em 30** (loja_analyze.py:223
  `"clientes_inativos": inativos[:30]`).
- `web/app-loja.js:228-242` — `renderCustomers()` lê `LOJA.clientes_inativos`,
  faz `.slice(0, 30)`, renderiza uma `<table>` simples, **sem filtros nem
  paginação**.
- `web/app-loja.js:104-108` — a seção 5 tem título "5 · Clientes inativos —
  reative" e um container `<div id="customers">`. O nav (LOJA_NAV, linha 11) já
  rotula "Clientes".
- O cache de itens guarda até `_ITEMS_KEEP = 4000` pedidos (loja_api.py:52) → a
  lista de clientes derivada cobre os clientes desses pedidos recentes (não os
  49k cadastrados; isso é honesto e suficiente para "quem comprou recentemente").

> Nota sobre "o Claude busca na API": quem busca na API da Loja Integrada é o
> **collector** (Python). O Claude **analisa/segmenta** os dados já coletados
> (ex.: rotular perfis de cliente) — não chama a API direto. Este plano coleta os
> dados; a análise por Claude é opcional (ver Step 5).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe | `cd collector && uv run python -c "import loja_api, loja_analyze"` | exit 0 |
| Rodar loja | `cd collector && uv run collect.py --only-loja` | grava `loja.json` |
| Ver clientes | `python3 -c "import json;d=json.load(open('web/data/loja.json'));c=d.get('clientes') or [];print(len(c), c[0] if c else None)"` | nº grande + dict com `forma_entrega`/`atacado` |

## Scope

**In scope**:
- `collector/loja_api.py` — `_order_items` passa a extrair a forma de entrega.
- `collector/loja_analyze.py` — construir `clientes` (lista completa, ordenada por
  gasto) com flags `inativo` e `atacado` (motoboy), além de manter
  `clientes_inativos` para compat (ou migrar).
- `web/app-loja.js` — renderizar a seção "Clientes" com filtros, ordenação e
  paginação (10 págs / 100 por página).
- `web/loja.php` — renomear o título da seção para "Clientes" (sem "inativos").

**Out of scope**:
- Export Excel — Plan 011 (depende deste).
- Links de cliente pro painel — Plan 009 (reaproveite `cliente_id` exposto aqui).
- Coletar os 49k clientes do endpoint `cliente/` (a lista derivada dos pedidos
  recentes basta; coletar todos seria caro e fora do pedido). Se desejado depois,
  é uma evolução (ver Maintenance).

## Git workflow

- Branch: `advisor/010-clientes`
- Commits por step. Mensagem: `feat: aba Clientes com filtros (atacado/varejo/inativo) e paginação`.

## Steps

### Step 1: Coletar a forma de entrega no detalhe do pedido

Em `loja_api.py`, `_order_items` (linha 334). Hoje retorna
`{cliente_id, cliente_nome, itens}`. Acrescente a forma de entrega lida de
`d.get("envios")`:
```python
    envios = d.get("envios") or []
    forma = None
    if envios:
        fe = (envios[0] or {}).get("forma_envio") or {}
        forma = fe.get("nome")
    return {
        "cliente_id": _last_seg(cli.get("resource_uri")) or cli.get("cpf") or cli.get("email"),
        "cliente_nome": cli.get("nome"),
        "forma_entrega": forma,          # ex.: "PAC", "Sedex", "Motoboy"
        "itens": itens,
    }
```
> Como o detalhe é cacheado por pedido (imutável), pedidos já no cache **não**
> terão `forma_entrega` até serem re-buscados. Para popular o histórico, rode uma
> vez forçando re-fetch: apague `collector/data/loja_cache.json` **ou** adicione um
> flag temporário. Decida com o operador antes de apagar o cache (re-busca ~4000
> pedidos, demora). Documente o que fez.

**Verify**: após `--only-loja` (com cache novo), inspecione um item:
`python3 -c "import json;c=json.load(open('collector/data/loja_cache.json'));it=c.get('items',{});k=next(iter(it));print(it[k].get('forma_entrega'))"` → string ou None.

### Step 2: Descobrir o nome exato da forma "motoboy"

O nome configurado na loja pode ser "Motoboy", "Moto Boy", "Entrega Motoboy",
"Retirada", etc. Liste os nomes reais que aparecem:
```bash
python3 -c "import json;c=json.load(open('collector/data/loja_cache.json'));it=c.get('items',{});
from collections import Counter;print(Counter(v.get('forma_entrega') for v in it.values()))"
```
Anote o nome (ou nomes) que corresponde a motoboy. Use uma checagem robusta
(case-insensitive, `"motoboy" in nome.lower().replace(" ", "")`).

**Verify**: você tem a lista de formas de entrega reais e identificou a(s) de motoboy.

### Step 3: Construir a lista `clientes` em `loja_analyze.py`

Em `analyze()` (loja_analyze.py:101), no laço que hoje monta inativos
(linhas 169-196), agregue **todos** os clientes (não só inativos) com:
`nome_completo`, `cliente_id`, `total_gasto`, `total_pedidos`, `ultima_compra`,
`dias_sem_comprar`, `inativo` (bool, `dias >= INACTIVE_DAYS`), e `atacado` (bool,
True se **algum** pedido do cliente usou motoboy) + `formas_entrega` (set/list das
formas usadas). Ordene por `total_gasto` desc. Grave no retorno:
```python
    "clientes": clientes_full,          # lista completa, ordenada por gasto
    "clientes_inativos": inativos[:30], # mantido p/ compat com a IA/payload atual
```
Para o flag `atacado`, acumule por cliente as `forma_entrega` dos itens
(`items[numero].forma_entrega`) durante a agregação.
> Tamanho do JSON: limite `clientes_full` a um teto razoável (ex.: 2000) ordenado
> por gasto, para não inchar o `loja.json`. A paginação do front opera sobre essa
> lista. Documente o teto.

**Verify**: comando "Ver clientes" da tabela → nº grande e o 1º cliente tem
`atacado`/`inativo`/`forma_entrega`.

### Step 4: Front — filtros, ordenação e paginação

Em `web/app-loja.js`, reescreva `renderCustomers()` (linha 228) para operar sobre
`LOJA.clientes` (fallback a `LOJA.clientes_inativos`). Adicione no scaffold da
seção 5 (linha 104-108) uma barra de controles e a paginação:
- **Filtros** (botões/seletor): `Todos` · `Inativos` · `Atacado (motoboy)` ·
  `Varejo (sem motoboy)`. Estado em `let CLI_FILTER = 'todos';`.
- **Por página**: seletor `25 · 50 · 100` (default 25; "100" cumpre o pedido).
  Estado `let CLI_PER = 25;`.
- **Página atual**: `let CLI_PAGE = 1;` com controles ‹ Anterior / Próxima › e
  números de página (mostre ao menos 10 quando houver dados).
- **Ordenação**: por `total_gasto` desc (default; os dados já vêm ordenados).
Funções: `clientesFiltrados()` aplica o filtro; `renderCustomers()` fatia
`[(page-1)*per, page*per]` e desenha a tabela + a barra de paginação. Colunas:
Cliente, Tipo (Atacado/Varejo), Inativo?, Sem comprar, Última compra (use `dmy`
do Plan 002), Pedidos, Total gasto.
Filtro motoboy/atacado:
```js
const isAtacado = (c) => !!c.atacado;
const f = { todos:()=>true, inativos:(c)=>c.inativo, atacado:isAtacado, varejo:(c)=>!isAtacado(c) };
```

**Verify**: abrir `loja.php`, alternar filtros muda a lista; "100/página" mostra
100; navegar páginas funciona; "Atacado" mostra só quem usou motoboy.

### Step 5 (OPCIONAL): Segmentação por Claude

Se o Plan 001 (Claude) landou, a IA da loja (`generate_loja`) pode receber um
resumo dos segmentos (qtd atacado vs varejo, ticket médio de cada, top clientes
de atacado) e incluir nas recomendações ações de reativação/atacado. Adicione
esse resumo ao `_loja_payload` (gemini.py:454). **Não** mande dados pessoais além
do necessário (nome + métricas agregadas).

**Verify**: recomendações da loja mencionam o segmento atacado quando relevante.

### Step 6: Renomear a seção

Em `web/loja.php` (e no título em app-loja.js:106), troque "5 · Clientes inativos
— reative" por "5 · Clientes". O nav (`LOJA_NAV`) já diz "Clientes".

**Verify**: `grep -rn "Clientes inativos" web/loja.php web/app-loja.js` → 0 (ou só
em comentário).

## Test plan

Sem suíte automatizada. Validação:
1. `--only-loja` grava `clientes` com `atacado`/`inativo`/`forma_entrega`.
2. Filtros (Todos/Inativos/Atacado/Varejo) recortam corretamente; "Atacado" = só
   quem teve pedido por motoboy.
3. Paginação: ≥10 páginas quando há clientes; "100/página" exibe 100.
4. Ordenação por gasto (maior primeiro).
5. Datas em dd/mm/yyyy (Plan 002).

## Done criteria

- [ ] `cd collector && uv run python -c "import loja_api, loja_analyze"` → exit 0
- [ ] `loja.json` tem `clientes` com `atacado`, `inativo`, `forma_entrega`, `cliente_id`
- [ ] Nome exato da forma "motoboy" confirmado (Step 2)
- [ ] Front: filtros + paginação (100/pág, ≥10 págs) + ordenação por gasto funcionam
- [ ] Seção renomeada para "Clientes"
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- "Current state" não casa com o vivo (drift).
- Nenhum pedido tiver `forma_entrega` mesmo após re-fetch (a API não traz `envios`
  no detalhe desta loja) — PARE e reporte; sem isso não dá para separar
  atacado/varejo por motoboy. Alternativa a discutir: usar valor alto + nº de itens
  como proxy de atacado.
- Re-buscar 4000 pedidos para popular `forma_entrega` estourar tempo/limite —
  reporte; faça em lotes (`max_new_items`).

## Maintenance notes

- Plan 011 (export Excel) consome `clientesFiltrados()` — mantenha essa função
  isolada e reutilizável.
- Para cobrir os 49k clientes cadastrados (não só quem comprou recentemente),
  seria preciso coletar o endpoint `cliente/` inteiro (caro) — evolução futura.
- Revisor: confirmar que o teto de `clientes_full` não esconde clientes
  relevantes (ordenado por gasto, o teto corta a cauda de menor valor — ok).
- `forma_entrega` só existe em pedidos re-buscados após o Step 1 — clientes
  antigos podem ficar sem o flag atacado até o cache renovar.
