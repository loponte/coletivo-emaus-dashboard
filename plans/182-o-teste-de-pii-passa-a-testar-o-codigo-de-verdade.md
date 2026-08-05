# Plan 182: o teste de PII do catálogo passa a testar o código de verdade

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat a295f1a..HEAD -- collector/collect.py collector/test_loja_catalogo.py`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: **P1**
- **Effort**: S
- **Risk**: BAIXO — extrai um dicionário para uma função pura; nenhum valor muda
- **Depends on**: **177** (que faz o teste executar). Sem ele este plano não tem efeito.
- **Category**: tests (guarda de PII)
- **Planned at**: commit `a295f1a`, 2026-08-05

## Why this matters

Este plano existe porque a mutação do plano 177 **encontrou um defeito que a
auditoria não tinha visto**: `test_loja_catalogo.py` não testa o código de produção.
Ele testa uma cópia de si mesmo.

O arquivo define uma função local `_emitir()` cujo próprio docstring admite o que
ela é — *"Espelha o bloco de emissão do run_loja"*. Espelhar não é chamar. A
seleção de campos que o teste afirma guardar (só `produtos_index` + `estoque`, sem
PII) está escrita **dentro do arquivo de teste**. O código real, em
`collector/collect.py`, tem a sua própria cópia da mesma seleção.

São dois lugares independentes. Provado por mutação: acrescentando
`"clientes": body.get("clientes", [])` ao dicionário **real** de `collect.py`, o
teste continuou verde e imprimiu `OK test_loja_catalogo`.

O que está em jogo não é acessório. O `loja_catalogo.json` é lido pelo **bot de
WhatsApp**. O comentário do código explica: o `loja.json` inteiro carrega nome,
e-mail e CEP de cliente, e o enxuto existe para que essa PII não chegue ao bot. A
guarda contra esse vazamento é este teste — e ele é estruturalmente incapaz de
detectar uma regressão.

Pior: como o teste *parece* cobrir o caso (tem asserções detalhadas contra
`nome_completo`, `cliente_nome`, `@y.com`), ele produz confiança sem lastro. É a
mesma classe de defeito do plano 177, um nível abaixo: lá o teste não executava;
aqui ele executa, passa, e não protege nada.

## Current state

### O código REAL (`collector/collect.py:576-581`)

Dentro de `run_loja`, logo após escrever o `loja.json` completo:

```python
        _write_json(LOJA_JSON, out)
        # O bot de WhatsApp lê SÓ produtos_index+estoque; o loja.json inteiro carrega
        # PII de cliente (nome/email/CEP) que o bot não usa e não deve ter no heap.
        # Este enxuto é PII-free POR CONSTRUÇÃO: só derivado de catálogo/estoque. (142)
        _write_json(LOJA_CATALOGO_JSON, {
            "generated_at": out["generated_at"],
            "status": "ok",
            "produtos_index": body.get("produtos_index", []),
            "estoque": body.get("estoque", {}),
        })
```

`out` é montado logo acima (linhas 565-571) e contém `**body` — ou seja, **todas**
as chaves do body, incluindo as de PII. `body` é o dicionário completo.

### A cópia no teste (`collector/test_loja_catalogo.py:11-20`)

```python
def _emitir(body, tmp):
    """Espelha o bloco de emissão do run_loja: só produtos_index+estoque."""
    out = {"generated_at": "2026-01-01T00:00:00-03:00", "status": "ok",
           "account": {"x": 1}, **body, "ai": None}
    collect._write_json(tmp / "loja_catalogo.json", {
        "generated_at": out["generated_at"], "status": "ok",
        "produtos_index": body.get("produtos_index", []),
        "estoque": body.get("estoque", {}),
    })
    return json.loads((tmp / "loja_catalogo.json").read_text())
```

`collect._write_json` é um writer genérico — grava o dicionário que receber, sem
filtro nenhum. Toda a lógica que o teste verifica está nas 5 linhas acima dela.

### O exemplar de teste do repo

`collector/test_ai_preserva.py` — funções `def test_*` **e** um bloco
`if __name__ == "__main__":` que as chama. O CI roda `uv run <arquivo>`, que só
executa o topo do módulo; sem esse bloco nada roda. Mantenha a forma.

## Files in scope

- `collector/collect.py` — **só** extrair o dicionário para uma função; nenhuma
  mudança de valor
- `collector/test_loja_catalogo.py` — passar a chamar a função real

## Files explicitly OUT of scope

- **`_write_json`** — o writer genérico está certo como está. O problema não é ele.
- **O `loja.json` completo e o `out`** — o completo *deve* ter PII; é o enxuto que
  não pode. Não filtre o `out`.
- `.github/workflows/testes.yml` — este plano **não** cria arquivo de teste novo,
  então a guarda de contagem não muda. Não toque nela.
- Os outros testes do `collector/`.
- Qualquer coisa que some dinheiro.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Sintaxe | `cd collector && uv run python -c "import collect"` | exit 0 |
| O teste | `cd collector && uv run test_loja_catalogo.py` | imprime `OK`, exit 0 |
| Suíte | ver Step 4 | nenhum `FALHOU` |

## Steps

### Step 1: extrair a seleção para uma função pura

Em `collector/collect.py`, **acima** de `run_loja` (junto das outras helpers de
módulo), crie:

```python
def catalogo_enxuto(body: dict, generated_at: str) -> dict:
    """O catálogo que o bot de WhatsApp lê. PII-free POR CONSTRUÇÃO (142).

    Função separada de propósito (plano 182): esta seleção de campos É a guarda
    contra vazar nome/e-mail/CEP de cliente para o bot, e antes ela vivia inline
    dentro de run_loja — o teste que dizia protegê-la mantinha uma CÓPIA da regra
    e nunca exercitava esta. Mutar o dicionário real deixava o teste verde.
    Quem mexer aqui muda a regra de verdade, e test_loja_catalogo.py acusa.

    Só acrescente chave aqui depois de responder: este campo pode carregar dado
    de pessoa? Em caso de dúvida, não acrescente.
    """
    return {
        "generated_at": generated_at,
        "status": "ok",
        "produtos_index": body.get("produtos_index", []),
        "estoque": body.get("estoque", {}),
    }
```

E, no ponto de uso (linha ~576), troque o dicionário inline pela chamada:

```python
        _write_json(LOJA_CATALOGO_JSON, catalogo_enxuto(body, out["generated_at"]))
```

⚠️ **Não mude nenhum valor.** As chaves, os defaults (`[]` e `{}`) e a origem
(`body`, não `out`) ficam idênticos. Este passo é puro remanejamento.

**Verify**:

```bash
cd collector
uv run python -c "import collect; print(collect.catalogo_enxuto({'produtos_index':[1],'estoque':{'a':1},'clientes':[{'nome':'X'}]}, 'T'))"
```

**Esperado**: `{'generated_at': 'T', 'status': 'ok', 'produtos_index': [1], 'estoque': {'a': 1}}` — **sem** a chave `clientes`.

```bash
grep -c 'def catalogo_enxuto' collect.py                    # esperado: 1
grep -c 'catalogo_enxuto(body' collect.py                   # esperado: 1
grep -c '"produtos_index": body.get' collect.py             # esperado: 1  (só dentro da função)
```

⚠️ O último confirma que **não sobrou** uma segunda cópia inline.

### Step 2: o teste passa a chamar a função real

Em `collector/test_loja_catalogo.py`, **apague `_emitir()`** e faça o teste chamar
`collect.catalogo_enxuto` diretamente. O corpo do `test_catalogo_nao_tem_pii` e
**todas as suas asserções ficam iguais** — só muda de onde vem o `cat`:

```python
    cat = collect.catalogo_enxuto(body, "2026-01-01T00:00:00-03:00")
```

Não é mais preciso escrever em disco nem usar `tempfile` para este teste — a
função é pura. Remova os imports que ficarem sem uso (`tempfile`, `pathlib`, e
`json` **só se** não for mais usado; ele ainda é, na linha do `json.dumps(cat)`).

Atualize o docstring do arquivo, acrescentando ao que já está lá:

```python
"""O catálogo enxuto que o bot lê não pode conter PII de cliente (Plano 142).

Este teste chama `collect.catalogo_enxuto` — a função REAL de produção. Até o
plano 182 ele mantinha uma cópia local da regra (`_emitir`, "espelha o bloco de
emissão") e por isso passava verde mesmo com o código real vazando PII: a mutação
que acrescentava `clientes` ao dicionário de run_loja não o derrubava. Se você
sentir vontade de recriar um helper que "espelha" produção aqui, não faça — chame
o original.

Sem o bloco __main__ no fim, o CI (`uv run <arquivo>`) não executa asserção
nenhuma — foi o estado de 4 dos 15 testes da suíte (plano 177)."""
```

**Verify**:

```bash
cd collector
grep -c '_emitir' test_loja_catalogo.py                     # esperado: 0
grep -c 'collect.catalogo_enxuto' test_loja_catalogo.py     # esperado: 1
grep -c '__main__' test_loja_catalogo.py                    # esperado: 1
uv run test_loja_catalogo.py
```

**Esperado**: imprime `OK test_loja_catalogo`, exit 0.

### Step 3: PROVAR por mutação — este é o passo que dá sentido ao plano

Quebre a função **real** e confirme que o teste agora fica vermelho. É exatamente
a mutação que o plano 177 rodou e que o teste antigo **não** pegou.

```bash
cd collector
cp collect.py "$TMPDIR/collect.py.bak"
# edite collect.py: dentro de catalogo_enxuto, acrescente ao dict retornado:
#     "clientes": body.get("clientes", []),
uv run test_loja_catalogo.py && echo "PROBLEMA: passou mesmo vazando" || echo "ok: pegou a mutacao"
cp "$TMPDIR/collect.py.bak" collect.py
uv run test_loja_catalogo.py && echo "restaurado e verde"
git status --short   # TEM que estar limpo
```

**Esperado**: `ok: pegou a mutacao`, depois `restaurado e verde`, `git status` limpo.

**STOP condition**: se o teste passar **verde** com a mutação, a extração não
surtiu efeito — pare e reporte. Não relaxe nem reescreva as asserções.

**Cole no relatório**: a saída da mutação e a da restauração. É a prova deste plano.

⚠️ Faça o backup **fora do repositório** (`$TMPDIR`), não em `/tmp/collect.py.bak`
se outro processo puder colidir, e **nunca** dentro de `collector/`.

### Step 4: a suíte inteira continua verde

Escreva um `.sh` fora do repositório (o sandbox recusa laços inline) que rode:

```bash
cd collector
for f in test_*.py; do uv run "$f" >/dev/null 2>&1 || echo "FALHOU $f"; done
echo "fim"
```

**Esperado**: nenhum `FALHOU`.

⚠️ Se algum teste JÁ estava falhando antes da sua mudança, diga isso no relatório e
**não** conserte — é outro plano.

## Test plan

Não há teste novo: o plano conserta um teste existente. A prova é a **mutação do
Step 3** — e ela é o critério que separa este plano de um remanejamento cosmético.

## Done criteria

```bash
cd collector
uv run python -c "import collect" && echo "import ok"
test $(grep -c 'def catalogo_enxuto' collect.py) -eq 1 && echo "ok: funcao existe"
test $(grep -c '"produtos_index": body.get' collect.py) -eq 1 && echo "ok: uma unica copia da regra"
test $(grep -c '_emitir' test_loja_catalogo.py) -eq 0 && echo "ok: a copia do teste morreu"
test $(grep -c 'collect.catalogo_enxuto' test_loja_catalogo.py) -eq 1 && echo "ok: o teste chama o real"
test $(grep -c '__main__' test_loja_catalogo.py) -eq 1 && echo "ok: o teste executa"
uv run test_loja_catalogo.py && echo "ok: passa"
test $(ls test_*.py | wc -l | tr -d ' ') -eq 16 && echo "ok: contagem da suite inalterada"
git status --short
```

Mais a mutação do Step 3, citada no relatório.

## STOP conditions

Pare e reporte se:

- O teste ficar **verde** com a mutação do Step 3.
- Você precisar mudar alguma asserção do teste para ele passar.
- O número de arquivos `test_*.py` mudar (deve continuar 16).
- Algum teste que passava antes passar a falhar.
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: um teste que *espelha* a lógica de produção não
  testa nada — testa a si mesmo. Quando a regra é a guarda (aqui, a seleção de
  campos que impede PII de vazar), ela tem que morar em **um** lugar, e o teste tem
  que chamar esse lugar. Se um teste deste repo definir um helper cujo docstring
  diga "espelha", "replica" ou "igual ao de X", é candidato ao mesmo defeito.
- **Como isto foi descoberto**: pela mutação exigida no Step 4 do plano 177. Fazer o
  teste *executar* não prova que ele afirma algo — só a mutação prova. Vale repetir
  o exercício em qualquer teste que nunca tenha sido mutado.
- **Outros candidatos a auditar** (não verificados, ficam como pista): qualquer
  outro ponto onde um JSON público é montado inline dentro de uma função grande.
  `_emit_vendas_por_sku()` monta o `vendas_por_sku.json`, que também vai para o bot
  e também não pode ter PII — vale a mesma pergunta.
- Quem revisar deve exigir a saída da mutação. Sem ela, o plano é remanejamento de
  código com aparência de conserto.
