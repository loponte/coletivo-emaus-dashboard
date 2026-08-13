<?php
/* api/op.php — confirmação PÚBLICA de etapa da OP via QR (Plano 105).
   SEM login/CSRF: a autorização é o token HMAC do QR (segredo do Plano 104).
   GET  ?action=info&id=&t=                                   → dados mínimos (read-only)
   POST {action:'confirmar', id, t, etapa, encarregado, obs?} → marca a etapa
   NUNCA gate por current_user()/role_can()/csrf_check aqui (público por design). */
require_once __DIR__ . '/../inc/bootstrap.php';

// Plano 200: a tela do QR e esta validação passaram a usar a esteira da FICHA
// (etapas_da_ficha()/etapa_final(), inc/etapas.php) em vez da lista fixa de 5
// etapas e da tabela de encarregados fixos — a Walk tem "Pedido finalizado" e
// "Envio", e o DTF renomeia a Estamparia. (Plano 103 removeu 'entrega'.)

// Teto de sanidade por tamanho num único apontamento — pega dedo escorregado
// no teclado do celular (ex.: 5000 em vez de 50).
const OP_QTD_MAX = 2000;
// Decisão do operador (2026-07-21): ao escanear o QR NÃO há separação por tamanho —
// o encarregado marca só o TOTAL (a ficha impressa continua sendo a fonte do mix).
// A coluna `tamanho` é NOT NULL, então o lançamento "total" usa este sentinela.
// Histórico gravado por tamanho (índice da coluna) continua somando junto: tudo é SUM(qtd).
const OP_TAM_TOTAL = -1;
// teto de UM lançamento total. O OP_QTD_MAX era POR TAMANHO (7×2000 = 14000 efetivo);
// aplicá-lo ao total barraria lote grande legítimo.
const OP_TOTAL_MAX = 20000;

function op_token_ok(string $id, string $t): bool {
  $secret = (string)($GLOBALS['CFG']['OP_TOKEN_SECRET'] ?? '');
  if ($secret === '' || $id === '' || $t === '') return false;
  $expected = substr(hash_hmac('sha256', $id, $secret), 0, 20);
  return hash_equals($expected, $t);
}

/** Plano 108: soma dos apontamentos de uma ficha, agrupada por etapa/linha/tamanho.
    Retorna ['corte' => [linha => [tamanho => qtd]], ...] só com o que tem lançamento. */
function op_produzido(string $id): array {
  $st = db()->prepare('SELECT etapa, linha, tamanho, SUM(qtd) AS q
                       FROM producao_apontamentos WHERE ficha_id=?
                       GROUP BY etapa, linha, tamanho');
  $st->execute([$id]);
  $out = [];
  foreach ($st->fetchAll() as $r) {
    $out[$r['etapa']][(int)$r['linha']][(int)$r['tamanho']] = (int)$r['q'];
  }
  return $out;
}

/** Plano 108: total por etapa (soma de todos os tamanhos e linhas). */
function op_totais(array $produzido): array {
  $t = [];
  foreach ($produzido as $etapa => $linhas) {
    $s = 0;
    foreach ($linhas as $tams) $s += array_sum($tams);
    $t[$etapa] = $s;
  }
  return $t;
}

/** Plano 108: meta por linha/tamanho de uma ficha.
    Devolve ['origem' => 'ficha'|'corte', 'grade' => [linha => [tamanho => qtd]]].
    - 'ficha': a grade digitada na ficha (pedido de cliente/walk).
    - 'corte': ficha Emaús sem grade — o que o Corte apontou VIRA a meta dos
      setores seguintes (o Marcílio define o lote na hora que corta). */
function op_meta(array $payload, array $produzido): array {
  $grade = $payload['grade'] ?? [];

  $daFicha = []; $temFicha = false;
  for ($r = 0; $r < 2; $r++) {
    // Plano 208: varre o que a grade TEM, em vez de um teto fixo de colunas — o
    // infantil passou a ter 8 e o adulto continua com 7.
    foreach ((array)($grade[$r] ?? []) as $c => $v) {
      if ($v === null || $v === '') continue;
      $n = (int)$v;
      if ($n <= 0) continue;
      $daFicha[$r][(int)$c] = $n; $temFicha = true;
    }
  }
  if ($temFicha) return ['origem' => 'ficha', 'grade' => $daFicha, 'total' => op_soma_grade($daFicha)];

  // sem grade → produto Emaús: o Corte define a meta
  $doCorte = $produzido['corte'] ?? [];
  return ['origem' => 'corte', 'grade' => $doCorte, 'total' => op_soma_grade($doCorte)];
}

/** soma todos os valores de uma grade [linha][tamanho] => qtd. */
function op_soma_grade(array $g): int {
  $s = 0;
  foreach ($g as $tams) $s += array_sum($tams);
  return $s;
}

/** Plano 108: excedente de corte — quanto o Corte passou da meta da ficha.
    Só faz sentido quando a meta veio da ficha; quando a meta É o corte, é 0.
    Compara TOTAIS (o QR não separa mais por tamanho). Devolve ['total' => int]. */
function op_excedente(array $meta, array $produzido): array {
  if (($meta['origem'] ?? '') !== 'ficha') return ['total' => 0];
  // Compara TOTAIS (o QR não separa mais por tamanho). Comparar por tamanho aqui
  // faria todo lançamento "total" (tamanho = -1) parecer excedente, porque o alvo
  // daquele índice é sempre 0 → aviso falso em toda ficha.
  $corteTotal = op_soma_grade($produzido['corte'] ?? []);
  $dif = $corteTotal - (int)($meta['total'] ?? 0);
  return ['total' => $dif > 0 ? $dif : 0];
}

$method = $_SERVER['REQUEST_METHOD'];

// ---- GET info: o mínimo p/ a página desenhar (read-only) ----
if ($method === 'GET' && ($_GET['action'] ?? '') === 'info') {
  $id = (string)($_GET['id'] ?? '');
  $t  = (string)($_GET['t'] ?? '');
  if (!op_token_ok($id, $t)) json_out(['ok' => false, 'message' => 'Link inválido.'], 403);
  $st = db()->prepare('SELECT id, cliente, nome, ref, processo, status, payload FROM fichas WHERE id=?');
  $st->execute([$id]); $f = $st->fetch();
  if (!$f) json_out(['ok' => false, 'message' => 'OP não encontrada.'], 404);
  $proc = json_decode($f['processo'] ?: '{}', true) ?: [];
  // Plano 108: a página do QR precisa da meta e do já-produzido para
  // mostrar quanto falta em cada tamanho.
  $payload = json_decode($f['payload'] ?: '{}', true) ?: [];

  // Plano 200: as etapas vêm da FICHA (a Walk termina em Envio e tem "Pedido
  // finalizado"; o DTF renomeia a Estamparia). $payload é decodificado acima —
  // mova a decodificação para ANTES deste bloco.
  $esteira = etapas_da_ficha($payload);
  $etapas  = [];
  foreach (array_keys($esteira) as $e) {
    $etapas[$e] = ['done' => !empty($proc[$e]['done']), 'por' => $proc[$e]['por'] ?? null, 'ts' => $proc[$e]['ts'] ?? null];
  }

  $modelo    = modelo_da_ficha($payload);
  $produzido = op_produzido($id);
  $meta      = op_meta($payload, $produzido);   // payload já decodificado acima — não relê o banco

  json_out(['ok' => true, 'op' => [
    'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
    'status' => $f['status'], 'etapas' => $etapas,
    // Plano 200: `esteira` é a lista ORDENADA com rótulo — é o que a tela nova usa.
    // `encarregados` continua sendo devolvido, mesmo tendo virado tabela vazia:
    // existe celular no galpão com a versão ANTIGA de op.php em cache, e ela faz
    // `ENC[k] || ''` na resposta. Removendo o campo, aquela tela quebra em silêncio.
    'esteira'      => array_map(fn($k, $v) => ['k' => $k, 'label' => $v], array_keys($esteira), $esteira),
    'etapa_final'  => etapa_final($payload),
    'encarregados' => [],
    'modelo'    => $modelo,
    'tamanhos'  => tamanhos_do_modelo($modelo),
    'meta'      => $meta,
    'produzido' => $produzido,
    'totais'    => op_totais($produzido),
    'excedente' => op_excedente($meta, $produzido),
  ]]);
}

// ---- POST confirmar: marca a etapa ----
if ($method === 'POST') {
  $b = body_json();
  $action = (string)($b['action'] ?? '');
  if (!in_array($action, ['confirmar', 'apontar'], true)) json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);

  // ---- Plano 108: apontar QUANTIDADE produzida (append-only) ----
  // Body: {action:'apontar', id, t, etapa, encarregado, linha, qtds:[um inteiro por tamanho do modelo], obs?}
  // qtds[c] = peças produzidas AGORA no tamanho da coluna c. Zeros são ignorados.
  if ($action === 'apontar') {
    $id    = (string)($b['id'] ?? '');
    $t     = (string)($b['t'] ?? '');
    $etapa = (string)($b['etapa'] ?? '');
    $enc   = trim((string)($b['encarregado'] ?? ''));
    $obs   = trim((string)($b['obs'] ?? ''));
    $linha = (int)($b['linha'] ?? 0);
    $qtds  = $b['qtds'] ?? null;
    $qtdT  = $b['qtd']  ?? null;   // forma NOVA: um TOTAL só, sem separação por tamanho

    if (!op_token_ok($id, $t))                      json_out(['ok' => false, 'message' => 'Link inválido.'], 403);
    // Plano 200: acabaram os encarregados fixos (decisão do operador, 2026-08-06).
    // Quem bipa escreve o próprio nome, e é ele que aparece assinado na aba Produção.
    // O nome NÃO é credencial — a autorização desta API continua sendo só o token
    // HMAC do QR (op_token_ok). Aqui a validação é de forma, para não gravar lixo.
    if (mb_strlen($enc) < 2 || mb_strlen($enc) > 60) {
      json_out(['ok' => false, 'message' => 'Escreva seu nome (2 a 60 caracteres).'], 422);
    }
    if ($linha !== 0 && $linha !== 1)               json_out(['ok' => false, 'message' => 'Linha da grade inválida.'], 422);
    if (mb_strlen($obs) > 500)                      json_out(['ok' => false, 'message' => 'Observação muito longa (máx. 500).'], 422);

    $st = db()->prepare('SELECT payload, processo FROM fichas WHERE id=?'); $st->execute([$id]);
    $fr = $st->fetch();
    if (!$fr) json_out(['ok' => false, 'message' => 'OP não encontrada.'], 404);
    $payload  = json_decode($fr['payload'] ?: '{}', true) ?: [];
    // Plano 226: lido aqui e mutado (por referência) pela regra de avanço automático
    // nos dois caminhos abaixo — a forma "total" e a forma "por tamanho".
    $processo = json_decode($fr['processo'] ?: '{}', true) ?: [];
    if (!isset(etapas_da_ficha($payload)[$etapa])) {
      // Mensagem específica de propósito: o caso mais provável é celular com a tela
      // ANTIGA em cache mandando 'estoque' numa ficha Walk. "Setor inválido" faria
      // o encarregado tentar de novo pra sempre; isto manda recarregar.
      json_out(['ok' => false, 'message' => 'Este setor não existe nesta ficha. Recarregue a página (puxe a tela para baixo) e escaneie de novo.'], 422);
    }

    $ts  = gmdate('c');
    $dia = date('Y-m-d');   // America/Sao_Paulo (bootstrap.php:9) — o dia do chão de fábrica
    $ip  = client_ip();
    $ins = db()->prepare('INSERT INTO producao_apontamentos (ficha_id, etapa, linha, tamanho, qtd, por, ts, dia, ip, obs) VALUES (?,?,?,?,?,?,?,?,?,?)');

    // ---- forma NOVA (2026-07-21): {qtd:N} → 1 linha com tamanho = OP_TAM_TOTAL ----
    if ($qtdT !== null) {
      if (!is_numeric($qtdT))     json_out(['ok' => false, 'message' => 'Quantidade não numérica.'], 422);
      $n = (int)$qtdT;
      if ($n === 0)               json_out(['ok' => false, 'message' => 'Informe a quantidade.'], 422);
      if (abs($n) > OP_TOTAL_MAX) json_out(['ok' => false, 'message' => 'Quantidade fora do limite (máx. ' . OP_TOTAL_MAX . ').'], 422);

      // PISO 0 NO SERVIDOR: tirar não pode deixar o total do setor negativo.
      // Antes o único freio era o atributo `max` do input — um POST forjado furava.
      $q = db()->prepare('SELECT COALESCE(SUM(qtd),0) FROM producao_apontamentos WHERE ficha_id=? AND etapa=?');
      $q->execute([$id, $etapa]);
      $atual = (int)$q->fetchColumn();
      if ($n < 0 && $atual + $n < 0) $n = -$atual;   // no máximo zera

      $gravados = 0;
      if ($n !== 0) {
        $ins->execute([$id, $etapa, 0, OP_TAM_TOTAL, $n, $enc, $ts, $dia, $ip, $obs !== '' ? $obs : null]);
        $gravados = 1;
        audit('op_apontar', $enc, "$id $etapa total=$n");
      }
      $produzido = op_produzido($id);
      $totais    = op_totais($produzido);

      // Plano 226: bater a meta do setor avança a ficha para o próximo, zerada.
      // Meta com a MESMA regra de api/producao.php:204-208 (soma da grade, com
      // fallback pro total já cortado); "feito" é o total desta etapa incluindo
      // o lançamento que acabou de gravar.
      $metaTotal   = meta_total_da_ficha($payload, $totais['corte'] ?? 0);
      $avancouPara = avanca_etapa_se_bateu_meta($processo, $payload, $etapa, $totais[$etapa] ?? 0, $metaTotal, $enc);
      if ($avancouPara !== null) {
        db()->prepare("UPDATE fichas SET processo=?, updated_at=datetime('now') WHERE id=?")
            ->execute([json_encode($processo, JSON_UNESCAPED_UNICODE), $id]);
        audit('op_avanco_auto', $enc, "$id $etapa -> $avancouPara (feito=" . ($totais[$etapa] ?? 0) . " meta=$metaTotal)");
      }

      json_out(['ok' => true, 'etapa' => $etapa, 'encarregado' => $enc,
                'lancamentos' => $gravados, 'total' => $n,
                'produzido' => $produzido, 'totais' => $totais, 'avancou_para' => $avancouPara]);
    }

    // ---- forma POR TAMANHO: qtds:[7], uma coluna por tamanho da grade.
    //      Voltou a ser a forma usada pela página do QR (2026-08-10): o encarregado
    //      lança quantas peças de CADA tamanho passaram pelo setor. Também é o que
    //      um celular com a versão antiga em cache manda — os dois casos caem aqui.
    // Plano 208: o teto é do MODELO — 7 no adulto, 8 no infantil. A tela manda uma
    // célula por tamanho do modelo, e o celular com cache antigo do op.php manda 7
    // (que cabe nos dois). Travar num número fixo derrubaria um dos clientes, e esta
    // página é pública e sem versionamento de asset (ver o comentário acima).
    $maxC = tamanhos_colunas(modelo_da_ficha($payload));
    $nq   = is_array($qtds) ? count($qtds) : 0;
    if ($nq < 1 || $nq > $maxC) json_out(['ok' => false, 'message' => 'Quantidades inválidas.'], 422);

    // valida ANTES de gravar qualquer coisa (nada de gravação parcial)
    $limpo = [];
    foreach ($qtds as $c => $v) {
      // Plano 208: a chave é o ÍNDICE do tamanho e nunca era validada — o antigo
      // count()===7 mascarava isso. Sem esta linha, um POST com {"7":2} grava
      // tamanho=7 numa ficha adulto, que api/ficha.php recusa: duas regras opostas.
      if (!is_numeric($c) || (int)$c < 0 || (int)$c >= $maxC) json_out(['ok' => false, 'message' => 'Tamanho inválido para esta ficha.'], 422);
      if ($v === '' || $v === null) { $limpo[$c] = 0; continue; }
      if (!is_numeric($v))                    json_out(['ok' => false, 'message' => 'Quantidade não numérica.'], 422);
      $n = (int)$v;
      if (abs($n) > OP_QTD_MAX)               json_out(['ok' => false, 'message' => 'Quantidade fora do limite (máx. ' . OP_QTD_MAX . ' por tamanho).'], 422);
      $limpo[$c] = $n;
    }
    if (array_sum(array_map('abs', $limpo)) === 0) json_out(['ok' => false, 'message' => 'Informe ao menos uma quantidade.'], 422);

    // PISO 0 NO SERVIDOR, POR TAMANHO: tirar não pode deixar um tamanho negativo.
    // O caminho do total já tinha essa trava; aqui faltava — o único freio era o
    // atributo `min` do input, que um POST forjado (ou um cache velho) fura.
    // Soma todas as linhas do tamanho: é o número que o encarregado vê na célula.
    $q = db()->prepare('SELECT tamanho, COALESCE(SUM(qtd),0) AS q FROM producao_apontamentos
                        WHERE ficha_id=? AND etapa=? GROUP BY tamanho');
    $q->execute([$id, $etapa]);
    $atual = [];
    foreach ($q->fetchAll() as $r) $atual[(int)$r['tamanho']] = (int)$r['q'];
    foreach ($limpo as $c => $n) {
      $tem = $atual[(int)$c] ?? 0;
      if ($n < 0 && $tem + $n < 0) $limpo[$c] = -$tem;   // no máximo zera o tamanho
    }
    if (array_sum(array_map('abs', $limpo)) === 0) json_out(['ok' => false, 'message' => 'Nada a alterar.'], 422);

    $gravados = 0;
    foreach ($limpo as $c => $n) {
      if ($n === 0) continue;
      $ins->execute([$id, $etapa, $linha, (int)$c, $n, $enc, $ts, $dia, $ip, $obs !== '' ? $obs : null]);
      $gravados++;
    }

    audit('op_apontar', $enc, "$id $etapa linha=$linha total=" . array_sum($limpo));
    $produzido = op_produzido($id);
    $totais    = op_totais($produzido);

    // Plano 226: mesma regra de avanço automático do caminho "total" acima.
    $metaTotal   = meta_total_da_ficha($payload, $totais['corte'] ?? 0);
    $avancouPara = avanca_etapa_se_bateu_meta($processo, $payload, $etapa, $totais[$etapa] ?? 0, $metaTotal, $enc);
    if ($avancouPara !== null) {
      db()->prepare("UPDATE fichas SET processo=?, updated_at=datetime('now') WHERE id=?")
          ->execute([json_encode($processo, JSON_UNESCAPED_UNICODE), $id]);
      audit('op_avanco_auto', $enc, "$id $etapa -> $avancouPara (feito=" . ($totais[$etapa] ?? 0) . " meta=$metaTotal)");
    }

    json_out(['ok' => true, 'etapa' => $etapa, 'encarregado' => $enc,
              'lancamentos' => $gravados, 'total' => array_sum($limpo),
              'produzido' => $produzido, 'totais' => $totais, 'avancou_para' => $avancouPara]);
  }

  $id    = (string)($b['id'] ?? '');
  $t     = (string)($b['t'] ?? '');
  $etapa = (string)($b['etapa'] ?? '');
  $enc   = trim((string)($b['encarregado'] ?? ''));
  $obs   = trim((string)($b['obs'] ?? ''));

  if (!op_token_ok($id, $t))                       json_out(['ok' => false, 'message' => 'Link inválido.'], 403);
  // Plano 200: acabaram os encarregados fixos (decisão do operador, 2026-08-06).
  // Quem bipa escreve o próprio nome, e é ele que aparece assinado na aba Produção.
  // O nome NÃO é credencial — a autorização desta API continua sendo só o token
  // HMAC do QR (op_token_ok). Aqui a validação é de forma, para não gravar lixo.
  if (mb_strlen($enc) < 2 || mb_strlen($enc) > 60) {
    json_out(['ok' => false, 'message' => 'Escreva seu nome (2 a 60 caracteres).'], 422);
  }
  if (mb_strlen($obs) > 500)                       json_out(['ok' => false, 'message' => 'Observação muito longa (máx. 500).'], 422);

  $st = db()->prepare('SELECT processo, payload FROM fichas WHERE id=?'); $st->execute([$id]); $row = $st->fetch();
  if (!$row) json_out(['ok' => false, 'message' => 'OP não encontrada.'], 404);

  $payload = json_decode($row['payload'] ?: '{}', true) ?: [];
  if (!isset(etapas_da_ficha($payload)[$etapa])) {
    // Mensagem específica de propósito: o caso mais provável é celular com a tela
    // ANTIGA em cache mandando 'estoque' numa ficha Walk. "Setor inválido" faria
    // o encarregado tentar de novo pra sempre; isto manda recarregar.
    json_out(['ok' => false, 'message' => 'Este setor não existe nesta ficha. Recarregue a página (puxe a tela para baixo) e escaneie de novo.'], 422);
  }
  $p = json_decode($row['processo'] ?: '{}', true) ?: [];

  /* Decisão do operador (2026-08-13): numa ficha COM grade, confirmar não conclui mais o
     setor sozinho — quem conclui é bater a meta (avanca_etapa_se_bateu_meta, no `apontar`).
     Antes desta guarda o botão marcava `done` com qualquer quantidade, e como a tela chama
     `confirmar` ANTES de `apontar` (op.php), a etapa já chegava concluída no avanço
     automático do plano 226 e a guarda de idempotência dele devolvia null: o avanço nunca
     disparava pelo QR, que é o único caminho do chão de fábrica.
     Duas saídas ficam abertas de propósito: a etapa FINAL continua concluindo na
     confirmação (é o "fim da esteira = concluída" de 21/07 — sem isso a ficha nunca
     fecharia), e a ficha SEM grade também, porque nela não existe meta declarada. */
  $totaisAgora = op_totais(op_produzido($id));
  $metaTotal   = meta_total_da_ficha($payload, $totaisAgora['corte'] ?? 0);
  $feitoEtapa  = $totaisAgora[$etapa] ?? 0;
  $conclui = !ficha_tem_grade($payload)
          || $etapa === etapa_final($payload)
          || $metaTotal <= 0
          || $feitoEtapa >= $metaTotal
          || !empty($p[$etapa]['done']);   // já concluída antes: confirmar de novo não desmarca

  $entry = $conclui ? ['done' => true, 'ts' => gmdate('c'), 'por' => $enc] : [];
  if ($obs !== '')                       $entry['obs'] = $obs;
  elseif (!empty($p[$etapa]['obs']))     $entry['obs'] = $p[$etapa]['obs'];  // preserva obs anterior
  if ($entry) $p[$etapa] = $entry; else unset($p[$etapa]);

  // Decisão do operador (2026-07-21): CHEGOU NO FIM DA ESTEIRA = concluída. Reversível:
  // desmarcar a etapa final reabre. Plano 199: a regra era COPIADA em 3 lugares e agora
  // mora só em status_da_ficha() (inc/etapas.php). Para a Walk o fim é 'envio'.
  $status = status_da_ficha($payload, $p);

  db()->prepare("UPDATE fichas SET processo=?, status=?, updated_at=datetime('now') WHERE id=?")
      ->execute([json_encode($p, JSON_UNESCAPED_UNICODE), $status, $id]);
  audit('op_confirmar', $enc, "$id $etapa" . ($conclui ? '' : ' (presenca)') . ($status === 'concluida' ? ' (concluida)' : ''));
  json_out(['ok' => true, 'etapa' => $etapa, 'encarregado' => $enc, 'status' => $status,
            'concluiu' => $conclui, 'meta' => $metaTotal, 'feito' => $feitoEtapa]);
}

json_out(['ok' => false, 'message' => 'Requisição inválida.'], 400);
