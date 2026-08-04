# Plan 172: a coleta diária volta a rodar sozinha, no Actions

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 2be5bed..HEAD -- deploy/deploy-data.sh .github/workflows/ collector/collect.py`
> Você **espera** ver `deploy/deploy-data.sh` e `.github/workflows/deploy.yml`
> modificados — são os planos 170/171 que você vai trazer no Step 0. Qualquer coisa
> além disso = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MÉDIO — publica em produção sozinho, todo dia. As guardas existem; a ordem dos passos é o que importa.
- **Depends on**: **Plano 170** (a guarda de IA no `deploy-data.sh`) — sem ele este workflow é perigoso. Chega pelo Step 0.
- **Category**: DX / automação
- **Planned at**: commit `2be5bed`, 2026-08-04

## Why this matters

Hoje **nada coleta sozinho**. Os plists do launchd estão `.disabled`
(`launchctl list | grep emaus` → zero jobs), o `daily.yml` foi removido em 27/07, e
o GitHub Actions ficou bloqueado de 10/07 a **04/08/2026**, quando o operador
destravou o billing. Pedido dele, verbatim: *"como temos que rodar algumas coisas uma
vez ao dia, inves de rodar pelo meu mac aqui, vamos criar uma rotina na nuvem"*.

Tudo o que esse workflow precisa **já existe**:

- os **24 secrets já estão cadastrados** no Actions — Instagram, Meta Ads,
  `GA4_SA_JSON_B64`, Loja, e SSH_*/FTP_* de deploy;
- o collector foi escrito para CI de propósito — `collector/ig_api.py:22-23`:
  *"collector/.env é a ÚNICA fonte; `override=False` → secrets do ambiente vencem
  (Actions)"*;
- existe `collector/sync_secrets.py` para manter os secrets em dia;
- o `deploy/deploy-data.sh` ganhou (Plano 170) uma guarda que **recusa publicar** se
  isso apagasse texto de IA autoral, e falha fechada se não conseguir falar com o
  servidor.

### 🔴 O passo que faz este plano existir: restaurar ANTES de coletar

Sem isso, o workflow **não funciona** — e, se a guarda do 170 não existisse,
destruiria dado.

`_ai_a_gravar()` (`collector/collect.py:466-476`) preserva o texto de IA lendo o
bloco anterior **do arquivo em disco**. Os JSON são gitignored, então num checkout de
CI eles não existem: `prev = {}` → `--no-ai` devolve `None` → o collector grava
`"ai": null`.

O que aconteceria em seguida, hoje: a guarda do Plano 170 veria "servidor tem
`claude:code-max`, local não tem nada" e **recusaria publicar**. Ou seja — o job
falharia **todo dia**, sem publicar nunca. Correto, mas inútil.

A correção é dar ao CI o mesmo ponto de partida que o Mac tem: **baixar os JSON
publicados do servidor para `web/data/` antes de rodar o collector.** O servidor é,
por definição, o que está no ar. Com isso `prev` tem o texto real, `_ai_a_gravar`
preserva, e a guarda passa.

**A ordem dos passos é o plano.** Se a restauração falhar, o job tem que parar ali —
nunca seguir para a coleta.

### O que este workflow NÃO faz

- **Não gera texto de IA.** Decisão do operador: a IA fica com ele, pela skill
  `painel-atualiza`. `IA_VIA_API` vem desligado por default no `llm.py`, e o job usa
  `--no-ai`. O `ANTHROPIC_API_KEY` **não** entra no workflow.
- **Não roda `deploy/deploy-clientes-db.sh`.** Proibido: no CI o sqlite local é
  sempre frio, e o ramo de primeira-semente subiria um toco por cima de ~70 mil
  pedidos em produção.
- **Não publica código.** Isso é o `deploy.yml`, que já existe e roda em push.

## Current state

### O molde: o `daily.yml` que foi removido

Recupere e **leia** antes de escrever (não o restaure):

```bash
git show 0565d0a^:.github/workflows/daily.yml
```

Ele já tem o bloco de env com os nomes de secret certos, `astral-sh/setup-uv@v5`, a
garantia de `ffmpeg`, `permissions`, `concurrency` e o commit de histórico. **O que
faltava nele era a restauração** — por isso ele teria apagado a IA.

### O que o `deploy-data.sh` espera do ambiente (Plano 170 já aplicado)

```bash
SECRETS_FILE="$HOME/.emaus-deploy/secrets.env"
KEY_FILE="$HOME/.emaus-deploy/id_deploy"
...
source "$SECRETS_FILE"
: "${SSH_HOST:?defina SSH_HOST em $SECRETS_FILE}"
...
cp "$KEY_FILE" "$TMP_KEY"; chmod 600 "$TMP_KEY"
ssh-keygen -p -P "${SSH_PASSPHRASE:-}" -N "" -f "$TMP_KEY" >/dev/null
...
CONN="set sftp:connect-program 'ssh ... -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$HOME/.emaus-deploy/known_hosts ...'"
```

Três arquivos que **não existem no runner** e o job precisa materializar:
`~/.emaus-deploy/secrets.env`, `~/.emaus-deploy/id_deploy` (ainda **com** passphrase —
o script a remove numa cópia) e `~/.emaus-deploy/known_hosts`.

### Os caches que um checkout limpo perde

- `collector/data/loja_cache.json` (6,6 MB, gitignored) — sem ele, `enrich_items()`
  refaz **~1.444** GETs de detalhe de pedido (a janela de 95 dias), em paralelo x6 e
  **sem throttle**. É o maior risco de bater no limite da Loja Integrada.
- `data/cache/media_insights.json` (297 KB, gitignored) — sem ele, refaz os insights
  dos 149 posts e roda `ffprobe` em todos. Custo, não erro.

### Os secrets disponíveis (nomes)

`INSTAGRAM_BUSINESS_ID`, `INSTAGRAM_ACCESS_TOKEN`, `META_API_VERSION`,
`ADS_ACCESS_TOKEN`, `ADS_ACCOUNT_ID`, `GA4_PROPERTY_ID`, `GA4_SA_JSON_B64`,
`LOJA_API_KEY`, `LOJA_APP_KEY`, `SSH_HOST`, `SSH_USER`, `SSH_PORT`,
`SSH_PASSPHRASE`, `SSH_PRIVATE_KEY`.

### O exemplar de SFTP em workflow

O bloco idêntico nos 4 workflows existentes (`deploy.yml:32-39`,
`sync-config.yml:36-42`, `diag-server.yml:30-38`): instala `lftp`, escreve a chave,
tira a passphrase com `ssh-keygen -p`, e chama `lftp -u "$SSH_USER,"` com
`connect-program`. Note o detalhe documentado em `deploy.yml:37-38`: a **vírgula** em
`-u "$SSH_USER,"` fornece senha vazia, porque a autenticação real é a chave.

## Files in scope

- `.github/workflows/coleta-diaria.yml` — **criar**

## Files explicitly OUT of scope

- **`collector/`** — nada a mudar. O collector já é CI-ready.
- **`deploy/deploy-data.sh`** — o Plano 170 já o deixou pronto. **Chame-o, não o edite.**
- **`.github/workflows/deploy.yml` e os outros 3** — fora de escopo.
- **`.gitignore`** — a decisão de re-trackear os JSON fica em aberto; este plano a
  torna desnecessária.
- **`deploy/deploy-clientes-db.sh`** — proibido neste workflow.

## Steps

### Step 0: confirmar que a base já tem a guarda

Os planos 170 e 171 **já foram mesclados na `main`**. Sua worktree nasce de
`origin/main`, então a guarda de IA e o workflow de testes já devem estar lá.
Confirme antes de qualquer coisa:

```bash
git fetch origin && git log --oneline -1 origin/main
grep -c -- '--checar-ia' deploy/deploy-data.sh    # esperado: >= 1
test -f .github/workflows/testes.yml && echo "171 presente"
bash -n deploy/deploy-data.sh && echo "shell ok"
git checkout -b advisor/172-coleta-diaria
```

🔴 **STOP condition**: se `--checar-ia` não aparecer no `deploy-data.sh`, **pare e
reporte**. Sem essa guarda, criar este workflow significa publicar `ai: null` por
cima do texto autoral do operador todo dia. Não contorne, não recrie a guarda, não
siga em frente.

### Step 1: criar `.github/workflows/coleta-diaria.yml`

Requisitos. **A ordem dos passos é obrigatória.**

**Cabeçalho**

1. `name: Coleta diária do painel`.
2. Comentário no topo, em português, explicando: coleta Instagram/GA4/Meta Ads/Loja,
   publica pelo `deploy-data.sh`, e **por que restaura antes de coletar** (o
   `_ai_a_gravar` lê o texto anterior do disco; num checkout limpo não há disco, e o
   job publicaria `ai: null`). Diga também que a IA **não** é gerada aqui.
3. Gatilhos: `schedule` com `cron: "13 9 * * *"` (09:13 UTC = **06:13 em São Paulo**)
   e `workflow_dispatch`. **Não** use minuto `0`: todo mundo agenda em ponto e o
   GitHub atrasa a fila.
4. `permissions: contents: write` — precisa para commitar `data/history/`.
5. `concurrency: {group: coleta-diaria, cancel-in-progress: false}` — cancelar uma
   coleta pela metade deixa `data/history` e o servidor em estados diferentes.

**Passos, nesta ordem**

1. `actions/checkout@v4`.
2. `astral-sh/setup-uv@v5`.
3. Garantir `ffprobe`: `ffprobe -version >/dev/null 2>&1 || (sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg)`.
4. **Restaurar as credenciais de deploy** em `~/.emaus-deploy/`:
   - `secrets.env` com `SSH_HOST`, `SSH_USER`, `SSH_PORT`, `SSH_PASSPHRASE` (vindos
     dos secrets do Actions);
   - `id_deploy` com o conteúdo de `SSH_PRIVATE_KEY`, `chmod 600`, **mantendo a
     passphrase** — o `deploy-data.sh` a remove numa cópia efêmera;
   - `known_hosts` via `ssh-keyscan -p "$SSH_PORT" "$SSH_HOST"`.
   - `chmod 700` no diretório.
   ⚠️ Escreva os valores com `printf '%s\n' "$VAR"`, nunca com `echo` de literal, e
   **não** ligue `set -x` neste passo.
5. **🔴 Restaurar `web/data/` do servidor** — o passo que faz o plano existir.
   Baixe `public_html/data/` para `web/data/` por SFTP (mirror de descida, sem `-R`),
   usando a mesma forma dos outros workflows. Depois **verifique** que os três
   arquivos com IA chegaram e que cada um tem `ai._source` começando em
   `claude`/`gemini`. Se qualquer um faltar ou vier sem IA → **falhe o job aqui**,
   com mensagem clara. Não siga para a coleta.
   ⚠️ Isso traz `loja.json`, que carrega **PII de cliente** (nome, e-mail, CEP por
   pedido). **Nunca** faça `upload-artifact` de `web/data/`, nunca o cacheie, nunca
   dê `cat` nele no log.
6. **Cache dos caches do collector** (`actions/cache@v4`), antes da coleta:
   `data/cache/` e `collector/data/loja_cache.json`. Chave por data, com `restore-keys`
   para pegar o do dia anterior. Sem isso são ~1.444 chamadas extras à Loja Integrada
   por run. **Nunca** inclua `web/data/` na chave nem no path (PII).
7. **Coletar**: `cd collector && uv run collect.py --no-ai`, com o bloco `env:` dos
   secrets (copie os nomes do `daily.yml` removido). **Sem `ANTHROPIC_API_KEY`.**
8. **Conferir que a IA sobreviveu** — antes de publicar, assert de que os três JSON
   continuam com `_source` começando em `claude`/`gemini`. Se não, falhe.
9. **Publicar**: `./deploy/deploy-data.sh` — **sem `--force`**. A guarda é a rede.
10. **Commitar `data/history/`**: `git add data/history`, e só commitar se houver
    mudança (`git diff --staged --quiet || git commit ...`). Use o `GITHUB_TOKEN`
    padrão. Configure `user.name`/`user.email` de bot. Faça `push` para `main`.
    Este passo deve rodar mesmo se algo antes falhar? **Não** — se a coleta falhou,
    não há histórico novo confiável para commitar.

**Verify**:

```bash
uv run --with pyyaml python - <<'PY'
import yaml
d = yaml.safe_load(open('.github/workflows/coleta-diaria.yml'))
gat = d.get(True) or d.get('on')
assert 'schedule' in gat and 'workflow_dispatch' in gat, gat
assert d['permissions'] == {'contents': 'write'}, d.get('permissions')
assert d['concurrency']['cancel-in-progress'] is False
txt = open('.github/workflows/coleta-diaria.yml').read()
assert 'ANTHROPIC_API_KEY' not in txt, 'a IA nao e gerada aqui'
assert 'deploy-clientes-db' not in txt, 'proibido neste workflow'
assert '--force' not in txt, 'publicar sem --force: a guarda e a rede'
assert 'upload-artifact' not in txt, 'web/data tem PII'
print('workflow ok')
PY
grep -n 'cron' .github/workflows/coleta-diaria.yml
```

**STOP condition**: se você se pegar passando `--force` ao `deploy-data.sh` para
"fazer o job passar", pare. Isso desliga exatamente a proteção que torna a automação
segura.

### Step 2: provar a ordem dos passos sem rodar nada em produção

Leia o arquivo e confirme, por inspeção, que:

1. a restauração de `web/data/` vem **antes** de `collect.py`;
2. a conferência de IA vem **entre** a coleta e a publicação;
3. o `deploy-data.sh` é chamado **sem** `--force`;
4. o commit de `data/history/` vem **por último**.

Escreva no relatório a ordem real dos passos, na sequência em que aparecem no YAML.

### Step 3: rodar de verdade, uma vez, pelo dispatch

Este é o teste. Commite, empurre o **seu branch** e dispare:

```bash
gh workflow run coleta-diaria.yml --ref advisor/172-coleta-diaria
```

Acompanhe até terminar. **Espere ~5-15 minutos** — a coleta bate em 4 APIs e o cache
estará frio na primeira vez.

⚠️ **Este run publica em produção de verdade** (é o ponto). Ele é seguro porque: a
restauração garante que a IA está presente, a guarda recusa se não estiver, e o
`mirror` não tem `--delete`.

Ao terminar, **verifique e cite no relatório**:

```bash
gh run list --workflow=coleta-diaria.yml --limit 1
gh run view <id> --log | grep -E "Guarda de IA|RECUSADO|Publicando|passaram|OK ->" | tail -20
```

E confirme que o painel continua com a IA no ar:

```bash
python3 -c "
import json,urllib.request
# o JSON é servido só com login; confira pelo arquivo local do operador
d = json.load(open('/Users/mac/Documents/Emaus/Dashboard/web/data/dashboard.json'))
print('  local do operador:', (d.get('ai') or {}).get('_source'))"
```

🔴 **STOP conditions do Step 3**:
- Se o log contiver `RECUSADO`, a guarda barrou — **isso é a guarda funcionando**.
  Não passe `--force`. Reporte o que ela disse.
- Se o run publicar mas a IA sumir do painel, pare e reporte imediatamente.

### Step 4: confirmar que não quebrou o resto

```bash
cd collector && uv run test_ai_preserva.py | tail -1
cd .. && git status --short
git diff --name-only $(git merge-base origin/main HEAD)..HEAD
```

O último comando deve listar **só** o workflow novo (mais os arquivos que vieram dos
merges do Step 0).

## Done criteria (checáveis por máquina)

```bash
cd <repo>
test -f .github/workflows/coleta-diaria.yml && echo "ok: existe"
uv run --with pyyaml python -c "import yaml;yaml.safe_load(open('.github/workflows/coleta-diaria.yml'));print('ok: yaml')"
grep -q 'ANTHROPIC_API_KEY' .github/workflows/coleta-diaria.yml && echo "FALHA: IA no CI" || echo "ok: sem IA"
grep -q 'deploy-clientes-db' .github/workflows/coleta-diaria.yml && echo "FALHA: proibido" || echo "ok: sem deploy-clientes-db"
grep -q -- '--force' .github/workflows/coleta-diaria.yml && echo "FALHA: force" || echo "ok: sem force"
grep -q 'upload-artifact' .github/workflows/coleta-diaria.yml && echo "FALHA: PII em artifact" || echo "ok: sem artifact"
grep -q 'contents: write' .github/workflows/coleta-diaria.yml && echo "ok: permissao"
grep -q 'coleta-diaria' .github/workflows/coleta-diaria.yml && echo "ok: concurrency"
cd collector && uv run test_ai_preserva.py | tail -1
```

Mais: a ordem dos passos (Step 2), o run verde com o log citado (Step 3), e a
confirmação de que a IA continua no ar.

## Test plan

Não há teste unitário para um workflow. A prova é o **Step 3**: um run real, de ponta
a ponta, com a guarda ativa, e o painel intacto depois.

Não escreva teste novo. Se sentir vontade de "testar o workflow" com um mock, não —
o que importa aqui é o comportamento contra o servidor real, uma vez.

## STOP conditions

Pare e reporte se:

- `--checar-ia` não existir no `deploy-data.sh` depois do Step 0.
- A restauração do `web/data/` falhar — **não** siga para a coleta.
- A guarda recusar a publicação (`RECUSADO` no log). Reporte; não force.
- Você se pegar acrescentando `--force`, `ANTHROPIC_API_KEY`, `upload-artifact` de
  `web/data/`, ou qualquer chamada a `deploy-clientes-db.sh`.
- Você se pegar editando `collector/` ou `deploy/deploy-data.sh`.
- O run sair `startup_failure` em 0 s sem log (bloqueio de conta, não seu YAML).

## Maintenance notes

- **A ordem é o desenho.** Restaurar → coletar → conferir → publicar → commitar. Quem
  mexer neste arquivo tem que entender que a restauração não é otimização: sem ela o
  job publica `ai: null` ou (com a guarda) falha todo dia.
- **A guarda do 170 é a rede, não o cinto.** Se ela recusar, a resposta certa é
  descobrir por que a restauração não trouxe a IA — nunca `--force`.
- **`loja.json` tem PII.** Ele passa pelo runner por necessidade (tem bloco `ai`).
  Nunca vire artifact, nunca entre em cache, nunca apareça no log.
- **O que continua manual, de propósito**: o texto de IA (skill `painel-atualiza`) e
  o `deploy-clientes-db.sh`. Não é esquecimento.
- **Se a Loja Integrada começar a devolver 429**, o suspeito é o cache frio
  (`loja_cache.json`): confira se o `actions/cache` está acertando. Cache miss custa
  ~1.444 chamadas.
- **Colisão com a coleta manual**: se o operador rodar `collect.py` no Mac no mesmo
  dia, os dois escrevem `data/history/*.jsonl`. O upsert é por data, então não
  duplica — mas pode dar conflito de merge no arquivo que **não é regenerável**.
  Rodar um dos dois, não os dois.
