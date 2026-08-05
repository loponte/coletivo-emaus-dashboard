# Plan 169: na Loja, o intervalo personalizado conta dinheiro devolvido como receita

> ✅ **EXECUTADO E REVISADO em 05/08/2026** — branch
> `worktree-agent-a3105b41881fa158b`, commits `fc186c2` + `7cc8732`. Aguarda merge
> (decisão do operador). Detalhes da verificação em `plans/README.md`.
>
> 🔴 **ERRATA — o número deste plano está errado.** Onde se lê **3,03% /
> R$ 8.143,80 / 36 pedidos** como a queda de receita, o correto é **5,59% /
> R$ 15.041,15 / 39 pedidos**. Erro de aritmética de quem escreveu: subtraí só a
> linha "Pagamento devolvido" e esqueci que o `PEDIDO_PAGO_SQL` também exclui
> "Pagamento em análise" (2 pedidos, R$ 6.797,00) e "Aguardando pagamento"
> (1 pedido, R$ 100,35). ANTES R$ 269.018,66 → DEPOIS **R$ 253.977,51**.
> Os 3,03% seguem corretos **como a fatia do devolvido**, não como o total.
> Os comentários gravados no código já usam o número certo.

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 2be5bed..HEAD -- web/app-loja.js web/api/loja_vendas.php web/inc/clientes_db.php web/app-shared.js`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MÉDIO — **a receita mostrada no intervalo personalizado vai CAIR.** É o ponto.
- **Depends on**: nenhum (o Plano 168 mexe no mesmo arquivo, mas em região distinta —
  ver "Interação com o plano 168")
- **Category**: bug (correctness — número errado com cara de certo)
- **Planned at**: commit `2be5bed`, 2026-08-04

## Why this matters

Na página **Loja**, o mesmo período dá **duas receitas diferentes** conforme você
o pede. Escolher "30 dias" no chip e escolher um intervalo personalizado de 30 dias
não devolvem o mesmo número — e nada na tela avisa.

São **duas divergências empilhadas**. A segunda é a grave.

### Divergência 1: fontes diferentes (conhecida, documentada)

- **Presets** (7/14/30/60/90) leem o **sqlite do host ao vivo**, alimentado pelo
  webhook da Loja Integrada em tempo real (`sobreporVendasVivo()` →
  `api/loja_vendas.php`).
- **Intervalo personalizado** lê `LOJA.pedidos`, que vem do **snapshot
  `web/data/loja.json`**, gerado no Mac — tão velho quanto a última coleta.

### Divergência 2: critérios diferentes — e o custom conta dinheiro devolvido

Esta não estava documentada em lugar nenhum, e é a que importa.

O painel inteiro tem **uma** definição de venda paga, em
`web/inc/clientes_db.php:25`:

```php
const PEDIDO_PAGO_SQL = "cancelado = 0 AND situacao NOT LIKE '%ancelad%' AND situacao NOT LIKE '%agamento%'";
```

Ela exclui cancelado, `%ancelad%` (Cancelado) e `%agamento%` — que apanha
"Pagamento devolvido", "Aguardando pagamento" e "Pagamento em análise". **Nove
arquivos usam essa constante.**

O caminho do intervalo personalizado **não usa nenhum critério**:

```js
// web/app-loja.js:217-224
function windowFromRange(de, ate) {
  const ped = (LOJA.pedidos || []).filter((p) => {
    const d = String(p.data || '').slice(0, 10);
    return d && d >= de && d <= ate;
  });
  const receita = ped.reduce((s, p) => s + (Number(p.total) || 0), 0);
```

Filtra **só por data**. Soma tudo.

**Medido no `web/data/loja.json` atual (04/08/2026), 1.206 pedidos:**

| situação | pedidos |
|---|---|
| Pedido Entregue | 760 |
| Pedido Pago | 149 |
| Pedido Enviado | 127 |
| Pedido em separação | 88 |
| **Pagamento devolvido - sem retorno de item** | **36** |
| Faturado | 31 |
| Pedido pronto para retirada | 11 |
| **Pagamento em análise** | **2** |
| **Aguardando pagamento** | **1** |
| Em produção | 1 |

| | |
|---|---|
| Receita somando tudo (o que o intervalo faz hoje) | **R$ 269.018,66** |
| Dentro disso, "Pagamento devolvido" | **R$ 8.143,80** (36 pedidos) |
| **Inflação do intervalo personalizado** | **+3,03%** |

**É exatamente o mesmo dinheiro que o Plano 153 já tirou dos presets** — dinheiro
que voltou para o cliente, contado como receita. Os presets foram corrigidos; o
caminho do intervalo personalizado **nunca foi alinhado** e ainda tem o bug antigo.

O comentário em `web/app-loja.js:334-338` até descreve a divergência de critério
entre snapshot e endpoint — mas só como característica da troca de fonte nos
presets. Ninguém notou que o intervalo personalizado ficou no lado errado.

> **Aviso para o operador, no relatório final**: depois deste plano, a receita
> mostrada em intervalo personalizado **cai ~3%**. É correção, não regressão — é o
> mesmo ajuste que a página Loja já sofreu em 27/07 nos presets.

## Current state

### O caminho do intervalo (`web/app-loja.js:214-243`)

```js
// ---------- janelado (7/14/30/60/90d) ----------
// Agrega KPIs + ranking a partir dos pedidos crus (Plan 013) num intervalo [de,ate].
// Mesma forma de LOJA.windows[w] → renderKPIs/MaisVendidos/Ranking funcionam sem mudança.
function windowFromRange(de, ate) {
  const ped = (LOJA.pedidos || []).filter((p) => {
    const d = String(p.data || '').slice(0, 10);
    return d && d >= de && d <= ate;
  });
  const receita = ped.reduce((s, p) => s + (Number(p.total) || 0), 0);
  const n = ped.length;
  const cliCount = {};
  const by = {};
  ped.forEach((p) => {
    if (p.cliente_id) cliCount[p.cliente_id] = (cliCount[p.cliente_id] || 0) + 1;
    (p.itens || []).forEach((it) => {
      const pid = String(it.produto_id || it.sku || it.nome || '—');
      const b = (by[pid] ||= { nome: it.nome || '(produto)', sku: it.sku || '', qty: 0, receita: 0, produto_id: it.produto_id });
      b.qty += Number(it.qtd) || 0;
      b.receita += Number(it.subtotal) || 0;
    });
  });
  const nCli = Object.keys(cliCount).length;
  const recompra = nCli ? Math.round(Object.values(cliCount).filter((x) => x >= 2).length / nCli * 100) : null;
  const vals = Object.values(by);
  return {
    overview: { pedidos: n, receita, ticket_medio: n ? receita / n : 0, recompra_pct: n ? recompra : null },
    mais_vendidos: [...vals].sort((a, b) => b.qty - a.qty),
    ranking_receita: [...vals].sort((a, b) => b.receita - a.receita),
  };
}
```

### Onde ele é escolhido (`web/app-loja.js:253-258`)

```js
  if (lbl) {
    lbl.textContent = custom
      ? `intervalo ${dmy(LOJA_RANGE.de)} a ${dmy(LOJA_RANGE.ate)} · a IA segue na janela selecionada`
      : (faltando ? `a janela de ${LOJA_WINDOW} não veio na última coleta — ...` : '');
  }
  const win = custom ? windowFromRange(LOJA_RANGE.de, LOJA_RANGE.ate) : ((LOJA.windows || {})[LOJA_WINDOW] || {});
```

### O endpoint ao vivo (`web/api/loja_vendas.php:1-38`)

```php
/* api/loja_vendas.php — janelas de venda calculadas AO VIVO do sqlite (Plano 153).
   SOMENTE LEITURA.
   ...
   GET ?janelas=7d,14d,30d,60d,90d   (default: as 5, na ordem do painel)
   -> { criterio, receita_estimada, janelas: { "7d": {overview, mais_vendidos,
        ranking_receita}, ... } }

   A forma de cada janela é a MESMA do `loja.json` de propósito — o front usa as duas fontes
   de forma intercambiável, então divergir aqui quebra o painel em silêncio. */
...
// Janelas do painel = as MESMAS de collector/analyze.py WINDOWS. Fonte única lá, espelho aqui;
const JANELAS_DIAS = ['7d' => 7, '14d' => 14, '30d' => 30, '60d' => 60, '90d' => 90];
const TOP_N = 12;   // = TOP_N do loja_analyze.py

$pedidas = array_filter(array_map('trim', explode(',', (string)($_GET['janelas'] ?? ''))));
$janelas = $pedidas ? array_intersect_key(JANELAS_DIAS, array_flip($pedidas)) : JANELAS_DIAS;
if (!$janelas) { http_response_code(400); exit('{"ok":false,"error":"janela inválida"}'); }
```

Ele já calcula tudo em SQL sobre a tabela viva. **A única coisa que o prende às 5
janelas é a constante `JANELAS_DIAS`** — a consulta em si não sabe se o recorte veio
de "30 dias" ou de duas datas.

### O EXEMPLAR de validação de/ate (`web/api/relatorios_loja.php:40-56`) — já em produção

```php
 || !checkdate((int) substr($ate, 5, 2), (int) substr($ate, 8, 2), (int) substr($ate, 0, 4))) {
  json_out(['ok' => false, 'error' => 'datas inválidas'], 400);
}
if ($de > $ate) json_out(['ok' => false, 'error' => 'a data inicial não pode ser maior que a final'], 400);

/* Teto de segurança: 10 anos de "vendas por data" são ~3.650 linhas, tudo bem; já
   "produtos" sem teto varre 144 mil itens. 366 dias cobre qualquer comparação de
   ano contra ano e mantém a consulta barata. */
if ((strtotime($ate) - strtotime($de)) / 86400 > 366) {
  json_out(['ok' => false, 'error' => 'intervalo máximo de 366 dias'], 400);
}

$PAGO = PEDIDO_PAGO_SQL;   // fonte única — NUNCA reescrever o predicado aqui
/* Mesmo predicado com o alias `p.`. Montado por str_replace da constante, e não
   reescrito à mão: reescrever foi exatamente como as duas cópias divergiram da
   primeira vez (ver inc/clientes_db.php:22-25). */
$PAGO_P = str_replace(['cancelado', 'situacao'], ['p.cancelado', 'p.situacao'], PEDIDO_PAGO_SQL);
```

### O predicado já espelhado em JS (`web/app-gestao.js:583-589`)

```js
function sitColor(situacao, cancelado) {
  if (cancelado) return C.red;
  const s = String(situacao || '').toLowerCase();
  if (s.includes('ancelad')) return C.red;
  if (s.includes('agamento')) return C.amber;   // "Aguardando pagamento", "Pagamento devolvido/em análise"
  return C.green;                                // o que sobra é o conjunto que o painel conta como pago
}
```

Ou seja: o predicado **já existe em JS**, para colorir chips. `windowFromRange` é
o único lugar do painel que soma dinheiro sem aplicá-lo.

## Files in scope

- `web/api/loja_vendas.php` — aceitar `de`/`ate`
- `web/app-loja.js` — usar o endpoint no intervalo, e consertar o predicado do fallback
- `web/app-shared.js` — um helper `pedidoPago()` (uma casa só para o predicado em JS)

## Files explicitly OUT of scope

- **`web/inc/clientes_db.php`** — `PEDIDO_PAGO_SQL` é a fonte única e está **certa**. Ler, nunca reescrever.
- **`web/api/relatorios_loja.php`** — é o exemplar de validação. Copiar o padrão, não editar o arquivo.
- **`web/app-gestao.js` (`sitColor`)** — devolve três cores (vermelho/âmbar/verde), não um booleano; não é o mesmo contrato. Deixe como está; o Passo 3 só acrescenta um comentário de referência cruzada.
- **`collector/`** — o snapshot continua sendo gerado igual. Este plano muda quem o painel consulta, não o que a coleta produz.
- **A IA da Loja** — continua na janela. Fora de escopo.

## Interação com o plano 168

O Plano 168 também toca `web/app-loja.js`, mas **em outra região**: ele mexe em
`bindPeriods()` (~linha 660, o seletor) e no markup de `web/loja.php`. Este plano
mexe em `windowFromRange` (~linha 217) e `renderWindow` (~linha 245). Não há
sobreposição de linhas. Se os dois forem executados em paralelo em worktrees
separadas, o merge é limpo — mas **confira** antes de mesclar.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe PHP | `php -l web/api/loja_vendas.php` | `No syntax errors` |
| Sintaxe JS | `node --check web/app-loja.js` | exit 0 |
| Medir a diferença | ver Step 4 | os dois números e a diferença |

Não há test runner. A prova deste plano é numérica (Step 4), não um teste unitário.

## Steps

### Step 1: o endpoint aceita um intervalo

Em `web/api/loja_vendas.php`, **depois** da montagem de `$janelas` e **antes** da
consulta, acrescente o modo intervalo. Copie a validação de
`web/api/relatorios_loja.php:36-50` (regex de formato + `checkdate` + `de <= ate` +
teto de 366 dias) — **não invente validação nova**.

O contrato: `GET api/loja_vendas.php?de=YYYY-MM-DD&ate=YYYY-MM-DD` devolve a **mesma
forma**, com uma única chave `"custom"` em `janelas`:

```json
{ "ok": true, "criterio": "...", "receita_estimada": {...},
  "janelas": { "custom": { "overview": {...}, "mais_vendidos": [...], "ranking_receita": [...] } } }
```

A consulta que já existe recorta por um intervalo de datas calculado a partir de
`$dias`; no modo novo, o intervalo vem de `$de`/`$ate` direto. **Não duplique o
SQL** — parametrize o trecho que hoje calcula as bordas da janela.

Documente no cabeçalho do arquivo, junto da linha do `GET`:

```
   GET ?de=YYYY-MM-DD&ate=YYYY-MM-DD   (intervalo exato; devolve janelas.custom)
   Existe porque o intervalo personalizado da página Loja era o ÚNICO caminho do
   painel que somava receita SEM o PEDIDO_PAGO_SQL — contava "Pagamento devolvido"
   como venda (+3,03% medido em 04/08/2026) e lia o snapshot do Mac em vez do
   sqlite vivo. Plano 169.
```

⚠️ O predicado tem que sair de `PEDIDO_PAGO_SQL` por `str_replace`, como as linhas
já existentes fazem. **Nunca reescrever o predicado à mão** — o comentário no
`relatorios_loja.php` explica que foi exatamente assim que duas cópias divergiram.

**Verify**:

```bash
php -l web/api/loja_vendas.php
grep -c 'PEDIDO_PAGO_SQL' web/api/loja_vendas.php     # esperado: >= 1
grep -c "cancelado = 0 AND situacao" web/api/loja_vendas.php  # esperado: 0 (nada reescrito à mão)
grep -c '366' web/api/loja_vendas.php                 # esperado: >= 1 (o teto foi copiado)
```

### Step 2: um helper só para o predicado em JS

Em `web/app-shared.js`, acrescente perto dos outros helpers:

```js
/* Espelho em JS do PEDIDO_PAGO_SQL de `inc/clientes_db.php` — a definição de venda
   paga do painel inteiro:
     cancelado = 0 AND situacao NOT LIKE '%ancelad%' AND situacao NOT LIKE '%agamento%'
   Existe porque `windowFromRange` (Loja, intervalo personalizado) somava TODO pedido
   da faixa, inclusive "Pagamento devolvido" — dinheiro que voltou pro cliente contado
   como receita, +3,03% medido em 04/08/2026 (plano 169).
   `sitColor` em app-gestao.js espelha o mesmo predicado, mas devolve 3 cores em vez
   de booleano — se o predicado mudar em clientes_db.php, mude nos DOIS. */
function pedidoPago(situacao, cancelado) {
  if (cancelado) return false;
  const s = String(situacao || '').toLowerCase();
  return !s.includes('ancelad') && !s.includes('agamento');
}
```

**Verify**:

```bash
node --check web/app-shared.js && echo "sintaxe ok"
node -e "
const fs=require('fs');
const src=fs.readFileSync('web/app-shared.js','utf8');
eval(src.match(/function pedidoPago[\s\S]*?\n}/)[0]);
const casos=[['Pedido Entregue',0,true],['Pedido Pago',0,true],['Faturado',0,true],
             ['Pagamento devolvido - sem retorno de item',0,false],
             ['Aguardando pagamento',0,false],['Pagamento em análise',0,false],
             ['Pedido Cancelado',0,false],['Pedido Entregue',1,false]];
let bad=0;
for (const [s,c,esp] of casos){ const r=pedidoPago(s,c); if(r!==esp){bad++;console.log('  ERRO',s,c,'->',r);} else console.log('  ok',s.padEnd(42),c,'->',r); }
console.log(bad? bad+' FALHA(S)':'  todos os 8 casos ok');
"
```
**Esperado**: os 8 casos ok. **STOP condition**: qualquer falha — o predicado está
errado e vai mexer em dinheiro.

### Step 3: o front usa o endpoint no intervalo, e o fallback fica honesto

Em `web/app-loja.js`:

**3a.** `windowFromRange` passa a aplicar o predicado. Troque só o filtro:

```js
  const ped = (LOJA.pedidos || []).filter((p) => {
    const d = String(p.data || '').slice(0, 10);
    // pedidoPago: mesma definição de venda paga do painel inteiro (app-shared.js).
    // Sem ela, "Pagamento devolvido" entrava como receita — +3,03% (plano 169).
    return d && d >= de && d <= ate && pedidoPago(p.situacao, p.cancelado);
  });
```

E atualize o comentário do bloco (linha ~215) para dizer que este caminho é o
**fallback**, não o principal.

**3b.** `renderWindow` (~linha 245) passa a preferir o endpoint no modo custom.
Busque `api/loja_vendas.php?de=…&ate=…`; se responder, use `j.janelas.custom`; se
falhar por qualquer motivo, caia em `windowFromRange` — **mesma disciplina de falha
silenciosa que `sobreporVendasVivo` já usa** (`app-loja.js:341-355`): erro nunca
quebra a tela.

**3c.** O rótulo passa a dizer a fonte. Hoje diz só `· a IA segue na janela
selecionada`. Acrescente qual fonte respondeu — ao vivo do sqlite, ou snapshot da
última coleta. O operador precisa saber qual número está olhando.

**Verify**:

```bash
node --check web/app-loja.js && echo "sintaxe ok"
grep -c 'pedidoPago' web/app-loja.js          # esperado: >= 1
grep -c 'loja_vendas.php?de=' web/app-loja.js # esperado: >= 1
```

### Step 4: PROVAR a diferença (é isto que o plano entrega)

Rode contra o snapshot real. Este passo não muda código; ele mede.

```bash
cd <repo> && python3 - <<'PY'
import json
d = json.load(open('web/data/loja.json'))
ped = d.get('pedidos') or []
def pago(p):
    if p.get('cancelado'): return False
    s = (p.get('situacao') or '').lower()
    return 'ancelad' not in s and 'agamento' not in s
tot   = sum(float(p.get('total') or 0) for p in ped)
pagos = sum(float(p.get('total') or 0) for p in ped if pago(p))
print(f"  pedidos no snapshot: {len(ped)}  (pagos: {sum(1 for p in ped if pago(p))})")
print(f"  ANTES (soma tudo):  R$ {tot:,.2f}")
print(f"  DEPOIS (só pagos):  R$ {pagos:,.2f}")
print(f"  diferença:          R$ {tot-pagos:,.2f}  ({(tot-pagos)/tot*100:.2f}%)")
PY
```

**Esperado**, com o `loja.json` de 04/08/2026: ANTES R$ 269.018,66 · DEPOIS
R$ 260.874,86 · diferença R$ 8.143,80 (3,03%). Se o snapshot já for outro, os
números mudam — o que **tem** que valer é: DEPOIS < ANTES, e a diferença ser
composta de situações com "agamento"/"ancelad". **Anote os três números no
relatório** — é a prova do plano.

**STOP condition**: se DEPOIS == ANTES, o filtro não está sendo aplicado —
investigue antes de seguir.

### Step 5: navegador (faça o que der; não invente o resto)

Se conseguir abrir o painel (precisa de `painel-config.php` acima do docroot,
gitignored):

1. Loja → chip "30 dias": anote receita e nº de pedidos.
2. Loja → Personalizado com **exatamente os mesmos 30 dias**: os números têm que
   **bater** com o passo 1 (mesma fonte, mesmo critério). Antes deste plano eles
   divergiam.
3. O rótulo diz de onde veio o número.
4. Desligue a rede no DevTools e reaplique o intervalo: tem que cair no fallback
   sem quebrar a tela, e o rótulo tem que mudar para snapshot.
5. Console sem erro.

Se não conseguir, **diga isso no relatório** e liste o que ficou por conferir. O
item 2 é o mais importante — sinalize explicitamente que não foi verificado.

## Done criteria (checáveis por máquina)

```bash
php -l web/api/loja_vendas.php
node --check web/app-loja.js && node --check web/app-shared.js && echo "JS ok"
test $(grep -c 'function pedidoPago' web/app-shared.js) -eq 1 && echo "ok: helper unico"
test $(grep -c 'pedidoPago' web/app-loja.js) -ge 1 && echo "ok: fallback filtra pago"
test $(grep -c 'loja_vendas.php?de=' web/app-loja.js) -ge 1 && echo "ok: usa o endpoint"
test $(grep -c 'PEDIDO_PAGO_SQL' web/api/loja_vendas.php) -ge 1 && echo "ok: usa a fonte unica"
test $(grep -c "cancelado = 0 AND situacao" web/api/loja_vendas.php) -eq 0 && echo "ok: nada reescrito a mao"
# a fonte unica nao foi tocada
git diff --name-only | grep -q 'inc/clientes_db.php' && echo "FALHA: mexeu na fonte unica" || echo "ok: clientes_db.php intacto"
git diff --name-only | grep -q 'api/relatorios_loja.php' && echo "FALHA: mexeu no exemplar" || echo "ok: relatorios_loja.php intacto"
git status --short
```

Mais os 8 casos do Step 2 e os três números do Step 4, ambos citados no relatório.

## Test plan

- **Step 2**: 8 casos do predicado, rodados com o código real do arquivo (não uma cópia).
- **Step 4**: prova numérica contra o snapshot de produção — ANTES, DEPOIS e a diferença.
- **Step 5**: navegador, na medida do possível; o item 2 (preset e intervalo do mesmo período batendo) é o critério de aceite real.

Não crie arquivo de teste novo. O repo não tem runner de JS/PHP, e o valor aqui
está na prova numérica, não num unit test de três linhas.

## STOP conditions

Pare e reporte se:

- DEPOIS == ANTES no Step 4 (o filtro não pegou).
- Algum dos 8 casos do Step 2 falhar.
- Você se pegar reescrevendo o predicado à mão em SQL em vez de derivá-lo de `PEDIDO_PAGO_SQL`.
- Você precisar editar `web/inc/clientes_db.php` ou `web/api/relatorios_loja.php`.
- O endpoint passar a devolver forma diferente da do `loja.json` — o comentário do
  próprio arquivo avisa: *"divergir aqui quebra o painel em silêncio"*.
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: todo caminho que **soma dinheiro** aplica
  `PEDIDO_PAGO_SQL` (ou o espelho `pedidoPago` em JS). Não existe exceção
  "é só o intervalo personalizado" — foi essa exceção que deixou o bug vivo depois
  do Plano 153 ter corrigido os presets.
- **O predicado tem 3 casas**: `PEDIDO_PAGO_SQL` (PHP, fonte única),
  `pedidoPago()` (JS, este plano) e `sitColor()` (JS, cores). Mudar a definição
  exige tocar as três. Está escrito no comentário de cada uma.
- **`api/clientes.php` continua fora do critério** — decisão registrada do operador
  (alinhar faria o "total gasto" por cliente CAIR na tela). Não é esquecimento; não
  "conserte" junto sem pedir.
- **Aviso ao operador**: a receita do intervalo personalizado cai ~3% depois deste
  plano. É o mesmo ajuste que os presets sofreram em 27/07. Se ele estranhar, é isto.
