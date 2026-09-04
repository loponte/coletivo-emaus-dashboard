# Plano 270 — Cadastro alinhado, "Últimos cadastros" com remover (e sem cliente já do Bling), item do menu "Ficha técnica"

Data: 2026-09-04. Base: `origin/main` (`3711dfb`). Evolui o 265/266/268.

## O que o operador pediu

1. **Cadastro ainda tem coisas desalinhadas** — na linha *Pagamento* o `<select>` "Forma" e os
   campos "Vencimento"/"Valor" (gerados por `parcelasHtml()`) têm alturas e rótulos 1-2 px
   diferentes; os campos de data (`type=date`) e os `select` não fecham na mesma altura dos
   `input` de texto.
2. **Últimos cadastros**: precisa de opção de **remover** a linha; **e** se o cliente já existia
   no Bling (contato reutilizado) e não houve venda, a linha **não entra** na lista.
3. **Menu**: o item "Processos" passa a se chamar **"Ficha técnica"**, com o **mesmo ícone**
   (`factory`). Dentro da área, "Painel · Processos" vira "Painel · Ficha técnica".

## Mudanças (mínimas — nada além disto)

### A. Alinhamento (`web/theme.css`, regra `.inp`)
- Causa-raiz: `.inp` só tem `padding`; `select`, `input[type=date]` e `input` de texto
  rendem com alturas intrínsecas diferentes, e o `min-h-11` só nivela por baixo.
- Correção única, para todos os campos do Cadastro de uma vez:
  `.inp:not(textarea){ height:2.75rem; }` (44 px, = `min-h-11`). Manter `padding`.
- Em `web/app-cadastro.js`, `parcelasHtml()` (linha ~32) deve usar o MESMO `lab()`/`inp()` da
  página com as mesmas classes de rótulo (`block text-xs font-medium text-slate-400 mb-1.5`).
  Se já usa, não mexer. Confira na bancada que "Forma", "Vencimento" e "Valor" têm o mesmo
  `offsetTop` de rótulo e de campo.

### B. Últimos cadastros (`web/api/cadastro.php`, `web/app-cadastro.js`)
- `GET ?lista=1`: acrescentar
  `WHERE NOT (contato_reutilizado=1 AND bling_numero IS NULL)` — cliente que já existia no Bling
  e não gerou pedido não é "cadastro novo". Linha com pedido (`bling_numero`) continua.
- Nova ação `POST {action:'remover', id, csrf}` (sessão + csrf, como as outras; o `X-Sync-Token`
  já é recusado para qualquer ação ≠ `sync_produtos` na linha 17): valida `id` inteiro > 0,
  `DELETE FROM cadastros WHERE id=?`, `audit('cadastro_removido', $u['email'], "id=$id")`,
  responde `{ok:true}`. Só apaga a linha LOCAL (o Bling não é tocado — dizer isso no `title`).
- `loadLista()`: trocar o grid de colunas mágicas (`sm:grid-cols-[7rem_1fr_9rem_7rem_10rem]`)
  por uma **`<table>`** dentro de `<div class="overflow-x-auto">`: cabeçalho
  `Quando · Nome · WhatsApp · Pedido · Total · Por · (vazio)`, `th`/`td` com `py-2.5 px-2
  text-sm whitespace-nowrap`, nome com `max-w-[18rem] truncate`. Última coluna: botão
  `×` (`data-lucide="x"`, `min-h-9 min-w-9`, `aria-label="Remover dos últimos cadastros"`,
  `title="Remove só desta lista; não mexe no Bling"`). Clique → `confirm('Remover ... da
  lista?')` → POST → `loadLista()`. Erro → mensagem em `text-brand-red` dentro da seção.

### C. Rótulo "Ficha técnica"
- `web/inc/roles.php` linha ~202: `'painel' => ['painel.php', 'Ficha técnica', 'factory']`.
  O comentário da linha ~200 pode citar o novo nome. A entrada inativa da linha ~149 fica.
- `web/painel.php`: `<title>Emaús · Painel · Ficha técnica</title>`, `'sub' => 'Ficha técnica'`,
  `'title' => 'Painel · Ficha técnica'`.
- `web/inc/shell_processos.php`: `'Painel · Ficha técnica'` no link (linha ~6) e o sub
  "Processos" da marca (linha ~31) vira "Ficha técnica". O ícone `factory` fica.
- Testes que esperam o texto antigo: `deploy/test-menu-266.sh` (~linha 98-104: esperado
  `Ficha técnica`) e `deploy/test-processos-paginas.sh` (~linha 65: `'Painel · Ficha técnica'`).

### D. Testes (`deploy/test-cadastro.sh`)
Acrescentar, no bloco que já monta bancada e sessão:
- `lista` NÃO devolve um cadastro inserido com `contato_reutilizado=1, bling_numero=NULL`
  e DEVOLVE um com `contato_reutilizado=1, bling_numero=123`;
- `POST action=remover` sem csrf → 4xx; com csrf → `{ok:true}` e a linha some do `lista`;
- `id` inválido (`0`, `'abc'`) → 4xx.
Mutação obrigatória antes de dar por pronto: tirar o `WHERE` e o teste tem de FALHAR.

## Critérios de aceite
- `bash deploy/test-cadastro.sh`, `bash deploy/test-menu-266.sh`,
  `bash deploy/test-processos-paginas.sh`, `bash deploy/test-shell-paginas.sh` verdes.
- Bancada 1280×800 e 390×844 do `cadastro.php`: rótulos e campos da linha Pagamento alinhados;
  a tabela de últimos cadastros não vaza na horizontal (a 390 rola dentro do `overflow-x-auto`).
- `grep -rn "Processos" web/inc/roles.php web/painel.php web/inc/shell_processos.php` só acha
  comentários e a entrada inativa.

## README dos planos (`plans/README.md`, `git add -f`)
| 270 | **Cadastro alinhado + Últimos cadastros com remover** — `.inp` com altura fixa 44 px (select/date/texto iguais); lista vira tabela com cabeçalho e botão × (`POST action=remover`, só a linha local); cliente já existente no Bling sem pedido não entra na lista; item do menu "Processos" → **"Ficha técnica"** (mesmo ícone) | `theme.css`, `app-cadastro.js`, `api/cadastro.php`, `roles.php`, `painel.php`, `inc/shell_processos.php`, `test-cadastro.sh`, `test-menu-266.sh`, `test-processos-paginas.sh` | evolui o 265/266 |
