#!/usr/bin/env bash
# install.sh — instala/atualiza a automação de coleta (launchd).
#
# POR QUE OS SCRIPTS RODAM DE ~/Library E NÃO DAQUI:
# o macOS (TCC) NÃO deixa o launchd executar/escrever DENTRO de ~/Documents. Como o
# repo vive em ~/Documents/Emaus/Dashboard, os scripts de automação são COPIADOS pra
# ~/Library/Application Support/emaus-automation e os plists apontam pra lá. A coleta
# em si (collect.py lendo/gravando o ~/Documents) funciona porque o operador deu
# Full Disk Access ao /bin/bash (Ajustes > Privacidade > Acesso Total ao Disco).
# Ver a memória "automacao-coleta-tcc-fda".
#
# Uso: bash automation/install.sh   (re-rode sempre que editar os scripts/plists)
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="$HOME/Library/Application Support/emaus-automation"
AGENTS="$HOME/Library/LaunchAgents"
UID_N="$(id -u)"
mkdir -p "$STATE_DIR" "$AGENTS"

echo "==> copiando scripts para $STATE_DIR"
cp "$REPO/automation/run_daily.sh" "$REPO/automation/run_sync_clientes.sh" "$STATE_DIR/"
chmod +x "$STATE_DIR"/run_*.sh

echo "==> instalando plists em $AGENTS"
cp "$REPO/automation/com.emaus.dashboard.daily.plist" "$AGENTS/"
cp "$REPO/automation/com.emaus.clientes.sync.plist"   "$AGENTS/"

for label in com.emaus.dashboard.daily com.emaus.clientes.sync; do
  launchctl bootout "gui/$UID_N/$label" 2>/dev/null || true
  launchctl bootstrap "gui/$UID_N" "$AGENTS/$label.plist"
  echo "   carregado: $label"
done

echo "==> pronto. Jobs carregados:"
launchctl list | grep -i emaus || true
echo
echo "Se algum disparo der 'Operation not permitted', falta o Full Disk Access no /bin/bash."
echo "Teste manual do daily:  launchctl kickstart -k gui/$UID_N/com.emaus.dashboard.daily"
