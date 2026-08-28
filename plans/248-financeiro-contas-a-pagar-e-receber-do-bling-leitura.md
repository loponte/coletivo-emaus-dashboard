# 248 — Financeiro: Contas a Pagar e a Receber do Bling, só leitura (substitui o 242)

## Contexto

O plano 242 (PR #78, draft) desenhou isto quando o app do Bling ainda não tinha o
escopo de Finanças. Em 25/08 o painel migrou para o app NOVO ("tudo liberado") e em
**28/08/2026 o smoke test com o token de produção confirmou HTTP 200** em
`/contas/pagar` e `/contas/receber`. Este plano herda as decisões do 242 (só leitura,
sem cache de contas, papéis admin+analitico) e substitui as suposições por fatos.
Pedido do operador: "criar um campo de finanças, contas a pagar e contas a receber…
nosso dashboard tem que conseguir fazer o máximo sem sair do painel".

## Fatos do smoke test (28/08/2026 — NÃO chute nomes de parâmetro)

| | `/contas/pagar` | `/contas/receber` |
|---|---|---|
| filtro por vencimento | `dataVencimentoInicial`, `dataVencimentoFinal` (YYYY-MM-DD) | `dataInicial`, `dataFinal` (YYYY-MM-DD). `dataVencimentoInicial` é **ignorado** aqui |
| filtro por situação | `situacao=1` | `situacoes[]=1` (`idsSituacoes[]` é ignorado) |
| paginação | `pagina`, `limite` (máx 100) | idem |
| item da LISTA | `{id, situacao, vencimento, valor, contato{id}, formaPagamento{id}}` — **sem nome, sem histórico** | `{id, idOrigem, situacao, vencimento, valor, dataEmissao, contato{id,nome,numeroDocumento,tipo}, formaPagamento{id}, contaContabil{id,descricao}, origem{tipoOrigem,numero,dataEmissao,valor,url}, linkBoleto, linkQRCodePix}` |
| DETALHE `GET /contas/<tipo>/{id}` | acrescenta `saldo, dataEmissao, vencimentoOriginal, competencia, historico, numeroDocumento, portador{id}, categoria{id}, ocorrencia{...}` | (não testado; mesmo shape + campos da lista) |
| nome do contato do PAGAR | `GET /contatos/{id}` → `{id, nome, tipo, numeroDocumento}` (ex.: id 16224938307 = fornecedor de software da loja) | vem na lista |
| `situacao` | 1 = em aberto, 2 = pago (observados); 3/4/5 = parcial/devolvido/cancelado pela doc, não observados | 1 = em aberto, 2 = recebido |
| latência lista de 100 | 0,65 s | 2,3 s |

Consequências de desenho:
- `bling_get()` usa `CURLOPT_TIMEOUT => 3` — **estoura** no receber. Precisa de timeout
  por chamada.
- Lista de "pagar" sem nome é inútil na tela → nome do contato vem de `/contatos/{id}`
  com **cache em banco** (fornecedores são poucos e não mudam de nome). Contas em si
  continuam sem cache (decisão do 242).
- Limite do Bling: 3 req/s. Nunca buscar N detalhes em loop na listagem.

## Recon (ler antes de mexer)

- `web/inc/bling_client.php:101-123` — `bling_get(string $path, array $params = []): ?array`
  (token, refresh e `BLING_GET_STUB` para testes já resolvidos; `bling_ultimo_status()`).
- `web/inc/roles.php:65-81` (`GESTAO_TABS`), `:47-58` (`GESTAO_SUB`),
  `gestao_sub_can()`; `web/inc/guard.php:47-52` monta as abas da Gestão no menu a partir
  de `GESTAO_TABS` — aba nova = 1 linha lá + 1 em `GESTAO_SUB`.
- `web/app-gestao.js:16-21` (`GES_TABS_VALIDAS`, `GES_TAB`), `:460-468` (`renderTab`).
  Padrão de tela com filtros+tabela+paginação: `renderContato()` (~`:2000-2070`) e
  `drawContato()` (`:1900+`). Helpers: `gesTag`, `nf`, `esc`, `dmy`; formatação de
  dinheiro — procure o helper existente (`grep -n "BRL\|currency" web/app-shared.js web/app-gestao.js`) e reuse.
- `web/api/contatos.php` — modelo de endpoint: `current_user()` → 401, papel via
  `role_can()`+`gestao_sub_can()` → 403, `session_write_close()` antes de ler,
  `json_out()`.
- `web/inc/db.php:187-198` — modelo de tabela nova em `db_migrate()` (app.sqlite).
- Testes-modelo: `deploy/test-webhook-bling.php` (usa `$GLOBALS['BLING_GET_STUB']`,
  in-process) e `deploy/test-contatos-remover.sh` (harness HTTP com papéis).
- ícone: Lucide já está carregado (`app-shared.js:95`); `wallet` existe no Lucide.

## Escopo de arquivos

1. `web/inc/bling_client.php`
   - `bling_get(string $path, array $params = [], int $timeout = 3)` → `CURLOPT_TIMEOUT => $timeout`
     (chamadores atuais não mudam).
   - `function bling_contas(string $tipo, array $params = []): ?array` → valida
     `$tipo ∈ ['pagar','receber']` e chama `bling_get("/contas/$tipo", $params, 10)`.
   - `function bling_conta_detalhe(string $tipo, int $id): ?array` → `bling_get("/contas/$tipo/$id", [], 10)`.
   - `function bling_contato(int $id): ?array` → `bling_get("/contatos/$id", [], 5)`.
2. `web/inc/financeiro.php` (NOVO, funções PURAS, sem I/O — é o que o teste cobre):
   - `const FINANCEIRO_SITUACOES = [1 => 'Em aberto', 2 => 'Pago', 3 => 'Parcial', 4 => 'Devolvido', 5 => 'Cancelado'];`
     e para `receber` o 2 é `'Recebido'`.
   - `financeiro_params(string $tipo, string $de, string $ate, ?int $situacao, int $pagina): array`
     → exatamente os nomes da tabela acima (`limite` = 100).
   - `financeiro_normalizar(string $tipo, array $rows, callable $nomePorContato): array`
     → cada linha vira `{id, vencimento, emissao, valor (float), situacao (int),
     situacao_rotulo, nome, documento (receber: origem.numero; pagar: null na lista),
     contato_id, url (receber: origem.url ou null)}`. `nome`: `contato.nome` se vier;
     senão `$nomePorContato(contato.id)` (pode devolver null → front mostra "—").
   - `financeiro_totais(array $rowsNormalizadas): array` → `['em_aberto' => soma sit 1,
     'pago' => soma sit 2, 'n' => count]`.
   - `financeiro_periodo_padrao(string $hoje): array` → `[primeiro dia do mês, último dia do mês]`.
3. `web/inc/db.php` — em `db_migrate()`: `CREATE TABLE IF NOT EXISTS bling_contatos
   (id INTEGER PRIMARY KEY, nome TEXT, atualizado_em TEXT NOT NULL)` (cache de nomes).
4. `web/api/financeiro.php` (NOVO)
   - Auth: sem sessão → 401; `!role_can($u['role'],'gestao') || !gestao_sub_can($u['role'],'financeiro')` → 403.
     Depois `session_write_close()`.
   - Validação na borda: `tipo` ∈ pagar|receber (400), `de`/`ate` `^\d{4}-\d{2}-\d{2}$`
     (default = mês atual), `situacao` ∈ ''|1|2 (400 fora disso), `pagina` int 1..500.
   - `GET ?tipo=&de=&ate=&situacao=&pagina=`: `bling_contas()`; `null` → 502
     `{ok:false, message:'Bling não respondeu (HTTP <bling_ultimo_status()>)'}`.
     Nomes: coletar `contato.id` das linhas; ler `bling_contatos` de uma vez; para os
     que faltam, buscar `bling_contato()` **no máximo 8 por request** (rate limit) e
     gravar no cache; os demais ficam null nesta resposta e entram na próxima. Linhas do
     receber que trazem `contato.nome` também alimentam o cache (de graça).
     Resposta: `{ok:true, tipo, de, ate, situacao, pagina, rows, totais, tem_mais: count(rows) === 100}`.
   - `GET ?tipo=&detalhe=<id>`: `bling_conta_detalhe()` → `{ok:true, detalhe:{historico, saldo,
     emissao, vencimento_original, competencia, categoria_id, documento}}`; null → 502.
   - Nenhum `POST`/`PUT`. Nada de `curl` fora de `bling_client.php`.
5. `web/inc/roles.php` — `GESTAO_TABS`: `['financeiro', 'Financeiro', 'wallet', ['admin', 'analitico']]`
   após `produtos`; `GESTAO_SUB['financeiro'] = ['admin', 'analitico']` com comentário
   (decisão do 242: dado financeiro, mesmo público de Relatórios; abrir para `loja` é 1 linha).
6. `web/app-gestao.js`
   - `GES_TABS_VALIDAS` += `'financeiro'`; `renderTab`: `if (GES_TAB === 'financeiro') return renderFinanceiro();`.
   - `renderFinanceiro()` + `drawFinanceiro()` + estado `FIN = {tipo:'pagar', de, ate, situacao:'', pagina:1, rows:[], totais:null, loading, erro, seq}`:
     - cabeçalho "Financeiro · leitura do Bling" com subtítulo "Contas a pagar e a
       receber, ao vivo. Quem lança/edita continua sendo o Bling.";
     - toggle **Pagar / Receber** (mesmo componente dos botões de faixa de Sugestões);
     - `<input type="date">` De/Até (nativo — sem lib) e `<select>` Situação
       (Todas / Em aberto / Pago·Recebido); qualquer mudança → `pagina=1` e refetch
       (com `seq` para resposta fora de ordem, mesmo idioma de `CONT_SEQ`);
     - 3 cards no topo: **Em aberto R$**, **Pago/Recebido R$**, **N contas na página**
       (deixe explícito que os totais são DA PÁGINA — 100 por vez);
     - tabela: Vencimento · Nome · Documento/NF · Valor · Situação (chip: 1 âmbar,
       2 verde, outros cinza); vencido = situação 1 com vencimento < hoje → chip
       "Vencido" vermelho (regra de tela, calculada no front);
     - clique na linha → busca `?detalhe=` uma vez (cache em Map) e expande
       Histórico / Saldo / Emissão / Competência; no receber, link "ver documento ↗"
       quando `url` existir;
     - paginação ‹ › (desabilita › quando `!tem_mais`); estados de carregando/erro
       inline (nunca `alert()`).
7. Testes (registrar os dois no `.github/workflows/testes.yml` **no mesmo commit**):
   - `deploy/test-financeiro.php` (php CLI, in-process, sem rede): fixtures = os dois
     shapes reais da tabela acima com nomes/CPF FICTÍCIOS; afirma `financeiro_params`
     (nomes exatos por tipo, `situacoes[]` no receber, `limite=100`), `financeiro_normalizar`
     (nome via callback no pagar; `documento`/`url` do receber; rotulo por situação),
     `financeiro_totais`, `financeiro_periodo_padrao('2026-02-10') = ['2026-02-01','2026-02-28']`.
   - `deploy/test-financeiro-acesso.sh` (harness HTTP, modelo `test-contatos-remover.sh`):
     sem sessão → 401; papel `vendedor` → 403; `loja` → 403; `admin` com `tipo=x` → 400;
     `admin` com `de=2026-13-99` → 400; `admin` válido (sem token de Bling no config
     sintético) → 502 com `ok:false` — prova que o caminho chega ao Bling e falha
     limpo, sem 500.

**NÃO tocar**: nenhum endpoint de escrita no Bling, `clientes.sqlite`, `pedidos`,
`webhook_bling.php`, o token/refresh, `loja_vendas.php`.

## Critérios de aceite

1. `php -l` em `bling_client.php`, `financeiro.php` (inc e api), `db.php`, `roles.php`
   limpo; `node --check web/app-gestao.js` limpo.
2. `grep -cF "CURLOPT_TIMEOUT => \$timeout" web/inc/bling_client.php` → `1`;
   `grep -ciE "bling_post|CURLOPT_POST|CURLOPT_CUSTOMREQUEST" web/inc/bling_client.php web/api/financeiro.php` → `0`.
3. `grep -cF "dataVencimentoInicial" web/inc/financeiro.php` → `1` e
   `grep -cF "situacoes[]" web/inc/financeiro.php` → `1`.
4. `php deploy/test-financeiro.php` e `bash deploy/test-financeiro-acesso.sh` verdes.
   Mutação: trocar `dataInicial` por `dataVencimentoInicial` no ramo `receber` de
   `financeiro_params` → `test-financeiro.php` FALHA; desfazer.
5. `grep -c "test-financeiro" .github/workflows/testes.yml` → `2`.
6. Depois do deploy, quem revisa (não o executor) confere em produção:
   `api/financeiro.php?tipo=pagar` → 200 com nomes preenchidos até a 2ª chamada;
   `?tipo=receber&situacao=1` → só situação 1; 3 valores batem com o Bling.
7. Commit único; mensagem cita o smoke test de 28/08 e que o 242 fica substituído.
