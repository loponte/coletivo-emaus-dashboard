#!/usr/bin/env bash
# Plano 272 (operador, 08/09/2026, com prints): duas regras da Ficha técnica no Painel.
#
# 1) EMPILHAMENTO — os modais que abrem DE DENTRO de #modal-proc (etapa, ajuste, peek)
#    têm de ficar ACIMA dele. Com z igual, quem vem depois no DOM pinta por cima: em
#    painel.php modal_proc() é o último, então o diálogo filho sumia atrás de um segundo
#    backdrop e a tela "ficava toda preta". Aqui a asserção é NUMÉRICA (z do filho > z do
#    proc), não a presença de uma string — trocar z-[60] por z-[55] continua passando,
#    trocar por z-50 (o bug) falha.
#
# 2) CLIQUE CONTA TUDO — clicar no nó da etapa conclui e lança a meta inteira, sem caixa.
#    A quantidade só muda pelo lápis (openEtapaModal). Prova: onNodeClick não abre modal
#    nenhum, e o campo de quantidade vive no modal do lápis.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
MOD="$WEB/inc/processos_modais.php"
JS="$WEB/app-ficha.js"

total=0; falhas=0
check() { total=$((total+1)); if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi; }

# z-index declarado de um modal, como número. z-50 -> 50, z-[60] -> 60.
zdo() {
  sed -n "s/.*id=\"$1\" class=\"fixed inset-0 z-\[\{0,1\}\([0-9]\{1,\}\).*/\1/p" "$MOD" | head -1
}

Z_PROC="$(zdo modal-proc)"
check "modal-proc tem z lido do arquivo" "$([ -n "$Z_PROC" ] && echo sim || echo nao)" "sim"
for m in modal-etapa modal-ajuste modal-peek; do
  z="$(zdo "$m")"
  check "$m ($z) fica ACIMA de modal-proc ($Z_PROC)" \
    "$([ -n "$z" ] && [ "$z" -gt "$Z_PROC" ] && echo sim || echo nao)" "sim"
done

# A caixa de conclusão morreu: a quantidade passou para o modal do lápis (modal-etapa).
check "modal_concluir() não existe mais em lugar nenhum" \
  "$(grep -rl 'modal_concluir\|modal-concluir' "$WEB" 2>/dev/null | wc -l | tr -d ' ')" "0"
check "campo de quantidade vive no modal do lápis" \
  "$(grep -cF 'id="modal-etapa-qtd"' "$MOD")" "1"

# onNodeClick não pode abrir caixa nenhuma — ele conclui direto com a meta.
corpo="$(awk '/^function onNodeClick/,/^}/' "$JS")"
check "onNodeClick chama concluirEtapa" \
  "$(printf '%s' "$corpo" | grep -cF 'concluirEtapa(id, etapa, Number(f.meta')" "1"
check "onNodeClick não abre modal" \
  "$(printf '%s' "$corpo" | grep -ciE 'classList\.remove\(.hidden.\)|open[A-Za-z]*Modal')" "0"

# Só admin/gestor grava quantidade (api/ficha.php responde 403 aos demais): sem esta
# guarda, o caminho feliz de uma costureira mostraria "quantidade NÃO foi gravada".
check "gravação do delta é gated por PODE_AJUSTAR" \
  "$(grep -cF 'if (delta !== 0 && PODE_AJUSTAR)' "$JS")" "1"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
