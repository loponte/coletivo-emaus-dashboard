# Plano 218: os Relatórios da Loja passam a ordenar clicando no cabeçalho

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/app-relatorios-numeros.js`
> Se o arquivo mudou desde que este plano foi escrito, compare os trechos de
> "Estado atual" com o código vivo antes de prosseguir; se não baterem, trate
> como STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: dx
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

O operador apontou o cabeçalho da aba "Vendas por data" num print e pediu:
"quando clicar mude de crescente para decrescente e vice-versa, em todas as
abas do relatórios". Hoje as tabelas de Relatórios são estáticas: a ordem é a
que o servidor mandou, e não há como reordenar por Pedidos, Receita ou
Descontos sem baixar o CSV e abrir noutro programa.

**A boa notícia é que isto custa pouco.** As 4 tabelas de Relatórios são
desenhadas por **uma única função genérica** (`desenha()`), e o helper de
ordenação já existe no repositório e já está carregado nesta página. Mexer num
lugar só resolve as 4 abas de uma vez.

## Estado atual

Arquivo único: **`web/app-relatorios-numeros.js`** — tela "Números da loja"
(`web/relatorios.php`).

### 1. As abas e suas colunas

`web/app-relatorios-numeros.js:19-51`. São 5 abas; **4 são tabelas** e uma
("Resumo") são cartões de KPI, que este plano não toca:

```js
const REL_TIPOS = [
  ['vendas_por_data', 'Vendas por data'],
  ['resumo',          'Resumo'],
  ['produtos',        'Produtos'],
  ['cupons',          'Cupons'],
  ['utm',             'Campanhas (UTM)'],
];

/* Colunas por relatório: [chave, rótulo, formato]. O formato decide alinhamento e
   se entra na linha de total — dinheiro e quantidade somam, data e texto não. */
const REL_COLS = {
  vendas_por_data: [
    ['dia', 'Dia', 'data'], ['pedidos', 'Pedidos', 'num'], /* … 11 colunas … */
  ],
  produtos: [ ['sku', 'SKU', 'txt'], ['nome', 'Produto', 'txt'], /* … */ ],
  cupons:   [ ['cupom', 'Cupom', 'txt'], /* … */ ],
  utm:      [ ['campanha', 'Campanha', 'txt'], /* … */ ],
};
```

Os formatos possíveis são: `'brl'` (dinheiro), `'num'` (quantidade),
`'data'` e `'txt'`.

### 2. A função genérica que desenha as 4 tabelas

`web/app-relatorios-numeros.js:123-171`. O trecho que importa (linhas 139-147
e 158-166):

```js
  const cols = REL_COLS[REL_TIPO];
  const fmt = (v, f) => f === 'brl' ? brl(v || 0) : f === 'num' ? nf(v || 0) : f === 'data' ? dmy(v) : esc(v == null ? '—' : v);
  const alin = (f) => (f === 'txt' ? '' : 'text-right');

  const cabec = cols.map(([, rot2, f]) =>
    `<th class="pb-2 px-3 font-medium whitespace-nowrap ${alin(f)}">${esc(rot2)}</th>`).join('');
  const corpo = linhas.map((r) => `<tr class="border-t border-line">${
    cols.map(([k, , f]) => `<td class="py-2 px-3 whitespace-nowrap ${alin(f)} ${f === 'txt' ? 'text-slate-200' : 'text-slate-300 tnum'}">${fmt(r[k], f)}</td>`).join('')
  }</tr>`).join('');
```

```js
  $('rel-corpo').innerHTML = `
    <div class="card rounded-2xl p-4">
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">${cabec}</tr></thead>
          <tbody>${corpo}</tbody>
          <tfoot><tr class="border-t-2 border-line">${totais}</tr></tfoot>
        </table>
      </div>
      ${ressalvas(j, linhas)}
      <div class="mt-4"><button id="rel-csv" class="min-h-11 px-4 text-sm rounded-lg bg-brand-blue text-white cursor-pointer font-medium">Baixar CSV</button></div>
    </div>`;
  $('rel-csv').addEventListener('click', baixarCSV);
```

### 3. A linha de totais — NÃO pode mudar com a ordenação

`web/app-relatorios-numeros.js:149-156`. Ela soma todas as linhas; a ordem é
irrelevante para a soma, e deve continuar assim:

```js
  /* Linha de total: soma só o que o SERVIDOR já mandou, coluna a coluna. Nenhuma
     regra de negócio nova — se uma coluna não é somável (data, texto), fica vazia. */
  const totais = cols.map(([k, , f], i) => {
    if (i === 0) return '<td class="py-2 px-3 font-semibold text-white">Total</td>';
    if (f !== 'brl' && f !== 'num') return '<td></td>';
    const soma = linhas.reduce((acc, r) => acc + (Number(r[k]) || 0), 0);
    return `<td class="py-2 px-3 text-right font-semibold text-white tnum">${f === 'brl' ? brl(soma) : nf(soma)}</td>`;
  }).join('');
```

### 4. O helper de ordenação (já existe — reuse, não reescreva)

`web/app-shared.js:213-239`, e `web/relatorios.php` **já carrega**
`app-shared.js` (confirmado). As três funções:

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

**Decisão do operador (2026-08-12): manter o ciclo de 3 estados.** O 3º clique
volta à ordem original que o servidor mandou. Não reduza para 2 estados — a
tabela de Clientes na Gestão já funciona assim e o site deve ficar coerente.

⚠️ **Existe também `sortableTh()` em `app-shared.js:225`, mas você NÃO vai
usá-lo aqui.** Ele devolve um `<th>` com classes fixas (`pb-2 pr-4`) e sem o
`text-right` das colunas numéricas, o que quebraria o alinhamento desta tela.
Você vai montar o `<th>` à mão com `data-sort` — `bindSort` só precisa do
atributo `data-sort`, não da função que gerou o `<th>`.

### Convenções deste repositório

- **JS vanilla, sem build.** Nada de import/export, nada de npm.
- **`esc()`** escapa texto; use em tudo que vem do JSON.
- **Comentários em português** explicando o *porquê* — veja o cabeçalho do
  arquivo (linhas 1-11) e o comentário da linha 149 como modelo.
- **Regra que governa esta tela, escrita na linha 10-11 do arquivo**: *"NENHUM
  número é calculado aqui. O servidor manda pronto; o JS só desenha e soma a
  linha de total."* Ordenar não viola isso — reordenar não é calcular. Mas
  **não** aproveite este plano para derivar coluna nova.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe do JS | `node --check web/app-relatorios-numeros.js` | exit 0, sem saída |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |
| Teste da API vizinha | `bash deploy/test-loja-vendas.sh` | todos "ok", nenhuma "FALHA" |

⚠️ **A verificação no navegador é OBRIGATÓRIA neste repositório** — já houve
caso de `node --check` passar e a tela quebrar com `ReferenceError` em
produção.

ℹ️ **Não existe script de teste dedicado a `api/relatorios_loja.php`** (conferido
em 2026-08-12: `ls deploy/test-*.sh` traz 16 scripts, nenhum de relatórios).
`deploy/test-loja-vendas.sh` é o mais próximo e serve de rede de segurança
porque cobre o mesmo critério de pedido pago. Como este plano **não toca a
API**, rodá-lo é opcional.

## Escopo

**In scope** (único arquivo que você deve modificar):
- `web/app-relatorios-numeros.js`

**Out of scope** (NÃO toque):
- `web/app-shared.js` — você **usa** `sortRows`/`bindSort`, mas não os altera.
  Alterá-los mexeria na tabela de Clientes da Gestão, fora deste plano.
- `web/api/relatorios_loja.php` e qualquer endpoint — a ordenação é local, nos
  dados que já chegaram. Não crie parâmetro de ordenação no servidor.
- A aba **Resumo** (`desenhaResumo`, linha 173) — são cartões de KPI, não
  tabela. Não há o que ordenar.
- A linha de **totais** (linhas 149-156) — a soma independe da ordem e deve
  continuar somando todas as linhas.
- `web/app-metas.js` e `web/app-gestao.js` — outras telas têm planos próprios.

## Git workflow

- Branch: `advisor/218-relatorios-ordenacao`
- Commits no estilo do repositório (conventional commits em português).
  Exemplo real do `git log`: `feat(processos): a entrega manda na ordem das fichas`
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: criar o estado de ordenação

Junto das outras variáveis de estado no topo do arquivo (linhas 14-17, onde
vivem `REL_TIPO`, `REL_JAN`, `REL_DADOS`, `REL_SEQ`), adicione:

```js
/* Plano 218: ordenação LOCAL da tabela. As linhas já chegaram inteiras do
   servidor — reordenar não refaz request. Mesmo ciclo de 3 cliques da tabela de
   Clientes na Gestão (app-shared.js:230): 1º decrescente, 2º crescente, 3º volta
   à ordem que o servidor mandou. */
let REL_SORT = { key: null, dir: -1 };
```

**Verify**: `grep -c "REL_SORT" web/app-relatorios-numeros.js` → ≥ 1

### Passo 2: zerar a ordenação ao trocar de aba

Cada aba tem colunas diferentes; manter `REL_SORT.key` de uma aba ao entrar
noutra deixaria um `key` que não existe (o `sortRows` cairia no acessor padrão
`r[state.key]`, que devolve `undefined` para todas as linhas).

No handler que troca de relatório — `web/app-relatorios-numeros.js:75-77`,
onde está `document.querySelectorAll('.rel-btn')…` — acrescente o reset de
`REL_SORT` junto da troca de `REL_TIPO`:

```js
    REL_SORT = { key: null, dir: -1 };   // plano 218: cada aba tem colunas próprias
```

**Verify**: `grep -c "REL_SORT = { key: null" web/app-relatorios-numeros.js` → 2
(a declaração do Passo 1 e este reset)

### Passo 3: ordenar as linhas e tornar o cabeçalho clicável

Em `desenha()`, logo depois de `const alin = …` (linha 141), ordene as linhas.
**Use o valor BRUTO, não o formatado** — datas chegam em ISO
(`2026-08-12`), que ordena corretamente como string; se você ordenar o texto
já formatado por `dmy()` (`12/08/2026`), a ordem sai errada:

```js
  /* Ordena pelo valor CRU (r[k]), nunca pelo texto formatado: `dmy()` devolve
     dd/mm/aaaa, que ordenado como string põe 01/09 antes de 02/08. Número vai como
     Number para o sortRows comparar numericamente. */
  const acessores = Object.fromEntries(cols.map(([k, , f]) => [
    k, (f === 'brl' || f === 'num') ? (r) => Number(r[k]) || 0 : (r) => String(r[k] ?? ''),
  ]));
  const linhasOrd = sortRows(linhas, REL_SORT, acessores);
```

Troque `linhas.map(...)` por `linhasOrd.map(...)` **apenas no `corpo`** (linha
145). A linha de `totais` continua usando `linhas` — a soma não depende da
ordem.

E troque a montagem do `cabec` (linhas 143-144) por uma versão com `data-sort`
e seta, preservando o `alin(f)`:

```js
  const cabec = cols.map(([k, rot2, f]) => {
    const ativo = REL_SORT.key === k;
    const seta = ativo ? (REL_SORT.dir === -1 ? ' ↓' : ' ↑') : '';
    return `<th class="pb-2 px-3 font-medium whitespace-nowrap cursor-pointer select-none hover:text-white ${alin(f)}" data-sort="${esc(k)}">${esc(rot2)}${seta}</th>`;
  }).join('');
```

**Verify**: `node --check web/app-relatorios-numeros.js` → exit 0

### Passo 4: ligar o clique

Depois de injetar o HTML em `$('rel-corpo')` e antes/depois do
`$('rel-csv').addEventListener(...)` (linha 170), acrescente:

```js
  bindSort($('rel-corpo'), REL_SORT, desenha);   // plano 218: só redesenha, sem request
```

**Verify**: `grep -c "bindSort" web/app-relatorios-numeros.js` → ≥ 1

### Passo 5: fazer o CSV respeitar a ordem da tela

`baixarCSV()` (linha 218) exporta a partir de `REL_DADOS.linhas`, ou seja, na
ordem do servidor. Depois deste plano, o que o operador vê na tela pode estar
noutra ordem — e o CSV sair diferente da tela é a próxima confusão.

Leia `baixarCSV()` inteira e faça-a ordenar com os mesmos `REL_SORT` e
acessores antes de montar as linhas. Se isso exigir extrair os acessores de
`desenha()` para uma função no escopo do módulo (ex.:
`function acessoresDe(cols)`), faça — é uma função pequena, sem estado, e as
duas passam a usá-la.

**Verify**: no navegador (Passo 6), ordenar por uma coluna e baixar o CSV → a
primeira linha de dados do arquivo é a mesma primeira linha da tela.

### Passo 6: verificar no navegador (obrigatório)

1. Suba: `php -S 127.0.0.1:8080 -t web`
2. Abra `http://127.0.0.1:8080/relatorios.php`.
3. Em **Vendas por data**:
   - [ ] Clicar em "Pedidos" ordena decrescente (seta ↓)
   - [ ] Clicar de novo ordena crescente (seta ↑)
   - [ ] Clicar a 3ª vez volta à ordem original (sem seta)
   - [ ] A linha **Total** no rodapé **não muda** em nenhum dos cliques
   - [ ] Clicar em "Dia" ordena por data de verdade (não por texto): a ordem
         crescente começa pela data mais antiga do período
4. Repita um clique de ordenação em **Produtos**, **Cupons** e
   **Campanhas (UTM)**:
   - [ ] as três ordenam
   - [ ] trocar de aba **limpa** a seta (nenhuma coluna nasce ordenada)
5. Ordene por uma coluna e clique em **Baixar CSV**:
   - [ ] a ordem do arquivo bate com a da tela
6. Abra o console (F12):
   - [ ] nenhum erro

**Verify**: todos os checkboxes acima marcados, console limpo.

## Test plan

Este repositório **não tem teste de DOM** — a cobertura automatizada é de API
(`deploy/test-*.sh`) e do collector (`collector/test_*.py`). Este plano é
puramente de front-end e **não muda contrato de API**, então não há teste
automatizado novo a escrever.

Rede de segurança opcional (não existe script dedicado a relatórios; este cobre
o mesmo critério de pedido pago):
```bash
bash deploy/test-loja-vendas.sh
```
→ esperado: todos "ok", nenhuma "FALHA".

A verificação real é a do Passo 6, no navegador, e é obrigatória.

## Done criteria

Todos devem valer:

- [ ] `node --check web/app-relatorios-numeros.js` → exit 0
- [ ] `grep -c "REL_SORT" web/app-relatorios-numeros.js` → ≥ 4
      (declaração, reset na troca de aba, sortRows, cabeçalho)
- [ ] `grep -c "bindSort" web/app-relatorios-numeros.js` → ≥ 1
- [ ] `grep -c "linhasOrd" web/app-relatorios-numeros.js` → ≥ 2
- [ ] `grep -c "data-sort" web/app-relatorios-numeros.js` → ≥ 1
- [ ] Todos os checkboxes do Passo 6 confirmados no navegador, console sem erro
- [ ] `git status` não mostra arquivo modificado além de
      `web/app-relatorios-numeros.js`
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- O código nas linhas citadas não bater com "Estado atual" — o arquivo mudou
  desde 2026-08-12.
- `sortRows` ou `bindSort` **não existirem** em `web/app-shared.js`, ou
  `web/relatorios.php` **não carregar** `app-shared.js` (confira com
  `grep -n "app-shared" web/relatorios.php`). O plano inteiro depende disso.
- A linha de **Total** mudar de valor ao ordenar — significa que você trocou
  `linhas` por `linhasOrd` no lugar errado (a soma deve usar `linhas`).
- Você concluir que precisa mexer em `app-shared.js` ou no endpoint.

## Maintenance notes

- **A ordenação é local**, sobre as linhas que já chegaram. Se um dia esta tela
  passar a paginar no servidor, ordenar localmente passaria a ordenar só a
  página visível — nesse momento a ordenação tem de virar parâmetro do
  endpoint, como já acontece na aba Clientes da Gestão
  (`web/app-gestao.js:793`).
- **O que revisar no PR**: (1) que `totais` continua somando `linhas` e não
  `linhasOrd`; (2) que o acessor de coluna `'data'` usa o valor cru e não o
  `dmy()`.
- **Fora deste plano de propósito**: as outras tabelas do site (Gestão, Metas,
  Painel, Loja, Anúncios). São 19 tabelas no total e só a de Clientes tinha
  ordenação antes deste lote; cada tela tem seu plano.
