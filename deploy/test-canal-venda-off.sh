#!/usr/bin/env bash
# Plano 272 (operador, 08/09/2026, com prints): dentro de "Vendas OFF", separar venda de
# BALCÃO de venda por LINK DE PAGAMENTO.
#
# O Bling NÃO tem campo de canal. Quem separa é a forma de pagamento: as dez
# "C6 Link de Pagamento …" contra todas as outras. Conferido contra as 44 formas reais da
# conta em 08/09/2026 (bling_cache.formas de produção).
#
# O que este teste prova, contra o BANCO (não contra string em arquivo):
#  1. o predicado SQL separa link de balcão;
#  2. pedido SEM forma registrada cai em "loja física" e NÃO some — a armadilha aqui é
#     `NULL NOT LIKE '%x%'` ser NULL, não TRUE (mesma do clientes_nao_internos_sql);
#  3. os dois lados (front e backend) usam o MESMO critério.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT

total=0; falhas=0
check() { total=$((total+1)); if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi; }

# ---- 1) o predicado, contra SQLite de verdade ----
# Extrai o LIKE do próprio api/clientes.php para o teste não inventar um predicado
# paralelo: se alguém trocar o texto lá, este teste passa a medir o texto novo.
LIKE="$(sed -n "s/.*COALESCE(\$alias.forma_pagamento,'') {\$neg}LIKE '\(%[^']*%\)'.*/\1/p" "$WEB/api/clientes.php" | head -1)"
check "padrão LIKE lido do api/clientes.php" "$([ -n "$LIKE" ] && echo sim || echo nao)" "sim"

sqlite3 "$W/t.sqlite" "
  CREATE TABLE pedidos (numero TEXT PRIMARY KEY, forma_pagamento TEXT);
  INSERT INTO pedidos VALUES
    ('B1','C6 Link de Pagamento Visa/ Master 1x'),
    ('B2','C6 Link de Pagamento  Outras Bandeiras 2x'),
    ('B3','Dinheiro Loja Física'),
    ('B4','C6 PIX'),
    ('B5','Azulzinha Visa/Master Parc 3x'),
    ('B6', NULL);"

q() { sqlite3 "$W/t.sqlite" "SELECT group_concat(numero) FROM pedidos WHERE COALESCE(forma_pagamento,'') $1 LIKE '$LIKE';"; }
check "link  = só as formas de link"            "$(q '')"     "B1,B2"
check "balcão = o resto, e inclui o SEM forma"  "$(q 'NOT')"  "B3,B4,B5,B6"

# Sem o COALESCE, a linha sem forma sumiria dos DOIS lados — é este o bug que ele evita.
semco() { sqlite3 "$W/t.sqlite" "SELECT COALESCE(group_concat(numero),'(vazio)') FROM pedidos WHERE forma_pagamento NOT LIKE '$LIKE';"; }
check "prova do COALESCE: sem ele, B6 (forma NULL) desaparece do balcão" \
  "$(semco | grep -c B6 || true)" "0"

# ---- 2) front e backend concordam ----
node -e "
const C=require('$WEB/cadastro-venda.js');
const casos=[['C6 Link de Pagamento Visa/ Master 1x','link'],['C6 Link de Pagamento  Outras Bandeiras 2x','link'],
              ['Dinheiro Loja Física','fisica'],['C6 PIX','fisica'],['Azulzinha Visa/Master Parc 3x','fisica'],['','fisica']];
let mau=0; for (const [d,e] of casos) if (C.canalDaForma(d)!==e) { console.error('divergiu:',d); mau++; }
process.exit(mau?1:0);
" && r=ok || r=falhou
check "CadVenda.canalDaForma classifica igual ao SQL" "$r" "ok"

check "PHP tem o mesmo critério (bling_canal_da_forma)" \
  "$(php -r "require '$WEB/inc/bling_client.php'; echo bling_canal_da_forma('C6 Link de Pagamento Visa/ Master 1x').','.bling_canal_da_forma('Dinheiro Loja Física').','.var_export(bling_canal_da_forma(null),true);" 2>/dev/null)" \
  "link,fisica,NULL"

# ---- 3) a forma é de fato persistida no espelho do Bling ----
check "upsert do Bling grava forma_pagamento" \
  "$(grep -cF 'forma_pagamento=COALESCE(excluded.forma_pagamento, forma_pagamento)' "$WEB/inc/clientes_db.php")" "2"
check "a forma vem das parcelas do payload completo" \
  "$(grep -cF "parcelas'][0]['formaPagamento']['id']" "$WEB/inc/clientes_db.php")" "1"

# ---- 4) o filtro chega ao backend ----
check "front manda off_tipo (lista + contatos)" \
  "$(grep -cF "qs.set('off_tipo'" "$WEB/app-gestao.js")" "3"
check "backend só aceita fisica|link" \
  "$(grep -cF "in_array(\$_GET['off_tipo'] ?? '', ['fisica', 'link'], true)" "$WEB/api/clientes.php")" "1"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
