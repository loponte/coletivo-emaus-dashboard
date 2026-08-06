#!/usr/bin/env bash
# Guarda do plano 192: o commit de data/history/ tem de rodar SEMPRE e ANTES de publicar.
#
# Não testa o Actions (não dá, localmente). Testa a ORDEM e a CONDIÇÃO declaradas no YAML,
# que é exatamente o que regrediu: o step existia, estava correto por dentro, e mesmo assim
# 21 dias se perderam — porque estava no lugar errado da lista, sem `if:`.
#
# NOTA sobre `set -e`: de propósito NÃO usamos `pipefail` com grep aqui. `grep -n ... | cut`
# que não casa nada faria a ATRIBUIÇÃO abortar o script inteiro antes de qualquer check
# rodar — o script sairia 1 sem dizer o que houve. Queremos o contrário: cada busca que
# falha vira um check FALHA nomeado. Por isso cada grep leva `|| true` e `head -1`, e os
# números são validados antes de qualquer comparação aritmética.
set -uo pipefail
Y=".github/workflows/coleta-diaria.yml"
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }

# head -1: se o texto aparecer também num comentário, queremos a PRIMEIRA ocorrência,
# não duas linhas (que quebrariam a comparação aritmética com "integer expression expected").
linha_de() { grep -n "$1" "$Y" 2>/dev/null | head -1 | cut -d: -f1 || true; }
# devolve "sim" só quando os dois são números E a<b; qualquer coisa fora disso devolve
# o motivo, que aparece no `got=` da falha e diz onde procurar.
antes_de() {
  case "$1$2" in (*[!0-9]*|'') echo "step nao encontrado"; return;; esac
  [ "$1" -lt "$2" ] && echo "sim" || echo "nao"
}

lin_commit="$(linha_de 'name: Commitar data/history/')"
lin_publicar="$(linha_de 'name: Publicar dados')"
lin_ia="$(linha_de 'name: Conferir que a IA sobreviveu')"

check "o step de commit existe"          "${lin_commit:+sim}"                    "sim"
check "commit vem ANTES de publicar"     "$(antes_de "$lin_commit" "$lin_publicar")" "sim"
check "commit vem ANTES da guarda de IA" "$(antes_de "$lin_commit" "$lin_ia")"       "sim"
# Janela de 4 linhas depois do `- name:`: no GitHub Actions o `if:` é irmão de `name:` e
# costuma vir logo abaixo, mas pode haver `id:`/`env:` entre os dois. 4 cobre isso sem
# alcançar o step seguinte.
if [ -n "$lin_commit" ]; then
  janela="$(sed -n "${lin_commit},$((lin_commit+4))p" "$Y")"
  tem_always="$(printf '%s' "$janela" | grep -c 'if: always()' || true)"
else
  tem_always="step nao encontrado"
fi
check "o commit tem if: always()"        "$tem_always"                           "1"

if [ "$falhas" = 0 ]; then echo "test-workflow-history: TODOS OS CHECKS PASSARAM"; else echo "test-workflow-history: $falhas CHECK(S) FALHARAM"; exit 1; fi
