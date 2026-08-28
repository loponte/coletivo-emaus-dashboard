# 246 — "Já chamados" é UMA lista só nas três telas

## Pedido do operador (28/08/2026)

> o "já chamados" não está sincronizado com o leads nem com sugestão de whatsapp, cada
> um tem uma info diferente, junte todas as infos. E em todos terem marcados se já
> foram chamados e qual vendedor foi chamado.

Hoje (medido no `app.sqlite` de produção em 28/08): **48 clientes** já chamados, todos
pela Lari — mas Clientes & Vendas mostra "Já chamados (28)" e Sugestões mostra 20,
porque cada tela filtra a lista pela `tela` em que o clique aconteceu. Leads mostra 0.
A causa é UMA linha: `fetchChamados()` manda `&tela=<tela>` e o backend honra.

Isto foi decisão do plano 236 ("abrir Já chamados em Clientes não pode vazar pra
Leads") e o operador acaba de **revertê-la**: o vendedor quer saber "quem já foi
chamado, por quem", independente de onde clicou.

## Recon (ler antes de mexer)

- `web/app-gestao.js:1376-1400` — bloco "JÁ CHAMADOS": `CHAM_STATE` (Map por tela) e
  `fetchChamados(tela, vendedor)` monta `new URLSearchParams({ lista: '1', tela })`.
- `web/api/contatos.php:118-165` — `GET ?lista=1[&vendedor=][&tela=]`: o filtro por
  `tela` é opcional; SEM ele a query já devolve a união (dedupe por cliente, contato
  mais recente primeiro, `totais.total` e `por_vendedor`).
- Os CHIPS por linha ("Lari ✓") já existem nas 3 listas e já são globais (não filtram
  por tela): `chipsContatoHtml()` em `app-gestao.js:121`, chamado em `:1091`, `:1108`
  (Clientes & Vendas) e `:1916` (Sugestões e Leads, que partilham `drawContato`). A
  fonte é `?status=1&ids=` (`contatos.php:96-113`), que NÃO tem filtro de tela. Ou
  seja: a metade "em todos terem marcados... qual vendedor" **já está no ar** — o
  plano confirma no navegador e não reescreve.
- A ficha modal já avisa "⚠️ Já chamado por <Nome>" (`contatoStatusHtml`, `:174`).
- Teste com harness pronto para `contatos.php`: `deploy/test-contatos-remover.sh`
  (sobe `php -S`, forja sessão, `posta` registrar com `tela:"clientes"`).

## Escopo de arquivos

1. `web/app-gestao.js`
   - `fetchChamados`: `new URLSearchParams({ lista: '1' })` — **sem `tela`**.
   - Reescreva o comentário do bloco (linhas 1376-1385) para dizer o contrário do que
     diz hoje: a lista é a MESMA nas 3 telas por decisão do operador (2026-08-28); o
     `CHAM_STATE` continua por tela só porque é estado de UI (aberto/fechado, filtro de
     vendedor), não porque o dado difere. Cite o plano 246.
   - Na tabela de "Já chamados" (`drawChamados`, ~linha 1440-1452) acrescente a coluna
     **"Onde"** com o rótulo da tela do último contato (`c.tela`:
     clientes→"Clientes & Vendas", sugestoes→"Sugestões", leads→"Leads") — é a
     informação que o operador pediu para "juntar", e sem ela o vendedor não sabe de
     onde o colega chamou. Coluna curta, mesmo estilo das outras.
2. `web/api/contatos.php` — só o COMENTÁRIO de cabeçalho (linhas 9-11): "`?lista=1`
   sem `tela` é a visão padrão das 3 telas desde o plano 246; `&tela=` continua aceito
   (compat/telemetria)". Código do endpoint **não muda** — o filtro opcional fica.
3. `deploy/test-contatos-remover.sh` — acrescentar, no fim do bloco de checks já
   existente e reaproveitando `posta`/`check`/sessão de admin:
   - registrar cliente `X` com `tela:"clientes"` e cliente `Y` com `tela:"leads"`;
   - `GET ?lista=1` → `totais.total` = 2 e os dois ids presentes;
   - `GET ?lista=1&tela=leads` → `totais.total` = 1 (compat preservada).
   O teste já está listado no `.github/workflows/testes.yml:144` — nada a registrar.

**NÃO tocar**: `registrarContatoWhatsapp` (continua gravando a `tela` real), a
tabela `contatos_whatsapp`, os chips, a ficha modal.

## Critérios de aceite

1. `node --check web/app-gestao.js` limpo; `php -l web/api/contatos.php` limpo.
2. `grep -cF "URLSearchParams({ lista: '1', tela })" web/app-gestao.js` → `0` e
   `grep -cF "URLSearchParams({ lista: '1' })" web/app-gestao.js` → `1`.
3. `grep -cF "Onde" web/app-gestao.js` ≥ `1` (coluna nova).
4. `bash deploy/test-contatos-remover.sh` verde, com os 3 checks novos aparecendo na
   saída. Mutação obrigatória: comente temporariamente o `if ($tela !== '')` em
   `contatos.php` → o check `&tela=leads → 1` tem de FALHAR; desfaça.
5. No navegador (bancada local ou produção depois do deploy): as 3 telas mostram o
   mesmo número em "Já chamados (N)" e a coluna "Onde" preenchida.
6. Commit único explicando o porquê (decisão do operador reverte a do plano 236).
