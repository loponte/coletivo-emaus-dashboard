# Plano 304 — Produtos 2.0 (nota BriefingProdutos2, 25/09)

> **DECISÕES DO LOPONTE (25/09):**
> - Padrão da tela = Ativos + mais recentes primeiro.
> - Número único APROVADO (grava físico = N + reservas).
> - Sonda de 24 h APROVADA.
> - Pedidos "Em aberto" dos donos: **manter como estão** — não sugerir nem fazer baixa (um colaborador cuida de
>   estoque). A "pergunta ao Loponte" da Parte B está respondida; a confirmação só informa as reservas, sem
>   recomendar baixa.
> - Tudo liberado: 304-A, 304-B (número único) e 304-C (espelho incremental, depois da sonda).

Quatro frentes. **Parte A (itens 2 e 3): executar.** **Parte B (itens 1 e 4): proposta técnica que precisa de
aprovação do Loponte antes de implementar.** O prompts-chat foi consultado (tabela de produtos/inventário,
sincronização incremental de espelho) e não tem nada aplicável. Seguimos os padrões do próprio painel:
`sortableTh`/`bindSort` (app-shared.js, Clientes & Vendas) e o espelho `bling_produtos` (Plano 265).

## Fatos que sustentam o plano (medidos 24–25/09)
- Já existem dois espelhos locais:
  - `app.sqlite.bling_produtos`: 2.237 linhas (515 raízes); estoque = VIRTUAL, preço de balcão, situação,
    formato. O sync é paginado e só refaz tudo quando tem mais de **6 h** (`bling_produtos_cutucar`), então o
    estoque pode estar até 6 h velho.
  - `clientes.sqlite.produtos`: catálogo da LI, seed diário; tem nome, SKU, ativo, preço e imagem do pai.
- A lista padrão de Produtos ainda pagina a **API da LI ao vivo** (80 por chamada). Por isso não dá para ordenar
  nem filtrar o catálogo inteiro, e a carga depende da LI.
- O estoque da LI É o virtual do Bling (11/11 SKUs). Um número só já existe nos dois sistemas.
- Os ids de Bling e LI crescem com o tempo: FREEDOM LI 403138302 contra produtos antigos 6.7M; Bling 16.690M
  contra 16.054M. **"Mais recente" = id decrescente = ordem de cadastro.** Nenhum dos espelhos tem data de
  criação confiável: o `data_modificacao` da LI é a sentinela do seed.
- Webhooks do Bling que já chegam e são descartados: `virtual_stock.updated` (~2.000/dia, dispara com reserva
  de venda) e `stock.*` (lançamentos físicos). O payload real NÃO está documentado (a página oficial não mostra)
  e hoje não guardamos nenhum.

## PARTE A — executar agora

### Item 3 + 2: tabela nova, com TODOS os produtos, a partir dos espelhos locais
**Backend (Programador)** — novo `api/produtos_lista.php` (GET, só leitura, portão `produtos`,
`session_write_close()`), servido 100% pelos dois SQLite, sem rede:
- Uma linha por produto (pai). A base é a UNIÃO de:
  - raízes do Bling (`bling_produtos`, com variações agregadas);
  - pais da LI sem par no Bling, pelo critério `produto_nome_parece_principal()`, que exclui "(sem nome)".
- Colunas: `id` (LI e/ou Bling), `nome`, `sku`, `imagem` (LI), `ativo` (LI; na falta, a situação do Bling),
  `estoque` (soma do virtual das variações no espelho do Bling), `preco` (faixa ou valor, como no 300),
  `variacoes`, `alinhamento` (`'ok'`, `'parcial'`, `'so_li'`, `'so_bling'`, reusando
  `produtos_alinhamento_resolver`) e `recente` (o maior id, para ordenar).
- Parâmetros: `q` (busca por nome/SKU), `filtro` (`todos`, `ativos`, `inativos`, `sem_estoque`,
  `desalinhados`), `ordem` (`recente` padrão, `nome`, `estoque`, `preco`, `ativo`) + `dir`, `pagina`,
  `por_pagina`. A paginação é no servidor e a resposta traz o total. Na aba "Todos" são ~3.400 linhas, então
  nada de mandar tudo para o navegador.
- Frescor: `estoque_atualizado_em` do espelho, para o aviso na tela.

Testes com banco sintético, registrados no `testes.yml`:
- cada filtro;
- ordem padrão por id decrescente;
- desalinhado visível com `filtro=desalinhados`;
- variação solta nunca vira linha.

Mutantes: ordem padrão por nome; filtro de ativos ignorado.

**Front (FrontEnd Designer)** — a página Produtos troca a lista da LI ao vivo por essa tabela:
- Cabeçalhos com `sortableTh`/`bindSort`: Produto, Estoque, Preço, Situação, "Mais recente". Dica de uso igual
  à de Clientes & Vendas.
- Filtros em chips no topo: **Todos · Ativos · Inativos · Sem estoque · Desalinhados**. O padrão é "Ativos"
  com a ordem "mais recentes primeiro"; confirmar esse padrão com o Loponte, que disse "por padrão sempre as
  mais recentes primeiro".
- **Item 2:** o que o Plano 302 escondia continua fora da vista padrão, mas agora aparece no chip
  **Desalinhados** e na aba **Inativos**. Cada linha desalinhada ganha uma etiqueta discreta ("só na Loja
  Integrada", "só no Bling", "tamanhos faltando"). O aviso "N ocultos" vira atalho para esse chip.
- Linha clicável abre a MESMA ficha de hoje (estoque/preço ao vivo, Editar produto). Nada muda na ficha nem no
  modal.
- Celular: tabela com colunas prioritárias (miniatura + nome + estoque), no padrão do Plano 289.

Validação (Planejador): bancada com cópia de produção. Checar:
- "Ativos" abre em menos de 1 s;
- a POLO FEMININA PRETA aparece em "Desalinhados";
- um inativo antigo aparece em "Inativos";
- a ordem padrão traz a FREEDOM, que é recente, antes dos produtos antigos;
- 0 escritas.

## PARTE B — proposta técnica (para o Loponte aprovar)

### Item 1: "um número só" de estoque
**Restrição real do Bling:** só o FÍSICO é gravável (balanço). O VIRTUAL é sempre `físico − reservas de pedidos
não baixados`, calculado pelo Bling. Medido na METANOIA: 19 peças presas em pedidos "Em aberto" dos donos, e
16 pedidos somam R$ 54 mil.

**Proposta:**
1. Em todo lugar (lista, ficha, modal), mostrar só **"Estoque" = o virtual**, o mesmo número do Bling e da LI.
   A coluna "Físico" sai da tela.
2. Ao editar, a pessoa digita o **estoque que quer ver** (N). O servidor lê AO VIVO físico e virtual daquele
   SKU, calcula `reservas = físico − virtual` e grava o balanço `físico = N + reservas`. Resultado: o virtual,
   que é o número que o Loponte vê no Bling e no site, fica exatamente N.
3. Se `reservas > 0`, a confirmação diz em uma linha: "3 peças estão reservadas em pedidos em aberto — o Bling
   fica com 3 a mais guardadas para eles". Sem jargão de físico/virtual.
4. Estampa de composição: segue o Plano 303 (troca para estoque próprio na primeira vez) e depois a mesma
   conta.
5. Janela de corrida: entre a leitura e o balanço (menos de 1 s), uma reserva nova pode entrar e o virtual final
   fica em N−1. Depois de gravar, a tela relê e mostra o número real. Se diferir, avisa "entrou um pedido
   agora; o estoque ficou X".

**Alternativa rejeitada:** gravar o N direto no físico (o que o modal faz hoje). O site passaria a mostrar
`N − reservas`, e é exatamente a confusão que o Loponte relatou.

**Pergunta ao Loponte:** as reservas dos pedidos "Em aberto" dos donos (hoje R$ 54 mil) são peças que ainda
estão na prateleira? Se já saíram, o certo é dar baixa nesses pedidos no Bling. A proposta funciona dos dois
jeitos, mas isso decide se o número "reservado" é real.

### Item 4: espelho local sempre fresco (carregamento rápido)
A Parte A já faz a lista carregar só do banco local, com resposta em milissegundos. Isso resolve a velocidade.
O que falta é **frescor do estoque**, porque hoje o refresh completo só acontece com mais de 6 h. Proposta em
3 passos:
1. **Sonda de 24 h (precisa de OK, é deploy em produção):** o `webhook_bling.php` passa a guardar os primeiros
   ~200 payloads crus de `stock.*`, `virtual_stock.*` e `product.*` numa tabela `webhook_amostras`, com teto e
   sem PII (evento de estoque não tem cliente). Depois lemos o formato REAL. Mesma lição do webhook da LI e do
   pedido magro: o que chega difere do documentado. A sonda é removida em seguida.
2. **Atualização incremental:** cada `stock.*`/`virtual_stock.*` só ENFILEIRA o id do produto (tabela
   `bling_estoque_pendente`, sem GET dentro do webhook, porque o Bling exige resposta em até 5 s). Um
   processamento com freio de 1 min, no mesmo padrão da cutucada do financeiro, pega até 100 ids e faz UM
   `GET /estoques/saldos?idsProdutos[..]` por lote, atualizando `bling_produtos.estoque`. São ~2.000
   eventos/dia, mas com lote e dedupe viram poucas dezenas de chamadas. Se o payload já trouxer o saldo, nem
   o GET é preciso; a sonda decide.
3. **Rede de segurança:** o refresh completo de 6 h continua, para pegar evento perdido. A tela mostra
   "estoque atualizado há X min".

Custo e risco: tudo no servidor que já recebe o webhook, sem Mac e sem cron novo. Se o webhook cair, o pior
caso é o de hoje (6 h).

## Ordem de execução
1. Parte A (304-A): backend `produtos_lista` → front da tabela → validação → merge.
2. Aprovação da Parte B → sonda de 24 h (se aprovada) → 304-B (estoque único) e 304-C (espelho incremental).

## Estado em 28/09 (orquestração)
- 304-A NO AR (#169). 304-B em PR draft #168, CI verde, aguardando a prova real no Bling. Varredura #155
  rebaseada sobre o 304-A (draft, CI verde).
- **Sonda no ar desde 28/09 17:56 BRT (#167)** — os 3 dias anteriores ela ficou só no PR, sem deploy.
- **Resultado parcial (28/09 18:14):** `virtual_stock.updated` JÁ TRAZ O SALDO — `data.produto.id`,
  `saldoFisicoTotal`, `saldoVirtualTotal`, `vinculoComplexo` e `depositos[{id, saldoFisico, saldoVirtual}]`.
  O 304-C não precisa de `GET /estoques/saldos` para esse evento: grava o virtual direto no espelho (com
  dedupe pelo `eventId` e sem regredir por `date`). Um pedido (65355) gerou 60 eventos em 3 s, vários com o
  mesmo 40/36 (estampas sobre a mesma lisa). O teto de 60 do `virtual_stock` lotou nessa rajada.
- Ainda sem amostra de `stock.*` e `product.*`: ler a tabela `webhook_amostras` de novo depois de
  29/09 18h, então remover a sonda junto com o 304-C.
