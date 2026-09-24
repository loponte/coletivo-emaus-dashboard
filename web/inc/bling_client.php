<?php
/* inc/bling_client.php — cliente mínimo da API Bling v3 rodando NO SERVIDOR (Plano 244).

   Existe porque o payload do webhook de Pedido de venda do Bling é MAGRO por contrato —
   doc oficial (developer.bling.com.br/webhooks, lida em 20/08/2026), versão 1:
     created/updated: {id, data, numero, numeroLoja, total, contato{id}, vendedor{id},
                       loja{id}, situacao{id, valor}}
     deleted:         {id}
   Sem contato.nome, sem numeroDocumento, sem itens. Gravar só isso é o que produziu o
   cliente "—" sem nome e o pedido "Sem itens registrados" na tela (B64709, 20/08/2026):
   o detalhe completo só vem por GET /pedidos/vendas/{id}, e quem tinha token era só o
   backfill no Mac — que ninguém roda sozinho.

   Token OAuth: arquivo JSON em $CFG['BLING_TOKEN_PATH'] (default PRIV_DIR/bling_token.json,
   FORA do docroot), mesmo formato do collector/bling_token.json do Mac:
   {access_token, refresh_token, expires_in, obtido_em, ...}. O refresh_token é ROTACIONADO
   a cada refresh (doc oficial) — quem refresca por último é o dono da cadeia. Depois que
   este arquivo existe no servidor, o Mac deixa de ser dono: o backfill local precisa de
   nova autorização (bling_api.py --auth) se for usado de novo, e isso mata o do servidor.
   Um dono só, de propósito.

   Orçamento: o Bling exige resposta do webhook em 5 s. Um GET aqui custa ~0,5 s; refresh
   (raro, a cada 6 h) mais ~0,5 s. Timeouts curtos e QUALQUER falha devolve null — o
   chamador segue com o payload magro e a autocura completa depois. Nunca lança. */
declare(strict_types=1);

const BLING_TOKEN_MARGEM_S = 300;   // refresca 5 min antes de vencer, igual ao bling_api.py

function bling_api_base(): string {
  // Sobrescrevível só para o teste apontar num Bling FALSO local (deploy/test-webhook-bling.php).
  return rtrim((string)($GLOBALS['CFG']['BLING_API_BASE'] ?? 'https://api.bling.com.br/Api/v3'), '/');
}

function bling_token_path(): string {
  $p = (string)($GLOBALS['CFG']['BLING_TOKEN_PATH'] ?? '');
  if ($p !== '') return $p;
  $priv = (string)($GLOBALS['CFG']['PRIV_DIR'] ?? '');
  return $priv !== '' ? rtrim($priv, '/') . '/bling_token.json' : '';
}

/* Access token válido, refrescando se preciso. flock no arquivo serializa dois webhooks
   simultâneos na hora do refresh: sem isso o segundo usaria o refresh_token que o primeiro
   acabou de rotacionar, falharia, e — pior — a cadeia toda ficaria órfã até re-autorizar. */
function _bling_access_token(): ?string {
  $path = bling_token_path();
  if ($path === '' || !is_file($path)) return null;
  $fh = @fopen($path, 'c+');
  if (!$fh) return null;
  try {
    if (!flock($fh, LOCK_EX)) return null;
    $tok = json_decode((string)stream_get_contents($fh), true);
    if (!is_array($tok) || empty($tok['access_token'])) return null;
    $obtido = (int)($tok['obtido_em'] ?? 0);
    $dura = (int)($tok['expires_in'] ?? 0);
    if ($obtido > 0 && $dura > 0 && time() < $obtido + $dura - BLING_TOKEN_MARGEM_S) {
      return (string)$tok['access_token'];
    }
    $novo = _bling_refresh((string)($tok['refresh_token'] ?? ''));
    if ($novo === null) return null;
    $novo['obtido_em'] = time();
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode($novo, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    fflush($fh);
    return (string)$novo['access_token'];
  } finally {
    flock($fh, LOCK_UN);
    fclose($fh);
  }
}

/* POST /oauth/token, grant_type=refresh_token, Basic base64(client_id:client_secret) —
   espelho de bling_api._refresh() (confirmado na doc oficial 17/08/2026). */
function _bling_refresh(string $refresh): ?array {
  $id = (string)($GLOBALS['CFG']['BLING_CLIENT_ID'] ?? '');
  $secret = (string)($GLOBALS['CFG']['BLING_CLIENT_SECRET'] ?? '');
  if ($refresh === '' || $id === '' || $secret === '') return null;
  $ch = curl_init(bling_api_base() . '/oauth/token');
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true,
    CURLOPT_CONNECTTIMEOUT => 2, CURLOPT_TIMEOUT => 4,
    CURLOPT_HTTPHEADER => ['Authorization: Basic ' . base64_encode("$id:$secret"),
                           'Content-Type: application/x-www-form-urlencoded', 'Accept: application/json'],
    CURLOPT_POSTFIELDS => http_build_query(['grant_type' => 'refresh_token', 'refresh_token' => $refresh]),
  ]);
  $raw = curl_exec($ch); $st = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);   // sem curl_close: no-op desde o PHP 8.0, deprecado no 8.5
  $j = json_decode((string)$raw, true);
  if ($st !== 200 || !is_array($j) || empty($j['access_token']) || empty($j['refresh_token'])) {
    if (function_exists('audit')) audit('bling_refresh_falhou', null, "HTTP $st " . substr((string)$raw, 0, 120));
    return null;
  }
  return $j;
}

/* Status HTTP da última chamada real (0 = nem chegou a chamar: sem token, rede). A autocura
   distingue "404, o pedido sumiu do Bling" (tira da fila) de "não respondeu" (tenta depois). */
function bling_ultimo_status(): int { return (int)($GLOBALS['__bling_ultimo_status'] ?? 0); }

/* GET tolerante: devolve o `data` da resposta ou null. $GLOBALS['BLING_GET_STUB'] troca a
   rede por uma função nos testes — sem ela não há como provar o caminho "detalhe falhou". */
/* Teto do Bling: 3 req/s (developer.bling.com.br/limites) POR APLICATIVO — não por processo.
   Plano 254: o espaçamento passa a valer entre PROCESSOS, por arquivo com flock. O sync do
   Financeiro, o webhook de pedido, o `?detalhe=` da tela e a busca de contatos rodam em
   processos PHP diferentes; cada um respeitava 0,34 s sozinho e, juntos, passavam de 3 req/s —
   era o "Bling não respondeu (HTTP 429)" da tela em 31/08/2026. O lock fica preso DURANTE a
   espera: é isso que enfileira os processos. Intervalo em $CFG['BLING_THROTTLE_S'] (default
   0,4 s = 2,5 req/s, margem sobre o teto; o teste do espelho usa 0,01 — é o botão de
   calibração). Sem PRIV_DIR ou sem conseguir travar o arquivo, cai no `static` por processo
   de antes — nunca lança. O stub dos testes não passa por aqui. */
function _bling_throttle(): void {
  static $ultimo = 0.0;
  $min = (float)($GLOBALS['CFG']['BLING_THROTTLE_S'] ?? 0.4);
  if ($min <= 0) return;
  $priv = (string)($GLOBALS['CFG']['PRIV_DIR'] ?? '');
  $fh = $priv !== '' ? @fopen(rtrim($priv, '/') . '/bling_throttle.lock', 'c+') : false;
  if ($fh && flock($fh, LOCK_EX)) {
    $ultimo = max($ultimo, (float)trim((string)stream_get_contents($fh)));
    $d = microtime(true) - $ultimo;
    if ($d < $min) usleep((int)(($min - $d) * 1000000));
    $ultimo = microtime(true);
    ftruncate($fh, 0); rewind($fh); fwrite($fh, sprintf('%.6F', $ultimo)); fflush($fh);
    flock($fh, LOCK_UN); fclose($fh);
    return;
  }
  if ($fh) fclose($fh);
  $d = microtime(true) - $ultimo;
  if ($d < $min) usleep((int)(($min - $d) * 1000000));
  $ultimo = microtime(true);
}

function bling_get(string $path, array $params = [], int $timeout = 3): ?array {
  $GLOBALS['__bling_ultimo_status'] = 0;
  if (isset($GLOBALS['BLING_GET_STUB'])) {
    $r = ($GLOBALS['BLING_GET_STUB'])($path, $params);
    return is_array($r) ? $r : null;
  }
  $tok = _bling_access_token();
  if ($tok === null) return null;
  $url = bling_api_base() . '/' . ltrim($path, '/') . ($params ? '?' . http_build_query($params) : '');
  $raw = false; $st = 0;
  for ($tentativa = 1; $tentativa <= 2; $tentativa++) {
    _bling_throttle();
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 2, CURLOPT_TIMEOUT => $timeout,
      CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $tok, 'Accept: application/json']]);
    $raw = curl_exec($ch); $st = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);   // sem curl_close: no-op desde o PHP 8.0, deprecado no 8.5
    $GLOBALS['__bling_ultimo_status'] = $st;
    /* Plano 254 — 429 = passou do teto por um instante (outro processo chamou junto). Espera
       1,2 s e repete UMA vez. Só o GET: bling_post() não repete, porque a escrita pode ter
       entrado e repetir duplicaria. */
    if ($st === 429 && $tentativa === 1) { usleep(1200000); continue; }
    break;
  }
  $j = json_decode((string)$raw, true);
  if ($st !== 200 || !is_array($j) || !isset($j['data'])) {
    if (function_exists('audit')) audit('bling_get_falhou', null, "$path HTTP $st");
    return null;
  }
  return is_array($j['data']) ? $j['data'] : null;
}

/* Plano 250 — primeira ESCRITA no Bling. Nunca lança; o chamador decide o HTTP. */
function bling_post(string $path, array $body, int $timeout = 10): array {
  if (isset($GLOBALS['BLING_POST_STUB'])) {
    $r = ($GLOBALS['BLING_POST_STUB'])($path, $body);
    return is_array($r) ? $r : ['status' => 0, 'data' => null, 'erro' => 'Falha ao acessar o Bling.'];
  }
  $tok = _bling_access_token();
  if ($tok === null) return ['status' => 0, 'data' => null, 'erro' => 'Token do Bling indisponível.'];
  _bling_throttle();
  $ch = curl_init(bling_api_base() . '/' . ltrim($path, '/'));
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true,
    CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => $timeout,
    CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $tok, 'Accept: application/json',
                           'Content-Type: application/json'],
    CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]);
  $raw = curl_exec($ch); $st = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $j = json_decode((string)$raw, true);
  if (($st === 200 || $st === 201) && is_array($j['data'] ?? null)) {
    return ['status' => $st, 'data' => $j['data'], 'erro' => null];
  }
  if ($st === 401 || $st === 403) {
    $erro = 'O app do Bling não tem permissão de escrita.';
  } else {
    $msgs = [];
    if (!empty($j['error']['description'])) $msgs[] = (string)$j['error']['description'];
    foreach ((array)($j['error']['fields'] ?? []) as $f) {
      if (is_array($f)) $msgs[] = (string)($f['message'] ?? $f['description'] ?? '');
      elseif (is_string($f)) $msgs[] = $f;
    }
    $msgs = array_values(array_filter($msgs));
    $erro = $msgs ? implode(' · ', $msgs) : ($st ? "Bling respondeu HTTP $st." : 'Falha de rede ao acessar o Bling.');
  }
  if (function_exists('audit')) audit('bling_post_falhou', null, "$path HTTP $st " . substr($erro, 0, 160));
  return ['status' => $st, 'data' => null, 'erro' => $erro];
}

/* Plano 272 — chamada GENÉRICA de escrita (POST/PUT/PATCH), tolerante a corpo VAZIO: as ações
   de pedido do Bling respondem 204 sem `data` (mudar situação, estornar/lançar estoque) ou 201
   com `data` (gerar NF-e/NFC-e), e PUT /contatos/{id} responde 204. bling_post() EXIGE `data`
   e trataria o 204 como falha — e o Cadastro depende dessa semântica, então ela fica intacta.
   Devolve ['status','data'=>array|null,'erro'=>string|null]; sucesso = erro null. Nunca lança;
   NÃO repete em 429 (a escrita pode ter entrado). $GLOBALS['BLING_REQUEST_STUB'] nos testes. */
function bling_request(string $method, string $path, ?array $body = null, int $timeout = 10): array {
  if (isset($GLOBALS['BLING_REQUEST_STUB'])) {
    $r = ($GLOBALS['BLING_REQUEST_STUB'])($method, $path, $body);
    return is_array($r) ? $r : ['status' => 0, 'data' => null, 'erro' => 'Falha ao acessar o Bling.'];
  }
  $tok = _bling_access_token();
  if ($tok === null) return ['status' => 0, 'data' => null, 'erro' => 'Token do Bling indisponível.'];
  _bling_throttle();
  $ch = curl_init(bling_api_base() . '/' . ltrim($path, '/'));
  $hdr = ['Authorization: Bearer ' . $tok, 'Accept: application/json'];
  $opt = [CURLOPT_RETURNTRANSFER => true, CURLOPT_CUSTOMREQUEST => strtoupper($method),
          CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => $timeout];
  if ($body !== null) { $hdr[] = 'Content-Type: application/json'; $opt[CURLOPT_POSTFIELDS] = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); }
  $opt[CURLOPT_HTTPHEADER] = $hdr;
  curl_setopt_array($ch, $opt);
  $raw = curl_exec($ch); $st = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $GLOBALS['__bling_ultimo_status'] = $st;
  $j = json_decode((string)$raw, true);
  if ($st >= 200 && $st < 300) return ['status' => $st, 'data' => is_array($j['data'] ?? null) ? $j['data'] : null, 'erro' => null];
  $erro = _bling_erro_texto($st, is_array($j) ? $j : []);
  if (function_exists('audit')) audit('bling_request_falhou', null, "$method $path HTTP $st " . substr($erro, 0, 160));
  return ['status' => $st, 'data' => null, 'erro' => $erro];
}

/* Texto humano do erro do Bling — o MESMO idioma que bling_post() já usava (extraído). */
function _bling_erro_texto(int $st, array $j): string {
  if ($st === 401 || $st === 403) return 'O app do Bling não tem permissão de escrita.';
  $msgs = [];
  if (!empty($j['error']['description'])) $msgs[] = (string)$j['error']['description'];
  foreach ((array)($j['error']['fields'] ?? []) as $f) {
    if (is_array($f)) $msgs[] = (string)($f['message'] ?? $f['description'] ?? '');
    elseif (is_string($f)) $msgs[] = $f;
  }
  $msgs = array_values(array_filter($msgs));
  return $msgs ? implode(' · ', $msgs) : ($st ? "Bling respondeu HTTP $st." : 'Falha de rede ao acessar o Bling.');
}

/* Plano 272 — ações de pedido de venda (endpoints conferidos na spec OpenAPI, 08/09/2026):
   POST /pedidos/vendas/{id}/gerar-nfe | gerar-nfce | estornar-estoque | lancar-estoque
   PATCH /pedidos/vendas/{id}/situacoes/{idSituacao} */
const BLING_PEDIDO_ACOES = ['gerar-nfe', 'gerar-nfce', 'estornar-estoque', 'lancar-estoque'];
function bling_pedido_acao(int $blingId, string $acao): array {
  if ($blingId <= 0 || !in_array($acao, BLING_PEDIDO_ACOES, true)) return ['status' => 0, 'data' => null, 'erro' => 'Ação inválida.'];
  return bling_request('POST', "pedidos/vendas/$blingId/$acao", null, 15);
}
function bling_pedido_situacao(int $blingId, int $situacaoId): array {
  if ($blingId <= 0 || $situacaoId <= 0) return ['status' => 0, 'data' => null, 'erro' => 'Situação inválida.'];
  return bling_request('PATCH', "pedidos/vendas/$blingId/situacoes/$situacaoId");
}
/* PUT /contatos/{id} exige o cadastro INTEIRO (nome, situacao, tipo são obrigatórios na spec):
   lê o contato, sobrepõe só os campos pedidos e devolve. Chaves aceitas em $mudancas:
   nome, email, celular, telefone, numeroDocumento. */
function bling_contato_atualizar(int $contatoId, array $mudancas): array {
  if ($contatoId <= 0) return ['status' => 0, 'data' => null, 'erro' => 'Contato inválido.'];
  $atual = bling_contato($contatoId);
  if ($atual === null) return ['status' => bling_ultimo_status(), 'data' => null, 'erro' => 'Não consegui ler o cadastro no Bling (HTTP ' . bling_ultimo_status() . ').'];
  $permitidas = ['nome', 'email', 'celular', 'telefone', 'numeroDocumento'];
  $body = array_intersect_key($atual, array_flip(['id', 'nome', 'codigo', 'situacao', 'numeroDocumento', 'telefone', 'celular',
    'fantasia', 'tipo', 'indicadorIe', 'ie', 'rg', 'inscricaoMunicipal', 'orgaoEmissor', 'email', 'emailNotaFiscal',
    'orgaoPublico', 'endereco', 'vendedor', 'dadosAdicionais', 'financeiro', 'pais', 'tiposContato', 'pessoasContato']));
  foreach ($permitidas as $k) if (array_key_exists($k, $mudancas)) $body[$k] = (string)$mudancas[$k];
  $body['id'] = $contatoId;
  $body['situacao'] = $body['situacao'] ?? 'A';
  $body['tipo'] = $body['tipo'] ?? 'F';
  $r = bling_request('PUT', "contatos/$contatoId", $body);
  if ($r['erro'] === null) $r['data'] = $body;   // o 204 não devolve nada; o chamador quer o cadastro resultante
  return $r;
}

/* Plano 275 — editar um pedido de venda. PUT /pedidos/vendas/{id} exige o pedido INTEIRO
   (mesmo padrão de bling_contato_atualizar): lê o detalhe, sobrepõe SÓ os campos enviados
   em $mud e devolve. Itens SUBSTITUEM a lista; parcelas, contato, loja, situacao, transporte
   e notaFiscal ficam como estavam. Campos somente-leitura (id, numero, total, totalProdutos)
   saem do corpo. Com nota emitida (notaFiscal.id), só rastreio e observações podem mudar;
   alterações nos demais campos são recusadas aqui antes do PUT.
   Chaves aceitas em $mud: data, dataSaida, dataPrevista, vendedor_id, desconto (R$),
   outras_despesas, observacoes, observacoes_internas, itens[{codigo,descricao,quantidade,
   valor,desconto_pct,produto_id?}]. */
function bling_pedido_atualizar(int $id, array $mud): array {
  if ($id <= 0) return ['status' => 0, 'data' => null, 'erro' => 'Pedido inválido.'];
  $atual = bling_pedido_detalhe($id);
  if ($atual === null) return ['status' => bling_ultimo_status(), 'data' => null, 'erro' => 'Não consegui ler o pedido no Bling (HTTP ' . bling_ultimo_status() . ').'];
  $situacao = _bling_situacao_nome($atual['situacao'] ?? null) ?? '';
  if (_bling_situacao_cancelada($atual['situacao'] ?? null)) return ['status' => 400, 'data' => null, 'erro' => 'Pedido cancelado não pode ser editado.', 'recusado' => true];
  if (!empty($atual['notaFiscal']['id']) && array_diff(array_keys($mud), ['rastreamento', 'observacoes', 'observacoes_internas']))
    return ['status' => 400, 'data' => null, 'erro' => 'Pedido com nota fiscal emitida: só rastreio e observações podem mudar aqui.', 'recusado' => true];
  /* Plano 292 (T6, decisão do Loponte 24/09): "Atendido" nasce em toda venda de balcão
     (Rodada 8) e travar os itens ali fechava o Cadastro pra correção de erro de digitação
     no mesmo dia — sem nenhuma nota emitida ainda. A trava fica só para quem de fato não
     pode mais mudar: nota emitida (bloco acima) e Entregue (o pedido já saiu de mão). */
  if (isset($mud['itens']) && preg_match('/entregu/i', $situacao))
    return ['status' => 400, 'data' => null, 'erro' => 'Pedido entregue: os itens não podem mais mudar.', 'recusado' => true];
  if (array_key_exists('rastreamento', $mud)) {
    $vol = $atual['transporte']['volumes'][0] ?? null;
    if (!is_array($vol) || trim((string)($vol['servico'] ?? '')) === '')
      return ['status' => 400, 'data' => null, 'erro' => 'Este pedido não tem volume de transporte com serviço no Bling.', 'recusado' => true];
  }
  $body = $atual;
  foreach (['id', 'numero', 'total', 'totalProdutos'] as $k) unset($body[$k]);
  foreach (['data' => 'data', 'dataSaida' => 'dataSaida', 'dataPrevista' => 'dataPrevista', 'observacoes' => 'observacoes',
            'observacoes_internas' => 'observacoesInternas'] as $de => $para) {
    if (array_key_exists($de, $mud)) $body[$para] = (string)$mud[$de];
  }
  if (array_key_exists('outras_despesas', $mud)) $body['outrasDespesas'] = round((float)$mud['outras_despesas'], 2);
  if (array_key_exists('desconto', $mud)) $body['desconto'] = ['valor' => round((float)$mud['desconto'], 2), 'unidade' => 'REAL'];
  if (array_key_exists('vendedor_id', $mud)) $body['vendedor'] = ['id' => (int)$mud['vendedor_id']];
  if (array_key_exists('rastreamento', $mud)) $body['transporte']['volumes'][0]['codigoRastreamento'] = $mud['rastreamento'];
  if (is_array($mud['itens'] ?? null)) {
    $itens = [];
    foreach ($mud['itens'] as $it) {
      $pi = ['codigo' => (string)($it['codigo'] ?? ''), 'descricao' => (string)($it['descricao'] ?? ''), 'unidade' => 'UN',
             'quantidade' => (float)($it['quantidade'] ?? 0), 'valor' => round((float)($it['valor'] ?? 0), 2),
             'desconto' => (float)($it['desconto_pct'] ?? 0)];
      if (!empty($it['produto_id'])) $pi['produto'] = ['id' => (int)$it['produto_id']];
      $itens[] = $pi;
    }
    $body['itens'] = $itens;
  }
  $r = bling_request('PUT', "pedidos/vendas/$id", $body, 15);
  if ($r['erro'] === null) $r['data'] = $body;   // o 204 não devolve nada; o chamador quer o pedido resultante
  return $r;
}

/* Planos 250 e 251 — cache genérico das referências do Bling. Falha transitória
   devolve o último valor conhecido e nunca substitui conteúdo útil por vazio. */
function bling_cache_lembrar(string $chave, int $ttl, callable $carregar): array {
  $pdo = db();
  $st = $pdo->prepare('SELECT json,atualizado_em FROM bling_cache WHERE chave=?');
  $st->execute([$chave]); $row = $st->fetch(); $st->closeCursor();   // cursor aberto = read-txn presa → BUSY_SNAPSHOT no próximo write (Plano 256)
  $anterior = $row ? json_decode((string)$row['json'], true) : [];
  if ($ttl > 0 && $row && (int)$row['atualizado_em'] >= time() - $ttl && is_array($anterior)) return $anterior;
  $valor = $carregar();
  if (!is_array($valor) || !$valor) return is_array($anterior) ? $anterior : [];
  $pdo->prepare('INSERT INTO bling_cache(chave,json,atualizado_em) VALUES(?,?,?)
    ON CONFLICT(chave) DO UPDATE SET json=excluded.json,atualizado_em=excluded.atualizado_em')
    ->execute([$chave, json_encode($valor, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), time()]);
  return $valor;
}

/* Plano 250 — http_build_query gera `codigos[0]=…&codigos[1]=…`; conferido contra o Bling REAL em
   28/08/2026 (GET /produtos?codigos%5B0%5D=F8NR86J5P-gg → 200 com o produto). */
function bling_produtos_por_codigos(array $codigos): array {
  $codigos = array_values(array_unique(array_filter(array_map('strval', $codigos))));
  if (!$codigos) return [];
  $rows = bling_get('/produtos', ['codigos' => $codigos], 10) ?? [];
  $out = [];
  foreach ($rows as $r) {
    $codigo = strtoupper(trim((string)($r['codigo'] ?? '')));
    if ($codigo !== '') $out[$codigo] = ['id' => (int)($r['id'] ?? 0), 'preco' => $r['preco'] ?? null];
  }
  return $out;
}

/* Plano 295 (T1) — saldo de estoque FÍSICO e VIRTUAL por produto (1 depósito).

   CORREÇÃO do Planejador (24/09, testado contra o Bling REAL com token de produção,
   só leitura): a 1ª versão usava a chave LITERAL `idsProdutos[]` (copiando o nome do
   parâmetro como a spec descreve, bling-openapi.json) — mas `idsProdutos[]` já É um
   array em PHP, e http_build_query() SOMA o índice em cima do `[]` que já está na
   chave: sai `idsProdutos%5B%5D%5B0%5D=` (colchete em DOBRO) e o Bling responde 400
   pra TODO SKU real. Provado ao vivo: `['idsProdutos[]' => [id]]` → null/400;
   `['idsProdutos' => [id]]` (SEM colchete na chave — mesmo idioma de
   bling_produtos_por_codigos, `['codigos' => $codigos]`, acima) → 200 com
   saldoFisicoTotal/saldoVirtualTotal de verdade. `numerosLojas[]`
   (bling_pedido_por_numero_loja) é o oposto — cada endpoint do Bling tem a própria
   convenção de querystring pra array, comprovada empiricamente, nunca por dedução da
   spec. NÃO copie a chave de um endpoint pro outro sem testar.

   Lotes de até 50 ids — Bling não documenta um teto explícito, mas é o mesmo tamanho
   usado no restante do painel para querystring grande. Devolve id =>
   ['fisico'=>float,'virtual'=>float]; produto sem saldo devolvido simplesmente não
   entra no mapa — quem chama decide o "—". */
function bling_estoques_saldos(array $idsProdutos): array {
  $ids = array_values(array_unique(array_filter(array_map('intval', $idsProdutos), fn($v) => $v > 0)));
  if (!$ids) return [];
  $out = [];
  foreach (array_chunk($ids, 50) as $lote) {
    $rows = bling_get('/estoques/saldos', ['idsProdutos' => $lote], 10) ?? [];
    foreach ($rows as $r) {
      $pid = (int) ($r['produto']['id'] ?? 0);
      if ($pid <= 0) continue;
      $out[$pid] = ['fisico' => (float) ($r['saldoFisicoTotal'] ?? 0), 'virtual' => (float) ($r['saldoVirtualTotal'] ?? 0)];
    }
  }
  return $out;
}

/* Plano 295 (T1) — resolve {fisico,virtual} por SKU: espelho local primeiro (sem GET),
   só paga /produtos para o que faltar (bling_produtos_por_codigos), 1 chamada agregada
   a /estoques/saldos com cache de 60 s. Função PURA (recebe o PDO) — api/
   produtos_estoque_bling.php só faz auth/parse e chama isto; o teste chama direto, sem
   servidor HTTP. */
function produtos_estoque_bling_resolver(PDO $pdo, array $codigos): array {
  $ph = implode(',', array_fill(0, count($codigos), '?'));
  $st = $pdo->prepare("SELECT codigo, id FROM bling_produtos WHERE codigo IN ($ph) COLLATE NOCASE");
  $st->execute($codigos);
  $idPorCodigo = [];   // CÓDIGO em MAIÚSCULO => id do Bling
  foreach ($st->fetchAll() as $r) $idPorCodigo[strtoupper((string) $r['codigo'])] = (int) $r['id'];

  $faltando = array_values(array_filter($codigos, fn($c) => !isset($idPorCodigo[strtoupper($c)])));
  if ($faltando) {
    foreach (bling_produtos_por_codigos($faltando) as $codigo => $info) {
      if ((int) ($info['id'] ?? 0) > 0) $idPorCodigo[$codigo] = (int) $info['id'];
    }
  }

  $idsUnicos = array_values(array_unique(array_filter(array_values($idPorCodigo))));
  $saldos = [];
  if ($idsUnicos) {
    sort($idsUnicos);   // a chave do cache não pode depender da ordem em que os códigos chegaram
    $chave = 'estoques_saldos:' . implode(',', $idsUnicos);
    $saldos = bling_cache_lembrar($chave, 60, fn() => bling_estoques_saldos($idsUnicos));
  }

  $out = [];
  foreach ($codigos as $codigoOriginal) {
    $id = $idPorCodigo[strtoupper($codigoOriginal)] ?? 0;
    $s = $id > 0 ? ($saldos[$id] ?? null) : null;
    $out[$codigoOriginal] = $s ? ['fisico' => $s['fisico'], 'virtual' => $s['virtual']] : null;
  }
  return ['ok' => true, 'estoques' => $out];
}

/* Plano 300 — preço do SITE (LI) + de BALCÃO (Bling), por SKU de variação, pra coluna
   PREÇO do RESUMO/LISTA (muitos produtos de uma vez — a ficha ABERTA usa a versão AO
   VIVO logo abaixo, produtos_preco_balcao_ao_vivo() + loja_proxy?path=produto_preco).

   CORREÇÃO do Planejador (24/09, contra a memória de produção): a premissa original
   era "o site fica em tempo real no clientes.sqlite" — falsa. O Webhook Produtos da LI
   NUNCA entregou nada em produção (audit: 0 hooks de produto contra milhares de
   pedido); quem mantém a tabela é o SEED DIÁRIO (collector/semeia_produtos.py, rodado
   pelo coleta-diaria.yml) — o catálogo local fica até 1 DIA velho. O espelho
   bling_produtos também só atualiza entre syncs. Logo depois de editar um preço pelo
   painel (produto_acoes.php, Plano 298), os dois espelhos ficariam com o valor NOVO só
   depois de produto_precos_mirror_atualizar() (chamada de dentro de
   produto_preco_editar() — ver inc/produto_acoes.php) escrever nos dois na hora; SEM
   essa escrita, o resumo mostraria o valor VELHO até o próximo sync/seed.

   Por isso: SEM `diverge` aqui — comparar dois preços que podem ter até 1 dia de
   defasagem entre si dava alarme FALSO toda vez que alguém editava o preço (o site já
   mudou, o espelho do Bling ainda não sincronizou, ou vice-versa). Em troca, cada lado
   devolve `*_atualizado_em` (ISO, UTC) — o FrontEnd mostra o frescor ("preço do
   catálogo de <data>") em vez de fingir uma certeza que os dados não têm.

   BALCÃO continua espelho-primeiro (bling_produtos.preco), só paga 1 GET agregado
   (bling_produtos_por_codigos) pro que faltar no espelho — nunca 1 chamada por item;
   quem falta por esse caminho ganha `atualizado_em` = agora (acabou de ser lido).
   `$cdb` é `clientes_db()`, pode ser null (banco ainda não publicado) — sem ele, `site`
   fica null pra todo mundo, sem lançar. */
function produtos_preco_resolver(PDO $pdo, ?PDO $cdb, array $codigos): array {
  $sitePorSku = [];
  if ($cdb) {
    try {
      $tem = $cdb->query("SELECT name FROM sqlite_master WHERE type='table' AND name='produtos'")->fetch();
      if ($tem) {
        $ph = implode(',', array_fill(0, count($codigos), '?'));
        $st = $cdb->prepare("SELECT sku, preco_cheio, preco_promocional,
          strftime('%Y-%m-%dT%H:%M:%SZ', updated_at) AS atualizado_em
          FROM produtos WHERE sku IN ($ph) COLLATE NOCASE");
        $st->execute($codigos);
        foreach ($st->fetchAll() as $r) {
          $sitePorSku[strtoupper((string) $r['sku'])] = [
            'cheio' => $r['preco_cheio'] === null ? null : (float) $r['preco_cheio'],
            'promocional' => $r['preco_promocional'] === null ? null : (float) $r['preco_promocional'],
            'atualizado_em' => $r['atualizado_em'],
          ];
        }
      }
    } catch (Throwable $e) { /* clientes.sqlite indisponível — site fica null, não derruba o resumo */ }
  }

  $ph = implode(',', array_fill(0, count($codigos), '?'));
  $st = $pdo->prepare("SELECT codigo, preco, atualizado_em FROM bling_produtos WHERE codigo IN ($ph) COLLATE NOCASE");
  $st->execute($codigos);
  $balcaoPorSku = [];
  foreach ($st->fetchAll() as $r) {
    if ($r['preco'] !== null) {
      $balcaoPorSku[strtoupper((string) $r['codigo'])] = ['preco' => (float) $r['preco'], 'atualizado_em' => $r['atualizado_em']];
    }
  }
  $faltando = array_values(array_filter($codigos, fn($c) => !isset($balcaoPorSku[strtoupper($c)])));
  if ($faltando) {
    $agora = gmdate('Y-m-d\TH:i:s\Z');
    foreach (bling_produtos_por_codigos($faltando) as $codigo => $info) {
      if (isset($info['preco']) && $info['preco'] !== null) {
        $balcaoPorSku[$codigo] = ['preco' => (float) $info['preco'], 'atualizado_em' => $agora];
      }
    }
  }

  $out = [];
  foreach ($codigos as $codigoOriginal) {
    $chave = strtoupper($codigoOriginal);
    $site = $sitePorSku[$chave] ?? null;
    $balcao = $balcaoPorSku[$chave] ?? null;
    $out[$codigoOriginal] = [
      'site_cheio' => $site['cheio'] ?? null,
      'site_promocional' => $site['promocional'] ?? null,
      'site_atualizado_em' => $site['atualizado_em'] ?? null,
      'balcao' => $balcao['preco'] ?? null,
      'balcao_atualizado_em' => $balcao['atualizado_em'] ?? null,
    ];
  }
  return ['ok' => true, 'precos' => $out];
}

/* Plano 300 (item Planejador) — BALCÃO AO VIVO: a ficha ABERTA (poucas variações por
   vez) pede o preço direto do Bling, 1 GET AGREGADO por códigos, SEM passar pelo
   espelho — o espelho só sincroniza periodicamente e mostraria o valor VELHO logo
   depois de uma edição (mesmo problema de produtos_preco_resolver(), acima, mas aqui
   o "diverge" da ficha só é confiável com dado fresco dos dois lados: o SITE ao vivo é
   lido pela FICHA via api/loja_proxy.php?path=produto_preco/{id} — TTL curto de 60s,
   Plano 300 — e comparado com este balcão no FRONT). Nunca cacheia (não é lote
   grande, é a ficha de UM produto aberta). */
function produtos_preco_balcao_ao_vivo(array $codigos): array {
  $porCodigo = bling_produtos_por_codigos($codigos);
  $out = [];
  foreach ($codigos as $codigoOriginal) {
    $info = $porCodigo[strtoupper($codigoOriginal)] ?? null;
    $out[$codigoOriginal] = ($info && isset($info['preco']) && $info['preco'] !== null) ? (float) $info['preco'] : null;
  }
  return ['ok' => true, 'precos' => $out];
}

/* Plano 248 — contas são somente leitura e têm latência maior que pedidos. O smoke
   test de 28/08/2026 mediu até 2,3 s só na lista de receber, então estas chamadas
   ganham timeout próprio sem afrouxar os webhooks, que continuam no padrão de 3 s. */
function bling_contas(string $tipo, array $params = []): ?array {
  if (!in_array($tipo, ['pagar', 'receber'], true)) return null;
  return bling_get("/contas/$tipo", $params, 10);
}

function bling_conta_detalhe(string $tipo, int $id): ?array {
  if (!in_array($tipo, ['pagar', 'receber'], true) || $id <= 0) return null;
  return bling_get("/contas/$tipo/$id", [], 10);
}

/* Plano 251 — baixa usa o POST já protegido e testado no Plano 250. */
function bling_conta_baixar(string $tipo, int $id, array $body): array {
  if (!in_array($tipo, ['pagar', 'receber'], true) || $id <= 0) {
    return ['status'=>0, 'data'=>null, 'erro'=>'Conta inválida.'];
  }
  return bling_post("/contas/$tipo/$id/baixar", $body);
}

function bling_contato(int $id): ?array {
  if ($id <= 0) return null;
  return bling_get("/contatos/$id", [], 5);
}

/* Detalhe completo (itens, contato com nome/CPF, situacao, vendedor{id}) — shape de
   GET /pedidos/vendas/{id}, o MESMO que o backfill grava. */
function bling_pedido_detalhe(int $blingId): ?array {
  if ($blingId <= 0) return null;
  $d = bling_get("pedidos/vendas/$blingId");
  return (is_array($d) && !empty($d['numero'])) ? $d : null;
}

/* Pelo NÚMERO (o que a tela mostra sem o 'B'): 2 chamadas — a lista filtrada por numero
   devolve o id, o detalhe vem pelo id. Para as linhas magras gravadas ANTES desta entrega,
   que não têm bling_id. */
function bling_pedido_por_numero(int $numero): ?array {
  if ($numero <= 0) return null;
  $lista = bling_get('pedidos/vendas', ['numero' => $numero]);
  $id = (int)($lista[0]['id'] ?? 0);
  return $id > 0 ? bling_pedido_detalhe($id) : null;
}

/* Plano 278 — a CÓPIA no Bling de um pedido do SITE. A Loja Integrada empurra todo pedido
   do site para o Bling (é lá que sai a nota e baixa o estoque) gravando o número da LI em
   `numeroLoja`; o filtro real da spec do Bling é `numerosLojas[]`. http_build_query() com a
   chave LITERAL 'numerosLojas[]' gera `numerosLojas%5B%5D=<n>` — SEM índice (medido em
   10/09/2026; a forma `['numerosLojas' => [$n]]` geraria `numerosLojas%5B0%5D=`, que não é o
   que a spec pede). Devolve o 1º item da lista (id, numero, situacao…) ou null. Cache de 60 s
   com envelope, porque bling_cache_lembrar() não grava array vazio. */
function bling_pedido_por_numero_loja(string $numeroLoja): ?array {
  $n = trim($numeroLoja);
  if (!preg_match('/^\d{1,12}$/', $n)) return null;
  $env = bling_cache_lembrar("ped_li_bling:$n", 60, function () use ($n) {
    $lista = bling_get('pedidos/vendas', ['numerosLojas[]' => $n]);
    $p = is_array($lista[0] ?? null) ? $lista[0] : null;
    return ($p !== null && (int)($p['id'] ?? 0) > 0) ? ['pedido' => $p] : [];
  });
  return is_array($env['pedido'] ?? null) ? $env['pedido'] : null;
}

/* Plano 272 — nome da forma de pagamento pelo cache de /formas-pagamentos.
   O canal da venda OFF (loja física × link de pagamento) NÃO tem campo próprio no Bling:
   quem separa os dois é a forma escolhida no balcão ("Dinheiro Loja Física", "Azulzinha…",
   "C6 PIX"…) contra as dez "C6 Link de Pagamento …". Confirmado contra as 44 formas reais
   da conta em 08/09/2026. Devolve null quando o id não está no cache — o chamador grava
   NULL e o pedido fica sem canal, que é honesto; inventar "loja física" seria pior. */
function bling_forma_nome(int $id): ?string {
  if ($id <= 0) return null;
  static $mapa = null;
  if ($mapa === null) {
    /* cadastro_ref() mora em inc/cadastro.php, que o webhook e o bling_import NÃO carregam —
       era um Fatal "undefined function" em TODO pedido do Bling chegando por webhook
       (deploy/test-webhook-bling.php vermelho em 09/09/2026, pego pelo CI do PR #128). */
    if (!function_exists('cadastro_ref')) require_once __DIR__ . '/cadastro.php';
    $mapa = [];
    foreach (cadastro_ref()['formas'] ?? [] as $f) $mapa[(int)$f['id']] = (string)$f['descricao'];
  }
  return $mapa[$id] ?? null;
}

/* Plano 272 — canal de uma venda OFF a partir do nome da forma de pagamento.
   'link' | 'fisica' | null (sem forma conhecida). */
function bling_canal_da_forma(?string $forma): ?string {
  $f = trim((string)$forma);
  if ($f === '') return null;
  return preg_match('/link\s+de\s+pagamento/i', $f) ? 'link' : 'fisica';
}

/* Nome do vendedor pelo mapa $CFG['BLING_VENDEDORES'] (id => nome): o detalhe do pedido
   só traz vendedor{id}, e o webhook pode trazer idVendedor solto. Normaliza os dois para o
   shape que clientes_db_upsert_bling_lote() espera. */
function bling_resolver_vendedor(array $p): array {
  if (!isset($p['vendedor']) && isset($p['idVendedor'])) $p['vendedor'] = ['id' => $p['idVendedor']];
  $vid = (string)($p['vendedor']['id'] ?? '');
  $mapa = (array)($GLOBALS['CFG']['BLING_VENDEDORES'] ?? []);
  if (!isset($p['vendedorNome']) && $vid !== '' && isset($mapa[$vid])) $p['vendedorNome'] = $mapa[$vid];
  return $p;
}
