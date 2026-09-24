# Plano 294 — Vendas OFF: "Última compra no balcão" + nota "última no site"

Pedido: Loponte (via Orquestrador), 24/09/2026, depois do print do Fernando. Base: `main` @ 1c111a8.

## Diagnóstico (Planejador, bancada com cópia do banco de produção de 24/09)
Com "Vendas OFF" ligado a ordenação NÃO quebra. O que muda é a LINHA do cliente: `api/clientes.php` aplica
`$canalSql` (origem='bling') no agregado, então Última compra/Sem comprar/Pedidos/Total passam a ser SÓ do
balcão (Fernando: 14/09/2026, 10 dias, 2 pedidos, R$ 206,90; em Todos: 23/09/2026, 1 dia, 5, R$ 763,99).
É a definição da correção Todos+OFF (#146), mas os títulos não mudam — parece erro.

## Decisão (opção A)
Com OFF ligado: títulos "Última compra no balcão" e "Sem comprar no balcão"; e, abaixo da data, uma nota
menor "última no site: DD/MM" (ou DD/MM/AAAA se for de outro ano) QUANDO a compra no site for mais
recente que a do balcão. Em "Todos" nada muda.

## T1 — Backend (Programador) · `web/api/clientes.php`
- Só quando `canal=off`: cada linha devolvida ganha `ultima_compra_site` = a compra mais recente do
  cliente FORA do balcão (`origem <> 'bling'`), com o MESMO critério de "compra" do agregado (mesmos filtros
  de cancelado/interno que produzem `agg.ultima_compra`), comparada por data normalizada
  (`julianday(substr(x,1,19))`, a coluna mistura 4 formatos).
- Custo: calcule para as linhas da PÁGINA (≤ per), não para o universo — ex. uma query separada
  `WHERE cliente_id IN (...ids da página...) GROUP BY cliente_id`, ou subquery que o SQLite só avalie
  depois do LIMIT. Confira com `EXPLAIN QUERY PLAN` que usa índice de `pedidos(cliente_id)`
  (memória: SQLite sem ANALYZE escolhe índice errado).
- `canal=todos`: resposta idêntica à de hoje (sem a chave nova).
- Teste: fixture com cliente de balcão + site (site mais recente), só balcão, e site mais antigo; mutação.

## T2 — Front (Programador) · `web/app-gestao.js`
- `CLI_CANAL === 'off'`: `sortableTh('Sem comprar no balcão', 'dias_sem_comprar', …)` e
  `sortableTh('Última compra no balcão', 'ultima_compra', …)` na tabela (~1366); `par(...)` do card mobile
  (~1346); cabeçalhos do CSV exportado (~1776).
- Nota abaixo da data (tabela e card): `<span class="block text-[11px] text-slate-500">última no site: 23/09</span>`
  só se `ultima_compra_site` > `ultima_compra` (comparar datas normalizadas, nunca string crua).
- NÃO mexer na ficha do cliente (modal) nem em Sugestões/Leads (`drawContato`) — não têm filtro de canal.
- Teste DOM: OFF → títulos novos + nota quando o site é mais recente, sem nota quando não é; Todos →
  títulos antigos, sem nota. Mutação.

## T3 — Layout (FrontEnd Designer), depois do T1/T2 no mesmo PR
Revisar em 360/390/768/1280, claro e escuro: título mais longo no cabeçalho (quebra de linha, ícone ⇅ do 293
junto do texto, largura da coluna), nota abaixo da data no card mobile. Ajustar só CSS/markup de exibição.

## Integração
Worktree `Dashboard-wt/plano-294`, branch `plano-294-off-ultima-compra`, PR draft → verificação do
Planejador no navegador (bancada com cópia de produção, Fernando com OFF) → Git Manager merge + deploy.
