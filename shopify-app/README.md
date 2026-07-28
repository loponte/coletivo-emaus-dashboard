# Shopify — PARADO (28/07/2026)

**Nada aqui alimenta o painel nem o bot.** Se você abriu este diretório procurando por que o
Dashboard ou o WhatsApp quebrou, não é aqui — pode fechar.

## O que é

Migração Loja Integrada → Shopify (planos 131-135, 148-150). O site Shopify **não está no ar**;
por decisão do operador em 28/07 a migração está pausada, sem previsão. O código fica versionado
justamente pra quando voltar ser só *retomar*, não *reconstruir* — ver o commit `482365e`.

Este diretório é só o scaffold do Shopify CLI: `shopify.app.toml` com `client_id` e os escopos
da migração. Sem código. O `.shopify/` é cache do CLI e é gitignored.

## A família inteira (é toda ela que está parada)

| arquivo | plano | o que faz |
|---|---|---|
| `collector/extrai_li_para_shopify.py` | — | baixa o catálogo da LI (SOMENTE LEITURA) → `collector/data/li_para_shopify.json` |
| `collector/carrega_shopify.py` | 132 | sobe produtos/variantes/estoque |
| `collector/cria_colecoes_shopify.py` | 133 | coleções + menu |
| `collector/shopify_api.py` | — | cliente GraphQL |
| `collector/test_shopify.py`, `test_colecoes.py` | — | testes |
| `collector/*Shopify*.csv` | — | templates/export de carga |

Medido em 28/07: esses arquivos **só importam uns aos outros**. `collect.py` — o pipeline que
`run_daily.sh` e `coleta_manual.sh` rodam — não toca em nenhum. Nada em `web/`, `deploy/` ou
`automation/` cita Shopify. O bot (repo `loponte/emaus-whatsapp-bot`) também não: ele monta o
índice de produtos ativos do **sitemap da LI**, e na migração troca só a URL da fonte
(`/sitemap/product-N.xml` → `sitemap_products_N.xml`, plano 141) — o desenho não muda.

## Pra retomar

Achado caro que mora no cabeçalho do `extrai_li_para_shopify.py`, não repita o erro: a paginação
por offset da LI **não tem ordem estável** (15.292 objetos baixados de `/produto_preco/`, só
10.854 únicos, ~4.400 produtos nunca aparecem — sem erro nenhum). Por isso o script faz GET por
id, ~1.400 requisições, lento de propósito.

Credenciais em `collector/.env`: `SHOPIFY_STORE`, `SHOPIFY_TOKEN`, `SHOPIFY_CLIENT_ID`.
Pendências abertas: planos 148-150 (páginas institucionais — a API v1 da LI não expõe páginas,
devolve 404, então a migração delas é manual).
