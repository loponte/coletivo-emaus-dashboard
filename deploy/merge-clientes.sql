-- merge-clientes.sql — mescla o banco LOCAL (attached como 'loc') no banco ATUAL
-- (uma cópia do servidor). ADICIONA o que falta, PRESERVA o que o webhook (Plano 063)
-- gravou em tempo real, e — desde o Plano 140 — deixa a CORREÇÃO subir quando o local
-- de fato viu algo mais novo (desempate por updated_at).
-- Uso: { echo "ATTACH '<local>' AS loc;"; cat merge-clientes.sql; } | sqlite3 <copia-do-servidor>
BEGIN;

-- clientes: adiciona os que faltam (por id); mantém os do servidor.
-- Colunas nomeadas, não `SELECT *`: o `*` casa por POSIÇÃO, e como clientes_db.py só
-- tem CREATE TABLE IF NOT EXISTS (sem migração), uma coluna nova entra no banco local
-- e não no de produção — aí o merge grava valor na coluna errada e o
-- PRAGMA integrity_check passa feliz, porque ele valida estrutura, não semântica. (140)
INSERT OR IGNORE INTO clientes
  (id, email, nome, tipo, cpf, cnpj, razao_social, telefone, cidade, estado, cep,
   bairro, endereco, data_nascimento, data_criacao, ativo, situacao, origem, updated_at)
  SELECT id, email, nome, tipo, cpf, cnpj, razao_social, telefone, cidade, estado, cep,
         bairro, endereco, data_nascimento, data_criacao, ativo, situacao, origem, updated_at
  FROM loc.clientes;

-- pedido_itens: completa os pedidos que estão SEM NENHUM item no destino. O id é
-- AUTOINCREMENT e difere entre os bancos, então não dá pra casar por id; e um blind
-- insert duplicaria os itens de pedidos já preenchidos.
-- Antes a condição era "pedidos que o servidor não tem", o que pulava pedido EXISTENTE
-- porém SEM NENHUM item — buraco permanente, porque o webhook pode gravar pedido sem
-- itens (payload sem `itens`, ou falha entre o DELETE e os INSERT) e nada mais
-- preenchia. "Pedidos sem item no destino" completa o órfão sem duplicar os cheios. (140)
INSERT INTO pedido_itens (pedido_numero, sku, nome_produto, quantidade)
  SELECT li.pedido_numero, li.sku, li.nome_produto, li.quantidade
  FROM loc.pedido_itens li
  WHERE li.pedido_numero NOT IN (SELECT DISTINCT pedido_numero FROM pedido_itens);

-- pedidos: adiciona os que faltam E corrige os que o local viu depois. Antes era
-- INSERT OR IGNORE puro, e por isso um pedido que o webhook gravou como "aguardando
-- pagamento" e que depois foi cancelado ficava errado em produção PARA SEMPRE — o que
-- inflava receita e ticket em metas.php/cupons.php. O `WHERE excluded.updated_at >`
-- preserva o webhook (que é mais recente na esmagadora maioria dos casos) e só deixa
-- o local vencer quando ele de fato viu algo mais novo. Colunas nomeadas pelo mesmo
-- motivo do INSERT de clientes acima. O `WHERE true` é exigência do parser do SQLite
-- quando o INSERT se alimenta de um SELECT: sem ele o `ON CONFLICT` vira `ON` de join. (140)
INSERT INTO pedidos
  (numero, cliente_id, data_criacao, situacao, cancelado, forma_pagamento, forma_envio,
   valor_subtotal, valor_envio, valor_desconto, valor_total, cep, cidade, estado,
   cupom, utm_campaign, rastreamento, origem, updated_at)
  SELECT numero, cliente_id, data_criacao, situacao, cancelado, forma_pagamento, forma_envio,
         valor_subtotal, valor_envio, valor_desconto, valor_total, cep, cidade, estado,
         cupom, utm_campaign, rastreamento, origem, updated_at
  FROM loc.pedidos
  WHERE true
  ON CONFLICT(numero) DO UPDATE SET
    situacao       = excluded.situacao,
    cancelado      = excluded.cancelado,
    valor_total    = excluded.valor_total,
    valor_subtotal = excluded.valor_subtotal,
    valor_desconto = excluded.valor_desconto,
    updated_at     = excluded.updated_at
  WHERE excluded.updated_at > pedidos.updated_at;

COMMIT;
