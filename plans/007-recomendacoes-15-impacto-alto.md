# Plan 007: 15 recomendações por aba, priorizando impacto alto (e diagnóstico via Claude)

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- collector/gemini.py web/app-organico.js web/app-anuncios.js web/app-loja.js`
> Divergência vs. "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: 001 (provedor Claude). Idealmente após 004 (estrutura `por_janela`).
- **Category**: feature
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

Hoje cada aba gera **3 a 5 recomendações**. O operador quer **15 recomendações**
por aba ("Parte 6" = a seção de Recomendações de **todas** as abas — orgânico,
anúncios e loja), priorizando as de **impacto alto**, geradas pela IA (Claude no
topo — Plan 001). Mais recomendações acionáveis e ordenadas por impacto = mais
valor por visita ao painel.

## Current state

A quantidade de recomendações é instruída no **prompt** e o schema permite lista
livre. Pontos a mudar:
- **Orgânico** — `generate()` (gemini.py:268), prompt em gemini.py:276:
  `"(2) 3 a 5 recomendações ordenadas por impacto"`.
- **Loja** — `generate_loja()` (gemini.py:472), prompt em gemini.py:479:
  `"(2) 3 a 5 recomendações ordenadas por impacto"`.
- **Anúncios** — `generate_ads()` (gemini.py:643), prompt em gemini.py:651:
  `"(2) 3 a 5 recomendações por impacto"`.

O schema de cada recomendação (gemini.py:70-81 e equivalentes) tem
`acao`, `justificativa`, `impacto ∈ {alto, médio, baixo}`.

O front já ordena/colore por impacto e itera a lista inteira (sem `slice`):
- Orgânico: `renderAI`/`renderDiagRecs` (app-organico.js:188-202).
- Loja: `renderAI`/`renderDiagRecs` (app-loja.js:253-262).
- Anúncios: `renderRecs` (app-anuncios.js:384-400).

Os `_fallback*` geram poucas recomendações factuais (2-3) — aceitável como rede de
segurança, mas vale enriquecer (ver Step 3).

> Se o Plan 004 já landou, as recomendações vivem em `por_janela[w].recomendacoes`.
> Aplique as mudanças de prompt/contagem **dentro** dessa estrutura. Se 004 ainda
> não landou, aplique na lista única atual. As instruções abaixo cobrem os dois.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe | `cd collector && uv run python -c "import gemini, collect"` | exit 0 |
| Rodar loja | `cd collector && uv run collect.py --only-loja` | gera recomendações |
| Contar recs | `python3 -c "import json;d=json.load(open('web/data/loja.json'));ai=d.get('ai') or {};recs=(ai.get('por_janela',{}).get('30d') or ai).get('recomendacoes') or [];print(len(recs))"` | próximo de 15 |

## Scope

**In scope**:
- `collector/gemini.py` — prompts das 3 funções: pedir **até 15** recomendações,
  priorizando impacto alto; reforçar ordenação por impacto. Enriquecer os
  `_fallback*` para tentar chegar perto de 10-15 quando houver dados.

**Out of scope**:
- O front-end (já itera a lista inteira e ordena por impacto). Não precisa mudar,
  exceto se houver `slice(0, N)` — não há (confirme no grep do Step 2).
- Roteiros (Plan 008). Schema dos campos de recomendação (já tem `impacto`).

## Git workflow

- Branch: `advisor/007-recomendacoes-15`
- 1 commit. Mensagem: `feat: até 15 recomendações por aba, priorizando impacto alto`.

## Steps

### Step 1: Ajustar os prompts (orgânico, loja, anúncios)

Em cada um dos 3 prompts, troque a frase "3 a 5 recomendações" por uma instrução
de **10 a 15** com priorização de impacto alto. Texto a usar (adapte ao contexto
de cada aba, mantendo o resto do prompt):
```
(2) de 10 a 15 recomendações acionáveis, ORDENADAS por impacto (as de impacto
"alto" primeiro e em maior número). Priorize ações de impacto alto; só inclua
"médio"/"baixo" depois de esgotar as de alto valor. Cada recomendação: acao,
justificativa (ancorada nos números fornecidos), impacto ∈ {alto, médio, baixo}.
Não repita a mesma ação com palavras diferentes; cada uma deve ser distinta e
executável nesta semana.
```
Localize e substitua nas linhas:
- gemini.py:276 (orgânico), :479 (loja), :651 (anúncios).
> Se 004 landou, o prompt já pede `por_janela`; insira esta instrução de contagem
> dentro do pedido de recomendações de cada janela.

**Verify**: `grep -c "10 a 15 recomendações" collector/gemini.py` → 3.

### Step 2: Confirmar que o front não corta a lista

`grep -n "recomendacoes" web/app-organico.js web/app-loja.js web/app-anuncios.js`
e confirme que nenhum render faz `.slice(0, N)` nas recomendações (hoje não faz).
Se achar um `slice`, remova-o.

**Verify**: `grep -n "recomendacoes.*slice\|recs.*slice" web/*.js` → 0 ocorrências.

### Step 3: Enriquecer os fallbacks (factual, sem inventar)

Nos `_fallback` (gemini.py:323-335), `_loja_fallback` (gemini.py:515-527) e
`_ads_fallback` (gemini.py:692-708), gere mais itens factuais quando houver dados
(ex.: uma recomendação por formato de baixo desempenho, por produto zerado, por
criativo saturado, por horário forte). Mantenha a regra: **nunca inventar
número** — só derivar dos dados já calculados. Não force 15 se não houver base;
o objetivo é não ficar em 2 quando há material para 8-10.

**Verify**: `cd collector && uv run python -c "import gemini"` → exit 0; rodar
`collect.py --only-loja` e o comando "Contar recs" retorna mais itens que antes
(quando há dados; com IA real deve chegar perto de 15).

## Test plan

Sem suíte automatizada. Validação:
1. `collect.py --only-loja` (e `--only-ads`) → "Contar recs" mostra ~10-15.
2. No navegador, a seção "Recomendações" de cada aba lista ~15 cards, com os de
   impacto **alto** (vermelho) no topo.
3. Sem IA (fallback): a lista tem mais itens factuais que antes, sem números
   inventados.

## Done criteria

- [ ] `grep -c "10 a 15 recomendações" collector/gemini.py` → 3
- [ ] `cd collector && uv run python -c "import gemini, collect"` → exit 0
- [ ] "Contar recs" (loja e ads) retorna próximo de 15 com IA real
- [ ] Nenhum `slice` corta recomendações no front
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- "Current state" não casa com o vivo (drift) — ex.: já pede 15.
- A resposta da IA truncar (15 recs × 3 janelas estoura `max_tokens`) — reduza a
  contagem por janela ou aumente `max_tokens` no provedor (Plan 001) e reporte.
- O modelo passar a inventar números para preencher 15 — reforce no prompt
  "ancore nos números; menos itens reais é melhor que itens vagos" e reporte.

## Maintenance notes

- Se 004 (por_janela) e 007 forem feitos juntos, atenção ao volume de saída:
  3 janelas × 15 recs pode ser grande. Considere 15 só na janela default (30d) e
  menos nas outras — alinhe com o operador.
- Revisor: checar que o impacto realmente vem ordenado (alto→médio→baixo) e que o
  front colore certo (`impColor`/`ADS_IMP`/`PRIO`).
