# Plan 024: Proxy PHP da Loja Integrada (leitura ao vivo + escrita com dry-run) + spike de acesso de escrita

> **Executor instructions**: Follow step by step. Run every verification command
> and confirm the expected result before the next step. This plan WRITES to the
> production store via the LI API — honor every guardrail and STOP condition.
> When done, update the status row in `plans/README.md`.
>
> **Drift check (run first)**:
> `cd dashboard && git diff --stat 2a467ba..HEAD -- web/api web/inc collector/loja_api.py`
> Se mudou, compare os excerpts ao código vivo; em divergência, STOP.

## Status

- **Priority**: P2
- **Effort**: L
- **Risk**: HIGH — escreve na Loja Integrada de produção (R$271k). Toda escrita começa
  **dry-run** e só vira live atrás de credencial server-side + papel + confirmação.
- **Depends on**: none (mas é pré-requisito de 025 e 026)
- **Category**: feature / migration (nova capacidade de escrita)
- **Planned at**: commit `2a467ba`, 2026-06-30

## Why this matters

O operador quer **estoque e produtos sincronizando em tempo real com a Loja Integrada** nos dois
sentidos (loja → painel e painel → loja), e disse — corretamente — que **"isso é só API, não
precisa do Claude"**. O collector de hoje é um snapshot 3×/dia, **somente-leitura** (`loja_api.py`:
"Nunca escreve na loja"). Não há caminho ao vivo do navegador para a LI.

**Arquitetura escolhida (recomendação confirmada com o operador):** híbrido.
- Os agregados pesados (vendas, clientes, rankings) continuam no snapshot 3×/dia — não faz sentido
  bater numa API limitada a ~100 req/min a cada page-load.
- Coisas **pontuais ao vivo** (estoque de 1 produto, status de 1 pedido) e **toda escrita** passam
  por um **proxy PHP** novo, que guarda a credencial da LI **só no servidor** — exatamente como o
  `api/ads_publish.php` já faz para a Meta (papel → token server-side → **dry-run por padrão**).

**Postura de escrita (decisão do operador 2026-06-30):** *preview → confirma → grava*. Toda
escrita responde primeiro um **dry-run** (o que SERIA enviado); só grava com `live=1`. E como
**não se sabe ainda se o plano da LI permite escrita pela API**, este plano inclui um **spike**:
testar UMA escrita num produto-teste antes de liberar as abas (Planos 025/026). Se a API recusar
(401/403), a escrita fica bloqueada e só a leitura ao vivo segue.

## Current state

- `collector/loja_api.py` — mostra o formato de auth da LI (linhas 64–88): header
  `Authorization: chave_api <API_KEY> aplicacao <APP_KEY>`, base `https://api.awsli.com.br/v1`.
  As credenciais vivem em `collector/.env` (`LOJA_API_KEY`, `LOJA_APP_KEY`).
- `web/api/ads_publish.php` — **o molde a seguir** para escrita: `bootstrap` → `current_user()`
  → `role_can()` → token só server-side (`$GLOBALS['CFG'][...]` ou env) → **dry-run por padrão**
  (`if (!$live) { echo plano; exit; }`) → helpers `graph_post`/`graph_get` com curl. Excerpt:
  ```php
  $u = current_user();
  if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
  if (!role_can($u['role'], 'anuncios')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
  $in = json_decode(file_get_contents('php://input'), true);
  ...
  $token = $GLOBALS['CFG']['META_ADS_TOKEN'] ?? (getenv('ADS_ACCESS_TOKEN') ?: '');
  if (!$live) { echo json_encode(['ok'=>true,'live'=>false,'plan'=>$plan]); exit; }
  ```
- `web/inc/bootstrap.php` — carrega `painel-config.php` (segredos, **acima do docroot**) em
  `$GLOBALS['CFG']`. É onde entram `LOJA_API_KEY`/`LOJA_APP_KEY`.
- `web/inc/roles.php` — RBAC. `role_can($role,'loja')` = admin/analitico/loja. Para **escrita**,
  restrinja a admin/loja (analítico não escreve).
- `web/config.sample.php` — modelo do painel-config (documenta as chaves esperadas).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe PHP | `php -l web/api/loja_proxy.php && php -l web/inc/loja_client.php && php -l web/api/loja_write.php` | `No syntax errors` em cada |
| Servir logado | `php -S localhost:8099 -t web` (com painel-config local) | endpoints respondem |
| Spike de escrita | (Step 5, manual e cuidadoso) | confirma se a LI aceita PATCH |

## Scope

**In scope** (criar):
- `web/inc/loja_client.php` — cliente LI compartilhado (auth header + curl GET/POST/PATCH).
- `web/api/loja_proxy.php` — **leitura** ao vivo (GET), papel `loja`.
- `web/api/loja_write.php` — **escrita** (POST), dry-run por padrão, papel admin/loja, com log.

**In scope** (editar):
- `painel-config.php` (FORA do repo, acima do docroot) — adicionar `LOJA_API_KEY`/`LOJA_APP_KEY`.
  ⚠️ Os **valores** saem do `collector/.env` — **nunca** escreva o valor neste plano nem comite o config.
- `web/config.sample.php` — documentar as 2 chaves novas (sem valores).

**Out of scope**:
- As abas de UI (Estoque = Plano 025; Produtos = Plano 026). Aqui é só a camada de API.
- O collector (`loja_api.py` segue read-only; o snapshot 3×/dia não muda).
- Qualquer escrita que não seja a do **spike** (Step 5) — criar produto/alterar estoque de verdade
  é dos Planos 025/026.

## Git workflow

- Branch: `advisor/024-proxy-loja-read-write`
- Mensagem estilo repo: `loja/api: proxy de leitura ao vivo + escrita dry-run (molde do ads_publish)`
- **Nunca** comite `painel-config.php` (está no `.gitignore`; confirme com `git status`).

## Steps

### Step 1: Credenciais da LI no painel-config (server-side)

No `painel-config.php` ativo (o que o `bootstrap.php` carrega — ver candidatos em
`web/inc/bootstrap.php` linhas 15–22; em DEV é `dashboard/.painel-config.php`), adicione as 2
chaves, **copiando os valores do `collector/.env`** (não os escreva aqui):

```php
  'LOJA_API_KEY' => '...',   // = LOJA_API_KEY do collector/.env
  'LOJA_APP_KEY' => '...',   // = LOJA_APP_KEY do collector/.env
```

Documente-as (sem valor) no `web/config.sample.php`, junto das outras chaves.

**Verify**: `php -r "require 'web/inc/bootstrap.php'; var_dump(!empty(\$GLOBALS['CFG']['LOJA_API_KEY']));"`
imprime `bool(true)` (rode no ambiente com o config; em DEV aponte `PAINEL_CONFIG` para o `.painel-config.php`).

### Step 2: Cliente LI compartilhado — `web/inc/loja_client.php`

```php
<?php
/* inc/loja_client.php — cliente da API Loja Integrada (api.awsli.com.br/v1).
   Credenciais só server-side (painel-config). Espelha o auth de collector/loja_api.py:
   header "Authorization: chave_api <api> aplicacao <app>". */
declare(strict_types=1);

const LOJA_BASE = 'https://api.awsli.com.br/v1';

function loja_auth_header(): string {
  $api = $GLOBALS['CFG']['LOJA_API_KEY'] ?? '';
  $app = $GLOBALS['CFG']['LOJA_APP_KEY'] ?? '';
  if ($api === '') return '';
  return $app !== '' ? "chave_api $api aplicacao $app" : "chave_api $api";
}

/** GET tolerante. Retorna [int status, array|null json]. */
function loja_get(string $path): array {
  $h = loja_auth_header();
  if ($h === '') return [0, null];
  $url = LOJA_BASE . '/' . ltrim($path, '/');
  $ch = curl_init($url);
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
    CURLOPT_HTTPHEADER => ['Authorization: ' . $h, 'Accept: application/json']]);
  $raw = curl_exec($ch); $st = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
  $j = json_decode((string) $raw, true);
  return [$st, is_array($j) ? $j : null];
}

/** Escrita. $method = 'POST'|'PUT'|'PATCH'. Retorna [int status, array|null json]. */
function loja_write_req(string $method, string $path, array $body): array {
  $h = loja_auth_header();
  if ($h === '') return [0, null];
  $url = LOJA_BASE . '/' . ltrim($path, '/');
  $ch = curl_init($url);
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE),
    CURLOPT_HTTPHEADER => ['Authorization: ' . $h, 'Content-Type: application/json', 'Accept: application/json']]);
  $raw = curl_exec($ch); $st = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
  $j = json_decode((string) $raw, true);
  return [$st, is_array($j) ? $j : null];
}

/** Log de auditoria de escrita (append). Vai p/ DATA_DIR (gitignored) ou data/. */
function loja_audit(array $row): void {
  $base = $GLOBALS['CFG']['DATA_DIR'] ?? '';
  if ($base === '' || !is_dir($base)) $base = dirname(__DIR__) . '/data';
  $row['ts'] = date('c');
  @file_put_contents(rtrim($base, '/') . '/loja_audit.log',
    json_encode($row, JSON_UNESCAPED_UNICODE) . "\n", FILE_APPEND | LOCK_EX);
}
```

**Verify**: `php -l web/inc/loja_client.php` → `No syntax errors`.

### Step 3: Proxy de LEITURA — `web/api/loja_proxy.php`

GET ao vivo, só para recursos da whitelist, papel `loja`. Ex.: `api/loja_proxy.php?path=produto_estoque/&produto=123`.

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
// Anti-traversal: '..' no path burlaria a whitelist (ex.: produto/../cliente/ → PII). Rejeita.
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

**Verify**: `php -l web/api/loja_proxy.php` → `No syntax errors`.

### Step 4: Endpoint de ESCRITA — `web/api/loja_write.php` (dry-run por padrão)

Aceita ações nomeadas. **Dry-run por padrão**; só grava com `live=1`. Papel admin/loja. Loga tudo.

```php
<?php
/* api/loja_write.php — ESCRITA na Loja Integrada. GUARDRAILS:
   - dry-run por padrão (live!=1 → devolve o que SERIA enviado, nada vai à LI);
   - só admin/loja escrevem;
   - toda escrita é logada (loja_audit). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/loja_client.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!in_array($u['role'], ['admin', 'loja'], true)) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$in = json_decode(file_get_contents('php://input'), true);
if (!is_array($in)) { http_response_code(400); exit('{"ok":false,"error":"payload inválido"}'); }
$action = (string) ($in['action'] ?? '');
$live   = !empty($in['live']);

// monta [method, path, body] por ação. NADA é enviado ainda.
$req = null;
if ($action === 'set_estoque') {
  // SPIKE 2026-06-30: o recurso produto_estoque é endereçado pelo id do PRODUTO
  // (resource_uri = /produto_estoque/<produto_id>), NÃO pelo campo `id` do estoque.
  // E o filtro ?produto= é IGNORADO pela API — por isso usamos o produto_id direto no path.
  // A LI aceita só GET/PUT em produto_estoque (PATCH dá 405). PUT parcial {quantidade} basta (200).
  $pid = preg_replace('/[^0-9]/', '', (string) ($in['produto_id'] ?? ''));
  $qtd = (int) ($in['quantidade'] ?? -1);
  if ($pid === '' || $qtd < 0) { http_response_code(400); exit('{"ok":false,"error":"produto_id/quantidade inválidos"}'); }
  $req = ['PUT', "produto_estoque/$pid", ['quantidade' => $qtd]];
} elseif ($action === 'set_ativo') {
  // TODO 026: produto/<id> só aceita GET/PUT (PATCH=405), e PUT é REPLACE — um PUT parcial {ativo}
  // pode zerar nome/preço. No 026, fazer read-modify-write (GET completo → setar ativo → PUT).
  $pid = preg_replace('/[^0-9]/', '', (string) ($in['produto_id'] ?? ''));
  $ativo = !empty($in['ativo']);
  if ($pid === '') { http_response_code(400); exit('{"ok":false,"error":"produto_id inválido"}'); }
  $req = ['PATCH', "produto/$pid", ['ativo' => $ativo]];
} elseif ($action === 'create_produto') {
  $nome = trim((string) ($in['nome'] ?? ''));
  if ($nome === '') { http_response_code(400); exit('{"ok":false,"error":"nome obrigatório"}'); }
  $body = ['nome' => $nome, 'ativo' => !empty($in['ativo'])];
  if (!empty($in['sku'])) $body['sku'] = (string) $in['sku'];
  $req = ['POST', 'produto/', $body];
} else {
  http_response_code(400); exit('{"ok":false,"error":"ação desconhecida"}');
}

[$method, $path, $body] = $req;
$audit = ['user' => $u['email'] ?? $u['role'], 'action' => $action, 'method' => $method, 'path' => $path, 'body' => $body, 'live' => $live];

if (!$live) {
  loja_audit($audit + ['result' => 'dry-run']);
  echo json_encode(['ok' => true, 'live' => false, 'preview' => ['method' => $method, 'path' => $path, 'body' => $body],
    'message' => 'Simulação — isto SERIA enviado à Loja Integrada. Confirme para gravar.'], JSON_UNESCAPED_UNICODE);
  exit;
}

[$st, $j] = loja_write_req($method, $path, $body);
$okw = $st >= 200 && $st < 300;
loja_audit($audit + ['result' => $okw ? 'ok' : 'fail', 'status' => $st]);
http_response_code($okw ? 200 : 502);
echo json_encode(['ok' => $okw, 'live' => true, 'status' => $st, 'data' => $j], JSON_UNESCAPED_UNICODE);
```

**Verify**: `php -l web/api/loja_write.php` → `No syntax errors`.

### Step 5: SPIKE — confirmar que a LI aceita escrita (produto-teste)

⚠️ Escrita real na loja de produção. Faça com cuidado e reversível.

1. Escolha (ou crie pelo painel da LI) **um produto de teste** que não vende. Anote o `produto_id`.
   O estoque é endereçado pelo PRÓPRIO `produto_id` (SPIKE 2026-06-30: `resource_uri =
   /produto_estoque/<produto_id>`; o filtro `?produto=` é ignorado pela API).
2. Leia o estoque atual: `api/loja_proxy.php?path=produto_estoque/<produto_id>` → campo `quantidade`.
3. Faça um **dry-run** de `set_estoque` com a **mesma quantidade atual** (no-op): POST em
   `api/loja_write.php` com `{"action":"set_estoque","produto_id":<produto_id>,"quantidade":<atual>,"live":0}`
   → deve voltar `live:false` + `preview`.
4. Só então faça o **live no-op** (mesma quantidade): `"live":1`. Observe o `status` retornado.

Comando (rode pelo console do navegador já logado):
```js
// no console do painel logado:
fetch('api/loja_write.php', {method:'POST', headers:{'content-type':'application/json'},
  body: JSON.stringify({action:'set_estoque', produto_id: <PRODUTO_ID>, quantidade: <QTD_ATUAL>, live:1})})
  .then(r=>r.json()).then(console.log)
```

**Resultado esperado** (escrita liberada): `{ok:true, live:true, status:200|202}`.

**STOP** se o `status` for 401/403/405: o plano/credencial da LI **não permite escrita pela API**.
Nesse caso: os Planos 025/026 ficam **BLOCKED** (só leitura ao vivo via proxy segue valendo).
Reporte o status e a mensagem (`data`) retornados — não insista.

**Verify**: o spike retorna 2xx (escrita ok) OU você reportou o status de bloqueio.

### Step 6: Negar acesso direto à pasta de log

Garanta que `data/loja_audit.log` não seja servido pela web. O `web/.htaccess` já existe — confirme
que `data/` está negado (o `data.php` já lê do disco justamente para permitir negar `data/`). Se não
houver regra, adicione ao `.htaccess` um deny para `*.log`. **Verify**: acessar
`http://localhost:8099/data/loja_audit.log` retorna 403/404 (não o conteúdo).

## Test plan

- Sem framework. Gates: `php -l` nos 3 arquivos novos.
- Funcional: dry-run de cada ação retorna `live:false` + `preview` (sem tocar a LI). O spike (Step 5)
  é o teste de que a escrita funciona de fato (ou prova que está bloqueada).
- Segurança: chamar `api/loja_write.php` como papel `analitico` retorna 403; sem sessão retorna 401.

## Done criteria

- [ ] `php -l` ok nos 3 arquivos (`loja_client.php`, `loja_proxy.php`, `loja_write.php`)
- [ ] `LOJA_API_KEY`/`LOJA_APP_KEY` no painel-config (não comitado) e documentadas no sample
- [ ] `api/loja_proxy.php?path=produto_estoque/...` logado retorna `ok:true` com dado ao vivo
- [ ] Dry-run de `set_estoque`/`set_ativo`/`create_produto` retorna `live:false` + `preview`
- [ ] Spike (Step 5): escrita live retornou 2xx **ou** foi reportado o bloqueio (401/403/405)
- [ ] `loja_audit.log` registra as tentativas; não é acessível pela web (Step 6)
- [ ] `painel-config.php` NÃO comitado (`git status`)
- [ ] Linha de status no `plans/README.md` atualizada (DONE ou BLOCKED-escrita com motivo)

## STOP conditions

Pare e reporte se:
- O spike (Step 5) retornar 401/403/405 → escrita bloqueada pelo plano da LI; marque 025/026 BLOCKED.
- `loja_get` retornar status 0 (credencial ausente no painel-config) — o Step 1 não foi aplicado no
  ambiente certo.
- Qualquer dúvida sobre QUAL produto é o de teste — **não** escreva num produto que vende. Pare e pergunte.

## Maintenance notes

- Os Planos **025** (Estoque) e **026** (Produtos) consomem `api/loja_proxy.php` (ler ao vivo) e
  `api/loja_write.php` (gravar com dry-run→confirm). Mantenha as ações (`set_estoque`, `set_ativo`,
  `create_produto`) e o contrato de resposta estáveis.
- **SPIKE 2026-06-30 (achados confirmados via leitura ao vivo):**
  - O recurso `produto_estoque` é endereçado pelo **id do PRODUTO** (`resource_uri =
    /produto_estoque/<produto_id>`), **não** pelo campo `id` do registro de estoque (esse 404).
  - O filtro **`?produto=<id>` é IGNORADO** pela API (devolve a 1ª página de TODOS os estoques) —
    nunca dependa dele; endereça direto por `produto_estoque/<produto_id>`.
  - O campo de leitura é `quantidade` (e `quantidade_disponivel`); o PATCH usa `quantidade`.
  - Por isso `set_estoque` recebe `produto_id` (não `estoque_id`). O Plano 025 lê
    `produto_estoque/<produto_id>` direto (sem filtro).
- Após uma escrita live, o snapshot 3×/dia ainda mostra o valor antigo até o próximo collect. As
  abas 025/026 devem **reler ao vivo** (proxy) após gravar, para o operador ver o efeito na hora.
- Toda escrita fica em `loja_audit.log` — é a trilha para auditar o que o painel mandou à loja.
