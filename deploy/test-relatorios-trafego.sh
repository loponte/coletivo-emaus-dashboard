#!/usr/bin/env bash
# Contrato HTTP de Tráfego total (Plano 279): fontes distintas não podem ser
# reclassificadas como se todas fossem vendas, e as cinco janelas são fechadas.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8219
trap 'kill "${SRV_PID:-0}" 2>/dev/null || true; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }

cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'t@t.t','OWNER_NAME'=>'t','DB_PATH'=>'$W/app.sqlite',
  'DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W','CLIENTES_DB_PATH'=>'$W/clientes.sqlite',
  'LOJA_WEBHOOK_TOKEN'=>'t','OP_TOKEN_SECRET'=>'t','OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php',
  'SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,'SESSION_ABSOLUTE'=>86400,'SESSION_PATH'=>'$W/sessions',
  'OTP_PEPPER'=>'p','OTP_TTL'=>600,'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,
  'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'','GOOGLE_CLIENT_ID'=>'x',
  'MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
];
PHP
cat > "$W/data/ga4.json" <<'JSON'
{"status":"ok","windows":{"30d":{"channels":[{"channel":"Paid Social","sessions":40},{"channel":"Paid Search","sessions":10},{"channel":"Organic Social","sessions":5},{"channel":"Organic Search","sessions":20},{"channel":"Direct","sessions":10},{"channel":"Referral","sessions":4}]}}}
JSON
# O endpoint usa America/Sao_Paulo; o runner pode estar em UTC entre 00h e 03h.
HOJE="$(sqlite3 :memory: "SELECT date('now','-3 hours')")"
cat > "$W/data/ads.json" <<JSON
{"windows":{"30d":{"period":"últimos 30 dias ($HOJE – $HOJE)","overview":{"results":7,"spend":123.45,"roas":2.5}}}}
JSON
sqlite3 "$W/clientes.sqlite" <<'SQL'
CREATE TABLE pedidos(numero TEXT PRIMARY KEY, data_criacao TEXT, situacao TEXT, cancelado INTEGER,
  origem TEXT, envio INTEGER, forma_pagamento TEXT, utm_campaign TEXT, valor_total REAL);
INSERT INTO pedidos VALUES
 ('Balcao',date('now','-3 hours')||'T10:00:00','Atendido',0,'bling',0,'Dinheiro Loja Física',NULL,30),
 ('Link',date('now','-3 hours')||'T10:00:00','Atendido',0,'bling',1,NULL,NULL,40),
 ('Utm',date('now','-3 hours')||'T10:00:00','Pedido Pago',0,'webhook',NULL,NULL,'campanha',100),
 ('Direto',date('now','-3 hours')||'T10:00:00','Pedido Pago',0,'webhook',NULL,NULL,NULL,50),
 ('Pendente',date('now','-3 hours')||'T10:00:00','Aguardando pagamento',0,'webhook',NULL,NULL,'campanha',999);
SQL
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" > "$W/srv.log" 2>&1 &
SRV_PID=$!; sleep 1
curl -s -o /dev/null -X POST -H 'Authorization: Bearer errado' -d '[]' "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"
UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin' LIMIT 1")"
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('v@t.t','Vendedor','vendedor',1)"
UID_VEND="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE email='v@t.t'")"; NOW="$(date +%s)"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_ADMIN" "$NOW" "$NOW" > "$W/sessions/sess_admin"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;' "$UID_VEND" "$NOW" "$NOW" > "$W/sessions/sess_vend"
J="$W/out.json"
get() { curl -s -o "$J" -w '%{http_code}' -b 'PAINELSID=admin' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?$1"; }
q() { python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$J" "$1"; }

check '30d responde' "$(get 'janela=30d')" '200'
check 'SQLite usa o intervalo fechado do snapshot' "$(q "(d['de'], d['ate'])")" "('$HOJE', '$HOJE')"
check 'origem separa balcão' "$(q "next(x['receita'] for x in d['origem_pedido'] if x['id']=='balcao')")" '30'
check 'origem separa link por envio' "$(q "next(x['receita'] for x in d['origem_pedido'] if x['id']=='link')")" '40'
check 'UTM só inclui pago' "$(q "d['divergencia']['utm_receita']")" '100'
check 'Busca-direto soma orgânico e direto' "$(q "next(x['sessoes'] for x in d['canal_sessao']['linhas'] if x['id']=='busca_direto')")" '30'
check 'Sem atribuição recebe o resto' "$(q "next(x['sessoes'] for x in d['canal_sessao']['linhas'] if x['id']=='sem_atribuicao')")" '4'
check 'Meta preserva resultado reportado' "$(q "d['divergencia']['meta_resultados']")" '7'
check 'Paid Social fica como sessão' "$(q "d['divergencia']['paid_social_sessoes']")" '40'
check 'janela inválida' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=admin' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=custom")" '400'
check 'vendedor sem relatorios' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=vend' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d")" '403'
check 'sem sessão' "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d")" '401'
if [ "$falhas" = 0 ]; then echo 'test-relatorios-trafego: TODOS OS CHECKS PASSARAM'; else exit 1; fi
