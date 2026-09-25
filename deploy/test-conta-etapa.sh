#!/usr/bin/env bash
# Teste de conta_da_etapa() (Plano 210): etapa concluída à mão passa a contar a
# ficha igual à tela do QR — no kanban de Processos (api/producao.php?resumo=1)
# e na lista da aba Produção (api/ficha.php?action=list).
#
# Modelado em deploy/test-processos-colunas.sh (mesma forja de sessão via o truque
# do webhook/db_migrate) e deploy/test-metas-config.sh (sessão com CSRF, embora as
# ações usadas aqui — resumo=1 e action=list — sejam GET e não precisem de CSRF).
#
# Casos 1-8: api/producao.php?resumo=1 (kanban + meta do dia).
# Casos 9-11: api/ficha.php?action=list (meta/feito/apontado por etapa).
# Caso 12 (Plano 212): api/producao.php?resumo=1 — meta_setor.corte precisa somar
# TODAS as fichas em aberto, com ou sem data_entrega (o acumulador do passo 4b fica
# FORA do if($entrega), diferente do rateio de meta_dia que fica dentro).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8210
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
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_" "$(date +%s)" "$(date +%s)" > "$W/sessions/sess_t210"

HOJE="$(date +%Y-%m-%d)"

# ---- fichas sintéticas ----
# CE1: grade 100, corte.done, ZERO apontamento          -> caso 1 (feito=100) e 9/10
# CE2: grade 100, corte.done, 30 apontados POR TAMANHO   -> caso 2 (feito=30)
# CE3: grade VAZIA, corte.done, zero apontamento         -> caso 3 (feito=0)
# CE4: grade 50, SEM corte.done, zero apontamento        -> caso 4 (feito=0)
# CE5: status='aberta' + estoque.done (par que a API NUNCA produz — só via SQL
#      direto), 40 apontados no estoque -> caso 5 (feito=40, prova o fix de 'fim')
# CE6: grade 100, corte.done, zero apontamento, ENTREGA HOJE -> caso 6 (meta do dia)
# CE7: grade 100, corte.done, 50 no balde -1              -> caso 7 (feito=100, não 50)
# CE8: grade 100, corte.done, 150 no balde -1             -> caso 8 (feito=150)
# CE11: grade 100, SEM corte.done, 30 apontados no corte  -> caso 11 (feito.corte=30,
#      apontado sem confirmar — prova que as etapas vêm de etapas_da_ficha())
# CE12: grade 60, SEM data_entrega                        -> caso 12 (entra em
#      meta_setor mesmo sem entrega — prova que o acumulador está FORA do if)
# CE13: grade 45, COM data_entrega hoje, corte.done         -> caso 12 (meta diferente
#      de CE12, para não mascarar um acumulador que só pegasse uma das duas).
#      corte.done:true zera a falta do rateio (fica igual à meta) para não mexer no
#      meta_dia.corte que o caso 6 já assere como 0.
sqlite3 "$W/app.sqlite" <<SQL
INSERT INTO fichas (id, cliente, nome, ref, payload, status, processo, prioridade) VALUES
('CE1', 'Cliente 1', 'Ficha 1', 'REF-1', '{"grade":[[100]]}', 'aberta',
 '{"corte":{"done":true}}', 3),
('CE2', 'Cliente 2', 'Ficha 2', 'REF-2', '{"grade":[[100]]}', 'aberta',
 '{"corte":{"done":true}}', 3),
('CE3', 'Cliente 3', 'Ficha 3', 'REF-3', '{"grade":[]}', 'aberta',
 '{"corte":{"done":true}}', 3),
('CE4', 'Cliente 4', 'Ficha 4', 'REF-4', '{"grade":[[50]]}', 'aberta',
 '{}', 3),
('CE5', 'Cliente 5', 'Ficha 5', 'REF-5', '{"grade":[[100]]}', 'aberta',
 '{"estoque":{"done":true}}', 1),
('CE6', 'Cliente 6', 'Ficha 6', 'REF-6', '{"vals":{"data_entrega":"$HOJE"},"grade":[[100]]}', 'aberta',
 '{"corte":{"done":true}}', 3),
('CE7', 'Cliente 7', 'Ficha 7', 'REF-7', '{"grade":[[100]]}', 'aberta',
 '{"corte":{"done":true}}', 3),
('CE8', 'Cliente 8', 'Ficha 8', 'REF-8', '{"grade":[[100]]}', 'aberta',
 '{"corte":{"done":true}}', 3),
('CE11', 'Cliente 11', 'Ficha 11', 'REF-11', '{"grade":[[100]]}', 'aberta',
 '{}', 3),
('CE12', 'Cliente 12', 'Ficha 12', 'REF-12', '{"grade":[[60]]}', 'aberta',
 '{}', 3),
('CE13', 'Cliente 13', 'Ficha 13', 'REF-13', '{"vals":{"data_entrega":"$HOJE"},"grade":[[45]]}', 'aberta',
 '{"corte":{"done":true}}', 3);

INSERT INTO producao_apontamentos (ficha_id, etapa, linha, tamanho, qtd, por, ts, dia) VALUES
('CE2',  'corte', 0, 0,  30, 't@t.t', '${HOJE}T10:00:00+00:00', '$HOJE'),
('CE5',  'estoque', 0, 0, 40, 't@t.t', '${HOJE}T10:00:00+00:00', '$HOJE'),
('CE7',  'corte', 0, -1, 50, 't@t.t', '${HOJE}T10:00:00+00:00', '$HOJE'),
('CE8',  'corte', 0, -1, 150, 't@t.t', '${HOJE}T10:00:00+00:00', '$HOJE'),
('CE11', 'corte', 0, 0,  30, 't@t.t', '${HOJE}T10:00:00+00:00', '$HOJE');
SQL

# eval() aqui só roda expressões que ESTE script escreve (hardcoded acima), nunca
# dado vindo da resposta JSON — mesmo padrão de deploy/test-processos-colunas.sh e
# deploy/test-metas-config.sh. Não é entrada externa; é o jeito de fazer um
# dict/list-comprehension de uma linha em bash sem reescrever um parser em Python.
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }

# ==== casos 1-8: api/producao.php?resumo=1 ====
J="$W/prod.json"
curl -s -b "PAINELSID=t210" "http://127.0.0.1:$PORT/api/producao.php?resumo=1" -o "$J"

# helper: pega o campo 'feito' do item de um id, em mapa[coluna] OU em abertos
# (caso 5: a coluna 'fim' é sobrescrita pela lista de concluídas ao final do
# endpoint, então a única fonte confiável ali é 'abertos').
feito_em_mapa()    { g "$J" "next(x['feito'] for c in d['resumo']['mapa'].values() for x in c if x['id']=='$1')"; }
feito_em_abertos() { g "$J" "next(x['feito'] for x in d['resumo']['abertos'] if x['id']=='$1')"; }

# ⚠️ PLANO 232 MUDOU O QUE ESTES CHECKS PERGUNTAM — leia antes de "consertar" um deles.
#
# A regra do plano 210 ("etapa concluida sem lancar numero conta a meta da ficha") NAO
# foi revogada: o caso 10, mais abaixo, mede exatamente isso pela aba Producao
# (api/ficha.php?action=list) e continua devolvendo feito.corte=100.
#
# O que mudou foi QUAL ETAPA o card do kanban exibe. Ate o plano 229 a ficha ficava na
# coluna da ultima etapa CONCLUIDA, entao o `feito` do card era o do corte — e a
# presuncao do 210 aparecia ali. Desde o 229 a ficha vai para a coluna da PROXIMA etapa,
# e o plano 232 fez o numero acompanhar: uma ficha que acabou o corte aparece na
# Estamparia mostrando 0, nao "100 de 100".
# Foi pedido do operador, com print: "como passou para a estamparia o numero tinha que
# estar 0". Antes disso o card dizia que a estamparia ja tinha feito tudo.
#
# Ou seja: 100 continua sendo a resposta certa para "quanto o CORTE fez" (caso 10);
# 0 e a resposta certa para "quanto a ESTAMPARIA fez" (os casos abaixo).
check "caso 1 (232): CE1 corte fechado -> ja esta na estamparia, que nao comecou -> 0" "$(feito_em_mapa CE1)" "0"
check "caso 2 (232): CE2 corte fechado com 30 -> estamparia zerada -> 0" "$(feito_em_mapa CE2)" "0"
check "caso 3: CE3 corte.done e grade vazia -> feito=0" "$(feito_em_mapa CE3)" "0"
check "caso 4: CE4 sem corte.done, zero apontamento -> feito=0" "$(feito_em_mapa CE4)" "0"
check "caso 5 (232): CE5 aberta+estoque.done -> o card le a etapa da coluna -> 0" "$(feito_em_abertos CE5)" "0"
check "caso 7 (232): CE7 corte fechado (balde -1) -> estamparia zerada -> 0" "$(feito_em_mapa CE7)" "0"
check "caso 8 (232): CE8 corte fechado (balde -1) -> estamparia zerada -> 0" "$(feito_em_mapa CE8)" "0"

# caso 6: meta do dia desconta o presumido — CE6 entrega hoje, corte.done, zero
# apontamento. Nenhuma outra ficha desta fixture tem entrega setada, então
# meta_dia.corte só existiria por causa de CE6 — e tem que ser 0.
check "caso 6: meta_dia.corte nao conta o corte presumido de CE6" \
  "$(g "$J" "d['resumo']['meta_dia'].get('corte', 0)")" "0"

# caso 12: meta_setor.corte tem que fechar com pecas_em_producao — 'corte' está em
# TODA ficha (etapas_da_ficha() sempre a inclui), então a soma tem que bater
# exatamente com a soma de metaTotal de todas as fichas em aberto. CE12 (sem
# data_entrega) e CE13 (com data_entrega hoje) têm metas diferentes de propósito:
# se o acumulador do passo 4b tivesse ficado DENTRO do if($entrega), CE12 sozinha
# já derrubaria esta igualdade (a soma ficaria menor que pecas_em_producao).
check "caso 12: meta_setor.corte == pecas_em_producao (com e sem data_entrega)" \
  "$(g "$J" "d['resumo']['meta_setor']['corte']")" "$(g "$J" "d['resumo']['pecas_em_producao']")"

# ==== casos 9-11: api/ficha.php?action=list ====
J2="$W/list.json"
curl -s -b "PAINELSID=t210" "http://127.0.0.1:$PORT/api/ficha.php?action=list" -o "$J2"
fcampo() { g "$J2" "next(f for f in d['fichas'] if f['id']=='$1')$2"; }

check "caso 9: CE1 grade soma 100 -> fichas[].meta=100" "$(fcampo CE1 "['meta']")" "100"
check "caso 10: CE1 corte.done, zero apontamento -> feito.corte=100" "$(fcampo CE1 "['feito']['corte']")" "100"
check "caso 10: CE1 corte.done, zero apontamento -> apontado.corte=0" "$(fcampo CE1 "['apontado']['corte']")" "0"
check "caso 11: CE11 30 apontados sem corte.done -> feito.corte=30 (etapa existe)" "$(fcampo CE11 "['feito']['corte']")" "30"
check "caso 11: chave 'corte' existe mesmo sem processo.corte (vem de etapas_da_ficha)" "$(fcampo CE11 "['feito']" | python3 -c "import ast,sys; print('corte' in ast.literal_eval(sys.stdin.read()))")" "True"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
