# Plano 184: Atacado passa a ser 10 peças num pedido só

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/api/clientes.php web/app-gestao.js web/inc/clientes_db.php`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergência =
> condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: S
- **Risco**: MED — muda número na tela do operador (é o objetivo, mas exige o aviso do passo 5)
- **Depende de**: nenhum. Os planos 185 e 189 dependem DESTE.
- **Categoria**: bug
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

Na reunião de 2026-08-06 o operador abriu a aba Clientes, clicou no filtro
"Atacado" e disse, olhando a lista: *"mas esse aqui não é cliente de atacado.
Esse cliente não. Então precisa arrumar essa parte dos clientes"*. E deu a
definição correta: *"10, 15 peças e um pedido só"*.

A regra de hoje conta peças **somadas ao longo do período inteiro**, e ainda
marca como atacado todo cliente PJ. Medido no banco real
(`collector/data/clientes.sqlite`, 49.297 clientes, 70.646 pedidos):

| Regra | Clientes marcados como atacado |
|---|---|
| Hoje: `PJ OU ≥6 peças somadas no período` | **3.336** |
| Correta: `≥10 peças num único pedido` | **464** |
| Marcados hoje que a regra correta EXCLUI | **2.872** |
| Clientes novos que a regra correta INCLUI | **0** |

Ou seja: **86% do que a tela chama de atacado é varejo**. Quem abre o filtro
para falar com atacadista está olhando uma lista quase toda errada. Os 464 são
subconjunto dos 3.336 — ninguém deixa de ser atendido, só para de aparecer quem
nunca foi atacado.

Dos 387 clientes PJ da base, **274 nunca fizeram um pedido com 10 peças**. Eram
eles a maior fonte de ruído junto com o corte de 6 peças acumuladas.

**Decisão do operador (2026-08-06), já tomada — não reabra**: o limiar é **10
peças num único pedido não cancelado**, e **PJ deixa de ser critério de atacado**
— vira só uma etiqueta informativa na linha do cliente, porque saber que a
empresa é pessoa jurídica continua útil na hora de emitir nota.

## Estado atual

Arquivos relevantes:

- `web/api/clientes.php` — endpoint da aba Clientes & Vendas. Filtra, ordena e
  pagina no servidor. É o ÚNICO lugar que decide quem é atacado na tela viva.
- `web/inc/clientes_db.php` — conexão + as constantes de regra de negócio
  compartilhadas. É onde `PEDIDO_PAGO_SQL` mora, pelo mesmo motivo que a
  constante nova vai morar aqui.
- `web/app-gestao.js` — desenha a tabela, a etiqueta Atacado/Varejo e a legenda
  que explica o critério.
- `collector/loja_analyze.py` — tem uma SEGUNDA regra de atacado (`≥6 peças
  acumuladas`), que alimenta o campo `atacado` de `web/data/loja.json`. Ela só é
  consumida por `web/app-loja.js`, que pertence à página `loja.php`
  **APOSENTADA** (ver `web/inc/roles.php:93`). Não vamos mudar o cálculo dela
  neste plano — vamos só deixar o aviso, no passo 4.

### O CTE que soma peças do período inteiro — `web/api/clientes.php:89-96`

```php
pecas AS (
  SELECT p.cliente_id AS cid, SUM(i.quantidade) AS total_pecas
  FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
  WHERE p.cancelado = 0
    AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
    AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
  GROUP BY p.cliente_id
),
```

O `GROUP BY p.cliente_id` é o defeito: ele junta todos os pedidos do cliente
antes de comparar com o limiar. Um cliente que comprou 1 camiseta por mês
durante 6 meses vira "atacado".

### O filtro — `web/api/clientes.php:125-127`

```php
if ($recorte === 'atacado') {
  $whereExtra .= " AND ((c.tipo = 'PJ') OR (COALESCE(pecas.total_pecas, 0) >= 6)) ";
}
```

### As colunas devolvidas — `web/api/clientes.php:194-195`

```php
  (c.tipo = 'PJ') AS atacado_pj,
  (COALESCE(pecas.total_pecas, 0) >= 6) AS atacado_volume,
```

### A etiqueta no front — `web/app-gestao.js:487-491`

```js
  const tipoTag = (c) => {
    const atacado = !!(c.atacado_pj * 1 || c.atacado_volume * 1);
    const motivo = c.atacado_pj ? 'Pessoa jurídica' : (c.atacado_volume ? 'Volume ≥ 6 peças no período' : '');
    return atacado ? `<span title="${esc(motivo)}">${gesTag('Atacado', C.amber)}</span>` : gesTag('Varejo', C.slate);
  };
```

### A legenda no front — `web/app-gestao.js:386`

```js
  if (CLI_ATACADO) partes.push('<b>Atacado</b> = pessoa jurídica, ou quem levou 6 peças ou mais no período');
```

### A convenção que este plano precisa honrar

Regra de negócio que mais de um arquivo responde mora em
`web/inc/clientes_db.php`, como constante, **não copiada no chamador**. O
exemplar está em `web/inc/clientes_db.php:11-25`, e o comentário de lá explica
por quê:

```php
/* Predicado de "pedido PAGO" — a definição de venda que vale para TODO o painel.
 * (...)
 * Vive AQUI porque metas.php, cupons.php e loja_vendas.php precisam responder a mesma
 * pergunta ("quanto vendemos?") e duas páginas do painel dando números diferentes destrói a
 * confiança nas duas. Estava copiado literalmente em metas.php:36 e cupons.php:22 — e já
 * havia divergido (...). Quem for somar/contar venda: use esta constante. NÃO reescreva o
 * predicado no chamador. */
const PEDIDO_PAGO_SQL = "cancelado = 0 AND situacao NOT LIKE '%ancelad%' AND situacao NOT LIKE '%agamento%'";
```

Siga esse mesmo idioma para a constante nova.

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/clientes.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0, sem saída |
| Teste novo deste plano | `bash deploy/test-clientes-atacado.sh` | `TODOS OS CHECKS PASSARAM` |
| Testes shell que já existem | `bash deploy/test-loja-vendas.sh && bash deploy/test-merge-clientes.sh` | ambos passam |
| Suíte Python | `cd collector && for f in test_*.py; do uv run $f || echo "FALHOU $f"; done` | nenhum "FALHOU" |

## Escopo

**Em escopo** (os únicos arquivos que você deve modificar):
- `web/inc/clientes_db.php` — acrescentar a constante
- `web/api/clientes.php` — trocar a regra
- `web/app-gestao.js` — etiqueta e legenda
- `collector/loja_analyze.py` — SÓ um comentário de aviso (passo 4)
- `deploy/test-clientes-atacado.sh` — criar
- `.github/workflows/testes.yml` — acrescentar a chamada do teste novo

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `web/app-loja.js` — pertence à página `loja.php`, APOSENTADA do menu
  (`web/inc/roles.php:93`). Mexer ali é trabalho que ninguém vê.
- A divergência `cancelado = 0` vs `PEDIDO_PAGO_SQL` documentada em
  `web/api/clientes.php:73-78`. É decisão consciente do operador e diz
  explicitamente "NÃO CONSERTAR SEM O OPERADOR". O total gasto continua contando
  pedido pendente. **Não encoste.**
- O cálculo de `atacado` em `collector/loja_analyze.py:255`. Só o comentário.
- O filtro "Sem comprar há tempo" (inativos) — é o plano 185.

## Git

- Branch: `advisor/184-atacado-por-pedido`
- Mensagem no estilo do repo (veja `git log --oneline -10`): assunto curto em
  português, imperativo, sem prefixo convencional. Ex.:
  `Plano 184: atacado passa a ser 10 pecas num pedido so`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: criar a constante única

Em `web/inc/clientes_db.php`, logo abaixo da declaração de `PEDIDO_PAGO_SQL`
(depois da linha 25), acrescente:

```php
/* Quantas peças, NUM ÚNICO PEDIDO, fazem de alguém cliente de atacado.
 *
 * Decisão do operador na reunião de 2026-08-06: "10, 15 peças e um pedido só".
 * O ponto que ele levantou foi o "um pedido só" — a regra anterior somava as peças de
 * TODOS os pedidos do período, então quem comprava 1 camiseta por mês virava atacadista.
 * Medido no banco real na época da troca: a regra antiga marcava 3.336 clientes, esta
 * marca 464, e os 464 são subconjunto — ninguém novo entra, 2.872 param de aparecer errado.
 *
 * Ser PJ NÃO é mais critério (eram 387 clientes, 274 deles sem nenhum pedido de 10 peças).
 * O `tipo = 'PJ'` continua vindo no payload como etiqueta informativa — útil na emissão
 * de nota —, mas não decide mais o recorte.
 *
 * Vive aqui, e não dentro do SQL de api/clientes.php, pelo mesmo motivo do PEDIDO_PAGO_SQL
 * logo acima: quando o plano 189 (sugestão por correlação) precisar separar atacado de
 * varejo, tem de perguntar a MESMA coisa. Duas telas com dois limiares é como a regra
 * antiga divergiu de collector/loja_analyze.py. */
const ATACADO_MIN_PECAS_PEDIDO = 10;
```

**Verifique**: `php -l web/inc/clientes_db.php` → `No syntax errors detected`

### Passo 2: trocar o CTE e o filtro em `api/clientes.php`

**2a.** Substitua o CTE `pecas` (linhas 89-96) por um que agregue **por pedido** e
depois pegue o MÁXIMO por cliente. O `SUM` interno é por pedido (um pedido pode
ter várias linhas de item); o `MAX` externo responde "o maior pedido que esse
cliente já fez tinha quantas peças?".

Forma alvo:

```php
/* Plano 184 — o maior PEDIDO de cada cliente, em peças.
   Dois níveis de propósito: o SUM interno junta as linhas de item DE UM pedido
   (um pedido com 3 SKUs são 3 linhas), e o MAX externo devolve o maior pedido do
   cliente. Somar direto por cliente, como era antes, transformava 6 compras de 1
   peça em "atacado" — foi exatamente o defeito que o operador viu na tela. */
pecas AS (
  SELECT por_pedido.cliente_id AS cid, MAX(por_pedido.pecas_no_pedido) AS max_pecas_pedido
  FROM (
    SELECT p.cliente_id, p.numero, SUM(i.quantidade) AS pecas_no_pedido
    FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
    WHERE p.cancelado = 0
      AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
      AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
    GROUP BY p.numero
  ) AS por_pedido
  GROUP BY por_pedido.cliente_id
),
```

> ⚠️ `GROUP BY p.numero` na subconsulta, **não** `GROUP BY p.cliente_id, p.numero`.
> `numero` é PRIMARY KEY de `pedidos` (ver `collector/clientes_db.py`), então já
> determina o cliente. Se você agrupar pelos dois, o resultado é o mesmo — mas
> mantenha como está escrito para o SQL ficar legível.

**2b.** Primeiro, copie a constante para uma **variável local**, logo depois da
linha `$params = [':de' => $de, ':ate' => $ate];` (por volta da linha 68):

```php
/* Constante -> variável porque o SQL abaixo mora em strings com aspas duplas, e o PHP
   interpola VARIÁVEL mas não CONSTANTE. Com `$minPecas` o predicado sai legível em
   `{$minPecas}`; com a constante seria preciso fechar e reabrir a string em cada uso,
   que é onde se erra uma aspa e o arquivo para de compilar. É `int` vindo do código,
   nunca de request — interpolar é seguro (mesmo idioma do `LIMIT $n` na linha 204). */
$minPecas = ATACADO_MIN_PECAS_PEDIDO;
```

Agora troque o filtro (linhas 125-127) por:

```php
if ($recorte === 'atacado') {
  $whereExtra .= " AND (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecas}) ";
}
```

**2c.** Troque as colunas (linhas 194-195) por:

```php
  (c.tipo = 'PJ') AS pessoa_juridica,
  (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecas}) AS atacado,
  COALESCE(pecas.max_pecas_pedido, 0) AS max_pecas_pedido,
```

> `$selectCols` já é uma string com aspas duplas (linha 192), então `{$minPecas}`
> interpola direto — **não** feche nem reabra a string. Confira com `php -l` logo
> em seguida.
>
> ⚠️ E confira que **nenhuma referência ao nome antigo sobrou**:
> `grep -c "total_pecas" web/api/clientes.php` → deve dar **0**. Ele aparece hoje
> em três lugares (linhas 90, 126 e 195) e os três são substituídos nos passos 2a,
> 2b e 2c. Um sobrevivente vira erro de SQL só quando alguém abre a aba — não na
> checagem de sintaxe.

Os nomes mudaram de propósito: `atacado_pj` → `pessoa_juridica` (porque não é
mais critério de atacado) e `atacado_volume` → `atacado` (porque agora é O
critério). `max_pecas_pedido` é novo e serve para o front explicar o porquê.

**Verifique**: `php -l web/api/clientes.php` → `No syntax errors detected`

### Passo 3: atualizar a etiqueta e a legenda no front

Em `web/app-gestao.js`:

**3a.** Substitua `tipoTag` (linhas 487-491) por:

```js
  /* Plano 184: atacado = 10+ peças num pedido só (decisão do operador, 2026-08-06).
     PJ virou etiqueta separada — deixou de ser critério, mas continua sendo
     informação útil na hora de emitir nota. As duas podem aparecer juntas. */
  const tipoTag = (c) => {
    const pj = c.pessoa_juridica * 1 ? gesTag('PJ', C.violet) : '';
    const tag = c.atacado * 1
      ? `<span title="Maior pedido: ${nf(c.max_pecas_pedido)} peças">${gesTag('Atacado', C.amber)}</span>`
      : gesTag('Varejo', C.slate);
    return tag + (pj ? ' ' + pj : '');
  };
```

**3b.** Substitua a legenda (linha 386) por:

```js
  if (CLI_ATACADO) partes.push('<b>Atacado</b> = levou 10 peças ou mais em um único pedido');
```

**3c.** O **export CSV** do mesmo arquivo também lê os campos antigos. Troque as
duas linhas (hoje 697-698):

```js
    ['Tipo', (c) => (c.pessoa_juridica ? 'PJ' : 'PF')],
    ['Atacado', (c) => (c.atacado ? 'Sim' : 'Não')],
```

> Esta linha **não estava** na primeira versão deste plano — foi achada pelo
> executor em 2026-08-06, seguindo a condição de PARADA que manda conferir todas
> as ocorrências. Sem ela o arquivo baixado sai com "Tipo" sempre `PF` e "Atacado"
> sempre `Não`: errado **em silêncio**, porque o CSV não quebra, só mente.

**Verifique**: `node --check web/app-gestao.js` → exit 0, sem saída

**Verifique também** que nenhum consumidor dos nomes antigos ficou para trás:

```
grep -rn "atacado_pj\|atacado_volume" web/
```

→ **nenhuma linha** (zero resultados). Se aparecer alguma em `web/app-loja.js`,
leia de novo a seção "Fora de escopo": aquele arquivo usa `c.atacado` vindo do
`loja.json`, que é outra fonte — não pode casar com esse grep. Se casar, é
porque você mexeu onde não devia.

### Passo 4: deixar o aviso na segunda regra (só comentário)

Em `collector/loja_analyze.py`, na linha 227, acima de `ATACADO_MIN_PECAS = 6`,
acrescente:

```python
    # ⚠️ Esta NÃO é mais a regra do painel. Desde o plano 184 (2026-08-06) a tela viva
    # (aba Clientes, api/clientes.php) usa ATACADO_MIN_PECAS_PEDIDO = 10 peças NUM ÚNICO
    # PEDIDO, definido em web/inc/clientes_db.php. O `atacado` calculado aqui alimenta só
    # o campo do web/data/loja.json que app-loja.js lê — e loja.php está APOSENTADA do
    # menu (web/inc/roles.php:93). Foi deixado como estava de propósito: alinhar cálculo
    # de tela morta é trabalho que ninguém vê. Se loja.php voltar, alinhe ANTES de religar.
```

**Não** mude o valor `6` nem a lógica. Só o comentário.

**Verifique**: `cd collector && uv run python -c "import loja_analyze"` → exit 0

### Passo 5: escrever o teste

Crie `deploy/test-clientes-atacado.sh`, modelado em `deploy/test-loja-vendas.sh`
(leia aquele arquivo inteiro antes — ele é o padrão de teste de endpoint PHP
deste repo: monta config + sqlite sintéticos, sobe `php -S`, forja sessão e
confere o JSON).

O teste precisa provar **exatamente o defeito que este plano conserta**. Um
teste que só conta linhas passaria com a regra antiga. Os casos obrigatórios:

| Fixture | Deve ser |
|---|---|
| Cliente com **um** pedido de 10 peças | **Atacado** |
| Cliente com **um** pedido de 12 peças (3 SKUs: 5+4+3) | **Atacado** — prova que soma as linhas DO pedido |
| Cliente com 6 pedidos de 2 peças (12 no total) | **Varejo** — é o caso que a regra antiga errava |
| Cliente com um pedido de 9 peças | **Varejo** — fronteira do limiar |
| Cliente **PJ** com um pedido de 1 peça | **Varejo**, e com `pessoa_juridica = 1` |
| Pedido **cancelado** de 20 peças | não conta — cliente segue Varejo |

E dois checks no filtro em si:

- `GET api/clientes.php?recorte=atacado` devolve **só** os clientes de atacado
  esperados (compare a lista de `cliente_id`, não a contagem).
- `GET api/clientes.php` (sem recorte) devolve todos.

Estrutura do arquivo (adapte de `test-loja-vendas.sh`; o `check()`, o
`painel-config.php` sintético, o `php -S` e a forja de sessão são iguais):

```bash
#!/usr/bin/env bash
# Teste do recorte "Atacado" do api/clientes.php (plano 184): 10+ peças NUM ÚNICO PEDIDO.
#
# Prova o defeito que o plano conserta, não a contagem: a fixture tem um cliente com
# 6 pedidos de 2 peças (12 peças no total). Sob a regra ANTIGA (>= 6 somadas no período)
# ele era atacado; sob a regra correta é varejo. Se este teste passar com a regra antiga,
# ele não está testando nada — confira rodando a mutação descrita no fim do arquivo.
set -euo pipefail
# ... (mesmo cabeçalho de test-loja-vendas.sh: DIR, WEB, W=mktemp, trap, check())
```

Ao final do arquivo, deixe escrito o comando de mutação que prova que o teste
morde:

```bash
# PROVA POR MUTAÇÃO (rode à mão, não faz parte do CI):
#   Em web/api/clientes.php, reverta o CTE `pecas` para a forma ANTIGA — a que somava
#   peças ENTRE pedidos —, mantendo o nome novo da coluna para o resto compilar:
#
#     pecas AS (
#       SELECT p.cliente_id AS cid, SUM(i.quantidade) AS max_pecas_pedido
#       FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
#       WHERE p.cancelado = 0
#         AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
#         AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
#       GROUP BY p.cliente_id
#     ),
#
#   Rode este script. TÊM de falhar os checks do cliente "6 pedidos de 2 peças":
#   o `atacado` dele vira 1, o `max_pecas_pedido` vira 12, e ele passa a aparecer
#   em `recorte=atacado`. Se passarem, o teste não exercita a agregação por pedido.
#
#   NÃO use "baixar o limiar para 6 + OR PJ" como mutação: ela mantém o CTE correto,
#   então o cliente de 6 pedidos segue com max_pecas_pedido=2 e o defeito original
#   NÃO é reintroduzido. Ela derruba a fronteira (9 peças) e o PJ, que é outra coisa.
```

**Verifique**: `bash deploy/test-clientes-atacado.sh` → última linha
`test-clientes-atacado: TODOS OS CHECKS PASSARAM`

**Verifique a mutação** (obrigatório, não pule): aplique a mutação descrita
acima — **reverter o CTE**, não mexer no limiar —, rode o script, confirme que os
checks do cliente "6 pedidos de 2 peças" falham, e desfaça. Se nenhum falhar, o
teste não testa nada: volte e conserte-o antes de seguir.

> ⚠️ **Por que a mutação é no CTE e não no limiar** (aprendido ao executar este
> plano em 2026-08-06): mexer no limiar do filtro deixa o CTE correto de pé, então
> o cliente que compra pouco muitas vezes continua com `max_pecas_pedido` baixo e
> nunca flipa. O defeito que este plano conserta **mora no `GROUP BY` do CTE** — é
> lá que a mutação tem de bater. Uma mutação que não reintroduz o bug original dá
> falsa confiança no teste.

### Passo 6: pôr o teste no CI

Em `.github/workflows/testes.yml`, no step `Testes shell (endpoint de vendas +
merge de clientes)` (por volta da linha 95), acrescente a chamada:

```yaml
      - name: Testes shell (endpoint de vendas + merge de clientes + atacado)
        run: |
          set -euo pipefail
          bash deploy/test-loja-vendas.sh
          bash deploy/test-merge-clientes.sh
          bash deploy/test-clientes-atacado.sh
```

> O gate `if [ "$count" -ne 19 ]` do step anterior conta **só**
> `collector/test_*.py`. Teste shell em `deploy/` não entra nessa conta — você
> **não** deve mexer no número 19 neste plano.

**Verifique**: `grep -c "test-clientes-atacado.sh" .github/workflows/testes.yml`
→ `1`

### Passo 7: avisar na tela que o número mudou

Este plano faz a contagem do filtro Atacado cair de milhares para centenas. Quem
usa a tela todo dia vai achar que quebrou. Em `web/app-gestao.js`, na função
`pintaCliFiltros()`, a legenda do passo 3b já explica o critério novo — isso
basta para a tela, **mas** o operador precisa saber pelo canal dele.

No corpo do PR (ou na mensagem que você devolve ao terminar), escreva
literalmente:

> A aba Clientes → filtro **Atacado** vai mostrar ~464 clientes no lugar de
> ~3.336. Não é bug: 2.872 dos que apareciam nunca fizeram um pedido de 10
> peças. Nenhum cliente novo entrou na lista.

**Verifique**: `grep -c "10 peças ou mais em um único pedido" web/app-gestao.js`
→ `1` ou mais

## Plano de teste

- **Arquivo novo**: `deploy/test-clientes-atacado.sh`, com os 6 casos de fixture
  e os 2 checks de filtro da tabela do passo 5.
- **Padrão a seguir**: `deploy/test-loja-vendas.sh` — mesma montagem de config,
  banco e sessão.
- **Prova de que o teste morde**: a mutação do passo 5 tem de derrubar ≥2 checks.
- **Não quebrar o que existe**: `bash deploy/test-loja-vendas.sh` e
  `bash deploy/test-merge-clientes.sh` continuam passando.

## Critérios de pronto

Todos precisam valer:

- [ ] `php -l web/api/clientes.php` e `php -l web/inc/clientes_db.php` → sem erro
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `grep -rn "atacado_pj\|atacado_volume" web/` → nenhum resultado
- [ ] `grep -c "total_pecas" web/api/clientes.php` → **0** (os 3 usos do nome antigo saíram)
- [ ] `grep -c "ATACADO_MIN_PECAS_PEDIDO" web/inc/clientes_db.php` → ≥ 1
- [ ] `bash deploy/test-clientes-atacado.sh` → TODOS OS CHECKS PASSARAM
- [ ] A mutação do passo 5 derruba ≥2 checks (testado e desfeito)
- [ ] `bash deploy/test-loja-vendas.sh` e `bash deploy/test-merge-clientes.sh` → passam
- [ ] `grep -c "test-clientes-atacado.sh" .github/workflows/testes.yml` → 1
- [ ] `collector/loja_analyze.py` tem o comentário e o valor `6` **intocado**
- [ ] `git status` não mostra arquivo fora da lista "Em escopo"
- [ ] Linha do 184 atualizada em `plans/README.md`

## Condições de PARADA

Pare e reporte, sem improvisar, se:

- Os trechos de "Estado atual" não baterem com o código vivo (o repo derivou).
- O teste do passo 5 passar **com a mutação aplicada** — significa que ele não
  está exercitando o endpoint de verdade. Não siga em frente "porque está verde".
- A troca dos nomes de campo quebrar alguma tela que você não previu: rode
  `grep -rn "atacado" web/*.js` e confira cada ocorrência antes de concluir.
- Você descobrir que `pedido_itens.quantidade` guarda algo diferente de "peças"
  (a coluna é `REAL`, e um pedido de 1 peça deveria trazer `1.0`). Confira com:
  `sqlite3 collector/data/clientes.sqlite "SELECT quantidade, COUNT(*) FROM pedido_itens GROUP BY quantidade ORDER BY 2 DESC LIMIT 5"`.
  Se aparecer valor fracionário dominante, a premissa deste plano está errada —
  pare.

## Notas de manutenção

- **O que revisar no PR**: o SQL do CTE aninhado. O erro fácil é o `GROUP BY`
  da subconsulta sair por cliente em vez de por pedido, que reintroduz o defeito
  exatamente como estava, com o teste passando se ele não tiver o caso dos "6
  pedidos de 2 peças".
- **O que vai interagir**: os planos 185 (Top 20 e inativos de varejo) e 189
  (sugestão por correlação) precisam separar atacado de varejo. Os dois devem
  usar `ATACADO_MIN_PECAS_PEDIDO`, nunca reescrever o limiar.
- **Dívida deixada de propósito**: `collector/loja_analyze.py` continua com a
  regra antiga (só ganhou aviso). Se `loja.php` for reativada, alinhe antes.
- **Se o operador pedir 15 no lugar de 10**: é trocar UM número em
  `web/inc/clientes_db.php` e o texto da legenda. Medido: 15 peças dá 381
  clientes em vez de 464.
