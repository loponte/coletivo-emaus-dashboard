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
- **Risco**: MED-ALTO (mexe na geometria da ficha IMPRESSA, que é o papel que o
  chão de fábrica usa para cortar. Erro aqui = número fora da célula no papel)
- **Depende de**: `plans/208-tamanho-16-uma-fonte-so-e-o-indice-7-destravado.md` — **obrigatório**.
  Sem o 208, a tela infantil manda 8 células para `api/op.php` e o servidor devolve
  **422** (`count($qtds) !== OP_GRID_COLS`), travando o apontamento no chão de fábrica.
- **Categoria**: feature
- **Planejado em**: commit `5426527`, 2026-08-10

## Por que isso importa

O operador pediu o tamanho **16** nas fichas infantis. O plano 208 fez o back-end
aceitar 8 tamanhos; este plano faz a **tela e o papel** produzirem 8.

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

`web/app-ficha.js:9-10` e `:48-55`:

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

**Medidas confirmadas na própria imagem** (varredura de pixel da placa v3, feita
durante o planejamento — você não precisa refazer, mas pode conferir):

| o quê | valor medido na arte | bate com o código? |
|---|---|---|
| borda esquerda da caixa | x = **917** | sim, `GRID.x0` |
| borda direita da caixa | x = **1906** (917 + 990 − 1) | sim, `GRID.w` = 990 |
| borda superior | y = **2294** | sim, `GRID.y0` |
| borda inferior | y = **2649** (2294 + 356 − 1) | sim, altura 356 |
| espessura das verticais | **7 px** | — |
| passo entre verticais | **≈141,4 px** = 990/7 | sim, `GRID.cw` |
| horizontais (y, espessura) | **2294/9 px**, **2414/5**, **2522/5**, **2641/9** | as bordas são grossas, os divisores finos |

⚠️ As horizontais **não** são igualmente espaçadas (120, 108, 127 px), enquanto o
código usa `rh = 356/3 = 118,67` uniforme. Essa pequena divergência **já existe
hoje** e está dentro de ~5 px — **não tente consertar isso neste plano**. A placa
nova tem que manter as horizontais EXATAMENTE onde estão.

### Onde a placa é referenciada (3 lugares, todos com o mesmo arquivo fixo)

```
web/ficha.php:269   <img class="plate" src="assets/ficha_walk_2026v3_plate.png" alt="Ficha de produção Emaús/Walk" />   ← editor
web/ficha.php:328   <img class="plate" src="assets/ficha_walk_2026v3_plate.png" alt="Ficha de produção" />              ← modal de preview (peek)
web/painel.php:140  <img class="plate" src="assets/ficha_walk_2026v3_plate.png" alt="Ficha de produção" />              ← peek da página Processos
```

`web/painel.php:148` carrega `app-ficha.js`, então o painter de preview é o mesmo
código nos três casos.

### Os pontos que assumem 7 colunas

**`web/app-ficha.js`**

- `:103` e `:1037` — `STATE.grade` literal com **7 `null` por linha**:
  ```js
  grade:[[null,null,null,null,null,null,null],[null,null,null,null,null,null,null]],
  ```
- `:223-241` — `buildOverlay()` cria as células do overlay com `c < GRID.cols`:
  ```js
  // grade: linha de tamanhos (linha 0)
  for (let c = 0; c < GRID.cols; c++) {
    const d = document.createElement('div');
    d.className = 'ov num'; d.id = pfx + 'ovsize-' + c;
    setBox(d, { l: GRID.x0 + c*GRID.cw, t: GRID.y0, w: GRID.cw, h: GRID.rh });
  ```
- `:349-356` — `applyModelo()`, que já recebe o modelo mas só troca TEXTO:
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
  ⚠️ Note a linha do `th`: ela itera sobre os `<th>` **que existem** (7), não sobre
  `sizes`. Com 8 tamanhos, o 8º rótulo é **descartado em silêncio**.
- `:368-382` — `recalcTotals()`, `for (let c = 0; c < GRID.cols; c++)`
- `:384-395` — `buildGradeForm()`, `for (let c = 0; c < GRID.cols; c++)`
- `:878-895` — `paintSheet()` (preview read-only), já lê `d.modelo`:
  ```js
  const sizes = SIZE_SETS[d.modelo] || SIZE_SETS.adulto;
  sizes.forEach((s, c) => { const el = g('ovsize-' + c); if (el) el.textContent = s; });
  ```
  e mais abaixo `for (let c = 0; c < GRID.cols; c++)`

**`web/ficha.php:217`** — exatamente **7** `<th class="size-th">` literais:

```html
<thead><tr class="text-slate-400"><th class="py-1 text-left pl-1">linha</th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="size-th"></th><th class="text-brand-green">total</th></tr></thead>
```

**`web/op.php`** (a tela do QR — ela já deriva quase tudo de `TAMANHOS`, que vem
do servidor, então adapta sozinha; sobram dois pontos):

- `:215` — grade CSS de 7 colunas fixa:
  ```js
  <div class="grid grid-cols-4 sm:grid-cols-7 gap-2">${celulas}</div>
  ```
- `:486` — fallback com 7 rótulos de adulto:
  ```js
  TAMANHOS = d.op.tamanhos || ['PP','P','M','G','GG','XG','XG2'];
  ```
- `:127` — comentário desatualizado: `let TAMANHOS = [];  // rótulos das 7 colunas`

### Ferramenta disponível

`php -r 'echo function_exists("imagecreatefrompng") ? "ok" : "nao";'` → **ok**.
PHP-GD está disponível. **Não** há ImageMagick, `convert` nem `magick` nesta
máquina — não escreva script que dependa deles.

## Comandos que você vai precisar

| Objetivo | Comando | Esperado em caso de sucesso |
|---|---|---|
| Sintaxe PHP | `php -l web/ficha.php && php -l web/painel.php && php -l web/op.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-ficha.js` | exit 0, sem saída |
| Gerar a placa | `php deploy/gerar-placa-infantil.php` | imprime o caminho gerado |
| QR (regressão) | `bash deploy/test-op-qr.sh` | sem `FALHOU` |
| QR integração (regressão) | `node deploy/test-op-por-tamanho.mjs` | sem `FALHOU` |
| Tamanhos back-end (do plano 208) | `bash deploy/test-tamanhos-16.sh` | sem `FALHOU` |

⚠️ `node --check` **não** pega `ReferenceError` de variável que não existe — só
erro de sintaxe. Este repo já foi mordido por isso (ver
`plans/plano-108-119-producao-ui`). O passo 7 exige teste no navegador de verdade.

## Escopo

**Em escopo** (os únicos arquivos que você deve modificar/criar):
- `web/app-ficha.js`
- `web/ficha.php`
- `web/painel.php`
- `web/op.php`
- `deploy/gerar-placa-infantil.php` (**criar** — o gerador da placa)
- `web/assets/ficha_walk_2026v3_plate_infantil.png` (**criar** — saída do gerador)
- `plans/README.md` (linha de status)

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `web/assets/ficha_walk_2026v3_plate.png` — a placa do **adulto**. Ela fica
  **byte-idêntica**. Um dos critérios de conclusão é o checksum dela não mudar.
- `web/ficha-preview.html` — **arquivo órfão**: `grep -rn "ficha-preview" web/`
  não devolve nada, nada no site aponta para ele. Ele tem uma cópia da linha de
  `<th>`, mas mexer nele é trabalho morto.
- `web/api/*.php` e `web/inc/*` — é o plano 208. Se você precisar mexer em API
  para esta tela funcionar, o 208 não foi aplicado: **STOP**.
- A regra "concluiu sem lançar = conta a ficha" (`presumido()` em `web/op.php:251`)
  — é o **plano 210**. Não encoste.
- Os `.psd`/`.pdf` em `web/assets/` — são a arte v2, histórica.

## Git

- Branch: `advisor/209-ficha-infantil-8-tamanhos`
- Estilo de mensagem (veja `git log --oneline -15`):
  `feat(ficha): infantil ganha o tamanho 16 na tela e na folha impressa`
- **Não** faça push nem abra PR a menos que o operador tenha pedido.
- `plans/` é gitignored mas versionado à força: `git add -f plans/README.md`.
- ⚠️ O PNG novo é binário: confirme que ele entrou no commit
  (`git show --stat` deve listar o `.png`).

## Passos

### Passo 1: Criar o gerador da placa infantil

Crie `deploy/gerar-placa-infantil.php`. Este script **já foi validado durante o
planejamento** — os números abaixo saíram de varredura de pixel da placa real e a
imagem resultante foi conferida a olho. Use-os como estão:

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
imagesavealpha($im, true);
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
- **Olhe a imagem**: abra `web/assets/ficha_walk_2026v3_plate_infantil.png`, vá até
  a região da grade (y ≈ 2300–2650) e confirme a olho: **8 colunas**, bordas
  grossas em cima e embaixo, divisores finos no meio, e os rótulos **"total:" à
  direita intactos e sem sobreposição**. Se a grade estiver deslocada ou o "total:"
  estiver coberto, **STOP**.

### Passo 2: A placa do adulto não pode ter mudado

O gerador lê a placa de 7 e escreve num arquivo novo — ele não deve reescrever a
original. Prove:

**Verifique**: `git status --porcelain web/assets/ficha_walk_2026v3_plate.png` →
**saída vazia**. Se aparecer `M`, o gerador escreveu no lugar errado: **STOP**.

### Passo 3: `SIZE_SETS` ganha o 16, e a geometria passa a depender do modelo

Em `web/app-ficha.js`:

1. `:52-55` — acrescente `'16'` no **FIM** do infantil (nunca no meio: o índice é o
   que está gravado em `producao_apontamentos.tamanho`). Deixe o comentário cruzado:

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

2. `:49` — `GRID` perde `cols` e `cw` fixos, ganha `w` e o teto de colunas:

```js
// ---- grade: box 917,2294 · 990×356 · 3 linhas (linha 0 = tamanhos, linhas 1-2 =
// quantidades). O número de COLUNAS depende do modelo (adulto 7, infantil 8), então
// `cw` é calculado, não constante. As coordenadas batem ao pixel com a caixa
// desenhada na placa — ver deploy/gerar-placa-infantil.php. ----
const GRID = { x0:917, y0:2294, w:990, rh:356/3, rows:2 };
const GRID_MAXCOLS = Math.max(...Object.values(SIZE_SETS).map((s) => s.length));  // 8
const colsDo = (modelo) => (SIZE_SETS[modelo] || SIZE_SETS.adulto).length;
const cwDo   = (modelo) => GRID.w / colsDo(modelo);
```

3. `:103` e `:1037` — `STATE.grade` passa a ter `GRID_MAXCOLS` colunas. Troque os
   dois literais por:

```js
  grade: [Array(GRID_MAXCOLS).fill(null), Array(GRID_MAXCOLS).fill(null)],
```

(No `resetState` de `:1037` é a mesma expressão, atribuída a `STATE.grade`.)
Numa ficha adulto o índice 7 fica `null` e nunca é lido — inofensivo.

**Verifique**: `node --check web/app-ficha.js` → exit 0

### Passo 4: O overlay cria 8 células e as reposiciona ao trocar de modelo

Em `web/app-ficha.js`:

1. Em `buildOverlay()` (`:223-241`), troque os dois `c < GRID.cols` por
   `c < GRID_MAXCOLS`, e use uma geometria provisória de adulto (ela é corrigida no
   `layoutGrade`, que roda em todo `applyModelo`/`paintSheet`):

```js
  // Plano 209: cria sempre o MÁXIMO de colunas (8). Quem posiciona e esconde as que
  // sobram é layoutGrade(), chamado a cada troca de modelo — o adulto tem 7.
  for (let c = 0; c < GRID_MAXCOLS; c++) {
```

2. Crie a função nova, ao lado de `applyModelo`:

```js
/** Plano 209: reposiciona (e esconde) as células da grade conforme o modelo.
    Adulto = 7 colunas de 141,4 px; infantil = 8 de 123,75 px — a placa impressa
    de cada modelo tem exatamente essas divisórias desenhadas. O prefixo `pfx`
    é '' no editor e 'pk-' no preview (mesmo esquema de buildOverlay). */
function layoutGrade(modelo, pfx = '') {
  const cols = colsDo(modelo), cw = cwDo(modelo);
  const el = (id) => document.getElementById(pfx + id);
  for (let c = 0; c < GRID_MAXCOLS; c++) {
    const dentro = c < cols;
    const cells = [el('ovsize-' + c)];
    for (let r = 0; r < GRID.rows; r++) cells.push(el(`ovg-${r}-${c}`));
    cells.forEach((d, i) => {
      if (!d) return;
      d.style.display = dentro ? '' : 'none';
      if (!dentro) return;
      const t = GRID.y0 + (i === 0 ? 0 : i * GRID.rh);   // i=0 é a linha de tamanhos
      setBox(d, { l: GRID.x0 + c * cw, t, w: cw, h: GRID.rh });
    });
  }
}
```

⚠️ Confira a assinatura real de `setBox` e de `buildOverlay` no arquivo antes de
escrever — se `setBox` não estiver no escopo desse ponto, mova a função para
junto dele. **Não** duplique `setBox`.

3. `applyModelo()` (`:349`) passa a chamar `layoutGrade`, a tratar os `<th>` pelo
   número de tamanhos (não pelos `<th>` existentes) e a trocar a placa:

```js
function applyModelo(modelo) {
  STATE.modelo = modelo;
  const sizes = SIZE_SETS[modelo] || SIZE_SETS.adulto;
  layoutGrade(modelo);
  // Plano 209: percorre os TAMANHOS, não os <th> que existem — iterar sobre os <th>
  // descartava em silêncio o 8º rótulo do infantil.
  const ths = document.querySelectorAll('#grade-form thead th.size-th');
  ths.forEach((th, c) => { th.textContent = sizes[c] || ''; th.classList.toggle('hidden', c >= sizes.length); });
  document.querySelectorAll('#grade-form tbody td.size-td').forEach((td) => {
    td.classList.toggle('hidden', Number(td.dataset.col) >= sizes.length);
  });
  sizes.forEach((s, c) => { const el = $('ovsize-' + c); if (el) el.textContent = s; });
  setPlate('', modelo);
  document.querySelectorAll('[data-modelo]').forEach((b) =>
    b.classList.toggle('active', b.dataset.modelo === modelo));
}

/** Plano 209: a placa impressa tem a grade DESENHADA — 7 colunas no adulto, 8 no
    infantil. Trocar só os rótulos deixaria o número fora da célula no papel. */
function setPlate(pfx, modelo) {
  const img = document.querySelector(`#${pfx ? 'pk-sheet' : 'sheet'} img.plate`);
  if (img) img.setAttribute('src', modelo === 'infantil'
    ? 'assets/ficha_walk_2026v3_plate_infantil.png'
    : 'assets/ficha_walk_2026v3_plate.png');
}
```

⚠️ Confira os `id` reais dos dois contêineres (`#sheet` em `web/ficha.php:268`,
`#pk-sheet` em `web/ficha.php:327`) antes de usar esse seletor. Em `web/painel.php`
o contêiner do peek pode ter outro id — **verifique com
`grep -n 'id="pk-sheet"\|class="plate"' web/painel.php`** e ajuste, ou troque o
seletor por algo que funcione nos três.

4. `recalcTotals()` (`:368`) e `paintSheet()` (`:888`): troque `c < GRID.cols` por
   `c < colsDo(STATE.modelo)` e `c < colsDo(d.modelo || 'adulto')`, respectivamente.
   E em `paintSheet`, antes do laço, chame `layoutGrade(d.modelo || 'adulto', 'pk-')`
   e `setPlate('pk-', d.modelo || 'adulto')`.

5. `buildGradeForm()` (`:384`): cria `GRID_MAXCOLS` células, marcando cada uma para
   o `applyModelo` conseguir esconder:

```js
    for (let c = 0; c < GRID_MAXCOLS; c++) {
      const td = document.createElement('td'); td.className = 'py-1 size-td'; td.dataset.col = String(c);
```

**Verifique**: `node --check web/app-ficha.js` → exit 0

### Passo 5: `web/ficha.php` ganha o 8º `<th>`

Em `:217`, acrescente **um** `<th class="size-th"></th>` (ficam 8), mantendo o
`<th class="py-1 text-left pl-1">linha</th>` na frente e o
`<th class="text-brand-green">total</th>` no fim.

**Verifique**:
- `grep -o 'class="size-th"' web/ficha.php | wc -l` → `8`
- `php -l web/ficha.php` → `No syntax errors detected`

### Passo 6: `web/op.php` — a grade do QR deixa de ser 7 fixas

Em `web/op.php`:

1. `:215` — a grade CSS passa a seguir o número de tamanhos. Troque a classe fixa
   por uma escolha entre duas classes **literais** (o Tailwind vem de CDN e não
   compila classe montada por string):

```js
        <div class="grid grid-cols-4 ${TAMANHOS.length > 7 ? 'sm:grid-cols-8' : 'sm:grid-cols-7'} gap-2">${celulas}</div>
```

2. `:486` — o fallback fica, mas ganha o aviso de que é só rede:

```js
      // rede: se o servidor não mandar `tamanhos`, assume adulto. Ficha infantil
      // cai aqui com rótulo errado — é o preço de a página do QR ser pública e
      // funcionar offline-ish; a fonte real é web/inc/tamanhos.php (plano 208).
      TAMANHOS = d.op.tamanhos || ['PP','P','M','G','GG','XG','XG2'];
```

3. `:127` — corrija o comentário: `// rótulos das colunas (7 no adulto, 8 no infantil)`

**Verifique**:
- `php -l web/op.php` → `No syntax errors detected`
- `grep -cF 'sm:grid-cols-8' web/op.php` → `1`
- `bash deploy/test-op-qr.sh` → sem `FALHOU`
- `node deploy/test-op-por-tamanho.mjs` → sem `FALHOU`

### Passo 7: Provar no navegador (obrigatório — `node --check` não pega isto)

Suba o servidor local do jeito que os testes shell fazem
(`PAINEL_CONFIG=… php -S 127.0.0.1:PORTA -t web`) ou use o ambiente de dev
habitual, e confirme **com os olhos**, em `ficha.php`:

1. Clicar em **Infantil** → o formulário mostra **8** colunas rotuladas
   `2 4 6 8 10 12 14 16`, e a folha ao lado troca para a placa de 8 colunas.
2. Digitar um número em **cada uma das 8** células da linha 1 → todos aparecem
   **dentro** das células desenhadas na folha, e o `total` da linha soma os 8.
3. Clicar em **Adulto** → volta para **7** colunas `PP…XG2`, placa de 7, e a 8ª
   célula some (não fica um número órfão flutuando).
4. Salvar a ficha infantil, recarregar a página e reabri-la → os 8 valores voltam.
5. Abrir o **preview** (clicar no nome da ficha na lista de Produção) → a folha do
   preview usa a placa certa para o modelo daquela ficha.
6. Repetir o item 5 na página **Processos** (`painel.php`) — é outro contêiner e
   outro JS de página, mas a mesma `paintSheet`.
7. `Ctrl+P` (ou o botão de imprimir) numa ficha infantil → na prévia de impressão os
   8 números continuam dentro das células.

Abra o **console do navegador** nos 7 passos: **zero** erro. `ReferenceError` não
aparece em `node --check` e já passou batido neste repo antes.

Cole no relatório o que você observou em cada um dos 7 itens.

## Plano de teste

Este plano é sobretudo **visual e geométrico** — não existe hoje neste repo teste
automatizado que renderize a folha. O que dá para automatizar:

- **Regressão de back-end**: `bash deploy/test-op-qr.sh`,
  `node deploy/test-op-por-tamanho.mjs`, `bash deploy/test-tamanhos-16.sh` (do 208).
- **Contagem de `<th>`**: `grep -o 'class="size-th"' web/ficha.php | wc -l` → `8`
- **Integridade da placa do adulto**: `git status --porcelain web/assets/ficha_walk_2026v3_plate.png` → vazio
- **Dimensão da placa nova**: `getimagesize` → `2480x3508`
- **A prova real é o passo 7, no navegador.** Não pule e não declare pronto sem ele.

Não crie teste novo de imagem: não há biblioteca de comparação visual neste repo,
e escrever uma para isto é desproporcional.

## Critérios de conclusão

Machine-checkable. TODOS têm que valer:

- [ ] `node --check web/app-ficha.js` → exit 0
- [ ] `php -l web/ficha.php && php -l web/painel.php && php -l web/op.php` → limpo
- [ ] `grep -cF "'14','16'" web/app-ficha.js` → `1` (o 16 entrou no fim do infantil)
- [ ] `grep -cF 'cols:7' web/app-ficha.js` → `0` (a contagem fixa de colunas saiu)
- [ ] `grep -o 'class="size-th"' web/ficha.php | wc -l` → `8`
- [ ] `web/assets/ficha_walk_2026v3_plate_infantil.png` existe e é `2480x3508`
- [ ] `git status --porcelain web/assets/ficha_walk_2026v3_plate.png` → **vazio** (a placa do adulto não mudou)
- [ ] `grep -cF 'sm:grid-cols-8' web/op.php` → `1`
- [ ] `bash deploy/test-op-qr.sh`, `node deploy/test-op-por-tamanho.mjs`, `bash deploy/test-tamanhos-16.sh` → sem `FALHOU`
- [ ] Os **7 itens do passo 7** estão relatados, com o console limpo
- [ ] `git status` não mostra arquivo fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- O plano 208 não estiver aplicado (`grep -c "OP_GRID_COLS" web/api/op.php` devolve
  algo diferente de `0`). Sem ele, a tela infantil manda 8 células e o servidor
  responde **422** no chão de fábrica.
- A imagem gerada no passo 1 mostrar a grade deslocada, fora da caixa, ou cobrindo
  os rótulos "total:".
- `git status` acusar modificação em `web/assets/ficha_walk_2026v3_plate.png`.
- As medidas do "Estado atual" não baterem: rode a varredura de pixel de novo
  (`imagecolorat` na linha y=2400, procurando faixas escuras entre x 850 e 2100) e
  compare com a tabela. Divergiu = a arte foi trocada por uma v4 → **STOP**, este
  plano assume a v3.
- No passo 7, algum número aparecer **fora** da célula desenhada no papel. É o
  defeito que este plano existe para não cometer.
- Você concluir que precisa mexer em `web/api/*` — isso é o 208.

## Notas de manutenção

- **Se um dia sair uma placa v4**: rode `deploy/gerar-placa-infantil.php` de novo
  depois de trocar a v3, **e reconfira as constantes** `X0/X1/Y0/Y1/HLINES` com a
  varredura de pixel. Elas são medidas da arte, não convenções.
- **Duas placas agora**: adulto e infantil. Qualquer mudança na arte tem que ser
  feita na de 7 **e regerada** para a de 8 — nunca editadas em paralelo à mão.
- **Adulto continua com 7 tamanhos.** Se um dia o adulto ganhar um 8º, `GRID_MAXCOLS`
  já cobre, mas a placa do adulto também vai precisar ser regerada.
- **O que o revisor deve olhar com lupa**: (a) que `SIZE_SETS.infantil` ganhou o 16
  no **fim**; (b) que `web/assets/ficha_walk_2026v3_plate.png` está intacta;
  (c) que `layoutGrade` roda também no preview (`pk-`) e no `painel.php`, senão o
  peek de ficha infantil desenha 8 números sobre a placa de 7; (d) que as classes
  do Tailwind no `op.php` são **literais** (`sm:grid-cols-7`/`sm:grid-cols-8`) e não
  montadas por interpolação — o CDN não compila classe dinâmica.
- **Adiado de propósito**: `web/ficha-preview.html` continua com 7 `<th>`. É órfão
  (nada aponta para ele). Se um dia voltar a ser usado, ele precisa deste plano
  aplicado também — ou, melhor, ser apagado.
