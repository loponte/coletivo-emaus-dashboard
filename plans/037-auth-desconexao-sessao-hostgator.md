# Plan 037: Auth — parar a desconexão precoce da sessão (HostGator) + tornar o problema visível

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat 67f2096..HEAD -- web/inc/bootstrap.php web/inc/auth.php web/admin.php`
> Em divergência com os excertos abaixo, trate como STOP.

## Status

- **Priority**: P0 (🔴 — bloqueava o uso diário do painel)
- **Effort**: S (código de blindagem restante) — a correção no servidor JÁ FOI FEITA
- **Risk**: LOW
- **Depends on**: nada
- **Category**: bug (operacional) + observabilidade + hardening
- **Planned at**: commit `67f2096`, 2026-07-03
- **Parte A (servidor): ✅ FEITA e VERIFICADA 2026-07-03** via workflow SFTP (custom_applied=true, `sess_*` gravado no path próprio, health-check sem 500).
- **Parte B (código): TODO** — blindar o `bootstrap.php` + diagnóstico no Admin.

## Why this matters — CAUSA RAIZ CONFIRMADA (2026-07-03)

O painel **desconectava sozinho em minutos**. O diagnóstico ao vivo (via `_sessdiag.php`
efêmero no servidor) revelou a causa **real** — mais sutil que "config velho":

> Existia um **`public_html/inc/painel-config.php` DENTRO do docroot**. No
> `web/inc/bootstrap.php`, a lista de candidatos coloca `__DIR__ . '/painel-config.php'`
> (= `inc/painel-config.php`, **candidato 2**) ANTES do config do home
> (`/home3/anto0449/painel-config.php`, **candidato 3**). Esse config fantasma **não
> tinha `SESSION_PATH`** → o PHP usava o dir de sessão padrão do cPanel
> (`/var/cpanel/php/sessions/ea-php83`), que o **cron de limpeza do cPanel** apaga
> agressivamente → **logout precoce**. (Bônus ruim: segredos dentro do docroot.)

Evidência do PHP ao vivo ANTES: `cfg_SESSION_PATH: ""`, `effective_save_path:
/var/cpanel/php/sessions/ea-php83`, `cand_inc_exists: true`,
`cand_inc_has_session_path: false`, `cand_home_has_session_path: true`.

**O que já foi feito (Parte A, remoto, com backups):** consolidou-se o config completo
no home **com `SESSION_PATH`** (backup em `painel-config.php.prebak`) e **removeu-se o
fantasma** do docroot (backup em `painel-config.php.inc-removed`). Verificação DEPOIS:
`custom_applied: true`, `effective_save_path: /home3/anto0449/painel-data/sessions`,
arquivo `sess_16fb…` gravado no path próprio, `inc_config_ainda_existe: false`.

**O que falta (Parte B, código):** blindar pra **nunca mais** repetir — o
`bootstrap.php` não pode preferir um config de DENTRO do docroot ao do home — e tornar
o estado da sessão **visível** no Admin. (O banco `app.sqlite` já existe e é gravável —
não precisa criar nada.)

## Current state (código já correto — não reescrever a lógica)

`web/inc/auth.php` — `boot_session()` (linhas 4-28):

```php
$spath = (string)($cfg['SESSION_PATH'] ?? '');
if ($spath !== '') {
  if (!is_dir($spath)) @mkdir($spath, 0700, true);
  if (is_dir($spath) && is_writable($spath)) session_save_path($spath);   // <-- silencioso se falhar
}
@ini_set('session.gc_maxlifetime', (string)max($idle, 86400));
```

- Se `SESSION_PATH` estiver vazio (config velho) **ou** o dir não puder ser criado/gravado,
  o `session_save_path($spath)` **não é chamado** e a sessão volta pro `/tmp` compartilhado.
  Não há aviso nenhum — é o que precisa mudar.
- `web/inc/db.php` (`db()`, linhas 5-22): o banco SQLite é **auto-criado** (tabelas +
  semeia o dono como admin) na 1ª requisição, **desde que** `dirname(DB_PATH)` — isto é,
  `/home3/anto0449/painel-data/` — seja gravável. **Não precisa criar banco à mão.**
- `.painel-config.prod.php` (repo, modelo do config de produção) **já tem** a linha
  `SESSION_PATH => '/home3/anto0449/painel-data/sessions'` (linha 19). O arquivo NO
  SERVIDOR é que pode estar velho.
- Já existe ferramenta pronta: `.github/workflows/update-session-config.yml` +
  `.github/scripts/edit_session.py` — baixam o `painel-config.php` do servidor por SFTP,
  inserem `SESSION_PATH` + põem `SESSION_IDLE/ABSOLUTE` em 24h (idempotente, sem tocar
  nos segredos), validam com `php -l` e reenviam. Requer os secrets SSH do deploy.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe PHP | `php -l web/inc/auth.php && php -l web/admin.php` | "No syntax errors" |
| Rodar local | `php -S localhost:8100 -t web` (com `.painel-config.php` de dev) | sobe |
| Ver save_path efetivo (local) | abrir `http://localhost:8100/admin.php` logado como admin → bloco "Diagnóstico de sessão" | mostra o path efetivo |

## Scope

**In scope (código — mínimo, sem mudar o happy-path):**
- `web/inc/bootstrap.php` — **(principal)** ignorar qualquer `painel-config.php` sob o
  docroot na lista de candidatos (Step 0). É o que impede a recorrência da causa raiz.
- `web/inc/auth.php` — quando `SESSION_PATH` está definido mas **não pôde ser aplicado**,
  gravar **uma linha** de aviso em `PRIV_DIR/session_path_error.log` (não interromper o fluxo).
- `web/admin.php` — adicionar um bloco **"Diagnóstico de sessão"** (só admin) que mostra:
  `session.save_path` efetivo, se o path custom foi aplicado (bate com `SESSION_PATH`),
  se `PRIV_DIR`/`DB_PATH dir` são graváveis, e a versão do PHP. Torna "o fix está no ar?"
  verificável **pelo navegador**, sem SSH.
- `plans/README.md` — status.

**Out of scope:**
- **Não** reescrever a lógica de sessão nem mudar timeouts (já são 24h).
- **Não** commitar segredos nem o `painel-config.php` real.
- **Não** mexer em `deploy.yml`/`daily.yml`.
- A **ação no servidor** (abaixo) é do operador — o código só a torna verificável.

## Parte A — Correção no SERVIDOR ✅ JÁ FEITA (2026-07-03, remoto via workflow SFTP)

Feito automaticamente (com backups, reversível) via um workflow one-off já removido:
1. Baixou o config fantasma (`public_html/inc/painel-config.php`) — que era o que o app
   usava e é completo.
2. Garantiu `SESSION_PATH` + 24h nele e validou com `php -l`.
3. Backup do config do home (`painel-config.php.prebak`) e **instalou o config completo
   no home** (`/home3/anto0449/painel-config.php`).
4. **Removeu o fantasma** do docroot (backup em `painel-config.php.inc-removed`).
5. **Verificou ao vivo**: `custom_applied: true`, `effective_save_path:
   /home3/anto0449/painel-data/sessions`, `sess_16fb…` gravado no path próprio,
   health-check dos endpoints sem 500.

**Rollback (se algum dia precisar):** via SFTP no home, restaurar
`painel-config.php.prebak → painel-config.php` e `painel-config.php.inc-removed →
public_html/inc/painel-config.php`.

**Pendência de faxina (opcional):** existe um `painel-data/painel-config.php` (1088 bytes)
solto — não está na rota de carregamento (nenhum candidato aponta pra lá), inofensivo,
mas é duplicata de segredo; pode ser removido numa limpeza.

## Parte B — Código (executor): blindar contra recorrência + tornar visível

### Step 0 (PRINCIPAL): o `bootstrap.php` não pode carregar config de DENTRO do docroot
A causa raiz foi um config **dentro** do docroot vencendo o do home. Conserte a lista de
candidatos em `web/inc/bootstrap.php` (linhas 15-22) para que um `painel-config.php`
dentro de `public_html/` **nunca** seja aceito:
- **Remova** o candidato `__DIR__ . '/painel-config.php'` (= `public_html/inc/painel-config.php`),
  OU adicione um guard que rejeita qualquer candidato cujo caminho real esteja **sob o
  DOCUMENT_ROOT** (`strpos(realpath($__p), realpath($__docroot)) === 0` → pula).
- Mantenha os candidatos **fora** do docroot (home, um nível acima, dev). O de dev
  (`dirname(__DIR__,2).'/.painel-config.php'`) fica por último (só existe em local).
- Racional: segredos **nunca** devem morar no docroot; e um arquivo lá não pode
  silenciosamente sobrescrever o config real.

**Verify**: local, `php -l web/inc/bootstrap.php` ok; simular um
`web/inc/painel-config.php` "veneno" (SESSION_PATH vazio) e confirmar que o app **ignora**
e usa o `.painel-config.php` de dev (o app sobe e a sessão de dev funciona). Remover o
arquivo de teste ao fim.

### Step 1: aviso quando o save_path custom não pôde ser aplicado
Em `web/inc/auth.php`, dentro de `boot_session()`, **sem alterar o happy-path**: se
`$spath !== ''` e ao final o `session_save_path()` efetivo **não** for `$spath`
(não pôde criar/gravar), acrescente uma linha ao log em `PRIV_DIR`:

```php
// (depois do bloco que tenta aplicar $spath)
if ($spath !== '' && realpath(session_save_path() ?: '') !== realpath($spath)) {
  $priv = (string)($cfg['PRIV_DIR'] ?? '');
  if ($priv !== '' && is_dir($priv) && is_writable($priv)) {
    @file_put_contents($priv . '/session_path_error.log',
      date('c') . " SESSION_PATH não aplicado: '$spath' (is_dir=" . (int)is_dir($spath)
      . " writable=" . (int)(is_dir($spath) && is_writable($spath)) . ")\n", FILE_APPEND);
  }
}
```

Não lançar exceção, não interromper. Só registra.

**Verify**: local, com `SESSION_PATH` apontando pra um dir inexistente/sem permissão,
carregar uma página → aparece 1 linha em `.painel-data/session_path_error.log`.
Com `SESSION_PATH` válido → nenhuma linha nova.

### Step 2: bloco "Diagnóstico de sessão" no Admin (só admin)
Em `web/admin.php`, numa seção nova visível só ao papel admin, imprima
(server-side, sem expor segredos):
- PHP: `PHP_VERSION`
- `session.save_path` efetivo (`session_save_path()`)
- `SESSION_PATH` configurado (`$GLOBALS['CFG']['SESSION_PATH'] ?? '(vazio)'`)
- **path custom aplicado?** = `realpath(save_path) === realpath(SESSION_PATH)` → "sim/não"
- `PRIV_DIR` gravável? e `dirname(DB_PATH)` gravável? (`is_writable`)
- `DB_PATH` existe? (`is_file`) — prova que o banco está criado

Use o mesmo estilo/markup dos outros blocos do `admin.php`. **Nunca** imprima
`OTP_PEPPER`, chave Resend, nem valores de credencial — só caminhos e booleanos.

**Verify**: `php -l web/admin.php` ok; local logado como admin, o bloco aparece e os
booleanos batem com o ambiente de dev.

## Test plan

- Sem suíte formal. Verificação manual:
  - (a) `SESSION_PATH` válido → sem log de erro; save_path efetivo = custom.
  - (b) `SESSION_PATH` inválido → 1 linha no log; Admin mostra "aplicado: não".
  - (c) Prod (após Parte A): 15 min ocioso sem cair; `sess_*` na pasta; Admin "aplicado: sim".

## Done criteria

- [x] **Parte A (servidor)**: fantasma removido, config consolidado no home c/ SESSION_PATH, verificado ao vivo (`custom_applied=true`, `sess_*` no path próprio) — **2026-07-03**
- [ ] `php -l web/inc/bootstrap.php web/inc/auth.php web/admin.php` sem erros
- [ ] `bootstrap.php` **ignora** qualquer `painel-config.php` sob o docroot (Step 0)
- [ ] `auth.php` registra 1 linha quando o custom path não aplica; happy-path intacto
- [ ] Admin mostra o Diagnóstico de sessão (path efetivo, aplicado?, graváveis, versão PHP, banco existe) — sem vazar segredo
- [ ] `plans/README.md` atualizado
- [ ] Confirmação final do operador: 15+ min ocioso sem desconectar (uso real)

## STOP conditions

- Drift nos excertos de `auth.php`/`admin.php` — pare.
- Se, com o Diagnóstico dizendo "aplicado: sim" e `sess_*` na pasta, **ainda** desconectar:
  a causa é outra (ex. cookie `Secure` sem HTTPS, ou dois hosts `www`/não-`www` com cookie
  host-only). Reporte com o print do Diagnóstico antes de mudar mais.
- Config no servidor com segredos divergentes — não sobrescreva; escale.

## Maintenance notes

- O `painel-config.php` de produção é **manual** (não é deployado). Sempre que
  `.painel-config.prod.php` mudar no repo, **reaplicar no servidor** (Via 1 ou Via 2).
- Se um dia migrar de HostGator: `SESSION_PATH` deixa de ser necessário se o host não
  compartilhar o `/tmp` — mas manter não faz mal.
- Revisor: confirme que o bloco de Admin **não imprime nenhum segredo** (só caminhos/booleanos)
  e que o Step 1 não roda em toda request quando tudo está OK (só grava on-failure).
