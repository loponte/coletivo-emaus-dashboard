# Plan 025: Página "Gestão Loja" (abas) + aba Estoque — adicionar/remover com sincronização na Loja Integrada

> **Executor instructions**: Follow step by step. Run every verification command.
> This plan grava na Loja Integrada de produção — toda escrita passa por
> preview → confirma → grava. On any "STOP condition", stop and report. When
> done, update the status row in `plans/README.md`.
>
> **Drift check (run first)**:
> `cd dashboard && git diff --stat 2a467ba..HEAD -- web/api/loja_write.php web/api/loja_proxy.php web/inc/roles.php web/loja.php`
> Confirme que o **Plano 024 landou e o spike de escrita passou** (status DONE, não BLOCKED).
> Se 024 estiver BLOCKED (a LI não aceita escrita), **STOP** — esta aba não tem como gravar.

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: HIGH (grava estoque na loja de produção)
- **Depends on**: plans/024 (proxy + write endpoint + spike OK), plans/020 (tooltip/tags — opcional)
- **Category**: feature
- **Planned at**: commit `2a467ba`, 2026-06-30

## Why this matters

O operador quer "uma aba abaixo do Loja Integrada para controle de estoque, adicionar e remover,
isso muda também no estoque da Loja Integrada". Hoje o estoque é só leitura (snapshot). O Plano 024
criou a camada de API (proxy de leitura ao vivo + escrita dry-run→confirm). Este plano entrega a
**página + a aba Estoque** que usa essa camada: lista os produtos que importam, mostra o estoque ao
vivo, e deixa **ajustar a quantidade** com preview e confirmação antes de gravar na LI.

## Current state

- `web/loja.php` — shell completo e auto-contido (sidebar, topbar, drawer, `#content`,
  `nav_script($me)` + `<script src="app-shared.js">`). **Clone-o** para a página nova.
- `web/inc/roles.php` — RBAC. Hoje não tem o recurso `gestao`. Excerpt (linhas 15–33):
  ```php
  const ACCESS = [
    'organico' => ['admin', 'analitico'],
    ...
    'loja'     => ['admin', 'analitico', 'loja'],
    'studio'   => ['admin', 'analitico', 'loja'],
    'admin'    => ['admin'],
  ];
  const PAGE_META = [
    'organico' => ['index.php', 'Orgânico', 'gauge'],
    ...
    'loja'     => ['loja.php', 'Loja Integrada', 'shopping-bag'],
    'ficha'    => ['ficha.php', 'Ficha Técnica', 'clipboard-list'],
    'studio'   => ['studio.php', 'Studio', 'palette'],
    'admin'    => ['admin.php', 'Administração', 'shield'],
  ];
  ```
- `web/api/loja_proxy.php` (Plano 024) — `GET api/loja_proxy.php?path=produto_estoque/&produto=<id>`
  → `{ok, status, data:{objects:[{id, quantidade_disponivel, ...}]}}`.
- `web/api/loja_write.php` (Plano 024) — `POST {action:'set_estoque', estoque_id, quantidade, live}`.
  `live:0` → `{ok:true, live:false, preview}`; `live:1` → grava e retorna `{ok, status, data}`.
- `web/data/loja.json` — campo `estoque` = `{zerado:[], baixo:[], parado:[]}`, cada item
  `{nome, sku, estoque, produto_id}` — bom conjunto inicial (produtos que importam).
- Helpers globais (app-shared.js): `$`, `el`, `esc`, `nf`, `brl`, `C`, `buildTopNav`,
  `bindShellControls`, `applyTheme`, `setIdentity`, `loadIdentity`, `coloredTag` (Plano 020).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js` | exit 0 |
| Sintaxe PHP | `php -l web/gestao.php && php -l web/inc/roles.php` | `No syntax errors` |
| Visual (logado) | deploy ou `php -S localhost:8099 -t web` → `/gestao.php` | abas + estoque editável |

## Scope

**In scope** (criar): `web/gestao.php` (clone de loja.php), `web/app-gestao.js` (abas + aba Estoque).
**In scope** (editar): `web/inc/roles.php` (registrar o recurso/menu `gestao`).
**Out of scope**: aba Produtos e aba Criar produto (Plano 026 — mesmo arquivo, adiciona depois).
A página Loja (`loja.php`/`app-loja.js`) **não muda**.

## Git workflow

- Branch: `advisor/025-aba-estoque`
- Mensagem estilo repo: `gestao: página com abas + aba Estoque (ajuste com preview→grava na LI)`
- Sem push/PR sem ordem. Não comite `painel-config.php`.

## Steps

### Step 1: Registrar o recurso `gestao` em `roles.php`

Em `web/inc/roles.php`:
- Em `ACCESS`, adicione `'gestao' => ['admin', 'loja'],` (analítico **não** escreve).
- Em `PAGE_META`, insira **logo após `'loja'`** (para o menu aparecer abaixo de Loja Integrada):
  `'gestao' => ['gestao.php', 'Gestão Loja', 'boxes'],`

**Verify**: `php -l web/inc/roles.php` → ok; `php -r "require 'web/inc/roles.php'; var_dump(role_can('loja','gestao'), role_can('analitico','gestao'));"`
→ `bool(true)` e `bool(false)`.

### Step 2: Clonar o shell `loja.php` → `gestao.php`

Copie `web/loja.php` para `web/gestao.php` e ajuste:
- Linha 1: `$me = require_role("loja");` → `$me = require_role("gestao");`
- `<title>`: `Emaús · Gestão Loja`.
- Os 2 textos "Loja Integrada" do header/drawer → "Gestão Loja".
- O `<h1>Loja Integrada</h1>` → `Gestão Loja`.
- **Remova** os 2 blocos do seletor de período (`role="tablist" aria-label="Período"` —
  desktop linhas ~70–74 e mobile ~94–100 do original): a gestão não usa janela 7/30/90d.
- Última linha de script: `<script src="app-loja.js">` → `<script src="app-gestao.js">`.

**Verify**: `php -l web/gestao.php` → `No syntax errors`; `grep -c "app-gestao.js" web/gestao.php` = 1.

### Step 3: `app-gestao.js` — shell de abas + boot

Crie `web/app-gestao.js`:

```javascript
/* app-gestao.js — página Gestão Loja (abas: Estoque · Produtos · Criar produto).
   Escreve na Loja Integrada via api/loja_write.php (preview → confirma → grava). */

const GES_TABS = [
  ['estoque',  'Estoque',        'package'],
  ['produtos', 'Produtos',       'boxes'],          // Plano 026
  ['criar',    'Criar produto',  'plus-square'],    // Plano 026
];
let GES_TAB = 'estoque';
let LOJA = null;

async function boot() {
  buildTopNav('gestao');
  bindShellControls();
  applyTheme(currentTheme(), false);
  setIdentity({ name: 'Coletivo Emaús', sub: 'Gestão Loja' });
  loadIdentity();
  try { const r = await fetch('api/data.php?f=loja', { cache: 'no-store' }); if (r.ok) LOJA = await r.json(); } catch (_) {}
  scaffold();
  bindTabs();
  renderTab();
  if (typeof attachTips === 'function') attachTips();
  lucide.createIcons();
}

function scaffold() {
  $('content').innerHTML = `
    <div class="flex gap-1 flex-wrap" id="ges-tabs">
      ${GES_TABS.map(([k, label, ico]) => `<button data-tab="${k}" class="ges-btn cursor-pointer px-4 py-2 text-sm rounded-lg ${k === GES_TAB ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}"><i data-lucide="${ico}" class="w-4 h-4 inline -mt-0.5 mr-1"></i>${label}</button>`).join('')}
    </div>
    <div id="ges-body" class="mt-2"></div>`;
}

function bindTabs() {
  document.querySelectorAll('.ges-btn').forEach((b) => b.addEventListener('click', () => {
    GES_TAB = b.dataset.tab;
    document.querySelectorAll('.ges-btn').forEach((x) => {
      const on = x.dataset.tab === GES_TAB;
      x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on);
    });
    renderTab();
  }));
}

function renderTab() {
  if (GES_TAB === 'estoque') return renderEstoque();
  // 'produtos' e 'criar' chegam no Plano 026:
  $('ges-body').innerHTML = '<p class="text-sm text-slate-500">Em breve (Plano 026).</p>';
}

boot();
```

**Verify**: `node --check web/app-gestao.js` → exit 0.

### Step 4: Aba Estoque — lista + ajuste com preview→grava

Adicione a `app-gestao.js` (antes de `boot();`). O conjunto inicial vem de `LOJA.estoque`
(produtos que importam); a busca ao vivo encontra qualquer produto.

```javascript
// junta zerado+baixo+parado num working-set único (dedup por produto_id)
function estoqueWorkingSet() {
  const e = (LOJA && LOJA.estoque) || {};
  const seen = new Set(), out = [];
  [...(e.zerado || []), ...(e.baixo || []), ...(e.parado || [])].forEach((p) => {
    const id = String(p.produto_id || '');
    if (!id || seen.has(id)) return; seen.add(id);
    out.push({ produto_id: id, nome: p.nome, sku: p.sku, estoque: p.estoque });
  });
  return out;
}

function renderEstoque() {
  const rows = estoqueWorkingSet();
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <input id="es-busca" placeholder="buscar produto por nome…" class="flex-1 min-w-[200px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="es-buscar" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Buscar na loja</button>
      </div>
      <p class="text-[11px] text-slate-500">Estoque inicial vem do snapshot; clique <b>Ao vivo</b> para o valor atual. Salvar grava na Loja Integrada (com confirmação).</p>
    </div>
    <div class="card rounded-2xl p-5 mt-3 overflow-x-auto"><div id="es-list"></div></div>`;
  drawEstoque(rows);
  $('es-buscar').addEventListener('click', buscaEstoque);
  $('es-busca').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') buscaEstoque(); });
  lucide.createIcons();
}

function estoqueRow(p) {
  return `<tr class="border-t border-line" data-pid="${esc(p.produto_id)}">
    <td class="py-2 pr-4 text-white">${esc(p.nome || '—')}<div class="text-[11px] text-slate-500">${esc(p.sku || '')}</div></td>
    <td class="py-2 pr-4 text-slate-300 tnum es-cur">${p.estoque != null ? nf(p.estoque) : '—'}</td>
    <td class="py-2 pr-4"><button class="es-live cursor-pointer text-[11px] px-2 py-1 rounded bg-ink-700/60 text-slate-300 hover:text-white">Ao vivo</button></td>
    <td class="py-2 pr-4"><div class="inline-flex items-center gap-1">
      <button class="es-dec cursor-pointer w-7 h-7 rounded bg-ink-700/60 text-white">−</button>
      <input class="es-qtd w-16 text-center bg-ink-700/60 border border-line rounded px-1 py-1 text-sm text-white" type="number" min="0" value="${p.estoque != null ? p.estoque : 0}">
      <button class="es-inc cursor-pointer w-7 h-7 rounded bg-ink-700/60 text-white">+</button></div></td>
    <td class="py-2"><button class="es-save cursor-pointer text-[11px] px-3 py-1.5 rounded-lg bg-brand-green/15 text-brand-green hover:bg-brand-green/25">Salvar</button></td></tr>`;
}

function drawEstoque(rows) {
  const list = $('es-list');
  if (!rows.length) { list.innerHTML = '<p class="text-sm text-slate-500">Nenhum produto. Use a busca acima.</p>'; return; }
  list.innerHTML = `<table class="w-full text-sm min-w-[640px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Produto</th><th class="pb-2 pr-4 font-medium">Estoque</th>
      <th class="pb-2 pr-4 font-medium"> </th><th class="pb-2 pr-4 font-medium">Nova qtd</th>
      <th class="pb-2 font-medium"> </th></tr></thead><tbody>${rows.map(estoqueRow).join('')}</tbody></table>`;
  list.querySelectorAll('tr[data-pid]').forEach(bindEstoqueRow);
}

async function lojaProxy(path) {
  const r = await fetch('api/loja_proxy.php?path=' + encodeURIComponent(path), { cache: 'no-store' });
  return r.json();
}
// SPIKE 2026-06-30: produto_estoque é endereçado pelo id do PRODUTO
// (resource_uri = produto_estoque/<produto_id>); o filtro ?produto= é IGNORADO pela API.
// Por isso lê/grava direto por produto_estoque/<produto_id> — sem buscar um "estoque_id".
async function estoqueAoVivo(pid) {
  const j = await lojaProxy('produto_estoque/' + pid);
  const o = (j && j.data) || null;
  return (o && o.quantidade != null)
    ? { qtd: (o.quantidade_disponivel != null ? o.quantidade_disponivel : o.quantidade) } : null;
}

function bindEstoqueRow(tr) {
  const pid = tr.dataset.pid;
  const qInput = tr.querySelector('.es-qtd');
  tr.querySelector('.es-inc').addEventListener('click', () => { qInput.value = (parseInt(qInput.value, 10) || 0) + 1; });
  tr.querySelector('.es-dec').addEventListener('click', () => { qInput.value = Math.max(0, (parseInt(qInput.value, 10) || 0) - 1); });
  tr.querySelector('.es-live').addEventListener('click', async () => {
    const info = await estoqueAoVivo(pid);
    if (info) { tr.querySelector('.es-cur').textContent = nf(info.qtd); qInput.value = info.qtd; }
    else tr.querySelector('.es-cur').textContent = 'n/d';
  });
  tr.querySelector('.es-save').addEventListener('click', () => salvarEstoque(tr, pid));
}

// preview → confirma → grava (estoque endereçado pelo produto_id; set_estoque recebe produto_id)
async function salvarEstoque(tr, pid) {
  const qtd = parseInt(tr.querySelector('.es-qtd').value, 10);
  if (!(qtd >= 0)) { alert('Quantidade inválida.'); return; }
  // 1) dry-run
  const prev = await postWrite({ action: 'set_estoque', produto_id: pid, quantidade: qtd, live: 0 });
  if (!prev || !prev.ok) { alert('Falha no preview: ' + (prev && prev.error || '—')); return; }
  if (!confirm(`Gravar estoque = ${qtd} desse produto na Loja Integrada?`)) return;
  // 2) live
  const res = await postWrite({ action: 'set_estoque', produto_id: pid, quantidade: qtd, live: 1 });
  if (res && res.ok) { tr.querySelector('.es-cur').textContent = nf(qtd); flashRow(tr, true); }
  else { flashRow(tr, false); alert('Não gravou: HTTP ' + (res && res.status || '?')); }
}

function postWrite(body) {
  return fetch('api/loja_write.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => r.json()).catch(() => null);
}
function flashRow(tr, ok) {
  tr.style.transition = 'background .4s'; tr.style.background = ok ? 'rgba(16,185,129,.18)' : 'rgba(239,68,68,.18)';
  setTimeout(() => { tr.style.background = ''; }, 1200);
}

async function buscaEstoque() {
  const q = ($('es-busca').value || '').trim();
  if (!q) { drawEstoque(estoqueWorkingSet()); return; }
  const j = await lojaProxy('produto/?nome__icontains=' + encodeURIComponent(q) + '&limit=30');
  const objs = (j && j.data && j.data.objects) || [];
  const rows = objs.map((o) => ({ produto_id: String(o.id), nome: o.nome, sku: o.sku, estoque: null }));
  drawEstoque(rows);
}
```

> Nota sobre a busca: `nome__icontains` é o filtro estilo Tastypie usado pela LI. Se o spike do
> Plano 024 ou um teste mostrar que a LI não aceita esse filtro, troque por `?nome=` exato e
> reporte. (Não é bloqueante para o ajuste de estoque, que é o coração da aba.)

**Verify**: `node --check web/app-gestao.js` → exit 0.

### Step 5: Validação logado (com cuidado — produção)

1. Abra `/gestao.php` como papel admin/loja → a aba Estoque lista os produtos do snapshot.
2. Numa linha, clique **Ao vivo** → o estoque atual é lido da LI (muda o valor "Estoque").
3. Ajuste a quantidade para o **mesmo valor atual** (no-op), clique **Salvar** → aparece o
   `confirm`; confirme → a linha pisca verde e o valor "Estoque" atualiza.
4. Cheque o `data/loja_audit.log`: há uma linha `set_estoque ... result:ok`.

**Verify**: o no-op gravou (pisca verde) e está no log. **NÃO** faça testes destrutivos em produtos
que vendem — use o produto-teste do Plano 024.

## Test plan

- Gates: `node --check`, `php -l`. Funcional: Step 5 (no-op num produto-teste).
- Segurança: como papel `analitico`, abrir `/gestao.php` deve dar 403 (não está em ACCESS['gestao']).

## Done criteria

- [ ] `node --check web/app-gestao.js` exit 0; `php -l web/gestao.php` ok
- [ ] `role_can('loja','gestao')` true e `role_can('analitico','gestao')` false
- [ ] Menu mostra "Gestão Loja" logo abaixo de "Loja Integrada" (admin/loja)
- [ ] Aba Estoque lista produtos, lê estoque ao vivo, e grava com preview→confirma
- [ ] Step 5: no-op gravado num produto-teste, registrado no `loja_audit.log`
- [ ] Só os arquivos do escopo modificados (`git status`); `painel-config.php` não comitado
- [ ] Linha de status no `plans/README.md` atualizada

## STOP conditions

Pare e reporte se:
- O Plano 024 estiver BLOCKED (escrita recusada pela LI) — a aba não tem como gravar.
- `estoqueAoVivo` não retornar `quantidade` para `produto_estoque/<produto_id>` (a LI pode expor
  estoque por variação, não por produto-pai) — reporte a forma real do objeto retornado pelo proxy.
- O PATCH retornar 2xx mas o valor **não** mudar ao reler (nome de campo errado no PATCH) —
  reporte; o ajuste fica no Plano 024 (ação `set_estoque`).

## Maintenance notes

- A aba relê o estoque ao vivo após gravar (não espera o snapshot 3×/dia) — é o "tempo real" que
  o operador pediu.
- O working-set inicial é o `estoque` do snapshot (produtos que importam). Para gerir um produto
  fora dele, usa-se a busca ao vivo. Carregar os 15k produtos de uma vez foi evitado de propósito.
- A aba Produtos e a aba Criar produto (Plano 026) reusam `postWrite`, `lojaProxy` e o shell de
  abas criado aqui.
