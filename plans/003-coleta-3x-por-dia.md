# Plan 003: Atualizar as métricas 3× ao dia (manhã, meio-dia e noite)

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- .github/workflows/daily.yml automation/com.emaus.dashboard.daily.plist`
> Divergência = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: dx / ops
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

Hoje a coleta roda **1×/dia** (~06:30 BRT) e publica os dados das 3 abas
(orgânico, anúncios, loja). O operador quer dados recentes ao longo do dia,
**3× ao dia**, incluindo o dia atual nas métricas conforme atualiza. O pipeline
já carimba `generated_at` em cada JSON e já é tolerante/incremental (cache de
mídia, itens da loja, token Ads durável), então rodar 3× é seguro e barato —
basta ajustar o agendador.

## Current state

O agendador de produção é o **GitHub Actions** (`.github/workflows/daily.yml`),
que coleta com os Secrets, commita os JSONs e faz deploy FTP para a HostGator.
O cron atual (daily.yml, bloco `on.schedule`):
```yaml
on:
  schedule:
    - cron: "30 9 * * *"   # ~06:30 BRT (UTC-3)
  workflow_dispatch:
```
O `concurrency` group `daily-collect` com `cancel-in-progress: false` (daily.yml)
garante que dois runs não colidam — importante ao aumentar a frequência.

O **launchd local** (`automation/com.emaus.dashboard.daily.plist`) está
documentado como **legado/desligado** (README: "com o deploy na nuvem o launchd
deve ficar desligado"). Roda às 06:30 via `StartCalendarInterval` único.

Cada JSON já grava o horário da geração:
- `dashboard.json` → `collect.py:577` `generated_at: datetime.now(TZ).isoformat(...)`
- `loja.json` → `collect.py:318`; `ads.json` → `collect.py:468`.
O front mostra "Atualizado em <data/hora pt-BR>" (app-organico.js:70 etc.).

Custo por run: orgânico é incremental (cache de insights, só posts <30d
re-buscam — collect.py:185-189); loja usa cache de itens e catálogo 1×/semana
(loja_api.py:461-465); ads é leve com token durável. IA (Gemini/Claude) roda a
cada coleta — é o item mais caro (ver Maintenance).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Validar YAML | `python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/daily.yml'))"` | exit 0 (se `pyyaml` existir) ou pule |
| Ver cron | `grep -n "cron:" .github/workflows/daily.yml` | mostra a nova linha |

## Scope

**In scope**:
- `.github/workflows/daily.yml` — mudar o cron para 3×/dia (única mudança obrigatória).
- `automation/com.emaus.dashboard.daily.plist` — **opcional**, só se o operador
  quiser também o modo local 3×/dia (ver Step 2; padrão: deixar como está).

**Out of scope**:
- `collect.py` e a lógica de coleta (já tolerante/incremental — nada muda).
- O front-end (já mostra `generated_at`).

## Git workflow

- Branch: `advisor/003-coleta-3x`
- 1 commit. Mensagem: `chore: coletar 3x ao dia (06:30, 12:30, 18:30 BRT)`.

## Steps

### Step 1: Trocar o cron do GitHub Actions para 3×/dia

Em `.github/workflows/daily.yml`, troque o bloco `schedule` por:
```yaml
on:
  schedule:
    # 3x ao dia: 06:30, 12:30 e 18:30 BRT (UTC-3) = 09:30, 15:30 e 21:30 UTC.
    - cron: "30 9,15,21 * * *"
  workflow_dispatch:
```
> Não mexa em mais nada do workflow. O `concurrency.group: daily-collect` já
> evita sobreposição se um run demorar.

**Verify**: `grep -n '30 9,15,21' .github/workflows/daily.yml` → 1 ocorrência.

### Step 2 (OPCIONAL): Modo local 3×/dia (só se o operador pedir)

O launchd só aceita 1 horário por plist e está documentado como desligado. Se o
operador quiser rodar também localmente 3×/dia, a forma idiomática é trocar
`StartCalendarInterval` (um dict) por um **array** de dicts:
```xml
    <key>StartCalendarInterval</key>
    <array>
        <dict><key>Hour</key><integer>6</integer><key>Minute</key><integer>30</integer></dict>
        <dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>30</integer></dict>
        <dict><key>Hour</key><integer>18</integer><key>Minute</key><integer>30</integer></dict>
    </array>
```
e recarregar: `launchctl unload <plist>; launchctl load <plist>`.
> **Padrão deste plano: NÃO fazer o Step 2** — a produção é o GitHub Actions;
> rodar local junto causa commits divergentes (alertado no README). Só execute se
> o operador confirmar que quer o modo local ativo. Se não, pule.

**Verify** (se executado): `plutil -lint automation/com.emaus.dashboard.daily.plist` → `OK`.

## Test plan

Sem teste automatizado (mudança de config de agendamento). Validação:
1. `grep -n "cron:" .github/workflows/daily.yml` mostra `30 9,15,21 * * *`.
2. Se `pyyaml` disponível, o YAML carrega sem erro (comando da tabela).
3. Após merge, no GitHub: aba **Actions** deve listar 3 execuções agendadas/dia
   (verificável no dia seguinte). O operador pode disparar `workflow_dispatch`
   manualmente para confirmar que um run extra funciona sem colidir.

## Done criteria

- [ ] `grep -c '30 9,15,21' .github/workflows/daily.yml` → 1
- [ ] YAML válido (comando da tabela, se aplicável)
- [ ] Step 2 NÃO executado, a menos que o operador tenha confirmado
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- O cron atual não casa com "Current state" (drift — talvez já alterado).
- O operador pedir frequência diferente (ex.: de hora em hora) — confirme os
  horários exatos antes de escrever um cron mais agressivo (custo de IA cresce
  linearmente — ver Maintenance).

## Maintenance notes

- **Custo**: cada run chama a IA (Gemini/Claude) para as 3 abas. 3×/dia ≈ 3× o
  custo de IA/dia. Combinado ao Plan 001 (Claude Opus, mais caro), monitore o
  gasto. Mitigações: setar `CLAUDE_MODEL` para um modelo mais barato, ou rodar a
  IA só no 1º run do dia (passar `--no-ai` nos runs de 12:30/18:30 — exigiria
  parametrizar o workflow; deferido, não faça agora sem pedido).
- **"Dia atual nas métricas"**: já acontece — `_upsert_daily` (collect.py:73)
  substitui o registro de hoje a cada run, então a cada coleta o dia corrente
  fica mais completo. Nada a fazer aqui além de rodar mais vezes.
- Revisor deve checar: nenhum step `if:` foi quebrado; o deploy FTP continua
  guardado por `env.FTP_SERVER != ''`.
