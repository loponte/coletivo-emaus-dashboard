# Plan 171: os 15 testes do collector passam a rodar no CI

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 2be5bed..HEAD -- collector/ .github/workflows/`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: BAIXO — acrescenta um workflow que **não** usa segredo, **não** acessa rede e **não** publica nada.
- **Depends on**: nenhum (independente do Plano 170; pode ir em paralelo)
- **Category**: DX / test coverage
- **Planned at**: commit `2be5bed`, 2026-08-04

## Why this matters

O repositório tem **15 arquivos de teste** em `collector/` e **nenhum CI roda
qualquer um deles**. Verificado:

```
$ ls collector/test_*.py | wc -l
15
$ grep -rl "test_" .github/workflows/ | wc -l
0
```

Eles são rodados à mão, quando alguém lembra — há um `collector/.pytest_cache/` no
disco como prova de que rodam localmente, de forma esporádica.

Isso importa mais agora do que ontem por dois motivos concretos:

1. **O GitHub Actions ficou bloqueado de 10/07 a 04/08/2026 e foi destravado.** Um
   job de teste é o primeiro workflow que se deve ligar: sem segredo, sem rede, sem
   deploy — se ele falhar, falhou o teste, não a infraestrutura.
2. **Vários desses testes guardam decisões que já custaram produção.**
   `test_ai_preserva.py` cobre a preservação do texto de IA (que já foi apagado em
   produção uma vez); `test_ai_required.py` ancora `_AI_REQUIRED_KEYS`, que decide se
   o `--apply-ai` aceita ou rejeita um payload; `test_growth_series.py` ancora a
   curva de seguidores e o KPI de crescimento. São exatamente os testes que ninguém
   quer descobrir quebrados três semanas depois.

**Medido em 04/08/2026, rodando os 15 um a um com timeout de 60 s:**

```
  15 passam | 0 falham | 0 travam
```

Nenhum lê variável de ambiente (`grep -cE "getenv|environ"` → 0 em todos os 15).
Nenhum precisou de credencial. Nenhum passou de 60 s. **A base já está verde** — o
que falta é alguém rodando.

## Current state

### Como os testes são invocados

A convenção do repositório é `uv run <arquivo>`, e cada arquivo sai com código ≠ 0
quando falha. Há duas formas no repo, e **as duas funcionam pelo mesmo comando**:

- **Com `__main__`** (6 arquivos): `test_ai_preserva.py`, `test_ai_required.py`,
  `test_backfill.py`, `test_ga4_arvore.py`, `test_growth_series.py`,
  `test_handoff.py`.
- **Com asserts em nível de módulo** (os outros): rodam ao executar o arquivo.
  Verificado que asseguram de verdade — contagem de `assert` na coluna 0 e a saída
  que imprimem:

```
  test_colecoes.py       96 asserts de módulo | imprime "OK test_colecoes: 26/26 checks"
  test_cupons.py          8 asserts de módulo | imprime "OK test_cupons: 6/6 checks"
  test_paginacao.py       5 asserts de módulo | imprime "OK"
  test_provider.py       11 asserts de módulo | imprime "OK {...}"
  test_shopify.py        27 asserts de módulo | imprime "OK test_shopify: 14/14 checks"
```

### `pytest` NÃO é o caminho

`collector/pyproject.toml` **não declara `pytest`** em `dependencies` nem em grupo de
dev. Existe um `collector/.pytest_cache/` no disco, mas é resíduo de uso ad hoc.
**Não introduza `pytest` neste plano** — `uv run <arquivo>` já é uniforme, já
funciona para os 15, e trocar o runner é mudança de convenção, não de CI.

### O exemplar de workflow

Existem 4 workflows em `.github/workflows/`, todos SFTP com segredo. Nenhum serve de
molde direto, porque este job não usa segredo nenhum. Copie deles apenas o estilo:
comentário no topo explicando **por que** o workflow existe, em português.

O `daily.yml` **removido** (recuperável com
`git show 0565d0a^:.github/workflows/daily.yml`) usava `astral-sh/setup-uv@v5` — é o
precedente do repo para instalar `uv` no runner. Leia-o antes de escrever, mas
**não** o restaure: ele coleta e publica, que é outro assunto.

### Trava de concorrência

Nenhum dos 4 workflows declara `concurrency:` — `grep -rn "concurrency"
.github/workflows/` não devolve nada. O `daily.yml` removido tinha. Para um job de
teste, dois pushes seguidos disparando duas execuções é desperdício puro.

## Files in scope

- `.github/workflows/testes.yml` — **criar**

## Files explicitly OUT of scope

- **Qualquer arquivo em `collector/`** — os testes passam. Este plano não conserta
  teste, não escreve teste e não mexe em `pyproject.toml`.
- **Os 4 workflows existentes** — outro plano trata das divergências de deploy.
- **`collector/.pytest_cache/`** — resíduo local, gitignored. Não mexer.
- **Não introduzir `pytest`, `tox`, `nox` ou runner novo.**

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Rodar um teste | `cd collector && uv run test_growth_series.py` | `todos passaram` / `OK …` |
| Validar o YAML | `uv run --with pyyaml python -c "import yaml;yaml.safe_load(open('.github/workflows/testes.yml'))"` | sem erro |
| Contar os testes | `ls collector/test_*.py \| wc -l` | `15` |

## Steps

### Step 1: criar `.github/workflows/testes.yml`

Requisitos, todos obrigatórios:

1. **Nome** em português, no estilo dos outros (`name: Testes do collector`).
2. **Comentário no topo** dizendo por que existe: verificação sem segredo, sem rede e
   sem deploy — o primeiro workflow a religar depois do desbloqueio de 04/08/2026.
3. **Gatilhos**: `push` (todos os branches), `pull_request`, e `workflow_dispatch`.
   Restrinja por `paths` a `collector/**` e ao próprio workflow — não faz sentido
   rodar teste de Python num commit que só mexeu em CSS.
4. **`concurrency`** com `group` por ref e `cancel-in-progress: true` (aqui cancelar
   é correto: um teste obsoleto não interessa a ninguém).
5. **`permissions: contents: read`** — princípio do menor privilégio; este job não
   escreve nada.
6. `runs-on: ubuntu-latest`, `actions/checkout@v4`, `astral-sh/setup-uv@v5`.
7. **Nenhum `secrets.*`.** Se você se pegar escrevendo `secrets.`, parou no plano errado.
8. O passo que roda os testes precisa:
   - achar os arquivos por glob em `collector/`;
   - **abortar se achar menos de 15** (guarda contra glob que não casa nada e passa verde);
   - rodar **todos**, mesmo depois de uma falha, e só então sair ≠ 0 — para o relatório
     mostrar tudo que quebrou, não só o primeiro;
   - imprimir um resumo final no formato `N/15 passaram`.
9. `set -euo pipefail` no `run:` (três dos quatro workflows já fazem isso; o
   `deploy.yml` não, e é o mais frágil dos quatro).

⚠️ Cuidado com `set -e` + laço que precisa continuar depois de falha: capture o
código de saída de cada teste explicitamente em vez de deixar o `-e` matar o passo
no primeiro erro.

**Verify**:

```bash
uv run --with pyyaml python - <<'PY'
import yaml
d = yaml.safe_load(open('.github/workflows/testes.yml'))
gat = d.get(True) or d.get('on')          # 'on' vira True no YAML 1.1
assert set(gat) >= {'push','pull_request','workflow_dispatch'}, gat
assert d['concurrency']['cancel-in-progress'] is True
assert d['permissions'] == {'contents': 'read'}, d.get('permissions')
txt = open('.github/workflows/testes.yml').read()
assert 'secrets.' not in txt, 'este job NAO pode usar segredo'
assert 'set -euo pipefail' in txt
print('workflow ok')
PY
```

### Step 2: provar localmente que o laço faz o que promete

Antes de subir, rode a **mesma lógica** do passo 8 no seu shell, dentro de
`collector/`. Ela tem que imprimir `15/15 passaram` e sair com 0.

**Esperado**: `15/15 passaram`, `exit=0`.

**STOP condition**: se contar menos de 15 arquivos, pare — o glob está errado.

### Step 3: mutação obrigatória — provar que o CI ficaria VERMELHO

Um job de teste que não sabe ficar vermelho não vale nada. Quebre um teste de
propósito e confirme que o laço detecta:

```bash
cd collector
cp test_ai_required.py /tmp/t171.bak
printf '\nassert False, "mutacao do plano 171"\n' >> test_ai_required.py
# rode o MESMO laço do Step 2 aqui
# esperado: 14/15 passaram, exit != 0, e test_ai_required.py citado na saída
cp /tmp/t171.bak test_ai_required.py && rm /tmp/t171.bak
uv run test_ai_required.py   # tem que voltar a passar
```

**Cite no relatório as duas saídas** — a com mutação e a restaurada.

🔴 **STOP condition**: se com a mutação o laço ainda imprimir `15/15` ou sair com 0,
o laço está engolindo falha. Conserte o laço — **não** o teste.

### Step 4: rodar no GitHub de verdade

Commite o workflow no branch de trabalho e dispare:

```bash
gh workflow run testes.yml --ref <seu-branch>
sleep 25
gh run list --workflow=testes.yml --limit 1
```

**Esperado**: `completed success`.

⚠️ Se sair `startup_failure` em 0 s **sem log**, isso é bloqueio de conta do
GitHub, não o seu workflow — pare e reporte, não tente consertar o YAML. (O bloqueio
foi resolvido em 04/08; se voltar, é outro assunto.)

Se o `gh workflow run` reclamar que o workflow não existe no branch, é porque ele só
aparece depois do push — commite e empurre o branch primeiro.

**Cite o link do run no relatório.**

## Done criteria (checáveis por máquina)

```bash
cd <repo>
test -f .github/workflows/testes.yml && echo "ok: workflow existe"
uv run --with pyyaml python -c "import yaml;yaml.safe_load(open('.github/workflows/testes.yml'));print('ok: yaml valido')"
grep -q 'secrets\.' .github/workflows/testes.yml && echo "FALHA: usa segredo" || echo "ok: sem segredo"
grep -q 'concurrency' .github/workflows/testes.yml && echo "ok: concurrency"
grep -q 'contents: read' .github/workflows/testes.yml && echo "ok: permissao minima"
test $(ls collector/test_*.py | wc -l) -eq 15 && echo "ok: 15 testes"
# nada fora do escopo
git status --short
git diff --name-only | grep -qE '^collector/|pyproject' && echo "FALHA: mexeu no collector" || echo "ok: escopo limpo"
```

Mais: o `15/15` do Step 2, as duas saídas do Step 3, e o link do run verde do Step 4
— todos citados no relatório.

## Test plan

O workflow **é** o teste. Não escreva teste novo; os 15 já existem e passam.

A verificação que importa é a do **Step 3**: um job de CI só tem valor se souber
ficar vermelho. Sem essa prova, o plano não está pronto.

## STOP conditions

Pare e reporte se:

- O glob achar número de arquivos diferente de 15.
- Algum dos 15 falhar **sem** você ter mexido nele. Isso significa que a base já não
  está verde e o problema é outro — reporte qual teste e a mensagem, não conserte.
- A mutação do Step 3 não deixar o laço vermelho.
- Você se pegar editando qualquer coisa em `collector/`.
- Você se pegar acrescentando `pytest` ou outro runner.
- O run do GitHub sair `startup_failure` em 0 s sem log.

## Maintenance notes

- **A convenção que este plano firma**: teste do collector é um arquivo que roda com
  `uv run` e sai ≠ 0 quando quebra. Vale para as duas formas que já existem
  (`__main__` e asserts de módulo). Um teste novo que não obedeça isso passa
  despercebido no CI.
- **A guarda dos 15**: o número está codificado de propósito. Quando alguém criar o
  16º teste, o job falha e obriga a atualizar — é lembrete barato de que o novo teste
  entrou no CI. Se preferir não manter o número, troque por "abortar se contar zero",
  mas **não** deixe sem guarda nenhuma: glob vazio passando verde é o modo de falha
  clássico deste tipo de job.
- **Este é o workflow mais barato de manter e o primeiro a olhar** quando algo do
  Actions parecer estranho: sem segredo, sem rede, sem deploy. Se ele está verde e
  outro está vermelho, o problema é do outro.
- **Não interage com deploy nem com coleta.** Se um dia um workflow de coleta diária
  existir, este deve continuar separado — misturar teste com publicação é como se
  perde a capacidade de saber qual dos dois quebrou.
