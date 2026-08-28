# 249 — Os donos ficam na lista geral de clientes e saem só das Vendas OFF

## Pedido do operador (28/08/2026, depois do merge do 247)

> os donos só tire das vendas off, mas deixe no clientes geral

Reverte metade do 247: Antonio e Cibele **voltam** à listagem principal de Clientes &
Vendas (compraram; são pessoas com pedido válido) e os **pedidos** deles deixam de
contar no recorte **Vendas OFF** — a loja física é o canal dos vendedores, e peça de
evento lançada no Bling pelos donos não é venda de vendedor. Continuam fora de
Sugestões de WhatsApp e Leads (ninguém vai chamá-los). A receita GERAL e as Metas
continuam contando esses pedidos.

## O que muda

- `web/inc/clientes_db.php` — `pedido_nao_interno_sql($alias)` ao lado de
  `clientes_nao_internos_sql()`, mesma constante `CLIENTES_INTERNOS_NOMES`.
- `web/api/clientes.php` — `$canalSql` (canal=off) ganha `AND pedido_nao_interno_sql('p')`;
  a linha `clientes_nao_internos_sql('c')` sai do `$whereExtra` da listagem principal.
  Sugestões/Leads não mudam.
- `web/api/loja_vendas.php` — `off_pedidos`/`off_receita` excluem pedidos de interno;
  `pedidos`/`receita` (total) não. Por isso site + off pode ficar abaixo do total pelo
  valor deles; é decisão, não furo.
- Testes: `test-clientes-compradores.sh` (internos voltam à principal; `canal=off`
  vazio e receita 0) e `test-loja-vendas.sh` (pedido 11 do dono: entra no total,
  fora de `off_*`).

## Critérios de aceite

1. `php -l` nos 3 PHP; suíte de clientes + `test-loja-vendas.sh` verdes.
2. Mutação: tirar `AND $NAO_INTERNO` de `off_receita` → `test-loja-vendas.sh` falha
   (off_receita 1200); desfazer.
3. Em produção, Clientes & Vendas "Todos" volta a listar Cibele e Antonio; com
   "Vendas OFF" ligado os dois somem e a receita OFF cai ~R$ 120 mil.
