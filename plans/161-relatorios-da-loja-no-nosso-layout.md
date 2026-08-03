# Plan 161: Os relatórios da Loja Integrada passam a sair no painel, na hora, no nosso layout

> **Executor instructions**: siga passo a passo, rode toda verificação, pare nas
> "STOP conditions". Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat adf6a29..HEAD -- web/relatorios.php web/inc/clientes_db.php web/api/`
> Divergência com "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (número de faturamento na tela — errar aqui é pior que não ter)
- **Depends on**: `plans/154-tema-claro-unico.md` e
  `plans/155-seletor-de-periodo-unico.md` (a tela nasce com os dois)
- **Category**: direction
- **Planned at**: commit `adf6a29`, 2026-08-03

## Why this matters

Hoje, para ver "quanto vendi por dia neste mês", o operador sai do painel, entra
no admin da Loja Integrada, escolhe o relatório, preenche duas datas, clica
**Gerar**, e a LI responde: *"os dados serão gerados e enviados por e-mail"*.
Espera o e-mail, abre a planilha. Para uma pergunta que o painel já poderia
responder na hora — porque **o dado já está no nosso banco**, entregue em tempo
real pelo webhook de pedido.

E não é uma aproximação. **Foi conferido contra o relatório real da LI, linha a
linha** (2026-08-03, "Relatório de Vendas por data", 27/07 a 02/08):

| Dia | Pedidos | Finalizados | Subtotal fin. | Descontos fin. | Total fin. | Não fin. | Total não fin. |
|---|---|---|---|---|---|---|---|
| 27/07 | 8 ✅ | 5 ✅ | 1.125,00 ✅ | 100,10 ✅ | 1.171,07 ✅ | 3 ✅ | 568,55 ✅ |
| 28/07 | 8 ✅ | 5 ✅ | 674,00 ✅ | 66,75 ✅ | 674,97 ✅ | 3 ✅ | 7.290,20 ✅ |
| 29/07 | 4 ✅ | 3 ✅ | 564,00 ✅ | 56,40 ✅ | 545,00 ✅ | 1 ✅ | 268,20 ✅ |
| 30/07 | 10 ✅ | 9 ✅ | 1.866,00 ✅ | 192,60 ✅ | 1.834,65 ✅ | 1 ✅ | 143,09 ✅ |
| 31/07 | 7 ✅ | 7 ✅ | 1.005,00 ✅ | 47,15 ✅ | 1.114,53 ✅ | 0 ✅ | 0 ✅ |
| 01/08 | 5 ✅ | 5 ✅ | 1.266,00 ✅ | 67,55 ✅ | 1.232,04 ✅ | 0 ✅ | 0 ✅ |
| 02/08 | 5 ✅ | 4 ✅ | 988,00 ✅ | 117,60 ✅ | 969,89 ✅ | 1 ✅ | 99,14 ✅ |

**7 de 7 dias, 7 de 8 colunas, valor idêntico.** Isso também prova outra coisa, e
essa é a descoberta mais importante do plano: **o que a Loja Integrada chama de
"pedido finalizado" é exatamente o `PEDIDO_PAGO_SQL` do painel**
(`inc/clientes_db.php:25`). O predicado que já governa Metas, Cupons e a Loja
está certo — agora com prova externa.

A coluna que **não** bate é **Envio** — ver "A coluna que falta", abaixo. Ela é a
razão de este plano ter uma verificação em produção antes de ligar.

## ✅ VERIFICADO EM PRODUÇÃO (2026-08-03) — a coluna de Envio ENTRA

O operador autorizou o acesso SFTP e o banco de produção foi lido (só `get`, cópia
com PII apagada em seguida). O resultado **corrige a premissa da seção abaixo**:

| coluna | produção, 90 dias | decisão |
|---|---|---|
| `valor_envio` | origem `api` 77,5% com valor · `webhook` 80,8% · **nenhum NULO no webhook** | **ENTRA** |
| `preco_venda` | **188 de 2.273 itens (8,3%)** | **NÃO entra em R$** — só quantidade |
| `cupom` | 500 de 1.413 (35%) | entra, com a ressalva da fronteira de dado |
| `utm_campaign` | 356 de 1.413 (25%) | entra, precisa de `urldecode` |

E com o dado de produção a reprodução do "Relatório de Vendas por data" bate em
**8 de 8 colunas**, incluindo Envio: 27/07 146,17 · 28/07 67,72 · 29/07 37,40 ·
30/07 161,25 · 31/07 156,68 · 01/08 33,59 · 02/08 99,49 — todos idênticos ao print.

Os zeros que sobram em `valor_envio` **são frete grátis de verdade**, não dado
faltante: no webhook não há um único NULO. Por isso somar é honesto aqui.

> A seção abaixo foi escrita medindo a cópia LOCAL do Mac, que não tem a coluna.
> Fica como registro de por que o plano exigia verificar produção antes de ligar
> a coluna — a regra "coluna sem dado confiável não vira número" funcionou.

## (histórico) A coluna que parecia faltar: `valor_envio`

Medido no banco de desenvolvimento em 2026-08-03:

```
valor_envio, últimos 8 dias: 51 pedidos, TODOS com origem 'api', TODOS NULL
valor_envio, 90 dias:        1.398 pedidos (origem 'api'), 253 NULL e 255 zerados
```

Enquanto a LI mostra 146,17 / 67,72 / 37,40 / 161,25 nos mesmos dias.

A causa está no collector: `collector/loja_api.py:391-392` e `:446-447` mapeiam
só `valor_subtotal` e `valor_desconto` do pedido — **`valor_envio` não é lido**
pelo caminho da API. Já o **webhook** grava
(`web/inc/clientes_db.php`, no `INSERT INTO pedidos`, com
`$payload['valor_envio']`).

Ou seja: as linhas de origem `webhook` (produção, tempo real) **devem** ter o
valor; as de origem `api` (o que o Mac coletou) não têm. O banco de dev que eu
medi tem só `api` nas datas recentes — **por isso este plano não pode assumir e
tem um passo de verificação em produção (Passo 1).**

Regra de ouro deste plano: **coluna sem dado confiável não vira número na tela.**
Vira "—" com uma nota dizendo por quê. Faturamento errado no painel é pior do que
faturamento ausente.

## O que dá e o que não dá para reproduzir

Relatórios da LI que o operador mostrou, contra o que o nosso banco tem:

| Relatório da LI | Dá? | Como / o que falta |
|---|---|---|
| **Vendas por data** | ✅ | conferido acima. Envio só depois do Passo 1 |
| **Resumo de vendas** | ✅ | agregado do mesmo `SELECT` |
| **Total de vendas por Produto** (quantidade) | ✅ | `pedido_itens.quantidade` |
| **Vendas de produtos por mês** (em R$) | ⚠️ | precisa de `pedido_itens.preco_venda`, que está **0/144.399 preenchido** no banco de dev. Plano 153 diz que o webhook grava — confirmar em produção (Passo 1) |
| **Pedidos com cupom** | ⚠️ | `pedidos.cupom` preenchido em 35% dos últimos 90d. Fronteira conhecida: cupom **não existe** nos pedidos importados de planilha (2021 a 04/2026) — ver `api/cupons.php` e plano 070 |
| **Pedidos com UTM** | ⚠️ | `utm_campaign` em 25% dos últimos 90d, e os valores vêm **URL-encoded** (`%5B04%5D%20%5BFRIO%5D%20Meta%20(v%C3%ADdeo)%7C6606170821096`) — precisa de `urldecode` e de separar o `|<id>` do fim |
| **Relatório de pedidos** (bruto) | ✅ | a lista já existe em Clientes & Vendas; aqui vira CSV |
| **Pedidos com envio desabilitado** | ❌ | **não temos o campo.** `forma_envio` está 100% preenchido e não distingue "desabilitado". Fora deste plano — ver "Out of scope" |

## Current state

### O banco

`collector/clientes_db.py:52-72` — tabela `pedidos`:
```sql
CREATE TABLE IF NOT EXISTS pedidos (
  numero INTEGER PRIMARY KEY, cliente_id INTEGER,
  data_criacao TEXT NOT NULL,          -- ISO 'YYYY-MM-DDTHH:MM:SS' (ordenável como string)
  situacao TEXT, cancelado INTEGER NOT NULL DEFAULT 0,
  forma_pagamento TEXT, forma_envio TEXT,
  valor_subtotal REAL, valor_envio REAL, valor_desconto REAL, valor_total REAL,
  cep TEXT, cidade TEXT, estado TEXT, cupom TEXT, utm_campaign TEXT,
  rastreamento TEXT, origem TEXT NOT NULL DEFAULT 'seed', updated_at TEXT
);
```
`pedido_itens` (`:74-88`): `pedido_numero`, `sku`, `nome_produto`, `quantidade`,
`preco_venda`, `preco_subtotal`, `produto_id`.

`web/inc/clientes_db.php:25` — o predicado, **fonte única**:
```php
const PEDIDO_PAGO_SQL = "cancelado = 0 AND situacao NOT LIKE '%ancelad%' AND situacao NOT LIKE '%agamento%'";
```

⚠️ **Pegadinha de fuso, documentada** (`inc/clientes_db.php:44-64` e
`api/metas.php:78-90`): `data_criacao` é hora **local** (America/São_Paulo), mas
o `date('now')` do SQLite é **UTC**. Todo o painel usa `date('now','-3 hours')`
para comparar. Faça igual. E o separador é `'T'`, não espaço — use
`substr(data_criacao,1,10)`, nunca `date(data_criacao)` sem cuidado.

### A página de Relatórios

`web/relatorios.php` (407 linhas) tem **duas telas no mesmo arquivo**: sem `?r=`
é o índice dos relatórios escritos; com `?r=` é a leitura. O índice já tem busca e
ordenação, e cada item pode ser renomeado/apagado (via `api/relatorios.php` +
tabela `relatorios_meta`). O JS é inline, no fim do arquivo (`:247-405`).

`web/inc/roles.php:30` — `'relatorios' => ['admin', 'analitico']`. **Este plano
não muda permissão**: relatório de faturamento é exatamente o que essa restrição
protege (ver o comentário em `:25-29`).

`relatorios.php` **não** carrega Chart.js. Este plano não precisa — são tabelas.

### Convenções

- Endpoint de leitura: `require_once bootstrap.php` + `clientes_db.php`,
  `current_user()`, `role_can()`, `header('Content-Type: application/json')`,
  `json_out()`. Modelo: `web/api/metas.php`.
- **SQL parametrizado sempre.** `api/clientes.php` usa `bindValue` com `:de`/`:ate`.
  Nunca concatene `$_GET`.
- `esc()` no JS, `h()` no PHP.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe PHP | `for f in web/*.php web/api/*.php; do php -l "$f" >/dev/null \|\| echo "FALHOU $f"; done` | sem "FALHOU" |
| Sintaxe JS | `node --check web/app-relatorios-numeros.js` | exit 0 |
| Banco de dev | `sqlite3 collector/data/clientes.sqlite` | abre |
| Servidor local | `php -S localhost:8899 -t web` | serve |

## Scope

**In scope**:
- `web/api/relatorios_loja.php` (criar)
- `web/relatorios.php` (uma terceira visão, `?v=numeros`, e a faixa de abas)
- `web/app-relatorios-numeros.js` (criar)

**Out of scope**:
- `collector/loja_api.py` — o mapeamento faltante de `valor_envio` é um bug real
  e **merece plano próprio**: mexer no collector é mudar coleta, com custo de
  rate-limit e risco de tocar `pedidos` histórico. Aqui, só **reporte**.
- Qualquer `ALTER`, `UPDATE`, `INSERT` ou índice no banco. Este plano é 100%
  leitura.
- `PEDIDO_PAGO_SQL` — use, não redefina. A conferência acima é a prova de que
  ele está certo.
- "Pedidos com envio desabilitado" — não temos o campo. Não invente heurística
  (`valor_envio = 0` **não** é "envio desabilitado": também é frete grátis).
- `inc/roles.php` — a permissão de `relatorios` fica como está.
- Os relatórios escritos (o índice, renomear, apagar, `relatorios_meta`). A visão
  nova fica **ao lado**, não por cima.

## Git workflow

- Branch: `advisor/161-relatorios-da-loja`
- Commits: (1) endpoint + conferência; (2) tela; (3) CSV.

## Steps

### Step 1: Verificar em PRODUÇÃO o que existe, antes de escrever tela

**Este passo vem primeiro de propósito.** Sem ele, o plano promete colunas que
podem sair vazias.

O banco de produção fica acima do docroot no HostGator (`CLIENTES_DB_PATH` do
`painel-config.php`) e a máquina **não tem shell SSH, só SFTP**. Então a
verificação é feita por um endpoint temporário de diagnóstico **ou** baixando uma
cópia do `.sqlite` por SFTP — o que o operador preferir.

O que precisa ser respondido, para `origem = 'webhook'` nos últimos 90 dias:

```sql
SELECT origem, COUNT(*) AS n,
       SUM(valor_envio IS NULL) AS envio_nulo,
       SUM(valor_envio = 0)     AS envio_zero,
       ROUND(SUM(COALESCE(valor_envio,0)),2) AS envio_soma
  FROM pedidos WHERE data_criacao >= date('now','-3 hours','-90 days') GROUP BY origem;

SELECT COUNT(*) AS itens, COUNT(preco_venda) AS com_preco
  FROM pedido_itens i JOIN pedidos p ON p.numero = i.pedido_numero
 WHERE p.data_criacao >= date('now','-3 hours','-90 days');
```

Decida com o resultado:

- `valor_envio` preenchido em **≥ 90%** das linhas `webhook` → a coluna **Envio**
  entra normalmente.
- Abaixo disso → a coluna entra como `—`, com a nota: *"a Loja Integrada só
  manda o valor do frete no webhook; pedidos importados antes disso não têm o
  campo."* **Não some zeros como se fossem valores.**
- `preco_venda` preenchido em **≥ 90%** dos itens recentes → "Vendas de produtos
  por mês" sai em **R$**. Abaixo disso → sai só em **quantidade**, com a nota.

**Verify**: cole no PR a saída das duas consultas e a decisão tomada para cada
coluna. Sem isso, os passos seguintes não têm base.

### Step 2: Escrever `web/api/relatorios_loja.php`

Modelo estrutural: `web/api/metas.php` (guardas, `json_out`, comentário
explicando o critério).

```php
<?php
/* api/relatorios_loja.php — os relatórios da Loja Integrada, calculados aqui,
   na hora, a partir do nosso banco de pedidos. SOMENTE LEITURA.

   Por que existe: no admin da LI esses relatórios são assíncronos (a exportação
   é gerada e ENVIADA POR E-MAIL, com teto de 100 mil linhas). O mesmo número
   está no nosso sqlite, atualizado em tempo real pelo webhook de pedido.

   "Finalizado" = PEDIDO_PAGO_SQL (inc/clientes_db.php). Isso NÃO é palpite:
   conferido contra o "Relatório de Vendas por data" da própria LI em 03/08/2026,
   7 dias (27/07 a 02/08), 7 de 8 colunas idênticas ao centavo. A exceção é
   `valor_envio`, que o caminho de API do collector não grava (loja_api.py:391).

   GET ?tipo=vendas_por_data|resumo|produtos|cupons|utm&de=YYYY-MM-DD&ate=YYYY-MM-DD
   Papel: relatorios (admin/analitico). */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'relatorios')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$pdo = clientes_db();
if (!$pdo) { json_out(['ok' => false, 'status' => 'awaiting', 'error' => 'banco de clientes ainda não publicado']); }

/* Datas: validadas por FORMATO antes de entrar em qualquer lugar. Mesmo indo por
   bindValue, uma string fora de 'YYYY-MM-DD' compara errado como texto e
   devolveria um intervalo silenciosamente errado — pior que um erro. */
$reData = '/^\d{4}-\d{2}-\d{2}$/';
$de  = (string)($_GET['de'] ?? '');
$ate = (string)($_GET['ate'] ?? '');
if (!preg_match($reData, $de) || !preg_match($reData, $ate)) {
  json_out(['ok' => false, 'error' => 'datas inválidas (use YYYY-MM-DD)'], 400);
}
if ($de > $ate) json_out(['ok' => false, 'error' => 'data inicial maior que a final'], 400);

/* Teto de segurança: um intervalo de 10 anos em "vendas por data" são ~3.650
   linhas — ok. Já "produtos" sem teto varre 144 mil itens. 366 dias cobre
   qualquer comparação de ano contra ano e mantém a consulta barata. */
$dias = (strtotime($ate) - strtotime($de)) / 86400;
if ($dias > 366) json_out(['ok' => false, 'error' => 'intervalo máximo de 366 dias'], 400);

$PAGO = PEDIDO_PAGO_SQL;   // fonte única — NÃO reescrever aqui
$tipo = (string)($_GET['tipo'] ?? 'vendas_por_data');
```

E então, por tipo:

**`vendas_por_data`** — as mesmas colunas do relatório da LI:
```sql
SELECT substr(data_criacao,1,10) AS dia,
       COUNT(*)                                                    AS pedidos,
       SUM(CASE WHEN {$PAGO} THEN 1 ELSE 0 END)                    AS finalizados,
       SUM(CASE WHEN {$PAGO} THEN valor_subtotal ELSE 0 END)       AS subtotal_fin,
       SUM(CASE WHEN {$PAGO} THEN COALESCE(valor_envio,0) ELSE 0 END) AS envio_fin,
       SUM(CASE WHEN {$PAGO} THEN valor_desconto ELSE 0 END)       AS desconto_fin,
       SUM(CASE WHEN {$PAGO} THEN valor_total ELSE 0 END)          AS total_fin,
       SUM(CASE WHEN NOT ({$PAGO}) THEN 1 ELSE 0 END)              AS nao_fin,
       SUM(CASE WHEN NOT ({$PAGO}) THEN valor_subtotal ELSE 0 END) AS subtotal_nfin,
       SUM(CASE WHEN NOT ({$PAGO}) THEN valor_desconto ELSE 0 END) AS desconto_nfin,
       SUM(CASE WHEN NOT ({$PAGO}) THEN valor_total ELSE 0 END)    AS total_nfin,
       SUM(CASE WHEN valor_envio IS NULL THEN 1 ELSE 0 END)        AS sem_envio
  FROM pedidos
 WHERE substr(data_criacao,1,10) >= :de AND substr(data_criacao,1,10) <= :ate
 GROUP BY dia ORDER BY dia
```
> `sem_envio` por dia é o que permite a tela mostrar "—" em vez de um zero
> mentiroso. Devolva-o sempre; a decisão do Passo 1 diz se a coluna aparece.

**`resumo`** — o mesmo `SELECT` sem `GROUP BY`, mais ticket médio
(`total_fin / finalizados`, com guarda de divisão por zero).

**`produtos`** — vendas por produto no intervalo:
```sql
SELECT i.sku, MAX(i.nome_produto) AS nome,
       SUM(i.quantidade)                                        AS qtd,
       COUNT(DISTINCT i.pedido_numero)                          AS pedidos,
       SUM(COALESCE(i.preco_subtotal, 0))                       AS receita,
       SUM(CASE WHEN i.preco_subtotal IS NULL THEN 1 ELSE 0 END) AS sem_preco
  FROM pedido_itens i JOIN pedidos p ON p.numero = i.pedido_numero
 WHERE substr(p.data_criacao,1,10) >= :de AND substr(p.data_criacao,1,10) <= :ate
   AND ({$PAGO_P})
 GROUP BY i.sku ORDER BY qtd DESC LIMIT 500
```
onde `$PAGO_P` é `PEDIDO_PAGO_SQL` com o alias `p.` — monte por
`str_replace(['cancelado','situacao'], ['p.cancelado','p.situacao'], PEDIDO_PAGO_SQL)`,
**não reescrevendo à mão** (foi assim que as cópias divergiram antes; ver
`inc/clientes_db.php:22-25`).

**`cupons`** — pedidos com `cupom IS NOT NULL AND cupom <> ''` no intervalo,
agrupados por cupom. Devolva também quantos pedidos do intervalo têm
`origem = 'seed'` (esses **nunca** têm cupom) para a tela poder avisar.

**`utm`** — agrupado por `utm_campaign`, com o valor **decodificado**:
```php
/* A LI grava a campanha URL-encoded: '%5B04%5D%20%5BFRIO%5D%20Meta%20(v%C3%ADdeo)%7C6606170821096'.
   Sem decodificar, a tela mostra lixo. O '|<id>' no fim é o id da campanha na
   Meta — separado para virar coluna própria. */
$nome = urldecode((string)$r['utm_campaign']);
$id = null;
if (($pos = strrpos($nome, '|')) !== false) { $id = substr($nome, $pos + 1); $nome = substr($nome, 0, $pos); }
```

Todos devolvem também `'criterio' => 'finalizado = pedido não cancelado e com pagamento concluído (mesmo critério do relatório da Loja Integrada)'`.

**Verify**: `php -l web/api/relatorios_loja.php` → sem erro
**Verify**: `grep -n '\$_GET' web/api/relatorios_loja.php` → nenhuma ocorrência
dentro de uma string SQL
**Verify (o número bate)**: com o servidor local, chame
`api/relatorios_loja.php?tipo=vendas_por_data&de=2026-07-27&ate=2026-08-02` e
compare com a tabela do topo deste plano. As colunas
`pedidos`, `finalizados`, `subtotal_fin`, `desconto_fin`, `total_fin`,
`nao_fin` e `total_nfin` **têm de bater ao centavo** com os valores conferidos
contra a LI. Se o banco de dev estiver mais novo, os dias antigos continuam
imutáveis — confira esses.
**Verify (validação)**: `?de=abc` → 400; `?de=2026-08-02&ate=2026-07-27` → 400;
`?de=2020-01-01&ate=2026-08-03` → 400 (intervalo > 366 dias).
**Verify (403)**: com um usuário `loja` (que não tem `relatorios`) → 403.

### Step 3: A terceira visão em `relatorios.php`

`relatorios.php` já tem duas telas (`?r=` ou índice). Acrescente uma faixa de
abas no topo do **índice** e uma terceira visão em `?v=numeros`:

```php
$vista = ($_GET['v'] ?? '') === 'numeros' ? 'numeros' : 'lista';
```

Faixa de abas (só quando não há `?r=`):
```php
<div class="glass inline-flex p-1 rounded-xl gap-1 mb-6" role="tablist">
  <a href="relatorios.php" role="tab" aria-selected="<?= $vista === 'lista' ? 'true' : 'false' ?>"
     class="min-h-11 inline-flex items-center px-4 text-sm rounded-lg <?= $vista === 'lista' ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 hover:text-white' ?>">Publicados</a>
  <a href="relatorios.php?v=numeros" role="tab" aria-selected="<?= $vista === 'numeros' ? 'true' : 'false' ?>"
     class="min-h-11 inline-flex items-center px-4 text-sm rounded-lg <?= $vista === 'numeros' ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 hover:text-white' ?>">Números da loja</a>
</div>
```

> "Números da loja", não "Personalizados": o nome diz o que a pessoa encontra.
> "Publicados" para a lista existente, porque é o que ela é — relatórios escritos
> e publicados. Os dois rótulos são substantivos concretos, não jargão.

Na visão `numeros`, o corpo é só o esqueleto (`<div id="rel-numeros"></div>`) e
carrega o JS novo:
```php
<script src="app-relatorios-numeros.js"></script>
```
Mantenha o `<script>` inline atual **dentro** do ramo `lista` — ele referencia
`#lista`, `#busca` e `#ordem`, que não existem na visão nova, e hoje já tem
guardas (`if (busca && ordem)`), mas não vale confiar nisso: separe.

**Verify**: `php -l web/relatorios.php` → sem erro
**Verify (navegador)**: `relatorios.php` mostra as duas abas com "Publicados"
ativa; `relatorios.php?v=numeros` mostra a outra ativa; `?r=<slug>` continua
abrindo o relatório escrito, **sem** a faixa de abas; console limpo nos três.

### Step 4: `web/app-relatorios-numeros.js`

Estrutura da tela, de cima para baixo:

1. **Escolha do relatório** — chips: `Vendas por data · Resumo · Produtos ·
   Cupons · Campanhas (UTM)`.
2. **Período** — `periodoControl` do plano 155, `modo: 'exato'`, com
   `extras: [['90d','90 dias']]`. Default: `30d`.
3. **Cabeçalho de resultado** — o que está sendo mostrado, em uma frase derivada
   do estado: *"Vendas por data · 04/07/2026 a 03/08/2026 · 152 pedidos"*.
4. **Tabela** — rolagem horizontal própria (`overflow-x-auto`), cabeçalho
   colante, números em `tnum`, totais na última linha em negrito.
5. **Nota de critério** — sempre visível, vinda do campo `criterio` do endpoint,
   mais as ressalvas que valem para o relatório escolhido:
   - Vendas por data, se a decisão do Passo 1 tirou a coluna Envio: *"A coluna
     Envio não aparece: a Loja Integrada só manda o valor do frete pelo webhook,
     e os pedidos importados antes disso não têm o campo."*
   - Cupons: *"Cupom não existe nos pedidos importados de planilha (2021 a
     04/2026)."* — o mesmo texto que a aba de Cupons já usa; **copie a frase**,
     não invente outra.
   - Produtos, se `sem_preco > 0`: *"N itens sem o preço do momento da venda —
     a receita desses não entra na soma."*
6. **Baixar CSV** — no cliente, a partir do JSON que já está na tela. Modelo:
   `exportClientesCSV` em `app-gestao.js:1067-1109` (BOM `'﻿'`, separador
   `;`, `\r\n`, aspas duplicadas — é o que o Excel em pt-BR abre certo).

Regras:

- Nada de `alert()`. Erro vai numa faixa dentro da tela.
- Guarda de corrida: como o período e o tipo mudam junto, use um contador de
  sequência igual ao `CLI_FETCH_SEQ` de `app-gestao.js:701`.
- **Nenhum número é calculado no navegador**, exceto a linha de totais — e essa
  soma as colunas que o servidor mandou, sem reinterpretar critério.

**Verify**: `node --check web/app-relatorios-numeros.js` → exit 0
**Verify (navegador)**: os 5 relatórios carregam; trocar período refaz a busca;
o CSV baixa e abre no Excel com acento correto; console limpo.
**Verify (paridade com a LI)**: escolha "Vendas por data" com 27/07 a 02/08 e
confira **na tela** contra a tabela do topo deste plano. Cole a captura no PR.

### Step 5: Reportar o que ficou faltando

Escreva no PR, sem consertar aqui:

1. **`collector/loja_api.py` não lê `valor_envio`** (`:391-392` e `:446-447`
   mapeiam só subtotal e desconto). Consequência: pedido de origem `api` fica
   sem frete. Merece plano próprio — mexe em coleta.
2. **"Pedidos com envio desabilitado" não é reproduzível** — não há campo. Se o
   operador precisar, é preciso descobrir de onde a LI tira isso.
3. O resultado das consultas de produção do Passo 1 e a decisão tomada por
   coluna.

## Test plan

- **Paridade com a fonte externa** (Passo 2 e 4): 7 dias contra o relatório real
  da LI. É o teste mais forte deste plano — nenhum unit test substitui.
- **Validação de entrada** (Passo 2): data malformada, invertida, intervalo longo.
- **Permissão** (Passo 2): 403 para papel sem `relatorios`.
- **CSV**: abre no Excel pt-BR com acento e com número em coluna (não texto).
- `php -l` / `node --check` / `grep` de SQL concatenado.

Rede permanente, barata e que vale: `deploy/test-relatorios-loja.php`, que abre o
banco de dev em modo leitura, roda a consulta de `vendas_por_data` para
2026-07-27..2026-08-02 e faz `assert` dos 7 dias contra os valores conferidos
neste plano. Se alguém mexer no predicado, o teste cai.

## Done criteria

- [ ] Saída das consultas de produção do Passo 1, colada no PR, com a decisão por coluna
- [ ] `php -l web/api/relatorios_loja.php` e `php -l web/relatorios.php` → sem erro
- [ ] `node --check web/app-relatorios-numeros.js` → exit 0
- [ ] `grep -n '\$_GET' web/api/relatorios_loja.php` → nenhuma dentro de string SQL
- [ ] `grep -c "PEDIDO_PAGO_SQL" web/api/relatorios_loja.php` → ≥ 1, e **nenhuma**
      reescrita do predicado à mão (`grep -n "NOT LIKE '%ancelad%'"` → sem resultado)
- [ ] `?tipo=vendas_por_data&de=2026-07-27&ate=2026-08-02` bate ao centavo com a
      tabela do topo deste plano (7 dias × 7 colunas), com a saída no PR
- [ ] Datas inválidas → 400; papel sem `relatorios` → 403
- [ ] CSV baixa e abre corretamente no Excel pt-BR
- [ ] `?r=<slug>` continua funcionando (relatórios escritos intactos)
- [ ] Os 3 itens do Passo 5 reportados no PR
- [ ] `git status` sem arquivo fora do escopo
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- A conferência do Passo 2 **não** bater com a tabela deste plano. Não ajuste a
  consulta até bater — investigue. Divergência aqui significa que o predicado de
  "pago" mudou, e ele é compartilhado com Metas, Cupons e Loja: um "conserto"
  local muda número em três telas.
- `valor_envio` estiver vazio também nas linhas `origem = 'webhook'` de produção.
  Isso contradiz o `INSERT` de `inc/clientes_db.php` e significa que a LI não
  manda o campo — descoberta que muda o plano.
- Você precisar de um `ALTER TABLE`, `UPDATE` ou índice novo. Nada aqui escreve.
- Você se pegar reescrevendo o predicado de pago à mão em vez de usar
  `PEDIDO_PAGO_SQL`.
- Você se pegar inventando "envio desabilitado" a partir de `valor_envio = 0`.
  Frete grátis também dá zero — seria um relatório errado com cara de certo.
- Um intervalo de 366 dias em "Produtos" demorar mais de 5 s. Reporte o tempo;
  criar índice está fora de escopo.

## Maintenance notes

- **A descoberta que vale guardar**: `PEDIDO_PAGO_SQL` == "pedido finalizado" da
  Loja Integrada, conferido contra o relatório oficial em 03/08/2026, 7 dias, ao
  centavo. Quem for mexer no predicado agora tem um oráculo externo para testar
  contra — use.
- **O que o revisor deve olhar**: (1) que o predicado veio da constante, não
  reescrito; (2) que nenhuma coluna sem dado confiável virou zero na tela; (3)
  que as datas são validadas por formato **antes** do bind; (4) que a visão nova
  não quebrou a lista de relatórios publicados.
- **Interage com**: `plans/159` põe Metas ao lado de Relatórios no menu. As duas
  telas passam a usar o mesmo critério de venda paga — é uma das poucas coisas do
  painel que hoje não diverge. Mantenha assim.
- **Follow-up natural**: com o endpoint pronto, "publicar este recorte como
  relatório escrito" vira um botão — gera o fragmento HTML em
  `web/relatorios/AAAA-MM-DD-slug.html` e ele aparece na aba Publicados. Ficou de
  fora aqui porque escrever arquivo no docroot é outra classe de risco
  (`deploy-manual.sh` sobrescreve a pasta; ver `relatorios.php:9-15`).
