#!/usr/bin/env bash
# Publica os dados com deploy-data.sh e REPETE só quando a falha foi de conexão
# (exit 75). Uma recusa da guarda de IA (exit 1) sai na hora: repetir não muda nada.
#
# Por que existe: em 05/10/2026 a coleta diária e o aplicar-ia morreram no primeiro
# "Connection refused" da HostGator e o painel ficou dois dias com o número velho.
# Esperas de 2, 5 e 10 min dão tempo de o bloqueio temporário do firewall expirar.
# Uso: ./deploy/deploy-data-tentativas.sh [args do deploy-data.sh]

set -uo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ESPERAS=(${DEPLOY_ESPERAS:-120 300 600})

tentativa=1
while true; do
  "$DIR/deploy-data.sh" "$@"
  rc=$?
  [ "$rc" -eq 0 ] && exit 0
  if [ "$rc" -ne 75 ]; then
    echo "deploy-data.sh saiu com $rc (não é falha de conexão) — sem nova tentativa." >&2
    exit "$rc"
  fi
  if [ "$tentativa" -gt "${#ESPERAS[@]}" ]; then
    echo "::error::servidor recusou a conexão em $tentativa tentativas — dados NÃO publicados." >&2
    exit "$rc"
  fi
  espera="${ESPERAS[$((tentativa - 1))]}"
  echo "Conexão com o servidor falhou (tentativa $tentativa). Nova tentativa em ${espera}s..." >&2
  sleep "$espera"
  tentativa=$((tentativa + 1))
done
