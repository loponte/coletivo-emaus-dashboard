# 241 — Cadastro rápido de cliente na loja física (sem Bling, direto no painel)

## Contexto

Pedido do operador (25/08): poder cadastrar, **pelo próprio painel**, quem
compra pessoalmente na loja física — só **nome + WhatsApp** (+ pedido, opcional)
— sem precisar abrir o Bling (que exige endereço e outros campos obrigatórios
pra um cadastro simples de balcão). O objetivo é ter o número pra poder
**chamar depois pela aba Leads**, mesmo sem pedido nenhum associado.

Isso é **aditivo**, não substitui nada: `Loja → Clientes` (planos 010/011) já
lista quem comprou pela Loja Integrada, com filtro/paginação/exportação — isso
continua intacto. `Leads` (plano 224) hoje é só **derivado**: gente que teve
pedido cancelado e nunca converteu, calculado a partir do `clientes.sqlite`.
Este plano cria uma **segunda origem** pra Leads: gente cadastrada na mão pelo
vendedor, que nunca passou pela Loja Integrada nem pelo Bling.

## Por que NÃO usar o Bling nem o `clientes.sqlite` aqui

- A API do Bling que temos hoje só tem escopo de **Vendas** (leitura); mesmo
  com escopo de Cadastros, criar um contato lá exige campos que o vendedor de
  balcão não tem e não deveria digitar (endereço, CEP...).
- `clientes.sqlite` é **espelho da Loja Integrada** — escrita só entra por
  webhook. Qualquer registro manual ali seria apagado na próxima
  republicação (`deploy-clientes-db.sh`) e violaria a regra de "um dono só"
  documentada em `inc/db.php`/`inc/clientes_db.php`.
- O lugar certo é o `app.sqlite` (banco do painel), onde já mora
  `contatos_whatsapp` (plano 233) — mesma lógica: dado que pertence ao
  painel, não à Loja Integrada.

## Recon (ler antes de mexer)

- `web/inc/db.php` — schema do `app.sqlite`, função de migração idempotente
  (`CREATE TABLE IF NOT EXISTS ...`), ver o bloco de `contatos_whatsapp`
  (~linha 178) como modelo direto.
- `web/api/contatos.php` — endpoint irmão: mesmo padrão de sessão
  (`current_user()`), CSRF (`csrf_check`), papéis via `gestao_sub_can()`.
- `web/inc/roles.php:53,73` — `GES_RO['leads']` e a lista de papéis com
  acesso a Leads: `admin, analitico, loja, vendedor`. Use a mesma lista aqui
  — não inventar uma nova.
- `web/app-gestao.js` — `renderContato('leads')` (~2013-2024) desenha a tela
  de Leads hoje; `chamadosBlocoHtml()` (~1465) e o mecanismo de "já chamado"
  (233) são reusados por WhatsApp. `abreFichaCliente()`/`waLink()`
  (~93-174, ~80-84) é a ficha modal usada nas 3 telas.

## Decisões

1. Tabela nova no `app.sqlite`:
   ```sql
   CREATE TABLE IF NOT EXISTS cadastros_manuais (
     id            INTEGER PRIMARY KEY AUTOINCREMENT,
     nome          TEXT NOT NULL,
     telefone      TEXT NOT NULL,       -- normalizado, só dígitos (mesmo padrão de contatos_whatsapp)
     pedido_ref    TEXT,                -- número de pedido opcional, texto livre
     vendedor_uid  TEXT NOT NULL,       -- uid da sessão (current_user())
     vendedor_nome TEXT NOT NULL,
     criado_em     TEXT NOT NULL        -- ISO-8601 UTC
   );
   CREATE INDEX IF NOT EXISTS idx_cadastros_manuais_tel ON cadastros_manuais(telefone);
   ```
2. Pra reusar o mecanismo de "já chamado" (233) **sem** mudar o schema de
   `contatos_whatsapp` (que espera `cliente_id` do `clientes.sqlite`): ids de
   cadastro manual entram nesse fluxo prefixados, ex. `manual:<id>`. O front
   já trata `cliente_id` como string opaca — só precisa não colidir com ids
   reais.
3. `pedido_ref` é texto livre opcional (não FK, não valida contra
   `pedidos`) — é só uma anotação pro vendedor lembrar do contexto.
4. Papéis com acesso: os mesmos de Leads (`admin, analitico, loja,
   vendedor`) — vendedor de balcão PRECISA poder cadastrar, é o caso de uso
   principal.

## Escopo de arquivos

- `web/api/cadastros.php` (novo):
  - `POST {action:'criar', nome, telefone, pedido_ref?, csrf}` → valida nome
    e telefone obrigatórios, grava com vendedor da sessão (nunca do body).
  - `GET ?lista=1` → cadastros manuais, mais recente primeiro.
- `web/inc/db.php` — só a tabela nova (idempotente, mesmo padrão de 233).
- `web/app-gestao.js` / `web/gestao.php` — botão "+ Novo cliente" na tela
  Leads, abre um form de 3 campos (nome, WhatsApp, pedido opcional); a lista
  de Leads passa a mesclar `api/clientes.php?tela=leads` (derivado) +
  `api/cadastros.php?lista=1` (manual), com um badge tipo "Cadastro na loja"
  pra diferenciar visualmente da origem "pedido cancelado".

**NÃO tocar**: `clientes.sqlite`, `bling_client.php`, `Loja → Clientes`
(planos 010/011 continuam como estão).

## Critérios de aceite

1. `php -l` limpo. Tabela nasce sozinha na primeira chamada.
2. POST sem CSRF → 403; papel `membro`/`social` → 403; `vendedor` → 200 e
   linha gravada com uid/nome da sessão, nunca do body.
3. POST sem `nome` ou sem `telefone` → 400.
4. Cadastro manual aparece em Leads com o badge de origem, e o botão de
   WhatsApp registra "já chamado" do mesmo jeito que os outros dois tipos de
   lead (fluxo do plano 233 intacto).
5. Depois de rodar `deploy-clientes-db.sh` num ambiente de teste, o cadastro
   manual continua lá (prova de que não mora no `clientes.sqlite`).
