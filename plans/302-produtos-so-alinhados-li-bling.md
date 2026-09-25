# Plano 302 — Produtos: só aparece o que está alinhado entre LI e Bling

**Pedido (Loponte, via Orquestrador, 25/09):** "preciso apenas dos produtos que estão na LI e Bling
sincronizados". Confirmado: **esconder** da página Produtos o que não bate nos dois lados.

## Regra
- **Tamanho alinhado** = o SKU da variação existe na Loja Integrada (não removido) **e** no Bling (espelho
  `bling_produtos`, situação diferente de `'E'`). A comparação ignora maiúsculas e minúsculas (há
  `D8XPC69AD-G` no Bling contra `-g` na LI).
- **Produto sem variação** = alinhado se o SKU dele existe nos dois lados.
- Na lista e na ficha:
  - o **tamanho desalinhado não aparece** (nem na tabela da ficha nem no modal de edição);
  - o **produto sem nenhum tamanho alinhado some** da lista.
- Na busca pelo Bling: **somem os produtos que só existem no Bling** (hoje marcados "só no Bling").
- Existência, não "ativo": a aba **Inativos** continua mostrando produto inativo que existe nos dois lados.
  Se a regra exigisse "ativo", essa aba ficaria vazia.

Medido em 25/09 (produtos ativos): dos 367 da LI com tamanhos, 332 estão 100% alinhados, 23 perdem 1 ou mais
tamanhos (ex.: OVERSIZED PERDENDO TUDO fica com 1 de 5) e 12 somem (ex.: CAMISA POLO FEMININA PRETA). No
Bling, 55 dos 420 somem da busca.

Alternativa pendente de confirmação: esconder o produto INTEIRO se qualquer tamanho estiver desalinhado. Se o
Loponte escolher isso, muda só o critério do item "produto sem nenhum tamanho alinhado".

## Backend (Programador)
1. **Novo `api/produtos_alinhamento.php`** (GET, só leitura, portão `role_can(...,'produtos')`,
   `session_write_close()`, mesmo padrão de `api/produtos_imagens.php`). Lê só os dois SQLite locais:
   `clientes.sqlite.produtos` (catálogo da LI, seed diário) e `app.sqlite.bling_produtos` (espelho).
   Devolve:
   - `skus`: lista dos SKUs de variação alinhados, em MAIÚSCULAS;
   - `pais`: lista dos ids de pai (LI) com pelo menos 1 tamanho alinhado, mais os produtos sem variação
     que estejam alinhados;
   - `ocultos`: `{produtos: n, tamanhos: n}`, para o aviso da tela;
   - `atualizado_em`: carimbo do espelho, para o frescor.

   Cache em memória não é necessário: são dois SELECTs com IN e `upper()`. Se ficar lento, use
   `EXPLAIN QUERY PLAN` e índice (ver memória do ANALYZE).
   - **Cuidado:** o catálogo tem ~960 linhas de variação gravadas com `pai_id` NULL (a listagem da LI não
     traz `pai`). Não trate linha com `pai_id` NULL como pai sem olhar se ela tem filhos: variação solta não
     pode virar "produto sem variação alinhado".
2. **`api/produtos_busca_bling.php` / `bling_produtos_buscar_agrupado()`:** a raiz só entra se pelo menos 1
   código ativo dela existir na LI (mesma comparação sem caixa), e `codigos_variacoes` passa a trazer só os
   alinhados.
3. **Falha do SQLite de um dos lados:** o endpoint devolve `{ok:false}` e o front não filtra (mostra tudo,
   com aviso). Nunca "esconder tudo" por falha.

Testes (registrar no `testes.yml`), com banco sintético cobrindo:
- tamanho só na LI;
- tamanho só no Bling;
- caixa diferente;
- produto sem variação;
- variação solta com `pai_id` NULL;
- produto 100% desalinhado.

Mutantes literais: (1) sem `upper()`, que reprova o caso de caixa; (2) tratar `pai_id` NULL como pai, que
reprova a variação solta.

## Front (FrontEnd Designer)
1. `carregarProdutos` / `drawProdutos`: busca o alinhamento **uma vez** por carregamento da página (em
   paralelo com a primeira carga da LI) e filtra as linhas por `pais` ANTES de paginar. `garantirProdutosAte`
   já pagina depois do filtro, então as páginas continuam do tamanho que prometem.
2. Ficha (`toggleProdutoParent` e `toggleProdutoBling`): `vars` filtradas por `skus` antes de
   `varTableRO`, dos preços e do modal. O modal de edição só vê os tamanhos alinhados.
3. Aviso discreto no topo da lista: "N produtos e M tamanhos ocultos por não baterem entre Loja Integrada e
   Bling". Sem isso, o sumiço parece defeito, como aconteceu com as fotos. Se o endpoint falhar:
   "não consegui conferir o alinhamento agora — mostrando tudo".
4. O selo "só no Bling" da busca deixa de ser alcançável: remova ou deixe como código morto comentado,
   decisão sua.

Teste `.mjs` (registrar no `testes.yml`):
- linha de pai fora de `pais` não aparece;
- tamanho fora de `skus` não aparece na ficha;
- falha do endpoint mostra tudo, com o aviso.

Mutante: filtro depois da paginação, que reprova o tamanho da página.

## Verificação (Planejador)
Bancada com cópia de produção:
- CAMISA POLO FEMININA PRETA some;
- OVERSIZED PERDENDO TUDO mostra só o tamanho alinhado;
- FREEDOM segue inteira;
- a busca "polo" não traz o que é só do Bling;
- 0 escritas.

## Entrega
Branch única `plano-302-so-alinhados` (worktree `Dashboard-wt/plano-302`). O Programador sobe o backend
primeiro; o FrontEnd abre o PR draft "Plano 302: Produtos mostra só o que está alinhado entre LI e Bling".
