<?php
/* api/bot_cliente.php — o bot de WhatsApp (a Manu) pergunta, por TELEFONE, o PRIMEIRO NOME do
   cliente e há quantos dias ele comprou. Plano 165 do repo `whatsapp-bot`.

   PÚBLICO por desenho, no molde do api/op.php e do api/webhook_loja_produto.php: o bot roda numa
   máquina local, atrás de IP residencial dinâmico, e não tem sessão de painel. O gate é o token
   compartilhado no header Authorization. NUNCA gate por current_user()/role_can()/csrf_check aqui.

   SOMENTE LEITURA. Nenhuma escrita além do audit() — que é log, não dado de negócio.

   ATENÇÃO: esta é a PRIMEIRA superfície pública do painel que devolve nome de cliente. Foi
   autorizada por escrito pelo operador em 31/07/2026 ("executar o plano 165"), junto com a
   revogação parcial da regra de PII dos planos 142/146 no CLAUDE.md do bot. Por isso o recorte é
   duro e mora na QUERY, não no chamador:
     devolve  ->  primeiro nome + dias desde a última compra
     nunca    ->  nome completo, e-mail, cpf, cnpj, rg, nascimento, endereço, valor gasto,
                  número de pedidos, id do cliente
   Tudo isso está a um SELECT de distância na MESMA tabela. Precisar de mais um campo aqui é
   decisão nova do operador, não ajuste. */

require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');

/** Resposta uniforme. "Achei" e "não achei" saem com a mesma forma e o mesmo custo — no espírito
 *  do $uniform do api/auth_start.php, que se recusa a revelar se um e-mail existe. */
function _resp(array $body, int $code = 200) {
  http_response_code($code);
  echo json_encode($body, JSON_UNESCAPED_UNICODE);
  exit;
}

/** ⚠️ Em CGI/FastCGI o Apache DESCARTA o Authorization antes de o PHP existir. O `.htaccess` tem
 *  a linha que o copia pra REDIRECT_HTTP_AUTHORIZATION; as três origens abaixo cobrem os arranjos
 *  que aparecem na prática. Sem isso, 401 pra todo mundo e nenhum log explicando — foi o que
 *  aconteceu na estreia desta rota, em 31/07/2026. */
function _bearer_token(): string {
  $h = $_SERVER['HTTP_AUTHORIZATION']
    ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
    ?? '';
  if ($h === '' && function_exists('apache_request_headers')) {
    foreach (apache_request_headers() as $k => $v) {
      if (strcasecmp($k, 'Authorization') === 0) { $h = $v; break; }
    }
  }
  return (stripos($h, 'Bearer ') === 0) ? trim(substr($h, 7)) : '';
}

/** Telefone (em QUALQUER formato) -> chave canônica "DDD + 8 dígitos finais", ou '' se não der.
 *
 *  Isto existe porque `clientes.telefone` é gravado CRU: o webhook (inc/clientes_db.php) guarda o
 *  que a Loja Integrada mandar, e o seed do XLSX idem — nenhum dos dois normaliza. O bot tem
 *  `5511924863082`; o banco pode ter `(11) 92486-3082`, `11 92486-3082` ou `+55 11 9...`.
 *
 *  Por que DDD + 8 finais, e não os 8 finais sozinhos: 8 dígitos são 10^8 combinações e a base
 *  tem ~49 mil clientes, então o paradoxo do aniversário dá ~12 pares colidindo — devolveria o
 *  nome de OUTRA pessoa, que é o pior erro possível aqui. Com o DDD junto são 10^10, e a
 *  expectativa cai pra ~0,1 par. Os 8 finais são invariantes ao DDI e ao 9º dígito, que é
 *  justamente o que muda entre cadastro antigo e novo. */
function _chave_fone($bruto): string {
  $d = preg_replace('/\D+/', '', (string)$bruto);
  if (strlen($d) >= 12 && substr($d, 0, 2) === '55') $d = substr($d, 2);   // tira o DDI
  $d = substr($d, -11);                                                    // no máx. DDD + 9 dígitos
  if (strlen($d) < 10) return '';                                          // sem DDD não desambigua
  $chave = substr($d, 0, 2) . substr($d, -8);
  // ⚠️ Telefone de PREENCHIMENTO não pode casar ninguém. Medido em 31/07 na estreia: consultar
  // `5511900000000` (número inventado) devolveu um cliente de verdade, porque existe cadastro com
  // `(11) 90000-0000` no banco. O algoritmo agiu certo — o problema é o dado. Deixar passar é
  // deixar a Manu cumprimentar um cliente pelo nome de OUTRA pessoa, que é o pior erro daqui.
  // Regra: os 8 finais todos iguais (00000000, 99999999...) não são telefone.
  if (preg_match('/^(\d)\1{7}$/', substr($chave, -8))) return '';
  return $chave;
}

/* --- 1. token ------------------------------------------------------------------------------ */
/* O segredo vem do `painel-config.php` (preferido) OU de um arquivo só dele em PRIV_DIR.
   O arquivo existe por um motivo prático e um bom: o host NÃO tem shell (só SFTP), então pôr uma
   constante nova no painel-config.php exigiria BAIXAR o arquivo com TODOS os segredos do painel
   pra a máquina do bot, editar e reenviar — justamente o que a arquitetura do 165 existe pra
   evitar. E, de quebra, é menos privilégio: o segredo do bot não precisa morar junto do token da
   Loja Integrada, do OP_TOKEN_SECRET e da chave de e-mail.
   A constante VENCE, então mover pra lá depois é só colar e apagar o arquivo. */
$esperado = (string)($GLOBALS['CFG']['BOT_API_TOKEN'] ?? '');
if ($esperado === '') {
  $arq = rtrim((string)($GLOBALS['CFG']['PRIV_DIR'] ?? ''), '/') . '/bot-api-token';
  if ($arq !== '/bot-api-token' && is_file($arq)) $esperado = trim((string)file_get_contents($arq));
}
$recebido = _bearer_token();
if ($esperado === '' || $recebido === '' || !hash_equals($esperado, $recebido)) {
  // O `porque` NÃO revela nada do segredo — diz só qual das três pernas quebrou, e é o que
  // separa "o Apache comeu o header" de "o token está errado" de "a config não tem a constante".
  // Sem isso, os três casos são um 401 idêntico e mudo, que foi o que custou uma hora na estreia.
  $porque = $recebido === '' ? 'sem-header' : ($esperado === '' ? 'sem-config' : 'nao-bate');
  audit('bot_cliente_rejeitado', null, "$porque - ip=" . client_ip());
  _resp(['erro' => 'auth', 'porque' => $porque], 401);
}

/* --- 2. teto por IP ------------------------------------------------------------------------
   O painel NÃO tem rate limit por IP em lugar nenhum (o único que existe é por e-mail, no OTP).
   Aqui ele é obrigatório: mesmo com token, esta rota é um oráculo de enumeração — quem tiver o
   segredo confirma "este telefone é cliente do Emaús" e recebe o nome. 20/min é folgado pro uso
   real (o bot pergunta 1x por CONVERSA) e transforma varrer a base em dias de trabalho.
   Conta da própria tabela `audit`, que já existe e já grava IP — nada de tabela nova. */
$TETO_POR_MINUTO = 20;
try {
  $st = db()->prepare("SELECT COUNT(*) FROM audit
                       WHERE action LIKE 'bot_cliente%' AND ip = ?
                         AND ts > datetime('now', '-60 seconds')");
  $st->execute([client_ip()]);
  if ((int)$st->fetchColumn() >= $TETO_POR_MINUTO) {
    audit('bot_cliente_teto', null, 'teto por minuto - ip=' . client_ip());
    _resp(['erro' => 'teto'], 429);
  }
} catch (Throwable $e) { /* falha do log nunca derruba a request */ }

/* --- 3. entrada ---------------------------------------------------------------------------- */
$chave = _chave_fone($_GET['telefone'] ?? '');
if ($chave === '') {
  audit('bot_cliente_invalido', null, 'telefone fora do formato - ip=' . client_ip());
  _resp(['erro' => 'telefone'], 400);
}

/* --- 4. consulta --------------------------------------------------------------------------- */
$pdo = clientes_db();
if (!$pdo) { audit('bot_cliente_sem_banco'); _resp(['encontrado' => false]); }

/* `cancelado = 0` e NÃO o PEDIDO_PAGO_SQL, de propósito e por espelho: é o mesmo recorte do
   api/clientes.php (ver a nota de divergência consciente lá). Para "há quanto tempo essa pessoa
   comprou", um pedido aguardando pagamento ainda foi uma visita à loja. Duas telas dando números
   diferentes sobre o mesmo cliente é o que aquela nota existe pra evitar.

   Sem índice em `telefone` (o DDL nasce em collector/clientes_db.py e só indexa email/tipo), este
   LIKE é full scan — dezenas de ms em SQLite com ~49 mil linhas. Aceitável a 1 consulta por
   conversa, e é por isso que o teto acima não é opcional.

   O `dias_sem_comprar` copia LITERALMENTE a expressão do api/clientes.php, pra o número que a
   Manu fala ser o mesmo que o painel mostra. */
$sql = "
SELECT nome, telefone,
       CASE WHEN ultima IS NULL THEN NULL
            ELSE CAST(julianday('now') - julianday(ultima) AS INTEGER) END AS dias_sem_comprar
FROM (
  SELECT c.nome AS nome, c.telefone AS telefone,
         (SELECT MAX(p.data_criacao) FROM pedidos p
           WHERE p.cliente_id = c.id AND p.cancelado = 0) AS ultima
    FROM clientes c
   WHERE replace(replace(replace(replace(replace(replace(
           COALESCE(c.telefone,''), '(',''), ')',''), '-',''), ' ',''), '+',''), '.','')
         LIKE '%' || :suf
   LIMIT 200
)";
$st = $pdo->prepare($sql);
$st->execute([':suf' => substr($chave, -8)]);

$achado = null;
foreach ($st->fetchAll() as $r) {
  if (_chave_fone($r['telefone']) !== $chave) continue;   // o LIKE é grosso; a chave é que decide
  // Mesmo número com mais de um cadastro: fica o que comprou mais recentemente.
  if ($achado === null
      || ($r['dias_sem_comprar'] !== null
          && ($achado['dias_sem_comprar'] === null
              || $r['dias_sem_comprar'] < $achado['dias_sem_comprar']))) {
    $achado = $r;
  }
}

if ($achado === null) { audit('bot_cliente_nao_achou'); _resp(['encontrado' => false]); }

/* --- 5. recorte ---------------------------------------------------------------------------- */
// O nome COMPLETO não sai daqui: o primeiro token é extraído no PAINEL, não no chamador.
$partes = preg_split('/\s+/', trim((string)$achado['nome']));
$primeiro = $partes[0] ?? '';
if ($primeiro === '') { audit('bot_cliente_sem_nome'); _resp(['encontrado' => false]); }

audit('bot_cliente_ok', null, 'dias=' . var_export($achado['dias_sem_comprar'], true));
_resp([
  'encontrado'       => true,
  'primeiro_nome'    => $primeiro,
  'dias_sem_comprar' => $achado['dias_sem_comprar'] === null ? null : (int)$achado['dias_sem_comprar'],
]);
