# Plano 185: Top 20 e inativos passam a poder ser só de varejo

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/api/clientes.php web/app-gestao.js web/app-metas.js`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: `plans/184-atacado-passa-a-ser-10-pecas-num-pedido-so.md` — **obrigatório**.
  Este plano usa a constante `ATACADO_MIN_PECAS_PEDIDO` e o CTE `pecas` na forma
  que o 184 deixa. Executar antes do 184 produz um recorte de varejo baseado na
  regra errada, que é justamente o que estamos consertando.
- **Categoria**: bug
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

Na reunião de 2026-08-06 o operador foi explícito duas vezes:

> "Nos clientes a gente tem que ter top 20 (...) clientes de varejo. Top 20 de
> varejo. (...) E preciso de clientes inativos de varejo, **não de atacado**."

Hoje as duas listas ignoram completamente a distinção. Medido no banco real
(`collector/data/clientes.sqlite`), aplicando a regra correta do plano 184:

- **Os 20 clientes do "Top 20 — quem mais gastou" são, todos os 20, atacado.**
  Não aparece um único varejista no ranking. Faz sentido — quem leva 10+ peças de
  uma vez gasta mais que quem leva uma camiseta — mas significa que a seção não
  responde a pergunta "quem são meus melhores clientes de varejo?".
- Dos 34.918 clientes sem comprar há 60+ dias, **34.459 são varejo e 459 são
  atacado**. Hoje o operador não consegue separar: reativar um atacadista é uma
  conversa comercial, reativar um varejista é campanha de e-mail. São ações
  diferentes na mesma lista.

Depois deste plano, existe um recorte de **público** (todos / varejo / atacado)
que compõe com qualquer listagem: Top N, lista paginada e "sem comprar há tempo".

## Estado atual

Arquivos relevantes:

- `web/api/clientes.php` — endpoint único da aba. Hoje o parâmetro `recorte`
  mistura duas dimensões diferentes: a FORMA da listagem (`lista` / `top`) e o
  PÚBLICO (`atacado`). É por isso que "Top 20 de varejo" é impossível de pedir.
- `web/app-gestao.js` — aba Clientes: filtros, tabela e a seção Top 20.
- `web/app-metas.js` — a página Metas TAMBÉM consome `recorte=top`
  (`fetchMetasTop`, linha 384). Se você mudar o contrato sem olhar aqui, quebra
  a página Metas.

### O parâmetro que mistura as duas dimensões — `web/api/clientes.php:61-66`

```php
$recorte = (string)($_GET['recorte'] ?? 'lista');   // lista | top | top20 | atacado
$inativoOnly = !empty($_GET['inativo']);            // filtro INDEPENDENTE — compõe (AND) com qualquer recorte
// Top N (Plano 066; reusado pelo 069): recorte=top&n=10|15|20; `top20` é alias fixo de n=20.
$isTop = ($recorte === 'top' || $recorte === 'top20');
$n = ($recorte === 'top20') ? 20
   : (in_array((int)($_GET['n'] ?? 20), [10, 15, 20], true) ? (int)$_GET['n'] : 20);
```

Note que `inativo` **já** é uma dimensão independente que compõe com `recorte` —
e o comentário do arquivo (linhas 7-8) explica a decisão. O `publico` deste plano
segue exatamente o mesmo idioma.

### O filtro de inativos — `web/api/clientes.php:128-132`

```php
if ($inativoOnly) {
  // AND independente do recorte — dá pra ver, ex., "Top 20 que ficaram inativos".
  $whereExtra .= " AND (agg.ultima_compra IS NULL
                        OR CAST(julianday('now') - julianday(agg.ultima_compra) AS INTEGER) >= 60) ";
}
```

### Os três chamadores no front

`web/app-gestao.js:240-246` (lista principal):
```js
  const qs = new URLSearchParams({
    recorte: CLI_ATACADO ? 'atacado' : 'lista',
    sort: CLI_SORT.key || 'ultima_compra',
```

`web/app-gestao.js:445` (Top 20 da aba Clientes):
```js
  const j = await fetch('api/clientes.php?recorte=top&n=20&sort=total_gasto&dir=desc', { cache: 'no-store' })
```

`web/app-metas.js:384` (Top clientes da página Metas):
```js
  const j = await fetch(`api/clientes.php?recorte=top&n=${METAS_TOP_N}&sort=total_gasto&dir=desc`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
```

E o CSV, `web/app-gestao.js:682`:
```js
      recorte: CLI_ATACADO ? 'atacado' : 'lista', sort: CLI_SORT.key || 'ultima_compra',
```

### Os botões de filtro — `web/app-gestao.js:324-328`

```js
        <div class="glass inline-flex p-1 rounded-xl gap-1" role="group" aria-label="Filtros">
          <button type="button" data-fil="todos"   class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Todos</button>
          <button type="button" data-fil="atacado" class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Atacado</button>
          <button type="button" data-fil="inativo" class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Sem comprar há tempo</button>
        </div>
```

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/clientes.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-gestao.js && node --check web/app-metas.js` | exit 0 |
| Teste deste plano | `bash deploy/test-clientes-publico.sh` | `TODOS OS CHECKS PASSARAM` |
| Teste do plano 184 | `bash deploy/test-clientes-atacado.sh` | continua passando |
| Testes shell existentes | `bash deploy/test-loja-vendas.sh && bash deploy/test-merge-clientes.sh` | passam |

## Escopo

**Em escopo**:
- `web/api/clientes.php`
- `web/app-gestao.js`
- `web/app-metas.js`
- `deploy/test-clientes-publico.sh` (criar)
- `deploy/test-clientes-atacado.sh` — **migrar** as chamadas (passo 3e). O teste
  que o plano 184 criou usa `?recorte=atacado`, e este plano tira esse valor de
  circulação: sem a migração ele quebra, e quebra **em silêncio** (o filtro deixa
  de ser aplicado e a lista vem inteira).
- `.github/workflows/testes.yml`

**Fora de escopo**:
- O limiar de atacado e o CTE `pecas` — vêm prontos do plano 184. Se precisar
  mudá-los, é sinal de que o 184 não foi executado: PARE.
- O corte de 60 dias do "inativo". O operador não pediu para mudar.
- `web/app-loja.js` — página `loja.php` aposentada (`web/inc/roles.php:93`).
- A ordenação e a paginação. Já funcionam.

## Git

- Branch: `advisor/185-publico-varejo-atacado`
- Mensagem: `Plano 185: Top 20 e inativos passam a poder ser so de varejo`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: separar "público" de "forma da listagem" no endpoint

Em `web/api/clientes.php`, logo depois da linha 66 (o bloco do `$n`),
acrescente:

```php
/* Plano 185 — PÚBLICO é dimensão separada de RECORTE.
   `recorte` diz a FORMA da listagem (lista paginada ou Top N); `publico` diz QUEM
   entra (todos, varejo, atacado). Estavam misturados: `recorte=atacado` ocupava o
   mesmo campo que `recorte=top`, e por isso "Top 20 de varejo" — que o operador
   pediu na reunião de 2026-08-06 — era impossível de expressar.
   Mesmo idioma do `inativo` logo acima: compõe (AND) com qualquer recorte. */
$PUBLICOS = ['todos', 'varejo', 'atacado'];
$publico = in_array($_GET['publico'] ?? '', $PUBLICOS, true) ? $_GET['publico'] : 'todos';
```

**Verifique**: `php -l web/api/clientes.php` → `No syntax errors detected`

### Passo 2: aplicar o público no WHERE

Substitua o bloco `if ($recorte === 'atacado') { ... }` (que o plano 184 deixou
na linha ~125) por:

```php
/* O público entra como AND, então compõe com Top N e com "sem comprar há tempo".
   `varejo` é a negação exata de `atacado` — o COALESCE cobre cliente sem nenhum
   pedido (max_pecas_pedido NULL), que é varejo por definição, não "indefinido". */
if ($publico === 'atacado') {
  $whereExtra .= " AND (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecas}) ";
} elseif ($publico === 'varejo') {
  $whereExtra .= " AND (COALESCE(pecas.max_pecas_pedido, 0) <  {$minPecas}) ";
}
```

> `$minPecas` é a variável local que o plano 184 criou a partir de
> `ATACADO_MIN_PECAS_PEDIDO`, logo depois de `$params = [...]` (por volta da linha
> 68). Ela já existe no arquivo quando você chega aqui. Se **não** existir,
> significa que o plano 184 não foi executado — é condição de PARADA, não motivo
> para declarar a variável você mesmo.

Acrescente também `'publico' => $publico` no array de `totais` (por volta da
linha 182-189), para o front poder rotular a faixa de números sem adivinhar:

```php
  'publico'      => $publico,
```

**Verifique**: `php -l web/api/clientes.php` → sem erro
**Verifique**: `grep -c "recorte === 'atacado'" web/api/clientes.php` → `0`

### Passo 3: migrar os quatro chamadores do front

Nenhum deles pode continuar mandando `recorte=atacado` — esse valor deixou de
existir no passo 2.

**3a.** `web/app-gestao.js:241` (lista) — troque por:
```js
    recorte: 'lista',
    publico: CLI_PUBLICO,
```

**3b.** `web/app-gestao.js:682` (CSV) — troque por:
```js
      recorte: 'lista', publico: CLI_PUBLICO, sort: CLI_SORT.key || 'ultima_compra',
```

E o nome do arquivo baixado (linha ~713) passa a refletir o público:
```js
  a.href = url; a.download = `clientes-${CLI_PUBLICO}${CLI_INATIVO ? '-inativos' : ''}.csv`;
```

**3c.** `web/app-gestao.js:445` (Top 20 da aba Clientes) — troque por:
```js
  const j = await fetch(`api/clientes.php?recorte=top&n=20&publico=${CLI_TOP_PUBLICO}&sort=total_gasto&dir=desc`, { cache: 'no-store' })
```

**3d.** `web/app-metas.js:384` (Top clientes da página Metas) — troque por:
```js
  const j = await fetch(`api/clientes.php?recorte=top&n=${METAS_TOP_N}&publico=${METAS_TOP_PUBLICO}&sort=total_gasto&dir=desc`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
```

**3e.** O teste `deploy/test-clientes-atacado.sh`, criado pelo plano 184, também é
um chamador — e o mais fácil de esquecer, porque ele passa a **falhar em
silêncio**: sem `recorte=atacado`, o endpoint cai na lista normal e devolve
**todos** os clientes, então os checks de "NÃO inclui" acusam presença.

Troque a chamada (hoje por volta da linha 144):

```bash
curl -s -b "PAINELSID=t184" "http://127.0.0.1:$PORT/api/clientes.php?publico=atacado&per=50" -o "$JA"
```

e o **texto** dos 7 checks que dizem `recorte=atacado` passa a dizer
`publico=atacado` (é rótulo, mas rótulo mentiroso num teste é o que já custou
caro neste repo). Não altere nenhum valor esperado — a resposta tem de continuar
sendo exatamente `[101, 102]`.

**Verifique**: `grep -c "recorte=atacado" deploy/test-clientes-atacado.sh` → `0`
(o comentário de prova-por-mutação no fim do arquivo cita os checks pelo nome —
atualize aqueles nomes também, senão ele aponta para checks que não existem mais)

**Verifique**: `bash deploy/test-clientes-atacado.sh` → continua
`TODOS OS CHECKS PASSARAM`, com a mesma quantidade de checks de antes

**Verifique**: `grep -rn "recorte=atacado\|recorte: 'atacado'\|'atacado' : 'lista'" web/ deploy/` → **nenhum resultado**

### Passo 4: trocar o estado e os botões na aba Clientes

Em `web/app-gestao.js`:

**4a.** Substitua a variável de estado (linha 212-213):
```js
/* Plano 185: era CLI_ATACADO (booleano). Virou público de 3 valores porque o
   operador pediu "top 20 de varejo" e "inativos de varejo, não de atacado" —
   varejo deixou de ser "o que sobra" e virou recorte de primeira classe. */
let CLI_PUBLICO = 'todos';        // 'todos' | 'varejo' | 'atacado'
let CLI_TOP_PUBLICO = 'varejo';   // público da seção Top 20 — nasce em VAREJO (ver passo 5)
```

**4b.** Substitua os botões (linhas 324-328) por quatro:
```js
        <div class="glass inline-flex p-1 rounded-xl gap-1" role="group" aria-label="Filtros">
          <button type="button" data-fil="todos"   class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Todos</button>
          <button type="button" data-fil="varejo"  class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Varejo</button>
          <button type="button" data-fil="atacado" class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Atacado</button>
          <button type="button" data-fil="inativo" class="cli-fil min-h-11 px-3.5 text-sm rounded-lg cursor-pointer">Sem comprar há tempo</button>
        </div>
```

**4c.** Substitua o handler (linhas 349-355) por:
```js
  document.querySelectorAll('.cli-fil').forEach((b) => b.addEventListener('click', () => {
    const f = b.dataset.fil;
    if (f === 'inativo') CLI_INATIVO = !CLI_INATIVO;
    else if (f === 'todos') { CLI_PUBLICO = 'todos'; CLI_INATIVO = false; }
    else CLI_PUBLICO = (CLI_PUBLICO === f) ? 'todos' : f;   // reclicar desliga
    CLI_PAGE = 1; pintaCliFiltros(); fetchClientes();
  }));
```

**4d.** Substitua `pintaCliFiltros` (linhas 377-391) para refletir os 3 públicos:
```js
function pintaCliFiltros() {
  const ativo = {
    todos: CLI_PUBLICO === 'todos' && !CLI_INATIVO,
    varejo: CLI_PUBLICO === 'varejo', atacado: CLI_PUBLICO === 'atacado',
    inativo: CLI_INATIVO,
  };
  document.querySelectorAll('.cli-fil').forEach((b) => {
    const on = !!ativo[b.dataset.fil];
    b.classList.toggle('bg-brand-blue', on); b.classList.toggle('text-white', on);
    b.classList.toggle('font-medium', on);   b.classList.toggle('text-slate-400', !on);
    b.setAttribute('aria-pressed', String(on));
  });
  const partes = [];
  if (CLI_PUBLICO === 'atacado') partes.push('<b>Atacado</b> = levou 10 peças ou mais em um único pedido');
  if (CLI_PUBLICO === 'varejo')  partes.push('<b>Varejo</b> = nunca levou 10 peças num único pedido');
  if (CLI_INATIVO) partes.push('<b>Sem comprar há tempo</b> = 60 dias ou mais sem nenhuma compra (ignora o período escolhido, porque "inativo" é justamente a ausência de compra)');
  const el = $('cli-legenda');
  if (el) el.innerHTML = partes.length ? partes.join(' · ')
    : 'Clique num cliente para abrir os pedidos dele, e num pedido para ver os produtos.';
}
```

**4e.** Ainda em `web/app-gestao.js`, dentro de `fetchTop20()`, há um uso de
`CLI_ATACADO` **fora** de todos os pontos citados acima — o que monta o aviso de
filtros ativos:

```js
  const comFiltro = CLI_DE || CLI_ATE || CLI_PUBLICO !== 'todos' || CLI_INATIVO;
```

> Este passo não existia na primeira versão do plano; foi achado na execução de
> 2026-08-06. Sem ele o arquivo passa em `node --check` e **quebra na tela**:
> `ReferenceError: CLI_ATACADO is not defined` quando o Top 20 desenha. Checagem
> de sintaxe não pega variável inexistente — só o navegador pega.

**Verifique**: `node --check web/app-gestao.js` → exit 0
**Verifique**: `grep -c "CLI_ATACADO" web/app-gestao.js` → `0`

### Passo 5: dar ao Top 20 um seletor de público, começando em Varejo

O operador pediu "top 20 de varejo". Como o ranking geral (que é 100% atacado)
também tem valor, a seção ganha um alternador de três estados em vez de trocar
de significado em silêncio.

Em `web/app-gestao.js`, no cabeçalho da seção Top 20 (linhas 337-344), acrescente
os botões e troque o título por um derivado do estado:

```js
    <div class="card rounded-2xl p-4 mt-3">
      <div class="flex items-center gap-2 mb-3 flex-wrap">
        <i data-lucide="trophy" class="w-4 h-4 text-brand-amber"></i>
        <h3 id="cli-top20-titulo" class="font-display font-semibold text-white text-sm"></h3>
        <span class="text-[12px] text-slate-500">· sempre no histórico completo, independente dos filtros acima</span>
        <span class="ml-auto flex gap-1">
          ${['varejo', 'atacado', 'todos'].map((p) => `<button data-top20p="${p}" class="top20p-btn cursor-pointer px-3 py-1 text-sm rounded-lg text-slate-400 capitalize">${p}</button>`).join('')}
        </span>
      </div>
      <div id="cli-top20"></div>
    </div>`;
```

Em `fetchTop20()`, antes de montar o HTML, escreva o título derivado — **nunca
texto fixo**, que é a convenção desta tela (ver o comentário em
`web/app-gestao.js:373-376`):

```js
  const rotulo = { varejo: 'de varejo', atacado: 'de atacado', todos: '' }[CLI_TOP_PUBLICO] || '';
  const tt = $('cli-top20-titulo');
  if (tt) tt.textContent = `Top 20 ${rotulo} — quem mais gastou`.replace('  ', ' ');
```

E registre os handlers junto dos outros de `renderClientes()`:
```js
  document.querySelectorAll('.top20p-btn').forEach((b) => b.addEventListener('click', () => {
    CLI_TOP_PUBLICO = b.dataset.top20p; pintaTop20Btns(); fetchTop20();
  }));
```

com um `pintaTop20Btns()` no mesmo molde de `paintTopNBtns()` de
`web/app-metas.js:375-380` (leia aquela função e copie a forma).

Faça o equivalente em `web/app-metas.js` (`drawTop`/`fetchMetasTop`): acrescente
`let METAS_TOP_PUBLICO = 'varejo';` junto das outras variáveis do topo do arquivo
e três botões no mesmo padrão dos de `[10, 15, 20]` que já existem lá.

**Verifique**: `node --check web/app-gestao.js && node --check web/app-metas.js` → exit 0

### Passo 6: escrever o teste

Crie `deploy/test-clientes-publico.sh`, modelado em `deploy/test-loja-vendas.sh`.

Fixture mínima (4 clientes):

| Cliente | Pedidos | Classificação | Última compra |
|---|---|---|---|
| 10 | um de 12 peças | atacado | hoje |
| 11 | três de 2 peças | varejo | hoje |
| 12 | um de 10 peças | atacado | há 90 dias |
| 13 | um de 1 peça | varejo | há 90 dias |

Checks obrigatórios (compare LISTAS de `cliente_id`, nunca só a contagem):

- `?publico=varejo` → exatamente `[11, 13]`
- `?publico=atacado` → exatamente `[10, 12]`
- `?publico=todos` → os 4
- sem o parâmetro → os 4 (padrão é `todos`)
- `?publico=varejo&inativo=1` → exatamente `[13]` — **este é o pedido literal do
  operador** ("inativos de varejo, não de atacado")
- `?publico=atacado&inativo=1` → exatamente `[12]`
- `?recorte=top&n=2&publico=varejo&sort=total_gasto&dir=desc` → só clientes de
  varejo no resultado, no máximo 2
- `?publico=xpto` (valor inválido) → cai em `todos`, responde 200, **não** 500

Deixe no fim do arquivo a prova por mutação:

```bash
# PROVA POR MUTAÇÃO (à mão, fora do CI):
#   em web/api/clientes.php, troque o ramo do 'varejo' por um no-op (comente as 2 linhas).
#   O check "?publico=varejo devolve [11,13]" TEM de falhar (viria [10,11,12,13]).
#   Se continuar verde, o teste está lendo o campo errado — conserte antes de seguir.
```

**Verifique**: `bash deploy/test-clientes-publico.sh` → `TODOS OS CHECKS PASSARAM`
**Verifique a mutação**: aplique, confirme falha, desfaça. Obrigatório.

### Passo 7: pôr no CI

Em `.github/workflows/testes.yml`, no step dos testes shell, acrescente:
```
          bash deploy/test-clientes-publico.sh
```

**Verifique**: `grep -c "test-clientes-publico.sh" .github/workflows/testes.yml` → `1`

## Plano de teste

- **Arquivo novo**: `deploy/test-clientes-publico.sh` com os 8 checks do passo 6.
- **Padrão**: `deploy/test-loja-vendas.sh`.
- **Regressão**: `deploy/test-clientes-atacado.sh` (do plano 184) continua verde —
  ele prova a regra, este prova a composição.

## Critérios de pronto

- [ ] `php -l web/api/clientes.php` → sem erro
- [ ] `node --check web/app-gestao.js && node --check web/app-metas.js` → exit 0
- [ ] `grep -rn "recorte=atacado\|recorte: 'atacado'" web/ deploy/` → nenhum resultado
      **em linha de CÓDIGO**. Comentário que cita o valor antigo como contexto
      histórico é legítimo e deve FICAR — se o grep casar só dentro de um `/* */`,
      `//` ou `#`, o critério está satisfeito. **Não reescreva nem apague
      comentário para o número fechar**: este repositório já registrou dez casos
      de "critério de grep que empurrou o executor a apagar a explicação", e a
      explicação vale mais que o zero.
- [ ] `grep -rn "CLI_ATACADO" web/` → nenhum resultado (mesma ressalva sobre comentário)
- [ ] **`grep -rn "CLI_ATACADO" web/app-gestao.js` tem de dar zero MESMO em
      `fetchTop20`** — há um uso fora dos pontos citados nos passos:
      `const comFiltro = CLI_DE || CLI_ATE || CLI_ATACADO || CLI_INATIVO;`, que
      monta o aviso "você tem filtros ativos". Troque por
      `CLI_PUBLICO !== 'todos'`. `node --check` **não** pega isso: é
      `ReferenceError` só em runtime, e a seção Top 20 quebra na tela sem erro de
      sintaxe. (Achado na execução de 2026-08-06.)
- [ ] `bash deploy/test-clientes-publico.sh` → TODOS OS CHECKS PASSARAM
- [ ] Mutação do passo 6 derruba o check do varejo (testado e desfeito)
- [ ] `bash deploy/test-clientes-atacado.sh` → continua passando, **com o mesmo
      número de checks de antes** (se algum sumiu, você apagou check em vez de
      migrar a chamada)
- [ ] `grep -c "test-clientes-publico.sh" .github/workflows/testes.yml` → 1
- [ ] `git status` sem arquivo fora do escopo
- [ ] Linha do 185 atualizada em `plans/README.md`

## Condições de PARADA

- `ATACADO_MIN_PECAS_PEDIDO` não existe em `web/inc/clientes_db.php` → o plano
  184 não rodou. PARE, execute o 184 primeiro.
- O CTE `pecas` ainda tiver `SUM(i.quantidade) ... GROUP BY p.cliente_id` (forma
  antiga) → idem, PARE.
- A página Metas quebrar ao carregar (o Top clientes vazio ou com erro no
  console) → você mudou o contrato sem migrar `app-metas.js:384`. Volte ao 3d.
- O teste passar com a mutação aplicada.

## Notas de manutenção

- **O que revisar no PR**: se os QUATRO chamadores foram migrados. O que mais
  escapa é o do CSV (`app-gestao.js:682`) e o da página Metas — os dois ficam
  longe do trecho principal e não quebram a tela visivelmente: o CSV sai com o
  público errado e o Top de Metas volta a misturar atacado.
- **Interação futura**: se alguém acrescentar um quarto público (ex.: "PJ"),
  acrescente ao array `$PUBLICOS` do passo 1 — a validação é whitelist, então
  valor não listado cai em `todos` silenciosamente.
- **Deixado de fora de propósito**: o corte de 60 dias do inativo continua fixo.
  Se o operador pedir para separar "inativo de varejo" com outro prazo, é
  parâmetro novo, não mudança deste.
