# Plan 046: Centralizar segredos — `collector/.env` como fonte única + sincronizador para Actions e servidor

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em qualquer
> "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
> **NUNCA imprima, cole ou logue o VALOR de um segredo.** Trabalhe por NOME de chave.
> O sincronizador PASSA os valores direto (arquivo → destino) — nada de ecoar em log/commit.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && ls collector/.env .painel-config.prod.php .github/workflows/*.yml`
> Se `.painel-config.prod.php` ou os workflows mudaram de forma, releia antes de agir.

## Status

- **Priority**: P1 (pedido do operador 2026-07-03: "deixar tudo em um lugar só e você ter acesso")
- **Effort**: M
- **Risk**: MED (mexe em propagação de segredos; erro pode dessincronizar prod). Mitigado por
  dry-run + verificação por-destino. **Reversível** (cada destino tem estado anterior).
- **Depends on**: nada (relaciona-se ao 043, que já fez `collector/.env` ser a fonte do coletor)
- **Category**: dx / ops / segurança
- **Planned at**: commit `main@HEAD 2026-07-03`

## Why this matters

Hoje o **mesmo segredo** vive em até **3 lugares**, e o operador precisa olhar em todos:

| Lugar | Segredos | Quem lê |
|---|---|---|
| **GitHub Actions secrets** | SSH_*, FTP_*, INSTAGRAM_*, ADS_*, LOJA_*, ANTHROPIC_API_KEY, META_API_VERSION | `daily.yml` (coleta) + `deploy.yml` |
| **`collector/.env`** (Mac, gitignored) | LOJA_*, ADS_*, INSTAGRAM_*, ANTHROPIC_*, CLAUDE_MODEL | coletor local (skill `/painel-atualiza`) |
| **`painel-config.php`** (servidor, acima do docroot) | RESEND_API_KEY, OTP_PEPPER, GOOGLE_CLIENT_ID, LOJA_*, sessão, paths | app PHP |

Trocar um token (ex.: IG) exige editar em **2-3 lugares**; conferir um valor exige olhar no
Actions (que **não mostra** o valor) **e** nos arquivos. O operador quer **um lugar só** para
editar, e que o **curador tenha acesso** para manter em dia.

**Meta:** `collector/.env` vira a **fonte única de verdade** no Mac. Um **sincronizador**
propaga dela para os dois destinos derivados:

```
  collector/.env  (ÚNICA fonte — o operador edita só aqui)
        │
        ├─►  gh secret set  ──────────────►  GitHub Actions (daily.yml / deploy.yml)
        └─►  render + SFTP (painel-config)  ─►  /home3/anto0449/painel-config.php (servidor)
```

## Current state (excertos file:line)

- **`collector/.env`** já é a fonte do coletor (Plano 043). Chaves atuais (nomes):
  `LOJA_API_KEY, LOJA_APP_KEY, ADS_ACCOUNT_ID, ADS_ACCESS_TOKEN, INSTAGRAM_BUSINESS_ID,
  INSTAGRAM_ACCESS_TOKEN, ANTHROPIC_API_KEY, CLAUDE_MODEL, AI_PROVIDER_ORDER`.
- **`.painel-config.prod.php`** (repo) é o MODELO do config de produção. Segredos exclusivos
  do PHP que **não** vivem no `.env` hoje: `RESEND_API_KEY`, `OTP_PEPPER`, `GOOGLE_CLIENT_ID`,
  e as `LOJA_API_KEY/LOJA_APP_KEY` (essas coincidem com o `.env`).
- **`.github/workflows/update-session-config.yml`** já mostra o padrão de **SFTP get→edit→put**
  do `painel-config.php` com `php -l` antes de subir (reusar esse mecanismo).
- **`gh secret list`** (só nomes) mostra os 17 secrets do Actions. Valores **não** são legíveis
  de volta pelo `gh` — por isso a fonte única tem que ser um arquivo LOCAL, não o Actions.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Chaves no .env (só nomes) | `grep -oE '^[A-Z_]+=' collector/.env` | lista de nomes |
| Secrets do Actions (nomes) | `gh secret list` | 17 nomes |
| Setar 1 secret (o script faz em loop) | `gh secret set NOME --body "$VAL"` | "✓ Set secret NOME" |
| Lint do config renderizado | `php -l /tmp/painel-config.rendered.php` | "No syntax errors" |
| Dry-run do sync | `python collector/sync_secrets.py --dry-run` | mostra o QUE mudaria, sem valores |

## Scope

**In scope:**
- `collector/.env` — **estender** para conter TODOS os segredos rotativos, incluindo os do PHP
  (`RESEND_API_KEY`, e opcionalmente `OTP_PEPPER`/`GOOGLE_CLIENT_ID` se o operador quiser que o
  sync também os gerencie). É a fonte única. Continua gitignored.
- `collector/sync_secrets.py` (novo) — o sincronizador. Lê o `.env` e propaga:
  1. **GitHub Actions**: `gh secret set` para cada chave da lista de secrets rotativos.
  2. **Servidor**: renderiza `painel-config.php` (a partir de um template PHP + os valores do
     `.env`, preservando os campos STÁVEIS — paths, OWNER, sessão) e sobe via SFTP (reusando o
     mecanismo do `update-session-config.yml`), com `php -l` antes.
- `collector/painel-config.template.php` (novo) — template do config de produção com
  placeholders `{{CHAVE}}` (sem segredos; vai pro git).
- `.github/workflows/sync-secrets.yml` (novo, opcional) — permite rodar o passo do SERVIDOR via
  Actions (que já tem a chave SSH), caso o operador não queira SFTP local.
- `plans/README.md` — status.

**Out of scope (NÃO faça):**
- **Não** commitar `collector/.env` nem valores de segredo (gitignored; o template usa placeholders).
- **Não** mexer nos secrets de INFRA que quase nunca mudam (`SSH_*`, `FTP_*`) — documente-os
  como "geridos à mão" (o sync foca nos ROTATIVOS: tokens/keys). Se o operador quiser, um flag
  `--include-infra` cobre depois.
- **Não** trocar a lógica de leitura do `bootstrap.php`/coletor — só a PROPAGAÇÃO muda.

## Steps

### Step 0: Definir o mapa de propagação (com o operador)
Monte a tabela de qual chave vai para qual destino (o executor confirma com o operador quais
segredos "PHP-only" entram na fonte única):

| Chave | Actions? | painel-config.php? | Observação |
|---|:-:|:-:|---|
| INSTAGRAM_ACCESS_TOKEN | ✓ | — | rotaciona; o mais sensível a expirar |
| INSTAGRAM_BUSINESS_ID | ✓ | — | estável |
| ADS_ACCESS_TOKEN / ADS_ACCOUNT_ID | ✓ | — | |
| LOJA_API_KEY / LOJA_APP_KEY | ✓ | ✓ | usado pelo coletor E pelo proxy PHP |
| ANTHROPIC_API_KEY | ✓ | — | bot/emit |
| META_API_VERSION | ✓ | — | |
| RESEND_API_KEY | — | ✓ | envio de OTP |
| OTP_PEPPER | — | ✓ (estável) | ⚠️ trocar INVALIDA OTPs em voo (ok, são de 10min) |
| GOOGLE_CLIENT_ID | — | ✓ (público) | |
| SSH_* / FTP_* | (infra) | — | fora do sync por padrão |

**STOP** se o operador não decidir se `OTP_PEPPER`/`GOOGLE_CLIENT_ID` entram na fonte única ou
ficam manuais — isso muda o template.

### Step 1: Estender `collector/.env` (operador cola os PHP-only) + template
- O operador adiciona ao `collector/.env` as chaves PHP-only escolhidas (ex.: `RESEND_API_KEY=`).
  O executor **não escreve valores** — só confirma por nome (`grep -c '^RESEND_API_KEY='`).
- Crie `collector/painel-config.template.php` = cópia do `.painel-config.prod.php` com os
  segredos trocados por `{{RESEND_API_KEY}}`, `{{OTP_PEPPER}}`, `{{LOJA_API_KEY}}`, etc. Campos
  estáveis (paths, OWNER, sessão, SESSION_PATH) ficam literais.

**Verify**: `grep -c '{{' collector/painel-config.template.php` > 0 e nenhum segredo real no template.

### Step 2: `sync_secrets.py` — parte Actions
Lê o `.env` (via `python-dotenv` ou parse simples) e, para cada chave da lista "Actions=✓",
roda `gh secret set NOME --body <valor>` (subprocess; **sem** logar o valor). Suporta:
- `--dry-run`: imprime só os NOMES que seriam setados (nunca valores).
- Sanidade: aborta se uma chave esperada estiver ausente/vazia (não seta secret vazio).

**Verify**: `python collector/sync_secrets.py --dry-run` lista os nomes certos; após rodar de
verdade num secret de teste, `gh secret list` mostra a data de atualização nova.

### Step 3: `sync_secrets.py` — parte servidor (render + SFTP)
- Renderiza o template trocando `{{CHAVE}}` pelos valores do `.env` → arquivo temporário.
- `php -l` no arquivo renderizado (aborta se inválido).
- Sobe por SFTP para `/home3/anto0449/painel-config.php` (reusar o setup de chave/lftp do
  `update-session-config.yml`), **guardando backup** `painel-config.php.prebak` antes.
- Preserva `SESSION_PATH` e os paths (o template já os tem literais).

**Verify**: após subir, um health-check (`curl -s -o /dev/null -w '%{http_code}'
https://painelemaus.site/login.php` = 200; páginas protegidas 302; **sem 500**) confirma que o
config renderizado carrega. STOP e restaure o `.prebak` se der 500.

### Step 4: Documentar o fluxo no README do dashboard
Uma seção "Segredos (fonte única)": editar `collector/.env` → `python collector/sync_secrets.py`
→ propaga para Actions + servidor. Rotacionar um token = 1 edição + 1 comando.

## Test plan
- `--dry-run` mostra os nomes certos, **zero valores**.
- Sync de UM secret de teste (ex.: um `META_API_VERSION`) → `gh secret list` atualiza a data.
- Render do config → `php -l` ok; health-check pós-upload sem 500; rollback via `.prebak` testado.

## Done criteria
- [ ] `collector/.env` é a fonte única documentada; template sem segredos no git
- [ ] `sync_secrets.py --dry-run` lista nomes (nunca valores); real seta Actions + sobe config
- [ ] `php -l` no config renderizado; health-check pós-upload sem 500
- [ ] Nenhum valor de segredo em log/commit/diff (revisor confirma)
- [ ] README com a seção "Segredos (fonte única)"; `plans/README.md` atualizado (046 = DONE)

## STOP conditions
- Operador não definiu o mapa (Step 0) — pare.
- `php -l` falha no config renderizado — não suba; pare.
- Health-check dá 500 após upload — restaure `.prebak` e pare.
- Qualquer valor de segredo prestes a ir para log/commit — pare (bug no script).

## Maintenance notes
- **Fonte única = `collector/.env`** (Mac) + template versionado. Rotacionar = editar 1 arquivo
  + rodar o sync. Nunca editar Actions/servidor à mão (dessincroniza).
- **Curador tem acesso**: `.env` local (leitura), `gh secret set` e SFTP (via workflow) — pode
  rodar o sync a pedido do operador, sem o operador tocar em 3 lugares.
- **OTP_PEPPER**: se entrar no sync, trocá-lo derruba sessões/OTPs em voo — rotacione com aviso.
- Relaciona-se ao 043 (coletor já lê só do `.env`) e ao 037 (SESSION_PATH preservado no template).
