# Plano 210: Etapa concluída à mão passa a contar a ficha em TODO lugar, e a aba Produção mostra "quanto tinha que fazer × quanto fez"

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 5426527..HEAD -- web/api/producao.php web/api/ficha.php web/inc/etapas.php web/app-ficha.js web/ficha.php`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1
- **Esforço**: L
- **Risco**: MED (muda o número de "feito" que o operador olha todo dia no kanban;
  errar aqui faz o painel inventar peça que não existe)
- **Depende de**: nenhum — é independente dos planos 208 e 209 e pode rodar em paralelo
- **Categoria**: bug + feature
- **Planejado em**: commit `5426527`, 2026-08-10

## Por que isso importa

Quando o encarregado marca uma etapa como pronta **na mão** (aba Produção da
Ficha Técnica), o sistema grava só "concluída" — **nenhuma peça**. Todo relatório
de produção passa a mostrar **0 feito** numa etapa que ficou pronta.

Em 2026-08-10 (commit `30bbfcd`) isso foi resolvido **em um único lugar**: a tela
do QR (`web/op.php`) passou a presumir que "etapa concluída sem nenhum tamanho
lançado = fez o que a ficha pede". Mas essa presunção mora **só no JavaScript
daquela página**. O kanban de Processos, a meta do dia e a lista da Ficha
continuam lendo direto o `producao_apontamentos` e dizendo **0**.

Resultado hoje: **as duas telas discordam sobre a mesma ficha.** O QR diz
"contando a grade da ficha como feita"; o Processos, na mesma ficha, diz
`0 de 100 peças`.

Este plano faz três coisas:

1. A presunção sai do JS de uma página e vira **regra do servidor**, usada pelo
   kanban, pelos relatórios e pela meta do dia — as telas passam a concordar.
2. A aba **Produção da Ficha** passa a mostrar **meta × feito** por etapa, que é
   o que o operador pediu ("mostre o tanto que tinha que fazer e o tanto que fez").
3. Marcar pronto deixa de ser um clique cego: abre uma caixa com `meta N · já
   feito M` e o campo já preenchido. **Confirmar sem mexer = fez o da ficha.**

## Estado atual

### Marcar etapa à mão: um clique, zero peça

`web/app-ficha.js:820-850` — `toggleEtapa()`. O comentário na linha 820 descreve o
desenho atual:

```js
// clique num nó de etapa: otimista, reversível (clicar de novo desmarca) — sem confirm().
async function toggleEtapa(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  const was = !!f.processo?.[etapa]?.done;
  const done = !was;
  const snap = JSON.parse(JSON.stringify(f.processo || {}));
  …
  try {
    const d = await srv('POST', 'api/ficha.php', { action: 'processo', id, etapa, done });
```

O botão que dispara isso é `.prod-node`, ligado em `web/app-ficha.js:785-787`:

```js
  document.querySelectorAll('.prod-node').forEach((btn) => {
    btn.addEventListener('click', () => toggleEtapa(btn.dataset.id, btn.dataset.etapa));
  });
```

O back-end (`web/api/ficha.php:197-227`, `action === 'processo'`) grava **só**
`processo[$etapa] = ['done'=>…, 'ts'=>…, 'por'=>…]` na coluna `fichas.processo`.
**Nenhuma linha em `producao_apontamentos`.**

### O card da Produção mostra etapas, nunca peças

`web/app-ficha.js:735-737` — o único "x de y" ali é de **etapas**, não de peças:

```js
      <div class="h-1 rounded-full bg-slate-700/60 overflow-hidden"><div class="h-full bg-emerald-500" style="width:${Math.round(doneCount / etapas.length * 100)}%"></div></div>
      <div class="flex items-center justify-between">
        <p class="text-[10px] text-slate-500">${doneCount}/${etapas.length} etapas</p>
```

E `web/api/ficha.php:41-76` (`action=list`, o endpoint que enche `PROD_FICHAS`)
**não devolve meta nem feito** — ele evita ler o payload de propósito, por causa
das imagens em base64:

```php
    // json_extract evita puxar o payload inteiro (pode ter imagens em base64) só p/ mostrar a data de entrega.
    $rows = db()->query("SELECT id, cliente, nome, ref, created_by, updated_at, prioridade, processo, status,
      json_extract(payload, '\$.vals.data_entrega') AS data_entrega,
      …
```

### A presunção que já existe — mas só na tela do QR

`web/op.php:245-268`:

```js
    // Decisão do operador (2026-08-10): etapa marcada como CONCLUÍDA sem NENHUM
    // tamanho lançado = fez o que a ficha pede — "concluiu o número que está lá".
    // É o caso das etapas que marcamos à mão antes do QR voltar a separar por
    // tamanho. Basta alguém lançar um tamanho de verdade e a presunção cai.
    function presumido(etapa) {
      return !!OPDATA?.etapas?.[etapa]?.done
        && !feitoTams(etapa).some((n) => n > 0)
        && metaTams().some((n) => n > 0);
    }
```

⚠️ **Leia a mensagem do commit `30bbfcd` antes de começar** (`git show 30bbfcd`).
Ela documenta um furo que você precisa NÃO reintroduzir:

> Preencher as células com o presumido era o caminho óbvio e tem um furo — numa
> ficha que já tem peça no balde sem tamanho, gravar o presumido soma em cima do
> que já existe e o total dobra.

Por isso a presunção é **de LEITURA**. Este plano mantém isso: ela nunca vira
linha gravada sozinha.

### O kanban ignora a presunção — e ainda tem um furo próprio

`web/api/producao.php:176-179` monta o acumulado:

```php
  $acc = [];
  foreach (db()->query('SELECT ficha_id, etapa, SUM(qtd) q FROM producao_apontamentos GROUP BY ficha_id, etapa')->fetchAll() as $r) {
    $acc[$r['ficha_id']][$r['etapa']] = (int)$r['q'];
  }
```

E `web/api/producao.php:255-263` monta o card da ficha **em aberto**:

```php
    $item = [
      'id' => $f['id'],
      'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
      'etapa' => $coluna, 'meta' => $metaTotal,
      'feito' => (int)($acc[$f['id']][$coluna] ?? 0),
```

🔴 **Defeito pré-existente, mesma linha**: `$coluna` não é sempre uma etapa real.
Logo acima, `web/api/producao.php:240-241`:

```php
    $coluna = $etapaAtual ?? 'corte';
    if ($coluna === 'estoque' || $coluna === 'envio') $coluna = 'fim';
```

Quando `$coluna` vira `'fim'`, `$acc[$id]['fim']` **nunca existe** — `feito` sai
`0` mesmo com peça apontada. O card da ficha **concluída** (`:257-259`) já faz
certo, usando `$fim = etapa_final($payload)`; o da ficha em aberto, não.

A meta do dia também lê o `$acc` cru (`web/api/producao.php:253`):

```php
        $falta = $metaTotal - (int)($acc[$f['id']][$e] ?? 0);
```

Sem a presunção, uma etapa marcada à mão continua gerando "meta do dia" para
sempre, por trabalho que já foi feito.

E `$metaTotal` (`web/api/producao.php:194-198`) é a soma da grade da ficha, com
fallback para o que o Corte apontou:

```php
    $metaTotal = 0;
    foreach (($payload['grade'] ?? []) as $linha) {
      foreach ((array)$linha as $v) { if ($v !== null && $v !== '' && (int)$v > 0) $metaTotal += (int)$v; }
    }
    if ($metaTotal === 0) $metaTotal = (int)($acc[$f['id']]['corte'] ?? 0);
```

### Convenção da casa a seguir

Regra de negócio da ficha que estava copiada mora em `web/inc/etapas.php` desde o
plano 199 (`status_da_ficha()`, `etapas_da_ficha()`, `etapa_final()`). O
cabeçalho dele explica a motivação:

```php
/* inc/etapas.php — Plano 199: quais etapas uma ficha tem, e com que nome.
   Antes desta data a lista era uma CONSTANTE de 5 etapas copiada em 7 arquivos, e a
   regra de "concluída" estava copiada em 3 (o comentário "REGRA TRIPLICADA" em
   api/op.php dizia isso em voz alta). […] */
```

A função nova deste plano vai **nesse arquivo**, pelo mesmo motivo.

Padrão visual de "x de y peças" a copiar — `web/app-painel.js:280-283`:

```js
: `<p class="text-[11px] text-slate-500 tabular-nums mt-0.5">${nf(o.feito)} de ${nf(o.meta)} peças</p>
   <div class="h-1 rounded-full overflow-hidden mt-1.5" …>
     <div class="h-full rounded-full" style="width:${pct}%;background:${cor}"></div>`
```

Modal a copiar em estrutura: `#modal-etapa` em `web/ficha.php:335-355`, aberto por
`openEtapaModal` (`web/app-ficha.js:936`) e salvo por `saveEtapaModal` (`:1017`).

## Comandos que você vai precisar

| Objetivo | Comando | Esperado em caso de sucesso |
|---|---|---|
| Sintaxe PHP | `php -l web/api/producao.php && php -l web/api/ficha.php && php -l web/inc/etapas.php && php -l web/ficha.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-ficha.js` | exit 0 |
| Kanban (regressão) | `bash deploy/test-processos-colunas.sh` | sem `FALHOU` |
| Etapas (regressão) | `bash deploy/test-etapas-da-ficha.sh` | sem `FALHOU` |
| QR (regressão) | `bash deploy/test-op-qr.sh` e `node deploy/test-op-por-tamanho.mjs` | sem `FALHOU` |
| Delete em cascata (regressão) | `php deploy/test-ficha-delete.php` | sem falha |
| Teste NOVO deste plano | `bash deploy/test-conta-etapa.sh` | sem `FALHOU` |

⚠️ `node --check` **não** pega `ReferenceError` — só sintaxe. O passo 7 exige
navegador.

## Escopo

**Em escopo** (os únicos arquivos que você deve modificar/criar):
- `web/inc/etapas.php`
- `web/api/producao.php`
- `web/api/ficha.php`
- `web/app-ficha.js`
- `web/ficha.php`
- `deploy/test-conta-etapa.sh` (**criar**)
- `.github/workflows/testes.yml` (só para acrescentar a chamada do teste novo)
- `plans/README.md` (linha de status)

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `web/op.php` — a tela do QR **já** tem a presunção (`presumido()`, `:251`) e ela
  funciona. Duplicar a mudança lá é retrabalho e risco. Deixe como está.
- `web/api/op.php` — o contrato do QR não muda neste plano.
- `web/app-painel.js` — a página Processos já renderiza `o.feito`/`o.meta` que
  vêm do `api/producao.php`. Corrigindo a API, a tela conserta sozinha. Se você
  achar que precisa mexer no JS dela, **STOP** — provavelmente corrigiu no lugar errado.
- `SIZE_SETS`, `GRID`, tamanhos e a placa impressa — são os planos 208/209.
- A semântica do sentinela `tamanho = -1` em `producao_apontamentos`.

## Git

- Branch: `advisor/210-conta-etapa-concluida-a-mao`
- Estilo (veja `git log --oneline -15`):
  `fix(processos): etapa concluída à mão para de aparecer como 0 feito no kanban`
- **Não** faça push nem abra PR a menos que o operador tenha pedido.
- `plans/` é gitignored mas versionado à força: `git add -f plans/README.md`.

## Passos

### Passo 1: A regra ganha um dono, em `web/inc/etapas.php`

Acrescente ao fim de `web/inc/etapas.php`:

```php
/** Plano 210: quanto CONTA numa etapa — o que foi apontado, ou a meta da ficha
    quando a etapa foi marcada como concluída e ninguém lançou peça nenhuma.

    "Concluiu sem lançar número = fez o que a ficha pede" é decisão do operador
    (2026-08-10). A regra nasceu no JS da tela do QR (web/op.php, `presumido()`,
    commit 30bbfcd) e valia só lá — o kanban de Processos, na MESMA ficha, dizia
    "0 de 100". Aqui ela passa a valer para os dois.

    ⚠️ A presunção é de LEITURA e nunca vira linha em producao_apontamentos: numa
    ficha que já tem peça gravada, gravar o presumido somaria em cima do que existe
    e o total dobraria (é o furo descrito no commit 30bbfcd). Ela cai sozinha assim
    que alguém aponta qualquer quantidade: quem contou manda no número, não a ficha. */
function conta_da_etapa(array $processo, string $etapa, int $apontado, int $metaTotal): int {
  if ($apontado !== 0) return $apontado;
  return (!empty($processo[$etapa]['done']) && $metaTotal > 0) ? $metaTotal : 0;
}
```

⚠️ `$apontado !== 0` e não `> 0`: um estorno pode deixar o acumulado negativo, e
nesse caso o número real (negativo) tem que aparecer, não ser substituído pela meta.

**Verifique**:
- `php -l web/inc/etapas.php` → `No syntax errors detected`
- ```
  php -r 'require "web/inc/etapas.php";
  echo conta_da_etapa(["corte"=>["done"=>true]], "corte", 0, 100), ",",
       conta_da_etapa(["corte"=>["done"=>true]], "corte", 30, 100), ",",
       conta_da_etapa([], "corte", 0, 100), ",",
       conta_da_etapa(["corte"=>["done"=>true]], "corte", 0, 0), PHP_EOL;'
  ```
  → exatamente `100,30,0,0`

### Passo 2: O kanban e a meta do dia passam a usar a regra

Em `web/api/producao.php`. **Não acrescente `require_once` nenhum**: as APIs fazem
só `require_once __DIR__ . '/../inc/bootstrap.php';` (`web/api/producao.php:6`), e o
bootstrap já carrega `etapas.php` em `web/inc/bootstrap.php:46`. Um `grep` por
"etapas.php" dentro de `api/producao.php` não devolve nada — isso é esperado, **não**
é sinal de que falta include.

1. **Ficha em aberto** (`:255-263`). Corrija as DUAS coisas de uma vez: a etapa
   lida no `$acc` (o defeito do `'fim'`) e a presunção.

```php
    // Plano 210: 'fim' é COLUNA do kanban, não etapa — $acc é indexado por etapa
    // real, então ler $acc[…]['fim'] devolvia sempre 0. E a etapa concluída à mão
    // (sem apontamento) passa a contar a meta da ficha, igual à tela do QR.
    $etapaReal = $etapaAtual ?? 'corte';
    $item = [
      'id' => $f['id'],
      'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
      'etapa' => $coluna, 'meta' => $metaTotal,
      'feito' => conta_da_etapa($p, $etapaReal, (int)($acc[$f['id']][$etapaReal] ?? 0), $metaTotal),
```

2. **Ficha concluída** (`:257-259` do bloco de concluídas — o que usa `$fim`):

```php
        'etapa' => 'fim', 'meta' => $metaTotal,
        'feito' => conta_da_etapa($p, $fim, (int)($acc[$f['id']][$fim] ?? 0), $metaTotal),
```

3. **Meta do dia** (`:253`): o que falta passa a descontar o presumido, senão uma
   etapa marcada à mão gera meta para sempre por trabalho já feito:

```php
        $falta = $metaTotal - conta_da_etapa($p, $e, (int)($acc[$f['id']][$e] ?? 0), $metaTotal);
```

**Verifique**:
- `php -l web/api/producao.php` → `No syntax errors detected`
- `grep -c "conta_da_etapa" web/api/producao.php` → `3`
- `bash deploy/test-processos-colunas.sh` → sem `FALHOU`
  ⚠️ Se este teste falhar, **leia a falha antes de "consertar"**: ele fixa números
  de meta/feito, e alguns vão **mudar de propósito** (é o objetivo do plano). Ajuste
  a expectativa do teste **só** onde a mudança for a pretendida, e diga no relatório
  qual número mudou e por quê.

### Passo 3: `action=list` passa a devolver meta e feito por etapa

Em `web/api/ficha.php`, dentro do bloco `action === 'list'` (`:41-76`):

1. Acrescente `json_extract(payload, '$.grade') AS grade_json` à lista de colunas
   do SELECT principal, e no **fallback PHP** (`:53-64`, o caminho para SQLite sem
   json1) preencha o mesmo campo a partir do `$payload` já decodificado. **Não
   remova o fallback** — ele existe porque o SQLite do HostGator pode não ter json1.
2. Depois do laço que normaliza `brand`/`dtf`, acrescente o acumulado e o cálculo:

```php
  // Plano 210: a lista da aba Produção passa a mostrar "quanto tinha que fazer ×
  // quanto fez" por etapa. Uma query só para todas as fichas (mesmo agregado que
  // api/producao.php:177 já faz) — não é N+1.
  $acc = [];
  foreach (db()->query('SELECT ficha_id, etapa, SUM(qtd) q FROM producao_apontamentos GROUP BY ficha_id, etapa')->fetchAll() as $r) {
    $acc[$r['ficha_id']][$r['etapa']] = (int)$r['q'];
  }
  foreach ($rows as &$r) {
    $grade = json_decode((string)($r['grade_json'] ?? ''), true);
    $meta = 0;
    foreach ((array)$grade as $linha) {
      foreach ((array)$linha as $v) { if ($v !== null && $v !== '' && (int)$v > 0) $meta += (int)$v; }
    }
    if ($meta === 0) $meta = (int)($acc[$r['id']]['corte'] ?? 0);   // produto Emaús: o Corte define a meta
    $r['meta']  = $meta;
    $r['feito'] = [];
    foreach (array_keys($r['processo']) as $e) {
      $r['feito'][$e] = conta_da_etapa($r['processo'], $e, (int)($acc[$r['id']][$e] ?? 0), $meta);
    }
    unset($r['grade_json']);
  }
  unset($r);
```

⚠️ `$r['processo']` já foi decodificado para array em `web/api/ficha.php:66`. Se
você mover este bloco para antes daquela linha, ele quebra.

⚠️ O laço acima só cobre etapas **que já estão no `processo`**. O front precisa do
`feito` de etapas ainda não marcadas também — resolva no front tratando ausência
como `0` (é o que o passo 4 faz), **não** inflando o payload com toda a esteira.

3. Nada de `require_once` aqui: `inc/etapas.php` chega pelo `bootstrap.php` (`:46`),
   e este arquivo já usa `etapas_da_ficha()` em `:206`.

**Verifique**:
- `php -l web/api/ficha.php` → `No syntax errors detected`
- `grep -c "conta_da_etapa" web/api/ficha.php` → `1`
- `php deploy/test-ficha-delete.php` → sem falha

### Passo 4: O card da Produção mostra "X de Y peças" por etapa

Em `web/app-ficha.js`, dentro de `prodCard()`:

1. No bloco de cada etapa (`:702-722`, o `etapas.map(...)` que monta `steps`),
   acrescente sob o nome da etapa uma linha com o par, no padrão de
   `app-painel.js:283`:

```js
    // Plano 210: quanto tinha que fazer × quanto fez, por etapa. `feito` vem do
    // api/ficha.php (action=list) e já embute a presunção "concluiu sem lançar =
    // fez o da ficha" — a mesma regra que a tela do QR usa.
    const feitoEt = Number(f.feito?.[k] ?? 0);
    const metaEt  = Number(f.meta ?? 0);
    const pecas = metaEt > 0
      ? `<span class="text-[9px] text-slate-500 tabular-nums leading-tight">${feitoEt} de ${metaEt}</span>`
      : '';
```

e injete `${pecas}` no `<div class="flex flex-col items-center gap-1 w-16 shrink-0">`,
logo depois do `<span>` do rótulo da etapa.

2. Na linha de rodapé do acordeão (`:736`), acrescente o total ao lado da contagem
   de etapas — hoje ela só diz `3/5 etapas`:

```js
        <p class="text-[10px] text-slate-500">${doneCount}/${etapas.length} etapas${f.meta > 0 ? ` · meta ${f.meta} peças` : ''}</p>
```

**Verifique**: `node --check web/app-ficha.js` → exit 0

### Passo 5: Marcar pronto abre a caixa com o número

Em `web/ficha.php`, ao lado de `#modal-etapa` (`:335-355`), acrescente um modal
novo com estes ids (copie a estrutura, as classes e o padrão de fechar do
`#modal-etapa` — não invente estilo):

- `#modal-concluir` (contêiner, começa com `hidden`)
- `#modal-concluir-title` — recebe `"<Etapa> — <título da ficha>"`
- `#modal-concluir-hint` — recebe `"meta N · já feito M"`
- `#modal-concluir-qtd` — `<input type="number" min="0" step="1">`
- `#modal-concluir-msg`, `#modal-concluir-cancel`, `#modal-concluir-ok`
- um texto fixo: `Deixe como está se você concluiu o que a ficha pede.`

Em `web/app-ficha.js`:

1. `toggleEtapa` deixa de agir direto **ao MARCAR**. Desmarcar continua em um
   clique (é o desfazer, e pedir número para desfazer não faz sentido):

```js
// Plano 210: MARCAR passa pela caixa de conclusão (mostra meta × feito e aceita o
// número). DESMARCAR continua em um clique — é o desfazer.
function onNodeClick(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  if (f.processo?.[etapa]?.done) return toggleEtapa(id, etapa, false);
  openConcluirModal(id, etapa);
}
```

e em `:785-787` troque o listener para `onNodeClick(...)`.

2. `toggleEtapa(id, etapa, done)` passa a receber `done` explícito em vez de
   inverter sozinho. Mantenha o resto exatamente como está: o update otimista, o
   `snap` de rollback e o `renderProdList()` nos dois caminhos.

3. `openConcluirModal(id, etapa)` preenche o título, o hint
   `meta ${meta} · já feito ${feito}` (usando `f.meta` e `f.feito?.[etapa] ?? 0`) e
   o campo **pré-preenchido com `meta`**; mostra o modal.

4. `saveConcluirModal()`:

```js
// O campo é o TOTAL que a etapa passa a ter (absoluto), igual à tela do QR
// (web/op.php: `lerQtd()` / `delta()`). Grava só a DIFERENÇA contra o que está
// apontado de verdade — nunca contra o presumido, senão uma ficha que já tem peça
// gravada dobraria o total (o furo documentado no commit 30bbfcd).
const apontado = Number(APONTADO_REAL);          // ver abaixo
const alvo     = parseInt($('modal-concluir-qtd').value, 10);
const delta    = Number.isFinite(alvo) && alvo >= 0 ? alvo - apontado : 0;

// 1) marca a etapa (sempre acontece)
await srv('POST', 'api/ficha.php', { action: 'processo', id, etapa, done: true });
// 2) grava a diferença só se houver — sem diferença, a presunção do servidor cobre
if (delta !== 0) {
  await srv('POST', 'api/ficha.php', { action: 'ajustar', id, etapa, ajustes: { '-1': delta }, obs: 'concluído na ficha' });
}
```

🔴 **`APONTADO_REAL` é o apontado de verdade, NÃO o `f.feito[etapa]`** — este
último já embute a presunção. Se você usar o presumido como base, o delta dá 0
quando devia gravar, ou grava em cima de peça existente. Resolva assim:

- **Opção A (preferida)**: no passo 3, devolva também `r['apontado'][$e]` = o
  `$acc` cru, ao lado de `feito`. O front usa `f.apontado?.[etapa] ?? 0`.
- **Opção B**: ao abrir o modal, busque `GET api/ficha.php?action=producao&id=…`
  (`web/api/ficha.php:102`), que devolve o produzido cru por etapa/tamanho.
  ⚠️ Esse endpoint é **só admin/analítico** (`:103`) — quem não for veria erro.

Escolha a **A**. Se algo impedir, **STOP e reporte** antes de cair na B.

⚠️ `action: 'ajustar'` exige papel `admin`/`analitico` (`web/api/ficha.php:281`).
Se a aba Produção for usada por papel `ficha`, **o passo 2 vai dar 403 para
eles**. Verifique quem alcança essa tela (`grep -n "'ficha'" web/inc/roles.php`) e,
se houver papel sem permissão de ajustar, **STOP e reporte** — a decisão de quem
pode lançar quantidade é do operador, não sua.

5. Depois de salvar, recarregue a lista (a mesma chamada que `loadProd()` faz em
   `:664-667`) para que `meta`/`feito` venham atualizados do servidor, e feche o modal.

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `php -l web/ficha.php` → `No syntax errors detected`
- `grep -cF 'modal-concluir' web/ficha.php` → `>= 6`

### Passo 6: Escrever `deploy/test-conta-etapa.sh`

Modele em `deploy/test-processos-colunas.sh` (mesma forja de sessão, mesmo
`php -S`, mesma `check()`). Casos, todos batendo no `api/producao.php?resumo=1`:

| # | Cenário | Esperado |
|---|---|---|
| 1 | ficha com `grade` somando 100, `processo.corte.done=true`, **zero** apontamento | card com `feito` = `100` |
| 2 | mesma ficha, com 30 apontados no corte | `feito` = `30` (o real vence a presunção) |
| 3 | ficha com `corte.done=true` e **grade vazia** | `feito` = `0` (sem meta, sem presunção) |
| 4 | ficha SEM `corte.done`, zero apontamento | `feito` = `0` |
| 5 | ficha em aberto com a etapa final marcada (`$coluna` vira `'fim'`) e 40 apontados no estoque | `feito` = `40`, não `0` — é o defeito pré-existente do `$acc[…]['fim']` |
| 6 | meta do dia desconta o presumido | ficha com entrega hoje, `corte.done`, zero apontamento → `meta_dia.corte` **não** conta o corte |

**Verifique**: `bash deploy/test-conta-etapa.sh` → sem `FALHOU`

**Prova de mutação (obrigatória — cole a saída no relatório)**: reverta
temporariamente o passo 2.1 (volte para `(int)($acc[$f['id']][$coluna] ?? 0)`),
rode o teste e confirme que os casos **1 e 5 FALHAM**. Depois desfaça. Um teste
que passa verde nos dois estados não está provando nada.

Ligue o teste no CI, em `.github/workflows/testes.yml`, no step "Testes shell …"
(linha 95), depois de `bash deploy/test-indice-geo.sh`:

```yaml
          # Plano 210: etapa concluída à mão conta a ficha no kanban e na meta do
          # dia, igual à tela do QR — e 'fim' deixa de ler uma etapa que não existe.
          bash deploy/test-conta-etapa.sh
```

⚠️ **Não** mexa no número `18` da linha 58 (conta `collector/test_*.py`).

### Passo 7: Provar no navegador

Suba o servidor local (como os testes shell fazem) e confirme **com os olhos**:

1. Numa ficha com grade somando 100 e nada apontado, na aba **Produção**: clicar no
   nó do **Corte** abre a caixa dizendo `meta 100 · já feito 0`, com `100` no campo.
2. Confirmar **sem mexer** → a etapa fica verde e o card passa a mostrar
   `100 de 100` no Corte.
3. Abrir a página **Processos** (`painel.php`) e conferir que a **mesma ficha** diz
   `100 de 100 peças`, e não `0 de 100`. **Este é o ponto central do plano.**
4. Abrir a tela do **QR** dessa ficha e conferir que ela concorda (ela já dizia).
5. Repetir o item 1 digitando `80` em vez de 100 → card mostra `80 de 100`, e o
   Processos concorda.
6. Clicar de novo num nó **já concluído** → desmarca em um clique, **sem** abrir caixa.
7. Numa ficha que já tinha peça apontada, concluir sem mexer no número → o total
   **não dobra**.

Console do navegador **limpo** nos 7 itens. Cole no relatório o que observou.

## Plano de teste

- **Novo**: `deploy/test-conta-etapa.sh`, 6 casos da tabela do passo 6, padrão
  estrutural `deploy/test-processos-colunas.sh`.
- **Regressão**: `deploy/test-processos-colunas.sh` (esperando ajuste consciente de
  expectativa), `deploy/test-etapas-da-ficha.sh`, `deploy/test-op-qr.sh`,
  `node deploy/test-op-por-tamanho.mjs`, `php deploy/test-ficha-delete.php`.
- **Prova de mutação** do passo 6.
- **Navegador**: passo 7, com atenção ao item 7 (não dobrar).

## Critérios de conclusão

Machine-checkable. TODOS têm que valer:

- [ ] `php -l` limpo em `web/inc/etapas.php`, `web/api/producao.php`, `web/api/ficha.php`, `web/ficha.php`
- [ ] `node --check web/app-ficha.js` → exit 0
- [ ] O one-liner do passo 1 imprime `100,30,0,0`
- [ ] `grep -c "conta_da_etapa" web/api/producao.php` → `3`
- [ ] `grep -c "conta_da_etapa" web/api/ficha.php` → `1`
- [ ] `grep -cF 'modal-concluir' web/ficha.php` → `>= 6`
- [ ] `bash deploy/test-conta-etapa.sh` → sem `FALHOU`
- [ ] `bash deploy/test-processos-colunas.sh`, `bash deploy/test-etapas-da-ficha.sh`, `bash deploy/test-op-qr.sh`, `node deploy/test-op-por-tamanho.mjs` → sem `FALHOU`
- [ ] `php deploy/test-ficha-delete.php` → sem falha
- [ ] `grep -cF 'deploy/test-conta-etapa.sh' .github/workflows/testes.yml` → `1`
- [ ] `grep -cF 'ne 18' .github/workflows/testes.yml` → `1` (intacto)
- [ ] A prova de mutação está no relatório, com os casos 1 e 5 falhando no código antigo
- [ ] Os **7 itens do passo 7** estão relatados, com console limpo
- [ ] `git status` não mostra arquivo fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- Os trechos de "Estado atual" não baterem com o código vivo (o repo andou desde `5426527`).
- A aba Produção for alcançável por um papel que **não** pode usar `action=ajustar`
  (`admin`/`analitico`). Quem pode lançar quantidade é decisão do operador — **não
  afrouxe a permissão por conta própria**.
- Você precisar da opção B do passo 5 (o endpoint `action=producao`, só admin) —
  reporte antes.
- Ao rodar `deploy/test-processos-colunas.sh` você não conseguir explicar, número
  por número, por que uma expectativa mudou. Mudança de número sem explicação é
  regressão disfarçada de sucesso.
- No item 7 do passo 7 o total **dobrar**. É exatamente o furo documentado no
  commit `30bbfcd` e significa que o delta foi calculado contra o presumido.
- Você concluir que precisa mexer em `web/op.php` ou `web/app-painel.js`.

## Notas de manutenção

- **A regra tem um dono agora**: `conta_da_etapa()` em `web/inc/etapas.php`.
  Sobrou **uma** implementação paralela de propósito: `presumido()` no JS de
  `web/op.php`, porque aquela tela calcula **por tamanho** e esta função trabalha
  com **total**. As duas têm que dar a mesma resposta no total — se um dia
  divergirem, é bug. Deixe um comentário cruzado nas duas apontando uma para a outra.
- **A presunção é de leitura.** Nunca a transforme em gravação automática: numa
  ficha que já tem peça, gravar o presumido dobra o total.
- **O que o revisor deve olhar com lupa**: (a) que o delta gravado no passo 5 usa o
  **apontado cru**, não o `feito` presumido; (b) que desmarcar continua em um
  clique; (c) que `action=list` não ficou N+1 (é **uma** query agregada para todas
  as fichas); (d) que o fallback sem json1 em `api/ficha.php` continua preenchendo
  a grade — é o caminho do SQLite do HostGator.
- **Adiado de propósito**: o card da Produção mostra o par por etapa em total, não
  por tamanho. Por tamanho já existe na tela do QR; trazer para cá exigiria mandar a
  grade inteira de toda ficha no `action=list`, e o operador não pediu isso.
