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

# 1b) nada de CREDENCIAL no índice (plano 196).
#
# A guarda nasceu (139) olhando só PII de cliente. Mas o mesmo gesto que ela existe
# para pegar — o `git add -f`, que este repo usa de rotina para versionar plans/ —
# aplicado a um .json de credencial em vez de um .csv de cliente passava em silêncio.
# Existem no diretório de trabalho uma chave de service account do Google Cloud e um
# token OAuth, protegidos apenas pelo glob largo `collector/*.json` do .gitignore. E a
# prova de que o glob é contornável está versionada: collector/roteiros_claude.json
# casa com ele e está no índice.
#
# Uma chave de service account commitada é comprometimento PERMANENTE do projeto no
# GCP — remover do índice não desfaz. Por isso a falha aqui manda ROTACIONAR, não só
# apagar.
CRED_PERMITIDOS='collector/roteiros_claude.json'
# TEMPLATES nunca são credencial: `.example`/`.sample`/`.template`/`.dist` é a convenção
# universal de "arquivo de exemplo, sem valor real", e este repo a usa de verdade —
# `collector/.env.example` (23 chaves, todas com placeholder tipo "cole aqui...") e
# `web/config.sample.php` são versionados DE PROPÓSITO. Excluí-los aqui é precisão do
# padrão, não afrouxamento: eles não contêm segredo nenhum. (Medido em 2026-08-06,
# depois de a primeira versão deste padrão acusar `.env.example` como credencial.)
TEMPLATES='\.(example|sample|template|dist)$'
for padrao in '(^|/)\.env($|\.)' '\.pem$' '\.p12$' '\.pfx$' \
              '(^|/)id_(rsa|dsa|ecdsa|ed25519)$' '(^|/)\.htpasswd$' \
              '.*service.?account.*\.json$' '.*-[0-9a-f]{12}\.json$' \
              '.*token.*\.json$' '(^|/)creds\.json$'; do
  achados="$(git ls-files | grep -E "$padrao" | grep -vE "$TEMPLATES" | grep -vxF "$CRED_PERMITIDOS" || true)"
  if [ -n "$achados" ]; then
    echo "FALHA: CREDENCIAL versionada — remova do índice E ROTACIONE no provedor:"
    echo "$achados" | sed 's/^/    /'
    falhou=1
  fi
done

# 1c) nem chave privada escondida dentro de arquivo de nome inocente (plano 196).
# Nome é contornável — renomear a chave para `config.json` passaria pela seção 1b.
# O cabeçalho PEM, não: ele está dentro do arquivo, qualquer que seja o nome.
# `git grep` só olha o que está VERSIONADO, que é exatamente o escopo desta guarda.
if git grep -lE '^-----BEGIN [A-Z ]*PRIVATE KEY-----' -- . >/dev/null 2>&1; then
  echo "FALHA: chave privada (cabeçalho PEM) dentro de arquivo versionado:"
  git grep -lE '^-----BEGIN [A-Z ]*PRIVATE KEY-----' -- . | sed 's/^/    /'
  echo "    -> remova do índice E ROTACIONE a chave no provedor."
  falhou=1
fi

# 2) as convenções de backup também precisam estar cobertas
for f in clientes.sqlite.bak clientes.sqlite.gz clientes.db dump.sql \
         web/data/loja.json collector/data/loja_cache.json \
         web/.htpasswd collector/.env .env; do
  git check-ignore -q "$f" || { echo "FALHA: $f NÃO está no .gitignore"; falhou=1; }
done

# 3) e o que DEVE continuar versionado não pode ter sido varrido junto.
# Até 28/07 as sentinelas eram web/data/{dashboard,ads,ga4}.json. Saíram do índice de
# propósito: são retrato regenerável, reescrito inteiro a cada run, e quem serve é a
# HostGator. Quem herda o papel de sentinela é o data/history/*.jsonl — série ACUMULADA,
# que a API do Instagram não devolve retroativo e que o deploy NÃO publica: se uma regra
# larga demais varrer isso, o dado morre com o disco. É o que este bloco existe pra pegar.
for f in data/history/followers.jsonl data/history/account_reach.jsonl \
         data/history/demographics.jsonl data/history/stories.jsonl; do
  git ls-files --error-unmatch "$f" >/dev/null 2>&1 || { echo "FALHA: $f deveria continuar versionado"; falhou=1; }
done

[ "$falhou" -eq 0 ] && echo "ok: nenhuma PII versionada, nenhum artefato público perdido"
exit "$falhou"
