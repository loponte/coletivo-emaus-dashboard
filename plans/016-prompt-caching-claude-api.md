# Plan 016: Prompt caching na API do Claude (Anthropic) para baratear o Sonnet 4.6

> **Executor instructions**: siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check**:
> `git diff --stat 58c0c3e..HEAD -- collector/gemini.py`
> Divergência relevante vs. "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: S/M
- **Risk**: LOW (degrada gracioso — se o cache falhar, a chamada roda igual)
- **Depends on**: none (independente; combina com a troca p/ Sonnet 4.6 já feita)
- **Category**: custo / infra
- **Planned at**: commit `58c0c3e`, 2026-06-29

## Why this matters

O operador pôs **US$20 de crédito** na API e trocou o modelo para
`claude-sonnet-4-6`. Quer **prompt caching** para baixar o custo das análises do
site — e **reaproveitar o bloco de contexto depois num bot de vendas no WhatsApp**.

O caching da Anthropic cobra **+25%** para *gravar* o cache e dá **−90%** para
*ler*. Vale quando um **prefixo estável e grande** é reusado em várias chamadas
dentro da janela de TTL.

### O que é estável e repetido aqui

Cada run do collector faz ~3 chamadas Claude (Orgânico via `generate`, Loja via
`generate_loja`, Anúncios via `generate_ads`). Hoje, o conteúdo **estável e
compartilhável** entre elas é:
- `_TOM_GUIA` (gemini.py:166-199) — guia de voz, **~3.210 chars (~1k tokens)**.
- `_NARRACOES` (gemini.py:211) — narrações de referência, **~3.397 chars (~1k
  tokens)**.
- A regra de saída JSON (gemini.py:321-323).

Juntos ≈ **~2k tokens** — acima do mínimo cacheável do Sonnet (1.024 tokens). ✅

> Expectativa honesta de ganho: o caching corta o custo de **input** do prefixo
> estável em 2 das 3 chamadas por run (−90% naqueles ~2k tokens). **Não** baixa o
> custo de **output** (`max_tokens=16000`), que é o maior componente. O ganho
> imediato é modesto; o valor estratégico é montar o **bloco de contexto cacheado
> reutilizável** que o bot do WhatsApp vai herdar.

## Current state — o obstáculo

Hoje o prefixo estável **não está no começo do prompt**, então não dá pra cachear
como está:

- `_call_claude(prompt, schema)` (gemini.py:316-365) põe a instrução-JSON+schema no
  campo `system` (string) e o `prompt` inteiro no `messages[0].content`.
- O `prompt` do Orgânico (gemini.py:400-405) é montado como:
  `_SYSTEM + "DADOS POR JANELA (variável)" + _TOM_GUIA + _NARRACOES`.
  → O conteúdo **variável** (`DADOS`) vem **ANTES** do estável (`_TOM_GUIA`).
- Caching exige que o trecho cacheado seja um **PREFIXO idêntico**. Com o dado
  variável na frente, o prefixo muda a cada run → cache nunca acerta.

## What to change

Reordenar para o **estável vir primeiro** (no `system`, como blocos com
`cache_control`) e o **variável por último** (no `messages`). Adicionar leitura do
`usage` para comprovar os hits.

### Step 1 — `system` como blocos com `cache_control` (gemini.py:`_call_claude`)

Trocar a montagem do `system`/`body` em `_call_claude`. O `system` vira uma LISTA
de blocos: o 1º bloco é o **preâmbulo estável compartilhado** (marca/voz/regra de
saída) com `cache_control`; o 2º é o **schema da seção** (estável dentro da seção).
A função passa a receber um `shared_preamble` opcional:

```python
_SHARED_PREAMBLE = (
    _SYSTEM + "\n\n" + _TOM_GUIA
    + ("\n\nNARRAÇÕES RECENTES (referência de VOZ e CADÊNCIA — NÃO copie o tema):\n"
       + _NARRACOES if _NARRACOES else "")
)  # idêntico entre Orgânico/Loja/Anúncios → cacheável e reusável pelo bot do WhatsApp

def _call_claude(prompt, schema, temperature=0.7, shared_preamble=_SHARED_PREAMBLE):
    if not _ANTHROPIC_KEY:
        return None, "ANTHROPIC_API_KEY ausente no ambiente"
    schema_rule = ("Responda SOMENTE com um objeto JSON válido que obedeça EXATAMENTE "
                   "a este JSON Schema (sem markdown, sem ```), em português do Brasil:\n"
                   + json.dumps(schema, ensure_ascii=False))
    system = [
        {"type": "text", "text": shared_preamble,
         "cache_control": {"type": "ephemeral"}},     # prefixo estável, cacheado
        {"type": "text", "text": schema_rule},        # varia por seção (não cacheado)
    ]
    body = {
        "model": _CLAUDE_MODEL,
        "max_tokens": 16000,
        "system": system,
        "messages": [{"role": "user", "content": prompt}],
    }
    headers = {
        "x-api-key": _ANTHROPIC_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    ...
```

### Step 2 — Tirar o `_TOM_GUIA`/`_NARRACOES` do `prompt` (já estão no preâmbulo)

Como o preâmbulo estável foi para o `system`, os prompts das 3 seções devem manter
no `messages` **só o que é variável** (os DADOS) + a instrução específica daquela
seção. Ajustar:
- Orgânico `generate()` (gemini.py:400-405): o `prompt` deixa de concatenar
  `_SYSTEM`/`_TOM_GUIA`/`_NARRACOES` (vão no preâmbulo) e fica só com os DADOS por
  janela + a instrução "(A) por_janela... (B) roteiros... (C) retencao".
- Loja `generate_loja()` (gemini.py:653) e Anúncios `generate_ads()` (gemini.py:837):
  idem — remova do `prompt` o que migrou para o preâmbulo (no Ads, o
  `_NARRACOES` da linha 855). Mantenha os dados e instruções específicas.

> STOP condition: o `_LOJA_SYSTEM`/`_ADS_SYSTEM` têm identidade própria de seção.
> **Não** os jogue no preâmbulo compartilhado (quebraria a igualdade do prefixo).
> Deixe-os no `messages` (variável por seção) ou como 2º bloco `system` por seção.
> O bloco cacheado tem de ser **byte-a-byte idêntico** entre as 3 chamadas.

### Step 3 — TTL de 1h (sobrevive ao intervalo entre as 3 chamadas)

As 3 chamadas de um run levam ~1–6 min somadas (cada uma 60–120s). O TTL padrão do
cache é **5 min** — apertado. Use o TTL de **1 hora** (beta) para garantir o hit:

- Header extra: `"anthropic-beta": "extended-cache-ttl-2025-04-11"`.
- No bloco cacheado: `"cache_control": {"type": "ephemeral", "ttl": "1h"}`.

> Os runs diários são de horas em horas (3×/dia) — o cache **não** sobrevive entre
> runs (nem 1h cobre 8h). O ganho é **dentro de um run** (chamadas 2 e 3 leem o
> cache da 1ª) e na futura sequência de chamadas do bot WhatsApp.

### Step 4 — Logar os tokens de cache (comprovar o hit)

Após `data = resp.json()`, antes do parse, logar o `usage`:

```python
        u = data.get("usage") or {}
        if u.get("cache_read_input_tokens") or u.get("cache_creation_input_tokens"):
            print(f"  [cache] criou={u.get('cache_creation_input_tokens',0)} "
                  f"leu={u.get('cache_read_input_tokens',0)} "
                  f"input={u.get('input_tokens',0)}", file=sys.stderr)
```

## Verification (done criteria)

```bash
cd collector && uv run python -c "import gemini"          # sintaxe
# run real que dispara as 3 chamadas (precisa ANTHROPIC_API_KEY com crédito):
uv run collect.py 2>&1 | grep -i "cache\|IA\["
```

**Done** =
- O log mostra `[cache] criou=...` na 1ª chamada e `[cache] leu=...>0` na 2ª/3ª do
  mesmo run (prova que o prefixo é idêntico e está sendo lido).
- Os JSONs (`dashboard.json`/`loja.json`/`ads.json`) continuam com `ai` válido
  (diag/recs/roteiros) e `_source` = `claude:claude-sonnet-4-6` — ou seja, o
  caching **não** mudou a saída, só o custo.
- Sem `ANTHROPIC_API_KEY`/crédito, cai no fallback como antes (degradação graciosa).

### Teste mínimo offline (sem gastar crédito)

```bash
cd collector && uv run python -c "
import gemini as g, json
# o preambulo compartilhado existe e é >1k tokens (~>4000 chars)
assert len(g._SHARED_PREAMBLE) > 4000, 'preâmbulo pequeno demais p/ cachear'
# e é idêntico onde for usado (mesma referência)
print('preambulo chars:', len(g._SHARED_PREAMBLE), 'OK')
"
```

## Out of scope

- Bot de vendas no WhatsApp (fica p/ depois — este plano só deixa o
  `_SHARED_PREAMBLE` cacheável pronto p/ ele reusar).
- Separar a API do dashboard da API do bot no console Anthropic (o operador trata
  as chaves; aqui usamos a `ANTHROPIC_API_KEY` do dashboard).
- Reduzir `max_tokens`/output (é o maior custo, mas mexe na qualidade — avaliar à
  parte, com medição).

## Maintenance note

Se editar `_TOM_GUIA`/`_NARRACOES`/`_SYSTEM`, o prefixo cacheado muda e o 1º run
após a edição re-grava o cache (+25% naquele run) — esperado. Mantenha o bloco
cacheado **idêntico** entre as 3 seções; qualquer diferença (espaço, ordem) zera o
hit. O `anthropic-version: 2023-06-01` já suporta `cache_control`; o header beta é
só para o TTL de 1h.
