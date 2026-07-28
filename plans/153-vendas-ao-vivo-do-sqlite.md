# Plano 153: Janelas de venda ao vivo do sqlite (parar de re-puxar a LI para ter número)

> **Executor instructions**: Siga passo a passo. Rode as verificações. STOP conditions valem.
> Ao terminar, atualize a linha em `plans/README.md`.
>
> **Passo 0 obrigatório:** `git merge main --no-edit`. O plano **152 precisa estar dentro**
> (tabela `produtos` + `api/produtos.php`): a `receita` por produto sai do preço, e preço
> mora naquela tabela. Sem o 152, STOP.
>
> **Ambiente:** `cd collector && /Users/mac/.local/bin/uv run --with pytest pytest`.
> PHP: `php -l` + `php -S` com config de teste (receita em `plans/152`, seção Verificação).

## Status

- **Priority**: P1 (é o último pedaço do painel que ainda depende de alguém rodar o collector)
- **Effort**: M
- **Risk**: MED-ALTO — muda NÚMERO na tela (receita, ticket, mais vendidos). Errar aqui é pior
  que não fazer: o operador decide com esses números.
- **Depends on**: **152**
- **Category**: architecture / automação
- **Planned at**: 2026-07-27

## A pergunta do operador, e a resposta medida

> "me explique sobre ler do banco em vez de repuxar, ja fazemos isso?"

**Já, em metade do painel — e essa metade é justamente a que atualiza sozinha.**

| lê de onde | quem | fresco? |
|---|---|---|
| **sqlite do host, ao vivo** | `api/clientes.php`, `api/metas.php`, `api/cupons.php` e (152) `api/produtos.php` | **sim, tempo real** — webhook alimenta |
| snapshot `web/data/loja.json`, gerado no Mac | a página Loja: `windows.*` (receita, pedidos, ticket, mais_vendidos, ranking_receita) e o bloco `ai` | **não** — só quando alguém roda o collector |

O `metas.php` já faz, hoje, `SUM(valor_total)`/`COUNT(*)`/`AVG` por ano, por mês, por estado,
por cidade e do período corrente, **tudo em SQL sobre `pedidos`**. Ou seja: o padrão existe,
está em produção e é usado. O que falta é aplicá-lo às 5 janelas da página Loja.

### O que o collector re-puxa hoje, por run (medido em `loja_api.py`)
| chamada | frequência | dá pra parar de puxar? |
|---|---|---|
| `recent_orders(95d)` | **todo run** | **sim** — os pedidos já estão no sqlite do host, em tempo real, pelo webhook |
| `enrich_items(...)` | todo run (cache incremental) | **sim** — `pedido_itens` já vem no webhook de pedido |
| `fetch_stock()` | **todo run, completo** | **sim** — estoque agora chega por webhook (152) |
| `fetch_catalog()` | 1×/dia (`CATALOG_TTL_DAYS = 1`) | **sim** — catálogo agora chega por webhook (152) |

## O ponto que muda a decisão (não pular esta parte)

**Trocar a fonte do collector de API para banco NÃO deixa o painel mais fresco.** Alguém
ainda tem que *rodar* a análise; ler do banco só a deixa mais rápida e barata. Freshness do
`loja.json` é limitada por **quem dispara**, não por **de onde lê**.

Então "ler do banco em vez de repuxar" tem duas leituras, e só uma serve ao pedido do
operador ("atualizar no menor tempo possível, sem esforços externos"):

- ❌ **Fazer o `collect.py` ler do banco local.** Ganho: run mais rápido. Custo: refatorar o
  `loja_analyze` inteiro **e** manter o banco local fresco (download do banco de 57 MB pelo
  `deploy-clientes-db.sh` a cada vez). O painel continua parado até alguém rodar. **Rejeitado**
  — é o trabalho maior com o menor ganho.
- ✅ **Calcular as janelas no HOST, em SQL, como o `metas.php` já faz.** A página Loja passa a
  mostrar venda de tempo real sem Mac, sem collector e sem IA. É este plano.

Depois disto, o collector e o Claude ficam só com o que **realmente** exige geração:
diagnóstico, recomendações, roteiros — e as métricas que não têm webhook (GA4, Meta Ads,
Instagram). Que é exatamente a divisão que o operador pediu.

## Passos

### Passo 1 — `web/api/loja_vendas.php`
`GET ?janelas=7d,14d,30d,60d,90d` (default: as 5). Papel: **`loja`** (mesma regra do
`loja_proxy.php`/`produtos.php`). Somente leitura. Devolve, por janela, a MESMA forma do
`loja.json` — divergir quebra o front em silêncio:

```
{ "7d": { "overview": {pedidos, receita, ticket_medio, itens_vendidos, recompra_pct},
          "mais_vendidos": [{nome, sku, qty, receita, produto_id}],
          "ranking_receita": [ ...idem... ] }, ... }
```

- `overview` → `COUNT(*)`, `SUM(valor_total)`, `AVG(valor_total)` em `pedidos`;
  `itens_vendidos` = `SUM(quantidade)` em `pedido_itens`.
- **Use o MESMO predicado de pedido pago do `metas.php`/`cupons.php`** (a constante `$PAGA`).
  Reimplementar "o que conta como venda" com outro critério faz a página Loja e a Metas
  divergirem — e aí ninguém confia em nenhuma das duas. **STOP** se `$PAGA` não estiver
  extraível/reusável: extraia primeiro, num commit só disso.
- `recompra_pct` = clientes com ≥2 pedidos na janela ÷ clientes com ≥1, ×100.
- `mais_vendidos`/`ranking_receita` → `pedido_itens` agrupado por sku, `SUM(quantidade)`.

### Passo 2 — a `receita` por produto (é aqui que mora o risco)
`pedido_itens` guarda `sku`, `nome_produto` e `quantidade` — **não guarda preço unitário**.
Hoje o collector multiplica pelo preço do catálogo. No host, o preço vem do `JOIN` com
`produtos` (152) por `sku`.

⚠️ **Isso é preço de HOJE, não o preço da venda.** Se a peça estava em promoção na semana
passada, a receita reconstruída sai errada. Duas saídas, e a escolha é do operador:
  (a) rotular no painel que a receita por produto é estimada a preço atual; ou
  (b) passar a gravar `preco_unitario` em `pedido_itens` no webhook de pedido (o payload da LI
      traz o valor do item) — vira o número certo daí pra frente, e o passado fica estimado.
**Recomendação: (b) + (a) para o período anterior à mudança.** A `receita` do `overview` NÃO
tem esse problema (sai de `pedidos.valor_total`, que é o valor real cobrado).

### Passo 3 — front (`app-loja.js`)
Mesmo padrão dos dois overlays que o 152 já deixou no arquivo (`sobreporEstoqueVivo`): tenta
o endpoint, e **em qualquer falha fica com o snapshot**, sem quebrar. O selo de frescor tem
que dizer que a venda é ao vivo — e cuidado com o fuso: emita ISO com `Z` explícito do PHP
(ver o GOTCHA no 152, custou um selo mentiroso).

### Passo 4 — o `loja.json` encolhe (opcional, só depois do 3 provado)
Com janelas e estoque vindo do host, o snapshot fica só com o que precisa de Claude/API.
**Não apague nada antes de o front estar 100% no ao vivo** — o snapshot é o fallback.

## Verificação

- **Paridade obrigatória**: para cada uma das 5 janelas, comparar `overview` do endpoint com
  o `loja.json` gerado pelo collector no mesmo dia. `pedidos` e `receita` têm que fechar
  (tolerância: só o que o webhook recebeu depois do último collect). **Divergência grande =
  o predicado de pago está diferente. STOP.**
- Mutação: troque `>=` por `>` no corte da janela → o teste de fronteira tem que falhar.
- `php -l`, `node --check`, navegador COM e SEM o endpoint (fallback pro snapshot).
- Janela sem venda nenhuma → `overview` zerado, não `null`, e o front não quebra.

## Done when

As 5 janelas da página Loja vêm do sqlite em tempo real, batem com o collector na verificação
de paridade, o fallback pro snapshot está provado, e a linha 153 do `plans/README.md` está
atualizada.

## EXECUTADO em 2026-07-27 — e o que a execução descobriu

No ar em produção (deploy cirúrgico, produção conferida byte-a-byte antes e depois).
`deploy/test-loja-vendas.sh` (15 checks) + `deploy/test-item-preco.php` (16 checks), 3 de 4
mutações pegas (a do `'-3 hours'` está documentada como limite no próprio teste).

### O Passo 2 saiu MELHOR que o planejado
O payload do webhook de pedido **traz `preco_venda`/`preco_subtotal`/`produto_id` por item** —
não era preciso escolher entre "estimado a preço de hoje" e "mudar o webhook": era só passar a
guardar. Feito. A receita por produto fica exata daqui pra frente; o passado sai marcado em
`receita_estimada.a_preco_de_hoje`.

### A migração é PREGUIÇOSA (e isso é intencional)
`_pedido_itens_tem_preco()` roda no caminho de ESCRITA, ou seja o `ALTER TABLE` só acontece
quando o próximo pedido chegar pelo webhook. Verificado em produção logo após o deploy: as
colunas ainda **não** existiam, porque nenhum pedido tinha chegado desde então. Não é erro —
`ALTER TABLE ADD COLUMN` no SQLite é O(1) (metadado), e forçar antes exigiria baixar/subir um
banco de 57 MB com corrida contra o webhook. **Não "conserte" isso com um round-trip de banco.**

### ⚠️ ACHADO NOVO: `pedidos.data_criacao` mistura FUSO
Linhas gravadas pelo **webhook** guardam `substr(payload.data_criacao, 0, 19)`, e a LI manda em
**UTC** (`...Z`) — então essas linhas são UTC. As linhas do **seed por XLSX** (`_mdy_to_iso`)
são hora **local**. Uma coluna, dois fusos. O `metas.php` assume local (usa `'-3 hours'`), o
que erra ~3 h nas linhas de webhook — só importa em fronteira de dia, mas é dívida real.
Este endpoint segue a MESMA convenção do `metas.php` de propósito (consistência entre as
páginas vale mais que estar isoladamente certo). **Consertar de verdade = normalizar a coluna,
o que muda número em Metas/Cupons/Loja de uma vez → decisão do operador.**

### ⚠️ ACHADO NOVO: webhook de PRODUTO não parece disparar por VENDA
O pedido 71530 entrou às 23:39 de 27/07 (webhook de pedido OK) e **nenhum** hook de produto
chegou depois. Ou seja: baixa de estoque por venda não notifica; o webhook de produto responde
a **edição de catálogo**. Consequência prática: `produtos.estoque_quantidade` fica fresco para
o que o colaborador edita, mas **não** acompanha o estoque consumido por venda. Se isso
importar, a saída é cruzar com `pedido_itens` (o dado existe) — não é re-puxar a API.
Observação de ~15 min; não é prova definitiva de que nunca dispara.

## Fora de escopo

- Refatorar `loja_analyze.py` para ler do banco (rejeitado acima — muito custo, pouco ganho).
- GA4/Meta Ads/Instagram: não têm webhook, seguem em pull pelo collector.
- O bloco `ai`: é o único que **deve** continuar vindo do Claude via `painel-atualiza`.
