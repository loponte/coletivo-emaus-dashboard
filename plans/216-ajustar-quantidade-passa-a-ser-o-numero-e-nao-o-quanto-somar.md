# Plano 216: "Ajustar quantidade" passa a mostrar e receber O NÚMERO, não o quanto somar

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)** — leia a "ATUALIZAÇÃO DE BASELINE" logo abaixo ANTES
> de rodar, senão você vai parar por um motivo que já está explicado:
> `git diff --stat 6b7ace3..HEAD -- web/api/ficha.php web/ficha.php web/inc/etapas.php web/op.php`
> Esses quatro **não podem** ter mudado. `web/app-ficha.js` mudou de propósito (plano 214)
> e é tratado na seção de baseline.

## Status

- **Prioridade**: P2
- **Esforço**: M
- **Risco**: **HIGH** — este modal escreve na tabela de apontamentos da fábrica. A
  armadilha da seção ⚠️ 4 faz uma ficha cair de "21 de 21" para "3 de 21" se o passo 4 for
  feito pela metade. **Leia o plano inteiro antes da primeira linha de código.**
- **Depende de**: `plans/214-...` — **JÁ EXECUTADO E APROVADO** em 2026-08-11
  (branch `advisor/214-ficha-aba-campo-e-ordem`, commit `aaed51c`). Ver a seção de baseline.
- **Categoria**: bug
- **Planejado em**: commit `6b7ace3`, 2026-08-11
- **Baseline revisado**: 2026-08-11 — parta de `advisor/214-ficha-aba-campo-e-ordem`

## ⚠️ ATUALIZAÇÃO DE BASELINE — leia antes do Passo 1

Este plano foi escrito contra `6b7ace3`. O plano **214 já entrou** e mexeu no MESMO arquivo
(`web/app-ficha.js`). Comece com:

```
git merge --ff-only advisor/214-ficha-aba-campo-e-ordem
```

Se falhar, **PARE e reporte** — sem o 214 os números de linha abaixo não batem.

**O que o 214 mudou em `web/app-ficha.js`** (nada disso é seu trabalho; é contexto para você
não estranhar): uma chamada `setMode('ficha')` dentro de `loadFicha`, uma guarda de null no
começo de `setMode`, `data_entrega` no comparador de `renderProdList`, e as cinco linhas de
limpeza de campos que saíram de dentro do `if (clearInputs)` em `resetState`.

⚠️ **Nada disso encosta no modal "Ajustar"** — todo o código que este plano edita continua
**byte a byte idêntico** ao que está citado em "Estado atual". O que mudou foi só a POSIÇÃO:
tudo na região do modal desceu **+18 linhas**. Medido:

| Âncora | Linha no plano (6b7ace3) | Linha depois do 214 |
|---|---|---|
| `let AJUSTE = null;` | 1116 | **1134** |
| `async function openAjusteModal(id)` | 1117 | **1135** |
| `function renderAjusteGrid()` | 1133 | **1151** |
| `const linha = (rot, c, hint) =>` | 1138 | **1156** |
| `function closeAjusteModal()` | 1154 | **1172** |
| `async function saveAjuste()` | 1155 | **1173** |

**Compare sempre o CONTEÚDO, nunca o número da linha.** Onde o texto abaixo disser
"linha ~1133", entenda "a função `renderAjusteGrid`".

⚠️ **Sobre `web/op.php`**: este plano o cita como gêmeo (a função `presumido()`), mas **não o
edita**. Se você tiver mesclado também o `advisor/215-zero-do-qr`, as linhas de `op.php`
desceram ~15. Por isso, no comentário que o Passo 3 manda escrever, **cite as funções pelo
NOME, sem número de linha** (`presumido()` em `web/op.php`), senão o comentário nasce
apontando para o lugar errado.

## Por que isso importa

Relato do operador (2026-08-11), sobre o modal "Ajustar — <ficha>" da aba Produção:

> *"aqui está esquisito, eu preciso que seja o número de cada ficha. Por exemplo: se alguém
> escaneou o QR code e só clicou que completou sem preencher nenhum número, é porque fez
> todos já — nessa página tem que estar mostrando que está completo, ou o número que a
> pessoa que escaneou colocou. Ao invés de somar ou subtrair, deixar mostrando o número que
> está preenchido e mudar, sem subtrair ou qualquer coisa do tipo."*

São **dois** defeitos no mesmo modal:

**A — o modal mente sobre o que está feito.** Ele mostra `atual 0` para todos os tamanhos de
uma ficha que a aba Produção, o kanban e a tela do QR mostram como **21 de 21**. A diferença
não é aleatória: desde o plano 210 (2026-08-10), etapa marcada como concluída **sem** ninguém
lançar tamanho conta como "fez o que a ficha pede". Todas as telas aplicam essa regra —
**menos este modal**, que lê o número cru do banco.

**B — pede delta, e o resto do sistema pede o número.** O campo diz `0 (+ soma, − tira)`.
Em toda outra tela de quantidade da fábrica (a do QR, `web/op.php`), o encarregado **vê o
número e escreve o número certo**. Duas gramáticas para a mesma operação, e a mais perigosa
está na tela de quem corrige erro.

## Estado atual

### 1. O modal

`web/app-ficha.js:1133-1153`:

```js
function renderAjusteGrid() {
  if (!AJUSTE) return;
  const etapa = $('modal-ajuste-etapa').value;
  const sizes = SIZE_SETS[AJUSTE.modelo] || SIZE_SETS.adulto;
  const prod  = AJUSTE.produzido[etapa] || {};
  const linha = (rot, c, hint) => {
    const atual = Number(prod[c] || 0);
    return `<div class="flex items-center gap-3">
      <span class="w-20 shrink-0 text-sm font-semibold text-slate-300">${esc(rot)}</span>
      <span class="w-16 shrink-0 text-xs tabular-nums text-slate-500">atual ${atual}</span>
      <input type="number" inputmode="numeric" step="1" class="inp aj-inp" data-c="${c}" placeholder="0 (+ soma, − tira)"
             aria-label="Ajuste em ${esc(hint || rot)}" />
    </div>`;
  };
  // -1 = o que veio do QR (que desde 2026-07-21 marca só o total, sem tamanho).
  // Fica em cima e separado, senão o admin não consegue corrigir o lançamento do QR.
  $('modal-ajuste-grid').innerHTML =
    linha('Total (QR)', -1, 'o total lançado pelo QR')
    + '<p class="text-[11px] text-slate-500 pt-1">abaixo, por tamanho (lançamentos manuais e histórico):</p>'
    + sizes.map((rot, c) => linha(rot, c, 'tamanho ' + rot)).join('');
}
```

E o salvamento, `web/app-ficha.js:1155-1176`:

```js
async function saveAjuste() {
  if (!AJUSTE) return;
  const etapa = $('modal-ajuste-etapa').value;
  const ajustes = {};
  document.querySelectorAll('.aj-inp').forEach((i) => {
    const n = parseInt(i.value, 10);
    if (Number.isFinite(n) && n !== 0) ajustes[i.dataset.c] = n;
  });
  ...
  try { d = await srv('POST', 'api/ficha.php', { action: 'ajustar', id: AJUSTE.id, etapa, ajustes, obs: $('modal-ajuste-obs').value }); }
```

`AJUSTE` é montado em `openAjusteModal(id)`, `web/app-ficha.js:1117-1132`:

```js
async function openAjusteModal(id) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  ...
  try { d = await srv('GET', 'api/ficha.php?action=producao&id=' + encodeURIComponent(id)); }
  ...
  AJUSTE = { id, modelo: d.modelo || 'adulto', produzido: d.produzido || {} };
```

### 2. O servidor grava DELTA, com histórico — e continua assim

`web/api/ficha.php:319-374` (`action === 'ajustar'`): valida tudo antes de gravar qualquer
coisa, aplica piso 0 (`if ($delta < 0 && $atual + $delta < 0) $delta = -$atual;`), **insere
uma linha nova** em `producao_apontamentos` por ajuste (append-only, com quem/quando/IP/obs)
e chama `audit('ficha_ajuste', ...)`.

⚠️ **Este plano NÃO muda o contrato do servidor.** A conversão "número absoluto → delta"
acontece no **cliente**, exatamente como a tela do QR já faz. Assim o histórico, o piso 0, a
validação e o registro de quem alterou continuam intactos — que é o que o próprio modal
promete ao usuário ("Fica registrado quem alterou").

**Exemplar no repositório**: `web/op.php:275-296`.

```js
    /** o que o encarregado digitou em cada célula (absoluto, não delta). */
    function lerTams() { ... }
    /** o que será GRAVADO: a diferença de CADA tamanho contra o que já estava salvo. */
    function deltaTams() {
      const salvo = feitoTams(selSetor);
      return lerTams().map((n, c) => n - (salvo[c] || 0));
    }
```

Copie **este** desenho.

### 3. O endpoint que o modal usa não devolve a grade

`web/api/ficha.php:142-152`:

```php
if ($method === 'GET' && ($_GET['action'] ?? '') === 'producao') {
  ...
  $payload = json_decode($f['payload'] ?: '{}', true) ?: [];
  json_out(['ok' => true, 'produzido' => $prod, 'modelo' => modelo_da_ficha($payload)]);
}
```

Ele **já lê `$payload`** — só não devolve a `grade`. Sem a grade por tamanho, o cliente não
tem como mostrar o número presumido tamanho a tamanho. É 1 linha (passo 1).

O `processo` (a marcação `done`) e a `meta` total **já estão** disponíveis no cliente, em
`PROD_FICHAS` (vindo de `action=list`) — o `f` que `openAjusteModal` já tem em mãos.

### ⚠️ 4. A armadilha: materializar pela metade zera o resto

A regra da presunção, `web/inc/etapas.php:83-88`:

```php
function conta_da_etapa(array $processo, string $etapa, int $porTamanho, int $totalApontado, int $metaTotal): int {
  $presumido = $porTamanho === 0 && !empty($processo[$etapa]['done']) && $metaTotal > 0;
  $base      = $presumido ? $metaTotal : $porTamanho;
  $residuo   = max(0, $totalApontado - $base);
  return $base + $residuo;
}
```

A presunção **cai no instante em que existir um único tamanho lançado** (`$porTamanho === 0`
deixa de valer). Consequência, se o modal pré-preencher os tamanhos com a grade e o operador
mudar **um** deles e salvar:

- vai para o servidor só o tamanho mudado (os outros dão delta 0 contra o salvo, que é 0);
- `por_tam` deixa de ser 0 → `presumido` vira **false**;
- os outros tamanhos, que nunca foram gravados, valem **0**;
- a ficha cai de **"21 de 21"** para **"3 de 21"**, em todas as telas, sem erro nenhum.

`web/op.php:216-218` já avisa o usuário sobre exatamente isso na tela do QR:

```
Setor concluído sem lançar tamanho — estamos contando a grade da ficha (…) como feita.
Só mexa aqui se o real foi outro: o que você gravar passa a valer no lugar da ficha,
então escreva TODOS os tamanhos, não só o que mudou.
```

**O passo 4 deste plano existe só para impedir esse colapso.** Não o simplifique.

### ⚠️ 5. O balde `-1` e a dupla contagem

A linha "Total (QR)" é o tamanho `-1`: o balde "total sem tamanho" usado entre 2026-07-21 e
2026-08-10 (`web/inc/tamanhos.php:11-14`). Ele **conta no total** mas não cabe em célula
nenhuma, e `feitoTams()`/`conta_da_etapa()` o ignoram no cálculo da presunção.

Se o modal materializar a grade **e** deixar o balde `-1` como está, `por_tam` vira M e
`totalApontado` vira M+R — e `conta_da_etapa` devolve `M + max(0, (M+R) − M)` = **M+R**.
O número **cresce sozinho** por causa de um salvamento que o operador achou que não mudava
nada. Por isso, ao materializar, o balde `-1` é **zerado junto** (passo 4c): escrito o
detalhe por tamanho, o total sem separação está superado; manter os dois é contar duas vezes.
O histórico não se perde — a gravação é append-only e passa pelo `audit()`.

### Convenções da casa

- Comentário em português explicando o **porquê**.
- ⚠️ A regra da presunção já existe em **dois** lugares, cada um com um comentário apontando
  para o outro: `conta_da_etapa()` em `web/inc/etapas.php:83` (PHP, por totais) e
  `presumido()` em `web/op.php:258` (JS, por tamanho). Este plano cria a **terceira**. Ela
  **tem que** vir com o mesmo comentário-gêmeo apontando para as outras duas — é a convenção
  do repositório para regra duplicada (veja `web/op.php:255-257`).
- Helpers existentes: `esc()`, `nf()`, `$()`, `srv()`. Não recrie.

## Comandos que você vai precisar

| Objetivo | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/ficha.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-ficha.js` | exit 0, sem saída |
| Etapas da ficha | `bash deploy/test-etapas-da-ficha.sh` | exit 0 |
| Etapa concluída conta | `bash deploy/test-conta-etapa.sh` | exit 0 |
| Tamanhos | `bash deploy/test-tamanhos-16.sh` | exit 0 |
| Grade do QR | `node deploy/test-op-por-tamanho.mjs` | exit 0 |
| Servidor local | `php -S localhost:8100 -t web` | requer `painel-config.php` acima do docroot |

⚠️ **O `grep` deste ambiente mente com `$` e parênteses** — use `grep -F` com aspas simples
para padrões com cifrão. Contagens que possam incluir comentário que este plano manda colar
são **mínimos**; **nunca apague comentário para o contador bater.**

## Escopo

**Em escopo**:
- `web/api/ficha.php` — **só** a resposta do `action=producao` (1 linha, passo 1)
- `web/app-ficha.js` — `openAjusteModal`, `renderAjusteGrid`, `saveAjuste`
- `web/ficha.php` — **só a linha 398**, o texto de ajuda do modal (passo 3)
- `deploy/test-op-por-tamanho.mjs` — asserções novas (passo 5)
- `plans/README.md` — sua linha de status

**Fora de escopo**:
- `web/api/ficha.php`, bloco `action === 'ajustar'` (linhas ~319-374) — **o contrato
  continua sendo delta**. Não mude para absoluto no servidor: você perderia o piso 0, a
  validação-antes-de-gravar e o append-only do histórico.
- `web/inc/etapas.php` — `conta_da_etapa()` está correta e é usada por três telas.
- `web/op.php` — a tela do QR não muda aqui (o zero grudento é o **plano 215**).
- A caixa "concluir etapa" (`web/app-ficha.js:1088-1103`), que também manda `action:'ajustar'`
  com `{'-1': delta}`. Ela tem outro propósito e continua como está.
- Qualquer migração de dado. Nada de reescrever apontamento antigo em lote.

## Git

- Branch: `advisor/216-ajuste-absoluto` (a partir do branch do plano 214)
- Estilo de commit: `fix(ficha): o ajuste de quantidade passa a receber o número, não o delta`
- **Não** faça push nem abra PR sem o operador pedir.

## Passos

### Passo 1: `action=producao` passa a devolver a grade

Em `web/api/ficha.php`, na resposta do `action=producao` (linha ~151):

```php
  // Plano 216: a grade vai junto porque o modal "Ajustar" precisa mostrar o número
  // PRESUMIDO por tamanho (etapa concluída sem lançar tamanho conta a grade da ficha —
  // regra do plano 210). O payload já está decodificado aqui; é só não descartá-lo.
  json_out(['ok' => true, 'produzido' => $prod, 'modelo' => modelo_da_ficha($payload),
            'grade' => $payload['grade'] ?? []]);
```

**Verifique**:
- `php -l web/api/ficha.php` → `No syntax errors detected`
- `grep -cF "'grade' =>" web/api/ficha.php` → **≥ 1**
- `bash deploy/test-etapas-da-ficha.sh` → exit 0

### Passo 2: `AJUSTE` guarda o que falta para calcular a presunção

Em `web/app-ficha.js`, em `openAjusteModal` (linha ~1130), guarde também a grade, o
`processo` e a meta — os três já estão disponíveis:

```js
  // Plano 216: `grade`/`processo`/`meta` entram para o modal conseguir mostrar o número
  // presumido (etapa concluída à mão sem lançar tamanho). `f` vem de PROD_FICHAS, que é a
  // resposta de action=list — ela já traz processo e meta.
  AJUSTE = { id, modelo: d.modelo || 'adulto', produzido: d.produzido || {},
             grade: d.grade || [], processo: f.processo || {}, meta: Number(f.meta || 0) };
```

Atualize também o comentário da declaração de `AJUSTE` (linha ~1116).

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `grep -cF 'processo: f.processo' web/app-ficha.js` → **≥ 1**

### Passo 3: o modal mostra O NÚMERO (e avisa quando ele vem da ficha)

Reescreva `renderAjusteGrid()` (linhas ~1133-1153). Alvo:

```js
/** meta por tamanho: soma as LINHAS da grade na mesma coluna (mesma conta do QR). */
function ajusteMetaTams(sizes) {
  return sizes.map((_, c) =>
    (AJUSTE.grade || []).reduce((s, linha) => s + Number((linha || {})[c] ?? 0), 0));
}

/** Etapa CONCLUÍDA sem nenhum tamanho lançado = fez o que a ficha pede.
    ⚠️ TRIGÊMEA de conta_da_etapa() em web/inc/etapas.php (PHP, por totais) e de
    presumido() em web/op.php (JS, por tamanho). As três têm que concordar — se
    divergirem, é bug. Mudou aqui, confira nas outras duas.
    (Sem número de linha de propósito: o plano 215 desloca as linhas de op.php.) */
function ajustePresumido(etapa, sizes) {
  const prod = AJUSTE.produzido[etapa] || {};
  const porTam = sizes.reduce((s, _, c) => s + Number(prod[c] || 0), 0);
  return porTam === 0 && !!AJUSTE.processo?.[etapa]?.done
      && ajusteMetaTams(sizes).some((n) => n > 0);
}

function renderAjusteGrid() {
  if (!AJUSTE) return;
  const etapa = $('modal-ajuste-etapa').value;
  const sizes = SIZE_SETS[AJUSTE.modelo] || SIZE_SETS.adulto;
  const prod  = AJUSTE.produzido[etapa] || {};
  const presumido = ajustePresumido(etapa, sizes);
  const metaTams  = ajusteMetaTams(sizes);

  // Plano 216: o campo passou a ser o NÚMERO, não o quanto somar. `data-salvo` guarda o que
  // está GRAVADO (base do delta no salvamento); o `value` é o que a tela CONTA — que difere
  // do gravado exatamente no caso presumido. Mesmo desenho da tela do QR (web/op.php:275-296).
  const linha = (rot, c, hint, opts = {}) => {
    const salvo = Number(prod[c] || 0);
    const mostra = opts.mostra ?? salvo;
    return `<div class="flex items-center gap-3">
      <span class="w-20 shrink-0 text-sm font-semibold text-slate-300">${esc(rot)}</span>
      <input type="number" inputmode="numeric" min="0" step="1" class="inp aj-inp" data-c="${c}"
             data-salvo="${salvo}" data-mostra="${mostra}" value="${mostra}"
             ${opts.disabled ? 'disabled' : ''}
             aria-label="Quantidade em ${esc(hint || rot)}" />
    </div>`;
  };

  const aviso = presumido
    ? `<p class="text-[11px] text-brand-amber pb-1">Etapa concluída sem lançar tamanho — estamos
       contando a grade da ficha (${nf(AJUSTE.meta)} peças) como feita, e é ela que aparece abaixo.
       Se você salvar, esses números passam a valer no lugar da ficha: confira TODOS os tamanhos,
       não só o que você quer mudar. O "Total (QR)" é zerado junto, para não contar duas vezes.</p>`
    : '';

  $('modal-ajuste-grid').innerHTML = aviso
    // -1 = o balde "total sem tamanho" do QR antigo (2026-07-21 a 2026-08-10). Fica em cima e
    // separado, senão o admin não consegue corrigir aquele lançamento. Com a presunção em pé
    // ele é somente-leitura: editá-lo junto com a materialização daria dupla contagem.
    + linha('Total (QR)', -1, 'o total lançado pelo QR', { disabled: presumido })
    + '<p class="text-[11px] text-slate-500 pt-1">abaixo, por tamanho (escreva o total que a etapa passa a ter):</p>'
    + sizes.map((rot, c) => linha(rot, c, 'tamanho ' + rot,
        presumido ? { mostra: metaTams[c] } : {})).join('');
}
```

Atualize também o texto de ajuda do modal, em **`web/ficha.php:398`** (verificado neste
commit — confirme com `grep -n 'Some (+)' web/ficha.php`):

```html
      <p class="text-[11px] text-slate-500">Some (+) ou tira (−) peças por tamanho. Fica registrado quem alterou. Nunca abaixo de 0.</p>
```

Troque por texto que descreva a gramática nova, por exemplo:

```html
      <p class="text-[11px] text-slate-500">Escreva o total que cada tamanho passa a ter. Fica registrado quem alterou. Nunca abaixo de 0.</p>
```

Esta é a **única** linha de `web/ficha.php` que este plano toca.

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `grep -cF 'data-salvo' web/app-ficha.js` → **≥ 2** (o atributo e a leitura do passo 4)
- `grep -cF 'ajustePresumido' web/app-ficha.js` → **≥ 2**
- `grep -cF '+ soma, − tira' web/app-ficha.js` → **0**
- `grep -rn 'Some (+)' web/` → nenhuma ocorrência sobrando com a gramática antiga

### Passo 4: salvar converte absoluto → delta, e materializa por inteiro quando presumido

Reescreva `saveAjuste()` (linhas ~1155-1176). Preserve tudo que já existe (o `disabled` do
botão, a mensagem de sucesso, o `AJUSTE.produzido[etapa] = d.totais`, o re-render). O que
muda é a montagem de `ajustes`:

```js
async function saveAjuste() {
  if (!AJUSTE) return;
  const etapa = $('modal-ajuste-etapa').value;
  const sizes = SIZE_SETS[AJUSTE.modelo] || SIZE_SETS.adulto;
  const presumido = ajustePresumido(etapa, sizes);
  const campos = [...document.querySelectorAll('.aj-inp')];

  // "mudou" se mede contra o que a tela MOSTRAVA, não contra o gravado: com a presunção em
  // pé os dois diferem, e comparar com o gravado acusaria mudança em campo que ninguém tocou.
  const mudou = campos.some((i) => {
    const n = parseInt(i.value, 10);
    return Number.isFinite(n) && n !== Number(i.dataset.mostra);
  });

  const msg = $('modal-ajuste-msg');
  msg.classList.remove('hidden');
  if (!mudou) { msg.textContent = 'Nada mudou — escreva o número novo em algum tamanho.'; msg.className = 'text-sm text-brand-amber'; return; }

  const ajustes = {};
  campos.forEach((i) => {
    const n = parseInt(i.value, 10);
    if (!Number.isFinite(n) || n < 0) return;
    // o servidor continua recebendo DELTA (piso 0, validação e append-only do histórico
    // vivem lá) — a conversão é aqui, igual à tela do QR (web/op.php deltaTams()).
    const delta = n - Number(i.dataset.salvo);
    if (delta !== 0) ajustes[i.dataset.c] = delta;
  });

  // ⚠️ MATERIALIZAÇÃO. Com a presunção em pé, gravar só o tamanho que o operador mexeu
  // derruba a presunção (por_tam deixa de ser 0) e TODOS os outros tamanhos passam a valer
  // 0: a ficha cairia de "21 de 21" para "3 de 21", em todas as telas, sem erro nenhum.
  // Então gravamos a grade INTEIRA que a tela mostrava, e zeramos o balde -1 junto — senão
  // conta_da_etapa() somaria o resíduo por cima e o número CRESCERIA sozinho.
  if (presumido) {
    campos.forEach((i) => {
      const c = i.dataset.c;
      if (c === '-1') return;
      const n = parseInt(i.value, 10);
      if (Number.isFinite(n) && n > 0) ajustes[c] = n - Number(i.dataset.salvo);
    });
    const resto = Number((AJUSTE.produzido[etapa] || {})['-1'] || 0);
    if (resto > 0) ajustes['-1'] = -resto;
  }

  if (!Object.keys(ajustes).length) { msg.textContent = 'Nada para ajustar.'; msg.className = 'text-sm text-brand-amber'; return; }
  $('modal-ajuste-save').disabled = true;
  let d;
  try { d = await srv('POST', 'api/ficha.php', { action: 'ajustar', id: AJUSTE.id, etapa, ajustes, obs: $('modal-ajuste-obs').value }); }
  catch (_) { d = null; }
  $('modal-ajuste-save').disabled = false;
  if (!d || d.ok === false) { msg.textContent = (d && d.message) || 'Erro ao salvar.'; msg.className = 'text-sm text-brand-red'; return; }
  AJUSTE.produzido[etapa] = d.totais || {};
  renderAjusteGrid();   // repinta com os valores novos (não limpe os campos: eles são o número)
  msg.textContent = `${d.aplicados} ajuste${d.aplicados === 1 ? '' : 's'} salvo${d.aplicados === 1 ? '' : 's'} — registrado no seu nome. O dashboard já reflete.`;
  msg.className = 'text-sm text-emerald-400';
}
```

⚠️ A linha `document.querySelectorAll('.aj-inp').forEach((i) => { i.value = ''; });` do código
antigo **sai**: com campos absolutos, esvaziar depois de salvar mostraria "0 peças" onde
acabou de haver gravação. O `renderAjusteGrid()` já repinta com os totais devolvidos.

⚠️ Campo `disabled` **não** aparece em `querySelectorAll('.aj-inp')`? **Aparece sim** —
`disabled` não afeta o seletor. Por isso o ramo da materialização pula `c === '-1'`
explicitamente em vez de confiar em o campo estar desabilitado.

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `grep -cF 'dataset.salvo' web/app-ficha.js` → **≥ 2**
- `grep -cF "i.value = ''" web/app-ficha.js` → **0** dentro de `saveAjuste` (confira
  visualmente; a string pode existir legitimamente em outro ponto do arquivo)
- `grep -cF "ajustes['-1'] = -resto" web/app-ficha.js` → **≥ 1**

### Passo 5: travar a aritmética no teste puro

Em `deploy/test-op-por-tamanho.mjs` (que já replica as funções puras da presunção — **leia-o
inteiro antes**), acrescente um bloco que trava as duas contas deste plano:

```js
// Plano 216: materializar a presunção tem que ser NEUTRO no número que as telas mostram.
// Antes: etapa concluída à mão, nada por tamanho, meta 21, balde -1 com 5 → conta 21.
// Depois de gravar a grade inteira E zerar o -1 → por_tam 21, total 21 → conta 21.
// Se o -1 NÃO for zerado, total vira 26 e o número cresce sozinho — é o bug que o
// zeramento evita.
{
  const meta = [3, 3, 3, 3, 3, 3, 3];              // 21 no total
  const conta = (porTam, total) => {
    const presum = porTam === 0 && true && meta.reduce((a, b) => a + b, 0) > 0;
    const base = presum ? meta.reduce((a, b) => a + b, 0) : porTam;
    return base + Math.max(0, total - base);
  };
  assert.equal(conta(0, 5), 21, 'antes: presumido, o resíduo de 5 não muda o número');
  assert.equal(conta(21, 21), 21, 'depois de materializar e zerar o -1: mesmo número');
  assert.equal(conta(21, 26), 26, 'sem zerar o -1, o número cresceria para 26');
  console.log('ok: materializar a presunção é neutro quando o balde -1 é zerado junto');
}
```

⚠️ **Honestidade sobre o que este teste prova**: ele exercita uma **cópia** da regra, não o
código de `web/app-ficha.js`. Prova a **aritmética** da decisão; **não** prova que o modal
monta o payload certo. Isso é o passo 6. (Este repositório já teve teste-espelho verde com
produção errada — não trate este bloco como cobertura do modal.)

**Verifique**: `node deploy/test-op-por-tamanho.mjs` → exit 0, com a linha nova.

### Passo 6: prova no navegador (obrigatória — é a única prova real)

```
php -S localhost:8100 -t web
# abra http://localhost:8100/ficha.php → aba Produção
```

Você precisa de **duas** fichas para cobrir os dois caminhos. Se o banco local não tiver,
crie: uma ficha com grade preenchida e uma etapa marcada como concluída **sem** lançar
tamanho (caso presumido); e outra com apontamento por tamanho de verdade (caso normal).

**Caso normal (sem presunção)**:
1. Abra "Ajustar quantidade" numa etapa que tenha números por tamanho. Cada campo mostra o
   número **gravado**, não vazio, e **sem** o texto "(+ soma, − tira)".
2. Troque um tamanho de `12` para `15` e salve. A mensagem confirma o registro.
3. O card da ficha na aba Produção passa a mostrar **3 peças a mais** naquela etapa — não 15
   a mais. (Se somou 15, a conversão absoluto→delta não está acontecendo.)
4. Reabra o modal: o campo mostra `15`.

**Caso presumido**:
5. Abra o modal numa etapa concluída à mão sem tamanho lançado. Deve aparecer o **aviso
   âmbar**, os campos por tamanho pré-preenchidos com a **grade da ficha** (não zeros), e o
   campo "Total (QR)" **desabilitado**.
6. **Sem mexer em nada**, clique em "Salvar ajuste": tem que dizer **"Nada mudou"** e **não**
   gravar. (Se gravar, o `mudou` está comparando contra o gravado em vez do mostrado.)
7. Agora mude **um** tamanho e salve. Reabra o modal e confirme que **todos** os tamanhos
   têm número — não só o que você mexeu. Este é o teste do colapso: se os outros vierem `0`,
   a materialização do passo 4 não rodou. **É a verificação mais importante deste plano.**
8. Confira, na aba Produção e no Painel → Processos, que o total da etapa mudou **só** pela
   diferença que você digitou. Se pulou para um número maior, o balde `-1` não foi zerado.

Anote o resultado dos 8 itens no relatório final.

## Plano de teste

- `deploy/test-op-por-tamanho.mjs`: o bloco do passo 5, com a ressalva de honestidade.
- Suítes que não podem regredir: `bash deploy/test-conta-etapa.sh`,
  `bash deploy/test-etapas-da-ficha.sh`, `bash deploy/test-tamanhos-16.sh`,
  `php deploy/test-ficha-delete.php`.
- O passo 6 é a prova do modal e **não pode ser substituído** por teste puro.

## Critérios de pronto

- [ ] `php -l web/api/ficha.php` → `No syntax errors detected`
- [ ] `node --check web/app-ficha.js` → exit 0
- [ ] `node deploy/test-op-por-tamanho.mjs` → exit 0, com as asserções novas
- [ ] `bash deploy/test-conta-etapa.sh` → exit 0
- [ ] `bash deploy/test-etapas-da-ficha.sh` → exit 0
- [ ] `bash deploy/test-tamanhos-16.sh` → exit 0
- [ ] `grep -cF '+ soma, − tira' web/app-ficha.js` → 0
- [ ] `grep -cF "ajustes['-1'] = -resto" web/app-ficha.js` → ≥ 1
- [ ] `ajustePresumido()` tem o comentário-gêmeo citando `web/inc/etapas.php` **e** `web/op.php`
- [ ] O bloco `action === 'ajustar'` de `web/api/ficha.php` está **inalterado**
      (`git diff web/api/ficha.php` mostra só a linha do `json_out` do passo 1)
- [ ] Passo 6 feito no navegador: os 8 itens conferidos e anotados, com destaque para o 7
- [ ] `git status` sem arquivo fora do escopo
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte, sem improvisar, se:

- Os trechos de "Estado atual" não baterem com o código vivo.
- `conta_da_etapa()` em `web/inc/etapas.php` não for mais a função das linhas 83-88 citadas —
  toda a aritmética deste plano depende dela.
- No item 7 do passo 6 os tamanhos não mexidos vierem `0`. **Não remende no servidor**: o
  bug está no ramo `if (presumido)` do passo 4.
- No item 8 o total pular para mais do que você digitou: o balde `-1` não foi zerado.
  Confira `ajustes['-1']` no payload da requisição (aba Network) antes de mudar qualquer coisa.
- Você concluir que o servidor precisa aceitar valor absoluto. **Não mude o contrato** — pare
  e reporte; isso é decisão de outro plano, e perderia o piso 0 e o append-only do histórico.
- Uma ficha tiver `presumido` verdadeiro **e** balde `-1` **maior que a meta**. Nesse caso
  materializar faz o número **cair** (de R para M), o que pode estar certo mas não é neutro.
  Pare e reporte o id da ficha para o operador decidir.

## Notas de manutenção

- **A regra da presunção agora existe em TRÊS lugares**: `conta_da_etapa()`
  (`web/inc/etapas.php:83`, PHP/totais), `presumido()` (`web/op.php:258`, JS/por tamanho) e
  `ajustePresumido()` (`web/app-ficha.js`, JS/por tamanho). Os três se apontam por comentário
  — a convenção da casa para regra duplicada. **Terceira cópia é o limite**: se aparecer uma
  quarta, extraia a versão JS para `web/app-shared.js` e faça `web/op.php` carregá-lo.
  Não faça essa extração agora: `web/op.php` hoje não carrega `app-shared.js`, e mudar o que
  a tela do chão de fábrica baixa é risco desproporcional para este plano.
- **O revisor deve olhar com atenção**: (a) que `web/api/ficha.php` só mudou na linha do
  `json_out`; (b) o ramo `if (presumido)` do `saveAjuste`, que é onde mora todo o risco;
  (c) que `mudou` compara com `data-mostra` e o delta com `data-salvo` — trocar os dois é o
  erro mais fácil de cometer aqui e o mais difícil de ver.
- **Adiado de propósito**: aplicar a mesma exibição presumida às células da tela do QR
  (`web/op.php:209`, hoje `salvo[c] || 0` com um aviso em texto). A tela de lá tem a mesma
  armadilha e mereceria o mesmo tratamento; ficou fora porque mexer na tela da fábrica no
  mesmo lote que mexe no modal do admin dobra a superfície de risco. Faça depois deste, e
  reaproveite a decisão de materialização daqui.
