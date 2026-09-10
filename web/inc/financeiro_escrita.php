<?php
/* inc/financeiro_escrita.php — ESCRITA de contas do Bling (Plano 277).

   O Plano 251 só sabia INCLUIR conta a pagar. Aqui entram as duas ações que faltavam na ficha
   lateral do Financeiro: EDITAR (PUT /contas/{tipo}/{id}) e DAR BAIXA
   (POST /contas/{tipo}/{id}/baixar), nos dois tipos.

   Regras que não mudam:
   - o PUT do Bling substitui a conta INTEIRA. Mandar só os campos alterados APAGA o resto —
     por isso `bling_conta_atualizar()` lê a conta, sobrepõe e devolve tudo, no mesmo idioma de
     `bling_contato_atualizar()` (Plano 272) e `bling_pedido_atualizar()` (Plano 275);
   - `situacao` NÃO se edita aqui: quem paga/recebe é a baixa;
   - depois de um 2xx o espelho é re-lido do Bling e regravado, e a linha volta ao front no
     MESMO shape de `financeiro_listar()` — a tela troca a linha sem refazer o GET.

   Este arquivo é escrito com linhas quebradas de propósito; `inc/financeiro.php` é minificado
   por herança, não por escolha. */
declare(strict_types=1);

/* Campos SOMENTE-LEITURA do Bling: reenviá-los no PUT é o que faz o Bling recusar a conta ou
   zerar o saldo. `numeroBanco` e `borderos` a spec marca como obrigatórios, mas o POST do
   Plano 251 provou que não são — e no PUT eles vêm do detalhe, então basta não devolvê-los. */
const FIN_PUT_SOMENTE_LEITURA = ['id', 'saldo', 'borderos', 'ocorrencia', 'numeroBanco'];

/* Chaves de $mud já no formato do Bling: valor, vencimento, vencimentoOriginal, dataEmissao,
   competencia, historico, numeroDocumento, formaPagamento{id}, portador{id}, categoria{id},
   contato{id}. Devolve o receipt de bling_request() + 'enviado' => o corpo exato do PUT. */
function bling_conta_atualizar(string $tipo, int $id, array $mud): array {
  if (!in_array($tipo, ['pagar', 'receber'], true) || $id <= 0) {
    return ['status' => 0, 'data' => null, 'erro' => 'Conta inválida.', 'enviado' => []];
  }
  $atual = bling_conta_detalhe($tipo, $id);
  if ($atual === null) {
    return ['status' => 404, 'data' => null, 'enviado' => [],
            'erro' => 'Não consegui ler a conta no Bling (HTTP ' . bling_ultimo_status() . ').'];
  }
  $body = $atual;
  foreach (FIN_PUT_SOMENTE_LEITURA as $k) unset($body[$k]);
  foreach ($mud as $k => $v) $body[$k] = $v;
  /* vencimentoOriginal é obrigatório no PUT (provado no Bling real em 10/09/2026: sem ele, ou
     com corpo parcial, o Bling recusa). O detalhe sempre o traz; se por acaso não trouxer,
     vale o vencimento vigente — nunca deixamos o campo vazio. */
  if (trim((string)($body['vencimentoOriginal'] ?? '')) === '') $body['vencimentoOriginal'] = (string)($body['vencimento'] ?? '');
  $r = bling_request('PUT', "/contas/$tipo/$id", $body);
  $r['enviado'] = $body;   // o teste do plano confere o corpo; a produção ignora
  return $r;
}

/* Lê a linha do espelho. null = conta que o painel não conhece (o sync é quem a traz). */
function _fin_linha_espelho(PDO $pdo, string $tipo, int $id): ?array {
  $st = $pdo->prepare('SELECT * FROM bling_contas WHERE tipo=? AND id=?');
  $st->execute([$tipo, $id]);
  $linha = $st->fetch() ?: null;
  $st->closeCursor();   // Plano 256: cursor aberto = read-txn presa e o UPDATE seguinte morre
  return $linha;
}

/* Re-lê a conta no Bling depois de um 2xx, regrava o espelho e devolve a linha formatada.
   `$forcado` são as colunas que NÓS acabamos de mandar: o detalhe do Bling pode demorar a
   refletir a escrita, e o que foi aceito vale mais que o que o GET devolveu. */
function _fin_regravar(PDO $pdo, string $tipo, int $id, array $linha, array $forcado): array {
  $det = bling_conta_detalhe($tipo, $id);
  if (is_array($det)) {
    $linha = financeiro_aplicar_detalhe($linha, $det);
    if (isset($det['situacao'])) {
      $s = $det['situacao'];
      $linha['situacao'] = (int)(is_array($s) ? ($s['id'] ?? 0) : $s);
    }
    if (isset($det['valor'])) $linha['valor'] = (float)$det['valor'];
    if (!empty($det['vencimento'])) $linha['vencimento'] = (string)$det['vencimento'];
    if (isset($det['formaPagamento']['id'])) $linha['forma_pagamento_id'] = (int)$det['formaPagamento']['id'];
    if (isset($det['contato']['id'])) $linha['contato_id'] = (int)$det['contato']['id'];
  }
  foreach ($forcado as $col => $v) $linha[$col] = $v;
  /* receber: taxa/líquido saem da forma de pagamento — mudar valor ou forma sem recalcular
     deixaria a coluna "Líquido" mentindo na tela e nos KPIs. */
  if ($tipo === 'receber') {
    $fid = (int)($linha['forma_pagamento_id'] ?? 0);
    [$taxa, $liq] = financeiro_taxa((float)$linha['valor'], $fid > 0 ? ['id' => $fid, 'taxas' => financeiro_forma_taxas($fid)] : ['taxas' => []]);
    $linha['taxa'] = $taxa;
    $linha['liquido'] = $liq;
  }
  financeiro_espelho_upsert($pdo, $linha, $linha['visto_em'] ?? null);
  return _fin_formatar_linha($linha, $tipo);
}

/* Erro de rede/4xx/5xx do Bling numa escrita já validada: 502 com o texto que o Bling deu. */
function _fin_erro_bling(array $r, string $padrao): array {
  $msg = trim((string)($r['erro'] ?? ''));
  return [502, ['ok' => false, 'message' => $msg !== '' ? $msg : $padrao]];
}

/* Editar uma conta. Campos aceitos em $b (TODOS opcionais, mas pelo menos um tem que vir):
   valor, vencimento, emissao, competencia, historico, numero_documento, forma_id,
   portador_id, categoria_id, contato_id. Situação não entra — baixa é `financeiro_baixar()`. */
function financeiro_editar(PDO $pdo, array $u, string $tipo, int $id, array $b): array {
  if (!in_array($tipo, ['pagar', 'receber'], true)) return _fin_erro('tipo', 'Tipo de conta inválido.');
  if ($id <= 0) return _fin_erro('id', 'Conta inválida.');
  $linha = _fin_linha_espelho($pdo, $tipo, $id);
  if (!$linha) return [404, ['ok' => false, 'message' => 'Esta conta não está no espelho do painel.']];

  $tem = static fn(string $c): bool => array_key_exists($c, $b) && trim((string)$b[$c]) !== '';
  $campos = ['valor', 'vencimento', 'emissao', 'competencia', 'historico', 'numero_documento',
             'forma_id', 'portador_id', 'categoria_id', 'contato_id'];
  // `historico` vazio é uma mudança legítima (apagar o texto); os outros vazios são "não mexi".
  $enviados = array_values(array_filter($campos, static fn($c) => $tem($c) || ($c === 'historico' && array_key_exists($c, $b))));
  if (!$enviados) return _fin_erro('valor', 'Nada foi alterado.');

  $mud = [];        // corpo do Bling
  $colunas = [];    // colunas do espelho que a escrita fixa

  if ($tem('valor')) {
    $vc = _fin_centavos($b['valor']);
    if ($vc <= 0) return _fin_erro('valor', 'Informe um valor maior que zero.');
    $mud['valor'] = $vc / 100;
    $colunas['valor'] = $vc / 100;
  }
  foreach (['vencimento' => 'vencimento', 'emissao' => 'dataEmissao', 'competencia' => 'competencia'] as $de => $para) {
    if (!$tem($de)) continue;
    if (!_fin_data($b[$de])) return _fin_erro($de, 'Informe uma data válida.');
    $mud[$para] = (string)$b[$de];
  }
  if (isset($mud['vencimento'])) $colunas['vencimento'] = $mud['vencimento'];
  if (isset($mud['dataEmissao'])) $colunas['emissao'] = $mud['dataEmissao'];
  if (isset($mud['competencia'])) $colunas['competencia'] = $mud['competencia'];

  if (array_key_exists('historico', $b)) {
    $hist = trim((string)$b['historico']);
    if (mb_strlen($hist) > 2000) return _fin_erro('historico', 'Use no máximo 2000 caracteres.');
    $mud['historico'] = $hist;
    $colunas['historico'] = $hist;
  }
  if ($tem('numero_documento')) {
    $doc = trim((string)$b['numero_documento']);
    if (mb_strlen($doc) > 60) return _fin_erro('numero_documento', 'Use no máximo 60 caracteres.');
    $mud['numeroDocumento'] = $doc;
    $colunas['numero_documento'] = $doc;
  }

  $fid = $tem('forma_id') ? (int)$b['forma_id'] : 0;
  $pid = $tem('portador_id') ? (int)$b['portador_id'] : 0;
  $cat = $tem('categoria_id') ? (int)$b['categoria_id'] : 0;
  if ($e = _fin_valida_refs(financeiro_refs(), $fid, $pid, $cat, $tipo)) return $e;
  if ($tem('forma_id')) {
    if ($fid <= 0) return _fin_erro('forma_id', 'Escolha uma forma válida.');
    $mud['formaPagamento'] = ['id' => $fid];
    $colunas['forma_pagamento_id'] = $fid;
  }
  if ($tem('portador_id')) {
    if ($pid <= 0) return _fin_erro('portador_id', 'Escolha uma conta financeira válida.');
    $mud['portador'] = ['id' => $pid];
    $colunas['portador_id'] = $pid;
  }
  if ($tem('categoria_id')) {
    if ($cat <= 0) return _fin_erro('categoria_id', 'Escolha uma categoria válida.');
    $mud['categoria'] = ['id' => $cat];
    $colunas['categoria_id'] = $cat;
  }
  if ($tem('contato_id')) {
    $cid = (int)$b['contato_id'];
    if ($cid <= 0) return _fin_erro('contato_id', $tipo === 'receber' ? 'Escolha um cliente.' : 'Escolha um fornecedor.');
    $mud['contato'] = ['id' => $cid];
    $colunas['contato_id'] = $cid;
    $nome = trim((string)($b['contato_nome'] ?? ''));
    if ($nome !== '') $colunas['contato_nome'] = $nome;
  }

  /* `vencimentoOriginal` é obrigatório no PUT e NÃO é o vencimento novo: é a data em que a
     conta venceu da primeira vez (o Bling usa para juros/atraso). Vai o que o espelho guarda;
     conta antiga, gravada antes desta coluna existir, adota o vencimento que estiver valendo. */
  $vo = trim((string)($linha['vencimento_original'] ?? ''));
  if ($vo !== '') {
    $mud['vencimentoOriginal'] = $vo;
    $colunas['vencimento_original'] = $vo;
  }
  /* Espelho sem a coluna preenchida (linha de antes do 277): NÃO inventamos — o detalhe que
     bling_conta_atualizar() lê já traz o vencimentoOriginal verdadeiro e ele segue no corpo. */

  $r = bling_conta_atualizar($tipo, $id, $mud);
  if ((int)$r['status'] < 200 || (int)$r['status'] >= 300) {
    return _fin_erro_bling($r, 'Não foi possível salvar a conta no Bling.');
  }
  // O que foi ACEITO no PUT é a verdade do espelho (o detalhe falso dos testes pode não trazer).
  if (!empty($r['enviado']['vencimentoOriginal'])) $colunas['vencimento_original'] = (string)$r['enviado']['vencimentoOriginal'];
  $nova = _fin_regravar($pdo, $tipo, $id, $linha, $colunas);
  if (!empty($colunas['contato_nome'])) {
    $pdo->prepare('INSERT INTO bling_contatos(id,nome,atualizado_em) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET nome=excluded.nome,atualizado_em=excluded.atualizado_em')
        ->execute([(int)$colunas['contato_id'], $colunas['contato_nome'], date('c')]);
  }
  audit('financeiro_editou', $u['email'] ?? null, "$tipo id=$id campos=" . implode(',', $enviados));
  return [200, ['ok' => true, 'linha' => $nova]];
}

/* Dar baixa (pagar/receber). Obrigatórios: data, portador_id, categoria_id — é o que o
   ContasBaixarContaDTO exige. `historico` cai no da própria conta quando não vem.
   juros/desconto/acrescimo são opcionais e nunca negativos. */
function financeiro_baixar(PDO $pdo, array $u, string $tipo, int $id, array $b): array {
  if (!in_array($tipo, ['pagar', 'receber'], true)) return _fin_erro('tipo', 'Tipo de conta inválido.');
  if ($id <= 0) return _fin_erro('id', 'Conta inválida.');
  $linha = _fin_linha_espelho($pdo, $tipo, $id);
  if (!$linha) return [404, ['ok' => false, 'message' => 'Esta conta não está no espelho do painel.']];

  $data = trim((string)($b['data'] ?? ''));
  if (!_fin_data($data)) return _fin_erro('data', 'Informe uma data válida.');
  $pid = (int)($b['portador_id'] ?? 0);
  $cat = (int)($b['categoria_id'] ?? 0);
  if ($pid <= 0) return _fin_erro('portador_id', 'Escolha a conta financeira da baixa.');
  if ($cat <= 0) return _fin_erro('categoria_id', 'Escolha a categoria da baixa.');
  if ($e = _fin_valida_refs(financeiro_refs(), 0, $pid, $cat, $tipo)) return $e;

  $hist = array_key_exists('historico', $b) ? trim((string)$b['historico']) : trim((string)($linha['historico'] ?? ''));
  if (mb_strlen($hist) > 2000) return _fin_erro('historico', 'Use no máximo 2000 caracteres.');

  $corpo = ['data' => $data, 'usarDataVencimento' => false, 'portador' => ['id' => $pid],
            'categoria' => ['id' => $cat], 'historico' => $hist];
  foreach (['juros', 'desconto', 'acrescimo'] as $c) {
    if (!array_key_exists($c, $b) || trim((string)$b[$c]) === '') continue;
    $cent = _fin_centavos($b[$c]);
    if ($cent < 0) return _fin_erro($c, 'Use um valor maior ou igual a zero.');
    if ($cent > 0) $corpo[$c] = $cent / 100;
  }

  $r = bling_conta_baixar($tipo, $id, $corpo);
  if (!in_array((int)$r['status'], [200, 201], true)) {
    return _fin_erro_bling($r, 'O Bling recusou a baixa.');
  }
  /* A situação vem do detalhe re-lido (o Bling passa a 2 = Pago/Recebido). O portador e a
     categoria da baixa também ficam gravados na conta — por isso entram no forçado. */
  $nova = _fin_regravar($pdo, $tipo, $id, $linha, ['portador_id' => $pid, 'categoria_id' => $cat]);
  audit('financeiro_baixou', $u['email'] ?? null, "$tipo id=$id data=$data valor=" . (string)($linha['valor'] ?? ''));
  return [200, ['ok' => true, 'linha' => $nova]];
}
