# Plano 303 — Estoque da estampa editável: a estampa ganha estoque PRÓPRIO no Bling

**Decisão do Loponte (25/09), opção 2.** O estoque de uma estampa de composição passa a ser editável no
modal como o de qualquer produto. Ao ser editada, a estampa deixa de puxar o estoque da camiseta lisa
componente e passa a ter número próprio, controlado à mão. A tela não expõe o detalhe da lisa. Some o
texto "O estoque desta estampa vem da camiseta lisa X — ajuste lá".

## Fatos (medidos em 25/09, só leitura)
- 1.043 variações ativas de estampa têm `formato:'E'` e `estrutura:{tipoEstoque:'V', lancamentoEstoque:'',
  componentes:[{produto:{id:<lisa>}, quantidade:1}]}`. Com `tipoEstoque 'V'`, o saldo da estampa É o da
  lisa (FREEDOM PP = COD2022-pp = 12 físico / 10 virtual).
- A lisa não existe na Loja Integrada; é só componente interno do Bling.
- A documentação do Bling v3 tem `PUT /produtos/estruturas/{id}` e `GET /produtos?idComponente=`, mas NÃO
  explica o que `tipoEstoque`/`lancamentoEstoque` fazem. Não existe endpoint de histórico de estoque.
- Hoje o balanço (`POST /estoques`, operação B) numa variação 'E' é bloqueado pelo painel
  (`produto_estoque_bloqueado_por_composicao`, Plano 298 d).

## Passo 0 — PROVA REAL num produto de teste (antes de qualquer código) — FEITO, ver resultado abaixo
Lição do incidente de 24/09: escrita nova em API externa só se prova com escrita real em produto de teste.
Falso e `dry_run` não pegam. Prova, feita pelo Planejador, com todas as escritas registradas em log:
1. Criar no Bling um produto de teste **INATIVO** "TESTE-PAINEL-303 NÃO VENDER", `formato 'E'`, 1 componente
   = uma lisa de estoque 0 (ex.: COOW2023-pp, para não mexer em número vivo), `tipoEstoque 'V'`. Conferir o
   saldo igual ao da lisa.
2. Trocar para estoque próprio. Tentar, nesta ordem: (a) `PATCH /produtos/{id}` com
   `estrutura.tipoEstoque:'F'`, mantendo os componentes; (b) `PUT /produtos/estruturas/{id}`. Anotar qual
   funciona e o saldo logo após a troca (esperado: 0 próprio).
3. `POST /estoques` B com 5 na estampa. Conferir: estampa 5/5; lisa inalterada.
4. Voltar para `'V'` e conferir que o saldo volta a ser o da lisa. Isso prova o desfazer, usado se o
   balanço falhar.
5. Anotar o `lancamentoEstoque` que o Bling devolve após a troca. Se ele sugerir que a venda da estampa
   ainda consome a lisa, registrar e **perguntar ao Loponte**: a lisa continuar descendo quando vende
   estampa é aceitável?
6. Limpeza: situação `'E'` e DELETE do produto de teste.

Critério para seguir: 2, 3 e 4 funcionando. Se a troca de tipo não for possível pela API → parar e
reportar. Alternativa que exigiria nova decisão: `formato 'S'`, sem composição.

## Resultado do Passo 0 (FEITO 25/09 02:04–02:06, produto de teste 16710664928, já apagado)
Log de cada escrita: `~/.emaus-deploy/relatorios/teste-303-estampa-2026-09-25-escritas.log`.
- **Caminho que funciona:** `PATCH /produtos/{id}` com
  `{estrutura:{tipoEstoque:'F', lancamentoEstoque:'P', componentes:[...os mesmos do GET...]}}` → 200.
  - Com `lancamentoEstoque:''` → **400** "Opção lançar estoque inválida. Os valores aceitos são P (produto),
    M (componente) e A (produto e componente)". **Use 'P'**: a estampa lança no próprio estoque e a lisa não
    é tocada.
  - Com `tipoEstoque:'V'`, o Bling ignora `lancamentoEstoque` e devolve um warning. Mande `''`.
- **Balanço:** `POST /estoques {produto:{id}, deposito:{id:655950089}, operacao:'B', quantidade:5}` → 201. A
  estampa ficou 5/5 e a lisa ficou em 0/0 (inalterada).
- **Desfazer:** `PATCH` de volta para `{tipoEstoque:'V', lancamentoEstoque:'', componentes}` → 200. O saldo
  volta a ser o da lisa.
- **O Bling GUARDA o saldo próprio entre as trocas:** voltar para 'F' fez o 5 reaparecer. Na primeira
  troca de uma estampa real, o saldo próprio de partida é o que existir no histórico dela (provavelmente 0).
  Por isso o balanço vem LOGO em seguida, na mesma ação. Entre os dois passos (segundos), o site pode ver o
  número antigo; é aceitável.
- `GET /produtos?idComponente=` NÃO é confiável (devolveu 1 estampa para uma lisa que tem pelo menos 5). Não
  use.
- **Não testado:** venda e reserva. Com 'P', a venda deve baixar só a estampa. Confere-se no degrau 2 da
  liberação, com a primeira estampa real.

## Backend (Programador) — depois do Passo 0
Em `web/inc/produto_acoes.php`:
- `produto_estoque_bloqueado_por_composicao` deixa de bloquear.
- Nova `produto_estampa_estoque_proprio(PDO, sku, novoFisico)`:
  1. GET do produto;
  2. se já é `'F'` → só o balanço;
  3. se é `'V'` → `PATCH` para `{tipoEstoque:'F', lancamentoEstoque:'P', componentes do GET}` (Passo 0);
  4. `POST /estoques` B com o valor digitado;
  5. se o balanço falhar → volta para `'V'` (tudo-ou-nada, como o preço). A estampa nunca fica com
     estoque 0 por erro no meio.
- Espelho: atualizar `bling_produtos.estoque` da estampa na hora (mesma ideia do espelho de preço do 300).
- Log de auditoria: "estampa passou a estoque próprio: <sku> (era componente <lisa>)".

Testes com Bling FALSO que REJEITE o que o real rejeita: `tipoEstoque 'F'` com `lancamentoEstoque` fora de
P/M/A → 400. Cobrir:
- estampa 'V' → troca + balanço;
- estampa 'F' → só balanço;
- balanço falha → volta a 'V';
- troca falha → nada gravado.

Mutantes: (1) sem o desfazer; (2) balanço antes da troca.

## Front (FrontEnd Designer)
- `app-produto-editar.js`: o campo de estoque da variação 'E' vira campo normal. Sai o aviso âmbar "vem da
  camiseta lisa" e o atalho "Abrir ficha →". O valor inicial é o físico atual (o da lisa).
- Confirmação ao salvar a PRIMEIRA vez uma estampa ainda 'V': uma linha discreta, "Este produto passa a
  ter estoque próprio (deixa de acompanhar a camiseta base)". É uma mudança que não se desfaz sozinha, e o
  Loponte pediu para não expor detalhe técnico, então só nessa confirmação.
- `api/produto_estoque_origem.php` continua servindo o `formato` e o `tipoEstoque`, para o front saber se é
  a 1ª vez.

## Liberação em degraus (como o 296)
1. Merge com o caminho novo ligado só para `admin` (reusa `EDICAO_PRODUTO`, que hoje está `on`; se preciso,
   uma chave `ESTOQUE_ESTAMPA` no painel-config).
2. O Loponte edita UMA estampa real pela tela. O Planejador confere: estampa com o número digitado, lisa
   inalterada, site com o número novo em alguns minutos (a integração leva o virtual).
3. Liberar para gestor.

## Aviso separado para o Loponte (cadastro no Bling, fora deste plano)
Na amostra de 6 estampas OVERSIZED PP, 5 (FADINHA, JESUSCROSSOVER, ONE, BIBLE & COFFEE, CAFÉ COM DEUS) têm
como componente a LISA **OFF WHITE** PP (COOW2023-pp, estoque 0). Por isso estão com 0 no site. Se alguma
dessas estampas for em camiseta PRETA, a composição está errada no Bling. Vale conferir em produto →
Estrutura. Com este plano, ao editar o estoque delas, a composição deixa de importar para o estoque.
Levantamento completo possível com `GET /produtos?idComponente=<lisa>`: quais estampas usam cada lisa.
