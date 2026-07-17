#!/bin/bash
# run_sync_clientes.sh — sync rápido de clientes/pedidos (Plano 060), a cada
# ~10min via launchd (com.emaus.clientes.sync.plist). Não mexe no job diário.
set -uo pipefail
export PATH="/Users/mac/.local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:/Library/Frameworks/Python.framework/Versions/3.9/bin"

DASH="/Users/mac/Documents/Emaus/Dashboard"
COLLECTOR="$DASH/collector"
# logs fora do ~/Documents (TCC bloqueia o launchd de escrever lá). Ver run_daily.sh.
STATE_DIR="$HOME/Library/Application Support/emaus-automation"
mkdir -p "$STATE_DIR"
LOG="$STATE_DIR/sync_clientes.log"
UV="$(command -v uv || echo /Users/mac/.local/bin/uv)"

ts() { date "+%Y-%m-%d %H:%M:%S"; }

{
  echo "[$(ts)] sync rápido de clientes/pedidos..."
  cd "$COLLECTOR" || { echo "ERRO: cd $COLLECTOR"; exit 1; }
  "$UV" run --quiet sync_pedidos_rapido.py || echo "[$(ts)] AVISO: sync rápido falhou (tenta de novo na próxima)."
} >> "$LOG" 2>&1
