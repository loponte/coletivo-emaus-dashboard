<?php
/* api/correlacao.php — "quem comprou X também levou Y" e "o que sugerir para o
   cliente C" (plano 189). SOMENTE LEITURA, sem IA: a associação sai de quem comprou
   junto, não de análise de estampa nem de faixa de preço (o operador rejeitou o ticket
   explicitamente na reunião de 2026-08-06).

   GET ?produto=<nome exato>  -> { alvo, compradores, sugestoes:[{produto, juntos, base, lift}] }
   GET ?cliente=<id>          -> { ja_tem:[...], sugestoes:[{produto, porque, juntos, base, lift}] }
                                  (exclui o que ele já tem)

   Chave de agrupamento: `nome_produto`. NÃO é preferência — é medição: o sku separa
   tamanhos (9.869 distintos) e o prefixo do sku aparece com até 7 nomes diferentes.
   `produto_id` seria melhor, mas está NULL em 100% das linhas hoje (coluna do plano 153,
   só preenchida por webhook novo). Ver as notas do plano 189.

   Plano 252: `gestao` OU `vendas` + sub `clientes` — MESMA regra do api/clientes.php, porque o modo
   ?cliente= devolve o histórico de compra de uma pessoa identificada. Não afrouxe. */
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/clientes_db.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!pode_gestao_ou_vendas($u['role'])) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }
if (!gestao_sub_can($u['role'], 'clientes')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

session_write_close();   // Plano 206: só leitura daqui pra baixo — ver a nota em api/clientes.php

$pdo = clientes_db();
if (!$pdo) { echo json_encode(['ok' => false, 'status' => 'awaiting']); exit; }

/* CTE base, compartilhado pelos dois modos — o idioma de `$cte` em api/clientes.php:152.
 *
 * O DISTINCT de `cp` é load-bearing: sem ele, quem recomprou a mesma peça conta várias
 * vezes e infla a correlação dela com tudo. Não remova "para simplificar". */
$CTE = "
WITH cp AS (
  SELECT DISTINCT p.cliente_id AS cid, i.nome_produto AS prod
  FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
  WHERE p.cancelado = 0 AND p.cliente_id IS NOT NULL
    AND i.nome_produto IS NOT NULL AND i.nome_produto <> ''
),
tot AS (SELECT COUNT(DISTINCT cid) AS n FROM cp),
pop AS (SELECT prod, COUNT(*) AS base FROM cp GROUP BY prod)
";

/* Plano 228 — só sugere o que dá para COMPRAR hoje.
 *
 * Medido em 2026-08-13 na base real: dos 3.443 nomes de produto que aparecem em
 * pedido_itens, 2.306 estão INATIVOS no catálogo e outros 796 nem constam mais nele
 * (23%). Ou seja, a maioria das sugestões apontava para peça que ninguém consegue
 * comprar — foi exatamente o que o operador viu na tela.
 *
 * O casamento é por NOME porque `pedido_itens.produto_id` é NULL em 100% das 144.491
 * linhas (ver a nota do cabeçalho). Nome que não consta no catálogo é tratado como
 * NÃO vendável: se saiu do catálogo, não está à venda.
 *
 * Só o que é SUGERIDO passa por este filtro. O produto-alvo e o histórico do cliente
 * (`ja_tem`) continuam inteiros — o que a pessoa já comprou é fato, esteja ativo ou não.
 *
 * DEGRADAÇÃO SEGURA: se a tabela `produtos` estiver vazia (ambiente onde o webhook de
 * produto ainda não semeou), o filtro é DESLIGADO em vez de zerar a tela. Sem isto, um
 * catálogo vazio faria toda sugestão sumir e pareceria defeito da correlação. */
function correlacao_tem_catalogo(PDO $pdo): bool {
  static $tem = null;
  if ($tem !== null) return $tem;
  try {
    /* Conta a tabela INTEIRA, não só os ativos. A pergunta desta guarda é "existe
       catálogo?", não "existe produto à venda?" — e as duas divergem: um catálogo
       com 3.000 produtos todos inativos É um catálogo, e nesse caso o certo é não
       sugerir nada. Contar só `ativo = 1` religava o filtro ao contrário: bastava
       a última peça sair de linha para o painel voltar a sugerir a loja inteira,
       inativos inclusive. Pego pelo estado 2 do test-correlacao.sh. */
    $tem = ((int) $pdo->query("SELECT COUNT(*) FROM produtos")->fetchColumn()) > 0;
  } catch (Throwable $e) {
    $tem = false;   // tabela ainda não existe nesta base
  }
  return $tem;
}

/* Sugestões correlacionadas com UM produto-alvo, com os dois pisos aplicados
 * (Plano 189). Até 12 linhas, ordenadas por lift desc (juntos desc para empate). */
function correlacao_sugestoes(PDO $pdo, string $cte, string $alvo): array {
  /* O filtro entra no WHERE, não depois em PHP: assim o LIMIT 12 já conta 12 sugestões
     VÁLIDAS. Filtrar o resultado depois devolveria 3 de 12 e a tela pareceria vazia. */
  $soAtivos = correlacao_tem_catalogo($pdo)
    ? " AND EXISTS (SELECT 1 FROM produtos pr WHERE pr.nome = co.prod AND pr.ativo = 1 AND pr.removido = 0) "
    : "";
  $sql = $cte . "
    , alvo AS (SELECT cid FROM cp WHERE prod = :alvo)
    , co AS (
        SELECT c.prod, COUNT(*) AS juntos
        FROM cp c JOIN alvo a ON a.cid = c.cid
        WHERE c.prod <> :alvo2
        GROUP BY c.prod
      )
    SELECT co.prod AS produto, co.juntos AS juntos, pop.base AS base,
      ROUND((co.juntos * 1.0 / (SELECT COUNT(*) FROM alvo)) /
            (pop.base * 1.0 / (SELECT n FROM tot)), 1) AS lift
    FROM co JOIN pop ON pop.prod = co.prod
    WHERE pop.base >= :minBase AND co.juntos >= :minJuntos" . $soAtivos . "
    ORDER BY lift DESC, co.juntos DESC
    LIMIT 12
  ";
  $st = $pdo->prepare($sql);
  $st->bindValue(':alvo', $alvo, PDO::PARAM_STR);
  $st->bindValue(':alvo2', $alvo, PDO::PARAM_STR);
  $st->bindValue(':minBase', CORRELACAO_MIN_BASE, PDO::PARAM_INT);
  $st->bindValue(':minJuntos', CORRELACAO_MIN_JUNTOS, PDO::PARAM_INT);
  $st->execute();
  $out = [];
  foreach ($st as $r) {
    $out[] = ['produto' => $r['produto'], 'juntos' => (int)$r['juntos'],
              'base' => (int)$r['base'], 'lift' => (float)$r['lift']];
  }
  return $out;
}

$produtoAlvo = array_key_exists('produto', $_GET) ? trim((string)$_GET['produto']) : null;
$clienteAlvo = array_key_exists('cliente', $_GET) ? (int)$_GET['cliente'] : null;

if ($produtoAlvo !== null && $produtoAlvo !== '') {
  /* Compradores do alvo: cliente_id + nome, NUNCA e-mail/telefone (mesmo recorte de
     campos que api/clientes.php já expõe ao mesmo papel). É o "benchmark" que o
     operador pediu na reunião — "mostra os clientes que já compraram esse produto" —
     e também é a base do piso CORRELACAO_MIN_JUNTOS: menos que isso, "base_pequena". */
  $stC = $pdo->prepare($CTE . "
    SELECT cl.id AS cliente_id, cl.nome AS nome
    FROM cp JOIN clientes cl ON cl.id = cp.cid
    WHERE cp.prod = :alvo
    ORDER BY cl.nome
  ");
  $stC->bindValue(':alvo', $produtoAlvo, PDO::PARAM_STR);
  $stC->execute();
  $compradores = $stC->fetchAll();
  foreach ($compradores as &$c) { $c['cliente_id'] = (int)$c['cliente_id']; }
  unset($c);

  if (count($compradores) < CORRELACAO_MIN_JUNTOS) {
    json_out(['ok' => true, 'alvo' => $produtoAlvo, 'compradores' => $compradores,
              'sugestoes' => [], 'motivo' => 'base_pequena']);
    exit;
  }
  $sugestoes = correlacao_sugestoes($pdo, $CTE, $produtoAlvo);
  json_out(['ok' => true, 'alvo' => $produtoAlvo, 'compradores' => $compradores,
            'sugestoes' => $sugestoes]);
  exit;
}

if ($clienteAlvo !== null && $clienteAlvo > 0) {
  /* Plano 205 — DUAS listas, de propósito, porque `$jaTem` tinha dois papéis:
       $jaTem  -> tudo que o cliente já comprou. Serve para NUNCA sugerir de volta.
                  Continua INTEIRO: cortá-lo faria o 21º produto dele virar sugestão
                  para ele mesmo.
       $bases  -> os CORRELACAO_MAX_BASES produtos de compra mais recente. São os
                  únicos que rodam a correlação, que é a parte cara (uma
                  materialização do CTE `cp`, 144k linhas, POR base).
     As duas saem direto de pedidos ⋈ pedido_itens filtrado por cliente_id, que usa
     idx_pedidos_cliente + idx_itens_pedido — muito mais barato que o `$CTE` que
     estava aqui, e que varria a base inteira só para listar o que UMA pessoa comprou.

     ponytail: teto fixo. Se um dia a sugestão precisar considerar o histórico inteiro
     de um cliente de 400 produtos, o caminho é reescrever o laço abaixo como UMA query
     com ROW_NUMBER() OVER (PARTITION BY produto_base ORDER BY lift DESC, juntos DESC)
     — aí o CTE materializa uma vez só. Não foi feito agora porque mexeria na ordem
     das sugestões que já estão na tela. */
  $sqlProdutosDoCliente = "
    SELECT i.nome_produto AS prod, MAX(p.data_criacao) AS ult
    FROM pedidos p JOIN pedido_itens i ON i.pedido_numero = p.numero
    WHERE p.cliente_id = :cid AND p.cancelado = 0
      AND i.nome_produto IS NOT NULL AND i.nome_produto <> ''
    GROUP BY i.nome_produto
  ";

  $stO = $pdo->prepare($sqlProdutosDoCliente . " ORDER BY prod");
  $stO->bindValue(':cid', $clienteAlvo, PDO::PARAM_INT);
  $stO->execute();
  $jaTem = array_column($stO->fetchAll(), 'prod');

  $stB = $pdo->prepare($sqlProdutosDoCliente . " ORDER BY ult DESC, prod LIMIT " . CORRELACAO_MAX_BASES);
  $stB->bindValue(':cid', $clienteAlvo, PDO::PARAM_INT);
  $stB->execute();
  $bases = array_column($stB->fetchAll(), 'prod');

  /* Corre a correlação a partir de CADA produto-base do cliente (era o pedido
     literal: "oferece pra ele a Redemption, que ele não tem"), soma o lift por
     candidato através dos produtos-base para ORDENAR, mas exibe os números do PAR
     individual mais forte (maior lift) — é o que sustenta a frase "X de quem levou
     Y também levou esta". Nunca sugere de volta algo que o cliente já tem. */
  $soma = [];
  $origem = [];
  foreach ($bases as $prod) {
    foreach (correlacao_sugestoes($pdo, $CTE, $prod) as $s) {
      if (in_array($s['produto'], $jaTem, true)) continue;
      $soma[$s['produto']] = ($soma[$s['produto']] ?? 0) + $s['lift'];
      if (!isset($origem[$s['produto']]) || $s['lift'] > $origem[$s['produto']]['lift']) {
        $origem[$s['produto']] = ['porque' => $prod, 'juntos' => $s['juntos'],
                                   'base' => $s['base'], 'lift' => $s['lift']];
      }
    }
  }
  arsort($soma);
  $sugestoes = [];
  foreach (array_slice(array_keys($soma), 0, 12) as $prod) {
    $sugestoes[] = array_merge(['produto' => $prod], $origem[$prod]);
  }
  json_out(['ok' => true, 'ja_tem' => $jaTem, 'sugestoes' => $sugestoes]);
  exit;
}

json_out(['ok' => false, 'error' => 'parametro'], 400);
