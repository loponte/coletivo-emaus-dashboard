<?php
/* inc/cadastro.php — regra de cliente + venda física no Bling (Plano 250). Sem HTTP. */
declare(strict_types=1);

function cadastro_normalizar_tel($v): ?string {
  $d = preg_replace('/\D/', '', (string)$v);
  return strlen($d) >= 10 && strlen($d) <= 13 ? $d : null;
}

/* Arredondamento IDÊNTICO ao CadVenda.centavos/totalItem do JS: floor(x + 0.5) nos dois lados.
   round() do PHP <= 8.3 pré-arredonda a 15 dígitos e diverge do Math.round em casos como
   0,036 × 8,75 (PHP 32, JS 31) — e a soma das parcelas de uma venda válida viraria 400. */
function _cad_arred(float $x): int { return (int)floor($x + 0.5); }

function _cad_centavos($v): int {
  if (is_int($v)) return $v * 100;
  if (is_float($v)) return _cad_arred($v * 100);
  $s = preg_replace('/\s+/', '', (string)$v);
  if (str_contains($s, ',')) $s = str_replace(',', '.', str_replace('.', '', $s));
  elseif (preg_match('/^-?\d{1,3}(\.\d{3})+$/', $s)) $s = str_replace('.', '', $s);   // "1.234" = mil e 234, como no JS
  return is_numeric($s) ? _cad_arred((float)$s * 100) : 0;
}

function _cad_data($v): bool {
  $d = DateTime::createFromFormat('!Y-m-d', (string)$v);
  return $d !== false && $d->format('Y-m-d') === (string)$v;
}

function cadastro_totais(array $venda): array {
  $bruto = $totalItens = 0; $somaQtd = 0.0;
  foreach ($venda['itens'] ?? [] as $it) {
    $qtd = round((float)($it['quantidade'] ?? 0), 3);
    $valor = (int)($it['valor_c'] ?? _cad_centavos($it['valor'] ?? 0));
    $desc = (float)($it['desconto_pct'] ?? 0);
    $somaQtd += $qtd;
    $bruto += _cad_arred($qtd * $valor);
    $totalItens += _cad_arred($qtd * $valor * (100 - $desc) / 100);
  }
  $desconto = (int)($venda['desconto_c'] ?? _cad_centavos($venda['desconto'] ?? 0));
  $outras = (int)($venda['outras_c'] ?? _cad_centavos($venda['outras_despesas'] ?? 0));
  return ['nItens' => count($venda['itens'] ?? []), 'somaQtd' => round($somaQtd, 3),
    'descItensC' => $bruto - $totalItens, 'totalItensC' => $totalItens,
    'totalC' => max(0, $totalItens - $desconto + $outras)];
}

function _cad_erro(string $campo, string $message): array { return ['campo' => $campo, 'message' => $message]; }

function cadastro_validar(array $b): array {
  $c = is_array($b['cliente'] ?? null) ? $b['cliente'] : [];
  $nome = trim((string)($c['nome'] ?? ''));
  if (mb_strlen($nome) < 2 || mb_strlen($nome) > 120) return _cad_erro('cliente.nome', 'Informe um nome de 2 a 120 caracteres.');
  $tel = cadastro_normalizar_tel($c['whatsapp'] ?? '');
  if ($tel === null) return _cad_erro('cliente.whatsapp', 'Informe um WhatsApp com 10 a 13 dígitos.');
  $cpf = preg_replace('/\D/', '', (string)($c['cpf'] ?? ''));
  if ($cpf !== '' && strlen($cpf) !== 11) return _cad_erro('cliente.cpf', 'O CPF deve ter 11 dígitos.');
  $email = trim((string)($c['email'] ?? ''));
  if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) return _cad_erro('cliente.email', 'Informe um e-mail válido.');
  $nasc = trim((string)($c['nascimento'] ?? ''));
  if ($nasc !== '' && !_cad_data($nasc)) return _cad_erro('cliente.nascimento', 'Informe uma data de nascimento válida.');
  $tipo = strtoupper((string)($c['tipo'] ?? 'F'));
  if (!in_array($tipo, ['F', 'J'], true)) return _cad_erro('cliente.tipo', 'Tipo de pessoa inválido.');
  $chave = trim((string)($b['chave'] ?? ''));
  if (!preg_match('/^[A-Za-z0-9-]{16,80}$/', $chave)) return _cad_erro('chave', 'Chave do cadastro inválida.');
  $modo = ($b['modo'] ?? '') === 'completo' ? 'completo' : 'simples';
  $out = ['chave' => $chave, 'modo' => $modo, 'cliente' => $c + []];
  $out['cliente'] = array_merge($c, ['nome' => $nome, 'whatsapp' => $tel, 'cpf' => $cpf,
    'email' => $email, 'nascimento' => $nasc, 'tipo' => $tipo,
    'bling_contato_id' => max(0, (int)($c['bling_contato_id'] ?? 0))]);

  $v = is_array($b['venda'] ?? null) ? $b['venda'] : null;
  if ($v === null) { $out['venda'] = null; return $out; }
  $itens = is_array($v['itens'] ?? null) ? $v['itens'] : [];
  if (count($itens) < 1 || count($itens) > 50) return _cad_erro('venda.itens', 'A venda deve ter de 1 a 50 itens.');
  $norm = [];
  foreach ($itens as $i => $it) {
    $cod = trim((string)($it['codigo'] ?? '')); $desc = trim((string)($it['descricao'] ?? ''));
    if ($desc === '' && $cod !== '') $desc = $cod;   // o front aceita "código OU produto"; a descrição é obrigatória no Bling
    $qtd = round((float)($it['quantidade'] ?? 0), 3); $valorC = _cad_centavos($it['valor'] ?? 0);
    $pct = (float)($it['desconto_pct'] ?? 0);
    if (mb_strlen($cod) > 60) return _cad_erro("venda.itens.$i.codigo", 'O código deve ter no máximo 60 caracteres.');
    if ($desc === '' || mb_strlen($desc) > 120) return _cad_erro("venda.itens.$i.descricao", 'Informe a descrição do item.');
    if ($qtd <= 0 || $qtd > 999) return _cad_erro("venda.itens.$i.quantidade", 'A quantidade deve ser maior que zero e até 999.');
    if ($valorC < 0 || $valorC > 9999999) return _cad_erro("venda.itens.$i.valor", 'O valor do item é inválido.');
    if ($pct < 0 || $pct > 100) return _cad_erro("venda.itens.$i.desconto_pct", 'O desconto do item deve ficar entre 0 e 100%.');
    $norm[] = ['codigo' => $cod, 'descricao' => $desc, 'quantidade' => $qtd,
               'valor_c' => $valorC, 'desconto_pct' => $pct];
  }
  $descC = _cad_centavos($v['desconto'] ?? 0); $outrasC = _cad_centavos($v['outras_despesas'] ?? 0);
  if ($descC < 0 || $descC > 9999999) return _cad_erro('venda.desconto', 'O desconto da venda é inválido.');
  if ($outrasC < 0 || $outrasC > 9999999) return _cad_erro('venda.outras_despesas', 'As outras despesas são inválidas.');
  $data = (string)($v['data'] ?? '');
  if (!_cad_data($data)) return _cad_erro('venda.data', 'Informe uma data de venda válida.');
  $vid = (int)($v['vendedor_id'] ?? 0); $fid = (int)($v['forma_id'] ?? 0); $sid = (int)($v['situacao_id'] ?? 0);
  $refs = cadastro_ref();
  $ids = static fn(array $a): array => array_map('intval', array_column($a, 'id'));
  if ($vid <= 0 || !in_array($vid, $ids($refs['vendedores']), true)) return _cad_erro('venda.vendedor_id', 'Escolha um vendedor válido.');
  if ($fid <= 0 || !in_array($fid, $ids($refs['formas']), true)) return _cad_erro('venda.forma_id', 'Escolha uma forma de pagamento válida.');
  if ($sid <= 0 || !in_array($sid, $ids($refs['situacoes']), true)) return _cad_erro('venda.situacao_id', 'Escolha uma situação válida.');
  $pars = is_array($v['parcelas'] ?? null) ? $v['parcelas'] : [];
  if (count($pars) < 1 || count($pars) > 12) return _cad_erro('venda.parcelas', 'A venda deve ter de 1 a 12 parcelas.');
  $pn = []; $soma = 0;
  foreach ($pars as $i => $p) {
    $pc = _cad_centavos($p['valor'] ?? 0); $ven = (string)($p['vencimento'] ?? '');
    if (!_cad_data($ven)) return _cad_erro("venda.parcelas.$i.vencimento", 'Informe um vencimento válido.');
    if ($pc <= 0) return _cad_erro("venda.parcelas.$i.valor", 'O valor da parcela deve ser maior que zero.');
    $pn[] = ['vencimento' => $ven, 'valor_c' => $pc]; $soma += $pc;
  }
  $out['venda'] = array_merge($v, ['itens' => $norm, 'desconto_c' => $descC, 'outras_c' => $outrasC,
    'data' => $data, 'vendedor_id' => $vid, 'forma_id' => $fid, 'situacao_id' => $sid, 'parcelas' => $pn]);
  $tot = cadastro_totais($out['venda']);
  if ($soma !== $tot['totalC']) return _cad_erro('venda.parcelas', 'A soma das parcelas deve ser igual ao total da venda.');
  return $out;
}

function cadastro_ref(bool $forcar = false): array {
  $ttl = $forcar ? 0 : 21600;
  /* O nome do vendedor vem em `contato.nome`, NÃO na raiz (spec + resposta real conferidas em
     31/08/2026: os 5 vendedores voltavam com nome vazio e o select do Cadastro mostrava opções
     em branco). Entrada sem id ou sem nome é descartada — opção em branco não é escolha.
     Chave de cache 'vendedores2' de propósito: a 'vendedores' de produção ficou envenenada
     com os nomes vazios e não há como apagá-la de fora (só SFTP, sem shell). */
  $vendedores = bling_cache_lembrar('vendedores2', $ttl, fn() => array_values(array_filter(
    array_map(fn($r) => ['id'=>(int)($r['id'] ?? 0), 'nome'=>trim((string)($r['contato']['nome'] ?? $r['nome'] ?? ''))],
              bling_get('/vendedores', ['situacaoContato'=>'A'], 10) ?? []),
    fn($v) => $v['id'] > 0 && $v['nome'] !== '')));   // situacaoContato conferido na spec OpenAPI (28/08/2026)
  $formas = bling_cache_lembrar('formas', $ttl, fn() => array_map(fn($r) => ['id'=>(int)$r['id'],'descricao'=>(string)($r['descricao'] ?? '')], bling_get('/formas-pagamentos', ['situacao'=>1], 10) ?? []));
  $situacoes = _cad_situacoes($ttl);   // Plano 273 — cache compartilhado com os pedidos.
  return ['vendedores'=>$vendedores, 'formas'=>$formas, 'situacoes'=>$situacoes,
          'loja_id'=>(int)($GLOBALS['CFG']['BLING_LOJA_ID'] ?? 0)];
}

/* Plano 273 — uma única carga/cache para Cadastro, webhook e reparo dos pedidos. */
function _cad_situacoes(int $ttl = 21600): array {
  return bling_cache_lembrar('situacoes', $ttl, function () {
    $mods = bling_get('/situacoes/modulos', [], 10) ?? [];
    $mid = 0; foreach ($mods as $m) if (strcasecmp((string)($m['nome'] ?? $m['descricao'] ?? ''), 'Vendas') === 0) { $mid = (int)$m['id']; break; }
    if (!$mid) return [];
    return array_map(fn($r) => ['id'=>(int)$r['id'],'nome'=>(string)($r['nome'] ?? $r['descricao'] ?? '')], bling_get("/situacoes/modulos/$mid", [], 10) ?? []);
  });
}

/* Plano 273 — indisponibilidade do Bling com cache frio mantém o fallback do pedido. */
function bling_situacoes_nomes(): array {
  try {
    $mapa = [];
    foreach (_cad_situacoes() as $s) {
      $id = (int)($s['id'] ?? 0); $nome = trim((string)($s['nome'] ?? ''));
      if ($id > 0 && $nome !== '') $mapa[$id] = $nome;
    }
    return $mapa;
  } catch (Throwable $e) { return []; }
}

function cadastro_buscar_produtos(string $q): array {
  $app = db();
  $ct = $app->query('SELECT COUNT(*) FROM bling_produtos'); $temBling = (int)$ct->fetchColumn() > 0; $ct->closeCursor();
  if ($temBling) return ['produtos'=>mb_strlen(trim($q)) < 2 ? [] : bling_produtos_buscar($app, $q), 'fonte'=>'bling'];
  $pdo = clientes_db(); if (!$pdo || mb_strlen(trim($q)) < 2) return ['produtos'=>[], 'fonte'=>'li'];
  /* Plano 265 — mesmos termos em AND nas duas fontes; cada termo pode casar nome ou SKU. */
  $termos = array_values(array_filter(preg_split('/\s+/', trim($q)) ?: [])); $where=[]; $vals=[];
  foreach ($termos as $i=>$termo) { $where[]="(nome LIKE :t$i OR sku LIKE :t$i)"; $vals[":t$i"]='%'.$termo.'%'; }
  $st = $pdo->prepare("SELECT sku,nome,COALESCE(preco_promocional,preco_venda,preco_cheio) preco,
      estoque_quantidade estoque FROM produtos p WHERE ativo=1 AND removido=0 AND ".implode(' AND ',$where)."
      AND (pai_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM produtos f WHERE f.pai_id=p.id AND f.removido=0))
      ORDER BY p.id LIMIT 60");
  $st->execute($vals);
  $produtos = array_map(fn($r) => ['sku'=>$r['sku'],'nome'=>$r['nome'],'preco'=>$r['preco']===null?null:(float)$r['preco'],
    'estoque'=>$r['estoque']===null?null:(int)$r['estoque']], $st->fetchAll());
  return ['produtos'=>$produtos, 'fonte'=>'li'];
}

function _cad_status(int $id, string $status, array $campos = []): void {
  $set = ['status=?']; $vals = [$status];
  foreach ($campos as $k=>$v) { $set[] = "$k=?"; $vals[] = $v; }
  $vals[] = $id; db()->prepare('UPDATE cadastros SET '.implode(',', $set).' WHERE id=?')->execute($vals);
}

/* Borda de idempotência e de concorrência; a regra de negócio fica em _cadastro_processar().
   Estados: iniciado → processando → contato_ok | pedido_ok (finais, repetem o resultado)
                                   | contato_erro | pedido_erro | pedido_incerto | erro_interno (permitem retry). */
function cadastro_salvar(array $u, array $b): array {
  $pdo = db();
  /* Plano 250 — etapa 1: este SELECT é a guarda de idempotência coberta por mutação. */
  $st = $pdo->prepare('SELECT * FROM cadastros WHERE chave=?'); $st->execute([$b['chave']]); $row = $st->fetch();
  if ($row && in_array($row['status'], ['contato_ok','pedido_ok'], true) && $row['resultado']) {
    $r = json_decode($row['resultado'], true) ?: []; $r['repetido'] = true; return [200, $r];
  }
  if (!$row) {
    $ins = $pdo->prepare("INSERT OR IGNORE INTO cadastros(chave,criado_em,criado_por_uid,criado_por_nome,modo,nome,telefone,status)
      VALUES(?,?,?,?,?,?,?,'iniciado')");
    $ins->execute([$b['chave'],gmdate('c'),(string)$u['id'],(string)$u['name'],$b['modo'],$b['cliente']['nome'],$b['cliente']['whatsapp']]);
    /* Corrida: dois POSTs com a MESMA chave (duplo clique, duas abas). O SELECT acima não viu
       linha para nenhum dos dois; o UNIQUE de `chave` faz o segundo INSERT ser ignorado. */
    if (!$ins->rowCount()) return [409, ['ok'=>false,'message'=>'Este cadastro já está sendo salvo. Aguarde um instante.']];
    $id = (int)$pdo->lastInsertId();
    $row = ['id'=>$id,'bling_contato_id'=>null,'contato_reutilizado'=>0,'status'=>'iniciado','erro'=>null];
  } else { $id = (int)$row['id']; }
  /* Claim atômico: o primeiro request pode ainda estar esperando o Bling quando o segundo
     chega (rede oscilou, o front reabilitou o botão, o vendedor clicou de novo). Só quem
     vira a linha para 'processando' segue; o outro recebe 409 e não cria nada no Bling. */
  $claim = $pdo->prepare("UPDATE cadastros SET status='processando' WHERE id=? AND status<>'processando'");
  $claim->execute([$id]);
  if (!$claim->rowCount()) return [409, ['ok'=>false,'message'=>'Este cadastro já está sendo salvo. Aguarde um instante.']];
  try {
    return _cadastro_processar($u, $b, $id, $row);
  } catch (Throwable $e) {
    _cad_status($id, 'erro_interno', ['erro'=>substr($e->getMessage(), 0, 300)]);   // libera o retry
    throw $e;
  }
}

function _cadastro_processar(array $u, array $b, int $id, array $row): array {
  /* Plano 274 — a linha continua soberana no retry (decisão 6 do Plano 250).
     Na primeira tentativa, GET /contatos/{id} confirma a existência do id escolhido:
     fecha o buraco de confiar num id inventado, sem criar outro contato silenciosamente.
     O papel cadastro já permite escolher qualquer contato existente no Bling. */
  $c = $b['cliente']; $contatoId = (int)($row['bling_contato_id'] ?? 0);
  $reutilizado = (bool)($row['contato_reutilizado'] ?? false); $contato = null;
  if ($contatoId) { $contato = ['id'=>$contatoId]; }
  elseif (($c['bling_contato_id'] ?? 0) > 0) {
    $contato = bling_contato((int)$c['bling_contato_id']);
    if (empty($contato['id']) || (int)$contato['id'] !== (int)$c['bling_contato_id']) {
      $msg = 'Cliente não encontrado no Bling.';
      _cad_status($id, 'contato_erro', ['erro'=>$msg]);
      return [($GLOBALS['__bling_ultimo_status'] ?? 0) === 404 ? 400 : 502,
        ['ok'=>false,'etapa'=>'contato','message'=>$msg]];
    }
    $contatoId = (int)$contato['id']; $reutilizado = true;
  }
  else {
    $filtro = $c['cpf'] !== '' ? ['numeroDocumento'=>$c['cpf']] : ['telefone'=>$c['whatsapp']];
    $achados = bling_get('/contatos', $filtro, 10) ?? [];
    if (!empty($achados[0]['id'])) { $contato=$achados[0]; $contatoId=(int)$contato['id']; $reutilizado=true; }
    else {
      // telefone E celular com o mesmo número: o filtro `?telefone=` do Bling casa pelo campo telefone;
      // só gravar em celular deixaria o cliente recorrente do modo simples sem dedupe.
      $payload = ['nome'=>$c['nome'],'tipo'=>$c['tipo'],'situacao'=>'A','celular'=>$c['whatsapp'],'telefone'=>$c['whatsapp']];
      if ($c['cpf'] !== '') $payload['numeroDocumento']=$c['cpf']; if ($c['email'] !== '') $payload['email']=$c['email'];
      if ($c['nascimento'] !== '') $payload['dadosAdicionais']=['dataNascimento'=>$c['nascimento']];
      $end = array_filter((array)($c['endereco'] ?? []), fn($v) => is_scalar($v) && trim((string)$v) !== '');
      if ($end) $payload['endereco']=['geral'=>['cep'=>$end['cep']??null,'uf'=>$end['uf']??null,'municipio'=>$end['cidade']??null,
        'bairro'=>$end['bairro']??null,'endereco'=>$end['logradouro']??null,'numero'=>$end['numero']??null,'complemento'=>$end['complemento']??null]];
      if (!empty($b['venda']['vendedor_id'])) $payload['vendedor']=['id'=>$b['venda']['vendedor_id']];
      $rp = bling_post('/contatos', $payload); if (!$rp['data']) { _cad_status($id,'contato_erro',['erro'=>$rp['erro']]); return [502,['ok'=>false,'etapa'=>'contato','message'=>$rp['erro']]]; }
      $contato=$rp['data']; $contatoId=(int)($contato['id']??0);
    }
  }
  $contato = array_merge(['id'=>$contatoId,'nome'=>$c['nome'],'numeroDocumento'=>$c['cpf']?:null,'email'=>$c['email']?:null], (array)$contato);
  _cad_status($id,'processando',['bling_contato_id'=>$contatoId,'contato_reutilizado'=>$reutilizado?1:0]);
  try { $cp=clientes_db(); if ($cp) clientes_db_registrar_contato_bling($cp,$contato,$c['whatsapp']); }
  catch (Throwable $e) { audit('cadastro_espelho_falhou',$u['email'],substr($e->getMessage(),0,160)); }
  $resContato = ['id'=>$contatoId,'reutilizado'=>$reutilizado,'nome'=>(string)($contato['nome'] ?? $c['nome'])];
  if ($b['venda'] === null) {
    $res=['ok'=>true,'cadastro_id'=>$id,'contato'=>$resContato,'pedido'=>null];
    _cad_status($id,'contato_ok',['resultado'=>json_encode($res,JSON_UNESCAPED_UNICODE)]);
    audit('cadastro_salvo',$u['email'],"contato=$contatoId pedido=- total=0"); return [200,$res];
  }
  $v=$b['venda']; $tot=cadastro_totais($v); $total=$tot['totalC']/100;
  /* Retry depois de 'pedido_incerto' (o POST anterior não respondeu — rede/timeout — e o Bling
     PODE ter criado o pedido): antes de POSTar de novo, procura pedido desse contato nessa
     data com o mesmo total e ADOTA. Sem isto, timeout + "tentar de novo" = venda em dobro. */
  $rp = null;
  if (($row['status'] ?? '') === 'pedido_incerto') {
    $lista = bling_get('/pedidos/vendas', ['idContato'=>$contatoId,'dataInicial'=>$v['data'],'dataFinal'=>$v['data']], 10) ?? [];
    foreach ($lista as $pe) {
      if (abs((float)($pe['total'] ?? -1) - $total) < 0.005 && !empty($pe['id'])) { $rp = ['status'=>200,'data'=>$pe,'erro'=>null]; break; }
    }
  }
  if ($rp === null) {
    $prod=bling_produtos_por_codigos(array_column($v['itens'],'codigo')); $itens=[];
    foreach ($v['itens'] as $it) { $pi=['codigo'=>$it['codigo'],'descricao'=>$it['descricao'],'unidade'=>'UN','quantidade'=>$it['quantidade'],
      'valor'=>$it['valor_c']/100,'desconto'=>$it['desconto_pct']]; $p=$prod[strtoupper($it['codigo'])]??null; if (!empty($p['id'])) $pi['produto']=['id'=>$p['id']]; $itens[]=$pi; }
    $pedido=['contato'=>['id'=>$contatoId],'data'=>$v['data'],'dataSaida'=>$v['data'],'vendedor'=>['id'=>$v['vendedor_id']],
      'situacao'=>['id'=>$v['situacao_id']],'itens'=>$itens,'desconto'=>['valor'=>$v['desconto_c']/100,'unidade'=>'REAL'],
      'outrasDespesas'=>$v['outras_c']/100,'parcelas'=>array_map(fn($p)=>['dataVencimento'=>$p['vencimento'],'valor'=>$p['valor_c']/100,
        'formaPagamento'=>['id'=>$v['forma_id']]],$v['parcelas']),'observacoes'=>mb_substr((string)($v['observacoes']??''),0,1000)];
    $loja=(int)($GLOBALS['CFG']['BLING_LOJA_ID']??0); if ($loja>0) $pedido['loja']=['id'=>$loja];
    $rp=bling_post('/pedidos/vendas',$pedido);
    if (!$rp['data']) {
      // status 0 = não houve resposta: o Bling pode ter criado. 4xx/5xx = não criou.
      $status = (int)$rp['status'] === 0 ? 'pedido_incerto' : 'pedido_erro';
      $msg = $status === 'pedido_incerto' ? 'O Bling não respondeu a tempo. Tente de novo: se a venda já tiver entrado, ela será reaproveitada.' : $rp['erro'];
      _cad_status($id,$status,['erro'=>$rp['erro']]);
      return [502,['ok'=>false,'etapa'=>'pedido','message'=>$msg,'contato_id'=>$contatoId]];
    }
  }
  $pid=(int)($rp['data']['id']??0); $numero=(int)($rp['data']['numero']??0);
  $res=['ok'=>true,'cadastro_id'=>$id,'contato'=>$resContato,'pedido'=>['id'=>$pid,'numero'=>$numero,'total'=>$total]];
  _cad_status($id,'pedido_ok',['bling_pedido_id'=>$pid,'bling_numero'=>$numero,'total'=>$total,'vendedor_id'=>$v['vendedor_id'],
    'erro'=>null,'resultado'=>json_encode($res,JSON_UNESCAPED_UNICODE)]);
  try { $det=bling_pedido_detalhe($pid); $cp=clientes_db(); if ($det&&$cp) clientes_db_upsert_bling_lote($cp,[bling_resolver_vendedor($det)]); }
  catch (Throwable $e) { audit('cadastro_pedido_espelho_falhou',$u['email'],substr($e->getMessage(),0,160)); }
  audit('cadastro_salvo',$u['email'],"contato=$contatoId pedido=$numero total=$total"); return [200,$res];
}

/* Plano 274 — shape único para o espelho e a busca/detalhe do Bling. */
function cadastro_cliente_shape(array $r, bool $remoto = false): array {
  $origem = $remoto ? 'bling' : (string)($r['origem'] ?? 'li');
  $bid = $remoto ? (int)$r['id'] : ($origem === 'bling' ? (int)$r['id'] - BLING_ID_CLIENTE_OFFSET : null);
  return ['id'=>$remoto ? BLING_ID_CLIENTE_OFFSET + $bid : (int)$r['id'],
    'nome'=>(string)($r['nome'] ?? ''),
    'telefone'=>(string)($remoto ? (($r['celular'] ?? '') ?: ($r['telefone'] ?? '')) : ($r['telefone'] ?? '')),
    'cpf'=>(string)($r['numeroDocumento'] ?? $r['cpf'] ?? ''), 'email'=>(string)($r['email'] ?? ''),
    'tipo'=>(string)(($r['tipo'] ?? '') ?: 'F'), 'origem'=>$origem, 'bling_id'=>$bid];
}

function cadastro_buscar_clientes(string $q): array {
  $q = trim($q); $local = []; $fonte = 'local';
  if (mb_strlen($q) < 2) return ['clientes'=>[], 'fonte'=>$fonte];
  $pdo = clientes_db();
  if ($pdo) {
    // Plano 274 — termos em AND; telefone normalizado sem pontuação e sem LIKE vazio.
    $registrar = method_exists($pdo, 'createFunction') ? 'createFunction' : 'sqliteCreateFunction';
    $pdo->$registrar('cad_digitos', fn($v)=>preg_replace('/\D/', '', (string)$v), 1);
    $where = []; $vals = [];
    foreach (preg_split('/\s+/', $q) as $i=>$termo) {
      $dig = preg_replace('/\D/', '', $termo);
      $where[] = "(nome LIKE :t$i OR cpf LIKE :t$i OR email LIKE :t$i".
        ($dig !== '' ? " OR cad_digitos(telefone) LIKE :d$i OR cad_digitos(cpf) LIKE :d$i" : '').")";
      $vals[":t$i"] = '%'.$termo.'%'; if ($dig !== '') $vals[":d$i"] = '%'.$dig.'%';
    }
    $st = $pdo->prepare('SELECT id,nome,telefone,cpf,email,tipo,origem FROM clientes WHERE '.implode(' AND ', $where).' ORDER BY nome,id LIMIT 15');
    $st->execute($vals); $local = array_map('cadastro_cliente_shape', $st->fetchAll()); $st->closeCursor();
  }
  $remoto = [];
  if (mb_strlen($q) >= 3) {
    try {
      // Envelope permite cachear busca vazia; falha não reaproveita cache vencido como resposta online.
      $cache = bling_cache_lembrar('contatos_q:'.md5($q), 120, function () use ($q) {
        $rows = bling_get('/contatos', ['pesquisa'=>$q,'limite'=>10], 5);
        if ($rows === null) throw new RuntimeException('Bling indisponível');
        return ['clientes'=>$rows];
      });
      $remoto = array_map(fn($r)=>cadastro_cliente_shape($r, true), $cache['clientes'] ?? []);
      $fonte = 'bling';
    } catch (Throwable $e) { $fonte = 'local'; }
  }
  $out = []; $ids = []; $tels = [];
  foreach (array_merge($remoto, $local) as $r) {
    $bid = $r['bling_id']; $tel = preg_replace('/\D/', '', $r['telefone']);
    $duplicado = ($bid && isset($ids[$bid])) || ($tel !== '' && isset($tels[$tel]));
    if ($bid) $ids[$bid] = true; if ($tel !== '') $tels[$tel] = true;
    if (!$duplicado) $out[] = $r;
  }
  return ['clientes'=>$out, 'fonte'=>$fonte];
}
