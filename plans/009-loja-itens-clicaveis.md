# Plan 009: Tornar itens da Loja clicáveis → abrir no painel da Loja Integrada

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- collector/loja_api.py collector/loja_analyze.py web/app-loja.js`
> Divergência vs. "Current state" = STOP.

## Status

- **Priority**: P3
- **Effort**: M
- **Risk**: MED
- **Depends on**: none (compõe com 010, que reescreve a seção de clientes)
- **Category**: feature
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

Na aba Loja Integrada, os produtos (mais vendidos, ranking, estoque) e os
clientes são só leitura. O operador quer que **tudo seja clicável**, abrindo o
item correspondente no **painel da Loja Integrada** em nova aba (produto, pedido,
cliente). A aba já tem o filtro 7/30/90; o foco aqui é a clicabilidade. A URL
exata do painel admin **não é conhecida pelo código** — este plano inclui um
passo de **descoberta** da URL antes de montar os links.

## Current state

- A API (`collector/loja_api.py`) usa `BASE_URL = "https://api.awsli.com.br/v1"`.
  Os objetos têm `resource_uri` (ex.: pedido em `recent_orders` — loja_api.py:317)
  e ids de produto (`_last_seg` — loja_api.py:242). **Esses são ids da API, não
  necessariamente os do painel admin.**
- `collector/loja_analyze.py` devolve produtos com `nome`/`sku` mas **sem id** nos
  `mais_vendidos`/`ranking_receita`/`estoque` (ver `_window` fmt em
  loja_analyze.py:90 e `fmt` do estoque em :140). Clientes inativos não têm id
  (loja_analyze.py:189-195) — só `nome_completo`.
- `web/app-loja.js` renderiza tudo em `<div>`/`<tr>` sem links:
  `prodRow` (linha 179), `stockRow` (linha 211), `renderCustomers` (linha 228).
- Há um link externo válido já no código (loja.php awaiting): padrão
  `target="_blank" rel="noopener"` (app-loja.js:55-56).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe | `cd collector && uv run python -c "import loja_api, loja_analyze"` | exit 0 |
| Descobrir chaves | `cd collector && uv run python loja_api.py --discover` | dump das chaves de cada recurso |
| Rodar loja | `cd collector && uv run collect.py --only-loja` | grava `loja.json` com ids |

## Scope

**In scope**:
- `collector/loja_analyze.py` — incluir `produto_id` nos produtos e `cliente_id` /
  `pedido_numero` nos clientes/pedidos (para montar o link).
- `collector/loja_api.py` — se necessário, propagar o id do produto/cliente que
  hoje é descartado.
- `web/app-loja.js` — `prodRow`, `stockRow`, `renderCustomers` viram clicáveis.

**Out of scope**:
- A reescrita da seção de Clientes (filtros/paginação/export) — Plan 010.
- Escrever na Loja Integrada (o wrapper é **somente leitura** — manter).

## Git workflow

- Branch: `advisor/009-loja-clicavel`
- Commits por step. Mensagem: `feat: itens da Loja linkam pro painel da Loja Integrada`.

## Steps

### Step 1: Descobrir o padrão de URL do painel admin

A URL do painel admin **não está no código**. Descubra-a (escolha o caminho que
funcionar):
1. Rode `uv run python loja_api.py --discover` e inspecione as chaves de `pedido`,
   `produto` e `cliente` — veja se há algum campo tipo `url`, `link`, `admin_url`
   ou um id numérico estável.
2. O painel admin da Loja Integrada costuma ser `https://painel.lojaintegrada.com.br/...`.
   Padrões prováveis (a CONFIRMAR logando no painel e olhando a URL de um produto/
   pedido/cliente):
   - Produto: `https://painel.lojaintegrada.com.br/produto/listar` ou `/produto/<id>/editar`
   - Pedido: `https://painel.lojaintegrada.com.br/pedido/<numero>` (ou `/visualizar/<id>`)
   - Cliente: `https://painel.lojaintegrada.com.br/cliente/<id>`
3. **Registre o padrão confirmado** no topo de `app-loja.js` como constantes e
   comente de onde veio.

> Se você NÃO conseguir confirmar o padrão de URL (sem acesso ao painel logado),
> **PARE** e reporte ao operador pedindo um exemplo de URL de produto, de pedido e
> de cliente abertos no painel — não chute uma URL que pode levar a lugar nenhum.

**Verify**: você tem 3 padrões de URL confirmados (produto, pedido, cliente) anotados.

### Step 2: Expor ids no `loja.json`

Em `loja_analyze.py`:
- No `fmt` de `_window` (loja_analyze.py:90), inclua `"produto_id": pid` (o `pid`
  já existe no laço de `by_prod`). Propague também no estoque (`base` em :140 já
  tem o `pid` no laço — adicione `"produto_id": pid`).
- Nos clientes inativos (loja_analyze.py:189-195), inclua `"cliente_id": cid`.
- Se quiser linkar pedidos, exponha `pedido_numero` onde fizer sentido.

**Verify**: `python3 -c "import json;d=json.load(open('web/data/loja.json'));w=d['windows']['30d'];print(w['mais_vendidos'][0].get('produto_id'), (d.get('clientes_inativos') or [{}])[0].get('cliente_id'))"` → ids não-nulos.

### Step 3: Links no front (`app-loja.js`)

No topo do arquivo, defina as URLs confirmadas no Step 1:
```js
const LI_BASE = 'https://painel.lojaintegrada.com.br';   // CONFIRMADO no Step 1
const prodUrl = (id) => id ? `${LI_BASE}/produto/${id}/editar` : null;   // ajuste ao padrão real
const cliUrl  = (id) => id ? `${LI_BASE}/cliente/${id}` : null;
```
- `prodRow` (linha 179) e `stockRow` (linha 211): envolva o nome do produto em
  `<a href="${prodUrl(p.produto_id)}" target="_blank" rel="noopener">` quando houver id.
- `renderCustomers` (linha 228): o nome do cliente vira link via `cliUrl(c.cliente_id)`.
- Sem id → mantenha texto puro (graceful).

**Verify**: abrir `loja.php`, clicar num produto/cliente → abre o painel da Loja
Integrada na página certa, em nova aba.

## Test plan

Sem suíte automatizada. Validação manual:
1. `collect.py --only-loja` grava ids no `loja.json` (comando do Step 2).
2. Produtos (mais vendidos/ranking/estoque) e clientes abrem o painel correto.
3. Item sem id não quebra (texto puro).

## Done criteria

- [ ] Padrões de URL confirmados e anotados no código (Step 1)
- [ ] `loja.json` traz `produto_id` e `cliente_id`
- [ ] Produtos e clientes clicáveis abrem o painel em nova aba (manual)
- [ ] Item sem id fica não-clicável (sem erro)
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- Não conseguir confirmar o padrão de URL do painel (Step 1) — PARE e peça
  exemplos ao operador. **Não** chute URL.
- "Current state" não casa com o vivo (drift).
- O id da API não corresponder ao id do painel (link abre lugar errado) — reporte;
  pode ser necessário um mapeamento adicional.

## Maintenance notes

- Se o Plan 010 reescrever a tabela de clientes, reaproveite `cliUrl` lá.
- O wrapper da Loja é somente leitura — estes links levam ao painel para o humano
  agir; o painel nunca é alterado pelo código.
- Revisor: `rel="noopener"` em todos os links externos.
