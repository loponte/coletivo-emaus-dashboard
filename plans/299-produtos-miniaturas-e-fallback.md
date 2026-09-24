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
