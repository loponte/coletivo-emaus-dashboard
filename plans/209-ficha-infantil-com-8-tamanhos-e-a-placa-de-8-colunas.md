# Plano 209: A ficha infantil passa a ter 8 tamanhos na tela e no papel (o 16 depois do 14)

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 5426527..HEAD -- web/app-ficha.js web/ficha.php web/painel.php web/op.php web/assets/`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1
- **Esforço**: L
- **Risco**: MED-ALTO (mexe na geometria da ficha IMPRESSA, que é o papel que o chão
  de fábrica usa para cortar. Erro aqui = número fora da célula, ou total impresso
  que não bate com a soma desenhada)
- **Depende de**: `plans/208-tamanho-16-uma-fonte-so-e-o-indice-7-destravado.md` — **obrigatório**.
- **Categoria**: feature
- **Planejado em**: commit `5426527`, 2026-08-10

⚠️ **O 208 NÃO está aplicado no repositório onde este plano foi escrito.** Confirme
antes de começar: `grep -c "OP_GRID_COLS" web/api/op.php` tem que devolver **`0`**.
Se devolver `3` (linhas 15, 75 e 233), o 208 não entrou e você **para aqui** — sem
ele, a tela infantil manda 8 células e `api/op.php` responde **422** no chão de
fábrica.

## Por que isso importa

O operador pediu o tamanho **16** nas fichas infantis. O plano 208 fez o servidor
aceitar 8 tamanhos; este plano faz **a tela e o papel** produzirem 8.

O papel é a parte difícil e é por isso que este plano existe separado. A ficha
impressa **não é HTML desenhado**: é uma imagem de fundo
(`web/assets/ficha_walk_2026v3_plate.png`, 2480×3508) com a grade **já desenhada
em tinta**, e o JavaScript só posiciona números por cima em coordenadas absolutas
de pixel. A grade da arte tem **7 colunas**, e logo à direita dela já começam os
rótulos "total:" — não há espaço livre para uma 8ª coluna.

**Decisão do operador (2026-08-10)**: gerar uma **segunda placa** só para o
infantil, com 8 colunas no **mesmo espaço** (colunas ~12% mais estreitas), e o
código escolhe a placa pelo modelo. O adulto continua com a placa de 7, intocada.

Sem isso, o infantil no papel iria só até o 14 e o chão de fábrica — que corta
olhando o papel — não veria o 16.

## Estado atual

### A geometria da folha impressa

`web/app-ficha.js:10` e `:49-55`:

```js
const CANVAS = { w: 2480, h: 3508 };   // v3 (mesmo tamanho da v2)
```

```js
// ---- grade: box 917,2294 · 990×356 · 7 colunas · 3 linhas (linha 0 = tamanhos, linhas 1-2 = quantidades) ----
const GRID = { x0:917, y0:2294, cw:990/7, rh:356/3, cols:7, rows:2 };

// ---- conjuntos de tamanho (adulto padrão / infantil) ----
const SIZE_SETS = {
  adulto:   ['PP','P','M','G','GG','XG','XG2'],
  infantil: ['2','4','6','8','10','12','14'],
};
```

🔴 **A ORDEM DESSAS DUAS DECLARAÇÕES É UMA ARMADILHA.** `GRID` está na linha **49**,
`SIZE_SETS` na **52**. Qualquer `const` de topo colocado junto do `GRID` que leia
`SIZE_SETS` estoura `ReferenceError: Cannot access 'SIZE_SETS' before initialization`
no **load** — e derruba `ficha.php` **e** `painel.php` (`web/painel.php:148` também
carrega `app-ficha.js`). `node --check` passa nesse erro. O passo 3 diz onde pôr cada
coisa; siga a ordem à risca.

**Medidas confirmadas na própria imagem** (varredura de pixel, feita e conferida
duas vezes de forma independente durante o planejamento):

| o quê | valor medido na arte | bate com o código? |
|---|---|---|
| borda esquerda da caixa | x = **917** | sim, `GRID.x0` |
| borda direita da caixa | x = **1906** (917 + 990 − 1) | sim, `GRID.w` = 990 |
| borda superior | y = **2294** | sim, `GRID.y0` |
| borda inferior | y = **2649** (2294 + 356 − 1) | sim, altura 356 |
| espessura das verticais | **7 px** (medidas: 6 a 8) | — |
| passo entre verticais | **≈141,4 px** = 990/7 | sim, `GRID.cw` |
| horizontais (y, espessura) | **2294/9**, **2414/5**, **2522/5**, **2641/9** | bordas grossas, divisores finos |

⚠️ As horizontais **não** são igualmente espaçadas (120, 108, 127 px), enquanto o
código usa `rh = 356/3 = 118,67` uniforme. Essa divergência **já existe hoje**, está
dentro de ~5 px e nunca incomodou — **não tente consertar neste plano**. A placa
nova mantém as horizontais exatamente onde estão.

### Onde a placa é referenciada (3 lugares, todos com o mesmo arquivo fixo)

```
web/ficha.php:269   <img class="plate" src="assets/ficha_walk_2026v3_plate.png" …/>   ← editor  (contêiner #sheet, :268)
web/ficha.php:328   <img class="plate" src="assets/ficha_walk_2026v3_plate.png" …/>   ← preview (contêiner #pk-sheet, :327)
web/painel.php:140  <img class="plate" src="assets/ficha_walk_2026v3_plate.png" …/>   ← preview da página Processos
```

⚠️ **Confirme o id do contêiner em `web/painel.php`** antes de escrever seletor —
`grep -n 'id="pk-sheet"\|class="plate"' web/painel.php`. Se lá o id for outro, um
seletor baseado em `#pk-sheet` não acha a imagem e o peek de ficha infantil desenha
8 números sobre a placa de 7.

### Os pontos que assumem 7 colunas

**`web/app-ficha.js`** — `GRID.cols` aparece **5 vezes** e `GRID.cw` **2 vezes**
(confira com `grep -cF 'GRID.cols' web/app-ficha.js` → `5` e
`grep -cF 'GRID.cw' web/app-ficha.js` → `2`):

- `:224` e `:234` — os dois laços de `buildOverlay()` (a função começa em `:203`)
- `:227` e `:237` — **as duas linhas que usam `GRID.cw`**, e são o ponto mais fácil
  de esquecer:
  ```js
  setBox(d, { l: GRID.x0 + c*GRID.cw, t: GRID.y0, w: GRID.cw, h: GRID.rh });
  setBox(d, { l: GRID.x0 + c*GRID.cw, t: GRID.y0 + (r+1)*GRID.rh, w: GRID.cw, h: GRID.rh });
  ```
  Se `cw` sair do `GRID` e essas linhas ficarem, `GRID.cw` vira `undefined`,
  `GRID.x0 + c*undefined` vira `NaN`, o CSS recebe `left:NaN%`, o browser **descarta
  a regra em silêncio** e as células perdem posição. Console limpo, `node --check` verde.
- `:372` — `recalcTotals()` (a função é `:369-381`)
- `:386` — `buildGradeForm()` (a função é `:383-396`)
- `:891` — o laço de `paintSheet()` (a função é `:864`, assinatura **`paintSheet(pfx, d)`**)
- `:103` e `:1037` — `STATE.grade` literal com 7 `null` por linha:
  ```js
  grade:[[null,null,null,null,null,null,null],[null,null,null,null,null,null,null]],
  ```

`applyModelo()` (`:349-356`) hoje só troca TEXTO:

```js
function applyModelo(modelo) {
  STATE.modelo = modelo;
  const sizes = SIZE_SETS[modelo] || SIZE_SETS.adulto;
  sizes.forEach((s, c) => { const el = $('ovsize-' + c); if (el) el.textContent = s; });
  document.querySelectorAll('#grade-form thead th.size-th').forEach((th, c) => { th.textContent = sizes[c] || ''; });
  document.querySelectorAll('[data-modelo]').forEach((b) =>
    b.classList.toggle('active', b.dataset.modelo === modelo));
}
```

Três buracos nessa função, todos que este plano precisa fechar:
1. a linha do `th` itera sobre os `<th>` **que existem** (7), não sobre `sizes` — com
   8 tamanhos o 8º rótulo é **descartado em silêncio**;
2. ela **não** chama `recalcTotals()`. Hoje isso passa porque só `applyPayload`
   (`:172`) e `loadFicha` (`:556`) chamam `recalcTotals()` logo depois. **Na troca
   manual de modelo, não.** Com colunas variáveis isso vira defeito real: preencher
   as 8 células no infantil e clicar em Adulto deixa `total1`/`total2` com a soma dos
   **8** enquanto a folha desenha **7** — e é isso que sai na impressão;
3. ela não limpa a coluna que some. Esconder o `<td>` não zera `STATE.grade[r][7]`,
   então uma ficha marcada **adulto** pode ser salva com 8 quantidades.

**`web/ficha.php:217`** — exatamente **7** `<th class="size-th">` literais.

**`web/op.php`** (a tela do QR — já deriva quase tudo de `TAMANHOS`, que vem do
servidor; sobram três pontos):

- `:215` — grade CSS de 7 colunas fixa: `<div class="grid grid-cols-4 sm:grid-cols-7 gap-2">${celulas}</div>`
- `:486` — fallback com 7 rótulos de adulto
- `:127` — comentário `// rótulos das 7 colunas (adulto ou infantil)`
- `:196` — comentário `// mostra número (2…14). …`

### Ferramentas e helpers do repo (use, não reinvente)

- `php -r 'echo function_exists("imagecreatefrompng") ? "ok" : "nao";'` → **ok**.
  PHP-GD disponível. **Não** há ImageMagick, `convert` nem `magick` nesta máquina.
- O helper de DOM do repo é `web/app-shared.js:32` — `const $ = (id) => document.getElementById(id);`
  e `app-ficha.js` o usa em todo lugar. **Não** escreva outro.

## Comandos que você vai precisar

**Rode tudo a partir da raiz do worktree** (o diretório que contém `web/`, `deploy/`
e `plans/`).

| Objetivo | Comando | Esperado em caso de sucesso |
|---|---|---|
| Pré-requisito 208 | `grep -c "OP_GRID_COLS" web/api/op.php` | **`0`** (se der `3`, STOP) |
| Sintaxe PHP | `php -l web/ficha.php && php -l web/painel.php && php -l web/op.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-ficha.js` | exit 0, sem saída |
| **Load real do JS** | `node -e "require('fs').readFileSync('web/app-ficha.js','utf8')" ` — ver passo 3 para o teste de verdade | — |
| Gerar a placa | `php deploy/gerar-placa-infantil.php` | imprime o caminho gerado |
| QR (regressão) | `bash deploy/test-op-qr.sh` | sem `FALHOU` |
| Tamanhos back-end (do 208) | `bash deploy/test-tamanhos-16.sh` | sem `FALHOU` |

⚠️ **`node --check` só valida SINTAXE.** Ele passa num `ReferenceError` de ordem de
declaração — que é exatamente o erro mais provável neste plano. O passo 3 traz um
comando que **executa** o arquivo, e o passo 8 exige navegador.

Isto foi **provado por mutação durante o planejamento**: com `GRID_MAXCOLS`
declarado antes de `SIZE_SETS`, `node --check` sai `0` sem reclamar, e o comando de
LOAD do passo 3 falha com `Cannot access 'SIZE_SETS' before initialization`. Os dois
comandos foram rodados contra o `app-ficha.js` atual (LOAD OK) e contra o mutante
(erro). Confie no LOAD, não no `--check`.

⚠️ `deploy/test-tamanhos-16.sh` é criado pelo **plano 208**. Se ele não existir, o
208 não foi aplicado → STOP.

## Escopo

**Em escopo** (os únicos arquivos que você deve modificar/criar):
- `web/app-ficha.js`
- `web/ficha.php`
- `web/painel.php` (só se o `grep` do id do contêiner mostrar que é necessário)
- `web/op.php` (só o `sm:grid-cols-7` de `:215`, o fallback de `:486` e os comentários de `:127` e `:196`)
- `deploy/gerar-placa-infantil.php` (**criar** — o gerador da placa)
- `web/assets/ficha_walk_2026v3_plate_infantil.png` (**criar** — saída do gerador)
- `plans/README.md` (linha de status)

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `web/assets/ficha_walk_2026v3_plate.png` — a placa do **adulto**. Ela fica
  **byte-idêntica**; é critério de conclusão.
- `web/ficha-preview.html` — **arquivo órfão**: `grep -rn "ficha-preview" web/` não
  devolve nada. Tem uma cópia da linha de `<th>`, mas mexer nele é trabalho morto.
- `web/api/*.php` e `web/inc/*` — é o plano 208.
- A função `presumido()` (`web/op.php:255`) e tudo que envolve "concluiu sem lançar"
  — é o **plano 210**.
- Os `.psd`/`.pdf` em `web/assets/` — arte v2, histórica.

## Git

- Branch: `advisor/209-ficha-infantil-8-tamanhos`, a partir do branch onde o **208**
  está aplicado (não do `main` puro).
  ⚠️ Se você recebeu este repositório dentro de um worktree de planejamento
  (`.claude/worktrees/…`), **não trabalhe nele** — ele existe só para `plans/`.
- Estilo: `feat(ficha): infantil ganha o tamanho 16 na tela e na folha impressa`
- **Não** faça push nem abra PR a menos que o operador tenha pedido.
- `plans/` é gitignored mas versionado à força: `git add -f plans/README.md`.
- ⚠️ O PNG novo é binário: confirme que entrou no commit (`git show --stat` lista o `.png`).

## Passos

### Passo 1: Criar o gerador da placa infantil

Crie `deploy/gerar-placa-infantil.php`. **Este script já foi validado durante o
planejamento** — as constantes saíram de varredura de pixel da placa real, a imagem
foi gerada e conferida a olho, e as medidas foram reconferidas por uma segunda
varredura independente. Use-as como estão:

```php
<?php
/* deploy/gerar-placa-infantil.php — Plano 209.
   Gera a placa da ficha INFANTIL (8 colunas) a partir da placa de 7 colunas,
   redesenhando SÓ a caixa da grade, no mesmo espaço.

   Por que gerar em vez de editar a arte: a v3 só existe achatada em PNG (não há
   .psd dela no repo — só os da v2), e a caixa da grade é retângulo preto puro.
   Redesenhar por script mantém a arte reproduzível se um dia sair uma v4.

   As constantes vieram de varredura de pixel da placa v3 e batem ao pixel com o
   GRID de app-ficha.js. NÃO as "arredonde": as horizontais da arte não são
   igualmente espaçadas, e é assim que elas têm que continuar. */

declare(strict_types=1);

$SRC = __DIR__ . '/../web/assets/ficha_walk_2026v3_plate.png';
$OUT = __DIR__ . '/../web/assets/ficha_walk_2026v3_plate_infantil.png';

const X0 = 917, X1 = 1906, Y0 = 2294, Y1 = 2649;   // caixa da grade, medida na arte
const VW = 7;                                       // espessura das verticais
const COLS = 8;                                     // infantil: 2..16
const HLINES = [[2294, 9], [2414, 5], [2522, 5], [2641, 9]];  // [y, espessura]

$im = imagecreatefrompng($SRC);
if (!$im) { fwrite(STDERR, "não consegui abrir $SRC\n"); exit(1); }
$branco = imagecolorallocate($im, 255, 255, 255);
$preto  = imagecolorallocate($im, 0, 0, 0);

// 1) apaga a caixa inteira
imagefilledrectangle($im, X0, Y0, X1, Y1, $branco);
// 2) redesenha as horizontais como estão na arte, largura cheia
foreach (HLINES as [$y, $h]) imagefilledrectangle($im, X0, $y, X1, $y + $h - 1, $preto);
// 3) redesenha as verticais no passo de 8 colunas
$largura = X1 - X0 + 1;            // 990
$passo   = $largura / COLS;        // 123,75
for ($i = 0; $i <= COLS; $i++) {
  $x = (int)round(X0 + $i * $passo);
  if ($i === COLS) $x = X1 - VW + 1;   // a última encosta na borda direita original
  imagefilledrectangle($im, $x, Y0, $x + VW - 1, Y1, $preto);
}

imagepng($im, $OUT);
echo "gerado: $OUT\n";
echo "passo de coluna: ", round($passo, 2), " px (na de 7 era ", round($largura / 7, 2), ")\n";
```

**Verifique**:
- `php deploy/gerar-placa-infantil.php` → imprime `passo de coluna: 123.75 px (na de 7 era 141.43)`
- `php -r '$a=getimagesize("web/assets/ficha_walk_2026v3_plate_infantil.png"); echo $a[0]."x".$a[1];'` → `2480x3508`
- **Olhe a imagem**: abra o PNG gerado, vá até a região da grade (y ≈ 2300–2650) e
  confirme a olho: **8 colunas**, bordas grossas em cima e embaixo, divisores finos
  no meio, e os rótulos **"total:" à direita intactos e sem sobreposição**. Se a
  grade estiver deslocada ou o "total:" coberto, **STOP**.

### Passo 2: A placa do adulto não pode ter mudado

**Verifique**: `git status --porcelain web/assets/ficha_walk_2026v3_plate.png` →
**saída vazia**. Se aparecer `M`, o gerador escreveu no lugar errado: **STOP**.

### Passo 3: `SIZE_SETS` ganha o 16 — e a ORDEM das declarações

⚠️ **Faça nesta ordem. `GRID_MAXCOLS` lê `SIZE_SETS` no momento do load; declarado
antes, é `ReferenceError` e a página inteira morre.**

Em `web/app-ficha.js`:

1. **`:49`** — `GRID` perde `cols` e `cw` (e **só** isso; ele não pode passar a
   depender de `SIZE_SETS`):

```js
// ---- grade: box 917,2294 · 990×356 · 3 linhas (linha 0 = tamanhos, linhas 1-2 =
// quantidades). O número de COLUNAS depende do modelo (adulto 7, infantil 8), então
// a largura da coluna é calculada em cwDo(), logo abaixo de SIZE_SETS. As
// coordenadas batem ao pixel com a caixa desenhada na placa — ver
// deploy/gerar-placa-infantil.php. ----
const GRID = { x0:917, y0:2294, w:990, rh:356/3, rows:2 };
```

2. **`:52-55`** — acrescente `'16'` no **FIM** do infantil (nunca no meio: o índice é
   o que está gravado em `producao_apontamentos.tamanho`):

```js
// ---- conjuntos de tamanho (adulto padrão / infantil) ----
// ESPELHO de web/inc/tamanhos.php (TAMANHOS_POR_MODELO) — PHP e JS não compartilham
// arquivo neste repo. Mudou aqui, muda lá. O 16 entrou em 2026-08-10 e fez o infantil
// ter 8 tamanhos contra 7 do adulto: a grade deixou de ter contagem fixa de colunas.
// ⚠️ Acrescente sempre no FIM — o índice é o que está gravado em
// producao_apontamentos.tamanho; inserir no meio remapeia todo o histórico.
const SIZE_SETS = {
  adulto:   ['PP','P','M','G','GG','XG','XG2'],
  infantil: ['2','4','6','8','10','12','14','16'],
};
```

3. **Logo DEPOIS do bloco acima** (não antes!), acrescente:

```js
// ⚠️ ORDEM IMPORTA: estes leem SIZE_SETS no load. Declarados junto do GRID (acima
// dele), estouram "Cannot access 'SIZE_SETS' before initialization" e derrubam
// ficha.php E painel.php — e `node --check` NÃO pega esse erro.
const GRID_MAXCOLS = Math.max(...Object.values(SIZE_SETS).map((s) => s.length));  // 8
const colsDo = (modelo) => (SIZE_SETS[modelo] || SIZE_SETS.adulto).length;
const cwDo   = (modelo) => GRID.w / colsDo(modelo);
```

4. **`:103` e `:1037`** — `STATE.grade` passa a ter `GRID_MAXCOLS` colunas. Nos dois
   lugares:

```js
  grade: [Array(GRID_MAXCOLS).fill(null), Array(GRID_MAXCOLS).fill(null)],
```

Numa ficha adulto o índice 7 fica `null` e nunca é lido.

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- **E o teste que realmente importa** — execute o arquivo num contexto com DOM falso
  mínimo, só para provar que ele **carrega**:
  ```
  node -e "global.document={getElementById:()=>null,querySelectorAll:()=>[],createElement:()=>({classList:{toggle(){},add(){},remove(){},contains(){}},style:{},dataset:{},appendChild(){},addEventListener(){}}),addEventListener(){}}; global.window={}; require('./web/app-ficha.js'); console.log('LOAD OK');"
  ```
  → tem que imprimir `LOAD OK`. Se sair `ReferenceError: Cannot access 'SIZE_SETS'
  before initialization`, você inverteu a ordem do item 3. Se sair outro erro de DOM
  que você não consegue contornar com mais um stub, **não insista** — vá para o
  passo 8 (navegador) e trate o console de lá como a prova.

### Passo 4: O overlay cria 8 células; quem posiciona é `layoutGrade`

Em `web/app-ficha.js`:

1. Em `buildOverlay()` (começa em `:203`), nos dois laços da grade (`:224` e `:234`):
   troque `c < GRID.cols` por `c < GRID_MAXCOLS` e **APAGUE as duas chamadas
   `setBox(...)` de `:227` e `:237`**. Não tente inventar uma geometria provisória:
   quem posiciona passou a ser `layoutGrade`, que roda em todo `applyModelo` e em
   todo `paintSheet`.

```js
  // Plano 209: cria sempre o MÁXIMO de colunas (8) e NÃO as posiciona aqui — a
  // largura da coluna depende do modelo (adulto 141,4 px; infantil 123,75 px).
  // Quem posiciona e esconde as que sobram é layoutGrade().
  for (let c = 0; c < GRID_MAXCOLS; c++) {
```

⚠️ Depois disso, `grep -cF 'GRID.cw' web/app-ficha.js` tem que dar **`0`**. Se sobrar
uma, ela vira `undefined` → `left:NaN%` → célula sem posição, **sem erro no console**.

2. No fim de `buildOverlay()`, deixe a folha num estado válido já no load:

```js
  layoutGrade('adulto', pfx);
```

3. Crie `layoutGrade`, ao lado de `applyModelo`. Use o `$` do repo
   (`web/app-shared.js:32`) — não escreva outro helper:

```js
/** Plano 209: posiciona (e esconde) as células da grade conforme o modelo.
    Adulto = 7 colunas de 141,4 px; infantil = 8 de 123,75 px — a placa impressa de
    cada modelo tem exatamente essas divisórias desenhadas. `pfx` é '' no editor e
    'pk-' no preview (mesmo esquema de buildOverlay). */
function layoutGrade(modelo, pfx = '') {
  const cols = colsDo(modelo), cw = cwDo(modelo);
  for (let c = 0; c < GRID_MAXCOLS; c++) {
    const dentro = c < cols;
    const cells = [$(pfx + 'ovsize-' + c)];
    for (let r = 0; r < GRID.rows; r++) cells.push($(pfx + `ovg-${r}-${c}`));
    cells.forEach((d, i) => {
      if (!d) return;
      d.style.display = dentro ? '' : 'none';
      if (!dentro) return;
      // i === 0 é a linha de tamanhos (linha 0); i >= 1 são as linhas de quantidade
      setBox(d, { l: GRID.x0 + c * cw, t: GRID.y0 + i * GRID.rh, w: cw, h: GRID.rh });
    });
  }
}

/** Plano 209: a placa impressa tem a grade DESENHADA — 7 colunas no adulto, 8 no
    infantil. Trocar só os rótulos deixaria o número fora da célula no papel. */
function setPlate(pfx, modelo) {
  const cont = $(pfx ? 'pk-sheet' : 'sheet');
  const img  = cont && cont.querySelector('img.plate');
  if (img) img.setAttribute('src', modelo === 'infantil'
    ? 'assets/ficha_walk_2026v3_plate_infantil.png'
    : 'assets/ficha_walk_2026v3_plate.png');
}
```

⚠️ Confira a assinatura real de `setBox` no arquivo antes de usar. Se ela não estiver
no escopo desse ponto, **mova `layoutGrade` para junto dela** — não duplique `setBox`.

4. `applyModelo()` (`:349-356`) reescrita. Ela ganha **quatro** responsabilidades
   novas: layout, rótulos pelo número de tamanhos, limpeza da coluna que some, e
   `recalcTotals()`:

```js
function applyModelo(modelo) {
  STATE.modelo = modelo;
  const sizes = SIZE_SETS[modelo] || SIZE_SETS.adulto;
  layoutGrade(modelo);
  setPlate('', modelo);
  // Plano 209: percorre os TAMANHOS, não os <th> que existem — iterar sobre os <th>
  // descartava em silêncio o 8º rótulo do infantil.
  document.querySelectorAll('#grade-form thead th.size-th').forEach((th, c) => {
    th.textContent = sizes[c] || '';
    th.classList.toggle('hidden', c >= sizes.length);
  });
  document.querySelectorAll('#grade-form tbody td.size-td').forEach((td) => {
    td.classList.toggle('hidden', Number(td.dataset.col) >= sizes.length);
  });
  // Plano 209: esconder a coluna NÃO apaga o que está nela. Sem isto, uma ficha
  // marcada adulto pode ser salva com 8 quantidades (o operador passou pelo infantil).
  for (let r = 0; r < GRID.rows; r++) {
    for (let c = sizes.length; c < GRID_MAXCOLS; c++) {
      STATE.grade[r][c] = null;
      const inp = document.querySelector(`#grade-form input[data-grid="${r}-${c}"]`);
      if (inp) inp.value = '';
    }
  }
  sizes.forEach((s, c) => { const el = $('ovsize-' + c); if (el) el.textContent = s; });
  document.querySelectorAll('[data-modelo]').forEach((b) =>
    b.classList.toggle('active', b.dataset.modelo === modelo));
  // Plano 209: sem isto, trocar de modelo deixa total1/total2 com a soma do modelo
  // ANTERIOR até alguém tocar num input — e é esse número que sai na impressão.
  recalcTotals();
}
```

5. `recalcTotals()` (`:372`) e `paintSheet()` (`:891`): troque `c < GRID.cols` por
   `c < colsDo(STATE.modelo)` e `c < colsDo(d.modelo || 'adulto')`, respectivamente.
   Em `paintSheet` — cuja assinatura é **`paintSheet(pfx, d)`** — acrescente, antes
   do laço, usando o `pfx` que a função **já recebe** (não crave `'pk-'`):

```js
  layoutGrade(d.modelo || 'adulto', pfx);
  setPlate(pfx, d.modelo || 'adulto');
```

6. `buildGradeForm()` (`:386`): cria `GRID_MAXCOLS` células, marcando cada uma para o
   `applyModelo` conseguir esconder:

```js
    for (let c = 0; c < GRID_MAXCOLS; c++) {
      const td = document.createElement('td'); td.className = 'py-1 size-td'; td.dataset.col = String(c);
```

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `grep -cF 'GRID.cols' web/app-ficha.js` → **`0`**
- `grep -cF 'GRID.cw' web/app-ficha.js` → **`0`**
- o comando de LOAD do passo 3 → `LOAD OK`

### Passo 5: `web/ficha.php` ganha o 8º `<th>`

Em `:217`, acrescente **um** `<th class="size-th"></th>` (ficam 8), mantendo o
`<th class="py-1 text-left pl-1">linha</th>` na frente e o
`<th class="text-brand-green">total</th>` no fim.

**Verifique**:
- `grep -o 'class="size-th"' web/ficha.php | wc -l` → `8`
- `php -l web/ficha.php` → `No syntax errors detected`

### Passo 6: `web/painel.php` — conferir o contêiner do preview

Rode `grep -n 'id="pk-sheet"\|class="plate"' web/painel.php`.

- Se o contêiner da placa **já** tiver `id="pk-sheet"`, não há nada a fazer aqui.
- Se tiver **outro id**, ajuste `setPlate` para achar a imagem nos dois casos (por
  exemplo, procurando `img.plate` dentro do contêiner que o `pfx` indica, com
  fallback para o id real do painel). **Documente o que você fez e por quê.**

**Verifique**: `php -l web/painel.php` → `No syntax errors detected`

### Passo 7: `web/op.php` — a grade do QR deixa de ser 7 fixas

1. `:215` — a grade CSS passa a seguir o número de tamanhos. Use duas classes
   **literais** (o Tailwind vem de CDN e não compila classe montada por string):

```js
        <div class="grid grid-cols-4 ${TAMANHOS.length > 7 ? 'sm:grid-cols-8' : 'sm:grid-cols-7'} gap-2">${celulas}</div>
```

2. `:486` — o fallback fica, mas ganha o aviso de que é só rede:

```js
      // rede: se o servidor não mandar `tamanhos`, assume adulto. Ficha infantil cai
      // aqui com rótulo errado — é o preço de a página do QR ser pública; a fonte
      // real é web/inc/tamanhos.php (plano 208).
      TAMANHOS = d.op.tamanhos || ['PP','P','M','G','GG','XG','XG2'];
```

3. `:127` — comentário: `// rótulos das colunas (7 no adulto, 8 no infantil)`
4. `:196` — o comentário diz `mostra número (2…14)`; troque para `(2…16)`.

**Verifique**:
- `php -l web/op.php` → `No syntax errors detected`
- `grep -cF 'sm:grid-cols-8' web/op.php` → `1`
- `grep -c "2…14" web/op.php` → `0`
- `bash deploy/test-op-qr.sh` → sem `FALHOU`

### Passo 8: Provar no navegador (obrigatório — nenhum comando acima pega isto)

Suba o servidor local do jeito que os testes shell fazem
(`PAINEL_CONFIG=… php -S 127.0.0.1:PORTA -t web`) e confirme **com os olhos**, em
`ficha.php`:

1. A página **carrega** — console sem `ReferenceError`. (Se a ordem do passo 3
   estiver invertida, nada nesta lista funciona.)
2. Clicar em **Infantil** → o formulário mostra **8** colunas rotuladas
   `2 4 6 8 10 12 14 16`, e a folha ao lado troca para a placa de 8 colunas.
3. Digitar um número em **cada uma das 8** células da linha 1 → todos aparecem
   **dentro** das células desenhadas na folha, e o `total` da linha soma os 8.
4. Clicar em **Adulto** → volta para **7** colunas `PP…XG2`, placa de 7, a 8ª célula
   some, **e o total cai para a soma dos 7** (é o defeito do `recalcTotals` — se o
   total continuar com a soma dos 8, o item 4 do passo 4 não foi aplicado).
5. Ainda em Adulto, **salvar** e reabrir → a ficha não guardou nada na 8ª posição.
6. Salvar uma ficha **infantil**, recarregar a página e reabri-la → os 8 valores voltam.
7. Abrir o **preview** (clicar no nome da ficha na lista de Produção) → a folha do
   preview usa a placa certa para o modelo daquela ficha.
8. Repetir o item 7 na página **Processos** (`painel.php`).
9. `Ctrl+P` numa ficha infantil → na prévia de impressão os 8 números continuam
   dentro das células e os totais batem com o desenhado.

Console do navegador aberto nos 9 itens: **zero** erro. Cole no relatório o que você
observou em cada um.

## Plano de teste

Este plano é sobretudo **visual e geométrico** — não há neste repo teste que
renderize a folha, e escrever comparação visual do zero é desproporcional. O que dá
para automatizar:

- **Load do JS**: o comando `node -e ... LOAD OK` do passo 3 — é a única rede
  automatizada contra o `ReferenceError`.
- **Resíduos de geometria**: `grep -cF 'GRID.cols'` → `0` e `grep -cF 'GRID.cw'` → `0`.
- **Contagem de `<th>`**: `grep -o 'class="size-th"' web/ficha.php | wc -l` → `8`.
- **Integridade da placa do adulto**: `git status --porcelain web/assets/ficha_walk_2026v3_plate.png` → vazio.
- **Dimensão da placa nova**: `getimagesize` → `2480x3508`.
- **Regressão de back-end**: `bash deploy/test-op-qr.sh`, `bash deploy/test-tamanhos-16.sh`.
- **A prova real é o passo 8.** Não declare pronto sem ele.

## Critérios de conclusão

Comandos (1-11) + entregáveis do relatório (12-13). TODOS têm que valer:

- [ ] `grep -c "OP_GRID_COLS" web/api/op.php` → `0` (o 208 está aplicado)
- [ ] `node --check web/app-ficha.js` → exit 0
- [ ] O comando de LOAD do passo 3 imprime `LOAD OK`
- [ ] `grep -cF 'GRID.cols' web/app-ficha.js` → `0`
- [ ] `grep -cF 'GRID.cw' web/app-ficha.js` → `0`
- [ ] `grep -cF "'14','16'" web/app-ficha.js` → `1`
- [ ] `php -l web/ficha.php && php -l web/painel.php && php -l web/op.php` → limpo
- [ ] `grep -o 'class="size-th"' web/ficha.php | wc -l` → `8`
- [ ] `web/assets/ficha_walk_2026v3_plate_infantil.png` existe e é `2480x3508`
- [ ] `git status --porcelain web/assets/ficha_walk_2026v3_plate.png` → **vazio**
- [ ] `grep -cF 'sm:grid-cols-8' web/op.php` → `1` e `bash deploy/test-op-qr.sh` sem `FALHOU`
- [ ] **Relatório**: os **9 itens do passo 8**, com o console limpo
- [ ] **Relatório**: `git status --porcelain -- web/ deploy/ .github/` sem arquivo
      fora da lista "Em escopo" (⚠️ um `?? CLAUDE.md` solto na raiz é pré-existente e
      não é seu), e a linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- `grep -c "OP_GRID_COLS" web/api/op.php` **não** devolver `0`, ou
  `deploy/test-tamanhos-16.sh` não existir → o plano 208 não está aplicado.
- O comando de LOAD do passo 3 acusar `Cannot access 'SIZE_SETS' before
  initialization` e você não conseguir resolver movendo as declarações.
- `grep -cF 'GRID.cw' web/app-ficha.js` não zerar. Uma sobra vira `left:NaN%` e a
  célula perde posição **sem erro no console** — é falha silenciosa no papel.
- A imagem gerada no passo 1 mostrar a grade deslocada, fora da caixa, ou cobrindo os
  rótulos "total:".
- `git status` acusar modificação em `web/assets/ficha_walk_2026v3_plate.png`.
- As medidas do "Estado atual" não baterem. Reconfira com varredura de pixel
  (`imagecolorat` na linha y=2400 entre x 850 e 2100, procurando faixas escuras) e
  compare com a tabela. Divergiu = a arte foi trocada por uma v4 → STOP.
- No passo 8, item 3 ou 9: algum número aparecer **fora** da célula desenhada.
- No passo 8, item 4: o total não acompanhar a troca de modelo.
- Você concluir que precisa mexer em `web/api/*` — isso é o 208.

## Notas de manutenção

- **A ordem das declarações em `app-ficha.js` virou carga**: `GRID_MAXCOLS`,
  `colsDo` e `cwDo` **têm** que vir depois de `SIZE_SETS`. Quem reorganizar o topo do
  arquivo sem reparar nisso derruba `ficha.php` e `painel.php` no load, e
  `node --check` não avisa.
- **Se um dia sair uma placa v4**: rode `deploy/gerar-placa-infantil.php` de novo
  depois de trocar a v3, **e reconfira** `X0/X1/Y0/Y1/HLINES` com varredura de pixel.
  São medidas da arte, não convenções.
- **Duas placas agora**: adulto e infantil. Mudança na arte se faz na de 7 **e
  regera** a de 8 — nunca as duas à mão em paralelo.
- **O que o revisor deve olhar com lupa**: (a) que `GRID_MAXCOLS` está **depois** de
  `SIZE_SETS`; (b) que não sobrou `GRID.cw`/`GRID.cols`; (c) que `applyModelo` chama
  `recalcTotals()` e limpa as colunas escondidas; (d) que `layoutGrade`/`setPlate`
  rodam também no preview (`pk-`) e no `painel.php`; (e) que as classes do Tailwind
  em `op.php` são **literais**, não interpoladas — o CDN não compila classe dinâmica;
  (f) que a placa do adulto está byte-idêntica.
- **Adiado de propósito**: `web/ficha-preview.html` continua com 7 `<th>`. É órfão.
  Se um dia voltar a ser usado, precisa deste plano aplicado — ou ser apagado.
