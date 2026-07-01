# Plan 026: Abas Produtos (ativo/inativo + toggle + filtros) e Criar produto — sincronizando com a Loja Integrada

> **Executor instructions**: Follow step by step. Run every verification command.
> Grava na Loja Integrada de produção (toggle e criação) — sempre preview →
> confirma → grava. On any "STOP condition", stop and report. When done, update
> the status row in `plans/README.md`.
>
> **Drift check (run first)**:
> `cd dashboard && git diff --stat 2a467ba..HEAD -- web/app-gestao.js web/api/loja_write.php web/api/loja_proxy.php`
> Confirme que os Planos 024 (proxy/write, spike OK) e 025 (página Gestão Loja + shell de abas)
> landaram. Senão, **STOP**.

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: HIGH (alterna ativo/inativo e cria produto na loja de produção)
- **Depends on**: plans/024 (proxy + write + spike OK), plans/025 (página + abas + `postWrite`/`lojaProxy`)
- **Category**: feature
- **Planned at**: commit `2a467ba`, 2026-06-30

## Why this matters

O operador quer, na gestão da loja: "uma aba que só mostra os produtos ativos e inativos e nela dá
para alterar para inativo/ativo, além de ter os filtros; e em outra aba, criar produto e atualizar
na Loja Integrada (e se criar lá, atualizar nosso painel)". O Plano 025 criou a página com o shell
de abas (Estoque/Produtos/Criar) e os helpers `postWrite`/`lojaProxy`. Este plano preenche as duas
abas que faltam, reusando a camada de escrita do Plano 024 (ações `set_ativo` e `create_produto`).

## Current state

- `web/app-gestao.js` (Plano 025) — tem `GES_TABS` com `produtos` e `criar` já listadas, o
  `renderTab()` com stub "Em breve (Plano 026)", e os helpers prontos:
  ```javascript
  function renderTab() {
    if (GES_TAB === 'estoque') return renderEstoque();
    // 'produtos' e 'criar' chegam no Plano 026:
    $('ges-body').innerHTML = '<p class="text-sm text-slate-500">Em breve (Plano 026).</p>';
  }
  async function lojaProxy(path) { /* GET api/loja_proxy.php?path=... → {ok,status,data} */ }
  function postWrite(body) { /* POST api/loja_write.php → json */ }
  function flashRow(tr, ok) { /* pisca verde/vermelho */ }
  ```
- `web/api/loja_write.php` (Plano 024) — ações `set_ativo` (`{produto_id, ativo, live}`) e
  `create_produto` (`{nome, sku?, ativo, live}`), dry-run por padrão.
- `web/api/loja_proxy.php` (Plano 024) — `GET ?path=produto/?ativo=true&limit=...` lê produtos ao vivo.
- Helpers globais: `$`, `el`, `esc`, `nf`, `brl`, `C`, `coloredTag` (Plano 020), `lucide`.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js` | exit 0 |
| Visual (logado) | deploy ou `php -S localhost:8099 -t web` → `/gestao.php` | abas Produtos e Criar |

## Scope

**In scope** (editar): `web/app-gestao.js` (substituir o stub do `renderTab` + adicionar
`renderProdutos` e `renderCriar`).
**Out of scope**: `loja_write.php`/`loja_proxy.php` (já têm as ações — não mude). A aba Estoque
(Plano 025). O collector.

## Git workflow

- Branch: `advisor/026-aba-produtos-criar`
- Mensagem estilo repo: `gestao: abas Produtos (toggle ativo) e Criar produto (preview→grava na LI)`
- Sem push/PR sem ordem.

## Steps

### Step 1: Rotear as abas Produtos e Criar

Em `web/app-gestao.js`, troque o `renderTab()` por:

```javascript
function renderTab() {
  if (GES_TAB === 'estoque') return renderEstoque();
  if (GES_TAB === 'produtos') return renderProdutos();
  if (GES_TAB === 'criar') return renderCriar();
}
```

**Verify**: `node --check web/app-gestao.js` → exit 0.

### Step 2: Aba Produtos — lista ao vivo + filtros + toggle ativo/inativo

Adicione (antes de `boot();`):

```javascript
let PROD_FILTRO = 'todos';   // todos | ativos | inativos
let PROD_BUSCA = '';

function renderProdutos() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-4 space-y-3">
      <div class="flex flex-wrap gap-2 items-center">
        <div class="flex gap-1" id="prod-filtros">
          <button data-f="todos"    class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white">Todos</button>
          <button data-f="ativos"   class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Ativos</button>
          <button data-f="inativos" class="pf-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Inativos</button>
        </div>
        <input id="prod-busca" placeholder="buscar por nome…" class="flex-1 min-w-[180px] bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue">
        <button id="prod-recarregar" class="cursor-pointer px-3 py-2 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Recarregar da loja</button>
      </div>
      <p class="text-[11px] text-slate-500">Lido ao vivo da Loja Integrada. Alternar ativo/inativo grava na loja (com confirmação).</p>
    </div>
    <div class="card rounded-2xl p-5 mt-3 overflow-x-auto"><div id="prod-list"><p class="text-sm text-slate-500">Carregando…</p></div></div>`;
  document.querySelectorAll('.pf-btn').forEach((b) => b.addEventListener('click', () => {
    PROD_FILTRO = b.dataset.f;
    document.querySelectorAll('.pf-btn').forEach((x) => { const on = x.dataset.f === PROD_FILTRO; x.classList.toggle('bg-brand-blue', on); x.classList.toggle('text-white', on); x.classList.toggle('text-slate-400', !on); });
    carregarProdutos();
  }));
  $('prod-recarregar').addEventListener('click', carregarProdutos);
  $('prod-busca').addEventListener('keydown', (e) => { if (e.key === 'Enter') { PROD_BUSCA = $('prod-busca').value.trim(); carregarProdutos(); } });
  carregarProdutos();
}

async function carregarProdutos() {
  const list = $('prod-list'); list.innerHTML = '<p class="text-sm text-slate-500">Carregando…</p>';
  let path = 'produto/?limit=60';
  if (PROD_FILTRO === 'ativos') path += '&ativo=true';
  if (PROD_FILTRO === 'inativos') path += '&ativo=false';
  if (PROD_BUSCA) path += '&nome__icontains=' + encodeURIComponent(PROD_BUSCA);
  const j = await lojaProxy(path);
  const objs = (j && j.data && j.data.objects) || [];
  if (!objs.length) { list.innerHTML = '<p class="text-sm text-slate-500">Nenhum produto no filtro.</p>'; return; }
  list.innerHTML = `<table class="w-full text-sm min-w-[560px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Produto</th><th class="pb-2 pr-4 font-medium">Status</th>
      <th class="pb-2 font-medium">Ação</th></tr></thead>
    <tbody>${objs.map(produtoRow).join('')}</tbody></table>`;
  list.querySelectorAll('tr[data-pid]').forEach(bindProdutoRow);
}

function produtoRow(o) {
  const ativo = !!o.ativo;
  return `<tr class="border-t border-line" data-pid="${esc(String(o.id))}" data-ativo="${ativo ? 1 : 0}">
    <td class="py-2 pr-4 text-white">${esc(o.nome || '—')}<div class="text-[11px] text-slate-500">${esc(o.sku || '')}</div></td>
    <td class="py-2 pr-4 prod-status">${ativo ? coloredTag('ativo', C.green) : coloredTag('inativo', C.red)}</td>
    <td class="py-2"><button class="prod-toggle cursor-pointer text-[11px] px-3 py-1.5 rounded-lg ${ativo ? 'bg-brand-red/15 text-brand-red hover:bg-brand-red/25' : 'bg-brand-green/15 text-brand-green hover:bg-brand-green/25'}">${ativo ? 'Inativar' : 'Ativar'}</button></td></tr>`;
}

function bindProdutoRow(tr) {
  tr.querySelector('.prod-toggle').addEventListener('click', () => toggleProduto(tr));
}

async function toggleProduto(tr) {
  const pid = tr.dataset.pid;
  const novo = tr.dataset.ativo === '1' ? false : true;   // alterna
  const prev = await postWrite({ action: 'set_ativo', produto_id: pid, ativo: novo, live: 0 });
  if (!prev || !prev.ok) { alert('Falha no preview.'); return; }
  if (!confirm(`${novo ? 'ATIVAR' : 'INATIVAR'} esse produto na Loja Integrada?`)) return;
  const res = await postWrite({ action: 'set_ativo', produto_id: pid, ativo: novo, live: 1 });
  if (res && res.ok) {
    tr.dataset.ativo = novo ? '1' : '0';
    tr.querySelector('.prod-status').innerHTML = novo ? coloredTag('ativo', C.green) : coloredTag('inativo', C.red);
    const btn = tr.querySelector('.prod-toggle');
    btn.textContent = novo ? 'Inativar' : 'Ativar';
    btn.className = 'prod-toggle cursor-pointer text-[11px] px-3 py-1.5 rounded-lg ' + (novo ? 'bg-brand-red/15 text-brand-red hover:bg-brand-red/25' : 'bg-brand-green/15 text-brand-green hover:bg-brand-green/25');
    flashRow(tr, true);
  } else { flashRow(tr, false); alert('Não gravou: HTTP ' + (res && res.status || '?')); }
}
```

**Verify**: `node --check web/app-gestao.js` → exit 0.

### Step 3: Aba Criar produto — form com preview→grava

Adicione:

```javascript
function renderCriar() {
  $('ges-body').innerHTML = `
    <div class="card rounded-2xl p-5 max-w-lg space-y-4">
      <h3 class="font-medium text-white">Criar produto na Loja Integrada</h3>
      <label class="block"><span class="text-[11px] text-slate-400">Nome *</span>
        <input id="cr-nome" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue"></label>
      <label class="block"><span class="text-[11px] text-slate-400">SKU</span>
        <input id="cr-sku" class="mt-1 w-full bg-ink-700/60 border border-line rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-brand-blue"></label>
      <label class="inline-flex items-center gap-2 text-sm text-slate-300"><input id="cr-ativo" type="checkbox" class="accent-brand-blue"> Já criar como ativo</label>
      <div id="cr-result" class="hidden text-sm rounded-lg p-3"></div>
      <button id="cr-criar" class="cursor-pointer w-full px-3 py-2 rounded-lg bg-brand-green/15 text-brand-green hover:bg-brand-green/25 text-sm font-medium">Pré-visualizar e criar</button>
      <p class="text-[11px] text-slate-500">Cria o produto base. Preço e estoque são recursos separados na Loja Integrada — ajuste o estoque na aba Estoque e o preço no painel da LI.</p>
    </div>`;
  $('cr-criar').addEventListener('click', criarProduto);
}

async function criarProduto() {
  const nome = ($('cr-nome').value || '').trim();
  const sku = ($('cr-sku').value || '').trim();
  const ativo = $('cr-ativo').checked;
  const r = $('cr-result');
  if (!nome) { alert('Nome é obrigatório.'); return; }
  const body = { action: 'create_produto', nome, ativo, live: 0 };
  if (sku) body.sku = sku;
  const prev = await postWrite(body);
  if (!prev || !prev.ok) { r.className = 'text-sm rounded-lg p-3 bg-brand-red/15 text-brand-red'; r.classList.remove('hidden'); r.textContent = 'Falha no preview.'; return; }
  r.className = 'text-sm rounded-lg p-3 bg-ink-700/50 text-slate-300'; r.classList.remove('hidden');
  r.textContent = 'Vai criar: ' + JSON.stringify(prev.preview.body);
  if (!confirm(`Criar o produto "${nome}" na Loja Integrada?`)) return;
  const res = await postWrite({ ...body, live: 1 });
  if (res && res.ok) {
    r.className = 'text-sm rounded-lg p-3 bg-brand-green/15 text-brand-green';
    r.textContent = 'Criado na Loja Integrada ✓ (id ' + ((res.data && res.data.id) || '—') + '). Ele aparecerá na aba Produtos ao recarregar.';
    $('cr-nome').value = ''; $('cr-sku').value = '';
  } else { r.className = 'text-sm rounded-lg p-3 bg-brand-red/15 text-brand-red'; r.textContent = 'Não criou: HTTP ' + (res && res.status || '?'); }
}
```

**Verify**: `node --check web/app-gestao.js` → exit 0.

### Step 4: Validação logado (cuidado — produção)

1. `/gestao.php` → aba **Produtos**: lista ao vivo; filtros Ativos/Inativos funcionam; a busca acha
   por nome.
2. Num produto-teste (do Plano 024), clique **Inativar** → confirm → status vira tag vermelha; clique
   **Ativar** de volta → tag verde. Cheque `data/loja_audit.log` (`set_ativo`).
3. Aba **Criar**: preencha um nome de teste (ex.: "TESTE PAINEL — apagar"), pré-visualize, confirme →
   "Criado ✓". Confira na aba Produtos (Recarregar). **Apague esse produto-teste** depois pelo painel
   da LI.

**Verify**: toggle e criação refletem na LI e no `loja_audit.log`. **Não** inative produtos que vendem.

## Test plan

- Gate: `node --check`. Funcional: Step 4 num produto-teste.
- Regressão: a aba Estoque (Plano 025) continua funcionando (o `renderTab` agora roteia 3 abas).

## Done criteria

- [ ] `node --check web/app-gestao.js` exit 0
- [ ] Aba Produtos lista ao vivo + filtros ativos/inativos + busca
- [ ] Toggle ativo/inativo grava na LI com preview→confirma; tag atualiza na hora
- [ ] Aba Criar produto cria na LI com preview→confirma
- [ ] Step 4: toggle e criação registrados no `loja_audit.log`
- [ ] Só `web/app-gestao.js` modificado (`git status`)
- [ ] Linha de status no `plans/README.md` atualizada

## STOP conditions

Pare e reporte se:
- O Plano 024 estiver BLOCKED (escrita recusada) — as duas abas não têm como gravar.
- `create_produto` retornar 4xx por **campos obrigatórios faltando** (a LI pode exigir
  `categoria`, `marca`, `tipo`, peso, etc. para criar) — reporte os campos que a API cobrou; a
  criação de produto pode precisar de mais campos no `loja_write.php` (ação `create_produto`).
- O filtro `?ativo=true/false` ou `?nome__icontains=` for ignorado pela LI — reporte e troque pelo
  filtro que a API aceitar.

## Maintenance notes

- A criação cobre o **produto base**. Para um produto vendável completo, a LI normalmente exige
  preço (`produto_preco`) e estoque (`produto_estoque`) como recursos separados — fica como evolução
  (criar o produto, depois setar estoque pela aba Estoque e preço pelo painel). Documente se o
  operador quiser o fluxo completo.
- O "se criar lá, atualizar nosso painel" é coberto pelo **Recarregar da loja** (lê ao vivo) +
  o snapshot 3×/dia que persiste para os agregados.
- Toda escrita continua no `loja_audit.log` (trilha de auditoria do Plano 024).
