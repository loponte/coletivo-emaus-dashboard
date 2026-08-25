# 242 — Contas a Pagar e Contas a Receber (Bling, só leitura)

## Contexto

Pedido do operador (25/08): trazer Contas a Pagar e Contas a Receber do Bling
pro painel. Decisão já tomada: **só visualizar**, não criar/editar pelo painel
(evita escrever de volta em dado financeiro de produção). Recon confirmou que
hoje a integração com o Bling só tem escopo de **Vendas** (leitura) — nunca
chamamos `/contas/pagar`, `/contas/receber` nem `/contatos`. O app cadastrado
no portal do Bling está com a aba **Finanças** toda desmarcada (confirmado
pelo print do operador).

**Mesma API, mesmo app** — não é preciso criar outra integração, só habilitar
escopo novo no app já cadastrado e reautorizar.

## ⚠️ Pré-requisito MANUAL (fora do código, faz antes de codar)

O operador tem acesso ao portal do Bling e vai fazer isto **antes** do
executor começar:

1. Portal Bling → Configurações → Aplicativos → app do painel → Permissões →
   aba **Finanças**.
2. Marcar **Contas a Pagar** e **Contas a Receber** (checkbox da esquerda,
   leitura). **Não marcar** "Inclusão e edição" (só leitura, por decisão).
3. Salvar e **reautorizar** (refazer o consentimento OAuth) — o token atual
   NÃO ganha escopo novo sozinho, precisa gerar um novo.
4. Subir o novo token pro servidor de produção com
   `subir-token-bling.sh --forcar` (é o mesmo procedimento já usado quando o
   token muda de dono — ver memória `bling-webhook-payload-magro`).

**STOP condition**: antes de escrever qualquer linha de UI, o executor faz um
smoke test manual (`bling_get('/contas/pagar', ['limite'=>1])` num script
solto ou via `terminal_execute`) e confirma HTTP 200 com dado de verdade. Se
vier 401/403, o escopo não foi aplicado — parar e avisar o operador, não
seguir tentando "consertar" no código.

## Recon (ler antes de mexer)

- `web/inc/bling_client.php:101` — `bling_get(string $path, array $params)`
  já existe e é genérica (usada hoje só pra `/pedidos/vendas` e
  `/vendedores`). Os endpoints novos usam a MESMA função, só path diferente.
- `web/inc/bling_client.php:44,74` — `_bling_access_token()` /
  `_bling_refresh()`: token e refresh já resolvidos, não mexer.
- Não existe hoje nenhuma tabela `contas_pagar`/`contas_receber`/
  `financeiro` no projeto (schema, PHP ou Python) — é 100% novo.

## Decisões

1. **Sem cache em banco local**: os dados vêm direto do Bling a cada
   requisição do painel (mesmo padrão de `/pedidos/vendas` hoje), sem
   sincronizar pra SQLite. Financeiro muda de status (pago/vencido) o tempo
   todo — cachear seria mostrar dado velho sem necessidade. Se a listagem
   ficar lenta na prática, cache vira um plano futuro, não premissa deste.
2. **Só leitura**: nenhum `POST`/`PUT` pro Bling. O painel é vitrine, quem
   lança/edita conta continua sendo o Bling.
3. **Papel com acesso**: `admin` e `analitico` (mesmo padrão de dado
   financeiro sensível como Metas) — não abrir pra `vendedor`/`loja`. Se o
   operador quiser abrir pra mais gente depois, é mudança de uma linha em
   `roles.php`.
4. Paginação e filtro de período seguem os parâmetros que o Bling v3 já
   aceita nesses endpoints (`pagina`, `limite`, filtros de data/situação) —
   documentação oficial do Bling, conferir na primeira chamada real (passo do
   smoke test) porque nomes exatos de parâmetro variam por versão.

## Escopo de arquivos

- `web/inc/bling_client.php`:
  - `bling_contas_pagar(array $params = []): ?array` → `bling_get('/contas/pagar', $params)`.
  - `bling_contas_receber(array $params = []): ?array` → `bling_get('/contas/receber', $params)`.
- `web/api/financeiro.php` (novo):
  - `GET ?tipo=pagar|receber[&situacao=][&de=][&ate=][&pagina=]` → chama a
    função correspondente, formata valores/datas pt-BR, `403` fora de
    `admin`/`analitico`.
- `web/app-gestao.js` / `web/gestao.php`: nova aba "Financeiro" com duas
  listas (Pagar / Receber), total somado no topo, filtro por situação e
  período — reusar o padrão de tabela/paginação já usado em `Loja →
  Clientes`/`Pedidos` (mesmo componente de paginação de `renderCustomersPager`).
- `web/inc/roles.php`: adicionar a aba nova na estrutura de papéis
  (`admin`, `analitico`), mesmo padrão de `GES_RO`.

**NÃO tocar**: nenhum endpoint de escrita no Bling, `clientes.sqlite`,
`pedidos` (Vendas continua como está).

## Critérios de aceite

1. Smoke test manual (passo acima) confirma 200 antes de escrever UI.
2. `php -l` limpo.
3. `financeiro.php` sem sessão → 401; papel `vendedor`/`loja`/`social` → 403;
   `admin`/`analitico` → 200.
4. Totais e status (aberto/pago/vencido) de 3 registros batem, um a um, com o
   que aparece direto no painel do Bling (conferência manual).
5. Nenhum `POST`/`PUT` implementado pro Bling neste plano.
