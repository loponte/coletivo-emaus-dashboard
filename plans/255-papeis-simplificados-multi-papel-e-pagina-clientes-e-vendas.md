# 255 — Papéis simplificados (admin/gestor/vendedor/mídia), multi-papel e Clientes & Vendas como página própria

## Pedido do operador (31/08/2026, com prints)

> 1. Clientes & Vendas fica **abaixo de Cadastro** no menu e **sai** das páginas Gestão e
>    Vendas — assim têm acesso admin, gestão e vendedores.
> 2. Mexer em acessos: o admin pode dar **mais de 1 opção** (papel) para a pessoa.
> 3. Papéis: **admin** vê tudo e adiciona usuários; **gestor** vê e mexe em tudo, menos
>    usuários; **vendedor** vê clientes, cadastro e a parte de vendas (pode fazer cadastro);
>    **mídia** vê somente o Tráfego.

## Fatos que sustentam as decisões (banco e código reais, 31/08)

- Produção tem **8 usuários, todos `admin` e ativos** — não há ninguém nos papéis antigos
  (analitico/loja/social/membro/vendedor/ficha): a troca é sem migração de dados.
- O operador não citou a produção (papel `ficha`, Ficha Técnica + QR) — o papel **fica**
  (5º, escondido do resumo), senão a produção perde acesso no dia em que alguém o receber.
- A Administração continua **só do dono** (decisão de 13/08, RECURSOS_SO_DONO) — é
  exatamente o "admin adiciona usuários" do pedido, com a trava por identidade que já existia.
- `users.role` é TEXT: multi-papel entra como **CSV** ("vendedor,midia"); papéis legados são
  mapeados em runtime (`ROLE_LEGADO`: analitico→gestor, loja→gestor, social→midia,
  membro→midia) — nenhum UPDATE no banco, sessão antiga continua funcionando.
- Papéis hardcoded fora de roles.php (grep): `api/users.php` (whitelist/ORDER/default),
  `api/ficha.php:143/325` (['admin','analitico']), `api/clientes.php` ficha=
  (['admin','loja','vendedor']), `inc/db.php:59` (default 'membro'), `admin.php` (select e
  badges), `app-admin.js` (labels), `app-gestao.js` (GES_RO, GES_TAB_PADRAO, isAdmin ×2,
  podeVerFicha ×2), `app-shared.js` (PAGES fallback).

## Decisões

1. **roles.php** é reescrito: `ROLES=['admin','gestor','vendedor','midia','ficha']`,
   `ROLE_LEGADO`, `roles_de(string):array` (split CSV + legado + whitelist),
   `tem_papel(string, array):bool`, `role_label(string)`; `role_can`/`gestao_sub_can`/
   `tabs_for_page_role` viram any-of via `roles_de`.
2. **ACCESS**: cadastro/clientes/vendas/loja = admin,gestor,vendedor; gestao/painel/ga4/
   financeiro/relatorios/metas = admin,gestor; organico/anuncios = admin,gestor,midia;
   ficha = admin,gestor,ficha; admin = ['admin'] (+dono). Mídia NÃO vê Tráfego×Vendas
   ("somente o tráfego").
3. **Página nova `clientes.php`** (recurso `clientes`, cópia de vendas.php,
   `__PAGE='clientes'`): `PAGINA_TABS['clientes']=['clientes']`; a aba sai de gestao
   (['trafego','produtos','financeiro']) e de vendas (['sugestoes','leads','trafego',
   'produtos']). NAV_TREE: `['page','clientes']` logo após cadastro. `guard.php nav_script`:
   página com UMA aba visível vira link direto (sem filhos). `pode_gestao_ou_vendas()` passa
   a aceitar também `clientes` (api/clientes|contatos|correlacao servem a página nova).
4. **Administração multi-papel**: checkboxes no lugar do select (admin.php + app-admin.js);
   `api/users.php` normaliza o CSV via `roles_de` e grava; badge por papel na lista; ORDER e
   default ('midia') novos. Dono continua forçado a admin/ativo.
5. **Front**: `window.__ROLE` passa a ser o CSV **normalizado** (o front nunca vê papel
   legado); `app-shared.js` ganha `window.temPapel(r)`; os 6 pontos de app-gestao.js usam
   `temPapel` com os papéis novos (gestor entra onde admin/analitico/loja entravam).
6. **Testes**: `test-vendas-gestao.sh` e `test-users-so-dono.sh` atualizados aos papéis
   novos; `test-financeiro-acesso.sh` (loja→gestor agora VÊ o financeiro); novo
   `deploy/test-papeis.sh` (gestor vê tudo menos admin; vendedor cadastro+clientes+vendas e
   403 em gestao/organico; midia só tráfego; multi "vendedor,midia" vê os dois mundos;
   legado analitico ainda entra como gestor) + `testes.yml` no mesmo commit.

## Fora do escopo
- Rebaixar os 7 admins atuais para gestor: é o operador quem decide na tela (agora com
  checkboxes).
- Papel `ficha` segue existindo (produção); se o operador confirmar que ninguém usará,
  sai num plano futuro.
