# Plan 206: A aba Clientes para de esperar em fila (4 cortes de latência)

> **Executor instructions**: Siga este plano passo a passo. Rode TODOS os comandos de
> verificação e confirme o resultado esperado antes de passar ao próximo passo. Se
> qualquer condição da seção "STOP conditions" acontecer, PARE e reporte — não
> improvise. Ao terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 461706b..HEAD -- web/inc/auth.php web/inc/clientes_db.php web/api/clientes.php web/app-gestao.js`
> Se algum arquivo em escopo mudou, compare os trechos de "Estado atual" com o código
> vivo antes de prosseguir; se não baterem, trate como STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: MED (o Step 1 mexe em sessão — leia a lista de arquivos com atenção)
- **Depends on**: none (mas o ganho só aparece de verdade com o plano 203 aplicado)
- **Category**: perf
- **Planned at**: commit `461706b`, 2026-08-07

## Why this matters

O operador relatou que a aba **Gestão → Clientes** "demora bastante para carregar as
informações" mesmo **sem** filtro de cidade. São quatro desperdícios independentes,
todos pequenos de consertar, que se somam e se multiplicam:

1. **Nada roda em paralelo.** A aba dispara `fetchClientes()` + `fetchTop20()` +
   `fetchLocais()` juntas (`app-gestao.js:420-422`), mas todo endpoint chama
   `session_start()` e nenhum arquivo do repositório chama `session_write_close()`
   (`grep -rn "session_write_close" web/` → **0 ocorrências**). O handler de arquivo do
   PHP mantém lock **exclusivo** na sessão até o script terminar, então as três
   requisições do mesmo usuário **enfileiram** em vez de rodar juntas. Medido:
   0,49 s + 0,49 s + 0,08 s de SQLite viram ~1,1 s em série, mais o overhead de PHP de
   cada uma.
2. **O Top 20 calcula 0,33 s que ninguém lê.** `api/clientes.php` roda os statements de
   `count` (linha 256) e `totais` (linha 272) também no modo `recorte=top`, mas
   `fetchTop20()` (`app-gestao.js:513-517`) consome **só** `j.rows`. São duas
   materializações completas dos CTEs jogadas fora por request.
3. **Duas varreduras de 70 mil linhas por request, para um rodapé.**
   `api/clientes.php:320` e `:322` rodam em **toda** chamada, inclusive nas 200 do export
   CSV — e o front (`app-gestao.js:297`) só usa `j.range` na **primeira**.
4. **Um clique num cliente dispara 3 buscas do Top 20.** `fetchTop20()` está dentro de
   `drawClientesTable()` (`app-gestao.js:729`), que é chamada 3 vezes por clique de
   linha (`:713`, `:715` e `:716`) — três requests pesados para redesenhar um ranking
   que não mudou.

Bônus medido: os `PRAGMA` da conexão SQLite estão todos no default. Com 54 MB de banco,
o cache é de 8 MB e os `TEMP B-TREE` (que todo CTE deste endpoint cria) escrevem **em
disco**. Ajustar três pragmas deu **−17 %** na mesma carga.

Depois deste plano a aba faz os três fetches de verdade em paralelo, o Top 20 para de
computar o que descarta, e abrir um cliente para de disparar 3 rankings.

## Current state

### 1 — sessão: `web/inc/auth.php:41` e `:63-79`

```php
  session_start();
}
```

```php
function current_user(): ?array {
  boot_session();
  if (empty($_SESSION['uid'])) return null;
  ...
  $_SESSION['seen_at'] = $now;          // ← última escrita em $_SESSION
  // revalida: papel pode ter mudado ou usuário ter sido desativado
  $st = db()->prepare('SELECT * FROM users WHERE id=? AND active=1');
  ...
  $_SESSION['role'] = $u['role'];
  $_SESSION['name'] = $u['name'];
  return $u;
}
```

Todas as escritas em `$_SESSION` acontecem **dentro** de `current_user()`. Depois que ela
retorna, nenhum endpoint de leitura escreve na sessão de novo — é por isso que fechar a
sessão logo após a chamada é seguro **para os endpoints listados no Step 1**, e só para
eles.

### 2 e 3 — `web/api/clientes.php:255-290` e `:320-322`

```php
// total (sem paginação) — statement independente
$countSt = $pdo->prepare($cte . "SELECT COUNT(*) " . $joinTail);
...
$totSt = $pdo->prepare($cte . "SELECT
    COUNT(*)                                    AS clientes,
    ...
$totais = [ ... ];
```

```php
$range = $pdo->query("SELECT MIN(substr(data_criacao,1,10)) AS mn, MAX(substr(data_criacao,1,10)) AS mx FROM pedidos WHERE cancelado = 0")->fetch();

$wh = $pdo->query("SELECT MAX(updated_at) AS ult, COUNT(*) AS n FROM pedidos WHERE origem = 'webhook'")->fetch();
```

`EXPLAIN` do segundo: `SCAN pedidos` — não existe índice em `origem`. 70.688 linhas por
request.

A variável `$isTop` já existe (`api/clientes.php:121`):
```php
$isTop = ($recorte === 'top' || $recorte === 'top20');
```

E o consumidor do Top 20 — `web/app-gestao.js:513-517`:
```javascript
  const j = await fetch(`api/clientes.php?recorte=top&n=20&publico=${CLI_TOP_PUBLICO}&sort=total_gasto&dir=desc`, { cache: 'no-store' })
```

E do `range` — `web/app-gestao.js:297`:
```javascript
  if (CLI_RANGE.min == null && j.range) { CLI_RANGE = j.range; desenhaCliPeriodo(); }
```

### 4 — `web/app-gestao.js:727-731`

```javascript
  bindSort(tbl, CLI_SORT, () => { CLI_PAGE = 1; fetchClientes(); });
  drawCliPager();
  fetchTop20();   // redesenha para o aviso de "ignora os filtros" acompanhar o estado
  lucide.createIcons();
}
```

O comentário está certo sobre a **intenção** (o aviso tem de acompanhar o estado), mas o
aviso depende de `CLI_DE`/`CLI_ATE`/`CLI_PUBLICO`/`CLI_INATIVO` — não das linhas da
tabela. Redesenhar a tabela não é motivo para refazer a busca do ranking.

### 5 — `web/inc/clientes_db.php:74-78`

```php
  $pdo = new PDO('sqlite:' . $path, null, null, [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
  ]);
  return $pdo;
```

Estado medido do banco: `journal_mode=wal` (ok), `page_size=4096`, `page_count=13755`
(**54 MB**), `cache_size=2000` páginas (**8 MB**), `temp_store=0` (**arquivo**),
`mmap_size=0`.

### Convenções do repositório

- Comentário em português com o **porquê** e a medição junto.
- Mudança de comportamento que o operador percebe leva nota explícita no comentário.

## Commands you will need

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l <arquivo>` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Testes da aba | `bash deploy/test-clientes-locais.sh && bash deploy/test-clientes-atacado.sh && bash deploy/test-clientes-publico.sh` | `0 falhas` cada |
| Teste de dinheiro | `bash deploy/test-loja-vendas.sh` | `0 falhas` |
| Testes de borda | `php deploy/test-webhook-tx.php && php deploy/test-ficha-delete.php` | exit 0 |

## Scope

**Em escopo**:
- `web/inc/clientes_db.php`
- `web/api/clientes.php`
- `web/api/correlacao.php`, `web/api/data.php`, `web/api/produtos.php`,
  `web/api/loja_vendas.php`, `web/api/metas.php`, `web/api/cupons.php`,
  `web/api/relatorios_loja.php` — **somente** a linha do `session_write_close()`
- `web/app-gestao.js`
- `plans/README.md`

**Fora de escopo** (NÃO toque — estes escrevem em sessão, validam CSRF ou gravam depois
do `current_user()`; um `session_write_close()` aqui causa bug de autenticação):
- `web/api/auth_start.php`, `auth_verify.php`, `auth_google.php`, `logout.php`
- `web/api/loja_write.php`, `metas_config.php`, `users.php`, `ficha.php`, `op.php`,
  `relatorios.php`, `bot_cliente.php`, `producao.php`
- `web/api/webhook_loja_pedido.php`, `webhook_loja_produto.php`
- `web/inc/auth.php` — **não** ponha `session_write_close()` dentro de `current_user()`;
  ela é chamada por todos, inclusive pelos que escrevem depois.
- `web/inc/db.php` — o `db_migrate()` por request é outro achado, outro plano.
- Qualquer índice novo (é o plano 203) e qualquer mudança nos predicados de data.

## Git workflow

- Branch: `advisor/206-latencia-da-aba-clientes`
- **Um commit por Step** — os passos são independentes e assim um pode ser revertido
  sozinho se der problema. Estilo: `plano 206: <o que mudou>`.
- NÃO faça push nem abra PR a menos que o operador peça.

## Steps

### Step 1: soltar o lock de sessão nos endpoints de LEITURA

Nos **oito** arquivos listados abaixo, e em nenhum outro, acrescente
`session_write_close();` **imediatamente depois** do último `if` de autorização (o bloco
que faz `role_can` / `gestao_sub_can` e termina em `http_response_code(403)`), e **antes**
de qualquer consulta ao banco.

Arquivos: `web/api/clientes.php`, `correlacao.php`, `data.php`, `produtos.php`,
`loja_vendas.php`, `metas.php`, `cupons.php`, `relatorios_loja.php`.

Em `web/api/clientes.php` fica assim (linhas 15-20):

```php
$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'gestao')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
if (!gestao_sub_can($u['role'], 'clientes')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

/* Plano 206 — libera o lock da sessão. O handler de arquivo do PHP segura lock
   EXCLUSIVO no arquivo de sessão até o script acabar, então as três chamadas que a aba
   dispara "em paralelo" (app-gestao.js:420-422 — clientes + top20 + locais) rodavam em
   FILA. Medido: 0,49 + 0,49 + 0,08 s de SQLite viram ~1,1 s em série.
   Seguro AQUI porque este endpoint é somente leitura: a última escrita em $_SESSION é
   o `seen_at` dentro de current_user() (inc/auth.php:70), que já aconteceu.
   ⚠️ NÃO copie esta linha para endpoint que escreve ou valida CSRF depois (loja_write,
   metas_config, ficha, op, users, relatorios, webhooks) — lá a sessão ainda é usada. */
session_write_close();

$pdo = clientes_db();
```

Nos outros sete, use o mesmo comentário encurtado para uma linha:
```php
session_write_close();   // Plano 206: só leitura daqui pra baixo — ver a nota em api/clientes.php
```

**Verify**:
```
grep -c "session_write_close" web/api/clientes.php web/api/correlacao.php web/api/data.php web/api/produtos.php web/api/loja_vendas.php web/api/metas.php web/api/cupons.php web/api/relatorios_loja.php
```
→ cada um deve dar **1**.

E o negativo, que é o check que importa:
```
grep -l "session_write_close" web/api/loja_write.php web/api/metas_config.php web/api/users.php web/api/ficha.php web/api/op.php web/api/relatorios.php web/api/bot_cliente.php web/api/producao.php web/api/webhook_loja_pedido.php web/api/webhook_loja_produto.php web/api/auth_start.php web/api/auth_verify.php web/api/auth_google.php web/api/logout.php web/inc/auth.php 2>/dev/null | wc -l
```
→ **0**.

**Verify de comportamento** (obrigatório, não pule): rode
`php deploy/test-ficha-delete.php` e `bash deploy/test-metas-config.sh`. Os dois sobem
`php -S` com sessão forjada e exercitam endpoints que **escrevem** — se você tiver posto
a linha no lugar errado, eles falham. Ambos devem passar.

### Step 2: o Top N para de computar o que descarta

Em `web/api/clientes.php`, envolva os blocos de `count` e `totais` (linhas 255-290) num
`if (!$isTop)`, e dê valores neutros no caso contrário:

```php
/* Plano 206 — no modo Top N o front lê SÓ `rows` (app-gestao.js:513-517). O count e os
   totais custavam 0,33 s medidos — duas materializações completas dos CTEs `agg`,
   `pecas` e `pagos` — e eram jogados fora a cada carregamento da aba e a cada clique em
   varejo/atacado/todos. `total` vira a contagem das próprias linhas, que é o número
   honesto para uma lista de tamanho fixo. */
$total = 0;
$totais = null;
if (!$isTop) {
  // ... os dois blocos como estão hoje, sem outra mudança ...
}
```

E, depois do `$rows = $rowsSt->fetchAll();` (linha 318), acrescente:

```php
if ($isTop) $total = count($rows);
```

✅ **Já conferido pelo autor do plano — não precisa investigar:** `drawCliTotais()`
(`app-gestao.js:459-462`) começa com `const t = CLI_TOTAIS; if (!t) { box.innerHTML = '';
return; }`, ou seja, já trata `null` sem quebrar. E `fetchTop20()` (`:513-517`) nem
escreve em `CLI_TOTAIS` — só `fetchClientes()` escreve (`:293`), e ela nunca usa
`recorte=top`. Este passo é seguro. Ainda assim, **não** altere `drawCliTotais()`: ela
desenha números de dinheiro e está fora do escopo.

**Verify**: `php -l web/api/clientes.php` → `No syntax errors detected`.
E `grep -c 'if (!$isTop) {' web/api/clientes.php` → **1 ou mais**.
E `bash deploy/test-clientes-publico.sh` → `0 falhas` (é o teste que exercita `recorte=top`).

### Step 3: `range` e `webhook` só quando alguém vai usar

Em `web/api/clientes.php`, substitua as linhas 320-322 por:

```php
/* Plano 206 — as duas varriam 70.688 linhas em TODA request (a segunda faz SCAN: não
   há índice em `pedidos.origem`), inclusive nas 200 do export CSV. E o front só usa
   `range` na PRIMEIRA resposta (app-gestao.js:297: `if (CLI_RANGE.min == null`). O
   `range` muda no máximo uma vez por dia; o selo do webhook é do rodapé da página 1. */
$range = ['mn' => null, 'mx' => null];
$wh = ['ult' => null, 'n' => 0];
if (!$isTop && $page === 1) {
  $range = $pdo->query("SELECT MIN(substr(data_criacao,1,10)) AS mn, MAX(substr(data_criacao,1,10)) AS mx FROM pedidos WHERE cancelado = 0")->fetch();
  $wh = $pdo->query("SELECT MAX(updated_at) AS ult, COUNT(*) AS n FROM pedidos WHERE origem = 'webhook'")->fetch();
}
```

O `json_out` final (linhas 324-328) **não muda** — as chaves continuam existindo, agora
com `null` nas páginas > 1. O front já trata: `CLI_RANGE.min == null` é a guarda dele.

⚠️ **Verifique o selo do webhook antes de fechar o passo.** `app-gestao.js:288-292`
escreve `cli-webhook-badge` a cada `fetchClientes()`. Com `webhook.total = 0` nas páginas
> 1, ele passaria a mostrar "webhook ainda sem pedidos gravados" ao paginar. Ajuste
`fetchClientes()` para só atualizar `CLI_WEBHOOK` quando a resposta trouxer dado:

```javascript
  if (j.webhook && j.webhook.ultimo != null) CLI_WEBHOOK = j.webhook;
```

**Verify**: `php -l web/api/clientes.php` → ok. `node --check web/app-gestao.js` → exit 0.
E `bash deploy/test-clientes-locais.sh` → `0 falhas`.

### Step 4: `fetchTop20()` sai de dentro de `drawClientesTable()`

Em `web/app-gestao.js`, **remova** a linha 729 (`fetchTop20();`) de dentro de
`drawClientesTable()` e deixe no lugar o comentário:

```javascript
  /* Plano 206: fetchTop20() SAIU daqui. drawClientesTable() é chamada 3× por clique de
     cliente (linhas ~713, ~715 e ~716) — eram 3 requests `recorte=top` completos para
     redesenhar um ranking que não mudou. O aviso de "ignora os filtros" depende de
     CLI_DE/CLI_ATE/CLI_PUBLICO/CLI_INATIVO, não das linhas da tabela; então a busca do
     ranking passou para os pontos onde ESSE estado muda (ver as chamadas abaixo). */
```

Agora acrescente `fetchTop20();` nos pontos onde o estado de que o ranking depende
realmente muda:
- no handler dos botões de filtro (`app-gestao.js:400`, logo depois de `fetchClientes()`);
- no `onChange` do período (`app-gestao.js:500`, logo depois de `fetchClientes()`);
- no handler do público do Top 20, se existir um separado (procure `CLI_TOP_PUBLICO`).

E confirme que a carga inicial (`app-gestao.js:420-422`) continua chamando `fetchTop20()`.

⚠️ **NÃO** acrescente `fetchTop20()` no handler de busca nem no de ordenação nem no
pager — o Top 20 ignora esses estados por desenho.

**Verify**: `node --check web/app-gestao.js` → exit 0.
E `grep -n "fetchTop20" web/app-gestao.js` → confira a LISTA, não a contagem. Devem
aparecer: 4 chamadas reais (handler dos filtros, handler do público do Top 20, carga
inicial, `onChange` do período), 1 definição (`async function fetchTop20`) e 1 ocorrência
DENTRO do comentário que este passo manda colar.

⚠️ `grep -c "fetchTop20()"` dá **6**, não 5 — o comentário acima contém a própria
substring. Isso é imprecisão do critério, não defeito do código: **não apague o
comentário para o número bater.** O que importa é que nenhuma CHAMADA restou dentro de
`drawClientesTable()` — confirme lendo o corpo da função.

### Step 5: três PRAGMAs na conexão

Em `web/inc/clientes_db.php`, logo após o `new PDO(...)` (linha 77) e antes do `return`:

```php
  /* Plano 206 — os defaults do SQLite não servem para um banco de 54 MB (13.755 páginas
     de 4 KB). Medido, mesma carga (os 3 statements de api/clientes.php), cache do SO
     quente: 0,561 s -> 0,468 s (−17 %).
       cache_size negativo = KiB, não páginas: 64 MB de cache de página no lugar de 8 MB.
       temp_store=MEMORY  = os TEMP B-TREE (todo CTE deste endpoint cria pelo menos 3:
                            GROUP BY, DISTINCT, ORDER BY) param de escrever em DISCO.
                            É de onde vem a maior parte do ganho em disco compartilhado.
       mmap_size          = 256 MB: page read vira acesso a memória em vez de pread().
     journal_mode NÃO é setado aqui de propósito — já é `wal` e é persistente no arquivo;
     escrever nele numa conexão de leitura pediria lock. */
  $pdo->exec('PRAGMA cache_size = -65536');
  $pdo->exec('PRAGMA temp_store = MEMORY');
  $pdo->exec('PRAGMA mmap_size = 268435456');
```

**Verify**: `php -l web/inc/clientes_db.php` → `No syntax errors detected`.
E `bash deploy/test-clientes-locais.sh && bash deploy/test-correlacao.sh` → `0 falhas` cada.
E `php deploy/test-webhook-tx.php` → exit 0 (a mesma conexão é usada pelo webhook, que
escreve em transação — este teste é quem prova que os pragmas não atrapalharam).

## Test plan

Este plano **não cria teste novo**: as cinco mudanças são de caminho, não de regra, e os
testes existentes já exercitam todos os caminhos afetados. O que ele exige é que os
testes existentes **certos** rodem, e cada Step nomeia o seu:

- Step 1 → `php deploy/test-ficha-delete.php` e `bash deploy/test-metas-config.sh`
  (endpoints que ESCREVEM: pegam `session_write_close()` posto no lugar errado)
- Step 2 → `bash deploy/test-clientes-publico.sh` (exercita `recorte=top`)
- Step 3 → `bash deploy/test-clientes-locais.sh`
- Step 5 → `php deploy/test-webhook-tx.php` (transação de escrita sob os pragmas novos)

## Done criteria

Todos devem valer:

- [ ] `php -l` limpo nos 9 arquivos PHP tocados
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `session_write_close` aparece **1×** em cada um dos 8 endpoints de leitura listados
- [ ] `session_write_close` aparece **0×** nos 15 arquivos da lista "fora de escopo"
- [ ] `php deploy/test-ficha-delete.php` → exit 0
- [ ] `bash deploy/test-metas-config.sh` → `0 falhas`
- [ ] `bash deploy/test-clientes-locais.sh`, `test-clientes-atacado.sh`,
      `test-clientes-publico.sh`, `test-correlacao.sh` → `0 falhas` cada
- [ ] `bash deploy/test-loja-vendas.sh` → `0 falhas` (o teste de dinheiro)
- [ ] `php deploy/test-webhook-tx.php` → exit 0
- [ ] Nenhuma chamada a `fetchTop20()` dentro de `drawClientesTable()`
- [ ] `git status --short` não lista nenhum arquivo fora do escopo declarado
- [ ] Linha de status deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- Qualquer trecho de "Estado atual" não bater com o código vivo.
- `php deploy/test-ficha-delete.php` ou `bash deploy/test-metas-config.sh` falharem
  depois do Step 1 — é sinal de `session_write_close()` no arquivo errado. **Reverta o
  Step 1 inteiro** antes de investigar; sessão quebrada é bug de autenticação.
- `drawCliTotais()` quebrar com `CLI_TOTAIS = null` no Step 2. Reporte — não conserte a
  função, ela desenha números de dinheiro.
- Você descobrir que algum dos 8 endpoints de leitura escreve em `$_SESSION` depois do
  bloco de autorização. Tire só aquele da lista e reporte qual e por quê.
- `bash deploy/test-loja-vendas.sh` falhar em qualquer momento — é o único teste
  automatizado de dinheiro do repositório e nada deste plano deveria tocá-lo.

## Maintenance notes

- **O que o revisor deve olhar**: (a) a lista de arquivos que receberam
  `session_write_close()` contra a lista dos que **não** podiam receber — é o único
  risco real deste plano; (b) que `journal_mode` não foi setado no Step 5;
  (c) que `fetchTop20()` não voltou para dentro de `drawClientesTable()`.
- **Regra que fica valendo**: endpoint novo que só lê deve fechar a sessão logo após a
  autorização. Endpoint que escreve, nunca.
- **Achados relacionados, deliberadamente fora deste plano** (cada um vale o seu):
  - `web/api/data.php:47-53` faz `json_decode` de 2,27 MB para dar `unset` em 3 chaves
    que são 57,6 % do arquivo, a cada carregamento de **qualquer** aba da Gestão.
  - `web/app-gestao.js:172-185` (`boot()`) espera dois fetches **em série** antes de
    renderizar qualquer aba — inclusive Clientes, Tráfego e Processos, que não usam
    `LOJA` para nada.
  - `web/app-gestao.js:861-881`: o export CSV faz até 200 requests **sequenciais** e
    está **silenciosamente truncado em 40.000 dos 49.324 clientes** (teto de páginas na
    linha 866). Este é bug de dado, não só de performance.
  - `web/inc/db.php:20` + `web/inc/auth.php:73`: `db_migrate()` roda em **todo** request,
    incluindo um `UPDATE users` incondicional — uma transação de escrita e um fsync do
    WAL por request, que serializa com o webhook. O padrão certo (`PRAGMA user_version`)
    já existe em `web/inc/clientes_db.php:119`.
  - `web/gestao.php:13-15`: `cdn.tailwindcss.com` é o compilador JIT **em runtime**
    (~400 KB de JS que gera CSS no navegador, marcado como não-produção pelo próprio
    Tailwind), e `unpkg.com/lucide@latest` não está pinado. Em 13 páginas, e cada troca
    de aba é navegação completa.
