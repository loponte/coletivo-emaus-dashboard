#!/usr/bin/env bash
# Teste do api/op.php (Plano 200): a tela do QR passou a usar a ESTEIRA DA FICHA
# (etapas_da_ficha()/etapa_final(), inc/etapas.php) em vez da lista fixa de 5 etapas e da
# tabela de encarregados fixos. Sem framework: monta config e sqlite sintéticos num tempdir,
# sobe `php -S`, usa `curl` — mesmo espírito de deploy/test-loja-vendas.sh.
#
# Cobre: a esteira de cada marca (Emaús 5 etapas terminando em estoque; Walk 6 terminando em
# envio, com "Pedido finalizado" antes), o rótulo DTF na esteira, o nome livre (a tabela fixa
# de encarregados morreu — "Zezinho" não era o encarregado fixo do Corte), a recusa de etapa
# fora da esteira nas DUAS direções (celular com cache velho mandando 'estoque' numa Walk, ou
# 'envio' numa Emaús), a conclusão só no Envio (não no Pedido finalizado) e a barreira do
# token — a ÚNICA autorização desta API pública.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8172
trap 'for _p in "${SRV_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data"

total=0; falhas=0
check() { # descricao, got, esperado
  total=$((total+1))
  if [ "$2" = "$3" ]; then echo "ok: $1"; else echo "FALHOU: $1 (got='$2' esperado='$3')"; falhas=$((falhas+1)); fi
}

SECRET="segredo-de-teste-200"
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

# Mesmo cálculo do servidor (op_token_ok): substr(hash_hmac('sha256', $id, $secret), 0, 20).
tok() { php -r 'echo substr(hash_hmac("sha256", $argv[1], $argv[2]), 0, 20);' "$1" "$SECRET"; }

# Dispara o db_migrate (cria as tabelas fichas/producao_apontamentos em app.sqlite): um GET
# com TOKEN VÁLIDO para uma ficha que não existe passa por op_token_ok() e chega em db().
curl -s -o /dev/null "http://127.0.0.1:$PORT/api/op.php?action=info&id=bootstrap&t=$(tok bootstrap)"

# Três fichas sintéticas: W (Walk + DTF, usada nas leituras/estoque-fora-da-esteira/conclusão
# no envio), W2 (Walk nova, só para o caso 9 — não pode herdar estado de W) e E (Emaús comum).
sqlite3 "$W/app.sqlite" <<SQL
INSERT INTO fichas (id, cliente, nome, ref, payload, processo, status) VALUES
 ('W',  'Cliente W',  'Ficha Walk',      'REF-W',  '{"brand":"walk","checks":{"dtf":true}}', '{}', 'aberta'),
 ('W2', 'Cliente W2', 'Ficha Walk nova', 'REF-W2', '{"brand":"walk"}',                        '{}', 'aberta'),
 ('E',  'Cliente E',  'Ficha Emaus',     'REF-E',  '{"brand":"emaus"}',                       '{}', 'aberta'),
 -- ficha COM grade (soma 10): a única em que a guarda de "confirmar não conclui
 -- antes da meta" tem efeito. As de cima não têm grade e seguem concluindo na
 -- confirmação — é o contraste que torna os casos 14-16 honestos.
 ('G',  'Cliente G',  'Ficha com grade', 'REF-G',  '{"brand":"emaus","grade":[[4,6,0,0,0,0,0]]}', '{}', 'aberta');
SQL

TW="$(tok W)"; TW2="$(tok W2)"; TE="$(tok E)"; TG="$(tok G)"
J="$W/out.json"
g() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$J" "$1"; }
MSG_RECARREGA='Este setor não existe nesta ficha. Recarregue a página (puxe a tela para baixo) e escaneie de novo.'

# 1. info da ficha Walk: 6 etapas terminando em envio, com "finalizado" imediatamente antes.
curl -s "http://127.0.0.1:$PORT/api/op.php?action=info&id=W&t=$TW" -o "$J"
check "Walk: esteira com 6 etapas terminando em finalizado,envio" \
  "$(g "(len(d['op']['esteira']), d['op']['esteira'][4]['k'], d['op']['esteira'][5]['k'], d['op']['etapa_final'])")" \
  "(6, 'finalizado', 'envio', 'envio')"

# 2. info da ficha Walk com DTF: a chave 'estamparia' é rotulada DTF.
check "Walk+DTF: item 'estamparia' rotulado DTF" \
  "$(g "next(x['label'] for x in d['op']['esteira'] if x['k']=='estamparia')")" \
  "DTF"

# 3. info da ficha Emaús: 5 etapas terminando em estoque.
curl -s "http://127.0.0.1:$PORT/api/op.php?action=info&id=E&t=$TE" -o "$J"
check "Emaus: esteira com 5 etapas terminando em estoque" \
  "$(g "(len(d['op']['esteira']), d['op']['etapa_final'])")" \
  "(5, 'estoque')"

# 4. Nome curto é recusado.
CODE=$(curl -s -o "$J" -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
  -d '{"action":"confirmar","id":"E","t":"'"$TE"'","etapa":"corte","encarregado":"A"}' \
  "http://127.0.0.1:$PORT/api/op.php")
check "nome curto (1 char) -> 422" "$CODE" "422"

# 5. Nome livre é aceito (prova que a tabela fixa de encarregados morreu: "Zezinho" não era
#    o encarregado fixo do Corte).
CODE=$(curl -s -o "$J" -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
  -d '{"action":"confirmar","id":"E","t":"'"$TE"'","etapa":"corte","encarregado":"Zezinho da Silva"}' \
  "http://127.0.0.1:$PORT/api/op.php")
check "nome livre 'Zezinho da Silva' no Corte -> 200 ok + eco do nome" \
  "$CODE|$(g "(d['ok'], d['encarregado'])")" \
  "200|(True, 'Zezinho da Silva')"

# 6. Etapa que não existe na ficha (estoque, numa Walk) é recusada — e a mensagem manda
#    recarregar, não diz "setor inválido" (celular com cache velho mandando etapa antiga).
CODE=$(curl -s -o "$J" -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
  -d '{"action":"confirmar","id":"W","t":"'"$TW"'","etapa":"estoque","encarregado":"Fulano da Silva"}' \
  "http://127.0.0.1:$PORT/api/op.php")
check "Walk: etapa 'estoque' fora da esteira -> 422 com mensagem de recarregar" \
  "$CODE|$(g "d['message']")" \
  "422|$MSG_RECARREGA"

# 7. Etapa que não existe na ficha, na outra direção (envio, numa Emaús) é recusada.
CODE=$(curl -s -o "$J" -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
  -d '{"action":"confirmar","id":"E","t":"'"$TE"'","etapa":"envio","encarregado":"Fulano da Silva"}' \
  "http://127.0.0.1:$PORT/api/op.php")
check "Emaus: etapa 'envio' fora da esteira (outra direcao) -> 422" "$CODE" "422"

# 8. Walk conclui no Envio.
curl -s "http://127.0.0.1:$PORT/api/op.php" -o "$J" -X POST -H 'Content-Type: application/json' \
  -d '{"action":"confirmar","id":"W","t":"'"$TW"'","etapa":"envio","encarregado":"Fulano da Silva"}'
check "Walk confirma 'envio' -> status concluida" "$(g "d['status']")" "concluida"

# 9. Walk NÃO conclui no "Pedido finalizado" (ficha NOVA — não pode herdar o envio do caso 8).
curl -s "http://127.0.0.1:$PORT/api/op.php" -o "$J" -X POST -H 'Content-Type: application/json' \
  -d '{"action":"confirmar","id":"W2","t":"'"$TW2"'","etapa":"finalizado","encarregado":"Fulano da Silva"}'
check "Walk (ficha nova) confirma 'finalizado' -> status continua aberta" "$(g "d['status']")" "aberta"

# 10. Token inválido continua barrando — é a ÚNICA autorização desta API pública.
CODE=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/op.php?action=info&id=E&t=deadbeef")
check "token invalido -> 403" "$CODE" "403"

# --- apontamento POR TAMANHO (2026-08-10): o QR voltou a lançar qtds[7] ---
ap() { # etapa, json de qtds -> grava e deixa a resposta em $J
  curl -s "http://127.0.0.1:$PORT/api/op.php" -o "$J" -X POST -H 'Content-Type: application/json' \
    -d '{"action":"apontar","id":"E","t":"'"$TE"'","etapa":"'"$1"'","encarregado":"Fulano da Silva","linha":0,"qtds":'"$2"'}'
}
# 11. Grava separado por tamanho e devolve `totais` — a tela do QR depende desse campo
#     para a mensagem de sucesso (antes o caminho por tamanho não o devolvia).
# PHP serializa as chaves de tamanho ora como lista, ora como objeto (depende de
# haver buraco na numeração) — o helper lê os dois, igual ao Object.keys da tela.
# `g` roda eval(), então nada de atribuição: TAM é uma expressão que acha a quantidade
# do tamanho C na etapa corte, aceitando lista OU objeto (PHP serializa dos dois jeitos,
# depende de haver buraco na numeração das chaves) — igual ao Object.keys da tela.
TAM="(lambda v:(lambda x,c:(x[c] if isinstance(x,list) else x.get(str(c),0)))((v if isinstance(v,list) else list(v.values()))[0],C))(d['produzido']['corte'])"
ap corte '[5,3,0,0,0,0,0]'
check "apontar por tamanho -> soma no total do setor" "$(g "d['totais']['corte']")" "8"
check "apontar por tamanho -> devolve produzido separado" \
  "$(g "(${TAM//C/0}, ${TAM//C/1})")" "(5, 3)"
# 12. Corrigir pra menos é o jeito de consertar: baixa só o tamanho mexido.
ap corte '[-2,0,0,0,0,0,0]'
check "corrigir pra menos abaixa so o tamanho mexido" \
  "$(g "(${TAM//C/0}, d['totais']['corte'])")" "(3, 6)"
# 13. PISO 0: tirar mais do que existe zera o tamanho, não deixa negativo. O `min` do
#     input não protege — um POST forjado ou um celular com cache velho fura.
ap corte '[-99,0,0,0,0,0,0]'
check "tirar demais zera o tamanho (nao fica negativo)" \
  "$(g "(${TAM//C/0}, d['totais']['corte'])")" "(0, 3)"

# --- confirmar NÃO conclui o setor antes da meta (decisão do operador, 2026-08-13) ---
# Por que existe: a tela chama `confirmar` ANTES de `apontar`. Enquanto o confirmar
# marcava `done` com qualquer quantidade, o avanço automático do plano 226 encontrava a
# etapa já concluída e a guarda de idempotência dele devolvia null — o avanço nunca
# disparava pelo QR, que é o único caminho do chão de fábrica.
cg() { # etapa -> confirma na ficha G e deixa a resposta em $J
  curl -s "http://127.0.0.1:$PORT/api/op.php" -o "$J" -X POST -H 'Content-Type: application/json' \
    -d '{"action":"confirmar","id":"G","t":"'"$TG"'","etapa":"'"$1"'","encarregado":"Fulano da Silva"}'
}
# 14. Sem apontamento nenhum: confirmar registra passagem, mas não fecha o corte.
cg corte
check "grade 10: confirmar sem apontar -> concluiu=false" "$(g "d['concluiu']")" "False"
check "grade 10: confirmar sem apontar -> meta ecoada" "$(g "d['meta']")" "10"
check "grade 10: corte NAO fica done" \
  "$(sqlite3 "$W/app.sqlite" "SELECT COALESCE(json_extract(processo,'\$.corte.done'),'ausente') FROM fichas WHERE id='G'")" "ausente"
# 15. Metade da meta: continua sem concluir — é o caso que o operador descreveu
#     ("apontou 1 de 39 e a ficha saiu do corte").
curl -s "http://127.0.0.1:$PORT/api/op.php" -o /dev/null -X POST -H 'Content-Type: application/json' \
  -d '{"action":"apontar","id":"G","t":"'"$TG"'","etapa":"corte","encarregado":"Fulano da Silva","linha":0,"qtds":[4,1,0,0,0,0,0]}'
cg corte
check "grade 10: 5 de 10 -> concluiu=false" "$(g "d['concluiu']")" "False"
check "grade 10: 5 de 10 -> feito ecoado" "$(g "d['feito']")" "5"
# 16. Batida a meta pelo apontamento, o avanço automático fecha o corte e a
#     confirmação seguinte encontra a etapa já concluída (idempotente).
curl -s "http://127.0.0.1:$PORT/api/op.php" -o "$J" -X POST -H 'Content-Type: application/json' \
  -d '{"action":"apontar","id":"G","t":"'"$TG"'","etapa":"corte","encarregado":"Fulano da Silva","linha":0,"qtds":[0,5,0,0,0,0,0]}'
check "grade 10: 10 de 10 -> avancou_para=estamparia" "$(g "d['avancou_para']")" "estamparia"
cg corte
check "grade 10: confirmar depois do avanco -> concluiu=true" "$(g "d['concluiu']")" "True"
# 17. A etapa FINAL continua concluindo na confirmação, mesmo sem bater a meta —
#     sem esta saída a ficha com grade nunca fecharia.
cg estoque
check "grade 10: etapa final conclui na confirmacao" "$(g "d['status']")" "concluida"

if [ "$falhas" -eq 0 ]; then
  echo "OK: $total/$total"
else
  echo "FALHOU: $falhas de $total checks"
  exit 1
fi
