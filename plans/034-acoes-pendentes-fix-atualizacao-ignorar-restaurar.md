# Plan 034: Ações Pendentes — corrigir a atualização + botão "Ignorar" + área "Ações ignoradas" (30 dias, restaurável)

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- web/app-loja.js web/app-gestao.js collector/loja_analyze.py web/api/ficha.php`
> Em divergência com os excertos, trate como STOP.

## Status

- **Priority**: P2 (🟠 — reunião nº 7)
- **Effort**: M
- **Risk**: MED (novo estado persistido)
- **Depends on**: plans/028 (se as Ações forem exibidas na Gestão) — senão nenhum
- **Category**: bug + feature
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

A reunião: "**Ações Pendentes ainda não atualizam** (precisa arrumar)" e falta um botão
**"Ignorar"** — produto que o Coletivo não vai agir vai para **"Ações ignoradas"** (fica
**30 dias**, restaurável). Hoje as ações são só leitura de um JSON, sem estado. Este
plano conserta a atualização (root cause) e adiciona ignorar/ignoradas/restaurar.

## Current state

- `renderActions()` (`web/app-loja.js:314-328`) lê `LOJA.acoes_pendentes` (array do
  `loja.json`), pinta ícone por `tipo` e cor por `prioridade` (`PRIO`, `app-loja.js:16`).
  **Sem botão de ignorar; sem estado persistido.**
- Origem dos dados: `collector/loja_analyze.py` monta `acoes_pendentes` (reposição,
  pedido, preço, cliente). O bug "não atualizam" mora **ou** aqui (lista estagnada) **ou**
  no front (cache) — o Step 1 investiga.
- **Persistência existente para reuso**: a Ficha Técnica salva num store no servidor via
  `web/api/ficha.php` (padrão de leitura/escrita de JSON com guard de sessão). Use-o como
  **exemplar** para o store de "ações ignoradas" (estado compartilhado pela equipe, não
  por navegador).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-loja.js web/app-gestao.js` | exit 0 |
| Sintaxe PHP | `php -l web/api/ficha.php` (exemplar) e o novo endpoint | "No syntax errors" |
| Origem das ações | `jq '.acoes_pendentes | length' web/data/loja.json` e `jq '.generated_at' web/data/loja.json` | contagem + timestamp recente |
| Sintaxe Py | `cd collector && uv run python -c "import loja_analyze"` | exit 0 |

## Scope

**In scope**:
- **Step 1 (spike)**: achar por que "não atualizam" e corrigir a causa-raiz (collector ou front).
- `web/api/acoes.php` (criar) — store de ações ignoradas (JSON no servidor, guard de
  sessão, expiração 30 dias), moldado em `web/api/ficha.php`.
- `web/app-loja.js` **ou** `web/app-gestao.js` (onde as Ações forem exibidas pós-028) —
  botão Ignorar, seção "Ações ignoradas", botão Restaurar.
- `plans/README.md` — status.

**Out of scope**:
- Redesenhar o cálculo de quais ações existem (só corrigir a atualização) — a lista de
  tipos segue a do collector.
- As ações de **meta** (Plano 033) — podem convergir depois, não agora.

## Git workflow

- Branch: `advisor/034-acoes-pendentes`
- Commits `fix(loja):`/`feat(loja):`.
- Sem push/PR sem o operador.

## Steps

### Step 1: Diagnosticar e corrigir "as ações não atualizam" (causa-raiz)

Investigue nesta ordem e conserte **onde a causa estiver**:
1. **Collector**: `acoes_pendentes` está sendo recomputado a cada `collect`? Confira em
   `collector/loja_analyze.py` se a lista depende de dado fresco (estoque/pedidos) ou se
   está presa a um valor antigo/cacheado. Rode `uv run collect.py --only-loja --no-ai` e
   compare `jq '.acoes_pendentes' web/data/loja.json` antes/depois de mudar o estoque.
2. **Front**: `renderActions()` usa `LOJA` carregado com `cache:'no-store'`? Se a página
   busca `data.php?f=loja` com cache do browser, as ações "congelam". Confira o fetch.

Aplique a correção mínima onde o dado estagna (root cause, não sintoma — se o collector
não recomputa, conserte lá; se é cache do front, force `no-store`).

**STOP** se a causa for um terceiro lugar não previsto (ex. `data.php` servindo arquivo
velho) — reporte antes de mudar backend não listado.

**Verify**: mudar um estoque na LI → rodar collect → `jq '.acoes_pendentes'` reflete a
mudança; recarregar a página mostra a ação nova (sem hard-refresh).

### Step 2: Endpoint de ações ignoradas (store no servidor, 30 dias)

Crie `web/api/acoes.php` moldado em `web/api/ficha.php`:
- `GET` → devolve `{ignoradas: [{id, ignorado_em}]}` (só as com `ignorado_em` < 30 dias).
- `POST {action:'ignorar', id}` → grava `{id, ignorado_em: now}`.
- `POST {action:'restaurar', id}` → remove `id` da lista.
- Guard de sessão como no `ficha.php`; store JSON (mesma pasta/padrão da ficha).
- **Expiração**: ao ler, descarta entradas com mais de 30 dias (a ação volta a aparecer
  sozinha) — regra única no GET.

O `id` de uma ação: derive um id estável no collector (ex. `tipo + ':' + sku/produto_id`)
para casar ignorar/restaurar entre runs. Se `acoes_pendentes` ainda não tem id estável,
adicione-o em `loja_analyze.py` (campo `id`).

**Verify**: `php -l web/api/acoes.php` ok; `curl` logado: POST ignorar → GET lista o id;
POST restaurar → GET não lista.

### Step 3: UI — Ignorar, seção "Ignoradas", Restaurar

Em `renderActions()` (no arquivo onde as Ações vivem após o Plano 028):
- Cada card de ação ganha um botão **Ignorar** → `POST acoes.php {action:'ignorar', id}`
  → some da lista de pendentes (otimista) e entra em "Ignoradas".
- Ao render, filtre as pendentes tirando as `ignoradas` (do GET) ainda dentro de 30 dias.
- Nova seção/aba **"Ações ignoradas"**: lista as ignoradas com botão **Restaurar** →
  `POST acoes.php {action:'restaurar', id}` → volta pra pendentes.

**Verify**: ignorar uma ação → ela sai de pendentes e aparece em ignoradas; restaurar →
volta; recarregar mantém o estado (persistido no servidor, compartilhado).

## Test plan

- Sem suíte formal. Verificação: `curl` no endpoint + visual.
- Casos: (a) ignorar/restaurar persistem entre reloads; (b) ação ignorada há > 30 dias
  reaparece (simule editando o `ignorado_em` no store); (c) atualização do Step 1 reflete
  mudança de estoque.

## Done criteria

- [ ] `node --check` nos JS e `php -l web/api/acoes.php` ok; `import loja_analyze` ok
- [ ] Causa-raiz da não-atualização corrigida (com evidência do antes/depois)
- [ ] `acoes.php` grava/lê/expira (30d) ignoradas, com guard de sessão
- [ ] Botão Ignorar + seção Ignoradas + Restaurar funcionando e persistindo
- [ ] `git status` sem arquivos fora do escopo; status em `plans/README.md`

## STOP conditions

- Drift nos excertos — pare.
- Causa da não-atualização em local não previsto — reporte antes de mexer.
- `acoes_pendentes` sem id estável e impossível derivar — pare e escale ao collector.
- Verificação falha 2× após conserto.

## Maintenance notes

- Store de ignoradas segue o padrão da Ficha (`api/ficha.php`) — se a persistência da
  ficha migrar (ex. pra banco), migre este junto.
- Quando o Plano 033 (metas→ações) landar, avalie unificar as duas fontes de "ações".
- Revisor: confira a expiração de 30 dias e que ignorar é compartilhado (servidor), não localStorage.
