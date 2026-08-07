# Plan 205: As sugestões por correlação param de estourar o tempo do PHP

> **Executor instructions**: Siga este plano passo a passo. Rode TODOS os comandos de
> verificação e confirme o resultado esperado antes de passar ao próximo passo. Se
> qualquer condição da seção "STOP conditions" acontecer, PARE e reporte — não
> improvise. Ao terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 461706b..HEAD -- web/api/correlacao.php`
> Se o arquivo mudou desde que este plano foi escrito, compare os trechos de
> "Estado atual" com o código vivo antes de prosseguir; se não baterem, trate como
> STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: MED (muda quais sugestões aparecem para clientes de histórico longo)
- **Depends on**: none
- **Category**: perf (bug de indisponibilidade na prática)
- **Planned at**: commit `461706b`, 2026-08-07

## Why this matters

Na aba **Gestão → Clientes**, clicar numa linha de cliente dispara
`api/correlacao.php?cliente=<id>` (`web/app-gestao.js:309` e `:716`) para montar o bloco
"Sugestões para este cliente".

Esse endpoint roda **uma query pesada por produto distinto que o cliente já comprou**, e
cada uma dessas queries re-materializa do zero o CTE `cp`, que é um `DISTINCT` sobre o
join `pedidos ⋈ pedido_itens` (144.491 linhas). Sem teto e sem cache.

Medido no banco real (49.324 clientes, 70.688 pedidos, 144.491 itens):

| produtos distintos do cliente | tempo de SQLite |
|---|---|
| 1 (mediana) | 0,20 s |
| 7 (p95) | 1,22 s |
| 20 | 3,54 s |
| **423 (máximo real da base — cliente `13778108`)** | **~76 s** |

Em hospedagem compartilhada o `max_execution_time` padrão é 30 s. Ou seja: para os
clientes de histórico mais longo — justamente os mais valiosos, os que o vendedor mais
abre — a sugestão **não fica lenta, ela falha**, e a tela mostra "Não consegui carregar
as sugestões agora." sem dizer que foi timeout.

Depois deste plano o pior caso passa a ser limitado e previsível (~3,5 s), sem mudar
nada para a mediana dos clientes.

## A decisão de desenho, e por que ela é esta

Existem dois consertos possíveis:

- **(A) limitar quantos produtos-base entram na correlação** — 3 linhas, risco baixo;
- **(B) reescrever tudo como uma query única** com `PARTITION BY` — ~30 linhas de SQL,
  reproduz a semântica exata, exige teste de equivalência.

**Este plano faz (A).** Motivo: (A) elimina o defeito que o operador sente (a tela que
falha) com um diff pequeno e sem risco de reordenar sugestões por engano; (B) é
otimização que mexe em número de tela e pode esperar até alguém provar que precisa.
O caminho de upgrade fica anotado no código.

Uma sutileza que **não** pode ser perdida: `$jaTem` tem **dois** papéis no código atual —
é a lista de produtos-base da correlação **e** a lista do que nunca deve ser sugerido de
volta. Limitar a 20 sem separar os papéis faria o 21º produto do cliente virar sugestão
para ele mesmo. Por isso o plano cria **duas** listas.

## Current state

### Arquivo

- `web/api/correlacao.php` — endpoint de correlação. Modo `?produto=` (linhas 82-108) e
  modo `?cliente=` (linhas 110-140).

### O CTE compartilhado — `web/api/correlacao.php:35-42`

```php
$CTE = "
WITH cp AS (
  SELECT DISTINCT p.cliente_id AS cid, i.nome_produto AS prod
  FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
  WHERE p.cancelado = 0 AND p.cliente_id IS NOT NULL
    AND i.nome_produto IS NOT NULL AND i.nome_produto <> ''
),
tot AS (SELECT COUNT(DISTINCT cid) AS n FROM cp),
pop AS (SELECT prod, COUNT(*) AS base FROM cp GROUP BY prod)
";
```

`EXPLAIN QUERY PLAN` confirma `MATERIALIZE cp` + `SCAN cp` para `pop` + duas subqueries
escalares que re-varrem `cp`. Isso acontece **por chamada**.

### O laço que multiplica — `web/api/correlacao.php:110-132`

```php
if ($clienteAlvo !== null && $clienteAlvo > 0) {
  $stO = $pdo->prepare($CTE . "SELECT DISTINCT prod FROM cp WHERE cid = :cid ORDER BY prod");
  $stO->bindValue(':cid', $clienteAlvo, PDO::PARAM_INT);
  $stO->execute();
  $jaTem = array_column($stO->fetchAll(), 'prod');

  /* Corre a correlação a partir de CADA produto que o cliente já tem (era o pedido
     literal: "oferece pra ele a Redemption, que ele não tem"), soma o lift por
     candidato através dos produtos-base para ORDENAR, mas exibe os números do PAR
     individual mais forte (maior lift) — é o que sustenta a frase "X de quem levou
     Y também levou esta". Nunca sugere de volta algo que o cliente já tem. */
  $soma = [];
  $origem = [];
  foreach ($jaTem as $prod) {
    foreach (correlacao_sugestoes($pdo, $CTE, $prod) as $s) {
      if (in_array($s['produto'], $jaTem, true)) continue;
      $soma[$s['produto']] = ($soma[$s['produto']] ?? 0) + $s['lift'];
      ...
```

Repare: `$stO` roda o CTE inteiro **só** para listar os produtos do cliente — informação
que sai muito mais barato de `pedidos ⋈ pedido_itens` filtrado por `cliente_id`, que tem
índice (`idx_pedidos_cliente` + `idx_itens_pedido`).

### Constantes que o código usa — `web/inc/clientes_db.php:61-62`

```php
const CORRELACAO_MIN_BASE   = 30;
const CORRELACAO_MIN_JUNTOS = 10;
```

### Convenções do repositório

- Limiar que decide o que aparece na tela vive como **constante nomeada em
  `web/inc/clientes_db.php`**, com um comentário que traz a medição e o porquê — nunca
  como número solto no meio do código. Veja `CORRELACAO_MIN_BASE` (`:44-62`) e
  `ATACADO_MIN_PECAS_PEDIDO` (`:28-45`) como exemplares. Siga isso.
- Atalho deliberado leva comentário `ponytail:` nomeando o teto e o caminho de upgrade.
  Exemplo no repo: `deploy/deploy-clientes-db.sh:17-21`.

## Commands you will need

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/correlacao.php && php -l web/inc/clientes_db.php` | `No syntax errors detected` (2×) |
| Teste de correlação | `bash deploy/test-correlacao.sh` | `0 falhas` |

## Scope

**Em escopo**:
- `web/api/correlacao.php`
- `web/inc/clientes_db.php` (só para acrescentar a constante nova)
- `deploy/test-correlacao.sh` (acrescentar checks)
- `plans/README.md` (linha de status)

**Fora de escopo** (NÃO toque):
- `correlacao_sugestoes()` (`:47-77`) — a função em si está correta; o defeito é
  quantas vezes ela é chamada.
- O modo `?produto=` (`:82-108`) — outro caminho, outro achado.
- O CTE `$CTE` (`:35-42`) e o comentário das linhas 33-34 (`"O DISTINCT de cp é
  load-bearing (...) Não remova para simplificar"`) — deixe exatamente como está.
- `web/app-gestao.js` — nenhuma mudança de front neste plano.
- Os valores de `CORRELACAO_MIN_BASE` / `CORRELACAO_MIN_JUNTOS`.

## Git workflow

- Branch: `advisor/205-correlacao-com-teto`
- Um commit por passo. Estilo: `plano 205: <o que mudou>`.
- NÃO faça push nem abra PR a menos que o operador peça.

## Steps

### Step 1: criar a constante do teto

Em `web/inc/clientes_db.php`, logo após `CORRELACAO_MIN_JUNTOS` (linha 62), acrescente:

```php
/* Quantos produtos do cliente entram como BASE da correlação (plano 205).
 *
 * `api/correlacao.php?cliente=` roda uma query com o CTE `cp` (DISTINCT sobre
 * pedidos ⋈ pedido_itens, 144.491 linhas) POR produto que o cliente já comprou.
 * Medido no banco real: 1 produto = 0,20 s · 7 (p95) = 1,22 s · 20 = 3,54 s ·
 * 423 (o máximo da base, cliente 13778108) = ~76 s — acima do max_execution_time
 * de 30 s da hospedagem compartilhada. Ou seja, para o cliente de histórico mais
 * longo a sugestão não ficava lenta, ela FALHAVA.
 *
 * 20 porque é onde o pior caso cabe folgado no limite de tempo (3,5 s medidos) e
 * porque a mediana de produtos por cliente é 1 e o p95 é 7 — na prática o teto não
 * encosta em 95% dos clientes. As bases escolhidas são as de compra MAIS RECENTE:
 * sugestão a partir do que a pessoa comprou agora é mais defensável que a partir do
 * que ela comprou em 2021.
 *
 * ⚠️ Este teto NÃO vale para a lista de exclusão: o que o cliente já tem continua
 * sendo lido INTEIRO, senão o 21º produto dele viraria sugestão para ele mesmo. */
const CORRELACAO_MAX_BASES = 20;
```

**Verify**: `php -l web/inc/clientes_db.php` → `No syntax errors detected`.
E `grep -c "CORRELACAO_MAX_BASES" web/inc/clientes_db.php` → **1 ou mais**.

### Step 2: separar as duas listas e aplicar o teto

Em `web/api/correlacao.php`, substitua o bloco das linhas 111-114 (o `$stO` e o
`$jaTem`) por **duas** consultas. Nenhuma delas usa `$CTE` — as duas vão direto às
tabelas com índice:

```php
  /* Plano 205 — DUAS listas, de propósito, porque `$jaTem` tinha dois papéis:
       $jaTem  -> tudo que o cliente já comprou. Serve para NUNCA sugerir de volta.
                  Continua INTEIRO: cortá-lo faria o 21º produto dele virar sugestão
                  para ele mesmo.
       $bases  -> os CORRELACAO_MAX_BASES produtos de compra mais recente. São os
                  únicos que rodam a correlação, que é a parte cara (uma
                  materialização do CTE `cp`, 144k linhas, POR base).
     As duas saem direto de pedidos ⋈ pedido_itens filtrado por cliente_id, que usa
     idx_pedidos_cliente + idx_itens_pedido — muito mais barato que o `$CTE` que
     estava aqui, e que varria a base inteira só para listar o que UMA pessoa comprou.

     ponytail: teto fixo. Se um dia a sugestão precisar considerar o histórico inteiro
     de um cliente de 400 produtos, o caminho é reescrever o laço abaixo como UMA query
     com ROW_NUMBER() OVER (PARTITION BY produto_base ORDER BY lift DESC, juntos DESC)
     — aí o CTE materializa uma vez só. Não foi feito agora porque mexeria na ordem
     das sugestões que já estão na tela. */
  $sqlProdutosDoCliente = "
    SELECT i.nome_produto AS prod, MAX(p.data_criacao) AS ult
    FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
    WHERE p.cliente_id = :cid AND p.cancelado = 0
      AND i.nome_produto IS NOT NULL AND i.nome_produto <> ''
    GROUP BY i.nome_produto
  ";

  $stO = $pdo->prepare($sqlProdutosDoCliente . " ORDER BY prod");
  $stO->bindValue(':cid', $clienteAlvo, PDO::PARAM_INT);
  $stO->execute();
  $jaTem = array_column($stO->fetchAll(), 'prod');

  $stB = $pdo->prepare($sqlProdutosDoCliente . " ORDER BY ult DESC, prod LIMIT " . CORRELACAO_MAX_BASES);
  $stB->bindValue(':cid', $clienteAlvo, PDO::PARAM_INT);
  $stB->execute();
  $bases = array_column($stB->fetchAll(), 'prod');
```

⚠️ `CORRELACAO_MAX_BASES` é `int` vindo de constante do código, nunca de request —
interpolar no `LIMIT` é seguro e é o mesmo idioma do `LIMIT $n` de
`api/clientes.php:306`. Não transforme em `bindValue` (PDO/SQLite não aceita parâmetro
em `LIMIT` em todos os casos).

Depois, no laço (linha ~123), troque **apenas** o que é iterado — o filtro de exclusão
continua olhando `$jaTem`:

```php
  foreach ($bases as $prod) {
    foreach (correlacao_sugestoes($pdo, $CTE, $prod) as $s) {
      if (in_array($s['produto'], $jaTem, true)) continue;
```

E na resposta (linha ~138), continue devolvendo `$jaTem` (é o que o cliente tem, e é o
que o front espera):

```php
  json_out(['ok' => true, 'ja_tem' => $jaTem, 'sugestoes' => $sugestoes]);
```

**Verify**: `php -l web/api/correlacao.php` → `No syntax errors detected`.
E os três greps, todos devem dar **1 ou mais**:
```
grep -c 'foreach ($bases as $prod)' web/api/correlacao.php
grep -c "in_array(\$s\['produto'\], \$jaTem, true)" web/api/correlacao.php
grep -c "CORRELACAO_MAX_BASES" web/api/correlacao.php
```

### Step 3: provar as duas propriedades no teste

Em `deploy/test-correlacao.sh`, acrescente checks para as **duas** coisas que este plano
promete. Abra o arquivo primeiro e siga o `check()` e o formato de fixture dele.

**Check 1 — o teto é aplicado.** Monte um cliente com **mais** de
`CORRELACAO_MAX_BASES` produtos distintos (use 22, para folga) e confirme que o endpoint
responde. Como a fixture do teste é pequena e rápida, o que se prova aqui não é tempo — é
que o corte acontece. Prove pelo efeito observável: monte a fixture de modo que o
produto MAIS ANTIGO do cliente seja o único correlacionado a um candidato exclusivo
`SÓ-DO-ANTIGO`, e confirme que `SÓ-DO-ANTIGO` **não** aparece em `sugestoes` (porque a
base antiga ficou fora do corte de 20 mais recentes).

**Check 2 — a exclusão continua completa (o defeito que o teto quase criou).** No mesmo
cliente, confirme que **nenhum** dos 22 produtos que ele já tem aparece em `sugestoes`,
inclusive os que ficaram fora das 20 bases. Concretamente:
```
para cada p em ja_tem:  assert p NÃO está em [s.produto for s in sugestoes]
```
Este é o check que pega o erro de alguém "simplificar" as duas listas de volta em uma.

**PROVA POR MUTAÇÃO (obrigatória)**: troque `$jaTem` por `$bases` no `in_array` do
filtro de exclusão, rode `bash deploy/test-correlacao.sh` e confirme que o **check 2
falha**. Depois restaure e confirme `0 falhas`. Registre no cabeçalho do arquivo de
teste o que a mutação quebrou.

**Verify**: `bash deploy/test-correlacao.sh` → `0 falhas`, exit 0.

## Test plan

- **Alterado**: `deploy/test-correlacao.sh` — 1 cliente de 22 produtos na fixture, os 2
  checks do Step 3, prova por mutação registrada no cabeçalho.
- **Molde estrutural**: o próprio arquivo (é o teste do plano 189).
- **Regressões que estes checks pegam**: alguém remover o teto e o timeout voltar;
  alguém unificar `$jaTem` e `$bases` e passar a sugerir ao cliente o que ele já tem.

## Done criteria

Todos devem valer:

- [ ] `php -l web/api/correlacao.php` → `No syntax errors detected`
- [ ] `php -l web/inc/clientes_db.php` → `No syntax errors detected`
- [ ] `bash deploy/test-correlacao.sh` → `0 falhas`
- [ ] A prova por mutação foi feita e está registrada no cabeçalho do teste
- [ ] `grep -c "\$CTE . \"SELECT DISTINCT prod FROM cp WHERE cid" web/api/correlacao.php` → `0`
      (o `$stO` não usa mais o CTE caro)
- [ ] `bash deploy/test-clientes-locais.sh` → `0 falhas` (nada vizinho quebrou)
- [ ] `git status --short` não lista nenhum arquivo fora do escopo declarado
- [ ] Linha de status deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- Os trechos de "Estado atual" não baterem com o código vivo.
- O `$jaTem` novo devolver uma lista **diferente** do `$jaTem` antigo para o mesmo
  cliente.

  ✅ **O autor do plano já provou a equivalência contra o banco real** — você não
  precisa refazer, mas se o seu resultado contradisser o abaixo, isso É a STOP
  condition. Medido em 3 clientes de perfis diferentes, comparando contagem de produtos
  e soma dos comprimentos dos nomes:

  | cliente | via CTE `cp` (antigo) | direto de `pedidos ⋈ pedido_itens` (novo) |
  |---|---|---|
  | 13778108 (o de 423 produtos) | `423 \| 10716` | `423 \| 10716` |
  | 35248056 | `42 \| 1030` | `42 \| 1030` |
  | 94394862 | `1 \| 31` | `1 \| 31` |

  São equivalentes porque `cp` é `DISTINCT cliente_id, nome_produto` sobre exatamente o
  mesmo join e os mesmos filtros — o `GROUP BY i.nome_produto` filtrado por `cliente_id`
  produz o mesmo conjunto, só sem varrer a base inteira.
- A prova por mutação **não** fizer o check 2 falhar.
- Você concluir que precisa mexer em `correlacao_sugestoes()` ou no `$CTE`.
- Você se pegar querendo implementar a opção (B) (query única com `PARTITION BY`).
  Ela está deliberadamente fora deste plano; se você acha que (A) não resolve, reporte
  o motivo em vez de trocar de abordagem.

## Maintenance notes

- **Mudança de comportamento a declarar no PR**: para clientes com mais de 20 produtos
  distintos (1.162 clientes na base, 2,4%), as sugestões passam a sair só dos 20
  produtos de compra mais recente. Para os outros 97,6%, nada muda.
- **O que o revisor deve olhar**: (a) que `$jaTem` continua sendo a lista COMPLETA e é
  ela que alimenta o `in_array` de exclusão; (b) que o comentário `ponytail:` com o
  caminho de upgrade sobreviveu; (c) que o modo `?produto=` não foi tocado.
- **Achado relacionado, deliberadamente fora**: `api/correlacao.php:87-97` devolve a
  lista COMPLETA de compradores (id + nome) no modo `?produto=`, e o front
  (`app-gestao.js:1322`) usa só `.length`. Para `CAMISETA METANOIA OFF WHITE` são 1.325
  nomes de clientes — ~40 KB de PII trafegados para renderizar um número. Conserto é
  `COUNT(*)` por padrão e a lista só sob demanda. Vale um plano próprio; tem componente
  de privacidade, não só de performance.
- **Interage com o plano 206**, que tira a serialização por lock de sessão. Os dois
  atacam a mesma latência percebida por lados diferentes e não conflitam.
