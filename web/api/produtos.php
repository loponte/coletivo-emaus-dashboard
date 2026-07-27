<?php
/* api/produtos.php — catálogo AO VIVO da tabela `produtos`, que o Webhook Produtos da
   Loja Integrada mantém em tempo real (Plano 152). SOMENTE LEITURA.

   Por que existe: até aqui a aba Produtos lia o `produtos_index` do snapshot estático
   (que só o collector no Mac atualiza, e que chegou a ficar 76 h velho) e depois fazia UMA
   chamada à API da LI POR PRODUTO só pra confirmar estoque. Com o webhook, nome/sku/ativo/
   preço/estoque já estão aqui, frescos, sem Claude e sem pagar chamada por produto.

   GET (sem parâmetro)  -> {ok, status, generated_at, produtos:[...], resumo:{...}}
   GET ?estoque=1       -> + {estoque:{zerado:[],baixo:[],parado:[]}} p/ os painéis da Loja
   GET ?incluir_inativo=1 -> inclui ativo=0 (o índice da Gestão precisa: a aba MOSTRA o
                             status, então esconder inativo seria regressão). `removido=1`
                             fica fora nos dois modos — produto removido na LI não existe
                             mais pro operador; a linha só é guardada porque aparece em
                             pedido antigo.

   Papel: `loja` — MESMA regra do api/loja_proxy.php, que é o outro jeito de ler produto.
   Não inventar sub-recurso novo pra isto. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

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

$where = 'removido = 0' . (empty($_GET['incluir_inativo']) ? ' AND ativo = 1' : '');

$rows = $pdo->query("
  SELECT id, pai_id, nome, sku, ativo, removido, disponivel,
         preco_cheio, preco_promocional, preco_venda, estoque_quantidade,
         canonical_path, data_modificacao, updated_at
  FROM produtos WHERE $where ORDER BY nome
")->fetchAll();

// Tipos: o PDO do SQLite devolve tudo string. O front compara com número (qtd <= 0).
$produtos = array_map(static function (array $r): array {
  foreach (['id', 'pai_id', 'ativo', 'removido', 'disponivel', 'estoque_quantidade'] as $k) {
    $r[$k] = $r[$k] === null ? null : (int) $r[$k];
  }
  foreach (['preco_cheio', 'preco_promocional', 'preco_venda'] as $k) {
    $r[$k] = $r[$k] === null ? null : (float) $r[$k];
  }
  return $r;
}, $rows);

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
    'total' => count($produtos),
    'no_ar' => (int) $pdo->query("SELECT COUNT(*) FROM produtos WHERE removido = 0 AND ativo = 1")->fetchColumn(),
    'sem_estoque' => (int) $pdo->query("SELECT COUNT(*) FROM produtos WHERE removido = 0 AND ativo = 1 AND estoque_quantidade <= 0")->fetchColumn(),
  ],
  'produtos' => $produtos,
];

/* Recortes de estoque para os painéis da página Loja. `zerado` e `baixo` saem daqui
   inteiros. `parado` (tem estoque e NÃO vende) depende de venda na janela — dado de
   pedido, não de produto — então NÃO é calculado aqui: quem quiser cruza com
   api/clientes.php ou com o snapshot. Não "resolver" isso inventando um proxy de venda. */
if (!empty($_GET['estoque'])) {
  $BAIXO = 3;   // mesmo corte que o front já usava nos painéis
  /* Forma de saída = a MESMA do snapshot (`produto_id`/`nome`/`sku`/`estoque`), de propósito:
     o stockRow() do app-loja.js já renderiza isso, então o front só troca a fonte e não
     precisa de camada de conversão. Mudar estes nomes quebra o painel silenciosamente. */
  $recorte = static fn(array $p): array => [
    'produto_id' => (string) $p['id'], 'nome' => $p['nome'],
    'sku' => $p['sku'], 'estoque' => $p['estoque_quantidade'],
  ];
  $zerado = []; $baixo = [];
  foreach ($produtos as $p) {
    $q = $p['estoque_quantidade'];
    if ($q === null) continue;
    if ($q <= 0) $zerado[] = $recorte($p);
    elseif ($q <= $BAIXO) $baixo[] = $recorte($p);
  }
  $out['estoque'] = ['zerado' => $zerado, 'baixo' => $baixo, 'parado' => null];
}

echo json_encode($out, JSON_UNESCAPED_UNICODE);
