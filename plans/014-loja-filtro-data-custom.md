# Plan 014: Loja — filtro de data custom (De/Até) recalculando KPIs e "o que mais sai" no intervalo

> **Executor instructions**: siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check**:
> `git diff --stat 58c0c3e..HEAD -- web/app-loja.js web/loja.php collector/loja_analyze.py`
> Divergência relevante vs. "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW (cálculo client-side sobre dados já no JSON)
- **Depends on**: **013** (usa `LOJA.pedidos[]` com data + itens/skus)
- **Category**: feature
- **Planned at**: commit `58c0c3e`, 2026-06-29

## Why this matters

Hoje a Loja só tem 3 janelas fixas (7/30/90d) pré-agregadas no back
(`LOJA.windows`). O operador precisa **escolher um intervalo de datas arbitrário**
porque os campeões de venda são **ocasionais**: "essas camisetas são da Copa; se
o Brasil perder e a gente repor, vamos ficar no prejuízo". Ele quer ver "o que
mais saiu **entre X e Y**" e os KPIs do período exato — não só 7/30/90.

Como o Plano 013 já manda os **pedidos crus com data e itens** para o front, dá
pra calcular KPIs e ranking de produtos **no cliente** para qualquer intervalo,
sem nova chamada de API.

## Current state

- `web/app-loja.js:25` — `LOJA_WINDOW='30d'`; `renderWindow()` (linha 166) lê
  `LOJA.windows[LOJA_WINDOW]` (pré-agregado) e alimenta `renderKPIs`,
  `renderMaisVendidos`, `renderActions`, `renderRanking`.
- Os botões de período (`.period-btn`, 7/30/90) vivem na casca da página
  (`loja.php`) e são ligados por `bindPeriods()` (app-loja.js:389).
- **Após o Plano 013**: `LOJA.pedidos[]` tem `{numero, data(ISO), total, skus,
  produtos, itens?...}`. (Se 013 não tiver mandado `itens` com qtd no pedido,
  ver STOP abaixo.)

> STOP condition: confirme que `LOJA.pedidos[0]` tem `data` e uma forma de saber
> **quantidade por produto** no pedido. O Plano 013 manda `skus`/`produtos` (nomes/
> skus), mas para "o que mais sai" você precisa de **qtd por produto**. Se não
> houver, ajuste o Plano 013 Step 3 para incluir
> `"itens":[{"nome","sku","qtd"}]` por pedido (o slim já tem `qtd` —
> loja_api.py:347). **Pare e corrija o 013 antes** se faltar qtd.

## What to change

Adicionar um seletor De/Até na seção "O que mais sai" que, quando preenchido,
**substitui** a janela 7/30/90 e recalcula KPIs + ranking client-side a partir de
`LOJA.pedidos`.

### Step 1 — UI do intervalo (loja.php)

Junto dos `.period-btn` (7/30/90) na casca da Loja, adicione dois
`<input type="date" id="loja-de">`/`#loja-ate` + botão "Aplicar" + "Limpar".
Visualmente: "ou intervalo: [De] [Até] (Aplicar)". Mantenha os presets — o custom
é um **modo adicional**.

### Step 2 — Cálculo client-side (app-loja.js)

```js
let LOJA_RANGE = null;   // {de:'YYYY-MM-DD', ate:'YYYY-MM-DD'} ou null

// Agrega KPIs + mais_vendidos a partir dos pedidos crus, no intervalo [de,ate].
function windowFromRange(de, ate) {
  const ped = (LOJA.pedidos || []).filter((p) => {
    const d = String(p.data || '').slice(0, 10);
    return d && d >= de && d <= ate;
  });
  const receita = ped.reduce((s, p) => s + (p.total || 0), 0);
  const pedidos = ped.length;
  const qtyByProd = {};   // nome -> {nome, sku, qty}
  ped.forEach((p) => (p.itens || []).forEach((it) => {
    const k = it.nome || it.sku || '—';
    (qtyByProd[k] ||= { nome: it.nome, sku: it.sku, qty: 0 }).qty += Number(it.qtd) || 0;
  }));
  const mais = Object.values(qtyByProd).sort((a, b) => b.qty - a.qty);
  return {
    overview: {
      pedidos, receita,
      ticket_medio: pedidos ? receita / pedidos : 0,
      recompra_pct: null,   // recompra precisa de histórico — fica '—' no custom
    },
    mais_vendidos: mais,
    ranking_receita: mais,   // sem preço por item no cru; ranking por qty (honesto)
  };
}
```

Em `renderWindow()`, no topo: se `LOJA_RANGE`, use
`const win = windowFromRange(LOJA_RANGE.de, LOJA_RANGE.ate)` em vez de
`LOJA.windows[LOJA_WINDOW]`, e marque os `.period-btn` todos como inativos.
Atualize o rótulo/legenda para "intervalo dd/mm a dd/mm".

### Step 3 — Ligações

- "Aplicar": valida `de<=ate`, seta `LOJA_RANGE`, chama `renderWindow()`.
- "Limpar" / clique num preset 7/30/90: `LOJA_RANGE=null` e volta ao modo janela.
- Diagnóstico/recomendações da IA (`renderDiagRecs`) **continuam por janela
  7/30/90** — a IA não roda client-side por intervalo arbitrário. No modo custom,
  ou esconda o seletor de janela do bloco de IA, ou deixe a IA fixa em 30d com um
  aviso "IA analisa 7/30/90d; o intervalo afeta só KPIs e ranking". **Não invente
  diagnóstico para o intervalo.**

## Verification (done criteria)

```bash
node --check web/app-loja.js && php -l web/loja.php
python3 -m http.server 8099 --directory web   # loja.php
```
No browser:
1. Escolha De/Até cobrindo o período das camisetas da Copa → KPIs (pedidos,
   receita, ticket) e o gráfico "o que mais sai" recalculam **só com pedidos
   daquele intervalo**.
2. Um intervalo vazio (sem pedidos) mostra zeros/"—" sem quebrar.
3. Clicar 30d volta ao modo janela normal.
4. Confira um total batendo na mão: filtre `LOJA.pedidos` no console por data e
   compare a soma de `total` com o KPI Receita.

**Done** = intervalo custom recalcula KPIs + "o que mais sai" corretamente; presets
seguem funcionando; IA não mente sobre o intervalo.

## Out of scope

- Recompra/ticket histórico por intervalo arbitrário (precisa de base anterior —
  fica '—').
- IA por intervalo arbitrário (custaria 1 chamada Claude por intervalo; rejeitado
  por ora — ver Plano 016 p/ baratear futuras chamadas).
- Organico/Anuncios por data → Plano 015.

## Maintenance note

Tudo client-side sobre `LOJA.pedidos` — cresce com o histórico (teto 4000 do
013). Se um dia o intervalo precisar de >4000 pedidos, aí sim avaliar um endpoint
de agregação server-side.
