# Plano 226: no kanban, o setor que bate a meta passa a ficha para o próximo, zerado

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/api/op.php web/api/ficha.php web/inc/etapas.php web/api/producao.php`
> Se algum arquivo mudou, compare com "Estado atual" antes de prosseguir.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: **HIGH** — muda a regra que decide onde cada ficha aparece no
  kanban, para todo mundo, e é acionada por apontamento de chão de fábrica.
  Leia a seção "O que pode dar errado" inteira.
- **Depends on**: none
- **Category**: direction
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

Pedido do operador (2026-08-12): *"em processos, no kanban, quando chegar o
número de peças totais ele passa para o próximo setor com o número '0', e
quando chegar nas peças totais já muda pro próximo, etc..."*

Hoje a ficha **só muda de coluna quando alguém marca a etapa como concluída à
mão**. O apontamento de quantidade e a posição no kanban são coisas separadas:
um setor pode ter apontado 100 de 100 peças e a ficha continuar parada na
coluna dele até alguém lembrar de marcar.

Depois desta mudança, bater a meta **é** a conclusão do setor: a ficha avança
sozinha para o próximo, começando com 0 apontado.

**Decisão do operador (2026-08-12), já tomada**: **avança e não volta.** Se
alguém corrigir a quantidade para menos depois (o modal "Ajustar" virou número
absoluto no plano 216), a ficha **permanece** no setor novo — quem quiser
voltar, volta à mão. O motivo: ficha pulando para frente e para trás sozinha,
na tela de todo mundo, a cada correção de digitação, é pior que uma correção
manual ocasional.

## Estado atual

### 1. As etapas e as colunas — não são a mesma coisa

`web/api/producao.php:16-20`:

```php
const PROD_ETAPAS_QTD = ['corte', 'estamparia', 'costura', 'arremate', 'estoque', 'envio'];
// Colunas do kanban, na ordem. 'fim' NÃO é etapa: é a caixa que reúne as concluídas
const PROD_COLUNAS = ['corte', 'estamparia', 'costura', 'arremate', 'finalizado', 'fim'];
```

⚠️ **ETAPA é dado; COLUNA é caixa visual** (plano 202). `'fim'` reúne as
concluídas das duas marcas. Não confunda os dois vocabulários — já houve bug
por ler `$acc[…]['fim']` e receber sempre 0 (plano 210).

### 2. As etapas variam por ficha

`web/inc/etapas.php:24` — `etapas_da_ficha(array $payload): array`. As etapas
**dependem da marca e do DTF** (plano 199): a ficha Walk termina em `'envio'`,
a Emaús em `'estoque'` (ver `etapa_final()`, linha 43). **Nunca** percorra
`PROD_ETAPAS_QTD` direto para descobrir a próxima etapa de uma ficha — use
`etapas_da_ficha($payload)`, senão você cria um setor fantasma que nunca fecha.

### 3. Como a etapa atual é decidida HOJE

`web/api/producao.php:238-239` (e igual na linha 148):

```php
    $etapaAtual = null;
    foreach (array_keys(etapas_da_ficha($payload)) as $e) if (!empty($p[$e]['done'])) $etapaAtual = $e;
```

Ou seja: **a última etapa com `done` marcado**. A quantidade apontada não
participa dessa decisão.

### 4. Quem escreve `done` — são DOIS caminhos

- **`web/api/ficha.php:255`** — a tela da Ficha Técnica:
  ```php
    $p[$etapa] = ['done' => true, 'ts' => gmdate('c'), 'por' => (trim((string)($me['name'] ?? '')) ?: $me['email'])];
  ```
- **`web/api/op.php:306`** — a tela do QR:
  ```php
    $entry = ['done' => true, 'ts' => gmdate('c'), 'por' => $enc];
  ```

**A marcação manual continua existindo** depois deste plano. O que muda é que
passa a haver **também** um caminho automático.

### 5. Onde a quantidade é apontada — DUAS formas, um funil

`web/api/op.php`, no POST de apontamento:

**(a) Forma "total"** — linhas 197-221. `{qtd: N}` grava 1 linha com
`tamanho = OP_TAM_TOTAL`:
```php
      $q = db()->prepare('SELECT COALESCE(SUM(qtd),0) FROM producao_apontamentos WHERE ficha_id=? AND etapa=?');
      $q->execute([$id, $etapa]);
      $atual = (int)$q->fetchColumn();
      if ($n < 0 && $atual + $n < 0) $n = -$atual;   // no máximo zera
      …
      $produzido = op_produzido($id);
      json_out(['ok' => true, 'etapa' => $etapa, …, 'produzido' => $produzido, 'totais' => op_totais($produzido)]);
```

**(b) Forma "por tamanho"** — linhas 223 em diante. `qtds:[…]`, uma coluna por
tamanho da grade.

**As duas terminam chamando `op_produzido($id)`** antes de responder. Leia as
duas na íntegra antes de codar — é onde a regra nova se encaixa.

⚠️ Note na forma (a) que **apontamento negativo existe** (`$n < 0`): tirar peça
é caso real e previsto, com piso em zero. Sua regra tem de conviver com isso.

### 6. Como a meta é calculada

`web/api/producao.php:204-208`:

```php
    $metaTotal = 0;
    foreach (($payload['grade'] ?? []) as $linha) {
      foreach ((array)$linha as $v) { if ($v !== null && $v !== '' && (int)$v > 0) $metaTotal += (int)$v; }
    }
    if ($metaTotal === 0) $metaTotal = $ap($f['id'], 'corte')['total'];
```

E a contagem do feito, `web/inc/etapas.php:83-88`:

```php
function conta_da_etapa(array $processo, string $etapa, int $porTamanho, int $totalApontado, int $metaTotal): int {
  $presumido = $porTamanho === 0 && !empty($processo[$etapa]['done']) && $metaTotal > 0;
  $base      = $presumido ? $metaTotal : $porTamanho;
  $residuo   = max(0, $totalApontado - $base);
  return $base + $residuo;
}
```

⚠️ **Leia o `$presumido` com atenção**: uma etapa marcada `done` **sem**
apontamento por tamanho conta como se tivesse feito a meta inteira (plano 210).
Isso significa que, depois do seu avanço automático, a etapa anterior vai ter
`done = true` — e se ela não tinha apontamento por tamanho, passa a contar a
meta. Verifique que isso não infla os totais de Processos.

### Convenções deste repositório

- **PHP sem framework**, PDO com bind. `json_out()` responde.
- **`audit()`** registra ação — veja `web/api/op.php:215`:
  `audit('op_apontar', $enc, "$id $etapa total=$n");`. **Registre o avanço
  automático também**; sem isso, ninguém consegue explicar por que uma ficha
  mudou de coluna.
- **Comentários em português** explicando o *porquê*.

## O que pode dar errado (leia antes de codar)

1. **Correção para menos depois do avanço.** Decidido: **não volta**. Mas a
   etapa anterior fica com `done = true` e possivelmente com contagem
   presumida (ver `conta_da_etapa`). Confirme o efeito nos totais.

2. **Apontamento negativo cruzando a meta.** Se o setor está em 100/100
   (já avançou) e alguém lança −10, o total volta a 90. **Não** re-avance nem
   volte; a ficha já está no setor seguinte.

3. **Dupla execução.** Dois encarregados apontando ao mesmo tempo podem
   disparar a regra duas vezes. O avanço precisa ser **idempotente**: se a
   próxima etapa já tem `done`, ou se a etapa atual já não é mais a que
   avançou, não faça nada.

4. **A última etapa.** Bater a meta na **etapa final** (`etapa_final($payload)`
   — `'estoque'` ou `'envio'`, conforme a marca) **não** deve tentar avançar
   para uma etapa inexistente. Deve concluir a ficha, e há regra própria para
   isso (`status_da_ficha()`, `web/inc/etapas.php:55`). **Trate esse caso
   explicitamente.**

5. **Ficha sem meta.** Se `$metaTotal` for 0 (grade vazia), a condição
   `feito >= meta` seria verdadeira de imediato e a ficha atravessaria todos os
   setores de uma vez. **Exija `$metaTotal > 0`.**

6. **Pular vários setores.** Se alguém aponta 300 numa ficha de meta 100, a
   regra deve avançar **um** setor, não três.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/api/op.php` | sem erro |
| Sintaxe PHP | `php -l web/inc/etapas.php` | sem erro |
| Sintaxe PHP | `php -l web/api/producao.php` | sem erro |
| Teste de etapas | `bash deploy/test-etapas-da-ficha.sh` | sem "FALHA" |
| Teste de contagem | `bash deploy/test-conta-etapa.sh` | sem "FALHA" |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |

⚠️ **Verificação no navegador é OBRIGATÓRIA.**

## Escopo

**In scope**:
- `web/inc/etapas.php` — a função nova de avanço (lugar compartilhado)
- `web/api/op.php` — chamar a regra depois de cada apontamento (as duas formas)
- `deploy/test-avanco-automatico.sh` — **criar**

**Out of scope** (NÃO toque):
- `web/api/producao.php` — ele **lê** o processo para montar o kanban. Se a
  regra estiver certa na escrita, a leitura não muda. Se você se vir mexendo
  aqui, provavelmente pôs a regra no lugar errado.
- A marcação manual de etapa (`ficha.php:255`, `op.php:306`) — continua
  funcionando como está.
- `conta_da_etapa()` e a lógica de `$presumido` — **verifique** o efeito, mas
  não mude sem reportar; ela é do plano 210 e tem teste próprio.
- A ordem das fichas nas listas (plano 213, entrega manda) — outro assunto.

## Git workflow

- Branch: `advisor/226-avanco-automatico-de-setor`
- Conventional commits em português. Exemplo real:
  `feat(processos): a entrega manda na ordem das fichas`
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: entender o estado atual rodando os testes existentes

```bash
bash deploy/test-etapas-da-ficha.sh
bash deploy/test-conta-etapa.sh
```
→ ambos devem passar **antes** de você mexer em qualquer coisa. Se algum já
falha, **PARE e reporte** — você não pode distinguir regressão sua de defeito
preexistente.

### Passo 2: escrever a função de avanço em `web/inc/etapas.php`

Assinatura sugerida:

```php
/* Plano 226: bater a meta do setor É concluir o setor. Antes, a ficha só mudava de
   coluna quando alguém marcava `done` à mão — um setor podia ter apontado 100 de 100
   e a ficha ficar parada.

   Decisão do operador (2026-08-12): AVANÇA E NÃO VOLTA. Correção para menos depois
   do avanço não traz a ficha de volta — ficha pulando sozinha entre colunas a cada
   correção de digitação é pior que uma correção manual ocasional.

   Devolve a etapa para a qual avançou, ou null se não houve avanço. */
function avanca_etapa_se_bateu_meta(array &$processo, array $payload, string $etapa,
                                    int $feito, int $metaTotal, string $por): ?string {
```

Regras que a função **deve** implementar (cada uma corresponde a um risco da
seção anterior):

1. `if ($metaTotal <= 0) return null;` — ficha sem meta nunca avança.
2. `if ($feito < $metaTotal) return null;`
3. Descubra a sequência com `array_keys(etapas_da_ficha($payload))` — **nunca**
   com `PROD_ETAPAS_QTD`.
4. Se `$etapa` é a **etapa final** (`etapa_final($payload)`), **não avance**;
   deixe a conclusão para `status_da_ficha()`. Devolva `null`.
5. Ache a **próxima** etapa da sequência. Avance **um** passo só.
6. **Idempotência**: se a etapa atual já tem `done`, ou a próxima já tem `done`,
   devolva `null` sem escrever.
7. Marque a etapa atual como concluída no mesmo formato dos outros caminhos:
   `['done' => true, 'ts' => gmdate('c'), 'por' => $por]`.
8. **Não** crie entrada para a próxima etapa. Ela começa sem apontamento — é
   isso que o operador chamou de "com o número 0". A próxima etapa passa a ser
   a corrente justamente por ser a seguinte à última com `done`.

**Verify**: `php -l web/inc/etapas.php` → sem erro

### Passo 3: chamar a regra nos dois pontos de apontamento

Em `web/api/op.php`, **depois** de gravar o apontamento e **antes** do
`json_out`, nas **duas** formas (a "total", linhas 197-221, e a "por tamanho",
223 em diante).

Você precisa, no ponto da chamada:
- o **total feito** da etapa depois deste apontamento — a forma (a) já faz essa
  soma na linha 206-208; reaproveite o padrão na forma (b);
- o **`$metaTotal`** da ficha — calcule com a **mesma** regra de
  `web/api/producao.php:204-208` (soma da grade, com o fallback para o total de
  `corte`). ⚠️ Se você duplicar essa soma, extraia-a para uma função em
  `web/inc/etapas.php` e faça `producao.php` usar a mesma — duas cópias da
  meta divergindo é como esta tela ganha um bug silencioso;
- o `$processo` atual da ficha (decodificado do JSON) e o `$payload`.

Depois de chamar:
- **persista** o `processo` alterado (mesma transação/UPDATE que o resto do
  arquivo usa — leia como `op.php:306` persiste a marcação manual);
- **registre auditoria**:
  `audit('op_avanco_auto', $enc, "$id $etapa -> $proxima (feito=$feito meta=$meta)");`
- devolva na resposta JSON um campo indicando o avanço (ex.:
  `'avancou_para' => $proxima`), para a tela poder avisar o encarregado.

**Verify**:
```bash
php -l web/api/op.php
grep -c "avanca_etapa_se_bateu_meta" web/api/op.php   # → 2 (as duas formas)
```

### Passo 4: avisar na tela do QR

Quando a resposta trouxer `avancou_para`, a página do QR (`web/op.php`) deve
dizer claramente algo como *"Meta do corte atingida — a ficha foi para
Estamparia"*. Sem isso, o encarregado aponta e a ficha some da tela dele sem
explicação.

⚠️ **Não use `alert()`** — a página é usada no celular no chão de fábrica.
Use o mesmo padrão de mensagem que a página já tem.

**Verify**: `node --check` não se aplica (é PHP com JS inline); confirme no
navegador no Passo 6.

### Passo 5: teste automatizado

Crie `deploy/test-avanco-automatico.sh` no molde de
`deploy/test-conta-etapa.sh`. Casos — **cada um corresponde a um risco**:

| # | Cenário | Espera |
|---|---|---|
| 1 | meta 100, aponta 100 em `corte` | avança para `estamparia`, `corte.done = true` |
| 2 | meta 100, aponta 99 | **não** avança |
| 3 | meta 100, aponta 300 de uma vez | avança **um** setor só, não três |
| 4 | já avançou; lança −10 | **não** volta, **não** re-avança |
| 5 | aponta 100 de novo na etapa já concluída | idempotente: nada muda |
| 6 | meta 0 (grade vazia) | **não** avança |
| 7 | bate meta na **etapa final** (Emaús: `estoque`) | **não** tenta próxima; ficha conclui |
| 8 | ficha **Walk** (termina em `envio`) | a sequência respeita `etapas_da_ficha`, sem setor fantasma |
| 9 | avanço registra `audit` | linha de auditoria existe |

Os casos 7 e 8 são os que pegam o erro de percorrer `PROD_ETAPAS_QTD` em vez de
`etapas_da_ficha()`.

**Verify**: `bash deploy/test-avanco-automatico.sh` → todos "ok", sem "FALHA"

### Passo 6: verificar no navegador (obrigatório)

1. `php -S 127.0.0.1:8080 -t web`
2. Abra **Processos** (`painel.php`) e uma ficha de teste com meta conhecida.
3. Pela tela do **QR** (`op.php`), aponte peças até bater a meta do primeiro
   setor.
4. Confirme:
   - [ ] Ao bater a meta, a tela avisa que a ficha avançou.
   - [ ] No kanban, a ficha **mudou de coluna** para o setor seguinte.
   - [ ] O setor novo mostra **0** apontado.
   - [ ] Os totais de Processos (meta e feito por setor) continuam coerentes —
         em especial, o setor anterior **não** ficou contando o dobro.
   - [ ] Apontar mais peças no setor novo funciona normalmente.
   - [ ] Corrigir para **menos** no setor anterior **não** traz a ficha de volta.
   - [ ] Marcar etapa à mão (pela Ficha) **continua** funcionando.
5. Console (F12): **nenhum erro**.

**Verify**: os 7 checkboxes, console limpo.

## Test plan

**Teste a escrever**: `deploy/test-avanco-automatico.sh` (Passo 5), 9 casos.

**Regressão obrigatória** — a regra nova toca o mesmo processo que estes já
cobrem:
```bash
bash deploy/test-etapas-da-ficha.sh
bash deploy/test-conta-etapa.sh
```
→ ambos sem "FALHA". Se algum passar a falhar, sua regra mudou o significado da
contagem — **PARE**.

## Done criteria

- [ ] `php -l` sem erro em `web/api/op.php`, `web/inc/etapas.php`
- [ ] `grep -c "avanca_etapa_se_bateu_meta" web/api/op.php` → **2**
- [ ] `grep -c "function avanca_etapa_se_bateu_meta" web/inc/etapas.php` → **1**
- [ ] `grep -c "op_avanco_auto" web/api/op.php` → ≥ 1 (auditoria)
- [ ] `bash deploy/test-avanco-automatico.sh` → sem "FALHA", 9 casos
- [ ] `bash deploy/test-etapas-da-ficha.sh` → sem "FALHA"
- [ ] `bash deploy/test-conta-etapa.sh` → sem "FALHA"
- [ ] `grep -c "PROD_ETAPAS_QTD" web/inc/etapas.php` → **0**
      (a sequência sai de `etapas_da_ficha`, não da constante)
- [ ] Os 7 checkboxes do Passo 6 confirmados, console sem erro
- [ ] `git status` não mostra `web/api/producao.php` modificado
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- `deploy/test-etapas-da-ficha.sh` ou `deploy/test-conta-etapa.sh` **já
  falharem antes** da sua mudança.
- Qualquer um dos dois passar a falhar **depois**.
- Você precisar mudar `conta_da_etapa()` ou a lógica de `$presumido` para os
  totais fecharem — isso é do plano 210 e mexer nele altera números em outras
  telas. Reporte o que encontrou.
- Você se vir editando `web/api/producao.php` — a regra está no lugar errado.
- Uma ficha atravessar mais de um setor num único apontamento.
- Não conseguir tornar o avanço idempotente sob dois apontamentos simultâneos.

## Maintenance notes

- **A regra vive em `web/inc/etapas.php` de propósito**: os dois caminhos de
  apontamento (forma "total" e forma "por tamanho") chamam a mesma função. Se
  um dia entrar um terceiro caminho, ele também tem de chamá-la — pôr a regra
  em `op.php` teria deixado essa porta aberta.
- **"Avança e não volta" é decisão de produto**, de 2026-08-12, não limitação
  técnica. Se o operador mudar de ideia, o ponto a mexer é o mesmo, e o caso 4
  do teste é o que muda.
- **O que revisar no PR**: (1) que a sequência vem de `etapas_da_ficha()` e não
  de `PROD_ETAPAS_QTD`; (2) que a etapa final não tenta avançar; (3) que existe
  auditoria do avanço; (4) que a meta é calculada uma vez só, compartilhada com
  `producao.php`.
- **Fica em aberto de propósito**: desfazer um avanço automático pela interface.
  Hoje se resolve desmarcando a etapa à mão, que é caminho que já existe. Se
  virar incômodo frequente, aí vale um botão — com confirmação.
