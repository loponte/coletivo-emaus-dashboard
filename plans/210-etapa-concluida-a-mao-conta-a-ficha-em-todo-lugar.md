# Plano 210: Etapa concluída à mão passa a contar a ficha em TODO lugar, e a aba Produção mostra "quanto tinha que fazer × quanto fez"

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 5426527..HEAD -- web/api/producao.php web/api/ficha.php web/inc/etapas.php web/app-ficha.js web/ficha.php web/op.php`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1
- **Esforço**: L
- **Risco**: MED-ALTO (muda o número de "feito" que o operador olha todo dia no
  kanban; errar aqui faz o painel inventar peça que não existe, ou dobrar o total)
- **Depende de**: nenhum — independente dos planos 208 e 209, pode rodar em paralelo
- **Categoria**: bug + feature
- **Planejado em**: commit `5426527`, 2026-08-10

## Por que isso importa

Quando o encarregado marca uma etapa como pronta **na mão** (aba Produção da Ficha
Técnica), o sistema grava só "concluída" — **nenhuma peça**. Todo relatório de
produção passa a mostrar **0 feito** numa etapa que ficou pronta.

Em 2026-08-10 (commit `30bbfcd`) isso foi resolvido **em um único lugar**: a tela do
QR (`web/op.php`) passou a presumir que "etapa concluída sem nenhum tamanho lançado
= fez o que a ficha pede". Mas essa presunção mora **só no JavaScript daquela
página**. O kanban de Processos, a meta do dia e a lista da Ficha continuam lendo
`producao_apontamentos` direto e dizendo **0**.

Resultado hoje: **as duas telas discordam sobre a mesma ficha.** O QR diz "contando
a grade da ficha como feita"; o Processos, na mesma ficha, diz `0 de 100 peças`.

Este plano faz três coisas:

1. A presunção sai do JS de uma página e vira **regra do servidor**, usada pelo
   kanban, pelos relatórios e pela meta do dia — as telas passam a concordar.
2. A aba **Produção da Ficha** passa a mostrar **meta × feito** por etapa.
3. Marcar pronto deixa de ser um clique cego: abre uma caixa com `meta N · já feito
   M` e o campo já preenchido. **Confirmar sem mexer = fez o da ficha.**

## Estado atual

### Marcar etapa à mão: um clique, zero peça

`web/app-ficha.js:820-850` — `toggleEtapa()`:

```js
// clique num nó de etapa: otimista, reversível (clicar de novo desmarca) — sem confirm().
async function toggleEtapa(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  const was = !!f.processo?.[etapa]?.done;
  const done = !was;
  const snap = JSON.parse(JSON.stringify(f.processo || {}));
  …
    const d = await srv('POST', 'api/ficha.php', { action: 'processo', id, etapa, done });
```

Ligado em `web/app-ficha.js:785-787`:

```js
  document.querySelectorAll('.prod-node').forEach((btn) => {
    btn.addEventListener('click', () => toggleEtapa(btn.dataset.id, btn.dataset.etapa));
  });
```

O back-end (`web/api/ficha.php:197-227`, `action === 'processo'`) grava **só**
`processo[$etapa] = ['done'=>…, 'ts'=>…, 'por'=>…]`. **Nenhuma linha em
`producao_apontamentos`.**

### 🔴 Quem pode lançar quantidade — DECIDIDO, não é pergunta aberta

- `web/ficha.php:1` → `require_role("ficha")`; `web/inc/roles.php:24` →
  `'ficha' => ['admin','analitico','ficha']`. Ou seja, o papel **`ficha`** alcança a
  aba Produção.
- Mas `action=ajustar` exige `admin`/`analitico` (`web/api/ficha.php:281`).
- O repo **já resolveu** essa assimetria: `web/app-ficha.js:474` —
  `const PODE_AJUSTAR = SRV && ['admin', 'analitico'].includes(window.__ROLE);`,
  usado em `:738` para esconder o botão "Ajustar quantidade".

**Decisão deste plano**: a caixa de conclusão só abre para quem tem `PODE_AJUSTAR`.
Para os demais, marcar pronto continua **exatamente como hoje** — um clique, sem
caixa. Eles seguem beneficiados pelo passo 1 e 2 (a presunção do servidor conta a
ficha por eles). **Não afrouxe a permissão de `ajustar`.**

### O card da Produção mostra etapas, nunca peças

`web/app-ficha.js:735-737` — o único "x de y" ali é de **etapas**:

```js
      <div class="h-1 rounded-full bg-slate-700/60 overflow-hidden"><div class="h-full bg-emerald-500" style="width:${Math.round(doneCount / etapas.length * 100)}%"></div></div>
      <div class="flex items-center justify-between">
        <p class="text-[10px] text-slate-500">${doneCount}/${etapas.length} etapas</p>
```

E `web/api/ficha.php:41-76` (`action=list`, que enche `PROD_FICHAS`) **não devolve
meta nem feito** — evita ler o payload de propósito, por causa das imagens em base64:

```php
    // json_extract evita puxar o payload inteiro (pode ter imagens em base64) só p/ mostrar a data de entrega.
    $rows = db()->query("SELECT id, cliente, nome, ref, created_by, updated_at, prioridade, processo, status,
      json_extract(payload, '\$.vals.data_entrega') AS data_entrega,
```

⚠️ Há **dois** caminhos: o com `json_extract` (`:46-51`) e o **fallback PHP**
(`:56-64`), para o SQLite do HostGator que pode não ter json1. Os dois têm que sair
com o mesmo formato — ver o passo 3.

### 🔴 A presunção do QR e a regra deste plano precisam bater EXATAMENTE

`web/op.php:255-268`:

```js
    function presumido(etapa) {
      return !!OPDATA?.etapas?.[etapa]?.done
        && !feitoTams(etapa).some((n) => n > 0)
        && metaTams().some((n) => n > 0);
    }
    function tamsConta(etapa) { return presumido(etapa) ? metaTams() : feitoTams(etapa); }
    function contaSetor(etapa) { return tamsConta(etapa).reduce((a, b) => a + b, 0) + residuo(etapa); }
```

E `web/op.php:231-241` — **`feitoTams()` só soma os índices `>= 0`**:

```js
    function feitoTams(etapa) {
      const linhas = OPDATA?.produzido?.[etapa] || {};
      const out = TAMANHOS.map(() => 0);
      Object.keys(linhas).forEach((l) => {
        Object.keys(linhas[l] || {}).forEach((c) => {
          const i = Number(c);
          if (i >= 0 && i < out.length) out[i] += Number(linhas[l][c] ?? 0);
        });
      });
      return out;
    }
```

**Isso é decisivo.** O balde `-1` (o "total sem tamanho" gravado entre 21/07 e
10/08) **não** derruba a presunção no QR. Cenário real, que é exatamente a
população que este plano existe para consertar:

> meta 100 · `corte.done` · **50 peças gravadas em `tamanho = -1`**
> - QR: `presumido` = true → conta **100**
> - uma regra ingênua baseada em `SUM(qtd)` daria `50` → **as telas continuariam discordando**

Por isso a função do passo 1 recebe **dois** números: o apontado **por tamanho**
(`tamanho >= 0`) e o **total** (tudo, inclusive `-1`).

### O kanban ignora a presunção — e tem um furo próprio

`web/api/producao.php:176-179`:

```php
  $acc = [];
  foreach (db()->query('SELECT ficha_id, etapa, SUM(qtd) q FROM producao_apontamentos GROUP BY ficha_id, etapa')->fetchAll() as $r) {
    $acc[$r['ficha_id']][$r['etapa']] = (int)$r['q'];
  }
```

Os três pontos de consumo:

| linha | contexto | código |
|---|---|---|
| `:215-216` | ficha **concluída** | `'etapa' => 'fim', 'meta' => $metaTotal,` / `'feito' => (int)($acc[$f['id']][$fim] ?? 0),` |
| `:260-261` | ficha **em aberto** | `'etapa' => $coluna, 'meta' => $metaTotal,` / `'feito' => (int)($acc[$f['id']][$coluna] ?? 0),` |
| `:252` | meta do dia | `$falta = $metaTotal - (int)($acc[$f['id']][$e] ?? 0);` |

🔴 **Defeito pré-existente em `:261`**: `$coluna` não é sempre etapa real.
`web/api/producao.php:233-234`:

```php
    $coluna = $etapaAtual ?? 'corte';
    if ($coluna === 'estoque' || $coluna === 'envio') $coluna = 'fim';
```

Quando vira `'fim'`, `$acc[$id]['fim']` **nunca existe** → `feito` sai `0` mesmo com
peça apontada. O card da concluída (`:216`) já faz certo usando `$fim = etapa_final($payload)`.

E `$metaTotal` (`:194-198`) é a soma da grade, com fallback para o que o Corte apontou.

### Convenção da casa

Regra de negócio da ficha que estava copiada mora em `web/inc/etapas.php` desde o
plano 199 (`status_da_ficha()`, `etapas_da_ficha()`, `etapa_final()`). A função nova
vai **nesse arquivo**, pelo mesmo motivo. `etapas_da_ficha($payload)` lê só
`$payload['brand']` e `$payload['checks']['dtf']`.

Padrão visual de "x de y peças" a copiar — `web/app-painel.js:280-283`:

```js
: `<p class="text-[11px] text-slate-500 tabular-nums mt-0.5">${nf(o.feito)} de ${nf(o.meta)} peças</p>`
```

Modal a copiar em estrutura: `#modal-etapa` em `web/ficha.php:335-357`. Os listeners
dos modais existentes são registrados em bloco em `web/app-ficha.js:1098-1106` — os
do modal novo vão **junto deles**, senão `node --check` passa com o modal desligado.
O padrão de estado é `let ETAPA_EDIT = null;` (perto de `:930`) e `let AJUSTE = null;`
(perto de `:954`).

## Comandos que você vai precisar

**Rode tudo a partir da raiz do worktree.**

| Objetivo | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/producao.php && php -l web/api/ficha.php && php -l web/inc/etapas.php && php -l web/ficha.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-ficha.js` | exit 0 |
| Kanban (regressão) | `bash deploy/test-processos-colunas.sh` | sem `FALHOU` |
| Etapas (regressão) | `bash deploy/test-etapas-da-ficha.sh` | sem `FALHOU` |
| QR (regressão) | `bash deploy/test-op-qr.sh` | sem `FALHOU` |
| Delete em cascata (regressão) | `php deploy/test-ficha-delete.php` | sem falha |
| Teste NOVO | `bash deploy/test-conta-etapa.sh` | sem `FALHOU` |

⚠️ `node --check` só valida sintaxe, não `ReferenceError` nem listener esquecido. O
passo 8 exige navegador.

## Escopo

**Em escopo**:
- `web/inc/etapas.php`
- `web/api/producao.php`
- `web/api/ficha.php`
- `web/app-ficha.js`
- `web/ficha.php`
- `web/op.php` — **exclusivamente** para acrescentar UM comentário de referência
  cruzada acima de `presumido()` (`:255`). **Nenhuma linha de lógica.**
- `deploy/test-conta-etapa.sh` (**criar**)
- `.github/workflows/testes.yml` (acrescentar a chamada do teste novo)
- `plans/README.md` (linha de status)

**Fora de escopo**:
- A **lógica** de `web/op.php` — `presumido()`, `feitoTams()`, `contaSetor()`
  funcionam e são a referência que este plano copia. Só o comentário.
- `web/api/op.php` — o contrato do QR não muda.
- `web/app-painel.js` — a página Processos já renderiza `o.feito`/`o.meta` vindos de
  `api/producao.php`. Corrigindo a API, a tela conserta sozinha. Se achar que precisa
  mexer nela, **STOP** — provavelmente corrigiu no lugar errado.
- `SIZE_SETS`, `GRID`, tamanhos e a placa impressa — planos 208/209.
- A permissão de `action=ajustar` (ver a decisão acima).

## Git

- Branch: `advisor/210-conta-etapa-concluida-a-mao`, a partir do `main`.
  ⚠️ Se você recebeu este repositório dentro de um worktree de planejamento
  (`.claude/worktrees/…`), **não trabalhe nele**.
- Estilo: `fix(processos): etapa concluída à mão para de aparecer como 0 feito no kanban`
- **Não** faça push nem abra PR a menos que o operador tenha pedido.
- `plans/` é gitignored mas versionado à força: `git add -f plans/README.md`.

## Passos

### Passo 1: A regra ganha um dono, em `web/inc/etapas.php`

Acrescente ao fim de `web/inc/etapas.php`:

```php
/** Plano 210: quanto CONTA numa etapa — o que foi apontado, ou a meta da ficha
    quando a etapa foi marcada como concluída e ninguém lançou peça por tamanho.

    "Concluiu sem lançar número = fez o que a ficha pede" é decisão do operador
    (2026-08-10). A regra nasceu no JS da tela do QR (web/op.php, `presumido()`,
    commit 30bbfcd) e valia só lá — o kanban de Processos, na MESMA ficha, dizia
    "0 de 100". Aqui ela passa a valer para os dois, e a conta é a MESMA:

      $porTamanho    = SUM(qtd) onde tamanho >= 0   (o que o QR chama de feitoTams)
      $totalApontado = SUM(qtd) de tudo, inclusive o balde -1

    ⚠️ A separação importa: o balde -1 ("total sem tamanho", gravado entre 21/07 e
    10/08) NÃO derruba a presunção no QR, porque feitoTams() ignora índice negativo
    (web/op.php:231-241). Uma regra baseada só em SUM(qtd) daria outro número e as
    telas continuariam discordando — que é o defeito que este plano existe para
    fechar. O resíduo (peça no balde -1 acima da meta) continua somando: nada se perde.

    ⚠️ A presunção é de LEITURA e nunca vira linha em producao_apontamentos: numa
    ficha que já tem peça gravada, gravar o presumido somaria em cima e o total
    dobraria (o furo descrito no commit 30bbfcd). Ela cai sozinha assim que alguém
    aponta um tamanho: quem contou manda no número, não a ficha. */
function conta_da_etapa(array $processo, string $etapa, int $porTamanho, int $totalApontado, int $metaTotal): int {
  $presumido = $porTamanho === 0 && !empty($processo[$etapa]['done']) && $metaTotal > 0;
  $base      = $presumido ? $metaTotal : $porTamanho;
  $residuo   = max(0, $totalApontado - $base);
  return $base + $residuo;
}
```

**Verifique**: `php -l web/inc/etapas.php` → limpo, e a tabela-verdade abaixo. Rode:

```
php -r 'require "web/inc/etapas.php";
$D=["corte"=>["done"=>true]];
echo conta_da_etapa($D,"corte",0,0,100), ",",     // concluída, nada lançado      -> 100
     conta_da_etapa($D,"corte",30,30,100), ",",   // 30 por tamanho               -> 30
     conta_da_etapa($D,"corte",0,50,100), ",",    // 50 no balde -1 (o caso do QR) -> 100
     conta_da_etapa($D,"corte",0,150,100), ",",   // 150 no balde -1              -> 150
     conta_da_etapa([],"corte",0,0,100), ",",     // não concluída                -> 0
     conta_da_etapa($D,"corte",0,0,0), PHP_EOL;'  // sem meta                     -> 0
```
→ exatamente `100,30,100,150,0,0`

⚠️ O 3º valor (`100`, não `50`) é o que faz esta função concordar com o QR. Se der
`50`, você usou `SUM(qtd)` no lugar do por-tamanho.

### Passo 2: O kanban e a meta do dia passam a usar a regra

Em `web/api/producao.php`. **Não acrescente `require_once`**: as APIs fazem só
`require_once __DIR__ . '/../inc/bootstrap.php';` (`:6`), e o bootstrap já carrega
`etapas.php` (`web/inc/bootstrap.php:46`). Um `grep` por "etapas.php" dentro de
`api/producao.php` não devolve nada — **isso é esperado**, não é include faltando.

1. `$acc` (`:176-179`) passa a trazer os **dois** números:

```php
  // Plano 210: por tamanho (>=0) e total separados — o balde -1 não pode derrubar a
  // presunção, senão esta regra discorda do presumido() da tela do QR.
  $acc = [];
  foreach (db()->query('SELECT ficha_id, etapa,
                          COALESCE(SUM(CASE WHEN tamanho >= 0 THEN qtd ELSE 0 END), 0) AS por_tam,
                          COALESCE(SUM(qtd), 0) AS total
                        FROM producao_apontamentos GROUP BY ficha_id, etapa')->fetchAll() as $r) {
    $acc[$r['ficha_id']][$r['etapa']] = ['por_tam' => (int)$r['por_tam'], 'total' => (int)$r['total']];
  }
```

⚠️ Isso muda a FORMA de `$acc`. Procure **todo** uso dele antes de seguir:
`grep -nF '$acc[' web/api/producao.php`. Cada leitura vira `['por_tam']`/`['total']`.
Uma esquecida devolve `Array` onde se espera `int` e o número na tela fica errado
**sem erro**. Deixe um helper local para não repetir:

```php
  $ap = function (string $id, string $e) use ($acc): array {
    return $acc[$id][$e] ?? ['por_tam' => 0, 'total' => 0];
  };
```

2. **Ficha concluída** (`:215-216`):

```php
        'etapa' => 'fim', 'meta' => $metaTotal,
        'feito' => conta_da_etapa($p, $fim, $ap($f['id'], $fim)['por_tam'], $ap($f['id'], $fim)['total'], $metaTotal),
```

⚠️ **Ficha Walk LEGADA**: `etapa_final()` devolve `'envio'`, mas a Walk concluída
antes do plano 199 só tem `estoque.done` (o LEGADO documentado em
`web/inc/etapas.php:50-54`; é a fixture `WALK-LEGADO` do teste existente). Nesse
caso `conta_da_etapa($p, 'envio', …)` não presume e devolve o apontado — que pode
ser 0. **Isso é aceito**: ficha antiga, já concluída, sem lançamento. Não invente
tolerância; só não se assuste ao ver.

3. **Ficha em aberto** (`:260-261`). Corrija as DUAS coisas: a etapa lida no `$acc`
   (o defeito do `'fim'`) e a presunção:

```php
    // Plano 210: 'fim' é COLUNA do kanban, não etapa — $acc é indexado por etapa
    // real, então ler $acc[…]['fim'] devolvia sempre 0. E a etapa concluída à mão
    // (sem apontamento por tamanho) passa a contar a meta, igual à tela do QR.
    $etapaReal = $etapaAtual ?? 'corte';
    …
      'etapa' => $coluna, 'meta' => $metaTotal,
      'feito' => conta_da_etapa($p, $etapaReal, $ap($f['id'], $etapaReal)['por_tam'], $ap($f['id'], $etapaReal)['total'], $metaTotal),
```

4. **Meta do dia** (`:252`) — o que falta desconta o presumido, senão uma etapa
   marcada à mão gera meta para sempre por trabalho já feito:

```php
        $falta = $metaTotal - conta_da_etapa($p, $e, $ap($f['id'], $e)['por_tam'], $ap($f['id'], $e)['total'], $metaTotal);
```

**Verifique**:
- `php -l web/api/producao.php` → limpo
- `grep -c "conta_da_etapa" web/api/producao.php` → `3`
- `grep -nF '$acc[' web/api/producao.php` → só as linhas que você reescreveu (nenhuma
  leitura crua sobrou)
- `bash deploy/test-processos-colunas.sh` → sem `FALHOU`

⚠️ **`deploy/test-processos-colunas.sh` NÃO asserta `feito` em nenhum dos seus 10
checks** (confirmado: `grep -rn "feito" deploy/*.sh` não devolve nada). Ele valida as
6 colunas, `meta_dia` e o legado do plano 199. Portanto: **se ele quebrar, é
regressão de verdade — STOP.** Não "ajuste a expectativa" para o número bater.

### Passo 3: `action=list` devolve meta, feito e apontado por etapa

Em `web/api/ficha.php`, no bloco `action === 'list'` (`:41-76`):

1. Acrescente `json_extract(payload, '\$.grade') AS grade_json` à lista de colunas do
   SELECT principal (`:46-51`) — **com a barra invertida antes do `$`**, como as
   linhas vizinhas fazem.

2. No **fallback PHP** (`:56-64`), preencha o mesmo campo **como STRING JSON**:

```php
      $r['grade_json'] = json_encode($payload['grade'] ?? [], JSON_UNESCAPED_UNICODE);
```

⚠️ **Tem que ser `json_encode`, não o array cru.** O caminho json1 devolve texto; se
o fallback devolver array, o `json_decode((string)$array)` do item 3 dispara
`Array to string conversion` e vira `null` → `$meta = 0` → cai no fallback do corte →
**meta errada em produção, sem erro nenhum**, só no SQLite sem json1 (o do HostGator).

3. Depois do laço que normaliza `brand`/`dtf` (e **depois** de `:66`, onde
   `$r['processo']` vira array), acrescente:

```php
  // Plano 210: a lista da aba Produção passa a mostrar "quanto tinha que fazer ×
  // quanto fez" por etapa. Uma query só para todas as fichas (mesmo agregado que
  // api/producao.php já faz) — não é N+1.
  $acc = [];
  foreach (db()->query('SELECT ficha_id, etapa,
                          COALESCE(SUM(CASE WHEN tamanho >= 0 THEN qtd ELSE 0 END), 0) AS por_tam,
                          COALESCE(SUM(qtd), 0) AS total
                        FROM producao_apontamentos GROUP BY ficha_id, etapa')->fetchAll() as $a) {
    $acc[$a['ficha_id']][$a['etapa']] = ['por_tam' => (int)$a['por_tam'], 'total' => (int)$a['total']];
  }
  foreach ($rows as &$r) {
    $grade = json_decode((string)($r['grade_json'] ?? ''), true);
    $meta = 0;
    foreach ((array)$grade as $linha) {
      foreach ((array)$linha as $v) { if ($v !== null && $v !== '' && (int)$v > 0) $meta += (int)$v; }
    }
    // produto Emaús sem grade: o Corte define a meta (mesma regra de api/op.php)
    if ($meta === 0) $meta = (int)($acc[$r['id']]['corte']['total'] ?? 0);
    $r['meta'] = $meta;

    // ⚠️ As etapas vêm de etapas_da_ficha(), NÃO de array_keys($r['processo']).
    // O QR grava quantidade sem marcar `done` (api/op.php action=apontar não toca em
    // `processo`), então uma etapa com 30 peças apontadas e ainda não confirmada NÃO
    // tem chave em `processo` — e é justamente a etapa que a caixa de conclusão abre.
    // Iterar sobre `processo` devolveria apontado=0 e o delta somaria em cima: o
    // total DOBRA. Este é o furo do commit 30bbfcd, por outro caminho.
    $paraEtapas = ['brand' => $r['brand'], 'checks' => ['dtf' => $r['dtf']]];
    $r['feito'] = []; $r['apontado'] = [];
    foreach (array_keys(etapas_da_ficha($paraEtapas)) as $e) {
      $n = $acc[$r['id']][$e] ?? ['por_tam' => 0, 'total' => 0];
      $r['feito'][$e]    = conta_da_etapa($r['processo'], $e, $n['por_tam'], $n['total'], $meta);
      $r['apontado'][$e] = $n['total'];    // CRU — é a base do delta na caixa de conclusão
    }
    unset($r['grade_json']);
  }
  unset($r);
```

4. Nada de `require_once`: `inc/etapas.php` chega pelo `bootstrap.php` (`:46`), e este
   arquivo já usa `etapas_da_ficha()` em `:206`.

**Verifique**:
- `php -l web/api/ficha.php` → limpo
- `grep -c "conta_da_etapa" web/api/ficha.php` → `1`
- `grep -cF "json_encode(\$payload['grade']" web/api/ficha.php` → `1`
- `php deploy/test-ficha-delete.php` → sem falha

### Passo 4: O card da Produção mostra "X de Y peças" por etapa

Em `web/app-ficha.js`, dentro de `prodCard()`:

1. No bloco de cada etapa (`:702-722`, o `etapas.map(...)` que monta `steps`):

```js
    // Plano 210: quanto tinha que fazer × quanto fez, por etapa. `feito` vem do
    // api/ficha.php (action=list) e já embute a presunção "concluiu sem lançar =
    // fez o da ficha" — a mesma regra que a tela do QR usa.
    const metaEt  = Number(f.meta ?? 0);
    const feitoEt = Number(f.feito?.[k] ?? 0);
    const pecas = metaEt > 0
      ? `<span class="text-[9px] text-slate-500 tabular-nums leading-tight">${feitoEt} de ${metaEt}</span>`
      : '';
```

e injete `${pecas}` no `<div class="flex flex-col items-center gap-1 w-16 shrink-0">`,
logo depois do `<span>` do rótulo da etapa.

2. No rodapé do acordeão (`:737`):

```js
        <p class="text-[10px] text-slate-500">${doneCount}/${etapas.length} etapas${f.meta > 0 ? ` · meta ${f.meta} peças` : ''}</p>
```

**Verifique**: `node --check web/app-ficha.js` → exit 0

### Passo 5: O modal de conclusão em `web/ficha.php`

Ao lado de `#modal-etapa` (`:335-357`), acrescente um modal novo **copiando a
estrutura, as classes e o padrão de fechar** desse (não invente estilo), com os ids:

`#modal-concluir`, `#modal-concluir-bg`, `#modal-concluir-title`,
`#modal-concluir-hint`, `#modal-concluir-qtd` (`<input type="number" min="0" step="1">`),
`#modal-concluir-msg`, `#modal-concluir-cancel`, `#modal-concluir-close`,
`#modal-concluir-ok`.

Inclua o texto fixo: `Deixe como está se você concluiu o que a ficha pede.`

**Verifique**:
- `php -l web/ficha.php` → limpo
- `grep -cF 'modal-concluir' web/ficha.php` → `>= 7`

### Passo 6: O comportamento de marcar pronto

Em `web/app-ficha.js`:

1. Estado, no padrão do arquivo (perto de `ETAPA_EDIT`/`AJUSTE`):

```js
let CONCLUIR = null;   // { id, etapa, apontado, meta }
```

2. `toggleEtapa(id, etapa, done)` passa a receber `done` **explícito** em vez de
   inverter sozinho. Mantenha o update otimista, o `snap` de rollback e os
   `renderProdList()` exatamente como estão.

3. O listener de `.prod-node` (`:785-787`) passa a chamar:

```js
// Plano 210: MARCAR passa pela caixa (mostra meta × feito e aceita o número).
// DESMARCAR continua em um clique — é o desfazer.
// Quem não pode lançar quantidade (PODE_AJUSTAR, :474) segue no clique único de
// sempre: a presunção do servidor conta a ficha por ele.
function onNodeClick(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  if (f.processo?.[etapa]?.done) return toggleEtapa(id, etapa, false);
  if (!PODE_AJUSTAR)             return toggleEtapa(id, etapa, true);
  openConcluirModal(id, etapa);
}
```

4. `openConcluirModal(id, etapa)`:
   - guarda `CONCLUIR = { id, etapa, apontado: Number(f.apontado?.[etapa] ?? 0), meta: Number(f.meta ?? 0) }`
   - título: `"<Rótulo da etapa> — <título da ficha>"`
   - `#modal-concluir-hint`: `meta ${CONCLUIR.meta} · já feito ${Number(f.feito?.[etapa] ?? 0)}`
   - `#modal-concluir-qtd`: **valor inicial = `CONCLUIR.meta`**
   - se `CONCLUIR.meta === 0`, esconda o campo e a caixa vira só uma confirmação
     (sem meta não há o que presumir nem o que pré-preencher)

5. `saveConcluirModal()`:

```js
// O campo é o TOTAL que a etapa passa a ter (absoluto), igual à tela do QR
// (web/op.php lerQtd()/delta()). Grava só a DIFERENÇA contra o APONTADO CRU —
// nunca contra o `feito`, que já embute a presunção: usar o presumido como base
// somaria em cima do que existe e o total dobraria (furo do commit 30bbfcd).
const { id, etapa, apontado, meta } = CONCLUIR;
const alvo  = parseInt($('modal-concluir-qtd').value, 10);
const delta = (meta > 0 && Number.isFinite(alvo) && alvo >= 0) ? alvo - apontado : 0;

// ⚠️ Reduzir não é suportado por esta caixa: o delta iria para o balde -1, e o piso 0
// por tamanho de api/ficha.php:314-316 clampa — a tela mostraria um número e o banco
// outro. Para baixar, use "Ajustar quantidade" (#modal-ajuste), que edita por tamanho.
if (delta < 0) {
  msg('Para reduzir, use "Ajustar quantidade" — esta caixa só soma.');
  return;
}

// 1) marca a etapa, reusando o caminho otimista com rollback
await toggleEtapa(id, etapa, true);

// 2) grava a diferença só se houver. Sem diferença, a presunção do servidor cobre.
if (delta !== 0) {
  const d = await srv('POST', 'api/ficha.php',
    { action: 'ajustar', id, etapa, ajustes: { '-1': delta }, obs: 'concluído na ficha' });
  // ⚠️ Falhar aqui em silêncio é PIOR que o estado de hoje: a etapa fica marcada, o
  // número não entra, e a presunção passa a reportar a META mesmo que o operador
  // tenha digitado outro valor. O sistema mentiria com confiança.
  if (!d || d.ok === false) {
    setStatus('Etapa marcada, mas a quantidade NÃO foi gravada' + (d && d.message ? ': ' + d.message : '.'));
  }
}
await loadProd();       // recarrega meta/feito/apontado do servidor
closeConcluirModal();
```

6. Registre os listeners de `#modal-concluir-*` **no bloco de `:1098-1106`**, junto
   dos de `#modal-etapa`/`#modal-ajuste`. Sem isso o modal fica inerte e
   `node --check` passa.

7. ⚠️ **Desmarcar deixa o card com o `feito` velho** (a presunção some no servidor,
   mas `f.feito[etapa]` no front continua com a meta até o próximo `loadProd()`).
   Faça `toggleEtapa` chamar `loadProd()` ao final do caminho de sucesso, ou
   documente que o card só atualiza no próximo carregamento. **Escolha uma e diga
   qual no relatório.**

**Verifique**:
- `node --check web/app-ficha.js` → exit 0
- `grep -cF 'modal-concluir-ok' web/app-ficha.js` → `>= 1` (o listener foi registrado)
- `grep -cF 'f.apontado' web/app-ficha.js` → `>= 1` (o delta usa o cru)

### Passo 7: Comentário de referência cruzada em `web/op.php`

Acima de `function presumido(etapa)` (`web/op.php:255`), acrescente **só um
comentário** (nenhuma linha de lógica):

```js
    // ⚠️ Gêmea de conta_da_etapa() em web/inc/etapas.php (plano 210). Esta trabalha
    // POR TAMANHO; aquela, com totais. As duas têm que dar o mesmo número no total —
    // se divergirem, é bug. Mudou aqui, confira lá.
```

**Verifique**: `php -l web/op.php` → limpo, e
`git diff --stat web/op.php` → **1 arquivo, só linhas de comentário**

### Passo 8: Escrever `deploy/test-conta-etapa.sh`

Modele em `deploy/test-processos-colunas.sh` (mesma forja de sessão, mesmo `php -S`,
mesma `check()`). Para os casos que batem em `api/ficha.php` você precisa de sessão
**com csrf**: o padrão em bash está em `deploy/test-metas-config.sh:68-72`, e o corpo
de um POST em `api/ficha.php` em `deploy/test-ficha-delete.php:114`.

**Casos em `api/producao.php?resumo=1`:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | grade soma 100, `corte.done`, **zero** apontamento | `feito` = `100` |
| 2 | idem, com 30 apontados no corte **por tamanho** | `feito` = `30` |
| 3 | `corte.done` e **grade vazia** | `feito` = `0` |
| 4 | **sem** `corte.done`, zero apontamento | `feito` = `0` |
| 5 | ficha em aberto com a etapa final marcada e 40 apontados no estoque | `feito` = `40`, não `0` |
| 6 | meta do dia desconta o presumido | entrega hoje, `corte.done`, zero apontamento → `meta_dia.corte` não conta o corte |
| 7 | **balde `-1`**: meta 100, `corte.done`, 50 em `tamanho=-1` | `feito` = **`100`** (não 50) — é a concordância com o QR |
| 8 | **resíduo acima da meta**: meta 100, `corte.done`, 150 em `tamanho=-1` | `feito` = `150` |

⚠️ **Fixture do caso 5**: uma ficha com a etapa final marcada normalmente tem
`status='concluida'` (`status_da_ficha()`, `web/inc/etapas.php:55-60`) e cai no OUTRO
ramo (`web/api/producao.php:203`). Para exercitar o defeito do `$acc[…]['fim']`, o
`INSERT` tem que ser **direto em SQL, com `status='aberta'` E `processo.estoque.done=true`**
— par que a API nunca produz. É o caso de borda descrito em `web/api/producao.php:230-232`.
Se você criar a ficha pela API, o caso 5 cai nas concluídas e a prova de mutação não fecha.

**Casos em `api/ficha.php?action=list`** (senão os passos 3 e 4 ficam sem prova
nenhuma de comportamento):

| # | Cenário | Esperado |
|---|---|---|
| 9 | ficha com grade somando 100 | `.fichas[].meta` = `100` |
| 10 | `corte.done`, zero apontamento | `.fichas[].feito.corte` = `100` **e** `.fichas[].apontado.corte` = `0` |
| 11 | 30 apontados no corte **sem** `corte.done` (o QR aponta sem confirmar) | `feito.corte` = `30` e a chave **existe** — prova que as etapas vêm de `etapas_da_ficha()`, não de `processo` |

**Verifique**: `bash deploy/test-conta-etapa.sh` → sem `FALHOU`

**Prova de mutação (obrigatória — cole a saída)**:

| reverta temporariamente | tem que falhar |
|---|---|
| passo 2.3 → volte `(int)($acc[$f['id']][$coluna] ?? 0)` | casos 1 e 5 |
| passo 1 → troque `$porTamanho` por `$totalApontado` na condição de `$presumido` | caso 7 |
| passo 3.3 → itere sobre `array_keys($r['processo'])` | caso 11 |

Ligue o teste no CI, em `.github/workflows/testes.yml`, no step "Testes shell …"
(linha 95), depois de `bash deploy/test-indice-geo.sh` (`:116`):

```yaml
          # Plano 210: etapa concluída à mão conta a ficha no kanban e na meta do
          # dia, igual à tela do QR — e 'fim' deixa de ler uma etapa que não existe.
          bash deploy/test-conta-etapa.sh
```

⚠️ **Não** mexa no número `18` da linha 58 (conta `collector/test_*.py`).

### Passo 9: Provar no navegador

Suba o servidor local e confirme **com os olhos**:

1. Ficha com grade somando 100 e nada apontado, aba **Produção**: clicar no nó do
   **Corte** abre a caixa com `meta 100 · já feito 0` e `100` no campo.
2. Confirmar **sem mexer** → etapa verde e o card mostra `100 de 100` no Corte.
3. Abrir **Processos** (`painel.php`): a **mesma ficha** diz `100 de 100 peças`, não
   `0 de 100`. **Este é o ponto central do plano.**
4. Abrir a tela do **QR** dessa ficha → concorda com as outras duas.
5. Repetir o item 1 digitando `80` → card mostra `80 de 100`, e o Processos concorda.
6. Clicar num nó **já concluído** → desmarca em um clique, **sem** abrir caixa.
7. Ficha que já tinha peça apontada: concluir sem mexer no número → o total **não dobra**.
8. Logar com um usuário de papel **`ficha`** (sem `PODE_AJUSTAR`) → marcar pronto
   continua em um clique, **sem** caixa, e nada quebra.

Console limpo nos 8 itens. Cole no relatório o que observou.

## Plano de teste

- **Novo**: `deploy/test-conta-etapa.sh`, 11 casos (6 no kanban, 2 no balde `-1`,
  3 no `action=list`).
- **Prova de mutação**: as 3 reversões do passo 8.
- **Regressão**: `deploy/test-processos-colunas.sh` (⚠️ ele **não** asserta `feito`;
  quebrou = regressão real), `deploy/test-etapas-da-ficha.sh`, `deploy/test-op-qr.sh`,
  `php deploy/test-ficha-delete.php`.
- **Navegador**: passo 9, com atenção ao item 7 (não dobrar) e ao 8 (papel `ficha`).

**Não coberto por teste, assumido por escrito**: o caminho de fallback sem json1 em
`api/ficha.php:56-64` (o SQLite do HostGator). Forçar o `catch` num teste exigiria um
SQLite compilado sem json1. Por isso o passo 3.2 é explícito sobre `json_encode` — é
a única defesa, e o revisor tem que olhar essa linha.

## Critérios de conclusão

Comandos (1-10) + entregáveis do relatório (11-13):

- [ ] `php -l` limpo em `web/inc/etapas.php`, `web/api/producao.php`, `web/api/ficha.php`, `web/ficha.php`, `web/op.php`
- [ ] `node --check web/app-ficha.js` → exit 0
- [ ] O one-liner do passo 1 imprime `100,30,100,150,0,0`
- [ ] `grep -c "conta_da_etapa" web/api/producao.php` → `3`
- [ ] `grep -c "conta_da_etapa" web/api/ficha.php` → `1`
- [ ] `grep -cF "json_encode(\$payload['grade']" web/api/ficha.php` → `1`
- [ ] `grep -cF 'modal-concluir' web/ficha.php` → `>= 7` e `grep -cF 'modal-concluir-ok' web/app-ficha.js` → `>= 1`
- [ ] `grep -cF 'f.apontado' web/app-ficha.js` → `>= 1`
- [ ] `bash deploy/test-conta-etapa.sh`, `bash deploy/test-processos-colunas.sh`, `bash deploy/test-etapas-da-ficha.sh`, `bash deploy/test-op-qr.sh` → sem `FALHOU`; `php deploy/test-ficha-delete.php` → sem falha
- [ ] `grep -cF 'deploy/test-conta-etapa.sh' .github/workflows/testes.yml` → `1` e `grep -cF 'ne 18' …` → `1`
- [ ] **Relatório**: a saída das 3 reversões da prova de mutação
- [ ] **Relatório**: os 8 itens do passo 9, com console limpo, e a decisão do passo 6.7
- [ ] **Relatório**: `git status --porcelain -- web/ deploy/ .github/` sem arquivo fora
      do escopo (⚠️ um `?? CLAUDE.md` solto na raiz é pré-existente), `git diff web/op.php`
      só com comentário, e a linha do plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- Os trechos de "Estado atual" não baterem com o código vivo.
- O one-liner do passo 1 devolver `50` no terceiro valor — sua função está somando o
  balde `-1` no lugar do por-tamanho, e ela vai discordar do QR.
- `deploy/test-processos-colunas.sh` quebrar. Ele **não** asserta `feito`, então
  quebra = regressão de verdade. **Não** ajuste a expectativa dele.
- No item 7 do passo 9 o total **dobrar** — o delta foi calculado contra o presumido
  em vez do apontado cru.
- Sobrar alguma leitura crua de `$acc[...]` em `api/producao.php` depois do passo 2.1.
- Você concluir que precisa afrouxar a permissão de `action=ajustar` para o papel
  `ficha`. A decisão está tomada: sem `PODE_AJUSTAR`, clique único.
- Você concluir que precisa mexer na **lógica** de `web/op.php` ou em
  `web/app-painel.js`.

## Notas de manutenção

- **A regra tem um dono**: `conta_da_etapa()` em `web/inc/etapas.php`. Sobra **uma**
  implementação paralela de propósito: `presumido()`/`contaSetor()` no JS de
  `web/op.php`, porque aquela tela calcula por tamanho e esta trabalha com totais.
  **As duas têm que dar o mesmo número no total**; o passo 7 deixa comentário cruzado.
- **A presunção é de leitura.** Nunca a transforme em gravação automática.
- **`$acc` em `api/producao.php` mudou de forma** (int → array com `por_tam`/`total`).
  Quem acrescentar leitura nova tem que usar as duas chaves.
- **O que o revisor deve olhar com lupa**: (a) que o delta usa o **apontado cru**, não
  o `feito`; (b) que as etapas do `action=list` vêm de `etapas_da_ficha()`, não de
  `array_keys($processo)` — foi o caminho que dobrava o total; (c) que o fallback sem
  json1 devolve **string** JSON; (d) que desmarcar continua em um clique; (e) que
  `action=list` não virou N+1.
- **Adiado de propósito**: o card mostra o par por etapa em **total**, não por
  tamanho — por tamanho já existe na tela do QR, e trazer para cá exigiria mandar a
  grade inteira de toda ficha no `action=list`. E reduzir quantidade pela caixa de
  conclusão não é suportado (use "Ajustar quantidade").
