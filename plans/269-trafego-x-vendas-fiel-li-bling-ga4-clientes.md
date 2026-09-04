# Plano 269 — Tráfego × Vendas fiel: vendas PAGAS da Loja Integrada + Bling, visitas do GA4 (sessões), clientes únicos — calculado no host, por janela

Pedido do operador (04/09/2026): "agora que temos o Bling, vamos elaborar mais e ter um número
mais certo vendo pelas vendas na loja integrada e no bling, visitas pelo GA4 e clientes pela LI
e bling … o mais fiel possível para sabermos o que está realmente convertendo".

## Diagnóstico (medido em 04/09/2026)

1. `collector/ga4_analyze.py::_cross_window` casa visitas (GA4 `screenPageViews` por `pagePath`)
   com vendas do `loja.json` (`loja_analyze.vendas_por_produto`), que conta TODO pedido não
   cancelado — inclusive "aguardando pagamento" e "pagamento devolvido" (94% do "aguardando" é
   dinheiro devolvido; `PEDIDO_PAGO_SQL` em `web/inc/clientes_db.php:33` é o critério que a
   página Loja e as Metas já usam). Só Loja Integrada: as vendas de balcão/outros canais que
   entram pelo Bling (`pedidos.origem='bling'`, número `B…`) ficam de fora.
2. "Visitas" = pageviews (uma pessoa que abre a página 3× conta 3). O GA4 tem `sessions` e
   `activeUsers` por `pagePath` — mais perto de "visitantes".
3. Não há coluna de clientes. O `clientes.sqlite` do host tem `pedidos.cliente_id` para LI e
   Bling (`clientes_db_upsert_bling_lote`).
4. O cruzamento é calculado na coleta diária (CI) — a janela "personalizada" não muda nada
   (a tela avisa). Vendas e clientes podem ser calculados NO HOST, ao vivo, por qualquer
   janela; só as visitas dependem do `ga4.json`. Ver a nota "Calcular no host é o que resolve"
   em `docs`/memória do plano 153.
5. Chave de junção: `pedido_itens.sku` é `BASE-tam` nos dois canais (LI `7DKASEKNT-m`, Bling
   `7DKASEKNT-G` — o tamanho pode vir em maiúscula); o `cross` do `ga4.json` traz `sku` = BASE
   do produto-pai e `page`. Junta por `UPPER(base)`.

## Recon

- `collector/ga4_api.py` — `_pages()` (:148-151: `_rows(["pagePath"], ["screenPageViews"], …)`),
  `_channels()`, `collect_all()`.
- `collector/ga4_analyze.py` — `_cross_window()` (:209-305), `_arvore_categorias()` (:151-208),
  constantes `PV_HI/PV_LO/PC_HI/PC_LO/MIN_SOLD_IMPULSIONAR/TOP_QUADRANT/MIN_VIEWS` (:31-37),
  `analyze()` (:307+). `collector/test_ga4_arvore.py` (o teste existente da árvore — veja como
  monta `ga4_raw`/`loja_raw` sintéticos).
- `web/data/ga4.json` (formato real): `windows.{7d,14d,30d,60d,90d}.{cross[], muito_visto_pouco_vendido[],
  boa_conversao_pouca_visibilidade[], match{}, categorias[], categorias_arvore[], soma_supera_total{},
  channels[]}`; linha do `cross`: `{produto_id, nome, sku, ativo, page, views, sold, receita,
  conv_rate, estoque, cats[], cats_fonte, cat_ids[], pv, pc, score_revisar, score_impulsionar,
  quadrante}`; nó da árvore: `{id, nome, pai, produtos, views, sold, receita, estoque, direto,
  conv_rate, top_conversao{…}|null}`.
- `web/api/data.php` — portão do `f=ga4` (`role_can('trafego')` + `gestao_sub_can('ga4')`),
  leitura do JSON do `DATA_DIR`, `X-Snapshot-Mtime`.
- `web/inc/clientes_db.php` — `clientes_db()`, `PEDIDO_PAGO_SQL`, `pedido_nao_interno_sql()`
  (:64: os DONOS ficam fora das vendas — use aqui também), o gotcha do `data_criacao` com
  separador 'T' e fuso misto (comentários no arquivo; `web/api/loja_vendas.php` tem o predicado
  de janela por data — reaproveite a mesma forma de recortar por dia).
- `web/app-gestao.js` — `renderTrafego()` (:1578), `sugestoesTrafego()` (:1592), `trafItem()`
  (:1560), `drawTrafego()` (:1632-1830: árvore, listas curadas, tabela `gtraf-tab` com
  `sortableTh`, pager, "O que fazer"), `GA4_WIN/GA4_DE/GA4_ATE/GA4_CAT/GA4_SORT`,
  `periodoControl()`/`periodoBind()` em `app-shared.js`.
- `web/trafego.php` — subtitle do header (:35).
- `deploy/test-correlacao.sh` ou `deploy/test-loja-vendas.sh` — molde de teste HTTP com
  `clientes.sqlite` sintético (tabelas `clientes/pedidos/pedido_itens` — `pedido_itens` precisa
  nascer com `preco_venda/preco_subtotal/produto_id`).
- `.github/workflows/testes.yml` — contador FIXO de testes Python (`-ne 21`) e o passo "Testes shell".

## Escopo de arquivos

### 1. Collector — visitas melhores (`collector/ga4_api.py`, `collector/ga4_analyze.py`)

- `_pages()`: métricas `["screenPageViews", "sessions", "activeUsers"]`; cada linha vira
  `{page_path, views, sessoes, usuarios}`. `--probe` imprime as três.
- `_cross_window()`: `views_by_page` passa a somar as três (dict por página); cada linha do
  `cross` ganha `sessoes` e `usuarios` (0 quando o RAW antigo não tem). O resto do cálculo do
  collector NÃO muda (continua sendo o fallback e o que a IA lê).
- Teste: `collector/test_ga4_sessoes.py` (NOVO, no padrão dos vizinhos: `uv run`, imprime, sai
  ≠ 0 em falha): um `ga4_raw` com 2 páginas (uma com sessoes/usuarios, outra só views) → o
  `cross` traz `sessoes`/`usuarios` certos e 0 na antiga. Suba o contador em `testes.yml`
  de 21 para 22 (com a linha de comentário explicando, como as anteriores).

### 2. `web/inc/trafego.php` (NOVO, ≤ 260 linhas) — o cruzamento no host

```php
function trafego_janela(array $ga4Win, string $de, string $ate): array
```
Entrada: a janela do `ga4.json` (`windows[w]`) e o intervalo (datas `Y-m-d`, inclusivas).
1. **Vendas e clientes** (uma query no `clientes.sqlite`; devolve `[]` se `clientes_db()` for
   null):
   ```sql
   SELECT UPPER(CASE WHEN instr(i.sku,'-')>0 THEN substr(i.sku,1,instr(i.sku,'-')-1) ELSE i.sku END) AS base,
          SUM(CASE WHEN o.origem<>'bling' THEN i.quantidade ELSE 0 END) AS site,
          SUM(CASE WHEN o.origem='bling'  THEN i.quantidade ELSE 0 END) AS balcao,
          SUM(COALESCE(i.preco_subtotal, i.preco_venda*i.quantidade, 0)) AS receita,
          COUNT(DISTINCT o.cliente_id) AS clientes, COUNT(DISTINCT o.numero) AS pedidos
   FROM pedidos o JOIN pedido_itens i ON i.pedido_numero=o.numero
   WHERE <PEDIDO_PAGO_SQL com alias o> AND <pedido_nao_interno_sql('o')>
     AND substr(o.data_criacao,1,10) BETWEEN :de AND :ate AND i.sku IS NOT NULL AND i.sku<>''
   GROUP BY base
   ```
   (`PEDIDO_PAGO_SQL` não tem alias — aplique-o com `str_replace` de `cancelado`/`situacao` por
   `o.cancelado`/`o.situacao`, ou envolva o SELECT numa subquery; escolha a forma mais simples e
   registre.) Se `pedido_itens` não tiver `preco_subtotal` (banco antigo), caia em
   `preco_venda*quantidade` e depois em 0.
2. **Merge**: para cada linha do `cross` (chave `UPPER(sku)`): `sold` = `site` (vendas do site,
   pagas — é a conversão do tráfego), `balcao`, `vendas` = site+balcão, `clientes`, `pedidos`,
   `receita` (a do banco); `visitas` = `sessoes` se > 0 senão `views`; `conv_rate` =
   `round(sold / visitas * 100, 2)`. Linhas sem venda no período ficam com zeros.
3. **Quadrantes**: porte de `_cross_window` passos 4 (rank-percentil com `bisect_left` → em PHP,
   `array` ordenado + busca binária; mesmas constantes, `denom = max(n-1,1)`) e as duas listas
   curadas (`TOP_QUADRANT = 20`, ordenadas pelos scores). `MIN_VIEWS` já foi aplicado pelo
   collector — não reaplique.
4. **Árvore**: porte de `_arvore_categorias()` reagregando `produtos/views/sold/receita/estoque/
   direto/conv_rate/top_conversao` por nó a partir das linhas recalculadas; `nome` e `pai` de cada
   nó vêm da `categorias_arvore` da própria janela do JSON (mapa `id → {nome, pai}`); `views`
   do nó = soma de `visitas`. `categorias` (lista plana) e `soma_supera_total` idem.
5. **match**: `produtos_casados`, `vendas_itens_banco` (linhas do GROUP BY), `vendas_casadas`
   (bases que acharam linha no cross), `vendas_casadas_pct`, `clientes_total` (distinct no período,
   query separada barata), mais `fonte: {visitas:'GA4 sessões (views quando não há)', vendas:
   'pedidos pagos: site (Loja Integrada) + balcão/outros (Bling)', clientes:'compradores únicos'}`.
Devolve `['cross'=>…, 'muito_visto_pouco_vendido'=>…, 'boa_conversao_pouca_visibilidade'=>…,
'categorias'=>…, 'categorias_arvore'=>…, 'soma_supera_total'=>…, 'match'=>…, 'channels'=>$ga4Win['channels']]`.

### 3. `web/api/trafego.php` (NOVO, ≤ 90 linhas)

`GET ?janela=7d|14d|30d|60d|90d|custom[&de=Y-m-d&ate=Y-m-d]`. Portão IGUAL ao de `data.php`
para `ga4` (401/403). `session_write_close()`. Lê `DATA_DIR/ga4.json` (mesma resolução de
diretório de `data.php`; 404 se faltar). Datas: janela `Nd` → `ate` = hoje (fuso
`America/Sao_Paulo`), `de` = hoje − (N−1); `custom` exige `de`/`ate` válidos (`de <= ate`,
máximo 366 dias; senão 400). Visitas: `windows[janela]`; para `custom`, a menor janela fixa
cujo tamanho ≥ o intervalo pedido (senão `90d`) — informe em `visitas_janela`. Resposta:
`{ok:true, janela, de, ate, visitas_janela, gerado_em: filemtime ISO com 'Z', status: ga4.status}
+ trafego_janela(...)`. `Cache-Control: no-store`. Erro do SQLite → `{ok:false, motivo}` 500.

### 4. `web/app-gestao.js`

- `renderTrafego()`: busca `api/trafego.php?janela=…` (+ `de/ate` no custom) a cada troca de
  janela, com cache em `GA4_CACHE[chave]`; `GA4` passa a ser a resposta corrente (`w = GA4`).
  Em erro HTTP, mostra o card de erro como hoje (`awaitingCard`/mensagem) — sem fallback para
  `data.php` (o endpoint novo já é o dono dos números).
- `drawTrafego()`: `w = GA4` (não mais `wins[...]`); a tabela ganha as colunas **Visitas**
  (`visitas`; `title` = "views: N · usuários: N"), **Vendas site** (`sold`), **Balcão** (`balcao`),
  **Clientes** (`clientes`), **Conv%**, **Estoque**; `GA4_SORT` aceita as chaves novas
  (`sortRows` accessors). `trafItem()` passa a mostrar `visitas` e, quando `balcao > 0`,
  "· N no balcão". O texto do topo diz de onde vem cada número (`w.match.fonte`) e a data do
  `ga4.json` (`gerado_em`, com `frescorBadge`). O `periodoControl` do custom perde a `dicaCustom`
  antiga: agora vendas/clientes seguem o intervalo; só as visitas usam `visitas_janela` — diga isso.
- `sugestoesTrafego()`: "Repor" e "Promoção" passam a olhar `vendas` (site+balcão) para não
  sugerir promoção de algo que vende no balcão; os quadrantes continuam por `sold` (site).
- Nada muda nas outras abas do arquivo.

### 5. `web/trafego.php`

Subtitle: `'Visitas do site (GA4) × vendas pagas (Loja Integrada + Bling) × clientes, por produto e categoria'`.

### 6. `deploy/test-trafego-vendas.sh` (NOVO)

Bancada `php -S` (config sintética como em `test-shell-paginas.sh:47-64`, `DATA_DIR` com um
`ga4.json` sintético de 3 produtos: `AAA` page `/a` views 300 sessoes 200, `BBB` page `/b` views
100 sessoes 0, `CCC` page `/c` views 50 sessoes 40; `categorias_arvore` com 2 nós) +
`clientes.sqlite` com: pedido LI pago com `AAA-m`×2 (cliente 1), LI pago `AAA-g`×1 (cliente 2),
LI "Aguardando pagamento" `AAA-m`×5 (cliente 3), LI cancelado `BBB-p`, Bling (`origem='bling'`,
numero `B1`) pago `AAA-G`×3 (cliente 4), Bling pago `CCC-M`×1 (cliente 1), um pedido de dono
(`CLIENTES_INTERNOS_NOMES`) pago `CCC-M`×9, e um pedido pago FORA da janela `AAA-m`×7.
Checagens (sessão admin; use `python3 -c` para ler o JSON):
- `?janela=30d` → 200; `AAA`: `sold=3`, `balcao=3`, `vendas=6`, `clientes=3` (1,2,4 — o não
  pago e o dono não contam), `visitas=200`, `conv_rate=1.5`; `BBB`: zeros, `visitas=100`;
  `CCC`: `sold=0`, `balcao=1`, `clientes=1`, `visitas=40`;
- `match.vendas_casadas_pct` = 100 e `match.fonte.vendas` contém "Bling";
- `?janela=custom&de=…&ate=…` cobrindo só o pedido fora da janela → `AAA.sold=7`, `visitas_janela`
  informado; `de>ate` → 400;
- `categorias_arvore[0].sold` = soma das linhas do nó;
- sessão `vendedor` → 403; sem sessão → 401;
- a coluna `Clientes` existe no front: `grep -c "'clientes'" web/app-gestao.js` ≥ 1 (ancore no
  código, não em comentário).
Acrescente ao passo "Testes shell" de `testes.yml`.

## Testes

1. `php -l` nos PHP; `node --check web/app-gestao.js`; `cd collector && uv run test_ga4_sessoes.py
   && uv run test_ga4_arvore.py && uv run test_vendas_por_sku.py`.
2. `bash deploy/test-trafego-vendas.sh` — verde.
3. **Mutação 1**: em `trafego_janela()` troque `PEDIDO_PAGO_SQL` por `cancelado = 0` → a
   checagem `AAA.sold=3` FALHA (vira 8). Cole e desfaça.
4. **Mutação 2**: some o `pedido_nao_interno_sql` → `CCC.balcao`/`clientes` FALHAM. Cole e desfaça.
5. Regressão: `bash deploy/test-correlacao.sh`, `bash deploy/test-loja-vendas.sh`,
   `bash deploy/test-data-recorte.sh`, `php deploy/test-papeis-trafego.php`.
6. **Navegador (eu faço; o Codex NÃO roda Chrome):** a aba com dado real, ordenação, custom.

## Critérios de aceite

- Por produto: visitas (sessões GA4), vendas do site pagas, vendas de balcão (Bling), clientes
  únicos, conversão = site ÷ visitas — calculados no host, na janela pedida (custom inclusive).
- Devolvido/aguardando pagamento/cancelado/donos NUNCA contam.
- A tela diz de onde vem cada número e a idade das visitas.

## O que o executor deve relatar

1. Saída dos testes (as duas mutações falhando e depois passando).
2. `wc -l` dos arquivos tocados/criados (novos ≤ 500).
3. Divergências do plano com o código (nomes/linhas/assinaturas) e decisões próprias.
4. O que ficou para verificação em navegador.
