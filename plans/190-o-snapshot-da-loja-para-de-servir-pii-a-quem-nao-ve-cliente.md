# Plano 190: O snapshot da loja para de servir PII a quem não vê cliente

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/api/data.php web/app-gestao.js web/inc/roles.php`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P0
- **Esforço**: S
- **Risco**: LOW — medido: nenhuma tela viva lê os blocos que serão podados
- **Depende de**: nenhum
- **Categoria**: security
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

`api/data.php?f=loja` devolve o arquivo `web/data/loja.json` **inteiro**, para
qualquer papel que tenha `ACCESS['loja']`. Esse arquivo carrega, medido em
2026-08-06:

| Bloco | Conteúdo | Peso | % do arquivo |
|---|---|---|---|
| `pedidos` | 1.206 pedidos com `cliente_nome`, `email`, `cep`, `cidade`, `estado`, `rastreamento` | 992,7 KB | **61,4%** |
| `clientes` | 1.102 clientes com `nome_completo` e `total_gasto` | 261,6 KB | **16,2%** |
| `clientes_inativos` | 30 idem | 7,3 KB | 0,5% |
| `produtos_index` | catálogo, sem PII | 306,9 KB | 19,0% |
| resto | janelas, estoque, preços, texto de IA | ~48 KB | 2,9% |

O papel **`social`** está em `ACCESS['loja']` (`web/inc/roles.php:22`) mas **não**
está em `GESTAO_SUB['clientes']` (`web/inc/roles.php:46`). Ou seja: o painel
bloqueia esse papel na aba de clientes e em `api/clientes.php:18` — e depois
entrega, num único GET, nome, e-mail e CEP de 1.206 pedidos.

É a mesma fronteira que o plano 174 fechou em `api/loja_proxy.php` (que removeu
`pedido` da whitelist exatamente por isto). Ficou aberta pelo canal do snapshot.

**E há uma segunda descoberta que torna o conserto barato**: nenhuma tela viva lê
esses blocos. Verificado com `grep -o "LOJA\.[a-z_]*" web/app-gestao.js | sort -u`,
que devolve **apenas**:

```
LOJA.produtos_index
LOJA.produtos_index_fonte
```

Os blocos `pedidos`/`clientes`/`clientes_inativos` só eram lidos por
`web/app-loja.js`, da página `loja.php` — **APOSENTADA** do menu
(`web/inc/roles.php:93`). Ou seja: podá-los da resposta não tira nada de ninguém,
e ainda derruba o payload de 1,6 MB para ~350 KB em toda abertura da Gestão.

## Estado atual

### O único gate — `web/api/data.php:10-17`

```php
$f   = preg_replace('/[^a-z0-9_]/', '', strtolower($_GET['f'] ?? ''));
$res = DATA_FILES[$f] ?? null;
if (!$res || !role_can($u['role'], $res)) {
  http_response_code(403); header('Content-Type: application/json'); exit('{"error":"forbidden"}');
}
if ($f === 'ga4' && !gestao_sub_can($u['role'], 'ga4')) {
  http_response_code(403); header('Content-Type: application/json'); exit('{"error":"forbidden"}');
}
```

Repare que o padrão de sub-permissão **já existe** neste arquivo, para `ga4`.
Este plano acrescenta o equivalente para os blocos de cliente de `loja`.

### O envio cru — `web/api/data.php:25-28`

```php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, max-age=0');
header('X-Snapshot-Mtime: ' . (string) filemtime($path));
readfile($path);
```

`readfile` manda o arquivo byte a byte. É rápido, mas não permite recorte — por
isso o passo 2 troca por decode + poda + encode **só no caso `loja`**.

### Os papéis — `web/inc/roles.php:22` e `:46`

```php
  'loja'     => ['admin', 'analitico', 'loja', 'social', 'vendedor'],  // leitura (proxy) — social usa no drill-down; vendedor usa no mirror de estoque (Produtos)
```
```php
const GESTAO_SUB = [
  'clientes' => ['admin', 'analitico', 'loja', 'vendedor'],
```

`social` está no primeiro e não no segundo. É exatamente a lacuna.

### Quem consome — `web/app-gestao.js:177-181`

```js
  try {
    const r = await fetch('api/data.php?f=loja', { cache: 'no-store' });
    if (r.ok) { LOJA = await r.json(); LOJA_MTIME = Number(r.headers.get('X-Snapshot-Mtime') || 0) * 1000; }
  } catch (_) {}
  await sobreporIndiceVivo();
```

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/data.php` | `No syntax errors detected` |
| Teste deste plano | `bash deploy/test-data-recorte.sh` | `TODOS OS CHECKS PASSARAM` |
| Campos usados pelo front | `grep -o "LOJA\.[a-z_]*" web/app-gestao.js \| sort -u` | só `produtos_index` e `produtos_index_fonte` |
| Testes existentes | `bash deploy/test-loja-vendas.sh && bash deploy/test-merge-clientes.sh` | passam |

## Escopo

**Em escopo**:
- `web/api/data.php`
- `deploy/test-data-recorte.sh` (criar)
- `.github/workflows/testes.yml`

**Fora de escopo**:
- `web/inc/roles.php`. Tirar `social` de `ACCESS['loja']` parece a correção
  óbvia, mas quebraria a aba Tráfego×Vendas, que ele usa e que precisa do
  `produtos_index` do mesmo arquivo. O recorte é por campo, não por arquivo.
- `collector/loja_analyze.py` — parar de **gerar** os blocos é outra decisão
  (eles são a única cópia histórica de alguns dados). Este plano só para de
  **servir**.
- `web/app-loja.js` e `web/loja.php` — página aposentada.
- Os outros arquivos de `DATA_FILES` (`dashboard`, `ads`, `ga4`).

## Git

- Branch: `advisor/190-recorte-pii-no-snapshot`
- Mensagem: `Plano 190: o snapshot da loja para de servir PII a quem nao ve cliente`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: confirmar que ninguém usa os blocos

Antes de podar, prove que a poda é segura:

```bash
grep -o "LOJA\.[a-z_]*" web/app-gestao.js | sort -u
grep -rn "\.pedidos\b\|\.clientes\b\|clientes_inativos" web/app-gestao.js web/app-metas.js web/app-organico.js web/app-anuncios.js web/app-studio.js
```

**Esperado**: o primeiro devolve só `LOJA.produtos_index` e
`LOJA.produtos_index_fonte`. O segundo **não** devolve nenhuma linha que leia
esses campos a partir da variável `LOJA`.

Se aparecer algum uso que não seja de `web/app-loja.js`, **PARE e reporte** — o
recorte precisaria ser por papel, e não poda geral.

### Passo 2: podar no envio

Em `web/api/data.php`, substitua as quatro linhas finais (25-28) por:

```php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, max-age=0');
header('X-Snapshot-Mtime: ' . (string) filemtime($path));

/* Plano 190 — o snapshot da loja carrega PII que NENHUMA tela viva lê.
 *
 * `loja.json` tem `pedidos[]` com nome, e-mail e CEP por pedido (1.206 registros,
 * 61% do arquivo) e `clientes[]` com nome e total gasto (16%). O único consumidor
 * vivo é app-gestao.js, e ele lê exclusivamente `produtos_index` — medido com
 * `grep -o "LOJA\.[a-z_]*"`. Os blocos de cliente só eram lidos por app-loja.js, da
 * página loja.php, APOSENTADA do menu desde o plano 028 (ver inc/roles.php:93).
 *
 * O gate de papel deste arquivo é ACCESS['loja'], que inclui `social` — um papel que
 * api/clientes.php:18 BLOQUEIA via gestao_sub_can(...,'clientes'). Servir o arquivo
 * inteiro contornava essa fronteira pelo canal do snapshot. Mesmo buraco que o plano
 * 174 fechou em api/loja_proxy.php, pela outra porta.
 *
 * A poda é para TODOS os papéis, não só para `social`: quem precisa de pedido e
 * cliente usa api/clientes.php, que filtra, pagina e checa a sub-permissão. Um segundo
 * caminho para o mesmo dado é como esta divergência nasceu.
 *
 * Bônus medido: o payload cai de 1,6 MB para ~350 KB em toda abertura da Gestão. */
if ($f === 'loja') {
  $j = json_decode((string) file_get_contents($path), true);
  if (!is_array($j)) { http_response_code(500); exit('{"error":"snapshot ilegivel"}'); }
  foreach (['pedidos', 'clientes', 'clientes_inativos'] as $bloco) unset($j[$bloco]);
  $j['_recorte'] = 'pedidos/clientes removidos — use api/clientes.php (plano 190)';
  echo json_encode($j, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}
readfile($path);
```

> `JSON_UNESCAPED_UNICODE` importa: sem ele, os acentos dos nomes de produto
> viram `\uXXXX` e o payload cresce. `JSON_UNESCAPED_SLASHES` mantém as URLs de
> imagem legíveis.

**Verifique**: `php -l web/api/data.php` → `No syntax errors detected`

### Passo 3: escrever o teste

Crie `deploy/test-data-recorte.sh`, modelado em `deploy/test-loja-vendas.sh`.
Aqui a fixture é um `loja.json` sintético no `DATA_DIR`, não um sqlite.

O JSON de teste precisa ter os três blocos podados **e** `produtos_index`, com
uma marca reconhecível em cada um (ex.: um e-mail `pii@teste.invalido`).

Checks obrigatórios:

| Check | Esperado |
|---|---|
| `GET api/data.php?f=loja` sem sessão | 401 |
| com sessão (qualquer papel de `ACCESS['loja']`) | 200 |
| a resposta **não** contém `pii@teste.invalido` | **o check central** |
| a resposta **não** contém as chaves `pedidos`, `clientes`, `clientes_inativos` | |
| a resposta **contém** `produtos_index` com os itens da fixture | a Gestão não pode quebrar |
| a resposta contém `estoque` e `windows` | blocos sem PII seguem servidos |
| `GET ?f=dashboard` | continua vindo cru, sem poda |
| `loja.json` corrompido (não-JSON) | 500, e **não** despeja o arquivo |

Prova por mutação:

```bash
# PROVA POR MUTAÇÃO (à mão, fora do CI):
#   comente o bloco `if ($f === 'loja')` em web/api/data.php.
#   O check "a resposta nao contem pii@teste.invalido" TEM de falhar.
# Se ficar verde, o teste está lendo a resposta errada.
```

**Verifique**: `bash deploy/test-data-recorte.sh` → `TODOS OS CHECKS PASSARAM`
**Verifique a mutação**: aplique, confirme a falha, desfaça.

### Passo 4: pôr no CI

Em `.github/workflows/testes.yml`, no step dos testes shell, acrescente:
```
          bash deploy/test-data-recorte.sh
```

**Verifique**: `grep -c "test-data-recorte.sh" .github/workflows/testes.yml` → `1`

### Passo 5: conferir a Gestão no navegador

```bash
php -S localhost:8100 -t web
# abra http://localhost:8100/gestao.php?tab=trafego  e  ?tab=produtos
```

As duas abas precisam carregar normalmente. A de Tráfego×Vendas é a que o papel
`social` usa e a que depende do `produtos_index` — se ela quebrar, a poda pegou
um bloco a mais.

**Verifique**: nenhum erro no console do navegador (F12 → Console).

## Plano de teste

- **Arquivo novo**: `deploy/test-data-recorte.sh` com os 8 checks do passo 3.
- **Padrão**: `deploy/test-loja-vendas.sh` (montagem de config + `php -S` + sessão).
- **O caso que define o plano**: a ausência do e-mail marcado na resposta. Um
  teste que só confira as chaves passaria se o e-mail estivesse aninhado em
  outro bloco.

## Critérios de pronto

- [ ] `php -l web/api/data.php` → sem erro
- [ ] `bash deploy/test-data-recorte.sh` → TODOS OS CHECKS PASSARAM
- [ ] A mutação do passo 3 derruba o check do e-mail (testado e desfeito)
- [ ] `grep -c "test-data-recorte.sh" .github/workflows/testes.yml` → 1
- [ ] `git status` mostra só `web/api/data.php`, o teste novo e o workflow
- [ ] `web/inc/roles.php` **não** foi modificado
- [ ] As abas Tráfego×Vendas e Produtos carregam no navegador (passo 5)
- [ ] Linha do 190 atualizada em `plans/README.md`

## Condições de PARADA

- O passo 1 revelar algum consumo de `LOJA.pedidos` ou `LOJA.clientes` fora de
  `web/app-loja.js`. A poda geral quebraria essa tela — reporte antes de mudar.
- A aba Tráfego×Vendas ficar vazia depois da mudança.
- `json_decode` devolver `null` com o `loja.json` real (arquivo de 2,1 MB): pode
  ser limite de memória do PHP. Meça com
  `php -r 'var_dump(is_array(json_decode(file_get_contents("web/data/loja.json"), true)));'`
  → tem de imprimir `bool(true)`. Se der `false`, **PARE** — a saída seria
  streaming, não poda em memória, e isso muda o plano.

## Notas de manutenção

- **O que revisar no PR**: que a poda vale para todos os papéis (não só `social`)
  e que `produtos_index` continua no payload.
- **Por que não tirar `social` de `ACCESS['loja']`**: ele precisa do
  `produtos_index` para a aba Tráfego×Vendas. Permissão por arquivo é grossa
  demais quando um arquivo mistura catálogo e PII — a lição é essa, e vale para
  o próximo `DATA_FILES` que alguém acrescentar.
- **Dívida registrada**: `collector/loja_analyze.py` continua **gerando** os
  blocos, e `web/data/loja.json` continua no disco do servidor com a PII dentro
  (ele é gitignored, e o `.htaccess` bloqueia `^data/` ao acesso direto — quem
  serve é este endpoint). Parar de gerar é decisão separada: hoje esse arquivo é
  a única cópia histórica de alguns campos.
- **Se alguém precisar de pedido no front**: o caminho é `api/clientes.php`, que
  já filtra, pagina e checa `gestao_sub_can`. Não reabra este.
