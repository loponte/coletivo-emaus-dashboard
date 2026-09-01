# 256 — Financeiro cutucado por webhook (sem depender do agendador do GitHub)

## Pedido do operador (31/08/2026, à noite)

> Criar uma task para ver se podemos fazer algo **por webhook** ao invés do GitHub
> (o cron do Actions dispara, mas o agendador deste repo atrasa horas e pula slots).

## Fatos

- O Bling **não tem webhook de contas** (só pedido/produto/estoque/NF) — confirmado na doc
  (planos 251/254). Não há como o Bling avisar "conta mudou".
- Mas o servidor JÁ recebe webhooks autenticados o dia inteiro: `api/webhook_bling.php`
  (pedido de loja física, assinatura HMAC) e `api/webhook_loja_pedido.php` (pedido do site,
  Bearer token). Eles são um relógio natural do horário comercial.
- O agendador do GitHub neste repo: a coleta agendada para 09:13 UTC roda ~14-17 UTC; o
  financeiro-sync pulou 100% dos slots por 4 h até o re-registro (PR #96) e continua
  pulando a maioria.

## Decisão

**Os webhooks de pedido viram o gatilho do sync financeiro.** `financeiro_cutucar_sync()`
(inc/financeiro_sync.php), registrada por `register_shutdown_function` nos DOIS webhooks
logo após a autenticação deles:

- roda no shutdown (depois da resposta montada, em qualquer saída do script);
- guardas: espelho velho (>15 min sem `concluido_em`) E cooldown de 5 min
  (`bling_cache['fin_cutucada']`) — rajada de webhook não vira rajada de sync; o lock do
  próprio sync é a terceira barreira;
- dispara 1 POST **fire-and-forget** por tipo velho para `PAINEL_URL/api/financeiro.php`
  com `X-Sync-Token` (timeout 0,6 s — o timeout é o caminho feliz); o destino usa
  `ignore_user_abort(true)` no ramo do cron e termina o sync sozinho;
- config ausente (`FINANCEIRO_SYNC_TOKEN`/`PAINEL_URL`) = desligada; nunca lança.

O cron do Actions **fica como reserva** (madrugada sem webhook); a tela continua com o
auto-sync de 30 min. Três relógios, um lock.

## Arquivos

`inc/financeiro_sync.php` (helper), `api/webhook_bling.php` + `api/webhook_loja_pedido.php`
(require + register_shutdown_function após auth), `api/financeiro.php`
(ignore_user_abort no ramo cron), `config.sample.php` (`PAINEL_URL`),
`deploy/test-financeiro-cutucada.sh` (novo) + `testes.yml`. Servidor: `PAINEL_URL` no
painel-config.php (fora do repo).

## Prova

- Teste novo: webhook assinado dispara o sync dos 2 tipos sozinho; assinatura errada não
  dispara; segundo webhook dentro do cooldown não gera segunda cutucada. Mutação (remover o
  register_shutdown_function) derruba 3 checks. ⚠️ Gotcha capturado no próprio teste:
  com `PHP_CLI_SERVER_WORKERS`, matar só o pai do `php -S` deixa os workers segurando a
  porta — o trap usa `pkill -P` + `kill`.
- Em produção: webhook assinado inofensivo (`{"event":"teste"}` sem `data`) → audit
  `financeiro_cutucada` e `concluido_em` fresco.
