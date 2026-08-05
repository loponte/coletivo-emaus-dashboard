<?php
/* inc/util.php — helpers gerais (JSON, e-mail, IP, auditoria). */

function json_out($data, int $code = 200): void {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function body_json(): array {
  $raw = file_get_contents('php://input');
  $d = json_decode($raw ?: '', true);
  return is_array($d) ? $d : [];
}

function norm_email($e): string { return strtolower(trim((string)$e)); }
function valid_email($e): bool { return (bool)filter_var((string)$e, FILTER_VALIDATE_EMAIL); }

/* IP do cliente. NÃO confiar em X-Forwarded-For por padrão (plano 174): esse
   cabeçalho é escrito por quem faz a requisição, e é ele que alimentava o único
   rate limit por IP do painel (api/bot_cliente.php, teto de 20/min) e a coluna
   `ip` de TODA a tabela audit — o rastro de investigação. Trocar um cabeçalho
   zerava o teto e envenenava a auditoria.

   Se um dia o painel ficar atrás de um proxy/CDN de verdade, o caminho é listar
   os proxies confiáveis em `TRUSTED_PROXIES` no painel-config.php e só então
   ler o cabeçalho — nunca confiar nele de forma incondicional. */
function client_ip(): string {
  $remote = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
  $confia = $GLOBALS['CFG']['TRUSTED_PROXIES'] ?? [];
  if ($confia && in_array($remote, (array) $confia, true)) {
    $fwd = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
    if ($fwd) {
      $primeiro = trim(explode(',', $fwd)[0]);
      if (filter_var($primeiro, FILTER_VALIDATE_IP)) return $primeiro;
    }
  }
  return $remote;
}

function audit(string $action, ?string $email = null, ?string $detail = null): void {
  try {
    db()->prepare('INSERT INTO audit (email, action, detail, ip) VALUES (?,?,?,?)')
        ->execute([$email, $action, $detail, client_ip()]);
  } catch (Throwable $e) { /* auditoria nunca derruba a request */ }
}

function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }

/* Para onde o clique num produto leva (pedido do operador, 27/07/2026):
 *   ATIVO   -> a página do produto no SITE (ele quer ver a vitrine como o cliente vê);
 *   INATIVO -> o cadastro no painel da Loja Integrada (não existe página pública).
 * Sem `canonical_path` conhecido cai na LI também: melhor o admin que um link 404.
 *
 * ⚠️ O path VEM DA LI (`canonical_path` no webhook, campo `url` na API) e **não pode ser
 * construído a partir do `apelido`** — medido em 27/07 que os dois divergem e o apelido dá
 * 404: apelido '/jaqueta-cristo-black-20' vs url real '/jaqueta-cristo-black-2-0'; apelido
 * '/camiseta-street-jesus-is-king-caramelo' vs url '/camiseta-street-jesus-is-king'. Também
 * não existe forma por id (`/produto/<id>`, `/produto/<id>.html`, `/<id>` → todos 404).
 *
 * Regra em UM lugar porque dois endpoints (produtos.php e loja_vendas.php) e duas páginas
 * (Loja e Gestão) mostram produto. Não reimplementar no chamador. */
const LOJA_SITE_URL = 'https://www.coletivoemaus.com';   // SEM www o site não carrega (operador, 2026-07-06)
const LI_PAINEL_URL = 'https://app.lojaintegrada.com.br/painel';

function produto_link(?int $id, ?string $canonical_path, $ativo): ?string {
  $path = trim((string)$canonical_path);
  if ($ativo && $path !== '') {
    return LOJA_SITE_URL . (str_starts_with($path, '/') ? $path : '/' . $path);
  }
  return $id ? LI_PAINEL_URL . '/catalogo/produto/' . $id . '/editar' : null;
}
