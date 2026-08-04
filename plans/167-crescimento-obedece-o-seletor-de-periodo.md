# Plan 167: o bloco de crescimento passa a obedecer o seletor de período (e o operador enxerga a semana)

> **Executor instructions**: siga o plano passo a passo. Rode toda verificação e
> confirme o resultado esperado antes de seguir. Se cair em alguma "STOP
> condition", pare e reporte — não improvise. NÃO atualize `plans/README.md`;
> quem mantém o índice é o revisor.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 0de39b4..HEAD -- collector/collect.py web/app-organico.js`
> Divergência com os trechos de "Current state" = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: BAIXO — o dado já existe e já é testado; o que muda é qual janela a tela lê.
- **Depends on**: **Plano 163** (já mergeado em `0de39b4` — é dele que vêm
  `_liquido_medido` e o `renderGrowth` atual)
- **Category**: bug (UI que ignora o controle do usuário)
- **Planned at**: commit `0de39b4`, 2026-08-04

## Why this matters

Pedido do operador, verbatim: *"eu preciso do 7 dias, para termos o q foi legal na
última semana"*.

A página **Orgânico** já tem um seletor de período (7 / 14 / 30 / personalizado,
Plano 155) e quase tudo nela obedece: posts campeões, engajamento, retenção,
horários e o diagnóstico de IA são todos recalculados quando o operador troca a
janela.

**O bloco de crescimento é a única exceção — e não por acaso.** Ele está
classificado no código como conteúdo *não-janelado*:

```js
// ---------- static (não-janelado) ----------
function renderStatic() {
  ...
  renderGrowth();
```

`renderGrowth()` roda **uma vez, no boot**, e `applyOrgView()` — o render unificado
que responde ao seletor — **não o chama**. Resultado: o operador clica em "7 dias",
a página inteira vira semana, e os cards de seguidores continuam mostrando 30 dias
sem dizer que continuaram. Pior que não ter o número: é um número certo com o
rótulo errado ao lado de outros que mudaram.

**O dado da semana já existe e já está calculado.** Medido com o histórico real em
04/08/2026:

| janela | variação líquida medida | janela real usada |
|---|---|---|
| 7 dias | **−391** | 27/07 → 03/08 (7 dias exatos) |
| 14 dias | **−395** | 20/07 → 03/08 |
| 30 dias | **−205** | 04/07 → 03/08 |

O `liquido_7d` já sai no payload desde o Plano 163 e **nenhuma linha do front o
lê**. Este plano é essencialmente ligar um fio que já existe nas duas pontas.

> Note o que a semana revela e o mês esconde: **−391 em 7 dias contra −205 em 30**.
> A perda está concentrada na última semana. É exatamente a informação que o
> operador pediu e que a tela hoje não deixa ver.

## Current state

### O que o collector já produz

`collector/collect.py`, fim de `build_growth_series()` (linhas ~392-415):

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
        "janela_medida": janela_medida,   # {de, ate, dias} ou None
        # BRUTO (API) — quantos passaram a seguir; NÃO é crescimento
        "novos_brutos_30d": novos_brutos_30d,
        "novos_brutos_7d": novos_brutos_7d,
        "avg_daily_7d": round(avg_last7, 1),
        "trend": trend,
        "note": _nota_growth(measured, series),
        # nomes legados — apontam para o LÍQUIDO agora. Mantidos por um ciclo: o
        # dashboard.json e o front sobem por canais de deploy diferentes
        # (deploy-data.sh × deploy-manual.sh); sem isso, a ordem errada de
        # publicação deixa os cards com "—".
        "net_30d": liquido_30d,
        "growth_rate_monthly_pct": taxa_mensal_pct,
    }
```

E logo acima dele (linhas ~369-378):

```python
    gain_vals = [g["gain"] for g in api_gains]
    novos_brutos_30d = sum(gain_vals[-30:])
    novos_brutos_7d = sum(gain_vals[-7:])
    ...
    liquido_30d, taxa_mensal_pct, janela_medida = _liquido_medido(snapshots, 30)
    liquido_7d, _, _ = _liquido_medido(snapshots, 7)
```

A função `_liquido_medido(snapshots, dias)` (mesmo arquivo, ~linha 220) devolve
`(variacao, pct_mensal, {"de","ate","dias"})` ou `(None, None, None)` quando não há
medição suficiente. **Ela já é testada** por `collector/test_growth_series.py`.

### A fonte única das janelas

`collector/analyze.py:16` — e `collect.py:26` já faz `import analyze`:

```python
WINDOWS = {"7d": 7, "14d": 14, "30d": 30, "60d": 60, "90d": 90}
```

> **Convenção do repo, importante**: as janelas do painel saem SEMPRE de
> `analyze.WINDOWS`. Não escreva `[7, 14, 30]` na mão em lugar nenhum — foi por
> uma lista escrita à mão que 14d e 60d saíram do ar sem ninguém notar.

### O front

`web/app-organico.js:26`:

```js
let WINDOW = '30d';
```

`web/app-organico.js:87-100` — o boot chama `renderGrowth()` sem argumento, na
seção marcada como não-janelada:

```js
// ---------- static (não-janelado) ----------
function renderStatic() {
  const a = DATA.account || {};
  $('acc-name').textContent = '@' + (a.username || 'coletivo_emaus');
  $('acc-followers').textContent = nf(a.followers) + ' seguidores';
  // logo é o ícone Emaús local (setIdentity no boot) — não usamos mais a URL do IG (expira)
  const upTxt = 'Atualizado em ' + new Date(DATA.generated_at).toLocaleString('pt-BR');
  if ($('updated-at')) $('updated-at').textContent = upTxt;
  if ($('updated-at-m')) $('updated-at-m').textContent = upTxt;

  renderGrowth();
  renderDemographics();
  renderAI();
```

`web/app-organico.js:104-131` — a função, hoje presa em `_30d`:

```js
function renderGrowth() {
  const gr = DATA.growth || {};
  const pts = gr.series || [];
  $('growth-since').textContent = pts.length ? `${dmy(pts[0].date)} → hoje · ${pts.length} dias` : '';
  $('growth-note').innerHTML = gr.note
    ? `<i data-lucide="info" class="w-3.5 h-3.5"></i> ${gr.note}`
    : '';

  // KPIs de crescimento (líquido medido, separado do bruto — plano 163)
  const k = $('growth-kpis');
  k.innerHTML = '';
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

`web/app-organico.js:295-321` — o render unificado, que **não** chama `renderGrowth`:

```js
function setWindow(w) {
  WINDOW = w;
  ORG_RANGE = null;            // clicar num preset cancela o intervalo
  applyOrgView();
}

// Render unificado: usa a janela 7/14/30/60/90 ou, se ORG_RANGE, recompõe os KPIs de série/gráficos
// diários pelo intervalo. Rankings (top/low), retenção, timing e IA seguem SEMPRE na janela.
function applyOrgView() {
  renderDiagRecs(WINDOW);
  const custom = !!(ORG_RANGE && ORG_RANGE.de && ORG_RANGE.ate);
  let win = DATA.analysis.windows[WINDOW];
  const note = $('org-range-note');
  if (custom) {
    const daily = dailyInRange(ORG_RANGE.de, ORG_RANGE.ate);
    win = { ...win, overview: overviewFromDaily(daily), daily };   // série pelo intervalo; resto pela janela
    if (note) note.textContent = `intervalo ${dmy(ORG_RANGE.de)} a ${dmy(ORG_RANGE.ate)} · ${daily.length} dia(s) · posts/retenção/IA seguem na janela ${WINDOW}`;
  } else if (note) { note.textContent = ''; }
  renderKPIs(win);
  renderOverviewChart(win);
  renderEngagement(win);
  renderTop(win);
  renderLow(win);
  renderRetention(win);
  renderTiming(win);
  lucide.createIcons();
}
```

Note a última linha do comentário: *"Rankings (top/low), retenção, timing e IA
seguem SEMPRE na janela"* — no modo personalizado, o resto da página segue a janela
preset. **O crescimento vai seguir a mesma regra**, e isso é consistente, não uma
concessão.

## Commands you will need

| Purpose | Command | Expected |
|---|---|---|
| Importar o módulo | `cd collector && uv run python -c "import collect"` | sem erro |
| Teste do 163 (tem que continuar passando) | `cd collector && uv run test_growth_series.py` | `todos passaram` |
| Teste novo | `cd collector && uv run test_growth_series.py` | inclui os casos novos |
| Sintaxe JS | `node --check web/app-organico.js` | exit 0 |

> **NÃO rode `uv run collect.py`** — ele bate na API do Instagram, GA4 e Meta. Tudo
> aqui é testável sem rede: `_liquido_medido` e `_montar_series` recebem os dados
> por parâmetro.

## Scope

**In scope**:
- `collector/collect.py` — só o bloco de métricas e o `return` de `build_growth_series`
- `collector/test_growth_series.py` — acrescentar casos (não reescrever os existentes)
- `web/app-organico.js` — só `renderGrowth`, a chamada em `renderStatic` e a chamada em `applyOrgView`

**Out of scope**:
- `_liquido_medido`, `_montar_series`, `_nota_growth` — **não mexa na lógica deles.**
  Estão testados e são do Plano 163. Você só vai *chamar* `_liquido_medido` mais vezes.
- `collector/analyze.py` — `WINDOWS` é fonte única, leia mas não altere.
- O gráfico (`renderOverviewChart`) e a série `gr.series` — a linha continua
  mostrando o histórico inteiro de propósito; é assim que se vê a tendência longa.
- Qualquer outra página (`app-gestao.js`, `app-loja.js`, etc.).
- `data/history/*.jsonl` — **nunca editar**. É medição, não regenerável.

## Git workflow

- Branch: `advisor/167-crescimento-por-janela`, criado a partir do **HEAD atual da
  sua worktree após o merge do Passo 0**.
- Um commit para o collector + teste, outro para o front.
- Sem push, sem PR.

## Steps

### Step 0: partir da base certa

Sua worktree nasce de `origin/main`, que ainda **não** tem os planos 163-166. Traga-os:

```bash
git fetch origin
git merge --no-ff origin/worktree-planos-layout-e-org -m "base: planos 163-166 revisados"
git checkout -b advisor/167-crescimento-por-janela
```

**Verify**:

```bash
grep -c "_liquido_medido" collector/collect.py     # esperado: >= 3
cd collector && uv run test_growth_series.py       # esperado: todos passaram
```

**STOP condition**: se o merge der conflito, ou se `test_growth_series.py` não
existir, pare e reporte — você está na base errada e nada abaixo faz sentido.

### Step 1: o collector emite uma entrada por janela

Em `collector/collect.py`, no bloco de métricas de `build_growth_series` (~linhas
369-378), **substitua** as quatro linhas que calculam 7d/30d na mão por um laço
sobre `analyze.WINDOWS`:

```python
    # Uma entrada POR JANELA — o front tem seletor de período (7/14/30, plano 155) e
    # até o 167 o bloco de crescimento ignorava esse seletor: a página inteira virava
    # semana e os cards de seguidores continuavam em 30 dias, sem avisar.
    # As janelas saem de analyze.WINDOWS (fonte única) — nunca de uma lista escrita à
    # mão aqui: foi assim que 14d e 60d sumiram do painel sem ninguém notar.
    gain_vals = [g["gain"] for g in api_gains]
    liquido_por_janela: dict[str, dict] = {}
    novos_brutos_por_janela: dict[str, int] = {}
    for chave, dias in analyze.WINDOWS.items():
        var, pct, jan = _liquido_medido(snapshots, dias)
        liquido_por_janela[chave] = {"liquido": var, "taxa_mensal_pct": pct, "janela": jan}
        novos_brutos_por_janela[chave] = sum(gain_vals[-dias:])

    # Os campos soltos de 30d continuam por compatibilidade — ver a nota de nomes
    # legados no return.
    liquido_30d = liquido_por_janela["30d"]["liquido"]
    taxa_mensal_pct = liquido_por_janela["30d"]["taxa_mensal_pct"]
    janela_medida = liquido_por_janela["30d"]["janela"]
    novos_brutos_30d = novos_brutos_por_janela["30d"]
    liquido_7d = liquido_por_janela["7d"]["liquido"]
    novos_brutos_7d = novos_brutos_por_janela["7d"]
```

⚠️ **Não apague** as variáveis `liquido_30d`, `taxa_mensal_pct`, `janela_medida`,
`novos_brutos_30d`, `liquido_7d`, `novos_brutos_7d` — o `return` mais abaixo usa
todas, e o `avg_daily_7d`/`trend` que vêm depois dependem de `gain_vals`.

E no `return`, acrescente as duas chaves novas logo depois de `"novos_brutos_7d"`:

```python
        # POR JANELA (plano 167) — o que o seletor de período do front consome.
        # Chaves = analyze.WINDOWS: 7d, 14d, 30d, 60d, 90d.
        "liquido_por_janela": liquido_por_janela,
        "novos_brutos_por_janela": novos_brutos_por_janela,
```

**Verify**:

```bash
cd collector && uv run python -c "
import collect, analyze
print('WINDOWS:', sorted(analyze.WINDOWS))
print('import ok')
"
```
**Esperado**: `WINDOWS: ['14d', '30d', '60d', '7d', '90d']` e `import ok`.

### Step 2: prova com o histórico REAL (sem rede)

```bash
cd collector && uv run python - <<'PY'
import json, collect, analyze
s = {}
for ln in open("../data/history/followers.jsonl"):
    if ln.strip():
        r = json.loads(ln)
        if r.get("followers"):
            s[r["date"]] = r["followers"]
print(f"{len(s)} snapshots, {min(s)} -> {max(s)}")
for chave, dias in sorted(analyze.WINDOWS.items(), key=lambda kv: kv[1]):
    var, pct, jan = collect._liquido_medido(s, dias)
    print(f"  {chave:>4} -> liquido={var}  pct={pct}  janela={jan}")
PY
```

**Esperado**: uma linha por janela. As janelas curtas (7d, 14d) têm que devolver
**número, não `None`** — é o pedido do operador. Se 7d vier `None`, veja a STOP
condition abaixo.

**STOP condition**: se `7d` devolver `None`, **pare e reporte o output inteiro**.
Significa que não há dois snapshots próximos o bastante de 7 dias de distância, e
mostrar "medindo…" no card seria o comportamento correto — mas o operador precisa
saber que é a frequência da coleta que está no caminho, não o código.

### Step 3: `renderGrowth` passa a receber a janela

Em `web/app-organico.js`, mude a assinatura e as três leituras:

```js
function renderGrowth(win) {
  const gr = DATA.growth || {};
  const pts = gr.series || [];
  $('growth-since').textContent = pts.length ? `${dmy(pts[0].date)} → hoje · ${pts.length} dias` : '';
  $('growth-note').innerHTML = gr.note
    ? `<i data-lucide="info" class="w-3.5 h-3.5"></i> ${gr.note}`
    : '';

  /* Até o plano 167 este bloco era "não-janelado": rodava uma vez no boot e ficava
     preso em 30 dias enquanto o resto da página seguia o seletor. O operador clicava
     em "7 dias", tudo virava semana, e os seguidores continuavam no mês — número
     certo com o rótulo errado ao lado de outros que mudaram.
     `por` cai para o payload antigo (campos soltos de 30d) quando o dashboard.json
     ainda não foi regerado: código e dado sobem por canais de deploy diferentes. */
  const pj = gr.liquido_por_janela || {};
  const por = pj[win] || { liquido: gr.liquido_30d, taxa_mensal_pct: gr.taxa_mensal_pct, janela: gr.janela_medida };
  const bruto = (gr.novos_brutos_por_janela || {})[win] ?? gr.novos_brutos_30d;

  // KPIs de crescimento (líquido medido, separado do bruto — plano 163)
  const k = $('growth-kpis');
  k.innerHTML = '';
  // O '+' era FIXO nos dois cards — com número negativo a tela escrevia "+-205".
  const sinal = (v) => (v > 0 ? '+' : '') + nf(v);
  const jm = por.janela;
  const cards = [
    ['Seguidores', nf((DATA.account || {}).followers), 'users', C.green],
    // LÍQUIDO: o que a conta realmente ganhou ou perdeu. Pode ser negativo.
    [jm ? `Crescimento (${jm.dias}d medidos)` : 'Crescimento',
     por.liquido != null ? sinal(por.liquido) : 'medindo…',
     'user-plus', (por.liquido ?? 0) >= 0 ? C.green : C.red],
    ['Taxa de crescimento',
     por.taxa_mensal_pct != null ? `${por.taxa_mensal_pct > 0 ? '+' : ''}${por.taxa_mensal_pct}%/mês` : 'medindo…',
     'activity', (por.taxa_mensal_pct ?? 0) >= 0 ? C.violet : C.red],
    // BRUTO: quantos passaram a seguir. NÃO é crescimento — não desconta unfollow.
    [`Novos follows (${win})`, bruto != null ? '+' + nf(bruto) : '—',
     'user-check', C.blue],
  ];
```

O resto da função (o `cards.forEach`, o gráfico) fica **exatamente como está**.

### Step 4: ligar no seletor

Duas mudanças de uma linha cada.

Em `renderStatic()` (~linha 96), passe a janela atual:

```js
  renderGrowth(WINDOW);
```

Em `applyOrgView()` (~linha 313), acrescente a chamada junto das outras — **antes**
de `renderKPIs(win)`, para o bloco de crescimento ficar no topo do fluxo como está
no layout:

```js
  renderGrowth(WINDOW);
  renderKPIs(win);
```

⚠️ Passe **`WINDOW`** (a string `'7d'`), **não** `win` (que é o objeto
`DATA.analysis.windows[WINDOW]`). Trocar os dois faz os cards mostrarem
"medindo…" silenciosamente.

E atualize o comentário de `applyOrgView` para não mentir:

```js
// Render unificado: usa a janela 7/14/30/60/90 ou, se ORG_RANGE, recompõe os KPIs de série/gráficos
// diários pelo intervalo. Rankings (top/low), retenção, timing, IA e o bloco de crescimento
// (plano 167) seguem SEMPRE na janela.
```

**Verify**:

```bash
node --check web/app-organico.js && echo "sintaxe ok"
grep -c "renderGrowth(WINDOW)" web/app-organico.js   # esperado: 2
grep -c "function renderGrowth(win)" web/app-organico.js  # esperado: 1
grep -c "gr.liquido_30d != null" web/app-organico.js # esperado: 0 (saiu do card)
```

### Step 5: teste

Acrescente ao **fim** de `collector/test_growth_series.py` (antes do bloco
`if __name__ == "__main__":`) — **não altere os testes que já existem**:

```python
def teste_uma_entrada_por_janela_de_analyze():
    """As janelas do payload têm de sair de analyze.WINDOWS, nunca de lista à mão
    (foi assim que 14d e 60d sumiram do painel sem ninguém notar). E a janela de 7
    dias tem de existir — é o pedido do operador no plano 167."""
    import analyze
    snaps = {"2026-07-04": 270986, "2026-07-27": 271172, "2026-08-03": 270781}
    por = {}
    for chave, dias in analyze.WINDOWS.items():
        var, pct, jan = collect._liquido_medido(snaps, dias)
        por[chave] = {"liquido": var, "taxa_mensal_pct": pct, "janela": jan}
    assert set(por) == set(analyze.WINDOWS), set(por)
    assert "7d" in por, por.keys()
    # 27/07 -> 03/08 = 7 dias exatos, -391
    assert por["7d"]["liquido"] == -391, por["7d"]
    assert por["7d"]["janela"]["dias"] == 7, por["7d"]


def teste_semana_e_mes_podem_discordar():
    """O motivo de existir o seletor: a semana pode ser MUITO pior que o mês, e com
    um só número o operador não vê. Medido em 04/08/2026: -391 em 7d, -205 em 30d."""
    snaps = {"2026-07-04": 270986, "2026-07-27": 271172, "2026-08-03": 270781}
    sete, _, _ = collect._liquido_medido(snaps, 7)
    trinta, _, _ = collect._liquido_medido(snaps, 30)
    assert sete == -391 and trinta == -205, (sete, trinta)
    assert sete < trinta, "a semana tem de poder ser pior que o mês"
```

**Verify**: `cd collector && uv run test_growth_series.py` → `todos passaram`, com
os **7** casos listados (5 do plano 163 + 2 novos).

**Verify de mutação (obrigatório)**: troque `analyze.WINDOWS.items()` no Passo 1
por uma lista à mão `[("7d",7),("30d",30)]` e confirme que
`teste_uma_entrada_por_janela_de_analyze` **falha**. Desfaça. Registre no relatório.

### Step 6: navegador (faça o que der; não invente o resto)

Você provavelmente **não** consegue abrir o painel nesta worktree (precisa de
`painel-config.php` acima do docroot, que é gitignored). Se conseguir:

1. Abra o Orgânico, clique em **7 dias**.
2. O card de Crescimento tem que mudar de valor **e** de rótulo — `(7d medidos)`.
3. O card "Novos follows" tem que dizer `(7d)`.
4. Volte para 30 dias: os valores voltam.
5. Console sem erro.

Se não conseguir, **diga isso no relatório** e liste o que ficou por conferir.

## Done criteria (checáveis por máquina)

```bash
cd collector && uv run test_growth_series.py            # todos passaram, 7 casos
cd collector && uv run test_ai_required.py              # ok (não pode ter quebrado)
cd collector && uv run python -c "import collect"       # sem erro
cd .. && node --check web/app-organico.js               # exit 0
grep -c "renderGrowth(WINDOW)"        web/app-organico.js   # 2
grep -c "liquido_por_janela"          web/app-organico.js   # >= 1
grep -c "liquido_por_janela"          collector/collect.py  # >= 3
grep -c "analyze.WINDOWS"             collector/collect.py  # >= 1
grep -c "for chave, dias in \[\|for k, d in \[" collector/collect.py  # 0 (nada de lista à mão)
git status --short                                      # nada fora do escopo
```

## Test plan

- **Novos**: 2 casos em `collector/test_growth_series.py` — janelas vêm de
  `analyze.WINDOWS` e existe 7d; semana e mês podem discordar em magnitude.
- **Regressão**: os 5 casos do Plano 163 têm que continuar passando sem edição.
- **Mutação obrigatória** (Passo 5): lista de janelas escrita à mão tem que quebrar.
- **Navegador** (Passo 6), na medida do possível.

## STOP conditions

Pare e reporte se:

- O merge do Passo 0 der conflito.
- `_liquido_medido(snapshots, 7)` devolver `None` com o histórico real — reporte o
  output do Passo 2 inteiro. O código estaria certo; o problema seria a frequência
  da coleta, e é decisão do operador.
- Você se pegar mudando `_liquido_medido`, `_montar_series` ou `_nota_growth`. Eles
  são do Plano 163, estão testados, e este plano só os **chama** mais vezes.
- Você se pegar editando `data/history/followers.jsonl`. É medição; inventar linha
  ali é fabricar dado.
- Os trechos de "Current state" não baterem com o código.

## Maintenance notes

- **A regra que este plano firma**: se a página tem seletor de período, TODO bloco
  numérico dela obedece o seletor. Um bloco "não-janelado" no meio de uma página
  janelada é um número certo com rótulo errado.
- **`analyze.WINDOWS` é a fonte única das janelas.** Se alguém acrescentar uma
  janela lá, ela aparece sozinha no payload. Uma lista escrita à mão em
  `collect.py` recria o bug que sumiu com 14d e 60d.
- **O que o revisor deve olhar**: (1) que `applyOrgView` passa `WINDOW` (string) e
  não `win` (objeto); (2) que o fallback para os campos soltos de 30d continua lá —
  é o que segura a tela quando o código sobe antes do `dashboard.json`; (3) que os
  5 testes do 163 não foram tocados.
- **Interage com a frequência da coleta.** Quanto mais esparso o
  `followers.jsonl`, mais provável que a janela de 7 dias caia em `None` e o card
  diga "medindo…". O rótulo `(Nd medidos)` sempre diz a janela real usada, então a
  tela nunca mente — mas a experiência melhora com coleta diária.
