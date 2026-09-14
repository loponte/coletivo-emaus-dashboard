# Plano 281 — `aside.lg-strong` do theme.css vaza para a ficha lateral do Financeiro

> **Para o executor (FrontEnd Designer):** use `superpowers:executing-plans`, tarefa por tarefa.
> Passos com `- [ ]`. Seu contexto ZEROU: leia este arquivo inteiro antes de tocar em qualquer
> coisa. É CSS compartilhado por 14 páginas — o alcance está medido abaixo; não amplie.

**Objetivo:** a ficha lateral do Financeiro (`<aside role="dialog">` em
`web/app-financeiro-ficha.js:162`) deixa de ser esmagada a 208px de largura em telas de 1024 a
1440px (o Mac 1280×800 do operador), sem mexer no que as duas regras de `theme.css` fazem para
a sidebar.

**Arquitetura:** duas regras de `web/theme.css` (linhas 81 e 186) miram a sidebar com o
seletor `aside.lg-strong:not(#drawer-panel)`. O `:not(#id)` dá especificidade de id (1,1,1) e
a de 186 ainda tem `!important` — vence qualquer utilitário do Tailwind e até `style=""` inline.
Qualquer `<aside class="lg-strong">` que não seja o `#drawer-panel` cai nelas. A correção é
excluir diálogos das duas regras com `:not([role="dialog"])`. Um harness de Chrome headless
(iframe de viewport exato, receita de `deploy/test-ficha-cabe-1280.sh`) prova antes/depois e
guarda a sidebar contra regressão.

**Stack:** CSS puro; bash + `php -S` + Chrome headless no teste (o Chrome está em
`/Applications/Google Chrome.app`; Codex NÃO roda Chrome — este plano é do FrontEnd Designer,
não de executor sandboxado).

**Spec / origem:** achado do FrontEnd Designer na rodada 2 do Plano 279 (o drawer novo do
Tráfego usa `<div role="dialog">` justamente para desviar disto — comentário em
`web/app-relatorios-numeros.js:271-275`); pedido do operador em 14/09 (rodada 3, item 2).

## Contexto (medido em 14/09, Chrome headless, iframe de largura exata, `theme.css` de `main`)

Página sintética com os 3 asides que existem no painel + 1 do Studio:

| Elemento | 1280px | 1440px | 1441px | 1000px |
|---|---|---|---|---|
| sidebar `aside.lg-strong` (w-64) | **209** ✔ (208 + 1px borda) | 209 ✔ | 257 ✔ | 257 |
| `#drawer-panel` (w-72) | 272 ✔ | 272 ✔ | 290 ✔ | 290 |
| **ficha Financeiro `aside[role=dialog]` (max-w-2xl)** | **209 ✘** | **209 ✘** | 673 | 673 |
| Studio `#controls` `aside.lg-strong` (lg:w-80) | **210 ✘** | 210 ✘ | 322 | — |

Além da largura, a regra da linha 81 tira a sombra e a borda do diálogo e põe só
`border-right` (medido: `box-shadow: none`, `border-left: 0px`, `border-right: 1px`) em TODAS
as larguras — cosmético, mas é a mesma regra.

**Com a correção candidata aplicada numa cópia** (`:not([role="dialog"])` nas linhas 81 e 186):

| Elemento | 1280px | 1441px |
|---|---|---|
| sidebar | 209 ✔ (inalterada) | 257 ✔ |
| `#drawer-panel` | 272 ✔ | 290 ✔ |
| ficha Financeiro | **632** ✔ (42rem × 15px + 2px de borda; `html{font-size:15px}` na faixa compacta) | **674** ✔ |
| ficha: borda esquerda / sombra | 1px / tem ✔ | 1px / tem ✔ |
| Studio `#controls` | 210 ✘ (continua — sem `role`) | 322 |

**Alcance real do seletor** (`grep '<aside' web/`): sidebars em `web/inc/shell.php:9`,
`web/inc/shell_processos.php:26`, `web/studio.php:58`, `web/ficha-preview.html:106`
(alvos corretos); `#drawer-panel` em 4 lugares (já excluído); a ficha do Financeiro
(`app-financeiro-ficha.js:162`, a vítima); `web/studio.php:107` `#controls` (segunda vítima,
fora deste plano — ver "Fora de escopo"); `web/app-financeiro.js:137` tem um `<aside
class="card">` sem `lg-strong` (não afetado). Testes que consultam o seletor como
**querySelector** (`deploy/test-shell-paginas.sh:92`, `deploy/test-ficha-cabe-1280.sh:67`)
continuam achando a sidebar e esperando 208 — não mudam.

**Por que `:not([role="dialog"])` e não renomear a tag:** trocar o `<aside>` do Financeiro por
`<div>` conserta um caso e deixa a armadilha para o próximo diálogo; excluir `role="dialog"`
na regra conserta a classe do bug (todo diálogo acessível já carrega esse atributo) e mantém
o `<aside>` semântico. Tag não muda, `test-financeiro-ficha-dom.mjs` não muda.

## Restrições globais

- Só `web/theme.css` muda no código de produção (mais o comentário em
  `web/app-relatorios-numeros.js` que descreve o bug). Nenhum HTML/PHP/JS de layout.
- A sidebar TEM de continuar 208px (+1 borda) na faixa 1024–1440 e o `#drawer-panel` intacto —
  o harness guarda isso.
- O harness roda **sem rede** (sem Tailwind CDN): página sintética com `style=""` inline
  reproduz o bug porque a regra 186 tem `!important` — inline perde para `!important`.
- PT-BR com acentos nos comentários; commit sem `Co-Authored-By`.

## Mapa de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `deploy/test-aside-dialog-1280.sh` | NOVO — harness headless: 9 checks, falha antes / passa depois |
| `web/theme.css:81` e `:186` | `:not([role="dialog"])` nas duas regras + comentário |
| `web/app-relatorios-numeros.js:271-275` | atualizar o comentário (a regra já não pega diálogo) |

---

### Tarefa 1: harness que prova o bug (`deploy/test-aside-dialog-1280.sh`)

**Arquivos:**
- Criar: `deploy/test-aside-dialog-1280.sh`

**Interfaces:**
- Produz: script executável que sai 0 só quando as 9 medidas batem; usa `web/theme.css` do
  repo (não uma cópia).

- [ ] **Passo 1: criar o arquivo**

```bash
#!/usr/bin/env bash
# Plano 281 — `aside.lg-strong:not(#drawer-panel)` (theme.css:81 e :186) mira a sidebar, mas
# casa com QUALQUER <aside class="lg-strong">: a ficha lateral do Financeiro
# (app-financeiro-ficha.js:162, <aside role="dialog">) virava 208px entre 1024 e 1440px de
# viewport. Este harness mede com Chrome headless numa página sintética SEM rede (só o
# theme.css do repo + style inline; a regra 186 tem !important, então inline perde de
# propósito — é isso que reproduz o bug). O iframe de largura exata é o truque de
# test-ficha-cabe-1280.sh: --window-size NÃO é o viewport no headless novo.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB="$(cd "$DIR/.." && pwd)/web"
W="$(mktemp -d)"; PORT=8233
trap 'kill "${SRV_PID:-0}" 2>/dev/null || true; rm -rf "$W"' EXIT
falhas=0
check() { if [ "$2" = "$3" ]; then echo "  ok  $1"; else echo "  FALHA  $1: got='$2' esperado='$3'"; falhas=$((falhas+1)); fi; }

CHROME=""
for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
         "$(command -v google-chrome || true)" "$(command -v chromium || true)"; do
  [ -x "$c" ] && CHROME="$c" && break
done
[ -n "${CHROME:-}" ] || { echo "FALHA: Chrome não encontrado — este teste precisa de navegador"; exit 1; }

mkdir -p "$W/serve"; cp "$WEB/theme.css" "$W/serve/theme.css"
cat > "$W/serve/pagina.html" <<'HTML'
<!doctype html><html><head><link rel="stylesheet" href="theme.css"></head><body style="margin:0">
<div style="display:flex;min-height:100vh">
  <aside id="sidebar" class="lg-strong" style="width:16rem;flex-shrink:0;position:sticky;top:0;height:100vh">sidebar</aside>
  <main style="flex:1">conteúdo</main>
</div>
<div id="drawer" style="position:fixed;inset:0;z-index:50"><aside id="drawer-panel" class="lg-strong" style="position:absolute;left:0;top:0;height:100%;width:18rem;max-width:82%">menu mobile</aside></div>
<div id="fin-drawer" style="position:fixed;inset:0;z-index:60;display:flex">
  <aside id="fin-aside" role="dialog" aria-modal="true" class="lg-strong" style="position:relative;margin-left:auto;height:100%;width:100%;max-width:42rem">ficha do Financeiro</aside>
</div>
<script>
setTimeout(() => {
  const g = (id) => document.getElementById(id), cs = (el) => getComputedStyle(el);
  const w = (id) => Math.round(g(id).getBoundingClientRect().width);
  const m = { vw: innerWidth, sidebar_w: w('sidebar'), drawer_panel_w: w('drawer-panel'), fin_w: w('fin-aside'),
    fin_border_left: cs(g('fin-aside')).borderLeftWidth,
    fin_shadow: cs(g('fin-aside')).boxShadow === 'none' ? 'none' : 'tem' };
  const pre = document.createElement('pre'); pre.id = 'medidas'; pre.textContent = JSON.stringify(m);
  // dentro do iframe de tamanho exato, escreve no documento PAI (mesma origem): é o pai que o --dump-dom lê
  (window.parent !== window ? window.parent.document.body : document.body).appendChild(pre);
}, 300);
</script></body></html>
HTML
php -S "127.0.0.1:$PORT" -t "$W/serve" > "$W/srv.log" 2>&1 &
SRV_PID=$!; disown; sleep 1   # disown: sem ele o bash imprime "Terminated" quando o trap mata o servidor

medir() { # largura -> imprime chave=valor
  printf '<!doctype html><body style="margin:0"><iframe src="pagina.html" width="%s" height="700" style="border:0;display:block"></iframe></body>' "$1" > "$W/serve/wrap-$1.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=2000,1000 --virtual-time-budget=4000 \
    --dump-dom "http://127.0.0.1:$PORT/wrap-$1.html" 2>/dev/null > "$W/dom-$1.html" || true
  php -r '$d=file_get_contents($argv[1]); if(!preg_match("#<pre id=\"medidas\">(.*?)</pre>#s",$d,$m)){echo "sem_medidas=1\n";exit;}
    foreach(json_decode(html_entity_decode($m[1]),true) as $k=>$v) echo "$k=$v\n";' "$W/dom-$1.html"
}
v() { grep "^$2=" "$1" | cut -d= -f2; }

echo "== 1280 (faixa compacta 1024–1440: html 15px, sidebar 208)"
medir 1280 > "$W/m1280.txt"; tr '\n' ' ' < "$W/m1280.txt"; echo
check 'medidas coletadas a 1280' "$(v "$W/m1280.txt" sem_medidas)" ''
check 'viewport é 1280' "$(v "$W/m1280.txt" vw)" '1280'
check 'sidebar continua 208 (+1 de borda) — regra 186 intacta' "$(v "$W/m1280.txt" sidebar_w)" '209'
check '#drawer-panel intacto (18rem × 15px + 2)' "$(v "$W/m1280.txt" drawer_panel_w)" '272'
check 'ficha do Financeiro tem 42rem (× 15px + 2), não 208' "$(v "$W/m1280.txt" fin_w)" '632'
check 'ficha mantém a borda de .lg-strong (regra 81 não a zera)' "$(v "$W/m1280.txt" fin_border_left)" '1px'
check 'ficha mantém a sombra de .lg-strong' "$(v "$W/m1280.txt" fin_shadow)" 'tem'

echo "== 1441 (fora da faixa: html 16px)"
medir 1441 > "$W/m1441.txt"; tr '\n' ' ' < "$W/m1441.txt"; echo
check 'sidebar volta a 16rem (+1)' "$(v "$W/m1441.txt" sidebar_w)" '257'
check 'ficha do Financeiro tem 42rem × 16px + 2' "$(v "$W/m1441.txt" fin_w)" '674'

if [ "$falhas" = 0 ]; then echo 'test-aside-dialog-1280: TODOS OS CHECKS PASSARAM'; else exit 1; fi
```

- [ ] **Passo 2: dar permissão e rodar contra o `theme.css` atual — TEM de falhar em 4**
(rodado pelo Planejador em 14/09 com este script exato: 5 ok, 4 FALHA, exit 1)

Rodar: `chmod +x deploy/test-aside-dialog-1280.sh && bash deploy/test-aside-dialog-1280.sh`
Esperado: `FALHA ficha do Financeiro tem 42rem ... got='209' esperado='632'`,
`FALHA ficha mantém a borda ... got='0px'`, `FALHA ficha mantém a sombra ... got='none'`,
`FALHA ficha do Financeiro tem 42rem × 16px + 2: got='673' esperado='674'` (a 1441 só falta
1px: é a borda esquerda que a regra 81 zera); os outros 5 `ok` (inclusive `sidebar 209` e
`drawer 272`). Se a sidebar NÃO der 209 aqui, o harness está medindo errado — pare e conserte
o harness antes do CSS.

- [ ] **Passo 3: commit do harness sozinho** (o vermelho fica registrado no histórico):

```bash
git add deploy/test-aside-dialog-1280.sh
git commit -m "Plano 281: harness headless prova que aside.lg-strong esmaga a ficha do Financeiro a 1280 (3 falhas esperadas)"
```

---

### Tarefa 2: a correção (`web/theme.css`)

**Arquivos:**
- Modificar: `web/theme.css:78-81` e `:183-186`

- [ ] **Passo 1: linha 81.** Trocar o bloco de comentário + regra por:

```css
/* Plano 263: com Páginas + ações + lista, a sidebar passava dos 710px úteis de um
   Mac 1280×800 e o que ficava embaixo era inalcançável — o aside é h-screen sticky
   sem rolagem própria.
   Plano 281: `:not([role="dialog"])` — o `:not(#id)` dá especificidade de id a esta regra e
   ela casava com QUALQUER aside.lg-strong, inclusive a ficha lateral do Financeiro
   (app-financeiro-ficha.js), que perdia borda e sombra. Diálogo acessível sempre tem role. */
aside.lg-strong:not(#drawer-panel):not([role="dialog"]) { box-shadow: none; border: 0; border-right: 1px solid var(--hairline); overflow-y:auto; }
```

- [ ] **Passo 2: linha 186.** Dentro do `@media (min-width: 1024px) and (max-width: 1440px)`:

```css
  /* Plano 281: sem o :not([role="dialog"]), o !important esmagava a ficha do Financeiro a 208px
     nesta faixa (medido: 209px a 1280, contra os 632 de max-w-2xl). */
  aside.lg-strong:not(#drawer-panel):not([role="dialog"]) { width: 208px !important; }
```

- [ ] **Passo 3: rodar o harness — 9 de 9**

Rodar: `bash deploy/test-aside-dialog-1280.sh`
Esperado: `test-aside-dialog-1280: TODOS OS CHECKS PASSARAM`.

- [ ] **Passo 4: regressão nos testes que já medem a sidebar (precisam de Chrome)**

Rodar: `bash deploy/test-shell-paginas.sh && bash deploy/test-ficha-cabe-1280.sh && bash deploy/test-tema-271.sh`
Esperado: os três passam como antes (`sidebar 208px a 1280` continua `ok` em cada página).

- [ ] **Passo 5: prova visual na ficha real do Financeiro (bancada).** Subir a bancada de
`deploy/test-financeiro-espelho.sh` (config sintética + sessão forjada) e abrir
`financeiro.php` a 1280×700, clicar no lápis de uma conta: a ficha lateral tem de ocupar
~632px à direita com borda e sombra, não uma coluna de 208px. Screenshot em
`$CLAUDE_JOB_DIR/tmp/financeiro-ficha-1280.png` (não versionar). Repetir a 1441 (674px).

- [ ] **Passo 6: commit**

```bash
git add web/theme.css
git commit -m "Plano 281: regras da sidebar em theme.css deixam de casar com aside[role=dialog] (ficha do Financeiro voltava a 208px entre 1024 e 1440)"
```

---

### Tarefa 3: comentário que descrevia o bug (`web/app-relatorios-numeros.js`)

**Arquivos:**
- Modificar: `web/app-relatorios-numeros.js:271-275`

- [ ] **Passo 1:** trocar o parágrafo "O painel é `<div role="dialog">`, e NÃO `<aside>`…" por:

```js
   O painel é <div role="dialog">. Até o Plano 281, theme.css:81/186 (`aside.lg-strong:not(#drawer-panel)`)
   casava com qualquer aside dessa classe e esmagava um <aside> a 208px entre 1024 e 1440px;
   hoje a regra exclui [role="dialog"], então <aside> também serviria — o <div> fica por já
   estar testado, não por necessidade. */
```

- [ ] **Passo 2:** `node --check web/app-relatorios-numeros.js` → sem saída.

- [ ] **Passo 3: commit**

```bash
git add web/app-relatorios-numeros.js
git commit -m "Plano 281: comentário do drawer do Tráfego deixa de apontar um bug que já não existe"
```

---

### Tarefa 4: publicação (Git Manager)

- [ ] PR para `main`: `Plano 281: theme.css — regras da sidebar não pegam mais aside[role=dialog]`.
  Corpo: tabela de medidas antes/depois (acima), lista das 14 páginas que carregam `theme.css`
  e por que nenhuma muda (só diálogos são excluídos; sidebar e drawer mobile medidos iguais).
- [ ] Depois do merge, `deploy.yml` publica `theme.css`. Conferir em produção a 1280
  (`painelemaus.site/financeiro.php`, lápis numa conta) — a ficha abre larga.
- [ ] Cache: `theme.css` é servido sem hash na URL; se o operador ainda vir 208px, é
  hard-refresh (Cmd+Shift+R), não regressão. Confirmar com `curl -sI` que o arquivo publicado
  contém `role="dialog"` (`curl -s https://painelemaus.site/theme.css | grep -c 'role="dialog"'` → 2).

## Fora de escopo (decidido — registrar, não fazer aqui)

- **Studio `#controls`** (`web/studio.php:107`, `<aside class="w-full lg:w-80 … lg-strong">`):
  medido a 210px em vez de 322 na faixa compacta, e com `border-right` em vez do `lg:border-l`
  que o markup pede. Mesma causa, sem `role`. Conserto certo é dar às 4 sidebars uma classe
  própria (ex.: `app-sidebar`) e apontar as duas regras para ela — toca `shell.php`,
  `shell_processos.php`, `studio.php`, `ficha-preview.html` e os 2 testes que usam o seletor.
  Fica para um plano próprio quando o Studio for mexido.
- Trocar o `<aside>` do Financeiro por `<div>`: descartado (conserta um caso, deixa a armadilha).

## Auto-revisão do plano

- Cobertura: harness (T1) → correção (T2) → comentário (T3) → publicação (T4). O item
  "alcance real do seletor" está no Contexto com todos os `<aside>` do `web/` listados.
- Números do harness são os medidos hoje, não estimados (209/272/632/674/257).
- Sem placeholder: o script do harness está inteiro; as duas regras novas estão literais.
