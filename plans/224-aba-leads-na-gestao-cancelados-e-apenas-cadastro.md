# Plano 224: nova aba "Leads" na Gestão — "Clientes Cancelados" e "Apenas Cadastro"

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/api/clientes.php web/app-gestao.js web/inc/roles.php`
> Se algum arquivo mudou, compare com "Estado atual" antes de prosseguir.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (query nova sobre 70 mil pedidos — leia a seção de performance)
- **Depends on**:
  - **`plans/222-…-ficha-do-cliente.md`** — reusa o endpoint `?ficha=` e o
    modal `abreFichaCliente()`. **Obrigatório antes.**
  - `plans/223-aba-sugestoes-de-whatsapp-na-gestao.md` — **não é obrigatório**,
    mas se o 223 já tiver sido feito, esta aba copia a estrutura dele (tabela +
    chips + paginador) e sai muito mais rápido. Recomendado fazer depois.
- **Category**: direction
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

Pedido do operador (2026-08-12): *"precisamos, dentro de gestão, ter uma parte
de leads, somente com os clientes que têm cadastro e nunca compraram e os
clientes que tentaram comprar porém tiveram o pedido cancelado… os clientes com
o pedido cancelado têm que ser prioridade pois é mais fácil de converter venda,
então ter filtro de 'Clientes Cancelados' e 'Apenas Cadastro'"*.

Essas pessoas hoje são **invisíveis** no painel. A aba Clientes & Vendas mostra
quem comprou; quem se cadastrou e não comprou, ou teve o pedido cancelado,
nunca aparece em lugar nenhum — mesmo tendo telefone e e-mail no banco.

### Os números (medidos no banco em 2026-08-12)

| Grupo | Quantos | Por que importa |
|---|---|---|
| **Clientes Cancelados** — só têm pedido cancelado, nunca converteram | **5.223** | Escolheram produto, preencheram dados, e algo travou. Mais fáceis de converter — prioridade do operador |
| **Apenas Cadastro** — nenhum pedido, nunca | **8.615** | Demonstraram interesse e pararam antes de escolher |
| Total | **13.838** | |

Para contexto: a base tem 49.324 clientes e 70.688 pedidos, dos quais **17.455
estão cancelados** (situação `"Pedido Cancelado"`, `cancelado = 1`).

**Decisão do operador (2026-08-12), já tomada**: quem tem pedido cancelado
**mas também já comprou de verdade** em outro pedido **não entra** — esse é
cliente, e aparece na aba Clientes & Vendas e nas Sugestões de WhatsApp. Leads
são só quem **nunca converteu**. É isso que mantém a lista acionável e as duas
telas sem sobreposição.

## Estado atual

### 1. Como se acrescenta uma aba na Gestão — DOIS lugares

⚠️ Mexer só num deles é o erro clássico: a aba existe mas não aparece no menu,
ou aparece e cai na aba padrão ao clicar.

**(a) `web/inc/roles.php`**

`GESTAO_SUB` (linhas 45-55) e `GESTAO_TABS` (linhas 64-73):
```php
const GESTAO_TABS = [
  ['clientes',  'Clientes & Vendas', 'users',       ['admin', 'analitico', 'loja', 'vendedor']],
  ['trafego',   'Tráfego × Vendas',  'trending-up', ['admin', 'analitico', 'loja', 'social']],
  ['produtos',  'Produtos',          'boxes',       ['admin', 'analitico', 'loja', 'vendedor']],
  ['processos', 'Processos',         'factory',     []],
];
```

**(b) `web/app-gestao.js`** — linha 16 e linhas 197-200:
```js
const GES_TABS_VALIDAS = ['clientes', 'trafego', 'produtos'];
```
```js
  if (GES_TAB === 'clientes') return renderClientes();
  if (GES_TAB === 'trafego') return renderTrafego();
```

### 2. Os dados — como identificar cada grupo

Tabela `pedidos`: `numero`, `cliente_id`, `data_criacao`, `situacao`,
`cancelado` (INTEGER, default 0), `valor_total`, …

Distribuição real de `situacao` × `cancelado` (medida em 2026-08-12, as maiores):

| situação | cancelado | linhas |
|---|---|---|
| Pedido Entregue | 0 | 52.111 |
| **Pedido Cancelado** | **1** | **17.455** |
| Pagamento devolvido | 0 | 357 |
| Pedido Enviado | 0 | 224 |
| Pedido Pago | 0 | 162 |
| Pagamento devolvido | 1 | 138 |

⚠️ **Note as duas linhas incoerentes**: existe 1 pedido com
`situacao = 'Pedido Cancelado'` e `cancelado = 0`, e 1 com
`situacao = 'Pedido Pago'` e `cancelado = 1`. São ruído de dado. **Use a coluna
`cancelado`** como fonte da verdade (é o que o resto do sistema usa,
inclusive `web/api/clientes.php`), não a string `situacao`.

**Definições a implementar**:

- **Apenas Cadastro** = cliente sem **nenhuma** linha em `pedidos`.
- **Clientes Cancelados** = cliente que tem ao menos um pedido com
  `cancelado = 1` **e nenhum** com `cancelado = 0`.

Cuidado com a segunda: ela é "todos os pedidos cancelados", não "algum pedido
cancelado". Um `GROUP BY cliente_id HAVING SUM(cancelado = 0) = 0` expressa
isso corretamente.

### 3. 🔴 Performance — leia antes de escrever a query

O banco **não tem `ANALYZE`** (`sqlite_stat1` não existe). Sem estatísticas, num
`EXISTS` correlacionado o planner escolhe `idx_pedidos_cancelado`, que tem
**cardinalidade 2**, e varre a tabela para cada linha externa. Isso **já
derrubou** o filtro por cidade desta aba em 2026-08-07 — a query não terminou
em 5 minutos.

E este plano é **exatamente** o tipo de consulta que cai nessa armadilha:
"clientes que NÃO têm pedido" e "clientes cujos pedidos são todos cancelados"
pedem `NOT EXISTS` no primeiro impulso.

**Use `LEFT JOIN … IS NULL` ou `GROUP BY … HAVING` em CTE**, no molde do CTE
`agg` de `web/api/clientes.php:162-170`. E rode `EXPLAIN QUERY PLAN` (Passo 4).

Referência de que dá para fazer rápido: as contagens deste plano foram medidas
com `LEFT JOIN … WHERE p.numero IS NULL` e com
`GROUP BY cliente_id HAVING …`, ambas terminando em segundos.

🔴 **GOTCHAs de data** (se você filtrar por período): `data_criacao` usa **'T'**
como separador e `datetime('now')` usa espaço — comparação lexical dá errado.
Use `date()`/`julianday()`. E `now` no SQLite é **UTC**; a convenção do repo é
`'-3 hours'`.

### 4. O que você reusa do plano 222

- `abreFichaCliente(id)` — modal com endereço, telefone, e-mail e botões.
- `waLink(tel)` — monta `https://wa.me/55…`.
- `api/clientes.php?ficha=<id>` — detalhe sob demanda, com papel checado no
  servidor.

### 5. Padrões a copiar

- **Paginação**: `CLI_PAGE`/`CLI_PER`/`drawCliPager()`
  (`web/app-gestao.js:912`) e `LIMIT :per OFFSET :offset` **com bind**
  (`web/api/clientes.php:353`).
- **Ordenação**: `sortableTh`/`bindSort` de `web/app-shared.js:225-239`.
- **Estilo de tabela** (referência do site): cabeçalho
  `text-left text-[11px] uppercase tracking-wide text-slate-500` e
  `<th class="pb-2 pr-4 font-medium">` — **`font-medium` obrigatório**, senão o
  `<th>` herda o bold do navegador.

## 🔒 PII

Mesmas regras do plano 222:
- A **listagem não devolve telefone/endereço**; o contato vem do `?ficha=<id>`.
- Mesma restrição de papel da aba Clientes.
- Rode `bash deploy/checar-pii-no-git.sh` antes de terminar.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe do PHP | `php -l web/api/clientes.php` | sem erro |
| Sintaxe do PHP (roles) | `php -l web/inc/roles.php` | sem erro |
| Sintaxe do JS | `node --check web/app-gestao.js` | exit 0 |
| PII | `bash deploy/checar-pii-no-git.sh` | sem achado novo |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |

⚠️ **Verificação no navegador é OBRIGATÓRIA.**

## Escopo

**In scope**:
- `web/inc/roles.php`, `web/app-gestao.js`, `web/api/clientes.php`
- `deploy/test-clientes-leads.sh` — **criar**

**Out of scope**:
- O componente de ficha e o `?ficha=` — vêm do plano 222.
- A aba Clientes & Vendas, a aba Sugestões e suas queries.
- Qualquer escrita: esta tela é **somente leitura**. Não marque lead como
  "contatado" nem crie campo novo no banco — seria migração de schema e outra
  decisão.

## Git workflow

- Branch: `advisor/224-aba-leads`
- Conventional commits em português.
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: registrar a aba nos dois lugares

**(a)** `web/inc/roles.php`:
- `GESTAO_SUB`: `'leads' => ['admin', 'analitico', 'loja', 'vendedor'],`
- `GESTAO_TABS`: `['leads', 'Leads', 'user-plus', ['admin', 'analitico', 'loja', 'vendedor']],`

**(b)** `web/app-gestao.js`:
- linha 16: acrescente `'leads'` a `GES_TABS_VALIDAS`
- linha ~199: `if (GES_TAB === 'leads') return renderLeads();`

⚠️ O ícone precisa existir no **lucide**; confirme no navegador.

**Verify**:
```bash
php -l web/inc/roles.php && node --check web/app-gestao.js
grep -c "leads" web/inc/roles.php    # → ≥ 2
```

### Passo 2: o recorte no backend

Em `web/api/clientes.php`, acrescente `recorte=leads` com o parâmetro
`grupo`, whitelist `['cancelados', 'cadastro', 'todos']`, default `todos`.

```php
/* Plano 224: LEADS = quem NUNCA converteu. Duas origens:
     · cancelados → tem pedido, todos cancelados (5.223 em 2026-08-12)
     · cadastro   → nenhum pedido                (8.615 em 2026-08-12)
   Quem tem pedido cancelado MAS também comprou de verdade NÃO é lead — é cliente,
   e já aparece em Clientes & Vendas (decisão do operador, 2026-08-12). Sem isso a
   lista encheria de gente que já compra e deixaria de ser acionável.
   ⚠️ NÃO use EXISTS correlacionado aqui: sem ANALYZE, o planner pega
   idx_pedidos_cancelado (cardinalidade 2) e a query não termina — foi o que
   derrubou o filtro por cidade em 2026-08-07. Use LEFT JOIN / GROUP BY HAVING. */
```

Colunas devolvidas (sem PII): `cliente_id`, `nome`, `email`, `cidade`,
`estado`, `data_criacao` (cadastrado em), `grupo` (`'cancelados'` ou
`'cadastro'`), e para os cancelados: `pedidos_cancelados` (quantos) e
`ultima_tentativa` (data do pedido cancelado mais recente) — é o que diz ao
operador quão quente é o lead.

Paginação: **50 por página**, `LIMIT :per OFFSET :offset` com bind.
Ordenação padrão: `ultima_tentativa DESC` para cancelados (o mais recente
primeiro, que é o mais fácil de converter) e `data_criacao DESC` para cadastro.

**Verify**: `php -l web/api/clientes.php` → sem erro

### Passo 3: a tela

Crie `renderLeads()` em `web/app-gestao.js`. Elementos:

1. **Chips de grupo**: `Clientes Cancelados` · `Apenas Cadastro` · `Todos`,
   com a contagem de cada um. ⚠️ **"Clientes Cancelados" deve nascer
   selecionado** — o operador disse que são prioridade.
2. **Tabela** no estilo da de Clientes:
   `Cliente` · `Grupo` · `Local` · `Cadastrado em` · `Tentativas` ·
   `Última tentativa` · `Ação`
   - `Grupo` usa `gesTag()`: "Cancelado" em âmbar, "Só cadastro" em slate.
   - Para o grupo `cadastro`, `Tentativas` e `Última tentativa` ficam `—`.
3. **Ordenação clicável** com `sortableTh`/`bindSort`; como pagina no servidor,
   o `onChange` refaz a busca (molde: `web/app-gestao.js:793`).
4. **Paginador** no molde de `drawCliPager()`.
5. **Clique no nome → `abreFichaCliente()`** (plano 222). Nunca a Loja
   Integrada.
6. Uma linha de explicação abaixo do título, para a tela se explicar sozinha:
   *"Leads são pessoas que nunca compraram. Quem teve pedido cancelado mas
   comprou em outra ocasião aparece em Clientes & Vendas."*

**Verify**: `node --check web/app-gestao.js` → exit 0

### Passo 4: provar que a query não trava

🔴 **Obrigatório.**

### As duas queries já foram validadas — comece por elas

Escritas e **medidas em 2026-08-12** contra o banco real. Use como base.

**"Clientes Cancelados"** (tem pedido, todos cancelados):

```sql
WITH agg AS (
  SELECT p.cliente_id AS cid,
         SUM(CASE WHEN p.cancelado = 0 THEN 1 ELSE 0 END) AS validos,
         SUM(CASE WHEN p.cancelado = 1 THEN 1 ELSE 0 END) AS cancelados,
         MAX(CASE WHEN p.cancelado = 1 THEN p.data_criacao END) AS ultima_tentativa
  FROM pedidos p GROUP BY p.cliente_id
)
SELECT c.id, c.nome, c.email, c.cidade, c.estado, c.data_criacao,
       agg.cancelados, agg.ultima_tentativa
FROM clientes c JOIN agg ON agg.cid = c.id
WHERE agg.validos = 0 AND agg.cancelados > 0
ORDER BY agg.ultima_tentativa DESC
LIMIT 50 OFFSET 0;
```

**Medido**: 5.223 linhas, **50 ms a quente** (3 execuções: 51/47/50 ms).

Plano de execução obtido — limpo, sem subquery correlacionada:
```
|--CO-ROUTINE agg
|  `--SCAN p USING INDEX idx_pedidos_cliente
|--SCAN agg
|--SEARCH c USING INTEGER PRIMARY KEY (rowid=?)
`--USE TEMP B-TREE FOR ORDER BY
```

⚠️ Note que o `validos = 0 AND cancelados > 0` está no `WHERE` **de fora**, sobre
o CTE agregado — é isso que expressa "**todos** os pedidos cancelados" e evita o
`EXISTS` correlacionado. Não reescreva como `NOT EXISTS`.

**"Apenas Cadastro"** (nenhum pedido) — validado com `LEFT JOIN … IS NULL`:

```sql
SELECT count(*) FROM clientes c
LEFT JOIN pedidos p ON p.cliente_id = c.id
WHERE p.numero IS NULL;
```
**Medido**: 8.615 linhas.

### ⚠️ Como ler o plano de execução — a distinção que importa

O que é patológico neste banco **não é o índice `idx_pedidos_cancelado` em si**,
é ele dentro de **subquery correlacionada**:

| padrão | veredito |
|---|---|
| `SEARCH … idx_pedidos_cancelado` dentro de **`CORRELATED SCALAR SUBQUERY`** | 🔴 **PARE** — varre a tabela para cada linha externa. Foi isto que fez a query do filtro por cidade não terminar em 5 min (2026-08-07) |
| `SEARCH … idx_pedidos_cancelado` num **CO-ROUTINE / CTE** com `GROUP BY` | ✅ **ok** — varredura única. A query irmã do plano 223 faz isso em 50 ms |

Não pare só porque viu o nome do índice. Pare se vir `CORRELATED`.

### Verificação

```bash
sqlite3 collector/data/clientes.sqlite "EXPLAIN QUERY PLAN <sua query>"
```

Meça **quente contra quente**, 3 repetições (use `.timer on` num arquivo `.sql`
com a query repetida), considerando a última.

- **Esperado**: abaixo de ~1 s (as referências acima fazem em 0,05 s). Acima de
  2 s, reporte o número e o plano de execução antes de seguir.
- ⚠️ A primeira medição a frio pode dar mais de 100× o valor real — não conclua
  nada da primeira.

### Passo 5: teste do endpoint

Crie `deploy/test-clientes-leads.sh` no molde de
`deploy/test-clientes-publico.sh`. Fixtures e casos:

| Fixture | `grupo=cancelados` | `grupo=cadastro` |
|---|---|---|
| cliente sem nenhum pedido | não aparece | **aparece** |
| cliente com 1 pedido cancelado, nenhum válido | **aparece** | não aparece |
| cliente com 1 cancelado **e** 1 entregue | **não aparece** | não aparece |
| cliente só com pedido entregue | não aparece | não aparece |

Mais:
- `grupo=xxx` inválido → cai em `todos`, nunca 500
- `page=2&per=50` → offset correto, sem repetir linha
- papel `social` → **403**
- a resposta **não** contém a chave `telefone`

⚠️ A terceira linha da tabela é **o caso que define esta aba**. Se ela falhar,
a lista de leads vai encher de cliente ativo.

**Verify**: `bash deploy/test-clientes-leads.sh` → todos "ok", sem "FALHA"

### Passo 6: verificar no navegador (obrigatório)

1. `php -S 127.0.0.1:8080 -t web`
2. `http://127.0.0.1:8080/gestao.php?tab=leads`
3. Confirme:
   - [ ] A aba **Leads** aparece no menu lateral.
   - [ ] O chip **"Clientes Cancelados" nasce selecionado**.
   - [ ] As contagens dos chips são da ordem de **5.223** (cancelados) e
         **8.615** (cadastro) — o banco local pode diferir de produção, mas a
         ordem de grandeza deve bater.
   - [ ] Ninguém que já comprou de verdade aparece em nenhum dos dois grupos.
   - [ ] "Apenas Cadastro" mostra `—` em Tentativas e Última tentativa.
   - [ ] A paginação funciona (página 2 traz gente diferente).
   - [ ] Clicar no nome abre a **ficha** (modal), **não** a Loja Integrada.
   - [ ] Na ficha, o **WhatsApp** abre `wa.me` com o número certo.
   - [ ] Ordenar por "Última tentativa" funciona.
4. Console (F12): **nenhum erro**.

**Verify**: os 9 checkboxes, console limpo.

## Test plan

**Teste a escrever**: `deploy/test-clientes-leads.sh` (Passo 5). O caso
decisivo é o cliente com **um cancelado e um entregue**: ele **não** pode
aparecer. É a regra que o operador decidiu e a que separa esta aba da de
Clientes.

Rede de segurança:
```bash
bash deploy/test-clientes-publico.sh
```
→ sem "FALHA".

## Done criteria

- [ ] `php -l web/api/clientes.php` e `php -l web/inc/roles.php` → sem erro
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `grep -c "leads" web/inc/roles.php` → ≥ 2
- [ ] `grep -c "renderLeads" web/app-gestao.js` → ≥ 2
- [ ] `bash deploy/test-clientes-leads.sh` → sem "FALHA", incluindo o caso
      "cancelado + entregue não aparece"
- [ ] `bash deploy/test-clientes-publico.sh` → sem "FALHA"
- [ ] `bash deploy/checar-pii-no-git.sh` → sem achado novo
- [ ] `EXPLAIN QUERY PLAN` sem subquery correlacionada em
      `idx_pedidos_cancelado`
- [ ] Query abaixo de ~1 s a quente (reporte o número)
- [ ] A resposta de `?recorte=leads` **não** contém `telefone`
- [ ] Os 9 checkboxes do Passo 6 confirmados, console sem erro
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte se:

- O plano 222 não estiver pronto.
- `EXPLAIN QUERY PLAN` mostrar `idx_pedidos_cancelado` dentro de uma
  **`CORRELATED SCALAR SUBQUERY`**, ou a query passar de 2 s a quente.
  ⚠️ Ver o Passo 4: o índice aparecer num CO-ROUTINE/CTE é **normal e rápido** —
  não pare por isso.
- Aparecer na lista alguém que já comprou de verdade — a regra do operador foi
  violada.
- Você se vir criando coluna nova no banco (ex.: "lead contatado"). Isso é
  migração de schema e está fora de escopo; e neste projeto DDL nova chega em
  produção pelo caminho de escrita dos webhooks, não por deploy — é decisão
  separada.

## Maintenance notes

- **A linha divisória é "nunca converteu".** Um lead que compra deixa de ser
  lead automaticamente na próxima carga — não há estado a manter, e é de
  propósito: sem coluna de estado, não há o que dessincronizar.
- **`cancelado` é a fonte da verdade**, não `situacao`. Há 2 linhas
  incoerentes entre as duas colunas no banco (medido em 2026-08-12); se alguém
  trocar o predicado para casar a string, esses casos mudam de lado.
- **O que revisar no PR**: (1) `EXPLAIN QUERY PLAN` colado na descrição; (2) o
  caso "cancelado + entregue"; (3) que a listagem não traz telefone.
- **Deferido de propósito**: marcar lead como contatado, registrar resultado do
  contato, e integrar com o bot de WhatsApp. Tudo isso é escrita e mudaria o
  desenho — se o operador quiser, é outro plano, provavelmente com tabela
  própria.
