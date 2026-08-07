# Plano 201: a ficha Walk ganha data de envio — no formulário, no papel e no acompanhamento

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/ficha.php web/app-ficha.js web/api/ficha.php web/assets/ficha_walk_2026v3_plate.png`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.
> **Se a PLACA (`.png`) tiver mudado, as coordenadas deste plano estão inválidas** —
> isso é STOP imediato, ver "STOP conditions".

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW (campo novo; nada existente muda de comportamento)
- **Depende de**: `plans/199-etapas-da-ficha-dependem-da-marca-e-do-dtf.md` — só para o
  Passo 4 (a listagem já expõe `brand` depois do 199). Os passos 1-3 rodam sem ele.
- **Categoria**: feature
- **Planejado em**: commit `28dc3f3`, 2026-08-06
- **Baseline revisado**: 2026-08-06 — parta do branch `advisor/199-etapas-da-ficha`
  (ver a nota abaixo, é obrigatória)

## ⚠️ ATUALIZAÇÃO DE BASELINE — leia antes do Passo 1

Este plano foi escrito contra `28dc3f3`. Comece com:

```
git merge --ff-only advisor/199-etapas-da-ficha
```

Se falhar, PARE e reporte. Duas mudanças desde que o plano foi escrito:

1. **A `main` avançou** para `13f0768`. Em arquivos deste plano, o único tocado foi
   `web/api/ficha.php`, e **apenas dentro do bloco `action=delete`** (plano 197) — que
   não é usado por nada aqui.
2. **O plano 199 foi executado.** Ele mexeu em dois arquivos deste plano:

   - **`web/api/ficha.php`** — a ação `action=list` agora extrai **três** campos do
     payload, não um. O trecho citado em "Estado atual" mostra só `data_entrega`; hoje
     o `try` tem também `json_extract(payload, '\$.brand') AS brand` e
     `json_extract(payload, '\$.checks.dtf') AS dtf`, e o `catch` tem as linhas
     equivalentes em PHP, mais um `foreach` de normalização depois. **Isso não muda o
     que você faz no Passo 4a** — acrescente `data_envio` no mesmo lugar, nos dois
     caminhos, seguindo o padrão que já está lá (agora com dois exemplos em vez de um).
   - **`web/app-ficha.js`** — a constante `ETAPAS` (9 linhas, no topo) **foi removida**,
     então tudo abaixo dela subiu ~9 linhas. `prodCard` também foi reescrito para usar
     `etapasDaFicha(f)`. **A linha do Passo 4b continua existindo com o mesmo conteúdo**
     (a que monta `entrega ' + dmy(f.data_entrega)`), só mudou de número.

**Números de linha**: todos os citados deslocaram. **Compare o CONTEÚDO dos trechos,
nunca o número** — o drift check vale para conteúdo.

**O critério `grep -c "'data_entrega')" → 2` continua válido**: o 199 não tocou nas
quatro ocorrências da condição de data. Confirme que são **4** antes de começar (é o
que prova que você precisa converter as quatro) e **2** depois.

**Cuidado com `grep` e cifrão**: dentro de aspas duplas o shell expande `$` antes do
grep ver. Para procurar `$.brand`/`$.vals.data_envio` use `grep -F` com aspas simples.
E nunca apague um comentário explicativo para fazer um contador fechar.

## Por que isso importa

Decisão do operador (2026-08-06): na ficha da marca **Walk**, além da data que a
produção tem que entregar, é preciso registrar **quando o pedido foi/será enviado** —
e essa data tem que sair **impressa no papel**, junto com o resto da ficha que vai
para o chão de fábrica. Ficha **Emaús** não tem data de envio: continua só com a data
de entrega da produção.

Isso é a metade "planejada" do par que o plano 200 completa: a data de envio é o que
se pretende, e a etapa **Envio** bipada no QR é o que aconteceu de fato.

## Estado atual

### O formulário — `web/ficha.php:225-236`

```html
          <!-- Produção / acabamento -->
          <div class="card rounded-2xl p-5 space-y-3">
            <h3 class="font-display font-bold text-white flex items-center gap-2"><i data-lucide="scissors" class="w-4 h-4 text-brand-violet"></i> Produção</h3>
            <div class="grid grid-cols-1 gap-3">
              <label class="block"><span class="lbl">Data de entrega</span><input data-bind="data_entrega" type="date" class="inp" /></label>
            </div>
            <div class="flex gap-4 pt-1" id="proc-group">
              <label class="chk"><input type="checkbox" data-check="dtf"><span>DTF</span></label>
              <label class="chk"><input type="checkbox" data-check="fotolito"><span>FOTOLITO</span></label>
            </div>
          </div>
```

### As coordenadas dos valores impressos — `web/app-ficha.js:23-36`

```js
// ---- valores de texto: caixa {l,t,w,h} em px do PSD v3 + tamanho de fonte (cqh) + alinhamento ----
const VALUES = {
  ref:          { l:340,  t:310,  w:1450, h:56, fz:FZ_SM, a:'left'   },
  cliente:      { l:490,  t:409,  w:540,  h:80, fz:FZ_LG, a:'left'   },
  nome:         { l:1064, t:409,  w:730,  h:80, fz:FZ_LG, a:'center' },
  data:         { l:1825, t:409,  w:430,  h:80, fz:FZ_LG, a:'center' },
  modelagem:    { l:495,  t:1748, w:355,  h:54, fz:FZ_SM, a:'left' },
  cor_tecido:   { l:447,  t:1830, w:403,  h:52, fz:FZ_SM, a:'left' },
  tipo_malha:   { l:522,  t:1915, w:330,  h:54, fz:FZ_SM, a:'left' },
  largura:      { l:377,  t:1997, w:475,  h:54, fz:FZ_SM, a:'left' },
  data_entrega: { l:1270, t:3222, w:690,  h:54, fz:FZ_SM, a:'left' },
  total1:       { l:2085, t:2444, w:200,  h:56, fz:FZ_SM, a:'left' },
  total2:       { l:2085, t:2563, w:200,  h:56, fz:FZ_SM, a:'left' },
};
```

O canvas é `{ w: 2480, h: 3508 }` (`web/app-ficha.js:19`) e cada caixa vira porcentagem
em `px2()` (linhas 80-85). O overlay é construído automaticamente a partir de `VALUES`
em `buildOverlay()` — `web/app-ficha.js:207-215`:

```js
  for (const [k, b] of Object.entries(VALUES)) {
    const d = document.createElement('div');
    d.className = 'ov' + (k==='total1'||k==='total2' ? ' num' : (b.a==='center' ? ' center' : ''));
    d.id = pfx + 'ov-' + k;
    setBox(d, b);
    d.style.fontSize = b.fz + 'cqh';
    if (b.a === 'left') d.style.paddingLeft = '0.4cqw';
    sheet.appendChild(d);
  }
```

**Consequência prática**: acrescentar uma chave em `VALUES` já cria o elemento na folha
principal E no preview (`pfx = 'pk-'`). Você não precisa mexer em HTML de overlay.

### A condição "é campo de data" está copiada em QUATRO lugares

`grep -n "data_entrega" web/app-ficha.js` mostra a mesma condição repetida:

| Linha | Função | O que faz |
|---|---|---|
| 162 | `applyPayload` (restaura rascunho) | converte para ISO e **preenche o `<input>`** |
| 306 | `applyValue` (operador digita) | pinta na folha |
| 526 | carregar ficha salva do servidor | converte para ISO e **preenche o `<input>`** |
| 863 | `paintSheet` (preview/peek) | pinta na folha |

**Os quatro precisam conhecer `data_envio`.** Se você mexer só nos que pintam a folha
(306 e 863), a data de envio some do formulário toda vez que uma ficha Walk salva for
aberta — o `<input type="date">` fica vazio porque `isDate` é falso e o valor não passa
por `toISO()`. É um defeito silencioso: o papel imprime certo e o campo aparece em
branco.

`web/app-ficha.js:160-165` (linha 162) e `web/app-ficha.js:524-529` (linha 526) são
idênticos entre si:

```js
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const inp = document.querySelector(`[data-bind="${k}"]`);
    const isDate = (k === 'data' || k === 'data_entrega');
    if (inp) inp.value = isDate ? toISO(v) : v;
    applyValue(k, isDate ? toISO(v) : v);
  });
```

`toISO` está definido em `web/app-ficha.js:560`.

O binding do formulário **é genérico** — `web/app-ficha.js:382-385`:

```js
function bindForm() {
  document.querySelectorAll('[data-bind]').forEach((inp) => {
    inp.addEventListener('input', () => applyValue(inp.dataset.bind, inp.value));
  });
```

Não há lista fixa de campos aceitos: um `data-bind` novo no HTML já é captado.

### O valor é escrito em DOIS lugares (os dois precisam da mudança)

`web/app-ficha.js:303-307` — quando o operador digita:

```js
function applyValue(key, raw) {
  STATE.vals[key] = raw;
  const ov = $('ov-' + key);
  if (ov) ov.textContent = (key==='data'||key==='data_entrega') ? fmtDate(raw) : raw;
}
```

`web/app-ficha.js:861-864` — quando a folha é repintada a partir de um payload salvo
(preview/peek, restauração de rascunho):

```js
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const el = g('ov-' + k);
    if (el) el.textContent = (k === 'data' || k === 'data_entrega') ? fmtDate(v) : v;
  });
```

Note que `paintSheet` **já tem a marca em mão** — `web/app-ficha.js:857`:

```js
  const src = LOGO_SRC[d.brand] || LOGO_SRC.emaus;
```

E a limpeza prévia, `web/app-ficha.js:851`, apaga todo `ov-*` antes de pintar:

```js
  Object.keys(VALUES).forEach((k) => { const el = g('ov-' + k); if (el) el.textContent = ''; });
```

### A marca — `web/app-ficha.js:313-322`

```js
function applyBrand(brand) {
  STATE.brand = brand;
  const src = LOGO_SRC[brand] || LOGO_SRC.emaus;
  ['header','tagless'].forEach((k) => {
    const el = $('ovlogo-' + k);
    if (el) el.style.backgroundImage = `url('${src}')`;
  });
  document.querySelectorAll('[data-brand]').forEach((b) =>
    b.classList.toggle('active', b.dataset.brand === brand));
}
```

`STATE.brand` começa em `'emaus'` (`web/app-ficha.js:103`) e o snapshot salva a chave
`brand` no payload (`web/app-ficha.js:447-453`).

### A coordenada da data de envio — MEDIDA, não chutada

A placa (`web/assets/ficha_walk_2026v3_plate.png`, 2480×3508) é arte fixa: o rótulo
"data de entrega:" está **gravado na imagem**, à esquerda da caixa de valor. Não existe
rótulo "data de envio" gravado — então o rótulo tem que ser **impresso junto do valor**.

A placa inteira tem uma marca d'água de linhas diagonais claras, então "pixel 100%
branco" não existe em lugar nenhum. O critério correto é *ausência de tinta escura*
(luminância < 200). Varrendo a coluna `x = 880..1960` da placa:

```
=== varredura por linha, x=880..1960 (coluna da data de entrega) ===
  livre y=3274..3399 (altura 126)

=== caixas candidatas para 'data de envio' (com rótulo impresso) ===
  l=880 t=3300 w=1080 h=54 -> LIVRE
  l=880 t=3295 w=1080 h=60 -> LIVRE
  l=880 t=3310 w=1080 h=54 -> LIVRE
  l=1270 t=3300 w=690 h=54 -> LIVRE

=== referência: a própria caixa data_entrega (deve estar livre) ===
  data_entrega l=1270 t=3222 w=690 h=54 -> LIVRE
```

**Use `{ l:880, t:3300, w:1080, h:54 }`**: começa mais à esquerda que a `data_entrega`
(l=1270) porque precisa comportar o rótulo impresso, fica logo abaixo dela, e termina
em y=3354 — bem acima do selo de prioridade, que ocupa `t:3396` (`web/app-ficha.js:93`).
Os vizinhos na mesma faixa: o checkbox FOTOLITO vai até y=3315 mas em `x=296..357`,
longe da coluna 880+.

### Convenções

- Comentários em português citando o número do plano.
- Coordenadas de PSD são declaradas em `VALUES`/`CHECKS`, nunca inline no DOM.
- `web/app-ficha.js:96-97` estabelece o precedente de coordenada anotada como
  calibrável: `// COORDENADA CALIBRÁVEL — ajuste medindo na placa se precisar.`

## Comandos que você vai precisar

| Objetivo | Comando | Esperado |
|----------|---------|----------|
| Sintaxe JS | `node --check web/app-ficha.js` | sem saída, exit 0 |
| Sintaxe PHP | `php -l web/ficha.php && php -l web/api/ficha.php` | OK nos dois |
| Servidor local | `php -S localhost:8100 -t web` | requer `.painel-config.php` |
| Teste do plano 199 | `bash deploy/test-etapas-da-ficha.sh` | `OK: 10/10` |

## Escopo

**Em escopo**:

- `web/ficha.php` (campo novo no bloco Produção)
- `web/app-ficha.js` (`VALUES`, `applyValue`, `paintSheet`, `applyBrand`, `prodCard`)
- `web/api/ficha.php` (Passo 4: expor `data_envio` na listagem)

**Fora de escopo** (NÃO toque):

- `web/assets/ficha_walk_2026v3_plate.png` e qualquer outro `.png` de placa. A arte é
  fixa; este plano imprime **por cima** dela. Não edite, não regenere, não recorte.
- `web/painel.php` — ele reusa o mesmo markup de preview e o mesmo `app-ficha.js`
  (`web/painel.php:19` e `127`), então herda a mudança de graça. Não precisa editar.
- `web/ficha-sheet.css` — as classes `.ov`/`.ov-x` já servem; não crie classe nova.
- A caixa `data_entrega` — não mova, não redimensione, não renomeie.
- O QR e a etapa **Envio** bipada no chão de fábrica — é o plano 200. Este campo é a
  data **planejada**; a etapa é o **realizado**. São dados diferentes, não unifique.

## Fluxo de git

- Branch: `advisor/201-data-de-envio`
- Estilo de commit: `plano 201: data de envio na ficha Walk`
- **NÃO** faça push nem abra PR a menos que o operador tenha mandado.
- `plans/` é gitignored → `git add -f plans/README.md`.

## Passos

### Passo 1: o campo no formulário

Em `web/ficha.php`, dentro do card "Produção" (linhas 228-230), acrescente o campo
**abaixo** da data de entrega, dentro do mesmo `grid`:

```html
            <div class="grid grid-cols-1 gap-3">
              <label class="block"><span class="lbl">Data de entrega</span><input data-bind="data_entrega" type="date" class="inp" /></label>
              <!-- Plano 201: só a marca Walk tem data de envio. applyBrand() mostra/esconde. -->
              <label class="block hidden" id="envio-wrap"><span class="lbl">Data de envio</span><input data-bind="data_envio" type="date" class="inp" /></label>
            </div>
```

O binding por `data-bind` é genérico (`web/app-ficha.js:382-385`, citado em "Estado
atual") — o campo novo já é captado sem cadastro em lista nenhuma.

**Verifique**:
`php -l web/ficha.php` → `No syntax errors detected`
`grep -c 'data-bind="data_envio"' web/ficha.php` → `1`

### Passo 2: a coordenada impressa e o texto com rótulo

Em `web/app-ficha.js`, acrescente a `VALUES`, logo abaixo de `data_entrega`:

```js
  // Plano 201: a placa v3 NÃO tem o rótulo "data de envio" gravado (só "data de
  // entrega:"), então o rótulo é impresso JUNTO do valor — por isso a caixa começa
  // mais à esquerda (l=880) que a data_entrega (l=1270) e é mais larga.
  // COORDENADA CALIBRADA por pixel-scan da placa: a faixa y=3274..3399 em x=880..1960
  // está livre de tinta (a marca d'água diagonal não conta). Abaixo dela só o selo de
  // prioridade, em t=3396. Se a arte da placa mudar, remeça antes de confiar nisto.
  data_envio:   { l:880,  t:3300, w:1080, h:54, fz:FZ_SM, a:'left' },
```

Ainda em `web/app-ficha.js`, junto de `fmtDate` (linha 301), crie a função que monta o
texto — ela é usada nos dois lugares que pintam a folha:

```js
// Plano 201: o que sai IMPRESSO na linha da data de envio. Vazio quando a ficha não
// é Walk (ficha Emaús não tem envio) ou quando a data não foi preenchida — assim o
// campo não deixa um rótulo solto no papel.
const textoDataEnvio = (brand, v) => (brand === 'walk' && v) ? 'data de envio: ' + fmtDate(v) : '';
```

**Verifique**:
`node --check web/app-ficha.js` → sem saída
`grep -c "data_envio:" web/app-ficha.js` → `1`

### Passo 3: os QUATRO caminhos que conhecem "campo de data"

A condição `(k === 'data' || k === 'data_entrega')` está copiada em 4 lugares (ver
"Estado atual"). Em vez de editar as quatro à mão — e esquecer uma —, declare a
pergunta uma vez, junto de `fmtDate` (linha 301):

```js
// Plano 201: quais chaves de `vals` são data. Estava copiada em 4 lugares
// (applyValue, paintSheet e os DOIS caminhos que carregam um payload salvo);
// esquecer um deles deixa o <input type="date"> vazio ao abrir a ficha.
const EH_DATA = (k) => k === 'data' || k === 'data_entrega' || k === 'data_envio';
```

Depois troque a condição inline pelos usos dela nas linhas **162** e **526**:

```js
    const isDate = EH_DATA(k);
```

**3a.** `applyValue` (linhas 303-307) passa a tratar a chave nova:

```js
function applyValue(key, raw) {
  STATE.vals[key] = raw;
  const ov = $('ov-' + key);
  if (!ov) return;
  if (key === 'data_envio')                       ov.textContent = textoDataEnvio(STATE.brand, raw);
  else if (key === 'data' || key === 'data_entrega') ov.textContent = fmtDate(raw);
  else                                             ov.textContent = raw;
}
```

**3b.** `paintSheet` (linhas 861-864) — aqui a marca vem do payload (`d.brand`), não
de `STATE`:

```js
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const el = g('ov-' + k);
    if (!el) return;
    if (k === 'data_envio')                    el.textContent = textoDataEnvio(d.brand, v);
    else if (k === 'data' || k === 'data_entrega') el.textContent = fmtDate(v);
    else                                        el.textContent = v;
  });
```

**3c.** `applyBrand` (linhas 313-322) precisa repintar quando a marca muda — senão,
trocar de Walk para Emaús deixa a data de envio impressa numa ficha Emaús. No fim
da função:

```js
  // Plano 201: a data de envio só existe na Walk — o campo some do formulário e a
  // linha some do papel quando a marca muda. O VALOR não é apagado de STATE.vals de
  // propósito: quem alterna Walk → Emaús → Walk por engano não perde o que digitou.
  const wrap = $('envio-wrap');
  if (wrap) wrap.classList.toggle('hidden', brand !== 'walk');
  const ovEnvio = $('ov-data_envio');
  if (ovEnvio) ovEnvio.textContent = textoDataEnvio(brand, STATE.vals.data_envio);
```

**Verifique**:
`node --check web/app-ficha.js` → sem saída
`grep -c "textoDataEnvio" web/app-ficha.js` → `4` (a definição + 3 usos)
`grep -c "EH_DATA" web/app-ficha.js` → `3` (a definição + as linhas 162 e 526)
`grep -c "'data_entrega')" web/app-ficha.js` → `2`

Esse último é o critério que pega o defeito silencioso: antes da sua mudança são **4**
linhas com `'data_entrega')` (as duas que pintam a folha + as duas que preenchem o
`<input>`). Depois têm que sobrar **2** — as que pintam, onde `data_envio` tem
tratamento próprio. Se ainda der 4, você converteu só os caminhos de pintura e o campo
do formulário vai abrir vazio.

### Passo 4: a data de envio aparece no acompanhamento

*(Este passo depende do plano 199, que já alterou os dois caminhos de `action=list`.)*

Sem isto, a data de envio só existe no papel — quem acompanha pela tela fica cego para
ela. É barato: a listagem já extrai `data_entrega` do payload pelo mesmo mecanismo.

**4a.** Em `web/api/ficha.php`, ação `list`, acrescente **nos dois caminhos** (o `try`
com `json_extract` e o `catch` que decodifica no PHP — o plano 199 explica por que os
dois importam):

no `try`, junto das outras colunas:

```sql
      json_extract(payload, '$.vals.data_envio') AS data_envio
```

no `catch`, junto de `$r['data_entrega'] = …`:

```php
      $r['data_envio'] = $payload['vals']['data_envio'] ?? null;
```

**4b.** Em `web/app-ficha.js`, na linha de resumo de `prodCard` (linha 731):

```js
        <p class="text-[11px] text-slate-500 truncate">${f.ref ? esc(f.ref) + ' · ' : ''}${f.data_entrega ? 'entrega ' + dmy(f.data_entrega) : 'sem data de entrega'}</p>
```

acrescente a data de envio ao fim, só para Walk:

```js
        <p class="text-[11px] text-slate-500 truncate">${f.ref ? esc(f.ref) + ' · ' : ''}${f.data_entrega ? 'entrega ' + dmy(f.data_entrega) : 'sem data de entrega'}${f.brand === 'walk' && f.data_envio ? ' · envio ' + dmy(f.data_envio) : ''}</p>
```

**Verifique**:
`php -l web/api/ficha.php` → `No syntax errors detected`
`grep -c "data_envio" web/api/ficha.php` → `2`
`node --check web/app-ficha.js` → sem saída

### Passo 5: prova visual no papel (o único passo que prova a coordenada)

Nenhuma verificação automática deste plano prova que a data **cai no lugar certo** na
folha. Só o olho.

1. `php -S localhost:8100 -t web`, faça login, abra **Ficha Técnica**
2. Marque a marca **Walk** → o campo "Data de envio" **aparece** no formulário
3. Preencha data de entrega **e** data de envio
4. No preview A4 à direita, confira **na própria tela**:
   - a linha `data de envio: 30/07/2026` aparece **abaixo** da linha "data de entrega:"
   - ela **não** encosta no selo de prioridade (a faixa colorida mais abaixo)
   - ela **não** invade os checkboxes DTF/FOTOLITO à esquerda
   - o tamanho do texto casa com o da data de entrega (mesma `fz`)
5. Clique em **Exportar PDF** e confira o mesmo no PDF gerado — é o que vai para o
   papel de verdade
6. Troque a marca para **Emaús** → o campo some do formulário **e** a linha some do
   preview, na hora
7. Volte para **Walk** → o valor digitado continua lá (não foi apagado)
8. **Salve**, recarregue a página e abra a ficha de novo. Confira as DUAS coisas:
   - o **campo do formulário** volta preenchido com a data *(prova a linha 526 — se
     este passo falhar, você editou só os caminhos que pintam a folha)*
   - a data volta **impressa** no preview *(prova `paintSheet`, que é um caminho
     diferente do `applyValue` do item 4)*
   Depois abra o preview pela aba Produção, clicando no nome da ficha — a data também
   tem que aparecer ali.
9. Abra a aba **Produção**: a linha da ficha Walk mostra `… · envio 30/07`
10. Console do navegador limpo — nenhum `ReferenceError`

**Verifique**: os 10 itens conferem. Se no item 4 a linha sair sobreposta a alguma
coisa, **não empurre a coordenada no chute**: reporte com uma captura, porque a placa
pode ter mudado (ver STOP conditions).

## Plano de teste

- **Sem teste automatizado novo.** Posição de texto sobre uma imagem não é verificável
  por `assert` — o que existiria seria um teste que repete a constante e passa verde
  com a data caindo em cima do CNPJ. O repositório já tem esse aprendizado registrado
  (teste que espelha a produção testa a si mesmo). A prova aqui é o Passo 5.
- **Regressão**: `bash deploy/test-etapas-da-ficha.sh` continua `OK: 10/10`;
  `bash deploy/test-loja-vendas.sh` continua verde (ele exercita `bootstrap.php`).
- Se quiser uma rede de segurança barata e honesta, acrescente ao teste do plano 199
  **um** caso que valha a pena: que `data_envio` sobrevive ao ciclo save → list, ou
  seja, que a listagem devolve o valor gravado no payload. Isso é comportamento de
  dado, testável de verdade — diferente de posição na folha.

## Critérios de conclusão

- [ ] `node --check web/app-ficha.js` → exit 0
- [ ] `php -l web/ficha.php && php -l web/api/ficha.php` → OK nos dois
- [ ] `grep -c 'data-bind="data_envio"' web/ficha.php` → `1`
- [ ] `grep -c "data_envio:" web/app-ficha.js` → `1` (a entrada em `VALUES`)
- [ ] `grep -c "textoDataEnvio" web/app-ficha.js` → `4`
- [ ] `grep -c "EH_DATA" web/app-ficha.js` → `3`
- [ ] `grep -c "'data_entrega')" web/app-ficha.js` → `2` (era `4` antes da mudança)
- [ ] `grep -c "data_envio" web/api/ficha.php` → `2` (os dois caminhos da listagem)
- [ ] `git diff --stat -- web/assets/` → **vazio** (nenhuma placa modificada)
- [ ] Os 10 itens do Passo 5 conferem, **incluindo o PDF exportado**
- [ ] `bash deploy/test-etapas-da-ficha.sh` → `OK: 10/10`
- [ ] `git status` sem arquivo fora do escopo
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- **A placa `web/assets/ficha_walk_2026v3_plate.png` tiver mudado desde `28dc3f3`**
  (`git log --oneline 28dc3f3..HEAD -- web/assets/ficha_walk_2026v3_plate.png` retorna
  qualquer coisa). Todas as coordenadas deste plano foram medidas naquela imagem; numa
  arte nova elas podem cair em cima do conteúdo. Reporte em vez de ajustar no olho.
- O preview mostrar a data de envio **sobreposta** a qualquer elemento da arte. Não
  tente corrigir movendo o `t` alguns pixels: reporte com captura. A faixa livre medida
  é `y=3274..3399`; sair dela é sinal de que a premissa quebrou.
- O binding `[data-bind]` tiver uma lista fixa de chaves aceitas e acrescentar
  `data_envio` a ela exigir mudar a assinatura de alguma função.
- Você concluir que precisa editar a imagem da placa, o `ficha-sheet.css` ou
  `web/painel.php` para isso funcionar.
- Uma verificação falhar duas vezes depois de uma tentativa razoável de conserto.

## Notas de manutenção

- **`data_envio` (planejado) ≠ etapa `envio` (realizado).** Este campo é a data que o
  operador digita; a etapa Envio é o carimbo de quem bipou o QR (plano 200). Quem for
  montar relatório de pontualidade de envio precisa dos dois: o planejado daqui, o
  realizado de `processo.envio.ts`. Não unifique os dois num campo só — é a mesma
  distinção que já existe entre `data_entrega` e a etapa Estoque.
- **O valor não é apagado ao trocar a marca para Emaús.** Ele fica no payload, apenas
  invisível. Se algum dia isso incomodar (ex.: relatório que soma `data_envio` sem
  filtrar por marca), o filtro correto é `brand === 'walk'`, não apagar o dado.
- **Toda coordenada deste arquivo é da placa v3.** Trocar a arte da ficha invalida
  `VALUES`, `CHECKS`, `GRID`, `CORES`, `PRIO_BADGE`, `QR_BOX` e `RET_COVER` de uma vez —
  não só a linha nova. O método para remeçar é o pixel-scan descrito em "Estado atual":
  procurar faixa sem tinta escura (luminância < 200), porque a marca d'água diagonal
  impede o critério "branco puro".
- O que o revisor deve olhar com lupa: (1) o PDF exportado foi conferido, ou só a tela?
  (2) `applyValue` e `paintSheet` receberam o MESMO tratamento? (3) trocar a marca
  limpa a linha do papel na hora?
- Deferido: nenhum aviso quando a data de envio é anterior à data de entrega. Se o
  operador pedir, o lugar é o mesmo `applyValue` — mas é validação de negócio que
  ninguém pediu ainda.
