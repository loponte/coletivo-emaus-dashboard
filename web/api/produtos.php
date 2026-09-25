<?php
/* api/produtos.php — catálogo AO VIVO da tabela `produtos`, que o Webhook Produtos da
   Loja Integrada mantém em tempo real (Plano 152). SOMENTE LEITURA.

   Por que existe: até aqui a aba Produtos lia o `produtos_index` do snapshot estático
   (que só o collector no Mac atualiza, e que chegou a ficar 76 h velho) e depois fazia UMA
   chamada à API da LI POR PRODUTO só pra confirmar estoque. Com o webhook, nome/sku/ativo/
   preço/estoque já estão aqui, frescos, sem Claude e sem pagar chamada por produto.

   Cada modo devolve SÓ o que aquele chamador usa. Isso não é purismo: a tabela tem ~15 mil
   linhas (pai + cada variação), e devolver tudo com todos os campos dava **4,36 MB** por
   carregamento de página, contra 0,30 MB do `produtos_index` do snapshot que ele substitui.
   Não acrescente um modo "devolve tudo".

   GET ?indice=1   -> {produtos:[{id,nome,sku,ativo}]} — substituto do `produtos_index`.
                      MESMA semântica dele (ver $FILTRO_INDICE): só produto PRINCIPAL, sem
                      variação, sem "(sem nome)"/"Tamanho:"/"teste".
                      +?incluir_inativo=1 -> inclui ativo=0 (a aba Produtos MOSTRA o status,
                      então esconder inativo seria regressão).
   GET ?estoque=1  -> {estoque:{zerado:[],baixo:[],parado:null}} p/ os painéis da Loja.
                      NÃO devolve a lista de produtos (a página não usa).
   GET ?estoque_totais=1&ids=1,2,3  -> {totais:{"<id>": n}} (Plano 235). Soma
                      `estoque_quantidade` das VARIAÇÕES (pai_id=id, removido=0);
                      produto sem variação usa o próprio registro. Id ausente no
                      espelho, ou sem nenhuma linha viva, fica FORA do mapa — o
                      front mantém o "…" que já mostrava. Até 100 ids por chamada
                      (protege a query IN(); a tela pede só os ids visíveis).
   GET (sem modo)  -> só {resumo}, barato.

   `removido=1` fica fora de todos os modos: produto removido na LI não existe mais pro
   operador. A linha é guardada só porque aparece em pedido antigo.

   Papel: `loja` — MESMA regra do api/loja_proxy.php, que é o outro jeito de ler produto.
   Não inventar sub-recurso novo pra isto. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

session_write_close();   // Plano 206: só leitura daqui pra baixo — ver a nota em api/clientes.php

$pdo = clientes_db();
if (!$pdo) { echo json_encode(['ok' => false, 'status' => 'awaiting', 'error' => 'banco ainda não publicado']); exit; }

/* Tabela ainda não existe = o webhook nunca entregou nada. Isso é `awaiting`, não erro:
   o front tem que poder cair no snapshot estático sem tratar exceção. */
$tem = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='produtos'")->fetch();
if (!$tem) {
  echo json_encode(['ok' => false, 'status' => 'awaiting',
                    'error' => 'webhook de produto ainda não cadastrado na Loja Integrada']);
  exit;
}

$VIVO = 'removido = 0';
$ATIVO = empty($_GET['incluir_inativo']) ? ' AND ativo = 1' : '';

/* MESMA faxina que o loja_analyze.py aplica ao montar o `produtos_index` — este endpoint
   SUBSTITUI aquele campo, então divergir aqui muda o que a aba Produtos mostra:
     · `pai_id IS NULL`      → só produto PRINCIPAL. A LI manda pai e variação na mesma
       rota; sem isto cada tamanho virava uma linha de produto na busca (15.294 no lugar
       de 3.224). O `pai_id` vem do campo `pai` do webhook; o semeia_produtos.py o deduz
       do sufixo do sku, que é o mesmo critério do collector (`_is_variacao`).
     · nome vazio / "(sem nome)" / "Tamanho:" / "teste" → lixo de cadastro (Plano 032/051).
       `\bteste\b` do collector vira LIKE com espaço nas bordas — o LIKE do SQLite não faz
       borda de palavra, e sem os espaços "Camiseta" casaria com "teste".
       MESMA regra em PHP: produto_nome_parece_principal() (inc/util.php, Plano 302) —
       se mudar uma cópia, mude a outra. */
$FILTRO_INDICE = "
  AND pai_id IS NULL
  AND nome IS NOT NULL AND trim(nome) <> ''
  AND nome NOT LIKE '%(sem nome)%'
  AND nome NOT LIKE '%Tamanho:%'
  AND ' ' || lower(trim(nome)) || ' ' NOT LIKE '% teste %'
  AND lower(trim(nome)) NOT LIKE 'teste %'
  AND lower(trim(nome)) NOT LIKE '% teste'
  AND lower(trim(nome)) <> 'teste'";

/* `generated_at` = o hook mais recente que gravou. É a idade REAL do dado; é isso que o
   painel deve mostrar, não a hora da requisição (que seria sempre "agora" e mentiria
   quando o webhook estivesse caído).
   ⚠️ `updated_at` é gravado com o datetime('now') do SQLite, que é **UTC**. Sai daqui como
   ISO-8601 com 'Z' explícito porque `new Date('2026-07-27 22:04:25')` em JS lê como hora
   LOCAL — sem o Z o selo de frescor do painel erraria em 3 h (fuso de São Paulo) e
   mostraria dado fresco como velho. */
$ultimo = $pdo->query("SELECT strftime('%Y-%m-%dT%H:%M:%SZ', MAX(updated_at)) FROM produtos")->fetchColumn();
$out = [
  'ok' => true,
  'status' => 'ok',
  'fonte' => 'webhook_loja_produto',
  'generated_at' => $ultimo ?: null,
  'resumo' => [
    'linhas' => (int) $pdo->query("SELECT COUNT(*) FROM produtos")->fetchColumn(),
    'no_ar' => (int) $pdo->query("SELECT COUNT(*) FROM produtos WHERE $VIVO AND ativo = 1")->fetchColumn(),
    'sem_estoque' => (int) $pdo->query("SELECT COUNT(*) FROM produtos WHERE $VIVO AND ativo = 1 AND estoque_quantidade <= 0")->fetchColumn(),
  ],
];

// ---- modo índice: o substituto do produtos_index (4 campos, nada mais) ----
if (!empty($_GET['indice'])) {
  $rows = $pdo->query("
    SELECT id, nome, sku, ativo, canonical_path FROM produtos
    WHERE $VIVO $ATIVO $FILTRO_INDICE ORDER BY nome
  ")->fetchAll();
  // O PDO do SQLite devolve tudo string; o front faz `!!e.ativo` e String(e.id).
  // `link`: ativo → site, inativo → LI. Regra única em inc/util.php (produto_link).
  $out['produtos'] = array_map(static fn(array $r): array => [
    'id' => (int) $r['id'], 'nome' => $r['nome'],
    'sku' => $r['sku'], 'ativo' => (int) $r['ativo'],
    'link' => produto_link((int) $r['id'], $r['canonical_path'], (int) $r['ativo']),
  ], $rows);
}

/* ---- modo estoque: recortes p/ os painéis da página Loja ----
   `zerado` e `baixo` saem daqui inteiros. `parado` (tem estoque e NÃO vende) depende de
   venda na janela — dado de PEDIDO, não de produto — então NÃO é calculado aqui. Não
   "resolver" isso inventando um proxy de venda; o front mantém o `parado` do snapshot.
   Aqui NÃO se filtra por pai_id: estoque mora na VARIAÇÃO (é o tamanho que esgota). */
if (!empty($_GET['estoque'])) {
  $BAIXO = 3;   // mesmo corte que o front já usava nos painéis
  /* Forma de saída = a MESMA do snapshot (`produto_id`/`nome`/`sku`/`estoque`), de propósito:
     o stockRow() do app-loja.js já renderiza isso, então o front só troca a fonte e não
     precisa de camada de conversão. Mudar estes nomes quebra o painel silenciosamente.
     LIMIT 20 = o mesmo corte do collector (`zerado[:20]`), e o painel só mostra 8. */
  $sel = "SELECT id, nome, sku, estoque_quantidade, canonical_path, ativo FROM produtos
          WHERE $VIVO AND ativo = 1 AND estoque_quantidade IS NOT NULL";
  $recorta = static function (array $rows): array {
    return array_map(static fn(array $r): array => [
      'produto_id' => (string) $r['id'], 'nome' => $r['nome'],
      'sku' => $r['sku'], 'estoque' => (int) $r['estoque_quantidade'],
      'link' => produto_link((int) $r['id'], $r['canonical_path'], (int) $r['ativo']),
    ], $rows);
  };
  $out['estoque'] = [
    'zerado' => $recorta($pdo->query("$sel AND estoque_quantidade <= 0 ORDER BY nome LIMIT 20")->fetchAll()),
    'baixo'  => $recorta($pdo->query("$sel AND estoque_quantidade > 0 AND estoque_quantidade <= $BAIXO ORDER BY estoque_quantidade, nome LIMIT 20")->fetchAll()),
    'parado' => null,
  ];
}

/* ---- modo estoque_totais: total por produto pra linha fechada (Plano 235) ----
   Dois lookups, não um JOIN: a maioria dos produtos TEM variação (o normal do
   catálogo), então a soma por pai_id cobre quase tudo; o segundo lookup só
   completa quem não tem nenhuma variação viva (usa o próprio registro). */
if (!empty($_GET['estoque_totais'])) {
  $ids = array_values(array_unique(array_filter(array_map(
    static fn($v): int => (int) trim((string) $v),
    explode(',', (string) ($_GET['ids'] ?? ''))
  ))));
  if (count($ids) > 100) {
    http_response_code(400);
    exit('{"ok":false,"error":"no máximo 100 ids por chamada"}');
  }
  $totais = [];
  if ($ids) {
    $ph = implode(',', array_fill(0, count($ids), '?'));

    // variações vivas de cada id pedido
    $stVar = $pdo->prepare("
      SELECT pai_id AS id, SUM(estoque_quantidade) AS soma
      FROM produtos
      WHERE pai_id IN ($ph) AND removido = 0 AND estoque_quantidade IS NOT NULL
      GROUP BY pai_id
    ");
    $stVar->execute($ids);
    foreach ($stVar as $r) $totais[(string) $r['id']] = (int) $r['soma'];

    // ids SEM nenhuma variação viva (não entraram no laço acima): usa o próprio registro
    $semVariacao = array_values(array_diff($ids, array_map('intval', array_keys($totais))));
    if ($semVariacao) {
      $ph2 = implode(',', array_fill(0, count($semVariacao), '?'));
      $stProprio = $pdo->prepare("
        SELECT id, estoque_quantidade FROM produtos
        WHERE id IN ($ph2) AND $VIVO AND estoque_quantidade IS NOT NULL
      ");
      $stProprio->execute($semVariacao);
      foreach ($stProprio as $r) $totais[(string) $r['id']] = (int) $r['estoque_quantidade'];
    }
  }
  $out['totais'] = (object) $totais;
}

echo json_encode($out, JSON_UNESCAPED_UNICODE);
