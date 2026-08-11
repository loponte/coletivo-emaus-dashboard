# Plano 211: A ficha para de sair em duas páginas (página 1 em branco) na impressão

> **Instruções para o executor**: siga o plano passo a passo. Rode TODA verificação
> e confirme o resultado esperado antes de ir para o próximo passo. Se qualquer
> item de "STOP conditions" acontecer, pare e reporte — não improvise. Ao terminar,
> atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 5426527..HEAD -- web/ficha.php web/theme.css web/ficha-sheet.css`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir. Divergiu = STOP.

## Status

- **Prioridade**: P1
- **Esforço**: **S** (a correção são 2 linhas de CSS; o teste é o trabalho)
- **Risco**: LOW (mexe só dentro do bloco `@media print`; a tela não é afetada)
- **Depende de**: nenhum — independente dos planos 208, 209 e 210
- **Categoria**: bug
- **Planejado em**: commit `5426527`, 2026-08-10

## Por que isso importa

O operador relatou: *"o pdf está ficando com 2 páginas para impressão"*.

Reproduzi e medi. **É pior do que 2 páginas: a página 1 sai EM BRANCO e a ficha
inteira vai para a página 2.** Todo "Exportar PDF" desperdiça uma folha, e quem
imprime na fábrica precisa descartar a primeira.

Isto foi **provado com Chrome headless de verdade**, não deduzido:

```
$ chrome --headless --print-to-pdf=ficha.pdf http://127.0.0.1:PORT/ficha.php
$ (contagem dos objetos /Type /Page e do tamanho do content stream de cada página)

  == ANTES ==
  página 1: conteúdo descomprimido =     211 bytes   <- EM BRANCO
  página 2: conteúdo descomprimido =    3108 bytes   <- a ficha
```

### A causa, medida

`#print-root` é `position:absolute; left:0; top:0` no bloco de impressão. Mas
`position:absolute` se ancora no **ancestral posicionado mais próximo**, não na
página. E o card que envolve a pré-visualização (`web/ficha.php:266`,
`<div class="lg rounded-2xl p-3 sm:p-4">`) é `position:relative` por causa de
`web/theme.css:37-38`:

```css
.lg, .lg-strong, .lg-solid, .card, .glass {
  position: relative;
```

Medido no navegador, com as regras de `@media print` aplicadas:

| medida | valor |
|---|---|
| `offsetParent` do `#print-root` | **`.lg rounded-2xl p-3 sm:p-4`** (não é a página) |
| topo da folha | **6,61 mm** abaixo do topo da página |
| altura da folha | 297,00 mm (A4 exato) |
| base da folha | **303,61 mm** |
| transbordo além do A4 | **6,61 mm** |

Um bloco de 297 mm que **começa** a 6,61 mm não cabe nos 297 mm da página 1. Como
a folha não pode ser quebrada, o Chrome empurra o bloco **inteiro** para a página 2
— e a página 1 fica em branco.

### O que foi testado, e o resultado de cada um

Cada variante foi injetada no HTML real da página e impressa pelo Chrome headless.
Contagem de páginas do PDF resultante:

| variante | páginas | veredito |
|---|---|---|
| **A** — baseline (código de hoje) | **2** | é o defeito |
| **B** — `.lg,.lg-strong,.lg-solid,.card,.glass{position:static}` no print | **1** | ✅ **escolhida** |
| **C** — `#print-root{position:fixed}` | **1** | funciona; saída byte-idêntica à B |
| **D** — `html,body{height:297mm;overflow:hidden}` | 1 | **rejeitada** — esconde o sintoma; se algo transbordar de verdade, corta em silêncio |
| **E** — B + `.ficha-sheet{height:296.9mm}` | 1 | os 0,1 mm não são necessários; B sozinha basta |

**B e C produzem exatamente o mesmo PDF** (content stream de 2.972 bytes nas duas).
O plano escolhe **B** porque ela conserta a *causa* (o bloco de contenção errado)
usando comportamento CSS trivial e universal. `position:fixed` em mídia paginada é
menos uniformemente implementado entre navegadores, e a ficha é o artefato que vai
para o chão de fábrica — não é lugar de depender de canto de especificação.

Também verifiquei que a correção **não depende do diálogo de impressão**: com
"cabeçalhos e rodapés" LIGADO o resultado continua 1 página e 2.972 bytes, porque o
`@page{ margin:0 }` não deixa margem onde o cabeçalho caberia.

### Sobre exportar JPEG em vez de PDF

O operador sugeriu trocar o PDF por um JPEG *"pra sair certinho"*. **Não é
necessário para este defeito** — a causa é o bloco de contenção, e o conserto são 2
linhas de CSS, medidas e provadas acima.

Um exportador JPEG custaria muito mais: rasterizar a folha exige ou uma dependência
externa (este repo não tem npm nem build, e a página tem CSP/asset fixo) ou um
segundo renderizador em canvas duplicando cada overlay — dois renderizadores para
manter em sincronia, e texto rasterizado imprime **pior** que vetor. Além disso o
defeito de posicionamento continuaria vivo na pré-visualização.

**Não implemente exportação JPEG neste plano.** Se o operador quiser a imagem para
outra finalidade (mandar a ficha por WhatsApp para o chão de fábrica, por exemplo),
isso é uma funcionalidade nova e merece plano próprio.

## Estado atual

`web/ficha.php:55-66` — o bloco de impressão inteiro, como está hoje:

```css
    @media print{
      @page{ size:A4 portrait; margin:0; }
      html,body{ background:#fff !important; }
      *{ -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
      body *{ visibility:hidden !important; }
      #print-root, #print-root *{ visibility:visible !important; }
      #print-root{ position:absolute; left:0; top:0; margin:0; padding:0; width:210mm; max-width:none !important; }
      .ficha-sheet{ width:210mm; height:297mm; aspect-ratio:auto; border-radius:0; box-shadow:none; }
      .ov-img .ph{ display:none !important; }     /* sem moldura tracejada no PDF */
      .ov-cor.empty{ display:none !important; }   /* círculo de cor vazio não imprime */
      .no-print{ display:none !important; }
    }
```

`web/theme.css:37-42` — a origem do bloco de contenção indesejado:

```css
.lg, .lg-strong, .lg-solid, .card, .glass {
  position: relative;
  background: var(--surface);
  border: 1px solid var(--hairline);
  box-shadow: var(--card-shadow);
}
```

`web/ficha.php:264-271` — onde o `#print-root` vive (note o `.lg` envolvendo):

```html
            <div class="lg rounded-2xl p-3 sm:p-4">
              <div id="print-root" class="mx-auto" style="max-width:760px">
                <div class="ficha-sheet" id="sheet">
                  <img class="plate" src="assets/ficha_walk_2026v3_plate.png" alt="Ficha de produção Emaús/Walk" />
```

O gatilho — `web/app-ficha.js:522-527`, sem biblioteca de PDF, é o `print()` do
navegador:

```js
// Exportar PDF: numa ficha nova ainda não salva não há id → não há link → não há
// QR. Salva primeiro (que gera o QR) e só então imprime. window.print() é síncrono.
async function exportPDF() {
  if (SRV && !CURRENT_ID) { await saveFicha(); }
  window.print();
}
```

Ligado em `web/app-ficha.js:1085` (`#btn-pdf`) e `:1087` (`#btn-pdf-top`).

⚠️ `web/painel.php` **não tem bloco `@media print`** (`grep -n "@media print" web/painel.php`
→ vazio). Imprimir a partir da página Processos nunca foi um fluxo suportado —
**não** é escopo deste plano.

### Convenção da casa

Os testes deste repo são shell + `php -S` com config e sqlite sintéticos — veja
`deploy/test-processos-colunas.sh` (forja de sessão, `db_migrate` disparado por um
POST com token errado) e `deploy/test-op-qr.sh`. Siga esse formato.

## Comandos que você vai precisar

**Rode tudo a partir da raiz do worktree.**

| Objetivo | Comando | Esperado |
|---|---|---|
| Sintaxe PHP | `php -l web/ficha.php` | `No syntax errors detected` |
| Teste NOVO | `bash deploy/test-ficha-uma-pagina.sh` | sem `FALHOU` |
| Regressão | `bash deploy/test-processos-colunas.sh` | sem `FALHOU` |

Chrome está em `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` nesta
máquina (confirmado). Não há `pdftoppm`/`poppler`; a contagem de páginas se faz
lendo o `/Count` do PDF, sem dependência externa.

## Escopo

**Em escopo**:
- `web/ficha.php` — **só** o bloco `@media print` (`:55-66`)
- `deploy/test-ficha-uma-pagina.sh` (**criar**)
- `plans/README.md` (linha de status)

**Fora de escopo** (NÃO toque):
- `web/theme.css` — `.lg{position:relative}` está certo **para a tela** (é o que
  segura os overlays dos cards). O conserto é neutralizá-lo só na impressão.
- `web/ficha-sheet.css` — a folha em si está correta: 210 × 297 mm exatos.
- `web/app-ficha.js` — `exportPDF()` não muda. Continua `window.print()`.
- `web/painel.php` — imprimir de lá não é fluxo suportado (não tem `@media print`).
- **Exportação JPEG/canvas** — ver a seção acima. Não é necessária e não está pedida
  neste plano.
- `.github/workflows/testes.yml` — o teste novo exige navegador e o CI deste repo
  não tem passo de browser. Ver "Notas de manutenção".

## Git

- Branch: `advisor/211-ficha-uma-pagina`, a partir do `main`.
  ⚠️ Se você recebeu este repositório dentro de um worktree de planejamento
  (`.claude/worktrees/…`), **não trabalhe nele**.
- Estilo: `fix(ficha): impressão para de gerar uma página em branco antes da folha`
- **Não** faça push nem abra PR a menos que o operador tenha pedido.
- `plans/` é gitignored mas versionado à força: `git add -f plans/README.md`.

## Passos

### Passo 1: Neutralizar o bloco de contenção na impressão

Em `web/ficha.php`, dentro do bloco `@media print` (`:55-66`), acrescente a regra
**antes** da linha do `#print-root` (a ordem não importa para o CSS, mas ler assim é
mais claro):

```css
      /* O #print-root é position:absolute, e absolute se ancora no ancestral
         POSICIONADO mais próximo — não na página. O card que envolve a
         pré-visualização é .lg, que é position:relative (theme.css:37-38), então a
         folha começava 6,61 mm abaixo do topo. Uma folha de 297 mm que começa a
         6,61 mm não cabe na página 1, e o navegador empurrava o bloco INTEIRO para
         a página 2 — saía uma folha em branco na frente, toda vez.
         Na impressão esses cards são só embalagem (o conteúdo deles é no-print),
         então tirá-los do jogo devolve a página como bloco de contenção. */
      .lg, .lg-strong, .lg-solid, .card, .glass{ position:static !important; }
```

**Não** mexa em mais nada do bloco. O `#print-root{ position:absolute; left:0; top:0 }`
continua igual — agora ancorado na página, que é o que ele sempre quis.

**Verifique**:
- `php -l web/ficha.php` → `No syntax errors detected`
- `grep -cF 'position:static !important' web/ficha.php` → `1`
- `git diff --stat web/ficha.php` → **1 arquivo**, e o diff cabe em ~12 linhas

### Passo 2: Escrever `deploy/test-ficha-uma-pagina.sh`

O teste tem que **imprimir de verdade** e contar páginas. A receita abaixo foi
executada e validada durante o planejamento — siga-a.

Estrutura (modele a forja de sessão em `deploy/test-processos-colunas.sh:28-52`):

1. `mktemp -d`, montar `painel-config.php` sintético (mesmas chaves do
   `test-processos-colunas.sh`), subir `php -S 127.0.0.1:$PORT -t web`.
2. Disparar o `db_migrate`:
   `curl -s -o /dev/null -X POST -H "Authorization: Bearer errado" -d '[]' "http://127.0.0.1:$PORT/api/webhook_loja_produto.php"`
3. Forjar a sessão (o usuário OWNER é semeado pelo migrate, `role=admin`):
   ```bash
   UID_=$(sqlite3 "$W/app.sqlite" 'SELECT id FROM users WHERE active=1 LIMIT 1')
   NOW=$(date +%s)
   printf 'uid|i:%s;login_at|i:%s;seen_at|i:%s;csrf|s:8:"tttttttt";' "$UID_" "$NOW" "$NOW" > "$W/sessions/sess_t211"
   ```
4. ⚠️ **O Chrome headless não consegue usar essa sessão**: `login.php` emite um
   `PAINELSID` HttpOnly próprio, e não há como injetar cookie pela linha de comando.
   A saída (validada): **capturar o HTML já renderizado com `curl` autenticado** e
   servi-lo estático com um `<base>` apontando para o servidor da app, para que
   `theme.css`, `ficha-sheet.css` e `assets/` continuem resolvendo:
   ```bash
   curl -s -b "PAINELSID=t211" "http://127.0.0.1:$PORT/ficha.php" \
     | sed 's|<head>|<head><base href="http://127.0.0.1:'"$PORT"'/">|' > "$W/serve/ficha.html"
   php -S 127.0.0.1:$PORT2 -t "$W/serve" &
   ```
5. Imprimir e contar:
   ```bash
   "$CHROME" --headless --disable-gpu --no-pdf-header-footer \
     --print-to-pdf="$W/ficha.pdf" "http://127.0.0.1:$PORT2/ficha.html"
   PAGS=$(php -r '$d=file_get_contents($argv[1]); preg_match("#/Count\s+(\d+)#", $d, $m); echo $m[1] ?? 0;' "$W/ficha.pdf")
   ```
6. Localizar o Chrome com fallback, e **falhar alto** se não achar (não pule em
   silêncio — teste que se auto-desliga é teatro):
   ```bash
   for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
            "$(command -v google-chrome || true)" "$(command -v chromium || true)"; do
     [ -x "$c" ] && CHROME="$c" && break
   done
   [ -n "${CHROME:-}" ] || { echo "FALHOU: Chrome não encontrado — este teste precisa de navegador"; exit 1; }
   ```

Casos:

| # | O que prova | Como |
|---|---|---|
| 1 | **a ficha imprime em 1 página** | `/Count` do PDF = `1` |
| 2 | **a página tem conteúdo** (não é 1 página em branco) | tamanho do PDF > 100 KB, ou o content stream da página > 1000 bytes |
| 3 | o papel é A4 retrato | `/MediaBox` ≈ `[0 0 595 842]` pt (±2) |

⚠️ O caso 2 existe porque "1 página" sozinho passaria se a folha sumisse de vez.

**Verifique**: `bash deploy/test-ficha-uma-pagina.sh` → os 3 casos `ok:`, sem `FALHOU`

**Prova de mutação (obrigatória — cole a saída no relatório)**: reverta
temporariamente o passo 1 (remova a linha `position:static`), rode o teste e
confirme que o **caso 1 FALHA com `/Count` = 2**. Depois desfaça. Sem isso você não
sabe se o teste mede alguma coisa — durante o planejamento o baseline deu
exatamente `2` páginas, com a página 1 de 211 bytes.

### Passo 3: Conferir no navegador de verdade

O teste roda em headless. Confirme uma vez no Chrome que o operador usa:

1. Abrir `ficha.php`, preencher alguns campos (cliente, ref, e números na grade).
2. Clicar em **Exportar PDF**.
3. Na prévia do diálogo: **1 página**, sem folha em branco na frente.
4. A folha ocupa a página inteira — nada cortado, nada reduzido, a grade de tamanhos
   e os totais visíveis.
5. Salvar como PDF e abrir: continua 1 página.
6. A **pré-visualização na tela** continua igual a antes (a correção é só `@media print`).

Cole no relatório o que observou nos 6 itens.

## Plano de teste

- **Novo**: `deploy/test-ficha-uma-pagina.sh`, 3 casos, com Chrome headless.
- **Prova de mutação** do passo 2 — a única evidência de que o caso 1 afirma algo.
- **Regressão**: `bash deploy/test-processos-colunas.sh` (não deve ser afetado; a
  mudança é CSS de impressão).
- **Manual**: passo 3, no navegador do operador.

## Critérios de conclusão

Comandos (1-5) + entregáveis do relatório (6-7):

- [ ] `php -l web/ficha.php` → `No syntax errors detected`
- [ ] `grep -cF 'position:static !important' web/ficha.php` → `1`
- [ ] `bash deploy/test-ficha-uma-pagina.sh` → sem `FALHOU`
- [ ] `bash deploy/test-processos-colunas.sh` → sem `FALHOU`
- [ ] `git status --porcelain -- web/ deploy/` mostra só `web/ficha.php` e
      `deploy/test-ficha-uma-pagina.sh` (⚠️ um `?? CLAUDE.md` na raiz é pré-existente)
- [ ] **Relatório**: a prova de mutação, mostrando `/Count` = `2` com o CSS revertido
- [ ] **Relatório**: os 6 itens do passo 3

## STOP conditions

Pare e reporte (não improvise) se:

- Os trechos de "Estado atual" não baterem com o código vivo.
- O teste der 1 página **mas** o caso 2 falhar (PDF pequeno demais): a folha sumiu da
  impressão em vez de caber. Isso é pior que o defeito original.
- A prova de mutação **não** derrubar o caso 1 — o teste não está medindo o defeito.
- Você concluir que precisa mexer em `web/theme.css`. O `position:relative` está
  certo para a tela; mexer lá afeta todos os cards do painel inteiro.
- Você concluir que precisa de biblioteca de PDF, de canvas ou de exportação JPEG.
  A correção é CSS; se parecer que não é, o diagnóstico deste plano está errado e eu
  quero saber antes de você escrever 200 linhas.
- No passo 3, a folha sair reduzida ("ajustar à página") mesmo com 1 página — seria
  outro defeito, não coberto aqui; reporte com print do diálogo.

## Notas de manutenção

- **Por que a regra é tão ampla** (`.lg,.lg-strong,.lg-solid,.card,.glass`): é a
  lista exata de `theme.css:37`. Na impressão esses elementos são embalagem — o
  conteúdo deles é `no-print` — então torná-los `static` não tem efeito visual.
  Se um dia um wrapper NOVO com `position:relative` entrar entre o `#print-root` e o
  `<body>`, o defeito volta. **O teste do passo 2 é o que pega isso** — é o motivo de
  ele existir.
- **Alternativa equivalente**: `#print-root{ position:fixed }` produz PDF idêntico
  (medido) e é imune a wrapper novo, mas depende de `position:fixed` em mídia
  paginada, que varia entre navegadores. Se a regra ampla um dia incomodar, essa é a
  troca, e vale testar em Safari e Firefox antes.
- **Adiado de propósito — o teste NÃO entra no CI.** Ele precisa de navegador, e
  `.github/workflows/testes.yml` não tem passo de browser hoje. Acrescentar um é
  escopo próprio (instalar Chrome no runner, decidir o que fazer quando ele falhar
  por versão). Enquanto isso, o teste é **local** e quem mexer no bloco de impressão
  tem que rodá-lo à mão. Isto está registrado para não parecer esquecimento.
- **O que o revisor deve olhar com lupa**: (a) que a mudança está **dentro** do
  `@media print` e nada vazou para a tela; (b) que `#print-root` continua
  `position:absolute` (não vire `fixed` sem o teste em outros navegadores);
  (c) que o teste tem o caso 2 — sem ele, "1 página em branco" passaria verde.
- **`web/painel.php` continua sem `@media print`.** Se um dia alguém quiser imprimir
  a ficha a partir da página Processos, vai precisar do bloco lá também — e do mesmo
  cuidado com bloco de contenção.
