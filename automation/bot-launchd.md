# Bot de WhatsApp sob launchd

O bot rodava como processo filho da sessão do Claude Code e **morria junto com ela** —
aconteceu 2× em 20-21/07/2026, horas fora do ar sem ninguém perceber. O
`com.emaus.whatsapp.bot.plist` resolve: sobe no login e reergue sozinho se cair.

## Instalar (uma vez)

```sh
cp automation/com.emaus.whatsapp.bot.plist ~/Library/LaunchAgents/
```

## Ligar / desligar

```sh
# LIGA (sobe agora e em todo login)
launchctl load ~/Library/LaunchAgents/com.emaus.whatsapp.bot.plist

# DESLIGA (para agora e não sobe mais no login)
launchctl unload ~/Library/LaunchAgents/com.emaus.whatsapp.bot.plist

# está no ar?
launchctl list | grep emaus.whatsapp     # 2ª coluna = último código de saída
pgrep -fl "node.*src/index.js"
```

## Logs

```sh
tail -f ~/Library/Logs/emaus-whatsapp-bot.out.log   # saída normal ("conectado", LIDs)
tail -f ~/Library/Logs/emaus-whatsapp-bot.err.log   # erros
tail -f whatsapp-bot/data/transcricao.jsonl         # conversas e eventos do bot
```

## Regras que não podem ser quebradas

- **NUNCA rode `npm start` com o launchd carregado.** Duas instâncias no mesmo `auth/`
  corrompem as credenciais do WhatsApp e exigem re-pareamento. O launchd garante uma
  instância por Label — o risco é subir uma segunda POR FORA.
  Antes de qualquer `npm start` manual: `launchctl unload ...` primeiro.
- **Se o número for deslogado no celular**, o bot sai com código 1 e o launchd vai tentar
  reerguer a cada 60s sem sucesso (aparece no `.err.log`). Nesse caso: `launchctl unload`,
  re-parear, e `launchctl load` de novo.

## Detalhes

- `KeepAlive/SuccessfulExit=false` → reergue em crash ou saída com erro; não reergue se sair limpo.
- `ThrottleInterval=60` → espera 60s entre tentativas (reconectar em loop é vetor de ban, e o
  bot já tem backoff interno).
- Roda direto de `~/Documents`. O bloqueio de TCC que motivou o wrapper em
  "Application Support" dos outros plists **não se aplica mais** (testado em 21/07/2026:
  launchd lê `~/Documents` com exit 0).
