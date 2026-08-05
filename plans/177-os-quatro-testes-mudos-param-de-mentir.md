# Plan 177: os quatro testes que passam sem testar nada param de mentir

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat f49441b..HEAD -- collector/test_segredos.py collector/test_retry.py collector/test_loja_catalogo.py collector/test_vendas_por_sku.py collector/test_ai_preserva.py .github/workflows/testes.yml`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: BAIXO — só faz teste existente executar; **mas pode revelar que ele já falhava**
- **Depends on**: nenhum
- **Category**: tests
- **Planned at**: commit `f49441b`, 2026-08-05

## Why this matters

O CI roda os testes com `uv run test_x.py`. Isso executa o **topo do módulo**. Um
arquivo que só *define* funções `def test_*()` e nunca as chama sai com **código 0
sem executar uma única asserção**.

Quatro dos quinze testes estão exatamente nesse estado:

| arquivo | funções `def test_*` | tem `__main__`? | executa? |
|---|---|---|---|
| `collector/test_segredos.py` | 5 | não | **não** |
| `collector/test_retry.py` | 2 | não | **não** |
| `collector/test_loja_catalogo.py` | 1 | não | **não** |
| `collector/test_vendas_por_sku.py` | 1 (com fixtures do pytest) | não | **não** |

São **27% da suíte**, e o CI reporta "15/15 passaram". A frase é verdadeira sobre
processos que saíram zero e falsa sobre verificação.

O que esses quatro dizem guardar não é acessório:

- **`test_segredos.py`** — o mascaramento de token nos logs. Se quebrar, credencial
  aparece em log de CI, que é público para quem tem acesso ao repositório.
- **`test_retry.py`** — o teto do backoff. É a guarda do incidente que produziu um
  run de horas.
- **`test_loja_catalogo.py`** — que PII de cliente **não** entre no JSON do catálogo
  que vai para o bot.
- **`test_vendas_por_sku.py`** — a janela e o critério de cancelado do arquivo que
  alimenta o "mais vendidos" do bot.

Cada um desses é o tipo de coisa que só se descobre quebrada depois do estrago.

Um detalhe agrava: `test_vendas_por_sku.py` usa fixtures do **pytest**
(`monkeypatch`, `tmp_path`), e o repositório **não usa pytest** — não está em
`pyproject.toml` e o CI chama `uv run <arquivo>`. Mesmo com um `__main__`, ele não
roda sem reescrever as fixtures.

## Current state

### O exemplar que FUNCIONA: `collector/test_ai_preserva.py`

É o modelo do repo. Sete funções `def test_*` e, na linha 117:

```python
if __name__ == "__main__":
```

seguido das chamadas. **É esta estrutura que os quatro precisam.** Abra o arquivo e
copie a forma exata do bloco final antes de escrever qualquer coisa.

### `collector/test_segredos.py` — 5 funções órfãs

```
5:def test_mascara_query_string():
10:def test_mascara_multiplas_credenciais():
14:def test_mascara_bearer():
18:def test_nao_mexe_no_resto():
23:def test_aceita_excecao_como_entrada():
```

Nenhum `if __name__`, nenhuma chamada no topo.

### `collector/test_retry.py` — 2 funções órfãs

```
7:def test_todas_tentativas_de_rede_falham_devolve_erro_nomeado():
15:def test_backoff_tem_teto():
```

### `collector/test_loja_catalogo.py` — 1 função órfã

Uma `def test_*`, sem `__main__`.

### `collector/test_vendas_por_sku.py` — fixtures de pytest

```python
import json, sqlite3, tempfile, pathlib
import collect

def _mk_db(d):
    ...

def test_janela_e_cancelado(monkeypatch, tmp_path):
    db = _mk_db(tmp_path)
    monkeypatch.setattr(clientes_db, "DB_PATH", str(db))
    out = tmp_path / "vendas_por_sku.json"
    monkeypatch.setattr(collect, "VENDAS_POR_SKU_JSON", out)
```

`monkeypatch` e `tmp_path` só existem sob pytest.

### `.github/workflows/testes.yml` — como o CI roda e conta

```bash
            shopt -s nullglob
            files=(test_*.py)
            count=${#files[@]}
            # Guarda contra glob vazio (passaria verde por engano) E contra
            # crescimento silencioso da suíte: o número 15 é fixado de propósito.
            if [ "$count" -ne 15 ]; then
              echo "::error::esperava exatamente 15 arquivos de teste (test_*.py), achou $count"
              exit 1
            fi

            pass=0
            failed=()
            for f in "${files[@]}"; do
              echo "::group::$f"
              if uv run "$f"; then
                pass=$((pass + 1))
              else
                failed+=("$f")
              fi
              echo "::endgroup::"
            done
```

O laço trata "saiu 0" como "passou". Não há como ele distinguir um teste que rodou
de um que só carregou.

## Files in scope

- `collector/test_segredos.py`
- `collector/test_retry.py`
- `collector/test_loja_catalogo.py`
- `collector/test_vendas_por_sku.py`
- `.github/workflows/testes.yml` — só o Step 5 (guarda nova)

## Files explicitly OUT of scope

- **O código que esses testes exercitam** (`collector/segredos.py`,
  `loja_api.py`, `loja_analyze.py`, `collect.py`, `clientes_db.py`). Se um teste
  passar a rodar e **falhar**, isso é achado para o relatório — **não** conserte o
  código de produção neste plano. Ver STOP conditions.
- Os outros 11 testes. Eles executam (asserções no topo do módulo ou `__main__`
  próprio). Não os "padronize".
- `collector/pyproject.toml` — **não acrescente pytest**. O repo escolheu
  `uv run <arquivo>` como convenção e o CI depende disso.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Rodar um teste | `cd collector && uv run test_segredos.py` | exit 0 e saída visível |
| Rodar a suíte | `cd collector && for f in test_*.py; do uv run "$f" \|\| echo "FALHOU $f"; done` | nenhum FALHOU |
| YAML válido | `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/testes.yml'))"` | exit 0 |

## Steps

### Step 1: medir o estrago antes de consertar

Prove, para os quatro, que hoje eles não executam nada:

```bash
cd collector
for f in test_segredos.py test_retry.py test_loja_catalogo.py test_vendas_por_sku.py; do
  echo "--- $f ---"
  uv run "$f"; echo "rc=$?"
done
```

**Esperado hoje**: os quatro saem `rc=0` **sem imprimir resultado de teste nenhum**.
**Cole esta saída no relatório** — é a linha de base que prova o defeito.

### Step 2: os três diretos ganham o bloco que os executa

Para `test_segredos.py`, `test_retry.py` e `test_loja_catalogo.py`, acrescente ao
final do arquivo o bloco no formato de `test_ai_preserva.py`, chamando **todas** as
funções `def test_*` do arquivo:

```python
if __name__ == "__main__":
    test_mascara_query_string()
    test_mascara_multiplas_credenciais()
    test_mascara_bearer()
    test_nao_mexe_no_resto()
    test_aceita_excecao_como_entrada()
    print("OK test_segredos")
```

(adapte os nomes a cada arquivo — **confira com `grep '^def test_' <arquivo>` que
não sobrou nenhuma de fora**).

E acrescente no topo de cada um, logo abaixo do docstring existente (ou criando um):

```python
# Sem este bloco __main__ o arquivo saía com código 0 SEM executar asserção nenhuma:
# o CI roda `uv run <arquivo>`, que só executa o topo do módulo. Ficou assim por
# 4 dos 15 testes da suíte, e o job reportava "15/15 passaram" (plano 177).
```

**Verify, por arquivo**:

```bash
cd collector
for f in test_segredos.py test_retry.py test_loja_catalogo.py; do
  n_def=$(grep -c '^def test_' "$f")
  n_call=$(sed -n '/^if __name__/,$p' "$f" | grep -cE '^\s+test_[a-z_]+\(\)')
  echo "$f: def=$n_def chamadas=$n_call $([ "$n_def" = "$n_call" ] && echo OK || echo DIVERGE)"
  uv run "$f" && echo "  rodou ok"
done
```

**Esperado**: `def == chamadas` nos três, e os três imprimindo `OK ...`.

### Step 3: `test_vendas_por_sku.py` perde as fixtures de pytest

Este exige reescrita, não só o bloco final. Troque as fixtures por equivalentes da
biblioteca padrão, mantendo **exatamente** o que o teste afirma hoje:

- `tmp_path` → `tempfile.TemporaryDirectory()` + `pathlib.Path` (o arquivo já
  importa `tempfile` e `pathlib`).
- `monkeypatch.setattr(obj, "attr", valor)` → guardar o valor original, atribuir, e
  restaurar num `try/finally`.

⚠️ **Não mude o que o teste verifica.** Ele existe para guardar a janela e o
critério de cancelado do `vendas_por_sku.json`. Se você precisar mudar uma
asserção para ele passar, isso é STOP condition.

E o bloco final, como os outros.

**Verify**:

```bash
cd collector
grep -c 'monkeypatch\|tmp_path' test_vendas_por_sku.py   # esperado: 0
grep -c 'import pytest' test_vendas_por_sku.py           # esperado: 0
uv run test_vendas_por_sku.py && echo "rodou ok"
```

### Step 4: PROVAR por mutação que os quatro agora pegam de verdade

Fazer o teste executar não prova que ele afirma algo útil. Para **cada um dos
quatro**, quebre de propósito o que ele guarda e confirme que fica vermelho — sem
commitar a quebra.

Roteiro por arquivo (adapte ao que cada um verifica):

```bash
cd collector
alvo=segredos.py           # o módulo que test_segredos.py exercita
cp "$alvo" /tmp/mut.bak
# edite $alvo quebrando o comportamento guardado (ex.: fazer a máscara devolver a entrada crua)
uv run test_segredos.py && echo "PROBLEMA: passou mesmo quebrado" || echo "ok: pegou a mutação"
cp /tmp/mut.bak "$alvo"
uv run test_segredos.py && echo "restaurado e verde"
git status --short   # TEM que estar limpo
```

**Cole no relatório, para os quatro**: o que você quebrou, e a confirmação de que o
teste ficou vermelho e voltou verde depois de restaurar.

**STOP condition**: se algum teste continuar **verde** com a mutação, ele executa
mas não afirma nada de útil — pare e reporte qual, com o que você quebrou.

### Step 5: o CI passa a exigir que o teste FALE

Um teste que roda e não imprime nada é indistinguível de um que não rodou. Faça o
CI exigir sinal de vida.

Em `.github/workflows/testes.yml`, dentro do laço, capture a saída e exija que não
seja vazia:

```bash
            for f in "${files[@]}"; do
              echo "::group::$f"
              # Exige SAÍDA, não só rc=0 (plano 177): um arquivo que só define
              # `def test_*()` e nunca as chama sai com código 0 sem executar
              # asserção nenhuma — foi o estado de 4 dos 15 testes, com o job
              # reportando "15/15 passaram". Silêncio agora é falha.
              saida="$(uv run "$f" 2>&1)"; rc=$?
              printf '%s\n' "$saida"
              if [ "$rc" -ne 0 ]; then
                failed+=("$f")
              elif [ -z "$(printf '%s' "$saida" | tr -d '[:space:]')" ]; then
                echo "::error::$f saiu 0 mas não imprimiu NADA — provavelmente não executou nenhum teste"
                failed+=("$f")
              else
                pass=$((pass + 1))
              fi
              echo "::endgroup::"
            done
```

⚠️ **Confirme antes que os 15 (ou 16) testes imprimem algo.** Rode a suíte inteira
capturando saída e liste qualquer arquivo mudo:

```bash
cd collector
for f in test_*.py; do
  s="$(uv run "$f" 2>&1)"
  [ -z "$(printf '%s' "$s" | tr -d '[:space:]')" ] && echo "MUDO: $f"
done
echo "fim da varredura"
```

**STOP condition**: se algum teste que você **não** deveria tocar aparecer como
MUDO, pare e reporte — a guarda nova o deixaria vermelho e consertá-lo é fora do
escopo deste plano.

⚠️ **Não mexa no número da guarda de contagem** (`-ne 15`). Se outro plano do lote
já o alterou, deixe como está.

**Verify**:

```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/testes.yml'))" && echo "yaml ok"
grep -c 'não imprimiu NADA' .github/workflows/testes.yml   # esperado: 1
```

### Step 6: a suíte inteira, verde

```bash
cd collector
for f in test_*.py; do uv run "$f" >/dev/null 2>&1 || echo "FALHOU $f"; done
echo "fim"
```

**Esperado**: nenhum `FALHOU`.

## Test plan

Este plano **é** sobre testes; o "teste do teste" é a mutação do Step 4. Não crie
arquivos de teste novos — isso mudaria a contagem do CI, que é escopo de outro
plano.

## Done criteria

```bash
cd collector
for f in test_segredos.py test_retry.py test_loja_catalogo.py test_vendas_por_sku.py; do
  test $(grep -c '__main__' "$f") -eq 1 && echo "ok: $f executa"
  n_def=$(grep -c '^def test_' "$f")
  n_call=$(sed -n '/^if __name__/,$p' "$f" | grep -cE '^\s+test_[a-z_]+\(\)')
  test "$n_def" -eq "$n_call" && echo "ok: $f chama todas as $n_def"
done
test $(grep -c 'monkeypatch\|tmp_path' test_vendas_por_sku.py) -eq 0 && echo "ok: sem fixtures de pytest"
test $(grep -c 'pytest' ../collector/pyproject.toml) -eq 0 && echo "ok: pytest nao entrou no projeto"
cd .. && grep -c 'não imprimiu NADA' .github/workflows/testes.yml   # esperado: 1
git status --short
```

Mais: a linha de base do Step 1 e as quatro mutações do Step 4, no relatório.

## STOP conditions

Pare e reporte se:

- Um teste, ao passar a executar, **falha** — reporte qual e a saída. **Não
  conserte o código de produção** e **não relaxe a asserção**: descobrir isso é o
  ponto do plano.
- Alguma mutação do Step 4 deixar o teste verde.
- Um teste fora do escopo aparecer como MUDO na varredura do Step 5.
- Você se pegar acrescentando `pytest` ao `pyproject.toml`.
- O `git status` não voltar limpo depois das mutações.

## Maintenance notes

- **A regra que este plano firma**: neste repo, teste que não imprime é teste que
  não rodou. A guarda do Step 5 torna isso mecânico — e é ela que impede o defeito
  de voltar quando alguém criar o próximo teste no formato `def test_*` sem
  `__main__`.
- **Por que não adotar pytest**: seria a resposta "certa" em outro repositório.
  Aqui o CI e a convenção são `uv run <arquivo>`, e trocar isso mexeria nos 15
  testes, no workflow e no `pyproject.toml` de uma vez — muito mais superfície do
  que o defeito exige. Se um dia valer a pena, é plano próprio.
- **Ainda fica sem cobertura**: os 21 endpoints de `web/api/` e os 12 arquivos JS.
  Só `api/loja_vendas.php` tem teste (`deploy/test-loja-vendas.sh`), e ele passa a
  rodar no CI pelo plano 176.
- Quem revisar deve olhar especificamente a **contagem** `def == chamadas`: um
  bloco `__main__` que esquece uma função reintroduz o defeito em escala menor.
