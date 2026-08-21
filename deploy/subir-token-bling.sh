#!/usr/bin/env bash
# Sobe collector/bling_token.json para painel-data/ no servidor (Plano 244) — o token OAuth
# que web/inc/bling_client.php usa para buscar o detalhe do pedido dentro do webhook.
#
# UM DONO SÓ: o refresh_token do Bling é rotacionado a cada refresh; quem refresca por último
# é o dono da cadeia. Depois deste upload o SERVIDOR é o dono e o Mac deixa de ser — por isso
# o script RECUSA sobrescrever um token que já exista lá (o do servidor pode estar mais novo
# que o seu, e clobber mataria a cadeia dele). `--forcar` só quando você acabou de
# re-autorizar no Mac (bling_api.py --auth <code>) e QUER trocar o dono de volta.
#
# Requer ~/.emaus-deploy/secrets.env (SSH_HOST/SSH_USER/SSH_PORT/SSH_PASSPHRASE +
# CLIENTES_DB_REMOTE_PATH — o token vai para o MESMO diretório do clientes.sqlite, que é o
# PRIV_DIR do painel-config.php). Mesma conexão de deploy/deploy-clientes-db.sh.
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_FILE="$HOME/.emaus-deploy/secrets.env"
KEY_FILE="$HOME/.emaus-deploy/id_deploy"
# BLING_TOKEN_LOCAL sobrescreve o caminho (útil rodando de um worktree, que não tem os gitignored).
LOCAL_TOKEN="${BLING_TOKEN_LOCAL:-$REPO_ROOT/collector/bling_token.json}"
FORCAR=0; [ "${1:-}" = "--forcar" ] && FORCAR=1

[ -f "$LOCAL_TOKEN" ]  || { echo "Erro: $LOCAL_TOKEN não existe — autorize no Mac primeiro (bling_api.py --auth <code>)." >&2; exit 1; }
[ -f "$SECRETS_FILE" ] || { echo "Erro: $SECRETS_FILE não existe." >&2; exit 1; }
python3 -c 'import json,sys; t=json.load(open(sys.argv[1])); assert t.get("access_token") and t.get("refresh_token") and t.get("obtido_em")' "$LOCAL_TOKEN" \
  || { echo "Erro: $LOCAL_TOKEN não tem access_token/refresh_token/obtido_em — não subo token quebrado." >&2; exit 1; }
# shellcheck disable=SC1090
source "$SECRETS_FILE"
: "${CLIENTES_DB_REMOTE_PATH:?defina CLIENTES_DB_REMOTE_PATH em $SECRETS_FILE}"
REMOTE_DIR="$(dirname "$CLIENTES_DB_REMOTE_PATH")"
REMOTE_TOKEN="$REMOTE_DIR/bling_token.json"

TMP_KEY="$(mktemp)"
trap 'rm -f "$TMP_KEY"' EXIT
cp "$KEY_FILE" "$TMP_KEY"; chmod 600 "$TMP_KEY"
ssh-keygen -p -P "${SSH_PASSPHRASE:-}" -N "" -f "$TMP_KEY" >/dev/null
CONN="set sftp:connect-program 'ssh -a -x -i ${TMP_KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$HOME/.emaus-deploy/known_hosts -p ${SSH_PORT:-22}'; set net:timeout 60; set net:max-retries 2;"
lftp_do() { lftp -u "${SSH_USER}," "sftp://${SSH_HOST}" -e "${CONN} $1 bye"; }

lftp_do "cls -d ${REMOTE_DIR};" >/dev/null 2>&1 \
  || { echo "Erro: não consegui listar ${REMOTE_DIR} no servidor (conexão/credencial?) — abortando." >&2; exit 1; }

if [ -n "$(lftp_do "cls -1 ${REMOTE_TOKEN};" 2>/dev/null)" ] && [ "$FORCAR" -ne 1 ]; then
  echo "Erro: ${REMOTE_TOKEN} JÁ EXISTE no servidor — ele é o dono da cadeia do token." >&2
  echo "      Se você acabou de re-autorizar no Mac e quer trocar o dono: $0 --forcar" >&2
  exit 1
fi

echo "==> Subindo $LOCAL_TOKEN -> ${SSH_HOST}:${REMOTE_TOKEN} ..."
lftp_do "put -O ${REMOTE_DIR} ${LOCAL_TOKEN} -o bling_token.json; chmod 600 ${REMOTE_TOKEN};"
echo "==> OK. A partir de agora o SERVIDOR é o dono do token; o Mac só volta com bling_api.py --auth (e isso mata o do servidor)."
echo "    Falta no painel-config.php: 'BLING_CLIENT_ID' => (o mesmo do collector/.env). Sem ele o refresh falha (audit: bling_refresh_falhou)."
