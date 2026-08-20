<?php
/* api/bot_cliente.php — o bot de WhatsApp (a Manu) pergunta, por TELEFONE, o PRIMEIRO NOME do
   cliente, há quantos dias ele comprou, o que já levou e quem já chamou. Plano 165 do repo
   `whatsapp-bot`; ampliado em 20/08/2026 (lote 197-202 do bot), por autorização escrita do
   operador — ver plans/200 do repo do bot.

   PÚBLICO por desenho, no molde do api/op.php e do api/webhook_loja_produto.php: o bot roda numa
   máquina local, atrás de IP residencial dinâmico, e não tem sessão de painel. O gate é o token
   compartilhado no header Authorization. NUNCA gate por current_user()/role_can()/csrf_check aqui.

   SOMENTE LEITURA. Nenhuma escrita além do audit() — que é log, não dado de negócio.

   ATENÇÃO: esta é a PRIMEIRA superfície pública do painel que devolve nome de cliente. Foi
   autorizada por escrito pelo operador em 31/07/2026 ("executar o plano 165"), junto com a
   revogação parcial da regra de PII dos planos 142/146 no CLAUDE.md do bot. Por isso o recorte é
   duro e mora na QUERY, não no chamador:
     devolve  ->  primeiro nome + dias desde a última compra;
                  comprou (<=3 {nome,tamanho}, pedidos não cancelados);
                  chamado_por ({vendedor,dias}|null, contatos_whatsapp)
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
/* O segredo mora no `painel-config.php`, junto dos outros — uma fonte só, como todo o resto do
   painel. (Existiu por algumas horas em 31/07 um fallback pra um arquivo avulso em PRIV_DIR,
   enquanto o config do host ainda não tinha a constante; saiu assim que ela entrou, porque dois
   lugares pro mesmo segredo é o tipo de coisa que ninguém lembra na hora de rotacionar.) */
$esperado = (string)($GLOBALS['CFG']['BOT_API_TOKEN'] ?? '');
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
SELECT cliente_id, nome, telefone,
       CASE WHEN ultima IS NULL THEN NULL
            ELSE CAST(julianday('now') - julianday(ultima) AS INTEGER) END AS dias_sem_comprar
FROM (
  SELECT c.id AS cliente_id, c.nome AS nome, c.telefone AS telefone,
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

/* --- 5b. o que ele já levou (lote 197-202 do bot; autorização do operador em 20/08/2026) ---
   O recorte de PII é ESTA query e ESTE array: nome de PRODUTO (texto da loja, não do cliente) e o
   tamanho do SKU. Sem número de pedido, data, valor, quantidade, cupom. Teto de 3 itens DISTINTOS,
   mais recentes primeiro, só pedido não cancelado (mesmo recorte do dias_sem_comprar acima).
   Precisar de um campo a mais aqui é decisão NOVA do operador — não é ajuste. */
$GRADE = ['pp','p','m','g','gg','xg','xgg','2','4','6','8','10','12','14','16'];
$comprou = [];
try {
  $it = $pdo->prepare("SELECT i.nome_produto, i.sku
                         FROM pedido_itens i JOIN pedidos p ON p.numero = i.pedido_numero
                        WHERE p.cliente_id = :cid AND p.cancelado = 0
                        ORDER BY p.data_criacao DESC, i.id ASC LIMIT 60");
  $it->execute([':cid' => (int)$achado['cliente_id']]);
  $vistos = [];
  foreach ($it->fetchAll() as $r) {
    // "CAMISETA X Tamanho:G" / "CAMISETA INFANTIL Y tamanho 10" → o nome puro; o tamanho vem do SKU
    $nome = trim(preg_replace('/\s*tamanho\s*:?\s*\S+\s*$/iu', '', (string)$r['nome_produto']));
    $k = mb_strtolower($nome);
    if ($nome === '' || isset($vistos[$k])) continue;
    $vistos[$k] = true;
    $suf = mb_strtolower((string)substr((string)strrchr((string)$r['sku'], '-'), 1));
    $comprou[] = ['nome' => mb_substr($nome, 0, 80), 'tamanho' => in_array($suf, $GRADE, true) ? $suf : null];
    if (count($comprou) >= 3) break;
  }
} catch (Throwable $e) {
  $comprou = [];   // degrada: o bot segue só com nome e recência
  audit('bot_cliente_falha_5b', null, substr(get_class($e) . ': ' . $e->getMessage(), 0, 120));
}

/* --- 5c. quem já chamou (plano 233 do painel) --------------------------------------------------
   Lido do app.sqlite, nunca escrito: a Manu NÃO registra contato. Casa por cliente_id OU pelo
   telefone na MESMA chave da rota (DDD + 8 finais) — o painel grava só dígitos, sem normalizar DDI.
   Sai só o primeiro nome do vendedor e há quantos dias: nem uid, nem tela, nem data. */
$chamado = null;
try {
  $st = db()->prepare("SELECT cliente_id, vendedor_nome, telefone, criado_em FROM contatos_whatsapp
                        WHERE cliente_id = :cid OR telefone LIKE :suf
                        ORDER BY criado_em DESC LIMIT 20");
  $cid = (string)(int)$achado['cliente_id'];
  $st->execute([':cid' => $cid, ':suf' => '%' . substr($chave, -8)]);
  foreach ($st->fetchAll() as $r) {
    // veio pelo cliente_id, ou o telefone bate na CHAVE (o LIKE é grosso; a chave decide)
    $pelaChave = (string)$r['telefone'] !== '' && _chave_fone($r['telefone']) === $chave;
    if ((string)$r['cliente_id'] !== $cid && !$pelaChave) continue;
    $v = preg_split('/\s+/', trim((string)$r['vendedor_nome']))[0] ?? '';
    $ts = strtotime((string)$r['criado_em']);
    if ($v === '' || $ts === false) continue;
    $chamado = ['vendedor' => mb_substr($v, 0, 20), 'dias' => max(0, (int)floor((time() - $ts) / 86400))];
    break;
  }
} catch (Throwable $e) {
  $chamado = null;
  audit('bot_cliente_falha_5c', null, substr(get_class($e) . ': ' . $e->getMessage(), 0, 120));
}

audit('bot_cliente_ok', null, 'dias=' . var_export($achado['dias_sem_comprar'], true)
  . ' comprou=' . count($comprou) . ' chamado=' . ($chamado ? 1 : 0));   // contagem, nunca nome
_resp([
  'encontrado'       => true,
  'primeiro_nome'    => $primeiro,
  'dias_sem_comprar' => $achado['dias_sem_comprar'] === null ? null : (int)$achado['dias_sem_comprar'],
  'comprou'          => $comprou,
  'chamado_por'      => $chamado,
]);
