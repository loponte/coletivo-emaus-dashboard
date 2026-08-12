# Plano 227: as três tabelas fora do padrão adotam a fonte de Clientes & Vendas

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/app-painel.js web/admin.php`
> Se algum arquivo mudou, compare com "Estado atual" antes de prosseguir.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW (só CSS de cabeçalho)
- **Depends on**: `plans/217-…-tabela-de-produtos-aparece.md` cobre a tabela do
  Tráfego×Vendas. Este plano cobre **as demais**; se o 217 ainda não rodou, não
  tem problema — os arquivos não se cruzam.
- **Category**: tech-debt
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

Pedido do operador (2026-08-12): *"estilo das fontes usar o clientes e vendas
como referência para o site todo"*, e antes disso, apontando um print da tabela
do Tráfego: *"usar esse estilo de fonte também, porque lá está em bold"*.

**O diagnóstico do "está em bold"**: um `<th>` sem classe de peso herda o
padrão do navegador, que é **`font-weight: bold`**. As tabelas padronizadas
declaram `font-medium` no `<th>`.

## ⚠️ Antes de começar: este plano é MENOR do que parece

Levantamento completo das 19 tabelas do `web/`, verificado tabela por tabela em
2026-08-12:

- **14 já seguem o padrão inteiro.**
- **A única tabela realmente em negrito é a do Tráfego×Vendas**
  (`app-gestao.js:1186`) — e ela é corrigida pelo **plano 217**, não por este.
- As três deste plano **já têm `font-medium` nos seus `<th>`**. Verificado:
  `app-painel.js:201-203` e `:344-346` e `admin.php:78-82` todos declaram
  `font-medium`. **Nenhuma delas está em bold.**

Ou seja: o que sobra aqui **não é o problema que o operador apontou no print** —
aquele é do 217. São divergências **sutis** de tipografia:

| Local | O que realmente diverge |
|---|---|
| `app-painel.js:200` | `tracking-wider` em vez de `tracking-wide` |
| `app-painel.js:343` | `tracking-wider` em vez de `tracking-wide` |
| `admin.php:76` | falta `text-[11px] uppercase tracking-wide`; cor é `text-slate-400` (padrão é `text-slate-500`) |

`tracking-wider` é `0.05em` contra `0.025em` do `tracking-wide` — diferença
real, mas discreta.

**Por isso este plano é P3.** Ele fecha as últimas divergências para o site
ficar coerente; não conserta nada quebrado. Se a fila estiver cheia, adie sem
culpa — e **não** o execute esperando resolver o "está em bold" do print, que é
o 217.

## Estado atual

### O padrão de referência — a tabela de Clientes & Vendas

`web/app-gestao.js:763-765`:

```js
    <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
      <th class="pb-2 pr-4 font-medium">Cliente</th><th class="pb-2 pr-4 font-medium">Tipo</th>
```

Os dois níveis importam:
- **`<tr>`**: `text-left text-[11px] uppercase tracking-wide text-slate-500`
- **`<th>`**: `font-medium` (mais o espaçamento da coluna)

### Quem já está conforme (14 — não toque)

`web/app-relatorios-numeros.js:162` · `web/app-gestao.js:577, 631, 763, 850,
1410` · `web/app-loja.js:453, 579` · `web/app-anuncios.js:299` ·
`web/app-metas.js:432, 438, 494, 693, 715`

### Quem diverge (5)

| # | Local | Divergência | Neste plano? |
|---|---|---|---|
| 1 | `web/app-gestao.js:1186` | `tracking-wider` e `<th>` sem `font-medium` | ❌ — é do **plano 217** |
| 2 | `web/app-painel.js:200` | `<thead class="sticky top-0" style="…">`, `<tr>` fora do padrão | ✅ |
| 3 | `web/app-painel.js:343` | `tracking-wider`, ordem das classes diferente | ✅ |
| 4 | `web/admin.php:76` | `<thead class="text-slate-400 border-b border-line">` — outro estilo inteiro | ✅ |
| 5 | `web/ficha.php:226` | `<thead><tr class="text-slate-400">`, `<th class="size-th">` | ❌ — **deixe como está**, ver abaixo |

**Os trechos:**

`web/app-painel.js:200`:
```js
<thead class="sticky top-0" style="background:var(--card,#fff)"><tr class="text-[11px] uppercase …
```
⚠️ O `sticky top-0` e o `background` inline **têm função**: mantêm o cabeçalho
visível na rolagem. **Preserve-os** — mude só o que é tipografia.

`web/app-painel.js:343`:
```js
<thead><tr class="text-[11px] uppercase tracking-wider text-slate-500 text-left">
```

`web/admin.php:76`:
```php
<thead class="text-slate-400 border-b border-line">
```
⚠️ A `border-b border-line` é separador visual, não tipografia. **Preserve.**

### Por que `web/ficha.php:226` fica fora

É a **grade de tamanhos da ficha impressa**, não uma tabela de dados de tela.
Ela usa `size-th`, uma classe própria definida em `web/ficha-sheet.css`,
dimensionada para caber no papel — há histórico de plano dedicado a fazer a
ficha caber em uma página só (`211-a-ficha-para-de-imprimir-em-duas-paginas`) e
a placa infantil de 8 colunas (`209`). Aplicar o estilo de tela nela mexeria em
impressão, que é outro problema com outros testes
(`deploy/test-ficha-uma-pagina.sh`). **Não toque.**

O mesmo vale para `web/app-ficha.js:403` (`<th>` sem classe): é da mesma grade
de tamanhos.

### Convenções deste repositório

- **Tailwind por CDN, sem build** — as classes têm de ser as que já existem no
  projeto. Não invente utilitário novo nem edite `tailwind-config.js` para isto.
- **Comentários em português** explicando o *porquê*.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe JS | `node --check web/app-painel.js` | exit 0 |
| Sintaxe PHP | `php -l web/admin.php` | sem erro |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |

⚠️ **Verificação no navegador é OBRIGATÓRIA** — e aqui ela é o teste, porque a
mudança é puramente visual. **Verifique nos dois temas** (claro e escuro): há
histórico neste projeto de correção de tema que não alcançou variantes
(`html.light` não retintava tudo), então mexer em cor de cabeçalho pede olhar
os dois.

## Escopo

**In scope**:
- `web/app-painel.js` — **apenas** os cabeçalhos das linhas 200 e 343
- `web/admin.php` — o cabeçalho da linha 76

⚠️ **`web/app-painel.js` tem `tracking-wider` em mais dois lugares — linhas 83
e 320 — que NÃO são cabeçalhos de tabela**, e sim rótulos `<p>`:

```js
83:  <p class="text-[11px] uppercase tracking-wider text-slate-500">${esc(rotulo)}</p>
320: <p class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">${i + 1}. ${esc(PAN_LABEL[e])}</p>
```

Deixe as duas **exatamente como estão**. Se você fizer um "substituir tudo" de
`tracking-wider` no arquivo, vai mexer nelas — e o padrão de Clientes & Vendas
é sobre **tabelas**, não sobre todo texto em maiúsculas do site.

**Out of scope** (NÃO toque):
- `web/app-gestao.js:1186` — é do plano 217.
- `web/ficha.php:226` e `web/app-ficha.js:403` — grade de tamanhos, dimensionada
  para impressão.
- As 14 tabelas já conformes.
- `web/tailwind-config.js` e `web/theme.css` — não é preciso classe nova.
- O `sticky top-0` / `background` inline (painel:200) e a `border-b border-line`
  (admin:76) — são função, não tipografia.

## Git workflow

- Branch: `advisor/227-padroniza-fonte-tabelas`
- Conventional commits em português. Exemplo real:
  `fix(ficha): o ajuste de quantidade passa a receber o número, não o delta`
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: `web/app-painel.js:200`

**Como está hoje** (linha 200, na íntegra):
```js
        <thead class="sticky top-0" style="background:var(--card,#fff)"><tr class="text-[11px] uppercase tracking-wider text-slate-500 text-left">
```

**Como fica** — muda **uma palavra**, `tracking-wider` → `tracking-wide`:
```js
        <thead class="sticky top-0" style="background:var(--card,#fff)"><tr class="text-[11px] uppercase tracking-wide text-slate-500 text-left">
```

⚠️ **Preserve** `sticky top-0` e o `style="background:…"` — mantêm o cabeçalho
visível na rolagem. E **não reordene** as classes: `text-left` no fim funciona
igual; mexer nisso só engorda o diff.

ℹ️ Os `<th>` desta tabela (linhas 201-203) **já têm `font-medium`** — verificado.
Não há nada a fazer neles.

**Verify**: `node --check web/app-painel.js` → exit 0

### Passo 2: `web/app-painel.js:343`

**Como está hoje**:
```js
        <thead><tr class="text-[11px] uppercase tracking-wider text-slate-500 text-left">
```

**Como fica** — mesma troca de uma palavra:
```js
        <thead><tr class="text-[11px] uppercase tracking-wide text-slate-500 text-left">
```

ℹ️ Os `<th>` (linhas 344-346) **já têm `font-medium`**. Nada a fazer neles.

**Verify**: `node --check web/app-painel.js` → exit 0

### Passo 3: `web/admin.php:76`

**Como está hoje** (linhas 76-82, na íntegra):
```php
              <thead class="text-slate-400 border-b border-line">
                <tr class="text-left">
                  <th class="px-4 py-3 font-medium">Usuário</th>
                  <th class="px-4 py-3 font-medium">Papel</th>
                  <th class="px-4 py-3 font-medium">Status</th>
                  <th class="px-4 py-3 font-medium hidden sm:table-cell">Último acesso</th>
                  <th class="px-4 py-3 font-medium text-right">Ações</th>
```

O `<tr>` **existe** e tem só `text-left`; a cor está no `<thead>`
(`text-slate-400`, enquanto o padrão do site é `text-slate-500`).

**Como fica** — a tipografia desce para o `<tr>`, a `border` fica no `<thead>`:
```php
              <thead class="border-b border-line">
                <tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
```

⚠️ **Preserve** `border-b border-line` (é o separador visual).
ℹ️ Os cinco `<th>` **já têm `font-medium`** — não os toque.

⚠️ Esta é a única das três em que o texto muda de **tamanho** (passa a
`text-[11px]`) e vira **maiúsculas**. Confira no navegador que as cinco colunas
ainda cabem sem quebrar o layout, inclusive a coluna "Último acesso", que é
`hidden sm:table-cell`.

**Verify**: `php -l web/admin.php` → sem erro

### Passo 4: verificar no navegador (obrigatório)

1. `php -S 127.0.0.1:8080 -t web`
2. Abra a aba **Clientes & Vendas** da Gestão e deixe-a aberta noutra janela
   como referência visual.
3. Compare, uma a uma:
   - [ ] **Processos** (`painel.php`) — as duas tabelas: o espaçamento entre
         letras do cabeçalho fica igual ao de Clientes (a diferença é sutil,
         `0.025em` contra `0.05em`; compare lado a lado).
   - [ ] Na tabela com cabeçalho fixo, ele **continua grudado no topo** ao
         rolar (o `sticky` não se perdeu).
   - [ ] **Admin** (`admin.php`) — cabeçalho agora menor e em maiúsculas, no
         padrão; a **linha separadora embaixo continua lá**; e as **cinco
         colunas ainda cabem** sem quebrar (inclusive "Último acesso").
   - [ ] Nenhum cabeçalho ficou em **negrito** (todos os `<th>` já tinham
         `font-medium` antes; se algum aparecer em bold, você removeu a classe
         sem querer).
   - [ ] A **grade de tamanhos da Ficha** continua exatamente como estava
         (você não deve tê-la tocado).
4. Troque para o **tema claro** e repita as três primeiras verificações:
   - [ ] cabeçalhos legíveis e no padrão também no claro.
5. Console (F12): **nenhum erro**.

**Verify**: os 5 checkboxes, console limpo.

## Test plan

Mudança puramente visual, sem lógica: **não há teste automatizado a escrever**.
O teste é a comparação lado a lado do Passo 4, nos dois temas.

Rede de segurança (garante que você não mexeu na ficha impressa):
```bash
bash deploy/test-ficha-uma-pagina.sh
```
→ sem "FALHA".

## Done criteria

- [ ] `node --check web/app-painel.js` → exit 0
- [ ] `php -l web/admin.php` → sem erro
- [ ] `grep -c "tracking-wider" web/app-painel.js` → **2**
      ⚠️ **não é 0.** Hoje são 4 ocorrências, e só **duas** são suas: as dos
      `<thead>` nas linhas 200 e 343. As outras duas — linha **83** e linha
      **320** — são rótulos `<p>`, não cabeçalho de tabela, e estão **fora do
      escopo**. Se este número der 0, você mexeu em código que não devia.
- [ ] `grep -cw "tracking-wide" web/app-painel.js` → **2**
      ⚠️ use `-w` (palavra inteira). Sem ele, `grep` casa `tracking-wide`
      dentro de `tracking-wider` e o número mente — hoje, antes da mudança,
      `grep -c "tracking-wide"` já devolve 4 mesmo não havendo **nenhum**
      `tracking-wide` de verdade no arquivo.
- [ ] `grep -c "sticky top-0" web/app-painel.js` → **1** (preservado)
- [ ] `grep -c "border-b border-line" web/admin.php` → **≥ 1** (preservado)
- [ ] `grep -o "font-medium" web/app-painel.js | wc -l` → **igual ao valor de
      antes da sua mudança** (rode e anote antes de começar). Você **não deve**
      acrescentar nem remover nenhum — todos os `<th>` das três tabelas já
      tinham a classe.
- [ ] `grep -o "font-medium" web/admin.php | wc -l` → **igual ao de antes**
- [ ] `grep -c "text-slate-400" web/admin.php` → **um a menos que antes**
      (a cor do `<thead>` virou `text-slate-500` no `<tr>`)
- [ ] `git status` mostra **apenas** `web/app-painel.js` e `web/admin.php`
      modificados — em especial, **nada** de `ficha.php`, `app-ficha.js` ou
      `app-gestao.js`
- [ ] `bash deploy/test-ficha-uma-pagina.sh` → sem "FALHA"
- [ ] Os 5 checkboxes do Passo 4 confirmados nos **dois temas**, console limpo
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte se:

- O cabeçalho fixo (`sticky`) de Processos deixar de grudar no topo.
- A tabela do Admin perder a linha separadora.
- Você se vir editando `web/tailwind-config.js`, `web/theme.css`,
  `web/ficha.php` ou `web/app-ficha.js`.
- No tema claro algum cabeçalho ficar ilegível (contraste baixo) — reporte
  antes de escolher outra cor por conta própria; há histórico de ajuste de
  contraste medido neste projeto (chips a 6% de opacidade para passar 4,5:1).

## Maintenance notes

- **A regra a lembrar**: `<th>` sem classe de peso fica **bold** por padrão do
  navegador. Toda tabela nova precisa de `font-medium` no `<th>` e do conjunto
  `text-left text-[11px] uppercase tracking-wide text-slate-500` no `<tr>`.
- **O que revisar no PR**: que `sticky` e `border-b` sobreviveram — são os dois
  detalhes funcionais fáceis de perder numa troca de classes.
- **Deliberadamente fora**: extrair o cabeçalho para um helper compartilhado
  (algo como `theadPadrao(cols)`). Seria o conserto definitivo, mas mexeria nas
  19 tabelas de uma vez — diff grande, risco espalhado, e nenhuma delas está
  quebrada. Se o site ganhar muitas tabelas novas, aí vale.
