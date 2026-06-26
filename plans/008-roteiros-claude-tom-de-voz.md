# Plan 008: Roteiros (orgânico e anúncios) gerados pelo Claude com o tom de voz, gancho e vídeo mais curto

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- collector/gemini.py collector/collect.py collector/roteiros_claude.json`
> Divergência vs. "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED
- **Depends on**: 001 (provedor Claude)
- **Category**: feature
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

O operador quer que os **roteiros** (tanto da aba Orgânico quanto da aba
Anúncios) sejam gerados pelo **Claude**, usando **todo o tom de voz** da marca e
as **narrações dos últimos roteiros e projetos de vídeo** como referência viva,
aplicando a **técnica de gancho** (prender nos primeiros segundos) e mirando um
**vídeo mais curto**. Hoje o tom de voz já está embutido no prompt, mas as
narrações de referência são um único exemplo fixo (YHWH) e a duração-alvo é
longa. Este plano alimenta o gerador com as narrações recentes e ajusta a
instrução para gancho forte + vídeo curto.

## Current state

- `collector/gemini.py:130-163` — `_TOM_GUIA`: guia de voz da "linha mensagem"
  com **um** exemplo de narração verbatim (YHWH/Ezequiel). É inserido no prompt do
  orgânico (gemini.py:274).
- `generate()` (gemini.py:268) pede "3 ROTEIROS COMPLETOS" replicando o padrão dos
  3 reels de maior engajamento (gemini.py:276-294). Duração no schema é texto livre
  (`duracao`, ex.: "0:50–1:30" — gemini.py:152). **Duração-alvo longa.**
- `generate_ads()` (gemini.py:643) pede `roteiro_anuncio` (1-2 itens) com
  `gancho_3s`, `estrutura`, etc. (gemini.py:656-661). Já tem campo de gancho.
- `collector/roteiros_claude.json` — 3 roteiros autorais (Isaías 6, Filho Pródigo,
  Emanuel) preservados entre runs (collect.py:552-555) quando
  `_roteiros_author == "claude"`.
- As **narrações dos projetos de vídeo** vivem fora deste repo (vault `raw/` e
  projetos de `video-use`). O collector roda no CI sem acesso ao vault → precisa
  de uma **cópia curada** das narrações dentro de `collector/`.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe | `cd collector && uv run python -c "import gemini, collect"` | exit 0 |
| Gerar roteiros | `cd collector && uv run collect.py --refresh-roteiros` | gera roteiros frescos |
| Ver fonte | `python3 -c "import json;d=json.load(open('web/data/dashboard.json'));print((d.get('ai') or {}).get('_source'))"` | `claude:...` |

## Scope

**In scope**:
- `collector/narracoes_recentes.md` (criar) — cópia curada das narrações dos
  últimos roteiros/projetos, mantida pelo curador. É a referência de voz.
- `collector/gemini.py` — carregar `narracoes_recentes.md` e injetar no prompt de
  roteiros (orgânico e anúncios); ajustar a instrução para **gancho forte nos 3s**
  e **duração curta**; reduzir a duração-alvo no schema/prompt.
- `collector/collect.py` — garantir que `--refresh-roteiros` gere com Claude e
  marque `_roteiros_author: "claude"` quando a fonte for `claude:*`.

**Out of scope**:
- Diagnóstico e recomendações (Plan 007). Retenção de vídeo.
- A regra de marca (peça no corpo é real) — já está nos prompts; **não** remover.

## Git workflow

- Branch: `advisor/008-roteiros-claude`
- Commits por step. Mensagem: `feat: roteiros via Claude com narrações recentes, gancho e vídeo curto`.

## Steps

### Step 1: Criar `collector/narracoes_recentes.md`

Crie o arquivo com um cabeçalho explicando que é a referência de VOZ (curada pelo
humano) e cole 3-6 narrações recentes verbatim dos últimos roteiros/projetos.
Sementes que JÁ estão no repo (use como ponto de partida e o curador acrescenta):
- As 3 narrações de `collector/roteiros_claude.json` (campos `desenvolvimento`,
  `virada`, `cta` dos roteiros Isaías 6 / Filho Pródigo / Emanuel).
- A narração YHWH já citada em `gemini.py:160-162`.
Estrutura sugerida:
```markdown
# Narrações de referência — VOZ do Coletivo Emaús (curado, não gerar por IA)
> Estas são narrações reais dos últimos roteiros/vídeos. Servem de referência de
> CADÊNCIA e VOZ para a IA — nunca para copiar tema.

## YHWH — a presença que não foi embora
<narração verbatim>

## Isaías 6 — Eu vi o Senhor
<narração verbatim>
...
```

**Verify**: `test -f collector/narracoes_recentes.md && wc -l collector/narracoes_recentes.md` → arquivo existe, não-vazio.

### Step 2: Carregar as narrações no `gemini.py`

Perto de `_TOM_GUIA` (gemini.py:130), carregue o arquivo (tolerante a ausência):
```python
def _load_narracoes() -> str:
    p = _HERE.parent / "narracoes_recentes.md"
    try:
        return p.read_text(encoding="utf-8") if p.exists() else ""
    except OSError:
        return ""
_NARRACOES = _load_narracoes()
```

**Verify**: `cd collector && uv run python -c "import gemini; print(len(gemini._NARRACOES) >= 0)"` → `True`.

### Step 3: Injetar narrações + gancho + vídeo curto no prompt do orgânico

Em `generate()` (gemini.py:271-294), depois de `+ "\n\n" + _TOM_GUIA`, acrescente
as narrações recentes e a instrução de gancho/duração:
```python
        + ("\n\nNARRAÇÕES RECENTES (referência de VOZ e CADÊNCIA — não copie o tema):\n"
           + _NARRACOES if _NARRACOES else "")
        + "\n\nTÉCNICA DE GANCHO E DURAÇÃO: cada roteiro deve PRENDER nos 3 primeiros "
          "segundos (gancho visual + frase de impacto já na cara, sem introdução lenta) "
          "e ser CURTO e direto — duração-alvo 0:20–0:45 (no máximo 0:50). Corte tudo "
          "que não serve ao gancho. Em 'duracao' use esse alvo curto."
```
Ajuste também a frase "3 ROTEIROS COMPLETOS" se quiser manter 3 (ok) — só garanta
que o pedido de duração curta apareça.

**Verify**: `grep -n "0:20–0:45" collector/gemini.py` → ≥1.

### Step 4: Injetar no prompt de anúncios

Em `generate_ads()` (gemini.py:646-662), reforce o gancho/duração no
`roteiro_anuncio` (já tem `gancho_3s`). Adicione ao prompt:
```python
        + ("\n\nVOZ (referência, não copiar tema):\n" + _NARRACOES if _NARRACOES else "")
        + "\n\nO roteiro de anúncio deve ter gancho IMBATÍVEL nos 3s e ser curto "
          "(15–30s), feito para conversão — sem enrolação antes do gancho."
```

**Verify**: `grep -n "15–30s" collector/gemini.py` → ≥1.

### Step 5: `--refresh-roteiros` marca autor Claude

Em `collect.py:552-555`, a preservação mantém roteiros quando
`_roteiros_author == "claude"`. Garanta que, ao gerar com `--refresh-roteiros` e a
fonte for `claude:*`, o run marque `ai_sections["_roteiros_author"] = "claude"`:
```python
        if args.refresh_roteiros and str(ai_sections.get("_source", "")).startswith("claude"):
            ai_sections["_roteiros_author"] = "claude"
```
(adicione logo após a geração da IA, antes de escrever o JSON).

**Verify**: `cd collector && uv run collect.py --refresh-roteiros` → "ver fonte"
mostra `claude:...`; `dashboard.json` tem `ai._roteiros_author == "claude"`.

## Test plan

Sem suíte automatizada. Validação:
1. `collect.py --refresh-roteiros` gera roteiros com `_source: claude:*`.
2. Os roteiros no `dashboard.json` têm `duracao` curta (0:20–0:45) e gancho forte
   no campo `gancho`.
3. A voz bate com as narrações de `narracoes_recentes.md` (revisão humana).
4. A regra de marca (peça real) continua no texto dos roteiros de anúncio.

## Done criteria

- [ ] `collector/narracoes_recentes.md` existe e não-vazio
- [ ] `grep -n "0:20–0:45" collector/gemini.py` → ≥1 e `grep -n "15–30s"` → ≥1
- [ ] `cd collector && uv run python -c "import gemini, collect"` → exit 0
- [ ] `collect.py --refresh-roteiros` → `ai._source` = `claude:*` e `_roteiros_author` = `claude`
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- "Current state" não casa com o vivo (drift).
- O prompt com narrações estourar o limite de tokens (resposta truncada) — reduza
  o número de narrações em `narracoes_recentes.md` e reporte.
- O modelo passar a copiar o TEMA das narrações em vez de só a voz — reforce
  "referência de cadência, NÃO de tema" e reporte.

## Maintenance notes

- `narracoes_recentes.md` é **curado pelo humano** (vault → cópia). Sempre que
  sair roteiro/vídeo novo forte, o curador atualiza esse arquivo — é o que mantém
  a voz fresca. Documente isso no topo do arquivo.
- Os roteiros autorais marcados `claude` são preservados entre runs (collect.py:552);
  para forçar regenerar, use `--refresh-roteiros`.
- Revisor: confirmar que a regra de marca (peça real, IA só faz cenário) continua
  em todos os prompts de roteiro.
