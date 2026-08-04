# Plan 165: a skill `painel-atualiza` para de mentir sobre o que a coleta mexe — e passa a ter cópia no git

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 7c342cc..HEAD -- README.md deploy/ collector/clientes_db.py`
> Divergência com os trechos de "Current state" = STOP.
>
> **Este plano edita um arquivo FORA do repositório**
> (`~/.claude/skills/painel-atualiza/SKILL.md`). É intencional e é metade do
> ponto. Leia "Files in scope" antes de começar.

## Status

- **Priority**: P1 (o risco é operacional, não de código: um comando errado corrompe
  dado de produção que o webhook levou meses acumulando)
- **Effort**: S
- **Risk**: BAIXO — só documentação. Nenhuma linha de código de produção muda.
- **Depends on**: **Plano 164** (a skill vai documentar o schema novo dos Anúncios).
  Se o 164 ainda não rodou, execute-o antes ou pule só o Passo 4.
- **Category**: docs / DX
- **Planned at**: commit `7c342cc`, 2026-08-03

## Why this matters

O operador perguntou, textualmente: *"pode atualizar informações de coleta
`uv run collect.py --no-ai`… mas não pode quebrar nada do webhook que atualiza
produtos, estoque e clientes de forma automática"*.

**A resposta é: pode rodar, o webhook está seguro** — mas a skill hoje não diz
isso, não diz *por que*, e não avisa qual é o único comando que quebraria. Um
operador prudente lendo a skill não tem como saber onde está a mina.

### O que a auditoria estabeleceu (com evidência)

**1. `collect.py` NÃO toca o banco de produção.** Ele escreve num sqlite
**local**, no Mac:

```
collector/collect.py:402-406
            import clientes_db
            conn = clientes_db.connect()
            n = clientes_db.upsert_from_raw(conn, raw)
            print(f"  clientes_db: {n} pedidos upsertados em {clientes_db.DB_PATH}")
```

O banco de produção fica na HostGator e só é alimentado pelos webhooks. Rodar a
coleta é **inofensivo** para ele. Isso precisa estar escrito.

**2. O único caminho local → produção é `deploy/deploy-clientes-db.sh`** — e
rodá-lo depois de uma coleta é exatamente o erro perigoso. Motivo:

```
collector/clientes_db.py:374     (o upsert da coleta)
    ... rastreamento=excluded.rastreamento, origem='api', updated_at=datetime('now')

deploy/merge-clientes.sql:49-56  (a guarda do merge)
  ON CONFLICT(numero) DO UPDATE SET
    situacao       = excluded.situacao,
    cancelado      = excluded.cancelado,
    valor_total    = excluded.valor_total,
    valor_subtotal = excluded.valor_subtotal,
    valor_desconto = excluded.valor_desconto,
    updated_at     = excluded.updated_at
  WHERE excluded.updated_at > pedidos.updated_at;
```

A guarda foi escrita (Plano 140) com a intenção de *"só deixar o local vencer
quando ele de fato viu algo mais novo"* — está no comentário, linha 36. Mas a
coleta carimba `datetime('now')` em **toda** linha que toca. Então, logo depois
de uma coleta, **todo** pedido local é "mais novo" que o de produção, e a guarda
passa sempre. A intenção declarada e o comportamento real divergem.

**Dano concreto, e é limitado — mas real.** O `DO UPDATE SET` é estreito: mexe em
5 colunas e **não** toca `valor_envio`, `origem`, `cupom`, `forma_pagamento`,
`forma_envio`, `rastreamento` nem endereço. O que corre risco é `situacao` e
`cancelado` numa corrida: o webhook marca o pedido como "entregue" às 14:00; a
foto que a API tirou às 13:50 diz "enviado"; o merge às 14:05 devolve produção
para "enviado". Silencioso, e mexe em receita (`metas.php`, `cupons.php`).

> **Isto NÃO é um pedido para consertar o merge.** O comportamento é decisão
> registrada do Plano 140 e o remédio (não carimbar `now` na coleta) é mudança de
> risco médio em código que hoje protege produção. O que este plano faz é
> **documentar a mina** para que ninguém pise nela por acidente. Se o operador
> quiser o conserto, é outro plano.

**3. A skill tem três outras defasagens** desde o lote 154-162:
   - manda gerar `roteiros` no Orgânico sem avisar que **a tela foi escondida** em
     03/08 (Plano 158). O campo continua obrigatório (`_AI_REQUIRED_KEYS`), então
     não dá para pular — mas quem escreve merece saber que ninguém vai ler.
   - vai ficar errada sobre o schema de Anúncios assim que o **Plano 164** rodar.
   - a lista "o que esta skill NÃO precisa atualizar" não menciona as telas novas
     que leem o banco ao vivo (**Metas**, agora página própria, e **Relatórios da
     loja**), então parece que elas dependem da coleta. Não dependem.

**4. A skill não tem cópia no git.** Ela vive só em `~/.claude/skills/`. Já houve
precedente: em 29/07 essa skill mandava publicar dado por `git add`, prática
recusada desde o PR #10, e ninguém percebeu porque não havia diff para revisar.
Uma cópia versionada resolve isso pelo custo de um arquivo.

## Current state

**Arquivo**: `~/.claude/skills/painel-atualiza/SKILL.md`, 107 linhas.

O que **já está certo e deve ser preservado** (não reescreva a skill do zero):
- o fluxo `--emit-ai` → escrever as respostas → `--apply-ai` (linhas 32-76);
- a exigência das **cinco janelas** `7d/14d/30d/60d/90d` (linhas 51-54);
- o aviso de que `git add web/data/*.json` é recusado desde o PR #10 (linhas 85-89);
- a nota de que `--emit-ai` não apaga mais a IA no ar, via `_ai_a_gravar()` (linhas 100-104);
- `deploy/deploy-data.sh` como único jeito de publicar dado (linhas 79-83).

O que **falta** (o buraco):

```markdown
(linhas 17-19, o único parágrafo sobre webhook — correto, mas incompleto)
**O que esta skill NÃO precisa atualizar:** pedido, produto, preço e estoque chegam por
webhook da Loja Integrada direto no sqlite do host e já estão ao vivo no painel. Ver o README
do repo, seção "Deploy", tabela "quem atualiza o quê".
```

Não há **nenhuma** ocorrência de `deploy-clientes-db` na skill inteira. Confirme:

```bash
grep -c 'deploy-clientes-db' ~/.claude/skills/painel-atualiza/SKILL.md
```
**Esperado hoje**: `0`.

**`README.md:85-113`** já tem a tabela "quem atualiza o quê" e já está correta
(inclusive sobre os roteiros do 158). Serve de referência de tom — **não precisa
mudar**, exceto o item do Passo 6.

## Files in scope

- `~/.claude/skills/painel-atualiza/SKILL.md` — **fora do repo**, é o arquivo que
  o Claude Code carrega de verdade. É o alvo principal.
- `docs/painel-atualiza.SKILL.md` — **novo**, no repo. Cópia espelho, versionada.
- `README.md` — só a seção "Refinar as seções de IA com o Claude (sob demanda)"
  (linha 127), no Passo 6.
- `plans/README.md` — linha de status deste plano.

## Files explicitly OUT of scope

- **`deploy/merge-clientes.sql`, `deploy/deploy-clientes-db.sh`,
  `collector/clientes_db.py`** — este plano DOCUMENTA o comportamento deles.
  Mudar qualquer um é fora de escopo e perigoso (ver a nota no item 2 acima).
- **`collector/collect.py`** — nenhuma mudança aqui.
- **Qualquer arquivo em `web/`** — a skill não é código de front.
- **A tabela do `README.md:95-101`** — já está certa, não mexer.

## Steps

### 1. Backup da skill (ela não tem histórico em lugar nenhum)

```bash
cp ~/.claude/skills/painel-atualiza/SKILL.md /tmp/painel-atualiza.SKILL.bak.md
wc -l /tmp/painel-atualiza.SKILL.bak.md
```
**Esperado**: `107` (ou o que o arquivo tiver — anote o número, é seu ponto de volta).

### 2. Acrescentar a seção de segurança do webhook

Em `~/.claude/skills/painel-atualiza/SKILL.md`, **logo depois** do parágrafo
"**O que esta skill NÃO precisa atualizar:**" (hoje linhas 17-19), insira:

```markdown
### 🔴 A coleta é segura para o webhook — e o comando que NÃO é

**`uv run collect.py` NÃO toca o banco de produção.** Ele escreve num sqlite
**local**, no Mac (`collector/clientes_db.py`, `DB_PATH`). O banco que alimenta o
painel vive na HostGator e só recebe escrita dos webhooks da Loja Integrada.
Pode rodar a coleta quantas vezes quiser: pedido, produto e estoque em produção
não são afetados.

**⚠️ NUNCA rode `./deploy/deploy-clientes-db.sh` como parte desta skill.** Ele é o
único caminho local → produção, e depois de uma coleta ele **atropela** o que o
webhook gravou. Por quê: a coleta carimba `updated_at = datetime('now')` em toda
linha que toca (`clientes_db.py`), e a guarda do merge é
`WHERE excluded.updated_at > pedidos.updated_at` (`deploy/merge-clientes.sql`).
Logo após coletar, TODO pedido local é "mais novo" e a guarda passa sempre —
sobrescrevendo `situacao`, `cancelado`, `valor_total`, `valor_subtotal` e
`valor_desconto` em produção com a foto (mais velha) da API. É silencioso e mexe
em receita.

Esta skill publica **só** com `./deploy/deploy-data.sh` (JSON). Nunca banco.
```

Verificação:

```bash
grep -c 'deploy-clientes-db' ~/.claude/skills/painel-atualiza/SKILL.md
grep -c 'NÃO toca o banco de produção' ~/.claude/skills/painel-atualiza/SKILL.md
```
**Esperado**: `1` e `1`.

### 3. Avisar que os roteiros do Orgânico não aparecem mais na tela

No Passo 2 da skill (a lista de instruções por entrada, hoje linhas 41-57),
acrescente um marcador **depois** do item que fala de `narracoes_recentes.md`:

```markdown
   - ℹ️ **Os `roteiros` do Orgânico continuam OBRIGATÓRIOS mas não aparecem mais
     na tela** — a aba foi escondida em 03/08/2026 (Plano 158); a geração ficou de
     propósito, para o texto autoral não se perder (`dashboard.json` é gitignored,
     não volta pelo git). Escreva-os com qualidade, mas sem gastar o tempo que
     gastaria num texto que o operador vai ler hoje.
```

Verificação:

```bash
grep -c 'Plano 158' ~/.claude/skills/painel-atualiza/SKILL.md
```
**Esperado**: `1`.

### 4. Atualizar o schema dos Anúncios (**só se o Plano 164 já rodou**)

Confirme primeiro:

```bash
cd <repo>/collector && uv run python -c "
import collect; print(sorted(collect._AI_REQUIRED_KEYS['ads']))"
```

- Se imprimir `['diagnostico', 'recomendacoes']` → o 164 rodou. Acrescente à seção
  "## Notas" da skill:

  ```markdown
  - **Anúncios pede só `diagnostico` e `recomendacoes`.** Os campos
    `sugestao_anuncio` e `roteiro_anuncio` foram removidos do schema em 03/08/2026
    (Plano 164): eram obrigatórios e não tinham NENHUMA tela que os lesse — davam
    trabalho manual toda semana para nada.
  ```

- Se imprimir a lista com 4 chaves → o 164 **não** rodou. **Pule este passo** e
  registre no relatório: "Passo 4 pulado, Plano 164 pendente".

### 5. Ampliar a lista do que a skill não atualiza

No parágrafo "**O que esta skill NÃO precisa atualizar:**" (linhas 17-19),
substitua a frase por:

```markdown
**O que esta skill NÃO precisa atualizar:** pedido, produto, preço e estoque chegam por
webhook da Loja Integrada direto no sqlite do host e já estão ao vivo no painel. As telas
que leem esse banco em tempo real — **Metas** (página própria desde o Plano 159),
**Relatórios da loja** (Plano 161), **Clientes & Vendas**, **Cupons** e **Produtos** —
também não dependem desta skill. Ver o README do repo, seção "Deploy", tabela
"quem atualiza o quê".
```

Verificação:

```bash
grep -c 'Relatórios da loja' ~/.claude/skills/painel-atualiza/SKILL.md
```
**Esperado**: `1`.

### 6. Corrigir a seção defasada do README

`README.md`, seção "## Refinar as seções de IA com o Claude (sob demanda)"
(linha 127). Hoje ela sugere pedir ao Claude para *"sobrescrever os campos em
`ai`"* editando o JSON à mão — o que contorna a validação de schema do
`--apply-ai` (a que impede publicar painel com janela faltando) e ainda cita
"roteiros" como se fossem visíveis.

Substitua o corpo da seção (mantenha o título) por:

```markdown
O caminho suportado é a skill **`painel-atualiza`**: ela roda
`collect.py --emit-ai` (números frescos + prompts, zero chamada de API), você
escreve as 3 respostas, e `collect.py --apply-ai` faz o merge validando o schema
— inclusive a exigência das **cinco** janelas (`7d/14d/30d/60d/90d`), que é o que
impede publicar um painel com janela vazia.

**Não edite `web/data/*.json` à mão.** O `--apply-ai` existe para não depender
disso, e a edição manual pula a validação sem avisar.
```

Verificação:

```bash
cd <repo> && grep -c 'Não edite `web/data/\*.json` à mão' README.md
```
**Esperado**: `1`.

### 7. Vendorizar a cópia no repositório

O canônico continua sendo `~/.claude/skills/` (é de lá que o Claude Code carrega,
e é o que funciona de qualquer terminal). O repo ganha um **espelho** só para a
mudança ficar revisável:

```bash
cd <repo>
mkdir -p docs
{
  echo "<!-- ESPELHO. O arquivo que roda é ~/.claude/skills/painel-atualiza/SKILL.md."
  echo "     Esta cópia existe só para a skill ter histórico no git — ela já mudou"
  echo "     em silêncio antes (29/07/2026: mandava publicar por \`git add\`, prática"
  echo "     recusada desde o PR #10, e não havia diff para ninguém revisar)."
  echo "     Ao editar a skill, copie de novo:"
  echo "       cp ~/.claude/skills/painel-atualiza/SKILL.md docs/painel-atualiza.SKILL.md -->"
  echo
  cat ~/.claude/skills/painel-atualiza/SKILL.md
} > docs/painel-atualiza.SKILL.md
```

Verificação (o espelho tem que bater com o original, ignorando o cabeçalho):

```bash
cd <repo>
diff <(tail -n +8 docs/painel-atualiza.SKILL.md) ~/.claude/skills/painel-atualiza/SKILL.md && echo "ESPELHO OK"
```
**Esperado**: `ESPELHO OK`. Se o diff acusar, ajuste o `tail -n +N` para o número
de linhas do cabeçalho que você escreveu.

### 8. Sanidade: a skill continua válida como skill

```bash
head -5 ~/.claude/skills/painel-atualiza/SKILL.md
```
**Esperado**: o frontmatter YAML intacto — `---`, `name: painel-atualiza`,
`description: ...`, `---`. **STOP condition**: se o frontmatter quebrou, restaure
de `/tmp/painel-atualiza.SKILL.bak.md` e recomece. Sem frontmatter a skill some
da lista e ninguém percebe até precisar dela.

## Done criteria (checáveis por máquina)

Rode este bloco inteiro; todos os `ok` têm que aparecer:

```bash
S=~/.claude/skills/painel-atualiza/SKILL.md
grep -q 'deploy-clientes-db'            "$S" && echo "ok: avisa do merge de banco"
grep -q 'NÃO toca o banco de produção'  "$S" && echo "ok: diz que a coleta é segura"
grep -q 'Plano 158'                     "$S" && echo "ok: avisa dos roteiros ocultos"
grep -q 'Relatórios da loja'            "$S" && echo "ok: lista as telas ao vivo"
grep -q '^name: painel-atualiza'        "$S" && echo "ok: frontmatter intacto"
grep -q 'deploy-data.sh'                "$S" && echo "ok: preservou o deploy de dado"
grep -q '60d'                           "$S" && echo "ok: preservou as 5 janelas"
grep -q 'git add'                       "$S" && echo "ok: preservou o aviso do PR #10"
test -f docs/painel-atualiza.SKILL.md            && echo "ok: espelho no repo"
grep -q 'Não edite' README.md                    && echo "ok: README corrigido"
```

Os quatro `ok: preservou…` são a rede de segurança: eles falham se você
**reescreveu** a skill em vez de acrescentar.

## Test plan

Não há o que testar automaticamente — é documentação. O teste real é de leitura,
e vale fazer:

1. Leia a skill inteira do começo ao fim, **como se fosse a primeira vez**.
2. Responda estas três perguntas usando **só** o texto da skill:
   - *"Rodar a coleta pode estragar o que o webhook gravou?"* → tem que dar
     **não**, com o motivo (banco local ≠ banco de produção).
   - *"O que eu NUNCA rodo depois de coletar?"* → `deploy/deploy-clientes-db.sh`.
   - *"Como publico o resultado?"* → `./deploy/deploy-data.sh`, e só ele.
3. Se alguma resposta exigir abrir código, o texto ainda não está bom — ajuste.

## Maintenance notes

- **Toda vez que mexer nesta skill, refaça o espelho** (Passo 7). Um espelho
  desatualizado é pior que nenhum: dá falsa sensação de que o git tem a versão
  que roda.
- **O conserto de verdade da guarda de merge continua em aberto.** A raiz é
  `clientes_db.py` carimbar `updated_at = datetime('now')` mesmo quando nada
  mudou de fato na linha. Enquanto isso não mudar, `deploy-clientes-db.sh`
  continua sendo um comando de risco depois de coletar, e a documentação é a
  única proteção. Se alguém for atacar isso: o caminho é carimbar `now` só quando
  algum valor realmente mudou, e medir o efeito antes de publicar.
- **Se o `_AI_REQUIRED_KEYS` mudar de novo** (`collector/collect.py`), a skill
  mente no dia seguinte. Os dois andam juntos — quem mexe num, mexe no outro.
- **Automação da coleta (`launchd`) segue não existindo.** Enquanto isso, esta
  skill é a única coisa que atualiza Instagram/GA4/Meta Ads, e ninguém a dispara
  sozinho. Está fora do escopo deste plano de propósito — é decisão do operador.
