# Plan 053: Ficha — prioridade no topo, fluxo de PROCESSOS por ficha (corte → estamparia → costura → arremate → estoque → entrega) e histórico completo

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte — não improvise. Ao terminar, atualize
> a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 3f5299d..HEAD -- web/ficha.php web/app-ficha.js web/api/ficha.php web/inc/db.php`
> Divergência com os excertos de "Current state" = STOP.

## Status

- **Priority**: P1 (pedido do operador 2026-07-06 — vira a ferramenta de chão de fábrica)
- **Effort**: L
- **Risk**: MED (migração de banco + página nova de acompanhamento)
- **Depends on**: none (área independente do lote Gestão/Tráfego)
- **Category**: feature
- **Planned at**: commit `3f5299d`, 2026-07-06

## Why this matters

Hoje a ficha é um FORMULÁRIO que vira PDF — salva no servidor, mas morre aí.
O operador quer que ela vire o rastro da produção: (1) **prioridade** escolhida
logo no topo (e visível na ficha); (2) toda ficha salva entra numa **aba de
acompanhamento** com as 6 etapas do processo — **corte → estamparia → costura →
arremate → estoque → entrega** — que o time vai ticando, e o sistema guarda o
andamento por ficha; (3) na criação, a lista lateral mostra só as **5 últimas**
(para retocar), com a opção de **abrir todas** as fichas já criadas. O banco já
existe (SQLite, tabela `fichas` com payload completo) — falta o estado de
processo, a prioridade e a visão de acompanhamento.

## Current state

- `web/inc/db.php:45-54` — schema atual da tabela (SQLite, migrações idempotentes
  em `db_migrate`):

```php
$pdo->exec("CREATE TABLE IF NOT EXISTS fichas (
  id         TEXT PRIMARY KEY,
  cliente    TEXT,
  nome       TEXT,
  ref        TEXT,
  payload    TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
)");
```

  ⚠️ SQLite não tem `ADD COLUMN IF NOT EXISTS` — o padrão de migração aqui é
  checar `PRAGMA table_info(fichas)` antes de `ALTER TABLE` (ver Step 1).
- `web/api/ficha.php` — API atual: `list` (16-18, devolve TODAS ordenadas por
  `updated_at DESC`), `get` (20-26), `save` (34-52, INSERT/UPDATE + `audit()`),
  `delete` (54-58). RBAC: `role_can($me['role'], 'ficha')` (11). CSRF em toda
  mutação (31).
- `web/app-ficha.js` — `saveFicha()` (331-347), `listFichas()` (322-325),
  `renderSaved()` (402-421, popula `#saved-list` e `#saved-list-m` com TODAS as
  fichas), `loadFicha(id)` (349-388), fallback localStorage quando não servido
  por PHP (`SRV`, 311-312). `fichaTitle` (313).
- `web/ficha.php` — sidebar com "Ações" (121-124: Nova/Salvar/Exportar PDF) e
  "Fichas salvas" (125-126: `#saved-list`); formulário em cards (`#form-pane`,
  153+); preview A4 com placa v3 + overlays posicionados em % do canvas
  2480×3508 (`app-ficha.js:7-70`).
- Convenções de UI: cards `card rounded-2xl p-5`, títulos `font-display`,
  ícones lucide, cores da paleta `C` (`app-shared.js:6-11`), tags no padrão
  `gesTag`-like (a ficha não importa `gesTag` — é do app-gestao; crie local se precisar).
- `audit()` — helper global de auditoria (usado em `api/ficha.php:50`).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe PHP | `php -l web/api/ficha.php && php -l web/ficha.php && php -l web/inc/db.php` | sem erros |
| Sintaxe JS | `node --check web/app-ficha.js` | exit 0 |
| Migração aplicada | `sqlite3 <DB_PATH do painel-config> "PRAGMA table_info(fichas)"` | colunas novas presentes |
| Servir local | `php -S localhost:8100 -t web` | sobe |

## Scope

**In scope**:
- `web/inc/db.php` — migração (colunas novas).
- `web/api/ficha.php` — list com limite/metadados, ações `prioridade` e `processo`.
- `web/ficha.php` — alternador Ficha|Produção, seletor de prioridade, modal "todas".
- `web/app-ficha.js` — tudo de front (prioridade, produção, últimas-5, todas).
- `plans/README.md` — status.

**Out of scope**:
- Papéis (ficha continua `admin`/`analitico` — `roles.php:20`; se o operador
  quiser um papel "produção", é decisão nova, não improvise).
- A ARTE da placa (`assets/ficha_walk_2026v3_plate.png`) — nenhuma mudança de imagem.
- Notificações/整automação por etapa (futuro).
- localStorage offline para o PROCESSO (o andamento é do servidor; o fallback
  local continua valendo só para o conteúdo da ficha, como hoje).

## Git workflow

- Branch: `advisor/053-fichas-processos`
- Commits por step: `feat(ficha): prioridade`, `feat(ficha): processos por etapa`,
  `feat(ficha): produção (acompanhamento)`, `feat(ficha): últimas 5 + todas`.
- Sem push/PR sem o operador.

## Steps

### Step 1: banco — prioridade, processo e status

Em `web/inc/db.php`, dentro de `db_migrate()` (após o CREATE de `fichas`),
adicione a migração idempotente:

```php
// Plano 053: andamento de produção por ficha. SQLite não tem ADD COLUMN IF NOT
// EXISTS — checa o PRAGMA antes. prioridade: 1=urgente 2=alta 3=normal.
// processo: JSON {"corte":{"done":true,"ts":"...","por":"email"}, ...}.
$cols = array_column($pdo->query('PRAGMA table_info(fichas)')->fetchAll(), 'name');
if (!in_array('prioridade', $cols, true)) $pdo->exec("ALTER TABLE fichas ADD COLUMN prioridade INTEGER NOT NULL DEFAULT 3");
if (!in_array('processo',   $cols, true)) $pdo->exec("ALTER TABLE fichas ADD COLUMN processo TEXT NOT NULL DEFAULT '{}'");
if (!in_array('status',     $cols, true)) $pdo->exec("ALTER TABLE fichas ADD COLUMN status TEXT NOT NULL DEFAULT 'aberta'");
```

`status` é derivado (`aberta` | `concluida` — vira `concluida` quando as 6 etapas
estão done; recalculado no backend a cada tick, Step 3).

**Verify**: abrir qualquer página logada (dispara `db_migrate`) e
`sqlite3 <DB_PATH> "PRAGMA table_info(fichas)"` lista `prioridade/processo/status`.
Fichas antigas continuam abrindo (defaults preenchem).

### Step 2: API — etapas canônicas + prioridade + list enxuta

Em `web/api/ficha.php`:

1. Constante no topo:
   `const FICHA_ETAPAS = ['corte', 'estamparia', 'costura', 'arremate', 'estoque', 'entrega'];`
2. `list` (16-18) passa a devolver também `prioridade, processo, status` e aceitar
   `?limit=N` (`ORDER BY updated_at DESC LIMIT N` com `(int)`; sem `limit`, tudo).
   Decodifique `processo` com `json_decode(..., true)` por linha.
3. Ação nova `prioridade`: `POST {action:'prioridade', csrf, id, prioridade}` —
   valida `in_array((int)$b['prioridade'], [1,2,3], true)`, `UPDATE fichas SET
   prioridade=?, updated_at=datetime('now') WHERE id=?`, `audit('ficha_prioridade', ...)`.
4. Ação nova `processo`: `POST {action:'processo', csrf, id, etapa, done}` —
   valida `in_array($etapa, FICHA_ETAPAS, true)`; lê o JSON atual, seta
   `$p[$etapa] = $done ? ['done'=>true,'ts'=>gmdate('c'),'por'=>$me['email']] : null`
   (desmarcar remove a chave); recalcula `status` (`concluida` se as 6 chaves
   done, senão `aberta`); grava `processo`, `status`, `updated_at`;
   `audit('ficha_processo', $me['email'], "$id $etapa " . ($done?'✓':'✗'))`;
   devolve `{ok, processo, status}`.
5. `save` (34-52): no INSERT, aceite `prioridade` opcional do body (default 3).
   No UPDATE, **não** toque em `processo`/`status` (o conteúdo da ficha e o
   andamento são independentes).

**Verify**: `php -l web/api/ficha.php` ok. Com `curl` logado (cookie de sessão +
csrf da página): `?action=list&limit=5` devolve ≤5 com os campos novos; `processo`
com etapa inválida → 4xx; tick de `corte` → `processo.corte.done=true` e a 6ª
etapa fecha `status:"concluida"`.

### Step 3: formulário — prioridade "logo na parte de cima"

Em `web/ficha.php`, ANTES do card "Marca" (linha 154), novo card:

```html
<div class="card rounded-2xl p-5 space-y-3">
  <h3 class="font-display font-bold text-white flex items-center gap-2"><i data-lucide="flag" class="w-4 h-4 text-brand-red"></i> Prioridade</h3>
  <div class="grid grid-cols-3 gap-2" id="prio-group">
    <button type="button" data-prio="1" class="prio-btn glass rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:text-white">🔴 Urgente</button>
    <button type="button" data-prio="2" class="prio-btn glass rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:text-white">🟠 Alta</button>
    <button type="button" data-prio="3" class="prio-btn glass rounded-xl px-3 py-2.5 text-sm text-slate-300 hover:text-white">⚪ Normal</button>
  </div>
</div>
```

Em `app-ficha.js`: `STATE.prioridade = 3` no estado (83-89) e no `snapshot()`
(303-309); binding no `bindForm()` no padrão dos `data-brand` (248-250) com
classe `.active` (CSS: reuse o `.brand-btn.active` de ficha.php:78 — adicione
`.prio-btn.active` na mesma regra); `saveFicha()` envia `prioridade` no body;
`loadFicha()` restaura. **Na ficha impressa**: exibir a prioridade como um
selo discreto no canto superior direito da folha — só quando ≠ Normal:

```js
// selo de prioridade na folha (overlay, coordenadas do canvas 2480×3508):
// caixa vazia à esquerda do painel do logo do topo. VALIDE VISUALMENTE (Step 6).
const PRIO_BADGE = { l: 1560, t: 210, w: 460, h: 70 };
```

renderizado como `div.ov` com texto `PRIORIDADE: URGENTE` (ou ALTA) — mesma
fonte dos demais overlays. Se colidir com a arte, ver STOP.

**Verify**: `node --check web/app-ficha.js` + `php -l web/ficha.php` ok; escolher
Urgente → selo aparece no preview; salvar + recarregar preserva; PDF (imprimir)
mostra o selo sem sobrepor arte.

### Step 4: visão "Produção" — o acompanhamento por etapas

1. `web/ficha.php` — no header (após o título, linha 135-138), um alternador
   no padrão do seletor de período das outras páginas:

```html
<div class="glass inline-flex p-1 rounded-xl ml-2 sm:ml-4" role="tablist" aria-label="Modo">
  <button id="mode-ficha" class="mode-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg bg-brand-blue text-white">Ficha</button>
  <button id="mode-prod"  class="mode-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Produção</button>
</div>
```

   e um contêiner irmão do grid atual: `<div id="prod-pane" class="hidden px-4 sm:px-8 py-6 max-w-[1100px] mx-auto space-y-3"></div>`.
   Alternar esconde/mostra o grid da ficha (`#form-pane` + preview, o grid da
   linha 150) vs `#prod-pane`.
2. `app-ficha.js` — renderização da Produção (a peça central — capriche):

```js
const ETAPAS = [
  ['corte',      'Corte',      'scissors'],
  ['estamparia', 'Estamparia', 'stamp'],
  ['costura',    'Costura',    'pen-tool'],
  ['arremate',   'Arremate',   'sparkles'],
  ['estoque',    'Estoque',    'package'],
  ['entrega',    'Entrega',    'truck'],
];
const PRIO = { 1: ['Urgente', '#ef4444'], 2: ['Alta', '#f59e0b'], 3: ['Normal', '#94a3b8'] };
```

   Cada ficha vira um card com: título (`fichaTitle`) + ref + tag de prioridade
   (cor do `PRIO`) + data de entrega (`payload` não é preciso — use os metadados
   do list; se quiser a entrega, inclua `payload->vals->data_entrega` no SELECT
   do list como coluna extraída via `json_extract(payload, '$.vals.data_entrega')`)
   + o **trilho de etapas**: 6 nós clicáveis ligados por uma linha; feito =
   círculo preenchido verde com check + rótulo; pendente = círculo vazado; o
   PRÓXIMO passo pendente ganha anel azul pulsante discreto
   (`animation: pulse 2s` — respeite `prefers-reduced-motion`, padrão do repo
   em `mkChart`, app-shared.js:205). Sob cada nó feito, quem/quando
   (`por` sem domínio + `dd/mm`). Barra fina de progresso `n/6` no rodapé do card.
3. Clique num nó → `POST processo` (otimista: atualiza o nó, reverte se falhar);
   sem `confirm()` — a ação é reversível (clicar de novo desmarca).
4. Ordenação da lista: `prioridade ASC, status='aberta' primeiro, updated_at DESC`.
   Filtro simples no topo: `Todas | Em produção | Concluídas` + busca por texto
   (client-side sobre título/ref).
5. Fichas concluídas: card esmaecido (`opacity-60`) com tag `entregue ✓`.
6. Contador no alternador: `Produção (N)` = fichas abertas.

**Verify**: `node --check` ok; local: salvar uma ficha → ela aparece em
Produção com 6 etapas pendentes; ticar corte/estamparia atualiza na hora e
persiste após F5; ticar as 6 move a ficha para "Concluídas"; desmarcar reabre.
Mobile 390px: o trilho quebra em 2 linhas de 3 nós (grid), sem estouro.

### Step 5: lista lateral — só as 5 últimas + "abrir todas"

1. `listFichas()`/`renderSaved()` (app-ficha.js:322-421): a sidebar passa a pedir
   `?action=list&limit=5`; abaixo dela, botão
   `Todas as fichas (N) →` (N do list — inclua `total` na resposta do list:
   `SELECT COUNT(*)`) que abre um MODAL (padrão do modal do admin,
   `admin.php:156-178`: backdrop blur + `lg-strong rounded-2xl`) com busca
   client-side e a lista completa (`?action=list`, sem limit) — título, ref,
   prioridade, status, `updated_at` em `dmy`. Clicar carrega a ficha no
   formulário (`loadFicha(id)`) e fecha o modal.
2. O caminho localStorage (`SRV` falso) mostra as 5 primeiras do array local e
   o modal com todas — mesmo contrato, sem servidor.

**Verify**: com >5 fichas salvas, a sidebar mostra 5 + o botão com o total;
modal busca e carrega; excluir pelo modal (reusa `deleteFicha`) atualiza os dois.

### Step 6: validação visual (obrigatória)

Servir local e capturar (Playwright/Chrome headless):
1. Formulário com card de prioridade no topo (1280px e 390px).
2. Preview A4 com selo "PRIORIDADE: URGENTE" — **conferir contra a arte** que
   nada sobrepõe (o selo fica na faixa branca superior).
3. Produção desktop + mobile (trilho de etapas).
4. Impressão (PDF via headless `page.pdf` ou diálogo) — selo presente, layout intacto.

**Verify**: screenshots ok; sem sobreposição na folha.

## Test plan

Manual + curl (convenção do repo): matriz das ações da API (list/limit, get,
save com prioridade, processo válido/inválido, prioridade inválida → 4xx,
delete); fluxo ponta a ponta do Step 4-Verify; regressão: uma ficha ANTIGA
(pré-migração) abre, imprime e aparece na Produção com 0/6.

## Done criteria

- [ ] `PRAGMA table_info(fichas)` tem `prioridade/processo/status`; fichas antigas seguem abrindo
- [ ] API: `list&limit=5`, `prioridade`, `processo` com validação de etapa + auditoria + `status` derivado
- [ ] Prioridade no topo do formulário, no preview/PDF (selo, ≠Normal) e na lista
- [ ] Visão Produção: trilho de 6 etapas clicável, quem/quando, progresso, filtros, ordenação por prioridade
- [ ] Sidebar: 5 últimas + modal "Todas as fichas (N)" com busca
- [ ] `php -l` × 3 e `node --check web/app-ficha.js` ok; screenshots do Step 6 sem colisão
- [ ] `git status` limpo fora do escopo; `plans/README.md` atualizado

## STOP conditions

- Drift nos excertos (`db.php:45-54`, `api/ficha.php`, `renderSaved`).
- O selo de prioridade colidir com a arte da placa em QUALQUER combinação
  (marca Emaús/Walk) — pare a parte do selo e entregue o resto; reporte com o
  screenshot (o operador decide a posição; não invente outra coordenada mexendo
  na arte).
- `json_extract` indisponível no SQLite da HostGator (versão antiga) — caia para
  decodificar o payload no PHP (é 1 linha); se nem isso, reporte.
- Dúvida real sobre "prioridade" ser NÍVEL (urgente/alta/normal — o que este
  plano assume) vs ORDEM manual (arrastar fila) — se o operador contradisser a
  suposição na aprovação, pare e reavalie o Step 3/4 (a coluna INTEGER serve
  para os dois, mas a UI muda).

## Maintenance notes

- As 6 etapas são a constante `FICHA_ETAPAS` (backend) + `ETAPAS` (front) —
  mudou o processo da fábrica, muda NOS DOIS (e fichas antigas ganham a etapa
  nova como pendente, sem migração).
- `processo` guarda quem/quando por etapa — dá relatório de lead-time por etapa
  no futuro (fora de escopo, mas o dado já fica certo desde já).
- Revisor: conferir CSRF em TODAS as mutações novas, validação de `etapa` por
  whitelist (nunca gravar chave arbitrária no JSON) e que `save` não zera o
  `processo` de uma ficha em andamento.
