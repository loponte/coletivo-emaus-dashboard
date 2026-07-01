# Plan 033: Sistema de Metas de Venda — cards pré-gerados (histórico 4 anos + estoque), semanal, adiantado/atrasado, ações→tarefas

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- collector/loja_api.py collector/loja_analyze.py collector/llm.py collector/collect.py web/app-gestao.js`
> Confirme que o Plano 027 (IA via Claude Code / `--emit-ai`/`--apply-ai`) landou.
> Em divergência com os excertos, trate como STOP.

## Status

- **Priority**: P2 (🟠 — reunião nº 4, fecha o "ponto zero")
- **Effort**: L
- **Risk**: MED (novo cálculo de série histórica + novo bloco de IA)
- **Depends on**: plans/027 (geração de IA local), plans/019 (pedidos com situação/pago)
- **Category**: feature / direction
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

A reunião: o Claude analisa o **histórico** e cria uma **meta mensal para 2026 (jul→dez)**,
diz se o ano está **adiantado ou atrasado** vs. anos anteriores, ancora a meta no
**estoque atual** (unidades e R$), e **sugere ações de venda como tarefas** (desconto,
"compre 3", promoção). Regras cravadas: **faturamento só com pedidos aprovados/pagos**
(nunca pendente/cancelado); meta **semanal** (2–3 dias é pouco pra medir); e **não virar
chat** (queima token) — o Claude **pré-gera os cards** e o operador só troca filtros.
Decisões (2026-07-01): usar o **histórico disponível + estoque agora** e um **spike de
4 anos** no collector; a geração roda no **Claude Code (Max)** via `/painel-atualiza`.

## Current state

**Pedidos e situação** — o Plano 019 enriqueceu pedido com situação/pagamento;
`collector/loja_analyze.py` já computa `windows` (7/30/90d) e exclui cancelados de
receita (invariante do 019). **Não há** série histórica anual (2022→2025) nem bloco de meta.

**Coleta da LI** — `collector/loja_api.py` busca pedidos recentes (cache incremental,
até ~4000). **Não** volta anos por padrão.

**Estoque atual** — `loja_analyze` já monta `estoque` (zerado/baixo/parado) e o
`produtos_index`; o **valor em R$** e as **unidades** totais do estoque podem ser
derivados dali (verificar campos de preço/quantidade).

**IA local** (Plano 027): `collect.py --emit-ai` despeja prompts; `--apply-ai` injeta as
respostas nos JSON. Um novo prompt "metas" entra nesse mesmo handoff (Step 3).

**Front**: a aba de Metas será um card na Gestão (ou seção no topo de Vendas). O shell de
abas está no `app-gestao.js` (Plano 028).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe Py | `cd collector && uv run python -c "import loja_api, loja_analyze, llm, collect"` | exit 0 |
| Spike histórico | `cd collector && uv run collect.py --probe-loja` (auth) e o novo `--historico` | ver Step 1 |
| Ver meta no JSON | `jq '.metas' web/data/loja.json` | objeto com serie_anual/meta_mensal/estoque_valor |
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js` | exit 0 |

## Scope

**In scope**:
- `collector/loja_api.py` — spike/coleta de pedidos históricos (4 anos), com cache próprio.
- `collector/loja_analyze.py` — série anual/mensal de **faturamento pago**, valor de
  estoque (R$ e unidades), e o esqueleto do bloco `metas` (números, sem texto de IA).
- `collector/llm.py` — `build_metas(loja_body) -> (prompt, schema, cache_prefix)` e a
  geração via o handoff do Plano 027 (novo `id: "metas"` no `--emit-ai`/`--apply-ai`).
- `web/app-gestao.js` — render dos cards de meta (mensal + semanal + adiantado/atrasado +
  tarefas sugeridas).
- `plans/README.md` — status.

**Out of scope**:
- Chat/pergunta ao vivo sobre metas (proibido pela reunião — só cards pré-gerados).
- Sistema de tarefas completo com estado (as ações aparecem como cards; a fila de
  "Ações ignoradas" é do Plano 034 — reuse quando existir).

## Git workflow

- Branch: `advisor/033-metas-de-venda`
- Commits `feat(collector):`/`feat(gestao):`.
- Sem push/PR sem o operador.

## Steps

### Step 1: SPIKE — quanto de histórico a LI devolve (alvo: 4 anos)

Adicione `collect.py --historico [ANOS]` (default 4) que chama uma função nova em
`loja_api.py` para paginar pedidos por data para trás (ex. `pedido/?desde=YYYY-01-01`),
respeitando rate limit, gravando num cache próprio `collector/data/loja_historico.json`.
Rode e meça: quantos meses/anos vieram de fato.

**STOP** — decisão:
- Se a LI devolver ≥ ~2 anos → siga com o que veio (a decisão foi "o que temos + 4 anos alvo").
- Se devolver praticamente nada além do recente (401/limite duro) → **PARE** e reporte:
  a meta usará só o histórico recente + estoque; marque o alvo de 4 anos como
  pendência da API (não invente números históricos).

**Verify**: `cd collector && uv run collect.py --historico 4 && jq 'length' data/loja_historico.json` → número de pedidos > 0; log imprime o intervalo de datas coberto.

### Step 2: Série de faturamento PAGO + valor de estoque (só números)

Em `loja_analyze.py`, a partir do histórico, monte:
- `serie_mensal`: faturamento por mês/ano, **somando só pedidos pagos/aprovados**
  (exclua pendente **e** cancelado — invariante do Plano 019). Reuse a mesma lógica de
  "situação conta como venda" do 019 (não recrie).
- `serie_anual`: total por ano (2022→2025 conforme o Step 1) + jan→jun/2026.
- `estoque_valor`: `{unidades, reais}` do estoque atual (soma de quantidade e
  quantidade×preço dos produtos ativos).
- `forca_periodo`: marcadores dos períodos do mês (1–10 forte, 11–20 médio, 21–30 fraco)
  e sazonalidade (Out/Nov/Dez fortes) — como **contexto** para a IA, não como decisão.

Grave tudo num bloco `metas` (só números) no `loja.json`.

**Verify**: `jq '.metas | {serie_anual, estoque_valor}' web/data/loja.json` → números
plausíveis; um mês pago conferido à mão bate com a soma dos pedidos pagos daquele mês.

### Step 3: Geração da narrativa/ações via Claude Code (handoff do Plano 027)

Adicione `build_metas(loja_body)` em `llm.py` (prompt + schema): pede ao Claude, ancorado
em `metas` (números do Step 2), para produzir:
- `meta_mensal_2026` (jul→dez) — valor por mês, justificado no histórico + estoque + sazonalidade;
- `meta_semanal` — desdobramento da meta do mês corrente em semanas;
- `situacao_ano` — "adiantado/atrasado" vs. anos anteriores, com o número;
- `acoes[]` — tarefas de venda concretas (desconto/compre-3/promoção) ancoradas em
  produtos parados e clientes inativos, cada uma com `titulo`, `detalhe`, `impacto`.

Ligue no handoff do Plano 027: em `--emit-ai`, adicione a entrada `id:"metas"`; em
`--apply-ai`, injete a resposta em `loja.json` sob `.ai.metas` (ou `.metas.ai`).
**Regra**: os **números** vêm do collector (Step 2); a IA só **interpreta e sugere** —
nunca inventa faturamento.

**Verify**: `uv run collect.py --emit-ai data/ai_prompts.json && jq 'map(.id)' data/ai_prompts.json` inclui `"metas"`.

### Step 4: Cards de meta na Gestão

No `app-gestao.js`, renderize os cards (numa seção de Metas — aba própria ou topo de
Vendas): meta mensal, meta semanal, selo "adiantado/atrasado", valor de estoque, e a
lista de **ações sugeridas** como cards de tarefa. Sem chat/entrada de texto (só leitura
+ troca de filtros). Reuse `brl`/`nf`/`coloredTag`/`mkChart` (para a série anual).

**Verify**: logado, os cards aparecem com números do `metas` e o texto do `.ai.metas`;
sem nenhum campo de chat.

## Test plan

- Sem suíte formal. Verificação: `jq` no `loja.json` + conferência à mão de 1 mês pago.
- `assert` mínimo em `collector/test_metas.py`: soma de `serie_mensal` de um mês = soma
  dos pedidos pagos daquele mês no `loja_historico.json`.

## Done criteria

- [ ] `import loja_api, loja_analyze, llm, collect` ok; `node --check web/app-gestao.js` ok
- [ ] `--historico 4` popula `loja_historico.json` (ou STOP documentado se a LI não deixar)
- [ ] `.metas` tem `serie_anual`, `serie_mensal` (só pago), `estoque_valor`
- [ ] `build_metas` entra no handoff do 027 (`id:"metas"`); `.ai.metas` preenchido pelo apply
- [ ] Cards de meta renderizam (mensal/semanal/adiantado-atrasado/ações), sem chat
- [ ] Faturamento nunca inclui pendente/cancelado
- [ ] `git status` sem arquivos fora do escopo; status em `plans/README.md`

## STOP conditions

- Drift nos excertos — pare.
- LI não devolve histórico útil (Step 1) — pare, meta usa só o recente, reporta.
- A IA precisar inventar número de faturamento — pare (números só do collector).
- Verificação falha 2× após conserto.

## Maintenance notes

- A regra "só pago conta" é a mesma do Plano 019 — reuse, não duplique.
- As `acoes[]` de meta podem alimentar as "Ações Pendentes" (Plano 034) — quando o 034
  existir, considere unificar a fila e o botão Ignorar.
- Revisor: confira que a IA não escreveu faturamento fora dos números do collector.
- O spike de 4 anos pode ser lento (paginação); rode fora do horário de pico.
