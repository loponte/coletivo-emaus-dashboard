# Planos de Implementação — Dashboard Emaús

Gerados pela skill `improve` em 2026-06-26, contra o commit `1c127b8` (branch
`main`). Cada plano é **auto-contido**: um executor sem o contexto desta sessão
deve conseguir rodar lendo só o arquivo do plano + o repo. Leia o plano inteiro
antes de começar, honre as STOP conditions e atualize sua linha de status ao fim.

> **Modo de operação**: a skill `improve` é só conselheira — estes planos NÃO
> tocaram o código-fonte. A implementação é feita por outro agente/modelo (ou pelo
> `improve execute <plano>`), em branch isolado.

## 🔄 Reconciliação 2026-07-07 (curador — "o que ainda não fizemos + o que atualizar")

Pedido do operador (07-07): *"quais planos passados não fizemos ainda? … se tiver algo
que eu falei nos planos seguintes que seja mais atualizado, temos que atualizar."*
Cruzei o **código real do `main`** (commit `de7ae3e`) contra este índice — que estava com
**drift** — e contra o que foi pedido em planos mais recentes. **Nenhum código foi tocado.**

### Drift corrigido (o índice dizia errado)
- **Lote 07-06 (047→053) JÁ ESTÁ no `main`** — não "aguardando merge" (git: `b464932`…`6dceb16`).
- **037 está 100% DONE** — a Parte B (blindagem de sessão) está viva em `web/inc/auth.php:15-34`
  (aplica `SESSION_PATH`, cria o dir, loga falha citando o Plano 037). Não é "não mergeado".
- **044 está DONE como artefato** — `automation/com.emaus.dashboard.daily.plist` (`RunAtLoad`) +
  `run_daily.sh` no main. Pendência é só OPERACIONAL (`launchctl load`); roda só a COLETA, o
  **deploy segue manual** (billing do Actions bloqueado).
- **040 e 046 estão no main** (040 não é mais "falta merge").

### Decisão nova (07-07)
- **031 (Criar pedido) → REJECTED.** O operador confirmou: o painel é **espelho 100% leitura**;
  pedidos criam-se só na própria LI. Coerente com 051/032/041. A sub-aba "Criar" some do Plano 030.

### Os planos que REALMENTE faltam (verificados no código, não no índice)
| Plano | Estado real | O que planos SEGUINTES já mudaram nele (aplicar ao executar) |
|---|---|---|
| **029** Clientes ao vivo | placeholder "em breve" (`app-gestao.js:161`) | Navegação virou **Seções na sidebar** (052) + **papéis** (047). Proxy não libera `cliente` → usa snapshot (já previsto). Helper de ordenação ainda não existe → cria como planejado |
| **030** Vendas listar | placeholder (`app-gestao.js:162`) | Idem 029. `pedido` **liberado** no proxy → ao vivo OK. **Sem sub-aba "Criar"** (031 REJECTED). Depende do helper do 029 |
| **031** Criar pedido | ausente | **REJECTED** (07-07) |
| **033** Metas de venda | ausente | — |
| **034** Ações + "Ignorar" | ausente | — |
| **035** Estoque guia de ação | ausente | **Reescopar p/ LEITURA**: o 051 tornou produto/estoque read-only; a escrita morre, sobram os sinais (parado→conteúdo, validade, mínimo) |
| **036** retenção/bombaram/30-40s | **quase todo feito** | Retenção (`pct_watched`) e "bombaram" já corrigidos no main. **Só falta padronizar 30-40s.** Fazer junto do 042 |
| **038** consolidar + cortar infladas | ausente (2 páginas) | O "cortar infladas" é só de tela — o **045 corrige o número por baixo**. 038 antes, 045 depois. Respeitar RBAC (047: `social` vê só Tráfego×Vendas) |
| **039** período no header | parcial (falta o núcleo) | **Reusar o 048** (5 presets + De/Até já provados no Tráfego×Vendas). Orgânico ainda só tem 3 presets (7/30/90). Reafirmado 07-06 |
| **042** top-5 + Monoflow | ausente (ainda `[:3]` em `analyze.py:291,294`) | Mesmo arquivo do 036 → fazer juntos |
| **045** separar real×impulsionado no dado | ausente (é spike) | Valor 🟠; completa o 038; começa por spike de API |
| **020** helper de tag compartilhado | não portado (pills inline) | minor (refactor de reuso) |
| **023** gráfico por-conteúdo | não portado (miniaturas só em cards) | minor |

**Não fazer:** **032** (SUPERSEDED pelo 051) · **041** (BLOCKED — painel não altera preço) · **031** (REJECTED 07-07).

### Ordem sugerida a partir daqui
1. **Gestão ao vivo (leitura):** 029 → 030 (fecha a aposentadoria da `loja.php`).
2. **Conteúdo (1 arquivo, `analyze.py`):** 036 (só o 30-40s) + 042 juntos.
3. **Orgânico/Anúncios:** 039 (reusa 048) → 038 → 045 (spike).
4. **Backlog:** 033, 034, 035 (reescopado), 020/023 (minor).

---

## 🔄 Reconciliação 2026-07-03 (Planejamento Consolidado 30/06 + 02/07)

Fonte nova: `Planejamento Consolidado - Atualizado.md` (funde as reuniões de 30/06 e
02/07 — feedback do Jacob Jun + direções do Tom no carro). Reconciliado contra o estado
**real** do `main` (não do README, que tinha drift).

### O que mudou de status (drift corrigido)
- **025 e 026** estavam como `TODO` mas **shiparam DIRETO no main** (Gestão com abas
  Estoque/Produtos/Criar, editor de produto, toggle ativo/inativo, Excluir soft-delete).
  → marcados **DONE**.
- **027, 028** já estavam DONE **e mergeados** no main.
- **4 worktrees `advisor/*` estão OBSOLETAS** (`019`, `020`, `024`, `loja-front-021-022`):
  o `main` avançou muito além delas (ficha v3, editor de gestão, dados novos). Auditoria:
  - `019` (cancelados no collector) → equivalente **já no main** (`loja_analyze.py` trata cancelados).
  - `024` (proxy LI read/write) → `api/loja_proxy.php` + `api/loja_write.php` **já no main** (dry-run→confirm).
  - `021/022` (tags/chips de pedidos e clientes) → pills de situação/filtros **já no main** (`app-loja.js`).
  - `020` (helper de tag+tooltip **compartilhado**) → **NÃO** foi pro main como helper reusável (as pills viraram inline).
  - `023` (gráfico **por-conteúdo**, 1 barra = 1 vídeo/anúncio) → **NÃO está no main** (não implementado de fato).
  - **Ação**: confirmar item a item, depois **podar as 4 branches/worktrees** (limpeza). Só `020`-helper e `023` têm trabalho real não-portado — decidir se re-derivar.

### Mapa: Planejamento Consolidado → planos
| Item do plano consolidado | Prioridade nova | Plano(s) | Estado real |
|---|---|---|---|
| ✅ Estúdio oculto, GA4, Linktree, banner, Manychat, persona-IA descartada, API 1×/dia, Ficha | — | 016/027, 012 | Concluídos (fora ou dentro do código) |
| 🔴 1. Vendas & Clientes redondos | P0 | 029, 030, 033 | TODO (base do bot) |
| 🔴 2. Unificar Loja na Gestão | P0 | 028 | **DONE/merged**; falta "levar alterações pendentes da LI" |
| 🔴 3. Consolidar Orgânico+Anúncios + cortar métricas infladas | P0 | **NOVO 038** | a fazer (Jacob) |
| 🔴 4. UX período padrão (7/14/30/60/90 + calendário no header) + cache | P1 | **NOVO 039** (estende 004/005/015) | a fazer |
| 🔴 5. API 1×/dia | — | 027 | **DONE/merged** |
| 🟠 6. Ações Pendentes + botão Ignorar | P1 | 034 | TODO |
| 🟢 7. Cruzar GA4 × estoque/vendas (muito visto, pouco vendido) | P1 | **NOVO 040** | **DONE** (aba Tráfego×Vendas na Gestão, cross 214/30d calibrado, headless no daily pronto; falta merge p/ main) |
| 🟠 8. Preço & estoque (precificação, sazonais, mínimo, parado, validade, faxina) | P1 | 032, 035 + **NOVO 041** (Gerenciar Preços + filtro sazonal) | parcialmente novo |
| 🟠 9. Conteúdo (5 maiores retenções, Monoflow 70/20/10, 30–40s, fix retenção/bombaram) | P1 | 036 + **NOVO 042** (top-5 retenção + Monoflow) | 036 TODO; resto novo |
| 🟡 10. Ficha (tag, cor, infantil, DTF) | — | 012 | Concluída (v3 no ar) |
| 🟡 11–14 (provador, Notion, Enterprise, enviar p/ Jacob) | 🟡/futuro | fora do código agora | avaliação/ops |
| 🟢 15–18 (bot WhatsApp, Shopify, infra, cupom/influencer) | futuro | 016 prepara o bot | visão |
| 🔴 **Auth: desconexão da sessão** (não está no doc, mas era bloqueio real) | **P0** | **037** | **SERVIDOR CORRIGIDO 2026-07-03** ✅ (causa: `public_html/inc/painel-config.php` fantasma sem SESSION_PATH sombreava o home → sessão ia pro dir do cPanel, limpo pelo cron). Falta só a blindagem no `bootstrap.php` (Parte B) |

### Planos NOVOS propostos (a confirmar com o operador antes de detalhar)
- **037** — Auth: parar a desconexão da sessão + diagnóstico visível. **JÁ ESCRITO.**
- **038** — Consolidar Orgânico+Anúncios numa visão só + cortar métricas infladas
  (tira impulsionadas/comentários/compartilhamentos; mantém curtidas/salvamentos/retenção;
  corta segmentação manual; parâmetro ~3% engajamento *a confirmar*).
- **039** — UX de período unificado: seletor 7/14/30/60/90 + calendário **no header geral**
  (vale toda a navegação), mínimo de 7 dias sempre visível, cache das métricas de crescimento.
- **040** — GA4 no painel: tráfego por produto cruzado com conversão → "muito visto/pouco
  vendido" e o inverso (merece verba). Depende de acesso GA4 (já liberado).
- **041** — Gerenciar Preços (monitorar/ajustar precificação) + filtro de produtos sazonais
  (compõe com 032/035).
- **042** — Conteúdo: lista top-5 retenção + mix Monoflow 70/20/10 (compõe com 036).

### Autocontenção (pedido do operador 2026-07-03)
- Único acoplamento do dashboard a arquivos **fora** da pasta: o collector lê
  `../claude-instagram/.env` como **fallback** de credenciais do Instagram. Mas
  `dashboard/collector/.env` **já tem** `INSTAGRAM_ACCESS_TOKEN`/`INSTAGRAM_BUSINESS_ID`
  e **tem precedência** (`33a885d`). → tornar o dashboard 100% autossuficiente = garantir
  o token IG **fresco** no `collector/.env` (o de `claude-instagram/.env` está expirado —
  pendência aberta do Plano 027) e remover a dependência do caminho externo no código.
  Coberto por **NOVO 043** (pequeno). **Não** mover `claude-instagram/` (é ferramenta própria).

---

## 🔄 Lote 2026-07-06 (pedidos do operador 06/07 + complemento do Jacob) — AGUARDANDO APROVAÇÃO

Gerados contra o commit `3f5299d`. Fonte: mensagem do operador (06/07) + print do
GA4 com o "nível categoria" do Jacob Jun. **Nenhum código foi tocado** — só planos.

### Mapa: pedido → plano
| Pedido do operador | Plano | Observação |
|---|---|---|
| Membro "social media" (Orgânico + Anúncios + só Tráfego×Vendas) e membro vendo só o Orgânico; clicar na fotinho volta pra home | **047** | papel novo `social`; `membro` ganha Orgânico; chip/logo viram link |
| Tráfego×Vendas com 7/14/30/60/90 lá em cima "igual Anúncios" + por data; tirar a faixa "de onde vem"; não está responsivo no celular | **048** | canais saem só da UI (o dado fica p/ o 045); intervalo custom é client-side (série diária GA4 + pedidos da Loja) |
| "Um nível acima: categoria" (oversized/slimfit/street/boxsized/masculino/feminino/outlet) | **049** | categorias da LI + fallback por nome; buckets não-exclusivos |
| Clicar no produto do Tráfego×Vendas e ver estoque por variação ao vivo, sem alterar | **050** | reusa o componente read-only do 051 |
| Tirar a aba Estoque; Produtos vira espelho em tempo real, sem criar/editar/mudar estoque | **051** | remove UI de escrita + TRAVA o backend (`loja_write.php`); absorve a faxina do 032 |
| Gestão sem "Seções" na sidebar (feio); abas vão pra lá | **052** | sidebar no desktop; pills compactas no mobile |
| Ficha: prioridade no topo (e na ficha), fluxo corte→estamparia→costura→arremate→estoque→entrega ticável por ficha, banco guardando tudo; lista com as 5 últimas + abrir todas | **053** | colunas novas no SQLite (`prioridade/processo/status`) + visão "Produção" |
| Orgânico com métricas 7/14/30/60/90 lá em cima | **039** (já escrito) | reafirmado 2026-07-06 — sem plano novo |

### Consequências no que já existia
- **032 → SUPERSEDED**: o "ao vivo + faxina" foi absorvido pelo **051** (que inverte a
  premissa: em vez de escrita ao vivo, espelho somente-leitura).
- **041 (Gerenciar Preços) → BLOCKED**: escreve preço na LI — conflita com a decisão
  "o painel não altera nada do produto" (2026-07-06). Reativar exige decisão explícita.
- **025/026**: continuam DONE (history), mas a PARTE DE ESCRITA (editor, criar, toggle,
  excluir, ajuste de estoque) é **revertida pelo 051**.
- **031 (criar pedido)**: NÃO é afetado — a decisão cobre produto/estoque; pedido é outra
  escrita (o gate do 051 é por lista de ações).
- **035**: segue TODO, mas releia após o 051 (os "guias de ação" continuam fazendo
  sentido como leitura; qualquer escrita que ele propunha morre).
- **040**: segue DONE; ganhou adendo apontando 048/049/050 como evoluções.

### Ordem recomendada do lote (todos tocam `app-gestao.js`, exceto 053)
**051 → 052 → 047 → 048 → 049 → 050**, com **053** (Fichas) e **039** (Orgânico)
em paralelo a qualquer momento (arquivos disjuntos). Não execute dois planos do
trilho da Gestão em paralelo.

### Decisões assumidas (confirmar na aprovação)
1. **Trava de escrita no backend** (051): as 5 ações de produto do `loja_write.php`
   passam a responder 403 para TODOS os papéis (não só some da UI). Reversível.
2. **Papel `social` recebe leitura do proxy da Loja** (047) — necessário pro
   drill-down de variações; é leitura, a escrita continua bloqueada.
3. **Prioridade da ficha = nível** (Urgente/Alta/Normal), não fila arrastável (053).
4. **Categorias não-exclusivas** (049): um produto conta em mais de um bucket.
5. **Intervalo custom do Tráfego×Vendas** limita-se aos ~90d da série diária do GA4 (048).

---

## Ordem de execução & status

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|-------|--------|------------|---------|------------|--------|
| 001 | Provedor Claude (primário) + Gemini (fallback) | P1 | M | — | DONE |
| 002 | Datas em pt-BR (dd/mm/yyyy) no front | P2 | S | — | DONE |
| 003 | Coleta 3× ao dia | P1 | S | — | DONE |
| 004 | Filtro 7/30/90 atualiza TODAS as seções | P1 | M | 001 | DONE (Anúncios por_janela fica p/ 005) |
| 005 | Filtro de calendário na aba Anúncios | P2 | M | — | DONE-código (ativa/testa com token Meta novo) |
| 006 | Criativos/campanhas clicáveis → Meta Business | P2 | S | — | DONE (links de campanha ativam c/ token novo) |
| 007 | 15 recomendações por aba, impacto alto | P2 | S | 001 (idealmente 004) | DONE |
| 008 | Roteiros via Claude (tom de voz, gancho, vídeo curto) | P2 | M | 001 | DONE (roteiros regeneram em collect completo) |
| 009 | Itens da Loja clicáveis → painel Loja Integrada | P3 | M | — | DONE (URLs app.lojaintegrada.com.br/painel) |
| 010 | Aba Clientes: filtros (atacado/varejo/inativo) + paginação | P2 | L | — | DONE (forma "Motoboy" confirmada; 1145 clientes) |
| 011 | Exportar Clientes (filtro atual) para Excel | P3 | S | 010 | DONE |
| 012 | Ficha v2: trocar placa A4 + recalibrar coordenadas + fix "X pra fora" | P1 | M | — | DONE (placa limpa + coords do PSD via Playwright; falta validar logado) |
| 013 | Loja: seção "Pedidos" + filtros completos (estilo LI) + fix atacado/motoboy | P1 | L | — | DONE (1258 pedidos, campos 100%; falta validar logado) |
| 014 | Loja: filtro de data custom (De/Até) recalcula KPIs + "o que mais sai" | P1 | M | 013 | DONE (hand-check bate; ranking receita real via subtotal) |
| 015 | Orgânico/Anúncios: filtro de data custom sobre séries diárias | P2 | M | — | DONE (hand-check bate; rankings/IA seguem na janela) |
| 016 | Prompt caching na API Claude (baratear Sonnet 4.6; reusável p/ bot WhatsApp) | P2 | S/M | — | DONE (_VOZ_CACHE em `_call_claude`, **TTL 1h**). MEDIDO em prod 2026-06-29: Orgânico→Anúncios são ~7min apart → 5min expirava (leu=0); 1h pega o hit. No site é ~neutro ($), só 1 leitura/gravação; economia real é o bot |
| 017 | Aba Studio no site (editor de carrossel client-side, mini-Canva Emaús) | P2 | XL | — | DONE (Fases 1+2: render fiel, 9 slides, 3 presets, 9-pt+nudge, véu cor/intensidade, blur, crop, fundo, camadas/opacidade, ícones aspas/cruz, export PNG/ZIP — validado Playwright; falta validar logado) |
| 018 | Anúncios: análise profunda data-driven + estrutura na Meta (preview, NÃO publica) | P1 | XL | — | DONE (escopo revisto 2026-06-29: Fase 2 = botão "Ver estrutura na Meta" mostra campanha→conjunto→criativo→anúncio via dry-run; SEM publicação. Publish live removido da UI; endpoint segue dry-run por padrão) |
| 019 | Loja/collector: incluir pedidos CANCELADOS + enriquecer pagamento (id transação, bandeira) + flags de status | P1 | M | — | DONE (executado+revisado em worktree `advisor/019-loja-cancelados-pagamento`; spike confirmou campos `transacao_id`/`bandeira`/`forma_pagamento.codigo`; 1479 pedidos, 214 cancelados; `pagamento_pago` sempre None — API não tem booleano `pago`. Aguardando merge) |
| 020 | UI compartilhada: tags coloridas por status + tooltip que abre no toque (celular) | P1 | S/M | — | DONE (executado+revisado em worktree, branch `advisor/020-shared-tags-tooltip`, commit 1a84dc6; aguardando merge) |
| 021 | Pedidos: tags (situação/envio/pagamento) + bandeira/id transação + itens completos no toque + chips (pagos/faturados/cancelados/separação) | P1 | L | 019, 020 | DONE (executado+revisado em worktree `advisor/loja-front-021-022`, commit 00078f5; "pago" derivado da situação pois API não tem booleano. Aguardando merge) |
| 022 | Clientes: tags coloridas (ativo/inativo/varejo/atacado) + inclui quem só cancelou + filtros por status | P1 | L | 019, 020 | DONE (executado+revisado em worktree `advisor/loja-front-021-022`, commit 439b3dd; aguardando merge) |
| 023 | Orgânico/Anúncios: gráfico por-conteúdo (1 barra = 1 vídeo/anúncio) + tooltip com miniatura no hover/toque | P2 | M | — | DONE (executado+revisado em worktree `advisor/loja-front-021-022`, commit 763c5dc; 1 REVISE: removido escape duplo da campanha. Tooltip do Chart.js precisa de validação no navegador. Aguardando merge) |
| 024 | Proxy PHP da Loja Integrada: leitura ao vivo + escrita dry-run→confirm + spike de acesso de escrita | P2 | L | — | CÓDIGO DONE (worktree `advisor/024-proxy-loja`, commit 0cab70e; 1 REVISE: guard anti-traversal no proxy). ⚠️ ATIVAÇÃO PENDENTE (operador): chaves no painel-config + deploy + **spike num produto-teste** — o spike decide se 025/026 destravam |
| 025 | Página "Gestão Loja" (abas) + aba Estoque: adicionar/remover sincronizando na LI | P2 | L | 024, (020) | DONE (shipada DIRETO no main, não via worktree: `b61d98d`+editor `a52103b..63b34e0`; `web/gestao.php`+`app-gestao.js` 687 linhas com abas Estoque/Produtos/Criar; write via `api/loja_write.php` dry-run→confirm) |
| 026 | Abas Produtos (ativo/inativo + toggle + filtros) e Criar produto, sincronizando na LI | P2 | L | 024, 025 | DONE (shipada DIRETO no main: abas Produtos+Criar em `app-gestao.js`; toggle ativo/inativo; botão Excluir soft-delete `dd9a69f`. Reconciliado 2026-07-03) |
| 027 | Atualização diária gera a IA no Claude Code (Max); Actions vira data-only (`--no-ai`, 1×/dia) | P1 | L | — | DONE (executado+revisado em worktree `advisor/027-ia-claude-code-max`, commits 67b2992..8428aed; revisor re-rodou os done criteria: API path **byte-idêntico**, `--apply-ai` valida schema e aborta sem gravar, `daily.yml` sem chave/1×dia/`--no-ai`, deploy.yml intacto. **MERGED no main @8428aed (2026-07-01)**. ✅ "onde o token vive" resolvido pelo **Plano 043**: `collector/.env` (chave `INSTAGRAM_ACCESS_TOKEN`) — token local confirmado FRESCO 2026-07-03 (`ig_api.profile()`=coletivo_emaus). ⚠️ operador ainda deve manter o **secret `INSTAGRAM_ACCESS_TOKEN` do GitHub Actions** em dia para a coleta diária) |
| 028 | Unificar "Loja Integrada" dentro da "Gestão" — shell de abas (Clientes principal + Vendas) | P1 | M | — | DONE (executado+revisado em worktree `advisor/028-unificar-loja-gestao`, commits fd3913b+5476856; revisão adversarial 3 lentes/19 checks limpos: 2 achados corrigidos — gate somente-leitura pro `analitico` no funil `postWrite` + aba Criar oculta, e copy de papéis em `admin.php:94/136`; 6 achados refutados. Testado localmente pelo operador (login dev + LI ao vivo). **MERGED no main @5476856 (2026-07-01)**) |
| 029 | Aba Clientes ao vivo: Top 20/Atacado/Inativos + ordenação por coluna + fix motoboy | P1 | L | 028, 020, 022 | TODO |
| 030 | Aba Vendas: "Listar pedidos" ao vivo + ordenação por coluna | P1 | L | 028, 029, 021 | TODO |
| 031 | Aba Vendas: "Criar pedido" gravando na LI (preview→confirma→grava) | P2 | L | 030, 024 | **REJECTED** (decisão do operador 2026-07-07: painel é espelho 100% leitura; pedidos criam-se só na própria LI. Coerente com 051/032/041. A sub-aba "Criar" do Plano 030 é removida) |
| 032 | Estoque e Produtos carregando AO VIVO + faxina de dados (sem nome/teste) | P2 | M | 024, 025, 026 | **SUPERSEDED** (absorvido pelo 051 — espelho read-only, 2026-07-06) |
| 033 | Sistema de Metas de Venda: cards pré-gerados (histórico 4 anos + estoque, semanal, ações→tarefas) | P2 | L | 027, 019 | TODO |
| 034 | Ações Pendentes: corrigir atualização + botão Ignorar + "Ações ignoradas" (30d, restaurar) | P2 | M | 028 | TODO |
| 035 | Estoque como guia de ação: data entrada/reposição, estoque mínimo, parado→conteúdo, validade | P3 | M | 032, 034 | TODO |
| 036 | Orgânico/Anúncios: corrigir "Retenção de vídeo" e "conteúdos que bombaram" + padronizar 30–40s | P3 | M | 027 | TODO |
| 037 | Auth: parar desconexão de sessão (HostGator) + blindar bootstrap + diagnóstico | P0 | S | — | **DONE 2026-07-07** ✅ (servidor corrigido 07-03; **Parte B TAMBÉM no main**: blindagem defensiva em `web/inc/auth.php:15-34` — aplica `SESSION_PATH`, cria o dir se preciso, e loga falha em `PRIV_DIR/session_path_error.log` citando o Plano 037. O índice anterior dizia "não mergeado" — drift corrigido na varredura 07-07) |
| 038 | Consolidar Orgânico+Anúncios numa visão + cortar métricas infladas | P0 | L | — | TODO (plano escrito 2026-07-03) |
| 039 | UX período: 7/14/30/60/90 + calendário no header geral + cache + mín 7 dias | P1 | M | 004,005,015 | TODO (plano escrito 2026-07-03) |
| 040 | GA4 no painel: tráfego×conversão (muito visto/pouco vendido) | P1 | L | — | **DONE** (2026-07-03; ga4_api+ga4_analyze+run_ga4, cross real 214/30d, join por apelido 94,6%, calibrado por percentil-rank+score, aba Tráfego×Vendas na Gestão, headless no daily.yml + secrets sincronizados; **MERGED no main** — Plano 040 v2 fechou estoque no cross, `f7d2ba1`) |
| 041 | Gerenciar Preços (update_produto) + filtro de sazonais | P1 | L | 032,035 | **BLOCKED** (decisão 2026-07-06: painel não altera produto/preço — reativar só com decisão explícita) |
| 042 | Conteúdo: top-5 retenção (subir `[:3]`→`[:5]`) + mix Monoflow 70/20/10 | P1 | M | 036 | TODO (plano escrito 2026-07-03) |
| 043 | Autossuficiência: collector/.env única fonte + token IG fresco | P1 | S | — | **MERGED no main** (2026-07-03); operador: atualizar secret IG no Actions |
| 044 | Agendar o painel no boot do Mac (PR #1, outro agente) | P2 | S | 045 | **DONE (artefato) 2026-07-07** — `automation/com.emaus.dashboard.daily.plist` (`RunAtLoad` + ~06:30) + `automation/run_daily.sh` (renova token IG + roda o collector) estão no main. Pendência OPERACIONAL: confirmar `launchctl load` na máquina. ⚠️ roda só a COLETA; o **deploy segue manual** (billing do Actions bloqueado) |
| 045 | Separar orgânico REAL × impulsionado cru × anúncio cru NO DADO (spike) | 🟠 alta valor | L | 038 | TODO (importante p/ operador 2026-07-03: dado real por fonte; após 038; começa por spike de API) |
| 046 | Centralizar segredos: collector/.env única fonte → sync p/ Actions + servidor | P1 | M | — | **DONE 2026-07-03** (opção A). `collector/.env` = fonte única (12 segredos); `sync_secrets.py --apply` → 10 secrets no Actions; workflow `sync-config` patchou o servidor (5 chaves, php-l+health OK). Editar segredo = 1 lugar + 1 comando + 1 workflow |
| 047 | Papéis: Social Media (Orgânico+Anúncios+só Tráfego×Vendas), Membro vê Orgânico, foto→home | P1 | M | — (coordenar c/ 048–052) | **DONE** (executado+revisado 2026-07-06; branch `worktree-agent-a1dbb134306a49c65` = 051+052+047 empilhados, commits `e37ed3f..bffe5a8`; matriz de papéis validada via curl+Playwright com usuários reais; `app-admin.js` tinha mapa de papéis hardcoded — corrigido conforme previsto no plano. **MERGED no main 2026-07-06** (`e37ed3f..bffe5a8`)) |
| 048 | Tráfego×Vendas: períodos 7/14/30/60/90 + intervalo por data + sem faixa de canais + mobile | P1 | L | 052, 040 | **DONE** (executado 2026-07-06; collector com janelas 14d/60d + série diária `daily` restrita ao cross de 90d; front com 5 presets + De/Até client-side replicando `_cross_window`, faixa "de onde vem" removida, links da loja com `www`, mobile validado a 390px sem estouro horizontal via Playwright com sessão real. Sem credencial GA4 local — não validado com coleta real; operador deve rodar `collect.py --only-ga4 --no-ai` e conferir `jq '.windows\|keys'`/`.daily\|length`/tamanho do JSON antes do deploy. **MERGED no main 2026-07-06** (`f4d7762`)) |
| 049 | Tráfego×Vendas: visão por CATEGORIA (oversized/slimfit/street/boxsized/masc/fem/outlet) | P1 | M | 048 | **DONE** (executado+confirmado com dados reais 2026-07-06; collector: `fetch_catalog` grava `cats` (ids de categoria, já vem na LISTA `produto/`, sem GET extra) + `fetch_categorias()` cacheia a árvore; `ga4_analyze` resolve id→bucket com ancestrais + fallback por nome/slug (`cats_fonte`), agregado `categorias` não-exclusivo por janela. Front: cards de categoria em `drawTrafego()` entre o período e os quadrantes, clique filtra quadrantes+tabela (`GA4_CAT`), botão "Todas" limpa, nota de não-exclusividade, funciona também no modo intervalo custom (048). Validado via Playwright (1280px e 390px, sem estouro). Coleta real rodada (`collect.py --only-loja --only-ga4 --no-ai`): **7 buckets** na janela 30d (masculino 194 produtos/39.159 visitas, outlet 80/23.796, oversized 79/15.157, boxsized 15/11.407, feminino 52/10.062, slimfit 44/5.548, street 17/2.528), só **2,9%** do cross sem bucket (1 produto via fallback por nome) — bem abaixo do teto de 30%. `node --check`/`import loja_api, ga4_analyze` OK) |
| 050 | Tráfego×Vendas: clique no produto → estoque por variação ao vivo (read-only) | P2 | S | 051, 048, 047 | **DONE** (executado 2026-07-06; chevron nos quadrantes e na tabela "Todos", reusa `varTableRO`/`produtoPorSku`/`fetchVariacoes` do 051, cache `TRAF_VARS` por produto/sessão. Validado ao vivo via Playwright com sessão real (admin) e o proxy da Loja em produção: expandiu grade real de 2 produtos (tamanhos/SKU/estoque/status), confirmado 0 chamadas novas ao reabrir (cache), zero `postWrite` novo. Fix de overflow mobile: `min-w-0` nos cards do grid (a tabela de variação sem isso estourava a largura em 390px — corrigido e reconferido). **MERGED no main 2026-07-06** (`5179ded`)) |
| 051 | Produtos = ESPELHO somente-leitura; saem Estoque/Criar/edição; trava no backend; faxina | P1 | L | — (PRIMEIRO do lote) | **DONE** (executado+revisado 2026-07-06; worktree `worktree-agent-a3d7cb6c2bd2b2bdb`, commits `b464932..d100121`; validado ao vivo com sessão real: gate 403 nas 5 ações + auditoria, 4 abas, variações read-only via `varTableRO`, paginação com meta, faxina jq=0. **MERGED no main 2026-07-06** (`b464932..d100121`)) |
| 052 | Gestão: abas viram "Seções" na sidebar (desktop) + pills compactas no mobile | P2 | S | 051 | **DONE** (executado+revisado 2026-07-06; branch `worktree-agent-a68c17d4072a5f686` = 051+052 empilhados, commit `00165aa`; validado com Playwright logado em 1280px e 390px. **MERGED no main 2026-07-06**) |
| 053 | Ficha: prioridade + processos (corte→…→entrega) ticáveis + 5 últimas + abrir todas | P1 | L | — (independente) | **DONE** (executado+revisado 2026-07-06; branch `worktree-agent-a9461cdf8f8193c8f`, commits `644c3af..bdd4c47`; 1 REVISE na revisão: save sem prioridade gravava 0 — corrigido e verificado. Selo impresso RESOLVIDO (decisão do operador 06/07: margem branca inferior — banda y∈[3350,3495] medida por pixel-scan; commit `b7a82ff`, render conferido: Urgente/Alta imprimem `● PRIORIDADE: …`, Normal não imprime). **MERGED no main 2026-07-06** (`644c3af..bdd4c47`, `b7a82ff`)) |

Status: TODO | IN PROGRESS | DONE | BLOCKED (com motivo) | REJECTED (com motivo).

> **Reconciliação de planos 2026-07-03 (curador):** 037-B + 043 **MERGED no main** e no ar
> (auth resolvido, verificado). Planos 038/044/045 do PR #1 (outro agente) trazidos e
> unificados aqui — 038 ganhou a nota de escopo (não confundir com 045); 045 teve a
> prioridade de VALOR subida (🟢→🟠) por decisão do operador (dado real por fonte é central
> p/ o gerenciador de ads). **Poda de worktrees:** `advisor/019` e `advisor/024` removidas
> (100% na main). `advisor/020` (helper de tag compartilhado) e `advisor/loja-front-021-022`
> (gráfico por-conteúdo 023) **mantidas** — têm trabalho NÃO-portado. ✅ Verificado: as tags
> **coloridas** de Clientes/Pedidos (atacado/varejo/inativo/situação/motoboy) **estão vivas
> na main** (`app-loja.js` 324/370-372/497-498) — podar não as perde.

## Pendências operacionais (pós-deploy) — 2026-06-29

Não são planos de código; são ações que ficam abertas até o deploy/produção:

- ~~Rotacionar a chave Resend em `dashboard/.painel-config.php:35`~~ — **dispensado pelo
  operador (2026-06-29)**: o config é de dev/local, só ele teve e tem acesso à máquina.
  Mantido como nota: é o config de DEV; o de produção fica acima do docroot, fora do git.
- [ ] **Confirmar o hit de prompt caching (016)**: no 1º collect COMPLETO em produção,
  checar o log `[cache] criou=… leu=…` (Orgânico grava o prefixo `_VOZ_CACHE`, Anúncios lê
  dentro da TTL de 1h). Se `leu=0` sempre, o prefixo não está byte-idêntico entre chamadas.

## Lote 2026-06-29 (improve deep — pedido do operador)

Gerados contra o commit `58c0c3e`. Causas-raiz investigadas no código + dados reais
(não de memória). Ordem e dependências:

1. **012 (Ficha)** — independente, isolado, bug visível. ⚠️ tarefa VISUAL:
   recalibrar coordenadas exige servir a página e olhar a pré-visualização.
2. **013 (Pedidos+filtros)** — destrava 014. Corrige de verdade o "motoboy": a
   heurística `atacado=motoboy` pega só **1 cliente de 1.139** (confirmado nos
   dados); a solução é o filtro de PEDIDOS por forma de envio.
3. **014 (data custom Loja)** — depende de 013 (usa `LOJA.pedidos[]` cru). Caso-de-
   uso das "camisetas da Copa" (análise por intervalo exato).
4. **015 (data custom Orgânico/Anúncios)** — independente; limitado a ~90 dias de
   série diária (drill-down por post/anúncio fica como evolução do collector).
5. **016 (prompt caching)** — independente; baixa custo de input e prepara o bloco
   de contexto cacheado p/ o futuro bot de WhatsApp.

### Achados (2026-06-29)

- **"Motoboy" não é sinal de atacado**: 7 pedidos / 1 cliente. Decisão de 26/06
  (atacado = motoboy) não cola nos dados → trocada por filtro de pedidos real (013).
- **Campos de pedido sondados ao vivo na API LI**: email, CEP, forma_envio,
  forma_pagamento (`pagamentos[]`), rastreamento (`envios[].objeto`), cupom,
  utm_campaign, situação, SKU — todos coletáveis do detalhe do pedido.
- **Data custom** viável client-side onde há dado cru — Loja (pedidos), Orgânico
  (`windows.90d.daily` ~57d), Anúncios (`windows.90d.trend` ~76d). IA segue por
  janela 7/30/90 (não roda por intervalo arbitrário sem custo por chamada).
- **Placa v2** `ficha_walk_2026v2_plate.png` é 2480×3508 (vs 2469×3503); layout
  redesenhado (etiquetas em coluna única) → recalibrar todas as coordenadas.

## Lote 2026-06-30 (improve deep — pedido do operador)

Gerados contra o commit `2a467ba`. Causas-raiz investigadas no código + dados reais (não de
memória): `loja_analyze.py` exclui cancelados em 3 lugares; `loja_api.py` é somente-leitura;
gráficos de orgânico/anúncios são por-dia (dado por-conteúdo só em cards); `forma_pagamento` é
coletado mas id da transação/bandeira são descartados no slim.

**Ordem e dependências:**

1. **019 (collector: cancelados + pagamento)** — fundação de dados. Destrava 021 e 022.
2. **020 (UI compartilhada: tags + tooltip mobile)** — fundação de UI. Independente; destrava 021/022.
3. **021 (Pedidos)** e **022 (Clientes)** — dependem de 019+020. Podem ir em paralelo.
4. **023 (gráfico por-conteúdo)** — independente dos demais. Pode ir a qualquer momento.
5. **024 (proxy LI read/write + spike)** — fundação de ESCRITA. ⚠️ escreve em produção.
   O **spike** (Step 5) decide o futuro de 025/026: se a LI recusar escrita (401/403/405),
   marque 025/026 como **BLOCKED** e fique só com a leitura ao vivo.
6. **025 (aba Estoque)** e **026 (abas Produtos/Criar)** — dependem de 024 (e 025 do shell de abas).

### Decisões tomadas com o operador (2026-06-30)

- **Sincronização em tempo real** = **arquitetura híbrida** (confirmado): snapshot 3×/dia para os
  agregados pesados + **proxy PHP** (`api/loja_proxy.php` leitura ao vivo, `api/loja_write.php`
  escrita) para coisas pontuais e toda escrita. "Só API, não precisa do Claude" — correto.
- **Escrita na loja de produção** = **preview → confirma → grava** (espelha `api/ads_publish.php`:
  dry-run por padrão, papel admin/loja, log de auditoria). Decisão do operador.
- **Acesso de escrita da LI** = **não confirmado** → Plano 024 inclui spike obrigatório antes de
  liberar 025/026.
- **"Qual vídeo/anúncio no gráfico"** = **gráfico novo por-conteúdo** (1 barra = 1 vídeo/anúncio),
  tooltip com miniatura no hover/toque (Plano 023).
- **Cancelados**: entram nas listas de Pedidos e Clientes (com flag), mas **nunca** em receita/KPIs
  /IA (cancelado não é venda) — invariante do Plano 019.

## Lote 2026-07-01 (improve deep — reunião 30/06 + direções do operador)

Gerados contra o commit `e4142c9`. Fonte: `plans/Planejamento — Painel, Vendas & Automação
(Reunião ...).md` + direções do operador. **Excluídos do markdown** (a pedido): parte 3
(virou o Plano 027), fluxo 6 (Estúdio já oculto; carrossel adiado), parte 9 (Ficha já
feita — v3 no ar), e toda a seção 🟢 futura (bot, Shopify, infra) — contexto, não escopo agora.

**Mapa reunião → plano:**
- Parte 3 (custo de API) → **027** (IA no Claude Code/Max; Actions data-only).
- Partes 1 + 2 (unificar; Vendas/Clientes redondos) → **028** (shell) + **029** (Clientes) + **030** (Vendas).
- Parte 4 (metas de venda) → **033**.
- Parte 5 (clientes + resgate, fix motoboy) → **029**.
- Parte 7 (ações pendentes + ignorar) → **034**.
- Parte 8 (estoque/produtos: ao vivo + faxina; guia de ação) → **032** + **035**.
- Parte 10 (orgânico/anúncios: retenção/bombaram + 30–40s) → **036**.
- Direção "criar pedido" → **031** (escrita já comprovada por `create_produto`).

**Ordem e dependências:**
1. **027** (IA local) — fundação de custo; independente; destrava 033/036. Roda já.
2. **028** (shell de abas na Gestão) — fundação estrutural; destrava 029/030/031/034.
3. **029** (Clientes) — cria o helper de **ordenação de coluna** reusável; destrava 030.
4. **030** (Vendas: listar) → **031** (Vendas: criar pedido, escrita).
5. **032** (estoque/produtos ao vivo + faxina) — independente de 029/030.
6. **033** (metas) depois de 027. **034** (ações) depois de 028. **035** depois de 032/034.
7. **036** depois de 027.

### Decisões tomadas com o operador (2026-07-01)

- **Atualização diária** = **IA no Claude Code (plano Max)** via skill manual `/painel-atualiza`;
  o **GitHub Actions vira data-only** (`collect.py --no-ai`, **1×/dia**, sem `ANTHROPIC_API_KEY`).
  Números sempre frescos mesmo com o Mac desligado; **API reservada para o bot** de WhatsApp
  (não estruturado agora). Descoberta que barateou o plano: `--no-ai` já separa dados (grátis)
  de IA (as 3 chamadas em `llm.generate/generate_loja/generate_ads`).
- **Loja Integrada some do menu**; tudo vai para a **Gestão**: Clientes (aba **principal**),
  Vendas (Listar + Criar pedido), Estoque, Produtos, Criar. **Sem** Nota fiscal, Relatórios
  nem Clientes dentro da aba Vendas (Clientes é aba própria).
- **Ordenação por coluna** (crescente/decrescente ao clicar no cabeçalho, ex. "Total") —
  helper novo (não existe hoje), criado no 029 e reusado no 030.
- **Criar pedido** = escrita na LI **confirmada** (o `create_produto` já grava em produção),
  então 031 é build real (não spike), com verificação do contrato de `POST pedido/`.
- **Metas** = opção "meta com o que temos + spike", histórico-alvo de **4 anos**; faturamento
  **só com pedidos pagos/aprovados** (nunca pendente/cancelado); **cards pré-gerados** (não chat).

## Ordem recomendada

1. **Fundação primeiro**: `001` (provedor Claude) destrava 004, 007, 008.
   `002` e `003` são independentes e rápidos — podem ir a qualquer momento.
2. **Depois de 001**: `004` (filtro atualiza tudo — resolve o bug relatado),
   depois `007` (recomendações) e `008` (roteiros).
3. **Anúncios**: `005` (calendário) e `006` (clicáveis) são independentes entre si.
4. **Loja/Clientes**: `010` (overhaul de clientes) primeiro; `011` (export)
   depende dele; `009` (links) compõe com 010 (reusa `cliente_id`).

## Notas de dependência

- **004 → 001**: a versão `por_janela` da IA usa `_call_ai` (provedor Claude). Em
  emergência, 004 funciona com o Gemini atual (`_call_gemini`).
- **007 → 001, idealmente 004**: as 15 recomendações vivem dentro de `por_janela`
  se 004 já landou; senão, na lista única atual.
- **008 → 001**: roteiros gerados pelo Claude.
- **011 → 010**: o export consome `clientesFiltrados()` criado no 010.
- **009 ⟂ 010**: independentes, mas ambos exibem `cliente_id` — façam juntos para
  reusar o link de cliente.

## Decisões tomadas com o operador (2026-06-26)

- **"Parte 6"** = a seção de **Recomendações de TODAS as abas** → 15 itens,
  priorizando impacto alto (Plano 007).
- **Atacado x varejo** = separado por **forma de entrega = motoboy** (Plano 010).
- **Links da Loja Integrada** = o executor **investiga a API e deriva** o padrão de
  URL do painel (Plano 009).
- **Chave do Claude**: padronizada em `ANTHROPIC_API_KEY` (em `collector/.env`
  local + secret no GitHub Actions). O **valor nunca aparece nos planos** — é
  colado na execução do Plano 001. ⚠️ A chave foi compartilhada em texto puro no
  chat desta sessão; **recomenda-se rotacioná-la** antes de colocar em produção.

## Comandos de verificação comuns (recon)

- Sintaxe Python: `cd collector && uv run python -c "import collect, gemini"`
- Rodar um bloco: `cd collector && uv run collect.py --only-loja` (ou `--only-ads`)
- Servir o front: `cd dashboard && python3 -m http.server 8099 --directory web`
- Sem suíte de testes formal no repo (verificado: `pyproject.toml` não tem
  `pytest`). Os planos usam checks `assert`/`grep`/inspeção de JSON no estilo
  lazy do projeto.

## Achados considerados e rejeitados

- **Coletar os 49k clientes do endpoint `cliente/`**: rejeitado por ora — caro e
  além do pedido; a lista derivada dos pedidos recentes (até 4000) cobre "quem
  comprou". Anotado como evolução futura no Plano 010.
- **Filtro de dias 100% arbitrário nos Anúncios via API ao vivo**: rejeitado por
  ora — exige proxy PHP expondo o token. Presets cobrem o uso prático (Plano 005);
  proxy ao vivo fica como evolução documentada.
- **AI por janela em 3 chamadas separadas**: rejeitado em favor de **1 chamada
  multi-janela** (mesmo custo, tudo atualiza) no Plano 004.
