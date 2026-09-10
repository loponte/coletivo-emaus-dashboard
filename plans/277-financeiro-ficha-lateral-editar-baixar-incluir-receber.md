# Plano 277 — Financeiro: ficha lateral no padrão de Clientes & Vendas, editar e dar baixa (pagar e receber), incluir conta a receber

Pedido do operador (10/09/2026, com prints do Bling e da aba): ao clicar numa conta do
"Financeiro · espelho do Bling", abrir uma **aba lateral** (drawer, como o Bling abre "Conta a
pagar" à direita) onde dá para **ver a ficha completa e mexer** — editar os campos e dar baixa —
tanto em contas a pagar quanto a receber; e **incluir** conta a receber também (hoje só pagar).
"No geral ser mais detalhado, mais bonito, como ficou o Clientes & Vendas" — o padrão visual é o
da ficha do pedido (`app-pedido-detalhe.js`): seções com cabeçalho maiúsculo pequeno, pares
rótulo/valor, seção vazia some (nada de "—").

## Fatos da API do Bling (spec `bling-openapi.json`, conferida em 10/09/2026)

- `PUT /contas/pagar/{id}` e `PUT /contas/receber/{id}` — corpo = `ContasDadosBaseDTO` (`situacao`
  1 Aberto/2 Pago/3 Parcial/4 Devolvido/5 Cancelado, `vencimento`, `valor`, `contato{id}`,
  `formaPagamento{id}`) + `vencimentoOriginal`, `dataEmissao`, `competencia`, `historico`,
  `numeroDocumento`, `portador{id}`, `categoria{id}` (receber também `vendedor{id}`). A spec marca
  `numeroBanco` e `borderos` como obrigatórios, mas no POST provou-se que NÃO são (plano 251) —
  no PUT, **leia a conta inteira antes e sobreponha** (mesmo idioma de `bling_contato_atualizar()`
  e `bling_pedido_atualizar()`), sem mandar `id`, `saldo`, `borderos`, `ocorrencia`, `numeroBanco`.
- `POST /contas/receber` — mesmo corpo mínimo do pagar (`situacao:1, vencimento,
  vencimentoOriginal, valor, contato{id}, dataEmissao, competencia, historico`).
- `POST /contas/{tipo}/{id}/baixar` — `ContasBaixarContaDTO`: `data`, `usarDataVencimento`,
  `portador{id}`, `categoria{id}`, `historico` (obrigatórios); `juros`, `desconto`, `acrescimo`,
  `valorRecebido`, `tarifa` opcionais. Já existe `bling_conta_baixar()`.
- `DELETE` NÃO entra neste plano.

## Recon (caminhos reais; leia antes de editar)

- `web/app-financeiro.js` (203 linhas, linhas LONGAS) — IIFE, `window.FinanceiroUI = {render}` :202.
  Estado `FIN` :5-11 (`expandido`, `detalhes: Map`, `drawer`). `detalheHtml()` :41-51 (o painel
  expandido de hoje — grid chapado com `campo()` que imprime "—"; **morre**). `desenharTabela()`
  :65-88 (linha `.fin-row`, colspan fixo 8 mesmo com 6 colunas — bug; o clique em :83-86 alterna
  `FIN.expandido`). `desenharKpis()` :90-98. `carregar()` :100-109. `filtrosHtml()` :138-148
  (botão `+ Incluir conta` só em `pagar`, :147). `render()` :150-154. `abrirDrawer()` :169,
  `drawerHtml()` :170-182 (drawer `fixed inset-0 z-50 … flex justify-end` + `<section
  class="w-full max-w-lg h-full overflow-y-auto bg-ink-900 p-5" role="dialog">`; campos
  `fin-fornecedor` + datalist `fin-contatos`, `fin-valor`, `fin-emissao`, `fin-competencia`,
  `fin-vencimento`, `fin-historico`, `fin-forma-id`, `fin-portador-id`, `fin-categoria-id`
  (filtra `tipo === 1`), `fin-numero-documento`; botões `fin-cancelar`, `fin-baixar` (nasce
  disabled; habilita com portador+categoria :187-188), `fin-salvar`), `ligarDrawer()` :184-190,
  `salvar()` :193-200 (POST `action:'incluir'`, `chave` = `crypto.randomUUID()`), sem Esc e sem
  trava de foco.
- Padrão visual a copiar — `web/app-pedido-detalhe.js`: `pedVal/pedPar/pedSec` :47-49;
  `pedFichaHtml()` :141-147 (grid `md:grid-cols-2`); modal com Esc + Tab-trap + retorno de foco
  `abrirEdicaoPedido()` :188-237. Chevron de linha: `app-gestao.js` :1106. Tags: `gesTag()` em
  `app-shared.js` :326; `situacao()` do financeiro :35-39.
- `web/api/financeiro.php` (117 linhas) — papéis: `role_can($role,'gestao') && gestao_sub_can($role,'financeiro')`
  (admin e gestor) :31-34; GET :37-61 (`?tipo=&detalhe=<id>` :41-49 lê `bling_contas`, busca no
  Bling se `detalhe_em` vazio, e faz upsert); POST :63-117: `sync` e `incluir` (**só pagar**, :114);
  qualquer outra ação → 400 :117. CSRF :66 e `session_write_close()`.
- `web/inc/financeiro.php` (216 linhas, linhas LONGAS) — `financeiro_linha()` :106-119,
  `financeiro_aplicar_detalhe()` :121-128, `financeiro_espelho_upsert()` :130-136,
  `_fin_data/_fin_centavos/_fin_erro` :154-156, `financeiro_incluir()` :165-210 (validação por
  campo → `[400, {ok:false, campo, message}]`; idempotência em `financeiro_inclusoes`; corpo do
  POST :188-189; adoção em `incerto` :190-191 usa `bling_get('/contas/pagar', …)`), `financeiro_buscar_contatos()` :212-216.
- `web/inc/db.php` — `bling_contas` :244-254 (não tem `vencimento_original`), `financeiro_inclusoes` :261-270.
- `web/inc/bling_client.php` — `bling_request($method,$path,$body)` :204 (PUT genérico, tolera
  204); `bling_conta_detalhe($tipo,$id)` :350; `bling_conta_baixar($tipo,$id,$body)` :356;
  `bling_contato_atualizar()` :256-281 (molde "lê inteiro → sobrepõe → PUT").
- Hosts: `web/gestao.php` :49-53 e `web/clientes.php` :53-57 carregam `app-financeiro.js`.
- Testes: `deploy/test-financeiro-espelho.sh` (157 linhas, 63 checks; Bling falso :32-73, painel
  em `FIN_PORT` 8252, sessões forjadas :29-30; `FIN_KEEP_ALIVE=1` deixa a bancada de pé);
  `deploy/test-financeiro-acesso.sh` (14 checks, porta 8248); `deploy/test-financeiro-cutucada.sh`;
  `php deploy/test-financeiro.php` (18 checks puros). Molde de teste DOM sem navegador:
  `deploy/test-pedido-detalhe-dom.mjs` (node:vm + stubs, 122 linhas).

## Escopo de arquivos

- Novo `web/inc/financeiro_escrita.php` (≤ 300 linhas, **quebre as linhas — nada do estilo
  minificado de `inc/financeiro.php`**): `financeiro_editar()`, `financeiro_baixar()`,
  `bling_conta_atualizar()`; e `financeiro_incluir()` passa a aceitar `$tipo` (edite em
  `inc/financeiro.php`, mínimo necessário).
- `web/api/financeiro.php`: `incluir` com `tipo` pagar|receber; ações novas `editar` e `baixar`.
- `web/inc/db.php`: coluna `vencimento_original TEXT` em `bling_contas` (CREATE + ALTER
  idempotente no molde que o arquivo já usa para colunas novas — procure `ALTER TABLE` no arquivo);
  `inc/financeiro.php`: `financeiro_aplicar_detalhe()` grava `vencimentoOriginal`;
  `financeiro_espelho_upsert()` ganha a coluna.
- Novo `web/app-financeiro-ficha.js` (≤ 450 linhas): drawer com ficha + formulário
  (editar/baixar/incluir). `web/app-financeiro.js` perde `detalheHtml`/expand/drawer antigo e
  passa a chamar o novo (`window.FinanceiroFicha`). Carregue o novo arquivo logo após
  `app-financeiro.js` em `gestao.php` e `clientes.php`.
- Testes: `deploy/test-financeiro-espelho.sh` (+ checks), novo `deploy/test-financeiro-ficha-dom.mjs`,
  e registre os dois em `.github/workflows/testes.yml` ao lado dos outros do financeiro (:163-166).

## Passos

1. **Backend — `financeiro_escrita.php`**
   - `bling_conta_atualizar(string $tipo, int $id, array $mud): array` — `bling_conta_detalhe()`;
     null → `['status'=>404]`; remove `id, saldo, borderos, ocorrencia, numeroBanco`; sobrepõe
     `$mud` (chaves já no formato do Bling: `valor`, `vencimento`, `vencimentoOriginal`,
     `dataEmissao`, `competencia`, `historico`, `numeroDocumento`, `formaPagamento{id}`,
     `portador{id}`, `categoria{id}`, `contato{id}`); `bling_request('PUT', "/contas/$tipo/$id", $body)`;
     devolve o receipt + `'enviado' => $body` (o teste confere). Situação NÃO é editável aqui
     (baixa é `baixar`).
   - `financeiro_editar(PDO $pdo, array $u, string $tipo, int $id, array $b): array` — validação
     igual à do incluir (reuse `_fin_data/_fin_centavos/_fin_erro`; refs via `financeiro_refs()`),
     campos: `valor`, `vencimento`, `emissao`, `competencia`, `historico`, `numero_documento`,
     `forma_id`, `portador_id`, `categoria_id`, `contato_id` (opcional; se vier, > 0), todos
     opcionais mas ≥ 1 tem que vir; `vencimento_original` = o gravado (ou o novo vencimento se a
     conta não tinha). Bling 2xx → re-lê `bling_conta_detalhe`, `financeiro_aplicar_detalhe(financeiro_linha(...))`
     + `financeiro_espelho_upsert`; devolve `[200, ['ok'=>true, 'linha'=>$linhaFormatada]]` onde a
     linha tem o mesmo shape de `financeiro_listar()` (reaproveite a formatação: extraia de
     `financeiro_listar` um helper `_fin_formatar_linha()` ou refaça o mesmo mapeamento). Bling
     4xx/5xx/0 → `[502, ['ok'=>false, 'message'=>…]]` com o texto do Bling. `audit('financeiro_editou', email, "$tipo id=$id campos=a,b,c")`.
   - `financeiro_baixar(PDO $pdo, array $u, string $tipo, int $id, array $b): array` — `data`
     (obrigatória, `_fin_data`), `portador_id` e `categoria_id` (obrigatórios, validados),
     `historico` (≤ 2000; default = histórico da conta), `juros`, `desconto`, `acrescimo`
     (centavos ≥ 0, opcionais) → `bling_conta_baixar($tipo,$id, [...,'usarDataVencimento'=>false])`;
     2xx → re-lê + upsert; devolve `linha`. `audit('financeiro_baixou', …)`.
   - `financeiro_incluir()` ganha `string $tipo` (assinatura `financeiro_incluir(PDO $pdo, array $u, array $b, string $tipo = 'pagar')`):
     POST em `/contas/$tipo`, adoção em `incerto` lista `/contas/$tipo`, `bling_conta_baixar($tipo, …)`,
     `financeiro_linha($tipo, …)`, audit com o tipo. Categoria: pagar aceita `tipo` 1 ou vazio;
     receber aceita 2 ou vazio (`financeiro_refs()['categorias'][*]['tipo']`).
2. **`api/financeiro.php`**: `incluir` — `$tipo` em `['pagar','receber']` senão 400; `editar` —
   `{action:'editar', tipo, id, conta:{…}, csrf}`; `baixar` — `{action:'baixar', tipo, id,
   baixa:{data, portador_id, categoria_id, historico, juros, desconto, acrescimo}, csrf}`; `id`
   `^[1-9]\d*$`. Mesmos portões (sessão, papel, CSRF, `session_write_close()`). Exceção → audit +
   500 como o incluir faz.
3. **Espelho**: `vencimento_original` (db.php + aplicar_detalhe + upsert + `financeiro_listar`
   devolve na linha). O GET `?detalhe=` já devolve o detalhe do espelho — agora com o campo.
4. **Front — `app-financeiro-ficha.js`** expõe `window.FinanceiroFicha = { abrir(row, tipo),
   abrirIncluir(tipo), fechar, aoSalvar(cb) }`, usa `$`, `esc`, `brl`, `dmy`, `gesTag`, `C` de
   `app-shared.js` e `FIN.refs` passado por parâmetro (não leia `FIN` direto — receba `{refs,
   nomeRef, post, fetchJson}` num `init(deps)` chamado por `app-financeiro.js`).
   - Drawer à direita: `fixed inset-0 z-[60]` + backdrop `bg-black/55 backdrop-blur-sm` + `<aside
     role="dialog" aria-modal="true" class="ml-auto h-full w-full max-w-2xl overflow-y-auto
     lg-strong p-5">` (copie o idioma de classes do modal do pedido). Esc fecha, Tab preso, foco
     volta ao `.fin-row` que abriu. Cabeçalho: `Conta a pagar` / `Conta a receber` + tag de
     situação (Atrasada/Em aberto/Pago-Recebido) + botão ✕.
   - **Ficha** (modo leitura, padrão `pedSec/pedPar` — reimplemente os 3 helpers localmente com
     os MESMOS nomes de classe): grid `md:grid-cols-2`. Coluna 1: `Fornecedor`/`Cliente` (nome,
     documento, id Bling), `Valores` (valor, saldo, **taxa e líquido só em receber e só se
     existirem**), `Datas` (emissão, competência, vencimento, vencimento original). Coluna 2:
     `Pagamento` (forma, conta financeira, categoria, nº documento), `Histórico` (texto),
     `Origem` (número do pedido/NF e link `url` se houver). Se `detalhe_em` da linha for vazio,
     busca `?tipo=&detalhe=` ao abrir (o cache `detalhes` já existe — mova-o para cá) e mostra
     "carregando…" na seção enquanto isso.
   - Barra de ações no rodapé (mesmo `flex flex-wrap items-center gap-2 mt-3 pt-2 border-t
     border-line/40`): `Editar`, `Dar baixa` (some se `situacao === 2`), `Fechar`.
   - **Editar** troca a ficha pelo formulário pré-preenchido (os mesmos campos do incluir, com
     `Fornecedor`/`Cliente` via datalist `?contatos=` e o id atual guardado). Botões `Salvar`
     (POST `editar` só com o que MUDOU — diff contra os valores iniciais, como
     `salvarEdicaoPedido` faz; nada mudou → aviso e não envia), `Salvar e dar baixa` (envia o
     `editar` e, com 200, abre o sub-formulário de baixa), `Cancelar` (volta à ficha). Erros por
     campo (`campo` da resposta) em `<span id="erro-<campo>">` como hoje.
   - **Dar baixa**: sub-formulário `data` (default hoje), `Conta financeira`, `Categoria`,
     `Histórico`, `Juros`, `Desconto`, `Acréscimo` (R$), botão `Confirmar baixa` desabilitado
     sem portador+categoria. Sucesso → ficha atualizada com a `linha` devolvida.
   - **Incluir**: `abrirIncluir(tipo)` — o formulário atual, com título por tipo, categorias
     filtradas por tipo (1 pagar / 2 receber / sem tipo), `chave` UUID como hoje, POST `incluir`
     com `tipo`.
   - Depois de qualquer 200: `aoSalvar(linha)` → `app-financeiro.js` substitui/insere em
     `FIN.rows` e redesenha tabela + KPIs (`atualizarTela()`), sem refazer o GET.
5. **`app-financeiro.js`**: `.fin-row` ganha chevron (`chevron-right`, sem rotação — abre drawer)
   e `cursor-pointer hover:bg-ink-700/30`; o clique chama `FinanceiroFicha.abrir(row, FIN.tipo)`;
   apague `detalheHtml`, `FIN.expandido`, a linha extra do colspan e `FIN.detalhes`; `+ Incluir
   conta` aparece nos dois tipos e chama `FinanceiroFicha.abrirIncluir(FIN.tipo)`; `drawerHtml/
   ligarDrawer/fecharDrawer/salvar/buscarContatos` migram para o arquivo novo. `render()` deixa um
   `<div id="fin-ficha-host"></div>` onde o drawer é montado.
6. **Testes**
   - `test-financeiro-espelho.sh`: o Bling falso ganha `PUT /contas/{tipo}/{id}` (grava o corpo em
     `$W/put-<tipo>-<id>.json`, responde 200 `{data:{id}}`), `POST /contas/receber` (200
     `{data:{id:777}}`), `POST /contas/{tipo}/{id}/baixar` (grava corpo; 200). Checks novos (≥ 14):
     `editar` pagar com `valor` e `historico` → 200, `linha.valor` novo, espelho atualizado
     (`sqlite3`), o corpo gravado NÃO tem `id`/`saldo`/`borderos` e TEM `contato.id` da conta
     original e `vencimentoOriginal`; `editar` sem nenhum campo → 400; `editar` com `forma_id`
     inexistente → 400 `campo=forma_id`; `editar` como vendedor → 403; sem csrf → 403; `baixar`
     sem categoria → 400; `baixar` completo → 200 e corpo tem `usarDataVencimento:false`,
     `portador.id`, `categoria.id`; espelho `situacao=2` depois da baixa (o detalhe falso devolve
     2 após a baixa — faça o router lembrar num arquivo); `incluir` receber → 200 e o POST bateu em
     `/contas/receber`; `incluir` receber com categoria de despesa (tipo 1) → 400 `campo=categoria_id`;
     GET `?detalhe=` devolve `vencimento_original`.
   - `deploy/test-financeiro-ficha-dom.mjs` (node:vm, stubs como o do pedido): ficha de conta a
     receber com taxa mostra `Líquido`; ficha de pagar não mostra `Taxa`; campo vazio some (sem
     "—"); `Dar baixa` some com `situacao 2`; formulário de editar nasce com os valores da linha;
     `Confirmar baixa` nasce `disabled`; `<script>` no histórico sai escapado.
   - Regressão: `bash deploy/test-financeiro-espelho.sh`, `bash deploy/test-financeiro-acesso.sh`,
     `bash deploy/test-financeiro-cutucada.sh`, `php deploy/test-financeiro.php`, `node --check`
     nos dois JS, `php -l` nos PHPs.

## Mutações (faça, cole a falha no relato, desfaça)

- M1: em `bling_conta_atualizar()`, deixe de remover `id` do corpo → o check "corpo sem `id`" cai.
- M2: em `api/financeiro.php`, tire o `csrf_check` do caminho de `editar` → o check "sem csrf → 403" cai.

## O que o executor deve relatar

1. `wc -l` dos arquivos tocados/criados; 2. saída de TODOS os testes; 3. as duas mutações;
4. divergências entre plano e código e como adaptou; 5. a lista exata de chaves que
`bling_conta_atualizar()` manda no PUT (eu vou provar o PUT real no Bling com uma conta de R$ 0,01).
