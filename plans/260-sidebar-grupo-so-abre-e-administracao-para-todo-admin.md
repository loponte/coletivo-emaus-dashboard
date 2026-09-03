# 260 — Sidebar: grupo só abre/fecha (nunca navega) e a setinha vira; Administração para TODO admin

## Pedido do operador (03/09/2026, com prints)

> na aba de vendas, quando clica ele abre e já vai para a primeira parte dentro de vendas,
> porém quando clica de novo, ele não fecha a aba. os outros ele clica e só abre a aba, não
> redireciona — eu quero exatamente isso: clicar e não redirecionar. a setinha quando abre a
> aba não muda, ele tem que ficar para baixo.
>
> em administração, quem for adm pode ver e adicionar usuários e mudar cargos. os
> administradores não estão vendo essa aba. deixe visível para adm, e em gestão não.

Executar com Codex; este arquivo é a especificação. Base: `origin/main` = `d4fdee8`.

## Recon (fatos lidos em 03/09)

### Sidebar — `web/app-shared.js`, `buildTopNav()` (linhas ~141-193)

- Nó de grupo: `{label, ico, children}`; o grupo **pode ter `href`** (Vendas: página de
  abas com mais de uma aba permitida — `nav_script()` em `web/inc/guard.php:60-90` monta
  `href` + `children`). Tráfego/Relatórios são grupos "puros", sem `href`.
- Linha 167: `const head = no.href ? link(no, false) : el('button', …)`. Linha 187:
  `(no.href ? chev : head).addEventListener('click', toggle)`. **É isto que faz o Vendas
  navegar**: com `href`, o rótulo é um `<a>` e só a setinha alterna.
- Setinha: linhas 170-172 criam `chev = el('i')` com `data-lucide` e o `toggle` (181-184)
  troca o `data-lucide` do MESMO nó e chama `lucide.createIcons()`. **Bug**: o primeiro
  `lucide.createIcons()` (linha 192) **substitui o `<i>` por um `<svg>`** — `chev` passa a
  apontar para um nó órfão, e mudar o atributo dele não muda nada na tela. Por isso a
  seta nunca vira ao abrir/fechar sem recarregar a página.
- Tailwind é o CDN 3.4.17 (`web/index.php:13`) — classe nova gerada em runtime funciona,
  mas rotação via `style` inline é mais à prova de bala. Use `style`.

### Administração — regra de DONO

- `web/inc/roles.php:251-292`: bloco "Recursos de DONO" (decisão de 2026-08-13):
  `RECURSOS_SO_DONO = ['admin']`, `owner_email()`, `usuario_eh_dono()`, e `pode_recurso()`
  que exige identidade de dono para `admin`. `nav_script()` (`guard.php:44-46`) e
  `require_resource()` (`guard.php:21`) usam `pode_recurso` — é por isso que o item some
  do menu de Cibele/Tom (admins) e só o Loponte (dono) o vê.
- `web/api/users.php`: linha 19 `pode_recurso($me,'admin')` (lista), `exige_dono()`
  (linhas 27-31) chamada em `save` (49) e `delete` (85). Linhas 60-66: o dono é
  intocável (sempre admin+ativo); linha 89: o dono não pode ser removido. **Essas duas
  proteções FICAM.**
- `web/inc/roles.php:50` `ROLE_DESC['admin'] = 'vê e mexe em tudo, e cadastra usuários
  (só o dono)'` — a legenda do rodapé da Administração.
- Comentários que mencionam a regra do dono e precisam ser reescritos (não apagados —
  contar a história em 2-3 linhas): `roles.php:251-262` e `:284-292`, `guard.php:31-35`,
  `api/users.php:1-16`, `admin.php:66`, `app-admin.js:4`.
- Teste que TRAVA a regra antiga: `deploy/test-users-so-dono.sh` (215 linhas; papéis
  forjados DONO / ADMIN2 / LOJA; casos 1-8). Listado em `.github/workflows/testes.yml:162`.
  `gestor` já existe em `ROLES` (`roles.php`) e é o papel que o operador quer FORA.
- `deploy/test-papeis-trafego.php` não menciona dono — não muda.

## Mudanças

### A. `web/app-shared.js` — grupo é botão, sempre; seta gira

Em `buildTopNav()`:

1. `head` passa a ser SEMPRE `el('button', base + off + ' w-full text-left')` com
   `innerHTML` = ícone + `<span class="flex-1">rótulo</span>`, tenha o nó `href` ou não.
   Remova a ramificação `no.href ? link(no,false) : …`. Se `dentro`, acrescente a classe
   `active` ao `head`? **Não** — o destaque continua no filho ativo, como hoje.
2. Setinha: um `<span>` wrapper (`el('span', 'ml-auto shrink-0')`) com
   `style.transition='transform .15s'` e `style.transform = dentro ? 'rotate(90deg)' : ''`,
   contendo `<i data-lucide="chevron-right" class="w-3.5 h-3.5 text-slate-500">`. O ícone
   é SEMPRE `chevron-right`; quem gira é o wrapper. Aberto = apontando para baixo.
3. `toggle`: `const fechado = box.classList.toggle('hidden'); wrap.style.transform =
   fechado ? '' : 'rotate(90deg)';`. Sem `setAttribute('data-lucide')`, sem
   `lucide.createIcons()` dentro do toggle.
4. `head.addEventListener('click', toggle)` — sempre o `head`, para todo grupo.
5. No drawer mobile (`cid === 'topnav-mobile'`), o `head` NÃO fecha o drawer (é botão de
   abrir/fechar grupo); os filhos continuam fechando (já é assim em `link()`).
6. Comentário do bloco (linhas 185-187) reescrito: "Plano 260: grupo com ou sem `href`
   só expande/recolhe — o operador quer 'clicar e não redirecionar'. A seta gira no
   wrapper porque o lucide troca o `<i>` por `<svg>` e a referência antiga fica órfã."

### B. Administração para todo admin — `roles.php`, `guard.php`, `api/users.php`, `admin.php`, `app-admin.js`

1. `roles.php`: apague a const `RECURSOS_SO_DONO` e a linha `if (in_array($resource,
   RECURSOS_SO_DONO, true)) return usuario_eh_dono($me);` de `pode_recurso()`. **Mantenha**
   `owner_email()`, `usuario_eh_dono()` e a própria `pode_recurso()` (assinatura igual — os
   chamadores não mudam). Reescreva o bloco de comentário: "Plano 260 (operador,
   03/09/2026): a Administração é de TODO admin — ver, adicionar usuário e mudar cargo;
   gestor continua fora (ACCESS['admin'] = ['admin']). A regra 'só o dono' (13/08/2026 →
   plano 255) foi revertida. O que sobra do dono: intocável em api/users.php (sempre
   admin+ativo, não removível)." Ajuste o comentário de `ACCESS['admin']` (linha ~116:
   remova "+ trava do DONO…").
2. `ROLE_DESC['admin']` → `'vê e mexe em tudo, cadastra usuários e muda cargos'`.
3. `guard.php`: comentários das linhas 31-35 e 44-46 (o "Com role_can() aqui…") —
   reescreva em 1-2 linhas: `pode_recurso()` continua sendo a função (papel), sem portão
   de identidade desde o plano 260.
4. `api/users.php`: remova `exige_dono()` e suas 2 chamadas; mensagem da linha 19 →
   `'Área restrita a administradores.'`; cabeçalho (linhas 1-16) reescrito para "todo
   admin lista/cria/edita/exclui; gestor e demais: 403; o dono é intocável". **Proteções
   que ficam**: alvo = dono → forçado `admin` + ativo (linhas 60-66); dono não é removido
   (linha 89). **Proteção nova, 1 linha**: um admin não pode rebaixar/desativar a SI
   MESMO (`$targetEmail === norm_email($me['email'])` e papel sem `admin` ou `active=0`
   → 400 `'Você não pode remover seu próprio acesso de administrador.'`). Motivo: com
   vários admins, um clique errado trancava a própria pessoa — só o dono ainda podia
   consertar.
5. `admin.php:66` e `app-admin.js:4`: comentários → "quem chega aqui é admin (guard);
   gestor recebe 403".

### C. Teste — `deploy/test-users-so-dono.sh` → `deploy/test-users-admin.sh`

`git mv` e reescreva os casos (mesma fixture, mesmo padrão de `check`; troque o 3º papel
forjado LOJA por **GESTOR** com `role='gestor'`):

- caso 1: DONO e ADMIN2 listam (200) e o payload traz `owner`; GESTOR recebe **403**.
- caso 2: ADMIN2 abre `admin.php` (200, com `user-rows`); GESTOR recebe 403 e a página não
  vaza `user-rows`.
- caso 2c (menu): `"key":"admin"` aparece no `window.__NAV` do DONO **e** do ADMIN2, e
  **não** no do GESTOR; o GESTOR continua com `"key":"organico"`.
- caso 3: ADMIN2 **cria** (200, usuário existe); GESTOR não cria (403, não existe).
- caso 4: ADMIN2 **edita** nome e papel (200); GESTOR 403.
- caso 5: ADMIN2 **exclui** um usuário comum (200, somem do banco); GESTOR 403.
- caso 6 (dono intocável): ADMIN2 tenta salvar o DONO como `gestor`/inativo → 200 mas o
  banco continua `admin`/ativo; ADMIN2 tenta excluir o DONO → 403 e ele continua lá.
- caso 7 (auto-rebaixamento): ADMIN2 tenta salvar a si mesmo como `gestor` → **400** e
  continua `admin`.
- Cabeçalho do arquivo: a história (13/08 só-dono → 03/09 todo admin) em 5 linhas.

`.github/workflows/testes.yml:162`: `bash deploy/test-users-so-dono.sh` →
`bash deploy/test-users-admin.sh` (a lista de testes shell é MANUAL — sem esta linha o
teste novo nunca roda no CI).

## Testes (rode de verdade e cole a saída)

1. `php -l` em `web/inc/roles.php web/inc/guard.php web/api/users.php web/admin.php`;
   `node --check web/app-shared.js web/app-admin.js`.
2. `bash deploy/test-users-admin.sh` → 0 falhas.
3. Regressão: `bash deploy/test-vendas-gestao.sh`, `bash deploy/test-financeiro-acesso.sh`,
   `php deploy/test-papeis-trafego.php`, `bash deploy/test-clientes-receita.sh`.
4. **Mutação 1**: devolva `if (in_array($resource, ['admin'], true)) return
   usuario_eh_dono($me);` em `pode_recurso()` → `test-users-admin.sh` tem de FALHAR nos
   casos 1/2/2c/3 do ADMIN2. Cole a falha, desfaça.
5. **Mutação 2**: em `buildTopNav`, troque `head.addEventListener('click', toggle)` por
   `(no.href ? wrap : head).addEventListener(...)` — não há teste automatizado de DOM;
   registre no relato que a verificação é em navegador (o revisor faz).
6. `grep -rn "RECURSOS_SO_DONO\|exige_dono\|só o dono\|so-dono" web deploy .github` → 0
   ocorrências (fora de comentários históricos que digam "revertido no 260").

## Fora de escopo

Nada em `app-gestao.js`, `vendas.php`, `nav_script()` (o `href` do grupo continua sendo
emitido — só deixa de ser usado como link no `head`). Não mexer em `PAGINA_TABS`.

## O que o executor deve relatar (`RELATO-260.md`)

1. `wc -l` dos arquivos tocados; 2. saída dos testes do item "Testes"; 3. a mutação 1 com a
saída da falha; 4. divergências entre o plano e o código real e decisões próprias.
