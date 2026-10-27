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

# ⛔ DESLIGADO EM 05/08/2026 — a coleta mudou para o GitHub Actions.
# Quem coleta hoje é .github/workflows/coleta-diaria.yml (cron 13 9 * * * = 06:13 BRT).
# Rodar este script de volta cria DOIS escritores em data/history/*.jsonl, que é série
# acumulada e NÃO regenerável (o git é a única cópia). Pior: o daily.plist tem RunAtLoad,
# então o bootstrap abaixo dispararia uma coleta na hora, sem esperar horário nenhum.
# Os arquivos ficam aqui porque a explicação de TCC/FDA neles ainda vale se um dia
# precisarmos voltar — não porque o agendamento deva voltar.
if [ "${EMAUS_LAUNCHD_SIM:-}" != "1" ]; then
  echo "install.sh está desligado: a coleta roda no GitHub Actions às 06:13 (BRT)." >&2
  echo "Reativar agenda no Mac cria dois escritores em data/history/ e perde dado." >&2
  echo "Se você realmente precisa (ex.: o Actions caiu), rode:" >&2
  echo "    EMAUS_LAUNCHD_SIM=1 bash automation/install.sh" >&2
  echo "e DESATIVE o schedule de coleta-diaria.yml antes, para não ter os dois." >&2
  exit 1
fi

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="$HOME/Library/Application Support/emaus-automation"
AGENTS="$HOME/Library/LaunchAgents"
UID_N="$(id -u)"
mkdir -p "$STATE_DIR" "$AGENTS"

echo "==> copiando scripts para $STATE_DIR"
for s in run_daily.sh run_sync_clientes.sh; do
  # a cópia mora fora do repo: fixa DASH no caminho absoluto do repo
  sed "s|^DASH=.*|DASH=\"$REPO\"|" "$REPO/automation/$s" > "$STATE_DIR/$s"
done
chmod +x "$STATE_DIR"/run_*.sh

echo "==> instalando plists em $AGENTS"
for p in com.emaus.dashboard.daily com.emaus.clientes.sync; do
  sed "s|{{HOME}}|$HOME|g" "$REPO/automation/$p.plist" > "$AGENTS/$p.plist"
done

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
