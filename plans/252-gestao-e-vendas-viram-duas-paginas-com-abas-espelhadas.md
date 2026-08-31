# 252 — "Gestão/Vendas" vira duas páginas: Gestão e Vendas, com abas espelhadas

## Pedido do operador (31/08/2026)

> Dividir a Gestão das Vendas. Em **Gestão** ficam: Clientes & Vendas, Tráfego × Vendas,
> Produtos e **Financeiro (só em Gestão)**. Em **Vendas** vão: **Clientes & Vendas (espelho, para
> atualizar os dois)**, **Sugestões de WhatsApp e Leads (migram para Vendas)**, **Tráfego × Vendas
> (espelho)** e **Produtos (espelho)**.

"Espelho que atualiza os dois" = a **mesma aba, mesmo código, mesma API** renderizada nas duas
páginas. Não existe cópia de dado nem segunda tela: `app-gestao.js` já renderiza abas por
`?tab=`; a página só decide **quais** abas oferece. Atualizar numa é atualizar na outra por
construção.

## Recon (fatos do código, lidos em 31/08)

- Menu e permissão são do servidor: `web/inc/roles.php` — `ACCESS` (portão), `GESTAO_SUB`
  (papéis por sub-recurso), `GESTAO_TABS` (rótulo/ícone/papéis por aba), `gestao_tabs_for_role()`,
  `PAGE_META` (arquivo/rótulo/ícone; a ORDEM define a página inicial), `NAV_TREE` (ordem do menu),
  `role_can()`, `pode_recurso()`, `pages_for_role()`, `default_page_for()`.
- `web/inc/guard.php` `nav_script()` l. 45-51: **caso especial** `if ($item[1] === 'gestao')` monta os
  filhos com `gestao.php?tab=<k>` e chave `gestao:<k>`. É o único lugar que gera link de aba.
- `web/app-gestao.js` l. 9-22: `GES_TABS_VALIDAS` (lista fixa), `GES_TAB_PADRAO`, `GES_TAB` de `?tab=`;
  l. 437 `buildTopNav('gestao:' + GES_TAB)`; l. 460-469 `renderTab()` despacha por aba. Nenhum outro
  `gestao.php` hard-coded no JS (grep feito).
- `web/gestao.php` (113 l.): `require_role("gestao")`, título "Gestão/Vendas" em 4 lugares (title,
  sidebar, topbar mobile, h1) + subtítulo + rodapé; scripts `app-shared.js` (+ `app-financeiro.js`
  se o 251 estiver na base) + `app-gestao.js`.
- Portões de API que usam o recurso `gestao` (grep): `api/clientes.php:17`, `api/correlacao.php:25`,
  `api/contatos.php:29` (com `gestao_sub_can` em seguida); `api/financeiro.php:23` (fica só Gestão);
  `api/producao.php:35` (processos — não muda); `api/data.php:15` (`f=ga4` só `gestao_sub_can`);
  `api/loja_proxy.php` usa `ACCESS['loja']` (vendedor já está lá).
- `web/app-shared.js` l. 22-29: `PAGES` (fallback estático quando `__NAV` vem vazio).
- `deploy/test-users-so-dono.sh` cita `__NAV`/`PAGE_META` — ler antes; não pode quebrar.
- Base deste worktree = `exec-251` (que vem de `exec-250`): já existem `cadastro` em `roles.php`
  (1º do menu) e `app-financeiro.js`. Não duplicar.

## Decisões

1. **Recurso novo `vendas`** em `ACCESS`: `['admin', 'analitico', 'loja', 'vendedor']`.
   **`vendedor` sai de `ACCESS['gestao']`** (`['admin', 'analitico', 'loja', 'social']`): para o
   vendedor, "Vendas" é a página, e Gestão some do menu e da URL. `social` continua em Gestão (só
   Tráfego × Vendas), como hoje.
2. **As três APIs de lista passam a aceitar `gestao` OU `vendas`**: helper
   `pode_gestao_ou_vendas(string $role): bool` em `roles.php`, usado em `clientes.php`,
   `correlacao.php` e `contatos.php` no lugar de `role_can($u['role'],'gestao')`. `GESTAO_SUB`
   continua sendo a lista de papéis por sub-recurso (serve às DUAS páginas — comentar).
   `financeiro.php` **não muda** (só `gestao`). `data.php?f=ga4` não muda (`gestao_sub_can('ga4')`).
3. **Uma fonte para "quais abas cada página tem"** — `roles.php`:
   ```php
   const PAGINA_TABS = [
     'gestao' => ['clientes', 'trafego', 'produtos', 'financeiro'],
     'vendas' => ['clientes', 'sugestoes', 'leads', 'trafego', 'produtos'],
   ];
   function tabs_for_page_role(string $pagina, string $role): array  // GESTAO_TABS filtrada por PAGINA_TABS[$pagina] e pelo papel, na ordem de GESTAO_TABS
   function gestao_tabs_for_role(string $role): array { return tabs_for_page_role('gestao', $role); }  // compat
   ```
   `nav_script()` troca o `if ($item[1] === 'gestao')` por `if (isset(PAGINA_TABS[$item[1]]))`, com
   `href = "{$file}?tab={$k}"` e `key = "{$res}:{$k}"` (`$file` de `PAGE_META`).
4. **`PAGE_META`**: `'vendas' => ['vendas.php', 'Vendas', 'shopping-cart']` logo **depois de
   `cadastro`** e antes de `gestao` (vendedor cai em Cadastro ao logar — decisão do 250 — e, se o
   250 não estiver no ar, em Vendas); `'gestao'` muda o rótulo para **'Gestão'** (ícone `boxes`).
   **`NAV_TREE`**: `['page', 'vendas']` imediatamente antes de `['page', 'gestao']`.
5. **`vendas.php`** = cópia de `gestao.php` com `require_role("vendas")`, textos "Vendas" /
   "Clientes, sugestões, leads e produtos · espelho da Loja Integrada · leitura", e
   `<script>window.__PAGE='vendas'</script>` antes de `app-gestao.js`. `gestao.php` ganha
   `window.__PAGE='gestao'`, rótulos "Gestão" e o subtítulo passa a citar o Financeiro.
6. **`app-gestao.js`** deixa de ter lista fixa: `const GES_PAGINA = window.__PAGE || 'gestao';`
   e `const PAGINA_TABS = { gestao: [...], vendas: [...] }` (espelho literal de `roles.php`, com
   comentário "mudou lá, mude aqui" — como `_bling_situacao_nome` faz com o Python);
   `GES_TABS_VALIDAS = PAGINA_TABS[GES_PAGINA]`; `buildTopNav(GES_PAGINA + ':' + GES_TAB)`;
   `GES_TAB_PADRAO` continua `clientes` (social → `trafego`). O `renderFinanceiro` só é alcançável
   em Gestão porque `financeiro` não está em `PAGINA_TABS.vendas`.
7. `app-shared.js` `PAGES` (fallback): acrescentar `vendas.php`. `README`/comentários que falam
   "Gestão/Vendas" (plano 245) — atualizar só os que o executor tocar.
8. Nada de dado muda. Nenhuma API nova. Nenhuma tabela.

## Escopo de arquivos
- `web/inc/roles.php` — `ACCESS['vendas']`, `ACCESS['gestao']` sem `vendedor`, `PAGINA_TABS`,
  `tabs_for_page_role()`, `pode_gestao_ou_vendas()`, `PAGE_META['vendas']`, rótulo de `gestao`,
  `NAV_TREE`, comentário em `GESTAO_SUB`/`GESTAO_TABS` ("servem às duas páginas").
- `web/inc/guard.php` — generalização do caso especial em `nav_script()`.
- `web/vendas.php` (novo) e `web/gestao.php` (textos + `__PAGE`).
- `web/app-gestao.js` (l. 9-22 e 437) e `web/app-shared.js` (`PAGES`).
- `web/api/clientes.php`, `web/api/correlacao.php`, `web/api/contatos.php` — portão.
- Testes: `deploy/test-vendas-gestao.sh` (novo) + `testes.yml`; `deploy/test-users-so-dono.sh` só se quebrar (explicar).

## `deploy/test-vendas-gestao.sh` (molde: `test-financeiro-acesso.sh` — config sintético, sessões forjadas)
Sessões: admin, loja, vendedor, social, membro. Checks:
1. Páginas: `vendas.php` → vendedor 200, loja 200, admin 200, social **403**, membro 403;
   `gestao.php` → vendedor **403**, social 200, admin 200.
2. `__NAV` (extrair do HTML com `grep -o 'window.__NAV=[^;]*'` + python): para **admin**, o nó
   `Vendas` tem filhos `['clientes','sugestoes','leads','trafego','produtos']` com `href`
   começando por `vendas.php?tab=` e `key` `vendas:<k>`; o nó `Gestão` tem
   `['clientes','trafego','produtos','financeiro']` com `gestao.php?tab=`. Para **vendedor**:
   existe `Vendas` com `['clientes','sugestoes','leads','produtos']` e **não** existe nó `Gestão`
   nem chave `financeiro`. Para **social**: existe `Gestão` só com `trafego`, e não existe `Vendas`.
3. APIs com sessão de **vendedor**: `api/clientes.php?recorte=lista&per=1` → 200;
   `api/clientes.php?recorte=leads&per=1` → 200; `api/contatos.php?status=1&ids=1` → 200;
   `api/correlacao.php` (com os parâmetros mínimos que ele aceita) → 200 ou 400, **nunca 403**;
   `api/financeiro.php?tipo=pagar` → **403**. Com **social**: `api/clientes.php?recorte=lista` → 403 (como hoje).
4. `php -r`: `tabs_for_page_role('vendas','vendedor')` → chaves `clientes,sugestoes,leads,produtos`;
   `tabs_for_page_role('gestao','social')` → `trafego`; `tabs_for_page_role('gestao','admin')` →
   `clientes,trafego,produtos,financeiro`; `gestao_tabs_for_role('admin')` idêntico ao anterior (compat);
   `default_page_for('vendedor')` → `cadastro.php`; `default_page_for('social')` → `index.php`;
   `NAV_TREE` tem `['page','vendas']` imediatamente antes de `['page','gestao']`.
5. `node --check web/app-gestao.js`; `grep -c "gestao:" web/app-gestao.js` → 0 (a chave é montada
   com `GES_PAGINA`); `grep -c "__PAGE='vendas'" web/vendas.php` → 1.

**Mutação obrigatória**: voltar o portão de `api/clientes.php` para `role_can($u['role'],'gestao')`
→ o check 3 (vendedor 200) FALHA com 403. Desfazer.

## Critérios de aceite
1. `php -l` limpo; `node --check`; `bash deploy/test-vendas-gestao.sh`, `bash deploy/test-users-so-dono.sh`,
   `bash deploy/test-clientes-contato.sh`, `bash deploy/test-contatos-remover.sh`, `bash deploy/test-financeiro-acesso.sh`
   passam; o novo está no `testes.yml`.
2. Mutação acima falha e é desfeita.
3. Navegador (bancada com sessão de **vendedor** e de **admin**): vendedor vê no menu Cadastro e
   **Vendas** (4 filhos), sem Gestão; abrir `vendas.php?tab=leads` marca "Leads" na sidebar e a
   lista carrega; admin vê **Vendas** (5 filhos) e **Gestão** (4 filhos, com Financeiro); trocar de
   aba mantém `vendas.php?tab=` na URL. 375 px: o drawer mostra as duas páginas com os filhos.
4. `app-gestao.js` não cresce mais que 15 linhas; `vendas.php` ≤ 120 linhas.

## O que o executor deve relatar
- A lista final de `ACCESS['gestao']` e `ACCESS['vendas']` e o que `default_page_for` devolve
  para cada um dos 7 papéis (antes e depois).
- Se `test-users-so-dono.sh` precisou mudar e por quê.
- Qualquer texto "Gestão/Vendas" que sobrou no repo (`grep -rn "Gestão/Vendas" web/`) e por que ficou.
