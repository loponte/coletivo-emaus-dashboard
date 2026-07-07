# Plan 056: Tráfego×Vendas — sumir a "linha vazia a mais" ao expandir variações na tabela

> **Executor instructions**: Siga passo a passo, rode cada verificação e confirme
> o resultado antes de avançar. Em qualquer "STOP condition", pare e reporte. Ao
> terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat de7ae3e..HEAD -- web/app-gestao.js`
> Se `web/app-gestao.js` mudou desde `de7ae3e`, confira o trecho de "Estado atual"
> abaixo contra o código vivo. Se a estrutura de DUAS `<tr>` por produto na tabela
> "Todos os produtos" (linha ~364 de `drawTrafego`) não existir mais, é STOP.

## Status

- **Priority**: P2 (bug visual apontado pelo operador 2026-07-07, print anexo)
- **Effort**: S
- **Risk**: LOW
- **Depends on**: idealmente rode ANTES do Plano 057 (que reestrutura o mesmo
  `drawTrafego`); se o 056 já rodou, veja "STOP conditions".
- **Category**: bug
- **Planned at**: commit `de7ae3e`, 2026-07-07

## Why this matters

Na aba **Tráfego × Vendas**, dentro da seção recolhível **"Todos os produtos com
tráfego"** (uma `<table>`), clicar no chevron de um produto para ver o estoque
por variação insere uma **linha horizontal vazia** entre a linha do produto e a
primeira variação (o operador circulou isso no print). É um defeito puramente
visual, mas fica em destaque toda vez que se abre uma variação.

**Causa-raiz** (confirmada por leitura): a tabela renderiza **duas `<tr>` por
produto** — a do produto e uma `<tr>` "de detalhe" que carrega o `<td>` das
variações. Essa segunda `<tr>` tem a classe `border-t border-line/20`. O Tailwind
via CDN aplica `border-collapse: collapse` em toda `<table>` (Preflight), então a
borda dessa `<tr>` é renderizada como uma linha — mesmo quando o `<td>` dentro
dela está `hidden`. Ao abrir, essa borda vira a "faixa" vazia acima da tabela de
variações. A mesma função de expandir usada nos **quadrantes** não tem o bug
porque lá o detalhe é um `<div>` irmão (não uma `<tr>` extra).

## Estado atual

- `web/app-gestao.js` — função `drawTrafego()`. A tabela "Todos os produtos" é
  montada por um `.map` sobre `cross`; **cada produto gera duas `<tr>`** (por
  volta da linha 364):

  ```js
  <tr class="border-t border-line/40">
    <td class="py-1.5 pr-1"><button class="gtraf-exp ..." data-sku="..." data-pid="...">…chevron…</button></td>
    <td class="py-1.5 pr-3"><a …>${esc(r.nome)}</a></td>
    <td …>${nBR(r.views)}</td><td …>${nBR(r.sold)}</td>
    <td …>${r.conv_rate}</td><td …>${… estoque …}</td>
  </tr>
  <tr class="border-t border-line/20">
    <td colspan="6" class="gtraf-detail hidden px-3 pb-2"></td>
  </tr>
  ```

  A `<tr class="border-t border-line/20">` é a culpada.

- `web/app-gestao.js` — `toggleTrafVariacoes(btn)` (por volta da linha 388) é
  quem abre/fecha. Ela acha o alvo assim (NÃO precisa mudar neste plano):

  ```js
  const det = btn.closest('div, td').parentElement.querySelector('.gtraf-detail')
    || btn.closest('tr').nextElementSibling?.querySelector('.gtraf-detail');
  ...
  const open = det.classList.contains('hidden');
  det.classList.toggle('hidden', !open);
  ```

  Ou seja, o `hidden` é alternado no `<td class="gtraf-detail">`, não na `<tr>`.

- Contraste (sem bug): nos quadrantes, `trafItem()` (linha ~193) usa
  `<div class="gtraf-detail hidden mt-2 pl-6"></div>` — um `<div>`, sem `<tr>`
  extra. Não mexa nele.

## Comandos que você vai usar

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Servir local | `php -S localhost:8100 -t web` | sobe |

## Suggested executor toolkit

- Este bug é **visual** — a verificação final precisa de navegador. Use o
  Playwright MCP (`mcp__playwright__*`) para abrir a Gestão, ir na aba
  Tráfego×Vendas, abrir "Todos os produtos com tráfego", clicar num chevron e
  tirar screenshot antes/depois. Expandir variações faz chamadas ao vivo à Loja
  Integrada (proxy) — precisa de sessão logada com papel que leia o proxy
  (admin/loja/social). Se não houver ambiente logado local, veja o helper de dev
  dos planos 048/050 (`web/_devlogin.php`, se existir).

## Scope

**In scope**: `web/app-gestao.js`, `plans/README.md`.

**Out of scope**: `toggleTrafVariacoes` e o `.gtraf-detail` dos **quadrantes**
(`trafItem`); a aba **Produtos** (`drawProdutos`, que usa `<div>` e não tem o
bug); qualquer lógica de dados/estoque.

## Git workflow

- Branch: `advisor/056-fix-linha-extra-variacoes`
- Commit: `fix(gestao): remove linha vazia extra ao expandir variações no Tráfego×Vendas`
- Sem push/PR sem o operador.

## Steps

### Step 1: remover a borda da `<tr>` de detalhe (correção mínima)

Na tabela "Todos os produtos" (dentro de `drawTrafego`), troque a classe da
`<tr>` de detalhe de `border-t border-line/20` para **sem borda**:

```js
// antes:
<tr class="border-t border-line/20"><td colspan="6" class="gtraf-detail hidden px-3 pb-2"></td></tr>
// depois:
<tr><td colspan="6" class="gtraf-detail hidden px-3 pb-2"></td></tr>
```

Assim, quando fechada, a `<tr>` (com o único `<td>` em `display:none`) não deixa
marca; quando aberta, o conteúdo das variações cola na linha do produto sem a
faixa vazia. A tabela `varTableRO` interna já tem suas próprias bordas por linha.

**Verify**: `node --check web/app-gestao.js` → exit 0.
`grep -n 'border-line/20' web/app-gestao.js` → sem saída (era o único uso;
confirme com o grep antes/depois que você removeu o certo).

### Step 2: verificação visual — abrir e conferir

Sirva a página, abra Tráfego × Vendas → "Todos os produtos com tráfego" →
clique no chevron de um produto que tenha variações (ex.: uma camiseta com
grade P/M/G/GG). Confira: **não há mais uma linha/faixa vazia** entre a linha do
produto e a primeira variação; a tabela de tamanhos aparece encostada, e o total
fecha no rodapé. Feche e reabra: o comportamento se mantém.

**Verify**: screenshot pós-clique mostrando o produto seguido direto das
variações, **sem** faixa vazia intermediária.

### Step 3 (só se a faixa persistir): esconder a `<tr>` inteira

Se, após o Step 1, ainda houver uma linha/espaço vazio ao expandir, aplique a
correção robusta — esconder a **`<tr>` inteira** quando fechada, em vez de só o
`<td>`:

1. No render da tabela, dê à `<tr>` de detalhe uma classe marcadora e mova o
   estado inicial `hidden` para a `<tr>`:

   ```js
   <tr class="gtraf-detail-row hidden"><td colspan="6" class="gtraf-detail px-3 pb-3"></td></tr>
   ```

2. Em `toggleTrafVariacoes`, alterne o `hidden` na `<tr>` quando o detalhe for de
   tabela (mantendo o comportamento dos quadrantes, que continuam `<div>`):

   ```js
   const box = det.closest('tr.gtraf-detail-row') || det; // tabela: a <tr>; quadrante: o próprio div
   const open = box.classList.contains('hidden');
   box.classList.toggle('hidden', !open);
   ```

   (O resto da função — `det.innerHTML`, `det.dataset.loaded`, o carregamento das
   variações — continua usando `det`. Só a classe `hidden` passa para `box`.)

**Verify**: repita o Step 2; a faixa some.

## Test plan

Manual/visual (não há suíte automatizada no repo):
- Caso do bug: expandir um produto com variações na tabela "Todos os produtos" →
  sem linha vazia extra.
- Regressão 1: os **quadrantes** ("muito visto/pouco vendido" e "converte bem/
  pouco visto") ainda expandem variações normalmente (não foram tocados).
- Regressão 2: abrir → fechar → reabrir o mesmo produto na tabela mantém o cache
  (`TRAF_VARS`) e não duplica linhas.

## Done criteria

- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `grep -n 'border-line/20' web/app-gestao.js` → sem saída
- [ ] Visual: expandir variações na tabela "Todos os produtos" **não** cria linha vazia
- [ ] Quadrantes ainda expandem variações (regressão OK)
- [ ] `git status`: só `web/app-gestao.js` e `plans/README.md` modificados
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte se:

- A tabela "Todos os produtos" não usar mais duas `<tr>` por produto (drift —
  provavelmente o **Plano 057 já rodou** e reestruturou o Tráfego). Nesse caso,
  o fix pode já estar embutido; verifique visualmente e, se a faixa ainda existir,
  ache onde a `<tr>`/`<div>` de detalhe é montada na versão nova e aplique a
  mesma ideia (remover a borda / esconder o container inteiro).
- Após o Step 1 **e** o Step 3 a faixa ainda persistir — reporte com screenshot;
  pode haver outra fonte (ex.: margem no `varTableRO`).

## Maintenance notes

- Regra geral: em `<table>` com `border-collapse: collapse`, uma `<tr>` "de
  detalhe" com `border-t` deixa marca mesmo com o `<td>` oculto. Prefira esconder
  a `<tr>` inteira (Step 3) a esconder só a célula.
- Revisor: confirmar que os quadrantes (que usam `<div>`) continuaram intactos —
  a mudança é só na tabela.
- Se o Plano 057 for executado depois deste, ele **deve preservar** esta correção
  ao reorganizar a seção "Todos os produtos" (a `<tr>` de detalhe fica sem borda /
  ou escondida inteira).
