# Plan 179: o histórico não regenerável para de correr risco de escrita interrompida

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat f49441b..HEAD -- collector/collect.py .github/workflows/coleta-diaria.yml`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: BAIXO
- **Depends on**: nenhum
- **Category**: bug (risco a dado insubstituível)
- **Planned at**: commit `f49441b`, 2026-08-05

## Why this matters

`data/history/*.jsonl` é **o único dado do repositório que não dá para recoletar**.
São snapshots diários próprios de seguidores, alcance, stories e demografia. A API
do Instagram não devolve isso retroativo; o `.gitignore` registra a decisão em
comentário, e o git é a única cópia fora do disco do operador.

Esse arquivo é reescrito **por inteiro, 4× por run**, sem rede de proteção:

- `_upsert_daily` lê o arquivo todo, filtra e reabre com `path.open("w")` —
  **truncando** antes de reescrever linha a linha. Uma interrupção no meio (queda do
  runner, disco cheio, Ctrl-C) deixa o arquivo pela metade. O conteúdo perdido é o
  que estiver depois do ponto de corte.
- `_read_jsonl` engole `json.JSONDecodeError` com `pass` e **não devolve a linha**.
  Como o `_upsert_daily` logo em seguida reescreve o arquivo com o que leu, uma
  linha corrompida some **em definitivo** no run seguinte, sem nenhum aviso.

Desde 05/08 a coleta roda sozinha no GitHub Actions, num runner efêmero que pode
ser interrompido — então o cenário deixou de ser teórico.

Há ainda uma fragilidade no lado do CI: o job faz `git add`, `git commit` e
`git push` **sem `pull --rebase` e sem retry**. O checkout fixou o SHA no começo do
job; se qualquer coisa entrar no `main` nesse meio-tempo, o push falha e o commit
do dia **não acontece** — o job fica vermelho depois de já ter publicado em
produção, e a linha do dia se perde se ninguém reparar.

### O que NÃO é o problema (verificado)

A auditoria levantou "dois escritores automáticos" — o CI às 06:13 e o launchd do
Mac às 06:30/12:00/20:00. **Conferi: não procede hoje.** Os plists estão como
`com.emaus.dashboard.daily.plist.disabled` em `~/Library/LaunchAgents/` e
`launchctl list` não mostra nenhum agente `emaus` carregado. A automação do Mac
está desligada.

O risco de dois escritores só volta se alguém reativar os plists ou rodar
`collect.py` à mão no mesmo dia do CI — o que já é regra conhecida do operador.
Este plano **não** tenta resolver isso; resolve a escrita insegura, que vale
independente.

## Current state

### `collector/collect.py:66-92`

```python
def _read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                pass
    return out


def _today() -> str:
    return datetime.now(TZ).strftime("%Y-%m-%d")


def _upsert_daily(path: Path, record: dict) -> None:
    """Append diário idempotente: substitui o registro de hoje se já existir."""
    existing = [r for r in _read_jsonl(path) if r.get("date") != record["date"]]
    existing.append(record)
    existing.sort(key=lambda r: r.get("date", ""))
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for r in existing:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
```

O `path.open("w")` trunca **antes** de qualquer escrita. E o `pass` do
`_read_jsonl` é o que faz uma linha ilegível desaparecer no ciclo seguinte.

### `.github/workflows/coleta-diaria.yml:205-217`

```yaml
      - name: Commitar data/history/
        run: |
          set -euo pipefail
          git config user.name "emaus-dashboard-bot"
          git config user.email "bot@coletivoemaus.com"
          git add data/history
          if git diff --staged --quiet; then
            echo "Sem mudanças em data/history/ para commitar."
          else
            git commit -m "chore: coleta diária ($(date -u +%F))"
            git push
          fi
```

### Quantas linhas existem hoje (linha de base)

```bash
wc -l data/history/*.jsonl
```
Rode isto no Step 1 e **anote no relatório** — é a régua para provar que nada
sumiu.

## Files in scope

- `collector/collect.py` — só `_read_jsonl` e `_upsert_daily`
- `.github/workflows/coleta-diaria.yml` — só o step de commit
- `collector/test_history_atomico.py` — **criar**
- `.github/workflows/testes.yml` — só o número da guarda de contagem

## Files explicitly OUT of scope

- `data/history/*.jsonl` — **não edite nenhum**. Se precisar de fixture, use
  `tempfile`.
- `automation/*.plist` — estão desabilitados; reativá-los ou não é decisão do
  operador, não deste plano.
- Os outros pontos de escrita de JSON do collector (`_write_json`) — merecem a
  mesma auditoria, mas ampliar agora é escopo que ninguém pediu. Registre no
  relatório se vir o mesmo padrão.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Import | `cd collector && uv run python -c "import collect"` | exit 0 |
| Teste novo | `cd collector && uv run test_history_atomico.py` | imprime OK |
| Linha de base | `wc -l data/history/*.jsonl` | anotar |

## Steps

### Step 1: linha de base

```bash
wc -l data/history/*.jsonl
md5 data/history/*.jsonl 2>/dev/null || md5sum data/history/*.jsonl
```

**Anote tudo no relatório.** Ao final do plano estes números têm que estar
**idênticos** — este plano não muda dado, só o modo de escrever.

### Step 2: escrita atômica

Em `_upsert_daily`, escreva num arquivo temporário **no mesmo diretório** e só
então renomeie sobre o original. `os.replace` é atômico dentro do mesmo sistema de
arquivos.

```python
def _upsert_daily(path: Path, record: dict) -> None:
    """Append diário idempotente: substitui o registro de hoje se já existir.

    Escrita ATÔMICA (plano 179): `data/history/*.jsonl` é o único dado do repo que
    NÃO dá para recoletar — a API do Instagram não devolve retroativo e o git é a
    única cópia fora do disco. O `open("w")` truncava o arquivo ANTES de reescrever
    linha a linha, então qualquer interrupção (queda do runner efêmero do Actions,
    disco cheio, Ctrl-C) deixava o histórico pela metade. Agora escreve num
    temporário no MESMO diretório e troca com os.replace, que é atômico — o
    arquivo original só deixa de existir quando o novo já está completo em disco.
    """
    existing = [r for r in _read_jsonl(path) if r.get("date") != record["date"]]
    existing.append(record)
    existing.sort(key=lambda r: r.get("date", ""))
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        for r in existing:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
```

⚠️ `os` precisa estar importado no módulo — confirme (`grep -n '^import os' collect.py`).
⚠️ O `.tmp` tem que ficar **no mesmo diretório** (por isso `path.with_suffix`, não
`tempfile` em `/tmp`): `os.replace` só é atômico dentro do mesmo sistema de arquivos.
⚠️ Acrescente `data/history/*.tmp` ao `.gitignore` **só se** ele não estiver coberto —
confira antes com `git check-ignore -v data/history/x.jsonl.tmp`.

**Verify**:

```bash
cd collector
grep -c 'os.replace' collect.py     # esperado: >= 1
grep -c 'os.fsync' collect.py       # esperado: >= 1
uv run python -c "import collect; print('ok')"
```

### Step 3: linha ilegível para de sumir em silêncio

Em `_read_jsonl`, preserve a linha crua em vez de descartá-la:

```python
def _read_jsonl(path: Path) -> list[dict]:
    """Lê o jsonl. Linha ilegível NÃO é descartada (plano 179): como o
    _upsert_daily reescreve o arquivo com o que esta função devolveu, um `pass`
    aqui apagava a linha corrompida em definitivo no run seguinte, sem aviso — em
    dado que não dá para recoletar. Agora avisa alto e devolve um marcador que
    preserva o texto original, para o arquivo continuar carregando o que houver.
    """
    if not path.exists():
        return []
    out = []
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            print(f"  [history] {path.name}:{n} ilegível — PRESERVADA como está", file=sys.stderr)
            out.append({"_raw": line})
    return out
```

E em `_upsert_daily`, ao escrever, devolva a linha crua tal como estava:

```python
        for r in existing:
            if "_raw" in r and len(r) == 1:
                f.write(r["_raw"] + "\n")
            else:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
```

⚠️ O `sort` usa `r.get("date", "")` — uma linha `{"_raw": ...}` não tem `date` e
vai para o começo. É aceitável (o objetivo é **não perder**), mas **anote isso no
relatório** para quem revisar saber.
⚠️ Confirme que `sys` está importado.

**Verify**:

```bash
cd collector
grep -c 'PRESERVADA' collect.py   # esperado: 1
grep -c '_raw' collect.py          # esperado: >= 2
uv run python -c "import collect; print('ok')"
```

### Step 4: o CI faz rebase antes de empurrar

Em `.github/workflows/coleta-diaria.yml`, no step de commit:

```yaml
          else
            git commit -m "chore: coleta diária ($(date -u +%F))"
            # Rebase + retry (plano 179): o checkout fixou o SHA no início do job e a
            # publicação em produção já aconteceu no step anterior. Sem isto, qualquer
            # commit que entre no main nesse meio-tempo faz o push falhar — o job fica
            # vermelho DEPOIS de publicar e a linha do dia se perde se ninguém reparar,
            # em dado que não dá para recoletar.
            for tentativa in 1 2 3; do
              if git push; then
                echo "push ok na tentativa $tentativa"
                break
              fi
              echo "push recusado — rebase e nova tentativa ($tentativa/3)"
              git pull --rebase --autostash origin "${GITHUB_REF_NAME}" || {
                echo "::error::rebase falhou — conflito em data/history/ exige decisão humana"
                exit 1
              }
              if [ "$tentativa" = "3" ]; then
                echo "::error::push falhou 3 vezes"
                exit 1
              fi
            done
          fi
```

⚠️ **Conflito em `data/history/` NÃO pode ser resolvido automaticamente** — o
`|| exit 1` acima é deliberado. Resolver "pegando o meu" descarta a linha do outro
lado, que é exatamente a perda que este plano evita. Deixe o comentário explicando.

**Verify**:

```bash
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/coleta-diaria.yml'))" && echo "yaml ok"
grep -c 'pull --rebase' .github/workflows/coleta-diaria.yml   # esperado: 1
```

### Step 5: teste que prova os dois

Crie `collector/test_history_atomico.py`, no formato de `test_ai_preserva.py`
(funções `def test_*` **e** bloco `__main__` que as chama). Use `tempfile` — **não
toque** em `data/history/`.

Casos:

1. upsert num arquivo novo → 1 linha;
2. upsert do mesmo `date` → substitui, continua 1 linha;
3. upsert de `date` diferente → 2 linhas, ordenadas;
4. arquivo com uma linha corrompida (`{"date":"2026-01-01"` sem fechar) → depois de
   um upsert, **a linha corrompida ainda está lá** e a nova também;
5. não sobra `.tmp` no diretório depois de um upsert bem-sucedido.

**Verify**: `cd collector && uv run test_history_atomico.py`

### Step 6: destravar o contador do CI e conferir que nada mudou

```bash
n=$(ls collector/test_*.py | wc -l | tr -d ' ')
# atualize o `-ne` de .github/workflows/testes.yml para $n (duas ocorrências)
wc -l data/history/*.jsonl        # TEM que bater com o Step 1
git status --short                 # data/history/ NÃO pode aparecer modificado
```

**STOP condition**: se qualquer `data/history/*.jsonl` aparecer como modificado,
você escreveu no dado real — **pare e restaure** (`git checkout -- data/history/`).

## Done criteria

```bash
cd collector
uv run python -c "import collect" && echo "import ok"
test $(grep -c 'os.replace' collect.py) -ge 1 && echo "ok: escrita atomica"
test $(grep -c 'PRESERVADA' collect.py) -eq 1 && echo "ok: linha ilegivel preservada"
test -f test_history_atomico.py && uv run test_history_atomico.py && echo "ok: teste novo"
cd ..
test $(grep -c 'pull --rebase' .github/workflows/coleta-diaria.yml) -eq 1 && echo "ok: rebase no push"
git status --short | grep -q 'data/history' && echo "FALHA: mexeu no historico real" || echo "ok: historico intacto"
```

Mais: a linha de base do Step 1 igual à do Step 6, no relatório.

## STOP conditions

Pare e reporte se:

- Qualquer `data/history/*.jsonl` aparecer modificado no `git status`.
- A contagem de linhas do Step 6 divergir do Step 1.
- `os` ou `sys` não estiverem importados e você precisar reorganizar imports do
  módulo inteiro.
- Você se pegar reativando ou editando os plists de `automation/`.

## Maintenance notes

- **A regra que este plano firma**: dado insubstituível se escreve por
  temporário + `os.replace`, nunca por `open("w")` direto. Vale para qualquer
  arquivo novo em `data/history/`.
- **A preservação de linha ilegível é conservadora de propósito.** Ela mantém lixo
  no arquivo em vez de limpá-lo — a troca é consciente: um arquivo com uma linha
  estranha é recuperável; uma linha apagada não.
- **O que fica de fora**: `_write_json` (os JSON de `web/data/`) continua com o
  padrão antigo. Ali o dado É regenerável, então o risco é outro — mas se um dia
  algo não regenerável passar por lá, é o mesmo conserto.
- **Se os plists de `automation/` forem reativados**, o conflito de dois escritores
  volta a existir e o `|| exit 1` do rebase vai começar a disparar. Isso é o
  desenho: conflito em dado não regenerável é decisão humana.
