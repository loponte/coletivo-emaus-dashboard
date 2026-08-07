# Plan 203: O filtro por cidade volta a carregar (índice geográfico em `pedidos`)

> **Executor instructions**: Siga este plano passo a passo. Rode TODOS os comandos de
> verificação e confirme o resultado esperado antes de passar ao próximo passo. Se
> qualquer condição da seção "STOP conditions" acontecer, PARE e reporte — não
> improvise. Ao terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 461706b..HEAD -- web/api/clientes.php web/inc/clientes_db.php collector/clientes_db.py`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se não baterem,
> trate como STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: perf (bug de indisponibilidade na prática)
- **Planned at**: commit `461706b`, 2026-08-07

## Why this matters

Na aba **Gestão → Clientes**, clicar numa cidade da tabela "Por localização" cria o
chip de filtro e a lista abaixo responde **"Não consegui carregar os clientes agora."**
O operador relatou isso como "não carrega nada". Não é erro de lógica: é a consulta que
**não termina**.

Medido no runtime real (PHP 8 + PDO/SQLite, banco real de 49.324 clientes / 70.688
pedidos / 144.491 itens, cache de SO quente, filtro `uf=SP&cidade=São Paulo`, janela de
30 dias). `api/clientes.php` executa **três** statements por request:

| statement | hoje (sem índice) | com o índice deste plano |
|---|---|---|
| 1 — `SELECT COUNT(*)` (linha 256) | 2,61 s | 0,158 s |
| 2 — totais (linha 272) | 2,55 s | 0,042 s |
| 3 — linhas da tabela (linha 312) | **não terminou em 5 min** (processo morto) | 0,168 s |
| **request inteira** | **> 5 min → estoura `max_execution_time`** | **0,369 s** |

O PHP corta em `max_execution_time` (30 s no padrão de hospedagem compartilhada), a
resposta deixa de ser JSON, o `r.json()` do front (`web/app-gestao.js:276`) lança, o
`catch` põe `j = null` e a tela mostra a mensagem de erro genérica. É por isso que o
sintoma parece "erro" e não "lentidão".

**Causa raiz**: o `EXISTS` correlacionado do filtro geográfico não tem índice utilizável.
Não existe índice em `pedidos(estado)` nem `pedidos(cidade)`, e o banco nunca rodou
`ANALYZE` (não há tabela `sqlite_stat1`). Sem estatísticas o planner escolhe
`idx_pedidos_cancelado` — um índice de **cardinalidade 2** (53.089 linhas com
`cancelado=0`, 17.599 com `1`). Resultado: para cada um dos 49.324 clientes ele varre
até 53.089 pedidos. `EXPLAIN QUERY PLAN` confirma:

```
|--SCAN c
|--CORRELATED SCALAR SUBQUERY 5
|  `--SEARCH pg USING INDEX idx_pedidos_cancelado (cancelado=?)     ← o defeito
```

Com o índice deste plano, a mesma linha vira:

```
|  `--SEARCH pg USING INDEX idx_pedidos_geo (estado=? AND cidade=? AND cliente_id=?)
```

Depois deste plano, clicar numa cidade responde em menos de meio segundo.

## Current state

### Arquivos relevantes

- `web/api/clientes.php` — endpoint da lista de clientes. **Não será modificado neste
  plano**; é onde o `EXISTS` vive e serve de referência.
- `web/inc/clientes_db.php` — conexão + migrações do banco de clientes. É onde o índice
  passa a ser criado em **produção**.
- `collector/clientes_db.py` — dono do schema. É onde o índice passa a existir em
  bancos **novos** e no banco local do coletor.

### O `EXISTS` que dispara o problema — `web/api/clientes.php:227-232` (NÃO MEXER)

```php
if ($ufLista !== null || $cidadeLista !== null) {
  $whereExtra .= " AND EXISTS (SELECT 1 FROM pedidos pg WHERE pg.cliente_id = c.id AND pg.cancelado = 0 ";
  if ($ufLista !== null)     { $whereExtra .= " AND pg.estado = :ufl "; $params[':ufl'] = $ufLista; }
  if ($cidadeLista !== null) { $whereExtra .= " AND pg.cidade = :cidl "; $params[':cidl'] = $cidadeLista; }
  $whereExtra .= " ) ";
}
```

A ordem das colunas do índice (`estado, cidade, cliente_id`) foi escolhida para casar
com este predicado nos dois casos que a UI produz: só `uf` (prefixo `estado`) e
`uf` + `cidade` (prefixo `estado, cidade`). `cliente_id` no fim torna o índice
**covering** para o `EXISTS`, que não lê nenhuma outra coluna.

### Índices que existem hoje — `collector/clientes_db.py:78-80`

```python
CREATE INDEX IF NOT EXISTS idx_pedidos_cliente   ON pedidos(cliente_id);
CREATE INDEX IF NOT EXISTS idx_pedidos_data      ON pedidos(data_criacao);
CREATE INDEX IF NOT EXISTS idx_pedidos_cancelado ON pedidos(cancelado);
```

### O padrão de migração a seguir — `web/inc/clientes_db.php:189-202`

Este é o **exemplar**. Copie a forma: cache por conexão via `spl_object_id`, DDL
idempotente, `try/catch` que nunca derruba o webhook.

```php
function _pedidos_tem_webhook_em(PDO $pdo): bool {
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $cols = [];
    foreach ($pdo->query("PRAGMA table_info(pedidos)") as $c) $cols[] = $c['name'];
    if (!$cols) return $cache[$k] = false;                // tabela não existe
    if (!in_array('webhook_em', $cols, true)) $pdo->exec("ALTER TABLE pedidos ADD COLUMN webhook_em TEXT");
    return $cache[$k] = true;
  } catch (Throwable $e) {
    return $cache[$k] = false;
  }
}
```

E o ponto de chamada — `web/inc/clientes_db.php:141-146`:

```php
function _migrar_banco(PDO $pdo): array {
  $comPreco = _pedido_itens_tem_preco($pdo);
  $comWebhookEm = _pedidos_tem_webhook_em($pdo);
  _normaliza_fuso_pedidos($pdo);
  return ['itens_preco' => $comPreco, 'pedidos_webhook_em' => $comWebhookEm];
}
```

### Como o índice chega em PRODUÇÃO — leia antes de decidir qualquer coisa

O banco de produção **não** é substituído por deploy: `deploy/deploy-clientes-db.sh`
baixa o banco do servidor, mescla o local por cima e sobe o resultado. Então criar o
índice só em `collector/clientes_db.py` **não** faz ele aparecer em produção.

`_migrar_banco()` é chamado pelos **dois webhooks** da Loja Integrada
(`web/api/webhook_loja_pedido.php` e `web/api/webhook_loja_produto.php`), que são o
único caminho de ESCRITA em produção. É por ali que o índice nasce no servidor, na
próxima venda ou mudança de status — sem subir 56 MB por SFTP e sem o risco de clobber
documentado no cabeçalho de `deploy-clientes-db.sh`.

**Não** acrescente a criação do índice em `clientes_db()` (linha 64): aquela é a conexão
de LEITURA e o cabeçalho do arquivo (linhas 5-9) proíbe abrir uma terceira porta de
escrita. **Não** acrescente `ANALYZE` — foi medido e o índice sozinho resolve
(0,076 s), e estatísticas envelhecem enquanto um índice não.

### Convenções do repositório

- Comentário em português, explicando o **porquê** e trazendo a medição junto. Veja o
  tom em `web/inc/clientes_db.php:12-25` e `collector/clientes_db.py:128`.
- DDL sempre `IF NOT EXISTS`.
- Nada em migração pode derrubar o webhook: `try/catch` que degrada em silêncio, com
  comentário dizendo por quê (exemplo em `clientes_db.php:154-156`).

## Commands you will need

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/inc/clientes_db.php` | `No syntax errors detected` |
| Sintaxe Python | `python3 -m py_compile collector/clientes_db.py` | exit 0, sem saída |
| Teste do modo locais | `bash deploy/test-clientes-locais.sh` | `0 falhas` |
| Teste novo deste plano | `bash deploy/test-indice-geo.sh` | `0 falhas` |
| Testes de borda PHP | `php deploy/test-webhook-tx.php && php deploy/test-webhook-produto.php` | exit 0 |

## Scope

**Em escopo** (os únicos arquivos a modificar):
- `web/inc/clientes_db.php`
- `collector/clientes_db.py`
- `deploy/test-indice-geo.sh` (criar)
- `.github/workflows/testes.yml` (só registrar o teste novo)
- `plans/README.md` (linha de status)

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `web/api/clientes.php` — o `EXISTS` está correto; o problema é ausência de índice.
  Reescrever o `EXISTS` como `IN (...)` é outra solução para o mesmo defeito e **não é
  esta**: mexeria num arquivo com números de dinheiro na tela. O plano 204 mexe nele
  por outro motivo — deixe para lá.
- `deploy/deploy-clientes-db.sh` e `deploy/merge-clientes.sql` — o índice chega pelo
  webhook; mexer no deploy do banco é o caminho com risco de clobber.
- Qualquer `ANALYZE` / `PRAGMA optimize` — deliberadamente fora.
- Os outros índices existentes — não remova `idx_pedidos_cancelado`; outras queries o
  usam legitimamente.

## Git workflow

- Branch: `advisor/203-indice-geo`
- Um commit por passo. Estilo de mensagem do repo (veja `git log --oneline -10`):
  `plano 203: <o que mudou>` — exemplo real do histórico:
  `plano 199: cria a fonte unica de etapas da ficha (inc/etapas.php)`
- NÃO faça push nem abra PR a menos que o operador peça.

## Steps

### Step 1: criar o índice no schema do coletor

Em `collector/clientes_db.py`, logo após a linha 80
(`CREATE INDEX IF NOT EXISTS idx_pedidos_cancelado ON pedidos(cancelado);`),
acrescente **dentro da mesma string de schema**:

```sql
-- Recorte geográfico da aba Clientes (plano 203). Sem ele o EXISTS de
-- api/clientes.php:227-232 cai em idx_pedidos_cancelado, que tem cardinalidade 2
-- (53.089 linhas em cancelado=0), e varre ~53k pedidos por cliente: a request de
-- filtro por cidade passou de >5 min (medida, morta no timeout) para 0,37 s.
-- A ordem (estado, cidade, cliente_id) casa os dois predicados que a UI gera —
-- só `uf`, e `uf`+`cidade` — e cobre o EXISTS inteiro (ele não lê outra coluna).
CREATE INDEX IF NOT EXISTS idx_pedidos_geo ON pedidos(estado, cidade, cliente_id);
```

**Verify**: `python3 -m py_compile collector/clientes_db.py` → exit 0, sem saída.
E `grep -c "idx_pedidos_geo" collector/clientes_db.py` → **1 ou mais**.

### Step 2: criar o índice no caminho de escrita do PHP (é assim que chega em produção)

Em `web/inc/clientes_db.php`, acrescente uma função **imediatamente após**
`_pedidos_tem_webhook_em()` (que termina na linha 202), seguindo a forma dela:

```php
/* Garante o índice do recorte geográfico da aba Clientes (Plano 203).
 *
 * Existe AQUI, e não só em collector/clientes_db.py, porque o banco de produção nunca
 * é substituído: deploy/deploy-clientes-db.sh baixa o do servidor, mescla e sobe de
 * volta — então DDL nova só chega por este caminho de escrita, na próxima entrega de
 * webhook. Custo: ~0,3 s UMA vez (70.688 pedidos); depois o IF NOT EXISTS é gratuito.
 *
 * Por que este índice: sem ele o EXISTS de api/clientes.php:227-232 cai em
 * idx_pedidos_cancelado (cardinalidade 2) e varre ~53k pedidos por cliente. Medido no
 * banco real com uf=SP&cidade=São Paulo: a request inteira passava de 5 MINUTOS (morta
 * no max_execution_time — era o "Não consegui carregar os clientes agora." da tela)
 * para 0,37 s. A ordem (estado, cidade, cliente_id) casa `uf` sozinho e `uf`+`cidade`,
 * e cobre o EXISTS, que não lê nenhuma outra coluna.
 *
 * NÃO troque por ANALYZE: foi medido, resolve igual, mas estatística envelhece e
 * índice não. Mesmo padrão de _pedidos_tem_webhook_em() acima: cache por conexão e
 * falha nunca derruba o webhook — pedido gravado sem índice é muito melhor que pedido
 * perdido; a próxima entrega tenta de novo. */
function _pedidos_tem_indice_geo(PDO $pdo): bool {
  static $cache = [];
  $k = spl_object_id($pdo);
  if (isset($cache[$k])) return $cache[$k];
  try {
    $pdo->exec("CREATE INDEX IF NOT EXISTS idx_pedidos_geo ON pedidos(estado, cidade, cliente_id)");
    return $cache[$k] = true;
  } catch (Throwable $e) {
    return $cache[$k] = false;
  }
}
```

Depois, em `_migrar_banco()` (linha 141), acrescente a chamada:

```php
function _migrar_banco(PDO $pdo): array {
  $comPreco = _pedido_itens_tem_preco($pdo);
  $comWebhookEm = _pedidos_tem_webhook_em($pdo);
  $comIndiceGeo = _pedidos_tem_indice_geo($pdo);   // Plano 203
  _normaliza_fuso_pedidos($pdo);
  return ['itens_preco' => $comPreco, 'pedidos_webhook_em' => $comWebhookEm,
          'pedidos_indice_geo' => $comIndiceGeo];
}
```

⚠️ `_migrar_banco()` é chamada **fora** de transação de propósito (veja o comentário nas
linhas 139-140). Não mova a chamada para dentro de nenhum `BEGIN`.

**Verify**: `php -l web/inc/clientes_db.php` → `No syntax errors detected`.
E `grep -c "_pedidos_tem_indice_geo" web/inc/clientes_db.php` → **2 ou mais**
(definição + chamada).

### Step 3: escrever o teste que prova o conserto

Crie `deploy/test-indice-geo.sh`. O teste tem de provar **duas** coisas, e a segunda é
a que pega a regressão de verdade:

1. `_migrar_banco()` cria `idx_pedidos_geo` num banco que não o tinha;
2. o `EXPLAIN QUERY PLAN` do `EXISTS` do filtro geográfico usa `idx_pedidos_geo` e
   **não** `idx_pedidos_cancelado`.

Um teste que só confere "o índice existe" passaria verde com o planner ignorando o
índice — que é exatamente o defeito. O check do plano é obrigatório.

Estrutura (sem framework, mesmo espírito de `deploy/test-clientes-locais.sh`, que você
deve abrir e usar como molde para o `check()`, o `mktemp -d` e o `trap`):

```bash
#!/usr/bin/env bash
# Teste do índice geográfico de `pedidos` (Plano 203).
#
# O que este teste prova:
#   · _migrar_banco() cria idx_pedidos_geo num banco que não o tinha (é assim que o
#     índice chega em produção — o deploy do banco MESCLA, não substitui);
#   · o EXISTS do filtro por uf/cidade de api/clientes.php:227-232 passa a usar
#     idx_pedidos_geo e NÃO idx_pedidos_cancelado (cardinalidade 2), que é o plano
#     que fazia a request estourar o max_execution_time.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DIR/.." && pwd)"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }
```

Depois, no corpo:

- monte `$W/clientes.sqlite` com o schema MÍNIMO (tabelas `clientes`, `pedidos`,
  `pedido_itens` com as colunas que o `EXISTS` e os CTEs usam) e **sem** `idx_pedidos_geo`;
- rode um PHP curto que dá `require_once` em `web/inc/clientes_db.php`, abre um PDO no
  banco de teste e chama `_migrar_banco($pdo)`.
  ⚠️ `clientes_db.php` usa `audit()` de `inc/util.php` e as constantes do bootstrap;
  se o `require_once` falhar por dependência, dê `require_once` em
  `web/inc/bootstrap.php` antes, com um `$GLOBALS['CFG']` mínimo — copie o bloco de
  config de `deploy/test-clientes-locais.sh:33-45`. Se ainda assim não subir, isso é
  uma STOP condition, não improvise um mock de `audit()`;
- check 1: `sqlite3 "$W/clientes.sqlite" "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_pedidos_geo'"` → `1`
- check 2: capture o plano e confira as duas metades:
  ```bash
  PLANO="$(sqlite3 "$W/clientes.sqlite" "EXPLAIN QUERY PLAN SELECT 1 FROM clientes c WHERE EXISTS (SELECT 1 FROM pedidos pg WHERE pg.cliente_id = c.id AND pg.cancelado = 0 AND pg.estado = 'SP' AND pg.cidade = 'São Paulo');")"
  echo "$PLANO" | grep -q "idx_pedidos_geo" && USA_GEO=1 || USA_GEO=0
  echo "$PLANO" | grep -q "idx_pedidos_cancelado" && USA_CANC=1 || USA_CANC=0
  check "o EXISTS usa idx_pedidos_geo" "$USA_GEO" "1"
  check "o EXISTS NAO cai em idx_pedidos_cancelado" "$USA_CANC" "0"
  ```
- feche com o rodapé de sempre:
  ```bash
  echo; if [ "$falhas" -eq 0 ]; then echo "0 falhas"; else echo "$falhas falha(s)"; exit 1; fi
  ```

**PROVA POR MUTAÇÃO (obrigatória, não pule)**: antes de considerar o passo pronto,
comente a linha `_pedidos_tem_indice_geo($pdo);` dentro de `_migrar_banco()`, rode
`bash deploy/test-indice-geo.sh` e confirme que ele **FALHA**. Depois descomente e
confirme que passa. Um teste que passa nos dois casos não testa nada — registre no
cabeçalho do arquivo de teste que a mutação foi feita e o que ela quebrou.

**Verify**: `bash deploy/test-indice-geo.sh` → termina com `0 falhas`, exit 0.

### Step 4: registrar o teste no CI

Em `.github/workflows/testes.yml`, no step
`Testes shell (endpoint de vendas + merge de clientes + atacado + etapas da ficha)`
(por volta da linha 97), acrescente ao final da lista de `bash deploy/test-*.sh`:

```yaml
          # Plano 203: o índice geográfico de `pedidos` existe E o planner o usa —
          # sem ele o filtro por cidade da aba Clientes estoura o max_execution_time.
          bash deploy/test-indice-geo.sh
```

⚠️ Verifique se esse workflow tem uma guarda de CONTAGEM de testes (o repo já teve uma).
`grep -n "test-.*\.sh" .github/workflows/testes.yml | wc -l` antes e depois: se houver
um número esperado escrito em algum lugar do arquivo, atualize-o. Se você não achar
guarda de contagem, siga em frente.

**Verify**: `grep -c "test-indice-geo.sh" .github/workflows/testes.yml` → **1 ou mais**.

### Step 5: confirmar que nada mais quebrou

**Verify**: rode, e todos devem passar:
```
bash deploy/test-clientes-locais.sh
bash deploy/test-clientes-atacado.sh
bash deploy/test-clientes-publico.sh
php deploy/test-webhook-tx.php
php deploy/test-webhook-produto.php
php deploy/test-webhook-ordem.php
```

## Test plan

- **Novo**: `deploy/test-indice-geo.sh` — os dois checks do Step 3 (índice criado por
  `_migrar_banco`; planner usa `idx_pedidos_geo` e não `idx_pedidos_cancelado`), mais a
  prova por mutação documentada no cabeçalho.
- **Molde estrutural**: `deploy/test-clientes-locais.sh` (config sintético, `mktemp -d`,
  `check()`, rodapé `0 falhas`).
- **Regressão que este teste pega**: alguém remover o índice, renomeá-lo, ou mudar a
  ordem das colunas de forma que o prefixo `estado`/`estado,cidade` deixe de casar.

## Done criteria

Todos devem valer:

- [ ] `php -l web/inc/clientes_db.php` → `No syntax errors detected`
- [ ] `python3 -m py_compile collector/clientes_db.py` → exit 0
- [ ] `bash deploy/test-indice-geo.sh` → `0 falhas`, exit 0
- [ ] A prova por mutação foi feita e está registrada no cabeçalho de `deploy/test-indice-geo.sh`
- [ ] `bash deploy/test-clientes-locais.sh` → `0 falhas`
- [ ] `grep -c "test-indice-geo.sh" .github/workflows/testes.yml` → ≥ 1
- [ ] `git status --short` não lista nenhum arquivo fora do escopo declarado
- [ ] Linha de status deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- O `EXISTS` em `web/api/clientes.php:227-232` não bater com o trecho de "Estado atual".
- `web/inc/clientes_db.php:141-146` (`_migrar_banco`) não bater com o trecho citado.
- O teste do Step 3 não conseguir dar `require_once` em `web/inc/clientes_db.php` sem
  que você precise criar mock de `audit()` ou de qualquer função do bootstrap. Reporte
  a dependência que faltou — não escreva mock.
- A prova por mutação **não** fizer o teste falhar (significa que o teste não testa nada).
- `EXPLAIN QUERY PLAN` continuar mostrando `idx_pedidos_cancelado` mesmo com o índice
  criado. Nesse caso o planner está decidindo diferente do medido: reporte o plano
  completo que você obteve.
- Você concluir que precisa mexer em `web/api/clientes.php` para o filtro funcionar.

## Maintenance notes

- **Como confirmar em produção**: o índice nasce na próxima entrega de webhook (venda ou
  mudança de status). Depois disso, clicar numa cidade na aba Clientes tem de responder
  em menos de 1 s. Se o operador quiser forçar antes, o webhook de PRODUTO também chama
  `_migrar_banco()` e é disparável em segurança pelo backfill.
- **O que o revisor deve olhar no PR**: (a) que nada foi acrescentado a `clientes_db()`
  — a conexão de leitura continua sem escrever; (b) que a chamada de
  `_pedidos_tem_indice_geo()` está fora de transação; (c) que a prova por mutação está
  registrada.
- **Custo de escrita**: `idx_pedidos_geo` acrescenta uma entrada de índice por INSERT/
  UPDATE em `pedidos`. Com ~70k linhas e o volume atual de webhook (alguns pedidos por
  hora), é irrelevante. Se um dia o backfill em massa ficar lento, é aqui que se olha.
- **Deliberadamente fora**: `ANALYZE` (medido, resolve igual, mas envelhece);
  reescrever o `EXISTS` como `IN (...)`; índices para `pedidos.origem` e
  `pedidos.situacao` (outros achados, outros planos).
- **Interage com o plano 204**, que acrescenta `de`/`ate` DENTRO deste mesmo `EXISTS`.
  O índice continua servindo (o prefixo `estado, cidade` não muda), mas quem executar o
  204 deve reconferir o `EXPLAIN QUERY PLAN` depois — o teste deste plano é justamente
  quem avisa se quebrar.
