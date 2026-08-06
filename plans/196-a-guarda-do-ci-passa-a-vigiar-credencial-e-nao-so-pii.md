# Plano 196: A guarda do CI passa a vigiar credencial, e não só PII

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- deploy/checar-pii-no-git.sh .gitignore`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: S
- **Risco**: LOW — só acrescenta padrões a uma guarda que já existe
- **Depende de**: `plans/195-o-htpasswd-aposentado-sai-do-repositorio.md` — **obrigatório**.
  O padrão `(^|/)\.htpasswd$` deste plano acusa `web/.htpasswd`, que **está
  versionado hoje**. Se o 195 (que o remove) não tiver rodado antes, a guarda falha
  na hora e o executor bate na condição de PARADA "acusou algo já versionado" —
  aconteceu exatamente isso na primeira tentativa, em 2026-08-06. Execute o 195
  primeiro, ou parta da branch dele.
- **Categoria**: security
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

`deploy/checar-pii-no-git.sh` roda no CI a cada push e recusa PII de cliente
versionada. Foi criado pelo plano 139 e o próprio `testes.yml:94-96` explica o
motivo:

> A guarda de PII existia desde o plano 139 e a ÚNICA menção a ela em todo o
> repositório era o comentário de uso dentro do próprio script. O repo tem o
> hábito documentado de `git add -f` para contornar o .gitignore — que é
> exatamente o gesto que esta guarda existe para pegar.

Só que a lista de padrões dela cobre **apenas dado de cliente**:

```bash
for padrao in 'loja\.json' 'loja_cache\.json' '\.sqlite' '\.db$' '\.sql$' '\.csv$' '\.xlsx$'; do
```

Nenhum padrão de **credencial**. E existem credenciais no diretório de trabalho,
protegidas apenas pelo glob largo `.gitignore:7` (`collector/*.json`):

- uma chave privada de **service account do Google Cloud** em `collector/`
- um **token OAuth** em `collector/`

(Não cito nomes completos nem valores. Localize com
`ls collector/*.json` e trate cada um com cuidado.)

A prova de que o glob não basta está no próprio repositório:
**`collector/roteiros_claude.json` está versionado** — apesar de casar com
`collector/*.json`. Alguém usou `git add -f`. O gesto acontece de verdade, e é
rotina aqui (`plans/` inteiro depende dele).

Se o mesmo gesto atingir um `.json` de credencial em vez de um de conteúdo, a
guarda deixa passar em silêncio. Uma chave de service account commitada é
comprometimento **permanente** do projeto no GCP, mesmo depois de removida do
índice.

**Nada está vazado hoje.** Este plano fecha a lacuna antes que esteja.

## Estado atual

### A lista de padrões — `deploy/checar-pii-no-git.sh:8-20`

```bash
# Versionados de propósito e SEM PII (DDL/DML puro). Se entrar um .sql novo,
# classifique antes de acrescentar aqui. (139)
PERMITIDOS='deploy/merge-clientes.sql'

# 1) nada com PII no índice
for padrao in 'loja\.json' 'loja_cache\.json' '\.sqlite' '\.db$' '\.sql$' '\.csv$' '\.xlsx$'; do
  achados="$(git ls-files | grep -E "$padrao" | grep -vxF "$PERMITIDOS" || true)"
  if [ -n "$achados" ]; then
    echo "FALHA: versionado e não deveria estar:"; echo "$achados" | sed 's/^/    /'
    falhou=1
  fi
done
```

### A segunda seção — `deploy/checar-pii-no-git.sh:22-27`

```bash
# 2) as convenções de backup também precisam estar cobertas
for f in clientes.sqlite.bak clientes.sqlite.gz clientes.db dump.sql \
         web/data/loja.json collector/data/loja_cache.json; do
  git check-ignore -q "$f" || { echo "FALHA: $f NÃO está no .gitignore"; falhou=1; }
done
```

Este laço é o padrão a seguir para a parte de `.gitignore` do passo 3.

### Onde roda — `.github/workflows/testes.yml`

```yaml
      - name: Nenhuma PII de cliente versionada
        run: bash deploy/checar-pii-no-git.sh
```

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Rodar a guarda | `bash deploy/checar-pii-no-git.sh` | exit 0, "limpo" |
| Ver o que está versionado em collector | `git ls-files collector/ \| grep "\.json$"` | hoje: `roteiros_claude.json` |
| Sintaxe do shell | `bash -n deploy/checar-pii-no-git.sh` | exit 0 |

## Escopo

**Em escopo**:
- `deploy/checar-pii-no-git.sh` — padrões de credencial + varredura de conteúdo
- `.gitignore` — padrões explícitos para os arquivos de credencial

**Fora de escopo**:
- Remover `collector/roteiros_claude.json` do git. Ele **não** é credencial (é
  conteúdo autoral); só serve de prova de que `git add -f` acontece. Se for
  removido, este plano perde o exemplo mas nada quebra — não é decisão sua.
- Rotacionar as credenciais existentes. Nada foi vazado; não há o que rotacionar.
- `web/.htpasswd` — é o plano 195. Este plano **impede que volte**; aquele remove.
- Instalar ferramenta externa de secret scanning (`gitleaks`, `trufflehog`).
  Acrescentaria dependência ao CI para o que 15 linhas de `grep` resolvem.

## Git

- Branch: `advisor/196-guarda-de-credencial`
- Mensagem: `Plano 196: a guarda do CI passa a vigiar credencial, e nao so PII`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: acrescentar os padrões de nome

Em `deploy/checar-pii-no-git.sh`, logo após o laço da seção 1, acrescente uma
seção nova:

```bash
# 1b) nada de CREDENCIAL no índice (plano 196).
#
# A guarda nasceu (139) olhando só PII de cliente. Mas o mesmo gesto que ela existe
# para pegar — o `git add -f`, que este repo usa de rotina para versionar plans/ —
# aplicado a um .json de credencial em vez de um .csv de cliente passava em silêncio.
# Existem no diretório de trabalho uma chave de service account do Google Cloud e um
# token OAuth, protegidos apenas pelo glob largo `collector/*.json` do .gitignore. E a
# prova de que o glob é contornável está versionada: collector/roteiros_claude.json
# casa com ele e está no índice.
#
# Uma chave de service account commitada é comprometimento PERMANENTE do projeto no
# GCP — remover do índice não desfaz. Por isso a falha aqui manda ROTACIONAR, não só
# apagar.
CRED_PERMITIDOS='collector/roteiros_claude.json'
# TEMPLATES nunca são credencial: `.example`/`.sample`/`.template`/`.dist` é a convenção
# universal de "arquivo de exemplo, sem valor real", e este repo a usa de verdade —
# `collector/.env.example` (23 chaves, todas com placeholder tipo "cole aqui...") e
# `web/config.sample.php` são versionados DE PROPÓSITO. Excluí-los aqui é precisão do
# padrão, não afrouxamento: eles não contêm segredo nenhum. (Medido em 2026-08-06,
# depois de a primeira versão deste padrão acusar `.env.example` como credencial.)
TEMPLATES='\.(example|sample|template|dist)$'
for padrao in '(^|/)\.env($|\.)' '\.pem$' '\.p12$' '\.pfx$' \
              '(^|/)id_(rsa|dsa|ecdsa|ed25519)$' '(^|/)\.htpasswd$' \
              '.*service.?account.*\.json$' '.*-[0-9a-f]{12}\.json$' \
              '.*token.*\.json$' '(^|/)creds\.json$'; do
  achados="$(git ls-files | grep -E "$padrao" | grep -vE "$TEMPLATES" | grep -vxF "$CRED_PERMITIDOS" || true)"
  if [ -n "$achados" ]; then
    echo "FALHA: CREDENCIAL versionada — remova do índice E ROTACIONE no provedor:"
    echo "$achados" | sed 's/^/    /'
    falhou=1
  fi
done
```

> O padrão `.*-[0-9a-f]{12}\.json$` casa o formato de nome que o Google Cloud dá
> às chaves de service account que ele emite. `.*token.*\.json$` casa o token
> OAuth. Confira que os arquivos que existem hoje em `collector/` casam:
> `ls collector/*.json | grep -E '.*-[0-9a-f]{12}\.json$|.*token.*\.json$'` deve
> listar os dois arquivos de credencial e **não** listar `roteiros_claude.json`.

**Verifique**: `bash -n deploy/checar-pii-no-git.sh` → exit 0
**Verifique**: `bash deploy/checar-pii-no-git.sh` → exit 0 (nada versionado hoje)

### Passo 2: varrer o conteúdo, não só o nome

Nome de arquivo é contornável: basta renomear. Acrescente uma seção que olha
**dentro** dos arquivos versionados:

```bash
# 1c) nem chave privada escondida dentro de arquivo de nome inocente (plano 196).
# Nome é contornável — renomear a chave para `config.json` passaria pela seção 1b.
# O cabeçalho PEM, não: ele está dentro do arquivo, qualquer que seja o nome.
# `git grep` só olha o que está VERSIONADO, que é exatamente o escopo desta guarda.
if git grep -lE '^-----BEGIN [A-Z ]*PRIVATE KEY-----' -- . >/dev/null 2>&1; then
  echo "FALHA: chave privada (cabeçalho PEM) dentro de arquivo versionado:"
  git grep -lE '^-----BEGIN [A-Z ]*PRIVATE KEY-----' -- . | sed 's/^/    /'
  echo "    -> remova do índice E ROTACIONE a chave no provedor."
  falhou=1
fi
```

> ⚠️ Cuidado: este próprio arquivo de guarda passa a **conter** a string
> `BEGIN ... PRIVATE KEY` dentro do padrão. O `^` no regex exige que o cabeçalho
> esteja no **início da linha**, e aqui ele está no meio de uma linha de shell —
> por isso não casa consigo mesmo. **Confirme rodando**: se a guarda acusar o
> próprio script, o regex está errado.

**Verifique**: `bash deploy/checar-pii-no-git.sh` → exit 0, e **não** acusa
`deploy/checar-pii-no-git.sh`

### Passo 3: exigir os padrões no `.gitignore`

No laço da seção 2 (`git check-ignore`), acrescente os arquivos de credencial que
existem hoje. Use os **nomes reais** (descubra com `ls collector/*.json`), mais
os genéricos:

```bash
for f in clientes.sqlite.bak clientes.sqlite.gz clientes.db dump.sql \
         web/data/loja.json collector/data/loja_cache.json \
         web/.htpasswd collector/.env .env; do
  git check-ignore -q "$f" || { echo "FALHA: $f NÃO está no .gitignore"; falhou=1; }
done
```

E no `.gitignore`, na seção de segredos do topo, torne explícito o que hoje só o
glob largo cobre:

```
# Credenciais nomeadas (plano 196). O glob `collector/*.json` acima já as pega, mas
# ele é largo demais para ser óbvio: `collector/roteiros_claude.json` está versionado
# apesar de casar com ele (entrou por `git add -f`). Nome explícito = quem lê o
# .gitignore vê o que é segredo, e a guarda do CI tem o que checar.
collector/*service-account*.json
collector/*token*.json
**/*.pem
**/id_rsa
**/id_ed25519
```

> Se já houver linha equivalente no `.gitignore`, **não duplique** — confira antes
> com `grep -n "service-account\|token" .gitignore`.

**Verifique**: `bash deploy/checar-pii-no-git.sh` → exit 0

### Passo 4: provar que a guarda morde

A guarda passar num repo limpo **não prova nada**. Force cada caso e confirme que
ela recusa. Use um clone descartável para não sujar o repositório real:

```bash
TMP="$(mktemp -d)"
git clone --no-hardlinks . "$TMP/repo" >/dev/null 2>&1
cd "$TMP/repo"

# caso 1: nome de service account
echo '{}' > collector/emaus-000000-aaaaaaaaaaaa.json
git add -f collector/emaus-000000-aaaaaaaaaaaa.json
bash deploy/checar-pii-no-git.sh; echo "esperado: FALHA (rc=$?)"

# caso 2: chave privada com nome inocente
git reset --hard >/dev/null
printf -- '-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----\n' > web/config-inocente.json
git add -f web/config-inocente.json
bash deploy/checar-pii-no-git.sh; echo "esperado: FALHA (rc=$?)"

# caso 3: .htpasswd de volta
git reset --hard >/dev/null
echo 'x:y' > web/.htpasswd
git add -f web/.htpasswd
bash deploy/checar-pii-no-git.sh; echo "esperado: FALHA (rc=$?)"

cd - >/dev/null && rm -rf "$TMP"
```

**Esperado**: os **três** casos imprimem `FALHA` e saem com código ≠ 0. Se algum
passar, o padrão correspondente está errado — conserte antes de seguir.

⚠️ Os valores acima são **fictícios de propósito** (`fake`, `x:y`). Nunca use
credencial real num teste, nem num clone descartável.

### Passo 5: nada a mudar no workflow

`.github/workflows/testes.yml` já chama `bash deploy/checar-pii-no-git.sh`. Os
padrões novos entram automaticamente.

**Verifique**: `grep -c "checar-pii-no-git.sh" .github/workflows/testes.yml` → `1`

## Plano de teste

- **Sem arquivo de teste novo**: a guarda **é** o teste. O que faltava era prova
  de que ela morde — e é o passo 4, com os três casos forçados num clone
  descartável.
- **Regressão**: `bash deploy/checar-pii-no-git.sh` continua saindo 0 no repo real.

## Critérios de pronto

- [ ] `bash -n deploy/checar-pii-no-git.sh` → exit 0
- [ ] `bash deploy/checar-pii-no-git.sh` → exit 0 no repositório real
- [ ] A guarda **não** acusa a si mesma (`deploy/checar-pii-no-git.sh` não aparece
      na saída)
- [ ] Os **três** casos do passo 4 fazem a guarda falhar
- [ ] `git check-ignore -q collector/.env && echo ok` → `ok`
- [ ] Nenhum valor real de credencial aparece em qualquer arquivo alterado
- [ ] `git status` mostra só `deploy/checar-pii-no-git.sh` e `.gitignore`
- [ ] Linha do 196 atualizada em `plans/README.md`

## Condições de PARADA

- A guarda acusar algo **já versionado** no repositório real. Isso significa que
  há credencial no índice **agora** — não é um plano de prevenção, é um
  incidente. PARE, não commite, e reporte imediatamente: o encaminhamento é
  rotação no provedor, e isso é decisão do operador.
- A guarda acusar a si mesma ou algum arquivo legítimo (falso positivo). Ajuste o
  padrão; não acrescente à lista de permitidos para calar o alarme.
- `git grep` não estiver disponível no runner. Improvável, mas se acontecer, o
  fallback é `grep -rl` sobre `git ls-files` — não remova a seção 1c.

## Notas de manutenção

- **O que revisar no PR**: que os três casos do passo 4 foram de fato executados
  e falharam. Guarda que nunca foi vista recusando nada é decoração — é a lição
  registrada nos planos 177 e 182 deste mesmo repositório.
- **Falso positivo futuro**: se um arquivo legítimo casar (ex.: um fixture de
  teste com nome parecido com chave), a saída certa é **renomear o fixture**, não
  afrouxar o padrão.
- **O que esta guarda não faz**: não detecta chave em variável dentro de código
  (`$API_KEY = "..."`). Para isso existe secret scanning de verdade; foi
  deliberadamente deixado de fora por não valer a dependência. Se um dia valer, o
  lugar é um step próprio no `testes.yml`, não este script.
- **Ligação com o 195**: aquele remove o `.htpasswd`; o padrão `\.htpasswd$` daqui
  impede que volte por `git add -f`.
