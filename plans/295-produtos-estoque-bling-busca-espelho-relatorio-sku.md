# Plano 295 — Produtos: estoque físico + virtual do Bling, busca pelo espelho, aviso corrigido, relatório de SKUs

Decisão do Loponte (24/09/2026) sobre a investigação "Produtos LI → Bling". Base: `main` atual.
Memória: `estoque-li-ja-e-o-saldo-virtual-do-bling` (11/11 SKUs: LI == saldo VIRTUAL do Bling).

## Fatos que guiam o plano
- A página Produtos (`web/produtos.php` + `app-gestao.js` seção produtos) lê a LI: lista "principais ao vivo"
  por `api/loja_proxy.php`, estoque por tamanho de `produto_estoque/{id}` (ao vivo, cache 60 s), e a BUSCA
  por nome no catálogo local `clientes.sqlite.produtos` (seed diário — 1 dia atrasado).
- O espelho do Bling `app.sqlite.bling_produtos` (Plano 265) tem 2.237 linhas (pais + variações, `codigo`,
  `nome`, `busca` normalizada, `preco`, `estoque` = saldo virtual, `imagem`), sincronizado por cron/cutucada.
- Bling: `GET /produtos?codigos[]=` (ids) + `GET /estoques/saldos?idsProdutos[]=` → `saldoFisicoTotal`
  e `saldoVirtualTotal` por produto (1 depósito, 655950089). Limite ~3 req/s (throttle em bling_client.php).
- NÃO há botão de editar produto nesta etapa (só depois do teste de ida e volta Bling→site provar).

## T1 — Físico + virtual ao abrir o produto (Programador: API; FrontEnd: layout)
- Endpoint só leitura (ex.: `api/produtos_estoque_bling.php?codigos=SKU1,SKU2,…` ou ação em arquivo já
  existente) que devolve, por SKU de variação, `{fisico, virtual}` do Bling: resolve ids pelo espelho
  `bling_produtos` (sem GET extra quando o código já está lá; `codigos[]` só para o que faltar), 1 chamada
  `estoques/saldos` com todos os ids (lotes de até 50), cache curto (`bling_cache_lembrar`, 60 s).
  Portão = o mesmo da página Produtos (`role_can(..., 'produtos')`); `session_write_close()` antes do Bling.
- Front: ao abrir o produto, cada tamanho mostra "Físico N · Virtual N" lado a lado (o número da LI deixa de
  ser o principal; se o Bling falhar, cai no número da LI com a etiqueta "LI"). Virtual negativo aparece como
  está (com cor de alerta), não como 0. SKU que não existe no Bling: "—" + dica "não encontrado no Bling".
- Legenda curta: "Físico = o que está no estoque · Virtual = o que ainda dá pra vender (desconta pedidos
  em aberto)".

## T2 — Aviso corrigido (Programador)
Trocar o texto de `app-gestao.js` (~2449, "O estoque vem da Loja Integrada e só muda quando o produto é
editado lá — ele não desconta as vendas…") por algo verdadeiro: "Estoque ao vivo do Bling: físico e virtual
por tamanho. A Loja Integrada recebe o virtual automaticamente." E o selo de frescor que hoje fala de
"catálogo editado hoje na Loja Integrada", se ficar incoerente.

## T3 — Busca pelo espelho do Bling (Programador)
- A busca por nome/SKU passa a consultar `bling_produtos` (termos em AND sobre `busca`, como o Cadastro
  faz em `bling_produtos_buscar`), agrupando variações pelo pai. Resultado mostra nome, preço, imagem e
  estoque virtual total do espelho.
- Abrir um resultado: a ficha continua vindo da LI quando existir o mesmo SKU lá (imagens/URL do site), por
  `produto?sku=` do pai/variação; sem par na LI, mostra os dados do espelho do Bling com a marca
  "só no Bling". Não pode quebrar "Quem comprou este também levou" / "X pessoas compraram" (vem de
  `pedido_itens`).
- Mostrar o frescor do espelho ("catálogo do Bling atualizado às HH:MM") a partir de `bling_produtos_sync`.

## T4 — Relatório de SKUs divergentes LI × Bling (Programador escreve; Planejador roda em produção)
- Script só leitura `deploy/relatorio-sku-li-bling.php` (CLI) que recebe os dois bancos (`--app` com
  `bling_produtos`, `--clientes` com `produtos` da LI) e gera Markdown + CSV: (a) SKU só na LI (ativos),
  (b) SKU só no Bling (situação A), (c) mesmo SKU com nome ou preço diferentes, (d) contagem por grupo.
  Normaliza caixa/espaços no SKU. Nada de rede. Teste com fixture.

## T5 — Teste de ida e volta Bling → site (Planejador, em produção, autorizado 24/09)
Produto de teste criado na LI INATIVO (`ativo:false`, SKU `TESTE-PAINEL-295`), esperar chegar ao Bling;
então mudar no Bling nome, preço e estoque (lançamento) e medir o que chega à LI e em quanto tempo;
limpeza no fim (remover na LI, inativar/remover no Bling). Resultado decide a etapa de edição.

## Integração
Worktree `Dashboard-wt/plano-295`, branch `plano-295-produtos-bling`; T1/T2/T3/T4 do Programador → FrontEnd
faz o layout de T1/T3 no mesmo PR → verificação do Planejador no navegador → Git Manager merge + deploy.
