# Planos de Implementação — Dashboard Emaús

Gerados pela skill `improve` em 2026-06-26, contra o commit `1c127b8` (branch
`main`). Cada plano é **auto-contido**: um executor sem o contexto desta sessão
deve conseguir rodar lendo só o arquivo do plano + o repo. Leia o plano inteiro
antes de começar, honre as STOP conditions e atualize sua linha de status ao fim.

> **Modo de operação**: a skill `improve` é só conselheira — estes planos NÃO
> tocaram o código-fonte. A implementação é feita por outro agente/modelo (ou pelo
> `improve execute <plano>`), em branch isolado.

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
| 025 | Página "Gestão Loja" (abas) + aba Estoque: adicionar/remover sincronizando na LI | P2 | L | 024, (020) | TODO |
| 026 | Abas Produtos (ativo/inativo + toggle + filtros) e Criar produto, sincronizando na LI | P2 | L | 024, 025 | TODO |

Status: TODO | IN PROGRESS | DONE | BLOCKED (com motivo) | REJECTED (com motivo).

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
