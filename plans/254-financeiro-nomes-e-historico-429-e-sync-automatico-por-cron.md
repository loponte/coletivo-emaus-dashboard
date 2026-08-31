# 254 — Financeiro: fornecedor e histórico preenchidos, 429 tratado, sync automático sem IA

## Pedido do operador (31/08/2026, com print)

> Financeiro bugado: o **pagar e o receber estão sem o histórico e sem o fornecedor**
> ("—" nas duas colunas; chip "ainda não sincronizado"; "Bling não respondeu (HTTP 429)").
> O Bling tem que **atualizar o banco automaticamente** no nosso painel, sem precisar de IA —
> por webhook ou, se já puxar direto pela API, tudo bem.

## Recon (fatos, 31/08/2026 — código em `origin/main` e cópia do `app.sqlite` de produção às 12:17)

- `financeiro_sync`: só existe a linha `pagar` (pagina=0, iniciado 11:25, `concluido_em` NULL,
  `erro` NULL — o erro é apagado a cada página, l.64-65); **`receber` nunca sincronizou**.
- `bling_contas` (pagar): 281 linhas; 186 sem `detalhe_em` (sem histórico); **281 sem
  `contato_nome` (100 %)**. `bling_contatos` tem 121 nomes (vindos das buscas do Incluir/Cadastro).
- Por quê — `financeiro_sincronizar()` em `web/inc/financeiro_sync.php:33-88`:
  1. gasta o orçamento (20 s) primeiro nos **detalhes** (l.69-73, 1 `GET /contas/pagar/{id}` por
     conta) e só depois nos **nomes** (l.74-80, 1 `GET /contatos/{id}` por contato) — com 186
     detalhes pendentes a fase de nomes nunca chega;
  2. qualquer status ≠ 200 (inclusive **429**) faz `bling_get()` devolver `null`
     (`web/inc/bling_client.php:111-132`, sem retry) e o laço faz `break` (l.73, l.77);
  3. `_bling_throttle()` (l.104-109) é `static` **por processo**: o sync, o webhook do Bling
     (`api/webhook_bling.php`), o `?detalhe=` da tela e a busca de contatos rodam em processos
     diferentes e, juntos, passam dos 3 req/s do Bling → 429.
- Receber: `financeiro_linha()` (`web/inc/financeiro.php:106-119`) grava `historico=null` e não há
  laço de detalhe para receber; a spec oficial de `GET /contas/receber/{id}` (baixada 28/08) traz
  `historico`, `numeroDocumento`, `competencia`, `saldo` — `financeiro_aplicar_detalhe()` (l.121-128)
  já é genérica.
- Spec: `GET /contatos` aceita **`idsContatos[]`** (lote) — nomes de até 100 contatos em 1 chamada
  (`http_build_query` gera `idsContatos[0]=…`, mesmo padrão já provado em
  `bling_produtos_por_codigos()`, l.186-198).
- O sync só dispara pela tela (`web/app-financeiro.js:119-134`: `precisaSync()` > 10 min, laço de
  até 6 POSTs). Sem ninguém na aba, nada atualiza. **O Bling não tem webhook de contas** (só
  pedido/produto/estoque/NF) — a única forma de "automático" é puxar pela API em horário fixo.
- Cron já existente no repo: `.github/workflows/coleta-diaria.yml` (schedule + secrets, minuto ≠ 0,
  `concurrency` sem cancelamento). Segredos do PHP vivem em `/home3/anto0449/painel-config.php`
  (`web/config.sample.php` documenta as chaves; `LOJA_WEBHOOK_TOKEN`/`BOT_API_TOKEN` são o padrão de
  token compartilhado). `web/api/financeiro.php:19-20` exige sessão + `role_can('gestao')`; POST
  exige `csrf_check` (l.50); `set_time_limit(60)` e orçamento 20 s (l.54-55).
- Testes: `deploy/test-financeiro-espelho.sh` (Bling FALSO em `php -S` porta 8253 com
  `router.php`, `hits.txt`; checks "pagar com histórico e nome", "detalhes não foram rebuscados",
  "sync completo e 103 linhas" no receber), `deploy/test-financeiro-acesso.sh` (porta 8248),
  `deploy/test-financeiro.php`; `.github/workflows/testes.yml` l.150-151 (shell) e l.173 (php).

## Decisões

1. **`web/inc/bling_client.php`**
   a. **Throttle entre processos**: `_bling_throttle()` passa a usar um arquivo
      `PRIV_DIR/bling_throttle.lock` — `fopen('c+')` + `flock(LOCK_EX)`, lê o último instante
      (float em texto), dorme o que falta para completar `BLING_THROTTLE_S` desde ele, grava
      `microtime(true)`, solta. Intervalo em `$CFG['BLING_THROTTLE_S']` (default **0,4** s =
      2,5 req/s, margem sobre o teto de 3 — é o botão de calibração: o teste usa 0,01). Sem
      PRIV_DIR ou sem conseguir abrir/travar o arquivo → cai no `static` atual (nunca lança).
   b. **429 com uma repetição**: em `bling_get()`, se `$st === 429`, `usleep(1200000)` e repete a
      chamada UMA vez (passando de novo pelo throttle). `bling_post()` **não** repete (poderia
      duplicar a escrita). `audit('bling_get_falhou', …)` só quando a repetição também falhar.
2. **`web/inc/financeiro_sync.php`** — mesma função, nova ordem e lote:
   a. **Nomes primeiro e em lote**, para `pagar` E `receber`: `SELECT DISTINCT contato_id FROM
      bling_contas WHERE tipo=? AND vencimento BETWEEN ? AND ? AND contato_id IS NOT NULL AND
      contato_nome IS NULL LIMIT 100`. Primeiro resolve pelo `bling_contatos` local (um `UPDATE …
      SET contato_nome = (SELECT nome FROM bling_contatos …) WHERE …` sem rede); os que sobrarem vão
      em **uma** chamada `bling_get('/contatos', ['idsContatos' => $ids, 'limite' => 100], 10)`;
      resposta grava `bling_contatos` (upsert) e `UPDATE bling_contas SET contato_nome`. Id que o
      Bling não devolveu (apagado) → `contato_nome = ''` (a tela mostra "—", não fica pendente para
      sempre). Repete enquanto houver sobra de orçamento e pendentes. Nova função curta
      `_fin_sync_nomes(PDO $pdo, string $tipo, string $de, string $ate, callable $sobra): void`.
   b. **Detalhe para os dois tipos**: o laço `detalhe_em IS NULL` (hoje só `pagar`) roda com
      `$tipo` (`bling_conta_detalhe($tipo, …)`). Falha ≠ 404 → `break` só nesse laço (a rodada
      continua; nada de `erro` na tabela — `erro` fica só para a LISTA, como hoje).
   c. Pendentes (l.82): para os dois tipos `detalhe_em IS NULL OR (contato_id IS NOT NULL AND
      contato_nome IS NULL)`; receber mantém também `taxa IS NULL AND forma_pagamento_id IS NOT NULL`.
   d. Manter: lock com dono, orçamento checado antes de cada chamada, remoção só após a lista
      completar, `tipoFiltroData=V`.
3. **`web/api/financeiro.php` — caminho do cron**: antes de `current_user()`, se o método for POST
   e vier o header `X-Sync-Token`, compara com `hash_equals((string)$CFG['FINANCEIRO_SYNC_TOKEN'],
   $header)` — token vazio na config = caminho desligado (401). Com token válido: **só**
   `action=sync` (JSON `{action, tipo, de?, ate?}`), sem sessão e sem CSRF; qualquer outra ação →
   403. `audit('financeiro_sync_cron', null, "$tipo $de..$ate")`. Resposta idêntica ao sync da
   tela (`ok/parcial/pendentes/em_andamento`, 502 quando a lista falha). GET continua exigindo
   sessão; token errado → 401 sem revelar nada. Helper `financeiro_token_cron_ok(): bool` no topo
   do arquivo.
4. **`web/config.sample.php`**: `'FINANCEIRO_SYNC_TOKEN' => ''` (comentário: `openssl rand -hex 32`;
   = secret `PAINEL_SYNC_TOKEN` do GitHub Actions; vazio = cron desligado) e
   `'BLING_THROTTLE_S' => 0.4` (comentário curto), no bloco do Bling.
5. **`.github/workflows/financeiro-sync.yml`** (novo): `schedule: "7,22,37,52 * * * *"` (a cada
   15 min, minuto ≠ 0) + `workflow_dispatch`; `concurrency: { group: financeiro-sync,
   cancel-in-progress: false }`; `timeout-minutes: 12`; sem checkout. Um passo bash: para `tipo`
   em `pagar receber`, até **15** chamadas `curl -sS -o resp.json -w '%{http_code}' -X POST
   "$PAINEL_URL/api/financeiro.php" -H "X-Sync-Token: $PAINEL_SYNC_TOKEN" -H 'content-type:
   application/json' -d "{\"action\":\"sync\",\"tipo\":\"$tipo\"}"`; lê `resp.json` com
   `python3 -c`: `em_andamento` → `sleep 5` e repete (não conta); `parcial=false` → próximo tipo;
   `parcial=true` → repete; HTTP ≠ 200 → registra `::warning::` e passa ao próximo tipo. O job
   falha só se **os dois** tipos falharem. Secrets: `PAINEL_URL`, `PAINEL_SYNC_TOKEN`. Comentário de
   cabeçalho: por que cron e não webhook (o Bling não tem webhook de contas), por que 15 min, por
   que 2 chamadas por tipo em regime (lista de 3 meses) e mais na primeira carga.
6. **`web/app-financeiro.js`**: `precisaSync()` 10 → **30** min (o cron cobre; a tela só puxa se o
   cron estiver parado). Nada mais muda na tela.
7. **Fora do plano, feito pelo Fable depois do merge**: gerar o token, gravar
   `FINANCEIRO_SYNC_TOKEN` e `BLING_THROTTLE_S` no `painel-config.php` do servidor (SFTP, backup,
   `php -l`), `gh secret set PAINEL_URL` / `PAINEL_SYNC_TOKEN`, disparar `workflow_dispatch` e
   conferir `financeiro_sync.concluido_em` e `contato_nome`/`historico` preenchidos nos dois tipos.

## Escopo de arquivos

| Arquivo | Mudança |
|---|---|
| `web/inc/bling_client.php` | throttle por arquivo (`BLING_THROTTLE_S`), retry único no 429 do GET. |
| `web/inc/financeiro_sync.php` | nomes em lote antes dos detalhes; detalhe para receber; pendentes. Fica < 130 linhas. |
| `web/api/financeiro.php` | caminho `X-Sync-Token` só para `action=sync`. |
| `web/config.sample.php` | `FINANCEIRO_SYNC_TOKEN`, `BLING_THROTTLE_S`. |
| `web/app-financeiro.js` | `precisaSync()` 30 min. |
| `.github/workflows/financeiro-sync.yml` (**novo**) | cron a cada 15 min. |
| `deploy/test-financeiro-espelho.sh` | Bling falso: `/contatos?idsContatos[]`, `/contas/receber/{id}`, 429 na 1ª chamada de `/contas/pagar/501`; checks novos. Config com `BLING_THROTTLE_S=0.01`. |
| `deploy/test-financeiro-acesso.sh` | token do cron. |
| `deploy/test-bling-throttle.php` (**novo**) | throttle entre processos. |
| `.github/workflows/testes.yml` | `php deploy/test-bling-throttle.php` no step PHP. |

Nada em `web/data/`; nenhum segredo real em arquivo versionado.

## Testes (critérios de aceite)

1. `php -l` em cada PHP tocado; `node --check web/app-financeiro.js`; `bash -n` nos `.sh`;
   `python3 -c "import yaml,sys;yaml.safe_load(open('.github/workflows/financeiro-sync.yml'))"`
   (se `yaml` não estiver instalado, `ruby -ryaml -e 'YAML.load_file(ARGV[0])' …`; se nenhum,
   registre no relato).
2. `deploy/test-financeiro-espelho.sh` — router falso ganha:
   - `GET /contatos` com `idsContatos[...]` → `{data:[{id:601,nome:'Fornecedor Um'},{id:602,…}]}`
     (o `GET /contatos/601` unitário continua existindo, mas o check abaixo prova que NÃO foi usado);
   - `GET /contas/receber/{id}` → `{data:{id, historico:"Hist R {id}", numeroDocumento:"R-{id}",
     competencia:'2026-07-01', saldo: 0}}`;
   - `GET /contas/pagar/501` responde **429** na 1ª vez (contador em arquivo `bling/429-501`) e 200
     depois.
   Config do teste: `'BLING_THROTTLE_S' => 0.01` (senão 103 detalhes de receber não cabem em 20 s).
   Checks novos: após `sync pagar`: `contato_nome` preenchido em 501 e 502; como o path registrado
   em `hits.txt` não traz query string, faça o router gravar `GET /contatos?ids` quando vier
   `idsContatos`; check `≥ 1` e `GET /contatos/601` = **0**; `historico` de 501 preenchido apesar do
   429 (retry) e `hits` mostra `GET /contas/pagar/501` **2 vezes**; após `sync receber`:
   `COUNT(*) … tipo='receber' AND historico IS NOT NULL` = 103 e o check existente "sync completo e
   103 linhas" continua verde (`parcial=false` na 1ª chamada — com throttle 0,01 s cabe no orçamento).
3. **Mutação A**: trocar o retry do 429 por `return null` → o check "historico de 501 preenchido"
   FALHA. Colar e desfazer.
4. **Mutação B**: voltar a ordem (detalhes antes dos nomes) com orçamento artificialmente curto
   (`financeiro_sincronizar(..., 1)` só no teste, ou comentar a chamada de `_fin_sync_nomes`) → o
   check "contato_nome preenchido" FALHA. Colar e desfazer.
5. `deploy/test-financeiro-acesso.sh` — config ganha `'FINANCEIRO_SYNC_TOKEN' => 'tok-cron'`:
   POST sync com header certo e **sem cookie** → status ≠ 401 e ≠ 403 (sem Bling falso aqui o
   sync termina em 502 "Bling não respondeu" — prova que passou do portão); header errado → 401;
   header certo em GET → 401; header certo com `action=incluir` → 403; config sem a chave (segundo
   config, ou `''`) → 401 mesmo com header.
6. `deploy/test-bling-throttle.php` (PHP puro, sem servidor): config mínima com `PRIV_DIR` temp e
   `BLING_THROTTLE_S=0.2`; carrega `inc/bootstrap.php` + `bling_client.php`; 3 chamadas de
   `_bling_throttle()` → decorrido ≥ 0,4 s; depois `proc_open('php -r …')` num **processo filho**
   que carrega o mesmo config e chama `_bling_throttle()` uma vez imediatamente após a última do
   pai → o filho leva ≥ 0,15 s (respeita o instante gravado pelo pai); o arquivo
   `bling_throttle.lock` existe. **Mutação C**: comentar o `flock`/leitura do arquivo → o filho
   volta em < 0,05 s → FALHA. Colar e desfazer.
7. Regressão: `bash deploy/test-financeiro-espelho.sh`, `bash deploy/test-financeiro-acesso.sh`,
   `php deploy/test-financeiro.php`, `php deploy/test-webhook-bling.php` (o webhook usa
   `bling_get` — o throttle por arquivo não pode quebrá-lo), `bash deploy/test-cadastro.sh`.

## O que o executor deve relatar

1. `wc -l` dos arquivos tocados (nenhum > 500 linhas).
2. Saída completa dos testes do critério 7 e dos testes novos.
3. As três mutações (saída da falha) e a confirmação de que foram desfeitas.
4. Divergências entre plano e código (linha, nome), e o que fez.

## Fora do escopo

- Webhook de contas (o Bling não oferece). Se um dia oferecer, o receptor grava no espelho e o
  cron vira só conferência.
- Cron do cPanel da HostGator (não há shell; o Actions já é o cron do repo).
