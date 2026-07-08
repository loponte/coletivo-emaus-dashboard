#!/usr/bin/env bash
# Deploy TARGETADO de collector/data/clientes.sqlite pro servidor (Plano 061).
# Sobe SÓ esse arquivo, para FORA do docroot — não passa por deploy-manual.sh
# (que só espelha web/). Rode depois de cada coleta que você queira publicar.
#
# Requer em ~/.emaus-deploy/secrets.env (fora do git), além das chaves já
# usadas por deploy-manual.sh: CLIENTES_DB_REMOTE_PATH=/home3/SEU_USUARIO/painel-data/clientes.sqlite
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_FILE="$HOME/.emaus-deploy/secrets.env"
KEY_FILE="$HOME/.emaus-deploy/id_deploy"
LOCAL_DB="$REPO_ROOT/collector/data/clientes.sqlite"

[ -f "$LOCAL_DB" ] || { echo "Erro: $LOCAL_DB não existe — rode o seed/coleta primeiro (Plano 060)." >&2; exit 1; }
[ -f "$SECRETS_FILE" ] || { echo "Erro: $SECRETS_FILE não existe." >&2; exit 1; }
# shellcheck disable=SC1090
source "$SECRETS_FILE"
: "${CLIENTES_DB_REMOTE_PATH:?defina CLIENTES_DB_REMOTE_PATH em $SECRETS_FILE (ex.: /home3/SEU_USUARIO/painel-data/clientes.sqlite)}"

TMP_KEY="$(mktemp)"; trap 'rm -f "$TMP_KEY"' EXIT
cp "$KEY_FILE" "$TMP_KEY"; chmod 600 "$TMP_KEY"
ssh-keygen -p -P "${SSH_PASSPHRASE:-}" -N "" -f "$TMP_KEY" >/dev/null

echo "==> Enviando $LOCAL_DB -> ${SSH_HOST}:${CLIENTES_DB_REMOTE_PATH} ..."
lftp -u "${SSH_USER}," "sftp://${SSH_HOST}" -e "
  set sftp:connect-program 'ssh -a -x -i ${TMP_KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -p ${SSH_PORT:-22}';
  set sftp:auto-confirm yes;
  set net:timeout 60;
  put ${LOCAL_DB} -o ${CLIENTES_DB_REMOTE_PATH};
  bye
"
echo "==> Deploy do clientes.sqlite concluído."
