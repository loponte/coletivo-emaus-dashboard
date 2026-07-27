# Plano 152: Webhook de PRODUTO da Loja Integrada — catálogo fresco sem rodar o collector

> **Executor instructions**: Siga passo a passo. Rode as verificações. STOP conditions
> valem. Ao terminar, atualize a linha em `plans/README.md`.
>
> **Passo 0 obrigatório:** `git merge main --no-edit` no worktree. Se der conflito → STOP.
>
> **Ambiente:** `cd collector && /Users/mac/.local/bin/uv run --with pytest pytest` (NÃO
> `uv run pytest`). PHP do painel: não há runner de teste — valide com `php -l` + `php -S`
> local (ver "Verificação"). **NÃO rode `registrar_webhook.py` sem o operador** (ver Passo 4).

## Status

- **Priority**: P1 (o `loja_catalogo.json` chegou a 76 h de idade; e é o pedido explícito do operador de 27/07)
- **Effort**: M
- **Risk**: MED (endpoint PÚBLICO novo em produção + escrita no banco do host)
- **Depends on**: — (independente; o Passo 5 se apoia no `deploy-clientes-db.sh`, que já existe)
- **Category**: architecture / automação
- **Planned at**: 2026-07-27
- **NO AR em 2026-07-27.** Deploy cirúrgico dos 5 arquivos (produção conferida byte-a-byte
  antes e depois), **webhook cadastrado na LI** (`Registros afetados: 1`, autorizado pelo
  operador) e tabela semeada com os 15.294 produtos (43 entregas OK no audit do host).
  Passo 5 (levar o catálogo pro Mac) ficou FORA — ver "O que sobrou e por quê".

## Why this matters

O operador, em 27/07: *"vamos então fazer com que o webhook mude o produto, pedido, sempre
que mudar algo, mas apenas para atualizar nossas coisas… veja a melhor opção para automatizar
isso para que não ocupe memória e coisas do mac"*.

Hoje o catálogo só fica fresco se **alguém rodar o collector inteiro no Mac** (`uv run
collect.py --only-loja` + `./deploy/deploy-data.sh`). O log do bot já registrou
`loja_json_velho, idade_horas: 76`.

## Achado que destrava isto (medido em 27/07/2026 — não re-investigar)

A pergunta que estava aberta no handoff era *"a Loja Integrada expõe webhook de PRODUTO?"*.
**Sim.** Duas provas independentes:

1. **Probe read-only na API de produção** (`GET`, nada foi escrito):

   | caminho | resposta | leitura |
   |---|---|---|
   | `/webhooks/v1/pedido` | **405** | rota existe (é a que já usamos), só não aceita GET |
   | `/webhooks/v1/produto` | **405** | **rota existe** |
   | `/webhooks/v1/produtos`, `/product`, `/estoque`, `/preco`, `/variacao`, `/cliente`, `/categoria`, raiz | 404 | não existem |

   (O `Access-Control-Allow-Methods` do OPTIONS é genérico — responde igual pro 404. Só o
   par **405 vs 404** distingue. Não use o OPTIONS como prova.)

2. **Coleção Postman oficial** (`api-docs.lojaintegrada.com.br` é um documenter do Postman;
   o JSON vem de `/api/collections/21632136/2s93CGQvDV?segregateAuth=true&versionTag=latest`).
   Tem a seção **"Webhook Produtos"**, irmã de "Webhook Pedidos", com exatamente:

   ```
   PUT    https://api.awsli.com.br/webhooks/v1/produto     body {"notifyUrl": ..., "token": ...}
   DELETE https://api.awsli.com.br/webhooks/v1/produto     body {"notifyUrl": ..., "token": ...}
   ```

   Resposta documentada: `{"message": "Registros afetados: 1"}`. O token volta em cada hook
   como `Authorization: Bearer <token>` — **mesmo contrato do webhook de pedido**.

### O payload cobre 100% do que o `produtos_index` precisa

A LI manda um **ARRAY** de produtos (≠ pedido, que manda um objeto). Campos do exemplo oficial:

```
pai, nome, apelido, destaque, usado, descricao_completa, url_video_youtube, marca{}, seo{},
imagens[], categorias[], canonical_path, id, ativo, removido, sku, peso, altura, largura,
comprimento, gtin, mpn, ncm, preco_cheio, preco_promocional, preco_sob_consulta, preco_venda,
estoque_gerenciado, estoque_situacao_em_estoque, estoque_situacao_sem_estoque,
estoque_quantidade, estoque_quantidade_reservada, grades, grades_customizadas, disponivel,
tipo, data_criacao, data_modificacao
```

O que o bot não sobe sem — `web/data/loja_catalogo.json` → `produtos_index[]` — é hoje
**exatamente** `{"id", "nome", "sku", "ativo"}` (3.224 entradas, medido). Os 4 campos estão
no payload, mais `removido` (que o `produtos_index` não tem e deveria filtrar). Ou seja: o
webhook mantém esse índice **com fidelidade total**, incrementalmente.

⚠️ O que o webhook **NÃO** cobre: a chave `estoque` do mesmo arquivo (`zerado`/`baixo`/`parado`)
é analítica e depende de `vendas_30d`, que vem do banco de pedidos — **continua sendo do
collector**. Não tente derivá-la aqui.

## Decisão de arquitetura (e a armadilha que ela evita)

O webhook só pode cair em URL **pública** — ou seja, no host (`painelemaus.site`). O bot e o
collector rodam **no Mac**. Isso é o que fez o handoff de 27/07 marcar "baixar do painel" como
**circular**: a cópia que está no host chegou lá pelo `deploy-data.sh`, saindo do Mac.

Com o webhook de produto a circularidade **quebra de verdade**, porque a LI passa a ser a
origem e o host o primeiro a saber. E o caminho de volta host→Mac **já existe e já é usado
pelo webhook de pedido**: `deploy/deploy-clientes-db.sh` baixa o banco do host, mescla e sobe.

Por isso: **guardar produto no mesmo `clientes.sqlite` do host, numa tabela nova.** Reusa
o gate de token, o `clientes_db.php`, o `audit()` e o trilho de merge — em vez de inventar
um segundo armazenamento.

**Rejeitado: reescrever um JSON a cada hook.** Sem `flock`, dois hooks simultâneos perdem
escrita (read-modify-write de um arquivo de 3.224 itens). Sqlite faz upsert atômico e já está
no caminho. Não troque por JSON "porque é mais simples".

## Current state

`web/api/webhook_loja_pedido.php` (o irmão a copiar — leia inteiro antes de escrever):
- gate ÚNICO = `hash_equals` do Bearer contra `$GLOBALS['CFG']['LOJA_WEBHOOK_TOKEN']`;
- fallback `apache_request_headers()` porque o Apache da HostGator às vezes não passa
  `Authorization` em `$_SERVER` — **mantenha isso**;
- `audit('webhook_pedido_rejeitado'|'_ok'|'_erro', ...)`;
- dedup por `situacao.situacao_alterada` (isso é **do pedido**; produto não tem esse campo —
  o dedup do produto é `data_modificacao`, ver Passo 1);
- **nunca** usa `current_user()`/`role_can()` — a LI não tem sessão nossa. Não adicione.

`collector/registrar_webhook.py` já aceita `--topico pedido|produto` (feito junto com este
plano) e barra o par tópico↔endpoint trocado.

## Passos

### Passo 1 — `web/api/webhook_loja_produto.php`
Irmão do de pedido. Diferenças obrigatórias:
- **payload é ARRAY** — itere; aceite também objeto solto (defensivo) normalizando pra `[$p]`;
- por item, exija `id` numérico; sem `id` → conta como ignorado, **não** derruba o lote;
- **dedup por `data_modificacao`**: só grava se for `>` que a guardada (evita reprocessar
  os hooks repetidos que a doc avisa que acontecem);
- responda `{"ok":true,"upsert":N,"ignorados":M}` e HTTP 200 mesmo com item ruim no meio
  (senão a LI re-entrega o lote inteiro pra sempre);
- `audit('webhook_produto_ok', null, "n=N")`.

### Passo 2 — tabela `produtos` no `clientes_db.php`
`CREATE TABLE IF NOT EXISTS produtos` com: `id INTEGER PRIMARY KEY`, `nome TEXT`,
`sku TEXT`, `ativo INTEGER`, `removido INTEGER`, `preco_cheio REAL`, `preco_promocional REAL`,
`preco_venda REAL`, `estoque_quantidade INTEGER`, `disponivel INTEGER`,
`data_modificacao TEXT`, `atualizado_em TEXT`. Migração **append-only** (o padrão do repo —
ver plano 108). `INSERT … ON CONFLICT(id) DO UPDATE … WHERE excluded.data_modificacao >
produtos.data_modificacao`. **Sem PII** — nenhum campo de cliente entra aqui.

### Passo 3 — teste do handler
`deploy/test-webhook-tx.php` já existe como molde de teste de webhook. Escreva
`deploy/test-webhook-produto.php` cobrindo, com `assert`:
token errado → 401 · array com 2 produtos → 2 upserts · hook repetido (mesma
`data_modificacao`) → 0 upserts · `data_modificacao` mais nova → atualiza · item sem `id` →
ignorado e os outros passam · `removido:true` → grava `removido=1` (não apaga a linha).

### Passo 4 — registrar na LI (**só com o operador**)
```
uv run registrar_webhook.py --topico produto \
  --url https://painelemaus.site/api/webhook_loja_produto.php --token "$LOJA_WEBHOOK_TOKEN"
```
Chamada REAL na conta de produção. **STOP**: não rode sem o ok explícito do operador, e só
depois do endpoint estar deployado (senão a LI entrega em 404 e some com o evento).

### Passo 5 — trazer pro Mac (**NÃO FEITO — decisão consciente**)
`deploy/merge-clientes.sql` + `deploy-clientes-db.sh`: a tabela `produtos` desce do host
(lá é a origem) com `INSERT OR REPLACE` guardado por `data_modificacao`, ao contrário de
`pedidos`/`clientes` que sobem do Mac com `INSERT OR IGNORE`. **Cuidado: direção invertida
em relação ao resto do script** — comente isso no SQL.
Depois, `collect.py` ganha `--only-catalogo`: reemite `loja_catalogo.json` a partir da tabela
local, **sem chamar a API da LI**. Mantenha `_write_json` e o formato de saída idêntico
(`generated_at`/`status`/`produtos_index`/`estoque`) — o bot já lê isso; a chave `estoque`
vem do último valor conhecido, não recalculada.

## ⚠️ O webhook entrega DELTAS, não um retrato — por isso existe o `semeia_produtos.py`

Descoberto ao ligar a coisa: a tabela `produtos` nasce vazia e só ganha linha quando alguém
mexe naquele produto. **Produto que não muda nunca chega.** Sem um retrato inicial, tudo que
se apoia na tabela fica meses parcial — e parcial em silêncio, que é o pior modo de errar.

`collector/semeia_produtos.py` tira o retrato UMA vez: lê o catálogo JÁ cacheado em
`collector/data/loja_cache.json` (15.294 produtos, **zero chamada nova à LI**) + uma leitura
`fetch_stock()`, e empurra pelo **próprio endpoint do webhook** — sem código novo no host,
sem segundo caminho de escrita, mesmo gate/transação/dedup.

Duas armadilhas resolvidas, as duas provadas:
- **`data_modificacao` da semente é uma sentinela ANTIGA** (`0000-01-01T00:00:01`). Se fosse
  `now`, um hook real cujo `data_modificacao` é mais antigo seria REJEITADO e o produto
  congelaria com o valor semeado. Provado: hook real com data de verdade vence a sentinela.
  Re-semear é idempotente (0 gravados / 15.294 ignorados); para CORRIGIR linha já semeada,
  adiante 1 s (`--sentinela`).
- **`pai_id`**: o cache não tem o campo `pai`, e sem ele toda variação entraria no índice
  como produto (15.294 no lugar de 3.224). O script deduz do sufixo do sku, **mesmo critério
  do `_is_variacao` do `loja_analyze.py`**.

### GOTCHA de infra: ModSecurity da HostGator devolve 406 por User-Agent
`python-requests/2.x` toma **406 Not Acceptable** até com UM item de 250 B; com UA de
navegador, 400 itens (101 KB) passam em HTTP 200. **Não é tamanho de corpo, é o UA.**
Qualquer script novo que faça POST em `painelemaus.site` precisa de UA próprio.

## Payload: o índice tinha que ser enxuto (4,36 MB → 260 KB)

Com a tabela cheia o endpoint devolvia 15.294 linhas × 14 campos = **4,36 MB por
carregamento de página**, contra 0,30 MB do `produtos_index` que ele substitui. Corrigido com
modos explícitos (`?indice=1`, `?estoque=1`) — cada chamador recebe só o que usa, e sem modo
vem só o `resumo`. **Não acrescente um modo "devolve tudo".**

E o `?indice=1` reproduz a faxina do `loja_analyze.py` em SQL (só produto principal, sem
"(sem nome)"/"Tamanho:"/"teste"). Prova: os conjuntos de ids do endpoint e do
`produtos_index` do snapshot são **idênticos** — 3.224 = 3.224, 0 de diferença nos dois
sentidos. Se mexer no filtro, refaça essa comparação.

## O que ficou pronto (2026-07-27)

| arquivo | o quê |
|---|---|
| `web/api/webhook_loja_produto.php` | endpoint público, gate por Bearer igual ao de pedido |
| `web/inc/clientes_db.php` | `clientes_db_upsert_webhook_produto()` — lote, dedup por `data_modificacao`, transação |
| `collector/clientes_db.py` | tabela `produtos` no SCHEMA (append-only), 3 índices |
| `web/api/produtos.php` | leitura ao vivo; `?estoque=1` sai na forma exata que o `stockRow()` já renderiza |
| `web/app-loja.js` | `sobreporEstoqueVivo()` — `zerado`/`baixo` do webhook, `parado` segue do snapshot |
| `web/app-gestao.js` | `sobreporIndiceVivo()` — índice de tempo real **e** mata a chamada à LI por produto |
| `deploy/test-webhook-produto.php` | 15 checks, mutação provada |

Validado em navegador (`php -S` + banco semeado + sessão forjada), nos DOIS estados:
- **com webhook**: painéis e busca mostram o dado do webhook; selo lê "catálogo ao vivo";
- **sem webhook** (estado de produção hoje): `awaiting` → painel cai no snapshot, 0 erro de
  console, selo volta a "catálogo". **É este o caminho que roda no minuto seguinte ao deploy.**

## O que sobrou e por quê

- **Passo 5 (catálogo no Mac)**: o pedido do operador é o **painel** em tempo real, e o painel
  é o host — que é justamente onde o webhook cai. O Mac só precisaria disso pro
  `loja_catalogo.json` do bot, e o bot **já resolve peça pela página ao vivo** (plano 141), ou
  seja: não fica cego com índice velho. Fazer o Passo 5 significaria baixar o banco de 53 MB e
  um merge de direção invertida — custo alto, ganho hoje ~zero. Fica escrito, não feito.
- **Bling**: o operador disse "depois vamos para o Bling". O desenho generaliza (outro endpoint
  irmão escrevendo na mesma tabela, com `origem='bling'`), mas **não** foi feito nem
  investigado — não se sabe ainda se o Bling tem webhook de produto.
- **`painel-atualiza` ainda dispara o collect inteiro** no `--emit-ai` (precisa dos números pra
  montar o prompt). Agora que pedido/produto/estoque vivem no sqlite do host, dava pra a
  análise ler do banco em vez de re-puxar a LI. É refator de verdade, plano à parte.
- **Cupom/cliente/categoria não têm webhook na LI** (404 no probe). Seguem derivados.

## Verificação

- `php -l web/api/webhook_loja_produto.php` (sem erro de sintaxe);
- `php deploy/test-webhook-produto.php` → todos os asserts passam;
- **mutação obrigatória**: inverta o `>` do dedup de `data_modificacao` → o teste do hook
  repetido tem que FALHAR; restaure;
- `cd collector && uv run --with pytest pytest` → verde (nenhum teste existente regride);
- fumaça local: `php -S 127.0.0.1:8123 -t web` + `curl -X POST` com Bearer certo e errado.

## Done when

Endpoint no ar com token, tabela criada, testes+mutação verdes, `--only-catalogo` reemitindo
o `loja_catalogo.json` sem tocar a LI, e a linha 152 do `plans/README.md` atualizada.

## Fora de escopo (não faça neste plano)

- **Billing do GitHub / `daily.yml`.** É decisão do operador e resolve outra coisa (a coleta
  diária completa, na infra do GitHub, zero peso no Mac). Este plano é complementar, não
  substituto: webhook = produto em tempo real; `daily.yml` = o resto, uma vez por dia.
- **Tirar a API paga da Anthropic do collector.** Assunto separado; a perda de dado que ela
  causava já foi tapada (`_ai_a_gravar`, `collector/test_ai_preserva.py`).
- Recalcular `estoque.zerado/baixo/parado` no webhook — depende do banco de pedidos.
- Webhook de cliente/categoria: **não existe** na LI (404 no probe).
