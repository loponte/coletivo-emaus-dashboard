#!/usr/bin/env bash
# Teste HTTP completo do espelho e da inclusão financeira (Plano 251).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT="${FIN_PORT:-8252}"; BLING_PORT="${FIN_BLING_PORT:-8253}"
for pt in "$PORT" "$BLING_PORT"; do if (echo >/dev/tcp/127.0.0.1/"$pt") 2>/dev/null; then echo "porta $pt ocupada — use FIN_PORT/FIN_BLING_PORT"; exit 1; fi; done
trap 'for pid in "${SRV_PID:-}" "${BLING_PID:-}"; do [ -n "$pid" ] && kill "$pid" 2>/dev/null; done; rm -rf "$W"' EXIT
mkdir -p "$W/sessions" "$W/data" "$W/bling"; : > "$W/bling/hits.txt"
falhas=0
check(){ if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }
jv(){ python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(eval(sys.argv[2]))' "$1" "$2"; }

cat > "$W/painel-config.php" <<PHP
<?php return [
 'APP_NAME'=>'t','OWNER_EMAIL'=>'admin@teste.local','OWNER_NAME'=>'Admin Teste','DB_PATH'=>'$W/app.sqlite',
 'DATA_DIR'=>'$W/data','PRIV_DIR'=>'$W','FICHA_DIR'=>'$W','CLIENTES_DB_PATH'=>'$W/clientes.sqlite',
 'LOJA_WEBHOOK_TOKEN'=>'t','OP_TOKEN_SECRET'=>'t','OP_BASE_URL'=>'http://127.0.0.1:$PORT/op.php',
 'SESSION_NAME'=>'PAINELSID','SESSION_IDLE'=>86400,'SESSION_ABSOLUTE'=>86400,'SESSION_PATH'=>'$W/sessions',
 'OTP_PEPPER'=>'p','OTP_TTL'=>600,'OTP_MAX_ATTEMPTS'=>5,'OTP_MAX_SENDS'=>5,'OTP_RESEND_WINDOW'=>3600,
 'LOJA_API_KEY'=>'','LOJA_APP_KEY'=>'','GOOGLE_CLIENT_ID'=>'x','MAIL'=>['PROVIDER'=>'log','FROM_EMAIL'=>'a@b.c','FROM_NAME'=>'x','RESEND_API_KEY'=>'','BREVO_API_KEY'=>''],
 'BLING_CLIENT_ID'=>'cid','BLING_CLIENT_SECRET'=>'secret','BLING_API_BASE'=>'http://127.0.0.1:$BLING_PORT',
 'BLING_TOKEN_PATH'=>'$W/bling_token.json',
 'BLING_THROTTLE_S'=>0.01];   /* Plano 254: 0,4 s reais não deixariam 103 detalhes caberem no orçamento do teste */
PHP
printf '%s' '{"access_token":"tok","refresh_token":"ref","expires_in":21600,"obtido_em":9999999999}' > "$W/bling_token.json"
PAINEL_CONFIG="$W/painel-config.php" php -r 'require $argv[1];db();' "$WEB/inc/bootstrap.php"
sqlite3 "$W/app.sqlite" "INSERT INTO users(email,name,role,active) VALUES('vend@teste.local','Vendedor','vendedor',1)"
UID_ADMIN="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='admin'")"; UID_VEND="$(sqlite3 "$W/app.sqlite" "SELECT id FROM users WHERE role='vendedor'")"
mk_session(){ local now;now="$(date +%s)";printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:7:"csrf251";' "$2" "$now" "$now" > "$1"; }
mk_session "$W/sessions/sess_admin251" "$UID_ADMIN"; mk_session "$W/sessions/sess_vend251" "$UID_VEND"

cat > "$W/bling/router.php" <<'PHP'
<?php
header('Content-Type: application/json');if(($_SERVER['HTTP_AUTHORIZATION']??'')!=='Bearer tok'){http_response_code(401);exit('{}');}
$w=getenv('FIN_W');$path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);$method=$_SERVER['REQUEST_METHOD'];
$hit=$path.(isset($_GET['idsContatos'])?'?ids':'');file_put_contents("$w/bling/hits.txt","$method $hit\n",FILE_APPEND);   // Plano 254: distingue o lote
function out($d,$s=200){http_response_code($s);exit(json_encode($d));}
function savep($kind,$w,$raw){$files=glob("$w/bling/post-$kind-*.json");$n=count($files)+1;file_put_contents("$w/bling/post-$kind-$n.json",$raw);}
if($method==='GET'&&$path==='/formas-pagamentos')out(['data'=>[['id'=>4139559,'descricao'=>'Pagali Pix']]]);
if($method==='GET'&&$path==='/formas-pagamentos/4139559')out(['data'=>['id'=>4139559,'descricao'=>'Pagali Pix','taxas'=>['aliquota'=>1,'valor'=>0,'prazo'=>0]]]);
if($method==='GET'&&$path==='/categorias/receitas-despesas')out(['data'=>[['id'=>81,'descricao'=>'Despesas gerais','tipo'=>1],['id'=>92,'descricao'=>'Vendas','tipo'=>2]]]);
if($method==='GET'&&$path==='/contas-contabeis')out(['data'=>[['id'=>71,'descricao'=>'Bradesco']]]);
if($method==='GET'&&$path==='/contas/receber'){$p=(int)($_GET['pagina']??1);$rows=[];$ini=$p===1?0:100;$n=$p===1?100:3;
 /* Date-drift (22/09/2026): era '2026-09-20' fixo — a partir dessa data virava passado de
    verdade e TODAS as contas k>=1 (situacao=1, não paga) contavam como "atrasada" no teste
    de baixo (linha ~106), não só a k===0 (2026-08-01, a ÚNICA atrasada esperada, que continua
    fixa de propósito: já é passado hoje e só fica mais passado). +30 dias a partir de AGORA
    nunca vence — a janela ATE (também relativa agora, ver abaixo) sempre cobre esses 30 dias. */
 for($i=0;$i<$n;$i++){$k=$ini+$i;$rows[]=['id'=>1000+$k,'situacao'=>$k===0?1:($k%4===0?2:1),'vencimento'=>$k===0?'2026-08-01':date('Y-m-d', strtotime('+30 days')),'valor'=>$k===0?105.65:10,
  'dataEmissao'=>'2026-07-01','contato'=>['id'=>2000+$k,'nome'=>$k===0?'Manuela Manzioli':"Cliente $k",'numeroDocumento'=>"DOC-$k"],
  'formaPagamento'=>['id'=>4139559],'contaContabil'=>['id'=>71,'descricao'=>'Bradesco'],'origem'=>['numero'=>"NF-$k",'url'=>"https://example.test/$k",'tipoOrigem'=>'Venda']];}out(['data'=>$rows]);}
if($method==='GET'&&$path==='/contas/pagar'&&isset($_GET['idContato'])){
 out(['data'=>is_file("$w/bling/pagar-902-criada")&&(string)$_GET['idContato']==='777'?[['id'=>902,'situacao'=>1,'vencimento'=>'2026-09-15','valor'=>33.3,'contato'=>['id'=>777]]]:[]]);}
if($method==='GET'&&$path==='/contas/pagar'){$rows=[
 ['id'=>501,'situacao'=>1,'vencimento'=>'2026-08-10','valor'=>50,'contato'=>['id'=>601],'formaPagamento'=>['id'=>4139559]],
 ['id'=>502,'situacao'=>2,'vencimento'=>'2026-09-10','valor'=>75,'contato'=>['id'=>602],'formaPagamento'=>['id'=>4139559]],
 ['id'=>503,'situacao'=>1,'vencimento'=>'2026-09-11','valor'=>80,'contato'=>['id'=>603],'formaPagamento'=>['id'=>4139559]],
 ['id'=>504,'situacao'=>1,'vencimento'=>'2026-09-12','valor'=>90,'contato'=>['id'=>604],'formaPagamento'=>['id'=>4139559]]];if(is_file("$w/bling/remover.flag"))$rows=array_slice($rows,0,1);out(['data'=>$rows]);}
/* Plano 254: o 1º GET do detalhe 501 leva 429 — prova o retry único do bling_get. */
if($method==='GET'&&$path==='/contas/pagar/501'&&!is_file("$w/bling/429-501")){file_put_contents("$w/bling/429-501",'1');out(['error'=>['description'=>'rate limit']],429);}
if($method==='GET'&&preg_match('#^/contas/pagar/(501|502|503|504)$#',$path,$m))out(['data'=>['id'=>(int)$m[1],'historico'=>"Histórico $m[1]",'numeroDocumento'=>"P-$m[1]",'dataEmissao'=>'2026-08-01','competencia'=>'2026-08-01','saldo'=>25,'portador'=>['id'=>71],'categoria'=>['id'=>81]]]);
if($method==='GET'&&preg_match('#^/contas/receber/(\d+)$#',$path,$m))out(['data'=>['id'=>(int)$m[1],'historico'=>"Hist R $m[1]",'numeroDocumento'=>"R-$m[1]",'competencia'=>'2026-07-01','saldo'=>0]]);
if($method==='GET'&&$path==='/contas/pagar/901')out(['data'=>['id'=>901,'situacao'=>1,'vencimento'=>'2026-09-15','valor'=>99.9,'contato'=>['id'=>777],'formaPagamento'=>['id'=>4139559],'historico'=>'Conta criada no teste','numeroDocumento'=>'NOVO-1','dataEmissao'=>'2026-08-31','competencia'=>'2026-08-31','saldo'=>99.9,'portador'=>['id'=>71],'categoria'=>['id'=>81],'borderos'=>[],'numeroBanco'=>'0341','ocorrencia'=>['tipo'=>1]]]);
if($method==='GET'&&preg_match('#^/contatos/(601|602)$#',$path,$m))out(['data'=>['id'=>(int)$m[1],'nome'=>$m[1]==='601'?'Fornecedor Um':'Fornecedor Dois']]);
/* Plano 262: excluído aparece só no GET individual; o 604 sumiu de vez. */
if($method==='GET'&&$path==='/contatos/603')out(['data'=>['id'=>603,'nome'=>'Fornecedor Excluido','situacao'=>'E']]);
if($method==='GET'&&$path==='/contatos/604')out(['error'=>['description'=>'not found']],404);
/* Plano 254: lote de nomes — devolve SÓ os ids pedidos que existem (601/602), como o Bling real. */
if($method==='GET'&&$path==='/contatos'&&isset($_GET['idsContatos'])){$nomes=[601=>'Fornecedor Um',602=>'Fornecedor Dois'];$outL=[];
 foreach((array)$_GET['idsContatos'] as $id){$id=(int)$id;if(isset($nomes[$id]))$outL[]=['id'=>$id,'nome'=>$nomes[$id]];}out(['data'=>$outL]);}
if($method==='GET'&&$path==='/contatos')out(['data'=>[['id'=>777,'nome'=>'Luciana Fornecedora','numeroDocumento'=>'123']]]);
if($method==='POST'&&$path==='/contas/pagar'){$raw=file_get_contents('php://input');savep('contas-pagar',$w,$raw);$j=json_decode($raw,true);
 if(($j['historico']??'')==='TIMEOUT'){file_put_contents("$w/bling/pagar-902-criada",'1');sleep(12);out(['data'=>['id'=>902]]);}   // criou, mas o cliente já desistiu (10 s)
 out(['data'=>['id'=>901]]);}
if($method==='GET'&&$path==='/contas/pagar/902')out(['data'=>['id'=>902,'situacao'=>is_file("$w/bling/baixado-pagar-902")?2:1,'vencimento'=>'2026-09-15','valor'=>33.3,'contato'=>['id'=>777],'historico'=>'TIMEOUT','dataEmissao'=>'2026-08-31','competencia'=>'2026-08-31']]);
if($method==='POST'&&$path==='/contas/pagar/901/baixar'){$raw=file_get_contents('php://input');savep('baixar',$w,$raw);out(['data'=>[]]);}
/* Plano 277 — escrita: PUT edita, POST /contas/receber inclui e /baixar dá baixa em qualquer
   conta. O corpo de cada uma fica em arquivo para o teste conferir chave por chave. */
if($method==='PUT'&&preg_match('#^/contas/(pagar|receber)/(\d+)$#',$path,$m)){
 file_put_contents("$w/put-$m[1]-$m[2].json",file_get_contents('php://input'));out(['data'=>['id'=>(int)$m[2]]]);}
if($method==='POST'&&$path==='/contas/receber'){$raw=file_get_contents('php://input');savep('contas-receber',$w,$raw);out(['data'=>['id'=>777]]);}
if($method==='POST'&&preg_match('#^/contas/(pagar|receber)/(\d+)/baixar$#',$path,$m)){
 file_put_contents("$w/baixar-$m[1]-$m[2].json",file_get_contents('php://input'));
 file_put_contents("$w/bling/baixado-$m[1]-$m[2]",'1');out(['data'=>[]]);}
out(['error'=>['description'=>'not found']],404);
PHP

FIN_W="$W" php -S "127.0.0.1:$BLING_PORT" -t "$W/bling" "$W/bling/router.php" >>"$W/srv.log" 2>&1 & BLING_PID=$!
PAINEL_CONFIG="$W/painel-config.php" php -S "127.0.0.1:$PORT" -t "$WEB" >>"$W/srv.log" 2>&1 & SRV_PID=$!
for pt in "$PORT" "$BLING_PORT";do for _ in $(seq 1 50);do if(echo >/dev/tcp/127.0.0.1/"$pt")2>/dev/null;then break;fi;sleep .1;done;done
if [ "${FIN_KEEP_ALIVE:-0}" = 1 ];then echo "BANCADA_FINANCEIRO=$W";while :;do sleep 30;done;fi

# Date-drift (22/09/2026): ATE era '2026-09-30' fixo — a partir de outubro a janela parava de
# cobrir o vencimento "+30 dias" acima e os totais (linha ~99) quebravam junto. +60 dias a
# partir de AGORA sempre sobra folga. DE fica fixo: passado só cresce, nunca sai da janela.
# php (não `date -v`/`date -d`): portável entre macOS (BSD date) e o Linux do CI.
BASE="http://127.0.0.1:$PORT/api/financeiro.php";J="$W/out.json";COOKIE='PAINELSID=admin251';DE='2026-07-01'
ATE="$(php -r 'echo date("Y-m-d", strtotime("+60 days"));')"
# Achado ao simular data futura (ver commit): esta fixture também dependia de ATE fixo — com
# vencimento fixo '2026-12-31' ela ficava FORA da janela só até ATE virar relativo e crescer
# até alcançá-la (a partir de ~1º/11, ATE=+60d já passa de 31/12). +150 dias mantém 90 dias de
# folga além de ATE pra sempre, sem depender de qual "hoje" o teste rodar.
FORA_JANELA="$(php -r 'echo date("Y-m-d", strtotime("+150 days"));')"
hits(){ wc -l < "$W/bling/hits.txt" | tr -d ' '; }
get(){ curl -s -o "$J" -w '%{http_code}|%{time_total}' -b "${2:-$COOKIE}" "$1"; }
post(){ curl -s -o "$J" -w '%{http_code}' -b "${2:-$COOKIE}" -H 'Content-Type: application/json' --data-binary "$1" "$BASE"; }

R="$(get "$BASE?tipo=receber&de=$DE&ate=$ATE")";check 'GET inicial -> 200' "${R%%|*}" 200;check 'GET inicial vazio' "$(jv "$J" "[len(d['rows']),d['sync']['concluido_em']]")" '[0, None]';check 'GET inicial sem Bling' "$(hits)" 0
SYNC_R="{\"action\":\"sync\",\"tipo\":\"receber\",\"de\":\"$DE\",\"ate\":\"$ATE\",\"csrf\":\"csrf251\"}"
check 'sync receber -> 200' "$(post "$SYNC_R")" 200;check 'sync completo e 103 linhas' "$(jv "$J" "[d['parcial'],d['linhas']]")" '[False, 103]';check 'espelho receber tem 103' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM bling_contas WHERE tipo='receber'")" 103
# Plano 254: receber também ganha o detalhe (histórico) no mesmo sync.
check 'receber com histórico do detalhe (103)' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM bling_contas WHERE tipo='receber' AND historico LIKE 'Hist R %'")" 103
check 'taxa e líquido da Manuela' "$(sqlite3 "$W/app.sqlite" "SELECT printf('%.2f|%.2f',taxa,liquido) FROM bling_contas WHERE tipo='receber' AND id=1000")" '1.06|104.59'
H="$(hits)";R="$(get "$BASE?tipo=receber&de=$DE&ate=$ATE&per=200")";COD="${R%%|*}";TEMPO="${R#*|}";check 'GET espelho -> 200' "$COD" 200;check 'totais das 103' "$(jv "$J" "d['totais']['n']")" 103;check 'totais taxa/líquido somados' "$(jv "$J" "d['totais']['taxa']>0 and d['totais']['liquido']>0")" True;check 'GET não chamou Bling' "$(hits)" "$H"
python3 - "$TEMPO" <<'PY' || { echo "  FALHA  GET levou ${TEMPO}s (limite 0,3s)"; falhas=$((falhas+1)); }
import sys
assert float(sys.argv[1]) < .3
print(f"  ok  GET com 103 linhas em {float(sys.argv[1]):.6f}s")
PY
check 'pesquisa Manuela' "$(get "$BASE?tipo=receber&de=$DE&ate=$ATE&q=Manuela" >/dev/null;jv "$J" "d['totais']['n']")" 1
check 'filtro atrasada' "$(get "$BASE?tipo=receber&de=$DE&ate=$ATE&situacao=atrasada" >/dev/null;jv "$J" "d['totais']['n']")" 1
check 'filtro forma' "$(get "$BASE?tipo=receber&de=$DE&ate=$ATE&forma=4139559&per=200" >/dev/null;jv "$J" "d['totais']['n']")" 103

sqlite3 "$W/app.sqlite" "INSERT INTO bling_contas(tipo,id,vencimento,valor,situacao,visto_em,atualizado_em) VALUES('pagar',999,'$FORA_JANELA',1,1,'2000-01-01T00:00:00+00:00','2000-01-01T00:00:00+00:00')"
SYNC_P="{\"action\":\"sync\",\"tipo\":\"pagar\",\"de\":\"$DE\",\"ate\":\"$ATE\",\"csrf\":\"csrf251\"}"
check 'sync pagar -> 200' "$(post "$SYNC_P")" 200;check 'pagar com histórico e nome' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM bling_contas WHERE tipo='pagar' AND historico IS NOT NULL AND contato_nome IS NOT NULL")" 4;check 'cache de contatos tem 2' "$(sqlite3 "$W/app.sqlite" 'SELECT COUNT(*) FROM bling_contatos WHERE id IN (601,602)')" 2
# Plano 262: o lote omite 603/604; fallback resolve o excluído e encerra o ausente com ''.
check 'contato excluído 603 resolvido no GET individual' "$(sqlite3 "$W/app.sqlite" "SELECT contato_nome FROM bling_contas WHERE tipo='pagar' AND id=503")" 'Fornecedor Excluido'
check 'contato ausente 604 gravado como vazio, não NULL' "$(sqlite3 "$W/app.sqlite" "SELECT CASE WHEN contato_nome='' THEN 'vazio' WHEN contato_nome IS NULL THEN 'null' ELSE contato_nome END FROM bling_contas WHERE tipo='pagar' AND id=504")" vazio
check 'pagar concluído após fallback' "$(sqlite3 "$W/app.sqlite" "SELECT CASE WHEN concluido_em IS NOT NULL THEN 1 ELSE 0 END FROM financeiro_sync WHERE tipo='pagar'")" 1
check 'fallback individual: 1 GET em 603/604 e 0 em 601' "$(python3 -c "h=open('$W/bling/hits.txt').read().splitlines();print(h.count('GET /contatos/603'),h.count('GET /contatos/604'),h.count('GET /contatos/601'))")" '1 1 0'
check 'cache tem 603 e não tem 604' "$(sqlite3 "$W/app.sqlite" "SELECT (SELECT COUNT(*) FROM bling_contatos WHERE id=603)||'|'||(SELECT COUNT(*) FROM bling_contatos WHERE id=604)")" '1|0'
# Plano 254: nomes vieram em UMA chamada de lote (idsContatos[]), nunca 1 GET por contato;
# e o 429 do detalhe 501 foi repetido uma vez (2 GETs no hits) sem derrubar o histórico.
check 'nomes em lote: >=1 GET /contatos?ids e 0 GET /contatos/601' "$(python3 -c "import sys;h=open('$W/bling/hits.txt').read().splitlines();print(int(h.count('GET /contatos?ids')>=1), h.count('GET /contatos/601'))")" '1 0'
check '429 no 501: 2 GETs e histórico preenchido' "$(grep -c '^GET /contas/pagar/501$' "$W/bling/hits.txt")|$(sqlite3 "$W/app.sqlite" "SELECT historico FROM bling_contas WHERE tipo='pagar' AND id=501")" '2|Histórico 501'
DET="$(grep -Ec '^GET /contas/pagar/(501|502|503|504)$' "$W/bling/hits.txt")";check 'segundo sync pagar -> 200' "$(post "$SYNC_P")" 200;check 'detalhes não foram rebuscados' "$(grep -Ec '^GET /contas/pagar/(501|502|503|504)$' "$W/bling/hits.txt")" "$DET"
sqlite3 "$W/app.sqlite" "UPDATE financeiro_sync SET lock_ate=$(($(date +%s)+60)) WHERE tipo='pagar'";H="$(hits)";check 'lock -> 200' "$(post "$SYNC_P")" 200;check 'lock em andamento' "$(jv "$J" "d['em_andamento']")" True;check 'lock sem hits' "$(hits)" "$H";sqlite3 "$W/app.sqlite" "UPDATE financeiro_sync SET lock_ate=0 WHERE tipo='pagar'"
check 'conta FORA da janela sobrevive ao sync' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM bling_contas WHERE tipo='pagar' AND id=999")" 1
touch "$W/bling/remover.flag";check 'sync remoção -> 200' "$(post "$SYNC_P")" 200;check 'conta sumida foi removida' "$(sqlite3 "$W/app.sqlite" "SELECT COUNT(*) FROM bling_contas WHERE tipo='pagar' AND id IN(501,502)")" 1

check 'incluir sem csrf -> 403' "$(post '{"action":"incluir","tipo":"pagar","chave":"sem-csrf-00000001","conta":{}}')" 403
check 'vendedor -> 403' "$(post '{"action":"incluir","tipo":"pagar","csrf":"csrf251","chave":"vend-0000000000001","conta":{}}' 'PAINELSID=vend251')" 403
check 'valor zero -> 400' "$(post '{"action":"incluir","tipo":"pagar","csrf":"csrf251","chave":"zero-0000000000001","conta":{"contato_id":777,"valor":0}}')" 400;check 'valor zero tem campo' "$(jv "$J" "d['campo']")" valor
check 'baixa sem portador -> 400' "$(post '{"action":"incluir","tipo":"pagar","csrf":"csrf251","chave":"baixa-ruim-000001","conta":{"contato_id":777,"contato_nome":"Luciana","valor":10,"emissao":"2026-08-31","competencia":"2026-08-31","vencimento":"2026-09-15","historico":"Teste","dar_baixa":true}}')" 400
INC_A='{"action":"incluir","tipo":"pagar","csrf":"csrf251","chave":"inclui-A-000000001","conta":{"contato_id":777,"contato_nome":"Luciana Fornecedora","valor":"99,90","emissao":"2026-08-31","competencia":"2026-08-31","vencimento":"2026-09-15","historico":"Conta criada no teste","forma_id":4139559,"portador_id":71,"categoria_id":81,"dar_baixa":false}}'
check 'incluir válido -> 200' "$(post "$INC_A")" 200;check 'incluir id 901' "$(jv "$J" "d['id']")" 901;P="$W/bling/post-contas-pagar-1.json";check 'payload mínimo correto' "$(jv "$P" "[d['situacao'],d['vencimento']==d['vencimentoOriginal'],d['contato']['id'],d['historico'],'numeroBanco' in d,'borderos' in d]")" '[1, True, 777, '\''Conta criada no teste'\'', False, False]';check '901 entrou no espelho' "$(sqlite3 "$W/app.sqlite" "SELECT historico FROM bling_contas WHERE tipo='pagar' AND id=901")" 'Conta criada no teste'
check 'mesma chave -> 200' "$(post "$INC_A")" 200;check 'mesma chave repetida' "$(jv "$J" "d['repetido']")" True;check 'sem segundo POST' "$(find "$W/bling" -name 'post-contas-pagar-*.json'|wc -l|tr -d ' ')" 1
INC_B='{"action":"incluir","tipo":"pagar","csrf":"csrf251","chave":"inclui-B-000000001","conta":{"contato_id":777,"contato_nome":"Luciana Fornecedora","valor":20,"emissao":"2026-08-31","competencia":"2026-08-31","vencimento":"2026-09-15","historico":"Baixar agora","forma_id":4139559,"portador_id":71,"categoria_id":81,"dar_baixa":true}}'
check 'incluir e baixar -> 200' "$(post "$INC_B")" 200;check 'baixada true' "$(jv "$J" "d['baixada']")" True;B="$W/bling/post-baixar-1.json";check 'payload da baixa' "$(jv "$B" "[bool(d['data']),d['usarDataVencimento'],d['portador']['id'],d['categoria']['id'],d['historico']]")" "[True, False, 71, 81, 'Baixar agora']"
check 'buscar contatos -> 200' "$(get "$BASE?contatos=Luc" >/dev/null;echo 200)" 200;check 'contato remoto retornou' "$(jv "$J" "d['contatos'][0]['nome']")" 'Luciana Fornecedora';check 'contato remoto gravado' "$(sqlite3 "$W/app.sqlite" 'SELECT nome FROM bling_contatos WHERE id=777')" 'Luciana Fornecedora'

# Timeout no POST /contas/pagar: o Bling CRIA (902) mas não responde em 10 s → 'incerto'; o retry
# com a mesma chave procura por contato+emissão e ADOTA a 902 — sem 2º POST, sem conta em dobro.
INC_T='{"action":"incluir","tipo":"pagar","csrf":"csrf251","chave":"inclui-T-000000001","conta":{"contato_id":777,"contato_nome":"Luciana Fornecedora","valor":33.3,"emissao":"2026-08-31","competencia":"2026-08-31","vencimento":"2026-09-15","historico":"TIMEOUT"}}'
check 'incluir com timeout -> 502' "$(post "$INC_T")" 502
check 'status incerto' "$(sqlite3 "$W/app.sqlite" "SELECT status FROM financeiro_inclusoes WHERE chave='inclui-T-000000001'")" incerto
sleep 3   # o php -S do Bling falso ainda dorme os 12 s
POSTS_ANTES="$(find "$W/bling" -name 'post-contas-pagar-*.json' | wc -l | tr -d ' ')"
check 'retry adota a conta criada -> 200' "$(post "$INC_T")" 200
check 'retry devolve id 902' "$(jv "$J" "d['id']")" 902
check 'retry não POSTa de novo' "$(find "$W/bling" -name 'post-contas-pagar-*.json' | wc -l | tr -d ' ')" "$POSTS_ANTES"
check 'status ok durável' "$(sqlite3 "$W/app.sqlite" "SELECT status||'|'||bling_id FROM financeiro_inclusoes WHERE chave='inclui-T-000000001'")" 'ok|902'
check '902 entrou no espelho' "$(sqlite3 "$W/app.sqlite" "SELECT historico FROM bling_contas WHERE tipo='pagar' AND id=902")" TIMEOUT
# processo morto DEPOIS do POST (id gravado, lease vencida): o retry termina sem POSTar
sqlite3 "$W/app.sqlite" "INSERT INTO financeiro_inclusoes(chave,status,lock_ate,bling_id,criado_em,atualizado_em) VALUES('inclui-M-000000001','processando',0,901,'2026-08-31T00:00:00Z','2026-08-31T00:00:00Z')"
INC_M='{"action":"incluir","tipo":"pagar","csrf":"csrf251","chave":"inclui-M-000000001","conta":{"contato_id":777,"contato_nome":"Luciana Fornecedora","valor":"99,90","emissao":"2026-08-31","competencia":"2026-08-31","vencimento":"2026-09-15","historico":"Retomada"}}'
POSTS_ANTES="$(find "$W/bling" -name 'post-contas-pagar-*.json' | wc -l | tr -d ' ')"
check 'retomada de processo morto -> 200' "$(post "$INC_M")" 200
check 'retomada reaproveita o id' "$(jv "$J" "d['id']")" 901
check 'retomada não POSTa' "$(find "$W/bling" -name 'post-contas-pagar-*.json' | wc -l | tr -d ' ')" "$POSTS_ANTES"
# lock com dono: lock alheio válido → em_andamento; e um sync que termina não zera lock alheio
sqlite3 "$W/app.sqlite" "UPDATE financeiro_sync SET lock_ate=$(($(date +%s)+60)),lock_token='alheio' WHERE tipo='receber'"
check 'lock alheio -> em andamento' "$(post "$SYNC_R" >/dev/null;jv "$J" "d.get('em_andamento')")" True
check 'lock alheio continua de pé' "$(sqlite3 "$W/app.sqlite" "SELECT lock_token FROM financeiro_sync WHERE tipo='receber'")" alheio
sqlite3 "$W/app.sqlite" "UPDATE financeiro_sync SET lock_ate=0,lock_token=NULL WHERE tipo='receber'"

# ================= Plano 277: editar, dar baixa e incluir conta a receber =================
# A lista de categorias está em cache de 24 h desde o 1º sync (só tinha a de despesa); apaga
# para que a de RECEITA (92) entre — é ela que separa conta a pagar de conta a receber.
sqlite3 "$W/app.sqlite" "DELETE FROM bling_cache WHERE chave='fin_categorias'"

ED='{"action":"editar","tipo":"pagar","id":901,"csrf":"csrf251","conta":{"valor":"123,45","historico":"Editado pelo painel"}}'
check '277 editar sem csrf -> 403' "$(post '{"action":"editar","tipo":"pagar","id":901,"conta":{"valor":10}}')" 403
check '277 editar como vendedor -> 403' "$(post "$ED" 'PAINELSID=vend251')" 403
check '277 editar sem nenhum campo -> 400' "$(post '{"action":"editar","tipo":"pagar","id":901,"csrf":"csrf251","conta":{}}')" 400
check '277 editar com forma inexistente -> 400' "$(post '{"action":"editar","tipo":"pagar","id":901,"csrf":"csrf251","conta":{"forma_id":999999}}')" 400
check '277 forma inexistente aponta o campo' "$(jv "$J" "d['campo']")" forma_id
check '277 editar pagar com categoria de RECEITA -> 400' "$(post '{"action":"editar","tipo":"pagar","id":901,"csrf":"csrf251","conta":{"categoria_id":92}}')" 400
check '277 categoria errada aponta o campo' "$(jv "$J" "d['campo']")" categoria_id
check '277 editar -> 200' "$(post "$ED")" 200
check '277 editar devolve a linha nova' "$(jv "$J" "[d['linha']['valor'],d['linha']['historico'],d['linha']['situacao_rotulo']]")" "[123.45, 'Editado pelo painel', 'Em aberto']"
check '277 espelho com o valor novo' "$(sqlite3 "$W/app.sqlite" "SELECT printf('%.2f',valor)||'|'||historico FROM bling_contas WHERE tipo='pagar' AND id=901")" '123.45|Editado pelo painel'
PUT901="$W/put-pagar-901.json"
check '277 PUT sem os campos somente-leitura' "$(jv "$PUT901" "[k for k in ('id','saldo','borderos','numeroBanco','ocorrencia') if k in d]")" '[]'
check '277 PUT com o contato da conta original' "$(jv "$PUT901" "d['contato']['id']")" 777
check '277 PUT com vencimentoOriginal' "$(jv "$PUT901" "d['vencimentoOriginal']")" 2026-09-15
check '277 PUT com valor e histórico novos' "$(jv "$PUT901" "[d['valor'],d['historico']]")" "[123.45, 'Editado pelo painel']"
check '277 GET detalhe traz vencimento_original' "$(get "$BASE?tipo=pagar&detalhe=901" >/dev/null;jv "$J" "d['detalhe']['vencimento_original']")" 2026-09-15

BX='{"action":"baixar","tipo":"pagar","id":902,"csrf":"csrf251","baixa":{"data":"2026-09-20","portador_id":71,"categoria_id":81,"historico":"Baixa pelo painel","juros":"1,50"}}'
check '277 baixar sem csrf -> 403' "$(post '{"action":"baixar","tipo":"pagar","id":902,"baixa":{}}')" 403
check '277 baixar sem categoria -> 400' "$(post '{"action":"baixar","tipo":"pagar","id":902,"csrf":"csrf251","baixa":{"data":"2026-09-20","portador_id":71}}')" 400
check '277 baixa sem categoria aponta o campo' "$(jv "$J" "d['campo']")" categoria_id
check '277 baixar -> 200' "$(post "$BX")" 200
BX902="$W/baixar-pagar-902.json"
check '277 corpo da baixa' "$(jv "$BX902" "[d['data'],d['usarDataVencimento'],d['portador']['id'],d['categoria']['id'],d['historico'],d['juros']]")" "['2026-09-20', False, 71, 81, 'Baixa pelo painel', 1.5]"
check '277 espelho pago depois da baixa' "$(sqlite3 "$W/app.sqlite" "SELECT situacao FROM bling_contas WHERE tipo='pagar' AND id=902")" 2
check '277 linha devolvida já vem paga' "$(jv "$J" "[d['linha']['situacao'],d['linha']['situacao_rotulo']]")" "[2, 'Pago']"

INC_R='{"action":"incluir","tipo":"receber","csrf":"csrf251","chave":"inclui-R-000000001","conta":{"contato_id":777,"contato_nome":"Cliente Novo","valor":"10,00","emissao":"2026-08-31","competencia":"2026-08-31","vencimento":"2026-09-25","historico":"Receber no painel","categoria_id":92}}'
INC_RD='{"action":"incluir","tipo":"receber","csrf":"csrf251","chave":"inclui-RD-00000001","conta":{"contato_id":777,"contato_nome":"Cliente Novo","valor":"10,00","emissao":"2026-08-31","competencia":"2026-08-31","vencimento":"2026-09-25","historico":"Categoria errada","categoria_id":81}}'
check '277 incluir receber com categoria de DESPESA -> 400' "$(post "$INC_RD")" 400
check '277 categoria de despesa aponta o campo' "$(jv "$J" "d['campo']")" categoria_id
check '277 incluir receber -> 200' "$(post "$INC_R")" 200
check '277 incluir receber devolve o id' "$(jv "$J" "d['id']")" 777
check '277 o POST bateu em /contas/receber' "$(grep -c '^POST /contas/receber$' "$W/bling/hits.txt")" 1
check '277 conta a receber entrou no espelho' "$(sqlite3 "$W/app.sqlite" "SELECT historico FROM bling_contas WHERE tipo='receber' AND id=777")" 'Hist R 777'
check '277 tipo inválido no incluir -> 400' "$(post '{"action":"incluir","tipo":"cobrar","csrf":"csrf251","chave":"tipo-ruim-0000001","conta":{}}')" 400

echo "TIME_TOTAL_103=$TEMPO"
if [ "$falhas" -gt 0 ];then echo "test-financeiro-espelho: $falhas FALHA(S)";tail -100 "$W/srv.log";exit 1;fi
echo 'test-financeiro-espelho: TODOS OS CHECKS PASSARAM'
