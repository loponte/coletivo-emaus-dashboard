#!/bin/bash
# coleta_manual.sh — roda TODAS as coletas numa tacada só (orgânico + loja/
# estoque/catálogo + anúncios + GA4 + sync de pedidos), pra uso manual.
# Substitui os scripts separados em ~/Library/Application Support/
# emaus-automation/ (run_daily.sh + run_sync_clientes.sh).
#
# ⚠️ O cabeçalho antigo dizia que aqueles "continuam cadastrados no launchd
# (3x/dia + a cada ~10min)". CADUCOU. Medido em 28/07/2026: os dois plists
# estão `.disabled` em ~/Library/LaunchAgents/ (desde o plano 138) e
# `launchctl list | grep emaus` devolve UMA linha — o bot de WhatsApp. E o
# `daily.yml` do GitHub Actions foi removido em 27/07 por decisão do operador.
# Ou seja: NADA coleta sozinho hoje. Quem roda a coleta é você, por aqui.
set -uo pipefail

COLLECTOR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UV="$(command -v uv || echo /Users/mac/.local/bin/uv)"
cd "$COLLECTOR" || { echo "ERRO: cd $COLLECTOR"; exit 1; }

echo "== coleta completa (orgânico + loja + anúncios + GA4) =="
"$UV" run --quiet collect.py "$@"

echo "== sync rápido de pedidos (reforço) =="
"$UV" run --quiet sync_pedidos_rapido.py
