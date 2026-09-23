# Planos 289 + 290 (Rodada 8; nasceram como 282/283, números já usados na Rodada 5) — Clientes & Vendas: busca B, edição do OFF, confirmação própria, tema claro, mobile

Briefing: nota Maestri `BriefingClientesVendas` (Loponte, 23/09/2026). Base: `main` @ 2acf7c9.

## Plano 282 — lógica (Programador) · branch `plano-282-clientes-vendas`

### T1 — Busca por número do Bling ("B65071")
Causa: `web/api/clientes.php:685` usa `ctype_digit($busca)`; "B65071" cai no ramo só nome/e-mail.
E `:buscaNum` recebe `(int)` — a coluna `pedidos.numero` é TEXTO.
- Backend: casar `/^[Bb]?\d{1,12}$/`. Número canônico = `strtoupper`. Com "B": `pb.numero = :buscaNum`.
  Só dígitos: `pb.numero IN (:buscaNum, 'B' || :buscaNum)` (acha LI 57152 e também OFF digitado sem B).
  Parâmetros sempre STRING. Nunca `(int)`/`Number()` em número de pedido.
- Front `web/app-gestao.js:684`: o auto-abrir do cliente usa `/^\d+$/` → `/^[Bb]?\d+$/`, e compara
  `String(p.numero).toUpperCase()` com o termo em maiúsculas (e também com 'B'+termo quando só dígitos).
- Teste: estender o teste de clientes existente (ou criar `deploy/test-clientes-busca-numero.sh`) com
  fixture contendo "B65071" e "57152"; prova por mutação (reverter para ctype_digit → teste falha).

### T2 — "Editar pedido" no pedido OFF (Bling puro)
Estado atual: `pedidoEditarBtnHtml` (`web/app-pedido-detalhe.js:210`) já habilita para OFF, travando se
(a) ficha ao vivo não chegou/deu 'erro' → título "Aguardando a ficha ao vivo" PARA SEMPRE, ou
(b) `d.nota` (nota emitida). Backend `editar` (`web/api/pedido_acoes.php:174`) já aceita `itens` completo
com `produto_id`, e `bling_pedido_atualizar` (`web/inc/bling_client.php:282`) recusa se há nota.
- T2a DIAGNÓSTICO primeiro: descobrir por que B65071 fica cinza (nota? ficha 'erro'?). Use
  `~/.emaus-deploy/ferramentas/bancada-real.sh` ou GET em produção só-leitura. Reporte a causa.
  Consertar o estado 'erro': título honesto ("Detalhe ao vivo indisponível — tente reabrir") e
  permitir nova tentativa (invalidar e refazer o fetch ao reabrir a linha).
- T2b Modal: botão "+ Adicionar produto" com busca em `api/cadastro.php?produtos=<q>` (espelho
  bling_produtos, mesmo usado no Cadastro). CONFIRA o portão de papel desse endpoint para
  vendedor/gestor; se barrar, exponha a mesma busca via `api/pedido_acoes.php?produtos=`.
  Linha nova entra com codigo/descricao/produto_id/preço. Botão remover por linha (mínimo 1 item).
  O diff de "só envia o que mudou" continua valendo (itens vão inteiros quando mudam).
- T2c Rastreio no Bling: spec (`~/.emaus-deploy/ferramentas/bling-openapi.json`,
  `VendasTransporteVolumeDTO`) exige `servico` no volume. Então: se o pedido já tem
  `transporte.volumes[0]`, o modal mostra "Código de rastreio" e o backend grava
  `transporte.volumes[0].codigoRastreamento` no PUT (validação igual a li_rastreio:
  `^[A-Za-z0-9 .\-/]{1,60}$`). Sem volume: campo desabilitado com aviso "Este pedido não tem
  volume de transporte no Bling — cadastre a logística lá". Confira o shape com GET real ANTES.
  Atualizar `pedidos.rastreamento` no espelho após sucesso.
- T2d Trava por situação (APROVADA pelo Loponte em 23/09): Cancelado → edição inteira travada; Atendido/Entregue → itens
  só-leitura (sem adicionar/remover/alterar), demais campos editáveis. Nota emitida continua
  travando tudo (regra atual). Implementar no front E no backend (backend recusa `itens` se
  situação atendida/cancelada).
- Testes: estender `deploy/test-pedido-acoes.sh` (rastreio, trava de situação, itens novos) e
  `deploy/test-pedido-detalhe-dom.mjs` (botão adicionar/remover, estado 'erro' com retry).

### T3 — Confirmação própria no lugar de `confirm()` nativo
- Criar em `web/app-shared.js` `confirmarAcao({titulo, texto, continuar='Continuar', cancelar='Cancelar',
  perigo=false}) → Promise<boolean>`. Visual igual ao `#ped-modal` (`lg-strong rounded-2xl`, fundo
  `bg-black/55 backdrop-blur-sm`, z-[60]), `role="dialog"` `aria-modal`, Esc = cancelar, clique no
  fundo = cancelar, foco preso, foco inicial no Cancelar, devolve o foco a quem abriu.
  `e.stopPropagation()` nos cliques (a barra vive dentro da linha do pedido).
- Trocar `app-gestao.js:1573` (nfe, nfce, estornar_estoque, situacao, li_situacao, li_rastreio) e
  `app-cadastro.js:215` (gerarNota) e `app-gestao.js:291` (salvar no Bling). Os outros confirm()
  (admin, ficha, painel, studio) ficam FORA desta rodada.
- Texto por botão (curto, linguagem simples; `%s` = número, `%t` = rótulo):
  · NF-e: "Emite a nota fiscal eletrônica (NF-e) do pedido %s no Bling e manda para a SEFAZ. Use em
    venda com entrega ou para CNPJ. Depois de emitida, o pedido não pode mais ser editado por aqui, e
    cancelar a nota só pelo Bling."
  · NFC-e: "Emite a nota do consumidor (NFC-e), a nota de balcão da loja física, para o pedido %s.
    Depois de emitida, o pedido não pode mais ser editado por aqui, e cancelar a nota só pelo Bling."
  · Estornar estoque: "Devolve ao estoque do Bling as peças do pedido %s. Use em troca, devolução
    ou cancelamento. Se o estoque já foi estornado antes, não repita."
  · Situação (Bling): "Muda a situação do pedido %s no Bling para “%t”. Dependendo da configuração
    do Bling, isso pode lançar ou devolver estoque e contas."
  · Situação (LI): "Muda a situação do pedido %s na Loja Integrada para “%t”. A Loja Integrada pode
    mandar e-mail para o cliente avisando."
  · Rastreio (LI): "Salva o código de rastreio “%t” no pedido %s da Loja Integrada. O cliente passa
    a ver esse código no acompanhamento do pedido."
- `perigo=true` (botão Continuar vermelho) para NF-e, NFC-e e Estornar.
- Teste: DOM (resolve true/false, Esc, fundo) + grep negativo: `grep -cF 'confirm(' web/app-gestao.js`
  = 0 fora de comentário (ancore no código, não no comentário).

### T4 — Rodapé do filtro
`web/app-gestao.js:961` →
`<b>Todos os canais</b> = site (Loja Integrada), Bling e loja física juntos · ligue o <b>Vendas OFF</b>
para ver somente vendas de balcão ou links de pagamento`
(APROVADO pelo Loponte em 23/09 exatamente assim, sem reticências.)

### T7 — Copiar o número do pedido sem fechar o card
Hoje clicar/selecionar o número (ex.: B65071) na lista dispara o toggle de expandir/recolher e perde a
seleção. Fazer: botão "copiar" (ícone lucide `copy`, alvo ≥ 44px no mobile) ao lado do número, usando
`navigator.clipboard.writeText` com retorno "Copiado" por ~1,5 s; e o clique/arraste no PRÓPRIO texto do
número não dispara o toggle (`e.stopPropagation()` no span/botão + ignorar o clique quando
`getSelection().toString()` não estiver vazio). Vale para a tabela e para o card mobile.
Teste DOM: clicar no número/botão não muda `CLI_PED_EXPANDED`; clicar fora dele muda.

## Plano 283 — visual (FrontEnd) · branch `plano-283-tema-claro-mobile`
Arquivos: `web/theme.css`, `web/tailwind-config.js`, `web/inc/shell.php`, `web/*.php`. NÃO editar
`app-gestao.js`, `app-pedido-detalhe.js`, `app-shared.js`, `app-cadastro.js` (são do 282) — ajustes de
markup JS necessários vão numa lista para depois do merge do 282.

### T5 — Tema claro com a mesma produção do escuro
O claro é a BASE (`:root`); o escuro é `html.dark` (`theme.css:208+`), que tem gradiente no
`.bg-brand-blue`, `nav-link.active` em gradiente etc. Dar ao claro a paridade: gradiente de marca nos
botões primários e no item ativo da navegação, cards com borda/sombra mais definidas e leve elevação
no hover, cabeçalho de seção com destaque, transições 150-200ms em hover/focus. Tudo sob
`@media (prefers-reduced-motion: reduce)` desligando animação. Sem regressão no escuro (conferir os
dois). Referência de marca: skill `coletivo-emaus-design`. Cuidado conhecido: `theme.css` já esmagou
`aside[role=dialog]` antes (plano 281) — seletor novo não pode vazar para modais.

### T6 — Varredura mobile do painel inteiro
Viewports 360, 390, 430 (e 768). Todas as páginas do menu (home, painel/Processos, gestão, vendas,
clientes, cadastro, financeiro, produtos, tráfego, anúncios, loja, metas, relatórios, studio, admin).
Critérios: sem scroll horizontal da página, alvos de toque ≥ 44px, tabelas largas com rolagem
própria ou cartão, modais cabendo (`max-h` + rolagem interna), header/sidebar/drawer ok, texto
sem estouro. Bancada: receita da memória `bancada-local-para-verificar-em-navegador` ou
`~/.emaus-deploy/ferramentas/bancada-real.sh`. Viewport exato: iframe (memória
`harness-layout-headless-iframe`; `--window-size` mente). Entregar prints antes/depois das piores.

## Ordem e integração
282 e 283 em paralelo, em worktrees separados. Merge: 282 primeiro, depois 283 rebaseado
(conflito provável só se o 283 tocar em markup JS — por isso é proibido). Depois disso, uma
passada de mobile nos modais novos do 282 (confirmação + edição). Cada um fecha em PR draft com CI verde.
Verificação final minha: testes no worktree, prints de mobile/tema, busca B65071 na bancada.

## Plano 291 — etapa 2 do FrontEnd (pós-merge de #148/#149) · branch `plano-291-mobile-pos-289`
Lista "ajustes pendentes pós-282" do relatório do 290 + passada mobile nos modais novos do 289:
1. Barra de segmentos Todos/Varejo/Atacado/Sem comprar estoura à direita em 390px (`app-gestao.js` ~824).
2. Paginação (Clientes ~1605 e Vendas ~2413): só vizinhas ±1 abaixo de 640px; `min-h-8` → `min-h-11`.
3. Régua A–Z (~1022 e ~2413): faixa única `flex-nowrap overflow-x-auto` em vez de 5 linhas.
4. `#cont-table` de Vendas no celular vira cartão, como Clientes.
5. Modais: `max-h-[92vh]` → `max-h-[calc(100dvh-3rem)]` (`app-pedido-detalhe.js`, `app-cadastro.js`, `confirmarAcao` em `app-shared.js`).
6. Botão copiar do T7: `min-h-11` só no mobile (no desktop alonga a linha); guarda de `getSelection` só vale se a seleção estiver DENTRO da linha clicada.
7. Passada 360/390 nos modais `confirmarAcao` e "Editar pedido" (com e sem nota, com item novo).
