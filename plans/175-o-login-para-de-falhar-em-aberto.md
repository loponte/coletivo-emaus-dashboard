# Plan 175: o login para de falhar em aberto — o teto de OTP volta a existir e o mailer recusa config torta

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat f49441b..HEAD -- web/inc/otp.php web/inc/mailer.php web/inc/db.php web/config.sample.php`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: MÉDIO — mexe no caminho de login. Errar aqui **tranca todo mundo para fora**
- **Depends on**: nenhum
- **Category**: security
- **Planned at**: commit `f49441b`, 2026-08-05

## Why this matters

O OTP por e-mail é o **único** fator de autenticação do painel. Não há senha, não
há segundo fator. Duas falhas independentes o deixam frágil, e as duas falham do
lado errado.

### 1. O teto de envios nunca dispara

`otp_issue()` conta quantos OTP foram criados para aquele e-mail na janela e
recusa se passar de `OTP_MAX_SENDS` (default 5). Cinco linhas depois, **apaga todas
as linhas daquele e-mail** antes de inserir a nova.

Resultado: a tabela nunca tem mais de **uma** linha por e-mail. O `COUNT(*)` nunca
passa de 1, e `>= 5` nunca é verdade. **O rate limit está morto desde sempre.**

Quem souber um e-mail cadastrado dispara envios ilimitados: enche a caixa da pessoa
e queima a cota do provedor transacional — e quando a cota estoura, **ninguém mais
entra no painel**, porque não há outro caminho de login.

De quebra, `OTP_MAX_ATTEMPTS` deixa de ser teto real: bloqueou por tentativa? peça
outro código, que o `DELETE` zera o contador.

### 2. Config de e-mail ausente ou torta faz o login "funcionar" sem enviar nada

`send_otp_email()` decide o provedor com `$m['PROVIDER'] ?? 'log'`. A **ausência**
de configuração cai no modo de desenvolvimento, que grava o código num arquivo e
devolve `true`. Qualquer valor que não seja exatamente `'brevo'` ou `'resend'` cai
no mesmo lugar — um `'Resend'` com R maiúsculo basta.

Nesse estado o painel diz "enviamos o código", a auditoria registra `otp_sent`, e
o e-mail nunca sai. Todo mundo fica trancado do lado de fora **sem nenhum sinal de
erro** — e os códigos de acesso de todos os usuários passam a ser gravados em texto
num arquivo do servidor.

## Current state

### `web/inc/otp.php:10-28` — o teto que não existe

```php
/** gera e grava um OTP. Retorna [true, code] ou [false, motivo]. */
function otp_issue(string $email): array {
  $cfg   = $GLOBALS['CFG'];
  $email = norm_email($email);
  $win   = (int)($cfg['OTP_RESEND_WINDOW'] ?? 3600);
  $max   = (int)($cfg['OTP_MAX_SENDS'] ?? 5);

  $st = db()->prepare('SELECT COUNT(*) c FROM otps WHERE email=? AND created_at > ?');
  $st->execute([$email, time() - $win]);
  if ((int)($st->fetch()['c'] ?? 0) >= $max) return [false, 'rate'];

  $code = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
  $ttl  = (int)($cfg['OTP_TTL'] ?? 600);

  db()->prepare('DELETE FROM otps WHERE email=?')->execute([$email]);  // invalida anteriores
  db()->prepare('INSERT INTO otps (email, code_hash, expires_at, created_at) VALUES (?,?,?,?)')
      ->execute([$email, otp_hash($email, $code), time() + $ttl, time()]);
  return [true, $code];
}
```

O `DELETE` da penúltima linha é **necessário** — ele invalida o código anterior,
que é o comportamento certo. O problema é que ele apaga também o *histórico* que o
`COUNT` acabou de ler.

### `web/inc/otp.php:30-53` — o verify (para contexto; mexe pouco aqui)

```php
function otp_verify(string $email, string $code): array {
  $cfg   = $GLOBALS['CFG'];
  $email = norm_email($email);
  $st = db()->prepare('SELECT * FROM otps WHERE email=? ORDER BY id DESC LIMIT 1');
  $st->execute([$email]);
  $row = $st->fetch();
  if (!$row) return [false, 'nocode'];

  if (time() > (int)$row['expires_at']) {
    db()->prepare('DELETE FROM otps WHERE email=?')->execute([$email]);
    return [false, 'expired'];
  }
  if ((int)$row['attempts'] >= (int)($cfg['OTP_MAX_ATTEMPTS'] ?? 5)) {
    db()->prepare('DELETE FROM otps WHERE email=?')->execute([$email]);
    return [false, 'attempts'];
  }
  db()->prepare('UPDATE otps SET attempts = attempts + 1 WHERE id=?')->execute([$row['id']]);

  if (!hash_equals($row['code_hash'], otp_hash($email, $code))) return [false, 'wrong'];

  db()->prepare('DELETE FROM otps WHERE email=?')->execute([$email]);  // sucesso → consome
  return [true, 'ok'];
}
```

### `web/inc/mailer.php:1-29` — a falha em aberto

```php
/* inc/mailer.php — envio do OTP.
   PROVIDER 'brevo'/'resend' = API transacional (produção).
   PROVIDER 'log' = grava o código num arquivo (dev/local) — NUNCA usar em produção. */

function send_otp_email(string $email, string $code): bool {
  $cfg = $GLOBALS['CFG'];
  $m   = $cfg['MAIL'] ?? [];
  $provider = $m['PROVIDER'] ?? 'log';
  ...
  if ($provider === 'brevo')  { return _mail_brevo($m, $email, $subject, $html); }
  if ($provider === 'resend') { return _mail_resend($m, $email, $subject, $html); }

  // dev/log
  $dir = $cfg['PRIV_DIR'] ?? sys_get_temp_dir();
  @file_put_contents(rtrim($dir, '/') . '/otp_dev.log', date('c') . "  $email  $code\n", FILE_APPEND);
  return true;
}
```

O cabeçalho do próprio arquivo já diz **"NUNCA usar em produção"** — e o código
escolhe exatamente esse modo quando a config falta.

### `web/config.sample.php:72-78` — o modelo

```php
  'MAIL' => [
    'PROVIDER'       => 'resend',               // 'resend' | 'brevo' | 'log' (log só p/ teste local)
    'FROM_EMAIL'     => 'painel@painelemaus.site',
    'FROM_NAME'      => 'Painel Coletivo Emaús',
    'RESEND_API_KEY' => 're_xxxxxxxxxxxxxxxxxxxx',  // cole a chave send-only do Resend
    'BREVO_API_KEY'  => '',                      // (alternativa) se um dia trocar para Brevo
  ],
```

### A tabela `otps` (`web/inc/db.php`)

Procure por `CREATE TABLE IF NOT EXISTS otps` e leia as colunas antes do Step 1 —
você vai precisar saber o que existe (`email`, `code_hash`, `expires_at`,
`created_at`, `attempts`, `id`).

## Files in scope

- `web/inc/otp.php`
- `web/inc/mailer.php`
- `web/inc/db.php` — **só** se o Step 1 exigir tabela/coluna nova (ver abaixo)
- `web/config.sample.php` — só comentário

## Files explicitly OUT of scope

- **`web/api/auth_start.php` / `auth_verify.php`** — os chamadores. A correção é nas
  funções; os chamadores já tratam `[false,'rate']`. **Confirme** isso no Step 1 em
  vez de presumir, mas não os edite.
- `web/inc/auth.php`, sessão, CSRF — não é este plano.
- `web/api/loja_proxy.php`, `ficha.php`, `util.php` — são o plano 174.
- **Não invente segundo fator, captcha ou bloqueio por IP.** Escopo é fazer o teto
  que já foi desenhado funcionar.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe PHP | `php -l web/inc/otp.php` | `No syntax errors` |
| Prova de mesa | ver Step 3 | os casos afirmados |

Não há runner de PHP no repo. A prova é o Step 3.

## Steps

### Step 1: entender o contrato antes de mexer

```bash
grep -n -A12 'CREATE TABLE IF NOT EXISTS otps' web/inc/db.php
grep -rn "otp_issue\|'rate'" web/api/*.php web/*.php | sed 's/^/  /'
```

Anote no relatório: as colunas da tabela `otps`, e como cada chamador trata o
retorno `[false, 'rate']`. **STOP condition**: se algum chamador ignorar o `rate`
(tratando como sucesso), pare e reporte — consertar o teto sem o chamador respeitar
não resolve nada.

### Step 2: o teto passa a contar o que não é apagado

O jeito mais simples e correto: **não apagar o histórico recente**. Troque o
`DELETE` amplo por um que preserve a janela de contagem, invalidando os códigos
sem apagar o registro de que foram enviados.

Abordagem recomendada (escolha esta se a coluna existir ou puder ser acrescentada
sem migração arriscada): marcar como consumido em vez de apagar.

```php
  /* O teto de envios precisa contar ENVIOS, e o DELETE amplo apagava justamente o
     histórico que o COUNT acima lê — a tabela nunca tinha mais de 1 linha por
     e-mail, então `>= $max` nunca era verdade e o rate limit nunca existiu
     (plano 175). Agora invalidamos o código anterior sem apagar o registro:
     `expires_at = 0` mata o código (otp_verify compara com time()) e a linha
     continua contando na janela de OTP_RESEND_WINDOW.
     A limpeza de linhas velhas é feita abaixo, FORA da janela de contagem. */
  db()->prepare('UPDATE otps SET expires_at = 0 WHERE email=?')->execute([$email]);
```

E, logo depois do `INSERT`, uma faxina que **não** interfere na contagem:

```php
  /* Faxina: só o que já saiu da janela de contagem. Sem isto a tabela cresce
     para sempre. NÃO reduza este intervalo — apagar dentro da janela é
     exatamente o bug que este plano conserta. */
  db()->prepare('DELETE FROM otps WHERE created_at <= ?')->execute([time() - $win]);
```

⚠️ **Confirme que `otp_verify` rejeita `expires_at = 0`.** Ele faz
`if (time() > (int)$row['expires_at'])` → com 0, `time() > 0` é sempre verdade →
`'expired'`. ✅ Funciona. Mas note que o ramo `expired` faz um `DELETE ... WHERE
email=?` amplo (linha 40) — **isso também apaga o histórico**. Troque os três
`DELETE ... WHERE email=?` de `otp_verify` (linhas ~40, ~44, ~51) por
`UPDATE otps SET expires_at = 0 WHERE email=?`, pelo mesmo motivo.

**Se preferir a outra abordagem** (tabela separada de log de envios), ela também é
válida — mas exige migração em `db.php` e é mais superfície. Escolha a de cima
salvo se encontrar impedimento; se escolher a outra, **diga por quê no relatório**.

**Verify**:

```bash
php -l web/inc/otp.php
grep -c 'DELETE FROM otps WHERE email=?' web/inc/otp.php    # esperado: 0
grep -c "expires_at = 0" web/inc/otp.php                    # esperado: 4  (1 no issue + 3 no verify)
grep -c 'created_at <= ?' web/inc/otp.php                   # esperado: 1  (a faxina)
```

### Step 3: PROVAR que o teto agora dispara

Escreva um script **descartável** em `/tmp/prova175.php` (NÃO no repositório) que:

1. monta um sqlite `:memory:` com a tabela `otps` (copie o `CREATE TABLE` de
   `web/inc/db.php`) e stubs mínimos (`db()`, `norm_email()`, `$GLOBALS['CFG']`
   com `OTP_MAX_SENDS => 3`, `OTP_RESEND_WINDOW => 3600`, `OTP_TTL => 600`,
   `OTP_PEPPER => 'x'`);
2. carrega `web/inc/otp.php`;
3. chama `otp_issue('a@b.com')` **quatro** vezes seguidas e imprime o retorno de
   cada uma;
4. afirma: as 3 primeiras devolvem `[true, <código>]` e a **4ª devolve
   `[false,'rate']`**;
5. afirma que o código da 1ª chamada **não valida mais** depois da 2ª
   (`otp_verify` com ele devolve `'expired'`, não `'ok'`) — a invalidação
   continua funcionando;
6. afirma que o código da ÚLTIMA emissão válida valida com `'ok'`;
7. sai != 0 se algo falhar.

**Esperado**: `true, true, true, false/rate` + invalidação preservada + último
código válido.
**STOP condition**: se a 4ª ainda devolver `true`, o teto continua morto — pare.

Apague o `/tmp/prova175.php` ao final. **Cole a saída no relatório** — é a prova
deste plano.

### Step 4: o mailer recusa config que não sabe usar

Em `web/inc/mailer.php`:

```php
function send_otp_email(string $email, string $code): bool {
  $cfg = $GLOBALS['CFG'];
  $m   = $cfg['MAIL'] ?? [];
  /* Sem default silencioso (plano 175): antes, a AUSÊNCIA de MAIL.PROVIDER — ou
     qualquer valor fora da lista, um 'Resend' com maiúscula basta — caía no modo
     'log', que grava o código num arquivo e devolve true. O painel dizia "enviamos",
     a auditoria registrava otp_sent, o e-mail nunca saía, e como o OTP é o ÚNICO
     fator de login, todo mundo ficava trancado do lado de fora sem nenhum sinal de
     erro. O cabeçalho deste arquivo já dizia "NUNCA usar em produção" e o código
     escolhia esse modo sozinho. Agora provider desconhecido FALHA — o login mostra
     erro e alguém conserta a config. 'log' continua existindo, mas só EXPLÍCITO. */
  $provider = strtolower(trim((string)($m['PROVIDER'] ?? '')));
  ...
  if ($provider === 'brevo')  { return _mail_brevo($m, $email, $subject, $html); }
  if ($provider === 'resend') { return _mail_resend($m, $email, $subject, $html); }
  if ($provider === 'log') {
    $dir = $cfg['PRIV_DIR'] ?? sys_get_temp_dir();
    @file_put_contents(rtrim($dir, '/') . '/otp_dev.log', date('c') . "  $email  $code\n", FILE_APPEND);
    return true;
  }
  error_log('[mailer] MAIL.PROVIDER ausente ou desconhecido — OTP não enviado');
  return false;
}
```

⚠️ `strtolower(trim(...))` faz `'Resend'` e `' resend '` funcionarem, o que é
melhoria real — mas **não** faz string vazia virar `'log'`. Confira que o caminho
de string vazia cai no `return false`.

⚠️ **Não escreva o código do OTP no `error_log`.** A mensagem cita só o problema de
config.

**Verify**:

```bash
php -l web/inc/mailer.php
grep -c "?? 'log'" web/inc/mailer.php        # esperado: 0
grep -c "provider === 'log'" web/inc/mailer.php  # esperado: 1  (agora explícito)
grep -c 'return false' web/inc/mailer.php    # esperado: >= 1
```

### Step 5: confirmar que o front mostra o erro em vez de mentir

`send_otp_email` agora pode devolver `false` num caso novo.

```bash
grep -rn 'send_otp_email' web/ | sed 's/^/  /'
```

Para cada chamador, confirme que o `false` vira mensagem de erro para o usuário e
**não** vira "código enviado". **STOP condition**: se algum chamador ignorar o
retorno, pare e reporte — a correção precisa dele para valer.

### Step 6: documentar no modelo de config

Em `web/config.sample.php`, no bloco `MAIL`, acrescente **só um comentário**:

```php
    // Obrigatório. Sem este valor (ou com valor fora da lista) o envio FALHA de
    // propósito — antes caía em 'log' silenciosamente e trancava todo mundo para
    // fora sem erro (plano 175).
```

**Verify**: `php -l web/config.sample.php`

## Done criteria

```bash
php -l web/inc/otp.php && php -l web/inc/mailer.php && php -l web/config.sample.php && echo "PHP ok"
test $(grep -c 'DELETE FROM otps WHERE email=?' web/inc/otp.php) -eq 0 && echo "ok: nao apaga mais o historico"
test $(grep -c 'created_at <= ?' web/inc/otp.php) -eq 1 && echo "ok: faxina fora da janela"
test $(grep -c "?? 'log'" web/inc/mailer.php) -eq 0 && echo "ok: mailer nao cai mais em log sozinho"
git diff --name-only HEAD | grep -qE 'api/auth_(start|verify)' && echo "FALHA: mexeu no chamador" || echo "ok: chamadores intactos"
git status --short
```

Mais a saída do Step 3 (as 4 chamadas) citada no relatório.

## STOP conditions

Pare e reporte se:

- A 4ª chamada do Step 3 ainda devolver sucesso.
- A invalidação do código anterior parar de funcionar (item 5 do Step 3).
- Algum chamador de `otp_issue` ignorar `[false,'rate']`, ou de `send_otp_email`
  ignorar o `false`.
- Você precisar acrescentar coluna ou tabela nova em `web/inc/db.php` — pare e
  explique por quê antes de migrar; migração no banco de produção é mudança de
  outra categoria de risco.
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: no caminho de autenticação, o default é
  **recusar**. Config ausente = erro visível, nunca modo de desenvolvimento.
- **O `DELETE` amplo era a armadilha.** Ele parecia certo ("invalida anteriores") e
  destruía o histórico que a linha de cima acabara de ler. Qualquer contagem numa
  janela que conviva com uma limpeza precisa que as duas concordem sobre o que é
  "recente" — está escrito no comentário da faxina.
- **Depois deste plano o teto passa a valer pela primeira vez.** Vale acompanhar se
  `OTP_MAX_SENDS = 5` numa janela de 1 h incomoda alguém de verdade — o operador
  costuma entrar de dois dispositivos.
- **Fica de fora, de propósito**: bloqueio por IP no login e captcha. O IP só volta
  a ser confiável depois do plano 174; e captcha é decisão de produto.
