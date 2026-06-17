#!/bin/bash
# abrir-dashboard.command — clique duplo no Finder para ver o dashboard.
# Sobe um servidor local e abre o navegador. Ctrl+C ou feche a janela para parar.
cd "$(dirname "$0")" || exit 1
PORT=8099
# serve a pasta web/ (onde estão index.html e data/dashboard.json)
if ! lsof -ti:"$PORT" >/dev/null 2>&1; then
  python3 -m http.server "$PORT" --directory web >/dev/null 2>&1 &
  sleep 1
fi
open "http://localhost:$PORT/index.html"
echo "Dashboard em http://localhost:$PORT/index.html"
echo "Feche esta janela para encerrar o servidor."
wait
