# Plano 214: clicar numa ficha salva volta para a aba Ficha, o campo da ficha anterior para de sobrar, e a aba Produção ordena por entrega

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 6b7ace3..HEAD -- web/app-ficha.js`
> Se o arquivo mudou desde que este plano foi escrito, compare os trechos de
> "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1 (o defeito B corrompe o que o operador vê num campo de data)
- **Esforço**: S
- **Risco**: MED — `resetState()` é chamada por três caminhos e o passo 2 muda o
  comportamento de dois deles de propósito. O passo 2 tem verificação própria para isso.
- **Depende de**: nenhum. Não conflita com os planos 212/213 (arquivos diferentes) — pode
  rodar em paralelo com eles.
- **Categoria**: bug
- **Planejado em**: commit `6b7ace3`, 2026-08-11

## Por que isso importa

Três coisas relatadas pelo operador em 2026-08-11, todas na tela **Ficha Técnica**
(`web/ficha.php` + `web/app-ficha.js`):

**A.** *"quando clicar em alguma ficha salva e está na aba de produção, ele não muda de aba
para a ficha para ver a ficha em si, ele continua na mesma página."* — a ficha É carregada,
mas no painel escondido. Parece que o clique não funcionou.

**B.** *"na ficha quando eu cliquei em uma ficha que tinha ref e mudei pra uma que não
tinha, o campo ficou preenchido como se a ref da outra ficha é da que não tem; ele não
adiciona no papel em si, mas o campo fica preenchido."* — o formulário guarda o valor da
ficha anterior. **Não é só a Referência: são 10 campos**, e um deles é `data_entrega` —
a data em que os planos 212/213 apoiam toda a ordenação da produção. Um operador que veja a
data errada e a "confirme" digitando por cima passa a ter uma entrega errada gravada.

**C.** A lista da aba **Produção** deve seguir a mesma ordem nova das outras listas:
**entrega manda, prioridade desempata** (decisão do operador de 2026-08-11 — ver o plano 213,
que aplica a mesma regra do lado do servidor).

## Estado atual

Arquivo único: `web/app-ficha.js` (1295 linhas). Mapa das regiões que interessam:

| Linhas | O quê |
|---|---|
| ~600-644 | `loadFicha(id)` — carrega uma ficha salva no formulário |
| ~660-712 | `renderSaved()` e o modal "Todas as fichas" — os dois pontos de clique |
| ~713-732 | Estado da aba Produção + `setMode(mode)` — **o trocador de aba** |
| ~840-864 | `renderProdList()` — monta e **ordena** a lista da aba Produção |
| ~1196-1217 | `resetState(clearInputs)` e `newFicha()` |

### Defeito A — `loadFicha` nunca troca de aba

O trocador é `setMode()`, `web/app-ficha.js:721-732`:

```js
function setMode(mode) {
  const isProd = mode === 'prod';
  $('mode-ficha').classList.toggle('bg-brand-blue', !isProd);
  ...
  $('ficha-pane').classList.toggle('hidden', isProd);
  $('prod-pane').classList.toggle('hidden', !isProd);
  if (isProd) loadProd();
}
```

E os dois pontos que carregam uma ficha salva — `web/app-ficha.js:673` (linha da sidebar) e
`web/app-ficha.js:709` (linha do modal "Todas as fichas"):

```js
      row.addEventListener('click', () => guardLeave(() => { clearDraft(); loadFicha(f.id); }));
...
  box.querySelectorAll('[data-id]').forEach((row) => row.addEventListener('click', () => guardLeave(() => { clearDraft(); loadFicha(row.dataset.id); closeFichasModal(); })));
```

Nenhum dos dois chama `setMode`. `loadFicha` (linha 600) também não. Resultado: a ficha é
pintada em `#ficha-pane`, que está com a classe `hidden`.

`loadFicha` tem **exatamente esses dois** chamadores (confirme com
`grep -n 'loadFicha(' web/app-ficha.js`) — por isso o conserto vai **dentro** dela, e não
nos dois cliques.

### Defeito B — `resetState(false)` não limpa os inputs do DOM

`web/app-ficha.js:1196-1216`:

```js
function resetState(clearInputs = true) {
  STATE.brand = 'emaus'; STATE.modelo = 'adulto'; STATE.prioridade = 3;
  STATE.vals = {}; STATE.checks = {};
  ...
  document.querySelectorAll('.ov').forEach((e) => { if (!e.classList.contains('ov-img')) e.textContent = ''; });
  document.querySelectorAll('.ov-x').forEach((e) => e.classList.remove('on'));
  setImage('frente', null); setImage('costas', null);
  [0,1,2,3,4].forEach((i) => applyCor(i, {}));   // limpa círculos + código
  if (clearInputs) {
    document.querySelectorAll('[data-bind]').forEach((i) => i.value = '');
    document.querySelectorAll('[data-check]').forEach((c) => c.checked = false);
    document.querySelectorAll('[data-grid]').forEach((i) => i.value = '');
    document.querySelectorAll('[data-cor-hex]').forEach((i) => i.value = '#ffffff');
    document.querySelectorAll('[data-cor-codigo]').forEach((i) => i.value = '');
    applyBrand('emaus'); applyModelo('adulto'); applyPrioridade(3);
    fillToday();
  }
  recalcTotals();
}
```

E `loadFicha` chama justamente com `false` (`web/app-ficha.js:605`), repovoando depois
**só as chaves presentes** no payload (`web/app-ficha.js:611-616`):

```js
  resetState(false);
  ...
  Object.entries(d.vals || {}).forEach(([k, v]) => {
    const inp = document.querySelector(`[data-bind="${k}"]`);
    const isDate = EH_DATA(k);
    if (inp) inp.value = isDate ? toISO(v) : v;
    applyValue(k, isDate ? toISO(v) : v);
  });
```

**A mecânica exata do defeito**: a linha 1202 limpa os `.ov` (o texto impresso na folha),
por isso **o papel sai certo**. Os `<input>` do formulário só seriam limpos dentro do
`if (clearInputs)`, que está desligado. Uma chave ausente em `d.vals` nunca é visitada pelo
`forEach` → o input mantém o texto da ficha anterior. É exatamente o sintoma relatado.

**Alcance** (verificado neste commit — é maior do que o relato sugere):

- **10 campos de texto/data** com `data-bind` (`web/ficha.php:159-241`): `ref`, `cliente`,
  `nome`, `data`, `modelagem`, `cor_tecido`, `tipo_malha`, `largura`, **`data_entrega`**,
  `data_envio`.
- **8 checkboxes** com `data-check` (`web/ficha.php:192-197,244-245`): `morder`, `tripinha`,
  `quadrada`, `branco`, `preto`, `cliente_etq`, `dtf`, `fotolito`. Mesma estrutura
  (`Object.entries(d.checks || {})`, linha 618) → mesmo defeito: uma caixa marcada na ficha
  A continua marcada na ficha B que não a tem.
  ⚠️ Repare que **`dtf` é um deles** — e `dtf` decide o rótulo da etapa de estamparia
  (`web/inc/etapas.php:29`). Um `dtf` fantasma marcado muda o que a tela chama a etapa.
- **Cores**: `[data-cor-hex]` / `[data-cor-codigo]` acima da quantidade de cores carregada
  (o laço da linha 629 só visita as cores que vieram).

**Por que a chave falta, e não é `if (value)`**: `bindForm` (`web/app-ficha.js:471`) só
chama `applyValue(k, v)` no evento `input`. Ou seja, `STATE.vals['ref']` **só passa a
existir se alguém digitou** naquele campo. `snapshot()` (`:534-539`) serializa `STATE.vals`
como está. Do lado do servidor, `action=save` faz `json_encode($payload)` direto
(`web/api/ficha.php:171`) e `action=get` devolve o payload sem reconciliar com a coluna
`ref` (que é só cópia denormalizada para busca/título). Logo uma ficha sem referência tem
`payload.vals` genuinamente **sem a chave** — não é string vazia filtrada por engano.

**O segundo chamador tem o mesmo defeito**: `applyPayload(d)`, `web/app-ficha.js:168-170`,
que restaura o rascunho e cujo comentário diz *"espelha o corpo de loadFicha de propósito"*.
Consertar dentro de `resetState` fecha os dois de uma vez.

**Por que não é perda de dado gravado**: `saveFicha` monta o payload a partir de
`STATE.vals` (`web/app-ficha.js:537`), não do DOM, e `STATE.vals` **é** zerado. O valor
fantasma só é gravado se o operador **tocar** naquele campo. É defeito de tela com risco de
virar dado errado, não corrupção automática.

### Requisito C — a ordem da aba Produção

`web/app-ficha.js:857-862`:

```js
  list.sort((a, b) => {
    const aOpen = a.status !== 'concluida', bOpen = b.status !== 'concluida';
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    if (a.prioridade !== b.prioridade) return a.prioridade - b.prioridade;
    return (b.updated_at || '').localeCompare(a.updated_at || '');
  });
```

A data de entrega **não entra**. Ela já está disponível: `api/ficha.php?action=list` devolve
`data_entrega` por ficha (`web/api/ficha.php:46` via `json_extract`, com o fallback PHP em
`:58`). Ou seja, é mudança só de front — não mexa na API.

### Convenções da casa

- Comentário em português explicando o **porquê**. Padrão em `web/app-ficha.js:1229-1232`.
- Nada de build. Editou, recarregou, viu.
- ⚠️ **`web/app-ficha.js` também é carregado pelo `web/painel.php`** (para reusar o preview
  da folha). O `bootFicha()` é guardado por `if (!$('sheet')) return;` (linha 1234) —
  qualquer função que este plano fizer tocar o DOM precisa aguentar rodar numa página onde
  os elementos da ficha **não existem**. É por isso que o passo 1 põe uma guarda em `setMode`.

## Comandos que você vai precisar

| Objetivo | Comando | Esperado |
|---|---|---|
| Sintaxe JS | `node --check web/app-ficha.js` | exit 0, sem saída |
| Carga real do arquivo | ver passo 4 (`node -e` com `--input-type`) | sem `ReferenceError` |
| Testes da ficha | `bash deploy/test-etapas-da-ficha.sh` | exit 0 |
| Teste de tamanhos | `bash deploy/test-tamanhos-16.sh` | exit 0 |
| Delete em cascata | `php deploy/test-ficha-delete.php` | exit 0 |
| Servidor local | `php -S localhost:8100 -t web` | requer `painel-config.php` acima do docroot |

⚠️ **`node --check` valida sintaxe, não referência.** Foi um `ReferenceError` que passou no
`--check` e quebrou a tela no lote 108-119. O passo 5 (navegador) é obrigatório.

⚠️ **O `grep` deste ambiente mente com `$` e parênteses** — use `grep -F` com aspas simples
para padrões com cifrão. Critérios de contagem que possam incluir o comentário que este
plano manda colar são **mínimos**; **nunca apague comentário para o contador bater.**

## Escopo

**Em escopo**:
- `web/app-ficha.js` — `setMode`, `loadFicha`, `resetState`, `renderProdList`
- `plans/README.md` — sua linha de status

**Fora de escopo**:
- `web/api/ficha.php` — `data_entrega` já vem na listagem; não há o que mudar.
- `web/ficha.php` — o markup dos 10 campos está correto; o defeito é no JS.
- `openPeek()` / o preview da folha (`web/app-ficha.js:948+`) — é outro caminho, usado pelo
  Painel, e **não** deve trocar de aba nem limpar formulário.
- `web/app-painel.js` e `web/api/producao.php` — a ordenação do lado do servidor é o
  **plano 213**. Não a faça aqui.
- O modal "Ajustar quantidade" — é o **plano 216**.

## Git

- Branch: `advisor/214-ficha-aba-campo-e-ordem`
- Estilo de commit: `fix(ficha): clicar numa ficha salva volta para a aba Ficha`
- **Não** faça push nem abra PR sem o operador pedir.

## Passos

### Passo 1: `setMode` fica seguro fora da tela da Ficha

Em `web/app-ficha.js`, no começo de `setMode()` (linha ~721), acrescente a guarda:

```js
function setMode(mode) {
  // Este arquivo também é carregado pelo painel.php (só pelo preview da folha), onde os
  // botões de aba não existem. Sem esta guarda, chamar setMode() de lá quebraria com
  // "Cannot read properties of null" — mesma razão do guard de bootFicha(), linha ~1234.
  if (!$('mode-ficha') || !$('prod-pane')) return;
  const isProd = mode === 'prod';
```

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `grep -cF "if (!\$('mode-ficha')" web/app-ficha.js` → **≥ 1**

### Passo 2: carregar uma ficha volta para a aba "Ficha"

Em `web/app-ficha.js`, dentro de `loadFicha(id)`, logo depois de `if (!d) return;`
(linha ~604) e **antes** do `resetState`:

```js
  // Defeito relatado em 2026-08-11: clicando numa ficha salva com a aba Produção aberta,
  // a ficha era carregada em #ficha-pane — que está hidden — e nada parecia acontecer.
  // Fica aqui, e não nos dois cliques (sidebar e modal "Todas as fichas"), porque os dois
  // passam por esta função: um lugar só conserta os dois caminhos.
  setMode('ficha');
```

**Não** acrescente `setMode` em `applyPayload()` — restaurar rascunho não deve arrastar o
operador para outra aba.

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `grep -cF "setMode('ficha')" web/app-ficha.js` → **≥ 1**
- `grep -n 'loadFicha(' web/app-ficha.js` → exatamente **3** linhas: a definição (~600) e os
  dois cliques (~673 e ~709). Se aparecer um quarto chamador, releia o passo antes de seguir.

### Passo 3: `resetState` passa a limpar SEMPRE os campos do formulário

Em `web/app-ficha.js`, reescreva o bloco `if (clearInputs)` (linhas ~1206-1214) separando
"limpar os campos" (sempre) de "voltar aos padrões de ficha nova" (só quando pedido):

```js
  // Limpar os CAMPOS é incondicional desde 2026-08-11. Antes ficava inteiro dentro do
  // `if (clearInputs)`, e quem chama com `false` (loadFicha e applyPayload) repovoa só as
  // chaves PRESENTES no payload — então uma ficha sem `ref` herdava o `ref` da ficha
  // anterior no input. O papel saía certo (os `.ov` são limpos acima), só o formulário
  // mentia. Valia para os 10 campos com data-bind, inclusive `data_entrega`.
  document.querySelectorAll('[data-bind]').forEach((i) => i.value = '');
  document.querySelectorAll('[data-check]').forEach((c) => c.checked = false);
  document.querySelectorAll('[data-grid]').forEach((i) => i.value = '');
  document.querySelectorAll('[data-cor-hex]').forEach((i) => i.value = '#ffffff');
  document.querySelectorAll('[data-cor-codigo]').forEach((i) => i.value = '');
  if (clearInputs) {
    // só a ficha NOVA volta aos padrões e preenche a data de hoje; quem está carregando
    // uma ficha salva define marca/modelo/prioridade/data logo em seguida, com os valores dela.
    applyBrand('emaus'); applyModelo('adulto'); applyPrioridade(3);
    fillToday();
  }
  recalcTotals();
```

⚠️ **Por que isso é seguro para os dois chamadores de `resetState(false)`**: tanto
`loadFicha` (linha ~605) quanto `applyPayload` (linha ~170) repovoam **logo depois** —
`vals`, `checks`, a grade (que já era repintada célula a célula, linhas ~623-626) e as
cores. O único efeito novo é o desejado: campo ausente no payload agora fica **vazio** em
vez de manter o valor anterior.

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `grep -cF "document.querySelectorAll('[data-bind]')" web/app-ficha.js` → **≥ 1**
- `grep -cF 'fillToday();' web/app-ficha.js` → **≥ 2** (a definição chama `applyValue`; a
  chamada de dentro do `if` continua existindo)
- Confirme **visualmente** que `applyBrand('emaus')` continua **dentro** do `if` — se sair,
  carregar uma ficha Walk vai piscar como Emaús e o `applyBrand(d.brand)` logo depois teria
  de desfazer.

### Passo 4: a aba Produção ordena por entrega

Em `web/app-ficha.js`, substitua o `list.sort(...)` (linhas ~857-862):

```js
  // ENTREGA manda, prioridade desempata — decisão do operador 2026-08-11, a mesma que o
  // plano 213 aplicou no servidor para o kanban e a lista "Pedidos em aberto". Antes era
  // prioridade → updated_at, e uma ficha Normal já atrasada afundava na lista.
  // Aberta antes de concluída continua sendo o primeiro critério: é outro eixo (o que
  // ainda dá trabalho vem primeiro), não prioridade.
  // ⚠️ Ficha sem data de entrega vai para o fim (sentinela '9999-99-99', mesmo formato das
  // datas reais para o comparador de string funcionar). Mesma consequência aceita do 213.
  list.sort((a, b) => {
    const aOpen = a.status !== 'concluida', bOpen = b.status !== 'concluida';
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    const ea = a.data_entrega || '9999-99-99', eb = b.data_entrega || '9999-99-99';
    if (ea !== eb) return ea < eb ? -1 : 1;
    if (a.prioridade !== b.prioridade) return a.prioridade - b.prioridade;
    return (b.updated_at || '').localeCompare(a.updated_at || '');
  });
```

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `grep -cF 'data_entrega' web/app-ficha.js` → **≥ 1**
- `grep -cF '9999-99-99' web/app-ficha.js` → **≥ 1**

### Passo 5: conferência no navegador (obrigatória)

```
php -S localhost:8100 -t web
# abra http://localhost:8100/ficha.php
```

Com o console aberto:

1. **Defeito A** — clique na aba **Produção (N)**, depois clique numa ficha em **FICHAS
   SALVAS** na barra lateral. A tela deve **voltar para a aba Ficha** com a ficha carregada.
   Repita clicando em **"Todas as fichas"** → uma linha do modal: mesmo comportamento.
2. **Defeito B** — carregue uma ficha que **tenha** Referência preenchida, confira o campo,
   e em seguida carregue uma que **não tenha**. O campo "Referência" tem que ficar **vazio**.
   Repita olhando **"Data de entrega"** — é o campo que mais importa.
2b. **Defeito B, nos checkboxes** — carregue uma ficha com **DTF marcado**, depois uma sem
   DTF. A caixa tem que **desmarcar**. (Se ficar marcada, o laço dos `[data-check]` não
   entrou na limpeza incondicional — e um `dtf` fantasma muda o rótulo da etapa de
   estamparia, `web/inc/etapas.php:29`.)
3. **Defeito B (não regrediu)** — carregue uma ficha com Referência: o campo tem que
   aparecer **preenchido**. Se ficou vazio, o passo 3 limpou depois de repovoar (ordem
   errada) — o `resetState` tem que rodar **antes** do `forEach` de `d.vals`.
4. **Requisito C** — na aba Produção, a primeira ficha em aberto é a de entrega mais antiga;
   as concluídas continuam no fim; fichas sem data de entrega ficam no fim das abertas.
5. **Ficha nova** — clique em "Nova ficha": todos os campos vazios e a **Data** preenchida
   com hoje (é o `fillToday()` que ficou dentro do `if`).
6. **Painel intacto** — abra `http://localhost:8100/painel.php` e clique no nome de uma
   ficha no kanban: o preview abre normalmente e **não** há erro no console. Isso prova que
   a guarda do passo 1 está certa.

## Plano de teste

Este repositório não tem harness de JS de tela; não crie um. O que dá para automatizar sem
navegador é a **carga do arquivo**, que pega o `ReferenceError` que o `node --check` não pega:

- Rode: `node --input-type=module -e "import('./web/app-ficha.js').catch(e => { console.error(e.message); process.exit(1) })"`
  — se falhar por falta de DOM (`document is not defined`), **isso é esperado**; o que não
  pode aparecer é `ReferenceError` de função que você apagou/renomeou. Registre o que saiu.
- Rode as suítes que tocam a ficha e devem continuar verdes:
  `bash deploy/test-etapas-da-ficha.sh`, `bash deploy/test-tamanhos-16.sh`,
  `php deploy/test-ficha-delete.php`.
- O passo 5 é a verificação de verdade dos três defeitos e **não pode ser pulado**.

## Critérios de pronto

- [ ] `node --check web/app-ficha.js` → exit 0
- [ ] `bash deploy/test-etapas-da-ficha.sh` → exit 0
- [ ] `bash deploy/test-tamanhos-16.sh` → exit 0
- [ ] `php deploy/test-ficha-delete.php` → exit 0
- [ ] `grep -cF "setMode('ficha')" web/app-ficha.js` → ≥ 1
- [ ] `grep -cF 'data_entrega' web/app-ficha.js` → ≥ 1
- [ ] Os 5 `querySelectorAll` de limpeza estão **fora** do `if (clearInputs)`, e
      `applyBrand('emaus')` + `fillToday()` estão **dentro**
- [ ] Passo 5 feito no navegador: os 6 itens conferidos, console limpo em `ficha.php` **e**
      em `painel.php`
- [ ] `git status` sem arquivo fora do escopo
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte, sem improvisar, se:

- Os trechos de "Estado atual" não baterem com o código vivo.
- `grep -n 'loadFicha(' web/app-ficha.js` mostrar um chamador **além** dos dois cliques e da
  definição — o passo 2 assume que só aqueles dois existem, e um terceiro pode não querer a
  troca de aba.
- Depois do passo 3, carregar uma ficha **com** Referência deixar o campo vazio (item 3 do
  passo 5). Não "conserte" repovoando duas vezes — a ordem das chamadas é que está errada.
- `api/ficha.php?action=list` não devolver `data_entrega` no seu ambiente (confira na aba
  Network). Sem esse campo o passo 4 ordena tudo como se não houvesse data, e a lista
  silenciosamente cai para a ordem por prioridade.
- Abrir `painel.php` passar a dar erro no console depois do passo 1 ou 2.

## Notas de manutenção

- **`applyPayload()` (linha ~168) é uma cópia declarada de `loadFicha()`** — o comentário
  do próprio código diz "espelha o corpo de loadFicha de propósito". Este plano conserta o
  defeito B nos dois porque a correção foi para `resetState`, que ambos chamam. **Mas a
  duplicação continua lá**: qualquer campo novo na ficha precisa ser tratado nos dois
  lugares. Unificar as duas é um plano próprio.
- **A regra de ordenação agora vive em dois lugares**: aqui (`renderProdList`, cliente) e em
  `web/api/producao.php` (`$ordem`, servidor — plano 213). São endpoints diferentes; não dá
  para compartilhar sem unificá-los. **Mudou uma, mude a outra.** É o que o revisor deve
  conferir.
- **O revisor deve olhar com atenção**: se `applyBrand`/`applyModelo`/`applyPrioridade`
  continuam dentro do `if (clearInputs)`. Tirá-los de lá faria toda ficha carregada piscar
  como Emaús/adulto antes de assumir a marca certa.
- **Adiado de propósito**: tornar `data_entrega` obrigatória na ficha. Ela é o que ordena
  três telas agora, e ficha sem ela cai no fim de todas. Vale decidir, mas é mudança de
  regra de negócio, não deste plano.
