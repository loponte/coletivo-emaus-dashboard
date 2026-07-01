#!/bin/bash
# abrir-dashboard.command — clique duplo no Finder para rodar o painel local.
# Sobe o servidor PHP embutido com a config de dev (.painel-config.php) e abre o navegador.
# No modo dev o código de login NÃO vai por e-mail — ele aparece AQUI nesta janela.
# Ctrl+C ou feche a janela para parar.
#
# Para servir outra árvore (ex.: worktree de um plano em revisão):
#   ./abrir-dashboard.command /caminho/do/worktree
cd "$(dirname "$0")" || exit 1
ROOT="${1:-$PWD}"                                # opcional: raiz alternativa (worktree)
export PAINEL_CONFIG="$PWD/.painel-config.php"   # config/db/otp sempre os do dashboard
PORT=8099

# derruba servidor antigo na porta (evita servir código velho sem perceber)
lsof -ti:"$PORT" | xargs kill 2>/dev/null

# códigos de login aparecem nesta janela (modo dev grava em .painel-data/otp_dev.log)
mkdir -p .painel-data && touch .painel-data/otp_dev.log
tail -F .painel-data/otp_dev.log 2>/dev/null &
TAIL_PID=$!
trap 'kill "$TAIL_PID" 2>/dev/null' EXIT

( sleep 1; open "http://localhost:$PORT/login.php" ) &
echo "Painel em http://localhost:$PORT  (servindo $ROOT/web)"
echo "Peça o código na tela de login — ele aparece AQUI embaixo (6 dígitos no fim da linha)."
php -S "localhost:$PORT" -t "$ROOT/web"
