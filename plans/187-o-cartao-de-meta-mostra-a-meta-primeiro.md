# Plano 187: O cartão de meta mostra a meta primeiro

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- web/app-metas.js web/theme.css`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW — só apresentação; nenhuma conta muda
- **Depende de**: nenhum
- **Categoria**: direction (pedido do operador)
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

Pedido do operador na reunião de 2026-08-06, literal:

> "Alterar em metas: **inverteu metas para deixar em negrito maior**, e o que foi
> feito hoje e o atrasado **em vermelho**. Embaixo, deixa **maior a meta
> dividida**. O contexto de sazonalidade já tem e o resto tá tudo certo."

A palavra que importa é "**inverteu**". Hoje o cartão mostra o realizado como
número grande (24px) e a meta como legenda cinza de 12px — ou seja, a tela
responde "quanto vendi" quando a página se chama Metas e a pergunta é "quanto
falta para o alvo". O operador quer a hierarquia trocada: a **meta** vira o
número principal, e o realizado vira o valor destacado em vermelho logo abaixo.

**Decisão do operador, confirmada em 2026-08-06 (não reabra)**: é a inversão da
hierarquia do cartão, não só a troca de cor. O layout aprovado:

```
ANTES                      DEPOIS
┌──────────────┐          ┌──────────────┐
│ HOJE         │          │ HOJE         │
│ R$ 1.240  ←24px         │ meta R$ 2.100│ ←24px negrito
│ meta R$2.100 │ ←12px    │ R$ 1.240     │ ←18px VERMELHO
│ [atrasado]   │ âmbar    │ [atrasado]   │ VERMELHO
└──────────────┘          └──────────────┘

         + "Como a meta se divide" maior, abaixo
```

"O contexto de sazonalidade já tem e o resto tá tudo certo" — ou seja, **nada
além disto deve mudar** nesta página.

## Estado atual

Arquivos relevantes:

- `web/app-metas.js` — a página Metas inteira. As três funções que este plano
  toca são `metaSelo` (linha 77), `metaCard` (linha 86) e `drawMetas` (linha 95).
- `web/theme.css` — o tema. **Leia a seção "A pegadinha do tema" abaixo antes de
  escrever qualquer cor.**

### O selo — `web/app-metas.js:77-84`

```js
// selo adiantado/atrasado: compara realizado com a fatia da meta esperada até agora (pró-rata).
function metaSelo(realizado, esperado) {
  const diff = realizado - esperado;
  const pct = esperado > 0 ? (diff / esperado * 100) : 0;
  const ok = diff >= 0;
  const cor = ok ? C.green : (realizado >= esperado * 0.9 ? C.amber : C.red);
  const sinal = diff >= 0 ? '+' : '−';
  return gesTag(`${ok ? 'adiantado' : 'atrasado'} ${sinal}${brl(Math.abs(diff))} · ${sinal}${Math.abs(pct).toFixed(0)}%`, cor);
}
```

Repare no degrau âmbar: quem está atrasado mas acima de 90% do esperado hoje
recebe âmbar, não vermelho. O operador pediu "o atrasado em vermelho" — o degrau
sai.

### O cartão — `web/app-metas.js:86-93`

```js
function metaCard(titulo, meta, realizado, esperado, contexto) {
  return `<div class="card rounded-2xl p-4">
    <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">${esc(titulo)}</div>
    <div class="text-2xl font-display font-semibold text-white tnum">${brl(realizado)}</div>
    <div class="text-[12px] text-slate-400 mt-0.5">meta ${brl(meta)}${contexto ? ' · ' + esc(contexto) : ''}</div>
    <div class="mt-2">${metaSelo(realizado, esperado)}</div>
  </div>`;
}
```

### O bloco "Como a meta se divide" — `web/app-metas.js:123-127`

```js
    <div class="card rounded-2xl p-4 mb-3">
      <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Como a meta se divide</div>
      <p class="text-sm text-slate-300">Meta anual ${brl(anual)} ÷ 12 = <strong class="text-white">${brl(mMes)}/mês</strong> · ÷ ${METAS_SEM_MES} = <strong class="text-white">${brl(mSem)}/semana</strong> · ÷ ${diasMes} dias = <strong class="text-white">${brl(mDia)}/dia</strong>.</p>
      <p class="text-[12px] text-slate-500 mt-1">O selo compara o realizado com a fatia da meta esperada até agora (mês: dia ${diaMes} de ${diasMes}; a meta do dia é o alvo cheio do dia corrente).</p>
    </div>
```

Ele já está **abaixo** dos cartões na ordem do DOM (linha 118 = grid de cartões,
linha 123 = este bloco). Ou seja, "embaixo" já está certo — falta só "maior".

### A pegadinha do tema — leia antes de escrever cor

O painel tem **tema claro único** (plano 154). Em `web/theme.css:68-71`:

```css
/* Os !important continuam: sem eles, `.text-white` (especificidade 0,1,0) perde para
   `.hover\:text-white:hover` (0,2,0) — foi exatamente assim que o hover pintava texto */
.text-white     { color: #14122b !important; }
```

Ou seja: **`text-white` NÃO é branco nesta base — é quase preto (#14122b)**, e é
a classe de texto primário. Não a troque por "uma cor mais escura" achando que
está consertando contraste.

Para vermelho, use `text-brand-red`, que vem do `web/tailwind-config.js`:

```js
        brand: { blue: '#5b4be0', violet: '#6d28d9', amber: '#92400e', pink: '#be185d', green: '#047857', red: '#b91c1c', cyan: '#0e7490' },
```

`#b91c1c` foi escolhido para passar 4,5:1 sobre branco (o comentário do
`tailwind-config.js:20-24` explica). **Não invente outro tom de vermelho.**

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Sintaxe JS | `node --check web/app-metas.js` | exit 0, sem saída |
| Ver na tela | `php -S localhost:8100 -t web` e abrir `http://localhost:8100/metas.php` | página carrega (precisa de `painel-config.php`; veja o README) |

> Não há teste automatizado de aparência neste repo, e este plano **não** cria
> um: seria fixar pixel de layout, que quebra a cada ajuste e não pega defeito
> de verdade. A verificação é o `node --check` mais a conferência visual do
> passo 4, contra o desenho aprovado que está em "Por que isso importa".

## Escopo

**Em escopo**:
- `web/app-metas.js` — apenas `metaSelo`, `metaCard` e o bloco "Como a meta se
  divide" dentro de `drawMetas`

**Fora de escopo**:
- `web/theme.css` — não mexa no tema para conseguir uma cor. Se `text-brand-red`
  não pintar, é condição de PARADA, não motivo para editar o CSS global.
- Qualquer **conta**: `metaSelo` continua comparando com a mesma pró-rata,
  `METAS_SEM_MES` continua 4.345, `metaAnual()` continua vindo de onde vem. O
  cabeçalho do arquivo (linhas 7-9) avisa: *"NENHUMA conta mudou (...). Se algum
  número divergir do que a aba mostrava, é bug — não 'ajuste'."*
- O bloco "Contexto de sazonalidade" — o operador disse que "já tem e tá certo".
- Os gráficos, o ticket médio, o Top clientes e os Cupons.
- A origem da meta anual (localStorage) — é o plano 188.

## Git

- Branch: `advisor/187-cartao-de-meta`
- Mensagem: `Plano 187: o cartao de meta mostra a meta primeiro`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: o selo atrasado fica vermelho

Em `web/app-metas.js`, substitua a linha 81 por:

```js
  /* Plano 187 (operador, 2026-08-06): "o atrasado em vermelho". O degrau âmbar
     de "atrasado mas acima de 90% do esperado" saiu — atrasado é atrasado, e a
     porcentagem no próprio selo já diz o quão longe está. */
  const cor = ok ? C.green : C.red;
```

**Verifique**: `node --check web/app-metas.js` → exit 0
**Verifique**: `grep -c "C.amber" web/app-metas.js` → o número tem de **cair em
1** em relação a antes. Rode `git diff --stat` e confirme que a única linha
alterada até aqui é a 81. (Há outros usos legítimos de `C.amber` no arquivo, nos
alertas de cupom — não os toque.)

### Passo 2: inverter a hierarquia do cartão

Substitua `metaCard` inteira (linhas 86-93) por:

```js
/* Plano 187 — hierarquia invertida a pedido do operador (2026-08-06):
   "inverteu metas para deixar em negrito maior, e o que foi feito hoje (...) em vermelho".
   Antes o número grande era o REALIZADO e a meta era legenda cinza de 12px: a página
   chamada Metas respondia "quanto vendi" em vez de "qual é o alvo". Agora a meta é o
   número principal (24px, negrito) e o realizado vem logo abaixo, em vermelho, com o
   rótulo explícito — sem o rótulo, dois valores em BRL empilhados viram adivinhação. */
function metaCard(titulo, meta, realizado, esperado, contexto) {
  return `<div class="card rounded-2xl p-4">
    <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">${esc(titulo)}</div>
    <div class="text-2xl font-display font-bold text-white tnum">meta ${brl(meta)}</div>
    <div class="text-lg font-display font-semibold text-brand-red tnum mt-0.5">${brl(realizado)} <span class="text-[12px] font-normal text-slate-500">feito${contexto ? ' · ' + esc(contexto) : ''}</span></div>
    <div class="mt-2">${metaSelo(realizado, esperado)}</div>
  </div>`;
}
```

O que mudou, item a item:
- meta subiu para a primeira linha, com `text-2xl` e `font-bold` (era
  `font-semibold` no realizado);
- realizado desceu, com `text-lg` (18px) e `text-brand-red`;
- a palavra "feito" entra como rótulo do realizado — é o que impede a leitura
  errada de dois valores empilhados;
- o `contexto` (ex.: "12 pedidos") continua aparecendo, agora junto do realizado,
  que é a que ele descreve.

**Verifique**: `node --check web/app-metas.js` → exit 0

### Passo 3: aumentar a meta dividida

No bloco "Como a meta se divide" (linhas 123-127), troque as classes de tamanho:

```js
    <div class="card rounded-2xl p-4 mb-3">
      <div class="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Como a meta se divide</div>
      <p class="text-lg text-slate-300">Meta anual ${brl(anual)} ÷ 12 = <strong class="text-white font-semibold">${brl(mMes)}/mês</strong> · ÷ ${METAS_SEM_MES} = <strong class="text-white font-semibold">${brl(mSem)}/semana</strong> · ÷ ${diasMes} dias = <strong class="text-white font-semibold">${brl(mDia)}/dia</strong>.</p>
      <p class="text-[12px] text-slate-500 mt-1">O selo compara o realizado com a fatia da meta esperada até agora (mês: dia ${diaMes} de ${diasMes}; a meta do dia é o alvo cheio do dia corrente).</p>
    </div>
```

Só o `text-sm` → `text-lg` no parágrafo principal e o `font-semibold` nos três
valores. A frase explicativa de baixo **continua** em 12px — ela é nota de
rodapé, e aumentá-la competiria com o número.

**Verifique**: `node --check web/app-metas.js` → exit 0

### Passo 4: conferir na tela

Suba o servidor local e abra a página:

```bash
php -S localhost:8100 -t web
# abra http://localhost:8100/metas.php
```

Confira, item por item, contra o desenho aprovado em "Por que isso importa":

1. Nos três cartões (Hoje · Esta semana · Este mês), o número **de cima** é a
   meta, em negrito e maior.
2. O valor realizado está **vermelho** e menor que a meta, com a palavra "feito"
   ao lado.
3. Um cartão em atraso mostra o selo **vermelho** (não âmbar). Para forçar o
   caso: digite uma meta anual alta no campo "Meta anual (R$)" do topo da página
   — o realizado de hoje vai ficar abaixo do esperado.
4. Um cartão adiantado continua **verde**. Para forçar: digite uma meta anual
   baixa (ex.: 1000).
5. O bloco "Como a meta se divide" está abaixo dos cartões e com texto maior.
6. O bloco "Contexto de sazonalidade" está **igual ao que era**.

**Verifique**: nenhum erro no console do navegador (F12 → Console).

## Plano de teste

Sem teste automatizado, por decisão explícita (ver a nota na tabela de comandos).
A verificação é:

- `node --check web/app-metas.js` → exit 0
- os 6 itens da conferência visual do passo 4
- `git diff web/app-metas.js` mostra alteração **apenas** em `metaSelo`,
  `metaCard` e no bloco "Como a meta se divide" — nenhuma linha de cálculo

## Critérios de pronto

- [ ] `node --check web/app-metas.js` → exit 0
- [ ] `grep -c "text-brand-red" web/app-metas.js` → ≥ 1
- [ ] `grep -cF 'meta ${brl(meta)}' web/app-metas.js` → 1 (a meta virou o valor
      principal). **Aspas simples e `-F`**: com aspas duplas o shell expande
      `${brl(meta)}` e o grep procura a coisa errada.
- [ ] **Nenhuma conta foi tocada** — as quatro linhas de cálculo continuam
      textualmente idênticas. Rode cada uma e confirme `1`:
      ```
      grep -cF 'const mMes = anual / 12, mSem = mMes / METAS_SEM_MES, mDia = mMes / diasMes;' web/app-metas.js
      grep -cF 'const espMes = mMes * (diaMes / diasMes);' web/app-metas.js
      grep -cF 'const espSem = mSem * (diaSemana / 7);' web/app-metas.js
      grep -cF 'const espDia = mDia;' web/app-metas.js
      ```
      > Este critério é ancorado no ARQUIVO de propósito. A versão anterior usava
      > `git diff | grep -c ... → 0`, que é trivialmente verdadeiro depois do
      > commit (o diff fica vazio) — passava sozinho sem provar nada.
- [ ] `git status --short` limpo depois do commit, e o commit toca **só**
      `web/app-metas.js` (`git show --stat HEAD`)
- [ ] Conferência visual do passo 4: **SKIPPED se não houver `painel-config.php`**
      (é gitignored e não existe em checkout limpo). Diga isso no relatório em vez
      de fabricar um config.
- [ ] Linha do 187 em `plans/README.md` ← **PULE, o revisor faz**

## Condições de PARADA

- `text-brand-red` não pintar vermelho na tela. Significa que o Tailwind Play CDN
  não gerou a classe (ele gera CSS a partir das classes que **vê** no HTML). NÃO
  edite `theme.css` para contornar — pare e reporte, porque a saída certa é
  entender por que a classe não foi vista.
- Algum número da página mudar de valor. Este plano é só apresentação; número
  diferente = você tocou em cálculo. Desfaça e reporte.
- O operador olhar e disser que não era essa a inversão. O desenho aprovado está
  em "Por que isso importa" — se ele quiser outro, é plano novo, não improviso
  aqui.

## Notas de manutenção

- **O que revisar no PR**: que `git diff` não encoste em nenhuma expressão de
  cálculo. O cabeçalho de `app-metas.js:7-9` estabelece que divergência de número
  nesta página é bug, não ajuste — este plano precisa manter essa promessa.
- **O degrau âmbar que saiu**: se algum dia alguém sentir falta do "quase lá",
  o lugar de trazê-lo de volta é a porcentagem do selo (ex.: negrito quando
  passa de 90%), não a cor — a cor agora tem significado binário definido pelo
  operador.
- **Interação com o plano 188**: aquele plano troca a ORIGEM da meta anual
  (localStorage → servidor). O `metaCard` deste plano recebe `meta` como
  parâmetro e não sabe de onde ela vem — os dois planos não se atropelam.
