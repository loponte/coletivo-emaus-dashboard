# Plan 029: Aba Clientes (principal da Gestão) — render ao vivo, recortes Top 20/Atacado/Inativos, ordenação por coluna

> **🔁 Reancoragem 2026-07-07 (v2 — contra o main `c9ee66b`, verificada ao vivo)** — Escrito contra
> `e4142c9`. Uma reancoragem v1 (contra `de7ae3e`) ficou **obsoleta**: falava em "052 Seções na
> sidebar", mas o **Plano 055 reverteu isso** — as abas da Gestão hoje são um **menu no header**
> (`buildGesMenu` → `#ges-menu`/`.ges-btn`, `app-gestao.js:130-142`). O que muda para você:
> - **Ponto de inserção:** substitua o placeholder do ramo `clientes` em `renderTab()`
>   (`app-gestao.js:148`: "Clientes — em breve (Plano 029)"). O dispatch por aba **não mudou**.
> - **Fonte de dados:** `LOJA.clientes` = **1156** clientes no snapshot (`api/data.php?f=loja`, já
>   carregado no `boot()`). O proxy `cliente/` **continua não liberado** (`loja_proxy.php:13` só tem
>   `produto/produto_estoque/produto_preco/pedido/marca/categoria`) → use o snapshot, como manda o
>   Step 1. Confirmado ao vivo (não tente liberar o proxy).
> - **Recorte "Atacado" (decisão do operador 07-07):** hoje só **2 de 1156** clientes têm
>   `atacado=true`. Causa-raiz confirmada: `collector/loja_analyze.py:217,239` define atacado =
>   "algum pedido via **motoboy**", e a loja migrou p/ SEDEX/PAC/Uber (só 2 pedidos motoboy restam).
>   **Decisão:** **mantenha** o recorte lendo `c.atacado` + **nota discreta** quando vier vazio/pouco;
>   a correção da ORIGEM é o **Plano 059** (collector). NÃO invente heurística no front. Referência:
>   Inativos=**309**, Top 20 por `total_gasto` desc.
> - **Helpers a portar** (não existem em app-gestao/app-shared): `cliUrl`/`liLink` (link pro painel LI;
>   `app-loja.js:22-23`; `LI_BASE='https://app.lojaintegrada.com.br/painel'`, só id numérico) e o
>   estado `CLI_FILTER/CLI_PER/CLI_PAGE` (`app-loja.js:29-31`). `esc/nf/brl/dmy/el/$` já vêm de
>   `app-shared.js`; `gesTag(txt,hex)` já existe em `app-gestao.js:26`.
> - **Estilo (padrão NOVO da Gestão, NÃO o da `loja.php` velha):** cards `rounded-2xl`, `gesTag` para
>   pílulas, tabela dentro de `overflow-x-auto` com `min-w-[…]`; consistência visual com Produtos/Tráfego.
> - **Helper de ordenação:** não existe no main (grep `sortRows/sortableTh/bindSort` = vazio) → crie
>   em `app-shared.js` como planejado; o **Plano 030 reusa**. Neste ciclo 029 e 030 vão **juntos**.

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- web/app-gestao.js web/app-loja.js web/api/loja_proxy.php web/app-shared.js`
> Confirme que o Plano 028 landou (abas `clientes`/`vendas` no `GES_TABS`). Em
> divergência com os excertos, trate como STOP.

## Status

- **Priority**: P1 (🔴/🟠 — reunião nº 5: "Clientes é a base de tudo")
- **Effort**: L
- **Risk**: MED (render de ~1.100+ clientes; introduz ordenação nova)
- **Depends on**: plans/028 (abas Clientes/Vendas), plans/020 (tags coloridas), plans/022 (dados de cliente com flags)
- **Category**: feature
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

A reunião classificou **Clientes** como "a base de tudo" (o que o bot de resgate vai
puxar depois). O operador definiu: **Clientes é a página principal da Gestão**, com os
recortes da reunião — **Top 20**, **Atacado** e **Inativos** — e **render em tempo real**
(não sobrecarregar com 1.000+ cadastros). Pediu também: **cabeçalho de coluna clicável**
para ordenar **crescente/decrescente** (ex. "Total gasto"). E há um **bug conhecido**: o
recorte de atacado ficou preso à forma "motoboy" (Plano 010/022) e deixou de fora pedidos
Sedex/atacado — a reunião mandou corrigir.

## Current state

**Aba Clientes hoje** (na `loja.php`, a ser portada) — `web/app-loja.js`:
- `clientesAll()` (`app-loja.js:349`): `LOJA.clientes || LOJA.clientes_inativos || []`.
- `clientesFiltrados()` (`app-loja.js:350-358`): filtro `CLI_FILTER` ∈
  `{todos, inativos, atacado, varejo}` (`atacado: (c)=>!!c.atacado`).
- `renderCustomers()` (`app-loja.js:360-384`): monta a tabela; colunas hoje:
  Cliente, Tipo, Situação, Sem comprar, Última compra, Pedidos, Total gasto. **thead
  estático, sem ordenação** (`app-loja.js:378-382`).
- Paginação `renderCustomersPager()` (`app-loja.js:386-404`); controles
  `bindCustomerControls()` (`app-loja.js:407-419`); export `exportClientesExcel()`
  (`app-loja.js:424`).
- Campos por cliente (do `loja.json`): `cliente_id, nome_completo, atacado, inativo,
  dias_sem_comprar, ultima_compra, total_pedidos, total_gasto`.

**Ordenação de coluna NÃO existe em lugar nenhum do front** (verificado: nenhum
`thead` tem `onclick`/`data-sort`). Este plano **cria o padrão** (helper compartilhado).

**Proxy ao vivo** — `web/api/loja_proxy.php:13`: whitelist
`['produto','produto_estoque','produto_preco','pedido','marca','categoria']`.
**Não inclui `cliente`.** Para render ao vivo de clientes é preciso liberar `cliente`
OU derivar a lista dos pedidos (ver Step 1 / STOP).

**Helpers compartilhados** — `web/app-shared.js`: `$`(:27), `el`(:28), `nf`(:29),
`brl`(:31), `esc`(:33), `dmy`(:39), `C` (paleta, :6-11). `coloredTag` veio no Plano 020.

**Shell da Gestão** (Plano 028): `renderTab()` (`app-gestao.js:126`) tem o stub
`clientes`; `LOJA` já é carregado no `boot()` (`app-gestao.js:102`).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js && node --check web/app-shared.js` | exit 0 |
| Sintaxe PHP | `php -l web/api/loja_proxy.php` | "No syntax errors" |
| Dados de cliente | `jq '.clientes[0]' web/data/loja.json` | objeto com os campos acima |
| Visual (logado) | `php -S localhost:8099 -t web` → `/gestao.php` → aba Clientes | tabela + recortes + colunas clicáveis |

## Scope

**In scope**:
- `web/app-shared.js` — adicionar o helper reusável `sortableHead()` + `applySort()`.
- `web/app-gestao.js` — implementar `renderClientes()` (porta de `renderCustomers`) com
  os recortes Top 20/Atacado/Inativos, ordenação e paginação, no ramo `clientes` do `renderTab()`.
- `web/api/loja_proxy.php` — liberar `cliente` na whitelist **se** o render ao vivo usar o proxy (Step 1).
- `plans/README.md` — status.

**Out of scope**:
- A aba Vendas (Plano 030) — mas o helper `sortableHead()` criado aqui será reusado lá.
- `app-loja.js`/`loja.php` — não editar; a Loja some com o follow-up do 028.
- Escrita de cliente na LI — leitura apenas.

## Git workflow

- Branch: `advisor/029-gestao-clientes`
- Commits `feat(gestao):`.
- Sem push/PR sem o operador.

## Steps

### Step 1: Decidir a fonte de dados de Clientes (ao vivo vs snapshot) — e liberar o proxy se preciso

O `loja.json` já traz `.clientes` (snapshot, atualizado no collect). A reunião pediu
"tempo real". **Regra deste plano** (pragmática, estilo do repo): renderizar do
**snapshot `LOJA.clientes`** por padrão (rápido, sem sobrecarregar) e usar o **proxy ao
vivo só para o detalhe** ao clicar num cliente (evolução). Se `LOJA.clientes` existir e
tiver > 0 itens, use-o e **pule** a liberação do proxy.

Só **se** `LOJA.clientes` estiver vazio/ausente, libere `cliente` no proxy
(`loja_proxy.php:13`, adicione `'cliente'` ao `$ALLOW`) e busque via
`api/loja_proxy.php?path=cliente/?limit=...`. Documente qual caminho usou.

**STOP** se `jq '.clientes | length' web/data/loja.json` retornar `0` **e** o endpoint
`cliente/` do proxy responder 401/403 — nesse caso reporte (a lista de clientes
depende do snapshot do collector, que segue funcionando).

**Verify**: `jq '.clientes | length' web/data/loja.json` → número > 0 (esperado ~1.100).

### Step 2: Helper de ordenação reusável em `app-shared.js`

Crie um padrão de cabeçalho clicável que qualquer tabela reusa (Clientes e, depois,
Vendas). Estado por-tabela (chave + direção), 1º clique = desc, 2º = asc, 3º limpa.

```javascript
// app-shared.js — ordenação de tabela reusável (Planos 029/030)
// state: { key: string|null, dir: 1|-1 }  (dir 1 = crescente, -1 = decrescente)
function sortRows(rows, state, accessors) {
  if (!state.key) return rows;
  const get = accessors[state.key] || ((r) => r[state.key]);
  return [...rows].sort((a, b) => {
    const va = get(a), vb = get(b);
    const na = typeof va === 'number', nb = typeof vb === 'number';
    const cmp = (na && nb) ? (va - vb)
      : String(va ?? '').localeCompare(String(vb ?? ''), 'pt-BR', { numeric: true });
    return cmp * state.dir;
  });
}
// th clicável: label + seta conforme o estado. onclick chama toggleSort + re-render.
function sortableTh(label, key, state) {
  const active = state.key === key;
  const arrow = active ? (state.dir === -1 ? ' ↓' : ' ↑') : '';
  return `<th class="pb-2 pr-4 font-medium cursor-pointer select-none hover:text-white" data-sort="${key}">${esc(label)}${arrow}</th>`;
}
function bindSort(container, state, onChange) {
  container.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (state.key !== k) { state.key = k; state.dir = -1; }        // 1º clique: decrescente
    else if (state.dir === -1) state.dir = 1;                       // 2º: crescente
    else { state.key = null; state.dir = -1; }                     // 3º: limpa
    onChange();
  }));
}
```

**Verify**: `node --check web/app-shared.js` → exit 0.

### Step 3: `renderClientes()` na Gestão com recortes + ordenação + paginação

No ramo `clientes` do `renderTab()` (`app-gestao.js:126`), substitua o stub por
`renderClientes()`. Porte a lógica de `renderCustomers`/`clientesFiltrados`/pager de
`app-loja.js`, adaptando:

- **Recortes** (botões, estado `CLI_FILTER`): `todos`, **`top20`**, `atacado`, `inativos`.
  - `top20`: ordena por `total_gasto` desc e pega os 20 primeiros.
  - `atacado`: `(c) => !!c.atacado` — ver Step 4 (fix motoboy).
  - `inativos`: `(c) => c.inativo`.
- **Colunas clicáveis** via `sortableTh(...)` no thead, com `accessors` numéricos para
  `dias_sem_comprar`, `total_pedidos`, `total_gasto` (o exemplo da reunião: **Total gasto**).
  Use um estado `let CLI_SORT = { key: null, dir: -1 };` e `sortRows(...)` antes de paginar.
- **Paginação**: reuse o padrão de `renderCustomersPager` (`app-loja.js:386`).
- **Tags**: reuse `coloredTag` (Plano 020) para Atacado/Varejo e ativo/inativo.
- **Contagem**: "· N no filtro" como em `app-loja.js:362`.

Ligue `bindSort($('ges-body'), CLI_SORT, renderClientes)` após montar a tabela.

**Verify**: logado, aba Clientes: os 4 recortes filtram; clicar em "Total gasto" ordena
desc→asc→limpa (seta muda); paginação funciona; contagem bate com `jq '.clientes|length'`.

### Step 4: Corrigir o recorte de Atacado (bug do "motoboy")

O bug: atacado estava colado à forma de envio "motoboy", excluindo Sedex/atacado. Use a
flag **`c.atacado`** dos dados (Plano 022 já a deriva do cadastro/pedidos), **não** a
forma de envio. Confirme que `atacado` no `loja.json` não é derivado só de "motoboy":

```
jq '[.clientes[] | select(.atacado==true)] | length' web/data/loja.json
```

**STOP** se esse número for suspeito (ex. 0 ou 1 num universo de 1.100 — sinal de que a
flag `atacado` ainda está presa ao motoboy no collector). Nesse caso, **não invente**
heurística no front: reporte que a origem da flag (`collector/loja_analyze.py`) precisa
de plano próprio, e mantenha o recorte lendo `c.atacado` (fica correto quando a flag for).

**Verify**: `jq '[.clientes[]|select(.atacado)]|length' web/data/loja.json` → > 1 e
plausível; o recorte "Atacado" na UI mostra esse conjunto.

## Test plan

- Sem suíte formal. Verificação visual + `node --check`.
- Casos a conferir: (a) Top 20 mostra exatamente 20 (ou menos se houver < 20 clientes);
  (b) ordenação por "Total gasto" desc põe o maior no topo; (c) recorte Atacado > 1 cliente.
- Adicione um bloco `assert` mínimo num `web/__sanity_sort.mjs` (opcional) exercitando
  `sortRows([{v:1},{v:3},{v:2}], {key:'v',dir:-1}, {})` → `[3,2,1]`.

## Done criteria

- [ ] `node --check web/app-gestao.js && node --check web/app-shared.js` exit 0
- [ ] Aba Clientes é a principal, com recortes Top 20/Atacado/Inativos/Todos
- [ ] Coluna "Total gasto" (e demais numéricas) ordenam desc↔asc ao clicar
- [ ] Recorte Atacado usa `c.atacado` e retorna > 1 cliente
- [ ] Paginação e contagem funcionam
- [ ] `git status` sem arquivos fora do escopo
- [ ] status atualizado em `plans/README.md`

## STOP conditions

- Drift nos excertos — pare.
- `LOJA.clientes` vazio **e** proxy `cliente/` recusa (401/403) — pare (Step 1).
- Flag `atacado` claramente presa ao motoboy no snapshot (Step 4) — pare e escale ao collector.
- Verificação falha 2× após conserto razoável.

## Maintenance notes

- O helper `sortRows/sortableTh/bindSort` é **compartilhado**: o Plano 030 (Vendas) reusa
  para ordenar pedidos. Não duplique — importe do `app-shared.js`.
- Quando o **render ao vivo** de clientes for além do snapshot (evolução), o Step 1 já
  deixa o proxy `cliente/` pronto; cuide da paginação server-side aí.
- Revisor: confirme que "Atacado" não voltou a depender de forma de envio.
- Follow-up (fora daqui): a origem da flag `atacado` no `collector/loja_analyze.py`.
