# Plan 012: Ficha v2 — trocar a placa (arte A4 nova), recalibrar coordenadas e corrigir o "X que fica pra fora"

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim. **Esta é uma tarefa VISUAL
> de precisão**: você PRECISA servir a página e olhar a pré-visualização A4 para
> alinhar cada campo. Não conclua sem o check visual do Step 6.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 58c0c3e..HEAD -- web/app-ficha.js web/ficha.php web/assets`
> Divergência relevante vs. "Current state" = STOP e reporte.

## Status

- **Priority**: P1 (bug visível + pedido direto do operador)
- **Effort**: M
- **Risk**: LOW (isolado na página da ficha; não toca coleta/IA/auth)
- **Depends on**: none
- **Category**: bugfix + asset swap
- **Planned at**: commit `58c0c3e`, 2026-06-29

## Why this matters

O operador redesenhou a folha A4 da ficha de produção ("mudei pra ficar mais
bonito") e subiu os arquivos novos em `web/assets/`. Hoje a ficha ainda usa a
placa antiga (`ficha-plate.png`, 2469×3503) e as coordenadas do overlay foram
calibradas para essa arte. Dois problemas:

1. **A placa precisa ser trocada** pela arte nova `ficha_walk_2026v2_plate.png`
   (2480×3508), que tem um layout diferente — em especial os checkboxes de "tipo
   de etiqueta" agora estão em **uma coluna única** (morder, tripinha, quadrada,
   branco, preto, cliente — todos empilhados), e não mais em 2 colunas.
2. **O "X" dos checkboxes fica pra fora** (imagens 6 e 7 do briefing): ao marcar,
   o ✕ aparece deslocado da caixinha. Causa-raiz dupla: (a) as coordenadas em
   `CHECKS` apontam para as posições da arte ANTIGA, que mudaram na v2; e (b) o
   `.ov-x` não tem `overflow:hidden` e usa `font-size` ≈ altura-da-caixa, então o
   glifo transborda a caixa pequena mesmo quando bem posicionado.

## Current state

- `web/ficha.php:245` — `<img class="plate" src="assets/ficha-plate.png" ...>` é
  o fundo. A folha tem `aspect-ratio:2469/3503` em **dois lugares**:
  `web/ficha.php:31` (`.ficha-sheet{ ... aspect-ratio:2469/3503; }`) e
  `web/ficha.php:80` (regra `@media print` força `width:210mm;height:297mm`).
- `web/app-ficha.js:7` — `const CANVAS = { w: 2469, h: 3503 };` é o sistema de
  coordenadas. Todo o overlay é posicionado em **% do canvas** via `px2()`
  (app-ficha.js:56-62): `left = l/CANVAS.w*100%`, etc. **Trocar a placa muda o
  canvas para 2480×3508 e desloca TODOS os campos** — por isso a recalibração.
- `web/app-ficha.js:10-30` — `VALUES`: 20 caixas de texto `{l,t,w,h,fz,a}` em px
  do PSD antigo.
- `web/app-ficha.js:33-45` — `CHECKS`: 11 caixas de checkbox (morder, tripinha,
  quadrada, branco, preto, cliente_etq, cor1, cor2, cor3, dtf, fotolito).
- `web/app-ficha.js:48` — `GRID`: grade de tamanhos (7 colunas × 2 linhas de
  dados), origem `{x0:534,y0:2290,cw:990/7,rh:356/3}`.
- `web/app-ficha.js:51-54` — `IMAGES`: caixas frente/costas na área branca.
- `web/ficha.php:42-45` — CSS do `.ov-x`:
  ```css
  .ov-x{ position:absolute; display:none; align-items:center; justify-content:center;
         color:#111; font-weight:700; letter-spacing:0;
         font-family:'HelveticaNeueBold','Helvetica Neue',Helvetica,Arial,sans-serif; }
  .ov-x.on{ display:flex; }
  ```
  Note: **sem `overflow:hidden`** (o `.ov` de texto, ficha.php:39, tem). O X é
  dimensionado em app-ficha.js:87: `x.style.fontSize = (b.h/CANVAS.h*100*1.05)+'cqh'`.

### Arte nova (já em disco)

`web/assets/` (subidos 2026-06-29):
- `ficha_walk_2026v2_plate.png` — **2480×3508**, PNG já exportado, SEM os
  placeholders. **É esta que vira o novo fundo `.plate`.**
- `fica_walk_2026v2_A4.pdf` / `.psd` — versão A4 **sem** os campos `<...>`.
- `fica_walk_2026v2_A4_comCampos.pdf` / `.psd` — versão **com** os placeholders
  (`<nome da cor 1>`, etc.) exatamente onde cada campo deve cair. **Use o
  `comCampos` como gabarito visual** para achar a posição de cada caixa.

Layout observado na v2 (de cima pra baixo): cabeçalho "ficha de produção" + "ref.:"
+ logo WALK (topo-direita) · linha "cliente:" com dois ticks separadores (nome | data)
· área branca grande (frente/costas) · bloco central: modelagem/cor tecido/tipo de
malha/largura (esq.) + Tagless WALK com círculo (centro) + "tipo de etiqueta" em
**coluna única** de 6 checkboxes (dir.) · "cores:" com 3 checkboxes + grade
PP–XG2 + dois "total:" · divisória horizontal · retiradas / corte · costura /
estamparia · arremate / dtf · fotolito / "data de entrega:".

## What to change

Trocar a placa, atualizar o canvas e **recalibrar as coordenadas** para a arte
v2, além de blindar o `.ov-x` contra transbordo.

### Step 1 — Trocar a placa e o canvas

1. `web/ficha.php:245`: trocar `src="assets/ficha-plate.png"` por
   `src="assets/ficha_walk_2026v2_plate.png"`.
2. `web/ficha.php:31`: `aspect-ratio:2469/3503` → `aspect-ratio:2480/3508`.
3. `web/ficha.php:240` (badge "A4 · 210 × 297 mm") — sem mudança (continua A4).
4. `web/app-ficha.js:7`: `const CANVAS = { w: 2480, h: 3508 };`

**Verificação**: `php -l web/ficha.php` → "No syntax errors". Servir e abrir (Step 6).

### Step 2 — Blindar o `.ov-x` (corrige o "fica pra fora" de imediato)

Em `web/ficha.php`, regra `.ov-x` (linha ~42), adicionar `overflow:hidden;
line-height:1;` e trocar o dimensionamento para caber SEMPRE dentro da caixa:

```css
.ov-x{ position:absolute; display:none; align-items:center; justify-content:center;
       color:#111; font-weight:700; letter-spacing:0; line-height:1; overflow:hidden;
       font-family:'HelveticaNeueBold','Helvetica Neue',Helvetica,Arial,sans-serif; }
.ov-x.on{ display:flex; }
```

Em `web/app-ficha.js:87`, reduzir o fator de 1.05 para **0.85** (o ✕ ocupa ~85%
da caixa, com folga; some o transbordo vertical do glifo):

```js
x.style.fontSize = (b.h / CANVAS.h * 100 * 0.85) + 'cqh';
```

**Por que**: o ✕ a 105% da altura da caixa estoura caixas de 60–73px; 85% +
`overflow:hidden` garante que, mesmo com a coordenada 1–2px torta, o X nunca sai.

### Step 3 — Recalibrar `CHECKS` (a mudança maior)

Os checkboxes de "tipo de etiqueta" agora são **coluna única**. Re-derive cada
`{l,t,w,h}` medindo a posição da caixinha quadrada na arte v2. **Método** (Step 6
descreve o loop visual): abra `ficha_walk_2026v2_plate.png` ou o `comCampos.pdf` e
meça o quadrado de cada checkbox em px do canvas 2480×3508; `l,t` = canto
superior-esquerdo do quadrado, `w,h` = lado do quadrado.

Coordenadas **iniciais medidas** (ponto de partida — ajuste fino no Step 6; podem
estar ±15px):

```js
const CHECKS = {
  morder:      { l:1950, t:1640, w:62, h:62 },
  tripinha:    { l:1950, t:1718, w:62, h:62 },
  quadrada:    { l:1950, t:1796, w:62, h:62 },
  branco:      { l:1950, t:1874, w:62, h:62 },
  preto:       { l:1950, t:1952, w:62, h:62 },
  cliente_etq: { l:1950, t:2030, w:62, h:62 },
  cor1:        { l:185,  t:2400, w:66, h:66 },
  cor2:        { l:185,  t:2505, w:66, h:66 },
  cor3:        { l:185,  t:2610, w:66, h:66 },
  dtf:         { l:200,  t:3275, w:62, h:62 },
  fotolito:    { l:200,  t:3380, w:62, h:62 },
};
```

> STOP condition: se na arte v2 NÃO existir um dos checkboxes (ex.: a v2 removeu
> "cliente" ou "cor3"), **não invente** — remova a chave correspondente de `CHECKS`
> E o `<input data-check="...">` correspondente em `web/ficha.php` (linhas 165-170
> p/ etiqueta; 178-180 p/ cores; 211-212 p/ dtf/fotolito), e anote no relatório.

### Step 4 — Recalibrar `VALUES`, `GRID` e `IMAGES`

Mesmo método visual. Re-derive em px do canvas 2480×3508:

- **VALUES** (20 caixas de texto): `ref`, `cliente`, `nome`, `data`, `modelagem`,
  `cor_tecido`, `tipo_malha`, `largura`, `cor1_name`, `cor2_name`, `cor3_name`,
  `total1`, `total2`, `retiradas`, `corte`, `costura`, `estamparia`, `arremate`,
  `data_entrega`. Para cada, `l,t` = onde o texto começa (à direita do rótulo, na
  linha pautada); `w` = largura disponível até o próximo elemento; `h` ≈ 50–64px;
  `fz` (tamanho fonte) e `a` (alinhamento) ficam como estão e ajusta-se no olho.
- **GRID** (grade PP–XG2): meça a tabela na v2. `x0,y0` = canto superior-esquerdo
  da PRIMEIRA célula de dados (não o cabeçalho); `cw` = largura_total_da_grade/7;
  `rh` = altura_das_2_linhas_de_dados/... mantenha a fórmula atual
  `{cw: LARG/7, rh: ALT/3}` e a chamada `setBox(..., t: GRID.y0 + (r+1)*GRID.rh)`
  (app-ficha.js:96) que pula o cabeçalho.
- **IMAGES** (frente/costas): as duas caixas dentro da área branca grande. Meça
  o retângulo branco e divida em duas (frente à esquerda, costas à direita).

> Dica: o `comCampos.pdf` mostra o texto de exemplo exatamente na posição final —
> é o gabarito mais fiel para `VALUES`.

### Step 5 — (sem mudança de dados) Confirme que nada quebrou no save/load

A lógica de salvar/carregar (localStorage/PHP), grade e totais **não muda** — só
coordenadas e a placa. Não toque em `snapshot()`, `loadFicha()`, `api/ficha.php`.

## Verification (done criteria)

### Step 6 — Loop visual de calibração (OBRIGATÓRIO)

```bash
cd /Users/mac/Documents/Emaus/Estrutura/dashboard
python3 -m http.server 8099 --directory web
# abra http://localhost:8099/ficha.php  (se pedir login, use o ambiente local;
# em dev sem sessão a ficha cai no modo localStorage e funciona igual)
```

No browser:
1. Preencha **todos** os campos com texto-teste (ref, cliente, nome, data,
   modelagem...). Cada valor deve cair **em cima da linha/rótulo certo**, sem
   invadir o vizinho. Ajuste `l,t,w` no `app-ficha.js` e recarregue até alinhar.
2. Marque **todos** os checkboxes. Cada ✕ deve ficar **centralizado dentro da
   caixinha**, sem vazar (este é o bug das imagens 6/7 — tem de sumir).
3. Preencha a grade PP–XG2 nas 2 linhas e confira que os números caem nas células
   e os dois `total:` somam na posição certa.
4. Suba uma imagem em frente e costas e confira que ficam **dentro da área branca**.
5. **Exportar PDF** (botão printer / Ctrl+P → salvar PDF) e conferir que a folha A4
   sai idêntica à pré-visualização (a regra `@media print` usa 210×297mm).

**Done** = todos os campos alinhados, todos os ✕ dentro das caixas, PDF A4 fiel.

### Checks automáticos

```bash
php -l web/ficha.php          # No syntax errors
node --check web/app-ficha.js # sem erro de sintaxe
grep -n "ficha_walk_2026v2_plate.png" web/ficha.php   # placa trocada
grep -n "2480" web/app-ficha.js web/ficha.php          # canvas/aspect novos
```

## Out of scope (NÃO tocar)

- Coleta, IA, auth, outras páginas (organico/anuncios/loja).
- A placa antiga `ficha-plate.png` pode ficar em disco (não remova — fallback).
- Migração do save para backend (já existe o caminho PHP; não mexa).

## Maintenance note

Sempre que a arte da ficha mudar, este é o único arquivo de coordenadas
(`app-ficha.js` topo) + a `src` da placa e o `aspect-ratio` em `ficha.php`. Mantenha
o canvas batendo com o `pixelWidth×pixelHeight` real do PNG da placa
(`sips -g pixelWidth -g pixelHeight web/assets/<placa>.png`). Se um dia automatizar,
um detector de quadrados pretos no PNG da placa derivaria `CHECKS` sem olho humano.
