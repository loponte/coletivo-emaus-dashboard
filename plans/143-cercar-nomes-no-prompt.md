# Plano 143: Sanitizar os nomes de produto que entram no prompt (limparEntrada em montarPrompt)

> **Executor instructions**: Siga passo a passo. Rode as verificações. STOP conditions
> valem. Ao terminar, atualize a linha em `plans/README.md`.
>
> **Passo 0 obrigatório:** `git merge main --no-edit` no worktree (nasce de
> `origin/main`, ~22 commits atrás). `git log --oneline | grep 0fb6ebe` tem que achar.
> Conflito → STOP.
>
> **Testes**: `cd whatsapp-bot && node test/selfcheck.js` (Node 24, NÃO pytest).
> **NÃO rode o bot** (`node src/index.js` abre o WhatsApp).

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW (aditivo, não muda a semântica pra dado limpo)
- **Depends on**: nenhum (autocontido em `conversa.js`; independente dos planos 142/144)
- **Category**: security (defesa em profundidade)
- **Planned at**: commit `0fb6ebe`, 2026-07-23

## Why this matters

`montarPrompt` (em `conversa.js`) injeta **nomes de produto** no prompt do modelo via
`JSON.stringify` em 4 blocos, mas **só a mensagem do cliente** é cercada entre
`<${NONCE}>…</${NONCE}>` e passada por `limparEntrada`. Os nomes do catálogo entram
**crus**.

**Severidade real: BAIXA, é defesa em profundidade** — seja honesto sobre isto no
código e no commit:
- `JSON.stringify` já escapa aspas/CR/LF, então breakout ESTRUTURAL dos 4 blocos já é
  bloqueado (diferente da mensagem do cliente, que vai crua entre as tags).
- A origem última dos nomes é o **catálogo da Loja Integrada** (títulos definidos pelo
  operador), semi-confiável, não UGC arbitrário. O nome raspado do HTML do outlet NÃO
  chega cru ao modelo: `comSku` usa o nome raspado só como CHAVE normalizada e emite o
  `p.nome` do loja.json; sem match, descarta.
- O vetor residual é o **literal do NONCE** dentro de um nome (forja da cerca) e
  CR/LF/tamanho — exatamente o que `limparEntrada` remove.

O conserto mínimo e root-cause é no **ponto de convergência** (`montarPrompt`): passar
cada nome por `limparEntrada` antes do `JSON.stringify`. Isso cobre TODAS as origens de
graça, inclusive os nomes derivados de slug do sitemap que o plano 141 introduziu
(`catalogo_vivo.js:122`, `nome = slug.replace(/-/g,' ')`).

> Registre honestamente (comentário + commit) que `limparEntrada` **NÃO** neutraliza
> injeção SEMÂNTICA (um produto literalmente TITULADO como instrução) — só uma cerca de
> dados com etiqueta própria faria isso, ao custo de prosa, e fica FORA do mínimo.

## Current state

`whatsapp-bot/src/conversa.js`:
```js
// 321-330
export const NONCE = randomBytes(8).toString('hex');   // cerca de dado não-confiável
export const MAX_ENTRADA = 1000;
/** Sanitiza tudo que veio do cliente — antes do prompt E antes de salvar. */
export function limparEntrada(t) {
  return String(t)
    .replace(/[\r\n]+/g, ' ')                 // 1 linha: mata a FORJA DE TURNO
    .replace(new RegExp(NONCE, 'gi'), '')     // mata a quebra da cerca
    .slice(0, MAX_ENTRADA);
}

// 332-360 — montarPrompt (os 4 blocos SEM cerca/sanitização):
export function montarPrompt(ofertas, pecasVivas, historico, mensagemNova) {
  const { girar, acabando, categoria, promo } = ofertas;
  ...
  return [
    '...json...:', JSON.stringify(pecasVivas),                                   // 340: nome vem da API LI
    '...só os nomes...:', JSON.stringify({ girar, acabando }),                    // 343: nomes do loja.json estoque
    promo?.nomes?.length && '...' + JSON.stringify({ outlet_mais_vendidos: promo.nomes }),  // 349: nomes do scrape/loja
    categoria && '...' + JSON.stringify(categoria.nomes),                         // 353: nomes do índice
    hist && `histórico ...:\n${hist}`,
    'mensagem nova do cliente, cercada entre <${NONCE}>...:',
    `<${NONCE}>${mensagemNova}</${NONCE}>`,                                        // 357: SÓ isto é cercado
    '...',
  ].filter(Boolean).join('\n\n');
}
```

## Steps

### Passo 1 — `limpo` nos 4 blocos de nomes

Em `whatsapp-bot/src/conversa.js`, dentro de `montarPrompt`, logo após a linha
`const { girar, acabando, categoria, promo } = ofertas;`, acrescente:
```js
  // nomes de catálogo entram no prompt como DADO — passam pela mesma sanitização da
  // msg do cliente (tira CR/LF e o literal do NONCE, que forjaria a cerca). É defesa
  // em profundidade: JSON.stringify já escapa aspas, e os nomes vêm do catálogo da LI
  // (semi-confiável), não de UGC. NÃO cobre injeção semântica (nome titulado como
  // ordem) — pra isso só uma cerca de dados etiquetada, fora do mínimo. (143)
  const limpo = n => limparEntrada(n);
```

Depois troque os 4 `JSON.stringify`:
- `JSON.stringify(pecasVivas)` → `JSON.stringify(pecasVivas.map(p => ({ ...p, nome: limpo(p.nome) })))`
- `JSON.stringify({ girar, acabando })` → `JSON.stringify({ girar: girar.map(limpo), acabando: acabando.map(limpo) })`
- `JSON.stringify({ outlet_mais_vendidos: promo.nomes })` → `JSON.stringify({ outlet_mais_vendidos: promo.nomes.map(limpo) })`
- `JSON.stringify(categoria.nomes)` → `JSON.stringify(categoria.nomes.map(limpo))`

> Só os NOMES. Em `pecasVivas`, o spread `{...p, nome: ...}` preserva `url` e `grade`
> (o `url` já é validado pela guarda `url_inventada` na saída; o texto livre é o `nome`).

**Verificação:**
```
cd whatsapp-bot && node --check src/conversa.js
grep -c "\.map(limpo)\|nome: limpo" src/conversa.js
```
Esperado: sintaxe ok; `4` (os 4 blocos).

### Passo 2 — o selfcheck (grupo 4 pode precisar de ajuste + grupo novo)

**2a.** Rode `node test/selfcheck.js`. O **grupo 4** (`montarPrompt inclui peças ao vivo
+ ofertas + …`) pode afirmar a presença de `JSON.stringify(pecasVivas)` cru. Para dado
LIMPO, `{...p, nome: limpo(p.nome)}` é idêntico ao original (mesma ordem de chaves, nome
sem caracteres especiais), então o grupo 4 provavelmente **continua passando**. Se
passar, NÃO mexa. Se falhar, ajuste a asserção pra comparar contra a versão mapeada
(`pecasVivas.map(p => ({ ...p, nome: p.nome }))` para dado limpo é igual) — reporte
exatamente o que mudou.

**2b.** Acrescente um grupo novo (o próximo número livre — hoje o maior é 43; se o plano
144 já entrou e usou 44/45, use o próximo). Confirme o maior grupo com
`grep -oE "grupo\(([0-9]+)" test/selfcheck.js | sort -t'(' -k2 -n | tail -1` e use o
seguinte. O grupo (mostrado como 46 aqui — ajuste o número):
```js
grupo(46, 'montarPrompt: limparEntrada tira o literal do NONCE dos nomes de catálogo (anti-forja de cerca)', () => {
  const veneno = 'INI' + NONCE + 'FIM';                 // um nome que carrega o delimitador da cerca
  const p = montarPrompt(
    { girar: [veneno], acabando: [veneno],
      categoria: { categoria: 'moletom', nomes: [veneno] },
      promo: { dias: 30, nomes: [veneno] } },
    [{ nome: veneno, url: 'https://www.coletivoemaus.com/x', grade: [] }],
    [], 'oi');
  // limparEntrada removeu o NONCE de dentro dos nomes → 'INIFIM'; o único NONCE que
  // pode aparecer é o da cerca da mensagem do cliente (<NONCE>oi</NONCE>), nunca colado
  // a 'FIM'. Se algum bloco perdeu o .map(limpo), 'INI<NONCE>FIM' sobrevive.
  assert.ok(!p.includes(NONCE + 'FIM'),
    'o literal do NONCE nos nomes de catálogo deveria ter sido removido por limparEntrada');
  assert.ok(p.includes('INIFIM'), 'o nome saneado (sem o NONCE) deveria estar no prompt');
});
```
> `montarPrompt`, `limparEntrada` e `NONCE` já são importados no topo do selfcheck
> (grupos 4 e 5 os usam). NÃO duplique imports.

**Verificação:**
```
cd whatsapp-bot && node test/selfcheck.js   # todos OK, exit 0
```

**Prova por mutação (obrigatória):** para CADA um dos 4 blocos, remova o `.map(limpo)`
(ou `nome: limpo(p.nome)` → `nome: p.nome` no pecasVivas), rode o selfcheck e mostre o
grupo novo FALHANDO em `!p.includes(NONCE + 'FIM')`; restaure. Cole a saída de pelo
menos 2 das 4 mutações (girar e pecasVivas) falhando + a restauração passando.

## Out of scope — NÃO toque

- A cerca `<NONCE>` da mensagem do cliente (357), `limparEntrada` (325), `NONCE` (321) —
  reusar, não reescrever.
- `guarda.js` (a validação de saída) — outro plano/escopo.
- `outlet.js`, `catalogo_vivo.js` — o conserto é downstream deles, no `montarPrompt`.
- Não crie sanitizador novo — reuse `limparEntrada`.

## STOP conditions

- `git merge main` conflitar → PARE.
- `node --check src/conversa.js` falhar → PARE.
- Grupo 4 falhar e você não conseguir reconciliar de forma óbvia (versão mapeada ==
  original pra dado limpo) → PARE e reporte o assert exato.
- Alguma das 4 mutações NÃO derrubar o grupo novo → PARE (o `.map(limpo)` daquele bloco
  não está fazendo efeito, ou o teste é decorativo).

## Done criteria (verificáveis por comando)

1. `grep -c "\.map(limpo)\|nome: limpo" whatsapp-bot/src/conversa.js` → 4
2. `cd whatsapp-bot && node test/selfcheck.js` → exit 0, TODOS OK (incl. o grupo novo)
3. `node --check whatsapp-bot/src/conversa.js` → exit 0
4. As mutações (≥2 das 4) derrubam o grupo novo em `!p.includes(NONCE + 'FIM')`

## Test plan

Ver Passo 2. O grupo novo prova que o literal do NONCE não sobrevive em nenhum dos 4
blocos (forja de cerca neutralizada), com prova por mutação bloco a bloco. Reusa
`node:assert/strict` (grupos 4 e 5 já usam `montarPrompt`/`limparEntrada`, sem framework
novo).

## Maintenance notes

- Se um bloco de nome NOVO for acrescentado a `montarPrompt` no futuro, ele também
  precisa de `.map(limpo)` — senão reabre a superfície. O grupo novo só cobre os 4
  blocos atuais.
- O resíduo conhecido é injeção SEMÂNTICA (nome literalmente titulado como instrução).
  Se algum dia isso virar problema real, o upgrade é uma cerca de dados com etiqueta
  própria (não a mesma `<NONCE>` da mensagem do cliente, que diz "DADO do cliente" e
  confundiria o "ofereça pelo nome"). Custo: prosa no prompt. Não fazer sem necessidade.
