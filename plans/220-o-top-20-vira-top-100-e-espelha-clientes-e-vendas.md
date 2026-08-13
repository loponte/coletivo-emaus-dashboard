# Plano 220: o Top 20 vira Top 100 e espelha as colunas de Clientes & Vendas

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/api/clientes.php web/app-gestao.js`
> Se algum arquivo mudou desde que este plano foi escrito, compare os trechos
> de "Estado atual" com o código vivo antes de prosseguir; se não baterem,
> trate como STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (mexe em SQL com interpolação — leia o Passo 1 com atenção)
- **Depends on**: none
- **Category**: direction
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

Pedido do operador (2026-08-12): *"top 20 trocar para top 100 de todos os
clientes, varejo e atacado (…) igual na parte de clientes e vendas, tem muitos
clientes que seria de atacado e está como varejo, estão com as informações
erradas (…) use como um espelho do clientes e vendas"*.

Duas coisas nesse pedido:

1. **O limite sobe de 20 para 100.** Hoje é impossível: o backend valida `n`
   contra um whitelist `[10, 15, 20]` e cai em 20 para qualquer outro valor.

2. **"Espelho do Clientes e Vendas"** — e aqui está a explicação de "as
   informações erradas". A tabela do Top 20 mostra só 5 colunas
   (#, Cliente, Local, Pedidos, Total gasto). Ela **não mostra a coluna
   Tipo**, que é onde vive a etiqueta *Atacado* / *Varejo*. Então quando o
   operador filtra "Top 20 de varejo" e reconhece ali um cliente que ele sabe
   ser de atacado, não tem como conferir na tela por que aquele cliente foi
   classificado assim.

   A regra existe e está documentada: **atacado = levou 10 peças ou mais em um
   único pedido** (`ATACADO_MIN_PECAS_PEDIDO`, decisão do operador em
   2026-08-06, plano 184). A tabela de Clientes mostra isso numa etiqueta com
   `title="Maior pedido: N peças"` — passando o mouse dá para ver o porquê. O
   Top 20 não mostra nada disso.

   **Este plano não muda a regra de classificação.** Ele passa a exibi-la, para
   que o operador possa ver o critério em vez de adivinhá-lo. Se, com a coluna
   à vista, ficar claro que a regra em si precisa mudar, isso é outra decisão e
   outro plano.

**Decisão do operador (2026-08-12), já tomada**: o Top 100 **continua sendo um
ranking histórico**, ignorando o filtro de período, com o aviso que já existe
na tela. Não o faça seguir o calendário.

## Estado atual

Dois arquivos.

### A. Backend — `web/api/clientes.php`

**O whitelist que trava em 20** — linhas 130-133:

```php
// Top N (Plano 066; reusado pelo 069): recorte=top&n=10|15|20; `top20` é alias fixo de n=20.
$isTop = ($recorte === 'top' || $recorte === 'top20');
$n = ($recorte === 'top20') ? 20
   : (in_array((int)($_GET['n'] ?? 20), [10, 15, 20], true) ? (int)$_GET['n'] : 20);
```

**Onde `$n` entra no SQL** — linha 350-351:

```php
if ($isTop) {
  $rowsSql .= " LIMIT $n ";   // $n é inteiro validado do whitelist [10,15,20] — seguro interpolar
```

🔴 **Leia isto antes de tocar no código**: `$n` é **interpolado direto na
string SQL**, sem bind. Isso é seguro **hoje** unicamente porque o whitelist da
linha 133 garante que `$n` só pode ser 10, 15 ou 20 — qualquer outra coisa vira
20. Se você trocar o whitelist por um `(int)` solto, por um `max()`, ou por
qualquer validação que aceite valor arbitrário do request, você abre uma
**injeção de SQL**. A validação por whitelist é a única coisa segurando isso.
Mantenha o whitelist; só acrescente o 100 nele.

**Os campos que o endpoint já devolve** (não precisa criar nada) — linhas
332-347, o `$selectCols` usado tanto pela lista quanto pelo Top:

```php
$selectCols = "
  c.id AS cliente_id, c.nome, c.email, c.tipo, c.cidade, c.estado,
  COALESCE(agg.cidade_entrega, c.cidade) AS local_cidade,
  COALESCE(agg.estado_entrega, c.estado) AS local_estado,
  (c.tipo = 'PJ') AS pessoa_juridica,
  (COALESCE(pecas.max_pecas_pedido, 0) >= {$minPecas}) AS atacado,
  COALESCE(pecas.max_pecas_pedido, 0) AS max_pecas_pedido,
  COALESCE(agg.total_pedidos, 0) AS total_pedidos,
  COALESCE(agg.total_gasto, 0.0) AS total_gasto,
  agg.ultima_compra,
  CASE WHEN agg.ultima_compra IS NULL THEN NULL
       ELSE CAST(julianday('now') - julianday(agg.ultima_compra) AS INTEGER) END AS dias_sem_comprar
";
```

Ou seja: `atacado`, `pessoa_juridica`, `max_pecas_pedido`, `dias_sem_comprar` e
`ultima_compra` **já vêm na resposta do Top**. O front simplesmente não os usa.

**A regra de atacado** — `web/inc/clientes_db.php:27-43`:

```php
/* Quantas peças, NUM ÚNICO PEDIDO, fazem de alguém cliente de atacado. */
const ATACADO_MIN_PECAS_PEDIDO = 10;
```

### B. Front — `web/app-gestao.js`

**Estado e título** — linha 223 e 551-557:

```js
let CLI_TOP_PUBLICO = 'varejo';   // público da seção Top 20 — nasce em VAREJO (ver passo 5)
```

```js
// Seção Top 20 (Plano 066): read-only, sem drilldown, imune ao filtro corrente da lista.
// Busca própria em recorte=top&n=20 por total_gasto desc — não reusa CLI_ROWS.
async function fetchTop20() {
  const el = $('cli-top20'); if (!el) return;
  const rotulo = { varejo: 'de varejo', atacado: 'de atacado', todos: '' }[CLI_TOP_PUBLICO] || '';
  const tt = $('cli-top20-titulo');
  if (tt) tt.textContent = `Top 20 ${rotulo} — quem mais gastou`.replace('  ', ' ');
  const j = await fetch(`api/clientes.php?recorte=top&n=20&publico=${CLI_TOP_PUBLICO}&sort=total_gasto&dir=desc`, { cache: 'no-store' })
```

**A tabela que precisa virar espelho** — linhas 565-580 (dentro de
`fetchTop20`). Hoje são 5 colunas:

```js
  const body = rows.map((c, i) => `<tr class="border-t border-line">
    <td class="py-2 pr-3 text-slate-500 tnum text-right">${i + 1}</td>
    <td class="py-2 pr-4 text-white min-w-0"><div class="min-w-0">${esc(c.nome || '—')}${c.email ? `<br><span class="text-[11px] text-slate-500">${esc(c.email)}</span>` : ''}</div></td>
    <td class="py-2 pr-4 text-slate-400">${esc([c.cidade, c.estado].filter(Boolean).join(' / ') || '—')}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
    <td class="py-2 text-slate-300 tnum whitespace-nowrap">${brl(c.total_gasto)}</td></tr>`).join('');
```

⚠️ Note que ela usa `c.cidade`/`c.estado` (o **cadastro**), enquanto a tabela
de Clientes usa `local_cidade`/`local_estado` (a **entrega mais recente**) — ver
o comentário do plano 204 em `web/app-gestao.js:710-714`, que explica por que a
entrega é a coluna certa. Ao espelhar, use `local_cidade`/`local_estado`.

**O aviso de filtro ativo (mantenha)** — linhas 581-586:

```js
  /* Avisar é mais barato — e mais honesto — do que fazer o Top 20 seguir o filtro:
     ele é um ranking HISTÓRICO por decisão do plano 066, e mudá-lo mudaria o que a
     seção significa. O defeito real era ignorar o filtro EM SILÊNCIO. */
  const comFiltro = CLI_DE || CLI_ATE || CLI_PUBLICO !== 'todos' || CLI_INATIVO;
```

**O EXEMPLAR a espelhar — a tabela de Clientes**, `web/app-gestao.js:696-702`
(a etiqueta) e 762-767 (o cabeçalho):

```js
  const tipoTag = (c) => {
    const pj = c.pessoa_juridica * 1 ? gesTag('PJ', C.violet) : '';
    const tag = c.atacado * 1
      ? `<span title="Maior pedido: ${nf(c.max_pecas_pedido)} peças">${gesTag('Atacado', C.amber)}</span>`
      : gesTag('Varejo', C.slate);
    return tag + (pj ? ' ' + pj : '');
  };
```

```js
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Tipo</th>
      <th class="pb-2 pr-4 font-medium">Local</th>…
```

E o "sem comprar", linha 692:
```js
  const diasTxt = (c) => c.dias_sem_comprar == null ? 'nunca comprou' : `${nf(c.dias_sem_comprar)} dias`;
```

### Convenções deste repositório

- **PHP sem framework**, PDO com bind nomeado. Interpolação em SQL só quando o
  valor vem de whitelist do próprio código — e sempre com comentário dizendo
  por quê (veja a linha 351 e o comentário de `$minPecas` na linha 146-151).
- **JS vanilla, sem build.** `esc()` escapa, `nf()`/`brl()` formatam, `tnum` é
  a classe de números tabulares, `gesTag()` desenha as etiquetas.
- **Comentários em português** explicando o *porquê*.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe do PHP | `php -l web/api/clientes.php` | `No syntax errors detected` |
| Sintaxe do JS | `node --check web/app-gestao.js` | exit 0, sem saída |
| Teste do público/Top | `bash deploy/test-clientes-publico.sh` | todos "ok", nenhuma "FALHA" |
| Teste do atacado | `bash deploy/test-clientes-atacado.sh` | todos "ok", nenhuma "FALHA" |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |

⚠️ **A verificação no navegador é OBRIGATÓRIA neste repositório.**

## Escopo

**In scope**:
- `web/api/clientes.php` (só o whitelist da linha 133 e o comentário da 130)
- `web/app-gestao.js` (a função `fetchTop20` e o rótulo/estado ligados a ela)
- `deploy/test-clientes-publico.sh` (acrescentar um caso para `n=100`)

**Out of scope** (NÃO toque):
- `web/inc/clientes_db.php` e a constante `ATACADO_MIN_PECAS_PEDIDO` — **a
  regra de classificação não muda neste plano**. Só passa a ser exibida.
- O `LIMIT :per OFFSET :offset` da lista paginada (linha 353) — outro caminho,
  já usa bind, não mexa.
- A **divergência consciente** documentada nas linhas 156-161 de
  `web/api/clientes.php` (esta aba corta só por `cancelado = 0`, enquanto
  metas/cupons usam `PEDIDO_PAGO_SQL`). Está lá de propósito, com decisão do
  operador registrada. Mudar faria o "total gasto" cair na tela. **Não alinhe.**
- Fazer o Top seguir o período — decisão explícita do operador em contrário.
- `web/app-metas.js` — a outra lista de "top clientes" tem plano próprio (219).

## Git workflow

- Branch: `advisor/220-top-100-espelho`
- Commits no estilo do repositório (conventional commits em português).
  Exemplo real: `feat(processos): API devolve meta e feito TOTAIS por setor`
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: abrir o whitelist para 100 (com cuidado)

Em `web/api/clientes.php:132-133`, acrescente `100` ao array — **sem mudar a
forma da validação**:

```php
// Top N (Plano 066; reusado pelo 069): recorte=top&n=10|15|20|100; `top20` é alias fixo de n=20.
// Plano 220: o 100 entrou para o "Top 100" da aba Clientes. O whitelist é o que
// mantém seguro o `LIMIT $n` interpolado lá embaixo (linha ~351) — se algum dia
// alguém trocar isto por (int) solto, vira injeção de SQL.
$isTop = ($recorte === 'top' || $recorte === 'top20');
$n = ($recorte === 'top20') ? 20
   : (in_array((int)($_GET['n'] ?? 20), [10, 15, 20, 100], true) ? (int)$_GET['n'] : 20);
```

Atualize também o comentário da linha 351 para citar o novo whitelist:
```php
  $rowsSql .= " LIMIT $n ";   // $n é inteiro validado do whitelist [10,15,20,100] — seguro interpolar
```

E o comentário do topo do arquivo, linha 4, que documenta os parâmetros.

**Verify**:
```bash
php -l web/api/clientes.php
grep -n "10, 15, 20, 100" web/api/clientes.php
```
→ `No syntax errors detected` e 1 linha encontrada.

### Passo 2: provar que o backend aceita 100 e recusa lixo

Acrescente casos ao script `deploy/test-clientes-publico.sh`, seguindo o padrão
que já existe nele (o script sobe `php -S`, monta banco sintético e confere o
JSON com a função `check`). Cubra:

1. `?recorte=top&n=100` devolve **até 100 linhas** (com o fixture atual, devolve
   o total de clientes que existirem — o importante é que **não** seja cortado
   em 20).
2. `?recorte=top&n=99` (fora do whitelist) cai em **20**, não em 99 e nunca em
   erro 500.
3. `?recorte=top&n=100&publico=atacado` continua respeitando o público.
4. Um `n` malicioso — por exemplo `?recorte=top&n=1%20UNION%20SELECT` — devolve
   **20** e status 200, provando que o whitelist barrou.

**Verify**: `bash deploy/test-clientes-publico.sh` → todos "ok", nenhuma
"FALHA". E `bash deploy/test-clientes-atacado.sh` → idem (garante que a regra
de atacado não regrediu).

### Passo 3: front — pedir 100 e renomear a seção

Em `web/app-gestao.js`:

- Troque `n=20` por `n=100` na URL do `fetch` (linha 559).
- Troque o texto do título (linha 557) de `Top 20 ${rotulo}` para
  `Top 100 ${rotulo}`.
- Renomeie o comentário da linha 551-552 para refletir o novo tamanho e
  registrar a decisão:

```js
// Seção Top 100 (Plano 066, ampliada no 220): read-only, sem drilldown, imune ao
// filtro corrente da lista. Busca própria em recorte=top&n=100 por total_gasto desc.
// HISTÓRICO de propósito — decisão do operador em 2026-08-12: o ranking é da base
// inteira, não da janela. Por isso o aviso de "filtros ativos" logo abaixo.
```

⚠️ **Não renomeie** os ids `cli-top20`, `cli-top20-titulo`, nem o atributo
`data-top20p` / a classe `.top20p-btn`. Eles aparecem em vários pontos do
arquivo (linhas 402-408, 450-451, 466-467, 554-556) e renomear tudo é diff
grande, sem ganho e com risco de deixar um ponto para trás. **Só o texto
visível ao usuário muda.** Se quiser deixar isso claro para quem ler depois,
acrescente um comentário de uma linha ao lado do id.

**Verify**:
```bash
node --check web/app-gestao.js
grep -c "n=100" web/app-gestao.js      # → 1
grep -c "Top 100" web/app-gestao.js    # → 1
```

### Passo 4: espelhar as colunas de Clientes & Vendas

Ainda em `fetchTop20`, reescreva a tabela para ter as **mesmas colunas** da
tabela de Clientes, mantendo a coluna `#` da posição no ranking.

Colunas-alvo, nesta ordem:
`#` · `Cliente` · `Tipo` · `Local` · `Sem comprar` · `Última compra` ·
`Pedidos` · `Total gasto`

Reuse os helpers que **já existem no mesmo arquivo** — não escreva outros:

- `tipoTag(c)` — linha 696. ⚠️ Hoje ela é definida **dentro** de
  `drawClientesTable()`, então não está visível em `fetchTop20`. Mova-a (e
  `diasTxt`, linha 692) para o escopo do módulo, junto dos outros helpers do
  topo do arquivo, e faça todas as chamadas usarem a mesma cópia. **Não duplique
  o corpo da função** — se as duas telas divergirem, a etiqueta de atacado passa
  a dizer coisas diferentes em cada tabela, que é exatamente o problema que
  este plano existe para resolver.

  ⚠️ **Cada uma tem HOJE 3 usos, não 1**: a definição, a tabela desktop
  (linhas 720 e 722) e o **card mobile** (linhas 740 e 745) — a tela de Clientes
  renderiza duas vezes, `hidden md:table` para desktop e cards `md:hidden` para
  celular. Ao mover as funções para o escopo do módulo, confirme que os **três**
  pontos continuam funcionando. Rode
  `grep -n "tipoTag\|diasTxt" web/app-gestao.js` antes e depois e compare.
- `dmy(c.ultima_compra)` para a data.
- `local_cidade`/`local_estado` para o Local (**não** `cidade`/`estado`).

Forma-alvo do corpo:

```js
  const body = rows.map((c, i) => `<tr class="border-t border-line">
    <td class="py-2 pr-3 text-slate-500 tnum text-right">${i + 1}</td>
    <td class="py-2 pr-4 text-white min-w-0"><div class="min-w-0">${esc(c.nome || '—')}${c.email ? `<br><span class="text-[11px] text-slate-500">${esc(c.email)}</span>` : ''}</div></td>
    <td class="py-2 pr-4">${tipoTag(c)}</td>
    <td class="py-2 pr-4 text-slate-400">${esc([c.local_cidade, c.local_estado].filter(Boolean).join(' / ') || '—')}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${diasTxt(c)}</td>
    <td class="py-2 pr-4 text-slate-400 whitespace-nowrap">${dmy(c.ultima_compra)}</td>
    <td class="py-2 pr-4 text-slate-300 tnum">${nf(c.total_pedidos)}</td>
    <td class="py-2 text-slate-300 tnum whitespace-nowrap">${brl(c.total_gasto)}</td></tr>`).join('');
```

E o cabeçalho, com as mesmas classes da tabela de Clientes (`font-medium` é
obrigatório — sem ele o `<th>` herda o **bold** padrão do navegador):

```js
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-3 font-medium text-right">#</th>
      <th class="pb-2 pr-4 font-medium">Cliente</th>
      <th class="pb-2 pr-4 font-medium">Tipo</th>
      <th class="pb-2 pr-4 font-medium">Local</th>
      <th class="pb-2 pr-4 font-medium">Sem comprar</th>
      <th class="pb-2 pr-4 font-medium">Última compra</th>
      <th class="pb-2 pr-4 font-medium">Pedidos</th>
      <th class="pb-2 font-medium">Total gasto</th></tr></thead>
```

⚠️ Aumente o `min-w-[…]` da `<table>` se necessário — são 8 colunas agora, e a
de Clientes usa `min-w-[720px]`.

**Verify**: `node --check web/app-gestao.js` → exit 0.

### Passo 5: verificar no navegador (obrigatório)

1. Suba: `php -S 127.0.0.1:8080 -t web`
2. Abra `http://127.0.0.1:8080/gestao.php` (aba **Clientes & Vendas**), role
   até a seção do Top.
3. Confirme:
   - [ ] O título diz **"Top 100 de varejo — quem mais gastou"**.
   - [ ] A tabela traz as 8 colunas na ordem acima.
   - [ ] A coluna **Tipo** mostra a etiqueta Atacado/Varejo, e passar o mouse
         sobre "Atacado" mostra *"Maior pedido: N peças"*.
   - [ ] A fonte do cabeçalho está igual à da tabela de Clientes logo acima
         (cinza, maiúscula, **sem negrito**).
   - [ ] Trocar entre **varejo / atacado / todos** recarrega a lista e o título
         acompanha.
   - [ ] Em **todos**, a lista traz mais de 20 linhas (conte: deve chegar perto
         de 100, ou ao total de clientes se a base local for menor).
   - [ ] Aplicar um filtro na lista de cima faz aparecer o aviso amarelo
         *"Você tem filtros ativos na lista acima — este ranking não os usa"*, e
         o ranking **não muda** (é histórico de propósito).
4. Console (F12):
   - [ ] nenhum erro.

**Verify**: os 7 checkboxes, console limpo.

## Test plan

**Testes a escrever** — em `deploy/test-clientes-publico.sh` (Passo 2), no
padrão da função `check` que o script já usa:

| Caso | Espera |
|---|---|
| `recorte=top&n=100` | mais de 20 linhas (não cortado em 20) |
| `recorte=top&n=99` | exatamente 20 (fora do whitelist → default) |
| `recorte=top&n=100&publico=atacado` | só clientes de atacado |
| `recorte=top&n=<injeção SQL>` | 20 linhas, HTTP 200, sem erro |

Use como padrão estrutural o próprio `deploy/test-clientes-publico.sh`, que já
cobre "Top 20 de varejo".

Rede de segurança:
```bash
bash deploy/test-clientes-publico.sh
bash deploy/test-clientes-atacado.sh
```
→ ambos: todos "ok", nenhuma "FALHA".

## Done criteria

Todos devem valer:

- [ ] `php -l web/api/clientes.php` → `No syntax errors detected`
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `grep -c "10, 15, 20, 100" web/api/clientes.php` → 1
- [ ] `grep -c "n=100" web/app-gestao.js` → 1
- [ ] `grep -c "Top 100" web/app-gestao.js` → 1
- [ ] `grep -o "tipoTag" web/app-gestao.js | wc -l` → **≥ 4**
      ⚠️ **hoje, antes da sua mudança, já são 3**: a definição (linha 696), o
      uso na tabela desktop (720) e o uso no card mobile (740). O seu uso novo
      no Top 100 é o 4º. Se der 3, você não ligou a coluna Tipo; se der 5+ com
      duas linhas contendo `const tipoTag`, você **duplicou** a função em vez de
      mover para o escopo do módulo — corrija.
- [ ] `grep -c "const tipoTag" web/app-gestao.js` → **1** (uma definição só)
- [ ] `grep -c "const diasTxt" web/app-gestao.js` → **1** (uma definição só)
- [ ] `grep -c "ATACADO_MIN_PECAS_PEDIDO" web/inc/clientes_db.php` → ≥ 1 e o
      valor continua **10** (a regra não mudou)
- [ ] `bash deploy/test-clientes-publico.sh` → sem "FALHA", incluindo os 4 casos
      novos
- [ ] `bash deploy/test-clientes-atacado.sh` → sem "FALHA"
- [ ] Os 7 checkboxes do Passo 5 confirmados no navegador, console sem erro
- [ ] `git status` não mostra arquivo fora da lista de escopo
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- O código nas linhas citadas não bater com "Estado atual".
- Você se vir tentado a trocar a validação de `$n` por algo que não seja
  whitelist (`(int)`, `min()`, `max()`, regex) — **isso é uma injeção de SQL**
  esperando acontecer, porque `$n` é interpolado na query. Pare e reporte.
- A resposta do endpoint com `n=100` demorar visivelmente mais que com `n=20`
  (mais de ~2 s a quente). Reporte o tempo medido: pode ser que o Top precise
  de índice, e isso é decisão separada. ⚠️ Meça **quente contra quente**, com
  repetição — neste banco a primeira leitura a frio pode dar 100× o valor real.
- Você concluir que precisa mudar `ATACADO_MIN_PECAS_PEDIDO` para o operador
  ver o que espera. A regra é decisão dele, de 2026-08-06; mudá-la altera
  números em várias telas e exige aprovação nova.

## Maintenance notes

- **`tipoTag` e `diasTxt` passaram a ser compartilhadas** entre a tabela de
  Clientes e o Top 100. Quem for mudar a etiqueta de atacado agora muda as duas
  telas de uma vez — que é o objetivo. Se algum dia precisarem divergir,
  divirjam com um parâmetro, não com uma cópia.
- **O `LIMIT $n` interpolado é dívida conhecida.** Ele é seguro pelo whitelist,
  e o comentário na linha 351 diz isso. Se um dia o Top precisar de N livre
  (ex.: "mostrar todos"), a hora de trocar para bind (`LIMIT :n` com
  `PDO::PARAM_INT`) é essa — não antes, para não mexer no que funciona.
- **O que revisar no PR**: (1) que o whitelist continua whitelist; (2) que
  `tipoTag` não foi duplicada; (3) que o Local usa `local_cidade` e não
  `cidade` — usar o cadastro em vez da entrega já causou o bug do plano 204,
  em que 15% das linhas mostravam outra cidade sob o chip do filtro.
- **Deixado de fora de propósito**: paginação no Top 100. Cem linhas cabem numa
  rolagem e paginar traria de volta a pergunta "o ranking é da página ou da
  base?". Se um dia virar Top 500, aí sim.
