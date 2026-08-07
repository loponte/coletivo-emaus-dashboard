# Plano 202: Processos ganha a coluna "Pedido finalizado" e a última coluna vira Estoque / Envio

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/api/producao.php web/app-painel.js web/painel.php`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P2
- **Esforço**: M
- **Risco**: MED (a página Processos é o mapa que o operador olha todo dia)
- **Depende de**: `plans/199-etapas-da-ficha-dependem-da-marca-e-do-dtf.md` — **obrigatório**
  (usa `etapas_da_ficha()`, `etapa_final()` e o `$payload` que o 199 passou a ler em
  `producao.php`). O plano 200 **não** é pré-requisito, mas até ele entrar nenhuma
  ficha terá `finalizado`/`envio` marcados e a coluna nova ficará legitimamente vazia.
- **Categoria**: feature
- **Planejado em**: commit `28dc3f3`, 2026-08-06
- **Baseline revisado**: 2026-08-06 — parta do branch `advisor/199-etapas-da-ficha`
  (ver a nota abaixo, é obrigatória)

## ⚠️ ATUALIZAÇÃO DE BASELINE — leia antes do Passo 1

Este plano foi escrito contra `28dc3f3`. Comece com:

```
git merge --ff-only advisor/199-etapas-da-ficha
```

Se falhar, PARE e reporte — sem o 199 nada neste plano funciona.

A `main` avançou para `13f0768`, mas **nenhum arquivo deste plano foi tocado por isso**.
O que mudou de verdade foi o **plano 199**, e só em `web/api/producao.php`:

- **`$ops` (a lista fora do `resumo`)** — a query já traz `payload`, ele já é
  decodificado no laço, e `$etapaAtual` **já** é calculado com
  `foreach (array_keys(etapas_da_ficha($payload)) as $e)`. O Passo 4a deste plano
  descreve isso como trabalho a fazer: **já está feito, confirme e siga**.
- **O laço do `resumo`** — mesma coisa: `$etapaAtual` já usa `etapas_da_ficha($payload)`.
- **O bloco das concluídas** — já usa `$fim = etapa_final($payload)` e
  `$tsFim = $p[$fim]['ts'] ?? ($p['estoque']['ts'] ?? null)`, e o item já sai com
  `'etapa' => $fim` e `'feito' => (int)($acc[$f['id']][$fim] ?? 0)`.
  **Atenção**: o Passo 2d deste plano manda trocar `'etapa' => $fim` por
  `'etapa' => 'fim'` (a COLUNA). Isso continua correto e ainda precisa ser feito —
  `$fim` é a etapa (`estoque`/`envio`), `'fim'` é a caixa do kanban.
- **`PROD_ETAPAS` ainda existe** e ainda é usada em `$porSetor`, nos gargalos, na meta
  do dia e no `$mapa`. O Passo 1 deste plano continua valendo integralmente.
- **`web/app-painel.js` não foi tocado pelo 199** — tudo em "Estado atual" sobre ele
  continua exato.

**Números de linha**: os de `producao.php` deslocaram. **Compare o CONTEÚDO, nunca o
número.**

**Sobre os critérios `grep -c`**: onde o número puder incluir o comentário que este
plano manda colar, trate-o como **mínimo**. **Nunca apague comentário explicativo para
fazer contador bater** — isso já aconteceu neste repositório e o comentário é o que
explica a decisão. E lembre que o shell expande `$` dentro de aspas duplas antes do
grep ver: use `grep -F` com aspas simples para padrões com cifrão.

## Por que isso importa

Decisão do operador (2026-08-06): o kanban da página **Processos** passa a ter **6
colunas**, sendo a 5ª **"Pedido finalizado"** — a ficha Walk que já saiu da produção
mas ainda não foi despachada. É exatamente o "está pronto, só falta enviar" que ele
pediu, e hoje não existe lugar na tela onde esse estado apareça.

A 6ª e última coluna passa a ser **"Estoque / Envio"**: ela é a coluna das concluídas,
e o que conclui depende da marca — Estoque na Emaús, Envio na Walk.

Sem este plano, uma ficha Walk que chegou no Envio **desaparece do kanban**: o mapa é
montado por chave de etapa, e `'envio'` não é chave de nenhuma coluna.

## Estado atual

### A página

O menu "Processos" é `web/painel.php` (`web/inc/roles.php:97`:
`'painel' => ['painel.php', 'Processos', 'factory']`), desenhado por
`web/app-painel.js` com dados de `web/api/producao.php?resumo=1`.

⚠️ **Não confunda com `renderProcessos()` de `web/app-gestao.js`** — aquilo é a aba
antiga da Gestão, **código morto** desde 2026-07-21 (`web/app-gestao.js:13-15` e
`web/inc/roles.php:54`: `'processos' => []`). Está fora de escopo.

### `web/app-painel.js:11-13`

```js
const PAN_ETAPAS = ['corte', 'estamparia', 'costura', 'arremate', 'estoque'];
const PAN_LABEL = { corte: 'Corte', estamparia: 'Estamparia', costura: 'Costura', arremate: 'Arremate', estoque: 'Estoque' };
const PAN_COR   = { corte: C.violet, estamparia: C.blue, costura: C.green, arremate: C.amber, estoque: C.pink };
```

`PAN_ETAPAS` é usado como **duas coisas ao mesmo tempo**, e é isso que este plano
precisa separar:

- **colunas do kanban** — `drawMapa()`, `web/app-painel.js:256`
- **séries dos gráficos e listas agregadas** — linhas 144-146 (gráfico por setor),
  159-170 (meta do dia), 182-187 (gargalos)

### `web/app-painel.js:250-260` — a coluna final é a das concluídas

```js
// A coluna ESTOQUE é a das CONCLUÍDAS (regra 2026-07-21: chegou no estoque = concluída).
// Ela abre até 15; o que passar disso vai para o arquivo, no botão "ver todas".
const PAN_ESTOQUE_CAP = 15;

function drawMapa() {
  const mapa = PAN.resumo?.mapa || {};
  $('pan-mapa').innerHTML = PAN_ETAPAS.map((e, i) => {
    const fichas = mapa[e] || [];
    const aberta = PAN_MAPA_ABERTAS.has(e);
    const fim    = e === 'estoque';
```

e `web/app-painel.js:316`:

```js
  const lista = PAN.resumo?.mapa?.estoque || [];
```

### `web/api/producao.php:8`

```php
const PROD_ETAPAS = ['corte', 'estamparia', 'costura', 'arremate', 'estoque'];
```

Usado em 8 pontos: `$porSetor` (linha 50), gargalos (93, 97, 110), `$etapaAtual` (131,
203), `$metaDia`/`$mapa` (161-162), META DO DIA (216), ordenação do mapa (246) e
`'etapas' => PROD_ETAPAS` na resposta (277).

### `web/api/producao.php:179-259` — o resumo, a coluna e as concluídas

```php
    // CONCLUÍDA = chegou no Estoque (regra nova, 2026-07-21). Ela deixa de ser
    // descartada: vira card da coluna ESTOQUE do kanban e alimenta o arquivo.
    if ($f['status'] === 'concluida') {
      $tsEstoque = $p['estoque']['ts'] ?? null;
      ...
      $concluidas[] = [ ... 'etapa' => 'estoque', ... ];
      continue;
    }
    ...
    $etapaAtual = null;
    foreach (PROD_ETAPAS as $e) if (!empty($p[$e]['done'])) $etapaAtual = $e;
    $coluna = $etapaAtual ?? 'corte';
```

e a linha 259:

```php
  // a coluna ESTOQUE do kanban É a lista de concluídas (o front corta o que mostra)
  $mapa['estoque'] = $concluidas;
```

### `web/api/producao.php:209-220` — a META DO DIA (cuidado aqui)

```php
    // META DO DIA — derivada das fichas em aberto e do prazo. Para cada setor que
    // ainda não cumpriu a meta, rateia o que falta pelos dias corridos até a entrega.
    if ($entrega !== null && $metaTotal > 0) {
      $dias = (int)floor((strtotime($entrega) - strtotime($hoje)) / 86400);
      if ($dias < 1) $dias = 1;
      foreach (PROD_ETAPAS as $e) {
        $falta = $metaTotal - (int)($acc[$f['id']][$e] ?? 0);
        if ($falta > 0) $metaDia[$e] += (int)ceil($falta / $dias);
      }
    }
```

**Armadilha**: `'finalizado'` nunca terá apontamento de quantidade (decisão do plano
200: é marco, não produção). Se ele entrar nesse `foreach`, `$falta` será **sempre**
`$metaTotal` inteiro, e a meta do dia ganha uma coluna fantasma que só cresce. O Passo
2c trata isso.

### O que o plano 199 deixou pronto

- `etapas_da_ficha($payload)`, `etapa_final($payload)`, `ficha_e_walk($payload)`,
  `status_da_ficha($payload, $processo)` em `web/inc/etapas.php`
- Em `web/api/producao.php`, o `$payload` já é decodificado no laço do resumo
  (linha 168) e o plano 199 acrescentou a leitura de `payload` também na lista `$ops`
- No JS, `etapasDaFicha(f)` / `etapaFinalDaFicha(f)` em `web/app-shared.js`

### Dois conceitos que este plano precisa manter separados

| | O que é | Valores |
|---|---|---|
| **Etapa** | chave de dado, gravada em `producao_apontamentos.etapa` e no JSON de `processo` | `corte`, `estamparia`, `costura`, `arremate`, `finalizado`, `estoque`, `envio` |
| **Coluna** | caixa visual do kanban | `corte`, `estamparia`, `costura`, `arremate`, `finalizado`, **`fim`** |

`fim` é coluna, **nunca** etapa: ela reúne as concluídas das duas marcas (quem terminou
em `estoque` e quem terminou em `envio`). Não grave `'fim'` em lugar nenhum do banco.

### Convenções

- Rótulo agregado não varia por ficha: um gráfico que soma 40 fichas não pode dizer
  "DTF" nem "Estamparia" — diz **"Estamparia / DTF"**. O rótulo por ficha só existe
  onde há uma ficha só (aba Produção, tela do QR).
- `esc()` antes de injetar em HTML — `web/app-shared.js`.
- Comentários em português citando o plano.

## Comandos que você vai precisar

| Objetivo | Comando | Esperado |
|----------|---------|----------|
| Sintaxe PHP | `php -l web/api/producao.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-painel.js` | sem saída, exit 0 |
| Teste do 199 | `bash deploy/test-etapas-da-ficha.sh` | `OK: 10/10` |
| Teste novo | `bash deploy/test-processos-colunas.sh` | `OK: N/N`, exit 0 |
| Servidor local | `php -S localhost:8100 -t web` | requer `.painel-config.php` |

## Escopo

**Em escopo**:

- `web/api/producao.php`
- `web/app-painel.js` (inclusive o grid do mapa, que é montado em JS na linha 121 —
  **não** em `painel.php`)
- `deploy/test-processos-colunas.sh` (**criar**)
- `.github/workflows/testes.yml` (registrar o teste novo)

**Fora de escopo** (NÃO toque):

- `web/app-gestao.js` — `renderProcessos`/`PROC_LABEL`/`PROC_COR` são **código morto**.
- `web/inc/etapas.php` — do plano 199; aqui só se consome.
- `web/op.php`, `web/api/op.php` — plano 200.
- `web/app-ficha.js` — planos 199 e 201. O preview da folha dentro de `painel.php`
  vem de lá e **não** muda.
- `web/painel.php` — não precisa de nenhuma edição. Ele só carrega os scripts
  (`web/painel.php:147-149`); todo o markup do mapa nasce em `app-painel.js`.
- Qualquer `UPDATE` em `fichas` ou `producao_apontamentos`. Este plano é de leitura.

## Fluxo de git

- Branch: `advisor/202-processos-6-colunas`
- Estilo de commit: `plano 202: Processos com coluna de pedido finalizado`
- **NÃO** faça push nem abra PR a menos que o operador tenha mandado.
- `plans/` é gitignored → `git add -f plans/README.md`.

## Passos

### Passo 1: separar "etapa" de "coluna" no servidor

Em `web/api/producao.php`, substitua a constante única (linha 8) por duas, com o
comentário explicando a diferença:

```php
// Plano 202: ETAPA é chave de dado (o que está gravado em producao_apontamentos.etapa
// e no JSON de `processo`); COLUNA é caixa visual do kanban. Os dois deixaram de ser
// a mesma lista quando a Walk ganhou 'finalizado' e 'envio' (plano 199) — e a lista
// única que existia aqui era usada como as DUAS coisas ao mesmo tempo.
//
// Etapas que carregam QUANTIDADE: as únicas que fazem sentido somar num gráfico de
// produção. 'finalizado' fica de fora de propósito — é marco (plano 200), não
// produção, e entraria como uma barra permanentemente zerada.
const PROD_ETAPAS_QTD = ['corte', 'estamparia', 'costura', 'arremate', 'estoque', 'envio'];

// Colunas do kanban, na ordem. 'fim' NÃO é etapa: é a caixa que reúne as concluídas
// das duas marcas (Emaús termina em 'estoque', Walk em 'envio').
const PROD_COLUNAS = ['corte', 'estamparia', 'costura', 'arremate', 'finalizado', 'fim'];
```

A constante `PROD_ETAPAS` **some**: depois do Passo 2 nenhum ponto do arquivo a usa
(cada uso vira `PROD_ETAPAS_QTD`, `PROD_COLUNAS` ou `etapas_da_ficha($payload)`).
Não a mantenha "por documentação" — constante órfã é a próxima a ser usada por engano.

**Verifique**:
`php -l web/api/producao.php` → `No syntax errors detected`
`grep -c "PROD_COLUNAS" web/api/producao.php` → `1` (por enquanto só a definição)

### Passo 2: o resumo monta 6 colunas

Todas as edições abaixo estão dentro do bloco `if (($_GET['resumo'] ?? '') === '1')`
(`web/api/producao.php:145-273`).

**2a.** Os acumuladores (linhas 161-162):

```php
  $metaDia = array_fill_keys(PROD_ETAPAS_QTD, 0);
  $mapa    = array_fill_keys(PROD_COLUNAS, []);
```

**2b.** O card da ficha em aberto (linhas 202-204) precisa traduzir **etapa → coluna**:

```php
    $etapaAtual = null;
    foreach (array_keys(etapas_da_ficha($payload)) as $e) if (!empty($p[$e]['done'])) $etapaAtual = $e;
    // Plano 202: 'estoque' e 'envio' são a MESMA coluna ('fim'). Uma ficha em aberto
    // com a etapa final marcada é caso de borda real — acontece quando alguém
    // desmarca e remarca — e sem esta tradução ela sumiria do kanban.
    $coluna = $etapaAtual ?? 'corte';
    if ($coluna === 'estoque' || $coluna === 'envio') $coluna = 'fim';
```

*(a primeira linha já veio do plano 199; confirme que está assim antes de editar)*

**2c.** A META DO DIA (linhas 213-220) itera sobre `PROD_ETAPAS_QTD`, **não** sobre
todas as etapas — e só sobre as que existem naquela ficha:

```php
      $daFicha = array_keys(etapas_da_ficha($payload));
      foreach (PROD_ETAPAS_QTD as $e) {
        // Plano 202: só etapa QUE EXISTE nesta ficha e que carrega quantidade.
        // Sem o primeiro filtro, toda ficha Emaús somaria meta para 'envio' (e vice-versa)
        // — uma coluna fantasma que nunca é cumprida e infla a meta do dia para sempre.
        if (!in_array($e, $daFicha, true)) continue;
        $falta = $metaTotal - (int)($acc[$f['id']][$e] ?? 0);
        if ($falta > 0) $metaDia[$e] += (int)ceil($falta / $dias);
      }
```

**2d.** As concluídas (linhas 182-196). O plano 199 já trocou `$tsEstoque` por `$tsFim`
com o fallback de legado. Aqui só muda a chave `'etapa'`:

```php
      $concluidas[] = [
        ...
        'etapa' => 'fim', 'meta' => $metaTotal,
        'feito' => (int)($acc[$f['id']][$fim] ?? 0),
        ...
      ];
```

*(`$fim` é a variável que o plano 199 criou com `etapa_final($payload)`; `'etapa' => 'fim'`
é a COLUNA)*

**2e.** A ordenação do mapa (linha 246) e a atribuição da coluna final (linha 259):

```php
  foreach (PROD_COLUNAS as $__e) {
    if (!empty($mapa[$__e])) usort($mapa[$__e], $ordem);
  }
```

```php
  // a coluna FINAL do kanban É a lista de concluídas (o front corta o que mostra).
  // Plano 202: chave 'fim' — antes era 'estoque', que agora é só uma das duas etapas
  // que caem aqui (a outra é 'envio', da Walk).
  $mapa['fim'] = $concluidas;
```

**2f.** A resposta JSON (linhas 275-286) passa a expor as duas listas, mantendo
`etapas` com o nome antigo para não quebrar consumidor existente:

```php
  'etapas'      => PROD_ETAPAS_QTD,   // o que faz sentido somar num gráfico
  'colunas'     => PROD_COLUNAS,      // as caixas do kanban (plano 202)
```

⚠️ `$porSetor` (linha 50) e `$gargalos` (linhas 93-112) ficam fora do bloco `resumo` e
são usados pelos gráficos. Troque `PROD_ETAPAS` por `PROD_ETAPAS_QTD` **nos dois**
(`array_fill_keys` da linha 50, `array_fill_keys` da 93, o `foreach` da 97 e o da 110).
No cálculo de gargalos, o `foreach (PROD_ETAPAS as $e)` da linha 97 percorre a esteira
de **cada ficha** — troque por `foreach (array_keys(etapas_da_ficha($payload)) as $e)`,
lendo o payload junto do `processo` na query da linha 92:

```php
$rows = db()->query("SELECT processo, payload FROM fichas WHERE processo IS NOT NULL AND processo <> '{}'")->fetchAll();
```

e decodificando o payload dentro do laço, antes de percorrer as etapas. Isso importa:
o gargalo mede o tempo **entre etapas consecutivas**, e para uma ficha Walk a sequência
correta termina em `finalizado → envio`, não em `arremate → estoque`.

**Verifique**:
`php -l web/api/producao.php` → `No syntax errors detected`
`grep -c "\$mapa\['estoque'\]" web/api/producao.php` → `0`
`grep -c "'fim'" web/api/producao.php` → **3 ou mais** (o número exato varia com os
comentários que você escrever — os comentários deste plano citam `'fim'`; use `-ge`,
nunca um número exato, ou você vai acabar apagando explicação para o contador bater)
`grep -cE "\bPROD_ETAPAS\b" web/api/producao.php` → `0` (a constante antiga sumiu;
`PROD_ETAPAS_QTD` não casa com `\b` depois de `PROD_ETAPAS` porque `_` é caractere de
palavra)

### Passo 3: o kanban desenha 6 colunas

Em `web/app-painel.js`, substitua as linhas 11-13 por:

```js
// Plano 202: COLUNA do kanban ≠ ETAPA de dado. 'fim' reúne as concluídas das duas
// marcas (Emaús termina em 'estoque', Walk em 'envio'). As etapas de QUANTIDADE
// (gráficos, meta, gargalo) são outra lista — 'finalizado' é marco, não produção.
const PAN_COLUNAS = ['corte', 'estamparia', 'costura', 'arremate', 'finalizado', 'fim'];
const PAN_ETAPAS  = ['corte', 'estamparia', 'costura', 'arremate', 'estoque', 'envio'];
// Rótulo AGREGADO: aqui somam-se fichas de marcas diferentes, então o nome não pode
// variar por ficha. "Estamparia / DTF" cobre as duas; o rótulo específico da ficha
// (DTF ou Estamparia) aparece na aba Produção e na tela do QR, onde há uma ficha só.
const PAN_LABEL = {
  corte: 'Corte', estamparia: 'Estamparia / DTF', costura: 'Costura',
  arremate: 'Arremate', finalizado: 'Pedido finalizado',
  fim: 'Estoque / Envio', estoque: 'Estoque', envio: 'Envio',
};
const PAN_COR = {
  corte: C.violet, estamparia: C.blue, costura: C.green, arremate: C.amber,
  finalizado: C.cyan, fim: C.pink, estoque: C.pink, envio: C.pink,
};
```

Depois, em cada uso, escolha a lista certa:

| Local | Hoje | Passa a ser |
|---|---|---|
| `drawMapa()` linha 256 | `PAN_ETAPAS.map((e, i) =>` | `PAN_COLUNAS.map((e, i) =>` |
| `drawMapa()` linha 259 | `const fim = e === 'estoque';` | `const fim = e === 'fim';` |
| `abrirArquivo()` linha 316 | `PAN.resumo?.mapa?.estoque` | `PAN.resumo?.mapa?.fim` |
| gráfico por setor, linhas 144-146 | `PAN_ETAPAS` | `PAN_ETAPAS` (mantém) |
| meta do dia, linhas 159-170 | `PAN_ETAPAS` | `PAN_ETAPAS` (mantém) |
| gargalos, linhas 182-187 | `PAN_ETAPAS` | `PAN_ETAPAS` (mantém) |
| linha 204 (etiqueta da OP) | `PAN_LABEL[o.etapa]` | `PAN_LABEL[o.etapa]` (mantém — `PAN_LABEL` já cobre todas as chaves) |

Renomeie também a constante `PAN_ESTOQUE_CAP` (linha 252) para `PAN_FIM_CAP` e atualize
o comentário das linhas 250-252 — ela deixou de ser "a coluna Estoque".

**O grid tem número fixo de colunas, e ele NÃO está no HTML.** O elemento é criado pelo
próprio `web/app-painel.js`, na linha 121:

```js
      <div id="pan-mapa" class="grid grid-cols-1 md:grid-cols-5 gap-3"></div>
```

Troque `md:grid-cols-5` por `md:grid-cols-6`. Sem isso, a 6ª coluna quebra para uma
segunda linha e o mapa fica torto. *(Se você procurar `pan-mapa` em `web/painel.php`
não vai achar nada — a página só carrega o script; o markup do mapa é todo montado
em JS.)*

**Verifique**:
`node --check web/app-painel.js` → sem saída
`grep -c "PAN_COLUNAS" web/app-painel.js` → pelo menos `2`
`grep -c "mapa?.estoque\|mapa\.estoque" web/app-painel.js` → `0`
`grep -c "md:grid-cols-6" web/app-painel.js` → `1`
`grep -c "md:grid-cols-5" web/app-painel.js` → `0`

### Passo 4: teste `deploy/test-processos-colunas.sh`

Modele em **`deploy/test-loja-vendas.sh`** (leia antes): tempdir, config e sqlite
sintéticos, `php -S`, `curl`, `trap` de limpeza. Este endpoint exige **sessão logada**
(`web/api/producao.php:14-20`), então copie o mecanismo de forja de sessão daquele
teste — ele já faz exatamente isso.

Semeie: 1 ficha Emaús em aberto com `arremate` marcado; 1 ficha Walk em aberto com
`finalizado` marcado; 1 ficha Walk **concluída** com `envio` marcado; 1 ficha Emaús
**concluída** com `estoque` marcado; e uma ficha Walk **legada** concluída que só tem
`estoque.done` (o caso do plano 199).

Casos, contra `api/producao.php?resumo=1`:

1. **`colunas` tem 6 itens**, na ordem, e o 5º é `finalizado`, o 6º é `fim`
2. **`etapas` NÃO contém `finalizado`** — a lista de quantidade exclui o marco
3. **A ficha Walk com `finalizado` cai na coluna `finalizado`**: `resumo.mapa.finalizado`
   contém o id dela
4. **A ficha Walk concluída no envio cai em `fim`**: `resumo.mapa.fim` contém o id
5. **A ficha Emaús concluída no estoque cai em `fim`**: mesma coluna, `resumo.mapa.fim`
   contém o id — *prova que as duas marcas dividem a última coluna*
6. **A ficha Walk LEGADA (só `estoque.done`) também cai em `fim`** e não reaparece como
   aberta — *prova que a retrocompatibilidade do plano 199 chega até o kanban*
7. **`mapa.estoque` não existe mais** como chave de coluna (ou vem vazio) — a chave é `fim`
8. **A meta do dia não tem `finalizado`**: `resumo.meta_dia.finalizado` é ausente/0
   *(este é o caso que impede a coluna fantasma que só cresce)*
9. **A meta do dia não conta etapa de outra marca**: para uma ficha Emaús com data de
   entrega futura e grade preenchida, `meta_dia.envio` não recebe nada dela
10. **A ficha Emaús em aberto continua na coluna do arremate**: `resumo.mapa.arremate`
    contém o id — *regressão: o comportamento antigo não pode ter mudado*

Convenções: `set -euo pipefail`; `ok: <descrição>` por asserção; `OK: N/N` no fim;
falha imprime `FALHOU: …` e sai 1. **Sempre imprimir alguma coisa** — o CI trata
"exit 0 mudo" como falha (`.github/workflows/testes.yml:78-82`).

**Verifique**:
`bash deploy/test-processos-colunas.sh` → `OK: 10/10`, exit 0
**Mutação obrigatória 1**: volte `$mapa['fim'] = $concluidas;` para
`$mapa['estoque'] = $concluidas;` → os casos 4, 5 e 6 têm que falhar. Desfaça.
**Mutação obrigatória 2**: no Passo 2c, remova o `if (!in_array($e, $daFicha, true)) continue;`
→ o caso 9 tem que falhar. Desfaça e confirme `OK: 10/10`.

Registre o teste em `.github/workflows/testes.yml`, junto dos outros testes shell.

### Passo 5: prova no navegador

1. `php -S localhost:8100 -t web`, login, abra **Processos**
2. O mapa mostra **6 colunas**, nesta ordem: `1. Corte` · `2. Estamparia / DTF` ·
   `3. Costura` · `4. Arremate` · `5. Pedido finalizado` · `6. Estoque / Envio`
   — e as 6 cabem sem quebrar o layout (confira também numa janela estreita)
3. Uma ficha Walk com **Pedido finalizado** marcado (marque pela aba Produção da ficha,
   ou pelo QR se o plano 200 já estiver no ar) aparece na coluna 5
4. Marcando **Envio** nessa ficha, ela **sai da coluna 5 e entra na 6**, com o rodapé
   "concluída <data> · N peças"
5. Uma ficha **Emaús** concluída continua aparecendo na coluna 6, junto das Walk
6. O botão **"ver todas"** da coluna 6 abre o arquivo de concluídas com as duas marcas
   *(este é o caminho `abrirArquivo`, que lia `mapa.estoque`)*
7. Os gráficos "Produção por setor" e "Gargalos" mostram **5 barras** de quantidade
   (Corte, Estamparia / DTF, Costura, Arremate e a do fim) — **sem** uma barra
   "Pedido finalizado" zerada
8. O card "Meta do dia" **não** lista Pedido finalizado
9. Console limpo — nenhum `ReferenceError` (a renomeação de `PAN_ESTOQUE_CAP` é
   candidata a referência órfã)

**Verifique**: os 9 itens conferem.

## Plano de teste

- **Novo**: `deploy/test-processos-colunas.sh`, 10 casos (Passo 4), cobrindo as 6
  colunas, as duas marcas dividindo a última, o legado, a meta do dia sem o marco e
  sem etapa de outra marca, e uma regressão do comportamento antigo.
- **Padrão estrutural**: `deploy/test-loja-vendas.sh` (inclusive a forja de sessão).
- **Duas mutações obrigatórias** (Passo 4).
- **Manual**: Passo 5 — o layout de 6 colunas e os gráficos só se provam no olho.
- **Regressão**: `bash deploy/test-etapas-da-ficha.sh` → `OK: 10/10`;
  `bash deploy/test-op-qr.sh` (se o plano 200 já tiver entrado) → `OK: 10/10`.

## Critérios de conclusão

- [ ] `php -l web/api/producao.php` → OK
- [ ] `node --check web/app-painel.js` → exit 0
- [ ] `grep -c "md:grid-cols-6" web/app-painel.js` → `1`
- [ ] `git diff --name-only` **não** inclui `web/painel.php`
- [ ] `bash deploy/test-processos-colunas.sh` → `OK: 10/10`, exit 0
- [ ] As duas mutações do Passo 4 derrubam o teste (verificadas e desfeitas)
- [ ] `bash deploy/test-etapas-da-ficha.sh` → `OK: 10/10`
- [ ] `grep -c "\$mapa\['estoque'\]" web/api/producao.php` → `0`
- [ ] `grep -c "mapa?.estoque\|mapa\.estoque" web/app-painel.js` → `0`
- [ ] `grep -cE "^\s*const PAN_ESTOQUE_CAP" web/app-painel.js` → `0` (a **declaração**
      antiga sumiu; o critério é ancorado no `const` para não brigar com um comentário
      que mencione o nome antigo ao explicar a renomeação)
- [ ] `grep -cE "\bPROD_ETAPAS\b" web/api/producao.php` → `0`
- [ ] `grep -c "test-processos-colunas.sh" .github/workflows/testes.yml` → `1`
- [ ] `git diff --name-only` **não** inclui `web/app-gestao.js`
- [ ] Os 9 itens do Passo 5 conferem no navegador
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- O plano 199 não estiver concluído (`web/inc/etapas.php` ausente, ou
  `grep -c "etapas_da_ficha" web/api/producao.php` → `0`).
- Os trechos de "Estado atual" não baterem com o código vivo.
- **Uma ficha que hoje aparece no kanban sumir depois da sua mudança.** Ficha
  desaparecida é o pior defeito possível nesta tela: o operador perde a peça de vista
  e nada avisa. Se acontecer, pare — é quase certo que uma etapa não está sendo
  traduzida para coluna.
- Você precisar gravar `'fim'` em `producao_apontamentos.etapa` ou no JSON de
  `processo` para algo funcionar. `'fim'` é **só** coluna visual; gravá-lo cria dado
  que nenhuma outra tela sabe ler.
- As 6 colunas não couberem no layout e a correção exigir mais que trocar
  `md:grid-cols-5` por `md:grid-cols-6` em `web/app-painel.js:121` (ex.: reestruturar
  o markup do mapa).
- Uma verificação falhar duas vezes depois de uma tentativa razoável de conserto.

## Notas de manutenção

- **A separação etapa × coluna é a lição deste plano.** `PROD_ETAPAS` era usada como as
  duas coisas, e foi por isso que a Walk quebrou o kanban. Quem for acrescentar etapa
  no futuro precisa decidir explicitamente: ela some numa barra de gráfico? ela vira
  caixa no mapa? as duas? Nenhuma?
- **O rótulo agregado "Estamparia / DTF" é deliberado.** Não tente variá-lo por ficha
  nos gráficos — a barra soma fichas das duas configurações, e um nome só é honesto.
  O rótulo específico vive onde há uma ficha só: aba Produção e tela do QR.
- **Se o operador pedir para ver quem assinou no card do kanban**: `api/producao.php`
  **não** devolve o campo `por` hoje. Ao passar a devolvê-lo, lembre que desde o plano
  200 esse nome é **texto digitado numa página pública** — tem que ser escapado com
  `esc()` na exibição.
- O que o revisor deve olhar com lupa: (1) alguma ficha sumiu do mapa? (2) a meta do
  dia mudou de valor para fichas que não têm etapa nova? (3) o gargalo passou a medir
  a esteira certa de cada marca?
- Deferido: `web/app-gestao.js` continua com a lista fixa de 5 etapas — é código morto.
  Se `'processos'` voltar a `GES_TABS_VALIDAS` em `roles.php`, aquele arquivo precisa
  do mesmo tratamento **antes** de religar, ou a aba mostrará o kanban antigo.
