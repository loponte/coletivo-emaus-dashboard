# Plano 217: no Tráfego×Vendas, as categorias encolhem e a tabela de produtos aparece aberta, ordenável

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/app-gestao.js`
> Se `web/app-gestao.js` mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se não
> baterem, trate como STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

O operador relatou: "clico em Masculino, clico em Básicas, ele cria o filtro
mas não aparece nada, só o texto pequeno do produto de maior conversão".

**Isso não é falta de funcionalidade — é uma aba fechada.** A tabela com todos
os produtos JÁ existe, JÁ tem as colunas certas (Produto, Visitas, Vendas,
Conv%, Estoque) e JÁ é filtrada pela categoria clicada. Ela está dentro de um
`<details>` **sem o atributo `open`** (`web/app-gestao.js:1183`), colapsada no
rodapé da tela, embaixo de dois cards que ficam vazios justamente quando a
subcategoria é pequena.

Quando o operador clica em "Básicas" (2 produtos), acontece isto:
- os cards "Muito visto, pouco vendido" e "Converte bem, pouco visto" mostram
  "Nada nesta janela" — são listas **curadas por regra**, não a lista completa;
- a tabela completa com os 2 produtos **é renderizada**, mas fica escondida;
- sobra só a linha "melhor conversão aqui: …", que é o `campeao(n)`.

Este plano faz três coisas que o operador pediu e que se resolvem juntas:
1. **Categorias passam a nascer encolhidas**, mostrando as conversões de cara;
2. **A tabela de produtos passa a nascer aberta**, logo abaixo das categorias;
3. **A tabela ganha ordenação clicável** em Visitas, Vendas, Conv% e Estoque.

E de quebra corrige a fonte: o `<th>` dessa tabela não declara peso, então
herda o `bold` padrão do navegador — é o "lá está em bold" do print.

## Estado atual

Arquivo único: **`web/app-gestao.js`** — página Gestão, aba Tráfego×Vendas.
A função que desenha tudo é `drawTrafego()`, que começa na linha 1041 e vai
até a linha 1207.

### 1. O bloco "Categorias" — hoje sempre aberto, sem casca de acordeão

`web/app-gestao.js:1143-1157` (dentro do template literal de `ges-body`):

```js
    ${raizes.length ? `
    <div class="flex items-center gap-2 mb-2">
      <i data-lucide="folder-tree" class="w-4 h-4 text-brand-blue"></i>
      <h3 class="font-display font-semibold text-white text-sm">Categorias</h3>
      <span class="text-[12px] text-slate-500">clique para abrir as subcategorias</span>
      ${GA4_CAT ? `<button id="gtraf-cat-clear" class="ml-auto min-h-11 px-3 text-sm rounded-lg text-slate-400 hover:text-white cursor-pointer">Limpar filtro: ${esc(nomeDe(GA4_CAT))}</button>` : ''}
    </div>
    <div class="space-y-2 mb-2" id="gtraf-cats">${raizes.map(blocoRaiz).join('')}</div>
    <p class="text-[12px] text-slate-500 mb-4">
      Um produto pode estar em várias categorias ao mesmo tempo — uma camiseta oversized masculina em promoção
      conta em Masculino, Camisetas e Outlet. Por isso a soma das categorias supera o total de
      <b>${nBR((w.soma_supera_total || {}).produtos_no_cross || cross.length)}</b> produtos com tráfego.
      A conversão aparece nas subcategorias, onde é comparável: a da categoria-mãe é a média de tudo que está dentro dela.
      Só entram produtos com pelo menos 30 visitas na janela.
    </p>` : ''}
```

### 2. A tabela "Todos os produtos com tráfego" — hoje FECHADA e no rodapé

`web/app-gestao.js:1183-1189`. Note o `<details>` **sem `open`** (compare com
a linha 1171, que tem `<details open>`):

```js
    <details class="card rounded-2xl p-4 mt-3">
      <summary class="cursor-pointer text-sm text-slate-300">Todos os produtos com tráfego (${cross.length}) · por visitas</summary>
      <div class="mt-3 overflow-x-auto"><table class="w-full text-sm min-w-[640px]">
        <thead><tr class="text-left text-[11px] uppercase tracking-wider text-slate-500"><th class="py-1 pr-3"></th><th class="py-1 pr-3">Produto</th><th class="py-1 pr-3 text-right">Visitas</th><th class="py-1 pr-3 text-right">Vendas</th><th class="py-1 pr-3 text-right">Conv%</th><th class="py-1 pr-3 text-right">Estoque</th></tr></thead>
        <tbody>${cross.map((r) => `<tr class="border-t border-line/40">…</tr>`).join('')}</tbody>
      </table></div>
    </details>
```

(O `<tbody>` real está numa única linha muito longa — a 1187. Você vai
reescrevê-la; leia-a inteira no arquivo antes de editar.)

### 3. Como o filtro de categoria já chega na tabela

`web/app-gestao.js:1087-1090` — `cross` **já vem filtrado** pela categoria:

```js
  const inCat = (r) => !GA4_CAT || (r.cat_ids || []).includes(GA4_CAT) || (r.cats || []).includes(GA4_CAT);
  const mv = (w.muito_visto_pouco_vendido || []).filter(inCat);
  const bc = (w.boa_conversao_pouca_visibilidade || []).filter(inCat);
  const cross = (w.cross || []).filter(inCat);
```

Ou seja: **não há nada a consertar na filtragem**. Ela funciona. Só está
invisível.

### 4. Os dados que a tabela usa (já existem, não invente campo)

Fonte: `web/data/ga4.json` → `windows['30d'].cross`, 199 itens. Cada item tem
exatamente estas chaves (medido no arquivo real):

`ativo`, `cat_ids`, `cats`, `cats_fonte`, `conv_rate`, `estoque`, `nome`,
`page`, `pc`, `produto_id`, `pv`, `quadrante`, `receita`, `score_impulsionar`,
`score_revisar`, `sku`, `sold`, `views`

Mapeamento para as colunas: Visitas = `views`, Vendas = `sold`,
Conv% = `conv_rate`, Estoque = `estoque`.

### 5. O helper de ordenação que você DEVE reusar (não escreva outro)

Já existe em `web/app-shared.js:213-239`, e `app-shared.js` já é carregado por
`web/gestao.php`. São três funções:

```js
function sortRows(rows, state, accessors) {          // :213
  if (!state.key) return rows;
  const get = accessors[state.key] || ((r) => r[state.key]);
  return [...rows].sort((a, b) => {
    const va = get(a), vb = get(b);
    const na = typeof va === 'number', nb = typeof vb === 'number';
    const cmp = (na && nb) ? (va - vb)
      : String(va ?? '').localeCompare(String(vb ?? ''), 'pt-BR', { numeric: true });
    return cmp * state.dir;
  });
}
function sortableTh(label, key, state) {             // :225
  const active = state.key === key;
  const arrow = active ? (state.dir === -1 ? ' ↓' : ' ↑') : '';
  return `<th class="pb-2 pr-4 font-medium cursor-pointer select-none hover:text-white" data-sort="${key}">${esc(label)}${arrow}</th>`;
}
function bindSort(container, state, onChange) {      // :230
  if (!container) return;
  container.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (state.key !== k) { state.key = k; state.dir = -1; }        // 1º clique: decrescente
    else if (state.dir === -1) state.dir = 1;                       // 2º: crescente
    else { state.key = null; state.dir = -1; }                      // 3º: limpa
    onChange();
  }));
}
```

**Decisão do operador (2026-08-12): manter os 3 estados.** Não mude o ciclo
para 2 estados. O 3º clique volta à ordem original, e é assim que a tabela de
Clientes já se comporta.

### 6. O exemplar a copiar: a tabela de Clientes

É a **referência de layout do site** (decisão do operador). Veja
`web/app-gestao.js:762-767`:

```js
    <table class="hidden md:table w-full text-sm min-w-[720px]">
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Tipo</th>
      <th class="pb-2 pr-4 font-medium">Local</th>${sortableTh('Sem comprar', 'dias_sem_comprar', CLI_SORT)}
      ${sortableTh('Última compra', 'ultima_compra', CLI_SORT)}${sortableTh('Pedidos', 'total_pedidos', CLI_SORT)}
      ${sortableTh('Total gasto', 'total_gasto', CLI_SORT)}</tr></thead><tbody>${body}</tbody></table>`;
```

E como ela liga o sort — `web/app-gestao.js:791-793`:

```js
  // bindSort chama onChange a cada clique — redireciona pra buscar no SERVIDOR
  bindSort(tbl, CLI_SORT, () => { CLI_PAGE = 1; fetchClientes(); });
```

⚠️ **Diferença importante para o seu caso**: em Clientes o sort vai ao
servidor porque a lista é paginada. Aqui os 199 produtos já estão **todos na
memória** (`cross`), então o sort é **local**: `sortRows(...)` + redesenhar.
Não crie endpoint nenhum.

### Convenções deste repositório que você deve seguir

- **JS vanilla, sem build, sem framework.** Nada de import/export, nada de npm.
  O arquivo é carregado direto por `<script src>`.
- **Template literals** montam o HTML; `esc()` escapa texto (já existe em
  `app-shared.js`). Use `esc()` em tudo que vem do JSON.
- **`nBR()`** formata número; **`tnum`** é a classe de números tabulares.
- **Comentários em português**, explicando *por quê*, não *o quê* — veja os
  comentários existentes em `drawTrafego` como modelo (ex.: linhas 1132-1135).
- **`lucide.createIcons()`** precisa ser chamado depois de injetar HTML com
  ícones `data-lucide` — já é chamado no fim de `drawTrafego` (linha 1206).

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe do JS | `node --check web/app-gestao.js` | exit 0, sem saída |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |
| Verificação no navegador | abrir `http://127.0.0.1:8080/gestao.php` → aba Tráfego×Vendas | ver passos abaixo |

⚠️ **A verificação no navegador é OBRIGATÓRIA neste repositório.** Já houve
caso de `node --check` passar e a tela quebrar com `ReferenceError` em
produção. `node --check` valida sintaxe, não execução.

## Escopo

**In scope** (único arquivo que você deve modificar):
- `web/app-gestao.js`

**Out of scope** (NÃO toque, mesmo parecendo relacionado):
- `web/api/correlacao.php` e qualquer endpoint — os dados já chegam completos;
  este plano é 100% front-end.
- `collector/ga4_analyze.py` — a estrutura do `ga4.json` não muda.
- `web/app-shared.js` — você **usa** `sortRows`/`sortableTh`/`bindSort`, mas
  **não os altera**. Alterá-los mexeria na tabela de Clientes, que está fora
  deste plano.
- Os dois cards "Muito visto, pouco vendido" e "Converte bem, pouco visto"
  (linhas 1159-1170) — continuam como estão. São listas curadas de propósito.
- O bloco `<details open>` "O que fazer" (linha 1171-1182) — não mexa.
- A lógica de `inCat` (linha 1087) — funciona; mexer nela é como o bug nasce.

## Git workflow

- Branch: `advisor/217-trafego-categorias-e-tabela`
- Commits no estilo do repositório (conventional commits em português). Exemplo
  real do `git log`: `feat(processos): a entrega manda na ordem das fichas`
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: envolver o bloco "Categorias" num `<details>` fechado

Em `web/app-gestao.js:1143-1157`, envolva o bloco inteiro de categorias num
`<details>` **sem `open`**, com um `<summary>` que já mostre o essencial. O
título pedido pelo operador para o acordeão é o nome da seção — mantenha
"Categorias" e deixe a dica de uso no summary.

Forma-alvo (adapte, mantendo o conteúdo interno intacto):

```js
    ${raizes.length ? `
    <details class="card rounded-2xl p-4 mb-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="folder-tree" class="w-4 h-4 text-brand-blue"></i>Categorias
        <span class="text-[11px] text-slate-500 font-normal ml-1">${nBR(raizes.length)} categorias · clique para abrir as subcategorias</span>
        ${GA4_CAT ? `<span class="ml-auto text-[11px] text-brand-blue font-normal">filtrando: ${esc(nomeDe(GA4_CAT))}</span>` : ''}
      </summary>
      <div class="mt-3">
        ${GA4_CAT ? `<button id="gtraf-cat-clear" class="mb-2 min-h-11 px-3 text-sm rounded-lg text-slate-400 hover:text-white cursor-pointer">Limpar filtro: ${esc(nomeDe(GA4_CAT))}</button>` : ''}
        <div class="space-y-2 mb-2" id="gtraf-cats">${raizes.map(blocoRaiz).join('')}</div>
        <p class="text-[12px] text-slate-500">
          … (mantenha o parágrafo explicativo existente, palavra por palavra) …
        </p>
      </div>
    </details>` : ''}
```

⚠️ **Cuidados**:
- O botão `#gtraf-cat-clear` precisa continuar existindo com esse mesmo id — o
  handler da linha 1203-1204 procura por ele. Se o `<details>` estiver fechado
  o botão fica inacessível, por isso o `<summary>` mostra "filtrando: X" como
  aviso visível mesmo fechado.
- **Não remova nem reescreva** o parágrafo explicativo (o que fala de "um
  produto pode estar em várias categorias"). Ele documenta uma decisão medida:
  a soma das categorias supera o total de propósito, e a conversão da mãe é
  média de tudo. Mantenha-o dentro do `<details>`.

**Verify**: `node --check web/app-gestao.js` → exit 0, sem saída.

### 🔴 O estado do acordeão — descoberto na execução (2026-08-12)

**Este passo, como escrito acima, introduz um defeito.** Foi encontrado pelo
executor e a correção está incorporada aqui.

O atributo `open` de um `<details>` é **estado do DOM**. E `drawTrafego()`
reescreve `$('ges-body').innerHTML` **inteiro a cada clique** — em categoria, em
subcategoria, ao ordenar, ao trocar o período. Resultado: o operador abre
Categorias, clica em "Masculino", e o acordeão **fecha**; ele precisa reabrir
para chegar em "Básicas". Ou seja, o plano trocaria um defeito por outro,
justamente no caminho que veio consertar.

Conserto, em três partes:

**(1)** Duas variáveis de estado, junto de `GA4_SORT`:

```js
/* Plano 217: o `open` de um <details> é estado do DOM, e drawTrafego() reescreve o
   innerHTML inteiro a cada clique. Sem guardar aqui, clicar numa categoria fechava o
   acordeão e obrigava a reabri-lo para chegar na subcategoria — justamente o caminho
   "clico em Masculino, clico em Básicas" que este plano veio consertar. */
let GA4_CATS_ABERTO = false;   // Categorias nascem fechadas
let GA4_TAB_ABERTA = true;     // a tabela de produtos nasce aberta
```

**(2)** Emitir o atributo condicionalmente, com id em cada `<details>`:

```js
<details id="gtraf-cats-det" ${GA4_CATS_ABERTO ? 'open' : ''} class="card rounded-2xl p-4 mb-3">
<details id="gtraf-tab-det"  ${GA4_TAB_ABERTA  ? 'open' : ''} class="card rounded-2xl p-4 mb-3">
```

**(3)** Listeners de `toggle` no bloco de binds do fim de `drawTrafego`:

```js
const dCats = $('gtraf-cats-det'); if (dCats) dCats.addEventListener('toggle', () => { GA4_CATS_ABERTO = dCats.open; });
const dTab  = $('gtraf-tab-det');  if (dTab)  dTab.addEventListener('toggle', () => { GA4_TAB_ABERTA  = dTab.open; });
```

⚠️ **Consequência**: o critério antigo `grep -cF '<details class="card …">'`
deixa de casar, porque agora há `id=` e `${...}` entre `<details` e `class=`.
O "Done criteria" já traz o critério substituto.

### Passo 2: criar o estado de ordenação da tabela de produtos

Perto das outras variáveis de estado do Tráfego (linhas 25-28, onde vivem
`GA4`, `GA4_WIN`, `GA4_CAT`), adicione:

```js
// Plano 217: ordenação LOCAL da tabela "Todos os produtos" — os 199 produtos já
// estão em memória (w.cross), então ordenar não custa request. Mesmo helper e
// mesmo ciclo de 3 cliques da tabela de Clientes (app-shared.js:230).
let GA4_SORT = { key: 'views', dir: -1 };   // nasce por visitas, decrescente — era o padrão do rótulo antigo
```

**Verify**: `grep -n "GA4_SORT" web/app-gestao.js` → pelo menos 1 linha.

### Passo 3: reescrever a tabela — aberta, ordenável e com a fonte padronizada

Substitua o bloco `<details>` da linha 1183-1189 por um `<details open>`,
**movido para logo depois do `</details>` das Categorias** (ou seja, antes do
`<h3>Conversões</h3>` da linha 1158).

Três mudanças no conteúdo:

**(a) Ordenar as linhas antes de desenhar.** Antes do template, calcule:

```js
  /* Plano 217: a tabela é a resposta ao clique numa subcategoria — `cross` já vem
     filtrado por `inCat` (linha 1087). Ela vivia num <details> FECHADO no rodapé, e
     era por isso que clicar em "Básicas" parecia "não mostrar nada": os dois cards
     acima são listas CURADAS e ficam vazios numa subcategoria pequena. */
  const crossOrd = sortRows(cross, GA4_SORT, {
    nome: (r) => String(r.nome || ''),
    views: (r) => Number(r.views) || 0,
    sold: (r) => Number(r.sold) || 0,
    conv_rate: (r) => Number(r.conv_rate) || 0,
    estoque: (r) => Number(r.estoque) || 0,
  });
```

e use `crossOrd` no `.map()` do `<tbody>` no lugar de `cross`.

**(b) Cabeçalho ordenável, com a fonte da tabela de Clientes.** Troque o
`<thead>` por um que use `sortableTh` nas 5 colunas ordenáveis. Note as
correções de estilo: `tracking-wide` (era `tracking-wider`) e `font-medium`
explícito na coluna vazia e na de Produto — sem ele o `<th>` herda o **bold**
padrão do navegador, que é exatamente o que o operador apontou no print.

```js
        <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
          <th class="pb-2 pr-3 font-medium"></th>
          ${sortableTh('Produto', 'nome', GA4_SORT)}
          ${sortableTh('Visitas', 'views', GA4_SORT)}
          ${sortableTh('Vendas', 'sold', GA4_SORT)}
          ${sortableTh('Conv%', 'conv_rate', GA4_SORT)}
          ${sortableTh('Estoque', 'estoque', GA4_SORT)}
        </tr></thead>
```

⚠️ `sortableTh` devolve um `<th>` sem `text-right`. As colunas numéricas
ficarão alinhadas à esquerda no cabeçalho enquanto as células continuam à
direita. **Isso é aceitável e é como a tabela de Clientes funciona** — não
altere `sortableTh` em `app-shared.js` para resolver isso (está fora de escopo
e afetaria Clientes).

**(c) Título do `<summary>` sem a promessa de ordem fixa — e sem prometer
"todos".** O rótulo atual diz "· por visitas", que deixa de ser verdade quando o
usuário ordena por outra coluna.

🔴 **Mas atenção ao que você promete no rótulo.** `cross` **não é** o catálogo
inteiro: o collector aplica um corte de **`min_views: 30`** — só entram produtos
com **pelo menos 30 visitas** na janela. Medido em `web/data/ga4.json`
(2026-08-12): `cortes.min_views = 30`, `cross` tem **199 produtos**, e o de menor
tráfego tem exatamente 30 visitas.

Ou seja: um produto do catálogo com 12 visitas **não aparece nesta tabela** — e
isso é de propósito, porque conversão sobre 12 visitas é ruído. Se o rótulo
disser apenas "Todos os produtos", o operador vai procurar uma peça, não achar,
e concluir que a tela está quebrada. **Mantenha "com tráfego" no rótulo**, que é
o que o texto original já fazia certo:

```js
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="table" class="w-4 h-4 text-brand-blue"></i>Todos os produtos com tráfego
        <span class="text-[11px] text-slate-500 font-normal ml-1">${nBR(crossOrd.length)}${GA4_CAT ? ' em ' + esc(nomeDe(GA4_CAT)) : ''} · a partir de 30 visitas na janela · clique no cabeçalho para ordenar</span>
      </summary>
```

⚠️ O parágrafo explicativo que fica dentro do `<details>` das Categorias (Passo 1)
já diz "Só entram produtos com pelo menos 30 visitas na janela" — mas com as
Categorias **fechadas** ele deixa de estar à vista. Por isso a ressalva precisa
aparecer também aqui, no subtítulo desta tabela.

**Verify**: `node --check web/app-gestao.js` → exit 0.

### Passo 4: ligar o clique do cabeçalho

No bloco de binds no fim de `drawTrafego` (perto da linha 1205, onde já está
`document.querySelectorAll('.gtraf-exp')…`), acrescente:

```js
  // Ordenação local: só redesenha. Diferente de Clientes (app-gestao.js:793), que
  // refaz a busca no servidor porque lá a lista é paginada.
  bindSort($('gtraf-tab'), GA4_SORT, () => drawTrafego());
```

Para isso, dê o id `gtraf-tab` à `<table>` da tabela de produtos (a `bindSort`
procura `th[data-sort]` dentro do container que você passar).

**Verify**: `grep -n "gtraf-tab" web/app-gestao.js` → pelo menos 2 linhas (a
`<table id=...>` e o `bindSort`).

### Passo 5: verificar no navegador (obrigatório)

1. Suba: `php -S 127.0.0.1:8080 -t web`
2. Abra `http://127.0.0.1:8080/gestao.php` e vá na aba **Tráfego×Vendas**.
3. Confirme, na ordem:
   - [ ] A seção **Categorias nasce FECHADA**, e as conversões das
         subcategorias não estão visíveis até clicar.
   - [ ] A seção **Todos os produtos nasce ABERTA**, logo abaixo de Categorias
         e ACIMA de "Conversões".
   - [ ] A fonte do cabeçalho da tabela de produtos está igual à da tabela de
         Clientes (aba Clientes) — cinza, maiúscula, **sem negrito**.
   - [ ] Clicar em **Visitas** ordena decrescente (seta ↓); clicar de novo
         ordena crescente (seta ↑); clicar a 3ª vez volta ao original (sem seta).
   - [ ] O mesmo vale para **Vendas**, **Conv%** e **Estoque**.
   - [ ] Abrir Categorias → clicar em **Masculino** → clicar em **Básicas**:
         a tabela "Todos os produtos" passa a listar **apenas os produtos de
         Básicas**, e o contador do summary muda para esse número.
   - [ ] O botão "Limpar filtro: Básicas" volta a tabela para todos os produtos.
4. Abra o console do navegador (F12) e confirme: **nenhum erro**.

**Verify**: os 7 checkboxes acima, todos marcados, e console limpo.

## Test plan

Este repositório **não tem teste de DOM** — a cobertura é de API (scripts
`deploy/test-*.sh`) e do collector (`collector/test_*.py`). Este plano é
puramente de front-end e não muda nenhum contrato de API, então **não há teste
automatizado a escrever**.

A verificação é a do Passo 5, no navegador, e ela é obrigatória — não a pule
alegando que `node --check` passou.

Se quiser uma rede de segurança barata, rode os testes que tocam a mesma
página para garantir que nada de API regrediu:

```bash
bash deploy/test-correlacao.sh
```
→ esperado: todos "ok", nenhuma "FALHA".

## Done criteria

Todos devem valer:

- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `grep -c 'id="gtraf-cats-det"' web/app-gestao.js` → **1**, e a linha contém
      `${GA4_CATS_ABERTO ? 'open' : ''}`; e `grep -c "let GA4_CATS_ABERTO = false"`
      → **1** (as categorias nascem fechadas)

      ⚠️ **Critério corrigido em 2026-08-12, durante a execução.** A versão
      anterior era `grep -cF '<details class="card rounded-2xl p-4 mb-3">'` → ≥1,
      e ela virou **impossível** assim que o `<details>` ganhou `id=` e o
      `${... ? 'open' : ''}` entre `<details` e `class=` (ver a seção "O estado
      do acordeão" no Passo 1). Não existe ordem de atributos que preserve
      aquele literal e ainda tenha id. O executor reportou em vez de contornar —
      que é o comportamento certo; um critério insatisfazível deve ser
      denunciado, nunca "resolvido" mudando o código para casar com a string.
- [ ] `grep -o 'sortableTh(' web/app-gestao.js | wc -l` → **9** (eram 4 em Clientes + 5 novos)
      ⚠️ conte com `grep -o | wc -l`, **não** com `grep -c`: `grep -c` conta
      LINHAS, e a linha 766 tem duas chamadas na mesma linha. Hoje, antes da
      mudança, o valor é 4.
- [ ] `grep -n "GA4_SORT" web/app-gestao.js` → ≥ 3 linhas (declaração, sortRows, bindSort)
- [ ] `grep -c "tracking-wider" web/app-gestao.js` → **2**
      ⚠️ **não** deve ser 0. Hoje são 3 ocorrências: a da linha 1186 (a tabela
      que você está mexendo, e essa vira `tracking-wide`) e as das linhas 1493
      e 1588, que são rótulos da aba **Processos** e estão FORA do escopo.
      Se este número der 0, você apagou código que não devia — reverta.
- [ ] Os 7 checkboxes do Passo 5 confirmados no navegador, console sem erro
- [ ] `git status` não mostra nenhum arquivo modificado além de `web/app-gestao.js`
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- O código nas linhas citadas não bater com os trechos de "Estado atual" — o
  arquivo mudou desde 2026-08-12.
- `sortRows`, `sortableTh` ou `bindSort` **não existirem** em
  `web/app-shared.js` — o plano inteiro assume que eles estão lá; se sumiram,
  algo grande mudou.
- Ao filtrar por uma subcategoria a tabela continuar vazia **mesmo aberta** —
  isso significaria que `inCat` (linha 1087) não está casando os `cat_ids`, o
  que é um bug DIFERENTE do descrito aqui e precisa de investigação nova.
- Você concluir que precisa alterar `web/app-shared.js` ou qualquer endpoint —
  ambos estão fora de escopo por decisão explícita.

## Maintenance notes

- **A ordenação é local de propósito.** Se um dia a tabela passar a paginar ou
  a buscar no servidor, `bindSort` terá de redirecionar para a busca, como faz
  a de Clientes em `app-gestao.js:793`. Hoje não faz sentido: são 199 linhas já
  em memória.
- **O que revisar no PR**: que o parágrafo explicativo sobre categorias
  sobrepostas continua presente e intacto dentro do `<details>`. Ele registra
  uma decisão medida (soma das categorias > total, conversão da mãe é média) e
  já foi perdido uma vez em refactor.
- **Deliberadamente fora**: a coluna Estoque continua vindo de
  `produtos.estoque_quantidade`, que é "estoque na última edição do catálogo" e
  **não desconta o que foi vendido** — o webhook de produto só dispara em
  edição de catálogo, nunca em venda. Não tente "consertar" subtraindo
  `pedido_itens`: devolução e reposição manual não passam por pedido, e
  `preco_venda` só existe em 8,3% dos itens. Número errado com cara de certo é
  pior que número declaradamente defasado. Se for exibir um aviso disso, faça
  em plano próprio.
