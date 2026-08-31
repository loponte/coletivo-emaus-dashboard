# 253 — Clientes & Vendas: donos fora de tudo, Site ↔ OFF exclusivos, Atacado é do cliente (não do vendedor)

## Pedido do operador (31/08/2026, com prints)

> 1. Tom (Antonio), Cibele e **Maria Auxiliadora** não podem aparecer em Clientes & Vendas em
>    nenhum dos lugares.
> 2. Separar Vendas OFF do online: quando **não** estiver clicado em Vendas OFF, ter **somente
>    os online**; quando clicar, ter **somente as vendas em loja**.
> 3. Vendas OFF: quando um cliente tiver pedidos do Alan **e** da Larissa, aparecer nos dois.
>    Ex.: "Consumidor Final" aparece com o filtro Alan (Atacado + OFF + período 02/08–31/08)
>    mas não aparece com Larissa.

## Recon (fatos do código e do banco de produção, lidos em 31/08/2026)

- `web/inc/clientes_db.php:44` — `CLIENTES_INTERNOS_NOMES = ['ANTONIO MORAIS MACHADO DIAS',
  'CIBELE SANTIAGO DE AQUINO DIAS']`; `clientes_nao_internos_sql($alias)` (l.49, predicado sobre
  `$alias.nome` com `UPPER(TRIM())`) e `pedido_nao_interno_sql($alias)` (l.53, sobre
  `$alias.cliente_id`). O comentário (l.35-43) registra a decisão do Plano 249: donos FICAM na
  lista geral e saem só das Vendas OFF — este plano **reverte** isso para a aba inteira.
- Banco real (cópia de 31/08 12:17): Antonio = 2 ids (17059310487 e 18970108841, nome em caixa
  alta); Cibele = 82507 ('Cibele Santiago de Aquino Dias', 38 pedidos, 35 do site);
  **Maria Auxiliadora = 80525948, nome exato `Maria Auxiliadora Felzemburg Castelar`**, 1 pedido
  Bling de R$ 30.268 em 28/08. `pedidos.origem` ∈ {api, bling, seed, webhook} — **nunca NULL**
  (medido), então `origem != 'bling'` é seguro.
- `web/api/clientes.php` (822 l.):
  - modo `pedidos_de` (l.35-57): pedidos+itens de UM cliente, **sem** canal;
  - modo `locais` (l.84-119): estados/cidades por `COUNT(DISTINCT cliente_id)`, **sem** canal e
    **sem** excluir internos;
  - `$CANAIS`/`$canal` (l.420-421) e `$canalSql` (l.426-427) são lidos **depois** do bloco
    `locais` — por isso `locais` não enxerga o canal; `$canalSql` em `off` já traz
    `pedido_nao_interno_sql('p')`;
  - `$vendedorSql` (l.432-434) entra nas 5 CTEs: `agg` (l.474), **`pecas` (l.490)**, `pagos`
    (l.507), `devolvidos` (l.527), `brutos` (l.548);
  - `pecas` (l.482-494) é quem define **Atacado** (`max_pecas_pedido >= ATACADO_MIN_PECAS_PEDIDO`,
    usado em `$whereExtra` l.575-579 e no `$selectCols` l.759);
  - `$whereExtra` começa em l.553; o EXISTS "já comprou" (Plano 247) está em l.560 com o
    comentário do 249 logo acima (l.554-559).
- **Prova do defeito 3** (banco real; cliente "Consumidor Final", OFF, não cancelado,
  02/08–31/08): Alan → max **17** peças num pedido, 11 pedidos, R$ 6.849 (bate com o print);
  Larissa → max **4** peças, 8 pedidos, R$ 2.292,50. Com `publico=atacado&vendedor=Larissa Cardozo`
  a CTE `pecas` só vê os pedidos da Larissa → max 4 < 10 → o cliente deixa de ser "atacado" e some.
  O TIPO do cliente estava sendo recalculado por vendedor; ele é do cliente.
- `web/app-gestao.js`: `CLI_CANAL = 'todos'` (l.548, aceita `'site'` — o backend já entende);
  `VENDEDORES_OFF` (l.550); `fetchClientes()` manda `canal` só se ≠ `todos` (l.573-574);
  `fetchPedidosDeCliente(cid)` (l.630-643) com cache `CLI_PEDIDOS_CACHE` por `cid`; chip
  `.cli-canal` alterna `off`↔`todos` (l.759-763); legenda em `pintaCliFiltros()` (l.816-824, já tem
  a frase de `site`); `pintaCliCanal()` (l.828-836); `drawCliVendedor()` (l.839-850);
  `pedidosDoClienteHtml()` (l.1222-1248) com o cabeçalho "Histórico completo deste cliente";
  `renderClientes()` (l.661+) reseta filtros ao entrar na aba. Confira `exportClientesCSV` (grep) —
  se montar a própria query string, ela também precisa mandar `canal`.
- Sugestões/Leads (`recorte=sugestoes|leads`, l.212-386) já excluem internos (l.309, l.365) e têm
  chip próprio (`CONT_CANAL`): **fora do escopo**. `api/loja_vendas.php` (`off_*`) já exclui internos
  e a receita geral/Metas continua contando os donos (decisão do 249 que NÃO muda: o pedido é a
  aba Clientes & Vendas).
- Testes existentes: `deploy/test-clientes-compradores.sh` (fixtures 101-106, internos
  104/105/106, checks de `canal=off` e busca), `deploy/test-clientes-publico.sh`,
  `deploy/test-clientes-atacado.sh`. Lista de testes shell é **manual** em
  `.github/workflows/testes.yml` (~l.100-160) — teste novo entra lá **no mesmo commit**.

## Decisões

1. **Donos fora da aba inteira.** `CLIENTES_INTERNOS_NOMES` ganha
   `'MARIA AUXILIADORA FELZEMBURG CASTELAR'`. O comentário l.35-43 passa a dizer: Plano 253 — fora
   de TODA a aba Clientes & Vendas (lista, busca, letra, locais, totais, export), em qualquer canal;
   seguem fora de Sugestões/Leads; receita geral/Metas e `loja_vendas.php` não mudam.
   Em `api/clientes.php`: logo após o EXISTS "já comprou" (l.560),
   `$whereExtra .= " AND " . clientes_nao_internos_sql('c') . " ";` — vale para lista, top, busca,
   letra, período e para a query de totais (que usa o mesmo `$whereExtra`). No modo `locais`, os
   dois SQLs ganham `AND ` . `pedido_nao_interno_sql('p')`. `ficha=` e `pedidos_de=` (por id) não
   mudam — só se chega neles pela lista.
2. **Canal exclusivo.** Mover a leitura de `$CANAIS`/`$canal`/`$canalSql` para ANTES do bloco
   `locais` (fica entre a validação de `de/ate`, l.69-70, e o `if (!empty($_GET['locais']))`).
   `locais` acrescenta `$canalSql` ao `$janela` (mesmo alias `p`). `pedidos_de` aceita
   `canal=site|off` (mesma whitelist): `AND origem = 'bling'` / `AND origem != 'bling'`; sem
   `canal`, histórico completo (compatível). `$canalSql` de `off` continua excluindo internos (fica
   redundante com a decisão 1 na lista, mas `locais` e `pedidos_de` não têm o `c.nome`).
3. **Atacado é do cliente.** Na CTE `pecas` (l.482-494) **sai `$vendedorSql`** (fica `$canalSql`):
   o tipo Varejo/Atacado é calculado sobre os pedidos do cliente no canal e período, sem olhar
   quem vendeu. `agg`, `pagos`, `devolvidos`, `brutos` continuam com vendedor (os números da linha
   e do card são "o que este vendedor vendeu"). Comentário na CTE citando o caso
   "Consumidor Final / Larissa" e o Plano 253.
4. **Front.** `CLI_CANAL` nasce `'site'` e o chip alterna `'site'`↔`'off'` (nunca mais `'todos'`
   nesta aba); `fetchClientes()` manda `canal` sempre. `fetchPedidosDeCliente(cid)` manda
   `&canal=${CLI_CANAL}` e cacheia por `${cid}:${CLI_CANAL}` (o toggle já fecha o drilldown).
   Cabeçalho de `pedidosDoClienteHtml()`: "Pedidos deste cliente **no site**:" / "**na loja física
   (OFF)**:" no lugar de "Histórico completo deste cliente" (o número segue sendo o histórico
   inteiro DAQUELE canal, sem período — mantenha a nota do Plano 160 adaptada). Legenda
   (`pintaCliFiltros`): com `site`, "<b>Site</b> = comprou pelo site (Loja Integrada) · ligue
   <b>Vendas OFF</b> para ver só a loja física"; com `off`, como hoje. O reset de filtros em
   `renderClientes()` volta para `'site'`. Comentários dos Planos 236/238b nesses pontos ganham uma
   linha "Plano 253: 'todos' saiu — site e off são exclusivos".
5. **Nada de `'todos'` some do backend**: `$CANAIS` continua aceitando `todos` (default sem
   parâmetro) — Sugestões/Leads e o CSV antigo dependem disso.

## Escopo de arquivos

| Arquivo | Mudança |
|---|---|
| `web/inc/clientes_db.php` | +1 nome em `CLIENTES_INTERNOS_NOMES`; comentário l.35-43 atualizado (Plano 253). |
| `web/api/clientes.php` | `$canal` lido antes de `locais`; `locais` com canal e sem internos; `pedidos_de` com `canal`; internos fora do `$whereExtra`; `pecas` sem `$vendedorSql`; comentários. |
| `web/app-gestao.js` | `CLI_CANAL='site'`, toggle site↔off, `canal` no `pedidos_de` + cache por canal, cabeçalho e legenda, reset. |
| `deploy/test-clientes-compradores.sh` | fixture 107 (Maria Auxiliadora, pedido bling R$ 500); expectativas: lista `[103]`, `busca=ANTONIO` → 0, `canal=site` → `[103]`, `locais` não conta os internos; comentários 249 → 253. |
| `deploy/test-clientes-canal.sh` (**novo**, porta livre — ex. 8262) | ver "Testes". |
| `.github/workflows/testes.yml` | `bash deploy/test-clientes-canal.sh` logo após `test-clientes-compradores.sh`. |

Nenhum arquivo novo além do teste. Nada em `web/data/`. Sem mudança em `loja_vendas.php`,
`metas.php`, `contatos.php`, `correlacao.php`.

## Testes (critérios de aceite)

1. `php -l` em `web/inc/clientes_db.php` e `web/api/clientes.php`; `node --check web/app-gestao.js`;
   `bash -n` nos dois `.sh`.
2. `deploy/test-clientes-canal.sh` (novo; mesmo esqueleto do `test-clientes-compradores.sh`:
   config sintético, `clientes.sqlite` com `pedidos.vendedor`, `php -S`, sessão forjada). Fixtures:
   - 201 "Consumidor Final": 2 pedidos `bling` não cancelados, data −10 dias — `B1` vendedor
     `Alan Vinicius Pereira Silva`, 17 peças, R$ 1000; `B2` vendedor `Larissa Cardozo`, 4 peças,
     R$ 200;
   - 202 "Só Site": 1 pedido `api`, 12 peças, R$ 300;
   - 203 "Os Dois": 1 pedido `api` (1 peça, R$ 50) + 1 pedido `bling` Larissa (2 peças, R$ 80);
   - 204 "Cancelado OFF": 1 pedido `bling` cancelado (não aparece em nada).
   Checks (ids ordenados, `total_pedidos`, `total_gasto`, `atacado`):
   - `canal=site` → `[202, 203]`; 203 `total_pedidos=1`, `total_gasto=50`; 202 `atacado=1`;
   - `canal=off` → `[201, 203]`; 201 `total_pedidos=2`, `total_gasto=1200`, `atacado=1`;
   - `canal=off&publico=atacado&vendedor=Larissa Cardozo` → **`[201]`**, `total_pedidos=1`,
     `total_gasto=200`, `atacado=1` (o defeito do pedido 3);
   - `canal=off&publico=atacado&vendedor=Alan Vinicius Pereira Silva` → `[201]`, `total_gasto=1000`;
   - `canal=off&publico=varejo&vendedor=Larissa Cardozo` → `[203]` (201 é atacado no OFF);
   - `canal=off&vendedor=Larissa Cardozo` → `[201, 203]`; `totais.receita = 280`;
   - `pedidos_de=203&canal=site` → 1 pedido (`origem=api`); `&canal=off` → 1 (`bling`); sem canal → 2;
   - `locais&canal=off` → a cidade das fixtures conta `clientes=2` (201 e 203); `locais&canal=site`
     → `clientes=2` (202 e 203); sem canal → 3.
3. **Mutação A** (prova do critério 2): restaurar `$vendedorSql` na CTE `pecas` → o check
   `atacado + Larissa → [201]` FALHA (devolve `[]`). Colar a saída no relato e desfazer.
4. **Mutação B**: remover a linha `clientes_nao_internos_sql('c')` do `$whereExtra` → em
   `test-clientes-compradores.sh` a lista volta a trazer 104/106/107. Colar e desfazer.
5. `bash deploy/test-clientes-compradores.sh`, `bash deploy/test-clientes-publico.sh`,
   `bash deploy/test-clientes-atacado.sh`, `bash deploy/test-clientes-locais.sh`,
   `bash deploy/test-receita-quebra.sh`, `bash deploy/test-count-janela.sh` — todos verdes
   (regressão). Se algum deles assumir `canal=todos` na lista principal com fixture de interno,
   ajuste a expectativa citando o Plano 253 no comentário.

## O que o executor deve relatar

1. `wc -l` dos arquivos tocados (nenhum novo acima de 500 linhas).
2. Saída completa dos testes do critério 5 e do teste novo.
3. As duas mutações (saída da falha) e a confirmação de que foram desfeitas.
4. Qualquer divergência entre este plano e o código real (linha, nome de função), e o que fez.

## Fora do escopo (decisões que o operador pode querer depois)

- Sugestões/Leads continuam com o chip `Vendas OFF` de dois estados (todos/off).
- Receita geral, Metas e a página Loja continuam contando os pedidos dos donos (Plano 249).
