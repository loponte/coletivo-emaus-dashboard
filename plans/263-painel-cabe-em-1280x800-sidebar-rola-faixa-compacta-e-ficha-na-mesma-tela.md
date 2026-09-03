# 263 — O painel cabe em 1280×800: sidebar rola, faixa compacta, e a Ficha vê a folha na mesma tela

## Pedido do operador (03/09/2026, com print da Ficha)

> preciso que nosso painel seja mais responsivo, melhor visível no celular tanto quanto no
> computador em monitores menores. a menina usa um mac antigo que a tela é 1280x800 e ela
> não consegue ler quase nada em ficha técnica, nem salvar, ela tem que tirar o zoom…
> tudo muito grande e o que é importante tá pequeno demais, preciso ver a ficha técnica na
> mesma página, talvez apenas rolar um pouco o scroll, tem que encaixar bem na tela a
> pré-visualização e os campos deixar mais organizado.

Decisões do operador (03/09): a folha abre **"Largura cheia"** por padrão (revisto após ver
no ar: em "Caber na tela" o texto ficava com ~8px), com botão para "Caber na tela"; a faixa compacta vale **só até 1440px de largura** (monitor grande segue
igual).

Executar com Codex; este arquivo é a especificação. Base: `origin/main` = `ec1e837`.

## Diagnóstico (medido lendo o código; viewport útil de um Mac 1280×800 ≈ 1280×710)

1. **A sidebar não rola.** `web/ficha.php:82` — `<aside class="hidden lg:flex w-64 … sticky
   top-0 h-screen">`; só o `#saved-list` (linha 101) tem `overflow-y-auto`. Com Páginas +
   Ações (3 botões) + Fichas salvas, "Salvar ficha" cai fora dos 710px e não há como rolar
   até ele. É a causa do "nem salvar". As outras 14 páginas usam o mesmo `<aside>` (cada
   `.php` tem a própria cópia; não há include de shell).
2. **Duas colunas só a partir de `xl` (1280px de viewport).** `ficha.php:146` —
   `grid-cols-1 xl:grid-cols-[minmax(360px,440px)_1fr]`. Janela não maximizada = 1 coluna,
   e a folha fica ~1.600px abaixo do formulário (9 cards empilhados, linhas 149-280).
3. **Quando cabe em 2 colunas, a folha tem 576px de largura e 815px de altura**, presa em
   `xl:sticky xl:top-24` (linha 284) acima da altura da tela: o pé nunca aparece, e o
   texto da folha (que escala com ela — `fz` em `cqh`, `app-ficha.js:11-12`,
   `FZ_SM = 1.59cqh`) fica com 8-9px.
4. **O chrome come o espaço:** sidebar 256px, header `h-16 lg:h-20` (80px, em 14 páginas),
   cards `p-5` (52 ocorrências), textos de ajuda dentro dos cards.

## Recon (fatos lidos em 03/09)

- `web/theme.css` (160 linhas) é o **único CSS compartilhado pelas 15 páginas** e já
  reescreve utilitários do Tailwind com `!important` (bloco "Retinte", linhas ~88-140).
  Linha 46: `aside.lg-strong:not(#drawer-panel) { box-shadow:none; border:0; border-right:… }`.
  Linha 48: `#drawer-panel { box-shadow: … }`. Fim do arquivo: `@media (max-width:640px)` e
  `prefers-reduced-motion`.
- Tailwind é o Play CDN 3.4.17 (`ficha.php:13`): classe arbitrária nova no markup
  (`lg:grid-cols-[300px_1fr]`) é gerada em runtime. Breakpoints: `lg`=1024, `xl`=1280,
  `2xl`=1536. A unidade das utilidades é `rem` — `html{font-size}` encolhe tudo de uma vez;
  a folha da ficha usa `cqh/cqw` e **não** acompanha.
- `web/ficha.php`: sidebar 82-105 (Ações 93-99, Fichas salvas 100-104); header 109-144
  (botões `btn-pdf-top`/`btn-save-top` com `lg:hidden` em 137-138; `user_chip` 139; link
  "Painel" 140); grid 146; formulário 149-280 (9 cards); preview 283-299 (`#print-root`
  com `style="max-width:760px"` na 290, `.ficha-sheet#sheet` 291); `#prod-pane` 303;
  drawer 308-325 (`#saved-list-m` 322, `#btn-all-fichas-m` 323); `@media print` 55-75
  (`#print-root{position:absolute; … max-width:none !important}` na 70; os cards viram
  `position:static` na 69 — é o que faz o PDF sair numa página só, plano 211).
- `web/app-ficha.js` (1475 linhas): bindings por id, todos com guarda `$('x') && …`:
  1395 `btn-new`, 1396 `btn-save`, 1397 `btn-pdf`, 1398 `btn-save-top`, 1399 `btn-pdf-top`,
  1404-1405 `btn-all-fichas`/`-m`. Linha 684: `['saved-list','saved-list-m'].forEach`.
  `localStorage` já é usado com `try/catch` (152, 156). Ids/atributos que o JS lê no
  formulário: `prio-group`, `brand-group`, `etq-group`, `cores-group`, `modelo-group`,
  `grade-form` (+ `th.size-th`, `tr[data-row]`), `proc-group`, `envio-wrap`, `ficha-status`,
  `mode-ficha`, `mode-prod`, `mode-prod-count`, `ficha-pane`, `form-pane`, `prod-pane`,
  `sheet`, `print-root`; `data-bind`, `data-check`, `data-cor-hex`, `data-cor-codigo`,
  `data-pick`, `data-img`, `data-clear`, `data-prio`, `data-brand`, `data-modelo`; classes
  `.prio-btn`, `.brand-btn`, `.modelo-btn`, `.img-pick`, `.chk`, `.inp`, `.lbl`,
  `.cor-swatch`, `.saved-item`, `.all-fichas-btn`, `.all-fichas-label`, `.mode-btn`.
  **Antes de mover qualquer elemento, `grep -n` o id/atributo em `app-ficha.js` e mantenha
  o nome e a hierarquia que o JS espera** (ex.: `#grade-form thead th.size-th`, os
  `<tr data-row>` no `tbody`, os `.chk` dentro de `#etq-group`/`#proc-group`).
- `web/ficha-sheet.css`: `.ficha-sheet{ width:100%; aspect-ratio:2480/3508; container-type:size }`.
  A altura da folha é sempre `largura × 3508/2480 = largura × 1,4145`.
- Testes que tocam a ficha/tema: `deploy/test-ficha-uma-pagina.sh` (imprime com Chrome
  headless e conta páginas do PDF — **regressão do print**), `test-ficha-delete.php`,
  `test-etapas-da-ficha.sh`, `test-tamanhos-16.sh`, `test-avanco-automatico.sh`,
  `test-conta-etapa.sh`. Nenhum lê layout de tela.
- `.github/workflows/testes.yml` lista os testes do CI; `php -l`/`node --check` são o
  mínimo. Não há build: os arquivos de `web/` são servidos como estão.

## Mudanças

### A. `web/theme.css` — vale para as 15 páginas sem tocar nelas

1. **Sidebar rola.** Na regra da linha 46 acrescente `overflow-y:auto;` e, na do
   `#drawer-panel` (48), também. Comentário: "Plano 263: com Páginas + ações + lista, a
   sidebar passava dos 710px úteis de um Mac 1280×800 e o que ficava embaixo era
   inalcançável — o `aside` é `h-screen sticky` sem rolagem própria."
2. **Token de altura do header.** Em `:root` acrescente `--hdr-h: 5rem;` (= `lg:h-20`).
3. **Faixa compacta** (bloco novo, antes do `@media (max-width:640px)`):
   ```css
   /* Plano 263 — faixa compacta: sidebar visível (≥1024) em tela pequena (≤1440 de
      largura). Tudo que é rem encolhe ~6% de uma vez (html 15px); o que pesa de verdade
      leva corte explícito: sidebar 256→208, header 80→64, cards p-5→p-4, gutter px-8→px-5.
      A folha da ficha usa cqh/cqw e NÃO encolhe — é o que o operador quer ler. Os
      `!important` seguem o padrão do bloco "Retinte" acima: utilitário do Tailwind
      perde para regra sem ele. */
   @media (min-width: 1024px) and (max-width: 1440px) {
     html { font-size: 15px; }
     :root { --hdr-h: 4rem; }
     aside.lg-strong:not(#drawer-panel) { width: 208px !important; }
     header.lg-strong .lg\:h-20 { height: var(--hdr-h) !important; }
     .card.p-5, .lg.p-5, .glass.p-5 { padding: 1rem !important; }
     .sm\:px-8 { padding-left: 1.25rem !important; padding-right: 1.25rem !important; }
   }
   ```
   `grep -c 'h-16 lg:h-20' web/*.php` = 14 páginas — todas herdam. Não mexa nos `.php`.
   Não inclua `max-height` na condição: o operador decidiu por largura só.

### B. `web/ficha.php` — a folha na mesma tela

1. **Ações saem da sidebar e vão para o topo, em todas as larguras.**
   - Apague as linhas 93-99 (separador, rótulo "Ações", `btn-new`, `btn-save`, `btn-pdf`).
   - No header (bloco 135-141), **antes** de `<?= user_chip($me) ?>`, os três botões passam
     a ser (sem `lg:hidden`, com os ids **sem** sufixo `-top`):
     ```html
     <button id="btn-new"  class="hidden sm:inline-flex glass rounded-xl px-2.5 py-2 text-sm text-slate-300 hover:text-white items-center gap-1.5 shrink-0" title="Nova ficha"><i data-lucide="file-plus-2" class="w-4 h-4"></i><span class="hidden md:inline">Nova</span></button>
     <button id="btn-save" class="inline-flex rounded-xl px-2.5 sm:px-3 py-2 text-sm font-medium text-white bg-brand-blue/90 hover:bg-brand-blue items-center gap-1.5 shrink-0" title="Salvar ficha"><i data-lucide="save" class="w-4 h-4"></i><span class="hidden md:inline">Salvar</span></button>
     <button id="btn-pdf"  class="inline-flex rounded-xl px-2.5 sm:px-3 py-2 text-sm font-medium text-white bg-brand-violet/90 hover:bg-brand-violet items-center gap-1.5 shrink-0" title="Exportar PDF"><i data-lucide="printer" class="w-4 h-4"></i><span class="hidden md:inline">PDF</span></button>
     ```
     Apague os antigos `btn-pdf-top`/`btn-save-top` (137-138).
   - No drawer mobile (o telefone não tem `btn-new` no topo — plano 228 mediu a barra a
     380px e não sobra lugar), acima do rótulo "Fichas salvas" (linha 321):
     `<button type="button" id="btn-new-m" class="w-full glass rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-white flex items-center gap-2 mb-2"><i data-lucide="file-plus-2" class="w-4 h-4"></i> Nova ficha</button>`.
   - `web/app-ficha.js` 1395-1399: `btn-new` e `btn-new-m` recebem o MESMO handler
     (`['btn-new','btn-new-m'].forEach(...)`); `btn-save`/`btn-pdf` continuam; apague as
     duas linhas dos `-top`. Comentário de 1 linha: "Plano 263: ações moram no topo em toda
     largura; a sidebar ficou só com Páginas + Fichas salvas."
2. **Grid a partir de `lg`, formulário estreito, folha com o resto.** Linha 146:
   `class="px-4 sm:px-6 py-4 grid grid-cols-1 lg:grid-cols-[300px_1fr] 2xl:grid-cols-[360px_1fr] gap-4 max-w-[1600px] mx-auto items-start"`.
3. **Painel da folha: sticky, altura da tela, rolagem própria, e "Caber na tela".**
   - Linha 284: `<div class="xl:sticky xl:top-24">` vira `<div id="preview-pane" class="fit">`.
   - No cabeçalho do preview (285-288), à esquerda do chip "A4 · 210 × 297 mm", o botão:
     `<button type="button" id="btn-fit" class="glass rounded-lg px-2 py-1 text-[11px] text-slate-300 hover:text-white inline-flex items-center gap-1" title="Alternar entre caber na tela e largura cheia"><i data-lucide="minimize-2" class="w-3 h-3"></i><span id="btn-fit-label">Caber na tela</span></button>`
     (agrupe botão + chip num `<div class="flex items-center gap-2">`).
   - Linha 290: tire o `style="max-width:760px"` e o `mx-auto` (o CSS abaixo cuida).
   - No `<style>` da página (antes do `@media print`):
     ```css
     /* Plano 263 — a folha na mesma tela. #preview-pane é sticky com a altura que sobra
        abaixo do header e rola por dentro; `.fit` limita a largura da folha ao que cabe
        na altura (altura = largura × 3508/2480 → largura = altura × 0,7069). Só a partir
        de lg: no telefone o painel empilha e rola com a página, como antes. */
     #print-root{ max-width:760px; margin:0 auto; }
     @media (min-width:1024px){
       #preview-pane{ position:sticky; top:calc(var(--hdr-h) + .75rem);
                      max-height:calc(100vh - var(--hdr-h) - 1.5rem); overflow-y:auto; }
       #preview-pane.fit #print-root{ max-width:min(760px, calc((100vh - var(--hdr-h) - 7.5rem) * 0.7069)); }
     }
     ```
     Os `7.5rem` são: cabeçalho do preview (≈2rem + `mb-3`), `p-3/p-4` do card (2×),
     legenda abaixo (≈2rem) e folgas. **Calibre** para que, a 1280×700 de viewport (Chrome
     `--window-size=1280,700` ou DevTools), `#preview-pane.scrollHeight <=
     #preview-pane.clientHeight` no modo `fit` — a folha inteira e a legenda visíveis sem
     rolar. Registre no relato o valor final e a conta.
   - `@media print` (55-75): acrescente
     `#preview-pane{ position:static !important; max-height:none !important; overflow:visible !important; }`
     — o `#print-root` já tem `max-width:none !important` (linha 70), então o `.fit` não
     altera o PDF. `deploy/test-ficha-uma-pagina.sh` prova.
   - `web/app-ficha.js`, junto dos bindings (~1395):
     ```js
     // Plano 263: "Caber na tela" (padrão) × "Largura cheia"; a escolha fica no navegador.
     const pane = $('preview-pane'), fitBtn = $('btn-fit');
     const syncFit = () => { const on = pane.classList.contains('fit');
       $('btn-fit-label').textContent = on ? 'Caber na tela' : 'Largura cheia';
       fitBtn.querySelector('i,svg').outerHTML = `<i data-lucide="${on ? 'minimize-2' : 'maximize-2'}" class="w-3 h-3"></i>`;
       lucide.createIcons(); };
     if (pane && fitBtn) {
       try { if (localStorage.getItem('ficha:fit') === '0') pane.classList.remove('fit'); } catch (_) {}
       fitBtn.addEventListener('click', () => { const on = pane.classList.toggle('fit');
         try { localStorage.setItem('ficha:fit', on ? '1' : '0'); } catch (_) {}
         syncFit(); });
       syncFit();
     }
     ```
     (O lucide troca `<i>` por `<svg>` — por isso o `outerHTML` + `createIcons()`, mesma
     lição do plano 260.)
4. **Formulário: 9 cards viram 5, `p-4`, `space-y-3`, sem parágrafos de ajuda.** Mantenha
   TODOS os ids, `data-*` e classes listados no Recon; só a embalagem muda. Ordem e
   conteúdo:
   1. **Prioridade e marca** (`flag`): `<span class="lbl">Prioridade</span>` + `#prio-group`
      (`grid-cols-3 gap-1.5`, botões `py-1.5 text-xs`); `<span class="lbl mt-2">Marca</span>`
      + `#brand-group` (`grid-cols-2 gap-1.5`, `py-1.5 text-xs`).
   2. **Cabeçalho e produto** (`tag`): um `grid grid-cols-2 gap-2`: Referência
      (`col-span-2`), Cliente (`col-span-2`), Nome da camiseta, Data, Modelagem (com o
      `<datalist id="modelagem-opts">` intacto), Cor do tecido, Tipo de malha, Largura.
   3. **Etiqueta e produção** (`bookmark`): `#etq-group` (`grid-cols-3 gap-1.5`, os 6
      `.chk`); depois `grid grid-cols-2 gap-2` com Data de entrega e `#envio-wrap`
      (continua `hidden`; `applyBrand()` mostra); depois `#proc-group` com DTF/FOTOLITO.
   4. **Cores e grade** (`palette`): o texto de ajuda das cores vira `title` do `<h3>`;
      `#cores-group` com as 5 linhas (swatch `.cor-swatch` 28px, `input.inp` `py-1.5`);
      abaixo, a linha `Grade de tamanhos` + `#modelo-group` (como hoje, 230-236) e a
      tabela `#grade-form` dentro do `overflow-x-auto` — **markup da tabela idêntico**
      (thead com 8 `th.size-th`, tbody com `tr[data-row=0|1]`).
   5. **Imagens** (`image`): como hoje (267-278), sem o parágrafo (vira `title` do h3).
   CSS local (linhas 31-52): `.lbl{ margin-bottom:2px }`, `.inp{ padding:6px 9px; font-size:13px }`,
   `.cor-swatch{ width:28px; height:28px }`. Não mexa em `#grade-form input`.
5. **Mobile (<1024):** nada muda além do que está acima: o painel da folha empilha depois
   do formulário e rola com a página; `#preview-pane` não é sticky; `.fit` não se aplica.

### C. O que NÃO fazer

- Não tocar em `web/ficha-sheet.css`, `app-ficha.js` fora dos bindings/`syncFit`, nem em
  `FZ_SM/FZ_LG` — a folha é o PDF; o tamanho do texto dela é o da impressão.
- Não criar include de shell nem mover a sidebar para PHP compartilhado (é outro plano).
- Não mexer nas outras 14 páginas: elas herdam o `theme.css`.
- Não mudar o `@media print` além da linha do `#preview-pane`.

## Testes

1. `php -l web/ficha.php`; `node --check web/app-ficha.js`.
2. `bash deploy/test-ficha-uma-pagina.sh` — o PDF continua com 1 página (regressão do
   print com o painel sticky/overflow).
3. `bash deploy/test-etapas-da-ficha.sh` e `bash deploy/test-tamanhos-16.sh` — a grade e
   as etapas não dependem do markup movido.
4. **Guarda de ids** (rode e cole no relato): para cada id/atributo do Recon,
   `grep -c 'id="X"' web/ficha.php` ≥ 1 e para `data-bind="ref|cliente|nome|data|modelagem|cor_tecido|tipo_malha|largura|data_entrega|data_envio"`, `data-check` (8 valores), `data-cor-hex` 0-4, `data-cor-codigo` 0-4, `data-pick`/`data-img`/`data-clear` frente+costas — nenhum pode sumir.
   `grep -c 'lg:hidden' web/ficha.php` deve cobrir só o hamburger e o `#drawer` (2).
   `grep -cF 'xl:grid-cols' web/ficha.php` = 0; `grep -cF 'lg:grid-cols-[300px_1fr]' web/ficha.php` = 1.
5. **Mutação 1:** apague `overflow-y:auto` da regra do `aside` em `theme.css` e mostre que
   `grep -c 'overflow-y:auto' web/theme.css` cai; desfaça. **Mutação 2:** troque `.fit` por
   `.fitx` no CSS de `#preview-pane.fit #print-root`; `node --check` não pega, mas o
   `grep -cF '#preview-pane.fit #print-root' web/ficha.php` cai a 0; desfaça. (As duas são
   fracas de propósito: a prova real é a do navegador, feita pelo revisor humano.)

## O que o executor deve relatar (`RELATO-263.md`)

1. Arquivos tocados com `wc -l` (nenhum acima de 500 linhas; `ficha.php` deve **encolher**).
2. Saída dos testes 1-4 e das duas mutações.
3. O valor final do `7.5rem` e a conta que o justifica; largura resultante da folha a
   1280×700 nos modos fit e largura cheia (calcule: coluna = 1280 − 208 − 40 − 300 − 16).
4. Qualquer id/atributo que precisou mudar de lugar na hierarquia e o `grep` no JS que
   provou que não quebra.
5. Divergências entre este plano e o código real.

## Verificação em navegador (feita pelo revisor humano, não pelo executor)

Bancada local (`deploy/test-clientes-ficha.sh` tem o bloco de config); Chrome a **1280×700**:
`#btn-save` visível sem rolar; folha inteira visível no modo fit; alternar para largura
cheia e rolar o painel até o pé; a sidebar rola com a roda do mouse; `vendas.php`,
`index.php`, `relatorios.php` com sidebar 208px e header 64px. A **390×844**: header da
Ficha com hamburger + status + modo + Salvar + PDF + chip + Painel sem quebrar linha;
"Nova ficha" no drawer. Exportar PDF: 1 página.

## Status

FEITO ✅ (03/09/2026, PR #119). Executado pelo Codex no worktree `exec-263`; calibração final
medida fora do sandbox (o Chrome não roda dentro dele): `--hdr-h` em **px** (4rem com html
15px dava 60) e reserva de **8rem** (94px medidos de cabeçalho+padding+legenda).
Harness `deploy/test-ficha-cabe-1280.sh` 21/21: a 1280×700 a folha fica com 365px no modo
"Caber na tela" (texto menor ≈ 8,2px) e 680px em "Largura cheia" (rola dentro do painel);
a 390×844 Salvar/PDF no header e "Nova ficha" no drawer. `test-ficha-uma-pagina.sh` 3/3.
