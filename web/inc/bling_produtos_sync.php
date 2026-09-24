<?php
/* inc/bling_produtos_sync.php — espelho paginado dos produtos do Bling (Plano 265). */
declare(strict_types=1);

function _bp_normalizar(string $s): string {
  $ascii = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s);
  if ($ascii === false) return trim(mb_strtolower($s));
  /* O iconv do macOS produz, por exemplo, ORAC~AO; remove só os sinais residuais. */
  return trim((string)preg_replace('/[^a-z0-9\s]+/', '', strtolower($ascii)));
}

function _bp_agora(): string {
  $m = microtime(true);
  return date('Y-m-d\TH:i:s', (int)$m) . sprintf('.%06d', (int)(($m - floor($m)) * 1000000)) . date('P');
}

function bling_produtos_sincronizar(PDO $pdo, int $orcamentoSeg = 20): array {
  $pdo->exec('INSERT OR IGNORE INTO bling_produtos_sync(id) VALUES(1)');
  $agora = time(); $token = bin2hex(random_bytes(8));
  $lock = $pdo->prepare('UPDATE bling_produtos_sync SET lock_ate=?,lock_token=? WHERE id=1 AND lock_ate < ?');
  $lock->execute([$agora + $orcamentoSeg + 40, $token, $agora]);
  if (!$lock->rowCount()) return ['em_andamento'=>true];
  $inicio = microtime(true); $paginas = 0; $linhas = 0;
  $sobra = fn(): float => $orcamentoSeg - (microtime(true) - $inicio);
  try {
    /* Plano 265: closeCursor evita manter uma transação de leitura antes dos writes em WAL. */
    $st = $pdo->query('SELECT * FROM bling_produtos_sync WHERE id=1');
    $sync = $st->fetch(); $st->closeCursor();
    $retomando = !empty($sync['iniciado_em']) && empty($sync['concluido_em']) && (int)$sync['pagina'] > 1;
    if ($retomando) { $iniciado = (string)$sync['iniciado_em']; $pagina = (int)$sync['pagina']; }
    else {
      $iniciado = _bp_agora(); $pagina = 1;
      $pdo->prepare('UPDATE bling_produtos_sync SET pagina=1,iniciado_em=?,concluido_em=NULL,erro=NULL WHERE id=1')->execute([$iniciado]);
    }
    $up = $pdo->prepare("INSERT INTO bling_produtos
      (id,id_pai,codigo,nome,busca,preco,estoque,situacao,formato,tipo,imagem,visto_em,atualizado_em)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      id_pai=excluded.id_pai,codigo=excluded.codigo,nome=excluded.nome,busca=excluded.busca,
      preco=excluded.preco,estoque=excluded.estoque,situacao=excluded.situacao,
      formato=excluded.formato,tipo=excluded.tipo,imagem=excluded.imagem,
      visto_em=excluded.visto_em,atualizado_em=excluded.atualizado_em");
    while (true) {
      if ($sobra() < 3) return ['ok'=>true,'parcial'=>true,'paginas'=>$paginas,'linhas'=>$linhas,'total'=>(int)($sync['total'] ?? 0)];
      $rows = bling_get('/produtos', ['pagina'=>$pagina,'limite'=>100,'criterio'=>2,'tipo'=>'T'], 10);
      if ($rows === null) {
        $msg = 'Bling não respondeu (HTTP ' . bling_ultimo_status() . ')';
        $pdo->prepare('UPDATE bling_produtos_sync SET erro=? WHERE id=1')->execute([$msg]);
        return ['ok'=>false,'erro'=>$msg];
      }
      $atualizado = date('c');
      foreach ($rows as $r) {
        $id = (int)($r['id'] ?? 0); if ($id <= 0) continue;
        $codigo = trim((string)($r['codigo'] ?? '')); $nome = trim((string)($r['nome'] ?? ''));
        $estoque = array_key_exists('saldoVirtualTotal', (array)($r['estoque'] ?? [])) ? (float)$r['estoque']['saldoVirtualTotal'] : null;
        $preco = array_key_exists('preco', $r) && $r['preco'] !== null ? (float)$r['preco'] : null;
        $up->execute([$id,isset($r['idProdutoPai'])?(int)$r['idProdutoPai']:null,$codigo,$nome,
          _bp_normalizar($nome . ' ' . $codigo),$preco,$estoque,(string)($r['situacao'] ?? ''),
          (string)($r['formato'] ?? ''),(string)($r['tipo'] ?? ''),(string)($r['imagemURL'] ?? ''),$iniciado,$atualizado]);
        $linhas++;
      }
      $paginas++; $pagina++;
      if (count($rows) < 100) {
        $pdo->prepare('DELETE FROM bling_produtos WHERE visto_em < ?')->execute([$iniciado]);
        $ct = $pdo->query('SELECT COUNT(*) FROM bling_produtos');
        $total = (int)$ct->fetchColumn(); $ct->closeCursor();
        $fim = date('c');
        $pdo->prepare('UPDATE bling_produtos_sync SET pagina=1,concluido_em=?,erro=NULL,total=? WHERE id=1')->execute([$fim,$total]);
        return ['ok'=>true,'parcial'=>false,'paginas'=>$paginas,'linhas'=>$linhas,'total'=>$total];
      }
      $pdo->prepare('UPDATE bling_produtos_sync SET pagina=?,erro=NULL WHERE id=1')->execute([$pagina]);
    }
  } finally {
    try { $pdo->prepare('UPDATE bling_produtos_sync SET lock_ate=0 WHERE id=1 AND lock_token=?')->execute([$token]); }
    catch (Throwable $e) { if (function_exists('audit')) audit('bling_produtos_lock_solto_falhou', null, substr($e->getMessage(), 0, 120)); }
  }
}

function bling_produtos_estado(PDO $pdo): array {
  $pdo->exec('INSERT OR IGNORE INTO bling_produtos_sync(id) VALUES(1)');
  $st = $pdo->query('SELECT concluido_em,total,lock_ate,erro FROM bling_produtos_sync WHERE id=1');
  $r = $st->fetch() ?: []; $st->closeCursor();
  $concluido = $r['concluido_em'] ?? null;
  return ['concluido_em'=>$concluido,'total'=>(int)($r['total'] ?? 0),
    'em_andamento'=>(int)($r['lock_ate'] ?? 0) > time(),'erro'=>$r['erro'] ?? null,
    'fresco'=>$concluido !== null && strtotime((string)$concluido) >= time() - 3600];
}

function bling_produtos_buscar(PDO $pdo, string $q, int $limite = 60): array {
  $termos = array_values(array_filter(preg_split('/\s+/', _bp_normalizar($q)) ?: []));
  if (!$termos) return [];
  $where = ["situacao='A'", "formato <> 'V'"]; $vals = [];
  foreach ($termos as $i => $termo) { $where[] = "busca LIKE :t$i"; $vals[":t$i"] = '%' . $termo . '%'; }
  $vals[':limite'] = max(1, min(100, $limite));
  $st = $pdo->prepare('SELECT id,id_pai,codigo,nome,preco,estoque FROM bling_produtos WHERE ' . implode(' AND ', $where) . ' ORDER BY nome,codigo LIMIT :limite');
  foreach ($vals as $k => $v) $st->bindValue($k, $v, $k === ':limite' ? PDO::PARAM_INT : PDO::PARAM_STR);
  $st->execute();
  return array_map(fn($r) => ['id'=>(int)$r['id'],'sku'=>(string)$r['codigo'],'nome'=>(string)$r['nome'],
    'preco'=>$r['preco']===null?null:(float)$r['preco'],'estoque'=>$r['estoque']===null?null:(int)$r['estoque'],
    'pai_id'=>$r['id_pai']===null?null:(int)$r['id_pai']], $st->fetchAll());
}

/* Plano 295 (T3) — busca pra a página Produtos: AGRUPA variações pelo pai (diferente de
   bling_produtos_buscar(), que é do Cadastro e devolve só produto/pai avulso — aqui o
   termo pode bater numa VARIAÇÃO ("camiseta azul P") e o resultado tem de mostrar o
   grupo inteiro, não a variação solta). Cada linha do retorno é uma RAIZ (o produto sem
   pai — pode ser um pai de verdade com filhos, ou um produto simples sem variação).
   `estoque_virtual_total` = soma do `estoque` das variações quando existem; senão, o
   próprio estoque da raiz. */
function bling_produtos_buscar_agrupado(PDO $pdo, string $q, int $limite = 40): array {
  $termos = array_values(array_filter(preg_split('/\s+/', _bp_normalizar($q)) ?: []));
  if (!$termos) return [];
  $where = ["situacao='A'"]; $vals = [];
  foreach ($termos as $i => $termo) { $where[] = "busca LIKE :t$i"; $vals[":t$i"] = '%' . $termo . '%'; }
  // varre até 10× o limite de possíveis ACERTOS antes de agrupar — várias variações do
  // MESMO pai contam como 1 resultado agrupado, então precisa de folga pra não devolver
  // menos grupos do que cabe na tela.
  $vals[':varredura'] = max(1, min(1000, $limite * 10));
  $st = $pdo->prepare('SELECT id,id_pai,codigo,nome,preco,estoque FROM bling_produtos WHERE ' . implode(' AND ', $where) . ' ORDER BY nome,codigo LIMIT :varredura');
  foreach ($vals as $k => $v) $st->bindValue($k, $v, $k === ':varredura' ? PDO::PARAM_INT : PDO::PARAM_STR);
  $st->execute();
  $achados = $st->fetchAll();
  if (!$achados) return [];

  $raizIds = array_values(array_unique(array_map(fn($r) => (int) ($r['id_pai'] ?: $r['id']), $achados)));
  $ph = implode(',', array_fill(0, count($raizIds), '?'));
  $stRaiz = $pdo->prepare("SELECT id,codigo,nome,preco,imagem FROM bling_produtos WHERE id IN ($ph)");
  $stRaiz->execute($raizIds);
  $raizPorId = [];
  foreach ($stRaiz->fetchAll() as $r) $raizPorId[(int) $r['id']] = $r;

  $stVar = $pdo->prepare("SELECT id_pai, SUM(estoque) AS soma, COUNT(*) AS n FROM bling_produtos WHERE id_pai IN ($ph) AND situacao='A' GROUP BY id_pai");
  $stVar->execute($raizIds);
  $variacoesPorRaiz = [];
  foreach ($stVar->fetchAll() as $r) $variacoesPorRaiz[(int) $r['id_pai']] = ['soma' => (float) $r['soma'], 'n' => (int) $r['n']];

  $out = []; $vistos = [];
  foreach ($achados as $a) {
    $raizId = (int) ($a['id_pai'] ?: $a['id']);
    if (isset($vistos[$raizId])) continue;
    $vistos[$raizId] = true;
    $raiz = $raizPorId[$raizId] ?? $a;
    $var = $variacoesPorRaiz[$raizId] ?? null;
    $out[] = [
      'id' => $raizId,
      'sku' => (string) ($raiz['codigo'] ?? ''),
      'nome' => (string) ($raiz['nome'] ?? ''),
      'preco' => $raiz['preco'] === null ? null : (float) $raiz['preco'],
      'imagem' => !empty($raiz['imagem']) ? $raiz['imagem'] : null,
      'estoque_virtual_total' => $var ? $var['soma'] : (float) ($raiz['estoque'] ?? $a['estoque'] ?? 0),
      'variacoes' => $var ? $var['n'] : 0,
    ];
    if (count($out) >= $limite) break;
  }
  return $out;
}

/* Plano 295 (T3) — variações (filhos) de UMA raiz do espelho do Bling, pra quando "abrir
   um resultado" não acha par na Loja Integrada. Produto SIMPLES (sem filho) devolve a
   própria raiz como única "variação" — mesmo formato pro front não precisar de dois
   caminhos de desenho. */
function bling_produtos_variacoes(PDO $pdo, int $raizId): array {
  $st = $pdo->prepare("SELECT id,codigo,nome,estoque FROM bling_produtos WHERE id_pai=? AND situacao='A' ORDER BY nome,codigo");
  $st->execute([$raizId]);
  $filhos = $st->fetchAll();
  if ($filhos) return array_map(fn($r) => ['id' => (int) $r['id'], 'sku' => (string) $r['codigo'],
    'nome' => (string) $r['nome'], 'estoque' => $r['estoque'] === null ? null : (float) $r['estoque']], $filhos);
  $st = $pdo->prepare("SELECT id,codigo,nome,estoque FROM bling_produtos WHERE id=?");
  $st->execute([$raizId]);
  $r = $st->fetch();
  if (!$r) return [];
  return [['id' => (int) $r['id'], 'sku' => (string) $r['codigo'], 'nome' => (string) $r['nome'],
    'estoque' => $r['estoque'] === null ? null : (float) $r['estoque']]];
}

function bling_produtos_cutucar(): void {
  try {
    $cfg = $GLOBALS['CFG'] ?? []; $token = (string)($cfg['FINANCEIRO_SYNC_TOKEN'] ?? '');
    $base = rtrim((string)($cfg['PAINEL_URL'] ?? ''), '/'); if ($token === '' || $base === '') return;
    $pdo = db(); $estado = bling_produtos_estado($pdo);
    if ($estado['total'] > 0 && $estado['concluido_em'] && strtotime((string)$estado['concluido_em']) >= time() - 21600) return;
    $cd = $pdo->prepare('SELECT 1 FROM bling_cache WHERE chave=? AND atualizado_em>=?');
    $cd->execute(['prod_cutucada',time()-300]); $recente = (bool)$cd->fetch(); $cd->closeCursor();
    if ($recente) return;
    $pdo->prepare('INSERT INTO bling_cache(chave,json,atualizado_em) VALUES(?,?,?) ON CONFLICT(chave) DO UPDATE SET atualizado_em=excluded.atualizado_em')->execute(['prod_cutucada','1',time()]);
    _bling_produtos_disparar($base, $token);
  } catch (Throwable $e) { /* A cutucada do Plano 265 nunca derruba página ou webhook. */ }
}

function _bling_produtos_disparar(string $base, string $token): void {
  $ch = curl_init("$base/api/cadastro.php");
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER=>true,CURLOPT_POST=>true,CURLOPT_NOSIGNAL=>true,
    CURLOPT_CONNECTTIMEOUT_MS=>400,CURLOPT_TIMEOUT_MS=>600,
    CURLOPT_HTTPHEADER=>['X-Sync-Token: '.$token,'Content-Type: application/json'],
    CURLOPT_POSTFIELDS=>json_encode(['action'=>'sync_produtos'])]);
  @curl_exec($ch);
}
