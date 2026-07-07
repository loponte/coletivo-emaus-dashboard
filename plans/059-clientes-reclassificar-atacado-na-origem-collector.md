# Plan 059: Reclassificar "atacado" na origem (collector) — a heurística "motoboy" morreu

> **✅ IMPLEMENTADO 2026-07-07** — Decisão do operador: critério = **VOLUME DE COMPRA** (por
> enquanto). Implementado como **atacado = ≥ 6 peças acumuladas** na janela (soma das `qtd` dos
> itens, pedidos não cancelados). Constante `ATACADO_MIN_PECAS = 6` em `collector/loja_analyze.py`
> (laço de CLIENTES) — ajustar o número recalibra o recorte em toda a Gestão. Resultado no snapshot
> atual: **2 → 20** clientes atacado (1,7%). O Step 0 (spike) abaixo fica como registro; o critério
> escolhido foi o "volume por peças" (não CNPJ). Reavaliar quando o operador quiser afinar (ex.:
> combinar com valor gasto, ou usar CNPJ do cadastro se a API expuser).

> **Executor instructions**: Este plano tem um **Step 0 de spike** que decide o critério. **PARE
> ao fim do Step 0 e confirme o critério com o operador** antes de implementar o Step 1 — a
> definição de "atacado" é decisão de negócio (marca), não técnica. Ao terminar, atualize
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `cd dashboard && sed -n '215,255p' collector/loja_analyze.py`
> Confirme que a flag ainda sai de `_is_motoboy` (linhas ~218-239). Em divergência, trate como STOP.

## Status

- **Priority**: P3 (qualidade de dado — destrava o recorte "Atacado" do Plano 029, hoje quase vazio)
- **Effort**: S (código) + spike
- **Risk**: LOW (recalcula uma flag derivada; não escreve na LI; snapshot regenerável)
- **Depends on**: — (independente; o Plano 029 já entrega o recorte lendo `c.atacado`, só espera a flag encher)
- **Category**: tech-debt / data-quality
- **Planned at**: commit `c9ee66b`, 2026-07-07

## Why this matters

O recorte **"Atacado"** da aba Clientes (Plano 029) lê `c.atacado` do snapshot. Hoje **só 2 de
1156** clientes têm a flag — porque `collector/loja_analyze.py:217,239` define **atacado = "algum
pedido via motoboy"**, e a loja migrou o envio para **SEDEX (546) / PAC (438) / Retirada (99) /
Uber (63) / …**; "Motoboy" caiu para **2 pedidos**. A heurística morreu na prática (já era frágil:
o Plano 010 registrou "motoboy pega 1 cliente de 1.139"). Resultado: o filtro "Atacado" existe mas
não separa ninguém. Este plano corrige a **origem** para o recorte voltar a ter sentido — sem tocar
no front (o Plano 029 já está pronto para uma flag melhor).

## Current state

`collector/loja_analyze.py`, bloco CLIENTES (verificado ao vivo):

```python
# 'inativo' (>= INACTIVE_DAYS sem comprar) e 'atacado' (algum pedido via motoboy).
def _is_motoboy(f):
    return bool(f) and "motoboy" in str(f).lower()
...
    f = slim.get("forma_entrega")
    if f:
        formas.setdefault(cid, set()).add(f)
        if _is_motoboy(f):
            atacado[cid] = True
...
    "atacado": bool(atacado.get(cid)),
    "formas_entrega": sorted(formas.get(cid, [])),
    "total_pedidos": cnt.get(cid, 1),
    "total_gasto": round(spend.get(cid, 0.0), 2),
```

O que já está disponível por cliente no mesmo laço: `spend[cid]` (total gasto), `cnt[cid]`
(nº de pedidos), `formas` (formas de entrega), e por pedido os `itens[]` (com `qtd`/`subtotal`).

## Step 0 — Spike: descobrir o melhor sinal de "atacado" (PARE e confirme)

O objetivo é achar um critério **derivável do dado que já temos** (ou de um campo barato da API LI)
que separe atacadistas de varejistas. Investigue, **sem alterar código**, e traga números:

1. **Cadastro tem pessoa jurídica / CNPJ?** Sonde o detalhe de um cliente no proxy:
   `web/api/loja_proxy.php` **não** libera `cliente` hoje — rode o spike direto na API via
   `collector/loja_api.py` (há credenciais no `collector/.env`). Cheque se o objeto de cliente traz
   `tipo`/`cpf_cnpj`/`razao_social`. Se **sim**, `atacado = tem CNPJ` é o critério mais correto.
2. **Volume por pedido:** distribua `qtd` total por pedido e `total` por pedido. Atacado costuma ser
   **muitas unidades por pedido** (ex.: `>= N` peças) ou **ticket alto recorrente**. Ache um corte
   plausível olhando o histograma (ex.: `jq` sobre `web/data/loja.json` nos `itens[].qtd`).
3. **Recorrência + gasto:** `total_pedidos >= P` **e** `total_gasto >= R$X` como proxy de revendedor.

**Entregável do Step 0:** uma tabela curta (critério → quantos clientes marca → exemplos) e uma
**recomendação**. **PARE aqui e confirme com o operador** qual critério vira regra (é decisão de
marca). Registre a escolha no plano antes do Step 1.

## Step 1 — Implementar o critério confirmado (só depois do Step 0)

Substitua `_is_motoboy` pela regra confirmada, mantendo a flag **derivada** (nada de escrever na LI).
Exemplo (SE o critério for "CNPJ no cadastro" — ajuste ao que o operador aprovar):

```python
# 'atacado': cadastro pessoa jurídica (CNPJ) — decisão do operador 2026-07-07 (Plano 059).
# Fallback histórico: motoboy (mantido para não perder quem já era marcado).
def _is_atacado(cli_meta, formas):
    if cli_meta and cli_meta.get("cpf_cnpj") and len(re.sub(r"\D", "", cli_meta["cpf_cnpj"])) == 14:
        return True
    return any("motoboy" in str(f).lower() for f in (formas or []))
```

- Mantenha `formas_entrega` no output (o front e o export usam).
- **Não** remova `inativo` nem outras flags.

**Verify**: `cd collector && uv run python -c "import loja_analyze"` (sem erro de import).

## Step 2 — Regenerar o snapshot e conferir a contagem

```
cd collector && uv run collect.py --only-loja --no-ai
jq '[.clientes[]|select(.atacado)]|length' ../web/data/loja.json
```

**Verify**: o número sobe para algo **plausível** (dezenas/centenas conforme o critério), não 2.
Confira 3 exemplos à mão (`jq '.clientes[]|select(.atacado)|{nome_completo,total_gasto,total_pedidos,formas_entrega}'`).

## Done criteria

- [ ] Step 0 concluído e critério **confirmado pelo operador** (registrado no plano)
- [ ] `_is_atacado` (ou equivalente) implementado em `collector/loja_analyze.py`
- [ ] `uv run python -c "import loja_analyze"` sem erro
- [ ] Snapshot regenerado; `[.clientes[]|select(.atacado)]|length` plausível (> 2)
- [ ] `formas_entrega` e `inativo` preservados no output
- [ ] status atualizado em `plans/README.md`

## STOP conditions

- Step 0 não achou nenhum sinal confiável (nem CNPJ, nem volume plausível) — pare e reporte; o
  recorte "Atacado" pode ser **aposentado** no front (decisão do operador), em vez de forçado.
- A API LI não expõe pessoa jurídica e o volume não separa nada claramente — pare e confirme se
  vale manter o recorte.

## Maintenance notes

- O front (Plano 029) **não muda** — ele já lê `c.atacado`. Este plano só melhora a origem.
- Se o critério mudar de novo, é 1 função no collector (`_is_atacado`). Documente o corte no comentário.
- Revisor: confirme que a flag continua **derivada** (somente leitura) — o painel nunca escreve
  "atacado" na LI.
