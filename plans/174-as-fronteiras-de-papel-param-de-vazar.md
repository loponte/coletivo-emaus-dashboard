# Plan 174: as fronteiras de papel param de vazar (PII de cliente, token de escrita e IP forjável)

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat f49441b..HEAD -- web/api/loja_proxy.php web/api/ficha.php web/inc/util.php web/inc/roles.php`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MÉDIO — mexe em autorização; um erro aqui **tranca** alguém para fora
- **Depends on**: nenhum
- **Category**: security
- **Planned at**: commit `f49441b`, 2026-08-05

## Why this matters

O painel tem um sistema de papéis desenhado com cuidado (`web/inc/roles.php`), com
comentários que explicam cada decisão. **Três portas passam por fora dele.** As
três são falhas de contenção: quem já tem login legítimo alcança mais do que o
desenho pretendia.

Nenhuma delas é hipotética — abri os três arquivos e confirmei linha a linha.

### 1. O proxy da Loja entrega o pedido cru, com PII, a quem não pode ver cliente

`web/api/loja_proxy.php` repassa chamadas para a API da Loja Integrada e devolve o
JSON **cru**, sem recorte de campo. O recurso `pedido` está na whitelist, e o
único portão é `role_can($u['role'], 'loja')`.

Só que `ACCESS['loja']` inclui `social` e `vendedor` — os mesmos papéis que
`GESTAO_SUB['clientes']` barra da aba Clientes & Vendas. O painel diz "você não vê
cliente" na interface e entrega nome, e-mail e endereço de entrega pelo proxy.

### 2. O preview de ficha entrega junto uma credencial de ESCRITA

`web/api/ficha.php:33-37` documenta a intenção da exceção de leitura, com todas as
letras: *"É deliberadamente estreito: vale apenas para GET action=get. Toda escrita
(save/delete/prioridade/processo/ajustar) e a listagem continuam exigindo o recurso
'ficha', para o papel 'loja' não ganhar poder de editar."*

Mas a resposta desse mesmo GET inclui `op_url` (linha 78), e `op_url` carrega o
token HMAC `t=` que **é** a credencial de escrita da OP. O `web/api/op.php` declara
no cabeçalho: *"SEM login/CSRF: a autorização é o token HMAC do QR"* e *"NUNCA gate
por current_user()/role_can()/csrf_check aqui (público por design)"* — e aceita
`confirmar` e `apontar`, que gravam etapa e quantidade produzida.

Ou seja: a exceção criada para ser só-leitura entrega um portador de escrita sem
expiração. O código contradiz o próprio comentário.

### 3. O único rate limit por IP é contornável trocando um cabeçalho

`web/inc/util.php:20-24` devolve o primeiro valor de `X-Forwarded-For` sempre que o
cabeçalho existe, sem checar se a requisição veio de um proxy confiável. Esse valor
alimenta o teto de 20/min de `web/api/bot_cliente.php:102` — e a coluna `ip` de
**toda** a tabela `audit`, que é o rastro de investigação do painel.

## Current state

### `web/api/loja_proxy.php` (arquivo inteiro, 24 linhas)

```php
<?php
/* api/loja_proxy.php — leitura AO VIVO da Loja Integrada (whitelist). Papel: loja. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/loja_client.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

// whitelist de recursos legíveis (prefixo do path)
$ALLOW = ['produto', 'produto_estoque', 'produto_preco', 'pedido', 'marca', 'categoria'];
$path = ltrim((string) ($_GET['path'] ?? ''), '/');
if (strpos($path, '..') !== false) { http_response_code(400); exit('{"ok":false,"error":"path inválido"}'); }
$res  = strtok($path, '/');
if (!in_array($res, $ALLOW, true)) { http_response_code(400); exit('{"ok":false,"error":"recurso não permitido"}'); }

// repassa só querystrings simples (sem o 'path')
$qs = $_GET; unset($qs['path']);
$full = $path . ($qs ? ('?' . http_build_query($qs)) : '');
[$st, $j] = loja_get($full);
http_response_code($st === 200 ? 200 : 502);
echo json_encode(['ok' => $st === 200, 'status' => $st, 'data' => $j], JSON_UNESCAPED_UNICODE);
```

### `web/inc/roles.php` — as listas que importam

```php
const ROLES = ['admin', 'analitico', 'loja', 'social', 'membro', 'vendedor', 'ficha'];

const ACCESS = [
  'painel'   => ['admin', 'analitico', 'loja'],   // Plano 116: produção — quem gerencia a fábrica
  'loja'     => ['admin', 'analitico', 'loja', 'social', 'vendedor'],  // leitura (proxy) — social usa no drill-down; vendedor usa no mirror de estoque (Produtos)
  ...
];

const GESTAO_SUB = [
  'clientes' => ['admin', 'analitico', 'loja', 'vendedor'],
  'ga4'      => ['admin', 'analitico', 'loja', 'social'],
  ...
];
```

### `web/api/ficha.php:33-40` (a exceção) e `:78` (o vazamento)

```php
// Guard geral: por padrão, só quem tem o recurso 'ficha' entra em QUALQUER ação.
// EXCEÇÃO (2026-07-21, decisão do operador): quem enxerga o Painel Geral pode LER
// UMA ficha para o preview — e só isso. É deliberadamente estreito: vale apenas para
// GET action=get. Toda escrita (save/delete/prioridade/processo/ajustar) e a listagem
// continuam exigindo o recurso 'ficha', para o papel 'loja' não ganhar poder de editar
// nem de varrer o acervo de fichas.
$podeFicha   = role_can($me['role'], 'ficha');
$soPreview   = $method === 'GET' && ($_GET['action'] ?? '') === 'get' && role_can($me['role'], 'painel');
if (!$podeFicha && !$soPreview) json_out(['ok' => false, 'message' => 'Sem permissão.'], 403);
```

```php
  $f['op_url']  = op_url($f['id']);       // ← linha 78
```

`op_url()` está em `web/api/ficha.php:18-26`:

```php
function op_url(string $id): ?string {
  $cfg    = $GLOBALS['CFG'] ?? [];
  $secret = (string)($cfg['OP_TOKEN_SECRET'] ?? '');
  $base   = (string)($cfg['OP_BASE_URL'] ?? '');
  if ($secret === '' || $base === '' || $id === '') return null;
  $t = substr(hash_hmac('sha256', $id, $secret), 0, 20);   // 80 bits, inadivinhável
  $sep = (strpos($base, '?') === false) ? '?' : '&';
  return $base . $sep . 'id=' . rawurlencode($id) . '&t=' . $t;
}
```

### `web/inc/util.php:20-24`

```php
function client_ip(): string {
  $fwd = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
  if ($fwd) return trim(explode(',', $fwd)[0]);
  return $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
}
```

Chamadores (`grep -rn 'client_ip()' web/`): `util.php:29` (a coluna `ip` do
`audit`), `webhook_loja_produto.php:29`, `webhook_loja_pedido.php:25`,
`op.php:180`, `bot_cliente.php:87,102,104,112`, `ficha.php:251`.

## Files in scope

- `web/api/loja_proxy.php`
- `web/api/ficha.php` — só a linha do `op_url` e o comentário ao lado
- `web/inc/util.php` — só `client_ip()`
- `web/app-gestao.js` — **só se** o Step 1 provar que algum call site usa `path=pedido`

## Files explicitly OUT of scope

- **`web/inc/roles.php`** — não mude a matriz de papéis. `ACCESS['loja']` incluir
  `social`/`vendedor` é decisão registrada com comentário (o drill-down do social,
  o mirror de estoque do vendedor). A correção é no proxy, não na matriz.
- **`web/api/op.php`** — o desenho "público por token" é deliberado e está
  documentado no cabeçalho. Não acrescente login lá; isso quebraria o QR do chão
  de fábrica, que é o ponto do plano 104.
- **`web/inc/otp.php`** e o mailer — são o plano 175.
- Qualquer coisa que some dinheiro.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe PHP | `php -l web/api/loja_proxy.php` | `No syntax errors` |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Achar call sites | ver Step 1 | a lista completa |

## Steps

### Step 1: descobrir quem realmente usa `path=pedido` ANTES de tirar

Esta é a parte que não pode ser pulada: se alguma tela do painel depende do
recurso `pedido` no proxy, removê-lo quebra a tela em silêncio (o front trata erro
de fetch mostrando "não consegui carregar").

```bash
grep -rn "loja_proxy" web/*.js web/*.php | sed 's/^/  /'
grep -rn "path=pedido\|path: *'pedido'\|lojaProxy(\`pedido\|lojaProxy('pedido" web/ | sed 's/^/  /'
grep -rn "lojaProxy" web/*.js | sed 's/^/  /'
```

**Anote no relatório a lista completa de call sites e qual recurso cada um pede.**

- Se **nenhum** call site usa `pedido`: siga para o Step 2a (remover da whitelist).
- Se **algum** usa: **STOP e reporte** com o call site. Remover quebraria a tela, e
  a decisão de recortar campo em vez de remover recurso é do operador.

### Step 2a: tirar `pedido` da whitelist do proxy

Em `web/api/loja_proxy.php`, remova `'pedido'` de `$ALLOW` e registre por quê:

```php
/* whitelist de recursos legíveis (prefixo do path).

   `pedido` SAIU (plano 174): este proxy devolve o JSON CRU da Loja Integrada, sem
   recorte de campo, e o único portão é ACCESS['loja'] — que inclui `social` e
   `vendedor`, exatamente os papéis que GESTAO_SUB['clientes'] barra da aba
   Clientes & Vendas. Ou seja: a tela dizia "você não vê cliente" e o proxy
   entregava nome, e-mail e endereço de entrega. Pedido no painel vem de
   api/clientes.php e api/loja_vendas.php, que leem o sqlite local com recorte de
   campo e com o gate certo. Se algum dia precisar de pedido AO VIVO, o caminho é
   um endpoint próprio que escolhe os campos — não abrir o proxy cru. */
$ALLOW = ['produto', 'produto_estoque', 'produto_preco', 'marca', 'categoria'];
```

⚠️ Deixe `marca` e `categoria`: são catálogo, não têm PII, e a auditoria não achou
motivo para removê-los. Mexer neles é escopo que ninguém pediu.

**Verify**:

```bash
php -l web/api/loja_proxy.php
grep -c "'pedido'" web/api/loja_proxy.php    # esperado: 0
grep -c "'produto'" web/api/loja_proxy.php   # esperado: 1  (não removeu demais)
```

### Step 2b: se o Step 1 achou call site (só então)

Não improvise. **Pare e reporte.** O revisor decide entre recortar campos no proxy
ou criar endpoint dedicado.

### Step 3: o preview de ficha para de entregar o token de escrita

Em `web/api/ficha.php`, na linha do `$f['op_url']`, condicione ao poder de escrita:

```php
  /* op_url só para quem tem o recurso 'ficha' (plano 174). O `t=` dentro dessa URL
     é a CREDENCIAL de escrita da OP: api/op.php declara no cabeçalho que não usa
     login nem CSRF e que a autorização é o token — e aceita `confirmar` e `apontar`,
     que gravam etapa e quantidade produzida. Entregá-lo no preview de leitura
     contradizia o comentário da própria exceção acima, que existe para o papel
     'loja' NÃO ganhar poder de editar. */
  $f['op_url']  = $podeFicha ? op_url($f['id']) : null;
```

⚠️ `op_url()` já pode devolver `null` (quando o segredo não está configurado), então
o front **já sabe** lidar com `null` — confirme isso no Step 4 antes de dar por
feito.

**Verify**:

```bash
php -l web/api/ficha.php
grep -c 'podeFicha ? op_url' web/api/ficha.php    # esperado: 1
```

### Step 4: confirmar que o front aguenta `op_url` nulo

O preview do Painel Geral é quem consome isso.

```bash
grep -rn 'op_url' web/*.js | sed 's/^/  /'
```

Para cada ocorrência, confirme que já existe guarda (`if (...op_url)`, ternário,
`||`). **Se algum ponto usar `op_url` sem guarda** — por exemplo montando um
`<img src>` de QR direto —, acrescente a guarda ali, e **só ali**.

**Verify**: `node --check` nos arquivos que você tocar, e anote no relatório quais
pontos já tinham guarda e quais você precisou acrescentar.

### Step 5: `client_ip()` para de confiar no cabeçalho

Em `web/inc/util.php`, troque por:

```php
/* IP do cliente. NÃO confiar em X-Forwarded-For por padrão (plano 174): esse
   cabeçalho é escrito por quem faz a requisição, e é ele que alimentava o único
   rate limit por IP do painel (api/bot_cliente.php, teto de 20/min) e a coluna
   `ip` de TODA a tabela audit — o rastro de investigação. Trocar um cabeçalho
   zerava o teto e envenenava a auditoria.

   Se um dia o painel ficar atrás de um proxy/CDN de verdade, o caminho é listar
   os proxies confiáveis em `TRUSTED_PROXIES` no painel-config.php e só então
   ler o cabeçalho — nunca confiar nele de forma incondicional. */
function client_ip(): string {
  $remote = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
  $confia = $GLOBALS['CFG']['TRUSTED_PROXIES'] ?? [];
  if ($confia && in_array($remote, (array) $confia, true)) {
    $fwd = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
    if ($fwd) {
      $primeiro = trim(explode(',', $fwd)[0]);
      if (filter_var($primeiro, FILTER_VALIDATE_IP)) return $primeiro;
    }
  }
  return $remote;
}
```

⚠️ `TRUSTED_PROXIES` **não existe** no config hoje, e é de propósito: sem a chave, o
comportamento é "usa `REMOTE_ADDR` sempre", que é o correto para a hospedagem
atual. Não acrescente a chave ao `web/config.sample.php` com valor — acrescente só
**comentada**, documentando o formato.

**Verify**:

```bash
php -l web/inc/util.php
grep -c 'TRUSTED_PROXIES' web/inc/util.php     # esperado: 1
grep -c 'FILTER_VALIDATE_IP' web/inc/util.php  # esperado: 1
```

### Step 6: prova de mesa das três mudanças

Escreva um script **descartável** em `/tmp/prova174.php` (NÃO no repositório) que:

1. carrega `web/inc/util.php` com os stubs mínimos que ele exigir;
2. testa `client_ip()` em 4 cenários, afirmando o resultado:
   - sem `TRUSTED_PROXIES` e COM `X-Forwarded-For` → devolve `REMOTE_ADDR`;
   - sem `TRUSTED_PROXIES` e sem o cabeçalho → devolve `REMOTE_ADDR`;
   - com `TRUSTED_PROXIES` contendo o `REMOTE_ADDR` e cabeçalho válido → devolve o do cabeçalho;
   - com `TRUSTED_PROXIES` casando mas cabeçalho lixo (`'nao-e-ip'`) → devolve `REMOTE_ADDR`;
3. sai != 0 se algum falhar.

**Esperado**: os 4 casos ok. **Cole a saída no relatório.**
Apague o `/tmp/prova174.php` ao final.

## Done criteria

```bash
php -l web/api/loja_proxy.php && php -l web/api/ficha.php && php -l web/inc/util.php && echo "PHP ok"
test $(grep -c "'pedido'" web/api/loja_proxy.php) -eq 0 && echo "ok: pedido fora do proxy"
test $(grep -c 'podeFicha ? op_url' web/api/ficha.php) -eq 1 && echo "ok: op_url so p/ quem escreve"
test $(grep -c 'TRUSTED_PROXIES' web/inc/util.php) -eq 1 && echo "ok: client_ip nao confia mais"
# roles.php intocado — a matriz de papeis nao muda neste plano
git diff --name-only HEAD | grep -q 'inc/roles.php' && echo "FALHA: mexeu na matriz" || echo "ok: roles.php intacto"
git diff --name-only HEAD | grep -q 'api/op.php' && echo "FALHA: mexeu no op.php" || echo "ok: op.php intacto"
git status --short
```

Mais: a lista de call sites do Step 1 e os 4 casos do Step 6, citados no relatório.

## STOP conditions

Pare e reporte se:

- O Step 1 achar qualquer call site usando `path=pedido`.
- Algum ponto do front usar `op_url` de um jeito que a guarda não resolva.
- Você precisar mexer em `web/inc/roles.php` ou `web/api/op.php`.
- Algum dos 4 casos do Step 6 falhar.
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: um portão de leitura nunca entrega credencial
  de escrita. `op_url` é o exemplo; qualquer campo novo na resposta de `ficha.php`
  merece a pergunta "isto dá poder a quem só podia ler?".
- **O proxy cru é um padrão perigoso por natureza.** Ele devolve o que a API de
  terceiro mandar, e a API de terceiro pode acrescentar campo sem avisar. Se
  entrar recurso novo na whitelist, a pergunta é: "este recurso pode carregar dado
  de pessoa?".
- **`TRUSTED_PROXIES` fica sem valor de propósito.** Se um dia entrar Cloudflare ou
  outro CDN na frente, é ali que se configura — e aí `client_ip()` volta a ler o
  cabeçalho, mas só dos IPs listados.
- Depois deste plano, o rate limit de `bot_cliente.php` passa a valer de verdade
  pela primeira vez. Vale acompanhar se ele começa a barrar tráfego legítimo (o
  teto de 20/min nunca foi exercido de verdade).
