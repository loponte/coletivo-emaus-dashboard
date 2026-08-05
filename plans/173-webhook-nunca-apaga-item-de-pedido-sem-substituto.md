# Plan 173: o webhook nunca apaga os itens de um pedido sem ter com que substituí-los

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat f49441b..HEAD -- web/inc/clientes_db.php collector/clientes_db.py`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1 — o mais urgente do lote
- **Effort**: S
- **Risk**: BAIXO — a mudança só acrescenta uma condição antes de um `DELETE`
- **Depends on**: nenhum
- **Category**: bug (perda de dado irreversível)
- **Planned at**: commit `f49441b`, 2026-08-05

## Why this matters

Este é o único defeito do lote que **destrói dado que não volta**.

`clientes.sqlite` é alimentado em tempo real pelo webhook da Loja Integrada. Esse
webhook é **DELTA, não retrato**: ele entrega o que mudou, e o que não chegou não
volta sozinho. Não existe recoleta que reconstrua um item de pedido perdido — a
API da LI não devolve retroativo item a item para pedido antigo, e o snapshot do
collector cobre só 95 dias (`RECENT_DAYS` em `collector/loja_api.py:50`).

O caminho de escrita apaga **incondicionalmente** todas as linhas de
`pedido_itens` daquele pedido e só depois tenta regravá-las a partir de
`$payload['itens']`. Se essa chave não vier — e um webhook de *mudança de
situação* (pago → em separação → enviado → entregue) tem toda razão para não
carregar o carrinho inteiro — o laço não roda nenhuma vez, a transação **commita
com sucesso** e o pedido fica sem itens para sempre.

O estrago não é visível: o pedido continua existindo, continua contando receita no
total (`pedidos.valor_total` é outra tabela), e some silenciosamente dos rankings
por produto, do "mais vendidos", da receita por SKU e do `itens_vendidos`. Ninguém
recebe erro. A tela simplesmente passa a mostrar menos produto vendido do que
houve.

E acontece **preferencialmente com os pedidos recentes**, porque cada mudança de
situação é uma nova chance de perder: um pedido comum recebe 3 a 5 entregas ao
longo da vida.

O mesmo desenho está copiado no lado Python (`collector/clientes_db.py:382`), que
roda no `upsert_from_raw` da coleta.

## Current state

### O caminho PHP (`web/inc/clientes_db.php:246-355`)

A função é `clientes_db_upsert_webhook_pedido(PDO $pdo, array $payload): ?int`.
Ela abre transação na linha 259 e commita na 350 (com `rollBack()` na 353).

Dentro dela, na **linha 328**:

```php
  $pdo->prepare('DELETE FROM pedido_itens WHERE pedido_numero = ?')->execute([$numero]);
  /* Preço do MOMENTO DA VENDA (Plano 153): o payload traz preco_venda/preco_subtotal por
     item. Sem guardar, a receita por produto só podia ser reconstruída com o preço de HOJE —
     errado em qualquer peça que já esteve em promoção. As colunas são acrescentadas por
     _pedido_itens_tem_preco() porque o banco de produção JÁ EXISTIA sem elas. */
  $ins = $comPreco
    ? $pdo->prepare('INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade,
                       preco_venda, preco_subtotal, produto_id) VALUES (?,?,?,?,?,?,?)')
    : $pdo->prepare('INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade) VALUES (?,?,?,?)');
  foreach (($payload['itens'] ?? []) as $it) {
    $base = [$numero, $it['sku'] ?? null, $it['nome'] ?? null, (float)($it['quantidade'] ?? 0)];
    if ($comPreco) {
      // `preco_promocional` tem precedência sobre `preco_venda`? NÃO: no payload do pedido o
      // `preco_venda` JÁ é o valor cobrado (é venda consumada, não vitrine). Não inverter
      // isto — a inversão foi exatamente o bug do loja_viva.js do bot (CDC art. 30).
      $base[] = isset($it['preco_venda']) ? (float)$it['preco_venda'] : null;
      $base[] = isset($it['preco_subtotal']) ? (float)$it['preco_subtotal'] : null;
      $base[] = isset($it['produto_id']) ? (int)$it['produto_id'] : null;
    }
    $ins->execute($base);
  }
```

O `?? []` na linha do `foreach` é justamente o que transforma "não veio item" em
"zero item", sem distinguir de "o pedido realmente não tem item".

### O gêmeo Python (`collector/clientes_db.py:382-387`)

```python
        conn.execute("DELETE FROM pedido_itens WHERE pedido_numero=?", (numero,))
        for it in (slim.get("itens") or []):
            conn.execute(
                "INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade) VALUES (?,?,?,?)",
                (numero, it.get("sku"), it.get("nome"), float(it.get("qtd") or 0)),
            )
```

Mesmo desenho, mesmo defeito.

### O que NÃO é o mesmo caso

`collector/clientes_db.py:328` (`DELETE` dentro do importador de CSV) roda numa
carga em lote onde os itens vêm linha a linha do próprio CSV, com o `INSERT` fora
do `if`. **Não mexa nele** — é outro fluxo e o desenho está correto lá.

## Files in scope

- `web/inc/clientes_db.php` — só a função `clientes_db_upsert_webhook_pedido`
- `collector/clientes_db.py` — só a função que contém a linha 382 (`upsert_from_raw`)
- `collector/test_webhook_itens.py` — **criar** (ver Test plan)
- `.github/workflows/testes.yml` — **só** o número da guarda de contagem (Step 5)

## Files explicitly OUT of scope

- `collector/clientes_db.py:328` — o importador de CSV, explicado acima.
- `web/api/webhook_loja_pedido.php` — o endpoint que chama a função. A correção é
  na função, não no chamador; mexer nos dois é duplicar a guarda.
- `web/inc/clientes_db.php`, função `clientes_db_upsert_webhook_produto` — outro
  webhook, outro problema, não é este plano.
- **A constante `PEDIDO_PAGO_SQL`** e qualquer coisa que some dinheiro. Este plano
  não muda nenhum número na tela; muda o que é preservado no banco.
- `deploy/merge-clientes.sql` — o caminho de merge é outro; não toque.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe PHP | `php -l web/inc/clientes_db.php` | `No syntax errors` |
| Sintaxe Python | `cd collector && uv run python -c "import clientes_db"` | exit 0 |
| Teste novo | `cd collector && uv run test_webhook_itens.py` | imprime OK, exit 0 |
| Suite existente | `cd collector && for f in test_*.py; do uv run "$f" || echo "FALHOU $f"; done` | nenhum FALHOU |

Não há runner de PHP no repo. A prova do lado PHP é o Step 3 (script de mesa).

## Steps

### Step 1: a regra, em PHP

Em `web/inc/clientes_db.php`, dentro de `clientes_db_upsert_webhook_pedido`,
**antes** da linha do `DELETE`, decida se há substituto:

```php
  /* Só apaga os itens se o payload traz com que substituí-los (plano 173).
     O webhook é DELTA: uma entrega de MUDANÇA DE SITUAÇÃO (pago → separação →
     enviado → entregue) não precisa carregar o carrinho, e um pedido comum recebe
     3 a 5 dessas. Apagar sem substituto perdia a linha de venda PARA SEMPRE — não
     existe recoleta item a item na API da LI, e o snapshot cobre só 95 dias.
     Ausente ≠ vazio: `itens: []` explícito é uma afirmação do remetente e é
     respeitada; a chave faltando é silêncio, e silêncio preserva. */
  $temItens = array_key_exists('itens', $payload) && is_array($payload['itens']);
  if ($temItens) {
    $pdo->prepare('DELETE FROM pedido_itens WHERE pedido_numero = ?')->execute([$numero]);
  }
```

e mude o `foreach` para iterar só quando `$temItens` — ou deixe o `foreach` como
está, já que com `$temItens === false` a chave não existe e o `?? []` devolve
lista vazia. **Prefira envolver o bloco inteiro (`$ins` + `foreach`) num
`if ($temItens) { ... }`**: fica explícito que o par apagar-e-regravar anda junto.

⚠️ **`itens: []` explícito continua apagando.** Isso é intencional e está no
comentário: uma lista vazia é o remetente afirmando "este pedido não tem item";
a chave ausente é silêncio. Não colapse os dois casos.

**Verify**:

```bash
php -l web/inc/clientes_db.php
grep -c 'array_key_exists(.itens., \$payload)' web/inc/clientes_db.php   # esperado: 1
# o DELETE não pode mais estar solto no nível da função:
grep -n 'DELETE FROM pedido_itens' web/inc/clientes_db.php               # deve aparecer dentro do if
```

### Step 2: a mesma regra, em Python

Em `collector/clientes_db.py`, na função que contém a linha 382:

```python
        # Só apaga os itens se vieram com que substituir (plano 173) — mesma regra do
        # webhook em web/inc/clientes_db.php. Ausente ≠ vazio: lista vazia explícita
        # apaga (é afirmação), chave faltando preserva (é silêncio).
        itens = slim.get("itens")
        if isinstance(itens, list):
            conn.execute("DELETE FROM pedido_itens WHERE pedido_numero=?", (numero,))
            for it in itens:
                conn.execute(
                    "INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade) VALUES (?,?,?,?)",
                    (numero, it.get("sku"), it.get("nome"), float(it.get("qtd") or 0)),
                )
```

**Verify**:

```bash
cd collector && uv run python -c "import clientes_db; print('import ok')"
grep -c 'isinstance(itens, list)' clientes_db.py    # esperado: 1
```

### Step 3: provar em PHP, de mesa, contra um sqlite temporário

Não há runner de PHP. Escreva um script **descartável** em
`/tmp/prova173.php` (NÃO no repositório) que:

1. cria um sqlite em `:memory:` com as tabelas `clientes`, `pedidos` e
   `pedido_itens` (copie o `CREATE TABLE` de `web/inc/clientes_db.php` — procure
   por `CREATE TABLE IF NOT EXISTS pedido_itens`);
2. carrega `web/inc/clientes_db.php` (pode precisar de stubs mínimos; se ele
   exigir `bootstrap.php`, crie um stub com as funções que faltarem);
3. chama `clientes_db_upsert_webhook_pedido` **três vezes** com o mesmo `numero`:
   - (a) payload COM `itens` de 2 linhas → esperado: 2 linhas em `pedido_itens`;
   - (b) payload SEM a chave `itens` (só mudança de `situacao`) → **esperado: as 2
     linhas continuam lá**;
   - (c) payload com `itens: []` explícito → esperado: 0 linhas.
4. imprime a contagem depois de cada uma e sai com código != 0 se algum esperado
   falhar.

**Esperado**: `2, 2, 0`.
**STOP condition**: se (b) devolver 0, a correção não pegou — pare e reporte.

Apague o `/tmp/prova173.php` ao final. **Cole a saída dos três números no
relatório** — é a prova deste plano.

### Step 4: um teste de verdade, versionado, no lado Python

Crie `collector/test_webhook_itens.py`. **Siga a estrutura de
`collector/test_ai_preserva.py`** (é o exemplar do repo: funções `def test_*` E um
bloco `if __name__ == "__main__":` que as chama — sem esse bloco o teste não
executa nada quando rodado com `uv run`, que é como o CI roda).

O teste deve, com um sqlite temporário (`tempfile`):

1. inserir um pedido com 2 itens pelo caminho real do módulo;
2. reprocessar o MESMO pedido sem a chave `itens` → afirmar que continuam 2;
3. reprocessar com `itens: []` → afirmar que ficam 0;
4. reprocessar com 3 itens novos → afirmar que ficam 3 (substituição funciona).

Cabeçalho do arquivo, explicando por que ele existe:

```python
"""Guarda do plano 173: o upsert de pedido não pode apagar `pedido_itens` quando o
payload não traz `itens`. O webhook da Loja Integrada é DELTA — uma entrega de
mudança de situação não carrega o carrinho — e item perdido NÃO volta: não há
recoleta item a item na API, e o snapshot do collector cobre só 95 dias.
Se este teste ficar vermelho, alguém reintroduziu a perda silenciosa de venda."""
```

**Verify**:

```bash
cd collector && uv run test_webhook_itens.py && echo "teste novo ok"
grep -c '__main__' test_webhook_itens.py    # esperado: 1  (sem isso o CI não roda nada)
```

### Step 5: destravar o contador do CI (obrigatório — senão o CI fica vermelho)

`.github/workflows/testes.yml` tem uma guarda **de propósito** que fixa o número de
arquivos de teste:

```bash
            if [ "$count" -ne 15 ]; then
              echo "::error::esperava exatamente 15 arquivos de teste (test_*.py), achou $count"
              exit 1
            fi
```

O comentário acima dela explica: *"Quando o 16º teste for criado, este job fica
vermelho até alguém atualizar este número — é o lembrete barato de que o teste novo
precisa entrar no CI."* Você acabou de criar o 16º.

Troque `15` por `16` nas duas ocorrências (a condição e a mensagem). **Só isso** —
não mexa em mais nada do workflow.

**Verify**:

```bash
grep -n 'ne 16\|exatamente 16' .github/workflows/testes.yml   # esperado: 2 linhas
grep -c 'ne 15\|exatamente 15' .github/workflows/testes.yml   # esperado: 0
ls collector/test_*.py | wc -l                                 # esperado: 16
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/testes.yml'))" && echo "yaml ok"
```

⚠️ Se outro plano do lote já tiver mudado esse número, ajuste para o valor certo
(`ls collector/test_*.py | wc -l`) e **diga isso no relatório**.

### Step 6: a suíte inteira continua verde

```bash
cd collector
for f in test_*.py; do uv run "$f" >/dev/null 2>&1 || echo "FALHOU $f"; done
echo "fim"
```

**Esperado**: nenhuma linha `FALHOU`.
⚠️ Se algum teste JÁ estava falhando antes da sua mudança, diga isso no relatório
e não tente consertar — é outro plano.

⚠️ **Atenção**: 4 dos 15 testes existentes passam sem executar asserção nenhuma
(não têm bloco `__main__`). Isso é conhecido e é o plano 177 — **não conserte
aqui**. Só não copie esse defeito no seu teste novo: o Step 4 exige o `__main__`
justamente por isso.

## Test plan

- **Novo**: `collector/test_webhook_itens.py`, 4 casos (com itens / sem a chave /
  lista vazia / substituição), no formato de `collector/test_ai_preserva.py`.
- **De mesa**: o Step 3 prova o lado PHP contra sqlite real, com os três números.
- Não crie teste de PHP versionado: o repo não tem runner de PHP e criar um é
  outro plano (ver 176).

## Done criteria

```bash
php -l web/inc/clientes_db.php
cd collector && uv run python -c "import clientes_db" && echo "python ok"
test $(grep -c 'array_key_exists(.itens., \$payload)' ../web/inc/clientes_db.php) -eq 1 && echo "ok: guarda PHP"
test $(grep -c 'isinstance(itens, list)' clientes_db.py) -eq 1 && echo "ok: guarda Python"
test -f test_webhook_itens.py && uv run test_webhook_itens.py && echo "ok: teste novo passa"
test $(grep -c '__main__' test_webhook_itens.py) -eq 1 && echo "ok: teste executa de verdade"
cd .. && test $(ls collector/test_*.py | wc -l | tr -d ' ') -eq $(grep -oE 'ne ([0-9]+)' .github/workflows/testes.yml | head -1 | grep -oE '[0-9]+') && echo "ok: contador do CI bate com a suite"
git status --short
```

Mais os três números do Step 3 (`2, 2, 0`) citados no relatório.

## STOP conditions

Pare e reporte se:

- O caso (b) do Step 3 devolver 0 itens — a guarda não pegou.
- Você precisar mexer em `web/api/webhook_loja_pedido.php` para fazer funcionar.
- Você se pegar mexendo em `collector/clientes_db.py:328` (o importador de CSV).
- Algum teste da suíte que passava antes passar a falhar.
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: em caminho DELTA, *ausente* nunca significa
  *vazio*. Apagar só quando há substituto. Vale para qualquer webhook novo — o de
  produto (`clientes_db_upsert_webhook_produto`) merece a mesma auditoria, e é o
  próximo lugar a olhar se aparecer sumiço de dado.
- **Este plano não recupera o que já se perdeu.** Para medir o estrago em
  produção, a consulta é: pedidos sem nenhuma linha em `pedido_itens`, cruzados
  com `valor_total > 0`. Rodar isso exige o sqlite de produção (SFTP) e está fora
  do escopo daqui — mas é a primeira coisa a fazer depois que a guarda subir.
- Quem revisar deve olhar especificamente se o `if` envolve **o par** apagar +
  regravar, e não só o `DELETE`: envolver só o `DELETE` deixaria o `INSERT`
  duplicando linha a cada re-entrega.
