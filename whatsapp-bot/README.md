# Bot de WhatsApp — Coletivo Emaús

SDR de WhatsApp da loja. Atende cliente no WhatsApp, responde sobre produtos, preço,
estoque e outlet **lendo tudo ao vivo** da Loja Integrada (só GET) e do índice que o
painel/collector gera. É **só-leitura em relação ao painel**: nunca escreve no banco do
painel nem no site — só lê.

O motor de linguagem é o CLI `claude` (plano Max), chamado por `src/conversa.js`. O bot
não usa API paga: ele dispara o `claude` como subprocesso.

## Requisitos

- **Node ≥ 22** (ver `.nvmrc` → `22`). O bot usa `--env-file-if-exists` e `import.meta.dirname`.
- **O CLI `claude` no PATH, logado no plano Max.** É o motor de LLM (`conversa.js` o chama
  como subprocesso). Sem ele no PATH o bot conecta mas **não responde** (`spawn claude ENOENT`).
- `npm install` (deps: baileys + qrcode-terminal).

## Rodar

```sh
npm start                 # node --env-file-if-exists=.env src/index.js — sobe o bot, mostra o QR no 1º pareamento
node test/selfcheck.js    # bateria offline (NÃO abre o WhatsApp) — use pra validar mudanças
```

O `npm start` carrega o `.env` local automaticamente (`--env-file-if-exists=.env`).

## Configuração (env vars)

Copie `.env.example` para `.env` e preencha. Resumo do contrato:

- `LOJA_API_KEY` / `LOJA_APP_KEY` — credenciais da Loja Integrada (preço/estoque/link ao
  vivo). Sem elas o bot fica educado e inútil (não cota nada).
- `BOT_ALLOWLIST` — telefones autorizados a falar com o bot (vírgula).
- `BOT_LOJA_JSON` — índice nome→id/sku + estoque (o `loja_catalogo.json` do collector).
  **Sem ele o bot não sobe** (`process.exit(1)`).
- `BOT_LOJA_CACHE` — cache da coleção bloqueada (`loja_cache.json`). Ausente = degrada, não quebra.
- `BOT_CLIENTES_DB` — sqlite de clientes (usado pelo outlet). Ausente = degrada.

No monorepo, sem env, cada path cai no fallback relativo (`../../web/data`, etc.) — nada
muda. Fora do monorepo, aponte as env vars pros arquivos reais. `.env.example` é o contrato.

## Regra que não pode quebrar

**NUNCA rode duas instâncias sobre o mesmo `auth/`.** Duas instâncias (ex.: `npm start`
manual com o launchd já carregado, ou importar `src/index.js` que executa `start()`)
**corrompem as credenciais do WhatsApp** (`registered:false` + loop de "attempting
registration") e exigem re-pareamento. Antes de qualquer `npm start` manual, garanta que
nenhuma outra instância está no ar.

## launchd (supervisor)

O bot morre junto com a sessão que o iniciou. Em produção ele roda sob launchd
(`com.emaus.whatsapp.bot`), que sobe no login e reergue se cair. O plist e o passo a passo
de instalar/ligar/desligar vêm no plano 147 (extração pra repo próprio). Regra do launchd:
antes de um `npm start` manual, descarregue o agente primeiro — senão viram duas instâncias
sobre o mesmo `auth/` (ver acima).
