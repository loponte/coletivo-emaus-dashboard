# Plano 191: Coleta degradada para de apagar medição boa

> **Instruções para o executor**: siga o plano passo a passo. Rode TODOS os
> comandos de verificação e confirme o resultado esperado antes de avançar. Se
> acontecer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Checagem de deriva (rode primeiro)**:
> `git diff --stat 28dc3f3..HEAD -- collector/collect.py collector/ig_api.py`
> Divergência com os trechos de "Estado atual" = condição de PARADA.

## Status

- **Prioridade**: P0
- **Esforço**: M
- **Risco**: LOW — a mudança só impede perda; nenhum caminho novo de escrita
- **Depende de**: nenhum. **Execute ANTES do plano 192** (aquele faz o histórico
  ser commitado sempre; este garante que o que se commita não é uma regressão).
- **Categoria**: bug
- **Planejado em**: commit `28dc3f3`, 2026-08-06

## Por que isso importa

`data/history/*.jsonl` é o único dado deste repositório que **não dá para
recoletar** — a API do Instagram não devolve retroativo. O `_upsert_daily` já foi
endurecido uma vez (plano 179, escrita atômica) justamente por isso.

Só que ele ainda tem um buraco: **um registro degradado sobrescreve um registro
completo do mesmo dia, sem aviso.**

Medido em `data/history/account_reach.jsonl` (2026-08-06):

| Formato do registro | Quantos |
|---|---|
| completo — `day`, `days_28`, `views_day`, `week` | **6** |
| degradado — só `day`, `views_day` | **24** |

**80% da série de alcance está pela metade** e nada no arquivo diz isso. A causa
é `ig_api.get_safe()`: qualquer `IGError` (inclusive esgotar as 4 tentativas de
rate-limit) vira `None`, e `account_reach()` monta o dicionário só com as chaves
que voltaram. O `collect.py` grava o que veio, sem checar completude.

O agravante é o `_upsert_daily`: ele **remove** o registro do dia e insere o novo.
Um segundo run no mesmo dia — `workflow_dispatch` de retry, ou alguém rodando a
coleta à mão — que pegue rate-limit **troca um registro completo por um
degradado**, em dado irrecuperável.

O repo já aprendeu essa lição uma vez: o plano 178
(`collector/test_rede_nao_vira_zero.py`) aplicou exatamente esse cuidado em
`loja_api`/`ads_api`. O caminho do Instagram — o único **não regenerável** —
ficou de fora.

## Estado atual

### O upsert que troca sem comparar — `collector/collect.py:104-117`

```python
    existing = [r for r in _read_jsonl(path) if r.get("date") != record["date"]]
    existing.append(record)
    existing.sort(key=lambda r: r.get("date", ""))
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        for r in existing:
            if "_raw" in r and len(r) == 1:
                f.write(r["_raw"] + "\n")
            else:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
```

A primeira linha é o defeito: descarta o registro do dia **antes** de olhar o que
o novo traz.

### Quem chama — `collector/collect.py:122-152`

```python
def snapshot_profile() -> dict:
    print("· perfil...")
    p = ig_api.profile()
    _upsert_daily(HISTORY / "followers.jsonl", {
        "date": _today(),
        "followers": p.get("followers_count"),
        ...

def snapshot_account_reach() -> dict:
    print("· alcance da conta...")
    ar = ig_api.account_reach()
    _upsert_daily(HISTORY / "account_reach.jsonl", {"date": _today(), **ar})
    return ar
```

Repare no `**ar`: se `ar` vier com 2 chaves em vez de 4, grava com 2 e ninguém
percebe.

### A convenção de escrita atômica que já existe — mesma função, linhas 95-102

O docstring de `_upsert_daily` já explica por que este arquivo merece cuidado
especial:

> Escrita ATÔMICA (plano 179): `data/history/*.jsonl` é o único dado do repo que
> NÃO dá para recoletar — a API do Instagram não devolve retroativo e o git é a
> única cópia fora do disco.

Este plano estende a mesma proteção do *arquivo* para o *conteúdo*.

## Comandos que você vai precisar

| Para quê | Comando | Esperado |
|---|---|---|
| Rodar um teste | `cd collector && uv run test_history_atomico.py` | imprime OK, exit 0 |
| Teste novo | `cd collector && uv run test_snapshot_degradado.py` | imprime OK, exit 0 |
| Suíte inteira | `cd collector && for f in test_*.py; do uv run $f >/dev/null || echo "FALHOU $f"; done` | nenhum "FALHOU" |
| Contar testes (gate do CI) | `ls collector/test_*.py \| wc -l` | **20** depois deste plano |

## Escopo

**Em escopo**:
- `collector/collect.py` — `_upsert_daily` e as 4 funções `snapshot_*`
- `collector/test_snapshot_degradado.py` — criar
- `.github/workflows/testes.yml` — **atualizar o número 19 para 20**

**Fora de escopo**:
- `collector/ig_api.py`. Fazer `get_safe` levantar exceção em vez de devolver
  `None` derrubaria a coleta inteira em dia de rate-limit — trocaria perda
  parcial por perda total. A proteção certa é no lado da escrita.
- `web/` — nada de front neste plano.
- A reconstrução retroativa dos 24 registros degradados. Não é possível (a API
  não devolve), e é exatamente por isso que o plano existe.

## Git

- Branch: `advisor/191-upsert-nao-regride`
- Mensagem: `Plano 191: coleta degradada para de apagar medicao boa`
- **Não** faça push nem abra PR sem instrução do operador.

## Passos

### Passo 1: o upsert passa a fundir, não substituir

Em `collector/collect.py`, substitua a primeira linha do corpo de `_upsert_daily`
(linha 104) pelo bloco abaixo, mantendo todo o resto da função intacto:

```python
    anterior = next((r for r in _read_jsonl(path) if r.get("date") == record["date"]), None)
    if anterior:
        record = _funde_registro(anterior, record)
    existing = [r for r in _read_jsonl(path) if r.get("date") != record["date"]]
```

E acrescente a função de fusão logo acima de `_upsert_daily`:

```python
def _funde_registro(anterior: dict, novo: dict) -> dict:
    """Funde o registro do dia com o que já estava lá, SEM NUNCA perder chave medida.

    Existe porque `ig_api.get_safe()` devolve None em qualquer IGError (inclusive
    depois de esgotar as 4 tentativas de rate-limit), e as funções snapshot_* montam o
    dicionário só com as chaves que voltaram. Medido em 2026-08-06: 24 dos 30 registros
    de account_reach.jsonl tinham apenas ('day','views_day') no lugar das quatro chaves.

    Sem esta fusão, um SEGUNDO run no mesmo dia (retry manual, workflow_dispatch) que
    pegasse rate-limit trocava um registro COMPLETO por um degradado — em dado que a API
    não devolve retroativo. O plano 178 aplicou esta mesma lição em loja_api/ads_api; o
    caminho do Instagram, o único não regenerável, tinha ficado de fora.

    Regra: valor não-nulo do NOVO vence (medição fresca é melhor); chave ausente ou
    nula no novo PRESERVA a do anterior. Ausente nunca apaga — é a mesma distinção
    entre "ausente" e "vazio" que o webhook de pedido faz em web/inc/clientes_db.php:335.
    """
    fundido = dict(anterior)
    for k, v in novo.items():
        if v is not None:
            fundido[k] = v
    return fundido
```

**Verifique**: `cd collector && uv run test_history_atomico.py` → passa (os testes
que já existem para esta função não podem quebrar)

### Passo 2: marcar o registro incompleto

Ainda em `collect.py`, em `snapshot_account_reach()` (linha ~140), acrescente a
marca de degradação:

```python
def snapshot_account_reach() -> dict:
    print("· alcance da conta...")
    ar = ig_api.account_reach()
    /* mantenha o nome exato das chaves que account_reach() devolve quando tudo dá certo */
    esperadas = {"day", "week", "days_28", "views_day"}
    faltando = sorted(esperadas - {k for k, v in ar.items() if v is not None})
    reg = {"date": _today(), **ar}
    if faltando:
        # Sem esta marca, "não medido" e "zero" ficam indistinguíveis no arquivo —
        # e foi assim que 24 registros pela metade passaram meses sem ninguém notar.
        reg["_incompleto"] = faltando
        print(f"  ⚠ alcance incompleto: faltou {', '.join(faltando)}")
    _upsert_daily(HISTORY / "account_reach.jsonl", reg)
    return ar
```

> ⚠️ O comentário acima usa `/* */`, que **não é sintaxe Python**. Ao escrever o
> código de verdade, use `#`. Este é um teste de atenção: se você copiar
> literalmente, `uv run` vai falhar na hora — e é para falhar.

Confirme antes as chaves que `ig_api.account_reach()` devolve:

```bash
grep -n "def account_reach" -A 25 collector/ig_api.py
```

Se elas não forem exatamente `day`, `week`, `days_28`, `views_day`, use as reais —
e diga quais no relatório final.

**Verifique**: `cd collector && uv run python -c "import collect"` → exit 0

### Passo 3: escrever o teste

Crie `collector/test_snapshot_degradado.py`. Ele precisa **executar o código de
produção**, não reimplementar a lógica de fusão — este repo já teve o problema de
teste-que-espelha-produção duas vezes (planos 177 e 182).

Estrutura:

```python
"""Prova que uma coleta degradada NÃO apaga uma medição boa do mesmo dia (plano 191).

Não recria a lógica de fusão: chama collect._upsert_daily de verdade, apontando
collect.HISTORY para um tmpdir. Se este teste passar com _funde_registro removida,
ele não está testando nada — ver a mutação descrita no fim do arquivo.
"""
```

Casos obrigatórios:

| Caso | Esperado |
|---|---|
| grava completo, depois degradado (mesma data) | o arquivo mantém as 4 chaves |
| grava degradado, depois completo | as 4 chaves, com os valores do completo |
| valor **novo não-nulo** sobre valor antigo não-nulo | vence o novo |
| chave com valor `None` no novo | preserva a do anterior |
| datas diferentes | continuam sendo duas linhas, nenhuma fundida |
| `_incompleto` presente quando falta chave | lista as chaves faltantes |
| `_incompleto` **ausente** quando tudo veio | não polui registro bom |

O teste precisa **imprimir** algo ao final (o CI exige saída não-vazia — ver
`.github/workflows/testes.yml:64-71`, plano 177) e chamar as funções de teste no
`if __name__ == "__main__":` (arquivo que só define `def test_*` sai 0 sem
executar nada).

Prova por mutação, no fim do arquivo:

```python
# PROVA POR MUTAÇÃO (à mão, fora do CI):
#   em collect.py, troque o corpo de _funde_registro por `return novo`.
#   O caso "grava completo, depois degradado" TEM de falhar.
# Se ficar verde, o teste está afirmando o que ele mesmo calculou, não o que o código faz.
```

**Verifique**: `cd collector && uv run test_snapshot_degradado.py` → imprime e sai 0
**Verifique a mutação**: aplique, confirme a falha, desfaça.

### Passo 4: atualizar o gate do CI (obrigatório)

`.github/workflows/testes.yml:55-59` exige **exatamente** 19 arquivos
`collector/test_*.py`. Você acabou de criar o 20º — sem esta mudança o CI fica
vermelho:

```yaml
          if [ "$count" -ne 20 ]; then
            echo "::error::esperava exatamente 20 arquivos de teste (test_*.py), achou $count"
            exit 1
          fi
```

E o nome do step, logo acima, diz "Rodar os 19 testes" — atualize para 20. O
próprio README do plano 183 registra que esse texto já ficou defasado uma vez.

**Verifique**: `ls collector/test_*.py | wc -l` → `20`
**Verifique**: `grep -c "ne 20" .github/workflows/testes.yml` → `1`
**Verifique**: `grep -c "19 testes\|os 19\|ne 19" .github/workflows/testes.yml` → `0`

## Plano de teste

- **Arquivo novo**: `collector/test_snapshot_degradado.py`, com os 7 casos do passo 3.
- **Padrão a seguir**: `collector/test_history_atomico.py` (mesma função sob teste,
  mesma técnica de tmpdir) e `collector/test_rede_nao_vira_zero.py` (o teste do
  plano 178, que é a versão desta mesma lição para `loja_api`/`ads_api` — leia-o
  antes de escrever).
- **Regressão**: `test_history_atomico.py` continua passando; a escrita atômica
  do plano 179 não pode ser afetada.

## Critérios de pronto

- [ ] `cd collector && uv run test_snapshot_degradado.py` → imprime, sai 0
- [ ] `cd collector && uv run test_history_atomico.py` → continua passando
- [ ] A mutação do passo 3 derruba o caso do degradado (testado e desfeito)
- [ ] `ls collector/test_*.py | wc -l` → 20
- [ ] `grep -c "ne 20" .github/workflows/testes.yml` → 1, e nenhuma menção a 19
- [ ] Suíte inteira passa: `cd collector && for f in test_*.py; do uv run $f >/dev/null || echo "FALHOU $f"; done` → nada
- [ ] `git status` não mostra alteração em `data/history/` (o plano mexe no
      código, **não** nos dados)
- [ ] Linha do 191 atualizada em `plans/README.md`

## Condições de PARADA

- Você editar, mover ou "consertar" qualquer arquivo em `data/history/`. Eles são
  a série histórica; este plano muda o **código** que escreve neles.
- As chaves de `ig_api.account_reach()` não forem as quatro do passo 2.
- `test_history_atomico.py` quebrar. A fusão não pode alterar a semântica de
  escrita atômica do plano 179.
- O teste passar com a mutação aplicada.

## Notas de manutenção

- **O que revisar no PR**: que `_funde_registro` preserva chave ausente e deixa
  valor não-nulo novo vencer — inverter isso congelaria a série no primeiro valor
  medido, que é pior que o defeito atual.
- **Os 24 registros já degradados**: continuam degradados. Não há como
  reconstruí-los; a partir deste plano eles param de piorar e, se um dia um run
  completo cair no mesmo dia, ele completa em vez de substituir.
- **O que observar depois**: a linha `⚠ alcance incompleto` no log do
  `coleta-diaria.yml`. Se aparecer todo dia, o problema é rate-limit sistemático
  na coleta do Instagram e vira plano próprio — a fusão só impede a perda, não
  resolve a causa.
- **Vale para os quatro `snapshot_*`?** Este plano marca só
  `snapshot_account_reach`, que é onde a degradação foi medida. `_funde_registro`
  protege todos os quatro. Se `demographics` ou `stories` mostrarem o mesmo
  padrão, a marca `_incompleto` se estende do mesmo jeito.
