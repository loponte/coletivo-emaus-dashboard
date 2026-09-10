# Plano 273 — Situação do pedido fiel ao Bling (nome real, não "Bling #<id>")

## Problema (print do operador, 10/09/2026)
No Bling o pedido 65087 (Bianca Sofia) aparece com a situação **"Troca"** (pílula amarela).
No painel, em Clientes & Vendas, a mesma linha mostra **"Bling #778862"** e a etiqueta
"OFF · —". Causa: `_bling_situacao_nome()` em `web/inc/clientes_db.php` só conhece os ids
padrão do Bling (6, 9, 12, 15, 18, 21, 24) e o "Pago" customizado (779387); qualquer outra
situação customizada da conta vira `"Bling #<id>"` e é gravada assim em `pedidos.situacao`.
O mesmo mapa fixo existe em `collector/clientes_db.py` (`_BLING_SITUACOES`).

A lista COMPLETA de situações do módulo Vendas já existe no repo: `cadastro_ref()` em
`web/inc/cadastro.php` faz `GET /situacoes/modulos` → acha "Vendas" → `GET /situacoes/modulos/{id}`
e guarda `[{id,nome}]` no cache `bling_cache_lembrar('situacoes', 21600, …)`.

## Recon (caminhos reais — leia antes de editar)
- `web/inc/clientes_db.php`: `_bling_situacao_nome()` (~l. 819), `_bling_situacao_cancelada()`,
  `PEDIDO_PAGO_SQL` (l. 33), `_migrar_banco()`, `clientes_db_upsert_bling_lote()`. Veja no
  topo do arquivo como `bling_forma_nome()` carrega `inc/cadastro.php` (defeito que o CI do
  PR #128 pegou: chamar `cadastro_ref()` sem o `require_once` = Fatal em todo webhook).
- `web/inc/cadastro.php`: `cadastro_ref()` (l. 115-135), `bling_cache_lembrar()` (em `bling_client.php`).
- `web/api/clientes.php`: lista de pedidos por cliente (é quem alimenta Clientes & Vendas e Vendas).
- `web/app-gestao.js`: `sitColor()` (l. ~1323), linha do pedido (l. ~1365, `gesTag(p.situacao…)`
  + `gesTag('OFF · ' + vendCurto(p.vendedor || '—'))`), `vendCurto()` (l. 143).
- `collector/clientes_db.py`: `_BLING_SITUACOES` (l. ~585) e `_bling_situacao_nome()` (l. ~594);
  `collector/bling_api.py`: `get(path, params)`; testes Python: `collector/test_bling_backfill_balcao.py`
  e o jeito que `.github/workflows/testes.yml` roda a suíte Python (linha ~48).
- `deploy/test-webhook-bling.php` (e2e do upsert com Bling falso) e `deploy/test-pedido-acoes.sh`.

## Escopo de arquivos
1. **`web/inc/cadastro.php`** — nova `bling_situacoes_nomes(): array` (id => nome) derivada do
   MESMO cache de `cadastro_ref()` (não crie uma segunda chamada ao Bling; reutilize
   `bling_cache_lembrar('situacoes', …)`). Se o Bling estiver fora e o cache frio, devolve `[]`
   sem lançar exceção.
2. **`web/inc/clientes_db.php`** — `_bling_situacao_nome()`: mantém o mapa fixo como 1ª fonte
   (sem rede); quando o id não está no mapa, consulta `bling_situacoes_nomes()` (com o
   `require_once __DIR__.'/cadastro.php'` no MESMO padrão de `bling_forma_nome()`); só então
   cai em `"Bling #<id>"`. Nova `clientes_db_reparar_situacoes(PDO $pdo): int` — para cada
   `DISTINCT situacao` que começa com `'Bling #'`, se `bling_situacoes_nomes()` conhece o id,
   `UPDATE pedidos SET situacao=:nome WHERE situacao=:velho`; devolve quantas linhas mudou.
   Registre `audit('situacoes_reparadas', null, "n=…")` quando n > 0.
3. **`web/api/clientes.php`** — chama `clientes_db_reparar_situacoes()` no máximo 1× por hora
   (guarde o carimbo com `bling_cache_lembrar('situacoes_reparo', 3600, …)` ou equivalente já
   existente; NÃO adicione tabela nova) antes de montar a lista de pedidos. Chame depois de
   `session_write_close()` como o resto do arquivo faz.
4. **`web/app-gestao.js`** — `sitColor()`: "troca" (e "devolu", "estorn") → `C.amber`, como a
   pílula amarela do Bling; o resto continua igual (o predicado de pago NÃO muda — é decisão
   do operador se Troca conta como receita; registre no relato). Etiqueta OFF: sem vendedor
   mostrar só `OFF` (hoje sai `OFF · —`). O texto da pílula já é `p.situacao` — não mexer.
5. **`collector/clientes_db.py`** — `_bling_situacao_nome()`: mesma cascata do PHP. Nova
   `_situacoes_do_bling()` com cache de módulo, que usa `bling_api.get('/situacoes/modulos')`
   → módulo "Vendas" → `get('/situacoes/modulos/{id}')`; QUALQUER exceção (rede, token) vira
   `{}` e o nome cai em `"Bling #<id>"`. Só tenta a rede quando o id não está no mapa fixo,
   e no máximo 1× por processo (guarde também o "já tentei e falhou").
6. **Testes**
   - `deploy/test-webhook-bling.php`: (a) pedido com `situacao:{id:778862,valor:1}` e Bling
     falso respondendo `/situacoes/modulos` + `/situacoes/modulos/98310` com `{id:778862,nome:'Troca'}`
     → linha gravada com `situacao='Troca'`; (b) linha pré-existente `'Bling #778862'` →
     `clientes_db_reparar_situacoes()` devolve 1 e a linha vira `'Troca'`; (c) id desconhecido
     do Bling falso continua `'Bling #123'` (o fallback não pode sumir).
   - Python: novo `collector/test_bling_situacao_nome.py` (pytest, monkeypatch em
     `bling_api.get`): id fixo → nome do mapa sem rede; id customizado → nome vindo do mock;
     `get` levantando exceção → `"Bling #<id>"` e NÃO tenta de novo na 2ª chamada.
   - `node --check web/app-gestao.js`; `php -l` em cada PHP tocado; `bash deploy/test-pedido-acoes.sh`,
     `bash deploy/test-clientes-canal.sh`, `bash deploy/test-cadastro.sh` (regressão).
   - **Mutação obrigatória (cole a saída no relato e desfaça):** comente a consulta a
     `bling_situacoes_nomes()` dentro de `_bling_situacao_nome()` → o check (a) TEM que falhar.

## Fora de escopo
- Não mude `PEDIDO_PAGO_SQL` nem `_pedido_esta_pago()`.
- Não recrie workflows, não toque em `web/data/`, não mexa no Cadastro (`cadastro.php`,
  `app-cadastro.js`, `api/cadastro.php`) — outro executor está lá.

## Critérios de aceite (observáveis)
1. `php deploy/test-webhook-bling.php` verde com os 3 checks novos; a mutação derruba (a).
2. `pytest` verde incluindo o arquivo novo, sem nenhuma chamada de rede.
3. Depois do deploy, ao abrir Clientes & Vendas a linha B65087 mostra "Troca" em âmbar e "OFF"
   sem " · —" (o operador confere no navegador; você prova pelos testes).

## O que o executor deve relatar (RELATO-273.md na raiz do worktree)
- `wc -l` dos arquivos tocados; saída dos testes; saída da mutação.
- Se `bling_forma_nome()` já carrega `inc/cadastro.php` de um jeito diferente do que o plano
  supõe, diga como está e o que fez.
- Quantas situações customizadas a conta tem, se o teste/mocks revelarem algo inesperado.
