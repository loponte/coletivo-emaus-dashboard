<?php
/* api/pedido_acoes.php — ações do Bling em Clientes & Vendas (Plano 272, frente 3).
   Operador (08/09/2026): gerar NF-e e NFC-e, mudar situação, estornar estoque e editar o
   cadastro do cliente, com confirmação simples sim/não na tela. Clonar venda e gerar
   reversão ficaram FORA. Só POST com sessão + CSRF; papéis admin/gestor/vendedor (os mesmos
   do Cadastro, que já escreve no Bling). Depois de cada ação de pedido, re-lê o detalhe no
   Bling e regrava no espelho — a tela mostra a situação nova sem esperar o webhook.
   GET ?ref=1 devolve as situações (cache de cadastro_ref) para o select da tela.
   Plano 275: ações da LOJA INTEGRADA no pedido do site (li_situacao, li_rastreio), edição do
   pedido do Bling (`editar`, PUT com o pedido inteiro) e ?ref=1 passa a trazer também os
   vendedores e as situações da LI.
   Plano 278: as ações do Bling (NF, situação, estorno, editar) passam a valer também para o
   pedido do SITE — sobre a CÓPIA dele no Bling, achada por `numerosLojas[]`. O espelho NÃO é
   regravado nesse caso (a linha do site é da LI). */
declare(strict_types=1);
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
require_once __DIR__ . '/../inc/bling_client.php';
require_once __DIR__ . '/../inc/cadastro.php';
require_once __DIR__ . '/../inc/pedido_detalhe.php';
header('Cache-Control: no-store');

$u = current_user();
if (!$u) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!tem_papel((string)$u['role'], ['admin', 'gestor', 'vendedor'])) json_out(['ok' => false, 'message' => 'Sem acesso.'], 403);
$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($metodo === 'GET') {
  if (!isset($_GET['ref'])) json_out(['ok' => false, 'message' => 'modo inválido'], 400);
  session_write_close();
  $ref = cadastro_ref();
  json_out(['ok' => true, 'situacoes' => $ref['situacoes'], 'vendedores' => $ref['vendedores'], 'li_situacoes' => li_situacoes()]);
}
if ($metodo !== 'POST') json_out(['ok' => false, 'message' => 'Método não permitido.'], 405);
$b = body_json();
if (!csrf_check($b['csrf'] ?? null)) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);
session_write_close();   // Plano 254: sem isto a próxima chamada da tela espera esta terminar (lock de sessão)
$pdo = clientes_db();
if (!$pdo) json_out(['ok' => false, 'message' => 'Banco de clientes indisponível.'], 500);
$acao = (string)($b['action'] ?? '');
$email = (string)($u['email'] ?? '');

/* ---------- editar cadastro do cliente ---------- */
if ($acao === 'editar_cliente') {
  $cid = (int)($b['cliente_id'] ?? 0);
  if ($cid <= BLING_ID_CLIENTE_OFFSET) json_out(['ok' => false, 'message' => 'Só clientes do Bling podem ser editados por aqui.'], 400);
  $nome = trim((string)($b['nome'] ?? ''));
  if ($nome === '' || mb_strlen($nome) > 120) json_out(['ok' => false, 'message' => 'Informe o nome.', 'campo' => 'nome'], 400);
  $tel = preg_replace('/\D/', '', (string)($b['telefone'] ?? ''));
  if ($tel !== '' && (strlen($tel) < 10 || strlen($tel) > 13)) json_out(['ok' => false, 'message' => 'Telefone inválido.', 'campo' => 'telefone'], 400);
  $mail = trim((string)($b['email'] ?? ''));
  if ($mail !== '' && !valid_email($mail)) json_out(['ok' => false, 'message' => 'E-mail inválido.', 'campo' => 'email'], 400);
  $doc = preg_replace('/\D/', '', (string)($b['cpf'] ?? ''));
  if ($doc !== '' && !in_array(strlen($doc), [11, 14], true)) json_out(['ok' => false, 'message' => 'CPF/CNPJ inválido.', 'campo' => 'cpf'], 400);
  $mud = ['nome' => $nome, 'email' => $mail, 'celular' => $tel, 'telefone' => $tel, 'numeroDocumento' => $doc];
  $r = bling_contato_atualizar($cid - BLING_ID_CLIENTE_OFFSET, $mud);
  if ($r['erro'] !== null) { audit('bling_cliente_editar_falhou', $email, "cliente=$cid " . substr($r['erro'], 0, 120)); json_out(['ok' => false, 'message' => $r['erro']], 502); }
  $pdo->prepare("UPDATE clientes SET nome=?, email=NULLIF(?,''), telefone=NULLIF(?,''), cpf=NULLIF(?,''), updated_at=datetime('now') WHERE id=?")
      ->execute([$nome, $mail, $tel, strlen($doc) === 11 ? $doc : '', $cid]);
  if (strlen($doc) === 14) $pdo->prepare("UPDATE clientes SET cnpj=? WHERE id=?")->execute([$doc, $cid]);
  audit('bling_cliente_editado', $email, "cliente=$cid");
  json_out(['ok' => true, 'cliente' => ['cliente_id' => $cid, 'nome' => $nome, 'email' => $mail, 'telefone' => $tel, 'cpf' => strlen($doc) === 11 ? $doc : null, 'cnpj' => strlen($doc) === 14 ? $doc : null]]);
}

/* ---------- Plano 275: ações da Loja Integrada no pedido do SITE ---------- */
if ($acao === 'li_situacao' || $acao === 'li_rastreio') {
  $numero = trim((string)($b['numero'] ?? ''));
  if (!preg_match('/^\d{1,12}$/', $numero)) json_out(['ok' => false, 'message' => 'Pedido inválido.'], 400);
  $st = $pdo->prepare("SELECT origem FROM pedidos WHERE numero = ?");
  $st->execute([$numero]); $origem = $st->fetchColumn(); $st->closeCursor();
  if ($origem === false || $origem === 'bling') json_out(['ok' => false, 'message' => 'Este pedido não é do site.'], 400);

  if ($acao === 'li_situacao') {
    $codigo = trim((string)($b['codigo'] ?? ''));
    $escolhida = null;
    foreach (li_situacoes() as $s) if ($s['codigo'] === $codigo) { $escolhida = $s; break; }
    if ($codigo === '' || $escolhida === null) json_out(['ok' => false, 'message' => 'Escolha uma situação válida da Loja Integrada.'], 400);
    [$hst, $hj] = loja_write_req('PUT', "situacao/pedido/$numero", ['codigo' => $codigo]);
    loja_audit(['acao' => 'li_pedido_situacao', 'numero' => $numero, 'codigo' => $codigo, 'status' => $hst, 'por' => $email]);
    if ($hst < 200 || $hst >= 300) {
      audit('li_pedido_situacao_falhou', $email, "numero=$numero codigo=$codigo HTTP $hst");
      json_out(['ok' => false, 'message' => $hst === 0 ? 'Loja Integrada indisponível.' : "A Loja Integrada recusou (HTTP $hst)."], 502);
    }
    $cancelado = $escolhida['cancelado'] ? 1 : 0;
    $pdo->prepare("UPDATE pedidos SET situacao=?, cancelado=?, updated_at=datetime('now') WHERE numero=?")->execute([$escolhida['nome'], $cancelado, $numero]);
    pedido_detalhe_invalidar("ped_li:$numero");
    audit('li_pedido_situacao', $email, "numero=$numero codigo=$codigo");
    json_out(['ok' => true, 'pedido' => ['numero' => $numero, 'situacao' => $escolhida['nome'], 'cancelado' => (bool)$cancelado], 'espelho_atualizado' => true]);
  }

  /* li_rastreio: PUT /v1/pedido_envio/{id do ENVIO} — o id é o de `envios[0].id` do detalhe
     do pedido, NÃO o do pedido (doc da LI). Re-lê o pedido e confere: id que não é de um envio
     DESTE pedido é recusado antes de qualquer PUT. */
  $envioId = (int)($b['envio_id'] ?? 0);
  $objeto = trim((string)($b['objeto'] ?? ''));
  if ($objeto === '' || mb_strlen($objeto) > 60 || !preg_match('/^[A-Za-z0-9 .\-\/]+$/', $objeto)) json_out(['ok' => false, 'message' => 'Informe o código de rastreio (até 60 caracteres).', 'campo' => 'objeto'], 400);
  pedido_detalhe_invalidar("ped_li:$numero");   // conferência sempre contra a LI de agora, não contra o cache
  $bruto = pedido_li_bruto($numero);
  $idsEnvio = array_map(fn($e) => (int)($e['id'] ?? 0), (array)($bruto['pedido']['envios'] ?? []));
  if ($envioId <= 0 || !in_array($envioId, $idsEnvio, true)) json_out(['ok' => false, 'message' => 'Este envio não pertence ao pedido.'], 400);
  [$hst, $hj] = loja_write_req('PUT', "pedido_envio/$envioId", ['objeto' => $objeto]);
  loja_audit(['acao' => 'li_pedido_rastreio', 'numero' => $numero, 'envio_id' => $envioId, 'objeto' => $objeto, 'status' => $hst, 'por' => $email]);
  if ($hst < 200 || $hst >= 300) {
    audit('li_pedido_rastreio_falhou', $email, "numero=$numero envio=$envioId HTTP $hst");
    json_out(['ok' => false, 'message' => $hst === 0 ? 'Loja Integrada indisponível.' : "A Loja Integrada recusou (HTTP $hst)."], 502);
  }
  $pdo->prepare("UPDATE pedidos SET rastreamento=?, updated_at=datetime('now') WHERE numero=?")->execute([$objeto, $numero]);
  pedido_detalhe_invalidar("ped_li:$numero");
  audit('li_pedido_rastreio', $email, "numero=$numero envio=$envioId objeto=$objeto");
  json_out(['ok' => true, 'pedido' => ['numero' => $numero, 'rastreamento' => $objeto], 'espelho_atualizado' => true]);
}

/* ---------- Plano 276: reparo de envio (balcão × link de pagamento) ---------- */
/* Preenche `pedidos.envio` das linhas que ainda não sabem, buscando o detalhe no Bling.
   Quem chama é a tela de Clientes & Vendas quando o operador liga "Vendas OFF", em rodadas
   curtas. Não recebe nenhum parâmetro além do CSRF — a fila é do banco, não do cliente.
   A sessão já foi liberada acima (session_write_close, obrigatório aqui): sem isso a lista
   que a tela pede EM PARALELO ficaria na fila do lock de sessão, esperando a rodada inteira. */
if ($acao === 'reparar_envio') {
  json_out(clientes_db_reparar_envio($pdo));
}

/* ---------- ações de pedido ---------- */
$MAPA = ['nfe' => 'gerar-nfe', 'nfce' => 'gerar-nfce', 'estornar_estoque' => 'estornar-estoque', 'situacao' => null, 'editar' => null];
if (!array_key_exists($acao, $MAPA)) json_out(['ok' => false, 'message' => 'Ação inválida.'], 400);

/* O pedido chega pelo NÚMERO da tela ("B60592" do OFF, "65105" do site) ou pelo id do Bling
   (o Cadastro acabou de criar e o espelho ainda não tem a linha). O id do Bling ≠ número: a
   linha do espelho guarda `bling_id`; as linhas magras antigas sem ele são resolvidas pela
   lista filtrada por número.
   Plano 278 — o pedido do SITE também vale aqui: a Loja Integrada empurra todo pedido do site
   para o Bling, e é a CÓPIA de lá que tem nota, estoque e vendedor. Ela é achada por
   `numerosLojas[]=<número da LI>` e o id aprendido é gravado na PRÓPRIA linha do site (a
   autocura de clientes_db.php filtra `origem = 'bling'`, então um `bling_id` numa linha do
   site não a arrasta para a fila do OFF). */
$numero = trim((string)($b['numero'] ?? ''));
$blingId = (int)($b['bling_id'] ?? 0);
$origemSite = false; $numeroLi = '';
if ($blingId > 0 && preg_match('/^\d{1,12}$/', $numero)) {
  $st = $pdo->prepare("SELECT origem FROM pedidos WHERE numero=?"); $st->execute([$numero]);
  $origem = $st->fetchColumn(); $st->closeCursor();
  if ($origem !== false && $origem !== 'bling') { $origemSite = true; $numeroLi = $numero; }
}
if ($blingId <= 0) {
  if (!preg_match('/^B?(\d{1,12})$/', $numero, $m)) json_out(['ok' => false, 'message' => 'Pedido inválido.'], 400);
  /* Procura a linha pelo número COMO VEIO (o site é "65105") e, se não houver, pelo número
     com "B" (a tela do OFF manda "B64999", mas "64999" solto também chega). */
  $achar = function (string $n) use ($pdo) {
    $st = $pdo->prepare("SELECT bling_id, origem FROM pedidos WHERE numero = ?");
    $st->execute([$n]); $r = $st->fetch(); $st->closeCursor();
    return is_array($r) ? $r : null;
  };
  $numeroEspelho = $numero;
  $row = $achar($numeroEspelho);
  if ($row === null) { $numeroEspelho = 'B' . $m[1]; $row = $achar($numeroEspelho); }
  $origemSite = ($row !== null && (string)$row['origem'] !== 'bling');
  if ($origemSite) $numeroLi = $m[1];
  $blingId = (int)($row['bling_id'] ?? 0);
  if ($blingId <= 0) {
    if ($origemSite) {
      $copia = bling_pedido_por_numero_loja($numeroLi);
      $blingId = (int)($copia['id'] ?? 0);
      // COALESCE: só grava quando ainda está NULL — nunca sobrescreve um id já aprendido.
      if ($blingId > 0) $pdo->prepare("UPDATE pedidos SET bling_id = COALESCE(bling_id, ?), updated_at = datetime('now') WHERE numero = ?")
                             ->execute([$blingId, $numeroEspelho]);
    } else {
      $lista = bling_get('pedidos/vendas', ['numero' => $m[1]]);
      $blingId = (int)($lista[0]['id'] ?? 0);
    }
  }
  if ($blingId <= 0) json_out(['ok' => false, 'message' => $origemSite ? 'Este pedido ainda não chegou ao Bling.' : 'Não achei este pedido no Bling.'], 404);
}

if ($acao === 'situacao') {
  $sid = (int)($b['situacao_id'] ?? 0);
  $ids = array_map(fn($s) => (int)$s['id'], cadastro_ref()['situacoes']);
  if ($sid <= 0 || !in_array($sid, $ids, true)) json_out(['ok' => false, 'message' => 'Escolha uma situação válida.'], 400);
  $r = bling_pedido_situacao($blingId, $sid);
} elseif ($acao === 'editar') {
  /* Plano 275 — só os campos ENVIADOS mudam; validação no idioma de cadastro_validar()
     (qtd 0-999, valor ≥ 0, desconto 0-100, vendedor na lista de cadastro_ref()). */
  $mud = [];
  foreach (['data', 'dataSaida', 'dataPrevista'] as $k) {
    if (!array_key_exists($k, $b)) continue;
    $v = trim((string)$b[$k]);
    if ($v === '') continue;   // campo em branco não apaga a data do Bling
    if (!_cad_data($v)) json_out(['ok' => false, 'message' => 'Informe uma data válida.', 'campo' => $k], 400);
    $mud[$k] = $v;
  }
  if (array_key_exists('vendedor_id', $b)) {
    $vid = (int)$b['vendedor_id'];
    $ids = array_map('intval', array_column(cadastro_ref()['vendedores'], 'id'));
    if ($vid <= 0 || !in_array($vid, $ids, true)) json_out(['ok' => false, 'message' => 'Escolha um vendedor válido.', 'campo' => 'vendedor_id'], 400);
    $mud['vendedor_id'] = $vid;
  }
  foreach (['desconto', 'outras_despesas'] as $k) {
    if (!array_key_exists($k, $b)) continue;
    $c = _cad_centavos($b[$k]);
    if ($c < 0 || $c > 9999999) json_out(['ok' => false, 'message' => $k === 'desconto' ? 'O desconto da venda é inválido.' : 'As outras despesas são inválidas.', 'campo' => $k], 400);
    $mud[$k] = $c / 100;
  }
  foreach (['observacoes', 'observacoes_internas'] as $k) {
    if (!array_key_exists($k, $b)) continue;
    $t = trim((string)$b[$k]);
    if (mb_strlen($t) > 2000) json_out(['ok' => false, 'message' => 'Observações com no máximo 2000 caracteres.', 'campo' => $k], 400);
    $mud[$k] = $t;
  }
  if (array_key_exists('rastreamento', $b)) {
    $t = trim((string)$b['rastreamento']);
    if ($t === '' || mb_strlen($t) > 60 || !preg_match('/^[A-Za-z0-9 .\-\/]+$/', $t))
      json_out(['ok' => false, 'message' => 'Informe o código de rastreio (até 60 caracteres).', 'campo' => 'rastreamento'], 400);
    $mud['rastreamento'] = $t;
  }
  if (array_key_exists('itens', $b)) {
    $itens = is_array($b['itens']) ? $b['itens'] : [];
    if (count($itens) < 1 || count($itens) > 50) json_out(['ok' => false, 'message' => 'O pedido deve ter de 1 a 50 itens.', 'campo' => 'itens'], 400);
    $norm = [];
    foreach ($itens as $i => $it) {
      $cod = trim((string)($it['codigo'] ?? '')); $desc = trim((string)($it['descricao'] ?? ''));
      if ($desc === '' && $cod !== '') $desc = $cod;
      $qtd = round((float)($it['quantidade'] ?? 0), 3); $valorC = _cad_centavos($it['valor'] ?? 0); $pct = (float)($it['desconto_pct'] ?? 0);
      if (mb_strlen($cod) > 60) json_out(['ok' => false, 'message' => 'O código deve ter no máximo 60 caracteres.', 'campo' => "itens.$i.codigo"], 400);
      if ($desc === '' || mb_strlen($desc) > 120) json_out(['ok' => false, 'message' => 'Informe a descrição do item.', 'campo' => "itens.$i.descricao"], 400);
      if ($qtd <= 0 || $qtd > 999) json_out(['ok' => false, 'message' => 'A quantidade deve ser maior que zero e até 999.', 'campo' => "itens.$i.quantidade"], 400);
      if ($valorC < 0 || $valorC > 9999999) json_out(['ok' => false, 'message' => 'O valor do item é inválido.', 'campo' => "itens.$i.valor"], 400);
      if ($pct < 0 || $pct > 100) json_out(['ok' => false, 'message' => 'O desconto do item deve ficar entre 0 e 100%.', 'campo' => "itens.$i.desconto_pct"], 400);
      $norm[] = ['codigo' => $cod, 'descricao' => $desc, 'quantidade' => $qtd, 'valor' => $valorC / 100, 'desconto_pct' => $pct,
                 'produto_id' => (int)($it['produto_id'] ?? 0)];
    }
    $mud['itens'] = $norm;
  }
  if (!$mud) json_out(['ok' => false, 'message' => 'Nada para alterar.'], 400);
  $r = bling_pedido_atualizar($blingId, $mud);
  if (!empty($r['recusado'])) json_out(['ok' => false, 'message' => $r['erro']], 400);
} else {
  $r = bling_pedido_acao($blingId, $MAPA[$acao]);
}
if ($r['erro'] !== null) { audit("bling_pedido_{$acao}_falhou", $email, "bling_id=$blingId " . substr($r['erro'], 0, 120)); json_out(['ok' => false, 'message' => $r['erro']], 502); }
audit("bling_pedido_$acao", $email, "bling_id=$blingId" . ($acao === 'situacao' ? " situacao=$sid" : ''));

/* Re-sync do espelho: melhor esforço — a ação JÁ entrou no Bling; se o detalhe falhar, o
   webhook cura depois e a resposta avisa que a tela pode estar atrasada. */
$pedido = null; $espelho = false;
pedido_detalhe_invalidar("ped_bling:$blingId");   // Plano 275: a ficha ao vivo não pode mostrar o pedido de antes da ação
if ($origemSite) {
  /* Plano 278 — pedido do SITE: NADA de clientes_db_upsert_bling_lote() aqui. A linha desse
     pedido no espelho é `<numero>` e quem é dono dela é a Loja Integrada; o upsert criaria
     uma linha `B<numero>` DUPLICADA para a cópia do Bling. Só derrubamos os caches das duas
     fichas (a da LI e a da cópia) para a tela recarregar já com a ação aplicada. */
  pedido_detalhe_invalidar("ped_li:$numeroLi");
  pedido_detalhe_invalidar("ped_li_bling:$numeroLi");
} else {
  $d = bling_pedido_detalhe($blingId);
  if ($d !== null) {
    try { clientes_db_upsert_bling_lote($pdo, [bling_resolver_vendedor($d)]); $espelho = true; }
    catch (Throwable $e) { audit('bling_pedido_acao_espelho_falhou', $email, substr($e->getMessage(), 0, 160)); }
    $pedido = ['numero' => 'B' . (string)$d['numero'], 'situacao' => (string)($d['situacao']['valor'] ?? _bling_situacao_nome($d['situacao'] ?? null) ?? ''),
               'cancelado' => _bling_situacao_cancelada($d['situacao'] ?? null)];
  }
}
if ($acao === 'editar' && isset($mud['rastreamento'])) {
  $numeroEspelho = $origemSite ? $numeroLi : ($pedido['numero'] ?? $numero);
  $pdo->prepare("UPDATE pedidos SET rastreamento=?, updated_at=datetime('now') WHERE numero=?")->execute([$mud['rastreamento'], $numeroEspelho]);
  if ($pedido !== null) $pedido['rastreamento'] = $mud['rastreamento'];
}
json_out(['ok' => true, 'bling_id' => $blingId, 'nota' => $r['data'], 'pedido' => $pedido, 'espelho_atualizado' => $espelho]);
