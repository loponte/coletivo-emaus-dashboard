# Plan 156: O cabeçalho passa a dizer QUEM está logado (hoje ele mostra o Instagram da marca)

> **Executor instructions**: siga passo a passo, rode toda verificação, pare nas
> "STOP conditions". Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat adf6a29..HEAD -- web/inc/guard.php web/app-shared.js web/*.php`
> Divergência com "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: `plans/154-tema-claro-unico.md` (só pelos tokens de cor; dá para
  executar antes se o 154 ainda não subiu — as classes usadas aqui existem nos dois)
- **Category**: bug (de interface) / dx
- **Planned at**: commit `adf6a29`, 2026-08-03

## Why this matters

O painel tem sete papéis (`admin`, `analitico`, `loja`, `social`, `membro`,
`vendedor`, `ficha`) e cada um enxerga um menu diferente. Mesmo assim, **o
cabeçalho nunca diz quem entrou**: o chip do topo direito mostra
`@coletivo_emaus` — a conta de **Instagram da marca** —, em todas as páginas,
para todos os usuários.

O efeito prático: quem abre o painel não sabe com qual conta está; quem
administra não consegue conferir "estou vendo isso como analítico ou como
admin?"; e o vendedor que não acha uma aba não tem como saber se é permissão ou
bug. Pior: o chip **parece** uma conta e é, na verdade, um link "voltar ao
início" fantasiado.

O dado já está na página. `nav_script()` injeta `window.__USER` com nome e e-mail
desde o plano 117 — ninguém o usa. Este plano é curto porque é só ligar o que já
existe.

## Current state

`web/inc/guard.php:59-66` — o servidor **já manda** a identidade:

```php
  echo '<script>'
     . 'window.__ROLE=' . json_encode($role)
     . ';window.__NAV='  . json_encode($nav, JSON_UNESCAPED_UNICODE)
     . ';window.__USER=' . json_encode(['name' => $me['name'], 'email' => $me['email']], JSON_UNESCAPED_UNICODE)
     . ';window.__CSRF=' . json_encode(csrf_token())
     . ';</script>';
```

`web/inc/roles.php:7-15` — os rótulos legíveis dos papéis já existem:

```php
const ROLE_LABEL = [
  'admin' => 'Administrador', 'analitico' => 'Analítico', 'loja' => 'Loja',
  'social' => 'Social Media', 'membro' => 'Membro', 'vendedor' => 'Vendedor',
  'ficha' => 'Ficha Técnica',
];
```

O chip atual, idêntico em 8 páginas (`index.php`, `anuncios.php`, `loja.php`,
`gestao.php`, `painel.php`, `ficha.php`, `admin.php`, `relatorios.php`) — este é
o de `web/gestao.php:66-73`:

```html
<a href="<?= h(default_page_for($me['role'])) ?>" title="Voltar ao início"
   class="hidden xl:flex items-center gap-2.5 glass rounded-xl pl-2 pr-3 py-1.5 hover:ring-2 hover:ring-brand-blue/30 transition-shadow focus:outline-none focus:ring-2 focus:ring-brand-blue/40">
  <img id="acc-pic" alt="Foto do perfil" class="w-8 h-8 rounded-lg object-cover bg-ink-500" />
  <div class="leading-tight">
    <p class="text-sm font-semibold text-white" id="acc-name">@coletivo_emaus</p>
    <p class="text-[11px] text-slate-400 tnum" id="acc-followers">—</p>
  </div>
</a>
```

Note o `hidden xl:flex`: **abaixo de 1280px o chip nem aparece**. Ou seja, hoje a
identidade some inteira no notebook e no celular.

`web/app-shared.js:111-123` — `setIdentity()` preenche esse chip. Cada página
manda uma coisa diferente:

- `app-gestao.js:175` → `setIdentity({ name: 'Coletivo Emaús', sub: 'Gestão' })`
- `relatorios.php:253` → `setIdentity({ name: '@coletivo_emaus', sub: 'Relatórios' })`
- `app-organico.js:29` → `setIdentity({})`, e depois `renderStatic()` põe o perfil
  real do Instagram (foto + nº de seguidores) — **este é o único uso legítimo**,
  porque no Orgânico a conta do Instagram é o assunto da página.

### Convenção do repo a respeitar

- Todo dado interpolado em HTML passa por `h()` no PHP ou `esc()` no JS. O e-mail
  do usuário é dado de banco: **escape sempre**.
- O shell (sidebar + topbar) é HTML no `.php`; o conteúdo é injetado por JS. A
  identidade é shell → renderize no **PHP**, não no JS. Além de ser o lugar
  certo, elimina a chance de a página carregar mostrando o valor errado por meio
  segundo.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe PHP | `for f in web/*.php web/inc/*.php; do php -l "$f" >/dev/null \|\| echo "FALHOU $f"; done` | sem "FALHOU" |
| Sintaxe JS | `for f in web/app-*.js; do node --check "$f" \|\| echo "FALHOU $f"; done` | sem "FALHOU" |
| Servidor local | `php -S localhost:8899 -t web` | serve |

## Scope

**In scope**:
- `web/inc/guard.php` (nova função `user_chip()`)
- `web/index.php`, `web/anuncios.php`, `web/loja.php`, `web/gestao.php`,
  `web/painel.php`, `web/ficha.php`, `web/admin.php`, `web/relatorios.php`
  (trocar o bloco do chip)
- `web/app-shared.js` (`setIdentity` deixa de mirar no chip do usuário)
- `web/app-organico.js` (a identidade do Instagram passa a ter alvo próprio)
- `web/app-gestao.js` (remover a chamada de `setIdentity` que mentia)

**Out of scope**:
- `web/inc/roles.php` — `ROLE_LABEL` já está pronto; não mexa em permissão.
- `web/login.php`, `web/membro.php`, `web/op.php`, `web/studio.php` — não têm o
  chip. `op.php` é a tela de bipe do chão de fábrica (usada em celular
  compartilhado); acrescentar identidade lá é outra decisão, não esta.
- Trocar o botão "Sair" — ele já funciona e já está no topo.
- Qualquer mudança de sessão/autenticação.

## Git workflow

- Branch: `advisor/156-quem-esta-logado`
- Um commit. Estilo: frase curta em português.

## Steps

### Step 1: Criar `user_chip()` em `inc/guard.php`

Acrescente ao fim de `web/inc/guard.php`:

```php
/** Chip de identidade do topo direito: QUEM está logado, com o papel.
 *
 * Renderizado no PHP (não no JS) porque é shell, e porque o dado já está em
 * $me — passar por window.__USER só abriria uma janela em que a página aparece
 * com o valor errado. As iniciais entram no lugar de foto: não há avatar de
 * usuário no sistema, e um placeholder cinza não identifica ninguém.
 *
 * Sem `hidden xl:flex`: a versão anterior escondia a identidade abaixo de
 * 1280px — justamente no notebook e no celular, onde a dúvida "com que conta eu
 * estou?" é mais frequente. Aqui o nome colapsa e as iniciais ficam. */
function user_chip(array $me): string {
  $nome  = trim((string) ($me['name'] ?? '')) ?: (string) $me['email'];
  $papel = ROLE_LABEL[$me['role']] ?? $me['role'];

  // Iniciais: primeira letra do primeiro e do último termo do nome.
  // mb_* porque nome com acento é a regra, não a exceção ("Ângela Nóbrega").
  $partes = preg_split('/\s+/u', $nome, -1, PREG_SPLIT_NO_EMPTY) ?: [$nome];
  $ini = mb_strtoupper(mb_substr($partes[0], 0, 1));
  if (count($partes) > 1) $ini .= mb_strtoupper(mb_substr(end($partes), 0, 1));

  return '<div class="flex items-center gap-2.5 rounded-xl pl-1.5 pr-1 sm:pr-3 py-1.5 glass"'
       . ' title="' . h($nome . ' · ' . $me['email'] . ' · ' . $papel) . '">'
       . '<span aria-hidden="true" class="grid place-items-center w-8 h-8 shrink-0 rounded-lg'
       . ' bg-brand-blue/15 text-brand-blue text-xs font-semibold">' . h($ini) . '</span>'
       . '<span class="leading-tight min-w-0 hidden sm:block">'
       .   '<span class="block text-sm font-semibold text-white truncate max-w-[9rem]">' . h($nome) . '</span>'
       .   '<span class="block text-[11px] text-slate-400 truncate max-w-[9rem]">' . h($papel) . '</span>'
       . '</span>'
       . '<span class="sr-only">Você está logado como ' . h($nome) . ', perfil ' . h($papel) . '</span>'
       . '</div>';
}
```

> Deixou de ser `<a>` de propósito. O elemento anterior era um link "voltar ao
> início" vestido de conta — duas funções no mesmo controle, e nenhuma das duas
> legível. O logo da sidebar já é o caminho de volta ao início, com o mesmo
> `title`.

**Verify**: `php -l web/inc/guard.php` → `No syntax errors detected`

### Step 2: Trocar o bloco nas 8 páginas

Em cada uma de `index.php`, `anuncios.php`, `loja.php`, `gestao.php`,
`painel.php`, `ficha.php`, `admin.php`, `relatorios.php`, substitua o bloco
`<a … id="acc-pic" … id="acc-name" … id="acc-followers" … </a>` (mostrado em
"Current state") por:

```php
              <?= user_chip($me) ?>
```

**Atenção em `relatorios.php`**: lá o `$me` vem de
`$me = require_role("relatorios")` no topo — já está em escopo. Nas demais,
idem. Se em alguma página a variável tiver outro nome, use o nome real.

**Verify**: `grep -rn 'id="acc-name"\|id="acc-followers"\|id="acc-pic"' web/*.php` →
apenas `web/index.php` (ver Passo 3)
**Verify**: `for f in web/*.php; do php -l "$f" >/dev/null || echo "FALHOU $f"; done` → vazio

### Step 3: Devolver a identidade do Instagram ao Orgânico

O chip do Instagram (foto + nº de seguidores) **é útil** — só estava no lugar
errado. No Orgânico, a conta é o assunto da página.

1. Em `web/index.php`, dentro de `<section id="sec-overview">` (linha ~120),
   logo antes do `<h2>`, insira:
   ```html
   <div class="flex items-center gap-3">
     <img id="acc-pic" alt="Foto do perfil da conta" class="w-11 h-11 rounded-xl object-cover bg-ink-500" />
     <div class="leading-tight">
       <p class="text-base font-semibold text-white" id="acc-name">@coletivo_emaus</p>
       <p class="text-[12px] text-slate-400 tnum" id="acc-followers">—</p>
     </div>
   </div>
   ```
2. `web/app-shared.js`, `setIdentity()`: nenhuma mudança de código é necessária —
   ela continua mirando em `#acc-pic`/`#acc-name`/`#acc-followers`, que agora só
   existem no Orgânico. Acrescente **só o comentário**, para o próximo leitor:
   ```js
   // ---------- identidade da CONTA ANALISADA (Instagram), não do usuário ----------
   // Plano 156: quem está logado é renderizado pelo PHP (user_chip em inc/guard.php).
   // Esta função pinta o perfil que a página ANALISA, e por isso só o Orgânico tem
   // os alvos #acc-*. Em página sem esses ids ela é um no-op — é assim de propósito.
   ```
3. Apague as chamadas que só existiam para preencher o chip com um texto fixo:
   - `web/app-gestao.js:175` → apague a linha `setIdentity({ name: 'Coletivo Emaús', sub: 'Gestão' });`
   - `web/relatorios.php:253` → apague `setIdentity({ name: '@coletivo_emaus', sub: 'Relatórios' });`
   - Se houver equivalentes em `app-loja.js`, `app-anuncios.js`, `app-painel.js`,
     `app-ficha.js` ou `app-admin.js`, apague também.

   Localize todas com:
   ```
   grep -rn "setIdentity(" web/
   ```
   Devem sobrar exatamente **duas**: a definição em `app-shared.js` e a chamada
   do Orgânico (`app-organico.js`, mais a de `renderStatic` que passa o perfil
   real).

**Verify**: `grep -rn "setIdentity(" web/ | wc -l` → `3` (1 definição + 2 no Orgânico)
**Verify**: `for f in web/app-*.js; do node --check "$f" || echo F; done` → vazio

### Step 4: Conferir no navegador

Suba `php -S localhost:8899 -t web` e, logado, abra as 8 páginas em **três
larguras**: 1440px, 1100px e 390px.

- [ ] O chip mostra **seu nome** e **seu papel** (não `@coletivo_emaus`), nas 8.
- [ ] Em 390px o chip continua visível (só as iniciais).
- [ ] O `title` do chip traz nome · e-mail · papel.
- [ ] Em `index.php`, a foto e o nº de seguidores do Instagram aparecem **dentro
      da seção "Visão geral"**, e o número não fica em `—`.
- [ ] Console sem erro nas 8 páginas.

Se puder testar com um segundo usuário de papel diferente (`admin.php` cria
usuários), confirme que o rótulo muda — é o ponto do plano.

## Test plan

Não há suíte de front. A verificação é `php -l` + `node --check` + os `grep` dos
passos + a checagem de navegador do Passo 4, registrada no PR.

Um teste barato que vale acrescentar, se quiser rede: em
`deploy/test-user-chip.php`, chame `user_chip()` com três `$me` sintéticos
(nome com um termo, nome com três termos, nome vazio com só e-mail) e `assert`
que a saída contém as iniciais esperadas e **não** contém `<script`.

## Done criteria

- [ ] `grep -rn 'id="acc-name"' web/*.php` → só `web/index.php`
- [ ] `grep -rn "@coletivo_emaus" web/*.php` → só `web/index.php`
- [ ] `grep -rn "setIdentity(" web/ | wc -l` → `3`
- [ ] `for f in web/*.php web/inc/*.php; do php -l "$f" >/dev/null || echo F; done` → vazio
- [ ] `for f in web/app-*.js; do node --check "$f" || echo F; done` → vazio
- [ ] Checklist do Passo 4 preenchida no PR (8 páginas × 3 larguras)
- [ ] `git status` sem arquivo fora do escopo
- [ ] `plans/README.md` atualizado

## STOP conditions

- Alguma das 8 páginas **não** tiver `$me` em escopo no ponto do chip. Reporte
  qual — significa que aquela página protege de um jeito diferente e isso
  merece decisão, não um `current_user()` improvisado no meio do HTML.
- `ROLE_LABEL` não cobrir o papel de algum usuário real do banco (o `??` cai no
  identificador cru). Reporte o papel encontrado.
- O nome do usuário no banco vier vazio **e** o e-mail também. Reporte — não
  invente um rótulo "Usuário".
- Os trechos de "Current state" não baterem com os arquivos.

## Maintenance notes

- **A regra que este plano estabelece**: o topo direito é do **usuário**; a
  identidade da conta analisada (Instagram, conta de anúncios, loja) mora
  **dentro do conteúdo** da página que a analisa. Página nova segue isso.
- **O que o revisor deve olhar**: que `user_chip()` escapa nome, e-mail e papel
  com `h()` nos quatro pontos (texto, `title`, `sr-only`, iniciais) — nome de
  usuário é dado de banco editável em `admin.php`.
- **Adiado de propósito**: transformar o chip em menu (trocar de papel, ver
  sessão, sair). Hoje "Sair" já é um botão ao lado; virar menu esconde uma ação
  de uso frequente atrás de um clique. Se um dia houver 3+ ações de conta, aí
  sim vale o menu.
- **Interage com**: `nav_script()` continua mandando `window.__USER`. Nada mais
  o consome depois deste plano — se ninguém passar a consumir em 2 ou 3 planos,
  ele pode sair, mas não vale um PR só para isso.
