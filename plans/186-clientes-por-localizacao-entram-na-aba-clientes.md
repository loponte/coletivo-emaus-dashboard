# Plano 186: Clientes por localização entram na aba Clientes

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/api/clientes.php web/app-gestao.js`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: M
- **Risco**: LOW — só acrescenta; nenhum número existente muda
- **Depende de**: `plans/185-top-20-e-inativos-passam-a-ser-de-varejo.md`
  (recomendado, não obrigatório). O 185 introduz o parâmetro `publico`, e o
  filtro de localização deve compor com ele. Se executar antes do 185, os
  passos 2 e 4 ainda funcionam — mas você terá de reconciliar depois.
- **Categoria**: direction (funcionalidade pedida pelo operador)
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

Na reunião de 2026-08-06 o operador insistiu três vezes no mesmo ponto, e a
terceira foi assim:

> — "Eu preciso saber, por exemplo, se eu clicar em um ícone ali, todos os
> clientes do estado de São Paulo ou da cidade de São Paulo, ele tem que
> aparecer pra mim."
> — "O de São Paulo tá em outra área."
> — "**Não, mas tudo aí tem que tá aí. Tem que tá aí em clientes.** Porque aí eu
> tenho um lugar que eu vou buscar."

E deu a cadeia que quer percorrer:

> "Tem que mostrar a cidade; aí quando clicar na cidade mostra os clientes, e em
> cada cliente mostra cada pedido, e quando clicar no pedido mostra cada produto
> de cada pedido."

Depois ele foi ainda mais preciso sobre o que **não** serve:

> — (operador) "aí eu consigo juntar, por exemplo, por estado, tem tantos pedidos"
> — (operador) "**Não, não é tantos pedidos por estado, eu quero saber quem são
> os clientes do estado.**"

Hoje existe um agregado por estado e por cidade, mas ele mostra exatamente o que
o operador recusou (contagem de pedidos e ticket médio), fica na **página Metas**
— não em Clientes —, é **histórico completo** (não respeita período nenhum) e
**não** desce até o cliente.

A boa notícia é que metade do caminho já está construída: a aba Clientes já faz
cliente → pedidos → produtos (`api/clientes.php?pedidos_de=<id>`, drill-down do
plano 062). O que falta é a entrada por estado e cidade, e um filtro que ligue as
duas pontas.

Cobertura do dado, medida em `collector/data/clientes.sqlite`: **100% dos 70.646
pedidos têm estado** preenchido (zero nulos), 27 estados e 2.602 cidades
distintas. SP sozinho tem 25.089 pedidos de 16.403 clientes — por isso a lista de
clientes **precisa** continuar paginada no servidor.

## Estado atual

Arquivos relevantes:

- `web/api/clientes.php` — endpoint da aba Clientes. Já tem: filtro por período,
  busca, paginação, ordenação e o modo drill-down `pedidos_de`.
- `web/app-gestao.js` — a aba. Já desenha a tabela com expansão de pedidos e
  itens.
- `web/api/metas.php:135-151` e `web/app-metas.js:321-355` — onde o agregado por
  estado/cidade vive HOJE. **Não vamos movê-lo nem apagá-lo neste plano** (ver
  "Fora de escopo").

### O drill-down que já existe — `web/api/clientes.php:23-46`

```php
// Modo drilldown (Plano 062, reunião 2026-07-08): pedidos+itens de UM cliente,
// mais recente primeiro. Mutuamente exclusivo com o modo lista/recorte abaixo.
$pedidosDe = (int) ($_GET['pedidos_de'] ?? 0);
if ($pedidosDe > 0) {
  $st = $pdo->prepare("
    SELECT numero, data_criacao, situacao, cancelado, forma_pagamento, forma_envio,
           valor_total, cidade, estado, cupom, utm_campaign, rastreamento
    FROM pedidos WHERE cliente_id = :cid ORDER BY data_criacao DESC
  ");
```

Este modo é o padrão a seguir: um `if` no topo, que responde e sai (`exit`),
antes da montagem da lista. O modo `locais` do passo 1 entra logo abaixo dele.

### O agregado que existe hoje, na página errada — `web/api/metas.php:135-142`

```php
$por_estado = [];
foreach ($pdo->query("
  SELECT estado, AVG(valor_total) AS ticket, SUM(valor_total) AS receita, COUNT(*) AS pedidos
  FROM pedidos WHERE $PAGA AND estado IS NOT NULL AND estado <> ''
  GROUP BY estado ORDER BY pedidos DESC LIMIT 27
") as $r) {
```

Repare: sem `:de`/`:ate`. É histórico completo sempre.

### Onde o filtro entra na lista — `web/api/clientes.php:113-124`

```php
$whereExtra = " WHERE 1=1 ";
if ($busca !== '') {
  if (ctype_digit($busca)) {
    // reunião 2026-07-08: busca única casa nome/email OU número de pedido exato
    $whereExtra .= " AND (c.nome LIKE :busca OR c.email LIKE :busca
                          OR EXISTS (SELECT 1 FROM pedidos pb WHERE pb.cliente_id = c.id AND pb.numero = :buscaNum)) ";
```

### A convenção de data que este plano precisa honrar

Datas vindas do request são validadas por FORMATO antes de qualquer uso e vão
sempre por `bindValue` — `web/api/clientes.php:58-59`:

```php
$de  = trim((string)($_GET['de']  ?? '')); $de  = preg_match('/^\d{4}-\d{2}-\d{2}$/', $de)  ? $de  : null;
$ate = trim((string)($_GET['ate'] ?? '')); $ate = preg_match('/^\d{4}-\d{2}-\d{2}$/', $ate) ? $ate : null;
```

Faça o mesmo com `estado` e `cidade`: eles entram em SQL e vêm do navegador.

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/clientes.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Teste deste plano | `bash deploy/test-clientes-locais.sh` | `TODOS OS CHECKS PASSARAM` |
| Testes que já existem | `bash deploy/test-loja-vendas.sh && bash deploy/test-merge-clientes.sh` | passam |

## Escopo

**Em escopo**:
- `web/api/clientes.php` — modo `locais` + filtros `estado`/`cidade`
- `web/app-gestao.js` — bloco "Por localização" na aba Clientes
- `deploy/test-clientes-locais.sh` (criar)
- `.github/workflows/testes.yml`

**Fora de escopo**:
- `web/api/metas.php` e `web/app-metas.js`. O bloco "Por estado / Por cidade" da
  página Metas **fica onde está**. Ele responde outra pergunta (ticket médio por
  região, para precificação) e tem outro público (`ACCESS['metas']` =
  admin/analitico/loja). Apagá-lo para "não duplicar" tiraria informação de quem
  a usa hoje. Se o operador quiser removê-lo depois de usar a versão nova, é
  decisão dele, em outro plano.
- O drill-down `pedidos_de` — já funciona, não encoste.
- Mapa/visualização geográfica. O operador pediu lista, não mapa.
- Normalizar nome de cidade (a base tem "Sao Paulo" e "São Paulo" como valores
  distintos?). **Investigue no passo 1 e reporte**, mas não normalize neste
  plano — é mudança de dado, não de tela.

## Git

- Branch: `advisor/186-clientes-por-localizacao`
- Mensagem: `Plano 186: clientes por localizacao entram na aba Clientes`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 0: conferir a premissa da cidade duplicada

Antes de escrever código, rode:

```bash
sqlite3 collector/data/clientes.sqlite "
SELECT estado, COUNT(DISTINCT cidade) AS cidades FROM pedidos
WHERE cancelado=0 AND estado<>'' GROUP BY estado ORDER BY cidades DESC LIMIT 5;
SELECT cidade, COUNT(*) FROM pedidos WHERE estado='SP' AND cancelado=0
GROUP BY cidade ORDER BY 2 DESC LIMIT 10;"
```

Olhe a segunda lista. Se aparecerem variantes óbvias do mesmo lugar ("SAO
PAULO", "São Paulo", "sao paulo"), **anote no relatório final** e siga assim
mesmo — a agregação vai usar o valor cru, como a página Metas já faz. Normalizar
é outro plano.

**Verifique**: o comando roda e devolve linhas.

### Passo 1: modo `locais` no endpoint

Em `web/api/clientes.php`, acrescente o bloco abaixo **imediatamente após a linha
que define `$ate`** (hoje a linha 59, a segunda das duas linhas de validação de
data). Não o coloque logo após o bloco `pedidos_de` (linha 46): ali `$de` e `$ate`
ainda não existem, o PHP os trata como `null` **sem erro**, e o período para de
funcionar em silêncio.

As duas linhas que servem de âncora são estas — cole o bloco logo depois delas:

```php
$de  = trim((string)($_GET['de']  ?? '')); $de  = preg_match('/^\d{4}-\d{2}-\d{2}$/', $de)  ? $de  : null;
$ate = trim((string)($_GET['ate'] ?? '')); $ate = preg_match('/^\d{4}-\d{2}-\d{2}$/', $ate) ? $ate : null;
```

O bloco:

```php
/* Plano 186 — modo LOCAIS: a entrada por geografia da aba Clientes.
   Reunião 2026-08-06: "quem são os clientes do estado", e a correção explícita
   do operador — "não é tantos pedidos por estado, eu quero saber QUEM SÃO os
   clientes". Por isso a métrica principal é COUNT(DISTINCT cliente_id), e não
   contagem de pedidos como no bloco equivalente de api/metas.php:135.

   Dois níveis, uma chamada cada: sem `estado` devolve os estados; com `estado`
   devolve as cidades DAQUELE estado. Não devolvemos tudo de uma vez porque a base
   tem 2.602 cidades — o payload único seria maior que a página inteira.

   O período é honrado (api/metas.php ignora, e foi uma das reclamações). Mesma
   validação por formato + bindValue do resto do arquivo. */
if (!empty($_GET['locais'])) {
  $ufFiltro = preg_match('/^[A-Za-z]{2}$/', (string)($_GET['estado'] ?? '')) ? strtoupper($_GET['estado']) : null;
  $p = [':de' => $de, ':ate' => $ate];
  $janela = " AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
              AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate) ";

  if ($ufFiltro === null) {
    $sql = "SELECT p.estado AS chave, NULL AS estado,
                   COUNT(DISTINCT p.cliente_id) AS clientes,
                   COUNT(*) AS pedidos, SUM(p.valor_total) AS receita
            FROM pedidos p
            WHERE p.cancelado = 0 AND p.estado IS NOT NULL AND p.estado <> '' $janela
            GROUP BY p.estado ORDER BY clientes DESC";
  } else {
    $sql = "SELECT p.cidade AS chave, p.estado AS estado,
                   COUNT(DISTINCT p.cliente_id) AS clientes,
                   COUNT(*) AS pedidos, SUM(p.valor_total) AS receita
            FROM pedidos p
            WHERE p.cancelado = 0 AND p.estado = :uf AND p.cidade IS NOT NULL AND p.cidade <> '' $janela
            GROUP BY p.cidade ORDER BY clientes DESC LIMIT 200";
    $p[':uf'] = $ufFiltro;
  }
  $st = $pdo->prepare($sql);
  foreach ($p as $k => $v) $st->bindValue($k, $v, is_null($v) ? PDO::PARAM_NULL : PDO::PARAM_STR);
  $st->execute();
  $linhas = [];
  foreach ($st as $r) {
    $linhas[] = ['chave' => $r['chave'], 'estado' => $r['estado'],
                 'clientes' => (int)$r['clientes'], 'pedidos' => (int)$r['pedidos'],
                 'receita' => (float)$r['receita']];
  }
  json_out(['ok' => true, 'nivel' => $ufFiltro === null ? 'estado' : 'cidade',
            'estado' => $ufFiltro, 'linhas' => $linhas,
            'de' => $de, 'ate' => $ate]);
  exit;
}
```

> ⚠️ Confira a posição antes de seguir:
> `grep -n 'preg_match.*d{4}\|GET\[.locais.\]' web/api/clientes.php`
> As duas linhas de `$de`/`$ate` têm de aparecer com número **menor** que a do
> `$_GET['locais']`. Se a ordem estiver invertida, o período do modo `locais` vira
> `null` em silêncio — sem erro de PHP, sem aviso, e o check do período no passo 5
> é o único que pega.

**Verifique**: `php -l web/api/clientes.php` → sem erro

### Passo 2: filtros `estado` e `cidade` na lista de clientes

São duas edições, e **nesta ordem** — a declaração das variáveis precisa vir
ANTES do bloco que as usa, ou o PHP as trata como `null` e o filtro nunca aplica
(sem erro, sem aviso).

**2a — primeiro as validações de entrada.** Junto das outras (logo depois das
linhas de `$de`/`$ate`, e portanto depois do bloco `locais` do passo 1):

```php
$ufLista     = preg_match('/^[A-Za-z]{2}$/', (string)($_GET['uf'] ?? '')) ? strtoupper($_GET['uf']) : null;
$cidadeLista = trim((string)($_GET['cidade'] ?? '')); $cidadeLista = $cidadeLista !== '' ? $cidadeLista : null;
```

> `cidade` é texto livre (nome de cidade tem acento, espaço e hífen), então não
> dá para validar por regex estreita — ela vai **sempre** por `bindValue`, nunca
> concatenada. É o mesmo tratamento que `:busca` já recebe neste arquivo.

**2b — depois o filtro**, junto dos outros (no bloco do `$whereExtra`, perto de
onde o `publico` e o `inativo` entram):

```php
/* Plano 186 — recorte geográfico da LISTA. É o que liga a tabela de localização
   à tabela de clientes: clicar numa cidade seta estes dois parâmetros.
   O critério é "tem pedido entregue ali", não "o cadastro diz que mora ali": o
   EXISTS olha `pedidos`, a mesma fonte da agregação do modo `locais` acima. Usar
   `clientes.cidade` (o cadastro) daria números diferentes dos da tabela de cima,
   e duas contagens divergentes na mesma tela é o defeito que o plano 160 já
   teve de consertar nesta aba. */
if ($ufLista !== null || $cidadeLista !== null) {
  $whereExtra .= " AND EXISTS (SELECT 1 FROM pedidos pg WHERE pg.cliente_id = c.id AND pg.cancelado = 0 ";
  if ($ufLista !== null)     { $whereExtra .= " AND pg.estado = :ufl "; $params[':ufl'] = $ufLista; }
  if ($cidadeLista !== null) { $whereExtra .= " AND pg.cidade = :cidl "; $params[':cidl'] = $cidadeLista; }
  $whereExtra .= " ) ";
}
```

**Verifique a ordem**:
`grep -n 'ufLista\s*=\|ufLista !== null' web/api/clientes.php` → a linha da
**atribuição** tem de ter número **menor** que a do `if`.

Acrescente ao payload de resposta (perto da linha 222), para o front saber o que
está filtrando:

```php
          'local' => ['uf' => $ufLista, 'cidade' => $cidadeLista],
```

**Verifique**: `php -l web/api/clientes.php` → sem erro
**Verifique**: `grep -c "bindValue" web/api/clientes.php` → ≥ 4 (nenhum parâmetro
novo foi concatenado direto no SQL)

### Passo 3: o bloco "Por localização" na aba

Em `web/app-gestao.js`, dentro de `renderClientes()`, acrescente um card **entre**
a faixa de totais e a tabela de clientes (ou seja, depois do `<p id="cli-criterio">`
e antes do `card` que contém `cli-table`):

```js
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="map-pin" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Por localização</h3>
        <span class="text-[12px] text-slate-500">· clique num estado para ver as cidades, e numa cidade para filtrar os clientes abaixo</span>
      </div>
      <div id="cli-locais"></div>
    </div>
```

Estado novo, junto das outras variáveis da aba (perto da linha 212):

```js
let LOC_ROWS = [];          // linhas do nível corrente (estados ou cidades)
let LOC_UF_ABERTA = null;   // UF expandida — só uma por vez, idioma de CLI_EXPANDED
let LOC_CIDADES = [];       // cidades da UF aberta
let CLI_UF = null;          // filtro geográfico aplicado À LISTA
let CLI_CIDADE = null;
```

E as funções:

```js
/* Plano 186. Duas chamadas rasas em vez de uma árvore inteira: a base tem 2.602
   cidades e mandar todas de uma vez seria payload maior que a página. O período
   e o público da lista NÃO entram aqui de propósito — esta tabela é o mapa da
   base, e ela precisa continuar mostrando um estado mesmo quando o filtro atual
   deixou a lista vazia. Se um dia isso confundir, a saída é anotar na tela, não
   sincronizar os dois. */
async function fetchLocais(uf) {
  const qs = new URLSearchParams({ locais: '1' });
  if (uf) qs.set('estado', uf);
  if (CLI_DE) qs.set('de', CLI_DE);
  if (CLI_ATE) qs.set('ate', CLI_ATE);
  const j = await fetch('api/clientes.php?' + qs.toString(), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  return (j && j.ok) ? j.linhas : [];
}

function drawLocais() { /* desenha LOC_ROWS; ver a forma abaixo */ }
```

`drawLocais()` desenha uma tabela com as colunas **Estado · Clientes · Pedidos ·
Faturamento**, ordenada por clientes (é a métrica que o operador pediu). Cada
linha é clicável:

- clicar num **estado** → `LOC_UF_ABERTA = uf`, busca as cidades e as desenha
  numa linha expandida logo abaixo (mesmo idioma visual do drill-down de pedidos,
  `web/app-gestao.js:510-511`: `<tr class="bg-ink-700/20"><td colspan="4">…`);
- clicar numa **cidade** → seta `CLI_UF` e `CLI_CIDADE`, volta `CLI_PAGE = 1`,
  chama `fetchClientes()` e rola até a tabela de clientes
  (`$('cli-table').scrollIntoView({ behavior: 'smooth', block: 'start' })`).

Quando há filtro geográfico ativo, desenhe acima da tabela de clientes um chip
removível, derivado do estado (nunca texto fixo):

```js
  const chipLocal = (CLI_UF || CLI_CIDADE)
    /* SEM esc() aqui: gesTag() já escapa o texto internamente (ver app-shared.js).
       Escapar duas vezes faz "Santa Bárbara D'Oeste" — 88 pedidos na base, mais
       "Dias D'Ávila", "Pingo-D'Água" e outras — aparecer como
       "Santa Bárbara D&#39;Oeste" na tela. (Achado na execução de 2026-08-06.) */
    ? `<button id="cli-local-limpar" class="cursor-pointer" title="Remover o filtro de local">
         ${gesTag(`${CLI_CIDADE || CLI_UF} ✕`, C.blue)}</button>`
    : '';
```

com o handler que zera `CLI_UF`/`CLI_CIDADE` e refaz `fetchClientes()`.

Em `fetchClientes()` (linha ~240), acrescente os dois parâmetros:

```js
  if (CLI_UF) qs.set('uf', CLI_UF);
  if (CLI_CIDADE) qs.set('cidade', CLI_CIDADE);
```

E o mesmo no export CSV (`web/app-gestao.js:682`), senão o arquivo baixado ignora
o filtro que está na tela — defeito que esta aba já teve antes (ver o aviso do
Top 20 em `web/app-gestao.js:457-462`).

Chame `fetchLocais()` no fim de `renderClientes()`, junto de `fetchTop20()`.

**Verifique**: `node --check web/app-gestao.js` → exit 0

### Passo 4: o período do card refaz a tabela de locais

Em `desenhaCliPeriodo()` → `periodoBind(...).onChange` (linha ~431), depois de
`fetchClientes()`, acrescente `fetchLocais().then((r) => { LOC_ROWS = r; LOC_UF_ABERTA = null; drawLocais(); });`
— senão trocar o período muda a lista e deixa a tabela de estados com o número
velho na tela, lado a lado.

**Verifique**: `node --check web/app-gestao.js` → exit 0

### Passo 5: escrever o teste

Crie `deploy/test-clientes-locais.sh`, modelado em `deploy/test-loja-vendas.sh`.

Fixture: 3 clientes, 4 pedidos.

| Pedido | Cliente | UF | Cidade | Data | Cancelado |
|---|---|---|---|---|---|
| 1 | 10 | SP | São Paulo | hoje | não |
| 2 | 10 | SP | São Paulo | hoje | não |
| 3 | 11 | SP | Campinas | hoje | não |
| 4 | 12 | RJ | Rio de Janeiro | há 400 dias | não |
| 5 | 13 | SP | São Paulo | hoje | **sim** |

Checks obrigatórios:

- `?locais=1` → nível `estado`; SP com **`clientes: 2`** (não 3 — o cliente 10 tem
  dois pedidos e não pode contar duas vezes; é o `COUNT(DISTINCT cliente_id)`)
- `?locais=1` → SP com `pedidos: 3` (os dois do cliente 10 + o do 11; o cancelado
  fica de fora)
- `?locais=1` → o cliente 13, que só tem pedido cancelado, **não** aparece na
  contagem de SP
- `?locais=1&estado=SP` → nível `cidade`, com "São Paulo" e "Campinas"
- `?locais=1&estado=RJ` → só "Rio de Janeiro"
- `?locais=1&de=<hoje>&ate=<hoje>` → **RJ não aparece** (o pedido dele é de 400
  dias atrás). Este é o check que prova que o período é honrado — a versão da
  página Metas falha exatamente aqui.
- `?uf=SP` na lista → devolve os clientes 10 e 11, **não** o 12
- `?cidade=Campinas` na lista → devolve só o cliente 11
- `?uf=1` (formato inválido — **não** use `XX`, que casa a regex de 2 letras e vira
  um filtro real com resultado vazio, comportamento diferente) → ignorado, responde
  200 e devolve a lista completa
- `?estado=' OR 1=1 --` no modo locais → responde 200 sem erro e **sem** vazar
  outros estados (prova que a validação por regex + bindValue segura)

Prova por mutação no fim do arquivo:

```bash
# PROVA POR MUTAÇÃO (à mão, fora do CI):
#  1) troque COUNT(DISTINCT p.cliente_id) por COUNT(p.cliente_id) no modo locais:
#     o check "SP tem 2 clientes" TEM de falhar (viria 3).
#  2) remova o "$janela" do SQL de estados:
#     o check "com periodo=hoje, RJ nao aparece" TEM de falhar.
# Se os dois continuarem verdes, o teste não está exercitando o endpoint.
```

**Verifique**: `bash deploy/test-clientes-locais.sh` → `TODOS OS CHECKS PASSARAM`
**Verifique as duas mutações**: aplique cada uma, confirme a falha, desfaça.

### Passo 6: pôr no CI

Em `.github/workflows/testes.yml`, no step dos testes shell, acrescente:
```
          bash deploy/test-clientes-locais.sh
```

**Verifique**: `grep -c "test-clientes-locais.sh" .github/workflows/testes.yml` → `1`

## Plano de teste

- **Arquivo novo**: `deploy/test-clientes-locais.sh` com os 10 checks do passo 5.
- **Padrão**: `deploy/test-loja-vendas.sh`.
- **O caso que mais importa**: `COUNT(DISTINCT cliente_id)`. O operador rejeitou
  explicitamente a contagem de pedidos; um teste que só confira `pedidos` passaria
  com a métrica errada na tela.

## Critérios de pronto

- [ ] `php -l web/api/clientes.php` → sem erro
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `bash deploy/test-clientes-locais.sh` → TODOS OS CHECKS PASSARAM
- [ ] As duas mutações do passo 5 derrubam os checks correspondentes (testado e desfeito)
- [ ] `grep -c "test-clientes-locais.sh" .github/workflows/testes.yml` → 1
- [ ] `bash deploy/test-loja-vendas.sh` e `bash deploy/test-merge-clientes.sh` → passam
- [ ] `web/api/metas.php` e `web/app-metas.js` **não** foram modificados (`git status`)
- [ ] Clicando estado → cidade → cliente → pedido, os produtos aparecem (confira
      no navegador com `php -S localhost:8100 -t web`; a cadeia inteira é o
      pedido literal do operador)
- [ ] Linha do 186 atualizada em `plans/README.md`

## Condições de PARADA

- `$de`/`$ate` estiverem indefinidos no ponto onde você colou o bloco `locais`
  (o PHP não erra, só trata como `null`, e o período para de funcionar em
  silêncio). Confira rodando o check do período do passo 5 **antes** de seguir.
- A tabela de estados mostrar número diferente do que a lista devolve para a
  mesma UF. Significa que um dos dois está olhando `clientes.estado` (cadastro) e
  o outro `pedidos.estado` (entrega). Os DOIS têm de olhar `pedidos`.
- O check de SQL injection do passo 5 devolver 500 ou vazar outros estados.
- A aba ficar visivelmente lenta com a base real (>2 s para desenhar). Meça com
  `time curl` no endpoint antes de culpar o front, e reporte o número.

## Notas de manutenção

- **O que revisar no PR**: (1) `COUNT(DISTINCT cliente_id)` — é a métrica que o
  operador pediu, e trocar por `COUNT(*)` é o erro mais fácil de cometer e o mais
  difícil de ver; (2) se `cidade` vai por `bindValue` em todos os caminhos.
- **Duplicação consciente**: a página Metas continua com o próprio agregado por
  estado/cidade. São perguntas diferentes (ticket médio × quem são os clientes) e
  públicos diferentes. Se um dia convergirem, o lugar de unificar é um helper em
  `web/inc/clientes_db.php`, não copiar SQL.
- **Se a base crescer**: as duas queries do modo `locais` varrem `pedidos`
  filtrando por `estado`. Só existe índice em `cliente_id`, `data_criacao` e
  `cancelado` (`collector/clientes_db.py`). Se passar de ~2 s, o próximo passo é
  `CREATE INDEX idx_pedidos_uf ON pedidos(estado, cidade)` — **não** cachear.
- **Cidade duplicada por grafia**: se o passo 0 revelou variantes, elas aparecem
  como cidades separadas. Normalizar é plano próprio, e mexe em dado, não em tela.
