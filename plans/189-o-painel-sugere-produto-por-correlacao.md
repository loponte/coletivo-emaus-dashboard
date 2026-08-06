# Plano 189: O painel sugere produto por correlação de compra

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/api/clientes.php web/app-gestao.js web/inc/clientes_db.php`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P2
- **Esforço**: L
- **Risco**: MED — funcionalidade nova; o risco real é sugerir bobagem com ar de
  autoridade, e o passo 1 existe para impedir isso
- **Depende de**: `plans/184-atacado-passa-a-ser-10-pecas-num-pedido-so.md`
  (recomendado — a tela de cliente mostra o recorte de público) e
  `plans/186-clientes-por-localizacao-entram-na-aba-clientes.md` (recomendado —
  o mesmo padrão de bloco expansível na aba Clientes)
- **Categoria**: direction
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

Foi o assunto que abriu a reunião de 2026-08-06. O operador:

> "Se a gente pega um produto e, quando você clica nele, abre um benchmark que
> mostra os clientes que já compraram esse produto — e a máquina sugerir produtos
> parecidos com esse que esse cliente não tem."

E rejeitou explicitamente a abordagem por valor:

> — (dev) "Porque a parte do ticket é mais fácil..."
> — **"Não, não precisa. Porque, tipo assim, se o cara compra R$ 400, a camiseta
> custa R$ 100, a máquina só vai entender que tem que oferecer coisa a mais que
> R$ 400 pra ele."**
> — (dev) "É tipo correlação dos produtos?"
> — **"Isso."**

E deu o exemplo concreto, com nomes de peça:

> "Ah, o cara comprou Metanoide. Aí eu tenho o quê? Eu tenho o Redemption. Vamos
> imaginar que esse cliente (...) a própria máquina fala pra mim assim: oferece
> pra ele a Redemption, que ele não tem."

Ele também definiu a **ordem**: primeiro fechar a parte de clientes, depois isto.

> "Primeiro passo, velho: pegar os clientes de geral (top 10, top 20, inativo).
> Matou isso aí, deixou redondo, é entender o que esse cliente já comprou."

Por isso este plano é o último do lote do briefing.

### A dúvida que travou a conversa — e a resposta medida

O dev levantou a objeção certa: *"como é que eu vou fazer pra ele associar essa
camiseta com a Redemption? Porque ali pra ele é só o número"* — e cogitou pôr uma
IA para olhar a estampa. **Não precisa.** A associação não sai da imagem, sai de
quem comprou junto. Medido no banco real (`collector/data/clientes.sqlite`):

- 144.429 itens de pedido, 35.460 clientes com compra
- **17.050 clientes compraram 2 ou mais produtos distintos** — é a base da
  correlação
- a consulta completa roda em **0,15 s**

E a escolha de como ranquear muda tudo. Para o produto mais vendido da loja
(CAMISETA METANOIA OFF WHITE, 1.324 compradores — a "Metanoide" que o operador
citou):

| Ordenado por nº de compradores juntos | Ordenado por afinidade (lift) |
|---|---|
| JESUS IS KING (67 juntos, base 676) | FEMININA ZION (16 juntos, **11,0×**) |
| FEETS DARK (65 juntos, base 299) | KING OF MY HEART (14 juntos, **11,0×**) |
| TRINITY (65 juntos, base 751) | CREIO LOGO EXISTO! (14 juntos, **10,1×**) |

A coluna da esquerda é inútil: ela devolve os campeões de venda para **qualquer**
produto que você clicar — "sugira o mais vendido" não é sugestão. A da direita
diz algo de verdade: quem levou Metanoia tem **11 vezes mais chance** de ter
levado a Zion do que um cliente qualquer.

**Por isso este plano usa lift, com piso duplo.** Sem piso, lift premia produto
que 3 pessoas compraram; com piso de 30 compradores no total e 10 em comum, o
número para de ser ruído.

### O limite honesto

Dos 3.440 produtos com venda, **1.566 têm menos de 10 compradores**. Para esses,
a resposta certa da tela é **"ainda não dá para sugerir"** — e não uma lista
fraca com cara de recomendação. O passo 4 trata isso explicitamente.

## Estado atual

- `web/api/clientes.php` — endpoint da aba Clientes; já tem o drill-down
  `pedidos_de` que mostra os produtos de cada pedido de um cliente.
- `web/app-gestao.js` — abas Clientes e Produtos.
- `web/inc/clientes_db.php` — conexão + constantes de regra.
- Não existe hoje **nenhum** código de correlação, recomendação ou "quem comprou
  também levou" no repositório. Confirme com:
  `grep -rn "correlac\|recomend\|também levou" web/ collector/` → nada relevante.

### O schema que sustenta isso

```sql
CREATE TABLE pedido_itens (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  pedido_numero  INTEGER NOT NULL,
  sku            TEXT,
  nome_produto   TEXT,
  quantidade     REAL NOT NULL DEFAULT 0
, preco_venda REAL, preco_subtotal REAL, produto_id INTEGER);
CREATE INDEX idx_itens_pedido ON pedido_itens(pedido_numero);
CREATE INDEX idx_itens_sku    ON pedido_itens(sku);
```

### A chave de agrupamento — decidida por medição, não por preferência

Um produto tem uma linha por **variação de tamanho**. Para correlacionar, as
variações precisam virar um produto só. Três candidatos, medidos no banco real:

| Chave | Distintos | Serve? |
|---|---|---|
| `sku` | 9.869 | **Não** — "BOXY ONE tamanho G" e "tamanho GG" seriam produtos diferentes |
| prefixo do `sku` antes do `-` | — | **Não** — medido: um mesmo prefixo aparece com até **7 nomes de produto diferentes**. O prefixo não identifica o produto nesta base. |
| `nome_produto` | 3.508 | **Sim** — é a chave deste plano |

`nome_produto` está **100% preenchido** (zero nulos/vazios em 144.429 linhas) e
**nenhum** deles traz o sufixo "Tamanho:" (medido: 0 ocorrências) — ou seja, as
variações já compartilham o mesmo nome.

⚠️ `produto_id` existe na tabela mas está **NULL em 100% das 144.429 linhas** do
banco atual (é coluna nova, do plano 153, preenchida só por webhook recente).
Quando ela estiver populada, será a chave melhor — está registrado nas notas de
manutenção. **Não** a use agora.

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/correlacao.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Teste deste plano | `bash deploy/test-correlacao.sh` | `TODOS OS CHECKS PASSARAM` |
| Medir no banco real | `sqlite3 collector/data/clientes.sqlite "<sql>"` | — |
| Testes existentes | `bash deploy/test-loja-vendas.sh && bash deploy/test-merge-clientes.sh` | passam |

## Escopo

**Em escopo**:
- `web/inc/clientes_db.php` — os dois pisos, como constantes
- `web/api/correlacao.php` — criar
- `web/app-gestao.js` — os dois blocos de tela
- `deploy/test-correlacao.sh` — criar
- `.github/workflows/testes.yml`

**Fora de escopo**:
- **Qualquer uso de IA/LLM.** A associação sai de SQL. O repo tem regra escrita
  sobre isso (`README.md`: *"Claude só entra onde o trabalho é gerar
  texto/análise"*), e uma sugestão de produto precisa ser reproduzível e
  auditável — o operador vai perguntar "por que essa?" e a resposta tem de ser um
  número, não um parecer.
- **Análise de imagem/estampa.** Foi cogitada na reunião ("só se eu fizer o
  Cláudio ver a estampa"); este plano mostra que não é necessário. Não construa.
- Ticket médio / faixa de preço como critério — **rejeitado explicitamente** pelo
  operador.
- Escrever qualquer coisa no banco. Este endpoint é SOMENTE LEITURA.
- Enviar sugestão para o cliente (e-mail, WhatsApp). A tela mostra para o
  operador decidir. Integração com o bot é outro repositório e outro plano.
- Alterar o drill-down `pedidos_de` que já existe.

## Git

- Branch: `advisor/189-correlacao-de-produtos`
- Mensagem: `Plano 189: o painel sugere produto por correlacao de compra`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: validar os pisos no banco real ANTES de escrever a tela

Este passo não produz código. Ele existe para você confirmar, com os olhos, que a
sugestão presta — e para ter os números que vão no teste.

Rode:

```bash
sqlite3 collector/data/clientes.sqlite "
WITH cp AS (
  SELECT DISTINCT p.cliente_id AS cid, i.nome_produto AS prod
  FROM pedidos p JOIN pedido_itens i ON i.pedido_numero=p.numero
  WHERE p.cancelado=0 AND p.cliente_id IS NOT NULL AND i.nome_produto IS NOT NULL AND i.nome_produto<>''
),
tot AS (SELECT COUNT(DISTINCT cid) AS n FROM cp),
pop AS (SELECT prod, COUNT(*) AS base FROM cp GROUP BY prod),
alvo AS (SELECT cid FROM cp WHERE prod='CAMISETA METANOIA OFF WHITE'),
co AS (SELECT c.prod, COUNT(*) AS juntos FROM cp c JOIN alvo a ON a.cid=c.cid
       WHERE c.prod<>'CAMISETA METANOIA OFF WHITE' GROUP BY c.prod)
SELECT co.prod, co.juntos, pop.base,
  ROUND((co.juntos*1.0/(SELECT COUNT(*) FROM alvo))/(pop.base*1.0/(SELECT n FROM tot)),1) AS lift
FROM co JOIN pop ON pop.prod=co.prod
WHERE pop.base >= 30 AND co.juntos >= 10
ORDER BY lift DESC LIMIT 10;"
```

**Esperado**: 10 linhas, com lift entre ~9 e ~11 no topo, e nomes de camiseta
plausíveis. Se vier vazio, ou se o topo for dominado por produtos com `base`
perto do piso e `juntos` exatamente 10, **PARE e reporte** — significa que os
pisos precisam de recalibração antes de virar tela.

Anote os 3 primeiros resultados. Você vai citá-los no relatório final.

### Passo 2: os pisos como constantes

Em `web/inc/clientes_db.php`, junto das outras constantes de regra, acrescente:

```php
/* Pisos da sugestão por correlação (plano 189).
 *
 * Sem piso, "lift" premia coincidência: dois clientes que compraram as mesmas duas
 * peças raras produzem afinidade infinita e uma recomendação que não se sustenta.
 * Medido no banco real na época: dos 3.440 produtos com venda, 1.566 têm menos de 10
 * compradores — para eles a resposta honesta da tela é "ainda não dá para sugerir",
 * e não uma lista fraca com cara de recomendação.
 *
 * CORRELACAO_MIN_BASE  = quantos clientes o produto SUGERIDO precisa ter ao todo
 * CORRELACAO_MIN_JUNTOS = quantos clientes precisam ter comprado OS DOIS
 *
 * Por que lift e não contagem: ordenar por nº de compradores em comum devolve os
 * campeões de venda para QUALQUER produto clicado (medido: JESUS IS KING, TRINITY e
 * SALVATION IS HERE apareciam no topo de tudo). Lift = P(Y|X) / P(Y) responde
 * "quem levou X tem QUANTAS VEZES mais chance de levar Y do que um cliente qualquer",
 * que é a pergunta que o operador fez na reunião de 2026-08-06. */
const CORRELACAO_MIN_BASE   = 30;
const CORRELACAO_MIN_JUNTOS = 10;
```

**Verifique**: `php -l web/inc/clientes_db.php` → sem erro

### Passo 3: o endpoint

Crie `web/api/correlacao.php`. Dois modos, ambos somente leitura:

```php
<?php
/* api/correlacao.php — "quem comprou X também levou Y" e "o que sugerir para o
   cliente C" (plano 189). SOMENTE LEITURA, sem IA: a associação sai de quem comprou
   junto, não de análise de estampa nem de faixa de preço (o operador rejeitou o ticket
   explicitamente na reunião de 2026-08-06).

   GET ?produto=<nome exato>  -> { alvo, compradores, sugestoes:[{produto, juntos, base, lift}] }
   GET ?cliente=<id>          -> { ja_tem:[...], sugestoes:[...] }  (exclui o que ele já tem)

   Chave de agrupamento: `nome_produto`. NÃO é preferência — é medição: o sku separa
   tamanhos (9.869 distintos) e o prefixo do sku aparece com até 7 nomes diferentes.
   `produto_id` seria melhor, mas está NULL em 100% das linhas hoje (coluna do plano 153,
   só preenchida por webhook novo). Ver as notas do plano 189.

   Papel: `gestao` + sub `clientes` — MESMA regra do api/clientes.php, porque o modo
   ?cliente= devolve o histórico de compra de uma pessoa identificada. Não afrouxe. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'gestao')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
if (!gestao_sub_can($u['role'], 'clientes')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$pdo = clientes_db();
if (!$pdo) { echo json_encode(['ok' => false, 'status' => 'awaiting']); exit; }
```

O CTE base, compartilhado pelos dois modos (monte como string PHP e reuse — é o
idioma de `$cte` em `web/api/clientes.php:79`):

```sql
WITH cp AS (   -- cliente × produto, DISTINCT: comprar 3 vezes não pesa mais que comprar 1
  SELECT DISTINCT p.cliente_id AS cid, i.nome_produto AS prod
  FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
  WHERE p.cancelado = 0 AND p.cliente_id IS NOT NULL
    AND i.nome_produto IS NOT NULL AND i.nome_produto <> ''
),
tot AS (SELECT COUNT(DISTINCT cid) AS n FROM cp),
pop AS (SELECT prod, COUNT(*) AS base FROM cp GROUP BY prod)
```

> O `DISTINCT` do `cp` é load-bearing: sem ele, quem recomprou a mesma peça conta
> várias vezes e infla a correlação dela com tudo. Não remova "para simplificar".

**Modo `?produto=`** — junta `cp` com os clientes do alvo, agrupa, aplica os dois
pisos e ordena por lift desc, limite 12. Devolve também `compradores` (quantos
clientes têm o alvo) para a tela poder dizer "base pequena".

**Modo `?cliente=`** — pega os produtos que o cliente já tem, roda a correlação a
partir **do conjunto** deles e **remove da sugestão tudo que ele já comprou**
(era o pedido literal: *"oferece pra ele a Redemption, que ele não tem"*).
Some o lift por produto candidato e ordene pela soma.

Regras que o endpoint precisa obedecer:

- Parâmetros SEMPRE por `bindValue` — `produto` é texto livre vindo do navegador.
- `LIMIT` fixo no código (12), nunca vindo do request.
- Quando o alvo tiver menos de `CORRELACAO_MIN_JUNTOS` compradores, devolva
  `sugestoes: []` **e** um campo `motivo: 'base_pequena'` — a tela precisa
  distinguir "não achei nada" de "não tenho dado suficiente". São mensagens
  diferentes para o operador.
- Nunca devolva e-mail ou telefone. O modo `?produto=` devolve `cliente_id` e
  `nome` dos compradores (o operador pediu "mostra os clientes que já compraram"),
  e o nome já é o que a aba Clientes mostra para o mesmo papel.

**Verifique**: `php -l web/api/correlacao.php` → sem erro

### Passo 4: a tela

Em `web/app-gestao.js`, dois pontos de entrada — os dois que o operador descreveu
("quando eu clico no cliente ou clico no produto"):

**4a. Na aba Produtos** — ao expandir um produto, um bloco "Quem comprou este
também levou", com colunas: Produto · Clientes em comum · Afinidade (`3,3×`) ·
Total de compradores. Cada linha clicável, abrindo a correlação daquele produto.

**4b. Na aba Clientes** — dentro do drill-down do cliente (que já existe), um
bloco "Sugestões para este cliente", com o produto sugerido e a razão em texto
claro, derivada do dado:

```js
  // Copy derivada do dado, nunca fixa — mesma regra do resto desta aba (ver
  // o comentário de pintaCliFiltros, app-gestao.js:373-376).
  const razao = (s) => `${nf(s.juntos)} de quem levou ${esc(s.porque)} também levou esta · ${s.lift.toFixed(1)}× mais provável que a média`;
```

**Estados obrigatórios** (não são enfeite — são o que impede a tela de mentir):

| Situação | O que a tela mostra |
|---|---|
| `motivo === 'base_pequena'` | "Poucas pessoas compraram esta peça ainda — não dá para sugerir com confiança." |
| `sugestoes` vazio, sem motivo | "Nenhuma combinação forte o bastante apareceu." |
| Cliente sem nenhuma compra | "Este cliente ainda não comprou nada." |
| Erro de rede | a mensagem de erro padrão da aba |

E, abaixo de toda lista de sugestão, uma linha fixa explicando o critério:

> Sugestão por correlação de compra: quem levou esta peça levou aquela com mais
> frequência que a média. Não considera preço nem estampa.

**Verifique**: `node --check web/app-gestao.js` → exit 0

### Passo 5: escrever o teste

Crie `deploy/test-correlacao.sh`, modelado em `deploy/test-loja-vendas.sh`.

A fixture precisa produzir uma correlação **cuja resposta certa você calculou à
mão**, e precisa conter a armadilha do best-seller:

- Produto `A` — comprado por 40 clientes
- Produto `B` — comprado por 35 clientes, **30 deles também compraram A**
- Produto `C` (o "best-seller") — comprado por 200 clientes, **35 deles compraram
  A** (mais em número absoluto que B, mas proporcionalmente igual à média)
- Produto `D` — comprado por 5 clientes, 4 deles compraram A. Serve **só** para o
  caso "alvo com base pequena" (`?produto=D` → `motivo: 'base_pequena'`).
- Produto `F` — comprado por **20** clientes, **15** deles compraram A. Serve **só**
  para isolar o piso `CORRELACAO_MIN_BASE`: está **acima** do piso de `juntos` (10)
  e **abaixo** do piso de `base` (30).
- Um cliente `900` que comprou **A e C**, mas não B

> ⚠️ **Por que D e F são produtos diferentes** (descoberto ao executar este plano em
> 2026-08-06): a primeira versão pedia que o D fizesse os dois papéis, e eles são
> **matematicamente incompatíveis**. Se D tem 5 compradores no total, `juntos(A,D)`
> nunca passa de 5 — logo já é barrado pelo piso de `juntos` **sozinho**. Remover o
> piso de `base` não mudaria nada, o check "D não aparece" continuaria verde, e a
> prova por mutação daria **falso positivo**. Só um produto que passa num piso e
> falha no outro isola a prova. Verificado: com o F, a mutação que neutraliza
> `CORRELACAO_MIN_BASE` derruba exatamente esse check.

Checks obrigatórios:

| Check | Esperado |
|---|---|
| `?produto=A` → primeira sugestão | **B**, não C — prova que ordena por lift, não por contagem |
| `?produto=A` → D não aparece | piso `CORRELACAO_MIN_BASE` funciona |
| `?produto=A` → lift de B | valor calculado à mão, com 1 casa |
| `?produto=D` | `sugestoes: []` e `motivo: 'base_pequena'` |
| `?cliente=900` | sugere **B**; **não** sugere A nem C (ele já tem) |
| `?cliente=<sem compras>` | `ja_tem: []`, `sugestoes: []`, sem erro |
| pedido **cancelado** com o produto E | E não aparece em lugar nenhum |
| cliente que comprou A **três vezes** | não infla o lift (prova o `DISTINCT` do `cp`) |
| sem sessão | 401 |
| sessão com papel `social` | **403** (não está em `GESTAO_SUB['clientes']`) |
| `?produto=' OR 1=1 --` | 200, lista vazia, sem erro de SQL |

Prova por mutação:

```bash
# PROVA POR MUTAÇÃO (à mão, fora do CI):
#  1) troque "ORDER BY lift DESC" por "ORDER BY juntos DESC":
#     o check "primeira sugestao de A e B" TEM de falhar (viria C, o best-seller).
#  2) remova o DISTINCT do CTE cp:
#     o check "comprar 3x nao infla" TEM de falhar.
#  3) remova (ou zere) o piso CORRELACAO_MIN_BASE:
#     o check "F nao aparece" TEM de falhar. NÃO use o D para esta prova — ele já é
#     barrado pelo piso de `juntos` sozinho, então o check ficaria verde por engano.
# Os três precisam falhar. Se algum ficar verde, o teste não cobre aquela decisão.
```

Duas ambiguidades do plano que o executor precisou resolver — a decisão dele está
registrada aqui para quem reexecutar não reabrir:

- **`porque`, no modo `?cliente=`**: quando o cliente já tem vários produtos, o
  ranking soma o lift do candidato através de todos eles, mas o texto exibe o
  **par individual mais forte** (maior lift). A soma nunca vai para a tela —
  mostrar "11× mais provável" com um número que é soma de dois lifts seria mentira.
- **`compradores`, no modo `?produto=`**: é a **lista** (`cliente_id` + `nome`), com
  a contagem derivada dela. Atende ao "mostra os clientes que já compraram" do
  operador sem devolver e-mail.

**Verifique**: `bash deploy/test-correlacao.sh` → `TODOS OS CHECKS PASSARAM`
**Verifique as três mutações**: aplique cada uma, confirme a falha, desfaça.

### Passo 6: medir o tempo com o banco real

Antes de fechar, meça — a HostGator é hospedagem compartilhada e a base cresce:

```bash
time sqlite3 collector/data/clientes.sqlite "<a query do modo ?produto= com um alvo popular>"
```

**Esperado**: abaixo de 1 s. Se passar de 2 s, **PARE e reporte** com o número.
A saída não é cache — é `CREATE INDEX idx_itens_nome ON pedido_itens(nome_produto)`,
que é decisão de schema e vive no `collector/clientes_db.py`, fora do escopo
deste plano.

### Passo 7: pôr no CI

Em `.github/workflows/testes.yml`, no step dos testes shell, acrescente:
```
          bash deploy/test-correlacao.sh
```

**Verifique**: `grep -c "test-correlacao.sh" .github/workflows/testes.yml` → `1`

## Plano de teste

- **Arquivo novo**: `deploy/test-correlacao.sh` com os 11 checks do passo 5.
- **Padrão**: `deploy/test-loja-vendas.sh`.
- **O caso que define o plano**: "a primeira sugestão de A é B, não C". É a
  diferença entre uma tela que recomenda e uma que repete o mais vendido — e é
  exatamente o que o operador rejeitou quando recusou o critério de ticket.

## Critérios de pronto

- [ ] `php -l web/api/correlacao.php && php -l web/inc/clientes_db.php` → sem erro
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `bash deploy/test-correlacao.sh` → TODOS OS CHECKS PASSARAM
- [ ] As três mutações do passo 5 derrubam os checks correspondentes (testado e desfeito)
- [ ] `grep -c "test-correlacao.sh" .github/workflows/testes.yml` → 1
- [ ] `grep -rn "anthropic\|claude\|llm\|gpt" web/api/correlacao.php` → nenhum
      resultado (sem IA no caminho, conforme o escopo)
- [ ] `grep -c "email" web/api/correlacao.php` → `0` (nenhum e-mail no payload)
- [ ] O passo 6 mediu abaixo de 2 s no banco real, e o número está no relatório
- [ ] Testado no navegador: clicar num produto mostra compradores + sugestões;
      abrir um cliente mostra sugestões que ele **não** tem
- [ ] Linha do 189 atualizada em `plans/README.md`

## Condições de PARADA

- A validação do passo 1 vier vazia ou com o topo colado nos pisos — significa que
  30/10 não servem para esta base e precisam de recalibração antes de virar tela.
- O teste passar com QUALQUER uma das três mutações do passo 5.
- A consulta passar de 2 s no banco real (passo 6).
- Você descobrir que `nome_produto` tem variações do mesmo produto por grafia
  (ex.: "CAMISETA METANOIA OFF WHITE" e "Camiseta Metanoia Off White" como linhas
  distintas). Confira com:
  `sqlite3 collector/data/clientes.sqlite "SELECT COUNT(DISTINCT nome_produto), COUNT(DISTINCT upper(nome_produto)) FROM pedido_itens;"`
  Se os dois números diferirem muito, a chave precisa de normalização e este
  plano precisa ser revisto. **Não** normalize por conta própria.
- Você sentir vontade de chamar uma IA para "melhorar" a sugestão. Está fora de
  escopo por decisão explícita — pare e reporte em vez de acrescentar.

## Notas de manutenção

- **O que revisar no PR**: (1) o `ORDER BY` é por lift, não por contagem; (2) o
  `DISTINCT` do CTE `cp` continua lá; (3) os dois pisos vêm das constantes, não
  estão escritos à mão no SQL; (4) o modo `?cliente=` realmente exclui o que a
  pessoa já tem — é o ponto do pedido do operador e o mais fácil de errar.
- **Quando `produto_id` estiver populado**: será a chave melhor (imune a
  renomeação na Loja Integrada). Meça primeiro com
  `SELECT COUNT(*) FROM pedido_itens WHERE produto_id IS NOT NULL;` — hoje dá 0.
  Trocar a chave é mudar o `cp`; o resto do endpoint não muda.
- **Renomeação na LI parte o histórico**: `pedido_itens.nome_produto` guarda o
  nome do momento da venda. Se uma peça for renomeada, ela vira dois produtos
  para efeito de correlação. É o mesmo limite que qualquer relatório por nome tem
  nesta base, e não é regressão deste plano.
- **O que NÃO virar sozinho**: se um dia alguém quiser mandar a sugestão pelo bot
  de WhatsApp, o endpoint já serve — mas a decisão de abordar cliente é do
  operador, e o repo tem histórico de cuidado com isso (opt-out, CDC art. 30).
  Plano próprio, no repositório do bot.
