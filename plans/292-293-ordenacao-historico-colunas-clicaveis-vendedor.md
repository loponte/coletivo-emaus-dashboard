# Planos 292 + 293 — Rodada 9: histórico ordenável, colunas clicáveis visíveis, permissões do Vendedor

Briefing: nota Maestri `BriefingRodada9-FiltrosCargos` (Loponte, 24/09/2026). Base: `main` @ 784b942.
Números conferidos com `git log --all | grep -oE "Plano 29[0-9]"` (último usado: 291).

## Recon (Planejador, com dado de PRODUÇÃO baixado por SFTP só-leitura em 24/09)

**Frente 1 — ordenação.** `api/clientes.php` (`?pedidos_de=`) já faz `ORDER BY p.data_criacao DESC` e o front
(`pedidosDoClienteHtml`, app-gestao.js ~1428) desenha na ordem recebida — não ordena pelo número.
No banco de produção, NENHUM cliente tem ordem textual ≠ ordem real por data (query de janela comparando
`ORDER BY data_criacao` × `ORDER BY julianday(substr(data_criacao,1,19))`: 0 clientes). O histórico do
Fernando (cliente 72247622) sai 72304 23/09 → B65183 14/09 → 72090 04/09 → B57492 22/09/2025 — correto.
Mas a coluna mistura 4 formatos: `api` `2013-11-24T11:26:57.781235`, `bling` `2026-09-14` (sem hora),
`seed`/`webhook` `2026-09-23T13:47:42`. Empate no mesmo dia depende do formato; e a memória registra que a
coluna mistura fuso. Hipótese mais provável para "bagunçado": os números alternam LI/Bling (72304, B65183,
72090) e parecem fora de ordem. Pedido ao Loponte: um cliente/print onde a ordem esteja errada.

**Frente 5 — Vendedor.** Todos os portões LIDOS liberam vendedor: `ACCESS['cadastro']`, `ACCESS['clientes']`,
`api/pedido_acoes.php:25` (`tem_papel admin/gestor/vendedor`, inclui `editar_cliente` e `editar`),
`PODE_ACOES_BLING` (app-gestao.js:1542, via `temPapel`), `pode_receita` (inclui vendedor).
Produção hoje NÃO tem nenhum usuário vendedor: o audit mostra que `adm@coletivoemaus.com` era
`vendedor,midia,ficha` e `lln.vinicios@gmail.com` era `vendedor,midia` até 24/09 12:00 UTC, quando o
Loponte os passou a `gestor` minutos depois de logarem — contorno. Então a falha é de RUNTIME e pode ser do
papel COMBINADO (midia junto). Só se acha rodando.

prompts-chat: 6 consultas (sortable table, data table UX, indicador de ordenação, RBAC…) — nada aplicável.

## Plano 292 — lógica (Programador) · branch `plano-292-historico-vendedor`

### T1 — Ordem do histórico robusta por data real
- SQL do `pedidos_de`: `ORDER BY julianday(substr(p.data_criacao,1,19)) DESC, p.data_criacao DESC, p.numero DESC`
  (normaliza microssegundos/sem-hora; desempate estável). Mesmo cuidado em qualquer outro SQL que liste
  pedidos de UM cliente (conferir `drawContato`/Sugestões-Leads, que usa o mesmo endpoint).
- Front: a ordenação padrão da tabela interna é "Data ↓" explícita (ver T2), com chave de data
  normalizada (`Date.parse` falha em `2026-09-14T13:47:42.781235` em alguns motores? — normalize para
  `YYYY-MM-DDTHH:MM:SS` antes). NUNCA `Number()` em `numero`.
- Teste com fixture misturando os 4 formatos no mesmo cliente + empate no mesmo dia; mutação.

### T2 — Cabeçalhos clicáveis na tabela interna (histórico do cliente)
- Colunas Pedido, Data, Situação, Total (Total só com VER_RECEITA) viram `sortableTh()` + `bindSort()`
  (app-shared.js:326/331), mesmo padrão da tabela externa. Ordenação LOCAL (a lista já está inteira no
  `CLI_PEDIDOS_CACHE`, sem refetch). Estado por tabela (um `{key,dir}` por cliente aberto ou um global
  do histórico — escolha e justifique), default `{key:'data', dir:-1}`.
- Chaves: `data` (normalizada), `numero` (canal primeiro? não — texto natural: separar prefixo "B" e
  comparar a parte numérica como número SÓ para ordenar, sem alterar o valor), `situacao` (alfabética,
  pt-BR `localeCompare`), `total` (`valor_total`).
- Vale nas DUAS telas que usam `pedidosDoClienteHtml` (Clientes & Vendas: tabela desktop + card mobile;
  Vendas: Sugestões/Leads via `drawContato`). O bind de clique no `th` NÃO pode disparar o toggle da
  linha do cliente (stopPropagation) e precisa sobreviver ao redesenho (`drawClientesTable` refaz o HTML).
- Teste DOM: clicar em Data alterna ↓/↑/limpa; ordenar por Pedido com "B65183" e "72304"; clicar no th
  não fecha o cliente. Mutação.

### T5 — Vendedor edita Cadastro de Cliente, Cadastro de Pedido e "Editar pedido"
1. **Reproduzir primeiro, na bancada** (receita: memória `bancada-local-para-verificar-em-navegador`;
   `~/.emaus-deploy/ferramentas/bancada-real.sh`), com sessão forjada para usuários de papel EXATAMENTE
   `vendedor`, `vendedor,midia` e `vendedor,midia,ficha` (os CSVs reais de produção). Para cada um,
   exercitar por HTTP real: `cadastro.php`; `api/cadastro.php` (GET ref, clientes, contato, produtos,
   lista; POST salvar cliente, salvar pedido/venda, remover, e o que for "editar" no Cadastro);
   `clientes.php`; `api/clientes.php` (lista, pedidos_de, detalhe_pedido); `api/pedido_acoes.php`
   (`?ref=1`, `editar_cliente`, `editar` — com Bling FALSO, como em deploy/test-pedido-acoes.sh).
   Tabela: papel × chamada × HTTP × corpo. Comparar com `gestor`.
2. Achar a causa (portão de papel, `__RECEITA`, `temPapel`, CSRF, `pode_*`, algo que olhe só o 1º papel,
   ou `midia` vencendo). Consertar mantendo restrito a admin/gestor só o que já é sensível (Financeiro,
   Gestão, usuários). Não liberar nada além de Cadastro/Clientes & Vendas/Vendas/Editar pedido.
3. Teste de regressão (estender `deploy/test-papeis-*.php` ou criar `deploy/test-papel-vendedor.sh`) que
   prova, para os 3 CSVs, 200 nas chamadas acima e 403 em Financeiro/Gestão/usuários. Mutação.
4. NADA de escrita no Bling real. Nada em produção. O Planejador valida no navegador logado como vendedor
   antes do merge.

### T6 — (decisão do Loponte, 24/09) travas claras e itens em pedido "Atendido"
Teste com a conta REAL da Julia (vendedor,midia,ficha) em produção: os cargos SOMAM, tudo habilitado. O que
parece "cargo" é regra de negócio: balcão nasce "Atendido" e a regra da Rodada 8 travava os itens; e
"Editar cadastro" não existia para cliente do site.
- **Itens:** liberar adicionar/alterar/remover itens em pedido "Atendido" SEM nota. Trava de itens fica só
  para: nota emitida, Cancelado (trava tudo, como hoje) e Entregue. Backend `bling_pedido_atualizar`
  (`inc/bling_client.php`, hoje `preg_match('/atendid|entregu/i')`) e front (`app-pedido-detalhe.js`, `soLeitura`)
  mudam JUNTOS. Testes existentes de "Atendido trava itens" passam a provar o contrário; mutação.
- **Mensagem no modal**, sempre que houver trava, dizendo QUAL e o que fazer: nota ("Pedido com nota fiscal
  emitida: só rastreio e observações podem mudar aqui."), Entregue ("Pedido entregue: os itens não podem
  mais mudar."), sem volume para rastreio (já existe). Cancelado continua com o botão desabilitado + motivo.
- **Cliente do site:** a ficha mostra "Editar cadastro" DESABILITADO com o motivo visível (texto ao lado ou
  abaixo, não só `title`): "Cliente do site: o cadastro vem da Loja Integrada — edite por lá." Hoje o botão
  some quando `cliente_id <= 900000000` (app-gestao.js ~262).
- O FrontEnd Designer revisa o visual do estado desabilitado e das mensagens depois do merge.

## Plano 293 — UI (FrontEnd Designer) · branch `plano-293-colunas-clicaveis`

### T3 — Mostrar que os cabeçalhos são clicáveis, em TODAS as tabelas ordenáveis
- Centralizar em `sortableTh()`/`bindSort()` (app-shared.js) + `theme.css`: ícone de ordenação neutro
  (lucide `arrow-up-down` ou ⇅) em toda coluna ordenável, que vira ↓/↑ na ativa; cor/sublinhado
  pontilhado no hover e no foco; `cursor-pointer`; `aria-sort` na coluna ativa; alvo ≥ 44px no mobile
  sem inflar a linha no desktop. Os dois temas.
- Dica curta acima de cada tabela ordenável: "Toque ou clique no nome da coluna para ordenar" (helper
  único, ex. `dicaOrdenarHtml()` em app-shared.js), discreta, sem poluir.
- MAPEAR todas as tabelas: `grep -n "sortableTh(" web/app-*.js` (app-gestao.js 20 usos, app-trafego-drawer.js
  4) e as que têm `<table` sem `sortableTh` — decidir caso a caso se viram ordenáveis (só onde fizer
  sentido e com dado inteiro no cliente) ou ficam como estão. Páginas: Clientes & Vendas, Vendas
  (Sugestões/Leads), Gestão (Financeiro), Produtos, Tráfego, Loja, Relatórios, Anúncios, Metas, Admin.
  Entregar a tabela do mapeamento.
- NÃO editar `pedidosDoClienteHtml` nem o bloco de permissões (são do 292). O resto de app-gestao.js
  pode, mas só na montagem de `<thead>` e na inserção da dica.
- Depois do merge do 292: passada de responsividade na tabela interna nova (360/390/768, card mobile).

## Ordem e integração
292 e 293 em paralelo, worktrees separados. Merge 292 → rebase 293 → passada mobile do FE no histórico.
Git Manager faz merges e acompanha o deploy (fluxo autorizado pelo Orquestrador na Rodada 8).
Verificação do Planejador antes de cada merge: testes + mutação + navegador logado como vendedor.
