# Plano 144: Testar o JOIN de pedidos por SKU do outlet (comSku + vendasPorSku)

> **Executor instructions**: Siga passo a passo. Rode as verificações. STOP conditions
> valem. Ao terminar, atualize a linha em `plans/README.md`.
>
> **Passo 0 obrigatório:** `git merge main --no-edit` no worktree (nasce de
> `origin/main`, ~22 commits atrás). `git log --oneline | grep 0fb6ebe` tem que achar.
> Conflito → STOP. (Se o plano 142 já foi mergeado, o `outlet.js` já lê
> `loja_catalogo.json` — isso NÃO afeta este plano, que injeta a `loja` por parâmetro.)
>
> **Testes**: `cd whatsapp-bot && node test/selfcheck.js` (Node 24; tem `node:sqlite`).
> **NÃO rode o bot** (`node src/index.js` abre o WhatsApp).

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: LOW (aditivo: só `export` + parâmetros opcionais com default idêntico ao de hoje)
- **Depends on**: coordena com 142 (ambos tocam `outlet.js`) — fazer DEPOIS do 142 se ele entrar
- **Category**: test-coverage
- **Planned at**: commit `0fb6ebe`, 2026-07-23

## Why this matters

`comSku`, `vendasPorSku` e `outletMaisVendidos` (em `whatsapp-bot/src/outlet.js`) são a
**única lógica do bot que faz JOIN em base de pedidos** — o ranking do outlet por venda,
soma por SKU-pai. **Não têm NENHUM teste** (`selfcheck.js` importa de `outlet.js` só
`pedePromocao` e `nomesDaPagina`). Um erro no JOIN produz um ranking silenciosamente
errado, e o `catch` de `outletMaisVendidos` transforma qualquer quebra em "sem
promoção", indistinguível do caminho normal de falha de rede.

Este plano trava o comportamento com testes offline. `outletMaisVendidos` fica **de
fora** (pós-141 ele faz 2 fetches de rede — `rasparOutlet` + `produtosDoSite` — e só
orquestra; testar isso exigiria mockar rede). Testamos a lógica pura: `comSku`
(nome→sku, filtros) e `vendasPorSku` (soma por SKU-pai, cancelado, janela).

## Current state

`whatsapp-bot/src/outlet.js` (o `_norm` do módulo é MAIÚSCULO: `s.toUpperCase()...`):
```js
// 21
const LOJA_JSON = path.join(import.meta.dirname, '..', '..', 'web', 'data', 'loja.json');
// 22
const CLIENTES_DB = process.env.BOT_CLIENTES_DB || path.join(..., 'collector', 'data', 'clientes.sqlite');
// 25
export const JANELA_DIAS = Number(process.env.BOT_OUTLET_JANELA_DIAS || 30);

// 74 — comSku: lê LOJA_JSON HARDCODED (sem env), casa nome→sku, filtra
function comSku(nomes) {
  const loja = JSON.parse(fs.readFileSync(LOJA_JSON, 'utf8'));
  const zerado = new Set((loja.estoque?.zerado || []).map(x => _norm(x.nome)));
  const por = new Map();
  for (const p of (loja.produtos_index || [])) {
    const k = _norm(p.nome);
    if (!por.has(k) || (p.ativo && !por.get(k).ativo)) por.set(k, p);   // ativo vence inativo (mesmo nome)
  }
  return nomes.map(n => por.get(_norm(n)))
              .filter(p => p && p.ativo && p.sku && !zerado.has(_norm(p.nome)) && ofertavel(p.nome))
              .map(p => ({ nome: p.nome, sku: String(p.sku).toUpperCase() }));
}

// 91 — vendasPorSku: abre o DB (CLIENTES_DB), soma por SKU-pai
function vendasPorSku() {
  const db = new DatabaseSync(CLIENTES_DB, { readOnly: true });
  try {
    const linhas = db.prepare(`
      SELECT i.sku AS sku, SUM(i.quantidade) AS q
        FROM pedido_itens i JOIN pedidos p ON p.numero = i.pedido_numero
       WHERE p.cancelado = 0 AND p.data_criacao >= date('now', ?)
       GROUP BY i.sku`).all(`-${JANELA_DIAS} day`);
    const agg = new Map();
    for (const { sku, q } of linhas) {
      if (!sku) continue;
      const pai = String(sku).toUpperCase().replace(/-[^-]*$/, '');   // sku da variação → sku do pai
      agg.set(pai, (agg.get(pai) || 0) + Number(q || 0));
    }
    return agg;
  } finally { db.close(); }
}
```
Exports atuais de `outlet.js`: `pedePromocao`, `nomesDaPagina`, `outletMaisVendidos`,
`JANELA_DIAS`. `comSku` e `vendasPorSku` são **internos** — daí precisarem virar
testáveis.

### Convenções do selfcheck

- `whatsapp-bot/test/selfcheck.js`: `grupo(n, desc, () => { assert... })`, `node:assert/strict`,
  offline. Imports no topo. O 141 adicionou os grupos 41-43; o próximo livre é 44 (o 13
  é gap histórico intencional — não reusar).

## Steps

### Passo 1 — tornar `comSku` e `vendasPorSku` exportáveis e injetáveis

Em `whatsapp-bot/src/outlet.js`:

**1a.** `comSku` — troque a assinatura e remova o read interno. De:
```js
function comSku(nomes) {
  const loja = JSON.parse(fs.readFileSync(LOJA_JSON, 'utf8'));
```
para:
```js
export function comSku(nomes, loja = JSON.parse(fs.readFileSync(LOJA_JSON, 'utf8'))) {
```
(apague a linha `const loja = JSON.parse(...)` — o parâmetro com default faz o mesmo
quando chamado sem `loja`.)

**1b.** `vendasPorSku` — troque a assinatura e use o parâmetro:
```js
export function vendasPorSku(dbPath = CLIENTES_DB) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
```

> Os chamadores em `outletMaisVendidos` (`comSku(await rasparOutlet())` e
> `vendasPorSku()`) continuam SEM argumento → caem no default → **zero mudança de
> runtime**. Confirme que eles NÃO foram alterados.

**Verificação:**
```
cd whatsapp-bot && node --check src/outlet.js
node -e "import('./src/outlet.js').then(m => console.log(typeof m.comSku==='function' && typeof m.vendasPorSku==='function' ? 'exportados' : 'FALTOU'))"
grep -n "comSku(await rasparOutlet())\|vendasPorSku()" src/outlet.js   # chamadores intactos, sem arg
```
Esperado: sintaxe ok; `exportados`; os 2 chamadores continuam sem argumento.

### Passo 2 — grupos de teste (2 novos, offline)

Confirme o próximo número de grupo livre:
`grep -oE "grupo\(([0-9]+)" test/selfcheck.js | sed 's/grupo(//' | sort -n | tail -1`
Use os DOIS seguintes (mostrados como 44/45 — ajuste se necessário).

Acrescente ao topo do `selfcheck.js` (junto dos imports existentes; NÃO duplique):
```js
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { comSku, vendasPorSku } from '../src/outlet.js';
```
(`fs` e `path` já estão importados no selfcheck; confira e reuse.)

Antes do rodapé (a linha `if (falhas > 0) ...`), acrescente:
```js
grupo(44, 'outlet.comSku: casa nome→sku, filtra inativo/sem-sku/zerado/inexistente, ativo vence inativo, sku em MAIÚSCULO', () => {
  const loja = {
    estoque: { zerado: [{ nome: 'Camiseta Zerada' }] },
    produtos_index: [
      { nome: 'Camiseta Ativa',    sku: 'aaa',        ativo: true },   // entra → AAA
      { nome: 'Camiseta Inativa',  sku: 'bbb',        ativo: false },  // ativo:false → sai
      { nome: 'Camiseta Sem Sku',  sku: '',           ativo: true },   // sem sku → sai
      { nome: 'Camiseta Zerada',   sku: 'ccc',        ativo: true },   // em estoque.zerado → sai
      { nome: 'Camiseta Dup',      sku: 'ddd-inativa', ativo: false }, // dup: entra inativa primeiro
      { nome: 'Camiseta Dup',      sku: 'ddd-ativa',   ativo: true },  // dup: a ATIVA vence
    ],
  };
  // nomes com caixa/acento variados de propósito (casamento é normalizado). Sem 'brasil'
  // (ofertavel filtra coleção situacional). loja_cache.json ausente → ofertavel = só o termo.
  const nomes = ['CAMISETA ATIVA', 'camiseta inativa', 'Camiseta Sem Sku',
                 'camiseta zerada', 'Camiseta Dup', 'Nao Existe'];
  const r = comSku(nomes, loja);
  assert.equal(r.length, 2, 'só Ativa e Dup(ativa) sobrevivem');
  const ativa = r.find(x => x.nome === 'Camiseta Ativa');
  const dup = r.find(x => x.nome === 'Camiseta Dup');
  assert.equal(ativa.sku, 'AAA', 'sku vai pra MAIÚSCULO');
  assert.equal(dup.sku, 'DDD-ATIVA', 'a variação ATIVA do nome duplicado é a que fica');
});

grupo(45, 'outlet.vendasPorSku: soma por SKU-pai, ignora cancelado, respeita a janela de dias', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outlet-test-'));
  const dbPath = path.join(dir, 'clientes.sqlite');
  try {
    const w = new DatabaseSync(dbPath);   // handle GRAVÁVEL (vendasPorSku abre readOnly depois)
    // schema de brinquedo: SÓ as colunas que a query toca (espelha collector/clientes_db.py)
    w.exec(`CREATE TABLE pedidos (numero INTEGER PRIMARY KEY, cancelado INTEGER, data_criacao TEXT);
            CREATE TABLE pedido_itens (pedido_numero INTEGER, sku TEXT, quantidade REAL);`);
    w.exec(`
      INSERT INTO pedidos VALUES (1, 0, date('now')),
                                 (2, 1, date('now')),
                                 (3, 0, date('now','-40 day'));
      INSERT INTO pedido_itens VALUES
        (1, 'ABC-P', 2), (1, 'ABC-M', 3),   -- pai ABC = 5 (prova soma por prefixo)
        (2, 'ABC-G', 9),                     -- pedido cancelado → NÃO conta
        (3, 'XYZ-U', 7),                     -- fora da janela (−40d, JANELA=30) → NÃO conta
        (1, NULL, 4);                        -- sku NULL → ignorado
    `);
    w.close();
    const v = vendasPorSku(dbPath);   // abre readOnly no arquivo populado
    assert.equal(v.get('ABC'), 5, 'ABC-P(2)+ABC-M(3)=5, sem o cancelado nem o fora-de-janela');
    assert.ok(!v.has('XYZ'), 'XYZ está fora da janela de 30 dias');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
```

**Verificação:** `cd whatsapp-bot && node test/selfcheck.js` → exit 0, todos OK.

**Prova por mutação (obrigatória).** Cada mutação em `outlet.js` deve derrubar o teste
certo; mostre FALHANDO e restaure. Cole a saída das 4:
1. comSku: `p.ativo &&` → `true` (no `.filter`) → grupo 44 falha (`r.length` != 2, inativa entra).
2. comSku: remova `.toUpperCase()` do sku → grupo 44 falha (`ativa.sku` != 'AAA').
3. vendasPorSku: tire `p.cancelado = 0 AND ` da query → grupo 45 falha (`ABC` vira 14).
4. vendasPorSku: `.replace(/-[^-]*$/, '')` → `` (string vazia) → grupo 45 falha (`ABC` fica undefined, os SKUs-filho não agrupam).

Se alguma mutação NÃO derrubar o teste → STOP (decorativo).

## Out of scope — NÃO toque

- `outletMaisVendidos` — fica sem teste de unidade (depende de rede em 2 pontos). Não
  torne `produtosDoSite`/`rasparOutlet` injetáveis só pra isso (muda assinatura, mistura
  3 fontes num teste que deve ser offline).
- `sitemap.js`, `catalogo_vivo.js`, o filtro `setVivos` do 141.
- Não mude os chamadores de `comSku`/`vendasPorSku` dentro de `outletMaisVendidos`.
- Não use `:memory:` — `vendasPorSku` abre conexão readOnly própria; um `:memory:` fresh
  readOnly abre vazio (no such table). Arquivo temp populado é obrigatório.

## STOP conditions

- `git merge main` conflitar → PARE.
- `node --check src/outlet.js` falhar → PARE.
- Os chamadores em `outletMaisVendidos` acabarem com argumento (mudança de runtime) → PARE.
- Alguma das 4 mutações NÃO derrubar o teste → PARE (decorativo).
- `node:sqlite` não importar (`DatabaseSync`) → PARE e reporte a versão do Node
  (`node -v`; precisa de 22+/24).

## Done criteria (verificáveis por comando)

1. `node -e "import('./whatsapp-bot/src/outlet.js').then(m=>process.exit(typeof m.comSku==='function'&&typeof m.vendasPorSku==='function'?0:1))"` → exit 0
2. `cd whatsapp-bot && node test/selfcheck.js` → exit 0, TODOS OK (incl. os 2 grupos novos)
3. `node --check whatsapp-bot/src/outlet.js` → exit 0
4. Os 2 chamadores em `outletMaisVendidos` seguem sem argumento (runtime intacto)
5. As 4 mutações derrubam os testes

## Test plan

Ver Passo 2 — grupos 44 (comSku) e 45 (vendasPorSku), offline, com SQLite em arquivo
temporário, provados por 4 mutações. É o primeiro teste do selfcheck a usar
`node:sqlite` — segue o padrão dos demais grupos (`node:assert/strict`, sem framework).

## Maintenance notes

- Se `vendasPorSku`/`comSku` mudarem a fonte (ex.: o plano 142 fez `outlet.js` ler
  `loja_catalogo.json` — mas isso é no DEFAULT do parâmetro `loja`, o teste injeta o
  objeto, então independe do nome do arquivo), os testes seguem valendo.
- O schema de brinquedo do grupo 45 espelha só as colunas que a query usa. Se a query de
  `vendasPorSku` passar a usar outra coluna, o `CREATE TABLE` do teste precisa acompanhar
  — senão o teste quebra com "no such column" (é o alarme de drift de schema).
- `outletMaisVendidos` continua sem teste — o risco fica no orquestrador, não na lógica
  de JOIN, que agora está travada.
