# Plan 051: Gestão — aba Produtos vira ESPELHO somente-leitura (ao vivo); saem as abas Estoque e Criar; escrita de produto desativada no backend

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte — não improvise. Ao terminar, atualize
> a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 3f5299d..HEAD -- web/app-gestao.js web/api/loja_write.php web/gestao.php collector/loja_analyze.py`
> Divergência com os excertos de "Current state" = STOP.

## Status

- **Priority**: P1 (decisão do operador 2026-07-06: o painel NÃO altera produto/estoque)
- **Effort**: L (é majoritariamente REMOÇÃO + uma listagem ao vivo)
- **Risk**: MED (remove muito código; risco de deixar caminho de escrita vivo)
- **Depends on**: none (mas é o PRIMEIRO do lote a rodar — 047/048/049/050/052 tocam o mesmo arquivo depois)
- **Category**: feature / tech-debt (reversão de escopo)
- **Planned at**: commit `3f5299d`, 2026-07-06
- **Supersede**: absorve o Plano 032 (ao-vivo + faxina) e ENTERRA a parte de
  escrita dos Planos 025/026 (abas Estoque/Criar/editor). O Plano 041 (Gerenciar
  Preços) fica BLOQUEADO por esta decisão.

## Why this matters

Decisão do operador (2026-07-06): o estoque e o produto são geridos NA Loja
Integrada; o painel vira **espelho em tempo real** — ver quantidade total e por
variação/tamanho, **sem** criar produto, editar campos, mudar estoque ou
ativar/inativar. Hoje a Gestão tem 3 abas de escrita (Estoque, Produtos com
editor completo, Criar) e o backend aceita 5 ações de escrita de produto. Manter
esses caminhos vivos é risco operacional (edição acidental em produção) e
contradiz a decisão. Este plano remove a UI de escrita, trava o backend e deixa
uma aba Produtos limpa, ao vivo e com estoque por variação.

## Current state

`web/app-gestao.js` (779 linhas) — mapa do que fica × do que sai:

| Bloco | Linhas | Destino |
|---|---|---|
| `GES_TABS` com estoque/produtos/criar | 9-16 | remover `estoque` e `criar` |
| helpers (`baseName`, `prodNome`, `baseSku`, `sizeLabel`, `qtdDe`, `lojaProxy`, `buscarIndice`, `fetchVariacoes`) | 22-105 | **ficam** (leitura) |
| `postWrite` (funil de escrita) | 52-60 | **fica** (Plano 031 — criar pedido — ainda pode usá-lo; sem chamadas de produto) |
| `gerarSku` | 44-49 | remover (só o Criar usava) |
| aba Estoque inteira (`estoqueParents`, `renderEstoque`, `drawEstoque`, `abrirEstoqueEditor`, `toggleEstoqueParent`, `estoqueVarRow`, `bindEstoqueVarRow`, `salvarEstoque`, `buscaEstoqueSku`) | 239-365 | remover |
| aba Produtos (`renderProdutos`, `carregarProdutos`, `buscaProdutoSku`, `drawProdutos`) | 367-446 | **reescrever** (read-only + estoque) |
| `excluirProduto`, `toggleProdutoParent` (com toggle), `produtoVarRow` (com botão), `toggleAtivo` | 448-501 | remover/reescrever read-only |
| aba Criar (`renderCriar`, `criarProduto`) | 503-548 | remover |
| editor completo (`abrirEditor`, `renderEditor`, `renderVariacoesEditor`, `edVarRow`, `bindEdVarRow`, `salvarVariacao`, `salvarEditor`, `carregarCatsMarcas`, `fIn`, `fChk`, `numOrNull`, `numFrom`, `ICMS_ORIGENS`, `EDIT_OBJ`, `CATS`, `MARCAS`, `uriId`) | 550-777 | remover |

Excerto da listagem atual (a base da reescrita):

```js
// app-gestao.js:400-410
async function carregarProdutos() {
  const list = $('prod-list'); list.innerHTML = '<p class="text-sm text-slate-500 p-3">Carregando…</p>';
  let path = 'produto/?limit=80';
  if (PROD_FILTRO === 'ativos') path += '&ativo=true';
  if (PROD_FILTRO === 'inativos') path += '&ativo=false';
  const j = await lojaProxy(path);
  const objs = (j && j.data && j.data.objects) || [];
  PROD_ROWS = objs.filter((o) => o.tipo !== 'atributo_opcao' && !o.removido)
    .map((o) => ({ produto_id: String(o.id), nome: prodNome(o), sku: o.sku || '', ativo: !!o.ativo, comVariacao: o.tipo === 'atributo', filhos: o.filhos || [] }));
  drawProdutos(PROD_ROWS);
}
```

`web/api/loja_write.php` — ações de produto a DESATIVAR: `set_estoque` (22-29),
`set_ativo` (30-39), `delete_produto` (40-49), `create_produto` (50-55),
`update_produto` (56-67). O arquivo continua existindo (o Plano 031 — criar
pedido — poderá adicionar uma ação própria no futuro).

`web/gestao.php:65` — subtítulo do header: `"Escrita ao vivo na Loja Integrada"`;
`gestao.php:94` — rodapé: `"Gestão da Loja Integrada · escrita ao vivo (estoque e produtos)"`.

`collector/loja_analyze.py` — faxina pendente do Plano 032: `produtos_index` e as
listas de `estoque` (zerado/baixo/parado) sobem produto **sem nome / de teste /
removido** para o `loja.json` e o payload da IA.

`fetchVariacoes(parentObj)` (app-gestao.js:93-105) já busca cada filho + estoque
ao vivo (`produto_estoque/<id>`) e devolve `{..., _qtd}` — é read-only e vira a
espinha do espelho.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Sintaxe PHP | `php -l web/api/loja_write.php && php -l web/gestao.php` | sem erros |
| Sintaxe Py | `cd collector && uv run python -c "import loja_analyze"` | exit 0 |
| Escrita bloqueada | `curl -s -X POST localhost:8100/api/loja_write.php -H 'content-type: application/json' -d '{"action":"set_estoque","produto_id":"1","quantidade":1}'` (logado como admin — use cookie de sessão do navegador) | `{"ok":false,...403...}` |
| Servir local | `php -S localhost:8100 -t web` | sobe |

## Scope

**In scope**:
- `web/app-gestao.js` — remoções + aba Produtos read-only com variações/estoque.
- `web/api/loja_write.php` — gate de "somente leitura de produto".
- `web/gestao.php` — subtítulo/rodapé honestos.
- `collector/loja_analyze.py` — filtro `_produto_valido()` (faxina do 032).
- `plans/README.md` — status (deste, do 032 SUPERSEDED, do 041 BLOCKED).

**Out of scope**:
- `web/api/loja_proxy.php` — leitura continua igual.
- `web/inc/roles.php` — papéis são o Plano 047.
- Abas Clientes/Vendas/Tráfego — outros planos.
- Apagar `loja_write.php`/`loja_client.php` — o funil fica para escritas NÃO-produto
  futuras (pedido, Plano 031).
- `collector/loja_api.py` — snapshot continua coletando tudo (o filtro é no analyze).

## Git workflow

- Branch: `advisor/051-produtos-espelho-ro`
- Commits: `feat(gestao)!: produtos somente-leitura (espelho ao vivo)`,
  `feat(api): trava escrita de produto`, `chore(collector): faxina produtos inválidos`.
- Sem push/PR sem o operador.

## Steps

### Step 1: Backend — travar a escrita de produto (defesa em profundidade)

Em `web/api/loja_write.php`, logo após resolver `$action` (linha 17):

```php
// Decisão do operador 2026-07-06: o painel é ESPELHO — não altera produto/estoque.
// As ações ficam no código (histórico/reativação consciente), mas são recusadas aqui.
$PRODUTO_RO = ['set_estoque', 'set_ativo', 'delete_produto', 'create_produto', 'update_produto'];
if (in_array($action, $PRODUTO_RO, true)) {
  loja_audit(['user' => $u['email'] ?? $u['role'], 'action' => $action, 'result' => 'blocked_readonly']);
  http_response_code(403);
  exit(json_encode(['ok' => false, 'error' => 'Escrita de produto desativada — o painel é espelho da Loja Integrada (decisão 2026-07-06). Altere na própria LI.'], JSON_UNESCAPED_UNICODE));
}
```

**Verify**: `php -l web/api/loja_write.php` ok; o `curl` da tabela devolve 403
com a mensagem, mesmo logado como admin; `grep -c "blocked_readonly" web/api/loja_write.php` = 1.

### Step 2: Abas — saem Estoque e Criar

Em `app-gestao.js:9-17`: remova `['estoque', ...]` e `['criar', ...]` de `GES_TABS`
(e o `.filter` do `criar`, que perde a razão de ser — atenção: se o Plano 047 já
rodou, preserve o filtro por papel `social`). Em `renderTab()` (137-144), remova
os ramos `estoque` e `criar`.

**Verify**: `node --check` ok; local: a Gestão mostra Clientes · Vendas ·
Tráfego × Vendas · Produtos.

### Step 3: Aba Produtos — espelho read-only com estoque por variação

Reescreva o bloco Produtos (hoje 367-501) mantendo os IDs `prod-*`:

1. **Cabeçalho da aba**: filtros Todos/Ativos/Inativos + busca (como hoje,
   app-gestao.js:372-385) + badge fixo: `gesTag('espelho ao vivo · somente leitura', C.cyan)`.
   Texto de ajuda: `"Espelho da Loja Integrada. Para alterar estoque/produto, use o painel da própria LI."`
2. **Listagem ao vivo com paginação** (absorve o Plano 032): mantenha
   `carregarProdutos()` com `produto/?limit=80` e adicione "Carregar mais": a
   resposta da LI traz `data.meta` (offset-based). Inspecione `j.data.meta` no
   primeiro fetch; se houver `next`/`total_count`, pagine com `&offset=N`
   acumulando em `PROD_ROWS`. Se `meta` não existir, esconda o botão (STOP suave:
   anote no commit).
3. **Linha de produto** (substitui `drawProdutos` 422-446): nome + SKU + tag
   ativo/inativo + **estoque total** (célula `es-tot`, preenchida no expand) —
   SEM botões Editar/Excluir/Inativar. Produto com variação expande.
4. **Expand = variações read-only**: crie o helper compartilhado (o Plano 050
   REUSA — mantenha o nome exato):

```js
// Tabela de variações SOMENTE LEITURA (Planos 051/050): tamanho · SKU · estoque · status.
function varTableRO(vars) {
  const tot = vars.reduce((s, o) => s + (o._qtd || 0), 0);
  return `<table class="w-full text-sm min-w-[420px]"><tbody>
    ${vars.map((o) => `<tr class="border-t border-line/60">
      <td class="py-2 pr-3 w-16">${gesTag(sizeLabel(o), C.slate)}</td>
      <td class="py-2 pr-3 text-slate-400 text-[11px]">${esc(o.sku || '')}</td>
      <td class="py-2 pr-3 text-right tnum ${(o._qtd || 0) <= 0 ? 'text-brand-red' : 'text-slate-200'}">${(o._qtd || 0) <= 0 ? 'esgotado' : nf(o._qtd) + ' un'}</td>
      <td class="py-2 pl-3">${o.ativo ? gesTag('ativo', C.green) : gesTag('inativo', C.red)}</td>
    </tr>`).join('')}
    <tr class="border-t border-line"><td class="py-2 pr-3 text-[11px] text-slate-500" colspan="2">total</td>
      <td class="py-2 pr-3 text-right tnum font-semibold ${tot <= 0 ? 'text-brand-red' : 'text-white'}">${nf(tot)} un</td><td></td></tr>
  </tbody></table>`;
}
```

   No expand: `const pai = await produtoPorSku(row.sku)`; com filhos →
   `fetchVariacoes(pai)`; sem filhos → o próprio pai com `_qtd` de
   `produto_estoque/<id>` (mesma lógica de `toggleProdutoParent` 461-475, menos
   os botões). Preencha a célula `es-tot` da linha-pai com o total.
5. **Remova** os blocos listados na tabela do "Current state" (Estoque inteiro,
   Criar, editor, toggles, excluir, `gerarSku`). `postWrite` fica, sem chamadas.

**Verify**: `node --check` ok. Local: expandir uma camiseta com grade mostra
P/M/G/GG com quantidades ao vivo e total; sem NENHUM botão de escrita
(`grep -nE "prod-toggle|prod-del|prod-edit|es-save|edv-salvar|cr-criar" web/app-gestao.js` → sem matches);
`grep -n "postWrite(" web/app-gestao.js` → só a DEFINIÇÃO (nenhuma chamada).

### Step 4: Copy honesta na página

`web/gestao.php:65` → `"Espelho ao vivo da Loja Integrada · leitura"`;
`gestao.php:94` → `"Gestão · Clientes, Vendas e Tráfego×Vendas · produtos em espelho (somente leitura)"`.

**Verify**: `php -l web/gestao.php` ok; textos visíveis na página.

### Step 5: Collector — faxina (absorvida do Plano 032)

Em `collector/loja_analyze.py`, crie e aplique:

```python
_NOME_TESTE = re.compile(r"\bteste\b", re.I)
def _produto_valido(nome: str, removido: bool = False) -> bool:
    """Faxina (Plano 032/051): sem nome, nome 'teste' ou removido não sobem pro painel/IA."""
    n = (nome or "").strip()
    return bool(n) and not _NOME_TESTE.search(n) and not removido
```

Aplique em: `produtos_index` (montagem por volta de loja_analyze.py:276-281) e
nas listas de `estoque` zerado/baixo/parado. Cheque se o objeto disponível nesses
pontos tem `removido`; se não tiver, filtre só por nome (e anote no comentário).

**Verify**: `uv run python -c "import loja_analyze"` ok;
`uv run collect.py --only-loja --no-ai` e depois
`jq '[.produtos_index[] | select((.nome//"")=="" or (.nome|test("teste";"i")))] | length' web/data/loja.json` → `0`.

## Test plan

Sem suíte formal. Gates por step + fumaça final: como admin, percorrer as 4 abas;
tentar escrever via console (`fetch('api/loja_write.php', {method:'POST', ...set_estoque...})`)
→ 403; expandir 3 produtos (com e sem variação) e conferir estoque contra o
painel da LI aberto ao lado.

## Done criteria

- [ ] `loja_write.php` recusa as 5 ações de produto com 403 + auditoria `blocked_readonly`
- [ ] Gestão sem abas Estoque/Criar; Produtos sem nenhum controle de escrita (greps do Step 3)
- [ ] Variações com estoque por tamanho ao vivo + total, via `varTableRO` (nome exato — o Plano 050 reusa)
- [ ] Paginação "Carregar mais" funciona (ou ausência de `meta` documentada no commit)
- [ ] Faxina: jq do Step 5 devolve 0
- [ ] `node --check` / `php -l` / `import loja_analyze` ok
- [ ] `git status` limpo fora do escopo; `plans/README.md`: este DONE, **032 → SUPERSEDED (absorvido)**, **041 → BLOCKED (painel read-only p/ produto)**

## STOP conditions

- Drift nos excertos de `app-gestao.js`/`loja_write.php`.
- O operador usa a escrita em produção diariamente e reclamaria da remoção — a
  decisão registrada é de 2026-07-06; se encontrar sinal em contrário (ex. commits
  recentes melhorando o editor), pare e confirme antes de deletar.
- `produto/?limit=80` sem `meta` E o catálogo tiver > 80 principais — a listagem
  ficaria truncada em silêncio; implemente o fallback de heurística (`objects.length === limit`
  → tenta `offset`) ou pare e reporte.
- Qualquer verificação falhar 2× após conserto.

## Maintenance notes

- Reativar a escrita um dia = remover o gate do Step 1 e restaurar a UI do git
  (este commit é o ponto de resgate — cite o hash na mensagem).
- O Plano 031 (criar pedido) adiciona ação própria no `loja_write.php` — o gate
  do Step 1 é por LISTA de ações de produto, não bloqueia ações novas.
- `varTableRO`/`fetchVariacoes` são o contrato do Plano 050 (drill-down no
  Tráfego) — renomeá-los quebra aquele plano.
- Revisor: procurar caminho de escrita esquecido (grep por `loja_write` no JS) e
  conferir que a IA não perdeu produtos VÁLIDOS com a faxina (falso-positivo de
  "teste" em nome real, ex. "PROTESTE" — o `\b` do regex cobre, mas confira).
