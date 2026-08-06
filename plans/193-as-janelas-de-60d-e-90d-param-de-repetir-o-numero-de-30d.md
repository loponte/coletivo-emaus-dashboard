# Plano 193: As janelas de 60d e 90d param de repetir o número de 30d

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- collector/collect.py web/app-organico.js`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: bug
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

O painel Orgânico mostra hoje, na tela, **o mesmo número de novos seguidores para
30, 60 e 90 dias**. Medido em `web/data/dashboard.json` (2026-08-06):

```json
"novos_brutos_por_janela": {"7d": 612, "14d": 1740, "30d": 4780, "60d": 4780, "90d": 4780}
```

Quem troca o seletor de período de 30 para 90 dias vê "4.780 novos seguidores"
nos três casos e conclui que a conta parou de crescer — ou que o painel travou.
Nenhuma das duas coisas é verdade: o dado dos 90 dias simplesmente **não existe**,
e o código o inventa repetindo o que tem.

A causa é uma fatia por **posição na lista** em vez de por **data**:

```python
novos_brutos_por_janela[chave] = sum(gain_vals[-dias:])
```

`gain_vals` tem **30 elementos** hoje (a retenção da Meta acabou antes). Em
Python, `lista[-60:]` e `lista[-90:]` de uma lista de 30 devolvem os mesmos 30
elementos — sem erro, sem aviso.

O contraste está **duas linhas acima**, no mesmo laço: `_liquido_medido` devolve
`None` honestamente quando não há medição para a janela, e o painel mostra "—".
Um campo diz a verdade e o vizinho mente, lado a lado no mesmo card.

## Estado atual

### O laço — `collector/collect.py:399-405`

```python
    gain_vals = [g["gain"] for g in api_gains]
    liquido_por_janela: dict[str, dict] = {}
    novos_brutos_por_janela: dict[str, int] = {}
    for chave, dias in analyze.WINDOWS.items():
        var, pct, jan = _liquido_medido(snapshots, dias)
        liquido_por_janela[chave] = {"liquido": var, "taxa_mensal_pct": pct, "janela": jan}
        novos_brutos_por_janela[chave] = sum(gain_vals[-dias:])
```

### As janelas — `collector/analyze.py:16`

```python
WINDOWS = {"7d": 7, "14d": 14, "30d": 30, "60d": 60, "90d": 90}
```

### Quem consome na tela — `web/app-organico.js:139-141`

```js
  const nbj = gr.novos_brutos_por_janela || {};
  const bruto = nbj[win] ?? gr.novos_brutos_30d;
```

### A convenção a seguir: `None` quando não há medição

`_liquido_medido` já estabelece o padrão nesta base — janela sem dado devolve
`None`, e o front sabe desenhar "—". O comentário do bloco (linhas 390-398)
explica por que a honestidade importa aqui: o campo bruto **não desconta
unfollow**, e já houve um episódio em que o painel anunciou "+1,81%/mês numa
janela em que a conta PERDEU 205 seguidores".

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Importar o módulo | `cd collector && uv run python -c "import collect"` | exit 0 |
| Teste deste plano | `cd collector && uv run test_growth_series.py` | imprime, exit 0 |
| Ver o payload atual | `python3 -c "import json;print(json.load(open('web/data/dashboard.json'))['growth']['novos_brutos_por_janela'])"` | o dict com os repetidos |
| Suíte | `cd collector && for f in test_*.py; do uv run $f >/dev/null \|\| echo "FALHOU $f"; done` | nada |

## Escopo

**Em escopo**:
- `collector/collect.py` — o cálculo
- `collector/test_growth_series.py` — acrescentar casos (o arquivo já existe)
- `web/app-organico.js` — desenhar "—" quando vier `null`

**Fora de escopo**:
- `collector/ig_api.py` e a coleta em si. A série ser curta não é defeito: é a
  retenção da Meta. O defeito é fingir que ela é longa.
- `analyze.WINDOWS` — fonte única das janelas, não mexa (ver o comentário em
  `collect.py:397-398`: já houve sumiço de janela por lista escrita à mão).
- `liquido_por_janela` — já está correto.
- Reprocessar `dashboard.json` à mão. O arquivo é regenerado pela coleta.

## Git

- Branch: `advisor/193-janelas-honestas`
- Mensagem: `Plano 193: as janelas de 60d e 90d param de repetir o numero de 30d`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: somar por data, e devolver `None` quando a série não cobre a janela

Em `collector/collect.py`, substitua a linha 405 pelo bloco:

```python
        novos_brutos_por_janela[chave] = _bruto_na_janela(api_gains, dias)
```

E acrescente a função logo acima do bloco (perto de `_liquido_medido`, para
ficarem juntas — elas respondem a mesma pergunta por caminhos diferentes):

```python
def _bruto_na_janela(api_gains: list[dict], dias: int) -> int | None:
    """Novos seguidores BRUTOS na janela, somados POR DATA — nunca por posição na lista.

    Era `sum(gain_vals[-dias:])`. Como `gain_vals` tem só o que a retenção da Meta
    devolveu (30 pontos em 2026-08-06), `[-60:]` e `[-90:]` de uma lista de 30
    devolviam os MESMOS 30 elementos, sem erro e sem aviso: o painel mostrava
    4.780 novos seguidores em 30d, 60d E 90d. Quem trocava o seletor via o mesmo
    número e concluía que a conta tinha parado de crescer.

    Devolve None quando a série é mais curta que a janela pedida. É a mesma convenção
    de _liquido_medido, que já devolve None honestamente — os dois campos moram no
    mesmo card, e um mentir enquanto o outro diz a verdade é pior que os dois calarem.
    """
    if not api_gains:
        return None
    corte = (datetime.now(TZ).date() - timedelta(days=dias)).isoformat()
    datas = [g["date"] for g in api_gains]
    # A série não alcança o início da janela: não há o que somar, e repetir o
    # que existe seria inventar. None -> a tela desenha "—".
    if min(datas) > corte:
        return None
    return sum(g["gain"] for g in api_gains if g["date"] >= corte)
```

> Confirme os nomes reais antes: `api_gains` precisa ser uma lista de dicts com
> `date` (ISO `YYYY-MM-DD`) e `gain`. Verifique com
> `grep -n "api_gains" collector/collect.py | head` e leia de onde ela vem. Se a
> forma for outra, adapte — e diga qual é no relatório final.
> Confirme também que `datetime`, `timedelta` e `TZ` já estão importados no
> arquivo (`grep -n "^from datetime\|^import datetime\|^TZ" collector/collect.py`).
> **Não** use `date.today()`: este repo tem histórico de bug de fuso, e `TZ` é a
> fonte certa.

**Verifique**: `cd collector && uv run python -c "import collect"` → exit 0

### Passo 2: a tela desenha "—" em vez de somar `null`

Em `web/app-organico.js:139-141`, o fallback atual (`?? gr.novos_brutos_30d`)
transformaria o `null` novo de volta no número de 30 dias — reintroduzindo
exatamente o defeito.

```js
  const nbj = gr.novos_brutos_por_janela || {};
  const bruto = nbj[win] ?? gr.novos_brutos_30d;
```

Troque por:

```js
  const nbj = gr.novos_brutos_por_janela || {};
  /* Plano 193: `null` significa "a série não alcança essa janela" e tem de virar "—".
     O fallback antigo (?? novos_brutos_30d) devolvia o número de 30 dias para 60d e
     90d — que É o defeito que este plano conserta. `??` só cai no fallback em
     null/undefined, então ele reintroduziria o problema inteiro. */
  const temBruto = Object.prototype.hasOwnProperty.call(nbj, win) && nbj[win] !== null;
  const bruto = temBruto ? nbj[win] : null;
```

E, onde `bruto` é desenhado, use `nf(bruto)` — que já devolve `'—'` para `null`
(ver `web/app-shared.js:34`). Confira todos os usos com
`grep -n "bruto" web/app-organico.js` e ajuste cada um; se algum fizer conta com
`bruto` (soma, divisão, porcentagem), essa conta precisa ser pulada quando for
`null`, senão vira `NaN` na tela.

**Verifique**: `node --check web/app-organico.js` → exit 0
**Verifique**: `grep -c "novos_brutos_30d" web/app-organico.js` → o número tem de
**cair**; confira com `git diff` que a queda é só neste fallback.

### Passo 3: acrescentar os casos ao teste que já existe

`collector/test_growth_series.py` já cobre este bloco — e **não pegou este bug**.
O motivo está escrito no próprio arquivo: um dos testes refaz o laço do
`collect.py` dentro do teste em vez de chamar a função. Não repita o padrão.

Acrescente casos que chamam `collect._bruto_na_janela` **de verdade**:

| Caso | Esperado |
|---|---|
| série de 30 dias, janela 30 | soma dos 30 |
| série de 30 dias, janela 60 | **`None`** |
| série de 30 dias, janela 90 | **`None`** |
| série de 90 dias, janela 30 | só os últimos 30, **não** os 90 |
| série vazia | `None` |
| série com buraco no meio (dias faltando) | soma só o que existe, não extrapola |
| fronteira: ponto exatamente em `hoje - dias` | **entra** na soma |

Prova por mutação, no fim do arquivo:

```python
# PROVA POR MUTAÇÃO (à mão, fora do CI):
#   troque o corpo de _bruto_na_janela por `return sum(g["gain"] for g in api_gains)`
#   (o defeito antigo, em outra roupa). Os casos "janela 60 -> None" e
#   "serie de 90, janela 30" TÊM de falhar. Se ficarem verdes, o teste não morde.
```

**Verifique**: `cd collector && uv run test_growth_series.py` → imprime, exit 0
**Verifique a mutação**: aplique, confirme a falha, desfaça.

> O gate do CI conta os arquivos `test_*.py`. Como você está **acrescentando a um
> arquivo existente**, o número **não muda** — não mexa nele neste plano.

### Passo 4: conferir o payload depois de uma coleta

Este passo só pode ser feito se houver credencial de Instagram disponível. Se não
houver, **pule e diga isso no relatório** — não invente um `dashboard.json`.

```bash
cd collector && uv run collect.py --no-ai
python3 -c "import json;print(json.load(open('../web/data/dashboard.json'))['growth']['novos_brutos_por_janela'])"
```

**Esperado**: `60d` e `90d` vêm como `None`/`null` enquanto a série tiver 30
pontos, e `7d`/`14d`/`30d` continuam com número.

⚠️ **Antes de rodar**, leia o aviso do `README.md`: *"Não rode `collect.py` no Mac
no mesmo dia em que o CI rodou"* — os dois escrevem `data/history/*.jsonl`, que é
série acumulada e não regenerável. Se o CI já rodou hoje (confira em
`git log --oneline -3` se há um `chore: coleta diária` de hoje), **pule este
passo**.

## Plano de teste

- **Arquivo existente**: `collector/test_growth_series.py` ganha os 7 casos.
- **Por que não um arquivo novo**: o teste do bloco de crescimento já existe; o
  problema dele é ter recalculado a lógica em vez de chamá-la. Consertar ali é
  melhor que deixar um teste fraco ao lado de um bom.
- **Regressão**: a suíte inteira continua passando.

## Critérios de pronto

- [ ] `cd collector && uv run python -c "import collect"` → exit 0
- [ ] `node --check web/app-organico.js` → exit 0
- [ ] `cd collector && uv run test_growth_series.py` → imprime, exit 0
- [ ] A mutação do passo 3 derruba os dois casos (testado e desfeito)
- [ ] **Nenhuma fatia por posição sobrou DENTRO DO LAÇO DE JANELAS.**
      `grep -n "gain_vals\[-" collector/collect.py` → as ocorrências que restam têm
      de ser **apenas** estas duas, e nenhuma delas dentro do `for chave, dias in
      analyze.WINDOWS.items()`:
      ```
      last7 = gain_vals[-7:]
      prev7 = gain_vals[-14:-7]
      ```
      Elas alimentam a tendência semana-contra-semana, já existiam antes deste plano
      e **não sofrem o defeito** (7 e 14 sempre cabem no que a API devolve). Some a
      isso a ocorrência dentro do docstring de `_bruto_na_janela`, que cita
      `sum(gain_vals[-dias:])` como documentação do bug antigo.

      > ⚠️ A primeira versão deste critério pedia `grep -c ... → 0`, o que é
      > **inalcançável**: o próprio docstring que o plano manda colar contém a
      > string, e as duas linhas de `last7`/`prev7` são legítimas. Um executor
      > honesto reportou a divergência em vez de apagar a explicação para o número
      > fechar — que é exatamente o que este repositório já registrou doze vezes.
      > **Não apague comentário para zerar grep.**
- [ ] `ls collector/test_*.py | wc -l` → **o mesmo número de antes** (nenhum arquivo novo)
- [ ] Suíte inteira sem "FALHOU"
- [ ] Linha do 193 atualizada em `plans/README.md`

## Condições de PARADA

- `api_gains` não tiver a forma `[{date, gain}]`.
- `TZ` não existir em `collect.py`. Não substitua por `date.today()` — a base tem
  histórico de bug de fuso (ver `web/inc/clientes_db.php:44-59`). Pare e reporte.
- Algum consumidor de `novos_brutos_por_janela` fizer aritmética direta com o
  valor e passar a produzir `NaN`. Rode
  `grep -rn "novos_brutos" web/ collector/` e confira **todos** antes de fechar.
- O teste passar com a mutação aplicada.

## Notas de manutenção

- **O que revisar no PR**: que o fallback `?? gr.novos_brutos_30d` sumiu do front.
  Ele é a forma mais fácil de o bug voltar — e voltaria silencioso.
- **Por que `None` e não 0**: zero é uma medição ("ninguém seguiu"); `None` é a
  ausência dela. O card de seguidores já distingue os dois no campo líquido, e
  misturá-los foi o que produziu o episódio do "+1,81%/mês" numa janela negativa.
- **Se a série crescer**: quando os snapshots diários próprios passarem de 60 e 90
  dias, as janelas voltam a ter número sozinhas. Nenhuma mudança de código será
  necessária — é o comportamento certo.
