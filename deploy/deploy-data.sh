#!/usr/bin/env bash
# Deploy dos DADOS do painel (web/data/*.json) para a HostGator — Plano 140.
#
# Por que existe um canal separado: o deploy de CÓDIGO (deploy/deploy-manual.sh)
# espelhava ./web/ inteiro com --transfer-all, então subia os JSON de dado junto e
# SOBRESCREVIA os de produção. Hoje é inofensivo (os arquivos são idênticos), mas vira
# armadilha no dia em que algo passar a gerar dado do lado do servidor — é a mesma
# classe de acidente que deploy-clientes-db.sh existe pra evitar no SQLite.
#
# Consequência operacional: depois do Plano 140, `deploy-manual.sh` NÃO atualiza mais
# os dados do painel. Publicou dado novo (collector)? Rode este script também.
#
# Credenciais em ~/.emaus-deploy/secrets.env (fora do git): SSH_HOST/SSH_USER/SSH_PORT/
# SSH_PASSPHRASE. Uso: ./deploy/deploy-data.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_FILE="$HOME/.emaus-deploy/secrets.env"
KEY_FILE="$HOME/.emaus-deploy/id_deploy"

[ -d "$REPO_ROOT/web/data" ] || { echo "Erro: $REPO_ROOT/web/data não existe — rode o collector primeiro." >&2; exit 1; }
[ -f "$SECRETS_FILE" ]       || { echo "Erro: $SECRETS_FILE não existe (SSH_HOST/SSH_USER/SSH_PORT/SSH_PASSPHRASE)." >&2; exit 1; }
[ -f "$KEY_FILE" ]           || { echo "Erro: $KEY_FILE não existe." >&2; exit 1; }
# shellcheck disable=SC1090
source "$SECRETS_FILE"
: "${SSH_HOST:?defina SSH_HOST em $SECRETS_FILE}"

cd "$REPO_ROOT"

TMP_KEY="$(mktemp)"
trap 'rm -f "$TMP_KEY"' EXIT
cp "$KEY_FILE" "$TMP_KEY"; chmod 600 "$TMP_KEY"
# Copia sem passphrase (efêmera) — a chave original em ~/.emaus-deploy/id_deploy não é tocada.
ssh-keygen -p -P "${SSH_PASSPHRASE:-}" -N "" -f "$TMP_KEY" >/dev/null

# Mesma verificação de identidade do servidor do deploy de código: se a HostGator trocar
# a chave do host, o script FALHA em vez de conectar em silêncio. (139)
CONN="set sftp:connect-program 'ssh -a -x -i ${TMP_KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$HOME/.emaus-deploy/known_hosts -p ${SSH_PORT:-22}'; set net:timeout 25;"

echo "==> Publicando web/data/ -> ${SSH_HOST}:public_html/data/ ..."
lftp -u "${SSH_USER}," "sftp://${SSH_HOST}" -e "
  ${CONN}
  mirror -R --verbose --ignore-time --transfer-all --no-perms ./web/data/ public_html/data/;
  bye
"
echo "==> Deploy dos dados concluído."
