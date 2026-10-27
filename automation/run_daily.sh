#!/bin/bash
# run_daily.sh — Coleta diária do dashboard de analytics do @coletivo_emaus.
#
# APOSENTADO. O plist que o disparava (com.emaus.dashboard.daily.plist, 3x/dia)
# está `.disabled` desde o plano 138 e não roda desde 17/07/2026. Quem faz a
# coleta diária hoje é o GitHub Actions: .github/workflows/coleta-diaria.yml,
# 09:13 UTC = 06:13 em São Paulo, publicando por deploy/deploy-data.sh. Pra
# coletar à mão fora desse horário, use collector/coleta_manual.sh.
#
# 1) renova o token semanalmente (preventivo)  2) roda o collector.
set -uo pipefail

# PATHs explícitos (launchd roda com ambiente mínimo)
export PATH="$HOME/.local/bin:$PATH:/usr/bin:/bin:/usr/sbin:/sbin"
for d in /opt/homebrew/bin /Library/Frameworks/Python.framework/Versions/3.9/bin; do
  [ -d "$d" ] && PATH="$PATH:$d"
done

DASH="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"  # install.sh grava o caminho absoluto na cópia
COLLECTOR="$DASH/collector"
# launchd (TCC) não deixa escrever DENTRO de ~/Documents; logs e marcadores vão
# pra cá. A COLETA em si (collect.py lendo/gravando o Documents) é coberta pelo
# Full Disk Access do /bin/bash. Ver automation/install.sh e a memória TCC/FDA.
STATE_DIR="$HOME/Library/Application Support/emaus-automation"
mkdir -p "$STATE_DIR"
LOG="$STATE_DIR/last_run.log"

UV="${UV:-$(command -v uv || echo "$HOME/.local/bin/uv")}"

ts() { date "+%Y-%m-%d %H:%M:%S"; }

{
  echo "===================================================="
  echo "[$(ts)] início da coleta diária"

  # --- Guarda "1 sucesso por dia" ----------------------------------------------
  # O plist tem 3 horários (06:30/12:00/20:00) só pra pegar o Mac acordado em algum
  # deles (06:30 sozinho falhava: laptop desligado à noite não recupera disparo
  # perdido). Se já coletou COM SUCESSO hoje, sai na hora — não gasta cota de IA à
  # toa. Falha NÃO grava o marcador, então o próximo horário re-tenta no mesmo dia.
  DONE_MARK="$STATE_DIR/.last_success_day"
  if [ "$(cat "$DONE_MARK" 2>/dev/null)" = "$(date +%Y-%m-%d)" ]; then
    echo "[$(ts)] já coletou com sucesso hoje, pulando."
    exit 0
  fi

  # --- Token do IG: NÃO precisa renovar ----------------------------------------
  # O token que o collector usa (INSTAGRAM_ACCESS_TOKEN em collector/.env, Plano 043)
  # é SYSTEM_USER do Meta Business — VÁLIDO e SEM EXPIRAÇÃO (conferido 2026-07-17 via
  # debug_token). O antigo refresh_token.py mirava OUTRO token, morto, em
  # claude-instagram/.env (code 190), e gerava alarme falso. Removido de propósito.

  # --- Coleta + análise + IA + dashboard.json ----------------------------------
  echo "[$(ts)] rodando collector..."
  cd "$COLLECTOR" || { echo "ERRO: cd $COLLECTOR"; exit 1; }
  if "$UV" run --quiet collect.py; then
    echo "[$(ts)] coleta concluída com sucesso."
    date +%Y-%m-%d > "$DONE_MARK"
  else
    echo "[$(ts)] ERRO: collector falhou (exit $?)."
    exit 1
  fi
  echo "[$(ts)] fim."
} >> "$LOG" 2>&1
