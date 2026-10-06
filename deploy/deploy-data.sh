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
#
# Códigos de saída: 0 = publicado (ou, com --checar-ia, seguro publicar);
# 1 = recusado pela guarda ou erro de uso; 75 = não conectou no servidor (falha
# PASSAGEIRA — quem chama pode repetir; ver deploy/deploy-data-tentativas.sh).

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
# Preserva SSH_HOST/SSH_PORT se já vierem definidos no ambiente (usado pelos testes do
# Plano 170 para apontar a guarda para um host inalcançável, ex.: `SSH_HOST=127.0.0.1
# SSH_PORT=1 ./deploy-data.sh --checar-ia`). Sem isto, o `source` abaixo sempre
# reescrevia com o valor de $SECRETS_FILE e não dava pra testar a guarda contra um
# servidor que não responde. Uso normal (sem override) não muda: source vale integral.
_SSH_HOST_ENV="${SSH_HOST-}"
_SSH_PORT_ENV="${SSH_PORT-}"
# shellcheck disable=SC1090
source "$SECRETS_FILE"
[ -n "$_SSH_HOST_ENV" ] && SSH_HOST="$_SSH_HOST_ENV"
[ -n "$_SSH_PORT_ENV" ] && SSH_PORT="$_SSH_PORT_ENV"
: "${SSH_HOST:?defina SSH_HOST em $SECRETS_FILE}"

cd "$REPO_ROOT"

TMP_KEY="$(mktemp)"
# Os 3 JSON com `ai` (dashboard/loja/ads) são baixados aqui para inspeção — loja.json
# INCLUSIVE, que além de `ai._source` carrega PII de cliente (nome, e-mail, CEP por
# pedido). Isso é esperado: sem baixar loja.json não dá pra proteger a IA dele também.
# A garantia de privacidade não é "não baixar" — é: tmpdir criado por `mktemp -d`
# (imprevisível, só o dono lê), nunca copiado para dentro do repositório, e apagado
# pelo `trap` assim que o processo termina, sucesso ou falha. Se este script um dia
# rodar em CI: loja.json NUNCA pode virar artifact de job nem ser cacheado.
TMP_CHECK_DIR="$(mktemp -d)"
cleanup() { rm -f "$TMP_KEY"; rm -rf "$TMP_CHECK_DIR"; }
trap cleanup EXIT

cp "$KEY_FILE" "$TMP_KEY"; chmod 600 "$TMP_KEY"
# Copia sem passphrase (efêmera) — a chave original em ~/.emaus-deploy/id_deploy não é tocada.
ssh-keygen -p -P "${SSH_PASSPHRASE:-}" -N "" -f "$TMP_KEY" >/dev/null

# Mesma verificação de identidade do servidor do deploy de código: se a HostGator trocar
# a chave do host, o script FALHA em vez de conectar em silêncio. (139)
CONN="set sftp:connect-program 'ssh -a -x -i ${TMP_KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$HOME/.emaus-deploy/known_hosts -p ${SSH_PORT:-22}'; set net:timeout 25;"
# Mesma identidade/chave/CONN acima, só que com net:max-retries baixo — usado SÓ pelas
# checagens da guarda (Plano 170), nunca pelo mirror de publicação no fim do arquivo.
# O default do lftp é 1000 tentativas com backoff crescente (15s -> 300s): um host
# inalcançável não falharia rápido, ficaria tentando por HORAS, o que na prática é tão
# ruim quanto travar pra sempre. A guarda tem que falhar FECHADA em segundos, não em
# horas. O mirror de publicação de verdade mantém o retry generoso do lftp — uma
# transferência grande merece tolerar uma soluço de rede, a checagem não.
CONN_CHECK="${CONN} set net:max-retries 2;"
# Falha de conexão (servidor recusou/derrubou) sai com 75 (EX_TEMPFAIL), distinta do
# 1 da guarda: repetir uma RECUSA não adianta, repetir uma conexão recusada sim.
EXIT_CONEXAO=75

AI_FILES=(dashboard.json loja.json ads.json)

# Verifica a guarda de IA. Argumento 1 = "1" quando --force está ativo (converte um
# ABORT em aviso + segue; não afeta a falha por download quebrado, que é sempre fatal).
# Devolve 0 (seguro publicar / --force cobriu) ou 1 (recusado).
#
# NÃO confia no exit code do lftp sozinho para decidir "deu certo": um host
# inalcançável já devolveu rc=0 sem nunca ter conectado (achado ao testar este plano).
# Por isso toda decisão aqui vem de uma PROVA POSITIVA sobre o que de fato chegou:
#   1) uma listagem (`cls`) do diretório remoto, exigindo sucesso E saída não vazia —
#      é a pergunta "consigo enxergar o servidor?", respondida uma vez só;
#   2) "arquivo ausente no servidor" só conta quando o nome dele NÃO aparece nessa
#      listagem — fato positivo, não silêncio interpretado como ausência;
#   3) depois de cada `get`, o arquivo baixado tem que existir e não estar vazio
#      (`-s`) — se a listagem disse que existe lá mas nada chegou aqui, é falha.
# Cada passo abaixo captura o comando dentro de um `if`/`else` explícito (não um
# `rc=$?` solto): sob `set -e`, uma atribuição com substituição de comando que falhar
# fora de um contexto testado mata o script ali mesmo, ANTES da checagem — e isso
# aconteceria de um jeito diferente dependendo de quem chamou verificar_ia (dentro de
# `|| exit 1` o -e é ignorado; numa chamada solta, não). Não dá pra confiar em nenhum
# dos dois; por isso cada comando arriscado já nasce dentro do seu próprio `if`.
verificar_ia() {
  local force_ativo="$1"
  local listagem arquivo destino saida="" gets=""

  # UMA conexão só para listar e baixar os três arquivos. Antes eram quatro sessões
  # SSH abertas em poucos segundos (cls + um get por arquivo) e, em 05/10/2026, a
  # HostGator recusou o runner do GitHub justamente no meio dessa rajada ("Connection
  # closed" no 2º login, "Connection refused" no 4º). Um `get` de arquivo ausente
  # falha sem derrubar a sessão (cmd:fail-exit é false por padrão no lftp), e a
  # listagem continua sendo a prova positiva do que existe lá.
  for arquivo in "${AI_FILES[@]}"; do
    gets+="get public_html/data/${arquivo} -o ${TMP_CHECK_DIR}/${arquivo}; "
  done
  if saida="$(lftp -u "${SSH_USER}," "sftp://${SSH_HOST}" -e "
      ${CONN_CHECK}
      cls public_html/data/;
      ${gets}
      bye
    " 2>&1)"; then
    :
  fi
  listagem="$(printf '%s\n' "$saida" | grep -E '^public_html/data/' || true)"
  if [ -z "$listagem" ]; then
    echo "ERRO: não consegui listar public_html/data/ no servidor para checar a IA." >&2
    printf '%s\n' "$saida" >&2
    echo "Falhando fechado: sem confirmar o estado do servidor, este script não publica." >&2
    echo "Repita depois que a conexão estiver ok — --force NÃO contorna esta falha." >&2
    return "$EXIT_CONEXAO"
  fi

  for arquivo in "${AI_FILES[@]}"; do
    destino="${TMP_CHECK_DIR}/${arquivo}"
    if ! printf '%s\n' "$listagem" | grep -qxF "public_html/data/${arquivo}"; then
      rm -f "$destino"
      continue   # ausente no servidor (confirmado pela listagem): primeira publicação, sem risco
    fi
    if [ ! -s "$destino" ]; then
      echo "ERRO: a listagem mostrou ${arquivo} no servidor, mas o download não trouxe nada." >&2
      printf '%s\n' "$saida" >&2
      echo "Falhando fechado: sem confirmar o conteúdo, este script não publica." >&2
      echo "Repita depois que a conexão estiver ok — --force NÃO contorna esta falha." >&2
      return "$EXIT_CONEXAO"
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
  rc=0; verificar_ia 0 || rc=$?
  exit "$rc"
fi

rc=0
if [ "$FORCE" -eq 1 ]; then
  verificar_ia 1 || rc=$?
else
  verificar_ia 0 || rc=$?
fi
[ "$rc" -eq 0 ] || exit "$rc"

echo "==> Publicando web/data/ -> ${SSH_HOST}:public_html/data/ ..."
# Retry do mirror com teto (~13 min de espera no total): o default do lftp (1000
# tentativas) segurava o job até o timeout do runner quando o host recusava.
if ! lftp -u "${SSH_USER}," "sftp://${SSH_HOST}" -e "
  ${CONN}
  set net:max-retries 6; set net:reconnect-interval-base 20;
  set net:reconnect-interval-multiplier 2; set net:reconnect-interval-max 240;
  mirror -R --verbose --ignore-time --transfer-all --no-perms ./web/data/ public_html/data/;
  bye
"; then
  echo "ERRO: o envio para public_html/data/ não terminou (conexão com o servidor)." >&2
  exit "$EXIT_CONEXAO"
fi
echo "==> Deploy dos dados concluído."
