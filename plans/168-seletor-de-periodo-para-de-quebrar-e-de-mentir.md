# Plan 168: o seletor de período para de quebrar, para de mentir e para de aceitar data que não existe

> ✅ **EXECUTADO E REVISADO em 05/08/2026** — branch
> `worktree-agent-af32f50c95cb75138`, commit `cc5cb8e`. Aguarda merge (decisão do
> operador). Merge com o 169 verificado limpo. Detalhes em `plans/README.md`.
>
> 🔴 **ERRATA 1 — o Step 1b tem um critério que ele mesmo viola.** O comentário que
> o passo manda escrever contém literalmente `investimento, cliques` e
> `janela de 30 dias`, e o verify do MESMO passo exige essas strings em **zero**
> ocorrências. Quem copiar ao pé da letra reprova o próprio critério. A saída é
> parafrasear o comentário preservando o sentido — foi o que o executor fez.
>
> 🔴 **ERRATA 2 — a frase prescrita para o Orgânico está errada.** "os 2 gráficos
> seguem o recorte exato" induz a erro: são **3** gráficos na tela e **1 não segue**
> (`chart-fmt-eng`, engajamento por FORMATO, lê `win.by_format`, que não é
> recomposto). O texto que foi para produção nomeia os gráficos um a um.
>
> 🔴 **ERRATA 3 — o `max` não pode ser `new Date()`.** O plano sugeria
> `ultimosNDias(1)[1]` (hoje), mas a série termina antes de hoje — isso deixaria
> escolher um dia sem dado, que é o zero silencioso que este plano existe para matar.
> O teto sai do último ponto da série, simétrico ao piso.
>
> 📏 **Medição real do defeito** (harness em navegador, componente real): bloco de
> **134px** dentro de header de **81px**, **27px cortados acima** e 26px transbordando
> abaixo, com os **4 chips** cortados. O plano estimava ~150px e ~35px de cada lado.

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 2be5bed..HEAD -- web/app-shared.js web/index.php web/anuncios.php web/loja.php web/app-organico.js web/app-anuncios.js web/app-loja.js`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: BAIXO — layout e texto. Nenhum número muda de valor.
- **Depends on**: nenhum
- **Category**: correctness (UI quebrada + UI que informa errado)
- **Planned at**: commit `2be5bed`, 2026-08-04

## Why this matters

O operador mandou um print da tela **Orgânico** com a área do seletor de período
circulada: *"tudo nessa parte de data personalizada o layout ta quebrado e acho que
ele está pegando somente os 30 dias"*.

São **três defeitos distintos** empilhados no mesmo canto da tela. Vão juntos
porque são o mesmo componente e o mesmo clique do operador.

### 1. O controle é cortado ao meio

Ao clicar em "Personalizado", `periodoControl()` passa a devolver **três blocos
empilhados** — a linha de chips, os campos de data + Aplicar, e a ressalva. Isso dá
~150px de altura. Ele vive dentro de uma topbar de **altura fixa de 80px** com
`items-center`:

```html
<!-- web/index.php:49 -->
<div class="flex items-center gap-2 sm:gap-3 h-16 lg:h-20">
```

Um bloco de 150px centrado numa linha de 80px sobra ~35px para cima e ~35px para
baixo. O cabeçalho é `sticky top-0` (`index.php:46`), então os 35px de cima ficam
em Y negativo — fora da tela para sempre. E `web/theme.css:27` tem
`html, body { overflow-x: clip; }`, que impede rolar para revelar. **O que sobra
visível é a metade de baixo dos chips** — exatamente o print.

Confirmado: **3 páginas** hospedam o seletor nessa topbar — `web/index.php`,
`web/anuncios.php`, `web/loja.php`. As outras quatro telas com período
(`gestao.php`, `metas.php`, `relatorios.php`, `painel.php`) já o colocam num card
no corpo da página e **não quebram**. A correção não precisa ser inventada: já
existe no repositório, quatro vezes.

### 2. A ressalva mente — e é a origem literal do "só 30 dias"

```js
// web/app-shared.js:284-287
const ressalva = (o.modo === 'aproximado' && o.valor === 'custom')
  ? `<p class="text-[12px] text-slate-500 mt-2">No intervalo personalizado só o que é somável dia a dia
     (investimento, cliques e o gráfico) segue o recorte exato. Os demais números continuam na
     janela de 30 dias — eles são calculados na coleta, não aqui.</p>` : '';
```

Uma frase fixa, igual nas três telas. Três erros nela:

- **"investimento, cliques"** é vocabulário de **Anúncios**. No Orgânico esses
  números não existem (os KPIs são Publicações, Alcance, Views, Taxa de
  engajamento). Na Loja também não.
- **"cliques" está errado até em Anúncios**: `web/app-anuncios.js:191-196`
  recompõe só `spend` e `ctr`. O KPI de Cliques fica na janela. A própria página
  diz a verdade duas seções abaixo — *"só Investimento, CTR e o gráfico"*.
- **"janela de 30 dias" é literal.** A janela residual é o preset que estava
  ativo. Clique em "7 dias" e depois em "Personalizado": `WINDOW` continua `'7d'`,
  e a frase continua dizendo 30. **É daqui que sai a impressão de "está pegando
  somente os 30 dias".**

O componente **já tem** o mecanismo certo e não usado para isto — a opção
`dicaCustom`, que cada página passa e que já é escapada:

```js
// web/app-shared.js:280
${o.dicaCustom ? `<p class="text-[12px] text-slate-500 mt-1.5">${esc(o.dicaCustom)}</p>` : ''}
```

### 3. Data fora do alcance vira zero silencioso

Os campos de data saem **sem `min` e sem `max`**:

```js
// web/app-shared.js:271-276
<input type="date" id="${id}-de"  value="${esc(o.de || '')}"
       class="min-h-11 bg-ink-700 border border-line rounded-lg px-2.5 text-sm" aria-label="Data inicial">
```

Pedir maio de 2024 no Orgânico cai em `dailyInRange`, que é um `.filter()` seco
sobre a janela de 90 dias — devolve `[]`, e a tela mostra **0 publicações, 0 de
alcance, 0 views** como se fossem medições. O mesmo em Anúncios (R$ 0,00) e na Loja
(0 pedidos). Os limites reais dos dados hoje, medidos:

| tela | fonte | piso real |
|---|---|---|
| Orgânico | `analysis.windows['90d'].daily` | **2026-05-06** (68 pontos) |
| Anúncios | `windows['90d'].trend` | **2026-05-06** (86 pontos) |
| Loja | `LOJA.pedidos` (`RECENT_DAYS = 95`) | ~**2026-05-01** |

Só a tela de Metas hoje semeia um piso (`app-metas.js`, usando `primeiro_uso`).

> **Fora de escopo deste plano, de propósito**: fazer as janelas seguirem o
> intervalo de verdade (buscar do Meta/GA4 sob demanda) é outro problema, bem
> maior, e depende de decisão de infraestrutura. Aqui a tela passa a **dizer a
> verdade** sobre o que está mostrando. Ver "Maintenance notes".

## Current state

### O componente inteiro (`web/app-shared.js:252-293`)

```js
/* opts: { id, valor, de, ate, extras, limpavel, modo, nota, dicaCustom } */
function periodoControl(o) {
  const id = o.id;
  const presets = [...PERIODO_PADRAO, ...(o.extras || []), ['custom', 'Personalizado']];
  const chips = presets.map(([k, label]) => {
    const on = k === o.valor;
    return `<button type="button" data-per="${esc(k)}" role="tab" aria-selected="${on}"
      class="per-btn min-h-11 px-3.5 text-sm rounded-lg cursor-pointer transition-colors ${
        on ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 hover:text-white'}">${esc(label)}</button>`;
  }).join('');
  ...
  const campos = o.valor === 'custom' ? `
    <div class="flex flex-wrap items-center gap-2 mt-2.5">
      <input type="date" id="${id}-de"  value="${esc(o.de || '')}"
             class="min-h-11 bg-ink-700 border border-line rounded-lg px-2.5 text-sm" aria-label="Data inicial">
      <span class="text-slate-500 text-sm">até</span>
      <input type="date" id="${id}-ate" value="${esc(o.ate || '')}"
             class="min-h-11 bg-ink-700 border border-line rounded-lg px-2.5 text-sm" aria-label="Data final">
      <button type="button" id="${id}-go"
              class="min-h-11 px-4 text-sm rounded-lg bg-brand-blue text-white cursor-pointer font-medium">Aplicar</button>
      <span id="${id}-erro" class="text-sm text-brand-red"></span>
    </div>
    ${o.dicaCustom ? `<p class="text-[12px] text-slate-500 mt-1.5">${esc(o.dicaCustom)}</p>` : ''}` : '';

  const ressalva = (o.modo === 'aproximado' && o.valor === 'custom')
    ? `<p class="text-[12px] text-slate-500 mt-2">No intervalo personalizado só o que é somável dia a dia
       (investimento, cliques e o gráfico) segue o recorte exato. Os demais números continuam na
       janela de 30 dias — eles são calculados na coleta, não aqui.</p>` : '';

  return `<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div class="glass inline-flex p-1 rounded-xl gap-1" role="tablist" aria-label="Período">${chips}${limpar}</div>
      ${o.nota ? `<p class="text-[12px] text-slate-500">${esc(o.nota)}</p>` : ''}
    </div>${campos}${ressalva}`;
}
```

### A validação (`web/app-shared.js:296-321`)

```js
function periodoBind(root, o) {
  if (!root) return;
  const id = o.id;
  root.querySelectorAll('.per-btn').forEach((b) => b.addEventListener('click', () => {
    const v = b.dataset.per;
    o.onChange(v, { de: o.de, ate: o.ate });
  }));
  const go = document.getElementById(id + '-go');
  if (!go) return;
  go.addEventListener('click', () => {
    const de = document.getElementById(id + '-de').value;
    const ate = document.getElementById(id + '-ate').value;
    const erro = document.getElementById(id + '-erro');
    // Erro na própria linha, nunca alert(): alert() bloqueia a página inteira e,
    // dentro de navegador automatizado, trava a sessão.
    const dizer = (m) => { if (erro) erro.textContent = m; };
    if (!de || !ate) return dizer('Escolha as duas datas.');
    if (de > ate)    return dizer('A data inicial não pode ser maior que a final.');
    dizer('');
    o.onChange('custom', { de, ate });
  });
}
```

### O host quebrado (`web/index.php:44-70`, idêntico em `anuncios.php` e `loja.php`)

```html
      <header class="sticky top-0 z-30 lg-strong">
        <div class="px-4 sm:px-8">
          <!-- linha 1 -->
          <div class="flex items-center gap-2 sm:gap-3 h-16 lg:h-20">
            ...
            <div class="flex items-center gap-2 sm:gap-3 ml-auto shrink-0">
              <div id="periodo" class="shrink-0"></div>
              <!-- account chip (telas grandes) -->
              <?= user_chip($me) ?>
```

### O EXEMPLAR a copiar (`web/app-gestao.js:307-314`) — já funciona hoje

```js
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-2.5">
        <i data-lucide="calendar" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Período</h3>
        <span id="cli-range-hint" class="text-[12px] text-slate-500"></span>
      </div>
      <div id="cli-periodo"></div>
    </div>
```

### Onde o card vai entrar no Orgânico (`web/index.php:99-103`)

```html
          <div class="flex items-center gap-2">
            <i data-lucide="layout-dashboard" class="w-5 h-5 text-brand-blue"></i>
            <h2 class="font-display text-lg font-semibold text-white">1 · Visão geral do período</h2>
          </div>
          <p id="org-range-note" class="text-[12px] text-brand-amber"></p>
```

### Os três chamadores em modo aproximado

- `web/app-organico.js:76-77` — `periodoControl({ id: 'per', valor: ORG_RANGE ? 'custom' : WINDOW, de: r0.de, ate: r0.ate, modo: 'aproximado' })`
- `web/app-anuncios.js:157-158` — mesma forma, `id: 'ads'`
- `web/app-loja.js:664-665` — mesma forma, `id: 'loja'`

## Files in scope

- `web/app-shared.js` — só `periodoControl` e `periodoBind`
- `web/index.php`, `web/anuncios.php`, `web/loja.php` — só mover o `<div id="periodo">`
- `web/app-organico.js`, `web/app-anuncios.js`, `web/app-loja.js` — só a chamada de `periodoControl`/`periodoBind`

## Files explicitly OUT of scope

- **`web/app-gestao.js`, `web/app-metas.js`, `web/app-relatorios-numeros.js`, `web/app-painel.js`** — as quatro telas que já funcionam. Elas são o exemplar; **não** mexa nelas. Se sua mudança no componente as quebrar, você errou.
- **`web/theme.css`** — o `overflow-x: clip` existe por outro motivo. Não tirar.
- **Qualquer lógica de dados**: `dailyInRange`, `overviewFromDaily`, `windowFromRange`, `renderGrowth`, os endpoints PHP. **Nenhum número muda neste plano.**
- **`collector/`** — nada aqui vem do coletor.
- **A decisão de buscar dados ao vivo** para intervalos fora do alcance. Fora de escopo, ver "Maintenance notes".

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe JS | `node --check web/app-shared.js` | exit 0 |
| Sintaxe PHP | `php -l web/index.php` | `No syntax errors` |
| Balanço de `<div>` | ver Step 2 | igual antes e depois |

Não há test runner de JS neste repo. `node --check` + navegador é o padrão.

## Steps

### Step 1: o componente aceita ressalva e limites por página

Em `web/app-shared.js`, dentro de `periodoControl`:

**1a.** Acrescente `min`/`max` aos dois inputs (atributo nativo, zero JS):

```js
      <input type="date" id="${id}-de"  value="${esc(o.de || '')}"
             ${o.min ? `min="${esc(o.min)}"` : ''} ${o.max ? `max="${esc(o.max)}"` : ''}
             class="min-h-11 bg-ink-700 border border-line rounded-lg px-2.5 text-sm" aria-label="Data inicial">
```

e o mesmo par `min`/`max` no input `${id}-ate`.

**1b.** **Apague o bloco `const ressalva = ...` inteiro** (linhas ~284-287) e tire
`${ressalva}` do `return`. No lugar, no comentário do cabeçalho da função, registre
por quê:

```js
/* A ressalva do intervalo personalizado é de CADA PÁGINA, via `dicaCustom` — não do
   componente. Havia uma frase fixa aqui que mentia nas três telas onde aparecia:
   falava em "investimento, cliques" (vocabulário de Anúncios, que não existe no
   Orgânico nem na Loja) e dizia "janela de 30 dias" LITERALMENTE, mesmo quando o
   preset ativo era 7 — foi de onde saiu o "acho que está pegando só os 30 dias"
   do operador (plano 168). Quem sabe o que segue o recorte é a página. */
```

**1c.** Atualize a linha de `opts` do cabeçalho:

```js
/* opts: { id, valor, de, ate, extras, limpavel, modo, nota, dicaCustom, min, max } */
```

**Verify**:

```bash
node --check web/app-shared.js && echo "sintaxe ok"
grep -c 'investimento, cliques' web/app-shared.js   # esperado: 0
grep -c 'janela de 30 dias'     web/app-shared.js   # esperado: 0
grep -c 'o.min'                 web/app-shared.js   # esperado: >= 2
```

### Step 2: a validação recusa data fora do alcance

Em `periodoBind`, depois da checagem `de > ate`, acrescente:

```js
    // Fora do alcance dos dados: o filtro é um .filter() seco, então uma data
    // anterior ao piso devolve [] e a tela mostra "0 alcance / R$ 0,00 / 0 pedidos"
    // como se fossem medições. Zero com cara de medição é pior que recusar (168).
    if (o.min && de < o.min) return dizer(`Só temos dados a partir de ${dmy(o.min)}.`);
    if (o.max && ate > o.max) return dizer(`Não há dados depois de ${dmy(o.max)}.`);
```

`dmy()` já existe em `app-shared.js` e formata ISO → pt-BR.

⚠️ `periodoBind` recebe `o` do chamador; garanta que `min`/`max` sejam repassados
nas três páginas (Step 4). Se um chamador não passar, os dois `if` são no-op — o
comportamento atual, sem regressão.

**Verify**: `node --check web/app-shared.js` → exit 0, e
`grep -c 'Só temos dados a partir de' web/app-shared.js` → 1.

### Step 3: tirar o seletor da topbar de altura fixa

Nos **três** arquivos `web/index.php`, `web/anuncios.php`, `web/loja.php`:

**3a.** Remova a linha `<div id="periodo" class="shrink-0"></div>` de dentro da
`<div class="flex items-center gap-2 sm:gap-3 ml-auto shrink-0">` da topbar.
**Não remova** o `user_chip($me)` nem o botão de logout que ficam ao lado.

**3b.** Insira, no corpo da página, **logo antes** do bloco `1 · Visão geral…`
(em `index.php` isso é imediatamente antes da `<div class="flex items-center gap-2">`
que contém o `<h2>`; nas outras duas, antes do bloco equivalente), o card no mesmo
formato das quatro telas que já funcionam:

```html
          <div class="card rounded-2xl p-4">
            <div class="flex items-center gap-2 mb-2.5">
              <i data-lucide="calendar" class="w-4 h-4 text-brand-blue"></i>
              <h3 class="font-display font-semibold text-white text-sm">Período</h3>
            </div>
            <div id="periodo"></div>
          </div>
```

O `id="periodo"` **tem que ser preservado** — é o que o JS procura
(`$('periodo')` em `app-organico.js:75`, `app-anuncios.js`, `app-loja.js:662`).

**Verify**, por arquivo:

```bash
for f in web/index.php web/anuncios.php web/loja.php; do
  php -l "$f"
  echo -n "  $f  id=periodo: "; grep -c 'id="periodo"' "$f"     # esperado: 1 em cada
  echo -n "  $f  na topbar?: "; sed -n '/h-16 lg:h-20/,/<\/header>/p' "$f" | grep -c 'id="periodo"'  # esperado: 0
done
```

⚠️ **Balanço de `<div>`** — já houve um `</div>` órfão neste repo ao mover markup.
Confirme, por arquivo:

```bash
for f in web/index.php web/anuncios.php web/loja.php; do
  a=$(grep -o '<div' "$f" | wc -l); b=$(grep -o '</div>' "$f" | wc -l)
  echo "  $f  <div>=$a  </div>=$b  $([ "$a" = "$b" ] && echo OK || echo DESBALANCEADO)"
done
```
**STOP condition**: qualquer `DESBALANCEADO` → conserte antes de seguir.

### Step 4: cada página passa a SUA verdade e o SEU piso

Em cada uma das três, acrescente `dicaCustom`, `min` e `max` à chamada de
`periodoControl`, e repasse `min`/`max` ao `periodoBind`.

**`web/app-organico.js`** (`desenhaPeriodo`, ~linha 74). O piso é o primeiro dia da
série de 90 dias:

```js
  const d90 = ((DATA.analysis.windows['90d'] || {}).daily) || [];
  const piso = d90.length ? String(d90[0].date).slice(0, 10) : '';
  const hoje = ultimosNDias(1)[1];
  box.innerHTML = periodoControl({ id: 'per', valor: ORG_RANGE ? 'custom' : WINDOW,
    de: r0.de, ate: r0.ate, modo: 'aproximado', min: piso, max: hoje,
    dicaCustom: `No intervalo, os 4 cards do topo e os 2 gráficos seguem o recorte exato. `
      + `Crescimento, Top conteúdos, Baixo desempenho, Retenção e Formatos & horários `
      + `continuam na janela de ${WINDOW} — são calculados na coleta, não aqui.` });
  periodoBind(box, { id: 'per', de: r0.de, ate: r0.ate, min: piso, max: hoje, onChange: (v, r) => { /* inalterado */ } });
```

⚠️ Note `${WINDOW}` — a frase passa a dizer a janela REAL, não "30" fixo. Esse é
metade do conserto.

**`web/app-anuncios.js`** (~linha 157). Piso = primeiro dia de `windows['90d'].trend`:

```js
    dicaCustom: `No intervalo, só Investimento, CTR e o gráfico seguem o recorte exato. `
      + `ROAS, CPC, CPM, Alcance, Frequência, Cliques, campanhas, criativos e a IA `
      + `continuam na janela de ${ADS_WINDOW}.`
```

**`web/app-loja.js`** (~linha 664). Piso = data do pedido mais antigo em
`LOJA.pedidos`:

```js
    dicaCustom: `No intervalo, os números são recompostos dos pedidos do snapshot da `
      + `última coleta. A IA continua na janela de ${LOJA_WINDOW}.`
```

> Cada frase tem que descrever **aquela** tela. Se você não souber o que segue o
> recorte numa delas, leia o `applyOrgView`/equivalente e conte — não copie a frase
> de outra página. Foi exatamente isso que criou o defeito.

**Verify**:

```bash
for f in web/app-organico.js web/app-anuncios.js web/app-loja.js; do
  node --check "$f" || echo "FALHOU $f"
  echo -n "  $f dicaCustom: "; grep -c 'dicaCustom' "$f"   # esperado: 1 em cada
done
grep -c 'janela de ${WINDOW}'     web/app-organico.js   # esperado: 1
grep -c 'janela de ${ADS_WINDOW}' web/app-anuncios.js   # esperado: 1
```

### Step 5: navegador (obrigatório — é o único jeito de ver o conserto)

Se você não conseguir abrir o painel (precisa de `painel-config.php` acima do
docroot, gitignored), **diga isso no relatório** e liste o que ficou por conferir.
Se conseguir, nas **três** telas (Orgânico, Anúncios, Loja):

1. Clique em **Personalizado**. O bloco inteiro tem que aparecer: chips, campos,
   Aplicar e a ressalva — **nada cortado**.
2. O chip de logout e o nome do usuário continuam visíveis e clicáveis.
3. A ressalva fala da **tela em que você está** e cita a janela ativa.
4. Clique em "7 dias", depois em "Personalizado": a ressalva agora diz **7**, não 30.
5. Digite uma data anterior ao piso e clique Aplicar: aparece a mensagem em
   vermelho na linha, e **os números não mudam para zero**.
6. Um intervalo válido dentro do alcance continua funcionando como antes.
7. Console sem erro em nenhuma das três.

## Done criteria (checáveis por máquina)

```bash
node --check web/app-shared.js && node --check web/app-organico.js \
  && node --check web/app-anuncios.js && node --check web/app-loja.js && echo "JS ok"
for f in web/index.php web/anuncios.php web/loja.php; do php -l "$f"; done
test $(grep -c 'investimento, cliques' web/app-shared.js) -eq 0 && echo "ok: ressalva fixa saiu"
test $(grep -c 'janela de 30 dias'     web/app-shared.js) -eq 0 && echo "ok: '30 dias' literal saiu"
test $(grep -c 'dicaCustom' web/app-organico.js) -eq 1 && echo "ok: organico tem ressalva propria"
test $(grep -c 'dicaCustom' web/app-anuncios.js) -eq 1 && echo "ok: anuncios tem ressalva propria"
test $(grep -c 'dicaCustom' web/app-loja.js)     -eq 1 && echo "ok: loja tem ressalva propria"
test $(grep -c 'Só temos dados a partir de' web/app-shared.js) -eq 1 && echo "ok: recusa data fora do alcance"
# o seletor saiu da topbar nas 3, e existe 1 vez em cada
for f in web/index.php web/anuncios.php web/loja.php; do
  test $(grep -c 'id="periodo"' "$f") -eq 1 || echo "FALHA id em $f"
  test $(sed -n '/h-16 lg:h-20/,/<\/header>/p' "$f" | grep -c 'id="periodo"') -eq 0 || echo "FALHA ainda na topbar: $f"
done
# as 4 telas que já funcionavam continuam intactas
git diff --name-only | grep -E 'app-(gestao|metas|relatorios-numeros|painel)\.js' && echo "FALHA: mexeu em tela fora do escopo" || echo "ok: telas exatas intactas"
git status --short
```

## Test plan

Não há runner de JS neste repo (o padrão é `node --check` + navegador). O teste é
o Step 5, à mão.

**Um caso merece atenção especial e não é óbvio**: as **quatro telas que já
funcionavam** passam pelo mesmo `periodoControl`. Elas não passam `min`/`max` nem
`dicaCustom`, então os novos ramos têm que ser no-op para elas. Confirme abrindo
**Clientes & Vendas** e **Relatórios da loja** e usando o Personalizado: tem que
funcionar exatamente como antes, sem mensagem nova e sem campo bloqueado. Se você
não conseguir abrir o navegador, diga isso — este é o item mais importante da lista
de "não conferido".

## STOP conditions

Pare e reporte se:

- O balanço de `<div>` de qualquer um dos 3 `.php` não fechar depois de mover o markup.
- `$('periodo')` deixar de encontrar o container em qualquer das 3 telas (o JS
  falha silencioso: `if (!box) return`, e o seletor simplesmente some).
- Você precisar mexer em `app-gestao.js`, `app-metas.js`,
  `app-relatorios-numeros.js` ou `app-painel.js` para fazer algo funcionar. São o
  exemplar; se quebraram, a mudança no componente está errada.
- Você se pegar alterando `dailyInRange`, `overviewFromDaily`, `windowFromRange` ou
  qualquer cálculo. **Nenhum número muda neste plano.**
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: quem sabe o que segue o recorte é a **página**,
  não o componente. Uma frase de ressalva escrita dentro do `periodoControl` vai
  mentir em alguma tela — foi o que aconteceu.
- **O piso vem do dado, nunca escrito à mão.** `min` sai do primeiro ponto da série
  que a tela usa. Se a janela de 90d crescer ou encolher, o piso acompanha sozinho.
- **O que este plano NÃO resolve, de propósito**: fazer as seções pré-computadas
  (Top conteúdos, Retenção, Crescimento, IA) seguirem um intervalo arbitrário.
  Isso exige buscar do Meta/GA4 sob demanda, o que hoje esbarra em três coisas
  medidas: o GA4 não guarda nenhuma série diária (`ga4.json` só tem agregados por
  janela), o `follower_count` da Meta só retém 30 dias, e os tokens de
  Meta/GA4/Instagram **não existem no servidor** — só no Mac e no cofre do GitHub.
  É decisão de infraestrutura, não de front.
- **Se alguém acrescentar uma 8ª tela com período**: copie o card do corpo da
  página (o exemplar de `app-gestao.js:307-314`), **nunca** a topbar de altura fixa.
