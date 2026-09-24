# Plano 300 — Produtos: preço por variação na ficha e no resumo

Pedido do Loponte (24/09/2026). Fila: DEPOIS do 298 (no ar) e do 299 (miniaturas, em andamento).

## Pedido
- Na tabela expandida de cada produto (TAMANHO · FÍSICO · VIRTUAL · ativo), uma coluna **PREÇO** por variação.
- No card fechado ("F8NR86J5P · 5 variações · R$ 178,00"), o preço continua visível — e tem de refletir
  quando os tamanhos têm preços DIFERENTES (hoje mostra um valor só).

## Decisões de desenho (propostas; confirmar com o Loponte se discordar)
- **Qual preço:** o do SITE (LI `produto_preco.cheio` da variação; promocional riscado ao lado quando houver) — é o
  que o cliente paga. Como o painel agora grava site + loja + balcão juntos (298), eles tendem a bater; mas o
  relatório de SKUs achou 623 divergências históricas → quando o **balcão do Bling** for diferente do site, a
  célula mostra um alerta discreto ("balcão R$ X") para ninguém ser pego de surpresa no caixa.
- **Resumo fechado:** um valor quando todos os tamanhos batem ("R$ 178,00"); faixa quando diferem
  ("R$ 148,00 – R$ 178,00"); promocional destacado se algum tamanho estiver em promoção.

## Divisão
- **Programador:** trazer, por variação, preço do site (LI) + preço de balcão (Bling) sem 1 chamada por item — em
  lote e com cache (o endpoint de estoque da ficha já resolve os ids das variações; aproveitar a mesma rota ou
  uma irmã). Respeitar throttle do Bling e o limite de 100 códigos. Teste + mutação, registrado no testes.yml.
- **FrontEnd Designer:** coluna PREÇO na tabela expandida (360/390/768/1280, claro/escuro), faixa no resumo,
  alerta de balcão divergente, promocional. Teste de layout registrado.
- **Planejador:** validação com dado real (produto com tamanhos de preços iguais, um com preços diferentes, e um
  com balcão divergente do relatório de SKUs).

## Revisão do Planejador (24/09) — frescor do preço
O catálogo local da LI (clientes.sqlite.produtos) vive do seed DIÁRIO (a LI nunca entregou webhook de produto —
memória webhook-produto-no-ar-e-gotchas) e o espelho do Bling só muda no sync. Logo:
- **Ficha aberta:** site e balcão AO VIVO (LI produto_preco da variação pelo loja_proxy; Bling 1 GET agregado por
  codigos); o alerta "balcão diverge" só com dado ao vivo.
- **Resumo/lista:** espelhos locais, SEM alerta de divergência, com frescor visível.
- **Depois de editar preço pelo painel:** atualizar os espelhos locais da variação (produtos.preco_* e
  bling_produtos.preco) para a lista não voltar ao valor antigo.
- Decisão aprovada: o balcão é comparado com o preço CHEIO do site; o promocional aparece à parte.

## Acréscimo (Planejador, 24/09) — texto desatualizado na página Produtos
O topo da página ainda diz "somente leitura" e "Para alterar produto, use o painel do Bling", mas desde o 296-298 admin/gestor
editam pelo próprio painel (EDICAO_PRODUTO=on). FrontEnd: texto condicionado a window.__EDICAO_PRODUTO (quem edita vê
"clique no produto e em Editar produto"; quem não edita continua vendo "somente leitura").
