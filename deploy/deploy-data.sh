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
# Guarda de IA autoral (Plano 170): dashboard.json/loja.json/ads.json são gitignored
# (só existem no disco de quem coletou) e carregam texto de IA escrito à mão (campo
# `ai`, sem backup em lugar nenhum). Um checkout limpo — CI, ou uma máquina nova — não
# tem como saber que está prestes a apagar esse texto: o arquivo simplesmente não
# existe aí. Quem sabe é o SERVIDOR, que tem o último texto publicado. Por isso, antes
# de publicar, este script baixa os três JSON com `ai` do servidor e recusa a
# publicação se ela fosse trocar texto real (claude:*/gemini:*) por nada ou por
# fallback. Falha FECHADA: se o download falhar por qualquer motivo, também não
# publica — não dá pra provar que é seguro.
#
# Credenciais em ~/.emaus-deploy/secrets.env (fora do git): SSH_HOST/SSH_USER/SSH_PORT/
# SSH_PASSPHRASE. Uso: ./deploy/deploy-data.sh [--checar-ia] [--force]
#   --checar-ia  roda só a guarda de IA (sem publicar) e sai: 0 = seguro publicar,
#                1 = publicar apagaria texto autoral.
#   --force      publica mesmo que a guarda recusasse, imprimindo o que seria
#                sobrescrito. NÃO ignora falha de download (essa continua abortando).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_FILE="$HOME/.emaus-deploy/secrets.env"
KEY_FILE="$HOME/.emaus-deploy/id_deploy"

FORCE=0
CHECAR_IA=0
for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    --checar-ia) CHECAR_IA=1 ;;
    *) echo "Uso: $0 [--checar-ia] [--force]" >&2; exit 1 ;;
  esac
done

[ -d "$REPO_ROOT/web/data" ] || { echo "Erro: $REPO_ROOT/web/data não existe — rode o collector primeiro." >&2; exit 1; }
[ -f "$SECRETS_FILE" ]       || { echo "Erro: $SECRETS_FILE não existe (SSH_HOST/SSH_USER/SSH_PORT/SSH_PASSPHRASE)." >&2; exit 1; }
[ -f "$KEY_FILE" ]           || { echo "Erro: $KEY_FILE não existe." >&2; exit 1; }
# shellcheck disable=SC1090
source "$SECRETS_FILE"
: "${SSH_HOST:?defina SSH_HOST em $SECRETS_FILE}"

cd "$REPO_ROOT"

TMP_KEY="$(mktemp)"
# web/data/loja.json carrega PII (nome, e-mail, CEP por pedido) — o tmpdir de checagem
# só recebe os 3 JSON de IA, nunca loja.json, e o trap apaga tudo ao sair.
TMP_CHECK_DIR="$(mktemp -d)"
cleanup() { rm -f "$TMP_KEY"; rm -rf "$TMP_CHECK_DIR"; }
trap cleanup EXIT

cp "$KEY_FILE" "$TMP_KEY"; chmod 600 "$TMP_KEY"
# Copia sem passphrase (efêmera) — a chave original em ~/.emaus-deploy/id_deploy não é tocada.
ssh-keygen -p -P "${SSH_PASSPHRASE:-}" -N "" -f "$TMP_KEY" >/dev/null

# Mesma verificação de identidade do servidor do deploy de código: se a HostGator trocar
# a chave do host, o script FALHA em vez de conectar em silêncio. (139)
CONN="set sftp:connect-program 'ssh -a -x -i ${TMP_KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$HOME/.emaus-deploy/known_hosts -p ${SSH_PORT:-22}'; set net:timeout 25;"

AI_FILES=(dashboard.json loja.json ads.json)

# Verifica a guarda de IA. Argumento 1 = "1" quando --force está ativo (converte um
# ABORT em aviso + segue; não afeta a falha por download quebrado, que é sempre fatal).
# Devolve 0 (seguro publicar / --force cobriu) ou 1 (recusado).
verificar_ia() {
  local force_ativo="$1"
  local arquivo destino saida rc

  for arquivo in "${AI_FILES[@]}"; do
    destino="${TMP_CHECK_DIR}/${arquivo}"
    saida="$(lftp -u "${SSH_USER}," "sftp://${SSH_HOST}" -e "
      ${CONN}
      get public_html/data/${arquivo} -o ${destino};
      bye
    " 2>&1)"
    rc=$?
    if [ "$rc" -ne 0 ]; then
      if printf '%s' "$saida" | grep -q 'No such file'; then
        continue   # ausente no servidor: primeira publicação, sem risco
      fi
      echo "ERRO: falha ao baixar ${arquivo} do servidor para checar a IA (motivo abaixo)." >&2
      printf '%s\n' "$saida" >&2
      echo "Falhando fechado: sem confirmar o estado do servidor, este script não publica." >&2
      echo "Repita depois que a conexão estiver ok — --force NÃO contorna esta falha." >&2
      return 1
    fi
  done

  python3 - "$TMP_CHECK_DIR" "$REPO_ROOT" "$force_ativo" "${AI_FILES[@]}" <<'PYEOF'
import json
import sys
from pathlib import Path

tmp_dir, repo_root, force_ativo, *arquivos = sys.argv[1:]
tmp_dir = Path(tmp_dir)
repo_root = Path(repo_root)
force_ativo = force_ativo == "1"


def fonte(ai):
    return str((ai or {}).get("_source") or "")


def carregar(path):
    try:
        return json.loads(path.read_text(encoding="utf-8")).get("ai")
    except (json.JSONDecodeError, OSError) as exc:
        print(f"ERRO: não consegui ler {path.name}: {exc}", file=sys.stderr)
        sys.exit(1)


trocas = []
for nome in arquivos:
    remoto_path = tmp_dir / nome
    if not remoto_path.exists():
        continue  # ausente no servidor: primeira publicação, sem risco

    fonte_remota = fonte(carregar(remoto_path))
    if not fonte_remota.startswith(("claude", "gemini")):
        continue  # servidor não tinha texto autoral: nada a proteger

    local_path = repo_root / "web" / "data" / nome
    fonte_local = fonte(carregar(local_path)) if local_path.exists() else ""

    if not fonte_local or fonte_local == "fallback":
        trocas.append((nome, fonte_remota, fonte_local or "(ausente)"))

if not trocas:
    print("Guarda de IA: publicar não apagaria texto autoral. Seguro.")
    sys.exit(0)

if force_ativo:
    print("AVISO (--force): publicando por cima de IA autoral no servidor:")
    for nome, remota, local in trocas:
        print(f"  {nome}: servidor tinha _source={remota!r}, sua cópia local tem _source={local!r} — SOBRESCRITO")
    sys.exit(0)

print("RECUSADO: publicar apagaria IA autoral já no ar.", file=sys.stderr)
for nome, remota, local in trocas:
    print(f"  {nome}: servidor tem _source={remota!r}, sua cópia local tem _source={local!r}", file=sys.stderr)
print("O que fazer: rode a skill painel-atualiza (ou collect.py --apply-ai) para", file=sys.stderr)
print("regerar o texto antes de publicar, ou repita com --force para sobrescrever mesmo assim.", file=sys.stderr)
sys.exit(1)
PYEOF
}

if [ "$CHECAR_IA" -eq 1 ]; then
  verificar_ia 0
  exit $?
fi

if [ "$FORCE" -eq 1 ]; then
  verificar_ia 1 || exit 1
else
  verificar_ia 0 || exit 1
fi

echo "==> Publicando web/data/ -> ${SSH_HOST}:public_html/data/ ..."
lftp -u "${SSH_USER}," "sftp://${SSH_HOST}" -e "
  ${CONN}
  mirror -R --verbose --ignore-time --transfer-all --no-perms ./web/data/ public_html/data/;
  bye
"
echo "==> Deploy dos dados concluído."
