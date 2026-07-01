# Plan 020: Primitivas de UI compartilhadas — tags coloridas por status + tooltip que abre no toque (celular)

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in "STOP conditions" occurs, stop and report. When
> done, update the status row in `plans/README.md`.
>
> **Drift check (run first)**:
> `cd dashboard && git diff --stat 2a467ba..HEAD -- web/app-shared.js web/theme.css`
> If changed, compare the "Current state" excerpts to the live code; on mismatch, STOP.

## Status

- **Priority**: P1
- **Effort**: S/M
- **Risk**: LOW (só adiciona helpers; não muda render existente)
- **Depends on**: none
- **Category**: feature / dx
- **Planned at**: commit `2a467ba`, 2026-06-30

## Why this matters

O operador pediu **tag colorida para tudo** (situação, envio, pagamento, tipo de cliente) e
**"passar o mouse / clicar no celular nos itens, mostrar o texto todo"** — porque hoje a coluna
de itens dos Pedidos é cortada (`max-w-[260px] truncate` + `title=` nativo, que **não abre em
celular**). Em vez de cada seção reinventar isso, este plano cria **2 helpers reutilizáveis** em
`app-shared.js` que os Planos 021 (Pedidos) e 022 (Clientes) vão consumir:

1. `coloredTag()` / `statusColor()` — span de tag pílula + mapa de cor por status da Loja Integrada.
2. `attachTips()` — um tooltip único, que abre no **hover (PC)** e no **toque (celular)**, mostrando
   o texto completo de `data-tip`.

Sem este plano, 021 e 022 duplicariam o mesmo CSS/JS duas vezes.

## Current state

`web/app-shared.js` já tem a paleta `C` e o helper `esc()` (escape XSS). Excerpts:

```javascript
// linhas 6-11
const C = {
  blue: '#3b82f6', violet: '#8b5cf6', amber: '#f59e0b', pink: '#ec4899',
  green: '#10b981', red: '#ef4444', cyan: '#22d3ee', slate: '#94a3b8',
  grid: 'rgba(255,255,255,0.06)', text: '#cbd5e1',
  tooltipBg: '#0a0f1c', tooltipText: '#e2e8f0',
};
// linha 33
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
```

Hoje as tags são escritas inline em cada arquivo, ex. em `app-loja.js`:
```javascript
`<span class="text-[11px] px-2 py-0.5 rounded-full" style="background:${C.amber}22;color:${C.amber}">Atacado</span>`
```

`web/theme.css` é o CSS global (sem build; classes utilitárias do Tailwind via CDN + alguns
estilos próprios). É onde entra o CSS do tooltip.

Os 3 apps (`app-organico.js`, `app-anuncios.js`, `app-loja.js`) carregam `app-shared.js`
**antes** do seu próprio arquivo (confirmado nos `<script>` de cada `.php`), então qualquer
função adicionada aqui fica global para eles.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-shared.js` | exit 0, sem erro |
| Servir o front (visual) | `cd dashboard && php -S localhost:8099 -t web` | abre o painel logado* |

> *O `python3 -m http.server` **não executa PHP**. Para ver a página logada use `php -S` com o
> `painel-config.php` no lugar, **ou** valide visualmente direto em produção após deploy (como os
> planos anteriores fizeram: "falta validar logado"). O gate automático aqui é `node --check`.

## Scope

**In scope**:
- `web/app-shared.js` (adicionar `STATUS_COLOR`, `statusColor()`, `coloredTag()`, `attachTips()`)
- `web/theme.css` (adicionar a classe `.tip` do tooltip)

**Out of scope**:
- `web/app-loja.js`, `web/app-organico.js`, `web/app-anuncios.js` — quem consome são os Planos
  021/022/023. **Não** mude o render deles aqui.
- Qualquer dependência nova (sem libs de tooltip — é ~40 linhas de vanilla).

## Git workflow

- Branch: `advisor/020-shared-tags-tooltip`
- Mensagem estilo repo: `shared: tag por status + tooltip que abre no toque (celular)`
- Sem push/PR sem ordem.

## Steps

### Step 1: Mapa de cor por status + `coloredTag()` em `app-shared.js`

Adicione, logo após a definição de `esc` (linha ~34) em `web/app-shared.js`:

```javascript
// ---------- tags de status (Plano 020) ----------
// Mapa por PALAVRA-CHAVE (robusto à lista exata de situações da Loja Integrada).
// Verde = concluído/pago · Vermelho = cancelado/devolvido/chargeback ·
// Âmbar = aguardando/análise · Ciano = em separação/pronto · Azul = enviado/default.
function statusColor(s) {
  const t = String(s || '').toLowerCase();
  if (/cancel|devolv|chargeback|recusad|estornad/.test(t)) return C.red;
  if (/aguard|an[áa]lise|pendent|aberto/.test(t)) return C.amber;
  if (/pago|faturad|entregu|conclu|aprovad/.test(t)) return C.green;
  if (/separa|pronto|prepar|embal/.test(t)) return C.cyan;
  if (/enviad|transito|trânsito|postad|despach/.test(t)) return C.blue;
  return C.slate;
}
// span pílula de tag. `color` é um hex de C; texto é escapado.
function coloredTag(text, color) {
  const col = color || C.slate;
  return `<span class="text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap"
    style="background:${col}22;color:${col}">${esc(text)}</span>`;
}
// atalho: tag a partir de uma situação da Loja Integrada (cor automática).
function statusTag(s) { return s ? coloredTag(s, statusColor(s)) : coloredTag('—', C.slate); }
```

**Verify**: `cd dashboard && node --check web/app-shared.js` → exit 0.

### Step 2: Tooltip que abre no toque — `attachTips()` em `app-shared.js`

Adicione ao fim de `web/app-shared.js` (antes de nada que rode `boot`, mas o arquivo não tem
`boot` — é só helpers, então pode ser no fim):

```javascript
// ---------- tooltip mobile-friendly (Plano 020) ----------
// Elementos com [data-tip] mostram o texto completo: hover no PC, TOQUE no celular.
// Um único nó flutuante reaproveitado. Some ao tocar fora / rolar.
let _tipEl = null;
function _ensureTip() {
  if (_tipEl) return _tipEl;
  _tipEl = el('div', 'tip');
  _tipEl.setAttribute('role', 'tooltip');
  document.body.appendChild(_tipEl);
  return _tipEl;
}
function _showTip(target) {
  const txt = target.getAttribute('data-tip');
  if (!txt) return;
  const tip = _ensureTip();
  tip.textContent = txt;            // textContent = sem risco de XSS
  tip.style.display = 'block';
  const r = target.getBoundingClientRect();
  const top = r.bottom + window.scrollY + 6;
  let left = r.left + window.scrollX;
  // não deixa vazar pela direita da viewport
  const maxLeft = window.scrollX + document.documentElement.clientWidth - tip.offsetWidth - 8;
  if (left > maxLeft) left = Math.max(window.scrollX + 8, maxLeft);
  tip.style.top = top + 'px';
  tip.style.left = left + 'px';
}
function _hideTip() { if (_tipEl) _tipEl.style.display = 'none'; }
// Liga via DELEGAÇÃO no documento (uma vez). Funciona para elementos criados depois.
let _tipsBound = false;
function attachTips() {
  if (_tipsBound) return;
  _tipsBound = true;
  const closest = (e) => e.target.closest && e.target.closest('[data-tip]');
  document.addEventListener('mouseover', (e) => { const t = closest(e); if (t) _showTip(t); });
  document.addEventListener('mouseout', (e) => { if (closest(e)) _hideTip(); });
  // celular: toque alterna; tocar fora fecha
  document.addEventListener('click', (e) => {
    const t = closest(e);
    if (t) { (_tipEl && _tipEl.style.display === 'block' && _tipEl._for === t) ? _hideTip() : (_showTip(t), (_ensureTip()._for = t)); }
    else _hideTip();
  });
  window.addEventListener('scroll', _hideTip, { passive: true });
}
```

**Verify**: `cd dashboard && node --check web/app-shared.js` → exit 0.

### Step 3: CSS do tooltip em `theme.css`

Adicione ao fim de `web/theme.css`:

```css
/* Tooltip compartilhado (Plano 020) — texto completo no hover/toque */
.tip {
  position: absolute;
  display: none;
  z-index: 70;
  max-width: min(90vw, 360px);
  padding: 8px 10px;
  border-radius: 10px;
  background: #0a0f1c;
  color: #e2e8f0;
  border: 1px solid rgba(255, 255, 255, 0.10);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.45);
  font-size: 12px;
  line-height: 1.4;
  white-space: pre-line;     /* respeita quebras de linha no texto completo */
  pointer-events: none;
}
:root.light .tip { background: #ffffff; color: #0f172a; border-color: rgba(15, 23, 42, 0.12); }
```

**Verify**: o arquivo abre sem erro de sintaxe — `grep -c "\.tip" web/theme.css` retorna `≥ 1`.

### Step 4: Smoke-test isolado dos helpers (Node)

Crie um teste descartável e rode (não comite o arquivo):

```bash
cd dashboard && cat > /tmp/_t020.js <<'EOF'
const C = { red:'#ef4444', amber:'#f59e0b', green:'#10b981', cyan:'#22d3ee', blue:'#3b82f6', slate:'#94a3b8' };
const esc = (s) => String(s==null?'':s).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function statusColor(s){const t=String(s||'').toLowerCase();
  if(/cancel|devolv|chargeback|recusad|estornad/.test(t))return C.red;
  if(/aguard|an[áa]lise|pendent|aberto/.test(t))return C.amber;
  if(/pago|faturad|entregu|conclu|aprovad/.test(t))return C.green;
  if(/separa|pronto|prepar|embal/.test(t))return C.cyan;
  if(/enviad|transito|trânsito|postad|despach/.test(t))return C.blue;
  return C.slate;}
const a = (k,v)=>{ if(k!==v){console.log('FALHOU',k,v);process.exit(1);} };
a(statusColor('Cancelado'), C.red);
a(statusColor('Pgto em análise'), C.amber);
a(statusColor('Pago'), C.green);
a(statusColor('Em separação'), C.cyan);
a(statusColor('Pedido Enviado'), C.blue);
a(statusColor('Pronto para retirada'), C.cyan);
a(statusColor('Pgto em chargeback'), C.red);
console.log('OK statusColor');
EOF
node /tmp/_t020.js && rm /tmp/_t020.js
```

**Verify**: imprime `OK statusColor` (todas as cores de status batem).

## Test plan

- O Step 4 é o teste do mapa de cor (caso por caso, incluindo os status da imagem do operador:
  "Em separação", "Pgto em análise", "Pgto em chargeback", "Pronto para retirada").
- `attachTips()` e `coloredTag()` são validados visualmente ao consumir nos Planos 021/022
  (não há DOM no `node --check`). O gate automático é `node --check` + o smoke-test.

## Done criteria

ALL devem valer:

- [ ] `cd dashboard && node --check web/app-shared.js` exit 0
- [ ] `statusColor`, `coloredTag`, `statusTag`, `attachTips` existem em `app-shared.js`
      (`grep -n "function statusColor\|function coloredTag\|function attachTips" web/app-shared.js` → 3 linhas)
- [ ] `.tip` existe em `web/theme.css` (`grep -c "\.tip" web/theme.css` ≥ 1)
- [ ] Step 4 imprime `OK statusColor`
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] Linha de status no `plans/README.md` atualizada

## STOP conditions

Pare e reporte se:

- `node --check` falhar e o erro não for um typo óbvio que você consiga corrigir em 1 tentativa.
- Você descobrir que `app-shared.js` NÃO é carregado antes de `app-loja.js` em alguma página
  (quebraria o consumo nos planos seguintes) — confirme nos `<script>` dos `.php`.

## Maintenance notes

- Os Planos **021** (Pedidos), **022** (Clientes) consomem `statusTag()`, `coloredTag()` e
  `attachTips()`. Mantenha as assinaturas estáveis.
- O mapa `statusColor` é por palavra-chave de propósito: se a Loja Integrada introduzir um status
  novo que não casa com nenhum regex, ele cai em cinza (`C.slate`) — seguro. Para colorir um status
  novo, acrescente a palavra-chave ao regex certo.
- O tooltip usa `textContent` (não `innerHTML`) → imune a XSS mesmo com nome de cliente/produto
  vindo da API. Não troque para `innerHTML`.