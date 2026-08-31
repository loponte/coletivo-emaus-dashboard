# 250 — Página "Cadastro": cliente + venda da loja física, espelho do Bling sem campos obrigatórios

## Pedido do operador (28/08/2026)

> Uma nova página **"Cadastro"**, acima de todas as outras no menu, para o vendedor cadastrar
> cliente na loja física com facilidade. Espelho do Bling (tela de Cliente + tela de Pedido de
> venda), **mas sem as coisas obrigatórias do Bling**: só **nome + WhatsApp** obrigatórios (é o
> que precisa para o remarketing depois). Cadastro **simples** logo de cara com o botão Salvar,
> e uma página de cadastro **completo**. Nos dois: escolher o **vendedor**, os **itens do pedido**,
> modificar, **já calcular tudo** — a parte de venda inteira.

Substitui o plano **241** (25/08, nunca executado), que gravava 3 campos só no painel porque
naquela época o app do Bling só tinha escopo de leitura. Isso caducou em 25/08 (app novo,
"tudo liberado") e o pedido de hoje é maior: a venda **vai pro Bling**.

## Fatos medidos (28/08/2026) — não presumir de novo

Da spec OpenAPI oficial (`developer.bling.com.br/build/assets/openapi-*.json`) e de um smoke
test **só leitura** com o token de produção (7+5 chamadas, todas HTTP 200):

| Fato | Valor |
|---|---|
| `POST /contatos` exige | **só `nome`, `tipo` (`F`/`J`), `situacao` (`A`)**. CPF, endereço, e-mail são opcionais na API — a obrigatoriedade que o operador reclama é da TELA do Bling. |
| `POST /pedidos/vendas` exige | `contato.id`, `itens[]{descricao, quantidade, valor}` (`codigo`, `produto.id`, `desconto` % opcionais), `parcelas[]{dataVencimento, valor, formaPagamento.id}`. `data`, `vendedor{id}`, `situacao{id}`, `loja{id}`, `desconto{valor,unidade}`, `outrasDespesas`, `observacoes` opcionais. |
| Dedupe de contato | `GET /contatos?telefone=<dígitos>` casa pelo **celular**, mesmo mandando formatado. `GET /contatos?numeroDocumento=<dígitos>` casa por CPF. |
| Vendedores (`GET /vendedores`) | Alan 15596367496 · Milena 15596367497 · Larissa 15596476923 · Rafael 15596932612 · Cibele 15596933831 (todos `A`). |
| Situações de Vendas (`GET /situacoes/modulos` → "Vendas" = 98310; `GET /situacoes/modulos/98310`) | 6 Em aberto · 9 Atendido · 12 Cancelado · **779387 Pago** (custom da Emaús, herda 6) · 778862 Troca. |
| Formas de pagamento (`GET /formas-pagamentos?situacao=1`) | 45 ativas; entre elas "Dinheiro Loja Física" 1568021, "PIX" 4094303, "C6 PIX" 8751385, "Cartão de Credito" 9128001. |
| Produto por código (`GET /produtos?codigos[]=F8NR86J5P-gg`) | devolve `{id, codigo, nome, preco, idProdutoPai, estoque{saldoVirtualTotal}}` — a **variação** tem id próprio. |
| **SKU da LI == código do Bling** | Medido no `clientes.sqlite`: dos 1.388 SKUs distintos em itens de pedido do Bling, 1.078 batem EXATAMENTE com SKUs de pedidos da Loja Integrada e 1.308 batem pelo código-base (`F8NR86J5P-m` na LI, `F8NR86J5P-gg` no Bling). O espelho `produtos` da LI serve de catálogo para o autocomplete. |
| Venda física no painel | `_bling_pedido_e_da_loja()` (`inc/clientes_db.php`) decide SÓ por `numeroLoja`: **não mandar `numeroLoja`** e o pedido cai em Vendas OFF com o vendedor. `loja.id` pode ir (o Bling põe 203136992 até em venda de balcão). |
| Pedido real (detalhe) | `itens[]{codigo, produto{id}, quantidade, valor, desconto, descricao, unidade:'UN'}`, `parcelas[]{dataVencimento, valor, formaPagamento{id}}`, `vendedor{id}`, `desconto{valor, unidade:'REAL'}`, `outrasDespesas`. |
| Escrita no repo hoje | **Nenhum POST ao Bling existe** (`inc/bling_client.php` é 100% GET + refresh OAuth). Escopo de escrita nunca foi exercitado: o 1º `POST` real é a prova; o código trata 401/403 como erro legível ("o app do Bling não tem permissão de escrita"). |

## Decisões

1. **Fluxo é sempre contato → pedido.** O painel não guarda `contato.id` do Bling para quem
   veio da LI, e o pedido exige esse id. Por telefone (ou CPF, se informado) o servidor
   **procura** o contato no Bling antes de criar — nunca duplica pessoa.
2. **Fonte da venda é o Bling.** O painel não escreve pedido à mão no `clientes.sqlite`: depois
   do `POST /pedidos/vendas` o servidor busca o detalhe (`bling_pedido_detalhe`) e passa pelo
   **mesmo** `clientes_db_upsert_bling_lote()` do webhook — a tela mostra a venda na hora, e o
   webhook que chegar depois é idempotente. Nada de segunda regra de gravação.
3. **Cadastro sem compra vira Lead sozinho.** O servidor cria a linha do cliente no
   `clientes.sqlite` (id = `BLING_ID_CLIENTE_OFFSET + contato.id`, `origem='bling'`, **com
   `telefone`**) — Leads é "cadastro sem pedido válido" (`api/clientes.php`), então a pessoa
   aparece lá com WhatsApp funcionando na ficha, sem nenhuma lista paralela. Quando comprar, o
   webhook pendura o pedido no mesmo id. Isso também conserta um furo antigo: cliente criado pelo
   webhook do Bling ficava **sem telefone** (o upsert só grava nome/e-mail/CPF).
4. **Registro local no `app.sqlite`** (tabela `cadastros`) é para idempotência, auditoria e a
   lista "Últimos cadastros" da própria página — não é fonte de cliente nem de venda.
5. **Idempotência é obrigatória** (caminho de dinheiro): cada carregamento do formulário gera
   uma `chave` (UUID); a mesma chave repetida devolve o resultado gravado e **não** cria segundo
   pedido no Bling. Botão Salvar trava durante a requisição.
6. **Falha parcial** (contato criado, pedido falhou): responde 502 com `contato_id`; o front
   guarda e reenvia com `cliente.bling_contato_id` — o servidor pula a etapa de contato.
7. **Dinheiro em centavos inteiros** no JS e no PHP. Total do item = `round(qtd × valor ×
   (1 − desc%/100))`; total da venda = Σ itens − desconto (R$) + outras despesas. Parcelas: divisão
   inteira, a **última** absorve o resto. O servidor recalcula e recusa (400) se a soma das
   parcelas não bater com o total.
8. **Uma página, dois modos**: `cadastro.php` (simples: Nome, WhatsApp) e `cadastro.php?modo=completo`
   (+ CPF, e-mail, nascimento, tipo, endereço). O bloco **Venda (opcional)** é idêntico nos dois.
   Sem itens → só o contato é criado. Um arquivo PHP e um par de JS, sem duplicar formulário.
9. **Menu**: `['page','cadastro']` é o **primeiro** item de `NAV_TREE`. Em `PAGE_META` entra
   **depois de `anuncios`** (não antes): `default_page_for()` pega a primeira permitida — assim
   `vendedor` (sem Orgânico) passa a cair no Cadastro ao logar, e admin continua caindo no Orgânico.
10. **Papéis**: `ACCESS['cadastro'] = ['admin', 'loja', 'vendedor']`. API checa `role_can($u['role'],'cadastro')`.
11. **Catálogo do autocomplete** = espelho `produtos` da LI (`?produtos=<q>`, LIKE em nome/sku,
    30 resultados, só ativo e não removido, variações ou produto sem variação). Na hora de salvar o
    servidor resolve `produto.id` no Bling em **uma** chamada (`GET /produtos?codigos[]=…`) e manda
    `codigo` + `produto{id}`; código que o Bling não conhece vai só com `codigo`+`descricao`.
12. **Referências (vendedores, formas, situações)** vêm do Bling por `?ref=1`, com cache de 6 h
    na tabela `bling_cache` do `app.sqlite`. Nada de lista fixa no JS: as três listas hard-coded que já
    existem (`VENDEDORES_OFF`, `VENDEDOR_CURTO`, `BLING_VENDEDORES`) não são tocadas.
13. Defaults do formulário: situação = "Pago" se existir, senão "Atendido"; forma de pagamento =
    última usada (`localStorage`), senão a que contém "Dinheiro", senão a primeira; vendedor =
    o do Bling cujo primeiro nome bate com o do usuário logado (`window.__USER.name`), senão o
    último usado, senão vazio; data = hoje; 1 parcela vencendo hoje.
14. **Não é deste plano**: NF-e/NFC-e, estoque manual, edição de pedido já criado, "já chamado"
    dentro da página (Leads já faz), busca de cliente existente do painel para preencher o form.

## Layout (regras da skill ui-ux-pro-max sobre o design do painel — não inventar paleta)

Tokens e classes existentes: `lg-strong`/`glass` + `rounded-2xl` para cards, `.inp` para campos,
`bg-brand-blue` para o botão primário, `text-slate-400` para rótulos, `font-display` para títulos,
ícones **lucide** (nunca emoji). Tema claro único (`tailwind-config.js`). Regras que valem aqui:
alvo de toque ≥ 44 px (`min-h-11` em inputs e botões), `inputmode`/`type` certos (`tel`,
`decimal`, `date`), erro **junto do campo** com `role="alert"`, botão desabilitado enquanto salva,
sem scroll horizontal em 375 px, `label for` em todo campo, foco visível.

```
┌ Cadastro ─────────────────────────────────── [chip usuário] [Sair] ┐
│ Cliente e venda da loja física · vai direto pro Bling               │
├─ Cliente ────────────────────────────────────────────────────────── ┤
│ Nome *                          │ WhatsApp *  (tel, inputmode=tel)  │
│ (modo completo: CPF | E-mail | Nascimento | Tipo F/J                │
│   Endereço: CEP | UF | Cidade | Bairro | Logradouro | Nº | Compl.)  │
│ → "Cadastro completo"  /  "← Cadastro simples"   (link, troca ?modo)│
├─ Venda (opcional) ───────────────────────────────────────────────── ┤
│ Vendedor [select]   Data [date]   Situação [select]                 │
│ Itens                                                               │
│  Produto (autocomplete <datalist>) │ Código │ Qtd │ Preço un │ Desc % │ Total │ 🗑 │
│  + Adicionar item                                                   │
│ Totais: Nº itens · Soma qtd · Desc. itens · Total itens ·           │
│         Desconto da venda [R$] · Outras despesas [R$] · TOTAL (bold)│
│ Pagamento: Forma [select] · Parcelas [1..12] · [Gerar parcelas]     │
│   → lista editável: vencimento [date] · valor [R$]   (soma ≙ total) │
│ Observações [textarea]                                              │
├─ barra fixa no rodapé ─────────────────────────────────────────────┤
│ [Limpar]                            [erro role=alert]   [Salvar] ✓  │
└─────────────────────────────────────────────────────────────────────┘
Depois de salvar, o formulário dá lugar ao painel de resultado:
  ✓ Cliente no Bling (#id · "já existia" quando reutilizado)
  ✓ Pedido B64890 · R$ 190,15 · Larissa            (só quando houve venda)
  [Abrir WhatsApp]  [Novo cadastro]
Card "Últimos cadastros" (30 mais recentes: hora, nome, WhatsApp (wa.me), pedido, total, quem cadastrou)
```

Em < 640 px cada linha de item vira um card empilhado (grid `sm:grid-cols-…`), a tabela de
totais vira 2 colunas e a barra do rodapé continua fixa (`sticky bottom-0`).

## Recon (ler antes de mexer — caminhos reais)

- `web/inc/roles.php` — `ACCESS` (~l.18), `PAGE_META` (~l.102), `NAV_TREE` (~l.126), `role_can()`,
  `pode_recurso()`, `default_page_for()`.
- `web/inc/guard.php` — `require_role()`, `nav_script()` (injeta `window.__NAV/__USER/__CSRF`).
- `web/gestao.php` (113 linhas) — shell de página a copiar. `web/app-shared.js` — `buildTopNav()`,
  `bindShellControls()`, `applyTheme()`, `$()`, `el()`, `esc()`.
- `web/app-admin.js` (101 linhas) — molde de POST: JSON com `csrf: window.__CSRF` no corpo,
  cookie same-origin, 401 → `login.php`. `web/admin.php` l.25-27 — a classe `.inp`.
- `web/api/contatos.php` — molde de endpoint com sessão/CSRF/papel; vendedor da SESSÃO, nunca do body.
- `web/inc/bling_client.php` (168 linhas) — `bling_api_base()`, `_bling_access_token()`,
  `bling_get()` (com `BLING_GET_STUB` para testes), `bling_pedido_detalhe()`, `bling_resolver_vendedor()`.
- `web/inc/clientes_db.php` — `BLING_ID_CLIENTE_OFFSET` (l.774), `_achar_cliente_bling()` (l.821),
  `clientes_db_upsert_bling_lote()` (l.860), `_migrar_banco()`, tabela `produtos` (l.507).
- `web/inc/db.php` — `db_migrate()`: blocos `contatos_whatsapp` (l.187) e `bling_contatos` (l.203) como modelo.
- `web/api/produtos.php` — `$VIVO`/`$ATIVO`, modo `?indice=1` (l.101) e a regra "cada modo devolve só o que usa".
- `web/api/webhook_bling.php` — como o detalhe do pedido vira gravação (Plano 244).
- `deploy/test-financeiro-acesso.sh` (71 linhas) — molde de teste HTTP: config sintético, `php -S`,
  sessão FORJADA (`sess_<nome>` no SESSION_PATH + cookie `PAINELSID=<nome>`).
- `deploy/test-webhook-bling.php` l.170-205 — molde do **Bling FALSO** (`router.php` num segundo
  `php -S`, `BLING_API_BASE` apontando nele, `bling_token.json` com `access_token: tok`).
- `.github/workflows/testes.yml` l.100-150 — a lista shell é MANUAL: teste novo entra no mesmo commit.
- `web/config.sample.php` l.27-37 — bloco do Bling.

## Escopo de arquivos

### `web/inc/roles.php`
- `ACCESS['cadastro'] = ['admin', 'loja', 'vendedor'];` com comentário citando este plano.
- `PAGE_META['cadastro'] = ['cadastro.php', 'Cadastro', 'user-plus'];` inserido **logo após `'anuncios'`**
  (decisão 9 — comentar o porquê da posição).
- `NAV_TREE`: `['page', 'cadastro'],` como **primeiro** item.

### `web/cadastro.php` (novo, cópia do shell de `gestao.php`)
- `$me = require_role("cadastro");`, título "Emaús · Cadastro", `<h1>Cadastro</h1>`, subtítulo
  "Cliente e venda da loja física · vai direto pro Bling", rodapé análogo.
- `<div id="content">` vazio; no fim: `nav_script($me)`, `app-shared.js`, `cadastro-venda.js`, `app-cadastro.js`.
- Sem Chart.js (não usa).

### `web/theme.css`
- Acrescentar `.inp` (cópia exata das 3 regras de `admin.php` l.25-27) para a página nova; **não**
  remover a cópia inline do `admin.php`.

### `web/cadastro-venda.js` (novo, ≤ 200 linhas, **sem DOM**)
Funções puras, expostas em `window.CadVenda` e, quando `typeof module !== 'undefined'`, em `module.exports`:
- `centavos(v)` — string/number "1.234,56" | "1234.56" | 178 → inteiro em centavos (NaN → 0).
- `fmtBRL(c)` — centavos → "R$ 1.234,56".
- `totalItem(it)` — `Math.round(qtd × valorC × (100 − desc) / 100)`, com `qtd` até 3 casas.
- `calcTotais(itens, descontoC, outrasC)` → `{nItens, somaQtd, descItensC, totalItensC, totalC}`
  (`descItensC` = Σ(qtd×valor) − Σ totalItem; `totalC = max(0, totalItensC − descontoC + outrasC)`).
- `gerarParcelas(totalC, n, dataISO)` → `[{vencimento, valorC}]`: `n` entre 1 e 12, base
  `Math.floor(total/n)`, **última** recebe o resto; vencimentos mensais a partir de `dataISO`
  (mês +k, dia preservado; se o mês não tem o dia, cai no último dia — usar `Date` UTC).
- `montarBody(form)` — recebe o estado do formulário (objeto plano) e devolve o JSON do POST
  (contrato abaixo), já com `valor`/`desconto`/`parcelas[].valor` em **reais com 2 casas** (o
  contrato da API é em reais, como o Bling).

### `web/app-cadastro.js` (novo, ≤ 500 linhas — se estourar, mover o painel de resultado + "Últimos
cadastros" para `cadastro-lista.js` e carregar antes)
- Boot: `buildTopNav('cadastro')`, `bindShellControls()`, `applyTheme(currentTheme(), false)`,
  lê `MODO = new URLSearchParams(location.search).get('modo') === 'completo'`, gera `CHAVE = crypto.randomUUID()`.
- `fetch('api/cadastro.php?ref=1')` → preenche selects; `?lista=1` → card "Últimos cadastros".
- Renderiza o formulário (template literal, `lucide.createIcons()` depois), estado em um objeto
  `F` (cliente, venda.itens[], desconto, outras, forma, parcelas[]); toda mudança chama
  `recalcular()` que usa `CadVenda.calcTotais` e repinta os totais.
- Autocomplete: `<input list="dl-produtos">` + `<datalist>`; `input` com debounce de 250 ms chama
  `?produtos=<q>` (mín. 2 caracteres) e preenche `<option value="NOME — SKU">` com
  `label` "R$ preço · est. N"; ao escolher, preenche código e preço (editáveis). Guarda o último
  resultado em `PROD_CACHE[sku]`.
- "Gerar parcelas" usa `CadVenda.gerarParcelas`; parcelas editáveis; aviso inline quando a soma ≠ total.
- Validação no front (só UX; o servidor é o gate): nome ≥ 2, WhatsApp com 10-13 dígitos, item sem
  código/descrição ou qtd ≤ 0 marca erro no campo.
- Salvar: `button.disabled = true`, POST `api/cadastro.php` com `csrf` no corpo; 200 → painel de
  resultado; 400 → mensagem no `role="alert"` e foco no campo (`campo` da resposta); 502 com
  `contato_id` → guarda em `F.cliente.bling_contato_id`, mostra "Cliente salvo; a venda falhou:
  <motivo>. Corrija e tente de novo." e **mantém a mesma `CHAVE`**; 401 → `login.php`.
- "Novo cadastro" recarrega a página (nova `CHAVE`). `localStorage`: `cad.forma`, `cad.vendedor`.

### `web/inc/db.php` — em `db_migrate()`, depois de `bling_contatos`
```sql
CREATE TABLE IF NOT EXISTS cadastros (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  chave              TEXT NOT NULL UNIQUE,     -- idempotência (UUID do front)
  criado_em          TEXT NOT NULL,            -- ISO-8601 UTC
  criado_por_uid     TEXT NOT NULL,            -- da SESSÃO, nunca do body
  criado_por_nome    TEXT NOT NULL,
  modo               TEXT NOT NULL,            -- 'simples' | 'completo'
  nome               TEXT NOT NULL,
  telefone           TEXT NOT NULL,            -- só dígitos
  bling_contato_id   INTEGER,
  contato_reutilizado INTEGER NOT NULL DEFAULT 0,
  bling_pedido_id    INTEGER,
  bling_numero       INTEGER,
  total              REAL,
  vendedor_id        INTEGER,
  status             TEXT NOT NULL,            -- iniciado | contato_ok | pedido_ok | contato_erro | pedido_erro
  erro               TEXT,
  resultado          TEXT                      -- JSON da resposta devolvida (para repetir na mesma chave)
);
CREATE INDEX IF NOT EXISTS idx_cadastros_criado ON cadastros(criado_em);
CREATE TABLE IF NOT EXISTS bling_cache (
  chave         TEXT PRIMARY KEY,              -- 'vendedores' | 'formas' | 'situacoes'
  json          TEXT NOT NULL,
  atualizado_em INTEGER NOT NULL               -- epoch
);
```

### `web/inc/bling_client.php` — acrescentar (mesmo idioma de `bling_get`)
```php
/* Plano 250 — primeira ESCRITA no Bling. Devolve sempre array: ['status'=>int, 'data'=>?array,
   'erro'=>?string]. Nunca lança. 401/403 → erro legível de permissão do app; 4xx com
   error.description/fields → junta as mensagens; rede → status 0. $GLOBALS['BLING_POST_STUB']
   troca a rede nos testes, como o GET_STUB. */
function bling_post(string $path, array $body, int $timeout = 10): array
```
- JSON no corpo, `Content-Type: application/json`, Bearer, `CONNECTTIMEOUT 3`.
- Sucesso = 200/201 com `data` array. `audit('bling_post_falhou', null, "$path HTTP $st …")` em falha.
- `bling_produtos_por_codigos(array $codigos): array` → mapa `strtoupper(codigo) => ['id','preco']`
  via `bling_get('/produtos', ['codigos' => $codigos])` (o `http_build_query` já gera `codigos[0]=`;
  se o Bling recusar essa forma, montar `codigos[]=` à mão — testar contra o Bling falso com o formato
  que o `router.php` espera e deixar comentário do formato aceito).

### `web/inc/clientes_db.php` — acrescentar (arquivo já tem 1.063 linhas; +~30, anotar no relato)
```php
/* Plano 250 — cliente cadastrado na loja entra no espelho JÁ COM TELEFONE (o upsert do webhook
   não grava telefone). Casa por CPF/e-mail primeiro (_achar_cliente_bling) para não duplicar quem
   veio da LI; só preenche telefone vazio — nunca sobrescreve o da LI. Sem pedido, a linha aparece
   em Leads (cadastro sem pedido válido), que é onde o vendedor faz o remarketing. */
function clientes_db_registrar_contato_bling(PDO $pdo, array $contato, ?string $telefone): int
```
- `$contato` = `{id, nome, numeroDocumento?, email?}`; chama `_migrar_banco($pdo)` antes;
  `INSERT … ON CONFLICT(id) DO UPDATE SET nome=COALESCE(excluded.nome,nome), telefone=COALESCE(telefone, excluded.telefone), updated_at=datetime('now')`.

### `web/inc/cadastro.php` (novo, ≤ 400 linhas) — regra de negócio, sem HTTP
- `cadastro_normalizar_tel($v): ?string` (10-13 dígitos; 10/11 dígitos → prefixa `55`? **NÃO**: guarda
  como digitado, só dígitos; o link `wa.me` no front prefixa 55 quando tiver 10-11 dígitos).
- `cadastro_validar(array $b): array|string` → body normalizado (centavos) ou mensagem de erro
  `['campo' => 'cliente.nome', 'message' => '…']`. Limites: nome 2-120; whatsapp 10-13 dígitos; cpf
  vazio ou 11 dígitos; e-mail `FILTER_VALIDATE_EMAIL` ou vazio; nascimento `Y-m-d` ou vazio; tipo `F`|`J`;
  itens 1-50 quando `venda` presente; `codigo` ≤ 60, `descricao` 1-120, `quantidade` > 0 e ≤ 999 (3 casas),
  `valor` 0-99.999,99, `desconto_pct` 0-100; `desconto`/`outras_despesas` 0-99.999,99; `vendedor_id`,
  `forma_id`, `situacao_id` inteiros > 0 e **presentes nas listas de `cadastro_ref()`**; `data` `Y-m-d`;
  parcelas 1-12, cada uma com `vencimento` `Y-m-d` e `valor` > 0; **Σ parcelas == total** (centavos).
- `cadastro_totais(array $venda): array` — o MESMO cálculo de `CadVenda.calcTotais` (centavos, round).
- `cadastro_ref(bool $forcar = false): array` — `{vendedores:[{id,nome}], formas:[{id,descricao}],
  situacoes:[{id,nome}], loja_id}`; cache 6 h em `bling_cache`; módulo de vendas descoberto por
  `GET /situacoes/modulos` (nome `Vendas`), nunca fixo.
- `cadastro_buscar_produtos(string $q): array` — LIKE em `nome`/`sku` no `clientes_db()`, `ativo=1 AND removido=0`,
  `(pai_id IS NOT NULL OR NOT EXISTS(filho))`, `LIMIT 30` → `[{sku, nome, preco, estoque}]`
  (`preco = COALESCE(preco_promocional, preco_venda, preco_cheio)`).
- `cadastro_salvar(array $u, array $b): array` — devolve `[$httpStatus, $json]`:
  1. `SELECT resultado FROM cadastros WHERE chave=?` → se existe e `status IN ('contato_ok','pedido_ok')`
     (ou `contato_erro`… não: só os dois de sucesso), responde `[200, resultado + repetido:true]`.
     Chave existente com `pedido_erro` → segue para a etapa do pedido (retry), reaproveitando `bling_contato_id`.
  2. `INSERT` (ou reaproveita) a linha com `status='iniciado'`.
  3. Contato: `bling_contato_id` do body (retry) **ou** busca (`numeroDocumento` se CPF, senão `telefone`)
     **ou** `bling_post('/contatos', {nome, tipo, situacao:'A', celular, numeroDocumento?, email?,
     endereco:{geral:{…}}?, dadosAdicionais:{dataNascimento}?, vendedor:{id}? })`. Falha → `status='contato_erro'`,
     `[502, {ok:false, etapa:'contato', message}]`.
  4. `clientes_db_registrar_contato_bling(clientes_db(), …)` em try/catch (falha → `audit`, não aborta).
  5. Sem venda → `status='contato_ok'`, grava `resultado`, `[200, {ok, cadastro_id, contato:{id, reutilizado}, pedido:null}]`.
  6. Com venda: `bling_produtos_por_codigos()` (1 chamada) → body do pedido:
     `{contato:{id}, data, dataSaida:data, vendedor:{id}, situacao:{id}, loja:{id}?(só se BLING_LOJA_ID),
       itens:[{codigo, descricao, unidade:'UN', quantidade, valor, desconto, produto:{id}?}],
       desconto:{valor, unidade:'REAL'}, outrasDespesas, parcelas:[{dataVencimento, valor, formaPagamento:{id}}],
       observacoes}` — **sem `numeroLoja`, sem `total`/`totalProdutos`** (o Bling calcula).
     `bling_post('/pedidos/vendas', …)`. Falha → `status='pedido_erro'`, `erro`, `[502, {ok:false, etapa:'pedido',
     message, contato_id}]`.
  7. Sucesso: `status='pedido_ok'`, `bling_pedido_id`, `bling_numero`, `total`; best-effort em try/catch:
     `$det = bling_pedido_detalhe($id)` → `bling_resolver_vendedor($det)` → `clientes_db_upsert_bling_lote(clientes_db(), [$det])`.
     Grava `resultado`; `[200, {ok, cadastro_id, contato:{…}, pedido:{id, numero, total}}]`.
  - `audit('cadastro_salvo', $u['email'], "contato=$id pedido=$numero total=…")`.

### `web/api/cadastro.php` (novo, ≤ 120 linhas) — só HTTP
- `require_once bootstrap.php, clientes_db.php, bling_client.php, inc/cadastro.php`.
- `current_user()` → 401; `role_can($u['role'], 'cadastro')` → 403.
- `GET ?ref=1` → `cadastro_ref()` + `sugestao_vendedor_id` (primeiro nome do `$u['name']` igual ao
  primeiro nome de um vendedor, case-insensitive) — chamar `session_write_close()` antes de ir ao Bling.
- `GET ?produtos=<q>` → `{ok, produtos}` (q < 2 caracteres → lista vazia). `session_write_close()` antes.
- `GET ?lista=1` → 30 mais recentes de `cadastros` (`id, criado_em, nome, telefone, bling_numero, total, status, criado_por_nome`).
- `POST` → `body_json()`, `csrf_check` → 403, `cadastro_validar` → 400 `{ok:false, message, campo}`,
  `cadastro_salvar` → status/json. `criado_por_*` SEMPRE da sessão.

### `web/config.sample.php`
- `'BLING_LOJA_ID' => '',` no bloco do Bling, comentado: "id da loja/unidade que o Bling põe nos
  pedidos de balcão (203136992 na conta Emaús); vazio = não manda `loja`".

### Testes (os dois entram em `.github/workflows/testes.yml` **no mesmo commit**)

**`deploy/test-cadastro-totais.mjs`** — `node deploy/test-cadastro-totais.mjs`. Carrega
`web/cadastro-venda.js` por `new Function(src + ';return CadVenda;')()` e afirma:
- `centavos('1.234,56') === 123456`, `centavos('178') === 17800`, `centavos('x') === 0`.
- `calcTotais([{qtd:3, valorC:4990, desc:10}], 473, 0)` → `totalItensC 13473`, `descItensC 1497`, `totalC 13000`.
- `gerarParcelas(13000, 3, '2026-08-28')` → valores `[4333, 4333, 4334]`, vencimentos
  `2026-08-28, 2026-09-28, 2026-10-28`; `gerarParcelas(10000, 1, '2026-01-31')[0].vencimento === '2026-01-31'`;
  `gerarParcelas(10000, 2, '2026-01-31')[1].vencimento === '2026-02-28'`.
- `calcTotais([{qtd:1, valorC:1001, desc:50}], 0, 0).totalItensC === 501` (500,5 arredonda para cima).
- **Mutação obrigatória no relato**: trocar `Math.round` por `Math.floor` em `totalItem` e o teste
  tem de FALHAR — é o caso `1001 × 50%` acima (501 vira 500). Desfazer depois.

**`deploy/test-cadastro.sh`** — molde `test-financeiro-acesso.sh` + Bling falso de `test-webhook-bling.php`:
- Config sintético com `BLING_API_BASE=http://127.0.0.1:<portaBling>`, `BLING_TOKEN_PATH`, `BLING_CLIENT_ID/SECRET`,
  `BLING_LOJA_ID=203136992`, `CLIENTES_DB_PATH`; `clientes.sqlite` criado por `_migrar_banco` (chamar via
  `php -r` como o financeiro faz com `db()`), semeado com 3 linhas em `produtos` (2 variações ativas
  `ABC-m`/`ABC-g` com preço 49.90/59.90 e estoque, 1 removida).
- `router.php` do Bling falso exige `Bearer tok` e responde: `GET /vendedores` (2), `GET /formas-pagamentos` (2),
  `GET /situacoes/modulos` (`[{id:98310,nome:'Vendas'}]`), `GET /situacoes/modulos/98310` (6 Em aberto, 779387 Pago),
  `GET /contatos?telefone=11999990000` → `[]`, `?telefone=11988887777` → `[{id:501,nome:'Já Existe'}]`,
  `POST /contatos` → grava o corpo em `$W/bling/post-contatos-<n>.json`, responde `{data:{id:777}}`,
  `GET /produtos?codigos…` → `[{id:9001,codigo:'ABC-m',preco:49.9}]`, `POST /pedidos/vendas` → grava em
  `post-pedidos-<n>.json`; se algum item tiver `codigo == 'FALHA'` responde 400 `{error:{description:'item inválido'}}`,
  senão `{data:{id:8001,numero:64999}}`; `GET /pedidos/vendas/8001` → detalhe com `numero 64999, contato{id:777,nome},
  itens[…], situacao{id:779387}, vendedor{id:15596476923}, total`; resto 404.
- Sessões forjadas: admin, vendedor, membro. Checks (`check nome got esperado`):
  1. `GET ?ref=1` sem sessão → 401; papel membro → 403; vendedor → 200 e `len(vendedores)==2`, `situacoes` contém 779387.
  2. `GET ?produtos=ab` → 2 produtos (a removida não vem), `produtos[0].preco == 49.9`.
  3. `POST` sem csrf → 403; sem nome → 400 com `campo=='cliente.nome'`; WhatsApp `123` → 400.
  4. `POST` simples `{nome:'Maria Teste', whatsapp:'(11) 99999-0000'}` → 200, `contato.id==777`,
     `contato.reutilizado==false`, `pedido==null`; `post-contatos-1.json` tem `nome`, `celular=='11999990000'`,
     `tipo=='F'`, `situacao=='A'`; `cadastros` tem 1 linha `status='contato_ok'`;
     `clientes.sqlite`: `SELECT telefone FROM clientes WHERE id=900000777` == `11999990000`.
  5. Mesmo POST, mesma `chave` → 200 `repetido==true` e **não existe** `post-contatos-2.json`.
  6. `POST` com WhatsApp `11988887777` (chave nova) → `contato.id==501`, `reutilizado==true`, sem POST de contato novo.
  7. `POST` com venda: itens `[{codigo:'ABC-m', descricao:'Camiseta M', quantidade:2, valor:49.90, desconto_pct:10},
     {codigo:'XYZ', descricao:'Avulso', quantidade:1, valor:10, desconto_pct:0}]`, `desconto:5`, `outras_despesas:0`,
     `forma_id`, `vendedor_id:15596476923`, `situacao_id:779387`, `parcelas` 2 (soma = 94,82 → `[47.41, 47.41]`).
     Esperado: 200, `pedido.numero==64999`; `post-pedidos-1.json`: `contato.id==777`, `vendedor.id==15596476923`,
     `loja.id==203136992`, sem chave `numeroLoja`, `itens[0].produto.id==9001`, `itens[1]` **sem** `produto`,
     `itens[0].desconto==10`, `desconto.valor==5`, `parcelas[1].formaPagamento.id` == forma enviada,
     Σ `parcelas[].valor == 94.82`; `clientes.sqlite`: `pedidos` tem `B64999` com `origem='bling'` e
     `vendedor='Larissa Cardozo'` (via `BLING_VENDEDORES` do config sintético); `cadastros.status=='pedido_ok'`.
  8. `POST` com parcelas somando 90.00 para total 94.82 → 400, mensagem cita "parcelas".
  9. `POST` com item `codigo:'FALHA'` → 502, `etapa=='pedido'`, `contato_id==777`, `cadastros.status=='pedido_erro'`;
     reenvio com a MESMA chave e `cliente.bling_contato_id: 777`, itens corrigidos → 200 e **sem** novo `post-contatos-*.json`.
  10. `GET ?lista=1` → 200, primeiro item com `bling_numero==64999`.
- Total das 94,82: `2 × 4990 × 0,9 = 8982` + `1000` = `9982` − `500` = **9482** centavos. Deixe a conta no
  teste em comentário — é o número que prova o cálculo do servidor.

### `plans/README.md` — não é tarefa do executor (o `plans/` é gitignored e não existe no worktree dele).

## Critérios de aceite

1. `php -l` limpo em todo `.php` tocado; `node --check web/cadastro-venda.js web/app-cadastro.js`.
2. `node deploy/test-cadastro-totais.mjs` e `bash deploy/test-cadastro.sh` passam; os dois estão em `testes.yml`;
   `bash deploy/test-financeiro-acesso.sh`, `php deploy/test-webhook-bling.php`, `bash deploy/test-clientes-contato.sh`
   continuam passando (regressão de `bling_client.php`, `clientes_db.php`, `db.php`).
3. Mutação do critério dos totais (Math.round → Math.floor) faz `test-cadastro-totais.mjs` falhar; desfazer.
4. Mutação de idempotência: comentar o `SELECT` da etapa 1 de `cadastro_salvar` → o check 5 falha (aparece
   `post-contatos-2.json`); desfazer.
5. Arquivos NOVOS com ≤ 500 linhas cada (`wc -l`). `bling_client.php` e `clientes_db.php` crescem só o descrito.
6. `grep -c "'cadastro'" web/inc/roles.php` ≥ 3 (ACCESS, PAGE_META, NAV_TREE) e
   `php -r 'require "web/inc/roles.php"; echo NAV_TREE[0][1];'` imprime `cadastro`.
7. No navegador (bancada: `PAINEL_CONFIG=… php -S`, sessão forjada de `vendedor`): "Cadastro" é o
   **primeiro** item do menu, a página abre sem erro no console, em 375 px não há scroll horizontal, o
   fluxo "adicionar 2 itens → gerar 2 parcelas → Salvar" contra o Bling falso mostra o painel de resultado.
   Relatar com os números vistos.
8. Nenhum `Co-Authored-By`; nada gravado em `web/data/`; nenhum segredo no diff.

## O que o executor deve relatar

- Se `http_build_query(['codigos' => [...]])` foi aceito pelo Bling falso como está ou precisou de `codigos[]=` à mão.
- Tamanho final (`wc -l`) de cada arquivo tocado e se precisou do split `cadastro-lista.js`.
- Os dois resultados de mutação (3 e 4) com o texto da falha.
- Qualquer campo do Bling que a spec marca obrigatório e este plano não manda — e como o Bling falso o cobre.
