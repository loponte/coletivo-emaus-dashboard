# Plan 044: Agendamento do painel no boot do Mac (rodar sozinho ao ligar)

> **Prioridade do operador: POR ÚLTIMO.** Só detalhar/executar depois que **045**
> (separar orgânico × impulsionado × anúncio) estiver de pé — não faz sentido
> automatizar a geração enquanto a métrica de orgânico ainda está contaminada.
>
> **Executor instructions**: plano de proposta (não detalhado ao nível de linha).
> Ao pegar, faça o spike do Step 1 e confirme o caminho com o operador antes de instalar
> qualquer LaunchAgent.

## Status

- **Priority**: 🟢 baixa / futuro (POR ÚLTIMO — depende de 045)
- **Effort**: S
- **Risk**: MED — automação que dá `git push` sozinha pode subir dado ruim; o passo de
  aprovação humano (hoje no `/painel-atualiza`) é justamente a trava. Ver Step 2.
- **Depends on**: **045** (separação de métricas) idealmente pronto; **027** (fluxo
  data-only 1×/dia via Actions, já MERGED); skill global `/painel-atualiza`
  (`~/.claude/skills/painel-atualiza/`, criada 2026-07-03, caminhos absolutos).
- **Category**: ops / automação local (macOS)
- **Planned at**: commit `9abb43e`, 2026-07-03

## Why this matters

Pedido do operador (2026-07-03): "quero abrir/ligar o Mac e o painel se atualizar
sozinho". Hoje a atualização da **IA** do painel é manual — abrir um terminal, rodar
`claude`, chamar `/painel-atualiza`, aprovar o push. O Actions (`daily.yml`) já cobre os
**números** 1×/dia (`--no-ai`); o que falta automatizar é o **passo de IA** (geração das 3
seções via Claude Code Max) sem custo de API.

O gatilho pedido é **no boot / login do Mac** ("sempre que eu ligar do 0"), não um cron de
horário — porque a máquina nem sempre está ligada. No macOS isso é um **LaunchAgent** com
`RunAtLoad` (dispara no login do usuário).

## O conflito central (⚠️ DECISÃO — resolver no Step 2)

`/painel-atualiza` hoje **pede aprovação humana antes do `git push`** (de propósito: conferir
o diagnóstico antes de publicar). Uma automação de boot é *não-interativa* — não tem quem
aprovar. Então há dois caminhos, e o operador escolhe:

- **Caminho A — gerar e PARAR antes de subir (recomendado).** O LaunchAgent roda a geração
  (emit → IA → apply nos JSON **locais**) e **não dá push**. Deixa uma notificação / um
  arquivo "pronto pra revisar". O operador abre o painel local, confere, e só então sobe
  (um `git push` manual ou um `/painel-atualiza` que pula direto pro Step 4). Mantém a trava.
- **Caminho B — end-to-end sem humano (mais arriscado).** Gera e **dá push** sozinho →
  deploy automático. Rápido, mas sobe sem ninguém olhar; um número esquisito vai pro ar.
  Só fazer se o operador aceitar o risco explicitamente, e de preferência **depois** de 045
  (senão automatiza a publicação de orgânico contaminado).

## Steps (proposta)

### Step 1 — Spike: como rodar Claude Code não-interativo no boot
- Confirmar o modo headless do Claude Code (`claude -p "<prompt>"` / `claude --print`) e se
  ele consegue **invocar a skill `/painel-atualiza`** num run não-interativo, com o plano Max
  (sem custo de API). Se a skill não roda bem headless, o fallback é um **script** que
  reproduz os passos 1 e 3 da skill (`collect.py --emit-ai` → geração → `--apply-ai`) e chama
  o Claude só pra escrever as 3 respostas.
- Decidir onde a geração de texto acontece de forma barata (Claude Code Max, não API).

### Step 2 — ⚠️ DECISÃO com o operador: Caminho A ou B (ver acima)
Parar e confirmar. Por padrão, **A** (gera, não sobe).

### Step 3 — LaunchAgent (`~/Library/LaunchAgents/com.emaus.painel-atualiza.plist`)
- `RunAtLoad=true` (dispara no login) + opcional `StartCalendarInterval` (um horário/dia como
  reforço, caso o Mac já esteja ligado).
- `ProgramArguments` chama um wrapper em `dashboard/collector/` (ex.: `scripts/painel-boot.sh`)
  que: entra no repo (caminho absoluto), roda o fluxo do Caminho escolhido, e **loga** em
  `~/Library/Logs/emaus-painel.log` (`StandardOutPath`/`StandardErrorPath`).
- Guardas: `ThrottleInterval` pra não repetir em logins seguidos; checar rede/credencial
  antes de rodar (o `--emit-ai` já é tolerante a credencial faltando — Plano 043/027).
- Instalar com `launchctl bootstrap gui/$(id -u) <plist>` (não o `load` legado).

### Step 4 — Notificação + trava (se Caminho A)
- Ao terminar a geração, avisar o operador (ex.: `osascript -e 'display notification'` ou uma
  linha no log + um marcador `collector/data/.painel-pronto`) de que há atualização **pronta
  pra revisar e subir**. O push continua sendo ato humano.

### Step 5 — Versionar o que é do repo, deixar o resto local
- O `.plist` do LaunchAgent é **da máquina** (não vai pro repo). O wrapper
  `scripts/painel-boot.sh` **pode** ir pro repo (versionável), documentando o setup no
  `README`/skill. Atualizar `plans/README.md` com o status.

## Done criteria (proposta)
- [ ] Modo headless confirmado (skill ou script) rodando no plano Max, custo de API zero
- [ ] Caminho A/B decidido com o operador e documentado
- [ ] LaunchAgent instalado, dispara no login, loga em arquivo, com guardas (throttle/rede)
- [ ] (Caminho A) gera e **não** sobe; operador é notificado; push segue humano
- [ ] `plans/README.md` atualizado

## STOP conditions
- Caminho B (push automático) **antes** de 045 estar pronto → pare e reconfirme (sobe
  orgânico contaminado sem revisão).
- Claude Code headless não consegue rodar a skill com Max sem cair na API paga → reporte o
  custo antes de seguir.
- Qualquer credencial/segredo que precise ir pro `.plist` → não hardcode; use o `.env` do
  collector (Plano 043).

## Notas
- Relaciona com **027** (data-only 1×/dia já no Actions) e com a skill **`/painel-atualiza`**
  global. O Actions cobre os números na nuvem; este plano cobre a **IA** localmente no boot.
- Não substitui o Actions — complementa. Se um dia a geração de IA rodar barato na nuvem,
  este LaunchAgent pode ser aposentado.
