<?php
/* inc/produto_acoes.php — Plano 296: edição de produto. Preço/nome/ativo/foto pela API
   da Loja Integrada (PUT/POST/DELETE de verdade); estoque pelo Bling (POST /estoques,
   lançamento — é o Bling quem manda o virtual pra LI, não o contrário; ver Plano 294/
   295). Toda função aqui é PURA o bastante pra o teste chamar sem servidor HTTP: quem
   faz rede é loja_get/loja_write_req (inc/loja_client.php) e bling_request (inc/
   bling_client.php), as DUAS já com mecanismo de stub pros testes.

   Portão: edicao_produto_liberada() (inc/roles.php) — chamado no api/produto_acoes.php,
   NUNCA aqui (esta camada assume que quem chegou já passou no portão + CSRF).

   dry_run: cada ação monta [método, url, body] e, se dry_run, devolve isso sem tocar em
   rede de escrita — GETs de leitura (pra resolver o "atual" da LI/Bling) continuam
   acontecendo, porque são só leitura e o preview PRECISA do dado real pra mostrar
   antes→depois. */
declare(strict_types=1);

require_once __DIR__ . '/loja_client.php';
require_once __DIR__ . '/bling_client.php';
require_once __DIR__ . '/clientes_db.php';
require_once __DIR__ . '/produto_estoque_unico.php';   // Plano 304-B: número único de estoque

const PRODUTO_LI_DEPOSITO_BLING = 655950089;

/* Campos que a LI aceita no PUT /v1/produto/{id} (spec: "é necessário enviar TODOS os
   campos do produto" — comportamento REPLACE, não PATCH). Preço/estoque NÃO entram
   aqui — a própria doc da LI avisa que só saem por /produto_preco e /produto_estoque
   (aqui, na prática, o estoque vem do Bling — nunca escrevemos produto_estoque). Campos
   só-leitura do GET (id, resource_uri, seo, url, datas de sistema quando calculadas,
   tags, variacoes, grades, preco_*, estoque_*) ficam de FORA de propósito — mandar de
   volta um campo que a LI não espera no PUT é o tipo de coisa que só se descobre
   testando contra o Bling real, e o T0 do Planejador é sobre preço, não isto; ficar
   estritamente na whitelist da spec é o caminho seguro. */
const PRODUTO_LI_PUT_CAMPOS = [
  'altura', 'apelido', 'ativo', 'bloqueado', 'categorias', 'data_criacao', 'data_modificacao',
  'destaque', 'imagem_principal', 'imagens', 'largura', 'marca', 'nome', 'pai', 'peso',
  'profundidade', 'ncm', 'gtin', 'mpn', 'removido', 'sku', 'tipo', 'url_video_youtube', 'usado',
];

/** GET /produto/{id} (bruto), filtrado + com as `$mudancas` sobrepostas — o corpo pronto
    pra ir no PUT. Só os campos da whitelist entram: o resto do GET (preco_*, estoque_*,
    id, resource_uri, seo, url, tags, variacoes, grades, imagens no formato completo de
    leitura) NUNCA é reenviado. */
function produto_li_montar_put(array $atual, array $mudancas): array {
  $body = [];
  foreach (PRODUTO_LI_PUT_CAMPOS as $campo) {
    $body[$campo] = array_key_exists($campo, $atual) ? $atual[$campo] : null;
  }
  foreach ($mudancas as $campo => $valor) {
    if (in_array($campo, PRODUTO_LI_PUT_CAMPOS, true)) $body[$campo] = $valor;
  }
  return $body;
}

/** id inteiro > 0, ou null se o valor não é um id válido (nunca lança). */
function produto_id_valido($v): ?int {
  $id = filter_var($v, FILTER_VALIDATE_INT);
  return ($id !== false && $id > 0) ? $id : null;
}

/** preco: `cheio` > 0, `promocional` vazio/null OU numérico > 0 e < cheio, `custo`
    vazio/null OU numérico >= 0. Devolve ['erro'=>?, 'campo'=>?, 'valores'=>[...]]. */
function produto_validar_preco(array $b): array {
  $cheio = filter_var($b['cheio'] ?? null, FILTER_VALIDATE_FLOAT);
  if ($cheio === false || $cheio <= 0) return ['erro' => 'Informe o preço cheio (maior que zero).', 'campo' => 'cheio'];
  $promocional = null;
  if (array_key_exists('promocional', $b) && $b['promocional'] !== '' && $b['promocional'] !== null) {
    $promocional = filter_var($b['promocional'], FILTER_VALIDATE_FLOAT);
    if ($promocional === false || $promocional <= 0) return ['erro' => 'O preço promocional deve ser maior que zero.', 'campo' => 'promocional'];
    if ($promocional >= $cheio) return ['erro' => 'O preço promocional tem de ser menor que o preço cheio.', 'campo' => 'promocional'];
  }
  $custo = null;
  if (array_key_exists('custo', $b) && $b['custo'] !== '' && $b['custo'] !== null) {
    $custo = filter_var($b['custo'], FILTER_VALIDATE_FLOAT);
    if ($custo === false || $custo < 0) return ['erro' => 'O custo não pode ser negativo.', 'campo' => 'custo'];
  }
  return ['erro' => null, 'campo' => null, 'valores' => ['cheio' => $cheio, 'promocional' => $promocional, 'custo' => $custo]];
}

/** nome do produto (pai): 2–120 caracteres, aparados. */
function produto_validar_nome($v): array {
  $nome = trim((string) $v);
  if (mb_strlen($nome) < 2 || mb_strlen($nome) > 120) return ['erro' => 'O nome precisa ter de 2 a 120 caracteres.', 'campo' => 'nome'];
  return ['erro' => null, 'campo' => null, 'valores' => ['nome' => $nome]];
}

/** ativo do produto (pai): qualquer valor "verdadeiro-ish" vira bool — nunca falha. */
function produto_validar_ativo($v): array {
  return ['erro' => null, 'campo' => null, 'valores' => ['ativo' => filter_var($v, FILTER_VALIDATE_BOOLEAN)]];
}

/** estoque (variação, pelo Bling): `balanco` inteiro >= 0 — desde o Plano 304-B é o
    estoque que a pessoa quer VER (o virtual), não o físico. `motivo` (Plano 297, pedido
    do Loponte) virou OPCIONAL — 0–120 caracteres; vazio vira "ajuste pelo painel" (o
    Bling exige `observacoes` como texto livre e não aceita vazio, então o painel
    sempre manda ALGO, só que o operador não é mais obrigado a digitar). */
function produto_validar_estoque(array $b): array {
  $balanco = filter_var($b['balanco'] ?? null, FILTER_VALIDATE_INT);
  if ($balanco === false || $balanco < 0) return ['erro' => 'Informe o novo estoque (número inteiro, 0 ou mais).', 'campo' => 'balanco'];
  $motivo = trim((string) ($b['motivo'] ?? ''));
  if (mb_strlen($motivo) > 120) return ['erro' => 'O motivo pode ter no máximo 120 caracteres.', 'campo' => 'motivo'];
  if ($motivo === '') $motivo = 'ajuste pelo painel';
  return ['erro' => null, 'campo' => null, 'valores' => ['balanco' => $balanco, 'motivo' => $motivo]];
}

/** URL de imagem: https, pública (sem localhost/IP privado — mesma cautela de SSRF que
    qualquer "busque esta URL" no backend), até 500 caracteres. */
function produto_validar_imagem_url($v): array {
  $url = trim((string) $v);
  if ($url === '' || mb_strlen($url) > 500 || !filter_var($url, FILTER_VALIDATE_URL)) {
    return ['erro' => 'Informe uma URL de imagem válida.', 'campo' => 'imagem_url'];
  }
  $host = parse_url($url, PHP_URL_HOST);
  $esquema = parse_url($url, PHP_URL_SCHEME);
  if ($esquema !== 'https' || !$host) return ['erro' => 'A URL da imagem precisa ser https.', 'campo' => 'imagem_url'];
  if (filter_var($host, FILTER_VALIDATE_IP)) return ['erro' => 'A URL da imagem não pode apontar direto pra um IP.', 'campo' => 'imagem_url'];
  if (preg_match('/(^|\.)(localhost|local)$/i', $host) || $host === '127.0.0.1' || str_starts_with($host, '192.168.') || str_starts_with($host, '10.')) {
    return ['erro' => 'A URL da imagem não pode apontar pra rede interna.', 'campo' => 'imagem_url'];
  }
  return ['erro' => null, 'campo' => null, 'valores' => ['imagem_url' => $url]];
}

/** id do Bling pra um SKU de variação: espelho local primeiro (rápido, sem GET), só
    paga bling_produtos_por_codigos() pro que não achar. Devolve 0 se não achar em
    lugar nenhum — quem chama decide o erro (nunca lança). */
function produto_bling_id_por_sku(PDO $pdo, string $sku): int {
  $st = $pdo->prepare('SELECT id FROM bling_produtos WHERE codigo = ? COLLATE NOCASE LIMIT 1');
  $st->execute([$sku]);
  $id = (int) ($st->fetchColumn() ?: 0);
  if ($id > 0) return $id;
  $achado = bling_produtos_por_codigos([$sku]);
  $chave = strtoupper($sku);
  return (int) ($achado[$chave]['id'] ?? 0);
}

/** Formato Bling ('S' simples, 'E' com estrutura/composição, ou '' se não achar) pra
    um SKU — do espelho local bling_produtos (sincronizado direto do Bling, ver
    bling_produtos_sync.php — a coluna já vem do campo `formato` da API). Plano 298
    (item d): a estampa com composição usa o estoque da camiseta LISA componente —
    ajustar o estoque aqui seria mentira (o virtual dela é o da lisa). */
function produto_bling_formato_por_sku(PDO $pdo, string $sku): string {
  $st = $pdo->prepare('SELECT formato FROM bling_produtos WHERE codigo = ? COLLATE NOCASE LIMIT 1');
  $st->execute([$sku]);
  return (string) ($st->fetchColumn() ?: '');
}

/** Cache 1h COMPARTILHADO (bling_cache, chave produto_componente:{id}) entre o
    componente (a camiseta LISA, Plano 298 d) e o tipoEstoque (Plano 303) de uma
    variação com COMPOSIÇÃO — MESMA chave, MESMO closure: consultar os dois (como
    api/produto_estoque_origem.php faz a cada modal aberto) paga UM GET só, nunca
    dois. Achado do Planejador na bancada (25/09): sem este compartilhamento, cada
    abertura de modal batia num GET AO VIVO no Bling só pra saber o tipoEstoque —
    tomou 429 várias vezes (e 429 aqui virava `tipo_estoque: null`, escondendo o
    aviso "passa a ter estoque próprio" às vezes). Nunca lança. */
function _produto_bling_estrutura_cache(PDO $pdo, int $idBling): array {
  return bling_cache_lembrar("produto_componente:$idBling", 3600, function () use ($idBling, $pdo) {
    $variacao = produto_bling_variacao_ler($idBling);
    if ($variacao === null || ($variacao['formato'] ?? null) !== 'E') return ['achou' => false];
    $tipoEstoque = (string) ($variacao['estrutura']['tipoEstoque'] ?? '');
    $primeiro = ($variacao['estrutura']['componentes'] ?? [])[0] ?? null;
    $idComponente = (int) ($primeiro['produto']['id'] ?? 0);
    if ($idComponente <= 0) return ['achou' => false, 'tipo_estoque' => $tipoEstoque];
    $st = $pdo->prepare('SELECT codigo, nome FROM bling_produtos WHERE id = ? LIMIT 1');
    $st->execute([$idComponente]);
    $row = $st->fetch();
    if (!$row) return ['achou' => false, 'tipo_estoque' => $tipoEstoque];
    return ['achou' => true, 'id' => $idComponente, 'codigo' => (string) $row['codigo'],
      'nome' => (string) $row['nome'], 'tipo_estoque' => $tipoEstoque];
  });
}

/** Dados do componente (a camiseta LISA) de uma variação com COMPOSIÇÃO (formato
    'E') — Plano 298 (d). Devolve null se não for composição ou não achar o
    componente (nunca lança). */
function produto_bling_componente_info(PDO $pdo, int $idBling): ?array {
  $cache = _produto_bling_estrutura_cache($pdo, $idBling);
  return !empty($cache['achou']) ? ['id' => $cache['id'], 'codigo' => $cache['codigo'], 'nome' => $cache['nome']] : null;
}

/** tipoEstoque ('V' puxa da lisa, 'F' já é próprio) de uma variação com COMPOSIÇÃO —
    Plano 303. MESMO cache de produto_bling_componente_info() (ver acima) — nunca é
    um GET a mais. */
function produto_bling_tipo_estoque_cache(PDO $pdo, int $idBling): ?string {
  $cache = _produto_bling_estrutura_cache($pdo, $idBling);
  return !empty($cache['tipo_estoque']) ? $cache['tipo_estoque'] : null;
}

/** Limpa o cache de componente/tipoEstoque de uma variação (Plano 303) — chamada
    depois de trocar a estrutura de verdade (troca pra 'F' ou desfazer pra 'V'),
    senão a próxima leitura (e o aviso "passa a ter estoque próprio" do front)
    ficaria presa no valor de ANTES da troca por até 1h. */
function produto_bling_estrutura_cache_invalidar(int $idBling): void {
  try { db()->prepare('DELETE FROM bling_cache WHERE chave = ?')->execute(["produto_componente:$idBling"]); }
  catch (Throwable $e) { /* cache é conveniência de leitura — nunca derruba a escrita real */ }
}

/** Formato + componente + tipoEstoque por SKU, pra ficha saber (Plano 303) se uma
    variação com COMPOSIÇÃO (formato 'E') ainda puxa o estoque da camiseta LISA
    ('V') ou já tem estoque PRÓPRIO ('F') — é essa distinção que decide se o front
    mostra a confirmação de "passa a ter estoque próprio" (só na 1ª troca). Até o
    Plano 298 (d) esta função alimentava um BLOQUEIO do campo de estoque; o Plano 303
    (decisão do Loponte, 25/09, opção 2) removeu o bloqueio — a estampa edita como
    qualquer produto, só que por baixo troca o tipo de estoque na 1ª vez (ver
    produto_estampa_estoque_proprio(), abaixo). */
function produto_estoque_origem_resolver(PDO $pdo, array $skus): array {
  $out = [];
  foreach ($skus as $sku) {
    $formato = produto_bling_formato_por_sku($pdo, $sku);
    if ($formato !== 'E') { $out[$sku] = null; continue; }
    $idBling = produto_bling_id_por_sku($pdo, $sku);
    $componente = $idBling > 0 ? produto_bling_componente_info($pdo, $idBling) : null;
    $tipoEstoque = $idBling > 0 ? produto_bling_tipo_estoque_cache($pdo, $idBling) : null;
    $out[$sku] = ['formato' => 'E', 'componente' => $componente, 'tipo_estoque' => $tipoEstoque];
  }
  return $out;
}

/** Apaga o cache de LEITURA do loja_proxy (arquivo, chave = sha1 do path) pros 3
    recursos que uma edição pode invalidar — só os paths SEM querystring, que é como
    a ficha do produto de fato chama (produto/{id}, produto_estoque/{id},
    produto_preco/{id}; ver api/loja_proxy.php e app-gestao.js:fetchVariacoes). */
function produto_li_cache_invalidar(int $id): void {
  $dir = loja_cache_dir();
  foreach (["produto/$id", "produto_estoque/$id", "produto_preco/$id"] as $path) {
    @unlink($dir . sha1($path) . '.json');
  }
}

/** Apaga do bling_cache (app.sqlite) toda chave `estoques_saldos:...` que contenha
    este id do Bling — o cache de 60s do T1 (Plano 295) não pode continuar mostrando o
    saldo de ANTES do lançamento. */
function produto_bling_cache_invalidar(PDO $pdo, int $idBling): void {
  $pdo->prepare("DELETE FROM bling_cache WHERE chave LIKE 'estoques_saldos:%' AND
    (chave = ? OR chave LIKE ? OR chave LIKE ? OR chave LIKE ?)")
    ->execute(["estoques_saldos:$idBling", "estoques_saldos:$idBling,%", "%,$idBling,%", "%,$idBling"]);
}

/** Ação 'nome'/'ativo' (pai, LI): GET produto/{id}, mescla, PUT. Devolve
    ['status'=>int,'ok'=>bool,'preview'=>?['method','url','body'],'erro'=>?,'antes'=>?,'depois'=>?]. */
function produto_li_editar_campo(int $liId, array $mudancas, bool $dryRun): array {
  [$gst, $atual] = loja_get("produto/$liId");
  if ($gst !== 200 || !is_array($atual)) {
    return ['status' => 502, 'ok' => false, 'erro' => 'Não consegui ler o produto na Loja Integrada.'];
  }
  $body = produto_li_montar_put($atual, $mudancas);
  $url = "produto/$liId";
  if ($dryRun) return ['status' => 200, 'ok' => true, 'preview' => ['method' => 'PUT', 'url' => $url, 'body' => $body], 'antes' => $atual];
  [$wst, $wj] = loja_write_req('PUT', $url, $body);
  $ok = $wst >= 200 && $wst < 300;
  if ($ok) produto_li_cache_invalidar($liId);
  return ['status' => $ok ? 200 : 502, 'ok' => $ok, 'erro' => $ok ? null : "A Loja Integrada recusou (HTTP $wst).", 'antes' => $atual, 'depois' => $body];
}

/** Ação 'preco' (variação) — monta o corpo do PUT /produto_preco/{id} da LI a partir do
    GET real (`$atual`, a resposta de produto_preco/{id}): a spec devolve o objeto
    INTEIRO (cheio, custo, promocional, sob_consulta), então o PUT também precisa ir
    inteiro — mandar só {cheio} arrisca a LI tratar o resto como AUSENTE e ZERAR custo
    e promocional (achado do Planejador na bancada de produção, 24/09, SKU com custo de
    R$ 30 em risco). `$valores['custo']`/`['promocional']` só pisam no valor atual
    quando o operador de fato informou algo (não são campos editáveis nesta tela hoje —
    ficam aqui pra já aceitar se um dia entrarem); `cheio` é sempre o novo valor (é o
    campo que a ação sempre muda) e `sob_consulta` sempre PRESERVA o que já estava. */
function produto_li_preco_montar_put(array $atual, array $valores): array {
  $custoAtual = array_key_exists('custo', $atual) && $atual['custo'] !== null ? (float) $atual['custo'] : null;
  $promoAtual = array_key_exists('promocional', $atual) && $atual['promocional'] !== null ? (float) $atual['promocional'] : null;
  return [
    'cheio' => $valores['cheio'],
    'custo' => $valores['custo'] ?? $custoAtual,
    'promocional' => $valores['promocional'] ?? $promoAtual,
    'sob_consulta' => (bool) ($atual['sob_consulta'] ?? false),
  ];
}

/** GET /produtos/lojas?idProduto={idBling} no Bling, devolve o vínculo cujo `codigo`
    é o id da variação na LI (`$liId`) — achado do Planejador na bancada de produção
    (24/09): BLING_LOJA_ID NÃO existe em produção, e não dá pra criar essa chave porque
    ela já é usada por inc/cadastro.php como loja do PEDIDO de balcão (preenchê-la com o
    id da loja do site atribuiria venda de balcão ao canal errado). O vínculo já carrega
    o id da LI no próprio `codigo` — não precisa de config nenhuma. Sem match: null, quem
    chama decide o erro (nada é escrito). */
function produto_bling_vinculo_buscar(int $idBling, int $liId): ?array {
  $lista = bling_get('produtos/lojas', ['idProduto' => $idBling]);
  if (!is_array($lista)) return null;
  foreach ($lista as $v) {
    if ((string) ($v['codigo'] ?? '') === (string) $liId) return $v;
  }
  return null;
}

/** GET /produtos/{idBling} — a variação BRUTA do Bling (tem `formato`, `estrutura`,
    `preco`). Usada tanto pra montar o corpo do PATCH do preço base quanto pra saber o
    preço ANTERIOR (pré-checagem do tudo-ou-nada, Plano 298) e o formato (composição,
    item d). Nunca lança; null se a leitura falhar. */
function produto_bling_variacao_ler(int $idBling): ?array {
  $atual = bling_get("produtos/$idBling");
  return is_array($atual) ? $atual : null;
}

/** Monta o corpo do PATCH /produtos/{idBling} — preço BASE/balcão. Achado do
    Planejador em produção (24/09, Plano 298, produto de teste HEW8DPUST-xg): o Bling
    REAL aceita `{preco}` sozinho SÓ em produto SIMPLES (formato 'S'). Em produto com
    COMPOSIÇÃO (formato 'E' — a estampa é feita da camiseta LISA componente + estampa;
    1.043 das 1.722 variações, inclusive a FREEDOM do incidente), o PATCH só-preço faz
    o Bling validar a `estrutura` como VAZIA e recusar com VALIDATION_ERROR ("Tipo de
    estoque inválido" / "produto id inserido na estrutura não foi encontrado") — tem
    de ir junto a `estrutura` INTEIRA, copiada do próprio GET (nunca inventada aqui:
    tipoEstoque/lancamentoEstoque/componentes ficam exatamente como estavam, só o
    preço muda). O Bling devolve um warning "Lançamento de estoque ignorado… Virtual"
    nesse caso — é ESPERADO, não é erro (este endpoint não é o dono do estoque
    virtual). */
function produto_bling_preco_base_corpo(array $atual, float $preco): array {
  $body = ['preco' => $preco];
  if (($atual['formato'] ?? null) === 'E' && isset($atual['estrutura'])) {
    $body['estrutura'] = $atual['estrutura'];
  }
  return $body;
}

/** PATCH /produtos/{idBling} — preço BASE (balcão) do Bling. `$atual` é o GET da
    variação já lido na pré-checagem (produto_bling_variacao_ler) — nunca busca de
    novo aqui, porque esta função também é usada pra DESFAZER (tudo-ou-nada abaixo),
    e o "atual" nesse caso é o mesmo GET de antes (a estrutura não muda, só o preço). */
function produto_bling_editar_preco_base(array $atual, int $idBling, float $preco, bool $dryRun): array {
  $url = "produtos/$idBling";
  $body = produto_bling_preco_base_corpo($atual, $preco);
  if ($dryRun) return ['ok' => true, 'preview' => ['method' => 'PATCH', 'url' => $url, 'body' => $body]];
  $r = bling_request('PATCH', $url, $body);
  return ['ok' => $r['erro'] === null, 'erro' => $r['erro'], 'depois' => $body];
}

/** Plano 300 (achado do Planejador, 24/09) — reflete no ESPELHO LOCAL o preço que
    REALMENTE ficou gravado, na hora, sem esperar o próximo sync/seed. Existe porque a
    premissa "o site fica em tempo real em clientes.sqlite" era FALSA: o Webhook
    Produtos da LI nunca entregou nada em produção (memória: 0 hooks de produto contra
    milhares de pedido) — quem mantém a tabela é o SEED DIÁRIO (coleta-diaria.yml). O
    espelho bling_produtos também só atualiza entre syncs. Sem isto, editar um preço
    pelo painel faria o RESUMO/LISTA (produtos_preco_resolver()) continuar mostrando o
    valor VELHO por até 1 dia — o oposto do que "editar produto" devia fazer.

    Chamada nos pontos de produto_preco_editar() onde cada degrau REALMENTE mudou (ou
    REALMENTE voltou, no desfazer) — nunca no fim, porque a função tem 4 caminhos de
    retorno com combinações diferentes de "o que ficou". `$balcaoAtual` = o preço que
    está DE VERDADE no Bling agora (novo, ou o anterior se foi desfeito) — null pula
    essa parte; `$siteValores` = os valores que a LI aceitou (ou null pra pular). Nunca
    lança: espelho é conveniência de LEITURA, uma falha aqui não pode desfazer nem
    mascarar a escrita real que já aconteceu (a fonte da verdade é sempre a LI/Bling —
    ver painel-x-bling-a-ponte-de-agosto na memória do projeto). */
function produto_precos_mirror_atualizar(int $idBling, ?float $balcaoAtual, ?int $liId, ?array $siteValores): void {
  try {
    if ($balcaoAtual !== null) {
      db()->prepare('UPDATE bling_produtos SET preco = ?, atualizado_em = ? WHERE id = ?')
        ->execute([$balcaoAtual, date('c'), $idBling]);
    }
    if ($liId !== null && $siteValores !== null) {
      $cdb = clientes_db();
      if ($cdb) {
        $cheio = isset($siteValores['cheio']) ? (float) $siteValores['cheio'] : null;
        $promo = isset($siteValores['promocional']) ? (float) $siteValores['promocional'] : null;
        $venda = $promo ?? $cheio;
        $cdb->prepare('UPDATE produtos SET preco_cheio = ?, preco_promocional = ?, preco_venda = ?, updated_at = datetime(\'now\') WHERE id = ?')
          ->execute([$cheio, $promo, $venda, $liId]);
      }
    }
  } catch (Throwable $e) { /* espelho é conveniência de leitura — nunca derruba a escrita real */ }
}

/** Ação 'preco' (variação) — TRIPLO-WRITE, agora TUDO-OU-NADA no balcão (Plano 298,
    incidente de 24/09 — a FREEDOM mudou de preço nos 5 tamanhos e o balcão recusou,
    deixando site/loja e balcão DIFERENTES sem aviso). Ordem NOVA: pré-checagem (só
    leitura) → balcão do Bling PRIMEIRO → se falhar, NADA MAIS é tocado (site e loja
    continuam exatamente como estavam) → site (LI) → loja (vínculo do Bling) → se
    QUALQUER um desses dois falhar depois do balcão já ter gravado, DESFAZ o balcão
    pro preço anterior (lido na pré-checagem) e reporta se o desfazer funcionou ou não.
    Nunca fica em estado pela metade sem dizer isso explicitamente. */
function produto_preco_editar(PDO $pdo, int $liId, string $sku, array $valores, bool $dryRun): array {
  $idBling = produto_bling_id_por_sku($pdo, $sku);
  if ($idBling <= 0) return ['status' => 404, 'ok' => false, 'erro' => 'SKU não encontrado no Bling — não dá pra gravar o preço do vínculo da loja.'];

  /* Pré-checagem — TUDA leitura antes de qualquer escrita: preço atual da LI (corpo
     do PUT do site), vínculo da loja (existe?) e a variação do Bling (formato,
     estrutura e o preço ANTERIOR — pro desfazer, se precisar). */
  [$gst, $atualPreco] = loja_get("produto_preco/$liId");
  if ($gst !== 200 || !is_array($atualPreco)) {
    return ['status' => 502, 'ok' => false, 'erro' => 'Não consegui ler o preço atual na Loja Integrada.'];
  }
  $liBody = produto_li_preco_montar_put($atualPreco, $valores);
  $liUrl = "produto_preco/$liId";

  $vinculo = produto_bling_vinculo_buscar($idBling, $liId);
  if ($vinculo === null || !isset($vinculo['id'])) {
    return ['status' => 502, 'ok' => false, 'erro' => 'Não consegui achar o vínculo da loja no Bling.'];
  }
  $idVinculo = (int) $vinculo['id'];
  $blingBody = $vinculo;
  unset($blingBody['id']);
  $blingBody['preco'] = $valores['cheio'];
  $blingUrl = "produtos/lojas/$idVinculo";

  $variacaoBling = produto_bling_variacao_ler($idBling);
  if ($variacaoBling === null) {
    return ['status' => 502, 'ok' => false, 'erro' => 'Não consegui ler a variação no Bling (preço base/balcão).'];
  }
  $precoBaseAnterior = isset($variacaoBling['preco']) ? (float) $variacaoBling['preco'] : null;

  if ($dryRun) {
    $base = produto_bling_editar_preco_base($variacaoBling, $idBling, $valores['cheio'], true);
    $preview = ['bling_base' => $base['preview'],
                'li' => ['method' => 'PUT', 'url' => $liUrl, 'body' => $liBody],
                'bling_vinculo' => ['method' => 'PUT', 'url' => $blingUrl, 'body' => $blingBody]];
    return ['status' => 200, 'ok' => true, 'preview' => $preview,
      'antes' => ['bling_base' => $precoBaseAnterior, 'li' => $atualPreco, 'bling_vinculo' => $vinculo]];
  }

  /* Degrau 1 (Plano 298 — PRIMEIRO) — preço BASE/balcão do Bling. Se falhar, NADA
     MAIS é tocado: site e loja continuam exatamente como estavam. */
  $base = produto_bling_editar_preco_base($variacaoBling, $idBling, $valores['cheio'], false);
  if (!$base['ok']) {
    return ['status' => 502, 'ok' => false,
      'erro' => "O preço BASE (balcão) do Bling recusou: {$base['erro']}. Nada foi gravado — site e loja continuam como estavam."];
  }
  // Plano 300 — o balcão REALMENTE mudou: reflete no espelho AGORA, não espera o sync.
  produto_precos_mirror_atualizar($idBling, $valores['cheio'], null, null);

  /* Degrau 2 — LI (site). Falhou depois do balcão já ter gravado: DESFAZ o balcão. */
  [$liSt] = loja_write_req('PUT', $liUrl, $liBody);
  if (!($liSt >= 200 && $liSt < 300)) {
    $desfeito = produto_bling_editar_preco_base($variacaoBling, $idBling, $precoBaseAnterior ?? 0.0, false);
    $desfezOk = $precoBaseAnterior !== null && $desfeito['ok'];
    // Plano 300 — o balcão VOLTOU (desfazer funcionou): o espelho tem de acompanhar,
    // senão mostraria o preço novo que na verdade foi desfeito no Bling de verdade.
    if ($desfezOk) produto_precos_mirror_atualizar($idBling, $precoBaseAnterior, null, null);
    return ['status' => 502, 'ok' => false,
      'erro' => "O balcão (Bling) já tinha gravado; a Loja Integrada (site) recusou (HTTP $liSt). " .
                ($desfezOk ? 'O balcão foi DESFEITO (voltou pro preço anterior).'
                           : 'ATENÇÃO: não consegui desfazer o balcão — confira e corrija manualmente.'),
      'depois' => ['bling_base' => $base['depois'], 'bling_base_desfeito' => $desfezOk]];
  }
  produto_li_cache_invalidar($liId);
  // Plano 300 — o site REALMENTE mudou: reflete no espelho AGORA (o Webhook Produtos
  // da LI nunca chega — ver o comentário de produto_precos_mirror_atualizar()).
  produto_precos_mirror_atualizar($idBling, null, $liId, $valores);

  /* Degrau 3 — vínculo (loja) do Bling. Falhou depois de balcão+site já gravados:
     DESFAZ o balcão (o site já mudou e fica assim — não existe "desfazer a LI" aqui,
     mesma regra de antes: nunca desfaz o que já é irreversível sem aviso). */
  $blingR = bling_request('PUT', $blingUrl, $blingBody);
  if ($blingR['erro'] !== null) {
    $desfeito = produto_bling_editar_preco_base($variacaoBling, $idBling, $precoBaseAnterior ?? 0.0, false);
    $desfezOk = $precoBaseAnterior !== null && $desfeito['ok'];
    if ($desfezOk) produto_precos_mirror_atualizar($idBling, $precoBaseAnterior, null, null);
    return ['status' => 502, 'ok' => false,
      'erro' => "Balcão e site já tinham gravado; o Bling recusou o vínculo da loja: {$blingR['erro']}. " .
                ($desfezOk ? 'O balcão foi DESFEITO. O site continua com o preço novo — confira e corrija manualmente.'
                           : 'ATENÇÃO: não consegui desfazer o balcão — confira e corrija manualmente.'),
      'depois' => ['bling_base' => $base['depois'], 'bling_base_desfeito' => $desfezOk, 'li' => $liBody]];
  }

  return ['status' => 200, 'ok' => true, 'depois' => ['bling_base' => $base['depois'], 'li' => $liBody, 'bling_vinculo' => $blingBody]];
}

/** Ação 'estoque' (variação, BLING): POST /estoques, balanço (operacao='B' fixa o
    saldo absoluto em N — é "ajustar para", não somar/subtrair), depósito único da
    conta, observações com quem fez e por quê (auditoria dentro do próprio Bling). */
function produto_bling_ajustar_estoque(PDO $pdo, int $idBling, int $balanco, string $motivo, string $email, bool $dryRun): array {
  $body = [
    'produto' => ['id' => $idBling],
    'deposito' => ['id' => PRODUTO_LI_DEPOSITO_BLING],
    'operacao' => 'B',
    'quantidade' => $balanco,
    'observacoes' => "painel $email: $motivo",
  ];
  if ($dryRun) return ['status' => 200, 'ok' => true, 'preview' => ['method' => 'POST', 'url' => 'estoques', 'body' => $body]];
  $r = bling_request('POST', 'estoques', $body);
  $ok = $r['erro'] === null;
  if ($ok) produto_bling_cache_invalidar($pdo, $idBling);
  return ['status' => $ok ? 200 : ($r['status'] ?: 502), 'ok' => $ok, 'erro' => $ok ? null : $r['erro'], 'depois' => $body];
}

/** Monta o corpo do PATCH /produtos/{idBling} pra trocar a estrutura de estoque de uma
    estampa (Plano 303) — MESMOS componentes do GET, só tipoEstoque/lancamentoEstoque
    mudam. 'F' (estoque PRÓPRIO) exige lancamentoEstoque 'P' (achado real, prova do
    Passo 0: '' dá 400 "Opção lançar estoque inválida"); 'V' (puxa da lisa) volta com
    lancamentoEstoque ''. */
function produto_estampa_estrutura_corpo(array $componentes, string $tipoEstoque): array {
  return ['estrutura' => [
    'tipoEstoque' => $tipoEstoque,
    'lancamentoEstoque' => $tipoEstoque === 'F' ? 'P' : '',
    'componentes' => $componentes,
  ]];
}

/** Ação 'estoque' numa estampa de COMPOSIÇÃO (formato 'E') — Plano 303 (decisão do
    Loponte, 25/09, opção 2, provada de verdade no Bling antes de qualquer código: ver
    o Passo 0 no plano). Até aqui, editar o estoque de uma estampa 'E' era BLOQUEADO
    (Plano 298 d) — a estampa puxava o saldo da camiseta LISA componente. Agora ela
    ganha estoque PRÓPRIO na 1ª edição, tudo-ou-nada como o preço (Plano 298):
      1. GET da variação (formato/estrutura/tipoEstoque de verdade — nunca inventado);
      2. já é 'F' -> só o balanço, sem trocar nada;
      3. é 'V' (puxa da lisa) -> PATCH pra {tipoEstoque:'F', lancamentoEstoque:'P',
         MESMOS componentes} — a estampa passa a lançar no PRÓPRIO estoque, sem tocar
         a lisa (achado real: com lancamentoEstoque vazio o Bling recusa com 400);
      4. Plano 304-B: a conta do número único com o saldo PRÓPRIO, lido depois da troca
         (produto_estoque_numero_unico_gravar(): lê ao vivo, grava físico = N + reservas,
         relê). Ler antes da troca traria o saldo da lisa, com reservas que não são dela;
      5. se o degrau 4 falhar DEPOIS da troca (leitura ou balanço) -> desfaz (PATCH de volta pra
         'V') — a estampa nunca fica em estoque próprio com valor indefinido por erro
         no meio; se o desfazer TAMBÉM falhar, avisa explicitamente (ATENÇÃO), mesmo
         vocabulário do preço (Plano 298/300).
    Nunca chamada pra formato 'S' — essas vão direto pela conta do número único
    (produto_estoque_definir(), inc/produto_estoque_unico.php). */
function produto_estampa_estoque_proprio(PDO $pdo, int $idBling, string $sku, int $balanco, string $motivo, string $email, bool $dryRun): array {
  $atual = produto_bling_variacao_ler($idBling);
  if ($atual === null) {
    return ['status' => 502, 'ok' => false, 'erro' => 'Não consegui ler a variação no Bling.'];
  }
  $tipoAtual = (string) ($atual['estrutura']['tipoEstoque'] ?? '');
  $componentes = $atual['estrutura']['componentes'] ?? [];
  $precisaTrocar = $tipoAtual !== 'F';

  /* Guarda (Planejador, 25/09) — se for trocar de estrutura, a variação PRECISA vir do
     GET com tipoEstoque 'V' (o único valor de origem que sabemos tratar) e com
     componentes de verdade: mandar {componentes:[]} no PATCH real APAGARIA a
     composição da estampa no Bling. Recusa ANTES de qualquer escrita — nem o dry_run
     mostra um preview mentiroso (é por isso que este check vem antes do `if ($dryRun)`). */
  if ($precisaTrocar && ($tipoAtual !== 'V' || !$componentes)) {
    return ['status' => 502, 'ok' => false,
      'erro' => 'Não consegui ler a composição desta estampa no Bling; nada foi gravado.'];
  }

  if ($dryRun) {
    // Já é 'F': o saldo lido agora é o próprio, a prévia faz a conta inteira.
    if (!$precisaTrocar) return produto_estoque_previa($pdo, $idBling, $balanco, $motivo, $email);
    /* Ainda 'V': o saldo próprio só existe depois da troca (antes dela o Bling devolve o
       da lisa), então as reservas ficam em aberto na prévia. A confirmação mostra a linha
       "passa a ter estoque próprio" e a conta acontece na gravação, logo após a troca. */
    return ['status' => 200, 'ok' => true,
      'conta' => ['estoque' => $balanco, 'reservas' => null, 'fisico_atual' => null, 'virtual_atual' => null, 'fisico_gravar' => null],
      'preview' => [
        'bling_estrutura' => ['method' => 'PATCH', 'url' => "produtos/$idBling", 'body' => produto_estampa_estrutura_corpo($componentes, 'F')],
        'bling_estoque' => ['method' => 'POST', 'url' => 'estoques', 'body' => [
          'produto' => ['id' => $idBling], 'deposito' => ['id' => PRODUTO_LI_DEPOSITO_BLING], 'operacao' => 'B',
          'quantidade' => null, 'observacoes' => "painel $email: $motivo"]],
        'nota' => 'quantidade = N + reservas próprias, lidas logo depois da troca'],
    ];
  }

  if ($precisaTrocar) {
    $troca = bling_request('PATCH', "produtos/$idBling", produto_estampa_estrutura_corpo($componentes, 'F'));
    if ($troca['erro'] !== null) {
      return ['status' => 502, 'ok' => false,
        'erro' => "Não consegui passar a estampa pra estoque próprio: {$troca['erro']}. Nada foi gravado."];
    }
    produto_bling_estrutura_cache_invalidar($idBling);
    $componente = produto_bling_componente_info($pdo, $idBling);
    audit('estampa_estoque_proprio', $email, "sku=$sku (era componente " . ($componente['nome'] ?? 'desconhecida') . ')');
  }

  $balancoR = produto_estoque_numero_unico_gravar($pdo, $idBling, $balanco, $motivo, $email);
  if ($balancoR['ok']) {
    return ['status' => 200, 'ok' => true, 'conta' => $balancoR['conta'],
      'estoque_real' => $balancoR['estoque_real'], 'aviso' => $balancoR['aviso'], 'antes' => $balancoR['antes'],
      'depois' => ['bling_estrutura' => $precisaTrocar ? 'F' : null, 'bling_estoque' => $balancoR['depois']]];
  }

  // Leitura ou balanço falhou. Se JÁ era 'F' (não trocamos nada agora), não há o que desfazer.
  if (!$precisaTrocar) {
    return ['status' => 502, 'ok' => false, 'erro' => "{$balancoR['falha']}; nada foi gravado."];
  }
  // Trocamos pra 'F' AGORA e o balanço falhou — tudo-ou-nada: desfaz de volta pra 'V'.
  $desfeito = bling_request('PATCH', "produtos/$idBling", produto_estampa_estrutura_corpo($componentes, 'V'));
  $desfezOk = $desfeito['erro'] === null;
  produto_bling_estrutura_cache_invalidar($idBling);   // o real pode estar em F OU V agora — nunca serve cache velho
  return ['status' => 502, 'ok' => false,
    'erro' => "A troca pra estoque próprio funcionou, mas o estoque não foi gravado ({$balancoR['falha']}). " .
              ($desfezOk ? 'A estampa foi DEVOLVIDA a puxar o estoque da camiseta lisa (desfeito).'
                         : 'ATENÇÃO: não consegui desfazer a troca — confira e corrija manualmente.')];
}

/** Ação 'imagem_add' (pai, LI): POST /produto_imagem. `principal=true` exige
    `posicao=0` (regra da própria API). */
function produto_li_adicionar_imagem(int $liId, string $imagemUrl, bool $principal, string $mime, bool $dryRun): array {
  $body = ['imagem_url' => $imagemUrl, 'produto' => "/api/v1/produto/$liId", 'principal' => $principal,
    'posicao' => $principal ? 0 : 1, 'mime' => $mime];
  $url = 'produto_imagem/';
  if ($dryRun) return ['status' => 200, 'ok' => true, 'preview' => ['method' => 'POST', 'url' => $url, 'body' => $body]];
  [$wst, $wj] = loja_write_req('POST', $url, $body);
  $ok = $wst >= 200 && $wst < 300;
  if ($ok) produto_li_cache_invalidar($liId);
  return ['status' => $ok ? 200 : 502, 'ok' => $ok, 'erro' => $ok ? null : "A Loja Integrada recusou (HTTP $wst).", 'depois' => $body, 'resposta' => $wj];
}

/* Plano 296 (T1b) — upload de foto: identifica o tipo pelos MAGIC BYTES do arquivo
   (nunca pela extensão do nome, que o navegador manda sem checar nada), pra travar o
   que de fato entra na pasta pública. Só jpg/png/webp. */
function produto_imagem_tipo_por_magic_bytes(string $caminho): ?array {
  $fh = @fopen($caminho, 'rb');
  if (!$fh) return null;
  $inicio = fread($fh, 12);
  fclose($fh);
  if ($inicio === false || strlen($inicio) < 4) return null;
  if (substr($inicio, 0, 3) === "\xFF\xD8\xFF") return ['ext' => 'jpg', 'mime' => 'image/jpeg'];
  if (substr($inicio, 0, 8) === "\x89PNG\r\n\x1a\n") return ['ext' => 'png', 'mime' => 'image/png'];
  if (strlen($inicio) >= 12 && substr($inicio, 0, 4) === 'RIFF' && substr($inicio, 8, 4) === 'WEBP') return ['ext' => 'webp', 'mime' => 'image/webp'];
  return null;
}

/** Plano 296 (revisão do Planejador) — o upload SÓ apaga o arquivo em sucesso/dry_run;
    uma falha da LI (rede fora, recusa) preserva de propósito pro operador tentar de
    novo, e isso deixa lixo PÚBLICO em web/uploads-tmp/ se ninguém tentar de novo.
    Chamada a cada upload: varre a pasta e apaga jpg/png/webp com mais de 1h (nunca o
    .htaccess) — best-effort, nunca lança (limpeza não pode derrubar o upload atual). */
function produto_uploads_tmp_limpar_antigos(string $pastaPublica, int $maxIdadeSegundos = 3600): void {
  $agora = time();
  foreach (glob("$pastaPublica/*.{jpg,jpeg,png,webp}", GLOB_BRACE) ?: [] as $arq) {
    $m = @filemtime($arq);
    if ($m !== false && ($agora - $m) > $maxIdadeSegundos) @unlink($arq);
  }
}

/** Traduz o resultado de produto_preco_editar() pro rótulo curto 'gravado' de um item
    do lote — Plano 298 (ordem NOVA: balcão → site → loja, com desfazer do balcão se
    site/loja falharem depois):
      null            — nada ficou diferente (falhou antes de escrever, OU o balcão
                         foi gravado e DESFEITO com sucesso depois — net: sem mudança);
      'li'            — site mudou, balcão voltou ao normal (desfazer funcionou);
      'balcao'        — só o balcão ficou diferente e o desfazer FALHOU (precisa de
                         atenção manual — é o estado mais perigoso: balcão errado);
      'balcao+li'     — balcão E site ficaram diferentes, desfazer do balcão falhou;
      'balcao+li+vinculo' — sucesso total (ok=true). */
function produto_lote_gravado_preco(array $r): ?string {
  if ($r['ok']) return 'balcao+li+vinculo';
  $depois = $r['depois'] ?? null;
  if (!is_array($depois)) return null;
  $desfeito = !empty($depois['bling_base_desfeito']);
  $temBase = array_key_exists('bling_base', $depois) && !$desfeito;
  $temLi = array_key_exists('li', $depois);
  if ($temBase && $temLi) return 'balcao+li';
  if ($temBase) return 'balcao';
  if ($temLi) return 'li';
  return null;
}

/** Ação 'lote' (Plano 297, "Salvar tudo") — nome → ativo → preços (cada um no
    triplo-write balcão→LI→vínculo, Plano 298: balcão tudo-ou-nada primeiro) →
    estoques, na ORDEM fixa dessa lista. Cada item é
    INDEPENDENTE: uma falha não trava os seguintes (o operador pediu 20 mudanças, 19
    boas não podem ficar reféns de 1 ruim). Devolve sempre HTTP 200 (mesmo com falha
    parcial — só erro de REQUISIÇÃO, tratado no dispatcher, vira 4xx) com
    `{ok: todosOk, itens:[{tipo, alvo, ok, erro?, gravado?, preview?}]}`.

    `motivo` é OPCIONAL pro lote inteiro (pedido do Loponte) — um valor só, aplicado a
    TODOS os itens de estoque; vazio vira "ajuste pelo painel" (mesma regra agora da
    ação unitária 'estoque', ver produto_validar_estoque()).

    Tempo: N tamanhos com preço (3 chamadas de rede cada) + estoque (1 chamada) pode
    passar de 20-30 chamadas facilmente — o `set_time_limit` afrouxa o timeout padrão
    do PHP pra não a HostGator matar o processo no meio (o throttle do Bling, em
    _bling_throttle()/bling_client.php, já espaça as chamadas sozinho; aqui só evita
    que o PHP desista antes do Bling terminar de responder). */
function produto_lote_executar(PDO $pdo, int $liIdPai, array $mudancas, string $email, bool $dryRun): array {
  if (function_exists('set_time_limit')) @set_time_limit(120);
  $itens = [];

  $motivo = trim((string) ($mudancas['motivo'] ?? ''));
  if (mb_strlen($motivo) > 120) $motivo = mb_substr($motivo, 0, 120);
  if ($motivo === '') $motivo = 'ajuste pelo painel';

  if (array_key_exists('nome', $mudancas)) {
    $v = produto_validar_nome($mudancas['nome']);
    if ($v['erro']) {
      $itens[] = ['tipo' => 'nome', 'alvo' => (string) $liIdPai, 'ok' => false, 'erro' => $v['erro']];
    } else {
      $r = produto_li_editar_campo($liIdPai, $v['valores'], $dryRun);
      $itens[] = ['tipo' => 'nome', 'alvo' => (string) $liIdPai, 'ok' => $r['ok'],
        'erro' => $r['erro'] ?? null, 'gravado' => $r['ok'] ? 'li' : null, 'preview' => $r['preview'] ?? null];
    }
  }

  if (array_key_exists('ativo', $mudancas)) {
    $v = produto_validar_ativo($mudancas['ativo']);
    $r = produto_li_editar_campo($liIdPai, $v['valores'], $dryRun);
    $itens[] = ['tipo' => 'ativo', 'alvo' => (string) $liIdPai, 'ok' => $r['ok'],
      'erro' => $r['erro'] ?? null, 'gravado' => $r['ok'] ? 'li' : null, 'preview' => $r['preview'] ?? null];
  }

  foreach ((array) ($mudancas['precos'] ?? []) as $p) {
    $p = is_array($p) ? $p : [];
    $liId = produto_id_valido($p['produto_id'] ?? null);
    $sku = trim((string) ($p['sku'] ?? ''));
    $alvo = $sku !== '' ? $sku : (string) ($p['produto_id'] ?? '?');
    if (!$liId || $sku === '') {
      $itens[] = ['tipo' => 'preco', 'alvo' => $alvo, 'ok' => false, 'erro' => 'produto_id/sku inválidos.'];
      continue;
    }
    $v = produto_validar_preco($p);
    if ($v['erro']) {
      $itens[] = ['tipo' => 'preco', 'alvo' => $sku, 'ok' => false, 'erro' => $v['erro']];
      continue;
    }
    $r = produto_preco_editar($pdo, $liId, $sku, $v['valores'], $dryRun);
    $itens[] = ['tipo' => 'preco', 'alvo' => $sku, 'ok' => $r['ok'], 'erro' => $r['erro'] ?? null,
      'gravado' => produto_lote_gravado_preco($r), 'preview' => $r['preview'] ?? null];
  }

  foreach ((array) ($mudancas['estoques'] ?? []) as $e) {
    $e = is_array($e) ? $e : [];
    $sku = trim((string) ($e['sku'] ?? ''));
    if ($sku === '') {
      $itens[] = ['tipo' => 'estoque', 'alvo' => '?', 'ok' => false, 'erro' => 'sku inválido.'];
      continue;
    }
    $balanco = filter_var($e['balanco'] ?? null, FILTER_VALIDATE_INT);
    if ($balanco === false || $balanco < 0) {
      $itens[] = ['tipo' => 'estoque', 'alvo' => $sku, 'ok' => false, 'erro' => 'Informe o novo estoque (número inteiro, 0 ou mais).'];
      continue;
    }
    $idBling = produto_bling_id_por_sku($pdo, $sku);
    if ($idBling <= 0) {
      $itens[] = ['tipo' => 'estoque', 'alvo' => $sku, 'ok' => false, 'erro' => 'SKU não encontrado no Bling.'];
      continue;
    }
    // Plano 304-B — mesma regra da ação unitária: N = o estoque que a pessoa quer ver
    // (grava físico = N + reservas); estampa 'E' passa antes pela troca do Plano 303.
    $r = produto_estoque_definir($pdo, $idBling, $sku, $balanco, $motivo, $email, $dryRun);
    $itens[] = ['tipo' => 'estoque', 'alvo' => $sku, 'ok' => $r['ok'], 'erro' => $r['erro'] ?? null,
      'gravado' => $r['ok'] ? 'bling' : null, 'preview' => $r['preview'] ?? null,
      'conta' => $r['conta'] ?? null, 'estoque_real' => $r['estoque_real'] ?? null, 'aviso' => $r['aviso'] ?? null];
  }

  $todosOk = true;
  foreach ($itens as $it) if (!$it['ok']) { $todosOk = false; break; }
  return ['status' => 200, 'ok' => $todosOk, 'itens' => $itens];
}

/** Ação 'imagem_remover' (LI): DELETE /produto_imagem/{imagem_id}. Sem body. */
function produto_li_remover_imagem(int $liId, int $imagemId, bool $dryRun): array {
  $url = "produto_imagem/$imagemId";
  if ($dryRun) return ['status' => 200, 'ok' => true, 'preview' => ['method' => 'DELETE', 'url' => $url, 'body' => null]];
  [$wst, $wj] = loja_write_req('DELETE', $url, []);
  $ok = $wst >= 200 && $wst < 300;
  if ($ok) produto_li_cache_invalidar($liId);
  return ['status' => $ok ? 200 : 502, 'ok' => $ok, 'erro' => $ok ? null : "A Loja Integrada recusou (HTTP $wst)."];
}
