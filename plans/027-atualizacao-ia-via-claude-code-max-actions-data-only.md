# Plan 027: Atualização diária gera a IA no Claude Code (plano Max), não na API — Actions vira data-only

> **Executor instructions**: Siga passo a passo. Rode cada comando de verificação
> e confirme o resultado esperado antes de seguir. Em qualquer "STOP condition",
> pare e reporte — não improvise. Ao terminar, atualize a linha de status deste
> plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- collector/collect.py collector/llm.py .github/workflows/daily.yml`
> Se algum arquivo em escopo mudou desde este plano, compare os excertos de
> "Current state" com o código vivo antes de prosseguir; em divergência, trate
> como STOP condition.

## Status

- **Priority**: P1 (custo — libera o orçamento de API para o bot de WhatsApp)
- **Effort**: L
- **Risk**: MED (muda o pipeline diário; um erro pode congelar a IA do painel, mas nunca os números)
- **Depends on**: none
- **Category**: dx / migration
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

Hoje a atualização do painel roda **3×/dia no GitHub Actions** chamando a **API
Claude paga** (`collector/collect.py` → `llm.py`). A reunião de 30/06 decidiu
baratear isso; o operador foi além: **mover a geração de IA para o Claude Code no
Mac dele (plano Max, sem custo por token)** e **reservar a API só para o bot de
WhatsApp** (fora de escopo aqui). A boa notícia: o `collect.py` **já separa dados
de IA** (flag `--no-ai`) — a coleta de números (Instagram/Meta/Loja Integrada) usa
APIs próprias e é **de graça**; só **3 chamadas** queimam a API Claude. Depois deste
plano: (1) o Actions roda 1×/dia em modo **data-only** (números sempre frescos,
zero API, mesmo com o Mac desligado); (2) um comando local `/painel-atualiza`
deixa o **Claude Code** gerar as 3 seções de IA no plano Max e sobe pro site.

Decisões já tomadas com o operador (2026-07-01):
- **Fallback quando o Mac está off** = Actions **data-only** (`--no-ai`), 1×/dia.
- **Disparo local** = **skill manual** `/painel-atualiza` (o operador roda quando quiser).

## Current state

**As 3 (e únicas) chamadas à API Claude** passam por um choke-point único,
`_call_claude` em `collector/llm.py:242`, sempre via `_call_ai` (`llm.py:315`):

- `llm.generate(analysis_windows, profile, demographics)` — `llm.py:329`, chamada em
  `collect.py:555` (orgânico: `por_janela` diag+recs, `roteiros`, `retencao_video`).
  Schema `_SCHEMA_V2` (`llm.py:113`), `cache_prefix=_VOZ` (`llm.py:184` — a voz do Tom).
- `llm.generate_loja(loja_body)` — `llm.py:583`, chamada em `collect.py:318`
  (loja: `por_janela` diag+recs de venda). Schema `_LOJA_SCHEMA_V2` (`llm.py:532`).
- `llm.generate_ads(ads_body, org_ctx)` — `llm.py:769`, chamada em `collect.py:479`
  (anúncios). Schema `_ADS_SCHEMA` (`llm.py:675`), `cache_prefix=_VOZ`.

O prompt de cada uma é montado DENTRO da própria `generate*()` (concatenação de
`_SYSTEM`/`_LOJA_SYSTEM`/`_ADS_SYSTEM` + os payload builders `_payload` `llm.py:189`,
`_loja_payload_win` `llm.py:565`, `_ads_payload` `llm.py:744` + instruções). Ex.
`generate()` (`llm.py:329-367`) termina com `parsed, reason = _call_ai(prompt, _SCHEMA_V2, 0.7, cache_prefix=_VOZ)`.

**`--no-ai` já existe e faz o certo** (`collect.py:498`): pula a geração e
**preserva o bloco `ai` anterior** do `dashboard.json` (`collect.py:594-599`);
`run_loja(no_ai=True)`/`run_ads(no_ai=True)` idem. Ou seja, `--no-ai` = números
frescos + IA intacta do último run, **sem tocar a API**.

**Lógica de merge que NÃO pode se perder** (roda hoje em `collect.py:559-593`):
- roteiros autorais do Claude são preservados entre runs (`_roteiros_author == "claude"`);
- se o run cai no fallback, mantém o último diag/recs REAL.
Qualquer caminho novo de aplicação de IA deve **reusar** essa lógica.

**Workflow diário** `.github/workflows/daily.yml`:
- cron 3×/dia (`daily.yml:6` → `"30 9,15,21 * * *"`);
- passo de coleta `daily.yml:35-48` roda `uv run collect.py` com `ANTHROPIC_API_KEY`
  (`daily.yml:41`) e `CLAUDE_MODEL` (`daily.yml:42`) no env;
- commit `if: always()` (`daily.yml:54-65`) → `git push` → dispara o `deploy.yml`
  (push em `web/**` → HostGator). O deploy é **de graça** e continua igual.

**`.env` local** (`collector/.env`) tem `ANTHROPIC_API_KEY` — no fluxo local os novos
modos `--emit-ai`/`--apply-ai` **não chamam a API**, então a chave presente é inócua.

Convenções: helpers de coleta em `collect.py` usam `_write_json` (`collect.py:283`);
saída em `web/data/{dashboard,loja,ads}.json`. Python roda via `uv` (`pyproject.toml`,
sem pytest — verificação é `assert`/`jq`/`node --check` no estilo do repo).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe/import | `cd collector && uv run python -c "import collect, llm"` | exit 0, sem traceback |
| Coleta data-only | `cd collector && uv run collect.py --no-ai` | escreve os 3 JSON, log "fonte:" ausente, sem chamada Claude |
| Emitir prompts | `cd collector && uv run collect.py --emit-ai data/ai_prompts.json` | cria `data/ai_prompts.json` com 3 entradas; **nenhuma** chamada à API |
| Aplicar respostas | `cd collector && uv run collect.py --apply-ai data/ai_answers.json` | reescreve `.ai` dos 3 JSON; `_source` = `claude:code-max` |
| Ver o JSON | `jq '.ai._source' web/data/dashboard.json` | `"claude:code-max"` após apply |

## Scope

**In scope**:
- `collector/llm.py` — extrair os 3 prompt-builders (refactor sem mudar saída da API).
- `collector/collect.py` — adicionar os modos `--emit-ai <path>` e `--apply-ai <path>`.
- `.github/workflows/daily.yml` — cron 1×/dia + `--no-ai` + remover `ANTHROPIC_API_KEY`/`CLAUDE_MODEL` do passo.
- `dashboard/.claude/skills/painel-atualiza/SKILL.md` (criar) — a skill `/painel-atualiza`.
- `plans/README.md` — status.

**Out of scope** (NÃO toque):
- `.github/workflows/deploy.yml` — o deploy por push continua igual; não mexer.
- A **API path** (`_call_claude` chamando a Anthropic) — deve continuar funcionando
  igual para quem ainda rodar `collect.py` sem `--no-ai`/`--emit-ai` (ex. emergência).
  Este plano **adiciona** caminhos, não remove o antigo.
- Qualquer coisa do bot de WhatsApp (é a fase 🟢 futura; a API fica reservada pra ele).

## Git workflow

- Branch: `advisor/027-ia-claude-code-max`
- Um commit por passo lógico; estilo conventional commit (ver `git log`: `feat:`, `chore:`).
- Não faça push nem PR a menos que o operador peça (o operador roda o deploy).

## Steps

### Step 1: Extrair os 3 prompt-builders em `llm.py` (refactor puro)

Para cada uma das 3 `generate*()`, mova a **construção do prompt** para uma função
`build_*()` que devolve `(prompt, schema, cache_prefix)`, e faça a `generate*()`
chamar o builder e depois `_call_ai`. **A saída para a API deve ficar byte-idêntica**
(mesma string de prompt, mesmo schema, mesmo cache_prefix).

Alvos:
- `build_organico(analysis_windows, profile, demographics) -> (prompt, _SCHEMA_V2, _VOZ)`
  — extrai o corpo de `generate()` (`llm.py:333-365`); `generate()` vira: `prompt, schema, cp = build_organico(...); parsed, reason = _call_ai(prompt, schema, 0.7, cache_prefix=cp); return parsed or _fallback_v2(...)`.
- `build_loja(loja_body) -> (prompt, _LOJA_SCHEMA_V2, "")` — de `generate_loja()` (`llm.py:586-597`).
- `build_ads(ads_body, org_ctx) -> (prompt, _ADS_SCHEMA, _VOZ)` — de `generate_ads()`.

**Verify**: `cd collector && uv run python -c "import llm; p,s,c=llm.build_loja({}); assert isinstance(p,str) and isinstance(s,dict); print('ok')"` → imprime `ok`.

### Step 2: `collect.py --emit-ai <path>` — coleta sem API + despeja os 3 prompts

Adicione `ap.add_argument("--emit-ai", metavar="PATH")` (perto de `collect.py:498`).
Quando `args.emit_ai` estiver setado, o comportamento é **igual a `--no-ai`** (força
`args.no_ai = True` para preservar a IA anterior e nunca chamar a API) **e**, logo
após montar cada `*_body`/`analysis`, acumula uma entrada:

```python
emit = []   # cada item: {"id","instrucoes","voz","schema","dados_ja_calculados"}
# organico (após analyze, em main()):
p, s, cp = llm.build_organico(analysis["windows"], profile, demographics)
emit.append({"id": "organico", "instrucoes": p, "voz": cp, "schema": s})
# loja (dentro de run_loja, quando emit ligado): idem com build_loja(body)
# ads  (dentro de run_ads):                      idem com build_ads(body, org_ctx)
# ao fim: Path(args.emit_ai).write_text(json.dumps(emit, ensure_ascii=False, indent=2))
```

Passe o caminho de emit para `run_loja`/`run_ads` (parâmetro `emit_to: list | None`).
O `id` identifica em qual `.ai` a resposta entra depois.

**STOP** se `build_*` exigir dado que não está em escopo em `main`/`run_loja`/`run_ads` —
todos os objetos (`analysis`, `profile`, `demographics`, `body`, `org_ctx`) já existem
ali (ver `collect.py:524-556`, `303-328`, `444-479`); se não existirem, pare e reporte.

**Verify**: `cd collector && uv run collect.py --emit-ai data/ai_prompts.json && jq 'map(.id)' data/ai_prompts.json` → `["organico","loja","ads"]` (a ordem pode variar; os 3 devem estar presentes). Confirme no stderr que **não** houve chamada Claude (nenhum log `IA[claude]` nem `fonte: claude:`).

### Step 3: `collect.py --apply-ai <path>` — injeta as respostas nos 3 JSON (reusa o merge)

Adicione `ap.add_argument("--apply-ai", metavar="PATH")`. Quando setado, **não coleta
nada**: carrega os 3 JSON de `web/data/`, e para cada entrada `{id, ai}` do arquivo de
respostas, substitui o bloco `.ai` (organico→`dashboard.json`, loja→`loja.json`,
ads→`ads.json`), **carimbando** `ai["_source"] = "claude:code-max"`, e **reusa a
preservação de roteiros** (`collect.py:566-576`): se o `.ai` anterior tinha
`_roteiros_author=="claude"` e o novo não traz roteiros, mantém os anteriores; se o
novo traz roteiros, marca `_roteiros_author="claude"`. Grave com `_write_json`.

Valide cada resposta contra o schema mínimo antes de gravar (chaves esperadas por id:
organico→`por_janela`+`roteiros`+`retencao_video`; loja→`por_janela`; ads→as chaves de
`_ADS_SCHEMA`). Resposta faltando chave obrigatória → **STOP** e reporta (não grava lixo).

**Verify**: crie um `data/ai_answers.json` de teste com um `por_janela` mínimo para
`organico`, rode `uv run collect.py --apply-ai data/ai_answers.json`, e
`jq '.ai._source' ../web/data/dashboard.json` → `"claude:code-max"`.

### Step 4: `daily.yml` vira data-only, 1×/dia, sem chave da API

- cron: `daily.yml:6` de `"30 9,15,21 * * *"` para `"30 9 * * *"` (1×/dia, 06:30 BRT).
- comentário do cron (`daily.yml:5`): ajuste para "1× ao dia".
- passo de coleta (`daily.yml:48`): `run: uv run collect.py --no-ai`.
- **remova** as linhas `ANTHROPIC_API_KEY:` (`daily.yml:41`) e `CLAUDE_MODEL:` (`daily.yml:42`)
  do `env:` desse passo — sem a chave, mesmo um `collect.py` sem `--no-ai` não gastaria API.
- **Não** mexa no commit nem no deploy (`daily.yml:54-88`).

**Verify**: `grep -n "no-ai" .github/workflows/daily.yml` → mostra o `--no-ai`;
`grep -c "ANTHROPIC_API_KEY" .github/workflows/daily.yml` → `0`;
`grep -n "cron" .github/workflows/daily.yml` → uma única janela `30 9 * * *`.

### Step 5: Criar a skill `/painel-atualiza`

Crie `dashboard/.claude/skills/painel-atualiza/SKILL.md` com frontmatter
`name: painel-atualiza` e uma `description` que dispare em "atualizar painel",
"gerar recomendações do painel", "rodar a IA do painel". O corpo orquestra, em ordem:

1. `cd collector && uv run collect.py --emit-ai data/ai_prompts.json`
   (refresca números; despeja os 3 prompts; **zero API**).
2. **O Claude Code lê `collector/data/ai_prompts.json`** e, para cada entrada, gera a
   resposta JSON seguindo `instrucoes` + `voz` e casando `schema` — **na voz do Tom**
   (a `voz` já vem no arquivo; pode reforçar lendo `collector/narracoes_recentes.md`).
   Escreve tudo em `collector/data/ai_answers.json` no formato `[{id, ai}, ...]`.
3. `cd collector && uv run collect.py --apply-ai data/ai_answers.json`
   (injeta as respostas nos 3 JSON, `_source=claude:code-max`).
4. Mostra ao operador um resumo (quantas recomendações/roteiros por seção) e
   **pergunta antes de subir**. Se aprovado:
   `git add web/data/dashboard.json web/data/loja.json web/data/ads.json && git commit -m "chore: IA do painel via Claude Code ($(date +%F))" && git push`
   (o push dispara o `deploy.yml` → HostGator, de graça).

Deixe explícito na SKILL.md: **não** usar a API Claude aqui (é o plano Max); os
comandos `--emit-ai`/`--apply-ai` já garantem isso. A skill pode usar MCPs/skills
disponíveis (ex. `claude-mem` para contexto, skills de voz da marca) na geração.

**Verify**: `test -f .claude/skills/painel-atualiza/SKILL.md && head -5 .claude/skills/painel-atualiza/SKILL.md` → mostra o frontmatter com `name: painel-atualiza`.

### Step 6: Ensaio ponta-a-ponta (local, sem push)

`cd collector && uv run collect.py --emit-ai data/ai_prompts.json`, gere manualmente
um `data/ai_answers.json` mínimo (1 bloco por id), `uv run collect.py --apply-ai data/ai_answers.json`,
e confirme os 3 `_source`. Isto valida o handoff sem depender do Claude Code.

**Verify**: `for f in dashboard loja ads; do jq -r '.ai._source' ../web/data/$f.json; done` → três linhas `claude:code-max`.

## Test plan

- Sem suíte formal (o repo não tem pytest — ver `plans/README.md`).
- Check de fumaça em `collector/test_provider.py` já existe; **adicione** um bloco
  `assert` num novo `collector/test_handoff.py` que: (a) `import llm; build_loja({})`
  devolve `(str, dict, str)`; (b) simula apply com um answers mínimo num tmpdir e
  confere `_source=="claude:code-max"`. Rode: `cd collector && uv run python test_handoff.py` → sem `AssertionError`.

## Done criteria

- [ ] `cd collector && uv run python -c "import collect, llm"` exit 0
- [ ] `uv run collect.py --emit-ai data/ai_prompts.json` cria arquivo com ids `organico/loja/ads`, sem chamada Claude
- [ ] `uv run collect.py --apply-ai data/ai_answers.json` grava `_source=claude:code-max` nos 3 JSON
- [ ] `grep -c ANTHROPIC_API_KEY .github/workflows/daily.yml` == 0 e cron == `30 9 * * *` e passo usa `--no-ai`
- [ ] `dashboard/.claude/skills/painel-atualiza/SKILL.md` existe com `name: painel-atualiza`
- [ ] Caminho antigo intacto: `grep -n "_call_ai" collector/llm.py` ainda mostra as 3 chamadas
- [ ] `git status` não mostra arquivos fora do escopo
- [ ] linha de status atualizada em `plans/README.md`

## STOP conditions

- Os excertos de "Current state" não batem com o código (drift) — pare e reporte.
- `build_*` exigiria dado indisponível em `main`/`run_loja`/`run_ads` — pare.
- Uma verificação falha 2× após tentativa razoável de conserto.
- Você perceber que o modo `--apply-ai` re-coleta dados (não deve — apply é só merge).
- A remoção da chave no `daily.yml` fizer um `collect.py` sem `--no-ai` **gerar erro
  fatal** em vez de cair no fallback (a coleta data-only deve seguir sã).

## Maintenance notes

- Se o formato de `_SCHEMA_V2`/`_LOJA_SCHEMA_V2`/`_ADS_SCHEMA` mudar, o `--emit-ai`
  (que despeja o schema) e a skill acompanham automaticamente — mas revise o validador
  de chaves do Step 3.
- O **prompt caching** (Plano 016) fica reservado ao bot de WhatsApp; não é usado aqui.
- Fase 2 possível (fora deste plano): `launchd` rodando `claude -p "/painel-atualiza"`
  num horário fixo (automação sem operador no loop) — o operador escolheu **manual** por ora.
- O que o revisor deve olhar: que a saída para a API **não mudou** no refactor do Step 1
  (byte-idêntica) e que `--apply-ai` **nunca** chama a API nem re-coleta.
