# Plan 163: A curva de seguidores para de serrilhar e o KPI de crescimento passa a dizer a verdade

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. Ao terminar, atualize a linha deste
> plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 7c342cc..HEAD -- collector/collect.py collector/ig_api.py web/app-organico.js`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED — **o número na tela vai MUDAR e vai ficar negativo.** É o ponto.
- **Depends on**: nenhum
- **Category**: bug (correctness)
- **Planned at**: commit `7c342cc`, 2026-08-03

## Why this matters

São dois defeitos com a **mesma raiz**, e o segundo é bem pior que o primeiro.

**O que o operador viu** (print, 03/08/2026): o gráfico "Evolução de seguidores"
é liso de 17/06 até 04/07 e depois vira um serrote, oscilando ~5.000 seguidores
para cima e para baixo em dias alternados. Conta de Instagram não faz isso.

**O que está por trás**: a série mistura DUAS curvas que estão em níveis
diferentes, ponto a ponto. Medido no `dashboard.json` de 03/08:

```
  2026-07-04     270986   snapshot        +17
  2026-07-05     266123   api           -4863   <<<
  2026-07-06     271018   snapshot      +4895   <<<
  2026-07-07     266429   api           -4589   <<<
  2026-07-08     266589   api            +160
```

Os pontos `snapshot` (medição real, ~271k) e os `api` (reconstrução, começando em
266k) descrevem a mesma conta em níveis separados por **4.863 seguidores**. O
código escolhe um ou outro **por dia**, então a linha pula entre as duas curvas
toda vez que falta um snapshot.

**O defeito grave**: as duas curvas divergem porque `follower_count` da API conta
**follows brutos** e não desconta unfollows. E é essa mesma soma bruta que vira o
KPI de manchete. Medido na janela em que existe medição real (17/06 → 03/08):

| | |
|---|---|
| Soma dos ganhos da API | **+4.805** |
| Variação REAL medida (snapshot inicial → final) | **+393** |
| Unfollows não contados | **4.412** (~170/dia) |

Ou seja, o painel anuncia **"Novos (30d): +4.805"** e **"Taxa de crescimento:
+1,81%/mês"** enquanto a conta, nos últimos 30 dias medidos, **PERDEU 205
seguidores**. Um KPI que diz o contrário da realidade é pior que um KPI ausente:
ele fundamenta decisão errada.

Depois deste plano: uma curva contínua, e o crescimento vindo da **medição**, com
o bruto virando uma métrica separada e honesta ("novos follows", que é verdadeira
e útil — só não é crescimento).

## Current state

### Onde a série é construída

`collector/collect.py:220-287`, função `build_growth_series(current_followers)`.
Os quatro passos que importam, verbatim:

```python
    # 1) snapshots próprios (medição exata, point-in-time)
    snapshots = {r["date"]: r["followers"]
                 for r in _read_jsonl(HISTORY / "followers.jsonl") if r.get("followers")}

    # 2) ganhos diários reais via API (paginado em janelas de 30d)
    api_gains = ig_api.follower_count_series(90)
    gains = {g["date"]: g["gain"] for g in api_gains}

    # 3) reconstrói a curva cumulativa ancorada no total atual, andando para trás
    today = datetime.now(TZ).date()
    cum = {today.isoformat(): current_followers}
    if api_gains:
        earliest = min(datetime.strptime(g["date"], "%Y-%m-%d").date() for g in api_gains)
        cur = today
        while cur > earliest:
            prev = cur - timedelta(days=1)
            gain_cur = gains.get(cur.isoformat(), 0)        # follows ganhos DURANTE 'cur'
            cum[prev.isoformat()] = cum[cur.isoformat()] - gain_cur
            cur = prev

    # 4) mescla: snapshot real tem precedência sobre o valor reconstruído
    all_dates = sorted(set(cum) | set(snapshots))
    series = []
    for d in all_dates:
        if d in snapshots:
            series.append({"date": d, "followers": snapshots[d], "source": "snapshot"})
        else:
            series.append({"date": d, "followers": round(cum[d]), "source": "api"})
```

**O passo 4 é o serrote.** "Precedência" está aplicada por DIA; o correto é por
TRECHO — a reconstrução serve só onde não há medição, e mesmo lá precisa estar no
mesmo nível.

**O passo 3 é a causa do desnível**: ancora em `current_followers` (hoje) e
subtrai ganhos BRUTOS andando para trás. Como o bruto é maior que o líquido, cada
passo para trás desce demais; 30 dias depois está ~4.900 abaixo da realidade.

### Onde o KPI é calculado

`collector/collect.py:253-258`:

```python
    # 5) métricas de crescimento (a partir dos ganhos reais)
    gain_vals = [g["gain"] for g in api_gains]
    net_30d = sum(gain_vals[-30:])
    net_7d = sum(gain_vals[-7:])
    base_30d = current_followers - net_30d
    growth_30d_pct = round(net_30d / base_30d * 100, 2) if base_30d else None
```

O nome `net_30d` mente: é soma de bruto. O comentário "ganhos reais" também.

### O que a API entrega

`collector/ig_api.py:192-198`:

```python
def follower_count_series(days: int = 90) -> list[dict]:
    """Novos seguidores por dia (period=day), paginando em janelas <=30 dias.
    ...
    Retorna [{'date': 'YYYY-MM-DD', 'gain': int}] em ordem cronológica.
```

`follower_count` da Meta é **quantos passaram a seguir**, não a variação líquida.
O README do repo já registra a ressalva ("o `follower_count` conta novos follows e
pode não descontar perfeitamente os unfollows") — mas só para a reconstrução, e o
KPI usa o mesmo número sem ressalva nenhuma.

### Onde o front consome

`web/app-organico.js:104-160`, `renderGrowth()`:

```js
  const gr = DATA.growth || {};
  const pts = gr.series || [];
  ...
  const cards = [
    ['Seguidores', nf((DATA.account || {}).followers), 'users', C.green],
    ['Novos (30d)', gr.net_30d != null ? '+' + nf(gr.net_30d) : '—', 'user-plus', C.blue],
    ['Taxa de crescimento', gr.growth_rate_monthly_pct != null ? '+' + gr.growth_rate_monthly_pct + '%/mês' : 'coletando…', 'activity', C.violet],
    ['Tendência (7d)', gr.trend || '—', trendIco, trendCol],
  ];
```

⚠️ Note o `'+' +` **fixo** nos dois cards: com número negativo a tela escreveria
`+-205`. Isso precisa ser corrigido junto ou o conserto do back aparece quebrado.

### Os dados de hoje, para você conferir contra

`data/history/followers.jsonl` tem **27 registros** cobrindo 17/06 a 03/08 (48
dias) — ou seja, **há buracos**, e é por eles que a reconstrução vaza para dentro
da região medida. Primeiro snapshot: `2026-06-17 → 270388`. Último:
`2026-08-03 → 270781`.

### Convenções do repo

- `collector/` é Python puro rodado por `uv`. Comentário em português explicando
  **por quê**, com a data e o número medido — o arquivo inteiro segue isso (veja
  `collect.py:310-321`). Mantenha o tom.
- Testes do collector: `assert` puro, sem framework, com `__main__` que roda tudo.
  Exemplo estrutural: `collector/test_ga4_arvore.py`.
- Front: vanilla JS, `esc()` em dado, `nf()`/`brl()` para formatar.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Importar o módulo | `cd collector && uv run python -c "import collect"` | sem erro |
| Rodar o teste novo | `cd collector && uv run test_growth_series.py` | todos passam |
| Sintaxe JS | `node --check web/app-organico.js` | exit 0 |
| Servidor local | `php -S localhost:8899 -t web` | serve (requer painel-config acima do docroot) |

> **NÃO rode `uv run collect.py`** neste plano: ele bate na API do Instagram, do
> GA4 e da Meta. Todo o trabalho é testável sem rede — a função recebe os dados
> por parâmetro nos testes, e o `dashboard.json` atual serve de fixture.

## Scope

**In scope**:
- `collector/collect.py` — só `build_growth_series` (linhas ~220-287)
- `collector/test_growth_series.py` (criar)
- `web/app-organico.js` — só `renderGrowth` (linhas ~104-160)

**Out of scope**:
- `collector/ig_api.py` — `follower_count_series` está certo: ele entrega o que a
  API entrega. O problema é o que fazemos com o número, não como o buscamos.
- `data/history/followers.jsonl` — **NÃO edite, NÃO preencha buracos à mão.** É
  série acumulada e não regenerável; o `.gitignore` a versiona de propósito
  (é a única cópia fora do disco).
- A frequência da coleta (os buracos no snapshot). É causa raiz de o defeito ser
  visível, mas resolvê-la é decisão de infraestrutura — fora daqui.
- Qualquer outra seção do Orgânico.

## Git workflow

- Branch: `advisor/163-curva-de-seguidores`
- Commits: um para o collector + teste, um para o front.
- Sem push/PR sem o operador pedir.

## Steps

### Step 1: Separar as duas perguntas no payload

Em `build_growth_series`, o passo 5 passa a calcular **duas coisas diferentes** em
vez de uma mentira. Substitua o bloco de métricas por:

```python
    # 5) métricas — DUAS perguntas diferentes, que estavam colapsadas numa só.
    #
    # `follower_count` da API é FOLLOWS BRUTOS: quantas pessoas passaram a seguir.
    # NÃO desconta quem deixou de seguir. Medido em 03/08/2026, na janela em que
    # existe medição real (17/06 -> 03/08): a soma da API deu +4.805 e a variação
    # REAL foi +393 — 4.412 unfollows (~170/dia) que o bruto não enxerga.
    # Enquanto os dois moravam no mesmo campo, o painel anunciava "+1,81%/mês"
    # numa janela em que a conta PERDEU 205 seguidores.
    gain_vals = [g["gain"] for g in api_gains]
    novos_brutos_30d = sum(gain_vals[-30:])
    novos_brutos_7d = sum(gain_vals[-7:])

    # Crescimento LÍQUIDO: só sai da MEDIÇÃO. Sem dois snapshots com pelo menos
    # ~25 dias entre eles, devolvemos None — o front escreve "medindo…" em vez de
    # mostrar um número que não temos.
    liquido_30d, taxa_mensal_pct, base_liquido = _liquido_medido(snapshots, 30)
    liquido_7d, _, _ = _liquido_medido(snapshots, 7)
```

E acrescente, **antes** de `build_growth_series`, a função auxiliar:

```python
def _liquido_medido(snapshots: dict, dias: int) -> tuple:
    """Variação LÍQUIDA de seguidores medida entre dois snapshots reais.

    Devolve (variacao, pct_mensal, base) ou (None, None, None) quando não há
    medição suficiente. Nunca estima: se falta snapshot, o painel diz que falta.

    O snapshot inicial é o mais próximo de `dias` atrás DENTRO de uma tolerância —
    a coleta tem buracos (27 registros em 48 dias em 03/08/2026), então exigir a
    data exata devolveria None quase sempre. A tolerância é ~1/6 da janela, e a
    janela REAL usada volta no payload para o front poder dizer "em N dias".
    """
    if len(snapshots) < 2:
        return None, None, None
    datas = sorted(snapshots)
    fim = datas[-1]
    alvo = (datetime.strptime(fim, "%Y-%m-%d").date() - timedelta(days=dias)).isoformat()
    tol = max(2, dias // 6)
    cands = [d for d in datas
             if abs((datetime.strptime(d, "%Y-%m-%d").date()
                     - datetime.strptime(alvo, "%Y-%m-%d").date()).days) <= tol]
    if not cands:
        return None, None, None
    ini = min(cands, key=lambda d: abs((datetime.strptime(d, "%Y-%m-%d").date()
                                        - datetime.strptime(alvo, "%Y-%m-%d").date()).days))
    if ini == fim:
        return None, None, None
    var = snapshots[fim] - snapshots[ini]
    base = snapshots[ini]
    span = (datetime.strptime(fim, "%Y-%m-%d").date()
            - datetime.strptime(ini, "%Y-%m-%d").date()).days
    # normaliza para 30 dias — comparar "variação em 27 dias" com meta mensal engana
    pct = round(var / base * 100 * (30 / span), 2) if base and span else None
    return var, pct, {"de": ini, "ate": fim, "dias": span}
```

**Verify**: `cd collector && uv run python -c "import collect; print('ok')"` → `ok`

### Step 2: Uma curva só, sem degrau

Substitua os passos 3 e 4 por uma construção em três trechos. A regra: **a
medição manda; a estimativa só existe antes dela, e reancorada nela.**

```python
    # 3) A curva, em três trechos — nunca misturando níveis.
    #
    # O bug que isto conserta (03/08/2026): o código escolhia snapshot-ou-estimativa
    # por DIA. Como a estimativa ancorava em HOJE e descia com ganhos brutos, ela
    # ficava ~4.900 abaixo da medição 30 dias atrás; alternar entre as duas produzia
    # um serrote de ±5.000 seguidores em dias alternados. "Precedência do snapshot"
    # tem que valer por TRECHO, não por ponto.
    today = datetime.now(TZ).date()
    series: list[dict] = []

    if snapshots:
        datas_snap = sorted(snapshots)
        primeiro, ultimo = datas_snap[0], datas_snap[-1]

        # 3a) ANTES do primeiro snapshot: estimativa reancorada NELE (não em hoje).
        #     Ancorar em hoje era o que criava o degrau.
        d0 = datetime.strptime(primeiro, "%Y-%m-%d").date()
        if api_gains:
            earliest = min(datetime.strptime(g["date"], "%Y-%m-%d").date() for g in api_gains)
            valor, cur = snapshots[primeiro], d0
            estim = {}
            while cur > earliest:
                prev = cur - timedelta(days=1)
                valor -= gains.get(cur.isoformat(), 0)
                estim[prev.isoformat()] = valor
                cur = prev
            for d in sorted(estim):
                series.append({"date": d, "followers": round(estim[d]), "source": "estimado"})

        # 3b) ENTRE snapshots: interpola LINEARMENTE entre medições vizinhas.
        #     Buraco de coleta não é motivo para trocar de curva.
        for i, d in enumerate(datas_snap):
            series.append({"date": d, "followers": snapshots[d], "source": "snapshot"})
            if i + 1 < len(datas_snap):
                a = datetime.strptime(d, "%Y-%m-%d").date()
                b = datetime.strptime(datas_snap[i + 1], "%Y-%m-%d").date()
                vao = (b - a).days
                if vao > 1:
                    va, vb = snapshots[d], snapshots[datas_snap[i + 1]]
                    for k in range(1, vao):
                        series.append({"date": (a + timedelta(days=k)).isoformat(),
                                       "followers": round(va + (vb - va) * k / vao),
                                       "source": "interpolado"})

        # 3c) DEPOIS do último snapshot: caminha para frente com os ganhos brutos,
        #     marcado como estimativa. Normalmente são 0 ou 1 dias.
        du = datetime.strptime(ultimo, "%Y-%m-%d").date()
        valor, cur = snapshots[ultimo], du
        while cur < today:
            cur = cur + timedelta(days=1)
            valor += gains.get(cur.isoformat(), 0)
            series.append({"date": cur.isoformat(), "followers": round(valor), "source": "estimado"})
    else:
        # Sem NENHUM snapshot: só resta a estimativa ancorada em hoje (o caminho antigo).
        cum = {today.isoformat(): current_followers}
        if api_gains:
            earliest = min(datetime.strptime(g["date"], "%Y-%m-%d").date() for g in api_gains)
            cur = today
            while cur > earliest:
                prev = cur - timedelta(days=1)
                cum[prev.isoformat()] = cum[cur.isoformat()] - gains.get(cur.isoformat(), 0)
                cur = prev
        series = [{"date": d, "followers": round(cum[d]), "source": "estimado"} for d in sorted(cum)]

    series.sort(key=lambda p: p["date"])
```

**Verify (invariante, o teste do Passo 4 cobre)**: em nenhum par de dias
consecutivos a variação pode passar de ~2% do total — conta de 270 mil não ganha
nem perde 5 mil num dia.

### Step 3: Payload novo, honesto nos nomes

Troque o `return` por:

```python
    measured = sorted(snapshots)
    return {
        "series": series,
        "daily_net": api_gains,          # [{date, gain}] — BRUTO; ver o nome do card no front
        "history_since": series[0]["date"] if series else _today(),
        "measured_since": measured[0] if measured else _today(),
        # LÍQUIDO (medição) — pode ser NEGATIVO, e é essa a informação
        "liquido_30d": liquido_30d,
        "liquido_7d": liquido_7d,
        "taxa_mensal_pct": taxa_mensal_pct,
        "janela_medida": base_liquido,   # {de, ate, dias} ou None
        # BRUTO (API) — quantos passaram a seguir; NÃO é crescimento
        "novos_brutos_30d": novos_brutos_30d,
        "novos_brutos_7d": novos_brutos_7d,
        "trend": trend,
        "note": _nota_growth(measured, series),
    }
```

E a nota, também derivada (nunca fixa):

```python
def _nota_growth(measured: list, series: list) -> str:
    """Texto da ressalva, montado do que de fato tem no payload."""
    n_est = sum(1 for p in series if p["source"] == "estimado")
    n_int = sum(1 for p in series if p["source"] == "interpolado")
    partes = []
    if measured:
        partes.append(f"Medição diária própria a partir de {measured[0]}")
    if n_int:
        partes.append(f"{n_int} dia(s) sem coleta, interpolados entre medições vizinhas")
    if n_est:
        partes.append(f"{n_est} dia(s) estimados via follower_count da API")
    partes.append("O crescimento vem da MEDIÇÃO; 'novos follows' vem da API e não "
                  "desconta quem deixou de seguir")
    return ". ".join(partes) + "."
```

⚠️ **Mantenha `net_30d` e `growth_rate_monthly_pct` no payload por um ciclo**,
apontando para os valores LÍQUIDOS, com um comentário dizendo que são nomes
legados. O `dashboard.json` e o front sobem por canais de deploy diferentes
(`deploy-data.sh` × `deploy-manual.sh`) — sem isso, a ordem errada de publicação
deixa os cards com "—".

**Verify**: `cd collector && uv run python -c "import collect; print('ok')"` → `ok`

### Step 4: Teste, sem rede

Crie `collector/test_growth_series.py`, modelado em `collector/test_ga4_arvore.py`
(assert puro, `__main__`, sem framework). Casos obrigatórios:

```python
"""test_growth_series.py — curva de seguidores e KPI de crescimento (plano 163). SEM REDE."""
import collect

def _snaps(pares):
    return dict(pares)

def teste_sem_degrau_entre_trechos():
    """O bug original: alternar snapshot/estimativa produzia salto de ~5.000."""
    snaps = {"2026-06-17": 270388, "2026-07-04": 270986, "2026-08-03": 270781}
    ganhos = [{"date": d, "gain": 160} for d in _dias("2026-06-01", "2026-08-03")]
    s = collect._montar_series(snaps, {g["date"]: g["gain"] for g in ganhos}, ganhos, ...)
    for a, b in zip(s, s[1:]):
        delta = abs(b["followers"] - a["followers"])
        assert delta < 5000, f"degrau de {delta} entre {a['date']} e {b['date']}"

def teste_buraco_vira_interpolacao_nao_estimativa():
    """Dia sem coleta ENTRE duas medições tem de ser interpolado, nunca vir da API."""
    ...
    assert todos_entre_snapshots_sao("snapshot", "interpolado")

def teste_liquido_pode_ser_negativo():
    """Conta que perdeu seguidor tem de REPORTAR perda, não +bruto."""
    snaps = {"2026-07-04": 270986, "2026-08-03": 270781}
    var, pct, base = collect._liquido_medido(snaps, 30)
    assert var == -205, var
    assert pct < 0, pct

def teste_sem_medicao_suficiente_devolve_none():
    assert collect._liquido_medido({"2026-08-03": 270781}, 30) == (None, None, None)

def teste_bruto_e_liquido_sao_campos_diferentes():
    """A regressão que este plano existe para impedir: um virar o outro."""
    ...
```

> Você vai precisar extrair a montagem da série para uma função testável
> (`_montar_series`) em vez de deixá-la inline em `build_growth_series` — faça
> isso, é o que torna o teste possível sem rede.

**Verify**: `cd collector && uv run test_growth_series.py` → todos passam.
**Verify de mutação (obrigatório)**: volte o passo 4 antigo (escolher por dia) e
confirme que `teste_sem_degrau_entre_trechos` **falha**. Desfaça. Teste que passa
com o bug não está testando nada.

### Step 5: Os cards do front dizem o que são

Em `web/app-organico.js`, `renderGrowth()`, substitua o array `cards`:

```js
  // O '+' era FIXO nos dois cards — com número negativo a tela escrevia "+-205".
  const sinal = (v) => (v > 0 ? '+' : '') + nf(v);
  const jm = gr.janela_medida;
  const cards = [
    ['Seguidores', nf((DATA.account || {}).followers), 'users', C.green],
    // LÍQUIDO: o que a conta realmente ganhou ou perdeu. Pode ser negativo.
    [jm ? `Crescimento (${jm.dias}d medidos)` : 'Crescimento',
     gr.liquido_30d != null ? sinal(gr.liquido_30d) : 'medindo…',
     'user-plus', (gr.liquido_30d ?? 0) >= 0 ? C.green : C.red],
    ['Taxa de crescimento',
     gr.taxa_mensal_pct != null ? `${gr.taxa_mensal_pct > 0 ? '+' : ''}${gr.taxa_mensal_pct}%/mês` : 'medindo…',
     'activity', (gr.taxa_mensal_pct ?? 0) >= 0 ? C.violet : C.red],
    // BRUTO: quantos passaram a seguir. NÃO é crescimento — não desconta unfollow.
    ['Novos follows (30d)', gr.novos_brutos_30d != null ? '+' + nf(gr.novos_brutos_30d) : '—',
     'user-check', C.blue],
  ];
```

E o rótulo da barra no gráfico, que hoje diz "Novos/dia" ao lado de uma linha de
seguidores — o leitor assume que a barra é a variação da linha, e não é:

```js
        type: 'bar', label: 'Novos follows/dia (bruto)', yAxisID: 'y1',
```

**Verify**: `node --check web/app-organico.js` → exit 0
**Verify (navegador)**: abra `index.php` e confira:
- [ ] a linha de seguidores é **contínua**, sem serrote;
- [ ] o card de Crescimento mostra o valor medido (hoje seria **−205**, em
      vermelho) e NÃO `+-205`;
- [ ] existe um card separado "Novos follows (30d)" com o bruto;
- [ ] a nota sob o título cita quantos dias foram interpolados/estimados;
- [ ] console sem erro.

## Test plan

- **Novo**: `collector/test_growth_series.py`, 5 casos — sem degrau, buraco vira
  interpolação, líquido negativo, sem medição devolve None, bruto ≠ líquido.
- **Mutação obrigatória** (Passo 4): reintroduzir a escolha por dia tem de quebrar.
- **Fixture real**: o `web/data/dashboard.json` atual serve para conferir a
  invariante do degrau contra dado de produção, sem rede.
- **Navegador** (Passo 5), com a checklist acima registrada no PR.

## Done criteria

- [ ] `cd collector && uv run test_growth_series.py` → todos passam
- [ ] Mutação (voltar a escolha por dia) quebra o teste do degrau — registrado no PR — e foi desfeita
- [ ] `grep -n "net_30d = sum" collector/collect.py` → sem resultado (o nome mentiroso saiu)
- [ ] `grep -n "novos_brutos_30d\|liquido_30d\|janela_medida" collector/collect.py` → presentes
- [ ] `node --check web/app-organico.js` → exit 0
- [ ] `grep -n "'+' + nf(gr" web/app-organico.js` → só no card de bruto
- [ ] Nenhum par de dias consecutivos da `series` varia mais de 2% do total
- [ ] Checklist de navegador preenchida no PR
- [ ] `git status` sem arquivo fora do escopo
- [ ] `plans/README.md` atualizado

## STOP conditions

Pare e reporte se:

- `data/history/followers.jsonl` tiver menos de 2 registros — sem medição não há
  o que consertar, e o caminho é a automação da coleta, não este plano.
- A soma dos ganhos da API for MENOR que a variação medida na mesma janela. Isso
  contradiz a premissa (bruto ≥ líquido) e significa que `follower_count` mudou de
  semântica na Meta — investigue antes de mexer.
- O card de Crescimento ficar positivo com os dados atuais. Com o
  `dashboard.json` de 03/08 ele **tem** que dar −205; positivo significa que o
  líquido continua saindo do bruto.
- Você se pegar preenchendo buracos em `followers.jsonl` para "melhorar" a curva.
  Aquele arquivo é medição; inventar linha lá é fabricar dado.
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: BRUTO e LÍQUIDO são campos diferentes, com
  nomes diferentes, em cards diferentes. Se um dia alguém quiser "simplificar"
  juntando os dois, é esta regressão voltando.
- **O que o revisor deve olhar**: (1) que a estimativa é reancorada no PRIMEIRO
  snapshot, não em hoje — é o que elimina o degrau; (2) que buracos entre
  medições são interpolados e não preenchidos pela API; (3) que o `'+'` fixo saiu
  dos cards que podem ser negativos.
- **Interage com**: a frequência da coleta. Quanto menos buracos em
  `followers.jsonl`, menos interpolação — o conserto funciona com buracos, mas o
  ideal é não os ter. Automatizar a coleta é assunto separado (o operador ainda
  não decidiu o caminho).
- **Adiado de propósito**: a `trend` (7d vs 7d anteriores) continua vindo do
  bruto. Ela mede "estamos atraindo mais gente?", que é pergunta legítima do
  bruto — mas o rótulo "Tendência" ao lado de seguidores pode confundir. Se
  incomodar, renomeie para "Tendência de novos follows" num commit próprio.
