# Plano 268 — Área "Processos": Painel · Processos (home), Ficha e Produção em páginas próprias, shell com "Voltar ao painel" + fichas na lateral com busca, e o processo editável de dentro do Painel

Pedido do operador (04/09/2026, com prints):
- "criar uma página literalmente nova … tirar as páginas [do menu] e ter de novo um voltar
  para o painel, para ficar com mais fichas aparecendo na lateral, o máximo possível, e o botão
  para ver todas e também ter a opção de pesquisar sem entrar no botão de todas as fichas";
- "o metas dos setores vira a página principal dessa página nova, com o nome de Painel -
  Processos, e ter outra página somente para criar a ficha e outra … somente para a produção";
- "continuar o espelhamento e tudo funcionando normalmente, qr code, salvamento, banco de dados";
- Painel → Pedidos em aberto: "aparecer igual do mapa de produção, quantas peças são" e "deixar
  explícito que ali é clicável para mudar a produção … dando para mexer ali mesmo, não
  redirecionar … tudo tem que mudar quando muda em um lugar".

O plano 266 (em paralelo) já tira `ficha` do menu principal e faz `painel.php` ser o item
"Processos" e a página inicial do papel `ficha`. ESTE plano não toca `inc/roles.php`.

## Recon

- `web/inc/shell.php` — `shell_sidebar()`, `shell_drawer()`, `shell_header()` (opções `middle`,
  `right`, `sub`, `marca_mobile`). Copie o markup do logo/`<aside>`; NÃO altere estas funções.
- `web/ficha.php` — sidebar com "Fichas salvas" (`#saved-list`, `#btn-all-fichas`), header com
  o toggle `#mode-ficha`/`#mode-prod` e Nova/Salvar/PDF, `#ficha-pane` (form + preview),
  `#prod-pane` (:261), barra `#acoes-m` (:265), modais `modal-fichas`, `modal-peek`,
  `modal-etapa`, `modal-concluir`, `modal-ajuste`, `modal-leave`, o `<style>` do formulário.
- `web/painel.php` — header "Metas dos setores", `#content`, modais `modal-arquivo`,
  `modal-peek`, `modal-proc` (:84-108: o popup do processo, hoje SÓ LEITURA de propósito).
- `web/app-ficha.js` — `renderSaved()` (:681; lista 5), `openFichasModal()`/`renderFichasModal()`
  (:707+, `ALL_FICHAS_CACHE`), `setMode()` (:758), `loadProd()` (:775), `ensureProdShell()`
  (:782), `prodCard()` (:804), `renderProdList()` (:889-961: TODO o wiring dos cards —
  `.prod-node/.prod-peek/.prod-toggle/.prod-edit/.prod-ajuste/.prod-del`), `updateProdCount()`
  (:963), `toggleEtapa()` (:972), `onNodeClick()` (:1010), `openPeek()` (:1083), modais de
  etapa/concluir/ajuste (:1102-1335), `bootFicha()` (:1383-1489; guarda `if (!$('sheet')) return`,
  o `?id=` que hoje troca para o modo Produção).
- `web/app-painel.js` — `boot()` (:52), `drawAbertos()` (:207-262: a coluna Peças mostra só
  `o.meta`), `nomeFicha()` (:276), `abrirProcesso()` (:296-329: desliga os controles do card),
  `bindPeek()` (:353), `drawMapa()` (:378-452: `pecasBtn` "X de Y peças" → `pan-proc`).
- `web/api/producao.php:340-358` — cada linha de `abertos` já traz `feito`, `meta`, `etapa`,
  `atrasada`, `entrega`.
- `web/api/ficha.php` — `?action=list[&limit=N]` (:41) devolve metadados + `total`.
- `web/app-shared.js` — `buildTopNav()` (no-op quando `#topnav` não existe), `bindShellControls()`.
- `deploy/test-shell-paginas.sh` — harness Chrome (NÃO roda no seu sandbox; eu rodo): `PAGINAS`
  (:27), `COMUNS` (:29), `esp()` (:31-38), `MEDIDA` (:72+, a lista `todos` de ids).
- `deploy/test-ficha-cabe-1280.sh`, `deploy/test-ficha-uma-pagina.sh` — harnesses da Ficha
  (Chrome; não rodam no sandbox). `deploy/test-etapas-da-ficha.sh`, `test-processos-colunas.sh`,
  `test-op-qr.sh`, `test-avanco-automatico.sh` — regressão de produção/QR (rodam).

## Desenho

Três páginas, UM shell próprio (sem o menu principal):

| Página | Arquivo | Conteúdo |
|---|---|---|
| Painel · Processos (home) | `painel.php` | o dashboard atual (Metas dos setores, Pedidos em aberto, Mapa) |
| Ficha | `ficha.php` | SÓ formulário + pré-visualização + Nova/Salvar/PDF |
| Produção | `producao.php` (NOVO) | SÓ a lista de produção (o `#prod-pane` de hoje) |

Sidebar/drawer das três (`inc/shell_processos.php`): logo → **← Voltar ao painel** → seção
"Processos" com os 3 links (ativo marcado) → "Fichas salvas": campo de busca + lista rolável
com o máximo de fichas que couber (até 60) + botão "Todas as fichas (N)".

## Escopo de arquivos

### 1. `web/inc/shell_processos.php` (NOVO, ≤ 160 linhas)

- `shell_sidebar_processos(array $me, string $ativo, string $classes = ''): void` — mesmo
  `<aside class="hidden lg:flex w-64 shrink-0 flex-col lg-strong sticky top-0 h-screen …">` e o
  mesmo bloco do logo de `shell_sidebar()` (`$sub` = 'Processos'). Depois:
  ```html
  <div class="px-3 pt-3">
    <a id="proc-voltar" href="<?= h(default_page_for($me['role'])) ?>" class="nav-link flex items-center gap-3 rounded-xl px-3 py-2.5 min-h-11 text-slate-400 hover:text-white hover:bg-ink-700/60"><i data-lucide="arrow-left" class="nav-ico w-4 h-4"></i><span>Voltar ao painel</span></a>
  </div>
  <div class="px-3 pt-3 pb-2">
    <p class="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Processos</p>
    <nav id="procnav" class="space-y-1 text-sm">
      <a href="painel.php" class="nav-link … [active se $ativo==='painel']"><i data-lucide="factory" …></i><span>Painel · Processos</span></a>
      <a href="ficha.php" …><i data-lucide="clipboard-list"></i><span>Ficha</span></a>
      <a href="producao.php" …><i data-lucide="workflow"></i><span>Produção</span> <span id="procnav-prod-count" class="ml-auto text-[11px] text-slate-500"></span></a>
    </nav>
  </div>
  <p class="px-6 pt-4 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Fichas salvas</p>
  <div class="px-3 pb-2"><input id="saved-search" class="inp" placeholder="Buscar ficha…" autocomplete="off" /></div>
  <nav id="saved-list" class="flex-1 min-h-0 overflow-y-auto px-3 space-y-0.5 text-sm"></nav>
  <div class="px-3 pb-4 pt-1"><button type="button" id="btn-all-fichas" class="all-fichas-btn …"><span class="all-fichas-label">Todas as fichas</span><i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button></div>
  ```
  Ficha/Produção só aparecem se `role_can($me['role'], 'ficha')` (hoje é o mesmo conjunto de
  `painel`; a guarda é barata). Classes de link ativo/inativo: as mesmas de `buildTopNav()`
  (`active` / `text-slate-400 hover:text-white hover:bg-ink-700/60`).
- `shell_drawer_processos(array $me, string $ativo): void` — o mesmo em `#drawer`/`#drawer-panel`
  (copie a estrutura de `shell_drawer()`), com ids `procnav-mobile`, `saved-search-m`,
  `saved-list-m`, `btn-all-fichas-m`, `proc-voltar-m`.
- Não há `#topnav`/`#topnav-mobile` nestas páginas: `buildTopNav()` vira no-op (já é guardado).
  Mesmo assim REMOVA as chamadas `buildTopNav('ficha')`/`buildTopNav('painel')` dos dois JS.

### 2. `web/inc/processos_modais.php` (NOVO, ≤ 200 linhas)

Funções que imprimem o markup HOJE copiado em `ficha.php`/`painel.php`, IDÊNTICO (os ids são
lidos por `app-ficha.js`): `modal_fichas()`, `modal_peek()`, `modal_etapa()`, `modal_concluir()`,
`modal_ajuste()`, `modal_leave()`, `modal_arquivo()`, `modal_proc()`. Mova os comentários
explicativos junto. Cada página chama só o que usa:

| | fichas | peek | etapa | concluir | ajuste | leave | arquivo | proc |
|---|---|---|---|---|---|---|---|---|
| painel.php | ✓ | ✓ | ✓ | ✓ | ✓ | | ✓ | ✓ |
| ficha.php | ✓ | | | | | ✓ | | |
| producao.php | ✓ | ✓ | ✓ | ✓ | ✓ | | | |

`modal_proc()` muda o rodapé: o link vira "Abrir a ficha →" (`href="ficha.php"`; o JS põe o
`?id=`) e o texto de ajuda some — o popup passa a ser EDITÁVEL (item 6).

### 3. `web/ficha.php`

- `shell_sidebar_processos($me, 'ficha', 'no-print')` no lugar de `shell_sidebar(...)`; drawer idem.
- Header: `middle` fica com o título ("Ficha" / "Ficha de Produção") + `#ficha-status`; o toggle
  `#mode-ficha`/`#mode-prod`/`#mode-prod-count` SAI. `right` continua Nova/Salvar/PDF.
- Remova `#prod-pane`. `#ficha-pane` perde nada. `#acoes-m` fica.
- Modais: `modal_fichas()` + `modal_leave()` (via include). O `<style>` do formulário fica aqui;
  a regra `.saved-item` (usada também pelas outras duas páginas) MUDA-SE para `web/theme.css`
  (uma vez só, com o comentário "Plano 268").
- `ficha-sheet.css` e o `qrcode.js` continuam (a folha é daqui).

### 4. `web/producao.php` (NOVO, ≤ 120 linhas)

`require_role('ficha')`; `<head>` como o de `painel.php` (Tailwind, lucide, `ficha-sheet.css`,
`qrcode.js` — o `openPeek()` desenha a folha). `shell_sidebar_processos($me, 'producao')`;
`shell_header($me, ['sub'=>'Processos', 'title'=>'Produção', 'subtitle'=>'Etapas de cada ficha ·
clique no nome para ver a folha', 'subtitle_id'=>'prod-sub'])` — o título recebe o contador:
`'middle'` com `<h1>Produção <span id="prod-count" class="text-slate-400 font-normal"></span></h1>`.
Conteúdo: `<div id="prod-pane" class="px-4 sm:px-8 pt-6 pb-6 max-w-[1100px] mx-auto space-y-3"></div>`.
Modais conforme a tabela. Scripts: `nav_script`, `app-shared.js`, `app-ficha.js`.

### 5. `web/painel.php`

- `shell_sidebar_processos($me, 'painel')` / `shell_drawer_processos($me, 'painel')`.
- Header: `'sub'=>'Processos', 'title'=>'Painel · Processos', 'subtitle'=>'Carregando…',
  'subtitle_id'=>'updated-at'`. `<title>Emaús · Painel · Processos</title>`.
- Modais conforme a tabela (o `modal_etapa/concluir/ajuste` entram aqui — são o que o popup
  editável precisa).

### 6. `web/app-ficha.js`

**Lista da lateral com busca (todas as páginas):**
- `SAVED_CACHE = null`, `SAVED_SEARCH = ''`, `SAVED_MAX = 60`.
- `renderSaved()` passa a: carregar `listFichas()` (sem limite; ~50 fichas, metadados leves)
  em `SAVED_CACHE` (recarrega quando chamada depois de save/delete — hoje ela já é chamada
  nesses pontos; `ALL_FICHAS_CACHE` pode ser unificado com `SAVED_CACHE`); filtrar por
  `SAVED_SEARCH` (title/ref/cliente/nome, minúsculas); cortar em `SAVED_MAX`; desenhar em
  `#saved-list` e `#saved-list-m` no formato atual (`.saved-item`, lixeira). Clique numa ficha:
  se `$('sheet')` existe → `guardLeave(() => { clearDraft(); loadFicha(id); })` (como hoje);
  senão → `location.href = 'ficha.php?id=' + encodeURIComponent(id)`. Sem resultado →
  "Nenhuma ficha com esse termo". O rótulo "Todas as fichas (N)" usa o `total`.
- `bootProcessosShell()` (nova; roda em `DOMContentLoaded` em QUALQUER página que tenha
  `#saved-list`): `bindShellControls()`, liga `#saved-search`/`#saved-search-m` (`input` →
  `SAVED_SEARCH` → `renderSaved()` sem refetch), liga `#btn-all-fichas(-m)` e o modal
  `modal-fichas` (hoje isso está dentro de `bootFicha()`), `renderSaved()`, `updateProdCount()`.
  `bootFicha()` deixa de fazer essas ligações (evita duplo listener) e continua guardado por
  `#sheet`.

**Ficha sem aba de Produção:**
- Apague `setMode()` e toda referência a `mode-ficha`/`mode-prod`/`mode-prod-count`.
- `bootFicha()`: o `?id=` só carrega a ficha no formulário (`loadFicha(id)`), sem trocar de
  modo; mantém o `history.replaceState`.
- `updateProdCount()` escreve o "(N)" em `#procnav-prod-count`, `#procnav-prod-count-m` e
  `#prod-count` (os que existirem). N = fichas com `status !== 'concluida'` (é o que o toggle
  mostrava — confira em :963-970 e mantenha a mesma conta).

**Produção como página:**
- `bootProducao()` (nova; roda quando `#prod-pane` existe e `#sheet` NÃO existe): liga os modais
  peek/etapa/concluir/ajuste (as linhas de `bootFicha()` :1424-1436 viram uma função
  `bindProdModals()` chamada pelos dois boots), `loadProd()`; `?id=` na URL → `PROD_ABERTAS.add(id)`
  antes do `loadProd()` e, depois de renderizar, `document.querySelector('[data-id="…"].prod-toggle')
  ?.scrollIntoView({block:'center'})`; `history.replaceState` como na ficha.
- `renderProdList()`: o bloco de `querySelectorAll` (:929-961) vira `bindProdCards(root)`,
  que recebe o elemento raiz (a lista ou o corpo do popup) e faz `root.querySelectorAll(...)`.
  `renderProdList()` chama `bindProdCards($('prod-list'))`.
- **Espelho:** `loadProd()` — depois de `PROD_FICHAS = …; renderProdList();` — chama
  `if (typeof window.onProdChanged === 'function') window.onProdChanged();`. É o único gancho:
  todo caminho de escrita (toggleEtapa, saveEtapaModal, saveConcluirModal, saveAjuste,
  deleteFicha via card) já termina em `loadProd()` — CONFIRA um por um (:972-1335) e, onde algum
  terminar só em `renderProdList()` sem recarregar do servidor, acrescente o `await loadProd()`.
  `renderProdList()` continua retornando cedo sem `#prod-pane` (o painel não tem a lista) — por
  isso o gancho fica em `loadProd()`, que roda de qualquer página.

### 7. `web/app-painel.js`

- `boot()`: sem `buildTopNav`; registra `window.onProdChanged = () => { if (PROC_FICHA_ID)
  redesenharProcesso(); load(); }` — o Painel inteiro (KPIs, Pedidos em aberto, Mapa) recarrega
  do servidor quando o processo muda em qualquer lugar. Cuidado com laço: `abrirProcesso()` só
  chama `loadProd()` quando `PROD_FICHAS` está vazio; `load()` não chama `loadProd()`.
- `redesenharProcesso()` (nova): acha `PROD_FICHAS.find(x => x.id === PROC_FICHA_ID)`, refaz
  `$('modal-proc-body').innerHTML = prodCard(f)`, `bindProdCards($('modal-proc-body'))`,
  `lucide.createIcons()`; se a ficha sumiu (excluída) fecha o popup.
- `abrirProcesso()`: REMOVA o bloco que põe `pointer-events-none`/`opacity-70` e chame
  `bindProdCards($('modal-proc-body'))` logo depois de desenhar o card (o `PROD_ABERTAS.add(id)`
  fica). O link do rodapé: `href = 'ficha.php?id=' + id`, texto "Abrir a ficha →".
- `drawAbertos()`: a coluna "Peças" passa a mostrar `${nf(o.feito)} de ${nf(o.meta)} peças`
  (na aba Concluídas, `${nf(o.feito)} peças`) — como um botão `pan-proc` quando `PODE_FICHA`
  (senão texto), com o mesmo helper de `drawMapa()`: extraia `pecasBtn(o, txt)` para o topo do
  arquivo e use nos dois lugares.
- `pecasBtn()` — a afordância explícita: `<button class="pan-proc inline-flex items-center gap-1
  rounded-md px-1.5 py-0.5 text-[11px] tabular-nums text-brand-blue border border-dashed
  border-brand-blue/40 hover:bg-brand-blue/10 cursor-pointer" title="Alterar a produção desta
  ficha aqui mesmo"><i data-lucide="sliders-horizontal" class="w-3 h-3"></i>${txt}</button>`;
  no Mapa mantenha a barra de progresso abaixo. Cabeçalho da tabela: "Peças" vira "Produção".
- `bindPeek()` continua ligando `.pan-proc` → `abrirProcesso`.

### 8. `web/theme.css`

Recebe `.saved-item`, `.saved-item:hover`, `.saved-item.active` (movidas de `ficha.php`) e
`#saved-list, #saved-list-m { scrollbar-width: thin; }`.

### 9. `deploy/test-shell-paginas.sh` (só edite; NÃO rode — precisa de Chrome; eu rodo)

- `PAGINAS` ganha `producao`.
- `COMUNS` vale para as páginas do menu; para `painel|ficha|producao` a lista comum é
  `hamburger drawer drawer-backdrop drawer-close procnav procnav-mobile proc-voltar saved-search
  saved-list saved-list-m btn-all-fichas btn-all-fichas-m` (crie `comuns_de()` por página).
- `esp()`: `ficha)` → `ficha-status btn-new btn-save btn-pdf btn-new-m btn-save-m btn-pdf-m
  btn-fit modal-fichas modal-leave`; `producao)` → `prod-pane prod-count modal-peek modal-etapa
  modal-concluir modal-ajuste`; `painel)` → `updated-at updated-at-m modal-proc modal-etapa
  modal-concluir modal-ajuste modal-arquivo`. Acrescente esses ids à lista `todos` do `MEDIDA`.
- O `topnav_itens` (menu) não se aplica às 3 páginas: meça `procnav_itens` (3 links) no lugar.
- Guarda estática: as 3 páginas chamam `shell_sidebar_processos(`; as outras seguem com
  `shell_sidebar(`.
- ⚠️ O plano 266 edita a linha `index|anuncios|loja)` de `esp()`; não a toque.

### 10. `deploy/test-processos-paginas.sh` (NOVO; roda no sandbox — `php -S` + curl + sqlite)

Bancada igual à de `test-shell-paginas.sh:47-64` (config sintética, `db_migrate` via POST no
webhook, sessão forjada). Checagens:
1. `GET producao.php` → 200, contém `id="prod-pane"`, `id="procnav"`, `id="saved-search"`,
   `id="proc-voltar"`, `id="modal-etapa"`, NÃO contém `id="topnav"` nem `id="sheet"`.
2. `GET ficha.php` → contém `id="sheet"`, `id="saved-search"`; NÃO contém `id="prod-pane"`,
   `id="mode-prod"`, `id="modal-etapa"`.
3. `GET painel.php` → contém `Painel · Processos`, `id="modal-proc"`, `id="modal-ajuste"`,
   `id="procnav"`; NÃO contém `id="topnav"`.
4. Sessão de usuário com papel `midia` → `producao.php` 403.
5. Estático: `grep -c "pointer-events-none" web/app-painel.js` = 0; `grep -c "function
   bindProdCards" web/app-ficha.js` ≥ 1; `grep -c "onProdChanged" web/app-ficha.js` ≥ 1 e em
   `app-painel.js` ≥ 1; `grep -c "setMode" web/app-ficha.js` = 0; `grep -c "saved-item"
   web/theme.css` ≥ 1.
6. Espelho de verdade: salve uma ficha (POST `api/ficha.php` action=save com csrf da sessão),
   marque uma etapa (action=processo) e confira que `api/producao.php` (a lista `abertos`)
   reflete `feito` — é o mesmo backend, então o teste prova que o popup e a tabela leem a mesma
   fonte.
Acrescente ao passo "Testes shell" de `.github/workflows/testes.yml`.

### 11. `plans/README.md` — linha do 268.

## Testes

1. `php -l` em todos os PHP tocados/criados; `node --check web/app-ficha.js web/app-painel.js`.
2. `bash deploy/test-processos-paginas.sh` — verde.
3. **Mutação 1**: em `abrirProcesso()` devolva o `pointer-events-none` → a checagem 5 FALHA.
4. **Mutação 2**: em `loadProd()` remova a chamada de `window.onProdChanged` → a checagem
   `grep onProdChanged app-ficha.js ≥ 1` FALHA. Cole as duas saídas e desfaça.
5. Regressão: `bash deploy/test-etapas-da-ficha.sh`, `bash deploy/test-processos-colunas.sh`,
   `bash deploy/test-op-qr.sh`, `bash deploy/test-avanco-automatico.sh`, `bash
   deploy/test-conta-etapa.sh`, `php deploy/test-ficha-delete.php`.
6. **Navegador (eu faço; o Codex NÃO roda Chrome no sandbox — não tente):** as 3 páginas a
   1280×700 e 390×844, drawer, busca da lateral, popup do processo marcando etapa e a tabela
   atualizando, QR/preview.

## Critérios de aceite

- Menu principal → "Processos" abre o Painel · Processos; lá dentro, lateral com "Voltar ao
  painel", Painel/Ficha/Produção, busca + lista longa de fichas + "Todas as fichas (N)".
- `ficha.php` só cria/edita/imprime; `producao.php` só produção; nada do que existia (salvar,
  PDF, QR, preview, etapas, ajuste, excluir) deixa de funcionar.
- Em Pedidos em aberto: "X de Y peças" com cara de botão; clicar abre o processo EDITÁVEL no
  popup; marcar uma etapa atualiza o popup, a tabela e o mapa sem sair da página.

## O que o executor deve relatar

1. Saída dos testes (mutações falhando e depois passando).
2. `wc -l` dos arquivos tocados/criados (novos ≤ 500).
3. Divergências entre o plano e o código (funções/linhas) e decisões próprias.
4. O que ficou para verificação em navegador.
