# Plan 036: Orgânico & Anúncios — corrigir "Retenção de vídeo" e "conteúdos que bombaram" (não atualizam) + padronizar 30–40s

> **📍 Estado 2026-07-07 — quase todo feito.** No main já estão: **Retenção** ranqueada por
> `pct_watched` (`analyze.py:104-110,284-291`; front `app-organico.js:412-451`) e **"conteúdos que
> bombaram"** por score factual (`collect.py:421-452`). **Falta só a padronização de 30–40s** —
> não há nenhum clamp/bucket de duração (a `duration_s` é usada crua). Ao pegar este plano, foque
> nessa parte e **faça junto do Plano 042** (mesmo arquivo `analyze.py`; o 042 é o top-5 + Monoflow).
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- web/app-organico.js web/app-anuncios.js collector/llm.py collector/analyze.py`
> Em divergência com os excertos, trate como STOP.

## Status

- **Priority**: P3 (🟡 — reunião nº 10)
- **Effort**: M
- **Risk**: LOW/MED (corrige exibição; a coleta segue)
- **Depends on**: plans/027 (IA local — os roteiros/retenção passam a gerar via Claude Code)
- **Category**: bug
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

A reunião: corrigir as seções que **não atualizam** — **"Retenção de vídeo"** e
**"conteúdos que já bombaram"** — manter o **diagnóstico + maior gap**, e **padronizar os
vídeos em 30–40s** (quanto menor, maior a retenção → mais alcance; recomendar 30–40s em
vez de 1 min). O Coletivo assume as decisões de campanha; o painel deve mostrar dados
frescos e confiáveis.

## Current state

- **Retenção de vídeo** é gerada no orgânico: `llm.generate()` produz `retencao_video`
  (janela de 30d) — instrução em `collector/llm.py:359-364`; fallback
  `_retencao_fallback` (`llm.py:451`). Exibida no `web/app-organico.js`.
- **"Conteúdos que bombaram"** e a **retenção** aparecem no front (`app-organico.js` e/ou
  `app-anuncios.js`). "Não atualizam" = ou o bloco não é recomputado no collect, ou o
  front usa cache, ou a seção lê um campo que mudou de nome.
- **Duração dos roteiros** já mira curto: `llm.py:342-345` pede 0:20–0:45. A reunião quer
  isso **explícito também como recomendação de conteúdo** (30–40s), não só nos roteiros.
- Após o Plano 027, esses blocos de IA passam a ser gerados pelo **Claude Code (Max)** via
  `/painel-atualiza` — a correção deve valer tanto no caminho local quanto no fallback.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-organico.js web/app-anuncios.js` | exit 0 |
| Sintaxe Py | `cd collector && uv run python -c "import llm, analyze, collect"` | exit 0 |
| Ver retenção | `jq '.ai.retencao_video, .ai._source, .generated_at' web/data/dashboard.json` | objeto + fonte + timestamp recente |
| "Bombaram" | `jq '.analysis.windows["30d"] | keys' web/data/dashboard.json` | chaves incl. o ranking usado por "bombaram" |

## Scope

**In scope**:
- **Step 1 (spike)**: achar a causa-raiz de "não atualizam" em Retenção e "bombaram".
- `web/app-organico.js` / `web/app-anuncios.js` — corrigir a exibição (cache/campo).
- `collector/llm.py` e/ou `collector/analyze.py` — se a causa for recomputo/campo no backend.
- Recomendação **30–40s** visível como card/nota de conteúdo.
- `plans/README.md` — status.

**Out of scope**:
- Refazer o pipeline de coleta de vídeo (ffprobe/retenção por segundo — não existe no
  orgânico, é inferência; ver `llm.py:359-364`).
- Decisões de campanha (são do Coletivo).

## Git workflow

- Branch: `advisor/036-organico-anuncios-fix`
- Commits `fix(organico):`/`fix(anuncios):`.
- Sem push/PR sem o operador.

## Steps

### Step 1: Diagnosticar "não atualizam" (Retenção + Bombaram)

Investigue nesta ordem:
1. **Timestamp**: `jq '.generated_at' web/data/dashboard.json` é recente? Se sim, o dado
   é fresco → o problema é front (cache/campo). Se não, a coleta não rodou/gravou.
2. **Campo**: a seção "bombaram" lê a chave certa em `analysis.windows[...]`? Compare o
   nome que o front busca com as chaves reais (`jq '.analysis.windows["30d"]|keys'`).
   Idem "Retenção": o front lê `ai.retencao_video`? (`jq '.ai.retencao_video'`).
3. **Cache do front**: o fetch de `data.php?f=dashboard` usa `cache:'no-store'`? Se não,
   força.
4. **Janela**: após o Plano 004, diag/recs vivem em `ai.por_janela[...]`; se "bombaram" ou
   "retenção" ainda leem o formato antigo (`ai.diagnostico`/`ai.recomendacoes`), atualize
   o front para o novo formato.

Corrija a **causa-raiz** encontrada (uma correção, não remendo por seção).

**STOP** se a causa for a IA nunca ter gerado `retencao_video` (sempre fallback) — nesse
caso, valide via `/painel-atualiza` (Plano 027) que o Claude Code gera o bloco, e ajuste
o front para exibir o fallback factual com clareza enquanto isso.

**Verify**: rodar `collect.py --no-ai` (números) e depois `/painel-atualiza` (IA);
recarregar a página → Retenção e "bombaram" mostram dados do `generated_at` atual.

### Step 2: Recomendação 30–40s visível

Adicione um card/nota de conteúdo (no Orgânico, perto de Retenção) recomendando
**vídeos de 30–40s** com o racional "menor duração → maior retenção → mais alcance".
Se a IA já traz isso em `retencao_video.como_prender`, apenas destaque; senão, um card fixo.

**Verify**: a recomendação de 30–40s aparece na aba Orgânico.

### Step 3: Manter diagnóstico + maior gap

Confirme que o "diagnóstico + maior gap" (por janela) continua exibido e correto após as
correções do Step 1 (não quebrar o que já funciona).

**Verify**: o diagnóstico por janela (7/30/90) e o "maior gap" aparecem sem regressão.

## Test plan

- Sem suíte formal. Verificação: `jq` no `dashboard.json` + visual, antes/depois de um collect.
- Casos: (a) `generated_at` recente reflete na tela sem hard-refresh; (b) "bombaram" lê a
  chave certa; (c) card 30–40s presente; (d) diagnóstico por janela intacto.

## Done criteria

- [ ] `node --check web/app-organico.js web/app-anuncios.js` ok; `import llm, analyze` ok
- [ ] Causa-raiz de "não atualizam" corrigida, com evidência (antes/depois via `jq`)
- [ ] Retenção e "conteúdos que bombaram" refletem o `generated_at` atual
- [ ] Recomendação 30–40s visível
- [ ] Diagnóstico + maior gap sem regressão
- [ ] `git status` sem arquivos fora do escopo; status em `plans/README.md`

## STOP conditions

- Drift nos excertos — pare.
- Causa em local não previsto (ex. `data.php`) — reporte antes de mexer em backend não listado.
- `retencao_video` sempre em fallback — valide via Plano 027 e exponha o fallback com clareza.
- Verificação falha 2× após conserto.

## Maintenance notes

- Após o Plano 027, esses blocos vêm do Claude Code (Max); o fallback factual do
  `llm.py` (`_retencao_fallback`, `:451`) continua sendo a rede de segurança.
- Revisor: confirme que o front lê o formato `ai.por_janela` (Plano 004), não o antigo.
- A retenção do orgânico é **inferência** (não há curva por segundo) — mantenha o rótulo honesto.
