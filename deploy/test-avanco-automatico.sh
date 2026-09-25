#!/usr/bin/env bash
# Teste de avanca_etapa_se_bateu_meta() (Plano 226): bater a meta de um setor no
# apontamento por QR (api/op.php, action=apontar) avança a ficha para o próximo
# setor, zerado — sem precisar de ninguém marcar `done` à mão.
#
# Modelado em deploy/test-conta-etapa.sh (mesma forja de app.sqlite via o truque
# do webhook/db_migrate). Diferente dele, api/op.php NÃO exige sessão — a
# autorização é o token HMAC do QR (op_token_ok), calculado aqui com o mesmo
# OP_TOKEN_SECRET='t' do config sintético.
#
# Os 9 casos abaixo saem direto da tabela do plano 226 — cada um prova um dos
# riscos listados em "O que pode dar errado":
#   1 meta batida exata            -> avança
#   2 abaixo da meta                -> não avança
#   3 aponta MUITO acima da meta    -> avança só UM setor
#   4 correção pra menos depois     -> não volta
#   5 novo apontamento após avanço  -> idempotente, nada muda
#   6 meta 0 (grade vazia)          -> nunca avança
#   7 etapa final                   -> não tenta avançar p/ etapa inexistente
#   8 ficha Walk                    -> sequência vem de etapas_da_ficha(), não de
#                                       uma lista fixa (senão criaria setor fantasma)
#   9 auditoria                     -> o avanço fica registrado em audit
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8226
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

total=0; falhas=0
check() { # nome, got, esperado
  total=$((total+1))
  if [ "$2" = "$3" ]; then echo "  ok: $1"; else echo "  FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi
}

SECRET=t
cat > "$W/painel-config.php" <<PHP
<?php return [
  'APP_NAME'=>'t','OWNER_EMAIL'=>'t@t.t','OWNER_NAME'=>'t',
  'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
  'CLIENTES_DB_PATH'=>'$W/clientes.sqlite','LOJA_WEBHOOK_TOKEN'=>'t',
  'OP_TOKEN_SECRET'=>'$SECRET','OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php',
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

# Dispara o db_migrate (cria fichas/producao_apontamentos/audit em app.sqlite): o
# audit() do webhook chama db() antes de validar o token — mesmo truque do 153/210.
curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' \
  "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"

# token do QR = mesmo cálculo de op_token_ok() (api/op.php): HMAC-SHA256(id, secret),
# 20 primeiros caracteres.
tok() { php -r 'echo substr(hash_hmac("sha256", $argv[1], $argv[2]), 0, 20);' "$1" "$SECRET"; }

# ---- fichas sintéticas ----
# AA1: Emaús, grade 100, processo vazio                  -> caso 1 (aponta 100 no corte)
# AA2: Emaús, grade 100, processo vazio                  -> caso 2 (aponta 99 no corte)
# AA3: Emaús, grade 100, processo vazio                  -> caso 3 (aponta 300 de uma vez)
# AA4: Emaús, grade 100, corte JÁ done, 100 já apontados -> caso 4 (aponta -10)
# AA5: Emaús, grade 100, corte JÁ done, 100 já apontados -> caso 5 (aponta +100 de novo)
# AA6: Emaús, grade VAZIA                                -> caso 6 (aponta 50 na estamparia)
# AA7: Emaús, grade 100, processo vazio                  -> caso 7 (aponta 100 no estoque, etapa final)
# AA8: Walk,  grade 100, processo vazio                  -> caso 8 (aponta 100 no arremate)
# AA9: Emaús, grade VAZIA, processo vazio                 -> caso 10 (aponta 50 no PRÓPRIO corte —
#      sem guarda, o fallback pro total do corte faria metaTotal=50=feito e avançaria sempre)
sqlite3 "$W/app.sqlite" <<SQL
INSERT INTO fichas (id, cliente, nome, ref, payload, status, processo, prioridade) VALUES
('AA1', 'C1', 'F1', 'R1', '{"grade":[[100]]}', 'aberta', '{}', 3),
('AA2', 'C2', 'F2', 'R2', '{"grade":[[100]]}', 'aberta', '{}', 3),
('AA3', 'C3', 'F3', 'R3', '{"grade":[[100]]}', 'aberta', '{}', 3),
('AA4', 'C4', 'F4', 'R4', '{"grade":[[100]]}', 'aberta', '{"corte":{"done":true,"ts":"x","por":"y"}}', 3),
('AA5', 'C5', 'F5', 'R5', '{"grade":[[100]]}', 'aberta', '{"corte":{"done":true,"ts":"x","por":"y"}}', 3),
('AA6', 'C6', 'F6', 'R6', '{"grade":[]}', 'aberta', '{}', 3),
('AA7', 'C7', 'F7', 'R7', '{"grade":[[100]]}', 'aberta', '{}', 3),
('AA8', 'C8', 'F8', 'R8', '{"brand":"walk","grade":[[100]]}', 'aberta', '{}', 3),
('AA9', 'C9', 'F9', 'R9', '{"grade":[]}', 'aberta', '{}', 3);

INSERT INTO producao_apontamentos (ficha_id, etapa, linha, tamanho, qtd, por, ts, dia) VALUES
('AA4', 'corte', 0, -1, 100, 't@t.t', '2026-01-01T10:00:00+00:00', '2026-01-01'),
('AA5', 'corte', 0, -1, 100, 't@t.t', '2026-01-01T10:00:00+00:00', '2026-01-01');
SQL

# eval() aqui só roda expressões que ESTE script escreve (hardcoded abaixo), nunca
# dado vindo da resposta JSON — mesmo padrão de deploy/test-conta-etapa.sh.
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }
processo() { sqlite3 "$W/app.sqlite" "SELECT processo FROM fichas WHERE id='$1'"; }

apontar() { # id, etapa, qtd -> grava resposta em $W/r.json
  local id="$1" etapa="$2" qtd="$3"
  curl -s -X POST -d "{\"action\":\"apontar\",\"id\":\"$id\",\"t\":\"$(tok "$id")\",\"etapa\":\"$etapa\",\"encarregado\":\"Fulano\",\"qtd\":$qtd}" \
    "http://127.0.0.1:$PORT/api/op.php" -o "$W/r.json"
}

# ---- caso 1: meta 100, aponta 100 -> avança para estamparia, corte.done=true ----
apontar AA1 corte 100
check "caso 1: aponta 100/100 no corte -> avancou_para=estamparia" "$(g "$W/r.json" "d['avancou_para']")" "estamparia"
check "caso 1: corte.done=true depois do avanco" "$(processo AA1 | python3 -c 'import json,sys; print(json.load(sys.stdin)["corte"]["done"])')" "True"

# ---- caso 2: meta 100, aponta 99 -> não avança ----
apontar AA2 corte 99
check "caso 2: aponta 99/100 no corte -> nao avanca" "$(g "$W/r.json" "d['avancou_para']")" "None"

# ---- caso 3: meta 100, aponta 300 de uma vez -> avança UM setor só ----
apontar AA3 corte 300
check "caso 3: aponta 300/100 de uma vez -> avanca so ate estamparia" "$(g "$W/r.json" "d['avancou_para']")" "estamparia"
check "caso 3: nao pula pra costura (so 1 setor)" "$(processo AA3 | python3 -c 'import json,sys; print("costura" in json.load(sys.stdin))')" "False"

# ---- caso 4: já avançou (corte.done=true, 100 apontados); lança -10 -> não volta ----
apontar AA4 corte -10
check "caso 4: -10 depois de avancado -> nao re-avanca" "$(g "$W/r.json" "d['avancou_para']")" "None"
check "caso 4: corte.done continua true (nao volta)" "$(processo AA4 | python3 -c 'import json,sys; print(json.load(sys.stdin)["corte"]["done"])')" "True"

# ---- caso 5: já avançou; aponta +100 de novo no corte -> idempotente, nada muda ----
apontar AA5 corte 100
check "caso 5: +100 de novo na etapa ja concluida -> idempotente" "$(g "$W/r.json" "d['avancou_para']")" "None"
check "caso 5: processo nao ganhou entrada para estamparia" "$(processo AA5 | python3 -c 'import json,sys; print("estamparia" in json.load(sys.stdin))')" "False"

# ---- caso 6: meta 0 (grade vazia) -> nunca avança, mesmo etapa != corte ----
apontar AA6 estamparia 50
check "caso 6: grade vazia (meta=0) -> nao avanca" "$(g "$W/r.json" "d['avancou_para']")" "None"

# ---- caso 7: bate a meta na etapa FINAL (Emaús: estoque) -> não tenta avançar ----
apontar AA7 estoque 100
check "caso 7: meta batida na etapa final -> nao tenta proxima" "$(g "$W/r.json" "d['avancou_para']")" "None"
check "caso 7: nao marca done via apontamento (so a acao confirmar marca)" "$(processo AA7 | python3 -c 'import json,sys; print(json.load(sys.stdin).get("estoque",{}).get("done", False))')" "False"

# ---- caso 8: ficha Walk — sequência vem de etapas_da_ficha(), não de lista fixa ----
# Se o código usasse a constante fixa (que tem 'estoque'), a Walk pularia para um
# setor que ela não tem. A sequência certa da Walk é ...arremate, finalizado, envio.
apontar AA8 arremate 100
check "caso 8: Walk bate meta no arremate -> avanca p/ finalizado (nao estoque)" "$(g "$W/r.json" "d['avancou_para']")" "finalizado"

# ---- caso 10: ficha SEM grade, aponta no PRÓPRIO corte -> NÃO avança ----
# Achado do próprio plano 226: sem guarda, meta_total_da_ficha() cai no fallback pro
# total já cortado — e como o apontamento acabou de gravar ESSE total, feito==meta
# sempre, e o corte "bateria a meta" no 1º lançamento (1 peça ou 500). Ficha sem grade
# não tem meta declarada; quem decide que o setor acabou é a pessoa, à mão.
apontar AA9 corte 50
check "caso 10: sem grade, aponta 50 no corte -> nao avanca" "$(g "$W/r.json" "d['avancou_para']")" "None"
check "caso 10: corte.done continua ausente" "$(processo AA9 | python3 -c 'import json,sys; print(json.load(sys.stdin).get("corte",{}).get("done", False))')" "False"
# confirma que o caminho normal (COM grade) continua avançando — já é o caso 1 acima.
check "caso 10: caminho normal (AA1, grade 100/100) continua avancando" "$(processo AA1 | python3 -c 'import json,sys; print(json.load(sys.stdin)["corte"]["done"])')" "True"

# ---- caso 9: o avanço fica registrado em audit ----
N="$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='op_avanco_auto' AND detail LIKE 'AA1 corte -> estamparia%'")"
check "caso 9: avanco de AA1 registrado em audit(op_avanco_auto)" "$N" "1"

# ===================== Plano 228: o CAMINHO MANUAL também avança =====================
# Até aqui todo caso passou por api/op.php — os dois caminhos do QR. O ajuste manual da
# Ficha Técnica (api/ficha.php action=ajustar) gravava os apontamentos e NÃO avançava:
# a peça era contada, a meta batida, e o card não saía da coluna no Kanban.
# Precisa de sessão admin + csrf (a rota é admin/analitico), receita do test-tamanhos-16.
UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin' LIMIT 1")"
CSRF="csrf-plano228"; NOW="$(date +%s)"
printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:%s:"%s";' "$UID_ADMIN" "$NOW" "$NOW" "${#CSRF}" "$CSRF" \
  > "$W/sessions/sess_t228"

ajustar() { # id, etapa, ajustes(json) -> grava resposta em $W/r.json
  curl -s -o "$W/r.json" -X POST -b "PAINELSID=t228" -H 'Content-Type: application/json' \
    -d '{"action":"ajustar","csrf":"'"$CSRF"'","id":"'"$1"'","etapa":"'"$2"'","ajustes":'"$3"'}' \
    "http://127.0.0.1:$PORT/api/ficha.php"
}

# MA1 grade 100, vazia          -> ajuste manual de 100 no corte DEVE avançar
# MA2 grade 100, vazia          -> ajuste manual de 99 NÃO avança (fronteira)
# MA3 grade VAZIA               -> sem meta declarada, nunca avança
# MA4 grade 100, corte JÁ done  -> idempotência: não re-avança
# MA5 grade 100, vazia          -> etapa FINAL não avança (quem conclui é status_da_ficha)
sqlite3 "$W/app.sqlite" <<SQL
INSERT INTO fichas (id, cliente, nome, ref, payload, status, processo, prioridade) VALUES
('MA1','CM1','FM1','RM1','{"grade":[[100]]}','aberta','{}',3),
('MA2','CM2','FM2','RM2','{"grade":[[100]]}','aberta','{}',3),
('MA3','CM3','FM3','RM3','{"grade":[]}','aberta','{}',3),
('MA4','CM4','FM4','RM4','{"grade":[[100]]}','aberta','{"corte":{"done":true,"ts":"x","por":"y"}}',3),
('MA5','CM5','FM5','RM5','{"grade":[[100]]}','aberta','{}',3);
INSERT INTO producao_apontamentos (ficha_id, etapa, linha, tamanho, qtd, por, ts, dia) VALUES
('MA4','corte',0,-1,100,'t@t.t','2026-01-01T10:00:00+00:00','2026-01-01');
SQL

# caso 11: o caso do operador — ajusta 100 de 100 na mão e a ficha TEM de mudar de coluna
ajustar MA1 corte '{"-1":100}'
check "caso 11: ajuste manual 100/100 no corte -> avancou_para=estamparia" "$(g "$W/r.json" "d['avancou_para']")" "estamparia"
check "caso 11: corte.done=true (o card sai da coluna Corte)" \
  "$(processo MA1 | python3 -c 'import json,sys; print(json.load(sys.stdin)["corte"]["done"])')" "True"
# ZERAR: a próxima etapa nasce SEM entrada em processo — é isso que faz a Estamparia
# começar do zero e ter de refazer as 100 peças que o Corte terminou.
check "caso 11: ZERA — estamparia nasce sem entrada em processo (comeca do zero)" \
  "$(processo MA1 | python3 -c 'import json,sys; print("estamparia" in json.load(sys.stdin))')" "False"
check "caso 11: estamparia tem 0 apontamento (contagem do setor seguinte zerada)" \
  "$(sqlite3 "$W/app.sqlite" "SELECT COALESCE(SUM(qtd),0) FROM producao_apontamentos WHERE ficha_id='MA1' AND etapa='estamparia'")" "0"
check "caso 11: avanco registrado em audit(ficha_avanco_auto)" \
  "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='ficha_avanco_auto' AND detail LIKE 'MA1 corte -> estamparia%'")" "1"

# caso 12: fronteira — 99 de 100 não avança (prova que o corte é a meta, não "houve ajuste")
ajustar MA2 corte '{"-1":99}'
check "caso 12: ajuste manual 99/100 -> nao avanca" "$(g "$W/r.json" "d['avancou_para']")" "None"
check "caso 12: corte.done continua ausente" \
  "$(processo MA2 | python3 -c 'import json,sys; print(json.load(sys.stdin).get("corte",{}).get("done", False))')" "False"

# caso 13: ficha SEM grade não tem meta declarada — o fallback faria meta=feito e
# avançaria sempre. Mesma guarda do caso 10, agora pelo caminho manual.
ajustar MA3 corte '{"-1":50}'
check "caso 13: sem grade, ajuste manual nao avanca" "$(g "$W/r.json" "d['avancou_para']")" "None"

# caso 14: idempotência — etapa já concluída não re-avança
ajustar MA4 corte '{"-1":50}'
check "caso 14: corte ja done -> ajuste manual nao re-avanca" "$(g "$W/r.json" "d['avancou_para']")" "None"

# caso 15: etapa final não avança para lugar nenhum (quem conclui é status_da_ficha)
ajustar MA5 estoque '{"-1":100}'
check "caso 15: etapa final -> ajuste manual nao tenta proxima" "$(g "$W/r.json" "d['avancou_para']")" "None"

# caso 16: o caminho do QR continua funcionando igual depois do refactor de
# op_produzido/op_totais para inc/etapas.php — AA1 é o caso 1 lá de cima.
check "caso 16: refactor nao quebrou o caminho do QR (AA1 segue avancado)" \
  "$(processo AA1 | python3 -c 'import json,sys; print(json.load(sys.stdin)["corte"]["done"])')" "True"

if [ "$falhas" = 0 ]; then echo "OK: $total/$total"; else echo "FALHOU: $falhas de $total checks"; exit 1; fi

# PROVA POR MUTAÇÃO (rode à mão) — Plano 228, em web/api/ficha.php, ação `ajustar`:
#
#  A) [FEITA nesta sessão] Descarte o retorno do avanço — troque
#     `$avancouPara = avanca_etapa_se_bateu_meta($processo,` por
#     `$avancouPara = null; avanca_etapa_se_bateu_meta($processo,`:
#     EXATAMENTE 3 checks do caso 11 têm de falhar, e são estes:
#       · "avancou_para=estamparia"                  got='None'
#       · "corte.done=true (o card sai da coluna)"   got='' (a chave nem existe)
#       · "avanco registrado em audit"               got='0'
#     É o estado exato em que o operador encontrou o painel em 2026-08-13 ("o kanban
#     ainda não está mudando a posição").
#     ⚠️ Os outros DOIS checks do caso 11 (os de ZERAR) continuam VERDES nesta mutação,
#     e isso é esperado, não falha do teste: sem avanço nenhum, a estamparia também
#     nasce sem entrada e com 0 apontamento. Eles não provam o avanço — provam que o
#     avanço não semeia a etapa seguinte. Quem prova o avanço são os 3 acima.
#     Os casos 12 a 15 também seguem verdes, porque todos esperam "não avança": eles
#     são o contrapeso, provam que a correção não avança DEMAIS.
#
#  B) Troque `$totais[$etapa] ?? 0` por `$aplicados`:
#     o caso 14 TEM de falhar. `$aplicados` conta quantos tamanhos foram tocados nesta
#     requisição, não quanto o setor tem no total — um ajuste de +1 numa etapa que já
#     tinha 100 passaria a ser lido como "1 peça", e a meta nunca fecharia pelo total.
#
#  C) Em inc/etapas.php, remova a linha `if (!ficha_tem_grade($payload)) return null;`:
#     o caso 13 TEM de falhar. Sem grade o metaTotal cai no fallback "o que já foi
#     feito", então feito >= meta é sempre verdadeiro e QUALQUER ajuste avançaria a
#     ficha — inclusive um de 1 peça.
