# Plan 154: O painel passa a ter UM tema — claro — e o material de vidro sai

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. Ao terminar, atualize a linha
> deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat adf6a29..HEAD -- web/theme.css web/tailwind-config.js web/app-shared.js web/*.php`
> Se algum arquivo do escopo mudou desde `adf6a29`, compare os trechos de
> "Current state" com o código vivo antes de continuar; divergência = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (toca a aparência de TODAS as páginas de uma vez)
- **Depends on**: nenhum — é a fundação dos planos 155–161
- **Category**: dx / tech-debt
- **Planned at**: commit `adf6a29`, 2026-08-03

## Why this matters

Hoje o painel mantém **dois temas** e o claro é um remendo: o `:root` do
`theme.css` define o escuro e o `html.light` reescreve cada token com
`!important`. Isso já causou dois bugs no ar — texto branco sobre fundo branco no
hover (`hover:text-white` é outro seletor, não era alcançado pelo `html.light`) e
campos cinza-chumbo dentro de card branco. Cada componente novo nasce com a mesma
dívida: quem escreve precisa lembrar de retintar a variante.

O operador decidiu: **só tema claro**. Isso não é só apagar um botão — é apagar
metade do CSS. O tema escuro leva junto a aurora animada, as partículas, o
`backdrop-filter` do Liquid Glass e toda a camada de `!important`. O que sobra é
um sistema de tokens único, sem variante para esquecer.

Depois deste plano, `html.light` deixa de existir como conceito: as regras que
hoje moram lá viram as regras base, e o painel inteiro passa a ter um só conjunto
de valores para conferir contraste.

## Direção de design (siga à risca — não invente valores)

O operador apontou uma referência: dashboard claro, fundo lavanda-frio, cards
brancos com raio generoso e sombra suave, primário roxo. A tradução em tokens:

| Papel | Valor | Onde entra |
|---|---|---|
| Canvas (fundo da página) | `#F4F6FC` | `ink.900`, `--bg` |
| Superfície elevada (card) | `#FFFFFF` | `ink.800`, `ink.700`, `--lgs-*` |
| Superfície recuada (trilho, chip off) | `#EEF0FA` | `ink.600` |
| Superfície de tinta (barra vazia) | `#E7E9F5` | `ink.500` |
| Texto primário | `#14122B` | substitui `text-white` |
| Texto secundário | `#4A5170` | substitui `text-slate-300/400` |
| Texto terciário / rótulo | `#6B7192` | substitui `text-slate-500` |
| Hairline | `rgba(20,18,43,0.09)` | `line`, `--hairline` |
| Primário (seleção/ação) | `#5B4BE0` | `brand.blue` (ver nota abaixo) |

Sombra do card (uma só, em duas camadas — contato + elevação):
`0 1px 2px rgba(20,18,43,.05), 0 8px 24px -14px rgba(20,18,43,.18)`
Raio do card: `1rem` (o `rounded-2xl` já usado). Borda: `1px solid` hairline.

**Nota sobre `brand.blue`** — o primário da referência é roxo, e no repo o papel
"primário/selecionado" já é ocupado por `brand-blue` (mais de 200 usos:
`bg-brand-blue` no chip ativo, `.nav-link.active`, botões). Renomear os 200 usos é
churn com risco; **retunar o valor é uma linha**. Então `brand.blue` passa a valer
`#5B4BE0` e ganha um comentário no config dizendo que o nome é histórico — ele
nomeia o **papel** (primário), não o matiz. Renomear para `brand.primary` fica
como follow-up deliberadamente adiado (ver "Maintenance notes").

**Contraste**: as cores semânticas atuais foram calibradas contra `#080511` e
falham em texto sobre branco (`brand-green #10b981` dá 2,1:1). Os valores novos
na tabela do Passo 2 estão todos ≥ 4,5:1 sobre `#FFFFFF` — não substitua por
"o tom que parecer bonito", o número é o critério.

**Não confundir duas paletas**: `tailwind-config.js` (`brand.*`) pinta **UI e
texto** e precisa de 4,5:1. O objeto `C` em `app-shared.js` pinta **séries de
gráfico** (preenchimento), que não precisa. São dois conjuntos com trabalhos
diferentes — este plano só toca o segundo através de `setChartPalette`.

## Current state

Arquivos e papéis:

- `web/theme.css` (178 linhas) — material Liquid Glass, aurora, partículas e as
  duas variantes de tema. É o arquivo que mais encolhe.
- `web/tailwind-config.js` (20 linhas) — config do Tailwind Play CDN: escala
  `ink` (fixa e escura), `line`, `brand.*`.
- `web/app-shared.js` — `currentTheme()`, `applyTheme()`, `setChartPalette()`,
  `bindShellControls()` (liga o `#theme-toggle`).
- **12 páginas** com `<html lang="pt-BR" class="dark">`: `index.php`,
  `anuncios.php`, `loja.php`, `gestao.php`, `painel.php`, `ficha.php`,
  `studio.php`, `admin.php`, `relatorios.php`, `login.php`, `op.php`,
  `membro.php`.
- **8 páginas** com `#theme-toggle`: `admin.php`, `anuncios.php`, `ficha.php`,
  `gestao.php`, `index.php`, `painel.php`, `loja.php`, `relatorios.php`.
- **11 páginas** com `<div id="aurora">` + `<div id="stars">` (todas as de cima
  menos `op.php`).
- `web/inc/guard.php:70` — `render_403()` monta HTML próprio, com
  `class="dark bg-ink-900 text-slate-200"`. Também precisa entrar.

Trecho de `web/theme.css:3-38` (as duas variantes que somem):

```css
:root {
  --bg: #080511; --scroll: #241b38; --nav-active: #fff; --hairline: rgba(255,255,255,0.06);
  --aur-base: #080511;
  --aur-1: rgba(124,58,237,0.26); /* … */
  --lg-blur: 16px; --lg-sat: 130%; --lg-bri: 1.02;
  /* … */
  color-scheme: dark;
}
html.light {
  --bg: #e9eef8; --scroll: #c3ccdb; --nav-active: #0b1220; --hairline: rgba(15,23,42,0.10);
  /* … */
  color-scheme: light;
}
```

Trecho de `web/theme.css:124-162` (a camada de retinte que **vira base**, perdendo
só o prefixo `html.light `):

```css
html.light body { color: #1e293b; }
html.light .text-white { color: #0b1220 !important; }
html.light .text-slate-200 { color: #1e293b !important; }
/* … */
html.light .hover\:text-white:hover    { color: #0b1220 !important; }
html.light .hover\:bg-ink-700\/60:hover, /* … */ { background: rgba(59,130,246,0.10) !important; }
```

> Os `!important` **ficam**. Sem prefixo, `.text-white` (especificidade 0,1,0)
> continua perdendo para `.hover\:text-white:hover` (0,2,0) — foi exatamente esse
> o bug de texto branco no hover. `!important` nos dois lados é o que resolve.

Trecho de `web/app-shared.js:70-94`:

```js
const THEME_KEY = 'emaus-theme';
function currentTheme() { return localStorage.getItem(THEME_KEY) || 'dark'; }

function setChartPalette(theme) {
  if (theme === 'light') { C.grid = 'rgba(15,23,42,0.10)'; C.text = '#334155'; /* … */ }
  else { C.grid = 'rgba(255,255,255,0.06)'; /* … */ }
}

function applyTheme(theme, rerender) {
  const html = document.documentElement;
  html.classList.toggle('light', theme === 'light');
  html.classList.toggle('dark', theme !== 'light');
  localStorage.setItem(THEME_KEY, theme);
  setChartPalette(theme);
  const wrap = $('theme-icon-wrap');
  if (wrap) wrap.innerHTML = `<i data-lucide="${theme === 'light' ? 'moon' : 'sun'}" class="w-5 h-5"></i>`;
  if (rerender && typeof window.__rerender === 'function') window.__rerender();
  lucide.createIcons();
}
```

Trecho de `web/app-shared.js:189-190` (dentro de `bindShellControls`):

```js
  $('theme-toggle') && $('theme-toggle').addEventListener('click',
    () => applyTheme(currentTheme() === 'light' ? 'dark' : 'light', true));
```

**Convenção do repo a respeitar**: nada de build. É PHP + Tailwind Play CDN +
vanilla JS. Comentário em português explicando o **porquê** (não o quê) — veja o
padrão em `web/theme.css:149-156`, que documenta um bug real em prosa. Mantenha
esse tom.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Sintaxe PHP (todas as páginas) | `for f in web/*.php web/inc/*.php web/api/*.php; do php -l "$f" >/dev/null \|\| echo "FALHOU $f"; done` | nenhuma linha "FALHOU" |
| Sintaxe JS | `for f in web/app-*.js web/tailwind-config.js; do node --check "$f" \|\| echo "FALHOU $f"; done` | nenhuma linha "FALHOU" |
| Servidor local | `php -S localhost:8899 -t web` | serve; requer `painel-config.php` acima do docroot |

> Não há suíte de testes automatizada no front deste repo. A verificação é
> `php -l` + `node --check` + **navegador**. Onde o plano pede navegador, é
> obrigatório: `node --check` não pega `ReferenceError`, e o repo já foi mordido
> por isso (plano 108-119).

## Scope

**In scope** (os únicos arquivos a modificar):
- `web/theme.css`
- `web/tailwind-config.js`
- `web/app-shared.js`
- `web/index.php`, `web/anuncios.php`, `web/loja.php`, `web/gestao.php`,
  `web/painel.php`, `web/ficha.php`, `web/studio.php`, `web/admin.php`,
  `web/relatorios.php`, `web/login.php`, `web/op.php`, `web/membro.php`
- `web/inc/guard.php` (só a função `render_403`)

**Out of scope** (não toque, mesmo parecendo relacionado):
- Qualquer classe utilitária `bg-ink-*` / `text-slate-*` / `text-white` no HTML
  ou nos `app-*.js`. São ~900 ocorrências. Elas **não mudam**: mudam os valores
  que os nomes apontam. Reescrever classe a classe é o diff errado.
- `web/ficha-sheet.css` — folha de impressão da ficha, já é clara por natureza.
- `web/assets/` — a regra `html.light .brand-logo { filter: invert(1) }` vira
  regra base; o arquivo de imagem não muda.
- `collector/` inteiro — nada aqui toca dado.

## Git workflow

- Branch: `advisor/154-tema-claro-unico`
- Commit por passo. Mensagem no estilo do repo (`git log --oneline -5`): frase
  curta em português, imperativa ou descritiva, sem prefixo convencional.
  Ex.: `Tema claro único: a escala ink deixa de ser escura`
- Não faça push nem abra PR sem o operador pedir.

## Steps

### Step 1: Reapontar a escala de cor no Tailwind

Em `web/tailwind-config.js`, substitua o bloco `colors` por:

```js
      colors: {
        /* Tema claro único (plano 154). Os NOMES da escala continuam os mesmos —
           são ~900 usos de bg-ink-*/text-slate-*/border-line espalhados pelo
           painel, e trocar valor é uma linha enquanto trocar nome é um diff de
           900. Leia a escala como PROFUNDIDADE, não como luminosidade:
           900 = canvas (mais ao fundo) … 500 = tinta mais forte. */
        ink: { 900: '#f4f6fc', 800: '#ffffff', 700: '#ffffff', 600: '#eef0fa', 500: '#e7e9f5' },
        line: 'rgba(20,18,43,0.09)',
        /* `blue` nomeia o PAPEL primário (chip ativo, nav selecionada, botão),
           não o matiz: a referência do operador pede roxo. Renomear para
           `primary` fica para depois — ver plans/154. Os demais tons foram
           escurecidos para passar 4,5:1 sobre branco (os antigos eram
           calibrados contra #080511 e davam 2:1 em texto). */
        brand: { blue: '#5b4be0', violet: '#6d28d9', amber: '#b45309', pink: '#be185d', green: '#047857', red: '#dc2626', cyan: '#0e7490' },
      },
```

Remova também `darkMode: 'class'` — não há mais modo escuro para alternar.

**Verify**: `node --check web/tailwind-config.js` → exit 0
**Verify**: `grep -c "darkMode" web/tailwind-config.js` → `0`

### Step 2: Reescrever `theme.css` com um tema só

Reescreva `web/theme.css` inteiro. A ordem das seções deve ser a de hoje (tokens
→ material → utilidades → drawer → media queries). O que muda:

1. **Um `:root` só**, com os tokens claros. Sem `html.light`. Sem `--aur-*`.
   ```css
   :root {
     --bg: #f4f6fc; --scroll: #d5d9ea; --nav-active: #14122b;
     --hairline: rgba(20,18,43,0.09);
     --surface: #ffffff;
     --card-shadow: 0 1px 2px rgba(20,18,43,.05), 0 8px 24px -14px rgba(20,18,43,.18);
     color-scheme: light;
   }
   body { min-height: 100vh; background: var(--bg); }
   ```
2. **Apague** os blocos `#aurora`, `#aurora span`, `.aur-a/b/c/d`, os
   `@keyframes drift1/2/3`, `#stars` e `@keyframes twinkle` (hoje em
   `theme.css:42-70`). Eram a luz que o vidro refratava; sem vidro, são só
   trabalho de GPU.
3. **Material sem vidro**. Substitua todo o bloco `.lg, .lg-strong, .lg-solid,
   .card, .glass` (hoje `theme.css:76-104`, com `backdrop-filter`, `::before` de
   sheen e `::after` de rim) por:
   ```css
   /* Material claro (plano 154): superfície chapada + hairline + sombra em duas
      camadas. Sem backdrop-filter — não há mais aurora atrás para refratar, e o
      blur custava GPU em ~20 cards por página. */
   .lg, .lg-strong, .lg-solid, .card, .glass {
     background: var(--surface);
     border: 1px solid var(--hairline);
     box-shadow: var(--card-shadow);
   }
   /* header + sidebar são uma superfície contínua: sem sombra, só a hairline
      que os separa do conteúdo (mesma intenção da regra antiga de theme.css:108) */
   header.lg-strong { box-shadow: none; border: 0; border-bottom: 1px solid var(--hairline); }
   aside.lg-strong:not(#drawer-panel) { box-shadow: none; border: 0; border-right: 1px solid var(--hairline); }
   .glass { transition: box-shadow .2s ease, background .2s ease; }
   .glass:hover { box-shadow: 0 2px 4px rgba(20,18,43,.06), 0 10px 28px -14px rgba(20,18,43,.22); }
   ```
   > O `translateY(-1px)` do hover sai: sobre fundo claro ele lê como
   > instabilidade, não como material. A sombra faz o mesmo trabalho.
4. **A camada de retinte perde o prefixo**. Pegue as regras de
   `theme.css:124-162` e apague só o `html.light ` de cada seletor, ajustando os
   valores para a tabela de tokens deste plano:
   ```css
   body { color: #14122b; }
   .text-white     { color: #14122b !important; }
   .text-slate-200 { color: #14122b !important; }
   .text-slate-300 { color: #4a5170 !important; }
   .text-slate-400 { color: #4a5170 !important; }
   .text-slate-500 { color: #6b7192 !important; }
   .text-slate-600 { color: #8a90ab !important; }
   .bg-ink-900\/80 { background: rgba(255,255,255,0.85) !important; }
   .bg-ink-800\/60 { background: rgba(255,255,255,0.70) !important; }
   .bg-ink-700\/60 { background: #ffffff !important; }
   .bg-ink-700\/40 { background: #ffffff !important; }
   .bg-ink-700\/30 { background: #f8f9fd !important; }
   .bg-ink-700\/20 { background: #f8f9fd !important; }
   .bg-ink-800\/40 { background: #f8f9fd !important; }
   .border-line    { border-color: var(--hairline) !important; }
   .brand-logo     { filter: invert(1); }
   input:not([type=checkbox]):not([type=radio]), textarea, select {
     background: #ffffff !important; color: #14122b !important;
     color-scheme: light; border-color: var(--hairline) !important;
   }
   input::placeholder, textarea::placeholder { color: #9aa0ba !important; }
   /* VARIANTES de hover: o Tailwind gera `.hover\:text-white:hover`
      (especificidade 0,2,0), que ganha da classe base (0,1,0). Sem estas
      regras, passar o mouse pintava texto branco sobre fundo branco — foi um
      bug no ar. Os !important dos dois lados são o que fecha isso. */
   .hover\:text-white:hover     { color: #14122b !important; }
   .hover\:text-slate-300:hover { color: #4a5170 !important; }
   .hover\:bg-ink-700\/60:hover,
   .hover\:bg-ink-700\/40:hover,
   .hover\:bg-ink-700\/30:hover { background: rgba(91,75,224,0.08) !important; }
   .hover\:bg-white\/5:hover    { background: rgba(91,75,224,0.06) !important; }
   ```
5. **Nav ativa**: apague as duas regras `html:not(.light) .nav-link.active`
   (`theme.css:117-119`) e deixe só:
   ```css
   .nav-link.active { background: rgba(91,75,224,0.10); color: var(--nav-active); font-weight: 600; }
   .nav-link.active .nav-ico { color: #5b4be0; }
   ```
6. **Media query mobile** (`theme.css:167-175`): sobra só `#aurora span`? Não —
   apague o bloco inteiro de blur; mantenha apenas `.glass:hover { box-shadow:
   var(--card-shadow); }` para não animar no toque.
7. `@media (prefers-reduced-motion: reduce)` fica como está.

**Verify**: `grep -c "html.light\|backdrop-filter\|#aurora\|--aur-\|#stars" web/theme.css` → `0`
**Verify**: `wc -l < web/theme.css` → menos de 120 (hoje são 178)

### Step 3: Tirar o tema do JavaScript

Em `web/app-shared.js`:

1. Apague `const THEME_KEY = 'emaus-theme';` e a função `currentTheme()`.
2. Substitua `setChartPalette` e `applyTheme` por:
   ```js
   // ---------- tema (claro, único — plano 154) ----------
   // applyTheme/currentTheme continuam existindo com a MESMA assinatura porque
   // 9 páginas chamam `applyTheme(currentTheme())` no boot. Manter a porta e
   // esvaziar o quarto é um diff muito menor que caçar as 9 chamadas — e evita
   // que uma página esquecida quebre com ReferenceError.
   function currentTheme() { return 'light'; }
   function applyTheme() {
     C.grid = 'rgba(20,18,43,0.08)'; C.text = '#4a5170'; C.slate = '#6b7192';
     C.tooltipBg = '#ffffff'; C.tooltipText = '#14122b';
     if (window.lucide) lucide.createIcons();
   }
   ```
   > Assinatura preservada de propósito: `applyTheme(currentTheme(), false)`
   > continua válido, os argumentos são simplesmente ignorados.
3. Em `bindShellControls()`, apague as duas linhas que ligam o `#theme-toggle`.
4. Em `_isLight()` (usado por `barFill`/`barFillArr` para decidir entre gradiente
   neon e cor sólida), troque o corpo por `return true;` e deixe o comentário:
   ```js
   // Plano 154: só há tema claro. `barFill` mantém a bifurcação porque o ramo
   // de gradiente ainda serve se um gráfico quiser — mas ninguém está no escuro.
   function _isLight() { return true; }
   ```

**Verify**: `node --check web/app-shared.js` → exit 0
**Verify**: `grep -n "THEME_KEY\|classList.toggle('light'\|theme-toggle" web/app-shared.js` → sem resultado

### Step 4: Limpar o shell das 12 páginas

Em cada um de `index.php`, `anuncios.php`, `loja.php`, `gestao.php`,
`painel.php`, `ficha.php`, `studio.php`, `admin.php`, `relatorios.php`,
`login.php`, `op.php`, `membro.php`:

1. `<html lang="pt-BR" class="dark">` → `<html lang="pt-BR">`
2. Apague o bloco da aurora e das partículas, onde existir:
   ```html
   <div id="aurora" aria-hidden="true">
     <span class="aur-a"></span><span class="aur-b"></span><span class="aur-c"></span><span class="aur-d"></span>
   </div>
   <div id="stars" aria-hidden="true"></div>
   ```
3. Apague o botão de tema inteiro, onde existir (`<button id="theme-toggle" …>`
   até o `</button>` correspondente, incluindo o `<span id="theme-icon-wrap">`).

Em `web/inc/guard.php`, na função `render_403()`, troque
`class="dark bg-ink-900 text-slate-200 …"` por `class="bg-ink-900 text-slate-200 …"`.

**Verify**: `grep -rn 'class="dark"\|id="aurora"\|id="stars"\|id="theme-toggle"\|theme-icon-wrap' web/*.php web/inc/*.php` → sem resultado
**Verify**: `for f in web/*.php web/inc/*.php web/api/*.php; do php -l "$f" >/dev/null || echo "FALHOU $f"; done` → sem "FALHOU"

### Step 5: Conferir no navegador (obrigatório)

Suba `php -S localhost:8899 -t web`, faça login e **abra as 8 páginas com
`#content`**: `index.php`, `anuncios.php`, `loja.php`, `gestao.php?tab=clientes`,
`gestao.php?tab=metas`, `gestao.php?tab=trafego`, `gestao.php?tab=produtos`,
`painel.php`, `relatorios.php`, `ficha.php`, `admin.php`.

Em cada uma, confira e anote:

- [ ] Nenhum texto branco sobre fundo branco — inclusive **passando o mouse**
      sobre linhas de tabela, itens de nav e botões de vidro.
- [ ] Cards se distinguem do canvas (a sombra e a hairline aparecem).
- [ ] Campos `<input>`/`<select>`/`<textarea>` têm fundo branco e texto escuro.
- [ ] Gráficos (Chart.js) legíveis: eixos e tooltip escuros sobre branco.
      Páginas com gráfico: `index.php`, `anuncios.php`, `loja.php`, `painel.php`,
      `gestao.php?tab=processos` (esta última está oculta — pule).
- [ ] Console do navegador **sem erro** em cada página (`ReferenceError` de
      `applyTheme`/`currentTheme` é exatamente o que esta checagem existe para pegar).

**Verify**: registre no PR a lista acima marcada, página a página. Sem essa lista
o passo não está feito.

## Test plan

Não há suíte automatizada de front neste repo, e este plano **não** é o lugar
para criar uma (seria um plano próprio, com o custo próprio). A verificação é:

1. `php -l` em todos os PHP e `node --check` nos JS — pega erro de sintaxe.
2. `grep` das strings mortas (`html.light`, `class="dark"`, `#aurora`,
   `backdrop-filter`, `theme-toggle`) — pega remoção incompleta.
3. Navegador nas 11 telas, com a checklist do Passo 5 — pega o que grep não pega.

Se quiser deixar uma rede: crie `web/test-contraste.html` com um `<div>` por
token da tabela e a razão de contraste calculada em JS, e confirme que todos os
pares de texto dão ≥ 4,5. É opcional e cabe no mesmo commit.

## Done criteria

Todos devem valer:

- [ ] `grep -rn "html.light" web/` → sem resultado
- [ ] `grep -rn 'class="dark"' web/` → sem resultado
- [ ] `grep -rn "backdrop-filter\|#aurora\|--aur-\|@keyframes drift\|@keyframes twinkle" web/theme.css` → sem resultado
- [ ] `grep -rn "theme-toggle\|theme-icon-wrap\|THEME_KEY" web/` → sem resultado
- [ ] `grep -c "darkMode" web/tailwind-config.js` → `0`
- [ ] `for f in web/*.php web/inc/*.php web/api/*.php; do php -l "$f" >/dev/null || echo F; done` → vazio
- [ ] `for f in web/app-*.js web/tailwind-config.js; do node --check "$f" || echo F; done` → vazio
- [ ] Checklist do Passo 5 preenchida para as 11 páginas, no PR
- [ ] `git status` não mostra arquivo fora da lista "In scope"
- [ ] Linha do plano 154 atualizada em `plans/README.md`

## STOP conditions

Pare e reporte se:

- O código nos trechos de "Current state" não bate com o que está no arquivo
  (o repo andou desde `adf6a29`).
- Alguma página ficar com texto ilegível e a correção exigir mexer em classe
  utilitária dentro de `app-*.js` — isso é sinal de que existe um par de cores
  que a tabela de tokens não cobre. **Reporte o par**, não invente um valor: o
  ponto do plano é ter uma tabela única, e um valor ad-hoc a fura.
- `applyTheme` ou `currentTheme` for chamado de algum lugar com assinatura
  diferente da atual (o plano assume que todas as chamadas cabem em uma função
  que ignora os argumentos).
- Você descobrir que alguma página **depende** do escuro para funcionar (ex.:
  imagem PNG com fundo transparente que só lê sobre preto). Reporte qual.

## Maintenance notes

- **Follow-up adiado de propósito**: renomear `brand.blue` → `brand.primary` nos
  ~200 usos. Fica fora daqui porque é um diff mecânico grande competindo com uma
  mudança visual — dois riscos no mesmo PR. Faça depois, sozinho, com
  `grep -rl 'brand-blue' web/ | xargs sed -i ''`.
- **O que o revisor deve olhar**: (1) que nenhum `!important` foi removido da
  camada de retinte — eles não são preguiça, são o que vence a variante de
  hover; (2) que a escala `ink` continua sendo lida como *profundidade* e não
  como *luminosidade*, senão o próximo `bg-ink-500` nasce errado.
- **O que vai interagir**: os planos 155–161 escrevem componentes novos. Todos
  devem consumir os tokens desta tabela e nenhum deve reintroduzir
  `backdrop-filter` nem uma segunda variante de tema.
- **Se um dia voltar o tema escuro**: não reintroduza `html.light`. O caminho
  certo é `@media (prefers-color-scheme: dark)` mais `:root[data-theme]`, com os
  dois lados definindo os MESMOS tokens — nunca um sobrescrevendo o outro com
  `!important`.
