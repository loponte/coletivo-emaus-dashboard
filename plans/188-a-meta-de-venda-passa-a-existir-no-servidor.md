# Plano 188: A meta de venda passa a existir no servidor, mês a mês

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/app-metas.js web/api/metas.php web/inc/db.php`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: M
- **Risco**: MED — cria tabela nova no banco de produção e muda a origem de um
  número que o operador olha todo dia
- **Depende de**: nenhum. Convive com o plano 187 (aquele muda a aparência do
  cartão, este muda de onde vem o valor).
- **Categoria**: bug
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

Na reunião de 2026-08-06 o operador perguntou, procurando na tela:

> — "E as metas de venda, onde que tá?"
> — (do outro lado) "A meta de venda... só um segundo..."

Ele não achou porque, na prática, **ela não existe como dado**. Hoje:

1. A "meta anual" é um `<input>` cujo valor é gravado em
   **`localStorage`** (`web/app-metas.js:21`) — ou seja, **no navegador de quem
   digitou**. Quem abre o painel em outro computador, ou no celular, vê outra
   meta. Duas pessoas olhando a mesma página veem alvos diferentes e nenhuma das
   duas sabe disso.
2. Quando ninguém digitou nada, o alvo é **derivado**: a receita paga dos últimos
   12 meses (`web/api/metas.php:174-176`). Isso é uma régua histórica, não uma
   meta — ele não a definiu, e ela muda sozinha a cada dia.
3. Não existe meta **por mês**. Tudo sai de `anual ÷ 12`
   (`web/app-metas.js:99`), então dezembro e janeiro recebem o mesmo alvo — numa
   loja em que o próprio painel avisa, dois blocos abaixo, que *"Out/Nov/Dez são
   os meses fortes; Jan/Fev os mais fracos"* (`web/app-metas.js:130`).

**Decisão do operador (2026-08-06), já tomada**: meta gravada no **servidor**,
**por mês**, igual para todo mundo.

Depois deste plano, "onde está a meta de venda?" tem resposta: numa tabela, com
quem alterou e quando, e a mesma para todos os dispositivos.

## Estado atual

Arquivos relevantes:

- `web/app-metas.js` — a página Metas. As metas de dia/semana/mês são derivadas
  de uma única meta anual.
- `web/api/metas.php` — devolve os números do banco de pedidos (somente leitura).
- `web/inc/db.php` — o `db_migrate()` que cria as tabelas do `app.sqlite`
  (banco do painel: usuários, fichas, auditoria). É onde a tabela nova entra.
- `web/api/users.php` — o exemplar de endpoint de **escrita** deste repo.

### A meta que mora no navegador — `web/app-metas.js:21` e `:32-34`

```js
const METAS_KEY = 'emaus-meta-anual';   // override manual da meta anual (localStorage) — MESMA chave da aba antiga
```

```js
const metaAnualBase = () => (METAS_DATA ? (METAS_DATA.meta_anual_base || 0) : 0);
function metaAnualOverride() { const v = parseFloat(localStorage.getItem(METAS_KEY) || ''); return (isFinite(v) && v > 0) ? v : null; }
const metaAnual = () => (metaAnualOverride() ?? metaAnualBase());
```

### A divisão por 12 — `web/app-metas.js:97-99`

```js
  const diasMes = rz.dias_no_mes || 30, diaMes = rz.dia_do_mes || 1;
  const anual = metaAnual();
  const mMes = anual / 12, mSem = mMes / METAS_SEM_MES, mDia = mMes / diasMes;
```

### A base derivada — `web/api/metas.php:174-176`

```php
// --- base da meta anual: receita paga dos últimos 12 meses ---
$mb = $pdo->query("SELECT SUM(valor_total) AS receita, COUNT(*) AS pedidos FROM pedidos WHERE $PAGA AND data_criacao >= date('now','-3 hours','-12 months')")->fetch();
$meta_anual_base = (float)$mb['receita'];
```

### O exemplar de tabela nova — `web/inc/db.php:151-157`

```php
  $pdo->exec("CREATE TABLE IF NOT EXISTS relatorios_meta (
    slug       TEXT PRIMARY KEY,
    titulo     TEXT,
    apagado    INTEGER NOT NULL DEFAULT 0,
    por        TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )");
```

Siga essa forma: `CREATE TABLE IF NOT EXISTS`, coluna `por` com o e-mail de quem
mexeu, `updated_at` com default.

### O exemplar de endpoint de escrita — `web/api/users.php:1-24`

```php
/* api/users.php — CRUD de usuários (somente admin, com CSRF nas mutações). */
require_once __DIR__ . '/../inc/bootstrap.php';

$me = current_user();
if (!$me)                         json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!role_can($me['role'], 'admin')) json_out(['ok' => false, 'message' => 'Apenas administradores.'], 403);
(...)
if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok' => false], 405);

$b = body_json();
if (!csrf_check($b['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);
```

**Copie esse formato exatamente**: sessão → papel → método → CSRF → ação.

### Dois bancos diferentes — não confunda

- `app.sqlite` (via `db()`, `web/inc/db.php`) — banco do PAINEL: usuários,
  fichas, auditoria. **É aqui que a meta vai.** Fica em `PRIV_DIR`, acima do
  docroot.
- `clientes.sqlite` (via `clientes_db()`, `web/inc/clientes_db.php`) — espelho da
  Loja Integrada: pedidos, produtos, clientes. É reescrito por webhook e
  publicado pelo `deploy/deploy-clientes-db.sh`. **NÃO ponha a meta aqui** — ela
  seria sobrescrita numa republicação do espelho.

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/metas_config.php && php -l web/inc/db.php && php -l web/api/metas.php` | sem erro |
| Sintaxe JS | `node --check web/app-metas.js` | exit 0 |
| Teste deste plano | `bash deploy/test-metas-config.sh` | `TODOS OS CHECKS PASSARAM` |
| Testes existentes | `bash deploy/test-loja-vendas.sh && bash deploy/test-merge-clientes.sh` | passam |

## Escopo

**Em escopo**:
- `web/inc/db.php` — tabela `metas_venda`
- `web/api/metas_config.php` — criar (leitura + escrita da meta)
- `web/api/metas.php` — devolver as metas cadastradas junto do resto
- `web/app-metas.js` — consumir do servidor; UI de edição
- `deploy/test-metas-config.sh` — criar
- `.github/workflows/testes.yml`

**Fora de escopo**:
- `clientes.sqlite` e tudo em `web/inc/clientes_db.php`.
- A aparência do cartão de meta — é o plano 187.
- `METAS_SEM_MES` (4.345 semanas por mês) e a pró-rata do selo. Continuam como
  estão; só a origem do valor mensal muda.
- Meta por produto, por vendedor ou por canal. Não foi pedido.

## Git

- Branch: `advisor/188-meta-no-servidor`
- Mensagem: `Plano 188: a meta de venda passa a existir no servidor, mes a mes`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: a tabela

Em `web/inc/db.php`, dentro de `db_migrate()`, logo depois do bloco
`relatorios_meta` (linha ~157), acrescente:

```php
  /* Plano 188 — a meta de venda, que até aqui morava no localStorage do navegador
     de quem digitou (app-metas.js:21). Duas pessoas viam alvos diferentes na mesma
     página e nenhuma sabia. Reunião de 2026-08-06: o operador procurou "as metas de
     venda" na tela e não achou — porque não existiam como dado.

     Por MÊS, e não uma anual dividida por 12: a própria página avisa que
     "Out/Nov/Dez são os meses fortes; Jan/Fev os mais fracos" (app-metas.js:130),
     e um alvo achatado torna o selo "atrasado" de janeiro uma informação falsa.

     Mora no app.sqlite (banco do painel), NUNCA no clientes.sqlite: aquele é
     espelho da Loja Integrada, republicado inteiro pelo deploy-clientes-db.sh —
     a meta seria apagada numa republicação. */
  $pdo->exec("CREATE TABLE IF NOT EXISTS metas_venda (
    ano_mes    TEXT PRIMARY KEY,          -- 'YYYY-MM'
    valor      REAL NOT NULL,             -- meta de faturamento do mês, em R$
    por        TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )");
```

**Verifique**: `php -l web/inc/db.php` → sem erro

### Passo 2: o endpoint

Crie `web/api/metas_config.php`, copiando a forma de `web/api/users.php`:

```php
<?php
/* api/metas_config.php — a meta de venda POR MÊS (plano 188).
   GET                                     → { ok, metas: {'YYYY-MM': valor, ...} }
   POST {action:'save', csrf, ano_mes, valor}   → grava (admin)
   POST {action:'delete', csrf, ano_mes}        → apaga a meta daquele mês (admin)

   LEITURA: papel `metas` (admin/analitico/loja) — o mesmo público de api/metas.php,
   porque quem vê o painel de metas precisa ver o alvo.
   ESCRITA: só admin, com CSRF. Definir alvo de faturamento é decisão do dono, não
   operação de quem consulta.

   Mora no app.sqlite (db()), não no clientes.sqlite — ver a nota em inc/db.php. */
require_once __DIR__ . '/../inc/bootstrap.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$me = current_user();
if (!$me) json_out(['ok' => false, 'message' => 'Sessão expirada.'], 401);
if (!role_can($me['role'], 'metas')) json_out(['ok' => false, 'message' => 'Sem permissão.'], 403);

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
  $metas = [];
  foreach (db()->query("SELECT ano_mes, valor, por, updated_at FROM metas_venda ORDER BY ano_mes") as $r) {
    $metas[$r['ano_mes']] = ['valor' => (float)$r['valor'], 'por' => $r['por'], 'em' => $r['updated_at']];
  }
  json_out(['ok' => true, 'metas' => $metas]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_out(['ok' => false], 405);
if (!role_can($me['role'], 'admin')) json_out(['ok' => false, 'message' => 'Apenas administradores definem meta.'], 403);

$b = body_json();
if (!csrf_check($b['csrf'] ?? '')) json_out(['ok' => false, 'message' => 'Token inválido. Recarregue a página.'], 403);

/* 'YYYY-MM' validado por formato E por mês real: '2026-13' casaria numa regex frouxa
   e viraria uma linha que nenhuma tela consegue mostrar. Mesmo cuidado que
   api/metas.php:53-57 tem com as datas do período. */
$anoMes = (string)($b['ano_mes'] ?? '');
if (!preg_match('/^(\d{4})-(0[1-9]|1[0-2])$/', $anoMes)) {
  json_out(['ok' => false, 'message' => 'Mês inválido (use AAAA-MM).'], 422);
}
$action = $b['action'] ?? '';

if ($action === 'delete') {
  db()->prepare('DELETE FROM metas_venda WHERE ano_mes = ?')->execute([$anoMes]);
  audit('meta_venda_apagada', $me['email'], $anoMes);
  json_out(['ok' => true]);
}

if ($action === 'save') {
  $valor = (float)($b['valor'] ?? 0);
  if (!is_finite($valor) || $valor <= 0) json_out(['ok' => false, 'message' => 'Valor precisa ser maior que zero.'], 422);
  db()->prepare("INSERT INTO metas_venda (ano_mes, valor, por, updated_at) VALUES (?,?,?, datetime('now'))
                 ON CONFLICT(ano_mes) DO UPDATE SET valor=excluded.valor, por=excluded.por, updated_at=datetime('now')")
      ->execute([$anoMes, $valor, $me['email']]);
  audit('meta_venda_definida', $me['email'], "$anoMes = $valor");
  json_out(['ok' => true]);
}

json_out(['ok' => false, 'message' => 'Ação desconhecida.'], 400);
```

**Verifique**: `php -l web/api/metas_config.php` → sem erro

### Passo 3: `api/metas.php` devolve as metas cadastradas

O front já faz um fetch de `api/metas.php` no boot. Em vez de um segundo
round-trip só para ler a meta, devolva-a junto.

Em `web/api/metas.php`, antes do `json_out` final (linha ~178), acrescente:

```php
/* Plano 188 — as metas cadastradas vêm junto para a página não precisar de um
   segundo fetch antes de desenhar o primeiro cartão. Elas vivem no app.sqlite
   (db()), não no banco de pedidos deste arquivo — por isso a chamada separada. */
$metas_cadastradas = [];
try {
  foreach (db()->query("SELECT ano_mes, valor FROM metas_venda") as $r) {
    $metas_cadastradas[$r['ano_mes']] = (float)$r['valor'];
  }
} catch (Throwable $e) {
  // Tabela ainda não migrada (deploy do PHP antes do db_migrate rodar): a página
  // cai na base derivada em vez de quebrar. Mesmo espírito do 'awaiting' acima.
  $metas_cadastradas = [];
}
```

e acrescente ao array do `json_out`:

```php
  'metas_cadastradas' => $metas_cadastradas,
```

**Verifique**: `php -l web/api/metas.php` → sem erro

### Passo 4: o front usa a meta do mês

Em `web/app-metas.js`:

**4a.** Substitua o bloco de origem da meta (linhas 21, 32-34) por:

```js
/* Plano 188: a meta passou a morar no servidor, por mês (api/metas_config.php).
   O localStorage continua sendo LIDO por uma razão só: quem já tinha digitado uma
   meta no navegador não pode ver o alvo mudar sozinho no dia do deploy. Ele vira
   sugestão na caixa de importação (passo 4c) e some assim que a meta do mês for
   gravada no servidor. Não escreva mais nele. */
const METAS_KEY = 'emaus-meta-anual';   // legado — só leitura, para a importação

const metaAnualBase = () => (METAS_DATA ? (METAS_DATA.meta_anual_base || 0) : 0);
function metaLegadoLocal() { const v = parseFloat(localStorage.getItem(METAS_KEY) || ''); return (isFinite(v) && v > 0) ? v : null; }

/* Chave 'YYYY-MM' do mês corrente em horário local. NUNCA use toISOString() aqui:
   ele devolve UTC e, entre 21h e meia-noite BRT, viraria o mês seguinte no último
   dia do mês. É a mesma pegadinha documentada em `dmy` (app-shared.js:44). */
function mesCorrente() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/* A meta do MÊS, com degrau explícito de origem:
     1. meta cadastrada para este mês  -> o que o operador definiu
     2. base derivada / 12             -> régua histórica, marcada como tal na tela
   Nunca invente um terceiro caminho silencioso: a tela precisa dizer qual dos dois
   está mostrando (é o que faltava e fez o operador procurar "as metas de venda"). */
function metaDoMes() {
  const cad = (METAS_DATA && METAS_DATA.metas_cadastradas) || {};
  const m = cad[mesCorrente()];
  if (m > 0) return { valor: m, origem: 'cadastrada' };
  return { valor: metaAnualBase() / 12, origem: 'derivada' };
}
```

**4b.** Em `drawMetas()` (linha 95), troque a derivação:

```js
  const alvo = metaDoMes();
  const mMes = alvo.valor, mSem = mMes / METAS_SEM_MES, mDia = mMes / diasMes;
```

e remova as referências a `metaAnual()`/`metaAnualOverride()` que sobrarem
(`grep -n "metaAnual" web/app-metas.js` para achar todas — inclusive em
`drawGraficos()`, se houver).

O bloco "Como a meta se divide" passa a partir do mês, não do ano:

```js
      <p class="text-lg text-slate-300">Meta do mês ${brl(mMes)} ÷ ${METAS_SEM_MES} = <strong class="text-white font-semibold">${brl(mSem)}/semana</strong> · ÷ ${diasMes} dias = <strong class="text-white font-semibold">${brl(mDia)}/dia</strong>.</p>
```

> Se o plano 187 já rodou, este parágrafo já está em `text-lg`. Mantenha.

**4c.** Substitua a caixa do input de meta anual (linhas 110-117) por uma de meta
**do mês**, que só aparece inteira para admin:

- Campo `<input type="number">` com a meta do mês corrente.
- Botão "Salvar meta deste mês" → `POST api/metas_config.php` com
  `{action:'save', csrf: window.__CSRF, ano_mes: mesCorrente(), valor}`.
- Um seletor de mês, para definir a meta de meses futuros sem esperar chegar.
- Quando `metaDoMes().origem === 'derivada'`, uma linha explicando:
  `Nenhuma meta definida para <mês>. Usando a média dos últimos 12 meses (R$ X/mês) como referência.`
- Quando `metaLegadoLocal()` existir **e** não houver meta cadastrada para o mês,
  um botão: `Importar a meta que estava salva neste navegador (R$ Y/ano → R$ Y÷12/mês)`.
  Ao clicar, grava no servidor e chama `localStorage.removeItem(METAS_KEY)`.
- Para quem não é admin (`window.__ROLE !== 'admin'`), mostre só o valor e a
  origem, sem campo nem botão — o backend já recusa, mas botão que sempre falha
  é armadilha.

O CSRF vem de `window.__CSRF`, injetado por `nav_script($me)` — veja o uso em
`web/app-gestao.js:69`:

```js
  return fetch('api/loja_write.php', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, csrf: window.__CSRF }) })
```

Depois de salvar com sucesso, recarregue `api/metas.php` e chame `drawMetas()` —
não atualize só a variável local, senão os gráficos ficam com o alvo velho.

**Verifique**: `node --check web/app-metas.js` → exit 0
**Verifique**: `grep -c "localStorage.setItem" web/app-metas.js` → `0` (nada mais
escreve no navegador)

### Passo 5: escrever o teste

Crie `deploy/test-metas-config.sh`, modelado em `deploy/test-loja-vendas.sh`
(mesma montagem de config, `php -S` e forja de sessão — mas aqui você precisa de
sessões de **dois papéis**, admin e loja, para provar a fronteira de escrita).

Checks obrigatórios:

| O quê | Esperado |
|---|---|
| `GET` sem sessão | 401 |
| `GET` com sessão de papel `loja` | 200, devolve `metas` |
| `POST save` com papel `loja` | **403** (só admin define meta) |
| `POST save` sem CSRF válido | **403** |
| `POST` com `ano_mes: '2026-13'` | **422** |
| `POST` com `valor: 0` ou negativo | **422** |
| `POST save` válido, como admin | 200, e o `GET` seguinte devolve o valor |
| `POST save` duas vezes no mesmo mês | o segundo valor vence (o `ON CONFLICT`), e existe **1** linha, não 2 |
| `POST delete` | 200, e o mês some do `GET` |
| `GET api/metas.php` | traz `metas_cadastradas` com o mês gravado |

Prova por mutação:

```bash
# PROVA POR MUTAÇÃO (à mão, fora do CI):
#  1) remova a linha `if (!role_can($me['role'], 'admin'))` do POST:
#     o check "POST save com papel loja -> 403" TEM de falhar.
#  2) troque o ON CONFLICT por um INSERT simples:
#     o check "salvar 2x deixa 1 linha" TEM de falhar (viria erro de PK ou 2 linhas).
# Se ficarem verdes, o teste não está exercitando o endpoint.
```

**Verifique**: `bash deploy/test-metas-config.sh` → `TODOS OS CHECKS PASSARAM`
**Verifique as duas mutações**: aplique, confirme a falha, desfaça.

### Passo 6: pôr no CI

Em `.github/workflows/testes.yml`, no step dos testes shell, acrescente:
```
          bash deploy/test-metas-config.sh
```

**Verifique**: `grep -c "test-metas-config.sh" .github/workflows/testes.yml` → `1`

### Passo 7: o que dizer ao operador

No corpo do PR (ou na mensagem final), escreva literalmente:

> A meta de venda agora é cadastrada **por mês**, na própria página Metas, e vale
> para todo mundo. Enquanto nenhum mês for cadastrado, o painel segue mostrando a
> média dos últimos 12 meses **e diz na tela** que é referência, não meta.
> Se você já tinha digitado uma meta anual naquele navegador, aparece um botão
> para importá-la.
> **Só admin define meta.** Quem tem papel analítico ou loja vê o alvo, não muda.

## Plano de teste

- **Arquivo novo**: `deploy/test-metas-config.sh`, com os 10 checks do passo 5.
- **Padrão**: `deploy/test-loja-vendas.sh` (montagem) + `web/api/users.php`
  (fronteira de papel e CSRF, que é o que o teste precisa provar).
- **O caso que mais importa**: `POST` com papel `loja` tem de dar 403. É a
  diferença entre "quem consulta" e "quem define alvo", e é o tipo de fronteira
  que este repo já teve de consertar (plano 174).

## Critérios de pronto

- [ ] `php -l` limpo em `web/api/metas_config.php`, `web/inc/db.php`, `web/api/metas.php`
- [ ] `node --check web/app-metas.js` → exit 0
- [ ] `grep -c "localStorage.setItem" web/app-metas.js` → `0`
- [ ] `grep -rn "metaAnualOverride" web/` → nenhum resultado
- [ ] `bash deploy/test-metas-config.sh` → TODOS OS CHECKS PASSARAM
- [ ] As duas mutações do passo 5 derrubam os checks (testado e desfeito)
- [ ] `grep -c "test-metas-config.sh" .github/workflows/testes.yml` → 1
- [ ] `grep -c "metas_venda" web/inc/clientes_db.php` → `0` (a tabela **não** foi
      parar no banco de pedidos)
- [ ] Testado no navegador: sem meta cadastrada a tela diz "usando a média dos
      últimos 12 meses"; depois de cadastrar, mostra o valor definido
- [ ] Linha do 188 atualizada em `plans/README.md`

## Condições de PARADA

- A tabela `metas_venda` aparecer em `clientes.sqlite`. Ela seria apagada na
  próxima republicação do espelho da loja (`deploy/deploy-clientes-db.sh`). Se
  isso acontecer, PARE — o dado do operador seria perdido em silêncio.
- `window.__CSRF` estiver indefinido em `metas.php`. Confira se
  `nav_script($me)` é chamado nessa página (`web/metas.php:119`). Sem CSRF, todo
  POST volta 403 e a tela fica quebrada sem explicação.
- O `GET api/metas.php` passar a devolver 500 depois do passo 3. É sinal de que
  `db()` não está disponível ali — o `try/catch` deveria cobrir, então investigue
  em vez de remover o bloco.
- Você descobrir que já existe outra tela **escrevendo** em `emaus-meta-anual`.
  Rode `grep -rn "emaus-meta-anual" web/`.

  > ⚠️ **Já verificado pelo revisor em 2026-08-06 — não é PARADA.** O grep devolve
  > DUAS ocorrências: `web/app-metas.js` (o consumidor real) e
  > `web/app-gestao.js:206`, que está **dentro de um comentário** explicando por
  > que Metas saiu da Gestão no plano 159 — *"NÃO recrie aqui — seriam duas telas
  > com o mesmo localStorage de meta anual"*. Comentário não é consumidor.
  > **Deixe esse comentário como está**: ele continua verdadeiro e é justamente o
  > aviso que impede alguém de recriar a duplicação.
  >
  > A PARADA vale só se aparecer `localStorage.setItem('emaus-meta-anual'...)` ou
  > `localStorage.getItem(...)` em CÓDIGO fora de `app-metas.js`. Confira com:
  > `grep -rn "emaus-meta-anual" web/ | grep -v "^\S*:[0-9]*: *[/*]"`

## Notas de manutenção

- **O que revisar no PR**: (1) que a escrita exige admin **no servidor**, não só
  no front; (2) que `mesCorrente()` não usa `toISOString()` — a virada de mês em
  horário BRT é o bug clássico desta base; (3) que a tabela foi para o
  `app.sqlite`.
- **Migração em produção**: `db_migrate()` roda quando `db()` é chamado. A tabela
  nasce vazia, e a página cai na base derivada até alguém cadastrar — não há
  janela de erro. Nenhum passo manual no servidor.
- **Deixado de fora de propósito**: meta anual como conceito. Se o operador quiser
  "distribuir R$ X ao longo do ano", isso é uma tela de rateio que grava 12 linhas
  em `metas_venda` — construir em cima desta tabela, não em vez dela.
- **A meta do dia e da semana** continuam derivadas da meta do mês (÷ dias e ÷
  4.345). Se um dia ele quiser meta por semana cadastrada, a tabela precisa de
  outra granularidade — o `ano_mes` como PK é a decisão que teria de mudar.
