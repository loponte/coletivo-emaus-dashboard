# Plan 001: Adicionar a API do Claude como provedor primário de IA (Gemini vira fallback)

> **Executor instructions**: Siga este plano passo a passo. Rode cada comando de
> verificação e confirme a saída esperada antes de avançar. Se algo na seção
> "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- collector/gemini.py collector/collect.py collector/.env collector/pyproject.toml`
> Se algum arquivo em escopo mudou desde este plano, compare os trechos de
> "Current state" com o código vivo antes de prosseguir; numa divergência,
> trate como STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: none
- **Category**: feature / migration
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

Hoje toda análise de IA do painel (diagnóstico, recomendações, roteiros — nas 3
abas) é gerada **só pelo Gemini** (`collector/gemini.py`). O operador quer testar
qual modelo analisa melhor e usar o **Claude como primário, com o Gemini como
fallback automático**. Esta é a fundação: os planos 007 (recomendações) e 008
(roteiros) dependem deste provedor existir. O objetivo é trocar o motor de
chamada sem reescrever os prompts nem o schema (que já estão bons e ancorados nos
números), preservando o fallback factual que nunca deixa o painel vazio.

## Current state

- `collector/gemini.py` — motor de IA. Toda chamada passa por **uma** função
  central, `_call_gemini(prompt, schema, temperature)` (gemini.py:219-265), que:
  - lê `_KEY = os.getenv("GEMINI_API_KEY")` (gemini.py:27),
  - tenta uma cadeia de modelos `_MODELS` (gemini.py:30-35),
  - faz POST para `https://generativelanguage.googleapis.com/.../{model}:generateContent`
    com `responseMimeType: application/json` + `responseSchema` (gemini.py:224-231),
  - em sucesso devolve `(parsed, "gemini:<model>")` com `parsed["_source"]` setado;
    em falha devolve `(None, motivo)`.
  - As 3 funções públicas — `generate()` (gemini.py:268), `generate_loja()`
    (gemini.py:472), `generate_ads()` (gemini.py:643) — montam o prompt e chamam
    `_call_gemini(...)`, caindo no `_fallback(...)` factual se vier `None`.

  Trecho central, gemini.py:219-231:
  ```python
  def _call_gemini(prompt: str, schema: dict, temperature: float = 0.7) -> tuple[dict | None, str]:
      if not _KEY:
          return None, "GEMINI_API_KEY ausente no ambiente"
      body = {
          "contents": [{"parts": [{"text": prompt}]}],
          "generationConfig": {
              "temperature": temperature,
              "responseMimeType": "application/json",
              "responseSchema": schema,
          },
      }
  ```

- `collector/.env` — contém hoje (por nome, **nunca** reproduza o valor):
  `GEMINI_API_KEY`, `LOJA_API_KEY`, `LOJA_APP_KEY`, `ADS_ACCOUNT_ID`,
  `ADS_ACCESS_TOKEN`. **NÃO existe** `ANTHROPIC_API_KEY` ainda.
- `collector/pyproject.toml` — deps: `requests`, `python-dotenv`, `tzdata`.
  **Sem** SDK da Anthropic (vamos usar `requests` HTTP direto, igual ao Gemini —
  zero deps novas).
- `.env` é carregado em gemini.py:20-25 via `load_dotenv` de `collector/.env` e
  `../claude-instagram/.env`, com `override=False` (no CI a chave vem de Secrets).

Convenção do repo: HTTP direto com `requests` (sem SDKs pesados), comentários em
PT-BR explicando o "porquê", fallback factual que nunca inventa número. **Mantenha
esse estilo.**

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe Python | `cd collector && uv run python -c "import gemini"` | exit 0, sem erro |
| Probe IA | `cd collector && uv run python -c "import gemini; print(gemini._ai_health())"` | imprime dict com provider ativo |
| Pipeline c/ IA | `cd collector && uv run collect.py --only-loja` | imprime `loja IA: claude:...` ou `gemini:...` |

## Scope

**In scope** (únicos arquivos a modificar):
- `collector/gemini.py` — adicionar o provedor Claude e rotear `_call_gemini` por ele primeiro.
- `collector/.env` — adicionar a linha `ANTHROPIC_API_KEY=` (placeholder vazio; o operador cola o valor).
- `collector/pyproject.toml` — **só se** decidir adicionar dep; o padrão é NÃO adicionar (use `requests`).
- `.github/workflows/daily.yml` — adicionar `ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}` no bloco `env` do step de coleta.

**Out of scope** (NÃO toque):
- Os prompts e schemas (`_SYSTEM`, `_TOM_GUIA`, `_SCHEMA`, `_LOJA_SCHEMA`, `_ADS_SCHEMA`) — reaproveitados como estão.
- As funções `generate()`, `generate_loja()`, `generate_ads()` e os `_fallback` — não mudam de assinatura.
- O front-end (lê `ai._source`; deve continuar funcionando — ver Step 4).

## Git workflow

- Branch: `advisor/001-provider-claude`
- Commit por step. Mensagem estilo do repo (ver `git log`): `feat: <descrição curta em PT-BR>`.
- NÃO faça push nem PR a menos que o operador peça.

## Steps

### Step 1: Adicionar `ANTHROPIC_API_KEY` ao `.env` e ao workflow

Em `collector/.env`, adicione uma linha (valor vazio — o operador preenche):
```
ANTHROPIC_API_KEY=
```
Em `.github/workflows/daily.yml`, no bloco `env:` do step "Coletar dados..."
(onde já estão `GEMINI_API_KEY`, `LOJA_API_KEY` etc.), adicione:
```yaml
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
```

**Verify**: `grep -n ANTHROPIC_API_KEY collector/.env .github/workflows/daily.yml` → 2 ocorrências.

### Step 2: Implementar o provedor Claude em `gemini.py`

No topo de `gemini.py`, depois de `_KEY = os.getenv("GEMINI_API_KEY")` (linha 27),
adicione a chave e config do Claude:
```python
_ANTHROPIC_KEY = os.getenv("ANTHROPIC_API_KEY")
# Provedor de IA primário (claude) com fallback (gemini). Variável de ambiente
# AI_PROVIDER_ORDER pode sobrescrever para testes (ex.: "gemini,claude").
_PROVIDER_ORDER = [p.strip() for p in
    os.getenv("AI_PROVIDER_ORDER", "claude,gemini").split(",") if p.strip()]
_CLAUDE_MODEL = os.getenv("CLAUDE_MODEL", "claude-opus-4-8")
_ANTHROPIC_API = "https://api.anthropic.com/v1/messages"
```
> NOTA sobre o modelo: use `claude-opus-4-8` como default. Se o operador
> preferir mais barato/rápido, ele seta `CLAUDE_MODEL` no `.env`
> (ex.: `claude-sonnet-4-6` ou `claude-haiku-4-5-20251001`). Não invente outros ids.

Adicione a função do provedor Claude. A API Anthropic não tem "responseSchema"
nativo como o Gemini, então forçamos JSON via instrução + `tools`/`tool_choice`
seria o ideal, mas o caminho mais simples e robusto aqui é instruir saída JSON e
parsear, reusando o mesmo `schema` só como **descrição** no prompt:
```python
def _call_claude(prompt: str, schema: dict, temperature: float = 0.7) -> tuple[dict | None, str]:
    """Chama o Claude (Anthropic Messages API) forçando saída JSON que casa com `schema`.
    Em sucesso devolve (parsed_com__source, 'claude:<model>'); senão (None, motivo)."""
    if not _ANTHROPIC_KEY:
        return None, "ANTHROPIC_API_KEY ausente no ambiente"
    sys_json = ("Responda SOMENTE com um objeto JSON válido que obedeça EXATAMENTE a este "
                "JSON Schema (sem markdown, sem ```), em português do Brasil:\n"
                + json.dumps(schema, ensure_ascii=False))
    body = {
        "model": _CLAUDE_MODEL,
        "max_tokens": 8000,
        "temperature": temperature,
        "system": sys_json,
        "messages": [{"role": "user", "content": prompt}],
    }
    headers = {
        "x-api-key": _ANTHROPIC_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    last_reason = "sem resposta do Claude"
    for wait in (0, *_RETRY_WAITS):           # reusa o backoff já definido
        if wait:
            time.sleep(wait)
        try:
            resp = requests.post(_ANTHROPIC_API, headers=headers, json=body, timeout=120)
        except requests.RequestException as exc:
            last_reason = f"Falha de rede (claude): {exc}"
            continue
        if resp.status_code in (429, 500, 503, 529):
            last_reason = f"claude HTTP {resp.status_code} (transitório)"
            continue
        try:
            data = resp.json()
        except ValueError:
            return None, f"Resposta não-JSON (claude HTTP {resp.status_code})"
        if data.get("type") == "error" or data.get("error"):
            return None, f"claude: {(data.get('error') or {}).get('message', data)}"
        try:
            text = data["content"][0]["text"]
            text = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            parsed = json.loads(text)
        except (KeyError, IndexError, ValueError) as exc:
            return None, f"Resposta inesperada (claude): {exc}"
        parsed["_source"] = f"claude:{_CLAUDE_MODEL}"
        return parsed, f"claude:{_CLAUDE_MODEL}"
    return None, last_reason
```

**Verify**: `cd collector && uv run python -c "import gemini; print(callable(gemini._call_claude))"` → `True`.

### Step 3: Rotear `_call_gemini` por provedor (Claude primeiro, Gemini fallback)

Renomeie a função pública de chamada para um roteador. **Não** renomeie o motor
Gemini interno — em vez disso, crie um wrapper que decide a ordem. Substitua o
ponto onde as 3 funções chamam `_call_gemini(...)`. O jeito mais seguro: manter
`_call_gemini` como está (motor Gemini puro) e adicionar um roteador:
```python
def _call_ai(prompt: str, schema: dict, temperature: float = 0.7) -> tuple[dict | None, str]:
    """Roteia pela ordem de provedores (_PROVIDER_ORDER). Claude primário por padrão;
    cai pro Gemini se o Claude falhar. Devolve o 1º que vier com resultado válido."""
    reasons = []
    for prov in _PROVIDER_ORDER:
        if prov == "claude":
            parsed, why = _call_claude(prompt, schema, temperature)
        elif prov == "gemini":
            parsed, why = _call_gemini(prompt, schema, temperature)
        else:
            continue
        if parsed is not None:
            return parsed, why
        reasons.append(why)
    return None, " | ".join(reasons) or "nenhum provedor disponível"
```
Depois, troque as 3 chamadas de `_call_gemini(` por `_call_ai(` nestas linhas:
- `generate()` — gemini.py:295: `parsed, reason = _call_gemini(prompt, _SCHEMA, 0.7)`
- `generate_loja()` — gemini.py:484: `parsed, reason = _call_gemini(prompt, _LOJA_SCHEMA, 0.6)`
- `generate_ads()` — gemini.py:663: `parsed, reason = _call_gemini(prompt, _ADS_SCHEMA, 0.6)`

Adicione também um health-check usado pela verificação:
```python
def _ai_health() -> dict:
    return {"order": _PROVIDER_ORDER,
            "claude_key": bool(_ANTHROPIC_KEY), "gemini_key": bool(_KEY),
            "claude_model": _CLAUDE_MODEL}
```

**Verify**: `grep -n "_call_ai(" collector/gemini.py` → 3 ocorrências (uma por função).
`grep -n "_call_gemini(" collector/gemini.py` → só a **definição** (linha ~219), nenhuma chamada nas 3 funções.

### Step 4: Garantir compatibilidade do `_source` com o front-end

O front-end decide o selinho "IA · Gemini" vs "IA · fallback" assim
(`web/app-organico.js:179`, `web/app-loja.js:247`, `web/app-anuncios.js:376`):
```js
ai._source && String(ai._source).startsWith('gemini') ? 'IA · Gemini' : 'IA · fallback'
```
Com Claude, `_source` vira `"claude:..."` → o selinho mostraria "IA · fallback"
mesmo num sucesso. Corrija os 3 arquivos para reconhecer ambos os provedores:
```js
const src = String(ai._source || '');
const label = src.startsWith('claude') ? 'IA · Claude'
            : src.startsWith('gemini') ? 'IA · Gemini' : 'IA · fallback';
```
Aplique nos 3 pontos (badge do orgânico em `renderAI` linha 179; `ret-ai-badge`
linha 234; loja `loja-ai-badge` linha 247; ads `ads-ai-badge` linha 376).
> Estes 4 pontos de front estão DENTRO do escopo deste plano (são só o rótulo do
> selinho — não confunda com lógica de dados).

**Verify**: `grep -rn "IA · Claude" web/` → ao menos 3 ocorrências.

### Step 5: Preservação entre provedores em `collect.py`

`collect.py:560-568` preserva o último diagnóstico real quando o run cai no
fallback, checando `str(prev_ai.get("_source","")).startswith("gemini")`. Amplie
para aceitar Claude também:
```python
        if (ai_sections.get("_source") == "fallback"
                and str(prev_ai.get("_source", "")).startswith(("gemini", "claude"))
                and prev_ai.get("diagnostico") and prev_ai.get("recomendacoes")):
```
> Este é o único ponto de `collect.py` em escopo.

**Verify**: `cd collector && uv run python -c "import collect"` → exit 0.

## Test plan

Não há suíte de testes no repo (verificado: `collector/pyproject.toml` não declara
`pytest`). Crie um teste mínimo `collector/test_provider.py`:
- testa que `gemini._call_ai` com `AI_PROVIDER_ORDER="gemini"` e sem chaves devolve `(None, motivo)`;
- testa que `_PROVIDER_ORDER` default é `["claude", "gemini"]`;
- testa que o parser de Claude lida com texto cercado por ```json.
Rode: `cd collector && uv run python test_provider.py` → imprime `OK` e exit 0
(use `assert` + um `print("OK")` no final; sem framework — segue o estilo lazy do repo).

## Done criteria

- [ ] `cd collector && uv run python -c "import gemini, collect"` → exit 0
- [ ] `grep -n "_call_ai(" collector/gemini.py` → 3 chamadas
- [ ] `grep -c "ANTHROPIC_API_KEY" collector/.env .github/workflows/daily.yml` → ≥1 cada
- [ ] `grep -rn "IA · Claude" web/` → ≥3
- [ ] `cd collector && uv run python test_provider.py` → `OK`, exit 0
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] Linha de status atualizada em `plans/README.md`

## STOP conditions

Pare e reporte se:
- O código em "Current state" não casar com o vivo (drift).
- A API Anthropic devolver erro de schema/modelo persistente (ex.: 404 model) —
  pode ser id de modelo errado; **não** invente outro id, reporte.
- A resposta do Claude vier sistematicamente sem JSON parseável após 2 ajustes
  razoáveis (considere usar `tools`/`tool_choice` para forçar JSON e reporte que
  fez isso).
- Você descobrir que precisa tocar os prompts/schemas para o Claude funcionar —
  pare e reporte (era para reaproveitá-los).

## Maintenance notes

- Para A/B testar provedores: setar `AI_PROVIDER_ORDER=gemini,claude` no `.env`
  inverte a ordem sem código.
- `_source` agora pode ser `claude:*`, `gemini:*` ou `fallback` — qualquer código
  novo que cheque o provedor deve aceitar os 3.
- Custo: Claude Opus é mais caro que Gemini Flash; com o agendamento 3×/dia (Plan
  003) isso multiplica. Se o custo pesar, troque `CLAUDE_MODEL` para Sonnet/Haiku.
- Revisor deve checar: o fallback factual continua intacto (painel nunca vazio).
