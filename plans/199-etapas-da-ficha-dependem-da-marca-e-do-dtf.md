# Plano 199: as etapas de produção passam a depender da ficha (marca + DTF)

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/app-ficha.js web/app-shared.js web/api/ficha.php web/api/op.php web/api/producao.php web/inc/bootstrap.php`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1
- **Esforço**: M
- **Risco**: MED (mexe na regra que decide se uma ficha está concluída)
- **Depende de**: nenhum — este plano é a FUNDAÇÃO dos planos 200, 201 e 202
- **Categoria**: tech-debt + feature
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

O operador pediu duas mudanças que, na superfície, parecem independentes:

1. Ficha da marca **Walk** não termina no Estoque. Ela termina em **Envio**, e antes
   do Envio existe **Pedido finalizado** ("já está pronto, só falta enviar"). A ficha
   Walk só vira *concluída* quando o Envio for marcado. Ficha **Emaús** continua
   exatamente como está hoje: termina no Estoque.
2. Quando a ficha está marcada como **DTF**, a etapa "Estamparia" passa a se chamar
   **DTF** na tela. Quando é FOTOLITO (ou nenhum dos dois), continua "Estamparia".

As duas são a MESMA pergunta: *"quais etapas esta ficha tem, e com que nome?"*. Hoje
essa pergunta não existe no código — existe uma lista fixa de 5 etapas **copiada em 7
arquivos**, e a regra de "concluída" **copiada em 3**. Implementar as duas mudanças
sem antes criar essa pergunta significaria editar 7 cópias duas vezes, e é a receita
para o defeito que o próprio repositório já documenta em `web/api/op.php:261`:

> ⚠️ REGRA TRIPLICADA: este mesmo cálculo existe em api/ficha.php (ações 'processo' e
> 'etapa_meta') e em api/op.php. Mudar um sem os outros quebra em SILÊNCIO.

Este plano cria a fonte única (uma função no PHP, uma no JS), converte a aba Produção
da ficha para usá-la, e passa a expor `brand` e `dtf` na listagem da API — que hoje
**não devolve nenhum dos dois**, e sem eles a tela não tem como saber que ficha é Walk.

Este plano **não** mexe na tela do QR (plano 200), nem na data de envio (plano 201),
nem no kanban do Painel (plano 202). Ele entrega a fundação e um consumidor só.

## Estado atual

### A lista de etapas, copiada em 7 lugares

| # | Arquivo | Símbolo | O que é |
|---|---------|---------|---------|
| 1 | `web/app-ficha.js:9` | `ETAPAS` | 5 tuplas `[chave, rótulo, ícone]` — a timeline da aba Produção |
| 2 | `web/api/ficha.php:13` | `FICHA_ETAPAS` | 5 strings — valida `action=processo` e `action=etapa_meta` |
| 3 | `web/api/op.php:11` | `OP_ETAPAS` | 5 strings — valida o bipe do QR |
| 4 | `web/op.php:114` | `SETORES` | 5 tuplas — os botões da tela pública do QR |
| 5 | `web/api/producao.php:8` | `PROD_ETAPAS` | 5 strings — relatórios e kanban |
| 6 | `web/app-painel.js:11-13` | `PAN_ETAPAS`/`PAN_LABEL`/`PAN_COR` | 5 — kanban e gráficos |
| 7 | `web/app-gestao.js:1141-1142` | `PROC_LABEL`/`PROC_COR` | 5 — **CÓDIGO MORTO**, ver abaixo |

**O #7 é inalcançável.** `web/app-gestao.js:13-15` documenta:

```
// 'processos' saiu em 2026-07-21: virou a página "Processos" (painel.php). Fora desta
// lista, ?tab=processos cai na aba padrão — o renderProcessos continua no arquivo,
// só inalcançável. Reativar: devolver 'processos' aqui E em roles.php (GESTAO_SUB/GESTAO_TABS).
```

E `web/inc/roles.php:54` confirma: `'processos' => []` (nenhum papel). **Não edite
`app-gestao.js` neste plano** — está fora de escopo de propósito.

### `web/app-ficha.js:7-15` — a lista da timeline

```js
// ---- aba Produção: etapas canônicas do acompanhamento (Plano 053). Mudou aqui,
// muda também em FICHA_ETAPAS (api/ficha.php) — os dois lados precisam bater. ----
const ETAPAS = [
  ['corte',      'Corte',      'scissors'],
  ['estamparia', 'Estamparia', 'stamp'],
  ['costura',    'Costura',    'pen-tool'],
  ['arremate',   'Arremate',   'sparkles'],
  ['estoque',    'Estoque',    'package'],
];
```

`ETAPAS` é usado em `prodCard()` (`web/app-ficha.js:676-739`) — nos pontos 678, 680,
683, 696, 711, 716, 718, 734 — e em `toggleEtapa()` (818, 827) e `openEtapaModal()`
(917) e no modal de ajuste (938).

### `web/app-ficha.js:802-828` — o status otimista DIVERGE do servidor (bug pré-existente)

```js
async function toggleEtapa(id, etapa) {
  const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;
  const was = !!f.processo?.[etapa]?.done;
  const done = !was;
  ...
  f.status = ETAPAS.every(([k]) => f.processo[k]?.done) ? 'concluida' : 'aberta';
  ...
    const d = await srv('POST', 'api/ficha.php', { action: 'processo', id, etapa, done });
    ...
    f.processo = d.processo; f.status = d.status;
```

O otimista exige **as 5 etapas** para dizer "concluida"; o servidor (abaixo) exige
**só o estoque**. A divergência é mascarada porque a resposta do servidor sobrescreve
`f.status` logo em seguida — mas entre o clique e a resposta a tela mostra o status
errado. Este plano corrige isso de graça ao usar a mesma função dos dois lados.

### `web/api/ficha.php:11-13` e a regra de conclusão, copiada 2× no mesmo arquivo

```php
// Plano 053: etapas canônicas do acompanhamento de produção. Mudou aqui, muda
// também em ETAPAS (app-ficha.js) — os dois lados precisam bater.
const FICHA_ETAPAS = ['corte', 'estamparia', 'costura', 'arremate', 'estoque'];
```

Em `web/api/ficha.php:173-177` (ação `processo`) e **de novo** em `web/api/ficha.php:223-227`
(ação `etapa_meta`), palavra por palavra:

```php
  // Decisão do operador (2026-07-21): CHEGOU NO ESTOQUE = concluída. Antes exigia as 5
  // etapas marcadas — e a coluna Estoque do kanban vivia vazia, porque a ficha virava
  // concluída e sumia do mapa no mesmo instante. Reversível: desmarcar o estoque reabre.
  // ⚠️ REGRA TRIPLICADA: este mesmo cálculo existe em api/ficha.php (ações 'processo' e
  // 'etapa_meta') e em api/op.php. Mudar um sem os outros quebra em SILÊNCIO.
  $status = !empty($p['estoque']['done']) ? 'concluida' : 'aberta';
```

A terceira cópia está em `web/api/op.php:258-263`.

### `web/api/ficha.php:42-64` — a listagem NÃO devolve `brand` nem `dtf`

```php
if ($method === 'GET' && ($_GET['action'] ?? '') === 'list') {
  $limit    = max(0, (int)($_GET['limit'] ?? 0));
  $limitSql = $limit > 0 ? " LIMIT $limit" : '';
  try {
    // json_extract evita puxar o payload inteiro (pode ter imagens em base64) só p/ mostrar a data de entrega.
    $rows = db()->query("SELECT id, cliente, nome, ref, created_by, updated_at, prioridade, processo, status,
      json_extract(payload, '\$.vals.data_entrega') AS data_entrega
      FROM fichas ORDER BY updated_at DESC$limitSql")->fetchAll();
  } catch (PDOException $e) {
    // json1 indisponível neste SQLite — decodifica o payload no PHP (Plano 053).
    $rows = db()->query("SELECT id, cliente, nome, ref, created_by, updated_at, prioridade, processo, status, payload
      FROM fichas ORDER BY updated_at DESC$limitSql")->fetchAll();
    foreach ($rows as &$r) {
      $payload = json_decode($r['payload'] ?: '{}', true);
      $r['data_entrega'] = $payload['vals']['data_entrega'] ?? null;
      unset($r['payload']);
    }
    unset($r);
  }
```

**Este bloco de dois caminhos (json1 e fallback PHP) é a convenção do repo para ler
campo de dentro do payload na listagem. Siga-a: o que você adicionar tem que existir
nos DOIS caminhos.** O SQLite do HostGator pode não ter a extensão json1 — se você só
mexer no `try`, em produção o campo chega `null` e a ficha Walk se comporta como Emaús,
**em silêncio**.

### Onde a marca e o DTF vivem no payload

`web/app-ficha.js:447-453`:

```js
function snapshot() {
  return JSON.parse(JSON.stringify({
    brand: STATE.brand, modelo: STATE.modelo, prioridade: STATE.prioridade,
    vals: STATE.vals, checks: STATE.checks, grade: STATE.grade,
    images: STATE.images, cores: STATE.cores,
  }));
}
```

- Marca: `payload.brand`, string `'emaus'` (padrão) ou `'walk'` — `web/app-ficha.js:103`
  define `STATE.brand = 'emaus'` como inicial.
- DTF: `payload.checks.dtf`, booleano. FOTOLITO é `payload.checks.fotolito`, um
  checkbox **independente** (`web/ficha.php:233-234`) — dá para marcar os dois, ou
  nenhum.

**Decisão já tomada, não reabra**: o rótulo é "DTF" quando `checks.dtf` é verdadeiro,
e "Estamparia" em qualquer outro caso (inclusive com os dois marcados). Os checkboxes
continuam independentes — não os transforme em botões de rádio.

### Convenções do repositório que se aplicam aqui

- **PHP**: `declare(strict_types=1)` vem de `web/inc/bootstrap.php:6`. Todo endpoint
  faz `require_once __DIR__ . '/../inc/bootstrap.php'` na primeira linha útil.
  `web/inc/bootstrap.php:44-50` já carrega `util.php`, `roles.php`, `db.php`,
  `auth.php`, `otp.php`, `mailer.php`, `google.php` — arquivo novo em `inc/` entra
  nessa lista e fica disponível em toda página e endpoint, sem require espalhado.
- **Separação por domínio em `inc/`**: o repo já separa (`roles.php`, `clientes_db.php`,
  `db.php`, `otp.php`). Um `inc/etapas.php` segue a convenção; **não** enfie as funções
  novas em `util.php` (que é o grab-bag de `json_out`/`client_ip`/`audit`).
- **JS sem build**: vanilla, sem módulos, sem bundler. `web/app-shared.js` é carregado
  ANTES de todo `app-<página>.js` em `ficha.php:402-403`, `painel.php:147-149`,
  `gestao.php:108`, `metas.php:120-121`. Função declarada lá é global para todas.
- **Comentários em português**, explicando o PORQUÊ e citando o número do plano.
  Exemplo do estilo em `web/api/op.php:25-29`.
- **Escape obrigatório** ao injetar em HTML: `esc()` no JS
  (`web/op.php:127-128`, e o `esc` de `app-shared.js`), `h()` no PHP (`web/inc/util.php:49`).

## Comandos que você vai precisar

| Objetivo | Comando | Esperado |
|----------|---------|----------|
| Sintaxe PHP | `for f in $(find web -name '*.php'); do php -l "$f" >/dev/null \|\| echo "ERRO $f"; done` | nenhuma linha "ERRO" |
| Sintaxe JS | `for f in web/*.js; do node --check "$f" \|\| echo "ERRO $f"; done` | nenhuma linha "ERRO" |
| Teste novo deste plano | `bash deploy/test-etapas-da-ficha.sh` | `OK: N/N` e exit 0 |
| Suíte shell existente | `bash deploy/test-loja-vendas.sh && bash deploy/test-merge-clientes.sh` | exit 0 nos dois |
| Servidor local | `php -S localhost:8100 -t web` | requer `.painel-config.php` (já existe no repo, gitignored) |

O gate de sintaxe acima é exatamente o que `.github/workflows/deploy.yml:38-51` roda
antes de publicar. Falhar nele = não publicar.

## Escopo

**Em escopo** (os únicos arquivos que você deve modificar):

- `web/inc/etapas.php` (**criar**)
- `web/inc/bootstrap.php` (uma linha de `require_once`)
- `web/api/ficha.php` (usar o helper; expor `brand`/`dtf` na listagem)
- `web/api/op.php` (usar o helper **só na regra de status**; a tela do QR é o plano 200)
- `web/api/producao.php` (usar o helper na regra de status e no cálculo de etapa atual)
- `web/app-shared.js` (helper JS)
- `web/app-ficha.js` (timeline da aba Produção passa a usar o helper)
- `deploy/test-etapas-da-ficha.sh` (**criar**)
- `.github/workflows/testes.yml` (registrar o teste novo — ver Passo 8)

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):

- `web/app-gestao.js` — `renderProcessos`/`PROC_LABEL`/`PROC_COR` são **código morto**
  (`app-gestao.js:13-15` + `inc/roles.php:54`). Mexer ali não muda nada na tela e
  aumenta o diff. Se algum dia `'processos'` voltar a `GES_TABS_VALIDAS`, aí sim.
- `web/op.php` e a UI da tela pública do QR — é o **plano 200**. Aqui você só toca em
  `web/api/op.php`, e só na função de status.
- `web/app-painel.js` e o kanban — é o **plano 202**.
- Qualquer campo novo de formulário (data de envio) — é o **plano 201**.
- A tabela `producao_apontamentos` — `web/inc/db.php:126-138` mostra que `etapa` é
  `TEXT NOT NULL` **sem CHECK**, então `'finalizado'` e `'envio'` entram sem migração.
  **Não crie migração de schema.**
- Migrar dados de fichas Walk já concluídas. A retrocompatibilidade é resolvida por
  leitura (Passo 1, `status_da_ficha`), não por UPDATE. **Não rode UPDATE em `fichas`.**

## Fluxo de git

- Branch: `advisor/199-etapas-da-ficha`
- Um commit por passo lógico. Estilo das mensagens, conforme `git log --oneline`:
  `plano 199: etapas passam a depender da marca e do DTF` (minúsculas, prefixo do plano).
- **NÃO** faça push nem abra PR a menos que o operador tenha mandado.
- `plans/` é gitignored neste repositório — para commitar a atualização do índice use
  `git add -f plans/README.md`.

## Passos

### Passo 1: criar `web/inc/etapas.php` com a fonte única

Crie o arquivo com exatamente estas quatro funções (o corpo é a especificação;
mantenha os nomes e as assinaturas — os planos 200, 201 e 202 chamam por eles):

```php
<?php
/* inc/etapas.php — Plano 199: quais etapas uma ficha tem, e com que nome.
   Antes desta data a lista era uma CONSTANTE de 5 etapas copiada em 7 arquivos, e a
   regra de "concluída" estava copiada em 3 (o comentário "REGRA TRIPLICADA" em
   api/op.php dizia isso em voz alta). Agora as etapas dependem da ficha:
     - a MARCA decide o fim da esteira: Emaús termina no Estoque; Walk tem
       "Pedido finalizado" e termina no Envio (decisão do operador, 2026-08-06);
     - o DTF decide só o RÓTULO da estamparia — a chave continua 'estamparia',
       porque é ela que está gravada em producao_apontamentos.etapa e no
       JSON da coluna `processo` de toda ficha já existente. Renomear a CHAVE
       apagaria o histórico; renomear o RÓTULO não custa nada. */

declare(strict_types=1);

/** true quando a ficha é da marca Walk. Payload sem `brand` = Emaús (o padrão
    histórico: app-ficha.js:103 inicializa STATE.brand = 'emaus'). */
function ficha_e_walk(array $payload): bool {
  return ($payload['brand'] ?? 'emaus') === 'walk';
}

/** Etapas da ficha, NA ORDEM, como ['chave' => 'Rótulo'].
    Emaús: corte, estamparia, costura, arremate, estoque.
    Walk:  corte, estamparia, costura, arremate, finalizado, envio. */
function etapas_da_ficha(array $payload): array {
  $e = [
    'corte'      => 'Corte',
    // DTF marcado troca só o nome. Os dois checkboxes são independentes
    // (ficha.php:233-234): com AMBOS marcados, DTF vence.
    'estamparia' => !empty($payload['checks']['dtf']) ? 'DTF' : 'Estamparia',
    'costura'    => 'Costura',
    'arremate'   => 'Arremate',
  ];
  if (ficha_e_walk($payload)) {
    $e['finalizado'] = 'Pedido finalizado';
    $e['envio']      = 'Envio';
  } else {
    $e['estoque'] = 'Estoque';
  }
  return $e;
}

/** A etapa que CONCLUI a ficha (a última da esteira). */
function etapa_final(array $payload): string {
  return ficha_e_walk($payload) ? 'envio' : 'estoque';
}

/** Status derivado do andamento. REGRA ÚNICA — antes vivia copiada em 3 lugares.
    Reversível por desenho: desmarcar a etapa final reabre a ficha.

    ⚠️ LEGADO (não remova o segundo if): ficha Walk concluída ANTES do plano 199
    tem `estoque.done` gravado e nunca vai ter `envio.done`. Sem esta linha, toda
    ficha Walk já entregue reabriria sozinha na primeira leitura — voltaria ao
    kanban e sumiria do arquivo de concluídas. É leitura tolerante de propósito;
    não existe migração de dados neste plano. */
function status_da_ficha(array $payload, array $processo): string {
  $fim = etapa_final($payload);
  if (!empty($processo[$fim]['done'])) return 'concluida';
  if ($fim === 'envio' && !empty($processo['estoque']['done'])) return 'concluida';
  return 'aberta';
}
```

Depois adicione o require em `web/inc/bootstrap.php`, logo abaixo da linha 45
(`require_once __DIR__ . '/roles.php';`), mantendo o alinhamento das existentes:

```php
require_once __DIR__ . '/etapas.php';
```

**Verifique**:
`php -l web/inc/etapas.php` → `No syntax errors detected`
`php -r 'require "web/inc/etapas.php"; var_dump(array_keys(etapas_da_ficha(["brand"=>"walk"])));'`
→ array com 6 itens, terminando em `finalizado` e `envio`
`php -r 'require "web/inc/etapas.php"; echo etapas_da_ficha(["checks"=>["dtf"=>true]])["estamparia"];'`
→ `DTF`

### Passo 2: `web/api/ficha.php` passa a usar o helper

Três edições neste arquivo:

**2a.** Substitua a constante `FICHA_ETAPAS` (linha 13) por uma validação que aceite
qualquer chave conhecida. As ações `processo` (linha 157) e `etapa_meta` (linha 190)
validam com `in_array($etapa, FICHA_ETAPAS, true)`. O problema: nesse ponto elas
ainda não leram o payload, então não sabem se a ficha é Walk.

A forma mais curta e correta: leia o payload junto do `processo` na mesma query que
já existe, e valide contra as etapas DAQUELA ficha. Em `web/api/ficha.php:159`, hoje:

```php
  $st = db()->prepare('SELECT processo FROM fichas WHERE id=?'); $st->execute([$id]); $row = $st->fetch();
```

passa a ser:

```php
  $st = db()->prepare('SELECT processo, payload FROM fichas WHERE id=?'); $st->execute([$id]); $row = $st->fetch();
```

e a validação da etapa **move para depois** de decodificar o payload:

```php
  $payload = json_decode($row['payload'] ?: '{}', true) ?: [];
  if (!isset(etapas_da_ficha($payload)[$etapa])) json_out(['ok' => false, 'message' => 'Etapa inválida.'], 422);
```

Faça o mesmo na ação `etapa_meta` (a query está em `web/api/ficha.php:192`).
Remova a constante `FICHA_ETAPAS` e o comentário de espelho das linhas 11-13,
substituindo por uma linha apontando para o helper:

```php
// Plano 199: as etapas saem de etapas_da_ficha() (inc/etapas.php) — dependem da
// marca e do DTF da própria ficha. A lista fixa que vivia aqui foi removida.
```

**2b.** Troque as DUAS cópias da regra de status (linhas 173-177 e 223-227) por:

```php
  $status = status_da_ficha($payload, $p);
```

Preserve o comentário histórico acima de cada uma, mas atualize o aviso de "REGRA
TRIPLICADA" — ela deixou de ser triplicada:

```php
  // Decisão do operador (2026-07-21): CHEGOU NO FIM DA ESTEIRA = concluída. Reversível:
  // desmarcar a etapa final reabre. Plano 199: a regra era COPIADA em 3 lugares e agora
  // mora só em status_da_ficha() (inc/etapas.php). Para a Walk o fim é 'envio'.
```

**2c.** Exponha `brand` e `dtf` na listagem (`action=list`, linhas 42-64). **Os dois
caminhos** — o `try` com `json_extract` e o `catch` que decodifica no PHP:

No `try`, acrescente às colunas selecionadas:

```sql
      json_extract(payload, '$.brand')       AS brand,
      json_extract(payload, '$.checks.dtf')  AS dtf
```

No `catch`, dentro do `foreach` que já monta `data_entrega`:

```php
      $r['brand'] = $payload['brand'] ?? null;
      $r['dtf']   = !empty($payload['checks']['dtf']) ? 1 : 0;
```

E logo depois do `foreach` que decodifica `processo` (linha 61), normalize os dois
para o mesmo formato nos dois caminhos — `json_extract` devolve `1`/`0`/`null` para
booleano e a string crua para texto:

```php
  // normaliza: json_extract devolve 1/0/null; o fallback PHP devolve bool. O front
  // precisa de um formato só. Ficha sem `brand` é Emaús (o padrão histórico).
  foreach ($rows as &$r) {
    $r['brand'] = ($r['brand'] ?? 'emaus') === 'walk' ? 'walk' : 'emaus';
    $r['dtf']   = !empty($r['dtf']);
  }
  unset($r);
```

**Verifique**:
`php -l web/api/ficha.php` → `No syntax errors detected`
`grep -c "FICHA_ETAPAS" web/api/ficha.php` → `0`
`grep -cF '$status = status_da_ficha($payload, $p);' web/api/ficha.php` → `2`
`grep -c "json_extract(payload, '\$.brand')" web/api/ficha.php` → `1`

⚠️ Repare que o critério acima usa `grep -cF` na **linha de código inteira**, não em
`"status_da_ficha"` solto. Os comentários que este plano manda colar mencionam
`status_da_ficha()` pelo nome — um `grep -c "status_da_ficha"` contaria os comentários
junto e daria 4, e "consertar" o número apagaria a explicação. Sempre que um critério
puder contar o próprio comentário, ancore no código.

### Passo 3: `web/api/op.php` — só a regra de status

**Neste plano você NÃO mexe na tela do QR nem nas etapas aceitas pelo bipe** (isso é
o plano 200). Aqui só troca a terceira cópia da regra, em `web/api/op.php:258-263`:

```php
  $status = !empty($p['estoque']['done']) ? 'concluida' : 'aberta';
```

por `status_da_ficha($payload, $p)`. O bloco `confirmar` hoje só lê `processo`
(`web/api/op.php:249`):

```php
  $st = db()->prepare('SELECT processo FROM fichas WHERE id=?'); $st->execute([$id]); $row = $st->fetch();
```

Passe a ler o payload junto (mesmo padrão do Passo 2a) e decodifique antes de calcular
o status. Atualize também o comentário "REGRA TRIPLICADA" (linhas 258-262) do mesmo
jeito que no Passo 2b.

Deixe `OP_ETAPAS` e `OP_ENCARREGADOS` **intactos** — quem os remove é o plano 200.

**Verifique**:
`php -l web/api/op.php` → `No syntax errors detected`
`grep -c "estoque'\]\['done'\]" web/api/op.php` → `0`
`grep -c "status_da_ficha" web/api/op.php` → `1`

### Passo 4: `web/api/producao.php` — status e etapa atual

Este arquivo tem `PROD_ETAPAS` (linha 8) usado em 8 lugares. Aqui a mudança é
**mínima e cirúrgica** — o kanban de 6 colunas é o plano 202. Só dois pontos:

**4a.** Em `web/api/producao.php:202-203` (dentro do `if (($_GET['resumo'] ?? '') === '1')`),
a etapa atual é calculada varrendo a lista fixa:

```php
    $etapaAtual = null;
    foreach (PROD_ETAPAS as $e) if (!empty($p[$e]['done'])) $etapaAtual = $e;
```

Troque a varredura pela lista da ficha (o `$payload` já está decodificado na linha 168):

```php
    $etapaAtual = null;
    foreach (array_keys(etapas_da_ficha($payload)) as $e) if (!empty($p[$e]['done'])) $etapaAtual = $e;
```

Faça o mesmo em `web/api/producao.php:130-131` (a lista `$ops`, fora do resumo). **Atenção**:
ali o payload NÃO é lido hoje — a query da linha 125 seleciona
`id, cliente, nome, ref, status, prioridade, processo, updated_at`. Acrescente `payload`
à lista de colunas e decodifique antes do loop. Não devolva o payload na resposta JSON
(ele pode conter imagens em base64) — use e descarte.

**4b.** Em `web/api/producao.php:183`, o timestamp da conclusão:

```php
      $tsEstoque = $p['estoque']['ts'] ?? null;
```

vira o ts da etapa final da ficha, com o mesmo fallback de legado da
`status_da_ficha()`:

```php
      // Plano 199: o fim da esteira depende da marca (Walk termina em 'envio').
      // O fallback para 'estoque' cobre a ficha Walk concluída ANTES do plano 199.
      $fim   = etapa_final($payload);
      $tsFim = $p[$fim]['ts'] ?? ($p['estoque']['ts'] ?? null);
```

e use `$tsFim` nas linhas 184 e 194. Renomeie a variável `$tsEstoque` para `$tsFim`
nesses três pontos. Na linha 189-190, `'etapa' => 'estoque'` e
`'feito' => (int)($acc[$f['id']]['estoque'] ?? 0)` passam a usar `$fim`.

**Não mexa** em `PROD_ETAPAS`, nem no `$mapa`, nem na META DO DIA (linhas 213-220)
neste plano — o plano 202 cuida disso, e ele depende deste.

**Verifique**:
`php -l web/api/producao.php` → `No syntax errors detected`
`grep -c "etapas_da_ficha\|etapa_final" web/api/producao.php` → **3 ou mais**
(2 chamadas a `etapas_da_ficha` — nas duas listas — e 1 a `etapa_final`; use "pelo
menos", porque um comentário seu que cite os nomes elevaria o número e o certo é
manter a explicação, não apagá-la para o contador bater)

### Passo 5: helper JS em `web/app-shared.js`

Adicione ao final de `web/app-shared.js` (é global: carregado antes de todo
`app-<página>.js`):

```js
// ---- Plano 199: etapas de uma ficha (espelho de inc/etapas.php). ----
// Mudou lá, muda aqui — os dois lados precisam bater. A CHAVE nunca muda com o
// DTF (é ela que está gravada em producao_apontamentos.etapa e no JSON de
// `processo`); o DTF troca só o RÓTULO.
const ETAPA_ICONE = {
  corte: 'scissors', estamparia: 'stamp', costura: 'pen-tool',
  arremate: 'sparkles', estoque: 'package',
  finalizado: 'package-check', envio: 'truck',
};

/** `f` é a ficha da listagem (api/ficha.php?action=list) ou o payload da ficha.
    Aceita as duas formas: {brand, dtf} (listagem) e {brand, checks:{dtf}} (payload).
    Devolve [[chave, rótulo, ícone], ...] na ordem da esteira. */
function etapasDaFicha(f) {
  f = f || {};
  const walk = (f.brand || 'emaus') === 'walk';
  const dtf  = f.dtf !== undefined ? !!f.dtf : !!(f.checks && f.checks.dtf);
  const base = [
    ['corte', 'Corte'],
    ['estamparia', dtf ? 'DTF' : 'Estamparia'],
    ['costura', 'Costura'],
    ['arremate', 'Arremate'],
  ];
  const fim = walk
    ? [['finalizado', 'Pedido finalizado'], ['envio', 'Envio']]
    : [['estoque', 'Estoque']];
  return base.concat(fim).map(([k, label]) => [k, label, ETAPA_ICONE[k] || 'circle']);
}

/** A etapa que conclui a ficha. Espelho de etapa_final() no PHP. */
function etapaFinalDaFicha(f) { return ((f && f.brand) || 'emaus') === 'walk' ? 'envio' : 'estoque'; }

/** Espelho de status_da_ficha(): inclui o fallback de LEGADO para a ficha Walk
    concluída antes do plano 199 (tem estoque.done, nunca vai ter envio.done). */
function statusDaFicha(f, processo) {
  const p = processo || {};
  const fim = etapaFinalDaFicha(f);
  if (p[fim] && p[fim].done) return 'concluida';
  if (fim === 'envio' && p.estoque && p.estoque.done) return 'concluida';
  return 'aberta';
}
```

**Verifique**:
`node --check web/app-shared.js` → sem saída (exit 0)
`node -e "eval(require('fs').readFileSync('web/app-shared.js','utf8').replace(/^const C = \{[\s\S]*?\};/m,'const C={};')); console.log(etapasDaFicha({brand:'walk',dtf:true}).map(e=>e[1]).join(' | '))"`
→ `Corte | DTF | Costura | Arremate | Pedido finalizado | Envio`

(Se esse `node -e` falhar por causa de outra dependência de `app-shared.js`, não
insista: o teste do Passo 7 cobre o mesmo comportamento de forma robusta. Rode o
`node --check` e siga.)

### Passo 6: a timeline da aba Produção usa o helper

Em `web/app-ficha.js`, **remova** a constante `ETAPAS` (linhas 7-15) e troque cada uso
por `etapasDaFicha(f)`, calculado UMA vez no topo de cada função que precisa dela.

Em `prodCard(f)` (linha 676), logo depois de `const proc = f.processo || {};`:

```js
  // Plano 199: as etapas dependem da ficha (Walk tem 'Pedido finalizado' + 'Envio';
  // DTF renomeia a Estamparia). `f.brand`/`f.dtf` vêm de api/ficha.php?action=list.
  const etapas = etapasDaFicha(f);
```

e troque `ETAPAS` por `etapas` nas linhas 678, 680, 683, 696, 711, 716, 718 e 734.
Note que `etapas` já vem como `[chave, rótulo, ícone]`, a mesma forma da constante
antiga — as desestruturações `([k, label], i)` continuam válidas.

Em `toggleEtapa(id, etapa)` (linha 802), as linhas 818 e 827 calculam o status
otimista com `ETAPAS.every(...)`, que **diverge do servidor** (ver "Estado atual").
Troque as DUAS por:

```js
  f.status = statusDaFicha(f, f.processo);
```

Em `openEtapaModal(id, etapa)` (linha 917), a linha:

```js
  const label = (ETAPAS.find(([k]) => k === etapa) || [null, etapa])[1];
```

vira:

```js
  const label = (etapasDaFicha(f).find(([k]) => k === etapa) || [null, etapa])[1];
```

(`f` já existe nessa função — confirme na linha 915 antes de editar.)

No modal de ajuste, `openAjusteModal(id)` (linha 933), a primeira linha do corpo já é
`const f = PROD_FICHAS.find((x) => x.id === id); if (!f) return;` — **a ficha já está
em mão, não busque de novo**. Só a linha 938 muda:

```js
  $('modal-ajuste-etapa').innerHTML = ETAPAS.map(([k, label]) => `<option value="${k}">${esc(label)}</option>`).join('');
```

vira:

```js
  $('modal-ajuste-etapa').innerHTML = etapasDaFicha(f).map(([k, label]) => `<option value="${k}">${esc(label)}</option>`).join('');
```

**Verifique**:
`node --check web/app-ficha.js` → sem saída (exit 0)
`grep -c "^const ETAPAS = \[" web/app-ficha.js` → `0`
`grep -c "\bETAPAS\b" web/app-ficha.js` → `0`
(o segundo grep pega qualquer uso esquecido — se voltar > 0, encontre e converta)

### Passo 7: teste `deploy/test-etapas-da-ficha.sh`

Crie o teste **modelado em `deploy/test-loja-vendas.sh`** — leia esse arquivo antes
de escrever; ele é o padrão do repo para teste de PHP sem framework (monta config e
sqlite sintéticos num diretório temporário, e limpa no fim).

Este teste é mais simples: as funções de `inc/etapas.php` são puras, não precisam de
banco nem de servidor. O teste deve, num único script bash que roda `php -r` (ou um
`.php` temporário que ele mesmo escreve e apaga):

1. **Emaús tem 5 etapas terminando em estoque**:
   `array_keys(etapas_da_ficha([]))` === `['corte','estamparia','costura','arremate','estoque']`
2. **Walk tem 6 etapas terminando em envio**, com `finalizado` imediatamente antes:
   `array_keys(etapas_da_ficha(['brand'=>'walk']))` termina em `['finalizado','envio']`
3. **DTF renomeia só o rótulo, nunca a chave**:
   `etapas_da_ficha(['checks'=>['dtf'=>true]])['estamparia']` === `'DTF'`
   e a chave `'estamparia'` continua existindo (`array_key_exists`)
4. **DTF + FOTOLITO juntos → DTF vence**:
   `etapas_da_ficha(['checks'=>['dtf'=>true,'fotolito'=>true]])['estamparia']` === `'DTF'`
5. **Só FOTOLITO → Estamparia**:
   `etapas_da_ficha(['checks'=>['fotolito'=>true]])['estamparia']` === `'Estamparia'`
6. **Emaús conclui no estoque**: `status_da_ficha([], ['estoque'=>['done'=>true]])` === `'concluida'`
7. **Walk NÃO conclui no arremate**:
   `status_da_ficha(['brand'=>'walk'], ['arremate'=>['done'=>true],'finalizado'=>['done'=>true]])` === `'aberta'`
8. **Walk conclui no envio**:
   `status_da_ficha(['brand'=>'walk'], ['envio'=>['done'=>true]])` === `'concluida'`
9. **LEGADO — Walk concluída antes do plano 199 continua concluída**:
   `status_da_ficha(['brand'=>'walk'], ['estoque'=>['done'=>true]])` === `'concluida'`
   *(este é o caso que impede toda ficha Walk já entregue de reabrir sozinha)*
10. **Desmarcar reabre**: `status_da_ficha(['brand'=>'walk'], ['envio'=>['done'=>false]])` === `'aberta'`

Convenções do teste, seguindo `deploy/test-loja-vendas.sh`:
- `set -euo pipefail` no topo
- cada asserção imprime `ok: <descrição>` quando passa
- ao final imprime `OK: N/N` e sai 0; qualquer falha imprime `FALHOU: <descrição>` e sai 1
- **precisa imprimir alguma coisa sempre** — o CI (`.github/workflows/testes.yml:78-82`)
  trata "saiu 0 sem imprimir nada" como falha, porque foi assim que 4 testes mudos
  passaram verde sem executar asserção nenhuma

**Verifique**:
`bash deploy/test-etapas-da-ficha.sh` → `OK: 10/10`, exit 0
**Mutação obrigatória** (o teste tem que FALHAR quando a regra quebra — teste que não
falha não prova nada): edite `web/inc/etapas.php` trocando `if ($fim === 'envio' && ...)`
por `if (false && ...)`, rode o teste de novo → tem que falhar no caso 9. **Desfaça a
edição** e confirme `OK: 10/10` outra vez.

### Passo 8: registrar o teste no CI

`.github/workflows/testes.yml:88-96` chama os testes shell **por nome**, um a um:

```yaml
      - name: Testes shell (endpoint de vendas + merge de clientes)
        run: |
          set -euo pipefail
          bash deploy/test-loja-vendas.sh
          bash deploy/test-merge-clientes.sh
```

Acrescente a linha `bash deploy/test-etapas-da-ficha.sh` e atualize o `name:` do passo
para mencioná-lo. Teste shell novo que não é registrado aqui **nunca roda no CI**.

⚠️ **NÃO** crie arquivo `collector/test_*.py` neste plano. O workflow trava o número
de testes Python em 19 (`.github/workflows/testes.yml:56-59`) e fica vermelho se
aparecer um 20º sem alguém atualizar o contador.

**Verifique**:
`grep -c "test-etapas-da-ficha.sh" .github/workflows/testes.yml` → `1`
`python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/testes.yml')); print('yaml ok')"`
→ `yaml ok` (se `yaml` não estiver instalado, pule — o gate real é o próprio CI)

### Passo 9: prova de ponta a ponta no navegador

Regra do repositório, aprendida no lote 108-119: `node --check` **não pega**
`ReferenceError`. A timeline só é exercida de verdade abrindo a página.

1. Suba `php -S localhost:8100 -t web`
2. Faça login, abra **Ficha Técnica → aba Produção**
3. Abra o acordeão de uma ficha existente (marca Emaús, que é o padrão) → devem
   aparecer **5 etapas**, terminando em Estoque, exatamente como antes
4. Crie uma ficha nova, marque **Walk** e **DTF**, salve, volte à aba Produção e abra
   o acordeão dela → devem aparecer **6 etapas**: Corte · **DTF** · Costura · Arremate ·
   Pedido finalizado · Envio
5. Nessa ficha Walk, clique no nó **Arremate** → o cabeçalho **não** pode dizer
   "entregue ✓". Clique em **Envio** → aí sim vira concluída
6. Console do navegador limpo: nenhum `ReferenceError`, nenhum `is not defined`

**Verifique**: os 6 itens acima conferem. Se o passo 4 mostrar 5 etapas, o `brand`
não está chegando na listagem → releia o Passo 2c (provavelmente só um dos dois
caminhos foi alterado).

## Plano de teste

- **Novo**: `deploy/test-etapas-da-ficha.sh`, 10 asserções listadas no Passo 7,
  cobrindo: as duas marcas, o rótulo do DTF (incluindo os dois checks marcados), a
  conclusão em cada marca, o **legado** e a reversibilidade.
- **Padrão estrutural**: `deploy/test-loja-vendas.sh`.
- **Mutação obrigatória** (Passo 7): o teste tem que ficar vermelho quando o fallback
  de legado é removido. Sem essa prova o teste é decorativo.
- **Regressão existente**: `bash deploy/test-loja-vendas.sh && bash deploy/test-merge-clientes.sh`
  continuam verdes (nenhum dos dois toca fichas, mas os dois carregam `bootstrap.php`,
  que agora dá require em `inc/etapas.php` — é a prova barata de que o require novo
  não quebrou o boot).

## Critérios de conclusão

Todos precisam valer:

- [ ] `for f in $(find web -name '*.php'); do php -l "$f" >/dev/null || echo "ERRO $f"; done` → nenhuma linha ERRO
- [ ] `for f in web/*.js; do node --check "$f" || echo "ERRO $f"; done` → nenhuma linha ERRO
- [ ] `bash deploy/test-etapas-da-ficha.sh` → `OK: 10/10`, exit 0
- [ ] A mutação do Passo 7 faz o teste falhar (verificado e desfeito)
- [ ] `bash deploy/test-loja-vendas.sh && bash deploy/test-merge-clientes.sh` → exit 0
- [ ] `grep -rn "\bFICHA_ETAPAS\b" web/` → nenhum resultado
- [ ] `grep -c "\bETAPAS\b" web/app-ficha.js` → `0`
- [ ] `grep -rn "estoque'\]\['done'\]" web/api/` → nenhum resultado
      (a única ocorrência dessa forma no repo passa a ser o fallback de legado dentro
      de `web/inc/etapas.php`, que **não** está em `web/api/`)
- [ ] `grep -rln "status_da_ficha" web/api/` → **2** arquivos: `ficha.php` e `op.php`.
      `producao.php` **não** entra: ele lê a coluna `status` já gravada, não recalcula
      (o que ele usa do helper é `etapas_da_ficha` e `etapa_final`)
- [ ] `grep -c "test-etapas-da-ficha.sh" .github/workflows/testes.yml` → `1`
- [ ] Os 6 itens do Passo 9 conferem no navegador
- [ ] `git status` não mostra arquivo modificado fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- Os trechos de "Estado atual" não baterem com o código vivo — o repo andou desde
  `28dc3f3`.
- **`grep -rn "brand" web/api/ficha.php` mostrar que a listagem JÁ devolvia `brand`
  por outro caminho** — significa que alguém mexeu nisso e o Passo 2c pode duplicar.
- Uma ficha existente ficar com `status` diferente do que tinha antes da sua mudança,
  em qualquer caso que **não** seja "ficha Walk que só tinha estoque.done" (esse é o
  caso 9 do teste, e tem que continuar `concluida`). Regressão de status é perda de
  dado visível para o operador.
- O `openAjusteModal` não tiver acesso à ficha (Passo 6) e você precisar mudar a
  assinatura da função para consegui-la — pare e reporte em vez de refatorar.
- A verificação de um passo falhar duas vezes depois de uma tentativa razoável de conserto.
- Você concluir que precisa tocar `web/op.php`, `web/app-painel.js` ou
  `web/app-gestao.js` — todos estão fora de escopo, e são planos 200/202.
- Você descobrir que a suposição **"`payload.brand` é `'walk'` para toda ficha da marca
  Walk"** é falsa (ex.: alguma ficha antiga grava a marca em outro campo).

## Notas de manutenção

- **O espelho PHP ↔ JS é deliberado**, não é descuido: o repo não tem build, então não
  existe módulo compartilhado entre as duas linguagens. `inc/etapas.php` e o bloco de
  `app-shared.js` precisam ser mudados juntos — os comentários nos dois dizem isso.
  O teste do Passo 7 cobre só o lado PHP; se o espelho JS divergir, quem pega é o
  Passo 9 (navegador). Vale considerar um teste de espelho no futuro.
- **A chave `estamparia` é permanente.** Ela está gravada em `producao_apontamentos.etapa`
  e no JSON da coluna `processo` de toda ficha já existente. Se alguém um dia propuser
  "renomear a chave para dtf", isso apaga o histórico de produção — o rótulo é o único
  que pode mudar.
- **O fallback de legado em `status_da_ficha()` não tem prazo de validade.** Ele só
  poderia sair depois de uma migração explícita que reescrevesse `estoque` → `envio`
  nas fichas Walk concluídas, e essa migração não está planejada.
- O que o revisor deve olhar com lupa no PR: (1) os DOIS caminhos do `action=list`
  foram alterados? (2) a regra de status sumiu dos 3 lugares antigos? (3) o teste
  falha mesmo quando o legado é quebrado?
- Deferido de propósito: `web/app-gestao.js` continua com a lista fixa de 5 etapas.
  É código morto hoje; se `'processos'` voltar a `GES_TABS_VALIDAS` em `roles.php`,
  aquele arquivo precisa ser convertido para `etapasDaFicha()` antes de religar.
