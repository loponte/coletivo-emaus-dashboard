# Plan 041: Gerenciar Preços (monitorar/ajustar precificação) + filtro de produtos sazonais/situacionais

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat b170921..HEAD -- web/app-gestao.js web/api/loja_write.php web/api/loja_proxy.php web/api/estoque_meta.php collector/loja_analyze.py`
> Em divergência com os excertos abaixo, trate como STOP.

## Status

- **Priority**: P1 (🟠 — reunião 02/07 + 30/06; item 8 do Planejamento Consolidado)
- **Effort**: M
- **Risk**: MED (escrita de PREÇO na Loja Integrada ao vivo — mexe em dinheiro real)
- **Depends on**: plans/032 (Estoque/Produtos ao vivo — mesma UI/proxy/write), plans/035
  (store por `produto_id` — reuso do `estoque_meta.php`). Complementa o padrão de store do plans/034.
- **Category**: feature
- **Planned at**: commit `b170921`, 2026-07-03

## Why this matters

Item 8 do Planejamento Consolidado — Jacob: "**o gargalo é estoque e precificação, não
criativo — trava o ROAS**". Os Planos 032 (estoque/produtos ao vivo) e 035 (guia de ação:
mínimo, parado, validade) cobrem **estoque**. Falta a parte de **PREÇO**:

1. **Gerenciar Preços** — uma visão para **monitorar** (preço cheio, promocional, margem,
   % de desconto) e **ajustar** a precificação dos produtos, gravando na Loja Integrada
   (LI) no padrão dry-run→preview→confirma, só para os papéis admin/loja, com auditoria.
2. **Filtro de sazonais/situacionais** — marcar produtos que são de estação (coleção de
   verão, natal) ou de situação (lançamento, evento) e **separá-los das métricas gerais**,
   para não distorcer a leitura (ex.: uma coleção de natal não pode aparecer como "parado
   → tirar do ar" em janeiro).

**Descoberta que destrava o plano** (leitura de `web/api/loja_write.php`): a **escrita de
preço já existe** — a ação `update_produto` tem `preco_custo`, `preco_cheio`,
`preco_promocional` e `preco_sob_consulta` na sua whitelist e grava por read-modify-write
`PUT produto/<id>` (`loja_write.php:56-67`, whitelist na `:62`). O padrão dry-run→confirma
já é o do `postWrite()` (`app-gestao.js:49-57`) e toda escrita já é auditada
(`loja_audit`, `loja_write.php:73,76,84`). Ou seja, **não é preciso novo endpoint de
escrita** — este plano é sobretudo **UI + store de marcação**.

## Current state

### Escrita de preço — JÁ EXISTE (reuso, não recriar)
`web/api/loja_write.php` — ação `update_produto` (`:56-67`):

```php
} elseif ($action === 'update_produto') {
  // Editor de produto (Fase 1): produto só aceita PUT (replace) — read-modify-write com
  // WHITELIST de campos editáveis (não deixa campo arbitrário/calculado passar).
  $pid = preg_replace('/[^0-9]/', '', (string) ($in['produto_id'] ?? ''));
  $fields = $in['fields'] ?? null;
  ...
  $ALLOW_FIELDS = ['nome', 'descricao_completa', 'sku', 'preco_custo', 'preco_cheio', 'preco_promocional', 'preco_sob_consulta', 'ativo', ...];
  [$gst, $cur] = loja_get("produto/$pid");   // lê o objeto inteiro
  ...
  foreach ($fields as $k => $v) { if (in_array($k, $ALLOW_FIELDS, true)) $cur[$k] = $v; }
  $req = ['PUT', "produto/$pid", $cur];       // devolve o objeto inteiro com o preço trocado
}
```

- **Guardrail dry-run** (`loja_write.php:75-80`): sem `live:1`, devolve `preview` (o que
  SERIA enviado) e **nada** vai à LI. Com `live:1`, grava e devolve o status.
- **Guard de papel** (`loja_write.php:11-13`): só `admin`/`loja` escrevem (401/403 senão).
- **Auditoria automática** (`loja_write.php:73,76,84`): `loja_audit(...)` registra toda
  ação (dry-run e live), inclusive `update_produto`. **Preço gravado já é auditado de graça.**
- **Não há** contrato de PUT isolado em `produto_preco` — no proxy ele é só **leitura**
  (`loja_proxy.php:13`, ALLOW inclui `produto_preco`). O preço é escrito via `update_produto`.

### Onde o front já escreve preço (padrão a alinhar)
- `salvarVariacao()` (`app-gestao.js:623-633`) já grava `preco_cheio`/`preco_promocional`
  de uma variação — mas vai **direto no `live:1`** (pula o preview). O **padrão correto**
  (dry-run→preview→confirma) é o do `salvarEditor()` (`app-gestao.js:635-685`): manda
  `live:0`, checa `prev.ok`, `confirm(...)`, depois `live:1`. **A nova visão de Preços deve
  seguir o `salvarEditor`, não o `salvarVariacao`.**

### Abas da Gestão e helpers de reuso
- `GES_TABS` (`app-gestao.js:9-15`): `clientes · vendas · estoque · produtos · criar`.
  Filtra `criar` quando o papel é `analitico` (RO). Aqui entra uma aba nova `precos`.
- Helpers prontos: `postWrite(body)` (`:49-57`, funil único de escrita com guard RO),
  `lojaProxy(path)` (`:58-61`), `produtoPorSku(sku)` (`:68-71`), `gesTag(txt,hex)` (`:20-22`),
  `flash(node,ok)` (`:62-66`); de `app-shared.js`: `$`, `esc`, `nf`, `C.green/C.red/C.slate`.
- Padrão de lista pai→variações ao vivo: `renderEstoque/drawEstoque/toggleEstoqueParent`
  (`app-gestao.js:160-231`) — a aba Preços copia essa estrutura trocando "estoque" por "preço".

### Fonte dos preços no snapshot (base da lista)
`collector/loja_analyze.py:155-169` monta `tabela_precos` (top produtos que vendem):

```python
precos.append({"nome": nome, "sku": meta["sku"], "preco": round(cheio, 2),
               "promo": round(promo, 2) if promo else None})
```

- **Atenção**: `tabela_precos` traz `nome/sku/preco/promo` mas **NÃO** o `produto_id`. Para
  escrever, resolva o id ao vivo pelo SKU com `produtoPorSku(sku)` (mesmo padrão do Estoque
  em `abrirEstoqueEditor`, `app-gestao.js:204-211`). `preco_custo` não está no snapshot →
  a margem só aparece quando o produto é aberto ao vivo (o objeto da LI traz `preco_custo`).

### Sinal de "parado" que os sazonais vão poluir
`collector/loja_analyze.py:212-230` monta `acoes_pendentes` incluindo "Girar estoque
parado (+90d sem venda)". Um produto **sazonal** cai nesse sinal fora de época — é
exatamente o ruído que o filtro deste plano existe para remover **na leitura** (front).

### Store por produto (marcação de sazonal) — reuso do Plano 035
- Hoje **não existe** store de marcação por produto. O Plano 035 especifica
  `web/api/estoque_meta.php` (store JSON por `produto_id`, guard admin/loja, moldado em
  `web/api/acoes.php`/`web/api/ficha.php`). Este plano **reusa esse store**, somando os
  campos `sazonal` e `sazonal_periodo`. Se o 035 ainda **não** tiver criado o arquivo, o
  Step 1 cria o mínimo dele aqui (sem duplicar quando o 035 landar — mesmo arquivo/contrato).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js` | exit 0 |
| Sintaxe PHP (store) | `php -l web/api/estoque_meta.php` | "No syntax errors" |
| Sintaxe PHP (write, não alterar) | `php -l web/api/loja_write.php` | "No syntax errors" |
| Sintaxe Py (se tocar collector) | `cd collector && uv run python -c "import loja_analyze"` | exit 0 |
| Ver preços no snapshot | `jq '.tabela_precos | length' web/data/loja.json` | número > 0 |
| Ver onde a auditoria grava | `grep -n 'function loja_audit' web/inc/loja_client.php` | acha a função |
| Servir front local | `php -S localhost:8100 -t web` | sobe |

## Scope

**In scope**:
- `web/app-gestao.js` — nova aba **"Preços"** (`precos`): lista com preço cheio/promo,
  margem e % de desconto (monitorar); edição de `preco_cheio`/`preco_promocional` por
  produto/variação no padrão dry-run→preview→confirma (`update_produto`); badge e filtro
  de **sazonal** nas visões Preços/Estoque/Produtos; toggle inline para marcar/desmarcar
  sazonal; ocultar sazonais dos sinais de "parado" na leitura do front.
- `web/api/estoque_meta.php` — **reusar** (ou criar mínimo, se ainda não existir) o store
  por `produto_id`, somando `sazonal` (bool) e `sazonal_periodo` (texto livre) à whitelist.
- `plans/README.md` — status.

**Out of scope**:
- **Novo endpoint de escrita** — a escrita de preço já existe (`update_produto`); só reusar.
- **Novo código de auditoria** — `loja_write.php` já chama `loja_audit` em toda ação.
- **Exclusão de sazonais nas métricas do COLLECTOR** (mais_vendidos/ranking/parado no
  `loja.json`) — o collector não lê o store do servidor hoje; o filtro deste plano é na
  **leitura (front)**. Integração no collector fica para um plano futuro (ver Maintenance).
- **Agendar promoção** (data início/fim de promo) — não confirmado que a LI aceita; fora.
- Estoque/ativo/criar/imagens — já cobertos (032/025/026); não mexer nesses fluxos.

## Git workflow

- Branch: `advisor/041-gerenciar-precos-filtro-sazonais`
- Commits `feat(gestao):` (UI) e `feat(loja):`/`chore(api):` (store), pequenos.
- Sem push/PR sem o operador.

## Steps

### Step 0: Confirmar o contrato de escrita de preço (spike leve — quase resolvido)

A leitura já mostrou que `update_produto` escreve preço (whitelist `loja_write.php:62`,
read-modify-write PUT). Confirme só que uma escrita **tocando apenas os campos de preço**
persiste e não zera outros campos:
- Local (`php -S localhost:8100 -t web`) logado como admin/loja, na aba Produtos, abra um
  produto de teste no Editor e observe o `postWrite({action:'update_produto', fields:{...},
  live:0})` do `salvarEditor` retornando `preview.body` com o objeto inteiro (o read-
  modify-write reenvia tudo, trocando só o que veio em `fields`). Isso prova que enviar só
  `{preco_cheio, preco_promocional}` **não apaga** nome/estoque/etc.

**STOP** se o preview de `update_produto` com apenas `preco_*` for rejeitado, ou se o
read-modify-write **descartar** campos não enviados (não deveria — ele parte do objeto
lido da LI). Nesse caso vira spike de contrato, como no Plano 024, e reporte antes de seguir.

**Verify**: dry-run (`live:0`) de `update_produto` com `fields:{preco_cheio:X}` devolve
`preview.body` contendo o produto inteiro com o preço trocado e os demais campos intactos.

### Step 1: Store de marcação sazonal por produto (reuso do `estoque_meta.php`)

Se `web/api/estoque_meta.php` já existir (Plano 035), **acrescente** `sazonal` e
`sazonal_periodo` à whitelist de campos gravaveis. Se **não** existir, crie o mínimo
moldado em `web/api/acoes.php`/`web/api/ficha.php` (o Plano 035 usa o mesmo arquivo):
- `GET` → `{ [produto_id]: { ...campos..., sazonal: bool, sazonal_periodo: "" } }`.
- `POST {produto_id, campo, valor}` → grava o campo (whitelist inclui `sazonal`,
  `sazonal_periodo` e, se criando do zero, os do 035: `minimo, data_entrada,
  data_reposicao, validade_dias`).
- **Guard de sessão admin/loja** (mesmo padrão do `loja_write.php:11-13` / do store da Ficha).
- **Cache-Control: no-store** no header.

**STOP** se, ao criar do zero, o diretório do store (padrão da Ficha/Ações — `PRIV_DIR`)
não for gravável — reporte (é o mesmo pré-requisito de infra dos Planos 034/035).

**Verify**: `php -l web/api/estoque_meta.php` ok; `curl` logado:
`POST {produto_id:"123", campo:"sazonal", valor:true}` → `GET` mostra `"123":{"sazonal":true}`;
`POST {campo:"sazonal", valor:false}` → some/`false`.

### Step 2: Aba "Preços" — monitorar precificação (leitura)

Em `web/app-gestao.js`, adicione a aba ao `GES_TABS` (`:9-15`), ex.:
`['precos', 'Preços', 'tag']` (não filtrar por RO — leitura serve a todos; a escrita já é
barrada pelo `postWrite`/backend). Registre `if (GES_TAB === 'precos') return renderPrecos();`
no `renderTab()` (`:134-140`).

`renderPrecos()` (copie a estrutura de `renderEstoque`/`drawEstoque`, `:160-202`):
- **Lista base** = `LOJA.tabela_precos` (snapshot; `nome/sku/preco/promo`, sem `produto_id`).
- Cada linha mostra: nome, SKU, **preço cheio**, **preço promo**, **% desconto** =
  `promo ? round((preco-promo)/preco*100) : —`. Use `nf()` e `gesTag`/`C.*` do shared.
- Busca por nome/SKU no índice (reuse `buscarIndice`, `:73-82`) e Enter → SKU exato ao vivo
  (`produtoPorSku`), como nas outras abas.
- **Margem** só ao abrir ao vivo (o snapshot não tem `preco_custo`): ao expandir uma linha,
  `produtoPorSku(sku)` traz `preco_custo` → `margem = custo ? round((cheio-custo)/cheio*100) : —`.
  Sinalize em vermelho quando `promo` (ou `cheio`) **< custo** (vende no prejuízo).

**Verify**: `node --check web/app-gestao.js` ok; a aba Preços aparece e lista itens do
snapshot; abrir uma linha busca o produto ao vivo (Network mostra `loja_proxy.php`) e
mostra a margem.

### Step 3: Ajustar preço (escrita) no padrão dry-run→preview→confirma

Na linha expandida (produto/variação ao vivo), inputs editáveis de **preço cheio** e
**preço promocional** + botão **Salvar**. O Salvar segue o `salvarEditor` (`:635-685`),
**não** o `salvarVariacao`:
1. resolve o `produto_id` (da linha ao vivo já se tem `o.id`; do snapshot, via `produtoPorSku`);
2. `postWrite({action:'update_produto', produto_id, fields:{preco_cheio, preco_promocional}, live:0})`;
3. se `prev.ok`, `confirm("Gravar preço … na Loja Integrada?")`, senão aborta com o erro;
4. `postWrite({... live:1})`; em `res.ok` → atualiza a célula + `flash(tr,true)`, senão alerta.

Não criar endpoint nem código de auditoria — `update_produto` já grava e `loja_audit` já
registra (`loja_write.php:73,76,84`). Deixe `preco_promocional` vazio = remover promoção
(enviar `null`; a whitelist aceita e o read-modify-write reescreve o campo).

**STOP** se enviar `preco_promocional: null` **não** limpar a promoção na LI (a API pode
exigir `0` ou omissão) — reporte o comportamento observado antes de decidir o contrato.

**Verify**: editar um preço → dry-run mostra o `preview.body` com o novo preço → confirmar
→ `res.ok` e a célula atualiza; `grep`/inspeção do store de auditoria (via o comando de
`loja_audit`) mostra a ação `update_produto` gravada.

### Step 4: Marcação + filtro de sazonais nas visões

- **Toggle inline**: em cada produto (aba Preços e, se simples, Estoque/Produtos), um
  checkbox/botão **"sazonal"** → `POST estoque_meta.php {produto_id, campo:'sazonal',
  valor:<bool>}` (Step 1). Ao carregar a aba, faça um `GET estoque_meta.php` uma vez e
  guarde em memória (ex. `let PROD_META = {}`), para pintar o badge e filtrar sem N chamadas.
- **Badge**: produto marcado ganha `gesTag('sazonal', C.slate)` (+ `sazonal_periodo` se houver).
- **Filtro**: um seletor **Todos · Ocultar sazonais · Só sazonais** nas listas (Preços e
  Estoque/Produtos). "Ocultar sazonais" remove da lista os `produto_id` com `sazonal:true`.
- **Persistência**: o estado vem do store (servidor, compartilhado pela equipe) — recarregar
  mantém.

**Verify**: marcar um produto como sazonal → badge aparece e persiste no reload; "Ocultar
sazonais" some com ele da lista; "Só sazonais" mostra só os marcados.

### Step 5: Não deixar sazonais poluírem os sinais de "parado" (na leitura do front)

Onde o front exibe o sinal "parado/girar estoque" (as ações derivadas de `acoes_pendentes`
/ o "parado há N dias" do Estoque), **pule** os `produto_id` marcados `sazonal:true` (usando
o `PROD_META` do Step 4). Não altere o collector (fora de escopo) — o collector segue
gerando o dado bruto; o front é que **não** alarma sobre um produto sazonal fora de época.

**STOP** se a marcação de sazonal for por `produto_id` mas o sinal de "parado" no snapshot
não trouxer `produto_id` para casar — nesse caso case por SKU-base (helper `baseSku`,
`:33`) e documente a limitação; não bloqueie a entrega.

**Verify**: um produto marcado sazonal e "parado há +90d" **não** dispara o alerta "manda
embora"; desmarcado, o alerta volta.

## Test plan

- Sem suíte formal. Verificação: `node --check` + `php -l` + `curl` no store + visual/Network.
- Casos:
  - (a) dry-run de `update_produto` com só `preco_*` devolve o objeto inteiro com o preço
    novo e o resto intacto (Step 0);
  - (b) editar preço → preview → confirmar grava (Network `loja_write.php`, `res.ok`) e a
    ação aparece no log de `loja_audit` (Step 3);
  - (c) marcar/desmarcar sazonal persiste entre reloads (Step 1/4);
  - (d) "Ocultar sazonais" tira o produto das listas e dos sinais de "parado" (Step 4/5);
  - (e) papel `analitico` (RO): a aba Preços **lê** mas o Salvar é barrado por `postWrite` (`:51-54`).

## Done criteria

- [ ] `node --check web/app-gestao.js` exit 0; `php -l web/api/estoque_meta.php web/api/loja_write.php` ok
- [ ] (se tocar collector) `cd collector && uv run python -c "import loja_analyze"` exit 0
- [ ] Aba **Preços** lista preço cheio/promo/%desconto (monitorar) e margem ao abrir ao vivo
- [ ] Ajuste de preço grava via `update_produto` no padrão dry-run→preview→confirma (reuso, sem novo endpoint)
- [ ] Escrita de preço aparece no log de auditoria (`loja_audit`, sem código novo)
- [ ] Store `estoque_meta.php` grava/lê `sazonal`/`sazonal_periodo` com guard admin/loja
- [ ] Badge + filtro (Todos/Ocultar/Só sazonais) nas visões; estado persiste (servidor)
- [ ] Sinais de "parado" ignoram sazonais na leitura do front
- [ ] Papel `analitico` lê a aba mas não grava
- [ ] `git status` sem arquivos fora do escopo; status atualizado em `plans/README.md`

## STOP conditions

- Drift nos excertos (Drift check) — pare.
- **Step 0**: se `update_produto` com só `preco_*` for rejeitado ou o read-modify-write
  descartar campos não enviados — vira spike de contrato (como no 024), reporte antes.
- **Step 1**: diretório do store não gravável — reporte (mesma infra dos 034/035).
- **Step 3**: `preco_promocional: null` não limpar a promoção — reporte o contrato real.
- **Step 5**: sinal de "parado" sem `produto_id` para casar a marcação — case por SKU-base
  e documente; não bloqueie.
- Qualquer verificação falha 2× após conserto — pare.

## Maintenance notes

- **Um** contrato de escrita de preço: `update_produto` (whitelist em `loja_write.php:62`).
  Se a whitelist mudar, a aba Preços acompanha. **Não** criar caminho paralelo de escrita.
- Alinhar `salvarVariacao` (`app-gestao.js:623-633`) ao padrão dry-run→preview→confirma é
  desejável (hoje ele pula o preview) — fora do escopo deste plano, mas anote como dívida.
- O store `estoque_meta.php` é **compartilhado** com o Plano 035 — `sazonal`/`sazonal_periodo`
  convivem com `minimo`/`data_entrada`/etc. Mantenha uma whitelist única de campos.
- **Futuro (collector)**: para tirar sazonais também das métricas agregadas
  (`mais_vendidos`/`ranking`/`parado` no `loja.json` e no payload da IA), o collector
  precisaria ler o store de marcação — planejar em separado (cross-boundary front↔collector).
- Revisor: confirme que (a) nenhum endpoint/auditoria novo foi criado para preço; (b) a
  escrita segue dry-run→preview→confirma; (c) a marcação de sazonal é do servidor
  (compartilhada), não `localStorage`; (d) papel `analitico` não grava.
