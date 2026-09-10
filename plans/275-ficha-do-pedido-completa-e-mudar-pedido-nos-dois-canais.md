# Plano 275 — Ficha completa do pedido (site e OFF) e "mudar o pedido" nos dois canais

## Pedido do operador (10/09/2026, print de Clientes & Vendas)
"Em Todos e em Vendas OFF, essas opções sinalizadas (Destino · Pagamento · Envio · Cupom) têm
que aparecer também nas vendas OFF, bem detalhado, com o pedido com todas as informações
possíveis; sem ser em Venda OFF também tem que ter todas as informações; e conseguir mudar
o pedido." Hoje o pedido aberto mostra só os itens (nome × qtd) e 4 rótulos do espelho, e o
pedido OFF (Bling) não mostra nada além dos itens e da barra de ações do Bling.

## Fatos medidos (não presumir)
- **Espelho local** (`pedidos`): numero, situacao, cancelado, forma_pagamento, forma_envio,
  valor_subtotal/envio/desconto/total, cep, cidade, estado, cupom, utm_campaign, rastreamento,
  vendedor, origem, bling_id, detalhe_ok. `pedido_itens`: sku, nome_produto, quantidade,
  preco_venda, preco_subtotal, produto_id. Pedido Bling só preenche numero/situacao/valor_total/
  vendedor/forma_pagamento/bling_id — o resto vem do detalhe AO VIVO.
- **Loja Integrada AO VIVO** (`GET /v1/pedido/{numero}`, testado em 10/09 no pedido 72156):
  cliente{nome,email,cpf,telefone_celular}, endereco_entrega{nome,endereco,numero,complemento,
  bairro,cidade,estado,cep,referencia}, pagamentos[{forma_pagamento{nome,codigo},pagamento_tipo,
  parcelamento,boleto_url,pix_code}], envios[{id,forma_envio{nome,code},valor,prazo,objeto,
  link_rastreio}], itens[{sku,nome,quantidade,preco_venda,preco_subtotal,variacao{…{nome}}}],
  valor_subtotal/envio/desconto/total, cupom_desconto{codigo,tipo,valor,descricao}, cliente_obs,
  situacao{id,nome,codigo,aprovado,cancelado,final}, data_criacao, data_modificacao, id_externo.
  `GET /v1/situacao_historico/search?numero=` = histórico de situações.
  `GET /v1/situacao/` = 16 situações (id, nome, codigo, aprovado, cancelado, final).
- **LI escreve**: `PUT /v1/situacao/pedido/{numero}` body `{"codigo": "<codigo da situação>"}`
  (a situação pode notificar o comprador: `notificar_comprador`) e
  `PUT /v1/pedido_envio/{envios[0].id}` body `{"objeto": "<rastreio>"}` (id do ENVIO, não do
  pedido). Spec salva em `~/.emaus-deploy/ferramentas/li-openapi.json`.
  ⚠️ `inc/loja_client.php` tem `const LOJA_BASE` fixo — o teste precisa de
  `$GLOBALS['CFG']['LOJA_API_BASE'] ?? LOJA_BASE` (mesmo padrão de `BLING_API_BASE`).
- **Bling AO VIVO** (`bling_pedido_detalhe($id)` = `GET /pedidos/vendas/{id}`): numero, numeroLoja,
  data, dataSaida, dataPrevista, totalProdutos, total, contato{id,nome,numeroDocumento},
  situacao{id,valor}, loja{id}, outrasDespesas, observacoes, observacoesInternas,
  desconto{valor,unidade}, notaFiscal{id}, itens[{codigo,descricao,quantidade,valor,desconto,
  produto{id}}], parcelas[{dataVencimento,valor,formaPagamento{id}}], transporte{fretePorConta,
  frete, contato{nome}, etiqueta{endereco,numero,complemento,municipio,uf,cep,bairro}, volumes},
  vendedor{id}. Nome da forma: `bling_forma_nome(id)`; vendedor: `bling_resolver_vendedor()`;
  situação: `_bling_situacao_nome()` (Plano 273).
- **Bling escreve**: `PATCH /pedidos/vendas/{id}/situacoes/{sid}` (já existe), `PUT /pedidos/vendas/{id}`
  (pedido INTEIRO — mesmo padrão de `bling_contato_atualizar()`: lê, sobrepõe, devolve).
- Front: `web/app-gestao.js` (2.8k linhas, legado) — `itensDoPedidoHtml(p)` (l. ~1417),
  `acoesBlingHtml(p)` + listener delegado `[data-ped-acao]` (l. ~1449-1500), cache
  `CLI_PEDIDOS_CACHE`, `VER_RECEITA` (`window.__RECEITA`), `PODE_ACOES_BLING`. Carregado por
  clientes.php, gestao.php, vendas.php, produtos.php, trafego.php.
- Gates: `api/clientes.php` usa `role_can('clientes')` + `pode_receita()`/`$semDinheiro`;
  `api/pedido_acoes.php` usa `tem_papel(['admin','gestor','vendedor'])` + CSRF.

## Escopo de arquivos
1. **`web/inc/loja_client.php`** — `LOJA_API_BASE` configurável (só isto).
2. **`web/inc/pedido_detalhe.php`** (NOVO, < 300 l.) — `pedido_detalhe_site(string $numero, bool $verReceita): ?array`
   (LI ao vivo + histórico; cache 60 s em `bling_cache_lembrar("ped_li:$numero", 60, …)`; sem
   rede → `null`) e `pedido_detalhe_bling(int $blingId, bool $verReceita): ?array` (detalhe +
   nomes de forma/vendedor/situação; cache 60 s). Os dois devolvem o MESMO shape normalizado:
   `{canal:'site'|'bling', numero, situacao{nome,codigo|id,cancelado}, datas{criacao,modificacao|saida,prevista},
   cliente{nome,email,telefone,documento_mascarado}, entrega{nome,endereco,numero,complemento,bairro,cidade,uf,cep,referencia},
   envio{forma,valor,prazo,rastreio,link,envio_id}, pagamento{forma,tipo,parcelas[{vencimento,valor,forma}],pix|boleto:bool},
   itens[{sku,nome,variacao,qtd,unitario,subtotal,desconto_pct}], valores{subtotal,frete,desconto,outras,total},
   cupom{codigo,descricao,valor,tipo}, observacoes, observacoes_internas, nota{id|numero}, vendedor, loja, historico[{quando,nome}], utm}`.
   Documento (CPF) SEMPRE mascarado (`***.456.789-**`). Com `$verReceita=false`, zere unitario/
   subtotal/valores/parcelas.valor (mesma regra do `$semDinheiro`).
3. **`web/api/clientes.php`** — `GET ?detalhe_pedido=<numero>`: mesmos gates da lista; acha a
   linha no espelho (origem + bling_id), chama a função certa, devolve `{ok, detalhe}` ou
   `{ok:false, motivo:'indisponivel'}` (200) para o front cair no espelho. `session_write_close()` antes.
4. **`web/api/pedido_acoes.php`** — ações novas:
   - `li_situacao` `{numero, codigo}`: valida `codigo` contra `GET /v1/situacao/` (cache 6 h em
     `bling_cache_lembrar('li_situacoes',21600,…)`), `PUT /v1/situacao/pedido/{numero}`, audit
     `li_pedido_situacao`, atualiza `pedidos.situacao/cancelado` no espelho pelo nome/cancelado
     da situação escolhida e devolve `pedido{numero,situacao,cancelado}` (mesmo shape da ação
     Bling). `GET ?ref=1` passa a devolver também `li_situacoes`.
   - `li_rastreio` `{numero, envio_id, objeto}`: `PUT /v1/pedido_envio/{envio_id}` `{objeto}`;
     `envio_id` TEM que ser o do detalhe do próprio pedido (re-leia `pedido/{numero}` e confira
     — nunca aceite um id solto); atualiza `pedidos.rastreamento`; audit.
   - `editar` (Bling) `{numero|bling_id, data?, dataPrevista?, vendedor_id?, desconto?, outras_despesas?,
     observacoes?, observacoes_internas?, itens?[{codigo,descricao,quantidade,valor,desconto_pct}]}`:
     nova `bling_pedido_atualizar(int $id, array $mud): array` em `inc/bling_client.php` — GET o
     pedido inteiro, sobrepõe SÓ os campos enviados (itens substituem a lista; parcelas, contato,
     loja, situacao, transporte, notaFiscal ficam como estavam), tira campos somente-leitura
     (`total`, `totalProdutos`, `numero`, `id`), `PUT /pedidos/vendas/{id}`; valida como
     `cadastro_validar()` valida itens (qtd 0-999, valor ≥ 0, desconto 0-100, vendedor na lista
     de `cadastro_ref()`), audit `bling_pedido_editar`; depois re-lê o detalhe e regrava o
     espelho como as outras ações. Recuse editar pedido com `notaFiscal.id` (nota emitida) →
     400 "Pedido com nota fiscal: edite no Bling."
5. **`web/app-pedido-detalhe.js`** (NOVO, < 500 l.) — carregado logo depois de `app-gestao.js`
   nas 5 páginas que o usam. Expõe `window.pedidoDetalheHtml(p)` e o bind. `itensDoPedidoHtml()`
   em `app-gestao.js` passa a renderizar `<div data-ped-detalhe="numero">` + o conteúdo atual
   como estado inicial (itens + os rótulos do espelho) e chama `carregarDetalhe(p)`; quando o
   detalhe chega, o bloco vira a **ficha**: seções "Itens" (sku · variação · qtd × unitário =
   subtotal quando `VER_RECEITA`), "Valores" (subtotal, frete, desconto, outras despesas,
   TOTAL), "Pagamento" (forma · tipo · parcelas), "Entrega" (forma, prazo, valor, rastreio com
   link, endereço completo em uma linha), "Cliente" (nome · e-mail · telefone com link wa.me ·
   documento mascarado), "Observações" (do cliente / internas), "Nota fiscal", "Histórico"
   (site: lista quando/nome), "Origem" (loja/vendedor/utm/cupom). Campo vazio não aparece.
   Falha → mantém o estado inicial + "detalhe ao vivo indisponível". Cache em memória por numero.
   - **Mudar (site)**: barra "Loja Integrada" (só `PODE_ACOES_BLING`, mesmos papéis): select de
     situações da LI + "Mudar situação" (confirm cita "a Loja Integrada pode avisar o cliente por
     e-mail") e input "Rastreio" + "Salvar rastreio". Reaproveite o listener delegado
     `[data-ped-acao]` de `app-gestao.js` (acrescente as ações `li_situacao`/`li_rastreio` ao
     `ACAO_BLING_PERGUNTA` e ao body) — NÃO crie um segundo listener.
   - **Mudar (Bling)**: botão "Editar pedido" na barra do Bling abre modal (`z-[60]`, Esc, foco
     preso, padrão do Plano 274) com data, data prevista, vendedor (select de `?ref=1`), desconto,
     outras despesas, observações, observações internas e a tabela de itens (qtd/valor/desc %) já
     preenchidos pela ficha; "Salvar no Bling" → `action:'editar'`; sucesso fecha, invalida o
     cache da ficha e redesenha. Pedido com nota emitida: botão desabilitado com título explicando.
6. **Testes**
   - `deploy/test-pedido-acoes.sh`: LI falso (segundo `php -S`, `LOJA_API_BASE`) com `pedido/72156`
     (shape acima, copie do fato medido), `situacao/`, `situacao_historico/search`, `PUT situacao/pedido/72156`
     (grava `put-situacao-*.json`), `PUT pedido_envio/127982221` (grava `put-envio-*.json`); Bling
     falso ganha `PUT /pedidos/vendas/8000` (grava `put-pedido-*.json`) e detalhe com parcelas/
     transporte. Checks: `detalhe_pedido` 401/403 (membro), site com receita traz `valores.total`
     199.15 e `entrega.cidade` Osasco, papel sem receita traz `valores` zerados e CPF mascarado;
     Bling traz parcelas com nome da forma e vendedor; LI fora → `motivo:'indisponivel'`;
     `li_situacao` com código inválido → 400 sem PUT; válido → PUT com `{codigo}` e espelho
     atualizado; `li_rastreio` com `envio_id` que não é do pedido → 400 sem PUT; válido → PUT e
     `rastreamento` no espelho; `editar` muda observações e itens e o `put-pedido` PRESERVA
     `parcelas`/`contato`/`loja` do GET e NÃO contém `total`; pedido com `notaFiscal.id` → 400 sem PUT.
   - **Mutações obrigatórias (cole a saída, desfaça):** (1) remova a conferência de `envio_id` contra
     o detalhe → o check "envio_id alheio → 400" cai; (2) faça `bling_pedido_atualizar()` montar o
     PUT só com `$mud` (sem o GET) → o check "preserva parcelas/contato" cai.
   - `node --check` nos JS; `php -l`; `bash deploy/test-clientes-canal.sh`, `bash deploy/test-clientes-ficha.sh`,
     `bash deploy/test-shell-paginas.sh` (regressão). Teste de DOM: extraia `pedidoDetalheHtml`
     com `node:vm` como no Plano 273 e prove que campo vazio some e que sem `VER_RECEITA` não há "R$".

## Fora de escopo
- Não mexa no Cadastro (`cadastro.php`, `app-cadastro.js`, `api/cadastro.php`), no collector,
  em `roles.php`, nem no predicado de pago. Não altere `loja_proxy.php` (a whitelist sem `pedido`
  é decisão do plano 174 — por isso o detalhe nasce como endpoint próprio com recorte de campo).
- Não crie ação de cancelar/excluir pedido no Bling nem na LI.

## Critérios de aceite
1. Pedido do site aberto mostra a ficha completa (itens com preço, valores, pagamento, entrega
   com endereço, cliente, cupom, observações, histórico); pedido OFF mostra a ficha com parcelas,
   vendedor, transporte, observações, nota. Papel sem receita não vê nenhum valor em R$.
2. Site: dá para mudar a situação e salvar o rastreio; Bling: dá para editar data/vendedor/
   desconto/despesas/observações/itens (sem nota emitida). Tudo com confirmação, audit e espelho
   atualizado na hora.
3. `test-pedido-acoes.sh` verde com os checks novos; as 2 mutações derrubam. Nenhum arquivo NOVO > 500 l.

## O que o executor deve relatar (RELATO-275.md na raiz do worktree)
`wc -l` dos arquivos; saída dos testes e das 2 mutações; divergências; qualquer campo do shape
da LI/Bling que o código real trata diferente do listado acima.
