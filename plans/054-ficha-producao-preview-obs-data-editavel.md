# Plan 054: Ficha / aba Produção — (A) popup de preview da ficha ao clicar no título, (B) observação por etapa, (C) data da etapa editável

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte — não improvise. Ao terminar, atualize
> a linha deste plano em `plans/README.md`.
>
> **Drift check (rode PRIMEIRO)**:
> `git diff --stat de7ae3e..HEAD -- web/ficha.php web/app-ficha.js web/api/ficha.php`
> Se qualquer excerto de "Current state" abaixo não bater com o arquivo atual, **STOP** e reporte.
> Este plano assume que o Plano **053** já está no `main` (aba Produção, `processo`
> por etapa, `#modal-fichas`). Se `web/app-ficha.js` **não** tiver `prodCard()` /
> `toggleEtapa()` / `ETAPAS`, o 053 ainda não foi mergeado → **STOP** (peça o merge do 053 antes).

## Status

- **Priority**: P1 (pedido do operador 2026-07-07 — chão de fábrica: ver a ficha sem sair da aba, anotar por etapa, corrigir a data quando não deu pra ticar no dia)
- **Effort**: M
- **Risk**: LOW/MED (só front + 1 ação nova na API; **sem migração de banco** — `obs` e a data editável cabem no JSON `processo` que já existe)
- **Depends on**: **053** (precisa estar no `main`: aba Produção + `processo` por etapa). Área independente do lote Gestão/Tráfego.
- **Category**: feature
- **Planned at**: commit `de7ae3e`, 2026-07-07

## Why this matters

A aba Produção (Plano 053) lista as fichas com o trilho de 6 etapas ticável, mas:

1. **Não dá pra ver QUAL camiseta é sem sair da aba.** Hoje o card mostra só
   título/ref/entrega. Pra conferir arte, cores, grade e imagens, o operador tem
   que voltar pra aba Ficha e carregar a ficha no editor — perde o contexto da
   produção. **Pedido:** clicar no **nome da ficha** no card abre um **popup com a
   folha A4 renderizada** (frente/costas, cores, grade, nome, ref…), read-only,
   sem trocar de aba.
2. **Não dá pra anotar nada por etapa.** "Faltou linha no corte", "cliente pediu
   ajuste na estamparia" — não tem onde registrar. **Pedido:** um campo de
   **observação por etapa**.
3. **A data da etapa é fixa (dia do clique).** Quando marca uma etapa, grava
   `ts = agora`. Mas "às vezes não deu de clicar o início do processo no dia" — a
   pessoa ticou dias depois, e a data fica errada. **Pedido:** continua
   auto-preenchendo hoje, mas **clicar na data permite alterar**.

As três coisas vivem no mesmo lugar (o card da aba Produção) e mexem no mesmo
modelo de dados (`processo[etapa]`), por isso são um plano só.

## Modelo de dados (o que muda no JSON `processo`)

Hoje (Plano 053), por ficha, a coluna `processo` (SQLite, TEXT) guarda:

```json
{ "corte": { "done": true, "ts": "2026-07-06T13:22:04+00:00", "por": "tom@coletivoemaus.com" } }
```

Depois deste plano, cada etapa pode ganhar `obs`, e `ts` pode ter sido editado:

```json
{
  "corte":      { "done": true, "ts": "2026-07-02T12:00:00+00:00", "por": "tom@…", "obs": "faltou linha preta" },
  "estamparia": { "obs": "conferir fotolito antes" }
}
```

Regras (valem no backend E no front):
- `obs` é **independente** de `done` — pode existir numa etapa ainda não concluída
  (ex.: `estamparia` acima só tem `obs`, sem `done`).
- **Data (`ts`) só é editável em etapa concluída** (`done:true`). Datar uma etapa
  que não foi feita não faz sentido.
- **Desmarcar uma etapa preserva a `obs`** (só remove `done`/`ts`/`por`). Uma
  etapa que ficar **sem `done` e sem `obs`** some do JSON (chave removida).
- `status` (`aberta`/`concluida`) continua derivado só da contagem de `done` — obs
  e data editada **não** mudam `status`.

**Nenhuma coluna nova.** `db.php` **não é tocado** neste plano.

## Current state (excertos — confira no drift check)

### `web/api/ficha.php` — ação `processo` atual (linhas ~98-119)

```php
if ($action === 'processo') {
  $id    = (string)($b['id'] ?? '');
  $etapa = (string)($b['etapa'] ?? '');
  $done  = !empty($b['done']);
  if (!in_array($etapa, FICHA_ETAPAS, true)) json_out(['ok' => false, 'message' => 'Etapa inválida.'], 422);

  $st = db()->prepare('SELECT processo FROM fichas WHERE id=?'); $st->execute([$id]); $row = $st->fetch();
  if (!$row) json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);

  $p = json_decode($row['processo'] ?: '{}', true) ?: [];
  if ($done) $p[$etapa] = ['done' => true, 'ts' => gmdate('c'), 'por' => $me['email']];
  else unset($p[$etapa]);

  $doneCount = 0;
  foreach (FICHA_ETAPAS as $e) if (!empty($p[$e]['done'])) $doneCount++;
  $status = ($doneCount === count(FICHA_ETAPAS)) ? 'concluida' : 'aberta';

  db()->prepare("UPDATE fichas SET processo=?, status=?, updated_at=datetime('now') WHERE id=?")
      ->execute([json_encode($p, JSON_UNESCAPED_UNICODE), $status, $id]);
  audit('ficha_processo', $me['email'], "$id $etapa " . ($done ? 'ok' : 'off'));
  json_out(['ok' => true, 'processo' => $p, 'status' => $status]);
}

json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
```

- Constante no topo do arquivo (linha ~13):
  `const FICHA_ETAPAS = ['corte', 'estamparia', 'costura', 'arremate', 'estoque', 'entrega'];`
- Todo POST já passa por `csrf_check` (linha ~57) e por `role_can($me['role'], 'ficha')` (linha ~17). Helpers globais: `db()`, `json_out()`, `body_json()`, `audit()`, `current_user()`.

### `web/app-ficha.js` — `buildOverlay()` (linhas ~111-191)

Constrói o overlay VIVO por cima da placa A4, **dentro de `$('sheet')`**, com ids
globais `ov-<k>`, `ovx-<k>`, `ovsize-<c>`, `ovg-<r>-<c>`, `ovimg-<k>`,
`ovlogo-<k>`, `ovcor-<i>`, `ovcod-<i>`, `ov-prio`. Primeira linha:
`const sheet = $('sheet');`. A caixa de imagem recebe um placeholder `.ph` e um
`click` handler que dispara o `<input type=file>`. Constantes de geometria
(`VALUES`, `CHECKS`, `GRID`, `IMAGES`, `CORES`, `LOGOS`, `PRIO_BADGE`,
`SIZE_SETS`, `LOGO_SRC`, `px2`, `setBox`, `fmtDate`, `PRIO`, `ETAPAS`) são todas
de módulo (topo do arquivo) — **reutilizáveis**.

### `web/app-ficha.js` — `prodCard(f)` (linhas ~550-588)

```js
function prodCard(f) {
  const proc = f.processo || {};
  const doneCount = ETAPAS.filter(([k]) => proc[k]?.done).length;
  const concluida = f.status === 'concluida';
  const nextIdx = ETAPAS.findIndex(([k]) => !proc[k]?.done);
  const [prioLabel, prioColor] = PRIO[f.prioridade] || PRIO[3];

  const steps = ETAPAS.map(([k, label], i) => {
    const info = proc[k];
    const isDone = !!info?.done;
    const isNext = i === nextIdx && !isDone;
    const circleCls = isDone
      ? 'bg-emerald-500 border-emerald-500 text-white'
      : isNext
        ? 'border-brand-blue text-brand-blue animate-pulse ring-2 ring-brand-blue/40'
        : 'border-slate-600 text-slate-500 hover:border-slate-400';
    const icon = isDone ? '<i data-lucide="check" class="w-3.5 h-3.5"></i>' : String(i + 1);
    const who = isDone ? `<span class="text-[9px] text-slate-500 leading-tight text-center">${fmtWho(info.por)}${info.ts ? ' · ' + dmd(info.ts) : ''}</span>` : '';
    const line = i < ETAPAS.length - 1 ? `<div class="flex-1 h-0.5 mt-3.5 ${isDone ? 'bg-emerald-500/60' : 'bg-slate-700'}"></div>` : '';
    return `<div class="flex flex-col items-center gap-1 w-16 shrink-0">
        <button type="button" class="prod-node w-7 h-7 rounded-full border-2 flex items-center justify-center text-[10px] font-bold cursor-pointer ${circleCls}" data-id="${esc(f.id)}" data-etapa="${k}" title="${esc(label)}">${icon}</button>
        <span class="text-[9px] text-slate-400 text-center leading-tight">${esc(label)}</span>
        ${who}
      </div>${line}`;
  }).join('');

  return `<div class="card rounded-2xl p-4 space-y-3${concluida ? ' opacity-60' : ''}">
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <p class="font-display font-semibold text-white truncate">${esc(fichaTitle(f))}</p>
        <p class="text-[11px] text-slate-500 truncate">${f.ref ? esc(f.ref) + ' · ' : ''}${f.data_entrega ? 'entrega ' + dmy(f.data_entrega) : 'sem data de entrega'}</p>
      </div>
      <span class="text-[10px] px-2 py-0.5 rounded-full shrink-0" style="background:${concluida ? '#10b98122' : prioColor + '22'};color:${concluida ? '#10b981' : prioColor}">${concluida ? 'entregue ✓' : prioLabel}</span>
    </div>
    <div class="flex items-start overflow-x-auto pb-1">${steps}</div>
    <div class="h-1 rounded-full bg-slate-700/60 overflow-hidden"><div class="h-full bg-emerald-500" style="width:${Math.round(doneCount / ETAPAS.length * 100)}%"></div></div>
    <p class="text-[10px] text-slate-500">${doneCount}/${ETAPAS.length} etapas</p>
  </div>`;
}
```

### `web/app-ficha.js` — `renderProdList()` fim (linhas ~614-620) e `toggleEtapa()` (linhas ~629-651)

```js
  $('prod-list').innerHTML = list.length ? list.map(prodCard).join('') : '<p class="text-sm text-slate-500 text-center py-10">Nenhuma ficha encontrada.</p>';
  document.querySelectorAll('.prod-node').forEach((btn) => {
    btn.addEventListener('click', () => toggleEtapa(btn.dataset.id, btn.dataset.etapa));
  });
  lucide.createIcons();
  updateProdCount();
}
```

```js
async function toggleEtapa(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  const was = !!f.processo?.[etapa]?.done;
  const done = !was;
  const snap = JSON.parse(JSON.stringify(f.processo || {}));

  f.processo = f.processo || {};
  if (done) f.processo[etapa] = { done: true, ts: new Date().toISOString(), por: window.__USER?.email || '' };
  else delete f.processo[etapa];
  f.status = ETAPAS.every(([k]) => f.processo[k]?.done) ? 'concluida' : 'aberta';
  renderProdList();

  try {
    const d = await srv('POST', 'api/ficha.php', { action: 'processo', id, etapa, done });
    if (!d.ok) throw new Error(d.message || 'erro');
    f.processo = d.processo; f.status = d.status;
  } catch (_) {
    f.processo = snap;
    f.status = ETAPAS.every(([k]) => f.processo[k]?.done) ? 'concluida' : 'aberta';
    setStatus('Erro ao atualizar etapa.');
  }
  renderProdList();
}
```

- `getFichaData(id)` (linhas ~370-373) devolve **o payload completo** da ficha
  (SRV: `d.ficha.payload`). É o que o popup de preview vai pintar.
- `PROD_FICHAS` (array de metadados do `list`) já traz `processo` **decodificado**
  por ficha (`api/ficha.php:40`).
- Helpers globais (de `app-shared.js`): `$ = (id)=>getElementById`, `esc`, `dmy`
  (iso→dd/mm/yyyy), `dmd` (iso→dd/mm), `window.__USER.email`, `window.__CSRF`.

### `web/ficha.php` — modais existentes (padrão a copiar) e o card do preview

- `#modal-fichas` (linhas ~328-338): `fixed inset-0 z-50 hidden grid place-items-center px-4 no-print` + `#modal-fichas-bg` (`absolute inset-0 bg-black/55 backdrop-blur-sm`) + painel `lg-strong relative rounded-2xl … p-6`. Copie esse esqueleto para os modais novos.
- A folha A4 do editor (linhas ~292-296): `<div id="print-root"><div class="ficha-sheet" id="sheet"><img class="plate" src="assets/ficha_walk_2026v3_plate.png" …></div></div>`. As classes `.ficha-sheet`, `.plate`, `.ov`, `.ov-x`, `.ov-img`, `.ov-cor`, `.ov-logo` estão no `<style>` da página (linhas ~27-83) — o `#pk-sheet` do popup reusa as MESMAS classes.
- `<?php nav_script($me); ?>` (linha ~342) injeta `window.__CSRF`/`window.__USER`.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe PHP | `php -l web/api/ficha.php && php -l web/ficha.php` | sem erros |
| Sintaxe JS | `node --check web/app-ficha.js` | exit 0 |
| Servir local | `php -S localhost:8100 -t web` | sobe (use o `_devlogin.php` se existir p/ sessão) |
| Ver `processo` gravado | `sqlite3 <DB_PATH do .painel-config> "SELECT id, processo FROM fichas WHERE processo!='{}'"` | JSON com `obs`/`ts` após editar |

> O `DB_PATH` vem do `.painel-config.php` (ou `.painel-config.prod.php`). Não
> commite nada de `.painel-data/`.

## Scope

**In scope**:
- `web/api/ficha.php` — (1) ação `processo` preserva `obs` ao desmarcar; (2) **nova ação `etapa_meta`** (grava `obs` e/ou `ts` editado por etapa).
- `web/app-ficha.js` — (A) popup de preview (`buildOverlay` parametrizado + `paintSheet` read-only + `openPeek`); (B) botão de editar por etapa em `prodCard` + `#modal-etapa`; (C) data editável dentro do mesmo popover; wiring no `boot()`.
- `web/ficha.php` — 2 modais novos: `#modal-peek` (folha A4 read-only) e `#modal-etapa` (data + observação).
- `plans/README.md` — status.

**Out of scope** (NÃO faça — se achar que precisa, STOP e reporte):
- **Banco / `web/inc/db.php`** — nenhuma coluna nova; `obs` e data cabem no JSON `processo`.
- A ARTE da placa (`assets/ficha_walk_2026v3_plate.png`) — nenhuma mudança de imagem.
- O editor de ficha em si (aba Ficha), o fluxo salvar/PDF, prioridade, o `#modal-fichas`.
- Papéis/permissões (`inc/roles.php`) — a ficha continua `admin`/`analitico`.
- Notificações/automação por etapa, histórico/timeline, export de obs — futuro.
- O caminho localStorage (`SRV` falso): a Produção já exige servidor (Plano 053);
  o popup e as edições por etapa **também** exigem `SRV` — quando `!SRV`, não
  renderize os novos controles (a aba Produção já mostra o aviso de "precisa de sessão").

## Git workflow

- Branch: `advisor/054-ficha-producao-preview-obs-data`
- Commits por parte: `feat(ficha): preview da ficha no card de produção`,
  `feat(ficha): observação por etapa`, `feat(ficha): data da etapa editável`.
- Sem push/PR sem o operador.

## Steps

### Step 1 — API: preservar `obs` ao desmarcar + ação nova `etapa_meta`

Em `web/api/ficha.php`.

**1a.** Na ação `processo`, troque o bloco que marca/desmarca (as duas linhas
`if ($done) … else unset($p[$etapa]);`) por uma versão que **preserva `obs`**:

```php
  $p = json_decode($row['processo'] ?: '{}', true) ?: [];
  $prev = is_array($p[$etapa] ?? null) ? $p[$etapa] : [];
  if ($done) {
    // marca: data = hoje (editável depois via etapa_meta). Preserva a observação existente.
    $p[$etapa] = ['done' => true, 'ts' => gmdate('c'), 'por' => $me['email']];
    if (!empty($prev['obs'])) $p[$etapa]['obs'] = $prev['obs'];
  } else {
    // desmarca: some 'done'/'ts'/'por', mas mantém a observação (se houver).
    if (!empty($prev['obs'])) $p[$etapa] = ['obs' => $prev['obs']];
    else unset($p[$etapa]);
  }
```

O resto da ação `processo` (recálculo de `status`, UPDATE, `audit`, resposta) fica igual.

**1b.** ANTES da linha final `json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);`,
adicione a ação `etapa_meta`:

```php
if ($action === 'etapa_meta') {
  // Plano 054: grava observação e/ou corrige a data de uma etapa. Data só vale
  // para etapa já concluída (done). Observação vale para qualquer etapa.
  $id    = (string)($b['id'] ?? '');
  $etapa = (string)($b['etapa'] ?? '');
  if (!in_array($etapa, FICHA_ETAPAS, true)) json_out(['ok' => false, 'message' => 'Etapa inválida.'], 422);

  $st = db()->prepare('SELECT processo FROM fichas WHERE id=?'); $st->execute([$id]); $row = $st->fetch();
  if (!$row) json_out(['ok' => false, 'message' => 'Ficha não encontrada.'], 404);

  $p   = json_decode($row['processo'] ?: '{}', true) ?: [];
  $cur = is_array($p[$etapa] ?? null) ? $p[$etapa] : [];

  // data (opcional): 'YYYY-MM-DD'. Só aplica se a etapa está concluída.
  if (array_key_exists('data', $b)) {
    $data = trim((string)$b['data']);
    if ($data !== '') {
      if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $data, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1]))
        json_out(['ok' => false, 'message' => 'Data inválida.'], 422);
      if (empty($cur['done']))
        json_out(['ok' => false, 'message' => 'Só dá para datar uma etapa já concluída.'], 422);
      // meio-dia UTC evita "voltar um dia" por fuso ao exibir só a data.
      $cur['ts'] = $data . 'T12:00:00+00:00';
    }
  }

  // observação (opcional). Vazio limpa a observação.
  if (array_key_exists('texto', $b)) {
    $texto = trim((string)$b['texto']);
    if (mb_strlen($texto) > 500) json_out(['ok' => false, 'message' => 'Observação muito longa (máx. 500).'], 422);
    if ($texto === '') unset($cur['obs']);
    else $cur['obs'] = $texto;
  }

  // etapa sem 'done' e sem 'obs' → remove a chave; senão grava.
  if (empty($cur['done']) && empty($cur['obs'])) unset($p[$etapa]);
  else $p[$etapa] = $cur;

  $doneCount = 0;
  foreach (FICHA_ETAPAS as $e) if (!empty($p[$e]['done'])) $doneCount++;
  $status = ($doneCount === count(FICHA_ETAPAS)) ? 'concluida' : 'aberta';

  db()->prepare("UPDATE fichas SET processo=?, status=?, updated_at=datetime('now') WHERE id=?")
      ->execute([json_encode($p, JSON_UNESCAPED_UNICODE), $status, $id]);
  audit('ficha_etapa_meta', $me['email'], "$id $etapa");
  json_out(['ok' => true, 'processo' => $p, 'status' => $status]);
}
```

**Verify**: `php -l web/api/ficha.php` sem erro. Com sessão logada (cookie + `csrf`
da página):
- `etapa_meta` com `etapa` fora da whitelist → 422.
- `data` numa etapa **não** concluída → 422 ("Só dá para datar uma etapa já concluída").
- `data` inválida (`2026-13-40`) → 422.
- ticar `corte` (ação `processo`), depois `etapa_meta {texto:"faltou linha"}` →
  `processo.corte.obs` grava; **desmarcar** `corte` (ação `processo` done=false) →
  `processo.corte` fica `{"obs":"faltou linha"}` (sem `done`); `status` volta a `aberta`.
- `etapa_meta {texto:""}` numa etapa sem `done` → chave some do JSON.

### Step 2 — Front (A): popup de preview da ficha no card de Produção

Em `web/app-ficha.js`.

**2a. Parametrizar `buildOverlay()`** para poder construir também dentro do
`#pk-sheet` (do popup), com ids prefixados, e **sem** os handlers de edição.
Troque a assinatura e a primeira linha:

- De: `function buildOverlay() {` + `const sheet = $('sheet');`
- Para:

```js
function buildOverlay(sheet = $('sheet'), pfx = '', interactive = true) {
```

(apaga a linha `const sheet = $('sheet');`)

Depois, **prefixe TODOS os ids** dentro da função com `pfx` (busque cada
atribuição de `.id`):
- `d.id = 'ov-' + k;` → `d.id = pfx + 'ov-' + k;`
- `x.id = 'ovx-' + k;` → `x.id = pfx + 'ovx-' + k;`
- `d.id = 'ovsize-' + c;` → `d.id = pfx + 'ovsize-' + c;`
- `` d.id = `ovg-${r}-${c}`; `` → `` d.id = pfx + `ovg-${r}-${c}`; ``
- `d.id = 'ovimg-' + k;` → `d.id = pfx + 'ovimg-' + k;`
- `d.id = 'ovlogo-' + k;` → `d.id = pfx + 'ovlogo-' + k;`
- `c.id = 'ovcor-' + i;` → `c.id = pfx + 'ovcor-' + i;`
- `t.id = 'ovcod-' + i;` → `t.id = pfx + 'ovcod-' + i;`
- `prio.id = 'ov-prio';` → `prio.id = pfx + 'ov-prio';`

E no bloco das imagens (`for (const [k, b] of Object.entries(IMAGES))`), o
placeholder e o click só quando `interactive` (no preview, imagem vazia fica
branca, sem moldura "clique"):

```js
    setBox(d, b);
    if (interactive) {
      d.innerHTML = `<div class="ph"><i data-lucide="image-plus" style="width:5cqh;height:5cqh"></i><span>${k}</span></div>`;
      d.addEventListener('click', () => document.querySelector(`[data-img="${k}"]`).click());
    }
    sheet.appendChild(d);
```

O `boot()` chama `buildOverlay()` sem argumentos → comportamento do editor
**idêntico** (defaults `$('sheet')`, `''`, `true`). Confirme que `boot()` continua
chamando `buildOverlay();` sem args.

**2b. Pintor read-only `paintSheet(pfx, d)`** — pinta um payload salvo nos overlays
`#{pfx}…`, sem tocar em `STATE`. Reusa as constantes de geometria/fmt de módulo.
Adicione perto do fim do bloco "Produção" (antes de `// ===== nova ficha / reset =====`):

```js
// ---- preview read-only (Plano 054): pinta um payload salvo numa folha própria
// (#pk-sheet), sem mexer no STATE/editor. Reusa VALUES/CHECKS/GRID/… (módulo). ----
let PEEK_BUILT = false;
function buildPeekOverlay() {
  if (PEEK_BUILT) return;
  buildOverlay($('pk-sheet'), 'pk-', false);
  PEEK_BUILT = true;
}
function setPeekImage(pfx, key, dataUrl) {
  const ov = $(pfx + 'ovimg-' + key);
  if (ov) { ov.style.backgroundImage = dataUrl ? `url('${dataUrl}')` : ''; ov.classList.toggle('filled', !!dataUrl); }
}
function paintSheet(pfx, d) {
  d = d || {};
  const g = (id) => $(pfx + id);
  // logos (marca)
  const src = LOGO_SRC[d.brand] || LOGO_SRC.emaus;
  ['header', 'tagless'].forEach((k) => { const el = g('ovlogo-' + k); if (el) el.style.backgroundImage = `url('${src}')`; });
  // tamanhos (modelo)
  const sizes = SIZE_SETS[d.modelo] || SIZE_SETS.adulto;
  sizes.forEach((s, c) => { const el = g('ovsize-' + c); if (el) el.textContent = s; });
  // valores de texto
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const el = g('ov-' + k);
    if (el) el.textContent = (k === 'data' || k === 'data_entrega') ? fmtDate(v) : v;
  });
  // checks (X)
  Object.entries(d.checks || {}).forEach(([k, on]) => { const x = g('ovx-' + k); if (x) x.classList.toggle('on', !!on); });
  // grade + totais
  const grade = d.grade || [[], []];
  for (let r = 0; r < GRID.rows; r++) {
    let sum = 0, any = false;
    for (let c = 0; c < GRID.cols; c++) {
      const n = grade[r] ? grade[r][c] : null;
      if (n != null && n !== '') { sum += Number(n) || 0; any = true; }
      const cell = g(`ovg-${r}-${c}`); if (cell) cell.textContent = (n != null && n !== '') ? n : '';
    }
    const tot = g('ov-total' + (r + 1)); if (tot) tot.textContent = any ? String(sum) : '';
  }
  // cores (círculo + código)
  (d.cores || []).forEach((c, i) => {
    if (i > 4) return;
    const circ = g('ovcor-' + i);
    if (circ) { const has = !!c.hex; circ.style.background = has ? c.hex : '#fff'; circ.classList.toggle('empty', !has); }
    const cod = g('ovcod-' + i); if (cod) cod.textContent = c.codigo || '';
  });
  // imagens
  setPeekImage(pfx, 'frente', d.images && d.images.frente || null);
  setPeekImage(pfx, 'costas', d.images && d.images.costas || null);
  // selo de prioridade (≠ Normal)
  const pr = Number(d.prioridade) || 3;
  const ov = g('ov-prio');
  if (ov) ov.innerHTML = (pr === 1 || pr === 2)
    ? `<span style="color:${PRIO[pr][1]};margin-right:0.5cqw">●</span>PRIORIDADE: ${PRIO[pr][0].toUpperCase()}`
    : '';
}

// abre o popup com a folha A4 da ficha salva (read-only), sem sair da aba Produção.
async function openPeek(id) {
  const f = PROD_FICHAS.find((x) => x.id === id);
  $('modal-peek-title').textContent = f ? fichaTitle(f) : 'Ficha';
  $('modal-peek-meta').textContent = f
    ? [f.ref, f.data_entrega ? 'entrega ' + dmy(f.data_entrega) : ''].filter(Boolean).join(' · ')
    : '';
  $('modal-peek').classList.remove('hidden');           // remove ANTES de construir (container-type:size precisa de layout)
  const wrap = $('modal-peek-sheet-wrap'); if (wrap) wrap.classList.add('opacity-40');
  let payload = null;
  try { payload = await getFichaData(id); } catch (_) { /* deixa a folha vazia */ }
  buildPeekOverlay();
  paintSheet('pk-', payload || {});
  if (wrap) wrap.classList.remove('opacity-40');
  lucide.createIcons();
}
function closePeek() { $('modal-peek').classList.add('hidden'); }
```

**2c. Título do card clicável** — em `prodCard()`, troque a linha do título:

```js
        <p class="font-display font-semibold text-white truncate">${esc(fichaTitle(f))}</p>
```

por:

```js
        <button type="button" class="prod-peek block max-w-full truncate text-left font-display font-semibold text-white hover:text-brand-blue cursor-pointer" data-id="${esc(f.id)}" title="Ver a ficha">${esc(fichaTitle(f))}</button>
```

**2d. Wiring** — em `renderProdList()`, depois do bloco que liga `.prod-node`,
adicione o do `.prod-peek`:

```js
  document.querySelectorAll('.prod-peek').forEach((btn) => {
    btn.addEventListener('click', () => openPeek(btn.dataset.id));
  });
```

E no `boot()`, junto dos outros binds de modal (perto de `modal-fichas-close`):

```js
  $('modal-peek-close') && $('modal-peek-close').addEventListener('click', closePeek);
  $('modal-peek-bg')    && $('modal-peek-bg').addEventListener('click', closePeek);
```

**2e. HTML do `#modal-peek`** — em `web/ficha.php`, logo depois do bloco
`#modal-fichas` (após a linha `</div>` que fecha o `#modal-fichas`, ~linha 338):

```html
  <!-- Plano 054: preview read-only da ficha (a partir do card de Produção) -->
  <div id="modal-peek" class="fixed inset-0 z-50 hidden grid place-items-center px-4 py-6 no-print" role="dialog" aria-modal="true" aria-label="Ficha">
    <div id="modal-peek-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[92vh] flex flex-col">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 id="modal-peek-title" class="font-display text-base font-bold text-white truncate">Ficha</h3>
          <p id="modal-peek-meta" class="text-[11px] text-slate-400 truncate"></p>
        </div>
        <button type="button" id="modal-peek-close" class="glass rounded-lg p-1.5 text-slate-300 hover:text-white shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div id="modal-peek-sheet-wrap" class="overflow-y-auto transition-opacity">
        <div class="ficha-sheet" id="pk-sheet">
          <img class="plate" src="assets/ficha_walk_2026v3_plate.png" alt="Ficha de produção" />
        </div>
      </div>
    </div>
  </div>
```

**Verify**: `node --check web/app-ficha.js` + `php -l web/ficha.php` ok. Local
(logado): na aba Produção, clicar no **nome** de um card abre o popup com a folha
A4 pintada (nome, ref, cores, grade, imagens frente/costas). Clicar no fundo ou no
X fecha. **Regressão crítica**: a aba **Ficha** (editor) continua idêntica —
preencher campos ainda reflete no `#sheet`, salvar/PDF ok (o preview não pode ter
quebrado o overlay do editor). Uma ficha sem imagens abre o popup sem "moldura de
clique" (área branca).

### Step 3 — Front (B)+(C): observação por etapa + data editável (popover)

Em `web/app-ficha.js` e `web/ficha.php`. Um único popover por etapa resolve B e C.

**3a. Afordância de editar por etapa** — em `prodCard()`, dentro do `ETAPAS.map`,
some duas coisas: um indicador de `obs` e um botão "editar" sob cada nó. Logo após
a linha do `const who = …`, adicione:

```js
    const hasObs = !!(info && info.obs);
    const edit = `<button type="button" class="prod-edit text-[9px] inline-flex items-center gap-0.5 leading-tight ${hasObs ? 'text-brand-amber hover:text-amber-300' : 'text-slate-600 hover:text-slate-300'}" data-id="${esc(f.id)}" data-etapa="${k}" title="${hasObs ? esc(info.obs) : 'Adicionar data / observação'}"><i data-lucide="${hasObs ? 'sticky-note' : 'pencil'}" class="w-2.5 h-2.5"></i>${hasObs ? 'obs' : ''}</button>`;
```

e no template do nó, adicione `${edit}` depois de `${who}`:

```js
    return `<div class="flex flex-col items-center gap-1 w-16 shrink-0">
        <button type="button" class="prod-node w-7 h-7 rounded-full border-2 flex items-center justify-center text-[10px] font-bold cursor-pointer ${circleCls}" data-id="${esc(f.id)}" data-etapa="${k}" title="${esc(label)}">${icon}</button>
        <span class="text-[9px] text-slate-400 text-center leading-tight">${esc(label)}</span>
        ${who}
        ${edit}
      </div>${line}`;
```

**3b. Popover (modal) da etapa** — adicione o estado, abertura, fechamento e save.
Perto de `openPeek`/`closePeek`:

```js
// ---- popover de etapa (Plano 054): data editável (só se concluída) + observação ----
let ETAPA_EDIT = null;   // { id, etapa }
function openEtapaModal(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  const info = (f.processo || {})[etapa] || {};
  const label = (ETAPAS.find(([k]) => k === etapa) || [null, etapa])[1];
  const done = !!info.done;
  ETAPA_EDIT = { id, etapa };
  $('modal-etapa-title').textContent = label;
  $('modal-etapa-datewrap').classList.toggle('hidden', !done);   // data só p/ etapa concluída
  $('modal-etapa-date').value = done ? String(info.ts || '').slice(0, 10) : '';
  $('modal-etapa-hint').textContent = done ? '' : 'Marque a etapa como concluída para poder datar.';
  $('modal-etapa-obs').value = info.obs || '';
  $('modal-etapa').classList.remove('hidden');
  lucide.createIcons();
  $('modal-etapa-obs').focus();
}
function closeEtapaModal() { $('modal-etapa').classList.add('hidden'); ETAPA_EDIT = null; }
async function saveEtapaModal() {
  if (!ETAPA_EDIT) return;
  const { id, etapa } = ETAPA_EDIT;
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) { closeEtapaModal(); return; }
  const done = !!(f.processo && f.processo[etapa] && f.processo[etapa].done);
  const body = { action: 'etapa_meta', id, etapa, texto: $('modal-etapa-obs').value };
  if (done) body.data = $('modal-etapa-date').value;   // só manda data se concluída
  try {
    const d = await srv('POST', 'api/ficha.php', body);
    if (!d.ok) throw new Error(d.message || 'erro');
    f.processo = d.processo; f.status = d.status;
    closeEtapaModal();
    renderProdList();
  } catch (e) {
    setStatus('Erro ao salvar a etapa.' + (e && e.message ? ' (' + e.message + ')' : ''));
  }
}
```

**3c. Wiring** — em `renderProdList()`, depois do bloco do `.prod-peek`:

```js
  document.querySelectorAll('.prod-edit').forEach((btn) => {
    btn.addEventListener('click', () => openEtapaModal(btn.dataset.id, btn.dataset.etapa));
  });
```

No `boot()`, junto dos binds de modal:

```js
  $('modal-etapa-close')  && $('modal-etapa-close').addEventListener('click', closeEtapaModal);
  $('modal-etapa-bg')     && $('modal-etapa-bg').addEventListener('click', closeEtapaModal);
  $('modal-etapa-cancel') && $('modal-etapa-cancel').addEventListener('click', closeEtapaModal);
  $('modal-etapa-save')   && $('modal-etapa-save').addEventListener('click', saveEtapaModal);
```

**3d. Preservar `obs` no otimista do `toggleEtapa()`** (evita a `obs` piscar/sumir
antes da resposta do servidor). Troque o bloco:

```js
  if (done) f.processo[etapa] = { done: true, ts: new Date().toISOString(), por: window.__USER?.email || '' };
  else delete f.processo[etapa];
```

por:

```js
  const prevObs = f.processo[etapa] && f.processo[etapa].obs;
  if (done) {
    f.processo[etapa] = { done: true, ts: new Date().toISOString(), por: window.__USER?.email || '' };
    if (prevObs) f.processo[etapa].obs = prevObs;
  } else if (prevObs) {
    f.processo[etapa] = { obs: prevObs };
  } else {
    delete f.processo[etapa];
  }
```

**3e. HTML do `#modal-etapa`** — em `web/ficha.php`, logo depois do `#modal-peek`:

```html
  <!-- Plano 054: editar etapa (data + observação) -->
  <div id="modal-etapa" class="fixed inset-0 z-50 hidden grid place-items-center px-4 no-print" role="dialog" aria-modal="true" aria-label="Editar etapa">
    <div id="modal-etapa-bg" class="absolute inset-0 bg-black/55 backdrop-blur-sm"></div>
    <div class="lg-strong relative rounded-2xl w-full max-w-sm p-6 space-y-4">
      <div class="flex items-center justify-between gap-3">
        <h3 id="modal-etapa-title" class="font-display text-lg font-bold text-white">Etapa</h3>
        <button type="button" id="modal-etapa-close" class="glass rounded-lg p-1.5 text-slate-300 hover:text-white"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div id="modal-etapa-datewrap">
        <label class="lbl" for="modal-etapa-date">Data em que foi concluída</label>
        <input type="date" id="modal-etapa-date" class="inp" />
      </div>
      <p id="modal-etapa-hint" class="text-[11px] text-slate-500"></p>
      <div>
        <label class="lbl" for="modal-etapa-obs">Observação</label>
        <textarea id="modal-etapa-obs" rows="3" maxlength="500" class="inp" style="resize:none" placeholder="Ex.: faltou linha preta, cliente pediu ajuste na estamparia…"></textarea>
      </div>
      <div class="flex items-center justify-end gap-2">
        <button type="button" id="modal-etapa-cancel" class="glass rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white">Cancelar</button>
        <button type="button" id="modal-etapa-save" class="rounded-xl px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue">Salvar</button>
      </div>
    </div>
  </div>
```

**Verify**: `node --check web/app-ficha.js` + `php -l web/ficha.php` ok. Local:
- Numa etapa **concluída**, clicar no lápis abre o popover **com** o campo de data
  (pré-preenchido) + observação. Mudar a data → salva → o card mostra a nova data
  (`dd/mm`) sob o nó, e persiste após F5.
- Numa etapa **não concluída**, o popover abre **sem** o campo de data (mostra a
  dica "Marque a etapa…") — só observação. Salvar a observação → o nó ganha o
  indicador âmbar `📝 obs` (ícone `sticky-note`); persiste após F5.
- Ticar a etapa concluída → desticar → a observação **continua lá** (não some).
- Observação vazia salva → o indicador some.

### Step 4 — Validação visual (obrigatória)

Servir local logado e capturar (Playwright/Chrome headless — padrão dos planos 048/050/053):

1. Aba Produção, **desktop 1280px**: card com o título clicável; popup de preview
   aberto sobre a folha A4 (com imagens/cores/grade visíveis).
2. Aba Produção, **mobile 390px**: o popup de preview cabe (`max-w-md` + `px-4`),
   scroll vertical na folha, sem estouro horizontal.
3. Popover de etapa aberto (uma etapa concluída, com data + obs) — desktop e 390px.
4. Card com uma etapa que tem `obs` mostrando o indicador âmbar `📝 obs`.

**Verify**: screenshots ok; o popup de preview **não** aparece na impressão
(`no-print`), e o editor da aba Ficha continua imprimindo o PDF normal.

## Test plan

Manual + curl (convenção do repo):
- **API `etapa_meta`**: etapa inválida → 422; data em etapa não concluída → 422;
  data malformada/impossível (`2026-02-30`) → 422; obs > 500 chars → 422; obs numa
  etapa não concluída cria `{"obs":…}`; obs vazia numa etapa só-obs remove a chave;
  editar data de etapa concluída grava `ts` com a data escolhida (meio-dia UTC).
- **API `processo` (regressão)**: desmarcar etapa que tinha obs mantém `{"obs":…}`;
  desmarcar etapa sem obs remove a chave; `status` volta a `aberta`.
- **Ponta a ponta (front)**: fluxo dos Verify dos Steps 2 e 3.
- **Regressão do editor**: abrir a aba Ficha, preencher/salvar/exportar PDF — o
  overlay do `#sheet` funciona igual (o `buildOverlay` parametrizado com defaults
  não pode ter mudado o editor). Uma ficha **antiga** (processo `{}`) abre no popup
  e no popover sem erro.

## Done criteria

- [ ] `php -l web/api/ficha.php`, `php -l web/ficha.php`, `node --check web/app-ficha.js` — todos ok
- [ ] API `etapa_meta`: valida etapa (whitelist) + CSRF (já no gate POST) + data (`checkdate`, só se `done`) + obs (≤500) + `audit`; `status` recalculado; **sem coluna nova**
- [ ] Ação `processo` preserva `obs` ao desmarcar (etapa vira `{"obs":…}`; sem obs, some)
- [ ] Aba Produção: clicar no **título** do card abre popup com a folha A4 read-only (nome, ref, cores, grade, imagens); fecha no X/fundo; **editor da aba Ficha intacto**
- [ ] Cada etapa tem botão de editar → popover com **data editável** (só se concluída) + **observação**; indicador `📝 obs` no card quando há observação
- [ ] Data editada aparece no card (`dd/mm`) e persiste após F5; obs persiste após F5 e sobrevive a desmarcar/remarcar a etapa
- [ ] Screenshots do Step 4 (desktop + 390px) sem estouro horizontal; popups não imprimem
- [ ] `git status` limpo fora do escopo; `plans/README.md` atualizado

## STOP conditions

- **Drift** em qualquer excerto de "Current state" (`buildOverlay`, `prodCard`,
  `toggleEtapa`, ação `processo`) → pare e reporte.
- **Plano 053 não está no `main`** (sem `prodCard`/`ETAPAS`/aba Produção) → pare;
  este plano depende dele.
- O popup de preview **quebrar o editor** da aba Ficha (overlay do `#sheet` sumir/
  desalinhar) após parametrizar `buildOverlay` → reverta a parametrização e reporte
  (talvez algum `$('ov-…')` do editor dependa de ordem/efeito que o refactor mexeu).
- `#pk-sheet` renderizar os overlays **colapsados** (tudo no canto superior
  esquerdo) → é o `container-type:size` sem layout: confirme que `openPeek` remove
  `.hidden` **antes** de `buildPeekOverlay()`/`paintSheet()`. Se ainda assim
  colapsar, reporte (pode faltar `min-height`/aspect no `#pk-sheet` dentro do modal).
- Dúvida real sobre "clicar no nome do processo" ser o **título da ficha** (o que
  este plano assume, confirmado pelo operador 2026-07-07) vs. o rótulo da etapa —
  se o operador contradisser na aprovação, pare o Step 2c e reavalie.

## Maintenance notes

- **Sem migração**: `obs` e a data editada moram no JSON `processo` (coluna que já
  existe desde o 053). Fichas antigas (`processo` `{}`) seguem válidas — ganham
  `obs`/data só quando alguém editar.
- As 6 etapas continuam sendo `FICHA_ETAPAS` (backend) + `ETAPAS` (front) —
  mudou o processo da fábrica, muda **nos dois** (invariante herdada do 053).
- `buildOverlay(sheet, pfx, interactive)` agora serve o editor (defaults) **e** o
  preview (`'pk-'`, não-interativo). Se um dia surgir um 3º uso (ex.: exportar
  imagem da ficha salva), reusa o mesmo par `buildOverlay`+`paintSheet`.
- `ts` de etapa editada é gravado como `YYYY-MM-DDT12:00:00+00:00` (meio-dia UTC)
  de propósito — exibir só a data (`dmd`/`slice(0,10)`) não "volta um dia" por fuso.
- Revisor: conferir CSRF em `etapa_meta` (herdado do gate POST), whitelist de
  `etapa` (nunca gravar chave arbitrária), limite de 500 chars da obs, e que o
  refactor de `buildOverlay` **não** alterou o render do editor (diff visual do `#sheet`).
