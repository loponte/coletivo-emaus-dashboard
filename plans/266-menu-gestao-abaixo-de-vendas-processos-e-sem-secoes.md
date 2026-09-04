# Plano 266 — Menu: grupo Gestão (Financeiro · Metas · Relatórios) abaixo de Vendas, Processos vira item único, e o Tráfego perde a lista "Seções"

Pedido do operador (04/09/2026, com prints):
- "criar outra página chamada Gestão de novo e mover o financeiro e relatórios lá pra dentro,
  ficando a página de gestão abaixo de vendas … somente quem for gestor ou adm tem acesso";
- "o metas dos setores vira a página principal" da área nova de Processos (plano 268 faz a
  área; ESTE plano só arruma o menu e a página inicial do papel `ficha`);
- "na página de tráfego o orgânico e o anúncios têm uma parte de seções … completamente
  desnecessário … vamos remover".

## Recon

- `web/inc/roles.php` — `ACCESS` (:81), `PAGE_META` (:186-212; a ORDEM define a página inicial
  por papel), `NAV_TREE` (:216-230; a ordem do menu), `PAGINA_TABS` (:158), `default_page_for()`
  (:311), `HOME_PREFERIDA`.
- `web/inc/guard.php` — `nav_script()` (:29-104): página de abas com UMA aba vira link direto com
  o rótulo da aba (`gestao` → "Financeiro", chave `gestao:financeiro`); grupo sem filho permitido
  é omitido. Isso já faz o grupo "Gestão" sumir para quem não é admin/gestor.
- `web/app-shared.js` — `buildTopNav()` (:141-196): grupos com `children` viram acordeão.
- `web/gestao.php` — header/subtitle (:26-30).
- `web/index.php:22-27,250-256` e `web/anuncios.php:22-27,58-64` — os blocos "Seções" no
  `$extra` de `shell_sidebar()`/`shell_drawer()` (`#nav`/`#nav-mobile`).
- `web/app-organico.js` — `buildNav()` (:52+), `setupScrollSpy()` (:591+), a constante `NAV`
  (lista de seções) e a chamada `buildNav()` em :32.
- `web/app-anuncios.js` — `buildSectionNav()` (:505+), `setupSpy()` (:521+) e quem os chama.
- `deploy/test-papeis-trafego.php` — guardas do menu/papéis: :52 (item logo abaixo de
  'clientes'), :126-137 ("ninguém cai num relatório ao logar" e o início de cada papel).
- `deploy/test-shell-paginas.sh:30` — `esp()` espera `nav nav-mobile` em `index|anuncios|loja`.
- `plans/README.md` — tabela dos lotes (acrescente a linha do 266 no fim).

## Escopo de arquivos

### 1. `web/inc/roles.php`

- `PAGE_META`: `'painel' => ['painel.php', 'Processos', 'factory']` e a entrada `'painel'`
  passa a vir ANTES de `'ficha'` (o papel `ficha` cai em `painel.php` ao logar — é a página
  principal da área). `'relatorios' => ['relatorios.php', 'Relatórios', 'file-text']`
  (era "Da loja"). Atualize o comentário do bloco `'ficha'` (:200-205), que explica a ordem
  antiga — ele deixa de ser verdade.
- `NAV_TREE` passa a ser, nesta ordem:
  ```php
  ['page',  'cadastro'],
  ['page',  'clientes'],
  ['page',  'produtos'],
  ['group', 'Tráfego', 'trending-up', ['organico', 'anuncios', 'trafego']],
  ['page',  'vendas'],
  // Plano 266: Gestão volta a ser um lugar do menu, abaixo de Vendas, só admin/gestor
  // (ACCESS de gestao/metas/relatorios). 'gestao' tem UMA aba → nav_script já o colapsa
  // no item "Financeiro".
  ['group', 'Gestão', 'briefcase', ['gestao', 'metas', 'relatorios']],
  // Plano 266/268: a Ficha e a Produção moram DENTRO da área Processos (painel.php);
  // o menu principal mostra só a porta de entrada.
  ['page',  'painel'],
  ['page',  'studio'],
  ['page',  'admin'],
  ```
  `'ficha'` sai do NAV_TREE (continua em `PAGE_META`/`ACCESS`: `ficha.php` e `producao.php`
  seguem protegidos por `require_role('ficha')`). O grupo "Relatórios" deixa de existir.
- Comentários: cite "Plano 266" nos blocos alterados; o comentário de `PAGE_META` sobre
  "ninguém cai aqui ao logar" continua valendo para `relatorios`/`metas`.

### 2. `web/gestao.php`

Subtitle do header: `'Financeiro · espelho do Bling'` (a página só tem essa aba). Rodapé idem.

### 3. `web/index.php` e `web/anuncios.php`

Remova o `$extra` de "Seções" da sidebar (o `<div class="mx-5 my-1 border-t">`, o `<p>Seções</p>`
e o `<nav id="nav">`) e, no drawer, o separador + `<p>Seções</p>` + `<nav id="nav-mobile">` —
mantenha o `<p id="updated-at-m">` no drawer (o JS escreve nele). O comentário HTML
"Sections injected/queried by app.js" (index.php:40) sai também.

### 4. `web/app-organico.js` e `web/app-anuncios.js`

Apague o que só existia para a lista de seções: `buildNav()`/`buildSectionNav()`, o scrollspy
(`setupScrollSpy()`/`setupSpy()`), a constante com a lista de seções (`NAV` no orgânico; no
anúncios, o array passado a `buildSectionNav`) e as chamadas a eles. Os `<section id="sec-…">`
da página ficam (são o conteúdo). Confira com `grep -n "'nav'\|nav-mobile\|scrollspy\|Spy"` que
não sobrou referência, e `node --check` nos dois.

### 5. `deploy/test-papeis-trafego.php`

- :129 — `painel.php` deixa de contar como "relatório": a lista vira `['relatorios.php',
  'metas.php']`.
- :137 — `check('início da ficha', default_page_for('ficha'), 'painel.php')` e o comentário
  acima dela ("continua caindo na própria página") vira "cai no Painel · Processos (plano 266)".
- Acrescente: `check('Gestão é grupo abaixo de Vendas', …)` — o item de NAV_TREE logo depois de
  `['page','vendas']` é `['group','Gestão', …]` com filhos `['gestao','metas','relatorios']`;
  `check('ficha fora do NAV_TREE', …)` — nenhum `['page','ficha']`; `check('gestor vê Gestão',
  role_can('gestor','gestao') && role_can('gestor','metas') && role_can('gestor','relatorios'),
  true)`; `check('vendedor NÃO vê Gestão', role_can('vendedor','gestao') ||
  role_can('vendedor','metas') || role_can('vendedor','relatorios'), false)`; idem para
  `midia`, `anuncios` e `ficha`.
- Confira as demais guardas do arquivo: alguma pode citar o grupo "Relatórios" ou a posição de
  `ficha`; ajuste o que quebrar e registre no relato.

### 6. `deploy/test-shell-paginas.sh:30`

`esp()`: `index|anuncios)` → `echo "updated-at updated-at-m"`; `loja)` continua com
`nav nav-mobile updated-at updated-at-m` (a página Loja está aposentada do menu e não muda).
⚠️ O plano 268 também edita este arquivo (linhas de `painel`/`ficha`); toque SÓ nesta linha.
Este teste precisa de Chrome e NÃO roda no seu sandbox — não o execute; eu rodo.

### 7. `plans/README.md`

Linha do 266 no fim da tabela do último lote (formato das linhas existentes).

## Testes

1. `php -l` nos PHP tocados; `node --check web/app-organico.js web/app-anuncios.js`.
2. `php deploy/test-papeis-trafego.php` — tudo verde, incluindo as guardas novas.
3. **Mutação**: em `NAV_TREE`, troque `['group','Gestão',…]` de lugar (para antes de
   `['page','vendas']`) → a guarda "Gestão é grupo abaixo de Vendas" tem de FALHAR. Cole a saída
   e desfaça.
4. HTTP (bancada `php -S` com config sintética — copie o bloco de `deploy/test-shell-paginas.sh`
   :47-64 para um `deploy/test-menu-266.sh` NOVO, sem Chrome): sessão forjada de admin → `GET
   index.php` e `anuncios.php` NÃO contêm `id="nav"` nem `id="nav-mobile"`, e contêm
   `id="updated-at-m"`; o `window.__NAV` injetado em `clientes.php` (extraia com regex) tem um
   nó `label:"Gestão"` com 3 filhos cujos `key` são `gestao:financeiro`, `metas`, `relatorios`,
   logo depois do nó `key:"vendas"`; tem `key:"painel"` com `label:"Processos"`; NÃO tem
   `key:"ficha"`. Sessão de `vendedor` (crie o usuário via sqlite) → `__NAV` sem "Gestão".
   Sessão de `ficha` → `GET painel.php` 200 e `GET gestao.php` 403. Acrescente o script ao
   passo "Testes shell" de `.github/workflows/testes.yml`.
5. Regressão: `bash deploy/test-vendas-gestao.sh`, `bash deploy/test-financeiro-acesso.sh`,
   `php deploy/test-users-admin.sh` (é `bash`), `bash deploy/test-processos-colunas.sh`.

## Critérios de aceite

- Menu: … Vendas · **Gestão ▸ Financeiro / Metas / Relatórios** · Processos · Administração.
- Só admin/gestor enxergam o grupo Gestão; os outros não veem o grupo nem abrem as páginas.
- Papel `ficha` cai em `painel.php` ao logar.
- Orgânico e Anúncios sem "Seções" na sidebar e no drawer; nada quebrado no JS.

## O que o executor deve relatar

1. Saída dos testes (mutação falhando e passando).
2. `wc -l` dos arquivos tocados.
3. Divergências do plano com o código real.
4. O que ficou para verificação em navegador.
