# Plano 299 — Produtos: miniatura em TODOS os itens da lista, sem imagem quebrada

Pedidos do Loponte (24/09/2026). Entra DEPOIS do Plano 298 (incidente). Dono: FrontEnd Designer (visual) com
apoio do Programador se a causa for de dado/API.

## Sintomas
1. A maioria dos produtos da lista NÃO mostra miniatura (ex.: "CAMISETA OVERSIZED LIVRE ACESSO" só com o nome);
   poucos, como a FREEDOM, mostram.
2. A miniatura da FREEDOM aparece QUEBRADA (ícone de imagem sem carregar) ao lado de "Editar produto".

## Hipóteses (investigar antes de mexer)
- **Link assinado que vence** (confirmado para o Bling em 24/09): as imagens do Bling vêm como URL S3 assinada com
  `Expires=`/`validade` (ex.: "validade": "2026-10-01"). O espelho `bling_produtos.imagem` guarda o link; quando
  vence, quebra. Afeta a busca pelo espelho (Plano 295).
- **Listagem da LI sem imagem em produto com variação**: o Programador notou no 296 que a listagem da LI não traz
  nome/ativo/imagens do pai quando o produto tem variação — a lista "principais ao vivo" pode estar sem
  `imagem_principal` para a maioria (que tem variações).
- Produtos sem imagem nenhuma vinculada (existem? quantos?) — contar nas duas fontes.

## O que entregar
- Diagnóstico com números: quantos itens da lista têm imagem por fonte (LI listagem, LI detalhe, espelho Bling),
  quantos links do espelho estão vencidos.
- Correção: miniatura para todos os itens que têm imagem em alguma fonte — preferir a imagem da LI (URL
  estável do CDN da loja) quando houver par; para o espelho do Bling, não guardar link assinado como permanente
  (renovar no sync ou buscar na hora com cache curto).
- Fallback visual padrão (placeholder da marca) quando não houver imagem nenhuma, e `onerror` que troca imagem
  quebrada pelo fallback — nunca o ícone quebrado.
- Performance: não fazer 1 GET por item na lista (lote/cache); medir.
- Teste (registrado no testes.yml) + prints 360/1280, claro/escuro.

## Diagnóstico (FrontEnd, 24/09 17:12, dado de produção, só leitura)
(1) NÚMEROS
- Lista padrão do Produtos = listagem da LI ao vivo (app-gestao.js carregarProdutos → api/loja_proxy.php `produto/?limit=80&offset=…`): NENHUM campo de imagem. Amostra de 200 itens (165 variações `atributo_opcao` + 35 pais `atributo`): 0 com imagem. O front também não tem coluna de miniatura nessa lista.
- Detalhe do pai na LI (`GET /v1/produto/{id}`): 30 de 30 pais amostrados COM imagem (`imagem_principal`), todas em cdn.awsli.com.br, SEM assinatura (URL estável). Ex.: CAMISETA OVERSIZED LIVRE ACESSO → https://cdn.awsli.com.br/380x380/28/28812/produto/403966654/20f4d065c4584577a896f7f5041f019b-iwm0j0tl1t.png
- Catálogo local da LI (`clientes.sqlite.produtos`: 1.363 pais ativos, 4.563 pais no total) e `web/data/loja_catalogo.json` (produtos_index: ativo,id,nome,sku): NÃO guardam imagem. Seed (collector/semeia_produtos.py) e webhook de produto também não.
- Espelho do Bling (`app.sqlite.bling_produtos`): 2.237 linhas (515 pais, 1.722 variações); 1.980 com imagem (405 pais); 1.980 são link S3 ASSINADO (orgbling.s3.amazonaws.com …&Expires=&Signature=); 1.980 VENCIDOS no momento da leitura (19:35 UTC).

(2) CAUSA
- "A maioria sem miniatura": a lista padrão nunca teve imagem — a listagem da LI não devolve o campo e a imagem só existe no DETALHE do pai (1 GET por produto). Os produtos TÊM imagem na LI (30/30).
- "FREEDOM quebrada": vem da busca pelo espelho do Bling (drawProdutosBling usa bling_produtos.imagem, sem onerror). A assinatura do S3 do Bling vale 30 MINUTOS: todos os 1.980 `Expires=` caem às 19:26 UTC e o último sync do espelho terminou às 18:56 UTC. O link funciona meia hora depois de cada sync e quebra no resto do dia. (Não é "validade 2026-10-01".)

(3) CAMPO NOVO QUE PRECISO (Programador)
a) Coluna `imagem` TEXT NULL em `clientes.sqlite.produtos`, só nos PAIS (pai_id IS NULL). Valor = URL completa de `imagem_principal.media` do `GET /v1/produto/{id}` da LI (a medida: 380x380, cdn.awsli.com.br, sem assinatura); se não houver principal, `imagens[0].media`; sem imagem → NULL.
   Preenchimento: (i) seed diário (semeia_produtos.py) via detalhe do pai — só pais ATIVOS e só os que mudaram (`data_modificacao` > última vez) para não gastar ~16 min (1.363 × 0,7 s) todo dia; (ii) webhook de produto, se o payload trouxer a imagem (não verifiquei).
b) Endpoint EM LOTE, sem rede, lendo só o sqlite: `GET api/produtos_imagens.php?ids=<id pai>,<id pai>,…` (até 80, uma chamada por página da lista) → `{ok:true, imagens:{"<id pai>":"<url>"|null}}`. Mesmo portão da página Produtos (`role_can(...,'produtos')`) + session_write_close().
c) Busca pelo espelho (`api/produtos_busca_bling.php`): cada produto da resposta ganha `imagem_li` (a coluna do item (a), achada pelo SKU do pai em `produtos.sku`) — o front prefere `imagem_li`.
d) REGRA DO LINK ASSINADO DO BLING: nunca tratar `bling_produtos.imagem` como permanente. O servidor só devolve `imagem` (Bling) se `Expires` > agora + 5 min; senão devolve null. Para produto "só no Bling" (sem par na LI) que precise de imagem: buscar o link FRESCO sob demanda (GET do produto no Bling ao abrir a ficha) com cache de NO MÁXIMO 25 min (validade 30 min − margem). Na lista, sem par LI e link vencido → sem imagem (o front mostra o substituto da marca).

(4) O QUE O MEU PR ENTREGA SEM O CAMPO (EM ANDAMENTO — PR AINDA NÃO ABERTO)
- componente único de miniatura (tamanho fixo, sem pular layout) com SUBSTITUTO da marca quando não há imagem;
- onerror em toda miniatura trocando imagem quebrada pelo substituto — nunca o ícone quebrado;
- no front, link do Bling com `Expires=` vencido é tratado como "sem imagem" (acaba com a FREEDOM quebrada já);
- coluna de miniatura na lista padrão, já lendo `imagem` do endpoint (b) quando ele existir (até lá, substituto);
- teste registrado no testes.yml + prints 360/1280, claro e escuro.
Sem o campo novo: nenhuma imagem quebrada, mas a lista padrão mostra o substituto da marca (não a foto). Com o campo: foto em todos os pais que têm imagem na LI.
