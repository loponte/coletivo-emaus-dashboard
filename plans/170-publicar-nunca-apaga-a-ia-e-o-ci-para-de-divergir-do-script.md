# Plan 170: publicar nunca apaga a IA autoral, e o deploy do CI para de divergir do script

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 2be5bed..HEAD -- .github/workflows/deploy.yml deploy/deploy-data.sh deploy/deploy-manual.sh collector/collect.py`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P0 — o Passo A tem que aterrissar **antes** de qualquer coleta automática
- **Effort**: M
- **Risk**: BAIXO — acrescenta guardas. Nada que funciona hoje passa a falhar, exceto o caso que este plano existe para bloquear.
- **Depends on**: nenhum
- **Category**: correctness (perda de dado) + tech debt (dois canais divergentes)
- **Planned at**: commit `2be5bed`, 2026-08-04

## Why this matters

O GitHub Actions deste projeto ficou bloqueado de 10/07 a **04/08/2026**, quando foi
destravado. A intenção do operador é passar a coleta diária para lá. **Do jeito que
está hoje, a primeira coleta automática destruiria o texto de IA do painel.**

### O defeito 1: uma coleta em checkout limpo apaga a IA autoral

O painel tem 3 seções de IA (Orgânico, Loja, Anúncios) escritas à mão pelo operador
via a skill `painel-atualiza`. Elas vivem dentro de `web/data/*.json`, no campo `ai`.

Existe uma guarda que preserva esse texto entre rodadas — `_ai_a_gravar()` — e ela
lê o texto anterior **do arquivo em disco**:

```python
# collector/collect.py:466-476
    prev = {}
    if path.exists():
        try:
            prev = json.loads(path.read_text(encoding="utf-8")).get("ai") or {}
        except (json.JSONDecodeError, OSError):
            prev = {}
    if not isinstance(ai, dict):
        # Não regenerou nada nesta rodada: manter o que estava no ar.
        return prev or None
```

Os quatro JSON são **gitignored**:

```
# .gitignore:24-31
# Retratos do collector, reescritos INTEIROS a cada run (2,8 MB somados). Ficavam
# versionados por causa do Actions, que persistia estado entre runs; o Actions morreu
# (billing) e o daily.yml saiu em 27/07 — a razão foi junto. Quem serve é a HostGator,
# via deploy-data.sh, a partir do disco. Regenerável: é só rodar o collector.
# (data/history/*.jsonl continua versionado logo abaixo — aquilo NÃO é regenerável.)
web/data/ads.json
web/data/ga4.json
web/data/dashboard.json
```

Num checkout limpo (CI, ou uma máquina nova), `path.exists()` é falso → `prev = {}`
→ com `--no-ai`, `ai` não é dict → **`return prev or None`** → grava `"ai": null`.
Depois `deploy-data.sh` publica isso por cima do texto vivo. **Não há backup**: o
próprio README diz que *"`dashboard.json` é gitignored: apagar a geração destruiria
texto autoral sem cópia de segurança"*.

Note a ironia registrada no `.gitignore`: a razão para destrackear era *"o Actions
morreu"*. **Essa premissa deixou de valer em 04/08.**

**Onde a guarda tem que morar**: não no collector. Localmente ele não tem como saber
que está prestes a perder algo — o arquivo simplesmente não existe. Quem sabe é o
**servidor**, que tem o último texto publicado. Por isso a guarda vai no
`deploy-data.sh`, que é o único caminho de publicação e protege **todas** as
origens (Mac hoje, CI amanhã).

### O defeito 2: o deploy do CI diverge do script manual

`deploy.yml` voltou a disparar sozinho em todo push para `main` que toque `web/**`
(verificado rodando em 04/08: `success`). Ele e o `deploy-manual.sh` fazem o mesmo
`mirror`, com opções diferentes:

| opção | `deploy.yml` | `deploy-manual.sh` |
|---|---|---|
| `--ignore-time` | ✓ | ✓ |
| `--transfer-all` | **falta** | ✓ |
| `--exclude-glob data/` | **falta** | ✓ |

- **Sem `--transfer-all`**, e com `--ignore-time`, o `lftp` compara só por
  **tamanho** — e **pula arquivo alterado de mesmo tamanho**. O script manual ganhou
  essa opção exatamente por isso; o workflow ficou para trás.
- **Sem `--exclude-glob data/`**, o canal de CÓDIGO carrega DADO. Hoje é inerte
  (só os dois `*.sample.json` são rastreados), mas **arma-se no instante em que
  alguém re-trackear os JSON** para resolver o defeito 1. É a colisão exata que a
  separação em dois canais foi criada para impedir.

Por isso o **Passo A tem que vir antes do Passo B**.

Nenhum `mirror` do repositório usa `--delete`, então o pior caso de qualquer
divergência é arquivo velho ou sobrescrito — nunca apagado.

## Current state

### `deploy/deploy-data.sh` — só sobe, nunca baixa

```bash
# deploy/deploy-data.sh:44 (único comando lftp do arquivo)
  mirror -R --verbose --ignore-time --transfer-all --no-perms ./web/data/ public_html/data/;
```

Credenciais e conexão (linhas 19-40), que você vai reusar:

```bash
SECRETS_FILE="$HOME/.emaus-deploy/secrets.env"
KEY_FILE="$HOME/.emaus-deploy/id_deploy"
...
[ -f "$SECRETS_FILE" ]       || { echo "Erro: $SECRETS_FILE não existe (SSH_HOST/SSH_USER/SSH_PORT/SSH_PASSPHRASE)." >&2; exit 1; }
...
: "${SSH_HOST:?defina SSH_HOST em $SECRETS_FILE}"
...
# Copia sem passphrase (efêmera) — a chave original em ~/.emaus-deploy/id_deploy não é tocada.
ssh-keygen -p -P "${SSH_PASSPHRASE:-}" -N "" -f "$TMP_KEY" >/dev/null
```

### `.github/workflows/deploy.yml` — o gatilho e o mirror

```yaml
on:
  push:
    branches: [main]
    paths: ["web/**"]
  workflow_dispatch:
```

O comando (linha 39, caminho SFTP). **Note a ausência das duas opções**:

```
mirror -R --verbose --ignore-time --no-perms --exclude-glob .git* --exclude-glob .DS_Store --exclude-glob .claude* --exclude-glob *.psd --exclude-glob *.pdf --exclude-glob *-preview.html --exclude-glob *plateV* ./web/ public_html/;
```

Há um **segundo** mirror equivalente no fallback FTPS (linha ~55) — com o mesmo
problema. Os dois precisam do mesmo tratamento.

### `deploy/deploy-manual.sh` — o exemplar correto (linhas 40-48)

```bash
  # Canal de CÓDIGO não carrega DADO: com `data/` no mirror, um deploy de CSS
  ...
    mirror -R --verbose --ignore-time --transfer-all --no-perms --exclude-glob data/ --exclude-glob .git* ... ./web/ public_html/;
```

### O formato do bloco `ai` (é o que a guarda vai inspecionar)

Medido em 04/08 nos três arquivos publicados:

```
  dashboard  ai._source = "claude:code-max"   chaves: por_janela, roteiros, retencao_video
  loja       ai._source = "claude:code-max"   chaves: por_janela
  ads        ai._source = "claude:code-max"   chaves: diagnostico, recomendacoes
```

`_ai_a_gravar` trata como "texto real" o que começa com `claude` ou `gemini`
(`collect.py:478`); `"fallback"` é o texto factual gerado quando a IA não está
disponível.

## Files in scope

- `.github/workflows/deploy.yml` — os dois comandos `mirror` e o topo do arquivo
- `deploy/deploy-data.sh` — a guarda nova
- `collector/test_ai_preserva.py` — acrescentar caso (ver Test plan)

## Files explicitly OUT of scope

- **`collector/collect.py`** — `_ai_a_gravar` está **certo**. Ele preserva o que
  consegue ver; o problema é o CI não ter o que ver. Não mexa nele.
- **`deploy/deploy-manual.sh`** — é o exemplar. Copie dele, não o edite.
- **`.gitignore`** — a decisão de re-trackear (ou não) os JSON é do operador e fica
  para outro plano. Este plano torna a publicação segura **independentemente** dessa
  escolha.
- **`deploy/deploy-clientes-db.sh`** — proibido de rodar em CI por outra razão, já
  documentada. Não tocar.
- **Os outros 3 workflows** (`sync-config.yml`, `diag-server.yml`,
  `update-session-config.yml`) — fora de escopo.
- **A política de host key** (`StrictHostKeyChecking`) — diverge entre CI e scripts,
  é achado real, mas exige um secret novo (`known_hosts`) e é decisão à parte.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe do shell | `bash -n deploy/deploy-data.sh` | sem saída |
| Lint do workflow | `uv run --with pyyaml python -c "import yaml;yaml.safe_load(open('.github/workflows/deploy.yml'))"` | sem erro |
| Teste da guarda | `cd collector && uv run test_ai_preserva.py` | `todos passaram` |

⚠️ **NÃO rode `./deploy/deploy-data.sh` de verdade** neste plano — ele publica em
produção. O Passo B tem um modo de teste que não sobe nada.

## Steps

### Step A1: `deploy.yml` — as duas opções que faltam, nos DOIS mirrors

Em `.github/workflows/deploy.yml`, nos **dois** comandos `mirror -R` (o SFTP por
volta da linha 39 e o fallback FTPS por volta da linha 55), acrescente
`--transfer-all` e `--exclude-glob data/`, deixando as opções na mesma ordem do
`deploy-manual.sh`.

Acrescente também um comentário curto, no estilo do repo (explica o **porquê**):

```yaml
          # Alinhado ao deploy/deploy-manual.sh (plano 170). As duas opções não são
          # cosmética: sem --transfer-all, o lftp compara só por TAMANHO (porque
          # --ignore-time desliga a data) e PULA arquivo alterado de mesmo tamanho;
          # sem --exclude-glob data/, o canal de CÓDIGO carrega DADO e um deploy de
          # CSS publica JSON velho por cima do fresco.
```

**Verify**:

```bash
# as duas opções aparecem nos DOIS mirrors
test $(grep -c -- '--transfer-all' .github/workflows/deploy.yml) -eq 2 && echo "ok: transfer-all x2"
test $(grep -c -- '--exclude-glob data/' .github/workflows/deploy.yml) -eq 2 && echo "ok: exclude data x2"
uv run --with pyyaml python -c "import yaml;yaml.safe_load(open('.github/workflows/deploy.yml'));print('yaml ok')"
```

**STOP condition**: se você encontrar só **um** comando `mirror` no arquivo, pare e
reporte — o "Current state" descreve dois (SFTP + fallback FTPS) e algo divergiu.

### Step A2: `deploy.yml` — trava de concorrência

Dois pushes seguidos disparam dois mirrors simultâneos para o mesmo
`public_html/`. Acrescente, no nível do topo do workflow (depois de `on:`, antes de
`jobs:`):

```yaml
# Dois pushes seguidos disparavam dois mirrors simultâneos no mesmo public_html/.
# `cancel-in-progress: false` de propósito: cancelar um mirror pela metade deixa o
# servidor num estado misto — melhor enfileirar e deixar o segundo terminar.
concurrency:
  group: deploy-hostgator
  cancel-in-progress: false
```

**Verify**:

```bash
grep -c 'group: deploy-hostgator' .github/workflows/deploy.yml   # esperado: 1
uv run --with pyyaml python -c "
import yaml; d=yaml.safe_load(open('.github/workflows/deploy.yml'))
assert d.get('concurrency',{}).get('group')=='deploy-hostgator', d.get('concurrency')
assert d['concurrency']['cancel-in-progress'] is False
print('concurrency ok')"
```

### Step B1: a guarda no `deploy/deploy-data.sh`

Antes do `mirror -R` existente, acrescente uma verificação que **baixa** os três
arquivos com IA do servidor e recusa a publicação se ela fosse apagar texto real.

Regras, exatamente:

1. Para cada um de `dashboard.json`, `loja.json`, `ads.json`:
   - baixe a cópia **do servidor** para um tmpdir;
   - se o arquivo **não existir** no servidor → sem risco, siga (primeira publicação);
   - leia `ai._source` do servidor e o bloco `ai` do **local**;
   - **ABORTE** se: o servidor tem `_source` começando com `claude` ou `gemini`,
     **e** o local tem `ai` ausente/`null`, **ou** `_source == "fallback"`.
2. Se o **download falhar** por qualquer motivo → **ABORTE**. Falhe fechado: não dá
   para provar que é seguro, então não publica.
3. `--force` como escape explícito, que imprime o que está sendo sobrescrito.
4. A mensagem de erro tem que dizer **qual arquivo** e **o que fazer** (rodar a skill
   `painel-atualiza` e o `--apply-ai`, ou repetir com `--force`).

Use `python3` para ler o JSON (`jq` pode não existir); ele já é pré-requisito de
outros scripts do repo. Reuse a chave efêmera e o bloco `CONN` que o arquivo já
monta — **não crie um segundo caminho de conexão**.

O tmpdir tem que ser limpo por `trap`, como o resto do repo faz.

⚠️ **`web/data/loja.json` carrega PII** (nome, e-mail, CEP por pedido). A guarda só
precisa dos três arquivos de IA; ao baixá-los para inspeção, **não os copie para
dentro do repositório** e não os deixe no tmpdir depois do `trap`.

**Verify**:

```bash
bash -n deploy/deploy-data.sh && echo "sintaxe ok"
grep -c 'force' deploy/deploy-data.sh          # esperado: >= 1
grep -c 'python3' deploy/deploy-data.sh        # esperado: >= 1
```

### Step B2: modo de teste que NÃO publica

A guarda precisa ser exercitável sem subir nada. Acrescente ao script um modo
`--checar-ia` (ou nome equivalente, à sua escolha) que roda **só** a verificação do
Passo B1 e sai — com `0` se publicar seria seguro, `1` se abortaria.

Isso é o que torna o Passo B3 possível sem tocar em produção.

**Verify**: `bash -n deploy/deploy-data.sh` e o grep do nome da flag.

### Step B3: provar a guarda com os dados reais, sem publicar

⚠️ **LEIA ISTO ANTES DE QUALQUER COMANDO.** `web/data/*.json` é **gitignored**, então
a sua cópia de trabalho **não tem** esses arquivos. Os originais vivem só no checkout
do operador, em `/Users/mac/Documents/Emaus/Dashboard/web/data/`, e contêm texto de
IA escrito à mão que **não tem backup em lugar nenhum**.

**Regra absoluta: você NUNCA escreve em `/Users/mac/Documents/Emaus/Dashboard/`.**
Copie de lá para a sua cópia de trabalho e mexa só na cópia.

```bash
cd <sua-cópia-de-trabalho>
mkdir -p web/data
cp /Users/mac/Documents/Emaus/Dashboard/web/data/dashboard.json \
   /Users/mac/Documents/Emaus/Dashboard/web/data/loja.json \
   /Users/mac/Documents/Emaus/Dashboard/web/data/ads.json \
   web/data/
python3 -c "
import json
for n in ('dashboard','loja','ads'):
    ai = json.load(open(f'web/data/{n}.json')).get('ai') or {}
    print(f'  {n:10} _source={ai.get(\"_source\")}')"
```
**Esperado**: os três com `_source=claude:code-max`. Se algum vier diferente, pare e
reporte — a premissa do plano mudou.

**STOP condition**: se os arquivos não existirem no checkout do operador, pare e
reporte. Não invente um fixture: a guarda tem que ser provada contra o dado real.

```bash
# 1) estado atual: publicar seria seguro?
./deploy/deploy-data.sh --checar-ia; echo "exit=$?"
```
**Esperado**: `exit=0`.

```bash
# 2) simular o caso do CI: dashboard.json SEM ia (na SUA cópia, nunca na do operador)
python3 -c "
import json; p='web/data/dashboard.json'
d=json.load(open(p)); d['ai']=None
json.dump(d, open(p,'w'), ensure_ascii=False)
print('  ai zerado NA CÓPIA (simulação)')"
./deploy/deploy-data.sh --checar-ia; echo "exit=$?"
```
**Esperado**: `exit=1`, com uma mensagem citando `dashboard.json`.

🔴 **STOP condition**: se sair `0`, a guarda não está pegando o caso que este plano
existe para bloquear. Pare e reporte — **não ajuste o teste até passar**.

```bash
# 3) restaurar a cópia e confirmar que volta a passar
cp /Users/mac/Documents/Emaus/Dashboard/web/data/dashboard.json web/data/
./deploy/deploy-data.sh --checar-ia; echo "exit=$? (tem que voltar a 0)"
```

Ao terminar, **confirme que você não tocou no checkout do operador**:

```bash
cd /Users/mac/Documents/Emaus/Dashboard && git status --short && cd -
python3 -c "
import json
ai = json.load(open('/Users/mac/Documents/Emaus/Dashboard/web/data/dashboard.json')).get('ai') or {}
assert str(ai.get('_source','')).startswith('claude'), 'IA DO OPERADOR DANIFICADA'
print('  checkout do operador intacto:', ai.get('_source'))"
```

### Step B4: o teste automatizado

`collector/test_ai_preserva.py` já existe e cobre `_ai_a_gravar` (6 casos
`def test_`). Acrescente **um** caso que ancora o buraco que este plano fecha:

```python
def test_checkout_limpo_perde_a_ia_por_isso_a_guarda_e_no_publish():
    """Documenta POR QUE a guarda vive no deploy-data.sh e não aqui.

    Num checkout limpo (CI), o arquivo não existe -> prev={} -> `--no-ai` devolve
    None e o painel publicaria "ai": null por cima do texto autoral. O collector NÃO
    tem como saber que perdeu algo: localmente não há o que comparar. Quem sabe é o
    servidor. Se um dia alguém "consertar" isto dentro do collect.py, este teste
    explica por que não é lá. (plano 170)
    """
    import collect
    from pathlib import Path
    ausente = Path("/tmp/nao-existe-170.json")
    assert not ausente.exists()
    assert collect._ai_a_gravar(ausente, None) is None
```

**Verify**: `cd collector && uv run test_ai_preserva.py` → `todos passaram`, com
**7** casos.

⚠️ Se `test_ai_preserva.py` não tiver bloco `__main__` que rode todos os
`def test_`, siga o padrão do próprio arquivo — não o reescreva.

## Done criteria (checáveis por máquina)

```bash
cd <repo>
bash -n deploy/deploy-data.sh && echo "ok: shell valido"
uv run --with pyyaml python -c "import yaml;yaml.safe_load(open('.github/workflows/deploy.yml'));print('ok: yaml valido')"
test $(grep -c -- '--transfer-all'        .github/workflows/deploy.yml) -eq 2 && echo "ok: transfer-all nos 2 mirrors"
test $(grep -c -- '--exclude-glob data/'  .github/workflows/deploy.yml) -eq 2 && echo "ok: exclude data nos 2 mirrors"
test $(grep -c 'group: deploy-hostgator'  .github/workflows/deploy.yml) -eq 1 && echo "ok: concurrency"
./deploy/deploy-data.sh --checar-ia && echo "ok: guarda diz que publicar e seguro agora"
cd collector && uv run test_ai_preserva.py | tail -1
# nada fora do escopo
cd .. && git status --short
git diff --name-only | grep -qE 'collect\.py|deploy-manual\.sh|\.gitignore' && echo "FALHA: mexeu fora do escopo" || echo "ok: escopo limpo"
```

Mais o Passo B3, cujos três `exit` (`0`, `1`, `0`) precisam estar **citados no
relatório**.

## Test plan

- **Novo**: 1 caso em `collector/test_ai_preserva.py` documentando por que a guarda
  não mora no collector.
- **Regressão**: os 6 casos existentes de `test_ai_preserva.py` continuam passando,
  sem edição.
- **Prova operacional** (Passo B3): a guarda passa com o estado real, **aborta** com
  o `ai` zerado, e volta a passar depois de restaurar. É o teste que importa.

Não crie workflow de CI aqui — rodar os testes no Actions é outro plano.

## STOP conditions

Pare e reporte se:

- O `deploy.yml` tiver um número de comandos `mirror` diferente de 2.
- O Passo B3 nº 2 sair com `exit=0` (a guarda não pega o caso).
- Você não conseguir restaurar `web/data/dashboard.json` ao estado com
  `_source` começando em `claude` — **isso é perda de dado do operador**; pare
  imediatamente e reporte com o backup em mãos.
- Você se pegar editando `collector/collect.py`, `deploy/deploy-manual.sh` ou
  `.gitignore`.
- Você se pegar rodando `./deploy/deploy-data.sh` sem a flag de checagem.
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: quem publica é responsável por não apagar. A
  guarda mora no caminho de publicação, então protege qualquer origem — o Mac de
  hoje e o Actions de amanhã, sem mudar nada quando a origem mudar.
- **Ordem entre os passos importa.** O Passo A (excluir `data/` do canal de código)
  tem que estar no ar antes de qualquer decisão de re-trackear os JSON; senão um
  deploy de CSS passa a publicar dado.
- **`--transfer-all` não é cosmética.** Com `--ignore-time`, o `lftp` compara só por
  tamanho. Um arquivo alterado de mesmo tamanho é pulado em silêncio.
- **A decisão que fica em aberto**: re-trackear ou não `web/data/*.json`. O
  `.gitignore` justifica o destrackeamento com *"o Actions morreu"* — premissa que
  caiu em 04/08/2026. Este plano deixa a publicação segura nos dois cenários, então
  a decisão pode ser tomada com calma.
- **Interage com**: qualquer workflow futuro que colete e publique. Ele deve chamar
  `deploy-data.sh` sem `--force` — a guarda é a rede.
