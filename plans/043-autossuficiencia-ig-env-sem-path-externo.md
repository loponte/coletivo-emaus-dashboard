# Plan 043: Autossuficiência do dashboard — token IG fresco no `collector/.env` + remover a dependência do path externo (`claude-instagram/.env`)

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
> **Você NÃO deve, em nenhum momento, imprimir, colar ou logar o VALOR de um token/segredo.**
> Trabalhe sempre por NOME de chave (ex.: `INSTAGRAM_ACCESS_TOKEN`), nunca pelo valor.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat b170921..HEAD -- collector/ig_api.py collector/ads_api.py collector/loja_api.py collector/llm.py`
> Em divergência com os excertos file:line abaixo, trate como STOP.

## Status

- **Priority**: P1 (pedido do operador 2026-07-03 — "trazer tudo pra dentro da pasta do dashboard")
- **Effort**: S
- **Risk**: LOW (a `collector/.env` **já tem precedência** hoje — `33a885d`; a mudança só remove um fallback já secundário)
- **Depends on**: nada (relaciona-se ao Plano 027, que deixou o token IG expirado como pendência aberta)
- **Category**: dx / hardening / autossuficiência
- **Planned at**: commit `b170921`, 2026-07-03

## Why this matters

O operador pediu para **tornar o `dashboard/` 100% autossuficiente**: nada de depender de
arquivo **fora** da pasta. Diagnóstico já feito (registrado em `plans/README.md`, seção
"Autocontenção (pedido do operador 2026-07-03)"): o **único** acoplamento a algo fora de
`dashboard/` é o coletor Python ler `../claude-instagram/.env` como **fallback** de
credenciais. Duas frentes, ambas pequenas e seguras:

1. **Token IG fresco em `collector/.env`.** O token do Instagram em `claude-instagram/.env`
   **está expirado** (erro Graph `code 190`) — é a pendência aberta do Plano 027
   (ver `plans/README.md`, linha do Plano 027: *"token em `claude-instagram/.env` está
   expirado (190); definir onde o novo token vive"*). A resposta deste plano: o token vive
   **em `collector/.env`** (chave `INSTAGRAM_ACCESS_TOKEN`), que **já tem precedência**. Sem
   um token válido ali, o `--emit-ai` do Orgânico (skill `/painel-atualiza`) e a coleta
   diária de números do Instagram falham.
2. **Remover a dependência do caminho externo no código.** Quatro módulos do coletor montam
   `../claude-instagram/.env` como candidato de `.env`. Depois deste plano, **`collector/.env`
   é a ÚNICA fonte** (o fallback externo é removido). Em produção/GitHub Actions o
   `collector/.env` **não existe** (é gitignored) → o coletor cai nos **secrets do ambiente**
   (OS env), que é o comportamento correto e **não muda**.

**NÃO** mover a pasta `claude-instagram/` — é ferramenta própria, com git próprio; movê-la
quebra **ELA**. Este plano só corta a *leitura* que o dashboard faz dela.

## Current state (excertos file:line — da leitura do código vivo)

As credenciais IG **já vêm de `collector/.env` com precedência** (`33a885d`). A mudança é
cirúrgica: em cada módulo, tirar o candidato `claude-instagram/.env` da lista de `.env`.

**`collector/ig_api.py:17-30`** — claude-instagram/.env é candidato 1, `collector/.env` é o
último, e `override=True` faz o último (dashboard) vencer *quando preenchido*:

```python
# --- Localiza as credenciais reutilizando o .env de claude-instagram -----------
_HERE = Path(__file__).resolve()
# .../Estrutura/dashboard/collector/ig_api.py  ->  .../Estrutura
_ESTRUTURA = _HERE.parents[2]
_ENV_CANDIDATES = [
    _ESTRUTURA / "claude-instagram" / ".env",
    _HERE.parent / ".env",
]
# claude-instagram/.env é fallback; o collector/.env (dashboard) tem precedência quando
# preenchido — mantém as credenciais dentro do dashboard (consolidação, 2026-07-01).
# override=True + collector/.env por último na lista → o valor do dashboard vence.
for _cand in _ENV_CANDIDATES:
    if _cand.exists():
        load_dotenv(_cand, override=True)
```

> ⚠️ **Sutileza importante** (por que o token fresco é obrigatório): como o `ig_api.py` usa
> `override=True` e carrega `claude-instagram/.env` **antes**, se `collector/.env` **não**
> tiver `INSTAGRAM_ACCESS_TOKEN`, o valor **expirado** do claude-instagram é o que fica. Por
> isso o Step 1 (token fresco em `collector/.env`) vem antes de mexer no código.

**`collector/ig_api.py:32-33`** — os `getenv` que consomem o token:
```python
IG_ID = os.getenv("INSTAGRAM_BUSINESS_ID")
TOKEN = os.getenv("INSTAGRAM_ACCESS_TOKEN")
```

**`collector/ig_api.py:50-55`** — a mensagem de erro ainda aponta para o arquivo externo:
```python
def _check_creds() -> None:
    if not IG_ID or not TOKEN:
        raise IGError(
            "Credenciais não encontradas. Verifique claude-instagram/.env "
            "(INSTAGRAM_BUSINESS_ID / INSTAGRAM_ACCESS_TOKEN)."
        )
```

**`collector/ads_api.py:20-24`** — `collector/.env` primeiro, externo depois, `override=False`
(`collector/.env` vence; e o OS env vence os dois — caminho dos Actions):
```python
_HERE = Path(__file__).resolve()
_ESTRUTURA = _HERE.parents[2]
for _cand in (_HERE.parent / ".env", _ESTRUTURA / "claude-instagram" / ".env"):
    if _cand.exists():
        load_dotenv(_cand, override=False)
```

**`collector/loja_api.py:31-37`** — mesmo padrão do ads:
```python
_HERE = Path(__file__).resolve()
_ESTRUTURA = _HERE.parents[2]
# Carrega .env do collector e, como reserva, o de claude-instagram (sem 'break':
# queremos as duas fontes, mas variáveis já definidas no ambiente têm precedência).
for _cand in (_HERE.parent / ".env", _ESTRUTURA / "claude-instagram" / ".env"):
    if _cand.exists():
        load_dotenv(_cand, override=False)
```

**`collector/llm.py:17-26`** — mesmo padrão (a chave é `ANTHROPIC_API_KEY`):
```python
_HERE = Path(__file__).resolve()
_ESTRUTURA = _HERE.parents[2]  # .../Estrutura
# Carrega .env de várias fontes (sem 'break': agrega; variável já no ambiente tem
# precedência via override=False — no Actions a ANTHROPIC_API_KEY vem de Secrets).
for _cand in (
    _HERE.parent / ".env",                       # collector/.env (local)
    _ESTRUTURA / "claude-instagram" / ".env",     # credenciais reaproveitadas
):
    if _cand.exists():
        load_dotenv(_cand, override=False)
```

**Observações que sustentam a segurança da mudança:**
- `README.md:41` diz: *"As credenciais do IG são reaproveitadas de `../claude-instagram/.env`;
  Ads e Loja têm as próprias em `collector/.env`."* — ou seja, para **Ads/Loja** o candidato
  externo já era **inócuo** (aquelas chaves nem vivem em `claude-instagram/.env`).
- `.gitignore` bloqueia `.env` → em produção/Actions o `collector/.env` **não existe**; o
  coletor usa os **secrets** (`INSTAGRAM_ACCESS_TOKEN`, `ADS_ACCESS_TOKEN`, `ANTHROPIC_API_KEY`,
  etc.) via OS env. Manter `override=False` em ads/loja/llm preserva esse comportamento.
  Em `ig_api.py` o `override=True` também é seguro em Actions: o arquivo não existe lá, então
  nada sobrescreve o secret.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Recon: onde há acoplamento externo | `cd dashboard && grep -rn "claude-instagram\|_ESTRUTURA" collector/*.py` | só os 4 arquivos deste plano aparecem |
| Chave existe no `.env` (SEM ver o valor) | `cd dashboard && grep -c '^INSTAGRAM_ACCESS_TOKEN=' collector/.env` | `1` |
| Chaves presentes (só nomes) | `cd dashboard && grep -oE '^[A-Z_]+=' collector/.env` | lista de nomes; confira as chaves esperadas |
| Import dos módulos | `cd dashboard/collector && uv run python -c "import ig_api, ads_api, loja_api, llm; print('ok')"` | `ok`, sem traceback |
| Fumaça do token IG (perfil) | `cd dashboard/collector && uv run python -c "import ig_api; print(ig_api.profile().get('username'))"` | `coletivo_emaus` (token válido); `IGError ... (190)` = expirado |
| Coleta de fumaça, sem IA | `cd dashboard/collector && uv run collect.py --no-ai` | escreve os 3 JSON; sem erro fatal |
| Nenhuma menção externa restante | `cd dashboard && grep -rn "claude-instagram" collector/*.py` | **0 linhas** (após os edits) |
| Ver frescor do JSON | `cd dashboard && jq '.generated_at // .generated // ._generated_at' web/data/dashboard.json` | timestamp recente |

## Scope

**In scope:**
- `collector/.env` (arquivo LOCAL, gitignored) — o operador cola o **token IG fresco** na
  chave `INSTAGRAM_ACCESS_TOKEN` (Step 1). **O executor não escreve o valor**; só confirma,
  por nome de chave, que ele existe e valida com o smoke test.
- `collector/ig_api.py` — tornar `collector/.env` a ÚNICA fonte + corrigir a mensagem de erro.
- `collector/ads_api.py` — tornar `collector/.env` a ÚNICA fonte.
- `collector/loja_api.py` — tornar `collector/.env` a ÚNICA fonte.
- `collector/llm.py` — tornar `collector/.env` a ÚNICA fonte.
- `plans/README.md` — status do Plano 043 (e baixar a pendência do 027 sobre "onde o token vive").

**Out of scope (NÃO faça):**
- **Não** mover, apagar nem editar a pasta `claude-instagram/` (git e credenciais próprios).
- **Não** commitar `collector/.env` (é gitignored e contém segredos).
- **Não** trocar `override=True`↔`override=False` de nenhum módulo (preserva a precedência do
  OS env nos Actions). A única mudança é **remover o candidato externo** da lista.
- **Não** gerar o token na Meta nem publicar/rotacionar o secret do GitHub Actions — isso é
  **ação do operador** (ver "Ação do operador" abaixo). O código só passa a lê-lo de dentro.

## Ação do operador (fora do código — necessária para a coleta continuar de pé)

Estas duas ações são do operador; o executor **não** as faz (não tem como, e não deve tocar
em segredos):

1. **Gerar um token IG durável** e colá-lo em `collector/.env` na chave `INSTAGRAM_ACCESS_TOKEN`
   (uma linha, sem aspas: `INSTAGRAM_ACCESS_TOKEN=EAAG...`). Recomendação técnica (o próprio
   `ig_api.py:34-38` documenta): usar um **token de System User (Facebook Login /
   graph.facebook.com)**, que **não expira** com troca de senha — evita repetir esta dor.
   O nó continua sendo `INSTAGRAM_BUSINESS_ID` (já em `collector/.env`).
   > **NÃO CONFIRMADO**: *como/onde* o operador obtém o token (Meta Business Suite / System User)
   > não é definido aqui — é escolha do operador. O plano só fixa a **chave** e o **arquivo**.
2. **Atualizar o secret `INSTAGRAM_ACCESS_TOKEN` no GitHub Actions** (usado por `daily.yml`,
   ver `README.md:93`). Sem isso, a **coleta diária de números** do Instagram segue falhando
   com `code 190`, mesmo com o local corrigido. (O executor só registra este lembrete; não
   mexe em secrets.)

## Git workflow

- Branch: `advisor/043-autossuficiencia-ig-env`
- Commits pequenos, estilo conventional commit: `chore(collector):` / `fix(collector):`.
- **Sem push/PR** sem o operador.

## Steps

### Step 0: Recon — enumerar TODO acoplamento externo no coletor
Antes de editar, confirme que os 4 arquivos deste plano são **os únicos** que referenciam o
path externo (ninguém mais no coletor lê `claude-instagram/.env`):

```
cd dashboard && grep -rn "claude-instagram\|_ESTRUTURA" collector/*.py
```

**STOP** se aparecer **qualquer outro arquivo** além de `ig_api.py`, `ads_api.py`,
`loja_api.py`, `llm.py` — significa que há um 5º ponto de acoplamento fora do escopo deste
plano; **reporte antes de mudar** (não silencie um acoplamento não previsto).

**Verify**: a saída lista **apenas** os 4 arquivos esperados.

### Step 1: Garantir o token IG fresco em `collector/.env` (com o operador)
Confirme, **sem imprimir valores**, que a chave existe:

```
cd dashboard && grep -c '^INSTAGRAM_ACCESS_TOKEN=' collector/.env      # deve dar 1
cd dashboard && grep -c '^INSTAGRAM_BUSINESS_ID='  collector/.env      # deve dar 1
```

Se `INSTAGRAM_ACCESS_TOKEN` não existir ou estiver vazio, peça ao operador para colá-lo (ver
"Ação do operador", item 1). Então valide o **frescor** com o smoke test (usa `profile()`):

```
cd dashboard/collector && uv run python -c "import ig_api; print(ig_api.profile().get('username'))"
```

**STOP** se o smoke devolver `IGError ... (190)` (token inválido/expirado): o token colado
não está fresco — pare e reporte ao operador (ele precisa gerar outro). **Não** prossiga para
os edits de código com token expirado (você não conseguiria verificar o Step final).

**Verify**: o smoke imprime `coletivo_emaus` (ou o username correto da conta), sem erro 190.

### Step 2: `ig_api.py` — `collector/.env` como ÚNICA fonte + mensagem de erro correta
Substitua o bloco `ig_api.py:17-30` (excerto em "Current state") por uma leitura só do
`collector/.env`. O `_ESTRUTURA` deixa de ser usado neste arquivo — **remova-o** (confirme
com o Step 0 que ele não é usado em outro lugar de `ig_api.py`):

```python
# --- Credenciais do Instagram: SOMENTE collector/.env (dashboard autossuficiente, Plan 043) ---
_HERE = Path(__file__).resolve()
_ENV_FILE = _HERE.parent / ".env"
# collector/.env é a ÚNICA fonte. Em produção/Actions o arquivo não existe (gitignored) → o
# coletor usa os secrets do ambiente (OS env), que é o comportamento correto.
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=True)
```

E corrija a mensagem de `_check_creds()` (`ig_api.py:50-55`) para apontar ao arquivo certo:

```python
def _check_creds() -> None:
    if not IG_ID or not TOKEN:
        raise IGError(
            "Credenciais não encontradas. Verifique collector/.env "
            "(INSTAGRAM_BUSINESS_ID / INSTAGRAM_ACCESS_TOKEN)."
        )
```

**Verify**:
```
cd dashboard/collector && uv run python -c "import ig_api; print('ok', bool(ig_api.TOKEN), bool(ig_api.IG_ID))" 
cd dashboard && grep -c "claude-instagram" collector/ig_api.py     # deve dar 0
```
Espera-se `ok True True` e `0`.

### Step 3: `ads_api.py`, `loja_api.py`, `llm.py` — remover o candidato externo
Em cada um, troque a tupla de candidatos por uma leitura só do `collector/.env`, **mantendo
`override=False`** (preserva a precedência do OS env nos Actions) e **removendo `_ESTRUTURA`**
(fica órfão nos três — confira com o Step 0).

`ads_api.py:20-24` →
```python
_HERE = Path(__file__).resolve()
# collector/.env é a ÚNICA fonte (Plan 043); override=False → secrets do ambiente vencem (Actions).
_ENV_FILE = _HERE.parent / ".env"
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=False)
```

`loja_api.py:31-37` →
```python
_HERE = Path(__file__).resolve()
# collector/.env é a ÚNICA fonte (Plan 043); override=False → secrets do ambiente vencem (Actions).
_ENV_FILE = _HERE.parent / ".env"
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=False)
```

`llm.py:17-26` →
```python
_HERE = Path(__file__).resolve()
# collector/.env é a ÚNICA fonte (Plan 043); override=False → no Actions a ANTHROPIC_API_KEY
# vem dos Secrets (OS env) e vence.
_ENV_FILE = _HERE.parent / ".env"
if _ENV_FILE.exists():
    load_dotenv(_ENV_FILE, override=False)
```

> **Alternativa aceita pelo operador** (se preferir "manter só como último recurso"): em vez de
> apagar o candidato externo, deixe-o **comentado** logo abaixo (ex.:
> `# fallback histórico (desligado, Plan 043): _ESTRUTURA / "claude-instagram" / ".env"`).
> O padrão deste plano é **remover** (o operador quer tudo dentro do dashboard). Se comentar,
> **mantenha `_ESTRUTURA`** (senão o comentário fica inconsistente) — mas então o Done criteria
> do `grep "claude-instagram" == 0` não vale para o comentário; ajuste o critério para "nenhuma
> referência **ativa**".

**Verify**:
```
cd dashboard/collector && uv run python -c "import ads_api, loja_api, llm; print('ok')"
cd dashboard && grep -c "claude-instagram" collector/ads_api.py collector/loja_api.py collector/llm.py
```
Espera-se `ok` e `0` em cada arquivo (no padrão "remover").

### Step 4: Fumaça ponta-a-ponta lendo só de `collector/.env`
Com o token fresco (Step 1) e os edits (Steps 2–3), rode um `collect` data-only e confirme que
tudo coleta sem tocar em nada fora do dashboard:

```
cd dashboard/collector && uv run collect.py --no-ai
```

**STOP** se o Orgânico falhar com `code 190` (token) — isso indica que o token colado no Step 1
não é o que está sendo lido (ou expirou de novo): pare e reporte. **STOP** se algum módulo
lançar `IGError/LojaError/RuntimeError` mencionando credencial ausente — pode significar que
uma chave que só vivia em `claude-instagram/.env` sumiu; reporte qual chave.

**Verify**: o comando termina sem erro fatal e (re)escreve `web/data/dashboard.json`,
`web/data/loja.json`, `web/data/ads.json`. Confirme frescor:
`cd dashboard && jq '.generated_at // .generated // ._generated_at' web/data/dashboard.json`.

### Step 5: Atualizar `plans/README.md`
- Marque o **Plano 043** como DONE na tabela de status (adicione a linha se ainda não existir).
- Na linha do **Plano 027**, atualize a pendência aberta: *"token IG agora vive em
  `collector/.env` (Plan 043); operador deve manter o secret do Actions em dia"* — não apague o
  histórico, só reflita que o "onde o token vive" foi resolvido.

**Verify**: `cd dashboard && grep -n "043" plans/README.md` mostra a linha de status.

## Test plan

- Sem suíte formal (o repo não tem pytest — ver `plans/README.md`). Verificação por
  `import`/`grep`/`jq` + smoke da API, no estilo do projeto.
- Casos:
  - (a) **Imports** dos 4 módulos sobem sem traceback.
  - (b) **Token IG** válido: `ig_api.profile()` devolve o username, sem `code 190`.
  - (c) **Sem referência externa**: `grep -rn "claude-instagram" collector/*.py` = 0 linhas
    (padrão "remover").
  - (d) **Coleta data-only** (`collect.py --no-ai`) escreve os 3 JSON sem erro fatal.
  - (e) **Regressão Actions (raciocínio, não executável local)**: com `override` inalterado e o
    arquivo `.env` ausente, o coletor usaria os secrets do OS env — comportamento idêntico ao de
    hoje. Confirme por leitura que nenhum `override` foi trocado.

## Done criteria

- [ ] `grep -rn "claude-instagram" collector/*.py` → **0 linhas** (ou, na variante comentada,
      nenhuma referência **ativa**)
- [ ] `grep -rn "_ESTRUTURA" collector/*.py` → **0 linhas** (ou só onde legitimamente usado, se
      a variante comentada foi escolhida)
- [ ] `cd collector && uv run python -c "import ig_api, ads_api, loja_api, llm; print('ok')"` → `ok`
- [ ] `ig_api.profile().get('username')` retorna o username (token fresco, sem `code 190`)
- [ ] `uv run collect.py --no-ai` escreve os 3 JSON sem erro fatal, lendo só de `collector/.env`
- [ ] Mensagem de erro de `ig_api._check_creds()` cita `collector/.env` (não `claude-instagram/.env`)
- [ ] Nenhum `override=` foi alterado (só o candidato externo saiu da lista)
- [ ] `git status` sem arquivos fora do escopo (e **sem** `collector/.env` staged)
- [ ] `plans/README.md`: Plano 043 = DONE e pendência do 027 atualizada

## STOP conditions

- **Drift**: os excertos file:line não batem com o código vivo — pare e reporte.
- **5º ponto de acoplamento**: o Step 0 revela outro arquivo lendo `claude-instagram/.env`
  fora dos 4 previstos — pare e reporte (escopo).
- **Token expirado**: o smoke do Step 1/Step 4 devolve `code 190` — pare; o operador precisa
  gerar/colar um token válido antes de fechar o plano.
- **Chave sumida**: `collect.py --no-ai` acusa credencial ausente que antes vinha do
  `claude-instagram/.env` — pare e reporte **qual** chave (pode precisar ser copiada para
  `collector/.env` pelo operador).
- Uma verificação falha 2× após conserto razoável.

## Maintenance notes

- **Fonte única de verdade de credenciais do dashboard = `collector/.env`** (local) + os
  **secrets do GitHub Actions** (produção). Se um dia entrar um novo módulo no coletor, ele deve
  seguir o mesmo padrão: `load_dotenv(_HERE.parent / ".env", ...)` — **nunca** referenciar
  `claude-instagram/`.
- **Token durável evita a recorrência**: preferir um token de **System User** (não expira com
  troca de senha) para `INSTAGRAM_ACCESS_TOKEN`, como o `ig_api.py` já recomenda para os
  Anúncios. Se voltar a expirar (`code 190`), é sinal de token de usuário/curto — troque por
  System User.
- **Dois lugares para o token**: `collector/.env` (para a skill local `/painel-atualiza` /
  emit do Orgânico) **e** o secret `INSTAGRAM_ACCESS_TOKEN` do Actions (para a coleta diária).
  Ao rotacionar o token, atualize **os dois**.
- **`claude-instagram/` continua existindo** e funcionando por conta própria; este plano só
  cortou a leitura que o dashboard fazia dela. Nada na ferramenta muda.
- Revisor: confirme que **nenhum valor de segredo** apareceu em commit/log/diff, que os
  `override` ficaram intactos, e que o comportamento em Actions (arquivo `.env` ausente → OS
  env) não foi afetado.
