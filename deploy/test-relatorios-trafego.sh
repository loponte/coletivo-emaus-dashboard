#!/usr/bin/env bash
# Contrato HTTP de Tráfego total (Plano 279): fontes distintas não podem ser
# reclassificadas como se todas fossem vendas, e as cinco janelas são fechadas.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8219
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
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
{"status":"ok","windows":{"30d":{"channels":[{"channel":"Paid Social","sessions":40},{"channel":"Paid Search","sessions":10},{"channel":"Organic Social","sessions":5},{"channel":"Organic Search","sessions":20},{"channel":"Direct","sessions":10},{"channel":"Referral","sessions":4}],
 "canais_paginas":{
  "Paid Social":{"paginas_total":3,"paginas":[{"page":"/buscar","views":30,"sessoes":25,"usuarios":20,"produto":null},{"page":"/camiseta-alva","views":12,"sessoes":9,"usuarios":8,"produto":{"produto_id":"1","nome":"Camiseta Alva","sku":"ALVA"}}]},
  "Organic Search":{"paginas_total":1,"paginas":[{"page":"/","views":7,"sessoes":6,"usuarios":6,"produto":null}]},
  "Direct":{"paginas_total":1,"paginas":[{"page":"/outlet","views":9,"sessoes":8,"usuarios":7,"produto":null}]},
  "Referral":{"paginas_total":1,"paginas":[{"page":"/x","views":1,"sessoes":1,"usuarios":1,"produto":null}]}}}}}
JSON
# Os dois últimos checks do Bloco B trocam este snapshot pelo formato ANTIGO (sem
# canais_paginas) e depois devolvem esta cópia — nenhum check herda a fixture do vizinho.
cp "$W/data/ga4.json" "$W/ga4-completo.json"
# O endpoint usa America/Sao_Paulo; o runner pode estar em UTC entre 00h e 03h.
HOJE="$(sqlite3 :memory: "SELECT date('now','-3 hours')")"
cat > "$W/data/ads.json" <<JSON
{"windows":{"30d":{"period":"últimos 30 dias ($HOJE – $HOJE)","overview":{"results":7,"spend":123.45,"roas":2.5},
  "by_campaign":[{"nome":"Campanha A","status":"ACTIVE","spend":100.5,"results":5,"roas":2.5,"cpr":20.1,"ctr":1.23,"cpc":0.87}],
  "by_ad":[{"nome":"Anúncio A1","campanha":"Campanha A","spend":60.3,"results":3,"roas":2.1,"cpr":20.1,"ctr":1.5,"cpc":0.9}]}}}
JSON
sqlite3 "$W/clientes.sqlite" <<'SQL'
CREATE TABLE pedidos(numero TEXT PRIMARY KEY, data_criacao TEXT, situacao TEXT, cancelado INTEGER,
  origem TEXT, envio INTEGER, forma_pagamento TEXT, utm_campaign TEXT, valor_total REAL, cliente_id INTEGER);
INSERT INTO pedidos VALUES
 ('Balcao',date('now','-3 hours')||'T10:00:00','Atendido',0,'bling',0,'Dinheiro Loja Física',NULL,30,NULL),
 ('Link',date('now','-3 hours')||'T10:00:00','Atendido',0,'bling',1,NULL,NULL,40,NULL),
 ('Utm',date('now','-3 hours')||'T09:00:00','Pedido Pago',0,'webhook',NULL,NULL,'campanha',100,501),
 ('Utm2',date('now','-3 hours')||'T11:00:00','Pedido Pago',0,'webhook',NULL,NULL,'campanha2',60,502),
 ('Direto',date('now','-3 hours')||'T10:00:00','Pedido Pago',0,'webhook',NULL,NULL,NULL,50,NULL),
 ('Pendente',date('now','-3 hours')||'T10:00:00','Aguardando pagamento',0,'webhook',NULL,NULL,'campanha',999,NULL);
CREATE TABLE clientes(id INTEGER PRIMARY KEY, nome TEXT);
INSERT INTO clientes VALUES (502,'Maria Teste');
-- 501 fica sem linha em clientes: LEFT JOIN não pode virar INNER (pedido sem cadastro casado continua na lista).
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
check 'UTM soma os dois pedidos pagos' "$(q "d['divergencia']['utm_receita']")" '160'
check 'ticket é derivado (receita/pedidos), não fixo — nome de campo igual ao de resumo.ticket' "$(q "next(x['ticket'] for x in d['origem_pedido'] if x['id']=='utm')")" '80'
check 'ticket de categoria com 1 pedido é a própria receita' "$(q "next(x['ticket'] for x in d['origem_pedido'] if x['id']=='balcao')")" '30'
check 'ticket de categoria vazia não divide por zero' "$(q "next(x['ticket'] for x in d['origem_pedido'] if x['id']=='link')")" '40'
check 'Busca-direto soma orgânico e direto' "$(q "next(x['sessoes'] for x in d['canal_sessao']['linhas'] if x['id']=='busca_direto')")" '30'
check 'Sem atribuição recebe o resto' "$(q "next(x['sessoes'] for x in d['canal_sessao']['linhas'] if x['id']=='sem_atribuicao')")" '4'
check 'Meta preserva resultado reportado' "$(q "d['divergencia']['meta_resultados']")" '7'
check 'Paid Social fica como sessão' "$(q "d['divergencia']['paid_social_sessoes']")" '40'
check 'payload principal NÃO carrega campanha/anúncio (foi pro detalhe=meta)' "$(q "'campanhas' in d['divergencia']")" 'False'
check 'janela inválida' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=admin' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=custom")" '400'
check 'vendedor sem relatorios' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=vend' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d")" '403'
check 'sem sessão' "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d")" '401'

# ---- drill-down do Bloco A: lista de pedidos por categoria (Rodada 2) ----
check 'drill-down utm responde' "$(get 'janela=30d&detalhe=origem&origem=utm')" '200'
check 'drill-down utm traz os 2 pedidos' "$(q "len(d['linhas'])")" '2'
check 'drill-down utm expõe total_pedidos e rótulo no envelope' "$(q "(d['total_pedidos'], d['rotulo'])")" "(2, 'Site com UTM de campanha')"
check 'drill-down utm soma o mesmo total do agregado' "$(q "sum(x['valor'] for x in d['linhas'])")" '160'
check 'drill-down ordena por data DESC (mais recente primeiro)' "$(q "d['linhas'][0]['numero']")" 'Utm2'
check 'drill-down numero é STRING, não number (pedido OFF tipo B60592 não pode virar NaN)' "$(q "type(d['linhas'][0]['numero']).__name__")" 'str'
check 'drill-down carrega cliente_id quando existe' "$(q "d['linhas'][0]['cliente_id']")" '502'
check 'drill-down carrega o nome do cliente via LEFT JOIN' "$(q "d['linhas'][0]['cliente_nome']")" 'Maria Teste'
check 'drill-down carrega utm_campaign do pedido' "$(q "d['linhas'][0]['utm_campaign']")" 'campanha2'
check 'drill-down carrega situacao do pedido' "$(q "d['linhas'][0]['situacao']")" 'Pedido Pago'
check 'drill-down pedido com cliente_id sem cadastro casado (501) não inventa nome' "$(q "d['linhas'][1]['cliente_nome']")" 'None'
check 'drill-down balcão tem cliente_id nulo, não inventado' "$(get 'janela=30d&detalhe=origem&origem=balcao')" '200'
check 'drill-down balcão devolve None, não 0' "$(q "d['linhas'][0]['cliente_id']")" 'None'
check 'drill-down balcão devolve cliente_nome None' "$(q "d['linhas'][0]['cliente_nome']")" 'None'
check 'drill-down balcão tem utm_campaign None (sem UTM, sem string vazia)' "$(q "d['linhas'][0]['utm_campaign']")" 'None'
check 'drill-down origem inválida' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=admin' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d&detalhe=origem&origem=xis")" '400'
check 'drill-down detalhe inválido' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=admin' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d&detalhe=xis")" '400'
check 'drill-down origem respeita o mesmo RBAC do relatório' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=vend' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d&detalhe=origem&origem=utm")" '403'

# ---- drill-down do Bloco B: páginas por canal GA4 (Plano 280) ----
# Vem ANTES do Bloco C de propósito: o check "meta NÃO exige o SQLite" apaga o
# clientes.sqlite, e o primeiro check daqui pede o payload principal, que precisa dele.
check 'payload principal diz que o detalhe por canal existe' "$(get 'janela=30d')$(q "d['canal_sessao']['detalhe_disponivel']")" '200True'
check 'detalhe=canal pago_meta responde' "$(get 'janela=30d&detalhe=canal&canal=pago_meta')" '200'
check 'pago_meta traz 1 grupo (Paid Social) com o total de sessões do canal' "$(q "[(g['canal_ga4'], g['sessoes_canal'], g['paginas_total'], len(g['linhas'])) for g in d['grupos']]")" "[('Paid Social', 40, 3, 2)]"
check 'linha de produto passa o produto inteiro; /buscar fica null' "$(q "(d['grupos'][0]['linhas'][1]['produto']['sku'], d['grupos'][0]['linhas'][0]['produto'])")" "('ALVA', None)"
check 'busca_direto junta Organic Search + Direct, um grupo cada, ordenado por sessões do canal' "$(get 'janela=30d&detalhe=canal&canal=busca_direto')$(q "[g['canal_ga4'] for g in d['grupos']]")" "200['Organic Search', 'Direct']"
check 'sem_atribuicao recebe o canal desconhecido (Referral)' "$(get 'janela=30d&detalhe=canal&canal=sem_atribuicao')$(q "[g['canal_ga4'] for g in d['grupos']]")" "200['Referral']"
check 'canal macro sem página coletada devolve grupos vazios, não erro' "$(get 'janela=30d&detalhe=canal&canal=pago_google')$(q "d['grupos']")" '200[]'
check 'canal inválido' "$(get 'janela=30d&detalhe=canal&canal=xpto')" '400'
check 'detalhe=canal exige papel relatorios' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=vend' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d&detalhe=canal&canal=pago_meta")" '403'
# snapshot ANTIGO (sem canais_paginas): a tela não pode fingir que dá pra clicar
cat > "$W/data/ga4.json" <<'JSON'
{"status":"ok","windows":{"30d":{"channels":[{"channel":"Paid Social","sessions":40}]}}}
JSON
check 'snapshot antigo: detalhe_disponivel=false' "$(get 'janela=30d')$(q "d['canal_sessao']['detalhe_disponivel']")" '200False'
check 'snapshot antigo: detalhe=canal responde 503 explícito' "$(get 'janela=30d&detalhe=canal&canal=pago_meta')$(q "d['error']")" '503detalhe por canal ainda não coletado'
cp "$W/ga4-completo.json" "$W/data/ga4.json"

# ---- drill-down do Bloco C: campanhas + anúncios num só array (Rodada 2) ----
check 'drill-down meta responde' "$(get 'janela=30d&detalhe=meta')" '200'
check 'drill-down meta traz campanha e anúncio juntos' "$(q "len(d['linhas'])")" '2'
check 'drill-down meta marca nível campanha' "$(q "d['linhas'][0]['nivel']")" 'campanha'
check 'drill-down meta campanha traz CPA renomeado de cpr' "$(q "d['linhas'][0]['cpa']")" '20.1'
check 'drill-down meta campanha preserva ROAS' "$(q "d['linhas'][0]['roas']")" '2.5'
check 'drill-down meta marca nível anúncio' "$(q "d['linhas'][1]['nivel']")" 'anuncio'
check 'drill-down meta anúncio traz o nome da campanha-mãe' "$(q "d['linhas'][1]['campanha']")" 'Campanha A'
check 'drill-down meta anúncio não tem status (só campanha tem)' "$(q "d['linhas'][1]['status']")" 'None'
check 'drill-down meta NÃO exige o SQLite (funciona mesmo sem clientes.sqlite)' "$(rm -f "$W/clientes.sqlite"; get 'janela=30d&detalhe=meta')" '200'
check 'drill-down meta respeita o mesmo RBAC do relatório' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=vend' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d&detalhe=meta")" '403'

if [ "$falhas" = 0 ]; then echo 'test-relatorios-trafego: TODOS OS CHECKS PASSARAM'; else exit 1; fi
