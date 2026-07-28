# Plan 035: Estoque como guia de ação — data de entrada/reposição, estoque mínimo (alerta), produto parado→conteúdo, "validade"

> **🔁 Atualização 2026-07-07 (reescopo obrigatório antes de executar)** — O Plano 051 (já no
> main) tornou produto/estoque **somente-leitura**: `loja_write.php` dá 403 nas 5 ações de produto
> e a aba Estoque saiu da Gestão. Toda a parte de **ESCRITA** deste plano morre. Reescopar para
> **guia de LEITURA**: sinais visuais de "parado→vira conteúdo", validade, estoque mínimo (alerta)
> e data de entrada/reposição — **sem** nenhum botão que altere estoque na LI. O 032, do qual este
> plano dependia, está **SUPERSEDED** pelo 051. Releia os Steps por essa lente antes de começar.

> **Executor instructions**: Siga passo a passo, rode cada verificação, e em
> qualquer "STOP condition" pare e reporte. Ao terminar, atualize `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && git diff --stat e4142c9..HEAD -- web/app-gestao.js web/api/ficha.php collector/loja_analyze.py`
> Em divergência com os excertos, trate como STOP.

## Status

- **Priority**: P3 (🟡 — reunião nº 8, aprimora)
- **Effort**: M
- **Risk**: LOW/MED (metadados novos por produto; não escreve na LI)
- **Depends on**: plans/032 (Estoque ao vivo), plans/034 (padrão de store no servidor)
- **Category**: feature
- **Planned at**: commit `e4142c9`, 2026-07-01

## Why this matters

A reunião: o estoque tem que virar um **guia de ação** — registrar **data de entrada/
reposição**; alertar **estoque mínimo** ("Metanoia bateu 10 → vermelho → repor"); apontar
**produto parado** ("100 camisetas Testy → faz conteúdo especial"); criar uma noção de
**"validade"** do produto (quando começa a esfriar) e medir o efeito das campanhas; e
sinalizar produto **há muito tempo no site** → "manda embora". Hoje o Estoque só mostra
zerado/baixo/parado do snapshot, sem metadados nem limiares por produto.

## Current state

- Aba Estoque (`web/app-gestao.js`, `renderEstoque` `:150`) mostra zerado/baixo/parado.
  "Baixo" hoje usa um limiar fixo do collector, não um **mínimo por produto**.
- `collector/loja_analyze.py` classifica `estoque.baixo/zerado/parado` (a LI dá a
  quantidade; "parado" é derivado por ausência de vendas na janela).
- A LI **não** guarda campos custom nossos (data de entrada, mínimo) de forma confiável →
  precisamos de um **store próprio** por `produto_id`. Reuse o padrão do Plano 034
  (`web/api/acoes.php`) / da Ficha (`web/api/ficha.php`): JSON no servidor, guard de sessão.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Sintaxe JS | `cd dashboard && node --check web/app-gestao.js` | exit 0 |
| Sintaxe PHP | `php -l web/api/estoque_meta.php` (novo) | "No syntax errors" |
| Sintaxe Py | `cd collector && uv run python -c "import loja_analyze"` | exit 0 |

## Scope

**In scope**:
- `web/api/estoque_meta.php` (criar) — store por `produto_id`: `{minimo, data_entrada,
  data_reposicao, validade_dias}`, moldado em `acoes.php`/`ficha.php`.
- `web/app-gestao.js` — na aba Estoque: editar mínimo/data por produto; alerta vermelho
  quando `estoque <= minimo`; badge "parado há N dias" e "no site há N dias"; sugestão de
  "conteúdo especial" para parado.
- `collector/loja_analyze.py` — expor, quando disponível, a data do produto (criação/
  primeira vez visto) para alimentar "há muito tempo no site".
- `plans/README.md` — status.

**Out of scope**:
- Escrita na LI — este plano só lê a LI; os metadados ficam no nosso store.
- Geração de conteúdo em si (isso é o fluxo de carrossel, adiado).

## Git workflow

- Branch: `advisor/035-estoque-guia-acao`
- Commits `feat(gestao):`.
- Sem push/PR sem o operador.

## Steps

### Step 1: Store de metadados por produto

Crie `web/api/estoque_meta.php` (molde em `web/api/acoes.php` do Plano 034):
- `GET` → `{ [produto_id]: {minimo, data_entrada, data_reposicao, validade_dias} }`.
- `POST {produto_id, campo, valor}` → grava o campo. Guard de sessão `admin/loja`.

**Verify**: `php -l web/api/estoque_meta.php` ok; `curl` logado: POST `minimo=10` → GET reflete.

### Step 2: Alerta de estoque mínimo (vermelho) por produto

Na aba Estoque, para cada produto, some o **mínimo** do store. Quando
`estoque <= minimo`, pinte a linha/badge de **vermelho** (`C.red`, `app-shared.js`) com
"repor". Campo editável inline (salva via Step 1).

**Verify**: definir mínimo 10 num produto com 8 un. → linha vermelha "repor"; com 20 un. → normal.

### Step 3: Data de entrada/reposição + "no site há N dias" + "parado há N dias"

- Campos editáveis de **data de entrada** e **data de reposição** por produto (store).
- **"Parado há N dias"**: use a última venda (do snapshot/histórico) para calcular; badge
  quando > limiar (ex. 60 dias) com sugestão "fazer conteúdo especial".
- **"No site há N dias"**: use a data de criação do produto na LI se `loja_analyze` a
  expuser; senão, a `data_entrada` do store.

**STOP** se a LI não expuser data de criação e não houver `data_entrada` — mostre "—" em
vez de inventar; não bloqueie a entrega.

**Verify**: um produto com data de entrada antiga mostra "no site há N dias"; um sem
vendas recentes mostra "parado há N dias" + sugestão.

### Step 4: "Validade" (esfriamento) — sinalização simples

Adote uma noção simples: `validade_dias` (editável) a partir da `data_entrada`; quando
`hoje - data_entrada > validade_dias` **e** vendas caíram na janela, marque "esfriando →
avaliar promoção/tirar do ar". Sem modelo estatístico — é um sinal, não previsão
(comentário `// ponytail: heurística simples, refinar se necessário`).

**Verify**: produto além da validade e com queda de vendas mostra o selo "esfriando".

## Test plan

- Sem suíte formal. Verificação: `curl` no store + visual.
- Casos: (a) mínimo pinta vermelho no limiar certo; (b) datas persistem; (c) "esfriando"
  aparece só quando validade estourou E vendas caíram.

## Done criteria

- [ ] `node --check web/app-gestao.js` ok; `php -l web/api/estoque_meta.php` ok
- [ ] Mínimo por produto com alerta vermelho ao bater o limiar
- [ ] Data de entrada/reposição editáveis e persistentes
- [ ] Badges "parado há N dias" (+sugestão) e "no site há N dias"
- [ ] Selo "esfriando" pela validade simples
- [ ] `git status` sem arquivos fora do escopo; status em `plans/README.md`

## STOP conditions

- Drift nos excertos — pare.
- Sem data de criação da LI e sem data_entrada — mostre "—", não invente.
- Verificação falha 2× após conserto.

## Maintenance notes

- Store por produto segue o padrão da Ficha/Ações — mantenha os três consistentes.
- A "validade" é heurística; se virar decisão de negócio séria, planejar um modelo próprio.
- Revisor: confira que nada aqui escreve na LI (só no nosso store).
