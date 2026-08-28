# 247 — Clientes & Vendas só com quem já comprou; os donos saem de Clientes, Leads e Sugestões

## Pedido do operador (28/08/2026)

1. > em clientes e vendas não tem que ter as pessoas que nunca compraram, só as que já
   > tiveram vendas; deixar as pessoas que só têm cadastro somente em leads, e quando o
   > cliente compra no site ou um vendedor vende, aí sim vai para clientes e vendas.
2. > com o app novo do Bling trouxeram duas pessoas que são os donos (ANTONIO MORAIS
   > MACHADO DIAS e Cibele Santiago de Aquino Dias); eles pegam peças para eventos e
   > lançam para ter controle; não precisam estar em clientes, nem leads, nem sugestão
   > de whatsapp — eles não são clientes.

## Fatos medidos no banco de PRODUÇÃO (cópia de 28/08/2026 16:11)

- 49.770 clientes; **35.963** têm ≥1 pedido com `cancelado = 0`; 41.201 têm algum
  pedido. Clientes & Vendas hoje mostra "49.766 no filtro" → passa a mostrar ~35.9k.
  Os ~13.8k restantes já estão em Leads (grupos `cadastro` e `cancelados`).
- Donos, como estão gravados (`clientes.nome`, exatamente):
  - `Cibele Santiago de Aquino Dias` — id 82507, conta da Loja Integrada desde 2013,
    38 pedidos (22 cancelados), origens api/seed/bling.
  - `ANTONIO MORAIS MACHADO DIAS` — **duas** linhas-esqueleto do Bling, ids
    17059310487 e 18970108841 (= `BLING_ID_CLIENTE_OFFSET` + id do contato no Bling).
    11 pedidos, R$ 101.653, todos `origem='bling'`, **sem vendedor** — são os pedidos
    "vendedor.id = 0" que a memória do painel marcava como decisão pendente.
  Como o Bling cria contato novo a cada cadastro repetido (o Antonio já tem dois), a
  identificação tem de ser por **NOME normalizado**, não por id. Os nomes são ASCII —
  `UPPER()` do SQLite basta.
- Predicado "já comprou" medido no banco real: `EXISTS (SELECT 1 FROM pedidos pv WHERE
  pv.cliente_id = c.id AND pv.cancelado = 0)` → `EXPLAIN QUERY PLAN` usa
  `idx_pedidos_cliente`, **0,15 s** para os 49.770. NÃO cai na armadilha do
  `idx_pedidos_cancelado` descrita em `clientes.php:191-196` (aquela era de EXISTS
  filtrando por `cancelado` sem igualdade em `cliente_id`). O predicado dos donos custa
  0,02 s.

## Recon (ler antes de mexer)

- `web/api/clientes.php:547` — `$whereExtra = " WHERE 1=1 ";` — TODAS as queries da
  listagem principal (linhas paginadas, `COUNT`, totais do card, top-N, export CSV de
  200) passam por `$joinTail = $joinBase . $whereExtra` (`:645`). Uma condição aqui
  vale para todas — é o lugar.
- `web/api/clientes.php:596-613` — comentário do Plano 160 justificando que BUSCA deve
  achar "qualquer pessoa, sempre". Com este plano, busca em Clientes & Vendas acha
  qualquer pessoa **que já comprou**; quem nunca comprou se procura em Leads. É
  decisão do operador — o comentário ganha um adendo, não some.
- `web/api/clientes.php:265-291` — CTE de **sugestões**: `base` já é `JOIN agg` (só
  quem comprou); filtros extra entram em `$whereContato[]` (`:293-306`).
- `web/api/clientes.php:325-340` — CTE de **leads**: `base ... WHERE agg.cid IS NULL OR
  (agg.validos = 0 AND agg.cancelados > 0)`; filtros extra em `$whereContato[]`
  (`:344-366`). Nos dois recortes as colunas de `base` são `cliente_id, nome, ...`.
- `web/inc/clientes_db.php:20-30` — `PEDIDO_PAGO_SQL` é o modelo de "predicado como
  constante, quem precisa usa, ninguém reescreve". O predicado dos donos entra ao lado.
- Harness de teste pronto: `deploy/test-clientes-contato.sh` (config + banco sintético,
  `php -S`, sessão forjada, `check`). Copiar a estrutura; não duplicar fixture com PII.
- Suíte que pode ter fixture de "cliente sem pedido aparece na lista":
  `test-clientes-publico.sh`, `test-clientes-atacado.sh`, `test-clientes-locais.sh`,
  `test-clientes-ficha.sh`, `test-count-janela.sh`, `test-receita-quebra.sh`,
  `test-clientes-contato.sh`. Rodar todas; se alguma quebrar por causa da regra nova,
  ajustar a expectativa **com comentário citando o plano 247** (a regra mudou, o teste
  acompanha — não o contrário).

## Escopo de arquivos

1. `web/inc/clientes_db.php` — logo após `PEDIDO_PAGO_SQL`:
   ```php
   /* Plano 247 — pessoas INTERNAS (donos) que aparecem como "cliente" porque lançam
      no Bling as peças que levam para eventos. Não são clientes: ficam fora de
      Clientes & Vendas, Sugestões de WhatsApp e Leads (decisão do operador,
      2026-08-28). Por NOME normalizado, não por id: o Bling cria um contato novo a
      cada cadastro repetido (o Antonio já tem dois ids). Os pedidos deles NÃO são
      tocados aqui — receita/metas continuam contando (decisão pendente, ver o plano). */
   const CLIENTES_INTERNOS_NOMES = ['ANTONIO MORAIS MACHADO DIAS', 'CIBELE SANTIAGO DE AQUINO DIAS'];
   /** predicado SQL "não é interno" para a tabela/alias dado (coluna `nome`) */
   function clientes_nao_internos_sql(string $alias): string {
     $lista = implode(',', array_map(fn($n) => "'" . str_replace("'", "''", $n) . "'", CLIENTES_INTERNOS_NOMES));
     return "UPPER(TRIM($alias.nome)) NOT IN ($lista)";
   }
   ```
2. `web/api/clientes.php`
   - Linha 547 passa a:
     ```php
     $whereExtra = " WHERE 1=1 ";
     /* Plano 247 (operador, 2026-08-28): Clientes & Vendas é quem JÁ COMPROU. Quem só
        tem cadastro ou só pedido cancelado vive em Leads — é o complemento exato da
        regra de lá (`agg.cid IS NULL OR validos = 0`). Medido no banco real: 0,15 s,
        plano usa idx_pedidos_cliente. Também tira os donos (ver clientes_db.php). */
     $whereExtra .= " AND EXISTS (SELECT 1 FROM pedidos pv WHERE pv.cliente_id = c.id AND pv.cancelado = 0) ";
     $whereExtra .= " AND " . clientes_nao_internos_sql('c') . " ";
     ```
   - Adendo de 2 linhas ao comentário do Plano 160 (`:596-611`): busca acha qualquer
     pessoa **entre quem já comprou**; nunca-compradores ficam em Leads (Plano 247).
   - Recorte **sugestões**: `$whereContato[] = clientes_nao_internos_sql('base');`
     (antes do `$cte .= ' WHERE ' ...` da linha ~307).
   - Recorte **leads**: `$whereContato[] = clientes_nao_internos_sql('base');` (antes do
     `if ($whereContato)` da linha ~364).
   - `?ficha=<id>`, `?pedidos_de=`, `?locais=1`: **não mudam** (ficha é acesso direto;
     locais conta pedidos, não pessoas).
3. `web/app-gestao.js` — no cabeçalho da aba Clientes & Vendas (perto de
   `chamadosBlocoHtml('clientes')`, ~linha 683, onde já existe o texto "Clique num
   cliente para abrir os pedidos dele…") acrescente uma linha de subtítulo no mesmo
   estilo da de Sugestões: **"Quem já comprou ao menos uma vez. Quem nunca comprou está
   em Leads."** Nada mais no front.
4. `deploy/test-clientes-compradores.sh` (NOVO, modelo `test-clientes-contato.sh`),
   fixtures SINTÉTICAS:
   - 101 "Só Cadastro" (0 pedidos) → não está na listagem principal; está em
     `?recorte=leads` grupo `cadastro`.
   - 102 "Só Cancelado" (1 pedido `cancelado=1`) → não está na principal; está em leads
     grupo `cancelados`.
   - 103 "Comprou Uma Vez" (1 pedido `cancelado=0`, 200 dias atrás) → está na principal
     e em `?recorte=sugestoes`; não está em leads.
   - 104 `ANTONIO MORAIS MACHADO DIAS` (1 pedido válido, 200 dias atrás) → **não** está
     na principal, **não** em sugestões, **não** em leads.
   - 105 `Cibele Santiago de Aquino Dias` (0 pedidos) → **não** em leads nem na principal.
   - 106 `cibele santiago de aquino dias` (minúsculas, 1 pedido válido) → fora de tudo
     (prova o `UPPER`).
   - `?busca=Cadastro` na principal → `total` 0 (a decisão nova, afirmada).
   - `total` da principal sem filtro = 1 (só o 103).
   Registrar no `.github/workflows/testes.yml` **no mesmo commit**, logo após
   `bash deploy/test-clientes-contato.sh` — a lista de testes shell do CI é manual e
   já deixou 10 testes órfãos uma vez.

**NÃO tocar**: `pedidos`, receita/metas/`loja_vendas.php`, `contatos.php`, o bot.

## ⚠️ Decisão que o executor NÃO toma (fica para o operador)

Os pedidos dos donos continuam somando em **Vendas OFF / receita / Metas**
(R$ 101.653 do Antonio + os do Bling da Cibele). O plano só os tira das listas de
pessoas, como pedido. Se o operador decidir que também não são venda, é um plano de
uma linha usando o mesmo `CLIENTES_INTERNOS_NOMES` em `PEDIDO_PAGO_SQL`/`loja_vendas.php`.

## Critérios de aceite

1. `php -l web/inc/clientes_db.php web/api/clientes.php` limpo; `node --check web/app-gestao.js` limpo.
2. `grep -cF "clientes_nao_internos_sql(" web/api/clientes.php` → `3` (principal, sugestões, leads).
3. `grep -cF "pv.cliente_id = c.id AND pv.cancelado = 0" web/api/clientes.php` → `1`.
4. `bash deploy/test-clientes-compradores.sh` verde. **Mutações obrigatórias** (cada uma
   deve fazer o teste FALHAR; desfazer depois): (a) comentar a linha do `EXISTS` → 101 e
   102 aparecem na principal; (b) comentar a linha de `clientes_nao_internos_sql('c')` →
   104 aparece na principal; (c) trocar `UPPER(TRIM(` por `TRIM(` no helper → 106
   aparece.
5. As 7 suítes de clientes listadas no recon verdes (ajustes de expectativa comentados
   com "Plano 247").
6. `grep -c "test-clientes-compradores.sh" .github/workflows/testes.yml` → `1`.
7. Commit único; a mensagem cita os números (49.770 → 35.963) e a decisão pendente da
   receita.
