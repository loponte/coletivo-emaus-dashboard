#!/usr/bin/env bash
# Plano 276 (operador, 10/09/2026, com prints da lista de vendas do Bling): dentro de
# "Vendas OFF", separar venda de BALCÃO de venda por LINK DE PAGAMENTO.
#
# O Bling NÃO tem campo de canal, e a forma de pagamento sozinha (plano 272) não bastava:
# quem separa de verdade é o ENVIO. Pedido atendido SEM correio/etiqueta/rastreio = balcão;
# com evidência de transporte = venda fechada por link de pagamento com um vendedor.
# Regra: é LINK quando `pedidos.envio` = 1 OU a forma casa "Link de Pagamento".
#
# O que este teste prova, contra o BANCO (não contra string em arquivo):
#  1. o predicado SQL separa link de balcão nas SEIS combinações de (envio, forma);
#  2. pedido SEM forma e SEM envio conhecido cai em "loja física" e NÃO some — a armadilha
#     aqui é NULL dentro de OR/NOT engolir a linha (mesma do clientes_nao_internos_sql);
#  3. bling_pedido_envio() classifica os 5 shapes REAIS medidos na API do Bling;
#  4. os dois lados (front e backend) usam o MESMO critério de forma de pagamento.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT

total=0; falhas=0
check() { total=$((total+1)); if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi; }

# ---- 1) o predicado, contra SQLite de verdade ----
# Extrai a expressão "é link" do PRÓPRIO api/clientes.php para o teste não inventar um
# predicado paralelo: se alguém trocar a regra lá, este teste passa a medir a regra nova.
# A linha é a do `$eLink = "( … )"` — tira o prefixo até o primeiro `"( ` e o `";` final,
# e troca `$alias` pelo alias do fixture.
# Âncora na ATRIBUIÇÃO (`$eLink = "(`), não no conteúdo: se a regra mudar, a expressão
# continua sendo extraída e são os CHECKS abaixo que falham, com mensagem. Ancorar no
# conteúdo fazia o `set -e` matar o script em silêncio, sem dizer o que quebrou.
EXPR="$(grep -F '$eLink = "(' "$WEB/api/clientes.php" | head -1 \
        | sed -e 's/^[^"]*"//' -e 's/";[[:space:]]*$//' -e 's/\$alias/p/g')"
check "expressão 'é link' lida do api/clientes.php" "$(printf '%s' "$EXPR" | grep -cF 'Link de Pagamento')" "1"
check "expressão traz o COALESCE do envio"          "$(printf '%s' "$EXPR" | grep -cF 'COALESCE(p.envio, -1) = 1')" "1"

# Os seis casos que o operador consegue apontar num print da lista do Bling.
sqlite3 "$W/t.sqlite" "
  CREATE TABLE pedidos (numero TEXT PRIMARY KEY, envio INTEGER, forma_pagamento TEXT);
  INSERT INTO pedidos VALUES
    ('B1', 1,    NULL),                                  -- despachou, forma desconhecida -> link
    ('B2', 0,    'C6 Link de Pagamento Loja'),           -- sem envio, mas pagou por link -> link
    ('B3', NULL, 'C6 Link de Pagamento  Outras 2x'),     -- envio desconhecido + link      -> link
    ('B4', NULL, NULL),                                  -- não sei nada                   -> balcão
    ('B5', 0,    'Dinheiro Loja Física'),                -- balcão puro                    -> balcão
    ('B6', 1,    'Dinheiro');                            -- dinheiro mas DESPACHOU         -> link"

q() { sqlite3 "$W/t.sqlite" "SELECT COALESCE(group_concat(numero),'(vazio)') FROM pedidos p WHERE $1 $EXPR;"; }
check "link  = envio=1 OU forma de link"           "$(q '')"     "B1,B2,B3,B6"
check "balcão = o resto, e inclui o SEM nada"      "$(q 'NOT')"  "B4,B5"

# Sem o COALESCE, NULL dentro do OR/NOT engole a linha — é este o bug que ele evita.
SEMCO="$(printf '%s' "$EXPR" | sed -e 's/COALESCE(p.envio, -1)/p.envio/' -e "s/COALESCE(p.forma_pagamento,'')/p.forma_pagamento/")"
semco() { sqlite3 "$W/t.sqlite" "SELECT COALESCE(group_concat(numero),'(vazio)') FROM pedidos p WHERE NOT $SEMCO;"; }
check "prova do COALESCE: sem ele, B4 (envio e forma NULL) desaparece do balcão" \
  "$(semco | grep -c B4 || true)" "0"

# ---- 1b) bling_pedido_envio(), contra os 5 shapes REAIS medidos na API do Bling ----
check "bling_pedido_envio classifica os fatos de 10/09/2026" \
  "$(php -r "
    require '$WEB/inc/clientes_db.php';
    \$v = fn(\$p) => var_export(bling_pedido_envio(\$p), true);
    echo implode(',', [
      \$v(['transporte' => ['fretePorConta' => 9, 'frete' => 0, 'volumes' => [], 'contato' => ['id' => 0]]]),  // 65018 Consumidor Final
      \$v(['transporte' => ['fretePorConta' => 0, 'frete' => 0, 'volumes' => [], 'contato' => ['id' => 0]]]),  // 65022 Fábio
      \$v(['transporte' => ['fretePorConta' => 0, 'frete' => 0, 'contato' => ['id' => 8585612643],
            'volumes' => [['servico' => 'PAC CONTRATO AG', 'codigoRastreamento' => 'AP123456789BR']]]]),        // 65077 Abinael
      \$v(['transporte' => ['fretePorConta' => 0, 'frete' => 10.94, 'volumes' => [], 'contato' => ['id' => 0]]]), // 65074 Natália
      \$v(['numero' => 65022]),                                                                                 // webhook magro: sem transporte
    ]);" 2>&1)" \
  "0,0,1,1,NULL"

# Cada evidência SOZINHA tem de bastar. Sem isto o teste acima não mede nada: o Abinael real
# tem volume E transportadora, então apagar a regra de `volumes` passaria despercebido.
check "cada evidência de envio decide sozinha (volumes | transportadora | frete)" \
  "$(php -r "
    require '$WEB/inc/clientes_db.php';
    \$v = fn(\$tr) => var_export(bling_pedido_envio(['transporte' => \$tr]), true);
    \$nada = ['fretePorConta' => 0, 'frete' => 0, 'contato' => ['id' => 0], 'volumes' => []];
    echo implode(',', [
      \$v(['volumes' => [['servico' => 'PAC CONTRATO AG', 'codigoRastreamento' => '']]] + \$nada),   // só serviço
      \$v(['volumes' => [['servico' => '', 'codigoRastreamento' => 'AP123456789BR']]] + \$nada),     // só rastreio
      \$v(['contato' => ['id' => 8585612643]] + \$nada),                                            // só transportadora
      \$v(['frete' => 10.94] + \$nada),                                                             // só frete
      \$v(['volumes' => [['servico' => '', 'codigoRastreamento' => '']]] + \$nada),                  // volume VAZIO não é evidência
      \$v(\$nada),
    ]);" 2>&1)" \
  "1,1,1,1,0,0"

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
# Plano 276: o envio também precisa sobreviver a um `updated` magro posterior.
check "upsert do Bling grava envio com COALESCE" \
  "$([ "$(grep -cF 'envio=COALESCE(excluded.envio, envio)' "$WEB/inc/clientes_db.php")" -ge 1 ] && echo sim || echo nao)" "sim"
check "o collector (Python) espelha a coluna envio" \
  "$([ "$(grep -c envio "$(cd "$DIR/.." && pwd)/collector/clientes_db.py")" -ge 3 ] && echo sim || echo nao)" "sim"

# ---- 4) o filtro chega ao backend ----
check "front manda off_tipo (lista + contatos)" \
  "$(grep -cF "qs.set('off_tipo'" "$WEB/app-gestao.js")" "3"
check "backend só aceita fisica|link" \
  "$(grep -cF "in_array(\$_GET['off_tipo'] ?? '', ['fisica', 'link'], true)" "$WEB/api/clientes.php")" "1"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
