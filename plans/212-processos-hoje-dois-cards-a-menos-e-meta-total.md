# Plano 212: Processos ganha o período "Hoje", perde dois cards e a meta do dia vira meta total

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 6b7ace3..HEAD -- web/app-painel.js web/app-shared.js web/api/producao.php`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1
- **Esforço**: M
- **Risco**: MED — `web/app-shared.js` é carregado por 7 telas e `web/api/producao.php`
  serve DUAS páginas (Processos e a aba Gestão → Processos). O passo 1 e o passo 4
  existem justamente para não quebrar as outras.
- **Depende de**: nenhum
- **Categoria**: feature
- **Planejado em**: commit `6b7ace3`, 2026-08-11

## Por que isso importa

Pedido do operador (2026-08-11), com prints da tela **Processos** (`web/painel.php`):

1. O seletor de período começa em "7 dias". Ele quer **"Hoje" como primeira opção** —
   é o recorte que ele mais olha, e hoje precisa clicar em "Personalizado" e preencher
   duas datas para conseguir o dia corrente.
2. Os cards **"Produção por setor"** (gráfico de barras) e **"Tempo médio por setor"**
   saem da tela. Ele marcou os dois com "remover" no print. Os números continuam
   existindo na aba **Gestão → Processos**, que é outra tela e não faz parte deste plano.
3. O card **"Meta do dia"** vira **"Meta total"**: em vez do alvo rateado por dia até a
   entrega (que hoje mostra "Estamparia / DTF 72 / 74"), deve mostrar **quantas peças já
   foram feitas** contra **o total de todas as fichas em aberto juntas** (o mesmo 1.147
   que o card "Em produção" já exibe).

O ganho do item 3 é o que dá sentido aos outros dois: a meta rateada por dia é um número
derivado que ninguém consegue conferir de cabeça; "fez 1.053 das 1.147 peças pedidas" é
um número que bate com a fábrica.

## Estado atual

Arquivos e papéis:

- `web/painel.php` — só o shell HTML da tela Processos (sidebar, modais, `<div id="content">`).
  **Não contém nenhum dos cards deste plano**; tudo é montado por JS. Você não vai editá-lo.
- `web/app-painel.js` — todo o comportamento da tela Processos. É aqui que os cards nascem.
- `web/app-shared.js` — helpers compartilhados por 7 telas. Contém `periodoControl()`,
  o componente que desenha os chips de período.
- `web/api/producao.php` — a API que alimenta as duas telas de produção.

### 1. Os chips de período

`web/app-shared.js:265` define a lista fixa, e `web/app-shared.js:275-283` a monta:

```js
const PERIODO_PADRAO = [['7d', '7 dias'], ['14d', '14 dias'], ['30d', '30 dias']];
...
function periodoControl(o) {
  const id = o.id;
  const presets = [...PERIODO_PADRAO, ...(o.extras || []), ['custom', 'Personalizado']];
```

Já existe um `o.extras`, mas ele é concatenado **depois** dos padrões — serve para
acrescentar no fim, não no começo. Por isso "Hoje" não cabe hoje.

`web/app-painel.js:9` e `:35-41` guardam e traduzem a janela ativa:

```js
let PAN_WIN = '7d';       // preset ativo (plano 155): '7d' | '14d' | '30d' | 'custom'
...
function panRange() {
  if (PAN_WIN === 'custom' && PAN_DE && PAN_ATE) return { de: PAN_DE, ate: PAN_ATE };
  const [de, ate] = ultimosNDias(parseInt(PAN_WIN, 10) || 7);
  return { de, ate };
}
```

⚠️ **Armadilha**: `parseInt('hoje', 10)` devolve `NaN`, e `NaN || 7` devolve **7**. Se
você só acrescentar o chip sem tocar em `panRange()`, clicar em "Hoje" mostra
silenciosamente 7 dias. É o defeito mais provável deste plano — o passo 2 existe por causa dele.

**Exemplar dentro do próprio repositório**: a aba Gestão → Processos JÁ tem um chip
"Hoje" que funciona. `web/app-gestao.js:1480` e `:1449`:

```js
const winBtns = [['hoje', 'Hoje'], ['7', '7 dias'], ['30', '30 dias'], ['custom', 'Personalizado']].map(...)
...
const dias = PROC_WIN === 'hoje' ? 0 : (PROC_WIN === '7' ? 6 : 29);
```

Copie o espírito (um ramo explícito para `'hoje'`), não a letra (lá os valores são
`'7'`/`'30'`, aqui são `'7d'`/`'30d'`).

`ultimosNDias(n)` está em `web/app-shared.js:348` e devolve `[de, ate]` cobrindo N dias
**incluindo hoje** — logo `ultimosNDias(1)` já é exatamente "hoje".

### 2. Os dois cards que saem

Markup, em `web/app-painel.js:107-131` (dois `grid` irmãos):

```js
    <div class="grid lg:grid-cols-3 gap-4">
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Produção por setor</h4>
        <div class="h-60"><canvas id="pan-setor"></canvas></div>
      </div>
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Evolução da produção</h4>
        <div class="h-60"><canvas id="pan-serie"></canvas></div>
      </div>
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Meta do dia</h4>
        <div id="pan-meta" class="space-y-2.5"></div>
      </div>
    </div>

    <div class="grid lg:grid-cols-3 gap-4">
      <div class="card rounded-2xl p-4">
        <h4 class="text-sm font-semibold text-white mb-3">Tempo médio por setor</h4>
        <div id="pan-gargalo" class="space-y-2"></div>
      </div>
      <div class="card rounded-2xl p-4 lg:col-span-2">
        <h4 class="text-sm font-semibold text-white mb-3">Pedidos em aberto</h4>
        <div id="pan-abertos" class="overflow-x-auto"></div>
      </div>
    </div>
```

Código que os preenche:

- `Produção por setor` → o primeiro `mkChart` de `drawCharts()`, `web/app-painel.js:157-161`
  (usa `d.por_setor`).
- `Tempo médio por setor` → `drawGargalo()`, `web/app-painel.js:194-205` (usa `PAN.gargalos`),
  chamada em `:140`. O helper `panDur()` (`web/app-painel.js:43-50`) existe **só** para ele.

### 3. O card "Meta do dia"

`drawMeta()`, `web/app-painel.js:170-192`:

```js
function drawMeta() {
  const r = PAN.resumo || {};
  const meta = r.meta_dia || {}, feito = r.hoje_setor || {};
  const temMeta = PAN_ETAPAS.some((e) => (meta[e] || 0) > 0);
  if (!temMeta) {
    $('pan-meta').innerHTML = '<p class="text-sm text-slate-500">Nenhuma ficha em aberto com data de entrega — sem meta a ratear.</p>';
    return;
  }
  $('pan-meta').innerHTML = PAN_ETAPAS.map((e) => {
    const alvo = meta[e] || 0, f = feito[e] || 0;
    const pct = alvo > 0 ? Math.round((f / alvo) * 100) : 0;
```

Do lado do servidor, `web/api/producao.php:247-263` calcula o rateio:

```php
    if ($entrega !== null && $metaTotal > 0) {
      $dias = (int)floor((strtotime($entrega) - strtotime($hoje)) / 86400);
      if ($dias < 1) $dias = 1;
      $daFicha = array_keys(etapas_da_ficha($payload));
      foreach (PROD_ETAPAS_QTD as $e) {
        if (!in_array($e, $daFicha, true)) continue;
        $falta = $metaTotal - conta_da_etapa($p, $e, $ap($f['id'], $e)['por_tam'], $ap($f['id'], $e)['total'], $metaTotal);
        if ($falta > 0) $metaDia[$e] += (int)ceil($falta / $dias);
      }
    }
```

Repare que `conta_da_etapa(...)` — o "quanto já foi feito nesta etapa desta ficha" — **já é
calculado aqui**. O que falta é acumulá-lo num total por setor. E `$pecasEmProducao`
(`web/api/producao.php:230`) já soma `$metaTotal` de todas as fichas em aberto: é o
denominador que o operador pediu.

`conta_da_etapa()` mora em `web/inc/etapas.php:83` e já embute a regra "etapa concluída à
mão sem lançar tamanho conta a meta da ficha" (plano 210). **Use ela, não reimplemente.**

### ⚠️ 4. O que NÃO pode ser apagado da API

`web/api/producao.php` serve **duas** páginas. A aba Gestão → Processos busca o MESMO
endpoint sem `?resumo=1` (`web/app-gestao.js:1468`) e consome os campos que este plano
tira da tela Processos — `web/app-gestao.js:1491-1503`:

```js
  const cards = d.etapas.map((e) => `
    <div class="card rounded-2xl p-4">
      <p class="text-[11px] uppercase tracking-wider text-slate-500">${esc(PROC_LABEL[e] || e)}</p>
      <p class="font-display text-2xl font-bold text-white tabular-nums mt-1">${nf(d.por_setor[e] || 0)}</p>
      <p class="text-[11px] text-slate-500 mt-0.5">peças · média ${esc(procDur(d.gargalos[e]))}</p>
    </div>`).join('');
...
        <span class="text-[11px] text-slate-500">· ${nf(d.total)} peças no período</span>
```

Ou seja: **`por_setor`, `gargalos` e `total` continuam sendo usados.** Este plano remove
os cards do **front do Processos** e não toca nos blocos 1 e 5 de `web/api/producao.php`.
Apagar o cálculo dos gargalos zeraria a linha "peças · média —" da Gestão em silêncio.

### Convenções da casa que valem aqui

- Comentário em português explicando **o porquê** da decisão, não o quê. Veja o padrão
  em `web/api/producao.php:8-20` e `web/app-painel.js:11-18`.
- Nada de build: é PHP + JS solto servido direto. Editou, recarregou, viu.
- Helpers já existentes: `nf()` (número), `esc()` (escape), `dmy()` (data BR), `$()` —
  todos em `web/app-shared.js`. Não recrie.

## Comandos que você vai precisar

| Objetivo | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/producao.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-painel.js && node --check web/app-shared.js` | exit 0, sem saída |
| Teste do kanban | `bash deploy/test-processos-colunas.sh` | termina com `OK` / exit 0 |
| Teste da meta/etapa | `bash deploy/test-conta-etapa.sh` | exit 0 |
| Servidor local | `php -S localhost:8100 -t web` | requer `painel-config.php` acima do docroot |

⚠️ **`node --check` não pega tudo.** Ele valida sintaxe, não referência morta: uma função
apagada e ainda chamada passa no `--check` e explode no navegador (foi o `ReferenceError`
do lote 108-119). O passo 6 existe para isso.

⚠️ **O `grep` deste ambiente mente com `$` e parênteses.** Para qualquer padrão com cifrão
use `grep -F` com aspas simples. E onde o critério contar ocorrências que possam incluir o
comentário que este plano manda colar, trate o número como **mínimo** — **nunca apague
comentário explicativo para o contador bater.**

## Escopo

**Em escopo** (os únicos arquivos que você deve modificar):
- `web/app-shared.js` — só a função `periodoControl` (passo 1)
- `web/app-painel.js` — passos 2, 3, 5, 6
- `web/api/producao.php` — só o bloco do `?resumo=1` (passo 4)
- `plans/README.md` — sua linha de status, no fim

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `web/app-gestao.js` — a aba Gestão → Processos continua exatamente como está,
  com o gráfico por setor e a média por etapa. O operador pediu a mudança na tela
  **Processos**, que é `web/painel.php`.
- Os blocos 1 (`$porSetor`) e 5 (`$gargalos`) de `web/api/producao.php` — ver a seção
  ⚠️ 4 acima. Eles alimentam a Gestão.
- `web/painel.php` — o shell não tem nenhum dos cards; não há o que mudar lá.
- As outras 7 chamadas de `periodoControl` (`web/app-gestao.js:530` e `:1136`,
  `web/app-relatorios-numeros.js:94`, `web/app-loja.js:705`, `web/app-anuncios.js:163`,
  `web/app-organico.js:87`, `web/app-metas.js:554`). O passo 1 é aditivo de propósito
  para que nenhuma delas mude de comportamento.
- A lista `abertos` e o kanban — são do plano 213.

## Git

- Branch: `advisor/212-processos-hoje-e-meta-total`
- Um commit por passo lógico. Estilo do repositório (veja `git log --oneline -15`):
  `feat(processos): a meta do dia vira meta total`
- **Não** faça push nem abra PR sem o operador pedir.

## Passos

### Passo 1: `periodoControl` passa a aceitar presets ANTES dos padrões

Em `web/app-shared.js`, na função `periodoControl` (linha ~275), troque a montagem de
`presets` para aceitar um `o.antes`:

```js
  // `antes` entra na frente dos padrões (o `extras` entra depois). Existe porque a tela
  // Processos precisa de "Hoje" como PRIMEIRA opção, e concatenar no fim não resolveria.
  // Aditivo de propósito: quem não passa `antes` continua com a lista de sempre.
  const presets = [...(o.antes || []), ...PERIODO_PADRAO, ...(o.extras || []), ['custom', 'Personalizado']];
```

Atualize também o comentário de opções na linha ~267 para incluir `antes`.

**Não** mexa em mais nada desta função.

**Verifique**:
- `node --check web/app-shared.js` → exit 0
- `grep -cF 'o.antes' web/app-shared.js` → **≥ 1**
- `grep -cF 'PERIODO_PADRAO' web/app-shared.js` → **2** (a definição e o uso)

### Passo 2: a tela Processos ganha o chip "Hoje" e `panRange()` passa a entendê-lo

Em `web/app-painel.js`:

**2a.** Na chamada de `periodoControl` (linha ~81), passe o preset novo:

```js
  const winBtns = periodoControl({ id: 'pan', valor: PAN_WIN, de: PAN_DE, ate: PAN_ATE, modo: 'exato',
                                   antes: [['hoje', 'Hoje']] });
```

**2b.** Em `panRange()` (linha ~35), acrescente o ramo explícito ANTES da conta genérica:

```js
function panRange() {
  if (PAN_WIN === 'custom' && PAN_DE && PAN_ATE) return { de: PAN_DE, ate: PAN_ATE };
  // 'hoje' PRECISA de ramo próprio: parseInt('hoje') é NaN e o `|| 7` abaixo devolveria
  // 7 dias em silêncio — o chip pareceria funcionar mostrando o período errado.
  if (PAN_WIN === 'hoje') return (([de, ate]) => ({ de, ate }))(ultimosNDias(1));
  const [de, ate] = ultimosNDias(parseInt(PAN_WIN, 10) || 7);
  return { de, ate };
}
```

(Se preferir, escreva em duas linhas com uma variável intermediária — o que importa é o
ramo existir e devolver `{de, ate}` com a data de hoje nos dois campos.)

**2c.** Atualize o comentário de `PAN_WIN` (linha ~9) para listar o valor novo:

```js
let PAN_WIN = '7d';       // preset ativo: 'hoje' | '7d' | '14d' | '30d' | 'custom'
```

**O padrão continua `'7d'`** — o operador pediu o chip em primeiro lugar, não que ele
venha selecionado.

**Verifique**:
- `node --check web/app-painel.js` → exit 0
- `grep -cF "'hoje'" web/app-painel.js` → **≥ 2** (o preset e o ramo do `panRange`)

### Passo 3: remover os dois cards do front

Em `web/app-painel.js`:

**3a.** No template de `draw()`, apague o `<div class="card ...">` do **"Produção por setor"**
(com o `<canvas id="pan-setor">`) e mude a grade que o continha de `lg:grid-cols-3` para
`lg:grid-cols-2`, deixando Evolução + Meta lado a lado.

**3b.** Apague o `<div class="card ...">` do **"Tempo médio por setor"** (com o
`<div id="pan-gargalo">`). O segundo grid passa a ter só "Pedidos em aberto"; troque-o
por um card solto, sem grade e sem `lg:col-span-2`:

```js
    <div class="card rounded-2xl p-4">
      <h4 class="text-sm font-semibold text-white mb-3">Pedidos em aberto</h4>
      <div id="pan-abertos" class="overflow-x-auto"></div>
    </div>
```

**3c.** Apague a chamada `drawGargalo();` (linha ~140) e a função `drawGargalo()` inteira
(linhas ~194-205).

**3d.** Apague a função `panDur()` (linhas ~43-50) — ela só servia ao card removido.
Confirme com `grep -n panDur web/app-painel.js` que não sobrou chamada.

**3e.** Em `drawCharts()`, apague o primeiro `mkChart('pan-setor', 'bar', {...})` inteiro.
Mantenha o `mkChart('pan-serie', ...)`.

⚠️ **Mantenha `PAN_ETAPAS` e `PAN_LABEL`** — o passo 5 (`drawMeta`) continua usando os dois.
`PAN_COR` também fica: o kanban usa (`web/app-painel.js:279`).

**Verifique** (todos devem devolver **0**):
- `grep -cF 'pan-setor' web/app-painel.js`
- `grep -cF 'pan-gargalo' web/app-painel.js`
- `grep -cF 'drawGargalo' web/app-painel.js`
- `grep -cF 'panDur' web/app-painel.js`
- `grep -cF 'Tempo médio por setor' web/app-painel.js`
- `node --check web/app-painel.js` → exit 0
- **E**: `grep -cF 'PAN_ETAPAS' web/app-painel.js` → **≥ 2** (definição + uso em `drawMeta`)

### Passo 4: a API passa a devolver o feito e a meta TOTAIS por setor

Em `web/api/producao.php`, dentro do bloco `if (($_GET['resumo'] ?? '') === '1')`:

**4a.** Ao lado de `$metaDia` (linha ~186), declare os dois acumuladores:

```php
  $metaDia = array_fill_keys(PROD_ETAPAS_QTD, 0);
  // Plano 212: a tela Processos deixou de mostrar a meta RATEADA por dia e passou a
  // mostrar o total: quanto cada setor já fez, contra o total de peças de todas as
  // fichas em aberto. `meta_dia` continua sendo devolvido — nada mais o consome hoje,
  // mas ele é a base do rateio e sair daqui é decisão de outro plano.
  $metaSetor  = array_fill_keys(PROD_ETAPAS_QTD, 0);
  $feitoSetor = array_fill_keys(PROD_ETAPAS_QTD, 0);
```

**4b.** No laço das fichas em aberto, **fora** do `if ($entrega !== null && $metaTotal > 0)`
(porque ficha sem data de entrega também tem peça para fazer, e o total tem que fechar com
`pecas_em_producao`), acumule por setor. Coloque logo depois da linha que calcula `$coluna`
e antes do `$vencida`:

```php
    // Plano 212: meta TOTAL por setor. Só etapa que EXISTE nesta ficha — sem o filtro,
    // toda ficha Emaús somaria meta para 'envio' (e a Walk para 'estoque'), criando um
    // setor fantasma que nunca fecha. Mesmo filtro que o rateio já usa mais abaixo.
    foreach (array_keys(etapas_da_ficha($payload)) as $e) {
      if (!in_array($e, PROD_ETAPAS_QTD, true)) continue;   // 'finalizado' é marco, não produção
      $metaSetor[$e]  += $metaTotal;
      $feitoSetor[$e] += conta_da_etapa($p, $e, $ap($f['id'], $e)['por_tam'], $ap($f['id'], $e)['total'], $metaTotal);
    }
```

**4c.** No array `$resumo` (linha ~306), acrescente os dois campos ao lado de `meta_dia`:

```php
    'meta_dia' => $metaDia,
    'meta_setor'  => $metaSetor,
    'feito_setor' => $feitoSetor,
```

**Não apague nada** deste arquivo. `por_setor`, `gargalos`, `total`, `hoje_setor` e
`meta_dia` continuam saindo — ver a seção ⚠️ 4 do "Estado atual".

**Verifique**:
- `php -l web/api/producao.php` → `No syntax errors detected`
- `grep -cF 'feito_setor' web/api/producao.php` → **≥ 2**
- `grep -cF 'gargalos' web/api/producao.php` → **≥ 2** (continua existindo!)
- `bash deploy/test-conta-etapa.sh` → exit 0
- `bash deploy/test-processos-colunas.sh` → exit 0

### Passo 5: o card vira "Meta total"

Em `web/app-painel.js`:

**5a.** No template de `draw()`, troque o título do card:

```js
        <h4 class="text-sm font-semibold text-white mb-3">Meta total</h4>
```

**5b.** Reescreva `drawMeta()` para ler os campos novos. Mantenha a estrutura visual
(linha por setor + barra), mude só a fonte dos números e o texto do estado vazio:

```js
// Plano 212: "meta do dia" (alvo rateado pelos dias até a entrega) virou "meta total":
// quanto o setor já fez contra o total de peças de TODAS as fichas em aberto. O rateio
// era um número derivado que ninguém conferia de cabeça; este bate com a fábrica.
function drawMeta() {
  const r = PAN.resumo || {};
  const meta = r.meta_setor || {}, feito = r.feito_setor || {};
  const temMeta = PAN_ETAPAS.some((e) => (meta[e] || 0) > 0);
  if (!temMeta) {
    $('pan-meta').innerHTML = '<p class="text-sm text-slate-500">Nenhuma ficha em aberto — sem meta a cumprir.</p>';
    return;
  }
  $('pan-meta').innerHTML = PAN_ETAPAS.map((e) => {
    const alvo = meta[e] || 0, f = feito[e] || 0;
    // setor que não existe em nenhuma ficha aberta (ex.: 'envio' sem ficha Walk) não vira linha
    if (alvo <= 0) return '';
    const pct = Math.round((f / alvo) * 100);
    const cor = pct >= 100 ? C.green : (pct >= 70 ? C.blue : C.amber);
    return `<div>
      <div class="flex items-center justify-between text-xs mb-1">
        <span class="text-slate-300">${esc(PAN_LABEL[e])}</span>
        <span class="tabular-nums text-slate-400">${nf(f)} / ${nf(alvo)} <span style="color:${cor}">${pct}%</span></span>
      </div>
      <div class="h-1.5 rounded-full overflow-hidden" style="background:rgba(255,255,255,.07)">
        <div class="h-full rounded-full" style="width:${Math.min(100, pct)}%;background:${cor}"></div>
      </div>
    </div>`;
  }).join('');
}
```

Repare que a barra continua limitada a 100% (`Math.min`) mas o **percentual mostrado não é
limitado** — produção acima da meta deve aparecer como 105%, não como 100%.

**Verifique**:
- `node --check web/app-painel.js` → exit 0
- `grep -cF 'meta_setor' web/app-painel.js` → **≥ 1**
- `grep -cF 'meta_dia' web/app-painel.js` → **0** (o front não usa mais)
- `grep -cF 'Meta total' web/app-painel.js` → **≥ 1**

### Passo 6: conferência no navegador (obrigatória)

`node --check` não pega função apagada que ainda é chamada. Suba o servidor e **abra a
tela**:

```
php -S localhost:8100 -t web
# abra http://localhost:8100/painel.php
```

Confira, com o console do navegador aberto:

1. **Zero erro no console.** Um `ReferenceError: drawGargalo is not defined` significa que
   sobrou chamada — volte ao passo 3c.
2. O seletor mostra **`Hoje · 7 dias · 14 dias · 30 dias · Personalizado`**, nessa ordem.
3. Clicando em **Hoje**, a requisição na aba Network vai para
   `api/producao.php?resumo=1&de=<hoje>&ate=<hoje>` — **as duas datas iguais e iguais a hoje**.
   Se vier um intervalo de 7 dias, o ramo do passo 2b não pegou.
4. Os cards "Produção por setor" e "Tempo médio por setor" **sumiram**.
5. O card se chama **"Meta total"** e o denominador de cada linha é o mesmo número que o
   card "Em produção" mostra como "N peças em M fichas".
6. Abra **`http://localhost:8100/gestao.php` → aba Processos**: o gráfico "Produção por
   setor" e o "peças · média ..." de cada card **continuam lá e com número**. Se a média
   virou "—" em todas, você apagou o bloco 5 da API — reverta.

## Plano de teste

Este repositório testa PHP/shell em `deploy/`, não JS de tela. Não crie framework nenhum.

- **Estenda `deploy/test-conta-etapa.sh`** (ele já sobe `php -S`, monta um sqlite sintético
  e bate no endpoint) com um caso novo: com **duas** fichas em aberto de metas diferentes,
  uma delas SEM `data_entrega`, o `resumo.meta_setor.corte` devolvido deve ser igual a
  `resumo.pecas_em_producao`. É isso que prova que o acumulador do passo 4b ficou **fora**
  do `if` da entrega — o erro mais provável deste plano.
- Leia o arquivo inteiro antes de editar e siga a estrutura dele (mesmas funções de
  asserção, mesma forma de imprimir o resultado). O CI exige **saída não-vazia**: um teste
  que não imprime nada é tratado como falha (`.github/workflows/testes.yml`).
- Rode: `bash deploy/test-conta-etapa.sh` → exit 0, com a asserção nova aparecendo na saída.

## Critérios de pronto

Todos têm que valer:

- [ ] `php -l web/api/producao.php` → `No syntax errors detected`
- [ ] `node --check web/app-painel.js && node --check web/app-shared.js` → exit 0
- [ ] `bash deploy/test-processos-colunas.sh` → exit 0
- [ ] `bash deploy/test-conta-etapa.sh` → exit 0, com a asserção nova
- [ ] `grep -cF 'pan-setor' web/app-painel.js` → 0
- [ ] `grep -cF 'drawGargalo' web/app-painel.js` → 0
- [ ] `grep -cF 'panDur' web/app-painel.js` → 0
- [ ] `grep -cF 'gargalos' web/api/producao.php` → ≥ 2 (**não** foi apagado)
- [ ] `grep -cF 'por_setor' web/api/producao.php` → ≥ 2 (**não** foi apagado)
- [ ] Passo 6 feito no navegador, console limpo, e a aba Gestão → Processos intacta
- [ ] `git status` não mostra arquivo fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte, sem improvisar, se:

- Os trechos de "Estado atual" não baterem com o código vivo (o repositório andou).
- `web/app-gestao.js:1491-1503` não mais existir ou não mais usar `d.gargalos` — a premissa
  do que pode ou não ser apagado da API depende disso. **Confira antes do passo 4.**
- Depois do passo 5, `meta_setor` de algum setor vier **menor** que `feito_setor` do mesmo
  setor num banco de verdade. Isso significa que uma ficha está contando feito sem contar
  meta, e não é o que este plano quer.
- O total de `meta_setor.corte` **não** bater com `pecas_em_producao`. Não "conserte" o
  denominador ajustando o front — o erro está no passo 4b.
- Qualquer passo exigir tocar `web/app-gestao.js`.

## Notas de manutenção

- **`meta_dia` ficou órfão no servidor.** Nenhum front o consome depois deste plano. Foi
  mantido de propósito: ele é o único lugar onde a regra do rateio por prazo existe, e
  removê-lo é uma decisão de produto, não de faxina. Se um dia sair, saia com o
  `$dias`/`$falta` junto.
- **O revisor deve olhar com atenção**: (a) que os blocos 1 e 5 de `web/api/producao.php`
  continuam intactos — é o jeito mais fácil de quebrar a Gestão sem perceber; (b) que o
  acumulador do passo 4b está fora do `if` da entrega.
- **`periodoControl` ganhou uma terceira posição de inserção** (`antes`, `extras`). Se uma
  quarta aparecer, é sinal de que o componente deveria aceitar a lista inteira por
  parâmetro — troque as três por um `o.presets` opcional aí.
- **Adiado de propósito**: unificar o seletor de período da tela Processos com o da aba
  Gestão → Processos (que é um segundo componente, escrito à mão em `web/app-gestao.js:1480`).
  São duas implementações do mesmo controle; juntar é um plano próprio.
