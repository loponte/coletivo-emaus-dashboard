# Plano 208: O infantil ganha o tamanho 16, e a lista de tamanhos passa a morar em UM arquivo só

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 5426527..HEAD -- web/api/op.php web/api/producao.php web/api/ficha.php web/inc/ deploy/test-op-por-tamanho.mjs`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1
- **Esforço**: M
- **Risco**: MED-ALTO (mexe na validação que grava quantidade de produção **e** liga
  o 8º campo na tela do QR do chão de fábrica no mesmo deploy — ver "O que este
  plano muda em produção sozinho", abaixo)
- **Depende de**: nenhum
- **Categoria**: feature + bug
- **Planejado em**: commit `5426527`, 2026-08-10

## Por que isso importa

O operador precisa do tamanho **16** nas fichas infantis. Hoje o infantil vai só
até o 14, e a lista de 7 tamanhos está **copiada em 4 arquivos que não se
importam uns dos outros** — mudar num e esquecer o outro não dá erro, dá número
errado calado.

Há dois pontos que quebram assim que o infantil tiver 8 tamanhos:

1. **`web/api/ficha.php:312`** — o teto literal de 7 colunas descarta o 8º tamanho
   e a API responde `ok:true` com `aplicados` menor do que o admin mandou. Erro
   invisível: a peça some do relatório e ninguém é avisado.
2. **`web/api/op.php:233`** — `count($qtds) !== OP_GRID_COLS` (7). Desde o PR #51
   (2026-08-10) **este é o caminho principal do QR**, não mais o legado: a tela
   manda uma célula por tamanho. Numa ficha infantil de 8 tamanhos o encarregado
   levaria **422 no chão de fábrica** e não conseguiria apontar.

Depois deste plano: o 16 existe de ponta a ponta no servidor, a lista tem **um
dono só** (`web/inc/tamanhos.php`), e um índice fora da faixa vira erro visível
em vez de sumiço.

### ⚠️ O que este plano muda em produção SOZINHO (leia antes de fazer o deploy)

Este plano **não é invisível**. A tela do QR (`web/op.php`) monta as células a
partir do que o servidor manda: `web/op.php:486` faz
`TAMANHOS = d.op.tamanhos || [...]`, `:203` faz `TAMANHOS.map(...)` para desenhar
as células, e `:274`/`:508` montam o `qtds` com `TAMANHOS.length`.

Ou seja: **no instante em que `api/op.php:149` devolver 8 rótulos, a página do QR
já desenha 8 células e já posta 8** — sem o plano 209. Isso é desejado (é o que
destrava o apontamento do 16), mas traz um resíduo cosmético: as 8 células caem
dentro de um `sm:grid-cols-7` (`web/op.php:215`) e a última quebra para a linha
de baixo em tela larga. **Funciona, fica feio.** O conserto do CSS é o plano 209.

Se isso não for aceitável para o operador, **pare e alinhe antes de subir** — não
tente consertar o CSS aqui, ele está fora de escopo de propósito.

## Estado atual

### As 4 cópias da lista de tamanhos (nenhuma importa a outra)

| arquivo:linha | conteúdo | papel |
|---|---|---|
| `web/app-ficha.js:52-55` | `SIZE_SETS` | fonte de fato (JS — **fora do escopo**, é o 209) |
| `web/api/op.php:28-31` | `OP_SIZE_SETS` | cópia; o comentário da linha 27 admite: *"ESPELHO de SIZE_SETS (app-ficha.js:53). Mudou lá, muda aqui."* |
| `web/api/producao.php:21-24` | `PROD_SIZE_SETS` | cópia, sem nem o comentário |
| `web/op.php:486` | fallback `['PP',…,'XG2']` | cópia de fallback (**fora do escopo**, é o 209) |

`web/api/op.php:14-31` como está hoje:

```php
// Plano 108: a grade da ficha tem 7 colunas (app-ficha.js: GRID.cols=7).
const OP_GRID_COLS = 7;
// Teto de sanidade por tamanho num único apontamento — pega dedo escorregado
// no teclado do celular (ex.: 5000 em vez de 50).
const OP_QTD_MAX = 2000;
// Decisão do operador (2026-07-21): ao escanear o QR NÃO há separação por tamanho —
// o encarregado marca só o TOTAL (a ficha impressa continua sendo a fonte do mix).
// A coluna `tamanho` é NOT NULL, então o lançamento "total" usa este sentinela.
// Histórico gravado por tamanho (0..6) continua somando junto: tudo é SUM(qtd).
const OP_TAM_TOTAL = -1;
// teto de UM lançamento total. O OP_QTD_MAX era POR TAMANHO (7×2000 = 14000 efetivo);
// aplicá-lo ao total barraria lote grande legítimo.
const OP_TOTAL_MAX = 20000;
// Plano 108: ESPELHO de SIZE_SETS (app-ficha.js:53). Mudou lá, muda aqui.
const OP_SIZE_SETS = [
  'adulto'   => ['PP','P','M','G','GG','XG','XG2'],
  'infantil' => ['2','4','6','8','10','12','14'],
];
```

`web/api/producao.php:21-24`:

```php
const PROD_SIZE_SETS = [
  'adulto'   => ['PP','P','M','G','GG','XG','XG2'],
  'infantil' => ['2','4','6','8','10','12','14'],
];
```

### Os pontos que travam o 8º tamanho

**1. `web/api/ficha.php:307-316`** — o teto silencioso. Note que **o `json_out` do
limite de 5000 já está DENTRO do laço que grava** — gravação parcial seguida de
422 já é possível hoje, e o passo 4 conserta isso junto:

```php
  foreach ($ajustes as $c => $delta) {
    $c = (int)$c; $delta = (int)$delta;
    // -1 = balde "Total (QR)": desde 2026-07-21 o QR grava só o total, sem separar
    // por tamanho. Sem liberar -1 aqui, o admin ficaria SEM forma de corrigir o que
    // o QR lançou — e a API responderia ok:true com aplicados=0, sem avisar ninguém.
    if ($c < -1 || $c > 6 || $delta === 0) continue;
    if (abs($delta) > 5000) json_out(['ok' => false, 'message' => 'Ajuste fora do limite (máx. 5000 por tamanho).'], 422);
    $atual = $cur[$c] ?? 0;
    if ($delta < 0 && $atual + $delta < 0) $delta = -$atual;   // piso 0: nunca abaixo de zero
    if ($delta === 0) continue;
```

O `$payload` daquela ficha já está decodificado em `web/api/ficha.php:294`, e o
`$ins = db()->prepare(...)` (o INSERT) está em `:303`.

**2. `web/api/op.php:70-81`** — `op_meta()` soma a grade com um `for` de contagem
fixa, então a coluna 7 nunca entra na meta:

```php
function op_meta(array $payload, array $produzido): array {
  $grade = $payload['grade'] ?? [];

  $daFicha = []; $temFicha = false;
  for ($r = 0; $r < 2; $r++) {
    for ($c = 0; $c < OP_GRID_COLS; $c++) {
      $v = $grade[$r][$c] ?? null;
      if ($v === null || $v === '') continue;
      $n = (int)$v;
      if ($n <= 0) continue;
      $daFicha[$r][$c] = $n; $temFicha = true;
    }
  }
```

**3. `web/api/op.php:229-245`** — o caminho por tamanho. Duas coisas para notar:

```php
    // ---- forma POR TAMANHO: qtds:[7], uma coluna por tamanho da grade.
    //      Voltou a ser a forma usada pela página do QR (2026-08-10): o encarregado
    //      lança quantas peças de CADA tamanho passaram pelo setor. Também é o que
    //      um celular com a versão antiga em cache manda — os dois casos caem aqui.
    if (!is_array($qtds) || count($qtds) !== OP_GRID_COLS) json_out(['ok' => false, 'message' => 'Quantidades inválidas.'], 422);

    // valida ANTES de gravar qualquer coisa (nada de gravação parcial)
    $limpo = [];
    foreach ($qtds as $c => $v) {
      if ($v === '' || $v === null) { $limpo[$c] = 0; continue; }
      if (!is_numeric($v))                    json_out(['ok' => false, 'message' => 'Quantidade não numérica.'], 422);
      $n = (int)$v;
      if (abs($n) > OP_QTD_MAX)               json_out(['ok' => false, 'message' => 'Quantidade fora do limite (máx. ' . OP_QTD_MAX . ' por tamanho).'], 422);
      $limpo[$c] = $n;
    }
```

🔴 **A CHAVE `$c` NUNCA É VALIDADA.** Esse laço olha só o *valor*. Hoje isso é
inofensivo porque o `count() !== 7` garante um array de 0..6. **Se você trocar
aquele `count()` por uma faixa e não validar a chave, um POST com `{"7":2}`
(count = 1) passa e grava `tamanho=7` numa ficha ADULTO** — exatamente o que o
passo 4 passa a recusar do outro lado. As duas APIs ficariam com regras opostas.
O passo 2 conserta os dois de uma vez.

⚠️ O comentário acima descreve **dois clientes**: a tela atual (manda tantas
células quantos tamanhos o modelo tiver) e o celular com **cache antigo**, que
manda **7**. Depois deste plano a tela infantil manda **8**. Trocar `!== 7` por
`!== 8` derrubaria o adulto e o cache velho.

O `$payload` daquela ficha já está decodificado em `web/api/op.php:190`.

### Normalização do modelo, copiada em 3 lugares

- `web/api/op.php:134` — `$modelo = ($payload['modelo'] ?? 'adulto') === 'infantil' ? 'infantil' : 'adulto';`
- `web/api/producao.php:92` — `$modelo = (($p['modelo'] ?? 'adulto') === 'infantil') ? 'infantil' : 'adulto';`
- `web/api/ficha.php:112` — `'modelo' => (($payload['modelo'] ?? 'adulto') === 'infantil' ? 'infantil' : 'adulto')`

### Comentários que este plano torna FALSOS (corrigir faz parte do trabalho)

- `web/inc/db.php:121` — `tamanho = 0..6 → índice da coluna; o rótulo sai de SIZE_SETS[payload.modelo][tamanho]`
- `web/api/op.php:22` — `Histórico gravado por tamanho (0..6) continua somando junto: tudo é SUM(qtd).`
- `web/api/op.php:164` — `Body: {action:'apontar', id, t, etapa, encarregado, linha, qtds:[7 inteiros], obs?}`
- `deploy/test-op-por-tamanho.mjs:86` — comentário citando `OP_GRID_COLS`, constante que o passo 2 apaga

### Como o tamanho é gravado (leia antes de mexer — é o que torna isso seguro)

`producao_apontamentos.tamanho` é **INTEIRO POSICIONAL**, não rótulo
(`web/inc/db.php:126-138`). O rótulo é resolvido em runtime por
`SIZE_SETS[modelo][índice]`.

Por isso **acrescentar o 16 no FIM do array é retrocompatível**: os índices 0..6
continuam significando 2,4,6,8,10,12,14. **Inserir no meio remapearia todo o
histórico gravado** — não faça isso.

Confirme a premissa antes de começar (é uma STOP condition):

```
sqlite3 <caminho do app.sqlite> "SELECT DISTINCT typeof(tamanho) FROM producao_apontamentos;"
```
→ tem que devolver `integer` (ou nada, se a tabela estiver vazia). Qualquer `text` = STOP.

O sentinela `-1` (`OP_TAM_TOTAL`) é o balde "total sem tamanho" usado entre
2026-07-21 e 2026-08-10. Ele tem que continuar aceito em todo lugar que hoje aceita.

### Convenção da casa a seguir

Este exato movimento — "constante copiada em N arquivos vira função num `inc/`" —
já foi feito pelo **plano 199**. Use `web/inc/etapas.php` como modelo de forma e
de comentário. Início dele:

```php
<?php
/* inc/etapas.php — Plano 199: quais etapas uma ficha tem, e com que nome.
   Antes desta data a lista era uma CONSTANTE de 5 etapas copiada em 7 arquivos, e a
   regra de "concluída" estava copiada em 3 (o comentário "REGRA TRIPLICADA" em
   api/op.php dizia isso em voz alta). Agora as etapas dependem da ficha: […] */

declare(strict_types=1);
```

**Como o `inc/` chega nas APIs — leia, é o que evita você duplicar `require`**:
os arquivos de `web/api/` fazem **só** `require_once __DIR__ . '/../inc/bootstrap.php';`
(ex.: `web/api/producao.php:6`), e é o **bootstrap** que carrega o resto,
`web/inc/bootstrap.php:44-51`:

```php
require_once __DIR__ . '/util.php';
require_once __DIR__ . '/roles.php';
require_once __DIR__ . '/etapas.php';
require_once __DIR__ . '/db.php';
```

O arquivo novo entra com **UMA linha no bootstrap** e passa a existir em todas as
APIs. **Não** ponha `require_once` em `api/op.php`, `api/producao.php` nem
`api/ficha.php`.

## Comandos que você vai precisar

**Rode tudo a partir da raiz do worktree** (`cd` para o diretório que contém
`web/`, `deploy/` e `plans/`). Todos os caminhos abaixo são relativos a ela.

| Objetivo | Comando | Esperado em caso de sucesso |
|---|---|---|
| Sintaxe PHP | `php -l web/api/op.php && php -l web/api/producao.php && php -l web/api/ficha.php && php -l web/inc/tamanhos.php && php -l web/inc/bootstrap.php` | `No syntax errors detected` em cada |
| QR ponta a ponta (regressão) | `bash deploy/test-op-qr.sh` | sem a palavra `FALHOU` na saída |
| Kanban (regressão) | `bash deploy/test-processos-colunas.sh` | sem `FALHOU` |
| Etapas (regressão) | `bash deploy/test-etapas-da-ficha.sh` | sem `FALHOU` |
| Delete em cascata (regressão) | `php deploy/test-ficha-delete.php` | sem falha |
| Teste NOVO deste plano | `bash deploy/test-tamanhos-16.sh` | sem `FALHOU` |

⚠️ **`node deploy/test-op-por-tamanho.mjs` NÃO é teste de back-end.** Ele importa
só `node:assert/strict`, replica as funções puras de `web/op.php` e hardcoda
`const TAMANHOS = ['PP',…,'XG2']` (`:9`). Nunca sobe servidor, nunca chama
`api/op.php`, e **continua verde faça o que você fizer no PHP**. Ele também não
está no CI. Rode-o (`node deploy/test-op-por-tamanho.mjs` → sem `FALHOU`) só para
não regredir a tela, e **não** o conte como prova de nada deste plano.

Não existe build, nem npm, nem lint neste repositório.

## Escopo

**Em escopo** (os únicos arquivos que você deve modificar/criar):
- `web/inc/tamanhos.php` (**criar**)
- `web/inc/bootstrap.php` (uma linha de `require_once`)
- `web/inc/db.php` (**só** o comentário da linha 121)
- `web/api/op.php`
- `web/api/producao.php`
- `web/api/ficha.php`
- `deploy/test-op-por-tamanho.mjs` (**só** o comentário da linha 86, que cita uma constante apagada)
- `deploy/test-tamanhos-16.sh` (**criar**)
- `.github/workflows/testes.yml` (só para acrescentar a chamada do teste novo)
- `plans/README.md` (linha de status)

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `web/app-ficha.js` — o `SIZE_SETS` do JS e a geometria `GRID` são o **plano 209**.
- `web/ficha.php`, `web/ficha-preview.html` — plano 209.
- `web/op.php` — inclusive o `sm:grid-cols-7` da linha 215, que este plano
  deixa feio de propósito (ver "O que este plano muda em produção sozinho"). Plano 209.
- `web/assets/*.png` — plano 209.
- A função `presumido()` e tudo que envolve "concluiu sem lançar" — plano 210.
- `collector/` — o CI trava a contagem em exatamente 18 arquivos
  `collector/test_*.py` (`.github/workflows/testes.yml:58`); criar teste Python ali
  deixa o job vermelho.
- A semântica do sentinela `-1` (`OP_TAM_TOTAL`).

## Git

- Branch: `advisor/208-tamanho-16-backend`, criada **a partir do `main`**.
  ⚠️ Se você recebeu este repositório já dentro de um worktree de planejamento
  (`.claude/worktrees/…`), **não trabalhe nele** — ele existe só para os arquivos de
  `plans/`. Crie seu worktree/branch próprio a partir do `main`.
- Estilo (veja `git log --oneline -15`): minúsculas com prefixo do tipo, ex.:
  `fix(ficha): ajuste manual para de descartar o 8º tamanho em silêncio`
- **Não** faça push nem abra PR a menos que o operador tenha pedido.
- `plans/` é **gitignored** (`.gitignore:107`) mas versionado à força — para
  commitar a atualização do índice: `git add -f plans/README.md`.

## Passos

### Passo 1: Criar `web/inc/tamanhos.php` e registrá-lo no bootstrap

```php
<?php
/* inc/tamanhos.php — Plano 208: quais tamanhos uma ficha tem, e com que rótulo.
   Antes desta data a lista estava COPIADA em 4 arquivos que não se importavam uns
   dos outros (api/op.php, api/producao.php, op.php e app-ficha.js) — o comentário
   "ESPELHO de SIZE_SETS. Mudou lá, muda aqui" em api/op.php dizia isso em voz alta.
   Mesmo movimento que o plano 199 fez com as etapas.

   O infantil ganhou o 16 em 2026-08-10 (pedido do operador) e passou a ter 8
   tamanhos contra 7 do adulto — por isso "quantas colunas" deixou de ser constante.

   ⚠️ O tamanho é gravado em producao_apontamentos.tamanho como ÍNDICE POSICIONAL,
   não como rótulo. Acrescentar no FIM é retrocompatível; INSERIR NO MEIO remapearia
   todo o histórico já gravado. O sentinela -1 é o balde "total sem tamanho" usado
   entre 2026-07-21 e 2026-08-10 (api/op.php OP_TAM_TOTAL). */

declare(strict_types=1);

const TAMANHOS_POR_MODELO = [
  'adulto'   => ['PP','P','M','G','GG','XG','XG2'],
  'infantil' => ['2','4','6','8','10','12','14','16'],
];

/** 'adulto' | 'infantil' — payload sem `modelo` é adulto (o padrão histórico:
    app-ficha.js:101 inicializa STATE.modelo = 'adulto'). */
function modelo_da_ficha(array $payload): string {
  return (($payload['modelo'] ?? 'adulto') === 'infantil') ? 'infantil' : 'adulto';
}

/** Rótulos dos tamanhos do modelo, NA ORDEM. O índice é a posição na grade. */
function tamanhos_do_modelo(string $modelo): array {
  return TAMANHOS_POR_MODELO[$modelo] ?? TAMANHOS_POR_MODELO['adulto'];
}

/** Quantas colunas o modelo tem. Adulto 7, infantil 8. */
function tamanhos_colunas(string $modelo): int {
  return count(tamanhos_do_modelo($modelo));
}

/** Maior número de colunas entre TODOS os modelos. Use como teto quando o modelo
    da ficha não estiver disponível no ponto do código. */
function tamanhos_max_colunas(): int {
  return max(array_map('count', TAMANHOS_POR_MODELO));
}
```

Registre-o **uma vez só**, em `web/inc/bootstrap.php`, logo abaixo da linha do
`etapas.php` (`:46`):

```php
require_once __DIR__ . '/etapas.php';
require_once __DIR__ . '/tamanhos.php';
```

**Verifique**:
- `php -l web/inc/tamanhos.php` → `No syntax errors detected`
- `grep -cF "require_once __DIR__ . '/tamanhos.php';" web/inc/bootstrap.php` → `1`
- `php -r 'require "web/inc/tamanhos.php"; echo implode(",", tamanhos_do_modelo("infantil")), "|", tamanhos_colunas("infantil"), "|", tamanhos_colunas("adulto"), "|", tamanhos_max_colunas(), PHP_EOL;'`
  → exatamente `2,4,6,8,10,12,14,16|8|7|8`

### Passo 2: `web/api/op.php` — fonte única, teto POR MODELO e validação de índice

**Não** acrescente `require_once` aqui — o passo 1 já registrou no bootstrap.

1. **Apague** `const OP_SIZE_SETS = [...]` (`:27-31`, incluindo o comentário
   "ESPELHO de SIZE_SETS…" da linha 27, que deixou de ser verdade).
2. **Apague** `const OP_GRID_COLS = 7;` e o comentário da linha 14.
3. Corrija o comentário de `:22` — troque `por tamanho (0..6)` por
   `por tamanho (índice da coluna)`.
4. Corrija o comentário de `:164` — troque `qtds:[7 inteiros]` por
   `qtds:[um inteiro por tamanho do modelo]`.
5. Em `op_meta()` (`:70-81`), troque o `for` de coluna por um `foreach` sobre o que
   existir na linha da grade — vale para 7 ou 8 sem saber o modelo:

```php
  $daFicha = []; $temFicha = false;
  for ($r = 0; $r < 2; $r++) {
    // Plano 208: varre o que a grade TEM, em vez de um teto fixo de colunas — o
    // infantil passou a ter 8 e o adulto continua com 7.
    foreach ((array)($grade[$r] ?? []) as $c => $v) {
      if ($v === null || $v === '') continue;
      $n = (int)$v;
      if ($n <= 0) continue;
      $daFicha[$r][(int)$c] = $n; $temFicha = true;
    }
  }
```

6. Em `:149`, troque `OP_SIZE_SETS[$modelo]` por `tamanhos_do_modelo($modelo)`.
7. Em `:134`, troque a normalização inline por `modelo_da_ficha($payload)`.
8. Em `:233`, o teto passa a vir do **modelo da ficha**. O `$payload` já está
   decodificado em `:190`:

```php
    // Plano 208: o teto é do MODELO — 7 no adulto, 8 no infantil. A tela manda uma
    // célula por tamanho do modelo, e o celular com cache antigo do op.php manda 7
    // (que cabe nos dois). Travar num número fixo derrubaria um dos clientes, e esta
    // página é pública e sem versionamento de asset (ver o comentário acima).
    $maxC = tamanhos_colunas(modelo_da_ficha($payload));
    $nq   = is_array($qtds) ? count($qtds) : 0;
    if ($nq < 1 || $nq > $maxC) json_out(['ok' => false, 'message' => 'Quantidades inválidas.'], 422);
```

9. **No mesmo laço de validação** (`:236-243`), valide a CHAVE, que hoje ninguém
   olha. Sem isso, `{"7":2}` numa ficha adulto grava um tamanho que não existe:

```php
    $limpo = [];
    foreach ($qtds as $c => $v) {
      // Plano 208: a chave é o ÍNDICE do tamanho e nunca era validada — o antigo
      // count()===7 mascarava isso. Sem esta linha, um POST com {"7":2} grava
      // tamanho=7 numa ficha adulto, que api/ficha.php recusa: duas regras opostas.
      if (!is_numeric($c) || (int)$c < 0 || (int)$c >= $maxC) json_out(['ok' => false, 'message' => 'Tamanho inválido para esta ficha.'], 422);
      if ($v === '' || $v === null) { $limpo[(int)$c] = 0; continue; }
      …
```

**Verifique**:
- `php -l web/api/op.php` → `No syntax errors detected`
- `grep -c "OP_SIZE_SETS\|OP_GRID_COLS" web/api/op.php` → `0`
- `grep -cF 'tamanhos_colunas(modelo_da_ficha($payload))' web/api/op.php` → `1`
- `bash deploy/test-op-qr.sh` → sem `FALHOU`

### Passo 3: `web/api/producao.php` passa a usar a fonte única

1. Nada de `require_once` — vem do bootstrap (carregado em `:6`).
2. **Apague** `const PROD_SIZE_SETS = [...]` (`:21-24`).
3. Em `:92`, troque a normalização inline por `modelo_da_ficha($p)`.
4. Em `:97`, troque a leitura do rótulo:

```php
      $rot = tamanhos_do_modelo($modelo)[(int)$c] ?? ('#' . (int)$c);
```

O fallback `'#'.$c` **fica** — é a rede que mostra um índice órfão em vez de sumir
com a quantidade.

**Verifique**:
- `php -l web/api/producao.php` → `No syntax errors detected`
- `grep -c "PROD_SIZE_SETS" web/api/producao.php` → `0`
- `bash deploy/test-processos-colunas.sh` → sem `FALHOU`

### Passo 4: `web/api/ficha.php` — destravar o índice, SEM gravação parcial

Este é o passo que conserta o defeito silencioso. **Dois problemas de uma vez**: o
teto fixo, e o fato de a `ajustar` validar *enquanto grava* (ela não abre
transação — `beginTransaction` só existe no `action === 'save'`, `:167`/`:179`).

1. Nada de `require_once` — vem do bootstrap.
2. Em `:112`, use `modelo_da_ficha($payload)`.
3. **Antes** do `$ins = db()->prepare(...)` de `:303`, acrescente um laço de
   validação que não grava nada. Ele recebe o teto do modelo da ficha, cujo
   `$payload` já está decodificado em `:294`:

```php
  // Plano 208: valida TUDO antes de gravar QUALQUER coisa — a ajustar não abre
  // transação, então um json_out no meio do laço de INSERT deixaria metade aplicada
  // (o teto de 5000 já tinha esse defeito). Mesmo espírito do comentário
  // "valida ANTES de gravar qualquer coisa" em api/op.php.
  // O teto de índice vem do MODELO: infantil tem 8 tamanhos, adulto 7. Antes era um
  // literal de 7 colunas que DESCARTAVA o 8º devolvendo ok:true com `aplicados`
  // menor — erro invisível. Agora é 422. O -1 é o balde "Total (QR)".
  $maxC = tamanhos_colunas(modelo_da_ficha($payload));
  foreach ($ajustes as $c => $delta) {
    if (!is_numeric($c) || (int)$c < -1 || (int)$c >= $maxC) json_out(['ok' => false, 'message' => 'Tamanho inválido para esta ficha.'], 422);
    if (abs((int)$delta) > 5000)                             json_out(['ok' => false, 'message' => 'Ajuste fora do limite (máx. 5000 por tamanho).'], 422);
  }
```

4. No laço que **grava** (`:307`), remova as duas validações que subiram e deixe só
   o que é decisão de gravação:

```php
  foreach ($ajustes as $c => $delta) {
    $c = (int)$c; $delta = (int)$delta;
    if ($delta === 0) continue;
    $atual = $cur[$c] ?? 0;
    if ($delta < 0 && $atual + $delta < 0) $delta = -$atual;   // piso 0: nunca abaixo de zero
    if ($delta === 0) continue;
```

⚠️ Delta 0 continua sendo `continue` (pular) — é campo vazio no formulário, normal.
Só o índice e o limite viraram 422, e agora **antes** de qualquer INSERT.

**Verifique**:
- `php -l web/api/ficha.php` → `No syntax errors detected`
- `grep -cF 'if (!is_numeric($c) || (int)$c < -1 || (int)$c >= $maxC)' web/api/ficha.php` → `1`
- `grep -cF '|| $c > 6 ||' web/api/ficha.php` → `0` (o teto literal saiu)
- ⚠️ Use `grep -F` nesses dois: sem ele o `$` e os parênteses fazem o grep deste
  ambiente devolver `0` **em silêncio** para padrão que existe.

### Passo 5: Corrigir o comentário obsoleto em `web/inc/db.php` e no `.mjs`

- `web/inc/db.php:121`: troque `tamanho = 0..6 → índice da coluna` por
  `tamanho = índice da coluna (0..N-1, N = tamanhos do modelo; -1 = total sem tamanho)`.
- `deploy/test-op-por-tamanho.mjs:86`: o comentário cita `OP_GRID_COLS`, apagada no
  passo 2. Reescreva para dizer que o array enviado tem uma posição por tamanho do
  modelo. **Não** mexa na lógica do arquivo.

**Verifique**: `grep -c "0\.\.6" web/inc/db.php web/api/op.php` → `0` em ambos

### Passo 6: Escrever `deploy/test-tamanhos-16.sh`

⚠️ **Este teste bate em DOIS endpoints com autenticações diferentes.** Você precisa
dos dois harnesses; nenhum arquivo sozinho serve de modelo:

| o que você precisa | onde está o exemplo |
|---|---|
| subir `php -S` + config sintético + `db_migrate` | `deploy/test-processos-colunas.sh:28-52` |
| **token HMAC do QR** (obrigatório em `api/op.php`, 403 sem ele) | `deploy/test-op-qr.sh:45-46` — `tok() { php -r 'echo substr(hash_hmac("sha256", $argv[1], $argv[2]), 0, 20);' "$1" "$SECRET"; }`, com `OP_TOKEN_SECRET` vindo do config forjado |
| corpo completo de um POST `apontar` | `deploy/test-op-qr.sh:128-131` |
| sessão forjada **com csrf** em bash | `deploy/test-metas-config.sh:68-72` |
| POST autenticado em `api/ficha.php` (corpo + csrf) | `deploy/test-ficha-delete.php:114` |

⚠️ `deploy/test-processos-colunas.sh` forja sessão **sem** csrf, porque só faz GET.
Não copie a sessão de lá para um POST.

⚠️ Todo POST `apontar` exige `id`, `t` (token), `etapa` (que **existe na esteira
daquela ficha**), `encarregado` (2 a 60 caracteres — 422 sem ele) e `qtds`.

Casos:

| # | O que prova | Como |
|---|---|---|
| 1 | infantil devolve 8 rótulos terminando em 16 | `GET api/op.php?action=info` em ficha `"modelo":"infantil"` → `.op.tamanhos` tem 8 itens, último `"16"` |
| 2 | adulto continua com 7 | mesma chamada em ficha adulto → 7 itens |
| 3 | **ajuste no índice 7 GRAVA** (defeito principal) | `POST api/ficha.php {action:'ajustar', id:INF, etapa:'corte', ajustes:{"7":5}}` → `aplicados` = `1`; e `sqlite3 … "SELECT COALESCE(SUM(qtd),0) FROM producao_apontamentos WHERE ficha_id='INF' AND etapa='corte' AND tamanho=7"` → `5` |
| 4 | índice 7 em ficha ADULTO é recusado | mesmo POST em ficha adulto → HTTP `422`, `ok` = `false` |
| 5 | **a meta soma a coluna 7** | ficha infantil com `"grade":[[1,1,1,1,1,1,1,1]]` → `.op.meta.total` = `8` |
| 6 | o balde `-1` continua aceito | `ajustes:{"-1":3}` → `aplicados` = `1` |
| 7 | **QR infantil com 8 células é aceito** | `apontar` com `qtds:[0,0,0,0,0,0,0,2]` em ficha **infantil** → `ok` = `true`, e grava `tamanho=7` |
| 8 | QR com 7 células em ficha ADULTO é aceito | `qtds:[0,0,1,0,0,0,0]` em ficha **adulto** → `ok` = `true` |
| 8b | QR com 7 células em ficha INFANTIL (cache velho) é aceito | mesmo corpo em ficha **infantil** → `ok` = `true` |
| 9 | **8 células em ficha ADULTO é recusado** | `qtds` com 8 itens em ficha adulto → HTTP `422` |
| 10 | **índice fora da faixa é recusado mesmo com count baixo** | `apontar` com `qtds:{"7":2}` (um item) em ficha **adulto** → HTTP `422`. Sem a validação de chave do passo 2.9, isto passa e grava. |
| 11 | ajuste inválido não grava nada (sem gravação parcial) | `ajustes:{"0":5,"99":1}` em ficha infantil → HTTP `422`, **e** `SELECT COUNT(*) … WHERE tamanho=0` continua no valor de antes |

**Verifique**: `bash deploy/test-tamanhos-16.sh` → todos os casos `ok:`, nenhum `FALHOU`

**Prova de mutação (obrigatória)**. Não basta o teste ficar verde — ele tem que
FICAR VERMELHO com o código antigo. Rode as três e cole a saída no relatório:

| reverta temporariamente | tem que falhar |
|---|---|
| passo 4.3 → volte o teto literal de 7 colunas no laço | casos 3 e 11 |
| passo 2.8 → volte `count($qtds) !== 7` | caso 7 |
| passo 2.5 → volte o `for ($c = 0; $c < 7; $c++)` em `op_meta()` | caso 5 |
| passo 2.9 → remova a validação de chave | caso 10 |

Desfaça cada reversão antes da próxima. Um teste que passa verde nos dois estados
não está provando nada.

### Passo 7: Ligar o teste novo no CI

Em `.github/workflows/testes.yml`, no step **"Testes shell …"** (linha 95), depois
de `bash deploy/test-indice-geo.sh` (`:116`):

```yaml
          # Plano 208: o infantil tem 8 tamanhos (o 16 entrou em 2026-08-10); o QR
          # aceita a contagem do modelo, o índice é validado nas duas APIs, e o
          # ajuste manual no 8º tamanho grava em vez de sumir em silêncio.
          bash deploy/test-tamanhos-16.sh
```

⚠️ **Não** mexa no número `18` da linha 58 — ele conta `collector/test_*.py`.

**Verifique**:
- `grep -cF 'deploy/test-tamanhos-16.sh' .github/workflows/testes.yml` → `1`
- `grep -cF 'ne 18' .github/workflows/testes.yml` → `1` (intacto)

## Plano de teste

- **Novo**: `deploy/test-tamanhos-16.sh`, 12 casos (1-11 + 8b), com os dois harnesses
  de autenticação da tabela do passo 6.
- **Prova de mutação**: as 4 reversões do passo 6. É a única evidência de que os
  casos afirmam algo.
- **Regressão**: `deploy/test-op-qr.sh`, `deploy/test-processos-colunas.sh`,
  `deploy/test-etapas-da-ficha.sh`, `php deploy/test-ficha-delete.php`.
- `node deploy/test-op-por-tamanho.mjs` roda, mas **não prova nada do back-end**
  (ver o aviso na seção "Comandos").

## Critérios de conclusão

TODOS têm que valer. Os 12 primeiros são comandos; os 2 últimos são entregáveis do
seu relatório:

- [ ] `php -l` limpo em `web/inc/tamanhos.php`, `web/inc/bootstrap.php`, `web/api/op.php`, `web/api/producao.php`, `web/api/ficha.php`
- [ ] `php -r 'require "web/inc/tamanhos.php"; echo implode(",", tamanhos_do_modelo("infantil"));'` → `2,4,6,8,10,12,14,16`
- [ ] `grep -c "OP_SIZE_SETS\|OP_GRID_COLS" web/api/op.php` → `0`
- [ ] `grep -c "PROD_SIZE_SETS" web/api/producao.php` → `0`
- [ ] `grep -cF '|| $c > 6 ||' web/api/ficha.php` → `0`
- [ ] `grep -cF 'if (!is_numeric($c) || (int)$c < -1 || (int)$c >= $maxC)' web/api/ficha.php` → `1`
- [ ] `grep -cF 'tamanhos_colunas(modelo_da_ficha($payload))' web/api/op.php` → `1`
- [ ] `grep -c "0\.\.6" web/inc/db.php web/api/op.php` → `0` em ambos
- [ ] `bash deploy/test-tamanhos-16.sh` → sem `FALHOU`
- [ ] `bash deploy/test-op-qr.sh`, `bash deploy/test-processos-colunas.sh`, `bash deploy/test-etapas-da-ficha.sh` → sem `FALHOU`
- [ ] `php deploy/test-ficha-delete.php` → sem falha
- [ ] `grep -cF 'deploy/test-tamanhos-16.sh' .github/workflows/testes.yml` → `1` **e** `grep -cF 'ne 18' …` → `1`
- [ ] **Relatório**: a saída das 4 reversões da prova de mutação, cada uma mostrando o caso previsto FALHANDO
- [ ] **Relatório**: `git status` sem arquivo fora da lista "Em escopo", e a linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- Os trechos de "Estado atual" não baterem com o código vivo (o repo andou desde `5426527`).
- `sqlite3 … "SELECT DISTINCT typeof(tamanho) FROM producao_apontamentos;"` devolver
  `text` — a premissa "índice posicional" caiu e o plano inteiro precisa ser revisto.
- Você não conseguir fazer o teste autenticar em `api/op.php` (o token HMAC do passo 6).
  **Não** desligue `op_token_ok()` nem o CSRF no código de produção para o teste passar.
- Alguma reversão da prova de mutação **não** derrubar o caso previsto: o caso está
  medindo outra coisa, e você tem um teste que não pode falhar.
- Você concluir que precisa mexer em `web/op.php` para consertar as 8 células dentro
  do `sm:grid-cols-7`. Isso é resíduo conhecido e aceito deste plano (é o 209) —
  reporte se o operador achar inaceitável, não conserte aqui.
- Você concluir que `api/op.php` e `api/ficha.php` deveriam ter tetos de índice
  diferentes. Eles têm que ser o mesmo (`tamanhos_colunas` do modelo da ficha); se
  parecer que não, há um caso de uso que este plano não previu.
- Você precisar mexer em `web/app-ficha.js` — é o 209.

## Notas de manutenção

- **Para quem vier depois**: a lista de tamanhos agora tem um dono,
  `web/inc/tamanhos.php`. Sobra **uma** cópia fora dele, no JS
  (`web/app-ficha.js:52`), porque PHP e JS não compartilham arquivo neste repo — o
  plano 209 deixa um comentário cruzado nos dois lados.
- **Nunca insira tamanho no meio do array.** O índice é o que está gravado em
  `producao_apontamentos.tamanho`.
- **O que o revisor deve olhar com lupa**: (a) que nenhum `json_out` de validação
  ficou dentro do laço que dá `INSERT` em `api/ficha.php`; (b) que `api/op.php` e
  `api/ficha.php` usam **o mesmo** teto (o do modelo da ficha) — regras opostas nos
  dois lados foi o defeito que quase entrou; (c) que 7 células continuam aceitas em
  ficha infantil (é o celular com cache velho no chão de fábrica); (d) que o `-1`
  continua aceito.
- **Resíduo conhecido e aceito**: a tela do QR passa a desenhar 8 células dentro de
  um grid CSS de 7 (`web/op.php:215`). Funciona, quebra linha em tela larga, e é o
  primeiro passo do plano 209.
- **`deploy/test-op-por-tamanho.mjs` não testa o back-end.** Se alguém no futuro
  contar com ele como rede de segurança do PHP, vai se enganar.
