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
trap 'kill "${SRV_PID:-0}" 2>/dev/null || true; rm -rf "$W"' EXIT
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
 '{"estoque":{"done":true,"ts":"2026-07-01T10:00:00+00:00"}}');
SQL

J="$W/out.json"
curl -s -b "PAINELSID=t202" "http://127.0.0.1:$PORT/api/producao.php?resumo=1" -o "$J"

g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$J" "$1"; }

# 1. colunas: 6 itens, na ordem certa (prova tamanho, ordem e as posicoes 5/6 juntos)
check "colunas: 6 itens na ordem certa (5=finalizado, 6=fim)" \
  "$(g "d['colunas']")" "['corte', 'estamparia', 'costura', 'arremate', 'finalizado', 'fim']"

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

# 10. Emaus em aberto continua na coluna do arremate (regressao: comportamento antigo)
check "Emaus aberta continua em mapa.arremate" \
  "$(g "'EMA-ABERTA' in [f['id'] for f in d['resumo']['mapa'].get('arremate', [])]")" "True"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi
