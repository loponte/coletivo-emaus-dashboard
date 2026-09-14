# Plano 280 — Bloco B ganha clique: canal × página no GA4 (Tráfego Total, rodada 3)

> **Para o executor (Programador + FrontEnd Designer):** use `superpowers:subagent-driven-development`
> ou `superpowers:executing-plans`, tarefa por tarefa. Passos com `- [ ]`. Seu contexto ZEROU:
> leia este arquivo inteiro e o "Contexto" antes de tocar em qualquer coisa. Não assuma nada das
> rodadas 1/2 — está tudo aqui.

**Objetivo:** o card de canal do Bloco B ("Pago Meta", "Busca-direto", …) da aba *Tráfego total*
passa a abrir um drawer com as **páginas (e produtos) que aquele canal visitou**, com views e
sessões por página, vindo de um relatório novo do GA4 (canal × página) que o coletor passa a
puxar todo dia.

**Arquitetura:** 3 camadas, na ordem: (1) `collector/ga4_api.py` faz UMA chamada nova por
janela (`sessionDefaultChannelGroup × pagePath`) e guarda em `windows.<j>.channel_pages` do RAW;
(2) `collector/ga4_analyze.py` reduz isso a `windows.<j>.canais_paginas` no `ga4.json`
publicado (top 30 páginas por canal GA4, com o produto casado pela mesma `page_to_prod` que o
cross já usa); (3) `web/api/relatorios_trafego.php` expõe `detalhe=canal&canal=<id macro>`
no mesmo padrão de `detalhe=meta`, e `web/app-relatorios-numeros.js` liga o card ao drawer que
já existe (`ttAbrir`). Snapshot velho (sem `canais_paginas`) → o front mantém os cards estáticos
com o aviso de hoje. Nada de front lê `ga4.json` direto: só a API, no servidor.

**Stack:** Python 3 (`uv run`, `requests`), PHP 8, JS vanilla, bash + `php -S` + sqlite3 nos
testes. Sem dependência nova.

**Spec / origem:** nota Maestri `PlanoTrafegoTotalR2` (seção 2, "Bloco B — NÃO DÁ PRA FAZER
AGORA") e o pedido do operador em 14/09 (rodada 3, item 1). Este arquivo é a spec.

## Contexto (o que já existe, provado em 14/09)

- Plano 279 (commit `c302a45`) + rodada 2 (`5aa6584`, `0d0d4c8`) estão em `main`: aba
  *Tráfego total* em Relatórios, endpoint `web/api/relatorios_trafego.php` com 3 blocos
  (A origem do pedido / B canal de sessão / C divergência), drawer para A e C, 39 checks em
  `deploy/test-relatorios-trafego.sh`. Bloco B hoje é card estático com aviso âmbar.
- `ga4.json` (1,37 MB, gerado 14/09 09:08) tem por janela: `cross` (produto × página),
  `channels` (canal agregado: 11–13 canais) — **nunca cruzados**.
- **Sonda real da API (14/09, só-leitura, script em `$CLAUDE_JOB_DIR/tmp/probe_canal_pagina.py`):**
  `runReport` com `dimensions=[sessionDefaultChannelGroup, pagePath]`,
  `metrics=[screenPageViews, sessions, activeUsers]`, janela 30d, `limit=10000`:
  - **3.792 linhas**, custo **2 tokens** (`propertyQuota`: 199.617 restantes de 200.000/dia;
    39.898 de 40.000/hora; 13.998 de 14.000/hora por projeto). Cinco janelas = ~10 tokens/dia.
    Hoje o coletor faz 10 chamadas/dia ao GA4; passa a 15. Irrelevante para quota.
  - Linhas por canal (30d): Organic Search 761, Paid Social 585, Direct 562, Referral 459,
    Unassigned 428, Organic Social 338, Organic Shopping 226, Email 154, Paid Search 119,
    AI Assistant 89, Cross-network 58, Organic Video 12, Paid Other 1.
  - Top Paid Social (views / sessões / usuários): `/buscar` 2267/1667/1444,
    `/mais-vendidos` 1786/1149/971, `/outlet` 2644/1119/861,
    `/camiseta-oversized-freedom` 1205/1043/812 …
  - 🔴 **`sessions` por página NÃO soma o total do canal**: Paid Social soma 24.821 por
    página contra 11.236 no relatório de canal puro (uma sessão passa por várias páginas).
    A tela tem de dizer isso e NUNCA mostrar "total" somando a coluna de sessões.
- `ga4.json` é lido só no servidor (`web/api/relatorios_trafego.php`, `web/api/trafego.php`);
  nenhum JS baixa o arquivo. Crescer ~300 KB (13 canais × 30 páginas × 5 janelas) não pesa
  no navegador.
- CI `.github/workflows/testes.yml` roda `collector/test_*.py` um a um com `uv run` e **trava
  a contagem em 23 arquivos** (linha 68). Teste novo exige 23 → 24 + comentário.
- Convenções que já morderam: `numero` de pedido é TEXTO; `session_write_close()` antes de
  I/O longo (já está no endpoint); testes validam valor EXATO (nunca smoke test); Codex/Chrome
  não se aplicam aqui (sem navegador neste plano).

## Restrições globais

- Só-leitura no GA4 (`analytics.readonly`); nenhuma chamada extra além da 1/janela descrita.
- RAW antigo (sem `channel_pages`) e snapshot antigo (sem `canais_paginas`) continuam válidos:
  coletor não quebra, endpoint responde 503 explícito no detalhe e o payload principal
  informa `detalhe_disponivel:false`; o front mantém o comportamento de hoje.
- Sem inventar dado: `produto` só quando a página casa com `page_to_prod`; senão `null`.
- Rótulos macro do Bloco B não mudam: `pago_meta`, `pago_google`, `organico_redes`,
  `busca_direto`, `sem_atribuicao` (definidos em `$macro` no endpoint).
- Tudo em PT-BR com acentos; comentários de código explicam o PORQUÊ (padrão do repo).
- Commits pequenos, mensagem em PT-BR, sem `Co-Authored-By` (regra do CLAUDE.md global).

## Mapa de arquivos

| Arquivo | Responsabilidade neste plano |
|---|---|
| `collector/ga4_api.py` | `_rows` ganha `order_by`; nova `_channel_pages`; `collect_all` grava `channel_pages` |
| `collector/ga4_analyze.py` | constante `TOP_PAGINAS_POR_CANAL=30`; nova `_canais_paginas`; `_cross_window` devolve `canais_paginas` |
| `collector/test_ga4_canais_paginas.py` | NOVO — 4 asserts sem rede |
| `.github/workflows/testes.yml` | 23 → 24 |
| `web/api/relatorios_trafego.php` | `$macro` sobe pro topo; `detalhe=canal`; `canal_sessao.detalhe_disponivel` |
| `deploy/test-relatorios-trafego.sh` | fixture `canais_paginas` + 9 checks novos |
| `web/app-relatorios-numeros.js` | card do Bloco B vira botão quando disponível; `ttAbrirCanal` + `ttTabelaPaginas`; aviso condicional |

Tarefas 1–3 = Programador (coletor). Tarefas 4–5 = Programador (endpoint). Tarefa 6 = FrontEnd
Designer (só depois da 5 mergeada ou no mesmo worktree). Tarefa 7 = Git Manager.

---

### Tarefa 1: coletor — relatório canal × página (`collector/ga4_api.py`)

**Arquivos:**
- Modificar: `collector/ga4_api.py:125-139` (`_rows`), `:155-157` (após `_channels`), `:171` (`collect_all`)

**Interfaces:**
- Produz: `_channel_pages(dr: dict, limit: int = 10000) -> list[dict]` com itens
  `{"channel": str, "page_path": str, "views": int, "sessoes": int, "usuarios": int}`, e a
  chave `windows.<janela>.channel_pages` no RAW que `collect_all()` devolve.

- [ ] **Passo 1: `_rows` aceita ordenação** (sem isso, se a janela de 90d passar do `limit`,
  perderíamos justamente as páginas de topo). Trocar a assinatura e o corpo:

```python
def _rows(dims: list[str], metrics: list[str], dr: dict, limit: int,
          order_by: str | None = None) -> list[tuple]:
    """Roda um runReport e devolve [(dimensionValues[], metricValues[])]. Levanta em erro.
    `order_by`: nome de MÉTRICA para ordenar desc — garante que um `limit` corta a cauda,
    nunca o topo (rodada 3 do Plano 279: canal × página tem ~3.800 linhas em 30d)."""
    body = {"dimensions": [{"name": n} for n in dims],
            "metrics": [{"name": n} for n in metrics],
            "dateRanges": [dr], "limit": str(limit)}
    if order_by:
        body["orderBys"] = [{"metric": {"metricName": order_by}, "desc": True}]
    data = _run_report(body)
```
(o resto da função fica igual.)

- [ ] **Passo 2: nova função logo abaixo de `_channels`:**

```python
def _channel_pages(dr: dict, limit: int = 10000) -> list[dict]:
    """Canal × página (Plano 280). Sondado em 14/09/2026: 3.792 linhas em 30d por 2 tokens
    de quota. ATENÇÃO: `sessoes` aqui é "sessões que passaram por esta página" — uma sessão
    visita várias páginas, então a soma por canal NÃO fecha com `_channels` (24.821 vs 11.236
    em Paid Social, medido). Quem consome não pode somar esta coluna."""
    rows = _rows(["sessionDefaultChannelGroup", "pagePath"],
                 ["screenPageViews", "sessions", "activeUsers"], dr, limit, order_by="sessions")
    return [{"channel": dv[0], "page_path": dv[1], "views": _int(mv[0]),
             "sessoes": _int(mv[1]), "usuarios": _int(mv[2])} for dv, mv in rows]
```

- [ ] **Passo 3: `collect_all` grava a chave nova** (linha 171):

```python
            out["windows"][label] = {"pages": _pages(dr), "channels": _channels(dr),
                                     "channel_pages": _channel_pages(dr)}
```

- [ ] **Passo 4: provar com a API real (só-leitura, credencial em `collector/.env`):**

Rodar:
```bash
cd collector && uv run python -c "
import ga4_api as G; dr=G._date_range(7); r=G._channel_pages(dr)
print(len(r), r[0]); print(sorted({x['channel'] for x in r}))"
```
Esperado: primeira linha com `sessoes` maior ou igual à segunda (ordenado), canais conhecidos
(`Paid Social`, `Organic Search`, …), e o comando termina sem `RuntimeError`.

- [ ] **Passo 5: commit**

```bash
git add collector/ga4_api.py
git commit -m "Plano 280: coletor puxa canal × página do GA4 (1 chamada por janela, ordenada por sessões)"
```

---

### Tarefa 2: análise — `canais_paginas` no `ga4.json` (`collector/ga4_analyze.py`)

**Arquivos:**
- Modificar: `collector/ga4_analyze.py:37` (constantes), `:209-309` (`_cross_window`)
- Teste: `collector/test_ga4_canais_paginas.py` (NOVO)

**Interfaces:**
- Consome: `ga4_win["channel_pages"]` (Tarefa 1) e `page_to_prod` (já existe em `_product_maps`).
- Produz: `windows.<j>.canais_paginas` =
  `{ "<canal GA4>": { "paginas_total": int, "paginas": [ {"page": str, "views": int, "sessoes": int, "usuarios": int, "produto": {"produto_id": str, "nome": str, "sku": str} | null } ] } }`
  ordenado por `sessoes` desc, no máximo `TOP_PAGINAS_POR_CANAL` por canal. RAW sem
  `channel_pages` → `{}`.

- [ ] **Passo 1: escrever o teste (falha antes):** criar `collector/test_ga4_canais_paginas.py`

```python
"""Canal × página do GA4 reduzido a top-N por canal, com produto casado (Plano 280). SEM REDE.

Roda com: uv run test_ga4_canais_paginas.py
"""
import ga4_analyze as G

LOJA = {"catalog": {
    "1": {"apelido": "/camiseta-alva", "nome": "Camiseta Alva", "sku": "ALVA", "ativo": True},
}}


def teste_agrupa_normaliza_e_casa_produto():
    ga4_raw = {"windows": {"30d": {"channel_pages": [
        {"channel": "Paid Social", "page_path": "/camiseta-alva", "views": 10, "sessoes": 8, "usuarios": 7},
        {"channel": "Paid Social", "page_path": "/camiseta-alva?utm=x", "views": 5, "sessoes": 4, "usuarios": 3},
        {"channel": "Paid Social", "page_path": "/buscar", "views": 30, "sessoes": 20, "usuarios": 15},
        {"channel": "Direct", "page_path": "/", "views": 2, "sessoes": 2, "usuarios": 2},
    ]}}}
    out = G.analyze(ga4_raw, LOJA)["windows"]["30d"]["canais_paginas"]
    ps = out["Paid Social"]
    assert ps["paginas_total"] == 2, ps                       # a ?utm= colapsou na mesma página
    assert ps["paginas"][0]["page"] == "/buscar", ps          # ordenado por sessões desc
    assert ps["paginas"][0]["produto"] is None, ps            # /buscar não é produto: não inventa
    alva = ps["paginas"][1]
    assert (alva["views"], alva["sessoes"], alva["usuarios"]) == (15, 12, 10), alva
    assert alva["produto"] == {"produto_id": "1", "nome": "Camiseta Alva", "sku": "ALVA"}, alva
    assert out["Direct"]["paginas_total"] == 1, out


def teste_top_n_corta_a_cauda_mas_conta_o_total():
    antes = G.TOP_PAGINAS_POR_CANAL
    G.TOP_PAGINAS_POR_CANAL = 2
    try:
        ga4_raw = {"windows": {"7d": {"channel_pages": [
            {"channel": "Direct", "page_path": f"/p{i}", "views": i, "sessoes": i, "usuarios": i}
            for i in range(1, 6)]}}}
        d = G.analyze(ga4_raw, {})["windows"]["7d"]["canais_paginas"]["Direct"]
        assert d["paginas_total"] == 5, d
        assert [p["page"] for p in d["paginas"]] == ["/p5", "/p4"], d
    finally:
        G.TOP_PAGINAS_POR_CANAL = antes


def teste_raw_antigo_sem_channel_pages():
    out = G.analyze({"windows": {"30d": {"pages": [], "channels": []}}}, {})
    assert out["windows"]["30d"]["canais_paginas"] == {}, out


if __name__ == "__main__":
    teste_agrupa_normaliza_e_casa_produto()
    teste_top_n_corta_a_cauda_mas_conta_o_total()
    teste_raw_antigo_sem_channel_pages()
    print("OK test_ga4_canais_paginas")
```

- [ ] **Passo 2: rodar e ver falhar**

Rodar: `cd collector && uv run test_ga4_canais_paginas.py`
Esperado: `KeyError: 'canais_paginas'` (ou `AttributeError: TOP_PAGINAS_POR_CANAL`).

- [ ] **Passo 3: implementar.** Depois de `MIN_VIEWS = 30` (linha 37):

```python
TOP_PAGINAS_POR_CANAL = 30  # Plano 280: cauda de ~760 páginas/canal não cabe no ga4.json nem no drawer
```

Nova função, antes de `_cross_window`:

```python
def _canais_paginas(ga4_win: dict, page_to_prod: dict) -> dict:
    """Plano 280: {canal GA4: {paginas_total, paginas[top N por sessões]}}. Normaliza a página
    (query/âncora/barra final fora — mesma régua do cross) e casa produto pela mesma
    `page_to_prod`. `sessoes` é por página e NÃO soma o total do canal (uma sessão vê várias
    páginas); `paginas_total` conta as páginas distintas ANTES do corte, para a tela dizer
    "top 30 de 761" em vez de fingir que a lista é tudo."""
    por_canal: dict = {}
    for r in ga4_win.get("channel_pages", []) or []:
        canal = str(r.get("channel") or "")
        pg = _norm_page(r.get("page_path"))
        if not canal or not pg:
            continue
        m = por_canal.setdefault(canal, {}).setdefault(pg, {"page": pg, "views": 0, "sessoes": 0, "usuarios": 0})
        m["views"] += int(r.get("views") or 0)
        m["sessoes"] += int(r.get("sessoes") or 0)
        m["usuarios"] += int(r.get("usuarios") or 0)
    out: dict = {}
    for canal, paginas in por_canal.items():
        rows = sorted(paginas.values(), key=lambda m: (-m["sessoes"], -m["views"], m["page"]))
        top = rows[:TOP_PAGINAS_POR_CANAL]
        for m in top:
            p = page_to_prod.get(m["page"])
            m["produto"] = None if not p else {"produto_id": p["produto_id"], "nome": p["nome"], "sku": p["sku"]}
        out[canal] = {"paginas_total": len(rows), "paginas": top}
    return out
```

No `return` de `_cross_window` (linha 309), acrescentar a chave depois de `"channels"`:

```python
            "channels": ga4_win.get("channels", []),
            "canais_paginas": _canais_paginas(ga4_win, page_to_prod)}
```

- [ ] **Passo 4: rodar os testes do GA4 (novo + os 2 que já existem)**

Rodar: `cd collector && uv run test_ga4_canais_paginas.py && uv run test_ga4_sessoes.py && uv run test_ga4_arvore.py`
Esperado: `OK test_ga4_canais_paginas`, `OK test_ga4_sessoes`, e o OK do arvore.

- [ ] **Passo 5: destravar o CI.** Em `.github/workflows/testes.yml:68-69`, `23` → `24` nos dois
lugares e acrescentar, na lista de comentários logo acima:

```yaml
          # 23 -> 24 no Plano 280 (test_ga4_canais_paginas.py, canal × página do GA4
          # reduzido a top-N com produto casado; RAW antigo sem a chave não quebra).
```

- [ ] **Passo 6: gerar um `ga4.json` de verdade e conferir o tamanho** (sem publicar — o
`collect.py` completo é do Actions; aqui só a parte GA4, em arquivo temporário):

```bash
cd collector && uv run python -c "
import json, ga4_api, ga4_analyze, loja_api
raw = ga4_api.collect_all(); lr = loja_api.collect_all()
body = ga4_analyze.analyze(raw, lr if lr.get('status')=='ok' else {})
open('/tmp/ga4-280.json','w').write(json.dumps(body, ensure_ascii=False))
w = body['windows']['30d']['canais_paginas']
print('canais:', len(w), '| Paid Social total:', w['Paid Social']['paginas_total'], '| top:', w['Paid Social']['paginas'][0])
" && ls -la /tmp/ga4-280.json web/data/ga4.json 2>/dev/null
```
Esperado: `Paid Social total` na casa das centenas (585 em 14/09), `top` = `/buscar` ou
similar com `produto: None`, e o arquivo novo até ~1,8 MB (o atual tem 1,37 MB).
**Não copiar por cima de `web/data/ga4.json`** — a coleta do Actions grava o de verdade
amanhã (06:13) e o `deploy-data.sh` publica.

- [ ] **Passo 7: commit**

```bash
git add collector/ga4_analyze.py collector/test_ga4_canais_paginas.py .github/workflows/testes.yml
git commit -m "Plano 280: ga4.json ganha canais_paginas (top 30 por canal, produto casado); CI 23→24 testes"
```

---

### Tarefa 3: endpoint — `detalhe=canal` (`web/api/relatorios_trafego.php`)

**Arquivos:**
- Modificar: `web/api/relatorios_trafego.php:25` (validação), `:55` (antes do bloco `detalhe === 'meta'`), `:137-155` (`$macro`), `:176` (`canal_sessao`)
- Teste: `deploy/test-relatorios-trafego.sh:24-26` (fixture) e antes da linha 103

**Interfaces:**
- Consome: `ga4.json → windows.<j>.canais_paginas` (Tarefa 2) e `windows.<j>.channels`.
- Produz: `GET api/relatorios_trafego.php?janela=30d&detalhe=canal&canal=pago_meta` →
  `{ok, janela, de, ate, canal, rotulo, grupos: [ {canal_ga4, sessoes_canal, paginas_total, linhas: [{page, produto|null, views, sessoes, usuarios}]} ]}`
  (um grupo por canal GA4 do macro, ordenados por `sessoes_canal` desc). Payload principal
  ganha `canal_sessao.detalhe_disponivel: bool`.

- [ ] **Passo 1: escrever os checks (falham antes).** Em `deploy/test-relatorios-trafego.sh`,
trocar a fixture das linhas 24–26 por uma que traga `canais_paginas`:

```bash
cat > "$W/data/ga4.json" <<'JSON'
{"status":"ok","windows":{"30d":{"channels":[{"channel":"Paid Social","sessions":40},{"channel":"Paid Search","sessions":10},{"channel":"Organic Social","sessions":5},{"channel":"Organic Search","sessions":20},{"channel":"Direct","sessions":10},{"channel":"Referral","sessions":4}],
 "canais_paginas":{
  "Paid Social":{"paginas_total":3,"paginas":[{"page":"/buscar","views":30,"sessoes":25,"usuarios":20,"produto":null},{"page":"/camiseta-alva","views":12,"sessoes":9,"usuarios":8,"produto":{"produto_id":"1","nome":"Camiseta Alva","sku":"ALVA"}}]},
  "Organic Search":{"paginas_total":1,"paginas":[{"page":"/","views":7,"sessoes":6,"usuarios":6,"produto":null}]},
  "Direct":{"paginas_total":1,"paginas":[{"page":"/outlet","views":9,"sessoes":8,"usuarios":7,"produto":null}]},
  "Referral":{"paginas_total":1,"paginas":[{"page":"/x","views":1,"sessoes":1,"usuarios":1,"produto":null}]}}}}}
JSON
```

E antes da linha `if [ "$falhas" = 0 ]` (103), os checks:

```bash
# ---- drill-down do Bloco B: páginas por canal GA4 (Plano 280) ----
check 'payload principal diz que o detalhe por canal existe' "$(get 'janela=30d')$(q "d['canal_sessao']['detalhe_disponivel']")" '200True'
check 'detalhe=canal pago_meta responde' "$(get 'janela=30d&detalhe=canal&canal=pago_meta')" '200'
check 'pago_meta traz 1 grupo (Paid Social) com o total de sessões do canal' "$(q "[(g['canal_ga4'], g['sessoes_canal'], g['paginas_total'], len(g['linhas'])) for g in d['grupos']]")" "[('Paid Social', 40, 3, 2)]"
check 'linha de produto passa o produto inteiro; /buscar fica null' "$(q "(d['grupos'][0]['linhas'][1]['produto']['sku'], d['grupos'][0]['linhas'][0]['produto'])")" "('ALVA', None)"
check 'busca_direto junta Organic Search + Direct, um grupo cada, ordenado por sessões do canal' "$(get 'janela=30d&detalhe=canal&canal=busca_direto')$(q "[g['canal_ga4'] for g in d['grupos']]")" "200['Organic Search', 'Direct']"
check 'sem_atribuicao recebe o canal desconhecido (Referral)' "$(get 'janela=30d&detalhe=canal&canal=sem_atribuicao')$(q "[g['canal_ga4'] for g in d['grupos']]")" "200['Referral']"
check 'canal macro sem página coletada devolve grupos vazios, não erro' "$(get 'janela=30d&detalhe=canal&canal=pago_google')$(q "d['grupos']")" '200[]'
check 'canal inválido' "$(get 'janela=30d&detalhe=canal&canal=xpto')" '400'
check 'detalhe=canal exige papel relatorios' "$(curl -s -o /dev/null -w '%{http_code}' -b 'PAINELSID=vend' "http://127.0.0.1:$PORT/api/relatorios_trafego.php?janela=30d&detalhe=canal&canal=pago_meta")" '403'
# snapshot ANTIGO (sem canais_paginas): a tela não pode fingir que dá pra clicar
cat > "$W/data/ga4.json" <<'JSON'
{"status":"ok","windows":{"30d":{"channels":[{"channel":"Paid Social","sessions":40}]}}}
JSON
check 'snapshot antigo: detalhe_disponivel=false' "$(get 'janela=30d')$(q "d['canal_sessao']['detalhe_disponivel']")" '200False'
check 'snapshot antigo: detalhe=canal responde 503 explícito' "$(get 'janela=30d&detalhe=canal&canal=pago_meta')$(q "d['error']")" '503detalhe por canal ainda não coletado'
```

- [ ] **Passo 2: rodar e ver falhar**

Rodar: `bash deploy/test-relatorios-trafego.sh`
Esperado: os 39 antigos `ok`; os novos falham (`detalhe inválido` / KeyError em
`detalhe_disponivel`).

- [ ] **Passo 3: implementar.**

(a) Linha 25 — aceitar o valor novo:

```php
if ($detalhe !== '' && !in_array($detalhe, ['origem', 'meta', 'canal'], true)) json_out(['ok' => false, 'error' => 'detalhe inválido'], 400);
```

(b) Mover a definição de `$macro` e `$conhecidos` (hoje nas linhas ~137–144) para ANTES do
bloco `if ($detalhe === 'meta')` (linha 55), sem mudar o conteúdo — o detalhe por canal
precisa do mapa macro→canais GA4 e não pode duplicá-lo. Deixar este comentário em cima:

```php
/* Mapa macro → canais GA4. Vive aqui em cima porque o drill-down por canal (Plano 280)
 * e o agregado do Bloco B usam o MESMO mapa — duas cópias divergiriam na primeira edição. */
```

(c) Logo depois do bloco `detalhe === 'meta'` (que termina no `json_out`), e ANTES de
`$pdo = clientes_db();` — o detalhe por canal também não precisa do SQLite:

```php
/* Bloco B (Plano 280): páginas que cada canal GA4 visitou, do snapshot ga4.json. Um grupo
 * por canal GA4 do macro (Busca-direto = Organic Search + Direct, cada um com a sua lista):
 * somar as duas listas numa só mentiria em `paginas_total` (a mesma página aparece nas duas).
 * `sessoes` é por página e NÃO soma o total do canal — o total vem de `channels`. */
if ($detalhe === 'canal') {
  $canalId = (string)($_GET['canal'] ?? '');
  if (!isset($macro[$canalId])) json_out(['ok' => false, 'error' => 'canal inválido'], 400);
  $cp = $ga4Janela['canais_paginas'] ?? null;
  if (!is_array($cp) || !$cp) json_out(['ok' => false, 'error' => 'detalhe por canal ainda não coletado'], 503);
  $sessoesPorCanal = [];
  foreach (($ga4Janela['channels'] ?? []) as $l) $sessoesPorCanal[(string)($l['channel'] ?? '')] = (int)($l['sessions'] ?? 0);
  $alvo = $canalId === 'sem_atribuicao'
    ? array_values(array_filter(array_keys($cp), fn($c) => !isset($conhecidos[$c])))
    : $macro[$canalId]['canais'];
  $grupos = [];
  foreach ($alvo as $canalGa4) {
    if (!isset($cp[$canalGa4])) continue;
    $grupos[] = [
      'canal_ga4' => $canalGa4,
      'sessoes_canal' => $sessoesPorCanal[$canalGa4] ?? 0,
      'paginas_total' => (int)($cp[$canalGa4]['paginas_total'] ?? 0),
      'linhas' => array_map(static fn($p) => [
        'page' => (string)($p['page'] ?? ''),
        'produto' => is_array($p['produto'] ?? null) ? [
          'produto_id' => (string)($p['produto']['produto_id'] ?? ''),
          'nome' => (string)($p['produto']['nome'] ?? ''),
          'sku' => (string)($p['produto']['sku'] ?? '')] : null,
        'views' => (int)($p['views'] ?? 0), 'sessoes' => (int)($p['sessoes'] ?? 0), 'usuarios' => (int)($p['usuarios'] ?? 0),
      ], $cp[$canalGa4]['paginas'] ?? []),
    ];
  }
  usort($grupos, static fn($a, $b) => $b['sessoes_canal'] <=> $a['sessoes_canal']);
  json_out(['ok' => true, 'janela' => $janela, 'de' => $de, 'ate' => $ate, 'canal' => $canalId,
    'rotulo' => $macro[$canalId]['rotulo'], 'grupos' => $grupos]);
}
```

Atenção: `$macro[$canalId]['canais']` para `sem_atribuicao` é `[]` no mapa e é preenchido
dinamicamente no agregado; por isso o `if` especial acima usa as chaves de `canais_paginas`
que não estão em `$conhecidos`.

(d) Linha 176 — o payload principal avisa se dá pra clicar:

```php
  'canal_sessao' => ['total_sessoes' => $totalSessoes, 'linhas' => $canais,
    'detalhe_disponivel' => !empty($ga4Janela['canais_paginas'])],
```

- [ ] **Passo 4: `php -l` e rodar tudo**

Rodar: `php -l web/api/relatorios_trafego.php && bash deploy/test-relatorios-trafego.sh`
Esperado: `TODOS OS CHECKS PASSARAM` (39 + 11 = 50 checks).

- [ ] **Passo 5: RBAC já coberto** — `test-papeis-trafego.php` continua verde:
`php deploy/test-papeis-trafego.php`.

- [ ] **Passo 6: commit**

```bash
git add web/api/relatorios_trafego.php deploy/test-relatorios-trafego.sh
git commit -m "Plano 280: relatorios_trafego expõe detalhe=canal (páginas por canal GA4) e detalhe_disponivel"
```

---

### Tarefa 4: front — o card do Bloco B abre o drawer (`web/app-relatorios-numeros.js`)

**Arquivos:**
- Modificar: `web/app-relatorios-numeros.js:241-250` (cards + aviso), `:261` (handlers), depois de `ttTabelaAds` (`:414-434`)

**Interfaces:**
- Consome: `canal_sessao.detalhe_disponivel`, `canal_sessao.linhas[].{id,rotulo,sessoes,percentual}` e
  `detalhe=canal` (Tarefa 3). Reusa `ttCard`, `ttAbrir`, `ttSecao`, `TT_SEQ`, `REL_JAN`, `nf`, `esc`, `dmy`.
- Produz: `ttAbrirCanal(id)`, `ttTabelaPaginas(linhas)`.

- [ ] **Passo 1: cards viram botão só quando o servidor disse que dá** (linhas 241–244):

```js
  const canalOk = !!(j.canal_sessao && j.canal_sessao.detalhe_disponivel);
  const sessoes = (j.canal_sessao && j.canal_sessao.linhas || []).map((r) => ttCard({
    rotulo: r.rotulo, valor: nf(r.sessoes), sub: `${ttPct(r.percentual)} das sessões`,
    extra: ttBarra(r.percentual),
    acao: canalOk && r.sessoes > 0 ? `data-tt-canal="${esc(r.id)}"` : '',
    verbo: 'Ver as páginas',
  })).join('');
```

- [ ] **Passo 2: o aviso âmbar passa a depender do dado** (linha 249). Trocar o `<p>` por:

```js
      ${canalOk
        ? '<p class="text-[12px] text-slate-500 mt-2 max-w-3xl">Clique num canal para ver as páginas e produtos que ele visitou. Continua sendo tráfego: o GA4 não diz quais pedidos vieram de cada canal.</p>'
        : '<p class="text-[12px] text-brand-amber mt-2 max-w-3xl">Estes cards não abrem: o snapshot do GA4 ainda não traz as páginas por canal. Depois da próxima coleta diária o detalhe aparece aqui.</p>'}</section>
```

- [ ] **Passo 3: ligar o clique** (depois da linha 261):

```js
  $('rel-corpo').querySelectorAll('[data-tt-canal]').forEach((b) =>
    b.addEventListener('click', () => ttAbrirCanal(b.dataset.ttCanal)));
```

- [ ] **Passo 4: o drawer.** Depois de `ttTabelaAds` (linha ~434), no mesmo idioma de `ttAbrirMeta`:

```js
/* Bloco B — páginas por canal GA4 (Plano 280). Um grupo por canal GA4 do macro: "Busca-direto"
   abre Organic Search e Direct em seções separadas, cada uma com "top N de M páginas".
   NÃO há linha de total: sessões por página não somam o total do canal (uma sessão passa por
   várias páginas — medido: 24.821 somadas contra 11.236 reais em Paid Social). */
async function ttAbrirCanal(id) {
  const j = REL_DADOS || {};
  const item = ((j.canal_sessao || {}).linhas || []).find((c) => c.id === id) || {};
  ttAbrir(item.rotulo || 'Canal', `${dmy(j.de)} a ${dmy(j.ate)} · ${nf(item.sessoes || 0)} sessões · ${ttPct(item.percentual)} do tráfego`,
    '<p class="text-sm text-slate-500 py-4">Carregando as páginas…</p>');
  const seq = ++TT_SEQ;
  const r = await fetch(`api/relatorios_trafego.php?janela=${encodeURIComponent(REL_JAN)}&detalhe=canal&canal=${encodeURIComponent(id)}`, { cache: 'no-store' })
    .then((x) => x.json()).catch(() => null);
  if (seq !== TT_SEQ) return;
  const alvo = $('trafego-drawer-corpo'); if (!alvo) return;
  if (!r || r.ok === false) {
    alvo.innerHTML = `<p class="text-sm text-brand-red py-4">${esc((r && r.error) || 'Não consegui carregar as páginas deste canal.')}</p>`;
    return;
  }
  const grupos = r.grupos || [];
  if (!grupos.length) { alvo.innerHTML = '<p class="text-sm text-slate-500 py-4">O GA4 não registrou página nenhuma neste canal na janela.</p>'; return; }
  alvo.innerHTML = grupos.map((g) => ttSecao(
    `${g.canal_ga4} · ${nf(g.sessoes_canal)} sessões · top ${nf(g.linhas.length)} de ${nf(g.paginas_total)} página${g.paginas_total === 1 ? '' : 's'}`,
    ttTabelaPaginas(g.linhas || []))).join('')
    + '<p class="text-[12px] text-slate-500 mt-4"><b>Sessões</b> aqui é “sessões que passaram por esta página”: uma sessão visita várias páginas, então a coluna não soma o total do canal — o total é o do título da seção. <b>Produto</b> aparece quando a página é a de um produto da loja; busca, carrinho e categorias ficam só com o endereço. Ordenado por sessões.</p>';
}

function ttTabelaPaginas(linhas) {
  if (!linhas.length) return '<p class="text-sm text-slate-500 py-2">Nenhuma página registrada.</p>';
  const corpo = linhas.map((l) => `<tr class="border-t border-line">
    <td class="py-2 px-3 min-w-0">${l.produto
      ? `<div class="text-slate-200 break-words">${esc(l.produto.nome)}</div><div class="text-[11px] text-slate-500 break-words">${esc(l.page)} · ${esc(l.produto.sku)}</div>`
      : `<div class="text-slate-300 break-words">${esc(l.page)}</div>`}</td>
    <td class="py-2 px-3 text-slate-300 tnum text-right whitespace-nowrap">${nf(l.views || 0)}</td>
    <td class="py-2 px-3 text-slate-300 tnum text-right whitespace-nowrap">${nf(l.sessoes || 0)}</td></tr>`).join('');
  return `<div class="overflow-x-auto"><table class="w-full text-sm">
      <thead><tr class="text-left text-[11px] uppercase tracking-wide text-slate-500">
        <th class="pb-2 px-3 font-medium">Página</th><th class="pb-2 px-3 font-medium text-right">Views</th><th class="pb-2 px-3 font-medium text-right">Sessões</th></tr></thead>
      <tbody>${corpo}</tbody>
    </table></div>`;
}
```

- [ ] **Passo 5: sintaxe + prova no navegador (bancada).** `node --check web/app-relatorios-numeros.js`.
Depois subir a bancada de `deploy/test-relatorios-trafego.sh` (mesma config/fixture; deixar
o `php -S` vivo e abrir `http://127.0.0.1:8219/relatorios.php` com o cookie `PAINELSID=admin`)
e conferir, a 1280×700 e a 390 de largura:
  1. card "Pago Meta" é `<button>` com "Ver as páginas →"; card "Pago Google" (sem página
     na fixture) também abre e mostra a frase de vazio; com a fixture antiga (segunda
     escrita do `ga4.json` no teste) nenhum card do Bloco B é botão e o aviso âmbar volta.
  2. drawer abre com 1 seção "Paid Social · 40 sessões · top 2 de 3 páginas", a linha
     `/camiseta-alva` mostra "Camiseta Alva" em cima e `/camiseta-alva · ALVA` embaixo.
  3. Esc fecha e o foco volta pro card; a 390px a tabela rola na horizontal sem a página vazar.
  Screenshots em `$CLAUDE_JOB_DIR/tmp/` (não versionar).

- [ ] **Passo 6: commit**

```bash
git add web/app-relatorios-numeros.js
git commit -m "Plano 280: Bloco B abre drawer com as páginas/produtos por canal GA4; aviso só quando o snapshot não tem o dado"
```

---

### Tarefa 5: integração e publicação (Git Manager)

- [ ] **Passo 1:** revisar os 4 commits no worktree; `php -l`, `node --check`,
`bash deploy/test-relatorios-trafego.sh`, `cd collector && uv run test_ga4_canais_paginas.py`.
- [ ] **Passo 2:** PR para `main` com título `Plano 280: Bloco B do Tráfego total abre páginas por canal (GA4 canal × página)`.
  Corpo: o que muda no coletor (1 chamada/janela, ~2 tokens), a chave nova do `ga4.json`, o
  contrato `detalhe=canal`, e a ressalva "sessões por página não somam o canal".
- [ ] **Passo 3:** depois do merge, o **CI `testes.yml` tem de ficar verde com 24** e a
  **coleta das 06:13 do dia seguinte** é quem gera o `ga4.json` com `canais_paginas`. Até
  lá, produção mostra o aviso âmbar novo ("ainda não traz as páginas por canal") — é
  esperado, não é bug. Conferir no dia seguinte: `curl` autenticado em
  `api/relatorios_trafego.php?janela=30d` → `canal_sessao.detalhe_disponivel: true`.
- [ ] **Passo 4:** o deploy do front (`deploy.yml` no push de `main`) sobe PHP/JS; o
  `ga4.json` sobe pelo `deploy-data.sh` da coleta. Ordem não importa: o front trata os dois
  estados.

## Fora de escopo (decidido)

- Cruzar canal com **pedido** (venda por canal): o GA4 da loja não tem evento de compra —
  continua impossível; a tela diz isso.
- Usuários (`activeUsers`) por página no drawer: fica no payload para auditoria, não na
  tabela (não é aditivo entre canais e confundiria).
- Calendário livre (decisão da rodada 1).

## Auto-revisão do plano

- Cobertura: coletor (T1), redução + teste + CI (T2), endpoint + teste (T3), front (T4),
  publicação + transição do snapshot (T5). O item "quota" está provado na sonda, não estimado.
- Nomes consistentes: `channel_pages` (RAW) → `canais_paginas` (publicado) → `grupos[]`
  (endpoint) → `ttAbrirCanal`/`ttTabelaPaginas` (front); `detalhe_disponivel` aparece em T3 e T4
  com o mesmo nome.
- Sem placeholder: todo passo tem o código ou o comando e o resultado esperado.
