# Plano 198: O Shopify parado sai do collector

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- collector/ .github/workflows/testes.yml`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P3
- **Esforço**: S
- **Risco**: LOW se a decisão de parar a migração se sustenta; MED se ela pode
  voltar (o git guarda tudo — ver "Como voltar atrás")
- **Depende de**: nenhum. ⚠️ **Conflita com o `plans/191`** no mesmo número do
  gate do CI — leia o passo 3.
- **Categoria**: tech-debt
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

A migração da loja para o Shopify está **PARADA desde 28/07/2026** e não alimenta
nem o painel nem o bot. Isso está declarado em três lugares: no `README.md`
(*"⛔ migração PARADA — ver shopify-app/README.md"*), no `shopify-app/README.md` e
no commit `3a589f4` (*"docs(shopify): marcar a migração como PARADA — ela não
alimenta painel nem bot"*).

O código continua lá, e cobra pedágio:

| Arquivo | Linhas |
|---|---|
| `collector/cria_colecoes_shopify.py` | 1.056 |
| `collector/carrega_shopify.py` | 694 |
| `collector/test_colecoes.py` | **561** |
| `collector/extrai_li_para_shopify.py` | 230 |
| `collector/test_shopify.py` | **215** |
| `collector/shopify_api.py` | 168 |
| **Total** | **3.139** |

Nada do pipeline diário importa qualquer um deles — verificado com grep em
`collect.py`, `analyze.py`, `loja_api.py` e `.github/workflows/`: **zero
ocorrências**.

Os dois arquivos de teste (776 linhas) rodam **a cada push** que toca
`collector/**`, testando uma migração parada. E o custo maior não é o CI: é a
leitura. Quem abre `collector/` vê 6 arquivos de Shopify no meio de ~20 de
produção e não tem como saber o que está vivo.

## Estado atual

### Ninguém importa

```bash
grep -rn "import shopify_api\|import carrega_shopify\|import cria_colecoes\|import extrai_li" \
  collector/collect.py collector/analyze.py collector/loja_api.py collector/llm.py .github/workflows/
```
→ nenhuma linha.

### O gate do CI — `.github/workflows/testes.yml:55-59`

```yaml
          if [ "$count" -ne 19 ]; then
            echo "::error::esperava exatamente 19 arquivos de teste (test_*.py), achou $count"
            exit 1
          fi
```

Remover os dois testes **deixa o CI vermelho** até este número ser corrigido. É o
comportamento desejado do gate (ele existe para forçar a atualização consciente),
mas significa que o passo 3 não é opcional.

### Arquivos de dados relacionados (não versionados)

`collector/produtosShopify.csv` (17 MB), `produtosShopify_parte1.csv` (10 MB),
`produtosShopify_parte2.csv` (7 MB) e `collector/data/li_para_shopify.json`
(1,9 MB) — todos já cobertos pelo `.gitignore`. **Não** os apague: são dados
locais, não código, e apagá-los não muda nada no repositório.

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Contar testes | `ls collector/test_*.py \| wc -l` | 19 antes, 17 depois |
| Suíte | `cd collector && for f in test_*.py; do uv run $f >/dev/null \|\| echo "FALHOU $f"; done` | nada |
| Confirmar isolamento | grep do passo 1 | zero |
| Validar YAML | `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/testes.yml')); print('ok')"` | `ok` |

## Escopo

**Em escopo** (remover):
- `collector/cria_colecoes_shopify.py`
- `collector/carrega_shopify.py`
- `collector/extrai_li_para_shopify.py`
- `collector/shopify_api.py`
- `collector/test_colecoes.py`
- `collector/test_shopify.py`

**Em escopo** (editar):
- `.github/workflows/testes.yml` — o número do gate
- `README.md` — a linha que cita os arquivos removidos
- `.gitignore` — comentários que apontem para arquivos que deixaram de existir

**Fora de escopo**:
- `shopify-app/` — é o scaffold do Shopify CLI, com o `shopify.app.toml` e o
  README que documenta a decisão. **Fica.** É o registro de que a migração
  existiu e onde parou.
- `collector/semeia_produtos.py` — apesar do nome parecido, ele semeia a tabela
  `produtos` do **banco local** para o webhook da Loja Integrada. **Nada a ver
  com Shopify.** Confirme antes de encostar.
- Qualquer arquivo `.csv`/`.json` de dado local.
- `collector/data/shopify_colecoes.json`, `shopify_payloads.json`,
  `shopify_carga.jsonl` — locais, já gitignored; se existirem no seu disco,
  deixe-os.

## Git

- Branch: `advisor/198-remover-shopify-parado`
- Mensagem: `Plano 198: remove o codigo Shopify da migracao parada (3a589f4)`
  — **cite o SHA `3a589f4` na mensagem**: é o que permite a alguém, no futuro,
  achar o ponto de restauração sem arqueologia.
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: provar o isolamento

```bash
grep -rn "shopify" collector/*.py --include="*.py" -il | sort
grep -rn "import shopify_api\|from shopify_api\|import carrega_shopify\|import cria_colecoes\|import extrai_li" collector/ .github/ deploy/ web/
```

**Esperado**: o primeiro lista **apenas** os 6 arquivos do escopo (e possivelmente
`semeia_produtos.py`, se ele mencionar Shopify em comentário — confira que é só
comentário). O segundo não devolve **nada**.

Se algum arquivo de produção importar qualquer um dos 6, **PARE**.

### Passo 2: remover

```bash
git rm collector/cria_colecoes_shopify.py \
       collector/carrega_shopify.py \
       collector/extrai_li_para_shopify.py \
       collector/shopify_api.py \
       collector/test_colecoes.py \
       collector/test_shopify.py
```

**Verifique**: `ls collector/*shopify*.py` → `No such file or directory`
**Verifique**: `ls collector/test_*.py | wc -l` → **17** (se os planos 191/193 não
tiverem rodado antes — veja o passo 3)

### Passo 3: acertar o gate do CI — **conte, não assuma**

⚠️ **Cuidado com a interação entre planos.** O gate diz `-ne 19` hoje. Mas:

- o `plans/191` **acrescenta** `collector/test_snapshot_degradado.py` e sobe o
  gate para **20**;
- este plano **remove** dois e baixa em 2.

O número final depende de qual rodou antes. **Não escreva 17 de cabeça.** Faça
assim:

```bash
N="$(ls collector/test_*.py | wc -l | tr -d ' ')"
echo "arquivos de teste agora: $N"
```

e use **esse** `N` no `testes.yml`, tanto na condição quanto na mensagem de erro e
no **nome do step** (que diz "Rodar os N testes"):

```yaml
      - name: Rodar os <N> testes (uv run, um a um, sem parar no primeiro erro)
        ...
          if [ "$count" -ne <N> ]; then
            echo "::error::esperava exatamente <N> arquivos de teste (test_*.py), achou $count"
```

> Este é o **décimo primeiro** caso do mesmo padrão neste repositório: um número
> escrito à mão que precisa bater com uma contagem. O `plans/README.md` registra
> os anteriores. Conte, cole o número, e confira com o comando de verificação.

**Verifique**:
```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/testes.yml')); print('ok')"
grep -c "ne $(ls collector/test_*.py | wc -l | tr -d ' ')" .github/workflows/testes.yml
```
→ `ok` e `1`

**Verifique** que não sobrou menção ao número antigo:
```bash
grep -n "19 testes\|os 19\|ne 19" .github/workflows/testes.yml
```
→ nenhuma linha

### Passo 4: limpar as referências na documentação

**4a.** No `README.md`, a estrutura cita os arquivos removidos:

```
│   ├── *shopify*.py  *Shopify*.csv               # ⛔ migração PARADA — ver shopify-app/README.md
```

Troque por algo que continue verdadeiro depois da remoção — a migração continua
parada, e `shopify-app/` continua sendo onde a decisão está registrada. Ex.:

```
│   └── (o código da migração LI→Shopify saiu no plano 198; a decisão e o
│        scaffold ficam em shopify-app/README.md — migração PARADA em 28/07/2026)
```

**4b.** No `.gitignore`, os blocos que explicam
`collector/data/shopify_colecoes.json`, `shopify_payloads.json`,
`shopify_carga.jsonl` e `li_para_shopify.json` citam os scripts que os geram
("gerado por cria_colecoes_shopify.py --colecoes", "Plano 132
(carrega_shopify.py)"). As **regras ficam** — os arquivos locais continuam
existindo e não podem ser versionados. Acrescente uma linha a cada bloco dizendo
que o gerador saiu no plano 198.

**Verifique**: `grep -rn "cria_colecoes_shopify\|carrega_shopify\|extrai_li_para_shopify\|shopify_api" README.md .gitignore .github/`
→ só aparece dentro de comentário que diz explicitamente que o arquivo foi
removido

### Passo 5: rodar a suíte inteira

```bash
cd collector && for f in test_*.py; do uv run "$f" >/dev/null || echo "FALHOU $f"; done
```

**Esperado**: nenhum "FALHOU". Se algum teste que **ficou** quebrar, ele importava
algo dos removidos — **PARE e reporte**, o passo 1 teria falhado em detectar.

### Passo 6: registrar como voltar atrás

No relatório final e no corpo do PR, escreva:

> **Como restaurar, se a migração voltar**: os 6 arquivos estão no histórico do
> git. Recupere com
> `git checkout <SHA-antes-deste-PR> -- collector/cria_colecoes_shopify.py collector/carrega_shopify.py collector/extrai_li_para_shopify.py collector/shopify_api.py collector/test_colecoes.py collector/test_shopify.py`
> e devolva o gate do `testes.yml` para o número correspondente.
> O commit `3a589f4` é onde a migração foi marcada como parada; `shopify-app/`
> continua no repositório com o scaffold e o README da decisão.

## Plano de teste

Sem teste novo — este plano **remove** código. A verificação é:

- o grep do passo 1 (nada importa os removidos)
- a suíte inteira passando com os 17 que ficaram
- o YAML válido e com o número certo

## Critérios de pronto

- [ ] `ls collector/*shopify*.py` → não existe
- [ ] `ls collector/test_colecoes.py collector/test_shopify.py` → não existem
- [ ] `grep -rn "import shopify_api\|import carrega_shopify\|import cria_colecoes" collector/ web/ deploy/ .github/` → nada
- [ ] `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/testes.yml'))"` → sem exceção
- [ ] O número do gate bate com `ls collector/test_*.py | wc -l`, e o nome do step
      também
- [ ] Nenhuma menção ao número antigo sobrou no `testes.yml`
- [ ] Suíte inteira sem "FALHOU"
- [ ] `shopify-app/` **não** foi tocado
- [ ] `collector/semeia_produtos.py` **não** foi tocado
- [ ] O texto do passo 6 (como restaurar) está no PR
- [ ] Linha do 198 atualizada em `plans/README.md`

## Condições de PARADA

- Qualquer arquivo de produção importar um dos 6.
- Um teste que ficou quebrar depois da remoção.
- O operador não ter confirmado que a migração segue parada. O `README.md` e o
  `shopify-app/README.md` dizem que sim, e o último commit da área é de
  28/07/2026 — mas apagar 3.139 linhas com base em documento é diferente de com
  base em decisão. **Se houver qualquer sinal de retomada, PARE.**
- Der vontade de apagar `shopify-app/` junto. É o registro da decisão; sem ele
  ninguém entende por que os arquivos sumiram.

## Notas de manutenção

- **O que revisar no PR**: o número do gate (conte, não confie no diff) e que
  `shopify-app/` e `semeia_produtos.py` continuam intactos.
- **Alternativa mais conservadora**, se o operador hesitar: em vez de `git rm`,
  mover os 6 para `plans/shopify-parado/`. Sai do `collector/` e do glob
  `test_*.py` do CI (que é o custo real) e fica visível no repositório. O
  resultado prático é o mesmo; o custo é 3.139 linhas continuarem no diretório de
  trabalho.
- **O gate dos N testes**: este é o décimo primeiro caso de "número escrito à mão
  que precisa bater com uma contagem" neste repositório. O padrão já empurrou
  executores a **apagar comentário** para o número fechar. Se você se pegar
  fazendo isso, pare — o número é que está errado.
