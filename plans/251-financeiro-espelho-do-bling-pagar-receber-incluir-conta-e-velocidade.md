# 251 — Financeiro: espelho do Bling (pagar/receber com pesquisa), "Incluir conta" e velocidade

## Pedido do operador (31/08/2026)

> Na parte de contas a pagar e a receber preciso de um **espelho** do Bling, com **pesquisa por
> nome**; uma parte de **incluir conta** (o formulário do Bling); um espelho do **contas a
> receber**; e essa parte está **muito lenta** para carregar no site — precisa ser mais rápido.

Evolui a aba Financeiro do plano 248 (PR #83, no ar), que é leitura ao vivo: cada abertura faz
1 chamada ao Bling (0,65 s pagar · **2,3 s** receber por página de 100) **+ até 8 chamadas de
0,85 s** para descobrir nomes de fornecedor, e cada troca de página repete tudo. A lentidão é
essa arquitetura, não o front.

## Fatos medidos (31/08/2026, spec OpenAPI + smoke test com o token de produção)

| Fato | Consequência no desenho |
|---|---|
| **Não existe webhook de contas** no Bling (só pedido, produto, estoque, NF). | O espelho é mantido por **polling em segundo plano**, não por evento. |
| `GET /contas/pagar` e `/receber` **não filtram por data de alteração** (só emissão/vencimento/pagamento). | Sync é por **janela de vencimento**, página a página, não incremental por mudança. |
| Lista de **pagar** traz só `{id, situacao, vencimento, valor, contato{id}, formaPagamento{id}}` — **sem nome e sem histórico**. O detalhe `/contas/pagar/{id}` traz `historico, numeroDocumento, dataEmissao, competencia, saldo, portador{id}, categoria{id}`. | Histórico/competência entram no espelho por **1 detalhe por conta nova** (0,5 s cada, com 0,35 s de intervalo — teto de 3 req/s). Nome do fornecedor continua vindo de `bling_contatos` (cache do 248) + `GET /contatos/{id}`. |
| Lista de **receber** traz `contato{id,nome,numeroDocumento}, formaPagamento{id}, contaContabil{id,descricao}, origem{numero,url,tipoOrigem}, dataEmissao` — sem histórico e **sem taxa**. | Histórico do receber vem do detalhe só sob demanda (linha expandida), como hoje. |
| **A taxa mora na forma de pagamento**: `GET /formas-pagamentos/{id}` → `taxas{aliquota, valor, prazo}` (ex.: Pagali Pix = 1%); a **lista** de formas **não** traz `taxas`. | `taxa = valor × aliquota/100 + taxas.valor`, `liquido = valor − taxa` — é o que o Bling mostra ("1,06 (1,00%)"). Cache das 45 formas com detalhe, 24 h. |
| `POST /contas/pagar` **mínimo aceito**: `{situacao:1, vencimento, vencimentoOriginal, valor, contato{id}, dataEmissao, competencia, historico}` → HTTP 200 `{data:{id}}`. `numeroBanco`/`borderos`, marcados obrigatórios na spec, **não são**. `DELETE /contas/pagar/{id}` → 204. (Criei R$ 0,01 "TESTE PAINEL 251 — apagar", id 26739470586, e apaguei.) | Escopo de escrita em Finanças **confirmado**. Campos opcionais aceitos: `formaPagamento{id}`, `portador{id}`, `categoria{id}`, `numeroDocumento`. |
| `POST /contas/pagar/{id}/baixar` exige `data, usarDataVencimento, portador{id}, categoria{id}, historico` (+ `juros, desconto, acrescimo, tarifa` opcionais). | "Salvar e dar baixa" só habilita com conta financeira e categoria preenchidas. |
| Referências reais: **8 contas financeiras** (`GET /contas-contabeis?situacoes[]=1`: Bradesco, C6, Caixa, Mercado Pago, Stone, WISE, DINHEIRO…), **100+ categorias** (`GET /categorias/receitas-despesas?tipo=0&situacao=1`, paginar; `tipo` 1 = despesa, 2 = receita), 45 formas ativas. | Selects do formulário vêm dessas três listas, em cache. |
| Latência: pagar 0,65 s/100, receber 2,3 s/100; teto 3 req/s. Um trimestre de receber tem ~671 contas = 7 páginas ≈ 16 s. | O sync roda com **orçamento de tempo** (20 s) e **continua na chamada seguinte**; a tela nunca espera o Bling. |
| `bling_post()` já existe (plano 250, branch `exec-250` — este worktree nasce dele). | Não criar outro POST; reusar. |

## Decisões

1. **Espelho no `app.sqlite`** (tabela `bling_contas`, uma linha por `(tipo, id)`), nunca no
   `clientes.sqlite`. A tela lê SÓ do espelho: filtro, pesquisa, paginação e totais são SQL local.
   Meta: `GET` da lista em **< 300 ms** e **zero** chamadas ao Bling.
2. **Sync em segundo plano, disparado pela tela**: ao abrir a aba (ou clicar "Atualizar"), o
   front faz `POST action=sync` e mostra "Sincronizando…"; o servidor pagina a janela pedida com
   orçamento de 20 s, grava, e devolve `parcial:true` se sobrou; o front repete o POST até
   terminar (máx. 6 vezes) e só então recarrega a lista. **Lock** por tipo (60 s) impede dois
   syncs simultâneos — o segundo recebe `em_andamento:true` e o front só faz polling.
   Não depende de cron nem de `fastcgi_finish_request` (servidor é Apache/HostGator, sem shell).
3. **Janela padrão** = do 1º dia do mês anterior ao último dia do mês seguinte (3 meses, é o que
   o Bling mostra: "01/07 até 30/09"). Janela pedida fora da sincronizada → sync daquela janela.
4. **Remoção**: conta que sumiu do Bling some do espelho — depois de completar a janela, apaga
   as linhas do tipo com `vencimento` na janela e `visto_em < iniciado_em` do sync.
5. **Detalhe de pagar** (histórico etc.) é buscado no sync **só para linhas novas ou cujo
   `situacao`/`valor` mudou** (`detalhe_em IS NULL`), dentro do orçamento; o que não coube fica
   para a próxima rodada — a tela mostra "—" no histórico enquanto isso.
6. **Incluir conta** (a pagar): formulário espelho do Bling — Fornecedor (autocomplete), Valor*,
   Emissão* (hoje), Competência* (hoje), Vencimento*, Histórico, Forma de pagamento, Conta
   financeira, Categoria, Nº documento — **sem** Juros/Multa (a API de criação não os aceita; são
   do cadastro da forma). Botões **Salvar** e **Salvar e dar baixa**. Idempotência por `chave`
   (UUID do formulário) como no 250. Depois de criar, a linha entra no espelho pelo detalhe
   (`GET /contas/pagar/{id}`) — sem esperar sync.
7. **Incluir conta a receber NÃO entra** neste plano (pedido foi o formulário de pagar); a
   lista de receber é espelho completo. Boletos, remessa, recibos, "gerenciar" — fora.
8. **Front em arquivo próprio** `web/app-financeiro.js` (≤ 500 linhas). O bloco `FIN*` de
   `app-gestao.js` (≈ 210 linhas, do `/* === FINANCEIRO` até o fim de `renderFinanceiro`) é
   **removido** e `renderFinanceiro()` vira `return FinanceiroUI.render();`. `gestao.php` carrega
   `app-financeiro.js` antes de `app-gestao.js`. (`app-gestao.js` tem 2.766 linhas; isto o
   diminui.)
9. **Papéis**: os de `GESTAO_SUB['financeiro']` (admin, analitico) para tudo, inclusive incluir —
   a aba já é restrita a quem cuida do dinheiro. Vendedor não vê.
10. **Contrato do `GET` muda** (a lista deixa de ir ao Bling): `test-financeiro-acesso.sh`
    (plano 248) passa a esperar **200 com `rows:[]` + `sync.erro`** quando não há token, e o
    **`POST action=sync` sem token → 502**. Atualizar o teste no mesmo commit, com o motivo.

## Layout (espelho das telas do Bling, com o design do painel — tokens existentes, ícones lucide)

```
Financeiro · espelho do Bling                      [sincronizado há 3 min · ↻ Atualizar]
[ Pagar | Receber ]   [🔍 Pesquise por nome, histórico ou nº documento] [De] [Até]
[Situação: Todas|Em aberto|Atrasada|Pago]  [Categoria ▾]  [Forma de pagamento ▾]   [+ Incluir conta]  (só em Pagar)
┌ tabela (lg: 3/4) ───────────────────────────────────────┐ ┌ Informações (lg: 1/4) ┐
│ Fornecedor | Histórico | Forma | Vencimento | Valor | Sit. │ │ Quantidade      671    │
│ (receber: Cliente | Histórico | Forma | Venc. | Taxa |     │ │ Valor total 116.975,29 │
│           Valor | Líquido | Situação)                      │ │ Taxa total    1.657,36 │  (receber)
│ linha clicável → detalhe (histórico, saldo, emissão,       │ │ Líquido     115.317,93 │  (receber)
│ competência, categoria, conta financeira)                  │ │ Em aberto / Pago       │
└ paginação 50 por página (client-side sobre o resultado) ──┘ └────────────────────────┘
Drawer "Incluir conta" (Pagar): Fornecedor* (autocomplete: bling_contatos local + GET /contatos?pesquisa=),
  Valor*, Emissão*, Competência*, Vencimento*, Histórico (≤ 2000), Forma de pagamento ▾, Conta financeira ▾,
  Categoria ▾ (só tipo despesa), Nº documento · [Cancelar] [Salvar e dar baixa] [Salvar]
```
Situação: chip amarelo "Em aberto", vermelho "Atrasada" (em aberto + vencimento < hoje), verde
"Pago/Recebido", cinza demais. Regras de UX: alvos ≥ 44 px, `inputmode`, erro junto do campo com
`role="alert"`, botão travado durante o salvar, 375 px sem scroll lateral (tabela dentro de
`overflow-x-auto`), foco visível.

## Recon (ler antes de mexer)

- `web/inc/financeiro.php` (79 l.) — `financeiro_params()` (nomes DIFERENTES de filtro por tipo — não mexer),
  `financeiro_normalizar()`, `financeiro_totais()`, `financeiro_periodo_padrao()`, `FINANCEIRO_SITUACOES`.
- `web/api/financeiro.php` (120 l.) — gate (`role_can('gestao') && gestao_sub_can('financeiro')`), `session_write_close()`,
  detalhe, o laço de nomes com `usleep(350000)` e `bling_contatos`.
- `web/inc/bling_client.php` — `bling_get`, `bling_post` (250), `bling_contas($tipo,$params)` (timeout 10),
  `bling_conta_detalhe($tipo,$id)`, `bling_contato($id)`, `BLING_GET_STUB`/`BLING_POST_STUB`.
- `web/inc/cadastro.php` (250) — `_cad_cache()` (cache genérico em `bling_cache`), idempotência por chave,
  `_cad_centavos`/`_cad_arred`: reusar o idioma, não copiar código (mover `_cad_cache` para
  `inc/bling_client.php` como `bling_cache_lembrar(chave, ttl, callable)` se ficar mais limpo — aí o 250 passa a chamar essa).
- `web/inc/db.php` — `db_migrate()`; tabelas `bling_contatos` (248), `cadastros`/`bling_cache` (250).
- `web/app-gestao.js` l. ~2118-2330 — o bloco FIN atual (o que vai ser movido); `gesTag`, `brl`, `dmy`, `nf`, `esc`, `$` são de `app-shared.js`/`app-gestao.js`.
- `web/gestao.php` l. 109-111 — os `<script>`.
- `deploy/test-financeiro.php` (puro) e `deploy/test-financeiro-acesso.sh` (HTTP, sessão forjada) — os dois continuam existindo.
- `deploy/test-cadastro.sh` (250) — molde do **Bling falso que grava os POSTs recebidos** e conta chamadas.
- `.github/workflows/testes.yml` — lista shell manual.

## Escopo de arquivos

### `web/inc/db.php` — em `db_migrate()`, depois de `bling_cache`
```sql
CREATE TABLE IF NOT EXISTS bling_contas (
  tipo               TEXT NOT NULL,          -- 'pagar' | 'receber'
  id                 INTEGER NOT NULL,       -- id da conta no Bling
  contato_id         INTEGER,
  contato_nome       TEXT,
  contato_documento  TEXT,
  historico          TEXT,
  numero_documento   TEXT,
  vencimento         TEXT NOT NULL,          -- Y-m-d
  emissao            TEXT,
  competencia        TEXT,
  valor              REAL NOT NULL,
  saldo              REAL,
  situacao           INTEGER NOT NULL,       -- 1..7 do Bling
  forma_pagamento_id INTEGER,
  portador_id        INTEGER,
  categoria_id       INTEGER,
  origem_numero      TEXT,                   -- receber: NF/pedido
  origem_url         TEXT,
  taxa               REAL,                   -- receber: valor × aliquota/100 + taxas.valor da forma
  liquido            REAL,                   -- receber: valor − taxa
  detalhe_em         TEXT,                   -- NULL = detalhe (histórico etc.) ainda não buscado
  visto_em           TEXT NOT NULL,          -- último sync que devolveu esta conta
  atualizado_em      TEXT NOT NULL,
  PRIMARY KEY (tipo, id)
);
CREATE INDEX IF NOT EXISTS idx_bling_contas_venc ON bling_contas(tipo, vencimento);
CREATE INDEX IF NOT EXISTS idx_bling_contas_nome ON bling_contas(tipo, contato_nome);
CREATE TABLE IF NOT EXISTS financeiro_sync (
  tipo          TEXT PRIMARY KEY,
  de            TEXT, ate TEXT,              -- janela em sincronização/sincronizada
  pagina        INTEGER NOT NULL DEFAULT 0,  -- próxima página a buscar; 0 = lista completa
  iniciado_em   TEXT, concluido_em TEXT,
  lock_ate      INTEGER NOT NULL DEFAULT 0,  -- epoch; > agora = alguém sincronizando
  erro          TEXT
);
```

### `web/inc/bling_client.php`
- `bling_cache_lembrar(string $chave, int $ttl, callable $carregar): array` — o `_cad_cache` do 250
  generalizado (TTL por chamada; falha transitória devolve o último valor conhecido e não grava vazio).
  `inc/cadastro.php` passa a usar esta. Comentar que 250 e 251 dividem.
- `bling_conta_baixar(string $tipo, int $id, array $body): array` → `bling_post("/contas/$tipo/$id/baixar", $body)`.

### `web/inc/financeiro.php` (79 → ≤ 400 linhas; se estourar, separar `inc/financeiro_sync.php`)
Manter tudo que existe (os testes puros cobrem) e acrescentar:
- `financeiro_janela_padrao(string $hoje): [de, ate]` — 1º dia do mês anterior → último dia do mês seguinte.
- `financeiro_taxa(float $valor, ?array $forma): [taxa, liquido]` — `taxas.aliquota`/`taxas.valor`; forma sem taxas → `[0, valor]`. Arredondar em centavos com `floor(x+0.5)` (mesmo idioma do 250).
- `financeiro_refs(bool $forcar=false): array` → `{formas:[{id,descricao,taxas}], categorias:[{id,descricao,tipo}], portadores:[{id,descricao}]}`.
  Formas: lista `?situacao=1` + **detalhe de cada uma** (só o detalhe traz `taxas`), 0,35 s entre chamadas, cache **24 h** (`bling_cache` chave `fin_formas`); categorias paginadas (`limite=100`, até 5 páginas), cache 24 h; portadores `?situacoes[]=1`, cache 24 h.
- `financeiro_linha(string $tipo, array $row, array $formasPorId, ?string $nomeCache): array` — lista → linha do espelho (sem detalhe). Receber: `contato_nome/documento` da lista, `origem_numero/url`, `taxa/liquido`; pagar: `contato_nome` = `$nomeCache` (pode ser null).
- `financeiro_aplicar_detalhe(array $linha, array $detalhe): array` — historico, numero_documento, emissao, competencia, saldo, portador_id, categoria_id, `detalhe_em=agora`.
- `financeiro_sincronizar(PDO $pdo, string $tipo, string $de, string $ate, int $orcamentoSeg = 20): array`:
  1. **Lock**: `UPDATE financeiro_sync SET lock_ate=? WHERE tipo=? AND lock_ate < ?` (linha criada com `INSERT OR IGNORE` antes). `rowCount()==0` → `['em_andamento'=>true]`.
  2. Se `pagina==0` **ou** janela diferente da gravada → `pagina=1`, `iniciado_em=agora`, grava `de/ate`.
  3. `try/finally` que **sempre** zera `lock_ate`. Laço: `bling_contas($tipo, financeiro_params($tipo,$de,$ate,null,$pagina))`; `null` → grava `erro`, devolve `['ok'=>false,'erro'=>…]`; upsert das linhas (`visto_em=agora`; `INSERT … ON CONFLICT(tipo,id) DO UPDATE` que **preserva** `historico/emissao/competencia/detalhe_em` e zera `detalhe_em` só se `situacao` ou `valor` mudou); `usleep(350000)`; `pagina++`; para quando vier < 100 linhas (→ `pagina=0`) ou o orçamento acabar (→ devolve `parcial:true`).
  4. Quando a lista completa (`pagina==0`): `DELETE FROM bling_contas WHERE tipo=? AND vencimento BETWEEN ? AND ? AND visto_em < iniciado_em`; depois, no orçamento que sobrar: **pagar** → detalhes de `detalhe_em IS NULL` (mais recentes primeiro, 0,35 s entre chamadas) e nomes de `contato_nome IS NULL` via `bling_contatos`/`bling_contato()`; `concluido_em=agora` só quando não sobrou nada pendente (senão `parcial:true`).
  5. Devolve `['ok'=>true,'parcial'=>bool,'paginas'=>n,'linhas'=>n,'pendentes'=>n,'concluido_em'=>…]`.
- `financeiro_listar(PDO $pdo, string $tipo, array $f): array` — SQL sobre o espelho com `?` (nunca concatenar): `vencimento BETWEEN`, `q` → `LIKE` em `contato_nome`, `historico`, `numero_documento`, `origem_numero` (com `%q%`, `ESCAPE`), `situacao` (`1`, `2`, `'atrasada'` = `situacao=1 AND vencimento < hoje`), `categoria_id`, `forma_pagamento_id`; `ORDER BY vencimento, id`; `LIMIT per OFFSET`; devolve `rows` + `totais` calculados por **`SELECT COUNT(*), SUM(valor), SUM(taxa), SUM(liquido), SUM(CASE situacao…)`** sobre o MESMO filtro (sem o LIMIT).
- `financeiro_incluir(PDO $pdo, array $u, array $b): [status, json]` — valida (`contato_id` int > 0, `valor` centavos > 0, datas `Y-m-d`, `historico` ≤ 2000, `numero_documento` ≤ 60, `forma_id/portador_id/categoria_id` **presentes em `financeiro_refs()`** ou vazios, `dar_baixa` exige portador + categoria); idempotência por `chave` (`bling_cache` chave `fin_incluir:<chave>`, 24 h: repetido → mesmo resultado, `repetido:true`); `bling_post('/contas/pagar', {situacao:1, vencimento, vencimentoOriginal:vencimento, valor, contato{id}, dataEmissao, competencia, historico, numeroDocumento?, formaPagamento{id}?, portador{id}?, categoria{id}?})`; se `dar_baixa`: `bling_conta_baixar('pagar', id, {data: hoje, usarDataVencimento:false, portador{id}, categoria{id}, historico})` — falha da baixa NÃO desfaz a conta: responde 200 com `baixada:false` e `aviso`; depois `bling_conta_detalhe('pagar', id)` → `financeiro_linha`+`financeiro_aplicar_detalhe` → upsert no espelho (com `contato_nome` do formulário e `bling_contatos`); `audit('financeiro_incluiu', email, "pagar id=… valor=… baixa=…")`.
- `financeiro_buscar_contatos(PDO $pdo, string $q): array` — `bling_contatos` local (`LIKE`, 10) **+** `bling_get('/contatos', ['pesquisa'=>$q, 'limite'=>10], 5)` (só se `q` ≥ 3 caracteres), mesclados por id, grava os novos em `bling_contatos`.

### `web/api/financeiro.php` (reescrever, ≤ 150 linhas — só HTTP)
- Gate como hoje; `session_write_close()` **depois** do `csrf_check` nos POSTs.
- `GET ?tipo&de&ate&q&situacao&categoria&forma&pagina&per` → `{ok, rows, totais, sync:{concluido_em, pagina, em_andamento (lock_ate>agora), erro, de, ate}, refs}`; `per` 20-200 (padrão 50). Validação igual à de hoje (datas, tipo, página). **Nunca chama o Bling.** `refs` só na 1ª página sem `q` (economiza bytes), ou `?refs=1`.
- `GET ?tipo&detalhe=id` → do espelho se `detalhe_em` preenchido; senão Bling (como hoje) e grava no espelho.
- `GET ?contatos=<q>` → `financeiro_buscar_contatos`.
- `POST {action:'sync', tipo, de?, ate?, csrf}` → `financeiro_sincronizar` (janela pedida ou padrão); Bling falhou → **502** `{ok:false, message}`; lock → 200 `{ok:true, em_andamento:true}`; senão 200 com o retorno. `set_time_limit(60)`.
- `POST {action:'incluir', tipo:'pagar', chave, conta:{…}, csrf}` → `financeiro_incluir`. Outro `tipo` → 400.

### `web/app-financeiro.js` (novo, ≤ 500) — `window.FinanceiroUI = { render }`
- Estado `FIN` (tipo, de, ate, q, situacao, categoria, forma, pagina, rows, totais, refs, sync, loading, expandido, detalhes Map).
- `render()` monta o layout acima em `#ges-body`; `carregar()` → `GET` (debounce 250 ms na pesquisa; `seq` para a resposta mais nova mandar); `sincronizar(forcar)` → se `sync.concluido_em` ausente, mais velho que **10 min**, janela diferente, ou `forcar`: `POST sync` em laço até `parcial:false` (máx. 6; se `em_andamento`, espera 3 s e tenta de novo, máx. 20 vezes), atualizando o chip "Sincronizando… página N", e ao final `carregar()`. Erro → chip vermelho com a mensagem e a lista continua a do espelho.
- Tabela por tipo (colunas do layout), linha expansível com detalhe (`?detalhe=`), paginação 50, KPIs em "Informações".
- Drawer "Incluir conta": `chave = crypto.randomUUID()` por abertura; autocomplete de fornecedor com `<datalist>` alimentado por `?contatos=` (≥ 3 caracteres, debounce); `Salvar` / `Salvar e dar baixa` (este só habilita com conta financeira + categoria); botão travado durante o POST; 400 → erro no campo (`campo`); 200 → fecha, mensagem "Conta #id incluída (e baixada)", `carregar()`; 502 → mensagem, mantém a chave.
- Formatação de dinheiro com `brl()`; datas com `dmy()`; nada de `Number()` em ids.

### `web/app-gestao.js`
- Remover o bloco FIN (`finDataIso`… até o fim de `renderFinanceiro`, ~l. 2118-2330); `function renderFinanceiro() { return FinanceiroUI.render(); }`. Nada mais muda.

### `web/gestao.php` — `<script src="app-financeiro.js"></script>` antes de `app-gestao.js`.

### `web/inc/cadastro.php` — trocar `_cad_cache` por `bling_cache_lembrar` (comportamento idêntico; `test-cadastro.sh` prova).

### Testes (todos no `testes.yml` no mesmo commit)
- **`deploy/test-financeiro.php`** (puro, existente) — acrescentar: `financeiro_janela_padrao('2026-08-31') === ['2026-07-01','2026-09-30']`; `financeiro_taxa(105.65, {taxas:{aliquota:1, valor:0}}) === [1.06, 104.59]` (é a linha "Manuela Manzioli" do print) e `financeiro_taxa(184.95, {taxas:{aliquota:6.32,valor:0}}) === [11.69, 173.26]`; `financeiro_linha` para os dois shapes; `financeiro_aplicar_detalhe`.
- **`deploy/test-financeiro-espelho.sh`** (novo, molde `test-cadastro.sh`): Bling falso que **conta cada chamada** em `$W/bling/hits.txt` e grava os POSTs; responde `GET /contas/receber` com **2 páginas** (100 + 3 linhas, `formaPagamento{id:4139559}`, contato com nome, origem), `GET /contas/pagar` com 2 linhas sem nome, `GET /contas/pagar/{id}` com histórico, `GET /contatos/{id}` com nome, `GET /formas-pagamentos` (lista sem taxas) e `/formas-pagamentos/{id}` (com `taxas{aliquota:1}`), `GET /categorias/receitas-despesas`, `GET /contas-contabeis`, `GET /contatos?pesquisa=` → 1 contato, `POST /contas/pagar` → `{data:{id:901}}` (grava), `POST /contas/pagar/901/baixar` → `{data:{}}` (grava), `GET /contas/pagar/901` → detalhe. Checks:
  1. `GET ?tipo=receber` antes de qualquer sync → 200, `rows:[]`, `sync.concluido_em == null` e **hits do Bling == 0**.
  2. `POST sync receber` → 200, `parcial:false`, `linhas == 103`; espelho tem 103 linhas; `taxa` da linha de 105,65 == 1.06 e `liquido` == 104.59.
  3. `GET ?tipo=receber` → 103 no total (`totais.n`), `totais.taxa` e `totais.liquido` somados, **hits não aumentaram**, e `time_total` do curl **< 0,3 s**.
  4. `GET ?tipo=receber&q=Manuela` → 1 linha; `&situacao=atrasada` conta só vencidas em aberto; `&forma=4139559` filtra.
  5. `POST sync pagar` → 2 linhas com `historico` preenchido (veio do detalhe) e `contato_nome` (veio de `/contatos/{id}`); `bling_contatos` tem os 2.
  6. Segundo `POST sync pagar` sem mudança → **não** rebusca detalhe (hits de `/contas/pagar/{id}` iguais).
  7. Lock: `UPDATE financeiro_sync SET lock_ate = <agora+60>` no sqlite → `POST sync` → `em_andamento:true`, hits iguais.
  8. Remoção: Bling falso passa a devolver só 1 linha de pagar (arquivo-flag) → sync → espelho fica com 1.
  9. `POST incluir` sem csrf → 403; papel `vendedor` → 403; `valor:0` → 400 `campo`; `dar_baixa:true` sem portador → 400.
  10. `POST incluir` válido (chave A, `dar_baixa:false`) → 200 `id==901`; `post-contas-pagar-1.json` tem `situacao 1`, `vencimento == vencimentoOriginal`, `contato.id`, `historico`, **sem** `numeroBanco`/`borderos`; espelho tem a linha 901 com `historico`; mesma chave de novo → `repetido:true` e sem 2º POST.
  11. `POST incluir` com `dar_baixa:true` (chave B, portador + categoria) → `baixada:true`; `post-baixar-1.json` tem `data`, `usarDataVencimento:false`, `portador.id`, `categoria.id`, `historico`.
  12. `GET ?contatos=Luc` → 200 com o contato do Bling falso e ele gravado em `bling_contatos`.
- **`deploy/test-financeiro-acesso.sh`** — atualizar os 2 últimos checks (decisão 10): `GET` válido sem token → **200** com `rows:[]` e `sync.erro` nulo (nunca sincronizou); `POST action=sync` sem token → **502** `ok:false`. Manter os 5 primeiros.
- `bash deploy/test-cadastro.sh` continua passando (a troca `_cad_cache` → `bling_cache_lembrar`).

## Critérios de aceite
1. `php -l` limpo; `node --check web/app-financeiro.js web/app-gestao.js`; `wc -l`: `app-financeiro.js` ≤ 500, `app-gestao.js` **menor** que antes (2.766), `inc/financeiro.php` ≤ 400 (ou split).
2. `php deploy/test-financeiro.php`, `bash deploy/test-financeiro-espelho.sh`, `bash deploy/test-financeiro-acesso.sh`, `bash deploy/test-cadastro.sh` passam; os dois novos/alterados estão no `testes.yml`.
3. **Mutação 1** (velocidade): fazer o `GET` da lista chamar `financeiro_sincronizar` antes de responder → o check 3 (hits do Bling iguais e < 0,3 s) FALHA. Desfazer.
4. **Mutação 2** (dinheiro): trocar `aliquota/100` por `aliquota` em `financeiro_taxa` → `test-financeiro.php` falha (1,06 vira 105,65). Desfazer.
5. **Mutação 3** (lock): remover a condição `lock_ate < ?` do UPDATE → check 7 falha. Desfazer.
6. No navegador (bancada: `CADASTRO_KEEP_ALIVE`-style — acrescentar `FIN_KEEP_ALIVE=1` no teste novo para deixar os dois `php -S` vivos; sessão de admin): aba Financeiro abre **instantânea** com o espelho, chip "Sincronizando…" aparece e some, pesquisa por nome filtra ao digitar, Receber mostra Taxa/Líquido e o card Informações com os 4 totais, "Incluir conta" cria a 901 e ela aparece na lista; 375 px sem scroll lateral. Relatar o que viu.
7. Sem `Co-Authored-By`, nada em `web/data/`, nenhum segredo.

## O que o executor deve relatar
- `wc -l` de todos os arquivos tocados (antes/depois de `app-gestao.js`).
- Saída dos 3 testes e das 3 mutações.
- Quanto tempo o `GET` da lista leva com 103 linhas no espelho (o `time_total` do check 3).
- Qualquer campo do formulário do Bling que ficou de fora e por quê.
