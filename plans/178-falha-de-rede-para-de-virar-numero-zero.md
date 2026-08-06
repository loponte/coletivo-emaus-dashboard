# Plan 178: no collector, falha de rede para de virar número zero com cara de medição

> ## 🔴 ERRATA (2026-08-05) — o Step 3 deste plano estava ERRADO
>
> **O plano mandava `_insights()` devolver `{"error": {"message": ...}}`. Isso quebraria
> o pipeline.** A assinatura real é `_insights(extra: dict) -> list[dict]` — devolver um
> dict violaria o tipo, e `ads_analyze.py:184` itera `raw.get("raw_campaigns", [])`,
> passando cada item para `_campaign()`, que faz `row.get("campaign_id")`. Iterar um dict
> devolve as **chaves** (a string `"error"`), e `"error".get(...)` levanta `AttributeError`.
>
> O executor parou na STOP condition certa ("se o chamador não souber lidar com a chave
> `error`, pare") e a diagnosticou corretamente. **O erro era do plano, não dele.**
>
> **Correção adotada — `_insights()` LEVANTA, não devolve dict:**
> ```python
>         except Exception as exc:
>             raise RuntimeError(f"paginação de insights interrompida: {exc}") from exc
> ```
> É a convenção que a **própria função já usa** na 1ª página (linha ~119:
> `raise RuntimeError(data["error"].get("message"))`), e os dois call sites já a tratam:
> o bloco "Essenciais" (`try` na linha 179 → `except RuntimeError` na 187, que devolve
> `{"status": "error"}`) e o `_safe()` (linhas 191-195, que registra e segue).
>
> **`_creatives()` NÃO muda.** O plano errou ao tratar as duas paginações como iguais.
> Ela devolve `dict`, é **tolerante por desenho** (docstring: *"se falhar, devolve {} e os
> criativos aparecem com placeholder no front"*), é chamada **fora** de try/except na
> linha 207, e carrega **thumbnail, não dinheiro**. Fazê-la levantar abortaria as 7
> janelas do `run_ads` por uma falha decorativa — o oposto do que este plano quer.
>
> **A lição**: antes de mandar um retorno novo, ler a **assinatura** da função e os
> consumidores. "O módulo já tem a convenção `{"error": ...}`" era verdade para `_get`,
> e eu a estendi para `_insights` sem conferir que ela devolve lista.

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat f49441b..HEAD -- collector/loja_api.py collector/ads_api.py collector/collect.py`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: BAIXO — as mudanças fazem erro aparecer onde hoje ele é engolido
- **Depends on**: nenhum
- **Category**: bug
- **Planned at**: commit `f49441b`, 2026-08-05

## Why this matters

Desde 05/08/2026 a coleta roda **sozinha** no GitHub Actions às 06:13 e publica em
produção sem ninguém olhar. Isso muda o peso de um defeito antigo: quatro caminhos
do collector tratam **falha de rede como "acabou a lista"** ou **como "não veio
nada"**, e publicam número menor com `status: ok`.

A guarda de publicação do `deploy-data.sh` confere só o bloco `ai`. **Nada** confere
os números. Uma falha transitória vira receita menor na tela do operador, sem erro,
sem aviso, e sem nada que denuncie no dia seguinte.

Os quatro, todos confirmados abrindo o arquivo:

1. **`loja_api.recent_orders`** — `_get_json` devolve `None` depois de esgotar as
   tentativas; o código faz `objs = (data or {}).get("objects") or []` e
   `if not objs: break`. Falha de página = fim da lista. Falha na 1ª página publica
   **receita R$ 0 com `status: ok`**; falha no meio publica receita parcial (a LI
   pagina de 50 em 50, ~29 páginas em 95 dias). A mesma linha está copiada em
   `orders_since`.
2. **`loja_api._request`** — se todas as tentativas caírem no `except
   requests.RequestException`, a variável `resp` nunca é atribuída e o `return resp`
   final levanta `UnboundLocalError`. Vira "[loja] pulada: cannot access local
   variable resp" — diagnóstico que aponta para bug de código quando o problema é
   rede.
3. **`ads_api`, paginação de insights e criativos** — `except Exception: break` no
   laço de páginas: erro na 2ª página em diante encerra e devolve o parcial como se
   fosse completo. Campanhas e criativos somem do `ads.json` com `status: ok`.
4. **`collect.py`, a ponte orgânico→anúncio** — `dash` só é atribuída dentro de
   `if DASHBOARD_JSON.exists():` ou no `except`. Se o arquivo simplesmente **não
   existe**, nenhum dos dois roda e a linha seguinte levanta `UnboundLocalError`,
   jogando fora as 5 janelas da Meta que já foram buscadas.

**O repositório já tem o conserto certo escrito.** `collector/ads_api.py:83-86`
resolve exatamente o caso (2), com comentário explicando o incidente:

```python
    # Todas as tentativas caíram no except de rede: `data` nunca foi atribuída e o
    # `return data` cru levantava UnboundLocalError — erro enganoso, parece bug de
    # código e é queda de DNS (visto no log de 18/07). Devolve erro nomeado. (138)
    return {"error": {"message": f"rede indisponível após {retries} tentativas"}}
```

Este plano espalha esse padrão para os outros três lugares.

## Current state

### `collector/loja_api.py:104-122` — o `return resp` órfão

```python
    url = f"{BASE_URL}/{path.lstrip('/')}"
    p = dict(auth.get("params") or {})
    p.update(params or {})
    backoff = 4
    for attempt in range(retries):
        _throttle()
        try:
            resp = requests.get(url, params=p, headers=auth.get("headers") or {}, timeout=_TIMEOUT)
        except requests.RequestException as exc:
            print(f"  [rede] {exc} — retry em {backoff}s", file=sys.stderr)
            # teto de 60s: sem ele o backoff exponencial numa queda de DNS levou um run
            # de 7min30s para 5h31min (medido 18/07) e atravessou o horário de retry (138)
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        # 429/5xx = transitório → backoff
        if resp.status_code in (429, 500, 502, 503, 504) and attempt < retries - 1:
            print(f"  [transitório] HTTP {resp.status_code} — retry em {backoff}s", file=sys.stderr)
            time.sleep(backoff); backoff = min(backoff * 2, 60); continue
        return resp
    return resp          # ← `resp` pode nunca ter sido atribuída
```

⚠️ Note que o teto de 60 s **já existe** aqui (linha do `backoff = min(...)`). Não
"acrescente o teto que falta" — ele não falta.

### `collector/loja_api.py:370-380` — falha vira fim-de-lista

```python
def recent_orders(days: int = RECENT_DAYS, max_pages: int = 240) -> list:
    """Pedidos do mais recente para trás até `days`. A LISTA não traz itens (só o
    detalhe traz) — aqui ficamos no nível-pedido (barato e sempre fresco)."""
    cutoff = datetime.now(TZ) - timedelta(days=days)
    out, offset = [], 0
    for _ in range(max_pages):
        data = _get_json("pedido/", {"limit": 50, "offset": offset, "order_by": "-data_criacao"})
        objs = (data or {}).get("objects") or []
        if not objs:
            break
```

O `(data or {})` transforma `None` (falha) em `{}` (vazio), e o `break` seguinte
não sabe a diferença. **A mesma construção está em `orders_since`** — procure por
`if not objs` no arquivo.

### `collector/ads_api.py` — o `break` no laço de páginas

Procure no arquivo pelos dois laços de paginação (insights e criativos): ambos têm
`except Exception:` seguido de `break`, e um `guard < 20` que limita o número de
páginas. Leia os dois antes do Step 3.

### `collector/collect.py:778-796` — o `dash` que pode não existir

```python
        body = windows.get("30d") or next(iter(windows.values()))
        # ponte ORGÂNICO→ANÚNCIO: ranqueia conteúdos orgânicos que merecem virar anúncio
        try:
            if DASHBOARD_JSON.exists():
                dash = json.loads(DASHBOARD_JSON.read_text(encoding="utf-8"))
                cands = _candidatos_anuncio(dash)
                if cands:
                    body["candidatos_anuncio"] = cands
        except (json.JSONDecodeError, OSError):
            dash = {}
        ai = None
        if not no_ai or emit_to is not None:
            import llm
            ...
            try:
                w30 = (dash.get("analysis", {}).get("windows", {}) or {}).get("30d", {}) or {}
```

Se `DASHBOARD_JSON` não existe: o `if` não roda, o `except` não roda, `dash` fica
sem valor, e o `dash.get(...)` levanta.

## Files in scope

- `collector/loja_api.py`
- `collector/ads_api.py`
- `collector/collect.py`
- `collector/test_rede_nao_vira_zero.py` — **criar**
- `.github/workflows/testes.yml` — só o número da guarda de contagem

## Files explicitly OUT of scope

- **`deploy/deploy-data.sh`** — fazer a guarda conferir números (e não só o bloco
  `ai`) é ideia boa e é **outro plano**. Aqui a falha passa a ser visível na
  origem.
- `collector/analyze.py`, `loja_analyze.py`, `ads_analyze.py` — consomem o que
  estes módulos produzem; não os toque.
- O teto de backoff de `loja_api._get_json` — **já existe**, não mexa.
- `collector/ig_api.py` e `ga4_api.py` — merecem a mesma auditoria, mas ampliar
  agora é escopo que ninguém pediu. Registre no relatório se vir o mesmo padrão.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Import | `cd collector && uv run python -c "import loja_api, ads_api, collect"` | exit 0 |
| Teste novo | `cd collector && uv run test_rede_nao_vira_zero.py` | imprime OK |
| Suíte | `cd collector && for f in test_*.py; do uv run "$f" \|\| echo "FALHOU $f"; done` | nenhum FALHOU |

## Steps

### Step 1: `_request` devolve erro nomeado, como o `ads_api` já faz

Em `collector/loja_api.py`, troque o `return resp` final por um retorno que o
chamador consiga distinguir de resposta real. **Siga o padrão de
`collector/ads_api.py:83-86`** — leia aquelas linhas antes de escrever.

Como aqui a função devolve um objeto `Response` (e não um dict), a forma
equivalente é **levantar** uma exceção nomeada, ou devolver `None` e documentar.
Escolha **levantar**, e defina a exceção no topo do módulo:

```python
class LojaRedeIndisponivel(RuntimeError):
    """Todas as tentativas de rede falharam. Existe para o chamador distinguir
    'a Loja não respondeu' de 'a Loja respondeu vazio' — antes o `return resp` com
    a variável nunca atribuída levantava UnboundLocalError, que parece bug de
    código e é queda de rede (mesmo caso do ads_api.py:83-86, plano 178)."""
```

e no fim do laço:

```python
    raise LojaRedeIndisponivel(f"rede indisponível após {retries} tentativas: {url}")
```

⚠️ **Antes de mudar, encontre todos os chamadores de `_request`** e confirme que
uma exceção aqui não derruba mais do que deveria:

```bash
cd collector && grep -n '_request(' loja_api.py | sed 's/^/  /'
```

**STOP condition**: se algum chamador não tratar exceção e estiver num caminho onde
derrubar seria pior que devolver parcial, pare e reporte.

**Verify**:

```bash
cd collector && uv run python -c "import loja_api; print('ok')"
grep -c 'class LojaRedeIndisponivel' loja_api.py   # esperado: 1
grep -c 'return resp' loja_api.py                  # esperado: 1  (só o de dentro do laço)
```

### Step 2: falha de página para de significar fim-de-lista

Em `recent_orders` **e** em `orders_since`, distinga `None` (falha) de `{}` (vazio
real):

```python
        data = _get_json("pedido/", {...})
        if data is None:
            # Falha de rede não é fim-de-lista (plano 178). Antes, `(data or {})`
            # transformava None em vazio e o `break` publicava a lista PARCIAL com
            # status ok: falha na 1ª página virava receita R$ 0 na tela, falha no
            # meio virava receita menor — e nada denuncia, porque a guarda do
            # deploy-data.sh confere só o bloco `ai`.
            raise LojaRedeIndisponivel(f"falha ao paginar pedido/ no offset {offset}")
        objs = data.get("objects") or []
        if not objs:
            break
```

⚠️ Aplique nos **dois** lugares. `grep -n 'if not objs' loja_api.py` acha os dois.

**Verify**:

```bash
cd collector
grep -c 'data is None' loja_api.py           # esperado: >= 2
grep -c '(data or {})' loja_api.py           # esperado: 0
uv run python -c "import loja_api; print('ok')"
```

### Step 3: a paginação de Anúncios falha alto em vez de truncar

Nos dois laços de paginação de `collector/ads_api.py`, troque o
`except Exception: break` por algo que registre e sinalize. O módulo já tem a
convenção de devolver `{"error": {"message": ...}}` — **use a mesma**, para o
`ads_analyze` e o `janelas_falhas` conseguirem enxergar.

```python
        except Exception as exc:
            # Truncar em silêncio some com campanha/criativo do ads.json mantendo
            # status ok — subnotifica gasto e resultado na janela, que é justamente
            # o que `janelas_falhas` existe para tornar visível (plano 178).
            print(f"  [ads] falha ao paginar: {exc}", file=sys.stderr)
            return {"error": {"message": f"paginação interrompida: {exc}"}}
```

⚠️ **Confirme o formato que o chamador espera** antes de escrever: leia como o
retorno dessas funções é consumido em `ads_api.py` e em `ads_analyze.py`.

**STOP condition**: se o chamador não souber lidar com a chave `error` nesse ponto,
pare e reporte em vez de improvisar.

**Verify**:

```bash
cd collector
grep -c 'except Exception:' ads_api.py       # esperado: menor que antes (anote os dois números)
uv run python -c "import ads_api; print('ok')"
```

### Step 4: `dash` sempre existe

Em `collector/collect.py`, inicialize antes do `try`:

```python
        # `dash` precisa existir mesmo quando DASHBOARD_JSON não existe: nem o `if`
        # nem o `except` rodavam nesse caso, e o `dash.get(...)` mais abaixo levantava
        # UnboundLocalError — jogando fora as 5 janelas da Meta já buscadas, com o log
        # dizendo apenas '[ads] pulada', que parece credencial faltando (plano 178).
        dash = {}
        try:
            if DASHBOARD_JSON.exists():
                dash = json.loads(DASHBOARD_JSON.read_text(encoding="utf-8"))
                ...
```

e remova o `dash = {}` de dentro do `except` (vira redundante — ou deixe, é
inofensivo; **prefira remover** para não sugerir que só ali importa).

**Verify**:

```bash
cd collector
uv run python -c "import collect; print('ok')"
grep -n 'dash = {}' collect.py | sed 's/^/  /'   # deve aparecer ANTES do try
```

### Step 5: um teste que prova os quatro

Crie `collector/test_rede_nao_vira_zero.py`, no formato de
`collector/test_ai_preserva.py` (funções `def test_*` **e** bloco
`if __name__ == "__main__":` que as chama — sem ele o CI não executa nada).

Casos, com `requests` stubado (não toque a rede):

1. `_request` com todas as tentativas falhando → levanta `LojaRedeIndisponivel`
   (e **não** `UnboundLocalError`);
2. `recent_orders` com a 1ª página falhando → levanta, **não** devolve `[]`;
3. `recent_orders` com a 1ª página cheia e a 2ª falhando → levanta, **não** devolve
   a lista parcial;
4. `recent_orders` com página vazia de verdade → devolve o que juntou, sem levantar
   (vazio real continua sendo fim-de-lista);
5. a ponte de `collect.py`: com `DASHBOARD_JSON` inexistente, o caminho não levanta
   `UnboundLocalError`.

Cabeçalho:

```python
"""Guarda do plano 178: no collector, falha de rede não pode virar lista vazia nem
número zero. A coleta roda sozinha no Actions às 06:13 e publica em produção sem
ninguém olhar; a guarda do deploy-data.sh confere só o bloco `ai`, nunca os números.
Se este teste ficar vermelho, voltou a ser possível publicar receita R$ 0 com
status ok por causa de um hiccup de rede."""
```

**Verify**:

```bash
cd collector && uv run test_rede_nao_vira_zero.py && echo "ok"
grep -c '__main__' test_rede_nao_vira_zero.py    # esperado: 1
```

### Step 6: destravar o contador do CI

`.github/workflows/testes.yml` fixa o número de arquivos de teste (`-ne 15`), de
propósito. Você criou mais um. Atualize o número para o valor real
(`ls collector/test_*.py | wc -l`) nas duas ocorrências.

⚠️ Se outro plano do lote já mexeu nesse número, ajuste para o valor correto e diga
no relatório.

**Verify**:

```bash
n=$(ls collector/test_*.py | wc -l | tr -d ' ')
grep -c "ne $n" .github/workflows/testes.yml   # esperado: 1
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/testes.yml'))" && echo "yaml ok"
```

### Step 7: a suíte inteira, verde

```bash
cd collector
for f in test_*.py; do uv run "$f" >/dev/null 2>&1 || echo "FALHOU $f"; done; echo "fim"
```

⚠️ 4 dos testes existentes hoje passam sem executar asserção (plano 177). Não
conserte aqui.

## Done criteria

```bash
cd collector
uv run python -c "import loja_api, ads_api, collect" && echo "imports ok"
test $(grep -c 'class LojaRedeIndisponivel' loja_api.py) -eq 1 && echo "ok: excecao nomeada"
test $(grep -c '(data or {})' loja_api.py) -eq 0 && echo "ok: None nao vira vazio"
test $(grep -c 'data is None' loja_api.py) -ge 2 && echo "ok: nos dois paginadores"
test -f test_rede_nao_vira_zero.py && uv run test_rede_nao_vira_zero.py && echo "ok: teste novo"
cd .. && test $(ls collector/test_*.py | wc -l | tr -d ' ') -eq $(grep -oE 'ne ([0-9]+)' .github/workflows/testes.yml | head -1 | grep -oE '[0-9]+') && echo "ok: contador bate"
git status --short
```

## STOP conditions

Pare e reporte se:

- Algum chamador de `_request` ou dos paginadores não souber lidar com a exceção.
- O formato `{"error": ...}` não for o que o consumidor de `ads_api` espera.
- Você se pegar mexendo no teto de backoff do `_get_json` (já existe).
- Você se pegar mexendo em `deploy/deploy-data.sh`.
- Algum teste que passava antes passar a falhar.
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: no collector, `None` de falha e `[]` de vazio
  são coisas diferentes e o código precisa distinguir. Onde não distinguir, a
  publicação automática transforma hiccup em número errado na tela.
- **O que este plano NÃO resolve**: a guarda do `deploy-data.sh` continua conferindo
  só o bloco `ai`. Uma guarda que recuse publicar receita que caiu além de um limiar
  seria a rede de segurança seguinte — é plano próprio, e depende de decidir o
  limiar com o operador.
- `collector/ig_api.py` e `ga4_api.py` não foram varridos aqui. Se aparecer o mesmo
  padrão (`or []` engolindo falha, `except: break` em paginação), é o mesmo conserto.
