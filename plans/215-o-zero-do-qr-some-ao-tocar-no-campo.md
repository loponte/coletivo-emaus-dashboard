# Plano 215: no QR, o zero some quando o encarregado toca no campo — e volta se ele não digitar nada

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 6b7ace3..HEAD -- web/op.php`
> Se o arquivo mudou desde que este plano foi escrito, compare os trechos de
> "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1 — erro de digitação na tela da fábrica vira número de produção errado.
- **Esforço**: S
- **Risco**: MED — não pela extensão (são ~6 linhas), mas porque **campo vazio é lido como
  0 e o que se grava é a DIFERENÇA contra o que estava salvo**. Um "limpa no foco" sem a
  guarda do passo 2 apaga peça já apontada. Leia a seção ⚠️ antes de escrever qualquer linha.
- **Depende de**: nenhum. Arquivo exclusivo — pode rodar em paralelo com 212/213/214.
- **Categoria**: bug
- **Planejado em**: commit `6b7ace3`, 2026-08-11

## Por que isso importa

Relato do operador (2026-08-11):

> *"no OP, os números sempre estão mostrando 0, porém, quando clica para alterar, ele
> continua o 0, se por exemplo a pessoa clica atrás do 0 e coloca um 5, fica 50... preciso
> que quando clicar no campo esse número suma, mas que fique quando a pessoa alterar."*

`web/op.php` é a tela que abre ao escanear o QR da ficha — quem usa é o encarregado no chão
de fábrica, no celular. Cada célula de tamanho já vem com o dígito `0` dentro. Num campo
estreito e centralizado, o toque frequentemente põe o cursor **antes** do zero: digitar `5`
produz `50`. Dez peças viram cem sem ninguém perceber, e o número segue direto para o painel.

## Estado atual

Arquivo único: `web/op.php` (559 linhas). O JS vive inline, num `<script>` dentro do PHP.

### As células

`web/op.php:203-211`, dentro da função que monta a grade:

```php
      const celulas = TAMANHOS.map((rot, c) => `
        <div>
          <label class="block text-center text-[11px] font-semibold text-slate-400 mb-1"
                 for="qtd-${c}">${esc(rot)}</label>
          <input type="number" inputmode="numeric" min="0" max="2000" step="1"
                 class="inp qtd-inp text-center px-1" id="qtd-${c}" data-col="${c}"
                 value="${salvo[c] || 0}"
                 aria-label="Peças do tamanho ${esc(rot)} produzidas neste setor" />
        </div>`).join('');
```

O `0` é um **`value` de verdade**, não um `placeholder` — por isso ele não some sozinho ao
digitar. `salvo` vem de `feitoTams(selSetor)` (linha ~201), ou seja, é **o que já está
gravado naquele tamanho**. Numa ficha nova todos são 0; numa ficha em andamento a célula
pode legitimamente mostrar `12`.

Não existe hoje nenhum handler de `focus`/`blur` — só um de `input`, `web/op.php:222-225`:

```js
      document.querySelectorAll('.qtd-inp').forEach((i) => i.addEventListener('input', () => {
        recalcTotal();
        if (selSetor === ETAPA_FINAL) drawConferePrevia();   // Plano 110
      }));
```

Não há campo de total editável: `$('qtd-total')` é um elemento de **texto** (`textContent`,
linha ~300), não um input. **Só as `.qtd-inp` estão em jogo.**

### ⚠️ Por que "limpar no foco" é perigoso sem a guarda

`web/op.php:276-296` — como a tela lê e grava:

```js
    /** o que o encarregado digitou em cada célula (absoluto, não delta). */
    function lerTams() {
      return TAMANHOS.map((_, c) => {
        const i = $('qtd-' + c);
        const n = i ? parseInt(i.value, 10) : NaN;
        return Number.isFinite(n) && n >= 0 ? n : 0;
      });
    }
    ...
    /** o que será GRAVADO: a diferença de CADA tamanho contra o que já estava salvo. */
    function deltaTams() {
      const salvo = feitoTams(selSetor);
      return lerTams().map((n, c) => n - (salvo[c] || 0));
    }
```

`parseInt('', 10)` é `NaN` → `lerTams()` devolve **0** para campo vazio. E o que vai para o
servidor é `lerTams() - salvo`.

**Logo**: se um campo que mostrava `12` for esvaziado e ficar assim, o delta enviado é
**−12** e as 12 peças somem do apontamento. A guarda de `blur` do passo 2 existe **só** para
isso — não é defesa hipotética, é o caminho que este plano abriria.

### Convenções da casa

- JS inline em `web/op.php`, dentro do `<script>`. Não crie arquivo novo.
- Comentário em português explicando o **porquê**.
- A tela é usada **no celular**. Nada que dependa de `hover` ou de teclado físico.

## Comandos que você vai precisar

| Objetivo | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/op.php` | `No syntax errors detected` |
| Teste puro do QR | `node deploy/test-op-por-tamanho.mjs` | exit 0, com saída |
| Teste do QR (shell) | `bash deploy/test-op-qr.sh` | exit 0 |
| Tamanhos | `bash deploy/test-tamanhos-16.sh` | exit 0 |
| Servidor local | `php -S localhost:8100 -t web` | requer `painel-config.php` acima do docroot |

⚠️ Não existe `node --check` útil aqui: o JS está dentro de um arquivo PHP. `php -l` valida
o PHP, **não** o JavaScript embutido. **A verificação real deste plano é o passo 4, no
navegador.** Não o pule.

⚠️ **O `grep` deste ambiente mente com `$` e parênteses** — use `grep -F` com aspas simples
para padrões com cifrão. Contagens que possam incluir o comentário que este plano manda
colar são **mínimos**; **nunca apague comentário para o contador bater.**

## Escopo

**Em escopo**:
- `web/op.php` — só o bloco de listeners perto da linha 222
- `deploy/test-op-por-tamanho.mjs` — uma asserção nova (passo 3)
- `plans/README.md` — sua linha de status

**Fora de escopo**:
- `web/api/op.php` — o servidor não muda. Ele já recebe deltas e já tem piso 0.
- `value="${salvo[c] || 0}"` (linha ~209) — **mantenha**. Mostrar o que está salvo é o
  desenho da tela ("ele vê o número, edita pro certo e confirma", comentário da linha ~197).
  Este plano muda o comportamento **ao tocar**, não o valor inicial.
- `lerTams()`, `deltaTams()`, `recalcTotal()` — nenhuma muda.
- O modal "Ajustar quantidade" da tela Ficha — é o **plano 216**.
- A questão de a célula mostrar `0` quando a etapa está **presumida** (concluída à mão, sem
  tamanho lançado). É um segundo assunto, tratado no plano 216 e listado nas notas.

## Git

- Branch: `advisor/215-zero-do-qr`
- Estilo de commit: `fix(op/qr): o zero some ao tocar no campo e volta se ninguém digitar`
- **Não** faça push nem abra PR sem o operador pedir.

## Passos

### Passo 1 e 2: o par focus/blur (uma edição só)

Em `web/op.php`, logo **depois** do listener de `input` existente (linha ~222-225),
acrescente:

```js
      // Relato do operador (2026-08-11): num campo estreito, no celular, o toque cai ANTES
      // do dígito — digitar 5 sobre o "0" produzia "50". O zero sai do caminho ao focar.
      //
      // ⚠️ Limpa SÓ quando o valor é exatamente "0". Célula com número de verdade (ex.: 12)
      // nunca é esvaziada por nós: o que se grava é `lerTams() - salvo` (deltaTams, ~linha
      // 290) e campo vazio é lido como 0 — esvaziar um 12 mandaria delta −12 e apagaria as
      // peças já apontadas.
      //
      // ⚠️ O blur devolve o "0" quando o campo ficou vazio (tocou e desistiu, ou apagou à
      // mão). Sem ele o campo fica em branco e o mesmo −salvo acontece pelo outro caminho.
      document.querySelectorAll('.qtd-inp').forEach((i) => {
        i.addEventListener('focus', () => { if (i.value === '0') i.value = ''; });
        i.addEventListener('blur',  () => { if (i.value.trim() === '') { i.value = '0'; recalcTotal(); } });
      });
```

Os dois listeners são **um passo só** de propósito: separá-los deixaria um commit
intermediário com o defeito de apagamento aberto.

O `recalcTotal()` no `blur` mantém o rodapé ("sem alteração" / "+N") coerente com o campo
que acabou de voltar a 0.

**Verifique**:
- `php -l web/op.php` → `No syntax errors detected`
- `grep -cF "addEventListener('focus'" web/op.php` → **≥ 1**
- `grep -cF "addEventListener('blur'" web/op.php` → **≥ 1**
- `grep -cF "value === '0'" web/op.php` → **≥ 1**
- `grep -cF 'value="${salvo[c] || 0}"' web/op.php` → **1** (o valor inicial **continua** lá)

### Passo 3: travar a armadilha no teste puro

`deploy/test-op-por-tamanho.mjs` replica as funções puras de `web/op.php` e as exercita.
**Leia o arquivo inteiro antes de editar** e siga o estilo dele (blocos `{ ... }` com
`assert`, sem framework).

Acrescente um bloco que documenta e trava o perigo:

```js
// Campo esvaziado é lido como 0 — e o que se grava é a DIFERENÇA. Se a tela deixar um
// campo com número de verdade em branco, o delta é NEGATIVO e apaga peça apontada.
// É por isso que web/op.php só limpa no foco quando o valor é exatamente "0", e devolve
// o "0" no blur. Este teste trava a consequência; quem prova o handler é o navegador.
{
  const op = { produzido: { corte: { 0: { 0: 12 } } } };
  assert.deepEqual(deltaTams(op, 'corte', [0, 0, 0, 0, 0, 0, 0])[0], -12,
    'campo vazio/zerado sobre um salvo de 12 manda delta -12');
  assert.deepEqual(deltaTams(op, 'corte', [12, 0, 0, 0, 0, 0, 0])[0], 0,
    'campo devolvido a 12 (ou nunca tocado) manda delta 0');
  console.log('ok: delta negativo de campo esvaziado está travado');
}
```

⚠️ **Seja honesto sobre o que este teste prova.** Ele exercita uma **cópia** das funções,
não `web/op.php`. Ele **não** prova que o `focus`/`blur` funciona — prova apenas que a
consequência de esvaziar um campo é destrutiva, que é a razão da guarda existir. A prova do
handler é o passo 4. (Este repositório já foi mordido por teste-espelho passando verde
enquanto o código real estava errado; não trate este bloco como cobertura do defeito.)

O CI exige **saída não-vazia** — o `console.log` acima não é opcional.

**Verifique**: `node deploy/test-op-por-tamanho.mjs` → exit 0, com a linha nova impressa.

### Passo 4: prova no navegador (obrigatória — é a única prova real)

```
php -S localhost:8100 -t web
```

Abra a tela do QR de uma ficha (a URL sai do `op_url` da ficha; ou pegue o link do QR na
tela da Ficha Técnica). Com o **DevTools em modo dispositivo móvel** (a tela é de celular):

1. **O defeito, antes de tudo**: numa célula mostrando `0`, toque **à esquerda do zero** e
   digite `5`. **Tem que ficar `5`**, nunca `50`. Se ficar `50`, o handler não pegou.
2. **Tocou e desistiu**: toque numa célula com `0` (ela esvazia), toque fora sem digitar.
   O campo tem que **voltar a `0`**, e o rodapé continuar dizendo **"sem alteração"**.
3. **Célula com número de verdade não é esvaziada**: numa ficha que já tenha apontamento
   (ou lance um e salve), toque numa célula que mostre um número diferente de zero. Ela
   **não pode** esvaziar. O número continua lá e editável.
4. **O apagamento continua possível de propósito**: apague à mão o conteúdo dessa célula e
   digite `0`. O rodapé deve mostrar o delta negativo (ex.: `−12`). Baixar o número é uma
   correção legítima — o plano não a bloqueia, só impede que aconteça **sem intenção**.
5. **Nada mais mudou**: o total no rodapé, o aviso de excedente e a conferência continuam
   se comportando como antes.

Anote o resultado dos 5 itens no relatório final.

## Plano de teste

- `deploy/test-op-por-tamanho.mjs`: o bloco do passo 3 (com a ressalva de honestidade
  acima).
- Suítes existentes que não podem regredir: `bash deploy/test-op-qr.sh` e
  `bash deploy/test-tamanhos-16.sh`.
- O passo 4 é a verificação do defeito em si e **não pode ser substituído** por teste puro.

## Critérios de pronto

- [ ] `php -l web/op.php` → `No syntax errors detected`
- [ ] `node deploy/test-op-por-tamanho.mjs` → exit 0, com a asserção nova na saída
- [ ] `bash deploy/test-op-qr.sh` → exit 0
- [ ] `bash deploy/test-tamanhos-16.sh` → exit 0
- [ ] `grep -cF "value === '0'" web/op.php` → ≥ 1
- [ ] `grep -cF 'value="${salvo[c] || 0}"' web/op.php` → 1 (não foi trocado por placeholder)
- [ ] Passo 4 feito no navegador, os 5 itens conferidos e anotados
- [ ] `git status` sem arquivo fora do escopo
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte, sem improvisar, se:

- Os trechos de "Estado atual" não baterem com o código vivo.
- No item 3 do passo 4 uma célula com número de verdade esvaziar. Isso significa que a
  condição `i.value === '0'` virou algo mais largo (`!i.value`, `== 0`, `Number(...) === 0`)
  — **corrija a condição, não acrescente outra guarda por cima**.
- O `blur` não disparar no celular emulado (acontece em alguns navegadores quando o toque
  vai direto para outro input). Se isso ocorrer, **pare e reporte** — a alternativa é trocar
  a abordagem por `i.select()` no foco (seleciona o zero, digitar substitui), que é imune a
  esse problema mas não faz o número "sumir" como o operador pediu. Essa troca é decisão do
  operador, não sua.
- Você se vir tentado a mudar `lerTams()` para distinguir vazio de zero. Não faça: isso muda
  o significado do que a tela grava e sai do escopo deste plano.

## Notas de manutenção

- **O par focus/blur é indivisível.** Quem mexer em um tem que reler o outro: sozinho, o
  `focus` abre o caminho do delta negativo descrito acima.
- **O revisor deve checar**: que a condição do `focus` é a igualdade estrita com a string
  `'0'`, e que o `value` inicial da célula não virou `placeholder`.
- **Segundo assunto, deliberadamente fora daqui**: quando a etapa foi concluída à mão sem
  ninguém lançar tamanho, as células mostram `0` embora a tela conte a grade da ficha como
  feita (o aviso de `web/op.php:216-218` explica isso ao usuário). Trocar esse `0` pelo
  número presumido tem uma armadilha própria — editar **um** tamanho derruba a presunção e
  zera os outros. O **plano 216** trata exatamente disso no modal "Ajustar quantidade"; se
  o operador quiser o mesmo na tela do QR, faça depois do 216 e reaproveite a regra de lá.
