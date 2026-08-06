# Faturamento de agosto/2026 — Coletivo Emaús

> Gerado em 03/08/2026. Mês em andamento — apenas 2 dias completos de dados (01 e 02/08).

**Fonte:** `collector/data/clientes.sqlite`, tabela `pedidos`.
**Critério de pedido pago:** `PEDIDO_PAGO_SQL` (exclui cancelado e situações com "aguardando/estorno de pagamento") — fonte única em `web/inc/clientes_db.php`.

## Resumo

| Métrica | Valor |
|---|---|
| Pedidos pagos | 9 |
| Faturamento | **R$ 2.201,93** |
| Ticket médio | R$ 244,66 |
| Pedidos cancelados | 1 (R$ 99,14) |

## Pedidos pagos

| # | Data/hora | Pagamento | Valor | Cupom |
|---|---|---|---|---|
| 71560 | 01/08 01:02 | Mercado Pago | R$ 198,94 | — |
| 71561 | 01/08 11:43 | Mercado Pago | R$ 172,06 | 260891907754308* |
| 71562 | 01/08 12:27 | Pix | R$ 302,40 | INSTA10 |
| 71563 | 01/08 13:08 | Mercado Pago | R$ 376,00 | — |
| 71564 | 01/08 23:38 | Pix | R$ 182,64 | — |
| 71565 | 02/08 12:06 | Pix | R$ 351,87 | BEMVINDO15 |
| 71566 | 02/08 16:02 | Pix | R$ 361,67 | — |
| 71567 | 02/08 20:16 | Pix | R$ 130,21 | — |
| 71569 | 02/08 21:19 | Pix | R$ 126,14 | — |

\* código longo — parece um ID de rastreamento capturado no campo de cupom, não um cupom de marketing de fato.

## Observações

- Pix domina o período: 6 de 9 pedidos pagos.
- Nenhum pedido registrado ainda para 03/08 na base local — dia em curso e/ou coleta ainda não puxou os pedidos mais recentes da LI.
- Pedido 71568 (R$ 99,14) foi cancelado e não entra no faturamento.
