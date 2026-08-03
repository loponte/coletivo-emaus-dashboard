# Plan 155: Um seletor de período só — 7 / 14 / 30 / Personalizado — em todas as telas com data

> **Executor instructions**: siga passo a passo, rode toda verificação, pare nas
> "STOP conditions". Ao terminar, atualize a linha deste plano em
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat adf6a29..HEAD -- web/app-shared.js web/app-organico.js web/app-anuncios.js web/app-loja.js web/app-gestao.js web/app-painel.js web/index.php web/anuncios.php web/loja.php`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: L
- **Risk**: MED (7 telas trocam de controle ao mesmo tempo)
- **Depends on**: `plans/154-tema-claro-unico.md` (os tokens de cor usados aqui)
- **Category**: dx / tech-debt
- **Planned at**: commit `adf6a29`, 2026-08-03

## Why this matters

O painel tem **sete** seletores de período, escritos sete vezes, com **quatro
vocabulários diferentes**:

| Tela | Presets hoje | Personalizado? |
|---|---|---|
| Orgânico | 7 / 14 / 30 / 60 / 90 | sim (dois campos soltos numa seção) |
| Anúncios | 7 / 14 / 30 / 60 / 90 | sim |
| Loja Integrada | 7 / 14 / 30 / 60 / 90 | sim |
| Gestão › Tráfego × Vendas | 7 / 14 / 30 / 60 / 90 | **não** |
| Gestão › Cupons | 7 / 30 / 90 / Tudo | sim |
| Gestão › Clientes & Vendas | **nenhum** — só dois campos de data | n/a |
| Processos (`painel.php`) | Hoje / 7 / 30 | sim |

Quem usa o painel aprende o controle numa tela e não o reconhece na seguinte. Em
Clientes & Vendas nem existe atalho: para ver "os últimos 30 dias" é preciso
digitar duas datas. E cada implementação repete a mesma lógica de estado ativo,
guarda de corrida e formatação — sete vezes, com sete bugs possíveis.

O operador pediu: **7 / 14 / 30 / Personalizado, em toda aba que tem data**.
Depois deste plano existe um componente só, em `app-shared.js`, e as sete telas o
consomem.

## O fato técnico que decide o desenho

"Personalizado" **não quer dizer a mesma coisa em toda tela**, e o componente
precisa carregar essa diferença sem mentir:

- **Telas de janela pré-computada** (Orgânico, Anúncios, Loja, Tráfego×Vendas):
  os números vêm de um JSON gerado pelo collector com as janelas **fixas**
  `7d/14d/30d/60d/90d` (`DATA.windows`, `ADS.windows`, `LOJA.windows`,
  `GA4.windows`). Um intervalo arbitrário **não existe** nesses JSONs. O que as
  três primeiras já fazem hoje — e está certo — é recortar da **série diária** só
  o que é somável (investimento, CTR, gráfico) e deixar o resto na janela
  selecionada, avisando na tela. Ver `app-anuncios.js:183-223`, que monta
  exatamente esse aviso. **O componente tem de preservar esse comportamento.**
- **Telas de endpoint** (Cupons, Clientes & Vendas, Processos): o `de`/`ate` vai
  para o servidor e o recorte é exato.

Por isso o componente recebe um `modo`: `'exato'` ou `'aproximado'`. No segundo,
ele mesmo desenha a linha de ressalva — a tela não precisa lembrar.

## Os presets: 7 / 14 / 30 / Personalizado, e só

**DECISÃO DO OPERADOR, 2026-08-03** (reafirmada depois de eu levantar a ressalva
abaixo): o conjunto é **exatamente** `7 dias · 14 dias · 30 dias · Personalizado`
em **todas** as telas. Sem `60d`, sem `90d`, sem `Tudo`.

O que se perde, e por que está tudo bem:

- **`90d` no Tráfego × Vendas** — a janela continua existindo no `ga4.json` (o
  collector não muda), só deixa de ter botão. Se a janela de 7 dias vier vazia
  demais (o piso de `MIN_VIEWS = 30` corta muito produto em 7 dias — ver
  `collector/ga4_analyze.py:37`), o caminho é 30 dias, não 90.
- **`Tudo` em Cupons** — cobria 2013 em diante. Continua alcançável pelo
  Personalizado; para não virar adivinhação, **o campo "de" nasce preenchido com
  a data mais antiga disponível** que o endpoint devolve, e há uma dica ao lado.
  Ver o Passo 3.

`Personalizado` abre o **calendário nativo** do navegador
(`<input type="date">`) — pedido explícito do operador ("personalizado para
selecionar no calendário"). É calendário de verdade, acessível, com teclado, sem
uma linha de JS de widget. Se um dia o operador quiser o *visual* do kit de
referência, isso é um componente próprio e um custo próprio — não confunda as
duas coisas.

Como o componente aceita `extras`, o mecanismo para reintroduzir um preset segue
existindo (é um argumento). Ele simplesmente não é usado por ninguém.

## Current state

### O componente não existe

`web/app-shared.js` tem helpers compartilhados (`sortRows`, `sortableTh`,
`bindSort`, `mkChart`, `frescorBadge`) mas **nenhum** de período. É onde o novo
componente entra — mesmo arquivo, mesmo estilo (funções soltas, sem classe, sem
módulo).

### As sete implementações atuais

**1. Orgânico** — chips no HTML, em dois lugares (`web/index.php:74-80` desktop,
`:105-111` mobile):
```html
<div class="hidden lg:inline-flex glass rounded-xl p-1 shrink-0" role="tablist" aria-label="Período">
  <button data-window="7d"  class="period-btn cursor-pointer px-3 py-1.5 text-sm rounded-lg text-slate-400">7d</button>
  … 14d, 30d, 60d, 90d …
</div>
```
Campos custom em `web/index.php:125-131` (dentro da seção "Visão geral", com o
rótulo "ou intervalo:"). Ligação em `web/app-organico.js:60-70`:
```js
  document.querySelectorAll('.period-btn').forEach((b) =>
    b.addEventListener('click', () => setWindow(b.dataset.window)));
  const apply = $('org-range-apply');
  if (apply) apply.addEventListener('click', () => {
    const de = $('org-de').value, ate = $('org-ate').value;
    if (!de || !ate) { alert('Escolha as duas datas (de e até).'); return; }
    if (de > ate) { alert('A data inicial não pode ser maior que a final.'); return; }
    ORG_RANGE = { de, ate }; applyOrgView();
  });
```
Estado: `WINDOW` e `ORG_RANGE` (`app-organico.js:19-20`).

**2. Anúncios** — mesmos chips em `web/anuncios.php:71-75` e `:99-103`; campos
custom montados em JS (`app-anuncios.js:83-85`); ligação em `:168` e repintura em
`:231`. Estado: `ADS_WINDOW`, `ADS_RANGE` (`app-anuncios.js:22-24`). O aviso
honesto de janela ausente/aproximada está em `app-anuncios.js:214-223`.

**3. Loja Integrada** — chips em `web/loja.php:71-75` e `:98-102`; campos custom
em `app-loja.js:96-98`; ligação em `:256` e `:675-677`. Estado: `LOJA_WINDOW`,
`LOJA_RANGE` (`app-loja.js:33`).

**4. Gestão › Tráfego × Vendas** — `web/app-gestao.js:1218-1219`:
```js
  const winBtns = ['7d', '14d', '30d', '60d', '90d'].filter((k) => wins[k]).map((k) =>
    `<button data-gwin="${k}" class="gwin-btn cursor-pointer px-3 py-1.5 text-xs rounded-lg ${k === GA4_WIN ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${k}</button>`).join('');
```
Ligação em `:1265`. Estado: `GA4_WIN` (`:26`). **Sem** personalizado.

**5. Gestão › Cupons** — `web/app-gestao.js:489-501`:
```js
  const winBtns = [['7', '7d'], ['30', '30d'], ['90', '90d'], ['tudo', 'Tudo'], ['custom', 'Personalizado']].map(([k, label]) =>
    `<button data-cwin="${k}" class="cwin-btn min-h-11 cursor-pointer px-3 text-sm rounded-lg ${k === CUP_JAN ? 'bg-brand-blue text-white' : 'text-slate-400 hover:text-white'}">${label}</button>`).join('');
  const cupRange = CUP_JAN === 'custom' ? `<div …><input type="date" id="cup-de" …> até <input type="date" id="cup-ate" …><button id="cup-go">Aplicar</button></div>` : '';
```
Ligação em `:667-681`. Estado: `CUP_JAN`, `CUP_DE`, `CUP_ATE` (`:214-216`).
Tem **guarda de corrida** em `fetchCupons` (`:447-448`) que compara janela E
datas — preserve-a.

**6. Gestão › Clientes & Vendas** — `web/app-gestao.js:781-794`, um card
"Período" com dois `<input type="date">` e um botão "período completo". Sem
chips. Ligação em `:842-849`. Estado: `CLI_DE`, `CLI_ATE`, `CLI_RANGE`
(`:692-697`). `CLI_RANGE` guarda os limites reais do banco, vindos do 1º fetch.

**7. Processos** — `web/app-painel.js:67` e `:130` (a página ativa), e uma cópia
morta em `web/app-gestao.js:1490-1499` (a aba `processos` está desativada em
`inc/roles.php:47`; ver a nota lá). Presets `Hoje / 7 / 30 / Personalizado`.

### Convenção do repo

Sem build. Vanilla JS, funções soltas em `app-shared.js`, template strings para
HTML, `esc()` obrigatório em qualquer dado interpolado. O padrão de "monta HTML,
depois liga o listener" está em toda parte — siga (ex.: `app-gestao.js:667`).
Alvo de toque ≥ 44px: as implementações novas usam `min-h-11`; as antigas do
Orgânico/Anúncios/Loja não. Use `min-h-11`.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe JS | `for f in web/app-*.js; do node --check "$f" \|\| echo "FALHOU $f"; done` | sem "FALHOU" |
| Sintaxe PHP | `for f in web/*.php; do php -l "$f" >/dev/null \|\| echo "FALHOU $f"; done` | sem "FALHOU" |
| Servidor local | `php -S localhost:8899 -t web` | serve |

## Scope

**In scope**:
- `web/app-shared.js` (adiciona o componente)
- `web/app-organico.js`, `web/app-anuncios.js`, `web/app-loja.js`,
  `web/app-gestao.js`, `web/app-painel.js`
- `web/index.php`, `web/anuncios.php`, `web/loja.php` (remover os chips estáticos)

**Out of scope**:
- `collector/` — as janelas do JSON (`7d/14d/30d/60d/90d`) **não mudam**. Este
  plano só muda quais são oferecidas na tela. Mexer no collector para gerar uma
  janela nova é outro plano, com custo de coleta.
- `web/api/cupons.php`, `web/api/clientes.php`, `web/api/producao.php` — os
  endpoints já aceitam `de`/`ate`; nada a fazer neles.
- `web/ficha.php` e `web/op.php` — os `<input type="date">` de lá são **campos de
  formulário** (data da ficha, data de entrega), não filtro de período. Não toque.
- A aba `processos` dentro de `app-gestao.js` (linhas ~1442-1617) — está
  inalcançável desde 2026-07-21 (`inc/roles.php:47`). Migrar código morto é
  trabalho jogado fora; deixe como está.

## Git workflow

- Branch: `advisor/155-seletor-de-periodo-unico`
- Um commit por passo. Estilo do repo: frase curta em português.
- Sem push/PR sem o operador pedir.

## Steps

### Step 1: Escrever o componente em `app-shared.js`

Acrescente ao fim de `web/app-shared.js` (antes dos helpers de Chart.js, para
manter o arquivo agrupado por assunto):

```js
/* ---------- seletor de período (plano 155) ----------
   UM controle para as 7 telas com data. Antes eram 7 implementações com 4
   vocabulários; quem aprendia numa não reconhecia na seguinte.

   `modo` carrega a diferença que NÃO dá para esconder:
     'exato'       → o de/ate vai pro servidor e o recorte é o que se pediu
                     (Cupons, Clientes & Vendas, Processos).
     'aproximado'  → os números vêm de janelas pré-computadas no JSON do
                     collector (7d/14d/30d/60d/90d). Um intervalo arbitrário só
                     pode ser honrado no que é somável da série diária; o resto
                     segue na janela selecionada. Nesse modo o componente
                     DESENHA a ressalva sozinho — a tela não precisa lembrar.

   Contrato:
     periodoControl(opts) -> string de HTML
     periodoBind(root, opts)   liga os listeners dentro de `root`

   opts = {
     id,                 // prefixo único dos ids internos (ex.: 'ga4')
     valor,              // preset ativo: '7d' | '14d' | '30d' | <extra> | 'custom'
     de, ate,            // 'YYYY-MM-DD' — usados quando valor === 'custom'
     extras,             // [[chave, rótulo]] presets além dos 3 padrão. default []
                         // NINGUÉM passa hoje (operador fixou 7/14/30+custom em
                         // 03/08). O parâmetro fica porque reintroduzir um preset
                         // tem de ser um argumento, não uma edição do componente.
     limpavel,           // true → mostra um ✕ quando há preset ativo, que volta ao
                         // estado SEM filtro de período. Só para telas cujo estado
                         // natural é "tudo" (Clientes & Vendas).
     modo,               // 'exato' (default) | 'aproximado'
     nota,               // texto adicional à direita dos chips (opcional)
     dicaCustom,         // linha sob os campos, no Personalizado (opcional)
     onChange,           // (valor, {de, ate}) => void   — só em periodoBind
   } */
const PERIODO_PADRAO = [['7d', '7 dias'], ['14d', '14 dias'], ['30d', '30 dias']];

function periodoControl(o) {
  const id = o.id;
  const presets = [...PERIODO_PADRAO, ...(o.extras || []), ['custom', 'Personalizado']];
  const chips = presets.map(([k, label]) => {
    const on = k === o.valor;
    return `<button type="button" data-per="${esc(k)}" role="tab" aria-selected="${on}"
      class="per-btn min-h-11 px-3.5 text-sm rounded-lg cursor-pointer transition-colors ${
        on ? 'bg-brand-blue text-white font-medium' : 'text-slate-400 hover:text-white'}">${esc(label)}</button>`;
  }).join('');

  // Campos de data só aparecem no Personalizado. Nasceram fora do fluxo de
  // propósito: um par de <input type=date> sempre visível é ruído em 90% dos usos.
  // ✕ de limpar: só onde o estado natural é "sem filtro" (Clientes & Vendas, cuja
  // base é histórica). Não é um 5º preset — é a saída, e só aparece quando há de
  // onde sair. Sem ele, escolher 30 dias viraria uma porta sem maçaneta.
  const limpar = (o.limpavel && o.valor) ? `<button type="button" data-per=""
    class="per-btn min-h-11 px-3 text-sm rounded-lg cursor-pointer text-slate-400 hover:text-white"
    aria-label="Limpar o filtro de período" title="Limpar o filtro de período">✕</button>` : '';

  const campos = o.valor === 'custom' ? `
    <div class="flex flex-wrap items-center gap-2 mt-2.5">
      <input type="date" id="${id}-de"  value="${esc(o.de || '')}"
             class="min-h-11 bg-ink-700 border border-line rounded-lg px-2.5 text-sm" aria-label="Data inicial">
      <span class="text-slate-500 text-sm">até</span>
      <input type="date" id="${id}-ate" value="${esc(o.ate || '')}"
             class="min-h-11 bg-ink-700 border border-line rounded-lg px-2.5 text-sm" aria-label="Data final">
      <button type="button" id="${id}-go"
              class="min-h-11 px-4 text-sm rounded-lg bg-brand-blue text-white cursor-pointer font-medium">Aplicar</button>
      <span id="${id}-erro" class="text-sm text-brand-red"></span>
    </div>
    ${o.dicaCustom ? `<p class="text-[12px] text-slate-500 mt-1.5">${esc(o.dicaCustom)}</p>` : ''}` : '';

  const ressalva = (o.modo === 'aproximado' && o.valor === 'custom')
    ? `<p class="text-[12px] text-slate-500 mt-2">No intervalo personalizado só o que é somável dia a dia
       (investimento, cliques e o gráfico) segue o recorte exato. Os demais números continuam na
       janela de 30 dias — eles são calculados na coleta, não aqui.</p>` : '';

  return `<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div class="glass inline-flex p-1 rounded-xl gap-1" role="tablist" aria-label="Período">${chips}${limpar}</div>
      ${o.nota ? `<p class="text-[12px] text-slate-500">${esc(o.nota)}</p>` : ''}
    </div>${campos}${ressalva}`;
}

function periodoBind(root, o) {
  if (!root) return;
  const id = o.id;
  root.querySelectorAll('.per-btn').forEach((b) => b.addEventListener('click', () => {
    const v = b.dataset.per;
    // Ir PARA o personalizado só redesenha os campos — não dispara busca com
    // datas em branco. O disparo é o Aplicar. (Mesmo idioma do plano 119.)
    if (v === 'custom' && (!o.de || !o.ate)) { o.onChange('custom', { de: o.de, ate: o.ate }); return; }
    o.onChange(v, { de: o.de, ate: o.ate });
  }));
  const go = document.getElementById(id + '-go');
  if (!go) return;
  go.addEventListener('click', () => {
    const de = document.getElementById(id + '-de').value;
    const ate = document.getElementById(id + '-ate').value;
    const erro = document.getElementById(id + '-erro');
    // Erro na própria linha, nunca alert(): alert() bloqueia a página inteira e,
    // no painel dentro do navegador automatizado, trava a sessão.
    const dizer = (m) => { if (erro) erro.textContent = m; };
    if (!de || !ate) return dizer('Escolha as duas datas.');
    if (de > ate)    return dizer('A data inicial não pode ser maior que a final.');
    dizer('');
    o.onChange('custom', { de, ate });
  });
}
```

**Verify**: `node --check web/app-shared.js` → exit 0
**Verify**: `grep -c "function periodoControl\|function periodoBind" web/app-shared.js` → `2`

### Step 2: Trocar o seletor da Gestão › Tráfego × Vendas

É a tela mais simples (não tem custom hoje) — use-a para validar o componente.

Em `web/app-gestao.js`, dentro de `drawTrafego()`:

1. Apague a montagem de `winBtns` (linhas ~1218-1219).
2. No template de `$('ges-body').innerHTML`, troque o bloco
   `<div class="flex flex-wrap items-center gap-2 mb-3"> … ${winBtns} … </div>`
   (linhas ~1223-1226) por:
   ```js
   <div class="mb-3">${periodoControl({
     id: 'ga4', valor: GA4_WIN, de: GA4_DE, ate: GA4_ATE,
     modo: 'aproximado',
     nota: 'visitas do site (GA4) × vendas da Loja, na janela',
   })}</div>
   ```
3. Declare `let GA4_DE = null, GA4_ATE = null;` junto de `GA4_WIN`
   (`app-gestao.js:26`).
4. Troque a ligação (linha ~1265) por:
   ```js
   periodoBind($('ges-body'), { id: 'ga4', de: GA4_DE, ate: GA4_ATE,
     onChange: (v, r) => { GA4_WIN = v; GA4_DE = r.de; GA4_ATE = r.ate; drawTrafego(); } });
   ```
5. A guarda `if (!wins[GA4_WIN]) GA4_WIN = Object.keys(wins)[0] || '30d';`
   (linha ~1207) precisa **deixar `custom` passar**:
   ```js
   if (GA4_WIN !== 'custom' && !wins[GA4_WIN]) GA4_WIN = '30d';
   const winKey = GA4_WIN === 'custom' ? '30d' : GA4_WIN;   // custom não tem janela própria
   const w = wins[winKey] || {};
   ```
   > Sim: no Tráfego×Vendas o "personalizado" hoje **não recorta nada** — os
   > quadrantes vêm prontos do `ga4.json`. A ressalva do modo `'aproximado'`
   > existe justamente para não mentir sobre isso. Recortar de verdade exige
   > mudar o collector e é outro plano.

**Verify**: `node --check web/app-gestao.js` → exit 0
**Verify (navegador)**: abrir `gestao.php?tab=trafego` → os chips mostram
`7 dias · 14 dias · 30 dias · 90 dias · Personalizado`; clicar em cada um troca
os números; clicar em Personalizado mostra os dois campos + a ressalva; o console
fica sem erro.

### Step 3: Trocar o seletor de Cupons

Em `web/app-gestao.js`, `drawCupons()` (linhas ~476-683):

1. Apague `winBtns` (`:489-490`) e `cupRange` (`:494-501`).
2. No template, troque o card que os continha (`:619-625`) por:
   ```js
   <div class="card rounded-2xl p-4 mb-3">
     ${periodoControl({ id: 'cup', valor: CUP_JAN, modo: 'exato',
       // O 'Tudo' saiu (decisão do operador). Para ele não virar adivinhação, o
       // campo "de" do Personalizado nasce na data mais antiga que o endpoint
       // conhece — d.primeiro_uso quando vier, senão d.de.
       de: CUP_DE || d.primeiro_uso || d.de, ate: CUP_ATE || d.ate,
       dicaCustom: 'Para ver desde o começo, deixe a data inicial como veio — é o primeiro uso de cupom registrado.' })}
     <p class="text-[12px] text-slate-400 mt-2">Cupom não existe nos pedidos importados de planilha (2021 a 04/2026). O ranking cobre 2013–2020 e de 05/04/2026 em diante.</p>
   </div>
   ```
3. **Atenção ao vocabulário do endpoint**: `api/cupons.php` recebe
   `janela=7|30|90|tudo` — **sem o `d`**. O componente emite `'7d'/'14d'/'30d'`.
   Converta na borda, em `fetchCupons()`:
   ```js
   // O componente fala '7d'; o endpoint fala '7' (api/cupons.php). Traduz aqui,
   // na borda — não mude o endpoint: cupons.php é lido por mais de um caminho.
   const janelaApi = jan === 'tudo' ? 'tudo' : String(jan).replace(/d$/, '');
   const qs = (jan === 'custom' && cde && cate)
     ? `de=${encodeURIComponent(cde)}&ate=${encodeURIComponent(cate)}`
     : `janela=${encodeURIComponent(janelaApi)}`;
   ```
   E confirme que `api/cupons.php` aceita `14` — se não aceitar, isso é uma
   STOP condition (ver abaixo).
4. Troque a ligação (`:667-681`) por:
   ```js
   periodoBind($('metas-body'), { id: 'cup', de: CUP_DE, ate: CUP_ATE,
     onChange: (v, r) => {
       CUP_JAN = v; CUP_DE = r.de; CUP_ATE = r.ate;
       if (v === 'custom' && (!r.de || !r.ate)) { drawCupons(); return; }  // só mostra os campos
       fetchCupons();
     } });
   ```
5. **Não mexa** na guarda de corrida de `fetchCupons` (`:447-448`) — ela compara
   janela e datas e continua correta.

**Verify**: `node --check web/app-gestao.js` → exit 0
**Verify**: `grep -n "janela=" web/api/cupons.php` e confirme que `14` cai numa
faixa aceita (não num `switch` fechado em 7/30/90).
**Verify (navegador)**: `gestao.php?tab=metas` → sub-aba Cupons → cada chip
refaz o fetch; Personalizado + Aplicar traz o intervalo; datas invertidas mostram
a mensagem de erro **na linha**, sem `alert()`.

### Step 4: Dar chips ao Clientes & Vendas

Esta é a tela que **ganha** capacidade: hoje não tem atalho nenhum.

Em `web/app-gestao.js`, `renderClientes()` (`:780-856`):

1. Troque o card "Período" (`:782-794`) por:
   ```js
   <div class="card rounded-2xl p-4 mb-3">
     <div class="flex items-center gap-2 mb-2.5">
       <i data-lucide="calendar" class="w-4 h-4 text-brand-blue"></i>
       <h3 class="font-display font-semibold text-white text-sm">Período</h3>
       <span id="cli-range-hint" class="text-[12px] text-slate-500"></span>
     </div>
     <div id="cli-periodo"></div>
   </div>
   ```
2. Declare `let CLI_JAN = '';` junto dos outros estados de cliente (`:692`).
   String vazia = **nenhum** preset ativo = período completo, que é o estado
   inicial correto: a base de clientes é histórica e abrir em 30 dias esconderia
   95% dela sem avisar. É por isso que esta tela — e só ela — usa `limpavel`.
3. Crie `desenhaCliPeriodo()` e chame-a em `renderClientes()` e sempre que
   `CLI_JAN` mudar:
   ```js
   function desenhaCliPeriodo() {
     const box = $('cli-periodo'); if (!box) return;
     box.innerHTML = periodoControl({ id: 'cli', valor: CLI_JAN, limpavel: true, modo: 'exato',
       de: CLI_DE || CLI_RANGE.min, ate: CLI_ATE || CLI_RANGE.max,
       nota: CLI_JAN ? '' : 'mostrando o período completo' });
     periodoBind(box, { id: 'cli', de: CLI_DE, ate: CLI_ATE, onChange: (v, r) => {
       CLI_JAN = v;
       if (!v)                  { CLI_DE = null; CLI_ATE = null; }   // ✕ → período completo
       else if (v === 'custom') { if (!r.de || !r.ate) { desenhaCliPeriodo(); return; } CLI_DE = r.de; CLI_ATE = r.ate; }
       else                     { const n = parseInt(v, 10); const [d1, d2] = ultimosNDias(n); CLI_DE = d1; CLI_ATE = d2; }
       CLI_PAGE = 1; desenhaCliPeriodo(); fetchClientes();
     } });
     if (window.lucide) lucide.createIcons();
   }
   ```
4. Acrescente o helper em `app-shared.js`, junto de `dmy`/`dmd`:
   ```js
   // N dias até HOJE, em America/São_Paulo. Não use new Date(iso) para isto:
   // 'YYYY-MM-DD' é lido como UTC e volta um dia no fuso BR (ver dmy, acima).
   function ultimosNDias(n) {
     const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
     const ate = new Date();
     const de = new Date(); de.setDate(de.getDate() - (n - 1));
     return [iso(de), iso(ate)];
   }
   ```
5. Apague as ligações antigas de `#cli-de`/`#cli-ate`/`#cli-range-reset`
   (`:842-849`), e o preenchimento inicial desses campos em `fetchClientes`
   (`:745-750`) passa a só guardar `CLI_RANGE`:
   ```js
   if (CLI_RANGE.min == null && j.range) { CLI_RANGE = j.range; desenhaCliPeriodo(); }
   ```

**Verify**: `node --check web/app-gestao.js` → exit 0
**Verify (navegador)**: `gestao.php?tab=clientes` → chips aparecem, "Período
completo" começa ativo, "30 dias" reduz a contagem em `#cli-count`, Personalizado
funciona, e a **paginação volta pra página 1** a cada troca.

### Step 5: Trocar Orgânico, Anúncios e Loja Integrada

As três seguem o mesmo molde. Para cada par (`index.php` + `app-organico.js`),
(`anuncios.php` + `app-anuncios.js`), (`loja.php` + `app-loja.js`):

1. No `.php`: apague os **dois** blocos de `.period-btn` (desktop e mobile) e, no
   `index.php`, também o bloco "ou intervalo:" com `#org-de`/`#org-ate`
   (`:125-131`). Deixe no lugar do bloco desktop um contêiner vazio:
   ```html
   <div id="periodo" class="hidden lg:block shrink-0"></div>
   ```
   e, no lugar do mobile:
   ```html
   <div id="periodo-mobile" class="lg:hidden w-full px-4 pb-3"></div>
   ```
2. No `app-*.js`, no boot (depois de `bindShellControls()`), monte nos dois
   contêineres e ligue nos dois:
   ```js
   function desenhaPeriodo() {
     const html = periodoControl({ id: 'per', valor: WINDOW,
       de: (ORG_RANGE || {}).de, ate: (ORG_RANGE || {}).ate, modo: 'aproximado' });
     ['periodo', 'periodo-mobile'].forEach((cid) => {
       const box = $(cid); if (!box) return;
       box.innerHTML = html;
       periodoBind(box, { id: 'per', de: (ORG_RANGE || {}).de, ate: (ORG_RANGE || {}).ate,
         onChange: (v, r) => {
           if (v === 'custom') {
             if (!r.de || !r.ate) { desenhaPeriodo(); return; }
             ORG_RANGE = { de: r.de, ate: r.ate }; WINDOW = 'custom'; applyOrgView();
           } else { ORG_RANGE = null; setWindow(v); }
           desenhaPeriodo();
         } });
     });
   }
   ```
   > **Ids duplicados**: o mesmo `id: 'per'` em dois contêineres gera dois
   > `#per-de` no DOM. Só um deles está visível por vez (`hidden lg:block` /
   > `lg:hidden`), mas `document.getElementById` sempre pega o primeiro. Use
   > `id: 'per'` no desktop e `id: 'perm'` no mobile — passe o id como parâmetro
   > da função. **Não deixe id repetido.**
3. Troque as variáveis conforme a tela: `WINDOW`/`ORG_RANGE`/`applyOrgView` no
   Orgânico; `ADS_WINDOW`/`ADS_RANGE`/`render` no Anúncios;
   `LOJA_WINDOW`/`LOJA_RANGE`/`renderWindow` na Loja. Confirme o nome real da
   função de re-render lendo o arquivo antes de escrever.
4. **Preserve o aviso de janela ausente** de `app-anuncios.js:214-223`. Ele diz a
   verdade sobre uma janela que a Meta não coletou (`60d` não é preset da Meta —
   ver `janelas_falhas`) e continua necessário mesmo com `60d` fora dos chips:
   uma coleta antiga pode ter salvo `90d` vazio.

**Verify**: `for f in web/app-*.js; do node --check "$f" || echo F; done` → vazio
**Verify**: `grep -rn "period-btn\|org-range-apply\|org-de\|ads-de\|loja-de" web/*.php web/app-*.js` → sem resultado
**Verify (navegador)**: nas três páginas, no desktop **e** com a janela estreita
(< 1024px), trocar cada preset muda os KPIs; Personalizado mostra a ressalva;
console limpo.

### Step 6: Trocar o Processos

Em `web/app-painel.js`, substitua a montagem de `.pwin-btn` (`:67`) e a ligação
(`:130`) pelo componente, com `modo: 'exato'` e **sem `extras`**. A conversão de
preset → `{de, ate}` já existe em `procRange()`/equivalente; reuse-a em vez de
reescrever, passando por `ultimosNDias` quando o preset for `'7d'/'14d'/'30d'`.

> "Hoje" sai junto com os outros extras (decisão do operador). Continua a um
> Personalizado de distância com a mesma data nos dois campos. Se o chão de
> fábrica reclamar — é a tela deles, usada todo dia —, devolver é passar
> `extras: [['hoje', 'Hoje']]` aqui e mapear em `procRange()`.

**Verify**: `node --check web/app-painel.js` → exit 0
**Verify (navegador)**: `painel.php` → chips `Hoje · 7 dias · 14 dias · 30 dias ·
Personalizado`; os cards de etapa mudam a cada troca.

### Step 7: Varredura final

**Verify**: `grep -rn "data-window\|data-gwin\|data-cwin\|data-pwin\|period-btn\|gwin-btn\|cwin-btn\|pwin-btn" web/ | grep -v "app-gestao.js:14[4-9][0-9]\|app-gestao.js:15[0-9][0-9]\|app-gestao.js:16[0-1][0-9]"` → sem resultado
> (o filtro exclui a aba `processos` morta dentro de `app-gestao.js`, que está
> declarada fora de escopo)

## Test plan

Sem suíte de front no repo. A rede é:

1. `node --check` em todos os `app-*.js` e `php -l` nos `.php` tocados.
2. `grep` das classes/ids mortos (Passo 7).
3. **Navegador, nas 7 telas**, com esta matriz — registre no PR:

| Tela | 7 dias | 14 dias | 30 dias | Personalizado (calendário abre) | Erro de data |
|---|---|---|---|---|---|
| Orgânico | | | | | |
| Anúncios | | | | | |
| Loja Integrada | | | | | |
| Gestão › Tráfego | | | | | |
| Gestão › Cupons | | | | | |
| Gestão › Clientes (+ ✕ volta ao completo) | | | | | |
| Processos | | | | | |

Para cada célula: o número na tela **mudou** ao clicar, e o console ficou limpo.
"Erro de data" = pôr data inicial > final e confirmar a mensagem na linha.

## Done criteria

- [ ] `for f in web/app-*.js; do node --check "$f" || echo F; done` → vazio
- [ ] `for f in web/*.php; do php -l "$f" >/dev/null || echo F; done` → vazio
- [ ] `grep -rn "period-btn\|gwin-btn\|cwin-btn"` (fora da aba processos morta) → sem resultado
- [ ] `grep -rn "alert(" web/app-organico.js` → sem resultado (o `alert` de data inválida saiu)
- [ ] Nenhum `id` duplicado no DOM: abra cada página e rode no console
      `new Set([...document.querySelectorAll('[id]')].map(e=>e.id)).size === document.querySelectorAll('[id]').length` → `true`
- [ ] Matriz do "Test plan" preenchida no PR, 7 telas
- [ ] `grep -n "extras:" web/app-*.js` → **sem resultado** (ninguém passa preset extra)
- [ ] `grep -rn "60d\|'90d'\|'tudo'\|'hoje'" web/app-gestao.js web/app-painel.js` →
      só ocorrências que leem o JSON (`wins['90d']`), nenhuma que desenhe botão
- [ ] `git status` sem arquivo fora do escopo
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- `api/cupons.php` **não** aceitar `janela=14` (ex.: tem um `switch` fechado em
  7/30/90). O plano assume que aceita; se não, é mudança de endpoint e precisa
  ser decidida, não improvisada.
- Alguma tela de janela pré-computada tiver um caminho onde o intervalo
  personalizado **altera silenciosamente** um número que não é somável (receita
  total, ticket médio). Isso é mentira na tela: reporte qual número e qual tela.
- Você precisar mexer em `collector/` para fazer um preset funcionar.
- O trecho de "Current state" não bater com o arquivo.
- Depois do Passo 5, alguma página ficar com `id` duplicado — significa que o
  desktop e o mobile receberam o mesmo prefixo. Corrija (dois prefixos) e siga.

## Maintenance notes

- **Ponto único de mudança**: para acrescentar/remover um preset global, mexa em
  `PERIODO_PADRAO` (`app-shared.js`). Presets de uma tela só vão em `extras` —
  se um `extras` começar a se repetir em 3 telas, ele quer virar padrão.
- **O que o revisor deve olhar**: (1) que o modo `'aproximado'` está em todas as
  telas que leem `*.windows` do JSON, e só nelas; (2) que nenhuma tela ficou com
  `id` repetido entre desktop e mobile; (3) que a guarda de corrida de
  `fetchCupons` e o `CLI_FETCH_SEQ` de `fetchClientes` continuam intactos — o
  componente troca o controle, não a disciplina de concorrência.
- **Adiado de propósito**: fazer o intervalo personalizado recortar de verdade no
  Tráfego × Vendas. Exige o `ga4.json` guardar a série diária por produto, o que
  muda o collector e o tamanho do arquivo. Enquanto não muda, a ressalva do modo
  `'aproximado'` é o que mantém a tela honesta.
- **A aba `processos` morta** em `app-gestao.js` ficou para trás com o
  vocabulário antigo. Se algum dia for reativada (`inc/roles.php:47`), migre-a
  para o componente antes de religar.
