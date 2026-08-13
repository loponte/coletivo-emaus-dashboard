# Plano 225: o estoque ao vivo da Loja Integrada para de demorar

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/api/loja_proxy.php web/inc/loja_client.php web/app-gestao.js`
> Se algum arquivo mudou, compare com "Estado atual" antes de prosseguir.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (cache de dado ao vivo — servir estoque velho engana quem confere)
- **Depends on**: none
- **Category**: perf
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

Pedido do operador (2026-08-12): *"o site, nos lugares que abre o estoque ou
carrega ao vivo da LI, algumas coisas estão demorando muito para carregar,
precisamos de mais agilidade"*.

A causa está medida no código, e são três somadas:

**1. N+1 em duas camadas.** Expandir o estoque de **um** produto dispara
`1 + 2N` requisições, onde N é o número de variações (tamanhos):

```
produtoPorSku(sku)              → 1 chamada  (produto/?sku=…)
fetchVariacoes(pai)
  ├─ para cada filho: produto/<id>          → N chamadas
  └─ para cada filho: produto_estoque/<id>  → N chamadas
```

Uma peça com 7 tamanhos = **15 chamadas** à API da Loja Integrada para abrir
uma linha. As duas camadas são sequenciais entre si (o segundo `Promise.all` só
começa quando o primeiro termina), então são **3 idas e voltas em série**, cada
uma esperando a mais lenta do lote.

**2. Zero cache, em toda a pilha.**
- `web/app-gestao.js:70` — `fetch(..., { cache: 'no-store' })`
- `web/api/loja_proxy.php:6` — `header('Cache-Control: no-store')`

Reabrir o mesmo produto, ou abrir dois produtos que compartilham variação,
refaz tudo. Há um cache em memória (`TRAF_VARS`), mas ele morre ao trocar de
aba.

**3. Timeout de 30 s por chamada, sem timeout de conexão.**
`web/inc/loja_client.php:22`:
```php
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
```
Não há `CURLOPT_CONNECTTIMEOUT`. Se a LI ficar lenta, cada uma das 15 chamadas
pode segurar até 30 s, e o navegador ainda enfileira (limite de ~6 conexões
por host).

Este plano ataca as três, na ordem de melhor retorno: **cache primeiro**
(resolve a repetição), depois **timeouts** (limita o pior caso), depois
**reduzir chamadas** (só se ainda for preciso).

## ⚠️ A decisão de desenho que você precisa entender antes

Cachear estoque é delicado: **estoque velho com cara de atual faz alguém vender
o que não tem**. Duas coisas tornam isso aceitável aqui:

1. **A janela é curta.** O TTL proposto é de **60–120 segundos** — o suficiente
   para matar a repetição de cliques numa mesma sessão de conferência, longe de
   "dado do dia anterior".

2. **O número já é declaradamente defasado em outro lugar da tela.** A coluna
   Estoque das tabelas vem de `produtos.estoque_quantidade`, que é *"estoque na
   última edição do catálogo"* — o webhook de produto **não dispara por venda**
   (provado em 2026-08-03: 7 dias e 97 pedidos sem uma escrita de produto).
   O caminho ao vivo (`produto_estoque/`) é justamente o que dá o número
   **atual**; um cache de 60 s o mantém atual o bastante para conferência.

🔴 **O que NÃO fazer**: cachear a **escrita** (`loja_write.php`), ou servir do
cache depois de o operador alterar estoque. Se houver escrita, **invalide**.

## Estado atual

### 1. O proxy — `web/api/loja_proxy.php` (34 linhas, arquivo inteiro)

```php
require_once __DIR__ . '/../inc/bootstrap.php';
require_once __DIR__ . '/../inc/loja_client.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$u = current_user();
if (!$u) { http_response_code(401); exit('{"ok":false,"error":"auth"}'); }
if (!role_can($u['role'], 'loja')) { http_response_code(403); exit('{"ok":false,"error":"forbidden"}'); }

$ALLOW = ['produto', 'produto_estoque', 'produto_preco', 'marca', 'categoria'];
$path = ltrim((string) ($_GET['path'] ?? ''), '/');
if (strpos($path, '..') !== false) { http_response_code(400); exit('{"ok":false,"error":"path inválido"}'); }
$res  = strtok($path, '/');
if (!in_array($res, $ALLOW, true)) { http_response_code(400); exit('{"ok":false,"error":"recurso não permitido"}'); }

$qs = $_GET; unset($qs['path']);
$full = $path . ($qs ? ('?' . http_build_query($qs)) : '');
[$st, $j] = loja_get($full);
http_response_code($st === 200 ? 200 : 502);
echo json_encode(['ok' => $st === 200, 'status' => $st, 'data' => $j], JSON_UNESCAPED_UNICODE);
```

🔴 **A whitelist `$ALLOW` e as duas checagens de papel são segurança, não
otimização.** O comentário das linhas 12-21 explica que `pedido` foi removido
de propósito (plano 174) porque o proxy devolve JSON cru sem recorte de campo.
**Não mexa nisso.** O cache entra *depois* das checagens, nunca antes.

### 2. O cliente HTTP — `web/inc/loja_client.php:17-26`

```php
function loja_get(string $path): array {
  $h = loja_auth_header();
  if ($h === '') return [0, null];
  $url = LOJA_BASE . '/' . ltrim($path, '/');
  …
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
    CURLOPT_HTTPHEADER => ['Authorization: ' . $h, 'Accept: application/json']]);
```

### 3. O N+1 no front — `web/app-gestao.js:158-170`

```js
async function fetchVariacoes(parentObj) {
  const uris = (parentObj && parentObj.filhos) || [];
  const res = await Promise.all(uris.map((uri) => {
    const id = String(uri).split('/').filter(Boolean).pop();
    return lojaProxy('produto/' + id).then((j) => (j && j.data) || null).catch(() => null);
  }));
  // estoque ao vivo de cada filho (produto_estoque/<id>)
  const withStock = await Promise.all(res.filter(Boolean).map(async (o) => {
    const e = await lojaProxy('produto_estoque/' + o.id).then((j) => (j && j.data) || null).catch(() => null);
    return { ...o, _qtd: e ? qtdDe(e) : qtdDe(o) };
  }));
  return withStock;
}
```

E o `lojaProxy`, linha 69-72:
```js
async function lojaProxy(path) {
  const r = await fetch('api/loja_proxy.php?path=' + encodeURIComponent(path), { cache: 'no-store' });
  return r.json();
}
```

Chamadores de `lojaProxy` em `web/app-gestao.js`: linhas 80, 162, 166, 1226,
1306, 1368.

### 4. Onde o cache pode morar

**A hospedagem é HostGator, com SFTP e sem shell SSH.** Não conte com Redis,
memcached, nem que APCu esteja habilitado. **Use cache em arquivo**, num
diretório já existente e gravável.

Descubra o diretório certo lendo a config — há `DATA_DIR` e `PRIV_DIR` no
`painel-config.php` (veja o exemplo em `deploy/test-clientes-publico.sh`, que
monta um config sintético). Use um subdiretório dedicado, ex.:
`PRIV_DIR . '/cache-loja/'`.

⚠️ O cache **não pode** ir para dentro de `web/` servido publicamente — o JSON
tem dado de catálogo e, dependendo do recurso, preço. Use `PRIV_DIR`.

### Convenções deste repositório

- **PHP sem framework.** Escrita de arquivo atômica: escreva em `.tmp` e
  `rename()` — há precedente neste repo (`collector/` usa esse padrão,
  ver `test_history_atomico.py`).
- **Comentários em português** explicando o *porquê*.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/loja_proxy.php` | sem erro |
| Sintaxe PHP | `php -l web/inc/loja_client.php` | sem erro |
| Sintaxe JS | `node --check web/app-gestao.js` | exit 0 |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |

⚠️ **Verificação no navegador é OBRIGATÓRIA**, e aqui ela é a única forma de
medir o ganho: use a aba **Network** do DevTools.

## Escopo

**In scope**:
- `web/api/loja_proxy.php` — cache de leitura
- `web/inc/loja_client.php` — `CURLOPT_CONNECTTIMEOUT` e revisão do `TIMEOUT`
- `web/app-gestao.js` — só se o Passo 4 mostrar que ainda é preciso
- `deploy/test-loja-proxy-cache.sh` — **criar**

**Out of scope** (NÃO toque):
- A whitelist `$ALLOW` e as checagens de papel do proxy — são segurança
  (plano 174). O cache entra **depois** delas.
- `web/api/loja_write.php` — escrita nunca é cacheada.
- A coluna Estoque das tabelas, que vem do sqlite — outro caminho, outro
  problema (o webhook de produto não dispara por venda). **Não** tente
  "consertar" aquele número aqui.
- `collector/` — o snapshot é gerado fora, não entra nesta conta.

## Git workflow

- Branch: `advisor/225-perf-estoque-ao-vivo`
- Conventional commits em português.
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: medir ANTES (sem isso não há como provar ganho)

1. `php -S 127.0.0.1:8080 -t web`
2. Abra a Gestão → Tráfego×Vendas → a tabela de produtos → expanda **um**
   produto com várias variações, com a aba **Network** aberta.
3. Anote:
   - **quantas** requisições a `loja_proxy.php` foram feitas
   - o **tempo total** até o estoque aparecer
4. **Repita a expansão do mesmo produto** (feche e abra) e anote de novo.

Guarde esses 4 números. Eles vão para a descrição do PR.

⚠️ Se o ambiente local não tiver credencial da LI configurada, as chamadas vão
falhar — nesse caso **conte as requisições** e o tempo até o erro; a contagem
é o que importa para provar o N+1.

### Passo 2: cache de leitura no proxy

Em `web/api/loja_proxy.php`, **depois** das checagens de auth/papel/whitelist e
**antes** do `loja_get()`:

```php
/* Plano 225: cache curto de LEITURA. O front expande estoque por variação e dispara
   1 + 2N chamadas por produto (7 tamanhos = 15) — reabrir a mesma linha refazia tudo.
   TTL curto de propósito: estoque velho com cara de atual faz vender o que não tem.
   Só GET, só recurso da whitelist, e a chave inclui o path COMPLETO com querystring. */
```

Requisitos:

- **Chave**: `sha1($full)` — o path já normalizado, com querystring. Nunca use
  entrada crua como nome de arquivo.
- **TTL por recurso**, não único:
  - `produto_estoque` → **60 s** (é o número volátil)
  - `produto`, `produto_preco` → **300 s**
  - `marca`, `categoria` → **3600 s** (quase estáticos)
- **Só cacheia resposta com `$st === 200`.** Erro e 502 nunca entram no cache —
  senão uma falha momentânea gruda por minutos.
- **Escrita atômica**: `file_put_contents($tmp, …)` + `rename($tmp, $final)`.
  Sem isso, duas requisições simultâneas podem deixar arquivo pela metade.
- **Falha do cache não pode derrubar a resposta**: se não conseguir ler ou
  escrever (permissão, disco), siga direto para a API. O cache é otimização,
  não dependência.
- Acrescente um cabeçalho de diagnóstico: `X-Cache: HIT|MISS`. É como você vai
  provar no Passo 5 que funcionou.
- **Limpeza**: apague arquivos expirados de forma barata (ex.: ao gravar, com
  1 em N de chance, varra e remova os vencidos). Não deixe o diretório crescer
  sem limite.

⚠️ **Mantenha `Cache-Control: no-store` no cabeçalho HTTP.** O cache é do
servidor, não do navegador — assim o operador que aperta F5 realmente força a
releitura, e o dado não fica preso em cache de proxy intermediário.

**Verify**:
```bash
php -l web/api/loja_proxy.php
```
→ sem erro.

### Passo 3: timeouts que falham rápido

Em `web/inc/loja_client.php`, na `loja_get()` (linha 22), acrescente:

```php
    CURLOPT_CONNECTTIMEOUT => 5,   // plano 225: LI fora do ar não pode segurar a tela 30s
    CURLOPT_TIMEOUT => 12,         // era 30 — leitura de 1 produto não leva 30s; se levar, é falha
```

⚠️ **Mexa só na `loja_get()`** (leitura). A função de escrita (linha ~35) fica
com o timeout de 30 s: abortar uma escrita pela metade é pior que esperar.

**Verify**: `php -l web/inc/loja_client.php` → sem erro; e confirme que a
função de escrita continua com 30:
```bash
grep -c "CURLOPT_TIMEOUT => 30" web/inc/loja_client.php   # → 1 (só a de escrita)
```

### Passo 4: medir DEPOIS e decidir se o front precisa mudar

Repita a medição do Passo 1.

**Esperado**: a **segunda** expansão do mesmo produto cai para perto de zero
chamadas à LI (todas `X-Cache: HIT`), e o tempo despenca.

Só se a **primeira** expansão ainda estiver lenta, ataque o N+1 em
`fetchVariacoes` (`web/app-gestao.js:158-170`):

- As duas camadas são sequenciais. Se a API da LI devolver quantidade dentro de
  `produto/<id>` (o código já tem `qtdDe(o)` como fallback, linha 167 — o que
  sugere que às vezes vem), dá para **pular a segunda camada** quando o dado já
  veio, buscando `produto_estoque` **só** para os filhos em que faltou.
- **Não** paralelize mais do que já está: `Promise.all` já dispara em paralelo,
  e o navegador limita a ~6 conexões por host — disparar mais só enfileira.

**Verify**: números do antes e do depois anotados, com a contagem de requisições.

### Passo 5: teste do cache

Crie `deploy/test-loja-proxy-cache.sh` no molde dos outros scripts de
`deploy/`. Como o teste não pode depender da API real da LI, monte-o para
provar o **comportamento do cache**, não a integração:

| Caso | Espera |
|---|---|
| 2ª chamada idêntica dentro do TTL | `X-Cache: HIT` |
| chamada após o TTL expirar | `X-Cache: MISS` |
| paths diferentes | chaves diferentes (um não serve o outro) |
| resposta não-200 | **não** vira cache (a seguinte é MISS) |
| sem sessão | **401**, e nada é gravado no cache |
| papel sem permissão | **403**, e nada é gravado |
| recurso fora da whitelist | **400**, e nada é gravado |

⚠️ Os três últimos são os importantes: provam que o cache entrou **depois** das
checagens de segurança e não virou um jeito de burlá-las.

**Verify**: `bash deploy/test-loja-proxy-cache.sh` → todos "ok", sem "FALHA"

### Passo 6: verificar no navegador (obrigatório)

1. `php -S 127.0.0.1:8080 -t web`
2. Com a aba **Network** aberta:
   - [ ] Expandir um produto carrega o estoque por tamanho normalmente.
   - [ ] Fechar e reabrir o **mesmo** produto responde na hora, com
         `X-Cache: HIT` nas respostas.
   - [ ] Esperar mais que o TTL (60 s) e reabrir volta a dar `MISS` — o dado
         **não** fica preso.
   - [ ] Alterar estoque pela tela (se seu papel permitir) e reabrir mostra o
         **valor novo**, não o cacheado. ← se falhar, veja STOP conditions
   - [ ] Com a LI indisponível (ex.: credencial errada), a tela mostra erro em
         **poucos segundos**, não em 30.
3. Console (F12): **nenhum erro**.

**Verify**: os 5 checkboxes, console limpo.

## Test plan

**Teste a escrever**: `deploy/test-loja-proxy-cache.sh` (Passo 5), 7 casos. Os
três de segurança (401/403/400 sem gravar cache) são obrigatórios.

Rede de segurança:
```bash
bash deploy/test-loja-vendas.sh
```
→ sem "FALHA".

## Done criteria

- [ ] `php -l web/api/loja_proxy.php` e `php -l web/inc/loja_client.php` → sem erro
- [ ] `node --check web/app-gestao.js` → exit 0
- [ ] `bash deploy/test-loja-proxy-cache.sh` → sem "FALHA", 7 casos
- [ ] `grep -c "CURLOPT_CONNECTTIMEOUT" web/inc/loja_client.php` → **1**
- [ ] `grep -c "CURLOPT_TIMEOUT => 30" web/inc/loja_client.php` → **1**
      (só a escrita; a leitura baixou)
- [ ] `grep -c "Cache-Control: no-store" web/api/loja_proxy.php` → **1**
      (o cabeçalho HTTP continua; o cache é do servidor)
- [ ] A whitelist e as checagens de papel do proxy estão **intactas**:
      `grep -c "role_can" web/api/loja_proxy.php` → **1**, e `$ALLOW` inalterado
- [ ] Nenhum arquivo de cache dentro de `web/` servido publicamente
- [ ] Medições antes/depois anotadas (nº de requisições e tempo, 1ª e 2ª aberturas)
- [ ] Os 5 checkboxes do Passo 6 confirmados, console sem erro
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte se:

- Alterar estoque e reabrir mostrar o valor **antigo** — o cache está servindo
  dado obsoleto depois de escrita, que é o cenário que faz vender o que não
  existe. Invalide no caminho de escrita antes de continuar.
- Você precisar mexer na whitelist `$ALLOW` ou nas checagens de papel.
- O diretório de cache não for gravável e você se vir tentado a apontá-lo para
  dentro de `web/`.
- Depois do cache, a **primeira** abertura continuar demorando mais de ~5 s com
  a LI saudável — aí o problema é outro; reporte os números medidos.

## Maintenance notes

- **O TTL é a alavanca de risco.** 60 s foi escolhido para estoque porque é o
  número volátil. Se alguém aumentar, aumenta junto a chance de mostrar peça
  que já foi vendida.
- **Este plano não conserta a coluna Estoque das tabelas** — aquela vem do
  sqlite (`produtos.estoque_quantidade`), é "estoque na última edição do
  catálogo" e não desconta venda, porque o webhook de produto só dispara em
  edição. São dois caminhos diferentes; não os confunda ao debugar
  "o estoque está errado".
- **O que revisar no PR**: (1) que o cache está depois das checagens de
  segurança; (2) que resposta não-200 não vira cache; (3) que a escrita
  continua com timeout de 30 s; (4) os números de antes e depois.
- **Deferido**: cache no front (`TRAF_VARS` já cobre a sessão da aba) e
  pré-carregamento de estoque. Faça só se a medição pedir.
