# Plano 276 — Canal da venda OFF por EVIDÊNCIA DE ENVIO (balcão × link de pagamento) e legendas novas

Pedido do operador (10/09/2026, com prints da lista de vendas do Bling): dentro de "Vendas OFF",
quem separa **loja física** de **link de pagamento** não é só a forma de pagamento (plano 272) —
é o **envio**. Pedido "Atendido" **sem** correio/etiqueta/rastreio = venda de balcão. Pedido com
correio/forma de entrega/rastreio = venda por link de pagamento (o cliente comprou "online" com
um vendedor: WhatsApp, e-mail, Instagram… não pelo site). Ele também citou "pediu e saiu no mesmo
dia = loja física", mas `dataSaida` = `data` em TODOS os pedidos do Bling que conferi (o Bling
preenche a saída no ato), então esse critério não separa nada e NÃO entra.

## Fatos conferidos ao vivo na API do Bling (10/09/2026, `GET /pedidos/vendas/{id}`)

| pedido | quem | `transporte.fretePorConta` | `frete` | `volumes` | `contato.id` | veredito do operador |
|---|---|---|---|---|---|---|
| 65018, 65021 | Consumidor Final | 9 (sem ocorrência) | 0 | `[]` | 0 | balcão |
| 65022 | Fábio | 0 | 0 | `[]` | 0 | balcão (marcado no print: sem correio) |
| 65011, 65077 | Joel, Abinael | 0 | 0 | `[{servico:'PAC CONTRATO AG', codigoRastreamento:'AP…BR'}]` | 8585612643 (AGF) | link |
| 65074 | Natália | 0 | 10.94 | `[]` | 0 | (situação Pago) — frete cobrado = envio |

Regra derivada (`envio` = 1): há **qualquer** evidência de transporte — `volumes[]` não vazio
(qualquer volume com `servico` ou `codigoRastreamento`), **ou** `transporte.contato.id > 0`
(transportadora), **ou** `transporte.frete > 0`. Senão `envio` = 0. `fretePorConta` sozinho NÃO
decide (Fábio tem 0 e é balcão). Sem a chave `transporte` no payload (webhook magro) = `NULL`
(desconhecido).

Nenhum desses pedidos tem `numeroLoja` — são todos OFF de verdade.

## Recon (caminhos reais; leia antes de editar)

- `web/inc/clientes_db.php` (1140 linhas)
  - `_migrar_banco()` :217-228 chama as migrações em ordem; `_pedidos_tem_vendedor()` :346-362 é
    o molde de "ALTER TABLE se a coluna não existe" (ela adiciona `vendedor` e `forma_pagamento`).
  - `clientes_db_upsert_bling_lote()` :922-1075. Campos lidos do payload em :974-994; `$vals` em
    :994; INSERT/UPSERT com `$comBling` em :1001-1016 (`forma_pagamento=COALESCE(excluded.forma_pagamento, forma_pagamento)`),
    e o ramo sem `$comBling` logo abaixo (leia até :1028). `$completo` = `is_array($itens)` (:940).
  - `clientes_db_reparar_situacoes()` :842-856 — molde de reparo pequeno com `audit()`.
  - Autocura `clientes_db_completar_pendentes()` (ou nome parecido) :1096-1140 — busca até `$max`
    linhas `detalhe_ok = 0` com `bling_pedido_detalhe()` e reaplica o upsert. **É o molde do reparo
    de envio** (leia inteira; note como trata 404 → "Excluído no Bling").
- `collector/clientes_db.py` — CREATE TABLE `pedidos` :52-94; lista de ALTERs de migração :175
  (`("pedidos", "detalhe_ok", …)`); lista de colunas :202; upsert do backfill :719-731
  ("Espelho do ramo `$comBling` do PHP — mudou lá, mude aqui").
- `web/api/clientes.php` (936 linhas) — só GET. `$offTipo` :80, closure `$off_tipo_sql` :82-86,
  aplicado em :87 (lista), :409 (Sugestões, alias `pc`) e :469 (Leads, alias `pc`). Comentário do
  plano 272 em :71-79 (reescreva-o para a regra nova).
- `web/api/pedido_acoes.php` (202 linhas) — POST + sessão + CSRF + papéis admin/gestor/vendedor
  (:1-40). `$MAPA` :111. **A ação nova `reparar_envio` entra ANTES do `$MAPA`** (junto de
  `editar_cliente` :41-59 e `li_*` :63-108, que também vivem antes).
- `web/inc/bling_client.php` — `bling_pedido_detalhe(int $blingId): ?array` :370 (GET
  `pedidos/vendas/{id}`; devolve null em 404/erro; `bling_ultimo_status()` :97 dá o HTTP);
  `bling_canal_da_forma()` :408-413 (regex do "link de pagamento" — vira UMA das evidências).
- `web/app-gestao.js` (2827 linhas) — `OFF_TIPOS` :950; `tipoChips()` :951-957; legenda em
  `pintaCliFiltros()` :899-900 e `legendaTipo()` :910-914; `CLI_OFF_TIPO` :619; a lista OFF carrega
  em `carregarClientes()` (procure `qs.set('off_tipo'` :645) — é depois do `fetch` dela que o
  reparo dispara. `post()`/`window.__CSRF`: veja como `app-pedido-detalhe.js` :254-280 faz o POST
  em `api/pedido_acoes.php` (mesmo idioma).
- Testes: `deploy/test-canal-venda-off.sh` (73 linhas; SQLite temporário com `pedidos(numero,
  forma_pagamento)`, extrai o LIKE do próprio `api/clientes.php` via `sed` :23);
  `deploy/test-pedido-acoes.sh` (275 linhas; sobe Bling falso + LI falsa + painel, fixtures
  `B64999`/`B64998` com `bling_id`, `B64000` magro; o Bling falso já serve `pedidos/vendas/{id}` —
  leia o router :110-140); `deploy/test-webhook-bling.php` (7 checks; **QUEBRA se o upsert
  mudar errado** — foi o que o CI pegou no 272).

## Escopo de arquivos

`web/inc/clientes_db.php`, `collector/clientes_db.py`, `web/api/clientes.php`,
`web/api/pedido_acoes.php`, `web/app-gestao.js`, `deploy/test-canal-venda-off.sh`,
`deploy/test-pedido-acoes.sh`. Nada mais.

## Passos

1. **Coluna `pedidos.envio INTEGER` (NULL = desconhecido, 0 = sem transporte, 1 = com envio).**
   PHP: `_pedidos_tem_envio(PDO)` no molde de `_pedidos_tem_vendedor()`, chamada em
   `_migrar_banco()` depois de `_pedidos_tem_bling_cols()`. Python: CREATE TABLE + a lista de
   ALTERs (:175) + lista de colunas (:202).
2. **`bling_pedido_envio(array $p): ?int`** em `clientes_db.php` (função pura, sem dependências,
   ao lado de `_bling_situacao_nome`): `null` se `!array_key_exists('transporte', $p) ||
   !is_array($p['transporte'])`; 1 se `volumes` tem ≥1 item array com `servico` ou
   `codigoRastreamento` não vazios, ou `(int)($tr['contato']['id'] ?? 0) > 0`, ou
   `(float)($tr['frete'] ?? 0) > 0`; senão 0. Comente a tabela de fatos acima (resumida) no bloco.
3. **Upsert grava `envio`** em `clientes_db_upsert_bling_lote()`: `$envio = bling_pedido_envio($p)`;
   entra no INSERT dos DOIS ramos (com e sem `$comBling`) e no UPDATE como
   `envio=COALESCE(excluded.envio, envio)` (um `updated` magro depois não apaga o que o detalhe
   ensinou — mesmo motivo da forma). Espelhe no upsert do `collector/clientes_db.py` (:719-731):
   lá o payload é SEMPRE o detalhe completo, mesma função portada (`_bling_pedido_envio(p)`).
4. **Predicado em `api/clientes.php`**: substitua o corpo de `$off_tipo_sql` por UMA expressão
   "é link" e negue-a para `fisica`:
   `( COALESCE($alias.envio, -1) = 1 OR COALESCE($alias.forma_pagamento,'') LIKE '%Link de Pagamento%' )`
   → `link` = ` AND (expr) `; `fisica` = ` AND NOT (expr) `. COALESCE em TODOS os lados (NULL
   dentro de OR/NOT engole a linha — a armadilha documentada em :71-79). Reescreva o comentário
   :71-79: a regra agora é "evidência de envio no detalhe do Bling OU forma 'Link de Pagamento';
   sem nenhuma das duas = balcão". Os três pontos de uso (:87, :409, :469) não mudam.
5. **Reparo `reparar_envio`** — `clientes_db_reparar_envio(PDO $pdo, int $orcamentoS = 20): array`
   em `clientes_db.php`, molde da autocura :1096+:
   - lock em `bling_cache` (chave `envio_reparo_lock`, json `{ate: ts}`, 90 s; se travado devolve
     `['ok'=>true,'em_andamento'=>true]`); libera no fim (também em exceção).
   - `SELECT numero, bling_id FROM pedidos WHERE origem='bling' AND envio IS NULL AND cancelado=0
     AND bling_id IS NOT NULL ORDER BY data_criacao DESC LIMIT 80`.
   - para cada linha, enquanto `time() < $inicio + $orcamentoS`: `$d = bling_pedido_detalhe($id)`;
     se array → `clientes_db_upsert_bling_lote($pdo, [$d])` (grava envio, forma, itens de uma vez);
     se null e `bling_ultimo_status() === 404` → `UPDATE pedidos SET envio=0 WHERE numero=?`
     (não existe mais; não fica preso para sempre); se null por outro motivo (token, 5xx, 0) →
     para o laço (Bling fora).
   - `restantes` = `SELECT COUNT(*) … envio IS NULL AND cancelado=0 AND bling_id IS NOT NULL`
     depois do laço. Devolve `['ok'=>true,'feitos'=>n,'restantes'=>r]`; `audit('envio_reparado', null, "feitos=$n restantes=$r")` quando n > 0.
   - `api/pedido_acoes.php`: `if ($acao === 'reparar_envio') { session_write_close(); … json_out(clientes_db_reparar_envio($pdo)); }`
     antes do `$MAPA`. **`session_write_close()` é obrigatório** (o lock de sessão do PHP serializa
     a lista que a tela pede em paralelo).
6. **Front (`app-gestao.js`)**:
   - Legendas (`pintaCliFiltros` + `legendaTipo`): com `CLI_CANAL === 'off'`:
     `''` → `<b>Vendas OFF</b> = Geral`;
     `fisica` → `<b>Vendas OFF</b> = só quem comprou na loja física, fechadas no balcão`;
     `link` → `<b>Vendas OFF</b> = só quem comprou com algum vendedor, fechadas por link de pagamento`;
     mantenha o sufixo `, vendido por <b>…</b>` quando `CLI_VENDEDOR`. `legendaTipo()` pode
     morrer se ficar sem uso. A legenda do site (:900) troca o final para
     `· ligue <b>Vendas OFF</b> para ver balcão e link de pagamento`. Apague o comentário do 272
     acima de `legendaTipo` (:905-909) e escreva o novo (regra = envio OU forma).
   - Disparo do reparo: depois que a lista de Clientes & Vendas carregou com `CLI_CANAL === 'off'`,
     UMA vez por carregamento de página (flag `ENVIO_REPARO_DISPARADO`), chame
     `POST api/pedido_acoes.php {action:'reparar_envio', csrf}` em laço: até 8 rodadas enquanto
     `restantes > 0` e `!em_andamento`; ao terminar (ou na 8ª), se `feitos` somados > 0,
     recarregue a lista (a mesma função que o chip chama). Enquanto roda, um `<span
     id="cli-envio-status" class="text-[11px] text-slate-500">` ao lado da legenda diz
     `classificando pedidos… N restantes`; some quando acabar. Só para `PODE_ACOES_BLING` (:1452) —
     quem não pode agir no Bling não dispara.
7. **Testes**
   - `deploy/test-canal-venda-off.sh`: a tabela do fixture ganha `envio`; extraia a expressão nova
     do `api/clientes.php` (ajuste o `sed` :23 — ancore no texto `COALESCE(` … `Link de Pagamento`
     ou copie a expressão inteira com `grep -F`). Casos: (envio=1, forma NULL) → link;
     (envio=0, forma 'C6 Link de Pagamento Loja') → link; (envio NULL, forma 'C6 Link de Pagamento')
     → link; (envio NULL, forma NULL) → balcão; (envio=0, forma 'Dinheiro Loja Física') → balcão;
     (envio=1, forma 'Dinheiro') → link. Prova do COALESCE mantida (:41-44). Acrescente um `php -r`
     que carrega `web/inc/clientes_db.php` e chama `bling_pedido_envio()` com os 5 shapes da tabela
     de fatos (Consumidor Final → 0; Fábio → 0; Abinael com volumes → 1; Natália frete 10.94 → 1;
     sem chave `transporte` → NULL). Mantenha os greps antigos que ainda fizerem sentido; o grep
     de `forma_pagamento=COALESCE` continua valendo; acrescente `grep -c "envio=COALESCE(excluded.envio, envio)"` ≥ 1 em `clientes_db.php` e `grep -c "envio" collector/clientes_db.py` ≥ 3.
   - `deploy/test-pedido-acoes.sh`: fixture `B64998` nasce com `envio NULL`; o Bling falso responde
     `pedidos/vendas/<id de B64998>` com `transporte.volumes=[{servico:'SEDEX', codigoRastreamento:'AA1BR'}]`
     (leia como o router monta o detalhe hoje e acrescente o bloco). Checks novos: `POST
     action=reparar_envio` como vendedor → 200 `ok:true`, `feitos ≥ 1`; `sqlite3 … SELECT envio FROM
     pedidos WHERE numero='B64998'` = 1; membro (sem papel) → 403; sem csrf → 403; segunda chamada
     → `feitos=0`. `B64000` (sem bling_id) NÃO entra em `restantes`.
   - Regressão obrigatória: `php deploy/test-webhook-bling.php` (7 checks), `bash
     deploy/test-clientes-canal.sh`, `node --check web/app-gestao.js`, `php -l` nos PHPs,
     `python3 -m pytest collector/test_bling_backfill_balcao.py -q` (ou o runner que o
     `collector/` usa — veja `.github/workflows/testes.yml`).

## Mutações (faça, cole a falha no relato, desfaça)

- M1: em `bling_pedido_envio()`, remova a evidência de `volumes` → o `php -r` do
  `test-canal-venda-off.sh` tem que cair (Abinael viraria 0).
- M2: no `$off_tipo_sql`, troque `COALESCE($alias.envio, -1) = 1` por `$alias.envio = 1` →
  o caso (envio NULL, forma NULL) → balcão tem que cair (a linha some do NOT).

## O que o executor deve relatar

1. `wc -l` dos arquivos tocados; 2. saída dos testes (todos); 3. as duas mutações; 4. qualquer
divergência entre o plano e o código (nome/linha/assinatura) e como adaptou.
