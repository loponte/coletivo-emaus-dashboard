# Plano 213: a data de entrega manda na ordem, "Pedidos em aberto" mostra todas as fichas com abas, e o kanban mostra a data

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check**: leia a "ATUALIZAÇÃO DE BASELINE" logo abaixo ANTES de rodar qualquer
> coisa. Os dois arquivos em escopo **mudaram de propósito** (plano 212) e isso já está
> explicado — não é motivo de STOP.

## Status

- **Prioridade**: P1
- **Esforço**: M
- **Risco**: MED — muda uma **regra de ordenação registrada** (ver "Por que isso importa")
  e mexe no kanban, que é o mapa que o operador olha todo dia.
- **Depende de**: `plans/212-...` — **JÁ EXECUTADO E APROVADO** em 2026-08-11
  (branch `advisor/212-processos-hoje-e-meta-total`, commit `ed71424`).
- **Categoria**: feature
- **Planejado em**: commit `6b7ace3`, 2026-08-11
- **Baseline revisado**: 2026-08-11 — parta de `advisor/212-processos-hoje-e-meta-total`

## ⚠️ ATUALIZAÇÃO DE BASELINE — leia antes do Passo 1

Este plano foi escrito contra `6b7ace3`. O plano **212 já entrou** e mexeu nos **dois**
arquivos em escopo. Comece com:

```
git merge --ff-only advisor/212-processos-hoje-e-meta-total
```

Se falhar, **PARE e reporte**.

**O que o 212 mudou** (contexto, não é seu trabalho): em `web/app-painel.js`, saíram os
cards "Produção por setor" e "Tempo médio por setor" (com `drawGargalo()`, `panDur()` e o
`mkChart('pan-setor')`), o chip `'1d'`/"Hoje" entrou, e `drawMeta()` passou a ler
`meta_setor`/`feito_setor`. Em `web/api/producao.php`, entraram dois acumuladores e dois
campos novos no `$resumo` — **só adições, nada removido**.

⚠️ **Nada disso encosta no que este plano edita** (`$ordem`, o `array_slice` do `abertos`,
`drawAbertos()` e `drawMapa()`): tudo continua **byte a byte idêntico** ao citado em
"Estado atual". Mudou só a POSIÇÃO. Medido:

| Âncora | Linha no plano (6b7ace3) | Linha depois do 212 |
|---|---|---|
| `web/api/producao.php` — `$vencida = ($entrega ...` | 244 | **259** |
| `web/api/producao.php` — `$ordem = function ($a, $b) {` | 281 | **296** |
| `web/api/producao.php` — `'abertos' => array_slice($abertos, 0, 12),` | 316 | **333** |
| `web/app-painel.js` — `function drawAbertos() {` | 207 | **178** |
| `web/app-painel.js` — `const PAN_MAPA_ABERTAS = new Set();` | 262 | **233** |
| `web/app-painel.js` — `const PAN_FIM_CAP = 15;` | 268 | **239** |
| `web/app-painel.js` — `function drawMapa() {` | 270 | **241** |

(`producao.php` desceu ~15; `app-painel.js` **subiu** 29, porque o 212 removeu mais do que
acrescentou. Não presuma a direção do deslocamento.)

**Compare sempre o CONTEÚDO, nunca o número da linha.**

⚠️ **Uma nota do 212 que muda o que você deve esperar do Passo 6**: o bloco `?resumo=1` de
`web/api/producao.php` **ignora `de`/`ate`** — ele calcula sobre `date('Y-m-d')` e sobre a
tabela inteira. Logo os chips de período **não** mexem em "Pedidos em aberto" nem no Mapa da
produção. Isso é o comportamento correto e já verificado; não tente "consertar".

## Por que isso importa

Pedido do operador (2026-08-11), com prints:

1. O card **"Pedidos em aberto"** mostra só 12 fichas de 32. Ele quer **todas**, com
   **abas** para navegar.
2. Nas três listas de ficha (Pedidos em aberto, Mapa da produção, e a aba Produção da
   Ficha — esta última é o plano 214), a ordem deve ser **por data de entrega**.
3. Os cards do **Mapa da produção** não mostram a data de entrega e não deixam claro o que
   está atrasado. Ele quer ver a data e o atraso no card.

### ⚠️ Este plano REVERTE uma decisão registrada — leia antes de começar

`web/api/producao.php:277-280` documenta a regra atual e de quem ela veio:

```php
  // PRIORIDADE primeiro (1=Urgente, 2=Alta, 3=Normal) — decisão do operador 2026-07-21:
  // urgente sempre no topo, em toda lista de ficha. Desempate: atrasada antes, depois
  // entrega mais próxima. (Antes "atrasada" vinha primeiro e uma Normal atrasada
  // aparecia acima de uma Urgente no prazo.)
```

O operador foi consultado em **2026-08-11** e escolheu **inverter**: a **entrega manda,
a prioridade desempata**. O motivo é visível no print — uma ficha de prioridade **Normal**
com entrega **17/07** (a mais atrasada de todas) aparecia na **9ª linha**, abaixo de fichas
com entrega 17/08, só por não ser Urgente.

Você **não** está corrigindo um bug: está aplicando uma decisão nova. O comentário do
código precisa ser reescrito para contar a versão nova e a data — não deixe o comentário
antigo descrevendo o contrário do que o código faz.

## Estado atual

- `web/api/producao.php` — a API. O bloco `?resumo=1` monta `abertos` (a lista) e `mapa`
  (o kanban) e ordena os dois com o **mesmo** comparador.
- `web/app-painel.js` — desenha a lista (`drawAbertos`) e o kanban (`drawMapa`).

### 1. O corte das 12 fichas é do SERVIDOR, não do CSS

`web/api/producao.php:316`:

```php
    'abertos' => array_slice($abertos, 0, 12),
```

### 2. O comparador único

`web/api/producao.php:281-291`:

```php
  $ordem = function ($a, $b) {
    if ($a['prioridade'] !== $b['prioridade']) return $a['prioridade'] <=> $b['prioridade'];
    if ($a['atrasada'] !== $b['atrasada']) return $a['atrasada'] ? -1 : 1;
    return strcmp((string)($a['entrega'] ?? '9999'), (string)($b['entrega'] ?? '9999'));
  };
  usort($abertos, $ordem);
  // o mapa (kanban) também precisa da mesma ordem: sem isso as colunas saíam na
  // ordem de rowid do SQLite e uma ficha ATRASADA podia ficar escondida atrás do "+N".
  foreach (PROD_COLUNAS as $__e) {
    if (!empty($mapa[$__e])) usort($mapa[$__e], $ordem);
  }
```

Um comparador só, usado nos dois lugares — logo **a mudança de ordem é uma edição só** e
vale para a lista e para o kanban de uma vez.

### 3. Cada item já carrega tudo que este plano precisa

`web/api/producao.php:265-272` — o item do kanban/lista:

```php
    $item = [
      'id' => $f['id'],
      'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
      'etapa' => $coluna, 'meta' => $metaTotal,
      'feito' => conta_da_etapa($p, $etapaReal, $ap($f['id'], $etapaReal)['por_tam'], $ap($f['id'], $etapaReal)['total'], $metaTotal),
      'entrega' => $entrega, 'atrasada' => $vencida,
      'prioridade' => (int)$f['prioridade'], 'updated_at' => $f['updated_at'],
    ];
```

`entrega` e `atrasada` **já estão no payload**. Mostrar a data no card do kanban é mudança
só de front — não invente query nova.

`$vencida` vem de `web/api/producao.php:244`: `($entrega !== null && $entrega < $hoje)`.

### 4. O card do kanban hoje

`web/app-painel.js:277-294`, dentro de `drawMapa()`:

```js
    const cards = fichas.slice(0, teto).map((o) => {
      const pct = o.meta > 0 ? Math.min(100, Math.round((o.feito / o.meta) * 100)) : 0;
      const cor = o.atrasada ? C.red : PAN_COR[e];
      // na coluna final o que importa é QUANDO concluiu, não o quanto falta
      const rodape = fim
        ? `<p class="text-[11px] text-slate-500 tabular-nums mt-0.5">${o.concluida_em ? 'concluída ' + dmy(o.concluida_em) : 'concluída'} · ${nf(o.feito)} peças</p>`
        : `<p class="text-[11px] text-slate-500 tabular-nums mt-0.5">${nf(o.feito)} de ${nf(o.meta)} peças</p>
           <div class="h-1 rounded-full overflow-hidden mt-1.5" style="background:rgba(255,255,255,.07)">
             <div class="h-full rounded-full" style="width:${pct}%;background:${cor}"></div>
           </div>`;
```

Hoje o **único** sinal de atraso é a barra ficar vermelha (`o.atrasada ? C.red`). Quem não
sabe do código não tem como saber que vermelho quer dizer atrasado.

### 5. A lista "Pedidos em aberto" hoje

`web/app-painel.js:207-232` (`drawAbertos`): uma `<table>` sem abas, sem rolagem própria,
lendo `PAN.resumo?.abertos`.

### 6. Exemplar de abas dentro do próprio repositório

`web/app-ficha.js:745-758` — o padrão de aba/filtro da casa (chips numa `div.glass`, estado
numa variável de módulo, clique re-renderiza):

```js
      <div class="glass inline-flex p-1 rounded-xl">
        <button type="button" data-filter="todas" class="prod-filter-btn px-3 py-1.5 text-xs rounded-lg">Todas</button>
        <button type="button" data-filter="producao" class="prod-filter-btn px-3 py-1.5 text-xs rounded-lg">Em produção</button>
        <button type="button" data-filter="concluidas" class="prod-filter-btn px-3 py-1.5 text-xs rounded-lg">Concluídas</button>
      </div>
```

E a pintura do ativo, `web/app-ficha.js:844-848`:

```js
  document.querySelectorAll('.prod-filter-btn').forEach((b) => {
    const active = b.dataset.filter === PROD_FILTER;
    b.classList.toggle('bg-brand-blue', active); b.classList.toggle('text-white', active);
    b.classList.toggle('text-slate-400', !active);
  });
```

**Siga este padrão.** Não traga componente novo.

### 7. As concluídas já vêm no mesmo payload

`web/api/producao.php:304`: `$mapa['fim'] = $concluidas;` — a lista de concluídas (teto 200)
já chega ao front dentro de `resumo.mapa.fim`. A aba "Concluídas" **não precisa de
requisição nova**: leia `PAN.resumo?.mapa?.fim`, que é o que `abrirArquivo()`
(`web/app-painel.js:332`) já faz.

### Convenções da casa

- Helpers já existentes em `web/app-shared.js`: `nf()`, `esc()`, `dmy()`, `$()`. Não recrie.
- `dmy(null)` já devolve vazio — mas confirme antes de confiar.
- Comentário em português explicando o **porquê**.
- Listeners são re-anexados a cada render porque tudo é `innerHTML` — veja
  `web/app-painel.js:320-327`. Siga.

## Comandos que você vai precisar

| Objetivo | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/producao.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-painel.js` | exit 0, sem saída |
| Teste do kanban | `bash deploy/test-processos-colunas.sh` | exit 0 |
| Teste da etapa/meta | `bash deploy/test-conta-etapa.sh` | exit 0 |
| Servidor local | `php -S localhost:8100 -t web` | requer `painel-config.php` acima do docroot |

⚠️ **O `grep` deste ambiente mente com `$` e parênteses** — use `grep -F` com aspas simples
para padrões com cifrão. Onde o critério contar ocorrências que possam incluir comentário
que este plano manda colar, trate o número como **mínimo**; **nunca apague comentário
explicativo para o contador bater.**

## Escopo

**Em escopo**:
- `web/api/producao.php` — só o comparador `$ordem` e o `array_slice` do `abertos`
- `web/app-painel.js` — `drawAbertos()`, `drawMapa()`, e o estado das abas
- `deploy/test-processos-colunas.sh` — acrescentar asserção de ordem (passo 5)
- `plans/README.md` — sua linha de status

**Fora de escopo**:
- `web/app-ficha.js` — a ordenação da aba Produção da Ficha é o **plano 214**. Não a faça aqui.
- `web/app-gestao.js` — a aba Gestão → Processos usa o endpoint **sem** `?resumo=1` e não
  enxerga `abertos` nem `mapa`. Nada a fazer.
- O comparador das **concluídas** (`web/api/producao.php:295`,
  `usort($concluidas, ... strcmp($b['_ts'], $a['_ts']))`). Concluída se ordena por **quando
  concluiu**, não por entrega. Deixe como está.
- O teto de 200 concluídas (`web/api/producao.php:298`).
- A regra de `atrasada` (`$vencida`) — só é lida, não muda.

## Git

- Branch: `advisor/213-entrega-manda` (a partir do branch do plano 212)
- Estilo de commit: `feat(processos): a entrega manda na ordem das fichas`
- **Não** faça push nem abra PR sem o operador pedir.

## Passos

### Passo 1: a entrega passa a mandar no comparador

Em `web/api/producao.php`, substitua o comentário (linhas ~277-280) e o `$ordem`
(linhas ~281-285) por:

```php
  // ENTREGA primeiro — decisão do operador 2026-08-11, que INVERTE a de 2026-07-21
  // ("urgente sempre no topo"). O motivo veio de um print: uma ficha Normal com entrega
  // 17/07 (a mais atrasada de todas) aparecia abaixo de uma Urgente com entrega 17/08.
  // Quem está mais perto do prazo — ou já passou dele — vem primeiro; a prioridade
  // desempata entre fichas do MESMO dia.
  //
  // `atrasada` saiu do comparador de propósito e nada se perdeu: ordenar por entrega
  // crescente já põe toda data passada na frente de toda data futura. Era redundante.
  //
  // ⚠️ Ficha SEM data de entrega vai para o fim (sentinela '9999-99-99'), inclusive se for
  // Urgente. É consequência aceita de "a entrega manda": sem data não há como priorizar
  // por prazo. Se isso incomodar na prática, a saída é exigir data de entrega na ficha,
  // não remendar aqui.
  $ordem = function ($a, $b) {
    $ea = (string)($a['entrega'] ?? '9999-99-99');
    $eb = (string)($b['entrega'] ?? '9999-99-99');
    if ($ea !== $eb) return strcmp($ea, $eb);
    return $a['prioridade'] <=> $b['prioridade'];
  };
```

⚠️ A sentinela mudou de `'9999'` para `'9999-99-99'`. Isso importa: `strcmp` compara
caractere a caractere, e `'9999'` é **menor** que `'9999-99-99'` mas **maior** que qualquer
data real — o comportamento antigo funcionava por acidente. Use a sentinela do mesmo
formato das datas reais.

Não mexa nas linhas `usort($abertos, $ordem);` nem no `foreach (PROD_COLUNAS ...)` logo
abaixo — elas continuam iguais e é por isso que a lista e o kanban mudam juntos.

**Verifique**:
- `php -l web/api/producao.php` → `No syntax errors detected`
- `grep -cF '9999-99-99' web/api/producao.php` → **≥ 2**
- `grep -cF "decisão do operador 2026-07-21" web/api/producao.php` → **0** dentro do bloco
  do `$ordem` (o comentário velho não pode sobreviver descrevendo o contrário do código).
  Atenção: essa data aparece em outros comentários do arquivo, legitimamente — confira
  visualmente que o que sumiu foi só o do comparador.
- `bash deploy/test-processos-colunas.sh` → exit 0
- `bash deploy/test-conta-etapa.sh` → exit 0

### Passo 2: a lista deixa de ser cortada em 12

Em `web/api/producao.php`, linha ~316:

```php
    // Plano 213: a lista passa a trazer TODAS as fichas em aberto (o front ganhou abas e
    // rolagem própria). O teto alto continua existindo só para o JSON não crescer sem
    // limite — mesmo espírito do teto de 200 das concluídas, algumas linhas acima.
    'abertos' => array_slice($abertos, 0, 300),
```

**Verifique**:
- `php -l web/api/producao.php` → `No syntax errors detected`
- `grep -cF 'array_slice($abertos, 0, 12)' web/api/producao.php` → **0**

### Passo 3: "Pedidos em aberto" ganha abas e rolagem

Em `web/app-painel.js`:

**3a.** Ao lado das outras variáveis de módulo (perto de `PAN_MAPA_ABERTAS`, linha ~262),
declare o estado da aba:

```js
// Plano 213: abas do card "Pedidos em aberto". Mesmo padrão do PROD_FILTER da aba Produção
// da Ficha (web/app-ficha.js:715): variável de módulo, clique troca e re-renderiza.
let PAN_ABA = 'abertas';   // 'abertas' | 'atrasadas' | 'concluidas'
```

**3b.** Reescreva `drawAbertos()` (linhas ~207-232). Mantenha a `<table>` e a montagem da
linha praticamente como estão — o que muda é a fonte da lista, as abas em cima e a rolagem:

```js
function drawAbertos() {
  const r = PAN.resumo || {};
  const abertas    = r.abertos || [];
  const atrasadas  = abertas.filter((o) => o.atrasada);
  // as concluídas já vêm no mesmo payload, na coluna final do kanban — sem requisição nova
  const concluidas = r.mapa?.fim || [];
  const fonte = PAN_ABA === 'atrasadas' ? atrasadas : (PAN_ABA === 'concluidas' ? concluidas : abertas);
  const ehConcluida = PAN_ABA === 'concluidas';

  const aba = (k, rot, n) => `<button type="button" data-aba="${k}"
    class="pan-aba px-3 py-1.5 text-xs rounded-lg cursor-pointer ${k === PAN_ABA
      ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${rot} <span class="tabular-nums opacity-70">${nf(n)}</span></button>`;

  const abas = `<div class="glass inline-flex p-1 rounded-xl mb-3">
      ${aba('abertas', 'Em aberto', abertas.length)}
      ${aba('atrasadas', 'Atrasadas', atrasadas.length)}
      ${aba('concluidas', 'Concluídas', concluidas.length)}
    </div>`;

  const corpo = !fonte.length
    ? '<p class="text-sm text-slate-500">Nenhuma ficha nesta aba.</p>'
    : `<div class="max-h-[60vh] overflow-y-auto pr-1"><table class="w-full min-w-[560px] text-sm">
        <thead class="sticky top-0" style="background:var(--card,#fff)"><tr class="text-[11px] uppercase tracking-wider text-slate-500 text-left">
          <th class="pb-2 font-medium">Cliente</th><th class="pb-2 font-medium">Fase</th>
          <th class="pb-2 font-medium text-right">Peças</th>
          <th class="pb-2 font-medium">${ehConcluida ? 'Concluída em' : 'Entrega'}</th>
        </tr></thead><tbody>` +
      fonte.map((o) => {
        const badge = ehConcluida
          ? `<span class="px-2 py-0.5 rounded-full text-[11px]" style="background:${C.green}0f;color:${C.green};border:1px solid ${C.green}55">Concluída</span>`
          : (o.atrasada
            ? `<span class="px-2 py-0.5 rounded-full text-[11px]" style="background:${C.red}0f;color:${C.red};border:1px solid ${C.red}55">Atrasado</span>`
            : `<span class="px-2 py-0.5 rounded-full text-[11px]" style="background:${C.blue}0f;color:${C.blue};border:1px solid ${C.blue}55">${esc(PAN_LABEL[o.etapa] || o.etapa)}</span>`);
        const data = ehConcluida ? o.concluida_em : o.entrega;
        return `<tr class="border-t border-line">
          <td class="py-2 pr-3 max-w-[240px]">
            <div class="flex items-center gap-2 min-w-0">
              ${prioDot(o)}
              ${nomeFicha(o, 'block flex-1 min-w-0 text-slate-200 truncate')}
            </div>
          </td>
          <td class="py-2 pr-3">${badge}</td>
          <td class="py-2 pr-3 text-right tabular-nums text-slate-300">${nf(ehConcluida ? o.feito : o.meta)}</td>
          <td class="py-2 text-slate-400">${esc(dmy(data))}</td>
        </tr>`;
      }).join('') + '</tbody></table></div>';

  $('pan-abertos').innerHTML = abas + corpo;
  // innerHTML reescreve tudo → re-anexa os listeners a cada render (padrão do arquivo)
  document.querySelectorAll('.pan-aba').forEach((b) => b.addEventListener('click', () => {
    PAN_ABA = b.dataset.aba; drawAbertos();
  }));
  bindPeek();
}
```

⚠️ **Detalhes que importam**:
- `bindPeek()` no fim continua obrigatório — é o que faz o nome da ficha abrir o preview.
- Na aba Concluídas a coluna de peças mostra `o.feito` (o que foi feito), não `o.meta` —
  é o que a lista do arquivo já faz em `abrirArquivo()` (`web/app-painel.js:346`).
- O `style="background:var(--card,#fff)"` do `<thead>` existe só para o cabeçalho grudento
  não ficar transparente sobre as linhas rolando. Se o tema tiver uma variável melhor,
  use-a; se ficar feio no modo escuro, **tire o `sticky`** em vez de inventar cor.

**Verifique**:
- `node --check web/app-painel.js` → exit 0
- `grep -cF 'PAN_ABA' web/app-painel.js` → **≥ 4**
- `grep -cF 'bindPeek()' web/app-painel.js` → **≥ 3** (drawAbertos, drawMapa, abrirArquivo)

### Passo 4: o card do kanban mostra a data e diz que está atrasado

Em `web/app-painel.js`, dentro de `drawMapa()`, no ramo **não-`fim`** do `rodape`
(linhas ~283-286), acrescente a linha da entrega. Mantenha a barra de progresso:

```js
        : `<p class="text-[11px] text-slate-500 tabular-nums mt-0.5">${nf(o.feito)} de ${nf(o.meta)} peças</p>
           ${o.entrega ? `<p class="text-[11px] tabular-nums mt-0.5 ${o.atrasada ? 'text-brand-red font-semibold' : 'text-slate-500'}">${o.atrasada ? 'atrasada · entrega ' : 'entrega '}${esc(dmy(o.entrega))}</p>` : ''}
           <div class="h-1 rounded-full overflow-hidden mt-1.5" style="background:rgba(255,255,255,.07)">
             <div class="h-full rounded-full" style="width:${pct}%;background:${cor}"></div>
           </div>`;
```

Acrescente também, logo acima do `const cor = ...`, o comentário que explica o vermelho:

```js
      // Plano 213: o atraso deixou de ser só a cor da barra (que ninguém sabia ler) e
      // passou a estar escrito no card, junto da data de entrega. A cor continua.
```

**Não** mexa no ramo `fim` (as concluídas mostram "concluída em", que é o certo lá).

**Verifique**:
- `node --check web/app-painel.js` → exit 0
- `grep -cF 'text-brand-red' web/app-painel.js` → **≥ 1**
- `grep -cF 'atrasada · entrega' web/app-painel.js` → **≥ 1**

### Passo 5: prova de que a ordem mudou (teste)

Estenda `deploy/test-processos-colunas.sh`. **Leia o arquivo inteiro antes** — ele já sobe
`php -S`, monta um sqlite sintético e lê o JSON do endpoint; siga as funções de asserção
dele, não invente outras.

Acrescente um caso com **três** fichas em aberto:

| ficha | prioridade | entrega |
|---|---|---|
| A | 3 (Normal) | ontem |
| B | 1 (Urgente) | daqui a 30 dias |
| C | 1 (Urgente) | sem data (`data_entrega` ausente) |

Asserções:
1. `resumo.abertos[0].id === 'A'` — a Normal atrasada vem **antes** da Urgente no prazo.
   É exatamente o que a regra antiga fazia ao contrário; se este teste passar com o código
   velho, ele não está provando nada.
2. `resumo.abertos[2].id === 'C'` — a ficha sem data vai para o **fim**, mesmo Urgente.
3. `count(resumo.abertos) === 3` — nada foi cortado.

O CI exige **saída não-vazia**: imprima o resultado de cada asserção
(`.github/workflows/testes.yml` trata teste silencioso como falha).

**Verifique**: `bash deploy/test-processos-colunas.sh` → exit 0, com as três asserções na saída.

### Passo 6: conferência no navegador (obrigatória)

```
php -S localhost:8100 -t web
# abra http://localhost:8100/painel.php
```

Com o console aberto, confirme:

1. **Zero erro no console.**
2. "Pedidos em aberto" tem **três abas** com contagem, e a aba "Em aberto" lista **todas**
   as fichas em aberto (compare com o número do card "Em produção"), rolando dentro do card.
3. A **primeira linha** é a ficha com a entrega mais antiga — não mais a Urgente mais nova.
4. A aba **Atrasadas** só mostra linhas com o selo vermelho "Atrasado".
5. A aba **Concluídas** lista fichas e a última coluna vira "Concluída em".
6. Clicar no nome da ficha em **qualquer** aba abre o preview da folha (se não abrir,
   faltou o `bindPeek()`).
7. No **Mapa da produção**, cada card em produção mostra a data de entrega; os atrasados
   aparecem em vermelho com a palavra "atrasada".
8. Dentro de cada coluna do kanban, os cards estão em ordem de entrega crescente.

## Plano de teste

- Estenda `deploy/test-processos-colunas.sh` conforme o passo 5 (ordem + ausência de corte).
- Rode a suíte que toca este endpoint: `bash deploy/test-processos-colunas.sh` e
  `bash deploy/test-conta-etapa.sh` — as duas em exit 0.
- Não há teste automatizado de JS de tela neste repositório; o passo 6 é a verificação do
  front e é **obrigatório**.

## Critérios de pronto

- [ ] `php -l web/api/producao.php` → `No syntax errors detected`
- [ ] `node --check web/app-painel.js` → exit 0
- [ ] `bash deploy/test-processos-colunas.sh` → exit 0, com as 3 asserções novas
- [ ] `bash deploy/test-conta-etapa.sh` → exit 0
- [ ] `grep -cF 'array_slice($abertos, 0, 12)' web/api/producao.php` → 0
- [ ] `grep -cF '9999-99-99' web/api/producao.php` → ≥ 2
- [ ] `grep -cF 'PAN_ABA' web/app-painel.js` → ≥ 4
- [ ] O comentário do `$ordem` descreve a regra NOVA e cita 2026-08-11
- [ ] Passo 6 feito no navegador, console limpo
- [ ] `git status` sem arquivo fora do escopo
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte, sem improvisar, se:

- O plano 212 ainda não estiver aplicado (os dois editam os mesmos dois arquivos).
- Os trechos de "Estado atual" não baterem com o código vivo.
- `deploy/test-processos-colunas.sh` passar **sem** você ter mudado o comparador. Isso quer
  dizer que a asserção do passo 5 não está provando a ordem — reescreva-a até ela falhar
  contra o código antigo.
- A aba "Concluídas" vier vazia num banco que tem fichas concluídas: significa que
  `resumo.mapa.fim` mudou de forma, e o passo 3b assumiu errado.
- Alguma tela **fora** do Processos mudar de ordem. Só `abertos` e `mapa` usam este
  comparador; se outra lista mexeu, você editou o `usort` errado.

## Notas de manutenção

- **A regra de ordenação agora está registrada em dois lugares** com espíritos parecidos:
  aqui (`$ordem`, servidor) e no plano 214 (`renderProdList`, cliente, aba Produção da
  Ficha). São listas diferentes alimentadas por endpoints diferentes; não dá para
  compartilhar sem unificar os endpoints. **Se mudar a regra de novo, mude nos dois** —
  e é isso que o revisor deve conferir.
- **Ficha sem data de entrega vai para o fim de tudo.** É o efeito colateral aceito da
  decisão. Se aparecer reclamação, o conserto certo é tornar a data obrigatória na ficha,
  não reordenar aqui.
- **O teto de `abertos` virou 300.** Se a fábrica passar disso, a lista silenciosamente
  corta de novo — o certo aí é paginar, não aumentar o número.
- **Adiado de propósito**: a aba "Concluídas" duplica o modal "ver todas" que o kanban já
  abre (`abrirArquivo()`). Convergir os dois é limpeza para outro plano; não faça agora,
  porque o modal tem um layout próprio que o operador conhece.
