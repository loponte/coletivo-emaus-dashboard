# Plano 194: O webhook de pedido para de aceitar entrega fora de ordem

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/inc/clientes_db.php web/api/webhook_loja_pedido.php`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: S (se o passo 1 achar carimbo) / M (se precisar criar um)
- **Risco**: MED — mexe na borda de escrita em tempo real; um erro faz o painel
  parar de receber pedido
- **Depende de**: nenhum
- **Categoria**: bug / security
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

O upsert de pedido grava `situacao` e `cancelado` **sem nenhuma guarda de
versão**:

```php
    ON CONFLICT(numero) DO UPDATE SET
      cliente_id=excluded.cliente_id, data_criacao=excluded.data_criacao,
      situacao=excluded.situacao, cancelado=excluded.cancelado,
```

A Loja Integrada entrega **3 a 5 mudanças de situação por pedido** (pago →
separação → enviado → entregue) e **re-entrega quando recebe 5xx** — o que este
mesmo endpoint devolve em erro (`webhook_loja_pedido.php:58-62`). Uma entrega
atrasada, repetida ou fora de ordem grava um estado **anterior** por cima do
atual: "Pedido Entregue" pode voltar a "Aguardando pagamento", e `cancelado` pode
voltar a 1.

Isso não é cosmético. `PEDIDO_PAGO_SQL` (`web/inc/clientes_db.php:25`) decide o
que conta como receita **a partir de `situacao`**. Um pedido que regride sai da
conta de faturamento de `metas.php`, `cupons.php` e `loja_vendas.php` — em
silêncio, sem log, sem erro.

O irmão deste código **já tem** a proteção. O upsert de **produto**, 100 linhas
acima no mesmo arquivo (`web/inc/clientes_db.php:205`):

```php
    WHERE excluded.data_modificacao > COALESCE(produtos.data_modificacao, '')
```

com o comentário explicando que a LI avisa que hooks repetidos acontecem. O de
pedido nasceu sem o equivalente.

Como efeito colateral, isso também é o vetor de **replay** dos webhooks: quem
capturar uma entrega antiga e reenviá-la altera dado de negócio. O token
(`hash_equals`, correto) autentica o remetente, mas nada impede a repetição.

## Estado atual

### O upsert sem guarda — `web/inc/clientes_db.php:306-326`

```php
  $pdo->prepare("
    INSERT INTO pedidos (numero, cliente_id, data_criacao, situacao, cancelado,
      forma_pagamento, forma_envio, valor_subtotal, valor_envio, valor_desconto,
      valor_total, cep, cidade, estado, cupom, utm_campaign, rastreamento, origem, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'webhook', datetime('now'))
    ON CONFLICT(numero) DO UPDATE SET
      cliente_id=excluded.cliente_id, data_criacao=excluded.data_criacao,
      situacao=excluded.situacao, cancelado=excluded.cancelado,
      (...)
      rastreamento=excluded.rastreamento, origem='webhook', updated_at=datetime('now')
  ")->execute([...]);
```

### A proteção que o irmão tem — `web/inc/clientes_db.php:185-205`

```php
  /* WHERE no DO UPDATE = o dedup. `excluded.data_modificacao > produtos.data_modificacao`
     em texto ISO-8601 compara certo (mesma precisão, mesmo fuso vindo da LI). O
     COALESCE cobre linha antiga sem data: nesse caso deixa gravar. */
```

### O único filtro que existe hoje — `web/api/webhook_loja_pedido.php:39-44`

```php
// Dedup recomendado pela doc: só processa quando a situação de fato mudou
// (default true se o campo faltar — não queremos silenciosamente descartar dado).
$alterou = $payload['situacao']['situacao_alterada'] ?? true;
if (!$alterou) {
  echo json_encode(['ok' => true, 'skip' => 'sem mudança de situação']);
  exit;
}
```

Isso filtra "não mudou nada", não "isto é mais velho que o que eu tenho".

### O que se sabe do payload

`data_modificacao` **existe** no payload de **produto** — comprovado por
`deploy/test-webhook-produto.php:31`. Para o payload de **pedido**, não há
evidência no repositório de que exista, e a tabela `pedidos`
(`collector/clientes_db.py`) **não tem** essa coluna. **É isso que o passo 1
resolve.**

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/inc/clientes_db.php && php -l web/api/webhook_loja_pedido.php` | sem erro |
| Teste que já existe | `php deploy/test-webhook-tx.php` | `OK TX: rollback preservou os itens` |
| Teste deste plano | `php deploy/test-webhook-ordem.php` | `OK ORDEM` |
| Ver situações reais | `sqlite3 collector/data/clientes.sqlite "SELECT DISTINCT situacao FROM pedidos WHERE origem='webhook';"` | lista de estados |

## Escopo

**Em escopo**:
- `web/inc/clientes_db.php` — a guarda no `DO UPDATE`
- `collector/clientes_db.py` — a coluna nova, **se** o passo 1 concluir que precisa
- `deploy/test-webhook-ordem.php` (criar)
- `.github/workflows/testes.yml`

**Fora de escopo**:
- O gate de autenticação de `webhook_loja_pedido.php`. O comentário do arquivo é
  explícito: *"NUNCA gate por current_user()/role_can()/csrf_check aqui"* — a LI
  não tem sessão nossa. Isso está **correto**; não "conserte".
- O upsert de produto — já tem a guarda.
- O bloco de itens (`DELETE` + `INSERT`), protegido pelo plano 173.
- Rate limit no webhook. É um achado real e separado, não este plano.

## Git

- Branch: `advisor/194-webhook-guarda-de-ordem`
- Mensagem: `Plano 194: o webhook de pedido para de aceitar entrega fora de ordem`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: descobrir se o payload traz carimbo (decide o resto do plano)

O caminho barato é usar um campo que a LI já mande. Investigue, nesta ordem:

**1a.** Procure a documentação real do webhook no repositório:
```bash
grep -rn "webhook" plans/*.md | grep -i "pedido" | head -20
grep -rln "situacao_alterada" plans/ docs/
```

**1b.** Procure vestígio de payload real gravado:
```bash
sqlite3 .painel-data/app.sqlite "SELECT action, detail FROM audit WHERE action LIKE 'webhook_pedido%' ORDER BY id DESC LIMIT 10;"
```

**1c.** Verifique se algum campo de data além de `data_criacao` chega ao banco:
```bash
sqlite3 collector/data/clientes.sqlite "PRAGMA table_info(pedidos);"
```

Agora escolha o ramo:

- **Ramo A — existe um campo de data de alteração no payload** (algo como
  `data_modificacao`, `data_alteracao`, `situacao.data`): use-o. Vá para o passo 2A.
- **Ramo B — não existe nenhum**: vá para o passo 2B, que cria um carimbo de
  recebimento no servidor.

**Escreva no relatório final qual ramo você seguiu e por quê.** Se o passo 1 for
inconclusivo — você acha um campo mas não tem certeza de que a LI o preenche
sempre — **PARE e reporte**: uma guarda baseada em campo que às vezes vem vazio
descartaria entregas legítimas, e perder pedido é pior que o defeito atual.

### Passo 2A: guarda pelo carimbo da LI (ramo A)

Acrescente a coluna em `collector/clientes_db.py` (na definição de `pedidos`) e a
migração idempotente no lado PHP, **seguindo exatamente** o padrão de
`_pedido_itens_tem_preco()` (`web/inc/clientes_db.php:119-138`) — a função existe
porque `CREATE TABLE IF NOT EXISTS` **não acrescenta coluna em tabela que já
existe**, e o banco de produção nasceu sem ela.

Depois, no `ON CONFLICT`, acrescente ao final:

```sql
    WHERE excluded.<carimbo> >= COALESCE(pedidos.<carimbo>, '')
```

> `>=` e não `>`: no upsert de produto o `>` está certo porque hook repetido com a
> mesma data é ruído. Aqui, uma re-entrega idêntica após um 5xx é o caminho normal
> de recuperação e **precisa** poder gravar — foi ela que o 500 provocou.

### Passo 2B: carimbo de recebimento (ramo B)

Sem carimbo do remetente, não dá para saber qual entrega é mais nova. O que dá
para fazer, e é honesto:

1. Acrescentar a coluna `webhook_em TEXT` (idem passo 2A, mesmo padrão de
   migração), gravada com `datetime('now')` a cada entrega aceita.
2. **Não** inventar uma ordem de situações. A LI pode ter estados que não
   conhecemos, e uma lista escrita à mão descartaria transição legítima.
3. Registrar a regressão em vez de bloqueá-la:

```php
/* Plano 194, ramo B: sem carimbo do remetente não dá para saber qual entrega é a mais
   nova, então NÃO bloqueamos — bloquear com base numa ordem de situações inventada
   por nós descartaria transição legítima, e perder pedido é pior que o defeito.
   O que dá para fazer é PARAR DE SER SILENCIOSO: quando um pedido sai de um estado
   pago para um não-pago, registra em audit. Se aparecer no log, aí sim temos caso
   concreto para levar à Loja Integrada e para justificar uma guarda de verdade. */
```

Use `pedidoPago()`-equivalente em PHP: compare o estado anterior e o novo contra
`PEDIDO_PAGO_SQL` — leia a linha antes do upsert e, se `era pago && agora não é`,
chame `audit('webhook_pedido_regressao', null, "numero=$numero '$antes' -> '$depois'")`.

**Verifique** (nos dois ramos): `php -l web/inc/clientes_db.php` → sem erro

### Passo 3: escrever o teste

Crie `deploy/test-webhook-ordem.php`, modelado em `deploy/test-webhook-tx.php`
(leia-o: sqlite em memória, chama a função de produção de verdade, e o comentário
dele explica por que conferir **conteúdo** e não contagem).

Casos, no ramo A:

| Passo | Esperado |
|---|---|
| entrega situação "Pedido Pago" com carimbo T2 | grava |
| entrega "Aguardando pagamento" com carimbo T1 (mais antigo) | **não** grava; `situacao` continua "Pedido Pago" |
| re-entrega idêntica com carimbo T2 | grava (é o caminho de recuperação do 5xx) |
| entrega "Pedido Entregue" com carimbo T3 | grava |
| pedido novo (sem linha anterior) | grava, qualquer carimbo |

Casos, no ramo B:

| Passo | Esperado |
|---|---|
| pago → não-pago | grava **e** existe linha em `audit` com `webhook_pedido_regressao` |
| pago → pago (avanço normal) | grava, **sem** linha de regressão |
| `webhook_em` preenchido a cada entrega | não-nulo |

Prova por mutação, no fim do arquivo:

```php
// PROVA POR MUTAÇÃO (à mão, fora do CI):
//  ramo A: remova o WHERE do DO UPDATE — o check "entrega antiga nao sobrescreve"
//          TEM de falhar.
//  ramo B: remova a chamada de audit() — o check "regressao registrada" TEM de falhar.
// Se ficar verde, o teste não está exercitando a guarda.
```

**Verifique**: `php deploy/test-webhook-ordem.php` → imprime `OK ORDEM`, exit 0
**Verifique a mutação**: aplique, confirme a falha, desfaça.

### Passo 4: pôr no CI

O `testes.yml` roda hoje só dois testes shell — os testes PHP de `deploy/`
(`test-webhook-tx.php`, `test-item-preco.php`, `test-webhook-produto.php`)
**existem e nunca são executados pelo CI**. Acrescente o seu e, já que está ali,
os que estavam órfãos:

```yaml
      - name: Testes PHP de borda (webhook e preço de item)
        run: |
          set -euo pipefail
          php deploy/test-webhook-tx.php
          php deploy/test-webhook-produto.php
          php deploy/test-item-preco.php
          php deploy/test-webhook-ordem.php
```

> Se algum dos três antigos falhar, **PARE e reporte** — você acabou de descobrir
> uma regressão que estava escondida por não rodar. Não conserte por conta
> própria neste plano.

**Verifique**: `grep -c "test-webhook-ordem.php" .github/workflows/testes.yml` → `1`
**Verifique**: cada um dos quatro roda localmente sem erro.

## Plano de teste

- **Arquivo novo**: `deploy/test-webhook-ordem.php`.
- **Padrão**: `deploy/test-webhook-tx.php` — mesma técnica, e o comentário dele
  ("conferir o CONTEÚDO, não a contagem") vale aqui também.
- **Ganho lateral**: três testes PHP que existiam e nunca rodavam passam a rodar.

## Critérios de pronto

- [ ] `php -l web/inc/clientes_db.php && php -l web/api/webhook_loja_pedido.php` → sem erro
- [ ] `php deploy/test-webhook-ordem.php` → `OK ORDEM`
- [ ] `php deploy/test-webhook-tx.php` → continua passando
- [ ] A mutação do passo 3 derruba o check (testado e desfeito)
- [ ] `grep -c "test-webhook-ordem.php" .github/workflows/testes.yml` → 1
- [ ] O ramo escolhido (A ou B) está declarado no relatório final, com o motivo
- [ ] Se criou coluna: a migração é idempotente e roda em banco pré-existente
      (teste com um sqlite **sem** a coluna)
- [ ] Linha do 194 atualizada em `plans/README.md`

## Condições de PARADA

- O passo 1 for inconclusivo sobre o campo de carimbo.
- A migração de coluna não for idempotente. `_migrar_banco` é chamado pelos DOIS
  webhooks a cada entrega — um `ALTER TABLE` que falha na segunda vez derruba o
  recebimento de pedido. Teste rodando o upsert **duas vezes seguidas**.
- Algum dos três testes PHP órfãos falhar ao entrar no CI.
- Você considerar acrescentar autenticação de sessão ao webhook. Está
  explicitamente proibido pelo comentário do arquivo, e por bom motivo.

## Notas de manutenção

- **O que revisar no PR**: `>=` e não `>` no ramo A (a re-entrega após 5xx precisa
  passar), e a idempotência do `ALTER TABLE`.
- **O par Python**: `collector/clientes_db.py` tem a definição espelhada do
  schema. O comentário de `web/inc/clientes_db.php:112-114` avisa: *"se
  acrescentar coluna lá, acrescente aqui"*. Vale nos dois sentidos.
- **Se o ramo B registrar regressões de verdade**: leve o log à Loja Integrada.
  Com casos concretos, dá para pedir o campo de versão — e aí o ramo A vira
  possível, com um plano pequeno.
- **O rate limit continua ausente** nos dois webhooks. É achado separado; o
  exemplar de como fazer está em `web/api/bot_cliente.php:97-107`.
