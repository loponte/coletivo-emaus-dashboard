# Plan 057: Tráfego×Vendas — seções ancoradas + seção "O que fazer" com sugestões automáticas

> **Executor instructions**: Siga passo a passo, rode cada verificação e confirme
> o resultado antes de avançar. Em qualquer "STOP condition", pare e reporte —
> não improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat de7ae3e..HEAD -- web/app-gestao.js`
> Se `web/app-gestao.js` mudou desde `de7ae3e`, confira os trechos de "Estado
> atual" contra o código vivo. Se o **Plano 056** já rodou, a `<tr>` de detalhe da
> tabela "Todos os produtos" estará **sem** `border-line/20` (ou escondida
> inteira) — isso é esperado; **preserve** essa correção ao reestruturar.

## Status

- **Priority**: P1 (pedido central do operador 2026-07-07)
- **Effort**: M
- **Risk**: MED (reescreve o corpo do `drawTrafego`; muitos detalhes visuais)
- **Depends on**: 056 (mesmo `drawTrafego`; rode 056 → 057). Coordene com 058 (que
  toca a mesma função) — não execute em paralelo.
- **Category**: feature
- **Planned at**: commit `de7ae3e`, 2026-07-07

## Why this matters

O operador quer que a aba **Tráfego × Vendas** deixe de ser um monte solto e vire
duas seções claras (2026-07-07): *"terão duas seções, uma das conversões e a
outra que fica abaixo com uma âncora, e pode deixar essa parte aberta, e quando
clicar ela fecha, pois abaixo dela vamos adicionar mais coisa."* E quer que o
painel **sugira o que fazer**: *"tem muita visualização e pouca compra, pode ser
estoque baixo, sem estoque ou talvez preço muito alto… sugerir promoções para os
estoques altos que têm mais visualizações e pouca saída, ver os gaps de estoque
que precisamos repor."*

**Decisão de produto (confirmada com o operador 2026-07-07):**
1. Layout: **Conversões** (os dois quadrantes) no topo; **"O que fazer"** como
   seção recolhível **aberta por padrão** logo abaixo; **"Todos os produtos"**
   (tabela) por último.
2. As sugestões são **regras automáticas calculadas no front** a partir do
   cruzamento tráfego × vendas × estoque que já vem no dado — **sem IA, sem custo**,
   sempre frescas e funcionando também no modo intervalo custom. (Texto gerado por
   Claude fica como evolução futura — ver Maintenance notes.)

## Estado atual

O dado já tem tudo que a regra precisa. Cada linha do cross (tanto no modo janela
quanto no modo intervalo) carrega: `nome`, `page`, `views`, `sold`, `conv_rate`,
`estoque`, `quadrante`, `score_revisar`, `cats`.

- `web/app-gestao.js` — `drawTrafego()` monta `$('ges-body').innerHTML` (por volta
  das linhas 331-367). A ordem hoje é: **controles** (período/intervalo/categorias)
  → **grid de 2 quadrantes** → **`<details>` "Todos os produtos"** → nota final.
  O grid dos quadrantes (linhas ~348-359):

  ```js
  <div class="grid md:grid-cols-2 gap-3">
    <div class="card rounded-2xl p-4 min-w-0">
      … "Muito visto, pouco vendido" … ${mv.map(...)} …
    </div>
    <div class="card rounded-2xl p-4 min-w-0">
      … "Converte bem, pouco visto" … ${bc.map(...)} …
    </div>
  </div>
  ```

  E, logo depois, a tabela recolhível:

  ```js
  <details class="card rounded-2xl p-4 mt-3">
    <summary class="cursor-pointer text-sm text-slate-300">Todos os produtos com tráfego (${cross.length}) · por visitas</summary>
    … tabela …
  </details>
  ```

- Variáveis já disponíveis dentro do `drawTrafego` no ponto do render:
  `mv` (quadrante "muito visto/pouco vendido", já filtrado por categoria),
  `bc` (quadrante "converte bem"), `cross` (todo o cross filtrado por categoria).
  **Use `cross` para as sugestões** — ele respeita a janela/intervalo e a
  categoria selecionada.

- Paleta `C` (de `app-shared.js`): `C.red`, `C.amber`, `C.blue`, `C.green`,
  `C.slate` — use nos ícones/acentos.
- Helpers já existentes: `nBR(n)` (número pt-BR), `esc(s)`, `LOJA_URL` (base da
  loja, com `www`), `dmy`. Ícones via Lucide `<i data-lucide="…">` + a chamada
  `lucide.createIcons()` que já roda no fim do `drawTrafego`.

## Comandos que você vai usar

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Servir local | `php -S localhost:8100 -t web` | sobe |

## Suggested executor toolkit

- Verifique com o Playwright MCP (`mcp__playwright__*`) em 1280px e 390px: a
  seção "O que fazer" abre por padrão e fecha ao clicar; sem estouro horizontal
  no mobile. Os planos 048/049/050 validaram o Tráfego×Vendas assim.
- Os dados locais podem estar sem GA4 fresco. O `web/data/ga4.json` já tem `cross`
  com `estoque`/`quadrante` (status `ok`) — suficiente para ver as sugestões
  renderizarem mesmo sem recoletar.

## Scope

**In scope**: `web/app-gestao.js`, `plans/README.md`.

**Out of scope**:
- `collector/*` — **nada** de IA/collector aqui; as sugestões são 100% front.
- Os controles de período/intervalo/categoria (Planos 048/049) — não mexa neles.
- O mecanismo de expandir variações (`toggleTrafVariacoes`) e a correção do
  Plano 056 — **preserve** como estiver.

## Git workflow

- Branch: `advisor/057-trafego-secoes-sugestoes`
- Commit: `feat(gestao): Tráfego×Vendas em seções + "O que fazer" (sugestões por regra)`
- Sem push/PR sem o operador.

## Steps

### Step 1: função de regras `sugestoesTrafego(rows)`

Adicione, logo ANTES de `drawTrafego`, a constante calibrável e a função de
regras. Sem IA — só filtro/ordenação sobre o cross:

```js
// Sugestões automáticas do Tráfego×Vendas (regras, sem IA). Calibrável.
const SUGEST = { estoque_alto: 20, top: 12 };  // "estoque alto" = parado com >= 20 un

function sugestoesTrafego(rows) {
  const est = (r) => (r.estoque == null ? 0 : r.estoque);
  const mv = rows.filter((r) => r.quadrante === 'muito_visto_pouco_vendido');
  // 1) Repor (gap): esgotado + muita visita → a venda trava por falta de estoque
  const repor = rows.filter((r) => est(r) <= 0)
    .sort((a, b) => b.views - a.views).slice(0, SUGEST.top);
  // 2) Promoção: muito visto/pouco vendido COM estoque alto parado → girar
  const promocao = mv.filter((r) => est(r) >= SUGEST.estoque_alto)
    .sort((a, b) => est(b) - est(a)).slice(0, SUGEST.top);
  // 3) Preço/página: muito visto/pouco vendido com estoque normal (baixo/médio)
  const preco = mv.filter((r) => est(r) > 0 && est(r) < SUGEST.estoque_alto)
    .sort((a, b) => (b.score_revisar || 0) - (a.score_revisar || 0)).slice(0, SUGEST.top);
  return { repor, promocao, preco };
}
```

(Os três grupos não se sobrepõem: `repor` exige estoque ≤ 0; `promocao`/`preco`
exigem estoque > 0.)

### Step 2: render de um item e de um bloco de sugestão

Adicione junto (antes de `drawTrafego`) dois helpers de render:

```js
function sugRow(r, i) {
  const url = LOJA_URL + (r.page || '');
  const est = (r.estoque == null) ? ''
    : (r.estoque <= 0 ? '<span class="text-brand-red font-medium">esgotado</span>'
                      : nBR(r.estoque) + ' em estoque');
  return `<div class="flex items-center gap-2 py-1.5 border-b border-line/40 last:border-0">
    <span class="text-[11px] text-slate-500 w-5 text-right tnum shrink-0">${i + 1}</span>
    <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="flex-1 min-w-0 text-sm text-slate-200 hover:text-brand-blue break-words">${esc(r.nome)}</a>
    <span class="text-[11px] text-slate-500 tnum shrink-0 text-right">${nBR(r.views)} visitas · ${nBR(r.sold)} ${r.sold === 1 ? 'venda' : 'vendas'}${est ? ' · ' + est : ''}</span>
  </div>`;
}

function sugBloco(titulo, hint, icone, cor, rows) {
  return `<div class="mb-4 last:mb-0">
    <div class="flex items-center gap-2 mb-0.5"><i data-lucide="${icone}" class="w-4 h-4" style="color:${cor}"></i>
      <h4 class="font-display font-semibold text-white text-sm">${titulo} <span class="text-slate-500 font-normal">(${rows.length})</span></h4></div>
    <p class="text-[11px] text-slate-500 mb-1.5">${hint}</p>
    <div>${rows.length ? rows.map(sugRow).join('') : '<p class="text-sm text-slate-500 py-2">Nada nesta janela.</p>'}</div>
  </div>`;
}
```

### Step 3: reordenar o `innerHTML` do `drawTrafego` em três seções

No `drawTrafego`, no ponto onde hoje começa o `<div class="grid md:grid-cols-2 gap-3">`,
substitua **do grid até (inclusive) o `<details>` "Todos os produtos"** por esta
sequência (Conversões → O que fazer → Todos os produtos):

```js
const sug = sugestoesTrafego(cross);
```

e no template do `innerHTML`, na ordem:

1. **Seção Conversões** — cabeçalho + o grid de quadrantes EXISTENTE (mantenha o
   conteúdo dos dois cards `mv`/`bc` exatamente como está, só adicione o título):

   ```js
   <h3 class="font-display font-semibold text-white text-sm mb-2 flex items-center gap-2"><i data-lucide="repeat" class="w-4 h-4 text-brand-blue"></i>Conversões</h3>
   <div class="grid md:grid-cols-2 gap-3">
     … os dois cards de quadrante, iguais aos de hoje …
   </div>
   ```

2. **Seção "O que fazer"** — `<details open>` (aberta por padrão; fecha ao clicar
   no `<summary>`; espaço reservado embaixo para crescer):

   ```js
   <details open class="card rounded-2xl p-4 mt-3">
     <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
       <i data-lucide="lightbulb" class="w-4 h-4 text-brand-amber"></i>O que fazer
       <span class="text-[11px] text-slate-500 font-normal ml-1">sugestões automáticas · tráfego × vendas × estoque, na janela</span>
     </summary>
     <div class="mt-3">
       ${sugBloco('Repor estoque', 'Muita procura e esgotado — a venda trava por falta de estoque, não por preço.', 'package', C.red, sug.repor)}
       ${sugBloco('Sugerir promoção', 'Estoque alto parado com muita visita e pouca saída — girar com promoção.', 'tag', C.amber, sug.promocao)}
       ${sugBloco('Revisar preço / página', 'Muito visto, pouco vendido, com estoque — provável preço, foto ou página.', 'pencil', C.blue, sug.preco)}
       <!-- espaço p/ crescer: novos blocos de sugestão entram aqui -->
     </div>
   </details>
   ```

3. **Seção "Todos os produtos"** — o `<details>` da tabela EXISTENTE, sem
   alteração de conteúdo (preserve a correção do Plano 056 na `<tr>` de detalhe).

Mantenha a nota final ("Conversão = vendas por 100 visitas…") como está, no fim.

**Verify**: `node --check web/app-gestao.js` → exit 0.

### Step 4: garantir ícones e re-render

Os novos blocos usam `<i data-lucide>`. O `drawTrafego` já chama
`lucide.createIcons()` no fim — nada a adicionar. Como `drawTrafego` re-renderiza
tudo a cada troca de janela/intervalo/categoria, as sugestões recalculam sozinhas.

**Verify (Steps 1-4)**: sirva a página, abra Tráfego × Vendas:
- Ordem visível: **Conversões** (dois quadrantes) → **O que fazer** (aberta) →
  **Todos os produtos** (fechada).
- "O que fazer" mostra os três blocos com contagens; clicar no título **fecha** a
  seção; clicar de novo reabre.
- Trocar de período (7/14/30/60/90) e de categoria recalcula as sugestões.
- Um produto **esgotado com muitas visitas** aparece em **Repor estoque**; um
  **muito visto/pouco vendido com estoque** aparece em **Promoção** ou **Revisar
  preço** conforme o estoque (≥ 20 → promoção; < 20 → preço).
- Mobile (390px): sem estouro horizontal (as métricas à direita quebram/encolhem).

## Test plan

Manual/visual (sem suíte no repo). Casos:
- **Coerência das regras**: escolha um produto que você sabe estar esgotado e com
  tráfego → tem que estar em "Repor estoque", não nos outros dois.
- **Janela**: 7d vs 90d muda as listas (esperado — a base é o cross da janela).
- **Categoria**: selecionar um bucket (ex.: "masculino") filtra as sugestões
  junto com os quadrantes.
- **Intervalo custom**: aplicar um intervalo de datas (recurso do Plano 048) —
  as sugestões continuam aparecendo (o `cross` do modo intervalo também tem
  `estoque`/`quadrante`).
- **Regressão**: os quadrantes e a tabela "Todos os produtos" seguem funcionando
  (expandir variações incluído).

## Done criteria

- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] Três seções na ordem: Conversões → "O que fazer" (aberta) → Todos os produtos
- [ ] "O que fazer" abre por padrão e fecha ao clicar no título (`<details open>`)
- [ ] Blocos "Repor estoque", "Sugerir promoção", "Revisar preço / página" com
      itens plausíveis e contagem
- [ ] Sugestões recalculam ao trocar janela/intervalo/categoria
- [ ] Mobile 390px sem estouro horizontal
- [ ] `git status`: só `web/app-gestao.js` e `plans/README.md` modificados
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte se:

- As variáveis `mv`/`bc`/`cross` não existirem no ponto do render do `drawTrafego`
  (drift — a estrutura mudou desde `de7ae3e`).
- O cross **não** tiver `quadrante`/`estoque` por linha (então a base de dados
  mudou; as regras dependem desses campos — não invente outra fonte).
- A reestruturação exigir tocar o collector ou `toggleTrafVariacoes` — não deveria;
  se parecer necessário, reporte em vez de expandir o escopo.

## Maintenance notes

- `SUGEST.estoque_alto` (20) e `SUGEST.top` (12) são os pontos de calibração —
  ajuste conforme o operador achar as listas curtas/longas demais.
- As regras espelham a lógica que o próprio código já documenta (ver o comentário
  de `estTxt`: "esgotado = falta de estoque, não preço; > 0 = preço/foto"). Se
  essa semântica mudar, revise `sugestoesTrafego`.
- **Evolução deixada de fora (deliberada):** um resumo priorizado escrito pelo
  Claude por cima destas listas. O padrão do projeto para IA é gerar no
  `/painel-atualiza` (Plano 027) e gravar em JSON — seria um plano próprio (novo
  campo em `ga4.json` + render). Ficou fora porque o operador escolheu "regras
  automáticas" para começar (fresco, sem custo, cobre o intervalo custom).
- "Abaixo dela vamos adicionar mais coisa": o `<div class="mt-3">` dentro do
  `<details>` "O que fazer" é o ponto de crescimento — novos blocos de sugestão
  entram ali (marcado com comentário HTML).
