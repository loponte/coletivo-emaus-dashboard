# Plan 011: Exportar a lista de Clientes (do filtro atual) para planilha Excel

> **Executor instructions**: Siga passo a passo, rode as verificações, pare nas
> STOP conditions, atualize `plans/README.md` ao fim.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 1c127b8..HEAD -- web/app-loja.js web/loja.php`
> Divergência vs. "Current state" = STOP.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: 010 (lista de clientes com filtros)
- **Category**: feature
- **Planned at**: commit `1c127b8`, 2026-06-26

## Why this matters

O operador quer **exportar a lista de clientes para uma planilha do Excel, tudo
separadinho a partir do filtro** que estiver aplicado (Todos / Inativos / Atacado
/ Varejo). Isso permite trabalhar a base fora do painel (CRM, campanhas de
reativação, atacado). A exportação deve respeitar o filtro ativo da seção
Clientes (Plan 010).

## Current state

- Este plano **depende do Plan 010**, que cria `LOJA.clientes` e a função
  `clientesFiltrados()` (filtro ativo) na seção "Clientes" de `web/app-loja.js`.
- O front é estático (sem backend de geração de arquivo). A exportação será feita
  **no navegador**, gerando o arquivo a partir do array já em memória.
- O projeto carrega libs por CDN (Tailwind, Chart.js, Lucide) — mas para CSV não é
  preciso lib nenhuma (o Excel abre CSV diretamente). Helpers de formatação
  (`brl`, `nf`) estão em `web/app-shared.js`.

## Commands you will need

| Propósito | Comando | Esperado |
|-----------|---------|----------|
| Servir local | `cd dashboard && python3 -m http.server 8099 --directory web` | sobe servidor |

## Scope

**In scope**:
- `web/app-loja.js` — botão "Exportar Excel" na seção Clientes + função de export.
- `web/loja.php` — (se necessário) o botão no markup da seção; ou injetado via JS.

**Out of scope**:
- Export das outras seções (produtos/estoque) — só Clientes, como pedido.
- Geração server-side. (Tudo no navegador.)

## Git workflow

- Branch: `advisor/011-clientes-export`
- 1 commit. Mensagem: `feat: exportar clientes (filtro atual) para Excel`.

## Steps

### Step 1: Função de export (CSV compatível com Excel pt-BR)

Em `web/app-loja.js`, adicione uma função que monta um CSV da lista filtrada. Use
**BOM UTF-8** e separador `;` (o Excel em pt-BR usa `;` como separador de coluna e
o BOM garante acentos corretos):
```js
function exportClientesExcel() {
  const rows = clientesFiltrados();                 // do Plan 010 (filtro ativo)
  const cols = [
    ['Cliente', (c) => c.nome_completo || ''],
    ['Tipo', (c) => c.atacado ? 'Atacado' : 'Varejo'],
    ['Inativo', (c) => c.inativo ? 'Sim' : 'Não'],
    ['Forma de entrega', (c) => (c.formas_entrega || c.forma_entrega || '')],
    ['Dias sem comprar', (c) => c.dias_sem_comprar ?? ''],
    ['Última compra', (c) => dmy(c.ultima_compra)],  // dd/mm/yyyy (Plan 002)
    ['Pedidos', (c) => c.total_pedidos ?? ''],
    ['Total gasto (R$)', (c) => (c.total_gasto ?? 0).toFixed(2).replace('.', ',')],
  ];
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const head = cols.map((c) => esc(c[0])).join(';');
  const body = rows.map((c) => cols.map(([, f]) => esc(f(c))).join(';')).join('\r\n');
  const csv = '﻿' + head + '\r\n' + body;        // BOM + CRLF
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `clientes-${CLI_FILTER}-${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
```
> `CLI_FILTER`, `clientesFiltrados`, `dmy` vêm dos Planos 010 e 002. Se algum não
> existir ainda, PARE (dependência não satisfeita).

**Verify**: `grep -n "exportClientesExcel" web/app-loja.js` → ≥1.

### Step 2: Botão na seção Clientes

No scaffold da seção 5 (a barra de controles criada no Plan 010), adicione um
botão "Exportar Excel" e ligue ao clique:
```js
// no HTML da barra de controles:
// <button id="export-clientes" class="...">Exportar Excel</button>
$('export-clientes').addEventListener('click', exportClientesExcel);
```
Posicione o `addEventListener` onde os outros controles da seção são ligados
(junto de `bindPeriods`/filtros).

**Verify**: abrir `loja.php`, aplicar um filtro, clicar "Exportar Excel" → baixa
`clientes-<filtro>-<data>.csv`; abrir no Excel mostra colunas separadas, acentos
corretos e só os clientes do filtro.

## Test plan

Sem suíte automatizada. Validação manual:
1. Filtro "Atacado" → exportar → o CSV tem só clientes atacado, colunas separadas.
2. Filtro "Inativos" → exportar → só inativos.
3. Abrir no Excel (pt-BR): colunas em células separadas, acentos OK, total gasto
   com vírgula decimal.

## Done criteria

- [ ] `grep -n "exportClientesExcel" web/app-loja.js` → ≥1
- [ ] Botão "Exportar Excel" presente na seção Clientes
- [ ] Export respeita o filtro ativo e abre certo no Excel (manual)
- [ ] Nenhum arquivo fora do escopo modificado (`git status`)
- [ ] `plans/README.md` atualizado

## STOP conditions

- Plan 010 não landou (`clientesFiltrados`/`CLI_FILTER` inexistentes) — PARE.
- O operador exigir **.xlsx nativo** (com formatação/abas), não CSV — então use
  SheetJS via CDN (`https://cdn.sheetjs.com/xlsx-latest/package/dist/xlsx.full.min.js`)
  e `XLSX.utils.json_to_sheet` + `XLSX.writeFile`. É a alternativa; confirme antes
  de adicionar a dependência (CSV já abre no Excel e é zero-dep).

## Maintenance notes

- CSV com BOM + `;` é o caminho lazy que abre direto no Excel pt-BR sem lib. Se um
  dia precisar de múltiplas abas (uma por segmento) num único arquivo, aí sim
  SheetJS.
- Se o Plan 010 adicionar/renomear colunas de cliente, atualize `cols` aqui.
- Revisor: confirmar que campos com `;` ou `"` no nome são escapados (a função
  `esc` cobre isso).
