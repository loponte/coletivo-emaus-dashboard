# Plan 204: A lista e a tabela "Por localização" passam a contar a mesma coisa

> **Executor instructions**: Siga este plano passo a passo. Rode TODOS os comandos de
> verificação e confirme o resultado esperado antes de passar ao próximo passo. Se
> qualquer condição da seção "STOP conditions" acontecer, PARE e reporte — não
> improvise. Ao terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 461706b..HEAD -- web/api/clientes.php web/app-gestao.js`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se não baterem,
> trate como STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: MED (muda número na tela — ver "Números que vão mudar")
- **Depends on**: `plans/203-o-filtro-de-cidade-para-de-travar-a-consulta.md`
- **Category**: bug
- **Planned at**: commit `461706b`, 2026-08-07

## Why this matters

Na aba **Gestão → Clientes** há dois blocos que respondem à mesma pergunta e dão
respostas diferentes. Isso é o defeito que destrói a confiança num painel: o operador
não sabe qual dos dois números acreditar.

**Defeito A — o filtro geográfico da lista ignora o período.** A tabela "Por
localização" honra `de`/`ate` (`api/clientes.php:76-77`); o `EXISTS` que filtra a lista
quando você clica numa cidade **não** (`api/clientes.php:227-232`). Medido no banco real:

| janela | tabela "Por localização" diz | lista abaixo diz |
|---|---|---|
| 30 dias, São Paulo | **31 clientes** | **35 clientes** |
| 90 dias, São Paulo | 155 clientes · R$ 32.380,87 | 165 clientes · R$ 34.607,03 |

Os clientes a mais são gente que comprou **dentro** da janela mas com entrega em outra
cidade — o `EXISTS` só exige um pedido em São Paulo em *qualquer* época. Efeito
colateral: o card "Receita" soma pedidos entregues fora da cidade filtrada. Em toda a
base, 23 das 384 cidades divergem.

**Defeito B — a coluna LOCAL mostra o cadastro, o filtro usa a entrega.** A lista filtra
por `pedidos.cidade` mas exibe `clientes.cidade` (`api/clientes.php:294` →
`app-gestao.js:662`). Medido com o filtro "São Paulo" em 90 dias: **23 de 151 linhas
(15%) mostram outra cidade ou "—"**. É exatamente o que o operador viu na tela —
"Jardim / MS", "Linhares / ES", "Belmonte / BA" sob um chip "São Paulo".

Os dois são independentes: corrigir o período reduziu a divergência da coluna de 28 para
23 linhas, não a eliminou. Ambos precisam de conserto.

Depois deste plano os dois blocos batem, e a coluna LOCAL para de contradizer o filtro.

## Números que vão mudar na tela (o operador precisa saber)

Isto **não é** faxina de código — é correção de número visível. Com o período no
`EXISTS`, ao filtrar por cidade:

- **Clientes no filtro** cai (São Paulo, 90d: 165 → 151).
- **Receita** e **Pedidos** caem junto, porque param de contar pedido entregue fora
  da cidade filtrada.
- A **tabela "Por localização" não muda** — ela já estava certa. É a lista que passa a
  concordar com ela.

Se o operador estranhar a queda, a resposta é: os números antigos incluíam pedidos de
fora do período e de fora da cidade. Registre isso na descrição do PR.

⚠️ Sem filtro geográfico ativo (o caso normal), **nada muda**. O `EXISTS` só entra
quando há `uf` ou `cidade`.

## Current state

### Arquivos relevantes

- `web/api/clientes.php` — endpoint da lista. Contém os dois defeitos.
- `web/app-gestao.js` — renderiza a coluna LOCAL (desktop linha 662, mobile linha 685).

### Defeito A — `web/api/clientes.php:227-232`

```php
if ($ufLista !== null || $cidadeLista !== null) {
  $whereExtra .= " AND EXISTS (SELECT 1 FROM pedidos pg WHERE pg.cliente_id = c.id AND pg.cancelado = 0 ";
  if ($ufLista !== null)     { $whereExtra .= " AND pg.estado = :ufl "; $params[':ufl'] = $ufLista; }
  if ($cidadeLista !== null) { $whereExtra .= " AND pg.cidade = :cidl "; $params[':cidl'] = $cidadeLista; }
  $whereExtra .= " ) ";
}
```

Repare que `:de`/`:ate` não aparecem. Compare com o modo `locais`, logo acima
(`api/clientes.php:76-77`), que os honra:

```php
$janela = " AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
            AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate) ";
```

Os parâmetros `:de` e `:ate` **já estão** em `$params` (linha 134:
`$params = [':de' => $de, ':ate' => $ate];`) e já são bindados nos três statements com
`PDO::PARAM_NULL` quando nulos (linhas 257-259, 277-279, 313-316). Você **não** precisa
criar bind novo — só usar os que existem. O driver SQLite aceita o mesmo nome repetido.

### Defeito B — o CTE `agg` em `web/api/clientes.php:152-160`

```php
$cte = "
WITH agg AS (
  SELECT p.cliente_id AS cid, COUNT(*) AS total_pedidos, SUM(p.valor_total) AS total_gasto,
         MAX(p.data_criacao) AS ultima_compra
  FROM pedidos p
  WHERE p.cancelado = 0
    AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
    AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
  GROUP BY p.cliente_id
),
```

E as colunas devolvidas — `web/api/clientes.php:293-303`:

```php
$selectCols = "
  c.id AS cliente_id, c.nome, c.email, c.tipo, c.cidade, c.estado,
  ...
```

E o render — `web/app-gestao.js:662` (desktop) e `:685` (mobile):

```javascript
<td class="py-2 pr-4 text-slate-400">${esc([c.cidade, c.estado].filter(Boolean).join(' / ') || '—')}</td>
```

```javascript
${par('Local', esc([c.cidade, c.estado].filter(Boolean).join(' / ') || '—'))}
```

### A solução do Defeito B, e por que ela é de custo zero

O CTE `agg` já faz `MAX(p.data_criacao)` agrupado por `cliente_id`. No SQLite, quando um
`GROUP BY` tem **exatamente um** agregado `min()` ou `max()`, as *bare columns* do
`SELECT` são garantidamente lidas **da linha que produziu esse máximo**. É comportamento
documentado do SQLite (`https://sqlite.org/lang_select.html#bareagg`) — não é padrão SQL,
e é por isso que este plano manda anotar no código.

Ou seja: acrescentar `p.cidade` e `p.estado` ao `SELECT` do `agg` devolve **a cidade da
entrega mais recente dentro da janela**, sem nenhum JOIN, subquery ou varredura a mais.

Medido no banco real, com o filtro por cidade e o período já aplicado:

| cidade (90d) | linhas | divergentes usando o CADASTRO | divergentes usando a ENTREGA MAIS RECENTE |
|---|---|---|---|
| São Paulo | 151 | 23 | **0** |
| Rio de Janeiro | 47 | 7 | **0** |
| Campinas | 15 | 6 | **0** |

### Convenções do repositório

- Comentário em português, dizendo o **porquê** e trazendo a medição. Veja o tom das
  notas longas em `api/clientes.php:110-113` e `:220-227`.
- Toda entrada de request vai por `bindValue`, nunca concatenada — já é a regra do
  arquivo (`:110-113`).
- Nome de coluna no payload em snake_case, como o resto de `$selectCols`.

## Commands you will need

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/clientes.php` | `No syntax errors detected` |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0, sem saída |
| Teste do modo locais | `bash deploy/test-clientes-locais.sh` | `0 falhas` |
| Testes vizinhos | `bash deploy/test-clientes-atacado.sh && bash deploy/test-clientes-publico.sh` | `0 falhas` cada |

## Scope

**Em escopo**:
- `web/api/clientes.php`
- `web/app-gestao.js`
- `deploy/test-clientes-locais.sh` (acrescentar checks)
- `plans/README.md` (linha de status)

**Fora de escopo** (NÃO toque):
- O bloco do modo `locais` (`api/clientes.php:73-108`) — **ele já está certo**. É a
  lista que tem de passar a concordar com ele, nunca o contrário.
- O `PEDIDO_PAGO_SQL` e a divergência consciente documentada em
  `api/clientes.php:146-151` — é decisão do operador, outro assunto.
- `$filtraLista` (`:250`) e as duas exceções de busca/inativo — o plano 207 mexe nisso.
- O CTE `pecas` e o CTE `pagos` — não acrescente colunas neles.

## Git workflow

- Branch: `advisor/204-recorte-geografico-coerente`
- Um commit por passo. Estilo: `plano 204: <o que mudou>`.
- NÃO faça push nem abra PR a menos que o operador peça.

## Steps

### Step 1: o filtro geográfico passa a honrar o período

Em `web/api/clientes.php`, substitua o bloco das linhas 227-232 por:

```php
if ($ufLista !== null || $cidadeLista !== null) {
  /* Plano 204 — o EXISTS honra o período, igual ao modo `locais` (linhas 76-77).
     Sem isto os dois blocos da MESMA tela discordavam: a tabela "Por localização"
     dizia 31 clientes em São Paulo/30d e a lista abaixo dizia 35, porque o EXISTS
     aceitava pedido de QUALQUER época e o `agg.cid IS NOT NULL` (linha 251) só exigia
     compra na janela em QUALQUER lugar. Medido em 90d: 165 -> 151 clientes, e a
     receita do card para de somar pedido entregue fora da cidade filtrada.
     `:de`/`:ate` já estão em $params (linha 134) e já são bindados nos três
     statements — o driver SQLite aceita o mesmo nome repetido. */
  $whereExtra .= " AND EXISTS (SELECT 1 FROM pedidos pg WHERE pg.cliente_id = c.id AND pg.cancelado = 0
                               AND (:de IS NULL OR substr(pg.data_criacao,1,10) >= :de)
                               AND (:ate IS NULL OR substr(pg.data_criacao,1,10) <= :ate) ";
  if ($ufLista !== null)     { $whereExtra .= " AND pg.estado = :ufl "; $params[':ufl'] = $ufLista; }
  if ($cidadeLista !== null) { $whereExtra .= " AND pg.cidade = :cidl "; $params[':cidl'] = $cidadeLista; }
  $whereExtra .= " ) ";
}
```

**Verify**: `php -l web/api/clientes.php` → `No syntax errors detected`.
E `grep -c "pg.data_criacao" web/api/clientes.php` → **2 ou mais**.

### Step 2: `agg` passa a devolver a cidade da entrega mais recente

Em `web/api/clientes.php`, no CTE `agg` (linhas 153-160), acrescente duas bare columns:

```php
WITH agg AS (
  SELECT p.cliente_id AS cid, COUNT(*) AS total_pedidos, SUM(p.valor_total) AS total_gasto,
         MAX(p.data_criacao) AS ultima_compra,
         /* Plano 204 — cidade/UF da entrega MAIS RECENTE da janela, de graça.
            No SQLite, quando o GROUP BY tem exatamente UM min()/max(), as bare
            columns saem da linha que produziu esse extremo — comportamento
            documentado (sqlite.org/lang_select.html#bareagg), não padrão SQL.
            É por isso que ele está anotado aqui: se um dia entrar um segundo
            agregado min/max neste CTE, a garantia CAI e estas duas colunas
            passam a ser lixo. Nesse caso troque por um JOIN explícito no pedido
            de MAX(data_criacao). Zero custo hoje: o MAX já existia.
            Serve para a coluna LOCAL parar de mostrar o CADASTRO (que diverge do
            filtro em 15% das linhas — medido: 23 de 151 em São Paulo/90d). */
         p.cidade AS cidade_entrega, p.estado AS estado_entrega
  FROM pedidos p
  WHERE p.cancelado = 0
    AND (:de IS NULL OR substr(p.data_criacao,1,10) >= :de)
    AND (:ate IS NULL OR substr(p.data_criacao,1,10) <= :ate)
  GROUP BY p.cliente_id
),
```

Depois, em `$selectCols` (linha 293-303), acrescente as duas colunas com `COALESCE` para
o cadastro — um cliente sem nenhum pedido na janela não tem entrega, e aí o cadastro é a
melhor informação disponível:

```php
$selectCols = "
  c.id AS cliente_id, c.nome, c.email, c.tipo, c.cidade, c.estado,
  /* Plano 204: a coluna LOCAL da tela usa ESTAS, não c.cidade/c.estado. O fallback
     para o cadastro cobre o cliente que aparece na lista sem compra na janela
     (busca e 'sem comprar há tempo' isentam o período — ver a nota da linha 234). */
  COALESCE(agg.cidade_entrega, c.cidade) AS local_cidade,
  COALESCE(agg.estado_entrega, c.estado) AS local_estado,
  ...
```

⚠️ Mantenha `c.cidade` e `c.estado` no payload — o export CSV (`app-gestao.js:887`) usa
`c.cidade` e sai do escopo deste plano.

**Verify**: `php -l web/api/clientes.php` → `No syntax errors detected`.
E `grep -c "local_cidade" web/api/clientes.php` → **1 ou mais**.

### Step 3: a coluna LOCAL da tela passa a usar a entrega

Em `web/app-gestao.js`, troque **duas** ocorrências. Desktop, linha 662:

```javascript
      <td class="py-2 pr-4 text-slate-400">${esc([c.local_cidade, c.local_estado].filter(Boolean).join(' / ') || '—')}</td>
```

Mobile, linha 685:

```javascript
        ${par('Local', esc([c.local_cidade, c.local_estado].filter(Boolean).join(' / ') || '—'))}
```

⚠️ **NÃO** troque a linha 522 (a tabela do Top 20). Ela vem do mesmo endpoint e recebe as
colunas novas, mas mexer nela é mudança de outra tabela — fora do escopo.

Acrescente, logo acima do `const body = CLI_ROWS.map(...)` (linha 656), o comentário:

```javascript
  /* Plano 204: LOCAL vem da ENTREGA mais recente da janela (local_cidade/local_estado),
     não do cadastro (c.cidade). O filtro por cidade casa `pedidos.cidade`; mostrar o
     cadastro fazia 15% das linhas exibirem outra cidade sob o chip do filtro — medido:
     23 de 151 em São Paulo/90d, e o operador leu isso como "o filtro está quebrado".
     Com a entrega, a divergência medida é ZERO. */
```

**Verify**: `node --check web/app-gestao.js` → exit 0.
E `grep -c "local_cidade" web/app-gestao.js` → exatamente **2**.

### Step 4: o teste passa a cobrir a COMBINAÇÃO

`deploy/test-clientes-locais.sh` prova que o período funciona no modo `locais` (linha
~134) **e** que `uf`/`cidade` filtram a lista (linhas ~139 e ~144), mas **nunca manda os
quatro juntos** — que é exatamente a chamada que a UI faz (`app-gestao.js:266-272`). Foi
por isso que o defeito A passou.

Acrescente à fixture do teste um cliente que só o novo comportamento distingue:

- **cliente novo** com **dois** pedidos não cancelados: um ANTIGO (fora da janela do
  teste) em `estado='SP', cidade='São Paulo'`, e um RECENTE (dentro da janela) em
  `estado='MS', cidade='Jardim'`.

E acrescente três checks:

1. `?uf=SP&cidade=São Paulo&de=<início da janela>&ate=<fim>` → o cliente novo **NÃO**
   aparece (`total` não o inclui). Hoje ele apareceria — é o defeito A.
2. `?uf=MS&cidade=Jardim&de=<início>&ate=<fim>` → o cliente novo **aparece**.
3. No resultado do check 2, `rows[0].local_cidade` == `Jardim` e
   `rows[0].local_estado` == `MS`, mesmo que o cadastro daquele cliente em `clientes`
   diga outra coisa. Monte a fixture com o cadastro dizendo `São Paulo`/`SP` de
   propósito — é assim que o check prova o defeito B.

Use o `check()` e o padrão de `curl`+`php -r` que o próprio arquivo já usa; não invente
formato novo.

**PROVA POR MUTAÇÃO (obrigatória)**: reverta temporariamente o Step 1 (tire `:de`/`:ate`
do `EXISTS`), rode `bash deploy/test-clientes-locais.sh` e confirme que o **check 1
falha**. Depois reverta o Step 2 (volte `c.cidade` em `local_cidade`) e confirme que o
**check 3 falha**. Restaure os dois e confirme `0 falhas`. Registre no cabeçalho do
arquivo de teste o que cada mutação quebrou.

**Verify**: `bash deploy/test-clientes-locais.sh` → `0 falhas`, exit 0.

### Step 5: confirmar que nada mais quebrou

**Verify**: rode e todos devem passar:
```
bash deploy/test-clientes-atacado.sh
bash deploy/test-clientes-publico.sh
bash deploy/test-correlacao.sh
bash deploy/test-indice-geo.sh
```

O último é do plano 203 e é o que avisa se o `EXPLAIN QUERY PLAN` mudou por causa dos
predicados novos no `EXISTS`. Se ele falhar, veja as STOP conditions.

## Test plan

- **Alterado**: `deploy/test-clientes-locais.sh` — 1 cliente novo na fixture, 3 checks
  novos (Step 4), prova por mutação registrada no cabeçalho.
- **Molde estrutural**: o próprio arquivo (é o teste do plano 186, já cobre este endpoint).
- **Regressões que estes checks pegam**: alguém tirar o período do `EXISTS`; alguém
  voltar a coluna LOCAL para o cadastro; alguém trocar a ordem dos CTEs de modo que
  `agg.cidade_entrega` deixe de vir da linha do `MAX`.

## Done criteria

Todos devem valer:

- [ ] `php -l web/api/clientes.php` → `No syntax errors detected`
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `bash deploy/test-clientes-locais.sh` → `0 falhas`
- [ ] As duas provas por mutação do Step 4 foram feitas e estão registradas no cabeçalho do teste
- [ ] `bash deploy/test-indice-geo.sh` → `0 falhas` (o plano do índice continua valendo)
- [ ] `bash deploy/test-clientes-atacado.sh` e `bash deploy/test-clientes-publico.sh` → `0 falhas`
- [ ] `grep -c "local_cidade" web/app-gestao.js` → exatamente `2`
- [ ] `git status --short` não lista nenhum arquivo fora do escopo declarado
- [ ] Linha de status deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- Os trechos de "Estado atual" não baterem com o código vivo.
- `bash deploy/test-indice-geo.sh` passar a falhar: significa que o planner deixou de
  usar `idx_pedidos_geo` por causa dos predicados de data novos no `EXISTS`. Reporte o
  `EXPLAIN QUERY PLAN` completo — a saída pode ser um índice
  `pedidos(estado, cidade, data_criacao, cliente_id)`, mas essa decisão **não é sua**.
- O `agg` passar a ter um segundo agregado `min()`/`max()` por qualquer motivo — a
  garantia de bare column cai e `cidade_entrega` vira lixo silencioso.
- Alguma das provas por mutação **não** fizer o teste falhar.
- Você concluir que precisa mexer no bloco do modo `locais` (`:73-108`) para os números
  baterem. Ele é a referência; se ele parece errado, isso é uma descoberta a reportar,
  não a consertar aqui.

## Maintenance notes

- **Descreva a mudança de número no PR**: filtrar por cidade passa a devolver menos
  clientes e menos receita. É correção, não regressão. Sem essa frase, o operador vai
  abrir chamado.
- **O que o revisor deve olhar**: (a) que o modo `locais` não foi tocado; (b) que
  `c.cidade`/`c.estado` continuam no payload (o CSV depende); (c) que o comentário sobre
  bare columns do SQLite sobreviveu — ele é a única coisa que impede alguém de
  acrescentar um `MIN()` ao `agg` e quebrar tudo em silêncio.
- **Deliberadamente fora**: o Top 20 (`app-gestao.js:522`) continua mostrando o cadastro;
  o CSV também. Se o operador reclamar da mesma incoerência lá, é o mesmo conserto, em
  outro plano.
- **Interage com o plano 207**, que limpa `CLI_UF`/`CLI_CIDADE` nos handlers de busca e
  do botão "Todos". Os dois mexem no mesmo recorte por lados diferentes e não conflitam.
