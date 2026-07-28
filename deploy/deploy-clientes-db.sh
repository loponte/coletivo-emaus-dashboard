#!/usr/bin/env bash
# Deploy TARGETADO de collector/data/clientes.sqlite pro servidor (Plano 061).
# MESCLA no banco do servidor (add-missing) em vez de sobrescrever: preserva os
# pedidos que o webhook (Plano 063, api/webhook_loja_pedido.php) gravou em tempo
# real. Fluxo: baixa o remoto -> INSERT OR IGNORE do local (só o que falta) ->
# valida -> sobe o resultado. Ver deploy/merge-clientes.sql.
#
# A tabela `produtos` (Plano 152, escrita pelo webhook de PRODUTO) atravessa isto em
# segurança e de graça: o merge parte da CÓPIA DO SERVIDOR e o merge-clientes.sql só toca
# clientes/pedidos/pedido_itens, então `produtos` vem no download e volta no upload intacta.
# Não a acrescente ao merge — o servidor é a ORIGEM dela, o local não tem nada a contribuir.
# ⚠️ A única exceção é o galho "primeiro seed" abaixo (`cp "$LOCAL_DB"`), que sobe o local
# direto e subiria uma `produtos` VAZIA. Só dispara quando não há banco remoto nenhum.
#
# ponytail: resta uma corrida pequena — o webhook pode gravar entre o download e o
# upload (~1-2 min) e o upload sobrescreve. É MUITO menor que o clobber total de
# antes (dias) e auto-cura: o webhook re-dispara na próxima mudança de status e a
# coleta diária reprocessa 95d. Rode em horário de baixo movimento. Merge sem corrida
# exigiria sqlite3 no servidor via SSH (indisponível/gated no HostGator).
#
# Requer em ~/.emaus-deploy/secrets.env (fora do git): SSH_HOST/SSH_USER/SSH_PORT/
# SSH_PASSPHRASE + CLIENTES_DB_REMOTE_PATH=/home3/SEU_USUARIO/painel-data/clientes.sqlite
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_FILE="$HOME/.emaus-deploy/secrets.env"
KEY_FILE="$HOME/.emaus-deploy/id_deploy"
LOCAL_DB="$REPO_ROOT/collector/data/clientes.sqlite"
MERGE_SQL="$REPO_ROOT/deploy/merge-clientes.sql"

[ -f "$LOCAL_DB" ]     || { echo "Erro: $LOCAL_DB não existe — rode o seed/coleta primeiro (Plano 060)." >&2; exit 1; }
[ -f "$SECRETS_FILE" ] || { echo "Erro: $SECRETS_FILE não existe." >&2; exit 1; }
[ -f "$MERGE_SQL" ]    || { echo "Erro: $MERGE_SQL não existe." >&2; exit 1; }
command -v sqlite3 >/dev/null || { echo "Erro: sqlite3 é necessário para o merge." >&2; exit 1; }
# shellcheck disable=SC1090
source "$SECRETS_FILE"
: "${CLIENTES_DB_REMOTE_PATH:?defina CLIENTES_DB_REMOTE_PATH em $SECRETS_FILE (ex.: /home3/SEU_USUARIO/painel-data/clientes.sqlite)}"

TMP_KEY="$(mktemp)"; WORK="$(mktemp -d)"
trap 'rm -f "$TMP_KEY"; rm -rf "$WORK"' EXIT
cp "$KEY_FILE" "$TMP_KEY"; chmod 600 "$TMP_KEY"
ssh-keygen -p -P "${SSH_PASSPHRASE:-}" -N "" -f "$TMP_KEY" >/dev/null

# Verificar a identidade do servidor: sem isto um MITM recebe (ou substitui) o banco
# com PII de cliente sem aviso nenhum. Se a HostGator trocar a chave do host, o
# script passa a FALHAR em vez de conectar em silêncio — é o comportamento desejado;
# nesse caso rode o ssh-keyscan de novo, conscientemente. (139)
CONN="set sftp:connect-program 'ssh -a -x -i ${TMP_KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$HOME/.emaus-deploy/known_hosts -p ${SSH_PORT:-22}'; set net:timeout 60;"
lftp_do() { lftp -u "${SSH_USER}," "sftp://${SSH_HOST}" -e "${CONN} $1 bye"; }

UPLOAD="$WORK/upload.sqlite"
REMOTE_DIR="$(dirname "$CLIENTES_DB_REMOTE_PATH")"

# Confirma que a CONEXÃO funciona listando o diretório remoto (que sempre existe).
# Sem isso, uma falha transitória de SFTP faria o script achar que "não há remoto"
# e sobrescrever o banco de produção com o local não-mesclado (o clobber que queremos evitar).
lftp_do "cls -d ${REMOTE_DIR};" >/dev/null 2>&1 \
  || { echo "Erro: não consegui listar ${REMOTE_DIR} no servidor (conexão/credencial?) — abortando." >&2; exit 1; }

if [ -n "$(lftp_do "cls -1 ${CLIENTES_DB_REMOTE_PATH};" 2>/dev/null)" ]; then
  echo "==> Baixando o clientes.sqlite atual do servidor (para mesclar)..."
  lftp_do "get ${CLIENTES_DB_REMOTE_PATH} -o ${UPLOAD};" \
    || { echo "Erro: falha ao baixar o DB remoto — abortando p/ não sobrescrever." >&2; exit 1; }
  BEFORE="$(sqlite3 "$UPLOAD" 'SELECT COUNT(*) FROM pedidos;')"
  echo "==> Mesclando o local (add-missing, preserva o que o webhook gravou)..."
  { echo "ATTACH '${LOCAL_DB}' AS loc;"; cat "$MERGE_SQL"; } | sqlite3 "$UPLOAD"
  AFTER="$(sqlite3 "$UPLOAD" 'SELECT COUNT(*) FROM pedidos;')"
  echo "    pedidos: servidor ${BEFORE} -> mesclado ${AFTER} (+$((AFTER-BEFORE)) do local)."
else
  echo "==> Sem DB remoto (primeiro seed) — subindo o local direto."
  cp "$LOCAL_DB" "$UPLOAD"
fi

# Valida a integridade do banco antes de publicá-lo.
[ "$(sqlite3 "$UPLOAD" 'PRAGMA integrity_check;' | head -1)" = "ok" ] \
  || { echo "Erro: integridade do banco a subir falhou — abortando." >&2; exit 1; }

echo "==> Enviando -> ${SSH_HOST}:${CLIENTES_DB_REMOTE_PATH} ..."
lftp_do "put ${UPLOAD} -o ${CLIENTES_DB_REMOTE_PATH};"
echo "==> Deploy (merge) do clientes.sqlite concluído."
