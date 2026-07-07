# Plan 030: Aba Vendas — "Listar pedidos" ao vivo + ordenação por coluna

> **🔁 Reancoragem 2026-07-07 (v2 — contra o main `c9ee66b`, verificada ao vivo)** — Escrito contra
> `e4142c9`. A v1 (contra `de7ae3e`) falava em "052 sidebar"; o **Plano 055 reverteu** — abas viraram
> menu no **header** (`#ges-menu`). O que muda:
> - **A sub-aba "Criar pedido" está CANCELADA** (Plano 031 → **REJECTED**, decisão do operador 07-07:
>   painel é espelho 100% leitura; pedidos criam-se só na própria LI). A aba Vendas é **só "Listar
>   pedidos"** — **NÃO** monte o mini-shell de sub-abas nem o stub "Criar" do Step 1; vá direto ao
>   `renderListarPedidos()` no ramo `vendas` (`app-gestao.js:149`).
> - **Ponto de inserção:** substitua o placeholder do ramo `vendas` em `renderTab()` (`:149`).
> - **Dados:** `LOJA.pedidos` = **1273** pedidos no snapshot; campos confirmados ao vivo:
>   `numero/data/total/situacao/cliente_nome/cliente_id/email/forma_envio/forma_pagamento/
>   rastreamento/cep/cidade/estado/cupom/utm_campaign/skus[]/itens[]` (item: `nome/sku/qtd/subtotal/produto_id`).
> - **Proxy:** `pedido` **está liberado** (`loja_proxy.php:13`) → o detalhe ao vivo (Step 3) é viável.
> - **Helper de ordenação** (`sortRows/sortableTh/bindSort`): criado pelo **029** em `app-shared.js`.
>   Neste ciclo 029 e 030 são implementados **juntos** (mesmo executor, mesmo arquivo `app-gestao.js`).
> - **Helpers a portar:** `cliUrl`/`liLink` (`app-loja.js:22-23`) e o estado `PED_F/PED_PER/PED_PAGE`
>   (`app-loja.js:33-35`). Colunas idênticas à LI: **Nº · Data · Cliente · Situação · Envio ·
>   Pagamento · Total · Itens**. "Motoboy" pinta âmbar (`app-loja.js:492,498`).
> - **Estilo:** padrão NOVO da Gestão (cards `rounded-2xl`, `gesTag`), não o da `loja.php`.

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- web/app-gestao.js web/app-loja.js web/api/loja_proxy.php web/app-shared.js`
> Confirme que 028 (abas) e 029 (helper `sortRows/sortableTh/bindSort`) landaram.
> Em divergência, trate como STOP.

## Status

- **Priority**: P1 (🔴 — reunião nº 1/2: unificar e deixar "Vendas redondo")
- **Effort**: L
- **Risk**: MED (render de ~1.500 pedidos; leitura ao vivo opcional)
- **Depends on**: plans/028 (aba `vendas`), plans/029 (helper de ordenação), plans/021 (pedidos com tags/itens)
- **Category**: feature
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

O operador definiu a aba **Vendas** dentro da Gestão com **duas coisas**: "Listar
pedidos" e "Criar pedido" — e **de propósito sem** Nota fiscal, Relatórios e Clientes
(imagem do menu da Loja Integrada; Clientes é aba própria, Plano 029). Este plano entrega
o **"Listar pedidos"** (leitura ao vivo, seguro). O **"Criar pedido"** (escrita) é o Plano
031. As colunas da tabela seguem o padrão da própria Loja Integrada:
**Nº · Data · Cliente · Situação · Envio · Pagamento · Total · Itens** (imagem enviada
pelo operador), com **cabeçalho clicável** para ordenar (ex.: "Total").

## Current state

**Pedidos hoje** (na `loja.php`, a portar) — `web/app-loja.js`:
- `pedidosAll()` (`app-loja.js:449`): `LOJA.pedidos || []`.
- `pedidosFiltrados()` (`app-loja.js:451-470`): filtra por 11 campos (`PED_F`:
  numero, de, ate, email, situacao, forma_pagamento, forma_envio, cep, rastreamento,
  sku, cupom, utm).
- `fillPedidoSelects()` (`app-loja.js:473-481`): popula os selects distintos.
- `renderPedidos()` (`app-loja.js:483-511`): tabela com exatamente as colunas
  **Nº, Data, Cliente, Situação, Envio, Pagamento, Total, Itens** (`app-loja.js:504-508`).
  **thead estático, sem ordenação.** "Motoboy" já pinta âmbar (`app-loja.js:492,498`).
- Paginação `renderPedidosPager()` (`app-loja.js:513+`).
- Campos por pedido (`loja.json`): `numero, data, total, situacao, cliente_nome,
  cliente_id, email, forma_envio, forma_pagamento, rastreamento, cep, cidade, estado,
  cupom, utm_campaign, skus[], itens[]`.

**Proxy ao vivo** `loja_proxy.php:13` **já libera `pedido`** — leitura ao vivo de pedido
é possível via `api/loja_proxy.php?path=pedido/?...` (usar para detalhe/atualização pontual).

**Helper de ordenação** (Plano 029, em `app-shared.js`): `sortRows(rows, state, accessors)`,
`sortableTh(label, key, state)`, `bindSort(container, state, onChange)`.

**Shell** (Plano 028): ramo `vendas` no `renderTab()` (`app-gestao.js:126`) está como stub.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js` | exit 0 |
| Dados de pedido | `jq '.pedidos[0]' web/data/loja.json` | objeto com os campos acima |
| Qtde de pedidos | `jq '.pedidos | length' web/data/loja.json` | número (esperado ~1.500) |
| Visual (logado) | `php -S localhost:8099 -t web` → `/gestao.php` → aba Vendas | sub-abas Listar/Criar; tabela ordenável |

## Scope

**In scope**:
- `web/app-gestao.js` — `renderVendas()` (shell de sub-abas "Listar pedidos" / "Criar
  pedido") no ramo `vendas`; `renderListarPedidos()` (porta de `renderPedidos` + ordenação).
  A sub-aba "Criar pedido" fica como stub apontando o Plano 031.
- `plans/README.md` — status.

**Out of scope**:
- "Criar pedido" de verdade — Plano 031 (escrita na LI).
- Nota fiscal, Relatórios, Clientes na aba Vendas — **explicitamente fora** (decisão do operador).
- `app-loja.js`/`loja.php`, backend, export — sem mudança aqui.

## Git workflow

- Branch: `advisor/030-gestao-vendas-listar`
- Commits `feat(gestao):`.
- Sem push/PR sem o operador.

## Steps

### Step 1: Sub-abas da Vendas (Listar pedidos · Criar pedido)

No ramo `vendas` do `renderTab()`, chame `renderVendas()`, que monta um mini-shell de
duas sub-abas (mesmo padrão visual dos `.ges-btn`, um estado `let VEN_SUB = 'listar';`):
```
[ Listar pedidos ] [ Criar pedido ]
<div id="ven-body">
```
- `listar` → `renderListarPedidos()` (Step 2).
- `criar` → stub `'<p class="text-sm text-slate-500">Criar pedido — Plano 031.</p>'`.

**Verify**: aba Vendas mostra as duas sub-abas; "Listar pedidos" ativa por padrão.

### Step 2: `renderListarPedidos()` — porta de `renderPedidos` + ordenação

Porte `pedidosAll/pedidosFiltrados/fillPedidoSelects/renderPedidos/renderPedidosPager`
de `app-loja.js` para `app-gestao.js` (namespace local; `LOJA` já disponível). Adapte:
- **Colunas idênticas** às da imagem: Nº, Data, Cliente, Situação, Envio, Pagamento,
  Total, Itens. Reuse as tags/pintura de "motoboy" (`app-loja.js:492-501`).
- **thead clicável** via `sortableTh(...)`; estado `let PED_SORT = { key: null, dir: -1 };`;
  `accessors` numéricos para `numero`, `total`, e por data (`(p)=>String(p.data||'')`).
  O exemplo da reunião — **"Total"** — deve ordenar desc↔asc.
- Aplique a ordem: `sortRows(pedidosFiltrados(), PED_SORT, ACC)` antes de paginar.
- Mantenha os filtros existentes (numero/data/email/situação/pagamento/envio/…),
  `fillPedidoSelects()` e a paginação.
- `bindSort($('ven-body'), PED_SORT, renderListarPedidos)` após montar a tabela.

**Verify**: logado, "Listar pedidos" mostra a tabela com 8 colunas; clicar em "Total"
ordena desc→asc→limpa; filtros e paginação funcionam; contagem bate com
`jq '.pedidos|length'`.

### Step 3: Detalhe ao vivo (opcional, leve) — clicar num pedido

Ao clicar numa linha, buscar o detalhe **ao vivo** via
`api/loja_proxy.php?path=pedido/<numero>` (o proxy já libera `pedido`) e mostrar num
painel/expand (itens completos, rastreamento). Se o proxy responder != 200, cair no
dado do snapshot sem erro. **Mantenha simples** — só leitura, sem escrita.

**STOP** se `pedido/<numero>` exigir um id diferente do `numero` exibido — nesse caso,
use o campo de id correto do `loja.json` (`jq '.pedidos[0]|keys' web/data/loja.json`
para achar) e documente; se não houver id utilizável, deixe o detalhe só com o snapshot.

**Verify**: clicar num pedido abre o detalhe (ao vivo ou snapshot) sem erro no console.

## Test plan

- Sem suíte formal. Verificação visual + `node --check`.
- Casos: (a) ordenar "Total" desc põe o maior no topo; (b) filtro por situação reduz a
  lista; (c) detalhe abre sem quebrar quando o proxy falha.

## Done criteria

- [ ] `node --check web/app-gestao.js` exit 0
- [ ] Aba Vendas com sub-abas "Listar pedidos" (ativa) e "Criar pedido" (stub → 031)
- [ ] Tabela com as 8 colunas da imagem; ordenação clicável em Total/Nº/Data
- [ ] Filtros e paginação preservados; contagem bate
- [ ] Sem Nota fiscal/Relatórios/Clientes na aba Vendas
- [ ] `git status` sem arquivos fora do escopo
- [ ] status atualizado em `plans/README.md`

## STOP conditions

- Drift nos excertos — pare.
- Helper `sortRows`/`sortableTh`/`bindSort` ausente (Plano 029 não landou) — pare.
- `pedido/<id>` no proxy não casa com o `numero` e não há id utilizável — degrade p/ snapshot e reporte.
- Verificação falha 2× após conserto.

## Maintenance notes

- A sub-aba "Criar pedido" é preenchida pelo Plano 031 (escrita na LI).
- Quando `loja.php`/`app-loja.js` forem apagados (follow-up do 028), garanta que nada
  mais aponta para `renderPedidos` do arquivo antigo.
- Revisor: confira que as colunas batem exatamente com a imagem da Loja Integrada
  (Nº · Data · Cliente · Situação · Envio · Pagamento · Total · Itens).
