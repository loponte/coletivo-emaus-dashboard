# Plan 021: Pedidos — tags coloridas (situação/envio/pagamento), bandeira + id da transação, itens completos no toque, chips de separação

> **Executor instructions**: Follow step by step. Run every verification command
> and confirm the expected result before the next step. On any "STOP condition",
> stop and report. When done, update the status row in `plans/README.md`.
>
> **Drift check (run first)**:
> `cd dashboard && git diff --stat 2a467ba..HEAD -- web/app-loja.js web/loja.php`
> Also confirm Plans 019 e 020 já landaram (campos novos no `loja.json` e helpers em
> `app-shared.js`). Se não, **STOP** — este plano depende deles.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: LOW (só render; dado e helpers já existem)
- **Depends on**: plans/019 (campos `cancelado`, `pagamento_codigo`, `pagamento_id`, `pagamento_pago`), plans/020 (`statusTag`, `coloredTag`, `attachTips`)
- **Category**: feature
- **Planned at**: commit `2a467ba`, 2026-06-30

## Why this matters

Na seção Pedidos, hoje: só motoboy tem tag (resto é texto cinza), a situação é uma pílula cinza
fixa, o pagamento é texto puro (sem bandeira nem id da transação), e a coluna de itens é **cortada**
(`max-w-[260px] truncate` + `title=` nativo que **não abre no celular**). O operador quer: **toda
linha com tag** em situação/envio/pagamento, ver a **bandeira** e o **id da transação**, e ver os
**itens completos** no hover/toque. E quer separar **pagos / faturados / cancelados / em separação**
(os cancelados agora existem no dado via Plano 019).

## Current state

`web/app-loja.js`. Excerpts de hoje:

`renderPedidos()` (linhas ~483–511) — a linha da tabela:
```javascript
  const rows = slice.map((p) => {
    const itens = (p.itens || []).map((i) => `${i.qtd}× ${esc(i.nome || i.sku || '—')}`).join(' · ');
    const motoboy = String(p.forma_envio || '').toLowerCase() === 'motoboy';
    return `<tr class="border-t border-line align-top">
      <td class="py-2 pr-4 text-white tnum">${p.numero ?? '—'}</td>
      <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(p.data)}</td>
      <td class="py-2 pr-4 text-white">${liLink(cliUrl(p.cliente_id), esc(p.cliente_nome || '—'))}<br><span class="text-[11px] text-slate-500">${esc(p.email || '')}</span></td>
      <td class="py-2 pr-4"><span class="text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap" style="background:${C.slate}22;color:${C.slate}">${esc(p.situacao || '—')}</span></td>
      <td class="py-2 pr-4 text-slate-300">${motoboy ? `<span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${C.amber}22;color:${C.amber}">${esc(p.forma_envio)}</span>` : esc(p.forma_envio || '—')}</td>
      <td class="py-2 pr-4 text-slate-400">${esc(p.forma_pagamento || '—')}</td>
      <td class="py-2 pr-4 text-white tnum whitespace-nowrap">${brl(p.total)}</td>
      <td class="py-2 text-[11px] text-slate-500 max-w-[260px] truncate" title="${itens}">${itens}</td></tr>`;
  }).join('');
  $('pedidos').innerHTML = `<table class="w-full text-sm min-w-[920px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Nº</th><th class="pb-2 pr-4 font-medium">Data</th>
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Situação</th>
      <th class="pb-2 pr-4 font-medium">Envio</th><th class="pb-2 pr-4 font-medium">Pagamento</th>
      <th class="pb-2 pr-4 font-medium">Total</th><th class="pb-2 font-medium">Itens</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
```

O `boot()` (linhas ~37–62) chama `bindPedidoControls()`, `renderStaticLoja()` etc. — é onde
você liga o `attachTips()`.

A seção Pedidos no `scaffold()` (linhas ~111–143) tem a barra de filtros; o bloco
`<div class="flex flex-wrap items-center gap-2">` (linhas ~130–139) com o botão "Limpar filtros"
é onde os **chips de separação** entram.

Helpers do Plano 020 já disponíveis (carregados via `app-shared.js`): `statusTag(situacao)`,
`coloredTag(text, color)`, `attachTips()`. Paleta `C`, `esc`, `dmy`, `brl` já existem.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-loja.js` | exit 0 |
| Dados ok (pré-req) | `python3 -c "import json;d=json.load(open('web/data/loja.json'));p=[x for x in d['pedidos'] if x.get('cancelado')];print('cancelados=',len(p));print('com pagamento_codigo=',len([x for x in d['pedidos'] if x.get('pagamento_codigo')]))"` | `cancelados>0` e `com pagamento_codigo>0` |
| Visual (logado) | deploy ou `php -S localhost:8099 -t web` | tabela com tags + itens no toque |

## Scope

**In scope**: `web/app-loja.js` (só a seção Pedidos: `renderPedidos`, `boot`, e o `scaffold` da
seção Pedidos).

**Out of scope**:
- A seção Clientes (Plano 022), Estoque (024/025), Produtos (026).
- `app-shared.js` — os helpers vêm prontos do Plano 020. Não os reescreva aqui.
- `pedidosFiltrados()` lógica base — você só **acrescenta** o filtro de grupo (chips), sem
  quebrar os filtros existentes.

## Git workflow

- Branch: `advisor/021-pedidos-tags-pagamento`
- Mensagem estilo repo: `loja/pedidos: tags coloridas + bandeira/id transação + itens no toque + chips`
- Sem push/PR sem ordem.

## Steps

### Step 1: Ícone da forma de pagamento (mapa por código)

Adicione perto do topo de `app-loja.js` (após os `const` de estado, ~linha 35), um mapa de
ícone lucide por `pagamento_codigo` (cobre pix/cartão/boleto/mercadopago; default genérico):

```javascript
// Ícone lucide por forma de pagamento (Plano 021). Código vem do collector (Plano 019).
const PAG_ICON = (cod) => {
  const c = String(cod || '').toLowerCase();
  if (/pix/.test(c)) return 'qr-code';
  if (/boleto/.test(c)) return 'barcode';
  if (/cart|credit|debit|visa|master|elo|amex/.test(c)) return 'credit-card';
  if (/mercado|pag|paypal|picpay|wallet/.test(c)) return 'wallet';
  return 'banknote';
};
```

**Verify**: `node --check web/app-loja.js` → exit 0.

### Step 2: Reescrever a linha da tabela em `renderPedidos`

Troque o `const rows = slice.map(...)` inteiro (o trecho do "Current state") por:

```javascript
  const rows = slice.map((p) => {
    const itensFull = (p.itens || []).map((i) => `${i.qtd}× ${i.nome || i.sku || '—'}`).join('\n');
    const itensShort = (p.itens || []).map((i) => `${i.qtd}× ${esc(i.nome || i.sku || '—')}`).join(' · ');
    const envioCol = String(p.forma_envio || '').toLowerCase() === 'motoboy' ? C.amber : C.blue;
    const pagIco = PAG_ICON(p.pagamento_codigo);
    // "pago" vem da SITUAÇÃO (a API da LI não tem booleano `pago` — confirmado no Plano 019;
    // `pagamento_pago` é sempre null). Situações pagas: "Pedido Pago", "Faturado".
    const pago = /pago|faturad/i.test(String(p.situacao || ''));
    const pagPagoDot = pago ? `<span class="inline-block w-1.5 h-1.5 rounded-full align-middle ml-1" style="background:${C.green}" title="pago"></span>` : '';
    const transId = p.pagamento_id ? `<div class="text-[10px] text-slate-500 tnum">id ${esc(p.pagamento_id)}</div>` : '';
    return `<tr class="border-t border-line align-top ${p.cancelado ? 'opacity-70' : ''}">
      <td class="py-2 pr-4 text-white tnum">${p.numero ?? '—'}</td>
      <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(p.data)}</td>
      <td class="py-2 pr-4 text-white">${liLink(cliUrl(p.cliente_id), esc(p.cliente_nome || '—'))}<br><span class="text-[11px] text-slate-500">${esc(p.email || '')}</span></td>
      <td class="py-2 pr-4">${statusTag(p.situacao)}</td>
      <td class="py-2 pr-4">${p.forma_envio ? coloredTag(p.forma_envio, envioCol) : coloredTag('—', C.slate)}</td>
      <td class="py-2 pr-4">
        <span class="inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap" style="background:${C.violet}22;color:${C.violet}">
          <i data-lucide="${pagIco}" class="w-3.5 h-3.5"></i>${esc(p.forma_pagamento || '—')}${pagPagoDot}</span>${transId}</td>
      <td class="py-2 pr-4 text-white tnum whitespace-nowrap">${brl(p.total)}</td>
      <td class="py-2 text-[11px] text-slate-400 max-w-[280px] truncate cursor-help" data-tip="${esc(itensFull)}">${itensShort}</td></tr>`;
  }).join('');
```

Notas:
- `data-tip` recebe a lista **completa** com `\n` (o tooltip do Plano 020 usa `white-space: pre-line`).
  Continua escapado por `esc()`.
- `statusTag(p.situacao)` colore por status (cancelado fica vermelho automaticamente).
- A linha do pedido cancelado ganha `opacity-70` (fica visível, mas atenuada).
- Mantém o `min-w-[920px]` e o cabeçalho da tabela como estão.

**Verify**: `node --check web/app-loja.js` → exit 0.

### Step 3: Re-renderizar os ícones lucide + ligar o tooltip após cada render

`renderPedidos` desenha `<i data-lucide>` novos a cada página. Garanta que os ícones aparecem:
no fim de `renderPedidos()` (após `renderPedidosPager(pages);`), adicione:

```javascript
  lucide.createIcons();
```

E no `boot()`, logo após `renderStaticLoja();` (ou após `renderWindow();`), ligue o tooltip uma vez:

```javascript
  attachTips();
```

(`attachTips()` usa delegação — só precisa ser chamado uma vez, pega linhas criadas depois.)

**Verify**: `node --check web/app-loja.js` → exit 0; `grep -n "attachTips()" web/app-loja.js` → 1 linha no boot.

### Step 4: Chips de separação (Pagos / Faturados / Em separação / Cancelados)

No `scaffold()`, dentro da seção Pedidos, **acima** da barra de filtros existente (antes do
`<div class="card rounded-2xl p-4 space-y-3">` da linha ~115), insira a barra de chips:

```html
      <div class="flex gap-1 flex-wrap" id="ped-grupos">
        <button data-grp="todos"      class="grp-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white">Todos</button>
        <button data-grp="pago"       class="grp-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Pagos</button>
        <button data-grp="faturado"   class="grp-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Faturados</button>
        <button data-grp="separa"     class="grp-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Em separação</button>
        <button data-grp="aguard"     class="grp-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Aguardando pgto</button>
        <button data-grp="cancel"     class="grp-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Cancelados</button>
      </div>
```

Adicione o estado e o filtro. Perto dos outros `let` de estado de Pedidos (linha ~34):
```javascript
let PED_GRUPO = 'todos';   // chip de separação (Plano 021); 'todos' = sem filtro de grupo
```

Em `pedidosFiltrados()`, **no início do `.filter`**, adicione o teste de grupo (regex sobre a
situação — casa com a lista da Loja Integrada):
```javascript
  return pedidosAll().filter((p) => {
    if (PED_GRUPO !== 'todos') {
      const s = String(p.situacao || '').toLowerCase();
      const re = { pago: /pago/, faturado: /faturad/, separa: /separa/, aguard: /aguard/, cancel: /cancel|devolv|chargeback/ }[PED_GRUPO];
      if (re && !re.test(s)) return false;
    }
    // ... (mantém todos os filtros existentes abaixo, sem mudança)
```

Ligue os chips no `bindPedidoControls()` (após o bloco que liga `PED_BIND`):
```javascript
  document.querySelectorAll('.grp-btn').forEach((b) => b.addEventListener('click', () => {
    PED_GRUPO = b.dataset.grp; PED_PAGE = 1;
    document.querySelectorAll('.grp-btn').forEach((x) => {
      const on = x.dataset.grp === PED_GRUPO;
      x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
    });
    renderPedidos();
  }));
```

**Verify**: `node --check web/app-loja.js` → exit 0.

### Step 5: O `<select>` de Situação já inclui os cancelados (confirme)

`fillPedidoSelects()` (linhas ~473–481) monta o select de Situação a partir dos valores distintos
de `pedidosAll()`. Como o Plano 019 incluiu cancelados, os status novos ("Cancelado", "Pgto em
análise", etc.) **aparecem automaticamente**. Nenhuma mudança de código — só confirme no Step 6.

**Verify** (visual): o `<select id="pf-situacao">` lista os status de cancelado/análise.

### Step 6: Validação visual logado

Sirva e abra a aba Pedidos (deploy ou `php -S`). Confira:
- Toda linha tem tag colorida em Situação, Envio e Pagamento.
- Pagamento mostra ícone + nome; pedidos com id de transação mostram `id …` embaixo.
- Passar o mouse (PC) ou tocar (celular) na coluna Itens abre o **texto completo** dos itens.
- O chip "Cancelados" filtra só cancelados; "Pagos"/"Faturados"/"Em separação" funcionam.

**Verify**: comportamento acima confirmado na tela.

## Test plan

- Sem framework. Gate automático: `node --check`. Validação funcional: Steps 4 e 6 (visual).
- Caso de regressão: os filtros antigos (número, data, e-mail, CEP, SKU, etc.) continuam
  funcionando junto com o chip de grupo (o chip é AND com os demais).

## Done criteria

- [ ] `cd dashboard && node --check web/app-loja.js` exit 0
- [ ] `renderPedidos` usa `statusTag`, `coloredTag` e `data-tip` (`grep -n "statusTag(p.situacao)\|data-tip=" web/app-loja.js` ≥ 2)
- [ ] `attachTips()` chamado uma vez no `boot` (`grep -c "attachTips()" web/app-loja.js` ≥ 1)
- [ ] Chips `#ped-grupos` presentes e filtrando (`grep -c "grp-btn" web/app-loja.js` ≥ 2)
- [ ] Visual logado: tags coloridas + bandeira/id + itens completos no toque (Step 6)
- [ ] Nenhum arquivo fora de `web/app-loja.js` modificado (`git status`)
- [ ] Linha de status no `plans/README.md` atualizada

## STOP conditions

Pare e reporte se:
- O `loja.json` não tiver `cancelado`/`pagamento_codigo` (Plano 019 não landou) — comando de
  pré-req no quadro de Comandos retorna 0.
- `statusTag`/`coloredTag`/`attachTips` não existirem em `app-shared.js` (Plano 020 não landou).
- Os ícones lucide não renderizarem mesmo com `lucide.createIcons()` — pode haver um nome de ícone
  inexistente; troque por `circle-dollar-sign` e reporte.

## Maintenance notes

- A cor do status vem de `statusColor()` (Plano 020), por palavra-chave. Status novo da LI sem
  palavra conhecida cai em cinza — para colorir, edite o regex no Plano 020, não aqui.
- Se a coluna Itens crescer muito, o `data-tip` continua mostrando tudo (o tooltip tem
  `max-width` e `pre-line`). Não volte ao `title=` nativo (cortava e não abria no celular).
- O id da transação e o "pago" dependem das chaves descobertas no spike do Plano 019. Se aqueles
  campos vierem vazios para muitos pedidos, é sinal de que a API não os expõe para aquele meio de
  pagamento — não é bug do front.
