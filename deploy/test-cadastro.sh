#!/usr/bin/env bash
# Teste HTTP completo do cadastro + Bling falso (Planos 250 e 265).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${CADASTRO_PORT:-8250}"; BLING_PORT="${CADASTRO_BLING_PORT:-8251}"
# Porta ocupada (bancada keep-alive de outra sessão) faria o teste falar com um servidor alheio.
for pt in "$PORT" "$BLING_PORT"; do
  if (echo >/dev/tcp/127.0.0.1/"$pt") 2>/dev/null; then echo "porta $pt ocupada — use CADASTRO_PORT/CADASTRO_BLING_PORT"; exit 1; fi
done
trap 'for _p in "${SRV_PID:-}" "${BLING_PID:-}"; do [ -n "$_p" ] && kill "$_p" 2>/dev/null || true; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/bling"

falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }
jv() { python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }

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
 'BLING_TOKEN_PATH'=>'$W/bling_token.json','BLING_LOJA_ID'=>203136992,
 'FINANCEIRO_SYNC_TOKEN'=>'sync265','BLING_THROTTLE_S'=>0.001,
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
CREATE TABLE produtos(id INTEGER PRIMARY KEY,pai_id INTEGER,nome TEXT,sku TEXT,ativo INTEGER,
 removido INTEGER,disponivel INTEGER,preco_cheio REAL,preco_promocional REAL,preco_venda REAL,
 estoque_quantidade INTEGER,canonical_path TEXT,data_modificacao TEXT,origem TEXT,updated_at TEXT);
INSERT INTO produtos VALUES
 (1,100,'Camiseta M','ABC-m',1,0,1,59.9,NULL,49.9,4,NULL,NULL,'seed',datetime('now')),
 (2,100,'Camiseta G','ABC-g',1,0,1,69.9,NULL,59.9,2,NULL,NULL,'seed',datetime('now')),
 (3,100,'Camiseta removida','ABC-x',1,1,1,39.9,NULL,39.9,9,NULL,NULL,'seed',datetime('now'));
SQL
PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1]; db(); require $argv[2]; _migrar_banco(clientes_db());' "$WEB/inc/bootstrap.php" "$WEB/inc/clientes_db.php"

sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('vend@teste.local','Larissa Vendedora','vendedor',1),('membro@teste.local','Membro','membro',1)"
UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin'")"
UID_VEND="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='vendedor'")"
UID_MEM="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='membro'")"
mk_session(){ local now; now="$(date +%s)"; printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf250";' "$2" "$now" "$now" > "$1"; }
mk_session "$W/sessions/sess_admin250" "$UID_ADMIN"
mk_session "$W/sessions/sess_vend250" "$UID_VEND"
mk_session "$W/sessions/sess_membro250" "$UID_MEM"

cat > "$W/bling/router.php" <<'PHP'
<?php
header('Content-Type: application/json');
if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'Bearer tok') { http_response_code(401); exit('{}'); }
$w=getenv('CAD_W'); $path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH); $method=$_SERVER['REQUEST_METHOD'];
function out($d,$s=200){http_response_code($s);exit(json_encode($d));}
function save_post($kind,$w,$raw){$cf="$w/bling/count-$kind";$n=is_file($cf)?(int)file_get_contents($cf)+1:1;file_put_contents($cf,$n);file_put_contents("$w/bling/post-$kind-$n.json",$raw);}
/* Shape REAL do Bling (31/08/2026): o nome vem em contato.nome, a raiz NÃO tem `nome`.
   A 3ª entrada (sem nome) tem de ser descartada — era a opção em branco no select. */
if($method==='GET'&&$path==='/vendedores')out(['data'=>[
 ['id'=>15596476923,'contato'=>['id'=>1,'nome'=>'Larissa Cardozo','situacao'=>'A']],
 ['id'=>15596367496,'contato'=>['id'=>2,'nome'=>'Alan Silva','situacao'=>'A']],
 ['id'=>15596999999,'contato'=>['id'=>3,'situacao'=>'A']]]]);
if($method==='GET'&&$path==='/formas-pagamentos')out(['data'=>[['id'=>1568021,'descricao'=>'Dinheiro Loja Física'],['id'=>4094303,'descricao'=>'PIX']]]);
if($method==='GET'&&$path==='/situacoes/modulos')out(['data'=>[['id'=>98310,'nome'=>'Vendas']]]);
if($method==='GET'&&$path==='/situacoes/modulos/98310')out(['data'=>[['id'=>6,'nome'=>'Em aberto'],['id'=>779387,'nome'=>'Pago']]]);
if($method==='GET'&&$path==='/contatos'){
  /* Plano 274 — busca nominal e falha controlada para provar o fallback local. */
  if(isset($_GET['pesquisa'])) {
    if(is_file("$w/bling/busca-fora"))out(['error'=>'offline'],503);
    out(['data'=>str_starts_with(mb_strtolower($_GET['pesquisa']),'bianca')?
      [['id'=>777,'nome'=>'Bianca Sofia de Souza Vilas Boas','celular'=>'11977776666']]:[]]);
  }
  $tel=(string)($_GET['telefone']??'');
  out(['data'=>$tel==='11988887777'?[['id'=>501,'nome'=>'Já Existe']]:[]]);
}
/* Plano 274 — detalhe deve existir para aceitar o id escolhido. */
if($method==='GET'&&$path==='/contatos/777')out(['data'=>['id'=>777,'nome'=>'Bianca Sofia de Souza Vilas Boas','celular'=>'11977776666','tipo'=>'F']]);
if($method==='GET'&&$path==='/contatos/999')out(['error'=>'not found'],404);
if($method==='POST'&&$path==='/contatos'){$raw=file_get_contents('php://input');$j=json_decode($raw,true);save_post('contatos',$w,$raw);
  if(empty($j['nome'])||!in_array($j['tipo']??'', ['F','J'],true)||($j['situacao']??'')!=='A')out(['error'=>['description'=>'contato obrigatório ausente']],422);
  out(['data'=>['id'=>777]],201);}
if($method==='GET'&&$path==='/produtos'){
  if(isset($_GET['remover'])){file_put_contents("$w/bling/remover",'1');out(['data'=>[]]);}
  if(isset($_GET['pagina'])){
    $cf="$w/bling/count-produtos-lista";$n=is_file($cf)?(int)file_get_contents($cf)+1:1;file_put_contents($cf,$n);
    $rows=[
      ['id'=>100,'nome'=>'CAMISETA HOLY ORAÇÃO','codigo'=>'HOLY-BASE','preco'=>99.9,'tipo'=>'P','situacao'=>'A','formato'=>'V'],
      ['id'=>101,'idProdutoPai'=>100,'nome'=>'CAMISETA HOLY ORAÇÃO Tamanho:P','codigo'=>'HOLY-p','preco'=>89.9,'estoque'=>['saldoVirtualTotal'=>3],'tipo'=>'P','situacao'=>'A','formato'=>'S'],
      ['id'=>102,'idProdutoPai'=>100,'nome'=>'CAMISETA HOLY ORAÇÃO Tamanho:M','codigo'=>'HOLY-m','preco'=>89.9,'estoque'=>['saldoVirtualTotal'=>0],'tipo'=>'P','situacao'=>'A','formato'=>'S'],
      ['id'=>103,'idProdutoPai'=>100,'nome'=>'CAMISETA HOLY ORAÇÃO Tamanho:G','codigo'=>'HOLY-g','preco'=>89.9,'estoque'=>['saldoVirtualTotal'=>-1],'tipo'=>'P','situacao'=>'A','formato'=>'S'],
      ['id'=>104,'nome'=>'CAMISETA HOLY SIMPLES','codigo'=>'HOLY-S','preco'=>79.9,'estoque'=>['saldoVirtualTotal'=>8],'tipo'=>'P','situacao'=>'A','formato'=>'S'],
      ['id'=>105,'nome'=>'CAMISETA HOLY INATIVA','codigo'=>'HOLY-I','preco'=>10,'estoque'=>['saldoVirtualTotal'=>1],'tipo'=>'P','situacao'=>'I','formato'=>'S'],
      ['id'=>106,'nome'=>'SERVIÇO DE AJUSTE','codigo'=>'SERV-1','preco'=>20,'tipo'=>'S','situacao'=>'A','formato'=>'S']];
    for($i=0;$i<100;$i++)$rows[]=['id'=>2000+$i,'nome'=>sprintf('Produto sintético %03d',$i),'codigo'=>sprintf('SINT-%03d',$i),'preco'=>$i+0.5,'estoque'=>['saldoVirtualTotal'=>$i],'tipo'=>'P','situacao'=>'A','formato'=>'S'];
    if(is_file("$w/bling/remover"))$rows=array_values(array_filter($rows,fn($r)=>$r['id']!==103));
    $p=max(1,(int)$_GET['pagina']);out(['data'=>array_slice($rows,($p-1)*100,100)]);
  }
  file_put_contents("$w/bling/query-produtos.txt",$_SERVER['QUERY_STRING']??'');
  $cs=(array)($_GET['codigos']??[]);out(['data'=>in_array('ABC-m',$cs,true)?[['id'=>9001,'codigo'=>'ABC-m','preco'=>49.9]]:[]]);
}
if($method==='POST'&&$path==='/pedidos/vendas'){
  $raw=file_get_contents('php://input');$j=json_decode($raw,true);save_post('pedidos',$w,$raw);
  if(empty($j['contato']['id'])||empty($j['itens'])||empty($j['parcelas']))out(['error'=>['description'=>'pedido obrigatório ausente']],422);
  foreach($j['itens']as $it)if(empty($it['descricao'])||!isset($it['quantidade'],$it['valor']))out(['error'=>['description'=>'item obrigatório ausente']],422);
  foreach($j['parcelas']as $p)if(empty($p['dataVencimento'])||!isset($p['valor'])||empty($p['formaPagamento']['id']))out(['error'=>['description'=>'parcela obrigatória ausente']],422);
  foreach(($j['itens']??[])as $it)if(($it['codigo']??'')==='FALHA')out(['error'=>['description'=>'item inválido']],400);
  // TIMEOUT: o Bling CRIA o pedido mas a resposta só sai depois do timeout do cliente (10 s).
  foreach(($j['itens']??[])as $it)if(($it['codigo']??'')==='TIMEOUT'){file_put_contents("$w/bling/pedido-8002-criado",'1');sleep(12);out(['data'=>['id'=>8002,'numero'=>65000]],201);}
  out(['data'=>['id'=>8001,'numero'=>64999]],201);
}
if($method==='GET'&&$path==='/pedidos/vendas'){
  $ok=is_file("$w/bling/pedido-8002-criado")&&(string)($_GET['idContato']??'')==='777';
  out(['data'=>$ok?[['id'=>8002,'numero'=>65000,'total'=>10,'contato'=>['id'=>777]]]:[]]);
}
if($method==='GET'&&$path==='/pedidos/vendas/8001')out(['data'=>[
 'id'=>8001,'numero'=>64999,'data'=>'2026-08-28','contato'=>['id'=>777,'nome'=>'Maria Venda'],
 'itens'=>[['codigo'=>'ABC-m','descricao'=>'Camiseta M','quantidade'=>2,'valor'=>49.9,'desconto'=>10],['codigo'=>'XYZ','descricao'=>'Avulso','quantidade'=>1,'valor'=>10,'desconto'=>0]],
 'situacao'=>['id'=>779387],'vendedor'=>['id'=>15596476923],'total'=>94.82
]]);
out(['error'=>'not found'],404);
PHP

CAD_W="$W" php -S "127.0.0.1:$BLING_PORT" -t "$W/bling" "$W/bling/router.php" >>"$W/srv.log" 2>&1 & BLING_PID=$!
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" >>"$W/srv.log" 2>&1 & SRV_PID=$!
for pt in "$PORT" "$BLING_PORT"; do for _ in $(seq 1 50); do if (echo >/dev/tcp/127.0.0.1/$pt) 2>/dev/null; then break; fi; sleep .1; done; done

# Plano 250: permite a bancada de navegador reutilizar exatamente os mesmos fixtures.
if [ "${CADASTRO_KEEP_ALIVE:-0}" = 1 ]; then
  echo "BANCADA_CADASTRO=$W"
  while :; do sleep 30; done
fi

BASE="http://127.0.0.1:$PORT/api/cadastro.php"; J="$W/out.json"
get(){ local url="$1" cookie="${2:-}"; if [ -n "$cookie" ];then curl -s -o "$J" -w '%{http_code}' -b "$cookie" "$url";else curl -s -o "$J" -w '%{http_code}' "$url";fi; }
post(){ local file="$1" cookie="${2:-PAINELSID=vend250}"; curl -s -o "$J" -w '%{http_code}' -b "$cookie" -H 'Content-Type: application/json' --data-binary "@$file" "$BASE"; }
post_sync(){ local file="$1" token="${2:-sync265}"; curl -s -o "$J" -w '%{http_code}' -H "X-Sync-Token: $token" -H 'Content-Type: application/json' --data-binary "@$file" "$BASE"; }
post_anon(){ curl -s -o "$J" -w '%{http_code}' -H 'Content-Type: application/json' --data-binary "@$1" "$BASE"; }

check 'ref sem sessão -> 401' "$(get "$BASE?ref=1")" 401
check 'ref membro -> 403' "$(get "$BASE?ref=1" 'PAINELSID=membro250')" 403
check 'ref vendedor -> 200' "$(get "$BASE?ref=1" 'PAINELSID=vend250')" 200
check 'ref tem 2 vendedores (o 3º, sem nome, é descartado)' "$(jv "$J" "len(d['vendedores'])")" 2
check 'nomes dos vendedores preenchidos (contato.nome, nunca em branco)' "$(jv "$J" "sorted(v['nome'] for v in d['vendedores'])")" "['Alan Silva', 'Larissa Cardozo']"
check 'ref tem situação Pago' "$(jv "$J" "779387 in [x['id'] for x in d['situacoes']]")" True
check 'sugere Larissa da sessão' "$(jv "$J" "d['sugestao_vendedor_id']")" 15596476923

printf '%s' '{"action":"sync_produtos"}' > "$W/sync.json"
printf '%s' '{"action":"sync_produtos","forcar":true}' > "$W/sync-forcar.json"
printf '%s' '{"action":"sync_produtos","csrf":"csrf250"}' > "$W/sync-sessao.json"
printf '%s' '{"action":"salvar"}' > "$W/token-proibido.json"
check 'sync produtos com token -> 200' "$(post_sync "$W/sync.json")" 200
check 'sync produtos percorre 2 páginas' "$(jv "$J" "d['paginas']")" 2
check 'sync produtos espelha 107 linhas' "$(jv "$J" "d['total']")" 107
check 'sync produtos token errado -> 403' "$(post_sync "$W/sync.json" errado)" 403
check 'sync produtos sem token e sem sessão -> 401' "$(post_anon "$W/sync.json")" 401
check 'token só libera sync_produtos -> 403' "$(post_sync "$W/token-proibido.json")" 403

check 'busca Bling por 2 termos -> 200' "$(get "$BASE?produtos=camiseta%20holy" 'PAINELSID=vend250')" 200
check 'busca informa fonte Bling' "$(jv "$J" "d['fonte']")" bling
check 'busca ignora pai V e inativo' "$(jv "$J" "[x['id'] for x in d['produtos']]")" '[103, 102, 101, 104]'
check 'busca ordenada por nome/código' "$(jv "$J" "[x['nome'] for x in d['produtos']] == sorted(x['nome'] for x in d['produtos'])")" True
check 'busca traz campos da lista' "$(jv "$J" "all(all(k in x for k in ('sku','nome','preco','estoque')) for x in d['produtos'])")" True
check 'busca sem acento encontra ORAÇÃO' "$(get "$BASE?produtos=oracao" 'PAINELSID=vend250')" 200
check 'oracao devolve as 3 variações, nunca o pai' "$(jv "$J" "[x['id'] for x in d['produtos']]")" '[103, 102, 101]'

REQ_ANTES="$(cat "$W/bling/count-produtos-lista")"
check 'segundo sync fresco -> 200' "$(post_sync "$W/sync.json")" 200
check 'segundo sync é pulado' "$(jv "$J" "d['pulado']")" fresco
check 'sync fresco não chama fake' "$(cat "$W/bling/count-produtos-lista")" "$REQ_ANTES"
check 'sync forçado -> 200' "$(post_sync "$W/sync-forcar.json")" 200
check 'sync forçado roda 2 páginas' "$(jv "$J" "d['paginas']")" 2
check 'sync pela sessão + csrf -> 200' "$(post "$W/sync-sessao.json")" 200

curl -s -H 'Authorization: Bearer tok' "http://127.0.0.1:$BLING_PORT/produtos?remover=1" >/dev/null
check 'sync após remoção -> 200' "$(post_sync "$W/sync-forcar.json")" 200
check 'segunda rodada remove a linha que sumiu' "$(jv "$J" "d['total']")" 106
check 'variação removida saiu do espelho' "$(sqlite3 "$W/app.sqlite" 'SELECT COUNT(*) FROM bling_produtos WHERE id=103')" 0

sqlite3 "$W/app.sqlite" 'DELETE FROM bling_produtos'
check 'catálogo fallback LI -> 200' "$(get "$BASE?produtos=ab" 'PAINELSID=vend250')" 200
check 'catálogo informa fonte LI' "$(jv "$J" "d['fonte']")" li
check 'catálogo exclui removida' "$(jv "$J" "len(d['produtos'])")" 2
check 'catálogo primeiro preço' "$(jv "$J" "d['produtos'][0]['preco']")" 49.9

printf '%s' '{"chave":"sem-csrf-00000001","modo":"simples","cliente":{"nome":"Maria","whatsapp":"11999990000"}}' > "$W/body.json"
check 'POST sem csrf -> 403' "$(post "$W/body.json")" 403
printf '%s' '{"csrf":"csrf250","chave":"sem-nome-00000001","modo":"simples","cliente":{"nome":"","whatsapp":"11999990000"}}' > "$W/body.json"
check 'POST sem nome -> 400' "$(post "$W/body.json")" 400
check 'campo do nome' "$(jv "$J" "d['campo']")" cliente.nome
printf '%s' '{"csrf":"csrf250","chave":"tel-ruim-00000001","modo":"simples","cliente":{"nome":"Maria","whatsapp":"123"}}' > "$W/body.json"
check 'WhatsApp curto -> 400' "$(post "$W/body.json")" 400

cat > "$W/simples.json" <<'JSON'
{"csrf":"csrf250","chave":"simples-0000000001","modo":"simples","cliente":{"nome":"Maria Teste","whatsapp":"(11) 99999-0000","tipo":"F"},"venda":null}
JSON
check 'cadastro simples -> 200' "$(post "$W/simples.json")" 200
check 'contato criado 777' "$(jv "$J" "d['contato']['id']")" 777
check 'contato não reutilizado' "$(jv "$J" "d['contato']['reutilizado']")" False
check 'sem pedido' "$(jv "$J" "d['pedido']")" None
check 'POST contato nome' "$(jv "$W/bling/post-contatos-1.json" "d['nome']")" 'Maria Teste'
check 'POST contato celular' "$(jv "$W/bling/post-contatos-1.json" "d['celular']")" 11999990000
check 'POST contato mínimos Bling' "$(jv "$W/bling/post-contatos-1.json" "[d['tipo'],d['situacao']]")" "['F', 'A']"
check 'cadastros contato_ok' "$(sqlite3 "$W/app.sqlite" "SELECT status FROM cadastros WHERE chave='simples-0000000001'")" contato_ok
check 'espelho guarda telefone' "$(sqlite3 "$W/clientes.sqlite" 'SELECT telefone FROM clientes WHERE id=900000777')" 11999990000

check 'mesma chave -> 200' "$(post "$W/simples.json")" 200
check 'mesma chave repetido' "$(jv "$J" "d['repetido']")" True
check 'idempotência sem segundo contato' "$(test -e "$W/bling/post-contatos-2.json"; echo $?)" 1

cat > "$W/existe.json" <<'JSON'
{"csrf":"csrf250","chave":"existe-00000000001","modo":"simples","cliente":{"nome":"Já Existe","whatsapp":"11988887777","tipo":"F"},"venda":null}
JSON
check 'contato existente -> 200' "$(post "$W/existe.json")" 200
check 'contato existente id' "$(jv "$J" "d['contato']['id']")" 501
check 'contato reutilizado' "$(jv "$J" "d['contato']['reutilizado']")" True
check 'existente não cria POST' "$(test -e "$W/bling/post-contatos-2.json"; echo $?)" 1
check 'existente devolve o nome do Bling' "$(jv "$J" "d['contato']['nome']")" 'Já Existe'

# 2*4990*0,9=8982; +1000; -500 = 9482 centavos.
cat > "$W/venda.json" <<'JSON'
{"csrf":"csrf250","chave":"venda-000000000001","modo":"simples","cliente":{"nome":"Maria Venda","whatsapp":"11999990000","tipo":"F","bling_contato_id":777},"venda":{"data":"2026-08-28","vendedor_id":15596476923,"situacao_id":779387,"forma_id":1568021,"itens":[{"codigo":"ABC-m","descricao":"Camiseta M","quantidade":2,"valor":49.90,"desconto_pct":10},{"codigo":"XYZ","descricao":"Avulso","quantidade":1,"valor":10,"desconto_pct":0}],"desconto":5,"outras_despesas":0,"parcelas":[{"vencimento":"2026-08-28","valor":47.41},{"vencimento":"2026-09-28","valor":47.41}],"observacoes":"Balcão"}}
JSON
# Plano 274 — contato escolhido não cria um contato novo.
CONT_274="$(find "$W/bling" -name 'post-contatos-*.json' | wc -l | tr -d ' ')"
check 'venda -> 200'  "$(post "$W/venda.json")" 200
check '777 reutilizado' "$(jv "$J" "d['contato']['reutilizado']")" True
check '777 não POSTa contato' "$(find "$W/bling" -name 'post-contatos-*.json' | wc -l | tr -d ' ')" "$CONT_274"
check 'pedido número 64999'  "$(jv "$J" "d['pedido']['numero']")" 64999
P="$W/bling/post-pedidos-1.json"
check 'pedido contato/vendedor/loja' "$(jv "$P" "[d['contato']['id'],d['vendedor']['id'],d['loja']['id']]")" '[777, 15596476923, 203136992]'
check 'pedido sem numeroLoja' "$(jv "$P" "'numeroLoja' in d")" False
check 'produto conhecido resolvido' "$(jv "$P" "d['itens'][0]['produto']['id']")" 9001
check 'produto desconhecido sem produto' "$(jv "$P" "'produto' in d['itens'][1]")" False
check 'descontos enviados' "$(jv "$P" "[d['itens'][0]['desconto'],d['desconto']['valor']]")" '[10, 5]'
check 'forma na parcela' "$(jv "$P" "d['parcelas'][1]['formaPagamento']['id']")" 1568021
check 'parcelas somam 94.82' "$(jv "$P" "round(sum(x['valor'] for x in d['parcelas']),2)")" 94.82
check 'query usou codigos indexados' "$(grep -c 'codigos%5B0%5D=ABC-m' "$W/bling/query-produtos.txt")" 1
check 'espelho pedido Bling' "$(sqlite3 "$W/clientes.sqlite" "SELECT numero||'|'||origem||'|'||vendedor FROM pedidos WHERE numero='B64999'")" 'B64999|bling|Larissa Cardozo'
check 'cadastro pedido_ok' "$(sqlite3 "$W/app.sqlite" "SELECT status FROM cadastros WHERE chave='venda-000000000001'")" pedido_ok

python3 - "$W/venda.json" "$W/parcelas-ruins.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]));d['chave']='parcelas-ruins-0001';d['venda']['parcelas'][1]['valor']=42.59
json.dump(d,open(sys.argv[2],'w'))
PY
check 'parcelas erradas -> 400' "$(post "$W/parcelas-ruins.json")" 400
check 'mensagem cita parcelas' "$(jv "$J" "'parcelas' in d['message'].lower()")" True

cat > "$W/falha.json" <<'JSON'
{"csrf":"csrf250","chave":"retry-pedido-000001","modo":"simples","cliente":{"nome":"Maria Retry","whatsapp":"11999990000","tipo":"F","bling_contato_id":777},"venda":{"data":"2026-08-28","vendedor_id":15596476923,"situacao_id":779387,"forma_id":1568021,"itens":[{"codigo":"FALHA","descricao":"Item ruim","quantidade":1,"valor":10,"desconto_pct":0}],"desconto":0,"outras_despesas":0,"parcelas":[{"vencimento":"2026-08-28","valor":10}],"observacoes":""}}
JSON
check 'pedido falho -> 502' "$(post "$W/falha.json")" 502
check 'falha na etapa pedido' "$(jv "$J" "d['etapa']")" pedido
check 'falha devolve contato 777' "$(jv "$J" "d['contato_id']")" 777
check 'status pedido_erro' "$(sqlite3 "$W/app.sqlite" "SELECT status FROM cadastros WHERE chave='retry-pedido-000001'")" pedido_erro
ANTES="$(find "$W/bling" -name 'post-contatos-*.json' | wc -l | tr -d ' ')"
python3 - "$W/falha.json" "$W/retry.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]));d['cliente']['bling_contato_id']=999;d['venda']['itens'][0].update(codigo='ABC-m',descricao='Camiseta M',valor=49.9);d['venda']['parcelas'][0]['valor']=49.9
json.dump(d,open(sys.argv[2],'w'))
PY
check 'retry mesma chave -> 200' "$(post "$W/retry.json")" 200
DEPOIS="$(find "$W/bling" -name 'post-contatos-*.json' | wc -l | tr -d ' ')"
check 'retry não cria contato' "$DEPOIS" "$ANTES"

# Totais do PHP com as MESMAS fixtures do test-cadastro-totais.mjs (floor(x+0.5) nos dois lados).
check 'PHP totais fixture 13473/1497/13000' "$(php -r 'require $argv[1]; $t=cadastro_totais(["itens"=>[["quantidade"=>3,"valor_c"=>4990,"desconto_pct"=>10]],"desconto_c"=>473,"outras_c"=>0]); echo $t["totalItensC"],"/",$t["descItensC"],"/",$t["totalC"];' "$WEB/inc/cadastro.php")" '13473/1497/13000'
check 'PHP arredonda 500,5 para 501' "$(php -r 'require $argv[1]; echo cadastro_totais(["itens"=>[["quantidade"=>1,"valor_c"=>1001,"desconto_pct"=>50]]])["totalItensC"];' "$WEB/inc/cadastro.php")" 501
check 'PHP 0,036 x 8,75 = 31 (igual ao JS)' "$(php -r 'require $argv[1]; echo cadastro_totais(["itens"=>[["quantidade"=>0.036,"valor_c"=>875,"desconto_pct"=>0]]])["totalItensC"];' "$WEB/inc/cadastro.php")" 31
check 'PHP centavos("1.234") = 123400' "$(php -r 'require $argv[1]; echo _cad_centavos("1.234");' "$WEB/inc/cadastro.php")" 123400

# Timeout no POST do pedido: o Bling criou (8002) mas não respondeu → pedido_incerto; o retry
# com a mesma chave ADOTA o pedido existente em vez de criar outro.
cat > "$W/timeout.json" <<'JSON'
{"csrf":"csrf250","chave":"timeout-000000000001","modo":"simples","cliente":{"nome":"Maria Timeout","whatsapp":"11999990000","tipo":"F"},"venda":{"data":"2026-08-28","vendedor_id":15596476923,"situacao_id":779387,"forma_id":1568021,"itens":[{"codigo":"TIMEOUT","descricao":"Demorado","quantidade":1,"valor":10,"desconto_pct":0}],"desconto":0,"outras_despesas":0,"parcelas":[{"vencimento":"2026-08-28","valor":10}],"observacoes":""}}
JSON
check 'timeout do Bling -> 502' "$(post "$W/timeout.json")" 502
check 'status pedido_incerto' "$(sqlite3 "$W/app.sqlite" "SELECT status FROM cadastros WHERE chave='timeout-000000000001'")" pedido_incerto
sleep 3   # o php -S do Bling falso ainda está no sleep(12) — espera ele liberar
PED_ANTES="$(find "$W/bling" -name 'post-pedidos-*.json' | wc -l | tr -d ' ')"
check 'retry adota o pedido -> 200' "$(post "$W/timeout.json")" 200
check 'retry devolve o pedido já criado' "$(jv "$J" "d['pedido']['numero']")" 65000
PED_DEPOIS="$(find "$W/bling" -name 'post-pedidos-*.json' | wc -l | tr -d ' ')"
check 'retry não POSTa pedido de novo' "$PED_DEPOIS" "$PED_ANTES"
check 'status pedido_ok' "$(sqlite3 "$W/app.sqlite" "SELECT status FROM cadastros WHERE chave='timeout-000000000001'")" pedido_ok

# Chave com request ainda em andamento ('processando') → 409, nada vai pro Bling.
sqlite3 "$W/app.sqlite" "INSERT INTO cadastros(chave,criado_em,criado_por_uid,criado_por_nome,modo,nome,telefone,status) VALUES('processando-00000001','2026-08-28T00:00:00Z','1','x','simples','Em Andamento','11999990000','processando')"
printf '%s' '{"csrf":"csrf250","chave":"processando-00000001","modo":"simples","cliente":{"nome":"Em Andamento","whatsapp":"11999990000"},"venda":null}' > "$W/proc.json"
CONT_ANTES="$(find "$W/bling" -name 'post-contatos-*.json' | wc -l | tr -d ' ')"
check 'chave em processamento -> 409' "$(post "$W/proc.json")" 409
check '409 não cria contato' "$(find "$W/bling" -name 'post-contatos-*.json' | wc -l | tr -d ' ')" "$CONT_ANTES"

check 'lista -> 200' "$(get "$BASE?lista=1" 'PAINELSID=vend250')" 200
check 'lista mais recente tem pedido (o adotado no retry)' "$(jv "$J" "d['cadastros'][0]['bling_numero']")" 65000

# Plano 270: cliente já existente no Bling sem pedido não é "cadastro novo" — some da lista;
# com pedido (bling_numero) continua entrando.
sqlite3 "$W/app.sqlite" "INSERT INTO cadastros(chave,criado_em,criado_por_uid,criado_por_nome,modo,nome,telefone,contato_reutilizado,bling_numero,status) VALUES('reut-sem-pedido-0001','2026-09-04T00:00:00Z','1','x','simples','Sem Pedido','11999990001',1,NULL,'contato_ok')"
sqlite3 "$W/app.sqlite" "INSERT INTO cadastros(chave,criado_em,criado_por_uid,criado_por_nome,modo,nome,telefone,contato_reutilizado,bling_numero,status) VALUES('reut-com-pedido-0001','2026-09-04T00:00:01Z','1','x','simples','Com Pedido','11999990002',1,123,'pedido_ok')"
ID_REMOVER="$(sqlite3 "$W/app.sqlite" "SELECT id FROM cadastros WHERE chave='reut-com-pedido-0001'")"
check 'lista -> 200 (270)' "$(get "$BASE?lista=1" 'PAINELSID=vend250')" 200
check 'lista omite reutilizado sem pedido' "$(jv "$J" "any(x['nome']=='Sem Pedido' for x in d['cadastros'])")" False
check 'lista mantém reutilizado com pedido' "$(jv "$J" "any(x['nome']=='Com Pedido' for x in d['cadastros'])")" True

# Plano 270: remover só a linha local (sessão + csrf; nunca mexe no Bling).
printf '%s' "{\"action\":\"remover\",\"id\":$ID_REMOVER}" > "$W/remover-sem-csrf.json"
check 'remover sem csrf -> 403' "$(post "$W/remover-sem-csrf.json")" 403
printf '%s' '{"action":"remover","id":0,"csrf":"csrf250"}' > "$W/remover-id0.json"
check 'remover id 0 -> 400' "$(post "$W/remover-id0.json")" 400
printf '%s' '{"action":"remover","id":"abc","csrf":"csrf250"}' > "$W/remover-idabc.json"
check 'remover id abc -> 400' "$(post "$W/remover-idabc.json")" 400
printf '%s' "{\"action\":\"remover\",\"id\":$ID_REMOVER,\"csrf\":\"csrf250\"}" > "$W/remover-ok.json"
check 'remover com csrf -> 200' "$(post "$W/remover-ok.json")" 200
check 'remover devolve ok' "$(jv "$J" "d['ok']")" True
get "$BASE?lista=1" 'PAINELSID=vend250' >/dev/null
check 'linha removida some da lista' "$(jv "$J" "any(x['id']==$ID_REMOVER for x in d['cadastros'])")" False

# Plano 274 — id inexistente, autoridade da linha no retry e busca mesclada.
python3 - "$W/venda.json" "$W/inexistente.json" <<'PY274'
import json,sys
d=json.load(open(sys.argv[1]));d['chave']='inexistente-274-0001';d['cliente']['bling_contato_id']=999
json.dump(d,open(sys.argv[2],'w'))
PY274
CONT_274="$(find "$W/bling" -name 'post-contatos-*.json' | wc -l | tr -d ' ')"
PED_274="$(find "$W/bling" -name 'post-pedidos-*.json' | wc -l | tr -d ' ')"
check '999 -> erro' "$(post "$W/inexistente.json")" 400
check '999 etapa contato' "$(jv "$J" "d.get('etapa')")" contato
check '999 mensagem' "$(jv "$J" "d.get('message')")" 'Cliente não encontrado no Bling.'
check '999 status contato_erro' "$(sqlite3 "$W/app.sqlite" "SELECT status FROM cadastros WHERE chave='inexistente-274-0001'")" contato_erro
check '999 não POSTa contato' "$(find "$W/bling" -name 'post-contatos-*.json' | wc -l | tr -d ' ')" "$CONT_274"
check '999 não POSTa pedido' "$(find "$W/bling" -name 'post-pedidos-*.json' | wc -l | tr -d ' ')" "$PED_274"
check 'clientes sem sessão -> 401' "$(get "$BASE?clientes=bi")" 401
check 'clientes membro -> 403' "$(get "$BASE?clientes=bi" 'PAINELSID=membro250')" 403
# Telefones diferentes: só a guarda por bling_id pode eliminar a duplicata 777.
sqlite3 "$W/clientes.sqlite" "UPDATE clientes SET nome='Bianca Sofia local',telefone='11900001111' WHERE id=900000777; UPDATE clientes SET nome='jáexiste' WHERE id=900000501; INSERT INTO clientes(id,nome,telefone,email,cpf,origem) VALUES(274,'Bianca Site','(11) 97777-6666','sofia@site.test','12345678901','li')"
check 'busca bianca -> 200' "$(get "$BASE?clientes=bianca" 'PAINELSID=vend250')" 200
check 'bianca fonte Bling' "$(jv "$J" "d['fonte']")" bling
check 'busca tem 777 Bling' "$(jv "$J" "any(x['bling_id']==777 and x['origem']=='bling' for x in d['clientes'])")" True
check '777 sem duplicata por bling_id' "$(jv "$J" "sum(x['bling_id']==777 for x in d['clientes'])")" 1
check 'mesmo telefone sem duplicata Site' "$(jv "$J" "len(d['clientes'])")" 1
check 'busca curta só local' "$(get "$BASE?clientes=bi" 'PAINELSID=vend250')" 200
check 'busca curta fonte local' "$(jv "$J" "d['fonte']")" local
check 'Site sem bling_id' "$(jv "$J" "any(x['origem']=='li' and x['bling_id'] is None for x in d['clientes'])")" True
check 'jáexiste só no espelho -> 200' "$(get "$BASE?clientes=j%C3%A1existe" 'PAINELSID=vend250')" 200
check 'jáexiste fonte válida' "$(jv "$J" "d['ok'] and d['fonte'] in ('local','bling')")" True
check 'offset local 501' "$(jv "$J" "d['clientes'][0]['bling_id']")" 501
check 'termos em AND' "$(get "$BASE?clientes=Sofia%20local" 'PAINELSID=vend250')" 200
check 'AND encontra só os dois termos' "$(jv "$J" "len(d['clientes'])==1 and d['clientes'][0]['bling_id']==777")" True
check 'busca por email local' "$(get "$BASE?clientes=sofia%40site.test" 'PAINELSID=vend250')" 200
check 'email encontra Site' "$(jv "$J" "any(x['id']==274 for x in d['clientes'])")" True
check 'busca telefone normalizado' "$(get "$BASE?clientes=1197777" 'PAINELSID=vend250')" 200
check 'telefone encontra Site' "$(jv "$J" "d['clientes'][0]['id']")" 274
check 'contato 777 -> 200' "$(get "$BASE?contato=777" 'PAINELSID=vend250')" 200
check 'contato 777 nome' "$(jv "$J" "d['cliente']['nome']")" 'Bianca Sofia de Souza Vilas Boas'
check 'contato 999 -> 404' "$(get "$BASE?contato=999" 'PAINELSID=vend250')" 404
touch "$W/bling/busca-fora"
check 'Bling fora busca -> 200' "$(get "$BASE?clientes=Bianca%20local" 'PAINELSID=vend250')" 200
check 'Bling fora fonte local' "$(jv "$J" "d['fonte']")" local
check 'Bling fora preserva local' "$(jv "$J" "d['clientes'][0]['bling_id']")" 777
rm "$W/bling/busca-fora"

if [ "$falhas" -gt 0 ]; then echo "test-cadastro: $falhas FALHA(S)"; tail -100 "$W/srv.log"; exit 1; fi
echo 'test-cadastro: TODOS OS CHECKS PASSARAM'
