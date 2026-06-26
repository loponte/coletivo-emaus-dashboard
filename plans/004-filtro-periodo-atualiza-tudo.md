# Plan 004: Filtro 7/30/90 dias deve atualizar TODAS as seções (corrigir o que fica fixo)

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- web/app-organico.js web/app-loja.js collector/gemini.py collector/collect.py`
> Divergência vs. "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: 001 (usa `_call_ai`; se 001 ainda não landou, funciona com o Gemini atual — ver Step 2)
- **Category**: bug
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

Ao clicar 7/30/90 dias, várias seções **não mudam** — o operador relata que
"ficam fixas". Investigação: no Orgânico e na Loja, as seções numéricas
(KPIs, gráficos, rankings) já re-renderizam, mas o **bloco de IA**
(Diagnóstico + Recomendações) é **sempre de 30 dias** — é o que mais salta aos
olhos como "travado". Além disso, há seções que são **inerentemente** de um único
recorte (estoque atual, demografia da conta, curva de crescimento cumulativa,
roteiros) e hoje não deixam isso claro, parecendo bug.

Este plano faz duas coisas: (1) torna **Diagnóstico + Recomendações** sensíveis à
janela (7/30/90) — numa **única** chamada de IA por aba (sem multiplicar custo);
(2) **rotula** explicitamente as seções que são fixas por natureza, para o painel
ficar honesto.

## Current state

**Orgânico** (`web/app-organico.js`):
- `setWindow(w)` (linha 241) re-renderiza KPIs, overview, engajamento, top, low,
  retenção, timing — todos com `DATA.analysis.windows[w]`. ✅ já mudam.
- `renderStatic()` (linha 65) roda 1× e renderiza crescimento, demografia e
  `renderAI()` (linha 177) — **não** mudam com a janela. O `renderAI` lê
  `DATA.ai.diagnostico` / `DATA.ai.recomendacoes` (sempre 30d).

**Loja** (`web/app-loja.js`):
- `renderWindow()` (linha 137) re-renderiza KPIs, mais-vendidos, ações, ranking
  com `LOJA.windows[LOJA_WINDOW]`. ✅ já mudam.
- `renderStaticLoja()` (linha 125) roda 1× e chama `renderStock`, `renderCustomers`,
  `renderAI` — **não** mudam com a janela. `renderAI` (linha 244) lê
  `LOJA.ai.diagnostico` / `LOJA.ai.recomendacoes` (sempre 30d).

**Geração da IA** (`collector/gemini.py`): hoje produz **um** `diagnostico` + uma
lista `recomendacoes` baseados só na janela de 30d:
- `generate(analysis_30d, ...)` recebe `analysis["windows"]["30d"]` (collect.py:539).
- `generate_loja(loja_body)` usa `(loja_body["windows"])["30d"]` (gemini.py:455).
- O schema `_SCHEMA` (gemini.py:58) tem `diagnostico` e `recomendacoes` no topo.

O collector **já calcula as 3 janelas**: `analysis["windows"]` tem `7d/30d/90d`
(orgânico) e `loja_body["windows"]` idem (`loja_analyze.py:111`). Ou seja, os
números por janela já existem — falta a IA usá-los.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe | `cd collector && uv run python -c "import gemini, collect"` | exit 0 |
| Rodar loja | `cd collector && uv run collect.py --only-loja` | grava `loja.json` com `ai.por_janela` |
| Inspecionar | `python3 -c "import json;d=json.load(open('web/data/loja.json'));print(list((d.get('ai') or {}).get('por_janela', {}).keys()))"` | `['7d','30d','90d']` |

## Scope

**In scope**:
- `collector/gemini.py` — schema + prompt de `generate()`, `generate_loja()`,
  `generate_ads()` passam a produzir `por_janela: {7d,30d,90d}` para
  `diagnostico`+`recomendacoes` (numa só chamada). Fallbacks idem.
- `collector/collect.py` — passar as 3 janelas para `generate()` e preservar
  `por_janela` na lógica de preservação (collect.py:560-568).
- `web/app-organico.js` — `setWindow` re-renderiza o bloco de IA lendo
  `DATA.ai.por_janela[WINDOW]`; rotular roteiros/retenção/demografia/crescimento.
- `web/app-loja.js` — `renderWindow` re-renderiza o bloco de IA lendo
  `LOJA.ai.por_janela[LOJA_WINDOW]`; rotular estoque/clientes como "atual".

**Out of scope**:
- Roteiros e retenção de vídeo (orgânico) e sugestão/roteiro de anúncio — ficam
  em 30d (são autorais/caros). Só **rotular** "(análise de 30d)".
- A aba Anúncios não tem seletor 7/30/90 (terá calendário no Plan 005); aqui só
  ajuste a estrutura `por_janela` para o Plan 005 reusar — **não** adicione o
  seletor nela.
- Demografia e curva de crescimento (sem dado por janela na API) — só rotular.

## Git workflow

- Branch: `advisor/004-filtro-atualiza-tudo`
- Commits por step. Mensagem: `fix: diagnóstico/recomendações por janela (7/30/90)`.

## Steps

### Step 1: Schema `por_janela` em `gemini.py`

Crie um schema que produz diagnóstico+recomendações para as 3 janelas numa só
resposta. Adicione perto de `_SCHEMA` (gemini.py:58):
```python
_DIAG_RECS = {   # forma de um bloco (reusada por janela)
    "type": "object",
    "properties": {
        "diagnostico": _SCHEMA["properties"]["diagnostico"],
        "recomendacoes": _SCHEMA["properties"]["recomendacoes"],
    },
    "required": ["diagnostico", "recomendacoes"],
}
_POR_JANELA = {
    "type": "object",
    "properties": {"7d": _DIAG_RECS, "30d": _DIAG_RECS, "90d": _DIAG_RECS},
    "required": ["7d", "30d", "90d"],
}
```
Para o **orgânico**, mantenha `roteiros` e `retencao_video` de 30d como hoje, mas
mova `diagnostico`/`recomendacoes` para dentro de `por_janela`. Crie um
`_SCHEMA_V2` (não apague `_SCHEMA`, pode ser usado pelo fallback):
```python
_SCHEMA_V2 = {
    "type": "object",
    "properties": {
        "por_janela": _POR_JANELA,
        "roteiros": _SCHEMA["properties"]["roteiros"],
        "retencao_video": _SCHEMA["properties"]["retencao_video"],
    },
    "required": ["por_janela", "roteiros", "retencao_video"],
}
```
Faça o equivalente para loja (`_LOJA_SCHEMA_V2` com `por_janela`) e ads
(`_ADS_SCHEMA_V2` com `por_janela` + os campos `sugestao_anuncio`/`roteiro_anuncio`
de período único).

**Verify**: `grep -n "_POR_JANELA\|_SCHEMA_V2\|_LOJA_SCHEMA_V2\|_ADS_SCHEMA_V2" collector/gemini.py` → ≥4.

### Step 2: Payload e prompt com as 3 janelas

Mude `generate()` para aceitar as 3 janelas e instruir o modelo a analisar cada
uma. Nova assinatura: `generate(analysis_windows, profile, demographics)` onde
`analysis_windows = analysis["windows"]`. No payload, inclua um resumo de cada
janela (reuse `_payload` 3×, ou monte um dict `{ "7d": ..., "30d": ..., "90d": ... }`).
No prompt, peça: "produza `por_janela` com diagnóstico + 3–5 recomendações para
CADA janela (7d, 30d, 90d), analisando os números daquela janela; e produza
`roteiros` e `retencao_video` com base na janela de 30d." Use `_call_ai(prompt,
_SCHEMA_V2, 0.7)` (se o Plan 001 não landou, use `_call_gemini`). Idem
`generate_loja` (passe `loja_body["windows"]`) e `generate_ads`.

Atualize os 3 `_fallback*` para também devolver `por_janela` (gere o bloco
factual por janela — reaproveite a lógica atual chamando-a 1× por janela).

**Verify**: `cd collector && uv run python -c "import gemini"` → exit 0.

### Step 3: `collect.py` passa as janelas e preserva `por_janela`

- collect.py:538-540: troque `gemini.generate(analysis["windows"]["30d"], ...)`
  por `gemini.generate(analysis["windows"], profile, demographics)`.
- Na preservação (collect.py:560-568), troque a checagem de
  `prev_ai.get("diagnostico")`/`recomendacoes` por `prev_ai.get("por_janela")`
  (preserve `por_janela` em vez de diag/recs soltos quando o run cair no fallback).

**Verify**: `cd collector && uv run collect.py --only-loja` → imprime `loja IA: ...`
e o JSON tem `ai.por_janela` (comando "Inspecionar" da tabela).

### Step 4: Front-end Orgânico — IA re-renderiza por janela + rótulos

Em `web/app-organico.js`:
- Extraia de `renderAI()` a parte de diagnóstico+recomendações para uma função
  `renderDiagRecs(win)` que lê `DATA.ai.por_janela[win]` (com fallback a
  `DATA.ai` para compatibilidade). Mantenha roteiros + retenção em `renderAI()`
  (30d).
- Em `setWindow(w)` (linha 241), adicione `renderDiagRecs(w);` ao fim.
- Em `renderStatic()`, troque a chamada que renderiza diag/recs para
  `renderDiagRecs('30d')` (estado inicial) e deixe `renderAI()` só com
  roteiros/retenção.
- Rótulos: no título das seções fixas, anexe o recorte. Ex.: no roteiro/retenção,
  adicione "· análise de 30d"; na demografia, "· da conta"; no crescimento,
  "· acumulado". (Os elementos de título estão em `index.php`; se preferir, faça
  via JS setando textContent de um `<span>` — escolha o caminho de menor diff.)

**Verify**: abrir `index.php`, clicar 7d → os cards de "Recomendações" e o texto
de "Diagnóstico" mudam; roteiros não (rotulados "30d").

### Step 5: Front-end Loja — IA re-renderiza por janela + rótulos

Em `web/app-loja.js`:
- Extraia de `renderAI()` (linha 244) a parte diag+recs para `renderDiagRecs(win)`
  lendo `LOJA.ai.por_janela[win]` (fallback a `LOJA.ai`).
- Em `renderWindow()` (linha 137), adicione `renderDiagRecs(LOJA_WINDOW);`.
- Em `renderStaticLoja()`, remova a renderização de diag/recs de `renderAI` (deixe
  só o que for fixo) — ou faça `renderAI()` chamar `renderDiagRecs('30d')` no boot.
- Rótulos: seção 4 "Estoque" → "· atual"; seção 5 "Clientes" → ver Plan 010.

**Verify**: abrir `loja.php`, clicar 7d/90d → "O que está indo bem/travando" e as
recomendações mudam; estoque não (rotulado "atual").

## Test plan

Sem suíte automatizada. Validação manual + um check de dados:
1. `collect.py --only-loja` gera `loja.json` com `ai.por_janela["7d"|"30d"|"90d"]`,
   cada um com `diagnostico` e `recomendacoes` (comando "Inspecionar").
2. No navegador, alternar 7/30/90 em `index.php` e `loja.php` muda o bloco de IA.
3. Seções fixas (estoque/demografia/crescimento/roteiros) mostram rótulo do recorte.

## Done criteria

- [ ] `cd collector && uv run python -c "import gemini, collect"` → exit 0
- [ ] `loja.json` (após `--only-loja`) tem `ai.por_janela` com chaves `7d/30d/90d`
- [ ] `grep -n "por_janela\[" web/app-organico.js web/app-loja.js` → ≥2 (1 por arquivo)
- [ ] Alternar janela muda diagnóstico+recomendações nas 2 abas (manual)
- [ ] Seções inerentemente fixas estão rotuladas com o recorte
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- "Current state" não casa com o vivo (drift) — ex.: a IA já produz `por_janela`.
- O custo/latência de pedir 3 janelas numa chamada estourar o `max_tokens` (a
  resposta vem truncada/sem JSON) — nesse caso, reporte; a alternativa é 1 chamada
  por janela (3 chamadas), mais cara — confirme com o operador antes.
- Você precisar tocar roteiros/retenção/demografia para "fazer atualizar" — pare:
  esses são fixos por natureza (sem dado por janela). Só rotule.

## Maintenance notes

- O Plan 007 (15 recomendações + impacto alto) opera DENTRO de `por_janela` — ao
  mudar a contagem de recomendações, mude no schema/prompt já com `por_janela`.
- Se um dia a API expuser demografia/crescimento por janela, eles podem entrar em
  `por_janela` também; hoje não há esse dado (documentado em `collect.py:593-604`).
- Revisor: confirmar que o fallback ainda preenche `por_janela` (painel nunca
  vazio) e que o front tem fallback a `DATA.ai`/`LOJA.ai` antigo (compat).
