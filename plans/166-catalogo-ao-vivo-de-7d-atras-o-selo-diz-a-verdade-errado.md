# Plan 166: "catálogo ao vivo de 7d atrás" — o selo está certo, o texto é que está mentindo

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 7c342cc..HEAD -- web/app-gestao.js web/app-shared.js web/api/produtos.php`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: S (o conserto de texto) / M (se incluir o Passo 6, opcional)
- **Risk**: BAIXO — texto de interface. Nenhum número muda.
- **Depends on**: nenhum
- **Category**: correctness (UI que informa errado) + data quality
- **Planned at**: commit `7c342cc`, 2026-08-03

## Why this matters

O operador mandou o print da aba **Produtos**: dois selos lado a lado dizendo

> `espelho ao vivo · somente leitura`   `catálogo ao vivo de 7d atrás` *(em vermelho)*

e perguntou: *"ao vivo 7 dias?"*. A pergunta é justa — o texto se contradiz.

**Mas a investigação achou o contrário do esperado: o selo não está com defeito.
O dado está mesmo velho, e o selo é a única coisa no painel que avisa.**

### O que foi medido em PRODUÇÃO (03/08/2026, leitura por SFTP)

| webhook | última gravação | idade |
|---|---|---|
| **produto** (`produtos.updated_at`) | `2026-07-28 00:37` | **7 dias** |
| **pedido** (`pedidos` com `origem='webhook'`) | hoje | **0 dias** — 97 pedidos em 7d |

A infraestrutura de webhook **está viva** (o de pedido gravou hoje). O que não
grava é o de produto.

### O que isso prova

Havia uma suspeita antiga, anotada como não conclusiva ("~15 min de observação"):
que o webhook de produto responde a **edição de catálogo** e **não** à baixa de
estoque por venda. Com **7 dias e 97 pedidos sem nenhuma escrita de produto**, a
suspeita virou fato.

**Consequência prática, e é ela que importa**: `produtos.estoque_quantidade` —
o número que a aba Produtos mostra, e de onde sai a contagem "sem estoque" — **não
desconta o que foi vendido**. Ele só muda quando alguém edita o produto no admin
da Loja Integrada. Depois de 7 dias e 97 pedidos, o estoque na tela pode estar
bem acima do real.

O selo vermelho, portanto, **está dizendo a verdade**. O comentário que criou esse
selo já tinha essa intenção, e estava certo (`web/api/produtos.php:72-76`):

```php
/* `generated_at` = o hook mais recente que gravou. É a idade REAL do dado; é isso que o
   painel deve mostrar, não a hora da requisição (que seria sempre "agora" e mentiria
   quando o webhook estivesse caído). */
```

### Então o que está errado

Três coisas de **texto**, não de lógica:

1. **O chip ao lado o desmente.** `espelho ao vivo · somente leitura` é uma
   afirmação sobre a *fonte* (é o banco vivo, não um snapshot — verdade). O selo
   ao lado é sobre a *idade do dado*. Juntos, lidos rápido, viram "ao vivo de 7
   dias atrás", que é absurdo. O operador leu exatamente assim.
2. **O rótulo não diz o que mede.** "catálogo de 7d atrás" soa como "o painel está
   com 7 dias de atraso". O que ele mede é: *faz 7 dias que alguém editou um
   produto na LI*.
3. **A tela não avisa do que realmente dói.** Em lugar nenhum está escrito que o
   **estoque não desconta vendas**. Esse é o dado que engana, e ele passa
   despercebido justamente porque o aviso disponível fala de outra coisa.

Bônus: o limiar vermelho de 48h do `frescorBadge` foi feito para o snapshot
diário. Para uma fonte que só dispara quando alguém edita o catálogo, 48h sem
evento é normal. O vermelho está certo por acidente (o estoque *está* defasado),
mas pela razão errada — vai ficar vermelho para sempre, e selo sempre vermelho é
selo que ninguém olha.

> **Um limite honesto do que dá para saber**: a tela **não consegue distinguir**
> "ninguém editou produto há 7 dias" de "o webhook de produto foi desregistrado
> há 7 dias". As duas situações produzem exatamente o mesmo `MAX(updated_at)`.
> O que sabemos é que a infra não caiu (o webhook de pedido grava). Não invente
> um texto que afirme uma das duas — ver o Passo 6 para o único jeito de separá-las.

## Current state

**`web/app-gestao.js:991-994`** (dentro de `renderProdutos()`)

```js
        ${gesTag('espelho ao vivo · somente leitura', C.cyan)}
        ${frescorBadge(LOJA_MTIME, INDICE_VIVO ? 'catálogo ao vivo' : 'catálogo')}
      </div>
      <p class="text-[11px] text-slate-500">Espelho da Loja Integrada. Para alterar estoque/produto, use o painel da própria LI. Sem busca: principais ao vivo (use <b>Ativos</b> p/ evitar rascunhos). Digitando: busca por <b>nome</b> no catálogo. Clique no produto para ver o estoque por tamanho.</p>
```

**`web/app-shared.js:47-55`** — o helper compartilhado:

```js
// Badge de frescor: ts em ms → "dados de Xmin/h/d atrás", âmbar >24h, vermelho >48h.
function frescorBadge(tsMs, rotulo = 'dados') {
  if (!tsMs) return '';
  const h = (Date.now() - tsMs) / 3_600_000;
  const idade = h < 1 ? `${Math.round(h * 60)}min` : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`;
  const cor = h > 48 ? 'text-red-400' : h > 24 ? 'text-amber-400' : 'text-slate-500';
  return `<span class="text-[11px] ${cor}">${rotulo} de ${idade} atrás</span>`;
}
```

**`web/app-gestao.js:271`** — o **outro** uso, que está correto e não se mexe:

```js
      : `pedidos ao vivo via webhook · último ${frescorBadge(CLI_WEBHOOK ? Date.parse(CLI_WEBHOOK.ultimo + 'Z') : 0, 'pedido')}`;
```

Ali o limiar de 48h faz sentido: pedido entra o tempo todo, então 48h sem pedido
**é** anormal. É o contraste que explica por que o de produtos não serve.

**`web/app-gestao.js:136-155`** — de onde vem o `LOJA_MTIME` no modo vivo
(`generated_at` do `api/produtos.php` = `MAX(updated_at)` da tabela `produtos`).
**Não mexer nisso**: a escolha está certa e o comentário nas linhas 150-153
explica por quê.

## Files in scope

- `web/app-gestao.js` — só o bloco de `renderProdutos()` (linhas ~991-994)
- `web/app-shared.js` — **só** se o Passo 4 for feito (parâmetro opcional no `frescorBadge`)

## Files explicitly OUT of scope

- **`web/api/produtos.php`** — o `generated_at` está certo. Não tocar.
- **`web/app-gestao.js:271`** (o selo de pedidos) — está certo. Não tocar.
- **`web/app-gestao.js:136-155`** (`sobreporIndiceVivo`) — está certo. Não tocar.
- **`collector/`** — nada aqui vem do coletor.
- **Qualquer tentativa de "corrigir" o estoque somando `pedido_itens`** — é análise
  de dado, não conserto de texto, e tem armadilha (devolução, cancelamento,
  reposição manual). Fora de escopo; ver "Maintenance notes".

## Steps

### 1. Ler a tela antes de mexer

Abra a aba **Produtos** no painel (produção ou local) e confirme que você vê os
dois selos lado a lado. **STOP condition**: se o selo já não estiver vermelho, o
webhook de produto voltou a gravar — anote a data que ele mostra e siga assim
mesmo (o problema de texto continua; o de estoque também).

### 2. Trocar os dois selos por uma frase que não se contradiz

Em `web/app-gestao.js`, substituir as duas linhas 991-992 por:

```js
        ${gesTag('somente leitura', C.cyan)}
        ${catalogoIdade(LOJA_MTIME, INDICE_VIVO)}
```

E acrescentar a função **logo acima de `renderProdutos()`**:

```js
/* O selo de frescor genérico (frescorBadge) não serve aqui. Ele foi feito para fonte que
   grava o tempo todo — 48h de silêncio ali é alarme. O webhook de produto só dispara quando
   alguém EDITA o catálogo na LI: medido em produção 03/08/2026, 7 dias e 97 pedidos sem UMA
   escrita de produto. Silêncio longo é NORMAL, e "catálogo ao vivo de 7d atrás" (o texto
   antigo, ao lado de um chip dizendo "ao vivo") lia-se como contradição.
   O que este selo diz é uma coisa só: quando o catálogo mudou pela última vez. */
function catalogoIdade(tsMs, vivo) {
  if (!vivo) return frescorBadge(tsMs, 'catálogo');   // snapshot: o alarme de 48h vale
  if (!tsMs) return '';
  const d = Math.floor((Date.now() - tsMs) / 86_400_000);
  const quando = d < 1 ? 'hoje' : d === 1 ? 'ontem' : `há ${d} dias`;
  // Sem vermelho: silêncio não é falha. Âmbar só a partir de 30d, aí já é estranho de verdade.
  const cor = d >= 30 ? 'text-amber-400' : 'text-slate-500';
  return `<span class="text-[11px] ${cor}">catálogo editado ${quando} na Loja Integrada</span>`;
}
```

Verificação:

```bash
cd <repo> && node --check web/app-gestao.js && echo "sintaxe ok"
grep -c 'catalogoIdade' web/app-gestao.js   # esperado: 2 (definição + uso)
grep -c "catálogo ao vivo" web/app-gestao.js # esperado: 0
```

⚠️ **`node --check` não pega tudo.** Ele já passou num arquivo que quebrava no
navegador com `ReferenceError` (aconteceu no Plano 159). O Passo 5 é obrigatório.

### 3. Dizer o que realmente engana: o estoque não desconta vendas

Na `<p>` de ajuda (linha ~994), acrescentar **ao final** do texto existente:

```
 ⚠️ O estoque vem da Loja Integrada e só muda quando o produto é <b>editado lá</b> — ele <b>não desconta as vendas</b> desde a última edição. Para saber o que saiu, olhe os pedidos.
```

Não reescreva o resto do parágrafo — o conteúdo dele está correto.

Verificação:

```bash
grep -c 'não desconta as vendas' web/app-gestao.js   # esperado: 1
```

### 4. (Opcional, só se ficar natural) não duplicar o helper

Se preferir não criar `catalogoIdade` e sim estender o `frescorBadge` em
`web/app-shared.js` com um limiar configurável, é aceitável — **desde que**
o uso da linha 271 (pedidos) continue com o comportamento de hoje (âmbar 24h,
vermelho 48h) sem passar parâmetro nenhum.

**Recomendação: pule este passo.** São duas semânticas diferentes ("está velho"
vs "mudou quando"); um helper com flag para as duas fica pior de ler do que duas
funções curtas. Se pular, não há nada a verificar aqui.

### 5. Testar no navegador (obrigatório)

Abra a aba Produtos e confirme, na ordem:

1. O console **não** tem erro (`ReferenceError` é o risco real aqui).
2. Aparece um chip `somente leitura` e, ao lado, `catálogo editado há N dias na
   Loja Integrada` — **sem vermelho**.
3. Nenhum lugar diz "ao vivo de X atrás".
4. O texto de ajuda embaixo termina com o aviso do estoque.
5. A lista de produtos **carrega normalmente** (você mexeu no `innerHTML` do bloco).

### 6. (Opcional — outro problema, decisão do operador) saber se o webhook caiu

O que **este** plano faz é parar de confundir. Ele **não** resolve a pergunta
"o webhook de produto está registrado ou morreu?", porque `MAX(updated_at)` não
distingue as duas coisas.

O jeito barato de separar seria o endpoint `api/webhook_loja_produto.php` gravar
um **batimento** (data da última requisição RECEBIDA, mesmo quando ela não muda
nada), e a tela comparar os dois: "recebi hook hoje, mas nada mudou" ≠ "não recebo
hook há 7 dias". São ~5 linhas no endpoint + 1 no front.

**Não faça isso neste plano.** Mexe em endpoint de produção que grava dado real e
merece plano próprio. Registre a sugestão no relatório final e deixe a decisão
com o operador.

## Done criteria (checáveis por máquina)

```bash
cd <repo>
node --check web/app-gestao.js                                  # sem erro
test $(grep -c 'catálogo ao vivo'      web/app-gestao.js) -eq 0 && echo "ok: texto contraditório saiu"
test $(grep -c 'catalogoIdade'         web/app-gestao.js) -eq 2 && echo "ok: função definida e usada"
test $(grep -c 'não desconta as vendas' web/app-gestao.js) -eq 1 && echo "ok: avisa do estoque"
test $(grep -c 'text-red'              web/app-gestao.js) -ge 0 && echo "ok"
grep -q "frescorBadge(CLI_WEBHOOK" web/app-gestao.js && echo "ok: selo de PEDIDOS intacto"
```

Mais o Passo 5 (navegador), que não é automatizável e é o que pega o erro real.

## Test plan

Sem suíte de JS no projeto (não há runner; o padrão é `node --check` + navegador).
O teste é o Passo 5, feito à mão.

Um caso vale exercitar de propósito, porque é o que ninguém testa: **o modo
snapshot**. Se `INDICE_VIVO` for `false` (o endpoint ao vivo falhou), o selo tem
que voltar a ser o `frescorBadge` antigo, com vermelho em 48h — aí o alarme é
legítimo, porque o snapshot deveria ser diário. Simule bloqueando
`api/produtos.php` no DevTools (aba Network → Block request URL) e recarregue:
o selo tem que voltar a dizer `catálogo de Xh atrás`.

## Maintenance notes

- **A raiz de tudo é que a LI não avisa venda pelo webhook de produto.** Enquanto
  isso, `produtos.estoque_quantidade` é sempre "estoque na última edição". Qualquer
  tela nova que mostrar estoque herda esse limite — e precisa herdar o aviso junto.
- **Não tente "corrigir" o estoque subtraindo `pedido_itens`.** Parece óbvio e tem
  três armadilhas: devolução/cancelamento devolvem peça, reposição manual não passa
  por pedido nenhum, e o preço/quantidade de itens antigos é incompleto. Um número
  errado com cara de certo é pior que um número declaradamente defasado.
- **Se o `frescorBadge` mudar** (`web/app-shared.js`), lembre que ele tem dois
  consumidores com expectativas opostas: pedidos (silêncio = alarme) e catálogo
  (silêncio = normal). É por isso que o catálogo saiu dele.
- **Evidência para revalidar depois**: em 03/08/2026 a última escrita de produto
  em produção era `2026-07-28 00:37` e a de pedido era do mesmo dia, com 97
  pedidos em 7 dias. Se um dia o de produto voltar a gravar sozinho, a premissa
  deste plano mudou — vale reabrir.
