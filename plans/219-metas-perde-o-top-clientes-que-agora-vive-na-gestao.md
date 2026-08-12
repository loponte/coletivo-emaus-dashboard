# Plano 219: a tela Metas perde o "Top clientes", que passa a viver só na Gestão

> **Executor instructions**: siga o plano passo a passo. Rode cada comando de
> verificação e confirme o resultado esperado antes de ir para o próximo passo.
> Se algo em "STOP conditions" acontecer, pare e reporte — não improvise. Ao
> terminar, atualize a linha de status deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 37250c4..HEAD -- web/app-metas.js`
> Se o arquivo mudou desde que este plano foi escrito, compare os trechos de
> "Estado atual" com o código vivo antes de prosseguir; se não baterem, trate
> como STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none (mas veja a nota de ordem em "Maintenance notes")
- **Category**: tech-debt
- **Planned at**: commit `37250c4`, 2026-08-12

## Por que isto importa

Decisão do operador (2026-08-12): *"em relatórios - metas, no top clientes que
já gastou, vamos remover, pois já temos em gestão e alteramos acima."*

Hoje existem **duas** listas de "quem mais gastou", alimentadas pelo mesmo
endpoint (`api/clientes.php?recorte=top`), em duas telas:

| Onde | Arquivo | Rótulo na tela |
|---|---|---|
| Gestão → Clientes & Vendas | `web/app-gestao.js:551` | "Top 20 — quem mais gastou" |
| Metas | `web/app-metas.js:445` | "Top clientes — quem mais gastou" |

Duas telas mostrando o mesmo ranking com controles diferentes (a de Metas
nasce em *varejo*, a da Gestão em *varejo* mas com outro seletor de N) é a
receita para o operador ver dois números e achar que um está quebrado. A da
Gestão está sendo ampliada para Top 100 num plano irmão; a de Metas sai.

Remover também apaga código morto: 4 funções e 2 variáveis de estado que só
existem para essa seção.

## Estado atual

Arquivo único: **`web/app-metas.js`** (739 linhas), tela `web/metas.php`.

### Tudo que existe SÓ para esta seção (sai inteiro)

1. **Estado** — `web/app-metas.js:20-21`:
```js
let METAS_TOP_N = 20;         // toggle Top clientes (default 20)
let METAS_TOP_PUBLICO = 'varejo';   // Plano 185 — público do Top clientes, nasce em VAREJO
```

2. **Chamada no boot** — `web/app-metas.js:86`, dentro da função de
   inicialização (linhas 84-89):
```js
  drawGraficos();
  drawPerfil();
  drawTop();          // <- esta linha sai
  fetchCupons();
  lucide.createIcons();
```

3. **O contêiner no scaffold** — `web/app-metas.js:99`:
```js
    <div id="sec-perfil"></div>
    <div id="sec-top"></div>        <!-- esta linha sai -->
    <div id="sec-cupons"></div>`;
```

4. **`function drawTop()`** — linhas **445-464**. Monta o cabeçalho, os botões
   `varejo|atacado|todos` (`.topp-btn`), os botões `10|15|20` (`.topn-btn`), o
   contêiner `#metas-top-table`, liga os handlers e chama `fetchMetasTop()`.

5. **`function paintTopNBtns()`** — linhas **466-471**.

6. **`function paintTopPBtns()`** — linhas **473-478**.

7. **`async function fetchMetasTop()`** — começa na linha **480**. Faz:
```js
  const j = await fetch(`api/clientes.php?recorte=top&n=${METAS_TOP_N}&publico=${METAS_TOP_PUBLICO}&sort=total_gasto&dir=desc`, { cache: 'no-store' })
```
   Leia a função inteira no arquivo antes de apagar — ela vai além da linha 489.

8. **Menções em comentários** que ficam mentindo se não forem ajustadas:
   - linha **5**: `período -> cartões de meta -> gráficos -> ticket médio -> top clientes -> cupons.`
   - linha **11**: `Fonte: api/metas.php (determinístico, sem IA) + api/clientes.php?recorte=top +`
   - linha **91-92**: `/* Uma página que rola, no lugar de 4 sub-abas. Cada bloco pesado (Top clientes, Cupons) faz o PRÓPRIO fetch e desenha quando chega — a página não espera todos. */`

### O que NÃO pode sair junto (fica, é de outra seção)

- `drawPerfil()` e `<div id="sec-perfil">` — é o "ticket médio / perfil", outra
  seção.
- `fetchCupons()` e `<div id="sec-cupons">` — a seção de Cupons continua, e
  ela **também** usa `api/clientes.php`? **Não** — confirme com
  `grep -n "fetchCupons" -A 6 web/app-metas.js` antes de mexer em qualquer
  fetch compartilhado.
- `api/clientes.php` — o endpoint **continua existindo e sendo usado** pela
  Gestão. Este plano não toca em backend.
- A seção "Por cidade (top 30)" — `web/app-metas.js:436` — é outra coisa
  (cidades, não clientes). **Não confunda**: ela também tem "top" no rótulo.

### Convenções deste repositório

- **JS vanilla, sem build.** Nada de import/export.
- **Comentários em português** explicando o *porquê*. Quando você remove um
  bloco que tinha história (planos anteriores citados nos comentários), deixe
  uma linha dizendo para onde a funcionalidade foi — é o idioma do arquivo, ver
  linhas 66-67 de `web/inc/roles.php` como exemplo:
  `// 'metas' saiu para metas.php no plano 159 (2026-08-03). NÃO devolva aqui: …`

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Sintaxe do JS | `node --check web/app-metas.js` | exit 0, sem saída |
| Servidor local | `php -S 127.0.0.1:8080 -t web` | sobe sem erro |
| Teste da API de metas | `bash deploy/test-metas-config.sh` | todos "ok", nenhuma "FALHA" |

⚠️ **A verificação no navegador é OBRIGATÓRIA neste repositório** — já houve
caso de `node --check` passar e a tela quebrar com `ReferenceError` em
produção. Remoção é justamente onde sobra referência órfã.

## Escopo

**In scope** (único arquivo que você deve modificar):
- `web/app-metas.js`

**Out of scope** (NÃO toque):
- `web/api/clientes.php` — o endpoint continua servindo a Gestão. Remover o
  `recorte=top` do backend quebraria a outra tela.
- `web/app-gestao.js` — o Top da Gestão é o que FICA; ele tem plano próprio.
- `web/metas.php` — o HTML da página não menciona a seção (ela é montada pelo
  JS no `#content`). Confirme com `grep -n "sec-top" web/metas.php` → esperado
  **0 linhas**. Se aparecer algo, PARE: a suposição deste plano está errada.
- A seção "Por cidade (top 30)" (linha 436) e a de Cupons.

## Git workflow

- Branch: `advisor/219-metas-sem-top-clientes`
- Commits no estilo do repositório (conventional commits em português).
  Exemplo real do `git log`: `feat(processos): remove os cards Producao por setor e Tempo medio por setor`
- **Não** faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: confirmar que nada mais usa o que vai sair

Antes de apagar, mapeie os usos. Rode e guarde a saída:

```bash
grep -n "METAS_TOP_N\|METAS_TOP_PUBLICO\|drawTop\|paintTopNBtns\|paintTopPBtns\|fetchMetasTop\|sec-top\|metas-top-table\|topn-btn\|topp-btn" web/app-metas.js
grep -rn "drawTop\|metas-top-table\|topn-btn\|topp-btn" web/ --include="*.php" --include="*.js" | grep -v "app-metas.js"
```

**Esperado**: a primeira busca lista as ocorrências dentro de
`web/app-metas.js`; a segunda volta **vazia**.

⚠️ **Armadilha conhecida — não use `sec-top` nesta busca cruzada.** O id
`sec-top` **também existe em outra tela**, sem nenhuma relação com Metas
(conferido em 2026-08-12):

- `web/index.php:175` → `<section id="sec-top" …>`
- `web/app-organico.js:10` → `['sec-top', 'Top conteúdos', 'trophy']`

Isso é a seção **"Top conteúdos" do Orgânico**. É coincidência de nome. Se você
buscar `sec-top` no repo inteiro vai encontrar esses dois e concluir errado que
a remoção não é local. **Não pare por causa deles, e não os apague.**

**STOP** apenas se `drawTop`, `metas-top-table`, `topn-btn` ou `topp-btn`
aparecerem fora de `web/app-metas.js`.

### Passo 2: remover as 4 funções

Apague, na íntegra:
- `function drawTop()` (linhas 445-464)
- `function paintTopNBtns()` (linhas 466-471)
- `function paintTopPBtns()` (linhas 473-478)
- `async function fetchMetasTop()` (a partir da linha 480 — leia até o fim da
  função, ela não termina na 489)

**Verify**: `node --check web/app-metas.js` → exit 0
(ainda vai haver chamada órfã a `drawTop()`; o `node --check` não pega isso,
por isso o Passo 3 é obrigatório antes de abrir o navegador.)

### Passo 3: remover as chamadas e o contêiner

- Apague a linha `drawTop();` do boot (linha 86).
- Apague `<div id="sec-top"></div>` do scaffold (linha 99).
- Apague as duas variáveis `METAS_TOP_N` e `METAS_TOP_PUBLICO` (linhas 20-21).

**Verify** (busca restrita a `web/app-metas.js` — aqui `sec-top` pode entrar,
porque dentro deste arquivo ele só pertence à seção removida):
```bash
grep -c "drawTop\|METAS_TOP_N\|METAS_TOP_PUBLICO\|fetchMetasTop\|sec-top" web/app-metas.js
```
→ **0**

### Passo 4: ajustar os comentários que ficaram mentindo

Três comentários descrevem a ordem da página incluindo "top clientes". Ajuste:

- **linha 5**: tire "top clientes" da sequência.
- **linha 11**: tire a menção a `api/clientes.php?recorte=top` **se** essa for
  a única razão do arquivo chamar esse endpoint. Confirme antes:
  `grep -n "api/clientes.php" web/app-metas.js` → se voltar 0 linhas depois das
  remoções, tire a menção; se ainda houver uso, mantenha.
- **linha 91-92**: "Cada bloco pesado (Top clientes, Cupons)" → deixe só Cupons.

Acrescente uma linha de história perto do topo do arquivo, no idioma do repo:

```js
/* O "Top clientes — quem mais gastou" saiu daqui em 2026-08-12 (plano 219): existia
   igual na Gestão → Clientes & Vendas, alimentado pelo MESMO api/clientes.php?recorte=top,
   e duas listas do mesmo ranking em telas diferentes faziam o operador comparar
   números e achar que um estava errado. A da Gestão é a que ficou (e virou Top 100).
   NÃO devolva esta seção aqui. */
```

**Verify**: `grep -c "Top clientes" web/app-metas.js` → **1** (apenas a linha
de história que você acabou de escrever)

### Passo 5: verificar no navegador (obrigatório)

1. Suba: `php -S 127.0.0.1:8080 -t web`
2. Abra `http://127.0.0.1:8080/metas.php`.
3. Confirme:
   - [ ] A seção "Top clientes — quem mais gastou" **não aparece** mais.
   - [ ] As seções que ficam continuam funcionando e carregando: cartões de
         meta, gráficos, perfil/ticket médio, "Por cidade (top 30)" e **Cupons**.
   - [ ] Não sobrou espaço em branco nem card vazio onde a seção estava.
4. Abra o console (F12):
   - [ ] **nenhum erro** — em especial nenhum `ReferenceError: drawTop is not
         defined` nem `Cannot set properties of null` (que é o sintoma de
         `$('sec-top')` órfão).

**Verify**: os 4 checkboxes acima, console limpo.

## Test plan

Não há teste de DOM neste repositório e este plano **não muda API**, então não
há teste automatizado novo a escrever.

Rede de segurança (garante que a tela Metas não regrediu no backend):
```bash
bash deploy/test-metas-config.sh
```
→ esperado: todos "ok", nenhuma "FALHA".

A verificação real é a do Passo 5, no navegador, e é obrigatória — remoção é
exatamente o caso em que sobra referência órfã que só aparece em runtime.

## Done criteria

Todos devem valer:

- [ ] `node --check web/app-metas.js` → exit 0
- [ ] `grep -c "drawTop\|METAS_TOP_N\|METAS_TOP_PUBLICO\|fetchMetasTop\|sec-top\|metas-top-table\|topn-btn\|topp-btn" web/app-metas.js` → **0**
- [ ] `grep -c "Top clientes" web/app-metas.js` → **1** (só a linha de história)
- [ ] `bash deploy/test-metas-config.sh` → sem "FALHA"
- [ ] Os 4 checkboxes do Passo 5 confirmados no navegador, console sem erro
- [ ] `git status` não mostra arquivo modificado além de `web/app-metas.js`
- [ ] Linha deste plano atualizada em `plans/README.md`

## STOP conditions

Pare e reporte (não improvise) se:

- O código nas linhas citadas não bater com "Estado atual" — o arquivo mudou
  desde 2026-08-12.
- O Passo 1 encontrar `sec-top` ou `metas-top-table` fora de `web/app-metas.js`.
- Você descobrir que `paintTopNBtns` / `paintTopPBtns` são chamadas por outra
  seção (busque por `.topn-btn` / `.topp-btn` no arquivo inteiro antes de
  apagar) — se forem compartilhadas, a remoção deixa de ser local.
- Remover `api/clientes.php` da lista de fontes fizer alguma outra seção de
  Metas parar de carregar.

## Maintenance notes

- **Ordem recomendada no lote**: rode este plano **depois** do plano que amplia
  o Top da Gestão para 100. Assim nunca existe uma janela em que o operador
  fica sem nenhuma lista de "quem mais gastou". Se rodar antes, nada quebra —
  só fica temporariamente sem a lista ampliada.
- **O que revisar no PR**: que `fetchCupons()` e `drawPerfil()` continuam sendo
  chamados no boot. O jeito mais fácil de errar aqui é apagar uma linha a mais
  no bloco de 5 chamadas da linha 84-88.
- **Não reintroduzir**: se um dia alguém pedir "top clientes na tela de Metas",
  a resposta é linkar para a Gestão, não recriar a seção. A duplicação foi
  removida de propósito, e o comentário do Passo 4 registra isso.
