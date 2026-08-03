# Plan 160: Clientes & Vendas passa a explicar o que está mostrando

> **Executor instructions**: siga passo a passo, rode toda verificação, pare nas
> "STOP conditions". Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat adf6a29..HEAD -- web/app-gestao.js web/api/clientes.php`
> Divergência com "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED (mexe num endpoint que já tem uma divergência de critério documentada)
- **Depends on**: `plans/154-tema-claro-unico.md`, `plans/155-seletor-de-periodo-unico.md`
  (o Passo 2 assume os chips de período do 155)
- **Category**: direction / dx
- **Planned at**: commit `adf6a29`, 2026-08-03

## Why this matters

O operador disse que a aba está **confusa de entender**. Ela está, e dá para
nomear exatamente por quê — são seis coisas, todas verificáveis no código:

1. **Um botão solto chamado "Atacado"** que parece aba e é um interruptor:
   clicar liga, clicar de novo desliga. Não existe estado "Todos" visível, então
   não há como saber se o filtro está ligado sem reparar na cor do botão.
2. **Ao lado dele, um checkbox "Só inativos"** — um segundo idioma de filtro para
   a mesma lista. Dois formatos de controle, mesma função.
3. **Nem "Atacado" nem "inativo" são explicados na tela.** O critério de atacado
   (pessoa jurídica **ou** volume ≥ 6 peças no período) só existe num `title=`
   que aparece se o mouse parar em cima da tag. "Inativo" não é explicado em
   lugar nenhum.
4. **A seção "Top 20 — quem mais gastou", no rodapé, ignora todo filtro acima.**
   Está no comentário do código ("imune ao filtro/página da lista acima") e em
   lugar nenhum na tela. Filtrar por 30 dias e ver um Top 20 de sempre, sem
   aviso, é a definição de tela que mente.
5. **A aba se chama "Clientes & Vendas" e não mostra nenhum total de venda.** O
   único agregado é `· N no filtro`. Quanto esses N clientes compraram, em
   quantos pedidos, com que ticket — nada.
6. **O "total gasto" desta aba usa um critério de venda diferente do resto do
   painel.** Isso está documentado em `api/clientes.php:73-78` como divergência
   **consciente**, com "NÃO CONSERTAR SEM O OPERADOR". Medido no banco em
   2026-08-03: a diferença é 0,88% no histórico, mas **5,8% nos últimos 90 dias**
   — R$ 15.041 em 39 pedidos, afetando 38 clientes. Ou seja: quem compara esta
   aba com Metas encontra números diferentes e não tem como saber por quê.

Este plano **não muda nenhum número**. Ele faz a tela dizer o que está fazendo:
filtros num idioma só e com legenda, totais do recorte no topo, aviso onde o Top
20 ignora o filtro, e a diferença de critério visível em vez de escondida.

## ✅ DECIDIDO pelo operador (2026-08-03) — o período passa a filtrar a lista

Medido no banco: a base tem **49.287 clientes**, e em 30 dias apenas **235**
compraram (0,48%). Hoje o período recorta só os NÚMEROS de cada linha e a lista
continua com os 49.287 — um "filtro" que não filtra.

**Decisão: o período passa a filtrar a LISTA** (opção A). Consequências, todas
intencionais:
- escolher "30 dias" leva a lista de 49.287 para ~235 linhas;
- o contador "· N no filtro" cai junto — é o número ficando verdadeiro, não um bug;
- o estado inicial continua **sem período** (o ✕ do plano 155), então "achar um
  cliente qualquer" segue sendo o comportamento de entrada.

**Contrapartida obrigatória, decidida junto**: a **busca ignora o período**. Sem
isso, procurar por nome com um período ativo não acharia quem não comprou naquela
janela — trocaríamos um defeito por outro. Busca acha qualquer um, sempre.

## O que este plano deliberadamente NÃO faz

`web/api/clientes.php:73-78`:

```php
// ⚠️ DIVERGÊNCIA CONSCIENTE, NÃO CONSERTAR SEM O OPERADOR: aqui o corte é só
// `cancelado = 0`, enquanto metas.php/cupons.php/loja_vendas.php usam o PEDIDO_PAGO_SQL
// (inc/clientes_db.php), que também exclui "aguardando pagamento"/"pagamento devolvido".
// Ou seja: o "total gasto" desta aba conta pedido pendente, e a receita das outras não.
// Trocar por PEDIDO_PAGO_SQL faria o gasto de cliente CAIR na tela — é mudança de número
// que o operador tem que aprovar, não faxina de código. Deixado como estava de propósito.
```

**Respeite isso.** Não troque o predicado. O plano faz o oposto: calcula os
**dois** e mostra a diferença, para que o operador possa decidir com o número na
frente. Se ele mandar unificar, aí é um plano de uma linha.

## Current state

`web/app-gestao.js:685-1109` — o bloco Clientes & Vendas. Pontos exatos:

Filtros (`:801-811`):
```js
      <div class="flex flex-wrap gap-2 items-center mb-3">
        <div class="flex gap-1">
          <button id="cli-rec-atacado" data-cli="atacado" class="cli-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">Atacado</button>
        </div>
        <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm text-slate-400 cursor-pointer select-none">
          <input id="cli-inativo" type="checkbox" class="accent-brand-blue cursor-pointer">
          Só inativos
        </label>
        <input id="cli-busca" placeholder="buscar por nome, e-mail ou nº do pedido" …>
        <button id="cli-export" …>Exportar (CSV)</button>
      </div>
```

O toggle (`:825-832`):
```js
  document.querySelectorAll('.cli-btn').forEach((b) => b.addEventListener('click', () => {
    CLI_RECORTE = (CLI_RECORTE === b.dataset.cli) ? 'lista' : b.dataset.cli;   // clicar de novo desliga
```

Top 20 imune (`:855` e `:858-863`):
```js
  fetchTop20();      // seção fixa "quem mais gastou" — imune ao filtro/página da lista acima
…
// Seção Top 20 (Plano 066): read-only, sem drilldown, imune ao filtro corrente da lista.
async function fetchTop20() {
  const j = await fetch('api/clientes.php?recorte=top&n=20&sort=total_gasto&dir=desc', …)
```

Contagem (`:886`):
```js
  if ($('cli-count')) $('cli-count').textContent = CLI_LOADING ? '· carregando…' : `· ${nf(CLI_TOTAL)} no filtro`;
```

Critério de atacado escondido no `title` (`:896-900`):
```js
  const tipoTag = (c) => {
    const atacado = !!(c.atacado_pj * 1 || c.atacado_volume * 1);
    const motivo = c.atacado_pj ? 'Pessoa jurídica' : (c.atacado_volume ? 'Volume ≥ 6 peças no período' : '');
    return atacado ? `<span title="${esc(motivo)}">${gesTag('Atacado', C.amber)}</span>` : gesTag('Varejo', C.slate);
  };
```

Ramo morto de `'top20'` — `CLI_RECORTE` só assume `'lista'` ou `'atacado'`
(`:689`, comentário: "Top 20 virou seção própria (Plano 066), não é mais
recorte"), mas ainda é comparado com `'top20'` em `drawCliPager` (`:1046`) e em
`exportClientesCSV` (`:1084`).

O endpoint: `web/api/clientes.php`, CTE em `:79-95`, com `agg` (pedidos, gasto,
última compra) e `pecas` (soma de quantidade). Devolve `rows`, `total`, `range`,
`webhook`.

### Convenções

- Nada é filtrado no cliente: **toda** mudança chama `fetchClientes()`, que
  refaz a busca no servidor (`app-gestao.js:686-688`). Mantenha.
- `CLI_FETCH_SEQ` (`:701`, `:709`, `:729`) descarta resposta velha quando há dois
  fetches no ar. **Não remova.**
- Consulta parametrizada com `bindValue` — o endpoint nunca concatena input.
  Se acrescentar SQL, siga.
- `esc()` em tudo que vem do banco.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe PHP | `php -l web/api/clientes.php` | sem erro |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Servidor local | `php -S localhost:8899 -t web` | serve |
| Banco de dev (leitura) | `sqlite3 collector/data/clientes.sqlite` | abre |

## Scope

**In scope**:
- `web/api/clientes.php` (acrescentar totais do recorte; **sem trocar predicado**)
- `web/app-gestao.js` (região Clientes & Vendas, ~685-1109)

**Out of scope**:
- O predicado `cancelado = 0` de `api/clientes.php`. Ver acima.
- `inc/clientes_db.php` e `PEDIDO_PAGO_SQL` — só leitura, para calcular o
  comparativo.
- A aba Produtos e a aba Tráfego × Vendas.
- O CSV exportado (`exportClientesCSV`): as colunas continuam as mesmas.
  Mudar o CSV quebra planilha de quem já usa.
- A busca por número de pedido que abre o cliente direto (`:751-762`) — funciona
  e é ótima; não mexa.
- O banco. Nada de `ALTER`, `UPDATE` ou índice novo neste plano.

## Git workflow

- Branch: `advisor/160-clientes-e-vendas-legivel`
- Commits: (1) endpoint com totais; (2) filtros e legenda; (3) avisos e limpeza.

## Steps

### Step 1: O endpoint passa a devolver os totais do recorte

Em `web/api/clientes.php`, depois da consulta que preenche `rows`/`total`,
acrescente um agregado do **mesmo filtro** — reusando exatamente os mesmos
`WHERE` e binds, sem paginação:

```php
/* Totais do recorte (plano 160). A aba se chama "Clientes & Vendas" e até aqui
   só mostrava a CONTAGEM de clientes — nenhum número de venda.

   Dois valores de receita de propósito:
     receita        -> mesmo critério das linhas da tabela (cancelado = 0), para
                       bater com a soma das colunas que estão na tela;
     receita_paga   -> PEDIDO_PAGO_SQL, o critério de metas.php/cupons.php.
   A diferença é real e a tela precisa mostrá-la, senão quem compara as duas
   páginas acha que uma delas está quebrada. Medido em 03/08/2026: 0,88% no
   histórico e 5,8% nos últimos 90 dias. NÃO troque o predicado das linhas —
   ver a nota de DIVERGÊNCIA CONSCIENTE acima. */
```

Implementação: monte um `SELECT COUNT(DISTINCT …), SUM(…)` sobre o mesmo conjunto
de clientes filtrados, com duas somas condicionais:

```sql
  SUM(CASE WHEN p.cancelado = 0 THEN p.valor_total ELSE 0 END)                AS receita,
  SUM(CASE WHEN <PEDIDO_PAGO_SQL sobre p> THEN p.valor_total ELSE 0 END)      AS receita_paga,
  SUM(CASE WHEN p.cancelado = 0 THEN 1 ELSE 0 END)                            AS pedidos
```

Requer `require_once __DIR__ . '/../inc/clientes_db.php';` (já está — é de onde
vem `clientes_db()`), e o predicado com alias:
`str_replace(['cancelado','situacao'], ['p.cancelado','p.situacao'], PEDIDO_PAGO_SQL)`.

> **Prefira montar a string do predicado por `str_replace` da constante** a
> reescrevê-lo à mão. Reescrever é como as duas cópias divergiram da primeira
> vez (ver `inc/clientes_db.php:22-25`).

Acrescente ao `json_out`:
```php
  'totais' => ['clientes' => (int)$t['clientes'], 'pedidos' => (int)$t['pedidos'],
               'receita' => (float)$t['receita'], 'receita_paga' => (float)$t['receita_paga'],
               'ticket' => $t['pedidos'] ? round($t['receita'] / $t['pedidos'], 2) : 0.0],
```

**Verify**: `php -l web/api/clientes.php` → sem erro
**Verify (números conferem)**: no `sqlite3`, rode a mesma conta à mão para o
período completo e compare com a resposta do endpoint:
```sql
SELECT COUNT(*), ROUND(SUM(valor_total),2) FROM pedidos WHERE cancelado = 0;
SELECT COUNT(*), ROUND(SUM(valor_total),2) FROM pedidos
 WHERE cancelado = 0 AND situacao NOT LIKE '%ancelad%' AND situacao NOT LIKE '%agamento%';
```
Em 2026-08-03 o banco de dev dava `53031 / 11554699.71` e `52590 / 11452443.04`.
Os seus podem diferir (o banco anda), mas **`receita_paga` tem de ser menor que
`receita`, nunca maior**.
**Verify (SQL parametrizado)**: `grep -n '\$_GET' web/api/clientes.php` → nenhuma
das ocorrências é concatenada dentro de string SQL.

### Step 2: Faixa de totais no topo da aba

Em `renderClientes()`, logo abaixo do card de Período, acrescente:

```js
    <div id="cli-totais" class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3"></div>
```

E desenhe em `drawClientesTable()`, a partir de `CLI_TOTAIS` (guardado em
`fetchClientes`):

```js
function drawCliTotais() {
  const box = $('cli-totais'); if (!box) return;
  const t = CLI_TOTAIS;
  if (!t) { box.innerHTML = ''; return; }
  const kpi = (rot, val, extra) => `<div class="card rounded-2xl p-4">
    <div class="text-[11px] uppercase tracking-wide text-slate-500">${esc(rot)}</div>
    <div class="text-2xl font-display font-semibold text-white tnum mt-0.5">${val}</div>
    ${extra ? `<div class="text-[12px] text-slate-500 mt-0.5">${extra}</div>` : ''}
  </div>`;
  // A diferença entre os dois critérios só aparece quando EXISTE. Mostrar
  // "R$ 0,00 a menos" em todo carregamento seria ruído; mostrar nada quando há
  // R$ 15 mil de diferença é o que confundia.
  const dif = t.receita - t.receita_paga;
  const notaPago = dif > 0.005
    ? `${brl(t.receita_paga)} já pagos · ${brl(dif)} aguardando pagamento`
    : 'tudo pago';
  box.innerHTML = kpi('Clientes no filtro', nf(t.clientes))
    + kpi('Pedidos', nf(t.pedidos))
    + kpi('Receita', brl(t.receita), notaPago)
    + kpi('Ticket médio', brl(t.ticket));
}
```

E, sob a faixa, uma linha fixa que explica o critério:

```html
<p class="text-[12px] text-slate-500 -mt-1 mb-3">
  Receita aqui conta todo pedido não cancelado, inclusive o que ainda aguarda pagamento.
  A página <b>Metas</b> conta só o que já foi pago — é por isso que os dois números diferem.
</p>
```

**Verify**: `node --check web/app-gestao.js` → exit 0
**Verify (navegador)**: `gestao.php?tab=clientes` → 4 cartões no topo; trocar o
filtro de período muda os quatro; a nota de "aguardando pagamento" aparece só
quando há diferença.

### Step 3: Um idioma só de filtro, com legenda

Substitua a linha de filtros (`:801-811`) por chips do mesmo formato, com um
estado "Todos" explícito:

```js
      <div class="flex flex-wrap gap-2 items-center mb-2">
        <div class="glass inline-flex p-1 rounded-xl gap-1" role="group" aria-label="Filtros">
          <button type="button" data-fil="todos"   class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Todos</button>
          <button type="button" data-fil="atacado" class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Atacado</button>
          <button type="button" data-fil="inativo" class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Sem comprar há tempo</button>
        </div>
        <input id="cli-busca" placeholder="buscar por nome, e-mail ou nº do pedido"
               class="flex-1 min-w-[220px] min-h-11 bg-ink-700/60 border border-line rounded-lg px-3 text-sm outline-none focus:border-brand-blue">
        <button id="cli-export" class="min-h-11 cursor-pointer px-3.5 rounded-lg bg-brand-blue/15 text-brand-blue hover:bg-brand-blue/25 text-sm">Exportar (CSV)</button>
      </div>
      <p id="cli-legenda" class="text-[12px] text-slate-500 mb-3"></p>
```

Comportamento:

- `Atacado` e `Sem comprar há tempo` **compõem** (podem estar os dois ligados) —
  é o que o backend já faz (`inativo=1` é filtro independente,
  `api/clientes.php:7-8`). `Todos` desliga os dois.
- `Todos` fica aceso quando nenhum dos outros está.

```js
function pintaCliFiltros() {
  const ativo = { todos: !CLI_ATACADO && !CLI_INATIVO, atacado: CLI_ATACADO, inativo: CLI_INATIVO };
  document.querySelectorAll('.cli-fil').forEach((b) => {
    const on = !!ativo[b.dataset.fil];
    b.classList.toggle('bg-brand-blue', on); b.classList.toggle('text-white', on);
    b.classList.toggle('font-medium', on);   b.classList.toggle('text-slate-400', !on);
    b.setAttribute('aria-pressed', String(on));
  });
  // A legenda é DERIVADA do estado, nunca um texto fixo: filtro ligado sem
  // explicação na tela era metade da confusão desta aba. O critério de atacado
  // vinha só num title= de tooltip.
  const partes = [];
  if (CLI_ATACADO) partes.push('<b>Atacado</b> = pessoa jurídica, ou quem levou 6 peças ou mais no período');
  if (CLI_INATIVO) partes.push('<b>Sem comprar há tempo</b> = cliente sem nenhuma compra no período escolhido');
  const el = $('cli-legenda');
  if (el) el.innerHTML = partes.length ? partes.join(' · ')
    : 'Todos os clientes do período. Clique num cliente para abrir os pedidos dele, e num pedido para ver os produtos.';
}
```

Estado: troque `CLI_RECORTE` por `CLI_ATACADO` (booleano). Em `fetchClientes`,
`qs.set('recorte', CLI_ATACADO ? 'atacado' : 'lista')` — **o contrato do endpoint
não muda**.

**Verify**: `node --check web/app-gestao.js` → exit 0
**Verify**: `grep -n "CLI_RECORTE" web/app-gestao.js` → sem resultado
**Verify (navegador)**: os três chips; ligar Atacado e Inativos ao mesmo tempo
funciona e a legenda mostra as duas frases; "Todos" apaga os dois; a contagem em
`#cli-count` e os 4 KPIs mudam a cada clique.

### Step 4: Dizer que o Top 20 ignora o filtro

Em `renderClientes()`, no cabeçalho da seção Top 20 (`:817-822`), acrescente ao
lado do título:

```js
        <span class="text-[12px] text-slate-500">· sempre no histórico completo, independente dos filtros acima</span>
```

E, em `fetchTop20`, quando houver filtro de período ativo, acrescente uma linha
acima da tabela:

```js
  const avisoFiltro = (CLI_DE || CLI_ATE || CLI_ATACADO || CLI_INATIVO)
    ? '<p class="text-[12px] text-brand-amber mb-2">Você tem filtros ativos na lista acima — este ranking não os usa.</p>' : '';
```

> É mais barato avisar do que fazer o Top 20 seguir o filtro: ele é um ranking
> histórico por decisão do plano 066, e mudá-lo é mudar o que a seção significa.
> Se o operador quiser que passe a seguir, vira um plano próprio.

**Verify (navegador)**: filtre por 30 dias → o aviso âmbar aparece sobre o Top 20;
sem filtro, não aparece.

### Step 5: Melhorar o drill-down e limpar o ramo morto

1. **Contexto no nível 2**: em `pedidosDoClienteHtml(cid)`, antes da tabela,
   acrescente um cabeçalho com o total do cliente:
   ```js
   const pagos = pedidos.filter((p) => !p.cancelado);
   const cab = `<p class="text-[12px] text-slate-400 mb-1.5">
      ${nf(pedidos.length)} pedido${pedidos.length === 1 ? '' : 's'} no histórico
      · ${nf(pagos.length)} não cancelado${pagos.length === 1 ? '' : 's'}
      · ${brl(pagos.reduce((s, p) => s + (p.valor_total || 0), 0))}</p>`;
   ```
   > Note: é o histórico **completo** do cliente (o endpoint `?pedidos_de=` não
   > recebe `de`/`ate`), enquanto a linha da tabela mostra o período filtrado.
   > Diga isso na frase — se os dois números diferirem sem explicação, é mais um
   > motivo de confusão, não menos.
2. **Situação legível no nível 2**: `sitColor()` já colore por situação
   (`:984-990`). Mantenha. Acrescente `title` com a situação completa na tag.
3. **Ramo morto**: em `drawCliPager` (`:1046`) e `exportClientesCSV` (`:1084`),
   remova as comparações com `'top20'` — `CLI_RECORTE` nunca assumiu esse valor
   desde o plano 066 e agora nem existe mais.

**Verify**: `grep -n "'top20'" web/app-gestao.js` → sem resultado
**Verify**: `node --check web/app-gestao.js` → exit 0
**Verify (navegador)**: abrir um cliente mostra o cabeçalho com os totais; abrir
um pedido mostra os itens; fechar e reabrir não duplica linha; a paginação
funciona com 2+ páginas.

## Test plan

Sem suíte de front. A rede:

1. **Conferência de SQL** (Passo 1) contra o `sqlite3`, com os dois números
   colados no PR. A invariante que **sempre** vale: `receita_paga <= receita`.
2. `php -l` / `node --check` / os `grep` de código morto.
3. **Navegador**, com esta matriz no PR:

| Ação | Esperado |
|---|---|
| Abrir a aba | 4 KPIs preenchidos; legenda "Todos os clientes do período" |
| Chip Atacado | contagem cai; legenda explica o critério; KPIs mudam |
| Atacado + Sem comprar há tempo | os dois acesos; legenda com as duas frases |
| Todos | os dois apagam; contagem volta |
| Período 30 dias | KPIs mudam; aviso âmbar aparece sobre o Top 20 |
| Buscar por nº de pedido | abre o cliente com o pedido já expandido |
| Abrir cliente → abrir pedido | 3 níveis, com o cabeçalho de totais no nível 2 |
| Exportar CSV | baixa; colunas idênticas às de antes |
| Console | 0 erros |

4. **Regressão de concorrência**: digite rápido na busca (dispara vários fetches)
   e confirme que a lista final corresponde ao último termo — é o `CLI_FETCH_SEQ`
   trabalhando. Se falhar, a guarda foi quebrada.

## Done criteria

- [ ] `php -l web/api/clientes.php` → sem erro
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `grep -n "CLI_RECORTE\|'top20'" web/app-gestao.js` → sem resultado
- [ ] `grep -n "cancelado = 0" web/api/clientes.php` → a linha do CTE **continua
      exatamente como estava** (o predicado não foi trocado)
- [ ] `receita_paga <= receita` na resposta do endpoint, em 3 filtros diferentes
- [ ] O CSV exportado tem as mesmas 10 colunas de antes
- [ ] Matriz de navegador preenchida no PR
- [ ] `git status` sem arquivo fora do escopo
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- Você se vir trocando `cancelado = 0` por `PEDIDO_PAGO_SQL` nas linhas da
  tabela. Isso derruba o "total gasto" de todo cliente na tela e está proibido
  sem o operador (`api/clientes.php:73-78`).
- `receita_paga` sair **maior** que `receita` em algum filtro — significa que o
  predicado foi montado errado ao trocar o alias.
- A consulta nova deixar a aba visivelmente lenta (> 2 s para carregar). O banco
  tem ~70 mil pedidos e nenhum índice novo está no escopo. Reporte o tempo em vez
  de criar índice por conta própria.
- A busca por número de pedido (`:751-762`) parar de abrir o cliente
  automaticamente.
- Os trechos de "Current state" não baterem com o arquivo.

## Maintenance notes

- **Pendência para o operador** (escreva no PR, com o número medido): *"Clientes
  & Vendas conta pedido aguardando pagamento no total gasto; Metas não. A
  diferença é de 5,8% nos últimos 90 dias (R$ 15.041 em 39 pedidos, 38
  clientes). A tela agora mostra os dois. Se você quiser unificar no critério de
  Metas, é trocar uma linha em `api/clientes.php` — e o gasto de cliente vai
  cair na tela."*
- **O que o revisor deve olhar**: (1) que o predicado das linhas não mudou —
  compare o CTE antes/depois; (2) que a legenda é derivada do estado, não um
  texto fixo (texto fixo é como a tela volta a mentir); (3) que `CLI_FETCH_SEQ`
  continua intacto.
- **Interage com**: `plans/159` move Metas para página própria. As duas telas vão
  continuar mostrando receitas diferentes — o texto da nota deste plano cita
  "a página Metas" e continua correto depois do 159.
- **Adiado de propósito**: fazer o Top 20 seguir o filtro. É mudar o que a seção
  significa (ranking histórico, plano 066), não um ajuste de UI.
