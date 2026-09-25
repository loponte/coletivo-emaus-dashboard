#!/usr/bin/env bash
# Teste do api/producao.php?resumo=1 (Plano 202): o kanban de Processos passa a ter
# 6 colunas — a 5a e "finalizado" (Pedido finalizado, so Walk) e a 6a e "fim", que
# reune as concluidas das duas marcas (Estoque na Emaus, Envio na Walk).
#
# Modelado em deploy/test-loja-vendas.sh (mesma forja de sessao: producao.php exige
# sessao logada). Sobe `php -S`, monta config e app.sqlite sinteticos e confere o
# JSON. O schema de `fichas`/`producao_apontamentos`/`users` nasce do db_migrate,
# disparado pelo audit() do webhook antes de validar o token — mesmo truque do 153.
#
# Cobre: as 6 colunas na ordem certa, a lista de quantidade sem o marco 'finalizado',
# a ficha Walk com "Pedido finalizado" na coluna 5, as duas marcas dividindo a coluna
# 6, o LEGADO do plano 199 (so estoque.done) caindo em 'fim' sem reaparecer aberta, a
# chave 'estoque' sumindo do mapa, a meta do dia sem 'finalizado' e sem etapa de
# outra marca, e a regressao do comportamento antigo (Emaus aberta no arremate).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8190
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

total=0; falhas=0
check() { # nome, got, esperado
  total=$((total+1))
  if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi
}

cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'t@t.t','OWNER_NAME'=>'t',
  'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
  'CLIENTES_DB_PATH'=>'$W/clientes.sqlite','LOJA_WEBHOOK_TOKEN'=>'t',
  'OP_TOKEN_SECRET'=>'t','OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php',
  'SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,'SESSION_ABSOLUTE'=>86400,
  'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,'OTP_MAX_ATTEMPTS'=>5,
  'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'',
  'GOOGLE_CLIENT_ID'=>'x',
  'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP

PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!
sleep 2

# Dispara o db_migrate (cria fichas/producao_apontamentos/users em app.sqlite): o
# audit() do webhook chama db() antes de validar o token — mesmo truque do 153.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_="$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t202"

HOJE="$(date +%Y-%m-%d)"

# ---- fichas sinteticas ----
# EMA-ABERTA: Emaus em aberto, arremate marcado, entrega HOJE, grade soma 7 — casos
# 9 (nao contamina meta_dia.envio) e 10 (regressao: continua no arremate).
# WALK-FINALIZADO: Walk em aberto, "Pedido finalizado" marcado, entrega HOJE, grade
# soma 10 — casos 3 e 8 (nao aparece 'finalizado' na meta do dia).
# WALK-ENVIO: Walk CONCLUIDA no envio — caso 4.
# EMA-ESTOQUE: Emaus CONCLUIDA no estoque — caso 5 (mesma coluna que o envio da Walk).
# WALK-LEGADO: Walk CONCLUIDA so com estoque.done (ficha de antes do plano 199) — caso 6.
sqlite3 "$W/app.sqlite" <<SQL
INSERT INTO fichas (id, cliente, nome, ref, payload, status, processo) VALUES
('EMA-ABERTA', 'Cliente A', 'Ficha A', 'REF-A',
 '{"vals":{"data_entrega":"$HOJE"},"grade":[[7]]}',
 'aberta',
 '{"corte":{"done":true},"estamparia":{"done":true},"costura":{"done":true},"arremate":{"done":true}}'),
('WALK-FINALIZADO', 'Cliente B', 'Ficha B', 'REF-B',
 '{"brand":"walk","vals":{"data_entrega":"$HOJE"},"grade":[[10]]}',
 'aberta',
 '{"corte":{"done":true},"estamparia":{"done":true},"costura":{"done":true},"arremate":{"done":true},"finalizado":{"done":true}}'),
('WALK-ENVIO', 'Cliente C', 'Ficha C', 'REF-C',
 '{"brand":"walk"}',
 'concluida',
 '{"corte":{"done":true},"estamparia":{"done":true},"costura":{"done":true},"arremate":{"done":true},"finalizado":{"done":true,"ts":"2026-08-01T10:00:00+00:00"},"envio":{"done":true,"ts":"2026-08-02T10:00:00+00:00"}}'),
('EMA-ESTOQUE', 'Cliente D', 'Ficha D', 'REF-D',
 '{}',
 'concluida',
 '{"corte":{"done":true},"estamparia":{"done":true},"costura":{"done":true},"arremate":{"done":true},"estoque":{"done":true,"ts":"2026-08-01T10:00:00+00:00"}}'),
('WALK-LEGADO', 'Cliente E', 'Ficha E', 'REF-E',
 '{"brand":"walk"}',
 'concluida',
 '{"estoque":{"done":true,"ts":"2026-07-01T10:00:00+00:00"}}'),
-- Plano 229: a coluna passa a ser ONDE A FICHA ESTÁ, não onde ela esteve.
-- CORTE-OK: só o corte concluído  -> tem de aparecer na ESTAMPARIA, não no corte.
-- ATE-ESTAMPA: corte+estamparia   -> COSTURA.
-- ZERADA: nada concluído          -> CORTE (regressão: o começo não pode se mexer).
('CORTE-OK', 'Cliente F', 'Ficha F', 'REF-F',
 '{"grade":[[30]]}', 'aberta', '{"corte":{"done":true,"ts":"2026-08-13T10:00:00+00:00"}}'),
('ATE-ESTAMPA', 'Cliente G', 'Ficha G', 'REF-G',
 '{"grade":[[30]]}', 'aberta', '{"corte":{"done":true},"estamparia":{"done":true}}'),
('ZERADA', 'Cliente H', 'Ficha H', 'REF-H',
 '{"grade":[[30]]}', 'aberta', '{}'),
-- Plano 231: DTF estampa a peca PRONTA (depois de costura+arremate); FOTOLITO estampa a
-- peca CORTADA (logo depois do corte). A CHAVE da etapa continua sendo 'estamparia' nos
-- dois casos — o que muda e a POSICAO dela na esteira.
-- ⚠️ ASPAS SIMPLES, nunca crase: este heredoc e <<SQL sem aspas, entao o bash expande
-- crase como SUBSTITUICAO DE COMANDO. Escrevendo o nome entre crases aqui, o teste
-- passava 23/23 e cuspia "estamparia: command not found" no meio da saida.
('DTF-CORTE', 'Cliente I', 'Ficha I', 'REF-I',
 '{"grade":[[30]],"checks":{"dtf":true}}', 'aberta', '{"corte":{"done":true}}'),
('DTF-ARREM', 'Cliente J', 'Ficha J', 'REF-J',
 '{"grade":[[30]],"checks":{"dtf":true}}', 'aberta',
 '{"corte":{"done":true},"costura":{"done":true},"arremate":{"done":true}}'),
('FOTO-CORTE', 'Cliente K', 'Ficha K', 'REF-K',
 '{"grade":[[30]],"checks":{"fotolito":true}}', 'aberta', '{"corte":{"done":true}}'),
-- Plano 232: o NUMERO do card e o da etapa em que a ficha ESTA.
-- NUM-ZERO: corte fechado 30/30, estamparia intocada -> tem de mostrar 0 de 30.
-- NUM-PARTE: corte fechado, estamparia com 12        -> 12 de 30.
('NUM-ZERO', 'Cliente L', 'Ficha L', 'REF-L',
 '{"grade":[[30]]}', 'aberta', '{"corte":{"done":true}}'),
('NUM-PARTE', 'Cliente M', 'Ficha M', 'REF-M',
 '{"grade":[[30]]}', 'aberta', '{"corte":{"done":true}}');
INSERT INTO producao_apontamentos (ficha_id, etapa, linha, tamanho, qtd, por, ts, dia) VALUES
 ('NUM-ZERO','corte',0,-1,30,'t','2026-08-13T10:00:00+00:00','2026-08-13'),
 ('NUM-PARTE','corte',0,-1,30,'t','2026-08-13T10:00:00+00:00','2026-08-13'),
 ('NUM-PARTE','estamparia',0,-1,12,'t','2026-08-13T11:00:00+00:00','2026-08-13');
SQL

J="$W/out.json"
curl -s -b "PAINELSID=t202" "http://127.0.0.1:$PORT/api/producao.php?resumo=1" -o "$J"

g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$J" "$1"; }

# 1. colunas: 7 itens, na ordem certa.
# Plano 231: entrou 'dtf' na posicao 5, DEPOIS do arremate — o DTF estampa a peca PRONTA,
# entao so da para faze-lo depois de costura e arremate. O fotolito (silk) continua na
# posicao 2, porque estampa a peca CORTADA.
check "colunas: 7 itens na ordem certa (5=dtf, 6=finalizado, 7=fim)" \
  "$(g "d['colunas']")" "['corte', 'estamparia', 'costura', 'arremate', 'dtf', 'finalizado', 'fim']"

# 2. etapas (lista de quantidade) NAO contem finalizado
check "etapas: nao contem finalizado" "$(g "'finalizado' in d['etapas']")" "False"

# 3. Walk com finalizado cai na coluna finalizado
check "Walk c/ finalizado cai em mapa.finalizado" \
  "$(g "'WALK-FINALIZADO' in [f['id'] for f in d['resumo']['mapa'].get('finalizado', [])]")" "True"

# 4. Walk concluida no envio cai em fim
check "Walk concluida (envio) cai em mapa.fim" \
  "$(g "'WALK-ENVIO' in [f['id'] for f in d['resumo']['mapa'].get('fim', [])]")" "True"

# 5. Emaus concluida no estoque cai em fim (mesma coluna que a Walk do envio)
check "Emaus concluida (estoque) cai em mapa.fim" \
  "$(g "'EMA-ESTOQUE' in [f['id'] for f in d['resumo']['mapa'].get('fim', [])]")" "True"

# 6. Walk LEGADA (so estoque.done) tambem cai em fim, sem reaparecer como aberta
check "Walk LEGADA cai em fim e nao reaparece aberta" \
  "$(g "'WALK-LEGADO' in [f['id'] for f in d['resumo']['mapa'].get('fim', [])] and 'WALK-LEGADO' not in [fid for col in d['colunas'][:-1] for fid in [x['id'] for x in d['resumo']['mapa'].get(col, [])]]")" \
  "True"

# 7. mapa.estoque nao existe mais como chave de coluna (ou vem vazio)
check "mapa.estoque ausente/vazio" "$(g "not d['resumo']['mapa'].get('estoque')")" "True"

# 8. meta do dia nao lista finalizado
check "meta_dia sem finalizado" "$(g "d['resumo']['meta_dia'].get('finalizado', 0)")" "0"

# 9. meta do dia nao conta etapa de outra marca: so a Walk contribui pra envio (10);
# se a Emaus vazasse pro envio (bug que este plano existe pra evitar), passaria de 10.
check "meta_dia.envio == so a contribuicao da Walk (10)" \
  "$(g "d['resumo']['meta_dia']['envio']")" "10"

# 10. Emaus em aberto continua na coluna do arremate.
# ⚠️ Este check sobreviveu ao plano 229 SEM MUDAR, e por um motivo que vale registrar:
# EMA-ABERTA tem corte+estamparia+costura+arremate concluidos, entao a proxima etapa
# dela e 'estoque' — que mapeia para a coluna 'fim'. E 'fim' e SOBRESCRITA pela lista
# de concluidas (`$mapa['fim'] = $concluidas`), o que faria a ficha ABERTA sumir do
# kanban. Por isso a borda mantem essa ficha na ultima etapa de trabalho.
# Ou seja: continuar verde aqui NAO significa que o plano 229 nao fez nada — significa
# que ele preservou de proposito o unico caso em que avancar a coluna apagaria a ficha.
check "Emaus aberta continua em mapa.arremate (borda: a proxima seria 'fim')" \
  "$(g "'EMA-ABERTA' in [f['id'] for f in d['resumo']['mapa'].get('arremate', [])]")" "True"

# ---- Plano 229: a coluna e ONDE A FICHA ESTA, nao onde ela esteve ----
# O defeito relatado pelo operador em 13/08/2026: "o corte ja esta completo, era para
# estar zerado em estamparia". O avanco automatico (planos 226 e 228) GRAVAVA certo —
# corte.done=true e a etapa seguinte sem apontamento — mas o kanban LIA pela ultima
# etapa concluida, entao o card nunca saia da coluna do setor que acabara de terminar.
col_de() { g "[c for c in d['colunas'] if '$1' in [f['id'] for f in d['resumo']['mapa'].get(c, [])]]"; }

check "229: so o CORTE concluido -> a ficha aparece na ESTAMPARIA" "$(col_de CORTE-OK)"    "['estamparia']"
check "229: corte+estamparia     -> a ficha aparece na COSTURA"    "$(col_de ATE-ESTAMPA)" "['costura']"
check "229: nada concluido       -> continua no CORTE"             "$(col_de ZERADA)"      "['corte']"
# Uma ficha nao pode aparecer em duas colunas nem sumir de todas — o `col_de` devolve a
# LISTA de colunas em que o id aparece, entao os checks acima ja provam "exatamente uma".
check "229: a estamparia recebeu a ficha que o corte terminou" \
  "$(g "'CORTE-OK' in [f['id'] for f in d['resumo']['mapa'].get('estamparia', [])]")" "True"
check "229: e o corte NAO a segura mais" \
  "$(g "'CORTE-OK' in [f['id'] for f in d['resumo']['mapa'].get('corte', [])]")" "False"

# ---- Plano 231: DTF depois do arremate, FOTOLITO depois do corte ----
# O DTF estampa a peca PRONTA; o fotolito estampa a peca CORTADA. Antes deste plano os
# dois ocupavam a MESMA posicao (2), entao a ficha de DTF aparecia antes da costura —
# o encarregado lia o mapa ao contrario.
check "231: DTF com o corte pronto PULA a estamparia e vai para COSTURA" "$(col_de DTF-CORTE)"  "['costura']"
check "231: DTF depois do arremate cai na coluna DTF (posicao 5)"        "$(col_de DTF-ARREM)"  "['dtf']"
check "231: FOTOLITO com o corte pronto vai para ESTAMPARIA (posicao 2)" "$(col_de FOTO-CORTE)" "['estamparia']"
# A separacao e o ponto: as duas fichas estao na MESMA etapa de dado (`estamparia`) e
# aparecem em colunas diferentes, porque a tecnica muda o MOMENTO, nao o nome da chave.
check "231: DTF e FOTOLITO nao se misturam na mesma coluna" \
  "$(g "'DTF-ARREM' in [f['id'] for f in d['resumo']['mapa'].get('estamparia', [])]")" "False"
check "231: e a coluna dtf nao recebe ficha de fotolito" \
  "$(g "'FOTO-CORTE' in [f['id'] for f in d['resumo']['mapa'].get('dtf', [])]")" "False"

# ---- Plano 232: o NUMERO do card e o da etapa em que a ficha ESTA ----
# O plano 229 moveu a COLUNA para a proxima etapa mas deixou o `feito` saindo da ultima
# CONCLUIDA. Na tela, uma ficha recem-chegada na Estamparia mostrava "30 de 30" — o total
# do Corte — e o operador lia "a estamparia ja fez tudo".
feito_de() { g "[f['feito'] for c in d['colunas'] for f in d['resumo']['mapa'].get(c, []) if f['id'] == '$1']"; }

check "232: chegou na estamparia sem produzir -> 0 (nao o 30 do corte)" "$(feito_de NUM-ZERO)"  "[0]"
check "232: estamparia com 12 apontados -> 12"                          "$(feito_de NUM-PARTE)" "[12]"
# a meta continua sendo a da FICHA (30), nao a da etapa — os dois numeros do card vem de
# fontes diferentes de proposito.
check "232: a meta do card continua sendo a da ficha (30)" \
  "$(g "[f['meta'] for c in d['colunas'] for f in d['resumo']['mapa'].get(c, []) if f['id'] == 'NUM-ZERO']")" "[30]"
# REGRESSAO: ficha que ainda esta no CORTE segue lendo o corte. A ZERADA nao tem
# apontamento nenhum, entao 0 — o valor certo, e o mesmo de antes deste plano.
check "232: ficha ainda no corte le o corte (ZERADA nao apontou nada -> 0)" "$(feito_de ZERADA)" "[0]"


# ---- Plano 213: a entrega manda na ordem (caso isolado, fichas zeradas) ----
# Zera as fichas dos casos 1-10 pra este caso não se misturar com elas — senão o
# check 13 (count(abertos) === 3) contaria também EMA-ABERTA e WALK-FINALIZADO.
# Sem risco de FK: nenhuma delas tem linha em producao_apontamentos.
sqlite3 "$W/app.sqlite" "DELETE FROM fichas;"

ONTEM="$(python3 -c 'import datetime;print((datetime.date.today()-datetime.timedelta(days=1)).isoformat())')"
DAQUI30="$(python3 -c 'import datetime;print((datetime.date.today()+datetime.timedelta(days=30)).isoformat())')"

# A: Normal (3), entrega ONTEM — a mais atrasada de todas. Com a regra ANTIGA
#    (prioridade manda) ela ficava atrás de B e C só por não ser Urgente; é
#    exatamente essa inversão que os checks 11 e 12 provam.
# B: Urgente (1), entrega daqui a 30 dias — longe do prazo, mesmo sendo Urgente.
# C: Urgente (1), SEM data de entrega — vai para o fim, mesmo sendo Urgente.
sqlite3 "$W/app.sqlite" <<SQL
INSERT INTO fichas (id, cliente, nome, ref, payload, status, processo, prioridade) VALUES
('A', 'Cliente A', 'Ficha A', 'REF-A', '{"vals":{"data_entrega":"$ONTEM"},"grade":[[5]]}', 'aberta', '{}', 3),
('B', 'Cliente B', 'Ficha B', 'REF-B', '{"vals":{"data_entrega":"$DAQUI30"},"grade":[[5]]}', 'aberta', '{}', 1),
('C', 'Cliente C', 'Ficha C', 'REF-C', '{"grade":[[5]]}', 'aberta', '{}', 1);
SQL

J2="$W/out213.json"
curl -s -b "PAINELSID=t202" "http://127.0.0.1:$PORT/api/producao.php?resumo=1" -o "$J2"
g2() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$J2" "$1"; }

# 11. a Normal atrasada (A) vem ANTES da Urgente no prazo (B) e da Urgente sem data (C).
# Era o oposto com a regra antiga (prioridade primeiro) — se este check passar contra
# o comparador velho, ele não está provando nada.
check "213: abertos[0] eh a ficha A (Normal, entrega ontem, mais atrasada de todas)" \
  "$(g2 "d['resumo']['abertos'][0]['id']")" "A"

# 12. a ficha sem data de entrega (C) vai pro fim da lista, mesmo sendo Urgente
check "213: abertos[2] eh a ficha C (Urgente, sem data de entrega)" \
  "$(g2 "d['resumo']['abertos'][2]['id']")" "C"

# 13. nada foi cortado: as 3 fichas aparecem (prova do array_slice(...,0,300))
check "213: abertos tem as 3 fichas, nada cortado" \
  "$(g2 "len(d['resumo']['abertos'])")" "3"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi

# PROVA POR MUTACAO (rode a mao) — em web/api/producao.php:
#
#  [Plano 229, FEITA nesta sessao] Troque `$coluna = $proxima ?? $etapaReal;` por
#  `$coluna = $etapaReal;` (o comportamento de antes):
#  os 4 checks "229:" TEM de falhar, e falham reproduzindo o print do operador —
#  "so o CORTE concluido" volta a devolver ['corte'] em vez de ['estamparia'].
#  Resultado observado: 4 de 18 checks falharam.
#  ⚠️ O check "Emaus aberta continua em mapa.arremate" segue VERDE nas duas versoes,
#  de proposito: aquela ficha cai na borda do 'fim'. Ele nao prova o plano 229 — quem
#  prova sao os 4 acima.
#
#  [Plano 231] A mudanca tem DUAS metades, e cada uma tem os seus checks:
#
#  a) A ORDEM (web/inc/etapas.php): force a variavel ehDtf para false, devolvendo o DTF
#     para a posicao do fotolito. TEM de falhar: "DTF com o corte pronto PULA a
#     estamparia" (got=['dtf'] em vez de ['costura']) — a ficha volta a ser cobrada de
#     estampa antes da costura. Observado: 1 de 23.
#
#  b) A COLUNA (web/api/producao.php): comente a linha que traduz a etapa 'estamparia'
#     de uma ficha de DTF para a coluna 'dtf'. TEM de falhar: "DTF depois do arremate cai
#     na coluna DTF" (got=['estamparia']) e "DTF e FOTOLITO nao se misturam". Observado:
#     2 de 23.
#
#  As duas juntas sao o plano inteiro: (a) manda a ficha pela esteira certa, (b) desenha
#  isso no mapa. Uma sem a outra deixa metade do defeito de pe.

