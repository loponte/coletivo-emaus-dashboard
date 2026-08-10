# Plano 208: O infantil ganha o tamanho 16 no back-end, e a lista de tamanhos passa a morar em UM arquivo só

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 5426527..HEAD -- web/api/op.php web/api/producao.php web/api/ficha.php web/inc/`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1
- **Esforço**: M
- **Risco**: MED (mexe na validação que grava quantidade de produção; um erro aqui
  descarta lançamento do chão de fábrica **em silêncio**, que é exatamente um dos
  defeitos que este plano conserta)
- **Depende de**: nenhum
- **Categoria**: feature
- **Planejado em**: commit `5426527`, 2026-08-10

## Por que isso importa

O operador precisa do tamanho **16** nas fichas infantis. Hoje o infantil vai só
até o 14, e a lista de 7 tamanhos está **copiada em 4 arquivos que não se
importam uns dos outros** — mudar num e esquecer o outro não dá erro, dá número
errado calado.

Há dois pontos que quebram assim que o infantil tiver 8 tamanhos:

1. **`web/api/ficha.php:312`** — `if ($c < -1 || $c > 6 ...) continue;` descarta o
   8º tamanho e a API responde `ok:true` com `aplicados` menor do que o admin
   mandou. Erro invisível: a peça some do relatório e ninguém é avisado.
2. **`web/api/op.php:233`** — `count($qtds) !== OP_GRID_COLS` (7). Desde o PR #51
   (2026-08-10) **este é o caminho principal do QR**, não mais o legado: a tela
   manda uma célula por tamanho. Numa ficha infantil de 8 tamanhos o encarregado
   levaria **422 no chão de fábrica** e não conseguiria apontar.

Depois deste plano: o 16 existe no back-end (OP, apontamento, relatórios), a
lista tem **um dono só** (`web/inc/tamanhos.php`), e um índice fora da faixa vira
erro visível em vez de sumiço.

Este plano é **só back-end**. A tela da ficha e a folha impressa são o plano 209.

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

### Os 3 pontos que travam o 8º tamanho

**1. `web/api/ficha.php:308-313`** — a trava silenciosa:

```php
  foreach ($ajustes as $c => $delta) {
    $c = (int)$c; $delta = (int)$delta;
    // -1 = balde "Total (QR)": desde 2026-07-21 o QR grava só o total, sem separar
    // por tamanho. Sem liberar -1 aqui, o admin ficaria SEM forma de corrigir o que
    // o QR lançou — e a API responderia ok:true com aplicados=0, sem avisar ninguém.
    if ($c < -1 || $c > 6 || $delta === 0) continue;
```

**2. `web/api/op.php:70-88`** — `op_meta()` soma a grade com um `for` de contagem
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

**3. `web/api/op.php:229-233`** — o caminho por tamanho exige exatamente 7 itens:

```php
    // ---- forma POR TAMANHO: qtds:[7], uma coluna por tamanho da grade.
    //      Voltou a ser a forma usada pela página do QR (2026-08-10): o encarregado
    //      lança quantas peças de CADA tamanho passaram pelo setor. Também é o que
    //      um celular com a versão antiga em cache manda — os dois casos caem aqui.
    if (!is_array($qtds) || count($qtds) !== OP_GRID_COLS) json_out(['ok' => false, 'message' => 'Quantidades inválidas.'], 422);
```

⚠️ **Leia o comentário acima com atenção — ele descreve DOIS clientes**: a tela
atual (`web/op.php:203`, `TAMANHOS.map(...)`, manda **tantas células quantos
tamanhos o modelo tiver**) e o celular com **cache antigo**, que manda **7**.
Depois do plano 209 a tela infantil vai mandar **8**. Trocar o `!== 7` por `!== 8`
derruba o adulto e o cache velho. O plano aceita uma **faixa**.

### Normalização do modelo, copiada em 3 lugares

- `web/api/op.php:134` — `$modelo = ($payload['modelo'] ?? 'adulto') === 'infantil' ? 'infantil' : 'adulto';`
- `web/api/producao.php:92` — `$modelo = (($p['modelo'] ?? 'adulto') === 'infantil') ? 'infantil' : 'adulto';`
- `web/api/ficha.php:112` — `'modelo' => (($payload['modelo'] ?? 'adulto') === 'infantil' ? 'infantil' : 'adulto')`

### Como o tamanho é gravado (leia antes de mexer — é o que torna isso seguro)

`producao_apontamentos.tamanho` é **INTEIRO POSICIONAL**, não rótulo
(`web/inc/db.php:126-138`; o comentário em `:121` diz `tamanho = 0..6 → índice da
coluna`). O rótulo é resolvido em runtime por `SIZE_SETS[modelo][índice]`.

Por isso **acrescentar o 16 no FIM do array é retrocompatível**: os índices 0..6
continuam significando 2,4,6,8,10,12,14. **Inserir no meio remapearia todo o
histórico gravado** — não faça isso.

O sentinela `-1` (`OP_TAM_TOTAL`) é o balde "total sem tamanho" gravado entre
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

/** true quando a ficha é da marca Walk. Payload sem `brand` = Emaús (o padrão
    histórico: app-ficha.js:103 inicializa STATE.brand = 'emaus'). */
function ficha_e_walk(array $payload): bool {
  return ($payload['brand'] ?? 'emaus') === 'walk';
}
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

Ou seja: o arquivo novo entra com **UMA linha no bootstrap**, e passa a existir em
todas as APIs. **Não** ponha `require_once` em `api/op.php`, `api/producao.php` nem
`api/ficha.php` — seria duplicado.

## Comandos que você vai precisar

| Objetivo | Comando | Esperado em caso de sucesso |
|---|---|---|
| Sintaxe PHP | `php -l web/api/op.php && php -l web/api/producao.php && php -l web/api/ficha.php && php -l web/inc/tamanhos.php` | `No syntax errors detected` em cada |
| QR por tamanho (regressão) | `bash deploy/test-op-qr.sh` | sem a palavra `FALHOU` na saída |
| Integração do QR (regressão) | `node deploy/test-op-por-tamanho.mjs` | sem `FALHOU` |
| Kanban (regressão) | `bash deploy/test-processos-colunas.sh` | sem `FALHOU` |
| Etapas (regressão) | `bash deploy/test-etapas-da-ficha.sh` | sem `FALHOU` |
| Teste NOVO deste plano | `bash deploy/test-tamanhos-16.sh` | sem `FALHOU` |

Não existe build, nem npm, nem lint neste repositório. `php`, `node` e `sqlite3`
já estão no PATH da máquina de desenvolvimento.

## Escopo

**Em escopo** (os únicos arquivos que você deve modificar):
- `web/inc/tamanhos.php` (**criar**)
- `web/inc/bootstrap.php` (só para acrescentar UMA linha de `require_once`)
- `web/api/op.php`
- `web/api/producao.php`
- `web/api/ficha.php`
- `deploy/test-tamanhos-16.sh` (**criar**)
- `.github/workflows/testes.yml` (só para acrescentar a chamada do teste novo)
- `plans/README.md` (linha de status)

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `web/app-ficha.js` — o `SIZE_SETS` do JS e a geometria `GRID` são o **plano 209**.
  Mexer aqui deixa a tela desalinhada com a folha impressa antes da placa nova existir.
- `web/ficha.php`, `web/ficha-preview.html`, `web/op.php` — idem, plano 209.
- `web/assets/*.png` — a arte é o plano 209.
- A função `presumido()` de `web/op.php` e tudo que envolve "concluiu sem lançar" —
  é o **plano 210**.
- `collector/` inteiro — o CI trava a contagem em exatamente 18 arquivos
  `collector/test_*.py` (`.github/workflows/testes.yml:58`); criar teste Python ali
  deixa o job vermelho.
- O sentinela `-1` (`OP_TAM_TOTAL`) — não mexa na semântica dele em lugar nenhum.

## Git

- Branch: `advisor/208-tamanho-16-backend`
- Um commit por passo, ou por unidade lógica. Estilo (veja `git log --oneline -15`):
  minúsculas com prefixo do tipo, ex.:
  `fix(ficha): ajuste manual para de descartar o 8º tamanho em silêncio`
- **Não** faça push nem abra PR a menos que o operador tenha pedido.
- `plans/` é **gitignored** (`.gitignore:107`) mas versionado à força — para
  commitar a atualização do índice: `git add -f plans/README.md`.

## Passos

### Passo 1: Criar `web/inc/tamanhos.php`

```php
<?php
/* inc/tamanhos.php — Plano 208: quais tamanhos uma ficha tem, e com que rótulo.
   Antes desta data a lista estava COPIADA em 4 arquivos que não se importavam uns
   dos outros (api/op.php, api/producao.php, op.php e app-ficha.js) — o comentário
   "ESPELHO de SIZE_SETS. Mudou lá, muda aqui" em api/op.php dizia isso em voz alta.
   Mesmo movimento que o plano 199 fez com as etapas.

   O infantil ganhou o 16 em 2026-08-10 (pedido do operador) e passou a ter 8
   tamanhos contra 7 do adulto — por isso "quantas colunas" deixou de ser constante.

   ⚠️ O tamanho é gravado em producao_apontamentos.tamanho como ÍNDICE POSICIONAL
   (0..N-1), não como rótulo. Acrescentar no FIM é retrocompatível; INSERIR NO MEIO
   remapearia todo o histórico já gravado. O sentinela -1 é o balde "total sem
   tamanho" usado entre 2026-07-21 e 2026-08-10 (api/op.php OP_TAM_TOTAL). */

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

Depois, registre o arquivo **uma vez só**, em `web/inc/bootstrap.php`, logo abaixo
da linha do `etapas.php` (`:46`):

```php
require_once __DIR__ . '/etapas.php';
require_once __DIR__ . '/tamanhos.php';
```

**Verifique**:
- `php -l web/inc/tamanhos.php` → `No syntax errors detected`
- `grep -cF "require_once __DIR__ . '/tamanhos.php';" web/inc/bootstrap.php` → `1`
- `php -r 'require "web/inc/tamanhos.php"; echo implode(",", tamanhos_do_modelo("infantil")), "|", tamanhos_colunas("infantil"), "|", tamanhos_colunas("adulto"), "|", tamanhos_max_colunas(), PHP_EOL;'`
  → exatamente `2,4,6,8,10,12,14,16|8|7|8`

### Passo 2: `web/api/op.php` passa a usar a fonte única

1. **Não** acrescente `require_once` aqui — o passo 1 já registrou o arquivo no
   `bootstrap.php`, que este arquivo carrega em `:6`.
2. **Apague** `const OP_SIZE_SETS = [...]` (`:27-31`, incluindo o comentário
   "ESPELHO de SIZE_SETS…" da linha 27, que deixou de ser verdade).
3. **Apague** `const OP_GRID_COLS = 7;` e o comentário da linha 14.
4. Em `op_meta()` (`:70-88`), troque o `for` de coluna por um `foreach` sobre o
   que existir na linha da grade — vale para 7 ou 8 sem saber o modelo:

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

5. Em `:149`, troque `OP_SIZE_SETS[$modelo]` por `tamanhos_do_modelo($modelo)`.
6. Em `:134`, troque a normalização inline por `modelo_da_ficha($payload)`.
7. Em `:233`, aceite uma **faixa** de tamanhos em vez de um número exato:

```php
    // Plano 208: a tela manda uma célula por tamanho do MODELO — 7 no adulto, 8 no
    // infantil. E o celular com cache antigo do op.php continua mandando 7. Travar
    // num número só derruba um dos dois, e esta página é pública e sem versionamento
    // de asset (ver o comentário acima). Aceita a faixa; o índice de cada item já é
    // validado no laço abaixo.
    $nq = is_array($qtds) ? count($qtds) : 0;
    if ($nq < 1 || $nq > tamanhos_max_colunas()) json_out(['ok' => false, 'message' => 'Quantidades inválidas.'], 422);
```

**Verifique**:
- `php -l web/api/op.php` → `No syntax errors detected`
- `grep -c "OP_SIZE_SETS\|OP_GRID_COLS" web/api/op.php` → `0`
- `bash deploy/test-op-qr.sh` → sem `FALHOU`
- `node deploy/test-op-por-tamanho.mjs` → sem `FALHOU`

### Passo 3: `web/api/producao.php` passa a usar a fonte única

1. Nada de `require_once` aqui também — vem do `bootstrap.php` (carregado em `:6`).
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

### Passo 4: `web/api/ficha.php` — destravar o índice 7, validando pelo modelo da ficha

Este é o passo que conserta o defeito silencioso.

1. Nada de `require_once` aqui também — vem do `bootstrap.php`.
2. Em `:112`, use `modelo_da_ficha($payload)`.
3. Na action `ajustar`, o `$payload` da ficha **já está decodificado** logo acima
   (`:296`, na validação da etapa). Antes do `foreach ($ajustes …)`, calcule o teto:

```php
  // Plano 208: o teto de índice vem do MODELO da ficha — infantil tem 8 tamanhos
  // (0..7), adulto tem 7 (0..6). Antes era o literal `$c > 6`, que descartava o
  // 8º tamanho devolvendo ok:true com `aplicados` menor: erro invisível.
  $maxC = tamanhos_colunas(modelo_da_ficha($payload));
```

4. Troque a condição de `:312`. Índice fora da faixa deixa de ser ignorado e passa
   a ser **erro explícito** — em silêncio foi o defeito:

```php
  foreach ($ajustes as $c => $delta) {
    $c = (int)$c; $delta = (int)$delta;
    // -1 = balde "Total (QR)": desde 2026-07-21 o QR grava só o total, sem separar
    // por tamanho. Sem liberar -1 aqui, o admin ficaria SEM forma de corrigir o que
    // o QR lançou — e a API responderia ok:true com aplicados=0, sem avisar ninguém.
    if ($c < -1 || $c >= $maxC) json_out(['ok' => false, 'message' => 'Tamanho inválido para esta ficha.'], 422);
    if ($delta === 0) continue;
```

⚠️ Note que `$delta === 0` continua sendo `continue` (pular) e só o índice virou
422. Delta 0 é campo vazio no formulário — normal. Índice fora da faixa é bug de
cliente — tem que aparecer.

**Verifique**:
- `php -l web/api/ficha.php` → `No syntax errors detected`
- `grep -cF '$c > 6' web/api/ficha.php` → `0`
  (use `grep -F`: o `$` quebra o grep deste ambiente sem ele — ele devolve `0` em
  silêncio para padrão que existe)

### Passo 5: Escrever `deploy/test-tamanhos-16.sh`

Modele **estruturalmente** em `deploy/test-processos-colunas.sh` (mesma forja de
sessão, mesmo `php -S`, mesmo truque de disparar o `db_migrate` por um POST no
webhook com token errado, mesma função `check()`). Leia esse arquivo inteiro antes
de escrever.

O teste tem que **provar por mutação** — não basta rodar verde. Casos:

| # | O que prova | Como |
|---|---|---|
| 1 | infantil devolve 8 rótulos terminando em 16 | `GET api/op.php?action=info` numa ficha `"modelo":"infantil"` → `.op.tamanhos` tem 8 itens e o último é `"16"` |
| 2 | adulto continua com 7 | mesma chamada numa ficha adulto → 7 itens |
| 3 | **ajuste no índice 7 GRAVA** (defeito principal) | `POST api/ficha.php {action:'ajustar', etapa:'corte', ajustes:{"7":5}}` em ficha infantil → `aplicados` = `1`; e `sqlite3 … "SELECT qtd FROM producao_apontamentos WHERE tamanho=7"` → `5` |
| 4 | índice 7 em ficha ADULTO é recusado com mensagem | mesmo POST em ficha adulto → HTTP `422`, `ok` = `false` |
| 5 | a meta soma a coluna 7 | ficha infantil com `"grade":[[1,1,1,1,1,1,1,1]]` → `.op.meta.total` = `8` |
| 6 | o balde `-1` continua aceito | `ajustes:{"-1":3}` → `aplicados` = `1` |
| 7 | **o QR infantil com 8 células é aceito** | `POST api/op.php {action:'apontar', qtds:[0,0,0,0,0,0,0,2], linha:0}` em ficha infantil → `ok` = `true` e grava em `tamanho=7` |
| 8 | o QR legado com 7 células NÃO leva 422 | `qtds:[0,0,1,0,0,0,0]` → `ok` = `true` |
| 9 | mais colunas que o teto é recusado | `qtds` com 9 itens → HTTP `422` |

A action `ajustar` exige sessão `admin`/`analitico` (`web/api/ficha.php:281`) e
**CSRF** (`:120`). O `test-processos-colunas.sh` mostra como forjar a sessão; para
o CSRF, veja como os testes existentes que fazem POST em `api/ficha.php` resolvem
(`grep -rln "csrf" deploy/test-*`) e siga o mesmo caminho. **Se não houver
precedente nenhum, PARE e reporte** — não desligue o CSRF no código de produção
para o teste passar.

**Verifique**: `bash deploy/test-tamanhos-16.sh` → todos os 9 casos `ok:`, nenhum `FALHOU`

**Prova de mutação (obrigatória — cole a saída no seu relatório)**: reverta
temporariamente o passo 4 (volte para `$c > 6`), rode o teste e confirme que o
**caso 3 FALHA**. Depois reverta o passo 2.7 (volte para `!== 7`) e confirme que o
**caso 7 FALHA**. Desfaça as duas reversões. Um teste que passa verde nos dois
estados não está provando nada.

### Passo 6: Ligar o teste novo no CI

Em `.github/workflows/testes.yml`, no step **"Testes shell …"** (linha 95), depois
de `bash deploy/test-indice-geo.sh`:

```yaml
          # Plano 208: o infantil tem 8 tamanhos (o 16 entrou em 2026-08-10); o QR
          # aceita 7 ou 8 células e o ajuste manual no índice 7 grava de verdade em
          # vez de ser descartado em silêncio.
          bash deploy/test-tamanhos-16.sh
```

⚠️ **Não** mexa no número `18` da linha 58 — ele conta `collector/test_*.py`, e este
teste é shell em `deploy/`.

**Verifique**:
- `grep -cF 'deploy/test-tamanhos-16.sh' .github/workflows/testes.yml` → `1`
- `grep -cF 'ne 18' .github/workflows/testes.yml` → `1` (continua intacto)

## Plano de teste

- **Novo**: `deploy/test-tamanhos-16.sh`, 9 casos da tabela do passo 5. Padrão
  estrutural: `deploy/test-processos-colunas.sh`.
- **Regressão** (todos continuam passando): `deploy/test-op-qr.sh`,
  `node deploy/test-op-por-tamanho.mjs`, `deploy/test-processos-colunas.sh`,
  `deploy/test-etapas-da-ficha.sh`, `php deploy/test-ficha-delete.php`.
- **Prova de mutação** do passo 5 — a única evidência de que os casos 3 e 7 afirmam algo.

## Critérios de conclusão

Machine-checkable. TODOS têm que valer:

- [ ] `php -l` limpo nos 4 arquivos PHP tocados
- [ ] `php -r 'require "web/inc/tamanhos.php"; echo implode(",", tamanhos_do_modelo("infantil"));'` → `2,4,6,8,10,12,14,16`
- [ ] `grep -c "OP_SIZE_SETS\|OP_GRID_COLS" web/api/op.php` → `0`
- [ ] `grep -c "PROD_SIZE_SETS" web/api/producao.php` → `0`
- [ ] `grep -cF '$c > 6' web/api/ficha.php` → `0`
- [ ] `bash deploy/test-tamanhos-16.sh` → sem `FALHOU`
- [ ] `bash deploy/test-op-qr.sh`, `node deploy/test-op-por-tamanho.mjs`, `bash deploy/test-processos-colunas.sh`, `bash deploy/test-etapas-da-ficha.sh` → sem `FALHOU`
- [ ] `php deploy/test-ficha-delete.php` → sem falha
- [ ] A prova de mutação está no relatório, mostrando os casos 3 e 7 falhando com o código antigo
- [ ] `git status` não mostra arquivo fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- Os trechos de "Estado atual" não baterem com o código vivo (o repo andou desde `5426527`).
- Você concluir que precisa mexer em `web/app-ficha.js`, `web/ficha.php` ou
  `web/op.php` para algum passo funcionar. Eles são o plano 209 **de propósito** —
  o back-end tem que aceitar 8 tamanhos **antes** da tela produzir 8.
- Não existir precedente de teste que faça POST autenticado com CSRF em
  `api/ficha.php`. **Não** desligue o CSRF no código de produção para o teste passar.
- Você descobrir que `producao_apontamentos.tamanho` guarda **rótulo** (texto) em
  vez de índice inteiro em algum registro real — é a premissa central deste plano.
- Um teste de regressão que passava começar a falhar e você não conseguir ligar a
  falha a uma linha que escreveu.

## Notas de manutenção

- **Para quem vier depois**: a lista de tamanhos agora tem um dono,
  `web/inc/tamanhos.php`. Sobra **uma** cópia fora dele, no JS
  (`web/app-ficha.js:52`), porque PHP e JS não compartilham arquivo neste repo — o
  plano 209 deixa um comentário cruzado nos dois lados. Um terceiro modelo (ex.:
  "bebê") muda `TAMANHOS_POR_MODELO` e o `SIZE_SETS` do JS, e mais nada.
- **Nunca insira tamanho no meio do array.** O índice é o que está gravado em
  `producao_apontamentos.tamanho`; inserir no meio reescreve o significado de todo
  o histórico lançado.
- **O que o revisor deve olhar com lupa**: (a) que `web/api/op.php:233` continua
  aceitando **7** — é o celular com cache velho do chão de fábrica, e agora também
  toda ficha adulto; (b) que o `-1` continua aceito nos três pontos; (c) que a
  troca de `continue` por 422 em `api/ficha.php` não transformou "campo vazio" em
  erro (só o índice virou 422; `$delta === 0` continua pulando).
- **Adiado de propósito**: `web/op.php:486` ainda tem o fallback hardcoded de 7
  tamanhos adultos, e `web/op.php:215` tem um `sm:grid-cols-7` no CSS. Os dois são
  do plano 209.
