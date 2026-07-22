#!/usr/bin/env bash
# Confere que nenhum arquivo com PII de cliente está versionado (Plano 139).
# Uso: ./deploy/checar-pii-no-git.sh   → exit 0 quando limpo.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
falhou=0

# Versionados de propósito e SEM PII (DDL/DML puro). Se entrar um .sql novo,
# classifique antes de acrescentar aqui. (139)
PERMITIDOS='deploy/merge-clientes.sql'

# 1) nada com PII no índice
for padrao in 'loja\.json' 'loja_cache\.json' '\.sqlite' '\.db$' '\.sql$' '\.csv$' '\.xlsx$'; do
  achados="$(git ls-files | grep -E "$padrao" | grep -vxF "$PERMITIDOS" || true)"
  if [ -n "$achados" ]; then
    echo "FALHA: versionado e não deveria estar:"; echo "$achados" | sed 's/^/    /'
    falhou=1
  fi
done

# 2) as convenções de backup também precisam estar cobertas
for f in clientes.sqlite.bak clientes.sqlite.gz clientes.db dump.sql \
         web/data/loja.json collector/data/loja_cache.json; do
  git check-ignore -q "$f" || { echo "FALHA: $f NÃO está no .gitignore"; falhou=1; }
done

# 3) e o que DEVE continuar versionado não pode ter sido varrido junto
for f in web/data/dashboard.json web/data/ads.json web/data/ga4.json; do
  git ls-files --error-unmatch "$f" >/dev/null 2>&1 || { echo "FALHA: $f deveria continuar versionado"; falhou=1; }
done

[ "$falhou" -eq 0 ] && echo "ok: nenhuma PII versionada, nenhum artefato público perdido"
exit "$falhou"
