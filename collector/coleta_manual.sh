#!/bin/bash
# coleta_manual.sh — roda a coleta completa (orgânico + loja/estoque/catálogo +
# anúncios + GA4) numa tacada só, pra uso manual na bancada local.
#
# Quem coleta sozinho hoje: o GitHub Actions. `.github/workflows/coleta-diaria.yml`
# roda 09:13 UTC (06:13 em São Paulo) e publica em produção pelo deploy-data.sh.
# O cabeçalho antigo dizia que "NADA coleta sozinho hoje" — isso valia em
# 28/07/2026, quando o `daily.yml` tinha acabado de ser removido, e caducou
# quando a coleta diária voltou pelo Actions. O que segue valendo: os dois plists
# de launchd (com.emaus.dashboard.daily, com.emaus.clientes.sync) estão
# `.disabled` em ~/Library/LaunchAgents/ desde o plano 138 — nada do painel roda
# no Mac por conta própria.
#
# Este script existe pra quando você quer coletar AGORA, fora do horário do CI.
# A IA do painel continua fora daqui (skill painel-atualiza, plano Max).
set -uo pipefail

COLLECTOR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UV="${UV:-$(command -v uv || echo "$HOME/.local/bin/uv")}"
cd "$COLLECTOR" || { echo "ERRO: cd $COLLECTOR"; exit 1; }

echo "== coleta completa (orgânico + loja + anúncios + GA4) =="
"$UV" run --quiet collect.py "$@"

# Não chame sync_pedidos_rapido.py aqui. Ele era o "reforço" de quando o launchd
# rodava os dois em cadências diferentes; logo DEPOIS do collect.py ele é
# estritamente redundante — os dois fazem o MESMO clientes_db.upsert_from_raw()
# no MESMO collector/data/clientes.sqlite, e a janela dele (14d) cabe inteira
# dentro da que o collect.py acabou de cobrir (loja_api.RECENT_DAYS=95). O script
# segue no repo por outro motivo — ver o docstring dele.
