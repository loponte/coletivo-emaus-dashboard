# Plan 181: a documentação para de mandar fazer à mão o que já é automático

> ## 🔴 ERRATA (2026-08-05) — o Step 3b pedia algo IMPOSSÍVEL
>
> O plano mandava trocar o passo 1 da skill ("rodar a coleta do zero") por *"usar o
> que já está em disco/produção, e só coletar se estiver faltando"*. **Isso não é
> implementável sem mudar código** — e o próprio plano proíbe tocar em código.
>
> A prova está no docstring do `collector/collect.py`, linha 13:
> ```
> uv run collect.py --emit-ai PATH   (coleta + despeja os 3 prompts em PATH, zero API
> ```
> **"coleta + despeja"**: a coleta é parte do modo, por desenho. Não existe flag de
> reuso; `ai_prompts.json` não é artefato publicado (é montado na hora, a partir dos
> dados vivos); e a skill não tem acesso a produção por SFTP. Quem *não* coleta é o
> `--apply-ai` (linha 15), que é o caminho de volta.
>
> **Eu escrevi o Step 3b presumindo o reuso sem verificar.** O executor investigou o
> `argparse`, confirmou que `--emit-ai` sempre força coleta real, chegou a escrever
> uma versão que prometia reuso e **a reverteu** por não ser sustentável — depois
> parou na STOP condition que o próprio plano previa. Decisão certa: a instrução
> errada aqui faria um agente futuro publicar número velho.
>
> **Correção adotada — ajustar a prosa, não a instrução.** O passo 1 continua
> rodando `--emit-ai`, e o texto passa a explicar *por que* ele coleta e por que isso
> não duplica o CI: o `coleta-diaria.yml` publica os **números**; a skill gera o
> **texto**, e precisa dos dados na mão para montar o prompt. Com o aviso de não
> rodar à toa no mesmo dia, por causa de `data/history/*.jsonl`.
>
> **A lição**: ao planejar mudança de documentação que descreve um comando, ler o
> `--help`/docstring **do comando** antes de afirmar o que ele pode fazer. Eu tratei
> "usar o que está em disco" como opção óbvia; era ficção.
>
> Alternativa registrada para o futuro, se algum dia incomodar: acrescentar um modo
> `--emit-ai --from-cache` que leia o que o CI já commitou. É mudança de código, logo
> plano próprio.

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat f49441b..HEAD -- README.md docs/painel-atualiza.SKILL.md`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: BAIXO — só texto, nenhum comportamento muda
- **Depends on**: nenhum
- **Category**: docs
- **Planned at**: commit `f49441b`, 2026-08-05

## Why this matters

A documentação do repositório afirma, em sete lugares, coisas que **deixaram de ser
verdade** e que levam o operador (e um agente que leia o `SKILL.md`) a fazer
trabalho desnecessário ou perigoso.

O pior é `docs/painel-atualiza.SKILL.md`: esse arquivo é **copiado para
`~/.claude/skills/`** e dirige o comportamento de um agente. Ele manda, como passo
1, rodar "a coleta inteira de Instagram, GA4 e Meta Ads, do zero" — trabalho que o
CI já fez às 06:13, e que ainda cria o conflito de escrita em `data/history/` que
a memória do projeto documenta como coisa a evitar.

Um detalhe agrava: já existe **contradição interna** no README. A linha 5-6 diz que
o coletor roda sozinho via GitHub Actions; as linhas 87-92 dizem que o Actions não
é caminho de coleta nem de deploy. As duas coisas não podem ser verdade.

Conferi cada afirmação contra o código:

| onde | o que diz | realidade |
|---|---|---|
| `README.md:5-6` | coletor roda "algumas vezes por dia" | o único cron é `13 9 * * *` — **uma vez**, 06:13 BRT |
| `README.md:68` | `deploy.yml` "⚠️ Actions morto por billing" | funciona; deploy verde em 49 s em 05/08 |
| `README.md:87-92` | "O Actions não é caminho de deploy nem de coleta"; "todo run morre em startup_failure"; "o `daily.yml` foi removido — não vamos usar" | falso nos três pontos: `deploy.yml` dispara sozinho em push a `web/**` e `coleta-diaria.yml` coleta às 06:13 |
| `README.md:78` | `uv run collect.py` = "coleta completa (com IA via Claude)" | `IA_VIA_API` é **off** por padrão (`collector/llm.py:41`) — esse comando **não** gera IA |
| `README.md:64` | `web/data/` = "artefatos **públicos**" | `web/.htaccess:29` bloqueia `^(inc\|data\|relatorios)/`, e o comentário ao lado registra que deixá-los públicos foi **incidente em 03/08** |
| `README.md:67-68` | a árvore lista só `deploy.yml` | existem **6** workflows |
| `SKILL.md:19-20`, `:124` | "Esta skill é a ÚNICA coisa que atualiza os números"; "o Actions está morto por billing, todo run dá startup_failure" | falso |

O item de `web/data/` é o mais perigoso: chamar de "público" um diretório que
contém `cliente_nome`, `email` e `cep` por pedido convida exatamente o incidente
que o `.htaccess` documenta ter acontecido.

## Current state

### `README.md:5-6`

```
grava texto analítico por **IA (Claude)**. O coletor roda **sozinho, algumas
vezes por dia** via GitHub Actions.
```

### `README.md:64` e `:67-68`

```
│   └── data/                    # dashboard.json · loja.json · ads.json (artefatos públicos)
...
├── .github/workflows/
│   └── deploy.yml               # sobe web/ pra HostGator (⚠️ Actions morto por billing)
```

### `README.md:74-92`

```
## Rodar a coleta manualmente

​```bash
cd collector
uv run collect.py            # coleta completa (com IA via Claude)
uv run collect.py --no-ai    # pula a geração via Claude
uv run test_provider.py      # confere que o provedor é Claude (e que não sobrou Gemini)
​```

## Deploy (HostGator)

> ⚠️ **O GitHub Actions não é caminho de deploy nem de coleta neste projeto.** Todo run
> morre em `startup_failure` (0 s) desde ~10/07 por billing da conta. O `daily.yml`
> (coleta agendada que commitava os JSON) foi **removido** em 27/07 por decisão do
> operador — não vamos usar. Publicar é pelos scripts de `deploy/`:
> **dado** = `./deploy/deploy-data.sh`, **código** = `./deploy/deploy-manual.sh`.
> O `deploy.yml` continua no repo, mas está morto pelo mesmo motivo.
```

### `docs/painel-atualiza.SKILL.md:19-20` e `:124`

```
**Esta skill é a ÚNICA coisa que atualiza os números do painel.** O `daily.yml` foi removido
(decisão do operador, 27/07/2026) e o Actions está quebrado por billing — ninguém coleta
```

```
   o Actions está morto por billing, todo run dá `startup_failure`.
```

### A realidade, verificável

```bash
ls -1 .github/workflows/                              # 6 arquivos
grep -n 'cron' .github/workflows/coleta-diaria.yml    # 13 9 * * *  (06:13 BRT)
grep -n -A4 'RewriteRule' web/.htaccess                # bloqueia ^(inc|data|relatorios)/
grep -n 'IA_VIA_API' collector/llm.py                  # off por default
```

## Files in scope

- `README.md`
- `docs/painel-atualiza.SKILL.md`
- `collector/.env.example` — **criar**

## Files explicitly OUT of scope

- **Qualquer arquivo de código.** Este plano não muda comportamento nenhum.
- `plans/` — o revisor mantém.
- `~/.claude/skills/painel-atualiza/` — **fora do repositório.** O `SKILL.md` do
  repo é a fonte; sincronizar a cópia instalada é ação do operador. Registre no
  relatório que ela precisa ser re-copiada.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Conferir cron | `grep -n 'cron' .github/workflows/*.yml` | uma linha |
| Contar workflows | `ls -1 .github/workflows/ \| wc -l` | 6 |
| Conferir .htaccess | `grep -n 'RewriteRule' web/.htaccess` | bloqueia `data/` |

## Steps

### Step 1: reconferir cada afirmação antes de reescrever

Rode os quatro comandos da seção "A realidade, verificável" e **cole a saída no
relatório**. Se algum divergir do que este plano afirma, **pare e reporte** — a
documentação nova não pode nascer errada por copiar o plano em vez de o código.

### Step 2: o README passa a descrever o que existe

**2a.** Linhas 5-6 — a frequência real:

```
grava texto analítico por **IA (Claude)**. O coletor roda **sozinho, uma vez por
dia (06:13 BRT)** pelo GitHub Actions (`coleta-diaria.yml`).
```

**2b.** Linha 64 — `web/data/` **não** é público:

```
│   └── data/                    # dashboard.json · loja.json · ads.json — NÃO são públicos:
│                                #   web/.htaccess bloqueia ^data/ (loja.json tem nome,
│                                #   e-mail e CEP por pedido). Quem serve é api/data.php,
│                                #   com checagem de papel.
```

**2c.** Linhas 67-68 — a lista real de workflows:

```
├── .github/workflows/           # 6 workflows
│   ├── deploy.yml               # sobe web/ pra HostGator em todo push que toca web/**
│   ├── coleta-diaria.yml        # coleta + publica os JSON, 06:13 BRT (plano 172)
│   ├── testes.yml               # roda os testes do collector
│   ├── sync-config.yml          # aplica segredos no painel-config.php do servidor
│   ├── update-session-config.yml
│   └── diag-server.yml          # diagnóstico do servidor por SFTP
```

**2d.** Linha 78 — o comando não gera IA por padrão:

```bash
uv run collect.py            # coleta os números (a IA NÃO roda: IA_VIA_API é off por
                             # padrão — o texto vem da skill painel-atualiza)
uv run collect.py --no-ai    # idem, explicitando que não há IA no caminho
uv run test_provider.py      # confere que o provedor é Claude e que IA_VIA_API está off
```

**2e.** Linhas 87-92 — o bloco inteiro do aviso. **Substitua** por:

```
> **O GitHub Actions é o caminho normal de deploy e de coleta desde 04-05/08/2026.**
> O bloqueio por billing que durou de ~10/07 a 04/08 foi resolvido.
>
> - **Código**: todo push no `main` que toca `web/**` dispara o `deploy.yml`, que
>   espelha `web/` para `public_html/` (exceto `data/`). Não precisa rodar nada à mão.
> - **Dado**: `coleta-diaria.yml` roda às 06:13 (BRT), coleta e publica pelo
>   `deploy/deploy-data.sh`.
>
> Os scripts de `deploy/` continuam existindo para publicação manual sob demanda:
> **dado** = `./deploy/deploy-data.sh`, **código** = `./deploy/deploy-manual.sh`.
>
> ⚠️ **Não rode `collect.py` no Mac no mesmo dia em que o CI rodou**: os dois
> escrevem `data/history/*.jsonl`, que é série acumulada e não regenerável.
```

⚠️ **Não apague o histórico do incidente de billing** — a frase "o bloqueio que
durou de ~10/07 a 04/08 foi resolvido" preserva o que aconteceu. Um leitor futuro
que veja runs vermelhos nesse intervalo precisa dessa explicação.

**Verify**:

```bash
grep -c 'morto por billing\|não é caminho de deploy\|startup_failure' README.md   # esperado: 0
grep -c 'artefatos públicos' README.md                                            # esperado: 0
grep -c 'algumas vezes por dia' README.md                                         # esperado: 0
grep -c '06:13' README.md                                                          # esperado: >= 1
```

### Step 3: o SKILL.md para de mandar refazer o que o CI fez

Em `docs/painel-atualiza.SKILL.md`, linhas 19-20 e 124.

**3a.** A abertura:

```
**Esta skill gera o TEXTO de IA do painel** — diagnóstico, recomendações e roteiros.
Os NÚMEROS já vêm do `coleta-diaria.yml`, que roda sozinho às 06:13 (BRT) e publica.
```

**3b.** Onde manda rodar a coleta do zero (procure o passo 1 do fluxo): troque por
usar o que já está em disco/produção, e **só** coletar se estiver faltando.

⚠️ **Isto é mudança de instrução operacional, não só de texto.** Se você não
conseguir determinar, lendo o arquivo, qual é o caminho certo sem coletar do zero,
**PARE e reporte** com o trecho — reescrever errado aqui faz um agente publicar
número velho.

**3c.** Linha ~124: remova a afirmação sobre billing.

**Verify**:

```bash
grep -c 'billing\|startup_failure\|ninguém coleta\|ninguem coleta' docs/painel-atualiza.SKILL.md   # esperado: 0
grep -c 'ÚNICA coisa que atualiza os números' docs/painel-atualiza.SKILL.md                        # esperado: 0
```

### Step 4: `collector/.env.example`

Nenhum lugar lista as variáveis que o collector exige. Quem for reconstruir o
ambiente descobre uma de cada vez, por falha silenciosa (vários caminhos são
tolerantes a credencial ausente e devolvem seção mais pobre, sem erro).

Levante a lista **do código**, não de memória:

```bash
grep -rn "os.getenv\|os.environ" collector/*.py | grep -v '/.venv/' | sed 's/^/  /'
```

Crie `collector/.env.example` com **uma linha por variável**, agrupadas por fonte,
cada uma com um comentário do que é e se é obrigatória.

🔴 **NUNCA coloque valor real.** Use placeholder óbvio (`cole-aqui`, `xxxx`). Se
você abrir o `collector/.env` real para conferir nomes, **não copie nenhum valor**.

```bash
# Instagram / Meta (orgânico)
INSTAGRAM_BUSINESS_ID=          # obrigatório
INSTAGRAM_ACCESS_TOKEN=         # obrigatório
META_API_VERSION=v21.0          # opcional (tem default no código)
...
```

Acrescente no fim um bloco comentado com as variáveis que **o CI** exige como
secrets (`SSH_HOST`, `SSH_USER`, `SSH_PORT`, `SSH_PASSPHRASE`,
`SSH_PRIVATE_KEY`) — marcadas como "não vão no `.env`, vão nos secrets do
repositório".

⚠️ Confirme que `.env.example` **não** é pego pelo `.gitignore`:

```bash
git check-ignore -v collector/.env.example
```
Se for ignorado (o `.gitignore` tem `*.env` e `**/.env`), **acrescente a exceção**:

```
!collector/.env.example
```

**STOP condition**: se a exceção não funcionar, pare e reporte em vez de forçar com
`git add -f` — um `.env.example` que só entra por `-f` some na próxima clonagem.

**Verify**:

```bash
test -f collector/.env.example && echo "existe"
git check-ignore -q collector/.env.example && echo "FALHA: ainda ignorado" || echo "ok: versionável"
# nenhum valor que pareça credencial de verdade:
grep -nE '=[A-Za-z0-9_\-]{20,}' collector/.env.example && echo "FALHA: parece ter valor real" || echo "ok: só placeholders"
```

### Step 5: nenhuma contradição sobrou

```bash
grep -n -i 'actions' README.md docs/painel-atualiza.SKILL.md | sed 's/^/  /'
```

Leia cada linha e confirme que todas contam a **mesma** história. **Cole a saída no
relatório.**

## Done criteria

```bash
test $(grep -c 'morto por billing\|startup_failure' README.md docs/painel-atualiza.SKILL.md | awk -F: '{s+=$2} END {print s}') -eq 0 && echo "ok: nenhuma mencao a billing"
test $(grep -c 'artefatos públicos' README.md) -eq 0 && echo "ok: web/data nao e mais 'publico'"
test $(grep -c '06:13' README.md) -ge 1 && echo "ok: horario real documentado"
test -f collector/.env.example && echo "ok: .env.example existe"
git check-ignore -q collector/.env.example && echo "FALHA: ignorado" || echo "ok: versionavel"
# nenhum codigo tocado
git diff --name-only HEAD | grep -vE '^(README.md|docs/|collector/.env.example|.gitignore)$' && echo "FALHA: tocou codigo" || echo "ok: so documentacao"
git status --short
```

## STOP conditions

Pare e reporte se:

- Alguma verificação do Step 1 divergir do que este plano afirma.
- Você não conseguir determinar o fluxo certo do `SKILL.md` (Step 3b).
- A exceção do `.gitignore` para o `.env.example` não funcionar.
- Você encontrar no `.env` real algum valor e sentir vontade de copiá-lo. **Não
  copie.** Nomes, nunca valores.

## Maintenance notes

- 🔴 **Ação do operador depois deste plano**: a cópia instalada da skill em
  `~/.claude/skills/painel-atualiza/` **não** é atualizada por este commit. Ela
  precisa ser re-copiada do repo — senão o agente continua lendo a versão que manda
  refazer a coleta. Este é um modo de falha conhecido do projeto: skill em
  `~/.claude/skills/` apodrece sem deixar rastro no git.
- **A raiz do problema**: a documentação afirmava estado de infraestrutura
  ("o Actions está morto") em vez de intenção ("publicar é por X"). Estado muda;
  quando muda, o texto vira mentira. Onde der, prefira descrever o mecanismo e
  apontar para o arquivo que manda (`.github/workflows/coleta-diaria.yml`), que se
  auto-documenta.
- **O `.env.example` vai envelhecer.** A varredura do Step 4
  (`grep -rn "os.getenv" collector/*.py`) é o jeito de reconferi-lo, e vale repetir
  sempre que uma fonte de dados nova entrar.
