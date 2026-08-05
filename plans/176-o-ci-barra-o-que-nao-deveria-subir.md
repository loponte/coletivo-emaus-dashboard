# Plan 176: o CI barra o que não deveria subir — sintaxe, PII e os testes que já existem

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat f49441b..HEAD -- .github/workflows/ deploy/test-loja-vendas.sh deploy/test-merge-clientes.sh deploy/checar-pii-no-git.sh`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1 — é o plano que impede a recorrência dos outros
- **Effort**: M
- **Risk**: MÉDIO — mexe no caminho que publica em produção
- **Depends on**: nenhum (mas ver "Interação com o 177")
- **Category**: dx
- **Planned at**: commit `f49441b`, 2026-08-05

## Why this matters

Hoje **13 mil linhas de PHP e JS aterrissam em produção sem que nada as tenha
olhado.**

`.github/workflows/deploy.yml` dispara em push no `main` que toque `web/**` e vai
direto ao `lftp mirror`. O job tem exatamente três steps: checkout, mirror, aviso.
Nenhum `php -l`, nenhum `node --check`, nenhum teste.

E `testes.yml` — o workflow que existe — dispara **só** em `collector/**`. Ou seja:
o collector, que não toca produção diretamente, tem 15 testes no CI; o `web/`, que
é publicado em segundos e sem rollback, não tem nenhum gate.

Um `;` faltando em qualquer `.php` vira tela branca em painelemaus.site no minuto
seguinte. Não há build, não há restart, não há staging. E como nenhum `mirror` usa
`--delete` (decisão deliberada), nem remover o arquivo do repositório o tira do
servidor: o conserto é outro push ou SFTP à mão.

Três coisas já existem no repositório e ninguém as executa:

1. **`deploy/test-loja-vendas.sh`** (135 linhas) — o único teste automatizado de
   **dinheiro** do repo. Sobe `php -S`, monta config e sqlite sintéticos, e confere
   o critério de pago, a fronteira de janela, o separador `'T'` da data e o banco
   pré-migração. Não precisa de segredo nem de rede externa.
2. **`deploy/test-merge-clientes.sh`** (84 linhas) — prova que `merge-clientes.sql`
   não duplica item de pedido.
3. **`deploy/checar-pii-no-git.sh`** — recusa `loja.json`, `loja_cache.json`,
   `.sqlite`, `.sql`, `.csv`, `.xlsx` no índice do git, e confere que as convenções
   de backup estão no `.gitignore`. A **única** ocorrência de `checar-pii` em todo o
   repositório é o comentário de uso dentro do próprio script. Ninguém o chama.

Esse último importa porque o repo tem o hábito documentado de `git add -f` para
contornar o `.gitignore` (usado para `plans/`) — que é exatamente o gesto que a
guarda existe para pegar.

E nenhum job tem `timeout-minutes`: um servidor fora do ar transforma a coleta
diária num job que consome o teto de 6 horas do runner, e como `deploy.yml` usa
`cancel-in-progress: false`, a execução seguinte fica enfileirada atrás dele.

## Current state

### `.github/workflows/deploy.yml` — os steps que existem

```yaml
on:
  push:
    branches: [main]
    paths: ["web/**"]
  workflow_dispatch:

concurrency:
  group: deploy-hostgator
  cancel-in-progress: false

jobs:
  deploy:
    runs-on: ubuntu-latest
    env:
      SSH_HOST: ${{ secrets.SSH_HOST }}
      FTP_SERVER: ${{ secrets.FTP_SERVER }}
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      - name: Deploy web/ via SFTP (lftp + chave SSH)
        if: ${{ env.SSH_HOST != '' }}
        ...
      - name: Subir web/ por FTPS (lftp)
        if: ${{ env.SSH_HOST == '' && env.FTP_SERVER != '' }}
        ...
      - name: Aviso (nenhum deploy configurado)
        ...
```

Entre `Checkout` e o `mirror` não há nada.

### `.github/workflows/testes.yml` — os gatilhos

```yaml
on:
  push:
    paths:
      - "collector/**"
      - ".github/workflows/testes.yml"
  pull_request:
    paths:
      - "collector/**"
      - ".github/workflows/testes.yml"
  workflow_dispatch:
```

### Os dois testes shell, e o que eles exigem

`deploy/test-loja-vendas.sh` usa `php -S` em `127.0.0.1:$PORT` e `curl` contra
localhost (linhas 80, 85, 108, 109, 127). **Nenhum segredo, nenhuma rede externa.**
O cabeçalho documenta inclusive o limite conhecido dele:

```
# LIMITE CONHECIDO deste teste: a mutação que remove o `'-3 hours'` do corte NÃO é detectada.
# O ajuste de fuso só muda resultado entre 21h e meia-noite (BRT), e a fixture usa a mesma
# expressão nas duas pontas. Cobrir isso exigiria cravar o relógio — o que deixaria o teste
# flaky 21 h por dia. Fica registrado em vez de fingir cobertura.
```

`deploy/test-merge-clientes.sh` (84 linhas) roda `sqlite3` sobre bancos sintéticos.

### `deploy/checar-pii-no-git.sh` — a guarda que ninguém chama

```bash
#!/usr/bin/env bash
# Confere que nenhum arquivo com PII de cliente está versionado (Plano 139).
# Uso: ./deploy/checar-pii-no-git.sh   → exit 0 quando limpo.
set -uo pipefail
...
PERMITIDOS='deploy/merge-clientes.sql'
for padrao in 'loja\.json' 'loja_cache\.json' '\.sqlite' '\.db$' '\.sql$' '\.csv$' '\.xlsx$'; do
  achados="$(git ls-files | grep -E "$padrao" | grep -vxF "$PERMITIDOS" || true)"
  ...
```

### O exemplar de workflow a seguir

`.github/workflows/testes.yml` é o modelo do repo para "verificação sem segredo,
sem rede e sem deploy". **Leia-o inteiro antes do Step 1** — o estilo dos
comentários, o `permissions: contents: read`, a guarda de contagem e o
`shopt -s nullglob` são a convenção a imitar.

## Files in scope

- `.github/workflows/deploy.yml` — acrescentar step(s) de verificação e `timeout-minutes`
- `.github/workflows/testes.yml` — ampliar gatilho e acrescentar os testes shell
- `.github/workflows/coleta-diaria.yml` — só `timeout-minutes`

## Files explicitly OUT of scope

- **`deploy/test-loja-vendas.sh`, `deploy/test-merge-clientes.sh`,
  `deploy/checar-pii-no-git.sh`** — os três já funcionam. Este plano os **chama**,
  não os reescreve. Se algum falhar ao rodar, isso é achado para o relatório, não
  convite para editar o teste.
- **Os 15 `collector/test_*.py`** — 4 deles não executam asserção nenhuma; isso é o
  plano 177. Não conserte aqui.
- **A lógica do `mirror`** — `--transfer-all`, `--exclude-glob data/` e a ausência
  de `--delete` são decisões registradas. Não mexa.
- `deploy/deploy-manual.sh` e `deploy-data.sh` — outro canal.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| YAML válido | `python3 -c "import yaml,sys; yaml.safe_load(open(sys.argv[1]))" <arquivo>` | exit 0 |
| Rodar os testes shell localmente | `bash deploy/test-loja-vendas.sh` | termina 0 |
| Guarda de PII | `bash deploy/checar-pii-no-git.sh` | exit 0 |
| Sintaxe PHP em massa | ver Step 1 | nenhum erro |

## Steps

### Step 1: descobrir se o repo passa nos próprios gates HOJE

Antes de tornar qualquer coisa obrigatória, meça o estado atual. Um gate que já
nasce vermelho não é gate, é ruído.

```bash
# PHP
find web -name '*.php' -not -path '*/data/*' -print0 | xargs -0 -n1 php -l 2>&1 | grep -v 'No syntax errors' || echo "PHP: tudo limpo"
# JS
for f in web/*.js; do node --check "$f" || echo "FALHOU $f"; done; echo "JS: fim"
# PII
bash deploy/checar-pii-no-git.sh; echo "checar-pii rc=$?"
# os dois testes shell
bash deploy/test-loja-vendas.sh; echo "loja-vendas rc=$?"
bash deploy/test-merge-clientes.sh; echo "merge-clientes rc=$?"
```

**Anote todos os resultados no relatório.**

**STOP condition**: se qualquer um falhar, **pare e reporte** com a saída. Não
conserte o código para o gate passar — descobrir que o repo já está quebrado é o
achado mais valioso deste passo, e consertar é outro plano.

### Step 2: o `deploy.yml` verifica antes de publicar

Acrescente, **entre** o `Checkout` e o primeiro step de deploy, um step de
verificação. Ele precisa fazer o job **falhar** (e portanto não publicar) se algo
não passar.

Forma alvo:

```yaml
      # Gate de publicação (plano 176). Antes disto, um ';' faltando em qualquer .php
      # virava tela branca em painelemaus.site no minuto seguinte: não há build, não há
      # restart, não há staging, e como nenhum mirror usa --delete, nem tirar o arquivo
      # do repo o remove do servidor — o conserto era outro push ou SFTP à mão.
      # Roda ANTES do mirror de propósito: falhar aqui significa não publicar.
      - name: Verificar sintaxe de web/ (php -l + node --check)
        run: |
          set -euo pipefail
          erros=0
          n_php=0
          while IFS= read -r -d '' f; do
            n_php=$((n_php+1))
            php -l "$f" > /dev/null || { echo "::error file=$f::erro de sintaxe PHP"; erros=1; }
          done < <(find web -name '*.php' -not -path 'web/data/*' -print0)
          n_js=0
          shopt -s nullglob
          for f in web/*.js; do
            n_js=$((n_js+1))
            node --check "$f" || { echo "::error file=$f::erro de sintaxe JS"; erros=1; }
          done
          echo "conferidos: $n_php PHP, $n_js JS"
          # Guarda de contagem: se o find/glob parar de casar (renomeação de pasta,
          # mudança de layout), o gate passaria vazio e verde — pior que não existir.
          if [ "$n_php" -lt 10 ] || [ "$n_js" -lt 5 ]; then
            echo "::error::o gate encontrou arquivos de menos ($n_php PHP, $n_js JS) — o padrão de busca quebrou"
            erros=1
          fi
          exit $erros
```

⚠️ **A guarda de contagem não é enfeite.** Sem ela, um `find` que deixa de casar
faz o gate passar verde sem conferir nada — exatamente o modo de falha que o plano
177 documenta nos testes Python.

⚠️ O runner do GitHub tem `php` e `node` pré-instalados no `ubuntu-latest`. **Confirme
no primeiro run** e anote a versão no relatório; se algum faltar, use
`shivammathur/setup-php` / `actions/setup-node` — mas só se faltar.

**Verify**: YAML válido, e o step aparece ANTES dos steps de mirror:

```bash
python3 -c "import yaml,sys; d=yaml.safe_load(open('.github/workflows/deploy.yml')); \
  s=[x['name'] for x in d['jobs']['deploy']['steps']]; print(s); \
  assert s.index('Verificar sintaxe de web/ (php -l + node --check)') < s.index('Deploy web/ via SFTP (lftp + chave SSH)'), 'gate depois do deploy!'"
```

### Step 3: teto de tempo em todos os jobs

Acrescente `timeout-minutes` a cada job de `deploy.yml`, `testes.yml` e
`coleta-diaria.yml`. Valores sugeridos, com o porquê num comentário:

- `deploy.yml`: **15** (o deploy real levou 49 s; 15 min é folga larga)
- `testes.yml`: **15**
- `coleta-diaria.yml`: **45** (o próprio plano 172 registra 10-12 min com cache frio)

```yaml
    # Teto de tempo (plano 176): sem ele, servidor fora do ar consome as 6 h de
    # runner e — com cancel-in-progress: false — enfileira a execução do dia
    # seguinte atrás da travada. Duas manhãs ruins e a publicação para em silêncio.
    timeout-minutes: 15
```

**Verify**:

```bash
grep -c 'timeout-minutes' .github/workflows/deploy.yml .github/workflows/testes.yml .github/workflows/coleta-diaria.yml
```
Esperado: 1 em cada (ou o número de jobs de cada arquivo — confira quantos jobs há).

### Step 4: o `testes.yml` passa a cobrir `web/` e os testes shell

**4a.** Amplie os `paths` para incluir o que os testes shell exercitam:

```yaml
on:
  push:
    paths:
      - "collector/**"
      - "web/**"
      - "deploy/**"
      - ".github/workflows/testes.yml"
  pull_request:
    paths:
      - "collector/**"
      - "web/**"
      - "deploy/**"
      - ".github/workflows/testes.yml"
  workflow_dispatch:
```

**4b.** Acrescente um job (ou steps) que rode os dois testes shell e a guarda de
PII. Eles não precisam de segredo — confirme lendo os arquivos antes.

```yaml
      # Os dois testes shell já existiam e ninguém os executava (plano 176).
      # test-loja-vendas.sh é o ÚNICO teste automatizado de DINHEIRO do repo:
      # sobe `php -S` em localhost, monta config e sqlite sintéticos e confere o
      # critério de pago, a fronteira da janela e o separador 'T' da data.
      # Nenhum dos dois toca a rede externa nem lê segredo.
      - name: Testes shell (endpoint de vendas + merge de clientes)
        run: |
          set -euo pipefail
          bash deploy/test-loja-vendas.sh
          bash deploy/test-merge-clientes.sh

      # A guarda de PII existia desde o plano 139 e a ÚNICA menção a ela em todo o
      # repositório era o comentário de uso dentro do próprio script. O repo tem o
      # hábito documentado de `git add -f` para contornar o .gitignore — que é
      # exatamente o gesto que esta guarda existe para pegar.
      - name: Nenhuma PII de cliente versionada
        run: bash deploy/checar-pii-no-git.sh
```

⚠️ `checar-pii-no-git.sh` usa `git ls-files` e `git check-ignore` — o checkout do
CI precisa do repositório completo. O `actions/checkout@v4` padrão basta (ele traz
o `.git`), mas **confirme no primeiro run** que o script não reclama de shallow
clone. Se reclamar, `fetch-depth: 0` resolve.

**Verify**: YAML válido nos três arquivos, e:

```bash
grep -c 'checar-pii-no-git.sh' .github/workflows/testes.yml      # esperado: 1
grep -c 'test-loja-vendas.sh' .github/workflows/testes.yml       # esperado: 1
grep -c 'test-merge-clientes.sh' .github/workflows/testes.yml    # esperado: 1
```

### Step 5: provar que o gate PEGA de verdade (mutação)

Um gate que nunca reprovou não é gate. Prove os dois, **sem commitar a quebra**:

```bash
cp web/inc/util.php /tmp/util.bak
printf '\n<?php this is not php ;;;\n' >> web/inc/util.php
find web -name '*.php' -not -path 'web/data/*' -print0 | xargs -0 -n1 php -l 2>&1 | grep -v 'No syntax errors'
echo "^ tem que aparecer erro em util.php"
cp /tmp/util.bak web/inc/util.php
php -l web/inc/util.php && echo "restaurado ok"

cp web/app-shared.js /tmp/shared.bak
printf '\nfunction ( { { {\n' >> web/app-shared.js
node --check web/app-shared.js || echo "^ node --check pegou (esperado)"
cp /tmp/shared.bak web/app-shared.js
node --check web/app-shared.js && echo "restaurado ok"

git status --short   # TEM que estar limpo dos dois arquivos
```

**STOP condition**: se `git status` mostrar `web/inc/util.php` ou
`web/app-shared.js` modificados ao final, você não restaurou — **pare e restaure
antes de qualquer commit**.

**Cole no relatório** a prova de que os dois pegaram e de que o `git status` ficou
limpo.

## Interação com o plano 177

O 177 conserta os 4 testes Python que hoje passam sem executar asserção. Os dois
são independentes: este acrescenta gates novos, aquele conserta testes existentes.
**Se os dois forem executados em paralelo**, ambos tocam `testes.yml` — o 177 mexe
na guarda de contagem, este nos `paths` e nos steps. Confira o merge.

## Done criteria

```bash
for f in .github/workflows/deploy.yml .github/workflows/testes.yml .github/workflows/coleta-diaria.yml; do
  python3 -c "import yaml,sys; yaml.safe_load(open('$f'))" && echo "ok yaml: $f"
done
test $(grep -c 'php -l' .github/workflows/deploy.yml) -ge 1 && echo "ok: gate de PHP no deploy"
test $(grep -c 'node --check' .github/workflows/deploy.yml) -ge 1 && echo "ok: gate de JS no deploy"
test $(grep -c 'checar-pii-no-git.sh' .github/workflows/testes.yml) -eq 1 && echo "ok: guarda de PII no CI"
test $(grep -c 'test-loja-vendas.sh' .github/workflows/testes.yml) -eq 1 && echo "ok: teste de dinheiro no CI"
grep -q 'timeout-minutes' .github/workflows/deploy.yml && echo "ok: teto de tempo"
# os scripts NAO podem ter sido editados
git diff --name-only HEAD | grep -qE 'deploy/(test-|checar-)' && echo "FALHA: editou um script de teste" || echo "ok: scripts intactos"
git status --short
```

Mais: a saída do Step 1 (estado atual), a versão de `php`/`node` do runner e a
prova de mutação do Step 5.

## STOP conditions

Pare e reporte se:

- Qualquer verificação do Step 1 falhar no estado atual do repositório.
- O runner não tiver `php` ou `node` (diga qual falta antes de acrescentar setup).
- Algum dos dois testes shell exigir segredo ou rede externa que você não previu.
- O `checar-pii-no-git.sh` reclamar de shallow clone e `fetch-depth: 0` não
  resolver.
- Você se pegar editando um dos três scripts de `deploy/` para fazer o gate passar.
- O `git status` do Step 5 não voltar limpo.

## Maintenance notes

- **A regra que este plano firma**: nada entra em `public_html/` sem ter sido
  olhado por uma máquina. O gate é barato (segundos) e roda antes do mirror, então
  falhar significa **não publicar** — que é o comportamento certo num canal sem
  rollback.
- **O gate é de SINTAXE, não de correção.** Ele pega `;` faltando, não pega lógica
  errada. Cobrir lógica do `web/` exige teste de endpoint no estilo do
  `test-loja-vendas.sh` — que agora roda no CI e é o exemplar para os próximos.
- **A guarda de contagem no gate** existe porque um padrão de busca que para de
  casar deixa o gate verde e vazio. Se a estrutura de pastas mudar, os números
  mínimos precisam mudar junto — e é isso que o erro vai dizer.
- **O que continua sem cobertura**: os 21 endpoints de `web/api/` (só um tem
  teste), os 12 includes, e o comportamento de navegador. O caminho para melhorar
  é acrescentar testes no estilo do `test-loja-vendas.sh`, um endpoint por vez,
  começando pelos que somam dinheiro.
