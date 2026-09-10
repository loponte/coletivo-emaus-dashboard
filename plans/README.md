# Planos de Implementação — Dashboard Emaús

Gerados pela skill `improve` em 2026-06-26, contra o commit `1c127b8` (branch
`main`). Cada plano é **auto-contido**: um executor sem o contexto desta sessão
deve conseguir rodar lendo só o arquivo do plano + o repo. Leia o plano inteiro
antes de começar, honre as STOP conditions e atualize sua linha de status ao fim.

> **Modo de operação**: a skill `improve` é só conselheira — estes planos NÃO
> tocaram o código-fonte. A implementação é feita por outro agente/modelo (ou pelo
> `improve execute <plano>`), em branch isolado.

## 🆕 LOTE 217-227 — Gestão, Tráfego×Vendas, Relatórios e Kanban (2026-08-12)

Escritos contra o commit `37250c4`. Origem: o operador mandou 14 pedidos em
texto corrido + 3 prints anotados, cobrindo Gestão, Tráfego×Vendas, Relatórios,
Metas, Processos e performance.

### Ordem de execução

| Plano | Título | P | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 217 | Tráfego: categorias encolhem, tabela de produtos abre e ordena | P1 | M | — | FEITO ✅ navegador: clicar em "Basicas" mostra os 6 produtos (era o bug B1); acordeão sobrevive ao redraw. Ajuste extra: cabeçalho numérico alinhado ao número |
| 218 | Relatórios ordenam clicando no cabeçalho (5 abas de uma vez) | P1 | S | — | FEITO ✅ navegador: Produtos ordena 39/48/68 com ↑↓ no cabeçalho |
| 221 | "Filtros por localização" encolhe e só carrega quando abre | P1 | S | — | FEITO ✅ navegador: nasce vazio, carrega os 5 estados só ao abrir |
| 220 | Top 20 vira Top 100 e espelha Clientes & Vendas | P1 | M | — | FEITO ✅ navegador: "Top 100 de varejo", nenhum resquício de "Top 20" na tela |
| 219 | Metas perde o "Top clientes" (duplicado da Gestão) | P2 | S | 220 (ordem) | FEITO ✅ navegador: a página não contém mais "Top clientes" |
| 222 | O quadradinho da LI vira a ficha do cliente (WhatsApp/e-mail) | P1 | M | — | FEITO ✅ navegador: o ícone abre o modal com WhatsApp/e-mail e NÃO expande a linha junto |
| 223 | Nova aba "Sugestões de WhatsApp" | P1 | L | **222** | FEITO ✅ navegador: aba na sidebar, ranqueada por valor, filtros de faixa, modal reusado |
| 224 | Nova aba "Leads" (Cancelados / Apenas Cadastro) | P1 | L | **222** | FEITO ✅ navegador + API: 28 leads, e quem cancelou MAS comprou fica fora |
| 225 | O estoque ao vivo da Loja para de demorar | P1 | M | — | FEITO ✅ N+1 do front FECHADO: as 2 leituras de cada variação saem juntas. Medido com fetch real, 7 variações: 3.933ms → 2.054ms, mesmas 14 requisições |
| 226 | O setor que bate a meta passa a ficha para o próximo | P2 | M | — | FEITO ✅ aviso do QR ENTREGUE — e o avanço automático **não disparava pelo QR** (ver abaixo). test-op-qr 22/22, 4 casos novos provados por mutação |
| 227 | As três tabelas fora do padrão adotam a fonte de Clientes | P3 | S | — | FEITO ✅ navegador: Processos e Administração com o cabeçalho no padrão |

Status: TODO | EM ANDAMENTO | FEITO | BLOQUEADO (com motivo) | REJEITADO (com motivo)

### 🔴 O que a verificação em navegador pegou (2026-08-13)

**O plano 226 estava inerte no caminho real.** A tela do QR chama `confirmar` ANTES
de `apontar`, e o `confirmar` marcava a etapa como `done` com qualquer quantidade —
então o avanço automático encontrava a etapa já concluída e a guarda de idempotência
devolvia `null`. Provado na tela: **1 peça de 39 fechava o Corte**, e a auditoria não
tinha nenhuma linha `op_avanco_auto`. O aviso do Passo 4 nunca apareceria.

Decisão do operador (2026-08-13): numa ficha **com grade**, confirmar registra a
passagem sem concluir; quem conclui é bater a meta. Duas saídas ficam abertas de
propósito — a etapa **final** continua concluindo na confirmação (sem isso a ficha
nunca fecharia) e a ficha **sem grade** também, porque nela não existe meta declarada.

Nenhum dos testes existentes cobria isso (as fixtures não tinham grade). Os 4 casos
novos em `test-op-qr.sh` foram provados por mutação: forçando `$conclui = true`,
4 checks caem — inclusive `avancou_para` voltando a `null`.

### Dependências que importam

- **222 antes de 223 e 224.** Os três mostram os mesmos dados de cliente; o 222
  cria o endpoint `?ficha=<id>` e o modal `abreFichaCliente()` que os outros
  dois reusam. Fazer fora de ordem significa escrever o mesmo componente três
  vezes — e três cópias divergem.
- **220 antes de 219** (recomendado, não obrigatório): assim nunca existe uma
  janela em que o operador fica sem nenhuma lista de "quem mais gastou".
- **217 e 227 não se cruzam**: o 217 corrige a fonte da tabela do Tráfego
  (`app-gestao.js`), o 227 corrige as demais (`app-painel.js`, `admin.php`).
- **223 e 224 tocam os mesmos 3 arquivos** (`roles.php`, `app-gestao.js`,
  `api/clientes.php`). Se forem executados em paralelo, vão conflitar — rode em
  sequência, ou dê worktrees isolados e reconcilie na integração.

### Os três defeitos com causa raiz medida (não são pedidos de feature)

| # | Sintoma relatado | Causa raiz, lida no código |
|---|---|---|
| B1 | "Clico em Básicas, cria o filtro mas não aparece nada, só o texto do produto de maior conversão" | A tabela com todos os produtos **já existe e já é filtrada** (`app-gestao.js:1183-1189`, `cross` filtrado por `inCat` na :1090) — mas está num `<details>` **sem `open`**, no rodapé. Os dois cards acima são listas **curadas** e ficam vazios numa subcategoria pequena. Nada estava faltando: estava fechado. |
| B2 | "Usar esse estilo de fonte, porque lá está em bold" | O `<th>` da tabela do Tráfego (`app-gestao.js:1186`) não declara peso, e o padrão do navegador para `<th>` é **bold**. As tabelas padronizadas usam `font-medium`. |
| B3 | "Lugares que abrem o estoque estão demorando muito" | `1 + 2N` chamadas à LI por produto expandido (7 tamanhos = **15**), em 3 camadas sequenciais, com `cache: 'no-store'` no front (`app-gestao.js:70`) **e** `Cache-Control: no-store` no proxy (`loja_proxy.php:6`), e `CURLOPT_TIMEOUT => 30` sem `CONNECTTIMEOUT` (`loja_client.php:22`). |

### Decisões do operador (2026-08-12)

1. **Kanban: avança e não volta.** Ao bater a meta a ficha vai para o próximo
   setor com 0; se corrigirem para menos depois, ela **permanece** lá. Motivo:
   ficha pulando sozinha entre colunas a cada correção de digitação é pior que
   uma correção manual ocasional.
2. **Leads = quem nunca converteu.** Cliente com pedido cancelado que **também**
   já comprou não entra — é cliente, e aparece em Clientes & Vendas. É o que
   mantém a lista acionável.
3. **Ordenação: manter os 3 estados** (1º decrescente → 2º crescente → 3º limpa),
   como a tabela de Clientes já faz. Não reduzir para 2.
4. **Top 100 continua histórico**, ignorando o filtro de período, com o aviso
   que já existe na tela.
5. **Sugestões de WhatsApp: lista ranqueada por valor + recência**, com filtro de
   faixa, **50 por página, sem teto**.

### Os números que moldaram os planos (medidos no banco em 2026-08-12)

Base: 49.324 clientes, 70.688 pedidos, 17.455 cancelados.

- **8.615** clientes sem nenhum pedido → aba Leads / "Apenas Cadastro"
- **5.223** clientes com pedido **só** cancelado → Leads / "Clientes Cancelados"
- **99,7%** dos clientes têm telefone e endereço no banco (49.154 de 49.324), e
  o telefone está **sem máscara** → o link `wa.me` é viável
- **34.465 de 35.486 compradores (97%) não compram há 90+ dias** → é por isso
  que a aba de Sugestões **ranqueia** em vez de só filtrar. A lista útil está
  entre 90 e 365 dias (~3.400 pessoas); acima de 2 anos são 26.054.
- Só **1 das 19 tabelas** do site tinha ordenação clicável, embora o helper
  (`app-shared.js:213-239`) já esteja carregado em todas as 10 páginas.
- **14 das 19 tabelas** já seguem o padrão de fonte de Clientes & Vendas.

### Armadilhas que os planos desarmam (verificadas uma a uma)

Cada critério de verificação foi **rodado contra o código atual** antes de
entrar no plano. Quatro estavam errados e teriam feito o executor estragar
código fora do escopo:

- `grep -c` conta **linhas**, não ocorrências: `sortableTh(` aparece 4 vezes em
  3 linhas. Onde a contagem importa, os planos mandam `grep -o … | wc -l`.
- `tracking-wider` existe em **3** lugares de `app-gestao.js` (só 1 é a tabela;
  2 são rótulos de Processos) e em **4** de `app-painel.js` (só 2 são
  cabeçalhos). Um critério "→ 0" teria mandado apagar código fora do escopo.
- `grep -c "tracking-wide"` casa `tracking-wide**r**` por substring — os planos
  usam `grep -cw`.
- O id `sec-top` existe em `index.php` e `app-organico.js` ("Top conteúdos" do
  Orgânico), sem relação com Metas — uma busca cruzada por ele faria o executor
  parar à toa.

### Validação feita depois de escrever (2026-08-12)

Os planos foram revalidados contra o código e o banco antes de ficarem prontos.
O que a validação mudou:

- **As queries de Leads e Sugestões foram escritas e MEDIDAS**, não só descritas.
  Ambas em **50 ms a quente** (3 execuções), com plano de execução limpo. As
  queries validadas estão **dentro dos planos 223 e 224** — o executor começa
  delas em vez de inventar.
- 🔴 **Um STOP condition meu estava perigoso**: eu mandava parar se
  `idx_pedidos_cancelado` aparecesse no `EXPLAIN QUERY PLAN`. Ele **aparece** na
  query de Sugestões — e ainda assim ela roda em 50 ms, porque está num
  CO-ROUTINE, não numa subquery correlacionada. O critério faria o executor
  parar à toa. Corrigido nos dois planos com a distinção explícita:
  **`CORRELATED` é o que importa, não o nome do índice.**
- **Baselines confirmados verdes** antes do plano 226 (o de maior risco):
  `test-etapas-da-ficha.sh` → 10/10, `test-conta-etapa.sh` → 14/14.
- 🔴 **"Todos os produtos" não é o catálogo inteiro.** O `cross` que alimenta a
  tabela do Tráfego tem corte de **`min_views: 30`** (medido em `ga4.json`:
  `cortes.min_views = 30`, 199 produtos, o menor com exatamente 30 visitas). Uma
  peça com 12 visitas **não aparece** — de propósito, porque conversão sobre 12
  visitas é ruído. O plano 217 foi corrigido para o rótulo dizer "com tráfego ·
  a partir de 30 visitas", senão o operador procuraria uma peça, não acharia, e
  concluiria que a tela quebrou. Isso importa mais agora que as Categorias
  nascem fechadas: o parágrafo que explicava o corte sai de vista.
- **Confirmado que as datas de Relatórios vêm em ISO** (`yyyy-mm-dd`, via
  `substr(data_criacao,1,10)` em `relatorios_loja.php:69,145-146`) — é o que
  torna válida a regra do plano 218 de ordenar pelo valor cru e nunca pelo
  texto já formatado por `dmy()`.
- 🔴 **O plano 227 estava inflado — e foi reduzido.** Eu supus que as três
  tabelas fora do padrão herdavam o **bold** do navegador. Verificado
  `<th>` por `<th>`: **as três já têm `font-medium`**
  (`app-painel.js:201-203` e `:344-346`, `admin.php:78-82`). **A única tabela
  realmente em negrito no site é a do Tráfego×Vendas**, e ela é do **plano 217**.
  O que sobra no 227 são divergências sutis — `tracking-wider` (0,05em) contra
  `tracking-wide` (0,025em) no Processos, e falta de
  `text-[11px] uppercase` no Admin. Continua valendo para o site ficar coerente,
  mas **não é** o "está em bold" do print, e o plano agora diz isso na abertura
  para ninguém executá-lo esperando aquilo. Os passos passaram a trazer o HTML
  exato de antes/depois, em vez de mandar o executor procurar.
- **Confirmado que `recorte=top` já devolve** `local_cidade`, `atacado`,
  `dias_sem_comprar` etc. — `$selectCols` é compartilhado entre a lista e o Top
  (`api/clientes.php:349`), só o `LIMIT` difere. Sem isso o plano 220 teria furo.

### Medições feitas durante a execução (2026-08-12)

- **Top 100 não custa mais que Top 20.** O STOP condition do plano 220 pedia
  medir; o executor não conseguiu (o `clientes.sqlite` real não existe dentro do
  worktree — é gitignored e vive no repo principal). Medido depois, contra a base
  de 49.324 clientes / 70.688 pedidos, **quente contra quente, 3 rodadas**:
  `LIMIT 20` → 0,125 s · `LIMIT 100` → **0,126 s**. Praticamente idênticos, e
  ~16× abaixo do teto de 2 s. Faz sentido: o CTE agrega tudo antes e o `LIMIT` só
  decide quantas linhas voltam.
  ⚠️ A primeira leitura a frio deu 0,327 s — se alguém medir uma vez só, vai
  concluir errado. Meça sempre quente contra quente neste banco.
  ⚠️ Medição no banco do Mac; produção tem o índice composto do plano 203, que
  chega por webhook e não por deploy. Vale reconferir lá depois do deploy.
- **As queries de Leads e Sugestões** (planos 224 e 223) foram medidas antes de
  escrever os planos: 5.223 e 34.464 linhas, ambas em ~50 ms a quente.

### O que NÃO foi coberto

- `web/app-loja.js` tem tabela de clientes própria (linha 444+) com o mesmo tipo
  de link para a Loja Integrada. Ficou fora do 222 de propósito — se o operador
  quiser lá também, é plano novo.
- A grade de tamanhos da Ficha (`ficha.php:226`, `app-ficha.js:403`) mantém o
  estilo próprio: é dimensionada para **impressão**, com testes próprios.
- A regra de atacado (`ATACADO_MIN_PECAS_PEDIDO = 10`) **não muda** no 220 — ela
  passa a ser **exibida**. Se, com a coluna à vista, o operador concluir que a
  regra precisa mudar, é decisão nova.
- A coluna Estoque continua vindo de `produtos.estoque_quantidade`, que é
  "estoque na última edição do catálogo" e **não desconta venda**. Não foi
  "consertada" de propósito — ver a nota de manutenção do 217.

## 🆕 LOTE 212-216 — Processos, Ficha e a gramática da quantidade (2026-08-11)

Escritos contra o commit `6b7ace3`. Origem: o operador mandou 6 prints com anotações
sobre a tela **Processos** (`web/painel.php`), a **Ficha Técnica** e a tela do **QR**.

### As duas decisões que ele tomou nesta sessão

1. **A data de entrega passa a mandar na ordem das fichas; a prioridade desempata.**
   Isso **inverte** a decisão de 2026-07-21 ("urgente sempre no topo, em toda lista de
   ficha"), que está escrita em `web/api/producao.php:277-280`. O motivo veio de um print:
   uma ficha de prioridade Normal com entrega **17/07** (a mais atrasada de todas) aparecia
   na 9ª linha, abaixo de fichas com entrega 17/08, só por não ser Urgente.
   Vale nos três lugares: Pedidos em aberto, Mapa da produção (plano 213) e aba Produção
   da Ficha (plano 214).
2. **Saem os dois cards** marcados com "remover" no print: *Produção por setor* e
   *Tempo médio por setor* — na tela **Processos** apenas. Os mesmos números continuam na
   aba **Gestão → Processos**, que é outra tela e não foi tocada.

### Os três defeitos com causa raiz medida (não são pedidos de feature)

| # | Sintoma relatado | Causa raiz, lida no código |
|---|---|---|
| B1 | Clicar numa ficha salva com a aba Produção aberta "não faz nada" | `loadFicha()` (`web/app-ficha.js:600`) nunca chama `setMode('ficha')`. A ficha É carregada — em `#ficha-pane`, que está `hidden`. |
| B2 | A Referência da ficha anterior fica no campo da ficha nova | `loadFicha` chama `resetState(false)` (`:605`), e o `false` pula justamente as linhas 1207-1211 que limpam o DOM. Os `.ov` (o papel) SÃO limpos — daí "não vai pro papel, mas o campo fica preenchido". **Atinge 10 campos**, inclusive `data_entrega`. `applyPayload()` (`:168`) tem o mesmo defeito. |
| B3 | No QR, digitar 5 sobre o 0 vira "50" | `web/op.php:209` usa `value="${salvo[c] || 0}"` — um `value` de verdade, não placeholder. Num campo estreito, no celular, o toque cai antes do dígito. |

### A armadilha que o plano 216 existe para desarmar

O modal "Ajustar quantidade" mostra `atual 0` numa ficha que todas as outras telas mostram
como **21 de 21**: desde o plano 210 a presunção *"etapa concluída sem lançar tamanho = fez
o que a ficha pede"* (`conta_da_etapa()`, `web/inc/etapas.php:83`) vale em todo lugar —
**menos** nesse modal, que lê o número cru.

Ao consertar isso, aparece um risco que não está óbvio: a presunção **cai** assim que
existir um único tamanho lançado. Se o modal pré-preencher com a grade e o operador mudar
**um** tamanho, os outros passam a valer 0 e a ficha cai de **"21 de 21" para "3 de 21"**,
em todas as telas, sem erro nenhum. O plano 216 grava a grade inteira e zera o balde `-1`
junto — e traz o teste que prova que a operação é neutra no número.

### Ordem de execução & status — lote 212-216

| Plano | Título | Prio | Esforço | Risco | Depende de | Status |
|---|---|---|---|---|---|---|
| 212 | Processos: "Hoje", dois cards a menos e meta total | P1 | M | MED | — | **DONE** (2026-08-11, `advisor/212-processos-hoje-e-meta-total`, `ed71424`) |
| 213 | A data de entrega manda nas listas e no kanban | P1 | M | MED | 212 ✅ | **DONE** (2026-08-11, `advisor/213-entrega-manda`, `13661db`) |
| 214 | Ficha: troca de aba, campo fantasma e ordem por entrega | P1 | S | MED | — | **DONE** (2026-08-11, `advisor/214-ficha-aba-campo-e-ordem`, commit `aaed51c`) |
| 215 | O zero do QR some ao tocar no campo | P1 | S | MED | — | **DONE** (2026-08-11, `advisor/215-zero-do-qr`, commit `43af718`) |
| 216 | "Ajustar quantidade" passa a ser o número, não o delta | P2 | M | **HIGH** | 214 ✅ | **DONE** (2026-08-11, `advisor/216-ajuste-absoluto`, `e197b85`) |

### Execução do 214 e do 215 — o que foi provado, e como (2026-08-11)

Executados por agentes separados, cada um em worktree isolado a partir de `6b7ace3`;
revisados e re-verificados pelo autor dos planos. **Os dois APROVADOS.**

Escopo conferido por `diff -rq` de `web/` e `deploy/` inteiros contra a base:
o 214 mudou **só** `web/app-ficha.js`; o 215, **só** `web/op.php` +
`deploy/test-op-por-tamanho.mjs`. Nada fora do declarado.

Suítes re-rodadas pelo revisor (não confiando no relatório do executor):
`test-etapas-da-ficha.sh` 10/10 · `test-tamanhos-16.sh` 18/18 · `test-ficha-delete.php` OK ·
`test-op-qr.sh` 14/14 · `test-op-por-tamanho.mjs` exit 0 com a asserção nova ·
`php -l` e `node --check` limpos.

**A conferência de navegador que os planos exigiam foi FEITA** — nenhum dos dois executores
conseguiu (falta `painel-config.php`), então o revisor montou uma bancada: config e sqlite
sintéticos + sessão de admin forjada + `php -S`, no mesmo molde de
`deploy/test-ficha-delete.php`, com um *router script* fora do repositório só para entregar
o cookie de sessão (que é HttpOnly, e por isso o JS não consegue forjar).

Cada defeito foi **capturado no código sem correção antes** e reconferido depois, no MESMO
banco — sem o "antes", o "depois" não prova nada:

| Prova | Sem correção | Com correção |
|---|---|---|
| Clicar ficha salva na aba Produção | `ficha-pane` continua `hidden`, mas o status já diz "Ficha carregada" | troca para a aba Ficha ✓ (pelos **dois** pontos de entrada: barra lateral e modal "Todas as fichas") |
| Carregar ficha COM ref/DTF e depois uma SEM | `ref` = `REFERENCIA-EXCLUSIVA-DA-F1`, `dtf` = `true` (fantasmas) | `ref` = `''`, `dtf` = `false` ✓ |
| Voltar para a ficha que TEM ref | — | os valores reaparecem ✓ (não limpou demais) |
| Ordem da aba Produção | B (10/09) → C (sem data) → **A (10/08, atrasada) por último** | **A → B → C** ✓ |
| "Nova ficha" | — | tudo vazio, `data` = hoje ✓ (o `fillToday()` ficou dentro do `if`) |
| `painel.php` com o app-ficha.js carregado | — | carrega e o preview do kanban abre, console limpo ✓ (guarda do `setMode`) |
| Célula "0" do QR: focar e digitar 5 | campo continua "0" → sai **"50"** | campo esvazia → sai **"5"**, rodapé "+5", e o 5 permanece ✓ |
| Tocar célula "0" e desistir | — | volta a "0", rodapé "sem alteração" ✓ |
| Célula com 12 peças gravadas | — | **não** esvazia ao focar ✓ (é o que impede o delta −12) |
| Apagar o 12 à mão | — | rodapé "−12" e campo volta a "0" ✓ (correção para baixo continua possível) |

### Execução do 212 e do 216 — o que foi provado (2026-08-11)

Onda paralela: 212 partiu de `origin/main`; 216 partiu de `advisor/214` **+** `advisor/215`
(os dois editam `deploy/test-op-por-tamanho.mjs`; mesclar antes evita conflito depois).
**Os dois APROVADOS.**

Escopo por `diff -rq` de `web/` e `deploy/` inteiros. O 212 mudou os 4 arquivos declarados e
**nada** em `web/app-gestao.js`; o diff de `web/api/producao.php` é **só adições**, com o
acumulador **fora** do `if ($entrega)` — a STOP condition do plano. O 216 mudou os 4 dele, e
o bloco `action === 'ajustar'` de `web/api/ficha.php` ficou intacto (só a linha do `json_out`).

Suítes re-rodadas pelo revisor: `test-conta-etapa.sh` **14/14** · `test-processos-colunas.sh`
10/10 · `test-ficha-delete.php` OK · `test-etapas-da-ficha.sh` 10/10 · `test-tamanhos-16.sh`
18/18 · `test-op-por-tamanho.mjs` exit 0 · `php -l` e `node --check` limpos.

**Bancada de navegador (15 provas):**

| 212 — Processos | Resultado |
|---|---|
| Ordem dos chips | `Hoje · 7 dias · 14 dias · 30 dias · Personalizado` ✓ |
| Clicar "Hoje" | pede `de=<hoje>&ate=<hoje>` ✓ (sem ramo novo em `panRange`) |
| Os dois cards | sumiram ✓ |
| "Meta total" | denominador **42** em toda linha = o KPI "42 peças em 3 fichas" ✓ |
| Ressalva do período | trocar para "Hoje" **não** move KPI, Meta nem Mapa ✓ (só o gráfico de evolução) |
| API | `por_setor`, `gargalos` e `total` continuam na resposta ✓ |

| 216 — Ajustar quantidade | Resultado |
|---|---|
| Caso normal (F3) | campos mostram o gravado (2 e 1), sem texto de delta ✓ |
| Mudar 2 → 5 | "1 ajuste salvo", `feito.costura` 3 → **6** (+3, não +5) ✓ |
| Campo depois de salvar | mostra `5`, não esvazia ✓ |
| Caso presumido (F1) | aviso âmbar, células com a **grade** (3 cada, não 0), Total (QR) travado ✓ |
| Salvar sem mexer | "Nada mudou" e o banco **byte a byte idêntico** ✓ |
| **Mudar UM tamanho** | grava os **7** (`[5,3,3,3,3,3,3]`), `feito.corte` = **23** — **sem colapso** ✓ |
| **Presumido com resíduo (F2)** | balde `-1` zerado; total 14 → **16** (o +2 digitado). Seria **21** sem zerar ✓ |

As duas linhas em negrito são as armadilhas ⚠️4 e ⚠️5 do plano 216, provadas desarmadas em
banco real — não por teste-espelho.

### Execução do 213 e a VERIFICAÇÃO DA COMBINAÇÃO (2026-08-11) — lote fechado

**213 APROVADO** (`advisor/213-entrega-manda`, `13661db`, partindo de `advisor/212`).
Escopo: os 3 arquivos declarados; o comparador das concluídas (`usort($concluidas, ...)`)
ficou intocado, como o plano exigia. `test-processos-colunas.sh` **13/13** com as 3
asserções novas, `test-conta-etapa.sh` 14/14.

O executor fez, por conta própria, o **teste de mutação** da asserção de ordem: reverteu o
comparador, viu 2 dos 13 checks ficarem vermelhos (`abertos[0]` deu `B` em vez de `A`),
restaurou e conferiu byte a byte. É a diferença entre um teste que roda e um teste que afirma.

Bancada, 8/8: três abas com contagem e rolagem própria · **todas** as fichas (bate com o KPI)
· primeira linha é a Normal atrasada · aba Atrasadas só com o selo vermelho · aba Concluídas
com cabeçalho "Concluída em" (provado com ficha concluída semeada, não pelo estado vazio) ·
preview abre em qualquer aba · card do kanban com "atrasada · entrega 10/08/2026" · e a ordem
**dentro** da coluna Corte: entrega de ontem antes da ficha sem data.

⚠️ **Ponto de atenção que o revisor checou**: `let PAN_ABA` (linha 260) é declarado DEPOIS de
`drawAbertos()` (linha 178), que o usa — *temporal dead zone*, exatamente o tipo de erro que
`node --check` não pega e que já mordeu este repositório. É seguro **porque `boot()` está na
linha 362**, no fim do arquivo: a declaração executa muito antes da primeira chamada.
**Se alguém mover `boot()` para cima, isso quebra.**

#### A combinação das duas trilhas foi verificada — não só os planos separados

Aprovar 213 e 216 isolados **não é** aprovar os dois juntos (168+169 passaram sozinhos e
deram 3 defeitos combinados). Então:

- **Zero sobreposição de arquivos** entre as trilhas — conflito textual é impossível.
  Trilha A: `producao.php`, `app-painel.js`, `app-shared.js`, `test-conta-etapa.sh`,
  `test-processos-colunas.sh`. Trilha B: `app-ficha.js`, `op.php`, `api/ficha.php`,
  `ficha.php`, `test-op-por-tamanho.mjs`.
- Árvore integrada montada e **suíte completa verde**: 13/13 · 14/14 · 10/10 · 18/18 · 14/14
  · `test-op-por-tamanho.mjs` exit 0 · `test-ficha-delete.php` OK.
- **A superfície de interação real foi testada**: `painel.php` carrega os DOIS JS (o
  `app-painel.js` do 213 e o `app-ficha.js` do 214/216, por causa do preview). Na árvore
  integrada, o preview abre pela lista nova do 213 e desenha a folha — e a Ficha mantém troca
  de aba, campo limpo, ordem por entrega e o modal presumido. Console limpo nas duas telas.

**Ordem de merge** (as branches são encadeadas; duas bastam):
`git merge advisor/213-entrega-manda` traz 212+213; `git merge advisor/216-ajuste-absoluto`
traz 214+215+216.

### ⚠️ Um critério MEU que era insatisfazível (achado pelo executor do 212)

O plano 212 pedia `grep -cF 'feito_setor' web/api/producao.php` → **≥ 2**, e o mesmo para
`por_setor`. Os dois são impossíveis: as variáveis PHP são **camelCase** (`$feitoSetor`,
`$porSetor`) e a string snake_case só aparece uma vez, na chave do JSON. Provado: em
`6b7ace3`, **antes de qualquer mudança**, `grep -cF 'por_setor'` já devolvia **1**.

O executor **recusou renomear a variável** para fazer o contador bater e reportou o problema.
Foi a decisão certa — critério ruim empurra executor a estragar código pelo número, e isso já
aconteceu neste repositório. Critérios corrigidos no plano.

⚠️ **Uma armadilha de método, registrada porque quase virou veredicto errado**: a primeira
sonda usou `elemento.focus()` por JS e o campo **não** esvaziou — parecia que a correção do
215 tinha falhado. Não tinha: o documento não estava em foco, então o evento `focus` nunca
disparou. Com um **clique real** (`computer left_click`) o campo esvaziou na hora. Sonda que
não interage de verdade pode reprovar código correto — e, pior, aprovar código errado por
asserção trivialmente verdadeira.

**Dependências são de arquivo, não de lógica.** Duas trilhas independentes, que podem correr
em paralelo entre si mas **não** internamente:

- **Trilha A (Processos)**: `212 → 213` — os dois editam `web/app-painel.js` e
  `web/api/producao.php`.
- **Trilha B (Ficha/QR)**: `214 → 216` — os dois editam `web/app-ficha.js`.
- **215** é solto: só toca `web/op.php`. Pode entrar a qualquer momento.

### Ressalvas honestas deste lote

- **Nenhum destes planos tem teste automatizado que prove o comportamento de tela.** O
  repositório não tem harness de JS de navegador, e `deploy/test-op-por-tamanho.mjs` é um
  **espelho** das funções puras — ele prova aritmética, não o DOM. Por isso **todos** os
  cinco planos têm um passo de conferência no navegador marcado como obrigatório, com os
  itens listados um a um. Executor que pular esse passo não entregou o plano.
- **O seletor de período move MENOS coisa do que parece — e depois do 212 move só uma.**
  Medido: o bloco `resumo` de `web/api/producao.php` (linhas 162-318) **ignora `de`/`ate`**;
  ele calcula sobre `date('Y-m-d')` e sobre a tabela inteira de fichas. Os 4 KPIs, a Meta, o
  Mapa e Pedidos em aberto **nunca** responderam ao período. Com "Produção por setor"
  removido, sobra **só o gráfico "Evolução da produção"** reagindo aos chips — então clicar
  em "Hoje" mostra um gráfico de um ponto e mais nada muda. Não é defeito introduzido pelo
  lote; é como sempre foi. Se o operador quiser o período filtrando a tela toda, é outro
  plano (grande: `resumo` teria que passar a receber recorte de data).
- **Ficha sem data de entrega vai para o fim de todas as listas**, inclusive se for Urgente.
  É consequência aceita de "a entrega manda". Se incomodar, o conserto certo é tornar a data
  obrigatória na ficha — não remendar o comparador.
- **A regra da presunção passa a existir em três lugares** (`web/inc/etapas.php`,
  `web/op.php`, `web/app-ficha.js`), cada um apontando para os outros por comentário. É a
  convenção da casa para regra duplicada, mas **três é o limite** — a quarta cópia exige
  extrair para `web/app-shared.js`.

### Considerado e recusado (para ninguém reauditar)

- **Apagar `por_setor` e `gargalos` de `web/api/producao.php`** junto com os cards. Recusado —
  mas **não pelo motivo óbvio**. O consumidor aparente (`web/app-gestao.js:1464-1546`, a aba
  Gestão → Processos) é **código inalcançável**: `GES_TABS_VALIDAS` (`:16`) não tem
  `'processos'` desde 2026-07-21, quando a aba virou a página `painel.php`. Os motivos reais
  de manter são outros três: (a) `deploy/test-ficha-delete.php:132-134` assere sobre
  `por_setor` direto na API; (b) o próprio código documenta como reativar a aba, e apagar a
  fonte de dado dela em silêncio quebra um caminho documentado; (c) apagar o bloco dos
  gargalos é ganho de **performance**, que merece plano e medição próprios em vez de pegar
  carona numa remoção de card.
- **Remover o código morto de `web/app-gestao.js`** (~170 linhas, `renderProcessos` e
  amigos, mais um segundo seletor de período escrito à mão em `:1480`). Adiado, não
  recusado: é faxina legítima, mas não foi pedida e escondê-la dentro de um plano de UI é
  exatamente o que faz revisão passar batido.
- **Consertar as 3 varreduras completas de `fichas` por request** em `web/api/producao.php`
  (linhas 86, 100 e 170 — a tabela só cresce e duas delas não filtram período). Adiado: é o
  mesmo perfil de degradação silenciosa do índice geográfico do plano 203, mas **precisa de
  medição antes**, e um filtro ingênuo quebra `deploy/test-processos-colunas.sh` (a coluna
  `fim` do kanban depende de ler as concluídas).
- **Mudar `action=ajustar` para receber valor absoluto no servidor.** Recusado: o servidor é
  onde vivem o piso 0, a validação-antes-de-gravar e o append-only do histórico ("fica
  registrado quem alterou"). A conversão absoluto→delta fica no cliente, como
  `web/op.php` já faz.
- **Trocar o `value` inicial do campo do QR por `placeholder`.** Recusado: mostrar o que já
  está gravado é o desenho da tela ("ele vê o número, edita pro certo e confirma",
  `web/op.php:197`). O que muda é o comportamento ao **tocar**.
- **Aplicar a exibição presumida também às células da tela do QR** (`web/op.php:209`).
  Adiado, não recusado: tem a mesma armadilha do modal, e mexer na tela do chão de fábrica
  no mesmo lote que mexe no modal do admin dobra a superfície de risco. Faça depois do 216.
- **Unificar o seletor de período do Processos com o da aba Gestão → Processos.** São duas
  implementações do mesmo controle (`periodoControl` vs. o de `web/app-gestao.js:1480`).
  Adiado: é limpeza, não pedido.

## 🆕 LOTE 208-210 — Tamanho 16 no infantil + etapa concluída à mão conta a ficha (2026-08-10)

Escritos contra o commit `5426527` (já **depois** do PR #51, que devolveu o
apontamento por tamanho ao QR). Origem: dois pedidos do operador —

1. **Processos**: ao concluir uma etapa **na mão**, mostrar *quanto tinha que fazer*
   × *quanto fez*, como a OP mostra; e "sem número + concluir = fez o que a ficha pede".
2. **Ficha infantil**: acrescentar o **16** depois do 14 — na ficha, na OP e em processos.

**O que a investigação achou (e que muda o formato da entrega)**

- A página chamada "Processos" (`painel.php`) é **100% leitura** — não tem botão de
  concluir, nem arrastar. Quem marca etapa à mão é a aba **Produção da Ficha
  Técnica** (`app-ficha.js:821`, `toggleEtapa`), em **um clique, sem registrar peça
  nenhuma**. Por isso todo relatório mostra **0 feito** numa etapa pronta.
- O PR #51 (2026-08-10) já resolveu isso… **só no JavaScript da tela do QR**
  (`web/op.php`, `presumido()`). O kanban de Processos, na **mesma ficha**, continua
  dizendo `0 de 100`. **As duas telas discordam** — é o que o plano 210 conserta,
  promovendo a regra a função do servidor (`conta_da_etapa()` em `inc/etapas.php`).
- A lista de 7 tamanhos está **copiada em 4 arquivos** que não se importam uns com os
  outros, e há duas travas que quebram com 8: `api/ficha.php:312` (`$c > 6` descarta o
  8º tamanho devolvendo **`ok:true`** — erro invisível) e `api/op.php:233`
  (`count($qtds) !== 7`, que **desde o PR #51 está no caminho principal do QR** e daria
  **422 no chão de fábrica** numa ficha infantil).
- **A ficha impressa é o ponto difícil**: não é HTML, é a imagem
  `assets/ficha_walk_2026v3_plate.png` (2480×3508) com a grade **desenhada em tinta**,
  e o JS só posiciona números por cima em pixel absoluto. A caixa medida na arte é
  x 917→1906 (990 px) e y 2294→2649 (356 px) — bate **ao pixel** com o `GRID` do
  código — e **logo à direita já começam os rótulos "total:"**: não cabe uma 8ª coluna.

**Decisão do operador (2026-08-10)**, tomada com as opções na mesa:

- **Papel**: gerar uma **segunda placa** só do infantil, com 8 colunas no mesmo espaço
  (passo de coluna 141,43 → 123,75 px), por script PHP-GD; o adulto fica com a placa de
  7 **intocada** e o código escolhe pelo modelo. *(Já validado no planejamento: a placa
  de 8 foi gerada e conferida a olho — bordas, divisores e o "total:" intactos.)*
- **Marcar pronto**: abre uma caixa curta com `meta N · já feito M` e o campo já
  preenchido; confirmar sem mexer = concluiu o que a ficha pede.

**Revisão a frio (obrigatória antes de executar) — os 3 planos foram reescritos**

Cada plano foi entregue a um leitor sem contexto nenhum, instruído a abrir os
arquivos citados e dizer onde travaria. Ele achou **11 defeitos BLOQUEANTES** — três
deles teriam quebrado produção. Todos foram verificados à mão e corrigidos:

| defeito encontrado | onde | consequência se tivesse ido assim |
|---|---|---|
| `GRID_MAXCOLS` declarado **antes** de `SIZE_SETS` | 209 | `ReferenceError` no load: `ficha.php` **e** `painel.php` morrem. `node --check` passa nesse erro |
| `GRID.cw` órfão em `buildOverlay` | 209 | `left:NaN%` → as 24 células perdem posição, **sem erro no console** |
| `applyModelo` sem `recalcTotals()` | 209 | trocar de modelo deixa o **total impresso** com a soma do modelo anterior |
| o comentário que o plano mandava colar continha `$c > 6` | 208 | derrubava o próprio critério `grep` → o executor apagaria a explicação para o número bater |
| `json_out(422)` **dentro** do laço que grava | 208 | a `ajustar` não abre transação → gravação parcial + erro |
| "o índice já é validado no laço abaixo" | 208 | **falso**; `{"7":2}` gravaria tamanho 7 em ficha adulto, regra oposta à de `api/ficha.php` |
| o teste precisava do token HMAC do QR | 208 | o plano não citava a palavra "token"; 6 casos dariam 403 |
| a regra do servidor **não batia** com o `presumido()` do QR | 210 | `feitoTams()` ignora o balde `-1`; usar `SUM(qtd)` manteria as telas discordando — o defeito que o plano existe para fechar |
| `apontado` montado sobre `array_keys($processo)` | 210 | o QR aponta sem marcar `done` → base 0 → **o total DOBRA** |
| `grade_json` ambíguo no fallback sem json1 | 210 | meta errada em produção no SQLite do HostGator, **sem erro** |
| papel `ficha` alcança a aba e não pode `ajustar` | 210 | STOP garantido no meio da execução |

O verificador do `ReferenceError` foi ele mesmo **provado por mutação**: `node --check`
sai `0` no código quebrado; o comando de LOAD do plano 209 falha. Está no plano.

**Decisões de produto tomadas na revisão** (o operador pode reverter):

- A caixa de conclusão só abre para quem tem `PODE_AJUSTAR` (`app-ficha.js:474` —
  admin/analítico). O papel `ficha` continua com o clique único de hoje e é atendido
  pela presunção do servidor. **Nenhuma permissão foi afrouxada.**
- Reduzir quantidade pela caixa de conclusão **não** é suportado (o piso 0 por tamanho
  clampa o balde `-1`). Para baixar, o "Ajustar quantidade" que já existe.
- O plano 208 sozinho já liga o 8º campo na tela do QR do chão de fábrica; o resíduo
  é cosmético (8 células num grid CSS de 7) e o 209 fecha. Está escrito no 208.

**Ordem de execução & status**

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|------|-------|----------|--------|------------|--------|
| **211** | **A ficha para de imprimir em 2 páginas (a 1ª saía em branco)** | P1 | **S** | — | **DONE** — branch `worktree-agent-a2fa68469a3f350ee`, commit `b9fd198` (ver "Execução do 211") |
| 208 | O infantil ganha o 16 no back-end; a lista de tamanhos passa a ter um dono só | P1 | M | — | **DONE** — branch `worktree-agent-aafb00703629b5325`, commit `67b1755` (ver "Execução do 208") |
| 209 | A ficha infantil com 8 tamanhos na tela e no papel (placa de 8 colunas) | P1 | L | **208** | **DONE** — branch `worktree-agent-a59df2e2ca7cac5a7`, commit `aafa934` (contém o 208) |
| 210 | Etapa concluída à mão conta a ficha em todo lugar + "meta × feito" na Produção | P1 | L | — | **DONE** — branch `worktree-agent-a92f9233bcec29453`, commit `eab9055` (contém 208+209) |

### ✅ MERGEADO E NO AR (2026-08-11)

Autorizado pelo operador. `main` foi de `5426527` para **`998cc2c`**, com dois
merges `--no-ff`:

| merge | traz |
|---|---|
| `8af3267` ← `worktree-agent-a92f9233bcec29453` | **208 + 209 + 210** |
| `998cc2c` ← `worktree-agent-a2fa68469a3f350ee` | **211** |

**Antes de subir**, conferi: nenhum comando só-do-macOS nos dois testes que entram no
CI (o runner é ubuntu); o teste do 211 ficou **fora** do CI de propósito (exige
Chrome); e `merge-tree` sem conflito. Depois do merge, **rodei a suíte inteira na
árvore mergeada** — porque `merge-tree` limpo não é o mesmo que sem defeito:

`ficha-uma-pagina` 3/3 · `conta-etapa` 13/13 · `tamanhos-16` 18/18 · `op-qr` 14/14 ·
`processos-colunas` 10/10 · `etapas-da-ficha` 10/10 · `metas-config` ok ·
`ficha-delete` ok · `op-por-tamanho` 18 casos · `LOAD OK` · `php -l` limpo nos 9.

E o `web/ficha.php` mergeado carrega as **três** mudanças que disputavam o arquivo:
8 `<th class="size-th">` (209), 10 ocorrências de `modal-concluir` (210) e
`position:static` (211).

**Prova final na árvore mergeada**: ficha infantil com os 8 tamanhos preenchidos →
**1 página A4**, console com 0 erros.

**CI e deploy**: `Testes do collector` ✅ e `Deploy do site para a HostGator` ✅, ambos
no commit `998cc2c`. O deploy é automático em push para `main` que toque `web/**`, e
passa por um gate de sintaxe antes do mirror.

**Conferido em produção** (painelemaus.site, não no log do Actions):

| o quê | resultado |
|---|---|
| `assets/ficha_walk_2026v3_plate_infantil.png` (não existia antes) | HTTP 200, 389.782 bytes, 2480×3508, **byte a byte igual ao repo** |
| `app-ficha.js` | contém `'14','16'`; `GRID.cw` residual = **0** |
| `ficha-sheet.css` · `ficha.php` | 200 · 302 (redireciona pro login = no ar) |

**Comece pelo 211**: é o menor (2 linhas de CSS), o de menor risco, independente dos
outros três, e resolve um desperdício diário de papel. Bom para destravar a esteira.

### Execução do 211 — APROVADO na revisão (2026-08-10)

Executado por um subagente em worktree isolado; **revisado por mim, sem confiar no
relatório dele**. Branch `worktree-agent-a2fa68469a3f350ee`, commit `b9fd198`.
**Não foi mergeado — isso é decisão do operador.**

Diff: **2 arquivos, +118, −0** — exatamente os dois em escopo.
`web/ficha.php` (+9, tudo dentro do `@media print`) e `deploy/test-ficha-uma-pagina.sh` (novo).

O que eu **re-executei por conta própria**:

| verificação | resultado |
|---|---|
| escopo (`git diff --stat` vs lista do plano) | 2 arquivos, nenhum fora |
| `#print-root` continua `position:absolute` | sim (não virou `fixed`) |
| a regra vazou para fora do `@media print`? | não |
| `php -l web/ficha.php` | limpo |
| `grep -cF 'position:static !important'` | `1` |
| `deploy/test-ficha-uma-pagina.sh` | **3/3** |
| `deploy/test-processos-colunas.sh` (regressão) | **10/10** |
| **prova de mutação, reproduzida por mim** | montei uma árvore com o `web/` do baseline (`git archive 5426527`) + o teste dele → **`FALHOU: /Count got='2' esperado='1'`, exit 1** |
| PDF do código corrigido | **1 página**, content stream **2.972 bytes** — idêntico ao que medi no planejamento |
| conferência visual da página | a ficha sai **completa e alinhada** |

A prova de mutação é o ponto: não bastava o teste passar verde: contra o código
antigo ele **fica vermelho pelo motivo certo**. Reproduzi isso sem tocar no código
do executor.

### Passo 3 fechado no navegador de verdade (playwright-cli, 2026-08-10)

O executor reportou o passo 3 como NÃO FEITO (sem navegador interativo). Fechei
depois, com `playwright-cli` + Chrome real, e com a ficha **preenchida** — os testes
anteriores imprimiam uma ficha vazia.

Fluxo: cookie de sessão injetado (`cookie-set`), `ficha.php` aberta autenticada,
campos preenchidos (cliente, nome, ref, modelagem, cor) e as **14 células da grade**
(linha 1 = 5·10·15·20·25·30·35 = 140; linha 2 = 2·4·6·8·10·12·14 = 56). PDF gerado
com `page.pdf({ preferCSSPageSize: true })` — que é o caminho de renderização que o
Chrome usa no "Salvar como PDF", respeitando o `@page{size:A4}`.

| verificação | resultado |
|---|---|
| console do navegador | **0 erros** (só o warning pré-existente do CDN do Tailwind) |
| pré-visualização **na tela** | intacta: campos preenchidos, totais **140** e **56** corretos |
| PDF do código **corrigido** | **1 página**, A4 (594,96 × 841,92 pt), conteúdo 7.373 bytes |
| números dentro das células impressas | sim — conferido a olho na página renderizada |
| **mesmo fluxo contra o código ANTIGO** | **2 páginas**: pág. 1 com **211 bytes (EM BRANCO)**, ficha na pág. 2 |

Ou seja: mesmo papel, mesmos dados, mesmo navegador — a única diferença são as 2
linhas de CSS, e ela decide entre 1 página e 2.

⚠️ **Limite honesto do que foi feito**: não houve clique humano no diálogo nativo de
impressão do sistema (o `page.pdf()` é o mesmo motor de renderização, mas não é o
diálogo). Se o operador quiser a confirmação final, é abrir a ficha, clicar em
"Exportar PDF" e ver "1 página" na prévia.

### Execução do 208 — APROVADO na revisão (2026-08-10)

Branch `worktree-agent-aafb00703629b5325`, commit `67b1755`. **Não mergeado.**
Diff: **9 arquivos, +255/−29** — exatamente os em escopo.

O que eu **re-executei por conta própria** (sem confiar no relatório do executor):

| verificação | resultado |
|---|---|
| escopo | 9 arquivos, nenhum fora da lista |
| `php -l` nos 5 PHP tocados | limpo |
| `grep` OP_SIZE_SETS / OP_GRID_COLS / PROD_SIZE_SETS / teto literal antigo / `0..6` | **0** em todos |
| CI: teste novo ligado / guarda `18` intacta | `1` / `1` |
| fonte única | `2,4,6,8,10,12,14,16\|8\|7\|8` |
| `deploy/test-tamanhos-16.sh` (18 checks) | verde |
| regressões: op-qr / processos-colunas / etapas-da-ficha | **14/14**, **10/10**, **10/10** |
| `test-ficha-delete.php` · `test-op-por-tamanho.mjs` | OK · 18 casos |

**Prova de mutação, reproduzida por mim** — montei uma árvore descartável com o
código dele e reverti UMA mudança por vez, rodando o teste DELE:

| reversão | caiu |
|---|---|
| tira o bloco de validação de `api/ficha.php` | casos **4 e 11** (4 checks) |
| volta `count($qtds) !== 7` | caso **7** (2 checks) |
| volta o teto de 7 colunas em `op_meta()` | caso **5** |
| remove a validação de chave (índice) | caso **10** |

Nenhuma reversão deixou a suíte verde. Nota honesta: minha reversão 1 diferiu da do
executor (removi só o bloco novo; ele também restaurou a linha antiga), então caíram
os casos 4 e 11 em vez de 3 e 11 — mutação diferente, mesma conclusão.

**Leitura do diff**: a validação em `api/ficha.php` ficou **antes** do `prepare`/INSERT
(sem gravação parcial — era o furo que o próprio plano apontava); `api/op.php` usa o
teto do **modelo** nos dois pontos e o INSERT converte a chave com `(int)$c`; o `'16'`
entrou no **fim** do array, preservando os índices já gravados.

Desvio documentado e aceito: o plano citava a linha 86 do `test-op-por-tamanho.mjs`
para um comentário que estava na 84. O executor corrigiu o comentário certo (pelo
conteúdo, não pelo número) e reportou. Erro meu no plano, não drift.

### Execução do 210 — APROVADO na revisão (2026-08-10)

Branch `worktree-agent-a92f9233bcec29453`, commit `eab9055` (contém 208+209).
Diff do 210 sozinho: **8 arquivos, +349/−13** — exatamente os em escopo, e
`web/op.php` recebeu **só 3 linhas de comentário** (conferido no diff).

**A tabela-verdade:** `100,30,100,150,0,0`. O terceiro valor é **100, não 50** — é o
que faz a regra do servidor concordar com o `presumido()` do QR.

**Auditoria do `$acc`** (o risco de o kanban mentir em silêncio): o arquivo tem
**dois** `$acc` diferentes. O das linhas 101-125 é o acumulador de *gargalos*
(formato `['soma','n']`), consumido na 125; o da 174 é o novo. Conferi as 7
ocorrências: nenhuma leitura crua do formato novo sobrou — todas passam pelo `$ap()`.

**Prova de mutação, reproduzida por mim** com reversões mais finas que as do
executor, para isolar um defeito por vez:

| reversão | caiu |
|---|---|
| só a presunção (volta a ler o total cru) | casos **1 e 7** |
| só o conserto do `'fim'` (lê pela coluna, não pela etapa real) | caso **5** |
| a regra passa a somar o balde `-1` | caso **7**, com `got='50'` |
| `action=list` volta a iterar sobre o `processo` | caso **11** (a chave some) |

A terceira é a que mais importa: é exatamente a divergência com o QR que eu tinha
apontado na leitura fria do plano, e o teste a pega.

**Suíte completa na árvore COMBINADA (208+209+210)**: conta-etapa 13/13,
tamanhos-16 18/18, op-qr 14/14, processos-colunas 10/10, etapas-da-ficha 10/10,
metas-config todos, ficha-delete OK, op-por-tamanho 18 casos. `LOAD OK` continua
valendo (o 210 não quebrou o portão do 209).

**Verificação em navegador real** (o passo 9, que o executor reportou como NÃO FEITO):

| item | resultado |
|---|---|
| card da Produção | **`0 de 100`** em cada uma das 5 etapas; rodapé `0/5 etapas · meta 100 peças` |
| clicar em Corte | caixa abre: título `Corte — CER Ide · Camiseta Revisao`, hint **`meta 100 · já feito 0`**, campo já com **100** |
| confirmar sem mexer | card vira **`100 de 100`**, rodapé `1/5 etapas` |
| **o kanban concorda** | `api/producao.php` → `coluna=corte meta=100 **feito=100**` — antes diria `0`. **É o ponto central do plano.** |
| **não dobra** (ficha que já tinha 30) | hint `meta 100 · já feito 30`; confirmar gravou delta **70**, não 100 → total **100**, não 130 |
| desmarcar | **um clique, sem caixa**; as peças gravadas não somem (kanban segue 100) |
| console | **0 erros** |

Decisão do executor no passo 6.7 (o plano deixava a escolha): `toggleEtapa()` passou
a chamar `loadProd()` no fim do caminho de sucesso, fechando a janela de `feito`
desatualizado em vez de só documentá-la. Uma linha, e usa função que já existia.

### Execução do 209 — APROVADO na revisão (2026-08-10)

Branch `worktree-agent-a59df2e2ca7cac5a7`, commit `aafa934` (parte do 208 por
fast-forward, então **contém os dois**). **Não mergeado.**
Diff do 209 sozinho: **5 arquivos, +138/−18**. `web/painel.php` corretamente
**não** foi tocado — o contêiner do preview já tinha `id="pk-sheet"`.

O que eu **re-executei por conta própria**:

| verificação | resultado |
|---|---|
| `node --check` + `php -l` (ficha/op/painel) | limpo |
| **comando de LOAD** (executa o JS — pega o `ReferenceError` que o `--check` não pega) | **`LOAD OK`** |
| `grep -cF 'GRID.cols'` · `grep -cF 'GRID.cw'` | **0** · **0** |
| `'14','16'` · `<th class="size-th">` · `sm:grid-cols-8` · `2…14` residual | 1 · **8** · 1 · **0** |
| placa do **adulto** modificada? | **não** — `git status --porcelain` vazio |
| placa infantil | existe, **2480×3508**, conferida a olho: 8 colunas na mesma caixa, "total:" intacto |

**Verificação em navegador real** (playwright-cli + Chrome — o passo 8 do plano, que
o executor honestamente reportou como NÃO FEITO por não ter navegador):

| item | resultado |
|---|---|
| carrega | **0 erros de console** (só o warning do CDN do Tailwind) |
| clicar **Infantil** | 8 rótulos `2 4 6 8 10 12 14 16`, 0 escondidos, 16 `<td>` visíveis |
| troca de placa | `ficha_walk_2026v3_plate_infantil.png` |
| **geometria** | largura de célula **4,98992% = 123,75 px** e coluna 0 em **917 px** — bate ao pixel com a tinta da placa de 8 |
| preencher as 8 | totais **36** e **8**, somando a coluna nova |
| clicar **Adulto** | volta a 7 (`PP…XG2`), placa de 7, 8ª célula `display:none` |
| **totais recalculam** | **28** e **7** — era o defeito nº 4 que a leitura fria pegou no plano; está corrigido |
| reposicionamento | as 7 células voltam a **141,43 px** em **917 px** — batendo com as verticais que medi na placa de 7 |
| **ficha infantil impressa** (com o 211 aplicado numa árvore de teste) | **1 página A4**, cabeçalho `2…16`, números **dentro** das células, totais **72** e **8** |

⚠️ **Descoberta da combinação**: o branch do 209 **não** contém o 211, então imprimir
a partir dele ainda dá 2 páginas (a 1ª em branco). Não é regressão do 209 — confirmei
que `position:static` aparece 0 vez no 209 e 1 vez no 211. **Os dois branches
precisam ser mergeados.** Foi imprimindo uma árvore com 208+209+211 juntos que
consegui ver a ficha infantil sair correta em 1 página.

## 211 — a impressão em 2 páginas (2026-08-10)

O operador relatou "o pdf está saindo com 2 páginas" e sugeriu trocar o PDF por um
JPEG. **Reproduzi com Chrome headless de verdade antes de planejar** — e o defeito é
pior do que o relato: a **página 1 sai EM BRANCO** (content stream de 211 bytes) e a
ficha inteira vai para a **página 2**. Toda impressão desperdiça uma folha.

**Causa, medida no navegador:** `#print-root` é `position:absolute`, e absolute se
ancora no ancestral **posicionado**, não na página. O card `.lg` que envolve a
pré-visualização (`ficha.php:266`) é `position:relative` (`theme.css:37-38`), então a
folha começava **6,61 mm** abaixo do topo. 297 mm começando a 6,61 mm não cabem na
página 1, e o navegador empurra o bloco inteiro para a 2ª.

**Cinco variantes impressas e contadas:** baseline **2 páginas**; `position:static`
nos cards **1**; `#print-root{position:fixed}` **1** (PDF byte-idêntico); clamp de
altura 1 (rejeitada — esconde o sintoma); B+296,9 mm 1 (os 0,1 mm são desnecessários).
Escolhida a `position:static`, e conferido que a saída de 1 página **tem a ficha
completa** (não é uma página em branco sozinha). Robusto até com "cabeçalhos e
rodapés" ligado no diálogo.

**Sobre o JPEG — não é necessário e o plano não o implementa.** A causa é o bloco de
contenção; o conserto são 2 linhas de CSS provadas. Um exportador JPEG exigiria
dependência externa (o repo não tem npm nem build) ou um segundo renderizador em
canvas duplicando cada overlay, imprimiria texto rasterizado (pior que vetor), e
deixaria o defeito de posicionamento vivo na pré-visualização. Se o operador quiser a
imagem para **outra** finalidade — mandar a ficha por WhatsApp para o chão de fábrica,
por exemplo — isso é funcionalidade nova e merece plano próprio.

Valores de status: TODO | EM ANDAMENTO | DONE | BLOQUEADO (com o motivo em uma linha) |
REJEITADO (com a razão em uma linha).

**Dependências**

- **209 exige 208.** Sem ele, a tela infantil manda 8 células para `api/op.php` e o
  servidor responde **422** — o encarregado não consegue apontar.
- **210 é independente** dos outros dois e pode rodar em paralelo. Ele não encosta em
  tamanho nenhum.

**Achados considerados e NÃO transformados em plano**

- `web/ficha-preview.html` tem uma cópia da linha de `<th>` com 7 colunas e ficaria
  desatualizada. **Não vale plano**: o arquivo é órfão — `grep -rn "ficha-preview" web/`
  não devolve nada. Se um dia voltar a ser usado, ou aplica-se o 209 nele, ou apaga-se.
- `web/api/op.php` é público, sem login e sem CSRF, autorizado só pelo HMAC do QR
  (`op_token_ok`). É **por desenho** e está documentado no próprio arquivo — não é
  achado deste lote. Fica registrado para não ser "descoberto" de novo a cada auditoria.
- As horizontais da grade na arte não são igualmente espaçadas (120/108/127 px) enquanto
  o código usa `rh = 356/3` uniforme. A divergência é de ~5 px, **já existe hoje** e
  nunca incomodou. Consertar exigiria mexer na arte do adulto — não compensa.

---

## 🆕 LOTE 203-207 — A aba Clientes: o filtro que travava e a lentidão (2026-08-07)

Escritos contra o commit `461706b`. Origem: o operador relatou, com prints, que
clicar numa **cidade** na aba Gestão → Clientes cria o chip de filtro e a lista
responde **"Não consegui carregar os clientes agora."**, e que sem filtro a aba
"demora bastante". Pediu revisão das últimas entregas junto.

**A causa raiz do "não carrega", medida no runtime real (PHP/PDO, banco real)**

O `EXISTS` do filtro geográfico (`api/clientes.php:227-232`) não tem índice
utilizável. Sem `ANALYZE` no banco (não há `sqlite_stat1`), o planner escolhe
`idx_pedidos_cancelado` — cardinalidade **2** — e varre até 53.089 pedidos para
cada um dos 49.324 clientes. A request de filtro por cidade roda **três**
statements:

| statement | hoje | com o índice do plano 203 |
|---|---|---|
| `SELECT COUNT(*)` | 2,61 s | 0,158 s |
| totais | 2,55 s | 0,042 s |
| linhas da tabela | **não terminou em 5 min** | 0,168 s |
| **request inteira** | **estoura o `max_execution_time`** | **0,369 s** |

Não é erro de lógica: é o PHP sendo cortado no tempo, a resposta deixando de ser
JSON, o `r.json()` do front lançando e o `catch` virando a mensagem de erro
genérica.

**Ordem de execução & status**

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|------|-------|----------|--------|------------|--------|
| 203 | O filtro por cidade volta a carregar (índice geográfico) | P1 | S | — | **DONE** — branch `advisor/203-indice-geo` |
| 204 | A lista e a tabela "Por localização" contam a mesma coisa | P1 | S | 203 | **DONE** — branch `advisor/204-recorte-geografico-coerente` |
| 205 | As sugestões param de estourar o tempo do PHP | P1 | S | — | **DONE** — branch `advisor/205-correlacao-com-teto` |
| 206 | A aba Clientes para de esperar em fila (4 cortes de latência) | P1 | S | — | **DONE** — branch `advisor/206-latencia-da-aba-clientes` (contém o 203) |
| 207 | Os filtros da lista param de mentir | P2 | S | — | **DONE** — branch `advisor/207-filtros-honestos` |

**TUDO INTEGRADO em `lote-203-207-gestao-rapida`** (25 commits, 15 arquivos, +575/−44).
Nada foi mergeado no `main` — é decisão do operador.

**Prova fim-a-fim do lote integrado**, medida no endpoint REAL (`php -S` + `api/clientes.php`)
contra uma CÓPIA do banco real, janela de 30 dias:

| chamada | antes | depois |
|---|---|---|
| sem filtro | 0,16 s | 0,19 s |
| **filtro `uf=SP` + `cidade=São Paulo`** | **> 5 min → erro na tela** | **0,23 s · 31 clientes · 0 linhas com LOCAL divergente** |
| só `uf=SP` | 32 s | **0,23 s** |
| tabela "Por localização" para São Paulo | 31 clientes | 31 clientes — **agora bate com a lista** |

Suíte completa do CI no branch integrado: **18/18 passam**.

**DEFEITO ENCONTRADO NA REVISÃO DA COMBINAÇÃO (e corrigido):** o plano 203 afirmava, em
comentário, que a ordem `(estado, cidade, cliente_id)` cobria "os dois predicados que a
UI gera — só `uf`, e `uf`+`cidade`". A segunda metade era **falsa**: com `uf` sozinho o
planner voltava para `idx_pedidos_cancelado` e a chamada levava 32 s. Testadas também as
ordens `(estado, cliente_id, cidade)` e `(cliente_id, estado, cidade)` — **nenhuma ordem
resolve sem `ANALYZE`**. Conserto: `ANALYZE` guardado pela presença do índice em
`sqlite_stat1`, na mesma função que cria o índice (custo medido: 0,05 s, uma vez, sem
crescer o arquivo), mais os dois comentários reescritos com o que é verdade. O
`deploy/test-indice-geo.sh` ganhou um 4º check para o caso `uf` sozinho — e a fixture
precisou de 500 pedidos com skew realista, porque **`ANALYZE` sobre tabela vazia não
grava nada em `sqlite_stat1`** e o check seria teatro.

A UI de hoje nunca manda `uf` sem `cidade` (`app-gestao.js:643` seta os dois juntos), então
o operador nunca teria topado nisso — mas o endpoint aceita, e o comentário mentiroso era
o que enganaria quem mexesse depois.

**✅ CHECKLIST DE NAVEGADOR: 6/6 PASSARAM.** Rodada com Playwright headless contra o
painel de verdade (`php -S` + login real por OTP, papel `admin`) e uma CÓPIA do banco
real de 49.324 clientes. O índice + `ANALYZE` foram criados pelo caminho de escrita
(`_pedidos_tem_indice_geo()`), simulando o que produção faz na primeira entrega de webhook.

| # | o que foi verificado | resultado observado |
|---|---|---|
| — | **o bug relatado**: clicar em "São Paulo" | chip `São Paulo ✕`, **29 no filtro**, todas as 25 linhas com LOCAL `São Paulo / SP`, instantâneo, sem erro na tela |
| — | o mesmo número na tabela de cima | tabela "Por localização" → São Paulo: **29 clientes**. Bate. |
| 1 | "Todos" com chip ativo | chip some, volta a 224 clientes de 23 cidades |
| 2 | buscar cliente de outra cidade com chip "Campinas" | chip some, acha o cliente (Rio de Janeiro / RJ), **não** diz "Nenhum cliente no filtro" |
| 2b | apagar a busca | chip **não** ressuscita |
| 3 | abrir cliente com a rede do drilldown falhando | mostra *"Não consegui carregar os pedidos deste cliente agora."*; **não** diz "Sem pedidos registrados." e **não** trava em "Carregando pedidos…" |
| 3b | reabrir com a rede de volta | carrega o histórico de verdade — o erro não virou cache eterno |
| 4 | trocar período 7 → 14 → 30 rápido | assenta em 30 (SP 107/113/R$ 20.924,76). Controle: 7d dá SP 33/36/R$ 7.299,68 — números **diferentes**, então o check prova algo |
| 5 | durante o carregamento | `opacity: 0.45` + `pointerEvents: none`, 25 linhas antigas visivelmente inativas; depois volta a limpo |
| 6 | console | **0 erros**. O único warning é o do `cdn.tailwindcss.com` ("should not be used in production") — pré-existente, registrado nas notas do plano 206 |

O item 3 é a prova de que a correção das três metades do Step 2 era necessária: com só
"parar de cachear o erro", a linha ficaria presa em "Carregando pedidos…" para sempre.

Status: TODO | EM ANDAMENTO | DONE | BLOQUEADO (com o motivo em 1 linha) |
REJEITADO (com a razão em 1 linha)

**Dependências**

- **204 depende de 203**: sem o índice, o teste do 204 roda contra a query que
  trava. E o 204 acrescenta predicados de data DENTRO do mesmo `EXISTS` — o teste
  do 203 (`deploy/test-indice-geo.sh`) é justamente quem avisa se o planner mudar
  de ideia por causa disso.
- **205, 206 e 207 são independentes** entre si e do resto. Podem ir em paralelo.
- **204 e 207 tocam a mesma região de `app-gestao.js`** por lados diferentes.
  Não conflitam, mas quem executar o segundo deve conferir os trechos pelo
  conteúdo, não pelo número da linha.

**Ordem recomendada**: 203 → 206 → 205 → 204 → 207. O 203 destrava o que o
operador relatou; o 206 é o que ele sente como "demora"; o 204 muda número na
tela e merece entrar quando a tela já estiver rápida o bastante para conferir.

**⚠️ O 204 muda número visível.** Filtrar por cidade passa a devolver menos
clientes e menos receita (São Paulo/90d: 165 → 151 clientes), porque para de
contar pedido de fora do período e de fora da cidade. É correção, não regressão —
os números da tabela "Por localização" não mudam, é a lista que passa a concordar
com ela. Precisa constar na descrição do PR.

**Como o índice do 203 chega em produção**: pelo webhook, não por deploy. O
`deploy-clientes-db.sh` **mescla** no banco do servidor em vez de substituir, então
DDL nova só chega pelo caminho de escrita (`_migrar_banco()`, chamado pelos dois
webhooks da LI). Nasce na próxima venda ou mudança de status, sem subir 56 MB por
SFTP e sem o risco de clobber.

**PROVA DA COMBINAÇÃO 203+204+206** (medida pelo revisor contra o banco real, não
inferida da soma dos planos — neste repositório já aconteceu de dois planos aprovados
separados darem defeito juntos):

| | antes | com 203+204+206 |
|---|---|---|
| request do filtro por cidade | **> 5 min** (morta no timeout) | **0,240 s** |
| clientes no filtro (São Paulo, 30d) | 35 — contradizia a tabela de cima | **31 — igual à tabela "Por localização"** |
| linhas com LOCAL divergente do filtro | 23 de 151 | **0** |

A interação de risco era o 204 acrescentar predicados de data DENTRO do `EXISTS` que o
203 indexou — o planner poderia trocar de índice. Não troca; o `EXPLAIN QUERY PLAN` da
query combinada mantém
`SEARCH pg USING INDEX idx_pedidos_geo (estado=? AND cidade=? AND cliente_id=?)`.

**⚠️ ARMADILHA DO AMBIENTE, descoberta ao executar este lote**: o `grep` deste shell é
um wrapper (`ugrep -G`) que devolve **`0` em silêncio** para padrão literal contendo `$`,
`(` ou `)`, mesmo com a linha presente. Medido no mesmo arquivo:
`grep -c 'foreach ($bases as $prod)'` → `0`, mas `grep -cF` → `1`.

Isso envenena critério de "done" verificável por máquina: um `0` falso empurra o executor
a "consertar" código que já estava certo, ou a apagar a linha para o número bater. **Todo
critério de plano cujo padrão tenha `$`, `(` ou `)` deve usar `grep -cF`.** Dois
executores toparam com isso neste lote e ambos acertaram — reportaram em vez de mexer no
código.

**Achados considerados e REJEITADOS nesta auditoria** (para ninguém re-auditar):

- *"`substr(data_criacao,1,10)` mata o índice de data — 101× mais lento"*:
  **rejeitado**. Remedido com 20 repetições em PHP/PDO: **11,8 ms vs 10,2 ms**,
  1,16×. O mecanismo é real (função na coluna impede seek), mas `idx_pedidos_data`
  tem só 70k entradas e varrê-lo inteiro custa ~12 ms. Não compensa o risco de
  mexer na borda `<=` → `<` em 15 predicados com dinheiro na tela.
- *"o lote 199-202 está pronto e não foi mergeado"*: **rejeitado**. Já está no
  `origin/main` (`461706b`) e o deploy rodou com sucesso em 07/08 12:22. O que
  estava desatualizado era o clone local, 27 commits atrás do remoto.
- *N+1 no drilldown de pedidos* (`api/clientes.php:36-41`): confirmado como N+1
  real, mas medido em **5 ms** no pior caso da base (61 pedidos, o máximo; p99 é
  9). Não é onde está o tempo — não vale o diff.

**Achados confirmados que NÃO viraram plano** (ficam registrados nas
"Maintenance notes" dos planos acima, com `arquivo:linha`): `data.php` fazendo
`json_decode` de 2,27 MB para descartar 57,6 %; o `boot()` com dois `await` em
série antes de qualquer aba; o **export CSV silenciosamente truncado em 40.000 dos
49.324 clientes**; `db_migrate()` com um `UPDATE users` incondicional por request;
o Tailwind JIT em runtime via CDN em 13 páginas; `correlacao.php?produto=`
devolvendo até 1.325 nomes de clientes (PII) para a tela usar só o `.length`;
o rótulo "Salvar meta deste mês" em `app-metas.js:197`.

---

## 🆕 LOTE 199-202 — Walk: envio, DTF e nome assinado (2026-08-06)

Escritos contra o commit `28dc3f3`. Pedido do operador em 2026-08-06, com quatro
decisões tomadas por ele na hora do planejamento (as três primeiras mudam o
comportamento; a quarta mudou o escopo).

**O que o operador pediu**

1. Ficha da marca **Walk** não termina no Estoque: termina em **Envio**, e antes do
   Envio existe **Pedido finalizado** ("pronto, só falta enviar"). A ficha só conclui
   quando o Envio for marcado. Ficha **Emaús** fica exatamente como está.
2. Ficha Walk ganha **data de envio**, abaixo da data de entrega — e ela sai
   **impressa no papel**.
3. Quando a ficha está marcada como **DTF**, a etapa "Estamparia" passa a se chamar
   **DTF** na OP e nos processos. FOTOLITO mantém "Estamparia".
4. **Acabaram os encarregados fixos**: quem bipa o QR **escreve o próprio nome**, e é
   ele que aparece assinado nos processos.

**Decisões tomadas por ele durante o planejamento**

| Pergunta | Resposta |
|---|---|
| Data de envio sai no papel? | **Sim** — coordenada calibrada por pixel-scan da placa v3 (plano 201) |
| Quem é o encarregado das etapas novas? | **Ninguém** — nome digitado, em TODAS as etapas (plano 200) |
| Quantas colunas no kanban? | **6**, com "Pedido finalizado" na 5ª (plano 202) |
| As etapas novas pedem quantidade? | **Envio** sim, com conferência; **Pedido finalizado** não (plano 200) |

**Decisões que tomei e que valem revisão**

- **DTF vence quando os dois checkboxes estão marcados.** Os checkboxes continuam
  independentes (não viraram rádio) — era a mudança menor.
- **A chave `estamparia` nunca muda**, só o rótulo. Ela está gravada em
  `producao_apontamentos.etapa` e no JSON de `processo` de toda ficha existente;
  renomear a chave apagaria o histórico de produção.
- **Retrocompatibilidade por leitura, não por migração.** Ficha Walk concluída antes
  deste lote tem `estoque.done` e nunca terá `envio.done`. `status_da_ficha()` aceita
  as duas — sem isso, **toda ficha Walk já entregue reabriria sozinha**. Não há
  `UPDATE` em nenhum dos 4 planos.
- **O nome digitado não é autenticação.** A tela do QR é pública por desenho; a
  autorização continua sendo só o token HMAC. O rastro real é `ip` + `ts` + `audit()`.

**Por que 4 planos e não 1**: as duas mudanças de etapa (marca e DTF) são a mesma
pergunta — *"quais etapas esta ficha tem, e com que nome?"* — e essa pergunta não
existia no código: havia uma lista fixa de 5 etapas **copiada em 7 arquivos** e a regra
de "concluída" **copiada em 3** (o próprio `api/op.php:261` avisa: "REGRA TRIPLICADA…
quebra em SILÊNCIO"). O plano 199 cria a fonte única; os outros três consomem. Executar
199 por último, ou pular ele, significa editar 7 cópias três vezes.

| Plano | Título | P | Esforço | Risco | Depende de | Status |
|---|---|---|---|---|---|---|
| 199 | Etapas dependem da ficha (marca + DTF); regra de conclusão única | P1 | M | MED | — | ✅ **DONE** — revisado e aprovado 2026-08-06, branch `advisor/199-etapas-da-ficha` (⚠️ prova de navegador pendente, ver abaixo) |
| 200 | Tela do QR: etapas da ficha + nome assinado | P1 | M | MED | 199 ✅ | ✅ **DONE** — revisado e aprovado 2026-08-06 (⚠️ prova de navegador pendente) |
| 201 | Data de envio na ficha Walk (form + papel + acompanhamento) | P2 | S | LOW | 199 ✅ | ✅ **DONE** — revisado e aprovado 2026-08-06, branch `advisor/201-data-de-envio` (⚠️ prova visual do papel pendente, ver abaixo) |
| 202 | Processos: kanban de 6 colunas | P2 | M | MED | 199 ✅ | ✅ **DONE** — revisado e aprovado 2026-08-06, commit `4a1c841` (⚠️ prova de navegador pendente) |

### ⏸️ PAUSADO em 2026-08-06 a pedido do operador — como retomar

Os três executores (200, 201, 202) foram **parados no meio**. Nada foi perdido, mas o
estado de cada um é diferente. Baseline de todos: `advisor/199-etapas-da-ficha` (`32f9ce8`),
que já é o 199 aprovado.

| Plano | Onde parou | Branch | Trabalho commitado? |
|---|---|---|---|
| **200** | verificando o Passo 4 (campo de nome) | `advisor/200-op-do-qr` | ❌ **NÃO** — o branch está em `32f9ce8` (só o 199). O que ele fez está **solto no worktree** `.claude/worktrees/agent-aaa97a67d255d3440`. `deploy/test-op-qr.sh` ainda não foi criado. |
| **201** | sanity pass final (praticamente pronto) | `advisor/201-data-de-envio` (`fca4faa`) | ✅ **SIM** — 3 arquivos: `web/ficha.php` (+2), `web/app-ficha.js` (+38/−5), `web/api/ficha.php` (+2). Bate com os passos 1–4 do plano. **Falta a minha revisão.** |
| **202** | rodando a regressão do 199, antes de escrever o teste | — | ❌ **NÃO** — nem criou branch. Trabalho parcial no worktree `.claude/worktrees/agent-a798205525eacdb9a`. `deploy/test-processos-colunas.sh` ainda não existe. |

**⚠️ O trabalho não commitado do 200 e do 202 é frágil** — vive só no working tree
daqueles worktrees. Se eles forem removidos, some. Como nenhum dos dois chegou ao teste
(que é a parte mais longa), **relançar do zero custa pouco** e é mais seguro que tentar
resgatar meio passo.

**Para retomar**, na ordem de menor esforço:

1. **Revisar e fechar o 201** — é o único com trabalho commitado e completo. Basta
   `git diff advisor/199-etapas-da-ficha..advisor/201-data-de-envio`, re-rodar os
   critérios e conferir o preview/PDF no navegador (a prova visual dele nunca foi feita).
2. **Relançar 200 e 202** do zero, com os mesmos prompts, partindo de
   `git merge --ff-only advisor/199-etapas-da-ficha`.

**Pendência que atravessa tudo**: nenhuma prova de navegador foi executada em nenhum dos
planos, porque o painel só aceita login por Google OAuth ou OTP por e-mail e não há
credencial de teste no ambiente. Isso vale para o 199 (aba Produção), o 201 (preview e
PDF da ficha Walk) e valerá para 200 e 202. **Essa é a verificação que pega
`ReferenceError`** — nenhum `php -l` ou `node --check` a substitui.

### ✅ PROVA DE NAVEGADOR FEITA (2026-08-07) — a pendência que atravessava os 4 planos

Era dada como impossível ("login só por OAuth ou OTP por e-mail, sem credencial de
teste"). **Havia uma porta que ninguém procurou**: `web/inc/mailer.php:34` — quando
`MAIL.PROVIDER` é `'log'` (o caso do `.painel-config.php` de desenvolvimento), o código
OTP é **gravado em `<PRIV_DIR>/otp_dev.log`** em vez de enviado por e-mail. Basta ler o
arquivo e entrar.

⚠️ Detalhe que custou tempo: `PRIV_DIR` é `__DIR__ . '/.painel-data'` **relativo ao
config**, então rodando de um worktree o painel cria seu próprio `.painel-data` ali
dentro — o `otp_dev.log` do repositório principal **não** é atualizado.

Verificado no navegador, com o código dos 4 planos integrado:

| # | O que foi verificado | Resultado |
|---|---|---|
| 1 | Marcar **Walk** faz o campo "Data de envio" aparecer | ✅ |
| 2 | **Data de envio impressa** na folha, abaixo de "data de entrega:" | ✅ alinhada, mesma fonte, sem encostar em DTF/FOTOLITO nem no CNPJ |
| 3 | Colisão com o selo de prioridade (com Urgente ligado) | ✅ `● PRIORIDADE: URGENTE` cai **abaixo**, sem sobrepor |
| 4 | Logo **WALK** substitui o Emaús na folha | ✅ |
| 5 | Aba Produção: esteira da Walk | ✅ **6 etapas**: Corte · **DTF** · Costura · Arremate · **Pedido finalizado** · **Envio** |
| 6 | DTF renomeia a Estamparia na timeline | ✅ |
| 7 | Marcar **Pedido finalizado** NÃO conclui a ficha | ✅ segue "1/6 · Urgente", não vira "entregue ✓" |
| 8 | Marcar **Envio** conclui | ✅ vira "entregue ✓" e sai do contador de em-produção |
| 9 | Listagem devolve os campos novos | ✅ `data_envio`, `brand:"walk"`, `dtf:true` (booleano normalizado) |
| 10 | Processos: **6 colunas** | ✅ `1.CORTE · 2.ESTAMPARIA/DTF · 3.COSTURA · 4.ARREMATE · 5.PEDIDO FINALIZADO · 6.ESTOQUE/ENVIO` |
| 11 | Ficha Walk concluída cai na coluna final | ✅ em "6. ESTOQUE / ENVIO", com "concluída 07/08/2026" |
| 12 | Gargalo mede a esteira da Walk | ✅ "Envio 20s" — com a lista fixa antiga, `finalizado → envio` **nunca** seria medido |
| 13 | `op.php` (tela do QR) carrega e executa | ✅ renderiza, `load()` roda, token forjado → "Link inválido." |
| 14 | **Console do navegador** em todas as telas | ✅ **zero erros** — nenhum `ReferenceError` |

O item 14 é o que justificava esta prova: o plano 199 removeu uma constante global e
converteu 12 pontos de uso, e `php -l`/`node --check` não enxergam esse tipo de erro.

**O que NÃO foi possível verificar no navegador**: a interação completa da tela do QR
(escolher setor, digitar o nome, conferência do envio). O `.painel-config.php` de
desenvolvimento **não tem `OP_TOKEN_SECRET`**, então nenhum link de QR válido é gerado
aqui. Essa parte está coberta pelos 10 casos de `deploy/test-op-qr.sh`, que monta o
próprio segredo — mas em servidor, não em tela.

**Também não foi clicado "Exportar PDF"**: ele abre o diálogo modal de impressão do
Chrome, que trava a automação. O preview usa o mesmo markup e CSS da folha impressa (a
própria tela diz "gera a folha A4 idêntica"), então o item 2 vale para o papel.

### ✅ LOTE 199-202 INTEGRADO E VERIFICADO NA COMBINAÇÃO (2026-08-06)

Os 4 planos estão mesclados no branch `worktree-planos-199-202-walk-envio-dtf` (PR #45).
Revisar cada plano isolado **não é** revisar a combinação — este é o resultado de rodar
tudo junto, depois de integrado:

| Verificação | Resultado |
|---|---|
| Gate de sintaxe (o mesmo do `deploy.yml`) | 49 PHP + 12 JS, **zero erro** |
| Os 3 testes novos, juntos | **30/30** (199: 10/10 · 200: 10/10 · 202: 10/10) |
| 9 suítes shell pré-existentes | todas exit 0 — **nenhuma regressão no lote 184-198** |
| 5 testes PHP de borda | todos exit 0 |
| Os 3 testes novos registrados no CI | sim, os três |
| Contagem Python do CI | 18 esperados = 18 reais (o workflow não quebra) |
| Guarda de PII | limpa |

**Mutação provada por mim em cada um dos três testes novos** — não aceitei o relatório
do executor em nenhum caso:

- **199**: quebrar o fallback de legado → falha no caso 9 (`got='aberta'`). É o caso que
  impede toda ficha Walk já entregue de reabrir sozinha.
- **200**: quebrar a validação de nome → falha no caso 4 (nome de 1 caractere aceito).
- **202**: reverter `$mapa['fim']` para `$mapa['estoque']` → falha em **4** casos, os que
  provam que Emaús e Walk dividem a coluna final.

### 🔴 INCIDENTE — `SendMessage` a um subagente isolado FAZ ELE PERDER O WORKTREE

Aconteceu em 2026-08-06 e vale para qualquer execução futura com subagentes.

**O que houve**: os executores dos planos 200 e 202 foram lançados com isolamento em
worktree e, na primeira rodada, estavam de fato cada um no seu (o do 200 reportou
`worktree-agent-a2005b...`). Os dois pararam num obstáculo legítimo. Ao retomá-los com
`SendMessage`, **os dois passaram a escrever no worktree do COORDENADOR** — o mesmo
diretório, ao mesmo tempo, um por cima do outro.

**Estrago real**: um merge abandonado com `MERGE_HEAD` setado, um `commit --amend`
espúrio que trocou a mensagem de um executor pela do outro, um conflito em
`plans/README.md`, e código commitado num branch que era só de documentação. O executor
do 202 percebeu a concorrência sozinho, deixou o trabalho alheio intocado e documentou —
foi o que evitou perda de dado.

**Nada se perdeu**, mas a limpeza custou uma rodada inteira de diagnóstico.

**Como evitar**: para retomar um executor interrompido, **lance um agente NOVO** (que
ganha worktree novo) e mande ele integrar o trabalho anterior por `git merge`. Não use
`SendMessage` para continuar trabalho que escreve em disco. `SendMessage` serve para
perguntar/instruir, não para retomar execução isolada.

### ✅ 202 executado e revisado (2026-08-06)

**Verificado por mim, não pelo relatório**: escopo de 4 arquivos com `web/painel.php` e
`web/app-gestao.js` intocados (os dois eram proibidos); 49 PHP + 12 JS sem erro;
`PROD_ETAPAS` órfã removida; `$mapa['estoque']` extinto; `md:grid-cols-5` → `6`;
o teste no CI e a contagem Python intacta em 18. Regressão do 199 em `OK: 10/10` e as
duas suítes shell verdes.

**Mutação provada por mim**: revertendo `$mapa['fim']` para `$mapa['estoque']` numa
réplica, o teste falha em **4 casos** (Walk no envio, Emaús no estoque, a Walk legada e
a ausência de `mapa.estoque`) — exatamente os que provam que as duas marcas dividem a
coluna final. O teste tem dentes.

**Desvio documentado e aprovado**: ele acrescentou `$acc[$e] ??= ['soma'=>0,'n'=>0]` no
cálculo de gargalos. Sem isso o bucket `'finalizado'` — que existe na esteira da Walk mas
não está em `PROD_ETAPAS_QTD` — geraria *undefined array key* a cada request. Correção
mínima, no lugar certo, e ele explicou o porquê no código.

**Melhoria real que o plano pedia e ele entregou bem**: o gargalo agora percorre a
esteira **de cada ficha**. Com a lista fixa, uma ficha Walk mediria `arremate → estoque`,
etapa que ela nunca marca — a cadeia quebrava e `finalizado → envio` nunca era medido.

### ✅ 201 executado e revisado (2026-08-06)

Executor: subagente Sonnet. Revisão feita re-rodando os critérios.

**Verificado por mim**: escopo de 3 arquivos exatamente como previsto e
`git diff -- web/assets/` **vazio** (a arte da placa não foi tocada, que era uma STOP
condition); gate de sintaxe (49 PHP + 12 JS, zero erro); a coordenada gravada é a
calibrada por pixel-scan (`l:880 t:3300 w:1080 h:54`); regressão do 199 segue `OK: 10/10`
e as duas suítes shell verdes.

**O critério que mais importava passou**: `grep -c "'data_entrega')"` foi de **4 para 2**.
Isso prova que ele converteu também os dois caminhos que preenchem o `<input type="date">`,
e não só os dois que pintam a folha. Se tivesse feito só a pintura, o papel sairia certo
e **o campo do formulário abriria vazio** ao reabrir uma ficha Walk salva — o defeito
silencioso que este plano existia para evitar.

**Risco de *temporal dead zone* checado e descartado**: `EH_DATA` é `const` declarada na
linha 307 e usada em funções definidas antes (linhas 157 e 539), mas as duas só são
chamadas por interação do usuário (clique em "Restaurar rascunho" e carregar ficha),
muito depois de o script terminar de carregar.

**⚠️ Pendente**: a prova visual (Passo 5) **não foi executada** — mesma causa dos outros:
login só por OAuth/OTP. **Neste plano isso pesa mais que nos outros**, porque a única
verificação que vale para posição de texto sobre uma imagem é o olho. Antes de mesclar:
abrir uma ficha Walk, preencher a data de envio e conferir no preview **e no PDF
exportado** que a linha cai abaixo de "data de entrega:" sem encostar no selo de
prioridade nem nos checkboxes DTF/FOTOLITO.

### ✅ 199 executado e revisado (2026-08-06)

Executor: subagente Sonnet em worktree isolado. Revisão feita re-rodando os critérios,
sem confiar no relatório dele.

**Verificado por mim, não pelo executor**: gate de sintaxe (49 PHP + 12 JS, zero erro);
todos os critérios de grep; o teste `deploy/test-etapas-da-ficha.sh` → `OK: 10/10`; e a
**mutação** — quebrando o fallback de legado numa réplica, o teste falha no caso 9
(`got='aberta' esperado='concluida'`, exit 1). O teste tem dentes. Regressão:
`test-loja-vendas.sh` e `test-merge-clientes.sh` seguem verdes. Escopo: exatamente os
9 arquivos previstos, nada a mais.

**⚠️ Pendente**: o Passo 9 (prova de ponta a ponta no navegador) **não foi executado** —
o app só aceita login por Google OAuth ou OTP por e-mail, e não há credencial de teste
no ambiente. O executor reportou isso em vez de inventar, que é o comportamento certo.
Mitiguei estaticamente (nenhuma referência órfã a `ETAPAS`; os 3 símbolos novos existem
em `app-shared.js`; as 3 páginas que carregam `app-ficha.js` carregam o shared antes),
mas **erro de runtime dentro de função só aparece abrindo a tela**. Abrir a aba Produção
uma vez antes de mesclar fecha esse risco.

### 🔴 Dois defeitos MEUS que a execução revelou — aplicam-se aos planos 200-202

1. **`FICHA_ETAPAS` era usada em 3 lugares, não 2.** O plano 199 mandava corrigir as
   ações `processo` e `etapa_meta` e esquecia a `ajustar` (`api/ficha.php:274` na base).
   Seguir o plano ao pé da letra deixaria um *fatal error: Undefined constant*. O
   executor detectou, corrigiu minimamente e documentou — desvio correto.
   **Lição**: ao remover uma constante, o plano tem que mandar `grep` por TODOS os usos,
   não listar os que o autor lembrou.
2. **Dois critérios `grep -c` do plano estavam errados** — um por citação de shell
   (`\$` vira `$` dentro de aspas duplas antes do grep ver), outro por contar o próprio
   comentário que o plano manda colar. O executor manteve a explicação e verificou o
   intento por outro caminho, em vez de apagar comentário para o número bater. Foi o
   julgamento certo, e é a terceira vez que esse erro aparece nos meus planos.

**Ordem**: 199 primeiro, sozinho. Depois 200, 201 e 202 podem ir em paralelo — os três
mexem em arquivos disjuntos (`op.php`/`api/op.php` · `ficha.php`/`app-ficha.js` ·
`api/producao.php`/`app-painel.js`), com uma exceção: **201 e 199 tocam ambos
`api/ficha.php`** (a listagem), então 201 só começa depois do 199 mesclado.

⚠️ **Aprovar os 4 separadamente não é aprovar a combinação.** Os três dependentes
consomem o mesmo helper; se o 199 mudar de forma durante a execução, os outros três
precisam ser relidos, não só rebaseados.

**Ainda não coberto** (o operador não pediu, e eu não inventei):

- Relatório de pontualidade cruzando `data_envio` (planejado) com `processo.envio.ts`
  (realizado). Os dois dados passam a existir; ninguém pediu o cruzamento.
- Mostrar quem assinou no card do kanban — `api/producao.php` não devolve `por` hoje.
  Se for pedido, o nome precisa de `esc()`: virou texto de página pública.
- `web/app-gestao.js` continua com a lista fixa de 5 etapas. É **código morto**
  (`app-gestao.js:13-15` + `roles.php:54`); se `'processos'` voltar a
  `GES_TABS_VALIDAS`, aquele arquivo precisa ser convertido **antes** de religar.

## ✅ LOTE 173-182 FECHADO — 10 de 10 no ar (2026-08-05)

`main` em `c9d54cc`. PRs **#29 a #39** mesclados. Estado verificado por mim ao fechar:

- **CI**: 6 runs consecutivos verdes
- **Suíte**: 18/18, e o contador do workflow bate (18 = 18)
- **Produção**: `login.php` → 200 com formulário; páginas → 302; `inc/` → 403; webhook → 401
- **Deploys**: verdes, e desde o 176 todos passam por gate de sintaxe antes do mirror

### 🔴 Duas ações que dependem do operador

1. **Rotacionar a `ANTHROPIC_API_KEY`.** Ela está no cofre de secrets do repositório
   (confirmado por `gh secret list`), sem nenhum workflow usá-la. O plano 180 impede
   que volte a ser depositada — mas **não desfaz o tempo em que esteve lá**.
2. **Re-copiar a skill** `docs/painel-atualiza.SKILL.md` para
   `~/.claude/skills/painel-atualiza/`. O commit do 181 não atualiza a cópia
   instalada, e é ela que o agente executa. Sem isso, ele continua lendo a versão
   que manda refazer a coleta e afirma que o Actions está morto.

### Dívidas registradas (decisão do operador, não falha)

- Os 3 workflows que transportam segredo (`sync-config`, `diag-server`,
  `update-session-config`) seguem com `StrictHostKeyChecking=no` — falta um secret
  com a chave do host. `deploy/deploy-manual.sh:46` é o exemplar.
- `deploy.yml` também não verifica o host (não transporta segredo, só publica).
- Sem o cache do `loja_cache.json`, a coleta refaz ~1.444 GETs por run. **Observe a
  coleta das 06:13** — se esbarrar em 429, a saída é cachear só o `catalog` (a PII
  está em `items`, confirmei), o que é plano de código.
- A guarda do `deploy-data.sh` continua conferindo só o bloco `ai`, nunca os números.
- `inc/mailer.php` responde 409 em produção enquanto os outros includes respondem
  403. Não é 500, não vaza conteúdo, o login funciona — e **não medi antes do
  deploy**, então não afirmo que seja novo.

### As 4 lições de método deste lote

1. **Só a mutação prova.** Fazer um teste executar não prova que ele afirma algo — foi
   assim que se descobriu que `test_loja_catalogo.py` testava a si mesmo.
2. **`grep` não é verificação.** No 178, o mesmo `grep -c` deu 1 na versão correta e
   na versão com bug. Onde o plano puder exigir um teste, exija.
3. **Ler o `--help` antes de afirmar o que um comando faz.** O Step 3b do 181 pediu
   um modo de reuso que não existe.
4. **Ler a assinatura antes de mandar mudar um retorno.** O Step 3 do 178 mandou
   devolver dict de uma função que retorna lista.

As três últimas são erros meus, todos pegos pelos executores.

---

## Lote 2026-08-05 (improve deep) — a auditoria profunda (173-181)

Pedido do operador: *"pode criar os planos que precisar para arrumar toda essa
parte, planeje bem"*, depois do deploy dos planos 168+169.

**Escala**: 8 frentes em paralelo cobrindo as 9 categorias do playbook, sobre as
**24.209 linhas escritas à mão** do repo (14 páginas PHP, 12 JS, 21 endpoints, 12
includes, collector Python, 10 scripts de deploy, 6 workflows).
**95 achados brutos → 50 consolidados + 4 de direção.** Destes, os que abri e
confirmei linha a linha viraram os 9 planos abaixo.

| Plano | Título | Prioridade | Esforço | Risco | Depende de | Status |
|---|---|---|---|---|---|---|
| 173 | O webhook nunca apaga os itens de um pedido sem ter com que substituí-los | **P1** | S | BAIXO | — | ✅ **NO AR** · PR #30 mesclado, deploy verde em `a295f1a` |
| 174 | As fronteiras de papel param de vazar (PII, token de escrita, IP forjável) | **P1** | M | MÉDIO | — | ✅ **NO AR** · PR #33 mesclado, deploy verde em `5d5e61e` |
| 175 | O login para de falhar em aberto (teto de OTP + mailer) | **P1** | S | MÉDIO | — | ✅ **NO AR** · PR #31 · operador confirmou o e-mail · deploy verde em `47d20f8` |
| 176 | O CI barra o que não deveria subir (sintaxe, PII, testes que já existem) | **P1** | M | MÉDIO | — | ✅ **MESCLADO** · PR #34 · CI verde em `57099a6` |
| 177 | Os quatro testes que passam sem testar nada param de mentir | **P1** | S | BAIXO | — | ✅ **MESCLADO** · PR #32 · CI verde em `a5a9055` · gerou o **182** |
| **182** | **O teste de PII do catálogo passa a testar o código de verdade** | **P1** | S | BAIXO | 177 | ✅ **MESCLADO** · PR #38 · nasceu da mutação do 177 |
| 178 | Falha de rede para de virar número zero com cara de medição | **P1** | M | BAIXO | — | ✅ **MESCLADO** · PR #36 · com **errata no Step 3** (erro do plano) |
| 179 | O histórico não regenerável para de correr risco de escrita interrompida | **P1** | S | BAIXO | — | ✅ **MESCLADO** · PR #37 |
| 180 | O CI para de espalhar PII de cliente e de tratar segredo como texto solto | **P1** | M | MÉDIO | — | ✅ **MESCLADO** · PR #35 |
| 181 | A documentação para de mandar fazer à mão o que já é automático | P2 | S | BAIXO | — | ✅ **MESCLADO** · PR #39 · com **errata no Step 3b** (erro do plano) |

### Ordem sugerida e por quê

1. **173** primeiro — é o único que destrói dado **irreversível**. Cada dia que
   passa é mais pedido perdendo os itens.
2. **176** e **177** logo em seguida: são os que impedem a recorrência de todo o
   resto. Depois deles, quebrar o painel com erro de sintaxe deixa de ser possível
   e o CI para de reportar verde falso.
3. **175** e **174** — o caminho de autenticação e as fronteiras de papel.
4. **178**, **179**, **180** — integridade do que a coleta publica e higiene do CI.
5. **181** por último: documentação que descreve o estado depois dos outros.

### ⚠️ Colisões entre planos deste lote

Três planos mexem no **número da guarda de contagem** de `.github/workflows/testes.yml`
(`-ne 15`), porque cada um cria um arquivo de teste novo:

- **173** cria `test_webhook_itens.py` — ✅ **já executado: o contador foi de 15 para 16** (PR #30)
- **178** cria `test_rede_nao_vira_zero.py` — deve ir para **17**
- **179** cria `test_history_atomico.py` — deve ir para **18**

Cada um manda ajustar para `ls collector/test_*.py | wc -l`. **Se forem executados
em paralelo, o número diverge** — o último a mesclar precisa reconferir. Os três já
carregam o aviso.

⚠️ **178 e 179 serão escritos contra um `testes.yml` que ainda diz `15` no `main`**
enquanto o PR #30 não for mesclado. Se algum deles rodar antes do merge, o executor
vai ver `15`, não `16` — o aviso do próprio plano (`ajuste para o valor certo e diga
isso no relatório`) cobre o caso, mas o revisor precisa conferir na hora de mesclar.

**176 e 177 tocam `testes.yml` em regiões distintas** (176 nos `paths` e nos steps
novos; 177 no laço). Merge deve fechar limpo, mas confira.

### ✅ O 182, provado no formato antes/depois — e a ironia do meu 9º `grep` errado

Mutei o código **real de produção** nas duas versões:

| versão | mutação | teste |
|---|---|---|
| **antes** (com a cópia `_emitir`) | `clientes` no dict de `run_loja` | **VERDE** — o vazamento passava |
| **depois** (plano 182) | a mesma mutação em `catalogo_enxuto` | **VERMELHO** — `vazou chave de PII: {'clientes'}` |

**A ironia**: o plano 182 foi escrito por mim **hoje, já sabendo** do padrão dos
critérios `grep` errados — e ainda assim errou **três** deles (`catalogo_enxuto(body`,
`_emitir`, `collect.catalogo_enxuto`), todos pela mesma causa: o docstring que o
próprio plano manda colar cita os nomes em prosa.

Ou seja: **avisar o executor funcionou** (ele reportou em vez de adaptar, nas 9
ocorrências), mas o conserto de fundo — escrever critérios que não se auto-violam —
eu não apliquei nem ao plano que escrevi ciente do problema. A conclusão prática
está registrada acima: prefira exigir **um teste** a exigir um `grep`.

### 🔬 A prova de atomicidade do 179 — o que a interrupção real faz

O teste do executor prova que o upsert funciona. **Isso não prova atomicidade.**
Montei 10 dias de histórico e injetei uma exceção na 5ª de 11 linhas da escrita:

| | resultado |
|---|---|
| **com a correção** | arquivo original **intacto**: 10 linhas, todas JSON válido |
| **com o `open("w")` antigo** | **4 de 11 linhas** — 6 dias evaporaram |

O `.tmp` que sobra da tentativa falha é lixo detectável, não perda; o upsert
seguinte funciona normal. `wc -l` e md5 dos 4 arquivos de `data/history/` idênticos
antes e depois.

Observação do revisor: `_append_jsonl` (linha 61) usa `open("a")`, que não trunca —
e é **definido e nunca usado**. Código morto, não um segundo ponto de risco.

### 📌 `grep` não é verificação — a prova mais limpa disso veio do 178

Ao mutar o `collect.py` de volta ao estado com bug, o critério
`grep -c 'dash = {}'` deu **1 nas duas versões** — porque no código original a
linha existe, só que **dentro do `except`**, que é exatamente o defeito. O grep não
viu diferença nenhuma.

**O teste viu.** Ficou vermelho na versão com bug e verde na corrigida.

Isso fecha o argumento sobre os meus critérios `grep -c` errados (abaixo): o
problema não é só o número — é que contar ocorrências de texto nunca prova
comportamento. Onde o plano puder exigir um teste em vez de um `grep`, exija.

### 🔴 O buraco do `secrets.env` era EXPLORÁVEL, não teórico (plano 180)

O plano descrevia o risco. Eu montei o ataque e ele **funcionou**: com o valor
`x$(touch CANARIO)y` e o `printf` cru antigo, o `source` do `deploy-data.sh`
**executou o comando** e criou o arquivo canário. Com o escape, não injeta e o valor
chega intacto.

Ou seja: o valor de um segredo rodava comandos dentro do processo que segura a chave
de deploy. Não disparava porque as senhas atuais são benignas — era uma mina esperando
a próxima rotação. 12 casos de escape verificados (7 do plano + 5 meus).

### ⚠️ Anomalia em produção que NÃO sei explicar (registrada, não diagnosticada)

Depois do deploy do 175, `https://painelemaus.site/inc/mailer.php` responde **409**,
enquanto os outros 8 includes (`otp`, `db`, `util`, `roles`, `auth`, `bootstrap`,
`clientes_db`, `loja_client`) respondem **403**. Estável em 3/3 tentativas.

**O que posso afirmar**: não é 500 (nenhum erro de PHP), nenhum dos dois códigos vaza
conteúdo, e o login funciona (`login.php` → 200 com o formulário, `auth_start.php` →
405, vivo).

**O que NÃO posso afirmar**: se é novo. Não medi esse arquivo antes do deploy. Não vou
atribuir a causa ao nome do arquivo nem a regra de WAF sem prova — se alguém precisar
saber, o caminho é comparar com o log do servidor.

### 🔴 AÇÃO DO OPERADOR: a chave paga da Anthropic ESTÁ no cofre de secrets do repo

**Confirmado por `gh secret list` em 05/08/2026**: `ANTHROPIC_API_KEY` está entre os
24 secrets do repositório. Ou seja, `collector/sync_secrets.py --apply` já foi rodado
alguma vez, e a hipótese do plano 180 é **fato**.

O `coleta-diaria.yml:16-18` declara que *"a chave paga da API da Anthropic/Claude
nunca entra neste ambiente"* — e nenhum workflow a consome de fato (o texto de IA vem
da skill `painel-atualiza`, local). Ela está lá sem uso, só ampliando superfície.

**O plano 180 a remove da lista que vai para o Actions. Isso não basta.** Remover
apaga do cofre; **não desfaz o tempo em que esteve lá**. A resposta certa é
**rotacionar a chave** no console da Anthropic. Isso é ação sua — o executor não deve
(e não vai) tocar em credencial.

### ✅ Respondido pelo run real: o runner tem `php` e `sqlite3`

O plano 176 deixou em aberto se o `ubuntu-latest` traria os binários que os testes
shell exigem. O merge respondeu: **CI verde em `57099a6`**, com
`test-loja-vendas.sh` (15/15 checks) e `test-merge-clientes.sh` rodando de verdade.
Não precisou de `setup-php` nem de `setup-node`.

### ⛔ Dívida registrada: os 3 workflows que transportam segredo seguem sem verificar host

O Step 5 do plano 180 previa duas saídas. Conferi: **não existe secret com a chave do
host** (`SSH_KNOWN_HOSTS` ou equivalente) entre os 24 do repositório. Então
`sync-config.yml`, `diag-server.yml` e `update-session-config.yml` **continuam** com
`StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null` — inclusive o
`sync-config.yml`, que baixa e re-envia o `painel-config.php`, o arquivo que carrega
os segredos de produção.

Decidi que o executor **documenta e segue**, em vez de parar o plano inteiro: os
outros passos do 180 são independentes e valem por si. Criar o secret com a chave do
host é decisão do operador — `deploy/deploy-manual.sh:46` é o exemplar de como ficaria.

### ⚠️ Meus critérios `grep -c` erraram 7 vezes neste lote — todas pegas pelos executores

Padrão: escrevo `test $(grep -c 'X' arquivo) -eq 1` contando só as ocorrências no
**código**, e esqueço as que estão dentro do **comentário que o próprio plano manda
o executor colar**.

| plano | critério | real | a ocorrência extra |
|---|---|---|---|
| 177 | `grep -c '__main__' = 1` | 2 | "Sem este bloco `__main__`…" |
| 177 | `grep -c '15 testes' = 0` | 1 | "4 dos 15 testes" — frase historicamente correta |
| 174 | `grep -c 'TRUSTED_PROXIES' = 1` | 2 | "…listar em `TRUSTED_PROXIES` no painel-config" |
| 175 | `grep -c "expires_at = 0" = 4` | 5 | o comentário explicando o mecanismo |

(Mais dois no lote anterior: 168 e a integração 168+169.)

**Por que importa**: um critério errado empurra o executor a *editar o comentário*
para o número bater — apagando justamente a explicação que dá valor à mudança. Um
deles escreveu que não adaptaria "porque seria forçar o número em vez de reportar a
divergência". Estava certo.

**O conserto, aplicado a partir do 176**: preferir `-ge 1` a `-eq N` quando o número
exato não importa, ancorar o padrão no código (`grep -c '^\s*\$temItens = array_key_exists'`)
em vez da palavra solta, e **avisar o executor** de que os critérios podem estar
errados e que a divergência deve ser reportada, nunca contornada.

### ⛔ O 175 está pronto e NÃO pode ser mesclado sem esta resposta

O plano 175 faz o login **falhar** quando `MAIL.PROVIDER` está ausente ou fora da
lista — é o ponto dele: hoje cai em modo `log` silenciosamente e ninguém recebe
e-mail. Mas isso significa que, **se a produção estiver hoje rodando em modo `log`
sem ninguém ter notado, mesclar o PR #31 tranca todo mundo para fora do painel** —
o OTP é o único fator de login, não há senha nem segundo fator.

Não consegui responder sozinho:
- `sync-config.yml` troca cirurgicamente só o *valor* de `RESEND_API_KEY`/`OTP_PEPPER`,
  **não** o `PROVIDER` — este vive no `config.php` escrito à mão no servidor.
- `RESEND_API_KEY` existe nos secrets do GitHub (indício forte, não prova).
- `diag-server.yml` só faz `cls -la` (lista arquivos), não lê conteúdo.
- Não há `config.php` no repo (é gitignored, e deve continuar sendo).

**A pergunta para o operador**: você recebe o código de acesso por e-mail ao entrar
no painel? Se sim, `PROVIDER` está correto e o #31 pode ser mesclado. Se você entra
por outro caminho (Google) e nunca testou o e-mail, confira o `MAIL.PROVIDER` do
`painel-config.php` por SFTP antes.

### Execução do 175 (2026-08-05) — aprovado por 12 casos + mutação

Prova independente do revisor, além dos 3 casos que o plano pedia:

| caso | com a correção | com o bug de volta |
|---|---|---|
| 4ª emissão recusada (max=3) | recusa ✅ | **passa** ❌ |
| a tabela guarda as 3 linhas | **3** ✅ | **1** ❌ |
| último código válido entra | ok ✅ | **falha** ❌ |
| replay do mesmo código | `expired` ✅ | — |
| login bem-sucedido não zera o teto | recusa ✅ | **passa** ❌ |
| faxina libera fora da janela | ✅ | ✅ |
| outro e-mail não é afetado | ✅ | ✅ |

⚠️ **Mudança de comportamento a observar depois do deploy**: o teto passa a valer
pela primeira vez, e **login bem-sucedido não zera mais o contador** (antes o
`DELETE` zerava). Com `OTP_MAX_SENDS = 5`, são 5 emissões por hora por e-mail. Se
incomodar quem entra de vários dispositivos, o ajuste é a config — **não** voltar
o `DELETE`.

O executor reportou honestamente uma divergência do plano: verificar um código
antigo devolve `wrong`, não `expired`. Confirmei a causa dele — `otp_verify` sempre
lê a linha mais nova (`ORDER BY id DESC LIMIT 1`). O que importa se mantém: código
antigo nunca valida como `ok`.

### Execução do 177 (2026-08-05) — parou numa STOP condition, e foi o certo

3 dos 4 testes estão provados por mutação (`segredos`, `retry`, `vendas_por_sku`).
O quarto revelou um defeito **que a auditoria não tinha visto** e que virou o
plano **182**: `test_loja_catalogo.py` define `_emitir()`, uma cópia manual do
bloco de `collect.py:576-581` — o docstring dela admite, "espelha o bloco de
emissão do run_loja". O teste exercita a cópia, não o original. Mutando o código
real (acrescentando `clientes` ao dict), o teste continuou **verde**.

Confirmei linha a linha: são dois lugares independentes. O teste que guarda a PII
do bot é estruturalmente incapaz de detectar a regressão que diz guardar.

**A lição, e o motivo do 182 existir**: fazer um teste *executar* (o que o 177 faz)
não prova que ele afirma algo. Só a mutação prova. Um teste que espelha a lógica de
produção testa a si mesmo.

### Execução do 173 (2026-08-05) — aprovado, com um achado a mais

Executor em worktree isolada, revisão independente com **mutação** nos dois lados.
Escopo limpo: exatamente os 4 arquivos previstos.

**O plano previa 3 casos; a prova do revisor rodou 6 e encontrou um quarto caminho
destrutivo que o plano não tinha visto**: `itens: null` explícito **também** apagava,
porque o `?? []` do PHP converte `null` em lista vazia. A guarda escolhida
(`array_key_exists && is_array`) já cobre — mas por sorte de desenho, não por
previsão. Fica a nota: ao auditar um `?? []`, `null` e ausente colapsam no mesmo
ramo, e só um dos dois costuma estar no teste.

| caso | com a guarda | com o bug revertido |
|---|---|---|
| sem a chave `itens` | 2 ✅ | **0** ❌ |
| `itens: null` | 2 ✅ | **0** ❌ |
| `itens: []` | 0 ✅ | 0 |
| substituição por 3 | 3 ✅ | 3 |

Lado Python: `test_webhook_itens.py` submetido a mutação — revertendo a guarda,
`test_sem_chave_itens_preserva` fica vermelho na asserção certa. Não é teste
decorativo. Suíte 16/16 verde; `seed_from_exports` (o importador de CSV) intacto.

**O que ainda não foi feito**: medir o estrago em produção. A cópia local está
limpa (1 pedido sem itens — cancelado, valor 0), mas **ela não é a que sofre o
defeito**: quem a alimenta é a coleta, e a coleta sempre traz `itens`. Quem apanha
é o `clientes.sqlite` do servidor, escrito pelos webhooks PHP. A consulta está no
plano; rodar exige SFTP.

### Os 5 achados mais graves, confirmados por mim

1. 🔴 **Os dois webhooks apagam `pedido_itens` incondicionalmente** e regravam de um
   `itens` que pode não vir (`web/inc/clientes_db.php:328`, gêmeo em
   `collector/clientes_db.py:382`). O webhook é DELTA: item perdido **não volta**.
   Atinge preferencialmente os pedidos recentes — cada mudança de situação (pago →
   separação → enviado → entregue) é uma nova chance de perder. → **plano 173**
2. 🔴 **`pedido` está no whitelist do `loja_proxy.php`**, que devolve o JSON CRU da
   Loja Integrada. O portão é `ACCESS['loja']`, que inclui `social` e `vendedor` —
   os mesmos papéis que `GESTAO_SUB['clientes']` barra da aba Clientes. → **174**
3. 🔴 **O rate limit de OTP nunca disparou.** `otp.php:24` faz
   `DELETE FROM otps WHERE email=?` cinco linhas depois do `COUNT(*)` da linha 17 —
   a tabela nunca tem mais de 1 linha, o teto de 5 nunca é atingido. No único fator
   de login. → **175**
4. 🔴 **4 dos 15 testes (27%) saem `rc=0` sem executar asserção nenhuma** —
   `test_segredos`, `test_retry`, `test_loja_catalogo`, `test_vendas_por_sku` não
   têm bloco `__main__`. O CI reporta "15/15 passaram". Quando validei isso no plano
   171, contei processos que saíram zero, não asserções que rodaram. → **177**
5. 🔴 **13 mil linhas de PHP/JS aterrissam em produção sem `php -l` nem
   `node --check`** — `deploy.yml` tem 3 steps (checkout, mirror, aviso) e
   `testes.yml` só dispara em `collector/**`. Sem build, sem staging, sem rollback.
   → **176**

### Achados confirmados que NÃO viraram plano (registrados para não se perderem)

Todos foram conferidos; ficaram de fora por leverage menor, não por dúvida.

- **`SEC-04`** — `web/op.php` (a **única** página sem login, aberta por QR no chão
  de fábrica) tem `innerHTML` sem `esc()` nas linhas 304, 323 e 328, embora o
  arquivo **defina** `esc()` na linha 127 e o use corretamente em outros pontos.
  Nome de cliente com `&` ou `<` quebra o cabeçalho. Bom candidato a plano próprio.
- **`CORR-04`** — `web/api/op.php:212-230`: o caminho LEGADO do apontamento não tem
  o piso 0 que o caminho novo (linhas 190-195) tem, com comentário explicando que
  "um POST forjado furava". `producao_apontamentos` é append-only e tudo lê `SUM(qtd)`.
- **`CORR-21`** — `PEDIDO_PAGO_SQL` com `situacao` NULL vira NULL (lógica de 3
  valores), não `false`: o pedido some das DUAS pontas (nem pago, nem não-pago) mas
  continua no `COUNT(*)`. Exige medir quantas linhas têm NULL em produção antes.
- **`CORR-13`/`CORR-22`** — `deploy/deploy-clientes-db.sh` escreve direto por cima do
  `clientes.sqlite` vivo (deveria subir com nome temporário e renomear), e decide o
  galho "primeiro seed" por saída vazia de `cls`.
- **`CORR-19`** — a guarda de IA do `deploy-data.sh` captura `2>&1`, então erro do
  lftp entra na mesma variável da listagem e vira "primeira publicação" → "Seguro".
- **`CORR-08`** — `sync-config.yml` detecta que o painel quebrou e vai embora
  deixando o config quebrado no ar; e o health-check só reage a **exatamente** 500.
- **`DEBT-01`** — ~230 linhas mortas em `app-gestao.js` (o bloco `processos`,
  inalcançável desde que saiu de `GES_TABS_VALIDAS`) e `loja_write.php`.
- **`DEBT-02`** — 22 dos 24 pontos de fetch do front mostram sessão expirada como
  "painel quebrado"; só `app-admin.js` e `app-ficha.js` redirecionam para o login.
- **`DEBT-03`** — `metas.php:121` carrega `app-ficha.js` (1.107 linhas, 54 KB) sem
  usar nada dele.
- **`DEBT-07`** — o CTR do intervalo personalizado de Anúncios é **média de médias**
  (`app-anuncios.js:203-204`, com o comentário do próprio autor admitindo), sob uma
  legenda que promete "recorte exato".
- **`SEC-10`** — `https://unpkg.com/lucide@latest` (sem versão, sem SRI) em 13
  páginas, enquanto Tailwind, Chart.js e JSZip ao lado estão todos pinados.
- **`SEC-07`** — `DATA_DIR` aponta para dentro do docroot, ao contrário de `DB_PATH`,
  `PRIV_DIR` e `CLIENTES_DB_PATH`. A proteção é uma linha de `.htaccess`.
- **`DEBT-04`** — o CI roda `uv run` sem `--locked`; `requires-python = ">=3.9"`
  (EOL) obriga o lock a resolver para um Python que ninguém usa.
- **`DEBT-09`** — 2.924 linhas de Shopify (código + 776 linhas de teste) no CI, para
  um subsistema PARADO por decisão registrada.

### Direção (opções para o operador, não defeitos)

- **`DIR-01`** — a tabela `audit` já registra cada entrega de webhook, cada rejeição
  de token e cada erro, com IP e timestamp. São **45 chamadas de `audit(...)`** em
  `web/` e **uma** leitura (`bot_cliente.php`). A resposta para "o webhook ainda
  está entregando?" já está no banco e ninguém consegue olhar sem abrir o sqlite por
  SFTP. Uma tela custa pouco.
- **`DIR-02`** — não existe conferência do pipeline de entrada: se a Loja Integrada
  parar de entregar, a tela continua mostrando o último estado com cara de estado
  atual. `registrar_webhook.py` só cadastra e remove; não lista nem confere.
- **`DIR-03`** — o bot de WhatsApp lê o catálogo do retrato de ontem
  (`loja_catalogo.json`, 1×/dia) enquanto `api/produtos.php` já serve `?indice=1` e
  `?estoque=1` da tabela que o webhook mantém em tempo real. Preço errado numa
  conversa é assunto de CDC art. 30.
- **`DIR-04`** — a matriz de papéis vive em **três** cópias (`roles.php:45-57`,
  `roles.php:66-75`, `app-gestao.js:16`) mantidas por edição sincronizada em duas
  linguagens, no arquivo de maior churn do repo.

### Rejeitado na conferência

- **"`loja_api._get_json` ficou sem o teto de 60 s do backoff"** — FALSO. Abri
  `collector/loja_api.py`: a linha do `backoff = min(backoff * 2, 60)` está lá, com
  o comentário do incidente de 18/07. Um plano escrito em cima disso mandaria
  acrescentar código que já existe.
- **"Dois escritores automáticos brigam por `data/history/`"** — NÃO PROCEDE hoje.
  Os plists estão como `.disabled` em `~/Library/LaunchAgents/` e `launchctl list`
  não mostra nenhum agente `emaus`. A automação do Mac está desligada; só o CI
  escreve. O que sobrou de real (escrita não-atômica, push sem rebase) virou o
  plano 179, com a correção registrada lá.
- **"Falta `busy_timeout`/WAL em `clientes_db()`"** — rejeitado pela própria
  auditoria: o PDO_SQLITE já aplica 60 s por padrão, e WAL quebraria o
  `deploy-clientes-db.sh`, que move um arquivo só por SFTP (sem `-wal`/`-shm`).

### O que NÃO foi auditado

- **Nada foi executado em navegador** nem contra o banco de produção. Vários achados
  trazem a consulta de medição no esboço, mas os números de produção (quantos
  pedidos já perderam itens, quantas linhas têm `situacao` NULL) não foram medidos.
- `collector/.venv/`, `node_modules/`, `shopify-app/` — excluídos de propósito.
- `web/app-studio.js` levou passada mais rasa (editor local, sem dado de servidor).
- O repositório do bot de WhatsApp é outro repo e ficou fora.

## Lote 2026-08-04 · noite — Actions destravado (170-171)

**O GitHub Actions voltou em 04/08/2026.** Ficou morto de 10/07 a 04/08 (60/60 runs
em `startup_failure` a 0s). **Era billing — método de pagamento ausente**, apesar de
Pro ativo e uso $0. Registrado com o teste de 1 comando em
[[actions-quebrado-billing]]: plano ativo, uso zero, `enabled:true` e YAML válido
**não provam nada**; a única prova é disparar e ver.

| Plano | Título | Prioridade | Esforço | Status |
|---|---|---|---|---|
| 170 | Publicar nunca apaga a IA autoral, e o deploy do CI para de divergir | **P0** | M | **MERGEADO** (PR #23) · 2 rodadas de revisão |
| 171 | Os 15 testes do collector passam a rodar no CI | **P1** | S | **MERGEADO** (PR #23) |
| 172 | A coleta diária volta a rodar sozinha, no Actions | **P1** | M | **MERGEADO** (PR #24) · **run real verde, verificado em produção** |

### 172 — a coleta diária está no ar

`cron: "13 9 * * *"` = **06:13 em São Paulo**, mais disparo manual. Minuto ≠ 0 de
propósito (em ponto todo mundo agenda e o GitHub atrasa a fila).

**O passo que faz o plano existir**: `_ai_a_gravar()` lê o texto anterior **do disco**,
e num checkout de CI os JSON não existem (gitignored) → `prev={}` → `--no-ai` grava
`"ai": null`. Com a guarda do 170 no lugar isso não destrói nada — o job
**falharia todo dia sem publicar nunca**. Correto e inútil. A correção é dar ao CI o
mesmo ponto de partida do Mac: baixar do servidor o que está no ar.

**A ordem é o desenho**: restaurar credenciais → restaurar `web/data/` → conferir que
a IA restaurada é real → cache → coletar (`--no-ai`) → conferir que a IA sobreviveu →
publicar (sem `--force`) → commitar `data/history/`.

O executor foi **além do plano** num ponto certo: fez **duas** provas positivas de IA
(depois de restaurar e depois de coletar), quando o plano só pedia a segunda.

**Run real, assistido** (`30949638766`, `success`, 17 passos verdes):

```
OK -> dashboard.json: _source=claude:code-max
OK -> loja.json:      _source=claude:code-max
OK -> ads.json:       _source=claude:code-max
Guarda de IA: publicar não apagaria texto autoral. Seguro.
==> Publicando web/data/ -> ***:public_html/data/
[main 46cece5] chore: coleta diária (2026-08-04)
 3 files changed, 3 insertions(+), 3 deletions(-)
   baf9952..46cece5  main -> main
```

O commit prova o **upsert por data**: a coleta manual da manhã já tinha gravado a
linha de hoje, e o CI a **substituiu** em vez de duplicar — `followers.jsonl` foi de
270.813 para 270.739 (medição mais tarde no dia), com **28 linhas antes e 28 depois**. Verificado em produção por SFTP:
`dashboard.json` 17:52, `ads.json` 18:05 (o run do CI), substituindo o deploy manual
das 08:43.

**O executor parou no Step 3 e parou CERTO**: o GitHub exige que um workflow com
`workflow_dispatch` exista na branch **padrão** antes de aceitar o disparo, e as
restrições dele proibiam mergear. Reportou em vez de improvisar um contorno (push
temporário para a main, PR, gatilho `push` só para registrar). O merge destravou e o
run foi feito na revisão.

⚠️ **Achado de plano meu, 4ª vez nesta sessão**: o script de verificação do Step 1
fazia `assert 'ANTHROPIC_API_KEY' not in txt` contra o **arquivo inteiro** — então
escrever no comentário *por que* a chave não entra também reprovaria. O executor
contornou reescrevendo os comentários sem as strings literais. Funciona, mas deixa o
comentário menos greppável. **Checagem de proibido tem que olhar linha executável,
não prosa.**

### O que continua manual, de propósito

- **O texto de IA** (skill `painel-atualiza`). `IA_VIA_API` off por default; o
  workflow roda `--no-ai` e a chave paga não entra no ambiente do CI.
- **`deploy-clientes-db.sh`** — no CI o sqlite local é sempre frio e o ramo de
  primeira-semente subiria um toco por cima de ~70 mil pedidos.

### O achado que bloqueava a coleta automática (170)

Uma coleta em checkout limpo **apagaria o texto de IA do painel**. `_ai_a_gravar()`
lê o bloco anterior **do disco** (`collect.py:466-476`) e os 4 JSON são gitignored →
no CI `prev={}` → grava `"ai": null` → `deploy-data.sh` publica por cima. Sem backup.

O `.gitignore` justifica o destrackeamento com *"o Actions morreu (billing) … a razão
foi junto"* — **premissa que caiu em 04/08**.

A guarda **não** foi para o collector: localmente ele não tem como saber que perdeu
algo, o arquivo simplesmente não existe. Quem sabe é o servidor. Foi para o
`deploy-data.sh`, que é o único caminho de publicação e protege qualquer origem.

### Revisão — o que os executores pegaram, e o que eu errei

**171 — aprovado de primeira.** Verifiquei o run real no GitHub
(`30936522433`, `success`, log com `15/15 passaram`) e fiz **mutação independente**
(quebrei `test_growth_series.py`, arquivo diferente do que ele usou): `14/15` +
`::error::falharam: test_growth_series.py` + `exit=1`. O job sabe ficar vermelho e
nomeia quem quebrou.

**170 — 2 rodadas.** Eu relatei que a guarda "falhava aberta", com um repro que
mandava `SSH_HOST=127.0.0.1`. **Estava errado**: o script faz `source
"$SECRETS_FILE"` DEPOIS, sobrescrevendo a variável — meu teste batia em **produção**,
o servidor respondia, e `"Seguro/exit=0"` era a resposta certa. O executor pegou isso
e disse na cara.

**Mas havia defeito real, outro.** Testando de forma justa (fakehome com
`127.0.0.1:1`), a versão original **pendurava**: 10 minutos sem retornar, porque o
`lftp` sem `net:max-retries` retenta ~1000 vezes. Em CI isso queima runner até o job
estourar. A corrigida **falha fechada em 15s** com mensagem explicativa, e `--force`
não contorna.

Duas decisões do executor melhores que o plano: `--force` **nunca** cobre falha de
download (estado não verificável não se força), e `net:max-retries` só na conexão da
guarda, deixando o upload real tolerante a blip.

⚠️ **Efeito colateral do teste, que o operador deve saber**: o volume de conexões SSH
durante a revisão tropeçou no `MaxStartups` do `sshd` uma vez (`Connection refused`
transitório; `nc` mostrou a porta aberta logo depois). Um laço de retry no CI pode
esbarrar no mesmo limite.

### Pendências pequenas que apareceram

- `test_ai_required.py` imprime linhas com prefixo `::error::` (é ele testando que
  payload ruim é rejeitado). O GitHub lê isso como **anotação**, então um run verde
  aparece com 2 marcações vermelhas. Inofensivo, confuso.
- O `README.md` afirma em 3 lugares (linhas 5, 68, 87) que o Actions está morto por
  billing, e **se contradiz** (linha 5 diz que coleta sozinho; linha 87 diz que não é
  caminho de coleta). Ambas agora falsas.
- `deploy.yml` usa `StrictHostKeyChecking=no`; os scripts usam `yes` + `known_hosts`
  com justificativa anti-MITM escrita. O mesmo conteúdo viaja sob dois modelos de
  confiança. Exige um secret novo — decisão à parte.
- `.painel-config.prod.php` não tem `CLIENTES_DB_PATH`, `LOJA_WEBHOOK_TOKEN`,
  `LOJA_API/APP_KEY` nem `BOT_API_TOKEN`. Reconstruir o servidor a partir dela mata o
  tempo real em silêncio.
- Os **15.294 produtos** (preço, estoque, SKU) são gravados pelo webhook direto no
  host e **existem só lá** — 0 linhas na cópia local, sem PII, sem cópia durável.

### O que fica desbloqueado

O workflow de **coleta diária** — que é o pedido original do operador — agora pode
ser escrito com segurança: a guarda impede o modo de falha que o tornava perigoso.
Os 24 secrets já estão no Actions e o collector foi escrito para CI de propósito
(`ig_api.py:22-23`).

## Lote 2026-08-04 (improve deep) — O seletor de período (168-169)

> 🟢 **NO AR desde 05/08/2026, 01:34 BRT.** Os dois mesclados juntos pelo PR **#27**
> (`main` em `69fd481`), deploy automático do `deploy.yml` verde em 49s pelo caminho
> SSH. Verificado em produção: os 7 estáticos batem **md5** com a branch revisada,
> as 7 páginas PHP respondem 302 (vivas), `api/loja_vendas.php` responde 401 nas
> três variantes (subiu e parseia), e `data/` segue 403 — o dado e o texto de IA
> não foram tocados.
>
> 🔴 **Mesclar os dois não bastava.** Cada plano estava certo sozinho; a árvore
> COMBINADA tinha 3 defeitos, dois deles fazendo o painel afirmar coisa falsa —
> justamente o que os dois planos existem para acabar. Ver "Os 3 consertos da
> combinação" abaixo. A lição: **revisar dois planos separadamente não é revisar a
> combinação deles.** `git merge-tree` limpo prova ausência de conflito textual,
> não ausência de defeito.

### Os 3 consertos da combinação (commit `2f53299`)

**1. A aba Tráfego (Gestão) ficou sem aviso nenhum.** `web/app-gestao.js:871` é o
**quarto** consumidor do componente em `modo: 'aproximado'`, e o plano 168 o declarou
fora de escopo olhando só para o layout — mas ele dependia da ressalva fixa que o 168
apagou. O mecanismo está em `app-gestao.js:819`:

```js
const w = wins[GA4_WIN === 'custom' ? '30d' : GA4_WIN] || {};
```

Escolher "Personalizado" ali acende o chip e mostra as datas, mas a tela inteira cai
**literalmente** na janela de 30 dias. A ressalva antiga dizia *"os demais números
continuam na janela de 30 dias"* — o que **naquela tela era verdade**. Sem ela, não
sobrava aviso. Agora a aba escreve a sua própria.

**2. Na Loja, o piso do seletor afirmaria algo falso.** O 168 tirava `min`/`max` de
`LOJA.pedidos` — o snapshot de 95 dias (`RECENT_DAYS`, `collector/loja_api.py:50`),
piso 2026-05-01. Mas o 169 fez o intervalo ser respondido pelo **sqlite ao vivo**, com
anos de histórico. Pedir 2026-03-01 seria recusado com *"Só temos dados a partir de
01/05/2026."* — falso. Agora a Loja **não passa `min`** e passa só `max` = hoje (data
futura não tem dado em fonte nenhuma; essa recusa é verdadeira).

**3. O `catch` do intervalo pulava a guarda de resposta obsoleta.** A guarda do 169 só
existia no caminho de sucesso. Se a chamada do intervalo A ficasse obsoleta **e**
falhasse, o `catch` repintava os números de A sob o rótulo de B — dinheiro de um
recorte com o nome de outro. A guarda agora se repete no `catch` (3 ocorrências).

### Achados registrados, NÃO consertados (candidatos a plano)

- 🟡 **`min`/`max` só guardam as BORDAS da série.** Um intervalo inteiramente dentro
  de um buraco (a série de 90d do Orgânico tem 68 pontos para 90 dias) passa na
  validação e produz o mesmo zero-com-cara-de-medição que o 168 diz matar. Conserto
  coerente: se `dailyInRange`/`trendInRange` voltar vazio, dizer "sem dado coletado
  nesse intervalo".
- 🟡 **O seletor deixou de ser sempre visível.** Saiu do header `sticky` e virou card
  no corpo: em `loja.php`, trocar de período a partir do fim da página exige rolar até
  o topo. Trade-off real do conserto. Barato: `sticky top-[Xpx]` no card.
- 🟡 **Sem estado de carregamento na Loja.** Entre "Aplicar" e a resposta do sqlite, o
  seletor já mostra o intervalo novo enquanto KPIs e rótulo ainda são do anterior.
- 🟡 **`window.__rerender` é código morto** — 4 atribuições, nenhuma chamada. O
  comentário do 169 cita "3 chamadores" e vai enganar quem ler depois.
- 🟡 **O 2º argumento de `pedidoPago` é sempre `undefined`** — o snapshot não carrega a
  chave `cancelado` (o collector já filtra). Metade da guarda fica inerte.
- 🔴 **Dívida do canal de deploy** (pré-existente, nenhum PR tocou): `deploy.yml:51`
  usa `StrictHostKeyChecking=no` + `UserKnownHostsFile=/dev/null`, enquanto
  `deploy-manual.sh:46` pina o `known_hosts` — os outros três canais SFTP do repo
  verificam, só o do CI não. E o upload não é atômico (`--transfer-all` reescreve os
  ~74 arquivos sobre os nomes vivos, sem `xfer:use-temp-file`): um POST de webhook que
  caia na janela de escrita de um `.php` pode falhar, e o webhook da LI é DELTA.
- 🟡 **`web/.htpasswd` (hash de senha Apache) está versionado** e é republicado a cada
  deploy. Resíduo do Basic Auth aposentado.


Pedido do operador, com print da tela Orgânico: *"tudo nessa parte de data
personalizada o layout ta quebrado e acho que ele está pegando somente os 30
dias"*, mais o pedido de puxar dado do Meta/GA4 sob demanda e de mover a rotina
diária para a nuvem.

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 168 | O seletor de período para de quebrar, de mentir e de aceitar data que não existe | **P1** | M | — | **DONE (revisado, aguarda merge)** |
| 169 | Na Loja, o intervalo personalizado conta dinheiro devolvido como receita | **P1** | M | — | **DONE (revisado, aguarda merge)** |

Os dois tocam `web/app-loja.js`, mas em **regiões distintas** (168 em
`bindPeriods` ~660; 169 em `windowFromRange` ~217). Podem ir em paralelo — mas
confira o merge.

#### 168 — executado e revisado em 05/08/2026

Branch `worktree-agent-af32f50c95cb75138`, commit `cc5cb8e`. Escopo: os 7 arquivos
previstos, nada além. **Não mesclado** — decisão do operador.
✅ **`git merge-tree` com a branch do 169 fecha LIMPO** (verificado, não presumido).

**O defeito foi reproduzido e medido em navegador**, num harness estático que carrega
o `periodoControl` real dos dois lados (antes = componente da base, depois = o do
executor), dentro do mesmo header `h-16 lg:h-20` + `overflow-x: clip` da produção:

| | antes | depois |
|---|---|---|
| altura do bloco ÷ altura do header | **134px ÷ 81px** | 150px em fluxo normal |
| cortado acima (fora da tela, `sticky top:0`) | **27px** | 0 |
| transborda abaixo do header | 26px | — |
| chips cortados | **os 4** | nenhum |
| bloco inteiro visível | ❌ | ✅ |

Os outros dois defeitos também foram provados por execução, não por leitura:

- **Recusa de data fora do alcance** — 5 casos pelo `periodoBind` real: antes do piso
  → *"Só temos dados a partir de 06/05/2026."*; depois do teto → recusa; invertida →
  recusa; válida → aplica; **exatamente nas bordas → aplica** (inclusivo, sem
  off-by-one). Em nenhuma recusa o `onChange` disparou — a tela não vai a zero.
- **As 4 telas exemplares seguem intactas** — chamei o componente como elas chamam
  (sem `min`/`max`, sem `dicaCustom`): campos sem `min`/`max`, sem ressalva fixa,
  ✕ de limpar no lugar, e datas de 2019 e 2030 aplicam sem mensagem nova. Era o item
  que o próprio plano marcou como o mais importante do test plan.
- **Pisos/tetos** rodando as expressões reais do executor contra o dado de produção:
  Orgânico e Anúncios 2026-05-06→2026-08-03, Loja 2026-05-01→2026-08-04. Batem.

Desvios documentados, todos julgados como procedentes:

1. 🔴 **Erro MEU no plano, pego pelo executor**: o comentário que o Step 1b mandava
   escrever continha literalmente `investimento, cliques` e `janela de 30 dias` — as
   mesmas strings que o verify do mesmo passo exige em **zero** ocorrências. Copiar ao
   pé da letra reprovaria o próprio critério. Ele parafraseou preservando o sentido.
   É a **segunda vez** que escrevo um critério que o próprio texto do plano viola
   (a primeira foi o plano 170).
2. **Guarda de null em `desenhaPeriodo`** — `buildNav()` chama antes do fetch, então
   `DATA` é `null` no primeiro desenho. Sem guarda, o boot inteiro quebraria. Conferi
   que Anúncios e Loja **não** precisam: lá o bind roda dentro do `else` que já exige
   o objeto carregado. A assimetria está certa.
3. **Card em `anuncios.php`/`loja.php` foi antes de `#content`**, não "antes do bloco
   1 · Visão geral" como o plano dizia — nessas duas páginas o corpo é montado por JS,
   então aquele bloco não existe no PHP. O executor espelhou as classes do container
   (`px-5 sm:px-8`, `max-w-[1400px] mx-auto`) e o card alinha com o conteúdo.
4. **4 comentários a mais corrigidos** (1 em `app-shared.js`, 3 nos chamadores) que
   diziam *"o componente desenha a ressalva"* — mentira criada pela própria mudança.

**Não verificado**: o painel real, com dado e sessão. O harness prova o componente e o
layout; não prova a integração com `applyOrgView`/`render`/`renderWindow` na página
carregada. Imagens em `168-antes.png` / `168-depois.png` na raiz da worktree.

#### 169 — executado e revisado em 05/08/2026

Branch `worktree-agent-a3105b41881fa158b`, commits `fc186c2` + `7cc8732`.
Escopo limpo: só `web/api/loja_vendas.php`, `web/app-loja.js`, `web/app-shared.js`.
**Não mesclado** — decisão do operador.

Verificação independente do revisor (não o relatório do executor):

- **Endpoint real executado** contra sqlite sintético com stubs de bootstrap:
  bordas inclusivas nos dois lados, separador `'T'` tratado por `date()`,
  devolvido/cancelado/aguardando fora **inclusive do ranking de itens**,
  injeção de SQL recusada pelo regex, presets intactos.
- **`windowFromRange` real** contra o snapshot, com **mutação**: removendo o
  filtro o número volta a R$ 269.018,66 — o filtro é carga viva, não enfeite.
- Guarda de resposta fora de ordem (exigida pelo revisor, não estava no plano):
  captura `de`/`ate` antes do `await` e confere **duas vezes** (pós-fetch e
  pós-parse). Sem ela, trocar o intervalo duas vezes podia pintar a receita do
  intervalo errado.

🔴 **Correção de um erro MEU no plano.** O plano dizia que a queda seria de
**3,03%** — eu calculei `DEPOIS = ANTES − 8.143,80` subtraindo só os
"Pagamento devolvido" e esqueci que o `PEDIDO_PAGO_SQL` também exclui
"Pagamento em análise" e "Aguardando pagamento". A queda real é **5,59%**.
O executor mediu certo mas explicou a divergência como "snapshot mais recente",
o que era falso (mesmo snapshot: 1.206 pedidos, ANTES idêntico ao centavo) —
os comentários no código foram corrigidos para o número certo pelo commit
`7cc8732`.

### O que a auditoria mediu

- **O corte é de layout, não do componente.** O controle vira um bloco de ~150px
  ao abrir "Personalizado", dentro de uma topbar de altura **fixa** `h-16 lg:h-20`
  (80px) com `items-center`, sob um `overflow-x: clip` que impede rolar. Atinge
  exatamente **3 páginas** — `index.php`, `anuncios.php`, `loja.php`. As outras
  quatro telas com período já põem o seletor num card no corpo e não quebram: **a
  correção já existe no repo, quatro vezes.**
- **O "só 30 dias" sai de uma frase fixa.** `app-shared.js:284-287` é a mesma
  ressalva nas três telas: fala em *"investimento, cliques"* (vocabulário de
  Anúncios, que não existe no Orgânico nem na Loja) e diz **"janela de 30 dias"
  literalmente** — clique em 7 dias e ela continua dizendo 30. O componente já tem
  a opção certa e não usada para isso (`dicaCustom`, já escapada).
- **Data fora do alcance vira zero silencioso.** Os `<input type="date">` saem sem
  `min`/`max`. Pisos reais medidos: Orgânico e Anúncios **2026-05-06**, Loja
  ~**2026-05-01**.
- 🔴 **Na Loja o intervalo personalizado soma dinheiro devolvido.**
  `windowFromRange` filtra **só por data** — sem `PEDIDO_PAGO_SQL`. Medido no
  `loja.json` de 04/08: **R$ 269.018,66 contra R$ 253.977,51**, ou seja **+5,59%**
  (R$ 15.041,15 em 39 pedidos). É o mesmo dinheiro que o Plano 153 já tirou dos
  presets — o caminho do intervalo nunca foi alinhado. Repartição:
  | situação | pedidos | valor | % |
  |---|---|---|---|
  | Pagamento devolvido - sem retorno de item | 36 | R$ 8.143,80 | 3,03% |
  | Pagamento em análise | 2 | R$ 6.797,00 | 2,53% |
  | Aguardando pagamento | 1 | R$ 100,35 | 0,04% |
  | cancelado / "Cancelado" | 0 | R$ 0,00 | — |

  ⚠️ Este bloco dizia **3,03%** até 05/08 — erro de aritmética de quem escreveu o
  plano (subtraiu só a linha "devolvido"). O número certo é **5,59%**, e a
  distinção importa: R$ 8.143,80 é dinheiro que **voltou** pro cliente, R$ 6.897,35
  é pagamento que **ainda não confirmou** (pode virar venda). Os dois saem da conta
  porque o painel inteiro usa um critério só.

### Direção: puxar Meta/GA4 sob demanda — o terreno, medido

Dividido em três casos que **não** devem ser tratados como um só:

- **Já dá, sem API nenhuma** — Orgânico dentro de 90 dias. A série diária já está
  publicada no `dashboard.json` (68 pontos com alcance/views/engajamento) e o front
  já sabe fatiar. Falta rotular, não buscar.
- **Dá, e o código já sabe** — Anúncios: `ads_api.py:98-112` já constrói
  `time_range` com datas absolutas (feito para o 60d, que a Meta não tem preset).
  GA4 é mais barato ainda: a API aceita `YYYY-MM-DD` no mesmo campo onde hoje vai
  `"30daysAgo"`. ⚠️ Mas o GA4 **não guarda nenhuma série diária** — `date` nunca é
  pedido como dimensão, então hoje um intervalo em Tráfego×Vendas não tem nada
  para fatiar.
- **Impossível** — seguidores além de ~30 dias: a Meta só retém `follower_count`
  por 30 dias (pedimos 90, veio 30). Stories somem em 24h. O único registro é
  `data/history/*.jsonl`, que não é regenerável.

⚠️ Um endpoint PHP ao vivo exigiria pôr tokens do Meta e a **chave privada do
service account do GA4 na hospedagem compartilhada** — hoje só existem no Mac e no
cofre do GitHub. Superfície de risco nova num host sem shell.

### Direção: a rotina diária na nuvem

**Tudo já está provisionado — na nuvem do GitHub, não na do Claude.** Os **24
secrets já estão cadastrados** no Actions (Instagram, Meta Ads, GA4 service account
em base64, Loja, *e* SSH/FTP de deploy). O collector foi escrito para CI de
propósito: `collector/ig_api.py:22-23` — *"collector/.env é a ÚNICA fonte;
`override=False` → secrets do ambiente vencem (Actions)"*. Existe até
`collector/sync_secrets.py`. Os 4 workflows estão `active`, e **60 de 60 runs
morrem em `startup_failure` a 0s** desde 23/07 — bloqueio de conta, não de código
(GitHub parseou os arquivos: mostra nome e ID de cada workflow).

Rotina do Claude foi **avaliada e não recomendada** para este job: exigiria os
tokens vivos dentro do prompt da rotina (hoje estão num cofre) e gastaria tokens de
modelo num trabalho que é `uv run collect.py && ./deploy/deploy-data.sh` — zero
inteligência necessária, contra a diretriz do próprio operador ([[quem-atualiza-o-que-sem-claude]]).
Fica como plano B se o billing não for destravável.

**Ideia que liga as duas direções**: com o Actions vivo, um intervalo fora do
alcance pode disparar `workflow_dispatch` com as datas — o collector já roda por
janela, os secrets já estão lá, o deploy já é automático. Seria "gerar relatório"
(minutos), não instantâneo, e **não cria segredo novo no host**.

### Achados apresentados e NÃO selecionados nesta rodada

- **CTR de Anúncios em intervalo custom é média não ponderada** — a série diária só
  traz `spend` e `ctr`, sem impressões, então a média correta é impossível a partir
  dela. Medido: 2,231% contra 2,13% reais em 30d. `app-anuncios.js:191-196`.
- **Orgânico: 7 de 9 seções ficam no preset** durante um intervalo. O 168 as faz
  **dizer** isso; fazer as pré-computadas seguirem o recorte é outro problema.
- **`window.__rerender` morto** em 4 páginas (sobra do tema escuro, plano 154) — e
  pior que morto: chama `setWindow(WINDOW)`, que zera o intervalo personalizado.
- **60d e 90d são calculados e nunca exibidos** (`PERIODO_PADRAO` só oferece
  7/14/30) — exceto como fonte oculta do re-fatiamento. Merece decisão, não deriva.

## Lote 2026-08-03 · noite (improve deep) — Coleta, automação e dado que mente (163-166)

Segunda auditoria do mesmo dia, **depois** do lote 154-162 já mergeado e no ar
(commit `7c342cc`). Três perguntas do operador, verbatim:

1. sobre o gráfico "Evolução de seguidores" (print): *"aqui precisamos arrumar,
   tem algum bug"*;
2. *"precisamos ver se a o /painel-atualiza esta atualizado para novas
   configuracoes, para nao bagunçar com webhook e coisas que salvam na host"*;
3. *"pode atualizar informacoes de coleta `uv run collect.py --no-ai` … mas nao
   pode quebrar nada do webhook que atualiza produtos, estoque e clientes de forma
   automatica … lembre-se que o painel tem que funcionar de forma automatica, usar
   o claude somente para gerar as interacoes e analises de i.a"*.

E, no meio da execução, uma quarta (print da aba Produtos): *"depois precisamos
corrigir esse … ao vivo 7 dias?"* — daí o **166**.

**A resposta direta à pergunta 3, que é a que dava medo: pode rodar a coleta.**
`collect.py` escreve num sqlite **local**, no Mac (`collect.py:402-406`). O banco
que alimenta o painel vive na HostGator e só recebe escrita dos webhooks. A coleta
não encosta nele. O único comando que atravessaria os dois mundos é
`deploy/deploy-clientes-db.sh` — e ele **não** faz parte da skill `painel-atualiza`.
O que faltava era isso estar **escrito** em algum lugar: é o **165**.

### O que a auditoria mediu (e não só supôs)

- **Seguidores**: a série do gráfico mistura duas curvas em níveis diferentes,
  ponto a ponto, porque `follower_count` do Instagram é **bruto** (quem entrou),
  não líquido. O KPI de crescimento herda o mesmo erro e **reporta o sinal
  trocado** — este é o achado grave, não o serrilhado (**163**).
- **Campos de IA órfãos**: `sugestao_anuncio` e `roteiro_anuncio` são
  **obrigatórios** (`collect.py:718`, `llm.py:792`) e não têm **nenhum** consumidor
  em `web/` desde o Plano 158. Toda semana o operador escreve um roteiro de vídeo
  completo, à mão, que vai direto para o lixo (**164**).
- **Guarda do merge de banco**: `merge-clientes.sql:56` diz que só deixa o local
  vencer "quando ele de fato viu algo mais novo", mas a coleta carimba
  `updated_at = datetime('now')` em toda linha que toca (`clientes_db.py:374`) —
  então, logo após coletar, a guarda passa sempre. **Documentado, não consertado**
  (é decisão do Plano 140 e o remédio tem risco médio) — ver **165**.
- **Webhook de produto, medido em PRODUÇÃO por SFTP**: última escrita
  `2026-07-28 00:37` (**7 dias**) enquanto o de pedido gravou **hoje**, com 97
  pedidos em 7 dias. A infra está viva. Isso **prova** o que antes era suspeita de
  15 minutos: a LI não dispara webhook de produto por venda. Logo
  `produtos.estoque_quantidade` **não desconta o que foi vendido** — o selo
  vermelho estava certo, o texto ao lado dele é que se contradizia (**166**).

### Ordem e status

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 163 | A curva de seguidores para de serrilhar e o KPI de crescimento passa a dizer a verdade | **P1** | M | — | **DONE — APROVADO** 2026-08-03, branch `advisor/163-curva-de-seguidores` (não mergeado) |
| 165 | A skill `painel-atualiza` para de mentir sobre o que a coleta mexe — e ganha cópia no git | **P1** | S | 164 ✅ | **DONE — APROVADO** 2026-08-03, branch `advisor/165-skill-painel-atualiza` (contém o 164; não mergeado) |
| 166 | "catálogo ao vivo de 7d atrás" — o selo diz a verdade, o texto é que mente | **P1** | S | — | **DONE — APROVADO** 2026-08-03, branch `advisor/166-selo-catalogo` (não mergeado) |
| 164 | Apagar as duas seções de IA de anúncio que ninguém mais lê | P2 | S | — | **DONE — APROVADO** 2026-08-03, branch `advisor/164-ia-anuncio-orfa` (não mergeado) |

### Acréscimo 2026-08-04 (167) — o operador pediu a semana

Pedido verbatim ao ver o painel: *"eu preciso do 7 dias, para termos o q foi legal
na última semana"*.

Diagnóstico ficou mais preciso que "devolver um card": o Orgânico **já tem**
seletor 7/14/30 (plano 155) e posts, engajamento, retenção, horários e IA já
obedecem. O bloco de crescimento era a única exceção, e o código admitia —
`renderGrowth()` vivia sob `// ---------- static (não-janelado) ----------`, rodava
uma vez no boot, e `applyOrgView()` não o chamava. Clicar em "7 dias" virava a
página inteira **menos** os seguidores, sem avisar.

O dado da semana já existia desde o 163 (`liquido_7d`) e **nenhuma linha do front
o lia**. Medido no histórico real: **−391 em 7d contra −205 em 30d** — a perda está
concentrada na última semana, que é exatamente o que o operador queria ver e a tela
de 30 dias escondia.

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 167 | O bloco de crescimento passa a obedecer o seletor de período | **P1** | S | 163 ✅ | **DONE — APROVADO** 2026-08-04 (2 rodadas de revisão) |

**Duas rodadas de revisão, as duas por defeito do PLANO, não da execução:**

1. **O teste que escrevi não guardava o que dizia guardar.** Ele refazia o laço de
   `analyze.WINDOWS` dentro do próprio teste, então trocar o laço do `collect.py`
   por uma lista à mão passava batido — reproduzi a mutação e a suíte ficou verde.
   Corrigido: o teste novo chama `build_growth_series()` de verdade, com
   `ig_api.follower_count_series` trocada por fixture (sem rede). Agora a mutação
   quebra com `AssertionError: ['30d', '7d']`.
2. **O rótulo mentia no fallback.** Com `dashboard.json` antigo (código no ar antes
   do dado), escolher 7d mostrava `Novos follows (7d) +4800` — o número de 30 dias
   sob rótulo de 7. É o defeito que este plano existe para tirar da tela,
   reintroduzido no caminho de fallback. Corrigido com `brutoJanela`, que faz o
   rótulo seguir o número (mesma convenção que o card de líquido já usava).

O executor sinalizou os dois em vez de dar por bom, e recusou duas vezes maquiar
código para um critério meu mal escrito passar (o `grep -c` de 3 que era 2). É o
comportamento certo.

### Revisão da execução (2026-08-03, `improve execute`)

Cada plano foi executado por um subagente numa worktree isolada, e o diff revisado
aqui — critérios re-rodados por mim, não aceitos do relatório do executor.

**163 — APROVADO.** Escopo limpo (3 arquivos, todos previstos). Fiz mutação
**independente** do executor: reimplementei o algoritmo antigo sobre a mesma
fixture e o degrau deu **7.287** seguidores (o teste quebra), contra **160** no
algoritmo novo. Contra o dado REAL do operador: 48 pontos, variação diária máxima
de **0,037%** (teto do plano: 2%), composição **27 medições + 21 interpolações e
ZERO pontos estimados** dentro da janela medida — a estimativa da API parou de
vazar para dentro do trecho medido, que era o bug. O card de Crescimento dá
exatamente **−205**, como a STOP condition exigia.

**164 — APROVADO.** Confirmei por AST que `_ads_fallback` não ficou com nenhuma
variável órfã, que `best` continua sendo lido (o plano mandava manter se fosse) e
que `candidatos_anuncio` segue vivo em `collect.py` e `web/app-anuncios.js:441` —
o uso removido no fallback era mesmo morto. O teste novo quebra sob mutação.

**166 — APROVADO com uma ressalva no PLANO, não na execução.** Um done criterion
meu estava mal formulado: `grep -c "catálogo ao vivo" → 0`, sendo que o próprio
plano mandava escrever, verbatim, um comentário que **cita** a string antiga para
explicar por que ela era errada. O executor acertou em não maquiar o comentário
para o grep passar, e sinalizou. Provei o que o critério queria dizer removendo
comentários do arquivo: **zero** ocorrências de "catálogo ao vivo", "espelho ao
vivo" ou "ao vivo de" em código executável. Testei a função `catalogoIdade` de
verdade nos 6 casos, incluindo a regressão que importa (modo snapshot volta a
ficar vermelho em 48h).

**165 — APROVADO.** Este editava um arquivo **fora do git**
(`~/.claude/skills/painel-atualiza/SKILL.md`), então a revisão foi mais dura: comparei
o resultado contra o texto original, seção por seção, e **nada foi apagado** — versão
global, não-usar-API, os 4 passos, as 5 janelas, o aviso do `git add` e o
`_ai_a_gravar` continuam intactos; o único parágrafo reescrito foi o que o Passo 5
mandava reescrever. O espelho `docs/painel-atualiza.SKILL.md` bate **byte a byte** com
a skill viva, e o frontmatter carrega (a skill aparece na lista de disponíveis).

### Como mesclar (os branches não estão mergeados)

| branch | contém |
|---|---|
| `advisor/163-curva-de-seguidores` | 163 (2 commits) |
| `advisor/165-skill-painel-atualiza` | **164 + 165** (o 165 foi feito em cima do 164) |
| `advisor/166-selo-catalogo` | 166 |

Verificado com `git merge-tree` (read-only): os três **mesclam limpo** entre si, aos
pares. 163 e 164 tocam o mesmo `collect.py` mas em regiões distantes
(`build_growth_series` ~220-400 × `_AI_REQUIRED_KEYS` na 718).

**Decisão que sobrou para o operador (163):** o card **"Tendência (7d)"
desapareceu** do Orgânico. O bloco de código do Passo 5 do plano listava 4 cards
e não incluía esse — mas as Maintenance notes do MESMO plano falavam em
*renomeá-lo* depois. Plano internamente contraditório; o executor seguiu o código
literal e sinalizou. O campo `trend` continua calculado e no payload, então
devolver o card é mudança de 2 linhas.

**Dependências e ordem sugerida**: `164 → 165`, porque o 165 documenta o schema
que o 164 muda (se o 164 não rodar, o 165 tem uma instrução explícita para pular
só o Passo 4). O **163** e o **166** são independentes de tudo e entre si —
mexem em `collector/collect.py` + `app-organico.js` (163) e em `app-gestao.js`
(166), sem sobreposição.

**Risco a avisar antes de executar o 163**: o número na tela **vai mudar e pode
ficar negativo**. É o conserto, não um efeito colateral — o painel vinha
reportando crescimento onde havia perda.

### Achado apresentado e NÃO selecionado

- **Não existe automação de coleta.** O `daily.yml` foi removido (decisão do
  operador, 27/07) e o Actions está morto por billing, então Instagram, GA4 e Meta
  Ads só atualizam quando alguém roda a skill `painel-atualiza` à mão. Um `launchd`
  no Mac resolveria — mesmo mecanismo que já supervisiona o bot de WhatsApp. Não
  virou plano: depende de decisão do operador sobre passar a rodar sozinho.

## Lote 2026-08-03 (improve deep) — Layout e organização do painel (154-161)

Pedido do operador, verbatim: *"calendário 7 14 30 e personalizado em todas as
abas que tem data"*, *"mostrar em que conta está logada"*, *"deixar o layout
apenas no tema claro, mais organizado e mais intuitivo"*, *"categorias contando
conversão geral acaba saindo errado por categoria… o masculino em si não tem
produto"*, *"ocultar roteiros do tráfego-orgânico e remover criar anúncios"*,
*"em gestão, mover metas para relatório e criar um dashboard estilo de
processos"*, *"cliente e vendas está muito confuso de entender"*, *"em
relatórios ter uma aba para os personalizados usando os relatórios da LI, só que
pegando os dados e deixando no nosso layout novo"*.

### Os três achados que definiram a forma dos planos

**1. A categoria-mãe está sendo comparada com as próprias filhas.** O operador
descreveu o sintoma; a medição no catálogo real (2026-08-03) confirmou a causa.
`collector/ga4_analyze.py` achata a árvore de 127 categorias da Loja Integrada em
**7 baldes planos** e os mostra lado a lado. `masculino` é a MÃE de `oversized`,
`street`, `slimfit` e `boxsized` — **183 dos 197 produtos** com tráfego caem sob
ele, e só **13** estão marcados apenas na mãe. Daí "muita visita, pouca conversão"
sem produto próprio: o cartão é o total do painel disfarçado de categoria.
E não dá para tornar exclusivo — 69 dos 197 produtos estão em **3 ramos de topo
ao mesmo tempo**. A saída é hierarquia + honestidade, não exclusividade (**157**).

**2. Os relatórios da Loja Integrada já podem ser reproduzidos aqui, ao centavo.**
Conferido contra o "Relatório de Vendas por data" real da LI, 27/07 a 02/08:
**7 de 7 dias, 7 de 8 colunas idênticas**. Isso prova de quebra que o
`PEDIDO_PAGO_SQL` do painel (`inc/clientes_db.php:25`) é exatamente o que a LI
chama de "pedido finalizado" — agora com oráculo externo. A coluna que não bate é
**Envio**: `collector/loja_api.py:391` não mapeia `valor_envio`, então pedido de
origem `api` fica sem frete (o webhook grava). Por isso o **161** começa com
verificação em produção antes de escrever tela (**161**).

**3. Mover Metas para Relatórios tiraria acesso de quem tem hoje.**
`ACCESS['relatorios']` foi restrito a admin+analitico **em 03/08/2026**, por
decisão registrada em `inc/roles.php:25-29`. Metas hoje é visível também para
`loja`. O **159** resolve pelo mecanismo que o repo já tem: Metas vira recurso
próprio com o público que já tinha, e o `NAV_TREE` a agrupa sob "Relatórios" —
agrupamento é apresentação, permissão é `ACCESS`.

### ✅ Decisões do operador (2026-08-03) — não reabrir

1. **"metas continuam para loja"** — `ACCESS['metas'] = ['admin','analitico','loja']`
   é requisito. Metas fica sob "Relatórios" **no menu**, sem herdar
   `ACCESS['relatorios']` (que é admin+analitico). Ver 159.
2. **"7/14/30 + personalizado para selecionar no calendário"** — o conjunto é
   exatamente esse, em **todas** as telas. Saem `60d`, `90d`, `Tudo` (Cupons) e
   `Hoje` (Processos). "Personalizado" = calendário **nativo**
   (`<input type="date">`), não widget próprio. Ver 155.
   - Compensações para não perder alcance: Cupons prefixa o campo "de" com o
     primeiro uso registrado; Clientes & Vendas ganha um ✕ que volta ao período
     completo (a base é histórica e não pode nascer filtrada).
3. **"foco total é computadores com diferentes telas e tamanhos"** — o painel é
   **desktop**. A única exceção é `op.php`, a tela de bipar QR no chão de
   fábrica, que continua sendo mobile de verdade.
   - **O que isso muda**: a faixa de verificação passa a ser **1280 / 1440 /
     1920 / 2560**, não 390px. Componente novo não precisa de par
     desktop+mobile — no plano 155 isso apaga o problema de `id` duplicado que
     existia entre as duas cópias do seletor.
   - **O que isso NÃO muda**: o drawer e o hambúrguer continuam no shell. Tirá-los
     é um diff em 11 páginas para ganhar nada; eles simplesmente deixam de ser
     otimizados. E o piso de qualidade continua: foco visível por teclado,
     contraste 4,5:1 e `prefers-reduced-motion` não são "coisa de mobile".

### Acréscimo depois da execução (162)

Pedido do operador ao ver o painel rodando: **em Metas não dava para pedir um mês
ou um ano específico** — só existiam Hoje/Semana/Mês e o total por ano. Foi
exatamente o que o obrigou a pedir "o faturamento daquele mês" na mão.

| Plano | Título | Status |
|---|---|---|
| 162 | Metas ganha período livre (mês · ano · intervalo) + Relatórios da loja vira a aba padrão | **DONE** 2026-08-03 |

### Ordem e status

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 154 | O painel passa a ter UM tema — claro — e o material de vidro sai | **P1** | M | — | **DONE (36 combinações medidas; 24 falhas de contraste corrigidas)** |
| 155 | Um seletor de período só — 7/14/30/Personalizado — nas 7 telas com data | **P1** | L | 154 | **DONE (7 telas; 44 combinações; janela=14 aberta em cupons.php)** |
| 156 | O cabeçalho passa a dizer QUEM está logado | **P1** | S | 154 (só cor) | **DONE (8 páginas; identidade do IG foi para dentro do Orgânico)** |
| 157 | Tráfego × Vendas deixa de comparar categoria-mãe com categoria-filha | **P1** | L | — | **DONE (183/13 e 158 conferidos contra o catálogo real; 8 testes + mutação; fallback testado)** |
| 161 | Os relatórios da Loja Integrada saem no painel, na hora, no nosso layout | **P1** | L | 154, 155 | **DONE (56/56 valores idênticos ao print da LI, lendo produção; Envio ENTROU; preco_venda a 8,3% fica como ressalva)** |
| 158 | Ocultar Roteiros e REMOVER Criar anúncio (com o endpoint da Meta) | P2 | S | — | **DONE (roteiros ocultos com o dado intacto; endpoint da Meta removido — ⚠️ falta apagar no SERVIDOR)** |
| 159 | Metas sai da Gestão e vira página própria, no estilo do Processos | P2 | L | 154, 155 | **DONE (paridade de número confirmada; `loja` mantém Metas e segue sem Relatórios, testado com usuário real)** |
| 160 | Clientes & Vendas passa a explicar o que está mostrando | P2 | M | 154, 155 | **DONE (período filtra a lista; busca e "sem comprar" ignoram; faixa de totais com os 2 critérios; sitColor alinhado ao PEDIDO_PAGO_SQL)** |

Valores de status: TODO | EM ANDAMENTO | DONE | BLOQUEADO (com o motivo em uma
linha) | REJEITADO (com a justificativa).

### Dependências

- **154 é a fundação.** Ele define a tabela de tokens (canvas, superfície, texto,
  hairline, primário) que 155, 156, 159, 160 e 161 consomem. Rodar um deles antes
  significa escrever componente com valor que vai mudar.
- **155 antes de 159, 160 e 161**: as três telas nascem com o seletor novo. Se o
  155 atrasar, cada uma tem um `TODO plano 155` marcado no ponto exato.
- **157 é independente** — o trabalho está no collector e numa região isolada de
  `app-gestao.js`. Pode ir em paralelo com 154/155.
- **158 é independente** e é o de menor risco. Bom primeiro PR para calibrar o
  processo.
- **159 antes de 160?** Não. São regiões diferentes de `app-gestao.js`
  (159 remove as linhas 204-683, 160 mexe em 685-1109). Fazer os dois em paralelo
  gera conflito de merge no mesmo arquivo — **rode em sequência**, 159 depois 160,
  ou aceite resolver o conflito.

### Achados considerados e REJEITADOS (para ninguém re-auditar)

- **Tornar as categorias exclusivas para "consertar" o Tráfego × Vendas** —
  rejeitado com medição: 69 de 197 produtos estão em 3 ramos de topo ao mesmo
  tempo, 64 em 2. A loja marca assim de propósito (uma camiseta oversized
  masculina em promoção É Masculino, Camisetas e Outlet). Forçar exclusividade
  inventaria um número. Ver 157.
- **Unificar o critério de venda paga em `api/clientes.php`** — rejeitado como
  ação deste lote. A divergência é **consciente e documentada**
  (`api/clientes.php:73-78`, "NÃO CONSERTAR SEM O OPERADOR"): Clientes conta
  pedido aguardando pagamento, Metas não. Medido: 0,88% no histórico, **5,8% nos
  últimos 90 dias** (R$ 15.041, 39 pedidos, 38 clientes). O plano 160 põe a
  diferença **na tela** em vez de escondê-la, e deixa a decisão de unificar com o
  operador — trocar o predicado derruba o "total gasto" de todo cliente.
- **Reescrever as ~900 ocorrências de `bg-ink-*`/`text-slate-*` para classes
  claras** — rejeitado. O Tailwind Play CDN gera o CSS a partir do
  `tailwind-config.js`; redefinir o valor da escala é **uma linha** e produz o
  mesmo resultado que um diff de 900 linhas com 900 chances de errar. Ver 154.
- **Renomear `brand.blue` → `brand.primary`** — adiado, não rejeitado. São 200+
  usos; é um diff mecânico grande competindo com uma mudança visual no mesmo PR.
  O 154 retuna o valor e comenta que o nome é histórico. Faça depois, sozinho.
- **Reproduzir "Pedidos com envio desabilitado" da LI** — rejeitado: não temos o
  campo. `forma_envio` está 100% preenchido e não distingue. Deduzir de
  `valor_envio = 0` seria errado (frete grátis também dá zero) — um relatório
  errado com cara de certo é pior que um relatório ausente.
- **Fazer o "Top 20 quem mais gastou" seguir os filtros da lista** — rejeitado
  neste lote: é um ranking histórico por decisão do plano 066, e mudá-lo muda o
  que a seção significa. O 160 **avisa na tela** que ele ignora o filtro, que é o
  defeito real (hoje ele ignora em silêncio).
- **Corrigir `collector/loja_api.py` para mapear `valor_envio`** — fora deste
  lote, mas é um bug real e merece plano próprio. Mexer em coleta custa
  rate-limit e toca a tabela `pedidos` histórica. Registrado em 161, Passo 5.
- **Criar suíte de testes de front** — não cabia em nenhum destes planos sem
  virar o plano inteiro. O repo não tem uma, e a verificação continua sendo
  `php -l` + `node --check` + navegador. Vale um plano próprio; até lá, todo
  plano deste lote traz checklist de navegador **obrigatória**, porque
  `node --check` não pega `ReferenceError` (já mordeu o repo antes).

## Lote 2026-07-23 (improve deep) — rodapé institucional + selos de pagamento na Shopify (148-150)

Pedido do operador: pegar as páginas institucionais que estão no rodapé da Loja
Integrada e recriá-las na Shopify, ajustar a coluna **INSTITUCIONAL** do rodapé
(tirar as páginas vazias, pôr as da LI, achar a de contato), e acrescentar os
selos **PIX** e **Mercado Pago** à fileira de pagamento — tudo no layout do tema
da Shopify.

**Achado que definiu a forma dos planos**: a **API da Loja Integrada não expõe
páginas de conteúdo** (sondado 2026-07-23: `/pagina/`, `/conteudo/`, `/config/`,
`/contato/` → 404). Logo, migrar página é **cópia manual** no admin (não há
export limpo), e o conteúdo/contato mora só no admin da LI e no site público
`coletivoemaus.com`. Decisões do operador (2026-07-23): o **menu** do rodapé é
**scriptado** na Admin API (reusa o padrão dos planos 132/133; escopo
`write_online_store_navigation` já concedido; footer =
`gid://shopify/Menu/260429185135`); os **selos** são feitos no **tema via Shopify
CLI** (`shopify theme pull`/edição versionada/`push` não publicado).

Frentes:
- **148** — cria as 6 páginas institucionais + Contato no admin da Shopify
  (runbook manual) e grava `collector/data/shopify_paginas_rodape.json`, a
  costura para o 149.
- **149** — script idempotente `ajusta_menu_rodape_shopify.py` que reconstrói só
  a coluna INSTITUCIONAL, **preservando as outras colunas** (o `menuUpdate`
  substitui a lista inteira). Links de página = itens `HTTP` `/pages/<handle>`
  (dispensa `read_content`).
- **150** — puxa o tema, acrescenta PIX + Mercado Pago à fileira de pagamento no
  estilo dos ícones atuais, preview em tema **não publicado**, operador publica à
  mão. Nota: selo ≠ meio de pagamento (aceitar no checkout é Configurações →
  Pagamentos, à parte).

### Status

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 148 | Recriar as páginas institucionais da LI na Shopify (runbook manual) | P2 | M | — | TODO — a API da LI não tem páginas; cópia manual no admin. Saída = `shopify_paginas_rodape.json` (entrada do 149). |
| 149 | Trocar os links do menu do rodapé (a lista INSTITUCIONAL) (script idempotente) | P2 | S | **148** | **CÓDIGO DONE + REVISADO + APROVADO** 2026-07-23 (improve execute; branch `worktree-agent-a3186eee34989322e`, commits `8a72501`→`ee99e9f`; **NÃO mergeado** — merge é decisão do operador). **MODELO CORRIGIDO ao vivo**: o rodapé não tem coluna INSTITUCIONAL — o menu `footer` (`Menu/260429185135`, "Menu do rodapé") é uma lista PLANA de 3 itens (Busca SEARCH; Quem Somos PAGE; Trocas e Devoluções PAGE); "INSTITUCIONAL" é o título do bloco no TEMA. `ajusta_menu_rodape_shopify.py` (`--plano`/`--aplicar`) substitui os itens planos do `footer` + guard anti-aninhado; `test_menu_rodape.py` 7/7 sem rede; reviso re-rodou compile+teste+`--plano` (exit 0, 0 escrita, 0 segredo). ⏳ **`--aplicar` bloqueado até o 148** criar as páginas + gravar `shopify_paginas_rodape.json`. |
| 150 | Selos PIX + Mercado Pago no rodapé (tema via Shopify CLI) | P2 | M | — | **ASSETS PRONTOS** 2026-07-23 em `plans/assets-150/` (2 SVGs no estilo da fileira + `footer-selos-snippet.liquid` inline + README com Opção A Theme Editor / Opção B CLI). Falta só aplicar no tema (pull/paste — passo interativo do operador). |
| 152 | Webhook de PRODUTO da Loja Integrada (produto/preço/estoque em tempo real, sem Claude) | **P1** | M | — | **IMPLEMENTADO (não-mergeado)** 2026-07-27 — o webhook de produto EXISTE (`PUT /webhooks/v1/produto`; 405 vs 404 no probe + "Webhook Produtos" na coleção Postman). Prontos: endpoint `webhook_loja_produto.php`, `clientes_db_upsert_webhook_produto()` (lote + dedup por `data_modificacao` + transação), tabela `produtos`, leitura `api/produtos.php`, front de Loja e Gestão preferindo o vivo com fallback pro snapshot. 15 checks + mutação; validado em navegador COM e SEM webhook. **Falta só o operador cadastrar na LI** (`registrar_webhook.py --topico produto`). Passo 5 (catálogo no Mac) deliberadamente fora — ver o plano. |
| 153 | Janelas de venda ao vivo do sqlite (parar de re-puxar a LI para ter número) | **P1** | M | **152** | **NO AR** 2026-07-27 — responde "ler do banco em vez de repuxar": `metas.php`/`cupons.php`/`clientes.php` **já** leem do sqlite ao vivo; só as 5 janelas da página Loja ainda vêm do snapshot do Mac. Conclusão que muda a decisão: trocar a fonte do collector NÃO deixa o painel mais fresco (freshness depende de quem dispara) — calcular no HOST, sim. ⚠️ Risco: `pedido_itens` não guarda preço unitário, então receita por produto sairia a preço de hoje; e o predicado de "pago" tem que ser o MESMO do `metas.php` ou as páginas divergem. | **Executado:** `api/loja_vendas.php` + preço do MOMENTO da venda em `pedido_itens` (o payload do webhook já trazia; migração com ALTER guardado nos dois lados) + `PEDIDO_PAGO_SQL` como fonte única. 15+16 checks, 3/4 mutações pegas. ⚠️ Muda número na tela: −4,5% de receita em 90d, porque "Pagamento devolvido" vinha sendo contado. 2 achados novos no plano: `data_criacao` mistura fuso, e webhook de produto não dispara por venda. |
| — | Tirar o `daily.yml` do GitHub Actions | P2 | S | — | **DONE (não-mergeado)** 2026-07-27, decisão do operador ("não vamos conseguir usar por enquanto"). Workflow removido; README ganhou a tabela "quem mantém o painel atualizado" e o DEPLOY-AUTH deixou de dizer que o deploy é pelo Actions. |
| — | Guarda de IA: fallback/`--no-ai` não apagam mais o diagnóstico do painel | **P1** | S | — | **DONE (não-mergeado)** 2026-07-27, branch `worktree-152-webhook-produto-e-guarda-ia`. `_ai_a_gravar()` única em `collect.py`, usada por Loja/Anúncios/Orgânico (a regra existia inline só no orgânico). Novo `collector/test_ai_preserva.py` (6 checks) + mutação provada; 9/9 testes existentes verdes. |

### Dependency notes

- **149 depende de 148**: o menu aponta para os handles gravados em
  `collector/data/shopify_paginas_rodape.json`; rodar o 149 antes aponta o rodapé
  para páginas inexistentes (404).
- **150 é independente** (pode ir a qualquer momento; toca tema, não menu/páginas).

### Findings considered and rejected

- **Scriptar a migração das páginas via API da LI**: rejeitado — a API v1 da Loja
  Integrada não tem endpoint de páginas de conteúdo (`/pagina/`,`/conteudo/`,
  `/config/`,`/contato/` → 404, sondado 2026-07-23). Só sobraria raspar o HTML do
  site + escopo `write_content` novo + reinstalar o app, peso demais para 6-8
  páginas de uma vez.
- **Bolar os selos habilitando o gateway de pagamento**: rejeitado como caminho —
  `snippets/payment-icon.liquid` só desenha um set fixo de ícones; PIX e Mercado
  Pago não estão nele, então o selo não aparece sem editar o tema, independente da
  config de pagamento.

## Lote 2026-07-22 (improve deep) — frescor de dado, PII e integridade (136-140)

Pergunta do operador: *"a loja.json que são os produtos, e os clientes, não é
melhor pegar pelo sftp? já que lá tem o webhook atualizando?"*

**Resposta, com medição** — a pergunta tem duas respostas diferentes:

- **`clientes`** — a intuição está certa sobre o dado, errada sobre o canal.
  Produção tem 70.547 pedidos (bate exatamente com a Loja Integrada); o banco local
  tem 70.522. Na janela de 30 dias que alimenta o ranking do outlet faltam **27 de
  449 itens (6%)**, os mais recentes. Mas baixar por SFTP move **53 MB para entregar
  ~593 linhas**, sobrescrevendo no lugar um arquivo que o bot lê durante conversa,
  sem validação de integridade. O delta já existe em `collector/sync_pedidos_rapido.py`,
  que busca **na fonte** (API da LI) em segundos. → Plano 137.
- **`loja.json`** — não adianta. **Nada em produção escreve nele** (as únicas escritas
  de arquivo em `web/` são log de sessão, cache de JWKS e log de auditoria); ele é
  gerado pelo collector local e deployado pra cima. Local e produção estavam
  idênticos (ambos 20/07 11:30). O problema é o collector parado. → Plano 138.

**Achado que mudou a prioridade**: durante a auditoria apareceu um **token da Meta
Ads em texto claro** no `last_run.log` (arquivo `0644`, 6 ocorrências). Vaza toda vez
que a rede cai, porque o token vai na query string e a exceção do `requests` é
impressa inteira. → Plano 136, **e o token precisa ser rotacionado pelo operador**.

**Corrigido durante a vetagem** (subagente exagerou): a alegação de que o banco de
produção está em WAL e que baixá-lo traria dado velho é **falsa nesta instalação** —
não há `-wal`/`-shm` no diretório do servidor (o PHP fecha a conexão por requisição e
isso faz checkpoint), e uma cópia baixada para conferência bateu exatamente com a
Loja Integrada. O risco real que sobra é arquivo rasgado por download concorrente,
menor e diferente.

### Status

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|------|-------|----------|--------|------------|--------|
| 136 | Rotacionar o token da Meta e parar de logar credencial | **P1** | S | — | **DONE + MERGEADO** na main (`c74eee7`) 2026-07-22. Máscara provada ponta a ponta; testes provados por mutação. Permissões (`.env`/logs → 600) e limpeza do log aplicadas. ⚠️ Operador decidiu **NÃO rotacionar** o `ADS_ACCESS_TOKEN` (exposição local, laptop) — janela de exposição segue aberta por decisão consciente. |
| 137 | Destravar o dado do bot (sync rápido, cache, alerta visível) | **P1** | S | — | **CÓDIGO DONE + MERGEADO** na main (`8756f52`) 2026-07-22. Testes provados por 2 mutações; `logarAlto` no stderr provado funcionalmente. ⏳ PENDENTE do operador: rodar `sync_pedidos_rapido.py` e reiniciar o bot (o restart derruba o bot no ar). |
| 138 | Consertar os 4 defeitos do collector antes de religar | **P1** | M | 136 | **CÓDIGO DONE + MERGEADO** na main (`a6f53a6`) 2026-07-22. Defeitos 1-4 consertados e provados: `rc=$?` e `trap` do `run_daily.sh` verificados funcionalmente (exit 42 preservado; trap escreve no log e sai 143); teto de backoff e erro nomeado provados por 2 mutações. **Correção ao plano:** eram **11 ocorrências em 5 arquivos**, não 5 em 3 — `ga4_api.py` e `shopify_api.py` tinham a mesma cópia do retry e o passo 2 não os listava. Coleta rodou em **6min17s** (contra as 5h31 de 18/07) com `status: ok`. GOTCHA: **`pytest` não está instalado nem declarado** — o comando do plano falha; use `uv run --with pytest pytest`. ⏳ PENDENTE do operador: **passo 5 (religar o agendador) NÃO foi executado** — os dois plists seguem `.disabled`, `launchctl list \| grep emaus` mostra 1 linha (só o bot), não 3. |
| 139 | Tirar a PII de cliente do versionamento | **P1** | M | — | **PARCIAL + MERGEADO** na main (`9f3504c`) 2026-07-22. Passos 1, 2 e 4 feitos: os 2 snapshots saíram do índice (continuam em disco, 2,2 MB e 5,5 MB), `.gitignore` fechado (`*.sqlite*`/`*.db`/`*.sql`/`*.sql.gz`), deploy passou a verificar a host key (known_hosts próprio, 3 chaves) e o FTPS a validar certificado. `deploy/checar-pii-no-git.sh` provado por mutação. **Passo 3 (limpar cópias em disco) NÃO feito** — não pode rodar de dentro de um worktree. ⛔ **PASSO 5 = DECISÃO DO OPERADOR, PENDENTE: reescrever o histórico?** Os 87 commits anteriores seguem com a PII (53 do `loja.json`, 34 do `loja_cache.json`) — sem reescrever, pedido de exclusão LGPD não é atendível e tornar o repo público expõe tudo; reescrever invalida todo clone e exige force-push. ⚠️ Efeitos colaterais registrados: `git clone` limpo agora **não traz `web/data/loja.json`** e o bot faz `process.exit(1)` no boot sem ele; e `.github/workflows/daily.yml:66` commitava `web/data/*.json` — o workflow foi **removido em 27/07/2026** (`0565d0a`), então esse vetor está fechado hoje; ele volta se alguém recriar a coleta no Actions. |
| 140 | Integridade do merge e do webhook | P2 | M | — | **DONE + MERGEADO** na main (`945da87`) 2026-07-22. Os 4 defeitos consertados (colunas nomeadas, desempate por `updated_at`, órfão sem item, transação no webhook) + `--exclude-glob data/` nos dois mirrors, com canal dedicado `deploy/deploy-data.sh`. 3 mutações derrubam os testes. A prova da transação precisou conferir o CONTEÚDO dos itens: contar era decorativo (sem transação também sobra 1 item, o parcial). O `exclude-glob data/` foi provado com um mirror lftp local de verdade. Guardas do 139 intactas. ⛔ **GATE ABERTO antes do 1º `deploy-clientes-db.sh`**: não há cópia do banco de produção nesta máquina — comparar `PRAGMA table_info` de `clientes` e `pedidos`. `pedidos` provado indiretamente (o webhook nomeia as mesmas 19 colunas e funciona); em `clientes` faltam prova `cpf`, `razao_social`, `data_criacao`, `ativo`, `situacao`. ⚠️ **Mudança de processo**: `deploy-manual.sh` não publica mais `web/data/` — depois do collector, rodar também `deploy/deploy-data.sh`. |
| 141 | Produtos ATIVOS do site em tempo real (via sitemap) | **P1** | L | — | **DONE + MERGEADO** na main (`71008fc`) 2026-07-22. O bot monta o índice de nomes a partir do **sitemap de produto do site** (`/sitemap/product-N.xml`), não do `loja.json` velho — sem sync, sem SFTP. Estoque/preço já eram ao vivo (`pecaViva`); o que faltava era saber o que está ativo. Slug→id resolvido sob demanda pela página do produto. **Smoke ao vivo: 300 ativos em 1,76s, 278 casaram id na hora, 21 novas resolvem sob demanda, slug→id provado** (`camiseta-favela-off-white → 79162550`). REGRA DE OURO: qualquer falha do sitemap cai no `loja.json` (provado — nunca deixa o bot pior). De quebra: outlet só oferta o vivo (7a null-safe), `nomesBloqueados` deixa de engolir falha em silêncio, recarga de 30min loga erro. 43 grupos no selfcheck (41-43 novos), 3 mutações (rodei uma na revisão), regressão zero. GOTCHA: boot usa **top-level await** (ESM); `montarIndice` voltou ao import (fallback). ⏳ Prova real pendente do operador: **religar o bot e ver `{"evento":"indice_do_site","n":~300}` no log** (E2E de WhatsApp não é testável por unidade). Futuro Shopify: troca só a fonte (`sitemap_products_N.xml`), o desenho não muda. |

| 142 | Tirar a PII de cliente do arquivo que o bot carrega no heap | **P1** | M | — | **DONE + MERGEADO** na main (`06a808f`) 2026-07-23. Collector emite `loja_catalogo.json` enxuto (só produtos_index+estoque, PII-free por construção); as 2 consts LOJA_JSON do bot leem esse; painel intocado; fail-closed. `test_loja_catalogo.py` load-bearing (mutação: emit do body inteiro → "vazou chave de PII", rodei eu mesmo). Selfcheck todos OK. GOTCHA pego na revisão: comentário INLINE no `.gitignore` não funciona (`#` só no início da linha) → corrigido, `check-ignore` confirma. `loja_catalogo.json` materializado na main (3222 produtos, sem rede). |
| 143 | Sanitizar os nomes de produto que entram no prompt | P2 | S | — | **DONE + MERGEADO** na main (`143a3ad`) 2026-07-23. `limparEntrada` nos 4 blocos de nome em `montarPrompt` (cobre pecasVivas, girar/acabando, outlet, categoria — incl. slugs do 141). Grupo 44 no selfcheck (nome envenenado com o literal do NONCE), 4 mutações bloco-a-bloco (rodei uma). Severidade BAIXA, defesa em profundidade (honesto no commit). Correção ao plano: NONCE não estava importado no selfcheck → adicionado. |
| 144 | Testar o JOIN de pedidos por SKU do outlet | P2 | M | — | **DONE + MERGEADO** na main (`7a127e1`) 2026-07-23. `comSku`/`vendasPorSku` exportadas e injetáveis (default idêntico, chamadores intactos); grupos 45/46 no selfcheck, offline. SQLite em arquivo temp (NÃO `:memory:` — vendasPorSku abre readOnly próprio). 4 mutações (rodei 2). `outletMaisVendidos` fica de fora (rede pós-141). |
| 145 | Bot independente de localização (paths por env + credencial própria + andaime) | **P1** | M | — | **DONE + MERGEADO** na main (`5cad025`) 2026-07-23. `BOT_LOJA_JSON`+`BOT_LOJA_CACHE` com fallback pro monorepo; `lerCredencial` lê `process.env` antes do `collector/.env`; andaime `.gitignore`/`.nvmrc`/`.env.example` (sem segredo)/README. Checks funcionais rodados por mim (env redireciona; credencial do env); selfcheck 45 grupos OK (fallback preserva tudo). Sem prova por mutação (overrides load-time — checks funcionais no lugar). |
| 146 | Corte de PII do outlet (collector emite vendas_por_sku.json) | **P1** | M | 145 | **DONE + MERGEADO** na main (`474b772`) 2026-07-23. Bot deixa de abrir o `clientes.sqlite` (53 MB com PII); collector emite `vendas_por_sku.json` (`{sku: qtd}`, 30d, cancelados fora, SEM PII); `node:sqlite` some do `outlet.js`. Query com PII testada em Python (2 mutações, rodei a do cancelado); bot mantém agregação por SKU-pai (grupo 46 reescrito, mutação no replace). Materializado na main (240 SKUs, sem PII). Depois disto o bot só abre o próprio `conversas.sqlite`. |
| 147 | Extrair o bot pra repo próprio + remover do monorepo | **P1** | L | 145,146 | **DONE (runbook executado)** 2026-07-23. `subtree split` → **57 commits** preservados no repo privado **`loponte/emaus-whatsapp-bot`** (main). Clonado em `~/Documents/Emaus/whatsapp-bot`, npm/deps ok, `.env` com credencial real (nunca exibida), `npm test` OK, boot de fumaça ponta-a-ponta OK. `data/` (35 conversas, LGPD) migrado; auth corrompido NÃO (re-parear no destino). Plist com `WorkingDirectory` novo no repo. Monorepo: `git rm` do bot + artefatos launchd (`477eddf`), 0 refs quebradas, pushado. ⏳ Falta do operador: **instalar o plist + re-parear no local novo** (Terminal + QR, remover aparelhos antigos).

**Ordem recomendada**: 136 → 137 → 138 → 139 → 140.
**Lote /improve deep (23/07)**: 142 → 143 → 144 (142 antes do 144: ambos tocam `outlet.js`). Origem: audit do deep; achados SEC-01/SEC-02/TEST-01 verificados contra o HEAD pós-141 por workflow.

**Separação do bot (23/07, decisão do operador: repo próprio, feed por env, corte de PII, histórico preservado)**: fase 1 = **145 → 146** (código, testável no monorepo, mergeável); fase 2 = **147** (runbook, move fisicamente). Mapa: o bot é folha (nada depende dele), lê 4 coisas de fora (`loja_catalogo.json`, `loja_cache.json`, `clientes.sqlite`, `collector/.env`) — verificado por workflow de 3 frentes. `git subtree` está nativo (`filter-repo` não é preciso). Painel em produção não puxa git (SFTP) → separar não o toca.
O 136 vem antes do 138 porque religar o agendador faz o collector voltar a bater na
rede, e é a falha de rede que escreve token no log. O 137 é independente e destrava o
bot hoje; o 138 é que devolve o `loja.json` fresco.

⚠️ **Dois pontos que exigem decisão humana, e os planos param neles:**
1. **Rotação do `ADS_ACCESS_TOKEN`** (136, passo 5) — só o operador faz, no painel da Meta.
2. **Reescrever ou não o histórico do git** (139, passo 5) — a PII sai do versionamento
   a partir de agora, mas 87 commits anteriores continuam com ela.

**Considerado e rejeitado** (não re-auditar):
- *Baixar `clientes.sqlite` de produção por SFTP* — 53 MB para ~593 linhas, sem escrita
  atômica, sem validação; o `sync_pedidos_rapido.py` resolve na fonte.
- *Baixar `loja.json` de produção* — circular: produção só lê, o arquivo nasce aqui.
- *GitHub Actions como alternativa à coleta* — **encerrado em 27/07/2026 por decisão do
  operador**: o `daily.yml` foi REMOVIDO (commit `0565d0a`), não vamos usar Actions pra coletar.
  Medido em 28/07, o billing segue bloqueado — as runs do `deploy.yml` que sobrou dão
  `startup_failure` em 0s, inclusive as de 27/07 22:11. A razão original continua de pé: o bot
  lê do **disco local**, o Actions não entrega nada para esta máquina, e ainda commitaria os
  JSON no repo (reintroduzindo a PII do 139).
- *Fazer o collector parar de emitir `email`/`cliente_nome` no `loja.json`* — **quebraria
  a página Loja**: `web/app-loja.js` filtra por e-mail (`:459`), exibe (`:496`) e exporta
  em CSV (`:561-562`).
- *Bloqueio de TCC/Full Disk Access no launchd* — resolvido e comprovado; o plist do bot
  roda de `~/Documents` hoje sem problema.

---

## Lote 2026-07-21 (improve deep + ultracode) — migração Loja Integrada → Shopify (130-133)

Pedido do operador: pegar os produtos que estão online no `coletivoemaus.com` via
API da Loja Integrada e **criá-los na Shopify** — nome, SKU, descrição, imagens,
categorias pai/filho. Escrito contra o commit `7458d27`.

Contexto que já existia: a migração de produtos para a Shopify é a **seção 12** do
`Planejamento — Painel, Vendas & Automação` ("2 APIs simultâneas": a Loja
Integrada **fica** pelos clientes, que não migram por LGPD).

### Status

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|------|-------|----------|--------|------------|--------|
| 130 | O preço do catálogo para de sumir (paginação da LI) | **P0** | S | — | **DONE + MERGEADO** no main (`cf09d2e`) 2026-07-21 |
| 131 | Extrair o catálogo online da LI num JSON canônico | P1 | M | — | TODO |
| 133 | Recriar as categorias como coleções + menu aninhado | P1 | M | 131 | **COLEÇÕES DONE** (`73f1953`) — 62 coleções no ar, conferidas por listagem direta 2026-07-21; **menu ainda TODO**, aguarda o operador |
| 132 | Carregar os 298 produtos na Shopify como rascunho | P1 | L | 131 + **133** | **DONE** (`ad89f35`) — 298 produtos · 1.112 variantes · 1.318 imagens READY · todos DRAFT · idempotência provada (2ª execução: 0 chamadas) |

> **Migração CONCLUÍDA, PUBLICADA e MERGEADA em 2026-07-21** (merge `9844d29`).
> 298 produtos ACTIVE e publicados no canal Online Store, 62 coleções povoadas,
> menu principal com 21 itens de topo e 43 no 2º nível. Nada foi pushado para o
> GitHub — `git push` é decisão do operador.
>
> Escopos do app `claude` (Dev Dashboard, org Emaús): `write_products`,
> `write_inventory`, `read_locations`, `write_online_store_navigation`,
> `write_publications`. Token por client-credentials, **expira em 24 h** —
> renove a cada execução.
>
> ⚠️ **GOTCHA da Shopify**: o campo `productsCount` de uma coleção é um **contador
> em cache que fica defasado** depois de mudar as regras da coleção — o `outlet`
> mostrou 73 por mais de 160 s enquanto a listagem real trazia 91, e as 4 coleções
> alteradas por último mostravam 0 tendo produtos. **Nunca audite coleção por esse
> campo**; pagine `products` de verdade. Não é bug nosso.

> **Ordem invertida em 2026-07-21**: o operador exigiu que os produtos cheguem
> já nas categorias certas, então as coleções (com a condição de tag) precisam
> existir antes da carga. As decisões dele — Title Case em tudo, fundir
> categorias homônimas, aproveitar as 19 coleções que já existem na loja,
> descartar `CATEGORIA VITRINE (TESTE)` e `Livross` — estão no topo do plano 133.

### O achado que apareceu no meio do caminho (130)

Enquanto extraía os preços, apareceu um bug **de produção, já no ar**: a paginação
por offset de `/produto_preco/` da LI **não tem ordem estável**. Ela devolve
HTTP 200 com objetos válidos porém **repetidos**, e ~4.500 produtos nunca
aparecem. Medido 3× em 2026-07-21: 15.292 objetos baixados, **10.798 / 10.705 /
10.919 únicos**, com conjuntos **diferentes a cada rodada**.

Efeito no painel: `fetch_catalog()` deixa esses produtos com preço `0.0`, e
`loja_analyze.py:208` filtra `if cheio:` — ou seja, **o produto some da tabela de
preços sem erro nenhum**, e volta na coleta seguinte. Intermitente por desenho.

Verificações que sustentam o plano 130:
- `produto/`, `produto_estoque/` e `categoria/` foram medidos e vêm **íntegros** —
  o defeito é específico de `produto_preco/`.
- Aumentar a página **não resolve**: com `limit=100` ainda faltam 3.801; com 200 e
  250 a API recusa a primeira página.
- `GET produto_preco/<produto_id>/` devolve o registro correto — é o caminho do fix.
- Dos 20 produtos que saíram "sem preço" na primeira extração, **todos os 20**
  tinham preço quando consultados por detalhe (ex.: JAQUETA CRISTO (BLACK), R$ 698).

### Números medidos do catálogo (2026-07-21)

298 produtos online (pai) · 1.098 variantes · 1.318 imagens · 70 categorias
(68 com produto direto) · 0 sem imagem · 0 sem descrição · **0 sem preço**.

### Decisões tomadas com o operador (2026-07-21)

- **Categorias**: collections planas + **menu aninhado** (o jeito nativo do
  Shopify), não nome composto "Pai > Filho".
- **Status**: tudo entra como **rascunho**, publicação é decisão manual depois.
- **Campos**: migrar imagens, variações + preço, estoque, peso, GTIN, marca e SEO.
- Pendente do operador: gravar `SHOPIFY_STORE` e `SHOPIFY_TOKEN` em
  `collector/.env` (o token **não** deve ser colado no chat) e garantir os
  escopos `read_products`, `write_products`, `read_inventory`, `write_inventory`,
  `read_locations` — mais `write_online_store_navigation` para o plano 133.

### Decisões de arquitetura (verificadas na doc da Shopify, versão 2026-07)

- **`productSet`**, uma chamada por produto, com **`identifier.customId`** ligado a
  um metafield único (`custom.li_id`) → upsert idempotente e retomável.
  **Handle não serve de chave**: a Shopify gera sufixo silencioso e o script acha
  que criou certo.
- **Estoque dentro do `productSet`** (`variants[].inventoryQuantities`), evitando
  as mutations de inventário que **exigem a diretiva `@idempotent` desde 2026-04**.
- **Preço**: promocional → `price`, cheio → `compareAtPrice` (mesma semântica que
  o bot já adota, CDC art. 30, `whatsapp-bot/src/loja_viva.js:54-60`).
- **Coleções povoadas por TAG** (`productTag TAGGED_WITH`), não por seleção
  manual — porque `productSet` **apaga campos de lista omitidos**, e uma re-carga
  do 132 desfaria a associação. As tags de categoria são gravadas pelo 132 e
  consumidas pelo 133: é a única ligação entre os dois planos.
- **Bulk operations não valem** nesta escala (~8.400 pontos ≈ 84 s de bucket).

### Achados considerados e rejeitados (2026-07-21)

- **"`collectionAddProducts` foi depreciada e o modelo de Collection foi
  reescrito"**: parcialmente falso — o subagente exagerou. O changelog de 2026-07
  deprecia `Collection.ruleSet` e a forma `collectionCreate(input:)`, e
  `collectionAddProductsV2` está deprecada em favor de `collectionUpdate` com
  `inclusion.selectionsToAdd`. A reescrita multi-fonte e a fonte de
  **sub-coleções** são reais (verificadas na doc).
- **Aumentar `limit` da paginação da LI como fix do 130**: medido e rejeitado
  (ver acima).
- **Migrar clientes/pedidos junto**: fora de escopo por decisão de LGPD já
  registrada na reunião — a Loja Integrada continua sendo a base de clientes.
- **Usar o Shopify CLI para a carga**: o CLI serve a apps/temas, não importa
  produto. A carga vai pela Admin GraphQL API.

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

## 🔄 Lote 2026-07-07 (pedidos do operador 07/07) — EXECUTADO E MERGEADO

Gerados pela skill `improve` contra o commit `de7ae3e`. Fonte: mensagem do operador
(07/07) + 2 prints (faixa de intervalo recortada em 08/04; linha vazia ao expandir
variações). Planos 055-057 executados, revisados e mergeados no main (`cad9e78`).
**058 foi mergeado e depois revertido no mesmo dia** — ver a linha 058 na tabela de
status abaixo para o porquê. Calendário/intervalo custom **não existe mais** na
Gestão; a aba Tráfego×Vendas usa só os presets 7/14/30/60/90d.

### Mapa: pedido → plano
| Pedido do operador | Plano | Observação |
|---|---|---|
| "o menu, sair da parte de seção e ir pra cima, no header como um menu; tirar a escrita de 'seções', vão ser páginas" | **055** | **reverte o 052** — abas voltam pro header; sidebar fica só com "Páginas" |
| "na parte de baixo, ao abrir os estoques das variáveis, cria uma linha a mais" | **056** | bug visual na tabela "Todos os produtos" (`<tr>` de detalhe com `border-t` + Preflight collapse) |
| "duas seções: uma das conversões, outra abaixo com âncora, aberta, fecha ao clicar (vamos crescer embaixo)" + "o Claude sugerir promoções p/ estoque alto muito visto/pouca saída, ver gaps de estoque p/ repor" | **057** | Conversões → "O que fazer" (accordion aberto) → tabela. Sugestões por **regra determinística** (decisão do operador 07/07: sem IA, sempre fresco, cobre o intervalo custom) |
| "a data só pega a partir de 08.04… tirar essa limitação, senão o calendário é inútil" | **058** | limitação é do DADO (GA4 daily=90d **e** pedidos RECENT_DAYS=95). Estende ambos p/ **1 ano** (decisão do operador); série diária vira arquivo próprio carregado **sob demanda** |

### Decisões tomadas com o operador (2026-07-07, via AskUserQuestion)
1. **Alcance do calendário = 1 ano** (não 6 meses nem "máximo"); série diária em
   arquivo próprio `ga4_daily.json` carregado só no uso do intervalo (mitiga peso).
2. **Sugestões = regras automáticas** (client-side, sobre o cross que já traz
   tráfego×vendas×estoque) — não IA/Claude. Texto do Claude fica como evolução.
3. **Layout do Tráfego×Vendas**: Sugestões ("O que fazer") é a 2ª seção colapsável
   aberta; a tabela "Todos os produtos" segue por último.

### Ordem recomendada do lote (055/056/057/058 tocam `web/app-gestao.js`)
**055 → 056 → 057 → 058**, um de cada vez (não paralelize os do trilho da Gestão).
056 (bug) antes de 057 (que reestrutura o mesmo `drawTrafego` e **preserva** o fix).
058 depois de 057 (ambos mexem no `drawTrafego`/inputs de intervalo).

### Consequência no que já existia
- **052 → SUPERADO pelo 055**: o operador reverteu a decisão de pôr as abas na
  sidebar ("Seções"); voltam a ser um menu no header. O 052 continua DONE no
  histórico, mas seu efeito visual é desfeito pelo 055.

---

## 🔄 Lote 2026-07-10 (improve deep — pedidos do operador + 2 transcrições) — EXECUTADO E REVISADO (aguardando merge)

> **Execução 2026-07-10 (improve execute):** os 5 planos foram executados por subagentes num
> worktree isolado (`.claude/worktrees/lote-10-07`, branch **`worktree-lote-10-07`**), um commit
> por plano, e **revisados pelo curador** (escopo + diff + portões estáticos + auditoria de SQL/testes).
> **Todos APROVADOS.** Diff total: 11 arquivos, +582/-20. `main` não foi tocado; nada mergeado (decisão
> do operador). Verificações **estáticas** rodaram (PHP `php -l` 4/4, JS `node --check` 3/3, Py imports);
> as **live/visuais** (API da LI, coleta IG, sessão logada, Playwright) são **operator-gated** — sem
> `.env`/dev-login no sandbox — e estão listadas por plano nas linhas de status abaixo.


Gerados contra o commit `7f624cb`. Fontes: mensagem do operador (10/07) + `direcionamento1.txt`
(perfil do cliente / ticket médio) + `reuniao wpp.txt` (metas: média do ano ÷ dia; top 10/15/20)
+ 9 prints do painel ao vivo. **Nenhum código foi tocado** — só planos. O estado real do painel
hoje reflete os Planos **060–064** (mergeados no `main`, sem arquivo em `plans/`): banco SQLite de
clientes (`collector/clientes_db.py`), `api/clientes.php`, fusão Clientes&Vendas (Plano 062),
webhook de pedidos (063) e RBAC vendedor (064). Os bugs abaixo foram investigados contra esse
código vivo (não contra os planos 029/030 antigos, que foram superados).

### Mapa: pedido/bug → plano
| Pedido / bug do operador | Causa-raiz (no código) | Plano |
|---|---|---|
| Clientes pré-2020 sem produtos/data · Maria Beatrice "sem produto" (na LI tem) · Atacado pré-2020 só com o nome | Seed do banco (`clientes_db.py`) só cobre **2020-09-20→hoje** (48.873 pedidos); a API só puxa 95d. Pré-2020 nunca entrou no banco | **065** |
| Top 20 começa pelo mais caro (quer o mais recente) + separar Top 20 numa seção abaixo dos gerais + lista clicável mais intuitiva + responsivo no celular | `api/clientes.php` ordena por `total_gasto` por padrão; `CLI_SORT` default = `total_gasto`; tabela `min-w-[720px]` estoura a 390px; sem chevrons de disclosure | **066** |
| Aba Orgânica só tem 7/30/90 (quer 7/14/30/60/90) | `analyze.py:16` `WINDOWS={"7d","30d","90d"}` + botões em `index.php:75-77` | **067** |
| Produção: quem marcou aparece como e-mail (quer o nome, ex. Cibele=financeiro) + indicativo de clicável no nome da ficha + Modelagem vira lista (oversized/boxy sized/street/slim fit/raglan/plus size/essentials tech modal) | `api/ficha.php:110` grava `por=$me['email']`; `ficha.php:195` modelagem é `<input>` de texto | **068** |
| Metas: abas Top 10/15/20 + metas diária/semanal/mensal + ticket médio por estado/cidade (perfil do cliente) | Plano 033 (TODO) só previa cards mensais por IA; sem abas, sem diária, sem ticket por UF/cidade | **069** (estende/supera 033) |
| CRM próprio + provador virtual | — | **futuro** (itens 11/15 do planejamento; o operador pediu para deixar p/ depois) |

### Consequências no que já existia
- **033 → SUPERSEDED no front pelo 069**: a meta vira **determinística** (números do banco +
  divisão), coerente com a decisão do operador de 07/07 (sugestões por regra, sem IA). A parte de
  collector/série do 033 é reaproveitada pela lógica do 069; a narrativa/ações por IA fica como
  evolução opcional.
- **039 (UX período no header + cache)**: segue TODO. O **067** entrega só o recorte pedido agora
  (presets 7/14/30/60/90 na página Orgânico); o calendário-no-header segue no 039.
- **059 (atacado por volume ≥6 peças)**: continua DONE, mas só "acende" para clientes pré-2020
  **depois** do backfill do 065 (hoje eles têm 0 peças no banco).

### Ordem recomendada do lote
**065** (dado — destrava tudo) → depois **066**, **067**, **068** em paralelo (arquivos disjuntos:
Clientes/front, Orgânico, Ficha) → **069** por último (usa a série histórica do 065 e o
`recorte=top&n=` do 066). Não paralelize 066 e 069 (ambos tocam `app-gestao.js`).

### Decisões assumidas (confirmar na execução)
1. **Backfill (065)** tenta primeiro o **re-export completo** do xlsx (mais barato, traz itens);
   API só como fallback. Se a LI recusar histórico → meta usa só o que veio, sem inventar.
2. **Meta (069)** é **derivada do histórico** (média do ano ÷ períodos) com override manual em
   `localStorage` (por operador). Meta compartilhada = evolução.
3. **Faturamento** em Metas = **só pago** (exclui cancelado E pendente) — invariante do 019/033.
4. **Aba Metas (069)** visível a admin/analitico/loja; oculta a social/vendedor.

---

## 🔄 Lote 2026-07-16 (bot 071 bloqueado no pareamento + catálogo ao vivo)

Gerados contra o commit `0ec29bc` **do worktree do bot** (`agent-a2aa86aeef48e706c`
— o código do 071 ainda não está no `main`; os executores trabalham no worktree).
Fonte: teste do Step 3 do 071 em 2026-07-16 + pedidos do operador.

| Pedido / bug do operador | Causa-raiz (verificada) | Plano |
|---|---|---|
| `npm start` em loop de "Connection Failure", QR nunca gera (3 ambientes, inclusive terminal real) · "não seria melhor parear com o número?" | baileys 6.7.23 crava a versão do WA Web `2.3000.1023223821` (mai/2026) e o servidor rejeita **registro de aparelho novo** de versão velha (issue upstream #2370). **PROVADO por probe**: com `fetchLatestBaileysVersion()` (→ `2.3000.1035194821`) o QR gera em segundos. Bônus: `--env-file=.env` morre se `.env` não existir | **072** (inclui pareamento por número como opção) |
| "o bot e o dashboard são o mesmo sistema — estoque em tempo real igual no painel; nomes aparecem, variantes carregam ao vivo; somente leitura" | bot lê snapshot estático (`catalogo.json`); o painel já faz ao vivo (`fetchVariacoes` → `produto_estoque/<id>`, `app-gestao.js:103-115`) | **073** (grade in-place a cada 10 min, GET-only, credencial fora do process.env; baldes/nome/preço seguem do snapshot) |

Ordem: **072 → 073** (sem pareamento não há teste live do 073). Ambos no
worktree existente do 071 — nada toca o `main`.

### Achados do teste live da tarde (16/07) → planos 074-080

Bot **pareado e conversando em produção** (número descartável + 2º número como
cliente). Fluxo de venda validou (saudação → dúvida → catálogo → tamanho → estoque
vivo "restam 13" + preço 188). Achados e planos gerados por `improve deep` +
workflow de investigação (3 agentes, read-only):

| Achado no teste | Verdinho | Plano |
|---|---|---|
| Cliente com privacidade @lid mudo pro bot | `senderPn` (074) e identidade `lid:` (075) | **074/075** (APPROVE, aguardando merge) |
| Latência 13-20s; bot herdava modelo do CLI do operador | knobs de ritmo (075) + modelo pinado Sonnet 5 (076) | **075/076** (APPROVE) |
| 2 mensagens seguidas → resposta duplicada | sem trava por telefone na janela do CLI | **077** |
| Manda "coletivoemaus.com" toda hora, sem produto | CTA obrigatório no prompt | **078** |
| "não pega estoque ao vivo?" | **FALSO** — refresh do 073 rodou 9× hoje, `falhas=0`, `atualizados` 0-3. Se quiser mais fresco: `ESTOQUE_REFRESH_MIN=3` (zero código, piso ~2min) | — (sem plano) |
| "baixa as imagens do site pra mostrar" | catálogo não tem imagem; foto no CDN da LI (só na página) | **079** (base) + **080** (envio) |

Ordem sugerida: **077** (independente) e **078** (independente) a qualquer momento;
**079 → 080** em sequência (080 empilha sobre 077+078+079). Tudo no worktree do 071.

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
| 029 | Aba Clientes ao vivo: Top 20/Atacado/Inativos + ordenação por coluna + fix motoboy | P1 | L | 028, 020, 022 | **DONE (código, validado) 2026-07-07** — executado (executor) + revisado + **validado no navegador** (harness com snapshot real, Playwright 1280px/390px): `renderClientes` em `app-gestao.js` (recortes Todos/Top20=20/Atacado=2+nota/Inativos=309, ordenação por coluna via helper compartilhado, paginação, busca, export CSV); 1.156 clientes; sem overflow mobile; 0 erro de console. Recorte Atacado mantido lendo `c.atacado` (flag colapsou p/ 2/1156 — origem no **Plano 059**). Navegação via 055 (header). branch `feat/gestao-clientes-vendas` → **aguardando merge+deploy** |
| 030 | Aba Vendas: "Listar pedidos" ao vivo + ordenação por coluna | P1 | L | 028, 029, 021 | **DONE (código, validado) 2026-07-07** — executado + revisado + **validado no navegador** (Playwright 1280px/390px): `renderListarPedidos` em `app-gestao.js` (8 colunas Nº·Data·Cliente·Situação·Envio·Pagamento·Total·Itens, 12 filtros + Limpar, ordenação por coluna, detalhe do pedido expansível read-only do snapshot); 1.273 pedidos; motoboy âmbar; sem overflow mobile; 0 erro de console. **Só "Listar pedidos"** (sub-aba "Criar" removida — 031 REJECTED). Reusa o helper de ordenação do 029. branch `feat/gestao-clientes-vendas` → **aguardando merge+deploy** |
| 031 | Aba Vendas: "Criar pedido" gravando na LI (preview→confirma→grava) | P2 | L | 030, 024 | **REJECTED** (decisão do operador 2026-07-07: painel é espelho 100% leitura; pedidos criam-se só na própria LI. Coerente com 051/032/041. A sub-aba "Criar" sai do Plano 030) |
| 032 | Estoque e Produtos carregando AO VIVO + faxina de dados (sem nome/teste) | P2 | M | 024, 025, 026 | **SUPERSEDED** (absorvido pelo 051 — espelho read-only, 2026-07-06) |
| 033 | Sistema de Metas de Venda: cards pré-gerados (histórico 4 anos + estoque, semanal, ações→tarefas) | P2 | L | 027, 019 | **SUPERSEDED no front pelo 069** (2026-07-10): a meta vira determinística (números do banco + divisão), sem chat/IA. A narrativa/ações por IA do 033 fica como evolução opcional; a série histórica é coberta pelo 065 |
| 034 | Ações Pendentes: corrigir atualização + botão Ignorar + "Ações ignoradas" (30d, restaurar) | P2 | M | 028 | TODO |
| 035 | Estoque como guia de ação: data entrada/reposição, estoque mínimo, parado→conteúdo, validade | P3 | M | 032, 034 | TODO |
| 036 | Orgânico/Anúncios: corrigir "Retenção de vídeo" e "conteúdos que bombaram" + padronizar 30–40s | P3 | M | 027 | TODO |
| 037 | Auth: parar desconexão de sessão (HostGator) + blindar bootstrap + diagnóstico | P0 | S | — | **SERVIDOR DONE 2026-07-03** ✅ (fantasma removido, verificado ao vivo); código Parte B em `advisor/037-auth-hardening` (commit 555e35d, php-l+testado, **não mergeado**) |
| 038 | Consolidar Orgânico+Anúncios numa visão + cortar métricas infladas | P0 | L | — | TODO (plano escrito 2026-07-03) |
| 039 | UX período: 7/14/30/60/90 + calendário no header geral + cache + mín 7 dias | P1 | M | 004,005,015 | TODO (plano escrito 2026-07-03) |
| 040 | GA4 no painel: tráfego×conversão (muito visto/pouco vendido) | P1 | L | — | **DONE** (2026-07-03; ga4_api+ga4_analyze+run_ga4, cross real 214/30d, join por apelido 94,6%, calibrado por percentil-rank+score, aba Tráfego×Vendas na Gestão, headless no daily.yml + secrets sincronizados; falta só merge p/ main) |
| 041 | Gerenciar Preços (update_produto) + filtro de sazonais | P1 | L | 032,035 | **BLOCKED** (decisão 2026-07-06: painel não altera produto/preço — reativar só com decisão explícita) |
| 042 | Conteúdo: top-5 retenção (subir `[:3]`→`[:5]`) + mix Monoflow 70/20/10 | P1 | M | 036 | TODO (plano escrito 2026-07-03) |
| 043 | Autossuficiência: collector/.env única fonte + token IG fresco | P1 | S | — | **MERGED no main** (2026-07-03); operador: atualizar secret IG no Actions |
| 044 | Agendar o painel no boot do Mac (PR #1, outro agente) | P2 | S | 045 | TODO (plano trazido do PR #1) |
| 045 | Separar orgânico REAL × impulsionado cru × anúncio cru NO DADO (spike) | 🟠 alta valor | L | 038 | TODO (importante p/ operador 2026-07-03: dado real por fonte; após 038; começa por spike de API) |
| 046 | Centralizar segredos: collector/.env única fonte → sync p/ Actions + servidor | P1 | M | — | **DONE 2026-07-03** (opção A). `collector/.env` = fonte única (12 segredos); `sync_secrets.py --apply` → 10 secrets no Actions; workflow `sync-config` patchou o servidor (5 chaves, php-l+health OK). Editar segredo = 1 lugar + 1 comando + 1 workflow |
| 047 | Papéis: Social Media (Orgânico+Anúncios+só Tráfego×Vendas), Membro vê Orgânico, foto→home | P1 | M | — (coordenar c/ 048–052) | **DONE** (executado+revisado 2026-07-06; branch `worktree-agent-a1dbb134306a49c65` = 051+052+047 empilhados, commits `e37ed3f..bffe5a8`; matriz de papéis validada via curl+Playwright com usuários reais; `app-admin.js` tinha mapa de papéis hardcoded — corrigido conforme previsto no plano. Aguardando merge) |
| 048 | Tráfego×Vendas: períodos 7/14/30/60/90 + intervalo por data + sem faixa de canais + mobile | P1 | L | 052, 040 | **DONE** (executado 2026-07-06; collector com janelas 14d/60d + série diária `daily` restrita ao cross de 90d; front com 5 presets + De/Até client-side replicando `_cross_window`, faixa "de onde vem" removida, links da loja com `www`, mobile validado a 390px sem estouro horizontal via Playwright com sessão real. Sem credencial GA4 local — não validado com coleta real; operador deve rodar `collect.py --only-ga4 --no-ai` e conferir `jq '.windows\|keys'`/`.daily\|length`/tamanho do JSON antes do deploy. Aguardando merge) |
| 049 | Tráfego×Vendas: visão por CATEGORIA (oversized/slimfit/street/boxsized/masc/fem/outlet) | P1 | M | 048 | **DONE** (executado+confirmado com dados reais 2026-07-06; collector: `fetch_catalog` grava `cats` (ids de categoria, já vem na LISTA `produto/`, sem GET extra) + `fetch_categorias()` cacheia a árvore; `ga4_analyze` resolve id→bucket com ancestrais + fallback por nome/slug (`cats_fonte`), agregado `categorias` não-exclusivo por janela. Front: cards de categoria em `drawTrafego()` entre o período e os quadrantes, clique filtra quadrantes+tabela (`GA4_CAT`), botão "Todas" limpa, nota de não-exclusividade, funciona também no modo intervalo custom (048). Validado via Playwright (1280px e 390px, sem estouro). Coleta real rodada (`collect.py --only-loja --only-ga4 --no-ai`): **7 buckets** na janela 30d (masculino 194 produtos/39.159 visitas, outlet 80/23.796, oversized 79/15.157, boxsized 15/11.407, feminino 52/10.062, slimfit 44/5.548, street 17/2.528), só **2,9%** do cross sem bucket (1 produto via fallback por nome) — bem abaixo do teto de 30%. `node --check`/`import loja_api, ga4_analyze` OK) |
| 050 | Tráfego×Vendas: clique no produto → estoque por variação ao vivo (read-only) | P2 | S | 051, 048, 047 | **DONE** (executado 2026-07-06; chevron nos quadrantes e na tabela "Todos", reusa `varTableRO`/`produtoPorSku`/`fetchVariacoes` do 051, cache `TRAF_VARS` por produto/sessão. Validado ao vivo via Playwright com sessão real (admin) e o proxy da Loja em produção: expandiu grade real de 2 produtos (tamanhos/SKU/estoque/status), confirmado 0 chamadas novas ao reabrir (cache), zero `postWrite` novo. Fix de overflow mobile: `min-w-0` nos cards do grid (a tabela de variação sem isso estourava a largura em 390px — corrigido e reconferido). Aguardando merge) |
| 051 | Produtos = ESPELHO somente-leitura; saem Estoque/Criar/edição; trava no backend; faxina | P1 | L | — (PRIMEIRO do lote) | **DONE** (executado+revisado 2026-07-06; worktree `worktree-agent-a3d7cb6c2bd2b2bdb`, commits `b464932..d100121`; validado ao vivo com sessão real: gate 403 nas 5 ações + auditoria, 4 abas, variações read-only via `varTableRO`, paginação com meta, faxina jq=0. Aguardando merge) |
| 052 | Gestão: abas viram "Seções" na sidebar (desktop) + pills compactas no mobile | P2 | S | 051 | **DONE** (executado+revisado 2026-07-06; branch `worktree-agent-a68c17d4072a5f686` = 051+052 empilhados, commit `00165aa`; validado com Playwright logado em 1280px e 390px. Aguardando merge) — ⚠️ **SUPERADO pelo 055** (operador 2026-07-07 reverteu: abas voltam pro header) |
| 053 | Ficha: prioridade + processos (corte→…→entrega) ticáveis + 5 últimas + abrir todas | P1 | L | — (independente) | **DONE** (executado+revisado 2026-07-06; branch `worktree-agent-a9461cdf8f8193c8f`, commits `644c3af..bdd4c47`; 1 REVISE na revisão: save sem prioridade gravava 0 — corrigido e verificado. Selo impresso RESOLVIDO (decisão do operador 06/07: margem branca inferior — banda y∈[3350,3495] medida por pixel-scan; commit `b7a82ff`, render conferido: Urgente/Alta imprimem `● PRIORIDADE: …`, Normal não imprime). Aguardando merge) |
| 054 | Ficha/Produção: (A) clicar no título do card abre popup da ficha (folha A4 read-only) + (B) observação por etapa + (C) data da etapa editável | P1 | M | 053 (no `main`) | **DONE (código)** (executado+revisado 2026-07-07 no worktree `worktree-agent-aa954003020381094`, commits `2884d8c`→`b7edc20`→`a007d3a` sobre `de7ae3e`). Sem migração — `obs`/data no JSON `processo`; ação nova `etapa_meta` (whitelist+`checkdate`+guard "só data se done"+obs≤500+audit, sob CSRF/RBAC já existentes); `processo` preserva `obs` ao desmarcar; `buildOverlay(sheet,pfx,interactive)` parametrizado + `paintSheet` read-only p/ o `#modal-peek`; popover `#modal-etapa` (data editável só se concluída + observação). **1 REVISE na revisão** (corrigido+reconferido): `paintSheet` vazava `vals`/`checks`/`cores` da ficha anterior entre previews sucessivos (overlay reusado via `PEEK_BUILT`, sem reset) → bloco de limpeza no topo (`a007d3a`). Escopo limpo (só os 3 arquivos), `php -l`×2 + `node --check` ok (re-rodados pelo revisor). UX (skill ui-ux-pro-max): aria-label + cursor-pointer nos botões-ícone. **Validação visual ao vivo FEITA 2026-07-07** (Playwright no worktree servido c/ DB descartável + 2 fichas semeadas, admin dev-login; nenhum toque no `.painel-data` real): preview A4 read-only renderiza (cores/grade/etiquetas/prioridade, `container-type:size` OK), **fix do vazamento confirmado** (abrir ficha A→B não herda nada), marca/modelo condicionais (WALK+infantil vs Emaús+adulto), popover data+obs (data só em etapa concluída, dica em pendente), **`etapa_meta` round-trip persistiu no DB + audit `ficha_etapa_meta`**, obs em etapa pendente grava `{"obs":…}` sem `done`, mobile 390px sem estouro horizontal, 0 erros de console. **APROVADO — aguardando só o merge (decisão do operador).** |

| 055 | Gestão: abas viram menu no header (tira "Seções" da sidebar) — reverte o 052 | P2 | M | — (trilho Gestão 055–058) | **DONE** (executado+revisado+**MERGED no main** 2026-07-07, commit `cad9e78`; validado visualmente via preview com dados reais — menu no header, sidebar só "Páginas", 0 erros JS, desktop+mobile) |
| 056 | Tráfego×Vendas: sumir a linha vazia extra ao expandir variações na tabela | P2 | S | — (rode antes do 057) | **DONE** (executado+revisado+**MERGED no main** 2026-07-07, commit `cad9e78`; Step 1 (remover `border-line/20`) foi suficiente — confirmado visualmente na tabela "Todos os produtos") |
| 057 | Tráfego×Vendas: seções (Conversões → "O que fazer" accordion → tabela) + sugestões por regra | P1 | M | 056 | **DONE** (executado+revisado+**MERGED no main** 2026-07-07, commit `cad9e78` + calibração `965fef9` (`estoque_alto` 20→10); validado visualmente com dados reais — as 3 sugestões (Repor/Promoção/Revisar preço) renderizam corretamente) |
| 058 | Tráfego×Vendas: calendário cobre 1 ano (série diária em `ga4_daily.json`, sob demanda) | P1 | L | 057 | **REVERTIDO** (2026-07-07). Foi executado, revisado e mergeado; a coleta real rodou e confirmou tecnicamente que o GA4 retém 1 ano inteiro (365 dias sem gaps) e os 6.740 pedidos vieram sem erro. Mas o operador decidiu, após ver o resultado, **tirar a opção de calendário por completo** — não só limitar a 90d: *"não está dando certo, precisamos ver o que precisamos ver de imediato nessa página."* Revertido no mesmo dia: `RECENT_DAYS`/`_ITEMS_KEEP`/`DAILY_LOOKBACK_DAYS` voltaram ao original; `_daily_pages`, `ga4RangeCross`, `ga4PageInfo`, `categoriasAgg`, `ensureGa4Daily` e toda a UI de intervalo (De/Até/Aplicar/Limpar) foram removidos (não só desativados) — sem código morto. A aba Tráfego×Vendas fica só com os presets 7/14/30/60/90d (Plano 048, que segue DONE). |
| 059 | Clientes: reclassificar "atacado" na origem (collector) — a heurística "motoboy" morreu (2/1156) | P3 | S | — | **DONE 2026-07-07** — critério escolhido pelo operador: **volume de compra** = `atacado` se ≥ **6 peças** acumuladas na janela (`ATACADO_MIN_PECAS` em `collector/loja_analyze.py`). Snapshot recomputado (mesmo critério) e publicado: **2 → 20** clientes atacado. Front do 029 inalterado (já lê `c.atacado`). |
| 065 | Backfill do histórico completo de pedidos (pré-2020) no banco de clientes | P0 | M | — | **DONE (código, revisado) 2026-07-10** — commit `255ac68`: `loja_api.orders_since(desde,ate,max_pages)` (espelha `recent_orders` com piso/teto), `collect.py --backfill-pedidos/--desde/--ate` (lotes de 500, reusa `enrich_items`+`upsert_from_raw`, sem podar), `test_backfill.py` passa (idempotência real). Escopo limpo (3 arquivos, +146). **Operator-gated (a rodar pelo operador)**: `cd collector && uv run collect.py --backfill-pedidos --desde 2013-01-01` (precisa `collector/.env`) → conferir #16/#17 e `MIN(data)<2020-09-20` → deploy do `clientes.sqlite`. Preferir Step 0 (re-export completo do xlsx + re-seed) se possível — muito mais barato. Aguardando merge |
| 066 | Clientes & Vendas: lista por mais recente + Top 20 em seção própria + drilldown com chevrons + mobile | P1 | M | (065 p/ dado) | **DONE (código, revisado) 2026-07-10** — commit `7d0e21c`: `CLI_SORT` default → `ultima_compra` (NULL cai no fim), Top 20 vira card fixo abaixo (imune ao filtro), chevrons nos 2 níveis, cards `md:hidden`+tabela `hidden md:table`, `recorte=top&n=10\|15\|20` no backend (reusado pelo 069). Escopo limpo (2 arquivos, +81/-15). Nota menor: 2 condicionais mortas de `top20` (sempre false, inócuas). **Operator-gated**: Playwright 390/1280px + endpoint logado. Aguardando merge |
| 067 | Orgânico: seletor 7/14/30/60/90 (hoje só 7/30/90) | P1 | S | — | **DONE (código, revisado) 2026-07-10** — commit `00cfa88`: `analyze.py` `WINDOWS` += 14d/60d, 10 botões (5 desktop + 5 mobile) em `index.php` com classes idênticas ao vizinho; `app-organico.js` intacto (buildNav lê todos os `.period-btn`). Escopo limpo (2 arquivos). **Operator-gated**: `collect.py` do orgânico (sem creds IG) p/ regenerar `dashboard.json` + `jq` das janelas. Aguardando merge |
| 068 | Ficha: nome do usuário (não e-mail) na produção + modelagem vira lista + afordância de clicável | P1 | S | — | **DONE (código, revisado) 2026-07-10** — commit `98961f0`: `api/ficha.php:110` grava `$me['name']` (fallback e-mail); `app-ficha.js:648` otimista usa `__USER.name` (já injetado por `inc/guard.php` — no-op no ficha.php); modelagem `<input list>` com as 7 opções; ícone+underline no `prod-peek`. Escopo limpo (3 arquivos, +18/-4). **Operator-gated**: round-trip da etapa logado + dropdown no navegador. Aguardando merge |
| 069 | Aba Metas: sub-abas Top 10/15/20 + metas diária/semanal/mensal + ticket médio por estado/cidade | P1 | L | 065, 066 (Step 4) | **DONE (código, revisado) 2026-07-10** — commit `3b1c2a4`: novo `api/metas.php` (série anual/mensal, ticket médio geral/UF/cidade, realizado dia/semana/mês, meta base 12m — **filtro `{PAGA}` em TODOS os 7 agregados**, SQL 100% estática); nova aba na Gestão (oculta a social/vendedor) com 3 sub-abas; front NUNCA soma receita (só divide a meta). **SUPERSEDE o front do 033**. Escopo limpo (2 arquivos, +332). **SQL auditado contra o banco real** (48.873 pedidos): filtro de pago corrigido pelo executor (pegou "Pagamento devolvido/chargeback" que meu default deixaria passar) — série anual/ticket batem. Barra CSS em vez de Chart.js (gestao.php não carrega Chart.js). **Operator-gated**: endpoint logado + Playwright. Aguardando merge |
| 070 | Metas › aba **Cupons**: mais usados + rank de influenciadores (IGOR10, PAULIN10, RAPHA10…) + alerta de cupom prestes a travar | P1 | M | 069 (aba Metas), 065 (backfill que trouxe cupom de 2013-2020) | **DONE (código, revisado) 2026-07-13** — worktree `agent-a179eed1a4560f242`, commits `875c6fe` + `fc85c19`. Escopo limpo (8 arquivos). Endpoint exercitado de verdade pelo revisor (bootstrap stubado no worktree, arquivo real): `ok:true`, 26 pessoas no rank, Rapha 1 uso/R$ 372,60, **zero lixo numérico**, e na janela `tudo` aparecem SMART5/QUERO10/DRI5/MURILO10 — prova de que o filtro **por origem** preservou 2013-2020. **2 REVISEs aplicados**: (1) a faixa de alerta somava teto+vencido no título ("17 cupons vão travar" com 6 travando e 11 vencidos) → contadores independentes + card âmbar quando só há vencidos; (2) achados **no navegador**: a barra de receita pintava 2% para as 24 pessoas com R$ 0,00 (piso `Math.max(2,…)` aplicado a receita zero) → agora `receita > 0 ? Math.max(2,…) : 0`; e o ranking geral mostrava `ALAN15` com 0 usos sem explicação → coluna **Cancelados** adicionada (ele está lá por ter 1 cancelamento). O executor achou um erro do plano ("cupoms" → "cupons"), corrigido nos dois. Commits `875c6fe` → `fc85c19` → `a65aac5`. **VALIDADO NO NAVEGADOR (Playwright)**: 1440px e 375px, zero erro no console, sem scroll horizontal, botões 44px, 26 cards no mobile; janela `Tudo` exibe SMART5/QUERO10/DRI5/MURILO10 (prova visual do filtro por origem). Surpresa do dado real: **MURILO10 também está travando** (restante=3), além dos 5 previstos → são **6** cupons a arrumar na LI. **Operator-gated**: merge. Aguardando merge. — pedido do operador. Novo `api/cupons.php` + 4ª sub-aba; catálogo `/cupom/` da LI (11.429 cupons, endpoint que ninguém usava) vira `web/data/cupons.json`; registro curado `web/inc/influenciadores.json` (26 pessoas pré-populadas). **Escopo fechado pelo operador: sem backfill** — "puxar em tempo real desse último mês adiante". ⚠ 3 armadilhas que o plano documenta e que quebram o painel se ignoradas: (a) cupom existe onde `origem <> 'seed'` — filtro **por origem, nunca por data** (um clamp em 05/04/2026 apagaria 559 usos reais de 2013-2020: SMART5=147, QUERO10=96); (b) descartar só código **100% numérico** (voucher Fidelizar Mais, 90% do catálogo) — "começa com dígito" apagaria `10WIL`/`377OFF`; (c) `web/data/cupons.json` **precisa entrar no `git add` do `daily.yml:65`** (lista fixa), senão nunca chega em produção |
| 071 | Bot de WhatsApp do Emaús — conversa de verdade com intuito de vender (voz do Loponte, catálogo real, handover humano) | P2 | L | nenhuma de código; exige `uv` + `collector/.env` (snapshot de catálogo) | **DONE (código, revisado — APPROVE) 2026-07-15** — executado por subagente em worktree isolado (`agent-a2aa86aeef48e706c`, branch `worktree-agent-a2aa86aeef48e706c`, commits `cd23a7d`+`0ec29bc` sobre `8249ac9`) + **revisado pelo curador** (escopo limpo: 16 arquivos, todos in-scope; self-check **12/12** OK re-rodado; greps de segurança OK — 1 só `sendMessage`, 0 `type!==notify`, env limpo; **código lido inteiro** — voz verbatim, cerca `<NONCE>`, `execFile` sem shell, 4 flags, bifurcação `fromMe`, filtro de saída, trava de crise, opt-out, retenção 90d). Desvios do executor, todos meritórios: fix da forma do catálogo (tira `gerado_em` na borda p/ o `filtrarSaida` verbatim), coluna `nudge_enviado`, `.unref()` nos timers (bug real), IDs únicos por corrida no self-check (bug real), `package-lock.json` no commit. ⚠️ **GATE antes de conectar mensagem real**: (a) ✅ **regex de crise CORRIGIDO** (commit `0ec29bc`, decisão do operador 2026-07-15): nova `PERDA_PESSOA` pega "perdi meu pai/mãe/avó/filho/irmã..." e NÃO dispara em "perdi meu pedido/rastreio/cartão/cupom" — travado por assert no self-check (curador verificou: 10/10 casos + 12/12 grupos); (b) ✅ **gate `TOOLS=0` RODADO** (curador, 2026-07-15) → imprimiu exatamente `TOOLS=0 []`, `mcp_servers []`, zero PII em `~/.claude/projects`; (c) ✅ **catálogo gerado** (`whatsapp-bot/data/catalogo.json`, 8 girar + 8 acabando, Verify OK) — nota de dado: o balde `girar` tem estoque de **blank DTG compartilhado** (7 peças com grade idêntica, é o que a LI devolve; `girar` não cita estoque, então ok) e "OVERSIZED BRASIL" veio com `P:-1`/sem-preço (dado torto da LI, peça ainda qualifica por ter M:3); (d) menor: `readMessages`/tiques-azuis nunca é chamado (index.js passa msgKey=null) — ligar antes de produção. **Falta só: teste manual com QR (Step 3) + merge** (decisão do operador). **Voz DESTRAVADA 2026-07-15** — vem do jeito que o operador escreve: minúsculo, português correto, sem gíria, sem Bíblia pra vender; persuasão sutil; Max aprovado p/ teste controlado; só reativo. Escrito 2026-07-14 a pedido do operador (`plan <description>` via skill `improve`, efeito `deep`), **revisado** no mesmo dia (`review-plan`, autocrítica + agente de leitura a frio). Arquitetura confirmada com o operador: (1) conexão **não-oficial via QR code** (tipo Baileys), não a Cloud API oficial da Meta — bate com "roda localmente" e "a pessoa não percebe que é um robô", risco aceito de ban mitigado testando só em número descartável; (2) motor de LLM via **Claude Code CLI headless (plano Max)**, não a API paga — mesmo padrão de custo zero do `painel-atualiza`, mas headless (sem humano no loop), **não** o fluxo emit/apply manual. Reusa `_VOZ`/`_TOM_GUIA`/`_NARRACOES` de `collector/llm.py` como texto de prompt (o `cache_control`/API direta que o Plano 016 preparou NÃO se aplica aqui — é caminho diferente). Venda **sempre** termina em link pro site `coletivoemaus.com` — nunca cria pedido via API (confirmado: `web/api/loja_write.php` está 100% bloqueado por 403 pra escrita de produto, decisão 2026-07-06, e nunca teve escrita de pedido). **REESCRITO 2026-07-14 pelo pedido do operador** (bot deixa de ser "SDR persuasivo" e vira **conversa de verdade com intuito de vender**) após **3 rodadas de revisão adversarial (ultracode, 8 agentes)**. Plano: 403 → ~1000 linhas, tudo verificado na máquina. **O bot**: não força venda, responde a dúvida primeiro, oferece do catálogo REAL quando o cliente não sabe o que quer, pergunta o tamanho, fecha no site. **Voz = Loponte** (fontes reais: `Estrutura/raw/marca/03-voz-captada.md` — bordões captados do Tom; **NUNCA** o `_TOM_GUIA` de `llm.py:130-163`, que é voz de roteiro de vídeo e literalmente PROÍBE vender e proíbe os bordões dele). **HANDOVER**: o Tom digita no celular → bot cala; 10 min sem ele → bot volta sabendo o que ele disse. **Descobertas que mudaram o desenho** (nenhuma era óbvia): (1) **o tamanho SEMPRE existiu** — está no sufixo do SKU (`-p`/`-m`/`-g`/`-gg`), e o parser já roda em produção (`app-gestao.js:52`); (2) **a URL do produto é o `apelido` do PAI** + `https://www.coletivoemaus.com` — provado por pageviews reais no GA4, não por inferência; o pai pode estar INATIVO com filhos ativos (6.148 casos = link morto); (3) "mais estoque" e "pouca venda" são **a mesma lista** (`estoque.parado`); (4) 635 famílias **não têm preço** → o bot não pode inventar. **Bloqueantes corrigidos**: (a) `--tools ""` NÃO desliga MCP (medido: 19 ferramentas do `claude-mem` sobrevivem, **com escrita**) — só `--strict-mcp-config` zera; agora há comando que PROVA `TOOLS=0`; (b) **o filtro `type !== 'notify'` mataria o bot** — o `type` do Baileys é do LOTE, não da mensagem (`event-buffer.js:90-98`, `finally` vazio): o bot responderia a 1ª mensagem e emudeceria, e o operador debugaria o Claude CLI em vez do event buffer; (c) `fromMe` não pode ser descartado (é o sinal do handover) nem aceito (é o eco do bot → loop infinito) → vira **bifurcação** por `key.id` gerado por nós (`generateMessageIDV2`) e persistido; (d) tripwire de crise antes do LLM (o bot ofereceria camiseta a quem fala em luto/suicídio — único achado com risco a uma PESSOA); (e) guarda de saída valida preço/URL **contra o catálogo** (preço alucinado = oferta vinculante, CDC art. 30; link inventado = marca virando phishing); (f) `claude -p` gravava a mensagem do cliente em texto claro em `~/.claude/projects/` → `--no-session-persistence`; (g) allowlist comparava E.164 com JID `@s.whatsapp.net` (nunca casava, e o self-check passava assim mesmo); (h) Baileys `latest` é um RC e a 6.17.16 tem zero-day de spoofing → pin exato 6.7.23. **Também**: LGPD do próprio protótipo (aviso, APAGAR/opt-out, retenção 90d — o bot já trata dado sensível), log append-only, debounce, humanização real (número ficava online 24/7). 🛑 **STOP**: antes de atender terceiro de verdade, resolver os **termos do plano Max** (assinatura de consumidor como motor de bot comercial pode custar a conta que roda o Claude Code do operador); só teste no próprio número é uso pessoal. **Fora de escopo**: outreach a inativos (029/030/033 + LGPD), deploy 24/7, `clientes.sqlite` |
| 072 | Bot: destravar pareamento — versão do WA Web em runtime + pareamento por número | P0 | S | 071 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `5b95bc6` (worktree `agent-a2aa86aeef48e706c`). Escopo limpo (2 arquivos). Curador re-rodou TODOS os critérios: `wa web: 2.3000.1035194821` (> embutida), **QR renderizou** (30 linhas ASCII), `código de pareamento: XXXX-XXXX` impresso, **0 "Connection Failure"**, selfcheck 12/12. ⚠️ Lição da revisão: pedido de pareamento ABANDONADO invalida as credenciais em `auth/` — a execução seguinte cai em "deslogado: apague auth/ e reescaneie" (comportamento correto do bot). O curador deixou `auth/` LIMPO pro teste do operador. Aguardando merge |
| 073 | Bot: estoque ao vivo na grade via LI (somente leitura, como o painel) | P1 | M | 072 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `194af8d`. Escopo limpo (5 arquivos; `catalogo.json` regenerado com `id` na grade fica gitignored). Curador re-rodou: selfcheck **13/13** (grupo 13 auditado — asserts reais de in-place/skip/preserva), `node --check` 3/3, GET-only (grep `method\|POST\|PUT\|DELETE` = 0), `ids ok 64`, **ciclo live re-executado: `{itens: 64, atualizados: 0, falhas: 0}`** com o header de produção. Credencial só em closure, log imprime só o caminho do `.env`. Desvio meritório do executor: regeneração escreve em `.new` e move após validar o JSON. Aguardando merge |
| 074 | Bot: reconhece remetente em chat `@lid` via `senderPn` (mensagem de cliente não é mais descartada em silêncio) | P0 | S | 071-073 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `b365e93`. Bug achado no TESTE LIVE: testador com privacidade LID mandou "oi" e `telefoneDe()` devolveu null (o `remoteJidAlt` que o 071 previu NÃO existe no baileys 6.7.23 — lá o campo é `senderPn`, `decode-wa-message.js:91`) → fail-closed silencioso. Fix: candidatos += `senderPn`/`participantPn`; mapa lid→telefone p/ handover (só após o cliente falar 1x, limitação documentada); fail-closed agora loga `sem_telefone`; resposta NUNCA roteia pra JID `@lid` (cai no `<tel>@s.whatsapp.net`). Curador re-rodou: selfcheck **14/14** (grupo 14: lid+senderPn, mapa fromMe, lid frio, regressão), `node --check` 2/2, escopo limpo (3 arquivos). Menor conhecido (fora de escopo): fallback de ÁUDIO em chat lid ainda responde pro JID cru (`index.js:233`). Aguardando merge |
| 075 | Bot: ritmo configurável por env + identidade `lid:` quando o WA não manda telefone | P0 | S | 074 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `2204bac`. Achados live: (a) latência 13-20s (debounce 6s + CLI + "pensando" 2-6s + digitação 22 chars/s) → knobs `BOT_DEBOUNCE_MS/BOT_PENSAR_MIN_MS/BOT_PENSAR_MAX_MS/BOT_CHARS_POR_SEGUNDO/BOT_DIGITACAO_MIN_MS/BOT_DIGITACAO_MAX_MS`, **defaults de produção idênticos**; (b) msg real de `4574307954817@lid` chegou SEM `senderPn` (privacidade WA) → identidade vira `lid:<id>`, allowlist aceita os dígitos crus (norm() já ignora o prefixo), resposta volta pelo próprio `@lid` (empírico no 6.7.23; falha apareceria como `erro_processar`, não silêncio). Desvio meritório: grupo 14/caso 3 atualizado (fromMe em lid frio agora = humano `lid:` → handover cobre chat lid). Curador re-rodou: 15/15, checks 3/3, escopo limpo (4 arquivos). Aguardando merge |
| 076 | Bot: pina modelo `claude-sonnet-5` effort `high` (knobs `BOT_MODEL`/`BOT_EFFORT`) | P1 | S | 071 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `1646c3e` (+2 linhas). Sem isso o bot herdava o modelo default do CLI do operador (mudava junto com o `/model` dele — chegou a rodar em Fable). Decisão do operador: Sonnet 5 high (conversa bem, fração do custo de Opus/Fable na cota Max). Fallback de custo: `BOT_EFFORT=medium`; mínimo `claude-haiku-4-5-20251001` (menos sutil). 15/15 re-rodado. Aguardando merge |
| 077 | Bot: trava por telefone com coalescing (acaba com resposta duplicada) | P0 | S | 071-076 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `a342ac3`. Curador re-rodou: selfcheck **16/16** (grupo 16 = teste de concorrência real, prova que mesma-chave nunca roda 2× em voo + coalesce + 1 re-execução), `node --check` 2/2, diff idêntico ao plano, escopo limpo (3 arquivos: novo `src/trava.js`, index.js, selfcheck). Aguardando merge. Bug de comportamento do teste live: cliente manda 2 mensagens seguidas ("queria a tetelestai" + "?" 8s depois) → duas gerações sobrepostas → resposta **duplicada** (confirmado no histórico, 14:14:49+14:14:56 p/ …4895685). Causa: sem trava por telefone durante a chamada do CLI (o debounce só cobre ANTES da geração; **existe em produção também**). Fix: `src/trava.js` (`comTravaPorChave` — 1 geração em voo por telefone, coalesce do que chega no meio) + selfcheck grupo 16. Independente dos outros |
| 078 | Bot: link do site só quando o cliente pedir | P1 | S | 071-076 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `9212d35`. Curador leu o diff (4 substituições verbatim), `grep coletivoemaus.com` = 3, 16/16, escopo limpo (só conversa.js). Aguardando merge. No teste live o bot jogava "coletivoemaus.com" em quase toda mensagem, sem mostrar produto. Causa: **prompt** (`conversa.js:28` CTA obrigatório no fecho + few-shots 129/144/149 que empurram pro site sem o cliente pedir), NÃO o fallback da guarda. Fix: só texto de prompt (`grep coletivoemaus.com` cai de 6→3). Sem código |
| 079 | Catálogo do bot carrega a URL da imagem do produto | P1 | S | 073 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `2a4113c`. Curador re-rodou o teste offline da regex (inclui caso logo-antes-da-foto → pula o logo, pega a peça), diff idêntico, escopo limpo (só export_catalogo_bot.py). Aguardando merge. Base do 080. A foto vive no CDN da LI e só aparece na PÁGINA do produto (a API `produto/` não traz imagem — confirmado). O export resolve a URL por regex do HTML da página (cuja `url` o catálogo já tem; padrão do CDN provado ao vivo na tetelestai) e grava no campo `imagem`; falha → `null` → bot cai pro texto. Regex testada offline. **Bloqueia 080** ⟶ **REVERTIDO pelo 081 (16/07)**: operador trocou por link direto do produto (a página tem `og:image` → o WhatsApp já mostra a foto na prévia) |
| 080 | Bot mostra a FOTO do produto (marcador `[foto: nome]`) | P1 | M | 077, 078, 079 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `1ef9b71`. Curador leu o diff INTEIRO dos 6 arquivos: `enviarImagem` espelha o par id+registro (handover-safe), `montarPrompt` tira `imagem` (não vaza a url do CDN pro modelo), marcador extraído ANTES da guarda, fail-closed. selfcheck **17/17** (grupo 17 real), `node --check` 5/5, escopo limpo. ⚠️ **Pra foto aparecer no teste live**: regenerar `catalogo.json` (`cd collector && uv run python export_catalogo_bot.py > ../whatsapp-bot/data/catalogo.json`) — o campo `imagem` só entra na próxima coleta; sem isso `fotoDoCatalogo` devolve null e o bot cai pro texto (sem erro). Aguardando merge. O bot passa a mandar a imagem da peça: o modelo emite `[foto: nome]`, o bot resolve contra o catálogo (fail-closed: desconhecida/sem imagem → só texto) e envia via novo `enviarImagem` que **espelha o par id+registro do `enviar`** (senão vira handover). `montarPrompt` deixa de vazar a url do CDN pro modelo (senão a guarda bloquearia o eco). 6 arquivos + selfcheck grupo 17. Empilha sobre 077+078+079 ⟶ **REVERTIDO pelo 081 (16/07)**: o link direto do produto abre com foto no WhatsApp, tornando o download de imagem redundante |
| 081 | Bot: reverter o download de imagem (079+080) | P1 | S | — | **DONE (revert, revisado — APPROVE) 2026-07-16** — 2 commits de revert (`1f3371a`, `43a68bb`). Curador confirmou: `git diff 9212d35 HEAD` VAZIO (tree idêntica ao pós-078), 16/16, greps de imagem = 0. Base limpa pra reescrita |
| 082 | Bot: módulo de catálogo ao vivo (índice do painel + casador de nome + busca de variação) | P0 | M | 081 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `6ad124f`. Novo `catalogo_vivo.js` (reusa `produtos_index`+buckets do `loja.json`, casador por token distintivo) + `pecaViva` no `loja_viva.js` (GET `produto/<pai>`→filhos→estoque, espelha `fetchVariacoes` do painel). Probe ao vivo do executor: a LI **não** embute tamanho/estoque no pai (`variacoes` vazio) → caminho por filhos, comprovado. selfcheck grupo 17 (casador, offline); `pecaViva` é rede (validada no 083). 17/17 |
| 083 | Bot: busca variações ao vivo por peça citada + manda o link direto | P0 | L | 081, 082 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `82afaa8`. Reescreve o núcleo: `index.js` lê `loja.json` (índice+ofertas, recarrega 30min), por turno detecta a peça citada (mensagem + última fala do bot), busca ao vivo (`pecaViva`) e injeta; `conversa.js` `montarPrompt` de 2 níveis (peças AO VIVO vs nomes de oferta) + prompt manda o **link direto** (`url`); `guarda.js` valida contra as peças vivas. Tira o `catalogo.json`/refresh do 073. Curador leu o diff inteiro dos 4 arquivos, 17/17, 8/8 `node --check`. ⚠️ **CÓDIGO-verificado, não LIVE-verificado**: falta rodar o bot e conversar (casamento de nome real, `pecaViva` ao vivo, link, comportamento) ⟶ **LIVE-testado 16/07: reprovou** (ver 084) |
| 084 | Bot: para de negar o catálogo — cache do `pecaViva` + oferta por categoria + prompt anti-negação | P0 | M | 082, 083 | **DONE (código, revisado — APPROVE) 2026-07-16** — commit `b6d315f`. Achado no TESTE LIVE do 083 (conversa real com …4895685): o bot **negou peças reais e em estoque** — "revival" (21 un.), "good news" (4-9 un.) → *"não achei"*; "tem moletom?" → *"só camiseta"* (há 8 moletons/5 calças ativos) — e caía no link genérico do site. Sonda com os módulos reais provou que `acharPecas→pecaViva` resolve todas com link/grade; 3 causas: (1) categorias ("moletom"/"calça") caem no set `GENERICOS` → `acharPecas` [] → bot só vê ofertas camiseta; (2) sem cache, `pecaViva` refaz 5-9 GETs/peça a cada turno → estoura o rate-limit da LI (~100/min) → `null` em silêncio → bot "não acha"; (3) o prompt deixava o LLM afirmar não-existência e empurrar pro site. Fix (decisão do operador: listar as estampas da categoria + só link direto): cache curto no `pecaViva` (`_cachePeca`+TTL 60s via `BOT_PECA_TTL_MS`, só cacheia sucesso), `montarIndice` monta `categorias` (1º token; camiseta fica de fora) + novo `acharCategoria` (tolera plural/acento), `index.js` oferece a categoria quando nada é nomeado, `conversa.js` ganha bloco "A LOJA TEM MUITA COISA" + "ESGOTADO ≠ NÃO TENHO" + few-shots 11/12. Curador re-rodou por conta própria: `npm test` **17/17** (grupos 4 e 17 estendidos), escopo limpo (5 arquivos), diff bate hunk a hunk; **sonda no `loja.json` real**: categorias `moletom(7)/jaqueta(32)/calca(5)/gorro(5)/bone(3)/sacola(3)`, `acharCategoria` lista as estampas certas e devolve null pra "camiseta"/"oi"; **cache provado: 1ª busca 1492ms → 2ª 0ms**. Bot **reiniciado** com o código novo (PID 46159, conectado). ⚠️ Falta o RE-TESTE live (moletom/revival/good news) + merge. Manutenção: se o link genérico persistir como fallback, apertar o `filtrarSaida` (fora de escopo agora) |

| 085 | Bot: emoji com parcimônia — regra + tira 🙂 dos few-shots de abertura | P1 | S | 084 | **DONE 2026-07-16** — commit `8737f28`, validado live |
| 086 | Bot: proíbe travessão na voz | P1 | S | 085 | **DONE 2026-07-16** — commit `be42dcb`, validado live |
| 087 | Bot: filtro de saída não bloqueia o link do produto (falso-positivo `vazou_prompt`) | P0 | S | 083 | **DONE 2026-07-16** — commit `31f5671`. O link de QUALQUER camiseta-oversized casava o prefixo de 40 chars da URL do few-shot 10 → fallback genérico + turno bloqueado não salvo (bot perdia o contexto e re-perguntava tamanho); 3 sintomas, 1 bug. Fix: policia só as REGRAS (antes de `EXEMPLOS (few-shot`) + ignora URLs. Validado live (link entregue, 0 `bloqueado_saida`) |
| 088 | Bot: peça ativa da conversa — "m" solto resolve pra peça do CLIENTE + tamanho 1× + link no interesse | P0 | M | 084, 087 | **DONE (código, revisado — APPROVE) 2026-07-17** — commit `ed1b751`. `pecaAtivaDaConversa` (catalogo_vivo.js) ancora na última peça que o CLIENTE nomeou (fala do bot só desempata se ele nunca nomeou); prioridade: nomeada-agora → categoria (sem arrastar peça velha) → peça ativa. Prompt: TAMANHO perguntado 1× só + TAMANHO SOLTO pertence à peça em pauta + INTERESSE ⇒ link NA MESMA mensagem + regra de voz destravada (o "link só quando pedir" valia só pro site genérico, mas o LLM lia como proibição do link direto). Grupo 18 de regressão (o caso real revival/metanoia); 18/18. Curador revisou o diff hunk a hunk e re-rodou os testes. ⚠️ Falta RE-TESTE live |
| 089 | Limpeza: remove o caminho morto de catálogo (`cicloEstoque`/`iniciarRefresh`, `catalogo.json`, `export_catalogo_bot.py`) | P1 | S | 088 | **DONE (código, revisado — APPROVE) 2026-07-17** — ver linha do commit no plano; o caminho vivo (`pecaViva`/`estoqueDe`) fica intacto |
| 090 | Bot reconhece o cliente pelo telefone (`clientes.sqlite` do painel) | P1 | M | 088; FRESH-01 | **DESIGN — AGUARDANDO APROVAÇÃO** (3 decisões de PII/LGPD listadas no plano; não executar antes) |
| 091 | Bot: estado re-checado em voo (crise/opt-out pós-CLI) + crise antes do rate-limit + turno acumulado sanitizado + boot resiliente + aviso loja.json >48h | P0 | M | — | **DONE (código, revisado — APPROVE) 2026-07-17** — commit `85123bd` (worktree `lote-17-07-bot`, branch `worktree-lote-17-07-bot` sobre `254a080`). Curador re-rodou: selfcheck 21/21 (grupo 19 novo, asserts estáticos dos 4 fixes), diff lido inteiro, escopo limpo. Nota menor: o log pós-CLI agora usa `estado_mudou_em_voo` pros 3 casos (antes distinguia `humano_assumiu`) — simplificação aceita. Aguardando merge |
| 092 | Bot: guarda não bloqueia falas sancionadas (identidade "sou o bot" — bug PROVADO em runtime) | P0 | S | — (antes do 093) | **DONE (código, revisado — APPROVE) 2026-07-17** — commit `d6e1ca7`. Desvio meritório do executor: a fala real no template literal tem `\n` do wrap de linha (l.109-110) — `FALAS_SANCIONADAS` usa a fatia byte-exata (o plano mandava "copie EXATAMENTE"). Curador re-provou: identidade 1-linha `ok:true`, vazamento de regra `vazou_prompt`. Grupo 20 trava os 2 lados (se o prompt reflow, o teste grita). Aguardando merge |
| 093 | Bot: papo solto + "desbaratinada" de volta pra venda (pedido do operador 17/07) | P1 | M | 092 | **DONE (código, revisado — APPROVE) 2026-07-17** — commit `e784239`. Seção PAPO SOLTO + few-shots 14/15 verbatim do plano; seções aprovadas (PERSUASÃO/ABERTURA/IDENTIDADE/ASSUNTO PESADO) byte-idênticas; 4 falas novas passam na guarda (curador re-provou); contagem de `coletivoemaus.com` travada em 5 (sem link novo). Grupo 21. ⚠️ Falta RE-TESTE live (bot fora do ar) + merge |
| 094 | Painel: sub-escopo da Gestão no SERVIDOR (social/vendedor sem clientes/metas/cupons/ga4 por API direta — SEC-01) | P1 | M | — | **DONE (código, revisado — APPROVE) 2026-07-17** — commit `53a2a4f` (worktree `lote-17-07-painel`, branch `worktree-lote-17-07-painel` sobre `254a080`). `GESTAO_SUB`+`gestao_sub_can` em roles.php + gates em clientes/metas/cupons/data(ga4). Matriz papel×endpoint conferida contra `ROLE_GES_TABS` real: zero conflitos (social mantém ga4/Tráfego; vendedor mantém clientes+produtos). Curador re-rodou `php -l` 5/5. **Operator-gated**: teste logado com usuário social/vendedor real após deploy. Aguardando merge |
| 095 | Painel: 4 consertos S — Metas no fuso de SP, esc() no filtro da Loja, OTP uniforme, CSRF em ads_publish/loja_write | P1 | S | — | **DONE (código, revisado — APPROVE) 2026-07-17** — commit `6feb120`. Desvio meritório: metas.php tem as âncoras de "agora" DUPLICADAS em pares receita/pedidos (o plano elidiu com "..." e previa 6; o executor aplicou nas 9 reais + comentário = 10 no grep) — consertar só 6 deixaria dia_receita em SP e dia_pedidos em UTC. Curador leu o diff hunk a hunk: correto e completo. OTP: 429→resposta uniforme + `audit('otp_rate_limited')`. CSRF nos 2 endpoints + callers (`showAdStructure` e o funil `postWrite`). Aguardando merge |
| 096 | Painel: frescor visível — idade dos snapshots + "último pedido via webhook há X min" | P1 | M | 094, 095 (mesmos arquivos) | **DONE (código, revisado — APPROVE) 2026-07-17** — commit `2ec851e`. `X-Snapshot-Mtime` no data.php, chave `webhook{ultimo,total}` no clientes.php, `frescorBadge()` em app-shared (âmbar >24h, vermelho >48h), badge do catálogo na aba Produtos + "pedidos ao vivo via webhook · último há X" na Clientes&Vendas (âmbar quando total=0). Guard de null conferido pelo curador. **Operator-gated**: visual logado pós-deploy. Aguardando merge |
| 097 | Bot: transcricao.jsonl na LGPD — retenção 90d + APAGAR expurga o telefone do log | P2 | M | 091 | TODO |
| 098 | Collector: 5 blindagens — falha de página ≠ fim da lista, itens preservados, sem UnboundLocal/NameError, IG com teto de retry | P2 | M | — | TODO |
| 099 | CLAUDE.md do repo + README com bot/webhook + DEPLOY-AUTH com 7 papéis e deploy manual | P2 | S | (por último no lote) | TODO |
| 100 | Teste de caracterização do upsert do webhook (caminho do dinheiro em PHP) | P2 | M | — | TODO |
| 102 | Bot: TROCA o cupom — sai bemvindo15, entra LOP10 (10%, site inteiro, falas ditadas pelo operador) | P1 | S | 101 | **DONE (código, revisado — APPROVE) 2026-07-17** — commit `79127de` (topo da branch `worktree-lote-17-07-bot`). LOP10 conferido AO VIVO na LI: ativo, 10% porcentagem, validade 2028-12-31, sem valor mínimo, **quantidade 100** (⚠️ operador: subir na LI antes de escalar — padrão da casa é 999999), 1/cliente. Falas ditadas verbatim nos few-shots 7/16/17 (normalização mínima: minúsculo + "dá"); seção CUPOM LOP10 sem condição de primeira compra. Guarda: sanciona SÓ lop10 com SÓ 10% — curador re-provou 8 casos, incl. bemvindo15 (cupom antigo) BLOQUEADO como regressão e NATAL10-com-10% bloqueado (percentual certo, cupom errado). Selfcheck 22/22. ⚠️ Falta teste live + conferir 10% no checkout |
| 101 | Bot: cupom bemvindo15 (15% primeira compra) no fechamento e na resistência — guarda sanciona SÓ ele | P1 | S/M | 092, 093 (empilha no worktree do bot) | **SUPERSEDED pelo 102** (decisão do operador 17/07: LOP10 10% site inteiro, "para termos uma margem") — a ESTRUTURA do 101 (seção+few-shots+guarda sancionadora) fica; só o cupom troca. **DONE (código, revisado — APPROVE) 2026-07-17** — commit `1fff510` (empilha sobre `e784239` na branch `worktree-lote-17-07-bot`). Cupom CONFERIDO no catálogo real: BEMVINDO15 ativo, 15% porcentagem, validade 2027-06-30, restante 2623, por_cliente 1. Seção CUPOM DE PRIMEIRA COMPRA + few-shot 7 reescrito (a fala velha "se rolar promoção eu te aviso" seria bloqueada pela guarda nova — saiu) + few-shots 16/17 sem URL (trava do grupo 21 mantida em 5). Guarda: cupom/desconto passa SÓ citando bemvindo15 sem percentual ≠15 — curador re-provou 8 casos (3 sancionados passam; 20%/NATAL10/bemvindo15-com-30%/promoção-solta bloqueiam). Selfcheck 22/22. Nota de comportamento: negação seca de promoção ("não tem promoção") sem citar o cupom AINDA bloqueia — intencional, o prompt sempre leva pro bemvindo15. ⚠️ Falta teste live (pedir desconto no 2º número) + conferir o cupom aplicando 15% no checkout | 

| 103 | Produção com 5 etapas (remove "Entrega"; Estoque conclui a OP) | P1 | S | — | **DONE (código, revisado — APPROVE) 2026-07-17** — worktree `agent-a1ad2707edfcddf7e`, branch `advisor/103-producao-5-etapas` (base origin/main `4172b1b`), commit `00871a1`. Curador re-rodou: `php -l` + `node --check` OK, diff = só os 2 arquivos (−`'entrega'` dos dois arrays), `data_entrega` intacto (6 refs), grep `entrega`=0. Base do lote empilhado 104→106→105. Aguardando merge |
| 104 | Token da OP (HMAC) + QR acima do CNPJ + gera ao salvar/PDF + QR na Produção | P1 | M | 103 | **DONE (código, revisado — APPROVE) 2026-07-17** — empilhado no worktree do 103, commit `5925e40`. Curador leu o diff inteiro + re-rodou: `php -l`×2 + `node --check` OK; `op_url()` HMAC-SHA256 20hex com guarda de segredo (null→sem QR); `save`/`get` devolvem, `list` intacto; `config.sample.php` formato `return[]`; `qrcode-generator` pinada síncrona; `getFichaData`→`{payload,op_url}` (2 chamadores atualizados), rename `payload`→`peek` no openPeek sem órfão; `exportPDF` salva antes do print. Escopo = 4 arquivos. ⚠️ Operador: setar `OP_TOKEN_SECRET`/`OP_BASE_URL` + calibrar `QR_BOX` visualmente. Aguardando merge |
| 105 | Página pública `op.painelemaus.site` + endpoint por token (confirma setor/encarregado; Estoque→concluída) | P1 | L | 103, 104 | **DONE (código, revisado — APPROVE) 2026-07-17** — empilhado (topo da branch), commit `0ed8152`. Curador re-rodou: `php -l`×2 OK; `api/op.php` público SEM login/CSRF real (as 3 palavras só no comentário, 0 chamadas), gate = `op_token_ok`→`hash_equals` nas 2 rotas, etapa whitelisted, encarregado validado contra o setor (L60), obs≤500, `audit` em todo confirmar; `op.php` exige setor+encarregado (confirmar disabled até preencher, avisa campo faltando). Só 2 arquivos novos. **Operator-gated**: criar subdomínio no cPanel + testar scan ao vivo. Aguardando merge |

> **Lote QR/OP EXECUTADO 2026-07-17** (`improve execute`): os 4 planos foram executados por subagentes `sonnet` **empilhados num único worktree** (`.claude/worktrees/agent-a1ad2707edfcddf7e`, branch **`advisor/103-producao-5-etapas`**, base `origin/main` `4172b1b`), 1 commit por plano (`00871a1`→`5925e40`→`7753e77`→`0ed8152`) + o ajuste `eeb2950` (aviso-ao-clicar na op.php), e **revisados um a um pelo curador** (escopo + diff lido + `php -l`/`node --check` re-rodados). **Todos APROVADOS.** Footprint total: **6 arquivos, +417/−15** (`api/ficha.php`, `app-ficha.js`, `ficha.php`, `config.sample.php` + novos `api/op.php`, `op.php`). `main` NÃO foi tocado, nada mergeado.
>
> **VALIDADO NO NAVEGADOR (Playwright, 2026-07-17)** — ambiente descartável (config via `PAINEL_CONFIG` + banco temp + `OP_TOKEN_SECRET` de teste, `.painel-data` real intocado), servido do worktree, login OTP dev, 0 erro de console. Provado ao vivo: **(104)** QR renderiza na folha A4 **acima do CNPJ** (77,8%/79,4% — screenshot), URL assinada bate com o token, QR aparece ao salvar e no peek da Produção; **(105)** endpoint público responde a token BOM **sem cookie** e 403 a token errado; a página abre pelo QR, identifica a OP, exige setor+encarregado (Confirmar travado só com o setor), confirma Estoque por Milena → **banco: status `concluida` + estoque por Milena + obs + audit `op_confirmar`**; **(106)** edição gera rascunho no localStorage, `beforeunload` dispara, modal "Ficha não salva" abre ao trocar, banner de restore reaparece no reload e restaura o campo. ✅ **Aviso-ao-clicar CORRIGIDO** (commit `eeb2950`, validado no navegador): o botão Confirmar agora fica **sempre ativo** e clicar com campo faltando avisa qual — sem nada → "Escolha o setor."; com setor sem encarregado → "Confirme o encarregado." (a linha anti-duplo-submit segue desabilitando só durante o envio).
>
> **MERGEADO + DEPLOYADO 2026-07-17.** Merge `--no-ff` no `main` (commit `0b8c5f7`, limpo, 6 arquivos +424/−15). Deploy **cirúrgico** (só os 6 arquivos QR/OP via lftp SFTP, NÃO o `web/` inteiro — preserva os snapshots de `web/data/`). Smoke em prod: `op.php`=200, `api/op.php`=403 "Link inválido" (vivo, segredo ainda vazio), `ficha.php`=302. Merge é **LOCAL** (não pushado pra origin).
>
> **ATIVADO EM PROD 2026-07-17 (sem subdomínio, decisão do operador).** `OP_TOKEN_SECRET` (openssl rand -hex 32) + `OP_BASE_URL=https://painelemaus.site/op.php` inseridos no `painel-config.php` de produção via SSH (get→patch→put, com backup .orig + restauração automática se o site quebrasse). Verificado: `login.php`=200 (site ok), `api/op.php` com token válido p/ id inexistente → **404** (não 403), provando que o HMAC valida com o segredo. **QR/OP está 100% no ar.** O segredo vive só no `painel-config.php` do server (não em collector/.env; nunca impresso).
>
> Restante **opcional**: (1) `git add -f` nos planos + push pra origin (merge está só local; deploy é lftp, não git); (2) subdomínio `op` depois — é só trocar `OP_BASE_URL`, e os QRs do domínio principal continuam válidos (op.php responde nos dois hosts); (3) calibrar `QR_BOX` fino.
| 106 | Ficha: auto-save de rascunho + aviso ao sair sem salvar | P1 | M | — | **DONE (código, revisado — APPROVE) 2026-07-17** — empilhado no worktree do 103/104, commit `7753e77`. Curador leu o diff + re-rodou: `node --check` + `php -l ficha.php` OK; aditivo (não reescreveu `loadFicha`/`saveFicha` — só `clearDraft()` no ponto de convergência + 3 wraps `guardLeave`); `beforeunload`=1, `guardLeave`=4, `#modal-leave`=5; `applyPayload` standalone; `esc()` no banner; chave `walk_ficha_draft_v1` ≠ `walk_fichas_v1`. Escopo = 2 arquivos. **Operator-gated**: comportamento visual (save/restore/beforeunload/modal). Aguardando merge |

Status: TODO | IN PROGRESS | DONE | BLOCKED (com motivo) | REJECTED (com motivo).

## Lote 2026-07-20 (improve deep — Produção com QUANTIDADE) → planos 108-111

Gerados contra o commit `6eab868`. Fonte: pedido do operador (20/07, texto longo +
3 imagens de referência) + a página `🧠 Planejamento - gpt` do Notion (o link
compartilhado do ChatGPT **não abre por fetch** — exige JS/login; o texto veio pelo
Notion via MCP). Recon: 3 agentes read-only em paralelo (fluxo produção/OP/QR;
UI/navegação/tema; API/dados/backend) + leitura própria de todos os arquivos
citados nos planos.

**O problema em uma frase**: o painel responde só "onde está a ficha?" — o QR grava
um booleano `{done, ts, por, obs}` ([`web/api/op.php:67`](../web/api/op.php)) e não
existe registro de quantidade em lugar nenhum do sistema.

### Decisões do operador (20/07) que os planos implementam

| Pergunta | Decisão |
|---|---|
| Granularidade do apontamento | **Todos os setores por tamanho** (não só Corte/Costura) |
| Ficha Emaús (sem quantidade fixa) | Marcílio digita **por tamanho**; a soma **vira a meta** para os setores seguintes |
| Como o encarregado lança | **Soma o que fez hoje**; o sistema acumula (eventos append-only, permite gráfico diário) |
| Acesso ao QR | **Continua público** (token HMAC), com **auditoria** de todo lançamento |
| Meta do dia por setor | **Derivada das fichas em aberto e do prazo** (não capacidade fixa) — pertence ao Plano 112 |
| Corte acima da meta | Registra o excedente e **avisa**; a meta dos demais setores **continua a da ficha** |
| Divergência no Estoque | **Avisa, não bloqueia** — travar a expedição por erro de digitação alheio é pior |

### Execução e status

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 108 | Quantidade produzida por setor/tamanho — tabela append-only + API | P1 | M | — | **DONE (código, revisado — APPROVE) 2026-07-20** — worktree `agent-a8127ac88c15f3cae`, branch `advisor/108-producao-apontamentos`, commit `17bc192`. Curador re-rodou os 8 done-criteria (php -l ×2, self-check `OK 108`, migration real via config temp→`producao_apontamentos`, greps), leu o diff inteiro (só os 2 arquivos in-scope, `web/op.php` intocado, rota pública sem `current_user`, `confirmar` íntegro) + TESTE FUNCIONAL das 4 funções PHP reais nos 2 cenários (cliente c/ excedente=2 no P; Emaús meta=corte). **Aguardando merge (decisão do operador).** |
| 109 | Tela do QR aponta quantidade por tamanho (Corte define a meta do Emaús) | P1 | L | 108 | **DONE (código, revisado — APPROVE) 2026-07-20** — worktree `agent-aa7e5a32909573d8f`, branch `advisor/109-qr-quantidade` (empilha no 108, parent `17bc192`), commit `d86afbb`. Curador re-rodou os done-criteria (php -l, node --check do JS inline `OK`, greps apontar/confirmar/qtd-wrap/esc = 1 cada), leu o diff inteiro (só `web/op.php`), confirmou os 5 pontos críticos: confirmar→apontar em ordem (falha do 2º não esconde o 1º), guard `dataset.bound`, `lerQtds` nunca NaN, `esc()` em todo dado novo, XSS pré-existente intocado (nem novas ocorrências). TESTE FUNCIONAL do `esc()` real: neutraliza payload `<img onerror>`. Operator-gated: teste live do QR em prod. **Aguardando merge.** |
| 110 | Estoque confere a quantidade ao bipar (divergência visível) | P1 | M | 108, 109 | **DONE (código, revisado — APPROVE) 2026-07-20** — worktree `agent-a43fb30f94bc0727d`, branch `advisor/110-estoque-confere` (empilha no 109, parent `d86afbb`), commit `446b170`. Curador re-rodou (php -l, node --check, self-check `OK 110`, greps), leu o diff (só `web/op.php`, aditivo), + TESTE FUNCIONAL do JS REAL de `calcDivergencia`: troca de tamanho (7/13 vs 10/10) acusa falta 3 E sobra 3 sem se cancelar. Escolha do executor de aninhar `#confere-wrap` dentro de `#qtd-wrap` = funcionalmente equivalente, aceito. GOTCHA do plano: a done-criteria `grep "function drawConfere"` dava 2 (casa `drawConferePrevia`) — CORRIGIDA no plano p/ `drawConfere(`. Operator-gated: teste live. **Aguardando merge.** |
| 111 | Aba "Processos" na Gestão — relatórios e gráficos de produção | P1 | L | 108 | **DONE (código, revisado — APPROVE) 2026-07-20** — worktree `agent-a1e5c0cd50482fe86`, branch `advisor/111-gestao-processos` (empilha no 110; partiu do main NOVO pós-merge do bot-mudo, base `d08b085`), commits `1e83b31`/`5d115cb`/`3b96ef8`. Curador re-rodou tudo (php -l ×3, node --check, self-check `OK 111`, greps incl. renderProcessos=4 e new Chart=0), leu os 4 diffs (aditivo; abas existentes intocadas; as 5 "remoções" no js = re-alinhamento do array). TESTES FUNCIONAIS: gate de permissão real (social/vendedor/ficha→403, admin/analitico/loja liberados) + query `por_tamanho` com JOIN (mesmo índice vira rótulo diferente por modelo: P vs 4) + IN com placeholders. GOTCHA do plano: done-criterion `renderProcessos` era 3, correto é 4 (2 chamadas nos handlers) — CORRIGIR no plano. **BUG PEGO NO TESTE LIVE (playwright, 20/07): `drawProcessos()` usava `box.innerHTML` sem declarar `box` (renderProcessos declara o seu local; drawProcessos é outra função) → `ReferenceError` em runtime, aba presa em "Carregando produção…". `node --check` não pega (referência, não sintaxe). CORRIGIDO: `const box = $('ges-body')` no topo, commit `e4ca3c6` na ponta `advisor/119` (ride-along no merge da pilha). Re-verificado live: 0 erros no console, charts renderizam.** Operator-gated (restante): navegador. **Aguardando merge.** |
| 116 | Página "Painel Geral" — dashboard de produção pelas fichas | P1 | L | 108, 111 | **DONE (código, revisado — APPROVE) 2026-07-20** — worktree `agent-a88985a2c157b4b88`, branch `advisor/116-painel-geral` (empilha no 118, base `5304fab`), commits `820da56`/`f6a0d68`/`174fcc1`. Curador re-rodou tudo (php -l ×3, node --check, self-check `OK 116`, greps incl. new Chart=0/nf.format=0/__rerender=1), leu os diffs (aditivo; roles.php +2 linhas; painel.php herdou Tailwind pinado do 118; `'resumo'=>$resumo` no json_out linha 231). TESTES FUNCIONAIS FORTES: gate duplo painel|processos (403 sem nenhum) + roteamento `default_page_for` por papel (admin/analitico/loja→painel; social/membro→organico; ficha→ficha; vendedor→gestao; social→403) + **META DO DIA rodando no ENDPOINT REAL** (corte 8/dia abate o feito, costura 20/dia, produzidas_hoje=60). Cortados (Atividades/Colaboradores) ausentes. Operator-gated: navegador. **Aguardando merge.** |
| 117 | Navegação em sidebar agrupada (Tráfego; Gestão desce do topo) | P1 | M | 116 | **DONE (código, revisado — APPROVE) 2026-07-20** — worktree `agent-a58d0f3a6112557cf`, branch `advisor/117-nav-agrupada` (empilha no 116, base `174fcc1`), 5 commits `507a0e8`..`68e652f`. Curador re-rodou tudo (php -l ×4, node --check ×3, self-check `OK 117` não-regressão de permissão, greps ges-menu/buildGesMenu/ges-btn/PAGE_META=0, topnav/buildTopNav/nav_script no admin=1). Escopo = 7 arquivos; ACCESS/GESTAO_SUB/PAGE_META = 0 remoções (permissão intocada). TESTE FORTE: **nav_script REAL por papel** (admin 6 págs+Gestão 5 abas; social Tráfego+Gestão só Tráfego×Vendas; membro só Orgânico; ficha só Ficha; vendedor Gestão 2 abas sem Tráfego) + CSRF do admin: `nav_script` na linha 171 ANTES de app-shared.js (172) e emite `window.__CSRF` (salvar usuário sobrevive). Menu duplicado do admin eliminado. Operator-gated: navegador. **Aguardando merge.** |
| 118 | Tema roxo-escuro minimalista + pin do Tailwind | P1 | M | — | **DONE (código, revisado — APPROVE) 2026-07-20** — worktree `agent-a12b5f8996444808b`, branch `advisor/118-tema-roxo-escuro` (empilha no 111, base `3b96ef8`), 4 commits `e9c1d9f`/`67cb34e`/`4bea09b`/`5c13abc`. Curador re-rodou tudo (node --check ×2, php -l em todos, pin 0/11, estrelas off, escala ink nova, color-scheme light intacto), leu os diffs: `html.light` BYTE-A-BYTE intocado, `brand.*` intocado, theme.css só `:root`+linha #stars, app-shared.js só a const C (mesmas chaves). Escopo = 14 arquivos exatos. GOTCHA (corrigido no plano): eram 11 arquivos TRACKED, não 12 — `web/ficha-preview.html` é gitignored e não está no worktree; a verificação adversarial contou o disco (12), o worktree conta 11 (`git grep`). 1º executor parou certo. **Validação de COR = operador no navegador.** **Aguardando merge.** |
| 119 | Filtro de período do Cupom (7/30/90/Tudo + personalizado) | P2 | S | — | **DONE (código, revisado — APPROVE) 2026-07-20** — worktree `agent-a16de7872dfa7b250`, branch `advisor/119-cupom-periodo` (empilha no 117, base `68e652f`), commits `7bf873b`/`30ddfc6`. Curador re-rodou (php -l, node --check, self-check `OK 119`, greps). Escopo = 2 arquivos; filtro `origem <> 'seed'` = 0 no diff (intocado). `${cupRange}` foi na `aria-label="Janela"` (cupons), não na "Período". TESTE FUNCIONAL da query REAL: intervalo custom com teto inclusivo (`substr(...,1,10)`) pega o pedido das 14:30 do último dia; janela Tudo (ate=null) preserva o backfill 2015. GOTCHAs do plano (corrigidos): done-criteria `origem<>seed`=1 e `custom,Personalizado`=1 estavam errados (no contexto empilhado são 2 — o 111/Processos já usa `custom`); comentário `070/115`→`070/119`. Executor rastreou cada divergência a expectativa minha errada, não a defeito. **Aguardando merge.** |

> **Nota de numeração**: os quatro planos de UI foram escritos primeiro como
> 112-115, mas **112-115 já estavam ocupados** por um lote do bot (allowlist
> `@lid`, guarda, rejeição, `.gitignore` — seção logo abaixo). Renumerados para
> **116-119** para manter a sequência monotônica. Os arquivos e todas as
> referências cruzadas já refletem os números novos.

**Ordem obrigatória do núcleo**: 108 → 109 → 110. O 111 só depende do 108.

**Ordem da camada visual/nav**: **118 primeiro** (a paleta, para tudo nascer
certo) → **116** (Painel Geral; estende o `api/producao.php` que o 111 cria) →
**117** (agrupa a nav; precisa que o item "Painel Geral" exista). O **119** é
independente de todos — pode sair a qualquer momento.

Grafo: `108 → {109 → 110, 111 → 116 → 117}`; `118` antes de `116`; `119` solto.

**Verificação já feita nesta sessão**: os 6 self-checks embutidos (108, 110,
111, 116, 117, 119) foram extraídos e rodados com `php -d zend.assertions=1` —
**todos imprimem `OK`**. Inclui o de não-regressão de permissão do 117 (prova que
nenhum papel ganha/perde página) e o da meta-do-dia do 116 (excedente não vira
meta negativa, sem divisão por zero). O 109 e o 118 não têm self-check numérico
(são UI/CSS) — seus gates são `php -l`/`node --check` + validação visual do operador.

## Lote 2026-07-20 — Bot mudo: por que a pergunta sobre promoção morreu (112-115)

Gerados pela skill `improve` (`deep`) contra o commit `6eab868`. Gatilho: o
operador perguntou "o que está em promoção?" no WhatsApp e o bot não respondeu.

**Causa raiz, provada no log** `whatsapp-bot/data/transcricao.jsonl`: a mensagem
nunca chegou ao LLM. Foi descartada pela allowlist porque chegou com identidade
`@lid` em vez de telefone. Três tentativas do mesmo LID, em três dias
(17/07 "oi", 18/07 "oq tá promoção?", 20/07 "o que está em promoção?"), todas com
`"ignorada":true` — que só é escrito em `src/index.js:232`, a checagem de allowlist.
No total, 5 das 9 mensagens de cliente descartadas eram identidades `@lid`.

**Segunda causa, no mesmo caminho**: mesmo que a mensagem tivesse passado, a
guarda de saída bloqueia qualquer resposta honesta sobre promoção. Verificado
executando `filtrarSaida` contra o código atual — "não tem promoção rolando
agora" → `oferta_inventada`. O bot só podia mentir ou ser barrado.

**Diagnóstico anterior corrigido**: a sessão de 18/07 concluiu que a causa eram
os erros "Bad MAC" do libsignal. Não era. O bot respondeu normalmente ao telefone
`5511913494981` 21 segundos antes da pergunta que morreu — a descriptografia
estava funcionando. Aqueles erros são ruído, não a causa desta queixa.

### Execução e status

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 112 | Allowlist aceita identidade `@lid` + rejeição visível no console | P0 | S | — | REVISADO ✓ (aguarda merge — branch `advisor/112-115-bot-mudo`) |
| 113 | Guarda para de bloquear a negação honesta de promoção | P0 | S | — | REVISADO ✓ (aguarda merge) |
| 114 | Rejeição não tratada deixa de matar o processo do bot | P1 | S | — | REVISADO ✓ (aguarda merge) |
| 115 | `.gitignore` cobre backups de `auth/` e `data/` do bot | P1 | S | — | REVISADO ✓ (aguarda merge) |
| 120 | Resolver `@lid` → telefone (identidade unificada, via `onWhatsApp`) | P0 | M | 112 | REVISADO ✓ (aguarda merge) commit `a304fe3` |

**Executados 2026-07-20** por executor em worktree, revisados pelo advisor
(diff lido linha a linha, critérios de aceite re-rodados: `npm test` 24 OK / 0 FAIL,
`ok 7/7`, `ok 11/11`, `.gitignore` 4/4). Branch `advisor/112-115-bot-mudo`, 4 commits
`de352cc..729e670` sobre `5ecec58`. **Não mergeado — aguarda decisão do operador.**
Depois do merge do 112: acrescentar a identidade `lid:...` na `BOT_ALLOWLIST` do `.env`
e reiniciar o bot (sem isso o código está certo mas o chat @lid segue mudo).

**Dependências**: nenhuma entre eles. Mas 112, 113 e 114 tocam
`whatsapp-bot/test/selfcheck.js`, e 112 e 114 tocam `whatsapp-bot/src/index.js` —
então **execute em sequência no mesmo branch**, não em worktrees paralelas, senão
os merges conflitam. Cada plano manda o executor recalcular o próximo número de
`grupo()` livre em vez de presumir, justamente por causa disso.

**Ação do operador depois do 112**: o código sozinho não faz o bot voltar a
responder naquele chat. É preciso acrescentar a identidade `lid:...` na
`BOT_ALLOWLIST` do `.env` e reiniciar. O plano 112 faz o bot imprimir no console
a string exata pra colar. **O plano 120 torna isso desnecessário** — resolve o LID
a partir do telefone automaticamente, então basta o telefone na allowlist.

**Plano 120 (adicionado 2026-07-20)**: resolve `@lid`→telefone de vez. Causa raiz
PROVADA ao vivo com probe read-only: `sock.onWhatsApp(telefone)` do Baileys 6.7.23
devolve o LID real. Os 3 telefones da allowlist resolveram pros LIDs — incluindo
`4574307954817`, o LID exato da pergunta "o que está em promoção?" que morreu. O bot
passa a descobrir o LID no boot e canonizar toda `@lid` conhecida pro telefone
(allowlist, histórico e handover deixam de dividir). Telefone é a identidade canônica
(integra com painel/clientes/cupons). Aplicado no mesmo branch, DEPOIS de 112-115.

### Achados considerados e NÃO planejados neste lote

Levantados e confirmados na auditoria, deixados fora por decisão de escopo do
operador (fecharam-se só #1, #2, #5 e #12). Não re-auditar — planejar quando quiser:

- **Preço errado por falta de `tabela_precos`**: bot cota R$198 numa peça de R$88.
  Risco CDC art. 30, é o próximo mais urgente.
- **Trava de crise permanente**: `crise.js:5` tem `morreu|luto|uti` soltos no regex,
  então "meu celular morreu" trava o cliente pra sempre; `soltarCrise` existe em
  `persistencia.js:98` e nenhum código chama — soltar exige editar o SQLite na mão.
- **Rate limiter conta mensagem rejeitada**: o teto de 30/h nunca destrava.
- **Cota diária global em UTC**: 200 chamadas/dia viram silêncio até 21h de Brasília.
- **`apagar|sair|parar|stop` = opt-out permanente**, sem resposta e sem volta.
- **`quebrarMensagem` corta na 3ª linha** (`humano.js:14`): resposta de 4 linhas
  perde o link do produto, e `index.js:165` salva o texto completo — o histórico
  afirma que o bot mandou um link que nunca saiu.
- **Timers capturam socket morto** depois de reconexão.
- **Sem credencial da Loja Integrada**, o bot fica educado e inútil, sem log.
- **Bot morre junto com o terminal** — não tem supervisor. É operacional, não código.

## Plano 121 — Preço promocional (CDC art. 30) — 2026-07-20

Root cause PROVADO ao vivo na API da LI: `loja_viva.js:50` tinha a precedência
invertida (`preco_cheio ?? preco_promocional`), então o bot cotava o preço "de"
(cheio) numa peça em promoção. Ex. real: camiseta brasil, cheio R$158 / promo R$98 —
o cliente paga 98, o bot dizia 158. 5 de 40 produtos amostrados estavam em promoção.
Semântica confirmada: `preco_promocional` é `null` sem promoção. Fix: promocional
primeiro + guard `> 0` (evita cotar R$0). Contra o `main` `3556133`.

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 121 | Bot cota o preço promocional, não o cheio (CDC art. 30) | P0 | S | — | DONE ✓ MERGEADO+PUSHADO (`e259308`), provado end-to-end (pecaViva→R$98) |
| 122 | Grupo 15 do selfcheck usa LID único, não o LID real do operador | P0 | S | — | DONE ✓ MERGEADO+PUSHADO, selfcheck verde no main com banco populado |
| 123 | Crise sem falsos positivos + descarte visível + release manual | P0 | M | — | DONE ✓ MERGEADO+PUSHADO (`3f1a1cb`), bot no ar; bateria 54/54 (0 FP, 0 perdidas) |

## Lote 3 — 2026-07-21 (planos 124-127), contra o `main` `eb0c69d`

Os 8 achados restantes da auditoria, **todos reproduzidos rodando o código** (workflow de
4 verificadores + reprodução própria do advisor). Nenhum foi aceito por relato.

| Plano | Título | Prioridade | Esforço | Depende de | Status |
|---|---|---|---|---|---|
| 124 | Guarda bloqueia domínio nu (phishing) e preço sem "R$" (CDC) | P0 | S | — | DONE (corrigido pelo 128) |
| 125 | Rate limiter não conta rejeitada + dia da cota no fuso de SP | P0 | S | — | DONE |
| 126 | Link não se perde no corte + timers usam o socket corrente | P1 | S | 125 | DONE |
| 127 | Opt-out confirma e tem volta + aviso se falta credencial da loja | P1 | S | 125,126 | DONE |
| 128 | Fecha os furos que os céticos acharam no 124 | P0 | S | 124 | DONE |
| 129 | Link do produto não é partido na quebra por sentença | P1 | S | 126 | DONE ✓ MERGEADO (`c3969a3`)+PUSHADO |

**129 — achado na própria revisão, não na auditoria**: `quebrarMensagem` tem DOIS caminhos.
O 126 consertou o multi-linha; o de **linha única > 320 chars** fatiava por sentença e o `.com`
do link conta como fim de frase → o link chegava partido (`https://www. coletivoemaus. com/x`),
não clicável. Fix: proteger as URLs com marcador `…` antes de fatiar e restaurar
depois. GOTCHA medido: placeholder NUMÉRICO corromperia os números do próprio texto
("restam 4 no p" viraria URL/`undefined`) — daí a área de uso privado do Unicode. 6/6.

**Lote MERGEADO (`48a9f01`) + PUSHADO + bot no ar em 2026-07-21.** `npm test` 31 OK / 0 FAIL
no main. Baterias revalidadas pelo advisor: domínio 53/53 (0 phishing, 0 falso positivo),
preço 11/11 (inclui o -10% do lop10), resposta vazia barrada, limites ✓.

### Por que existe o 128: os céticos quebraram o 124

Três céticos independentes atacaram o fix do 124 antes do merge e **conseguiram**:
- **TLD incompleto (ALTA)**: passavam `emaus-pagamentos.pro/checkout`, `.club`, `.website`,
  `.fun`, `.digital`, `-shop.ru`, `.pw`, `.win`, `.lol`, `.buzz`, `.space`, `.lat` e o
  encurtador `encurta.pro/emaus`. Também IP nu (`45.33.32.156/emaus`).
- **REGRESSÃO cara (MÉDIA)**: `"com o cupom sai por 88,20 reais"` era BLOQUEADO — 88,20 é
  98 menos os 10% do lop10, conta certa. O prompt MANDA oferecer o cupom (few-shot 17) e o
  bot era barrado na hora de fechar a venda (fallback + turno perdido).
- **Resposta vazia (BAIXA)**: `filtrarSaida('')` retornava ok → bot "digitava", mandava nada
  e gravava no histórico que respondeu.

**A lição do 128**: lista única de TLD não resolve. Quanto mais TLDs, mais colisão com
português (`com`, `me`, `top`, `site`, `br`, `app` são palavras). Solução medida: TLD
**forte** (não é palavra pt) bloqueia sozinho; TLD **fraco** só com sinal de link (path,
`www.`, hífen, ou 3+ rótulos — typo pt tem 2, domínio real tem 3).

**Execução SEQUENCIAL no mesmo branch `advisor/124-127-bot-lote3`** — 125/126/127 tocam
`index.js` e todos tocam `selfcheck.js`; em paralelo conflitariam (lição do lote 112-115).

**Dois perigos que o advisor mediu e que os planos travam:**
1. O fix "óbvio" do domínio nu (regex genérico) cria **5 falsos positivos** em texto real
   do bot ("opa.tudo bem?", "vale.muito a pena") → bloquearia resposta boa e perderia o
   turno (bug 087 de novo). Os planos usam **lista de TLD**: 0 phishing passa, 0 falso positivo.
2. `src/index.js` **executa `start()` ao ser importado** → importá-lo num teste subiria uma
   2ª instância e **corromperia as credenciais do WhatsApp**. Por isso o 125 extrai os
   limites para `src/limites.js` (testável) e todos os planos proíbem importar `index.js`.

### Achados considerados e NÃO planejados

- **Bot sem supervisor** — caiu de novo em 21/07 junto com a sessão anterior, horas fora do
  ar sem ninguém saber. É operacional (launchd/pm2), não código. **Provavelmente o item de
  maior valor da lista** — aguarda decisão do operador.
- **Cota diária global sem aviso ativo** ao operador: o 125 conserta o fuso, mas quando
  estoura o cliente segue recebendo silêncio. Avisar exige decidir o canal.
- **`msgsPorTelefone` nunca podado** por telefone — irrelevante no volume atual.
- **`registrarEnvioDoBot` antes do await** em `enviar.js` — notado pelo verificador, sem
  impacto observado; não planejado.

**123 (crise)**: `crise.js:5` disparava em frases banais (`morreu`, `luto`, `terminal`,
`abuso`, `me bate` soltos) — 8 falsos positivos reproduzidos, travando cliente pagante
pra sempre; `soltarCrise` órfão (sem release); `index.js:291` descartava msg de travado
sem logar. Fix: regex refinado (VALIDADO pelo advisor: 0 FP / 0 perdidas em bateria de 54
frases), log `msg_em_crise`, e `soltar-crise.js` (release manual — operador decidiu: trava
nunca solta sozinha). Contra `main` `e259308`.

**122 apareceu ao mergear o 121**: o grupo 15 do selfcheck hardcodava o LID real do
operador (`4574307954817`) pra testar o fallback `lid:<id>`. Desde o 120 o bot resolve
esse LID pro telefone no boot (grava em `lid_telefone`, mesmo SQLite do selfcheck), então
`identidadeLid` devolve o telefone e o grupo 15 falha no main (banco populado). Código de
produção CERTO; teste frágil. Fix: grupo 15 usa LID único por `RUN`. **Não pushar o 121
até o 122 deixar o selfcheck verde.**

### Verificação (não há suíte neste repo)

Nenhum PHPUnit, PHPStan, eslint ou typecheck existe. Os gates de todos os quatro
planos são `php -l` + `node --check` + um self-check com `assert` por plano
(`plans/scratch/selfcheck-1NN.php`), no estilo dos self-checks Python do
`collector/`. Três planos são **operator-gated** no teste ao vivo: `OP_TOKEN_SECRET`
e `OP_BASE_URL` **não existem** em `.painel-config.php` nem em
`.painel-config.prod.php` (vivem só no servidor, setados via SSH em 17/07), então
o executor **não consegue** exercitar o QR de ponta a ponta localmente. Todos os
planos instruem explicitamente a **não** inventar segredo nem desabilitar a
validação de token para contornar isso.

### Achados de segurança levantados no recon (fora do escopo destes planos)

- **`web/.htpasswd` versionado no git** com hashes de senha HTTP Basic
  (confirmado por `git ls-files`). O arquivo não é mais usado — o `.htaccess`
  migrou para sessão PHP — mas as credenciais estão no histórico. **Recomendação:
  remover do índice e rotacionar.** Merece plano próprio.
- **XSS pré-existente em `web/op.php:119-120`**: `d.op.cliente` e `d.op.nome` são
  injetados via `innerHTML` sem escape. O Plano 109 adiciona um helper `esc()` e o
  usa em todo código novo, mas **deixa as duas linhas antigas intactas de
  propósito** (não misturar correção de segurança com feature). Merece plano próprio.
- **`fichas.processo` é read-modify-write sem transação** (`web/api/op.php:63-77`) —
  dois setores confirmando ao mesmo tempo podem perder um registro. O desenho
  append-only do Plano 108 evita o problema para quantidade, mas o `processo`
  continua exposto.
- **Tailwind via CDN sem versão pinada** em 10 páginas — um bump upstream muda o
  visual sem commit local. Relevante antes de qualquer redesign.

### Camada de UI — ESCRITA (planos 116-119, renumerados de 112-115)

Os quatro foram escritos na mesma sessão e verificados adversarialmente. Notas
técnicas que sobrevivem:

- **116 — Painel Geral** (estilo da imagem 2: cards do dia, produção por setor,
  evolução, meta do dia, mapa Kanban da fábrica; **sem** Atividades Recentes e
  **sem** Top Colaboradores). "Top Colaboradores" é impossível hoje de qualquer
  forma — o encarregado é derivado 1:1 do setor (`OP_ENCARREGADOS`,
  `web/api/op.php:12-18`), então um ranking de pessoas seria idêntico ao de
  setores. Meta do dia = derivada das fichas em aberto e do prazo (rateio do que
  falta pelos dias corridos até a entrega), decisão do operador.
- **117 — Navegação em sidebar agrupada** (Painel Geral · Tráfego › Orgânico +
  Anúncios · Gestão › subitens · Ficha Técnica · Administrador). Consolida a
  duplicação do menu do `admin.php` (que montava nav em PHP). Muda o contrato de
  `window.__NAV` (tuplas → árvore). **Não** muda permissão — só apresentação.
- **118 — Paleta roxo-escuro minimalista** + pin do Tailwind (`3.4.17`) em 12
  lugares. A cor já é centralizada em 3 pontos (`theme.css`,
  `tailwind-config.js`, `app-shared.js`); o modo `html.light` fica intocado.
- **119 — Filtro de período do Cupom** (7/30/90/Tudo + personalizado); hoje só
  30/90/Tudo em `web/app-gestao.js:458`.

### Considerado e rejeitado (não re-auditar)

- **Extrair um `inc/shell.php` compartilhado** (o `<head>` + sidebar + drawer estão
  duplicados literalmente em 8 arquivos): rejeitado como pré-requisito do
  redesign. Cor e links de nav **já são centralizados** (`theme.css` +
  `roles.php`/`buildTopNav`), então nem o Plano 114 nem o 113 precisam dele —
  fazê-lo agora só arriscaria quebrar 8 páginas de uma vez. Fica como dívida.
- **Meta do dia como capacidade fixa por setor** (sugestão do GPT): rejeitada pelo
  operador em favor da meta derivada das fichas em aberto e do prazo.
- **Bloquear o fechamento da OP quando o Estoque acusa divergência**: rejeitado —
  paralisaria a expedição por erro de digitação de outro setor.

## Lote 2026-07-17c (improve deep — QR/OP na Ficha de Produção) → planos 103-106

Gerados contra o commit `42eff47`. Fonte: pedido do operador (17/07) + print da aba
Produção + conversa da Milena com o GPT (o link estava atrás de login; o pedido em
texto foi suficiente). Recon focado (3 agentes read-only: formulário/A4/CNPJ,
aba Produção/backend, infra/auth/deploy/subdomínio) + leitura própria de todos os
arquivos citados. **Nenhum código foi tocado** — só planos. Variante `plan <description>`
(o operador já sabia o que queria).

### Pedido → plano
| Pedido do operador | Plano |
|---|---|
| Apagar "Entrega" dos processos; quando o Estoque confirma, a OP já entra em Concluídas | **103** |
| QR pequeno da OP **acima do CNPJ** em cada ficha; gera ao **salvar** ou **exportar PDF**; QR também visível na aba Produção; começa a valer nas próximas fichas | **104** |
| QR abre uma página pública (o operador pediu **subdomínio**) com o design do painel: escolher **setor** (obrigatório) + **encarregado** (obrigatório) + **observação**; Confirmar só habilita com tudo preenchido, avisa o campo que falta; ao confirmar, preenche data+nome e muda a etapa; parte manual continua funcionando | **105** |
| Salvar automaticamente como rascunho; aviso ao sair sem salvar com opção salvar/sair | **106** |

### Descobertas do recon que moldaram os planos
- **O CNPJ não é elemento do DOM** — está gravado na arte da placa v3 (`ficha_walk_2026v3_plate.png`, canvas 2480×3508), canto inferior-direito (~`t3054`). "Acima do CNPJ" = **coordenada calibrável** na faixa branca (proposta `QR_BOX {l:1970,t:2730,w:280,h:280}`), no padrão do `PRIO_BADGE` que o operador já afinou por pixel-scan.
- **Export PDF = `window.print()` puro** (sem jsPDF/html2canvas) → a lib de QR tem que ser **síncrona** (`qrcode-generator`, pinada) e o QR já estar no `#print-root` antes do print.
- **As etapas vivem em 2 arrays espelhados** (`app-ficha.js:9-16` e `api/ficha.php:13`); `status='concluida'` é derivado (`doneCount===count`). Tirar `entrega` faz o Estoque fechar a OP sozinho — sem tocar na derivação.
- **Token sem migração:** HMAC do `id` (`hash_hmac`+segredo do `CFG`, padrão do `webhook_loja_pedido.php`); o servidor calcula e devolve a URL pronta pro cliente montar o QR. Zero coluna nova.

### Decisões (assumidas do código / a confirmar pelo operador)
1. **Subdomínio `op.painelemaus.site` = desenho principal** (pedido + segurança). O cookie de sessão do painel é **host-only** (`inc/auth.php:38`, `domain=''`) → não vai pro subdomínio: a página pública fica isolada da sessão autenticada. Recomendação de menor atrito: subdomínio apontando pro **mesmo docroot** (`op.php` responde nos dois hosts, nenhum QR morre se a base mudar). Docroot próprio (isolamento total de arquivos) fica como opção mais dura. **A criação do subdomínio é passo de cPanel** (operador, ou o Claude dirige pelo navegador com o operador logado) — a skill `improve` só escreve planos, não mexe em infra.
2. **URL base configurável** (`OP_BASE_URL` no `painel-config.php`) — QR impresso é difícil de reverter; a base fica num lugar só.
3. **"Estoque confirma → concluída"** mantém a regra atual "todas as 5 done → concluída" (Estoque é a última). Alternativa "Estoque força concluída mesmo com etapa pulada" fica como troca de 1 linha, **só com decisão explícita** (a atual evita marcar pronta escondendo furo).
4. **Encarregados hardcoded no servidor** (autoritativo): corte=Marcílio, estamparia=Kelvin, costura=Edileuza, arremate=Alessandra, estoque=Milena. A página só exibe o que o servidor manda; o nome é validado contra o setor.

### Ordem recomendada
**103 → 104 → 105**, com **106** logo depois do 104. **Não paralelizar** 103/104/106
(todos tocam `app-ficha.js`); 105 são arquivos novos (`op.php`/`api/op.php`), pode ir
depois que 103+104 estiverem no lugar. Deploy dos arquivos novos via
`deploy/deploy-manual.sh` (tem `--transfer-all`).

### Passos do operador (fora do código)
- Setar `OP_TOKEN_SECRET` (`openssl rand -hex 32`) e `OP_BASE_URL` no `painel-config.php` (dev + prod).
- Criar o subdomínio `op` no cPanel (docroot = `public_html`) + AutoSSL.
- Calibrar o `QR_BOX` visualmente (deve ficar acima do "cnpj:", sem sobrepor nada).

---

## Lote 2026-07-17 (improve deep — contexto do bot + auditoria de integração bot↔painel)

Pedido do operador: (1) resolver o bug de contexto marcado em 16/07 → **plano 088** (executado);
(2) verificar se o bot está completamente conectado ao painel (clientes/produtos/variações do
próprio painel, sem duplicar) → auditoria com 2 agentes (inventário do painel + mapa de dados do
bot). Veredito de conformidade: **produtos/variações OK** (loja.json + LI ao vivo, credencial do
collector reusada); **clientes NÃO conectado** (→ plano 090); **restos do design antigo** (→ plano
089, executado). Achados vetados fora do escopo de plano imediato:
- **[SEC-01]** `web/data/loja.json` e `collector/data/loja_cache.json` estão TRACKED no git com
  PII de clientes (nomes, emails, CEP) — repo GitHub **privado** (`loponte/coletivo-emaus-dashboard`),
  o que reduz mas não elimina o problema (histórico permanente). Fix envolve `git rm --cached` +
  gitignore + possível purge de histórico — decisão do operador.
- **[FRESH-01]** Coleta automática LOCAL parada: launchd `com.emaus.dashboard.daily` carregado mas
  `runs = 0` (nunca rodou desde o boot); `loja.json`/`clientes.sqlite` parados desde 14/07 (o
  refresh de 14/07 foi manual). O bot fica com índice de nomes velho (estoque/preço seguem frescos
  via `pecaViva`). Somado ao Actions quebrado (billing), NENHUMA coleta roda sozinha hoje.
- **[FRESH-02]** O plist de sync 10min (`com.emaus.clientes.sync`) existe no repo mas não está
  instalado em `~/Library/LaunchAgents/`.
- **[DEBT-01]** ~200 MB de cópias stale (`clientes.pre-backfill-2026-07-10.sqlite` + 4 sqlite em
  `.claude/worktrees/*`) — limpeza manual barata.
- **[DEBT-02]** Cliente da API LI implementado em 3 linguagens (Python collector / PHP webhook /
  JS bot) — tradeoff aceito do split de linguagens; não vale unificar, vale documentar o contrato.

## Lote 2026-07-17b (improve deep — varredura COMPLETA painel+bot) → planos 091-100

Gerados contra o commit `254a080`. Auditoria com 4 agentes read-only (bot,
painel PHP/JS, collector Python, testes/DX/docs; ~479k tokens lidos) + vetagem
achado a achado pelo curador na fonte (incl. 1 prova em runtime: a guarda
bloqueia a fala de identidade — plano 092). 18 achados confirmados → 10 planos.

**Decisões do operador registradas (17/07):**
- **Fonte da verdade dos dados = disco/servidor via lftp, NUNCA o git** ("vamos
  esquecer o que está no git"). O SEC-01 antigo (PII no histórico do git) fica
  ENCERRADO por decisão — não re-auditar.
- Tempo real: prioridade é o que o WEBHOOK cobre sozinho (pedidos/clientes já
  são ao vivo no servidor); snapshots (loja/orgânico/ads/ga4/cupons-catálogo)
  seguem 1×/dia e ganham IDADE VISÍVEL (plano 096) em vez de mais automação.

**Considerados e rejeitados (não re-auditar):**
- **PERF-01** (run_ads refetcha criativos/status 5×/coleta): real, mas o custo é
  latência de um batch 1×/dia — não vale o refactor agora.
- **DEBT-01** (loja.php aposentada + studio.php ocultos porém deployados):
  apagar depende de decisão do operador (bookmarks/hábito); documentado no 099.
- **SEC-02 parcial**: o caminho 502 (falha de envio de e-mail) também revela
  existência de conta — aceito (UX de falha real vale mais; allowlist é pequena).

**Pendências OPERACIONAIS (não são código; o operador precisa fazer):**
- Religar o launchd diário (`com.emaus.dashboard.daily`, runs=0 desde 17/06) e
  instalar o sync 10min (`automation/com.emaus.clientes.sync.plist` →
  `~/Library/LaunchAgents/`) — sem isso loja.json/orgânico/ads envelhecem (o 096
  torna isso VISÍVEL, não o conserta). Possível clique de Full Disk Access.
- Pushar os commits locais 085-089 (`origin/main` está 5 commits atrás).
- Corrigir na LI os 6 cupons com quantidade=1 (nota do Plano 070, ainda aberta).

**Ordem recomendada:** trilho bot **091 → 092 → 093** (mesmo worktree, empilhados)
e **097** depois; trilho painel **094 → 095 → 096** (096 por último — divide
arquivos com os dois); **098** e **100** independentes a qualquer momento;
**099** (docs) por último, documentando o estado final.

> **🚨 Achado operacional do Plano 070 (2026-07-13) — não é código, é ação na Loja Integrada:**
> `IGOR10`, `PAULIN10`, `ZAMPARO10`, `KELVIN10` e `JESUS10` (criados em 11/07) foram cadastrados
> com **`quantidade = 1`** — cada um trava no primeiro seguidor que comprar. `RAPHA10` (06/07) tem
> 100; o padrão da casa é 100–200 (`ESTHER10` = 200, `BLACK10` = 200). Corrigir na LI **antes de
> divulgar a campanha**. O alerta na tela (Passo 4a do plano) existe para isso não se repetir.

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

## Plano NOVO 2026-07-14 — Bot de WhatsApp / SDR (071)

Pedido do operador: "criar e pensar em um projeto" pro bot de WhatsApp/SDR
humanizado descrito na visão do produto (`Planejamento — Painel, Vendas &
Automação`, seção 11). Escrito via `improve plan <description> deep` — sem
auditoria, só recon + especificação (o pedido já vinha com requisitos claros:
roda localmente primeiro, redireciona qualquer assunto pra venda com
engenharia social, venda sempre fecha no site).

Única decisão de arquitetura que não dava pra resolver lendo o repo — como o
bot se conecta ao WhatsApp — foi perguntada ao operador antes de escrever o
plano: **não-oficial via QR code** (tipo Baileys), não a API oficial da Meta.
Ver `plans/071-bot-whatsapp-sdr-humanizado-prototipo.md` para a justificativa
completa e os trade-offs da opção descartada.

**Escopo do 071 é deliberadamente menor que a visão inteira**: só o núcleo
reativo (conversa humanizada + redirecionamento pro site), testável num
número de teste, sem tocar dado real de cliente. O resgate proativo de
inativos — a parte mais valiosa da visão original ("bot vai pegar esses
caras", reunião 30/06) — fica de fora até os planos `029`/`030`/`033`
("Vendas + Clientes redondos") estarem prontos e até existir uma decisão
explícita de LGPD sobre contato frio via WhatsApp. Não escrevi planos
separados para essas fases futuras (o operador não pediu ainda) — só deixei
mapeadas nas "Maintenance notes" do 071 pra não se perderem.
| — | API paga da Anthropic desligada por default no collector | P2 | S | — | **DONE (não-mergeado)** 2026-07-27, pedido do operador ("as atualizações de i.a não é por api ... vamos usar sempre aqui"). `IA_VIA_API` no `llm.py`, off por default; o texto vem da skill `painel-atualiza` (`--emit-ai`/`--apply-ai`). Antes, todo run tentava a API, tomava "credit balance too low" e caía no fallback. Ancorado em `test_provider.py` + mutação. |

---

## 🗺️ GUIA DE MERGE — os 15 planos, 2026-08-06

**Todos os 15 foram executados e aprovados. Nenhum foi mesclado — é decisão do
operador.** Cada plano rodou num worktree isolado, por um executor separado, e foi
revisado re-rodando os critérios e construindo mutações próprias em cópias
descartáveis (nunca confiando no relatório do executor).

### As cadeias (mesclar a ponta traz tudo)

| Cadeia | Ordem | Mesclar |
|---|---|---|
| Briefing / clientes | 184 → 185 → 186 → 187 → 188 → 189* | `advisor/189-correlacao-de-produtos` traz 184-186; `advisor/188-meta-no-servidor` traz 184-188 |
| Coleta | 191 → 193 · 191 → 198 | `advisor/193-janelas-honestas` e `advisor/198-remover-shopify-parado` (ambas contêm 191) |
| Segurança | 195 → 196 | `advisor/196-guarda-de-credencial` traz as duas |
| Independentes | — | `advisor/190-recorte-pii-no-snapshot`, `advisor/192-commit-history-sempre`, `advisor/194-webhook-guarda-de-ordem` |

\* o 189 partiu de 186, **não** de 188 — as duas pontas (188 e 189) precisam ser
mescladas separadamente. Elas não conflitam: 188 mexe em `app-metas.js`/`metas.php`,
189 em `app-gestao.js`/`correlacao.php`.

### ⚠️ O conflito: `.github/workflows/testes.yml`

**Todos** tocam esse arquivo, em duas regiões:

**1. O gate dos testes Python** (`-ne N`, por volta da linha 58) — duas branches mexem:
- **191** sobe 19 → 20 (criou `test_snapshot_degradado.py`)
- **198** desce 20 → 18 (removeu `test_shopify.py` e `test_colecoes.py`)

**O valor final correto é `18`**, e o nome do step e a mensagem de erro têm de dizer
o mesmo número. Confira depois de mesclar tudo:
```
ls collector/test_*.py | wc -l          # tem de bater com o -ne do workflow
```

**2. O step "Testes shell"** — sete planos acrescentam uma linha cada, logo após
`bash deploy/test-merge-clientes.sh`. **Todas devem ficar.** Estado final correto:

```yaml
          bash deploy/test-loja-vendas.sh
          bash deploy/test-merge-clientes.sh
          bash deploy/test-data-recorte.sh        # 190
          bash deploy/test-workflow-history.sh    # 192
          bash deploy/test-clientes-atacado.sh    # 184
          bash deploy/test-clientes-publico.sh    # 185
          bash deploy/test-clientes-locais.sh     # 186
          bash deploy/test-metas-config.sh        # 188
          bash deploy/test-correlacao.sh          # 189
```

E um step de **testes PHP de borda**, que 194 e 197 criam (o 194 inclui três testes
que existiam e **nunca rodavam no CI**):

```yaml
          php deploy/test-webhook-tx.php
          php deploy/test-webhook-produto.php
          php deploy/test-item-preco.php
          php deploy/test-webhook-ordem.php       # 194
          php deploy/test-ficha-delete.php        # 197
```

**3. `.gitignore`** — 195, 196 e 198 acrescentam blocos distintos. Todos ficam.

### ⚠️ O Actions ficou fora do ar em 2026-08-06 — era INCIDENTE DO GITHUB

Ao mesclar o lote, os workflows dispararam e ficaram em `queued` por mais de uma
hora; o `deploy.yml` nem criou run. **Meu primeiro diagnóstico foi errado**: supus
billing, por analogia com o episódio de 10/07–04/08 registrado em
`actions-quebrado-billing`. O operador mostrou o painel de consumo — **90 de 3.000
minutos usados, storage zerado, sem cobrança pendente** — o que derrubou a hipótese.

A causa real, confirmada em `githubstatus.com`: **`Actions: major_outage`**. Não era
a conta, era o GitHub. O run do merge acabou saindo da fila e terminou como
`cancelled`, com **zero steps executados** — assinatura de infraestrutura, não de
teste reprovado. **Nada do lote foi reprovado pelo CI.**

**Lição** (vale para a próxima vez que o Actions parar): a nota
`actions-quebrado-billing` diz que "uso $0 não prova que está ok, a única prova é
disparar" — verdade, mas incompleta. Disparar prova que *não funciona*; **não diz
por quê**. Antes de acusar billing, cheque `githubstatus.com/api/v2/components.json`
— é uma requisição, sem autenticação, e distingue "o GitHub caiu" de "a sua conta
foi bloqueada". Os dois sintomas são idênticos vistos de dentro.

**Consequência prática enquanto durar o outage**: o `deploy.yml` não publica sozinho
e a `coleta-diaria.yml` das 06:13 pode não rodar. O lote **já está no ar** — publiquei
por `./deploy/deploy-manual.sh`, verificado em produção: `login.php` 200, páginas
protegidas 302, `.htpasswd` 403, e `api/correlacao.php` / `api/metas_config.php`
respondendo **401** (existem e exigem login).

Se a coleta de amanhã não rodar, o contorno é manual:
`cd collector && uv run collect.py --no-ai` e depois `./deploy/deploy-data.sh` —
atenção ao aviso do README de não rodar no mesmo dia em que o CI rodou, para não
duplicar escrita em `data/history/`.

### 🚨 O `.htpasswd` VOLTA sozinho se o 195 não for mesclado primeiro

Apagá-lo do servidor (feito em 2026-08-06) **não é definitivo**, e a razão é
mecânica:

- `web/.htpasswd` **ainda está versionado na `main`** — o plano 195, que o remove,
  está em branch e não foi mesclado;
- `.github/workflows/deploy.yml` dispara em **todo push na `main` que toca
  `web/**`**, e espelha `web/` para `public_html/`.

Ou seja: **o primeiro merge deste lote que toque `web/` recria o arquivo em
produção.** E nove dos quinze planos tocam `web/` (184, 185, 186, 187, 188, 189,
190, 194, 197).

**Mescle `advisor/195-remover-htpasswd` — ou a ponta `advisor/196-guarda-de-credencial`,
que o contém — ANTES ou JUNTO com qualquer outro.** Depois disso, o próprio plano
196 impede que o arquivo volte ao índice por `git add -f`.

### Ações humanas pendentes (nenhum executor pode fazer)

| O quê | Plano |
|---|---|
| ~~Apagar `public_html/.htpasswd` por SFTP~~ — ✅ **FEITO em 2026-08-06**, autorizado pelo operador. Confirmado: era 212 bytes, agora "No such file"; `.htaccess` intacto; painel no ar (login 200, páginas 302, `.htpasswd` 403). **Mas veja o aviso abaixo — é reversível por deploy.** | 195 |
| ~~Rotacionar as senhas dos 3 logins~~ — ✅ **ENCERRADO em 2026-08-06, sem ação necessária.** O operador confirmou: as senhas (`loponte`, `tomdoemaus`, `jacobjun2`) **não foram reusadas em lugar nenhum** e o Basic Auth já não é usado — o acesso é OTP por e-mail. Some-se a isso o que foi verificado: repositório **privado**, **um único colaborador**, hash **bcrypt**, e zero diretivas `AuthType`/`AuthUserFile` ativas. Não houve exposição a terceiros; não há o que rotacionar. | 195 |
| Medir os apontamentos órfãos **em produção** (o banco local está vazio) e decidir se limpa | 197 |
| ~~Conferir as telas no navegador~~ — ✅ **FEITO em 2026-08-06**, contra o config e os bancos REAIS (apontados por `PAINEL_CONFIG`, sem copiar o arquivo). `metas.php`, `gestao.php` (clientes/produtos/tráfego) e `painel.php` → **HTTP 200, zero erro fatal**. E os endpoints devolveram exatamente os números previstos: `publico=atacado` → **464**; `locais=1` → SP com **16.403** clientes; `correlacao` → 1ª sugestão FEMININA ZION com **lift 11**; `data.php?f=loja` → **nenhum bloco de PII**, `produtos_index` presente. | 186, 187, 188, 189 |
| Daqui a um mês: rodar a contagem de dias faltantes de `followers.jsonl` e ver se parou de crescer | 192 |

### O que a execução ensinou — 6 defeitos dos PLANOS, achados pelos executores

Todos corrigidos nos arquivos de plano:

1. **184** — a mutação especificada não reintroduzia o bug (mexia no limiar, não no
   `GROUP BY` do CTE). Dava falsa confiança no teste.
2. **184** — o export CSV lia os campos antigos; sairia com "Tipo" sempre PF e
   "Atacado" sempre "Não", **errado em silêncio**.
3. **185** — `const comFiltro = ... || CLI_ATACADO || ...` em `fetchTop20()` não
   estava listado. `node --check` passa e a tela quebra com `ReferenceError`.
4. **186** — duplo-escape no chip: `esc()` dentro de `gesTag()`, que já escapa.
   "Santa Bárbara D'Oeste" (88 pedidos) viraria `D&#39;Oeste` na tela.
5. **189** — o produto `D` da fixture recebia **dois papéis incompatíveis**; a prova
   por mutação do piso de base daria falso positivo. Precisou de um produto `F`.
6. **196** — o padrão `.env` acusava `collector/.env.example` (template com
   placeholders), e a dependência do 195 não estava declarada.

E o padrão que apareceu **quatro vezes**: critério `grep ... → 0` que casa os
próprios comentários que o plano manda colar. Três executores resistiram a apagar a
explicação para o número fechar — um deles citando a regra do operador. Os critérios
agora dizem explicitamente que comentário citando o valor antigo **deve ficar**.

## Lote 2026-08-28 — planos 245-248 (pedido do operador, 28/08)

| # | Plano | Toca | Substitui |
|---|-------|------|-----------|
| 245 | "Processos" entra em Relatórios como "Metas dos setores"; "Gestão" vira "Gestão/Vendas" | `roles.php`, `gestao.php`, `painel.php` | — |
| 246 | "Já chamados" é UMA lista só nas 3 telas (+ coluna "Onde") | `app-gestao.js`, `contatos.php` (comentário), `test-contatos-remover.sh` | reverte a decisão de isolamento por tela do 236 |
| 247 | Clientes & Vendas só com quem já comprou; donos (Antonio/Cibele) fora de Clientes/Leads/Sugestões | `clientes_db.php`, `clientes.php`, `app-gestao.js`, teste novo + `testes.yml` | — |
| 248 | Financeiro: contas a pagar/receber do Bling, só leitura — escopo confirmado por smoke test em 28/08 | `bling_client.php`, `inc/financeiro.php` (novo), `api/financeiro.php` (novo), `db.php`, `roles.php`, `app-gestao.js`, 2 testes + `testes.yml` | **242** (PR #78) |

Independentes entre si; 245 e 248 tocam `roles.php` em blocos diferentes, 246/247/248
tocam `app-gestao.js` em blocos diferentes — revisar a COMBINAÇÃO antes do merge, não
cada um sozinho. Decisão pendente do operador: os pedidos dos donos (R$ 101 mil do
Antonio) continuam contando em receita/Metas — o 247 só os tira das listas de pessoas.
| 249 | Donos ficam na lista geral e saem só das Vendas OFF (reverte metade do 247, pedido do operador depois do merge) | `clientes_db.php`, `clientes.php`, `loja_vendas.php`, 2 testes | parte do 247 |

## Lote 2026-08-28 (noite) — plano 250 (pedido do operador)

| # | Plano | Toca | Substitui |
|---|-------|------|-----------|
| 250 | Página **Cadastro** (1º item do menu): cliente + venda da loja física, espelho do Bling só com nome + WhatsApp obrigatórios; contato e pedido vão pro Bling (`POST /contatos`, `POST /pedidos/vendas` — a 1ª escrita no Bling do repo), cadastro sem compra vira Lead com telefone | `roles.php`, `cadastro.php` (novo), `app-cadastro.js` + `cadastro-venda.js` (novos), `api/cadastro.php` + `inc/cadastro.php` (novos), `bling_client.php` (`bling_post`), `clientes_db.php`, `db.php`, `theme.css`, `config.sample.php`, 2 testes + `testes.yml` | **241** (nunca executado) |
| 251 | **Financeiro espelho do Bling**: contas a pagar/receber no `app.sqlite` (sync em segundo plano com orçamento + lock; sem webhook de contas no Bling), pesquisa por nome/histórico/nº doc, filtros, Taxa/Líquido pela forma de pagamento, card Informações, **Incluir conta** a pagar (POST + baixa) — tela deixa de esperar o Bling (< 300 ms) | `inc/financeiro.php`, `api/financeiro.php`, `app-financeiro.js` (novo; o bloco FIN sai do `app-gestao.js`), `gestao.php`, `db.php`, `bling_client.php` (`bling_cache_lembrar`, `bling_conta_baixar`), `inc/cadastro.php`, 3 testes + `testes.yml` | evolui o **248** |
| 252 | **Gestão e Vendas viram duas páginas**: Gestão = Clientes & Vendas, Tráfego × Vendas, Produtos, Financeiro; Vendas (nova, `vendas.php`) = Clientes & Vendas, Sugestões, Leads, Tráfego × Vendas, Produtos — mesma aba/API nas duas ("espelho que atualiza os dois" por construção); `vendedor` sai de Gestão; `PAGINA_TABS` no servidor é a fonte única | `roles.php`, `guard.php`, `vendas.php` (novo), `gestao.php`, `app-gestao.js`, `app-shared.js`, `api/clientes.php`, `api/correlacao.php`, `api/contatos.php`, 1 teste + `testes.yml` | reorganiza o 245 |

## Lote 2026-08-31 (tarde) — planos 253-254 (pedido do operador, com prints)

| # | Plano | Toca | Substitui |
|---|-------|------|-----------|
| 253 | **Clientes & Vendas**: donos (Antonio, Cibele e **Maria Auxiliadora**) fora da aba inteira; chip Vendas OFF vira **site ↔ loja física exclusivos** (sem "todos"); **Atacado é do cliente** — a CTE `pecas` deixa de filtrar por vendedor (era por isso que "Consumidor Final" sumia com Larissa); `locais` e `pedidos_de` honram o canal | `clientes_db.php`, `api/clientes.php`, `app-gestao.js`, `test-clientes-compradores.sh`, 1 teste novo + `testes.yml` | reverte o 249 na lista |
| 254 | **Financeiro**: fornecedor e histórico preenchidos (nomes em **lote** via `idsContatos[]` antes dos detalhes; detalhe também para receber); **429** tratado (throttle entre processos por arquivo + 1 retry no GET); **sync automático** a cada 15 min pelo Actions com `X-Sync-Token` (o Bling não tem webhook de contas) | `bling_client.php`, `financeiro_sync.php`, `api/financeiro.php`, `config.sample.php`, `app-financeiro.js`, `financeiro-sync.yml` (novo), 2 testes + 1 novo + `testes.yml` | evolui o 251 |

## Lote 2026-08-31 (noite) — plano 255 (pedido do operador, com prints)

| # | Plano | Toca | Substitui |
|---|-------|------|-----------|
| 256 | **Financeiro cutucado por webhook**: os webhooks de pedido (Bling assinado + LI Bearer) viram o gatilho do sync do espelho — `financeiro_cutucar_sync()` no shutdown, com guarda de idade (15 min) + cooldown (5 min) + lock; POST fire-and-forget a si mesmo com `X-Sync-Token` e `ignore_user_abort` no destino. O cron do Actions (atrasado/irregular por natureza do GitHub) vira só reserva | `financeiro_sync.php`, `webhook_bling.php`, `webhook_loja_pedido.php`, `api/financeiro.php`, `config.sample.php`, 1 teste novo + `testes.yml` | evolui o 254 |
| 255 | **Papéis simplificados + multi-papel + página Clientes & Vendas**: papéis viram admin / **gestor** (tudo menos usuários) / vendedor / **mídia** (só Tráfego), + ficha (produção); legado traduzido em runtime (`ROLE_LEGADO`, sem migração — os 8 usuários reais eram todos admin); `users.role` aceita **CSV** ("vendedor,midia") e a Administração ganha checkboxes; **Clientes & Vendas vira página própria** (`clientes.php`) abaixo de Cadastro e sai de Gestão/Vendas (página de 1 aba = link direto no menu) | `roles.php` (reescrito), `guard.php`, `clientes.php` (novo), `admin.php`, `app-admin.js`, `app-shared.js`, `app-gestao.js`, `api/users.php`, `api/ficha.php`, `api/clientes.php`, `db.php`, `test-vendas-gestao.sh` (reescrito), `test-users-so-dono.sh`, `test-financeiro-acesso.sh` | evolui o 252 |
| 257 | **Tráfego × Vendas vira página** (`trafego.php`, último item do grupo Tráfego; sai das abas de Gestão e Vendas), **mídia e o cargo novo `anuncios` ganham Clientes & Vendas + Produtos**, e **receita vira recorte por papel**: `pode_receita()` (admin/gestor/vendedor) apaga faturamento, total gasto e valor de pedido no servidor e esconde as colunas por `window.__RECEITA` — **ticket médio fica**. Fecha duas portas dos fundos que o `clientes` aberto escancarou (`?recorte=sugestoes\|leads` e `api/contatos.php`, que devolve telefone) e faz o item colapsado do menu usar o rótulo e a chave da aba | `roles.php`, `guard.php`, `trafego.php` (novo), `gestao.php`, `app-gestao.js`, `api/clientes.php`, `api/contatos.php`, 2 testes novos + 3 atualizados + `testes.yml` | move o Tráfego × Vendas do **252/255** |
| 258 | **Ajuste fino dos papéis** pelo print da Administração: vendedor cria no Cadastro e mexe em Clientes & Vendas/Vendas (já era — só a descrição mentia), **ficha vê as Metas dos setores** (`ACCESS['painel']`), **anúncios volta a ver receita** (operador reverteu o 257 para este papel; mídia segue sem), `ROLE_DESC` reescrita com a fala do operador. E três **sobras do 255**: `PODE_FICHA` (painel), `PODE_AJUSTAR` (ficha) e `isAdmin` (metas) comparavam `window.__ROLE` com papéis mortos — gestor não abria a ficha pelo kanban nem via "Ajustar quantidade" | `roles.php`, `app-painel.js`, `app-ficha.js`, `app-metas.js`, `app-gestao.js` (texto), 2 testes | refina o **257** |
| 263 | **O painel cabe em 1280×800**: sidebar rola por dentro, faixa compacta 1024–1440px (`theme.css`, as 14 páginas herdam), Ficha com Nova/Salvar/PDF no header, 9 cards → 5, folha sticky em "Caber na tela" × "Largura cheia". Harness headless `deploy/test-ficha-cabe-1280.sh` (21/21) | `theme.css`, `ficha.php`, `app-ficha.js` | — |
| 264 | **Shell compartilhado**: sidebar, header e drawer das 14 páginas viram `inc/shell.php` (`shell_sidebar/shell_header/shell_drawer`), carregado por `guard.php`; 920 linhas a menos, nenhum id mudou. Harness `deploy/test-shell-paginas.sh` (14 páginas × 2 viewports, drawer abrindo) 129/129 | `inc/shell.php`, `inc/guard.php`, 14 páginas | — |

## Lote 2026-09-04 (tarde) — planos 265, 266, 268, 269 (pedido do operador, com prints; Fable planeja, Codex executa)

| # | Plano | Toca | Substitui |
|---|-------|------|-----------|
| 265 | **Cadastro: produtos do Bling** — espelho `bling_produtos` no `app.sqlite` (sync paginado `GET /produtos?criterio=2&tipo=T`, 2.119 ativos em 22 páginas, com lock/orçamento/retomada; cron do `financeiro-sync.yml` pula se < 60 min; cutucado ao abrir o Cadastro e por webhook `produto.*`), busca por termos sem acento, dropdown próprio no lugar do `<datalist>` (cabe na tela, teclado), **CEP via ViaCEP** preenche UF/cidade/bairro/logradouro, totais e Pagamento alinhados | `db.php`, `inc/bling_produtos_sync.php` (novo), `inc/cadastro.php`, `api/cadastro.php`, `api/webhook_bling.php`, `app-cadastro.js`, `cadastro.php`, `financeiro-sync.yml`, `test-cadastro.sh` | evolui o 250 |
| 266 | **Menu**: grupo **Gestão ▸ Financeiro / Metas / Relatórios** abaixo de Vendas (só admin/gestor); `painel.php` vira o item "Processos" e a página inicial do papel `ficha`; `ficha` sai do menu (mora dentro de Processos); Orgânico e Anúncios perdem a lista "Seções" (sidebar + drawer + JS morto) | `roles.php`, `gestao.php`, `index.php`, `anuncios.php`, `app-organico.js`, `app-anuncios.js`, `test-papeis-trafego.php`, `test-shell-paginas.sh` (1 linha), `test-menu-266.sh` (novo) | reorganiza o 257/259 |
| 268 | **Área Processos**: shell próprio (`inc/shell_processos.php`: Voltar ao painel · Painel/Ficha/Produção · busca + lista longa de fichas + Todas as fichas); `painel.php` = Painel · Processos (home), `ficha.php` só cria/edita, `producao.php` (novo) só produção; modais num include (`inc/processos_modais.php`); **popup do processo no Painel vira editável** e "Pedidos em aberto" mostra "X de Y peças" como botão; gancho `onProdChanged` espelha tudo | `inc/shell_processos.php`, `inc/processos_modais.php`, `producao.php` (novos), `painel.php`, `ficha.php`, `app-ficha.js`, `app-painel.js`, `theme.css`, `test-shell-paginas.sh`, `test-processos-paginas.sh` (novo) | evolui o 230/263 |
| 269 | **Tráfego × Vendas fiel**: `api/trafego.php` + `inc/trafego.php` calculam no host, por janela (custom inclusive): vendas PAGAS por produto (site = LI; balcão = Bling; `PEDIDO_PAGO_SQL` + donos fora), clientes únicos, conversão = site ÷ sessões do GA4; quadrantes e árvore de categorias reagregados; collector passa a coletar `sessions`/`activeUsers` por página | `collector/ga4_api.py`, `collector/ga4_analyze.py`, `collector/test_ga4_sessoes.py` (novo), `inc/trafego.php`, `api/trafego.php` (novos), `app-gestao.js`, `trafego.php`, `test-trafego-vendas.sh` (novo), `testes.yml` | evolui o 040/157/217 |
| 270 | **Cadastro alinhado + Últimos cadastros com remover** — `.inp` com altura fixa 44 px (select/date/texto iguais); lista vira tabela com cabeçalho e botão × (`POST action=remover`, só a linha local); cliente já existente no Bling sem pedido não entra na lista; item do menu "Processos" → **"Ficha técnica"** (mesmo ícone) | `theme.css`, `app-cadastro.js`, `api/cadastro.php`, `roles.php`, `painel.php`, `inc/shell_processos.php`, `test-cadastro.sh`, `test-menu-266.sh`, `test-processos-paginas.sh` | evolui o 265/266 |
| 271 | **Tema escuro "galáxia" opt-in**: botão lua/sol no header (`shell.php` cobre as 14 páginas do shell + `studio.php`) alterna `html.dark` via `localStorage.tema`; IIFE síncrona no topo de `tailwind-config.js` aplica a classe ANTES do primeiro paint (sem FOUC); `ink`/`line`/`brand` do Tailwind passam a ler `rgb(var(--x) / <alpha-value>)`, com as trincas RGB claras e escuras em `theme.css` — o claro não muda um pixel. Fundo em radial-gradient roxo→laranja; toda regra "Retinte" do plano 154 ganha irmã `html.dark`; Chart.js relê a paleta no load (recarregar a página pinta os gráficos já abertos). Harness `deploy/test-tema-271.sh` (24/24) + mutação (comentar/renomear `html.dark` → 9/24 falham; revertido) | `tailwind-config.js`, `theme.css`, `app-shared.js`, `inc/shell.php`, `studio.php`, `test-tema-271.sh` (novo) | opt-in sobre o 154 |
| 272 | **Ficha no lápis, canal balcão×link e ações do Bling** (PR #128, 09/09): modais filhos em `z-[60]`; quantidade só no lápis; `pedidos.forma_pagamento` separa loja física de link de pagamento (`?off_tipo=`); `api/pedido_acoes.php` (NF-e/NFC-e, situação, estorno de estoque, editar cliente) em Clientes & Vendas e no Cadastro | `app-ficha.js`, `api/ficha.php`, `clientes_db.php`, `api/clientes.php`, `app-gestao.js`, `cadastro-venda.js`, `app-cadastro.js`, `bling_client.php`, `api/pedido_acoes.php` (novo), `test-ficha-etapa-lapis.sh`, `test-canal-venda-off.sh`, `test-pedido-acoes.sh` | evolui o 250/255 |
| 273 | **Situação do pedido fiel ao Bling**: `_bling_situacao_nome()` (PHP e Python) passa a resolver situação CUSTOMIZADA pela lista do módulo Vendas que `cadastro_ref()` já guarda (o print mostrava "Bling #778862" onde o Bling diz "Troca"); `clientes_db_reparar_situacoes()` reescreve as linhas antigas 1×/h ao abrir Clientes & Vendas; "Troca" em âmbar e etiqueta `OFF` sem " · —" | `inc/cadastro.php`, `clientes_db.php`, `api/clientes.php`, `app-gestao.js`, `collector/clientes_db.py`, `test-webhook-bling.php`, `collector/test_bling_situacao_nome.py` (novo) | evolui o 250/272 |
| 274 | **Cadastro em duas telas** (print do Bling): **Cliente** (só o cadastro, simples/completo) e **Pedido** (campo Cliente* com busca no espelho local + `GET /contatos?pesquisa=` e botão **+** que abre o MESMO formulário de cliente num modal; venda obrigatória). `GET api/cadastro.php?clientes=&contato=`; `_cadastro_processar()` aceita `cliente.bling_contato_id` só depois de `GET /contatos/{id}` confirmar que existe | `cadastro.php`, `app-cadastro.js` (+ `app-cadastro-cliente.js` se passar de 500 l.), `api/cadastro.php`, `inc/cadastro.php`, `test-cadastro.sh` | evolui o 250/265/270 |
| 275 | **Ficha completa do pedido e "mudar o pedido" nos dois canais** (print de Clientes & Vendas): ao abrir o pedido, `inc/pedido_detalhe.php` busca AO VIVO (LI `pedido/{n}` + histórico; Bling `pedidos/vendas/{id}`) e devolve um shape único (itens com preço, valores, pagamento/parcelas, entrega com endereço, cliente, cupom, observações, nota, histórico); `app-pedido-detalhe.js` desenha a ficha (sem receita = sem R$). Site: mudar situação (`PUT situacao/pedido/{n}`) e salvar rastreio (`PUT pedido_envio/{id}`); Bling: "Editar pedido" (`PUT pedidos/vendas/{id}` lendo o pedido inteiro antes; nota emitida = bloqueado) | `inc/loja_client.php`, `inc/pedido_detalhe.php` (novo), `api/clientes.php`, `api/pedido_acoes.php`, `inc/bling_client.php`, `app-gestao.js`, `app-pedido-detalhe.js` (novo), `test-pedido-acoes.sh`, `test-pedido-detalhe-dom.mjs` (novo) | evolui o 272/273 |
| 276 | **Canal da venda OFF por EVIDÊNCIA DE ENVIO** (prints da lista do Bling, 10/09): balcão × link de pagamento deixa de depender só da forma — `pedidos.envio` (NULL/0/1) vem do `transporte` do detalhe (`volumes[]`, transportadora ou frete > 0; conferido em 6 pedidos reais: Consumidor Final = `fretePorConta 9`, sem volume; link = volume com SEDEX/PAC + rastreio); predicado `off_tipo` = `envio=1 OR forma LIKE 'Link de Pagamento'`; reparo `POST pedido_acoes.php action=reparar_envio` (20 s por rodada, disparado pela tela) completa as linhas magras; legendas "Vendas OFF = Geral / …fechadas no balcão / …com algum vendedor, fechadas por link de pagamento" | `clientes_db.php`, `collector/clientes_db.py`, `api/clientes.php`, `api/pedido_acoes.php`, `app-gestao.js`, `test-canal-venda-off.sh`, `test-pedido-acoes.sh` | evolui o **272** |
| 277 | **Financeiro: ficha lateral no padrão de Clientes & Vendas, editar e dar baixa (pagar e receber), incluir a receber** (prints do Bling): clicar na conta abre drawer à direita com a ficha em seções (`pedSec/pedPar`), `Editar` (diff → `PUT /contas/{tipo}/{id}` lendo a conta inteira antes — provado no Bling real com R$ 0,01: PUT parcial é recusado "Fornecedor obrigatório", overlay 200), `Dar baixa` (`POST …/baixar`), `+ Incluir conta` nos dois tipos (`POST /contas/receber`); `bling_contas.vencimento_original` | `inc/financeiro_escrita.php` (novo), `inc/financeiro.php`, `api/financeiro.php`, `inc/db.php`, `app-financeiro-ficha.js` (novo), `app-financeiro.js`, `gestao.php`, `clientes.php`, `test-financeiro-espelho.sh`, `test-financeiro-ficha-dom.mjs` (novo) | evolui o **251/262** |
| 278 | **Pedido do site no MESMO padrão do OFF**: a LI não edita conteúdo de pedido (`PUT /pedido/{id}` só muda `id_externo`), mas todo pedido do site vira cópia no Bling (`numeroLoja`) — a ficha do site ganha `bling{id, numero, situacao, nota}` via `GET /pedidos/vendas?numerosLojas[]=`, e a barra **Bling** (NF-e/NFC-e, estorno, situação, **Editar pedido**) aparece também no pedido do site, agindo na cópia (dito no modal); `pedido_acoes.php` resolve `bling_id` pelo `numeroLoja` e grava na linha do site SEM upsert no espelho (nada de `B<n>` duplicado) | `inc/pedido_detalhe.php`, `inc/bling_client.php`, `api/pedido_acoes.php`, `app-gestao.js`, `app-pedido-detalhe.js`, `test-pedido-acoes.sh`, `test-pedido-detalhe-dom.mjs` | evolui o **275** |
| 260 | **Sidebar: grupo só abre/fecha** (Vendas navegava para a 1ª aba ao clicar; a seta não virava porque o lucide troca o `<i>` por `<svg>` e a referência ficava órfã — agora quem gira é um wrapper) e **Administração para TODO admin** (operador reverteu o "só o dono" de 13/08: admin vê, adiciona usuário e muda cargo; gestor fora; dono segue intocável; ninguém remove o próprio admin) | `app-shared.js`, `roles.php`, `guard.php`, `api/users.php`, `admin.php`, `app-admin.js`, `test-users-so-dono.sh` → `test-users-admin.sh`, `testes.yml` | reverte parte do **255** |
| 261 | **Seguidores**: barras cinza de "saldo medido/dia" antes de 19/07 (a Meta não tem `follower_count` mais de 30 dias para trás; o gráfico nascia vazio à esquerda). **Criativos**: a Meta passou a recusar `limit=200` com `creative{}` ("Please reduce the amount of data") → 0 thumbnails em produção, em silêncio; agora 50 com retry 20. **Saturados**: limiar 3,5 → 2,5 (o mesmo do âmbar da tela) e, sem nenhum, a seção mostra os 3 mais perto do limite | `app-organico.js`, `ads_api.py`, `ads_analyze.py`, `app-anuncios.js`, `test_ads_cache_por_run.py` (+3 testes, sem arquivo novo) | evolui o **243** |
| 262 | **Financeiro preso em "Sincronizando…"**: o `pagar` estava em `parcial` desde 01/09 por UMA conta cujo contato está EXCLUÍDO no Bling (`situacao:'E'`) — o lote `idsContatos[]` devolve `[]` para ele e a guarda `$acertou` nunca gravava; agora o que o lote omite cai para `GET /contatos/{id}` (404 → `''`) | `financeiro_sync.php`, `test-financeiro-espelho.sh` | evolui o **254/256** |
