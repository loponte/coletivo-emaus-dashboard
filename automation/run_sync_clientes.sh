#!/bin/bash
# run_sync_clientes.sh — sync rápido de clientes/pedidos (Plano 060).
#
# APOSENTADO. O plist que o disparava (com.emaus.clientes.sync.plist, a cada
# ~10min) está `.disabled` desde o plano 138 e não roda desde 17/07/2026. Em
# produção quem mantém pedido fresco é o webhook da Loja Integrada; este caminho
# só toca o sqlite local. Ver o docstring de collector/sync_pedidos_rapido.py
# antes de reativar qualquer coisa aqui.
set -uo pipefail
export PATH="$HOME/.local/bin:$PATH:/usr/bin:/bin:/usr/sbin:/sbin"
for d in /opt/homebrew/bin /Library/Frameworks/Python.framework/Versions/3.9/bin; do
  [ -d "$d" ] && PATH="$PATH:$d"
done

DASH="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"  # install.sh grava o caminho absoluto na cópia
COLLECTOR="$DASH/collector"
# logs fora do ~/Documents (TCC bloqueia o launchd de escrever lá). Ver run_daily.sh.
STATE_DIR="$HOME/Library/Application Support/emaus-automation"
mkdir -p "$STATE_DIR"
LOG="$STATE_DIR/sync_clientes.log"
UV="${UV:-$(command -v uv || echo "$HOME/.local/bin/uv")}"

ts() { date "+%Y-%m-%d %H:%M:%S"; }

{
  echo "[$(ts)] sync rápido de clientes/pedidos..."
  cd "$COLLECTOR" || { echo "ERRO: cd $COLLECTOR"; exit 1; }
  "$UV" run --quiet sync_pedidos_rapido.py || echo "[$(ts)] AVISO: sync rápido falhou (tenta de novo na próxima)."
} >> "$LOG" 2>&1
