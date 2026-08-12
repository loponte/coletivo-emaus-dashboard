# Plano 221: "Filtros por localização" encolhe, sobe o Clientes & Vendas e só carrega quando abre

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/app-gestao.js`
> Se o arquivo mudou desde que este plano foi escrito, compare os trechos de
> "Estado atual" com o código vivo antes de prosseguir; se não baterem, trate
> como STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: perf
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

Pedido do operador (2026-08-12): *"vamos ajustar a parte de 'por localização',
ela tem que ficar encolhida para aparecer o clientes e vendas no topo, e ter a
aba pequena para expandir e aparecer as localizações, o título dessa aba tem
que ser 'filtros por localização' e vai atualizando os filtros pelo tempo de
dias do período"*.

Hoje o card "Por localização" fica **sempre aberto**, entre os totais e a
tabela de Clientes & Vendas — que é a tabela que o operador realmente usa. Ele
precisa rolar por cima da tabela de estados toda vez.

**E tem um ganho de performance junto.** A consulta que alimenta essa seção é
reconhecidamente lenta — está escrito no próprio código
(`web/app-gestao.js:545`): *"A janela é larga justamente porque esta query é
lenta."* Ela roda no carregamento da aba e de novo a cada troca de período,
mesmo quando o operador nunca olha para ela.

Com a seção nascendo fechada, dá para **só buscar os dados quando ele abrir**.
Isso ataca de uma vez o pedido de encolher e parte do pedido de "precisamos de
mais agilidade": a aba Clientes passa a fazer uma requisição pesada a menos no
carregamento e a cada mudança de filtro.

**Sobre "vai atualizando pelo tempo de dias do período": isso já funciona** —
foi implementado no plano 207, com guarda contra resposta fora de ordem. Este
plano precisa **preservar** esse comportamento, não criá-lo.

## Estado atual

Arquivo único: **`web/app-gestao.js`**.

### 1. O card, hoje sempre aberto — linhas 369-376

```js
    <div class="card rounded-2xl p-4 mb-3">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="map-pin" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Por localização</h3>
        <span class="text-[12px] text-slate-500">· clique num estado para ver as cidades, e numa cidade para filtrar os clientes abaixo</span>
      </div>
      <div id="cli-locais"></div>
    </div>
    <div class="card rounded-2xl p-4">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="users" class="w-4 h-4 text-brand-blue"></i>
        <h3 class="font-display font-semibold text-white text-sm">Clientes & Vendas</h3>
```

(O card de Clientes & Vendas vem logo depois, na linha 377.)

### 2. Os dois pontos que carregam os locais

**No boot da aba** — `web/app-gestao.js:458-462`:

```js
  /* Plano 207: trocar o período dispara um fetchLocais novo antes do anterior voltar.
     … */
  { const s = ++LOC_SEQ; fetchLocais().then((r) => { if (s === LOC_SEQ) { LOC_ROWS = r; drawLocais(); } }); }
```

**Na troca de período** — `web/app-gestao.js:542-546`:

```js
    /* Plano 207: trocar o período dispara um fetchLocais novo antes do anterior voltar.
       Sem guarda, a resposta antiga podia chegar por último e deixar a tabela mostrando
       os números de 7 dias enquanto o cartão de período, a lista e os totais mostram 30 —
       e sem erro nenhum na tela. A janela é larga justamente porque esta query é lenta. */
    { const s = ++LOC_SEQ; fetchLocais().then((r) => { if (s === LOC_SEQ) { LOC_ROWS = r; LOC_UF_ABERTA = null; drawLocais(); } }); }
```

🔴 **A guarda `LOC_SEQ` não é opcional.** Ela existe porque a query é lenta o
bastante para a resposta de "7 dias" chegar depois da de "30 dias" e deixar a
tela mostrando números de um período com o rótulo de outro, **sem erro
nenhum**. Preserve o padrão `const s = ++LOC_SEQ; … if (s === LOC_SEQ)` em
qualquer chamada nova que você criar.

### 3. O fetch e o estado

`web/app-gestao.js:591-599` — `fetchLocais(uf)`; e o estado em 255:
`let LOC_ROWS = [];`, mais `LOC_CIDADES`, `LOC_UF_ABERTA`, `LOC_SEQ`.

O período entra na query (linhas ~593-595): `if (CLI_DE) qs.set('de', CLI_DE)`
e `if (CLI_ATE) qs.set('ate', CLI_ATE)`.

### 4. O drilldown de cidade (não quebre)

`web/app-gestao.js:639` — clicar num estado busca as cidades daquele estado:
```js
    fetchLocais(uf).then((rows) => { if (LOC_UF_ABERTA === uf) { LOC_CIDADES = rows; drawLocais(); } });
```
E clicar numa cidade seta o filtro geográfico da lista de clientes abaixo e
rola até ela (ver o comentário das linhas 601-605).

### 5. O padrão de acordeão usado neste repositório

`<details>` nativo do HTML. Exemplo real no mesmo arquivo,
`web/app-gestao.js:1171-1175`:

```js
    <details open class="card rounded-2xl p-4 mt-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="lightbulb" class="w-4 h-4 text-brand-amber"></i>O que fazer
        <span class="text-[11px] text-slate-500 font-normal ml-1">sugestões automáticas · tráfego × vendas × estoque, na janela</span>
      </summary>
```

Use `<details>` — sem `open` para nascer fechado. Não escreva um acordeão em
JS; o elemento nativo já dá teclado e acessibilidade de graça, e é o idioma
desta base.

### ⚠️ A armadilha do `<details>` que mordeu o plano irmão

O atributo `open` é **estado do DOM**. Se algum código reescrever o
`innerHTML` do contêiner que envolve o `<details>`, ele volta ao estado
declarado no template — ou seja, **fecha sozinho**.

Foi exatamente o que aconteceu no plano 217 (aba Tráfego): lá `drawTrafego()`
reescreve `ges-body.innerHTML` a cada clique, e o acordeão fechava toda vez que
o operador clicava numa categoria. A correção foi guardar o estado numa variável
e emitir `${ABERTO ? 'open' : ''}`, com um listener de `toggle`.

**Nesta aba o risco é menor, e você deve confirmar por quê**: `renderClientes()`
(`web/app-gestao.js:357`) escreve `ges-body.innerHTML` **uma vez**, quando a aba
abre (chamado da linha 197). As atualizações de filtro passam por
`drawClientesTable()` e `drawLocais()`, que escrevem em elementos **internos**
(`#cli-locais`, `#cli-count`, `#cli-range-hint`) e **não** recriam o
`<details>`.

Confirme isso antes de confiar: se você descobrir algum caminho que reescreva
`ges-body` com a aba Clientes já montada, o `<details>` vai fechar sozinho e
você precisa do mesmo tratamento de estado que o 217. O Passo 4 tem um
checkbox para isso.

### Convenções deste repositório

- **JS vanilla, sem build.** `esc()` escapa; `nf()`/`brl()` formatam.
- **`lucide.createIcons()`** precisa rodar depois de injetar HTML com ícones
  `data-lucide`.
- **Comentários em português** explicando o *porquê*.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe do JS | `node --check web/app-gestao.js` | exit 0, sem saída |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |
| Teste dos locais | `bash deploy/test-clientes-locais.sh` | todos "ok", nenhuma "FALHA" |
| Teste do índice geo | `bash deploy/test-indice-geo.sh` | todos "ok", nenhuma "FALHA" |

⚠️ **A verificação no navegador é OBRIGATÓRIA neste repositório.**

## Escopo

**In scope** (único arquivo que você deve modificar):
- `web/app-gestao.js`

**Out of scope** (NÃO toque):
- `web/api/clientes.php` — o endpoint `?locais=1` não muda. Este plano é
  front-end.
- A guarda `LOC_SEQ` — **preserve**, não simplifique.
- O drilldown estado → cidade → filtro da lista (linhas 601-650) — continua
  igual, só passa a viver dentro do `<details>`.
- A ordem das outras seções da aba (período, totais, critério) — só o card de
  localização vira `<details>`.

## Git workflow

- Branch: `advisor/221-filtros-por-localizacao`
- Commits no estilo do repositório (conventional commits em português).
  Exemplo real: `feat(processos): remove os cards Producao por setor e Tempo medio por setor`
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: trocar o card por um `<details>` fechado, com o novo título

Em `web/app-gestao.js:369-376`, substitua o `<div class="card …">` por:

```js
    <details id="cli-locais-det" class="card rounded-2xl p-4 mb-3">
      <summary class="cursor-pointer flex items-center gap-2 text-sm font-display font-semibold text-white select-none">
        <i data-lucide="map-pin" class="w-4 h-4 text-brand-blue"></i>Filtros por localização
        <span class="text-[11px] text-slate-500 font-normal ml-1">clique num estado para ver as cidades, e numa cidade para filtrar os clientes abaixo</span>
      </summary>
      <div id="cli-locais" class="mt-3"></div>
    </details>
```

Note: **sem `open`** (nasce fechado), título exatamente **"Filtros por
localização"**, e o `<div id="cli-locais">` preservado com o mesmo id — é onde
`drawLocais()` escreve.

**Verify**:
```bash
node --check web/app-gestao.js
grep -c "Filtros por localização" web/app-gestao.js   # → 1
grep -c "Por localização" web/app-gestao.js           # → 1 (só o comentário da linha ~601)
```

### Passo 2: adiar o carregamento para a primeira abertura

Substitua a chamada do **boot** (linhas 458-462) por um carregamento preguiçoso
ligado ao evento `toggle` do `<details>`.

Crie uma função no escopo do módulo, perto de `fetchLocais`:

```js
/* Plano 221: a seção nasce fechada, então a consulta de locais — a mais lenta desta
   aba (ver a nota do plano 207 no onChange do período) — só roda quando o operador
   abre. Antes ela rodava no boot e a cada troca de período, mesmo sem ninguém olhar.
   `LOC_CARREGADO` evita refazer a busca a cada abre/fecha; a troca de período o
   invalida, para não mostrar número velho sob rótulo novo. */
let LOC_CARREGADO = false;

function carregaLocaisSeAberto() {
  const det = $('cli-locais-det');
  if (!det || !det.open || LOC_CARREGADO) return;
  LOC_CARREGADO = true;
  const el = $('cli-locais');
  if (el && !LOC_ROWS.length) el.innerHTML = '<p class="text-sm text-slate-500 py-2">Carregando…</p>';
  const s = ++LOC_SEQ;
  fetchLocais().then((r) => { if (s === LOC_SEQ) { LOC_ROWS = r; drawLocais(); } });
}
```

E ligue o evento, no mesmo lugar onde os outros handlers da aba são ligados
(perto da linha 458, onde estava a chamada antiga):

```js
  { const det = $('cli-locais-det'); if (det) det.addEventListener('toggle', carregaLocaisSeAberto); }
```

**Verify**:
```bash
node --check web/app-gestao.js
grep -c "LOC_CARREGADO" web/app-gestao.js      # → ≥ 3
grep -c "carregaLocaisSeAberto" web/app-gestao.js  # → ≥ 2
```

### Passo 3: a troca de período invalida, mas só recarrega se estiver aberto

Na troca de período (linhas 542-546), troque a chamada direta por invalidação +
recarga condicional. **Mantenha a guarda `LOC_SEQ`**:

```js
    /* Plano 207: a resposta antiga pode chegar depois da nova e deixar a tabela com os
       números de 7 dias sob o rótulo de 30, sem erro na tela — daí a guarda LOC_SEQ.
       Plano 221: se a seção estiver fechada, nem busca; marca como suja e a próxima
       abertura busca com o período novo. */
    LOC_CARREGADO = false; LOC_ROWS = []; LOC_CIDADES = []; LOC_UF_ABERTA = null;
    { const det = $('cli-locais-det');
      if (det && det.open) { const s = ++LOC_SEQ; fetchLocais().then((r) => { if (s === LOC_SEQ) { LOC_CARREGADO = true; LOC_ROWS = r; drawLocais(); } }); } }
```

⚠️ Zerar `LOC_ROWS` e `LOC_UF_ABERTA` é o que impede a seção de reabrir
mostrando os estados do período anterior com o drilldown de cidade antigo
aberto.

**Verify**: `node --check web/app-gestao.js` → exit 0

### Passo 4: verificar no navegador (obrigatório)

1. Suba: `php -S 127.0.0.1:8080 -t web`
2. Abra `http://127.0.0.1:8080/gestao.php` (aba **Clientes & Vendas**) com a
   aba **Network** do DevTools aberta (F12).
3. Confirme:
   - [ ] A seção nasce **fechada** e o título é **"Filtros por localização"**.
   - [ ] A tabela **Clientes & Vendas aparece logo abaixo**, sem precisar rolar
         por cima dos estados.
   - [ ] No carregamento da página, o Network **não mostra** nenhuma requisição
         a `clientes.php?locais=1`. ← este é o ganho de performance
   - [ ] Ao **abrir** a seção, a requisição `locais=1` aparece e a tabela de
         estados carrega.
   - [ ] Fechar e reabrir **não** dispara nova requisição (o cache
         `LOC_CARREGADO` funcionou).
   - [ ] Clicar num estado abre as cidades; clicar numa cidade filtra a lista
         de clientes abaixo e rola até ela (comportamento antigo intacto).
   - [ ] Com a seção **fechada**, trocar o período (7/14/30) **não** dispara
         requisição de `locais=1`.
   - [ ] Depois de trocar o período, **abrir** a seção busca de novo e os
         números refletem o período novo (compare o total de clientes de um
         estado em 7d vs 30d — devem ser diferentes).
   - [ ] 🔴 **A seção ABERTA continua aberta** depois de: trocar o período,
         clicar num estado, clicar numa cidade, e paginar a lista de clientes.
         Se ela fechar sozinha em algum desses, algum caminho está reescrevendo
         `ges-body` — aplique o tratamento de estado descrito na seção "A
         armadilha do `<details>`" (variável + `${ABERTO ? 'open' : ''}` +
         listener de `toggle`) antes de dar o plano por pronto.
4. Console (F12):
   - [ ] nenhum erro.

**Verify**: os 8 checkboxes, console limpo.

## Test plan

Não há teste de DOM neste repositório e este plano **não muda a API**, então não
há teste automatizado novo a escrever.

Rede de segurança (garante que o endpoint de locais e o índice geográfico não
regrediram):
```bash
bash deploy/test-clientes-locais.sh
bash deploy/test-indice-geo.sh
```
→ ambos: todos "ok", nenhuma "FALHA".

A verificação real é a do Passo 4 — em especial os dois checkboxes de Network,
que são a prova de que o carregamento preguiçoso funcionou.

## Done criteria

Todos devem valer:

- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `grep -c "Filtros por localização" web/app-gestao.js` → **1**
- [ ] `grep -c "cli-locais-det" web/app-gestao.js` → **≥ 3**
- [ ] `grep -c "LOC_CARREGADO" web/app-gestao.js` → **≥ 4**
- [ ] `grep -o "LOC_SEQ" web/app-gestao.js | wc -l` → **≥ 5**
      (a guarda foi preservada, não removida — hoje são 5 ocorrências)
- [ ] `bash deploy/test-clientes-locais.sh` → sem "FALHA"
- [ ] `bash deploy/test-indice-geo.sh` → sem "FALHA"
- [ ] Os 8 checkboxes do Passo 4 confirmados, console sem erro
- [ ] `git status` não mostra arquivo modificado além de `web/app-gestao.js`
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- O código nas linhas citadas não bater com "Estado atual".
- Você se vir removendo ou simplificando a guarda `LOC_SEQ` — ela existe por um
  bug real e medido (números de um período sob o rótulo de outro).
- Depois da mudança, abrir a seção mostrar números que **não** correspondem ao
  período selecionado no cartão acima. Isso significa que a invalidação do
  Passo 3 não pegou.
- O clique numa cidade deixar de filtrar a lista de clientes abaixo.

## Maintenance notes

- **O carregamento preguiçoso muda o momento da consulta, não a consulta.** A
  query continua sendo a mais cara desta aba. Se um dia a seção passar a nascer
  aberta de novo, o custo volta inteiro — e aí a saída é otimizar a query (há
  histórico neste projeto de índice composto resolvendo exatamente isso nesta
  mesma tabela).
- **O que revisar no PR**: (1) que `LOC_SEQ` continua em todas as chamadas;
  (2) que a troca de período invalida `LOC_ROWS` **e** `LOC_UF_ABERTA` — sem o
  segundo, reabrir mostra o drilldown antigo.
- **Fora deste plano de propósito**: mover fisicamente o bloco de Clientes &
  Vendas para cima do de localização. Encolher já põe a tabela no topo da
  rolagem, com diff muito menor. Se o operador ainda quiser a troca de ordem
  literal, é uma linha de mover — mas peça confirmação antes.
