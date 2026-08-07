# Plan 207: Os filtros da lista de clientes param de mentir

> **Executor instructions**: Siga este plano passo a passo. Rode TODOS os comandos de
> verificação e confirme o resultado esperado antes de passar ao próximo passo. Se
> qualquer condição da seção "STOP conditions" acontecer, PARE e reporte — não
> improvise. Ao terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 461706b..HEAD -- web/app-gestao.js`
> Se o arquivo mudou desde que este plano foi escrito, compare os trechos de
> "Estado atual" com o código vivo antes de prosseguir; se não baterem, trate como
> STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none (mas convém executar depois do 204, que mexe na mesma região)
- **Category**: bug
- **Planned at**: commit `461706b`, 2026-08-07

## Why this matters

Seis defeitos pequenos na aba **Gestão → Clientes**, todos no mesmo arquivo, todos com o
mesmo formato: **a tela afirma uma coisa e faz outra**. Nenhum deles dá erro; todos
levam o operador a acreditar em algo falso, que é pior.

1. **O botão "Todos" não limpa o filtro de cidade.** Com o chip "Campinas" ativo, clicar
   em "Todos" (que acende) continua devolvendo só Campinas.
2. **A busca não limpa o filtro de cidade**, e a nota logo acima do calendário promete
   *"a busca ignora o período e acha qualquer cliente"*. Com "Campinas" filtrado, buscar
   um cliente de Porto Alegre devolve **"Nenhum cliente no filtro."**
3. **Erro de rede vira cache permanente de "vazio".** Uma falha ao abrir um cliente
   grava `[]` num cache que nunca expira; fechar e reabrir a linha mostra **"Sem pedidos
   registrados."** para alguém que tem 40 pedidos. A tela mente com confiança até o F5.
4. **A tabela "Por localização" tem corrida sem guarda.** Trocar o período antes da
   resposta chegar pode deixá-la mostrando os números da janela antiga enquanto o resto
   da tela mostra a nova. Sem erro nenhum.
5. **A lista antiga fica na tela sob o chip novo.** Ao filtrar por cidade, as linhas do
   filtro *anterior* continuam visíveis enquanto carrega — foi exatamente o que o
   operador fotografou: clientes de "Jardim / MS", "Linhares / ES" e "Belmonte / BA"
   embaixo de um chip "São Paulo".
6. **Um comentário afirma o contrário do código**, e é justamente o comentário que quem
   for consertar os defeitos 1-5 vai ler primeiro.

## Current state

### Arquivo

`web/app-gestao.js` — todo o plano acontece aqui.

### Defeito 1 — `web/app-gestao.js:396-401`

```javascript
  document.querySelectorAll('.cli-fil').forEach((b) => b.addEventListener('click', () => {
    const f = b.dataset.fil;
    if (f === 'inativo') CLI_INATIVO = !CLI_INATIVO;
    else if (f === 'todos') { CLI_PUBLICO = 'todos'; CLI_INATIVO = false; }
    else CLI_PUBLICO = (CLI_PUBLICO === f) ? 'todos' : f;   // reclicar desliga
    CLI_PAGE = 1; pintaCliFiltros(); fetchClientes();
```

### Defeito 2 — `web/app-gestao.js:405-407` e a promessa em `:493`

```javascript
    _cliBuscaTimer = setTimeout(() => { CLI_BUSCA = busca.value.trim(); CLI_PAGE = 1; fetchClientes(); }, 300);
```

```javascript
    nota: CLI_JAN
      ? 'mostrando quem comprou no período · a busca ignora o período e acha qualquer cliente'
      : 'mostrando o período completo' });
```

O backend isenta a busca do **período** (`api/clientes.php:250`, `$filtraLista`), mas
**não** do recorte geográfico (`:227-232`) — e nada no front limpa `CLI_UF`/`CLI_CIDADE`.

### Defeito 3 — `web/app-gestao.js:314-332`

```javascript
async function fetchPedidosDeCliente(cid) {
  if (CLI_PEDIDOS_CACHE.has(cid)) return CLI_PEDIDOS_CACHE.get(cid);
  const j = await fetch('api/clientes.php?pedidos_de=' + encodeURIComponent(cid), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  const pedidos = (j && j.ok) ? j.pedidos : [];
  CLI_PEDIDOS_CACHE.set(cid, pedidos);      // ← grava [] no cache mesmo quando deu ERRO
  return pedidos;
}

async function fetchSugestoesDeCliente(cid) {
  if (CLI_SUG_CACHE.has(cid)) return CLI_SUG_CACHE.get(cid);
  const j = await fetch('api/correlacao.php?cliente=' + encodeURIComponent(cid), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  CLI_SUG_CACHE.set(cid, j);                // ← grava null no cache mesmo quando deu ERRO
  return j;
}
```

E quem lê — `web/app-gestao.js:756` (`pedidosDoClienteHtml`) trata `!pedidos.length` como
"Sem pedidos registrados." Não há como distinguir "não tem" de "não consegui buscar".

### Defeito 4 — `web/app-gestao.js:422` e `:501`

`fetchClientes()` já tem guarda de sequência (`CLI_FETCH_SEQ`, linhas 246 e 277), e o
`fetchLocais(uf)` das **cidades** tem `if (LOC_UF_ABERTA === uf)` (linha 592). Mas as
duas chamadas de nível **estado** escrevem `LOC_ROWS` sem verificar nada:

```javascript
  fetchLocais().then((r) => { LOC_ROWS = r; drawLocais(); });
```

### Defeito 5 — `web/app-gestao.js:634`

```javascript
  if (CLI_LOADING && !CLI_ROWS.length) { tbl.innerHTML = '<p class="text-sm text-slate-500 py-3">Carregando…</p>'; return; }
```

Quando **já há** linhas, elas continuam desenhadas — e `drawCliLocalChip()` (chamado na
linha 628, antes disto) já pintou o chip novo. Chip novo + linhas velhas.

### Defeito 6 — `web/app-gestao.js:538-543` vs `:547-548`

```javascript
/* Plano 186. Duas chamadas rasas em vez de uma árvore inteira: a base tem 2.602
   cidades e mandar todas de uma vez seria payload maior que a página. O período
   e o público da lista NÃO entram aqui de propósito — esta tabela é o mapa da
   base, e ela precisa continuar mostrando um estado mesmo quando o filtro atual
   deixou a lista vazia. Se um dia isso confundir, a saída é anotar na tela, não
   sincronizar os dois. */
async function fetchLocais(uf) {
  const qs = new URLSearchParams({ locais: '1' });
  if (uf) qs.set('estado', uf);
  if (CLI_DE) qs.set('de', CLI_DE);      // ← o período ENTRA
  if (CLI_ATE) qs.set('ate', CLI_ATE);   // ← o período ENTRA
```

O período **entra**. O PHP diz o mesmo (`api/clientes.php:70`: *"O período é honrado"*) e
`deploy/test-clientes-locais.sh` prova que é honrado. Só o comentário está errado — e ele
veio copiado literal do plano 186, que já continha a contradição. **O público é que
realmente não entra** — essa metade está certa.

### Convenções do repositório

- Guarda de corrida usa contador monotônico comparado depois do `await` — o exemplar é
  `CLI_FETCH_SEQ` (`app-gestao.js:246` e `:277`). Copie a forma, não invente outra.
- Comentário em português dizendo o **porquê**.
- O `esc()`/`gesTag()` já escapam — não escape duas vezes (há uma nota sobre isso em
  `:606-608`).

## Commands you will need

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0, sem saída |
| Testes da aba | `bash deploy/test-clientes-locais.sh` | `0 falhas` |

⚠️ `node --check` pega erro de sintaxe, **não** pega `ReferenceError` em tempo de
execução. O repositório já foi mordido por isso. Veja "Test plan".

## Scope

**Em escopo**:
- `web/app-gestao.js`
- `plans/README.md`

**Fora de escopo** (NÃO toque):
- `web/api/clientes.php` — este plano é só de front. A isenção do recorte geográfico é
  resolvida limpando o estado no cliente, não mudando o endpoint.
- `pedidosDoClienteHtml()` (`:756`) e `sugestoesClienteHtml()` (`:795`) — mudam de
  comportamento por consequência do Step 3 (o cache deixa de guardar erro), não por
  edição direta.
- A **segunda metade** do comentário do Defeito 6 (a parte sobre o público) — está
  correta, mantenha.
- `CLI_FETCH_SEQ` — não mexa na guarda que já funciona.

## Git workflow

- Branch: `advisor/207-filtros-honestos`
- Um commit por Step. Estilo: `plano 207: <o que mudou>`.
- NÃO faça push nem abra PR a menos que o operador peça.

## Steps

### Step 1: "Todos" e a busca limpam o recorte geográfico

Em `web/app-gestao.js`, no handler dos filtros (linha ~399):

```javascript
    else if (f === 'todos') {
      /* Plano 207: "Todos" limpa TUDO, inclusive o chip de cidade. Antes o botão
         acendia e continuava devolvendo só a cidade filtrada — um botão escrito
         "Todos" que não devolve todos. */
      CLI_PUBLICO = 'todos'; CLI_INATIVO = false; CLI_UF = null; CLI_CIDADE = null;
    }
```

E no handler da busca (linha ~407):

```javascript
    _cliBuscaTimer = setTimeout(() => {
      CLI_BUSCA = busca.value.trim();
      /* Plano 207: buscar limpa o recorte geográfico. A nota da tela (linha ~493)
         promete "a busca ignora o período e acha qualquer cliente" — e o backend de
         fato isenta a BUSCA do período ($filtraLista, api/clientes.php:250), mas NÃO
         do recorte de cidade (o EXISTS de :227-232). Com "Campinas" no chip, procurar
         alguém de Porto Alegre devolvia "Nenhum cliente no filtro" embaixo de uma nota
         garantindo o contrário. Limpar aqui cumpre a promessa E dá feedback: o chip
         some da tela. */
      if (CLI_BUSCA) { CLI_UF = null; CLI_CIDADE = null; }
      CLI_PAGE = 1; fetchClientes();
    }, 300);
```

⚠️ O `if (CLI_BUSCA)` é load-bearing: **apagar** o campo de busca não deve limpar o chip,
senão o operador perde o filtro ao corrigir um typo.

**Verify**: `node --check web/app-gestao.js` → exit 0.
E `grep -c "CLI_CIDADE = null" web/app-gestao.js` → **3 ou mais** (o botão de limpar o
chip que já existia na linha 617, mais os dois novos).

### Step 2: o cache para de guardar erro — e a tela passa a DIZER que foi erro

⚠️ **Leia isto inteiro antes de editar.** Não basta parar de cachear: as duas funções de
render decidem o que mostrar pela **presença da chave no cache**, então tirar o erro do
cache sem mais nada troca uma mentira por outra. O autor do plano conferiu o código:

`web/app-gestao.js:753-756`:
```javascript
function pedidosDoClienteHtml(cid) {
  if (!CLI_PEDIDOS_CACHE.has(cid)) return '<p class="text-xs text-slate-500 py-2">Carregando pedidos…</p>';
  const pedidos = CLI_PEDIDOS_CACHE.get(cid);
  if (!pedidos.length) return '<p class="text-xs text-slate-500 py-2">Sem pedidos registrados.</p>';
```

Ou seja: **sem** a chave → "Carregando pedidos…" **para sempre**. `sugestoesClienteHtml`
(linha ~795) tem a mesma forma (`if (!CLI_SUG_CACHE.has(cid)) return 'Carregando
sugestões…'`) e o mesmo problema — embora ela já trate `j.ok === false` corretamente.

Por isso este passo tem **duas metades**: parar de cachear o erro (para que reabrir tente
de novo) **e** registrar que houve erro (para que a tela diga a verdade enquanto isso).

**Metade A — um marcador de erro por cliente.** Junto das declarações de cache
(`app-gestao.js:241-242`), acrescente:

```javascript
/* Plano 207: quem falhou na ÚLTIMA tentativa. Separado dos caches acima de propósito —
   o cache guarda resposta BOA (e por isso nunca mais é buscada), este Set guarda o
   fracasso (e é limpo a cada nova tentativa, por isso reabrir a linha tenta de novo).
   Sem ele, "não cachear o erro" faria a tela ficar em "Carregando…" para sempre, que é
   só uma mentira diferente. */
const CLI_PEDIDOS_ERRO = new Set();   // cliente_id cuja última busca de pedidos falhou
const CLI_SUG_ERRO = new Set();       // idem, sugestões
```

**Metade B — as duas funções de fetch** (linhas 314-332):

```javascript
async function fetchPedidosDeCliente(cid) {
  if (CLI_PEDIDOS_CACHE.has(cid)) return CLI_PEDIDOS_CACHE.get(cid);
  CLI_PEDIDOS_ERRO.delete(cid);   // tentativa nova começa limpa
  const j = await fetch('api/clientes.php?pedidos_de=' + encodeURIComponent(cid), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  /* Plano 207: só cacheia RESPOSTA BOA. Antes, uma falha de rede gravava [] num cache
     que nunca expira, e pedidosDoClienteHtml() (linha ~756) lê `!pedidos.length` como
     "Sem pedidos registrados." — ou seja, a tela afirmava com confiança que um cliente
     de 40 pedidos não tinha nenhum, e continuava afirmando ao reabrir a linha, até o F5. */
  if (!j || !j.ok) { CLI_PEDIDOS_ERRO.add(cid); return []; }
  const pedidos = j.pedidos || [];
  CLI_PEDIDOS_CACHE.set(cid, pedidos);
  return pedidos;
}

async function fetchSugestoesDeCliente(cid) {
  if (CLI_SUG_CACHE.has(cid)) return CLI_SUG_CACHE.get(cid);
  CLI_SUG_ERRO.delete(cid);
  const j = await fetch('api/correlacao.php?cliente=' + encodeURIComponent(cid), { cache: 'no-store' })
    .then((r) => r.json()).catch(() => null);
  if (!j || !j.ok) { CLI_SUG_ERRO.add(cid); return null; }   // Plano 207: erro não vira cache eterno
  CLI_SUG_CACHE.set(cid, j);
  return j;
}
```

**Metade C — as duas funções de render.** Acrescente a checagem do marcador como
**primeira** linha de cada uma, ANTES da checagem de `has()`:

Em `pedidosDoClienteHtml(cid)` (linha ~753):
```javascript
function pedidosDoClienteHtml(cid) {
  // Plano 207: erro tem texto próprio. Sem isto, o cliente que falhou ficaria em
  // "Carregando pedidos…" para sempre, já que a chave nunca entra no cache.
  if (CLI_PEDIDOS_ERRO.has(cid)) return '<p class="text-xs text-brand-red py-2">Não consegui carregar os pedidos deste cliente agora. Feche e abra a linha para tentar de novo.</p>';
  if (!CLI_PEDIDOS_CACHE.has(cid)) return '<p class="text-xs text-slate-500 py-2">Carregando pedidos…</p>';
```

Em `sugestoesClienteHtml(cid)` (linha ~795), no mesmo lugar:
```javascript
  if (CLI_SUG_ERRO.has(cid)) return '<p class="text-xs text-brand-red py-2">Não consegui carregar as sugestões agora. Feche e abra a linha para tentar de novo.</p>';
```

⚠️ Use a classe `text-brand-red` — é a que o arquivo já usa para erro (veja
`app-gestao.js:633`). Não invente cor.

⚠️ **NÃO** altere mais nada dentro dessas duas funções de render. Só a linha nova no
topo de cada.

**Verify**: `node --check web/app-gestao.js` → exit 0.
E os três greps:
```
grep -c "CLI_PEDIDOS_ERRO" web/app-gestao.js    # >= 4 (declaração, delete, add, has)
grep -c "CLI_SUG_ERRO" web/app-gestao.js        # >= 4
grep -c "Sem pedidos registrados" web/app-gestao.js   # continua 1 — o texto honesto para quem REALMENTE não tem pedido não sai
```

### Step 3: guarda de sequência na tabela "Por localização"

Em `web/app-gestao.js`, junto das outras variáveis de estado de `LOC_` (linhas 248-252),
acrescente:

```javascript
let LOC_SEQ = 0;            // Plano 207: descarta resposta desatualizada — mesmo idioma de CLI_FETCH_SEQ (linha 246)
```

E nos **dois** pontos que carregam o nível estado (linhas ~422 e ~501), troque:

```javascript
  fetchLocais().then((r) => { LOC_ROWS = r; drawLocais(); });
```

por:

```javascript
  /* Plano 207: trocar o período dispara um fetchLocais novo antes do anterior voltar.
     Sem guarda, a resposta antiga podia chegar por último e deixar a tabela mostrando
     os números de 7 dias enquanto o cartão de período, a lista e os totais mostram 30 —
     e sem erro nenhum na tela. A janela é larga justamente porque esta query é lenta. */
  { const s = ++LOC_SEQ; fetchLocais().then((r) => { if (s === LOC_SEQ) { LOC_ROWS = r; drawLocais(); } }); }
```

⚠️ O `fetchLocais(uf)` das **cidades** (linha ~592) já tem a guarda dele
(`if (LOC_UF_ABERTA === uf)`). Não mexa nele.

**Verify**: `node --check web/app-gestao.js` → exit 0.
E `grep -c "LOC_SEQ" web/app-gestao.js` → **4 ou mais** (declaração + 2 incrementos + 2
comparações).

### Step 4: a lista velha para de posar de lista nova

Em `web/app-gestao.js:634`, o caso "está carregando e já tem linhas" hoje desenha as
linhas antigas embaixo do chip novo. Trocar por "Carregando…" causaria flash em toda
paginação — a saída é **manter as linhas, mas marcá-las visualmente como velhas**.

Logo antes do `tbl.innerHTML = ...` que desenha a tabela de verdade, acrescente a classe
condicional no contêiner. Localize onde `tbl.innerHTML` recebe o HTML da tabela e envolva
o resultado, ou aplique direto no elemento:

```javascript
  /* Plano 207: enquanto carrega, as linhas na tela são as do filtro ANTERIOR, mas o
     chip acima (drawCliLocalChip, chamado na linha ~628) já mostra o filtro NOVO. Foi
     assim que a tela exibiu clientes de "Jardim / MS" e "Belmonte / BA" embaixo de um
     chip "São Paulo". Trocar por "Carregando…" daria flash em toda paginação; esmaecer
     e travar o clique diz a verdade sem piscar. */
  tbl.style.opacity = CLI_LOADING ? '0.45' : '';
  tbl.style.pointerEvents = CLI_LOADING ? 'none' : '';
```

Coloque essas duas linhas **depois** de todos os `return` antecipados (os casos
`awaiting`, `erro`, `!CLI_ROWS.length`) e antes do `tbl.innerHTML` da tabela.

⚠️ **E acrescente um RESET logo depois de `const tbl = $('cli-table');`** — sem ele, o
esmaecimento aplicado no render anterior sobrevive justamente nos caminhos que dão
`return` antes de chegar na atribuição acima, e "Nenhum cliente no filtro." /
"Carregando…" / a mensagem de erro ficam a 45% de opacidade para sempre:

```javascript
  /* Plano 207: todo render começa limpo. Só o caminho "tem linhas antigas E está
     carregando" esmaece de verdade; os returns antecipados abaixo nunca chegam na
     atribuição condicional lá embaixo. */
  tbl.style.opacity = '';
  tbl.style.pointerEvents = '';
```

São DOIS pontos, portanto: o reset incondicional no topo e a aplicação condicional no
fim.

⚠️ Verifique que `tbl` é o elemento e não `undefined` nesse ponto — ele é obtido em
`const tbl = $('cli-table');` (linha ~630).

**Verify**: `node --check web/app-gestao.js` → exit 0.
E `grep -cF "pointerEvents" web/app-gestao.js` → **2** (o reset no topo + a aplicação
condicional no fim).

⚠️ Use `grep -cF`, não `grep -c`: o `grep` deste ambiente é um wrapper (`ugrep -G`) que
devolve `0` em silêncio para padrão literal contendo `$`, `(` ou `)`.

### Step 5: consertar o comentário que afirma o contrário do código

Em `web/app-gestao.js:538-543`, substitua a frase errada. O trecho vira:

```javascript
/* Plano 186. Duas chamadas rasas em vez de uma árvore inteira: a base tem 2.602
   cidades e mandar todas de uma vez seria payload maior que a página. O PERÍODO entra
   (as duas linhas de qs.set abaixo, e api/clientes.php:76-77 — deploy/test-clientes-locais.sh
   prova). O PÚBLICO não entra de propósito — esta tabela é o mapa da base, e precisa
   continuar mostrando um estado mesmo quando o filtro atual deixou a lista vazia.
   Corrigido no plano 207: a versão anterior dizia que o período NÃO entrava, o que era
   o oposto do código três linhas abaixo — e é o comentário que quem for mexer no
   recorte geográfico lê primeiro. */
```

**Verify**: `grep -c "O período e o público da lista NÃO entram aqui" web/app-gestao.js`
→ **0**.

## Test plan

Os defeitos deste plano são de **estado de UI**, que os testes shell do repositório (que
exercitam o PHP via `curl`) não alcançam. Escrever teste de navegador do zero está fora
do escopo — então a verificação é uma **checklist manual no navegador**, e ela é
obrigatória, não opcional. O repositório já foi mordido por `ReferenceError` que
`node --check` não pega (ver `plans/108-119-*`).

Suba o painel local (`php -S` com o config de desenvolvimento — o mesmo caminho que
`deploy/test-clientes-locais.sh` monta serve de referência para o config), abra a aba
Gestão → Clientes, abra o console do navegador e confirme, **um a um**:

1. Clique numa cidade → chip aparece. Clique em **"Todos"** → o chip **some** e a lista
   volta a mostrar todo mundo.
2. Clique numa cidade → chip aparece. Digite um nome no campo de busca → o chip **some**
   e o cliente é encontrado mesmo sendo de outra cidade. Apague a busca → o chip
   **continua ausente** (não deve ressuscitar).
3. Abra o DevTools → Network → modo offline. Clique numa linha de cliente → aparece
   **"Não consegui carregar os pedidos deste cliente agora."** em vermelho. Confira as
   duas coisas que costumam sair erradas: **não** pode dizer "Sem pedidos registrados."
   e **não** pode ficar preso em "Carregando pedidos…". Volte online, feche e reabra a
   mesma linha → os pedidos **carregam**.
4. Troque o período de 7 → 14 → 30 dias rapidamente. Ao assentar, a tabela "Por
   localização" mostra os números de **30** dias.
5. Clique numa cidade e observe a transição: a lista antiga fica **esmaecida** e não
   aceita clique enquanto carrega.
6. **Console limpo**: nenhum erro em vermelho durante os 5 passos acima.

Anote na descrição do PR quais dos 6 você conferiu e o resultado. Um item não conferido
é um item que não foi entregue.

## Done criteria

Todos devem valer:

- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `bash deploy/test-clientes-locais.sh` → `0 falhas` (nada de backend quebrou)
- [ ] `grep -c "O período e o público da lista NÃO entram aqui" web/app-gestao.js` → `0`
- [ ] `grep -c "LOC_SEQ" web/app-gestao.js` → ≥ 4
- [ ] Os **6** itens da checklist de navegador foram conferidos e o resultado está na
      descrição do PR
- [ ] Nenhum erro no console do navegador durante a checklist
- [ ] `git status --short` lista **apenas** `web/app-gestao.js` e `plans/README.md`
- [ ] Linha de status deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- Qualquer trecho de "Estado atual" não bater com o código vivo (o plano 204 mexe nesta
  mesma região — se ele já entrou, os números de linha mudaram; confira pelo conteúdo,
  não pela linha).
- `pedidosDoClienteHtml()` ou `sugestoesClienteHtml()` exigirem mudança **além** da
  linha nova no topo (Metade C do Step 2). O resto dessas funções renderiza histórico de
  compra e sugestão — está fora do escopo.
- Depois do Step 2, um cliente que falhou continuar mostrando "Carregando pedidos…" em
  vez do texto de erro. Significa que a Metade A ou a C não foi aplicada; sem as três
  metades o Step 2 troca uma mentira por outra.
- Você não conseguir subir o painel local para a checklist de navegador. **Não** marque
  os itens como feitos sem rodá-los — reporte que a verificação ficou pendente e por quê.
- Algum dos 6 itens da checklist falhar depois de duas tentativas de conserto.

## Maintenance notes

- **O que o revisor deve olhar**: (a) o `if (CLI_BUSCA)` do Step 1 — sem ele, corrigir um
  typo na busca apaga o filtro de cidade; (b) que o Step 2 não passou a cachear `null`
  por outro caminho; (c) que a checklist de navegador foi de fato rodada.
- **Regra que fica valendo**: neste arquivo, `fetch` cujo resultado vai para `Map` de
  cache só grava em caso de sucesso. Há dois caches (`CLI_PEDIDOS_CACHE`,
  `CLI_SUG_CACHE`); um terceiro deve seguir a mesma regra.
- **Deliberadamente fora**: a limpeza do chip ao **ordenar** ou **paginar** — nesses
  casos o filtro deve mesmo persistir.
- **Achado relacionado, fora deste plano**: `web/app-metas.js:197` rotula o botão
  `Salvar meta deste mês` mas grava `METAS_MES_EDITAR`, que o `<select>` de 14 meses
  (`:193-195`) pode ter mudado. O comportamento está certo; o rótulo é que mente.
  Conserto é rótulo derivado do estado, como o resto do repositório já faz.
