# Plan 032: Estoque e Produtos carregando AO VIVO da API + faxina de dados (sem nome/teste/inativos-lixo)

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- web/app-gestao.js web/api/loja_proxy.php collector/loja_analyze.py collector/loja_api.py`
> Em divergência com os excertos, trate como STOP.

## Status

- **Priority**: P2 (🟡 — pedido direto do operador + faxina da reunião nº 8)
- **Effort**: M
- **Risk**: MED (troca fonte de dados de snapshot p/ ao vivo)
- **Depends on**: plans/024 (proxy), plans/025 (aba Estoque), plans/026 (aba Produtos)
- **Category**: feature / tech-debt
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

O operador: "estoque, produtos e criar produtos **já temos**… agora vamos **reestruturar
para carregar ao vivo da API**". Hoje as abas Estoque/Produtos são **híbridas**: buscam
no **snapshot** `LOJA.produtos_index` por nome e só vão ao vivo (proxy) no SKU exato /
variações. A reunião (nº 8) também pediu **faxina**: o espelho puxa **produtos sem nome /
de teste / inativos não apagados** da LI — isso polui as listas e as sugestões de IA.
Este plano: (1) faz as abas priorizarem o **ao vivo**; (2) filtra o lixo na origem.

## Current state

**Aba Estoque** — `web/app-gestao.js`:
- `renderEstoque()` (`app-gestao.js:150-164`): sem busca, mostra `estoqueParents()`
  (`app-gestao.js:139-148`) = agrupamento do **snapshot** `LOJA.estoque` (zerado/baixo/
  parado). Digitando, busca por **nome** em `LOJA.produtos_index` (`buscarIndice`,
  citado no mapa) e por **SKU exato** vai ao vivo (`produtoPorSku` → `loja_proxy.php?path=produto/?sku=`).
- Variações abrem ao vivo (`toggleEstoqueParent`); escrita via `loja_write.php`.

**Aba Produtos** — `renderProdutos()` (`app-gestao.js:269`): filtros todos/ativos/
inativos; busca por nome (índice) ou SKU (ao vivo); toggle ativo/inativo (`set_ativo`).

**Proxy** `loja_proxy.php:13` libera `produto`, `produto_estoque`, `produto_preco`.
Suporta querystring (`?ativo=true&limit=...&page=...` etc., repassada — `loja_proxy.php:20-21`).

**Faxina — origem** no collector: `collector/loja_api.py` (busca produtos/pedidos) e
`collector/loja_analyze.py` (monta `estoque`, `produtos_index`, rankings). O lixo
(produtos sem `nome`, nomes tipo "teste", inativos removidos) entra aqui e vaza pro
`loja.json` (que alimenta o snapshot **e** o payload da IA, `llm._loja_payload`).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js` | exit 0 |
| Sintaxe PHP | `php -l web/api/loja_proxy.php` | "No syntax errors" |
| Sintaxe Py | `cd collector && uv run python -c "import loja_analyze, loja_api"` | exit 0 |
| Ver lixo no snapshot | `jq '[.produtos_index[]|select((.nome//"")=="" or (.nome|test("teste";"i")))]|length' web/data/loja.json` | número (o lixo a limpar) |
| Coleta de teste | `cd collector && uv run collect.py --only-loja --no-ai` | reescreve `loja.json` |

## Scope

**In scope**:
- `web/app-gestao.js` — Estoque/Produtos priorizando o proxy ao vivo (listagem paginada
  ao vivo, snapshot só como fallback offline).
- `collector/loja_analyze.py` (e/ou `collector/loja_api.py`) — faxina na origem
  (descartar produtos sem nome / de teste / inativos-removidos das listas e do payload da IA).
- `plans/README.md` — status.

**Out of scope**:
- Escrita (estoque/ativo/criar) — já existe (024/025/026); não mexer no `loja_write.php`.
- As features "guia de ação" (validade, estoque mínimo, parado→conteúdo) — Plano 035.
- Anúncios/Orgânico.

## Git workflow

- Branch: `advisor/032-estoque-produtos-ao-vivo`
- Commits `feat(gestao):` / `chore(collector):`.
- Sem push/PR sem o operador.

## Steps

### Step 1: Faxina na origem (collector) — não puxar lixo

Em `collector/loja_analyze.py` (onde `produtos_index`/`estoque`/rankings são montados),
adicione um filtro único `_produto_valido(p)` e aplique em todas as listas expostas:
- descarta `nome` vazio/None;
- descarta nome que casa `/(^|\b)(teste|test|xxx|asdf)(\b|$)/i`;
- descarta `removido == true` (lixeira da LI) e, para listas de "ativos", `ativo == false`
  quando o produto também está sem estoque e sem vendas (heurística conservadora —
  **não** esconda inativo legítimo com histórico).

Aplique o MESMO filtro antes de montar o payload da IA (`llm._loja_payload*` recebe
`loja_body` do `loja_analyze` — se filtrar aqui, a IA para de recomendar sobre lixo).

**STOP** se algum produto **real** (com vendas/estoque) casar o filtro de "teste" —
ajuste a regex para não pegar falso-positivo e reporte exemplos.

**Verify**: `cd collector && uv run collect.py --only-loja --no-ai` e depois
`jq '[.produtos_index[]|select((.nome//"")=="" )]|length' ../web/data/loja.json` → `0`.

### Step 2: Listagem AO VIVO nas abas Estoque e Produtos

Faça a listagem principal (sem busca) vir do **proxy ao vivo**, paginada, em vez de só
do snapshot:
- Estoque: buscar ao vivo `api/loja_proxy.php?path=produto/?limit=50&page=N` (ou o
  recurso de estoque adequado), mantendo o agrupamento por SKU-base e o expand de
  variações que já existe. O snapshot `LOJA.estoque` vira **fallback** se o proxy falhar.
- Produtos: idem, com `?ativo=true|false` conforme o filtro (todos/ativos/inativos),
  paginado ao vivo. Busca por nome/SKU continua ao vivo.
- Mostre um selo discreto "ao vivo" quando os dados vierem do proxy, e "snapshot" quando
  cair no fallback (o helper de estado do repo; sem lib nova).

**STOP** se o proxy não suportar paginação estável (`page`/`offset`) para o volume de
produtos — nesse caso, mantenha o snapshot para a listagem e use ao vivo só na busca/
variações (documente a limitação; não trave a entrega).

**Verify**: aba Estoque/Produtos sem busca lista itens vindos do proxy (Network mostra
`loja_proxy.php`); desligando o proxy (simule 502), cai no snapshot sem quebrar.

### Step 3: Consistência do filtro de faxina no front

Garanta que o front **também** não exiba lixo caso venha do proxy ao vivo (a LI pode
devolver produtos sem nome). Reuse a mesma regra do Step 1 num helper JS `produtoValido(p)`
e filtre antes de renderizar as listas ao vivo.

**Verify**: nenhuma linha "—" sem nome aparece nas listas ao vivo (`node --check` cobre sintaxe).

## Test plan

- Sem suíte formal. Verificação visual + `jq` no `loja.json` + `node --check`/`php -l`.
- Casos: (a) contagem de produtos sem nome no snapshot = 0 após Step 1; (b) listagem ao
  vivo aparece com Network em `loja_proxy.php`; (c) fallback snapshot quando proxy falha.

## Done criteria

- [ ] `node --check web/app-gestao.js` exit 0; `php -l web/api/loja_proxy.php` ok; `import loja_analyze` ok
- [ ] `jq '[.produtos_index[]|select((.nome//"")=="")]|length' web/data/loja.json` == 0 após novo collect
- [ ] Estoque/Produtos listam ao vivo por padrão, com fallback snapshot
- [ ] Front não exibe produtos sem nome/teste
- [ ] `git status` sem arquivos fora do escopo
- [ ] status atualizado em `plans/README.md`

## STOP conditions

- Drift nos excertos — pare.
- Filtro de faxina pegar produto real — pare e ajuste a regra.
- Proxy sem paginação estável p/ o volume — degrade p/ snapshot na listagem e reporte.
- Verificação falha 2× após conserto.

## Maintenance notes

- O filtro de faxina vive em **um** ponto no collector (`_produto_valido`) + um espelho no
  front (`produtoValido`) — mantenha os dois em sincronia se a regra mudar.
- A listagem ao vivo aumenta chamadas ao proxy; se ficar lento, considere cache curto no
  `loja_proxy.php` (fora deste plano).
- Revisor: confirme que a faxina não escondeu inativo legítimo com histórico de vendas.
