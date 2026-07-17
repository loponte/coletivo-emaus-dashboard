#!/bin/bash
# run_daily.sh — Coleta diária do dashboard de analytics do @coletivo_emaus.
# Disparado pelo launchd (com.emaus.dashboard.daily.plist) ~06:30.
# 1) renova o token semanalmente (preventivo)  2) roda o collector.
set -uo pipefail

# PATHs explícitos (launchd roda com ambiente mínimo)
export PATH="/Users/mac/.local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:/Library/Frameworks/Python.framework/Versions/3.9/bin"

DASH="/Users/mac/Documents/Emaus/Dashboard"
IG_SCRIPTS="/Users/mac/Documents/Emaus/Estrutura/claude-instagram/scripts"
COLLECTOR="$DASH/collector"
# launchd (TCC) não deixa escrever DENTRO de ~/Documents; logs e marcadores vão
# pra cá. A COLETA em si (collect.py lendo/gravando o Documents) é coberta pelo
# Full Disk Access do /bin/bash. Ver automation/install.sh e a memória TCC/FDA.
STATE_DIR="$HOME/Library/Application Support/emaus-automation"
mkdir -p "$STATE_DIR"
LOG="$STATE_DIR/last_run.log"
REFRESH_MARK="$STATE_DIR/.last_refresh"

UV="$(command -v uv || echo /Users/mac/.local/bin/uv)"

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

  # --- Renovação preventiva do token (a cada 7 dias) ---------------------------
  need_refresh=1
  if [ -f "$REFRESH_MARK" ]; then
    last=$(cat "$REFRESH_MARK" 2>/dev/null || echo 0)
    now=$(date +%s)
    age=$(( (now - last) / 86400 ))
    [ "$age" -lt 7 ] && need_refresh=0
  fi
  if [ "$need_refresh" -eq 1 ]; then
    echo "[$(ts)] renovando token (refresh_token.py)..."
    if "$UV" run --quiet --with requests --with python-dotenv python "$IG_SCRIPTS/refresh_token.py"; then
      date +%s > "$REFRESH_MARK"
      echo "[$(ts)] token renovado."
    else
      echo "[$(ts)] AVISO: refresh falhou — seguindo com token atual."
    fi
  else
    echo "[$(ts)] token renovado há <7 dias, pulando refresh."
  fi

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
