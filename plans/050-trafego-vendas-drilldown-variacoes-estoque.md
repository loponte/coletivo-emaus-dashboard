# Plan 050: Tráfego × Vendas — clicar no produto abre o estoque POR VARIAÇÃO (tamanho), ao vivo e somente leitura

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte — não improvise. Ao terminar, atualize
> a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 3f5299d..HEAD -- web/app-gestao.js web/inc/roles.php`
> Este plano assume que os Planos **051** (cria `varTableRO`) e **048** (layout
> da aba) já rodaram — confirme no `plans/README.md` e no código
> (`grep -n "function varTableRO" web/app-gestao.js` TEM de achar). Se não
> rodaram, é STOP (dependência, não drift).

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW (só leitura; reusa componentes prontos)
- **Depends on**: 051 (`varTableRO` + decisão espelho), 048 (layout da aba), 047 (papel `social` com leitura do proxy)
- **Category**: feature (UX/analytics)
- **Planned at**: commit `3f5299d`, 2026-07-06

## Why this matters

Pedido do operador (2026-07-06): na aba Tráfego × Vendas, ao clicar num produto,
ver **qual tamanho tem estoque, por variação, ao vivo** — como na aba Produtos,
mas **sem poder alterar nada**. Fecha a decisão no lugar onde ela é tomada: um
"muito visto, pouco vendido" com a grade P/M/G esgotada não é problema de preço;
é reposição. Hoje a linha só mostra o estoque TOTAL do snapshot
(`estTxt`, app-gestao.js:154-159) — sem abrir tamanho por tamanho.

## Current state

(Linhas referem-se ao commit `3f5299d`; após 048/051 os números mudam — localize
pelos nomes de função.)

- `trafItem(r, i, accent, metricRight)` (app-gestao.js:160-170) — a linha dos
  quadrantes: âncora com o nome (link pra loja), contadores e tag. Cada `r` tem
  `produto_id`, `sku`, `page`, `views`, `sold`, `estoque`.
- A tabela "Todos os produtos" (app-gestao.js:223-226) idem, com as mesmas linhas.
- `produtoPorSku(sku)` (71-74) — busca o produto-pai ao vivo pelo SKU exato.
- `fetchVariacoes(parentObj)` (93-105) — filhos + `produto_estoque/<id>` ao vivo,
  devolve cada variação com `_qtd`. Read-only por natureza.
- `varTableRO(vars)` — criado pelo **Plano 051** (tabela tamanho·SKU·estoque·status
  + linha de total). REUSE — não duplique.
- Papéis: `social` tem leitura do proxy (`ACCESS['loja']`, Plano 047) — o
  drill-down funciona pra ele também.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Componente existe | `grep -n "function varTableRO" web/app-gestao.js` | 1 match |
| Servir local | `php -S localhost:8100 -t web` | sobe |

## Scope

**In scope**: `web/app-gestao.js` (só a aba Tráfego), `plans/README.md`.

**Out of scope**: qualquer escrita; a aba Produtos (051); collector; `roles.php`.

## Git workflow

- Branch: `advisor/050-trafego-variacoes`
- Commit: `feat(gestao): estoque por variação no Tráfego×Vendas (read-only)`.
- Sem push/PR sem o operador.

## Steps

### Step 1: linha expansível nos quadrantes e na tabela

1. Em `trafItem`, adicione um botão de expandir (chevron) à esquerda do nome —
   NÃO transforme o link do nome em toggle (o link pra loja continua):

```html
<button class="gtraf-exp shrink-0 p-1 -ml-1 rounded hover:bg-ink-700/40 cursor-pointer" data-sku="${esc(r.sku)}" data-pid="${esc(r.produto_id)}" aria-label="Ver estoque por tamanho" aria-expanded="false">
  <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500 transition-transform"></i>
</button>
```

   e um contêiner `<div class="gtraf-detail hidden"></div>` no fim do item
   (irmão, dentro do mesmo wrapper — ajuste o wrapper de `trafItem` para
   comportar 2 linhas).
2. Na tabela "Todos": mesma coisa — uma `<tr>` extra oculta logo abaixo de cada
   linha (`<td colspan="5">` com o mesmo `gtraf-detail`), e o chevron na primeira
   célula.
3. Depois de injetar o HTML (final de `drawTrafego`), ligue uma única função:

```js
document.querySelectorAll('.gtraf-exp').forEach((b) => b.addEventListener('click', () => toggleTrafVariacoes(b)));
```

### Step 2: `toggleTrafVariacoes` — carregar ao vivo, uma vez

```js
// Estoque por variação AO VIVO no Tráfego (Plano 050) — leitura pura; cache por produto na sessão da aba.
const TRAF_VARS = {};   // produto_id -> vars carregadas
async function toggleTrafVariacoes(btn) {
  const det = /* acha o .gtraf-detail do item/linha do btn */;
  const chev = btn.querySelector('i');
  const open = det.classList.contains('hidden');
  det.classList.toggle('hidden', !open);
  chev.style.transform = open ? 'rotate(90deg)' : '';
  btn.setAttribute('aria-expanded', String(open));
  if (!open || det.dataset.loaded) return;
  det.innerHTML = '<p class="text-xs text-slate-500 py-2">Carregando estoque por tamanho…</p>';
  let vars = TRAF_VARS[btn.dataset.pid];
  if (!vars) {
    const pai = await produtoPorSku(btn.dataset.sku);
    if (pai && pai.filhos && pai.filhos.length) vars = await fetchVariacoes(pai);
    else if (pai) { const e = await lojaProxy('produto_estoque/' + pai.id).then((j) => (j && j.data) || null).catch(() => null); vars = [{ ...pai, _qtd: e ? qtdDe(e) : null }]; }
    TRAF_VARS[btn.dataset.pid] = vars || [];
  }
  det.innerHTML = (vars && vars.length)
    ? `<div class="overflow-x-auto">${varTableRO(vars)}</div><p class="text-[11px] text-slate-600 mt-1">estoque ao vivo da Loja Integrada · somente leitura</p>`
    : '<p class="text-xs text-slate-500 py-2">Não achei as variações desse produto ao vivo.</p>';
  det.dataset.loaded = '1';
}
```

Pontos firmes: **nenhuma** chamada a `postWrite`; cache `TRAF_VARS` evita
re-buscar ao alternar janelas (o `drawTrafego` re-renderiza o DOM, mas o cache
segura as variações); estados de erro honestos (mensagem, não spinner infinito).

**Verify**: `node --check web/app-gestao.js` ok; local: expandir um produto com
grade mostra tamanhos + esgotados em vermelho + total (visual do `varTableRO`);
expandir/fechar/reabrir não re-busca (confira na aba Network: 1 leva de chamadas
por produto).

### Step 3: fumaça por papel + mobile

- Logado como `social` (se o 047 já landou): o drill-down funciona (proxy é
  leitura). Como `analitico`: idem.
- A 390px: a tabela de variações rola dentro do item (`overflow-x-auto` do
  Step 2) sem estourar a página (`document.body.scrollWidth <= innerWidth`).

**Verify**: os dois cenários acima OK.

## Test plan

Manual (convenção do repo): expandir 3 produtos — um com grade completa, um
esgotado, um sem variação (produto simples) — e conferir os números contra o
painel da LI. `grep -n "postWrite" web/app-gestao.js` → nenhuma chamada nova.

## Done criteria

- [ ] Chevron nos quadrantes E na tabela "Todos"; expande com tamanho/SKU/estoque/status ao vivo
- [ ] Zero chamadas de escrita novas (`grep` acima)
- [ ] Cache por produto (1 leva de fetch por produto por sessão da aba)
- [ ] Funciona para `social`/`analitico`; mobile sem estouro
- [ ] `node --check` exit 0; `git status` limpo; `plans/README.md` atualizado

## STOP conditions

- `varTableRO` não existe (Plano 051 não rodou) — dependência, pare.
- `drawTrafego` mudou tanto (048/049) que `trafItem`/a tabela não são localizáveis
  pelos nomes — releia o arquivo e, se o contrato divergir do descrito, pare.
- A LI retornar 429/lentidão ao expandir (muitas variações) — não adicione
  retry agressivo; reporte.

## Maintenance notes

- O cache `TRAF_VARS` vive só na sessão da aba (recarregar a página zera) — é o
  comportamento desejado para um "espelho ao vivo".
- Se o Plano 049 adicionar filtro por categoria, os itens re-renderizam — o
  binding de `.gtraf-exp` tem de rodar após CADA render (deixe-o dentro de
  `drawTrafego`, não no boot).
- Revisor: conferir que o link do nome (pra loja) continua funcionando separado
  do chevron, e que nada aqui escreve.
