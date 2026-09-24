#!/usr/bin/env bash
# Plano 292 (Rodada 9, T5) — matriz de papel × permissão para 'vendedor' isolado e
# combinado (CSV), do lado do PHP (roles.php) e do JS (app-shared.js). Roda os dois testes
# de união e para se qualquer um falhar.
set -euo pipefail
cd "$(dirname "$0")/.."
php deploy/test-papeis-uniao.php
node deploy/test-papeis-uniao.js
