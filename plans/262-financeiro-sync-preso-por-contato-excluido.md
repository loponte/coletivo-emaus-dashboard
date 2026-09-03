# 262 — Financeiro: o sync do `pagar` nunca conclui por causa de UM contato excluído no Bling

## Pedido do operador (03/09/2026, com prints)

> em financeiro ele não sincroniza nunca ["Sincronizando…"] e depois de um bom tempo ele
> aparece: "ainda não sincronizado"

Executar com Codex; este arquivo é a especificação. Base: `origin/main` = `d4fdee8`.

## Recon — produção lida por SFTP em 03/09 (`painel-data/app.sqlite`)

- `financeiro_sync`: `receber` concluiu às 13:55 de hoje. `pagar`: `pagina=0`,
  `iniciado_em=2026-09-01T00:18`, **`concluido_em=NULL`**, `erro=NULL`, lock renovado a
  cada rodada. Ou seja: a LISTA terminou dia 01/09 e o ENRIQUECIMENTO nunca fecha.
- `bling_contas` tipo `pagar`: 358 linhas, 0 sem detalhe, **1 com `contato_nome IS NULL`**:
  id `19693639644`, `contato_id=1167975514`, "Parte de Pro-labore", venc. 07/10/2026.
- `audit`: a corrente assíncrona (plano 256) roda `enc=0→1→2` com `restam=pagar` toda
  vez; a tela faz 6 POSTs de 20 s e desiste sem `concluido_em` → chip "ainda não
  sincronizado". Nada disso é bug de lock ou de rede.
- **API do Bling, testada com o token real**:
  - `GET /contatos?idsContatos[]=1167975514` → `{"data":[]}` HTTP 200.
  - `GET /contatos/1167975514` → `{"data":{"id":1167975514,"nome":"Cibele Santiago",
    "situacao":"E", …}}` HTTP 200. **`situacao:"E"` = excluído.** O lote por ids omite
    contatos excluídos; o GET individual ainda devolve.
- `web/inc/financeiro_sync.php:40-56` `_fin_sync_nomes()`: busca os ids pendentes em lote
  (`bling_get('/contatos', ['idsContatos'=>$ids,'limite'=>100], 10)`), monta `$nomes`, e a
  guarda `$acertou` (linha 51-52) **retorna sem gravar nada** quando NENHUM id pedido veio
  — feita para o caso de o Bling ignorar o filtro. Com um único id pendente e ele
  excluído, a resposta é `[]`, `$acertou=false`, e a linha fica pendente **para sempre**:
  `$pend` (linha 106) conta `contato_id IS NOT NULL AND contato_nome IS NULL`, devolve
  `parcial`, e `concluido_em` nunca é gravado.
- `bling_get()` (`bling_client.php:131`) devolve `null` só em falha (status ≠ 200 ou sem
  `data`); `{"data":[]}` vira `[]`. `bling_ultimo_status()` (linha 97) dá o HTTP da última
  chamada. Um GET individual devolve o objeto (`$d['nome']`), não lista.
- Teste que cobre o sync: `deploy/test-financeiro-espelho.sh` (146 linhas), com um Bling
  falso em `router.php` (linhas 32-67): `/contatos/(601|602)` individuais (linha 57),
  lote `idsContatos` que só conhece 601/602 (linhas 59-60), lista `/contas/pagar` (linhas
  49-52) e `hits.txt` registrando cada GET. Linha 101 exige "≥1 GET /contatos?ids e 0 GET
  /contatos/601" — o lote continua sendo o caminho normal; o individual é só o
  **fallback**.

## Mudança — `web/inc/financeiro_sync.php`, `_fin_sync_nomes()`

Depois de montar `$nomes` a partir de `$rows`:

1. Guarda de filtro ignorado **fica**, mas só quando faz sentido: `if (!$acertou && $rows)
   return;` — resposta NÃO vazia sem nenhum dos ids pedidos = o Bling ignorou o filtro
   (não gravar `''` em cima de contato bom). Resposta vazia (`$rows === []`) = filtro
   honrado, os ids simplesmente não vieram → segue para o fallback.
2. Fallback individual para os ids que o lote não trouxe, dentro do orçamento:
   ```php
   foreach ($ids as $id) {
     if (isset($nomes[$id]) || $sobra() <= 2) continue;
     $d = bling_get("/contatos/$id", [], 10);                 // contato excluído: o lote omite, o GET devolve
     if (is_array($d) && trim((string)($d['nome'] ?? '')) !== '') $nomes[$id] = trim((string)$d['nome']);
     elseif (bling_ultimo_status() === 404) $nomes[$id] = '';   // sumiu de vez: '' para não ficar pendente para sempre
     elseif ($d === null) break;                              // rede/5xx/429: fica para a próxima rodada
   }
   ```
3. Gravação: `$up` para os ids com nome não vazio; `$set` **só para os ids presentes em
   `$nomes`** (nome ou `''`). Ids que não entraram (rede/orçamento) continuam `NULL` e a
   próxima rodada tenta de novo. Hoje o `$set` grava `''` para TODO id do lote — mantenha
   esse comportamento só para os que passaram pelo fallback; não grave `''` num id que
   ainda não foi tentado individualmente.
4. Comentário no lugar do bloco de comentário das linhas 36-39 (reescreva-o, não
   acrescente): "Plano 262: contato EXCLUÍDO no Bling (`situacao:'E'`) não vem no lote
   `idsContatos[]` mas vem no GET individual — produção ficou 2 dias com o `pagar` em
   `parcial` por uma única conta ('Parte de Pro-labore', 03/09/2026). O lote continua
   sendo o caminho normal; o individual só cobre o que o lote omitiu. `$rows` não vazio sem
   nenhum id pedido = filtro ignorado → não grava nada."

Se a função passar de ~30 linhas, extraia o fallback numa `_fin_sync_nome_individual()`
no mesmo arquivo (arquivo continua < 200 linhas).

## Teste — `deploy/test-financeiro-espelho.sh`

No `router.php` falso:

- `/contatos/603` → `['data'=>['id'=>603,'nome'=>'Fornecedor Excluido','situacao'=>'E']]`;
  `/contatos/604` → HTTP **404** (`out(['error'=>['description'=>'not found']],404)`).
- O lote `idsContatos` **continua conhecendo só 601/602** (603 e 604 ficam de fora, como o
  Bling real faz).
- Acrescente à lista `/contas/pagar` (linhas 49-52) duas contas novas com `contato.id`
  603 e 604 (situação 1, vencimento dentro da janela do teste, valores quaisquer). Se
  isso mudar contagens já checadas (ex.: linha 98 "pagar com histórico e nome = 2"),
  ajuste-as E acrescente os detalhes `/contas/pagar/{id}` que o sync vai pedir (siga o
  padrão da linha 54).

Checks novos, depois do sync de `pagar` (perto da linha 98-101):

- `contato_nome` da conta do 603 = `Fornecedor Excluido`; da conta do 604 = `''`
  (string vazia, **não** NULL).
- `financeiro_sync.concluido_em` de `pagar` **não é NULL**.
- `hits.txt`: exatamente **1** `GET /contatos/603`, **1** `GET /contatos/604`, **0**
  `GET /contatos/601` (o check da linha 101 continua valendo).
- Cache `bling_contatos` tem o 603 com o nome, e NÃO tem o 604.

## Testes (rode de verdade e cole a saída)

1. `php -l web/inc/financeiro_sync.php`.
2. `bash deploy/test-financeiro-espelho.sh` → 0 falhas; `bash deploy/test-financeiro-cutucada.sh`,
   `bash deploy/test-financeiro-acesso.sh`, `php deploy/test-financeiro.php`.
3. **Mutação**: volte a guarda para `if(!$acertou)return;` e remova o fallback →
   `test-financeiro-espelho.sh` FALHA em "concluido_em não é NULL" e no nome do 603. Cole
   a saída, desfaça.

## Fora de escopo

Nada em `api/financeiro.php`, `app-financeiro.js` (o chip volta a dizer "sincronizado há N
min" sozinho quando `concluido_em` for gravado), nem no cron. Nenhuma ação manual no banco
de produção: a próxima rodada do cron/cutucada resolve a conta pendente com o código novo.

## O que o executor deve relatar (`RELATO-262.md`)

1. `wc -l` dos arquivos tocados; 2. saída dos testes; 3. a mutação com a saída da falha;
4. divergências entre o plano e o código real e decisões próprias.
