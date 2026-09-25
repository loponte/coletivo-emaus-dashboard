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
# Plano 275 (ficha completa + mudar o pedido), contra uma Loja Integrada FALSA (3º php -S,
# LOJA_API_BASE) e o mesmo Bling falso:
#  7. GET api/clientes.php?detalhe_pedido=: 401 sem sessão, 403 para papel sem Clientes & Vendas
#     (`ficha` — `membro` é alias legado de `midia`, que VÊ a página), site com receita traz
#     valores.total e entrega.cidade, papel sem receita (midia) traz valores zerados e CPF
#     mascarado, Bling traz parcelas com nome da forma e vendedor, LI fora → motivo indisponivel;
#  8. li_situacao: código fora de GET /v1/situacao/ → 400 sem PUT; válido → PUT {codigo} e espelho;
#  9. li_rastreio: envio_id que não é do pedido → 400 sem PUT; válido → PUT e rastreamento no espelho;
# 10. editar (Bling): PUT com o pedido INTEIRO — preserva parcelas/contato/loja do GET, sem `total`;
#     pedido com notaFiscal.id → só rastreio/observações; vendedor fora da lista → 400.
# Plano 278 (pedido do SITE no mesmo padrão do OFF), sobre a CÓPIA dele no Bling:
# 11. a ficha do site traz `bling.id`/`bling.numero` da cópia achada por `numerosLojas[]` — e a
#     query sai com a chave LITERAL `numerosLojas%5B%5D=`, sem índice;
# 12. situação/NF-e/editar aceitam o número do site: resolvem a cópia, gravam `bling_id` na
#     PRÓPRIA linha do site e NÃO criam linha `B<n>` no espelho (COUNT(*) não muda);
# 13. pedido do site que o Bling ainda não tem → 404 "ainda não chegou"; a ficha dele sai com
#     `bling` null (o Bling não derruba a LI); li_situacao continua funcionando no mesmo pedido.
# Plano 276 (balcão × link de pagamento por EVIDÊNCIA DE ENVIO):
# 14. action=reparar_envio: portões (membro 403, sem csrf 403); vendedor esvazia a fila
#     (feitos ≥ 1) e grava envio=1 no pedido que o Bling diz ter volume com rastreio;
#     linha SEM bling_id não entra na fila (fica NULL para sempre, e não trava a rodada);
#     segunda chamada não acha mais nada (feitos=0).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${ACOES_PORT:-8272}"; BLING_PORT="${ACOES_BLING_PORT:-8273}"; LI_PORT="${ACOES_LI_PORT:-8274}"
for pt in "$PORT" "$BLING_PORT" "$LI_PORT"; do
  if (echo >/dev/tcp/127.0.0.1/"$pt") 2>/dev/null; then echo "porta $pt ocupada — use ACOES_PORT/ACOES_BLING_PORT/ACOES_LI_PORT"; exit 1; fi
done
trap 'for _p in "${SRV_PID:-}" "${BLING_PID:-}" "${LI_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/bling" "$W/li"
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
 'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,'LOJA_API_KEY'=>'k','LOJA_APP_KEY'=>'a',
 'LOJA_API_BASE'=>'http://127.0.0.1:$LI_PORT/v1',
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
INSERT INTO pedidos(numero,cliente_id,data_criacao,situacao,valor_total,origem) VALUES ('B64999',900000777,'2026-08-28','Em aberto',94.82,'bling'),('B64000',900000777,'2026-08-01','Em aberto',10,'bling'),
 ('B64998',900000777,'2026-08-02','Em aberto',50,'bling'),('B64004',900000777,'2026-08-03','Cancelado',50,'bling'),('72156',42,'2026-09-09','Pedido Pago',199.15,'seed'),('72157',42,'2026-09-08','Pedido Pago',10,'seed'),
 -- Plano 278: pedidos do SITE (cliente 42, id < 900000000). 65105 tem cópia no Bling falso; 65106 não tem.
 ('65105',42,'2026-09-10','Pedido Pago',179.80,'li'),('65106',42,'2026-09-10','Pedido Pago',50,'webhook');
SQL
PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db(); require $argv[2]; _migrar_banco(clientes_db());' "$WEB/inc/bootstrap.php" "$WEB/inc/clientes_db.php"
sqlite3 "$W/app.sqlite" "INSERT INTO bling_produtos(id,codigo,nome,busca,preco,situacao,formato) VALUES(44,'NOVO','Produto Novo','produto novo',15,'A','S')"
sqlite3 "$W/clientes.sqlite" "UPDATE pedidos SET bling_id=8001 WHERE numero='B64999'; UPDATE pedidos SET bling_id=8002 WHERE numero='B64998'; UPDATE pedidos SET bling_id=8004 WHERE numero='B64004'"   # B64000 fica SEM bling_id (linha magra)
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('vend@teste.local','Larissa','vendedor',1),('membro@teste.local','Membro','membro',1),('ficha@teste.local','Ficha','ficha',1)"
mk_session(){ local now; now="$(date +%s)"; printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf272";' "$2" "$now" "$now" > "$1"; }
mk_session "$W/sessions/sess_admin272" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin'")"
mk_session "$W/sessions/sess_vend272"  "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='vendedor'")"
mk_session "$W/sessions/sess_membro272" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='membro'")"
mk_session "$W/sessions/sess_ficha272" "$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='ficha'")"

cat > "$W/bling/router.php" <<'PHP'
<?php
header('Content-Type: application/json');
if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'Bearer tok') { http_response_code(401); exit('{}'); }
$w=getenv('ACOES_W'); $path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH); $m=$_SERVER['REQUEST_METHOD'];
function out($d,$s=200){http_response_code($s);if($d===null)exit;exit(json_encode($d));}
file_put_contents("$w/bling/log.txt","$m $path\n",FILE_APPEND);
if($m==='GET'&&$path==='/situacoes/modulos')out(['data'=>[['id'=>98310,'nome'=>'Vendas']]]);
if($m==='GET'&&$path==='/situacoes/modulos/98310')out(['data'=>[['id'=>6,'nome'=>'Em aberto'],['id'=>779387,'nome'=>'Pago']]]);
if($m==='GET'&&$path==='/formas-pagamentos')out(['data'=>[['id'=>1,'descricao'=>'C6 PIX']]]);
if($m==='GET'&&$path==='/vendedores')out(['data'=>[['id'=>15596476923,'contato'=>['nome'=>'Larissa Cardozo']]]]);
if($m==='GET'&&$path==='/pedidos/vendas'){
  file_put_contents("$w/bling/qs-vendas.txt",($_SERVER['QUERY_STRING']??'')."\n",FILE_APPEND);   // Plano 278: a query CRUA, para provar a serialização
  $nl=$_GET['numerosLojas']??null; if(is_array($nl))$nl=(string)($nl[0]??'');
  if($nl!==null&&$nl!=='')out(['data'=>((string)$nl==='65105')?[['id'=>26999000001,'numero'=>65105,'situacao'=>['id'=>9]]]:[]]);
  $n=(int)($_GET['numero']??0);out(['data'=>$n===64000?[['id'=>8000,'numero'=>64000]]:[]]);}
if($m==='GET'&&preg_match('#^/pedidos/vendas/(\d+)$#',$path,$x)){$id=(int)$x[1];if(!in_array($id,[8000,8001,8002,8004,26999000001],true))out(['error'=>['description'=>'nao existe']],404);
  $sit=is_file("$w/bling/sit-$id")?(int)file_get_contents("$w/bling/sit-$id"):($id===26999000001?9:($id===8004?12:6));
  // Plano 275: detalhe COMPLETO (parcelas, transporte, loja, observações) — 8002 tem nota emitida
  // Plano 278: 26999000001 é a CÓPIA no Bling do pedido 65105 do site (numeroLoja preenchido, sem nota)
  $nums=[8000=>64000,8001=>64999,8002=>64998,8004=>64004,26999000001=>65105];
  out(['data'=>['id'=>$id,'numero'=>$nums[$id],'data'=>'2026-08-28','dataPrevista'=>'2026-09-05','contato'=>['id'=>777,'nome'=>'Maria Venda','numeroDocumento'=>'12345678901'],
   'itens'=>[['codigo'=>'ABC','descricao'=>'Camiseta','quantidade'=>1,'valor'=>94.82,'desconto'=>0,'produto'=>['id'=>31]]],'situacao'=>['id'=>$sit,'valor'=>[779387=>'Pago',9=>'Atendido',12=>'Cancelado',20=>'Entregue'][$sit]??'Em aberto'],'vendedor'=>['id'=>15596476923],
   'total'=>94.82,'totalProdutos'=>94.82,'outrasDespesas'=>0,'desconto'=>['valor'=>0,'unidade'=>'REAL'],'observacoes'=>'','observacoesInternas'=>'',
   'parcelas'=>[['dataVencimento'=>'2026-08-28','valor'=>94.82,'formaPagamento'=>['id'=>1]]],'loja'=>['id'=>203136992],
   // Plano 276: só o 8002 (B64998) tem VOLUME com serviço/rastreio — é a evidência de envio
   // que faz `reparar_envio` gravar envio=1. Os outros ficam sem transportadora e sem frete
   // (contato SEM id, frete 0) = envio 0, exatamente o balcão medido no Bling real.
   'transporte'=>array_merge(['fretePorConta'=>1,'frete'=>0,'contato'=>['nome'=>'Maria Venda'],'etiqueta'=>['endereco'=>'Rua B','numero'=>'5','municipio'=>'Osasco','uf'=>'SP','cep'=>'06000000','bairro'=>'Centro']],
     in_array($id,[8000,8002],true)?['volumes'=>[['id'=>123,'servico'=>'SEDEX','codigoRastreamento'=>'AA1BR']]]:[]),
   'numeroLoja'=>$id===26999000001?'65105':null,
   'notaFiscal'=>($id===8002||($id===26999000001&&is_file("$w/bling/site-nota")))?['id'=>555]:null]]);}
if($m==='PUT'&&preg_match('#^/pedidos/vendas/(\d+)$#',$path,$x)){file_put_contents("$w/bling/put-pedido-{$x[1]}.json",file_get_contents('php://input'));out(null,204);}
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

# Loja Integrada FALSA (Plano 275) — shape do pedido copiado do fato medido em 10/09/2026 (pedido 72156).
# Arquivo `li-fora` faz TUDO responder 503 (a LI caiu).
cat > "$W/li/router.php" <<'PHP'
<?php
header('Content-Type: application/json');
$w=getenv('ACOES_W'); $path=preg_replace('#^/v1#','',parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH)); $m=$_SERVER['REQUEST_METHOD'];
function out($d,$s=200){http_response_code($s);exit(json_encode($d));}
file_put_contents("$w/li/log.txt","$m $path\n",FILE_APPEND);
if(($_SERVER['HTTP_AUTHORIZATION']??'')!=='chave_api k aplicacao a')out(['error'=>'auth'],401);
if(is_file("$w/li/li-fora"))out(['error'=>'fora'],503);
$sits=[['id'=>4,'nome'=>'Pedido Pago','codigo'=>'pedido_pago','aprovado'=>true,'cancelado'=>false,'final'=>false,'notificar_comprador'=>true],
       ['id'=>8,'nome'=>'Pedido Cancelado','codigo'=>'pedido_cancelado','aprovado'=>false,'cancelado'=>true,'final'=>true,'notificar_comprador'=>true],
       ['id'=>5,'nome'=>'Pedido Enviado','codigo'=>'pedido_enviado','aprovado'=>true,'cancelado'=>false,'final'=>false,'notificar_comprador'=>true]];
if($m==='GET'&&$path==='/situacao/')out(['meta'=>['total_count'=>3],'objects'=>$sits]);
if($m==='GET'&&$path==='/situacao_historico/search')out(['meta'=>[],'objects'=>[['data'=>'2026-09-09T14:05:00','alterado_por'=>'gateway','alterado_por_nome'=>'PagSeguro','situacao'=>$sits[0]]]]);
if($m==='GET'&&$path==='/pedido/72156')out(['numero'=>72156,'id_externo'=>null,'data_criacao'=>'2026-09-09T14:03:00','data_modificacao'=>'2026-09-10T08:00:00',
  'cliente'=>['nome'=>'Ana Site','email'=>'ana@x.com','cpf'=>'12345678901','telefone_celular'=>'11988887777'],
  'endereco_entrega'=>['nome'=>'Ana Site','endereco'=>'Rua A','numero'=>'10','complemento'=>'','bairro'=>'Centro','cidade'=>'Osasco','estado'=>'SP','cep'=>'06000000','referencia'=>''],
  'pagamentos'=>[['forma_pagamento'=>['nome'=>'Pix','codigo'=>'pix'],'pagamento_tipo'=>'pix','parcelamento'=>1,'boleto_url'=>null,'pix_code'=>'000201']],
  'envios'=>[['id'=>127982221,'forma_envio'=>['nome'=>'PAC','code'=>'pac'],'valor'=>'19.90','prazo'=>7,'objeto'=>null,'link_rastreio'=>null]],
  'itens'=>[['sku'=>'CAM-01','nome'=>'Camiseta','quantidade'=>'2.000','preco_venda'=>'89.90','preco_subtotal'=>'179.80','variacao'=>[['nome'=>'G']]]],
  'valor_subtotal'=>'179.80','valor_envio'=>'19.90','valor_desconto'=>'0.55','valor_total'=>'199.15',
  'cupom_desconto'=>['codigo'=>'BEMVINDO','tipo'=>'porcentagem','valor'=>'10.00','descricao'=>'Boas-vindas'],'cliente_obs'=>'Entregar na portaria',
  'situacao'=>$sits[0]]);
// Plano 278 — pedidos do SITE que também existem (ou não) no Bling. Shape magro de propósito:
// o que se prova aqui é o bloco `bling` da ficha, não o parser da LI (já coberto pelo 72156).
if($m==='GET'&&preg_match('#^/pedido/(65105|65106)$#',$path,$x))out(['numero'=>(int)$x[1],'data_criacao'=>'2026-09-10T09:00:00',
  'cliente'=>['nome'=>'Cliente Site','email'=>'site@x.com','cpf'=>'12345678901'],
  'endereco_entrega'=>['nome'=>'Cliente Site','cidade'=>'Osasco','estado'=>'SP'],
  'envios'=>[['id'=>127982999,'forma_envio'=>['nome'=>'PAC'],'valor'=>'0.00','prazo'=>5]],
  'itens'=>[['sku'=>'CAM-01','nome'=>'Camiseta','quantidade'=>'2.000','preco_venda'=>'89.90','preco_subtotal'=>'179.80']],
  'valor_subtotal'=>'179.80','valor_envio'=>'0.00','valor_total'=>'179.80','situacao'=>$sits[0]]);
if($m==='PUT'&&preg_match('#^/situacao/pedido/(\d+)$#',$path,$x)){file_put_contents("$w/li/put-situacao-{$x[1]}-".microtime(true).".json",file_get_contents('php://input'));out(['ok'=>true]);}
if($m==='PUT'&&preg_match('#^/pedido_envio/(\d+)$#',$path,$x)){file_put_contents("$w/li/put-envio-{$x[1]}.json",file_get_contents('php://input'));out(['id'=>(int)$x[1],'objeto'=>'x']);}
out(['error'=>'nao encontrado'],404);
PHP
ACOES_W="$W" php -S "127.0.0.1:$LI_PORT" -t "$W/li" "$W/li/router.php" >>"$W/srv.log" 2>&1 & LI_PID=$!
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" >>"$W/srv.log" 2>&1 & SRV_PID=$!
for pt in "$PORT" "$BLING_PORT" "$LI_PORT"; do for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$pt) 2>/dev/null; then break; fi; sleep .1; done; done

BASE="http://127.0.0.1:$PORT/api/pedido_acoes.php"; J="$W/resp.json"
post(){ local json="$1" cookie="${2:-PAINELSID=admin272}"; curl -s -o "$J" -w '%{http_code}' -b "$cookie" -H 'Content-Type: application/json' --data-binary "$json" "$BASE"; }
get(){ curl -s -o "$J" -w '%{http_code}' -b "${2:-PAINELSID=admin272}" "$1"; }

echo "-- portões"
check 'sem sessão -> 401'        "$(curl -s -o "$J" -w '%{http_code}' -H 'Content-Type: application/json' -d '{"action":"nfe"}' "$BASE")" 401
check 'membro -> 403'            "$(post '{"action":"nfe","numero":"B64999","csrf":"csrf272"}' PAINELSID=membro272)" 403
check 'csrf errado -> 403'       "$(post '{"action":"nfe","numero":"B64999","csrf":"x"}')" 403
check 'ação desconhecida -> 400' "$(post '{"action":"clonar","numero":"B64999","csrf":"csrf272"}')" 400
get "$BASE?ref=1" PAINELSID=vend272 >/dev/null; check 'ref lista situações'      "$(jv "$J" "d['situacoes'][1]['nome']")" Pago
check 'busca de produtos do Cadastro aceita vendedor' "$(get "http://127.0.0.1:$PORT/api/cadastro.php?produtos=Novo" PAINELSID=vend272)" 200
check 'busca traz produto do Bling' "$(jv "$J" "str(d['produtos'][0]['id'])+'|'+d['fonte']")" '44|bling'
check 'busca de produtos do Cadastro barra membro' "$(get "http://127.0.0.1:$PORT/api/cadastro.php?produtos=ABC" PAINELSID=membro272)" 403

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

echo "-- Plano 275: ficha ao vivo (api/clientes.php?detalhe_pedido=)"
CLI="http://127.0.0.1:$PORT/api/clientes.php"
check 'detalhe sem sessão -> 401'  "$(curl -s -o "$J" -w '%{http_code}' "$CLI?detalhe_pedido=72156")" 401
check 'detalhe papel ficha -> 403' "$(get "$CLI?detalhe_pedido=72156" PAINELSID=ficha272)" 403
check 'número inválido -> 400'     "$(get "$CLI?detalhe_pedido=x")" 400
check 'pedido que não existe -> 404' "$(get "$CLI?detalhe_pedido=1")" 404
check 'site com receita -> 200'    "$(get "$CLI?detalhe_pedido=72156")" 200
check 'valores.total 199.15'       "$(jv "$J" "d['detalhe']['valores']['total']")" 199.15
check 'entrega.cidade Osasco'      "$(jv "$J" "d['detalhe']['entrega']['cidade']")" Osasco
check 'envio_id do detalhe'        "$(jv "$J" "d['detalhe']['envio']['envio_id']")" 127982221
check 'cupom do site'              "$(jv "$J" "d['detalhe']['cupom']['codigo']")" BEMVINDO
check 'histórico da LI'            "$(jv "$J" "d['detalhe']['historico'][0]['nome']")" "Pedido Pago"
check 'CPF mascarado mesmo com receita' "$(jv "$J" "d['detalhe']['cliente']['documento_mascarado']")" '***.456.789-**'
check 'item com unitário'          "$(jv "$J" "d['detalhe']['itens'][0]['unitario']")" 89.9
check 'midia (sem receita) -> 200' "$(get "$CLI?detalhe_pedido=72156" PAINELSID=membro272)" 200
check 'midia: valores zerados'     "$(jv "$J" "d['detalhe']['valores']['total']")" None
check 'midia: item sem unitário'   "$(jv "$J" "d['detalhe']['itens'][0]['unitario']")" None
check 'midia: CPF mascarado'       "$(jv "$J" "d['detalhe']['cliente']['documento_mascarado']")" '***.456.789-**'
check 'midia: cidade continua'     "$(jv "$J" "d['detalhe']['entrega']['cidade']")" Osasco
check 'LI foi chamada UMA vez p/ o pedido (cache 60 s entre papéis)' "$(grep -c '^GET /pedido/72156$' "$W/li/log.txt")" 1
check 'Bling -> 200'               "$(get "$CLI?detalhe_pedido=B64999")" 200
check 'Bling sem volume: modal deve desabilitar rastreio' "$(jv "$J" "d['detalhe']['envio']['tem_volume']")" False
check 'Bling: parcela com nome da forma' "$(jv "$J" "d['detalhe']['pagamento']['parcelas'][0]['forma']")" "C6 PIX"
check 'Bling: vendedor'            "$(jv "$J" "d['detalhe']['vendedor']")" "Larissa Cardozo"
check 'Bling: entrega da etiqueta' "$(jv "$J" "d['detalhe']['entrega']['cidade']")" Osasco
check 'Bling: CPF mascarado'       "$(jv "$J" "d['detalhe']['cliente']['documento_mascarado']")" '***.456.789-**'
check 'Bling: sem nota'            "$(jv "$J" "d['detalhe']['nota']")" None
get "$CLI?detalhe_pedido=B64998" >/dev/null; check 'Bling com nota: nota.id' "$(jv "$J" "d['detalhe']['nota']['id']")" 555
check 'Bling com volume: modal pode mostrar rastreio' "$(jv "$J" "d['detalhe']['envio']['tem_volume']")" True
touch "$W/li/li-fora"
check 'LI fora -> 200 com motivo'  "$(get "$CLI?detalhe_pedido=72157")" 200
check 'motivo indisponivel'        "$(jv "$J" "d['motivo']")" indisponivel
rm -f "$W/li/li-fora"
get "$BASE?ref=1" >/dev/null; check 'ref traz li_situacoes' "$(jv "$J" "d['li_situacoes'][1]['codigo']")" pedido_cancelado
check 'ref traz vendedores'        "$(jv "$J" "d['vendedores'][0]['nome']")" "Larissa Cardozo"

echo "-- Plano 275: li_situacao"
check 'pedido do Bling -> 400'     "$(post '{"action":"li_situacao","numero":"64999","codigo":"pedido_pago","csrf":"csrf272"}')" 400
check 'código inválido -> 400'     "$(post '{"action":"li_situacao","numero":"72156","codigo":"nao_existe","csrf":"csrf272"}')" 400
check 'nenhum PUT de situação'     "$(ls "$W/li"/put-situacao-*.json 2>/dev/null | wc -l | tr -d ' ')" 0
check 'membro -> 403'              "$(post '{"action":"li_situacao","numero":"72156","codigo":"pedido_cancelado","csrf":"csrf272"}' PAINELSID=membro272)" 403
check 'código válido -> 200'       "$(post '{"action":"li_situacao","numero":"72156","codigo":"pedido_cancelado","csrf":"csrf272"}' PAINELSID=vend272)" 200
check 'PUT com {codigo}'           "$(jv "$(ls "$W/li"/put-situacao-*.json | head -1)" "d['codigo']")" pedido_cancelado
check 'PUT no path do pedido'      "$(grep -c '^PUT /situacao/pedido/72156$' "$W/li/log.txt")" 1
check 'resposta traz o pedido'     "$(jv "$J" "d['pedido']['situacao']+'|'+str(d['pedido']['cancelado'])")" "Pedido Cancelado|True"
check 'espelho: situação + cancelado' "$(sqlite3 "$W/clientes.sqlite" "SELECT situacao||'|'||cancelado FROM pedidos WHERE numero='72156'")" "Pedido Cancelado|1"
check 'audit li_pedido_situacao'   "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='li_pedido_situacao'")" 1

echo "-- Plano 275: li_rastreio"
check 'envio_id alheio -> 400'     "$(post '{"action":"li_rastreio","numero":"72156","envio_id":999,"objeto":"PJ258408772BR","csrf":"csrf272"}')" 400
check 'nenhum PUT de envio'        "$(ls "$W/li"/put-envio-*.json 2>/dev/null | wc -l | tr -d ' ')" 0
check 'objeto vazio -> 400'        "$(post '{"action":"li_rastreio","numero":"72156","envio_id":127982221,"objeto":"","csrf":"csrf272"}')" 400
check 'envio do pedido -> 200'     "$(post '{"action":"li_rastreio","numero":"72156","envio_id":127982221,"objeto":"PJ258408772BR","csrf":"csrf272"}')" 200
check 'PUT no id do ENVIO'         "$(jv "$W/li/put-envio-127982221.json" "d['objeto']")" PJ258408772BR
check 'espelho: rastreamento'      "$(sqlite3 "$W/clientes.sqlite" "SELECT rastreamento FROM pedidos WHERE numero='72156'")" PJ258408772BR
check 'audit li_pedido_rastreio'   "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='li_pedido_rastreio'")" 1

echo "-- Plano 275: editar pedido no Bling"
check 'vendedor fora da lista -> 400' "$(post '{"action":"editar","numero":"B64000","vendedor_id":1,"csrf":"csrf272"}')" 400
check 'nada para alterar -> 400'   "$(post '{"action":"editar","numero":"B64000","csrf":"csrf272"}')" 400
check 'qtd 0 -> 400'               "$(post '{"action":"editar","numero":"B64000","itens":[{"codigo":"ABC","quantidade":0,"valor":"1"}],"csrf":"csrf272"}')" 400
check 'nenhum PUT de pedido ainda' "$(ls "$W/bling"/put-pedido-*.json 2>/dev/null | wc -l | tr -d ' ')" 0
check 'editar válido -> 200'       "$(post '{"action":"editar","numero":"B64000","observacoes":"Retira na loja","dataPrevista":"2026-09-20","vendedor_id":15596476923,"desconto":"5,00","itens":[{"codigo":"ABC","descricao":"Camiseta","quantidade":2,"valor":"90,00","desconto_pct":10,"produto_id":31}],"csrf":"csrf272"}')" 200
PP="$W/bling/put-pedido-8000.json"
check 'PUT: observações novas'     "$(jv "$PP" "d['observacoes']")" "Retira na loja"
check 'PUT: itens substituídos'    "$(jv "$PP" "str(float(d['itens'][0]['quantidade']))+'|'+str(float(d['itens'][0]['valor']))+'|'+str(float(d['itens'][0]['desconto']))+'|'+str(d['itens'][0]['produto']['id'])")" "2.0|90.0|10.0|31"
check 'PUT: desconto em REAL'      "$(jv "$PP" "str(float(d['desconto']['valor']))+'|'+d['desconto']['unidade']")" "5.0|REAL"
check 'PUT: dataPrevista'          "$(jv "$PP" "d['dataPrevista']")" 2026-09-20
check 'PUT: vendedor'              "$(jv "$PP" "d['vendedor']['id']")" 15596476923
check 'PUT PRESERVA parcelas do GET' "$(jv "$PP" "str(d['parcelas'][0]['valor'])+'|'+str(d['parcelas'][0]['formaPagamento']['id'])")" "94.82|1"
check 'PUT PRESERVA contato'       "$(jv "$PP" "d['contato']['id']")" 777
check 'PUT PRESERVA loja'          "$(jv "$PP" "d['loja']['id']")" 203136992
check 'PUT PRESERVA transporte'    "$(jv "$PP" "d['transporte']['etiqueta']['municipio']")" Osasco
check 'PUT NÃO contém total'       "$(jv "$PP" "'total' in d")" False
check 'PUT NÃO contém totalProdutos/id/numero' "$(jv "$PP" "('totalProdutos' in d) or ('id' in d) or ('numero' in d)")" False
check 'audit bling_pedido_editar'  "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='bling_pedido_editar'")" 1
check 'resposta re-sincroniza o pedido' "$(jv "$J" "d['pedido']['numero']")" B64000
check 'nota trava desconto -> 400' "$(post '{"action":"editar","numero":"B64998","desconto":"1,00","csrf":"csrf272"}')" 400
check 'nota explica trava parcial' "$(jv "$J" "d['message']")" "Pedido com nota fiscal emitida: só rastreio e observações podem mudar aqui."
check 'nota trava data -> 400' "$(post '{"action":"editar","numero":"B64998","data":"2026-09-01","csrf":"csrf272"}')" 400
check 'nota trava vendedor -> 400' "$(post '{"action":"editar","numero":"B64998","vendedor_id":15596476923,"csrf":"csrf272"}')" 400
check 'nota trava itens -> 400' "$(post '{"action":"editar","numero":"B64998","itens":[{"codigo":"ABC","descricao":"Camiseta","quantidade":2,"valor":"94,82"}],"csrf":"csrf272"}')" 400
check 'nota sem PUT para campos vedados' "$([ -f "$W/bling/put-pedido-8002.json" ] && echo sim || echo nao)" nao
check 'rastreio invalido -> 400' "$(post '{"action":"editar","numero":"B64000","rastreamento":"<invalido>","csrf":"csrf272"}')" 400
check 'sem volume -> 400' "$(post '{"action":"editar","numero":"B64999","rastreamento":"BR123","csrf":"csrf272"}')" 400
check 'sem volume: nenhum PUT' "$([ -f "$W/bling/put-pedido-8001.json" ] && echo sim || echo nao)" nao
check 'rastreio com volume -> 200' "$(post '{"action":"editar","numero":"B64000","rastreamento":"BR123456","csrf":"csrf272"}')" 200
check 'PUT preserva servico do volume' "$(jv "$PP" "d['transporte']['volumes'][0]['servico']")" SEDEX
check 'PUT leva codigoRastreamento' "$(jv "$PP" "d['transporte']['volumes'][0]['codigoRastreamento']")" BR123456
check 'espelho guarda rastreio novo' "$(sqlite3 "$W/clientes.sqlite" "SELECT rastreamento FROM pedidos WHERE numero='B64000'")" BR123456
check 'adicionar item -> 200' "$(post '{"action":"editar","numero":"B64000","itens":[{"codigo":"ABC","descricao":"Camiseta","quantidade":1,"valor":"94,82","produto_id":31},{"codigo":"NOVO","descricao":"Produto Novo","quantidade":1,"valor":"15,00","produto_id":44}],"csrf":"csrf272"}')" 200
check 'PUT inclui produto novo' "$(jv "$PP" "str(len(d['itens']))+'|'+str(d['itens'][1]['produto']['id'])")" '2|44'
check 'remover item -> 200' "$(post '{"action":"editar","numero":"B64000","itens":[{"codigo":"NOVO","descricao":"Produto Novo","quantidade":1,"valor":"15,00","produto_id":44}],"csrf":"csrf272"}')" 200
check 'PUT so item restante' "$(jv "$PP" "str(len(d['itens']))+'|'+d['itens'][0]['codigo']")" '1|NOVO'
check 'cancelado trava edicao -> 400' "$(post '{"action":"editar","numero":"B64004","observacoes":"x","csrf":"csrf272"}')" 400
check 'cancelado: nenhum PUT' "$([ -f "$W/bling/put-pedido-8004.json" ] && echo sim || echo nao)" nao

echo "-- Plano 292 (Rodada 9, T6, decisão do Loponte 24/09): Atendido LIBERA itens; só nota e Entregue travam"
check 'atendido libera itens -> 200' "$(post '{"action":"editar","numero":"65105","itens":[{"codigo":"ABC","descricao":"Camiseta","quantidade":1,"valor":"1"}],"csrf":"csrf272"}')" 200
check 'atendido: PUT saiu de verdade' "$([ -f "$W/bling/put-pedido-26999000001.json" ] && echo sim || echo nao)" sim
rm -f "$W/bling/put-pedido-8000.json"; echo 20 > "$W/bling/sit-8000"   # situacao 20 = Entregue (mapa acima)
check 'entregue trava itens -> 400' "$(post '{"action":"editar","numero":"B64000","itens":[{"codigo":"ABC","descricao":"Camiseta","quantidade":1,"valor":"1"}],"csrf":"csrf272"}')" 400
check 'entregue explica a trava' "$(jv "$J" "d['message']")" "Pedido entregue: os itens não podem mais mudar."
check 'entregue: nenhum PUT' "$([ -f "$W/bling/put-pedido-8000.json" ] && echo sim || echo nao)" nao
check 'entregue NÃO trava outros campos -> 200' "$(post '{"action":"editar","numero":"B64000","observacoes":"Retirado com o porteiro","csrf":"csrf272"}')" 200
rm -f "$W/bling/sit-8000"   # devolve B64000 pro estado default (Em aberto) — nada mais usa este id depois

echo "-- Plano 278: pedido do SITE com as ações do Bling (na CÓPIA de lá)"
CNT0="$(sqlite3 "$W/clientes.sqlite" "SELECT COUNT(*) FROM pedidos")"
check 'ficha do site -> 200'          "$(get "$CLI?detalhe_pedido=65105")" 200
check 'ficha traz a cópia no Bling'   "$(jv "$J" "d['detalhe']['bling']['id']")" 26999000001
check 'cópia com número B<n>'         "$(jv "$J" "d['detalhe']['bling']['numero']")" B65105
check 'cópia com situação do Bling'   "$(jv "$J" "d['detalhe']['bling']['situacao']")" Atendido
check 'cópia sem nota -> nota null'   "$(jv "$J" "d['detalhe']['nota']")" None
check 'canal continua site'           "$(jv "$J" "d['detalhe']['canal']")" site
# Plano 292 (T6): 2 chamadas reais, não 1 — desde que "atendido" deixou de travar itens, a
# 1ª edição de 65105 (linha "atendido libera itens", acima) TEM SUCESSO e invalida o cache
# de bling_pedido_por_numero_loja() (pedido_detalhe_invalidar("ped_li_bling:65105")); a
# ficha logo abaixo busca de novo, com fome. Antes desta mudança o 400 saía cedo, nunca
# chegava na invalidação, e a ficha ainda achava o cache de 60s quente — daí o "1" antigo.
check 'numerosLojas[] SEM índice na query' "$(grep -cF 'numerosLojas%5B%5D=65105' "$W/bling/qs-vendas.txt")" 2
check 'nenhuma query com índice'      "$(grep -cF 'numerosLojas%5B0%5D' "$W/bling/qs-vendas.txt" || true)" 0
check 'site sem cópia -> 200'         "$(get "$CLI?detalhe_pedido=65106")" 200
check 'site sem cópia: bling null'    "$(jv "$J" "d['detalhe']['bling']")" None
check 'site sem cópia: a ficha da LI sai mesmo assim' "$(jv "$J" "d['detalhe']['entrega']['cidade']")" Osasco

check 'membro no pedido do site -> 403' "$(post '{"action":"situacao","numero":"65105","situacao_id":6,"csrf":"csrf272"}' PAINELSID=membro272)" 403
check 'situação no pedido do site -> 200' "$(post '{"action":"situacao","numero":"65105","situacao_id":6,"csrf":"csrf272"}')" 200
check 'espelho aprendeu o bling_id da cópia' "$(sqlite3 "$W/clientes.sqlite" "SELECT bling_id FROM pedidos WHERE numero='65105'")" 26999000001
check 'PATCH no id da cópia'          "$(grep -c '^PATCH /pedidos/vendas/26999000001/situacoes/6$' "$W/bling/log.txt")" 1
check 'espelho NÃO foi regravado'     "$(jv "$J" "d['espelho_atualizado']")" False
check 'resposta traz o bling_id'      "$(jv "$J" "d['bling_id']")" 26999000001
# a linha do espelho é a do SITE ("65105", dona: a LI). Devolver o pedido do Bling faria a
# tela sobrescrever a situação da LI pela do Bling na linha errada — por isso vem null.
check 'resposta NÃO devolve pedido do Bling' "$(jv "$J" "d['pedido']")" None
check 'NENHUMA linha B65105 nasceu'   "$(sqlite3 "$W/clientes.sqlite" "SELECT COUNT(*) FROM pedidos WHERE numero='B65105'")" 0
check 'COUNT(*) de pedidos não mudou' "$(sqlite3 "$W/clientes.sqlite" "SELECT COUNT(*) FROM pedidos")" "$CNT0"
check 'a linha do site continua do site' "$(sqlite3 "$W/clientes.sqlite" "SELECT origem FROM pedidos WHERE numero='65105'")" li

check 'editar o pedido do site -> 200' "$(post '{"action":"editar","numero":"65105","desconto":"7,50","observacoes":"Trocar tamanho","csrf":"csrf272"}')" 200
PS="$W/bling/put-pedido-26999000001.json"
check 'PUT na cópia preserva numeroLoja' "$(jv "$PS" "d['numeroLoja']")" 65105
check 'PUT com o desconto novo'       "$(jv "$PS" "str(float(d['desconto']['valor']))+'|'+d['desconto']['unidade']")" "7.5|REAL"
check 'PUT com as observações novas'  "$(jv "$PS" "d['observacoes']")" "Trocar tamanho"
check 'PUT NÃO contém total/id/numero' "$(jv "$PS" "('total' in d) or ('id' in d) or ('numero' in d)")" False
touch "$W/bling/site-nota"
rm -f "$PS"
check 'site com nota trava desconto -> 400' "$(post '{"action":"editar","numero":"65105","desconto":"2,00","csrf":"csrf272"}')" 400
check 'site com nota não faz PUT vedado' "$([ -f "$PS" ] && echo sim || echo nao)" nao
check 'site com nota permite obs -> 200' "$(post '{"action":"editar","numero":"65105","observacoes_internas":"Nota interna","csrf":"csrf272"}')" 200
check 'site com nota PUT na cópia' "$(jv "$PS" "d['observacoesInternas']+'|'+str(d['notaFiscal']['id'])")" 'Nota interna|555'
check 'vendedor gera NF-e no site -> 200' "$(post '{"action":"nfe","numero":"65105","csrf":"csrf272"}' PAINELSID=vend272)" 200
check 'POST da NF-e no id da cópia'   "$(grep -c '^POST /pedidos/vendas/26999000001/gerar-nfe$' "$W/bling/log.txt")" 1
check 'li_situacao no MESMO pedido continua 200' "$(post '{"action":"li_situacao","numero":"65105","codigo":"pedido_enviado","csrf":"csrf272"}')" 200
check 'PUT na LI, não no Bling'       "$(grep -c '^PUT /situacao/pedido/65105$' "$W/li/log.txt")" 1
check 'COUNT(*) segue igual ao fim'   "$(sqlite3 "$W/clientes.sqlite" "SELECT COUNT(*) FROM pedidos")" "$CNT0"
check 'site sem cópia no Bling -> 404' "$(post '{"action":"nfe","numero":"65106","csrf":"csrf272"}')" 404
check 'mensagem "ainda não chegou"'   "$(jv "$J" "d['message']")" "Este pedido ainda não chegou ao Bling."
check 'bling_id do 65106 segue NULL'  "$(sqlite3 "$W/clientes.sqlite" "SELECT COALESCE(bling_id,'NULL') FROM pedidos WHERE numero='65106'")" NULL

echo "-- Plano 276: reparar_envio (balcão x link de pagamento)"
# Linha magra SEM bling_id: não há como buscar o detalhe dela, então não pode entrar na fila
# (senão `restantes` nunca zeraria e a tela ficaria classificando para sempre).
sqlite3 "$W/clientes.sqlite" "INSERT INTO pedidos(numero,cliente_id,data_criacao,situacao,valor_total,origem) VALUES ('B63000',900000777,'2026-07-01','Em aberto',20,'bling')"
check 'B64998 nasce com envio desconhecido' "$(sqlite3 "$W/clientes.sqlite" "SELECT COALESCE(envio,'NULL') FROM pedidos WHERE numero='B64998'")" NULL
check 'membro -> 403'              "$(post '{"action":"reparar_envio","csrf":"csrf272"}' PAINELSID=membro272)" 403
check 'sem csrf -> 403'            "$(post '{"action":"reparar_envio"}' PAINELSID=vend272)" 403
check 'vendedor pode: 200'         "$(post '{"action":"reparar_envio","csrf":"csrf272"}' PAINELSID=vend272)" 200
check 'ok true'                    "$(jv "$J" "d['ok']")" True
check 'reparou pelo menos 1'       "$([ "$(jv "$J" "d['feitos']")" -ge 1 ] && echo sim || echo nao)" sim
check 'fila zerada'                "$(jv "$J" "d['restantes']")" 0
check 'B64998 (volume com rastreio) -> envio=1' "$(sqlite3 "$W/clientes.sqlite" "SELECT envio FROM pedidos WHERE numero='B64998'")" 1
check 'B64999 (sem transporte) -> envio=0'      "$(sqlite3 "$W/clientes.sqlite" "SELECT envio FROM pedidos WHERE numero='B64999'")" 0
check 'B63000 (sem bling_id) ficou fora da fila' "$(sqlite3 "$W/clientes.sqlite" "SELECT COALESCE(envio,'NULL') FROM pedidos WHERE numero='B63000'")" NULL
check 'audit envio_reparado'       "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM audit WHERE action='envio_reparado'")" 1
check 'segunda chamada -> 200'     "$(post '{"action":"reparar_envio","csrf":"csrf272"}' PAINELSID=vend272)" 200
check 'segunda chamada nao faz nada' "$(jv "$J" "d['feitos']")" 0

echo "-- nota fiscal: campos permitidos após classificar envio"
check 'nota permite observações -> 200' "$(post '{"action":"editar","numero":"B64998","observacoes":"Cliente avisado","observacoes_internas":"Conferido","csrf":"csrf272"}')" 200
check 'PUT nota: observações novas' "$(jv "$W/bling/put-pedido-8002.json" "d['observacoes']+'|'+d['observacoesInternas']")" 'Cliente avisado|Conferido'
check 'PUT nota preserva itens/nota' "$(jv "$W/bling/put-pedido-8002.json" "str(d['itens'][0]['quantidade'])+'|'+str(d['notaFiscal']['id'])")" '1|555'
check 'nota permite rastreio -> 200' "$(post '{"action":"editar","numero":"B64998","rastreamento":"BR123456","csrf":"csrf272"}')" 200
check 'PUT nota preserva servico' "$(jv "$W/bling/put-pedido-8002.json" "d['transporte']['volumes'][0]['servico']")" SEDEX
check 'PUT nota muda rastreio' "$(jv "$W/bling/put-pedido-8002.json" "d['transporte']['volumes'][0]['codigoRastreamento']")" BR123456

echo; if [ "$falhas" -eq 0 ]; then echo "PASS"; else echo "FALHAS: $falhas"; exit 1; fi
