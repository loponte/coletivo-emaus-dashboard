# Faturamento de agosto/2025 — Coletivo Emaús

> Mês fechado (01 a 31/08/2025). Gerado em 03/08/2026.

**Fonte:** `collector/data/clientes.sqlite`, tabela `pedidos`.
**Critério de pedido pago:** `PEDIDO_PAGO_SQL` (exclui cancelado e situações com "aguardando/estorno de pagamento") — fonte única em `web/inc/clientes_db.php`.

## Resumo

| Métrica | Valor |
|---|---|
| Pedidos pagos | 509 |
| Faturamento | **R$ 97.739,65** |
| Ticket médio | R$ 192,02 |
| Pedidos cancelados | 95 (R$ 64.763,58) |
| Pagamento devolvido (excluído do faturamento) | 10 (R$ 2.042,05) |

## Por forma de pagamento

| Forma | Pedidos | Receita |
|---|---|---|
| Paypal External | 236 | R$ 53.199,79 |
| Pix | 271 | R$ 44.539,86 |
| Pagamento Externo | 2 | R$ 0,00 |

## Por semana

| Semana (início) | Pedidos | Receita |
|---|---|---|
| 01/08 | 48 | R$ 8.637,09 |
| 04/08 | 143 | R$ 26.041,73 |
| 11/08 | 95 | R$ 19.190,65 |
| 18/08 | 119 | R$ 22.891,21 |
| 25/08 | 104 | R$ 20.978,97 |

## Mais vendidos (por quantidade)

| Produto | Unidades |
|---|---|
| CAMISETA OVERSIZED ESSENCE | 111 |
| CAMISETA HADEREK - PÊSSEGO | 53 |
| CAMISETA OVERSIZED TETELESTAI | 38 |
| CAMISETA HADEREK - BEGE | 30 |
| CAMISETA OVERSIZED ENCONTRADO | 27 |
| CAMISETA OVERSIZED METANOIA | 25 |
| MOLETOM METANOIA | 16 |
| CAMISETA OVERSIZED JESUS VENCEU | 16 |
| CAMISETA ENCONTRADO | 16 |
| CAMISETA OVERSIZED FOUND BY JESUS | 13 |

## Observações / limitações dos dados

- Preço por item (`preco_venda`/`preco_subtotal`) não está preenchido para nenhum dos 1.132 itens de agosto/2025 — por isso o ranking acima é por **quantidade**, não por receita por produto. A receita confiável é a de nível de pedido (`valor_total`).
- 95 pedidos cancelados (R$ 64.763,58) e 10 com pagamento devolvido (R$ 2.042,05) ficam fora do faturamento, conforme o critério padrão do painel.
- "Paypal External" é o rótulo salvo pela LI para esse meio de pagamento — provavelmente cartão via gateway, não literalmente PayPal.
