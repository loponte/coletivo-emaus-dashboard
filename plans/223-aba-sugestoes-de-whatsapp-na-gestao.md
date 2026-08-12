# Plano 223: nova aba "Sugestões de WhatsApp" na Gestão — quem chamar, em ordem de valor

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/api/clientes.php web/app-gestao.js web/inc/roles.php`
> Se algum arquivo mudou, compare com "Estado atual" antes de prosseguir; se
> não bater, trate como STOP condition.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (nova aba + query nova sobre 70 mil pedidos — leia a seção de performance)
- **Depends on**: **`plans/222-o-quadradinho-da-loja-integrada-vira-a-ficha-do-cliente.md`**
  — esta aba reusa o endpoint `?ficha=` e o componente `abreFichaCliente()`
  criados lá. **Não comece antes de o 222 estar pronto.**
- **Category**: direction
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

Pedido do operador (2026-08-12): *"criar uma aba dentro de gestão, uma aba de
sugestão de clientes para chamar no whatsapp, clientes que não compram há 3
meses ou que tem pouco pedido em diante, com páginas e quando clicar no nome do
cliente não entrar na loja integrada, aparecer todas as informações do cliente
direto ali (…) e link para mandar mensagem para o número de whatsapp, email"*.

Hoje não existe nenhuma tela que responda "quem eu deveria chamar hoje?".

### O número que decide o desenho desta tela

Medido no banco em 2026-08-12: **34.465 dos 35.486 compradores (97%) não
compram há 90 dias ou mais.** O critério "3 meses" sozinho devolve praticamente
a base inteira — e uma lista de 34 mil pessoas não é acionável.

Distribuição por recência (clientes com ao menos 1 pedido não cancelado):

| Sumido há | Clientes | Recorrentes (2+ pedidos) | Gasto histórico |
|---|---|---|---|
| menos de 90d (ativo) | 1.021 | 354 | R$ 464 mil |
| **90–180d** | **784** | 231 | R$ 299 mil |
| 180–365d | 2.617 | 801 | R$ 949 mil |
| 1–2 anos | 5.010 | 1.524 | R$ 1,76 mi |
| 2+ anos | 26.054 | 5.939 | R$ 8,09 mi |

Por isso a tela **ranqueia**, não só filtra. **Decisão do operador
(2026-08-12)**: lista ordenada por **valor + recência**, com **filtro de faixa**
de tempo sem comprar, **50 por página** e **sem teto** de resultados.

## Estado atual

### 1. Como se acrescenta uma aba na Gestão — são DOIS lugares

⚠️ Esta é a parte que mais se erra. Mexer só no JS faz a aba existir mas não
aparecer no menu; mexer só no PHP faz aparecer no menu e cair na aba padrão.

**(a) `web/inc/roles.php`** — a lista e as permissões.

`GESTAO_SUB` (linhas 45-55) — o sub-recurso e quem pode:
```php
const GESTAO_SUB = [
  'clientes' => ['admin', 'analitico', 'loja', 'vendedor'],
  'ga4'      => ['admin', 'analitico', 'loja', 'social'],
  'processos' => [],
];
```

`GESTAO_TABS` (linhas 64-73) — o item do menu, `[chave, rótulo, ícone, papéis]`:
```php
const GESTAO_TABS = [
  ['clientes',  'Clientes & Vendas', 'users',       ['admin', 'analitico', 'loja', 'vendedor']],
  ['trafego',   'Tráfego × Vendas',  'trending-up', ['admin', 'analitico', 'loja', 'social']],
  ['produtos',  'Produtos',          'boxes',       ['admin', 'analitico', 'loja', 'vendedor']],
  ['processos', 'Processos',         'factory',     []],
];
```
(Lista de papéis vazia = some do menu **e** bloqueia o acesso — é o idioma
usado para desativar uma aba.)

**(b) `web/app-gestao.js`** — a aba válida e o roteamento.

Linha 16:
```js
const GES_TABS_VALIDAS = ['clientes', 'trafego', 'produtos'];
```

Linhas 197-200:
```js
  if (GES_TAB === 'clientes') return renderClientes();
  if (GES_TAB === 'trafego') return renderTrafego();
  if (GES_TAB === 'produtos') return renderProdutos();
  if (GES_TAB === 'processos') return renderProcessos();
```

O comentário das linhas 10-15 explica o mecanismo e como reativar uma aba —
leia-o antes de mexer.

### 2. O banco (medido em 2026-08-12)

`collector/data/clientes.sqlite` — 49.324 clientes, 70.688 pedidos.

Tabela `pedidos`: `numero`, `cliente_id`, `data_criacao`, `situacao`,
`cancelado`, `valor_total`, … Índices existentes: `idx_pedidos_cliente`,
`idx_pedidos_data`, `idx_pedidos_cancelado`.

Tabela `clientes`: `id`, `email`, `nome`, `telefone`, `cidade`, `estado`,
`cep`, `bairro`, `endereco`, `tipo`, `cnpj`, …

🔴 **GOTCHAs de data neste banco** (valem para qualquer query nova de pedido):

- **`data_criacao` usa 'T' como separador** (`2020-09-21T00:09:50`), enquanto
  `datetime('now')` usa espaço. Comparar string direto dá errado, porque
  `'T' > ' '`. **Use `date()`/`datetime()`/`julianday()` para parsear**, nunca
  comparação lexical.
- **`now` do SQLite é UTC.** A convenção deste repositório é `'-3 hours'` —
  veja `web/api/metas.php`.

🔴 **O banco não tem `ANALYZE`** (`sqlite_stat1` não existe). Sem estatísticas,
num `EXISTS` correlacionado o planner escolhe `idx_pedidos_cancelado`, que tem
**cardinalidade 2** (52 mil linhas em `cancelado=0`, 17 mil em `1`), e varre a
tabela inteira para cada linha externa. Isso **já derrubou** o filtro por
cidade desta mesma aba em 2026-08-07: a query não terminou em 5 minutos e o
usuário via "Não consegui carregar os clientes agora."

**Portanto**: escreva a query com **agregação (`GROUP BY`) em CTE**, no mesmo
formato que `web/api/clientes.php` já usa (o CTE `agg`), e **não** com `EXISTS`
correlacionado. E rode `EXPLAIN QUERY PLAN` antes de dar por pronto (Passo 4).

### 3. O CTE que já existe e você deve imitar

`web/api/clientes.php:162-170`, o CTE `agg`:

```sql
WITH agg AS (
  SELECT p.cliente_id AS cid, COUNT(*) AS total_pedidos, SUM(p.valor_total) AS total_gasto,
         MAX(p.data_criacao) AS ultima_compra,
         …
```

E o cálculo de dias sem comprar, no `$selectCols` (linha ~345):
```sql
  CASE WHEN agg.ultima_compra IS NULL THEN NULL
       ELSE CAST(julianday('now') - julianday(agg.ultima_compra) AS INTEGER) END AS dias_sem_comprar
```

⚠️ **Critério de pedido**: esta aba corta por **`cancelado = 0`**, e isso é uma
**divergência consciente** documentada em `web/api/clientes.php:156-161` (as
outras telas usam `PEDIDO_PAGO_SQL`). Use o **mesmo critério da aba Clientes**
(`cancelado = 0`) para que os números batam entre as duas telas. Não alinhe com
`PEDIDO_PAGO_SQL` aqui.

### 4. O que você reusa do plano 222 (não reescreva)

- `abreFichaCliente(id)` — o modal com endereço, telefone, e-mail e os botões.
- `waLink(tel)` — monta `https://wa.me/55…`, normalizando não-dígitos.
- `api/clientes.php?ficha=<id>` — o endpoint de detalhe, já com checagem de
  papel no servidor.

### 5. Paginação — o padrão a copiar

A aba Clientes já pagina: `CLI_PAGE`, `CLI_PER`, `drawCliPager()`
(`web/app-gestao.js:912`), e no backend `LIMIT :per OFFSET :offset`
(`web/api/clientes.php:353`) com **bind**, não interpolação. Copie esse padrão.

### Convenções deste repositório

- **PHP sem framework**, PDO com bind nomeado. Nunca interpole request em SQL.
- **JS vanilla, sem build.** `esc()`, `nf()`, `brl()`, `dmy()`, `gesTag()`.
- **Comentários em português** explicando o *porquê*.

## 🔒 PII

Esta tela lista pessoas reais para serem contatadas. Valem as mesmas regras do
plano 222:

- A **listagem não devolve telefone/endereço** — só o suficiente para decidir
  (nome, cidade, pedidos, gasto, dias sem comprar). O contato vem do
  `?ficha=<id>`, sob demanda, quando o operador abre a ficha.
- **Mesma restrição de papel** da aba Clientes.
- Rode `bash deploy/checar-pii-no-git.sh` antes de terminar.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe do PHP | `php -l web/api/clientes.php` | `No syntax errors detected` |
| Sintaxe do PHP (roles) | `php -l web/inc/roles.php` | `No syntax errors detected` |
| Sintaxe do JS | `node --check web/app-gestao.js` | exit 0 |
| PII | `bash deploy/checar-pii-no-git.sh` | sem achado novo |
| Testes de clientes | `bash deploy/test-clientes-publico.sh` | sem "FALHA" |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |

⚠️ **Verificação no navegador é OBRIGATÓRIA.**

## Escopo

**In scope**:
- `web/inc/roles.php` — registrar a aba
- `web/app-gestao.js` — aba válida, roteamento e a tela
- `web/api/clientes.php` — o recorte `?recorte=sugestoes`
- `deploy/test-clientes-sugestoes.sh` — **criar**

**Out of scope** (NÃO toque):
- O componente de ficha e o endpoint `?ficha=` — vêm prontos do plano 222.
- A aba Clientes & Vendas e sua query — esta aba é nova e separada.
- `PEDIDO_PAGO_SQL` / a divergência de critério documentada.
- A aba "Leads" — é outro plano; **não** misture leads (quem nunca comprou)
  aqui. Esta aba é só de **quem já comprou** e sumiu.

## Git workflow

- Branch: `advisor/223-aba-sugestoes-whatsapp`
- Conventional commits em português. Exemplo real:
  `feat(processos): API devolve meta e feito TOTAIS por setor`
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: registrar a aba nos dois lugares

**(a)** Em `web/inc/roles.php`:
- `GESTAO_SUB`: acrescente
  `'sugestoes' => ['admin', 'analitico', 'loja', 'vendedor'],`
- `GESTAO_TABS`: acrescente
  `['sugestoes', 'Sugestões de WhatsApp', 'message-circle', ['admin', 'analitico', 'loja', 'vendedor']],`
  — logo **depois** de `clientes`, para ficar adjacente no menu.

**(b)** Em `web/app-gestao.js`:
- linha 16: `const GES_TABS_VALIDAS = ['clientes', 'sugestoes', 'trafego', 'produtos'];`
- linha ~198: `if (GES_TAB === 'sugestoes') return renderSugestoes();`

⚠️ O ícone deve ser um nome válido do **lucide** (a biblioteca usada). Se
`message-circle` não renderizar, escolha outro que exista — confira no
navegador, não no chute.

**Verify**:
```bash
php -l web/inc/roles.php
node --check web/app-gestao.js
grep -c "sugestoes" web/inc/roles.php     # → ≥ 2
grep -c "sugestoes" web/app-gestao.js     # → ≥ 2
```

### Passo 2: o recorte no backend

Em `web/api/clientes.php`, acrescente `sugestoes` como valor de `recorte`.

Regra de quem entra:
- **já comprou** (tem ao menos 1 pedido com `cancelado = 0`), **e**
- `dias_sem_comprar >= 90`.

Parâmetros aceitos:
- `faixa` — whitelist `['90_180', '180_365', '1_2a', '2a_mais', 'todas']`,
  default `todas`. Traduz para um intervalo de `dias_sem_comprar`.
- `page` / `per` — paginação, **50 por página** (o operador decidiu), com
  `LIMIT :per OFFSET :offset` **com bind**.
- `sort` / `dir` — reaproveite a whitelist de ordenação que o arquivo já usa
  para a listagem. Default: `total_gasto` / `desc`.

Colunas devolvidas (sem PII): `cliente_id`, `nome`, `email`, `local_cidade`,
`local_estado`, `total_pedidos`, `total_gasto`, `ultima_compra`,
`dias_sem_comprar`, `atacado`, `max_pecas_pedido`, `pessoa_juridica`.
Mais o `total` de linhas do recorte, para o paginador.

⚠️ **Sem `EXISTS` correlacionado.** Monte com `GROUP BY` em CTE, no molde do
`agg` que já existe. E use `julianday()` para a diferença de dias — nunca
comparação de string.

```php
/* Plano 223: "quem chamar no WhatsApp". Só quem JÁ comprou e sumiu — leads que nunca
   compraram são outra aba. O corte de 90 dias sozinho pega 97% da base (34.465 de
   35.486, medido em 2026-08-12), por isso a tela ordena por VALOR e oferece faixa de
   recência: a lista útil está entre 90 e 365 dias, onde estão ~3.400 pessoas. */
```

**Verify**: `php -l web/api/clientes.php` → `No syntax errors detected`

### Passo 3: a tela

Crie `renderSugestoes()` em `web/app-gestao.js`, no molde de
`renderClientes()`. Elementos:

1. **Chips de faixa** — `90–180 dias`, `6–12 meses`, `1–2 anos`, `2+ anos`,
   `Todas`. Mostre a contagem de cada faixa ao lado do rótulo.
2. **Tabela** com as colunas, no **mesmo estilo da tabela de Clientes** (é a
   referência de layout do site):
   `Cliente` · `Tipo` · `Local` · `Sem comprar` · `Última compra` · `Pedidos` ·
   `Total gasto` · `Ação`
   Cabeçalho: `<tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">`
   e `<th class="pb-2 pr-4 font-medium">` — **`font-medium` é obrigatório**, sem
   ele o `<th>` herda o bold padrão do navegador.
3. **Ordenação clicável** reusando `sortableTh`/`bindSort` de `app-shared.js`.
   Como a lista é **paginada no servidor**, o `bindSort` deve refazer a busca
   (como faz a aba Clientes em `web/app-gestao.js:793`), não ordenar local.
4. **Paginador** no molde de `drawCliPager()`.
5. **Clique no nome → abre a ficha** (`abreFichaCliente(c.cliente_id)`, do
   plano 222). O operador pediu explicitamente que **não** vá para a Loja
   Integrada.
6. **Botão de WhatsApp na linha** — atalho direto, sem precisar abrir a ficha.
   Como a listagem **não traz telefone** (regra de PII), o botão chama
   `abreFichaCliente()`; ou, se preferir ir direto, busque a ficha no clique e
   só então abra o `wa.me`. **Não** traga telefone na listagem para encurtar
   isso.

**Verify**: `node --check web/app-gestao.js` → exit 0

### Passo 4: provar que a query não trava

🔴 **Obrigatório** — este banco já derrubou uma tela por plano de query ruim.

### A query já foi validada — comece por ela

Esta forma foi escrita e **medida em 2026-08-12** contra o banco real. Use-a
como base em vez de inventar outra:

```sql
WITH agg AS (
  SELECT p.cliente_id AS cid, COUNT(*) AS total_pedidos, SUM(p.valor_total) AS total_gasto,
         MAX(p.data_criacao) AS ultima_compra
  FROM pedidos p WHERE p.cancelado = 0 GROUP BY p.cliente_id
)
SELECT c.id, c.nome, c.email, c.cidade, c.estado,
       agg.total_pedidos, agg.total_gasto, agg.ultima_compra,
       CAST(julianday('now','-3 hours') - julianday(agg.ultima_compra) AS INTEGER) AS dias
FROM clientes c JOIN agg ON agg.cid = c.id
WHERE CAST(julianday('now','-3 hours') - julianday(agg.ultima_compra) AS INTEGER) >= 90
ORDER BY agg.total_gasto DESC
LIMIT 50 OFFSET 0;
```

**Medido**: 34.464 linhas, **50 ms a quente** (3 execuções: 50/50/47 ms).

Plano de execução obtido:
```
|--CO-ROUTINE agg
|  |--SEARCH p USING INDEX idx_pedidos_cancelado (cancelado=?)
|  `--USE TEMP B-TREE FOR GROUP BY
|--SCAN agg
|--SEARCH c USING INTEGER PRIMARY KEY (rowid=?)
`--USE TEMP B-TREE FOR ORDER BY
```

### ⚠️ Como ler esse plano — a distinção que importa

Note que `idx_pedidos_cancelado` **aparece**, e mesmo assim a query roda em
50 ms. **Isso é aceitável.** O que é patológico neste banco não é o índice em
si, é o índice dentro de **subquery correlacionada**:

| padrão | veredito |
|---|---|
| `SEARCH … idx_pedidos_cancelado` dentro de **`CORRELATED SCALAR SUBQUERY`** | 🔴 **PARE** — varre a tabela para cada linha externa. Foi isto que fez a query do filtro por cidade não terminar em 5 min (2026-08-07) |
| `SEARCH … idx_pedidos_cancelado` num **CO-ROUTINE / CTE** com `GROUP BY` | ✅ **ok** — varredura única, medida em 50 ms |

Não pare só porque viu o nome do índice. Pare se vir `CORRELATED`.

### Verificação

```bash
sqlite3 collector/data/clientes.sqlite "EXPLAIN QUERY PLAN <sua query>"
```

Meça o tempo **quente contra quente, com repetição** — use `.timer on` num
arquivo `.sql` com a query repetida 3 vezes, e considere a última:

⚠️ A primeira medição a frio pode dar mais de 100× o valor real neste banco —
não conclua nada da primeira.

**Esperado**: abaixo de ~1 s a quente (a referência acima faz em 0,05 s). Se
passar de 2 s, reporte o número medido e o `EXPLAIN QUERY PLAN` antes de seguir.

ℹ️ **Sobre o número exato**: a contagem oscila com o dia e com o fuso — medi
34.465 com `'now'` e 34.464 com `'now','-3 hours'`. Use sempre `'-3 hours'` (a
convenção do repo, já que `now` no SQLite é UTC); um cliente a mais ou a menos
na fronteira dos 90 dias é esperado, não é bug.

### Passo 5: teste do endpoint

Crie `deploy/test-clientes-sugestoes.sh` no molde de
`deploy/test-clientes-publico.sh`. Casos:

| Caso | Espera |
|---|---|
| cliente com pedido há 200 dias | **aparece** |
| cliente com pedido há 10 dias | **não aparece** |
| cliente **sem nenhum** pedido | **não aparece** (é lead, outra aba) |
| cliente só com pedido **cancelado** | **não aparece** |
| `faixa=90_180` | só quem está na janela |
| `faixa=xxx` (inválida) | cai em `todas`, nunca 500 |
| `page=2&per=50` | offset correto, sem repetir linha da página 1 |
| papel `social` | **403** (não está na lista de papéis) |

**Verify**: `bash deploy/test-clientes-sugestoes.sh` → todos "ok", sem "FALHA"

### Passo 6: verificar no navegador (obrigatório)

1. `php -S 127.0.0.1:8080 -t web`
2. `http://127.0.0.1:8080/gestao.php?tab=sugestoes`
3. Confirme:
   - [ ] A aba **aparece no menu lateral** com o rótulo "Sugestões de WhatsApp".
   - [ ] A lista carrega ordenada por **Total gasto**, do maior para o menor.
   - [ ] Os chips de faixa filtram e as contagens batem com a tabela deste
         plano (90–180d ≈ 784, 180–365d ≈ 2.617 — os números do banco local
         podem diferir dos de produção, mas a ordem de grandeza deve bater).
   - [ ] Ninguém com compra recente (menos de 90 dias) aparece.
   - [ ] Ninguém que **nunca** comprou aparece.
   - [ ] A paginação funciona: página 2 traz clientes diferentes da 1.
   - [ ] Clicar no **nome** abre a **ficha do cliente** (modal), **não** a Loja
         Integrada.
   - [ ] Na ficha, o botão de **WhatsApp** abre `wa.me` com o número certo.
   - [ ] Clicar num cabeçalho reordena (e a lista continua paginada corretamente).
   - [ ] A fonte do cabeçalho está igual à da tabela de Clientes (sem negrito).
4. Console (F12): **nenhum erro**.

**Verify**: os 10 checkboxes, console limpo.

## Test plan

**Testes a escrever**: `deploy/test-clientes-sugestoes.sh` (Passo 5), 8 casos.
Os três primeiros são os que definem a fronteira desta aba — quem já comprou e
sumiu entra; ativo, lead e cancelado ficam de fora.

Modelo estrutural: `deploy/test-clientes-publico.sh`.

Rede de segurança:
```bash
bash deploy/test-clientes-publico.sh
bash deploy/test-clientes-locais.sh
```
→ sem "FALHA" (garantem que a aba Clientes não regrediu).

## Done criteria

- [ ] `php -l web/api/clientes.php` e `php -l web/inc/roles.php` → sem erro
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `grep -c "sugestoes" web/inc/roles.php` → ≥ 2
- [ ] `grep -c "renderSugestoes" web/app-gestao.js` → ≥ 2
- [ ] `bash deploy/test-clientes-sugestoes.sh` → sem "FALHA", 8 casos
- [ ] `bash deploy/test-clientes-publico.sh` → sem "FALHA"
- [ ] `bash deploy/checar-pii-no-git.sh` → sem achado novo
- [ ] `EXPLAIN QUERY PLAN` **não** mostra `idx_pedidos_cancelado` em subquery
      correlacionada
- [ ] Query abaixo de ~1 s a quente (reporte o número medido)
- [ ] A listagem **não** devolve telefone: chame
      `api/clientes.php?recorte=sugestoes` e confirme que a resposta não tem a
      chave `telefone`
- [ ] Os 10 checkboxes do Passo 6 confirmados, console sem erro
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte se:

- O plano 222 não estiver pronto — esta aba depende dele.
- `EXPLAIN QUERY PLAN` mostrar `idx_pedidos_cancelado` dentro de uma
  **`CORRELATED SCALAR SUBQUERY`**. ⚠️ Ver o Passo 4: o índice aparecer num
  CO-ROUTINE/CTE é **normal e rápido** (medido: 50 ms) — não pare por isso.
- A query passar de 2 s a quente.
- Você precisar acrescentar telefone à listagem para o botão de WhatsApp
  funcionar — não precisa; use a ficha.
- A aba aparecer no menu mas cair na aba padrão ao clicar: faltou o
  `GES_TABS_VALIDAS` (o erro clássico dos dois lugares).

## Maintenance notes

- **A fronteira entre esta aba e "Leads" é: já comprou vs nunca comprou.** Se
  um dia alguém quiser juntá-las, lembre que a decisão do operador em
  2026-08-12 foi mantê-las separadas justamente para a lista de leads ficar
  acionável.
- **O corte de 90 dias é calibrável** e provavelmente vai mudar: com 97% da
  base acima dele, o valor real de trabalho está na faixa de 90–365 dias.
  Deixe o corte numa constante nomeada, não espalhado na query.
- **O que revisar no PR**: (1) `EXPLAIN QUERY PLAN` colado na descrição;
  (2) que a listagem não traz telefone; (3) que a aba foi registrada nos dois
  lugares.
