<?php
/* inc/pedido_detalhe.php — ficha COMPLETA de um pedido, ao vivo (Plano 275).

   O espelho local (`pedidos` + `pedido_itens`) guarda pouco: para o pedido do site só
   nome × qtd dos itens e quatro rótulos; para o pedido OFF (Bling) nem isso. O operador
   (10/09/2026) pediu "o pedido com todas as informações possíveis" nos dois canais — e
   essas informações só existem AO VIVO: GET /v1/pedido/{numero} da Loja Integrada e
   GET /pedidos/vendas/{id} do Bling.

   As duas funções devolvem o MESMO shape normalizado (o front não sabe de qual canal veio):
     {canal, numero, situacao, datas, cliente, entrega, envio, pagamento, itens, valores,
      cupom, observacoes, observacoes_internas, nota, vendedor, loja, historico, utm}
   Plano 278: a ficha do SITE ganha `bling` => {id, numero, situacao, nota, vendedor_id} — a
   cópia do pedido no Bling (ou null enquanto a LI não empurrou / o Bling estiver fora).

   Cache de 60 s em bling_cache (bling_cache_lembrar): o dado BRUTO é o que fica em cache —
   o cache é compartilhado entre papéis, então a máscara do CPF e a zeragem de dinheiro
   (papel sem receita, mesma regra do $semDinheiro de api/clientes.php) acontecem SEMPRE
   na saída, nunca antes de gravar. Sem rede e sem cache → null (o front cai no espelho). */
declare(strict_types=1);
require_once __DIR__ . '/loja_client.php';
require_once __DIR__ . '/bling_client.php';
require_once __DIR__ . '/clientes_db.php';

/* CPF/CNPJ SEMPRE mascarado na saída: `***.456.789-**` / `**.345.678/0001-**`. */
function pedido_doc_mascarado($doc): ?string {
  $d = preg_replace('/\D/', '', (string)$doc);
  if ($d === '') return null;
  if (strlen($d) === 11) return '***.' . substr($d, 3, 3) . '.' . substr($d, 6, 3) . '-**';
  if (strlen($d) === 14) return '**.' . substr($d, 2, 3) . '.' . substr($d, 5, 3) . '/' . substr($d, 8, 4) . '-**';
  return '***';
}

function _ped_num($v): ?float {
  if ($v === null || $v === '') return null;
  return is_numeric($v) ? (float)$v : null;
}
function _ped_str($v): ?string {
  $s = trim((string)($v ?? ''));
  // Bling devolve '0000-00-00' em data vazia (dataPrevista, dataSaida): é ausência, não data.
  return ($s === '' || $s === '0000-00-00') ? null : $s;
}

/* Situações da Loja Integrada (GET /v1/situacao/ → {meta, objects}). Cache 6 h. É a lista
   que valida o `codigo` da ação li_situacao — nunca se aceita código solto. */
function li_situacoes(): array {
  $env = bling_cache_lembrar('li_situacoes', 21600, function () {
    [$st, $j] = loja_get('situacao/');
    if ($st !== 200 || !is_array($j['objects'] ?? null)) return [];
    $out = [];
    foreach ($j['objects'] as $s) {
      $codigo = _ped_str($s['codigo'] ?? null);
      if ($codigo === null) continue;
      $out[] = ['id' => (int)($s['id'] ?? 0), 'codigo' => $codigo, 'nome' => (string)($s['nome'] ?? $codigo),
                'aprovado' => !empty($s['aprovado']), 'cancelado' => !empty($s['cancelado']), 'final' => !empty($s['final']),
                'notificar_comprador' => !empty($s['notificar_comprador'])];
    }
    return $out ? ['lista' => $out] : [];
  });
  return $env['lista'] ?? [];
}

/* Dado BRUTO do pedido do site + histórico de situações, com cache de 60 s. Envelope
   ['pedido'=>…,'historico'=>[…]] porque bling_cache_lembrar não grava array vazio. */
function pedido_li_bruto(string $numero): ?array {
  $env = bling_cache_lembrar("ped_li:$numero", 60, function () use ($numero) {
    [$st, $j] = loja_get("pedido/$numero");
    if ($st !== 200 || !is_array($j) || empty($j['numero'])) return [];
    [$hs, $h] = loja_get("situacao_historico/search?numero=$numero");
    return ['pedido' => $j, 'historico' => ($hs === 200 && is_array($h['objects'] ?? null)) ? $h['objects'] : []];
  });
  return is_array($env['pedido'] ?? null) ? $env : null;
}

/* Apaga o cache da ficha depois de uma escrita (situação, rastreio, edição) — senão a tela
   mostraria por até 60 s o pedido de antes da ação. */
function pedido_detalhe_invalidar(string $chave): void {
  try { db()->prepare('DELETE FROM bling_cache WHERE chave=?')->execute([$chave]); } catch (Throwable $e) { /* cache é otimização */ }
}

function pedido_detalhe_site(string $numero, bool $verReceita): ?array {
  if (!preg_match('/^\d{1,12}$/', $numero)) return null;
  $env = pedido_li_bruto($numero);
  if ($env === null) return null;
  $p = $env['pedido'];
  $sit = is_array($p['situacao'] ?? null) ? $p['situacao'] : [];
  $cli = is_array($p['cliente'] ?? null) ? $p['cliente'] : [];
  $end = is_array($p['endereco_entrega'] ?? null) ? $p['endereco_entrega'] : [];
  $pag = is_array($p['pagamentos'][0] ?? null) ? $p['pagamentos'][0] : [];
  $env0 = is_array($p['envios'][0] ?? null) ? $p['envios'][0] : [];
  $cup = is_array($p['cupom_desconto'] ?? null) ? $p['cupom_desconto'] : null;
  $itens = [];
  foreach ((array)($p['itens'] ?? []) as $it) {
    if (!is_array($it)) continue;
    $var = [];
    foreach ((array)($it['variacao'] ?? []) as $v) { if (is_array($v) && _ped_str($v['nome'] ?? null)) $var[] = trim((string)$v['nome']); }
    $itens[] = ['sku' => _ped_str($it['sku'] ?? null), 'nome' => _ped_str($it['nome'] ?? null), 'variacao' => $var ? implode(' / ', $var) : null,
                'qtd' => _ped_num($it['quantidade'] ?? null), 'unitario' => _ped_num($it['preco_venda'] ?? null),
                'subtotal' => _ped_num($it['preco_subtotal'] ?? null), 'desconto_pct' => null];
  }
  $hist = [];
  foreach ((array)($env['historico'] ?? []) as $h) {
    if (!is_array($h)) continue;
    $nome = _ped_str($h['situacao']['nome'] ?? null);
    if ($nome !== null) $hist[] = ['quando' => _ped_str($h['data'] ?? null), 'nome' => $nome, 'por' => _ped_str($h['alterado_por_nome'] ?? $h['alterado_por'] ?? null)];
  }
  $d = [
    'canal' => 'site', 'numero' => (string)$p['numero'],
    'situacao' => ['nome' => _ped_str($sit['nome'] ?? null), 'codigo' => _ped_str($sit['codigo'] ?? null), 'id' => isset($sit['id']) ? (int)$sit['id'] : null,
                   'cancelado' => !empty($sit['cancelado']), 'aprovado' => !empty($sit['aprovado'])],
    'datas' => ['criacao' => _ped_str($p['data_criacao'] ?? null), 'modificacao' => _ped_str($p['data_modificacao'] ?? null)],
    'cliente' => ['nome' => _ped_str($cli['nome'] ?? null), 'email' => _ped_str($cli['email'] ?? null),
                  'telefone' => _ped_str($cli['telefone_celular'] ?? $cli['telefone_principal'] ?? null),
                  'documento_mascarado' => pedido_doc_mascarado($cli['cpf'] ?? $cli['cnpj'] ?? null)],
    'entrega' => ['nome' => _ped_str($end['nome'] ?? null), 'endereco' => _ped_str($end['endereco'] ?? null), 'numero' => _ped_str($end['numero'] ?? null),
                  'complemento' => _ped_str($end['complemento'] ?? null), 'bairro' => _ped_str($end['bairro'] ?? null), 'cidade' => _ped_str($end['cidade'] ?? null),
                  'uf' => _ped_str($end['estado'] ?? null), 'cep' => _ped_str($end['cep'] ?? null), 'referencia' => _ped_str($end['referencia'] ?? null)],
    'envio' => ['forma' => _ped_str($env0['forma_envio']['nome'] ?? null), 'valor' => _ped_num($env0['valor'] ?? null),
                'prazo' => isset($env0['prazo']) && $env0['prazo'] !== '' ? (int)$env0['prazo'] : null,
                'rastreio' => _ped_str($env0['objeto'] ?? null), 'link' => _ped_str($env0['link_rastreio'] ?? null),
                'envio_id' => isset($env0['id']) ? (int)$env0['id'] : null],
    'pagamento' => ['forma' => _ped_str($pag['forma_pagamento']['nome'] ?? null), 'tipo' => _ped_str($pag['pagamento_tipo'] ?? null),
                    'parcelamento' => isset($pag['parcelamento']) && $pag['parcelamento'] !== '' ? (int)$pag['parcelamento'] : null,
                    'parcelas' => [], 'pix' => !empty($pag['pix_code']), 'boleto' => !empty($pag['boleto_url'])],
    'itens' => $itens,
    'valores' => ['subtotal' => _ped_num($p['valor_subtotal'] ?? null), 'frete' => _ped_num($p['valor_envio'] ?? null),
                  'desconto' => _ped_num($p['valor_desconto'] ?? null), 'outras' => null, 'total' => _ped_num($p['valor_total'] ?? null)],
    'cupom' => $cup ? ['codigo' => _ped_str($cup['codigo'] ?? null), 'descricao' => _ped_str($cup['descricao'] ?? null),
                       'valor' => _ped_num($cup['valor'] ?? null), 'tipo' => _ped_str($cup['tipo'] ?? null)] : null,
    'observacoes' => _ped_str($p['cliente_obs'] ?? null), 'observacoes_internas' => null,
    'nota' => null, 'vendedor' => null, 'loja' => null, 'historico' => $hist,
    'utm' => _ped_str($p['utm_campaign'] ?? null),
    'id_externo' => _ped_str($p['id_externo'] ?? null),
    'bling' => null,
  ];
  /* Plano 278 — a CÓPIA deste pedido no Bling. A Loja Integrada empurra todo pedido do site
     para lá (é onde sai a nota fiscal e baixa o estoque), então "editar o pedido do site" é
     editar essa cópia: ela é achada por numerosLojas[]=<número da LI>. Reaproveita o cache
     `ped_bling:{id}` do ramo OFF (pedido_detalhe_bling), com $verReceita=true de propósito —
     nada de R$ entra em `bling`, então _pedido_sem_dinheiro() não precisa saber deste bloco.
     Bling fora do ar NUNCA derruba a ficha do site: `bling` fica null e a tela avisa. */
  $copia = bling_pedido_por_numero_loja($numero);
  $bid = (int)($copia['id'] ?? 0);
  if ($bid > 0) {
    $det = pedido_detalhe_bling($bid, true);
    $d['bling'] = [
      'id' => $bid,
      'numero' => $det !== null ? (string)$det['numero'] : 'B' . (string)($copia['numero'] ?? ''),
      'situacao' => $det !== null ? ($det['situacao']['nome'] ?? null) : _bling_situacao_nome($copia['situacao'] ?? null),
      'nota' => $det !== null ? $det['nota'] : null,
      'vendedor_id' => $det !== null ? ($det['vendedor_id'] ?? null) : null,
      'tem_volume' => $det !== null ? ($det['envio']['tem_volume'] ?? false) : false,
      'rastreio' => $det !== null ? ($det['envio']['rastreio'] ?? null) : null,
    ];
    $d['nota'] = $d['bling']['nota'];   // a NF de um pedido do site sai no Bling: é a nota da cópia
  }
  return $verReceita ? $d : _pedido_sem_dinheiro($d);
}

/* Rótulo de `transporte.fretePorConta` do Bling (spec v3). */
function _ped_frete_por_conta($v): ?string {
  $m = [0 => 'Emitente (CIF)', 1 => 'Destinatário (FOB)', 2 => 'Terceiros', 3 => 'Próprio, por conta do remetente',
        4 => 'Próprio, por conta do destinatário', 9 => 'Sem frete'];
  return ($v === null || $v === '') ? null : ($m[(int)$v] ?? null);
}

function pedido_detalhe_bling(int $blingId, bool $verReceita): ?array {
  if ($blingId <= 0) return null;
  $env = bling_cache_lembrar("ped_bling:$blingId", 60, function () use ($blingId) {
    $d = bling_pedido_detalhe($blingId);
    return $d ? ['pedido' => $d] : [];
  });
  $p = is_array($env['pedido'] ?? null) ? $env['pedido'] : null;
  if ($p === null) return null;
  $p = bling_resolver_vendedor($p);
  $tr = is_array($p['transporte'] ?? null) ? $p['transporte'] : [];
  $et = is_array($tr['etiqueta'] ?? null) ? $tr['etiqueta'] : [];
  $vol = is_array($tr['volumes'][0] ?? null) ? $tr['volumes'][0] : [];
  $parcelas = [];
  foreach ((array)($p['parcelas'] ?? []) as $pc) {
    if (!is_array($pc)) continue;
    $parcelas[] = ['vencimento' => _ped_str($pc['dataVencimento'] ?? null), 'valor' => _ped_num($pc['valor'] ?? null),
                   'forma' => bling_forma_nome((int)($pc['formaPagamento']['id'] ?? 0)), 'observacoes' => _ped_str($pc['observacoes'] ?? null)];
  }
  $itens = [];
  foreach ((array)($p['itens'] ?? []) as $it) {
    if (!is_array($it)) continue;
    $qtd = _ped_num($it['quantidade'] ?? null); $val = _ped_num($it['valor'] ?? null); $pct = _ped_num($it['desconto'] ?? null) ?? 0.0;
    $itens[] = ['sku' => _ped_str($it['codigo'] ?? null), 'nome' => _ped_str($it['descricao'] ?? null), 'variacao' => null,
                'qtd' => $qtd, 'unitario' => $val,
                'subtotal' => ($qtd !== null && $val !== null) ? round($qtd * $val * (1 - $pct / 100), 2) : null,
                'desconto_pct' => $pct > 0 ? $pct : null, 'produto_id' => isset($it['produto']['id']) ? (int)$it['produto']['id'] : null];
  }
  $vendedorNome = _ped_str($p['vendedorNome'] ?? null);
  if ($vendedorNome === null && !empty($p['vendedor']['id'])) {
    if (!function_exists('cadastro_ref')) require_once __DIR__ . '/cadastro.php';
    foreach (cadastro_ref()['vendedores'] as $v) if ((int)$v['id'] === (int)$p['vendedor']['id']) { $vendedorNome = $v['nome']; break; }
  }
  $desc = is_array($p['desconto'] ?? null) ? $p['desconto'] : [];
  $d = [
    'canal' => 'bling', 'numero' => 'B' . (string)$p['numero'], 'bling_id' => (int)($p['id'] ?? $blingId),
    'situacao' => ['nome' => _bling_situacao_nome($p['situacao'] ?? null), 'codigo' => null, 'id' => isset($p['situacao']['id']) ? (int)$p['situacao']['id'] : null,
                   'cancelado' => _bling_situacao_cancelada($p['situacao'] ?? null)],
    'datas' => ['criacao' => _ped_str($p['data'] ?? null), 'saida' => _ped_str($p['dataSaida'] ?? null), 'prevista' => _ped_str($p['dataPrevista'] ?? null)],
    'cliente' => ['nome' => _ped_str($p['contato']['nome'] ?? null), 'email' => null, 'telefone' => null,
                  'documento_mascarado' => pedido_doc_mascarado($p['contato']['numeroDocumento'] ?? null), 'contato_id' => isset($p['contato']['id']) ? (int)$p['contato']['id'] : null],
    'entrega' => ['nome' => _ped_str($tr['contato']['nome'] ?? null), 'endereco' => _ped_str($et['endereco'] ?? null), 'numero' => _ped_str($et['numero'] ?? null),
                  'complemento' => _ped_str($et['complemento'] ?? null), 'bairro' => _ped_str($et['bairro'] ?? null), 'cidade' => _ped_str($et['municipio'] ?? null),
                  'uf' => _ped_str($et['uf'] ?? null), 'cep' => _ped_str($et['cep'] ?? null), 'referencia' => null],
    'envio' => ['forma' => _ped_str($vol['servico'] ?? null) ?? _ped_frete_por_conta($tr['fretePorConta'] ?? null), 'valor' => _ped_num($tr['frete'] ?? null),
                'prazo' => null, 'rastreio' => _ped_str($vol['codigoRastreamento'] ?? null), 'tem_volume' => trim((string)($vol['servico'] ?? '')) !== '',
                'link' => null, 'envio_id' => null],
    'pagamento' => ['forma' => $parcelas[0]['forma'] ?? null, 'tipo' => null, 'parcelamento' => count($parcelas) ?: null,
                    'parcelas' => $parcelas, 'pix' => false, 'boleto' => false],
    'itens' => $itens,
    'valores' => ['subtotal' => _ped_num($p['totalProdutos'] ?? null), 'frete' => _ped_num($tr['frete'] ?? null),
                  'desconto' => _ped_num($desc['valor'] ?? null), 'desconto_unidade' => _ped_str($desc['unidade'] ?? null),
                  'outras' => _ped_num($p['outrasDespesas'] ?? null), 'total' => _ped_num($p['total'] ?? null)],
    'cupom' => null,
    'observacoes' => _ped_str($p['observacoes'] ?? null), 'observacoes_internas' => _ped_str($p['observacoesInternas'] ?? null),
    'nota' => !empty($p['notaFiscal']['id']) ? ['id' => (int)$p['notaFiscal']['id']] : null,
    'vendedor' => $vendedorNome, 'vendedor_id' => isset($p['vendedor']['id']) ? (int)$p['vendedor']['id'] : null,
    'loja' => isset($p['loja']['id']) ? (int)$p['loja']['id'] : null, 'historico' => [], 'utm' => null,
    'numero_loja' => _ped_str($p['numeroLoja'] ?? null),
  ];
  return $verReceita ? $d : _pedido_sem_dinheiro($d);
}

/* Papel sem receita (mídia): nenhum valor em R$ sai daqui — mesma regra de CAMPOS_DINHEIRO
   em api/clientes.php. Zera (null) unitário/subtotal dos itens, valores, valor das parcelas,
   frete e valor do cupom. */
function _pedido_sem_dinheiro(array $d): array {
  foreach ($d['itens'] as &$it) { $it['unitario'] = null; $it['subtotal'] = null; }
  unset($it);
  foreach (array_keys($d['valores']) as $k) $d['valores'][$k] = null;
  foreach ($d['pagamento']['parcelas'] as &$pc) $pc['valor'] = null;
  unset($pc);
  $d['envio']['valor'] = null;
  if (is_array($d['cupom'])) $d['cupom']['valor'] = null;
  return $d;
}
