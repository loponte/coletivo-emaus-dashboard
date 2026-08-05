# Plan 180: o CI para de espalhar PII de cliente e de tratar segredo como texto solto

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat f49441b..HEAD -- .github/workflows/ collector/sync_secrets.py`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MÉDIO — mexe nos workflows que carregam segredo de produção
- **Depends on**: nenhum
- **Category**: security
- **Planned at**: commit `f49441b`, 2026-08-05

## Why this matters

Quatro problemas independentes no CI, todos confirmados abrindo o arquivo. Três são
**deriva entre o que está escrito e o que o código faz** — o tipo que passa
despercebido justamente porque o comentário ao lado afirma o contrário.

### 1. PII de cliente é gravada diariamente no cache do GitHub

`.github/workflows/coleta-diaria.yml` tem, na linha 146, este comentário:

```
      # web/data/ (PII de cliente) NUNCA entra aqui — nem na chave, nem no path.
```

E seis linhas abaixo, no `path:` do `actions/cache@v4`:

```yaml
          path: |
            data/cache
            collector/data/loja_cache.json
```

Abri o `collector/data/loja_cache.json` e contei os campos (sem imprimir valor):
ele carrega **`cliente_nome`, `email`, `cep`, `cidade`, `estado`, `rastreamento`,
`forma_pagamento`** por pedido. É o mesmo conjunto de PII do `loja.json`.

O comentário é tecnicamente verdadeiro (`web/data/` não está lá) e a intenção —
manter PII de cliente fora do armazenamento do GitHub — é violada pela linha
seguinte. E o próprio `deploy/checar-pii-no-git.sh` lista esse arquivo entre os que
não podem ser versionados, ou seja, a política do repo já classificou o arquivo.

O cache do Actions tem retenção própria e é legível por qualquer execução de
workflow do repositório.

### 2. A chave paga da Anthropic é empurrada para os secrets do repositório

`.github/workflows/coleta-diaria.yml:16-18` afirma que *"a chave paga da API da
Anthropic/Claude nunca entra neste ambiente"*. Mas
`collector/sync_secrets.py:37` inclui `ANTHROPIC_API_KEY` em `ROTATING_KEYS`, e
`ACTIONS_KEYS = ROTATING_KEYS + ...` (linha 56) é o conjunto que a ferramenta
empurra para os secrets do repositório.

Rodar `sync_secrets.py --apply` deposita no cofre do repositório uma credencial
que, por decisão registrada, nenhum workflow deve usar.

### 3. O valor de um segredo vira código shell

`coleta-diaria.yml:76-79` gera o arquivo de segredos assim:

```bash
            printf 'SSH_HOST=%s\n' "$SSH_HOST" > "$HOME/.emaus-deploy/secrets.env"
            printf 'SSH_USER=%s\n' "$SSH_USER" >> "$HOME/.emaus-deploy/secrets.env"
            printf 'SSH_PORT=%s\n' "$SSH_PORT" >> "$HOME/.emaus-deploy/secrets.env"
            printf 'SSH_PASSPHRASE=%s\n' "$SSH_PASSPHRASE" >> "$HOME/.emaus-deploy/secrets.env"
```

e `deploy/deploy-data.sh:57` faz `source "$SECRETS_FILE"` — o arquivo é
**executado** como shell. Uma passphrase com espaço quebra o `source`; com
backtick, `$(...)` ou `;`, o valor do segredo executa comandos dentro do processo
que segura a chave de deploy.

Hoje não dispara (a coleta roda verde), o que faz disto uma armadilha guardada para
a próxima rotação de senha.

### 4. Os três workflows que transportam os segredos não verificam o host

`sync-config.yml:45` **baixa** e `:57` **re-envia** o `painel-config.php` — o
arquivo que carrega os segredos de produção. Ambos usam:

```
-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null
```

O mesmo em `diag-server.yml:38` e `update-session-config.yml`. Enquanto isso,
`deploy/deploy-manual.sh:46` faz o oposto (`StrictHostKeyChecking=yes` com
`known_hosts` pinado) e explica por quê num comentário.

## Current state

Os trechos citados acima são o current state; **abra cada um antes de mexer** e
confirme que batem.

Arquivos e linhas de referência:
- `.github/workflows/coleta-diaria.yml` — 16-18 (a afirmação), 76-79 (o
  `secrets.env`), 82 (`ssh-keyscan`), 145-154 (o cache)
- `collector/sync_secrets.py` — 30-37 (`ROTATING_KEYS`), 56 (`ACTIONS_KEYS`),
  85-86, 106-118
- `.github/workflows/sync-config.yml` — 42, 45, 57
- `.github/workflows/diag-server.yml` — 38
- `.github/workflows/update-session-config.yml` — o `CP=` equivalente
- `deploy/deploy-manual.sh` — 35-38 (o comentário) e 46 (o exemplar correto)

## Files in scope

- `.github/workflows/coleta-diaria.yml`
- `.github/workflows/sync-config.yml`
- `.github/workflows/diag-server.yml`
- `.github/workflows/update-session-config.yml`
- `collector/sync_secrets.py`

## Files explicitly OUT of scope

- **`deploy/deploy-data.sh`** — o `source` do lado do script está certo; o problema
  é como o arquivo é **gerado**. Não mexa no consumidor.
- **`deploy/deploy-manual.sh`** — é o exemplar. Copiar dele, nunca editar.
- **`deploy/checar-pii-no-git.sh`** — a guarda está correta.
- **`.github/workflows/deploy.yml`** — o `StrictHostKeyChecking=no` dele é o mesmo
  problema, mas ele **não transporta segredo** (só publica `web/`). Fica registrado
  como dívida e sai do escopo, para este plano não virar reforma do canal inteiro.
- A rotação de credencial em si — é ação do operador, não do executor. Ver
  "Maintenance notes".

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| YAML válido | `python3 -c "import yaml; yaml.safe_load(open('<arq>'))"` | exit 0 |
| Python | `cd collector && uv run python -c "import sync_secrets"` | exit 0 |
| Campos do cache | ver Step 1 | a lista de campos |

## Steps

### Step 1: confirmar a PII com os próprios olhos (sem imprimir valor)

```bash
python3 - <<'PY'
import json
d = json.load(open('collector/data/loja_cache.json'))
alvo = {'cliente_nome','email','cep','cidade','estado','rastreamento','forma_pagamento','cpf','telefone'}
achou = set()
def anda(o, p=0):
    if p > 4: return
    if isinstance(o, dict):
        achou.update(k for k in o if k in alvo)
        for v in list(o.values())[:60]: anda(v, p+1)
    elif isinstance(o, list):
        for v in o[:60]: anda(v, p+1)
anda(d)
print('campos de PII no loja_cache.json:', sorted(achou) or '(nenhum)')
PY
```

⚠️ **Nunca imprima valores.** O script acima só lista nomes de campo.

**Anote a saída no relatório.** Se vier `(nenhum)`, **pare e reporte** — a premissa
do Step 2 caiu e a decisão muda.

### Step 2: tirar o `loja_cache.json` do cache do Actions

Em `coleta-diaria.yml`, remova a linha do `path:` e explique:

```yaml
          # `collector/data/loja_cache.json` SAIU daqui (plano 180): ele carrega
          # cliente_nome, email, cep, cidade, estado, rastreamento e forma_pagamento
          # por pedido — o mesmo conjunto de PII do loja.json, e o próprio
          # deploy/checar-pii-no-git.sh o classifica como arquivo que não pode ser
          # versionado. O cache do Actions tem retenção própria e é legível por
          # qualquer execução de workflow do repositório. O comentário logo acima
          # dizia que PII "NUNCA entra aqui" — e entrava, por esta linha.
          path: |
            data/cache
```

⚠️ **Consequência real e esperada**: sem esse cache, o `enrich_items()` refaz os
GETs na Loja Integrada a cada run. O comentário do próprio workflow menciona ~1.444
chamadas. **Anote no relatório** que o tempo do job deve subir e que 429 passa a ser
possível.

⚠️ **Não tente resolver isso agora** criptografando o cache ou inventando outro
armazenamento. Se o custo se mostrar alto, é decisão do operador — registre e siga.

**Verify**:

```bash
grep -c 'loja_cache.json' .github/workflows/coleta-diaria.yml   # esperado: 0
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/coleta-diaria.yml'))" && echo "yaml ok"
```

### Step 3: a chave paga sai da lista que vai para o CI

Em `collector/sync_secrets.py`, tire `ANTHROPIC_API_KEY` do conjunto que alimenta
`ACTIONS_KEYS`, **sem** removê-la das outras funções da ferramenta (ela ainda é uma
chave que o operador rotaciona localmente).

Forma alvo: manter `ANTHROPIC_API_KEY` em `ROTATING_KEYS` (rotação local continua) e
**excluí-la explicitamente** de `ACTIONS_KEYS`:

```python
# A chave paga da Anthropic NÃO vai para os secrets do repositório (plano 180):
# .github/workflows/coleta-diaria.yml declara que "a chave paga da API da
# Anthropic/Claude nunca entra neste ambiente", e o texto de IA do painel é gerado
# pela skill `painel-atualiza` no Claude Code local — nenhum workflow usa a chave.
# Depositá-la no cofre do repositório só ampliava a superfície de exposição de uma
# credencial que ninguém lá consome. Rotação local continua valendo (ROTATING_KEYS).
NAO_VAO_PARA_ACTIONS = {"ANTHROPIC_API_KEY"}
ACTIONS_KEYS = [k for k in (ROTATING_KEYS + CONFIG_KEYS + GA4_KEYS) if k not in NAO_VAO_PARA_ACTIONS]
```

⚠️ **Leia as linhas 85-86 e 106-118 antes** — `ACTIONS_KEYS` é usada em mais de um
lugar (o `present`/`missing` e o `gh secret set`). Confirme que a exclusão não faz a
ferramenta reclamar de "faltando".

**Verify**:

```bash
cd collector && uv run python -c "
import sync_secrets as s
assert 'ANTHROPIC_API_KEY' not in s.ACTIONS_KEYS, 'ainda vai para o Actions!'
assert 'ANTHROPIC_API_KEY' in s.ROTATING_KEYS, 'sumiu da rotacao local!'
print('ok: fora do Actions, dentro da rotacao')
"
```

⚠️ Note que a verificação acima checa a **estrutura de dados**, não o texto do
arquivo — um `grep` por `ANTHROPIC_API_KEY` continuará achando ocorrências (na
`ROTATING_KEYS` e no comentário), e isso é correto.

### Step 4: o `secrets.env` passa a ser seguro para `source`

Em `coleta-diaria.yml`, escreva os valores com aspas simples e escape:

```bash
            # Aspas simples + escape (plano 180): este arquivo é lido com `source`
            # pelo deploy-data.sh, ou seja, é EXECUTADO como shell. Com `%s` cru,
            # uma passphrase com espaço quebra o source, e com backtick, $(...) ou
            # ';' o VALOR DO SEGREDO executa comandos dentro do processo que segura
            # a chave de deploy. Hoje não dispara — é armadilha guardada para a
            # próxima rotação de senha.
            esc() { printf "%s" "$1" | sed "s/'/'\\\\''/g"; }
            {
              printf "SSH_HOST='%s'\n"       "$(esc "$SSH_HOST")"
              printf "SSH_USER='%s'\n"       "$(esc "$SSH_USER")"
              printf "SSH_PORT='%s'\n"       "$(esc "$SSH_PORT")"
              printf "SSH_PASSPHRASE='%s'\n" "$(esc "$SSH_PASSPHRASE")"
            } > "$HOME/.emaus-deploy/secrets.env"
            chmod 600 "$HOME/.emaus-deploy/secrets.env"
```

⚠️ **Teste o escape localmente antes de commitar** — é a parte mais fácil de errar:

```bash
esc() { printf "%s" "$1" | sed "s/'/'\\\\''/g"; }
for v in "simples" "com espaco" "com'aspa" 'com`crase`' 'com$(cmd)' "com;ponto" "a'b'c"; do
  printf "X='%s'\n" "$(esc "$v")" > /tmp/t.env
  ( set -u; . /tmp/t.env; [ "$X" = "$v" ] && echo "ok: [$v]" || echo "FALHOU: [$v] -> [$X]" )
done
rm -f /tmp/t.env
```

**Esperado**: `ok` nos 7. **STOP condition**: qualquer `FALHOU`.
**Cole essa saída no relatório.**

⚠️ `chmod 600` no `secrets.env` é acréscimo deliberado — o diretório já é 700, mas
o arquivo não tinha modo próprio.

### Step 5: os três workflows que transportam segredo verificam o host

Em `sync-config.yml`, `diag-server.yml` e `update-session-config.yml`, troque o
`StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null` por uma verificação real.

**Siga o exemplar**: `deploy/deploy-manual.sh:35-38` (o comentário) e `:46` (a
linha). Leia os dois antes de escrever.

Como o CI não tem o `known_hosts` do operador, o caminho é gerar por `ssh-keyscan`
**uma vez** e fixar — mas isso é TOFU (confia na primeira vez), que é melhor que
nada e pior que pinar. A decisão de criar um secret novo com a chave do host é do
operador.

**Por isso, este passo tem duas saídas — escolha e documente:**

- **(a) Se existir um secret com a chave do host** (procure por algo como
  `SSH_KNOWN_HOSTS` em `sync_secrets.py` e nos workflows): use-o, com
  `StrictHostKeyChecking=yes`.
- **(b) Se não existir**: **PARE e reporte.** Não invente o secret, não deixe
  `ssh-keyscan` sem pinagem fingindo que resolveu. Escreva no relatório o que falta
  e qual seria a linha final.

**Verify (só no caso (a))**:

```bash
grep -c 'StrictHostKeyChecking=no' .github/workflows/sync-config.yml .github/workflows/diag-server.yml .github/workflows/update-session-config.yml
```
Esperado: 0 em cada.

### Step 6: os YAML continuam válidos

```bash
for f in .github/workflows/*.yml; do
  python3 -c "import yaml,sys; yaml.safe_load(open('$f'))" && echo "ok: $f"
done
```

## Done criteria

```bash
test $(grep -c 'loja_cache.json' .github/workflows/coleta-diaria.yml) -eq 0 && echo "ok: PII fora do cache"
cd collector && uv run python -c "
import sync_secrets as s
assert 'ANTHROPIC_API_KEY' not in s.ACTIONS_KEYS
assert 'ANTHROPIC_API_KEY' in s.ROTATING_KEYS
print('ok: chave paga fora do Actions')
" && cd ..
grep -q "SSH_PASSPHRASE='%s'" .github/workflows/coleta-diaria.yml && echo "ok: secrets.env com aspas"
for f in .github/workflows/*.yml; do python3 -c "import yaml; yaml.safe_load(open('$f'))" || echo "YAML QUEBRADO: $f"; done
# os arquivos exemplares nao podem ter sido tocados
git diff --name-only HEAD | grep -qE 'deploy/(deploy-manual|checar-pii|deploy-data)' && echo "FALHA: mexeu no exemplar" || echo "ok: exemplares intactos"
git status --short
```

Mais: os campos de PII do Step 1, os 7 casos de escape do Step 4, e a decisão
(a)/(b) do Step 5, todos no relatório.

## STOP conditions

Pare e reporte se:

- O Step 1 não encontrar PII no `loja_cache.json`.
- Algum caso do escape do Step 4 falhar.
- Não existir secret com a chave do host (Step 5, caso (b)).
- Remover `ANTHROPIC_API_KEY` de `ACTIONS_KEYS` fizer `sync_secrets.py` reclamar de
  chave faltando.
- Você se pegar editando `deploy/deploy-data.sh` ou `deploy/deploy-manual.sh`.

## Maintenance notes

- 🔴 **Ação do OPERADOR, não do executor**: depois deste plano, considerar a chave
  da Anthropic como potencialmente exposta se `sync_secrets.py --apply` já foi
  rodado alguma vez — nesse caso ela está no cofre de secrets do repositório. A
  resposta certa é **rotacionar**, não só remover. Remover apaga do cofre; não
  desfaz o tempo em que esteve lá.
- **O cache que saiu tem custo.** Se o job passar a esbarrar em 429 da Loja
  Integrada, as opções são: cachear só a parte sem PII (o `catalog`, separado dos
  `items`), ou aceitar o tempo maior. Cachear o arquivo inteiro de novo não é opção.
- **A dívida que fica**: `deploy.yml` continua com `StrictHostKeyChecking=no`. Ele
  não transporta segredo, mas publica código — e é o único dos quatro canais SFTP
  do repo que não verifica. Fica para plano próprio.
- **A lição de método**: os três primeiros problemas tinham um comentário ao lado
  afirmando o contrário do que o código fazia. Comentário não é verificação — se um
  comentário faz uma afirmação testável ("PII nunca entra aqui"), vale escrever o
  teste que a prova.
