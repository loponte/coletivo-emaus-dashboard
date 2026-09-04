# Plano 271 — Tema escuro "galáxia" (roxo → laranja) com botão no header, sem tocar o claro

Data: 2026-09-04. Base: `origin/main` (`3711dfb`). Reverte a decisão do plano 154 SÓ no ponto
"tema único": o claro continua a base e o escuro é uma variante `html.dark`, opt-in por
usuário (localStorage), para quem passa o dia olhando o painel.

## Por que assim (lições do 154, para não repetir os dois defeitos que ele cita)
- O claro NÃO muda: nenhuma regra existente é reescrita; o escuro só ACRESCENTA `html.dark …`.
- A classe é aplicada ANTES do primeiro paint (script em `tailwind-config.js`, que todas as
  páginas carregam no `<head>` antes do `theme.css`) → sem flash branco.
- As cores da escala `ink`, `line` e `brand` do Tailwind passam a ler variáveis CSS
  (`rgb(var(--x) / <alpha-value>)`), então os ~900 usos de `bg-ink-*`, `border-line`,
  `text-brand-*`, `bg-brand-*/NN` trocam de valor sozinhos. Os valores claros ficam
  exatamente os de hoje.
- Cada regra do bloco "Retinte" do `theme.css` que carrega hex fixo ganha a irmã `html.dark`.
  Nada de `!important` novo além do que a regra clara já tem (a irmã precisa dele para vencer).

## Paleta escura (definitiva — não inventar outra)
```
--bg:#0b0716  --surface:rgba(22,16,44,.80)  --hairline:rgba(255,255,255,.09)
--scroll:#3a2f6b  --nav-active:#f5f3ff
--card-shadow:0 1px 2px rgba(0,0,0,.45), 0 8px 24px -14px rgba(0,0,0,.65)
--tx-1:#f4f1ff (texto primário)  --tx-2:#d9d4f2  --tx-3:#b9b3d9  --tx-4:#9a94c0
--placeholder:#6f6899  --field:#130d28 (fundo de input/select/textarea)
ink (R G B):  900 = 11 7 22 · 800 = 22 16 44 · 700 = 31 23 64 · 600 = 42 32 82 · 500 = 53 42 102
line: 255 255 255 (usado com alpha .09 pela hairline; em `border-line` fica .09 também)
brand: blue 139 124 255 · violet 167 139 250 · amber 251 146 60 · pink 244 114 182
       green 52 211 153 · red 248 113 113 · cyan 34 211 238
tinta de realce: --accent-soft:rgba(139,124,255,.14)  --accent-mid:rgba(139,124,255,.22)
chart (app-shared.js C): grid rgba(255,255,255,.08) · text #b9b3d9 · tooltipBg #1f1740 · tooltipText #f4f1ff
```
Claro (R G B) para as MESMAS variáveis: ink 900 = 244 246 252 · 800/700 = 255 255 255 ·
600 = 238 240 250 · 500 = 231 233 245; line 20 18 43 (alpha .09); brand = os hex atuais
convertidos (blue 91 75 224 · violet 109 40 217 · amber 146 64 14 · pink 190 24 93 ·
green 4 120 87 · red 185 28 28 · cyan 14 116 144).

Fundo "galáxia" (só no escuro, fixo, sem `background-attachment` — iOS ignora):
```
html.dark body::before{ content:''; position:fixed; inset:0; z-index:-1; pointer-events:none;
  background:
    radial-gradient(60% 50% at 12% 8%,  rgba(124,58,237,.38), transparent 60%),
    radial-gradient(50% 45% at 88% 92%, rgba(249,115,22,.22), transparent 60%),
    radial-gradient(40% 40% at 70% 20%, rgba(168,85,247,.16), transparent 60%), #0b0716; }
html.dark .nav-link.active{ background:linear-gradient(90deg, rgba(139,124,255,.22), rgba(249,115,22,.10)); }
```
O laranja só aparece no gradiente do canvas e no rastro do item ativo; botões e chips
seguem roxos (`brand.blue`). Cantos, sombras, espaçamento: iguais ao claro.

## Mudanças

### 1. `web/tailwind-config.js`
- Primeira linha do arquivo: aplicar a classe antes do paint
  `(function(){try{if(localStorage.getItem('tema')==='dark')document.documentElement.classList.add('dark');}catch(e){}})();`
- `colors.ink.900 = 'rgb(var(--ink-900) / <alpha-value>)'` … idem 800/700/600/500;
  `line: 'rgb(var(--line) / 0.09)'`; `brand.*: 'rgb(var(--brand-<nome>) / <alpha-value>)'`.
  (Play CDN é Tailwind 3.4: `<alpha-value>` é suportado.) Comentário curto explicando.

### 2. `web/theme.css`
- `:root` ganha as variáveis claras (triplas RGB + `--tx-*`, `--placeholder`, `--field`,
  `--accent-soft`, `--accent-mid`). As regras claras existentes NÃO mudam de valor; podem
  passar a usar `var()` onde o valor é idêntico, mas isso é opcional — o diff menor vence.
- Novo bloco ao FINAL do arquivo, `/* ===== Tema escuro (plano 271) ===== */`:
  `html.dark{ …variáveis…; color-scheme:dark; }`, `html.dark body{ color:var(--tx-1); }`,
  o `body::before` acima, e a irmã `html.dark` de CADA regra clara com hex fixo:
  `.inp`, `.inp:focus`, `.text-white/.text-slate-200…600`, `.text-emerald-400`,
  `.text-amber-*`, `.text-red-400`, `.bg-brand-*\/NN` (tintas → `--accent-soft`/`--accent-mid`
  ou a cor da marca a .14), `.bg-ink-*\/NN` (→ `rgb(var(--ink-800))`/`700` com a mesma
  opacidade da regra clara), `input/textarea/select` (`--field`, `--tx-1`), placeholders,
  `.hover\:*`, `.nav-link.active .nav-ico`, `.saved-item*`, `.heat-cell:hover outline`,
  `#drawer-panel` shadow, `.brand-logo{ filter:none }`, `#drawer-backdrop` fica.
- **Utilitários do Tailwind usados direto no markup e que o claro não retinta** (ficam
  brancos/pretos sobre o escuro se esquecidos). Enumerar com
  `grep -ohE '\b(bg|text|border|ring|divide|from|to|via)-(white|black|slate|gray|zinc|neutral|emerald|amber|red|orange|green|blue|violet|purple)(-[0-9]{2,3})?(/[0-9]{1,3})?\b' web/*.php web/*.js web/inc/*.php web/relatorios/* | sort | uniq -c | sort -rn`
  e escrever uma irmã `html.dark` para CADA classe listada (ex.: `bg-white` → surface,
  `text-slate-700/800/900` → `--tx-1/2`, `bg-slate-50/100` → ink-700/600,
  `border-slate-200` → hairline, `text-gray-*` idem). Lista completa no relato.

### 3. `web/app-shared.js`
- Logo após `const C = {…}`:
  `if (document.documentElement.classList.contains('dark')) Object.assign(C, { blue:'#8b7cff', violet:'#a78bfa', amber:'#fb923c', pink:'#f472b6', green:'#34d399', red:'#f87171', cyan:'#22d3ee', slate:'#a5a3c2', grid:'rgba(255,255,255,.08)', text:'#b9b3d9', tooltipBg:'#1f1740', tooltipText:'#f4f1ff' });`
- `bindTema()`: para cada `[data-tema-btn]`: ícone `moon` no claro / `sun` no escuro
  (`lucide.createIcons()` depois de trocar `data-lucide`); clique → alterna `html.dark`,
  grava `localStorage.tema = 'dark'|'light'`; **se `Object.keys(charts).length > 0`,
  `location.reload()`** (os gráficos já nasceram com a paleta antiga; recarregar é o
  caminho honesto e a classe já entra antes do paint) — senão só troca o ícone.
  Chamar `bindTema()` onde o `app-shared.js` já liga o drawer/hambúrguer no load.
  `// ponytail: reload quando há gráfico; repintar Chart.js in-place se alguém pedir`.

### 4. Botão (mesmo markup nos três lugares)
```html
<button type="button" data-tema-btn class="glass rounded-xl p-2 min-h-11 min-w-11 cursor-pointer text-slate-300 hover:text-white shrink-0 focus:outline-none focus:ring-2 focus:ring-brand-blue/40" aria-label="Alternar tema claro/escuro" title="Tema claro/escuro"><i data-lucide="moon" class="w-4 h-4"></i></button>
```
- `web/inc/shell.php` `shell_header()`: no grupo da direita, ANTES de `<?= $o['right'] ?>`.
- `web/inc/shell_processos.php`: no header próprio da área (mesma posição relativa).
- `web/studio.php` (não usa `shell_header`): no header que ele tem, ao lado do "Sair".
- Não adicionar em `login.php`/`home.php`/`membro.php`/`op.php`; eles só herdam a classe.
  Conferir que renderizam legíveis no escuro (título/campos); se algum ficar ilegível,
  corrigir com irmã `html.dark` no `theme.css` — não com markup.

### 5. Responsividade (obrigatório)
- 390×844: header = hambúrguer (44) + marca + [tema (44) + Sair (44)] sem vazamento
  horizontal; o chip do usuário já some `< sm`. Se estourar, esconder o texto "Sair" antes
  de mexer no botão (já é `hidden md:inline`).
- 1280×800 (faixa compacta do 263): o botão respeita `--hdr-h` (64 px) — `min-h-11` cabe.

### 6. Teste novo `deploy/test-tema-271.sh` (mesmo esqueleto do `test-shell-paginas.sh`)
- Estático: `data-tema-btn` em `shell.php`, `shell_processos.php`, `studio.php`;
  `classList.add('dark')` em `tailwind-config.js`; `html.dark` em `theme.css`.
- Navegador (Chrome headless, iframe de viewport exato): `cadastro.php` e `painel.php`, com
  `localStorage.setItem('tema','dark')` injetado ANTES dos scripts, a 1280×700 e 390×844:
  (a) `getComputedStyle(document.body).backgroundColor` tem luminância < 0.2;
  (b) `getComputedStyle(document.querySelector('.card, .lg-strong')).color` tem luminância > 0.7;
  (c) `document.documentElement.scrollWidth === clientWidth` (sem vazar);
  (d) `[data-tema-btn] i` tem `data-lucide="sun"`.
  Sem `tema` no localStorage: (a) invertida (claro continua claro) — é a regressão do 154.
- Mutação: comentar o bloco `html.dark` do `theme.css` → (a)/(b) têm de FALHAR.
- Registrar em `.github/workflows/testes.yml` só se os outros testes de Chrome estiverem lá;
  caso contrário, fica local (dizer no relato).

## Critérios de aceite
- `bash deploy/test-tema-271.sh` e `bash deploy/test-shell-paginas.sh` verdes.
- Capturas (bancada real, `~/.emaus-deploy/ferramentas/bancada-real.sh` com
  `INJECT='<script>localStorage.setItem("tema","dark")</script>'` — o INJECT entra antes do
  `</body>`, então para o teste de "antes do paint" use o script inline no `<head>` do
  `pg.html` via `sed`, como o próprio bancada faz com o cookie): `index.php`, `cadastro.php`,
  `painel.php`, `clientes.php`, `gestao.php` a 1280×800 e 390×844, no escuro. Guardar em
  `~/.emaus-deploy/ferramentas/tmp/271/`. Olhar cada uma: nada branco chapado, texto legível,
  gráficos com grade/labels claros, inputs escuros.
- Claro: `test-shell-paginas.sh` passa e uma captura de `index.php` claro é IDÊNTICA em
  layout à de antes (só conferir por olho; não precisa de diff de pixel).

## README dos planos (`plans/README.md`, `git add -f`)
| 271 | **Tema escuro "galáxia"** — botão lua/sol no header (shell, Processos, Studio), preferência em `localStorage`, classe `html.dark` aplicada antes do paint; `ink`/`line`/`brand` do Tailwind viram variáveis CSS; canvas com gradiente roxo→laranja, cards translúcidos, paleta de gráficos própria; o claro não muda | `tailwind-config.js`, `theme.css`, `app-shared.js`, `inc/shell.php`, `inc/shell_processos.php`, `studio.php`, `test-tema-271.sh` (novo) | reabre o 154 como variante opt-in |
