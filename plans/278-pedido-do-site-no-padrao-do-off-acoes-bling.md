# Plano 278 — Pedido do site no MESMO padrão do OFF: ficha igual + ações do Bling (editar, NF, situação) também no pedido do site

Pedido do operador (10/09/2026): em Clientes & Vendas, "ser um padrão para venda OFF ou não, ter
o mesmo sistema, só muda as pessoas incluídas, com todas as infos igual às vendas de site, porém
dando para editar o pedido também, como no venda OFF".

## Fato que limita o desenho (spec `li-openapi.json`, conferida em 10/09/2026)

A Loja Integrada **não tem API para editar o conteúdo de um pedido**: `PUT /v1/pedido/{id}` altera
SÓ `id_externo`; o resto é `PUT /v1/situacao/pedido/{id}` (situação) e `PUT /v1/pedido_envio/{id}`
(rastreio) — os dois já existem no painel (plano 275). Mas **todo pedido do site é empurrado pela
LI para o Bling** (`numeroLoja` = número da LI; é lá que sai a NF e baixa o estoque). Logo,
"editar o pedido do site" = editar a **cópia dele no Bling**, achada por
`GET /pedidos/vendas?numerosLojas[]=<número>` (parâmetro real da spec do Bling). O painel diz
isso na tela: a edição muda o Bling (nota, estoque, vendedor, desconto), **não** o pedido na LI.

## Recon (caminhos reais; leia antes de editar)

- `web/inc/pedido_detalhe.php` (216 linhas) — `pedido_li_bruto()` :62-70 (cache 60 s
  `ped_li:{n}` via `bling_cache_lembrar`, envelope porque array vazio não é gravado);
  `pedido_detalhe_invalidar()` :74-76; `pedido_detalhe_site()` :78-135 (shape da ficha: `canal`,
  `numero`, `situacao`, `datas`, `cliente`, `entrega`, `envio`, `pagamento`, `itens`, `valores`,
  `cupom`, `observacoes`, `nota => null`, `vendedor => null`, `loja => null`, `historico`, `utm`,
  `id_externo`); `pedido_detalhe_bling()` :143-202 (usa `bling_pedido_detalhe()` com cache
  `ped_bling:{id}`; `nota` em :196; `vendedor_id`, `loja`, `numero_loja` :196-199);
  `_pedido_sem_dinheiro()` zera R$ para papel sem receita.
- `web/api/clientes.php` — `?detalhe_pedido=` :94-116 roteia por `origem === 'bling'` :103-109.
- `web/api/pedido_acoes.php` (202 linhas) — portões :1-40; `editar_cliente` :41-59 (só id >
  900000000 — **fica como está**); `li_situacao`/`li_rastreio` :63-108 (recusam `origem === 'bling'`
  em :68 — ficam); `$MAPA` :111; **resolução do `bling_id`** :114-128 (só olha `origem = 'bling'`
  e `GET pedidos/vendas?numero=`); `situacao` :130-134; `editar` :135-184; **pós-ação :185-201:
  re-lê o detalhe e chama `clientes_db_upsert_bling_lote()`** — isso NÃO pode acontecer para
  pedido do site (criaria uma linha `B<n>` duplicada no espelho; o site é dono da linha `<n>`).
- `web/inc/bling_client.php` — `bling_get()` :131 (params viram query; para `numerosLojas[]`
  passe a chave literal `'numerosLojas[]' => $n` e confira que `http_build_query` gera
  `numerosLojas%5B0%5D=`… — se gerar índice, monte a query na mão com `numerosLojas[]=`);
  `bling_pedido_por_numero()` :379 (molde); `bling_pedido_detalhe()` :370; `bling_pedido_atualizar()`
  :282-309; `bling_cache_lembrar()` :314.
- `web/inc/clientes_db.php` — `pedidos.bling_id` existe para todo pedido (NULL nas linhas do
  site hoje); autocura :1096+ filtra `origem = 'bling'` (gravar `bling_id` numa linha do site não a
  arrasta para lá — confira e diga no relato).
- `web/app-gestao.js` (2827 linhas) — `itensDoPedidoHtml()` :1425-1444 (chama
  `window.pedidoDetalheHtml` :1438, `window.carregarDetalhe` :1439 e concatena `acoesBlingHtml(p)`
  :1442); `acoesBlingHtml(p)` :1454-1471 (guard `p.origem !== 'bling'` :1455; `BLING_SITUACOES`
  :1456-1462; markup :1464-1470 com `window.pedidoEditarBtnHtml(p)` :1469); listener delegado
  `[data-ped-acao]` :1482-1541 (`rotuloServico` :1505; o POST manda `numero: p.numero`);
  linha do pedido :1363-1372 (tag `OFF` :1369).
- `web/app-pedido-detalhe.js` (296 linhas) — `pedOrigemHtml()` :107-113; `pedBarraLiHtml()`
  :124-139 (guard `d.canal !== 'site'`); `pedFichaHtml()` :141-147; `pedidoEditarBtnHtml(p)`
  :176-183 (guard `p.origem !== 'bling'` :177; `disabled` sem ficha ou com nota :180-181);
  `abrirEdicaoPedido()` :185-237; `salvarEdicaoPedido()` :254-280 (POST `editar` com `numero`);
  `carregarDetalhe()` (procure — é quem grava `__PED_DET[numero]` e redesenha a ficha); exports :292-296.
- Testes: `deploy/test-pedido-acoes.sh` (275 linhas; Bling falso :110, LI falsa :140, painel :141;
  fixtures :53-68 — só pedidos `B…`; sessões :71-74); `deploy/test-pedido-detalhe-dom.mjs` (122
  linhas; `detalheSite()` :35+, Bling :99-107; prova que `pedidoEditarBtnHtml` sai vazio para
  `origem:'seed'` :98-120 — **esse check muda**).

## Escopo de arquivos

`web/inc/pedido_detalhe.php`, `web/inc/bling_client.php`, `web/api/pedido_acoes.php`,
`web/app-gestao.js`, `web/app-pedido-detalhe.js`, `deploy/test-pedido-acoes.sh`,
`deploy/test-pedido-detalhe-dom.mjs`. Nada mais. (`app-gestao.js` já tem 2827 linhas — só
edite o que o plano manda; não cresça mais de ~40 linhas.)

## Passos

1. **`bling_pedido_por_numero_loja(string $numeroLoja): ?array`** em `bling_client.php`, ao lado
   de `bling_pedido_por_numero()`: `GET pedidos/vendas` com `numerosLojas[]=<n>`; devolve o 1º
   item da lista (id, numero, situacao…) ou null. Cache 60 s em `bling_cache_lembrar("ped_li_bling:$n", 60, …)`
   (envelope `['pedido'=>…]` — array vazio não é gravado).
2. **Ficha do site ganha a cópia do Bling** — em `pedido_detalhe_site()`: `$copia =
   bling_pedido_por_numero_loja($numero)`; se achou, `$det = bling_pedido_detalhe($copia['id'])`
   (cache `ped_bling:{id}` — reaproveite o mesmo cache do ramo OFF) e a ficha ganha
   `'bling' => ['id' => (int), 'numero' => 'B'.$numero_bling, 'situacao' => nome via
   `_bling_situacao_nome()` (já usada no ramo OFF — veja como :178 resolve), 'nota' => (mesmo shape
   de :196), 'vendedor_id' => …]`; `nota` de topo passa a ser a nota da cópia (é a NF do pedido).
   Sem cópia (a LI ainda não empurrou, ou Bling fora) → `'bling' => null`. Se o Bling cair, a ficha
   do site continua saindo (nunca derrube a LI por causa do Bling). `_pedido_sem_dinheiro()` não
   precisa mudar (nada de R$ em `bling`).
3. **Resolução do `bling_id` em `pedido_acoes.php`** (:114-128): aceite número do site
   (`/^\d{1,12}$/`, sem `B`) — ordem: (a) `SELECT bling_id, origem FROM pedidos WHERE numero=?`
   (qualquer origem); (b) se `origem = 'bling'` e sem id → `GET ?numero=` como hoje; (c) se origem
   do site e sem id → `bling_pedido_por_numero_loja($numero)`; achou → `UPDATE pedidos SET
   bling_id=? WHERE numero=?` (COALESCE: só grava se NULL); (d) não achou → 404 "Este pedido ainda
   não chegou ao Bling.". Guarde `$origemSite = ($origem !== 'bling')`.
   **Pós-ação** (:185-201): se `$origemSite`, NÃO chame `clientes_db_upsert_bling_lote()`; só
   `pedido_detalhe_invalidar("ped_bling:$blingId")`, `pedido_detalhe_invalidar("ped_li:$numero")` e
   `pedido_detalhe_invalidar("ped_li_bling:$numero")`; resposta com `espelho_atualizado => false`
   e `bling_id`. `editar` para pedido do site: mesmo `bling_pedido_atualizar()` (nota emitida = 400,
   como hoje).
4. **Front**
   - `acoesBlingHtml(p)` (app-gestao.js): remova o guard de origem; renderize a barra para todo
     pedido quando `PODE_ACOES_BLING`. Para `p.origem !== 'bling'` os botões nascem `disabled` com
     `title="Aguardando a cópia deste pedido no Bling…"` e o wrapper ganha `data-ped-bling-espera="1"`.
     Rótulo do `<span>`: `Bling` (OFF) / `Bling · cópia do pedido do site` (site).
   - `app-pedido-detalhe.js`: em `carregarDetalhe()`, depois de gravar `__PED_DET[numero]`, se
     `d.canal === 'site'`: achou `d.bling?.id` → habilita os botões da barra Bling daquele pedido
     (`[data-ped-acoes] [data-ped-acao]` dentro do `[data-ped-detalhe="<numero>"]` — o mesmo
     wrapper); não achou → substitui a barra por uma linha
     `<span class="text-[11px] text-slate-500">Este pedido ainda não chegou ao Bling.</span>`.
     `pedidoEditarBtnHtml(p)`: para site, habilita quando `d.bling?.id` e sem `d.bling.nota`
     (nota → `disabled` "Pedido com nota fiscal emitida: edite no Bling.", como o OFF).
     `abrirEdicaoPedido()`: no topo do modal, para `d.canal === 'site'`, uma linha
     `Edita a cópia deste pedido no Bling (nota fiscal, estoque, vendedor). O pedido no site
     (Loja Integrada) não muda.` Os valores iniciais do formulário vêm de `d` (a ficha do site já
     tem itens/valores/observações no mesmo shape); `vendedor_id` vem de `d.bling.vendedor_id`.
   - Ficha: `pedOrigemHtml()` ganha, para site com `d.bling`, `pedPar('No Bling', 'B<numero> ·
     <situação>')` e a seção `Nota fiscal` já mostra `d.nota`. Ordem das barras no rodapé:
     `Loja Integrada` (situação/rastreio) e depois `Bling`.
5. **Testes**
   - `test-pedido-acoes.sh`: fixture nova — pedido do site `65105` (`origem 'li'`, `bling_id
     NULL`, cliente com id < 900000000). Bling falso: `GET /pedidos/vendas?numerosLojas…` → `{data:[{id:26999000001, numero:65105, situacao:{id:9}}]}`;
     `GET /pedidos/vendas/26999000001` → detalhe com `numeroLoja:'65105'`, itens e sem nota.
     Checks (≥ 10): `?detalhe_pedido=65105` traz `bling.id = 26999000001` e `bling.numero = 'B65105'`;
     `POST situacao numero=65105` → 200 e `pedidos.bling_id` da linha `65105` = 26999000001;
     `COUNT(*) FROM pedidos` NÃO mudou (nenhuma linha `B65105`); `POST editar numero=65105
     {desconto}` → 200 e o PUT do Bling falso recebeu `numeroLoja` preservado; `nfe` → 200;
     `li_situacao numero=65105` continua 200; pedido do site que o Bling falso não acha (`65106`)
     → 404 com a mensagem "ainda não chegou"; vendedor OK, membro 403.
   - `test-pedido-detalhe-dom.mjs`: `pedidoEditarBtnHtml({origem:'li', numero:'65105'})` sem
     ficha → `disabled`; com `__PED_DET['65105'] = {canal:'site', bling:{id:1, nota:null}}` →
     habilitado; com `bling.nota` → `disabled`; `bling: null` → texto "ainda não chegou". Ajuste o
     check antigo de `origem:'seed'` (agora sai botão desabilitado, não vazio).
   - Regressão: `bash deploy/test-pedido-acoes.sh`, `node deploy/test-pedido-detalhe-dom.mjs`,
     `bash deploy/test-canal-venda-off.sh`, `node --check` nos dois JS, `php -l` nos PHPs.

## Mutações (faça, cole a falha no relato, desfaça)

- M1: no pós-ação, volte a chamar `clientes_db_upsert_bling_lote()` também para o site → o
  check "COUNT(*) não mudou" cai (aparece `B65105`).
- M2: em `carregarDetalhe()`, deixe de habilitar os botões quando `d.bling.id` existe → o check
  DOM "habilitado com bling.id" cai.

## O que o executor deve relatar

1. `wc -l` dos arquivos tocados; 2. saída de todos os testes; 3. as duas mutações; 4. divergências
entre plano e código; 5. como `bling_get()` serializou `numerosLojas[]` (a query exata).
