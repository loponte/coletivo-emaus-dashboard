#!/usr/bin/env bash
# Plano 272 (frente 3) — ações do Bling em Clientes & Vendas: api/pedido_acoes.php contra um
# Bling FALSO. O que este teste prova (HTTP de ponta a ponta, não string em arquivo):
#  1. portões: sem sessão 401, membro 403, CSRF errado 403, ação desconhecida 400;
#  2. gerar NF-e pelo NÚMERO da tela resolve o id do Bling pelo espelho, POSTa no path certo,
#     devolve a nota e RE-SINCRONIZA a situação do pedido no espelho;
#  3. estornar estoque responde 204 SEM corpo e mesmo assim é sucesso (bling_post exigiria
#     `data` — é o motivo de bling_request existir);
#  4. mudar situação: id fora da lista → 400; válido → PATCH no path com o id;
#  5. linha magra sem bling_id resolve pelo GET ?numero=; id que o Bling não conhece → 502;
#  6. editar cliente: só id do Bling (>900000000), valida e-mail, faz PUT com o cadastro
#     INTEIRO (preserva tipo/endereço que a tela não mostra) e atualiza o espelho.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${ACOES_PORT:-8272}"; BLING_PORT="${ACOES_BLING_PORT:-8273}"
for pt in "$PORT" "$BLING_PORT"; do
  if (echo >/dev/tcp/127.0.0.1/"$pt") 2>/dev/null; then echo "porta $pt ocupada — use ACOES_PORT/ACOES_BLING_PORT"; exit 1; fi
done
trap 'kill "${SRV_PID:-0}" "${BLING_PID:-0}" 2>/dev/null || true; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/bling"
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }
jv() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2" 2>/dev/null || echo ERR; }

cat > "$W/painel-config.php" <<PHP
<?php return [
 'APP_NAME'=>'t','OWNER_EMAIL'=>'admin@teste.local','OWNER_NAME'=>'Admin Teste',
 'DB_PATH'=>'$W/app.sqlite','DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W',
 'CLIENTES_DB_PATH'=>'$W/clientes.sqlite','LOJA_WEBHOOK_TOKEN'=>'t','OP_TOKEN_SECRET'=>'t',
 'OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php','SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,
 'SESSION_ABSOLUTE'=>86400,'SESSION_PATH'=>'$W/sessions','OTP_PEPPER'=>'p','OTP_TTL'=>600,
 'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'',
 'GOOGLE_CLIENT_ID'=>'x','MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
 'BLING_CLIENT_ID'=>'cid','BLING_CLIENT_SECRET'=>'secret','BLING_API_BASE'=>'http://127.0.0.1:$BLING_PORT',
 'BLING_TOKEN_PATH'=>'$W/bling_token.json','BLING_LOJA_ID'=>203136992,'BLING_THROTTLE_S'=>0.001,
 'BLING_VENDEDORES'=>['15596476923'=>'Larissa Cardozo']
];
PHP
printf '%s' '{"access_token":"tok","refresh_token":"ref","expires_in":21600,"obtido_em":9999999999}' > "$W/bling_token.json"

sqlite3 "$W/clientes.sqlite" <<'SQL'
CREATE TABLE clientes(id INTEGER PRIMARY KEY,email TEXT,nome TEXT,tipo TEXT,cpf TEXT,cnpj TEXT,
 razao_social TEXT,telefone TEXT,cidade TEXT,estado TEXT,cep TEXT,bairro TEXT,endereco TEXT,
 data_nascimento TEXT,data_criacao TEXT,ativo INTEGER,situacao TEXT,origem TEXT,updated_at TEXT);
CREATE TABLE pedidos(numero TEXT PRIMARY KEY,cliente_id INTEGER,data_criacao TEXT,situacao TEXT,
 cancelado INTEGER NOT NULL DEFAULT 0,forma_pagamento TEXT,forma_envio TEXT,valor_subtotal REAL,
 valor_envio REAL,valor_desconto REAL,valor_total REAL,cep TEXT,cidade TEXT,estado TEXT,cupom TEXT,
 utm_campaign TEXT,rastreamento TEXT,origem TEXT NOT NULL DEFAULT 'seed',updated_at TEXT,webhook_em TEXT,vendedor TEXT);
CREATE TABLE pedido_itens(id INTEGER PRIMARY KEY AUTOINCREMENT,pedido_numero TEXT,sku TEXT,
 nome_produto TEXT,quantidade REAL,preco_venda REAL,preco_subtotal REAL,produto_id INTEGER);
INSERT INTO clientes(id,nome,email,telefone,origem) VALUES (900000777,'Maria Venda','maria@x.com','11999990000','bling'),(42,'Cliente Site',NULL,NULL,'seed');
INSERT INTO pedidos(numero,cliente_id,data_criacao,situacao,valor_total,origem) VALUES ('B64999',900000777,'2026-08-28','Em aberto',94.82,'bling'),('B64000',900000777,'2026-08-01','Em aberto',10,'bling');
SQL
PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db(); require $argv[2]; _migrar_banco(clientes_db());' "$WEB/inc/bootstrap.php" "$WEB/inc/clientes_db.php"
sqlite3 "$W/clientes.sqlite" "UPDATE pedidos SET bling_id=8001 WHERE numero='B64999'"   # B64000 fica SEM bling_id (linha magra)
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('vend@teste.local','Larissa','vendedor',1),('membro@teste.local','Membro','membro',1)"
mk_session(){ local now; now="$(date +%s)"; printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf272";' "$2" "$now" "$now" > "$1"; }
mk_session "$W/sessions/sess_admin272" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin'")"
mk_session "$W/sessions/sess_vend272"  "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='vendedor'")"
mk_session "$W/sessions/sess_membro272" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='membro'")"

cat > "$W/bling/router.php" <<'PHP'
<?php
header('Content-Type: application/json');
if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'Bearer tok') { http_response_code(401); exit('{}'); }
$w=getenv('ACOES_W'); $path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH); $m=$_SERVER['REQUEST_METHOD'];
function out($d,$s=200){http_response_code($s);if($d===null)exit;exit(json_encode($d));}
file_put_contents("$w/bling/log.txt","$m $path\n",FILE_APPEND);
if($m==='GET'&&$path==='/situacoes/modulos')out(['data'=>[['id'=>98310,'nome'=>'Vendas']]]);
if($m==='GET'&&$path==='/situacoes/modulos/98310')out(['data'=>[['id'=>6,'nome'=>'Em aberto'],['id'=>779387,'nome'=>'Pago']]]);
if($m==='GET'&&$path==='/formas-pagamentos')out(['data'=>[]]);
if($m==='GET'&&$path==='/vendedores')out(['data'=>[]]);
if($m==='GET'&&$path==='/pedidos/vendas'){$n=(int)($_GET['numero']??0);out(['data'=>$n===64000?[['id'=>8000,'numero'=>64000]]:[]]);}
if($m==='GET'&&preg_match('#^/pedidos/vendas/(\d+)$#',$path,$x)){$id=(int)$x[1];if(!in_array($id,[8000,8001],true))out(['error'=>['description'=>'nao existe']],404);
  $sit=is_file("$w/bling/sit-$id")?(int)file_get_contents("$w/bling/sit-$id"):6;
  out(['data'=>['id'=>$id,'numero'=>$id===8001?64999:64000,'data'=>'2026-08-28','contato'=>['id'=>777,'nome'=>'Maria Venda'],
   'itens'=>[['codigo'=>'ABC','descricao'=>'Camiseta','quantidade'=>1,'valor'=>94.82]],'situacao'=>['id'=>$sit,'valor'=>$sit===779387?'Pago':'Em aberto'],'vendedor'=>['id'=>15596476923],'total'=>94.82]]);}
if($m==='POST'&&preg_match('#^/pedidos/vendas/(\d+)/(gerar-nfe|gerar-nfce|estornar-estoque)$#',$path,$x)){
  if((int)$x[1]===9999)out(['error'=>['description'=>'Pedido não encontrado']],404);
  if($x[2]==='estornar-estoque')out(null,204);
  file_put_contents("$w/bling/sit-{$x[1]}",'779387');   // gerar nota marca como pago (o que o re-sync tem de enxergar)
  out(['data'=>['id'=>555,'numero'=>1234]],201);}
if($m==='PATCH'&&preg_match('#^/pedidos/vendas/(\d+)/situacoes/(\d+)$#',$path,$x)){file_put_contents("$w/bling/sit-{$x[1]}",$x[2]);out(null,204);}
if($m==='GET'&&$path==='/contatos/777')out(['data'=>['id'=>777,'nome'=>'Maria Venda','situacao'=>'A','tipo'=>'F','numeroDocumento'=>'','email'=>'maria@x.com','celular'=>'11999990000','telefone'=>'11999990000',
  'endereco'=>['geral'=>['cep'=>'01001000','uf'=>'SP']],'vendedor'=>['id'=>15596476923]]]);
if($m==='PUT'&&$path==='/contatos/777'){file_put_contents("$w/bling/put-contato.json",file_get_contents('php://input'));out(null,204);}
out(['error'=>['description'=>'rota desconhecida']],404);
PHP
ACOES_W="$W" php -S "127.0.0.1:$BLING_PORT" -t "$W/bling" "$W/bling/router.php" >>"$W/srv.log" 2>&1 & BLING_PID=$!
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" >>"$W/srv.log" 2>&1 & SRV_PID=$!
for pt in "$PORT" "$BLING_PORT"; do for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$pt) 2>/dev/null; then break; fi; sleep .1; done; done

BASE="http://127.0.0.1:$PORT/api/pedido_acoes.php"; J="$W/resp.json"
post(){ local json="$1" cookie="${2:-PAINELSID=admin272}"; curl -s -o "$J" -w '%{http_code}' -b "$cookie" -H 'Content-Type: application/json' --data-binary "$json" "$BASE"; }
get(){ curl -s -o "$J" -w '%{http_code}' -b "${2:-PAINELSID=admin272}" "$1"; }

echo "-- portões"
check 'sem sessão -> 401'        "$(curl -s -o "$J" -w '%{http_code}' -H 'Content-Type: application/json' -d '{"action":"nfe"}' "$BASE")" 401
check 'membro -> 403'            "$(post '{"action":"nfe","numero":"B64999","csrf":"csrf272"}' PAINELSID=membro272)" 403
check 'csrf errado -> 403'       "$(post '{"action":"nfe","numero":"B64999","csrf":"x"}')" 403
check 'ação desconhecida -> 400' "$(post '{"action":"clonar","numero":"B64999","csrf":"csrf272"}')" 400
get "$BASE?ref=1" PAINELSID=vend272 >/dev/null; check 'ref lista situações'      "$(jv "$J" "d['situacoes'][1]['nome']")" Pago

echo "-- gerar NF-e pelo número (bling_id no espelho) + re-sync"
check 'vendedor pode: 200'       "$(post '{"action":"nfe","numero":"B64999","csrf":"csrf272"}' PAINELSID=vend272)" 200
check 'nota devolvida'           "$(jv "$J" "d['nota']['numero']")" 1234
check 'POST no path certo'       "$(grep -c '^POST /pedidos/vendas/8001/gerar-nfe$' "$W/bling/log.txt")" 1
check 'situação re-sincronizada na resposta' "$(jv "$J" "d['pedido']['situacao']")" Pago
check 'situação re-sincronizada no espelho'  "$(sqlite3 "$W/clientes.sqlite" "SELECT situacao FROM pedidos WHERE numero='B64999'")" Pago
check 'audit gravou'             "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='bling_pedido_nfe'")" 1

echo "-- estornar estoque: 204 sem corpo é sucesso"
check 'estornar -> 200'          "$(post '{"action":"estornar_estoque","numero":"64999","csrf":"csrf272"}')" 200
check 'ok true'                  "$(jv "$J" "d['ok']")" True
check 'POST estornar no Bling'   "$(grep -c '^POST /pedidos/vendas/8001/estornar-estoque$' "$W/bling/log.txt")" 1

echo "-- mudar situação"
check 'id fora da lista -> 400'  "$(post '{"action":"situacao","numero":"B64999","situacao_id":12,"csrf":"csrf272"}')" 400
check 'nenhum PATCH foi enviado' "$(grep -c '^PATCH' "$W/bling/log.txt" || true)" 0
check 'id válido -> 200'         "$(post '{"action":"situacao","numero":"B64999","situacao_id":6,"csrf":"csrf272"}')" 200
check 'PATCH no path com o id'   "$(grep -c '^PATCH /pedidos/vendas/8001/situacoes/6$' "$W/bling/log.txt")" 1
check 'espelho volta a Em aberto' "$(sqlite3 "$W/clientes.sqlite" "SELECT situacao FROM pedidos WHERE numero='B64999'")" "Em aberto"

echo "-- resolução do id"
check 'linha magra sem bling_id resolve por ?numero=' "$(post '{"action":"nfce","numero":"B64000","csrf":"csrf272"}')" 200
check 'POST no id resolvido (8000)' "$(grep -c '^POST /pedidos/vendas/8000/gerar-nfce$' "$W/bling/log.txt")" 1
check 'espelho aprendeu o bling_id' "$(sqlite3 "$W/clientes.sqlite" "SELECT bling_id FROM pedidos WHERE numero='B64000'")" 8000
check 'número que o Bling não tem -> 404' "$(post '{"action":"nfe","numero":"B1","csrf":"csrf272"}')" 404
check 'bling_id que o Bling recusa -> 502' "$(post '{"action":"nfe","bling_id":9999,"csrf":"csrf272"}')" 502
check 'mensagem do Bling repassada'  "$(jv "$J" "d['message']")" "Pedido não encontrado"

echo "-- editar cliente"
check 'cliente do site -> 400'   "$(post '{"action":"editar_cliente","cliente_id":42,"nome":"X","csrf":"csrf272"}')" 400
check 'e-mail inválido -> 400'   "$(post '{"action":"editar_cliente","cliente_id":900000777,"nome":"Maria","email":"nao-e-email","csrf":"csrf272"}')" 400
check 'nome vazio -> 400'        "$(post '{"action":"editar_cliente","cliente_id":900000777,"nome":" ","csrf":"csrf272"}')" 400
check 'nenhum PUT ainda'         "$([ -f "$W/bling/put-contato.json" ] && echo sim || echo nao)" nao
check 'edição válida -> 200'     "$(post '{"action":"editar_cliente","cliente_id":900000777,"nome":"Maria da Venda","telefone":"(11) 98888-7777","email":"nova@x.com","cpf":"123.456.789-01","csrf":"csrf272"}')" 200
check 'PUT com nome novo'        "$(jv "$W/bling/put-contato.json" "d['nome']")" "Maria da Venda"
check 'PUT normalizou telefone'  "$(jv "$W/bling/put-contato.json" "d['celular']")" 11988887777
check 'PUT preservou tipo (obrigatório)' "$(jv "$W/bling/put-contato.json" "d['tipo']")" F
check 'PUT preservou endereço que a tela não mostra' "$(jv "$W/bling/put-contato.json" "d['endereco']['geral']['uf']")" SP
check 'espelho atualizado'       "$(sqlite3 "$W/clientes.sqlite" "SELECT nome||'|'||email||'|'||telefone||'|'||cpf FROM clientes WHERE id=900000777")" "Maria da Venda|nova@x.com|11988887777|12345678901"
check 'resposta traz o cliente'  "$(jv "$J" "d['cliente']['nome']")" "Maria da Venda"

echo; if [ "$falhas" -eq 0 ]; then echo "PASS"; else echo "FALHAS: $falhas"; exit 1; fi
