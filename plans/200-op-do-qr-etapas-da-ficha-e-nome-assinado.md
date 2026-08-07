# Plano 200: a tela do QR mostra as etapas DAQUELA ficha e o encarregado assina o próprio nome

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/op.php web/api/op.php`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1
- **Esforço**: M
- **Risco**: MED (é a tela que o chão de fábrica usa; ela é PÚBLICA, sem login)
- **Depende de**: `plans/199-etapas-da-ficha-dependem-da-marca-e-do-dtf.md` — **obrigatório**.
  Este plano chama `etapas_da_ficha()` e `etapa_final()`, que o 199 cria. Não comece
  antes de o 199 estar concluído e verde.
- **Categoria**: feature
- **Planejado em**: commit `28dc3f3`, 2026-08-06
- **Baseline revisado**: 2026-08-06 — parta do branch `advisor/199-etapas-da-ficha`
  (ver a nota abaixo, é obrigatória)

## ⚠️ ATUALIZAÇÃO DE BASELINE — leia antes do Passo 1

Este plano foi escrito contra `28dc3f3`. Desde então **duas coisas mudaram** e o
executor precisa saber das duas:

1. **A `main` avançou** para `13f0768` (lote de planos 184-198 mesclado). Isso não tocou
   `web/op.php` nem `web/api/op.php` — os dois arquivos deste plano seguem intactos
   em relação ao que está citado em "Estado atual".
2. **O plano 199 já foi executado e aprovado.** Ele mexeu em `web/api/op.php`. Comece
   fazendo:

   ```
   git merge --ff-only advisor/199-etapas-da-ficha
   ```

   Se esse merge falhar, PARE e reporte — sem o 199 nada neste plano funciona.

**O que o 199 já deixou pronto em `web/api/op.php`** (não refaça):

- `require`/carregamento de `inc/etapas.php` já existe (via `bootstrap.php`), então
  `etapas_da_ficha()` e `etapa_final()` já estão disponíveis aqui.
- No bloco `confirmar`, a consulta **já é** `SELECT processo, payload FROM fichas WHERE id=?`
  e `$payload` **já está decodificado** logo abaixo dela. O Passo 2a deste plano dizia
  "já será alterada pelo plano 199" — confirmado, está feita. Você só precisa
  **acrescentar a validação da etapa** depois do fetch.
- A regra de status no `confirmar` **já é** `status_da_ficha($payload, $p)`. Não mexa nela.
- O comentário das linhas 9-11 foi reescrito e agora diz que a convergência da tela do
  QR é justamente este plano 200. Atualize-o quando remover `OP_ETAPAS`/`OP_ENCARREGADOS`.

**Números de linha**: todos os citados em "Estado atual" deslocaram. **Compare o
CONTEÚDO dos trechos, nunca o número da linha** — o drift check do topo vale para
conteúdo. Se o conteúdo bater, siga.

**Dois critérios de verificação deste plano têm bug** (erro meu, descoberto ao executar
o 199) — use estes no lugar:
- Onde um `grep -c` puder contar o comentário que o plano manda colar, trate o número
  como **mínimo**, não como valor exato. **Nunca apague um comentário explicativo para
  fazer um contador bater** — se o número não fecha por causa de comentário, está certo.
- Cifrão dentro de aspas duplas no shell é expandido antes do grep ver. Para procurar
  `$.brand` e afins use `grep -F` com aspas simples.

## Por que isso importa

Duas decisões do operador (2026-08-06):

1. **A esteira da Walk é diferente.** Ao escanear o QR de uma ficha Walk, os setores
   oferecidos precisam ser Corte · Estamparia (ou DTF) · Costura · Arremate ·
   **Pedido finalizado** · **Envio** — sem Estoque. Numa ficha Emaús, nada muda.
   O "Pedido finalizado" é o sinal de *pronto, só falta enviar*; a ficha só conclui
   quando o **Envio** for marcado.
2. **Acabaram os encarregados fixos.** Hoje a tela escolhe o nome sozinha a partir do
   setor (Corte = Marcílio, Estamparia = Kelvin, …) e o servidor **rejeita com 422**
   qualquer nome que não bata com essa tabela. A equipe mudou; a partir de agora quem
   bipa **escreve o próprio nome**, e é esse nome que aparece assinado na aba Produção
   (a linha "Larissa Cardoso · 03/08" embaixo de cada etapa).

Sem a mudança 2, a mudança 1 não funciona: as etapas novas não teriam encarregado na
tabela e todo bipe de "Pedido finalizado" ou "Envio" morreria em 422.

## Estado atual

### `web/op.php` — a tela pública (sem login; a autorização é o token do QR)

Cabeçalho do arquivo, linhas 1-3:

```php
<?php /* op.php — página PÚBLICA de confirmação de etapa da OP (Plano 105).
   SEM login. Lê ?id=&t= da URL (client-side) e fala com api/op.php.
   Mesmo docroot do painel → reusa theme.css/tailwind-config.js/assets. */ ?>
```

A lista fixa de setores, `web/op.php:114`:

```js
    const SETORES = [['corte','Corte'],['estamparia','Estamparia'],['costura','Costura'],['arremate','Arremate'],['estoque','Estoque']];
```

O encarregado é escolhido **pela tela**, sem o operador digitar nada —
`web/op.php:302-309`, dentro de `pickSetor(k)`:

```js
    const nome = ENC[k] || '';
    selEnc = nome;   // auto-seleciona o responsável do setor
    $('encarregado').innerHTML = `<button type="button" class="opt-btn active" data-enc="${nome}"><i data-lucide="user" class="w-4 h-4"></i>${nome}</button>`;
    $('enc-wrap').classList.remove('hidden');
    $('encarregado').querySelector('.opt-btn').addEventListener('click', (e) => {
      selEnc = e.currentTarget.dataset.enc;
      e.currentTarget.classList.add('active'); clearMsg();
    });
```

`ENC` vem da API — `web/op.php:325` (`ENC = d.op.encarregados || {}`, linha 324).

A conferência do estoque só aparece nesse setor — `web/op.php:268-272`:

```js
    function drawConfere() {
      const box = $('confere-wrap');
      // só o Estoque confere
      if (selSetor !== 'estoque') { box.classList.add('hidden'); return; }
```

e o gatilho da prévia, `web/op.php:186-189`:

```js
      document.querySelectorAll('.qtd-inp').forEach((i) => i.addEventListener('input', () => {
        recalcTotal();
        if (selSetor === 'estoque') drawConferePrevia();   // Plano 110
      }));
```

O texto de sucesso, `web/op.php:374-376`:

```js
      $('success-sub').textContent = d.status === 'concluida'
        ? `OP concluída em ${hoje} — segue para o estoque.`
        : `Registrado em ${hoje}.`;
```

A tela desenha os botões de setor em `load()` — `web/op.php:330-336`:

```js
      $('setores').innerHTML = SETORES.map(([k, label]) => {
        const done = d.op.etapas?.[k]?.done;
        return `<button type="button" class="opt-btn" data-k="${k}" data-done="${done ? '1' : '0'}">
          <i data-lucide="${done ? 'check-circle-2' : 'circle'}" class="w-4 h-4 ${done ? 'text-emerald-400' : 'text-slate-500'}"></i>
          <span class="flex-1">${label}</span>${done ? '<span class="text-[11px] text-emerald-400">feito</span>' : ''}</button>`;
      }).join('');
```

### `web/api/op.php` — a API pública

`web/api/op.php:9-18`:

```php
// Etapas + encarregados. ESPELHO de FICHA_ETAPAS (api/ficha.php) e ETAPAS
// (app-ficha.js). Mudou etapa lá, muda aqui. (Plano 103 removeu 'entrega'.)
const OP_ETAPAS = ['corte', 'estamparia', 'costura', 'arremate', 'estoque'];
const OP_ENCARREGADOS = [
  'corte'      => 'Marcílio',
  'estamparia' => 'Kelvin',
  'costura'    => 'Edileuza',
  'arremate'   => 'Alessandra',
  'estoque'    => 'Milena',
];
```

A validação que barra o nome livre aparece **duas vezes**, em `apontar`
(`web/api/op.php:171`) e em `confirmar` (`web/api/op.php:246`):

```php
    if ($enc !== (OP_ENCARREGADOS[$etapa] ?? null)) json_out(['ok' => false, 'message' => 'Encarregado não confere com o setor.'], 422);
```

E a validação da etapa, também duas vezes (linhas 170 e 245):

```php
    if (!in_array($etapa, OP_ETAPAS, true))         json_out(['ok' => false, 'message' => 'Setor inválido.'], 422);
```

A resposta de `action=info` — `web/api/op.php:126-147`:

```php
  $proc = json_decode($f['processo'] ?: '{}', true) ?: [];
  $etapas = [];
  foreach (OP_ETAPAS as $e) {
    $etapas[$e] = ['done' => !empty($proc[$e]['done']), 'por' => $proc[$e]['por'] ?? null, 'ts' => $proc[$e]['ts'] ?? null];
  }
  ...
  json_out(['ok' => true, 'op' => [
    'cliente' => $f['cliente'], 'nome' => $f['nome'], 'ref' => $f['ref'],
    'status' => $f['status'], 'etapas' => $etapas, 'encarregados' => OP_ENCARREGADOS,
    'modelo'    => $modelo,
    'tamanhos'  => OP_SIZE_SETS[$modelo],
    'meta'      => $meta,
    'produzido' => $produzido,
    'totais'    => op_totais($produzido),
    'excedente' => op_excedente($meta, $produzido),
  ]]);
```

O `$payload` já está decodificado nessa altura (`web/api/op.php:133`) e a query da
linha 123 já traz a coluna `payload` — você **não precisa** mudar a query do `info`.

### O que o plano 199 deixou pronto para você

`web/inc/etapas.php` (carregado por `bootstrap.php`, disponível em todo endpoint):

- `etapas_da_ficha(array $payload): array` — `['chave' => 'Rótulo']` na ordem da esteira
- `etapa_final(array $payload): string` — `'estoque'` ou `'envio'`
- `status_da_ficha(array $payload, array $processo): string`
- `ficha_e_walk(array $payload): bool`

### Cache da página pública — leia antes de mudar o formato da resposta

`web/api/op.php:209-211` documenta um incidente real:

```php
    // ---- forma LEGADA: qtds:[7] por tamanho. A página do QR é PÚBLICA e sem
    //      versionamento de asset — um celular com a versão antiga em cache continua
    //      mandando este formato. Mantida para não dar 422 no chão de fábrica.
```

Ou seja: **existe celular no galpão rodando uma versão antiga de `op.php`**. Se você
remover campos da resposta de `info`, aquela tela quebra. O Passo 1 trata isso.

### Convenções que se aplicam

- Escape antes de injetar em HTML: `esc()` está definido em `web/op.php:127-128`.
  **Com nome digitado pelo operador isso deixa de ser formalidade** — passa a ser
  entrada de usuário numa página pública.
- Comentários em português explicando o PORQUÊ, citando o plano.
- Estilos da tela: as classes `.inp`, `.opt-btn`, `.btn-primary` estão em
  `web/op.php:24-33` e foram calibradas para leitura sob luz de galpão
  (`web/op.php:20-23`). Reuse-as; **não** invente estilo novo.

## Comandos que você vai precisar

| Objetivo | Comando | Esperado |
|----------|---------|----------|
| Sintaxe PHP | `php -l web/op.php && php -l web/api/op.php` | `No syntax errors detected` nos dois |
| Sintaxe JS de todos | `for f in web/*.js; do node --check "$f" \|\| echo "ERRO $f"; done` | nenhuma linha ERRO |
| Teste do plano 199 | `bash deploy/test-etapas-da-ficha.sh` | `OK: 10/10` |
| Teste novo deste plano | `bash deploy/test-op-qr.sh` | `OK: N/N`, exit 0 |
| Servidor local | `php -S localhost:8100 -t web` | requer `.painel-config.php` |

⚠️ `web/op.php` é um `.php` que contém JS dentro de uma tag `<script>`. `node --check`
**não** o valida. A sintaxe do JS dele só é provada abrindo a página (Passo 7).

## Escopo

**Em escopo**:

- `web/api/op.php`
- `web/op.php`
- `deploy/test-op-qr.sh` (**criar**)
- `.github/workflows/testes.yml` (registrar o teste novo)

**Fora de escopo** (NÃO toque):

- `web/inc/etapas.php` — é do plano 199; aqui você só **consome**. Se precisar de uma
  etapa nova ali, pare e reporte.
- `web/api/ficha.php`, `web/api/producao.php`, `web/app-ficha.js` — plano 199.
- `web/app-painel.js` e o kanban — plano 202.
- A forma **legada** `qtds:[7]` em `apontar` (`web/api/op.php:209-235`). Ela existe
  para o celular com cache velho. **Não apague**, não "limpe", não unifique.
- A tabela `producao_apontamentos` — `etapa` é `TEXT NOT NULL` sem CHECK
  (`web/inc/db.php:126-138`); `'finalizado'` e `'envio'` entram sem migração.
- O mecanismo do token HMAC (`op_token_ok`, `web/api/op.php:39-44`) — é a única
  autorização desta API. Não relaxe, não altere.

## Fluxo de git

- Branch: `advisor/200-op-do-qr`
- Commit por passo lógico; estilo: `plano 200: tela do QR usa as etapas da ficha`
- **NÃO** faça push nem abra PR a menos que o operador tenha mandado.
- `plans/` é gitignored → `git add -f plans/README.md`.

## Passos

### Passo 1: `action=info` devolve a esteira da ficha (sem quebrar o cache velho)

Em `web/api/op.php`, no bloco `action=info` (linhas 119-147):

**1a.** Monte a esteira a partir da ficha. Substitua o `foreach (OP_ETAPAS as $e)`
(linhas 127-130) por:

```php
  // Plano 200: as etapas vêm da FICHA (a Walk termina em Envio e tem "Pedido
  // finalizado"; o DTF renomeia a Estamparia). $payload é decodificado abaixo —
  // mova a decodificação para ANTES deste bloco.
  $esteira = etapas_da_ficha($payload);
  $etapas  = [];
  foreach (array_keys($esteira) as $e) {
    $etapas[$e] = ['done' => !empty($proc[$e]['done']), 'por' => $proc[$e]['por'] ?? null, 'ts' => $proc[$e]['ts'] ?? null];
  }
```

⚠️ Hoje `$payload` é decodificado na linha 133, **depois** deste ponto. Suba a linha
`$payload = json_decode($f['payload'] ?: '{}', true) ?: [];` para antes do bloco.

**1b.** Na resposta JSON, **acrescente** dois campos e **mantenha** os antigos:

```php
    'status' => $f['status'], 'etapas' => $etapas,
    // Plano 200: `esteira` é a lista ORDENADA com rótulo — é o que a tela nova usa.
    // `encarregados` continua sendo devolvido, mesmo tendo virado tabela vazia:
    // existe celular no galpão com a versão ANTIGA de op.php em cache, e ela faz
    // `ENC[k] || ''` na resposta. Removendo o campo, aquela tela quebra em silêncio.
    'esteira'      => array_map(fn($k, $v) => ['k' => $k, 'label' => $v], array_keys($esteira), $esteira),
    'etapa_final'  => etapa_final($payload),
    'encarregados' => [],
```

Ou seja: `encarregados` passa a ser `[]` (a tela nova não usa; a velha faz
`ENC[k] || ''` e cai numa string vazia, que já era o comportamento para etapa
desconhecida).

**1c.** Mate o cache daqui pra frente. No topo de `web/op.php`, antes do `<!DOCTYPE`,
o arquivo abre com `<?php /* … */ ?>`. Transforme-o em:

```php
<?php
/* op.php — página PÚBLICA de confirmação de etapa da OP (Plano 105).
   SEM login. Lê ?id=&t= da URL (client-side) e fala com api/op.php.
   Mesmo docroot do painel → reusa theme.css/tailwind-config.js/assets.

   Plano 200: no-store. Esta página não tem versionamento de asset (o JS mora
   dentro dela), e celular de galpão com a versão velha em cache já causou
   incidente — ver o comentário da "forma LEGADA" em api/op.php. */
header('Cache-Control: no-store, max-age=0');
?>
```

**Verifique**:
`php -l web/op.php && php -l web/api/op.php` → `No syntax errors detected` nos dois
`grep -c "'esteira'" web/api/op.php` → `1`
`grep -c "no-store" web/op.php` → `1`

### Passo 2: as duas validações do servidor

**2a. Etapa** — nos DOIS pontos (`apontar` linha 170 e `confirmar` linha 245),
substitua `in_array($etapa, OP_ETAPAS, true)` pela esteira da ficha. Como as duas
ações já consultam a tabela `fichas` logo depois, reordene: **leia a ficha primeiro,
valide a etapa depois**.

Em `apontar`, a consulta de existência está em `web/api/op.php:175-176`:

```php
    $st = db()->prepare('SELECT 1 FROM fichas WHERE id=?'); $st->execute([$id]);
    if (!$st->fetch()) json_out(['ok' => false, 'message' => 'OP não encontrada.'], 404);
```

passa a trazer o payload:

```php
    $st = db()->prepare('SELECT payload FROM fichas WHERE id=?'); $st->execute([$id]);
    $fr = $st->fetch();
    if (!$fr) json_out(['ok' => false, 'message' => 'OP não encontrada.'], 404);
    $payload = json_decode($fr['payload'] ?: '{}', true) ?: [];
    if (!isset(etapas_da_ficha($payload)[$etapa])) {
      // Mensagem específica de propósito: o caso mais provável é celular com a tela
      // ANTIGA em cache mandando 'estoque' numa ficha Walk. "Setor inválido" faria
      // o encarregado tentar de novo pra sempre; isto manda recarregar.
      json_out(['ok' => false, 'message' => 'Este setor não existe nesta ficha. Recarregue a página (puxe a tela para baixo) e escaneie de novo.'], 422);
    }
```

Em `confirmar`, a consulta está em `web/api/op.php:249` e já será alterada pelo plano
199 para trazer `payload` junto de `processo`. Use o `$payload` que já está lá e
aplique a mesma validação, **depois** do fetch.

**2b. Nome** — remova as duas linhas de `OP_ENCARREGADOS` e ponha, no lugar de cada uma:

```php
    // Plano 200: acabaram os encarregados fixos (decisão do operador, 2026-08-06).
    // Quem bipa escreve o próprio nome, e é ele que aparece assinado na aba Produção.
    // O nome NÃO é credencial — a autorização desta API continua sendo só o token
    // HMAC do QR (op_token_ok). Aqui a validação é de forma, para não gravar lixo.
    if (mb_strlen($enc) < 2 || mb_strlen($enc) > 60) {
      json_out(['ok' => false, 'message' => 'Escreva seu nome (2 a 60 caracteres).'], 422);
    }
```

Depois remova a constante `OP_ENCARREGADOS` inteira (linhas 12-18) e ajuste o
comentário das linhas 9-11 para apontar ao `inc/etapas.php`. Remova também
`OP_ETAPAS` se não sobrar nenhum uso — confirme com grep antes.

**Verifique**:
`php -l web/api/op.php` → `No syntax errors detected`
`grep -c "OP_ENCARREGADOS" web/api/op.php` → `0`
`grep -c "OP_ETAPAS" web/api/op.php` → `0`
`grep -c "mb_strlen(\$enc)" web/api/op.php` → `2`

### Passo 3: a tela desenha os setores da ficha

Em `web/op.php`:

**3a.** Apague a constante `SETORES` (linha 114) e a variável `ENC` (linha 108).
Crie no lugar:

```js
    let ESTEIRA = [];        // [{k, label}] — vem do servidor, depende da ficha
    let ETAPA_FINAL = 'estoque';
```

**3b.** Em `load()` (linha 321), depois de `OPDATA = d.op;`:

```js
      // Plano 200: a esteira depende da ficha (Walk tem "Pedido finalizado" + "Envio").
      // Fallback só para o caso de um servidor antigo não mandar `esteira`.
      ESTEIRA = d.op.esteira || [
        { k: 'corte', label: 'Corte' }, { k: 'estamparia', label: 'Estamparia' },
        { k: 'costura', label: 'Costura' }, { k: 'arremate', label: 'Arremate' },
        { k: 'estoque', label: 'Estoque' },
      ];
      ETAPA_FINAL = d.op.etapa_final || 'estoque';
```

Remova a linha `ENC = d.op.encarregados || {};` (linha 324).

**3c.** Troque o `SETORES.map(...)` do `$('setores').innerHTML` (linhas 330-335) por
`ESTEIRA.map(({ k, label }) => ...)`, mantendo o resto do template idêntico.
**Passe o rótulo por `esc()`** — ele agora vem do servidor:

```js
          <span class="flex-1">${esc(label)}</span>
```

**3d.** No handler de sucesso (linha 368):

```js
      const nomeSetor = SETORES.find(([k]) => k === d.etapa)?.[1] || d.etapa;
```

vira:

```js
      const nomeSetor = (ESTEIRA.find((s) => s.k === d.etapa) || {}).label || d.etapa;
```

E o texto de conclusão (linhas 374-376), que hoje diz "segue para o estoque" mesmo
numa ficha Walk:

```js
      $('success-sub').textContent = d.status === 'concluida'
        ? (ETAPA_FINAL === 'envio' ? `Pedido enviado em ${hoje} — OP concluída.` : `OP concluída em ${hoje} — segue para o estoque.`)
        : `Registrado em ${hoje}.`;
```

**Verifique**:
`grep -c "SETORES" web/op.php` → `0`
`grep -c "ESTEIRA" web/op.php` → pelo menos `4`

### Passo 4: o campo de nome

Em `web/op.php`, no bloco `#enc-wrap` (linhas 55-58), troque o container de botão por
um campo de texto sempre visível:

```html
        <div id="enc-wrap" class="space-y-2">
          <p class="text-xs font-semibold uppercase tracking-wider text-slate-500">Seu nome <span class="text-brand-red">*</span></p>
          <input id="enc-nome" class="inp" type="text" maxlength="60" autocomplete="name"
                 placeholder="quem está confirmando" aria-label="Seu nome" />
        </div>
```

Note que a classe `hidden` sai: o campo aparece desde o começo, não depende de escolher
o setor.

Em `pickSetor(k)` (linhas 291-319), **apague** o bloco das linhas 302-309 (o que monta
o botão do encarregado e faz `$('enc-wrap').classList.remove('hidden')`) e a linha
`selEnc = null;` da linha 292. A variável `selEnc` some do arquivo — o nome passa a
ser lido direto do campo no momento de confirmar.

Guarde o último nome digitado, para o mesmo encarregado não redigitar a cada peça
(ele bipa dezenas por dia). No fim do `<script>`, junto das outras inicializações
(perto da linha 381):

```js
    // Plano 200: lembra o último nome NESTE aparelho. Conveniência de chão de fábrica,
    // não identidade: qualquer um pode apagar e escrever outro.
    try { $('enc-nome').value = localStorage.getItem('op_enc_nome') || ''; } catch (_) {}
```

Em `web/op.php:341-347`, no clique de confirmar:

```js
    $('confirmar').addEventListener('click', async () => {
      if (!selSetor) return showMsg('Escolha o setor.');
      if (!selEnc)   return showMsg('Confirme o encarregado.');
```

vira:

```js
    $('confirmar').addEventListener('click', async () => {
      if (!selSetor) return showMsg('Escolha o setor.');
      const selEnc = $('enc-nome').value.trim();
      if (selEnc.length < 2) return showMsg('Escreva seu nome para confirmar.');
      try { localStorage.setItem('op_enc_nome', selEnc); } catch (_) {}
```

O resto do handler já usa `selEnc` — os dois `api('POST', …)` (linhas 351 e 358)
continuam iguais.

**Verifique**:
`grep -c "enc-nome" web/op.php` → pelo menos `4`
`grep -c "let selSetor = null, selEnc = null" web/op.php` → `0` (a declaração antiga
some; `selSetor` continua, `selEnc` vira local do handler)

### Passo 5: quantidade e conferência nas etapas novas

Decisão do operador: **"Pedido finalizado" não pede quantidade** (é só o carimbo de
que ficou pronto); **"Envio" pede quantidade e confere**, herdando o que o Estoque faz
hoje — é o último controle antes de a peça sair.

**5a.** Em `drawGrade()` (`web/op.php:148-193`), logo depois de
`if (!selSetor) { $('qtd-wrap').classList.add('hidden'); return; }`:

```js
      // Plano 200: "Pedido finalizado" é um marco, não produção — sem quantidade.
      // Lançar número aqui duplicaria o total do Arremate nos relatórios por setor.
      if (selSetor === 'finalizado') { $('qtd-wrap').classList.add('hidden'); return; }
```

**5b.** Em `drawConfere()` (linha 268-272), a conferência passa a valer para a etapa
final da ficha, qualquer que seja ela:

```js
    function drawConfere() {
      const box = $('confere-wrap');
      // só a etapa FINAL confere (Estoque na Emaús, Envio na Walk) — plano 200
      if (selSetor !== ETAPA_FINAL) { box.classList.add('hidden'); return; }
```

**5c.** O gatilho da prévia (linhas 186-189):

```js
        if (selSetor === 'estoque') drawConferePrevia();   // Plano 110
```

vira `if (selSetor === ETAPA_FINAL) drawConferePrevia();`

**5d.** `confereNumeros()` (linha 236) usa `feitoSetor('estoque')` com a string
fixa — troque por `feitoSetor(ETAPA_FINAL)`.

**5e.** O rótulo da conferência (`web/op.php:81`) diz "Conferência do estoque".
Torne-o dinâmico dentro de `drawConfere()`, antes de `pintaConfere(n)`:

```js
      const tit = $('confere-titulo');
      if (tit) tit.textContent = ETAPA_FINAL === 'envio' ? 'Conferência do envio' : 'Conferência do estoque';
```

e dê o id ao `<p>` da linha 81: `<p id="confere-titulo" class="text-xs …">`.

**Verifique**:
`grep -c "ETAPA_FINAL" web/op.php` → pelo menos `5`
`grep -cE "selSetor [!=]== 'estoque'|feitoSetor\('estoque'\)" web/op.php` → `0`

⚠️ **Não** use `grep -c "'estoque'" web/op.php` como critério: este plano manda deixar
`'estoque'` no arquivo de propósito, em três lugares legítimos — o valor inicial de
`ETAPA_FINAL`, o fallback de `ESTEIRA` e o `d.op.etapa_final || 'estoque'`. Um critério
que exigisse zero empurraria você a apagar código correto para o número bater. O que
não pode sobrar é **comparação de setor contra a string fixa**, que é o que o grep
acima procura.

### Passo 6: teste `deploy/test-op-qr.sh`

Modele em **`deploy/test-loja-vendas.sh`** — leia-o antes: é o padrão do repo para
testar endpoint PHP sem framework (monta `.painel-config.php` e sqlite sintéticos num
tempdir, sobe `php -S`, usa `curl`, limpa no fim com `trap`).

Este teste precisa de banco (o endpoint lê `fichas`), então siga a estrutura dele.
Casos, todos via `curl` contra `api/op.php`:

Preparação: crie duas fichas no sqlite sintético —
`W` com `payload = {"brand":"walk","checks":{"dtf":true}}` e
`E` com `payload = {"brand":"emaus"}`. Gere o token com o mesmo cálculo do servidor:
`substr(hash_hmac('sha256', $id, $secret), 0, 20)`, usando o `OP_TOKEN_SECRET` do
config sintético que o próprio teste escreveu.

1. **`info` da ficha Walk devolve 6 etapas terminando em envio**: `esteira` tem 6 itens,
   o 5º é `finalizado` e o 6º é `envio`; `etapa_final` === `envio`
2. **`info` da ficha Walk com DTF rotula a estamparia como DTF**: o item de chave
   `estamparia` tem `label` === `DTF`
3. **`info` da ficha Emaús devolve 5 etapas terminando em estoque**; `etapa_final` === `estoque`
4. **Nome curto é recusado**: `confirmar` com `encarregado: "A"` → HTTP 422
5. **Nome livre é aceito**: `confirmar` com `encarregado: "Zezinho da Silva"`,
   `etapa: "corte"` → `ok:true`, e o nome volta em `encarregado`
   *(prova que a tabela fixa de encarregados morreu: "Zezinho" não era o do Corte)*
6. **Etapa que não existe na ficha é recusada**: `confirmar` com `etapa: "estoque"` na
   ficha **Walk** → HTTP 422 (e a mensagem menciona recarregar)
7. **Etapa que não existe na ficha é recusada na outra direção**: `etapa: "envio"` na
   ficha **Emaús** → HTTP 422
8. **Walk conclui no envio**: `confirmar` `etapa: "envio"` na Walk → `status` === `concluida`
9. **Walk NÃO conclui no finalizado**: `confirmar` `etapa: "finalizado"` numa Walk
   nova → `status` === `aberta`
10. **Token inválido continua barrando**: qualquer chamada com `t=deadbeef` → HTTP 403
    *(o token é a ÚNICA autorização desta API — este caso não pode nunca passar)*

Convenções: `set -euo pipefail`; `ok: <descrição>` a cada asserção; `OK: N/N` no fim;
falha imprime `FALHOU: …` e sai 1. **Precisa imprimir sempre** — o CI trata "exit 0
sem saída" como falha (`.github/workflows/testes.yml:78-82`).

**Verifique**:
`bash deploy/test-op-qr.sh` → `OK: 10/10`, exit 0
**Mutação obrigatória**: troque a validação do nome por `if (false)`, rode → o caso 4
tem que falhar. Desfaça e confirme `OK: 10/10`.
**Segunda mutação**: faça `etapas_da_ficha()` sempre devolver a lista de Emaús
(edite `web/inc/etapas.php` temporariamente) → os casos 1, 2 e 6 têm que falhar.
Desfaça. *(Esta segunda mutação existe porque o caso 6 é o que impede o celular com
cache velho de gravar etapa errada em ficha Walk.)*

Registre o teste em `.github/workflows/testes.yml`, na mesma lista de testes shell do
plano 199 — teste não registrado nunca roda no CI.

### Passo 7: prova no navegador (a sintaxe do JS de `op.php` só aparece aqui)

`node --check` não valida o JS dentro de `web/op.php`. Sem este passo você não sabe
se a tela funciona.

1. `php -S localhost:8100 -t web`
2. Crie/abra uma ficha **Walk com DTF marcado**, salve, e copie o link do QR
   (o botão do QR na ficha; ou monte a URL com o `t=` que `api/ficha.php?action=get`
   devolve em `op_url`)
3. Abra `op.php?id=…&t=…` no navegador (use a janela estreita do DevTools, é tela de
   celular). Confira:
   - **6 setores**, na ordem: Corte · **DTF** · Costura · Arremate · Pedido finalizado · Envio
   - o campo **Seu nome** aparece **antes** de escolher qualquer setor
   - escolher **Pedido finalizado** → a caixa de quantidade **não** aparece
   - escolher **Envio** → quantidade **e** "Conferência do envio" aparecem
   - confirmar com o nome vazio → mensagem "Escreva seu nome para confirmar."
   - confirmar com um nome qualquer no **Envio** → sucesso, e o texto diz
     "Pedido enviado em … — OP concluída."
   - recarregar a página → o nome digitado volta preenchido
4. Repita com uma ficha **Emaús**: 5 setores, o último é **Estoque**, e o texto de
   conclusão volta a ser "segue para o estoque"
5. Console do navegador **limpo** — nenhum `ReferenceError`, nenhum `is not defined`
   *(a remoção de `SETORES`/`ENC`/`selEnc` é exatamente o tipo de mudança que deixa
   referência órfã, e `php -l` não vê nada disso)*
6. Abra a aba **Produção** da Ficha Técnica e confirme que o nome digitado aparece
   assinado embaixo da etapa que você bipou

**Verifique**: os 6 itens acima conferem.

## Plano de teste

- **Novo**: `deploy/test-op-qr.sh`, 10 casos (Passo 6), cobrindo as duas marcas, o
  rótulo DTF, o nome livre, a recusa de etapa fora da esteira nas duas direções, a
  conclusão só no Envio e a barreira do token.
- **Padrão estrutural**: `deploy/test-loja-vendas.sh`.
- **Duas mutações obrigatórias** (Passo 6) — sem elas o teste não prova nada.
- **Manual**: Passo 7, que é o único que exercita o JS de `op.php`.
- **Regressão**: `bash deploy/test-etapas-da-ficha.sh` (plano 199) continua `OK: 10/10`.

## Critérios de conclusão

- [ ] `php -l web/op.php && php -l web/api/op.php` → OK nos dois
- [ ] `for f in web/*.js; do node --check "$f" || echo "ERRO $f"; done` → nenhum ERRO
- [ ] `bash deploy/test-op-qr.sh` → `OK: 10/10`, exit 0
- [ ] As duas mutações do Passo 6 derrubam o teste (verificadas e desfeitas)
- [ ] `bash deploy/test-etapas-da-ficha.sh` → `OK: 10/10`
- [ ] `grep -c "OP_ENCARREGADOS" web/api/op.php` → `0`
- [ ] `grep -c "SETORES" web/op.php` → `0`
- [ ] `grep -cE "selSetor [!=]== 'estoque'|feitoSetor\('estoque'\)" web/op.php` → `0`
      (**não** exija zero ocorrências de `'estoque'` no arquivo — o fallback e o valor
      inicial de `ETAPA_FINAL` usam essa string legitimamente)
- [ ] `grep -c "no-store" web/op.php` → `1`
- [ ] `grep -c "test-op-qr.sh" .github/workflows/testes.yml` → `1`
- [ ] Os 6 itens do Passo 7 conferem no navegador
- [ ] A forma legada `qtds:[7]` continua no arquivo: `grep -c "OP_GRID_COLS" web/api/op.php` → maior que `0`
- [ ] `git status` sem arquivo fora do escopo
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- O plano 199 **não** estiver concluído (`grep -c "etapas_da_ficha" web/inc/etapas.php`
  → `0` ou arquivo ausente). Este plano não roda sozinho.
- Os trechos de "Estado atual" não baterem com o código vivo.
- Você concluir que precisa remover a forma legada `qtds:[7]` para fazer algo funcionar.
- Você concluir que precisa afrouxar, encurtar ou contornar `op_token_ok()`.
  **O token é a única autorização desta API pública** — mexer nele é abrir escrita para
  qualquer um. Não há caso neste plano que justifique isso.
- A validação de nome precisar virar uma allowlist/lista fixa para algum caso funcionar
  — isso contradiz a decisão do operador; reporte em vez de reintroduzir a tabela.
- Uma verificação falhar duas vezes depois de uma tentativa razoável de conserto.

## Notas de manutenção

- **O nome digitado NÃO é autenticação.** A página é pública; qualquer um com o link
  do QR pode escrever qualquer nome. Isso é a decisão do operador, e o rastro real
  continua sendo o `ip` e o `ts` gravados em `producao_apontamentos`
  (`web/inc/db.php:126-138`) mais o `audit()`. Se algum dia for preciso *provar* quem
  fez, o caminho é login no chão de fábrica — não validar string.
- Consequência direta: **todo lugar que exibe `por` passa a exibir texto de usuário.**
  Hoje `web/app-ficha.js:674` (`fmtWho`) já escapa com `esc()`. Se o plano 202 (ou
  qualquer outro) passar a mostrar o assinante no kanban, **tem que escapar lá também**.
- `Cache-Control: no-store` resolve o cache **daqui pra frente**; celulares que já
  cachearam a versão velha só se corrigem no primeiro recarregamento. Por isso a
  mensagem de erro do Passo 2a manda recarregar em vez de dizer "setor inválido".
- O que o revisor deve olhar com lupa: (1) sobrou alguma string `'estoque'` fixa em
  `op.php`? (2) a resposta de `info` ainda tem `encarregados` (mesmo vazio)? (3) o
  teste falha quando a validação de etapa é quebrada?
- Deferido: a lista de nomes não tem autocomplete a partir de quem já assinou. Se o
  operador pedir, o caminho barato é um `<datalist>` alimentado por um `SELECT DISTINCT por`
  — mas isso expõe a lista de funcionários numa página pública, então precisa da
  decisão dele antes.
