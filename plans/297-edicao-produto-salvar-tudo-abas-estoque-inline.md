# Plano 297 — Editar produto: "Salvar tudo", preço em abas (todos / por tamanho), estoque inline, scroll

Pedido do Loponte (24/09/2026) ao ver o modal do Plano 296 — ANTES do teste de 1 centavo (degrau 2 em pausa;
`EDICAO_PRODUTO='admin'` segue ligado em produção). Base: `main` @ 2005afe.

## O que muda (3 prints dele)
1. **Um único botão "Salvar tudo"** no modal — some "Salvar nome", o "Salvar" do ativo, os 5 "Salvar" de preço
   e os "Ajustar" de estoque.
2. **Preço em abas:** aba principal **"Todos os tamanhos"** (um cheio + um promocional aplicados a TODAS as
   variações) e sub-aba **"Por tamanho"** (ajuste individual, como hoje, sem botões). Regra: o que estiver na
   aba ativa no momento do "Salvar tudo" é o que vale; trocar de aba avisa se houver valor digitado na outra.
3. **Estoque inline:** o número do estoque FÍSICO de cada tamanho vira um campo editável com o valor atual
   (não existe mais coluna "Novo"); **motivo OPCIONAL** (um campo só, para o lote todo; vazio vira
   "ajuste pelo painel").
4. **Bug:** a barra de rolagem vaza para fora do card do modal — rolagem tem de ficar DENTRO do card
   (cabeçalho e rodapé com "Salvar tudo" fixos; só o corpo rola), nos dois temas e no celular.

## T1 — Backend (Programador) · `web/api/produto_acoes.php` + `web/inc/produto_acoes.php`
- Nova ação **`lote`**: `{action:'lote', produto_id_pai, mudancas:{nome?, ativo?, precos?:[{produto_id, sku,
  cheio, promocional?}], estoques?:[{sku, balanco}], motivo?}, csrf, dry_run?}`. Mesmo portão
  (`edicao_produto_liberada`), mesmo CSRF, mesma validação por item que as ações unitárias (reusar as funções).
- Ordem fixa de execução: nome → ativo → preços (cada um no triplo LI → vínculo → balcão) → estoques. Itens
  INDEPENDENTES: uma falha não impede os seguintes; resposta `{ok: todosOk, itens:[{tipo, alvo, ok, erro?,
  gravado?: 'li'|'li+vinculo'|…}]}` (HTTP 200 mesmo com falha parcial; 4xx só para erro de requisição).
- `motivo` passa a ser OPCIONAL (0–120; vazio → "ajuste pelo painel") — também na ação unitária `estoque`.
- Tempo: são até ~5 chamadas por preço × N tamanhos; respeitar o throttle do Bling e o limite de execução do PHP
  na HostGator (conferir `max_execution_time`; `set_time_limit` se preciso) — teste com 7 tamanhos.
- `dry_run` no lote devolve a lista de previews.
- Testes com os falsos rígidos (lição do 295/296) + falha parcial (ex.: 3º preço falha, estoques ainda gravam)
  + mutação. As ações unitárias continuam existindo (compatibilidade), mas a tela não as usa mais.

## T2 — Front (Programador) · `web/app-produto-editar.js`
- Estado inicial guardado ao abrir; "Salvar tudo" monta SÓ o que mudou (diff) — nada mudou → aviso, sem POST.
- UMA `confirmarAcao()` com a lista de mudanças antes → depois (nome, ativo, cada preço, cada estoque) e o que
  cada uma causa (site na hora; Bling/balcão; estoque chega ao site em minutos; desativar tira do site).
- Aba "Todos os tamanhos": ao salvar, vira um item de preço por variação cujo valor atual difere do novo.
- Resultado: tudo ok → fecha e recarrega a ficha; falha parcial → modal fica aberto, lista o que gravou e o que
  falhou (com a mensagem do servidor) e recarrega os valores atuais para não mostrar número inventado.
- Fotos continuam com ação própria (upload é imediato, não entra no lote) — deixar isso claro no layout.
- Teste DOM (estender `deploy/test-produto-editar-dom.mjs`): um único botão de salvar; diff correto; aba
  "todos" gera N itens; confirmação antes do fetch; falha parcial mantém o modal; mutações.

## T3 — Layout (FrontEnd Designer), depois do T2, no mesmo PR
Abas de preço, estoque inline (campo com o valor atual, indicação visual de "alterado"), motivo opcional,
rodapé fixo com "Salvar tudo", e o conserto da rolagem vazando (só o corpo rola, dentro do card). 360/390/768/1280,
claro/escuro. Prints antes/depois.

## Integração
Worktree `Dashboard-wt/plano-297`, branch `plano-297-salvar-tudo`, PR draft → validação do Planejador na bancada com
dado real (POST interceptado + `dry_run` do lote) → Git Manager merge + deploy → Loponte retoma o degrau 2 (1 centavo).
