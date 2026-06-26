# Plan 002: Exibir todas as datas em pt-BR (dd/mm/yyyy) no front-end

> **Executor instructions**: Siga passo a passo. Rode cada verificação. Pare nas
> STOP conditions. Atualize a linha deste plano em `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- web/app-shared.js web/app-organico.js web/app-loja.js web/app-anuncios.js`
> Divergência vs. "Current state" = STOP.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug / dx
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

O operador relata datas "em formato americano". Os timestamps de "Atualizado em"
já saem em pt-BR (`toLocaleString('pt-BR')`), mas há pontos que mostram datas
**cruas** no formato ISO `YYYY-MM-DD` ou `mm-dd` (formato que parece americano):
a coluna "Última compra" da tabela de clientes, rótulos de eixo dos gráficos e o
"desde" do crescimento. Padronizar tudo em `dd/mm/yyyy` (ou `dd/mm` em eixo
compacto) deixa o painel consistente e legível para o público BR.

## Current state

As datas dos JSONs vêm sempre como `YYYY-MM-DD` (ex.: `loja_analyze.py:192`
grava `ultima_compra` com `strftime("%Y-%m-%d")`). Pontos que exibem data crua:

1. **Clientes — "Última compra"** (`web/app-loja.js:234`):
   ```js
   <td class="py-2 pr-4 text-slate-400">${c.ultima_compra || '—'}</td>
   ```
   Mostra `2026-04-20` literalmente.

2. **Gráfico de crescimento — eixo X** (`web/app-organico.js:116`):
   ```js
   labels: pts.map((p) => p.date.slice(5)),   // "04-20"
   ```
   e "desde" (`app-organico.js:85`): `${pts[0].date} → hoje` → `2026-03-28 → hoje`.

3. **Gráfico overview e engajamento — eixo X** (`app-organico.js:286` e `:306`):
   `daily.map((d) => d.date.slice(5))` → `"04-20"`.

4. **Anúncios — trend eixo X** (`web/app-anuncios.js:189`):
   `t.map((d) => (d.date || '').slice(5))` → `"04-20"`.

Os "Atualizado em" (`app-organico.js:70`, `app-loja.js:127`,
`app-anuncios.js:143`) **já** usam `toLocaleString('pt-BR')` → manter.

`web/app-shared.js` é o módulo de helpers comuns (carregado antes de cada
`app-<página>.js`). Helpers existentes: `nf`, `compact`, `brl`, `li` (linhas
28-31). É onde os novos helpers de data devem entrar, seguindo o mesmo estilo
(uma linha, sem libs — vanilla JS).

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Servir local | `cd dashboard && python3 -m http.server 8099 --directory web` | sobe servidor |
| Sanidade JS | `node -e "$(cat web/app-shared.js); console.log(dmy('2026-04-20'), dmd('2026-04-20'))"` | `20/04/2026 20/04` |

> O comando `node -e` acima funciona porque os helpers são funções puras no topo
> do arquivo; se `app-shared.js` referenciar `document` no nível superior ele
> falha — nesse caso valide manualmente no navegador.

## Scope

**In scope**:
- `web/app-shared.js` — adicionar `dmy()` e `dmd()`.
- `web/app-loja.js` — usar `dmy()` na coluna "Última compra".
- `web/app-organico.js` — usar `dmd()`/`dmy()` nos eixos e no "desde".
- `web/app-anuncios.js` — usar `dmd()` no eixo do trend.

**Out of scope**:
- Os JSONs e o collector (continuam gravando ISO `YYYY-MM-DD` — correto para dados).
- Os "Atualizado em" (já em pt-BR).
- `web/app-ficha.js` e `web/app-admin.js` (não exibem datas de série; `app-admin.js:19` já usa pt-BR).

## Git workflow

- Branch: `advisor/002-datas-ptbr`
- 1 commit. Mensagem: `fix: exibir datas em pt-BR (dd/mm/yyyy) no front`.

## Steps

### Step 1: Adicionar helpers de data em `app-shared.js`

Depois da linha `const li = ...` (app-shared.js:31), adicione:
```js
// Datas: o back grava ISO (YYYY-MM-DD); o front exibe pt-BR. Parse manual (sem
// new Date('YYYY-MM-DD'), que interpreta como UTC e pode voltar 1 dia no fuso BR).
const dmy = (iso) => {
  if (!iso) return '—';
  const m = String(iso).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;   // 2026-04-20 -> 20/04/2026
};
const dmd = (iso) => {
  if (!iso) return '';
  const m = String(iso).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}` : iso;           // 2026-04-20 -> 20/04 (eixo compacto)
};
```

**Verify**: `grep -n "const dmy\|const dmd" web/app-shared.js` → 2 linhas.

### Step 2: Aplicar em Clientes (loja)

Em `web/app-loja.js:234`, troque `${c.ultima_compra || '—'}` por `${dmy(c.ultima_compra)}`.

**Verify**: `grep -n "dmy(c.ultima_compra)" web/app-loja.js` → 1 ocorrência.

### Step 3: Aplicar nos eixos e "desde" do Orgânico

- `app-organico.js:85`: troque `${pts[0].date} → hoje` por `${dmy(pts[0].date)} → hoje`.
- `app-organico.js:116`: troque `pts.map((p) => p.date.slice(5))` por `pts.map((p) => dmd(p.date))`.
- `app-organico.js:286`: troque `daily.map((d) => d.date.slice(5))` por `daily.map((d) => dmd(d.date))`.
- `app-organico.js:306`: idem (`daily.map((d) => d.date.slice(5))` → `daily.map((d) => dmd(d.date))`).

**Verify**: `grep -n "date.slice(5)" web/app-organico.js` → 0 ocorrências; `grep -c "dmd(" web/app-organico.js` → ≥3.

### Step 4: Aplicar no eixo do trend de Anúncios

Em `web/app-anuncios.js:189`, troque `t.map((d) => (d.date || '').slice(5))` por
`t.map((d) => dmd(d.date))`.

**Verify**: `grep -n "slice(5)" web/app-anuncios.js` → 0 ocorrências.

## Test plan

Sem suíte automatizada (front estático). Verificação manual:
1. Sirva `web/` e abra `loja.php` (ou o JSON via servidor) → a coluna "Última
   compra" mostra `dd/mm/yyyy`.
2. Abra `index.php` → eixos dos gráficos de crescimento/overview mostram `dd/mm`;
   o "desde" mostra `dd/mm/yyyy`.
3. `node -e` do bloco "Commands" imprime `20/04/2026 20/04`.

## Done criteria

- [ ] `grep -rn "\.slice(5)" web/app-organico.js web/app-anuncios.js` → 0
- [ ] `grep -n "dmy(c.ultima_compra)" web/app-loja.js` → 1
- [ ] `grep -n "const dmy\|const dmd" web/app-shared.js` → 2
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- "Current state" não casa com o vivo (drift) — ex.: as linhas já usam `dmd`/`dmy`.
- Algum JSON passou a entregar data em outro formato que não `YYYY-MM-DD` — reporte.

## Maintenance notes

- Se o Plan 010 (clientes) adicionar novas colunas de data, use `dmy()` nelas.
- Regra geral do projeto: **dado** fica ISO no JSON; **exibição** converte com
  `dmy()`/`dmd()`. Não gravar dd/mm/yyyy no JSON (quebra ordenação/parse).
