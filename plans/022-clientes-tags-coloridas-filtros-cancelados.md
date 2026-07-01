# Plan 022: Clientes — tags coloridas (ativo/inativo/varejo/atacado), incluir quem só cancelou, filtros por status

> **Executor instructions**: Follow step by step. Run every verification command
> and confirm the expected result before the next step. On any "STOP condition",
> stop and report. When done, update the status row in `plans/README.md`.
>
> **Drift check (run first)**:
> `cd dashboard && git diff --stat 2a467ba..HEAD -- web/app-loja.js`
> Confirme que Planos 019 e 020 landaram (campos `so_cancelou`/`pedidos_cancelados`/`situacoes`
> no `loja.json`, helpers em `app-shared.js`). Senão, **STOP**.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: LOW (render + filtro; dado já existe)
- **Depends on**: plans/019 (campos de cliente novos), plans/020 (`coloredTag`, `attachTips`)
- **Category**: feature
- **Planned at**: commit `2a467ba`, 2026-06-30

## Why this matters

O operador quer os clientes com **tag colorida** (inativo=vermelho, ativo=verde, varejo=laranja,
atacado=cor própria) e quer ver **todos os de atacado/motoboy mesmo os que só cancelaram pedido**,
para chamar depois com o bot de WhatsApp. Hoje: "ativo" é texto cinza (não tag), varejo é cinza e
atacado é âmbar (o operador quer varejo laranja e atacado em outra cor), e quem só cancelou **nem
aparece** (era filtrado no collector — corrigido no Plano 019). Faltam também filtros por status
("só tá aparecendo 2 pois precisam mostrar os filtros de cancelado, pgto em análise, etc.").

## Current state

`web/app-loja.js`. Excerpts de hoje:

`clientesFiltrados()` (linhas ~350–358):
```javascript
function clientesAll() { return LOJA.clientes || LOJA.clientes_inativos || []; }
function clientesFiltrados() {
  const f = {
    todos: () => true,
    inativos: (c) => c.inativo,
    atacado: (c) => !!c.atacado,
    varejo: (c) => !c.atacado,
  }[CLI_FILTER] || (() => true);
  return clientesAll().filter(f);
}
```

`renderCustomers()` — a linha da tabela (linhas ~367–376):
```javascript
  const rows = slice.map((c) => `<tr class="border-t border-line">
    <td class="py-2 pr-4 text-white">${liLink(cliUrl(c.cliente_id), esc(c.nome_completo || '—'))}</td>
    <td class="py-2 pr-4">${c.atacado
      ? `<span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${C.amber}22;color:${C.amber}">Atacado</span>`
      : `<span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${C.slate}22;color:${C.slate}">Varejo</span>`}</td>
    <td class="py-2 pr-4">${c.inativo ? `<span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${C.red}22;color:${C.red}">inativo</span>` : '<span class="text-slate-500 text-xs">ativo</span>'}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.dias_sem_comprar)} dias</td>
    <td class="py-2 pr-4 text-slate-400">${dmy(c.ultima_compra)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
    <td class="py-2 text-slate-300 tnum">${brl(c.total_gasto)}</td></tr>`).join('');
```

Os botões de filtro no `scaffold()` (linhas ~170–176):
```html
        <div class="flex gap-1 flex-wrap" id="cli-filters">
          <button data-cli="todos"    class="cli-btn ...">Todos</button>
          <button data-cli="varejo"   class="cli-btn ...">Varejo</button>
          <button data-cli="atacado"  class="cli-btn ...">Atacado (motoboy)</button>
          <button data-cli="inativos" class="cli-btn ...">Inativos</button>
        </div>
```

`bindCustomerControls()` (linhas ~407–420) liga os `.cli-btn` (botão ativo recebe `bg-brand-blue`).

Campos novos do Plano 019 em cada cliente: `pedidos_cancelados` (int), `situacoes` (array de
strings), `so_cancelou` (bool). Helpers do Plano 020: `coloredTag(text, color)`, `attachTips()`.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-loja.js` | exit 0 |
| Dados ok (pré-req) | `python3 -c "import json;d=json.load(open('web/data/loja.json'));c=d['clientes'];print('com campos novos=',all('situacoes' in x for x in c[:5]));print('so_cancelou=',len([x for x in c if x.get('so_cancelou')]))"` | `com campos novos=True` |
| Visual (logado) | deploy ou `php -S localhost:8099 -t web` | tags + filtros novos |

## Scope

**In scope**: `web/app-loja.js` (só a seção Clientes: `clientesFiltrados`, `renderCustomers`, o
`scaffold` dos filtros de cliente, `bindCustomerControls`, e opcionalmente `exportClientesExcel`).

**Out of scope**: seção Pedidos (Plano 021), Estoque/Produtos. `app-shared.js` (helpers prontos).

## Git workflow

- Branch: `advisor/022-clientes-tags-filtros`
- Mensagem estilo repo: `loja/clientes: tags coloridas + inclui quem só cancelou + filtros por status`
- Sem push/PR sem ordem.

## Steps

### Step 1: Cores de tipo de cliente (constante)

Perto do topo de `app-loja.js` (após os `let` de estado, ~linha 35), defina:

```javascript
// Cores das tags de cliente (Plano 022): varejo=laranja, atacado=violeta (cor própria).
const CLI_COL = { varejo: C.amber, atacado: C.violet, ativo: C.green, inativo: C.red };
```

**Verify**: `node --check web/app-loja.js` → exit 0.

### Step 2: Linha da tabela com tags coloridas + tag "cancelou"

Troque o `const rows = slice.map(...)` (trecho do Current state) por:

```javascript
  const rows = slice.map((c) => {
    const tipo = c.atacado ? coloredTag('Atacado', CLI_COL.atacado) : coloredTag('Varejo', CLI_COL.varejo);
    const situ = c.inativo ? coloredTag('inativo', CLI_COL.inativo) : coloredTag('ativo', CLI_COL.ativo);
    const canc = (c.pedidos_cancelados || c.so_cancelou)
      ? coloredTag(c.so_cancelou ? 'só cancelou' : `${c.pedidos_cancelados} cancel.`, C.red) : '';
    const nomeTip = (c.situacoes && c.situacoes.length) ? ` data-tip="situações: ${esc(c.situacoes.join(', '))}"` : '';
    return `<tr class="border-t border-line">
      <td class="py-2 pr-4 text-white"><span class="cursor-help"${nomeTip}>${liLink(cliUrl(c.cliente_id), esc(c.nome_completo || '—'))}</span></td>
      <td class="py-2 pr-4">${tipo}</td>
      <td class="py-2 pr-4">${situ} ${canc}</td>
      <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.dias_sem_comprar)} dias</td>
      <td class="py-2 pr-4 text-slate-400">${dmy(c.ultima_compra)}</td>
      <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
      <td class="py-2 text-slate-300 tnum">${brl(c.total_gasto)}</td></tr>`;
  }).join('');
```

(Mantém o cabeçalho `<thead>` da tabela como está — as colunas são as mesmas.)

**Verify**: `node --check web/app-loja.js` → exit 0.

### Step 3: Novos filtros (chips) — ativos, cancelou, pgto em análise

Troque o `clientesFiltrados()` por (acrescenta as novas chaves, mantém as antigas):

```javascript
function clientesFiltrados() {
  const temSit = (c, re) => (c.situacoes || []).some((s) => re.test(String(s).toLowerCase()));
  const f = {
    todos:    () => true,
    varejo:   (c) => !c.atacado,
    atacado:  (c) => !!c.atacado,
    ativos:   (c) => !c.inativo,
    inativos: (c) => c.inativo,
    cancelou: (c) => (c.pedidos_cancelados || 0) > 0 || c.so_cancelou,
    analise:  (c) => temSit(c, /aguard|an[áa]lise/),
  }[CLI_FILTER] || (() => true);
  return clientesAll().filter(f);
}
```

E no `scaffold()`, troque os 4 botões de `#cli-filters` por:

```html
        <div class="flex gap-1 flex-wrap" id="cli-filters">
          <button data-cli="todos"    class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white">Todos</button>
          <button data-cli="varejo"   class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Varejo</button>
          <button data-cli="atacado"  class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Atacado (motoboy)</button>
          <button data-cli="ativos"   class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Ativos</button>
          <button data-cli="inativos" class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Inativos</button>
          <button data-cli="cancelou" class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Cancelou</button>
          <button data-cli="analise"  class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Pgto em análise</button>
        </div>
```

`bindCustomerControls()` já itera `.cli-btn` genericamente — os novos botões funcionam sem mudança.

**Verify**: `node --check web/app-loja.js` → exit 0; `grep -c "data-cli=" web/app-loja.js` ≥ 7.

### Step 4: Ligar o tooltip e re-render de ícones

No `boot()`, se o Plano 021 ainda não landou, garanta `attachTips();` chamado uma vez (se 021 já
adicionou, não duplique — `attachTips` é idempotente, mas evite duas chamadas). Em
`renderCustomers()`, não há `<i data-lucide>` novo, então não precisa de `lucide.createIcons()`
aqui (as tags são só CSS).

**Verify**: `grep -c "attachTips()" web/app-loja.js` ≥ 1.

### Step 5: (opcional) Export Excel com cancelados + situações

Em `exportClientesExcel()` (linhas ~424–446), acrescente 2 colunas ao array `cols`:
```javascript
    ['Pedidos cancelados', (c) => (c.pedidos_cancelados ?? 0)],
    ['Situações', (c) => (c.situacoes || []).join(' / ')],
```
(coloque-as antes de `['Total gasto (R$)', ...]`). Útil para o bot importar a base.

**Verify**: `node --check web/app-loja.js` → exit 0.

### Step 6: Validação visual logado

Abra a aba Clientes. Confira:
- Tipo aparece como tag laranja (Varejo) ou violeta (Atacado).
- Situação aparece como tag verde (ativo) ou vermelha (inativo); quem cancelou tem tag vermelha extra.
- O filtro "Atacado (motoboy)" agora lista também quem **só cancelou** (cliente com `só cancelou`).
- Os filtros "Cancelou" e "Pgto em análise" funcionam.
- Passar o mouse/tocar no nome mostra as situações do cliente.

**Verify**: comportamento acima na tela.

## Test plan

- Gate automático: `node --check`. Funcional: Steps 3 e 6.
- Regressão: paginação e export continuam funcionando; `total_gasto` dos clientes que só
  cancelaram é `0` (não inflado — garantido pelo Plano 019).

## Done criteria

- [ ] `cd dashboard && node --check web/app-loja.js` exit 0
- [ ] `renderCustomers` usa `coloredTag` para tipo e situação (`grep -c "coloredTag(" web/app-loja.js` ≥ 4)
- [ ] 7 filtros de cliente presentes (`grep -c "data-cli=" web/app-loja.js` ≥ 7)
- [ ] Filtro "Atacado" mostra clientes com `so_cancelou:true` (Step 6)
- [ ] Visual logado confirmado (Step 6)
- [ ] Nenhum arquivo fora de `web/app-loja.js` modificado (`git status`)
- [ ] Linha de status no `plans/README.md` atualizada

## STOP conditions

Pare e reporte se:
- O `loja.json` não tiver `situacoes`/`so_cancelou` nos clientes (Plano 019 não landou).
- `coloredTag`/`attachTips` não existirem (Plano 020 não landou).
- O filtro "Atacado" continuar mostrando poucos clientes mesmo após 019 — pode indicar que a
  flag `atacado` no collector ainda exclui cancelados; reporte (é bug do 019, não deste plano).

## Maintenance notes

- As cores de tipo de cliente vivem em `CLI_COL` (este arquivo). Mudar a cor do atacado = 1 linha.
- Os filtros "cancelou"/"analise" leem `situacoes` (array) e `pedidos_cancelados`/`so_cancelou`.
  Se o Plano 019 renomear esses campos, atualize `clientesFiltrados`.
- Quando o bot de WhatsApp entrar, a base de "atacado que cancelou" sai de `clientesFiltrados`
  com `CLI_FILTER='cancelou'` + `atacado` — o export do Step 5 já entrega isso em CSV.
