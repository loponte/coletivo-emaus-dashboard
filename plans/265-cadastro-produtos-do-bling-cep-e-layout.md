# Plano 265 — Cadastro: produtos do Bling (espelho + lista nova), CEP automático e layout alinhado

Pedido do operador (04/09/2026, com prints): no Cadastro → Venda → Itens, ao digitar o produto
"não carrega a maioria dos produtos", "quando eu escrevo camiseta aparecem algumas nada a ver",
"tem que mostrar os produtos em todas as lojas, como o Bling mostra", a lista "quase nem cabe na
tela" e o bloco de totais/pagamento "está tudo desalinhado". No cadastro completo, o CEP deve
preencher UF/cidade/bairro/logradouro sozinho.

## Diagnóstico (medido em 04/09/2026)

1. `cadastro_buscar_produtos()` (`web/inc/cadastro.php:137`) pesquisa a tabela `produtos` do
   `clientes.sqlite` — que é o catálogo da **Loja Integrada** (seed de 28/07, congelado; ver o
   comentário em `api/produtos.php`). O Bling tem 2.119 produtos ativos (`GET /produtos?
   criterio=2&tipo=T`, 22 páginas de 100, medido com o token de produção) e é ELE quem recebe
   a venda. Produto que só existe no Bling (ex.: `7MGDDNQ2L-g` "CAMISETA OVERSIZED HOLY SPIRIT
   CUSTOM 6.0 Tamanho:G") nunca aparece.
2. O filtro `nome=` da API do Bling é só PREFIXO ("CAMISETA OVERSIZED HOLY" acha; "holy spirit
   6.0" devolve vazio) — buscar ao vivo no Bling não resolve "camiseta holy". Por isso o
   desenho é um ESPELHO local (mesmo padrão do Financeiro, plano 251/254): tabela em
   `app.sqlite`, sync paginado com orçamento + lock, busca por termos no SQLite.
3. A lista é um `<datalist>` nativo (`app-cadastro.js:75,139`): o navegador decide o visual,
   corta o nome, mostra o `label` numa fonte minúscula e não cabe na tela. Vira um dropdown
   próprio.
4. Totais (`app-cadastro.js:79-87`): células de texto (`<span>` + `<strong>`) misturadas com
   `lab()` (label + input `min-h-11`) na mesma linha → baseline desalinhada. Pagamento
   (`:88-95`): o `<h3>Pagamento</h3>` vive DENTRO da coluna esquerda, e a coluna direita
   (`#parcelas`) começa no topo → "Vencimento/Valor" fica mais alto que "Forma".
5. `end-cep` (`:45`) não tem nenhum listener.

## Recon (o executor lê antes de editar)

- `web/inc/cadastro.php` — `cadastro_buscar_produtos()` (:137-146), `cadastro_ref()` (:115).
- `web/api/cadastro.php` — `?produtos=` (:25-27), `?ref=`, POST; portão de papel `cadastro`.
- `web/app-cadastro.js` — `itemHtml()` (:18), `renderForm()` (:55-105), `itemChange()` (:125),
  `pesquisarProduto()` (:139), `completoHtml()` (:37-53), `syncBase()` (:107).
- `web/cadastro.php` — página (43 linhas; ganha um `<style>` pequeno).
- `web/inc/financeiro_sync.php` — o MOLDE do sync: lock com dono (`lock_token`), orçamento
  (`$sobra()`), `closeCursor()` em todo fetch de linha única (WAL/BUSY_SNAPSHOT — nota em :75),
  `financeiro_cutucar_sync()` (:143) e `_fin_disparar_sync()` (POST fire-and-forget a si mesmo
  com `X-Sync-Token`).
- `web/api/financeiro.php:19-30,65-93` — o caminho do CRON por `X-Sync-Token` (sem sessão).
- `web/inc/bling_client.php` — `bling_get($path, $params, $timeout)` devolve `data` ou null;
  `bling_ultimo_status()`; `_bling_throttle()` já espaça as chamadas.
- `web/inc/db.php` — `db_migrate()`: `CREATE TABLE IF NOT EXISTS` idempotente (:59+).
- `web/api/webhook_bling.php:73-125` — envelope `{event, data}`; `financeiro_cutucar_sync()`
  é chamada no shutdown (Plano 256).
- `web/config.sample.php:46-49` — `FINANCEIRO_SYNC_TOKEN` e `PAINEL_URL` (reusados aqui).
- `.github/workflows/financeiro-sync.yml:39-60` — o curl do cron a cada 15 min.
- `deploy/test-cadastro.sh` — o teste HTTP do Cadastro (bancada `php -S` + Bling FAKE em outra
  porta; ver como o fake é servido para acrescentar `/produtos` paginado).
- Resposta REAL de `GET /produtos?pagina=N&limite=100&criterio=2&tipo=T` (conferida em 04/09):
  `data:[{id, idProdutoPai?, nome, codigo, preco, precoCusto, estoque:{saldoVirtualTotal}?,
  tipo:'P'|'S', situacao:'A'|'I', formato:'S'|'V'|'E', descricaoCurta, imagemURL}]`.
  Pai com variações vem com `formato:'V'` e SEM `estoque`; a variação vem como linha própria
  com `idProdutoPai` e `nome` "… Tamanho:G", `codigo` "BASE-g". `tipo=P` NÃO traz as
  variações (477 linhas) — `tipo=T` traz (2.119). Última página = menos de 100 linhas.

## Escopo de arquivos

### 1. `web/inc/db.php` — duas tabelas novas (Plano 265)

```sql
CREATE TABLE IF NOT EXISTS bling_produtos (
  id INTEGER PRIMARY KEY, id_pai INTEGER, codigo TEXT, nome TEXT, busca TEXT,
  preco REAL, estoque REAL, situacao TEXT, formato TEXT, tipo TEXT, imagem TEXT,
  visto_em TEXT, atualizado_em TEXT);
CREATE INDEX IF NOT EXISTS idx_bling_produtos_busca ON bling_produtos(busca);
CREATE INDEX IF NOT EXISTS idx_bling_produtos_codigo ON bling_produtos(codigo);
CREATE TABLE IF NOT EXISTS bling_produtos_sync (
  id INTEGER PRIMARY KEY CHECK (id = 1), pagina INTEGER NOT NULL DEFAULT 1,
  iniciado_em TEXT, concluido_em TEXT, lock_ate INTEGER NOT NULL DEFAULT 0,
  lock_token TEXT, erro TEXT, total INTEGER NOT NULL DEFAULT 0);
```
`busca` = nome + ' ' + codigo em minúsculas e SEM acento (PHP:
`strtolower(iconv('UTF-8','ASCII//TRANSLIT//IGNORE', $s))`, com fallback para `mb_strtolower`
se o iconv falhar) — é nela que a busca por termos roda.

### 2. `web/inc/bling_produtos_sync.php` (NOVO, ≤ 200 linhas) — o espelho

- `bling_produtos_sincronizar(PDO $pdo, int $orcamentoSeg = 20): array` — cópia do padrão de
  `financeiro_sincronizar()`: `INSERT OR IGNORE` da linha `id=1`; lock com `lock_token` e lease
  `$orcamentoSeg + 40`; retoma de `pagina` se a rodada anterior ficou parcial; a cada página
  `bling_get('/produtos', ['pagina'=>$p,'limite'=>100,'criterio'=>2,'tipo'=>'T'], 10)`;
  upsert (`ON CONFLICT(id) DO UPDATE`) de cada linha com `visto_em = iniciado_em`; página com
  < 100 linhas encerra: `DELETE FROM bling_produtos WHERE visto_em < iniciado_em` (sumiu do
  Bling ou ficou inativo), `concluido_em = agora`, `pagina = 1`, `total = COUNT(*)`. Bling
  null (rede/429/5xx) → grava `erro` e devolve `['ok'=>false,'erro'=>…]`, mantendo a página
  para retomar. Devolve `['ok'=>true,'parcial'=>bool,'paginas'=>n,'linhas'=>n,'total'=>n]`.
  `closeCursor()` em todo `fetch()` de linha única (mesma razão do Financeiro).
- `bling_produtos_estado(PDO $pdo): array` → `{concluido_em, total, em_andamento, erro,
  fresco: concluido_em nos últimos 60 min}`.
- `bling_produtos_cutucar(): void` — como `financeiro_cutucar_sync()`: sem `FINANCEIRO_SYNC_TOKEN`
  ou `PAINEL_URL` não faz nada; cooldown de 5 min em `bling_cache` (chave `prod_cutucada`); só
  dispara se o espelho está vazio ou `concluido_em` tem mais de 6 h; o disparo é um POST
  fire-and-forget para `PAINEL_URL/api/cadastro.php` com header `X-Sync-Token` e corpo
  `{"action":"sync_produtos"}` (copie `_fin_disparar_sync()` — timeout 0,6 s, `ignore_user_abort`
  no destino). Nunca lança exceção (é chamada de webhook e de página).
- `bling_produtos_buscar(PDO $pdo, string $q, int $limite = 60): array` — termos = `busca`-normalize
  de `$q` separado por espaço, cada termo vira `busca LIKE '%t%'` em AND; `situacao='A'`;
  `formato <> 'V'` (o pai com variações não é vendável — o vendedor escolhe o tamanho);
  `ORDER BY nome, codigo LIMIT $limite`. Devolve `[{id, sku: codigo, nome, preco, estoque,
  pai_id}]` (`preco` float ou null, `estoque` int ou null).

### 3. `web/inc/cadastro.php` — `cadastro_buscar_produtos()` passa a preferir o espelho

Se `bling_produtos` tem linhas → `bling_produtos_buscar()`; senão (espelho vazio: primeiro
deploy, sync que nunca rodou) → a query atual na tabela `produtos` da LI, inalterada. A função
devolve também de onde veio: `['produtos'=>[…], 'fonte'=>'bling'|'li']` — ajuste o chamador em
`api/cadastro.php`. O LIMIT da LI sobe de 30 para 60 e a busca dela também vira por termos em
AND (`nome LIKE` para cada termo), para as duas fontes se comportarem igual.

### 4. `web/api/cadastro.php`

- `?produtos=q` → `json_out(['ok'=>true,'produtos'=>…,'fonte'=>…,'sync'=>bling_produtos_estado()])`.
- `?ref=1` → antes de responder, `bling_produtos_cutucar()` (fire-and-forget; não atrasa a tela).
- POST `{"action":"sync_produtos"}` por DOIS caminhos, como em `api/financeiro.php`:
  (a) `X-Sync-Token` igual a `FINANCEIRO_SYNC_TOKEN` (cron/cutucada, sem sessão) e (b) sessão com
  papel `cadastro` + csrf (o botão "Atualizar" da tela). Os dois chamam
  `bling_produtos_sincronizar(db(), 20)` e respondem o resultado + `estado`. No caminho (a), se
  `fresco` e o corpo não trouxer `"forcar":true`, responde `{"ok":true,"pulado":"fresco"}` sem
  chamar o Bling. `session_write_close()` antes de sincronizar (lock de sessão, plano 206).
  ⚠️ O POST de cadastro/venda continua exigindo `csrf` — não afrouxe; `sync_produtos` é o único
  action liberado pelo token.

### 5. `web/api/webhook_bling.php`

Evento cujo nome começa com `produto.` (`produto.created`/`updated`/`deleted`, se o operador
ligar o módulo Produtos no app do Bling): `audit('webhook_bling_produto', …)` +
`bling_produtos_cutucar()` e responde 200 — sem tentar interpretar o payload de produto. Os
eventos de pedido seguem exatamente como estão.

### 6. `.github/workflows/financeiro-sync.yml`

Depois do laço de pagar/receber, UM curl a mais: `POST $PAINEL_URL/api/cadastro.php` com
`X-Sync-Token` e corpo `{"action":"sync_produtos"}`, `-m 70`; loga a resposta; falha do produto
não derruba o job (é `|| true` com aviso), porque o Financeiro é o dado que importa a cada 15 min.
O endpoint já pula quando está fresco (< 60 min), então rodar a cada 15 min custa 1 request.

### 7. `web/app-cadastro.js` — lista nova, CEP e layout

**Lista de produtos (substitui o `<datalist>`):**
- `itemHtml()`: o campo Produto vira `<div class="prod-wrap relative">` com o `<input>` (sem
  `list=`) e um `<div class="prod-dd hidden" role="listbox" id="prod-dd-${i}">`. Colunas do item
  em `sm:grid-cols-12`: Produto `sm:col-span-5`, Código `sm:col-span-2`, Qtd 1, Preço 2, Desc 1,
  Total 1 — e o botão de remover vira `absolute` no canto do card (ou `sm:col-span-12` alinhado à
  direita) para a soma fechar em 12.
- `pesquisarProduto(i, q)`: debounce 250 ms; < 2 caracteres fecha a lista; enquanto busca mostra
  "Buscando…"; resposta → `PROD_LISTA[i] = d.produtos`; renderiza cada linha:
  `nome` (negrito, `truncate`) + `codigo` (à direita, `text-xs`) na 1ª linha; `R$ preço · est. N`
  na 2ª (preço null = "sem preço"; estoque null = "—"; estoque ≤ 0 em vermelho); rodapé
  "N produtos · Bling" (ou "· Loja Integrada" quando `fonte==='li'`); zero resultados = "Nenhum
  produto com esses termos". A lista fica `absolute top-full left-0 mt-1 z-40 w-full sm:w-[36rem]
  max-w-[92vw] max-h-[min(60vh,420px)] overflow-y-auto rounded-xl border bg-white shadow-lg`.
- Teclado: ↓/↑ movem `aria-selected` (e `scrollIntoView({block:'nearest'})`), Enter escolhe,
  Esc fecha; clique (`mousedown` + `preventDefault`, para o blur não fechar antes) escolhe; blur
  fecha depois de 150 ms; abrir a lista de um item fecha a dos outros.
- Escolher: `it.produto = p.nome`, `it.descricao = p.nome`, `it.codigo = p.sku`, `it.valorC =
  round(preco*100)` (só se preço não for null), `it.bling_id = p.id`; escreve nos inputs
  `item-codigo-i`/`item-valor-i`; `recalcular()`; foco vai para `item-qtd-i`.
- `itemChange()` no campo produto: mantém `it.produto/it.descricao = valor digitado` e chama
  `pesquisarProduto(i, valor)`; remove o uso de `PROD_CACHE`/`dl-produtos` (apague os dois).
- Cabeçalho de "Itens": no lugar de "Preço e desconto são editáveis" entra
  `<span id="prod-fonte">produtos do Bling · atualizado há 12 min</span> · <button id="prod-sync">
  atualizar</button>` (o texto vem de `d.sync` da primeira busca ou de `?ref=1` — inclua `sync`
  também na resposta de `?ref=1`). Clique → POST `{action:'sync_produtos', csrf}` (botão
  desabilitado com "Atualizando…"), depois atualiza o texto; erro → texto em vermelho.

**CEP (só no cadastro completo):** ao `input` de `#end-cep`, quando os dígitos chegam a 8
(e são diferentes do último consultado) → `fetch('https://viacep.com.br/ws/'+cep+'/json/')`;
resposta sem `erro` → preenche `end-uf`, `end-cidade`, `end-bairro`, `end-logradouro` SÓ nos
campos que estão vazios (não sobrescreve o que a pessoa já digitou), formata o CEP como
`00000-000`, e move o foco para `end-numero`; `erro:true` → `err-end-cep`… não existe (o `lab()`
do CEP é chamado com `erro=false`): crie o `<p id="err-end-cep">` passando `true` e escreva
"CEP não encontrado". Falha de rede → silêncio (a pessoa preenche à mão). Sem dependência nova.

**Layout (prints 5 e 6):**
- Totais: as 4 células de texto ganham a MESMA estrutura das de input — `<span class="block
  text-xs font-medium text-slate-400 mb-1.5">Rótulo</span><strong class="min-h-11 flex
  items-center">valor</strong>` — e a grade fica `grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7
  gap-3 items-end`. O TOTAL fica `text-xl font-display` dentro do mesmo `min-h-11 flex
  items-center`.
- Pagamento: `<h3>Pagamento</h3>` sai da coluna e vira a primeira linha do bloco (largura
  cheia); abaixo, `grid lg:grid-cols-2 gap-5 items-start`: esquerda = Forma + (Parcelas ·
  Gerar parcelas) + `err-venda-parcelas`; direita = `#parcelas` com um rótulo "Vencimento /
  Valor" só na primeira linha (já é assim) — o topo das duas colunas fica na mesma altura.
  Observações continua abaixo, largura cheia.

### 8. `web/cadastro.php`

`<style>` com as poucas regras que o Tailwind não cobre: `.prod-dd [aria-selected="true"]
{ background: rgba(91,75,224,.10) }` e `.prod-dd .prod-opt:hover { background:
rgba(91,75,224,.06) }`. Nada mais muda na página.

### 9. `README.md` do repo — seção Deploy/tabela "quem atualiza o quê"

Uma linha: "produtos do Bling (Cadastro) — espelho `bling_produtos`, sync a cada 15 min pelo
`financeiro-sync.yml` (pula se < 60 min), cutucado ao abrir o Cadastro e por webhook
`produto.*` do Bling". Só se a tabela existir no README; senão pule.

## Testes

1. `php -l` em cada PHP tocado; `node --check web/app-cadastro.js`; `node
   deploy/test-cadastro-totais.mjs`.
2. `deploy/test-cadastro.sh` — ESTENDER (não reescrever): o Bling fake ganha `GET /produtos`
   paginado (`pagina=1` → 100 linhas sintéticas incluindo um pai `formato:'V'` sem estoque,
   3 variações "… Tamanho:P/M/G" com `idProdutoPai`, um simples `formato:'S'`, um `situacao:'I'`,
   um `tipo:'S'`; `pagina=2` → 7 linhas; qualquer página > 2 → `[]`) e o teste:
   - `POST api/cadastro.php` com `X-Sync-Token` correto e `{"action":"sync_produtos"}` → 200,
     `paginas=2`, `total` = linhas ativas (o inativo cai no DELETE… não: ele nunca é gravado
     porque `criterio=2` só traz ativos — mas o fake devolve um `situacao:'I'` de propósito e a
     busca tem de ignorá-lo);
   - token errado → 403; sem token e sem sessão → 401;
   - `?produtos=camiseta holy` (2 termos, um com acento no nome do fake: "CAMISETA ORAÇÃO"
     precisa aparecer para `oracao`) → só variações e simples (nunca o pai `V`), ordem por nome,
     `fonte=bling`, e cada linha tem `sku/nome/preco/estoque`;
   - segunda chamada do sync com token, sem `forcar` → `pulado=fresco` (e o contador de
     requests do fake não cresce); com `forcar:true` → roda;
   - espelho vazio (apague as linhas) → `?produtos=` cai na LI com `fonte=li` (as 3 checagens
     atuais de catálogo continuam passando);
   - o POST de venda existente continua exigindo csrf (a checagem `POST sem csrf -> 403`
     permanece).
3. **Mutação 1**: comente o `formato <> 'V'` em `bling_produtos_buscar()` → a checagem "nunca o
   pai V" tem de FALHAR. Cole a saída no relato e desfaça.
4. **Mutação 2**: no sync, troque `visto_em < iniciado_em` por `visto_em > iniciado_em` (ou
   remova o DELETE) → a checagem que roda o sync duas vezes com o fake devolvendo uma linha a
   menos na 2ª rodada (adicione essa checagem: `?remover=1` no fake tira uma variação) tem de
   FALHAR. Cole e desfaça.
5. Regressão: `bash deploy/test-financeiro-cutucada.sh`, `bash deploy/test-webhook-bling.php`
   (é `php deploy/test-webhook-bling.php`), `bash deploy/test-loja-vendas.sh`.
6. **Navegador (eu, Fable, faço — o Codex não roda Chrome no sandbox):** dropdown a 1280×700 e
   390×844, teclado, CEP real. Não tente Playwright/Chrome; registre "verificação visual
   pendente" no relato.

## Critérios de aceite

- Digitar "camiseta holy" lista todas as variações do Bling cujo nome/código contenha os dois
  termos, com preço e estoque, numa lista que cabe na tela e rola por dentro.
- O Cadastro nunca fica sem lista: espelho vazio → LI, como hoje.
- Sync retomável, com lock, pulando quando fresco; token só libera `sync_produtos`.
- CEP com 8 dígitos preenche UF/cidade/bairro/logradouro e leva o foco ao Número.
- Totais e Pagamento alinhados (prints 5/6 resolvidos).

## O que o executor deve relatar

1. Saída de todos os testes (com as duas mutações falhando e depois passando).
2. `wc -l` dos arquivos tocados/criados (novos ≤ 500 linhas).
3. Qualquer divergência entre o plano e o código real (nomes, linhas, assinaturas).
4. O que ficou pendente de verificação visual.
