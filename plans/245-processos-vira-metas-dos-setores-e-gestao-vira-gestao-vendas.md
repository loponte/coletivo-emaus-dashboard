# 245 — "Processos" entra em Relatórios como "Metas dos setores"; "Gestão" vira "Gestão/Vendas"

## Pedido do operador (28/08/2026)

1. A página **Processos** (`painel.php`, recurso `painel`) sai do topo da sidebar e
   passa a viver **dentro do grupo "Relatórios", logo abaixo de "Metas"**, com o
   nome **"Metas dos setores"**.
2. O item **"Gestão"** (`gestao.php`, recurso `gestao`) passa a se chamar
   **"Gestão/Vendas"** — no menu, no título da aba do navegador e no cabeçalho da página.

É mudança de RÓTULO e de POSIÇÃO NO MENU. Nenhuma permissão muda, nenhum arquivo
muda de nome (links e favoritos `painel.php`/`gestao.php` continuam válidos —
mesma regra do rename de 2026-07-21 anotado em `roles.php:103`).

## Recon (ler antes de mexer)

- `web/inc/roles.php:96-115` — `PAGE_META`: `'gestao' => ['gestao.php', 'Gestão', 'boxes']`
  e `'painel' => ['painel.php', 'Processos', 'factory']`. **A ORDEM de PAGE_META não
  muda** — `default_page_for()` tira daí a página inicial (comentário nas linhas 92-95).
- `web/inc/roles.php:121-138` — `NAV_TREE`: hoje
  `['group', 'Relatórios', 'file-text', ['metas', 'relatorios']]` seguido de
  `['page', 'painel']`. A ordem do MENU é definida AQUI (é seguro trocar).
- `web/inc/guard.php:43-62` — monta `window.__NAV` a partir de `NAV_TREE`: um grupo só
  aparece se ao menos um filho for permitido ao papel. `ACCESS['painel']` =
  admin, analitico, loja (`roles.php:19`); `ACCESS['metas']` = admin, analitico, loja;
  `ACCESS['relatorios']` = admin, analitico. Para `loja`, o grupo "Relatórios" passa a
  ter 2 filhos (Metas, Metas dos setores) — comportamento certo.
- `web/gestao.php:7,31,53,57,78,95` — 6 ocorrências do texto "Gestão" na UI
  (title, 3 legendas sob o logo, h1, rodapé). `web/painel.php:7,66` — title e h1
  "Processos".
- `web/app-shared.js:22-30` (`PAGES`) é fallback estático sem Gestão/Processos —
  não precisa mexer.
- Testes que citam "Processos": `deploy/test-conta-etapa.sh`,
  `deploy/test-processos-colunas.sh` — conferir se algum afirma o RÓTULO (grep) e
  ajustar só se afirmar.

## Escopo de arquivos (e nada mais)

1. `web/inc/roles.php`
   - `PAGE_META['gestao']` → rótulo `'Gestão/Vendas'`.
   - `PAGE_META['painel']` → rótulo `'Metas dos setores'`. Atualize o comentário das
     linhas 103-104 acrescentando: "2026-08-28 (operador): rótulo 'Metas dos setores',
     agora dentro de Relatórios — arquivo continua painel.php".
   - `NAV_TREE`: o grupo Relatórios vira
     `['group', 'Relatórios', 'file-text', ['metas', 'painel', 'relatorios']]` e a
     linha `['page', 'painel'], // Processos — ...` é REMOVIDA. Atualize o comentário
     do Plano 228 acima do grupo com uma linha: "Plano 245 (operador, 2026-08-28):
     'Metas dos setores' (painel.php) entra entre Metas e Da loja".
2. `web/gestao.php` — as 6 ocorrências de UI: `Emaús · Gestão/Vendas` (title), as
   legendas/`h1` viram `Gestão/Vendas`, e a linha 78 vira
   `Gestão/Vendas · Clientes & Vendas, Tráfego×Vendas · produtos em espelho (somente leitura)`.
3. `web/painel.php` — title `Emaús · Metas dos setores`, h1 `Metas dos setores`.
   Comentários de código que dizem "Processos" (`app-painel.js:364`, `roles.php:55,78`,
   `db.php:100`, `etapas.php:95`, `app-shared.js`) **ficam como estão** — são
   história, e o nome interno do recurso continua `painel`/"Processos" no código.

**NÃO tocar**: `ACCESS`, `GESTAO_SUB`, `GESTAO_TABS`, ordem de `PAGE_META`, nomes de
arquivo, `app-painel.js`.

## Critérios de aceite

1. `php -l web/inc/roles.php web/gestao.php web/painel.php` limpo.
2. `grep -cF "['group', 'Relatórios', 'file-text', ['metas', 'painel', 'relatorios']]" web/inc/roles.php` → `1`.
3. `grep -cF "['page',  'painel']" web/inc/roles.php` → `0` (a linha do menu de topo sumiu).
4. `grep -cF "'Metas dos setores'" web/inc/roles.php` → `1`;
   `grep -cF "Metas dos setores" web/painel.php` → `2` (title + h1).
5. `grep -cF "Gestão/Vendas" web/gestao.php` → `6`; `grep -cF "'Gestão/Vendas'" web/inc/roles.php` → `1`.
6. Prova pela árvore real: `php -r 'require "web/inc/util.php"; require "web/inc/roles.php";
   foreach (NAV_TREE as $i) if ($i[0]==="group" && $i[1]==="Relatórios") echo implode(",", array_map(fn($k)=>PAGE_META[$k][1], $i[3])), "\n";'`
   → imprime exatamente `Metas,Metas dos setores,Da loja`. Se `roles.php` exigir mais
   dependências do que `util.php`, inclua-as na mesma linha (não mude o roles.php por
   causa do teste).
7. `bash deploy/test-processos-colunas.sh && bash deploy/test-conta-etapa.sh` verdes.
8. Commit único com mensagem explicando o PORQUÊ (pedido do operador de 28/08, rótulo +
   posição, sem mudança de permissão).
