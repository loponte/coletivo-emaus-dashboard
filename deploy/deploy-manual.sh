#!/usr/bin/env bash
# Deploy manual de web/ para a HostGator — mesma lógica do .github/workflows/deploy.yml
# (SSH+lftp como primário, FTPS como fallback), rodando local no Mac enquanto o
# GitHub Actions estiver bloqueado por billing (GitHub Education em análise).
#
# Credenciais NÃO ficam no repo: lidas de ~/.emaus-deploy/secrets.env (fora do git).
# Uso: ./deploy/deploy-manual.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_FILE="$HOME/.emaus-deploy/secrets.env"
KEY_FILE="$HOME/.emaus-deploy/id_deploy"

if [ ! -f "$SECRETS_FILE" ]; then
  echo "Erro: $SECRETS_FILE não existe. Crie-o com SSH_HOST/SSH_USER/SSH_PORT/SSH_PASSPHRASE e/ou FTP_SERVER/FTP_USERNAME/FTP_PASSWORD/FTP_DIR." >&2
  exit 1
fi
# shellcheck disable=SC1090
source "$SECRETS_FILE"

cd "$REPO_ROOT"

if [ -n "${SSH_HOST:-}" ] && [ -f "$KEY_FILE" ]; then
  echo "==> Deploy via SSH/SFTP (lftp) para $SSH_HOST..."
  TMP_KEY="$(mktemp)"
  cleanup() { rm -f "$TMP_KEY"; }
  trap cleanup EXIT

  cp "$KEY_FILE" "$TMP_KEY"
  chmod 600 "$TMP_KEY"
  # Copia sem passphrase (efêmera) — a chave original em ~/.emaus-deploy/id_deploy não é tocada.
  ssh-keygen -p -P "${SSH_PASSPHRASE:-}" -N "" -f "$TMP_KEY" >/dev/null

  # Verificar a identidade do servidor: sem isto um MITM recebe (ou substitui) o banco
  # com PII de cliente sem aviso nenhum. Se a HostGator trocar a chave do host, o
  # script passa a FALHAR em vez de conectar em silêncio — é o comportamento desejado;
  # nesse caso rode o ssh-keyscan de novo, conscientemente. (139)
  #
  # Canal de CÓDIGO não carrega DADO: com `data/` no mirror, um deploy de CSS
  # sobrescrevia os JSON de produção. Hoje é inofensivo (os arquivos são idênticos),
  # mas vira armadilha no dia em que algo passar a gerar dado do lado do servidor —
  # é a mesma classe de acidente que deploy-clientes-db.sh existe pra evitar no SQLite.
  # Os JSON sobem pelo canal dedicado: deploy/deploy-data.sh. (140)
  lftp -u "${SSH_USER},"  "sftp://${SSH_HOST}" -e "
    set sftp:connect-program 'ssh -a -x -i ${TMP_KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$HOME/.emaus-deploy/known_hosts -p ${SSH_PORT:-22}';
    set net:timeout 25;
    mirror -R --verbose --ignore-time --transfer-all --no-perms --exclude-glob data/ --exclude-glob .git* --exclude-glob .DS_Store --exclude-glob .claude* --exclude-glob *.psd --exclude-glob *.pdf --exclude-glob *-preview.html --exclude-glob *plateV* ./web/ public_html/;
    bye
  "
  echo "==> Deploy via SSH concluído."

elif [ -n "${FTP_SERVER:-}" ]; then
  echo "==> SSH_HOST/chave ausentes — usando fallback FTPS (lftp) para $FTP_SERVER..."
  # Mesmo motivo do mirror acima: canal de CÓDIGO não carrega DADO. (140)
  lftp -u "${FTP_USERNAME},${FTP_PASSWORD}" "ftp://${FTP_SERVER}:21" -e "
    set ftp:ssl-force true;
    set ftp:ssl-protect-data true;
    set net:timeout 20;
    mirror -R --verbose --no-perms --ignore-time --transfer-all --exclude-glob data/ --exclude-glob .git* --exclude-glob .DS_Store --exclude-glob .claude* --exclude-glob *.psd --exclude-glob *.pdf --exclude-glob *-preview.html --exclude-glob *plateV* ./web/ ${FTP_DIR:-/};
    bye
  "
  echo "==> Deploy via FTPS concluído."

else
  echo "Erro: nem SSH_HOST+chave nem FTP_SERVER configurados em $SECRETS_FILE." >&2
  exit 1
fi
