# Plano 296 — Edição de produto: catálogo pela Loja Integrada, estoque pelo Bling

Decisão do Loponte (24/09/2026), depois do teste de ida e volta (memória `estoque-li-ja-e-o-saldo-virtual-do-bling`):
preço mudado pelo Bling via API NÃO chega ao site (15 min, produto ativo); o estoque SIM atravessa Bling → LI.
Desenho: **preço, nome, ativar/desativar e foto pela API da LI; estoque pelo Bling (lançamento)**.
Meta final: editar "tudo que der" — esta etapa cobre esses cinco campos.

## Fatos da API (spec `~/.emaus-deploy/ferramentas/li-openapi.json` + testes reais de 24/09)
- LI preço: `PUT /v1/produto_preco/{id}` `{cheio, promocional, custo}` — preço mora na VARIAÇÃO (o pai tem 0,00).
- LI produto: `PUT /v1/produto/{id}` — a spec diz "enviar TODOS os campos" → GET, mesclar, PUT. Nome e `ativo`
  moram no PAI (a variação vem com nome "(sem nome)"; a visibilidade no site é o `ativo` do pai).
- LI foto: `POST /v1/produto_imagem` `{imagem_url, produto:"/api/v1/produto/{id}", principal, posicao, mime}`
  (principal=true exige posicao=0); remover: `DELETE /v1/produto_imagem/{id}`. A LI BAIXA de uma URL pública.
- Bling estoque: `POST /estoques` `{produto:{id}, deposito:{id:655950089}, operacao:'B'|'E'|'S', quantidade,
  observacoes}` (201). 'B' = balanço (fixa o físico em N). Id do Bling pela variação (`bling_produtos`/`codigos`).
- 🔴 Lição do 295: `bling_get` com chave `'x[]'` gera `x[][0]=` → Bling 400. Os FALSOS de teste têm de rejeitar
  formato errado como o real.
- `api/loja_write.php` existe mas está BLOQUEADO (decisão 06/07) e tem portão errado (`in_array($u['role'], …)`,
  papel legado `loja`). NÃO reviver — endpoint novo.

## T0 — Prova LI → Bling do preço (Planejador, produção, autorizado)
Produto ATIVO: baixar `cheio` de uma variação em R$ 0,01 na LI por ≤ 15 min, observar preço do vínculo e do produto
no Bling, devolver sempre (try/finally). Resultado entra no relatório; não bloqueia o código, bloqueia o `on`.

## Resultado do T0 (24/09 13:34–13:50, F8NR86J5P-pp ativo)
LI `cheio` 178 → 177,99 (200); o Bling (vínculo e preço base) ficou em 178 por 15 min → devolvido. Somado ao teste
Bling → LI: **pela API, preço NÃO sincroniza em nenhum sentido** (em 15 min). Explica as 623 divergências de preço do
relatório. Consequência: a ação `preco` grava a LI (site) E o preço da loja no vínculo do Bling (`PUT
/produtos/lojas/{id}`), para os dois ficarem iguais; o PREÇO BASE do Bling (balcão) só muda se a opção
`PRECO_ATUALIZA_BALCAO` estiver ligada (decisão pendente do Loponte — padrão desligado). Falha em um lado depois de
gravar o outro: responder erro explícito dizendo qual lado ficou gravado (sem desfazer às cegas) e registrar no audit.

## Decisões do Loponte (24/09, depois do T0)
1. Preço muda SEMPRE nos TRÊS juntos: site (LI `produto_preco`), preço da loja no vínculo do Bling
   (`PUT /produtos/lojas/{id}`) E preço base/balcão do Bling (`PATCH /produtos/{idVariacao}` com `{preco}`) — o toggle
   `PRECO_ATUALIZA_BALCAO` SAI. Ordem LI → vínculo → base; falha no meio = erro explícito dizendo o que ficou gravado.
2. Quem edita: admin + gestor (vendedor não) — `PRODUTO_EDITORES` já está assim.
3. Liberação nos 3 degraus (off → admin → on) como proposto.

## T1 — Backend `web/api/produto_acoes.php` (Programador)
- Portão: `tem_papel($u['role'], PRODUTO_EDITORES)` com `const PRODUTO_EDITORES = ['admin','gestor']` em `inc/roles.php`
  (nunca `in_array` no CSV); CSRF; `session_write_close()` antes de rede; `json_out`.
- Chave de liberação `EDICAO_PRODUTO` em `painel-config.php`: `'off'` (padrão, recusa tudo 403 com mensagem),
  `'admin'` (só papel admin), `'on'` (PRODUTO_EDITORES). O guard expõe `window.__EDICAO_PRODUTO` (bool final).
- Ações: `preco` (variação: cheio > 0, promocional vazio ou < cheio, custo ≥ 0), `nome` (pai: 2–120 chars),
  `ativo` (pai: bool), `estoque` (variação: `balanco` N ≥ 0 inteiro, `motivo` 3–120 chars obrigatório → observacoes
  "painel <email>: <motivo>"), `imagem_add` (pai: `imagem_url` https pública OU upload — ver T1b), `imagem_remover`.
- `dry_run: true` devolve `{method, url, body}` do que SERIA enviado, sem rede de escrita (GETs de leitura permitidos).
- Toda escrita: `audit()` com antes/depois; invalida `loja_proxy` (produto/produto_preco/produto_estoque do id) e o
  `bling_cache` de `estoques_saldos:*` que contenha o id.
- T1b upload de foto: recebe arquivo (jpg/png/webp, ≤ 5 MB, conferir magic bytes), grava em pasta pública com nome
  aleatório (`web/uploads-tmp/<32hex>.<ext>`), manda a URL à LI, e apaga o arquivo depois do 201 (a LI copia).
  `.htaccess` na pasta: sem listagem, sem PHP.
- Testes com LI e Bling FALSOS que validam formato (GET-mesclar-PUT com todos os campos; preço sem campos extras;
  estoque com `deposito.id`), portão por papel (CSV!) e pela chave, dry_run, validações; mutação.

## T2 — Front (Programador)
- Na ficha do produto (página Produtos), botão "Editar" só se `window.__EDICAO_PRODUTO`. Abre modal (padrão `#ped-modal`):
  nome e ativo do produto; por tamanho: preço cheio/promocional e "ajustar estoque para N" + motivo; fotos (lista,
  adicionar por arquivo ou URL, remover).
- Cada salvar passa por `confirmarAcao()` mostrando ANTES → DEPOIS e o que acontece ("o preço muda no site na hora";
  "o estoque é ajustado no Bling e chega ao site em alguns minutos"; "desativar tira o produto do site").
- Depois de salvar, a ficha recarrega (físico/virtual e preço ao vivo).

## T3 — Layout (FrontEnd Designer), no mesmo PR, depois do T2
Modal em 360/390/768/1280, claro/escuro; grade de tamanhos editável no celular; estado de envio/erro por campo.

## Liberação (depois do merge)
1. Deploy com `EDICAO_PRODUTO='off'` (nada muda para ninguém).
2. Planejador liga `'admin'` no config de produção (SFTP autorizado), faz UMA edição real de 1 centavo pela TELA num
   produto ativo e devolve; confere site e Bling.
3. Só com OK do Loponte: `'on'`.

## Integração
Worktree `Dashboard-wt/plano-296`, branch `plano-296-edicao-produto`, PR draft → verificação do Planejador (bancada
com dado real e `dry_run`) → Git Manager merge + deploy (testes da main E deploy verdes).
