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

### ⚠️ Ressalva que precisa chegar ao operador: o período move MENOS coisa do que parece

Medido neste commit: o bloco `resumo` de `web/api/producao.php` (linhas 162-318) **ignora
`$de`/`$ate` por completo**. Ele calcula tudo sobre `$hoje = date('Y-m-d')` (linha 163) e
sobre a tabela inteira de fichas (linha 170, `SELECT ... FROM fichas` sem `WHERE`).

Ou seja, os chips de período **nunca** mexeram nos 4 KPIs, na Meta, no Mapa da produção nem
em Pedidos em aberto. Eles alimentam só os campos de topo (`por_setor`, `serie`, ...).

**Depois deste plano, com "Produção por setor" removido, o seletor de período passa a mover
exatamente UMA coisa na tela: o gráfico "Evolução da produção".** Clicar em "Hoje" vai
mostrar um gráfico de um ponto só e mais nada muda.

Isso **não é um defeito introduzido aqui** e não está no escopo consertar. Mas o executor
deve registrar isso no relatório final, e o operador precisa saber — senão o chip novo vai
parecer quebrado. Se ele quiser que o período filtre o resto da tela, é outro plano (e uma
mudança grande: `resumo` teria que passar a receber recorte de data).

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

⚠️ **Armadilha, e a decisão que a desarma**: o valor do chip novo **tem que ser `'1d'`, não
`'hoje'`**.

- `parseInt('hoje', 10)` é `NaN`, e `NaN || 7` é **7** — um chip com valor `'hoje'`
  apareceria selecionado mostrando **7 dias de dado**, sem erro nenhum. É o defeito mais
  provável deste plano.
- `parseInt('1d', 10)` é `1`, e `ultimosNDias(1)` já devolve `[hoje, hoje]`
  (`web/app-shared.js:348-353`: `de.setDate(de.getDate() - (n - 1))` com `n=1` não recua
  nada). Ou seja: **com `'1d'` o mecanismo genérico que já existe resolve sozinho, sem
  nenhum ramo novo em `panRange()`** — e o valor fica consistente com `'7d'`/`'14d'`/`'30d'`.

Existe um chip "Hoje" em `web/app-gestao.js:1480`, mas ele usa o valor `'hoje'` com um ramo
explícito (`const dias = PROC_WIN === 'hoje' ? 0 : ...`, linha 1449). **Não copie esse** —
aquele arquivo tem um seletor próprio, escrito à mão, com outra escala de valores
(`'7'`/`'30'` sem o `d`), e — como a seção ⚠️ 4 mostra — é código inalcançável.

`ultimosNDias(n)` está em `web/app-shared.js:348` e devolve `[de, ate]` cobrindo N dias
**incluindo hoje**.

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

### ⚠️ 4. Por que os blocos da API ficam, mesmo sem tela consumindo

Existe um segundo consumidor **aparente** de `por_setor`/`gargalos`/`total`:
`web/app-gestao.js:1464-1546` (`renderProcessos`), que busca o mesmo endpoint sem
`?resumo=1` na linha 1468. **Ele é código inalcançável** — verificado neste commit:

```js
// web/app-gestao.js:13-16
// 'processos' saiu em 2026-07-21: virou a página "Processos" (painel.php). Fora desta
// lista, ?tab=processos cai na aba padrão — o renderProcessos continua no arquivo,
// só inalcançável. Reativar: devolver 'processos' aqui E em roles.php (GESTAO_SUB/GESTAO_TABS).
const GES_TABS_VALIDAS = ['clientes', 'trafego', 'produtos'];
```

`renderTab()` (`web/app-gestao.js:196-201`) tem a linha
`if (GES_TAB === 'processos') return renderProcessos();`, mas `GES_TAB` nunca recebe esse
valor: ele nasce filtrado por `GES_TABS_VALIDAS` (linha 19-22) e só muda por `setGesTab(k)`
(linha 188), alimentado pela sidebar, que vem de `inc/roles.php`.

**Mesmo assim, NÃO apague nada da API neste plano.** Três razões:

1. **Tem teste.** `deploy/test-ficha-delete.php:132-134` bate direto no endpoint e assere
   sobre `por_setor` **e** `ops`:
   ```php
   $somaPorSetor = array_sum($prod['por_setor'] ?? []);
   check('soma de por_setor == soma das OPs que sobraram (11, so F2TEST)', $somaPorSetor, 11);
   ```
   Apagar o bloco 1 quebra esse teste, que não tem nada a ver com o pedido do operador.
2. **A reativação é documentada.** O comentário acima diz como devolver a aba
   ("Reativar: devolver 'processos' aqui E em roles.php"). Apagar a fonte de dados dela em
   silêncio transforma um caminho documentado num caminho quebrado.
3. **Apagar o bloco 5 (gargalos) é uma mudança de PERFORMANCE, não de UI.** É a query mais
   cara do endpoint (varre todas as fichas com `processo` e decodifica dois JSONs por linha,
   sem filtro de período). Vale fazer — **em plano próprio, com medição antes e depois**.
   Pendurá-la numa remoção de card é como esconder um refactor dentro de um PR de layout.

Resumo: este plano remove **só o front**. `web/api/producao.php` sai deste plano com
exatamente uma mudança — a do passo 4 (campos novos), nada removido.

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
- `deploy/test-conta-etapa.sh` — a asserção nova da seção "Plano de teste"
- `plans/README.md` — sua linha de status, no fim

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `web/app-gestao.js` — inclusive `renderProcessos()` e todo o bloco 1464-1546, que é
  código inalcançável (seção ⚠️ 4). Remover código morto é faxina legítima, mas **não
  neste plano**: ele tem comentário próprio dizendo como reativar a aba, e apagá-lo de
  carona numa mudança de UI esconde a decisão.
- Os blocos 1 (`$porSetor`) e 5 (`$gargalos`) de `web/api/producao.php` — ver a seção
  ⚠️ 4 acima: um tem teste (`deploy/test-ficha-delete.php`), o outro é uma mudança de
  performance que merece plano e medição próprios.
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

### Passo 2: a tela Processos ganha o chip "Hoje"

Em `web/app-painel.js`:

**2a.** Na chamada de `periodoControl` (linha ~81), passe o preset novo:

```js
  const winBtns = periodoControl({ id: 'pan', valor: PAN_WIN, de: PAN_DE, ate: PAN_ATE, modo: 'exato',
                                   // '1d', não 'hoje': parseInt('1d') é 1 e ultimosNDias(1)
                                   // já devolve [hoje, hoje]. Com 'hoje', parseInt daria NaN,
                                   // o `|| 7` de panRange() assumiria e o chip mostraria 7
                                   // dias de dado parecendo selecionado. Ver o passo 2b.
                                   antes: [['1d', 'Hoje']] });
```

**2b.** **Não mexa em `panRange()`.** Confirme, lendo a linha ~39, que ela é exatamente:

```js
  const [de, ate] = ultimosNDias(parseInt(PAN_WIN, 10) || 7);
```

Com `PAN_WIN === '1d'` isso já devolve hoje..hoje. **Se você sentir vontade de acrescentar
um ramo aqui, o valor do chip está errado** — volte ao 2a.

**2c.** Atualize o comentário de `PAN_WIN` (linha ~9) para listar o valor novo:

```js
let PAN_WIN = '7d';       // preset ativo: '1d' (Hoje) | '7d' | '14d' | '30d' | 'custom'
```

**O padrão continua `'7d'`** — o operador pediu o chip em primeiro lugar, não que ele
venha selecionado.

**Verifique**:
- `node --check web/app-painel.js` → exit 0
- `grep -cF "'1d'" web/app-painel.js` → **≥ 1**
- `grep -cF "PAN_WIN === 'hoje'" web/app-painel.js` → **0** (não há ramo novo)
- `grep -cF 'ultimosNDias(parseInt(PAN_WIN, 10) || 7)' web/app-painel.js` → **1**
  (`panRange` intacta)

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
- `grep -cF 'feito_setor' web/api/producao.php` → **1**
  (⚠️ corrigido em 2026-08-11: a versão anterior deste critério pedia ≥ 2 e era
  **insatisfazível**. A variável PHP é `$feitoSetor`, em camelCase; a string literal
  `feito_setor` só aparece uma vez, na chave do JSON de saída. Um executor tentando
  fazer o número bater renomearia a variável sem motivo.)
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
   Se vier um intervalo de 7 dias, o valor do chip não é `'1d'` — volte ao passo 2a.
4. Os cards "Produção por setor" e "Tempo médio por setor" **sumiram**.
5. O card se chama **"Meta total"** e o denominador de cada linha é o mesmo número que o
   card "Em produção" mostra como "N peças em M fichas".
6. **Confirme a ressalva do período** (a que precisa ir para o operador): alternando entre
   Hoje / 7 dias / 30 dias, o **único** elemento que muda é o gráfico "Evolução da
   produção". Os 4 KPIs, a Meta total, o Mapa da produção e Pedidos em aberto ficam
   idênticos. Isso é o comportamento **esperado** (ver "Por que isso importa") — anote no
   relatório, não tente consertar.
7. A resposta da API **ainda traz** `por_setor` e `gargalos` (confira o JSON na aba
   Network). Se sumiram, você apagou bloco da API — reverta; a remoção é só de front.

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
- [ ] `php deploy/test-ficha-delete.php` → exit 0 (é ele que assere `por_setor` na API)
- [ ] `grep -cF 'pan-setor' web/app-painel.js` → 0
- [ ] `grep -cF 'drawGargalo' web/app-painel.js` → 0
- [ ] `grep -cF 'panDur' web/app-painel.js` → 0
- [ ] `grep -cF "PAN_WIN === 'hoje'" web/app-painel.js` → 0 (o chip é `'1d'`, sem ramo novo)
- [ ] `grep -cF 'gargalos' web/api/producao.php` → ≥ 2 (**não** foi apagado)
- [ ] `grep -cF "'por_setor' =>" web/api/producao.php` → 1 (a chave **não** saiu do JSON)
      (⚠️ corrigido em 2026-08-11: antes este critério pedia `grep -cF 'por_setor'` → ≥ 2,
      que era insatisfazível já em `6b7ace3` — a variável é `$porSetor`, camelCase.)
- [ ] `git diff --stat web/app-gestao.js` → **vazio** (o arquivo não foi tocado)
- [ ] Passo 6 feito no navegador, console limpo, e a ressalva do período anotada no relatório
- [ ] `git status` não mostra arquivo fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte, sem improvisar, se:

- Os trechos de "Estado atual" não baterem com o código vivo (o repositório andou).
- `GES_TABS_VALIDAS` (`web/app-gestao.js:16`) passar a **incluir** `'processos'`. Isso
  significaria que a aba foi reativada e `renderProcessos()` voltou a rodar — a seção ⚠️ 4
  mudaria de "código morto que fica por precaução" para "consumidor vivo", e apagar
  qualquer coisa da API viraria quebra de tela. **Confira antes do passo 4.**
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
  continuam intactos; (b) que o acumulador do passo 4b está **fora** do `if` da entrega;
  (c) que o chip é `'1d'` e `panRange()` não ganhou ramo.
- **`periodoControl` ganhou uma terceira posição de inserção** (`antes`, `extras`). Se uma
  quarta aparecer, é sinal de que o componente deveria aceitar a lista inteira por
  parâmetro — troque as três por um `o.presets` opcional aí.
- **Dívida vizinha, registrada e NÃO feita aqui** (nenhuma foi pedida pelo operador; cada
  uma merece plano próprio):
  - `web/app-gestao.js:1464-1546` (`renderProcessos` e amigos, ~170 linhas) é **código
    morto** desde 2026-07-21 e continua sendo baixado por todo mundo que abre a Gestão.
    Junto dele morre o segundo seletor de período escrito à mão (`:1480`).
    O comentário de `web/app-painel.js:260` ("Mesmo padrão do PROC_ABERTAS da aba
    Processos") aponta para dentro desse código morto — referência cruzada enganosa.
  - **`web/api/producao.php` varre a tabela `fichas` inteira três vezes por request**
    (linhas 86, 100 e 170), decodificando JSON linha a linha, sem filtro de período nas
    duas últimas. A tabela só cresce. É o mesmo perfil de degradação silenciosa do índice
    geográfico (plano 203): rápido até não ser. **Meça antes de mexer** — os três blocos
    leem "todas as fichas" por razões diferentes (o de planejado só quer abertas; o de
    gargalos quer `processo` preenchido; o do resumo precisa das concluídas para a coluna
    `fim` do kanban), então um filtro ingênuo quebra `deploy/test-processos-colunas.sh`.
  - `serie_setor` (`web/api/producao.php:326`) não é consumido por nenhum JS.
